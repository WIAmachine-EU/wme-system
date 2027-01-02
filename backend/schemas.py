from datetime import datetime
from typing import List, Optional, Any
from pydantic import BaseModel, ConfigDict
from models import UserRole, OrderStatus, PromotionStatus, OrderDirection, InquiryStatus, InquiryGrade

# DealerCompany Schemas
class DealerCompanyBase(BaseModel):
    name: str
    country: str
    region: str

class DealerCompanyOut(DealerCompanyBase):
    id: int
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

# CustomUser Schemas
class CustomUserBase(BaseModel):
    username: Optional[str] = None
    email: str
    role: UserRole
    dealer_company_id: Optional[int] = None
    region: Optional[str] = None
    department: Optional[str] = None
    is_active: Optional[bool] = True

class CustomUserCreate(BaseModel):
    username: Optional[str] = ""
    email: str
    role: UserRole
    dealer_company_id: Optional[int] = None
    region: Optional[str] = None
    department: Optional[str] = None

class CreateInvitedUserRequest(CustomUserCreate):
    pass

class AcceptInviteRequest(BaseModel):
    invite_token: str
    new_password: str
    username: Optional[str] = None # 초대 수락 화면에서 바로 이름을 함께 입력받을 수도 있음

class UserUpdate(BaseModel):
    username: Optional[str] = None
    email: Optional[str] = None
    department: Optional[str] = None

class AdminUserUpdate(BaseModel):
    username: Optional[str] = None
    email: Optional[str] = None
    role: Optional[UserRole] = None
    dealer_company_id: Optional[int] = None
    department: Optional[str] = None
    status: Optional[str] = None # Added for future status toggling if needed
    is_active: Optional[bool] = None
    reset_passkey: Optional[bool] = None


class PasswordChange(BaseModel):
    current_password: str
    new_password: str
    confirm_password: Optional[str] = None

class UserLogin(BaseModel):
    email: Optional[str] = None
    username: Optional[str] = None
    password: str

class EmailLoginRequest(BaseModel):
    email: str
    password: str

class Verify2FARequest(BaseModel):
    pre_auth_token: str
    supabase_access_token: Optional[str] = None
    webauthn_credential: Optional[dict] = None
    passkey_pin: Optional[str] = None

class ForgotPasswordRequest(BaseModel):
    email: str

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str
    confirm_password: Optional[str] = None

class UpdateProfileRequest(BaseModel):
    username: str # 개인정보 설정 페이지에서 기입하는 사용자 성명
    department: Optional[str] = None
    email: Optional[str] = None

class CustomUserOut(CustomUserBase):
    id: int
    supabase_uid: Optional[str] = None
    has_password: Optional[bool] = False
    is_anonymized: Optional[bool] = False
    anonymized_at: Optional[datetime] = None
    onboarding_status: Optional[str] = None
    invite_status: Optional[str] = None
    message: Optional[str] = None
    last_login_at: Optional[datetime] = None
    created_at: datetime
    dealer_company: Optional[DealerCompanyOut] = None
    model_config = ConfigDict(from_attributes=True)

# Shipment Schemas
class ShipmentBase(BaseModel):
    mbl_no: str
    carrier: Optional[str] = None
    pol: Optional[str] = None
    pod: Optional[str] = None
    vessel: Optional[str] = None
    voyage: Optional[str] = None
    etd: Optional[datetime] = None
    atd: Optional[datetime] = None
    eta: Optional[datetime] = None
    ata: Optional[datetime] = None
    trackcargo_order_id: Optional[str] = None
    trackcargo_status: Optional[str] = None
    trackcargo_last_sync: Optional[datetime] = None
    trackcargo_error: Optional[str] = None

    # [v3.0] Real AIS Tracking & Vessel Specs
    vessel_name: Optional[str] = None
    vessel_imo: Optional[str] = None
    vessel_mmsi: Optional[str] = None
    vessel_speed_kn: Optional[float] = None
    vessel_course_deg: Optional[float] = None
    reported_distance_km: Optional[float] = None
    last_lat: Optional[float] = None
    last_lng: Optional[float] = None
    route_coordinates: Optional[List[Any]] = None
    route_updated_at: Optional[datetime] = None

class ShipmentCreate(ShipmentBase):
    pass

class ShipmentOut(ShipmentBase):
    id: int
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

class ActiveVesselOut(BaseModel):
    name: Optional[str] = None
    imo: Optional[str] = None
    mmsi: Optional[str] = None
    speed_kn: Optional[float] = None
    course_deg: Optional[float] = None

class LastKnownPositionOut(BaseModel):
    lat: Optional[float] = None
    lng: Optional[float] = None

class RouteSummaryOut(BaseModel):
    reported_distance_km: Optional[float] = None
    route_points_count: Optional[int] = None
    last_known_position: Optional[LastKnownPositionOut] = None
    updated_at: Optional[datetime] = None

class ShipmentRouteMapOut(BaseModel):
    mbl_no: str
    pol_code: Optional[str] = None
    pod_code: Optional[str] = None
    etd: Optional[datetime] = None
    eta: Optional[datetime] = None
    tracking_status: Optional[str] = None
    active_vessel: Optional[ActiveVesselOut] = None
    route_summary: Optional[RouteSummaryOut] = None
    route_coordinates: Optional[List[Any]] = None

class ShipmentUploadRow(BaseModel):
    mbl_no: str
    pol: Optional[str] = None
    pod: Optional[str] = None
    model_name: Optional[str] = None
    serial_number: Optional[str] = None
    reference_no: Optional[str] = None

# ProductCategory Schemas
class ProductCategoryBase(BaseModel):
    name: str

class ProductCategoryOut(ProductCategoryBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# ProductModel Schemas
class ProductModelBase(BaseModel):
    model_code: str
    model_name: str
    category_id: int
    base_spec: Optional[str] = None
    safety_stock_qty: int = 5
    is_active: bool = True
    catalog_file: Optional[str] = None
    thumbnail_file: Optional[str] = None

class ProductModelOut(ProductModelBase):
    id: int
    category: Optional[ProductCategoryOut] = None
    model_config = ConfigDict(from_attributes=True)

# ProductOption Schemas
class ProductOptionBase(BaseModel):
    product_model_id: int
    option_name: str
    is_standard: bool = False

class ProductOptionOut(ProductOptionBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# Order / Serial Tracking Schemas
class OrderBase(BaseModel):
    reference_no: str
    serial_number: Optional[str] = None
    product_model_id: int
    dealer_company_id: int
    rsm_user_id: Optional[int] = None
    
    current_status: OrderStatus = OrderStatus.CONFIRMED
    is_corporate_stock: bool = False
    is_timeline_completed: bool = False
    stock_type: Optional[str] = None # AVAILABLE, RENTAL, SHOWROOM
    
    etd: Optional[datetime] = None
    eta: Optional[datetime] = None
    actual_date: Optional[datetime] = None

    nc: Optional[str] = None
    detail_spec: Optional[str] = None
    so_no: Optional[str] = None
    incoterms: Optional[str] = None
    vessel: Optional[str] = None
    warehouse: Optional[str] = None
    destination_port: Optional[str] = None
    price: Optional[str] = None # 구매가
    sales_price: Optional[str] = None # 판매가
    order_month: Optional[str] = None # 주문월 (YYYY.MM)
    sales_month: Optional[str] = None # 인보이스월 (매출월)
    customs_clearance_date: Optional[datetime] = None # 수입통관 완료 일자
    pickup_date: Optional[datetime] = None # 출고/픽업일자
    remark: Optional[str] = None
    dealer_order_date: Optional[datetime] = None
    dealer_order_no: Optional[str] = None
    delivery_request_date: Optional[str] = None
    packing_date: Optional[str] = None
    rental_start_date: Optional[datetime] = None
    rental_expiry_date: Optional[datetime] = None
    reserved_dealer_id: Optional[int] = None
    reservation_start_date: Optional[datetime] = None
    reservation_expiry_date: Optional[datetime] = None
    inquiry_id: Optional[int] = None

class OrderCreate(BaseModel):
    reference_no: str
    product_model_id: int
    dealer_company_id: int
    rsm_user_id: Optional[int] = None
    serial_number: Optional[str] = None
    is_corporate_stock: bool = False
    is_timeline_completed: bool = False
    stock_type: Optional[str] = None
    etd: Optional[datetime] = None
    eta: Optional[datetime] = None
    actual_date: Optional[datetime] = None
    nc: Optional[str] = None
    incoterms: Optional[str] = None
    vessel: Optional[str] = None
    warehouse: Optional[str] = None
    destination_port: Optional[str] = None
    detail_spec: Optional[str] = None
    remark: Optional[str] = None
    price: Optional[str] = None
    sales_price: Optional[str] = None
    order_month: Optional[str] = None
    sales_month: Optional[str] = None
    customs_clearance_date: Optional[datetime] = None
    pickup_date: Optional[datetime] = None
    dealer_order_date: Optional[datetime] = None
    dealer_order_no: Optional[str] = None
    delivery_request_date: Optional[str] = None
    packing_date: Optional[str] = None
    rental_start_date: Optional[datetime] = None
    rental_expiry_date: Optional[datetime] = None
    reserved_dealer_id: Optional[int] = None
    reservation_start_date: Optional[datetime] = None
    reservation_expiry_date: Optional[datetime] = None
    inquiry_id: Optional[int] = None

class OrderOut(OrderBase):
    id: int
    current_status_changed_at: datetime
    created_at: datetime
    has_cargo_detail: bool = False
    has_pickup_slip: bool = False
    pickup_doc_id: Optional[int] = None
    pickup_doc_count: int = 0
    pickup_doc_date: Optional[str] = None
    pickup_doc_warehouse: Optional[str] = None
    pickup_doc_filename: Optional[str] = None
    pickup_doc_status: Optional[str] = None
    has_invoice_doc: bool = False
    invoice_doc_id: Optional[int] = None
    invoice_doc_count: int = 0
    invoice_doc_filename: Optional[str] = None
    has_customs_doc: bool = False
    customs_doc_id: Optional[int] = None
    customs_doc_date: Optional[str] = None
    customs_doc_mrn: Optional[str] = None
    customs_doc_office: Optional[str] = None
    customs_doc_broker: Optional[str] = None
    customs_doc_status: Optional[str] = None
    product_model: Optional[ProductModelOut] = None
    dealer_company: Optional[DealerCompanyOut] = None
    reserved_dealer: Optional[DealerCompanyOut] = None
    rsm_user: Optional[CustomUserOut] = None
    shipment: Optional[ShipmentOut] = None
    model_config = ConfigDict(from_attributes=True)

class ShipmentWithOrdersOut(ShipmentOut):
    orders: List[OrderOut] = []
    model_config = ConfigDict(from_attributes=True)

class OrderUpdate(BaseModel):
    reference_no: Optional[str] = None
    dealer_company_id: Optional[int] = None
    serial_number: Optional[str] = None
    product_model_id: Optional[int] = None
    is_timeline_completed: Optional[bool] = None
    stock_type: Optional[str] = None
    nc: Optional[str] = None
    detail_spec: Optional[str] = None
    so_no: Optional[str] = None
    incoterms: Optional[str] = None
    destination_port: Optional[str] = None
    vessel: Optional[str] = None
    warehouse: Optional[str] = None
    price: Optional[str] = None
    sales_price: Optional[str] = None
    order_month: Optional[str] = None
    sales_month: Optional[str] = None
    customs_clearance_date: Optional[datetime] = None
    pickup_date: Optional[datetime] = None
    remark: Optional[str] = None
    dealer_order_date: Optional[datetime] = None
    dealer_order_no: Optional[str] = None
    delivery_request_date: Optional[str] = None
    packing_date: Optional[str] = None
    rental_start_date: Optional[datetime] = None
    rental_expiry_date: Optional[datetime] = None
    reserved_dealer_id: Optional[int] = None
    reservation_start_date: Optional[datetime] = None
    reservation_expiry_date: Optional[datetime] = None
    inquiry_id: Optional[int] = None
    etd: Optional[datetime] = None
    eta: Optional[datetime] = None

class OrderStatusUpdate(BaseModel):
    to_status: OrderStatus
    direction: OrderDirection
    reason: Optional[str] = None
    changed_by_id: int
    eta: Optional[datetime] = None
    etd: Optional[datetime] = None
    actual_date: Optional[datetime] = None

class BulkInStockPreviewRequest(BaseModel):
    eta_before: str # YYYY-MM-DD (해당 날짜 이전, 엄격히 < cutoff 00:00:00)
    etd_before: Optional[str] = None # 선택: YYYY-MM-DD
    order_prefix: str = "ALL" # ALL | A | F
    only_active_timeline: bool = True # 기본: [주문 배송 타임라인] 활성 건(is_timeline_completed != True)만 조회

class BulkInStockApplyRequest(BaseModel):
    order_ids: List[int]
    mark_timeline_completed: bool = False
    use_eta_as_inbound_date: bool = True
    fill_warehouse_from_port: bool = True
    reason: Optional[str] = None

class OrderAssignDealerUpdate(BaseModel):
    dealer_company_id: int
    stock_type: Optional[str] = None

class OrderReserveUpdate(BaseModel):
    reserved_dealer_id: int
    reservation_start_date: datetime
    reservation_expiry_date: datetime

class OrderReserveSoldUpdate(BaseModel):
    final_buyer_dealer_id: int

# OrderStatusHistory Schemas
class OrderStatusHistoryBase(BaseModel):
    order_id: int
    from_status: OrderStatus
    to_status: OrderStatus
    direction: OrderDirection
    changed_by_id: int
    reason: Optional[str] = None
    snapshot: Optional[Any] = None

class OrderStatusHistoryOut(OrderStatusHistoryBase):
    id: int
    changed_at: datetime
    changed_by: Optional[CustomUserOut] = None
    model_config = ConfigDict(from_attributes=True)

# Promotion Inventory Schemas
class PromotionBase(BaseModel):
    order_id: int
    status: PromotionStatus = PromotionStatus.AVAILABLE
    reserved_dealer_id: Optional[int] = None
    reservation_expiry: Optional[datetime] = None
    final_buyer_dealer_id: Optional[int] = None
    promotion_price: Optional[str] = None
    expiry_alert_sent: bool = False

class PromotionOut(PromotionBase):
    id: int
    created_at: datetime
    order: Optional[OrderOut] = None
    reserved_dealer: Optional[DealerCompanyOut] = None
    final_buyer_dealer: Optional[DealerCompanyOut] = None
    model_config = ConfigDict(from_attributes=True)

class PromotionReserveUpdate(BaseModel):
    reserved_dealer_id: int
    reservation_expiry: datetime

class PromotionSoldUpdate(BaseModel):
    final_buyer_dealer_id: int

class PromotionPriceUpdate(BaseModel):
    promotion_price: Optional[str] = None

# Email Notification Config Schemas
class EmailConfigBase(BaseModel):
    stage: str
    interval_days: Optional[int] = None
    is_active: bool = True
    email_template: Optional[str] = None

class EmailConfigOut(EmailConfigBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# Business Plan Schemas
class BusinessPlanBase(BaseModel):
    year: int
    month: str
    plan_eur: Optional[float] = None
    plan_krw: Optional[float] = None
    plan_qty: Optional[int] = None
    act_eur: Optional[float] = None
    act_krw: Optional[float] = None
    act_qty: Optional[int] = None

class BusinessPlanCreate(BusinessPlanBase):
    pass

class BusinessPlanUpdate(BaseModel):
    plan_eur: Optional[float] = None
    plan_krw: Optional[float] = None
    plan_qty: Optional[int] = None
    act_eur: Optional[float] = None
    act_krw: Optional[float] = None
    act_qty: Optional[int] = None

class BusinessPlanOut(BusinessPlanBase):
    id: int
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)

class CargoDetailOut(BaseModel):
    id: int
    serial_number: str
    item: Optional[str] = None
    qty: Optional[int] = None
    box_no: Optional[str] = None
    dimensions: Optional[str] = None
    net_weight: Optional[str] = None
    gross_weight: Optional[str] = None
    cbm: Optional[str] = None
    packages_count: Optional[int] = None
    source: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Sales Inquiry & Exchange Rate Schemas
# ==========================================
class ExchangeRateConfigBase(BaseModel):
    year: int
    currency: str
    krw_rate: float


class ExchangeRateConfigOut(ExchangeRateConfigBase):
    id: int
    updated_at: Optional[datetime] = None
    model_config = ConfigDict(from_attributes=True)


class ExchangeRateUpdateItem(BaseModel):
    currency: str
    krw_rate: float


class ExchangeRateBulkUpdate(BaseModel):
    year: int
    rates: List[ExchangeRateUpdateItem]


class DealerInquiryCreate(BaseModel):
    """딜러 포털 전용 견적 요청 DTO (가격·본사발주여부·타 딜러 ID 주입 원천 차단, 중요도 Grade 선택 허용)"""
    product_model_id: int
    qty: int = 1
    grade: Optional[InquiryGrade] = InquiryGrade.B
    customer_name: Optional[str] = None
    expected_order_yymm: Optional[str] = None
    required_delivery_yymm: Optional[str] = None
    expected_sales_yymm: Optional[str] = None
    nc_code: Optional[str] = None
    detail_spec: Optional[str] = None
    project_group_code: Optional[str] = None
    project_potential_qty: Optional[int] = None
    remarks: Optional[str] = None


class AdminInquiryCreate(BaseModel):
    """관리자 / RSM 인콰이어리 신규 등록 DTO"""
    inquiry_no: Optional[str] = None
    inquiry_yymm: Optional[str] = None
    expected_order_yymm: Optional[str] = None
    required_delivery_yymm: Optional[str] = None
    expected_sales_yymm: Optional[str] = None
    status: InquiryStatus = InquiryStatus.RECEIVED
    grade: InquiryGrade = InquiryGrade.B
    win_probability: Optional[int] = None
    lost_reason: Optional[str] = None
    office: str = "EU"
    dealer_company_id: int
    customer_name: Optional[str] = None
    rsm_user_id: Optional[int] = None
    rsm_number: Optional[str] = None
    product_model_id: int
    nc_code: Optional[str] = None
    detail_spec: Optional[str] = None
    qty: int = 1
    currency: str = "EUR"
    unit_price: float = 0.0
    hq_order_required: bool = True
    promotion_inventory_id: Optional[int] = None
    promo_ref_no: Optional[str] = None
    project_group_code: Optional[str] = None
    project_potential_qty: Optional[int] = None
    remarks: Optional[str] = None


class InquiryUpdate(BaseModel):
    inquiry_yymm: Optional[str] = None
    expected_order_yymm: Optional[str] = None
    required_delivery_yymm: Optional[str] = None
    expected_sales_yymm: Optional[str] = None
    status: Optional[InquiryStatus] = None
    grade: Optional[InquiryGrade] = None
    win_probability: Optional[int] = None
    lost_reason: Optional[str] = None
    office: Optional[str] = None
    dealer_company_id: Optional[int] = None
    customer_name: Optional[str] = None
    rsm_user_id: Optional[int] = None
    rsm_number: Optional[str] = None
    product_model_id: Optional[int] = None
    nc_code: Optional[str] = None
    detail_spec: Optional[str] = None
    qty: Optional[int] = None
    currency: Optional[str] = None
    unit_price: Optional[float] = None
    hq_order_required: Optional[bool] = None
    promotion_inventory_id: Optional[int] = None
    promo_ref_no: Optional[str] = None
    project_group_code: Optional[str] = None
    project_potential_qty: Optional[int] = None
    remarks: Optional[str] = None
    change_reason: Optional[str] = None


class InquiryConvertedOrderSummary(BaseModel):
    id: int
    reference_no: str
    serial_number: Optional[str] = None
    current_status: OrderStatus
    is_corporate_stock: bool = False
    stock_type: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class InquiryHistoryOut(BaseModel):
    id: int
    inquiry_id: int
    from_status: Optional[str] = None
    to_status: str
    from_grade: Optional[str] = None
    to_grade: Optional[str] = None
    changed_by_id: int
    changed_by_name: Optional[str] = None
    changed_at: datetime
    reason: Optional[str] = None
    snapshot: Optional[Any] = None
    model_config = ConfigDict(from_attributes=True)


class InquiryOut(BaseModel):
    """관리자 / RSM 전체 필드 응답 DTO"""
    id: int
    inquiry_no: str
    inquiry_yymm: str
    expected_order_yymm: Optional[str] = None
    required_delivery_yymm: Optional[str] = None
    expected_sales_yymm: Optional[str] = None
    status: InquiryStatus
    grade: InquiryGrade
    win_probability: Optional[int] = None
    effective_win_probability: int = 50
    lost_reason: Optional[str] = None
    office: str = "EU"
    dealer_company_id: int
    dealer_company: Optional[DealerCompanyOut] = None
    customer_name: Optional[str] = None
    rsm_user_id: Optional[int] = None
    rsm_name: Optional[str] = None
    rsm_number: Optional[str] = None
    product_model_id: int
    product_model: Optional[ProductModelOut] = None
    machine_type: Optional[str] = None
    nc_code: Optional[str] = None
    detail_spec: Optional[str] = None
    qty: int
    currency: str
    unit_price: float
    total_price: float
    fx_rate_to_krw: Optional[float] = None
    krw_equivalent: float
    hq_order_required: bool
    promotion_inventory_id: Optional[int] = None
    promo_ref_no: Optional[str] = None
    project_group_code: Optional[str] = None
    project_potential_qty: Optional[int] = None
    remarks: Optional[str] = None
    created_by_id: int
    converted_at: Optional[datetime] = None
    created_at: datetime
    updated_at: Optional[datetime] = None
    converted_orders: List[InquiryConvertedOrderSummary] = []
    model_config = ConfigDict(from_attributes=True)


class DealerInquiryOut(BaseModel):
    """
    딜러 전용 마스킹 응답 DTO
    (제외 필드: grade, win_probability, krw_equivalent, fx_rate_to_krw, hq_order_required, rsm_number, lost_reason)
    """
    id: int
    inquiry_no: str
    inquiry_yymm: str
    expected_order_yymm: Optional[str] = None
    required_delivery_yymm: Optional[str] = None
    expected_sales_yymm: Optional[str] = None
    status: InquiryStatus
    office: str = "EU"
    dealer_company_id: int
    dealer_company: Optional[DealerCompanyOut] = None
    customer_name: Optional[str] = None
    rsm_name: Optional[str] = None
    product_model_id: int
    product_model: Optional[ProductModelOut] = None
    machine_type: Optional[str] = None
    nc_code: Optional[str] = None
    detail_spec: Optional[str] = None
    qty: int
    currency: str
    unit_price: float
    total_price: float
    promo_ref_no: Optional[str] = None
    project_group_code: Optional[str] = None
    project_potential_qty: Optional[int] = None
    remarks: Optional[str] = None
    converted_at: Optional[datetime] = None
    created_at: datetime
    updated_at: Optional[datetime] = None
    converted_orders: List[InquiryConvertedOrderSummary] = []
    model_config = ConfigDict(from_attributes=True)


class InquiryConvertNewOrderSpec(BaseModel):
    reference_no: str
    serial_number: Optional[str] = None
    destination_port: Optional[str] = None
    incoterms: Optional[str] = None
    dealer_order_no: Optional[str] = None
    packing_date: Optional[str] = None
    remark: Optional[str] = None


class InquiryConvertToOrderRequest(BaseModel):
    """
    원클릭 발주 전환 요청 DTO
    - conversion_mode == 'NEW_A_ORDER': 본사 신규 A주문 (qty 대수만큼 1:N 분할 생성)
    - conversion_mode == 'EXISTING_F_STOCK': 기존 가용 법인재고/프로모션 F주문 배정
    """
    conversion_mode: Optional[str] = None  # 미지정 시 hq_order_required 기준으로 자동 결정
    new_orders: Optional[List[InquiryConvertNewOrderSpec]] = None
    base_reference_no: Optional[str] = None
    existing_order_ids: Optional[List[int]] = None
    destination_port: Optional[str] = None
    incoterms: Optional[str] = None
    dealer_order_no: Optional[str] = None
    order_month: Optional[str] = None
    delivery_request_date: Optional[str] = None
    remark: Optional[str] = None
