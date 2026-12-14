from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
import sqlite3
import os
from dotenv import load_dotenv

# .env 파일이 있으면 환경 변수로 로드합니다.
load_dotenv()

# 환경 변수에서 DATABASE_URL을 가져오고, 없으면 로컬 SQLite 경로를 기본값으로 사용합니다.
SQLALCHEMY_DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:///./scm_erp.db")

# 1. 로컬 SQLite 환경일 경우에만 기존 파일 조작 및 수동 마이그레이션 스크립트를 실행합니다.
if SQLALCHEMY_DATABASE_URL.startswith("sqlite"):
    try:
        db_path = os.path.join(os.path.dirname(__file__), 'scm_erp.db')
        if os.path.exists(db_path):
            conn = sqlite3.connect(db_path)
            c = conn.cursor()
            c.execute("UPDATE orders SET current_status = 'SHIPPING' WHERE current_status = 'READY_FOR_SHIPPING'")
            c.execute("UPDATE order_status_history SET from_status = 'SHIPPING' WHERE from_status = 'READY_FOR_SHIPPING'")
            c.execute("UPDATE order_status_history SET to_status = 'SHIPPING' WHERE to_status = 'READY_FOR_SHIPPING'")
            
            # Migrate HWME to WME
            c.execute("UPDATE dealer_companies SET name = 'WME' WHERE name = 'HWME'")
            
            # Add new columns if they don't exist
            try:
                c.execute("ALTER TABLE orders ADD COLUMN destination_port VARCHAR")
            except sqlite3.OperationalError:
                pass # Column exists
                
            try:
                c.execute("ALTER TABLE orders ADD COLUMN price VARCHAR")
            except sqlite3.OperationalError:
                pass # Column exists
                
            try:
                c.execute("ALTER TABLE orders ADD COLUMN actual_date DATETIME")
            except sqlite3.OperationalError:
                pass # Column exists
                
            try:
                c.execute("ALTER TABLE dealer_companies ADD COLUMN sap_code VARCHAR")
            except sqlite3.OperationalError:
                pass # Column exists

            try:
                c.execute("ALTER TABLE orders ADD COLUMN warehouse VARCHAR")
            except sqlite3.OperationalError:
                pass # Column exists

            for col_name, col_type in [
                ("reserved_dealer_id", "INTEGER"),
                ("reservation_start_date", "DATETIME"),
                ("reservation_expiry_date", "DATETIME"),
                ("reservation_expiry_alert_sent", "BOOLEAN DEFAULT 0"),
                ("sales_price", "VARCHAR"),
                ("order_month", "VARCHAR"),
                ("sales_month", "VARCHAR"),
                ("pickup_date", "DATETIME"),
                ("packing_date", "VARCHAR"),
            ]:
                try:
                    c.execute(f"ALTER TABLE orders ADD COLUMN {col_name} {col_type}")
                except sqlite3.OperationalError:
                    pass

            # [v3.0] shipments 테이블 해상 AIS 경로 및 선박 제원 컬럼 신설
            for col_name, col_type in [
                ("vessel_name", "VARCHAR"),
                ("vessel_imo", "VARCHAR"),
                ("vessel_mmsi", "VARCHAR"),
                ("vessel_speed_kn", "FLOAT"),
                ("vessel_course_deg", "FLOAT"),
                ("reported_distance_km", "FLOAT"),
                ("last_lat", "FLOAT"),
                ("last_lng", "FLOAT"),
                ("route_coordinates", "JSON"),
                ("route_updated_at", "DATETIME"),
            ]:
                try:
                    c.execute(f"ALTER TABLE shipments ADD COLUMN {col_name} {col_type}")
                except sqlite3.OperationalError:
                    pass

            # [GDPR Art. 17] 퇴사자 계정 익명화 타임스탬프 컬럼 신설
            for col_name, col_type in [
                ("anonymized_at", "DATETIME"),
                ("last_login_at", "DATETIME"),
            ]:
                try:
                    c.execute(f"ALTER TABLE custom_users ADD COLUMN {col_name} {col_type}")
                except sqlite3.OperationalError:
                    pass
                
            # P/O 기준 도착항(destination_port) 보정
            c.execute("UPDATE orders SET destination_port = 'Hamburg' WHERE reference_no = 'C26-08-01' AND destination_port IS NULL")
                
            conn.commit()
            conn.close()
    except Exception as e:
        pass

# PaaS 제공자(예: Heroku, Render)의 기본 주소가 postgres:// 로 시작할 경우 최신 SQLAlchemy(1.4+)를 위해 postgresql:// 로 변환
if SQLALCHEMY_DATABASE_URL.startswith("postgres://"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("postgres://", "postgresql://", 1)
if SQLALCHEMY_DATABASE_URL.startswith("postgresql://"):
    try:
        import psycopg  # noqa: F401
    except ImportError:
        SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("postgresql://", "postgresql+psycopg2://", 1)

# 2. SQLite는 check_same_thread=False가 필요하지만, PostgreSQL 등은 필요 없습니다.
if SQLALCHEMY_DATABASE_URL.startswith("sqlite"):
    engine = create_engine(
        SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False}
    )
else:
    engine = create_engine(SQLALCHEMY_DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
