"""Idempotent Read-Only MSSQL (dbWMS) -> WHRMK69 Stock Balance Importer.

Usage (from c:\\code\\whrmk\\backend):
    .\\.venv\\Scripts\\python.exe -m app.scripts.import_mssql_stock
"""

from typing import Any
import pyodbc
from sqlmodel import Session, select

from app.core.audit import log_security_event
from app.core.database import engine, init_db
from app.models.entities import (
    Location,
    Product,
    StockBalance,
    StockTransaction,
    StockTransactionItem,
    User,
    Warehouse,
)
from app.scripts.mssql_discover import _build_conn_str
from app.services.stock_service import generate_doc_no


def import_stock_from_dbwms() -> dict[str, Any]:
    init_db()
    stats: dict[str, Any] = {
        "source_rows": 0,
        "matched_rows": 0,
        "unmatched_products": 0,
        "unmatched_locations": 0,
        "balances_updated": 0,
        "doc_no": None,
        "total_units_imported": 0.0,
    }

    conn_str, server_label = _build_conn_str(database="dbWMS")
    print(f"Connecting read-only to MSSQL {server_label} / dbWMS ...")

    with pyodbc.connect(conn_str, timeout=15, readonly=True) as ms_conn:
        cur = ms_conn.cursor()
        cur.execute(
            """
            SELECT
                s.StockId,
                w.whname,
                s.ProductId,
                s.LocationCode,
                s.Quantity,
                s.UpdatedAt
            FROM dbo.tblStock s
            LEFT JOIN dbMaster.dbo.tblWH w ON s.whid = w.whid
            WHERE s.Quantity > 0
            ORDER BY s.StockId
            """
        )
        ms_rows = cur.fetchall()

    stats["source_rows"] = len(ms_rows)

    with Session(engine) as session:
        admin_user = session.exec(
            select(User).where(User.role == "admin").order_by(User.id)
        ).first()
        if not admin_user or admin_user.id is None:
            raise RuntimeError("No admin user found to attribute OPENING-DBWMS transaction")

        prod_by_spid: dict[int, Product] = {
            int(p.source_product_id): p
            for p in session.exec(select(Product)).all()
            if p.source_product_id is not None and p.id is not None
        }
        wh_by_id: dict[int, str] = {
            int(w.id): w.code.upper()
            for w in session.exec(select(Warehouse)).all()
            if w.id is not None
        }
        loc_by_wh_bin: dict[tuple[str, str], int] = {
            (wh_by_id.get(loc.warehouse_id, ""), loc.bin_code.upper()): int(loc.id)
            for loc in session.exec(select(Location)).all()
            if loc.id is not None
        }

        target_qty_map: dict[tuple[int, int], float] = {}
        for _sid, whname, ms_pid, loc_code, qty_raw, _updated_at in ms_rows:
            if ms_pid is None:
                stats["unmatched_products"] += 1
                continue
            prod = prod_by_spid.get(int(ms_pid))
            if not prod or prod.id is None:
                stats["unmatched_products"] += 1
                continue
            wh_code = (str(whname).strip().upper() if whname else "")
            bin_code = (str(loc_code).strip().upper() if loc_code else "")
            local_loc_id = loc_by_wh_bin.get((wh_code, bin_code))
            if local_loc_id is None:
                stats["unmatched_locations"] += 1
                continue

            key = (int(prod.id), local_loc_id)
            target_qty_map[key] = round(
                target_qty_map.get(key, 0.0) + float(qty_raw or 0.0), 4
            )
            stats["matched_rows"] += 1

        prod_cost_map: dict[int, float] = {
            int(p.id): float(p.cost_price or 0.0)
            for p in prod_by_spid.values()
            if p.id is not None
        }

        existing_bal_map: dict[tuple[int, int], StockBalance] = {
            (bal.product_id, bal.location_id): bal
            for bal in session.exec(
                select(StockBalance).where(StockBalance.lot_number == "-")
            ).all()
        }

        all_keys = set(target_qty_map.keys()) | set(existing_bal_map.keys())
        deltas: list[tuple[int, int, float, float]] = []
        for key in sorted(all_keys):
            target_qty = round(target_qty_map.get(key, 0.0), 4)
            existing = existing_bal_map.get(key)
            current_qty = round(float(existing.quantity), 4) if existing else 0.0
            delta = round(target_qty - current_qty, 4)
            if abs(delta) >= 1e-6:
                deltas.append((key[0], key[1], target_qty, delta))

        if not deltas:
            stats["total_units_imported"] = round(sum(target_qty_map.values()), 4)
            return stats

        has_opening = session.exec(
            select(StockTransaction.id).where(StockTransaction.doc_no == "OPENING-DBWMS")
        ).first()
        doc_no = (
            "OPENING-DBWMS"
            if not has_opening
            else generate_doc_no(session, "ADJUSTMENT")
        )
        note = (
            "ตั้งยอดยกมาจากฐานข้อมูล dbWMS (Read-Only)"
            if not has_opening
            else "ซิงก์ยอดคงเหลือจากฐานข้อมูล dbWMS (Read-Only)"
        )

        tx = StockTransaction(
            doc_no=doc_no,
            tx_type="ADJUSTMENT",
            reference_no="dbWMS.dbo.tblStock",
            note=note,
            created_by=int(admin_user.id),
        )
        session.add(tx)
        session.flush()

        for prod_id, loc_id, target_qty, delta in deltas:
            existing = existing_bal_map.get((prod_id, loc_id))
            if existing:
                existing.quantity = target_qty
                session.add(existing)
            else:
                bal = StockBalance(
                    product_id=prod_id,
                    location_id=loc_id,
                    lot_number="-",
                    expiry_date=None,
                    quantity=target_qty,
                )
                session.add(bal)

            tx_item = StockTransactionItem(
                transaction_id=int(tx.id),  # type: ignore[arg-type]
                product_id=prod_id,
                from_location_id=loc_id if delta < 0 else None,
                to_location_id=loc_id if delta > 0 else None,
                lot_number="-",
                expiry_date=None,
                quantity=delta,
                unit_cost=prod_cost_map.get(prod_id, 0.0),
            )
            session.add(tx_item)

        session.commit()
        log_security_event(
            "STOCK_ADJUSTMENT",
            actor=admin_user.username,
            client_ip="internal-script",
            target=doc_no,
            detail=f"dbwms_sync_items={len(deltas)}",
        )
        stats["balances_updated"] = len(deltas)
        stats["doc_no"] = doc_no
        stats["total_units_imported"] = round(sum(target_qty_map.values()), 4)

    return stats


def main() -> None:
    result = import_stock_from_dbwms()
    print(f"DBWMS_STOCK_IMPORT_COMPLETE: {result}")


if __name__ == "__main__":
    main()
