"""
B/L (Master B/L, mbl_no) 표준화, 동일 선적 판별 및 중복 Shipment 통합 유틸리티.

문제 배경:
- [선적 관리 & 업로드] 경로는 선사 SCAC 접두사가 포함된 B/L (예: HDMUSELE23366700)을 사용하고,
  [AI 엑셀 동기화] 경로의 본사 Sales List는 SCAC 접두사가 생략된 B/L (예: SELE23366700)을 사용하는 경우가 많다.
- 기존에는 문자열 완전 일치(mbl_no == ...)로만 조회/Upsert하여 동일 선적이 DB에 2개 행으로 분리되고,
  Order.shipment_id가 한쪽으로 이동하면서 다른 행이 0대(빈 선적)로 고아화되는 문제가 발생했다.

설계 원칙:
1. SCAC 접두사 유무·공백·하이픈 차이를 흡수해 동일 선적을 단일 표준 B/L(SCAC 포함)로 통합한다.
2. 서로 다른 명시적 SCAC 선사 코드(예: HDMU vs ONEY)는 절대 오병합하지 않는다.
3. 기존 DB에 분리된 중복 Shipment가 있으면 기동 시(및 필요 시 수동) 안전하게 단일 레코드로 병합하며,
   모든 연결 주문(Order.shipment_id)과 TrackCargo/AIS 메타데이터를 손실 없이 보존한다.
"""

from __future__ import annotations

import logging
import re
from collections import defaultdict
from datetime import datetime
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

import models
from trackcargo_api import SCAC_MAPPING, get_carrier_name

logger = logging.getLogger(__name__)

# 동일 선사 내 별칭 SCAC 코드를 대표 패밀리 SCAC으로 정규화
SCAC_FAMILY_MAP: Dict[str, str] = {
    "MSCU": "MEDU",
    "MSDU": "MEDU",
    "MSMU": "MEDU",
    "MSKU": "MAEU",
    "SEAU": "MAEU",
    "CMAU": "CMDU",
    "CMDA": "CMDU",
    "CACM": "CMDU",
    "ANNU": "CMDU",
    "YMPR": "YMLU",
    "YMJA": "YMLU",
    "OOCU": "OOLU",
    "SMCU": "SMLM",
    "KMTU": "KMTC",
    "WHLC": "22AA",
    "WHLU": "22AA",
    "COAU": "COSU",
    "COEU": "COSU",
    "EVRG": "EGLV",
    "GOSU": "GSLU",
    "ECUI": "ECUW",
    "MEPE": "PCIU",
}

# SCAC 접두사가 생략되어도 선사가 명확하게 특정되는 고유 부킹 접두사
# (범용 PUS/SEL 등은 타 선사(ONE, Hapag 등)와 충돌 방지를 위해 자동 접두사 부여에서 제외)
UNAMBIGUOUS_PREFIX_TO_SCAC: Dict[str, Tuple[str, int]] = {
    # prefix: (canonical_scac, min_total_len)
    "SELE": ("HDMU", 10),  # HMM 서울->유럽 (예: SELE23366700 -> HDMUSELE23366700)
    "SELN": ("HDMU", 10),  # HMM 서울
    "PUSN": ("HDMU", 10),  # HMM 부산
    "PUSE": ("HDMU", 10),  # HMM 부산->유럽
    "N360": ("YMLU", 9),   # Yang Ming (예: N360205129 -> YMLUN360205129)
}

COMPLETED_TRACKCARGO_STATUSES = frozenset({
    "completed",
    "arrived",
    "discharged",
    "picked up",
    "delivered",
    "gate out",
    "gate-out",
})

_STATUS_PROGRESS_RANK: Dict[str, int] = {
    "completed": 6,
    "delivered": 6,
    "picked up": 5,
    "gate out": 5,
    "gate-out": 5,
    "discharged": 4,
    "arrived": 4,
    "in transit": 3,
    "departed": 2,
    "loaded": 1,
    "active": 1,
}


INVALID_MBL_TOKENS = frozenset({
    "",
    "0",
    "00",
    "000",
    "0.0",
    "NONE",
    "NULL",
    "NAN",
    "NAT",
    "NA",
    "N/A",
    "TBD",
    "TBA",
    "PENDING",
    "UNASSIGNED",
    "UNKNOWN",
    "NONE0",
})
MIN_VALID_MBL_LENGTH = 6


def is_valid_mbl_no(mbl_no: Optional[str]) -> bool:
    """
    유효한 해상 Master B/L 번호인지 판별합니다.
    엑셀 수식 기본값('0', '0.0'), 공란 플레이스홀더('-', 'N/A', 'TBD'),
    전부 0으로 채워진 값, 6자리 미만 무효 문자열을 차단합니다.
    """
    if mbl_no is None:
        return False
    raw = str(mbl_no).strip().upper()
    if not raw or raw in INVALID_MBL_TOKENS:
        return False
    if re.fullmatch(r"0+(\.0+)?", raw):
        return False
    compact = re.sub(r"[\s\-/_.,]+", "", raw)
    if not compact or compact in INVALID_MBL_TOKENS:
        return False
    if set(compact) <= {"0"}:
        return False
    if len(compact) < MIN_VALID_MBL_LENGTH:
        return False
    if not re.fullmatch(r"[A-Z0-9]+", compact) or not re.search(r"\d", compact):
        return False
    return True


def clean_mbl_no(mbl_no: Optional[str]) -> str:
    """
    공백·하이픈을 제거하고 대문자로 정규화한 유효 B/L 문자열을 반환합니다.
    '0', '0.0', '-', 'N/A' 등 무효 B/L은 빈 문자열("")을 반환합니다.
    """
    if not is_valid_mbl_no(mbl_no):
        return ""
    return re.sub(r"[\s\-]+", "", str(mbl_no).strip().upper())


def get_scac_family(scac: Optional[str]) -> Optional[str]:
    """선사 SCAC 코드를 동일 선사 패밀리 대표 코드로 반환합니다."""
    if not scac:
        return None
    s = scac.strip().upper()
    if not s:
        return None
    return SCAC_FAMILY_MAP.get(s, s)


def _match_unambiguous_prefix(clean: str) -> Optional[str]:
    """SCAC이 생략된 B/L이 단일 선사 고유 접두사에 해당하면 해당 SCAC을 반환합니다."""
    for prefix, (scac, min_len) in UNAMBIGUOUS_PREFIX_TO_SCAC.items():
        if clean.startswith(prefix) and len(clean) >= min_len:
            tail = clean[len(prefix):]
            if tail and any(ch.isdigit() for ch in tail):
                return scac
    return None


def has_explicit_scac_prefix(mbl_no: Optional[str]) -> bool:
    """B/L 번호가 알려진 4자리 SCAC 접두사로 시작하는지 여부를 반환합니다."""
    clean = clean_mbl_no(mbl_no)
    return len(clean) >= 10 and clean[:4] in SCAC_MAPPING


def split_scac_and_core(mbl_no: Optional[str]) -> Tuple[Optional[str], str]:
    """
    B/L 번호를 (SCAC 코드 또는 None, 비교용 Core B/L 번호) 튜플로 분해합니다.

    예:
      - HDMUSELE23366700 -> ("HDMU", "SELE23366700")
      - SELE23366700     -> ("HDMU", "SELE23366700")
      - YMLUN360205129   -> ("YMLU", "N360205129")
      - N360205129       -> ("YMLU", "N360205129")
      - ONEYPUSF12345600 -> ("ONEY", "PUSF12345600")
      - PUSF12345600     -> (None,   "PUSF12345600")
      - MAEU234567890    -> ("MAEU", "234567890")
      - COSU6391234567   -> ("COSU", "6391234567")
    """
    clean = clean_mbl_no(mbl_no)
    if not clean:
        return (None, "")

    if len(clean) >= 10 and clean[:4] in SCAC_MAPPING:
        scac = clean[:4]
        remainder = clean[4:]
        if (remainder and remainder[0].isalpha() and len(remainder) >= 8) or (
            remainder.isdigit() and len(remainder) >= 9
        ):
            return (scac, remainder)
        return (scac, clean)

    inferred_scac = _match_unambiguous_prefix(clean)
    if inferred_scac:
        return (inferred_scac, clean)

    return (None, clean)


def get_mbl_core_id(mbl_no: Optional[str]) -> str:
    """동일 선적 매칭에 사용하는 Core B/L 번호를 반환합니다."""
    _, core = split_scac_and_core(mbl_no)
    return core


def canonicalize_mbl_no(mbl_no: Optional[str]) -> str:
    """
    신규 저장 및 표시용 표준 B/L 번호를 반환합니다.
    - 이미 알려진 4자리 SCAC으로 시작하면 공백/하이픈만 제거해 유지 (예: HDMUSELE23366700)
    - HMM(SELE/SELN/PUSN/PUSE) 또는 Yang Ming(N360) 고유 접두사이면 SCAC을 자동 부여
      (예: SELE23366700 -> HDMUSELE23366700, N360205129 -> YMLUN360205129)
    - 그 외 불명확한 접두사는 억측하지 않고 정제 문자열 그대로 유지
    """
    clean = clean_mbl_no(mbl_no)
    if not clean:
        return ""
    if has_explicit_scac_prefix(clean):
        return clean
    inferred_scac = _match_unambiguous_prefix(clean)
    if inferred_scac:
        return f"{inferred_scac}{clean}"
    return clean


def are_same_mbl(mbl_a: Optional[str], mbl_b: Optional[str]) -> bool:
    """두 B/L 번호가 SCAC 접두사 유무·하이픈·공백 차이를 제외하고 동일한 선적인지 판별합니다."""
    clean_a = clean_mbl_no(mbl_a)
    clean_b = clean_mbl_no(mbl_b)
    if not clean_a or not clean_b:
        return clean_a == clean_b
    if clean_a == clean_b:
        return True

    scac_a, core_a = split_scac_and_core(clean_a)
    scac_b, core_b = split_scac_and_core(clean_b)
    if not core_a or core_a != core_b:
        return False

    fam_a = get_scac_family(scac_a)
    fam_b = get_scac_family(scac_b)
    if fam_a and fam_b:
        return fam_a == fam_b
    return True


def pick_canonical_mbl(mbl_candidates: Sequence[Optional[str]]) -> str:
    """중복 후보 B/L 목록 중 대표(표준) B/L 번호 1개를 결정합니다."""
    cleaned = [canonicalize_mbl_no(m) for m in mbl_candidates if clean_mbl_no(m)]
    if not cleaned:
        return ""

    def _rank(mbl: str) -> Tuple[int, int, int, str]:
        has_scac = 1 if has_explicit_scac_prefix(mbl) else 0
        # 대표 패밀리 SCAC (예: MEDU > MSCU) 우선
        is_primary_family = 0
        if has_scac:
            prefix = mbl[:4]
            is_primary_family = 1 if get_scac_family(prefix) == prefix else 0
        return (has_scac, is_primary_family, len(mbl), mbl)

    return max(cleaned, key=_rank)


def is_shipment_completed_or_arrived(
    shipment: models.Shipment,
    now_utc: Optional[datetime] = None,
) -> bool:
    """
    TrackCargo 상태가 도착/하역/완료이거나 ATA/ETA가 현재 시각 이하인 경우 True를 반환합니다.
    도착 완료된 선적은 [선적 트래킹] 활성 목록에서 제외되고 [선적 관리 & 업로드] 이력에서만 조회됩니다.
    """
    status_l = (shipment.trackcargo_status or "").strip().lower()
    if status_l in COMPLETED_TRACKCARGO_STATUSES or any(
        tok in status_l
        for tok in ("arrived", "discharged", "picked up", "delivered", "completed", "gate out", "gate-out", "입고", "도착")
    ):
        return True
    ref_now = now_utc or datetime.utcnow()
    if getattr(shipment, "ata", None) is not None:
        ata_naive = shipment.ata.replace(tzinfo=None) if shipment.ata.tzinfo else shipment.ata
        if ata_naive <= ref_now:
            return True
    if shipment.eta is not None:
        eta_naive = shipment.eta.replace(tzinfo=None) if shipment.eta.tzinfo else shipment.eta
        if eta_naive <= ref_now:
            return True
    return False


def _is_real_trackcargo_id(order_id: Optional[str]) -> bool:
    return bool(order_id and not str(order_id).startswith("ord_mock_"))


def _status_rank(status: Optional[str]) -> int:
    if not status:
        return 0
    return _STATUS_PROGRESS_RANK.get(status.strip().lower(), 1)


def find_existing_shipment(
    db: Session,
    mbl_no: Optional[str],
) -> Optional[models.Shipment]:
    """
    DB에서 입력 B/L 번호와 동일한 선적(SCAC 접두사 유무 포함)을 안전하게 조회합니다.
    예: 'SELE23366700' 조회 시 'HDMUSELE23366700'을 찾고, 반대도 동일하게 찾습니다.
    """
    clean = clean_mbl_no(mbl_no)
    if not clean:
        return None

    canon = canonicalize_mbl_no(clean)
    _, core = split_scac_and_core(clean)
    exact_candidates = list({clean, canon, core} - {""})

    # 1차: 정확 일치 우선 조회 (인덱스 활용)
    rows = (
        db.query(models.Shipment)
        .filter(func.upper(models.Shipment.mbl_no).in_(exact_candidates))
        .all()
    )

    # 2차: SCAC 접두사가 다른 후보(예: DB에 ONEYPUSF12345600, 입력은 PUSF12345600) 접미사 조회
    if not rows and core and len(core) >= 8:
        suffix_rows = (
            db.query(models.Shipment)
            .filter(models.Shipment.mbl_no.ilike(f"%{core}"))
            .all()
        )
        rows = [s for s in suffix_rows if are_same_mbl(s.mbl_no, clean)]
    else:
        rows = [s for s in rows if are_same_mbl(s.mbl_no, clean)]

    if not rows:
        return None
    if len(rows) == 1:
        return rows[0]

    # 입력에 SCAC이 없는데 DB에 서로 다른 명시적 SCAC 패밀리가 2개 이상이면 오매칭 방지
    if not has_explicit_scac_prefix(clean) and not _match_unambiguous_prefix(clean):
        families = {
            get_scac_family(split_scac_and_core(s.mbl_no)[0])
            for s in rows
            if split_scac_and_core(s.mbl_no)[0]
        }
        if len(families) > 1:
            exact = [s for s in rows if clean_mbl_no(s.mbl_no) == clean]
            return exact[0] if exact else None

    # 복수 후보 시 주문 수가 가장 많고 표준 MBL에 가까운 레코드 우선 반환
    def _pick_key(s: models.Shipment) -> Tuple[int, int, int, int]:
        order_cnt = len(s.orders) if s.orders is not None else 0
        exact_canon = 1 if clean_mbl_no(s.mbl_no) == canon else 0
        real_tc = 1 if _is_real_trackcargo_id(s.trackcargo_order_id) else 0
        return (order_cnt, exact_canon, real_tc, -s.id)

    return max(rows, key=_pick_key)


def resolve_shipment_from_collections(
    mbl_no: Optional[str],
    shipments_by_mbl: Dict[str, models.Shipment],
    shipments_by_core: Dict[str, List[models.Shipment]],
) -> Optional[models.Shipment]:
    """
    메모리 캐시(erp_upload_router MasterCache 등)에서 SCAC 접두사 유무와 무관하게
    기존 Shipment를 안전하게 조회합니다.
    """
    clean = clean_mbl_no(mbl_no)
    if not clean:
        return None

    canon = canonicalize_mbl_no(clean)
    if canon in shipments_by_mbl:
        return shipments_by_mbl[canon]
    if clean in shipments_by_mbl:
        return shipments_by_mbl[clean]

    _, core = split_scac_and_core(clean)
    if not core:
        return None

    candidates = [s for s in shipments_by_core.get(core, []) if are_same_mbl(s.mbl_no, clean)]
    if not candidates:
        return None
    if len(candidates) == 1:
        return candidates[0]

    # 비명시적 입력에 서로 다른 선사 패밀리가 공존하면 오매칭 방지
    if not has_explicit_scac_prefix(clean) and not _match_unambiguous_prefix(clean):
        families = {
            get_scac_family(split_scac_and_core(s.mbl_no)[0])
            for s in candidates
            if split_scac_and_core(s.mbl_no)[0]
        }
        if len(families) > 1:
            return None

    def _pick_key(s: models.Shipment) -> Tuple[int, int, int]:
        has_scac = 1 if has_explicit_scac_prefix(s.mbl_no) else 0
        real_tc = 1 if _is_real_trackcargo_id(s.trackcargo_order_id) else 0
        return (has_scac, real_tc, -s.id)

    return max(candidates, key=_pick_key)


def _coalesce_shipment_metadata(
    survivor: models.Shipment,
    duplicates: Sequence[models.Shipment],
    target_mbl: str,
) -> None:
    """중복 Shipment들의 운항·TrackCargo·AIS 경로 메타데이터를 survivor에 손실 없이 병합합니다."""
    ordered_dups = sorted(
        duplicates,
        key=lambda d: (
            1 if _is_real_trackcargo_id(d.trackcargo_order_id) else 0,
            len(d.route_coordinates or []),
            d.trackcargo_last_sync or datetime.min,
        ),
        reverse=True,
    )

    for dup in ordered_dups:
        # 1. TrackCargo Order ID (실제 ID 우선, mock ID 대체)
        if not _is_real_trackcargo_id(survivor.trackcargo_order_id) and _is_real_trackcargo_id(dup.trackcargo_order_id):
            survivor.trackcargo_order_id = dup.trackcargo_order_id

        # 2. TrackCargo 상태 (진행 단계가 더 높거나, 동일 단계에서 더 최신 동기화 시각 우선)
        surv_rank = _status_rank(survivor.trackcargo_status)
        dup_rank = _status_rank(dup.trackcargo_status)
        if dup.trackcargo_status:
            if dup_rank > surv_rank:
                survivor.trackcargo_status = dup.trackcargo_status
            elif dup_rank == surv_rank and dup.trackcargo_last_sync and (
                not survivor.trackcargo_last_sync or dup.trackcargo_last_sync > survivor.trackcargo_last_sync
            ):
                survivor.trackcargo_status = dup.trackcargo_status

        if dup.trackcargo_last_sync and (
            not survivor.trackcargo_last_sync or dup.trackcargo_last_sync > survivor.trackcargo_last_sync
        ):
            survivor.trackcargo_last_sync = dup.trackcargo_last_sync

        if _is_real_trackcargo_id(survivor.trackcargo_order_id) and survivor.trackcargo_status:
            survivor.trackcargo_error = None
        elif not survivor.trackcargo_error and dup.trackcargo_error:
            survivor.trackcargo_error = dup.trackcargo_error

        # 3. 기본 운항 메타데이터 (누락된 필드 보강)
        for col in (
            "carrier",
            "pol",
            "pod",
            "vessel",
            "voyage",
            "etd",
            "atd",
            "eta",
            "ata",
            "vessel_name",
            "vessel_imo",
            "vessel_mmsi",
            "vessel_speed_kn",
            "vessel_course_deg",
            "reported_distance_km",
            "last_lat",
            "last_lng",
            "route_updated_at",
        ):
            if getattr(survivor, col) in (None, "") and getattr(dup, col) not in (None, ""):
                setattr(survivor, col, getattr(dup, col))

        # 4. AIS 경로 좌표 (더 풍부한 좌표 배열 우선 보존)
        surv_coords = survivor.route_coordinates if isinstance(survivor.route_coordinates, list) else []
        dup_coords = dup.route_coordinates if isinstance(dup.route_coordinates, list) else []
        if len(dup_coords) > len(surv_coords):
            survivor.route_coordinates = dup_coords
            if dup.last_lat is not None:
                survivor.last_lat = dup.last_lat
            if dup.last_lng is not None:
                survivor.last_lng = dup.last_lng
            if dup.reported_distance_km is not None:
                survivor.reported_distance_km = dup.reported_distance_km
            if dup.route_updated_at is not None:
                survivor.route_updated_at = dup.route_updated_at

    # 부산항 오타(KRBUS) 교정 및 선사명 보강
    if survivor.pol and survivor.pol.strip().upper() == "KRBUS":
        survivor.pol = "KRPUS"
    if not survivor.carrier:
        inferred_carrier = get_carrier_name(target_mbl)
        if inferred_carrier:
            survivor.carrier = inferred_carrier


def merge_duplicate_shipments(
    db: Session,
    normalize_single_mbls: bool = True,
) -> Dict[str, Any]:
    """
    DB 내 동일 선적(SCAC 접두사 분리 또는 동일 TrackCargo Order ID 공유)으로 쪼개진
    중복 Shipment 레코드를 단일 표준 Shipment로 안전하게 통합합니다.

    - 멱등성(Idempotent) 보장: 이미 정리된 DB에서 재실행 시 DB Write 없이 즉시 종료됩니다.
    - ForeignKey(orders.shipment_id) 이전 -> 중복 삭제 + flush -> 표준 mbl_no 갱신 순서로
      PostgreSQL UNIQUE 제약 충돌 및 ORM 관계 초기화 문제를 원천 차단합니다.
    """
    shipments: List[models.Shipment] = (
        db.query(models.Shipment).order_by(models.Shipment.id.asc()).all()
    )
    if not shipments:
        return {
            "merged_groups": 0,
            "deleted_duplicates": 0,
            "reassigned_orders": 0,
            "normalized_mbls": 0,
        }

    # 주문 수 미리 집계 (1회 쿼리)
    order_count_rows = (
        db.query(models.Order.shipment_id, func.count(models.Order.id))
        .filter(models.Order.shipment_id.isnot(None))
        .group_by(models.Order.shipment_id)
        .all()
    )
    order_counts: Dict[int, int] = {sid: cnt for sid, cnt in order_count_rows}

    # Union-Find 초기화
    parent: Dict[int, int] = {s.id: s.id for s in shipments}
    by_id: Dict[int, models.Shipment] = {s.id: s for s in shipments}

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    # 1) Core B/L 기반 그룹핑 (명시적 SCAC 충돌 방지)
    by_core: Dict[str, List[models.Shipment]] = defaultdict(list)
    for s in shipments:
        core = get_mbl_core_id(s.mbl_no)
        if core:
            by_core[core].append(s)

    for core, bucket in by_core.items():
        if len(bucket) < 2:
            continue
        by_family: Dict[Optional[str], List[models.Shipment]] = defaultdict(list)
        for s in bucket:
            scac, _ = split_scac_and_core(s.mbl_no)
            by_family[get_scac_family(scac)].append(s)

        non_none_families = [f for f in by_family.keys() if f is not None]
        if len(non_none_families) <= 1:
            # 단일 선사 패밀리 (또는 전부 미지정) -> 전체 통합 안전
            first_id = bucket[0].id
            for other in bucket[1:]:
                union(first_id, other.id)
        else:
            # 서로 다른 명시적 SCAC 패밀리가 공존 -> 동일 패밀리 내부만 통합
            for fam, fam_rows in by_family.items():
                if fam is not None and len(fam_rows) > 1:
                    first_id = fam_rows[0].id
                    for other in fam_rows[1:]:
                        union(first_id, other.id)

    # 2) 동일 실(non-mock) TrackCargo Order ID 공유 레코드 그룹핑
    by_tc_id: Dict[str, List[models.Shipment]] = defaultdict(list)
    for s in shipments:
        if _is_real_trackcargo_id(s.trackcargo_order_id):
            by_tc_id[str(s.trackcargo_order_id).strip()].append(s)

    for tc_id, bucket in by_tc_id.items():
        if len(bucket) < 2:
            continue
        # 명시적 SCAC 패밀리가 서로 충돌하지 않는 경우에만 통합
        fams = {
            get_scac_family(split_scac_and_core(s.mbl_no)[0])
            for s in bucket
            if split_scac_and_core(s.mbl_no)[0]
        }
        if len(fams) <= 1:
            first_id = bucket[0].id
            for other in bucket[1:]:
                union(first_id, other.id)

    # 연결 컴포넌트 구성
    components: Dict[int, List[models.Shipment]] = defaultdict(list)
    for s in shipments:
        components[find(s.id)].append(s)

    existing_mbls = {s.mbl_no for s in shipments if s.mbl_no}

    merged_groups = 0
    deleted_duplicates = 0
    reassigned_orders = 0
    normalized_mbls = 0

    for root_id, group in components.items():
        target_mbl = pick_canonical_mbl([s.mbl_no for s in group])
        if not target_mbl:
            continue

        if len(group) == 1:
            s = group[0]
            if (
                normalize_single_mbls
                and s.mbl_no != target_mbl
                and target_mbl not in existing_mbls
            ):
                old_mbl = s.mbl_no
                s.mbl_no = target_mbl
                if not s.carrier:
                    inferred = get_carrier_name(target_mbl)
                    if inferred:
                        s.carrier = inferred
                existing_mbls.discard(old_mbl)
                existing_mbls.add(target_mbl)
                normalized_mbls += 1
            continue

        # 중복 그룹 병합!
        def _survivor_score(s: models.Shipment) -> Tuple[int, int, int, int, int]:
            return (
                order_counts.get(s.id, 0),
                1 if _is_real_trackcargo_id(s.trackcargo_order_id) else 0,
                len(s.route_coordinates or []),
                1 if s.mbl_no == target_mbl else 0,
                -s.id,
            )

        survivor = max(group, key=_survivor_score)
        duplicates = [s for s in group if s.id != survivor.id]

        # 1) 메타데이터 손실 없이 병합
        _coalesce_shipment_metadata(survivor, duplicates, target_mbl)

        # 2) 중복 Shipment에 묶여있던 모든 Order를 survivor로 이전 (ORM 수준 안전 처리)
        for dup in duplicates:
            dup_orders = (
                db.query(models.Order)
                .filter(models.Order.shipment_id == dup.id)
                .all()
            )
            for od in dup_orders:
                od.shipment_id = survivor.id
                if not od.etd and survivor.etd:
                    od.etd = survivor.etd
                if not od.eta and survivor.eta:
                    od.eta = survivor.eta
                if not od.vessel and survivor.vessel:
                    od.vessel = survivor.vessel
                reassigned_orders += 1

        db.flush()

        # 3) 중복 레코드 삭제 (SQLAlchemy 관계 캐시 역null화 방지를 위해 expire 후 삭제)
        for dup in duplicates:
            old_dup_mbl = dup.mbl_no
            db.expire(dup, ["orders"])
            db.delete(dup)
            existing_mbls.discard(old_dup_mbl)
            deleted_duplicates += 1

        # UNIQUE(mbl_no) 인덱스 해제 선반영
        db.flush()

        # 4) survivor의 mbl_no를 표준 MBL로 확정
        if survivor.mbl_no != target_mbl and target_mbl not in existing_mbls:
            old_surv_mbl = survivor.mbl_no
            survivor.mbl_no = target_mbl
            existing_mbls.discard(old_surv_mbl)
            existing_mbls.add(target_mbl)
            normalized_mbls += 1

        db.flush()
        merged_groups += 1

    if merged_groups > 0 or normalized_mbls > 0:
        db.commit()
        logger.info(
            "[MBL Deduplication] merged_groups=%d, deleted_duplicates=%d, "
            "reassigned_orders=%d, normalized_mbls=%d",
            merged_groups,
            deleted_duplicates,
            reassigned_orders,
            normalized_mbls,
        )

    return {
        "merged_groups": merged_groups,
        "deleted_duplicates": deleted_duplicates,
        "reassigned_orders": reassigned_orders,
        "normalized_mbls": normalized_mbls,
    }


def cleanup_invalid_shipments(db: Session) -> Dict[str, int]:
    """
    mbl_no가 '0', '0.0', '-', 6자리 미만 등 무효한 더미 Shipment 레코드를 탐지하여
    연결된 모든 주문의 shipment_id를 NULL로 해제하고 무효 선적 레코드를 안전하게 삭제합니다.
    (id/mbl_no 최소 컬럼만 조회하여 route_coordinates JSON 풀로드를 방지하고, 400건 청크로 일괄 처리합니다.)
    """
    rows = db.query(models.Shipment.id, models.Shipment.mbl_no).all()
    invalid_ids = [sid for sid, mbl in rows if not is_valid_mbl_no(mbl)]
    if not invalid_ids:
        return {"deleted_shipments": 0, "unlinked_orders": 0}

    unlinked_orders = 0
    deleted_shipments = 0
    chunk_size = 400
    for idx in range(0, len(invalid_ids), chunk_size):
        chunk = invalid_ids[idx : idx + chunk_size]
        unlinked_orders += (
            db.query(models.Order)
            .filter(models.Order.shipment_id.in_(chunk))
            .update({models.Order.shipment_id: None}, synchronize_session="fetch")
        )
        db.flush()
        deleted_shipments += (
            db.query(models.Shipment)
            .filter(models.Shipment.id.in_(chunk))
            .delete(synchronize_session="fetch")
        )

    db.commit()
    logger.info(
        "[MBL Cleanup] Deleted %d invalid shipments (ids=%s) and unlinked %d orders.",
        deleted_shipments,
        invalid_ids,
        unlinked_orders,
    )
    return {
        "deleted_shipments": int(deleted_shipments or 0),
        "unlinked_orders": int(unlinked_orders or 0),
    }
