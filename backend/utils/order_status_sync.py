"""
[주문/배송현황] 타임라인 P/O 정보값 기반 '진행상황' 5단계 자동 연동 단일 기준 모듈.

단계별 자동 변동 규칙:
- 1단계 [주문] (CONFIRMED):
  신규 발주 생성/업로드 시 기본 시작 단계.
- 2단계 [생산] (IN_PRODUCTION):
  '포장예정(packing_date)' 항목에 유효한 날짜 정보값(또는 포장완료 표기)이 존재하는 경우 자동 전환.
- 3단계 [배송] (SHIPPING):
  '포장예정' 날짜가 현재 날짜를 지났더라도 '도착지/일정'의 ETD/ETA 정보값이 없으면
  [배송]으로 넘어가지 않으며, ETD 또는 ETA 정보값이 실제로 존재하는 경우에만 [배송]으로 전환.
- 4단계 [항구도착] (ARRIVED):
  기존 자동 항구도착 로직과 동일하게 ETA(유럽 법인 Europe/Berlin 기준) 경과 또는
  TrackCargo 도착(ATA/Arrived/Discharged 등) 상태 충족 시 [항구도착]으로 자동 전환.
- 5단계 [입고] (IN_STOCK):
  '입고증 PDF 업로드(Einlagerungsmeldung)'를 통해 입고 확인이 완료된 P/O 건은
  최종 [입고] 단계로 자동 전환(창고 위치 자동 정규화 포함).

보호 원칙:
1. 이미 출고(DISPATCHED)·판매완료(SOLD)된 주문 및 타임라인 완료(is_timeline_completed=True)
   주문은 자동 동기화 대상에서 제외하여 역행/변경을 차단합니다.
2. 이미 더 상위 단계에 도달한 주문은 자동 로직에 의해 역행시키지 않습니다.
3. 관리자가 수동으로 역방향 롤백(BACKWARD)한 주문은 자동 조회/배치 동기화 시
   관리자 의도를 존중하여 롤백 직전 단계 이상으로 강제 재전환하지 않습니다.
"""

from __future__ import annotations

from datetime import date, datetime
import logging
import re
from typing import Any, Dict, Iterable, Optional, Set, Tuple

from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

import models
from utils.mbl_utils import is_valid_mbl_no
from utils.trackcargo_arrival import (
    POST_ARRIVAL_STATUSES,
    SYSTEM_NORMALIZATION_REASON_PREFIX,
    _resolve_system_actor_id,
    _to_eu_date,
    _to_naive_utc,
    _would_trackcargo_order_promote,
    has_eta_passed_today,
    is_trackcargo_arrived_status,
    is_trackcargo_linked_shipment,
    sync_order_with_trackcargo_shipment,
)
from utils.warehouse_utils import resolve_order_warehouse

logger = logging.getLogger(__name__)

STATUS_RANK: Dict[models.OrderStatus, int] = {
    models.OrderStatus.CONFIRMED: 10,
    models.OrderStatus.IN_PRODUCTION: 20,
    models.OrderStatus.SHIPPING: 30,
    models.OrderStatus.ARRIVED: 40,
    models.OrderStatus.IN_STOCK: 50,
    models.OrderStatus.DISPATCHED: 60,
    models.OrderStatus.SOLD: 70,
}

_EMPTY_PACKING_TOKENS: Set[str] = {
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
    "?",
    "미정",
}

_PACKED_STATUS_TOKENS: Set[str] = {
    "PACKED",
    "포장완료",
}


def warehouse_receipt_cargo_filter():
    """
    창고 입고증 PDF(Einlagerungsmeldung) 기반 CargoDetail만 선별하는 필터.
    화물정보 엑셀 대량 업로드('EXCEL_BULK')로 등록된 순수 제원 데이터는
    5단계 타임라인 자동 [입고(IN_STOCK)] 승격 트리거에서 제외합니다.
    (기존 레거시 행 source IS NULL은 입고증 PDF로 간주해 하위 호환 유지)
    """
    return or_(
        models.CargoDetail.source.is_(None),
        models.CargoDetail.source != models.CARGO_SOURCE_EXCEL_BULK,
    )


def _clean_packing_str(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float) and val != val:  # NaN
        return ""
    return re.sub(r"\s+", " ", str(val).strip())


def has_packing_date_value(val: Any) -> bool:
    """
    '포장예정(packing_date)' 항목에 유효한 날짜 정보값이 입력되어 있는지 판별합니다.
    지원 형식:
      - datetime / date 객체 (2000~2100년)
      - 'YYYY-MM-DD', 'YYYY.MM.DD', 'YYYY/MM/DD' (시간 접미사 허용)
      - 'YY-MM-DD', 'YY.MM.DD', 'YY/MM/DD'
      - 'DD.MM.YYYY', 'DD/MM/YYYY', 'DD-MM-YYYY'
      - 'YYYY-MM', 'YYYY.MM', 'YYYY/MM', 'YY-MM', 'YY.MM', 'YY/MM'
      - '26년 12월', '2026년 12월', '2026년 12월 30일', '26년 12월 30일'
    """
    if val is None:
        return False
    if isinstance(val, datetime):
        return 2000 <= val.year <= 2100
    if isinstance(val, date):
        return 2000 <= val.year <= 2100

    s = _clean_packing_str(val)
    if not s or s.lower() in _EMPTY_PACKING_TOKENS:
        return False

    # 1) YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD (선택적 시간 접미사, 일자 미정 'YYYY-MM-00' 월 단위 표기 포함)
    m_ymd = re.match(r"^(20\d{2})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s].*)?$", s)
    if m_ymd:
        year, month, day = int(m_ymd.group(1)), int(m_ymd.group(2)), int(m_ymd.group(3))
        if day == 0:
            return 1 <= month <= 12
        try:
            date(year, month, day)
            return True
        except ValueError:
            return False

    # 2) DD.MM.YYYY / DD/MM/YYYY / DD-MM-YYYY (유럽식 일.월.년)
    m_dmy = re.match(r"^(\d{1,2})[-./](\d{1,2})[-./](20\d{2})$", s)
    if m_dmy:
        try:
            date(int(m_dmy.group(3)), int(m_dmy.group(2)), int(m_dmy.group(1)))
            return True
        except ValueError:
            return False

    # 3) YY-MM-DD / YY.MM.DD / YY/MM/DD (일자 미정 'YY-MM-00' 허용)
    m_y2md = re.match(r"^(\d{2})[-./](\d{1,2})[-./](\d{1,2})$", s)
    if m_y2md:
        year, month, day = 2000 + int(m_y2md.group(1)), int(m_y2md.group(2)), int(m_y2md.group(3))
        if day == 0:
            return 1 <= month <= 12
        try:
            date(year, month, day)
            return True
        except ValueError:
            return False

    # 4) YYYY-MM / YYYY.MM / YYYY/MM 또는 YY-MM / YY.MM / YY/MM
    m_ym = re.match(r"^(?:(20\d{2})|(\d{2}))[-./](\d{1,2})$", s)
    if m_ym:
        month = int(m_ym.group(3))
        return 1 <= month <= 12

    # 5) 한국어 연월/연월일: '27년 1월', '2027년 01월', '2026년 12월 30일'
    m_kr = re.match(r"^(?:20)?(\d{2})년\s*(\d{1,2})월(?:\s*(\d{1,2})일)?$", s)
    if m_kr:
        year = 2000 + int(m_kr.group(1))
        month = int(m_kr.group(2))
        if m_kr.group(3):
            try:
                date(year, month, int(m_kr.group(3)))
                return True
            except ValueError:
                return False
        return 1 <= month <= 12

    return False


def is_packed_status_token(val: Any) -> bool:
    """'PACKED' / '포장완료' 등 이미 포장이 완료된 표기인지 판별합니다."""
    s = _clean_packing_str(val)
    if not s:
        return False
    compact = re.sub(r"\s+", "", s).upper()
    return compact in _PACKED_STATUS_TOKENS


def should_be_in_production_by_packing(val: Any) -> bool:
    """
    2단계 [생산] 진입 조건:
    포장예정(packing_date)에 날짜 정보값이 입력되어 있거나 포장완료(PACKED) 표기가 존재하면 True.
    """
    return has_packing_date_value(val) or is_packed_status_token(val)


def resolve_effective_schedule(
    etd: Optional[datetime],
    eta: Optional[datetime],
    shipment: Optional[models.Shipment] = None,
) -> Tuple[bool, Optional[datetime], Optional[datetime], Optional[datetime]]:
    """
    Order 및 연결된 Shipment의 유효한 ETD / ETA / ATA 일정을 산출하고,
    '도착지/일정' 내 ETD 또는 ETA 정보값 존재 여부를 반환합니다.

    프론트엔드(AdminDashboard.getOrderScheduleInfo) 및 trackcargo_arrival과 동일하게:
    - 유효한 B/L을 보유하고 TrackCargo와 실제 연동된 선적인 경우에만 Shipment의 ETD/ETA/ATA를 폴백 참조합니다.
    - TrackCargo 미연동 선적(또는 무효 B/L)은 Order 자체의 ETD/ETA만 기준으로 판정하여
      화면('ETD: -, ETA: -')과 백엔드 상태 판정이 불일치하거나 더미 선적 일정이 유입되는 것을 차단합니다.
    """
    ord_etd = _to_naive_utc(etd)
    ord_eta = _to_naive_utc(eta)
    valid_shipment = (
        shipment
        if (shipment is not None and is_valid_mbl_no(getattr(shipment, "mbl_no", None)))
        else None
    )

    if valid_shipment is not None and is_trackcargo_linked_shipment(valid_shipment):
        ship_etd = _to_naive_utc(valid_shipment.etd)
        ship_eta = _to_naive_utc(valid_shipment.eta)
        ship_ata = _to_naive_utc(getattr(valid_shipment, "ata", None))
        eff_etd = ord_etd or ship_etd
        eff_eta = ship_eta or ord_eta
        eff_ata = ship_ata
    else:
        eff_etd = ord_etd
        eff_eta = ord_eta
        eff_ata = None

    has_etd_or_eta = eff_etd is not None or eff_eta is not None
    return has_etd_or_eta, eff_etd, eff_eta, eff_ata


def derive_auto_order_status(
    *,
    existing_status: Optional[models.OrderStatus] = None,
    packing_date: Any = None,
    etd: Optional[datetime] = None,
    eta: Optional[datetime] = None,
    shipment: Optional[models.Shipment] = None,
    has_warehouse_receipt: bool = False,
    is_trackcargo_arrived: bool = False,
    now_utc: Optional[datetime] = None,
    rolled_back_from_status: Optional[models.OrderStatus] = None,
    preserve_existing: bool = True,
) -> Tuple[models.OrderStatus, Optional[str]]:
    """
    P/O 정보값(포장예정, ETD/ETA, 도착 상태, 입고증 PDF 확인 여부)으로부터
    5단계 자동 연동 규칙에 따른 목표 OrderStatus와 전환 사유를 계산합니다.
    """
    if existing_status in (models.OrderStatus.DISPATCHED, models.OrderStatus.SOLD):
        return existing_status, None

    if existing_status == models.OrderStatus.IN_STOCK and preserve_existing:
        return models.OrderStatus.IN_STOCK, None

    ref_now = _to_naive_utc(now_utc) or datetime.utcnow()
    valid_shipment = (
        shipment
        if (shipment is not None and is_valid_mbl_no(getattr(shipment, "mbl_no", None)))
        else None
    )
    has_etd_or_eta, eff_etd, eff_eta, ship_ata = resolve_effective_schedule(etd, eta, valid_shipment)

    tc_linked = is_trackcargo_linked_shipment(valid_shipment)
    tc_arrived = bool(is_trackcargo_arrived) or (
        tc_linked
        and (
            is_trackcargo_arrived_status(getattr(valid_shipment, "trackcargo_status", None))
            or (ship_ata is not None and has_eta_passed_today(ship_ata, now_utc=ref_now))
        )
    )
    eta_passed = has_eta_passed_today(eff_eta, now_utc=ref_now) if eff_eta is not None else False

    candidate: models.OrderStatus
    reason: Optional[str] = None

    # 5단계 [입고]: 입고증 PDF 업로드로 입고 확인 완료된 경우
    if has_warehouse_receipt:
        candidate = models.OrderStatus.IN_STOCK
        reason = "입고증 PDF 입고 확인 자동 입고(IN_STOCK) 전환"
    # 4단계 [항구도착]: TrackCargo 도착 판정 또는 유효 ETD/ETA 보유 + ETA 경과
    elif tc_arrived:
        candidate = models.OrderStatus.ARRIVED
        mbl_hint = f", MBL: {valid_shipment.mbl_no}" if valid_shipment and valid_shipment.mbl_no else ""
        tc_stat = getattr(valid_shipment, "trackcargo_status", None) if valid_shipment else None
        if ship_ata is not None and has_eta_passed_today(ship_ata, now_utc=ref_now):
            reason = f"TrackCargo 실제 도착일(ATA) 경과 자동 항구도착 전환 (ATA: {_to_eu_date(ship_ata)}{mbl_hint})"
        else:
            reason = f"TrackCargo 도착 상태({tc_stat or 'Arrived'}) 자동 항구도착 전환{mbl_hint}"
    # 3단계 [배송] / 4단계 [항구도착]: '도착지/일정' ETD 또는 ETA 정보값이 존재하는 경우에만 진입
    elif has_etd_or_eta:
        if eta_passed:
            candidate = models.OrderStatus.ARRIVED
            reason = f"ETA 경과 자동 항구도착 전환 (ETA: {_to_eu_date(eff_eta)})"
        else:
            candidate = models.OrderStatus.SHIPPING
            etd_lbl = _to_eu_date(eff_etd) if eff_etd else "-"
            eta_lbl = _to_eu_date(eff_eta) if eff_eta else "-"
            reason = f"도착지/일정(ETD/ETA) 반영 자동 배송(SHIPPING) 전환 (ETD: {etd_lbl}, ETA: {eta_lbl})"
    # 2단계 [생산]: ETD/ETA가 없으면 포장예정 날짜가 지났더라도 [배송]으로 넘어가지 않고 [생산] 유지/전환
    elif should_be_in_production_by_packing(packing_date):
        candidate = models.OrderStatus.IN_PRODUCTION
        reason = f"포장예정 일정 등록 자동 생산(IN_PRODUCTION) 전환 (PACKING: {_clean_packing_str(packing_date)})"
    # 1단계 [주문]: 기본 시작 단계
    else:
        candidate = models.OrderStatus.CONFIRMED
        reason = None

    # 관리자 수동 롤백(BACKWARD) 존중: 롤백 직전 단계 이상으로 자동 재전환 차단
    if (
        rolled_back_from_status is not None
        and existing_status is not None
        and STATUS_RANK.get(candidate, 0) >= STATUS_RANK.get(rolled_back_from_status, 0)
    ):
        return existing_status, None

    # 비역행 보호: 이미 더 높은 단계에 도달한 주문은 유지
    if preserve_existing and existing_status is not None:
        if STATUS_RANK.get(existing_status, 0) >= STATUS_RANK.get(candidate, 0):
            return existing_status, None

    return candidate, reason


def get_latest_manual_rollbacks(
    db: Session,
    order_ids: Iterable[int],
) -> Dict[int, Tuple[models.OrderStatus, models.OrderStatus]]:
    """
    주어진 order_ids 중 가장 최근 상태 이력이 관리자 수동 롤백(BACKWARD)인 주문에 대해
    {order_id: (from_status, to_status)} 맵을 단일 청크 쿼리로 조회합니다.
    """
    id_list = list(dict.fromkeys(oid for oid in order_ids if oid is not None))
    if not id_list:
        return {}

    rollbacks: Dict[int, Tuple[models.OrderStatus, models.OrderStatus]] = {}
    chunk_size = 400
    for idx in range(0, len(id_list), chunk_size):
        chunk = id_list[idx : idx + chunk_size]
        rows = (
            db.query(
                models.OrderStatusHistory.order_id,
                models.OrderStatusHistory.direction,
                models.OrderStatusHistory.from_status,
                models.OrderStatusHistory.to_status,
                models.OrderStatusHistory.reason,
            )
            .filter(models.OrderStatusHistory.order_id.in_(chunk))
            .order_by(
                models.OrderStatusHistory.order_id.asc(),
                models.OrderStatusHistory.changed_at.desc(),
                models.OrderStatusHistory.id.desc(),
            )
            .all()
        )

        seen: Set[int] = set()
        for oid, direction, from_status, to_status, reason in rows:
            if oid in seen:
                continue
            if (reason or "").strip().startswith(SYSTEM_NORMALIZATION_REASON_PREFIX):
                continue
            seen.add(oid)
            if direction == models.OrderDirection.BACKWARD and from_status and to_status:
                rollbacks[oid] = (from_status, to_status)
    return rollbacks


def get_order_manual_rollback_from_status(
    db: Session,
    order: models.Order,
) -> Optional[models.OrderStatus]:
    """단건 주문의 최신 비-시스템 상태 이력이 현재 상태로의 수동 BACKWARD 롤백이면 롤백 이전 상태를 반환합니다."""
    if order.id is None:
        return None
    rows = (
        db.query(
            models.OrderStatusHistory.direction,
            models.OrderStatusHistory.from_status,
            models.OrderStatusHistory.to_status,
            models.OrderStatusHistory.reason,
        )
        .filter(models.OrderStatusHistory.order_id == order.id)
        .order_by(
            models.OrderStatusHistory.changed_at.desc(),
            models.OrderStatusHistory.id.desc(),
        )
        .all()
    )
    for direction, from_status, to_status, reason in rows:
        if (reason or "").strip().startswith(SYSTEM_NORMALIZATION_REASON_PREFIX):
            continue
        if direction == models.OrderDirection.BACKWARD and to_status == order.current_status:
            return from_status
        return None
    return None


def apply_auto_order_status(
    order: models.Order,
    *,
    db: Optional[Session] = None,
    shipment: Optional[models.Shipment] = None,
    has_warehouse_receipt: bool = False,
    is_trackcargo_arrived: bool = False,
    now_utc: Optional[datetime] = None,
    actor_user_id: Optional[int] = None,
    trigger_source: str = "",
    respect_manual_rollback: bool = True,
    rolled_back_from_status: Optional[models.OrderStatus] = None,
    rollback_prefetched: bool = False,
) -> Dict[str, Any]:
    """
    단일 Order 객체에 5단계 진행상황 자동 연동 로직을 적용하고,
    상태가 승격된 경우 current_status / current_status_changed_at / warehouse(입고 시) /
    OrderStatusHistory를 일관되게 갱신합니다.
    """
    if (
        order.current_status in (models.OrderStatus.DISPATCHED, models.OrderStatus.SOLD)
        or getattr(order, "is_timeline_completed", False) is True
    ):
        return {"changed": False, "from_status": order.current_status, "to_status": order.current_status, "reason": None}

    eff_shipment = shipment if shipment is not None else getattr(order, "shipment", None)
    eff_rollback_from = rolled_back_from_status
    if (
        respect_manual_rollback
        and not rollback_prefetched
        and eff_rollback_from is None
        and db is not None
        and order.id is not None
    ):
        eff_rollback_from = get_order_manual_rollback_from_status(db, order)

    ref_now = _to_naive_utc(now_utc) or datetime.utcnow()
    target_status, reason = derive_auto_order_status(
        existing_status=order.current_status,
        packing_date=order.packing_date,
        etd=order.etd,
        eta=order.eta,
        shipment=eff_shipment,
        has_warehouse_receipt=has_warehouse_receipt,
        is_trackcargo_arrived=is_trackcargo_arrived,
        now_utc=ref_now,
        rolled_back_from_status=eff_rollback_from if respect_manual_rollback else None,
        preserve_existing=True,
    )

    prev_status = order.current_status
    if target_status == prev_status:
        return {"changed": False, "from_status": prev_status, "to_status": target_status, "reason": None}

    order.current_status = target_status
    order.current_status_changed_at = ref_now

    if target_status == models.OrderStatus.IN_STOCK:
        fallback_pod = eff_shipment.pod if eff_shipment is not None else None
        order.warehouse = resolve_order_warehouse(
            order.warehouse,
            order.destination_port,
            fallback_port=fallback_pod,
        )

    full_reason = f"[{trigger_source}] {reason}" if trigger_source and reason else (reason or trigger_source or None)

    if db is not None and order.id is not None:
        resolved_actor = actor_user_id if actor_user_id is not None else _resolve_system_actor_id(db)
        if resolved_actor is not None:
            db.add(
                models.OrderStatusHistory(
                    order_id=order.id,
                    from_status=prev_status,
                    to_status=target_status,
                    direction=models.OrderDirection.FORWARD,
                    changed_by_id=resolved_actor,
                    changed_at=ref_now,
                    reason=full_reason,
                    snapshot={
                        "packing_date": order.packing_date,
                        "etd": order.etd.isoformat() if order.etd else None,
                        "eta": order.eta.isoformat() if order.eta else None,
                        "actual_date": order.actual_date.isoformat() if order.actual_date else None,
                        "warehouse": order.warehouse,
                    },
                )
            )

    return {
        "changed": True,
        "from_status": prev_status,
        "to_status": target_status,
        "reason": full_reason,
    }


def auto_sync_timeline_orders(
    db: Session,
    now_utc: Optional[datetime] = None,
) -> Dict[str, int]:
    """
    활성 타임라인 주문(CONFIRMED / IN_PRODUCTION / SHIPPING / ARRIVED, 미완료 건)을 일괄 점검하여:
    1) TrackCargo 연동 선적의 ETA/Actual 일정을 Order에 공유 동기화
    2) 2단계(포장예정 날짜 -> IN_PRODUCTION), 3단계(ETD/ETA 존재 -> SHIPPING),
       4단계(ETA 경과 또는 TrackCargo 도착 -> ARRIVED),
       5단계(입고증 CargoDetail 존재 -> IN_STOCK) 자동 진행상황 연동을 수행합니다.
    관리자가 수동으로 역방향 롤백(BACKWARD)한 주문은 자동 재전환하지 않습니다.
    """
    candidates = (
        db.query(models.Order)
        .options(joinedload(models.Order.shipment))
        .filter(
            models.Order.current_status.notin_(POST_ARRIVAL_STATUSES),
            models.Order.is_timeline_completed.isnot(True),
        )
        .all()
    )
    if not candidates:
        return {
            "checked": 0,
            "synced": 0,
            "promoted": 0,
            "promoted_in_production": 0,
            "promoted_shipping": 0,
            "promoted_arrived": 0,
            "promoted_in_stock": 0,
        }

    ref_now = _to_naive_utc(now_utc) or datetime.utcnow()

    # 입고증 PDF 업로드로 이미 CargoDetail이 등록된 S/N 집합 1회 조회 (N+1 방지, EXCEL_BULK 제외)
    has_any_sn = any(o.serial_number and str(o.serial_number).strip() for o in candidates)
    cargo_sns: Set[str] = set()
    if has_any_sn:
        cargo_sns = {
            str(row[0]).strip().upper()
            for row in db.query(models.CargoDetail.serial_number)
            .filter(warehouse_receipt_cargo_filter())
            .distinct()
            .all()
            if row[0] and str(row[0]).strip()
        }

    # 사전 스캔: 실제 상태 승격 후보 주문 ID만 수집해 롤백 이력을 1회 청크 조회
    promotable_ids = []
    linked_orders = []
    for order in candidates:
        tc_linked = is_trackcargo_linked_shipment(order.shipment)
        if tc_linked:
            linked_orders.append(order)
        sn_key = str(order.serial_number).strip().upper() if order.serial_number else ""
        has_receipt = bool(sn_key and sn_key in cargo_sns)
        target_status, _ = derive_auto_order_status(
            existing_status=order.current_status,
            packing_date=order.packing_date,
            etd=order.etd,
            eta=order.eta,
            shipment=order.shipment,
            has_warehouse_receipt=has_receipt,
            now_utc=ref_now,
            preserve_existing=True,
        )
        will_tc_promote = tc_linked and _would_trackcargo_order_promote(order, ref_now)
        if (target_status != order.current_status or will_tc_promote) and order.id is not None:
            promotable_ids.append(order.id)

    rollbacks_by_order = (
        get_latest_manual_rollbacks(db, promotable_ids) if promotable_ids else {}
    )
    actor_user_id = _resolve_system_actor_id(db) if promotable_ids else None

    synced_count = 0
    promoted_in_production = 0
    promoted_shipping = 0
    promoted_arrived = 0
    promoted_in_stock = 0

    # 1) TrackCargo 연동 선적 일정 공유(ETA/Actual) 먼저 반영
    for order in linked_orders:
        rb_info = rollbacks_by_order.get(order.id)
        rb_blocks_arrived = bool(
            rb_info
            and rb_info[1] == order.current_status
            and STATUS_RANK.get(models.OrderStatus.ARRIVED, 0) >= STATUS_RANK.get(rb_info[0], 0)
        )
        tc_res = sync_order_with_trackcargo_shipment(
            order,
            order.shipment,
            db=db,
            now_utc=ref_now,
            actor_user_id=actor_user_id,
            manually_rolled_back=rb_blocks_arrived,
            sync_etd=False,
            sync_vessel=False,
        )
        if tc_res["changed"]:
            synced_count += 1
        if tc_res["status_promoted"]:
            promoted_arrived += 1

    # 2) 전 활성 주문에 대해 5단계 규칙 일괄 적용
    for order in candidates:
        if order.current_status in POST_ARRIVAL_STATUSES:
            continue
        sn_key = str(order.serial_number).strip().upper() if order.serial_number else ""
        has_receipt = bool(sn_key and sn_key in cargo_sns)

        rb_info = rollbacks_by_order.get(order.id)
        rolled_back_from = (
            rb_info[0]
            if (rb_info and rb_info[1] == order.current_status)
            else None
        )

        res = apply_auto_order_status(
            order,
            db=db,
            shipment=order.shipment,
            has_warehouse_receipt=has_receipt,
            now_utc=ref_now,
            actor_user_id=actor_user_id,
            respect_manual_rollback=True,
            rolled_back_from_status=rolled_back_from,
            rollback_prefetched=True,
        )
        if res["changed"]:
            synced_count += 1
            to_st = res["to_status"]
            if to_st == models.OrderStatus.IN_PRODUCTION:
                promoted_in_production += 1
            elif to_st == models.OrderStatus.SHIPPING:
                promoted_shipping += 1
            elif to_st == models.OrderStatus.ARRIVED:
                promoted_arrived += 1
            elif to_st == models.OrderStatus.IN_STOCK:
                promoted_in_stock += 1

    promoted_total = (
        promoted_in_production
        + promoted_shipping
        + promoted_arrived
        + promoted_in_stock
    )
    if synced_count > 0 or promoted_total > 0:
        db.commit()
        logger.info(
            "[Auto-Timeline] Checked=%d, Synced=%d, Promoted=%d (IN_PRODUCTION=%d, SHIPPING=%d, ARRIVED=%d, IN_STOCK=%d)",
            len(candidates),
            synced_count,
            promoted_total,
            promoted_in_production,
            promoted_shipping,
            promoted_arrived,
            promoted_in_stock,
        )

    return {
        "checked": len(candidates),
        "synced": synced_count,
        "promoted": promoted_total,
        "promoted_in_production": promoted_in_production,
        "promoted_shipping": promoted_shipping,
        "promoted_arrived": promoted_arrived,
        "promoted_in_stock": promoted_in_stock,
    }


def normalize_legacy_unscheduled_shipping_orders(
    db: Session,
    now_utc: Optional[datetime] = None,
) -> Dict[str, int]:
    """
    기동 시(1회 안전 점검):
    과거 구 동기화 로직 등으로 인해 ETD/ETA 일정이 전혀 없는데도 'SHIPPING(배송)'으로
    저장되어 있고, 관리자가 수동으로 'SHIPPING'으로 승격한 이력(OrderStatusHistory: FORWARD -> SHIPPING)이
    없는 활성 미완료 주문을 본래 규칙(포장예정 있음 -> IN_PRODUCTION, 없음 -> CONFIRMED)으로 정상화합니다.

    - 관리자가 수동 클릭([다음 >>])으로 SHIPPING에 올린 건은 이력이 존재하므로 절대 건드리지 않습니다.
    - 입고증(CargoDetail)이 이미 등록된 건은 제외합니다.
    """
    candidates = (
        db.query(models.Order)
        .options(joinedload(models.Order.shipment))
        .filter(
            models.Order.current_status == models.OrderStatus.SHIPPING,
            models.Order.is_timeline_completed.isnot(True),
        )
        .all()
    )
    if not candidates:
        return {"checked": 0, "normalized": 0, "to_confirmed": 0, "to_in_production": 0}

    unscheduled = []
    for order in candidates:
        has_etd_or_eta, _, _, eff_ata = resolve_effective_schedule(order.etd, order.eta, order.shipment)
        if has_etd_or_eta or eff_ata is not None:
            continue
        if (
            is_trackcargo_linked_shipment(order.shipment)
            and is_trackcargo_arrived_status(getattr(order.shipment, "trackcargo_status", None))
        ):
            continue
        unscheduled.append(order)

    if not unscheduled:
        return {"checked": len(candidates), "normalized": 0, "to_confirmed": 0, "to_in_production": 0}

    unscheduled_ids = [o.id for o in unscheduled if o.id is not None]
    # 관리자가 수동으로 SHIPPING으로 전이한 건(FORWARD [다음 >>] 및 BACKWARD ARRIVED->SHIPPING 롤백 모두) 보호
    protected_shipping_ids: Set[int] = set()
    chunk_size = 400
    for idx in range(0, len(unscheduled_ids), chunk_size):
        chunk = unscheduled_ids[idx : idx + chunk_size]
        rows = (
            db.query(models.OrderStatusHistory.order_id, models.OrderStatusHistory.reason)
            .filter(
                models.OrderStatusHistory.order_id.in_(chunk),
                models.OrderStatusHistory.to_status == models.OrderStatus.SHIPPING,
            )
            .all()
        )
        for oid, reason in rows:
            if oid is not None and not (reason or "").strip().startswith(SYSTEM_NORMALIZATION_REASON_PREFIX):
                protected_shipping_ids.add(oid)

    has_any_sn = any(o.serial_number and str(o.serial_number).strip() for o in unscheduled)
    cargo_sns: Set[str] = set()
    if has_any_sn:
        cargo_sns = {
            str(row[0]).strip().upper()
            for row in db.query(models.CargoDetail.serial_number)
            .filter(warehouse_receipt_cargo_filter())
            .distinct()
            .all()
            if row[0] and str(row[0]).strip()
        }

    ref_now = _to_naive_utc(now_utc) or datetime.utcnow()
    actor_user_id = _resolve_system_actor_id(db)
    to_confirmed = 0
    to_in_production = 0

    for order in unscheduled:
        if order.id in protected_shipping_ids:
            continue
        sn_key = str(order.serial_number).strip().upper() if order.serial_number else ""
        if sn_key and sn_key in cargo_sns:
            continue

        target_status = (
            models.OrderStatus.IN_PRODUCTION
            if should_be_in_production_by_packing(order.packing_date)
            else models.OrderStatus.CONFIRMED
        )
        prev_status = order.current_status
        order.current_status = target_status
        order.current_status_changed_at = ref_now

        if target_status == models.OrderStatus.IN_PRODUCTION:
            to_in_production += 1
        else:
            to_confirmed += 1

        if actor_user_id is not None and order.id is not None:
            db.add(
                models.OrderStatusHistory(
                    order_id=order.id,
                    from_status=prev_status,
                    to_status=target_status,
                    direction=models.OrderDirection.BACKWARD,
                    changed_by_id=actor_user_id,
                    changed_at=ref_now,
                    reason=(
                        f"{SYSTEM_NORMALIZATION_REASON_PREFIX} ETD/ETA 미입력 레거시 배송 상태 보정 "
                        f"({prev_status.value} -> {target_status.value})"
                    ),
                    snapshot={
                        "packing_date": order.packing_date,
                        "etd": None,
                        "eta": None,
                        "system_normalization": True,
                    },
                )
            )

    total_normalized = to_confirmed + to_in_production
    if total_normalized > 0:
        db.commit()
        logger.info(
            "[Startup] Normalized %d legacy unscheduled SHIPPING orders (to_CONFIRMED=%d, to_IN_PRODUCTION=%d).",
            total_normalized,
            to_confirmed,
            to_in_production,
        )

    return {
        "checked": len(candidates),
        "normalized": total_normalized,
        "to_confirmed": to_confirmed,
        "to_in_production": to_in_production,
    }
