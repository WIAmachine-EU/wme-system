"""
일회성 SQLite 창고 위치(warehouse) 정화 스크립트.
기존에 vessel(선박명)을 warehouse로 복사하던 레거시 동작을 제거하고,
공식 창고 4곳(Hamburg, Istanbul, Rotterdam, Russelsheim) + '-' 규칙으로 안전하게 정규화합니다.
"""

import os
import sqlite3

from utils.warehouse_utils import (
    derive_warehouse_from_port,
    normalize_warehouse_value,
)

db_paths = [
    "scm_erp.db",
    os.path.join(os.path.dirname(__file__), "scm_erp.db"),
    os.path.join(os.path.dirname(__file__), "..", "..", "scm_erp.db"),
]

seen = set()
for p in db_paths:
    abs_p = os.path.abspath(p)
    if abs_p in seen or not os.path.exists(abs_p):
        continue
    seen.add(abs_p)
    try:
        conn = sqlite3.connect(abs_p)
        cursor = conn.cursor()
        shipment_pods = {
            row[0]: row[1]
            for row in cursor.execute("SELECT id, pod FROM shipments WHERE pod IS NOT NULL").fetchall()
        }
        rows = cursor.execute(
            "SELECT id, current_status, warehouse, destination_port, shipment_id FROM orders"
        ).fetchall()
        updated = 0
        for oid, status_val, raw_wh, raw_port, shipment_id in rows:
            normalized = normalize_warehouse_value(raw_wh)
            if normalized is not None:
                target_wh = normalized
            elif str(status_val or "").upper() in ("IN_STOCK", "DISPATCHED", "SOLD"):
                target_wh = (
                    derive_warehouse_from_port(raw_port)
                    or derive_warehouse_from_port(shipment_pods.get(shipment_id))
                )
            else:
                target_wh = None

            if raw_wh != target_wh:
                cursor.execute("UPDATE orders SET warehouse = ? WHERE id = ?", (target_wh, oid))
                updated += 1
        conn.commit()
        print(f"Normalized warehouse values for {updated} orders in {abs_p}")
        conn.close()
    except Exception as e:
        print(f"Error normalizing {abs_p}: {e}")
