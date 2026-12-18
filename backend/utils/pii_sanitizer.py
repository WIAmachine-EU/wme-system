"""
GDPR (Art. 5 & Art. 28) Privacy-by-Design PII Sanitization Module
----------------------------------------------------------------
Removes or redacts personal contact information (emails, phone numbers, and
PII column headers) BEFORE any text or tabular payload is transmitted to
external LLM / AI APIs, while strictly preserving machine tool logistics
identifiers (S/N, P/O, S/O, MBL, Vessel, POL/POD, ETD/ETA, Dimensions, Weight, CBM).
"""

import re
from typing import Any, Dict, List, Tuple, Union

try:
    import pandas as pd
except ImportError:  # pragma: no cover
    pd = None


# ---------------------------------------------------------------------------
# 1. Protected Business Column Names (NEVER drop these columns)
# ---------------------------------------------------------------------------
def _normalize_header(header: Any) -> str:
    s = str(header or "").strip().lower()
    return re.sub(r"[\s_\-./()*]+", "", s)


PROTECTED_BUSINESS_COLUMNS = {
    _normalize_header(col)
    for col in [
        "P/O", "PO", "PO NUMBER", "PO NO", "reference_no",
        "so_no", "S/O", "SO", "SO NO", "SALES ORDER",
        "S/N", "SN", "serial_number", "SERIAL NO", "SERIAL NUMBER", "호기",
        "Model", "MODEL CODE", "NC", "NC CODE",
        "Dealer", "DEALER NAME", "Company", "COMPANY NAME", "CUSTOMER",
        "MBL", "mbl_no", "MBL NO", "B/L", "BL", "BL NO",
        "Vessel", "VESSEL NAME", "VOYAGE",
        "POL", "POD", "PORT", "destination_port", "DESTINATION PORT",
        "ETD", "ETA", "ATD", "ATA", "PACKING",
        "Incoterms", "INCOTERM",
        "Dimensions", "DIMENSION", "DIM",
        "Weight", "NET WEIGHT", "GROSS WEIGHT", "net_weight", "gross_weight", "N*W", "G*W",
        "CBM", "VOLUME",
        "BOX NO", "box_no", "QTY", "ITEM", "구성품",
        "DUAL ITEM", "dual_item", "BUYING", "PRICE", "FINAL",
        "SPEC", "DETAIL SPEC", "detail_spec", "INVOICE(E/C)", "invoice_ec", "INVOICE",
    ]
}

_KO_PII_KEYWORDS = (
    "담당자",
    "연락처",
    "전화",
    "핸드폰",
    "휴대폰",
    "이메일",
    "팩스",
)

_EN_PII_HEADER_RE = re.compile(
    r"(?<![a-z0-9])(?:e[-_]?mail|mail|phone|telephone|tel|mobile|cell(?:phone)?|fax|contact|person|attn|pic)(?![a-z0-9])",
    re.IGNORECASE,
)


def is_protected_business_column(header: Any) -> bool:
    norm = _normalize_header(header)
    if not norm:
        return False
    return norm in PROTECTED_BUSINESS_COLUMNS


def is_pii_column_header(header: Any) -> bool:
    """Returns True if a column header represents personal contact/PII data."""
    if header is None:
        return False
    text = str(header).strip()
    if not text:
        return False
    if is_protected_business_column(text):
        return False
    for kw in _KO_PII_KEYWORDS:
        if kw in text:
            return True
    return bool(_EN_PII_HEADER_RE.search(text))


# ---------------------------------------------------------------------------
# 2. Text PII Redaction Regexes (Zero False Positives on S/N, P/O, MBL, Dim)
# ---------------------------------------------------------------------------
_EMAIL_RE = re.compile(
    r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?![A-Za-z0-9._%+-])"
)

_LABELED_PHONE_RE = re.compile(
    r"(?P<label>(?:(?<![A-Za-z])(?:tel(?:ephone)?|phone|mob(?:ile)?|cell|fax|h\.?p\.?|direct)\.?|전화(?:번호)?|연락처|핸드폰|휴대폰|팩스)\s*[:#]?\s*)"
    r"(?P<num>(?:\+|00)?\(?[0-9][0-9\s.\-/()]{6,22}[0-9])(?![A-Za-z0-9])",
    re.IGNORECASE,
)

_STANDALONE_PHONE_RE = re.compile(
    r"(?<![A-Za-z0-9])("
    r"(?:\+|00)[1-9]\d{0,2}(?:[\s.\-/]+(?:\(0\)[\s.\-/]?)?|\(0\)[\s.\-/]?)(?:\(?\d{1,5}\)?[\s.\-/]?){1,4}\d{2,6}"
    r"|"
    r"01[016789](?:[\s.\-/]?\d{3,4}[\s.\-/]?\d{4})"
    r"|"
    r"(?:\(0(?:2|[3-6][1-5]|70)\)|0(?:2|[3-6][1-5]|70))[\s.\-/]+\d{3,4}[\s.\-/]+\d{4}"
    r"|"
    r"01[567]\d(?:[\s.\-/]?\d{3,4}){2}"
    r"|"
    r"\(0[2-9]\d{1,4}\)[\s.\-/]*\d{3,5}(?:[\s.\-/]?\d{1,5})?"
    r"|"
    r"0[2-9]\d{1,4}[\s/\-]\d{4,8}(?:[\s/\-]\d{1,4})?"
    r"|"
    r"(?:\([2-9]\d{2}\)[\s.\-]?|[2-9]\d{2}[\-.])\d{3}[\-.]\d{4}"
    r")(?![A-Za-z0-9])"
)

_DATE_RE = re.compile(
    r"^(?:(?:19|20)\d{2}[\-./](?:0?[1-9]|1[0-2])[\-./](?:0?[1-9]|[12]\d|3[01])"
    r"|(?:0?[1-9]|[12]\d|3[01])[\-./](?:0?[1-9]|1[0-2])[\-./](?:19|20)?\d{2})$"
)
_THOUSAND_GROUP_RE = re.compile(r"^\d{1,3}(?:[.,]\d{3})+$")
_UNIT_AFTER_RE = re.compile(
    r"^\s*(?:mm|cm|m|km|kg|kgs|g|t|ton|tons|cbm|m3|eur|usd|krw|gbp|rpm|kw|hz|bar|kts|kn|nm|pcs|ea|x|×)\b",
    re.IGNORECASE,
)
_UNIT_BEFORE_RE = re.compile(
    r"(?:s/n|sn|p/o|po|s/o|so|mbl|b/l|bl|imo|mmsi|hs|dim(?:ension)?s?|weight|n\*w|g\*w|net|gross|box|c/no|order|inv(?:oice)?)\s*[:#\-]?\s*$",
    re.IGNORECASE,
)


def _is_valid_phone_candidate(candidate: str, full_text: str, start: int, end: int, labeled: bool = False) -> bool:
    """Rejects dates, dimensions, weights, and business IDs while keeping real phone numbers."""
    trimmed = candidate.strip()
    digits = re.sub(r"\D", "", trimmed)

    min_digits = 7 if labeled else 8
    if not (min_digits <= len(digits) <= 15):
        return False

    if _DATE_RE.match(trimmed):
        return False

    if _THOUSAND_GROUP_RE.match(trimmed) and not trimmed.startswith(("+", "00", "0")):
        return False

    trailing = full_text[end : end + 16]
    if _UNIT_AFTER_RE.match(trailing):
        return False

    preceding = full_text[max(0, start - 24) : start]
    if re.search(r"[xX×]\s*$", preceding):
        return False

    if not labeled and _UNIT_BEFORE_RE.search(preceding):
        return False

    return True


def sanitize_text_for_ai_with_stats(text: Any) -> Tuple[str, Dict[str, int]]:
    if text is None:
        return "", {"emails_redacted": 0, "phones_redacted": 0, "total_redacted": 0}

    result = str(text)
    if not result:
        return "", {"emails_redacted": 0, "phones_redacted": 0, "total_redacted": 0}

    emails_count = 0
    phones_count = 0

    def _email_sub(_match: re.Match) -> str:
        nonlocal emails_count
        emails_count += 1
        return "[EMAIL_REDACTED]"

    result = _EMAIL_RE.sub(_email_sub, result)

    def _labeled_phone_sub(match: re.Match) -> str:
        nonlocal phones_count
        num = match.group("num")
        if _is_valid_phone_candidate(num, result, match.start("num"), match.end("num"), labeled=True):
            phones_count += 1
            return f"{match.group('label')}[PHONE_REDACTED]"
        return match.group(0)

    result = _LABELED_PHONE_RE.sub(_labeled_phone_sub, result)

    def _standalone_phone_sub(match: re.Match) -> str:
        nonlocal phones_count
        cand = match.group(0)
        if _is_valid_phone_candidate(cand, result, match.start(), match.end(), labeled=False):
            phones_count += 1
            return "[PHONE_REDACTED]"
        return cand

    result = _STANDALONE_PHONE_RE.sub(_standalone_phone_sub, result)

    stats = {
        "emails_redacted": emails_count,
        "phones_redacted": phones_count,
        "total_redacted": emails_count + phones_count,
    }
    return result, stats


def sanitize_text_for_ai(text: Any) -> str:
    sanitized, _ = sanitize_text_for_ai_with_stats(text)
    return sanitized


# ---------------------------------------------------------------------------
# 3. Tabular / Excel Sanitization (DataFrame or List[dict])
# ---------------------------------------------------------------------------
def sanitize_unmapped_headers(unmapped_headers: Dict[int, str]) -> Tuple[Dict[int, str], int]:
    safe: Dict[int, str] = {}
    removed = 0
    for idx, title in (unmapped_headers or {}).items():
        if is_pii_column_header(title):
            removed += 1
            continue
        safe_title, _ = sanitize_text_for_ai_with_stats(title)
        safe[idx] = safe_title
    return safe, removed


def sanitize_tabular_data_with_stats(
    rows: Union[List[Dict[str, Any]], Any]
) -> Tuple[Union[List[Dict[str, Any]], Any], Dict[str, int]]:
    stats = {
        "pii_columns_removed": 0,
        "emails_redacted": 0,
        "phones_redacted": 0,
        "total_redacted": 0,
    }

    if rows is None:
        return [], stats

    if pd is not None and isinstance(rows, pd.DataFrame):
        pii_cols = [col for col in rows.columns if is_pii_column_header(col)]
        stats["pii_columns_removed"] = len(pii_cols)
        clean_df = rows.drop(columns=pii_cols, errors="ignore").copy()

        for col in clean_df.columns:
            if clean_df[col].dtype == object or str(clean_df[col].dtype) == "string":
                new_vals = []
                for val in clean_df[col].tolist():
                    if isinstance(val, str):
                        s_val, s_stats = sanitize_text_for_ai_with_stats(val)
                        stats["emails_redacted"] += s_stats["emails_redacted"]
                        stats["phones_redacted"] += s_stats["phones_redacted"]
                        new_vals.append(s_val)
                    else:
                        new_vals.append(val)
                clean_df[col] = new_vals

        stats["total_redacted"] = (
            stats["pii_columns_removed"] + stats["emails_redacted"] + stats["phones_redacted"]
        )
        return clean_df, stats

    if isinstance(rows, list):
        removed_col_names = set()
        sanitized_rows: List[Dict[str, Any]] = []

        for row in rows:
            if not isinstance(row, dict):
                continue
            clean_row: Dict[str, Any] = {}
            for key, val in row.items():
                if is_pii_column_header(key):
                    removed_col_names.add(str(key))
                    continue
                if isinstance(val, str):
                    s_val, s_stats = sanitize_text_for_ai_with_stats(val)
                    stats["emails_redacted"] += s_stats["emails_redacted"]
                    stats["phones_redacted"] += s_stats["phones_redacted"]
                    clean_row[key] = s_val
                else:
                    clean_row[key] = val
            sanitized_rows.append(clean_row)

        stats["pii_columns_removed"] = len(removed_col_names)
        stats["total_redacted"] = (
            stats["pii_columns_removed"] + stats["emails_redacted"] + stats["phones_redacted"]
        )
        return sanitized_rows, stats

    raise TypeError("sanitize_tabular_data expects a pandas DataFrame or a list of dicts.")


def sanitize_tabular_data(rows: Union[List[Dict[str, Any]], Any]) -> Union[List[Dict[str, Any]], Any]:
    sanitized, _ = sanitize_tabular_data_with_stats(rows)
    return sanitized

