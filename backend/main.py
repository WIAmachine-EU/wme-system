from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import io
import logging
import re
import secrets
from typing import List, Optional
import jwt
from fastapi import FastAPI, Depends, HTTPException, status, UploadFile, File, Query, Header, Security, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import text, func, or_, and_
import pandas as pd

from database import get_db, engine, Base, SessionLocal
import models
import schemas
from auth_supabase import get_current_user_from_supabase, verify_supabase_token
from seed import init_seed
from scheduler import start_scheduler, stop_scheduler
from email_service import (
    send_etd_notification,
    send_warehouse_arrival_notification,
    send_port_arrival_notification,
    send_password_reset_email,
    send_account_invitation_email,
    ADMIN_EMAILS
)
from storage import default_storage
from utils.rate_limiter import rate_limit
from utils.mbl_utils import (
    canonicalize_mbl_no,
    cleanup_invalid_shipments,
    find_existing_shipment,
    has_explicit_scac_prefix,
    is_shipment_completed_or_arrived,
    merge_duplicate_shipments,
)
from utils.warehouse_utils import (
    EXPLICIT_EMPTY_WAREHOUSE,
    derive_warehouse_from_port,
    format_warehouse_label,
    normalize_warehouse_value,
    resolve_order_warehouse,
)
from utils.stock_utils import (
    CORPORATE_STOCK_TYPES,
    apply_invoice_sold_transition,
    clean_invoice_month,
    clear_corporate_stock_links,
    has_valid_invoice_month,
    is_confirmed_dealer_order,
    is_corporate_dealer_name,
    is_order_eligible_for_wia_stock_list,
    resolve_stock_classification,
    should_transition_to_sold_by_invoice,
)
from utils.system_timestamp import (
    get_system_last_updated,
    record_system_data_update,
    should_track_http_mutation,
)
from utils.trackcargo_arrival import (
    auto_sync_trackcargo_arrivals,
    is_trackcargo_linked_shipment,
    sync_order_with_trackcargo_shipment,
    _get_manually_rolled_back_order_ids,
    _resolve_system_actor_id,
)
from utils.order_status_sync import (
    STATUS_RANK as UNIFIED_ORDER_STATUS_RANK,
    apply_auto_order_status,
    auto_sync_timeline_orders,
    derive_auto_order_status,
    get_latest_manual_rollbacks,
    normalize_legacy_unscheduled_shipping_orders,
    warehouse_receipt_cargo_filter,
)
from utils.cargo_excel_upload import (
    cargo_detail_sort_key,
    import_cargo_details_from_excel,
)

app = FastAPI(
    title="공작기계 글로벌 SCM 재고 관리 ERP API (V5)",
    description="유럽 현지 법인 및 딜러 협업을 위한 실시간 SCM 재고/배송 추적 및 영업 분석 API",
    version="5.0.0"
)

logger = logging.getLogger(__name__)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def track_system_data_timestamp_middleware(request: Request, call_next):
    response = await call_next(request)
    try:
        if 200 <= response.status_code < 300 and should_track_http_mutation(request.method, request.url.path):
            ts_db = SessionLocal()
            try:
                record_system_data_update(ts_db, source=f"{request.method} {request.url.path}")
            finally:
                ts_db.close()
    except Exception as exc:
        logger.warning("[Timestamp] Failed to update last data timestamp: %s", exc)
    return response

import os


class _HybridPasswordContext:
    """
    표준 PBKDF2-HMAC-SHA256 / Bcrypt 암호화 해시를 지원하며,
    기존 DB의 레거시 평문 비밀번호 검증 및 자동 업그레이드와 호환되는 검증기입니다.
    """
    def hash(self, password: str) -> str:
        salt = secrets.token_hex(16)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 260000)
        return f"pbkdf2_sha256$260000${salt}${dk.hex()}"

    def verify(self, plain_password: str, hashed_password: str) -> bool:
        if not plain_password or not hashed_password:
            return False
        if hashed_password.startswith("pbkdf2_sha256$"):
            try:
                _, iterations_str, salt, stored_hex = hashed_password.split("$", 3)
                dk = hashlib.pbkdf2_hmac(
                    "sha256",
                    plain_password.encode("utf-8"),
                    salt.encode("utf-8"),
                    int(iterations_str)
                )
                return hmac.compare_digest(dk.hex(), stored_hex)
            except Exception:
                return False
        if hashed_password.startswith(("$2a$", "$2b$", "$2y$")):
            try:
                import bcrypt
                return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
            except Exception:
                pass
        return hmac.compare_digest(str(plain_password), str(hashed_password))


pwd_context = _HybridPasswordContext()
security = HTTPBearer(auto_error=False)

JWT_SECRET = os.environ.get("JWT_SECRET", "WMEINS_AAL2_PRODUCTION_SECRET_KEY")
ALGORITHM = "HS256"
FRONTEND_URL = os.environ.get("FRONTEND_URL", "https://www.wmeins.eu")


def create_jwt_token(data: dict, expires_delta: timedelta, scope: str, aal: str) -> str:
    payload = data.copy()
    payload.update({
        "scope": scope,  # "mfa_pending" 또는 "authenticated"
        "aal": aal,      # "aal1" (1단계 통과) 또는 "aal2" (2단계 패스키 통과)
        "exp": datetime.now(timezone.utc) + expires_delta,
        "iat": datetime.now(timezone.utc)
    })
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGORITHM)


def get_current_aal2_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security),
    db: Session = Depends(get_db)
) -> models.CustomUser:
    """
    [표준 프로토콜 AAL2 가드] 1단계와 2단계(패스키)를 모두 통과한 최종 토큰만 API 접근 허용
    """
    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=401, detail="인증 토큰이 제공되지 않았습니다.")
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[ALGORITHM])
        if payload.get("scope") != "authenticated" or payload.get("aal") != "aal2":
            raise HTTPException(status_code=403, detail="2단계 패스키 인증(AAL2)이 완료되지 않았습니다.")
        user_id = int(payload.get("sub"))
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="로그인 세션이 만료되었습니다. 다시 로그인해 주세요.")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="유효하지 않은 인증 토큰입니다.")

    user = db.query(models.CustomUser).filter(models.CustomUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="존재하지 않는 사용자 계정입니다.")
    if getattr(user, "anonymized_at", None) is not None:
        raise HTTPException(status_code=403, detail="GDPR 익명화 처리된 계정입니다. 접근할 수 없습니다.")
    if hasattr(user, "is_active") and user.is_active is False:
        raise HTTPException(status_code=403, detail="비활성화된 계정입니다. 시스템 관리자에게 문의하세요.")

    iat_ts = payload.get("iat")
    if iat_ts:
        try:
            token_login_dt = datetime.utcfromtimestamp(float(iat_ts))
            if user.last_login_at is None or (token_login_dt - user.last_login_at).total_seconds() > 60:
                user.last_login_at = token_login_dt
                db.commit()
        except Exception:
            db.rollback()

    return user


def _get_user_role_str(user: Optional[models.CustomUser]) -> str:
    if not user or user.role is None:
        return ""
    return (user.role.value if hasattr(user.role, "value") else str(user.role)).strip().upper()


def _is_dealer_user(user: Optional[models.CustomUser]) -> bool:
    return _get_user_role_str(user) == "DEALER"


def _require_admin_user(
    current_user: models.CustomUser = Depends(get_current_aal2_user)
) -> models.CustomUser:
    if _get_user_role_str(current_user) != "SCM_ADMIN":
        raise HTTPException(status_code=403, detail="관리자(SCM_ADMIN) 권한이 필요합니다.")
    return current_user


def _require_non_dealer(
    current_user: models.CustomUser = Depends(get_current_aal2_user)
) -> models.CustomUser:
    if _is_dealer_user(current_user):
        raise HTTPException(status_code=403, detail="딜러 계정으로는 해당 작업에 접근할 수 없습니다.")
    return current_user


def _serialize_shipment_with_filtered_orders(
    shipment: models.Shipment,
    filtered_orders: List[models.Order]
) -> schemas.ShipmentWithOrdersOut:
    """
    SQLAlchemy ORM 객체의 relationship(orders)을 직접 변경하지 않고
    권한 필터링된 주문만 담은 안전한 Pydantic DTO를 생성합니다.
    """
    base = schemas.ShipmentOut.model_validate(shipment)
    return schemas.ShipmentWithOrdersOut(
        **base.model_dump(),
        orders=[schemas.OrderOut.model_validate(o) for o in filtered_orders]
    )


def _mask_corporate_stock_order_for_dealer(
    order: models.Order,
    dealer_company_id: Optional[int]
) -> schemas.OrderOut:
    """
    딜러가 WIA 유럽법인 공용 가용재고(F번호)를 조회할 때,
    타 딜러사의 예약/임대/거래 상세 정보가 API 응답으로 유출되지 않도록 마스킹합니다.
    """
    dto = schemas.OrderOut.model_validate(order)
    is_own_dealer = bool(dealer_company_id and order.dealer_company_id == dealer_company_id)
    is_wme = bool(order.dealer_company and str(order.dealer_company.name or "").strip().upper() == "WME")
    updates = {}
    if not is_own_dealer and not is_wme:
        updates["dealer_company"] = None
        updates["dealer_company_id"] = None
    if order.reserved_dealer_id and order.reserved_dealer_id != dealer_company_id:
        updates["reserved_dealer"] = None
        updates["reserved_dealer_id"] = None
    if not is_own_dealer:
        updates["sales_price"] = None
        updates["dealer_order_no"] = None
        updates["rsm_user"] = None
        updates["rsm_user_id"] = None
    return dto.model_copy(update=updates) if updates else dto


def _attach_cargo_detail_flags(
    order_dtos: List[schemas.OrderOut],
    db: Session
) -> List[schemas.OrderOut]:
    """
    주문 목록의 S/N과 cargo_details 테이블을 1회 일괄 대조하여 has_cargo_detail 플래그를 설정합니다.
    """
    if not order_dtos:
        return order_dtos
    cargo_sns = {
        str(row[0]).strip().upper()
        for row in db.query(models.CargoDetail.serial_number).distinct().all()
        if row[0] and str(row[0]).strip()
    }
    if not cargo_sns:
        return order_dtos
    return [
        dto.model_copy(
            update={
                "has_cargo_detail": bool(
                    dto.serial_number and str(dto.serial_number).strip().upper() in cargo_sns
                )
            }
        )
        for dto in order_dtos
    ]


def _attach_pickup_document_flags(
    order_dtos: List[schemas.OrderOut],
    db: Session
) -> List[schemas.OrderOut]:
    """
    주문 목록의 order_id와 order_documents(PICKUP_SLIP / INVOICE) 테이블을 1회 일괄 대조하여
    [WIA 창고]·[판매목록]·[내 구매 내역]의 출고증/인보이스 요약 메타데이터를 부착합니다. (N+1 쿼리 방지)
    """
    if not order_dtos:
        return order_dtos
    order_ids = [dto.id for dto in order_dtos if dto.id is not None]
    if not order_ids:
        return order_dtos

    order_docs = (
        db.query(models.OrderDocument)
        .filter(
            models.OrderDocument.order_id.in_(order_ids),
            models.OrderDocument.doc_type.in_([
                models.DocumentType.PICKUP_SLIP,
                models.DocumentType.INVOICE,
                models.DocumentType.CUSTOMS,
            ]),
            models.OrderDocument.match_status != models.DocumentMatchStatus.REJECTED,
        )
        .order_by(models.OrderDocument.created_at.desc(), models.OrderDocument.id.desc())
        .all()
    )
    if not order_docs:
        return order_dtos

    pickup_docs_by_order: dict[int, List[models.OrderDocument]] = {}
    invoice_docs_by_order: dict[int, List[models.OrderDocument]] = {}
    customs_docs_by_order: dict[int, List[models.OrderDocument]] = {}
    for doc in order_docs:
        if doc.order_id is None:
            continue
        if doc.doc_type == models.DocumentType.PICKUP_SLIP:
            pickup_docs_by_order.setdefault(doc.order_id, []).append(doc)
        elif doc.doc_type == models.DocumentType.INVOICE:
            invoice_docs_by_order.setdefault(doc.order_id, []).append(doc)
        elif doc.doc_type == models.DocumentType.CUSTOMS:
            customs_docs_by_order.setdefault(doc.order_id, []).append(doc)

    enriched: List[schemas.OrderOut] = []
    for dto in order_dtos:
        matched_pickup_docs = pickup_docs_by_order.get(dto.id)
        matched_invoice_docs = invoice_docs_by_order.get(dto.id)
        matched_customs_docs = customs_docs_by_order.get(dto.id)
        if not matched_pickup_docs and not matched_invoice_docs and not matched_customs_docs:
            enriched.append(dto)
            continue

        updates = {}
        if matched_pickup_docs:
            # 확정/자동 반영 완료 문서를 우선 대표 문서로 선택, 없으면 가장 최신 문서 선택
            primary_doc = next(
                (
                    d
                    for d in matched_pickup_docs
                    if d.pickup_applied_to_order or d.match_status == models.DocumentMatchStatus.CONFIRMED
                ),
                matched_pickup_docs[0],
            )
            raw_doc_fname = (primary_doc.display_filename or primary_doc.original_filename or "").strip()
            if raw_doc_fname.lower().startswith("auslieferquittung_"):
                normalized_doc_fname = f"Deliverynote_{raw_doc_fname[len('Auslieferquittung_'):]}"
            elif raw_doc_fname.lower() == "auslieferquittung.pdf":
                normalized_doc_fname = "Deliverynote.pdf"
            else:
                normalized_doc_fname = raw_doc_fname or None
            updates.update(
                {
                    "has_pickup_slip": True,
                    "pickup_doc_id": primary_doc.id,
                    "pickup_doc_count": len(matched_pickup_docs),
                    "pickup_doc_date": (
                        primary_doc.detected_pickup_date.strftime("%Y-%m-%d")
                        if primary_doc.detected_pickup_date
                        else None
                    ),
                    "pickup_doc_warehouse": primary_doc.detected_warehouse,
                    "pickup_doc_filename": normalized_doc_fname,
                    "pickup_doc_status": primary_doc.match_status.value if primary_doc.match_status else None,
                }
            )

        if matched_invoice_docs:
            primary_inv = matched_invoice_docs[0]
            inv_fname = (primary_inv.display_filename or primary_inv.original_filename or "").strip() or None
            updates.update(
                {
                    "has_invoice_doc": True,
                    "invoice_doc_id": primary_inv.id,
                    "invoice_doc_count": len(matched_invoice_docs),
                    "invoice_doc_filename": inv_fname,
                }
            )

        if matched_customs_docs:
            primary_cust = next(
                (
                    d
                    for d in matched_customs_docs
                    if d.pickup_applied_to_order or d.match_status == models.DocumentMatchStatus.CONFIRMED
                ),
                matched_customs_docs[0],
            )
            cust_meta = primary_cust.extracted_json if isinstance(primary_cust.extracted_json, dict) else {}
            updates.update(
                {
                    "has_customs_doc": True,
                    "customs_doc_id": primary_cust.id,
                    "customs_doc_date": (
                        primary_cust.detected_pickup_date.strftime("%Y-%m-%d")
                        if primary_cust.detected_pickup_date
                        else None
                    ),
                    "customs_doc_mrn": primary_cust.document_no or cust_meta.get("mrn"),
                    "customs_doc_office": cust_meta.get("customs_office"),
                    "customs_doc_broker": primary_cust.detected_warehouse or cust_meta.get("broker_name"),
                    "customs_doc_status": primary_cust.match_status.value if primary_cust.match_status else None,
                }
            )

        enriched.append(dto.model_copy(update=updates))
    return enriched


@app.on_event("startup")
def on_startup():
    Base.metadata.create_all(bind=engine)
    
    # --- TEST SETUP PATCH ---
    db = SessionLocal()
    try:
        # 1. Update EmailNotificationConfig SHIPPING_INTERVAL to 10
        config = db.query(models.EmailNotificationConfig).filter_by(stage="SHIPPING_INTERVAL").first()
        if config:
            config.interval_days = 10

        # Schema Migration for custom_users (add department, password_hash, supabase_uid, is_active)
        try:
            db.execute(text("ALTER TABLE custom_users ADD COLUMN department VARCHAR"))
            db.commit()
        except Exception:
            db.rollback()
            
        try:
            db.execute(text("ALTER TABLE custom_users ADD COLUMN password_hash VARCHAR"))
            db.commit()
        except Exception:
            db.rollback()
            
        try:
            db.execute(text("ALTER TABLE custom_users ADD COLUMN supabase_uid VARCHAR"))
            db.commit()
        except Exception:
            db.rollback()

        try:
            db.execute(text("ALTER TABLE custom_users ADD COLUMN is_active BOOLEAN DEFAULT TRUE"))
            db.commit()
        except Exception:
            db.rollback()

        try:
            db.execute(text("UPDATE custom_users SET is_active = TRUE WHERE is_active IS NULL"))
            db.commit()
        except Exception:
            db.rollback()

        # PostgreSQL에서 custom_users.username의 unique 제약 해제 및 nullable 허용 마이그레이션
        try:
            db.execute(text("ALTER TABLE custom_users DROP CONSTRAINT IF EXISTS custom_users_username_key"))
            db.commit()
        except Exception:
            db.rollback()

        try:
            db.execute(text("DROP INDEX IF EXISTS ix_custom_users_username"))
            db.execute(text("CREATE INDEX IF NOT EXISTS ix_custom_users_username ON custom_users (username)"))
            db.commit()
        except Exception:
            db.rollback()

        try:
            db.execute(text("ALTER TABLE custom_users ALTER COLUMN username DROP NOT NULL"))
            db.commit()
        except Exception:
            db.rollback()

        # Schema Migration for orders (add is_timeline_completed)
        try:
            db.execute(text("ALTER TABLE orders ADD COLUMN is_timeline_completed BOOLEAN DEFAULT FALSE"))
            db.commit()
        except Exception:
            db.rollback()
            
        # Schema Migration for orders (add shipment_id)
        try:
            db.execute(text("ALTER TABLE orders ADD COLUMN shipment_id INTEGER REFERENCES shipments(id)"))
            db.commit()
        except Exception:
            db.rollback()
            
        # Sync standard ProductModels (ensure newly added models such as KF4600 II, KF5600 II, F600D exist on startup)
        from import_models import sync_product_models
        try:
            _, models_added, models_updated = sync_product_models(db, overwrite_existing=False)
            if models_added or models_updated:
                logger.info(f"[Startup] Synced standard product models: added={models_added}, updated={models_updated}")
        except Exception as e:
            print("Error syncing standard product models:", e)
            db.rollback()

        # Sync standard DealerCompanies (ensure newly added dealers such as DEIBAR exist on startup)
        from import_dealers import sync_dealer_companies
        try:
            _, dealers_added, dealers_updated = sync_dealer_companies(db, overwrite_existing=False)
            if dealers_added or dealers_updated:
                logger.info(f"[Startup] Synced standard dealer companies: added={dealers_added}, updated={dealers_updated}")
        except Exception as e:
            print("Error syncing standard dealer companies:", e)
            db.rollback()

        # Run catalog and thumbnail migrations
        from update_thumbnails import run_migration
        try:
            run_migration(db)
        except Exception as e:
            print("Error running thumbnail migration:", e)
            db.rollback()

        # Schema Migrations for alerts & rental
        is_pg = "postgres" in str(engine.url)
        timestamp_type = "TIMESTAMP" if is_pg else "DATETIME"
        if_not_exists = "IF NOT EXISTS " if is_pg else ""

        # PostgreSQL Enum 확장 마이그레이션 (DocumentType.INVOICE)
        if is_pg:
            try:
                with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as pg_conn:
                    pg_conn.execute(text("ALTER TYPE documenttype ADD VALUE IF NOT EXISTS 'INVOICE'"))
            except Exception as e:
                logger.warning(f"[Startup] documenttype enum INVOICE migration notice: {e}")

        for col_def in [
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}rental_start_date {timestamp_type}",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}rental_expiry_date {timestamp_type}",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}last_delivery_alert_month VARCHAR",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}rental_alert_sent BOOLEAN DEFAULT FALSE",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}warehouse VARCHAR",
            f"ALTER TABLE promotion_inventory ADD COLUMN {if_not_exists}expiry_alert_sent BOOLEAN DEFAULT FALSE",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}reserved_dealer_id INTEGER",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}reservation_start_date {timestamp_type}",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}reservation_expiry_date {timestamp_type}",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}reservation_expiry_alert_sent BOOLEAN DEFAULT FALSE",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}sales_price VARCHAR",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}order_month VARCHAR",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}sales_month VARCHAR",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}customs_clearance_date {timestamp_type}",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}pickup_date {timestamp_type}",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}dealer_order_no VARCHAR",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}packing_date VARCHAR",
            f"ALTER TABLE orders ADD COLUMN {if_not_exists}inquiry_id INTEGER",
            f"ALTER TABLE custom_users ADD COLUMN {if_not_exists}last_login_at {timestamp_type}",
            f"ALTER TABLE custom_users ADD COLUMN {if_not_exists}anonymized_at {timestamp_type}",
            f"ALTER TABLE cargo_details ADD COLUMN {if_not_exists}source VARCHAR",
        ]:
            try:
                db.execute(text(col_def))
                db.commit()
            except Exception:
                db.rollback()

        # 이미 2단계 패스키 인증까지 완료(ACTIVE_AAL2)한 기존 계정에 대해 최근 접속일 초기 백필
        try:
            db.execute(text(
                "UPDATE custom_users SET last_login_at = created_at "
                "WHERE last_login_at IS NULL AND supabase_uid IS NOT NULL AND password_hash IS NOT NULL"
            ))
            db.commit()
        except Exception:
            db.rollback()

        # [v3.0] Schema Migration for shipments (AIS Route & Vessel Specs)
        json_type = "JSONB" if is_pg else "JSON"
        for col_def in [
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}vessel_name VARCHAR",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}vessel_imo VARCHAR",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}vessel_mmsi VARCHAR",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}vessel_speed_kn FLOAT",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}vessel_course_deg FLOAT",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}reported_distance_km FLOAT",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}last_lat FLOAT",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}last_lng FLOAT",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}route_coordinates {json_type}",
            f"ALTER TABLE shipments ADD COLUMN {if_not_exists}route_updated_at {timestamp_type}",
        ]:
            try:
                db.execute(text(col_def))
                db.commit()
            except Exception:
                db.rollback()

        # [창고 출고증 자동 수집] order_documents 인덱스 및 중복 방지 제약 보강 (SQLite / PostgreSQL 양립)
        order_doc_indexes = [
            "CREATE INDEX IF NOT EXISTS ix_order_documents_order_id ON order_documents(order_id)",
            "CREATE INDEX IF NOT EXISTS ix_order_documents_match_status ON order_documents(match_status)",
            "CREATE INDEX IF NOT EXISTS ix_order_documents_detected_sn ON order_documents(detected_serial_number)",
            "CREATE INDEX IF NOT EXISTS ix_orders_inquiry_id ON orders(inquiry_id)",
        ]
        if is_pg:
            order_doc_indexes.append(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_order_documents_msg_sha_sn "
                "ON order_documents (email_message_id, file_sha256, COALESCE(detected_serial_number, '')) "
                "WHERE email_message_id IS NOT NULL AND file_sha256 IS NOT NULL"
            )
        for idx_sql in order_doc_indexes:
            try:
                db.execute(text(idx_sql))
                db.commit()
            except Exception:
                db.rollback()

        # [창고 출고증 방식 A 자동 정리] 기존 검수 함에 대기 중인 3중 검증 통과 AUTO_MATCHED 출고증을 즉시 주문에 자동 반영
        try:
            from warehouse_inbound_router import auto_apply_pending_matched_pickup_slips
            auto_res = auto_apply_pending_matched_pickup_slips(db)
            if auto_res.get("auto_applied") or auto_res.get("moved_to_review"):
                logger.info(
                    "[Startup] Pickup slip auto-apply normalization: auto_applied=%s, moved_to_review=%s",
                    auto_res.get("auto_applied", 0),
                    auto_res.get("moved_to_review", 0),
                )
        except Exception as e:
            logger.error(f"Error auto-applying pending pickup slips: {e}")
            db.rollback()

        # Seed/update v3.0 real route and vessel data
        try:
            from route_service import seed_v3_shipment_data
            seed_v3_shipment_data(db)
        except Exception as e:
            print("Error seeding v3.0 route data:", e)
            db.rollback()

        # [INVOICE 기등록 건 SOLD('Complete') 일괄 동기화]
        # - P/O와 S/N이 모두 존재하고 INVOICE(sales_month) 값이 저장된 기존 주문을 SOLD로 정규화합니다.
        # - 픽업일(pickup_date)이 없는 선매출 건은 [WIA 창고](include_presale_warehouse=true) 목록에 계속 유지됩니다.
        try:
            invoice_candidates = (
                db.query(models.Order)
                .filter(
                    models.Order.current_status != models.OrderStatus.SOLD,
                    models.Order.sales_month.isnot(None),
                    models.Order.serial_number.isnot(None),
                )
                .all()
            )
            invoice_sold_synced = 0
            sync_now = datetime.utcnow()
            for ord_obj in invoice_candidates:
                if apply_invoice_sold_transition(ord_obj, db, changed_at=sync_now):
                    invoice_sold_synced += 1
            if invoice_sold_synced > 0:
                db.commit()
                logger.info(
                    f"[Startup] Synced {invoice_sold_synced} invoiced orders (P/O+S/N+INVOICE) to SOLD."
                )
        except Exception as e:
            logger.error(f"Error syncing invoiced orders to SOLD: {e}")
            db.rollback()

        # [무효 더미 선적(B/L='0' 등) 정리 및 레거시 미일정 배송 상태 안전 보정]
        # 반드시 auto_sync_timeline_orders 선행 실행하여 무효 선적 일정 유입을 차단합니다.
        try:
            inv_sh_res = cleanup_invalid_shipments(db)
            if inv_sh_res.get("deleted_shipments") or inv_sh_res.get("unlinked_orders"):
                logger.info(
                    "[Startup] Cleaned invalid shipments: deleted=%d, unlinked_orders=%d",
                    inv_sh_res.get("deleted_shipments", 0),
                    inv_sh_res.get("unlinked_orders", 0),
                )
        except Exception as e:
            logger.error(f"Error cleaning invalid shipments on startup: {e}")
            db.rollback()

        try:
            norm_res = normalize_legacy_unscheduled_shipping_orders(db)
            if norm_res.get("normalized"):
                logger.info(
                    "[Startup] Normalized legacy unscheduled SHIPPING orders: total=%d "
                    "(to_CONFIRMED=%d, to_IN_PRODUCTION=%d)",
                    norm_res.get("normalized", 0),
                    norm_res.get("to_confirmed", 0),
                    norm_res.get("to_in_production", 0),
                )
        except Exception as e:
            logger.error(f"Error normalizing legacy unscheduled shipping orders on startup: {e}")
            db.rollback()

        # [영업 인콰이어리 모듈] 사업계획 기준환율(2026/2027) 및 초기 샘플 25건(빈 테이블일 때만 1회) 시드
        try:
            from import_inquiries import seed_initial_inquiries_if_empty
            inq_seed_res = seed_initial_inquiries_if_empty(db)
            if inq_seed_res.get("seeded"):
                logger.info(
                    "[Startup] Seeded initial 25 sales inquiries: created=%d, EUR=%s, KRW=%s",
                    inq_seed_res.get("created_count", 0),
                    inq_seed_res.get("summary", {}).get("total_eur"),
                    inq_seed_res.get("summary", {}).get("total_krw"),
                )
        except Exception as e:
            logger.error(f"Error seeding initial sales inquiries on startup: {e}")
            db.rollback()

        # [타임라인 5단계 자동 진행상황 및 TrackCargo 도착(ARRIVED) 통합 동기화]
        try:
            tc_res = auto_sync_timeline_orders(db)
            if tc_res.get("synced") or tc_res.get("promoted"):
                logger.info(
                    "[Startup] Auto-timeline sync: checked=%d, synced=%d, promoted=%d "
                    "(IN_PRODUCTION=%d, SHIPPING=%d, ARRIVED=%d, IN_STOCK=%d)",
                    tc_res.get("checked", 0),
                    tc_res.get("synced", 0),
                    tc_res.get("promoted", 0),
                    tc_res.get("promoted_in_production", 0),
                    tc_res.get("promoted_shipping", 0),
                    tc_res.get("promoted_arrived", 0),
                    tc_res.get("promoted_in_stock", 0),
                )
        except Exception as e:
            logger.error(f"Error syncing auto-timeline statuses on startup: {e}")
            db.rollback()

        # [창고 위치(warehouse) 정규화 및 오염 데이터(선박명·숫자 '1'·비창고 항구명) 자동 정화]
        # - 기존 'SET warehouse = vessel' 마이그레이션 및 헤더 밀림 엑셀 업로드로 유입된 비유효 값을 정리합니다.
        # - IN_STOCK/출고 주문은 도착항(Hamburg/Istanbul/Rotterdam) 기준으로 공식 창고를 자동 매핑하며,
        #   그 외 항구(Barcelona, Le Havre 등)는 공란(화면 표기 '-')으로 유지합니다.
        # - 관리자가 수동 설정한 공식 창고(Hamburg/Istanbul/Rotterdam/Russelsheim) 및 명시적 '-'는 보존합니다.
        try:
            shipment_pod_map = {
                sid: pod
                for sid, pod in db.query(models.Shipment.id, models.Shipment.pod).all()
                if pod
            }
            all_orders_for_wh = db.query(models.Order).all()
            wh_changed = 0
            for ord_obj in all_orders_for_wh:
                normalized_wh = normalize_warehouse_value(ord_obj.warehouse)
                if normalized_wh is not None:
                    target_wh = normalized_wh
                elif ord_obj.current_status in (
                    models.OrderStatus.IN_STOCK,
                    models.OrderStatus.DISPATCHED,
                    models.OrderStatus.SOLD,
                ):
                    fallback_pod = shipment_pod_map.get(ord_obj.shipment_id) if ord_obj.shipment_id else None
                    target_wh = (
                        derive_warehouse_from_port(ord_obj.destination_port)
                        or derive_warehouse_from_port(fallback_pod)
                    )
                else:
                    # 아직 입고 전 주문의 오염된 warehouse(선박명·숫자 등)만 제거하고 공란 유지
                    target_wh = None

                if ord_obj.warehouse != target_wh:
                    ord_obj.warehouse = target_wh
                    wh_changed += 1
            if wh_changed > 0:
                db.commit()
                logger.info(f"[Startup] Cleaned/normalized warehouse location for {wh_changed} orders.")
        except Exception as e:
            logger.error(f"Error normalizing order warehouse locations: {e}")
            db.rollback()

        # [P/O 타입 정규화]
        # 1) A번호 주문 (딜러 구매 확정 주문): WIA 재고리스트에서 제외하고 판매목록/타임라인에서 관리
        try:
            db.execute(text(
                "UPDATE orders SET is_corporate_stock = FALSE, "
                "stock_type = CASE WHEN stock_type IS NULL OR stock_type = '' OR stock_type = 'AVAILABLE' THEN 'DEALER_ORDER' ELSE stock_type END "
                "WHERE UPPER(TRIM(reference_no)) LIKE 'A%'"
            ))
            db.execute(text(
                "DELETE FROM promotion_inventory WHERE order_id IN (SELECT id FROM orders WHERE UPPER(TRIM(reference_no)) LIKE 'A%')"
            ))
            db.commit()
        except Exception as e:
            print("Error normalizing A-orders:", e)
            db.rollback()

        # 2) F번호 주문 (유럽법인 재고 vs 딜러주문 확정) 정규화:
        #    - 딜러에게 판매/주문 완료된 F번호(DEALER_ORDER, 비-WME 딜러 + ORDER DATE + ORDER NO,
        #      SOLD/DISPATCHED, pickup_date 존재, 기존 is_corporate_stock=False 이관 건)는
        #      is_corporate_stock=FALSE, stock_type='DEALER_ORDER'로 확정하여 WIA 재고리스트/프로모션에서 제외
        #    - 순수 미판매 법인재고 중 stock_type이 비어 있는 경우에만 'AVAILABLE'로 보정
        try:
            dealers_name_by_id = {
                d.id: d.name for d in db.query(models.DealerCompany).all()
            }
            f_orders = (
                db.query(models.Order)
                .filter(func.upper(func.trim(models.Order.reference_no)).like("F%"))
                .all()
            )
            f_dealer_converted = 0
            f_corp_filled = 0
            for ord_obj in f_orders:
                dealer_name = dealers_name_by_id.get(ord_obj.dealer_company_id) if ord_obj.dealer_company_id else None
                if is_confirmed_dealer_order(
                    reference_no=ord_obj.reference_no,
                    stock_type=ord_obj.stock_type,
                    is_corporate_stock=ord_obj.is_corporate_stock,
                    dealer_name=dealer_name,
                    dealer_order_date=ord_obj.dealer_order_date,
                    dealer_order_no=ord_obj.dealer_order_no,
                    current_status=ord_obj.current_status,
                    pickup_date=ord_obj.pickup_date,
                ):
                    changed = False
                    if ord_obj.is_corporate_stock:
                        ord_obj.is_corporate_stock = False
                        changed = True
                    if (ord_obj.stock_type or "").strip().upper() != "DEALER_ORDER":
                        ord_obj.stock_type = "DEALER_ORDER"
                        changed = True
                    clear_corporate_stock_links(ord_obj, db)
                    if changed:
                        f_dealer_converted += 1
                elif (
                    ord_obj.current_status not in (models.OrderStatus.SOLD, models.OrderStatus.DISPATCHED)
                    and not (ord_obj.sales_month and str(ord_obj.sales_month).strip())
                    and ord_obj.pickup_date is None
                ):
                    st_upper = (ord_obj.stock_type or "").strip().upper()
                    if not st_upper:
                        ord_obj.stock_type = "AVAILABLE"
                        ord_obj.is_corporate_stock = True
                        f_corp_filled += 1
                    elif st_upper in CORPORATE_STOCK_TYPES and not ord_obj.is_corporate_stock:
                        ord_obj.is_corporate_stock = True
                        f_corp_filled += 1
            if f_dealer_converted or f_corp_filled:
                db.commit()
                logger.info(
                    f"[Startup] Normalized F-orders: dealer_order_confirmed={f_dealer_converted}, corp_stock_filled={f_corp_filled}"
                )
        except Exception as e:
            print("Error normalizing F-orders:", e)
            db.rollback()

        # Seed standard PortCodes (ensure newly added ports like Stavanger are always present)
        try:
            from import_ports import ports_data as standard_ports_data
            for item in standard_ports_data:
                existing_port = db.query(models.PortCode).filter(
                    func.lower(models.PortCode.port_code) == item["port_code"].lower()
                ).first()
                if not existing_port:
                    db.add(models.PortCode(port_code=item["port_code"], country=item["country"]))
                elif not existing_port.country:
                    existing_port.country = item["country"]
            db.commit()
        except Exception as e:
            print("Error seeding standard port codes:", e)
            db.rollback()

        # Deduplicate split B/L Shipments (e.g., HDMUSELE23366700 <-> SELE23366700)
        try:
            dedup_stats = merge_duplicate_shipments(db, normalize_single_mbls=True)
            if dedup_stats.get("merged_groups") or dedup_stats.get("normalized_mbls"):
                print(f"[Startup MBL Deduplication] {dedup_stats}")
        except Exception as e:
            print("Error deduplicating shipments:", e)
            db.rollback()

        # Seed new EmailNotificationConfigs
        new_configs = [
            ("DELIVERY_DUE_ALERT", None, "배송요청일 당월 마지막 주차 지연 방지 안내 (관리자)"),
            ("PROMOTION_EXPIRY_ALERT", 1, "프로모션 예약 만료 1일 전(D-1) 사전 통지 및 자동 취소 안내"),
            ("RENTAL_EXPIRY_ALERT", 7, "임대 만료 7일 전(D-7) 연장/반납 사전 공지 (관리자)")
        ]
        for stage_name, interval_d, tmpl in new_configs:
            cfg = db.query(models.EmailNotificationConfig).filter_by(stage=stage_name).first()
            if not cfg:
                db.add(models.EmailNotificationConfig(stage=stage_name, interval_days=interval_d, is_active=True, email_template=tmpl))
        db.commit()

        # Initial test rental expiry for sample data if unset
        corp_rental = db.query(models.Order).filter(models.Order.stock_type == "RENTAL").first()
        if corp_rental and not corp_rental.rental_expiry_date:
            corp_rental.rental_expiry_date = datetime.utcnow() + timedelta(days=6)
            db.commit()
            
        db.commit()
    except Exception as e:
        print("Error in startup patch:", e)
    finally:
        db.close()
    # ------------------------
    
    # 환경 변수를 통해 스케줄러 실행 여부 결정 (PaaS 환경에서 중복 실행 방지)
    if os.environ.get("RUN_SCHEDULER", "true").lower() == "true":
        start_scheduler()

@app.on_event("shutdown")
def on_shutdown():
    if os.environ.get("RUN_SCHEDULER", "true").lower() == "true":
        stop_scheduler()

# ==========================================
# 0. 초기 시드 데이터 생성 API
# ==========================================
@app.post("/api/seed", summary="시드 데이터 자동 초기화 및 생성")
def run_seed_data():
    try:
        init_seed()
        return {"status": "success", "message": "유럽 SCM 재고 관리 ERP 시드 데이터가 성공적으로 적재되었습니다."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"시드 생성 실패: {str(e)}")

# ==========================================
# 1. 마스터 데이터 조회 API (Users, Dealers, Models)
# ==========================================
def get_current_role(x_user_role: Optional[str] = Header(None)):
    if x_user_role:
        return x_user_role.upper()
    return None

@app.get("/api/dealers", response_model=List[schemas.DealerCompanyOut])
def get_dealers(db: Session = Depends(get_db)):
    dealers = db.query(models.DealerCompany).all()
    # WME를 가장 최상단으로 정렬하고, 나머지는 이름순 정렬
    return sorted(dealers, key=lambda d: (0 if d.name == 'WME' else 1, d.name))

@app.get("/api/users", response_model=List[schemas.CustomUserOut])
def get_users(
    role: Optional[models.UserRole] = None,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    query = db.query(models.CustomUser)
    if role:
        query = query.filter(models.CustomUser.role == role)
    return query.all()

def generate_invite_token(user: models.CustomUser) -> str:
    """
    password_hash가 None인 초기 상태에서 유효한 48시간 일회용 초대 토큰 생성.
    사용자가 초기 비밀번호를 설정하는 순간 password_hash가 변경되어 토큰은 자동 폐기됨.
    """
    dynamic_secret = f"{JWT_SECRET}:{user.password_hash or 'INVITE_PENDING'}"
    return jwt.encode(
        {
            "sub": str(user.id),
            "email": user.email,
            "scope": "account_invite",
            "exp": datetime.now(timezone.utc) + timedelta(hours=48)
        },
        dynamic_secret,
        algorithm=ALGORITHM
    )

@app.post("/api/users", response_model=schemas.CustomUserOut)
def create_user(
    payload: schemas.CustomUserCreate,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    email_clean = payload.email.strip().lower()
    existing = db.query(models.CustomUser).filter(
        func.lower(models.CustomUser.email) == email_clean
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="이미 등록된 이메일 주소입니다.")
    
    # 초기 비밀번호 없이(password_hash=None) 계정 레코드 생성 -> 제로터치 온보딩(초대 링크 발송)
    new_user = models.CustomUser(
        username=payload.username.strip() if payload.username and payload.username.strip() else None,
        email=email_clean,
        role=payload.role,
        dealer_company_id=payload.dealer_company_id,
        region=getattr(payload, "region", None),
        department=payload.department,
        password_hash=None,
        supabase_uid=None,
        is_active=True
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    # 48시간 유효 일회용 초대 링크 생성 및 이메일 자동 발송
    invite_token = generate_invite_token(new_user)
    invite_link = f"{FRONTEND_URL}/login?invite_token={invite_token}"
    dealer_name = new_user.dealer_company.name if new_user.dealer_company else ""
    role_str = new_user.role.value if hasattr(new_user.role, "value") else str(new_user.role)

    send_account_invitation_email(
        to_email=new_user.email,
        role=role_str,
        invite_link=invite_link,
        dealer_name=dealer_name
    )

    new_user.invite_status = "INVITE_SENT"
    new_user.message = f"{new_user.email} 주소로 초기 비밀번호 설정 초대 링크가 발송되었습니다."
    return new_user

@app.post("/api/users/{user_id}/resend-invite")
def resend_user_invitation(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    user = db.query(models.CustomUser).filter(models.CustomUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")
    if getattr(user, "anonymized_at", None) is not None:
        raise HTTPException(status_code=400, detail="GDPR 익명화가 완료된 계정에는 초대 링크를 발송할 수 없습니다.")
    if getattr(user, "is_active", True) is False:
        raise HTTPException(status_code=400, detail="비활성화된 계정에는 초대 링크를 재발송할 수 없습니다.")
    if user.password_hash is not None:
        raise HTTPException(status_code=400, detail="이미 초기 비밀번호 설정을 완료한 계정입니다.")

    invite_token = generate_invite_token(user)
    invite_link = f"{FRONTEND_URL}/login?invite_token={invite_token}"
    dealer_name = user.dealer_company.name if user.dealer_company else ""
    role_str = user.role.value if hasattr(user.role, "value") else str(user.role)

    send_account_invitation_email(
        to_email=user.email,
        role=role_str,
        invite_link=invite_link,
        dealer_name=dealer_name
    )
    return {
        "invite_status": "INVITE_SENT",
        "message": f"{user.email} 주소로 초대 링크를 재발송했습니다."
    }

@app.patch("/api/users/{user_id}", response_model=schemas.CustomUserOut)
def update_user_admin(
    user_id: int,
    payload: schemas.AdminUserUpdate,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    user = db.query(models.CustomUser).filter(models.CustomUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")
    if getattr(user, "anonymized_at", None) is not None:
        raise HTTPException(status_code=400, detail="GDPR 익명화가 완료된 계정은 수정하거나 재활성화할 수 없습니다.")
    
    if payload.username is not None:
        user.username = payload.username.strip() if payload.username else None

    if payload.email is not None and payload.email.strip().lower() != (user.email or "").strip().lower():
        email_clean = payload.email.strip().lower()
        exists = db.query(models.CustomUser).filter(
            func.lower(models.CustomUser.email) == email_clean,
            models.CustomUser.id != user_id
        ).first()
        if exists:
            raise HTTPException(status_code=400, detail="이미 사용 중인 이메일입니다.")
        user.email = email_clean

    if payload.role is not None:
        user.role = payload.role

    if payload.department is not None:
        user.department = payload.department
        
    if payload.dealer_company_id is not None:
        user.dealer_company_id = payload.dealer_company_id

    if payload.is_active is not None:
        user.is_active = payload.is_active

    if payload.reset_passkey:
        user.supabase_uid = None

    db.commit()
    db.refresh(user)
    return user

@app.post("/api/users/{user_id}/anonymize", response_model=schemas.CustomUserOut)
def anonymize_user_gdpr(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    """
    [GDPR Art. 17 / HGB § 257 / AO § 147]
    퇴사자 또는 삭제 요청 계정의 개인 식별 정보(PII)를 영구 비식별화합니다.
    상법·세법 거래 이력 보존을 위해 DB 행은 삭제하지 않으며,
    Order.rsm_user_id 및 OrderStatusHistory.changed_by_id 외래키 무결성을 100% 유지합니다.
    """
    user = db.query(models.CustomUser).filter(models.CustomUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")

    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="관리자 본인 계정은 익명화할 수 없습니다.")

    if getattr(user, "anonymized_at", None) is not None:
        raise HTTPException(status_code=400, detail="이미 GDPR 익명화가 완료된 계정입니다.")

    if _get_user_role_str(user) == "SCM_ADMIN":
        other_active_admins = db.query(models.CustomUser).filter(
            models.CustomUser.id != user.id,
            models.CustomUser.role == models.UserRole.SCM_ADMIN,
            models.CustomUser.is_active == True,
            models.CustomUser.anonymized_at.is_(None)
        ).count()
        if other_active_admins == 0:
            raise HTTPException(
                status_code=400,
                detail="시스템 내 마지막 남은 활성 관리자(SCM_ADMIN) 계정은 익명화할 수 없습니다."
            )

    user.email = f"anonymized_{user.id}@deleted.invalid"
    user.username = f"Deleted User #{user.id}"
    user.password_hash = None
    user.supabase_uid = None
    user.department = None
    user.region = None
    user.is_active = False
    user.anonymized_at = datetime.utcnow()

    db.commit()
    db.refresh(user)
    logger.info("[GDPR Anonymize] User ID %d anonymized by admin ID %d", user.id, current_user.id)
    return user

@app.delete("/api/users/{user_id}")
def delete_user_admin(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    user = db.query(models.CustomUser).filter(models.CustomUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")
    if getattr(user, "anonymized_at", None) is not None:
        raise HTTPException(status_code=400, detail="상법 거래 이력 보존을 위해 GDPR 익명화된 계정 레코드는 물리 삭제할 수 없습니다.")
    
    db.delete(user)
    db.commit()
    return {"status": "success", "message": "사용자가 삭제되었습니다."}

@app.get("/api/models", response_model=List[schemas.ProductModelOut])
def get_product_models(db: Session = Depends(get_db)):
    return db.query(models.ProductModel).order_by(models.ProductModel.model_code.asc()).all()

@app.get("/api/categories", response_model=List[schemas.ProductCategoryOut])
def get_product_categories(db: Session = Depends(get_db)):
    return db.query(models.ProductCategory).all()

@app.get("/api/system/last-updated", summary="시스템 데이터 최종 업데이트 일자 조회")
def get_system_last_updated_endpoint(
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(get_current_aal2_user),
):
    return get_system_last_updated(db)

# ==========================================
# 2. 주문 및 배송 진행 상태 추적 API
# ==========================================
@app.get("/api/master-data/nc-codes")
def get_nc_codes(db: Session = Depends(get_db)):
    codes = db.query(models.NCCode).all()
    return [{"nc_code": c.nc_code, "description": c.description} for c in codes]

@app.get("/api/master-data/incoterm-codes")
def get_incoterm_codes(db: Session = Depends(get_db)):
    codes = db.query(models.IncotermCode).all()
    return [{"incoterm_code": c.incoterm_code, "description": c.description} for c in codes]

@app.get("/api/master-data/port-codes")
def get_port_codes(db: Session = Depends(get_db)):
    codes = db.query(models.PortCode).all()
    return [{"port_code": c.port_code, "country": c.country} for c in codes]

from trackcargo_api import create_sea_tracking
from services.trackcargo_route_scheduler import get_last_sync_stats, sync_routes_every_2hours

@app.get("/api/shipments", response_model=List[schemas.ShipmentWithOrdersOut])
def get_shipments(
    dealer_id: Optional[int] = Query(None, description="DEALER 권한인 경우 본인 회사 ID에 속한 선적만 격리 조회 (Row-Level Security)"),
    include_all: bool = Query(False, description="True일 경우 도착 완료된 선적을 포함한 전체 선적 내역(업로드 이력)을 반환"),
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(get_current_aal2_user)
):
    # [RBAC 강제 격리] DEALER 역할은 쿼리 파라미터를 무시하고 토큰의 본인 dealer_company_id로 강제 고정
    if _is_dealer_user(current_user):
        if not current_user.dealer_company_id:
            return []
        dealer_id = current_user.dealer_company_id

    # [선적내역 리스트용] 전체 선적 내역 조회 모드 (업로드된 선적 이력 전체)
    if include_all:
        if dealer_id:
            # 딜러 권한인 경우 본인 회사 주문이 연결된 선적만 격리 조회 (ORM 변형 없이 DTO로 안전 직렬화)
            shipments = db.query(models.Shipment).filter(
                models.Shipment.orders.any(models.Order.dealer_company_id == dealer_id)
            ).order_by(models.Shipment.etd.desc().nullslast(), models.Shipment.id.desc()).all()
            return [
                _serialize_shipment_with_filtered_orders(
                    s,
                    [o for o in s.orders if o.dealer_company_id == dealer_id]
                )
                for s in shipments
            ]
        else:
            # 관리자 권한인 경우: 주문 매핑 여부와 무관하게 업로드된 모든 선적(Shipment)을 반환!
            shipments = db.query(models.Shipment).order_by(
                models.Shipment.etd.desc().nullslast(), 
                models.Shipment.id.desc()
            ).all()
            return shipments

    # [선적 트래킹용 기본값] 운송 중(In-Transit) 필터링
    # 도착 완료(TrackCargo Arrived/Discharged/Completed 등 또는 ATA/ETA 경과) 선적은
    # 트래킹 리스트에서 제외하며, [선적 관리 & 업로드](include_all=True) 이력에서만 조회합니다.
    now_utc = datetime.utcnow()
    if dealer_id:
        shipments = db.query(models.Shipment).filter(
            models.Shipment.orders.any(models.Order.dealer_company_id == dealer_id)
        ).order_by(models.Shipment.etd.desc().nullslast(), models.Shipment.id.desc()).all()
        active_shipments = []
        for s in shipments:
            if is_shipment_completed_or_arrived(s, now_utc):
                continue
            user_orders = [o for o in s.orders if o.dealer_company_id == dealer_id]
            active_orders = [o for o in user_orders if o.current_status in [models.OrderStatus.SHIPPING, models.OrderStatus.CONFIRMED, models.OrderStatus.IN_PRODUCTION]]
            if active_orders:
                active_shipments.append(_serialize_shipment_with_filtered_orders(s, user_orders))
        return active_shipments
    else:
        # 관리자 트래킹: 아직 도착 완료되지 않은 운송 중(In-Transit) 선적만 반환
        shipments = db.query(models.Shipment).order_by(
            models.Shipment.etd.desc().nullslast(), 
            models.Shipment.id.desc()
        ).all()
        active_shipments = []
        for s in shipments:
            if is_shipment_completed_or_arrived(s, now_utc):
                continue
            active_orders = [o for o in s.orders if o.current_status in [models.OrderStatus.SHIPPING, models.OrderStatus.CONFIRMED, models.OrderStatus.IN_PRODUCTION]]
            if active_orders or len(s.orders) == 0:
                active_shipments.append(s)
        return active_shipments

@app.get("/api/v1/tracking/sync-status", summary="2시간 주기 선박 경로 동기화 현황 및 효율 지수 조회")
def get_tracking_sync_status():
    """
    [설계 가이드 v4.0] 2시간 주기 선박 이동 경로 및 AIS 최후 위치 동기화 상태,
    대상 건수, DB 갱신 건수, Dead Tuple 방지 스킵 건수, 동기화 효율 지수(Sync Efficiency Ratio)를 조회합니다.
    """
    return get_last_sync_stats()

@app.post("/api/v1/tracking/sync-now", summary="스마트 Diff-Check 2시간 주기 동기화 수동 강제 실행 (관리자용)")
async def trigger_manual_route_sync():
    """
    [설계 가이드 v4.0] 관리자가 필요 시 즉시 스마트 Diff-Check 기반 2시간 주기 경로 동기화를 실행합니다.
    """
    result = await sync_routes_every_2hours()
    return result

@app.get("/api/v1/tracking/{mbl_no}/route-map", response_model=schemas.ShipmentRouteMapOut)
def get_shipment_route_map(
    mbl_no: str, 
    dealer_id: Optional[int] = Query(None, description="DEALER 권한 검증용 회사 ID"),
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(get_current_aal2_user)
):
    shipment = find_existing_shipment(db, mbl_no)
    if not shipment:
        raise HTTPException(status_code=404, detail="선적 정보를 찾을 수 없습니다.")
    
    # [설계 가이드 v4.0 RBAC] DEALER 권한은 토큰의 본인 dealer_company_id로 강제 검증하여 타 딜러 화물 위치 노출 차단
    if _is_dealer_user(current_user):
        if not current_user.dealer_company_id:
            raise HTTPException(status_code=403, detail="해당 선적의 화물 위치 정보에 대한 열람 권한이 없습니다.")
        dealer_id = current_user.dealer_company_id

    if dealer_id:
        has_access = any(order.dealer_company_id == dealer_id for order in shipment.orders)
        if not has_access:
            raise HTTPException(status_code=403, detail="해당 선적의 화물 위치 정보에 대한 열람 권한이 없습니다.")

    # Active vessel specs
    resolved_mbl = shipment.mbl_no or mbl_no
    vessel_name = shipment.vessel_name or shipment.vessel or ("YM WELLHEAD" if "YML" in resolved_mbl else "ONE INTELLIGENCE")
    vessel_imo = shipment.vessel_imo or ("9757527" if "YML" in resolved_mbl else "9933121")
    vessel_mmsi = shipment.vessel_mmsi or ("477085700" if "YML" in resolved_mbl else "636023310")
    speed_kn = shipment.vessel_speed_kn if shipment.vessel_speed_kn is not None else (17.5 if "YML" in resolved_mbl else 18.8)
    course_deg = shipment.vessel_course_deg if shipment.vessel_course_deg is not None else (58.0 if "YML" in resolved_mbl else 239.0)
    
    last_lat = shipment.last_lat if shipment.last_lat is not None else (51.95 if "YML" in resolved_mbl else -7.13)
    last_lng = shipment.last_lng if shipment.last_lng is not None else (3.99 if "YML" in resolved_mbl else 103.96)
    distance_km = shipment.reported_distance_km or (26281.0 if "YML" in resolved_mbl else 5610.0)
    coords = shipment.route_coordinates or []
    
    return {
        "mbl_no": shipment.mbl_no,
        "pol_code": shipment.pol or "KRPUS",
        "pod_code": shipment.pod or "DEHAM",
        "etd": shipment.etd,
        "eta": shipment.eta,
        "tracking_status": shipment.trackcargo_status or "Active",
        "active_vessel": {
            "name": vessel_name,
            "imo": vessel_imo,
            "mmsi": vessel_mmsi,
            "speed_kn": speed_kn,
            "course_deg": course_deg
        },
        "route_summary": {
            "reported_distance_km": distance_km,
            "route_points_count": len(coords),
            "last_known_position": {
                "lat": last_lat,
                "lng": last_lng
            },
            "updated_at": shipment.route_updated_at or shipment.trackcargo_last_sync or datetime.utcnow()
        },
        "route_coordinates": coords
    }


@app.post("/api/shipments/upload")
async def upload_shipments(
    rows: List[schemas.ShipmentUploadRow],
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    try:
        from trackcargo_api import (
            create_bulk_sea_tracking, 
            fetch_tracking_data, 
            get_carrier_name,
            get_scac_code,
            normalize_tracking_id
        )
        
        # 1. Group by canonical MBL (SCAC 접두사 유무·하이픈·공백 차이를 단일 B/L로 통합)
        mbl_groups = {}
        for row in rows:
            canon_mbl = canonicalize_mbl_no(row.mbl_no)
            if not canon_mbl:
                continue
            if canon_mbl not in mbl_groups:
                mbl_groups[canon_mbl] = {
                    "pol": (row.pol or "").strip() or None,
                    "pod": (row.pod or "").strip() or None,
                    "orders": []
                }
            else:
                if not mbl_groups[canon_mbl]["pol"] and row.pol and row.pol.strip():
                    mbl_groups[canon_mbl]["pol"] = row.pol.strip()
                if not mbl_groups[canon_mbl]["pod"] and row.pod and row.pod.strip():
                    mbl_groups[canon_mbl]["pod"] = row.pod.strip()
            mbl_groups[canon_mbl]["orders"].append(row)
            
        mbls_to_register = []
        shipments_dict = {}
            
        # 2. Process each MBL and find which need registration
        for mbl, data in mbl_groups.items():
            shipment = find_existing_shipment(db, mbl)
            
            # Auto-heal mock shipments and sticky mock dates
            if shipment:
                # 기존 DB 행이 SCAC 없는 형태(예: PUSF...)이고 업로드 MBL이 SCAC 포함(ONEYPUSF...)이면 표준화 승격
                if (
                    has_explicit_scac_prefix(mbl)
                    and not has_explicit_scac_prefix(shipment.mbl_no)
                    and shipment.mbl_no != mbl
                ):
                    conflict = db.query(models.Shipment).filter(models.Shipment.mbl_no == mbl).first()
                    if not conflict:
                        shipment.mbl_no = mbl
                if not shipment.carrier:
                    inferred_carrier = get_carrier_name(shipment.mbl_no)
                    if inferred_carrier:
                        shipment.carrier = inferred_carrier
                if not shipment.pol and data["pol"]:
                    shipment.pol = data["pol"]
                if not shipment.pod and data["pod"]:
                    shipment.pod = data["pod"]
                if shipment.trackcargo_order_id and shipment.trackcargo_order_id.startswith("ord_mock_"):
                    shipment.trackcargo_order_id = None
                    shipment.eta = None
                    shipment.etd = None
                # Force wipe the known mock date (Nov 8, 2026) that got stuck
                if shipment.eta and shipment.eta.year == 2026 and shipment.eta.month == 11 and shipment.eta.day == 8:
                    shipment.eta = None
                    shipment.etd = None
            
            # If shipment doesn't exist, create it
            if not shipment:
                shipment = models.Shipment(
                    mbl_no=mbl,
                    pol=data["pol"] or "KRPUS",
                    pod=data["pod"],
                    carrier=get_carrier_name(mbl)
                )
                db.add(shipment)
                db.flush() # flush to get ID if needed
                
            shipments_dict[mbl] = shipment
            
            if not shipment.trackcargo_order_id:
                mbls_to_register.append(mbl)
                
        # 3. Bulk Register to CargoTrack
        if mbls_to_register:
            bulk_results = await create_bulk_sea_tracking(mbls_to_register)
            for mbl in mbls_to_register:
                scac = get_scac_code(mbl)
                clean_id = normalize_tracking_id(mbl, scac)
                order_id = bulk_results.get(mbl) or bulk_results.get(clean_id)
                
                if order_id:
                    shipments_dict[mbl].trackcargo_order_id = order_id
                    
                    # Fetch initial tracking data immediately
                    tracking_data = await fetch_tracking_data(order_id)
                    if tracking_data and not tracking_data.get("error"):
                        if tracking_data.get("trackcargo_status"):
                            shipments_dict[mbl].trackcargo_status = tracking_data.get("trackcargo_status")
                        shipments_dict[mbl].trackcargo_last_sync = datetime.utcnow()
                        if tracking_data.get("vessel"):
                            shipments_dict[mbl].vessel = tracking_data.get("vessel")
                        if tracking_data.get("voyage"):
                            shipments_dict[mbl].voyage = tracking_data.get("voyage")
                        if tracking_data.get("etd"):
                            shipments_dict[mbl].etd = tracking_data.get("etd")
                        if tracking_data.get("eta"):
                            shipments_dict[mbl].eta = tracking_data.get("eta")
            
        # 4. Update orders (P/O 기준 매칭 및 S/N 동기화 - 대소문자/공백 유연 매칭)
        matched_count = 0
        unmatched_rows = []
        for mbl, data in mbl_groups.items():
            shipment = shipments_dict[mbl]
            for order_row in data["orders"]:
                matched_order = None
                ref_val = (order_row.reference_no or "").strip()
                sn_val = (order_row.serial_number or "").strip()

                if ref_val:
                    matched_order = db.query(models.Order).filter(
                        func.lower(func.trim(models.Order.reference_no)) == ref_val.lower()
                    ).first()
                
                if not matched_order and sn_val:
                    matched_order = db.query(models.Order).filter(
                        func.lower(func.trim(models.Order.serial_number)) == sn_val.lower()
                    ).first()
                    
                if matched_order:
                    matched_count += 1
                    matched_order.shipment_id = shipment.id
                    if matched_order.current_status not in (
                        models.OrderStatus.IN_STOCK,
                        models.OrderStatus.DISPATCHED,
                        models.OrderStatus.SOLD,
                    ):
                        if shipment.eta:
                            matched_order.actual_date = shipment.ata or shipment.eta
                            matched_order.eta = shipment.eta
                        if shipment.etd:
                            matched_order.etd = shipment.etd
                        if shipment.vessel and not matched_order.vessel:
                            matched_order.vessel = shipment.vessel
                    
                    # [핵심] P/O 기준 S/N 정보 업데이트 적용 (타 주문 S/N 중복 충돌 방지)
                    if sn_val and matched_order.serial_number != sn_val:
                        sn_conflict = db.query(models.Order).filter(
                            func.lower(func.trim(models.Order.serial_number)) == sn_val.lower(),
                            models.Order.id != matched_order.id
                        ).first()
                        if not sn_conflict:
                            matched_order.serial_number = sn_val
                        
                    # [핵심] P/O 기준 도착항(destination_port) 정보 업데이트 적용
                    if order_row.pod and order_row.pod.strip():
                        matched_order.destination_port = order_row.pod.strip()
                    elif shipment.pod and shipment.pod.strip() and not matched_order.destination_port:
                        matched_order.destination_port = shipment.pod.strip()

                    # TrackCargo 연동 선적인 경우 ETA/Actual 공유 및 ARRIVED 판정 우선 적용
                    if is_trackcargo_linked_shipment(shipment):
                        sync_order_with_trackcargo_shipment(
                            matched_order,
                            shipment,
                            db=db,
                            actor_user_id=current_user.id,
                        )

                    # 5단계 자동 진행상황 연동: ETD 또는 ETA가 존재하는 경우에만 SHIPPING(또는 ETA 경과 시 ARRIVED) 전환
                    apply_auto_order_status(
                        matched_order,
                        db=db,
                        shipment=shipment,
                        actor_user_id=current_user.id,
                        trigger_source="선적 업로드",
                        respect_manual_rollback=False,
                    )
                else:
                    unmatched_rows.append({
                        "mbl_no": shipment.mbl_no,
                        "reference_no": ref_val or None,
                        "serial_number": sn_val or None,
                    })
                    
        db.commit()
        if unmatched_rows:
            msg = (
                f"총 {len(rows)}건 중 {matched_count}건의 장비 주문이 매칭·동기화되었습니다. "
                f"(미매칭 {len(unmatched_rows)}건: DB에 일치하는 P/O 또는 S/N 없음)"
            )
        else:
            msg = f"{len(rows)}건의 선적 정보 및 S/N가 성공적으로 업로드 및 동기화되었습니다."
        return {
            "status": "success",
            "message": msg,
            "total_rows": len(rows),
            "matched_orders": matched_count,
            "unmatched_count": len(unmatched_rows),
            "unmatched_rows": unmatched_rows[:20],
            "unified_mbls": [s.mbl_no for s in shipments_dict.values()],
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/admin/shipments/deduplicate", summary="중복 분리된 동일 B/L 선적 레코드 수동 통합 (관리자용)")
def deduplicate_shipments_endpoint(
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    try:
        stats = merge_duplicate_shipments(db, normalize_single_mbls=True)
        return {"status": "success", **stats}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/orders/sync-serial-numbers")
def sync_orders_serial_numbers(
    payload: Optional[List[dict]] = None,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    """
    P/O(reference_no) 번호 기준으로 데이터베이스 내 주문(Order)의 S/N(serial_number)을 업데이트/동기화합니다.
    """
    updated_items = []
    
    # 1. 전달받은 payload 처리
    if payload:
        for item in payload:
            po = item.get("reference_no") or item.get("po") or item.get("P/O")
            sn = item.get("serial_number") or item.get("sn") or item.get("S/N")
            if po and sn:
                order = db.query(models.Order).filter(models.Order.reference_no == str(po).strip()).first()
                if order:
                    order.serial_number = str(sn).strip()
                    updated_items.append({"po": order.reference_no, "sn": order.serial_number})
                    
    # 2. 만약 payload가 없거나 추가 동기화가 필요한 경우, 기정의된 표준 선적 P/O-S/N 매핑 보장
    known_po_sn_mappings = {
        "F25-12-63": "G1737-0033",
        "A26-04-12": "G2814-0259",
        "A26-04-13": "G2814-0278",
        "F26-05-01": "G1803-0022",
        "F25-12-94": "G2815-0117",
        "F25-12-95": "G2815-0118",
        "A26-01-12": "G2814-0273",
        "A25-12-30": "G2715-0046",
        "A26-04-09": "G1753-0030",
        "A26-06-14": "G1706-0233",
        "A26-04-05": "G1706-0224",
        "A26-05-50": "G1706-0228",
        "A26-05-51": "G1721-0075",
        "F25-05-63": "G1373-0047",
        "A26-04-11": "G1721-0076"
    }
    for po, sn in known_po_sn_mappings.items():
        order = db.query(models.Order).filter(models.Order.reference_no == po).first()
        if order and (not order.serial_number or order.serial_number != sn):
            order.serial_number = sn
            updated_items.append({"po": order.reference_no, "sn": order.serial_number})

    try:
        db.commit()
        return {
            "status": "success",
            "message": f"{len(updated_items)}건의 주문 S/N 정보가 P/O 기준에 맞춰 업데이트되었습니다.",
            "updated": updated_items
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

def auto_release_expired_order_reservations(db: Session):
    """
    예약 만료일(당일 23:59:59 기준)이 경과한 가용재고(RESERVED) 장비를 확인하여 자동으로 AVAILABLE(판매가능) 상태로 롤백
    """
    now = datetime.utcnow()
    reserved_orders = db.query(models.Order).filter(
        models.Order.stock_type == "RESERVED",
        models.Order.reservation_expiry_date.isnot(None)
    ).all()
    if not reserved_orders:
        return
    released = 0
    wme_dealer = db.query(models.DealerCompany).filter(models.DealerCompany.name.ilike("WME")).first()
    for o in reserved_orders:
        expiry_eod = o.reservation_expiry_date.replace(hour=23, minute=59, second=59)
        if expiry_eod <= now:
            dealer_name = o.reserved_dealer.name if o.reserved_dealer else "Unknown"
            existing_promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.order_id == o.id).first()
            restored_type = "PROMOTION" if existing_promo else "AVAILABLE"
            logger.info(f"[가용재고 예약 자동 해제] 발주 {o.reference_no} (딜러: {dealer_name}) 만료일({o.reservation_expiry_date}) 경과 -> {restored_type} 자동 복구")
            o.stock_type = restored_type
            o.is_corporate_stock = True
            o.reserved_dealer_id = None
            o.reservation_start_date = None
            o.reservation_expiry_date = None
            o.reservation_expiry_alert_sent = False
            if existing_promo:
                existing_promo.status = models.PromotionStatus.AVAILABLE
                existing_promo.reserved_dealer_id = None
                existing_promo.reservation_expiry = None
                existing_promo.expiry_alert_sent = False
            if wme_dealer:
                o.dealer_company_id = wme_dealer.id
            released += 1
    if released > 0:
        db.commit()

@app.get("/api/orders", response_model=List[schemas.OrderOut])
def get_orders(
    dealer_id: Optional[int] = Query(None, description="DEALER 권한인 경우 본인 회사 ID만 조회"),
    rsm_id: Optional[int] = Query(None, description="RSM 권한인 경우 본인 담당 지역 주문만 조회"),
    status_filter: Optional[models.OrderStatus] = Query(None, description="상태값 필터"),
    include_presale_warehouse: bool = Query(False, description="WIA 창고 조회 시 픽업일 없는 선매출(SOLD + INVOICE) 장비 포함 여부"),
    is_corporate_stock: Optional[bool] = Query(None, description="법인 재고 여부 필터"),
    exclude_completed: bool = Query(False, description="출고/판매완료된 항목 제외 여부"),
    sales_archive: bool = Query(False, description="판매목록 조회 여부 (A번호 주문 전체 + 판매완료된 F번호 주문)"),
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(get_current_aal2_user)
):
    auto_release_expired_order_reservations(db)
    try:
        auto_sync_timeline_orders(db)
    except Exception as tc_sync_err:
        logger.warning(f"[Orders] Auto-timeline status sync skipped: {tc_sync_err}")
        db.rollback()
    is_dealer = _is_dealer_user(current_user)
    is_dealer_corp_stock_view = False

    # [RBAC 강제 격리] DEALER 권한은 토큰의 본인 dealer_company_id 기준으로 서버에서 강제 필터링
    if is_dealer:
        if is_corporate_stock is True and not sales_archive:
            # WIA 유럽법인 공용 가용재고(F번호) 조회 시 타 딜러 필터 역추적 방지
            is_dealer_corp_stock_view = True
            dealer_id = None
            rsm_id = None
        else:
            # 본인 딜러사 주문/배송현황/구매내역만 격리 조회 (클라이언트 dealer_id 파라미터 무시)
            if not current_user.dealer_company_id:
                return []
            dealer_id = current_user.dealer_company_id
            rsm_id = None

    query = db.query(models.Order).join(models.DealerCompany, models.Order.dealer_company_id == models.DealerCompany.id, isouter=True)
    if dealer_id:
        query = query.filter(models.Order.dealer_company_id == dealer_id)
    if rsm_id:
        query = query.filter(models.Order.rsm_user_id == rsm_id)
    if status_filter:
        if include_presale_warehouse and status_filter == models.OrderStatus.IN_STOCK:
            query = query.filter(
                or_(
                    models.Order.current_status == models.OrderStatus.IN_STOCK,
                    and_(
                        models.Order.current_status == models.OrderStatus.SOLD,
                        models.Order.pickup_date.is_(None),
                        models.Order.sales_month.isnot(None),
                        func.trim(models.Order.sales_month) != "",
                        func.trim(models.Order.sales_month) != "-",
                    ),
                )
            )
        else:
            query = query.filter(models.Order.current_status == status_filter)
    if sales_archive:
        query = query.filter(
            or_(
                func.upper(func.trim(models.Order.reference_no)).like("A%"),
                models.Order.current_status.in_([models.OrderStatus.DISPATCHED, models.OrderStatus.SOLD]),
                and_(
                    func.upper(func.trim(models.Order.reference_no)).like("F%"),
                    or_(
                        models.Order.is_corporate_stock == False,
                        func.upper(func.trim(models.Order.stock_type)) == "DEALER_ORDER",
                    ),
                )
            )
        )
    if exclude_completed:
        query = query.filter(
            ~models.Order.current_status.in_([models.OrderStatus.DISPATCHED, models.OrderStatus.SOLD]),
            models.Order.is_timeline_completed.isnot(True)
        )
    if is_corporate_stock is not None:
        if is_corporate_stock:
            # WIA 재고리스트는 유럽법인 가용재고(F번호) 중 딜러주문(DEALER_ORDER)/판매완료가 아닌 항목만 노출
            query = query.filter(
                func.upper(func.trim(models.Order.reference_no)).like("F%"),
                models.Order.is_corporate_stock == True,
                ~models.Order.current_status.in_([models.OrderStatus.DISPATCHED, models.OrderStatus.SOLD]),
                models.Order.pickup_date.is_(None),
                or_(
                    models.Order.stock_type.is_(None),
                    func.upper(func.trim(models.Order.stock_type)) != "DEALER_ORDER",
                ),
            )
        else:
            query = query.filter(
                or_(
                    func.upper(func.trim(models.Order.reference_no)).like("A%"),
                    models.Order.is_corporate_stock == False,
                    func.upper(func.trim(models.Order.stock_type)) == "DEALER_ORDER",
                )
            )
    orders_result = query.order_by(models.Order.id.desc()).all()
    if include_presale_warehouse and status_filter == models.OrderStatus.IN_STOCK and orders_result:
        orders_result = [
            o for o in orders_result
            if o.current_status == models.OrderStatus.IN_STOCK
            or (
                o.current_status == models.OrderStatus.SOLD
                and o.pickup_date is None
                and has_valid_invoice_month(o.sales_month)
            )
        ]
    if is_corporate_stock is True and orders_result:
        dealers_name_by_id = {
            d.id: d.name for d in db.query(models.DealerCompany).all()
        }
        orders_result = [
            o for o in orders_result
            if is_order_eligible_for_wia_stock_list(
                o,
                dealer_name_override=dealers_name_by_id.get(o.dealer_company_id) if o.dealer_company_id else None,
            )
        ]
    if is_dealer_corp_stock_view:
        order_dtos = [
            _mask_corporate_stock_order_for_dealer(o, current_user.dealer_company_id)
            for o in orders_result
        ]
    elif is_dealer:
        # 딜러 본인 주문 조회 시 WME 내부 구매가(price)는 노출 차단 (판매가 sales_price만 제공)
        order_dtos = [
            schemas.OrderOut.model_validate(o).model_copy(update={"price": None})
            for o in orders_result
        ]
    else:
        order_dtos = [schemas.OrderOut.model_validate(o) for o in orders_result]
    order_dtos = _attach_cargo_detail_flags(order_dtos, db)
    if not is_dealer_corp_stock_view:
        order_dtos = _attach_pickup_document_flags(order_dtos, db)
    return order_dtos

def _normalize_order_month(raw_val: Optional[str]) -> Optional[str]:
    """ORDER MONTH 입력값을 연도/월('YYYY.MM') 형식으로 정규화합니다. (일/날짜 제외)"""
    if raw_val is None:
        return None
    cleaned = str(raw_val).strip()
    if not cleaned or cleaned == "-":
        return None
    m = re.match(r"^(20\d{2})[-./](\d{1,2})(?:[-./]\d{1,2})?$", cleaned)
    if not m:
        raise HTTPException(
            status_code=400,
            detail="ORDER MONTH는 연도/월 형식(예: 2026-12 또는 2026.12)으로 입력해 주세요.",
        )
    year_num = int(m.group(1))
    month_num = int(m.group(2))
    if not (2000 <= year_num <= 2100 and 1 <= month_num <= 12):
        raise HTTPException(
            status_code=400,
            detail="ORDER MONTH의 연도 또는 월 범위가 올바르지 않습니다.",
        )
    return f"{year_num:04d}.{month_num:02d}"


@app.post("/api/orders", response_model=schemas.OrderOut, status_code=status.HTTP_201_CREATED)
def create_order(
    payload: schemas.OrderCreate,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    # Check if reference_no already exists
    existing = db.query(models.Order).filter(models.Order.reference_no == payload.reference_no).first()
    if existing:
        raise HTTPException(status_code=400, detail="이미 존재하는 발주번호(Reference No)입니다.")

    dealer = db.query(models.DealerCompany).filter(models.DealerCompany.id == payload.dealer_company_id).first()
    ref_clean = (payload.reference_no or "").strip().upper()
    is_corp_stock, stock_type = resolve_stock_classification(
        reference_no=ref_clean,
        existing_is_corporate_stock=payload.is_corporate_stock,
        requested_stock_type=payload.stock_type,
        dealer_name=dealer.name if dealer else None,
        dealer_order_date=payload.dealer_order_date,
        dealer_order_no=payload.dealer_order_no,
    )

    # SALES PRICE(판매가)는 딜러 주문(A발주 또는 딜러주문 확정 F발주)에 적용
    cleaned_sales_month = clean_invoice_month(payload.sales_month)
    is_invoiced_sold = should_transition_to_sold_by_invoice(
        reference_no=payload.reference_no,
        serial_number=payload.serial_number,
        sales_month=cleaned_sales_month,
    )
    if is_invoiced_sold:
        is_corp_stock = False
        stock_type = "DEALER_ORDER"
    effective_sales_price = payload.sales_price if not is_corp_stock else None
    initial_warehouse = normalize_warehouse_value(payload.warehouse)
    if is_invoiced_sold and not initial_warehouse:
        initial_warehouse = resolve_order_warehouse(
            payload.warehouse,
            payload.destination_port,
        )

    raw_packing = (payload.packing_date.strip() or None) if isinstance(payload.packing_date, str) else None
    clean_packing = None if (not raw_packing or raw_packing == "-") else raw_packing
    if is_invoiced_sold:
        initial_status = models.OrderStatus.SOLD
    else:
        initial_status, _ = derive_auto_order_status(
            existing_status=None,
            packing_date=clean_packing,
            etd=payload.etd,
            eta=payload.eta,
            preserve_existing=False,
        )

    new_order = models.Order(
        reference_no=payload.reference_no,
        serial_number=payload.serial_number,
        product_model_id=payload.product_model_id,
        dealer_company_id=payload.dealer_company_id,
        rsm_user_id=payload.rsm_user_id,
        is_corporate_stock=is_corp_stock,
        is_timeline_completed=is_invoiced_sold,
        stock_type=stock_type,
        current_status=initial_status,
        etd=payload.etd,
        eta=payload.eta,
        nc=payload.nc,
        incoterms=payload.incoterms,
        destination_port=payload.destination_port,
        warehouse=initial_warehouse,
        detail_spec=payload.detail_spec,
        price=payload.price,
        sales_price=effective_sales_price,
        order_month=_normalize_order_month(payload.order_month),
        sales_month=cleaned_sales_month,
        dealer_order_date=payload.dealer_order_date,
        dealer_order_no=payload.dealer_order_no,
        delivery_request_date=payload.delivery_request_date,
        packing_date=clean_packing
    )
    db.add(new_order)
    db.commit()
    db.refresh(new_order)
    return new_order

@app.patch("/api/orders/{order_id}", response_model=schemas.OrderOut)
def update_order_info(
    order_id: int,
    payload: schemas.OrderUpdate,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    order = db.query(models.Order).filter(models.Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="해당 발주 건을 찾을 수 없습니다.")

    prev_packing_date = order.packing_date
    prev_etd = order.etd
    prev_eta = order.eta
    prev_serial_number = order.serial_number
    
    if payload.serial_number is not None:
        # Check if S/N already exists for another order
        if payload.serial_number.strip() != "":
            existing_sn = db.query(models.Order).filter(
                models.Order.serial_number == payload.serial_number,
                models.Order.id != order_id
            ).first()
            if existing_sn:
                raise HTTPException(status_code=400, detail="이미 존재하는 시리얼 번호(S/N)입니다.")
        order.serial_number = payload.serial_number or None

    if payload.product_model_id is not None:
        model = db.query(models.ProductModel).filter(models.ProductModel.id == payload.product_model_id).first()
        if not model:
            raise HTTPException(status_code=404, detail="유효하지 않은 모델입니다.")
        order.product_model_id = payload.product_model_id

    if payload.is_timeline_completed is not None:
        order.is_timeline_completed = payload.is_timeline_completed

    prev_stock_type = (order.stock_type or "").strip().upper()
    req_stock_type_upper = (payload.stock_type or "").strip().upper() if payload.stock_type is not None else ""
    manual_corp_stock_override = bool(
        payload.stock_type is not None
        and req_stock_type_upper in CORPORATE_STOCK_TYPES
        and req_stock_type_upper != prev_stock_type
    )

    if payload.stock_type is not None:
        order.stock_type = payload.stock_type
        if req_stock_type_upper in CORPORATE_STOCK_TYPES:
            order.is_corporate_stock = True
            if (
                prev_stock_type == "RENTAL"
                and req_stock_type_upper in ("AVAILABLE", "SHOWROOM", "PROMOTION")
                and payload.dealer_company_id is None
            ):
                wme_dealer = (
                    db.query(models.DealerCompany)
                    .filter(func.upper(func.trim(models.DealerCompany.name)) == "WME")
                    .first()
                )
                if wme_dealer:
                    order.dealer_company_id = wme_dealer.id
        elif req_stock_type_upper == "DEALER_ORDER":
            order.is_corporate_stock = False

        existing_promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.order_id == order.id).first()
        if req_stock_type_upper == "PROMOTION":
            if not existing_promo:
                new_promo = models.PromotionInventory(order_id=order.id, status=models.PromotionStatus.AVAILABLE)
                db.add(new_promo)
            else:
                existing_promo.status = models.PromotionStatus.AVAILABLE
                existing_promo.reserved_dealer_id = None
                existing_promo.reservation_expiry = None
                existing_promo.final_buyer_dealer_id = None
                existing_promo.expiry_alert_sent = False
        elif req_stock_type_upper != "RESERVED":
            if existing_promo:
                db.delete(existing_promo)

    if payload.reference_no is not None:
        order.reference_no = payload.reference_no
        ref_clean = (payload.reference_no or "").strip().upper()
        if ref_clean.startswith("A"):
            order.is_corporate_stock = False
            order.stock_type = "DEALER_ORDER"
    if payload.dealer_company_id is not None:
        dealer = db.query(models.DealerCompany).filter(models.DealerCompany.id == payload.dealer_company_id).first()
        if not dealer:
            raise HTTPException(status_code=404, detail="유효하지 않은 딜러입니다.")
        order.dealer_company_id = payload.dealer_company_id
    if payload.destination_port is not None:
        order.destination_port = payload.destination_port
    if payload.price is not None:
        order.price = payload.price

    if payload.nc is not None:
        order.nc = payload.nc
    if payload.detail_spec is not None:
        order.detail_spec = payload.detail_spec
    if payload.so_no is not None:
        order.so_no = payload.so_no
    if payload.incoterms is not None:
        order.incoterms = payload.incoterms
    if payload.vessel is not None:
        order.vessel = payload.vessel
    if hasattr(payload, 'warehouse') and payload.warehouse is not None:
        raw_wh = payload.warehouse.strip()
        if raw_wh == "" or raw_wh == EXPLICIT_EMPTY_WAREHOUSE:
            order.warehouse = EXPLICIT_EMPTY_WAREHOUSE
        else:
            normalized_wh = normalize_warehouse_value(raw_wh)
            if normalized_wh is None:
                raise HTTPException(
                    status_code=400,
                    detail="유효하지 않은 창고 위치입니다. (-, Hamburg, Istanbul, Rotterdam, Russelsheim 중 선택해 주세요.)",
                )
            order.warehouse = normalized_wh
    if payload.remark is not None:
        order.remark = payload.remark
    if "sales_price" in payload.model_fields_set:
        order.sales_price = payload.sales_price
    if "order_month" in payload.model_fields_set:
        order.order_month = _normalize_order_month(payload.order_month)
    if "sales_month" in payload.model_fields_set:
        order.sales_month = clean_invoice_month(payload.sales_month)
    if "customs_clearance_date" in payload.model_fields_set:
        order.customs_clearance_date = payload.customs_clearance_date
    if "pickup_date" in payload.model_fields_set:
        order.pickup_date = payload.pickup_date
        if payload.pickup_date is not None:
            if order.current_status != models.OrderStatus.SOLD:
                order.current_status = models.OrderStatus.SOLD
                order.current_status_changed_at = datetime.utcnow()
            order.is_timeline_completed = True
            order.is_corporate_stock = False
            order.stock_type = "DEALER_ORDER"
            clear_corporate_stock_links(order, db)

    # [판매목록] P/O + S/N 보유 건에 INVOICE(sales_month) 저장 시 DB OrderStatus -> SOLD('Complete') 자동 전환
    apply_invoice_sold_transition(
        order,
        db,
        changed_by_id=current_user.id,
        reason="[판매목록] INVOICE 저장에 따른 판매 완료(SOLD) 자동 전환",
    )
    if "dealer_order_date" in payload.model_fields_set:
        order.dealer_order_date = payload.dealer_order_date
    elif hasattr(payload, 'dealer_order_date') and payload.dealer_order_date is not None:
        order.dealer_order_date = payload.dealer_order_date
    if "dealer_order_no" in payload.model_fields_set:
        order.dealer_order_no = payload.dealer_order_no
    elif hasattr(payload, 'dealer_order_no') and payload.dealer_order_no is not None:
        order.dealer_order_no = payload.dealer_order_no
    if "delivery_request_date" in payload.model_fields_set:
        order.delivery_request_date = payload.delivery_request_date
    elif hasattr(payload, 'delivery_request_date') and payload.delivery_request_date is not None:
        order.delivery_request_date = payload.delivery_request_date
    if "packing_date" in payload.model_fields_set:
        raw_pack = (payload.packing_date or "").strip() if payload.packing_date is not None else ""
        order.packing_date = raw_pack if raw_pack and raw_pack != "-" else None
    elif hasattr(payload, 'packing_date') and payload.packing_date is not None:
        raw_pack = payload.packing_date.strip()
        order.packing_date = raw_pack if raw_pack and raw_pack != "-" else None
    if hasattr(payload, 'rental_start_date') and payload.rental_start_date is not None:
        order.rental_start_date = payload.rental_start_date
    if hasattr(payload, 'rental_expiry_date') and payload.rental_expiry_date is not None:
        order.rental_expiry_date = payload.rental_expiry_date
        order.rental_alert_sent = False
    if payload.stock_type is not None and payload.stock_type != "RESERVED":
        order.reserved_dealer_id = None
        order.reservation_start_date = None
        order.reservation_expiry_date = None
        order.reservation_expiry_alert_sent = False
    if "reserved_dealer_id" in payload.model_fields_set:
        if payload.reserved_dealer_id is not None:
            r_dealer = db.query(models.DealerCompany).filter(models.DealerCompany.id == payload.reserved_dealer_id).first()
            if not r_dealer:
                raise HTTPException(status_code=404, detail="유효하지 않은 예약 딜러입니다.")
        order.reserved_dealer_id = payload.reserved_dealer_id
    if "reservation_start_date" in payload.model_fields_set:
        order.reservation_start_date = payload.reservation_start_date
    if "reservation_expiry_date" in payload.model_fields_set:
        order.reservation_expiry_date = payload.reservation_expiry_date
        order.reservation_expiry_alert_sent = False
    if "etd" in payload.model_fields_set:
        order.etd = payload.etd
    if "eta" in payload.model_fields_set:
        order.eta = payload.eta

    # [타임라인 5단계 진행상황 자동 연동] 포장예정 / ETD / ETA / 입고증(CargoDetail) 기준 자동 승격
    if order.current_status not in (
        models.OrderStatus.IN_STOCK,
        models.OrderStatus.DISPATCHED,
        models.OrderStatus.SOLD,
    ):
        schedule_or_sn_changed = (
            order.packing_date != prev_packing_date
            or order.etd != prev_etd
            or order.eta != prev_eta
            or order.serial_number != prev_serial_number
        )
        has_receipt = False
        if order.serial_number and str(order.serial_number).strip():
            has_receipt = (
                db.query(models.CargoDetail.id)
                .filter(
                    func.upper(func.trim(models.CargoDetail.serial_number))
                    == str(order.serial_number).strip().upper(),
                    warehouse_receipt_cargo_filter(),
                )
                .first()
                is not None
            )
        apply_auto_order_status(
            order,
            db=db,
            shipment=order.shipment,
            has_warehouse_receipt=has_receipt,
            actor_user_id=current_user.id,
            trigger_source="장비 정보 수정",
            respect_manual_rollback=(not schedule_or_sn_changed),
        )

    # 딜러주문 확정 자동 동기화 (관리자가 명시적으로 법인재고 상태로 수동 전환한 경우 제외)
    if not manual_corp_stock_override:
        eff_dealer = (
            db.query(models.DealerCompany).filter(models.DealerCompany.id == order.dealer_company_id).first()
            if order.dealer_company_id
            else None
        )
        if is_confirmed_dealer_order(
            reference_no=order.reference_no,
            stock_type=order.stock_type,
            is_corporate_stock=order.is_corporate_stock,
            dealer_name=eff_dealer.name if eff_dealer else None,
            dealer_order_date=order.dealer_order_date,
            dealer_order_no=order.dealer_order_no,
            current_status=order.current_status,
            pickup_date=order.pickup_date,
        ):
            order.is_corporate_stock = False
            order.stock_type = "DEALER_ORDER"
            clear_corporate_stock_links(order, db)

    db.commit()
    db.refresh(order)
    return order

@app.patch("/api/orders/{order_id}/status", response_model=schemas.OrderOut)
def update_order_status(
    order_id: int,
    payload: schemas.OrderStatusUpdate,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    order = db.query(models.Order).filter(models.Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="해당 발주 건을 찾을 수 없습니다.")

    # 출고 처리(DISPATCHED / SOLD 전환)는 관리자(SCM_ADMIN) 권한만 허용
    if payload.to_status in (models.OrderStatus.DISPATCHED, models.OrderStatus.SOLD) and _get_user_role_str(current_user) != "SCM_ADMIN":
        raise HTTPException(status_code=403, detail="출고 처리는 관리자(SCM_ADMIN) 권한만 사용할 수 있습니다.")
    
    # 역방향 제어 시 사유(reason) 필수
    if payload.direction == models.OrderDirection.BACKWARD and not payload.reason:
        raise HTTPException(status_code=400, detail="역방향 상태 변경 시 사유(reason)는 필수입니다.")

    from_status = order.current_status
    
    # 1. 상태 업데이트
    order.current_status = payload.to_status
    order.current_status_changed_at = datetime.utcnow()

    # 입고(IN_STOCK) 전환 시 창고 위치 정규화 및 도착항(Hamburg/Istanbul/Rotterdam) 자동 매핑
    if payload.to_status == models.OrderStatus.IN_STOCK:
        fallback_pod = order.shipment.pod if order.shipment else None
        order.warehouse = resolve_order_warehouse(
            order.warehouse,
            order.destination_port,
            fallback_port=fallback_pod,
        )
    
    # 판매완료(SOLD) 전환 시 출고/픽업 및 매출월 기본값 보정 (선매출이 아닌 일반 출고완료인 경우)
    if payload.to_status == models.OrderStatus.SOLD:
        if not order.pickup_date:
            order.pickup_date = datetime.utcnow()
        if not order.sales_month:
            order.sales_month = datetime.utcnow().strftime("%Y.%m")
        order.is_timeline_completed = True
        order.is_corporate_stock = False
        order.stock_type = "DEALER_ORDER"
        clear_corporate_stock_links(order, db)
    
    if payload.eta:
        order.eta = payload.eta
    if payload.etd:
        order.etd = payload.etd
        
    # Trigger Notifications based on status change
    if payload.direction == models.OrderDirection.FORWARD:
        def get_notification_recipients(order_obj):
            recipients = [e.strip() for e in ADMIN_EMAILS.split(";") if e.strip()]
            if order_obj.dealer_company_id:
                dealers = db.query(models.CustomUser).filter(
                    models.CustomUser.dealer_company_id == order_obj.dealer_company_id,
                    models.CustomUser.role == models.UserRole.DEALER
                ).all()
                dealer_emails = [d.email for d in dealers if d.email and "@example.com" not in d.email]
                recipients.extend(dealer_emails)
            return "; ".join(dict.fromkeys(recipients))

        if payload.to_status == models.OrderStatus.SHIPPING:
            # ETD notification (ETD_IMMEDIATE 엔진 활성화 확인)
            etd_cfg = db.query(models.EmailNotificationConfig).filter_by(stage="ETD_IMMEDIATE").first()
            if etd_cfg and not etd_cfg.is_active:
                logger.info(f"[알림 건너뜀] ETD_IMMEDIATE 알림 엔진이 비활성화(OFF) 상태입니다. (Order {order.reference_no})")
            else:
                etd_str = order.etd.strftime('%Y-%m-%d') if order.etd else "미정"
                eta_str = order.eta.strftime('%Y-%m-%d') if order.eta else "미정"
                to_email = get_notification_recipients(order)
                send_etd_notification(to_email, order.reference_no, etd_str, eta_str)
            
        elif payload.to_status == models.OrderStatus.ARRIVED:
            # Port arrival notification (HAMBURG_ARRIVAL 엔진 활성화 확인)
            arrival_cfg = db.query(models.EmailNotificationConfig).filter_by(stage="HAMBURG_ARRIVAL").first()
            if arrival_cfg and not arrival_cfg.is_active:
                logger.info(f"[알림 건너뜀] HAMBURG_ARRIVAL 알림 엔진이 비활성화(OFF) 상태입니다. (Order {order.reference_no})")
            else:
                to_email = get_notification_recipients(order)
                send_port_arrival_notification(to_email, order.reference_no)
            
        elif payload.to_status == models.OrderStatus.IN_STOCK:
            # Warehouse arrival notification (HAMBURG_WAREHOUSE_COMPLETE 엔진 활성화 확인)
            wh_cfg = db.query(models.EmailNotificationConfig).filter_by(stage="HAMBURG_WAREHOUSE_COMPLETE").first()
            if wh_cfg and not wh_cfg.is_active:
                logger.info(f"[알림 건너뜀] HAMBURG_WAREHOUSE_COMPLETE 알림 엔진이 비활성화(OFF) 상태입니다. (Order {order.reference_no})")
            else:
                to_email = get_notification_recipients(order)
                send_warehouse_arrival_notification(to_email, order.reference_no, order.stock_type)

    # 2. 역방향(BACKWARD) 부작용(Side Effect) 처리
    if payload.direction == models.OrderDirection.BACKWARD:
        # 예: IN_STOCK -> ARRIVED 일 경우 가용재고 취소 로직 등 필요시 작성
        pass

    # 3. 이력(History) 테이블 기록 생성
    history = models.OrderStatusHistory(
        order_id=order.id,
        from_status=from_status,
        to_status=payload.to_status,
        direction=payload.direction,
        changed_by_id=payload.changed_by_id,
        reason=payload.reason,
        snapshot={
            "etd": order.etd.isoformat() if order.etd else None,
            "eta": order.eta.isoformat() if order.eta else None
        }
    )
    db.add(history)
    
    db.commit()
    db.refresh(order)
    return order

@app.get("/api/orders/{order_id}/history", response_model=List[schemas.OrderStatusHistoryOut])
def get_order_history(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(get_current_aal2_user)
):
    order = db.query(models.Order).filter(models.Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="해당 발주 건을 찾을 수 없습니다.")
    if _is_dealer_user(current_user) and (not current_user.dealer_company_id or order.dealer_company_id != current_user.dealer_company_id):
        raise HTTPException(status_code=403, detail="본인 딜러사 소속 주문의 이력만 조회할 수 있습니다.")
    return db.query(models.OrderStatusHistory).filter(models.OrderStatusHistory.order_id == order_id).order_by(models.OrderStatusHistory.changed_at.desc()).all()


def _parse_iso_ymd(date_str: str, field_label: str) -> datetime:
    cleaned = (date_str or "").strip()
    try:
        return datetime.strptime(cleaned[:10], "%Y-%m-%d")
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail=f"{field_label} 날짜 형식이 올바르지 않습니다 (YYYY-MM-DD 형식 필요): {date_str}"
        )


def _classify_order_prefix(reference_no: Optional[str]) -> str:
    ref_clean = (reference_no or "").strip().upper()
    if ref_clean.startswith("A"):
        return "A"
    if ref_clean.startswith("F"):
        return "F"
    return "OTHER"


@app.post("/api/orders/bulk-in-stock/preview")
def preview_bulk_in_stock_transition(
    payload: schemas.BulkInStockPreviewRequest,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    """
    [관리자 전용 Dry-Run] 기준 ETA 날짜 이전(ETA < eta_before)의 미입고 주문 목록을 조회합니다.
    DB를 변경하지 않으며, A/F 주문 구분 및 주의 항목(매출월·출고일·창고 미기입·장기 에이징)을 반환합니다.
    """
    eta_cutoff = _parse_iso_ymd(payload.eta_before, "기준 ETA")
    etd_cutoff = _parse_iso_ymd(payload.etd_before, "기준 ETD") if (payload.etd_before and payload.etd_before.strip()) else None
    prefix_filter = (payload.order_prefix or "ALL").strip().upper()
    if prefix_filter not in ("ALL", "A", "F"):
        raise HTTPException(status_code=400, detail="order_prefix는 ALL, A, F 중 하나여야 합니다.")

    pre_stock_statuses = {
        models.OrderStatus.CONFIRMED,
        models.OrderStatus.IN_PRODUCTION,
        models.OrderStatus.SHIPPING,
        models.OrderStatus.ARRIVED,
    }

    now = datetime.utcnow()
    all_orders = db.query(models.Order).order_by(models.Order.eta.asc(), models.Order.id.desc()).all()

    matched_rows = []
    a_count = 0
    f_count = 0
    other_count = 0
    by_status = {s.value: 0 for s in pre_stock_statuses}
    excluded_sold_dispatched = 0
    excluded_already_in_stock = 0
    warning_count = 0

    for order in all_orders:
        effective_eta = order.eta or (order.shipment.eta if order.shipment else None)
        if effective_eta is None:
            continue
        if effective_eta >= eta_cutoff:
            continue

        effective_etd = order.etd or (order.shipment.etd if order.shipment else None)
        if etd_cutoff is not None:
            if effective_etd is None or effective_etd >= etd_cutoff:
                continue

        order_type = _classify_order_prefix(order.reference_no)
        if prefix_filter != "ALL" and order_type != prefix_filter:
            continue

        if order.current_status in (models.OrderStatus.SOLD, models.OrderStatus.DISPATCHED):
            excluded_sold_dispatched += 1
            continue
        if order.current_status == models.OrderStatus.IN_STOCK:
            excluded_already_in_stock += 1
            continue
        if order.current_status not in pre_stock_statuses:
            continue
        if payload.only_active_timeline and order.is_timeline_completed is True:
            continue

        warnings = []
        recommended_selected = True

        if order.pickup_date is not None:
            warnings.append(
                f"출고일({order.pickup_date.strftime('%Y-%m-%d')}) 기등록 — 이미 출고된 건인지 확인 필요"
            )
            recommended_selected = False

        if order.sales_month:
            warnings.append(
                f"매출월({order.sales_month}) 기등록 — 이미 출고(SOLD) 완료 여부 확인 권장"
            )

        fallback_pod = order.shipment.pod if order.shipment else None
        effective_wh = resolve_order_warehouse(order.warehouse, order.destination_port, fallback_port=fallback_pod)
        if not effective_wh or effective_wh == EXPLICIT_EMPTY_WAREHOUSE:
            warnings.append("창고 위치 미지정 — WIA 창고에 '-'로 표시되며 추후 수동 설정 필요")

        aging_days = None
        if effective_etd is not None:
            aging_days = max(0, (now - effective_etd).days)
            if aging_days > 360:
                warnings.append(f"ETD 기준 {aging_days}일 경과 (WIA 창고 악성 재고 분류)")

        if warnings:
            warning_count += 1

        if order_type == "A":
            a_count += 1
        elif order_type == "F":
            f_count += 1
        else:
            other_count += 1

        status_val = order.current_status.value if hasattr(order.current_status, "value") else str(order.current_status)
        by_status[status_val] = by_status.get(status_val, 0) + 1

        matched_rows.append({
            "id": order.id,
            "reference_no": order.reference_no,
            "order_type": order_type,
            "serial_number": order.serial_number,
            "so_no": order.so_no,
            "model_name": order.product_model.model_name if order.product_model else "-",
            "dealer_name": order.dealer_company.name if order.dealer_company else "-",
            "current_status": status_val,
            "is_timeline_completed": bool(order.is_timeline_completed),
            "is_corporate_stock": bool(order.is_corporate_stock),
            "stock_type": order.stock_type,
            "etd": effective_etd.strftime("%Y-%m-%d") if effective_etd else None,
            "eta": effective_eta.strftime("%Y-%m-%d"),
            "eta_source": "order" if order.eta else "shipment",
            "destination_port": order.destination_port,
            "warehouse": format_warehouse_label(effective_wh) if (effective_wh and effective_wh != EXPLICIT_EMPTY_WAREHOUSE) else None,
            "vessel": order.vessel or (order.shipment.vessel if order.shipment else None),
            "pickup_date": order.pickup_date.strftime("%Y-%m-%d") if order.pickup_date else None,
            "sales_month": order.sales_month,
            "aging_days": aging_days,
            "warnings": warnings,
            "recommended_selected": recommended_selected,
        })

    return {
        "cutoff_eta_before": eta_cutoff.strftime("%Y-%m-%d"),
        "cutoff_etd_before": etd_cutoff.strftime("%Y-%m-%d") if etd_cutoff else None,
        "order_prefix": prefix_filter,
        "only_active_timeline": payload.only_active_timeline,
        "summary": {
            "total_matched": len(matched_rows),
            "a_order_count": a_count,
            "f_order_count": f_count,
            "other_order_count": other_count,
            "by_status": by_status,
            "excluded_already_sold_or_dispatched": excluded_sold_dispatched,
            "excluded_already_in_stock": excluded_already_in_stock,
            "warning_count": warning_count,
        },
        "orders": matched_rows,
    }


@app.post("/api/orders/bulk-in-stock/apply")
def apply_bulk_in_stock_transition(
    payload: schemas.BulkInStockApplyRequest,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    """
    [관리자 전용 일괄 입고(IN_STOCK) 전환]
    - Dry-Run에서 선택된 order_ids만 단일 트랜잭션으로 IN_STOCK 전환합니다.
    - 과거 데이터 정리용이므로 이메일 알림(HAMBURG_WAREHOUSE_COMPLETE)은 발송하지 않습니다.
    - 이미 IN_STOCK / DISPATCHED / SOLD 상태인 주문은 안전하게 건너뛰어 중복·역행을 차단합니다.
    - 모든 전환 건은 OrderStatusHistory에 이력을 자동 기록합니다.
    """
    unique_ids = list(dict.fromkeys(payload.order_ids or []))
    if not unique_ids:
        raise HTTPException(status_code=400, detail="전환할 주문을 1건 이상 선택해 주세요.")

    pre_stock_statuses = {
        models.OrderStatus.CONFIRMED,
        models.OrderStatus.IN_PRODUCTION,
        models.OrderStatus.SHIPPING,
        models.OrderStatus.ARRIVED,
    }

    now = datetime.utcnow()
    reason_text = (payload.reason or "").strip() or "관리자 일괄 입고(IN_STOCK) 전환 (ETA 기준 정리)"

    orders_map = {
        o.id: o
        for o in db.query(models.Order).filter(models.Order.id.in_(unique_ids)).all()
    }

    updated_refs: List[str] = []
    skipped_orders: List[dict] = []

    try:
        for oid in unique_ids:
            order = orders_map.get(oid)
            if not order:
                skipped_orders.append({"id": oid, "reference_no": None, "reason": "주문을 찾을 수 없음"})
                continue

            if order.current_status not in pre_stock_statuses:
                st_val = order.current_status.value if hasattr(order.current_status, "value") else str(order.current_status)
                skipped_orders.append({
                    "id": order.id,
                    "reference_no": order.reference_no,
                    "reason": f"이미 '{st_val}' 상태이므로 건너뜀 (중복/역행 방지)",
                })
                continue

            from_status = order.current_status
            effective_eta = order.eta or (order.shipment.eta if order.shipment else None)
            inbound_at = effective_eta if (payload.use_eta_as_inbound_date and effective_eta) else now

            order.current_status = models.OrderStatus.IN_STOCK
            order.current_status_changed_at = inbound_at

            if payload.mark_timeline_completed:
                order.is_timeline_completed = True

            cleaned_existing_wh = normalize_warehouse_value(order.warehouse)
            if cleaned_existing_wh is not None:
                order.warehouse = cleaned_existing_wh
            elif payload.fill_warehouse_from_port:
                fallback_pod = order.shipment.pod if order.shipment else None
                order.warehouse = (
                    derive_warehouse_from_port(order.destination_port)
                    or derive_warehouse_from_port(fallback_pod)
                )
            else:
                order.warehouse = None

            history = models.OrderStatusHistory(
                order_id=order.id,
                from_status=from_status,
                to_status=models.OrderStatus.IN_STOCK,
                direction=models.OrderDirection.FORWARD,
                changed_by_id=current_user.id,
                reason=reason_text,
                snapshot={
                    "etd": order.etd.isoformat() if order.etd else None,
                    "eta": effective_eta.isoformat() if effective_eta else None,
                    "inbound_at": inbound_at.isoformat(),
                    "batch_tool": "bulk_in_stock",
                    "mark_timeline_completed": bool(payload.mark_timeline_completed),
                    "use_eta_as_inbound_date": bool(payload.use_eta_as_inbound_date),
                    "fill_warehouse_from_port": bool(payload.fill_warehouse_from_port),
                    "email_suppressed": True,
                },
            )
            db.add(history)
            updated_refs.append(order.reference_no)

        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail=f"일괄 입고(IN_STOCK) 전환 중 오류가 발생하여 전체 롤백되었습니다: {exc}",
        )

    return {
        "status": "success",
        "updated_count": len(updated_refs),
        "skipped_count": len(skipped_orders),
        "updated_reference_nos": updated_refs,
        "skipped_orders": skipped_orders,
        "email_suppressed": True,
        "committed_at": now.isoformat(),
    }

@app.patch("/api/orders/{order_id}/assign-dealer", response_model=schemas.OrderOut)
def assign_order_to_dealer(
    order_id: int,
    payload: schemas.OrderAssignDealerUpdate,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    order = db.query(models.Order).filter(models.Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="해당 발주 건을 찾을 수 없습니다.")
    
    is_wme = order.dealer_company and order.dealer_company.name.upper() == 'WME'
    if not order.is_corporate_stock and not is_wme:
        raise HTTPException(status_code=400, detail="가용 재고(ATP)로 등록된 장비만 딜러를 변경할 수 있습니다.")

    dealer = db.query(models.DealerCompany).filter(models.DealerCompany.id == payload.dealer_company_id).first()
    if not dealer:
        raise HTTPException(status_code=404, detail="유효하지 않은 딜러입니다.")

    target_stock_type = (payload.stock_type or order.stock_type or "AVAILABLE").strip().upper()

    if is_corporate_dealer_name(dealer.name):
        if target_stock_type == "DEALER_ORDER":
            raise HTTPException(
                status_code=400,
                detail="딜러주문을 실행하려면 WME가 아닌 구매 딜러를 선택해 주세요.",
            )
        order.dealer_company_id = dealer.id
        order.is_corporate_stock = True
        order.stock_type = target_stock_type if target_stock_type in CORPORATE_STOCK_TYPES else "AVAILABLE"
    elif target_stock_type == "RENTAL":
        order.dealer_company_id = dealer.id
        order.is_corporate_stock = True
        order.stock_type = "RENTAL"
    elif target_stock_type == "DEALER_ORDER":
        order.dealer_company_id = dealer.id
        order.is_corporate_stock = False
        order.stock_type = "DEALER_ORDER"
    else:
        raise HTTPException(
            status_code=400,
            detail="판매가능 등 법인재고 상태에서는 딜러발주를 실행할 수 없습니다. 먼저 상태를 '딜러주문'으로 설정한 후 구매 딜러를 선택해 주세요.",
        )

    order.reserved_dealer_id = None
    order.reservation_start_date = None
    order.reservation_expiry_date = None
    order.reservation_expiry_alert_sent = False

    if order.stock_type == "DEALER_ORDER":
        clear_corporate_stock_links(order, db)

    db.commit()
    db.refresh(order)
    return order

@app.patch("/api/orders/{order_id}/reserve", response_model=schemas.OrderOut)
def reserve_inventory_order(
    order_id: int,
    payload: schemas.OrderReserveUpdate,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    auto_release_expired_order_reservations(db)
    order = db.query(models.Order).filter(models.Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="해당 재고 건을 찾을 수 없습니다.")

    dealer = db.query(models.DealerCompany).filter(models.DealerCompany.id == payload.reserved_dealer_id).first()
    if not dealer:
        raise HTTPException(status_code=404, detail="유효하지 않은 예약 딜러입니다.")

    order.stock_type = "RESERVED"
    order.is_corporate_stock = True
    order.reserved_dealer_id = dealer.id
    order.reservation_start_date = payload.reservation_start_date
    order.reservation_expiry_date = payload.reservation_expiry_date
    order.reservation_expiry_alert_sent = False

    existing_promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.order_id == order.id).first()
    if existing_promo:
        existing_promo.status = models.PromotionStatus.RESERVED
        existing_promo.reserved_dealer_id = dealer.id
        existing_promo.reservation_expiry = payload.reservation_expiry_date
        existing_promo.expiry_alert_sent = False

    db.commit()
    db.refresh(order)
    return order

@app.patch("/api/orders/{order_id}/cancel-reservation", response_model=schemas.OrderOut)
def cancel_inventory_reservation(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    order = db.query(models.Order).filter(models.Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="해당 재고 건을 찾을 수 없습니다.")
    if order.stock_type != "RESERVED":
        raise HTTPException(status_code=400, detail="예약(RESERVED) 상태인 장비만 예약을 취소할 수 있습니다.")

    wme_dealer = db.query(models.DealerCompany).filter(models.DealerCompany.name.ilike("WME")).first()
    existing_promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.order_id == order.id).first()
    order.stock_type = "PROMOTION" if existing_promo else "AVAILABLE"
    order.is_corporate_stock = True
    order.reserved_dealer_id = None
    order.reservation_start_date = None
    order.reservation_expiry_date = None
    order.reservation_expiry_alert_sent = False
    if existing_promo:
        existing_promo.status = models.PromotionStatus.AVAILABLE
        existing_promo.reserved_dealer_id = None
        existing_promo.reservation_expiry = None
        existing_promo.expiry_alert_sent = False
    if wme_dealer:
        order.dealer_company_id = wme_dealer.id

    db.commit()
    db.refresh(order)
    return order

@app.patch("/api/orders/{order_id}/confirm-reservation-sale", response_model=schemas.OrderOut)
def confirm_inventory_reservation_sale(
    order_id: int,
    payload: schemas.OrderReserveSoldUpdate,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    order = db.query(models.Order).filter(models.Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="해당 재고 건을 찾을 수 없습니다.")
    if order.stock_type != "RESERVED":
        raise HTTPException(status_code=400, detail="예약(RESERVED) 상태인 장비만 판매완료(주문 전환) 처리할 수 있습니다.")

    buyer = db.query(models.DealerCompany).filter(models.DealerCompany.id == payload.final_buyer_dealer_id).first()
    if not buyer:
        raise HTTPException(status_code=404, detail="유효하지 않은 구매 딜러입니다.")

    order.dealer_company_id = buyer.id
    if is_corporate_dealer_name(buyer.name):
        order.is_corporate_stock = True
        order.stock_type = "AVAILABLE"
    else:
        order.is_corporate_stock = False
        order.stock_type = "DEALER_ORDER"
        if not order.dealer_order_date:
            order.dealer_order_date = datetime.utcnow()

    clear_corporate_stock_links(order, db)

    db.commit()
    db.refresh(order)
    return order

@app.patch("/api/orders/{order_id}/cancel-sale", response_model=schemas.OrderOut)
def cancel_order_sale(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    """
    [판매목록] 매출확정/딜러주문 전환된 F번호 P/O를 판매취소하여
    기존 딜러 소유권·매출정보·정산서(INVOICE PDF)를 정리하고
    [WIA 재고리스트] '판매가능(AVAILABLE)' 상태로 복귀시킵니다.
    """
    order = (
        db.query(models.Order)
        .options(
            joinedload(models.Order.dealer_company),
            joinedload(models.Order.shipment),
        )
        .filter(models.Order.id == order_id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=404, detail="해당 발주 건을 찾을 수 없습니다.")

    ref_upper = (order.reference_no or "").strip().upper()
    if not ref_upper.startswith("F"):
        raise HTTPException(
            status_code=400,
            detail="F번호 법인재고 전환 P/O만 판매취소하여 WIA 재고리스트로 복귀할 수 있습니다.",
        )

    prev_dealer_name = order.dealer_company.name if order.dealer_company else None
    if is_order_eligible_for_wia_stock_list(order, dealer_name_override=prev_dealer_name):
        raise HTTPException(
            status_code=400,
            detail="이미 WIA 가용재고 상태인 장비입니다.",
        )

    wme_dealer = (
        db.query(models.DealerCompany)
        .filter(func.upper(func.trim(models.DealerCompany.name)) == "WME")
        .first()
    )
    if not wme_dealer:
        wme_dealer = (
            db.query(models.DealerCompany)
            .filter(models.DealerCompany.name.ilike("WME"))
            .first()
        )
    if not wme_dealer:
        raise HTTPException(
            status_code=500,
            detail="WME 유럽법인 기본 딜러사 정보를 찾을 수 없어 판매취소를 처리할 수 없습니다.",
        )

    prev_status = order.current_status
    audit_snapshot = {
        "action": "CANCEL_SALE",
        "previous_dealer_company_id": order.dealer_company_id,
        "previous_dealer_name": prev_dealer_name,
        "previous_stock_type": order.stock_type,
        "previous_sales_price": order.sales_price,
        "previous_order_month": order.order_month,
        "previous_sales_month": order.sales_month,
        "previous_dealer_order_no": order.dealer_order_no,
        "previous_dealer_order_date": order.dealer_order_date.isoformat() if order.dealer_order_date else None,
        "previous_pickup_date": order.pickup_date.isoformat() if order.pickup_date else None,
    }

    # 1) 딜러 귀속 및 판매/출고 정보 초기화 -> WME 법인 가용재고(AVAILABLE) 복귀
    order.dealer_company_id = wme_dealer.id
    order.is_corporate_stock = True
    order.stock_type = "AVAILABLE"
    order.is_timeline_completed = False
    order.dealer_order_date = None
    order.dealer_order_no = None
    order.order_month = None
    order.sales_price = None
    order.sales_month = None
    order.pickup_date = None
    clear_corporate_stock_links(order, db)

    # 2) 재판매 시 타 딜러 유출 방지: 기존 정산서(INVOICE PDF) 삭제 및 출고증(PICKUP_SLIP) 연결 해제
    invoice_docs = (
        db.query(models.OrderDocument)
        .filter(
            models.OrderDocument.order_id == order.id,
            models.OrderDocument.doc_type == models.DocumentType.INVOICE,
        )
        .all()
    )
    invoice_storage_keys = [d.storage_key for d in invoice_docs if d.storage_key]
    for inv_doc in invoice_docs:
        db.delete(inv_doc)
    audit_snapshot["deleted_invoice_doc_count"] = len(invoice_docs)

    pickup_docs = (
        db.query(models.OrderDocument)
        .filter(
            models.OrderDocument.order_id == order.id,
            models.OrderDocument.doc_type == models.DocumentType.PICKUP_SLIP,
        )
        .all()
    )
    for pk_doc in pickup_docs:
        pk_doc.order_id = None
        pk_doc.pickup_applied_to_order = False
        pk_doc.match_status = models.DocumentMatchStatus.REJECTED
    audit_snapshot["detached_pickup_doc_count"] = len(pickup_docs)

    # 3) 현재 상태가 SOLD/DISPATCHED인 경우 실제 물류 진행단계(CONFIRMED~IN_STOCK)로 복원
    pre_sale_statuses = (
        models.OrderStatus.CONFIRMED,
        models.OrderStatus.IN_PRODUCTION,
        models.OrderStatus.SHIPPING,
        models.OrderStatus.ARRIVED,
        models.OrderStatus.IN_STOCK,
    )
    now_utc = datetime.utcnow()
    restored_status = prev_status

    if prev_status in (models.OrderStatus.SOLD, models.OrderStatus.DISPATCHED):
        has_receipt = False
        if order.serial_number and str(order.serial_number).strip():
            has_receipt = (
                db.query(models.CargoDetail.id)
                .filter(
                    func.upper(func.trim(models.CargoDetail.serial_number))
                    == str(order.serial_number).strip().upper(),
                    warehouse_receipt_cargo_filter(),
                )
                .first()
                is not None
            )

        history_pre_status = None
        recent_hist = (
            db.query(models.OrderStatusHistory)
            .filter(models.OrderStatusHistory.order_id == order.id)
            .order_by(
                models.OrderStatusHistory.changed_at.desc(),
                models.OrderStatusHistory.id.desc(),
            )
            .all()
        )
        for hist in recent_hist:
            if hist.to_status in pre_sale_statuses:
                history_pre_status = hist.to_status
                break
            if hist.from_status in pre_sale_statuses:
                history_pre_status = hist.from_status
                break

        normalized_wh = normalize_warehouse_value(order.warehouse)
        has_valid_wh = normalized_wh not in (None, EXPLICIT_EMPTY_WAREHOUSE)

        if has_receipt or history_pre_status == models.OrderStatus.IN_STOCK:
            restored_status = models.OrderStatus.IN_STOCK
        elif history_pre_status is not None:
            derived_status, _ = derive_auto_order_status(
                existing_status=history_pre_status,
                packing_date=order.packing_date,
                etd=order.etd,
                eta=order.eta,
                shipment=order.shipment,
                has_warehouse_receipt=False,
                now_utc=now_utc,
                preserve_existing=True,
            )
            restored_status = derived_status if derived_status in pre_sale_statuses else history_pre_status
        else:
            derived_status, _ = derive_auto_order_status(
                existing_status=None,
                packing_date=order.packing_date,
                etd=order.etd,
                eta=order.eta,
                shipment=order.shipment,
                has_warehouse_receipt=False,
                now_utc=now_utc,
                preserve_existing=False,
            )
            if has_valid_wh and derived_status in (models.OrderStatus.ARRIVED, models.OrderStatus.CONFIRMED):
                restored_status = models.OrderStatus.IN_STOCK
            else:
                restored_status = derived_status if derived_status in pre_sale_statuses else models.OrderStatus.CONFIRMED

        if restored_status == models.OrderStatus.IN_STOCK:
            fallback_pod = order.shipment.pod if order.shipment is not None else None
            order.warehouse = resolve_order_warehouse(
                order.warehouse,
                order.destination_port,
                fallback_port=fallback_pod,
            )

        order.current_status = restored_status
        order.current_status_changed_at = now_utc

    # [영업 인콰이어리 역방향 연동] F주문 판매취소 시 연결된 인콰이어리 상태를 협상 단계(NEGOTIATING)로 복원
    linked_inquiry_id = getattr(order, "inquiry_id", None)
    if linked_inquiry_id:
        audit_snapshot["previous_inquiry_id"] = linked_inquiry_id
        order.inquiry_id = None
        db.flush()
        remaining_converted = (
            db.query(models.Order.id)
            .filter(
                models.Order.inquiry_id == linked_inquiry_id,
                models.Order.is_corporate_stock == False,
            )
            .first()
        )
        if remaining_converted is None:
            linked_inq = (
                db.query(models.SalesInquiry)
                .filter(models.SalesInquiry.id == linked_inquiry_id)
                .first()
            )
            if linked_inq and linked_inq.status == models.InquiryStatus.WON_CONVERTED:
                linked_inq.status = models.InquiryStatus.NEGOTIATING
                linked_inq.converted_at = None
                linked_inq.updated_at = now_utc
                db.add(
                    models.InquiryStatusHistory(
                        inquiry_id=linked_inq.id,
                        from_status=models.InquiryStatus.WON_CONVERTED.value,
                        to_status=models.InquiryStatus.NEGOTIATING.value,
                        from_grade=linked_inq.grade.value if linked_inq.grade else None,
                        to_grade=linked_inq.grade.value if linked_inq.grade else None,
                        changed_by_id=current_user.id,
                        changed_at=now_utc,
                        reason=f"[판매취소 연동] P/O {order.reference_no} 판매취소로 인콰이어리 협상 중(NEGOTIATING) 복원",
                        snapshot={"cancelled_order_id": order.id, "reference_no": order.reference_no},
                    )
                )

    history_direction = (
        models.OrderDirection.BACKWARD
        if prev_status in (models.OrderStatus.SOLD, models.OrderStatus.DISPATCHED)
        else models.OrderDirection.FORWARD
    )
    db.add(
        models.OrderStatusHistory(
            order_id=order.id,
            from_status=prev_status,
            to_status=restored_status,
            direction=history_direction,
            changed_by_id=current_user.id,
            changed_at=now_utc,
            reason=f"[판매취소] 기존 딜러({prev_dealer_name or '-'}) 주문 취소 후 WIA 가용재고(AVAILABLE) 복귀",
            snapshot=audit_snapshot,
        )
    )

    db.commit()

    # 커밋 완료 후 더 이상 참조되지 않는 정산서(INVOICE) 스토리지 객체 정리
    if invoice_storage_keys:
        try:
            from warehouse_inbound_router import delete_r2_object
            for s_key in dict.fromkeys(invoice_storage_keys):
                still_ref = (
                    db.query(models.OrderDocument.id)
                    .filter(models.OrderDocument.storage_key == s_key)
                    .first()
                )
                if still_ref is None:
                    try:
                        delete_r2_object(s_key)
                    except Exception as r2_err:
                        logger.warning(
                            f"[CancelSale] 스토리지 정산서 객체 삭제 실패 (order_id={order.id}, key={s_key}): {r2_err}"
                        )
        except Exception as import_err:
            logger.warning(f"[CancelSale] 스토리지 정리 유틸 로드 실패: {import_err}")

    db.refresh(order)
    return order

@app.delete("/api/orders/{order_id}")
def delete_order(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_non_dealer)
):
    order = db.query(models.Order).filter(models.Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="해당 발주 건을 찾을 수 없습니다.")
    
    db.delete(order)
    db.commit()
    return {"status": "success", "message": "주문이 삭제되었습니다."}

# ==========================================
# 3. 관리자 영업 통계 및 분석 API
# ==========================================
def _extract_order_year(order: models.Order) -> Optional[str]:
    """주문의 발주 연도(YYYY)를 산출합니다. (order_month -> dealer_order_date -> P/O 번호 -> created_at 순)"""
    if order.order_month:
        m = re.search(r"(20\d{2})", str(order.order_month).strip())
        if m:
            return m.group(1)
    if order.dealer_order_date:
        yr = order.dealer_order_date.year
        if 2015 <= yr <= 2099:
            return str(yr)
    if order.reference_no:
        m_po = re.match(r"^[A-Za-z](\d{2})[-/]", str(order.reference_no).strip())
        if m_po:
            yy = int(m_po.group(1))
            if 20 <= yy <= 39:
                return str(2000 + yy)
    if order.created_at:
        yr = order.created_at.year
        if 2015 <= yr <= 2099:
            return str(yr)
    return None


@app.get("/api/stats")
def get_sales_analytics(
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user)
):
    orders = db.query(models.Order).options(
        joinedload(models.Order.product_model),
        joinedload(models.Order.dealer_company),
    ).all()
    total_orders = len(orders)
    
    # 1. 상태별 분포
    status_counts = {}
    for s in models.OrderStatus:
        status_counts[s.value] = len([o for o in orders if o.current_status == s])
        
    # 2. 모델별 판매/발주 분포 (전체 및 연도별)
    model_counts = {}
    model_counts_by_year = {}
    for o in orders:
        m_name = o.product_model.model_name if o.product_model else "Unknown"
        model_counts[m_name] = model_counts.get(m_name, 0) + 1
        order_year = _extract_order_year(o)
        if order_year:
            yr_map = model_counts_by_year.setdefault(order_year, {})
            yr_map[m_name] = yr_map.get(m_name, 0) + 1
        
    # 3. 딜러사별 기여도 (전체 및 연도별)
    dealer_counts = {}
    dealer_counts_by_year = {}
    for o in orders:
        d_name = o.dealer_company.name if o.dealer_company else "Unknown"
        dealer_counts[d_name] = dealer_counts.get(d_name, 0) + 1
        order_year = _extract_order_year(o)
        if order_year:
            yr_map = dealer_counts_by_year.setdefault(order_year, {})
            yr_map[d_name] = yr_map.get(d_name, 0) + 1

    available_years = sorted(set(dealer_counts_by_year.keys()) | set(model_counts_by_year.keys()), reverse=True)

    # 4. 국가/지역별 판매 점유율
    country_counts = {}
    for o in orders:
        c_name = o.dealer_company.country if o.dealer_company else "Unknown"
        country_counts[c_name] = country_counts.get(c_name, 0) + 1

    # 5. RSM 영업 담당자별 달성 지표
    rsm_stats = []
    rsms = db.query(models.CustomUser).filter(models.CustomUser.role == models.UserRole.RSM).all()
    for r in rsms:
        r_orders = [o for o in orders if o.rsm_user_id == r.id]
        rsm_stats.append({
            "rsm_name": r.username,
            "assigned_region": r.region,
            "order_count": len(r_orders),
            "target_count": 10,
            "achievement_rate": round(min(100.0, (len(r_orders) / 10) * 100), 1)
        })

    # 6. ATP by port 및 [WIA 재고리스트] WIA 가용재고 목록 전체 수량
    atp_by_port = {}
    wia_available_stock_count = 0
    for o in orders:
        if o.current_status == models.OrderStatus.IN_STOCK:
            port_name = o.destination_port or "Unknown"
            atp_by_port[port_name] = atp_by_port.get(port_name, 0) + 1
        if is_order_eligible_for_wia_stock_list(o):
            wia_available_stock_count += 1

    return {
        "kpi": {
            "total_orders": total_orders,
            "in_production": status_counts.get(models.OrderStatus.IN_PRODUCTION.value, 0),
            "in_shipping": status_counts.get(models.OrderStatus.SHIPPING.value, 0),
            "arrived_port": status_counts.get(models.OrderStatus.ARRIVED.value, 0),
            "available_atp_stock": status_counts.get(models.OrderStatus.IN_STOCK.value, 0),
            "wia_available_stock": wia_available_stock_count,
            "atp_by_port": atp_by_port
        },
        "available_years": available_years,
        "status_distribution": status_counts,
        "model_distribution": [{"model": k, "count": v} for k, v in model_counts.items()],
        "model_distribution_by_year": {
            yr: [{"model": k, "count": v} for k, v in counts.items()]
            for yr, counts in model_counts_by_year.items()
        },
        "dealer_distribution": [{"dealer": k, "count": v} for k, v in dealer_counts.items()],
        "dealer_distribution_by_year": {
            yr: [{"dealer": k, "count": v} for k, v in counts.items()]
            for yr, counts in dealer_counts_by_year.items()
        },
        "country_distribution": [{"country": k, "count": v} for k, v in country_counts.items()],
        "rsm_performance": rsm_stats
    }

# ==========================================
# 4. 프로모션 및 장기 재고 관리 API
# ==========================================
def auto_release_expired_promotions(db: Session):
    """
    예약 기간이 만료된 프로모션 장비를 확인하여 자동으로 AVAILABLE(판매가능) 상태로 롤백
    """
    now = datetime.utcnow()
    expired = db.query(models.PromotionInventory).filter(
        models.PromotionInventory.status == models.PromotionStatus.RESERVED,
        models.PromotionInventory.reservation_expiry.isnot(None),
        models.PromotionInventory.reservation_expiry <= now
    ).all()
    released_any = False
    if expired:
        for p in expired:
            if p.order and p.order.stock_type == "RESERVED":
                continue
            order_ref = p.order.reference_no if p.order else f"ID {p.order_id}"
            dealer_name = p.reserved_dealer.name if p.reserved_dealer else "Unknown"
            logger.info(f"[프로모션 예약 자동 해제] 발주 {order_ref} (딜러: {dealer_name}) 만료일({p.reservation_expiry}) 도래 -> AVAILABLE 자동 복구")
            p.status = models.PromotionStatus.AVAILABLE
            p.reserved_dealer_id = None
            p.reservation_expiry = None
            released_any = True
        if released_any:
            db.commit()

def sync_promotion_inventory_with_orders(db: Session):
    """
    WIA 재고리스트(Order)의 상태(PROMOTION / RESERVED / 기타)와 프로모션 목록(PromotionInventory)을 동기화
    - Order가 PROMOTION 또는 RESERVED인 법인 가용재고일 때만 리스트 유지
    - 그 외 상태(AVAILABLE, RENTAL, SHOWROOM, DEALER_ORDER, 판매/출고완료 등)로 변경된 항목은 프로모션에서 제외
    """
    promos = db.query(models.PromotionInventory).all()
    dirty = False
    for p in promos:
        o = p.order
        is_wme_corp = is_order_eligible_for_wia_stock_list(o)
        if (
            not o
            or not is_wme_corp
            or o.stock_type not in ("PROMOTION", "RESERVED")
        ):
            db.delete(p)
            dirty = True
            continue

        if o.stock_type == "RESERVED":
            if (
                p.status != models.PromotionStatus.RESERVED
                or p.reserved_dealer_id != o.reserved_dealer_id
                or p.reservation_expiry != o.reservation_expiry_date
            ):
                p.status = models.PromotionStatus.RESERVED
                p.reserved_dealer_id = o.reserved_dealer_id
                p.reservation_expiry = o.reservation_expiry_date
                dirty = True
        elif o.stock_type == "PROMOTION":
            if (
                p.status != models.PromotionStatus.AVAILABLE
                or p.reserved_dealer_id is not None
                or p.reservation_expiry is not None
                or p.final_buyer_dealer_id is not None
            ):
                p.status = models.PromotionStatus.AVAILABLE
                p.reserved_dealer_id = None
                p.reservation_expiry = None
                p.final_buyer_dealer_id = None
                dirty = True

    if dirty:
        db.commit()

@app.get("/api/promotions", response_model=List[schemas.PromotionOut])
def get_promotions(
    status_filter: Optional[models.PromotionStatus] = Query(None),
    db: Session = Depends(get_db)
):
    auto_release_expired_order_reservations(db)
    auto_release_expired_promotions(db)
    sync_promotion_inventory_with_orders(db)
    query = db.query(models.PromotionInventory)
    if status_filter:
        query = query.filter(models.PromotionInventory.status == status_filter)
    return query.order_by(models.PromotionInventory.id.asc()).all()

@app.patch("/api/promotions/{promotion_id}/reserve", response_model=schemas.PromotionOut)
def reserve_promotion(
    promotion_id: int,
    payload: schemas.PromotionReserveUpdate,
    db: Session = Depends(get_db)
):
    auto_release_expired_promotions(db)
    promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.id == promotion_id).first()
    if not promo:
        raise HTTPException(status_code=404, detail="프로모션 재고를 찾을 수 없습니다.")
    if promo.status != models.PromotionStatus.AVAILABLE:
        raise HTTPException(status_code=400, detail="판매가능(AVAILABLE) 상태인 기계만 예약할 수 있습니다.")
    
    promo.status = models.PromotionStatus.RESERVED
    promo.reserved_dealer_id = payload.reserved_dealer_id
    promo.reservation_expiry = payload.reservation_expiry
    promo.expiry_alert_sent = False
    db.commit()
    db.refresh(promo)
    return promo

@app.patch("/api/promotions/{promotion_id}/cancel", response_model=schemas.PromotionOut)
def cancel_reservation(
    promotion_id: int,
    db: Session = Depends(get_db)
):
    promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.id == promotion_id).first()
    if not promo:
        raise HTTPException(status_code=404, detail="프로모션 재고를 찾을 수 없습니다.")
    if promo.status != models.PromotionStatus.RESERVED:
        raise HTTPException(status_code=400, detail="예약중(RESERVED) 상태인 기계만 취소할 수 있습니다.")
    
    promo.status = models.PromotionStatus.AVAILABLE
    promo.reserved_dealer_id = None
    promo.reservation_expiry = None
    db.commit()
    db.refresh(promo)
    return promo

@app.patch("/api/promotions/{promotion_id}/sold", response_model=schemas.PromotionOut)
def confirm_sold_promotion(
    promotion_id: int,
    payload: schemas.PromotionSoldUpdate,
    db: Session = Depends(get_db)
):
    promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.id == promotion_id).first()
    if not promo:
        raise HTTPException(status_code=404, detail="프로모션 재고를 찾을 수 없습니다.")
    if promo.status != models.PromotionStatus.RESERVED:
        raise HTTPException(status_code=400, detail="예약중(RESERVED) 상태인 기계만 최종 판매 완료로 전환할 수 있습니다.")
    
    promo.status = models.PromotionStatus.SOLD
    promo.final_buyer_dealer_id = payload.final_buyer_dealer_id
    db.commit()
    db.refresh(promo)
    return promo

@app.patch("/api/promotions/{promotion_id}/price", response_model=schemas.PromotionOut)
def update_promotion_price(
    promotion_id: int,
    payload: schemas.PromotionPriceUpdate,
    db: Session = Depends(get_db)
):
    promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.id == promotion_id).first()
    if not promo:
        raise HTTPException(status_code=404, detail="프로모션 재고를 찾을 수 없습니다.")
    
    promo.promotion_price = payload.promotion_price
    db.commit()
    db.refresh(promo)
    return promo

@app.delete("/api/promotions/{promotion_id}")
@app.post("/api/promotions/{promotion_id}/exclude")
def exclude_promotion(
    promotion_id: int,
    db: Session = Depends(get_db),
    current_role: Optional[str] = Depends(get_current_role)
):
    """
    프로모션 리스트에서 해당 P/O를 제외합니다.
    - 프로모션(PromotionInventory) 레코드 삭제
    - 연결된 발주(Order)의 stock_type을 'AVAILABLE' (판매가능)로 변경 적용
    - 예약 정보가 있었던 경우 예약 초기화
    """
    if current_role == "RSM":
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
    promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.id == promotion_id).first()
    if not promo:
        raise HTTPException(status_code=404, detail="프로모션 대상을 찾을 수 없습니다.")
    
    order = promo.order
    if order:
        order.stock_type = "AVAILABLE"
        order.is_corporate_stock = True
        # 예약 정보 초기화
        order.reserved_dealer_id = None
        order.reservation_expiry_date = None
        order.reservation_reason = None
        order.reservation_memo = None
    
    db.delete(promo)
    db.commit()
    return {"message": "프로모션에서 제외되었습니다.", "promotion_id": promotion_id, "order_id": order.id if order else None}

@app.post("/api/promotions/upload")
async def upload_promotion_prices(file: UploadFile = File(...), db: Session = Depends(get_db), current_role: Optional[str] = Depends(get_current_role)):
    if current_role == "RSM":
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
    if not file.filename.endswith(('.xlsx', '.xls')):
        raise HTTPException(status_code=400, detail="엑셀 파일(.xlsx, .xls)만 업로드 가능합니다.")
    
    content = await file.read()
    try:
        df = pd.read_excel(io.BytesIO(content))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"엑셀 파일 판독 오류: {str(e)}")

    # Check for minimal columns for price update
    required_cols = {'MODEL', 'P/O', 'SELLING PRICE'}
    missing_cols = required_cols - set(df.columns)
    if missing_cols:
        return {
            "status": "error",
            "message": f"필수 컬럼이 누락되었습니다: {', '.join(missing_cols)}",
            "errors": [f"엑셀 헤더에는 최소 {', '.join(required_cols)} 열이 포함되어야 합니다."]
        }
    
    valid_count = 0
    errors = []
    
    for index, row in df.iterrows():
        m_name = str(row.get('MODEL', '')).strip()
        ref_no = str(row.get('P/O', '')).strip()
        price = str(row.get('SELLING PRICE', '')).strip()
        if price.lower() == 'nan':
            price = ''
            
        if not m_name or not ref_no or pd.isna(row.get('MODEL')):
            continue
            
        order = db.query(models.Order).join(models.ProductModel).filter(
            models.ProductModel.model_name == m_name,
            models.Order.reference_no == ref_no
        ).first()
        
        if not order:
            errors.append(f"{index+2}행: MODEL({m_name}) 및 P/O({ref_no})에 해당하는 주문을 찾을 수 없습니다.")
            continue

        order_dealer_name = order.dealer_company.name if order.dealer_company else None
        if is_confirmed_dealer_order(
            reference_no=order.reference_no,
            stock_type=order.stock_type,
            is_corporate_stock=order.is_corporate_stock,
            dealer_name=order_dealer_name,
            dealer_order_date=order.dealer_order_date,
            dealer_order_no=order.dealer_order_no,
            current_status=order.current_status,
            pickup_date=order.pickup_date,
        ):
            errors.append(f"{index+2}행: P/O({ref_no})는 이미 딜러주문(DEALER_ORDER) 확정 건이므로 프로모션에 등록할 수 없습니다.")
            continue

        order.is_corporate_stock = True
        if order.stock_type != "RESERVED":
            order.stock_type = "PROMOTION"
            
        promo = db.query(models.PromotionInventory).filter(models.PromotionInventory.order_id == order.id).first()
        if not promo:
            promo = models.PromotionInventory(
                order_id=order.id, 
                status=models.PromotionStatus.AVAILABLE,
                promotion_price=price
            )
            db.add(promo)
        else:
            promo.promotion_price = price
            
        valid_count += 1
        
    db.commit()
    return {"status": "success", "message": f"총 {valid_count}건의 프로모션 가격이 업데이트 되었습니다.", "errors": errors}

# ==========================================
# 5. Pandas 기반 엑셀 일괄 업로드 API
# ==========================================
@app.post("/api/upload/excel")
async def upload_excel_bulk(file: UploadFile = File(...), db: Session = Depends(get_db), current_role: Optional[str] = Depends(get_current_role)):
    if current_role == "RSM":
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
    if not file.filename.endswith(('.xlsx', '.xls')):
        raise HTTPException(status_code=400, detail="엑셀 파일(.xlsx, .xls)만 업로드 가능합니다.")
    
    content = await file.read()
    try:
        df = pd.read_excel(io.BytesIO(content))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"엑셀 파일 판독 오류: {str(e)}")

    # 필수 컬럼 검증 (신규 표준 헤더 SPEC 및 기존 DETAIL SPEC 하위 호환 지원)
    base_required_cols = {'MODEL', 'NC', 'P/O', 'DEALER', 'ORDER DATE', 'BUYING', 'INCOTERMS', 'PORT'}
    df_cols = set(df.columns)
    spec_col = 'SPEC' if 'SPEC' in df_cols else ('DETAIL SPEC' if 'DETAIL SPEC' in df_cols else None)
    missing_cols = base_required_cols - df_cols
    if spec_col is None:
        missing_cols.add('SPEC')
    if missing_cols:
        display_required = base_required_cols | {'SPEC'}
        return {
            "status": "error",
            "message": f"필수 컬럼이 누락되었습니다: {', '.join(sorted(missing_cols))}",
            "valid_rows": 0,
            "errors": [f"엑셀 헤더에는 최소 {', '.join(sorted(display_required))} 열이 포함되어야 합니다."]
        }

    valid_count = 0
    errors = []
    
    # 모델 및 딜러 마스터 매핑 캐시
    models_dict = {m.model_code: m.id for m in db.query(models.ProductModel).all()}
    dealers_dict = {d.name: d.id for d in db.query(models.DealerCompany).all()}
    
    # 세션 내 중복 방지를 위한 셋
    session_ref_nos = set()
    import uuid

    for index, row in df.iterrows():
        # 신규 매핑
        m_code = str(row.get('MODEL', '')).strip()
        nc_val = str(row.get('NC', '')).strip()
        ref_no = str(row.get('P/O', '')).strip()
        price_val = str(row.get('BUYING', '')).strip()
        d_name = str(row.get('DEALER', '')).strip()
        order_date_val = row.get('ORDER DATE')
        raw_spec = row.get(spec_col, '')
        detail_spec_val = '' if pd.isna(raw_spec) else str(raw_spec).strip()
        incoterms_val = str(row.get('INCOTERMS', '')).strip()
        port_val = str(row.get('PORT', '')).strip()
        
        # 상태는 파일에 없으므로 기본값 CONFIRMED 설정
        stat_str = 'CONFIRMED'
        
        if not ref_no or not m_code:
            errors.append(f"{index + 2}행: P/O 또는 MODEL 누락")
            continue
        if m_code not in models_dict:
            errors.append(f"{index + 2}행: 시스템에 등록되지 않은 기계 MODEL ('{m_code}')")
            continue
        if d_name not in dealers_dict:
            errors.append(f"{index + 2}행: 시스템에 존재하지 않는 DEALER ('{d_name}')")
            continue
            
        if ref_no in session_ref_nos:
            errors.append(f"{index + 2}행: 파일 내 중복된 P/O ('{ref_no}') - 건너뜀")
            continue
        
        # S/N 컬럼 추출 (옵션)
        sn_raw = str(row.get('S/N', row.get('SERIAL NUMBER', row.get('시리얼번호', '')))).strip()
        sn_val = None if (not sn_raw or sn_raw.lower() == 'nan') else sn_raw

        # DEALER ORDER NO 컬럼 추출 (옵션)
        d_order_no_raw = str(row.get('DEALER ORDER NO', row.get('DEALER PO', row.get('딜러주문번호', row.get('딜러 주문번호', ''))))).strip()
        dealer_order_no_val = None if (not d_order_no_raw or d_order_no_raw.lower() == 'nan') else d_order_no_raw

        # SALES PRICE 컬럼 추출 (옵션, A발주에 적용)
        sales_price_raw = str(row.get('SALES PRICE', row.get('판매가', ''))).strip()
        sales_price_val = None if (not sales_price_raw or sales_price_raw.lower() == 'nan') else sales_price_raw
        clean_price_val = None if (not price_val or price_val.lower() == 'nan') else price_val
        ref_clean = ref_no.strip().upper()
        
        # 파싱된 ORDER DATE 처리
        parsed_order_date = None
        if pd.notnull(order_date_val):
            try:
                parsed_order_date = pd.to_datetime(order_date_val)
            except:
                pass

        # 선택적 PACKING / ETD / ETA 컬럼 추출 (포함 시 5단계 진행상황 자동 연동)
        def _parse_optional_excel_dt(raw_cell):
            if raw_cell is None or not pd.notnull(raw_cell):
                return None
            raw_s = str(raw_cell).strip().lower()
            if raw_s in ('', '-', '--', 'nan', 'none', 'nat', 'null', 'n/a', 'tbd'):
                return None
            try:
                parsed = pd.to_datetime(raw_cell, errors='coerce')
                if pd.notnull(parsed):
                    return parsed.to_pydatetime().replace(tzinfo=None)
            except Exception:
                return None
            return None

        packing_raw = row.get('PACKING', row.get('PACKING DATE', row.get('포장예정', row.get('포장예정일', None))))
        packing_val = None
        if pd.notnull(packing_raw):
            if isinstance(packing_raw, (pd.Timestamp, datetime)):
                dt_pack = pd.to_datetime(packing_raw, errors='coerce')
                if pd.notnull(dt_pack):
                    packing_val = dt_pack.strftime('%Y-%m-%d')
            else:
                p_str = str(packing_raw).strip()
                if p_str and p_str.lower() not in ('nan', 'none', 'nat', 'null', '-'):
                    packing_val = p_str

        parsed_etd = _parse_optional_excel_dt(row.get('ETD', row.get('출항예정일', None)))
        parsed_eta = _parse_optional_excel_dt(row.get('ETA', row.get('도착예정일', None)))

        existing = db.query(models.Order).filter(models.Order.reference_no == ref_no).first()
        if not existing:
            is_corp_stock, order_stock_type = resolve_stock_classification(
                reference_no=ref_clean,
                dealer_name=d_name,
                dealer_order_date=parsed_order_date,
                dealer_order_no=dealer_order_no_val,
            )
            initial_status, _ = derive_auto_order_status(
                existing_status=None,
                packing_date=packing_val,
                etd=parsed_etd,
                eta=parsed_eta,
                preserve_existing=False,
            )

            new_order = models.Order(
                reference_no=ref_no,
                serial_number=sn_val,
                product_model_id=models_dict[m_code],
                dealer_company_id=dealers_dict[d_name],
                dealer_order_date=parsed_order_date,
                dealer_order_no=dealer_order_no_val,
                current_status=initial_status,
                etd=parsed_etd,
                eta=parsed_eta,
                packing_date=packing_val,
                is_corporate_stock=is_corp_stock,
                stock_type=order_stock_type,
                nc=nc_val if nc_val else None,
                detail_spec=detail_spec_val if detail_spec_val else None,
                incoterms=incoterms_val if incoterms_val else None,
                destination_port=port_val if port_val else None,
                price=clean_price_val,
                sales_price=sales_price_val if not is_corp_stock else None,
                remark=None
            )
            db.add(new_order)
            session_ref_nos.add(ref_no)
            valid_count += 1
        else:
            # 이미 존재하는 P/O인 경우, S/N, Dealer Order Date/No, Buying, Sales Price, PACKING/ETD/ETA 업데이트 적용
            updated = False
            schedule_updated = False
            if sn_val:
                existing.serial_number = sn_val
                updated = True
            if parsed_order_date and not existing.dealer_order_date:
                existing.dealer_order_date = parsed_order_date
                updated = True
            if dealer_order_no_val:
                existing.dealer_order_no = dealer_order_no_val
                updated = True
            if clean_price_val:
                existing.price = clean_price_val
                updated = True
            if packing_val and existing.packing_date != packing_val:
                existing.packing_date = packing_val
                updated = True
                schedule_updated = True
            if parsed_etd and existing.etd != parsed_etd:
                existing.etd = parsed_etd
                updated = True
                schedule_updated = True
            if parsed_eta and existing.eta != parsed_eta:
                existing.eta = parsed_eta
                updated = True
                schedule_updated = True
            if schedule_updated:
                status_res = apply_auto_order_status(
                    existing,
                    db=db,
                    shipment=existing.shipment,
                    trigger_source="신규 발주 엑셀 업로드",
                    respect_manual_rollback=False,
                )
                if status_res["changed"]:
                    updated = True
            ex_dealer_name = existing.dealer_company.name if existing.dealer_company else d_name
            if is_confirmed_dealer_order(
                reference_no=existing.reference_no,
                stock_type=existing.stock_type,
                is_corporate_stock=existing.is_corporate_stock,
                dealer_name=ex_dealer_name if not is_corporate_dealer_name(ex_dealer_name) else d_name,
                dealer_order_date=existing.dealer_order_date,
                dealer_order_no=existing.dealer_order_no,
                current_status=existing.current_status,
                pickup_date=existing.pickup_date,
            ):
                if is_corporate_dealer_name(ex_dealer_name) and not is_corporate_dealer_name(d_name):
                    existing.dealer_company_id = dealers_dict[d_name]
                if existing.is_corporate_stock or (existing.stock_type or "").strip().upper() != "DEALER_ORDER":
                    existing.is_corporate_stock = False
                    existing.stock_type = "DEALER_ORDER"
                    clear_corporate_stock_links(existing, db)
                    updated = True
            if sales_price_val and (ref_clean.startswith('A') or not existing.is_corporate_stock):
                existing.sales_price = sales_price_val
                updated = True
            if updated:
                valid_count += 1
            else:
                errors.append(f"{index + 2}행: 이미 시스템에 존재하는 P/O ('{ref_no}') - 건너뜀")

    try:
        if valid_count > 0:
            record_system_data_update(db, source="POST /api/upload/excel", commit=False)
        db.commit()
    except Exception as e:
        db.rollback()
        return {
            "status": "error",
            "message": "데이터베이스 저장 중 무결성 오류가 발생했습니다. (중복 데이터 등)",
            "valid_rows": 0,
            "errors": [str(e)]
        }

    return {
        "status": "success" if not errors else "partial_success",
        "message": f"총 {len(df)}건 중 {valid_count}건 성공적으로 데이터베이스에 적재되었습니다.",
        "valid_rows": valid_count,
        "errors": errors
    }

# ==========================================
# 5-1. 재고 현황(Stock Status) 표준 엑셀 일괄 업로드 API
# ==========================================
@app.post("/api/upload/stock-status")
async def upload_stock_status_excel(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_role: Optional[str] = Depends(get_current_role)
):
    if current_role == "RSM":
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
    if not file.filename.lower().endswith(('.xlsx', '.xls')):
        raise HTTPException(status_code=400, detail="엑셀 파일(.xlsx, .xls)만 업로드 가능합니다.")
    
    content = await file.read()
    try:
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
        sheet = wb.active
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"엑셀 파일 판독 오류: {str(e)}")

    # 1. 컬럼 매핑 (표준 헤더 17종 + NO 열 제외)
    # [표준헤더] MODEL - NC - S/N - P/O - BUYING PRICE - B/L DATE - OPTION - STATUS - SITUATION - LOCATION - ORDER DEALER - PO DATE - RENTAL DEALER - START - END - REMARKS - S/O
    col_map = {}
    for c in range(1, sheet.max_column + 1):
        v1 = str(sheet.cell(1, c).value or '').strip().upper().replace('\n', ' ')
        v2 = str(sheet.cell(2, c).value or '').strip().upper().replace('\n', ' ') if sheet.max_row >= 2 else ''
        combined = f"{v1} {v2}".strip()
        
        # 'NO' 열은 개수 참고용이므로 명시적 제외
        if v1 == 'NO' or v2 == 'NO' or combined == 'NO' or v1.startswith('NO.') or v1.startswith('NO '):
            continue
            
        if 'MODEL' in v1: col_map['model'] = c
        elif v1 == 'NC': col_map['nc'] = c
        elif 'SERIAL' in v1 or v1 == 'S/N': col_map['sn'] = c
        elif 'P/O' in v1 or 'P/ONO' in v1: col_map['po'] = c
        elif 'BUYING' in v1 or 'PRICE' in v1: col_map['price'] = c
        elif 'B/L' in v1: col_map['bl_date'] = c
        elif 'OPTION' in v1: col_map['option'] = c
        elif v1 == 'STATUS': col_map['status'] = c
        elif 'SITUATION' in v1: col_map['situation'] = c
        elif 'LOCATION' in v1: col_map['location'] = c
        elif 'ORDER' in v1 and ('DEALER' in v2 or 'DEALER' in v1): col_map['order_dealer'] = c
        elif v1 == 'ORDER DEALER': col_map['order_dealer'] = c
        elif 'PO DATE' in combined: col_map['po_date'] = c
        elif 'RENTAL' in v1 and ('DEALER' in v2 or 'DEALER' in v1): col_map['rental_dealer'] = c
        elif v1 == 'RENTAL DEALER': col_map['rental_dealer'] = c
        elif v2 == 'START' or 'START' in combined: col_map['start'] = c
        elif v2 == 'END' or 'END' in combined: col_map['end'] = c
        elif 'REMARK' in v1: col_map['remarks'] = c
        elif 'S/O' in v1: col_map['so'] = c

    has_subheaders = any(sheet.cell(2, c).value in ['DEALER', 'PO DATE', 'START', 'END'] for c in range(1, sheet.max_column + 1))
    start_row = 3 if has_subheaders else 2

    if 'model' not in col_map or 'po' not in col_map:
        return {
            "status": "error",
            "message": "필수 헤더가 누락되었습니다. (최소 MODEL, P/O 헤더 필요)",
            "inserted_count": 0,
            "updated_count": 0,
            "errors": [f"인식된 헤더: {list(col_map.keys())}"]
        }

    dealers_by_name = {d.name.strip().upper(): d for d in db.query(models.DealerCompany).all()}
    wme_dealer = dealers_by_name.get('WME') or db.query(models.DealerCompany).first()
    
    models_by_name = {m.model_name.strip().upper(): m for m in db.query(models.ProductModel).all()}
    models_by_code = {m.model_code.strip().upper(): m for m in db.query(models.ProductModel).all()}
    default_category = db.query(models.ProductCategory).first()

    inserted_count = 0
    updated_count = 0
    errors = []
    total_valid_rows = 0

    def parse_excel_date(val):
        if not val:
            return None
        if isinstance(val, datetime):
            return val
        if hasattr(val, 'date'):
            return datetime.combine(val, datetime.min.time())
        try:
            return pd.to_datetime(val).to_pydatetime()
        except:
            return None

    for r in range(start_row, sheet.max_row + 1):
        m_val = str(sheet.cell(r, col_map['model']).value or '').strip()
        po_val = str(sheet.cell(r, col_map['po']).value or '').strip()
        
        if not m_val and not po_val:
            continue
        if not po_val or not m_val:
            errors.append(f"{r}행: MODEL 또는 P/O 누락 (MODEL: '{m_val}', P/O: '{po_val}')")
            continue
            
        total_valid_rows += 1
        
        m_key = m_val.upper()
        prod_model = models_by_name.get(m_key) or models_by_code.get(m_key)
        if not prod_model:
            cat_id = default_category.id if default_category else 1
            prod_model = models.ProductModel(
                model_code=m_val,
                model_name=m_val,
                category_id=cat_id,
                safety_stock_qty=5
            )
            db.add(prod_model)
            db.flush()
            models_by_name[m_key] = prod_model
            models_by_code[m_key] = prod_model

        order_dealer_str = str(sheet.cell(r, col_map.get('order_dealer', 0)).value or '').strip() if 'order_dealer' in col_map else ''
        dealer_obj = dealers_by_name.get(order_dealer_str.upper()) if order_dealer_str else None
        if not dealer_obj:
            dealer_obj = wme_dealer

        nc_val = str(sheet.cell(r, col_map.get('nc', 0)).value or '').strip() if 'nc' in col_map else None
        nc_val = nc_val if nc_val and nc_val.lower() != 'none' else None
        
        sn_val = str(sheet.cell(r, col_map.get('sn', 0)).value or '').strip() if 'sn' in col_map else None
        sn_val = sn_val if sn_val and sn_val.lower() != 'none' and sn_val != '//' else None
        
        price_val = str(sheet.cell(r, col_map.get('price', 0)).value or '').strip() if 'price' in col_map else None
        price_val = price_val if price_val and price_val.lower() != 'none' else None
        
        bl_date = parse_excel_date(sheet.cell(r, col_map.get('bl_date', 0)).value) if 'bl_date' in col_map else None
        po_date = parse_excel_date(sheet.cell(r, col_map.get('po_date', 0)).value) if 'po_date' in col_map else None
        start_date = parse_excel_date(sheet.cell(r, col_map.get('start', 0)).value) if 'start' in col_map else None
        end_date = parse_excel_date(sheet.cell(r, col_map.get('end', 0)).value) if 'end' in col_map else None

        option_val = str(sheet.cell(r, col_map.get('option', 0)).value or '').strip() if 'option' in col_map else None
        option_val = option_val if option_val and option_val.lower() != 'none' else None

        situation_val = str(sheet.cell(r, col_map.get('situation', 0)).value or '').strip().upper() if 'situation' in col_map else ''
        status_val = str(sheet.cell(r, col_map.get('status', 0)).value or '').strip().upper() if 'status' in col_map else ''
        
        stock_type = 'AVAILABLE'
        if 'RENTAL' in situation_val or 'RENTAL' in status_val:
            stock_type = 'RENTAL'
        elif 'SHOWROOM' in situation_val or 'SHOWROOM' in status_val:
            stock_type = 'SHOWROOM'
        elif 'ORDERED' in status_val:
            stock_type = 'DEALER_ORDER'

        # Upsert 대상 조회 (기존 상태/ORDER NO 보존 및 딜러주문 확정 판별 포함)
        existing_order = db.query(models.Order).filter(models.Order.reference_no == po_val).first()
        if not existing_order and sn_val:
            existing_order = db.query(models.Order).filter(models.Order.serial_number == sn_val).first()

        # P/O 타입(F번호 vs A번호) + STATUS='ORDERED' + 딜러주문 확정(ORDER DATE + ORDER NO) 기준 분류
        po_clean = po_val.strip().upper()
        ex_dealer_name = existing_order.dealer_company.name if (existing_order and existing_order.dealer_company) else None
        eff_dealer_name = (
            dealer_obj.name
            if (dealer_obj and not is_corporate_dealer_name(dealer_obj.name))
            else (ex_dealer_name or (dealer_obj.name if dealer_obj else None))
        )
        is_corp_stock, stock_type = resolve_stock_classification(
            reference_no=po_clean,
            existing_stock_type=existing_order.stock_type if existing_order else None,
            existing_is_corporate_stock=existing_order.is_corporate_stock if existing_order else None,
            requested_stock_type=stock_type,
            dealer_name=eff_dealer_name,
            dealer_order_date=po_date or (existing_order.dealer_order_date if existing_order else None),
            dealer_order_no=existing_order.dealer_order_no if existing_order else None,
            current_status=existing_order.current_status if existing_order else None,
            pickup_date=existing_order.pickup_date if existing_order else None,
        )
            
        location_val = str(sheet.cell(r, col_map.get('location', 0)).value or '').strip() if 'location' in col_map else None
        location_val = location_val if location_val and location_val.lower() != 'none' else None
        normalized_location = normalize_warehouse_value(location_val)
        if location_val and normalized_location is None and location_val.replace('.', '', 1).isdigit():
            errors.append(
                f"{r}행: LOCATION 열에 숫자 '{location_val}'가 감지되어 창고 위치 반영을 건너뛰었습니다. (엑셀 템플릿 헤더 열 밀림 확인 필요)"
            )
        
        rental_dealer_str = str(sheet.cell(r, col_map.get('rental_dealer', 0)).value or '').strip() if 'rental_dealer' in col_map else ''
        remarks_val = str(sheet.cell(r, col_map.get('remarks', 0)).value or '').strip() if 'remarks' in col_map else None
        remarks_val = remarks_val if remarks_val and remarks_val.lower() != 'none' else None
        if rental_dealer_str and rental_dealer_str.lower() != 'none':
            remarks_val = f"[Rental Dealer: {rental_dealer_str}] {remarks_val or ''}".strip()

        so_val = str(sheet.cell(r, col_map.get('so', 0)).value or '').strip() if 'so' in col_map else None
        so_val = so_val if so_val and so_val.lower() != 'none' else None

        # Upsert 반영
        if existing_order:
            existing_order.product_model_id = prod_model.id
            if sn_val:
                existing_order.serial_number = sn_val
            if nc_val:
                existing_order.nc = nc_val
            if price_val:
                existing_order.price = price_val
            if bl_date:
                existing_order.etd = bl_date
                existing_order.actual_date = bl_date
            if option_val:
                existing_order.detail_spec = option_val
            existing_order.stock_type = stock_type
            if normalized_location is not None:
                existing_order.warehouse = normalized_location
            else:
                existing_order.warehouse = resolve_order_warehouse(
                    existing_order.warehouse,
                    existing_order.destination_port,
                    fallback_port=existing_order.shipment.pod if existing_order.shipment else None,
                )
            if dealer_obj and not (
                ex_dealer_name
                and not is_corporate_dealer_name(ex_dealer_name)
                and is_corporate_dealer_name(dealer_obj.name)
            ):
                existing_order.dealer_company_id = dealer_obj.id
            if po_date:
                existing_order.dealer_order_date = po_date
            if start_date:
                existing_order.rental_start_date = start_date
            if end_date:
                existing_order.rental_expiry_date = end_date
            if remarks_val:
                existing_order.remark = remarks_val
            if so_val:
                existing_order.so_no = so_val
            if existing_order.current_status not in (models.OrderStatus.SOLD, models.OrderStatus.DISPATCHED):
                existing_order.current_status = models.OrderStatus.IN_STOCK
            existing_order.is_corporate_stock = is_corp_stock
            if not is_corp_stock or stock_type == "DEALER_ORDER":
                clear_corporate_stock_links(existing_order, db)
            updated_count += 1
        else:
            new_order = models.Order(
                reference_no=po_val,
                serial_number=sn_val,
                product_model_id=prod_model.id,
                dealer_company_id=dealer_obj.id if dealer_obj else None,
                current_status=models.OrderStatus.IN_STOCK,
                etd=bl_date,
                eta=bl_date,
                actual_date=bl_date,
                is_corporate_stock=is_corp_stock,
                stock_type=stock_type,
                nc=nc_val,
                detail_spec=option_val,
                warehouse=normalized_location,
                price=price_val,
                dealer_order_date=po_date,
                rental_start_date=start_date,
                rental_expiry_date=end_date,
                remark=remarks_val,
                so_no=so_val
            )
            db.add(new_order)
            inserted_count += 1

    try:
        if inserted_count + updated_count > 0:
            record_system_data_update(db, source="POST /api/upload/stock-status", commit=False)
        db.commit()
    except Exception as e:
        db.rollback()
        return {
            "status": "error",
            "message": f"데이터베이스 저장 중 무결성 오류: {str(e)}",
            "total_rows": total_valid_rows,
            "inserted_count": 0,
            "updated_count": 0,
            "errors": [str(e)]
        }

    return {
        "status": "success" if not errors else "partial_success",
        "message": f"총 {total_valid_rows}건 처리 완료: 신규 등록 {inserted_count}건, 기존 갱신 {updated_count}건",
        "total_rows": total_valid_rows,
        "inserted_count": inserted_count,
        "updated_count": updated_count,
        "errors": errors[:50]
    }

# ==========================================
# 6. 주기 조절형 자동 ETA 알림 스케줄러 설정 API
# ==========================================
@app.get("/api/email-configs", response_model=List[schemas.EmailConfigOut])
def get_email_configs(db: Session = Depends(get_db), current_role: Optional[str] = Depends(get_current_role)):
    if current_role == "RSM":
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
    return db.query(models.EmailNotificationConfig).all()

@app.patch("/api/email-configs/{config_id}", response_model=schemas.EmailConfigOut)
def toggle_email_config(config_id: int, is_active: bool, db: Session = Depends(get_db), current_role: Optional[str] = Depends(get_current_role)):
    if current_role == "RSM":
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
    config = db.query(models.EmailNotificationConfig).filter(models.EmailNotificationConfig.id == config_id).first()
    if not config:
        raise HTTPException(status_code=404, detail="이메일 설정 규칙을 찾을 수 없습니다.")
    config.is_active = is_active
    db.commit()
    db.refresh(config)
    return config

@app.get("/api/system/test-email")
def test_system_email(to: Optional[str] = None):
    """
    Resend API 및 이메일 환경 설정을 즉시 진단하고 테스트 이메일을 발송합니다.
    브라우저나 curl로 https://<backend-domain>/api/system/test-email 호출 시 바로 진단 결과를 JSON으로 반환합니다.
    """
    from email_service import _clean_env_val, RESEND_API_KEY, FROM_EMAIL, SMTP_USER, SMTP_SERVER, send_email_via_resend_api
    
    target = to.strip() if to else None
    if not target:
        admin_emails = [e.strip() for e in os.environ.get("ADMIN_NOTIFICATION_EMAILS", "freelogin3975@gmail.com").split(";") if e.strip()]
        target = admin_emails[0] if admin_emails else "freelogin3975@gmail.com"

    curr_resend_key = _clean_env_val(os.environ.get("RESEND_API_KEY") or RESEND_API_KEY)
    curr_from = _clean_env_val(os.environ.get("FROM_EMAIL") or FROM_EMAIL or "WME Integrated Network System <noreply@wmeins.eu>")

    resend_result = None
    if curr_resend_key:
        resend_result = send_email_via_resend_api(
            [target],
            "[시스템 진단] Resend API 발송 테스트",
            f"WME SCM 시스템의 Resend API 연동 상태 검증 테스트 메일입니다.\n발신자: {curr_from}\n수신자: {target}\n시각: {datetime.utcnow().isoformat()}Z"
        )

    return {
        "status": "tested",
        "target_recipient": target,
        "resend_key_configured": bool(curr_resend_key),
        "resend_key_prefix": f"{curr_resend_key[:6]}...{curr_resend_key[-4:]}" if len(curr_resend_key) > 10 else ("EMPTY" if not curr_resend_key else "***"),
        "from_email_configured": curr_from,
        "resend_api_result": resend_result,
        "smtp_server": SMTP_SERVER,
        "smtp_user": SMTP_USER
    }




# ==========================================
# 7. 사업계획(KGI) API
# ==========================================
@app.get("/api/business-plans", response_model=List[schemas.BusinessPlanOut])
def get_business_plans(year: int = Query(...), db: Session = Depends(get_db), current_role: Optional[str] = Depends(get_current_role)):
    if current_role == "RSM":
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
    plans = db.query(models.BusinessPlan).filter(models.BusinessPlan.year == year).all()
    # Sort by month (1월, 2월 ... 12월) correctly
    def month_sort_key(plan):
        try:
            return int(plan.month.replace("월", ""))
        except:
            return 99
    return sorted(plans, key=month_sort_key)

@app.put("/api/business-plans/{year}")
def update_business_plans(year: int, plans_data: List[schemas.BusinessPlanCreate], db: Session = Depends(get_db), current_role: Optional[str] = Depends(get_current_role)):
    if current_role == "RSM":
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
    """
    해당 연도의 사업계획 12개월 데이터를 일괄 업데이트/생성
    """
    for data in plans_data:
        plan = db.query(models.BusinessPlan).filter(
            models.BusinessPlan.year == year,
            models.BusinessPlan.month == data.month
        ).first()
        
        if plan:
            plan.plan_eur = data.plan_eur
            plan.plan_krw = data.plan_krw
            plan.plan_qty = data.plan_qty
            plan.act_eur = data.act_eur
            plan.act_krw = data.act_krw
            plan.act_qty = data.act_qty
        else:
            plan = models.BusinessPlan(
                year=year,
                month=data.month,
                plan_eur=data.plan_eur,
                plan_krw=data.plan_krw,
                plan_qty=data.plan_qty,
                act_eur=data.act_eur,
                act_krw=data.act_krw,
                act_qty=data.act_qty
            )
            db.add(plan)
    
    db.commit()
    return {"status": "success", "message": f"{year}년 사업계획이 저장되었습니다."}

# ==========================================
# 8. 사용자 프로필 API (My Data)
# ==========================================
def _resolve_profile_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security),
    username: Optional[str] = Query(None, description="사용자명 또는 이메일 폴백 식별자"),
    db: Session = Depends(get_db)
) -> models.CustomUser:
    """
    AAL2 Bearer JWT 토큰이 제공되면 표준 AAL2 가드로 검증하고,
    미제공 시 쿼리 파라미터(이메일 또는 사용자명)로 조회합니다.
    """
    if credentials and credentials.credentials:
        return get_current_aal2_user(credentials=credentials, db=db)
    if username:
        clean_id = username.strip()
        user = db.query(models.CustomUser).filter(
            or_(
                func.lower(models.CustomUser.email) == clean_id.lower(),
                models.CustomUser.username == clean_id
            )
        ).first()
        if user:
            return user
    raise HTTPException(status_code=401, detail="인증 정보가 유효하지 않습니다. 다시 로그인해 주세요.")


@app.get("/api/v1/users/me", response_model=schemas.CustomUserOut)
def get_user_me(
    current_user: models.CustomUser = Depends(_resolve_profile_user)
):
    return current_user


@app.patch("/api/v1/users/me")
def update_user_me(
    payload: schemas.UpdateProfileRequest,
    current_user: models.CustomUser = Depends(_resolve_profile_user),
    db: Session = Depends(get_db)
):
    clean_name = (payload.username or "").strip()
    if len(clean_name) < 2:
        raise HTTPException(status_code=400, detail="사용자명은 최소 2자 이상 입력해 주세요.")

    current_user.username = clean_name
    if payload.department is not None:
        current_user.department = payload.department.strip()

    db.commit()
    db.refresh(current_user)
    return {
        "id": current_user.id,
        "message": "개인정보(사용자명)가 성공적으로 저장되었습니다.",
        "email": current_user.email,
        "username": current_user.username,
        "role": current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role),
        "department": current_user.department,
        "dealer_company_id": current_user.dealer_company_id,
        "dealer_company": current_user.dealer_company
    }


@app.post("/api/v1/users/me/change-password")
def change_password(
    payload: schemas.ChangePasswordRequest,
    current_user: models.CustomUser = Depends(_resolve_profile_user),
    db: Session = Depends(get_db)
):
    if not current_user.password_hash or not pwd_context.verify(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="현재 비밀번호가 일치하지 않습니다.")

    if payload.confirm_password is not None and payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="새 비밀번호가 일치하지 않습니다.")

    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="새 비밀번호는 최소 8자 이상이어야 합니다.")

    current_user.password_hash = pwd_context.hash(payload.new_password)
    db.commit()
    return {"status": "success", "message": "비밀번호가 안전하게 변경되었습니다."}


# ==========================================
# 9. 표준 프로토콜 직렬 2단계 인증(AAL1 -> AAL2), 초대 수락 및 비밀번호 분실·재설정 API
# ==========================================
import base64
import json


def _parse_user_mfa_binding(raw_uid: Optional[str]) -> dict:
    """
    CustomUser.supabase_uid 컬럼에서 다중 기기 WebAuthn Credential ID 목록(creds),
    Supabase UID 목록(su) 및 브라우저 호환 2차 숫자 패스키 해시(pin)를 파싱합니다.
    기존 단일 문자열(Supabase UUID)과도 100% 하위 호환됩니다.
    """
    default_data = {"su": [], "creds": [], "pin": None}
    if not raw_uid or not str(raw_uid).strip():
        return default_data
    text_val = str(raw_uid).strip()
    if text_val.startswith("wme_mfa:"):
        try:
            parsed = json.loads(text_val[len("wme_mfa:"):])
            return {
                "su": list(parsed.get("su") or []),
                "creds": list(parsed.get("creds") or []),
                "pin": parsed.get("pin")
            }
        except Exception:
            return default_data
    return {"su": [text_val], "creds": [text_val], "pin": None}


def _serialize_user_mfa_binding(user_id: int, mfa_data: dict) -> Optional[str]:
    su_list = list(dict.fromkeys([str(x) for x in (mfa_data.get("su") or []) if x]))[:10]
    creds_list = list(dict.fromkeys([str(x) for x in (mfa_data.get("creds") or []) if x]))[:20]
    pin_val = mfa_data.get("pin")
    if not su_list and not creds_list and not pin_val:
        return None
    payload = {
        "u": user_id,
        "su": su_list,
        "creds": creds_list,
        "pin": pin_val
    }
    return "wme_mfa:" + json.dumps(payload, separators=(",", ":"))


@app.post("/api/v1/auth/accept-invite", dependencies=[Depends(rate_limit("auth_accept_invite", 5, 60))])
def accept_invite_and_set_initial_password(
    payload: schemas.AcceptInviteRequest,
    db: Session = Depends(get_db)
):
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters long.")

    try:
        unverified = jwt.decode(payload.invite_token, options={"verify_signature": False})
        user_id = int(unverified.get("sub", 0))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invitation link.")

    user = db.query(models.CustomUser).filter(models.CustomUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found.")

    if getattr(user, "anonymized_at", None) is not None:
        raise HTTPException(status_code=403, detail="This account has been anonymized and permanently deactivated.")

    if hasattr(user, "is_active") and user.is_active is False:
        raise HTTPException(status_code=403, detail="Your account has been deactivated. Please contact the administrator.")

    if user.password_hash is not None:
        raise HTTPException(status_code=400, detail="This invitation link has already been used.")

    # 서명 및 48시간 유효기간 검증 (Stateless Dynamic HMAC)
    dynamic_secret = f"{JWT_SECRET}:INVITE_PENDING"
    try:
        verified = jwt.decode(payload.invite_token, dynamic_secret, algorithms=[ALGORITHM])
        if verified.get("scope") != "account_invite":
            raise HTTPException(status_code=400, detail="Invalid invitation token.")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=400, detail="Invitation link has expired (48-hour limit). Please request a new invitation.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=400, detail="Invalid invitation link.")

    # 초기 비밀번호 해싱 저장 (이 순간 dynamic_secret이 바뀌어 초대 링크는 즉시 자동 폐기됨)
    user.password_hash = pwd_context.hash(payload.new_password)
    if payload.username and payload.username.strip():
        user.username = payload.username.strip()
    db.commit()

    # 모바일 제스처 만료 방지를 위해 1단계에서 WebAuthn 챌린지를 사전 발급(Pre-fetch)
    webauthn_challenge = secrets.token_urlsafe(32)
    pre_auth_token = create_jwt_token(
        data={"sub": str(user.id), "email": user.email, "challenge": webauthn_challenge},
        expires_delta=timedelta(minutes=5),
        scope="mfa_pending",
        aal="aal1"
    )

    return {
        "status": "INITIAL_PASSWORD_SET",
        "next_step": "PASSKEY_ENROLL",
        "pre_auth_token": pre_auth_token,
        "email": user.email,
        "user_id": str(user.id),
        "display_name": user.username or user.email.split("@")[0],
        "webauthn_challenge": webauthn_challenge,
        "registered_credential_ids": [],
        "has_passkey": False,
        "has_webauthn_cred": False,
        "has_pin_passkey": False,
        "message": "초기 비밀번호가 설정되었습니다. 이어서 2단계 패스키 기기 등록을 진행해 주세요."
    }


@app.post("/api/v1/auth/login", dependencies=[Depends(rate_limit("auth_login", 5, 60))])
def step1_email_password_login(payload: schemas.EmailLoginRequest, db: Session = Depends(get_db)):
    email_clean = payload.email.strip().lower()

    # 텍스트 아이디 조회를 완전히 배제하고 오직 이메일(email)로만 계정 식별
    user = db.query(models.CustomUser).filter(
        func.lower(models.CustomUser.email) == email_clean
    ).first()

    if not user:
        raise HTTPException(status_code=401, detail="Invalid email address or password.")

    if getattr(user, "anonymized_at", None) is not None:
        raise HTTPException(status_code=403, detail="This account has been anonymized and permanently deactivated.")

    if hasattr(user, "is_active") and user.is_active is False:
        raise HTTPException(status_code=403, detail="Your account has been deactivated. Please contact the administrator.")

    if not user.password_hash:
        raise HTTPException(
            status_code=403,
            detail="Account invitation pending. Please set your password using the invitation link sent to your email."
        )

    if not pwd_context.verify(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email address or password.")

    # 기존 평문 비밀번호였던 경우 자동으로 암호화 해시로 업그레이드
    if not user.password_hash.startswith(("pbkdf2_sha256$", "$2a$", "$2b$", "$2y$")):
        user.password_hash = pwd_context.hash(payload.password)
        db.commit()

    mfa_data = _parse_user_mfa_binding(user.supabase_uid)
    has_any_passkey = bool(mfa_data["creds"] or mfa_data["su"] or mfa_data["pin"])

    # 모바일 브라우저(iOS WebKit 등) 터치 제스처 만료 방지를 위해 1단계 완료 즉시 WebAuthn 챌린지 사전 발급
    webauthn_challenge = secrets.token_urlsafe(32)
    pre_auth_token = create_jwt_token(
        data={"sub": str(user.id), "email": user.email, "challenge": webauthn_challenge},
        expires_delta=timedelta(minutes=5),
        scope="mfa_pending",
        aal="aal1"
    )

    return {
        "status": "MFA_REQUIRED",
        "next_step": "PASSKEY_VERIFY" if has_any_passkey else "PASSKEY_ENROLL",
        "pre_auth_token": pre_auth_token,
        "email": user.email,
        "user_id": str(user.id),
        "display_name": user.username or user.email.split("@")[0],
        "webauthn_challenge": webauthn_challenge,
        "registered_credential_ids": mfa_data["creds"],
        "has_passkey": has_any_passkey,
        "has_webauthn_cred": len(mfa_data["creds"]) > 0,
        "has_pin_passkey": bool(mfa_data["pin"])
    }


@app.post("/api/v1/auth/verify-2fa", dependencies=[Depends(rate_limit("auth_verify_2fa", 5, 60))])
def step2_verify_passkey_and_issue_session(payload: schemas.Verify2FARequest, db: Session = Depends(get_db)):
    # 1. 1단계 Pre-Auth 토큰 검증
    try:
        pre_payload = jwt.decode(payload.pre_auth_token, JWT_SECRET, algorithms=[ALGORITHM])
        if pre_payload.get("scope") != "mfa_pending" or pre_payload.get("aal") != "aal1":
            raise HTTPException(status_code=403, detail="Invalid Step 1 authentication token.")
        user_id = int(pre_payload.get("sub"))
        expected_challenge = pre_payload.get("challenge")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Step 1 authentication session expired (5 min). Please log in again from Step 1.")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid Step 1 authentication token.")

    user = db.query(models.CustomUser).filter(models.CustomUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    if getattr(user, "anonymized_at", None) is not None:
        raise HTTPException(status_code=403, detail="This account has been anonymized and permanently deactivated.")

    if hasattr(user, "is_active") and user.is_active is False:
        raise HTTPException(status_code=403, detail="Your account has been deactivated. Please contact the administrator.")

    mfa_data = _parse_user_mfa_binding(user.supabase_uid)
    verified_2fa = False

    # 2-A. 표준 W3C WebAuthn 생체/기기 패스키 검증 (PC Windows Hello, 모바일 Face ID / 지문 / 기기 암호)
    if payload.webauthn_credential:
        cred = payload.webauthn_credential
        cred_id = str(cred.get("id") or cred.get("rawId") or "").strip()
        resp_obj = cred.get("response") or {}
        client_data_b64 = str(cred.get("clientDataJSON") or resp_obj.get("clientDataJSON") or "").strip()

        if not cred_id or not client_data_b64:
            raise HTTPException(status_code=400, detail="Invalid device passkey response data.")

        try:
            padded = client_data_b64 + "=" * ((4 - len(client_data_b64) % 4) % 4)
            client_data_raw = base64.urlsafe_b64decode(padded.encode("ascii"))
            client_data = json.loads(client_data_raw.decode("utf-8"))
        except Exception:
            raise HTTPException(status_code=400, detail="Failed to parse passkey clientDataJSON.")

        ceremony_type = client_data.get("type")
        if ceremony_type not in ("webauthn.create", "webauthn.get"):
            raise HTTPException(status_code=401, detail="Invalid WebAuthn ceremony type.")

        if expected_challenge:
            received_challenge = str(client_data.get("challenge") or "").rstrip("=")
            expected_norm = str(expected_challenge).rstrip("=")
            if received_challenge != expected_norm:
                raise HTTPException(status_code=401, detail="Passkey challenge mismatch or expired. Please try again.")

        # 다중 기기(PC + 모바일 여러 브라우저) 지원을 위해 Credential ID를 사용자 계정에 추가 바인딩
        if cred_id not in mfa_data["creds"]:
            mfa_data["creds"].append(cred_id)

        # 선택적으로 숫자 패스키(PIN)도 함께 전달된 경우 동시에 저장
        if payload.passkey_pin:
            pin_clean = str(payload.passkey_pin).strip()
            if pin_clean.isdigit() and 4 <= len(pin_clean) <= 8 and not mfa_data.get("pin"):
                mfa_data["pin"] = pwd_context.hash(pin_clean)

        user.supabase_uid = _serialize_user_mfa_binding(user.id, mfa_data)
        db.commit()
        verified_2fa = True

    # 2-B. 브라우저 무관 2차 숫자 패스키(PIN) 검증 (구글앱 인앱 브라우저·크롬·엣지·PC 공통 호환)
    elif payload.passkey_pin:
        pin_clean = str(payload.passkey_pin).strip()
        if not pin_clean.isdigit() or not (4 <= len(pin_clean) <= 8):
            raise HTTPException(status_code=400, detail="PIN passkey must be 4 to 8 digits.")

        if mfa_data.get("pin"):
            if not pwd_context.verify(pin_clean, mfa_data["pin"]):
                raise HTTPException(status_code=401, detail="Invalid PIN passkey.")
        else:
            # 최초 숫자 패스키 등록 (1단계 이메일+비밀번호 검증을 통과한 직후 본인의 2차 숫자 패스키 설정)
            mfa_data["pin"] = pwd_context.hash(pin_clean)
            user.supabase_uid = _serialize_user_mfa_binding(user.id, mfa_data)
            db.commit()

        verified_2fa = True

    # 2-C. 레거시 Supabase WebAuthn/Passkey JWT 검증 호환 유지
    elif payload.supabase_access_token:
        supa_payload = verify_supabase_token(payload.supabase_access_token)
        supa_uid = supa_payload.get("sub")
        supa_email = (supa_payload.get("email") or "").strip().lower()

        if supa_email and supa_email != user.email.strip().lower():
            raise HTTPException(
                status_code=403,
                detail="Step 1 login email does not match Step 2 passkey account."
            )

        if supa_uid and supa_uid not in mfa_data["su"]:
            mfa_data["su"].append(supa_uid)
        if supa_uid and supa_uid not in mfa_data["creds"]:
            mfa_data["creds"].append(supa_uid)

        user.supabase_uid = _serialize_user_mfa_binding(user.id, mfa_data)
        db.commit()
        verified_2fa = True

    if not verified_2fa:
        raise HTTPException(status_code=400, detail="Step 2 passkey credentials were not provided.")

    # 실제 로그인(1·2단계 인증) 완료 시 최근 접속일시 업데이트
    user.last_login_at = datetime.utcnow()
    db.commit()

    role_str = user.role.value if hasattr(user.role, "value") else str(user.role)

    # 3. 1·2단계 모두 통과 -> 최종 AAL2 Access Token 발급 (8시간 유효)
    access_token = create_jwt_token(
        data={
            "sub": str(user.id),
            "email": user.email,
            "role": role_str,
            "dealer_company_id": user.dealer_company_id
        },
        expires_delta=timedelta(hours=8),
        scope="authenticated",
        aal="aal2"
    )

    # 사용자명(username)이 아직 기입되지 않았거나 이메일과 동일한 경우 프로필 설정 유도 플래그 전달
    needs_profile_name = not user.username or ("@" in user.username)

    return {
        "status": "AUTHENTICATED",
        "access_token": access_token,
        "email": user.email,
        "username": user.username or "",
        "role": role_str,
        "dealer_company_id": user.dealer_company_id,
        "dealer_company_name": user.dealer_company.name if user.dealer_company else None,
        "needs_profile_setup": needs_profile_name
    }


@app.post("/api/v1/auth/forgot-password", dependencies=[Depends(rate_limit("auth_forgot_password", 3, 900))])
def forgot_password(payload: schemas.ForgotPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(models.CustomUser).filter(
        func.lower(models.CustomUser.email) == payload.email.strip().lower()
    ).first()

    if (
        user
        and getattr(user, "is_active", True)
        and getattr(user, "anonymized_at", None) is None
        and user.password_hash
    ):
        # 현재 password_hash를 서명 키에 결합 -> 비밀번호 변경 즉시 토큰 자동 무효화(1회용 보장)
        dynamic_secret = f"{JWT_SECRET}:{user.password_hash}"
        reset_token = jwt.encode(
            {
                "sub": str(user.id),
                "email": user.email,
                "scope": "password_reset",
                "exp": datetime.now(timezone.utc) + timedelta(minutes=15)
            },
            dynamic_secret,
            algorithm=ALGORITHM
        )
        reset_link = f"{FRONTEND_URL}/login?reset_token={reset_token}"
        send_password_reset_email(
            to_email=user.email,
            username=user.username or user.email,
            reset_link=reset_link
        )

    return {"message": "If this email is registered, a password reset link has been sent. (Valid for 15 minutes)"}


@app.post("/api/v1/auth/reset-password", dependencies=[Depends(rate_limit("auth_reset_password", 5, 60))])
def reset_password(payload: schemas.ResetPasswordRequest, db: Session = Depends(get_db)):
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters long.")

    try:
        unverified = jwt.decode(payload.token, options={"verify_signature": False})
        user_id = int(unverified.get("sub", 0))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid password reset link.")

    user = db.query(models.CustomUser).filter(models.CustomUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=400, detail="Account not found.")

    if getattr(user, "anonymized_at", None) is not None or not user.password_hash:
        raise HTTPException(status_code=403, detail="This account has been anonymized and permanently deactivated.")

    if hasattr(user, "is_active") and user.is_active is False:
        raise HTTPException(status_code=403, detail="Your account has been deactivated. Please contact the administrator.")

    dynamic_secret = f"{JWT_SECRET}:{user.password_hash}"
    try:
        verified = jwt.decode(payload.token, dynamic_secret, algorithms=[ALGORITHM])
        if verified.get("scope") != "password_reset":
            raise HTTPException(status_code=400, detail="Invalid token scope.")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=400, detail="Password reset link has expired (15-minute limit).")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=400, detail="This reset link has already been used or has expired.")

    user.password_hash = pwd_context.hash(payload.new_password)
    db.commit()
    return {"message": "Your password has been successfully reset. Please sign in with your email and new password."}

# ==========================================
# 10. 문서 다운로드 API
# ==========================================
@app.get("/api/documents/{filename}/download", summary="문서 파일 다운로드")
def download_document(filename: str):
    url = default_storage.get_download_url(filename)
    if url:
        return RedirectResponse(url=url)
        
    file_path = default_storage.get_file_path(filename)
    if file_path:
        return FileResponse(path=file_path, filename=filename)
        
    raise HTTPException(status_code=404, detail="File not found")

# ==========================================
# 11. 화물 디테일 (Cargo Details) API
# ==========================================
@app.get("/api/cargo-details/{serial_number}", response_model=List[schemas.CargoDetailOut])
def get_cargo_detail(
    serial_number: str,
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(get_current_aal2_user)
):
    clean_sn = (serial_number or "").strip().upper()
    if not clean_sn:
        raise HTTPException(status_code=404, detail="Cargo detail not found for this S/N")

    # [RBAC 강제 격리] DEALER 역할은 본인 딜러사 소유 장비(Order)의 CargoDetail만 조회 허용
    if _is_dealer_user(current_user):
        if not current_user.dealer_company_id:
            raise HTTPException(status_code=403, detail="해당 장비의 화물 상세 정보에 대한 열람 권한이 없습니다.")
        owns_order = db.query(models.Order.id).filter(
            func.upper(func.trim(models.Order.serial_number)) == clean_sn,
            models.Order.dealer_company_id == current_user.dealer_company_id
        ).first()
        if not owns_order:
            raise HTTPException(status_code=403, detail="본인 딜러사 소속 장비의 화물 상세 정보만 조회할 수 있습니다.")

    cargo_details = db.query(models.CargoDetail).filter(
        func.upper(func.trim(models.CargoDetail.serial_number)) == clean_sn
    ).all()
    if not cargo_details:
        raise HTTPException(status_code=404, detail="Cargo detail not found for this S/N")
    cargo_details.sort(key=cargo_detail_sort_key)
    return cargo_details


@app.post("/api/upload/excel-cargo")
async def upload_excel_cargo_bulk(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: models.CustomUser = Depends(_require_admin_user),
):
    """
    [관리자 전용] 화물정보(Cargo Details) 엑셀 대량 업로드 API.
    - 표준 헤더: Dealer - S/O - Model - S/N - P/O - Item - Box No - Dimension (L/W/H mm) - NW(kg) - GW(kg)
    - Dimension(mm)은 cm 규격('L x W x H CM')으로 자동 변환하여 저장합니다.
    - 순수 화물정보 등록 전용(source='EXCEL_BULK')으로 주문 진행상황을 변경하지 않으며,
      기존 동일 (S/N + Item + Box No) 데이터는 유지(중복 건너뛰기)합니다.
    """
    filename = (file.filename or "").strip()
    if not filename.lower().endswith((".xlsx", ".xls")):
        return {
            "status": "error",
            "message": "엑셀 파일(.xlsx, .xls)만 업로드 가능합니다.",
            "total_rows": 0,
            "inserted_count": 0,
            "skipped_duplicates": 0,
            "error_count": 1,
            "errors": ["지원 형식: .xlsx, .xls"],
            "warnings": [],
        }

    content = await file.read()
    if not content:
        return {
            "status": "error",
            "message": "업로드된 파일이 비어 있습니다.",
            "total_rows": 0,
            "inserted_count": 0,
            "skipped_duplicates": 0,
            "error_count": 1,
            "errors": ["파일 내용을 확인해주세요."],
            "warnings": [],
        }

    try:
        return import_cargo_details_from_excel(content, filename, db)
    except Exception as e:
        db.rollback()
        logger.error(f"[Cargo Excel Bulk] Upload failed for {filename}: {e}")
        return {
            "status": "error",
            "message": f"화물정보 엑셀 처리 중 오류가 발생했습니다: {str(e)}",
            "total_rows": 0,
            "inserted_count": 0,
            "skipped_duplicates": 0,
            "error_count": 1,
            "errors": [str(e)],
            "warnings": [],
        }

# ==========================================
# 12. Cloudflare R2 Webhook (AI Data Extraction)
# ==========================================
from fastapi import BackgroundTasks, Request
import ai_cargo_parser

@app.post("/api/upload/pdf-cargo")
async def upload_pdf_cargo(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_role: Optional[str] = Depends(get_current_role)
):
    if current_role == "RSM":
        from fastapi import HTTPException
        raise HTTPException(status_code=403, detail="접근 권한이 없습니다.")
        
    if not file.filename.lower().endswith('.pdf'):
        return {"status": "error", "message": "PDF 파일만 업로드 가능합니다."}
    
    content = await file.read()
    file_key = f"Einlagerung-TCO/{file.filename}"
    
    try:
        from storage import default_storage
        import os
        if hasattr(default_storage, 's3_client'):
            default_storage.s3_client.put_object(
                Bucket=default_storage.bucket_name,
                Key=file_key,
                Body=content,
                ContentType="application/pdf"
            )
        else:
            file_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "documents", file.filename)
            os.makedirs(os.path.dirname(file_path), exist_ok=True)
            with open(file_path, "wb") as f:
                f.write(content)
            file_key = file.filename
            
        import ai_cargo_parser
        parse_result = await ai_cargo_parser.process_file_event(file_key, file_bytes=content)
        if parse_result.get("status") == "error":
            return {
                "status": "error",
                "message": f"[{file.filename}] 입고증 PDF 분석 중 오류가 발생했습니다: {parse_result.get('error', '알 수 없는 오류')}",
                **parse_result,
            }

        promoted_pos = parse_result.get("updated_pos") or []
        extracted_cnt = parse_result.get("extracted_items", 0)
        matched_cnt = parse_result.get("matched_orders", 0)
        if promoted_pos:
            msg = (
                f"[{file.filename}] 입고증 분석 완료 — 화물정보 {extracted_cnt}건 추출, "
                f"P/O {', '.join(promoted_pos)} 진행상황이 [입고(IN_STOCK)] 단계로 자동 전환되었습니다."
            )
        elif matched_cnt > 0:
            msg = (
                f"[{file.filename}] 입고증 분석 완료 — 화물정보 {extracted_cnt}건 추출, "
                f"매칭 P/O {matched_cnt}건의 입고 정보가 반영되었습니다."
            )
        else:
            msg = (
                f"[{file.filename}] 파일 업로드 및 분석이 완료되었으나 시스템에 매칭되는 P/O(S/N)가 없습니다. "
                f"(추출 항목 {extracted_cnt}건)"
            )

        return {
            "status": "success",
            "message": msg,
            **parse_result,
        }
    except Exception as e:
        return {"status": "error", "message": f"업로드 실패: {str(e)}"}

@app.post("/api/webhooks/r2-upload", status_code=202)
async def r2_upload_webhook(request: Request, background_tasks: BackgroundTasks):
    try:
        payload = await request.json()
        file_key = None
        
        if "Records" in payload and len(payload["Records"]) > 0:
            file_key = payload["Records"][0].get("s3", {}).get("object", {}).get("key")
        elif "object" in payload and "key" in payload["object"]:
            file_key = payload["object"]["key"]
        elif "key" in payload:
            file_key = payload["key"]
        elif "object_key" in payload:
            file_key = payload["object_key"]
            
        if file_key:
            background_tasks.add_task(ai_cargo_parser.process_file_event, file_key)
            return {"status": "Accepted", "message": f"Processing {file_key} in background"}
        else:
            print("[Webhook] No file key found in payload:", payload)
            return {"status": "Accepted", "message": "No file key found, but request accepted"}
    except Exception as e:
        print(f"[Webhook Error] {e}")
        return {"status": "Accepted", "message": "Webhook received with error in payload parsing"}

# ==========================================
# 13. TrackCargo Webhook 엔드포인트
# ==========================================
@app.post("/api/webhooks/trackcargo")
async def trackcargo_webhook(request: Request, db: Session = Depends(get_db)):
    try:
        payload = await request.json()
        print(f"[TrackCargo Webhook] Received payload: {payload}")
        
        mbl_no = payload.get("mbl_no") or payload.get("mblNo") or payload.get("trackingId")
        trackcargo_order_id = payload.get("orderId") or payload.get("trackcargo_order_id")
        
        # data 필드 내부에 있을 경우
        if "data" in payload and isinstance(payload["data"], dict):
            data = payload["data"]
            mbl_no = mbl_no or data.get("mbl_no") or data.get("mblNo") or data.get("trackingId")
            trackcargo_order_id = trackcargo_order_id or data.get("orderId")
        
        if not trackcargo_order_id and not mbl_no:
            return {"status": "ignored", "message": "No identifiers found (mbl_no or orderId)"}

        shipment = None
        if trackcargo_order_id:
            shipment = db.query(models.Shipment).filter(
                models.Shipment.trackcargo_order_id == trackcargo_order_id
            ).first()
        if not shipment and mbl_no:
            shipment = find_existing_shipment(db, mbl_no)
        if not shipment:
            return {"status": "error", "message": "Shipment not found in DB"}
            
        # 연동된 order ID 저장
        if trackcargo_order_id and shipment.trackcargo_order_id != trackcargo_order_id:
            shipment.trackcargo_order_id = trackcargo_order_id
            
        data_source = payload.get("data", payload)
        
        # 업데이트할 필드 파싱 및 할당
        status_val = data_source.get("status")
        if status_val:
            shipment.trackcargo_status = status_val
            
        vessel = data_source.get("vessel")
        if vessel:
            shipment.vessel = vessel
            
        pol = data_source.get("pol")
        if pol:
            shipment.pol = pol
            
        pod = data_source.get("pod")
        if pod:
            shipment.pod = pod
            
        etd_str = data_source.get("estimatedDeparture") or data_source.get("etd") or data_source.get("polDeparture")
        if etd_str:
            try:
                # 'Z' 처리 등 ISO 포맷 파싱
                dt = datetime.fromisoformat(etd_str.replace('Z', '+00:00'))
                shipment.etd = dt.replace(tzinfo=None)
            except Exception as e:
                print(f"[TrackCargo Webhook] ETD parsing error: {e}")
                
        eta_str = data_source.get("estimatedArrival") or data_source.get("eta") or data_source.get("finalPortArrival") or data_source.get("podArrival")
        if eta_str:
            try:
                dt = datetime.fromisoformat(eta_str.replace('Z', '+00:00'))
                shipment.eta = dt.replace(tzinfo=None)
            except Exception as e:
                print(f"[TrackCargo Webhook] ETA parsing error: {e}")

        ata_str = data_source.get("actualArrival") or data_source.get("ata") or data_source.get("podActualArrival")
        if ata_str:
            try:
                dt = datetime.fromisoformat(ata_str.replace('Z', '+00:00'))
                shipment.ata = dt.replace(tzinfo=None)
            except Exception as e:
                print(f"[TrackCargo Webhook] ATA parsing error: {e}")
                
        shipment.trackcargo_last_sync = datetime.utcnow()
        
        # 연관된 Order 들의 ETD/ETA/Actual 공유 및 5단계 진행상황 자동 전환 (IN_STOCK 이상·완료·수동 롤백 보호)
        active_order_ids = [
            o.id for o in shipment.orders
            if o.id is not None
            and o.current_status not in (
                models.OrderStatus.IN_STOCK,
                models.OrderStatus.DISPATCHED,
                models.OrderStatus.SOLD,
            )
            and getattr(o, "is_timeline_completed", False) is not True
        ]
        rollbacks_by_order = get_latest_manual_rollbacks(db, active_order_ids)
        actor_user_id = _resolve_system_actor_id(db)
        for order in shipment.orders:
            if getattr(order, "is_timeline_completed", False) is True:
                continue
            rb_info = rollbacks_by_order.get(order.id)
            rb_matches = bool(rb_info and rb_info[1] == order.current_status)
            rb_blocks_arrived = bool(
                rb_matches
                and UNIFIED_ORDER_STATUS_RANK.get(models.OrderStatus.ARRIVED, 0)
                >= UNIFIED_ORDER_STATUS_RANK.get(rb_info[0], 0)
            )
            sync_order_with_trackcargo_shipment(
                order,
                shipment,
                db=db,
                actor_user_id=actor_user_id,
                manually_rolled_back=rb_blocks_arrived,
            )
            apply_auto_order_status(
                order,
                db=db,
                shipment=shipment,
                actor_user_id=actor_user_id,
                trigger_source="TrackCargo Webhook",
                respect_manual_rollback=True,
                rolled_back_from_status=(rb_info[0] if rb_matches else None),
                rollback_prefetched=True,
            )
                
        db.commit()
        return {"status": "success", "message": f"Shipment {shipment.mbl_no} successfully updated"}
        
    except Exception as e:
        print(f"[TrackCargo Webhook Error] {e}")
        db.rollback()
        return {"status": "error", "message": str(e)}


# ==========================================
# AI 에이전트 기반 본사 Sales List 엑셀 추출 및 PostgreSQL 동기화 라우터
# ==========================================
from erp_upload_router import create_erp_sync_router

app.include_router(
    create_erp_sync_router(auth_dependency=_require_non_dealer)
)

# ==========================================
# 창고 출고증 이메일 자동 수집 및 R2·ERP 연동 라우터
# ==========================================
from warehouse_inbound_router import create_warehouse_inbound_router

app.include_router(
    create_warehouse_inbound_router(
        auth_dependency=_require_non_dealer,
        viewer_auth_dependency=get_current_aal2_user,
    )
)


# ==========================================
# 영업 인콰이어리(Sales Inquiry) 관리 및 본사 월간 보고 라우터
# ==========================================
from routers.inquiries import create_inquiries_router

app.include_router(
    create_inquiries_router(
        auth_dependency=get_current_aal2_user,
        admin_dependency=_require_admin_user,
        non_dealer_dependency=_require_non_dealer,
    )
)


@app.get("/erp-sync-ui", include_in_schema=False)
async def serve_erp_sync_ui():
    template_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "templates", "erp_sync_ui.html")
    if not os.path.exists(template_path):
        raise HTTPException(status_code=404, detail="ERP Sync UI template not found")
    return FileResponse(template_path)


