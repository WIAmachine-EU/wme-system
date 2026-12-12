"""
WIA 가용재고(WME 법인 재고) vs 딜러주문(DEALER_ORDER) 판별 및 상태 전환 공용 유틸리티.

도메인 원칙:
1. A번호 발주(reference_no LIKE 'A%')는 항상 딜러 주문(DEALER_ORDER, is_corporate_stock=False)이다.
2. F번호 발주(유럽법인 재고 발주)라도 아래 중 하나에 해당하면 딜러에게 판매/주문 완료된 건으로
   간주하여 stock_type='DEALER_ORDER', is_corporate_stock=False로 확정하고 [WIA 재고리스트]에서 제외한다.
   - 상태(stock_type)가 명시적으로 'DEALER_ORDER'인 경우
   - 이미 출고/판매 완료(SOLD/DISPATCHED 또는 pickup_date 존재)인 경우
   - 기존에 이미 법인 재고가 아닌 상태(is_corporate_stock=False)로 이관되었고 유효 법인재고 유형이 아닌 경우
   - 딜러 주문(비-WME 딜러 또는 딜러 주문 보충 엑셀)이면서 'ORDER DATE'(dealer_order_date)와
     'ORDER NO'(dealer_order_no)가 모두 유효하게 입력되어 100% 주문이 확정된 경우
3. 순수 WME 법인 재고(AVAILABLE / RESERVED / RENTAL / SHOWROOM / PROMOTION) 중
   위 딜러주문 확정 조건에 해당하지 않는 F번호 주문만 [WIA 재고리스트]에 노출한다.
"""

from __future__ import annotations

import datetime
import re
from typing import Any, Optional, Set, Tuple

from sqlalchemy.orm import Session

import models
from utils.warehouse_utils import EXPLICIT_EMPTY_WAREHOUSE, resolve_order_warehouse

# 유럽법인(WME) 자체 재고 소유 표기 별칭
CORPORATE_DEALER_ALIASES: Set[str] = {
    "WME",
    "HWME",
    "HYUNDAI WIA EUROPE",
    "WIA EUROPE",
    "WIA MACHINE TOOLS EUROPE",
}

# 유럽법인 자체 관리 보존 대상 stock_type (판매가능 제외 특수 법인재고 상태)
PRESERVED_CORPORATE_STOCK_TYPES: Set[str] = {
    "RENTAL",
    "SHOWROOM",
    "RESERVED",
    "PROMOTION",
}

# [WIA 재고리스트]에 노출 가능한 유효 법인재고 상태 집합 (DEALER_ORDER 제외)
CORPORATE_STOCK_TYPES: Set[str] = {"AVAILABLE"} | PRESERVED_CORPORATE_STOCK_TYPES

# 빈 값 / 미입력으로 간주하는 토큰
EMPTY_ORDER_TOKENS: Set[str] = {
    "",
    "-",
    "--",
    "//",
    "/",
    "nan",
    "none",
    "nat",
    "null",
    "n/a",
    "tbd",
    "nil",
    "0",
    "0.0",
    "x",
}


def _clean_text(val: Any) -> str:
    if val is None:
        return ""
    cleaned = re.sub(r"[\x00-\x1f\x7f\u00a0\ufffd]+", "", str(val))
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_stock_type(val: Any) -> str:
    return _clean_text(val).upper()


def is_corporate_dealer_name(dealer_name: Optional[str]) -> bool:
    """딜러명이 비어 있거나 WME/HWME 등 유럽법인 자체 표기인지 판별."""
    cleaned = _clean_text(dealer_name).upper()
    if not cleaned or cleaned.lower() in EMPTY_ORDER_TOKENS:
        return True
    return cleaned in CORPORATE_DEALER_ALIASES


def is_explicit_corporate_dealer_name(dealer_name: Optional[str]) -> bool:
    """딜러명이 명시적으로 WME/HWME 등 유럽법인 표기로 입력되었는지 판별."""
    cleaned = _clean_text(dealer_name).upper()
    if not cleaned or cleaned.lower() in EMPTY_ORDER_TOKENS:
        return False
    return cleaned in CORPORATE_DEALER_ALIASES


def is_non_wme_dealer_name(dealer_name: Optional[str]) -> bool:
    """유효한 현지 딜러사명(WME/HWME 법인 제외)인지 판별."""
    cleaned = _clean_text(dealer_name)
    if not cleaned or cleaned.lower() in EMPTY_ORDER_TOKENS:
        return False
    return cleaned.upper() not in CORPORATE_DEALER_ALIASES


def has_valid_order_date(val: Any) -> bool:
    """ORDER DATE(dealer_order_date)가 유효한 날짜 값으로 존재하는지 판별."""
    if val is None:
        return False
    if isinstance(val, (datetime.datetime, datetime.date)):
        return True
    cleaned = _clean_text(val)
    if not cleaned or cleaned.lower() in EMPTY_ORDER_TOKENS:
        return False
    if "?" in cleaned:
        return False
    return True


def has_valid_order_no(val: Any) -> bool:
    """ORDER NO(dealer_order_no)가 유효한 주문번호 값으로 존재하는지 판별."""
    if val is None:
        return False
    cleaned = _clean_text(val)
    if not cleaned or cleaned.lower() in EMPTY_ORDER_TOKENS:
        return False
    if cleaned.replace("?", "").strip() == "":
        return False
    return True


def has_valid_serial_number(val: Any) -> bool:
    """S/N(serial_number)가 유효한 값으로 존재하는지 판별."""
    if val is None:
        return False
    cleaned = _clean_text(val)
    if not cleaned or cleaned.lower() in EMPTY_ORDER_TOKENS:
        return False
    if cleaned.replace("?", "").strip() == "":
        return False
    return True


def has_valid_invoice_month(val: Any) -> bool:
    """INVOICE(sales_month) 값이 유효하게 저장되어 있는지 판별."""
    if val is None:
        return False
    cleaned = _clean_text(val)
    if not cleaned or cleaned.lower() in EMPTY_ORDER_TOKENS:
        return False
    if cleaned.replace("?", "").strip() == "":
        return False
    return True


def clean_invoice_month(val: Any) -> Optional[str]:
    """INVOICE(sales_month) 입력값의 공백/빈 토큰을 None으로 정규화."""
    if not has_valid_invoice_month(val):
        return None
    return _clean_text(val)


def should_transition_to_sold_by_invoice(
    *,
    reference_no: Any,
    serial_number: Any,
    sales_month: Any,
) -> bool:
    """
    [판매목록]/[P/O 일괄 보충] 기준:
    P/O(reference_no)와 S/N(serial_number)이 모두 존재하는 판매 건에
    INVOICE(sales_month) 값이 저장되어 있으면 DB OrderStatus를 SOLD('Complete')로 전환해야 합니다.
    """
    ref_clean = _clean_text(reference_no)
    if not ref_clean or ref_clean.lower() in EMPTY_ORDER_TOKENS:
        return False
    return has_valid_serial_number(serial_number) and has_valid_invoice_month(sales_month)


def apply_invoice_sold_transition(
    order: models.Order,
    db: Session,
    *,
    changed_at: Optional[datetime.datetime] = None,
    changed_by_id: Optional[int] = None,
    reason: Optional[str] = None,
    fallback_pod: Optional[str] = None,
) -> bool:
    """
    P/O + S/N + INVOICE(sales_month) 조건을 충족하는 주문을 SOLD('Complete')로 전환합니다.
    - 이미 SOLD 상태인 경우 중복 갱신하지 않고 False 반환.
    - 픽업일(pickup_date)이 없는 선매출 건이 [WIA 창고] 목록에 계속 유지될 때 위치가 비어 있으면
      도착항 기준으로 공식 창고명을 보정합니다.
    - changed_by_id가 제공되면 OrderStatusHistory 이력을 자동 기록합니다.
    """
    if order is None:
        return False
    if not should_transition_to_sold_by_invoice(
        reference_no=order.reference_no,
        serial_number=order.serial_number,
        sales_month=order.sales_month,
    ):
        return False

    now = changed_at or datetime.datetime.utcnow()
    prev_status = order.current_status
    status_changed = prev_status != models.OrderStatus.SOLD

    order.is_timeline_completed = True
    order.is_corporate_stock = False
    order.stock_type = "DEALER_ORDER"
    clear_corporate_stock_links(order, db)

    if order.pickup_date is None and (not order.warehouse or order.warehouse == EXPLICIT_EMPTY_WAREHOUSE):
        eff_pod = fallback_pod
        if eff_pod is None and getattr(order, "shipment", None) is not None:
            eff_pod = order.shipment.pod
        resolved_wh = resolve_order_warehouse(
            order.warehouse,
            order.destination_port,
            fallback_port=eff_pod,
        )
        if resolved_wh:
            order.warehouse = resolved_wh

    if not status_changed:
        return False

    order.current_status = models.OrderStatus.SOLD
    order.current_status_changed_at = now

    if changed_by_id is not None and order.id is not None and prev_status is not None:
        db.add(
            models.OrderStatusHistory(
                order_id=order.id,
                from_status=prev_status,
                to_status=models.OrderStatus.SOLD,
                direction=models.OrderDirection.FORWARD,
                changed_by_id=changed_by_id,
                changed_at=now,
                reason=reason or "INVOICE 저장에 따른 판매 완료(SOLD) 자동 전환",
                snapshot={
                    "sales_month": order.sales_month,
                    "serial_number": order.serial_number,
                    "pickup_date": order.pickup_date.isoformat() if order.pickup_date else None,
                },
            )
        )

    return True


def is_confirmed_dealer_order(
    *,
    reference_no: Optional[str] = None,
    stock_type: Optional[str] = None,
    is_corporate_stock: Optional[bool] = None,
    dealer_name: Optional[str] = None,
    dealer_order_date: Any = None,
    dealer_order_no: Any = None,
    current_status: Any = None,
    pickup_date: Any = None,
    from_dealer_order_sheet: bool = False,
    excel_dealer_name: Optional[str] = None,
) -> bool:
    """
    해당 P/O가 딜러에게 판매/주문 완료되어 '딜러주문(DEALER_ORDER)'으로 확정되고
    [WIA 재고리스트]에서 제외되어야 하는지 판별합니다.
    """
    ref_upper = _clean_text(reference_no).upper()
    st_upper = normalize_stock_type(stock_type)
    status_upper = (
        current_status.value.upper()
        if hasattr(current_status, "value") and current_status.value
        else _clean_text(current_status).upper()
    )

    # 1) A번호 주문은 항상 딜러 주문
    if ref_upper.startswith("A"):
        return True

    # 2) 이미 출고/판매 완료된 건
    if status_upper in ("SOLD", "DISPATCHED") or has_valid_order_date(pickup_date):
        return True

    # 3) 명시적으로 DEALER_ORDER 상태인 건
    if st_upper == "DEALER_ORDER":
        return True

    # 4) 이미 법인 재고가 아닌 상태로 이관되었고 유효 법인재고 유형이 아닌 건
    #    (예: 기존 assign-dealer / confirm-reservation-sale 처리 시 is_corporate_stock=False, stock_type=None)
    if is_corporate_stock is False and st_upper not in CORPORATE_STOCK_TYPES:
        return True

    # 5) 핵심 자동 전환 규칙:
    #    딜러 주문이면서 ORDER DATE와 ORDER NO가 모두 존재하면 100% 주문 완료 -> DEALER_ORDER 확정
    if has_valid_order_date(dealer_order_date) and has_valid_order_no(dealer_order_no):
        is_dealer_context = is_non_wme_dealer_name(dealer_name)
        if not is_dealer_context and from_dealer_order_sheet:
            # 딜러 주문 보충 엑셀에서 ORDER DATE + ORDER NO가 모두 존재하고,
            # 엑셀 딜러란이 명시적으로 WME/HWME가 아닌 경우 100% 딜러주문으로 판정
            if not is_explicit_corporate_dealer_name(excel_dealer_name):
                is_dealer_context = True
        if is_dealer_context:
            return True

    return False


def resolve_stock_classification(
    *,
    reference_no: Optional[str],
    existing_stock_type: Optional[str] = None,
    existing_is_corporate_stock: Optional[bool] = None,
    requested_stock_type: Optional[str] = None,
    dealer_name: Optional[str] = None,
    dealer_order_date: Any = None,
    dealer_order_no: Any = None,
    current_status: Any = None,
    pickup_date: Any = None,
    from_dealer_order_sheet: bool = False,
    excel_dealer_name: Optional[str] = None,
) -> Tuple[bool, str]:
    """
    주문의 최종 (is_corporate_stock, stock_type)을 일관되게 결정합니다.
    """
    ref_upper = _clean_text(reference_no).upper()
    req_st = normalize_stock_type(requested_stock_type)
    ex_st = normalize_stock_type(existing_stock_type)

    # 요청 또는 기존 상태 중 우선 확인할 stock_type
    effective_st = req_st or ex_st

    if is_confirmed_dealer_order(
        reference_no=ref_upper,
        stock_type=effective_st,
        is_corporate_stock=existing_is_corporate_stock,
        dealer_name=dealer_name,
        dealer_order_date=dealer_order_date,
        dealer_order_no=dealer_order_no,
        current_status=current_status,
        pickup_date=pickup_date,
        from_dealer_order_sheet=from_dealer_order_sheet,
        excel_dealer_name=excel_dealer_name,
    ):
        return False, "DEALER_ORDER"

    if ref_upper.startswith("F"):
        if req_st in CORPORATE_STOCK_TYPES:
            return True, req_st
        if ex_st in PRESERVED_CORPORATE_STOCK_TYPES:
            return True, ex_st
        return True, "AVAILABLE"

    # A/F 외 예외 접두어
    if existing_is_corporate_stock is True or is_explicit_corporate_dealer_name(dealer_name):
        if req_st in CORPORATE_STOCK_TYPES:
            return True, req_st
        if ex_st in CORPORATE_STOCK_TYPES:
            return True, ex_st
        return True, "AVAILABLE"

    return False, "DEALER_ORDER"


def is_order_eligible_for_wia_stock_list(
    order: models.Order,
    dealer_name_override: Optional[str] = None,
) -> bool:
    """
    [WIA 재고리스트] 가용재고 목록(관리자/딜러 공통)에 노출 가능한 주문인지 최종 검증합니다.
    """
    if order is None:
        return False

    ref_upper = _clean_text(order.reference_no).upper()
    if not ref_upper.startswith("F"):
        return False

    if not order.is_corporate_stock:
        return False

    st_upper = normalize_stock_type(order.stock_type) or "AVAILABLE"
    if st_upper not in CORPORATE_STOCK_TYPES:
        return False

    dealer_name = dealer_name_override
    if dealer_name is None and getattr(order, "dealer_company", None) is not None:
        dealer_name = order.dealer_company.name

    if is_confirmed_dealer_order(
        reference_no=order.reference_no,
        stock_type=order.stock_type,
        is_corporate_stock=order.is_corporate_stock,
        dealer_name=dealer_name,
        dealer_order_date=order.dealer_order_date,
        dealer_order_no=order.dealer_order_no,
        current_status=order.current_status,
        pickup_date=order.pickup_date,
    ):
        return False

    return True


def clear_corporate_stock_links(order: models.Order, db: Session) -> None:
    """
    딜러주문(DEALER_ORDER) 전환 시 예약 정보 및 프로모션 연계 레코드를 정리하여
    타 딜러 중복 노출/예약을 방지합니다.
    """
    order.reserved_dealer_id = None
    order.reservation_start_date = None
    order.reservation_expiry_date = None
    order.reservation_expiry_alert_sent = False

    if order.id is not None:
        existing_promo = (
            db.query(models.PromotionInventory)
            .filter(models.PromotionInventory.order_id == order.id)
            .first()
        )
        if existing_promo is not None:
            db.delete(existing_promo)
