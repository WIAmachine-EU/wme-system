"""
WMEINS Warehouse Inbound Email & Document Download Router
=========================================================
Cloudflare Email Worker -> R2 -> Render FastAPI(Gemini OCR) -> PostgreSQL(order_documents)
연동 모듈입니다.
"""

from __future__ import annotations

import asyncio
import datetime
import hashlib
import hmac
import io
import json
import logging
import os
import re
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import quote

import boto3
from botocore.config import Config as BotoConfig
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

import models
from database import get_db
from utils.warehouse_utils import EXPLICIT_EMPTY_WAREHOUSE, normalize_warehouse_value

logger = logging.getLogger(__name__)


# =============================================================================
# 1. Pydantic 스키마
# =============================================================================
class InboundAttachmentMeta(BaseModel):
    storage_key: str
    original_filename: str
    file_size: int = 0
    mime_type: str = "application/pdf"
    file_sha256: str


class InboundPickupEmailPayload(BaseModel):
    email_message_id: str
    envelope_from: str
    envelope_to: Optional[str] = None
    header_from: Optional[str] = None
    subject: str = ""
    body_text: str = ""
    received_at: Optional[str] = None
    attachments: List[InboundAttachmentMeta] = Field(default_factory=list)


class ConfirmPickupRequest(BaseModel):
    order_id: Optional[int] = Field(None, description="미매칭 문서 수동 연결 시 대상 orders.id")
    pickup_date: Optional[str] = Field(None, description="수동 보정 출고일 (YYYY-MM-DD), 미입력 시 AI 판독일 사용")
    update_order_status: bool = Field(True, description="True 시 주문 상태를 DISPATCHED로 전환 (이미 SOLD면 유지)")


class ConfirmCustomsRequest(BaseModel):
    order_id: Optional[int] = Field(None, description="미매칭 통관서류 수동 연결 시 대상 orders.id")
    clearance_date: Optional[str] = Field(None, description="수동 보정 통관 완료 일자 (YYYY-MM-DD), 미입력 시 판독일 사용")


class RejectDocumentRequest(BaseModel):
    reason: Optional[str] = Field(None, description="제외 처리 사유 (선택)")


# =============================================================================
# 2. Cloudflare R2 클라이언트 유틸리티 (boto3 S3 호환 + 로컬 개발 폴백)
# =============================================================================
def _has_r2_config() -> bool:
    return all([
        os.getenv("R2_ENDPOINT_URL"),
        os.getenv("R2_ACCESS_KEY_ID"),
        os.getenv("R2_SECRET_ACCESS_KEY"),
    ])


def _get_r2_client():
    endpoint_url = os.getenv("R2_ENDPOINT_URL")
    access_key = os.getenv("R2_ACCESS_KEY_ID")
    secret_key = os.getenv("R2_SECRET_ACCESS_KEY")
    if not all([endpoint_url, access_key, secret_key]):
        raise RuntimeError(
            "R2 환경변수(R2_ENDPOINT_URL, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)가 누락되었습니다."
        )
    return boto3.client(
        "s3",
        endpoint_url=endpoint_url,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name="auto",
        config=BotoConfig(signature_version="s3v4"),
    )


def _get_r2_bucket() -> str:
    # 전용 버킷(R2_PICKUP_BUCKET_NAME)이 지정되면 우선 사용하고,
    # 없으면 기존 storage.py의 R2_BUCKET_NAME을 그대로 재사용하여 설정 충돌을 방지합니다.
    return (
        os.getenv("R2_PICKUP_BUCKET_NAME")
        or os.getenv("R2_BUCKET_NAME")
        or "wmeins-documents"
    )


def _resolve_local_storage_path(storage_key: str) -> Optional[str]:
    base_dir = os.path.realpath(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "documents")
    )
    normalized_key = storage_key.lstrip("/\\")
    candidate = os.path.realpath(os.path.join(base_dir, normalized_key))
    if candidate.startswith(base_dir + os.sep) and os.path.isfile(candidate):
        return candidate
    flat_candidate = os.path.realpath(os.path.join(base_dir, os.path.basename(normalized_key)))
    if flat_candidate.startswith(base_dir + os.sep) and os.path.isfile(flat_candidate):
        return flat_candidate
    return None


def download_r2_bytes(storage_key: str) -> bytes:
    if _has_r2_config():
        client = _get_r2_client()
        obj = client.get_object(Bucket=_get_r2_bucket(), Key=storage_key)
        return obj["Body"].read()

    local_path = _resolve_local_storage_path(storage_key)
    if local_path:
        with open(local_path, "rb") as f:
            return f.read()

    raise RuntimeError(
        "R2 환경변수(R2_ENDPOINT_URL, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)가 설정되지 않았고 로컬 문서도 찾을 수 없습니다."
    )


def upload_r2_bytes(
    storage_key: str,
    file_bytes: bytes,
    content_type: str = "application/pdf",
) -> None:
    if _has_r2_config():
        client = _get_r2_client()
        client.put_object(
            Bucket=_get_r2_bucket(),
            Key=storage_key,
            Body=file_bytes,
            ContentType=content_type or "application/pdf",
        )
        return

    base_dir = os.path.realpath(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "documents")
    )
    normalized_key = storage_key.lstrip("/\\")
    target_path = os.path.realpath(os.path.join(base_dir, normalized_key))
    if not target_path.startswith(base_dir + os.sep):
        raise ValueError("유효하지 않은 저장 경로입니다.")
    os.makedirs(os.path.dirname(target_path), exist_ok=True)
    with open(target_path, "wb") as f:
        f.write(file_bytes)


def delete_r2_object(storage_key: str) -> None:
    if _has_r2_config():
        client = _get_r2_client()
        client.delete_object(Bucket=_get_r2_bucket(), Key=storage_key)
        return

    local_path = _resolve_local_storage_path(storage_key)
    if local_path and os.path.isfile(local_path):
        os.remove(local_path)


def _safe_ascii_filename(download_filename: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", download_filename or "pickup_slip.pdf")
    if not cleaned.lower().endswith(".pdf"):
        cleaned += ".pdf"
    return cleaned


def generate_r2_presigned_download_url(
    storage_key: str,
    download_filename: str,
    expires_in: int = 300,
) -> str:
    client = _get_r2_client()
    ascii_name = _safe_ascii_filename(download_filename)
    encoded_name = quote(download_filename)
    disposition = f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{encoded_name}"
    return client.generate_presigned_url(
        ClientMethod="get_object",
        Params={
            "Bucket": _get_r2_bucket(),
            "Key": storage_key,
            "ResponseContentType": "application/pdf",
            "ResponseContentDisposition": disposition,
        },
        ExpiresIn=expires_in,
    )


# =============================================================================
# 3. Gemini 멀티모달 출고증(Auslieferquittung) OCR 및 구조화 추출
# =============================================================================
EXTRACTION_PROMPT = """
You are a logistics document extraction specialist for WIA Machine Tools Europe GmbH.
Analyze the attached German warehouse pickup slip PDF (e.g., TCO-AUSLIEFERQUITTUNG or Rollbo release document) together with the email subject/body context.
Extract the following fields strictly as JSON:
{
  "warehouse_name": "Short normalized code such as 'TCO' or 'rollbo', or raw warehouse name",
  "document_no": "Release/Auslagerung number (e.g., '783547')",
  "pickup_date": "Actual pickup/Auslieferung date formatted strictly as YYYY-MM-DD (convert DD.MM.YYYY like 30.11.2026 -> 2026-11-30)",
  "pickup_time": "Time string if present (e.g., '14:15')",
  "recipient": "Empfaenger / Dealer name (e.g., 'ATON MI ltd')",
  "truck_plates": ["List of LKW Kennzeichen strings"],
  "driver_name": "LKW Fahrer Name if present",
  "machines": [
    {
      "serial_number": "Equipment S/N from Referenz-Nr. or S/No. (e.g., 'G1112-0028', uppercase, deduplicated per machine even if listed across box 1/2 and 2/2)",
      "model": "Base machine model without (C/C) suffix (e.g., 'L5100L')"
    }
  ],
  "total_packages": 2,
  "total_gross_weight_kg": 17000,
  "total_volume_cbm": 85,
  "vessel": "ex Schiff if present (e.g., 'ONE TRIBUTE')",
  "container_nos": ["ex Ctr. No. list"],
  "atb_numbers": ["ex Zoll-Nummer / ATB numbers list"],
  "confidence": 0.98
}
Rules:
- A single machine often has 2 boxes (C/No. 1/2 Main machine + C/No. 2/2 Chip Conveyor C/C) with the SAME S/N. Deduplicate machines by serial_number.
- If a single PDF genuinely covers multiple distinct S/Ns, list each distinct machine in "machines".
- Read S/N carefully from the PDF first; use email subject only to disambiguate blurred characters.
- Return ONLY valid JSON without markdown fences.
"""

CUSTOMS_EXTRACTION_PROMPT = """
You are a German ATLAS customs clearance document extraction specialist for WIA Machine Tools Europe GmbH.
Analyze the attached German import customs PDF (typically 'Sendungszusammenfassung' or 'Einfuhrabgabenbescheid / Befund (Steuerbescheid)') together with the email subject/body context.
Extract the following fields strictly as JSON:
{
  "document_kind": "SENDUNGSZUSAMMENFASSUNG or STEUERBESCHEID or OTHER",
  "mrn": "ATLAS registration/MRN code such as '26DE4851LCB0006BR0'",
  "atlas_registration_no": "ATLAS-Registriernummer if shown (e.g., 'AT-C-42-000221-12-2026-4851')",
  "clearance_date": "Customs release/clearance date ('Überlassen' or 'Überlassungsdatum'; fallback to 'Bescheid' / 'Datum der Erstellung des Bescheids') strictly formatted as YYYY-MM-DD (convert DD.MM.YYYY like 02.12.2026 -> 2026-12-02)",
  "customs_office": "Abfertigungszollstelle or Hauptzollamt (e.g., 'DE004851 - Zollamt Hamburg')",
  "port_or_location": "Ort des Verbringens (e.g., 'Hamburg')",
  "broker_name": "Mandant / Vertretung / customs broker name (e.g., 'TCO' or 'TCO TRANSCARGO')",
  "bl_no": "B/L number from Unterlagen 4-7HHF / 7HHF-4 if present (e.g., 'SELE80907400')",
  "machines": [
    {
      "serial_number": "Equipment S/N from Warenbezeichnung or Zeichen und Nummern after 'S/No.' or 'S/N' (e.g., 'G1735-0062', uppercase, deduplicated per machine)",
      "model": "Base machine model from Warenbezeichnung (e.g., 'HD3100Y' from '1x HD3100Y mit Fanuc 0i Controller', excluding controller/options text)"
    }
  ],
  "confidence": 0.98
}
Rules:
- Read directly from the visual PDF pages (do not rely on corrupted text encodings).
- Check 'Warenbezeichnung' (page 1 of Sendungszusammenfassung / page 3 of Einfuhrabgabenbescheid) and 'Zeichen und Nummern' (page 2 of Sendungszusammenfassung) for S/No. and machine model.
- Prioritize 'Überlassen' / 'Überlassungsdatum' for clearance_date; fall back to 'Bescheid' / 'Datum der Erstellung des Bescheids' only if absent.
- Deduplicate machines by serial_number. If multiple distinct machines exist in one declaration, list each in "machines".
- Return ONLY valid JSON without markdown fences.
"""


def _parse_json_object_text(raw_text: str) -> Dict[str, Any]:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```json"):
        cleaned = cleaned[7:]
    elif cleaned.startswith("```"):
        cleaned = cleaned[3:]
    if cleaned.endswith("```"):
        cleaned = cleaned[:-3]
    cleaned = cleaned.strip()

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
        return {"machines": [], "raw_response": raw_text}
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            parsed = json.loads(cleaned[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        raise


DEFAULT_GEMINI_OCR_MODEL = "gemini-3.5-flash-lite"
TRANSIENT_OCR_RETRY_DELAYS: Tuple[float, ...] = (1.5, 3.0)


def _is_transient_gemini_error(exc: Exception) -> bool:
    upper = str(exc).upper()
    return any(
        token in upper
        for token in (
            "503",
            "UNAVAILABLE",
            "429",
            "RESOURCE_EXHAUSTED",
            "OVERLOADED",
            "DEADLINE_EXCEEDED",
            "TIMED OUT",
            "TIMEOUT",
        )
    )


def _invoke_gemini_pdf_ocr(
    api_key: str,
    model_name: str,
    pdf_bytes: bytes,
    full_prompt: str,
) -> Dict[str, Any]:
    # 1) 신규 공식 SDK (google-genai) 우선 사용
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        resp = client.models.generate_content(
            model=model_name,
            contents=[
                types.Part.from_bytes(data=pdf_bytes, mime_type="application/pdf"),
                full_prompt,
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.0,
            ),
        )
        return _parse_json_object_text(resp.text or "")
    except ImportError:
        logger.info("google-genai 미설치 상태: google-generativeai 폴백으로 출고증 OCR 수행")

    # 2) 기존 설치 SDK (google-generativeai) 폴백
    import google.generativeai as legacy_genai

    legacy_genai.configure(api_key=api_key)
    model = legacy_genai.GenerativeModel(
        model_name,
        generation_config={
            "temperature": 0.0,
            "response_mime_type": "application/json",
        },
    )
    resp = model.generate_content(
        [
            {"mime_type": "application/pdf", "data": pdf_bytes},
            full_prompt,
        ]
    )
    return _parse_json_object_text(getattr(resp, "text", "") or "")


def _run_gemini_pdf_extraction(
    pdf_bytes: bytes,
    prompt_body: str,
    email_subject: str = "",
    email_body: str = "",
) -> Dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return {"error": "GEMINI_API_KEY not configured", "machines": []}

    configured_model = (os.getenv("GEMINI_OCR_MODEL") or DEFAULT_GEMINI_OCR_MODEL).strip() or DEFAULT_GEMINI_OCR_MODEL
    candidate_models = [configured_model]
    if configured_model != DEFAULT_GEMINI_OCR_MODEL:
        candidate_models.append(DEFAULT_GEMINI_OCR_MODEL)

    context_text = (
        f"Email Subject: {email_subject}\n"
        f"Email Body Snippet: {(email_body or '')[:1000]}\n"
    )
    full_prompt = context_text + "\n" + prompt_body

    last_exc: Optional[Exception] = None
    for idx, model_name in enumerate(candidate_models):
        max_attempts = 1 + len(TRANSIENT_OCR_RETRY_DELAYS)
        for attempt in range(max_attempts):
            try:
                return _invoke_gemini_pdf_ocr(api_key, model_name, pdf_bytes, full_prompt)
            except Exception as exc:
                last_exc = exc
                err_msg = str(exc)
                is_not_found = "404" in err_msg or "NOT_FOUND" in err_msg.upper()
                if is_not_found and idx + 1 < len(candidate_models):
                    logger.warning(
                        "Gemini 모델(%s) 404 NOT_FOUND 감지 -> 기본 모델(%s)로 자동 폴백 시도",
                        model_name,
                        candidate_models[idx + 1],
                    )
                    break
                if _is_transient_gemini_error(exc) and attempt < len(TRANSIENT_OCR_RETRY_DELAYS):
                    delay = TRANSIENT_OCR_RETRY_DELAYS[attempt]
                    logger.warning(
                        "Gemini 일시 오류 감지(%s, attempt %d/%d) -> %.1f초 후 자동 재시도",
                        _summarize_ocr_error(err_msg),
                        attempt + 1,
                        max_attempts,
                        delay,
                    )
                    time.sleep(delay)
                    continue
                raise

    if last_exc is not None:
        raise last_exc
    return {"machines": []}


def extract_pickup_slip_with_gemini(
    pdf_bytes: bytes,
    email_subject: str = "",
    email_body: str = "",
) -> Dict[str, Any]:
    return _run_gemini_pdf_extraction(
        pdf_bytes,
        EXTRACTION_PROMPT,
        email_subject=email_subject,
        email_body=email_body,
    )


def extract_customs_doc_with_gemini(
    pdf_bytes: bytes,
    email_subject: str = "",
    email_body: str = "",
) -> Dict[str, Any]:
    return _run_gemini_pdf_extraction(
        pdf_bytes,
        CUSTOMS_EXTRACTION_PROMPT,
        email_subject=email_subject,
        email_body=email_body,
    )


# =============================================================================
# 4. 정규화 / 매칭 / 검증 유틸리티
# =============================================================================
def _norm_sn(sn: Optional[str]) -> Optional[str]:
    if not sn:
        return None
    s = re.sub(r"\s+", "", str(sn).strip()).upper()
    return s if len(s) >= 4 else None


def _compact_alnum(val: Optional[str]) -> str:
    if not val:
        return ""
    return re.sub(r"[^A-Z0-9]+", "", str(val).upper())


def _normalize_model_token(val: Optional[str]) -> str:
    if not val:
        return ""
    s = str(val).upper().strip()
    # (C/C), CHIP CONVEYOR 등 부속품 표기 및 제조사 접두어 제거
    s = re.sub(r"\(\s*C\s*/\s*C\s*\)", " ", s)
    s = re.sub(r"\b(?:HYUNDAI|WIA|MACHINE\s*TOOLS?|CHIP\s*CONVEYOR|C/C)\b", " ", s)
    return _compact_alnum(s)


def _models_are_compatible(
    detected_model: Optional[str],
    order_model_name: Optional[str],
    order_model_code: Optional[str] = None,
) -> Optional[bool]:
    """
    AI 판독 모델명과 주문 DB 모델명(model_name / model_code)의 정합성을 교차 검증합니다.
    - 둘 중 하나라도 비어 있으면 None (판단 유보, S/N 기준 매칭 허용)
    - 정규화 토큰이 일치하거나 포함 관계(예: L5100L vs L5100LM)이면 True
    - 명확히 다른 기종(예: L5100L vs KF5600)이면 False -> NEEDS_REVIEW 분기
    """
    det = _normalize_model_token(detected_model)
    if not det or len(det) < 2:
        return None

    candidates = [
        tok
        for tok in (
            _normalize_model_token(order_model_name),
            _normalize_model_token(order_model_code),
        )
        if tok and len(tok) >= 2
    ]
    if not candidates:
        return None

    for cand in candidates:
        if det == cand:
            return True
        if len(det) >= 3 and len(cand) >= 3 and (det in cand or cand in det):
            return True
    return False


def _find_order_by_serial(db: Session, normalized_sn: str) -> Optional[models.Order]:
    # 1차: 정확한 대문자·공백제거 S/N 일치
    order = (
        db.execute(
            select(models.Order)
            .options(joinedload(models.Order.product_model), joinedload(models.Order.dealer_company))
            .where(func.upper(func.trim(models.Order.serial_number)) == normalized_sn)
        )
        .scalars()
        .first()
    )
    if order is not None:
        return order

    # 2차: 하이픈 누락/오타(예: G11120028 vs G1112-0028) 보정 매칭
    target_compact = _compact_alnum(normalized_sn)
    if len(target_compact) < 5:
        return None
    candidates = (
        db.execute(
            select(models.Order)
            .options(joinedload(models.Order.product_model), joinedload(models.Order.dealer_company))
            .where(models.Order.serial_number.isnot(None))
        )
        .scalars()
        .all()
    )
    for cand in candidates:
        if _compact_alnum(cand.serial_number) == target_compact:
            return cand
    return None


def _parse_iso_date(date_str: Optional[str]) -> Optional[datetime.datetime]:
    """출고일(시간 정보 제외, YYYY-MM-DD 자정 고정) 파싱."""
    if not date_str:
        return None
    s = str(date_str).strip()
    m = re.match(r"^(20\d{2})[-./](\d{1,2})[-./](\d{1,2})", s)
    if m:
        try:
            return datetime.datetime(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    m_de = re.match(r"^(\d{1,2})\.(\d{1,2})\.(20\d{2})", s)
    if m_de:
        try:
            return datetime.datetime(int(m_de.group(3)), int(m_de.group(2)), int(m_de.group(1)))
        except ValueError:
            return None
    return None


def _format_date_only(dt: Optional[datetime.datetime]) -> Optional[str]:
    if not dt:
        return None
    return dt.strftime("%Y-%m-%d")


PICKUP_FILENAME_PREFIX = "Deliverynote"


def normalize_pickup_display_filename(
    display_filename: Optional[str],
    original_filename: Optional[str] = None,
) -> str:
    fname = (display_filename or original_filename or f"{PICKUP_FILENAME_PREFIX}.pdf").strip()
    if fname.lower().startswith("auslieferquittung_"):
        return f"{PICKUP_FILENAME_PREFIX}_{fname[len('Auslieferquittung_'):]}"
    if fname.lower() == "auslieferquittung.pdf":
        return f"{PICKUP_FILENAME_PREFIX}.pdf"
    return fname


def _build_display_filename(
    model_name: Optional[str],
    serial_number: Optional[str],
    pickup_dt: Optional[datetime.datetime],
    original_filename: str,
) -> str:
    parts = [PICKUP_FILENAME_PREFIX]
    if model_name:
        cleaned_model = re.sub(r"[^A-Za-z0-9_-]", "", str(model_name))
        if cleaned_model:
            parts.append(cleaned_model)
    if serial_number:
        cleaned_sn = re.sub(r"[^A-Za-z0-9_-]", "", str(serial_number))
        if cleaned_sn:
            parts.append(cleaned_sn)
    if pickup_dt:
        parts.append(pickup_dt.strftime("%Y-%m-%d"))
    if len(parts) == 1:
        return original_filename
    return "_".join(parts) + ".pdf"


def _build_invoice_display_filename(
    model_name: Optional[str],
    serial_number: Optional[str],
    reference_no: Optional[str],
    sales_month: Optional[str],
    original_filename: str,
) -> str:
    parts = ["Invoice"]
    if model_name:
        cleaned_model = re.sub(r"[^A-Za-z0-9_-]", "", str(model_name))
        if cleaned_model:
            parts.append(cleaned_model)
    if serial_number:
        cleaned_sn = re.sub(r"[^A-Za-z0-9_-]", "", str(serial_number))
        if cleaned_sn:
            parts.append(cleaned_sn)
    elif reference_no:
        cleaned_po = re.sub(r"[^A-Za-z0-9_-]", "", str(reference_no))
        if cleaned_po:
            parts.append(cleaned_po)
    if sales_month:
        cleaned_sm = re.sub(r"[^A-Za-z0-9_-]", "-", str(sales_month).strip()).strip("-")
        if cleaned_sm:
            parts.append(cleaned_sm)
    if len(parts) == 1:
        return _safe_ascii_filename(original_filename or "Invoice.pdf")
    return "_".join(parts) + ".pdf"


def _build_customs_display_name(
    model_name: Optional[str],
    serial_number: Optional[str],
    clearance_dt: Optional[datetime.datetime],
    original_filename: str,
) -> str:
    parts = ["Customs"]
    if model_name:
        cleaned_model = re.sub(r"[^A-Za-z0-9_-]", "", str(model_name))
        if cleaned_model:
            parts.append(cleaned_model)
    if serial_number:
        cleaned_sn = re.sub(r"[^A-Za-z0-9_-]", "", str(serial_number))
        if cleaned_sn:
            parts.append(cleaned_sn)
    if clearance_dt:
        parts.append(clearance_dt.strftime("%Y-%m-%d"))
    if len(parts) == 1:
        return original_filename or "Customs.pdf"
    return "_".join(parts) + ".pdf"


def _resolve_document_display_filename(doc: models.OrderDocument) -> str:
    if doc.doc_type == models.DocumentType.PICKUP_SLIP:
        return normalize_pickup_display_filename(doc.display_filename, doc.original_filename)
    if doc.doc_type == models.DocumentType.CUSTOMS:
        return (doc.display_filename or doc.original_filename or "Customs.pdf").strip()
    fallback = "Invoice.pdf" if doc.doc_type == models.DocumentType.INVOICE else "document.pdf"
    return (doc.display_filename or doc.original_filename or fallback).strip()


def _verify_webhook_secret(x_inbound_secret: Optional[str]) -> None:
    expected = os.getenv("INBOUND_WEBHOOK_SECRET", "")
    if not expected:
        raise HTTPException(
            status_code=500,
            detail="서버에 INBOUND_WEBHOOK_SECRET이 설정되지 않았습니다.",
        )
    if not x_inbound_secret or not hmac.compare_digest(x_inbound_secret, expected):
        raise HTTPException(
            status_code=401,
            detail="유효하지 않은 Webhook 인증 헤더입니다.",
        )


def _extract_recipient_from_doc(doc: models.OrderDocument) -> Optional[str]:
    if isinstance(doc.extracted_json, dict):
        rec = doc.extracted_json.get("recipient")
        if rec and str(rec).strip():
            return str(rec).strip()
    return None


def _extract_match_meta_from_doc(doc: models.OrderDocument) -> Dict[str, Any]:
    if isinstance(doc.extracted_json, dict):
        meta = doc.extracted_json.get("_matching")
        if isinstance(meta, dict):
            return meta
    return {}


def _summarize_ocr_error(raw_error: Optional[str]) -> Optional[str]:
    if not raw_error or not str(raw_error).strip():
        return None
    text = str(raw_error).strip()
    # 1) 선두 HTTP 상태 코드 + 상태명 추출 (예: "404 NOT_FOUND. {'error': ...}" -> "404 NOT_FOUND")
    m_lead = re.match(r"^(\d{3})\s+([A-Z][A-Z0-9_ -]{1,35}?)(?:\s*[.:{]|$)", text)
    if m_lead:
        return f"{m_lead.group(1)} {m_lead.group(2).strip()}"
    # 2) dict/JSON 문자열 내부의 code + status 추출
    m_code = re.search(r"['\"]?code['\"]?\s*[:=]\s*(\d{3})\b", text)
    m_status = re.search(r"['\"]?status['\"]?\s*[:=]\s*['\"]([A-Z0-9_]+)['\"]", text)
    if m_code and m_status:
        return f"{m_code.group(1)} {m_status.group(1)}"
    if m_code:
        return f"HTTP {m_code.group(1)}"
    # 3) 일반 오류는 JSON 상세 덤프·줄바꿈 제외 후 간결하게 반환
    compact = re.split(r"[\r\n]|\.\s*\{|\s+\{", text, maxsplit=1)[0].strip().rstrip(".")
    if not compact:
        compact = text.splitlines()[0].strip()
    return compact if len(compact) <= 80 else compact[:77] + "..."


def _extract_ocr_error_from_doc(doc: models.OrderDocument) -> Optional[str]:
    if isinstance(doc.extracted_json, dict):
        return _summarize_ocr_error(doc.extracted_json.get("error"))
    return None


def _deduplicate_extracted_machines(extracted: Dict[str, Any]) -> List[Dict[str, Optional[str]]]:
    raw_machines = extracted.get("machines") or []
    dedup_machines: List[Dict[str, Optional[str]]] = []
    seen_sns = set()
    for m in raw_machines:
        if not isinstance(m, dict):
            continue
        sn = _norm_sn(m.get("serial_number"))
        if sn and sn not in seen_sns:
            seen_sns.add(sn)
            dedup_machines.append(
                {
                    "serial_number": sn,
                    "model": (m.get("model") or "").strip() or None,
                }
            )
    if not dedup_machines:
        dedup_machines = [{"serial_number": None, "model": None}]
    return dedup_machines


def _match_machine_to_order(
    db: Session,
    sn: Optional[str],
    model_str: Optional[str],
    extracted: Dict[str, Any],
    pickup_dt: Optional[datetime.datetime] = None,
) -> Tuple[Optional[models.Order], models.DocumentMatchStatus, Dict[str, Any], bool]:
    """
    추출된 S/N · 모델명 · 픽업 날짜를 DB 주문과 3중 교차 검증합니다.
    반환: (linked_order, match_status, doc_extracted, should_auto_apply)
    - S/N 일치 + 모델명 일치(model_ok is True) + 픽업 날짜 존재 시에만 AUTO_MATCHED & 자동 즉시 반영(True)
    - 그 외(S/N 미발견/미인식, 모델 불일치/미확인, 픽업 날짜 누락)는 NEEDS_REVIEW로 검수 함 분기
    """
    matched_order = _find_order_by_serial(db, sn) if sn else None
    doc_extracted = dict(extracted)
    linked_order: Optional[models.Order] = None
    match_status = models.DocumentMatchStatus.NEEDS_REVIEW
    should_auto_apply = False

    if matched_order is not None:
        order_model_name = (
            matched_order.product_model.model_name
            if matched_order.product_model
            else None
        )
        order_model_code = (
            matched_order.product_model.model_code
            if matched_order.product_model
            else None
        )
        model_ok = _models_are_compatible(model_str, order_model_name, order_model_code)

        if model_ok is False:
            # S/N은 존재하나 모델명이 명백히 불일치 -> 오매칭 방지를 위해 검수 함 분기
            doc_extracted["_matching"] = {
                "reason": "model_mismatch",
                "model_verified": False,
                "suggested_order_id": matched_order.id,
                "suggested_reference_no": matched_order.reference_no,
                "suggested_model": order_model_name,
                "suggested_sn": matched_order.serial_number,
            }
        elif model_ok is None:
            # S/N은 존재하나 PDF에서 모델명 교차 확인 불가 -> 안전하게 검수 함 분기
            doc_extracted["_matching"] = {
                "reason": "model_unverified",
                "model_verified": False,
                "suggested_order_id": matched_order.id,
                "suggested_reference_no": matched_order.reference_no,
                "suggested_model": order_model_name,
                "suggested_sn": matched_order.serial_number,
            }
        elif pickup_dt is None:
            # S/N·모델 모두 일치하나 픽업 날짜 누락 -> 수동 입력을 위해 검수 함 분기
            doc_extracted["_matching"] = {
                "reason": "missing_pickup_date",
                "model_verified": True,
                "suggested_order_id": matched_order.id,
                "suggested_reference_no": matched_order.reference_no,
                "suggested_model": order_model_name,
                "suggested_sn": matched_order.serial_number,
            }
        else:
            # S/N + 모델명 + 픽업 날짜 3중 검증 통과 -> 즉시 자동 반영 대상
            doc_extracted["_matching"] = {
                "reason": "sn_model_and_date_matched",
                "model_verified": True,
                "matched_model": order_model_name,
            }
            linked_order = matched_order
            match_status = models.DocumentMatchStatus.AUTO_MATCHED
            should_auto_apply = True
    else:
        doc_extracted["_matching"] = {
            "reason": "sn_not_found" if sn else "sn_unrecognized",
            "model_verified": False,
        }

    return linked_order, match_status, doc_extracted, should_auto_apply


def _apply_auto_matched_pickup_to_order(
    doc: models.OrderDocument,
    order: models.Order,
    pickup_dt: datetime.datetime,
    now: datetime.datetime,
) -> None:
    """
    방식 A (자동 매칭 즉시 반영):
    S/N + 모델명 + 픽업 날짜 3중 검증 통과 시 orders.pickup_date에 즉시 자동 반영하고
    검수 함 대기 대상에서 제외합니다(pickup_applied_to_order=True).
    - orders.current_status는 [WIA 창고]에서 확인 및 출고 처리 가능하도록 기존 상태 유지.
    - 창고 5종 정규화 정책 보호: 공식 4개 창고만 빈 칸 보완.
    """
    doc.order_id = order.id
    doc.match_status = models.DocumentMatchStatus.AUTO_MATCHED
    doc.pickup_applied_to_order = True
    doc.pickup_applied_at = now
    doc.detected_pickup_date = pickup_dt

    order_model_name = order.product_model.model_name if order.product_model else doc.detected_model
    order_sn = order.serial_number or doc.detected_serial_number
    doc.display_filename = _build_display_filename(
        order_model_name,
        order_sn,
        pickup_dt,
        doc.original_filename,
    )

    order.pickup_date = pickup_dt

    normalized_wh = normalize_warehouse_value(doc.detected_warehouse)
    if (
        normalized_wh
        and normalized_wh != EXPLICIT_EMPTY_WAREHOUSE
        and (not order.warehouse or order.warehouse == EXPLICIT_EMPTY_WAREHOUSE)
    ):
        order.warehouse = normalized_wh


def _apply_auto_matched_customs_to_order(
    doc: models.OrderDocument,
    order: models.Order,
    clearance_dt: datetime.datetime,
    now: datetime.datetime,
) -> None:
    """
    통관서류 자동 매칭 즉시 반영:
    S/N + 모델명 + 통관 완료 일자(Überlassungsdatum) 3중 검증 통과 시
    orders.customs_clearance_date에 즉시 반영하고 검수 함 대기에서 제외합니다.
    """
    doc.order_id = order.id
    doc.match_status = models.DocumentMatchStatus.AUTO_MATCHED
    doc.pickup_applied_to_order = True
    doc.pickup_applied_at = now
    doc.detected_pickup_date = clearance_dt

    order_model_name = order.product_model.model_name if order.product_model else doc.detected_model
    order_sn = order.serial_number or doc.detected_serial_number
    doc.display_filename = _build_customs_display_name(
        order_model_name,
        order_sn,
        clearance_dt,
        doc.original_filename,
    )

    order.customs_clearance_date = clearance_dt


async def _cleanup_customs_temp_r2(storage_key: Optional[str], db: Session) -> bool:
    """
    통관서류는 시스템 내 PDF 다운로드 기능을 제공하지 않으므로,
    검수 대기(NEEDS_REVIEW) 중인 통관 문서나 타 문서가 더 이상 해당 storage_key를
    필요로 하지 않는 즉시 R2 임시 PDF 객체를 삭제합니다.
    """
    if not storage_key:
        return False
    still_needed = (
        db.execute(
            select(models.OrderDocument.id)
            .where(
                models.OrderDocument.storage_key == storage_key,
                (
                    (models.OrderDocument.doc_type != models.DocumentType.CUSTOMS)
                    | (
                        (models.OrderDocument.doc_type == models.DocumentType.CUSTOMS)
                        & (models.OrderDocument.match_status == models.DocumentMatchStatus.NEEDS_REVIEW)
                        & (models.OrderDocument.pickup_applied_to_order == False)  # noqa: E712
                    )
                ),
            )
            .limit(1)
        )
        .scalar()
    )
    if still_needed is not None:
        return False
    try:
        await asyncio.to_thread(delete_r2_object, storage_key)
        return True
    except Exception as exc:
        logger.warning("통관서류 R2 임시 PDF 정리 실패 (key=%s): %s", storage_key, exc)
        return False


def _customs_attachment_priority(att: InboundAttachmentMeta) -> Tuple[int, str]:
    """Sendungszusammenfassung PDF를 Steuerbescheid보다 우선 판독하도록 정렬 키를 반환합니다."""
    fname = (att.original_filename or "").lower()
    if "sendungszusammenfassung" in fname or "zusammenfassung" in fname:
        return (0, fname)
    if "steuerbescheid" in fname or "einfuhrabgabenbescheid" in fname or "bescheid" in fname:
        return (2, fname)
    return (1, fname)


_EU_MRN_PATTERN = re.compile(r"(?<![A-Z0-9])(\d{2}[A-Z]{2}[A-Z0-9]{12,16})(?![A-Z0-9])")


def _is_steuerbescheid_filename(filename: Optional[str]) -> bool:
    fname = (filename or "").lower()
    if "sendungszusammenfassung" in fname or "zusammenfassung" in fname:
        return False
    return any(tok in fname for tok in ("steuerbescheid", "einfuhrabgabenbescheid", "bescheid"))


def _extract_mrns_from_text(text: Optional[str]) -> List[str]:
    if not text:
        return []
    return list(dict.fromkeys(_EU_MRN_PATTERN.findall(str(text).upper())))


def _should_preskip_companion_customs_pdf(
    att: InboundAttachmentMeta,
    matched_mrns: set[str],
    matched_sns: set[str],
    email_subject: str,
    total_attachments: int,
    has_primary_matched: bool,
) -> Optional[str]:
    """
    1번째 PDF(Sendungszusammenfassung 등)가 자동 매칭 완료된 상태에서,
    동반 2번째 PDF(Steuerbescheid)의 파일명 또는 메일 제목에서 동일 MRN/S/N이 확인되면
    Gemini OCR 호출 전에 선(先)스킵 사유를 반환합니다. (처리 속도 2배, API 호출량 50% 절감)
    - 파일명에 이미 매칭된 MRN과 다른 MRN이 명시되어 있으면 절대 스킵하지 않습니다.
    """
    if not has_primary_matched:
        return None
    if not _is_steuerbescheid_filename(att.original_filename):
        return None

    matched_mrn_compacts = {
        _compact_alnum(m) for m in matched_mrns if len(_compact_alnum(m)) >= 10
    }
    matched_sn_compacts = {
        _compact_alnum(s) for s in matched_sns if len(_compact_alnum(s)) >= 6
    }

    fname_raw = att.original_filename or ""
    fname_compact = _compact_alnum(fname_raw)
    fname_mrns = _extract_mrns_from_text(fname_raw)

    # 1) 파일명에 MRN이 명시되어 있는데, 아직 매칭되지 않은 타 MRN이라면 절대 스킵 금지
    if fname_mrns:
        if any(_compact_alnum(m) not in matched_mrn_compacts for m in fname_mrns):
            return None
        return "filename_mrn_matched"

    # 2) 파일명(알파벳+숫자 정규화)에 기매칭 MRN 또는 S/N이 직접 포함된 경우 (다건 메일에서도 안전)
    if any(m in fname_compact for m in matched_mrn_compacts):
        return "filename_mrn_matched"
    if any(s in fname_compact for s in matched_sn_compacts):
        return "filename_sn_matched"

    # 3) 정확히 2-PDF 단일 페어 메일(Sendungszusammenfassung + Steuerbescheid)이고
    #    메일 제목에 기매칭 MRN 또는 S/N이 확인되는 경우 선스킵
    if total_attachments == 2:
        subject_compact = _compact_alnum(email_subject)
        if any(m in subject_compact for m in matched_mrn_compacts):
            return "subject_mrn_matched"
        if any(s in subject_compact for s in matched_sn_compacts):
            return "subject_sn_matched"

    return None


def auto_apply_pending_matched_pickup_slips(db: Session) -> Dict[str, int]:
    """
    서버 기동 시 기존에 AUTO_MATCHED + pickup_applied_to_order=False로 검수 함에 남아 있던
    출고증을 방식 A 기준으로 정리합니다.
    - S/N + 모델 일치 + 픽업 날짜 존재 -> orders.pickup_date에 즉시 자동 반영(검수 함 해제)
    - 모델 미검증 또는 픽업 날짜 누락 -> NEEDS_REVIEW로 정규화하여 검수 함 유지
    """
    pending_auto_docs = (
        db.execute(
            select(models.OrderDocument)
            .options(
                joinedload(models.OrderDocument.order).joinedload(models.Order.product_model),
            )
            .where(
                models.OrderDocument.doc_type == models.DocumentType.PICKUP_SLIP,
                models.OrderDocument.pickup_applied_to_order == False,  # noqa: E712
                models.OrderDocument.match_status == models.DocumentMatchStatus.AUTO_MATCHED,
            )
        )
        .scalars()
        .all()
    )
    if not pending_auto_docs:
        return {"auto_applied": 0, "moved_to_review": 0}

    now = datetime.datetime.utcnow()
    auto_applied = 0
    moved_to_review = 0

    for doc in pending_auto_docs:
        order = doc.order
        if order is None:
            doc.match_status = models.DocumentMatchStatus.NEEDS_REVIEW
            moved_to_review += 1
            continue

        order_model_name = order.product_model.model_name if order.product_model else None
        order_model_code = order.product_model.model_code if order.product_model else None
        match_meta = _extract_match_meta_from_doc(doc)
        model_ok = _models_are_compatible(doc.detected_model, order_model_name, order_model_code)
        model_verified = bool(model_ok is True or match_meta.get("model_verified") is True)

        if model_verified and doc.detected_pickup_date is not None:
            _apply_auto_matched_pickup_to_order(doc, order, doc.detected_pickup_date, now)
            auto_applied += 1
        else:
            meta = dict(doc.extracted_json) if isinstance(doc.extracted_json, dict) else {}
            reason = "missing_pickup_date" if model_verified else ("model_mismatch" if model_ok is False else "model_unverified")
            meta["_matching"] = {
                "reason": reason,
                "model_verified": model_verified,
                "suggested_order_id": order.id,
                "suggested_reference_no": order.reference_no,
                "suggested_model": order_model_name,
                "suggested_sn": order.serial_number,
            }
            doc.extracted_json = meta
            doc.order_id = None
            doc.match_status = models.DocumentMatchStatus.NEEDS_REVIEW
            moved_to_review += 1

    db.commit()
    return {"auto_applied": auto_applied, "moved_to_review": moved_to_review}


def _is_dealer_user(user: Optional[models.CustomUser]) -> bool:
    if not user or getattr(user, "role", None) is None:
        return False
    role_val = user.role.value if hasattr(user.role, "value") else str(user.role)
    return str(role_val).strip().upper() == "DEALER"


def _assert_dealer_owns_order(
    current_user: Optional[models.CustomUser],
    order: Optional[models.Order],
) -> None:
    """
    [RBAC 강제 격리] DEALER 권한 사용자는 본인 딜러사 소유 주문의 출고증만 조회·다운로드할 수 있습니다.
    """
    if not _is_dealer_user(current_user):
        return
    if not current_user.dealer_company_id:
        raise HTTPException(
            status_code=403,
            detail="해당 장비의 픽업 출고증에 대한 열람 권한이 없습니다.",
        )
    if order is None or order.dealer_company_id != current_user.dealer_company_id:
        raise HTTPException(
            status_code=403,
            detail="본인 딜러사 소속 장비의 픽업 출고증만 열람·다운로드할 수 있습니다.",
        )


# =============================================================================
# 5. FastAPI 라우터 팩토리
# =============================================================================
def create_warehouse_inbound_router(
    auth_dependency: Optional[Callable[..., Any]] = None,
    viewer_auth_dependency: Optional[Callable[..., Any]] = None,
) -> APIRouter:
    root_router = APIRouter(prefix="/api/warehouse", tags=["Warehouse Inbound & Documents"])
    # 관리자/RSM 전용 관리 기능(검수 함, 재판독, 확정, 제외) 보호
    user_deps = [Depends(auth_dependency)] if auth_dependency is not None else []
    # 문서 조회/다운로드 기능: viewer_auth_dependency가 지정되면 DEALER도 본인 소유 주문에 한해 허용
    read_auth_dep = viewer_auth_dependency or auth_dependency

    def _get_read_user_dep():
        if read_auth_dep is not None:
            return Depends(read_auth_dep)
        return Depends(lambda: None)

    # (1) Cloudflare Email Worker -> Render FastAPI 수신 Webhook
    @root_router.post("/inbound-pickup")
    async def receive_inbound_pickup_email(
        payload: InboundPickupEmailPayload,
        x_inbound_secret: Optional[str] = Header(None, alias="X-Inbound-Secret"),
        db: Session = Depends(get_db),
    ):
        _verify_webhook_secret(x_inbound_secret)

        if not payload.attachments:
            return JSONResponse({"status": "ignored", "reason": "no_attachments"})

        processed_docs: List[Dict[str, Any]] = []
        skipped_duplicates = 0

        for att in payload.attachments:
            # 중복 수신 체크 (email_message_id + file_sha256)
            existing_same = (
                db.execute(
                    select(models.OrderDocument).where(
                        models.OrderDocument.email_message_id == payload.email_message_id,
                        models.OrderDocument.file_sha256 == att.file_sha256,
                    )
                )
                .scalars()
                .first()
            )
            if existing_same is not None:
                skipped_duplicates += 1
                continue

            now = datetime.datetime.utcnow()
            try:
                pdf_bytes = await asyncio.to_thread(download_r2_bytes, att.storage_key)
                extracted = await asyncio.to_thread(
                    extract_pickup_slip_with_gemini,
                    pdf_bytes,
                    payload.subject,
                    payload.body_text,
                )
            except Exception as exc:
                logger.exception("출고증 PDF OCR 처리 실패 (%s): %s", att.storage_key, exc)
                extracted = {"error": str(exc), "machines": []}

            if not isinstance(extracted, dict):
                extracted = {"machines": []}

            pickup_dt = _parse_iso_date(extracted.get("pickup_date"))
            warehouse = (extracted.get("warehouse_name") or "").strip() or None
            doc_no = str(extracted.get("document_no") or "").strip() or None
            dedup_machines = _deduplicate_extracted_machines(extracted)

            for m_item in dedup_machines:
                sn = m_item["serial_number"]
                model_str = m_item["model"]
                linked_order, match_status, doc_extracted, should_auto_apply = _match_machine_to_order(
                    db, sn, model_str, extracted, pickup_dt=pickup_dt
                )

                effective_model = (
                    (linked_order.product_model.model_name if linked_order and linked_order.product_model else None)
                    or model_str
                )
                effective_sn = (linked_order.serial_number if linked_order and linked_order.serial_number else None) or sn
                display_name = _build_display_filename(
                    effective_model,
                    effective_sn,
                    pickup_dt,
                    att.original_filename,
                )

                doc = models.OrderDocument(
                    order_id=linked_order.id if linked_order else None,
                    doc_type=models.DocumentType.PICKUP_SLIP,
                    match_status=match_status,
                    storage_key=att.storage_key,
                    original_filename=att.original_filename,
                    display_filename=display_name,
                    file_size=att.file_size,
                    mime_type=att.mime_type,
                    file_sha256=att.file_sha256,
                    email_message_id=payload.email_message_id,
                    sender_email=payload.header_from or payload.envelope_from,
                    email_subject=payload.subject,
                    detected_serial_number=sn,
                    detected_model=model_str,
                    detected_pickup_date=pickup_dt,
                    detected_warehouse=warehouse,
                    document_no=doc_no,
                    extracted_json=doc_extracted,
                    pickup_applied_to_order=False,
                )
                db.add(doc)
                db.flush()

                if should_auto_apply and linked_order is not None and pickup_dt is not None:
                    _apply_auto_matched_pickup_to_order(doc, linked_order, pickup_dt, now)

                processed_docs.append(
                    {
                        "doc_id": doc.id,
                        "order_id": doc.order_id,
                        "reference_no": linked_order.reference_no if linked_order else None,
                        "detected_sn": sn,
                        "detected_model": model_str,
                        "detected_pickup_date": _format_date_only(pickup_dt),
                        "match_status": doc.match_status.value,
                        "auto_applied": bool(doc.pickup_applied_to_order),
                        "display_filename": doc.display_filename,
                    }
                )

        db.commit()
        return JSONResponse(
            {
                "status": "processed",
                "created_documents": len(processed_docs),
                "skipped_duplicates": skipped_duplicates,
                "documents": processed_docs,
            }
        )

    # (1-2) Cloudflare Email Worker -> Render FastAPI 통관서류(customs@wmeins.eu) 수신 Webhook
    @root_router.post("/inbound-customs")
    async def receive_inbound_customs_email(
        payload: InboundPickupEmailPayload,
        x_inbound_secret: Optional[str] = Header(None, alias="X-Inbound-Secret"),
        db: Session = Depends(get_db),
    ):
        _verify_webhook_secret(x_inbound_secret)

        if not payload.attachments:
            return JSONResponse({"status": "ignored", "reason": "no_attachments"})

        processed_docs: List[Dict[str, Any]] = []
        skipped_duplicates = 0
        deduplicated_companions = 0
        preskipped_companions = 0
        r2_cleaned_keys: List[str] = []

        # Sendungszusammenfassung을 Steuerbescheid보다 우선 판독
        sorted_attachments = sorted(payload.attachments, key=_customs_attachment_priority)
        total_attachments = len(sorted_attachments)
        matched_order_ids_in_email: set[int] = set()
        matched_mrns_in_email: set[str] = set()
        matched_sns_in_email: set[str] = set()
        pending_review_docs_in_email: List[models.OrderDocument] = []

        for att in sorted_attachments:
            existing_same = (
                db.execute(
                    select(models.OrderDocument).where(
                        models.OrderDocument.email_message_id == payload.email_message_id,
                        models.OrderDocument.file_sha256 == att.file_sha256,
                        models.OrderDocument.doc_type == models.DocumentType.CUSTOMS,
                    )
                )
                .scalars()
                .first()
            )
            if existing_same is not None:
                skipped_duplicates += 1
                continue

            # [최적화] 1번째 PDF(Sendungszusammenfassung) 자동 매칭 완료 후
            # 동반 2번째 PDF(Steuerbescheid)의 파일명/제목에 동일 MRN 또는 S/N이 확인되면
            # R2 다운로드 및 Gemini OCR 호출을 생략하고 임시 R2 파일만 즉시 정리합니다.
            preskip_reason = _should_preskip_companion_customs_pdf(
                att=att,
                matched_mrns=matched_mrns_in_email,
                matched_sns=matched_sns_in_email,
                email_subject=payload.subject or "",
                total_attachments=total_attachments,
                has_primary_matched=bool(matched_order_ids_in_email),
            )
            if preskip_reason is not None:
                deduplicated_companions += 1
                preskipped_companions += 1
                logger.info(
                    "통관 동반 PDF 선(先)스킵 (%s, 사유=%s) -> Gemini 호출 생략 및 임시 R2 정리",
                    att.original_filename,
                    preskip_reason,
                )
                if await _cleanup_customs_temp_r2(att.storage_key, db):
                    r2_cleaned_keys.append(att.storage_key)
                continue

            now = datetime.datetime.utcnow()
            try:
                pdf_bytes = await asyncio.to_thread(download_r2_bytes, att.storage_key)
                extracted = await asyncio.to_thread(
                    extract_customs_doc_with_gemini,
                    pdf_bytes,
                    payload.subject,
                    payload.body_text,
                )
            except Exception as exc:
                logger.exception("통관서류 PDF OCR 처리 실패 (%s): %s", att.storage_key, exc)
                extracted = {"error": str(exc), "machines": []}

            if not isinstance(extracted, dict):
                extracted = {"machines": []}

            clearance_dt = _parse_iso_date(extracted.get("clearance_date"))
            mrn = str(extracted.get("mrn") or extracted.get("atlas_registration_no") or "").strip() or None
            mrn_key = mrn.upper() if mrn else None
            broker_name = (extracted.get("broker_name") or "").strip() or None
            dedup_machines = _deduplicate_extracted_machines(extracted)

            # 동일 메일의 1번째 PDF(Sendungszusammenfassung 등)가 이미 동일 MRN 또는 동일 장비 전체를 자동 매칭 완료했다면
            # 동반 2번째 PDF(Steuerbescheid 등)는 중복 레코드를 만들지 않고 임시 R2 파일만 즉시 정리합니다.
            if mrn_key and mrn_key in matched_mrns_in_email and not extracted.get("error"):
                deduplicated_companions += 1
                if await _cleanup_customs_temp_r2(att.storage_key, db):
                    r2_cleaned_keys.append(att.storage_key)
                continue

            # 이미 같은 메일에서 자동 매칭된 주문이 있고 현재 PDF 판독이 실패했다면 불필요한 중복 검수 카드를 만들지 않음
            if extracted.get("error") and matched_order_ids_in_email:
                deduplicated_companions += 1
                if await _cleanup_customs_temp_r2(att.storage_key, db):
                    r2_cleaned_keys.append(att.storage_key)
                continue

            created_any_for_att = False
            auto_applied_in_att = False
            for m_item in dedup_machines:
                sn = m_item["serial_number"]
                model_str = m_item["model"]
                linked_order, match_status, doc_extracted, should_auto_apply = _match_machine_to_order(
                    db, sn, model_str, extracted, pickup_dt=clearance_dt
                )

                # 동일 메일 내 동반 PDF에서 이미 같은 주문이 자동 매칭된 경우 중복 레코드 생략
                if linked_order is not None and linked_order.id in matched_order_ids_in_email:
                    deduplicated_companions += 1
                    continue

                if isinstance(doc_extracted.get("_matching"), dict):
                    if doc_extracted["_matching"].get("reason") == "missing_pickup_date":
                        doc_extracted["_matching"]["reason"] = "missing_clearance_date"

                effective_model = (
                    (linked_order.product_model.model_name if linked_order and linked_order.product_model else None)
                    or model_str
                )
                effective_sn = (linked_order.serial_number if linked_order and linked_order.serial_number else None) or sn
                display_name = _build_customs_display_name(
                    effective_model,
                    effective_sn,
                    clearance_dt,
                    att.original_filename,
                )

                doc = models.OrderDocument(
                    order_id=linked_order.id if linked_order else None,
                    doc_type=models.DocumentType.CUSTOMS,
                    match_status=match_status,
                    storage_key=att.storage_key,
                    original_filename=att.original_filename,
                    display_filename=display_name,
                    file_size=att.file_size,
                    mime_type=att.mime_type or "application/pdf",
                    file_sha256=att.file_sha256,
                    email_message_id=payload.email_message_id,
                    sender_email=payload.header_from or payload.envelope_from,
                    email_subject=payload.subject,
                    detected_serial_number=sn,
                    detected_model=model_str,
                    detected_pickup_date=clearance_dt,
                    detected_warehouse=broker_name,
                    document_no=mrn,
                    extracted_json=doc_extracted,
                    pickup_applied_to_order=False,
                )
                db.add(doc)
                db.flush()
                created_any_for_att = True

                if should_auto_apply and linked_order is not None and clearance_dt is not None:
                    _apply_auto_matched_customs_to_order(doc, linked_order, clearance_dt, now)
                    matched_order_ids_in_email.add(linked_order.id)
                    if mrn_key:
                        matched_mrns_in_email.add(mrn_key)
                    if effective_sn:
                        matched_sns_in_email.add(effective_sn)
                    if sn:
                        matched_sns_in_email.add(sn)
                    auto_applied_in_att = True
                else:
                    pending_review_docs_in_email.append(doc)

                processed_docs.append(
                    {
                        "doc_id": doc.id,
                        "doc_type": doc.doc_type.value,
                        "order_id": doc.order_id,
                        "reference_no": linked_order.reference_no if linked_order else None,
                        "detected_sn": sn,
                        "detected_model": model_str,
                        "detected_clearance_date": _format_date_only(clearance_dt),
                        "mrn": mrn,
                        "match_status": doc.match_status.value,
                        "auto_applied": bool(doc.pickup_applied_to_order),
                        "display_filename": doc.display_filename,
                    }
                )

            # 2번째 PDF가 자동 매칭에 성공했다면, 같은 메일에서 판독 실패해 검수 대기 중이던 1번째 PDF는 자동 정리
            if auto_applied_in_att and pending_review_docs_in_email:
                still_pending: List[models.OrderDocument] = []
                for pdoc in pending_review_docs_in_email:
                    if pdoc.order_id is None or pdoc.order_id in matched_order_ids_in_email:
                        pdoc.match_status = models.DocumentMatchStatus.REJECTED
                        pmeta = dict(pdoc.extracted_json) if isinstance(pdoc.extracted_json, dict) else {}
                        pmeta["_reject_reason"] = "companion_pdf_auto_matched"
                        pdoc.extracted_json = pmeta
                        db.flush()
                        if await _cleanup_customs_temp_r2(pdoc.storage_key, db):
                            r2_cleaned_keys.append(pdoc.storage_key)
                    else:
                        still_pending.append(pdoc)
                pending_review_docs_in_email = still_pending

            # 검수 대기가 없는 경우(자동 매칭 완료 또는 동반 중복) 임시 통관 PDF를 R2에서 즉시 삭제
            db.flush()
            if not created_any_for_att or auto_applied_in_att:
                if await _cleanup_customs_temp_r2(att.storage_key, db):
                    r2_cleaned_keys.append(att.storage_key)

        db.commit()
        return JSONResponse(
            {
                "status": "processed",
                "created_documents": len(processed_docs),
                "skipped_duplicates": skipped_duplicates,
                "deduplicated_companions": deduplicated_companions,
                "preskipped_companions": preskipped_companions,
                "r2_cleaned_count": len(r2_cleaned_keys),
                "documents": processed_docs,
            }
        )

    # (2) WIA 창고 및 딜러 내 구매 내역: 특정 주문(order_id)의 출고증 목록 조회 (DEALER는 본인 소유 주문만 허용)
    @root_router.get("/orders/{order_id}/documents")
    async def list_order_documents(
        order_id: int,
        db: Session = Depends(get_db),
        current_user: Optional[models.CustomUser] = _get_read_user_dep(),
    ):
        order = (
            db.execute(
                select(models.Order)
                .options(
                    joinedload(models.Order.product_model),
                    joinedload(models.Order.dealer_company),
                )
                .where(models.Order.id == order_id)
            )
            .scalars()
            .first()
        )
        _assert_dealer_owns_order(current_user, order)

        doc_filters = [
            models.OrderDocument.order_id == order_id,
            models.OrderDocument.match_status != models.DocumentMatchStatus.REJECTED,
        ]
        if _is_dealer_user(current_user):
            doc_filters.append(
                models.OrderDocument.doc_type.in_([
                    models.DocumentType.PICKUP_SLIP,
                    models.DocumentType.INVOICE,
                ])
            )

        docs = (
            db.execute(
                select(models.OrderDocument)
                .where(*doc_filters)
                .order_by(models.OrderDocument.created_at.desc())
            )
            .scalars()
            .all()
        )

        order_model_name = order.product_model.model_name if order and order.product_model else None
        order_sn = order.serial_number if order else None
        order_dealer_name = order.dealer_company.name if order and order.dealer_company else None

        return [
            {
                "id": d.id,
                "order_id": d.order_id,
                "doc_type": d.doc_type.value,
                "match_status": d.match_status.value,
                "display_filename": _resolve_document_display_filename(d),
                "original_filename": d.original_filename,
                "file_size": d.file_size,
                "document_no": d.document_no,
                "detected_serial_number": d.detected_serial_number,
                "detected_model": d.detected_model,
                "detected_warehouse": d.detected_warehouse,
                "detected_pickup_date": _format_date_only(d.detected_pickup_date),
                "recipient": _extract_recipient_from_doc(d),
                "order_model_name": order_model_name,
                "order_serial_number": order_sn,
                "order_dealer_name": order_dealer_name,
                "model_sn_verified": bool(
                    _extract_match_meta_from_doc(d).get("model_verified")
                    or d.match_status == models.DocumentMatchStatus.CONFIRMED
                ),
                "pickup_applied_to_order": d.pickup_applied_to_order,
                "pickup_applied_at": _format_date_only(d.pickup_applied_at),
                "download_url": None if d.doc_type == models.DocumentType.CUSTOMS else f"/api/warehouse/documents/{d.id}/download",
                "download_url_json": None if d.doc_type == models.DocumentType.CUSTOMS else f"/api/warehouse/documents/{d.id}/download?mode=url",
                "created_at": d.created_at.isoformat() if d.created_at else None,
            }
            for d in docs
        ]

    # (3) WIA 창고 페이지 상단: 판독 실패·미매칭·모델 불일치·날짜 누락(NEEDS_REVIEW) 출고증/통관서류 노출
    @root_router.get("/documents/review-queue", dependencies=user_deps)
    async def list_pickup_review_queue(
        doc_type: Optional[str] = Query("ALL", description="ALL | PICKUP_SLIP | CUSTOMS"),
        db: Session = Depends(get_db),
    ):
        req_type = (doc_type or "ALL").strip().upper()
        if req_type == "PICKUP_SLIP":
            target_types = [models.DocumentType.PICKUP_SLIP]
        elif req_type == "CUSTOMS":
            target_types = [models.DocumentType.CUSTOMS]
        else:
            target_types = [models.DocumentType.PICKUP_SLIP, models.DocumentType.CUSTOMS]

        docs = (
            db.execute(
                select(models.OrderDocument)
                .options(
                    joinedload(models.OrderDocument.order).joinedload(models.Order.product_model),
                    joinedload(models.OrderDocument.order).joinedload(models.Order.dealer_company),
                )
                .where(
                    models.OrderDocument.doc_type.in_(target_types),
                    models.OrderDocument.pickup_applied_to_order == False,  # noqa: E712
                    models.OrderDocument.match_status == models.DocumentMatchStatus.NEEDS_REVIEW,
                )
                .order_by(models.OrderDocument.created_at.desc())
                .limit(100)
            )
            .scalars()
            .all()
        )
        result = []
        for d in docs:
            ord_obj = d.order
            match_meta = _extract_match_meta_from_doc(d)
            ext_meta = d.extracted_json if isinstance(d.extracted_json, dict) else {}
            is_customs = d.doc_type == models.DocumentType.CUSTOMS
            result.append(
                {
                    "id": d.id,
                    "doc_type": d.doc_type.value,
                    "order_id": d.order_id,
                    "match_status": d.match_status.value,
                    "display_filename": _resolve_document_display_filename(d),
                    "original_filename": d.original_filename,
                    "file_size": d.file_size,
                    "detected_serial_number": d.detected_serial_number,
                    "detected_model": d.detected_model,
                    "detected_pickup_date": _format_date_only(d.detected_pickup_date),
                    "detected_clearance_date": _format_date_only(d.detected_pickup_date) if is_customs else None,
                    "detected_warehouse": d.detected_warehouse,
                    "document_no": d.document_no,
                    "mrn": (d.document_no or ext_meta.get("mrn")) if is_customs else None,
                    "customs_office": ext_meta.get("customs_office") if is_customs else None,
                    "broker_name": (d.detected_warehouse or ext_meta.get("broker_name")) if is_customs else None,
                    "recipient": _extract_recipient_from_doc(d),
                    "email_subject": d.email_subject,
                    "sender_email": d.sender_email,
                    "ocr_error": _extract_ocr_error_from_doc(d),
                    "match_reason": match_meta.get("reason"),
                    "suggested_order_id": match_meta.get("suggested_order_id"),
                    "suggested_reference_no": match_meta.get("suggested_reference_no"),
                    "suggested_model": match_meta.get("suggested_model"),
                    "order_reference_no": ord_obj.reference_no if ord_obj else None,
                    "order_model_name": (
                        ord_obj.product_model.model_name if ord_obj and ord_obj.product_model else None
                    ),
                    "order_serial_number": ord_obj.serial_number if ord_obj else None,
                    "order_dealer_name": (
                        ord_obj.dealer_company.name if ord_obj and ord_obj.dealer_company else None
                    ),
                    "order_warehouse": ord_obj.warehouse if ord_obj else None,
                    "order_status": ord_obj.current_status.value if ord_obj and ord_obj.current_status else None,
                    "download_url": None if is_customs else f"/api/warehouse/documents/{d.id}/download",
                    "download_url_json": None if is_customs else f"/api/warehouse/documents/{d.id}/download?mode=url",
                    "created_at": d.created_at.isoformat() if d.created_at else None,
                }
            )
        return result

    # (3-2) 검수 함 출고증/통관서류 OCR 재판독 (R2 원본 PDF 재조회 -> Gemini OCR -> S/N·모델 재매칭)
    @root_router.post("/documents/{doc_id}/reprocess-ocr", dependencies=user_deps)
    async def reprocess_pickup_document_ocr(
        doc_id: int,
        db: Session = Depends(get_db),
    ):
        doc = db.get(models.OrderDocument, doc_id)
        if not doc:
            raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")
        if doc.doc_type not in (models.DocumentType.PICKUP_SLIP, models.DocumentType.CUSTOMS):
            raise HTTPException(status_code=400, detail="출고증(PICKUP_SLIP) 또는 통관서류(CUSTOMS)만 재판독할 수 있습니다.")
        if doc.pickup_applied_to_order or doc.match_status == models.DocumentMatchStatus.CONFIRMED:
            raise HTTPException(status_code=400, detail="이미 검수 확정된 문서는 재판독할 수 없습니다.")

        is_customs = doc.doc_type == models.DocumentType.CUSTOMS
        now = datetime.datetime.utcnow()
        try:
            pdf_bytes = await asyncio.to_thread(download_r2_bytes, doc.storage_key)
            extractor = extract_customs_doc_with_gemini if is_customs else extract_pickup_slip_with_gemini
            extracted = await asyncio.to_thread(
                extractor,
                pdf_bytes,
                doc.email_subject or "",
                "",
            )
        except Exception as exc:
            logger.exception("문서 PDF OCR 재판독 실패 (doc_id=%s, key=%s): %s", doc.id, doc.storage_key, exc)
            prev_meta = dict(doc.extracted_json) if isinstance(doc.extracted_json, dict) else {}
            prev_meta["error"] = str(exc)
            prev_meta["_reprocessed_at"] = now.isoformat()
            doc.extracted_json = prev_meta
            db.commit()
            return JSONResponse(
                {
                    "status": "ocr_failed",
                    "doc_id": doc.id,
                    "doc_type": doc.doc_type.value,
                    "match_status": doc.match_status.value,
                    "ocr_error": _extract_ocr_error_from_doc(doc),
                }
            )

        if not isinstance(extracted, dict):
            extracted = {"machines": []}
        if extracted.get("error"):
            prev_meta = dict(doc.extracted_json) if isinstance(doc.extracted_json, dict) else {}
            prev_meta["error"] = str(extracted.get("error"))
            prev_meta["_reprocessed_at"] = now.isoformat()
            doc.extracted_json = prev_meta
            db.commit()
            return JSONResponse(
                {
                    "status": "ocr_failed",
                    "doc_id": doc.id,
                    "doc_type": doc.doc_type.value,
                    "match_status": doc.match_status.value,
                    "ocr_error": _extract_ocr_error_from_doc(doc),
                }
            )

        if is_customs:
            event_dt = _parse_iso_date(extracted.get("clearance_date"))
            warehouse = (extracted.get("broker_name") or "").strip() or None
            doc_no = str(extracted.get("mrn") or extracted.get("atlas_registration_no") or "").strip() or None
        else:
            event_dt = _parse_iso_date(extracted.get("pickup_date"))
            warehouse = (extracted.get("warehouse_name") or "").strip() or None
            doc_no = str(extracted.get("document_no") or "").strip() or None
        dedup_machines = _deduplicate_extracted_machines(extracted)

        first = dedup_machines[0]
        first_sn = first["serial_number"]
        first_model = first["model"]
        linked_order, match_status, doc_extracted, should_auto_apply = _match_machine_to_order(
            db, first_sn, first_model, extracted, pickup_dt=event_dt
        )
        if is_customs and isinstance(doc_extracted.get("_matching"), dict):
            if doc_extracted["_matching"].get("reason") == "missing_pickup_date":
                doc_extracted["_matching"]["reason"] = "missing_clearance_date"
        doc_extracted.pop("error", None)
        doc_extracted["_reprocessed_at"] = now.isoformat()

        effective_model = (
            (linked_order.product_model.model_name if linked_order and linked_order.product_model else None)
            or first_model
        )
        effective_sn = (linked_order.serial_number if linked_order and linked_order.serial_number else None) or first_sn
        display_name = (
            _build_customs_display_name(effective_model, effective_sn, event_dt, doc.original_filename)
            if is_customs
            else _build_display_filename(effective_model, effective_sn, event_dt, doc.original_filename)
        )

        doc.order_id = linked_order.id if linked_order else None
        doc.match_status = match_status
        doc.detected_serial_number = first_sn
        doc.detected_model = first_model
        doc.detected_pickup_date = event_dt
        doc.detected_warehouse = warehouse
        doc.document_no = doc_no
        doc.display_filename = display_name
        doc.extracted_json = doc_extracted

        if should_auto_apply and linked_order is not None and event_dt is not None:
            if is_customs:
                _apply_auto_matched_customs_to_order(doc, linked_order, event_dt, now)
            else:
                _apply_auto_matched_pickup_to_order(doc, linked_order, event_dt, now)

        additional_created = 0
        auto_applied_additional = 0
        for extra in dedup_machines[1:]:
            extra_sn = extra["serial_number"]
            extra_model = extra["model"]
            if not extra_sn:
                continue
            dup_query = select(models.OrderDocument).where(
                models.OrderDocument.storage_key == doc.storage_key,
                models.OrderDocument.detected_serial_number == extra_sn,
                models.OrderDocument.match_status != models.DocumentMatchStatus.REJECTED,
            )
            if db.execute(dup_query).scalars().first() is not None:
                continue

            extra_order, extra_status, extra_extracted, extra_auto_apply = _match_machine_to_order(
                db, extra_sn, extra_model, extracted, pickup_dt=event_dt
            )
            if is_customs and isinstance(extra_extracted.get("_matching"), dict):
                if extra_extracted["_matching"].get("reason") == "missing_pickup_date":
                    extra_extracted["_matching"]["reason"] = "missing_clearance_date"
            extra_extracted.pop("error", None)
            extra_extracted["_reprocessed_at"] = now.isoformat()
            extra_eff_model = (
                (extra_order.product_model.model_name if extra_order and extra_order.product_model else None)
                or extra_model
            )
            extra_eff_sn = (extra_order.serial_number if extra_order and extra_order.serial_number else None) or extra_sn
            extra_display_name = (
                _build_customs_display_name(extra_eff_model, extra_eff_sn, event_dt, doc.original_filename)
                if is_customs
                else _build_display_filename(extra_eff_model, extra_eff_sn, event_dt, doc.original_filename)
            )
            extra_doc = models.OrderDocument(
                order_id=extra_order.id if extra_order else None,
                doc_type=doc.doc_type,
                match_status=extra_status,
                storage_key=doc.storage_key,
                original_filename=doc.original_filename,
                display_filename=extra_display_name,
                file_size=doc.file_size,
                mime_type=doc.mime_type,
                file_sha256=doc.file_sha256,
                email_message_id=doc.email_message_id,
                sender_email=doc.sender_email,
                email_subject=doc.email_subject,
                detected_serial_number=extra_sn,
                detected_model=extra_model,
                detected_pickup_date=event_dt,
                detected_warehouse=warehouse,
                document_no=doc_no,
                extracted_json=extra_extracted,
                pickup_applied_to_order=False,
            )
            db.add(extra_doc)
            db.flush()
            if extra_auto_apply and extra_order is not None and event_dt is not None:
                if is_customs:
                    _apply_auto_matched_customs_to_order(extra_doc, extra_order, event_dt, now)
                else:
                    _apply_auto_matched_pickup_to_order(extra_doc, extra_order, event_dt, now)
                auto_applied_additional += 1
            additional_created += 1

        db.commit()
        if is_customs and doc.pickup_applied_to_order:
            await _cleanup_customs_temp_r2(doc.storage_key, db)

        return JSONResponse(
            {
                "status": "reprocessed_and_applied" if doc.pickup_applied_to_order else "reprocessed",
                "doc_type": doc.doc_type.value,
                "auto_applied": bool(doc.pickup_applied_to_order),
                "auto_applied_additional": auto_applied_additional,
                "doc_id": doc.id,
                "order_id": doc.order_id,
                "reference_no": linked_order.reference_no if linked_order else None,
                "detected_sn": doc.detected_serial_number,
                "detected_model": doc.detected_model,
                "detected_pickup_date": _format_date_only(doc.detected_pickup_date),
                "detected_clearance_date": _format_date_only(doc.detected_pickup_date) if is_customs else None,
                "detected_warehouse": doc.detected_warehouse,
                "document_no": doc.document_no,
                "match_status": doc.match_status.value,
                "display_filename": doc.display_filename,
                "created_additional_documents": additional_created,
                "ocr_error": None,
            }
        )

    # (4) 출고증 검수 승인 및 orders.pickup_date / (선택) DISPATCHED 반영
    @root_router.post("/documents/{doc_id}/confirm-pickup", dependencies=user_deps)
    async def confirm_pickup_document(
        doc_id: int,
        req: ConfirmPickupRequest,
        db: Session = Depends(get_db),
    ):
        doc = db.get(models.OrderDocument, doc_id)
        if not doc:
            raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")

        target_order_id = req.order_id or doc.order_id
        if not target_order_id:
            raise HTTPException(status_code=400, detail="연결할 주문 ID(order_id)를 지정해 주세요.")

        order = (
            db.execute(
                select(models.Order)
                .options(
                    joinedload(models.Order.product_model),
                    joinedload(models.Order.dealer_company),
                )
                .where(models.Order.id == target_order_id)
            )
            .scalars()
            .first()
        )
        if not order:
            raise HTTPException(status_code=404, detail=f"주문(id={target_order_id})이 존재하지 않습니다.")

        applied_dt = _parse_iso_date(req.pickup_date) or doc.detected_pickup_date
        now = datetime.datetime.utcnow()

        doc.order_id = order.id
        doc.match_status = models.DocumentMatchStatus.CONFIRMED
        doc.pickup_applied_to_order = True
        doc.pickup_applied_at = now
        if applied_dt:
            doc.detected_pickup_date = applied_dt

        # 확정된 주문의 모델·S/N·출고일 기준으로 표준 파일명 보강
        order_model_name = order.product_model.model_name if order.product_model else doc.detected_model
        order_sn = order.serial_number or doc.detected_serial_number
        doc.display_filename = _build_display_filename(
            order_model_name,
            order_sn,
            applied_dt,
            doc.original_filename,
        )

        if applied_dt:
            order.pickup_date = applied_dt

        # [창고 5종 정규화 정책 보호]
        # orders.warehouse에는 공식 창고('Hamburg', 'Istanbul', 'Rotterdam', 'Russelsheim')만 반영하며,
        # 'TCO', 'rollbo' 등 창고 운영사명은 order_documents.detected_warehouse에만 보관합니다.
        normalized_wh = normalize_warehouse_value(doc.detected_warehouse)
        if (
            normalized_wh
            and normalized_wh != EXPLICIT_EMPTY_WAREHOUSE
            and (not order.warehouse or order.warehouse == EXPLICIT_EMPTY_WAREHOUSE)
        ):
            order.warehouse = normalized_wh

        if (
            req.update_order_status
            and order.current_status not in (models.OrderStatus.SOLD, models.OrderStatus.DISPATCHED)
        ):
            prev_status = order.current_status
            order.current_status = models.OrderStatus.DISPATCHED
            order.current_status_changed_at = now
            admin_user = (
                db.query(models.CustomUser)
                .filter(models.CustomUser.role == models.UserRole.SCM_ADMIN)
                .order_by(models.CustomUser.id.asc())
                .first()
            )
            if admin_user is not None:
                db.add(
                    models.OrderStatusHistory(
                        order_id=order.id,
                        from_status=prev_status,
                        to_status=models.OrderStatus.DISPATCHED,
                        direction=models.OrderDirection.FORWARD,
                        changed_by_id=admin_user.id,
                        changed_at=now,
                        reason=f"창고 출고증 검수 승인 ({doc.display_filename or doc.original_filename})",
                        snapshot={
                            "pickup_date": _format_date_only(order.pickup_date),
                            "doc_id": doc.id,
                            "document_no": doc.document_no,
                        },
                    )
                )

        db.commit()
        return {
            "status": "confirmed",
            "doc_id": doc.id,
            "order_id": order.id,
            "reference_no": order.reference_no,
            "serial_number": order.serial_number,
            "model_name": order_model_name,
            "dealer_name": order.dealer_company.name if order.dealer_company else None,
            "pickup_date": _format_date_only(order.pickup_date),
            "display_filename": doc.display_filename,
            "current_status": order.current_status.value,
        }

    # (4-2) 통관서류 검수 승인 및 orders.customs_clearance_date 반영 (+ R2 임시 PDF 자동 삭제)
    @root_router.post("/documents/{doc_id}/confirm-customs", dependencies=user_deps)
    async def confirm_customs_document(
        doc_id: int,
        req: ConfirmCustomsRequest,
        db: Session = Depends(get_db),
    ):
        doc = db.get(models.OrderDocument, doc_id)
        if not doc:
            raise HTTPException(status_code=404, detail="통관 문서를 찾을 수 없습니다.")
        if doc.doc_type != models.DocumentType.CUSTOMS:
            raise HTTPException(status_code=400, detail="통관서류(CUSTOMS) 문서만 확정할 수 있습니다.")

        target_order_id = req.order_id or doc.order_id
        if not target_order_id:
            raise HTTPException(status_code=400, detail="연결할 주문 ID(order_id)를 지정해 주세요.")

        order = (
            db.execute(
                select(models.Order)
                .options(
                    joinedload(models.Order.product_model),
                    joinedload(models.Order.dealer_company),
                )
                .where(models.Order.id == target_order_id)
            )
            .scalars()
            .first()
        )
        if not order:
            raise HTTPException(status_code=404, detail=f"주문(id={target_order_id})이 존재하지 않습니다.")

        now = datetime.datetime.utcnow()
        applied_dt = _parse_iso_date(req.clearance_date) or doc.detected_pickup_date or now

        doc.order_id = order.id
        doc.match_status = models.DocumentMatchStatus.CONFIRMED
        doc.pickup_applied_to_order = True
        doc.pickup_applied_at = now
        doc.detected_pickup_date = applied_dt

        order_model_name = order.product_model.model_name if order.product_model else doc.detected_model
        order_sn = order.serial_number or doc.detected_serial_number
        doc.display_filename = _build_customs_display_name(
            order_model_name,
            order_sn,
            applied_dt,
            doc.original_filename,
        )

        order.customs_clearance_date = applied_dt
        db.commit()

        # 확정 완료 후 다운로드 불필요한 임시 통관 PDF를 R2에서 자동 삭제
        await _cleanup_customs_temp_r2(doc.storage_key, db)

        return {
            "status": "confirmed",
            "doc_id": doc.id,
            "order_id": order.id,
            "reference_no": order.reference_no,
            "serial_number": order.serial_number,
            "model_name": order_model_name,
            "dealer_name": order.dealer_company.name if order.dealer_company else None,
            "clearance_date": _format_date_only(order.customs_clearance_date),
            "mrn": doc.document_no,
            "display_filename": doc.display_filename,
        }

    # (5) 검수 함 무관/중복 문서 제외 처리
    @root_router.post("/documents/{doc_id}/reject", dependencies=user_deps)
    async def reject_pickup_document(
        doc_id: int,
        req: Optional[RejectDocumentRequest] = None,
        db: Session = Depends(get_db),
    ):
        doc = db.get(models.OrderDocument, doc_id)
        if not doc:
            raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")

        is_customs = doc.doc_type == models.DocumentType.CUSTOMS
        storage_key = doc.storage_key
        doc.match_status = models.DocumentMatchStatus.REJECTED
        doc.order_id = None
        if req and req.reason:
            meta = dict(doc.extracted_json) if isinstance(doc.extracted_json, dict) else {}
            meta["_reject_reason"] = req.reason
            doc.extracted_json = meta

        db.commit()
        if is_customs:
            await _cleanup_customs_temp_r2(storage_key, db)
        return {"status": "rejected", "doc_id": doc.id}

    # (6) 보안 PDF 다운로드 (mode=url: 인증 fetch용 JSON Presigned URL / mode=presigned: 307 / mode=stream: 스트리밍)
    @root_router.get("/documents/{doc_id}/download")
    async def download_order_document(
        doc_id: int,
        mode: str = Query(
            "presigned",
            description="'url'(프론트엔드 인증 fetch용 JSON Presigned URL), 'presigned'(307 리다이렉트), 또는 'stream'(PDF 직접 스트리밍)",
        ),
        db: Session = Depends(get_db),
        current_user: Optional[models.CustomUser] = _get_read_user_dep(),
    ):
        doc = (
            db.execute(
                select(models.OrderDocument)
                .options(joinedload(models.OrderDocument.order))
                .where(models.OrderDocument.id == doc_id)
            )
            .scalars()
            .first()
        )
        if not doc:
            raise HTTPException(status_code=404, detail="요청한 문서를 찾을 수 없습니다.")
        if doc.doc_type == models.DocumentType.CUSTOMS:
            raise HTTPException(status_code=404, detail="통관서류 PDF는 다운로드 대상이 아니며 판독 완료 후 자동 정리됩니다.")

        if _is_dealer_user(current_user):
            if (
                doc.doc_type not in (models.DocumentType.PICKUP_SLIP, models.DocumentType.INVOICE)
                or doc.match_status == models.DocumentMatchStatus.REJECTED
                or doc.order_id is None
            ):
                raise HTTPException(
                    status_code=403,
                    detail="본인 딜러사 소속 장비의 출고증 및 인보이스만 다운로드할 수 있습니다.",
                )
            _assert_dealer_owns_order(current_user, doc.order)

        fname = _resolve_document_display_filename(doc)
        ascii_name = _safe_ascii_filename(fname)

        if mode == "stream":
            try:
                pdf_bytes = download_r2_bytes(doc.storage_key)
            except Exception as exc:
                logger.error("출고증 파일 읽기 실패 (doc_id=%s, key=%s): %s", doc_id, doc.storage_key, exc)
                raise HTTPException(status_code=404, detail="스토리지에서 출고증 PDF 파일을 찾을 수 없습니다.")

            encoded_name = quote(fname)
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type=doc.mime_type or "application/pdf",
                headers={
                    "Content-Disposition": f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{encoded_name}"
                },
            )

        if mode == "url":
            if _has_r2_config():
                signed_url = generate_r2_presigned_download_url(
                    storage_key=doc.storage_key,
                    download_filename=fname,
                    expires_in=300,
                )
                return JSONResponse(
                    {
                        "download_url": signed_url,
                        "filename": fname,
                        "expires_in": 300,
                        "storage_mode": "r2_presigned",
                    }
                )
            # R2 미설정(로컬 개발/테스트) 시 프론트엔드가 mode=stream으로 안전하게 내려받을 수 있도록 안내
            return JSONResponse(
                {
                    "download_url": None,
                    "fallback_stream_url": f"/api/warehouse/documents/{doc.id}/download?mode=stream",
                    "filename": fname,
                    "expires_in": 0,
                    "storage_mode": "local_stream",
                }
            )

        if not _has_r2_config():
            # 로컬 개발 시 stream으로 폴백
            try:
                pdf_bytes = download_r2_bytes(doc.storage_key)
            except Exception as exc:
                raise HTTPException(status_code=404, detail=f"출고증 PDF를 찾을 수 없습니다: {exc}")
            encoded_name = quote(fname)
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type=doc.mime_type or "application/pdf",
                headers={
                    "Content-Disposition": f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{encoded_name}"
                },
            )

        signed_url = generate_r2_presigned_download_url(
            storage_key=doc.storage_key,
            download_filename=fname,
            expires_in=300,
        )
        return RedirectResponse(url=signed_url, status_code=307)

    # (7) [판매목록] 관리자 인보이스(정산서) PDF R2 업로드 및 주문 연결
    @root_router.post("/orders/{order_id}/documents/invoice", dependencies=user_deps)
    async def upload_order_invoice_pdf(
        order_id: int,
        file: UploadFile = File(...),
        document_no: Optional[str] = Form(None),
        db: Session = Depends(get_db),
    ):
        order = (
            db.execute(
                select(models.Order)
                .options(
                    joinedload(models.Order.product_model),
                    joinedload(models.Order.dealer_company),
                )
                .where(models.Order.id == order_id)
            )
            .scalars()
            .first()
        )
        if not order:
            raise HTTPException(status_code=404, detail="해당 주문 건을 찾을 수 없습니다.")

        orig_name = (file.filename or "Invoice.pdf").strip()
        mime_type = (file.content_type or "application/pdf").strip().lower()
        if not orig_name.lower().endswith(".pdf") and "pdf" not in mime_type:
            raise HTTPException(status_code=400, detail="PDF 파일(.pdf)만 업로드할 수 있습니다.")

        file_bytes = await file.read()
        if not file_bytes:
            raise HTTPException(status_code=400, detail="빈 파일은 업로드할 수 없습니다.")
        if len(file_bytes) > 25 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="파일 크기는 최대 25MB까지 허용됩니다.")
        if not file_bytes.lstrip().startswith(b"%PDF"):
            raise HTTPException(status_code=400, detail="유효한 PDF 파일 형식이 아닙니다.")

        now = datetime.datetime.utcnow()
        file_sha256 = hashlib.sha256(file_bytes).hexdigest()
        safe_orig = _safe_ascii_filename(os.path.basename(orig_name))
        storage_key = f"warehouse/invoice/{now.strftime('%Y/%m')}/{file_sha256[:12]}_{safe_orig}"

        try:
            await asyncio.to_thread(upload_r2_bytes, storage_key, file_bytes, "application/pdf")
        except Exception as exc:
            logger.error("인보이스 PDF 업로드 실패 (order_id=%s, key=%s): %s", order_id, storage_key, exc)
            raise HTTPException(status_code=500, detail="인보이스 파일 저장 중 오류가 발생했습니다.")

        order_model_name = order.product_model.model_name if order.product_model else None
        display_name = _build_invoice_display_filename(
            model_name=order_model_name,
            serial_number=order.serial_number,
            reference_no=order.reference_no,
            sales_month=order.sales_month,
            original_filename=orig_name,
        )
        doc_no_clean = (document_no or "").strip() or None

        doc = models.OrderDocument(
            order_id=order.id,
            doc_type=models.DocumentType.INVOICE,
            match_status=models.DocumentMatchStatus.CONFIRMED,
            storage_key=storage_key,
            original_filename=orig_name,
            display_filename=display_name,
            file_size=len(file_bytes),
            mime_type="application/pdf",
            file_sha256=file_sha256,
            document_no=doc_no_clean,
            detected_serial_number=order.serial_number,
            detected_model=order_model_name,
            pickup_applied_to_order=False,
        )
        db.add(doc)
        db.commit()
        db.refresh(doc)

        return {
            "id": doc.id,
            "order_id": doc.order_id,
            "doc_type": doc.doc_type.value,
            "match_status": doc.match_status.value,
            "display_filename": _resolve_document_display_filename(doc),
            "original_filename": doc.original_filename,
            "file_size": doc.file_size,
            "document_no": doc.document_no,
            "download_url": f"/api/warehouse/documents/{doc.id}/download",
            "download_url_json": f"/api/warehouse/documents/{doc.id}/download?mode=url",
            "created_at": doc.created_at.isoformat() if doc.created_at else None,
        }

    # (8) 관리자 문서 삭제 (인보이스 PDF 삭제 등)
    @root_router.delete("/documents/{doc_id}", dependencies=user_deps)
    async def delete_order_document(
        doc_id: int,
        db: Session = Depends(get_db),
    ):
        doc = db.get(models.OrderDocument, doc_id)
        if not doc:
            raise HTTPException(status_code=404, detail="삭제할 문서를 찾을 수 없습니다.")

        storage_key = doc.storage_key
        db.delete(doc)
        db.commit()

        if storage_key:
            still_referenced = (
                db.execute(
                    select(models.OrderDocument.id)
                    .where(models.OrderDocument.storage_key == storage_key)
                    .limit(1)
                )
                .scalar()
            )
            if still_referenced is None:
                try:
                    await asyncio.to_thread(delete_r2_object, storage_key)
                except Exception as exc:
                    logger.warning("스토리지 문서 객체 삭제 실패 (doc_id=%s, key=%s): %s", doc_id, storage_key, exc)

        return {"status": "deleted", "doc_id": doc_id}

    return root_router
