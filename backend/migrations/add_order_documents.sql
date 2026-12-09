-- WMEINS 창고 출고증(order_documents) PostgreSQL 마이그레이션 DDL (Render DB 수동 실행용 / Idempotent)
-- FastAPI 기동 시 Base.metadata.create_all() 및 on_startup()에서도 자동 생성됩니다.

DO $$
BEGIN
    CREATE TYPE documenttype AS ENUM ('PICKUP_SLIP', 'PACKING_LIST', 'POD', 'CUSTOMS', 'OTHER');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    CREATE TYPE documentmatchstatus AS ENUM ('AUTO_MATCHED', 'NEEDS_REVIEW', 'CONFIRMED', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS order_documents (
    id SERIAL PRIMARY KEY,
    order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
    doc_type documenttype NOT NULL DEFAULT 'PICKUP_SLIP',
    match_status documentmatchstatus NOT NULL DEFAULT 'NEEDS_REVIEW',
    storage_key VARCHAR NOT NULL,
    original_filename VARCHAR NOT NULL,
    display_filename VARCHAR,
    file_size INTEGER,
    mime_type VARCHAR NOT NULL DEFAULT 'application/pdf',
    file_sha256 VARCHAR(64),
    email_message_id VARCHAR,
    sender_email VARCHAR,
    email_subject VARCHAR,
    detected_serial_number VARCHAR,
    detected_model VARCHAR,
    detected_pickup_date TIMESTAMP,
    detected_warehouse VARCHAR,
    document_no VARCHAR,
    extracted_json JSONB,
    pickup_applied_to_order BOOLEAN NOT NULL DEFAULT FALSE,
    pickup_applied_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_order_documents_order_id ON order_documents(order_id);
CREATE INDEX IF NOT EXISTS ix_order_documents_match_status ON order_documents(match_status);
CREATE INDEX IF NOT EXISTS ix_order_documents_detected_sn ON order_documents(detected_serial_number);
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_documents_msg_sha_sn
    ON order_documents (email_message_id, file_sha256, COALESCE(detected_serial_number, ''))
    WHERE email_message_id IS NOT NULL AND file_sha256 IS NOT NULL;
