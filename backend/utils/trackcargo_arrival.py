"""
선적(Shipment) 기반 일정(ETA/Actual) 공유 및
ETA 경과 시 진행상황 자동 업데이트(SHIPPING -> ARRIVED) 단일 기준 모듈.

규칙:
1. TrackCargo와 실제 연동되어 화물 추적이 진행 중인 선적(Shipment)에 연결된 P/O는
   선적의 ETA / Actual(ATA 또는 ETA) 정보를 Order.eta / Order.actual_date에 공유합니다.
2. TrackCargo 연동 여부와 무관하게(과거 배송 완료 건 등 미연동 P/O 포함),
   진행상황이 '배송(SHIPPING)' 단계이면서 ETA(도착예정일)가 현재 날짜(유럽 법인 기준
   Europe/Berlin 일자)를 지난 경우(eta_date < today) '항구도착(ARRIVED)'으로 자동 전환합니다.
   - TrackCargo 미연동 주문은 UI의 'Actual: -' 표기를 유지하기 위해 actual_date를 임의로 채우지 않습니다.
   - TrackCargo 미연동 주문은 '배송(SHIPPING)' 단계에 있고 Order.eta가 존재하는 건만 전환합니다.
3. 이미 입고(IN_STOCK)·출고(DISPATCHED)·판매완료(SOLD) 단계에 도달한 주문이나
   타임라인이 완료 처리(is_timeline_completed=True)된 주문은 절대 역행하거나 변경하지 않습니다.
4. 관리자가 수동으로 '항구도착(ARRIVED)'에서 '배송(SHIPPING)'으로 롤백(BACKWARD)한 직후의
   주문은 관리자 의도를 존중하여 자동 재전환하지 않습니다.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
import logging
from typing import Dict, Iterable, Optional, Set, Tuple

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session, joinedload

import models
from utils.mbl_utils import COMPLETED_TRACKCARGO_STATUSES, is_valid_mbl_no
from utils.system_timestamp import _get_eu_tz

logger = logging.getLogger(__name__)

SYSTEM_NORMALIZATION_REASON_PREFIX = "[시스템 정상화]"

POST_ARRIVAL_STATUSES = (
    models.OrderStatus.IN_STOCK,
    models.OrderStatus.DISPATCHED,
    models.OrderStatus.SOLD,
)

PRE_ARRIVAL_STATUSES = (
    models.OrderStatus.CONFIRMED,
    models.OrderStatus.IN_PRODUCTION,
    models.OrderStatus.SHIPPING,
)

_ARRIVED_STATUS_TOKENS = (
    "arrived",
    "discharged",
    "picked up",
    "delivered",
    "completed",
    "gate out",
    "gate-out",
    "도착",
)


def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _to_eu_date(dt: Optional[datetime]) -> Optional[date]:
    if dt is None:
        return None
    utc_dt = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
    return utc_dt.astimezone(_get_eu_tz()).date()


def is_trackcargo_linked_shipment(shipment: Optional[models.Shipment]) -> bool:
    """
    해당 Shipment가 유효한 B/L을 가지고 TrackCargo와 실제 연동(등록/동기화/경로수집/상태수신)된
    선적인지 판별합니다. 단순 엑셀 업로드로 B/L만 생성되었거나 무효 B/L('0' 등)인 선적은 False를 반환합니다.
    """
    if shipment is None:
        return False
    if not is_valid_mbl_no(getattr(shipment, "mbl_no", None)):
        return False
    tc_id = (shipment.trackcargo_order_id or "").strip()
    if tc_id and not tc_id.startswith("ord_mock_"):
        return True
    if shipment.trackcargo_last_sync is not None or shipment.route_updated_at is not None:
        return True
    if (shipment.trackcargo_status or "").strip():
        return True
    return False


def is_trackcargo_arrived_status(status_val: Optional[str]) -> bool:
    status_l = (status_val or "").strip().lower()
    if not status_l:
        return False
    return status_l in COMPLETED_TRACKCARGO_STATUSES or any(
        tok in status_l for tok in _ARRIVED_STATUS_TOKENS
    )


def has_eta_passed_today(
    eta: Optional[datetime],
    now_utc: Optional[datetime] = None,
) -> bool:
    """
    ETA 날짜가 현재 날짜(Europe/Berlin 기준)보다 이전인지 확인합니다.
    예: 현재 2026-12-17, ETA 2026-12-13 -> True (2026-12-13 < 2026-12-17)
        현재 2026-12-17, ETA 2026-12-17 -> False (당일)
    """
    eta_date = _to_eu_date(eta)
    if eta_date is None:
        return False
    today_date = _to_eu_date(now_utc or datetime.utcnow())
    if today_date is None:
        return False
    return eta_date < today_date


def _get_manually_rolled_back_order_ids(
    db: Session,
    order_ids: Iterable[int],
) -> Set[int]:
    """
    주어진 order_ids 중 가장 최근 상태 변경 이력이 관리자의 수동 롤백
    (BACKWARD: ARRIVED -> SHIPPING)인 주문 ID 집합을 단일 쿼리로 조회합니다.
    """
    id_list = list(dict.fromkeys(oid for oid in order_ids if oid is not None))
    if not id_list:
        return set()

    rolled_back: Set[int] = set()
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
            if (
                direction == models.OrderDirection.BACKWARD
                and from_status == models.OrderStatus.ARRIVED
                and to_status == models.OrderStatus.SHIPPING
            ):
                rolled_back.add(oid)
    return rolled_back


def _resolve_system_actor_id(db: Session) -> Optional[int]:
    admin = (
        db.query(models.CustomUser.id)
        .filter(models.CustomUser.role == models.UserRole.SCM_ADMIN)
        .order_by(models.CustomUser.id.asc())
        .first()
    )
    if admin:
        return admin[0]
    first_user = db.query(models.CustomUser.id).order_by(models.CustomUser.id.asc()).first()
    return first_user[0] if first_user else None


def sync_order_with_trackcargo_shipment(
    order: models.Order,
    shipment: Optional[models.Shipment],
    *,
    db: Optional[Session] = None,
    is_arrived_flag: bool = False,
    now_utc: Optional[datetime] = None,
    actor_user_id: Optional[int] = None,
    manually_rolled_back: bool = False,
    sync_etd: bool = True,
    sync_vessel: bool = True,
) -> Dict[str, bool]:
    """
    TrackCargo 연동 선적(Shipment) 정보를 주문(Order)에 공유하고,
    도착 조건(ETA 경과 / ATA 경과 / TrackCargo 도착 상태) 충족 시
    '배송(SHIPPING)' 상태를 '항구도착(ARRIVED)'으로 자동 전환합니다.
    """
    if shipment is None or order.current_status in POST_ARRIVAL_STATUSES:
        return {"changed": False, "status_promoted": False}

    if not is_trackcargo_linked_shipment(shipment) and not is_arrived_flag:
        return {"changed": False, "status_promoted": False}

    ref_now = _to_naive_utc(now_utc) or datetime.utcnow()
    changed = False
    status_promoted = False

    ship_etd = _to_naive_utc(shipment.etd)
    ship_eta = _to_naive_utc(shipment.eta)
    ship_ata = _to_naive_utc(getattr(shipment, "ata", None))
    target_actual = ship_ata or ship_eta

    # 1) PORT 상세란에 표시되는 ETD / ETA / Actual 정보 공유
    if sync_etd and ship_etd is not None and _to_naive_utc(order.etd) != ship_etd:
        order.etd = ship_etd
        changed = True
    if ship_eta is not None and _to_naive_utc(order.eta) != ship_eta:
        order.eta = ship_eta
        changed = True
    if target_actual is not None and _to_naive_utc(order.actual_date) != target_actual:
        order.actual_date = target_actual
        changed = True

    ship_vessel = (shipment.vessel or shipment.vessel_name or "").strip()
    if sync_vessel and ship_vessel and order.vessel != ship_vessel:
        order.vessel = ship_vessel
        changed = True

    # 2) ETA 경과 또는 TrackCargo 도착 판정 시 SHIPPING -> ARRIVED 자동 전환
    effective_eta = ship_eta or _to_naive_utc(order.eta) or _to_naive_utc(order.actual_date)
    eta_passed = has_eta_passed_today(effective_eta, now_utc=ref_now)
    ata_passed = has_eta_passed_today(ship_ata, now_utc=ref_now) if ship_ata else False
    tc_arrived = bool(is_arrived_flag) or is_trackcargo_arrived_status(shipment.trackcargo_status)

    should_promote = False
    promote_reason = None

    if not manually_rolled_back:
        if order.current_status == models.OrderStatus.SHIPPING and (eta_passed or ata_passed or tc_arrived):
            should_promote = True
            if eta_passed and effective_eta:
                promote_reason = (
                    f"TrackCargo 연동 ETA 경과 자동 항구도착 전환 "
                    f"(ETA: {_to_eu_date(effective_eta)}, MBL: {shipment.mbl_no})"
                )
            elif ata_passed and ship_ata:
                promote_reason = (
                    f"TrackCargo 실제 도착일(ATA) 경과 자동 항구도착 전환 "
                    f"(ATA: {_to_eu_date(ship_ata)}, MBL: {shipment.mbl_no})"
                )
            else:
                promote_reason = (
                    f"TrackCargo 도착 상태({shipment.trackcargo_status or 'Arrived'}) 자동 항구도착 전환 "
                    f"(MBL: {shipment.mbl_no})"
                )
        elif order.current_status in (models.OrderStatus.CONFIRMED, models.OrderStatus.IN_PRODUCTION) and tc_arrived:
            should_promote = True
            promote_reason = (
                f"TrackCargo 도착 상태({shipment.trackcargo_status or 'Arrived'}) 자동 항구도착 전환 "
                f"(MBL: {shipment.mbl_no})"
            )

    if should_promote:
        prev_status = order.current_status
        order.current_status = models.OrderStatus.ARRIVED
        order.current_status_changed_at = ref_now
        if order.actual_date is None and effective_eta is not None:
            order.actual_date = effective_eta
        changed = True
        status_promoted = True

        if db is not None and actor_user_id is not None and order.id is not None:
            db.add(
                models.OrderStatusHistory(
                    order_id=order.id,
                    from_status=prev_status,
                    to_status=models.OrderStatus.ARRIVED,
                    direction=models.OrderDirection.FORWARD,
                    changed_by_id=actor_user_id,
                    changed_at=ref_now,
                    reason=promote_reason,
                    snapshot={
                        "etd": order.etd.isoformat() if order.etd else None,
                        "eta": order.eta.isoformat() if order.eta else None,
                        "actual_date": order.actual_date.isoformat() if order.actual_date else None,
                        "mbl_no": shipment.mbl_no,
                        "trackcargo_status": shipment.trackcargo_status,
                    },
                )
            )

    return {"changed": changed, "status_promoted": status_promoted}


def _would_trackcargo_order_promote(order: models.Order, ref_now: datetime) -> bool:
    shipment = order.shipment
    if shipment is None or order.current_status in POST_ARRIVAL_STATUSES:
        return False
    ship_eta = _to_naive_utc(shipment.eta)
    ship_ata = _to_naive_utc(getattr(shipment, "ata", None))
    effective_eta = ship_eta or _to_naive_utc(order.eta) or _to_naive_utc(order.actual_date)
    eta_passed = has_eta_passed_today(effective_eta, now_utc=ref_now)
    ata_passed = has_eta_passed_today(ship_ata, now_utc=ref_now) if ship_ata else False
    tc_arrived = is_trackcargo_arrived_status(shipment.trackcargo_status)
    if order.current_status == models.OrderStatus.SHIPPING:
        return eta_passed or ata_passed or tc_arrived
    if order.current_status in (models.OrderStatus.CONFIRMED, models.OrderStatus.IN_PRODUCTION):
        return tc_arrived
    return False


def sync_non_trackcargo_order_arrival(
    order: models.Order,
    *,
    db: Optional[Session] = None,
    now_utc: Optional[datetime] = None,
    actor_user_id: Optional[int] = None,
    manually_rolled_back: bool = False,
) -> Dict[str, bool]:
    """
    TrackCargo 미연동 주문(과거 배송 완료 건 등) 중 '배송(SHIPPING)' 상태이면서
    Order.eta가 현재 날짜(Europe/Berlin 기준)를 지난 경우 '항구도착(ARRIVED)'으로 자동 전환합니다.
    미연동 주문은 실제 도착일(actual_date)을 임의로 덮어쓰지 않아 UI의 'Actual: -' 표기를 유지합니다.
    """
    if (
        order.current_status != models.OrderStatus.SHIPPING
        or order.is_timeline_completed is True
        or manually_rolled_back
    ):
        return {"changed": False, "status_promoted": False}

    effective_eta = _to_naive_utc(order.eta)
    if not has_eta_passed_today(effective_eta, now_utc=now_utc):
        return {"changed": False, "status_promoted": False}

    ref_now = _to_naive_utc(now_utc) or datetime.utcnow()
    order.current_status = models.OrderStatus.ARRIVED
    order.current_status_changed_at = ref_now

    if db is not None and actor_user_id is not None and order.id is not None:
        db.add(
            models.OrderStatusHistory(
                order_id=order.id,
                from_status=models.OrderStatus.SHIPPING,
                to_status=models.OrderStatus.ARRIVED,
                direction=models.OrderDirection.FORWARD,
                changed_by_id=actor_user_id,
                changed_at=ref_now,
                reason=f"ETA 경과 자동 항구도착 전환 (ETA: {_to_eu_date(effective_eta)})",
                snapshot={
                    "etd": order.etd.isoformat() if order.etd else None,
                    "eta": order.eta.isoformat() if order.eta else None,
                    "actual_date": order.actual_date.isoformat() if order.actual_date else None,
                    "trackcargo_linked": False,
                },
            )
        )

    return {"changed": True, "status_promoted": True}


def auto_sync_trackcargo_arrivals(
    db: Session,
    now_utc: Optional[datetime] = None,
) -> Dict[str, int]:
    """
    활성 타임라인의 주문들을 일괄 점검하여:
    1) TrackCargo 연동 주문: 선적(Shipment)의 ETA / Actual 일정을 Order에 공유 동기화하고,
       ETA/ATA 경과 또는 TrackCargo 도착 판정 시 '항구도착(ARRIVED)'으로 자동 전환합니다.
    2) TrackCargo 미연동 주문: '배송(SHIPPING)' 상태이면서 Order.eta가 현재 날짜를 지난 경우
       '항구도착(ARRIVED)'으로 자동 전환합니다(Actual 값은 덮어쓰지 않음).
    """
    candidates = (
        db.query(models.Order)
        .options(joinedload(models.Order.shipment))
        .filter(
            models.Order.current_status.notin_(POST_ARRIVAL_STATUSES),
            models.Order.is_timeline_completed.isnot(True),
            or_(
                models.Order.shipment_id.isnot(None),
                and_(
                    models.Order.current_status == models.OrderStatus.SHIPPING,
                    models.Order.eta.isnot(None),
                ),
            ),
        )
        .all()
    )
    if not candidates:
        return {
            "checked": 0,
            "synced": 0,
            "promoted": 0,
            "promoted_trackcargo": 0,
            "promoted_non_trackcargo": 0,
        }

    ref_now = _to_naive_utc(now_utc) or datetime.utcnow()

    linked_orders = []
    unlinked_promotable_orders = []
    for order in candidates:
        if is_trackcargo_linked_shipment(order.shipment):
            linked_orders.append(order)
        elif (
            order.current_status == models.OrderStatus.SHIPPING
            and has_eta_passed_today(order.eta, now_utc=ref_now)
        ):
            unlinked_promotable_orders.append(order)

    if not linked_orders and not unlinked_promotable_orders:
        return {
            "checked": len(candidates),
            "synced": 0,
            "promoted": 0,
            "promoted_trackcargo": 0,
            "promoted_non_trackcargo": 0,
        }

    promotable_shipping_ids = [
        o.id
        for o in linked_orders
        if o.id is not None
        and o.current_status == models.OrderStatus.SHIPPING
        and _would_trackcargo_order_promote(o, ref_now)
    ] + [
        o.id
        for o in unlinked_promotable_orders
        if o.id is not None
    ]

    rolled_back_ids = (
        _get_manually_rolled_back_order_ids(db, promotable_shipping_ids)
        if promotable_shipping_ids
        else set()
    )
    needs_actor = bool(
        promotable_shipping_ids
        or any(
            o.current_status in (models.OrderStatus.CONFIRMED, models.OrderStatus.IN_PRODUCTION)
            and _would_trackcargo_order_promote(o, ref_now)
            for o in linked_orders
        )
    )
    actor_user_id = _resolve_system_actor_id(db) if needs_actor else None

    synced_count = 0
    promoted_trackcargo = 0
    promoted_non_trackcargo = 0

    for order in linked_orders:
        res = sync_order_with_trackcargo_shipment(
            order,
            order.shipment,
            db=db,
            now_utc=ref_now,
            actor_user_id=actor_user_id,
            manually_rolled_back=(order.id in rolled_back_ids),
            sync_etd=False,
            sync_vessel=False,
        )
        if res["changed"]:
            synced_count += 1
        if res["status_promoted"]:
            promoted_trackcargo += 1

    for order in unlinked_promotable_orders:
        res = sync_non_trackcargo_order_arrival(
            order,
            db=db,
            now_utc=ref_now,
            actor_user_id=actor_user_id,
            manually_rolled_back=(order.id in rolled_back_ids),
        )
        if res["changed"]:
            synced_count += 1
        if res["status_promoted"]:
            promoted_non_trackcargo += 1

    promoted_count = promoted_trackcargo + promoted_non_trackcargo
    if synced_count > 0 or promoted_count > 0:
        db.commit()
        logger.info(
            "[Auto-Arrival] Checked=%d, Synced=%d, Promoted SHIPPING->ARRIVED=%d (trackcargo=%d, non_trackcargo=%d)",
            len(candidates),
            synced_count,
            promoted_count,
            promoted_trackcargo,
            promoted_non_trackcargo,
        )

    return {
        "checked": len(candidates),
        "synced": synced_count,
        "promoted": promoted_count,
        "promoted_trackcargo": promoted_trackcargo,
        "promoted_non_trackcargo": promoted_non_trackcargo,
    }
