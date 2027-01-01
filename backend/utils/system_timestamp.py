from datetime import datetime, timedelta, timezone
import logging
from typing import Dict, Optional
from sqlalchemy import func
from sqlalchemy.orm import Session

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None

import models

logger = logging.getLogger(__name__)

LAST_DATA_UPDATED_KEY = "last_data_updated_at"

# HTTP 미들웨어에서 자동 기록할 운영 데이터 변경 경로 접두어
# (업로드·동기화 중 HTTP 200 내 0건/오류 응답이 가능한 경로는 각 핸들러 커밋 시 명시 기록)
_EXPLICIT_TRACKED_PATHS = frozenset({
    "/api/upload/excel",
    "/api/upload/excel-cargo",
    "/api/upload/stock-status",
    "/api/erp-sync/apply",
    "/api/erp-sync/enrich/apply",
    "/api/v1/inquiries/import-excel",
})

_MIDDLEWARE_TRACKED_PREFIXES = (
    "/api/orders",
    "/api/shipments",
    "/api/admin/shipments",
    "/api/promotions",
    "/api/warehouse",
    "/api/business-plans",
    "/api/upload/pdf-cargo",
    "/api/webhooks/r2-upload",
    "/api/webhooks/trackcargo",
    "/api/v1/tracking/sync-now",
    "/api/v1/inquiries",
    "/api/v1/settings/exchange-rates",
)


def _get_eu_tz():
    """유럽 법인 기준 시간대(Europe/Berlin)를 반환합니다. Windows 등 tzdata 미설치 환경은 안전 폴백합니다."""
    if ZoneInfo is not None:
        try:
            return ZoneInfo("Europe/Berlin")
        except Exception:
            pass
    try:
        return datetime.now().astimezone().tzinfo or timezone(timedelta(hours=1))
    except Exception:
        return timezone(timedelta(hours=1))


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def format_timestamp_date(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    utc_dt = _ensure_utc(dt)
    local_dt = utc_dt.astimezone(_get_eu_tz())
    return local_dt.strftime("%Y-%m-%d")


def format_timestamp_iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    utc_dt = _ensure_utc(dt)
    return utc_dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def should_track_http_mutation(method: str, path: str) -> bool:
    """운영 데이터(주문/재고/창고/선적/프로모션/문서/사업계획)를 변경하는 HTTP 요청인지 판별합니다."""
    if (method or "").upper() not in ("POST", "PUT", "PATCH", "DELETE"):
        return False

    norm_path = (path or "").rstrip("/")
    if not norm_path or norm_path.endswith("/preview"):
        return False
    if norm_path in _EXPLICIT_TRACKED_PATHS:
        return False

    for prefix in _MIDDLEWARE_TRACKED_PREFIXES:
        if norm_path == prefix or norm_path.startswith(prefix + "/"):
            return True
    return False


def record_system_data_update(
    db: Session,
    source: str = "api",
    commit: bool = True,
    now_utc: Optional[datetime] = None,
) -> datetime:
    """
    시스템 운영 데이터의 최종 업데이트 시각을 system_metadata 테이블에 기록합니다.
    commit=False로 호출하면 호출자의 트랜잭션에 함께 원자적으로 커밋됩니다.
    """
    ts = (now_utc or datetime.utcnow()).replace(tzinfo=None)
    iso_val = format_timestamp_iso(ts)
    clean_source = (source or "api")[:120]

    row = db.query(models.SystemMetadata).filter(
        models.SystemMetadata.key == LAST_DATA_UPDATED_KEY
    ).first()
    if row is None:
        row = models.SystemMetadata(
            key=LAST_DATA_UPDATED_KEY,
            value=iso_val,
            source=clean_source,
            updated_at=ts,
        )
        db.add(row)
    else:
        row.value = iso_val
        row.source = clean_source
        row.updated_at = ts

    if commit:
        db.commit()
    return ts


def _compute_fallback_last_updated(db: Session) -> Optional[datetime]:
    """
    최초 배포 직후 아직 system_metadata에 기록이 없는 경우,
    기존 운영 테이블들의 최신 변경/등록 시각을 조회해 합리적인 초기 타임스탬프를 산출합니다.
    """
    candidates = []
    queries = (
        db.query(func.max(models.Order.created_at)),
        db.query(func.max(models.Order.current_status_changed_at)),
        db.query(func.max(models.OrderStatusHistory.changed_at)),
        db.query(func.max(models.Shipment.created_at)),
        db.query(func.max(models.PromotionInventory.created_at)),
        db.query(func.max(models.OrderDocument.created_at)),
        db.query(func.max(models.BusinessPlan.updated_at)),
        db.query(func.max(models.SalesInquiry.updated_at)),
    )
    for q in queries:
        try:
            val = q.scalar()
            if isinstance(val, datetime):
                candidates.append(_ensure_utc(val))
        except Exception:
            continue
    return max(candidates) if candidates else None


def get_system_last_updated(db: Session) -> Dict[str, Optional[str]]:
    """
    시스템 데이터 최종 업데이트 시각(ISO UTC)과 표기용 날짜(YYYY-MM-DD, Europe/Berlin)를 반환합니다.
    """
    row = None
    try:
        row = db.query(models.SystemMetadata).filter(
            models.SystemMetadata.key == LAST_DATA_UPDATED_KEY
        ).first()
    except Exception as exc:
        logger.warning("[Timestamp] Failed to read system_metadata: %s", exc)
        db.rollback()

    if row is not None and row.updated_at is not None:
        return {
            "updated_at": format_timestamp_iso(row.updated_at),
            "updated_date": format_timestamp_date(row.updated_at),
            "source": row.source,
        }

    fallback_dt = _compute_fallback_last_updated(db)
    if fallback_dt is not None:
        return {
            "updated_at": format_timestamp_iso(fallback_dt),
            "updated_date": format_timestamp_date(fallback_dt),
            "source": "db_snapshot",
        }

    return {
        "updated_at": None,
        "updated_date": None,
        "source": None,
    }
