"""
[WIA 창고] 화물정보(Cargo Details) 엑셀 대량 업로드 파서 및 DB 적재 모듈.

표준 헤더 (10개 항목, 대소문자·단위 표기 유연 매칭):
  Dealer - S/O - Model - S/N - P/O - Item - Box No - Dimension (L/W/H mm) - NW(kg) - GW(kg)

핵심 규칙:
1. Dimension (L/W/H mm):
   - 엑셀에서 3개 열 병합(L | W | H) 형태와 단일 셀('3480 x 1000 x 2090' 등) 형태를 모두 지원합니다.
   - mm 단위로 입력된 수치를 ÷ 10 변환하여 기존 시스템 표준 표기('348 x 100 x 209 CM')로 저장합니다.
2. 순수 화물정보 등록 전용 (옵션 A):
   - 모든 행은 CargoDetail.source = 'EXCEL_BULK'로 저장되며, 주문(Order)의 진행상황(current_status)이나
     딜러·모델·S/O 등 주문 마스터 정보는 절대 변경하지 않습니다.
3. 기존 데이터 유지 (중복 건너뛰기):
   - (S/N + Item + Box No) 조합이 이미 DB 또는 동일 파일 내에 존재하면 기존 데이터를 덮어쓰지 않고 건너뜁니다.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import io
import logging
import re
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

import openpyxl
import pandas as pd
from sqlalchemy import func
from sqlalchemy.orm import Session

import models
from utils.system_timestamp import record_system_data_update

logger = logging.getLogger(__name__)

_EMPTY_TOKENS: Set[str] = {
    "",
    "-",
    "--",
    "/",
    "//",
    "nan",
    "none",
    "nat",
    "null",
    "n/a",
    "tbd",
    "nil",
}

_HEADER_ALIASES: Dict[str, Set[str]] = {
    "dealer": {"dealer", "dealername", "orderdealer", "딜러", "딜러사"},
    "so": {"so", "sono", "salesorder", "salesorderno"},
    "model": {"model", "modelname", "modelcode", "모델", "기종"},
    "sn": {"sn", "serialno", "serialnumber", "호기", "시리얼번호", "시리얼"},
    "po": {"po", "pono", "ponumber", "발주번호"},
    "item": {"item", "items", "구성품", "품목"},
    "box_no": {"boxno", "box", "cno", "caseno", "박스번호"},
    "nw": {"nw", "nwkg", "netweight", "netweightkg", "순중량"},
    "gw": {"gw", "gwkg", "grossweight", "grossweightkg", "총중량"},
}

_SUBHEADER_LWH_TOKENS: Set[str] = {"l", "w", "h", "length", "width", "height", "lmm", "wmm", "hmm"}


def _norm_header_token(val: Any) -> str:
    if val is None:
        return ""
    s = str(val).strip().lower()
    if s in ("nan", "none"):
        return ""
    return re.sub(r"[^a-z0-9가-힣]+", "", s)


def _match_header_key(val: Any) -> Optional[str]:
    tok = _norm_header_token(val)
    if not tok:
        return None
    if tok.startswith("dimension") or tok in ("dim", "dims", "규격", "치수"):
        return "dimension"
    for key, aliases in _HEADER_ALIASES.items():
        if tok in aliases:
            return key
    return None


def _is_empty_cell(val: Any) -> bool:
    if val is None:
        return True
    if isinstance(val, float) and val != val:  # NaN
        return True
    s = str(val).strip()
    return s.lower() in _EMPTY_TOKENS


def _clean_text(val: Any) -> str:
    if _is_empty_cell(val):
        return ""
    if isinstance(val, float) and val.is_integer():
        return str(int(val))
    return re.sub(r"\s+", " ", str(val).strip())


def _normalize_item(val: Any) -> str:
    raw = _clean_text(val)
    if not raw:
        return "MACHINE"
    upper = raw.upper()
    compact = re.sub(r"[^A-Z0-9가-힣]+", "", upper)
    if compact in ("CC", "CHIPCONVEYOR", "칩컨베이어", "칩콘베이어"):
        return "CC"
    if compact in ("MACHINE", "MAIN", "MAINMACHINE", "본기", "기계"):
        return "MACHINE"
    return upper


def _normalize_box_no(val: Any) -> Tuple[Optional[str], Optional[int]]:
    """
    Box No ('1/2', '2/2', '1/1' 등)를 정규화하고 총 패키지 수(packages_count)를 추출합니다.
    엑셀이 '1/2'를 날짜(1월 2일 / 2월 1일)로 자동 변환한 경우도 안전하게 복원합니다.
    """
    if _is_empty_cell(val):
        return None, None

    if isinstance(val, (datetime, date)):
        m, d = val.month, val.day
        if 1 <= m <= 12 and 1 <= d <= 31:
            box_idx, total = (m, d) if m <= d else (d, m)
            return f"{box_idx}/{total}", total
        return None, None

    if isinstance(val, (int, float)) and not isinstance(val, bool):
        num = int(val) if float(val).is_integer() else None
        if num is not None and num > 0:
            return str(num), None

    s = _clean_text(val)
    if not s:
        return None, None

    m_frac = re.match(r"^(\d+)\s*/\s*(\d+)$", s)
    if m_frac:
        box_idx = int(m_frac.group(1))
        total = int(m_frac.group(2))
        return f"{box_idx}/{total}", total

    return s, None


def _parse_decimal_number(val: Any) -> Optional[Decimal]:
    if _is_empty_cell(val):
        return None
    if isinstance(val, bool):
        return None
    if isinstance(val, (int, Decimal)):
        return Decimal(str(val))
    if isinstance(val, float):
        if val != val:  # NaN
            return None
        return Decimal(str(val))

    s = str(val).strip()
    # 단위(mm, cm, kg) 및 쉼표·공백 제거
    s = re.sub(r"(?i)\b(mm|cm|kg|kgs)\b", "", s)
    s = s.replace(",", "").replace(" ", "").strip()
    if not s:
        return None
    try:
        return Decimal(s)
    except InvalidOperation:
        return None


def _format_decimal_clean(val: Decimal) -> str:
    """Decimal을 불필요한 소수점 0 없이 깔끔한 문자열로 변환합니다 (예: 348.0 -> '348', 224.50 -> '224.5')."""
    normalized = val.normalize()
    text = format(normalized, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def _format_weight_kg(val: Any) -> Tuple[Optional[str], Optional[str]]:
    """
    NW/GW 중량값을 정제합니다. (예: 1100 / '1,100' / '8600 kg' -> '1,100', '8,600')
    Returns: (formatted_value, error_message)
    """
    if _is_empty_cell(val):
        return None, None

    num = _parse_decimal_number(val)
    if num is None or num < 0:
        return None, f"중량 값 형식이 올바르지 않습니다 ('{val}')"

    clean = _format_decimal_clean(num)
    if "." in clean:
        int_part, frac_part = clean.split(".", 1)
        return f"{int(int_part):,}.{frac_part}", None
    return f"{int(clean):,}", None


def _convert_mm_dimensions_to_cm(
    raw_values: Sequence[Any],
    *,
    header_is_cm: bool = False,
) -> Tuple[Optional[str], Optional[str]]:
    """
    Dimension 값(3열 분할 [L, W, H] 또는 단일 셀 '3480 x 1000 x 2090')을 파싱하여
    mm -> cm (÷ 10) 변환 후 표준 형식('348 x 100 x 209 CM')으로 반환합니다.
    Returns: (dimensions_cm_str, error_message)
    """
    non_empty = [v for v in raw_values if not _is_empty_cell(v)]
    if not non_empty:
        return None, None

    nums: List[Decimal] = []
    explicit_cm = header_is_cm

    if len(raw_values) == 1:
        cell_val = raw_values[0]
        cell_str = str(cell_val).strip()
        if re.search(r"(?i)\bcm\b", cell_str):
            explicit_cm = True
        if re.search(r"(?i)\bmm\b", cell_str):
            explicit_cm = False

        # '3480 x 1000 x 2090', '3480*1000*2090', '3480/1000/2090' 등 숫자 3개 추출
        cleaned = re.sub(r"(?i)\b(mm|cm)\b", "", cell_str)
        tokens = [tok.strip() for tok in re.split(r"[xX×*/|,]+|\s+", cleaned) if tok.strip()]
        # 쉼표가 천단위 구분자인 경우(예: '3,480 x 1,000 x 2,090')는 x/*// 기준 우선 분리
        if len(tokens) != 3:
            sep_tokens = [tok.strip() for tok in re.split(r"[xX×*/|]+", cleaned) if tok.strip()]
            if len(sep_tokens) == 3:
                tokens = sep_tokens

        if len(tokens) != 3:
            return None, f"Dimension 값이 L/W/H 3개 숫자가 아닙니다 ('{cell_str}')"

        for tok in tokens:
            d = _parse_decimal_number(tok)
            if d is None or d <= 0:
                return None, f"Dimension 숫자 변환 실패 ('{cell_str}')"
            nums.append(d)
    else:
        if len(non_empty) != 3:
            raw_preview = " / ".join(str(v) if not _is_empty_cell(v) else "-" for v in raw_values)
            return None, f"Dimension (L/W/H) 3개 열 중 누락된 값이 있습니다 ({raw_preview})"

        for cell_val in raw_values[:3]:
            cell_str = str(cell_val).strip()
            if re.search(r"(?i)\bcm\b", cell_str):
                explicit_cm = True
            d = _parse_decimal_number(cell_val)
            if d is None or d <= 0:
                return None, f"Dimension 숫자 변환 실패 ('{cell_val}')"
            nums.append(d)

    divisor = Decimal("1") if explicit_cm else Decimal("10")
    cm_parts = [_format_decimal_clean((n / divisor).quantize(Decimal("0.01")) if (n / divisor) != int(n / divisor) else (n / divisor)) for n in nums]
    return f"{cm_parts[0]} x {cm_parts[1]} x {cm_parts[2]} CM", None


def _read_excel_matrix(file_bytes: bytes, filename: str) -> Tuple[List[List[Any]], List[Tuple[int, int, int, int]]]:
    """
    엑셀 시트 1번을 2차원 행 리스트와 병합 셀 범위 목록[(min_row0, max_row0, min_col0, max_col0)]으로 읽습니다.
    """
    ext = (filename or "").lower().strip()
    if ext.endswith(".xlsx") or ext.endswith(".xlsm"):
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
        ws = wb.active
        max_row = ws.max_row or 0
        max_col = ws.max_column or 0
        matrix: List[List[Any]] = []
        for r in range(1, max_row + 1):
            matrix.append([ws.cell(row=r, column=c).value for c in range(1, max_col + 1)])
        merges: List[Tuple[int, int, int, int]] = [
            (rng.min_row - 1, rng.max_row - 1, rng.min_col - 1, rng.max_col - 1)
            for rng in ws.merged_cells.ranges
        ]
        return matrix, merges

    # .xls 등 레거시 포맷은 pandas로 폴백 (병합 헤더는 우측 빈 셀 패턴으로 자동 감지)
    df = pd.read_excel(io.BytesIO(file_bytes), sheet_name=0, header=None)
    matrix = []
    for _, row in df.iterrows():
        matrix.append([None if pd.isna(v) else v for v in row.tolist()])
    return matrix, []


def _detect_header_layout(
    matrix: List[List[Any]],
    merges: List[Tuple[int, int, int, int]],
) -> Tuple[Optional[int], Dict[str, int], List[int], bool, bool]:
    """
    상위 20행에서 표준 헤더 행을 탐지하고 컬럼 매핑과 Dimension 열 목록(1열 또는 3열)을 산출합니다.
    Returns: (header_row_idx, col_map, dim_cols, dim_header_is_cm, has_lwh_subheader)
    """
    scan_limit = min(len(matrix), 20)
    best_row_idx: Optional[int] = None
    best_col_map: Dict[str, int] = {}
    best_score = -1

    for r_idx in range(scan_limit):
        row = matrix[r_idx]
        col_map: Dict[str, int] = {}
        for c_idx, val in enumerate(row):
            key = _match_header_key(val)
            if key and key not in col_map:
                col_map[key] = c_idx

        # 최소 S/N 포함 + 2개 이상의 화물 관련 헤더가 매칭되어야 헤더 행으로 인정
        if "sn" in col_map and len(col_map) >= 3:
            score = len(col_map)
            if "dimension" in col_map:
                score += 2
            if score > best_score:
                best_score = score
                best_row_idx = r_idx
                best_col_map = col_map

    if best_row_idx is None:
        return None, {}, [], False, False

    header_row = matrix[best_row_idx]
    dim_cols: List[int] = []
    dim_header_is_cm = False
    has_lwh_subheader = False

    if "dimension" in best_col_map:
        d_col = best_col_map["dimension"]
        raw_dim_hdr = str(header_row[d_col] or "").lower()
        # 헤더에 명시적으로 'cm'만 있고 'mm'이 없으면 cm로 간주, 기본(mm 또는 미표기)은 mm -> cm 변환
        if "cm" in raw_dim_hdr and "mm" not in raw_dim_hdr:
            dim_header_is_cm = True

        # 1) openpyxl 병합 셀 범위 확인 (예: H1:J1 3열 병합)
        merged_width = 1
        for min_r, max_r, min_c, max_c in merges:
            if min_r <= best_row_idx <= max_r and min_c <= d_col <= max_c:
                merged_width = max_c - min_c + 1
                if merged_width == 3:
                    dim_cols = [min_c, min_c + 1, min_c + 2]
                break

        # 2) 병합 정보 미포함(.xls) 또는 병합 해제된 3열 구조(Dimension 뒤 2개 헤더 셀이 비어 있는 경우)
        if not dim_cols:
            if (
                d_col + 2 < len(header_row)
                and _is_empty_cell(header_row[d_col + 1])
                and _is_empty_cell(header_row[d_col + 2])
            ):
                dim_cols = [d_col, d_col + 1, d_col + 2]
            else:
                dim_cols = [d_col]

        # 3) 헤더 바로 아래 행에 L / W / H 서브헤더가 있는 경우 감지
        if len(dim_cols) == 3 and best_row_idx + 1 < len(matrix):
            next_row = matrix[best_row_idx + 1]
            sub_tokens = [
                _norm_header_token(next_row[c]) if c < len(next_row) else ""
                for c in dim_cols
            ]
            if all(tok in _SUBHEADER_LWH_TOKENS for tok in sub_tokens):
                has_lwh_subheader = True
    else:
        # Dimension 헤더 없이 L / W / H 열이 분리된 예외 양식 폴백
        l_col = w_col = h_col = None
        for c_idx, val in enumerate(header_row):
            tok = _norm_header_token(val)
            if tok in ("l", "length", "lmm") and l_col is None:
                l_col = c_idx
            elif tok in ("w", "width", "wmm") and w_col is None:
                w_col = c_idx
            elif tok in ("h", "height", "hmm") and h_col is None:
                h_col = c_idx
        if l_col is not None and w_col is not None and h_col is not None:
            dim_cols = [l_col, w_col, h_col]

    return best_row_idx, best_col_map, dim_cols, dim_header_is_cm, has_lwh_subheader


def parse_cargo_excel_bytes(file_bytes: bytes, filename: str) -> Dict[str, Any]:
    """
    화물정보 표준 엑셀 바이너리를 파싱하여 정규화된 항목 목록과 행 단위 오류를 반환합니다.
    """
    matrix, merges = _read_excel_matrix(file_bytes, filename)
    header_row_idx, col_map, dim_cols, dim_header_is_cm, has_lwh_subheader = _detect_header_layout(matrix, merges)

    if header_row_idx is None:
        return {
            "status": "error",
            "message": "표준 화물정보 헤더를 찾을 수 없습니다. (필수: S/N 및 Dimension/NW/GW 등)",
            "rows": [],
            "errors": [
                "표준 헤더(Dealer, S/O, Model, S/N, P/O, Item, Box No, Dimension (L/W/H mm), NW(kg), GW(kg))가 시트 상단에 포함되어 있는지 확인해주세요."
            ],
            "warnings": [],
            "total_rows": 0,
        }

    data_start_idx = header_row_idx + (2 if has_lwh_subheader else 1)
    relevant_cols = sorted(set(col_map.values()) | set(dim_cols))

    parsed_rows: List[Dict[str, Any]] = []
    errors: List[str] = []
    warnings: List[str] = []
    total_rows = 0

    for r_idx in range(data_start_idx, len(matrix)):
        row = matrix[r_idx]
        excel_row_no = r_idx + 1

        # 전체 공백 행(엑셀 하단 빈 서식 행)은 무시
        if all(c >= len(row) or _is_empty_cell(row[c]) for c in relevant_cols):
            continue

        total_rows += 1

        def _cell(key: str) -> Any:
            idx = col_map.get(key)
            if idx is None or idx >= len(row):
                return None
            return row[idx]

        raw_sn = _clean_text(_cell("sn"))
        if not raw_sn:
            errors.append(f"{excel_row_no}행: S/N이 누락되어 건너뛰었습니다.")
            continue

        norm_sn = raw_sn.upper()
        item_val = _normalize_item(_cell("item"))
        box_no_val, packages_count = _normalize_box_no(_cell("box_no"))
        po_val = _clean_text(_cell("po")).upper() or None
        model_val = _clean_text(_cell("model")) or None
        dealer_val = _clean_text(_cell("dealer")) or None
        so_val = _clean_text(_cell("so")) or None

        dim_raw_vals = [row[c] if c < len(row) else None for c in dim_cols] if dim_cols else []
        dim_cm, dim_err = _convert_mm_dimensions_to_cm(dim_raw_vals, header_is_cm=dim_header_is_cm)
        if dim_err:
            errors.append(f"{excel_row_no}행 (S/N: {norm_sn}): {dim_err}")
            continue

        nw_str, nw_err = _format_weight_kg(_cell("nw"))
        if nw_err:
            errors.append(f"{excel_row_no}행 (S/N: {norm_sn}): NW {nw_err}")
            continue

        gw_str, gw_err = _format_weight_kg(_cell("gw"))
        if gw_err:
            errors.append(f"{excel_row_no}행 (S/N: {norm_sn}): GW {gw_err}")
            continue

        if not dim_cm and not nw_str and not gw_str:
            errors.append(f"{excel_row_no}행 (S/N: {norm_sn}): Dimension, NW, GW 값이 모두 비어 있어 건너뛰었습니다.")
            continue

        parsed_rows.append(
            {
                "excel_row_no": excel_row_no,
                "serial_number": norm_sn,
                "item": item_val,
                "qty": 1,
                "box_no": box_no_val,
                "packages_count": packages_count,
                "dimensions": dim_cm,
                "net_weight": nw_str,
                "gross_weight": gw_str,
                "reference_no": po_val,
                "model": model_val,
                "dealer": dealer_val,
                "so_no": so_val,
            }
        )

    return {
        "status": "ok",
        "rows": parsed_rows,
        "errors": errors,
        "warnings": warnings,
        "total_rows": total_rows,
        "dim_columns_detected": len(dim_cols),
    }


def cargo_detail_sort_key(cargo: models.CargoDetail) -> Tuple[int, int, int, int]:
    """
    모달 표시 정렬 기준:
    1) MACHINE 우선, CC 다음, 기타 순
    2) Box No 앞 번호 오름차순 (예: '1/2' -> '2/2')
    3) id 오름차순
    """
    item_u = str(cargo.item or "").strip().upper()
    if item_u == "MACHINE":
        item_rank = 0
    elif item_u in ("CC", "C/C"):
        item_rank = 1
    else:
        item_rank = 2

    box_idx = 999
    box_total = 999
    box_s = str(cargo.box_no or "").strip()
    m = re.match(r"^(\d+)\s*/\s*(\d+)$", box_s)
    if m:
        box_idx = int(m.group(1))
        box_total = int(m.group(2))
    elif box_s.isdigit():
        box_idx = int(box_s)

    return (item_rank, box_idx, box_total, int(cargo.id or 0))


def _dedup_key(serial_number: Optional[str], item: Optional[str], box_no: Optional[str]) -> Tuple[str, str, str]:
    return (
        str(serial_number or "").strip().upper(),
        _normalize_item(item),
        str(box_no or "").strip(),
    )


def import_cargo_details_from_excel(
    file_bytes: bytes,
    filename: str,
    db: Session,
) -> Dict[str, Any]:
    """
    표준 화물정보 엑셀을 파싱하여 cargo_details 테이블에 대량 등록합니다.
    - 옵션 A: 순수 화물정보 등록 전용 (source='EXCEL_BULK', Order 진행상태 및 주문 마스터 미변경)
    - 중복 정책: 동일 (S/N + Item + Box No) 기존 데이터 유지 및 중복 건너뛰기
    """
    parsed = parse_cargo_excel_bytes(file_bytes, filename)
    if parsed.get("status") != "ok":
        return {
            "status": "error",
            "message": parsed.get("message", "엑셀 파일을 분석할 수 없습니다."),
            "total_rows": 0,
            "inserted_count": 0,
            "skipped_duplicates": 0,
            "skipped_existing_db": 0,
            "skipped_in_file": 0,
            "error_count": len(parsed.get("errors") or []),
            "matched_order_count": 0,
            "unmatched_sns": [],
            "errors": parsed.get("errors") or [],
            "warnings": parsed.get("warnings") or [],
        }

    rows: List[Dict[str, Any]] = parsed["rows"]
    errors: List[str] = list(parsed["errors"])
    warnings: List[str] = list(parsed["warnings"])
    total_rows: int = parsed["total_rows"]

    if not rows:
        return {
            "status": "error" if errors else "success",
            "message": (
                f"유효한 화물정보 행이 없습니다. (총 {total_rows}행 중 오류 {len(errors)}건)"
                if errors
                else "업로드할 화물정보 데이터가 비어 있습니다."
            ),
            "total_rows": total_rows,
            "inserted_count": 0,
            "skipped_duplicates": 0,
            "skipped_existing_db": 0,
            "skipped_in_file": 0,
            "error_count": len(errors),
            "matched_order_count": 0,
            "unmatched_sns": [],
            "errors": errors,
            "warnings": warnings,
        }

    # 1) 업로드 대상 S/N들의 기존 cargo_details 키를 단일 쿼리로 프리패치 (청크 분할)
    uploaded_sns = sorted({r["serial_number"] for r in rows})
    existing_db_keys: Set[Tuple[str, str, str]] = set()
    chunk_size = 400
    for idx in range(0, len(uploaded_sns), chunk_size):
        chunk = uploaded_sns[idx : idx + chunk_size]
        db_rows = (
            db.query(
                models.CargoDetail.serial_number,
                models.CargoDetail.item,
                models.CargoDetail.box_no,
            )
            .filter(func.upper(func.trim(models.CargoDetail.serial_number)).in_(chunk))
            .all()
        )
        for sn_val, item_val, box_val in db_rows:
            existing_db_keys.add(_dedup_key(sn_val, item_val, box_val))

    seen_in_file: Set[Tuple[str, str, str]] = set()
    inserted_count = 0
    skipped_existing_db = 0
    skipped_in_file = 0
    inserted_preview: List[Dict[str, Any]] = []

    for r in rows:
        key = _dedup_key(r["serial_number"], r["item"], r["box_no"])
        if key in existing_db_keys:
            skipped_existing_db += 1
            continue
        if key in seen_in_file:
            skipped_in_file += 1
            warnings.append(
                f"{r['excel_row_no']}행: 파일 내 중복 화물정보 (S/N: {r['serial_number']}, Item: {r['item']}, Box No: {r['box_no'] or '-'}) 건너뜀"
            )
            continue

        seen_in_file.add(key)
        db.add(
            models.CargoDetail(
                serial_number=r["serial_number"],
                item=r["item"],
                qty=r["qty"],
                box_no=r["box_no"],
                dimensions=r["dimensions"],
                net_weight=r["net_weight"],
                gross_weight=r["gross_weight"],
                packages_count=r["packages_count"],
                source=models.CARGO_SOURCE_EXCEL_BULK,
            )
        )
        inserted_count += 1
        if len(inserted_preview) < 10:
            inserted_preview.append(
                {
                    "serial_number": r["serial_number"],
                    "item": r["item"],
                    "box_no": r["box_no"],
                    "dimensions": r["dimensions"],
                    "net_weight": r["net_weight"],
                    "gross_weight": r["gross_weight"],
                }
            )

    # 2) 읽기 전용 Order S/N 매칭 현황 조회 (Order 상태·필드는 절대 수정하지 않음)
    matched_sns: Set[str] = set()
    matched_order_ids: Set[int] = set()
    for idx in range(0, len(uploaded_sns), chunk_size):
        chunk = uploaded_sns[idx : idx + chunk_size]
        order_hits = (
            db.query(models.Order.id, models.Order.serial_number)
            .filter(func.upper(func.trim(models.Order.serial_number)).in_(chunk))
            .all()
        )
        for oid, o_sn in order_hits:
            matched_order_ids.add(oid)
            if o_sn:
                matched_sns.add(str(o_sn).strip().upper())

    unmatched_sns = sorted(set(uploaded_sns) - matched_sns)
    if unmatched_sns:
        preview_unmatched = ", ".join(unmatched_sns[:10])
        more = f" 외 {len(unmatched_sns) - 10}건" if len(unmatched_sns) > 10 else ""
        warnings.append(
            f"시스템 주문(Order)에 아직 매칭되지 않은 S/N {len(unmatched_sns)}건({preview_unmatched}{more})도 "
            "화물정보로 선저장되었습니다. 향후 해당 S/N이 주문에 등록되면 자동으로 cm/kg 버튼이 활성화됩니다."
        )

    if inserted_count > 0:
        record_system_data_update(db, source="excel_cargo_upload", commit=False)
        db.commit()
    else:
        db.rollback()

    skipped_duplicates = skipped_existing_db + skipped_in_file
    logger.info(
        "[Cargo Excel Bulk] file=%s total=%d inserted=%d skipped_db=%d skipped_file=%d errors=%d matched_orders=%d",
        filename,
        total_rows,
        inserted_count,
        skipped_existing_db,
        skipped_in_file,
        len(errors),
        len(matched_order_ids),
    )

    msg = (
        f"[{filename}] 화물정보 대량 업로드 완료 — "
        f"신규 등록 {inserted_count}건, 중복 건너뜀 {skipped_duplicates}건"
        + (f", 오류 {len(errors)}건" if errors else "")
        + f" (시스템 매칭 장비 {len(matched_order_ids)}대 · 주문 진행상태 변경 없음)"
    )

    return {
        "status": "success",
        "message": msg,
        "total_rows": total_rows,
        "inserted_count": inserted_count,
        "skipped_duplicates": skipped_duplicates,
        "skipped_existing_db": skipped_existing_db,
        "skipped_in_file": skipped_in_file,
        "error_count": len(errors),
        "matched_order_count": len(matched_order_ids),
        "unmatched_sns": unmatched_sns,
        "errors": errors,
        "warnings": warnings,
        "sample_items": inserted_preview,
    }
