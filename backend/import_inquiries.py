"""
WMEINS 영업 인콰이어리(Sales Inquiry) 초기 데이터(INQUIRY sample 25건) 및 엑셀 Upsert 적재 모듈
------------------------------------------------------------------------------------------------
- 연도별 사업계획 환율 초기 시드 (2026년: USD=1340.0, EUR=1594.6, CNY=190.1)
- 본사 월간 보고 양식(`INQUIRY sample`: 헤더 Row 3, C열 공백, 데이터 Row 4~N, 환율표 X1:AA2) 완벽 호환 파싱
- 딜러명 하이픈/공백/대소문자 무시 정규화 (`Arotec` -> `ARO-TEC`, `Ak Makina` -> `AK MAKINA`)
- 기종명 공백/로마숫자 정규화 (`HS4000II` -> `HS4000 II`, `HS5000/50II` -> `HS5000/50 II`, `I-CUT400TD` -> `i-CUT400TD`)
- 공란 `MACHINE TYPE` 자동 유도, `KRW Equivalent` 자동 재계산, `Promo \\d+` 비고 기반 `hq_order_required=False` 분기
- GDPR 준수: 비고란 개인명(`Anna` 등) `sanitize_inquiry_remarks()` 자동 정제
"""

from __future__ import annotations

from datetime import datetime
import io
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

import openpyxl
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

import models
from utils.pii_sanitizer import sanitize_inquiry_remarks_with_stats

logger = logging.getLogger(__name__)

DEFAULT_EXCHANGE_RATES_BY_YEAR: Dict[int, Dict[str, float]] = {
    2026: {"USD": 1340.0, "EUR": 1594.6, "CNY": 190.1},
    2027: {"USD": 1340.0, "EUR": 1594.6, "CNY": 190.1},
}

DEFAULT_GRADE_PROBABILITY: Dict[str, int] = {
    "A": 80,
    "B": 50,
    "C": 20,
}

# `INQUIRY sample` 원본 25건 표준 초기 시드 데이터 (테이블이 비어 있을 때만 1회 안전 적재)
INITIAL_INQUIRY_SAMPLE_ROWS: List[Dict[str, Any]] = [
    {"inquiry_no": "EU-EU-26-001", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "MTI", "customer_name": "", "model": "SE2200LM", "qty": 1, "currency": "EUR", "unit_price": 64000, "remarks": "Anna resere 요청 Promo 30, Siemens"},
    {"inquiry_no": "EU-EU-26-002", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "MTI", "customer_name": "ODLEWNIA ŻELIWA SIMIŃSKI-ORDON", "model": "LV4500LM", "qty": 1, "currency": "EUR", "unit_price": 90000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-003", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "PA Bachke", "customer_name": "", "model": "SE2200LMS", "qty": 1, "currency": "EUR", "unit_price": 80000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-004", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Tecnimpor", "customer_name": "", "model": "I-CUT400TD", "qty": 1, "currency": "EUR", "unit_price": 74000, "remarks": "15k"},
    {"inquiry_no": "EU-EU-26-005", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "Arotec", "customer_name": "", "model": "LV8500RM", "qty": 1, "currency": "EUR", "unit_price": 140000, "remarks": "Promo 213"},
    {"inquiry_no": "EU-EU-26-006", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Weco", "customer_name": "", "model": "SE2200LMS", "qty": 1, "currency": "EUR", "unit_price": 79500, "remarks": "Promo 44"},
    {"inquiry_no": "EU-EU-26-007", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Weco", "customer_name": "", "model": "HD2200SY", "qty": 1, "currency": "EUR", "unit_price": 105000, "remarks": "Promo 113"},
    {"inquiry_no": "EU-EU-26-008", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "PA Bachke", "customer_name": "", "model": "KF6", "qty": 1, "currency": "EUR", "unit_price": 71500, "remarks": ""},
    {"inquiry_no": "EU-EU-26-009", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "MTI", "customer_name": "JZR", "model": "L5100LM", "qty": 1, "currency": "EUR", "unit_price": 171000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-010", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "Arotec", "customer_name": "SHS", "model": "LV1100RM", "qty": 1, "currency": "EUR", "unit_price": 205000, "remarks": "Promo 208 / 40인치 척 변경 본사 요청"},
    {"inquiry_no": "EU-EU-26-011", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Lichron", "customer_name": "Wennerstens Mekaniska AB", "model": "HD3100LM", "qty": 1, "currency": "EUR", "unit_price": 97000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-012", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Lichron", "customer_name": "Wennerstens Mekaniska AB", "model": "L2600LY", "qty": 1, "currency": "EUR", "unit_price": 117000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-013", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "Lichron", "customer_name": "Mölndal", "model": "L300MA", "qty": 1, "currency": "EUR", "unit_price": 95500, "remarks": ""},
    {"inquiry_no": "EU-EU-26-014", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "Lichron", "customer_name": "Mölndal", "model": "L300LMA", "qty": 1, "currency": "EUR", "unit_price": 105000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-015", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "Arotec", "customer_name": "", "model": "HD3100MA", "qty": 1, "currency": "EUR", "unit_price": 100000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-016", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "MachineMatch", "customer_name": "Euroring", "model": "L700LMA", "qty": 1, "currency": "EUR", "unit_price": 226000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-017", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "PA Bachke", "customer_name": "", "model": "SE2200LSYA", "qty": 1, "currency": "EUR", "unit_price": 87500, "remarks": ""},
    {"inquiry_no": "EU-EU-26-018", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "Weco", "customer_name": "", "model": "L5100LC", "qty": 1, "currency": "EUR", "unit_price": 190000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-019", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Ak Makina", "customer_name": "SAHIN METAL", "model": "XF6300", "qty": 1, "currency": "EUR", "unit_price": 385000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-020", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Ak Makina", "customer_name": "I-MAK REDUKTOR", "model": "HS4000II", "qty": 1, "currency": "EUR", "unit_price": 200000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-021", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Ak Makina", "customer_name": "I-MAK REDUKTOR", "model": "HS6300II", "qty": 1, "currency": "EUR", "unit_price": 230000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-022", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Ak Makina", "customer_name": "I-MAK REDUKTOR", "model": "HS5000/50II", "qty": 1, "currency": "EUR", "unit_price": 224000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-023", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Ak Makina", "customer_name": "TEI-TUSAS", "model": "L5100LM", "qty": 1, "currency": "EUR", "unit_price": 230000, "remarks": "6 SETS PROJECT"},
    {"inquiry_no": "EU-EU-26-024", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "A", "office": "EU", "dealer_name": "Lichron", "customer_name": "", "model": "SE2200M", "qty": 1, "currency": "EUR", "unit_price": 61000, "remarks": ""},
    {"inquiry_no": "EU-EU-26-025", "inquiry_yymm": "2603", "expected_order_yymm": "2607", "required_delivery_yymm": "2701", "expected_sales_yymm": "2703", "status": "QUOTATION SENT", "grade": "B", "office": "EU", "dealer_name": "Fedarom", "customer_name": "", "model": "KF6", "qty": 1, "currency": "EUR", "unit_price": 71500, "remarks": ""},
]


def normalize_dealer_key(name: Any) -> str:
    s = str(name or "").strip()
    return re.sub(r"[\s\-_.,&/()]+", "", s).upper()


def normalize_model_key(code: Any) -> str:
    s = str(code or "").strip()
    s = s.replace("Ⅱ", "II").replace("Ⅰ", "I").replace("Ⅲ", "III")
    return re.sub(r"\s+", "", s).upper()


def normalize_yymm(val: Any) -> Optional[str]:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() in ("-", "nan", "none", "null"):
        return None
    if re.fullmatch(r"\d{4}\.0+", s):
        s = s.split(".")[0]
    digits = re.sub(r"\D", "", s)
    if len(digits) == 4:
        mm = int(digits[2:4])
        if 1 <= mm <= 12:
            return digits
    if len(digits) == 6:
        # YYYYMM -> YYMM
        mm = int(digits[4:6])
        if 1 <= mm <= 12:
            return digits[2:6]
    return s[:4]


def infer_machine_type(product_model: Optional[models.ProductModel], fallback_code: str = "") -> str:
    if product_model is not None and getattr(product_model, "category", None) is not None:
        cat_name = (product_model.category.name or "").strip()
        if cat_name:
            return cat_name
    code = (
        (product_model.model_code if product_model else "") or fallback_code or ""
    ).strip().upper()
    if code.startswith("XF") or "/5A" in code:
        return "5-Axis Machining Center"
    if code.startswith("XM"):
        return "Multi-tasking Machine"
    if code.startswith(("HS", "KH", "KB")):
        return "Horizontal Machining Center"
    if code.startswith(("KF", "I-CUT", "F")):
        return "Vertical Machining Center"
    if code.startswith("LV"):
        return "Vertical Turning Center"
    return "CNC Turning Center"


def parse_inquiry_status(raw_val: Any) -> models.InquiryStatus:
    s = re.sub(r"[\s\-]+", "_", str(raw_val or "").strip().upper())
    mapping = {
        "RECEIVED": models.InquiryStatus.RECEIVED,
        "QUOTATION_SENT": models.InquiryStatus.QUOTATION_SENT,
        "QUOTE_SENT": models.InquiryStatus.QUOTATION_SENT,
        "NEGOTIATING": models.InquiryStatus.NEGOTIATING,
        "NEGOTIATION": models.InquiryStatus.NEGOTIATING,
        "WON_CONVERTED": models.InquiryStatus.WON_CONVERTED,
        "WON": models.InquiryStatus.WON_CONVERTED,
        "CONVERTED": models.InquiryStatus.WON_CONVERTED,
        "ON_HOLD": models.InquiryStatus.ON_HOLD,
        "HOLD": models.InquiryStatus.ON_HOLD,
        "LOST": models.InquiryStatus.LOST,
    }
    return mapping.get(s, models.InquiryStatus.RECEIVED)


def format_status_for_hq_excel(status: models.InquiryStatus) -> str:
    val = status.value if hasattr(status, "value") else str(status)
    return val.replace("_", " ")


def parse_inquiry_grade(raw_val: Any) -> models.InquiryGrade:
    s = str(raw_val or "B").strip().upper()
    if s in ("A", "B", "C"):
        return models.InquiryGrade(s)
    return models.InquiryGrade.B


def parse_float_number(val: Any, default: float = 0.0) -> float:
    if val is None:
        return default
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip().replace(",", "").replace("€", "").replace("₩", "")
    if not s or s == "-":
        return default
    try:
        return float(s)
    except ValueError:
        return default


def parse_int_number(val: Any, default: int = 1) -> int:
    f = parse_float_number(val, float(default))
    try:
        return max(1, int(round(f)))
    except Exception:
        return default


def extract_remarks_metadata(raw_remarks: Any) -> Dict[str, Any]:
    """
    비고(REMARKS) 원문에서 영업 구조화 메타데이터 추출 및 GDPR 인명 정제 수행:
    - `Promo (\\d+)` -> `promo_ref_no = 'Promo N'`, `is_promo = True`
    - `Siemens` / `Fanuc` -> `nc_code`
    - `\\b(\\d{1,2})k\\b` -> `detail_spec = '{N},000 RPM Spindle'`
    - `(\\d+)\\s*SETS?\\s*PROJECT` -> `project_potential_qty = N`
    - 개인명(`Anna` 등) 및 이메일/연락처 -> `sanitize_inquiry_remarks_with_stats`로 정제
    """
    raw_str = str(raw_remarks or "").strip()
    if not raw_str:
        return {
            "clean_remarks": None,
            "promo_ref_no": None,
            "is_promo": False,
            "nc_code": None,
            "detail_spec": None,
            "project_potential_qty": None,
            "pii_redacted": 0,
        }

    promo_ref_no: Optional[str] = None
    promo_match = re.search(r"\bPromo\s*#?\s*(\d+)\b", raw_str, flags=re.IGNORECASE)
    if promo_match:
        promo_ref_no = f"Promo {promo_match.group(1)}"

    nc_code: Optional[str] = None
    if re.search(r"\bsiemens\b", raw_str, flags=re.IGNORECASE):
        nc_code = "SIEMENS"
    elif re.search(r"\bfanuc\b", raw_str, flags=re.IGNORECASE):
        nc_code = "FANUC"
    elif re.search(r"\bheidenhain\b", raw_str, flags=re.IGNORECASE):
        nc_code = "HEIDENHAIN"

    spec_parts: List[str] = []
    rpm_match = re.search(r"\b(\d{1,2})\s*k\b", raw_str, flags=re.IGNORECASE)
    if rpm_match:
        spec_parts.append(f"{int(rpm_match.group(1)):,},000 RPM Spindle".replace(",,", ","))
    if "인치 척" in raw_str or re.search(r"\b\d+\s*(?:inch|in|\")\s*chuck\b", raw_str, flags=re.IGNORECASE):
        chuck_part = raw_str.split("/")[-1].strip() if "/" in raw_str else raw_str
        spec_parts.append(chuck_part)

    project_potential_qty: Optional[int] = None
    proj_match = re.search(r"\b(\d+)\s*SETS?\s*PROJECT\b", raw_str, flags=re.IGNORECASE)
    if proj_match:
        project_potential_qty = int(proj_match.group(1))

    clean_remarks, pii_stats = sanitize_inquiry_remarks_with_stats(raw_str)

    return {
        "clean_remarks": clean_remarks or None,
        "promo_ref_no": promo_ref_no,
        "is_promo": promo_ref_no is not None,
        "nc_code": nc_code,
        "detail_spec": ", ".join(spec_parts) if spec_parts else None,
        "project_potential_qty": project_potential_qty,
        "pii_redacted": pii_stats.get("total_redacted", 0),
    }


def seed_default_exchange_rates(db: Session) -> int:
    """연도별 사업계획 기준환율(2026/2027)이 없을 경우 기본 시드를 안전하게 등록합니다."""
    added = 0
    existing = {
        (r.year, (r.currency or "").strip().upper()): r
        for r in db.query(models.ExchangeRateConfig).all()
    }
    for year, rate_map in DEFAULT_EXCHANGE_RATES_BY_YEAR.items():
        for curr, rate in rate_map.items():
            if (year, curr) not in existing:
                db.add(models.ExchangeRateConfig(year=year, currency=curr, krw_rate=rate))
                added += 1
    if added > 0:
        db.commit()
    return added


def get_fx_rate_for_inquiry(
    db: Session,
    currency: str,
    inquiry_yymm: Optional[str] = None,
    override_rates: Optional[Dict[str, float]] = None,
) -> float:
    curr = (currency or "EUR").strip().upper()
    if curr == "KRW":
        return 1.0
    if override_rates and curr in override_rates and override_rates[curr] > 0:
        return float(override_rates[curr])

    year = 2026
    if inquiry_yymm and len(str(inquiry_yymm)) >= 2 and str(inquiry_yymm)[:2].isdigit():
        year = 2000 + int(str(inquiry_yymm)[:2])

    row = (
        db.query(models.ExchangeRateConfig)
        .filter(
            models.ExchangeRateConfig.year == year,
            func.upper(models.ExchangeRateConfig.currency) == curr,
        )
        .first()
    )
    if row and row.krw_rate > 0:
        return float(row.krw_rate)

    fallback_row = (
        db.query(models.ExchangeRateConfig)
        .filter(func.upper(models.ExchangeRateConfig.currency) == curr)
        .order_by(models.ExchangeRateConfig.year.desc())
        .first()
    )
    if fallback_row and fallback_row.krw_rate > 0:
        return float(fallback_row.krw_rate)

    return DEFAULT_EXCHANGE_RATES_BY_YEAR[2026].get(curr, 1594.6)


def resolve_default_rsm_for_dealer(
    db: Session,
    dealer: models.DealerCompany,
    rsm_users: Optional[List[models.CustomUser]] = None,
) -> Optional[models.CustomUser]:
    """딜러사의 최근 주문 담당 RSM 또는 권역/국가 일치 활성 RSM을 자동 추론합니다."""
    if rsm_users is None:
        rsm_users = (
            db.query(models.CustomUser)
            .filter(
                models.CustomUser.role == models.UserRole.RSM,
                models.CustomUser.is_active == True,
                models.CustomUser.anonymized_at.is_(None),
            )
            .order_by(models.CustomUser.id.asc())
            .all()
        )
    if not rsm_users:
        return None

    recent_order = (
        db.query(models.Order)
        .filter(
            models.Order.dealer_company_id == dealer.id,
            models.Order.rsm_user_id.isnot(None),
        )
        .order_by(models.Order.id.desc())
        .first()
    )
    if recent_order and recent_order.rsm_user_id:
        for u in rsm_users:
            if u.id == recent_order.rsm_user_id:
                return u

    dealer_country = (dealer.country or "").strip().lower()
    dealer_region = (dealer.region or "").strip().lower()
    for u in rsm_users:
        u_reg = (u.region or "").strip().lower()
        if u_reg and (u_reg == dealer_country or u_reg in dealer_country or u_reg == dealer_region):
            return u

    return rsm_users[0] if len(rsm_users) == 1 else None


def resolve_system_creator_id(db: Session) -> int:
    admin = (
        db.query(models.CustomUser)
        .filter(models.CustomUser.role == models.UserRole.SCM_ADMIN)
        .order_by(models.CustomUser.id.asc())
        .first()
    )
    if admin:
        return admin.id
    any_user = db.query(models.CustomUser).order_by(models.CustomUser.id.asc()).first()
    if any_user:
        return any_user.id
    return 1


def generate_next_inquiry_no(db: Session, yymm: Optional[str] = None, office: str = "EU") -> str:
    yy = (str(yymm)[:2] if yymm and len(str(yymm)) >= 2 and str(yymm)[:2].isdigit() else datetime.utcnow().strftime("%y"))
    clean_office = (office or "EU").strip().upper()
    prefix = f"EU-{clean_office}-{yy}-"
    existing_nos = [
        row[0]
        for row in db.query(models.SalesInquiry.inquiry_no)
        .filter(models.SalesInquiry.inquiry_no.like(f"{prefix}%"))
        .all()
        if row[0]
    ]
    max_seq = 0
    for no in existing_nos:
        tail = str(no)[len(prefix):]
        m = re.match(r"^(\d+)", tail)
        if m:
            max_seq = max(max_seq, int(m.group(1)))
    return f"{prefix}{max_seq + 1:03d}"


def parse_inquiry_excel_bytes(file_bytes: bytes) -> Tuple[List[Dict[str, Any]], Dict[str, float]]:
    """
    `INQUIRY sample` 본사 양식(헤더 Row 3, C열 공백, 데이터 Row 4~, 환율표 X1:AA2) 및
    일반 단일 헤더 엑셀 파일을 모두 자동 인식하여 표준 딕셔너리 리스트로 변환합니다.
    """
    wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
    ws = wb["INQUIRY"] if "INQUIRY" in wb.sheetnames else wb.active

    # 1. 우측 상단(X1:AA2 등) 사업계획 환율표 자동 추출
    fx_overrides: Dict[str, float] = {}
    for col_idx in range(1, min(ws.max_column + 1, 40)):
        h1 = str(ws.cell(1, col_idx).value or "").strip().upper()
        if h1 in ("USD", "EUR", "CNY"):
            rate_val = parse_float_number(ws.cell(2, col_idx).value, 0.0)
            if rate_val > 0:
                fx_overrides[h1] = rate_val

    # 2. 헤더 행(Row 1~6 중 'INQ NO' 또는 'DEALER' + 'MODEL' 포함 행) 자동 탐색
    header_row_idx = 3
    for r in range(1, min(ws.max_row + 1, 10)):
        row_texts = [str(ws.cell(r, c).value or "").upper() for c in range(1, min(ws.max_column + 1, 30))]
        joined = " | ".join(row_texts)
        if "MODEL" in joined and ("DEALER" in joined or "INQ" in joined):
            header_row_idx = r
            break

    col_map: Dict[str, int] = {}
    for c in range(1, min(ws.max_column + 1, 35)):
        raw_h = re.sub(r"\s+", " ", str(ws.cell(header_row_idx, c).value or "")).strip().upper()
        if not raw_h:
            continue
        if "INQ NO" in raw_h:
            col_map["inquiry_no"] = c
        elif "INQ YEAR" in raw_h or ("YYMM" in raw_h and "INQ" in raw_h):
            col_map["inquiry_yymm"] = c
        elif "EXPECTED ORDER" in raw_h:
            col_map["expected_order_yymm"] = c
        elif "REQUIRED DELIVERY" in raw_h or "DELIVERY DATE" in raw_h:
            col_map["required_delivery_yymm"] = c
        elif "EXPECTED SALES" in raw_h:
            col_map["expected_sales_yymm"] = c
        elif "INQ STATUS" in raw_h or raw_h == "STATUS":
            col_map["status"] = c
        elif "GRADE" in raw_h:
            col_map["grade"] = c
        elif raw_h == "OFFICE":
            col_map["office"] = c
        elif "DEALER" in raw_h:
            col_map["dealer_name"] = c
        elif "CUSTOMER" in raw_h:
            col_map["customer_name"] = c
        elif "MACHINE TYPE" in raw_h:
            col_map["machine_type"] = c
        elif raw_h == "MODEL" or raw_h.startswith("MODEL "):
            col_map["model"] = c
        elif raw_h == "QTY":
            col_map["qty"] = c
        elif raw_h in ("CURR", "CURRENCY"):
            col_map["currency"] = c
        elif "UNIT PRICE" in raw_h:
            col_map["unit_price"] = c
        elif "REMARK" in raw_h:
            col_map["remarks"] = c
        elif "HQ ORDER" in raw_h:
            col_map["hq_order_required"] = c
        elif "RSM NUMBER" in raw_h:
            col_map["rsm_number"] = c
        elif "RSM NAME" in raw_h:
            col_map["rsm_name"] = c

    parsed_rows: List[Dict[str, Any]] = []
    for r in range(header_row_idx + 1, ws.max_row + 1):
        dealer_val = ws.cell(r, col_map["dealer_name"]).value if "dealer_name" in col_map else None
        model_val = ws.cell(r, col_map["model"]).value if "model" in col_map else None
        inq_no_val = ws.cell(r, col_map["inquiry_no"]).value if "inquiry_no" in col_map else None

        # 합계(SUM/TOTAL) 행 또는 완전 공백 행 스킵
        first_cell_str = str(ws.cell(r, 1).value or "").strip().upper()
        inq_no_str = str(inq_no_val or "").strip()
        if first_cell_str in ("TOTAL", "SUM", "합계") or inq_no_str.upper() in ("TOTAL", "SUM", "합계"):
            continue
        if not dealer_val and not model_val and not inq_no_str:
            continue

        hq_raw = ws.cell(r, col_map["hq_order_required"]).value if "hq_order_required" in col_map else None
        parsed_rows.append(
            {
                "row_number": r,
                "inquiry_no": inq_no_str or None,
                "inquiry_yymm": ws.cell(r, col_map["inquiry_yymm"]).value if "inquiry_yymm" in col_map else None,
                "expected_order_yymm": ws.cell(r, col_map["expected_order_yymm"]).value if "expected_order_yymm" in col_map else None,
                "required_delivery_yymm": ws.cell(r, col_map["required_delivery_yymm"]).value if "required_delivery_yymm" in col_map else None,
                "expected_sales_yymm": ws.cell(r, col_map["expected_sales_yymm"]).value if "expected_sales_yymm" in col_map else None,
                "status": ws.cell(r, col_map["status"]).value if "status" in col_map else "RECEIVED",
                "grade": ws.cell(r, col_map["grade"]).value if "grade" in col_map else "B",
                "office": ws.cell(r, col_map["office"]).value if "office" in col_map else "EU",
                "dealer_name": str(dealer_val or "").strip(),
                "customer_name": str(ws.cell(r, col_map["customer_name"]).value or "").strip() if "customer_name" in col_map else "",
                "model": str(model_val or "").strip(),
                "qty": ws.cell(r, col_map["qty"]).value if "qty" in col_map else 1,
                "currency": ws.cell(r, col_map["currency"]).value if "currency" in col_map else "EUR",
                "unit_price": ws.cell(r, col_map["unit_price"]).value if "unit_price" in col_map else 0.0,
                "remarks": ws.cell(r, col_map["remarks"]).value if "remarks" in col_map else "",
                "hq_order_required_raw": hq_raw,
                "rsm_number": str(ws.cell(r, col_map["rsm_number"]).value or "").strip() if "rsm_number" in col_map else "",
                "rsm_name": str(ws.cell(r, col_map["rsm_name"]).value or "").strip() if "rsm_name" in col_map else "",
            }
        )

    return parsed_rows, fx_overrides


def upsert_inquiry_rows(
    db: Session,
    raw_rows: List[Dict[str, Any]],
    actor_user_id: Optional[int] = None,
    fx_overrides: Optional[Dict[str, float]] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """
    파싱된 인콰이어리 행 목록을 검증 및 Upsert 적재합니다.
    `dry_run=True`일 때는 DB에 커밋하지 않고 검증 결과·합계·미리보기 리스트만 반환합니다.
    """
    seed_default_exchange_rates(db)
    creator_id = actor_user_id or resolve_system_creator_id(db)

    dealers = db.query(models.DealerCompany).all()
    dealer_by_key: Dict[str, models.DealerCompany] = {
        normalize_dealer_key(d.name): d for d in dealers if d.name
    }

    product_models = (
        db.query(models.ProductModel)
        .options(joinedload(models.ProductModel.category))
        .all()
    )
    model_by_key: Dict[str, models.ProductModel] = {}
    for pm in product_models:
        if pm.model_code:
            model_by_key[normalize_model_key(pm.model_code)] = pm
        if pm.model_name:
            model_by_key[normalize_model_key(pm.model_name)] = pm

    rsm_users = (
        db.query(models.CustomUser)
        .filter(
            models.CustomUser.role == models.UserRole.RSM,
            models.CustomUser.is_active == True,
            models.CustomUser.anonymized_at.is_(None),
        )
        .order_by(models.CustomUser.id.asc())
        .all()
    )

    errors: List[str] = []
    preview_items: List[Dict[str, Any]] = []
    created_count = 0
    updated_count = 0
    total_qty = 0
    total_eur = 0.0
    total_krw = 0.0
    hq_order_true_count = 0
    promo_false_count = 0
    pii_redacted_total = 0

    for idx, row in enumerate(raw_rows, start=1):
        row_label = f"Row {row.get('row_number', idx)}"
        dealer_raw = str(row.get("dealer_name") or "").strip()
        model_raw = str(row.get("model") or "").strip()

        dealer = dealer_by_key.get(normalize_dealer_key(dealer_raw))
        if not dealer:
            errors.append(f"{row_label}: 미등록 딜러사 '{dealer_raw}'")
            continue

        pm = model_by_key.get(normalize_model_key(model_raw))
        if not pm:
            errors.append(f"{row_label}: 미등록 모델 '{model_raw}'")
            continue

        inq_yymm = normalize_yymm(row.get("inquiry_yymm")) or datetime.utcnow().strftime("%y%m")
        exp_order_yymm = normalize_yymm(row.get("expected_order_yymm"))
        req_deliv_yymm = normalize_yymm(row.get("required_delivery_yymm"))
        exp_sales_yymm = normalize_yymm(row.get("expected_sales_yymm"))

        status_enum = parse_inquiry_status(row.get("status"))
        grade_enum = parse_inquiry_grade(row.get("grade"))
        win_prob = DEFAULT_GRADE_PROBABILITY.get(grade_enum.value, 50)
        office = str(row.get("office") or "EU").strip().upper() or "EU"

        qty = parse_int_number(row.get("qty"), 1)
        currency = str(row.get("currency") or "EUR").strip().upper() or "EUR"
        unit_price = parse_float_number(row.get("unit_price"), 0.0)
        total_price = round(qty * unit_price, 2)
        fx_rate = get_fx_rate_for_inquiry(db, currency, inq_yymm, override_rates=fx_overrides)
        krw_equiv = round(total_price * fx_rate, 2)

        rem_meta = extract_remarks_metadata(row.get("remarks"))
        pii_redacted_total += rem_meta["pii_redacted"]

        hq_raw = str(row.get("hq_order_required_raw") or "").strip().upper()
        if hq_raw in ("NO", "N", "FALSE", "0"):
            hq_order_required = False
        elif hq_raw in ("YES", "Y", "TRUE", "1"):
            hq_order_required = True
        else:
            # 기본값 True(A주문). 단 비고에 Promo \d+ 패턴이 있는 건만 False 설정
            hq_order_required = not rem_meta["is_promo"]

        customer_raw = str(row.get("customer_name") or "").strip()
        clean_customer, cust_pii = sanitize_inquiry_remarks_with_stats(customer_raw)
        pii_redacted_total += cust_pii.get("total_redacted", 0)

        matched_rsm: Optional[models.CustomUser] = None
        rsm_name_raw = str(row.get("rsm_name") or "").strip()
        if rsm_name_raw:
            for u in rsm_users:
                if (u.username or "").strip().lower() == rsm_name_raw.lower() or u.email.lower().startswith(rsm_name_raw.lower()):
                    matched_rsm = u
                    break
        if matched_rsm is None:
            matched_rsm = resolve_default_rsm_for_dealer(db, dealer, rsm_users)

        inq_no = str(row.get("inquiry_no") or "").strip()
        existing_inq: Optional[models.SalesInquiry] = None
        if inq_no:
            existing_inq = (
                db.query(models.SalesInquiry)
                .filter(func.upper(models.SalesInquiry.inquiry_no) == inq_no.upper())
                .first()
            )

        action = "UPDATE" if existing_inq else "CREATE"
        effective_no = existing_inq.inquiry_no if existing_inq else (inq_no or generate_next_inquiry_no(db, inq_yymm, office))

        total_qty += qty
        if currency == "EUR":
            total_eur += total_price
        else:
            eur_rate = get_fx_rate_for_inquiry(db, "EUR", inq_yymm, override_rates=fx_overrides)
            total_eur += round(krw_equiv / eur_rate, 2) if eur_rate else total_price
        total_krw += krw_equiv

        if hq_order_required:
            hq_order_true_count += 1
        else:
            promo_false_count += 1

        preview_items.append(
            {
                "action": action,
                "inquiry_no": effective_no,
                "inquiry_yymm": inq_yymm,
                "expected_order_yymm": exp_order_yymm,
                "required_delivery_yymm": req_deliv_yymm,
                "expected_sales_yymm": exp_sales_yymm,
                "status": status_enum.value,
                "grade": grade_enum.value,
                "dealer_name": dealer.name,
                "customer_name": clean_customer or None,
                "machine_type": infer_machine_type(pm),
                "model_name": pm.model_name,
                "qty": qty,
                "currency": currency,
                "unit_price": unit_price,
                "total_price": total_price,
                "krw_equivalent": krw_equiv,
                "hq_order_required": hq_order_required,
                "promo_ref_no": rem_meta["promo_ref_no"],
                "nc_code": rem_meta["nc_code"],
                "detail_spec": rem_meta["detail_spec"],
                "project_potential_qty": rem_meta["project_potential_qty"],
                "remarks": rem_meta["clean_remarks"],
            }
        )

        if not dry_run:
            if existing_inq:
                prev_status = existing_inq.status.value if existing_inq.status else None
                prev_grade = existing_inq.grade.value if existing_inq.grade else None
                existing_inq.inquiry_yymm = inq_yymm
                existing_inq.expected_order_yymm = exp_order_yymm
                existing_inq.required_delivery_yymm = req_deliv_yymm
                existing_inq.expected_sales_yymm = exp_sales_yymm
                # 이미 발주 전환된 건은 엑셀 재업로드로 상태가 덮어써지지 않도록 보호
                if existing_inq.status != models.InquiryStatus.WON_CONVERTED:
                    existing_inq.status = status_enum
                existing_inq.grade = grade_enum
                if existing_inq.win_probability is None:
                    existing_inq.win_probability = win_prob
                existing_inq.office = office
                existing_inq.dealer_company_id = dealer.id
                existing_inq.customer_name = clean_customer or None
                if matched_rsm and not existing_inq.rsm_user_id:
                    existing_inq.rsm_user_id = matched_rsm.id
                if row.get("rsm_number"):
                    existing_inq.rsm_number = str(row["rsm_number"]).strip()
                existing_inq.product_model_id = pm.id
                if rem_meta["nc_code"]:
                    existing_inq.nc_code = rem_meta["nc_code"]
                if rem_meta["detail_spec"]:
                    existing_inq.detail_spec = rem_meta["detail_spec"]
                existing_inq.qty = qty
                existing_inq.currency = currency
                existing_inq.unit_price = unit_price
                existing_inq.total_price = total_price
                existing_inq.fx_rate_to_krw = fx_rate
                existing_inq.krw_equivalent = krw_equiv
                existing_inq.hq_order_required = hq_order_required
                if rem_meta["promo_ref_no"]:
                    existing_inq.promo_ref_no = rem_meta["promo_ref_no"]
                if rem_meta["project_potential_qty"]:
                    existing_inq.project_potential_qty = rem_meta["project_potential_qty"]
                existing_inq.remarks = rem_meta["clean_remarks"]
                updated_count += 1

                if prev_status != existing_inq.status.value or prev_grade != existing_inq.grade.value:
                    db.add(
                        models.InquiryStatusHistory(
                            inquiry_id=existing_inq.id,
                            from_status=prev_status,
                            to_status=existing_inq.status.value,
                            from_grade=prev_grade,
                            to_grade=existing_inq.grade.value,
                            changed_by_id=creator_id,
                            reason="Excel Upsert 동기화",
                            snapshot={"total_price": total_price, "currency": currency},
                        )
                    )
            else:
                new_inq = models.SalesInquiry(
                    inquiry_no=effective_no,
                    inquiry_yymm=inq_yymm,
                    expected_order_yymm=exp_order_yymm,
                    required_delivery_yymm=req_deliv_yymm,
                    expected_sales_yymm=exp_sales_yymm,
                    status=status_enum,
                    grade=grade_enum,
                    win_probability=win_prob,
                    office=office,
                    dealer_company_id=dealer.id,
                    customer_name=clean_customer or None,
                    rsm_user_id=matched_rsm.id if matched_rsm else None,
                    rsm_number=(str(row.get("rsm_number") or "").strip() or None),
                    product_model_id=pm.id,
                    nc_code=rem_meta["nc_code"],
                    detail_spec=rem_meta["detail_spec"],
                    qty=qty,
                    currency=currency,
                    unit_price=unit_price,
                    total_price=total_price,
                    fx_rate_to_krw=fx_rate,
                    krw_equivalent=krw_equiv,
                    hq_order_required=hq_order_required,
                    promo_ref_no=rem_meta["promo_ref_no"],
                    project_potential_qty=rem_meta["project_potential_qty"],
                    remarks=rem_meta["clean_remarks"],
                    created_by_id=creator_id,
                )
                db.add(new_inq)
                db.flush()
                db.add(
                    models.InquiryStatusHistory(
                        inquiry_id=new_inq.id,
                        from_status=None,
                        to_status=status_enum.value,
                        from_grade=None,
                        to_grade=grade_enum.value,
                        changed_by_id=creator_id,
                        reason="초기 인콰이어리 적재",
                        snapshot={"total_price": total_price, "currency": currency, "krw_equivalent": krw_equiv},
                    )
                )
                created_count += 1

    if not dry_run and (created_count > 0 or updated_count > 0):
        db.commit()

    return {
        "dry_run": dry_run,
        "total_rows": len(raw_rows),
        "valid_rows": len(preview_items),
        "created_count": created_count if not dry_run else sum(1 for x in preview_items if x["action"] == "CREATE"),
        "updated_count": updated_count if not dry_run else sum(1 for x in preview_items if x["action"] == "UPDATE"),
        "error_count": len(errors),
        "errors": errors,
        "summary": {
            "total_qty": total_qty,
            "total_eur": round(total_eur, 2),
            "total_krw": round(total_krw, 2),
            "hq_order_true_count": hq_order_true_count,
            "promo_false_count": promo_false_count,
            "pii_redacted_count": pii_redacted_total,
        },
        "items": preview_items,
    }


def seed_initial_inquiries_if_empty(db: Session) -> Dict[str, Any]:
    """
    서버 기동 시 `sales_inquiries`가 완전히 비어 있는 경우에만
    `INQUIRY sample` 표준 25건을 안전하게 1회 초기 적재합니다. (운영 수정 데이터 덮어쓰기 절대 방지)
    """
    seed_default_exchange_rates(db)
    existing_count = db.query(func.count(models.SalesInquiry.id)).scalar() or 0
    if existing_count > 0:
        return {"seeded": False, "existing_count": existing_count}

    result = upsert_inquiry_rows(
        db=db,
        raw_rows=INITIAL_INQUIRY_SAMPLE_ROWS,
        actor_user_id=resolve_system_creator_id(db),
        fx_overrides=DEFAULT_EXCHANGE_RATES_BY_YEAR[2026],
        dry_run=False,
    )
    return {"seeded": True, **result}


if __name__ == "__main__":
    from database import Base, SessionLocal, engine
    from import_dealers import sync_dealer_companies
    from import_models import sync_product_models

    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    try:
        sync_product_models(session, overwrite_existing=False)
        sync_dealer_companies(session, overwrite_existing=False)
        res = upsert_inquiry_rows(
            db=session,
            raw_rows=INITIAL_INQUIRY_SAMPLE_ROWS,
            fx_overrides=DEFAULT_EXCHANGE_RATES_BY_YEAR[2026],
            dry_run=False,
        )
        print(
            f"[Import Inquiries] valid={res['valid_rows']}/25, "
            f"created={res['created_count']}, updated={res['updated_count']}, "
            f"EUR={res['summary']['total_eur']:,.2f}, KRW={res['summary']['total_krw']:,.0f}, "
            f"A-Order={res['summary']['hq_order_true_count']}, Promo={res['summary']['promo_false_count']}, "
            f"PII-Redacted={res['summary']['pii_redacted_count']}, errors={res['errors']}"
        )
    finally:
        session.close()
