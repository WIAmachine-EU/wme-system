import enum
from datetime import datetime
from sqlalchemy import Column, Integer, String, ForeignKey, DateTime, Boolean, Enum, Text, JSON, Float, UniqueConstraint
from sqlalchemy.orm import relationship
from database import Base

class UserRole(str, enum.Enum):
    SCM_ADMIN = "SCM_ADMIN"
    RSM = "RSM"
    DEALER = "DEALER"

class OrderStatus(str, enum.Enum):
    CONFIRMED = "CONFIRMED"
    IN_PRODUCTION = "IN_PRODUCTION"
    SHIPPING = "SHIPPING"
    ARRIVED = "ARRIVED"
    IN_STOCK = "IN_STOCK"
    DISPATCHED = "DISPATCHED"
    SOLD = "SOLD"

class PromotionStatus(str, enum.Enum):
    AVAILABLE = "AVAILABLE"
    RESERVED = "RESERVED"
    SOLD = "SOLD"

class OrderDirection(str, enum.Enum):
    FORWARD = "FORWARD"
    BACKWARD = "BACKWARD"

class DocumentType(str, enum.Enum):
    PICKUP_SLIP = "PICKUP_SLIP"       # 창고 출고증 (Auslieferquittung)
    PACKING_LIST = "PACKING_LIST"     # 패킹리스트
    POD = "POD"                       # 인수증 (Proof of Delivery)
    CUSTOMS = "CUSTOMS"               # 통관/ATB 서류
    INVOICE = "INVOICE"               # 정산서 / 인보이스 (Invoice PDF)
    OTHER = "OTHER"

class DocumentMatchStatus(str, enum.Enum):
    AUTO_MATCHED = "AUTO_MATCHED"     # AI 추출 S/N(+모델)으로 orders 자동 매칭 완료
    NEEDS_REVIEW = "NEEDS_REVIEW"     # S/N 미인식, DB 미등록 또는 모델 불일치 (수동 검수 대기)
    CONFIRMED = "CONFIRMED"           # 관리자 검수 및 출고일/연결 확정
    REJECTED = "REJECTED"             # 무관 문서/중복 등으로 제외 처리

class InquiryStatus(str, enum.Enum):
    RECEIVED = "RECEIVED"
    QUOTATION_SENT = "QUOTATION_SENT"
    NEGOTIATING = "NEGOTIATING"
    WON_CONVERTED = "WON_CONVERTED"
    ON_HOLD = "ON_HOLD"
    LOST = "LOST"

class InquiryGrade(str, enum.Enum):
    A = "A"
    B = "B"
    C = "C"

class DealerCompany(Base):
    __tablename__ = "dealer_companies"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    country = Column(String, nullable=False)
    region = Column(String, nullable=False)
    sap_code = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    users = relationship("CustomUser", back_populates="dealer_company")
    orders = relationship("Order", foreign_keys="[Order.dealer_company_id]", back_populates="dealer_company")
    reserved_orders = relationship("Order", foreign_keys="[Order.reserved_dealer_id]", back_populates="reserved_dealer")
    reserved_promotions = relationship("PromotionInventory", foreign_keys="[PromotionInventory.reserved_dealer_id]", back_populates="reserved_dealer")
    final_buyer_promotions = relationship("PromotionInventory", foreign_keys="[PromotionInventory.final_buyer_dealer_id]", back_populates="final_buyer_dealer")

class CustomUser(Base):
    __tablename__ = "custom_users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=False, index=True, nullable=True)
    email = Column(String, unique=True, index=True, nullable=False)
    role = Column(Enum(UserRole), nullable=False)
    
    dealer_company_id = Column(Integer, ForeignKey("dealer_companies.id"), nullable=True)
    region = Column(String, nullable=True) # assigned region for RSM
    department = Column(String, nullable=True)
    password_hash = Column(String, nullable=True)
    supabase_uid = Column(String, unique=True, index=True, nullable=True) # 매핑을 위한 컬럼 추가
    is_active = Column(Boolean, default=True, nullable=False)
    anonymized_at = Column(DateTime, nullable=True)
    last_login_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    dealer_company = relationship("DealerCompany", back_populates="users")
    rsm_orders = relationship("Order", back_populates="rsm_user")
    status_changes = relationship("OrderStatusHistory", back_populates="changed_by")

    @property
    def has_password(self) -> bool:
        return bool(self.password_hash)

    @property
    def is_anonymized(self) -> bool:
        return self.anonymized_at is not None

    @property
    def onboarding_status(self) -> str:
        if self.anonymized_at is not None:
            return "ANONYMIZED"
        if self.is_active is False:
            return "INACTIVE"
        if not self.password_hash:
            return "INVITE_PENDING"
        if not self.supabase_uid:
            return "PASSKEY_PENDING"
        return "ACTIVE_AAL2"

class Shipment(Base):
    __tablename__ = "shipments"

    id = Column(Integer, primary_key=True, index=True)
    mbl_no = Column(String, unique=True, index=True, nullable=False)
    carrier = Column(String, nullable=True)
    pol = Column(String, nullable=True)
    pod = Column(String, nullable=True)
    vessel = Column(String, nullable=True)
    voyage = Column(String, nullable=True)
    
    etd = Column(DateTime, nullable=True)
    atd = Column(DateTime, nullable=True)
    eta = Column(DateTime, nullable=True)
    ata = Column(DateTime, nullable=True)
    
    trackcargo_order_id = Column(String, nullable=True)
    trackcargo_status = Column(String, nullable=True)
    trackcargo_last_sync = Column(DateTime, nullable=True)
    trackcargo_error = Column(Text, nullable=True)

    # [v3.0] TrackCargo PRO 해상 AIS 경로 및 선박 제원 필드
    vessel_name = Column(String(100), nullable=True) # Fallback 선박명 (예: ONE INTELLIGENCE, YM WELLHEAD)
    vessel_imo = Column(String(30), nullable=True) # IMO 번호
    vessel_mmsi = Column(String(30), nullable=True) # MMSI 번호
    vessel_speed_kn = Column(Float, nullable=True) # 현재 속력 (knots)
    vessel_course_deg = Column(Float, nullable=True) # 진행 방위/침로 (도 단위, 0~360)
    reported_distance_km = Column(Float, nullable=True) # 누적 이동 거리 (km, 예: 26,281 km)
    last_lat = Column(Float, nullable=True) # 최후 확인 위도 (예: 51.95)
    last_lng = Column(Float, nullable=True) # 최후 확인 경도 (예: 3.99)
    route_coordinates = Column(JSON, default=list) # Mapbox 렌더링용 [lng, lat] 배열 (704개 등)
    route_updated_at = Column(DateTime, nullable=True) # 경로 최종 동기화 시각

    created_at = Column(DateTime, default=datetime.utcnow)
    
    orders = relationship("Order", back_populates="shipment")

class ProductCategory(Base):
    __tablename__ = "product_categories"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    
    models = relationship("ProductModel", back_populates="category")

class NCCode(Base):
    __tablename__ = "nc_codes"

    id = Column(Integer, primary_key=True, index=True)
    nc_code = Column(String, unique=True, index=True, nullable=False)
    description = Column(String, nullable=False)

class IncotermCode(Base):
    __tablename__ = "incoterm_codes"

    id = Column(Integer, primary_key=True, index=True)
    incoterm_code = Column(String, unique=True, index=True, nullable=False)
    description = Column(String, nullable=False)

class PortCode(Base):
    __tablename__ = "port_codes"

    id = Column(Integer, primary_key=True, index=True)
    port_code = Column(String, unique=True, index=True, nullable=False)
    country = Column(String, nullable=False)

class ProductModel(Base):
    __tablename__ = "product_models"

    id = Column(Integer, primary_key=True, index=True)
    model_code = Column(String, unique=True, index=True, nullable=False)
    model_name = Column(String, nullable=False)
    category_id = Column(Integer, ForeignKey("product_categories.id"), nullable=False)
    base_spec = Column(Text, nullable=True)
    safety_stock_qty = Column(Integer, default=5)
    is_active = Column(Boolean, default=True)
    catalog_file = Column(String, nullable=True)
    thumbnail_file = Column(String, nullable=True)

    category = relationship("ProductCategory", back_populates="models")
    options = relationship("ProductOption", back_populates="product_model")
    orders = relationship("Order", back_populates="product_model")

class ProductOption(Base):
    __tablename__ = "product_options"

    id = Column(Integer, primary_key=True, index=True)
    product_model_id = Column(Integer, ForeignKey("product_models.id"), nullable=False)
    option_name = Column(String, nullable=False)
    is_standard = Column(Boolean, default=False)

    product_model = relationship("ProductModel", back_populates="options")

class Order(Base):
    __tablename__ = "orders"

    id = Column(Integer, primary_key=True, index=True)
    reference_no = Column(String, unique=True, index=True, nullable=False)
    serial_number = Column(String, unique=True, index=True, nullable=True)
    
    product_model_id = Column(Integer, ForeignKey("product_models.id"), nullable=False)
    dealer_company_id = Column(Integer, ForeignKey("dealer_companies.id"), nullable=False)
    rsm_user_id = Column(Integer, ForeignKey("custom_users.id"), nullable=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id"), nullable=True)
    inquiry_id = Column(Integer, ForeignKey("sales_inquiries.id", ondelete="SET NULL"), nullable=True, index=True)

    current_status = Column(Enum(OrderStatus), default=OrderStatus.CONFIRMED, nullable=False)
    current_status_changed_at = Column(DateTime, default=datetime.utcnow)
    
    etd = Column(DateTime, nullable=True)
    eta = Column(DateTime, nullable=True)
    actual_date = Column(DateTime, nullable=True)
    
    is_corporate_stock = Column(Boolean, default=False, nullable=False)
    is_timeline_completed = Column(Boolean, default=False, nullable=False)
    stock_type = Column(String, nullable=True) # AVAILABLE, RENTAL, SHOWROOM
    
    # 상세 주문 정보 (UI/UX 확장용)
    nc = Column(String, nullable=True)
    detail_spec = Column(String, nullable=True)
    so_no = Column(String, nullable=True)
    incoterms = Column(String, nullable=True)
    vessel = Column(String, nullable=True)
    warehouse = Column(String, nullable=True)
    destination_port = Column(String, nullable=True)
    price = Column(String, nullable=True) # 구매가 (Buying Price)
    sales_price = Column(String, nullable=True) # 판매가 (Sales Price)
    order_month = Column(String, nullable=True) # 주문월 (Order Month, YYYY.MM)
    sales_month = Column(String, nullable=True) # 매출월 / 인보이스월 (Invoice Month)
    customs_clearance_date = Column(DateTime, nullable=True) # 수입통관 완료 일자 (Überlassungsdatum)
    pickup_date = Column(DateTime, nullable=True) # 창고 출고/픽업 일자 (Pickup Date)
    remark = Column(Text, nullable=True)
    dealer_order_date = Column(DateTime, nullable=True)
    dealer_order_no = Column(String, nullable=True) # 딜러 주문번호 (Dealer Order No)
    delivery_request_date = Column(String, nullable=True)
    packing_date = Column(String, nullable=True) # 포장예정 (본사 Sales List PACKING: 날짜 'YYYY-MM-DD' 또는 텍스트 'packed' 등)
    rental_start_date = Column(DateTime, nullable=True)
    rental_expiry_date = Column(DateTime, nullable=True)
    last_delivery_alert_month = Column(String, nullable=True)
    rental_alert_sent = Column(Boolean, default=False, nullable=False)

    # 가용재고 예약(Reservation) 정보
    reserved_dealer_id = Column(Integer, ForeignKey("dealer_companies.id"), nullable=True)
    reservation_start_date = Column(DateTime, nullable=True)
    reservation_expiry_date = Column(DateTime, nullable=True)
    reservation_expiry_alert_sent = Column(Boolean, default=False, nullable=False)
    
    created_at = Column(DateTime, default=datetime.utcnow)

    product_model = relationship("ProductModel", back_populates="orders")
    dealer_company = relationship("DealerCompany", foreign_keys=[dealer_company_id], back_populates="orders")
    reserved_dealer = relationship("DealerCompany", foreign_keys=[reserved_dealer_id], back_populates="reserved_orders")
    rsm_user = relationship("CustomUser", back_populates="rsm_orders")
    shipment = relationship("Shipment", back_populates="orders")
    
    history = relationship("OrderStatusHistory", back_populates="order", cascade="all, delete-orphan")
    promotion = relationship("PromotionInventory", back_populates="order", uselist=False, cascade="all, delete-orphan")
    documents = relationship("OrderDocument", back_populates="order")
    inquiry = relationship("SalesInquiry", back_populates="orders")

class OrderStatusHistory(Base):
    __tablename__ = "order_status_history"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=False)
    from_status = Column(Enum(OrderStatus), nullable=False)
    to_status = Column(Enum(OrderStatus), nullable=False)
    direction = Column(Enum(OrderDirection), nullable=False) # FORWARD / BACKWARD
    changed_by_id = Column(Integer, ForeignKey("custom_users.id"), nullable=False)
    changed_at = Column(DateTime, default=datetime.utcnow)
    reason = Column(Text, nullable=True)
    snapshot = Column(JSON, nullable=True) # e.g. {"etd": "...", "eta": "..."}

    order = relationship("Order", back_populates="history")
    changed_by = relationship("CustomUser", back_populates="status_changes")

class PromotionInventory(Base):
    __tablename__ = "promotion_inventory"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=False, unique=True)
    status = Column(Enum(PromotionStatus), default=PromotionStatus.AVAILABLE, nullable=False)
    
    reserved_dealer_id = Column(Integer, ForeignKey("dealer_companies.id"), nullable=True)
    reservation_expiry = Column(DateTime, nullable=True)
    final_buyer_dealer_id = Column(Integer, ForeignKey("dealer_companies.id"), nullable=True)
    promotion_price = Column(String, nullable=True)
    expiry_alert_sent = Column(Boolean, default=False, nullable=False)
    
    created_at = Column(DateTime, default=datetime.utcnow)

    order = relationship("Order", back_populates="promotion")
    reserved_dealer = relationship("DealerCompany", foreign_keys=[reserved_dealer_id], back_populates="reserved_promotions")
    final_buyer_dealer = relationship("DealerCompany", foreign_keys=[final_buyer_dealer_id], back_populates="final_buyer_promotions")

class EmailNotificationConfig(Base):
    __tablename__ = "email_notification_configs"

    id = Column(Integer, primary_key=True, index=True)
    stage = Column(String, nullable=False) # ETD_IMMEDIATE, SHIPPING_INTERVAL, HAMBURG_ARRIVAL, HAMBURG_WAREHOUSE_COMPLETE, DELIVERY_DUE_ALERT, PROMOTION_EXPIRY_ALERT, RENTAL_EXPIRY_ALERT
    interval_days = Column(Integer, nullable=True) # e.g. 10 for SHIPPING_INTERVAL, 1 for D-1, 7 for D-7
    is_active = Column(Boolean, default=True, nullable=False)
    email_template = Column(Text, nullable=True)

class BusinessPlan(Base):
    __tablename__ = "business_plans"

    id = Column(Integer, primary_key=True, index=True)
    year = Column(Integer, nullable=False, index=True)
    month = Column(String, nullable=False) # "1월", "2월", ...
    
    plan_eur = Column(Float, nullable=True)
    plan_krw = Column(Float, nullable=True)
    plan_qty = Column(Integer, nullable=True)
    
    act_eur = Column(Float, nullable=True)
    act_krw = Column(Float, nullable=True)
    act_qty = Column(Integer, nullable=True)
    
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

CARGO_SOURCE_PDF_RECEIPT = "PDF_RECEIPT"
CARGO_SOURCE_EXCEL_BULK = "EXCEL_BULK"


class CargoDetail(Base):
    __tablename__ = "cargo_details"

    id = Column(Integer, primary_key=True, index=True)
    serial_number = Column(String, index=True, nullable=False)
    item = Column(String, nullable=True) # MACHINE or CC
    qty = Column(Integer, default=1)
    box_no = Column(String, nullable=True) # 1/2 or 2/2
    dimensions = Column(String, nullable=True)
    net_weight = Column(String, nullable=True)
    gross_weight = Column(String, nullable=True)
    cbm = Column(String, nullable=True)
    packages_count = Column(Integer, nullable=True)
    # 등록 출처: 'PDF_RECEIPT' (창고 입고증 PDF - 자동 입고 전환 트리거) vs 'EXCEL_BULK' (화물정보 엑셀 대량 업로드 - 순수 제원 등록 전용)
    source = Column(String, nullable=True, default=CARGO_SOURCE_PDF_RECEIPT)

class OrderDocument(Base):
    __tablename__ = "order_documents"

    id = Column(Integer, primary_key=True, index=True)
    # 미매칭 문서도 유실 없이 보관하기 위해 nullable=True 허용
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="SET NULL"), nullable=True, index=True)
    doc_type = Column(Enum(DocumentType), default=DocumentType.PICKUP_SLIP, nullable=False)
    match_status = Column(Enum(DocumentMatchStatus), default=DocumentMatchStatus.NEEDS_REVIEW, nullable=False, index=True)

    # R2 스토리지 메타데이터
    storage_key = Column(String, nullable=False, index=True)
    original_filename = Column(String, nullable=False)
    display_filename = Column(String, nullable=True)  # 예: Deliverynote_L5100L_G1112-0028_2026-11-30.pdf
    file_size = Column(Integer, nullable=True)
    mime_type = Column(String, default="application/pdf", nullable=False)
    file_sha256 = Column(String(64), nullable=True, index=True)

    # 이메일 추적 및 중복 방지(Idempotency) 메타데이터
    email_message_id = Column(String, nullable=True, index=True)
    sender_email = Column(String, nullable=True)
    email_subject = Column(String, nullable=True)

    # AI(Gemini) OCR 판독 결과 핵심 필드
    detected_serial_number = Column(String, nullable=True, index=True)
    detected_model = Column(String, nullable=True)
    detected_pickup_date = Column(DateTime, nullable=True)
    detected_warehouse = Column(String, nullable=True)  # 예: 'TCO', 'rollbo'
    document_no = Column(String, nullable=True)         # 예: TCO Auslagerung 번호 '783547'
    extracted_json = Column(JSON, nullable=True)        # 전체 OCR 추출 JSON (차량번호, 기사명, ATB번호, 중량, CBM 등)

    # 출고일/상태 적용 이력
    pickup_applied_to_order = Column(Boolean, default=False, nullable=False)
    pickup_applied_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    order = relationship("Order", back_populates="documents")


class SystemMetadata(Base):
    __tablename__ = "system_metadata"

    key = Column(String(100), primary_key=True, index=True)
    value = Column(Text, nullable=True)
    source = Column(String(120), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class ExchangeRateConfig(Base):
    __tablename__ = "exchange_rate_configs"
    __table_args__ = (
        UniqueConstraint("year", "currency", name="uq_exchange_rate_year_currency"),
    )

    id = Column(Integer, primary_key=True, index=True)
    year = Column(Integer, nullable=False, index=True)
    currency = Column(String(10), nullable=False)
    krw_rate = Column(Float, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class SalesInquiry(Base):
    __tablename__ = "sales_inquiries"

    id = Column(Integer, primary_key=True, index=True)
    inquiry_no = Column(String(40), unique=True, index=True, nullable=False)
    inquiry_yymm = Column(String(4), index=True, nullable=False)
    expected_order_yymm = Column(String(4), index=True, nullable=True)
    required_delivery_yymm = Column(String(4), nullable=True)
    expected_sales_yymm = Column(String(4), index=True, nullable=True)
    status = Column(Enum(InquiryStatus), default=InquiryStatus.RECEIVED, nullable=False, index=True)
    grade = Column(Enum(InquiryGrade), default=InquiryGrade.B, nullable=False, index=True)
    win_probability = Column(Integer, nullable=True)
    lost_reason = Column(String(100), nullable=True)

    office = Column(String(20), default="EU", nullable=False)
    dealer_company_id = Column(Integer, ForeignKey("dealer_companies.id"), nullable=False, index=True)
    customer_name = Column(String(200), nullable=True)
    rsm_user_id = Column(Integer, ForeignKey("custom_users.id"), nullable=True, index=True)
    rsm_number = Column(String(30), nullable=True)

    product_model_id = Column(Integer, ForeignKey("product_models.id"), nullable=False, index=True)
    nc_code = Column(String(50), nullable=True)
    detail_spec = Column(Text, nullable=True)

    qty = Column(Integer, default=1, nullable=False)
    currency = Column(String(10), default="EUR", nullable=False)
    unit_price = Column(Float, default=0.0, nullable=False)
    total_price = Column(Float, default=0.0, nullable=False)
    fx_rate_to_krw = Column(Float, nullable=True)
    krw_equivalent = Column(Float, default=0.0, nullable=False)

    hq_order_required = Column(Boolean, default=True, nullable=False)
    promotion_inventory_id = Column(Integer, ForeignKey("promotion_inventory.id", ondelete="SET NULL"), nullable=True)
    promo_ref_no = Column(String(50), nullable=True)
    project_group_code = Column(String(50), nullable=True, index=True)
    project_potential_qty = Column(Integer, nullable=True)
    remarks = Column(Text, nullable=True)

    created_by_id = Column(Integer, ForeignKey("custom_users.id"), nullable=False)
    converted_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    dealer_company = relationship("DealerCompany")
    product_model = relationship("ProductModel")
    rsm_user = relationship("CustomUser", foreign_keys=[rsm_user_id])
    created_by = relationship("CustomUser", foreign_keys=[created_by_id])
    promotion_inventory = relationship("PromotionInventory")
    orders = relationship("Order", back_populates="inquiry")
    history = relationship("InquiryStatusHistory", back_populates="inquiry", cascade="all, delete-orphan")


class InquiryStatusHistory(Base):
    __tablename__ = "inquiry_status_history"

    id = Column(Integer, primary_key=True, index=True)
    inquiry_id = Column(Integer, ForeignKey("sales_inquiries.id", ondelete="CASCADE"), nullable=False, index=True)
    from_status = Column(String(30), nullable=True)
    to_status = Column(String(30), nullable=False)
    from_grade = Column(String(10), nullable=True)
    to_grade = Column(String(10), nullable=True)
    changed_by_id = Column(Integer, ForeignKey("custom_users.id"), nullable=False)
    changed_at = Column(DateTime, default=datetime.utcnow)
    reason = Column(Text, nullable=True)
    snapshot = Column(JSON, nullable=True)

    inquiry = relationship("SalesInquiry", back_populates="history")
    changed_by = relationship("CustomUser")
