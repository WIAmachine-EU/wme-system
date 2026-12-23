import os
import json
import io
import logging
import re
from datetime import datetime
from typing import Any, Dict, List, Optional
from PyPDF2 import PdfReader
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload
import pandas as pd

from database import SessionLocal
import models
from storage import default_storage
from utils.order_status_sync import apply_auto_order_status
from utils.pii_sanitizer import sanitize_text_for_ai_with_stats
from utils.system_timestamp import record_system_data_update

logger = logging.getLogger(__name__)

import asyncio
from aiolimiter import AsyncLimiter
from tenacity import retry, wait_exponential, stop_after_attempt, retry_if_exception_type

DEFAULT_CARGO_GEMINI_MODEL = (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"

gemini_key = os.getenv("GEMINI_API_KEY")
has_google_genai = False
try:
    from google import genai as google_genai_sdk
    from google.genai import types as google_genai_types
    if gemini_key:
        has_google_genai = True
except Exception:
    google_genai_sdk = None
    google_genai_types = None

try:
    import google.generativeai as legacy_genai
    if gemini_key:
        legacy_genai.configure(api_key=gemini_key)
        has_legacy_gemini = True
    else:
        has_legacy_gemini = False
except Exception:
    legacy_genai = None
    has_legacy_gemini = False

has_gemini = bool(gemini_key and (has_google_genai or has_legacy_gemini))


def get_text_from_pdf(file_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(file_bytes))
    text = ""
    for page in reader.pages:
        page_text = page.extract_text() or ""
        text += page_text + "\n"
    return text


gemini_limiter = AsyncLimiter(12, 60)


def _strip_json_code_fence(raw_text: str) -> str:
    content = (raw_text or "").strip()
    if content.startswith("```json"):
        content = content[7:]
    elif content.startswith("```"):
        content = content[3:]
    if content.endswith("```"):
        content = content[:-3]
    return content.strip()


@retry(
    wait=wait_exponential(multiplier=2, min=2, max=20),
    stop=stop_after_attempt(5)
)
async def generate_with_gemini(prompt: str, pdf_bytes: Optional[bytes] = None) -> str:
    async with gemini_limiter:
        if has_google_genai and google_genai_sdk is not None and google_genai_types is not None:
            def _call_new_sdk() -> str:
                client = google_genai_sdk.Client(api_key=gemini_key)
                if pdf_bytes:
                    contents = [
                        google_genai_types.Part.from_bytes(
                            data=pdf_bytes,
                            mime_type="application/pdf",
                        ),
                        prompt,
                    ]
                else:
                    contents = prompt
                resp = client.models.generate_content(
                    model=DEFAULT_CARGO_GEMINI_MODEL,
                    contents=contents,
                    config=google_genai_types.GenerateContentConfig(temperature=0.0),
                )
                return (resp.text or "").strip()

            return await asyncio.to_thread(_call_new_sdk)

        if has_legacy_gemini and legacy_genai is not None:
            model = legacy_genai.GenerativeModel(
                DEFAULT_CARGO_GEMINI_MODEL,
                generation_config={"temperature": 0.0},
            )
            response = await model.generate_content_async(prompt)
            return (response.text or "").strip()

        raise RuntimeError("GEMINI_API_KEY is not configured.")


async def parse_with_llm_async(text: str, pdf_bytes: Optional[bytes] = None) -> List[dict]:
    """
    Extracts Cargo Details using LLM (Gemini API) asynchronously.
    Applies GDPR PII sanitization before external transmission.
    Supports multimodal PDF fallback when embedded PDF text is empty (scanned PDFs).
    Fallback to a mock if API key is not present.
    """
    sanitized_text, pii_stats = sanitize_text_for_ai_with_stats(text or "")
    logger.info(
        "[GDPR PII Sanitizer] ai_cargo_parser sanitized payload before LLM call: "
        "emails_redacted=%d, phones_redacted=%d",
        pii_stats["emails_redacted"],
        pii_stats["phones_redacted"],
    )

    if has_gemini:
        use_pdf_multimodal = bool(pdf_bytes and len(sanitized_text.strip()) < 30 and has_google_genai)
        base_instruction = """
        Extract the cargo details from the following warehouse receipt document (Einlagerungsmeldung).
        We need a JSON array of objects representing each item box.
        Each object MUST have the following keys:
        - "serial_number": The machine S/N (e.g. G1373-0046)
        - "reference_no": The P/O number if present on the document (e.g. F25-12-68 or A26-06-03), otherwise null
        - "item": "MACHINE" for main machine, or "CC" for Chip Conveyor
        - "qty": integer (e.g. 1)
        - "box_no": The C/No. (e.g. "1/2" or "2/2")
        - "dimensions": The dimensions (e.g. "590 x 228 x 250 CM")
        - "net_weight": The Net Weight in KG (e.g. "10.500 KG")
        - "gross_weight": The Gross Weight in KG (e.g. "11.000 KG")

        Output ONLY a valid JSON array. Do not include markdown code blocks.
        """
        if use_pdf_multimodal:
            content = await generate_with_gemini(base_instruction, pdf_bytes=pdf_bytes)
        else:
            prompt = f"{base_instruction}\n\nText:\n{sanitized_text}"
            content = await generate_with_gemini(prompt)

        cleaned = _strip_json_code_fence(content)
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, list) else []
    
    # --- FALLBACK MOCK FOR DEMO PURPOSES ---
    logger.warning("Using mock LLM parser since GEMINI_API_KEY is not configured.")
    if "G1373-0046" in sanitized_text or "L4000LMC" in sanitized_text:
        return [
            {
                "serial_number": "G1373-0046",
                "item": "MACHINE",
                "qty": 1,
                "box_no": "1/2",
                "dimensions": "590 x 228 x 250 CM",
                "net_weight": "10500",
                "gross_weight": "11000"
            },
            {
                "serial_number": "G1373-0046",
                "item": "CC",
                "qty": 1,
                "box_no": "2/2",
                "dimensions": "550 x 224 x 190 CM",
                "net_weight": "1500",
                "gross_weight": "1800"
            }
        ]
    return []

def _extract_excel(file_bytes: bytes) -> List[dict]:
    extracted = []
    df = pd.read_excel(io.BytesIO(file_bytes), sheet_name=0)
    header_idx = -1
    for i, row in df.iterrows():
        if any('호기' in str(val) or 'S/O' in str(val) for val in row.values):
            header_idx = i
            break
    
    if header_idx != -1:
        df.columns = df.iloc[header_idx]
        df = df.iloc[header_idx+1:].reset_index(drop=True)
        
        for _, row in df.iterrows():
            sn = str(row.get('호기', '')).strip()
            if pd.isna(sn) or not sn or sn == '//':
                continue
                
            item_type = str(row.get('구성품', '')).strip()
            item_mapped = "MACHINE" if "본기" in item_type or "Machine" in item_type else "CC"
            
            extracted.append({
                "serial_number": sn,
                "item": item_mapped,
                "qty": 1,
                "box_no": str(row.get('BOX NO', '')).strip(),
                "dimensions": str(row.get('DIMENSION', '')).strip(),
                "net_weight": str(row.get('N*W', '')).strip(),
                "gross_weight": str(row.get('G*W', '')).strip()
            })
    return extracted

def _compact_token(val: Optional[str]) -> str:
    return re.sub(r"[^A-Z0-9]+", "", str(val or "").strip().upper())


def _update_db(
    extracted_data: List[dict],
    source_filename: Optional[str] = None,
    actor_user_id: Optional[int] = None,
) -> Dict[str, Any]:
    db = SessionLocal()
    try:
        updated_sns = set()
        extracted_pos = set()
        saved_cargo_details = 0

        for data in extracted_data:
            if not isinstance(data, dict):
                continue
            raw_sn = str(data.get("serial_number") or "").strip()
            raw_po = str(data.get("reference_no") or "").strip()
            if raw_po and raw_po.lower() not in ("null", "none", "nan", "-"):
                extracted_pos.add(raw_po.upper())
            if not raw_sn or raw_sn.lower() in ("null", "none", "nan", "-"):
                continue

            norm_sn = raw_sn.upper()
            item_val = str(data.get("item") or "MACHINE").strip() or "MACHINE"
            box_no_val = str(data.get("box_no") or "").strip() or None

            existing = (
                db.query(models.CargoDetail)
                .filter(
                    func.upper(func.trim(models.CargoDetail.serial_number)) == norm_sn,
                    models.CargoDetail.item == item_val,
                    models.CargoDetail.box_no == box_no_val,
                )
                .first()
            )

            if not existing:
                try:
                    qty_val = int(data.get("qty") or 1)
                except (TypeError, ValueError):
                    qty_val = 1
                new_cargo = models.CargoDetail(
                    serial_number=norm_sn,
                    item=item_val,
                    qty=qty_val,
                    box_no=box_no_val,
                    dimensions=data.get("dimensions"),
                    net_weight=str(data.get("net_weight")) if data.get("net_weight") is not None else None,
                    gross_weight=str(data.get("gross_weight")) if data.get("gross_weight") is not None else None,
                    source=models.CARGO_SOURCE_PDF_RECEIPT,
                )
                db.add(new_cargo)
                saved_cargo_details += 1
            elif existing.source == models.CARGO_SOURCE_EXCEL_BULK:
                # 기존 엑셀 대량 업로드 화물정보만 있던 장비에 정식 창고 입고증 PDF가 업로드되면 출처를 PDF 입고증으로 승격
                existing.source = models.CARGO_SOURCE_PDF_RECEIPT

            updated_sns.add(norm_sn)

        matched_orders_by_id: Dict[int, models.Order] = {}
        matched_sn_set = set()

        # 1) 정규화된 S/N 기준 매칭 (대소문자·공백 무시 + 하이픈 무관 폴백)
        if updated_sns:
            all_orders_with_sn = (
                db.query(models.Order)
                .options(joinedload(models.Order.shipment))
                .filter(models.Order.serial_number.isnot(None))
                .all()
            )
            by_norm_sn: Dict[str, List[models.Order]] = {}
            by_compact_sn: Dict[str, List[models.Order]] = {}
            for od in all_orders_with_sn:
                o_sn = str(od.serial_number or "").strip().upper()
                if not o_sn:
                    continue
                by_norm_sn.setdefault(o_sn, []).append(od)
                c_sn = _compact_token(o_sn)
                if c_sn:
                    by_compact_sn.setdefault(c_sn, []).append(od)

            for sn in updated_sns:
                hits = by_norm_sn.get(sn)
                if not hits:
                    c_hits = by_compact_sn.get(_compact_token(sn))
                    if c_hits and len(c_hits) == 1:
                        hits = c_hits
                if hits:
                    matched_sn_set.add(sn)
                    for od in hits:
                        matched_orders_by_id[od.id] = od

        # 2) 문서에 P/O 번호(reference_no)가 명시된 경우 보조 매칭
        if extracted_pos:
            po_orders = (
                db.query(models.Order)
                .options(joinedload(models.Order.shipment))
                .filter(func.upper(func.trim(models.Order.reference_no)).in_(list(extracted_pos)))
                .all()
            )
            for od in po_orders:
                matched_orders_by_id[od.id] = od

        now_utc = datetime.utcnow()
        promoted_pos: List[str] = []
        matched_pos: List[str] = []
        trigger_label = f"입고증 PDF 업로드({source_filename})" if source_filename else "입고증 PDF 업로드"

        for order in matched_orders_by_id.values():
            if order.reference_no:
                matched_pos.append(order.reference_no)
            res = apply_auto_order_status(
                order,
                db=db,
                shipment=order.shipment,
                has_warehouse_receipt=True,
                now_utc=now_utc,
                actor_user_id=actor_user_id,
                trigger_source=trigger_label,
                respect_manual_rollback=False,
            )
            if res["changed"] and res["to_status"] == models.OrderStatus.IN_STOCK and order.reference_no:
                promoted_pos.append(order.reference_no)

        if updated_sns or matched_orders_by_id:
            record_system_data_update(db, source="ai_cargo_parser", commit=False)

        db.commit()
        unmatched_sns = sorted(updated_sns - matched_sn_set)
        print(
            f"[AI Cargo Parser] Saved cargo={saved_cargo_details}, "
            f"matched_orders={len(matched_orders_by_id)}, promoted_in_stock={promoted_pos}, S/Ns={updated_sns}"
        )
        return {
            "status": "success",
            "extracted_items": len(extracted_data),
            "saved_cargo_details": saved_cargo_details,
            "matched_orders": len(matched_orders_by_id),
            "matched_pos": sorted(set(matched_pos)),
            "promoted_to_in_stock": len(promoted_pos),
            "updated_pos": sorted(set(promoted_pos)),
            "unmatched_sns": unmatched_sns,
        }
    except Exception as e:
        db.rollback()
        print(f"[AI Cargo Parser] DB Update error: {e}")
        return {
            "status": "error",
            "error": str(e),
            "extracted_items": len(extracted_data),
            "saved_cargo_details": 0,
            "matched_orders": 0,
            "matched_pos": [],
            "promoted_to_in_stock": 0,
            "updated_pos": [],
            "unmatched_sns": [],
        }
    finally:
        db.close()


async def process_file_event(
    file_key: str,
    file_bytes: Optional[bytes] = None,
    actor_user_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Downloads the file from R2 (unless file_bytes is supplied), parses it, and updates DB asynchronously.
    """
    print(f"[AI Cargo Parser] Processing file: {file_key}")

    if file_bytes is None:
        file_bytes = await asyncio.to_thread(default_storage.read_file, file_key)
    if not file_bytes:
        print(f"[AI Cargo Parser] Could not read file: {file_key}")
        return {"status": "error", "error": f"Could not read file: {file_key}", "extracted_items": 0, "matched_orders": 0, "promoted_to_in_stock": 0, "updated_pos": []}

    extracted_data = []

    if file_key.lower().endswith('.pdf'):
        text = await asyncio.to_thread(get_text_from_pdf, file_bytes)
        try:
            extracted_data = await parse_with_llm_async(text, pdf_bytes=file_bytes)
        except Exception as e:
            print(f"[AI Cargo Parser] LLM extraction failed: {e}")
            return {"status": "error", "error": str(e), "extracted_items": 0, "matched_orders": 0, "promoted_to_in_stock": 0, "updated_pos": []}
    elif file_key.lower().endswith('.xlsx') or file_key.lower().endswith('.xls'):
        try:
            extracted_data = await asyncio.to_thread(_extract_excel, file_bytes)
        except Exception as e:
            print(f"[AI Cargo Parser] Excel extraction failed: {e}")
            return {"status": "error", "error": str(e), "extracted_items": 0, "matched_orders": 0, "promoted_to_in_stock": 0, "updated_pos": []}
    else:
        print(f"[AI Cargo Parser] Unsupported file type for AI processing: {file_key}")
        return {"status": "error", "error": f"Unsupported file type: {file_key}", "extracted_items": 0, "matched_orders": 0, "promoted_to_in_stock": 0, "updated_pos": []}

    print(f"[AI Cargo Parser] Extracted {len(extracted_data)} items.")
    source_name = os.path.basename(file_key)
    return await asyncio.to_thread(_update_db, extracted_data, source_name, actor_user_id)

