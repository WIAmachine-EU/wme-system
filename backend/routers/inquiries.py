"""
WMEINS 영업 인콰이어리(Sales Inquiry) 백엔드 API 라우터 (`backend/routers/inquiries.py`)
------------------------------------------------------------------------------------
- NIST AAL2 인증 가드 및 역할별 RBAC / 필드 마스킹(`DealerInquiryOut` vs `InquiryOut`)
- 인콰이어리 CRUD + 상태/등급/금액 감사 타임라인(`InquiryStatusHistory`)
- 원클릭 발주 전환(`POST /api/v1/inquiries/{id}/convert-to-order`):
  * 분기 A (`NEW_A_ORDER`): `qty` 대수만큼 개별 `Order` 1:N 분할 원자적 생성
  * 분기 B (`EXISTING_F_STOCK`): 가용 법인/프로모션 F주문 행 잠금 배정 (`Order.price` 매입가 보존, `sales_price` 기록)
  * 중복 전환 요청 시 `409 Conflict` 즉시 차단
- 매출 예측(`GET /api/v1/inquiries/analytics/forecast`) & 본사 발주 수요(`GET /api/v1/inquiries/analytics/hq-demand`)
- 본사 월간 보고 단일 시트 엑셀 추출(`GET /api/v1/inquiries/export/hq-report`):
  * `INQUIRY` 단일 시트 1개, `A`~`W`(`C열` 공백), `X1:AA2` 환율표, `R열`/`S열`/`SUM` 수식, `HQ_REPORT_COLUMNS` 모듈화
"""

from __future__ import annotations

from datetime import datetime
import io
import re
from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from pydantic import ValidationError
from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from database import get_db
from import_inquiries import (
    DEFAULT_EXCHANGE_RATES_BY_YEAR,
    DEFAULT_GRADE_PROBABILITY,
    format_status_for_hq_excel,
    generate_next_inquiry_no,
    get_fx_rate_for_inquiry,
    infer_machine_type,
    normalize_yymm,
    parse_inquiry_excel_bytes,
    resolve_default_rsm_for_dealer,
    seed_default_exchange_rates,
    upsert_inquiry_rows,
)
import models
import schemas
from utils.pii_sanitizer import sanitize_inquiry_remarks
from utils.stock_utils import (
    clear_corporate_stock_links,
    is_corporate_dealer_name,
    is_order_eligible_for_wia_stock_list,
)
from utils.system_timestamp import record_system_data_update


# ===========================================================================
# 본사 월간 보고 단일 시트 엑셀(`INQUIRY`) 컬럼 모듈화 설정 (`A` ~ `W`, `C열` 공백)
# ===========================================================================
HQ_REPORT_COLUMNS: List[Dict[str, Any]] = [
    {"col_idx": 1, "seq_no": "NO.", "group": "", "key": "row_no", "header": "NO.", "width": 6, "align": "center"},
    {"col_idx": 2, "seq_no": 1, "group": "", "key": "inquiry_no", "header": "INQ NO.", "width": 16, "align": "center"},
    {"col_idx": 3, "seq_no": "", "group": "", "key": "_spacer", "header": "", "width": 3, "align": "center"},
    {"col_idx": 4, "seq_no": 2, "group": "INQUIRY INFORMATION", "key": "inquiry_yymm", "header": "INQ YEAR/\nMONTH\n(YYMM)", "width": 12, "align": "center"},
    {"col_idx": 5, "seq_no": 3, "group": "INQUIRY INFORMATION", "key": "expected_order_yymm", "header": "Expected\nOrder\nMonth", "width": 12, "align": "center"},
    {"col_idx": 6, "seq_no": 4, "group": "INQUIRY INFORMATION", "key": "required_delivery_yymm", "header": "Customer\nRequired\nDelivery Date", "width": 14, "align": "center"},
    {"col_idx": 7, "seq_no": 5, "group": "INQUIRY INFORMATION", "key": "expected_sales_yymm", "header": "Expected\nSales\nMonth", "width": 12, "align": "center"},
    {"col_idx": 8, "seq_no": 6, "group": "INQUIRY INFORMATION", "key": "status_excel", "header": "INQ STATUS\n(DROP DOWN)", "width": 18, "align": "center"},
    {"col_idx": 9, "seq_no": 7, "group": "INQUIRY INFORMATION", "key": "grade_excel", "header": "INQ\nGRADE\n(DROP)", "width": 10, "align": "center"},
    {"col_idx": 10, "seq_no": 8, "group": "LOCATION INFORMATION", "key": "office", "header": "OFFICE", "width": 9, "align": "center"},
    {"col_idx": 11, "seq_no": 9, "group": "LOCATION INFORMATION", "key": "dealer_name", "header": "DEALER\nNAME", "width": 16, "align": "left"},
    {"col_idx": 12, "seq_no": 10, "group": "LOCATION INFORMATION", "key": "customer_name", "header": "CUSTOMER\nNAME", "width": 24, "align": "left"},
    {"col_idx": 13, "seq_no": 11, "group": "MACHINE INFORMATION", "key": "machine_type", "header": "MACHINE TYPE\n(DROP DOWN)", "width": 24, "align": "left"},
    {"col_idx": 14, "seq_no": 12, "group": "MACHINE INFORMATION", "key": "model_name", "header": "MODEL", "width": 16, "align": "left"},
    {"col_idx": 15, "seq_no": 13, "group": "PRICE INFORMATION", "key": "qty", "header": "QTY", "width": 8, "align": "right", "num_format": "#,##0"},
    {"col_idx": 16, "seq_no": 14, "group": "PRICE INFORMATION", "key": "currency", "header": "CURR", "width": 8, "align": "center"},
    {"col_idx": 17, "seq_no": 15, "group": "PRICE INFORMATION", "key": "unit_price", "header": "UNIT PRICE (€)", "width": 15, "align": "right", "num_format": "#,##0"},
    {"col_idx": 18, "seq_no": 16, "group": "PRICE INFORMATION", "key": "_formula_total", "header": "TOTAL PRICE (€)\n(NO INPUT)", "width": 17, "align": "right", "num_format": "#,##0"},
    {"col_idx": 19, "seq_no": 17, "group": "PRICE INFORMATION", "key": "_formula_krw", "header": "KRW Equivalent\n(KR)", "width": 20, "align": "right", "num_format": "#,##0"},
    {"col_idx": 20, "seq_no": 18, "group": "", "key": "remarks_combined", "header": "REMARKS\n(Detailed Specifications)", "width": 34, "align": "left"},
    {"col_idx": 21, "seq_no": 19, "group": "", "key": "hq_order_yes_no", "header": "HQ Order Required?\n(Yes / No)", "width": 16, "align": "center"},
    {"col_idx": 22, "seq_no": 20, "group": "", "key": "rsm_number", "header": "RSM NUMBER", "width": 13, "align": "center"},
    {"col_idx": 23, "seq_no": "", "group": "", "key": "rsm_name", "header": "RSM NAME", "width": 15, "align": "center"},
]


def _get_role_str(user: Optional[models.CustomUser]) -> str:
    if not user or user.role is None:
        return ""
    return (user.role.value if hasattr(user.role, "value") else str(user.role)).strip().upper()


def _escape_excel_text(val: Any) -> str:
    """엑셀 수식 인젝션(=, +, -, @ 시작 문자열) 방어."""
    if val is None:
        return ""
    s = str(val)
    if s and s[0] in ("=", "+", "-", "@"):
        return f"'{s}"
    return s


def _add_months_to_yymm(yymm: Optional[str], months_to_add: int = 2) -> Optional[str]:
    norm = normalize_yymm(yymm)
    if not norm or len(norm) != 4 or not norm.isdigit():
        return None
    yy = int(norm[:2])
    mm = int(norm[2:4])
    total_months = (2000 + yy) * 12 + (mm - 1) + months_to_add
    new_year = total_months // 12
    new_month = (total_months % 12) + 1
    return f"{new_year % 100:02d}{new_month:02d}"


def _yymm_to_order_month(yymm: Optional[str]) -> Optional[str]:
    """'2607' -> '2026.07' (`Order.order_month` 표준 포맷)."""
    norm = normalize_yymm(yymm)
    if not norm or len(norm) != 4 or not norm.isdigit():
        return None
    return f"20{norm[:2]}.{norm[2:4]}"


def _yymm_to_yyyy_mm(yymm: Optional[str]) -> Optional[str]:
    """'2701' -> '2027-01' (`Order.delivery_request_date` 표준 포맷)."""
    norm = normalize_yymm(yymm)
    if not norm or len(norm) != 4 or not norm.isdigit():
        return None
    return f"20{norm[:2]}-{norm[2:4]}"


def _effective_probability(inquiry: models.SalesInquiry) -> int:
    if inquiry.win_probability is not None:
        return max(0, min(100, int(inquiry.win_probability)))
    g_key = inquiry.grade.value if hasattr(inquiry.grade, "value") else str(inquiry.grade or "B")
    return DEFAULT_GRADE_PROBABILITY.get(g_key, 50)


def _serialize_inquiry_admin(inquiry: models.SalesInquiry) -> Dict[str, Any]:
    rsm_name = None
    if inquiry.rsm_user is not None:
        rsm_name = inquiry.rsm_user.username or inquiry.rsm_user.email
    converted_orders = [
        schemas.InquiryConvertedOrderSummary.model_validate(o)
        for o in sorted((inquiry.orders or []), key=lambda x: x.id)
    ]
    dto = schemas.InquiryOut(
        id=inquiry.id,
        inquiry_no=inquiry.inquiry_no,
        inquiry_yymm=inquiry.inquiry_yymm,
        expected_order_yymm=inquiry.expected_order_yymm,
        required_delivery_yymm=inquiry.required_delivery_yymm,
        expected_sales_yymm=inquiry.expected_sales_yymm,
        status=inquiry.status,
        grade=inquiry.grade,
        win_probability=inquiry.win_probability,
        effective_win_probability=_effective_probability(inquiry),
        lost_reason=inquiry.lost_reason,
        office=inquiry.office,
        dealer_company_id=inquiry.dealer_company_id,
        dealer_company=(
            schemas.DealerCompanyOut.model_validate(inquiry.dealer_company)
            if inquiry.dealer_company
            else None
        ),
        customer_name=inquiry.customer_name,
        rsm_user_id=inquiry.rsm_user_id,
        rsm_name=rsm_name,
        rsm_number=inquiry.rsm_number,
        product_model_id=inquiry.product_model_id,
        product_model=(
            schemas.ProductModelOut.model_validate(inquiry.product_model)
            if inquiry.product_model
            else None
        ),
        machine_type=infer_machine_type(inquiry.product_model),
        nc_code=inquiry.nc_code,
        detail_spec=inquiry.detail_spec,
        qty=inquiry.qty,
        currency=inquiry.currency,
        unit_price=inquiry.unit_price,
        total_price=inquiry.total_price,
        fx_rate_to_krw=inquiry.fx_rate_to_krw,
        krw_equivalent=inquiry.krw_equivalent,
        hq_order_required=inquiry.hq_order_required,
        promotion_inventory_id=inquiry.promotion_inventory_id,
        promo_ref_no=inquiry.promo_ref_no,
        project_group_code=inquiry.project_group_code,
        project_potential_qty=inquiry.project_potential_qty,
        remarks=inquiry.remarks,
        created_by_id=inquiry.created_by_id,
        converted_at=inquiry.converted_at,
        created_at=inquiry.created_at,
        updated_at=inquiry.updated_at,
        converted_orders=converted_orders,
    )
    return dto.model_dump()


def _serialize_inquiry_dealer(inquiry: models.SalesInquiry) -> Dict[str, Any]:
    """딜러 전용 직렬화: 내부 관리 필드 7종 물리적 배제."""
    rsm_name = None
    if inquiry.rsm_user is not None:
        rsm_name = inquiry.rsm_user.username or inquiry.rsm_user.email
    converted_orders = [
        schemas.InquiryConvertedOrderSummary.model_validate(o)
        for o in sorted(
            [o for o in (inquiry.orders or []) if o.dealer_company_id == inquiry.dealer_company_id],
            key=lambda x: x.id,
        )
    ]
    dto = schemas.DealerInquiryOut(
        id=inquiry.id,
        inquiry_no=inquiry.inquiry_no,
        inquiry_yymm=inquiry.inquiry_yymm,
        expected_order_yymm=inquiry.expected_order_yymm,
        required_delivery_yymm=inquiry.required_delivery_yymm,
        expected_sales_yymm=inquiry.expected_sales_yymm,
        status=inquiry.status,
        office=inquiry.office,
        dealer_company_id=inquiry.dealer_company_id,
        dealer_company=(
            schemas.DealerCompanyOut.model_validate(inquiry.dealer_company)
            if inquiry.dealer_company
            else None
        ),
        customer_name=inquiry.customer_name,
        rsm_name=rsm_name,
        product_model_id=inquiry.product_model_id,
        product_model=(
            schemas.ProductModelOut.model_validate(inquiry.product_model)
            if inquiry.product_model
            else None
        ),
        machine_type=infer_machine_type(inquiry.product_model),
        nc_code=inquiry.nc_code,
        detail_spec=inquiry.detail_spec,
        qty=inquiry.qty,
        currency=inquiry.currency,
        unit_price=inquiry.unit_price,
        total_price=inquiry.total_price,
        promo_ref_no=inquiry.promo_ref_no,
        project_group_code=inquiry.project_group_code,
        project_potential_qty=inquiry.project_potential_qty,
        remarks=inquiry.remarks,
        converted_at=inquiry.converted_at,
        created_at=inquiry.created_at,
        updated_at=inquiry.updated_at,
        converted_orders=converted_orders,
    )
    return dto.model_dump()


def _generate_next_a_po_numbers(db: Session, yymm: Optional[str], count: int) -> List[str]:
    norm = normalize_yymm(yymm) or datetime.utcnow().strftime("%y%m")
    yy, mm = norm[:2], norm[2:4]
    prefix = f"A{yy}-{mm}-"
    existing = [
        row[0]
        for row in db.query(models.Order.reference_no)
        .filter(models.Order.reference_no.like(f"{prefix}%"))
        .all()
        if row[0]
    ]
    max_seq = 0
    for ref in existing:
        tail = str(ref)[len(prefix):]
        m = re.match(r"^(\d+)", tail)
        if m:
            max_seq = max(max_seq, int(m.group(1)))
    return [f"{prefix}{max_seq + i:02d}" for i in range(1, count + 1)]


def _query_base_inquiries(db: Session):
    return (
        db.query(models.SalesInquiry)
        .options(
            joinedload(models.SalesInquiry.dealer_company),
            joinedload(models.SalesInquiry.product_model).joinedload(models.ProductModel.category),
            joinedload(models.SalesInquiry.rsm_user),
            joinedload(models.SalesInquiry.orders),
        )
    )


def create_inquiries_router(
    auth_dependency: Callable,
    admin_dependency: Callable,
    non_dealer_dependency: Callable,
) -> APIRouter:
    router = APIRouter(tags=["Sales Inquiries"])

    # -----------------------------------------------------------------------
    # 1. 연도별 사업계획 적용환율 조회 / 수정 (`/api/v1/settings/exchange-rates`)
    # -----------------------------------------------------------------------
    @router.get("/api/v1/settings/exchange-rates", response_model=List[schemas.ExchangeRateConfigOut])
    def get_exchange_rates(
        year: Optional[int] = Query(None),
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(non_dealer_dependency),
    ):
        seed_default_exchange_rates(db)
        q = db.query(models.ExchangeRateConfig)
        if year is not None:
            q = q.filter(models.ExchangeRateConfig.year == year)
        rows = q.order_by(models.ExchangeRateConfig.year.desc(), models.ExchangeRateConfig.currency.asc()).all()
        return rows

    @router.put("/api/v1/settings/exchange-rates", response_model=List[schemas.ExchangeRateConfigOut])
    def update_exchange_rates(
        payload: schemas.ExchangeRateBulkUpdate,
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(admin_dependency),
    ):
        if payload.year < 2020 or payload.year > 2100:
            raise HTTPException(status_code=400, detail="유효한 연도(2020~2100)를 입력해 주세요.")
        updated_rows: List[models.ExchangeRateConfig] = []
        for item in payload.rates:
            curr = (item.currency or "").strip().upper()
            if curr not in ("EUR", "USD", "CNY"):
                raise HTTPException(status_code=400, detail=f"지원하지 않는 통화입니다: {curr}")
            if item.krw_rate <= 0:
                raise HTTPException(status_code=400, detail=f"{curr} 환율은 0보다 커야 합니다.")
            row = (
                db.query(models.ExchangeRateConfig)
                .filter(
                    models.ExchangeRateConfig.year == payload.year,
                    func.upper(models.ExchangeRateConfig.currency) == curr,
                )
                .first()
            )
            if row:
                row.krw_rate = float(item.krw_rate)
                row.updated_at = datetime.utcnow()
            else:
                row = models.ExchangeRateConfig(
                    year=payload.year,
                    currency=curr,
                    krw_rate=float(item.krw_rate),
                )
                db.add(row)
            updated_rows.append(row)
        db.commit()
        for r in updated_rows:
            db.refresh(r)
        return (
            db.query(models.ExchangeRateConfig)
            .filter(models.ExchangeRateConfig.year == payload.year)
            .order_by(models.ExchangeRateConfig.currency.asc())
            .all()
        )

    # -----------------------------------------------------------------------
    # 2. 매출 예측(Forecast) & 본사 발주 수요(HQ Demand) 분석 API
    # -----------------------------------------------------------------------
    @router.get("/api/v1/inquiries/analytics/forecast")
    def get_inquiry_forecast_analytics(
        year: int = Query(2026),
        only_mine: bool = Query(False),
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(non_dealer_dependency),
    ):
        seed_default_exchange_rates(db)
        role = _get_role_str(current_user)
        yy_prefix = f"{year % 100:02d}"
        eur_rate = get_fx_rate_for_inquiry(db, "EUR", f"{yy_prefix}01")

        # 1) 사업계획 월별 데이터 (1월 ~ 12월)
        plans = db.query(models.BusinessPlan).filter(models.BusinessPlan.year == year).all()
        plan_by_month_num: Dict[int, models.BusinessPlan] = {}
        for p in plans:
            m_digits = re.sub(r"\D", "", str(p.month or ""))
            if m_digits.isdigit() and 1 <= int(m_digits) <= 12:
                plan_by_month_num[int(m_digits)] = p

        # 2) 인콰이어리 전체 조회 (활성 파이프라인, 전환율, 실주 사유 집계)
        inq_q = _query_base_inquiries(db)
        if role == "RSM" and only_mine:
            inq_q = inq_q.filter(models.SalesInquiry.rsm_user_id == current_user.id)
        all_inquiries = inq_q.all()

        # 연도 목록 자동 수집 (2026, 2027 기본 포함)
        year_set = {2026, 2027, year}
        for p_yr in db.query(models.BusinessPlan.year).distinct().all():
            if p_yr[0]:
                year_set.add(int(p_yr[0]))
        for inq in all_inquiries:
            for ym in (inq.inquiry_yymm, inq.expected_sales_yymm, inq.expected_order_yymm):
                if ym and len(ym) >= 2 and ym[:2].isdigit():
                    year_set.add(2000 + int(ym[:2]))

        def _to_eur(inq: models.SalesInquiry) -> float:
            if (inq.currency or "EUR").upper() == "EUR":
                return float(inq.total_price or 0.0)
            if eur_rate > 0 and inq.krw_equivalent:
                return round(float(inq.krw_equivalent) / eur_rate, 2)
            return float(inq.total_price or 0.0)

        # 월별 버킷 초기화
        monthly_buckets: Dict[int, Dict[str, Any]] = {}
        for m in range(1, 13):
            bp = plan_by_month_num.get(m)
            monthly_buckets[m] = {
                "month_num": m,
                "month": f"{m}월",
                "yymm": f"{yy_prefix}{m:02d}",
                "plan_eur": float(bp.plan_eur or 0.0) if bp else 0.0,
                "plan_qty": int(bp.plan_qty or 0) if bp else 0,
                "act_eur": float(bp.act_eur or 0.0) if bp and bp.act_eur is not None else 0.0,
                "act_qty": int(bp.act_qty or 0) if bp and bp.act_qty is not None else 0,
                "grade_a_weighted_eur": 0.0,
                "grade_b_weighted_eur": 0.0,
                "grade_c_weighted_eur": 0.0,
                "unweighted_pipeline_eur": 0.0,
                "weighted_forecast_eur": 0.0,
                "won_converted_eur": 0.0,
                "pipeline_qty": 0,
            }

        open_statuses = {
            models.InquiryStatus.RECEIVED,
            models.InquiryStatus.QUOTATION_SENT,
            models.InquiryStatus.NEGOTIATING,
        }

        total_pipeline_eur = 0.0
        total_pipeline_krw = 0.0
        weighted_total_eur = 0.0
        weighted_total_krw = 0.0
        grade_ab_eur = 0.0
        hq_demand_qty = 0
        won_count = 0
        lost_count = 0
        lost_reasons: Dict[str, int] = {}

        for inq in all_inquiries:
            eur_val = _to_eur(inq)
            krw_val = float(inq.krw_equivalent or (eur_val * eur_rate))
            prob = _effective_probability(inq)

            if inq.status == models.InquiryStatus.WON_CONVERTED:
                won_count += 1
            elif inq.status == models.InquiryStatus.LOST:
                lost_count += 1
                r_key = (inq.lost_reason or "UNSPECIFIED").strip().upper()
                lost_reasons[r_key] = lost_reasons.get(r_key, 0) + 1

            # 활성 파이프라인(LOST 제외) KPI 집계
            if inq.status != models.InquiryStatus.LOST:
                if inq.status in open_statuses:
                    total_pipeline_eur += eur_val
                    total_pipeline_krw += krw_val
                    w_eur = round(eur_val * (prob / 100.0), 2)
                    w_krw = round(krw_val * (prob / 100.0), 2)
                    weighted_total_eur += w_eur
                    weighted_total_krw += w_krw
                    if inq.grade in (models.InquiryGrade.A, models.InquiryGrade.B):
                        grade_ab_eur += eur_val
                    if inq.hq_order_required:
                        hq_demand_qty += int(inq.qty or 0)

            # 선택 연도(expected_sales_yymm 우선, 없으면 expected_order_yymm) 월별 매핑
            target_ym = normalize_yymm(inq.expected_sales_yymm) or normalize_yymm(inq.expected_order_yymm)
            if target_ym and len(target_ym) == 4 and target_ym[:2] == yy_prefix:
                m_idx = int(target_ym[2:4])
                if 1 <= m_idx <= 12:
                    b = monthly_buckets[m_idx]
                    if inq.status == models.InquiryStatus.WON_CONVERTED:
                        b["won_converted_eur"] = round(b["won_converted_eur"] + eur_val, 2)
                    elif inq.status in open_statuses:
                        w_eur = round(eur_val * (prob / 100.0), 2)
                        b["unweighted_pipeline_eur"] = round(b["unweighted_pipeline_eur"] + eur_val, 2)
                        b["weighted_forecast_eur"] = round(b["weighted_forecast_eur"] + w_eur, 2)
                        b["pipeline_qty"] += int(inq.qty or 0)
                        if inq.grade == models.InquiryGrade.A:
                            b["grade_a_weighted_eur"] = round(b["grade_a_weighted_eur"] + w_eur, 2)
                        elif inq.grade == models.InquiryGrade.B:
                            b["grade_b_weighted_eur"] = round(b["grade_b_weighted_eur"] + w_eur, 2)
                        else:
                            b["grade_c_weighted_eur"] = round(b["grade_c_weighted_eur"] + w_eur, 2)

        monthly_list: List[Dict[str, Any]] = []
        for m in range(1, 13):
            b = monthly_buckets[m]
            expected_total = round(b["act_eur"] + b["weighted_forecast_eur"], 2)
            gap = round(expected_total - b["plan_eur"], 2)
            monthly_list.append(
                {
                    **b,
                    "expected_total_eur": expected_total,
                    "forecast_gap_eur": gap,
                }
            )

        closed_total = won_count + lost_count
        win_rate_pct = round((won_count / closed_total) * 100.0, 1) if closed_total > 0 else 0.0
        grade_ab_pct = round((grade_ab_eur / total_pipeline_eur) * 100.0, 1) if total_pipeline_eur > 0 else 0.0

        return {
            "year": year,
            "available_years": sorted(year_set, reverse=True),
            "eur_krw_rate": eur_rate,
            "kpi": {
                "total_inquiries": len(all_inquiries),
                "total_pipeline_eur": round(total_pipeline_eur, 2),
                "total_pipeline_krw": round(total_pipeline_krw, 0),
                "weighted_forecast_eur": round(weighted_total_eur, 2),
                "weighted_forecast_krw": round(weighted_total_krw, 0),
                "grade_ab_share_pct": grade_ab_pct,
                "win_rate_pct": win_rate_pct,
                "won_count": won_count,
                "lost_count": lost_count,
                "hq_order_scheduled_qty": hq_demand_qty,
            },
            "monthly": monthly_list,
            "lost_reasons": [
                {"reason": k, "count": v}
                for k, v in sorted(lost_reasons.items(), key=lambda item: item[1], reverse=True)
            ],
        }

    @router.get("/api/v1/inquiries/analytics/hq-demand")
    def get_hq_demand_analytics(
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(non_dealer_dependency),
    ):
        rows = (
            _query_base_inquiries(db)
            .filter(
                models.SalesInquiry.hq_order_required == True,
                models.SalesInquiry.status.notin_(
                    [models.InquiryStatus.LOST, models.InquiryStatus.ON_HOLD, models.InquiryStatus.WON_CONVERTED]
                ),
            )
            .all()
        )
        by_month_model: Dict[Tuple[str, str], Dict[str, Any]] = {}
        for r in rows:
            ym = r.expected_order_yymm or r.inquiry_yymm or "TBD"
            m_name = r.product_model.model_name if r.product_model else f"Model#{r.product_model_id}"
            key = (ym, m_name)
            if key not in by_month_model:
                by_month_model[key] = {
                    "expected_order_yymm": ym,
                    "model_name": m_name,
                    "machine_type": infer_machine_type(r.product_model),
                    "inquiry_count": 0,
                    "total_qty": 0,
                    "grade_a_qty": 0,
                    "grade_b_qty": 0,
                    "grade_c_qty": 0,
                }
            bucket = by_month_model[key]
            bucket["inquiry_count"] += 1
            bucket["total_qty"] += int(r.qty or 0)
            if r.grade == models.InquiryGrade.A:
                bucket["grade_a_qty"] += int(r.qty or 0)
            elif r.grade == models.InquiryGrade.B:
                bucket["grade_b_qty"] += int(r.qty or 0)
            else:
                bucket["grade_c_qty"] += int(r.qty or 0)

        items = sorted(
            by_month_model.values(),
            key=lambda x: (x["expected_order_yymm"], -x["total_qty"], x["model_name"]),
        )
        return {
            "total_scheduled_qty": sum(x["total_qty"] for x in items),
            "items": items,
        }

    # -----------------------------------------------------------------------
    # 3. 발주 전환용 가용 법인/프로모션 F주문 후보 조회 (`eligible-f-stock`)
    # -----------------------------------------------------------------------
    @router.get("/api/v1/inquiries/eligible-f-stock")
    def get_eligible_f_stock_for_conversion(
        product_model_id: Optional[int] = Query(None),
        dealer_company_id: Optional[int] = Query(None),
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(non_dealer_dependency),
    ):
        q = (
            db.query(models.Order)
            .options(
                joinedload(models.Order.product_model),
                joinedload(models.Order.dealer_company),
                joinedload(models.Order.reserved_dealer),
                joinedload(models.Order.promotion),
            )
            .filter(
                models.Order.is_corporate_stock == True,
                func.upper(func.trim(models.Order.reference_no)).like("F%"),
            )
        )
        if product_model_id:
            q = q.filter(models.Order.product_model_id == product_model_id)

        candidates = []
        for o in q.order_by(models.Order.reference_no.asc()).all():
            if not is_order_eligible_for_wia_stock_list(o):
                continue
            st = (o.stock_type or "AVAILABLE").strip().upper()
            if st in ("RENTAL", "SHOWROOM"):
                continue
            if st == "RESERVED" and dealer_company_id and o.reserved_dealer_id and o.reserved_dealer_id != dealer_company_id:
                continue
            candidates.append(
                {
                    "order_id": o.id,
                    "reference_no": o.reference_no,
                    "serial_number": o.serial_number,
                    "product_model_id": o.product_model_id,
                    "model_name": o.product_model.model_name if o.product_model else "-",
                    "nc": o.nc,
                    "detail_spec": o.detail_spec,
                    "destination_port": o.destination_port,
                    "current_status": o.current_status.value if hasattr(o.current_status, "value") else str(o.current_status),
                    "stock_type": st,
                    "reserved_dealer_id": o.reserved_dealer_id,
                    "reserved_dealer_name": o.reserved_dealer.name if o.reserved_dealer else None,
                    "promotion_id": o.promotion.id if o.promotion else None,
                    "promotion_price": o.promotion.promotion_price if o.promotion else None,
                    "eta": o.eta.isoformat() if o.eta else None,
                }
            )
        return candidates

    # -----------------------------------------------------------------------
    # 4. 본사 월간 보고용 단일 시트 엑셀 다운로드 (`GET /api/v1/inquiries/export/hq-report`)
    # -----------------------------------------------------------------------
    @router.get("/api/v1/inquiries/export/hq-report")
    def export_hq_inquiry_report(
        inquiry_yymm: Optional[str] = Query(None),
        expected_sales_yymm: Optional[str] = Query(None),
        status: Optional[models.InquiryStatus] = Query(None),
        grade: Optional[models.InquiryGrade] = Query(None),
        dealer_company_id: Optional[int] = Query(None),
        rsm_user_id: Optional[int] = Query(None),
        only_mine: bool = Query(False),
        hq_order_required: Optional[bool] = Query(None),
        year: int = Query(2026),
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(non_dealer_dependency),
    ):
        seed_default_exchange_rates(db)
        role = _get_role_str(current_user)

        q = _query_base_inquiries(db)
        if role == "RSM" and only_mine:
            q = q.filter(models.SalesInquiry.rsm_user_id == current_user.id)
        if inquiry_yymm:
            q = q.filter(models.SalesInquiry.inquiry_yymm == normalize_yymm(inquiry_yymm))
        if expected_sales_yymm:
            q = q.filter(models.SalesInquiry.expected_sales_yymm == normalize_yymm(expected_sales_yymm))
        if status:
            q = q.filter(models.SalesInquiry.status == status)
        if grade:
            q = q.filter(models.SalesInquiry.grade == grade)
        if dealer_company_id:
            q = q.filter(models.SalesInquiry.dealer_company_id == dealer_company_id)
        if rsm_user_id:
            q = q.filter(models.SalesInquiry.rsm_user_id == rsm_user_id)
        if hq_order_required is not None:
            q = q.filter(models.SalesInquiry.hq_order_required == hq_order_required)

        inquiries = q.order_by(models.SalesInquiry.inquiry_no.asc(), models.SalesInquiry.id.asc()).all()

        # 단일 시트 `INQUIRY` 생성 (요약/피벗 시트 추가 없음)
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "INQUIRY"

        thin_side = Side(style="thin", color="CBD5E1")
        border_all = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)
        header_fill = PatternFill(start_color="0A1C8F", end_color="0A1C8F", fill_type="solid")
        group_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
        fx_header_fill = PatternFill(start_color="EFF6FF", end_color="EFF6FF", fill_type="solid")
        sum_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")

        header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        seq_font = Font(name="Calibri", size=9, bold=True, color="475569")
        body_font = Font(name="Calibri", size=10, color="0F172A")
        sum_font = Font(name="Calibri", size=10, bold=True, color="0A1C8F")

        # 1) Row 1 (순번) & Row 2 (상위 그룹 헤더) & Row 3 (컬럼 헤더) — HQ_REPORT_COLUMNS 기반 동적 생성
        group_spans: List[Tuple[str, int, int]] = []
        cur_grp = ""
        grp_start = 0

        col_idx_by_key: Dict[str, int] = {}
        for col_cfg in HQ_REPORT_COLUMNS:
            c_idx = col_cfg["col_idx"]
            col_idx_by_key[col_cfg["key"]] = c_idx
            col_letter = get_column_letter(c_idx)
            ws.column_dimensions[col_letter].width = col_cfg.get("width", 12)

            c1 = ws.cell(1, c_idx, col_cfg.get("seq_no", ""))
            c1.font = seq_font
            c1.alignment = Alignment(horizontal="center", vertical="center")

            grp_name = col_cfg.get("group", "")
            if grp_name != cur_grp:
                if cur_grp and grp_start > 0:
                    group_spans.append((cur_grp, grp_start, c_idx - 1))
                cur_grp = grp_name
                grp_start = c_idx if grp_name else 0

            if col_cfg["key"] == "_spacer":
                continue

            c2 = ws.cell(2, c_idx, grp_name)
            c2.font = header_font
            c2.fill = group_fill
            c2.alignment = Alignment(horizontal="center", vertical="center")
            c2.border = border_all

            c3 = ws.cell(3, c_idx, col_cfg["header"])
            c3.font = header_font
            c3.fill = header_fill
            c3.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            c3.border = border_all

        if cur_grp and grp_start > 0:
            group_spans.append((cur_grp, grp_start, HQ_REPORT_COLUMNS[-1]["col_idx"]))

        for _, s_col, e_col in group_spans:
            if e_col > s_col:
                ws.merge_cells(start_row=2, start_column=s_col, end_row=2, end_column=e_col)

        ws.row_dimensions[2].height = 22
        ws.row_dimensions[3].height = 36

        # 2) X1:AA2 동적 환율표 (마지막 컬럼 다음 열부터 배치 -> 기본 24(X)~27(AA))
        fx_label_col = HQ_REPORT_COLUMNS[-1]["col_idx"] + 1  # 24 -> X
        fx_currencies = ["USD", "EUR", "CNY"]
        fx_rates = {
            c: get_fx_rate_for_inquiry(db, c, f"{year % 100:02d}01")
            for c in fx_currencies
        }

        ws.cell(1, fx_label_col, "적용환율").font = Font(name="Calibri", size=10, bold=True)
        ws.cell(2, fx_label_col, "사업계획").font = Font(name="Calibri", size=10, bold=True)
        ws.cell(1, fx_label_col).fill = fx_header_fill
        ws.cell(2, fx_label_col).fill = fx_header_fill
        ws.cell(1, fx_label_col).border = border_all
        ws.cell(2, fx_label_col).border = border_all
        ws.column_dimensions[get_column_letter(fx_label_col)].width = 11

        for offset, curr in enumerate(fx_currencies, start=1):
            fc = fx_label_col + offset
            ws.column_dimensions[get_column_letter(fc)].width = 11
            h_cell = ws.cell(1, fc, curr)
            h_cell.font = Font(name="Calibri", size=10, bold=True, color="0A1C8F")
            h_cell.fill = fx_header_fill
            h_cell.alignment = Alignment(horizontal="center", vertical="center")
            h_cell.border = border_all

            v_cell = ws.cell(2, fc, fx_rates[curr])
            v_cell.font = Font(name="Calibri", size=10, bold=True)
            v_cell.number_format = "#,##0.0"
            v_cell.alignment = Alignment(horizontal="right", vertical="center")
            v_cell.border = border_all

        fx_start_letter = get_column_letter(fx_label_col + 1)  # Y
        fx_end_letter = get_column_letter(fx_label_col + len(fx_currencies))  # AA

        qty_col_letter = get_column_letter(col_idx_by_key["qty"])              # O
        curr_col_letter = get_column_letter(col_idx_by_key["currency"])        # P
        unit_col_letter = get_column_letter(col_idx_by_key["unit_price"])      # Q
        total_col_letter = get_column_letter(col_idx_by_key["_formula_total"]) # R
        krw_col_letter = get_column_letter(col_idx_by_key["_formula_krw"])     # S

        # 3) 상세 데이터 행 (Row 4 ~ )
        data_start_row = 4
        for idx, inq in enumerate(inquiries, start=1):
            row_num = data_start_row + idx - 1
            rsm_name = (inq.rsm_user.username or inq.rsm_user.email) if inq.rsm_user else ""
            remark_tokens = [
                t for t in [inq.remarks, inq.detail_spec if inq.detail_spec and inq.detail_spec not in (inq.remarks or "") else None]
                if t
            ]
            combined_remarks = " / ".join(remark_tokens)

            row_values: Dict[str, Any] = {
                "row_no": idx,
                "inquiry_no": _escape_excel_text(inq.inquiry_no),
                "_spacer": None,
                "inquiry_yymm": _escape_excel_text(inq.inquiry_yymm),
                "expected_order_yymm": _escape_excel_text(inq.expected_order_yymm or ""),
                "required_delivery_yymm": _escape_excel_text(inq.required_delivery_yymm or ""),
                "expected_sales_yymm": _escape_excel_text(inq.expected_sales_yymm or ""),
                "status_excel": format_status_for_hq_excel(inq.status),
                "grade_excel": inq.grade.value if hasattr(inq.grade, "value") else str(inq.grade),
                "office": _escape_excel_text(inq.office or "EU"),
                "dealer_name": _escape_excel_text(inq.dealer_company.name if inq.dealer_company else ""),
                "customer_name": _escape_excel_text(inq.customer_name or ""),
                "machine_type": _escape_excel_text(infer_machine_type(inq.product_model)),
                "model_name": _escape_excel_text(inq.product_model.model_name if inq.product_model else ""),
                "qty": int(inq.qty or 1),
                "currency": (inq.currency or "EUR").upper(),
                "unit_price": float(inq.unit_price or 0.0),
                "_formula_total": f"={qty_col_letter}{row_num}*{unit_col_letter}{row_num}",
                "_formula_krw": (
                    f"=IFERROR({total_col_letter}{row_num}*INDEX("
                    f"${fx_start_letter}$2:${fx_end_letter}$2,1,"
                    f"MATCH({curr_col_letter}{row_num},${fx_start_letter}$1:${fx_end_letter}$1,0)),0)"
                ),
                "remarks_combined": _escape_excel_text(combined_remarks),
                "hq_order_yes_no": "Yes" if inq.hq_order_required else "No",
                "rsm_number": _escape_excel_text(inq.rsm_number or ""),
                "rsm_name": _escape_excel_text(rsm_name),
            }

            for col_cfg in HQ_REPORT_COLUMNS:
                c_idx = col_cfg["col_idx"]
                key = col_cfg["key"]
                if key == "_spacer":
                    continue
                cell = ws.cell(row_num, c_idx, row_values.get(key))
                cell.font = body_font
                cell.border = border_all
                cell.alignment = Alignment(horizontal=col_cfg.get("align", "left"), vertical="center")
                if "num_format" in col_cfg:
                    cell.number_format = col_cfg["num_format"]

        # 4) 하단 합계(SUM) 행 생성
        last_data_row = data_start_row + len(inquiries) - 1
        sum_row = max(data_start_row, last_data_row + 1)
        ws.cell(sum_row, 2, "TOTAL").font = sum_font
        ws.cell(sum_row, 2).alignment = Alignment(horizontal="center", vertical="center")

        for col_cfg in HQ_REPORT_COLUMNS:
            c_idx = col_cfg["col_idx"]
            if col_cfg["key"] == "_spacer":
                continue
            sc = ws.cell(sum_row, c_idx)
            sc.fill = sum_fill
            sc.border = border_all
            sc.font = sum_font

        if len(inquiries) > 0:
            q_sum = ws.cell(sum_row, col_idx_by_key["qty"], f"=SUM({qty_col_letter}{data_start_row}:{qty_col_letter}{last_data_row})")
            q_sum.number_format = "#,##0"
            q_sum.alignment = Alignment(horizontal="right", vertical="center")

            r_sum = ws.cell(sum_row, col_idx_by_key["_formula_total"], f"=SUM({total_col_letter}{data_start_row}:{total_col_letter}{last_data_row})")
            r_sum.number_format = "#,##0"
            r_sum.alignment = Alignment(horizontal="right", vertical="center")

            s_sum = ws.cell(sum_row, col_idx_by_key["_formula_krw"], f"=SUM({krw_col_letter}{data_start_row}:{krw_col_letter}{last_data_row})")
            s_sum.number_format = "#,##0"
            s_sum.alignment = Alignment(horizontal="right", vertical="center")
        else:
            ws.cell(sum_row, col_idx_by_key["qty"], 0).number_format = "#,##0"
            ws.cell(sum_row, col_idx_by_key["_formula_total"], 0).number_format = "#,##0"
            ws.cell(sum_row, col_idx_by_key["_formula_krw"], 0).number_format = "#,##0"

        ws.freeze_panes = "D4"

        stream = io.BytesIO()
        wb.save(stream)
        stream.seek(0)

        filename = f"WMEINS_HQ_Inquiry_Report_{datetime.utcnow().strftime('%Y%m%d')}.xlsx"
        return StreamingResponse(
            stream,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    # -----------------------------------------------------------------------
    # 5. 본사 양식 엑셀 업로드 (Dry-Run 미리보기 + 확정 Upsert)
    # -----------------------------------------------------------------------
    @router.post("/api/v1/inquiries/import-excel")
    async def import_inquiries_excel(
        dry_run: bool = Query(True),
        file: UploadFile = File(...),
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(admin_dependency),
    ):
        fname = (file.filename or "").lower()
        if not fname.endswith((".xlsx", ".xlsm")):
            raise HTTPException(status_code=400, detail="엑셀 파일(.xlsx)만 업로드할 수 있습니다.")

        file_bytes = await file.read()
        if not file_bytes:
            raise HTTPException(status_code=400, detail="빈 파일입니다.")

        try:
            parsed_rows, fx_overrides = parse_inquiry_excel_bytes(file_bytes)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"엑셀 파일 파싱 오류: {exc}")

        if not parsed_rows:
            raise HTTPException(status_code=400, detail="적재할 유효한 인콰이어리 데이터 행을 찾지 못했습니다.")

        result = upsert_inquiry_rows(
            db=db,
            raw_rows=parsed_rows,
            actor_user_id=current_user.id,
            fx_overrides=fx_overrides,
            dry_run=dry_run,
        )
        if not dry_run and (result["created_count"] > 0 or result["updated_count"] > 0):
            record_system_data_update(db, source="POST /api/v1/inquiries/import-excel")
        return result

    # -----------------------------------------------------------------------
    # 6. 인콰이어리 목록 조회 (`GET /api/v1/inquiries`) — 역할별 RBAC & 마스킹
    # -----------------------------------------------------------------------
    @router.get("/api/v1/inquiries")
    def list_inquiries(
        inquiry_yymm: Optional[str] = Query(None),
        expected_order_yymm: Optional[str] = Query(None),
        expected_sales_yymm: Optional[str] = Query(None),
        status: Optional[models.InquiryStatus] = Query(None),
        grade: Optional[models.InquiryGrade] = Query(None),
        dealer_company_id: Optional[int] = Query(None),
        rsm_user_id: Optional[int] = Query(None),
        product_model_id: Optional[int] = Query(None),
        hq_order_required: Optional[bool] = Query(None),
        only_mine: bool = Query(False),
        search: Optional[str] = Query(None),
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(auth_dependency),
    ):
        role = _get_role_str(current_user)
        q = _query_base_inquiries(db)

        if role == "DEALER":
            if not current_user.dealer_company_id:
                return []
            q = q.filter(models.SalesInquiry.dealer_company_id == current_user.dealer_company_id)
        else:
            if role == "RSM" and only_mine:
                q = q.filter(models.SalesInquiry.rsm_user_id == current_user.id)
            if dealer_company_id is not None:
                q = q.filter(models.SalesInquiry.dealer_company_id == dealer_company_id)
            if rsm_user_id is not None:
                q = q.filter(models.SalesInquiry.rsm_user_id == rsm_user_id)
            if grade is not None:
                q = q.filter(models.SalesInquiry.grade == grade)
            if hq_order_required is not None:
                q = q.filter(models.SalesInquiry.hq_order_required == hq_order_required)

        if inquiry_yymm:
            q = q.filter(models.SalesInquiry.inquiry_yymm == normalize_yymm(inquiry_yymm))
        if expected_order_yymm:
            q = q.filter(models.SalesInquiry.expected_order_yymm == normalize_yymm(expected_order_yymm))
        if expected_sales_yymm:
            q = q.filter(models.SalesInquiry.expected_sales_yymm == normalize_yymm(expected_sales_yymm))
        if status is not None:
            q = q.filter(models.SalesInquiry.status == status)
        if product_model_id is not None:
            q = q.filter(models.SalesInquiry.product_model_id == product_model_id)

        if search and search.strip():
            kw = f"%{search.strip()}%"
            q = (
                q.outerjoin(models.DealerCompany, models.SalesInquiry.dealer_company_id == models.DealerCompany.id)
                .outerjoin(models.ProductModel, models.SalesInquiry.product_model_id == models.ProductModel.id)
                .filter(
                    or_(
                        models.SalesInquiry.inquiry_no.ilike(kw),
                        models.SalesInquiry.customer_name.ilike(kw),
                        models.SalesInquiry.remarks.ilike(kw),
                        models.SalesInquiry.detail_spec.ilike(kw),
                        models.SalesInquiry.promo_ref_no.ilike(kw),
                        models.DealerCompany.name.ilike(kw),
                        models.ProductModel.model_name.ilike(kw),
                    )
                )
            )

        rows = q.order_by(models.SalesInquiry.id.desc()).all()
        if role == "DEALER":
            return [_serialize_inquiry_dealer(r) for r in rows]
        return [_serialize_inquiry_admin(r) for r in rows]

    # -----------------------------------------------------------------------
    # 7. 신규 인콰이어리 등록 (`POST /api/v1/inquiries`)
    # -----------------------------------------------------------------------
    @router.post("/api/v1/inquiries")
    def create_inquiry(
        raw_payload: Dict[str, Any] = Body(...),
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(auth_dependency),
    ):
        seed_default_exchange_rates(db)
        role = _get_role_str(current_user)

        if role == "DEALER":
            if not current_user.dealer_company_id:
                raise HTTPException(status_code=403, detail="소속 딜러사 정보가 없는 계정은 견적을 요청할 수 없습니다.")
            try:
                d_payload = schemas.DealerInquiryCreate.model_validate(raw_payload)
            except ValidationError as exc:
                raise HTTPException(status_code=422, detail=exc.errors())
            dealer = db.query(models.DealerCompany).filter(models.DealerCompany.id == current_user.dealer_company_id).first()
            if not dealer:
                raise HTTPException(status_code=404, detail="유효하지 않은 딜러사입니다.")
            pm = (
                db.query(models.ProductModel)
                .options(joinedload(models.ProductModel.category))
                .filter(models.ProductModel.id == d_payload.product_model_id)
                .first()
            )
            if not pm:
                raise HTTPException(status_code=404, detail="유효하지 않은 기종(Model)입니다.")

            inq_yymm = datetime.utcnow().strftime("%y%m")
            exp_order = normalize_yymm(d_payload.expected_order_yymm)
            req_deliv = normalize_yymm(d_payload.required_delivery_yymm)
            exp_sales = normalize_yymm(d_payload.expected_sales_yymm) or _add_months_to_yymm(req_deliv, 2)
            qty = max(1, int(d_payload.qty or 1))
            dealer_grade = d_payload.grade or models.InquiryGrade.B
            dealer_win_prob = DEFAULT_GRADE_PROBABILITY.get(dealer_grade.value, 50)
            fx_rate = get_fx_rate_for_inquiry(db, "EUR", inq_yymm)
            assigned_rsm = resolve_default_rsm_for_dealer(db, dealer)

            clean_customer = sanitize_inquiry_remarks(d_payload.customer_name) or None
            clean_remarks = sanitize_inquiry_remarks(d_payload.remarks) or None
            clean_spec = sanitize_inquiry_remarks(d_payload.detail_spec) or None

            new_inq = None
            for _ in range(3):
                cand_no = generate_next_inquiry_no(db, inq_yymm, "EU")
                new_inq = models.SalesInquiry(
                    inquiry_no=cand_no,
                    inquiry_yymm=inq_yymm,
                    expected_order_yymm=exp_order,
                    required_delivery_yymm=req_deliv,
                    expected_sales_yymm=exp_sales,
                    status=models.InquiryStatus.RECEIVED,
                    grade=dealer_grade,
                    win_probability=dealer_win_prob,
                    office="EU",
                    dealer_company_id=dealer.id,
                    customer_name=clean_customer,
                    rsm_user_id=assigned_rsm.id if assigned_rsm else None,
                    product_model_id=pm.id,
                    nc_code=(d_payload.nc_code or "").strip() or None,
                    detail_spec=clean_spec,
                    qty=qty,
                    currency="EUR",
                    unit_price=0.0,
                    total_price=0.0,
                    fx_rate_to_krw=fx_rate,
                    krw_equivalent=0.0,
                    hq_order_required=True,
                    project_group_code=(d_payload.project_group_code or "").strip() or None,
                    project_potential_qty=d_payload.project_potential_qty,
                    remarks=clean_remarks,
                    created_by_id=current_user.id,
                )
                db.add(new_inq)
                try:
                    db.flush()
                    break
                except IntegrityError:
                    db.rollback()
                    new_inq = None

            if new_inq is None:
                raise HTTPException(status_code=409, detail="인콰이어리 번호 채번 중 충돌이 발생했습니다. 다시 시도해 주세요.")

            db.add(
                models.InquiryStatusHistory(
                    inquiry_id=new_inq.id,
                    from_status=None,
                    to_status=models.InquiryStatus.RECEIVED.value,
                    from_grade=None,
                    to_grade=dealer_grade.value,
                    changed_by_id=current_user.id,
                    reason="딜러 포털 신규 견적 문의 접수",
                    snapshot={"qty": qty, "model": pm.model_name, "grade": dealer_grade.value},
                )
            )
            db.commit()
            loaded = _query_base_inquiries(db).filter(models.SalesInquiry.id == new_inq.id).first()
            return _serialize_inquiry_dealer(loaded)

        # ADMIN / RSM 생성
        try:
            a_payload = schemas.AdminInquiryCreate.model_validate(raw_payload)
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail=exc.errors())
        dealer = db.query(models.DealerCompany).filter(models.DealerCompany.id == a_payload.dealer_company_id).first()
        if not dealer:
            raise HTTPException(status_code=404, detail="유효하지 않은 딜러사입니다.")
        pm = (
            db.query(models.ProductModel)
            .options(joinedload(models.ProductModel.category))
            .filter(models.ProductModel.id == a_payload.product_model_id)
            .first()
        )
        if not pm:
            raise HTTPException(status_code=404, detail="유효하지 않은 기종(Model)입니다.")

        inq_yymm = normalize_yymm(a_payload.inquiry_yymm) or datetime.utcnow().strftime("%y%m")
        exp_order = normalize_yymm(a_payload.expected_order_yymm)
        req_deliv = normalize_yymm(a_payload.required_delivery_yymm)
        exp_sales = normalize_yymm(a_payload.expected_sales_yymm) or _add_months_to_yymm(req_deliv, 2)
        office = (a_payload.office or "EU").strip().upper() or "EU"

        qty = max(1, int(a_payload.qty or 1))
        currency = (a_payload.currency or "EUR").strip().upper()
        unit_price = max(0.0, float(a_payload.unit_price or 0.0))
        total_price = round(qty * unit_price, 2)
        fx_rate = get_fx_rate_for_inquiry(db, currency, inq_yymm)
        krw_equiv = round(total_price * fx_rate, 2)

        win_prob = (
            max(0, min(100, int(a_payload.win_probability)))
            if a_payload.win_probability is not None
            else DEFAULT_GRADE_PROBABILITY.get(a_payload.grade.value, 50)
        )

        rsm_id = a_payload.rsm_user_id
        if rsm_id is None:
            if role == "RSM":
                rsm_id = current_user.id
            else:
                auto_rsm = resolve_default_rsm_for_dealer(db, dealer)
                rsm_id = auto_rsm.id if auto_rsm else None

        clean_customer = sanitize_inquiry_remarks(a_payload.customer_name) or None
        clean_remarks = sanitize_inquiry_remarks(a_payload.remarks) or None
        clean_spec = sanitize_inquiry_remarks(a_payload.detail_spec) or None

        explicit_no = (a_payload.inquiry_no or "").strip()
        if explicit_no:
            dup = (
                db.query(models.SalesInquiry.id)
                .filter(func.upper(models.SalesInquiry.inquiry_no) == explicit_no.upper())
                .first()
            )
            if dup:
                raise HTTPException(status_code=409, detail=f"이미 존재하는 인콰이어리 번호입니다: {explicit_no}")

        new_inq = models.SalesInquiry(
            inquiry_no=explicit_no or generate_next_inquiry_no(db, inq_yymm, office),
            inquiry_yymm=inq_yymm,
            expected_order_yymm=exp_order,
            required_delivery_yymm=req_deliv,
            expected_sales_yymm=exp_sales,
            status=a_payload.status,
            grade=a_payload.grade,
            win_probability=win_prob,
            lost_reason=(a_payload.lost_reason or "").strip() or None,
            office=office,
            dealer_company_id=dealer.id,
            customer_name=clean_customer,
            rsm_user_id=rsm_id,
            rsm_number=(a_payload.rsm_number or "").strip() or None,
            product_model_id=pm.id,
            nc_code=(a_payload.nc_code or "").strip() or None,
            detail_spec=clean_spec,
            qty=qty,
            currency=currency,
            unit_price=unit_price,
            total_price=total_price,
            fx_rate_to_krw=fx_rate,
            krw_equivalent=krw_equiv,
            hq_order_required=bool(a_payload.hq_order_required),
            promotion_inventory_id=a_payload.promotion_inventory_id,
            promo_ref_no=(a_payload.promo_ref_no or "").strip() or None,
            project_group_code=(a_payload.project_group_code or "").strip() or None,
            project_potential_qty=a_payload.project_potential_qty,
            remarks=clean_remarks,
            created_by_id=current_user.id,
        )
        db.add(new_inq)
        db.flush()

        db.add(
            models.InquiryStatusHistory(
                inquiry_id=new_inq.id,
                from_status=None,
                to_status=new_inq.status.value,
                from_grade=None,
                to_grade=new_inq.grade.value,
                changed_by_id=current_user.id,
                reason="인콰이어리 신규 등록",
                snapshot={"qty": qty, "unit_price": unit_price, "total_price": total_price, "currency": currency},
            )
        )
        db.commit()
        loaded = _query_base_inquiries(db).filter(models.SalesInquiry.id == new_inq.id).first()
        return _serialize_inquiry_admin(loaded)

    # -----------------------------------------------------------------------
    # 8. 인콰이어리 수정 (`PATCH /api/v1/inquiries/{inquiry_id}`)
    # -----------------------------------------------------------------------
    @router.patch("/api/v1/inquiries/{inquiry_id}")
    def update_inquiry(
        inquiry_id: int,
        payload: schemas.InquiryUpdate,
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(non_dealer_dependency),
    ):
        seed_default_exchange_rates(db)
        inq = _query_base_inquiries(db).filter(models.SalesInquiry.id == inquiry_id).first()
        if not inq:
            raise HTTPException(status_code=404, detail="해당 인콰이어리를 찾을 수 없습니다.")

        prev_status = inq.status.value if inq.status else None
        prev_grade = inq.grade.value if inq.grade else None
        prev_total = float(inq.total_price or 0.0)

        update_data = payload.model_dump(exclude_unset=True)
        change_reason = update_data.pop("change_reason", None)

        if "dealer_company_id" in update_data and update_data["dealer_company_id"] is not None:
            dealer = db.query(models.DealerCompany).filter(models.DealerCompany.id == update_data["dealer_company_id"]).first()
            if not dealer:
                raise HTTPException(status_code=404, detail="유효하지 않은 딜러사입니다.")
            inq.dealer_company_id = dealer.id

        if "product_model_id" in update_data and update_data["product_model_id"] is not None:
            pm = db.query(models.ProductModel).filter(models.ProductModel.id == update_data["product_model_id"]).first()
            if not pm:
                raise HTTPException(status_code=404, detail="유효하지 않은 기종입니다.")
            inq.product_model_id = pm.id

        for yymm_field in ("inquiry_yymm", "expected_order_yymm", "required_delivery_yymm", "expected_sales_yymm"):
            if yymm_field in update_data:
                norm_val = normalize_yymm(update_data[yymm_field])
                if yymm_field == "inquiry_yymm" and not norm_val:
                    continue
                setattr(inq, yymm_field, norm_val)

        if "status" in update_data and update_data["status"] is not None:
            if inq.status == models.InquiryStatus.WON_CONVERTED and update_data["status"] != models.InquiryStatus.WON_CONVERTED:
                if inq.orders:
                    raise HTTPException(
                        status_code=400,
                        detail="이미 확정 발주(Order)로 전환된 인콰이어리는 임의로 상태를 되돌릴 수 없습니다.",
                    )
            inq.status = update_data["status"]

        if "grade" in update_data and update_data["grade"] is not None:
            inq.grade = update_data["grade"]
            if "win_probability" not in update_data:
                inq.win_probability = DEFAULT_GRADE_PROBABILITY.get(inq.grade.value, 50)

        if "win_probability" in update_data:
            inq.win_probability = (
                max(0, min(100, int(update_data["win_probability"])))
                if update_data["win_probability"] is not None
                else DEFAULT_GRADE_PROBABILITY.get(inq.grade.value, 50)
            )

        for str_field in ("lost_reason", "office", "rsm_number", "nc_code", "promo_ref_no", "project_group_code"):
            if str_field in update_data:
                val = (str(update_data[str_field]).strip() if update_data[str_field] is not None else "")
                if str_field == "office":
                    inq.office = val.upper() or "EU"
                else:
                    setattr(inq, str_field, val or None)

        if "customer_name" in update_data:
            inq.customer_name = sanitize_inquiry_remarks(update_data["customer_name"]) or None
        if "detail_spec" in update_data:
            inq.detail_spec = sanitize_inquiry_remarks(update_data["detail_spec"]) or None
        if "remarks" in update_data:
            inq.remarks = sanitize_inquiry_remarks(update_data["remarks"]) or None

        if "rsm_user_id" in update_data:
            inq.rsm_user_id = update_data["rsm_user_id"]
        if "hq_order_required" in update_data and update_data["hq_order_required"] is not None:
            inq.hq_order_required = bool(update_data["hq_order_required"])
        if "promotion_inventory_id" in update_data:
            inq.promotion_inventory_id = update_data["promotion_inventory_id"]
        if "project_potential_qty" in update_data:
            inq.project_potential_qty = update_data["project_potential_qty"]

        recalc_price = False
        if "qty" in update_data and update_data["qty"] is not None:
            inq.qty = max(1, int(update_data["qty"]))
            recalc_price = True
        if "unit_price" in update_data and update_data["unit_price"] is not None:
            inq.unit_price = max(0.0, float(update_data["unit_price"]))
            recalc_price = True
        if "currency" in update_data and update_data["currency"] is not None:
            inq.currency = str(update_data["currency"]).strip().upper() or "EUR"
            recalc_price = True
        if "inquiry_yymm" in update_data:
            recalc_price = True

        if recalc_price or inq.fx_rate_to_krw is None:
            inq.total_price = round(int(inq.qty or 1) * float(inq.unit_price or 0.0), 2)
            inq.fx_rate_to_krw = get_fx_rate_for_inquiry(db, inq.currency, inq.inquiry_yymm)
            inq.krw_equivalent = round(inq.total_price * inq.fx_rate_to_krw, 2)

        new_status = inq.status.value if inq.status else None
        new_grade = inq.grade.value if inq.grade else None
        if prev_status != new_status or prev_grade != new_grade or round(prev_total, 2) != round(inq.total_price, 2):
            db.add(
                models.InquiryStatusHistory(
                    inquiry_id=inq.id,
                    from_status=prev_status,
                    to_status=new_status or "RECEIVED",
                    from_grade=prev_grade,
                    to_grade=new_grade,
                    changed_by_id=current_user.id,
                    reason=change_reason or "인콰이어리 상태/조건 업데이트",
                    snapshot={
                        "qty": inq.qty,
                        "unit_price": inq.unit_price,
                        "total_price": inq.total_price,
                        "currency": inq.currency,
                        "krw_equivalent": inq.krw_equivalent,
                        "lost_reason": inq.lost_reason,
                    },
                )
            )

        inq.updated_at = datetime.utcnow()
        db.commit()
        loaded = _query_base_inquiries(db).filter(models.SalesInquiry.id == inq.id).first()
        return _serialize_inquiry_admin(loaded)

    # -----------------------------------------------------------------------
    # 9. 미전환 인콰이어리 삭제 (`DELETE /api/v1/inquiries/{inquiry_id}`)
    # -----------------------------------------------------------------------
    @router.delete("/api/v1/inquiries/{inquiry_id}")
    def delete_inquiry(
        inquiry_id: int,
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(admin_dependency),
    ):
        inq = _query_base_inquiries(db).filter(models.SalesInquiry.id == inquiry_id).first()
        if not inq:
            raise HTTPException(status_code=404, detail="해당 인콰이어리를 찾을 수 없습니다.")
        if inq.status == models.InquiryStatus.WON_CONVERTED or (inq.orders and len(inq.orders) > 0):
            raise HTTPException(
                status_code=400,
                detail="이미 발주(Order)로 전환 완료된 인콰이어리는 삭제할 수 없습니다.",
            )
        inq_no = inq.inquiry_no
        db.delete(inq)
        db.commit()
        return {"status": "deleted", "id": inquiry_id, "inquiry_no": inq_no}

    # -----------------------------------------------------------------------
    # 10. 인콰이어리 변경 이력 타임라인 조회 (`GET /api/v1/inquiries/{inquiry_id}/history`)
    # -----------------------------------------------------------------------
    @router.get("/api/v1/inquiries/{inquiry_id}/history", response_model=List[schemas.InquiryHistoryOut])
    def get_inquiry_history(
        inquiry_id: int,
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(non_dealer_dependency),
    ):
        exists = db.query(models.SalesInquiry.id).filter(models.SalesInquiry.id == inquiry_id).first()
        if not exists:
            raise HTTPException(status_code=404, detail="해당 인콰이어리를 찾을 수 없습니다.")
        rows = (
            db.query(models.InquiryStatusHistory)
            .options(joinedload(models.InquiryStatusHistory.changed_by))
            .filter(models.InquiryStatusHistory.inquiry_id == inquiry_id)
            .order_by(models.InquiryStatusHistory.changed_at.desc(), models.InquiryStatusHistory.id.desc())
            .all()
        )
        return [
            schemas.InquiryHistoryOut(
                id=h.id,
                inquiry_id=h.inquiry_id,
                from_status=h.from_status,
                to_status=h.to_status,
                from_grade=h.from_grade,
                to_grade=h.to_grade,
                changed_by_id=h.changed_by_id,
                changed_by_name=(h.changed_by.username or h.changed_by.email) if h.changed_by else None,
                changed_at=h.changed_at,
                reason=h.reason,
                snapshot=h.snapshot,
            )
            for h in rows
        ]

    # -----------------------------------------------------------------------
    # 11. 원클릭 발주 전환 (`POST /api/v1/inquiries/{inquiry_id}/convert-to-order`)
    # -----------------------------------------------------------------------
    @router.post("/api/v1/inquiries/{inquiry_id}/convert-to-order")
    def convert_inquiry_to_order(
        inquiry_id: int,
        payload: schemas.InquiryConvertToOrderRequest,
        db: Session = Depends(get_db),
        current_user: models.CustomUser = Depends(non_dealer_dependency),
    ):
        inq = (
            db.query(models.SalesInquiry)
            .options(
                joinedload(models.SalesInquiry.dealer_company),
                joinedload(models.SalesInquiry.product_model),
            )
            .filter(models.SalesInquiry.id == inquiry_id)
            .with_for_update()
            .first()
        )
        if not inq:
            raise HTTPException(status_code=404, detail="해당 인콰이어리를 찾을 수 없습니다.")

        # [중복 전환 차단] 이미 WON_CONVERTED 상태이면 즉시 409 Conflict 반환
        if inq.status == models.InquiryStatus.WON_CONVERTED:
            raise HTTPException(
                status_code=409,
                detail=f"이미 발주 전환 완료된 인콰이어리입니다 ({inq.inquiry_no}).",
            )
        if inq.status == models.InquiryStatus.LOST:
            raise HTTPException(
                status_code=400,
                detail="실주(LOST) 처리된 인콰이어리는 먼저 진행 상태를 변경한 후 전환해 주세요.",
            )
        if not inq.dealer_company or is_corporate_dealer_name(inq.dealer_company.name):
            raise HTTPException(
                status_code=400,
                detail="발주 전환 대상 딜러사는 WME 법인이 아닌 실제 구매 딜러여야 합니다.",
            )

        mode = (
            payload.conversion_mode
            or ("NEW_A_ORDER" if inq.hq_order_required else "EXISTING_F_STOCK")
        ).strip().upper()
        if mode not in ("NEW_A_ORDER", "EXISTING_F_STOCK"):
            raise HTTPException(status_code=400, detail=f"유효하지 않은 발주 전환 모드입니다: {mode}")

        now_utc = datetime.utcnow()
        prev_status = inq.status.value if inq.status else "RECEIVED"
        qty = max(1, int(inq.qty or 1))
        sales_price_str = (
            str(int(round(inq.unit_price)))
            if inq.unit_price and float(inq.unit_price) > 0
            else None
        )
        default_order_month = (
            (payload.order_month or "").strip()
            or _yymm_to_order_month(inq.expected_order_yymm)
            or now_utc.strftime("%Y.%m")
        )
        default_delivery_req = (
            (payload.delivery_request_date or "").strip()
            or _yymm_to_yyyy_mm(inq.required_delivery_yymm)
        )
        role = _get_role_str(current_user)
        effective_rsm_id = inq.rsm_user_id or (current_user.id if role == "RSM" else None)

        result_orders: List[models.Order] = []

        if mode == "NEW_A_ORDER":
            # 분기 A: 본사 신규 발주 (qty 대수만큼 1:N 개별 Order 분할 생성)
            specs: List[schemas.InquiryConvertNewOrderSpec] = []
            if payload.new_orders and len(payload.new_orders) > 0:
                if len(payload.new_orders) != qty:
                    raise HTTPException(
                        status_code=400,
                        detail=f"인콰이어리 수량({qty}대)과 입력된 P/O 개수({len(payload.new_orders)}개)가 일치해야 합니다.",
                    )
                specs = payload.new_orders
            else:
                if payload.base_reference_no and payload.base_reference_no.strip():
                    base_ref = payload.base_reference_no.strip().upper()
                    if qty == 1:
                        gen_refs = [base_ref]
                    else:
                        m = re.match(r"^(.*?)(\d+)$", base_ref)
                        if m:
                            p_head, start_digits = m.group(1), m.group(2)
                            width = max(2, len(start_digits))
                            start_n = int(start_digits)
                            gen_refs = [f"{p_head}{start_n + i:0{width}d}" for i in range(qty)]
                        else:
                            gen_refs = [f"{base_ref}-{i + 1:02d}" for i in range(qty)]
                else:
                    gen_refs = _generate_next_a_po_numbers(db, inq.expected_order_yymm or inq.inquiry_yymm, qty)

                specs = [
                    schemas.InquiryConvertNewOrderSpec(
                        reference_no=r_no,
                        destination_port=payload.destination_port,
                        incoterms=payload.incoterms,
                        dealer_order_no=payload.dealer_order_no,
                        remark=payload.remark,
                    )
                    for r_no in gen_refs
                ]

            # 중복 P/O 번호 사전 검증
            normalized_refs = []
            for sp in specs:
                clean_ref = (sp.reference_no or "").strip().upper()
                if not clean_ref:
                    raise HTTPException(status_code=400, detail="모든 전환 대상 장비의 P/O 번호(reference_no)를 입력해 주세요.")
                normalized_refs.append(clean_ref)

            if len(set(normalized_refs)) != len(normalized_refs):
                raise HTTPException(status_code=400, detail="전환 요청 내에 중복된 P/O 번호가 포함되어 있습니다.")

            existing_po = (
                db.query(models.Order.reference_no)
                .filter(func.upper(models.Order.reference_no).in_(normalized_refs))
                .first()
            )
            if existing_po:
                raise HTTPException(
                    status_code=409,
                    detail=f"이미 등록된 P/O 번호입니다: {existing_po[0]}",
                )

            if qty > 1 and not inq.project_group_code:
                inq.project_group_code = f"PRJ-{inq.inquiry_no}"

            for idx, sp in enumerate(specs):
                clean_ref = normalized_refs[idx]
                clean_sn = (sp.serial_number or "").strip() or None
                if clean_sn:
                    dup_sn = (
                        db.query(models.Order.id)
                        .filter(func.upper(models.Order.serial_number) == clean_sn.upper())
                        .first()
                    )
                    if dup_sn:
                        raise HTTPException(status_code=409, detail=f"이미 등록된 S/N입니다: {clean_sn}")

                remark_parts = [
                    p
                    for p in [
                        sp.remark or payload.remark,
                        inq.remarks,
                        f"[{inq.inquiry_no}]" + (f" ({idx + 1}/{qty})" if qty > 1 else ""),
                    ]
                    if p
                ]
                new_order = models.Order(
                    reference_no=clean_ref,
                    serial_number=clean_sn,
                    product_model_id=inq.product_model_id,
                    dealer_company_id=inq.dealer_company_id,
                    rsm_user_id=effective_rsm_id,
                    inquiry_id=inq.id,
                    current_status=models.OrderStatus.CONFIRMED,
                    current_status_changed_at=now_utc,
                    is_corporate_stock=False,
                    is_timeline_completed=False,
                    stock_type="DEALER_ORDER",
                    nc=inq.nc_code,
                    detail_spec=inq.detail_spec,
                    destination_port=(sp.destination_port or payload.destination_port or "Hamburg").strip(),
                    incoterms=(sp.incoterms or payload.incoterms or "FCA").strip(),
                    sales_price=sales_price_str,
                    order_month=default_order_month,
                    dealer_order_date=now_utc,
                    dealer_order_no=(sp.dealer_order_no or payload.dealer_order_no or "").strip() or None,
                    delivery_request_date=default_delivery_req,
                    packing_date=(sp.packing_date or "").strip() or None,
                    remark=" | ".join(remark_parts),
                )
                db.add(new_order)
                db.flush()

                db.add(
                    models.OrderStatusHistory(
                        order_id=new_order.id,
                        from_status=models.OrderStatus.CONFIRMED,
                        to_status=models.OrderStatus.CONFIRMED,
                        direction=models.OrderDirection.FORWARD,
                        changed_by_id=current_user.id,
                        changed_at=now_utc,
                        reason=f"[인콰이어리 발주 전환] {inq.inquiry_no} -> 신규 A주문({clean_ref}) 생성",
                        snapshot={
                            "inquiry_id": inq.id,
                            "inquiry_no": inq.inquiry_no,
                            "project_group_code": inq.project_group_code,
                            "sales_price": sales_price_str,
                        },
                    )
                )
                result_orders.append(new_order)

            inq.hq_order_required = True

        else:
            # 분기 B: 기존 가용 법인재고 / 프로모션 F주문 연결 (SELECT ... FOR UPDATE 행 잠금)
            target_ids = list(dict.fromkeys(payload.existing_order_ids or []))
            if not target_ids and inq.promotion_inventory_id:
                promo_row = (
                    db.query(models.PromotionInventory)
                    .filter(models.PromotionInventory.id == inq.promotion_inventory_id)
                    .first()
                )
                if promo_row and promo_row.order_id:
                    target_ids = [promo_row.order_id]

            if not target_ids:
                raise HTTPException(
                    status_code=400,
                    detail="연결할 가용 법인재고/프로모션 장비(F번호 P/O)를 선택해 주세요.",
                )
            if len(target_ids) != qty:
                raise HTTPException(
                    status_code=400,
                    detail=f"인콰이어리 수량({qty}대)과 선택한 재고 장비 수({len(target_ids)}대)가 일치해야 합니다.",
                )

            locked_orders = (
                db.query(models.Order)
                .options(joinedload(models.Order.dealer_company), joinedload(models.Order.promotion))
                .filter(models.Order.id.in_(target_ids))
                .with_for_update()
                .all()
            )
            if len(locked_orders) != len(target_ids):
                raise HTTPException(status_code=404, detail="선택한 법인재고 장비 중 일부를 찾을 수 없습니다.")

            for f_ord in locked_orders:
                if not is_order_eligible_for_wia_stock_list(f_ord):
                    raise HTTPException(
                        status_code=409,
                        detail=f"장비 {f_ord.reference_no}는 이미 타 주문에 배정되었거나 가용재고 상태가 아닙니다.",
                    )
                st_upper = (f_ord.stock_type or "AVAILABLE").strip().upper()
                if st_upper == "RESERVED" and f_ord.reserved_dealer_id and f_ord.reserved_dealer_id != inq.dealer_company_id:
                    raise HTTPException(
                        status_code=409,
                        detail=f"장비 {f_ord.reference_no}는 타 딜러사에 예약된 상태이므로 배정할 수 없습니다.",
                    )

                if f_ord.promotion and not inq.promo_ref_no:
                    inq.promo_ref_no = f"Promo#{f_ord.promotion.id} ({f_ord.reference_no})"

                # 법인 매입가(f_ord.price)는 보존하고 딜러 판매가(sales_price)에만 기록
                f_ord.dealer_company_id = inq.dealer_company_id
                f_ord.is_corporate_stock = False
                f_ord.stock_type = "DEALER_ORDER"
                f_ord.inquiry_id = inq.id
                if effective_rsm_id and not f_ord.rsm_user_id:
                    f_ord.rsm_user_id = effective_rsm_id
                if sales_price_str:
                    f_ord.sales_price = sales_price_str
                elif f_ord.promotion and f_ord.promotion.promotion_price and not f_ord.sales_price:
                    f_ord.sales_price = f_ord.promotion.promotion_price
                f_ord.order_month = f_ord.order_month or default_order_month
                f_ord.dealer_order_date = f_ord.dealer_order_date or now_utc
                if payload.dealer_order_no:
                    f_ord.dealer_order_no = payload.dealer_order_no.strip()
                if payload.remark:
                    f_ord.remark = f"{f_ord.remark} | {payload.remark}" if f_ord.remark else payload.remark

                # 프로모션/예약 링크 정리 (기존 WIA 재고리스트 & 프로모션 목록에서 즉시 제외)
                inq.promotion_inventory_id = None
                clear_corporate_stock_links(f_ord, db)

                db.add(
                    models.OrderStatusHistory(
                        order_id=f_ord.id,
                        from_status=f_ord.current_status,
                        to_status=f_ord.current_status,
                        direction=models.OrderDirection.FORWARD,
                        changed_by_id=current_user.id,
                        changed_at=now_utc,
                        reason=f"[인콰이어리 재고 배정] {inq.inquiry_no} -> 법인재고({f_ord.reference_no}) 딜러발주 확정",
                        snapshot={
                            "inquiry_id": inq.id,
                            "inquiry_no": inq.inquiry_no,
                            "dealer_company_id": inq.dealer_company_id,
                            "sales_price": f_ord.sales_price,
                        },
                    )
                )
                result_orders.append(f_ord)

            inq.hq_order_required = False

        inq.status = models.InquiryStatus.WON_CONVERTED
        inq.converted_at = now_utc
        inq.updated_at = now_utc

        db.add(
            models.InquiryStatusHistory(
                inquiry_id=inq.id,
                from_status=prev_status,
                to_status=models.InquiryStatus.WON_CONVERTED.value,
                from_grade=inq.grade.value if inq.grade else None,
                to_grade=inq.grade.value if inq.grade else None,
                changed_by_id=current_user.id,
                changed_at=now_utc,
                reason=f"발주 전환 완료 ({mode}: {', '.join(o.reference_no for o in result_orders)})",
                snapshot={
                    "conversion_mode": mode,
                    "order_ids": [o.id for o in result_orders],
                    "reference_nos": [o.reference_no for o in result_orders],
                },
            )
        )

        db.commit()
        loaded = _query_base_inquiries(db).filter(models.SalesInquiry.id == inq.id).first()
        return {
            "status": "converted",
            "conversion_mode": mode,
            "inquiry": _serialize_inquiry_admin(loaded),
            "orders": [
                schemas.InquiryConvertedOrderSummary.model_validate(o).model_dump()
                for o in result_orders
            ],
        }

    return router
