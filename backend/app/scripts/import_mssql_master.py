"""Idempotent Read-Only MSSQL (dbMaster) -> WHRMK Master Data Importer.

Usage (from c:\\code\\whrmk\\backend):
    # Clear demo/sample data (preserving users & user_menu_permissions) and import real dbMaster:
    .\\.venv\\Scripts\\python.exe -m app.scripts.import_mssql_master --reset-demo

    # Re-run safely (upsert/update, no duplicates):
    .\\.venv\\Scripts\\python.exe -m app.scripts.import_mssql_master
"""

import argparse
import re
from typing import Any
import pyodbc
from sqlmodel import Session, select

from app.core.database import engine, init_db
from app.models.entities import (
    Category,
    Client,
    Location,
    Product,
    ProductComponent,
    ProductionMilestone,
    ProductionOrder,
    StockBalance,
    StockTransaction,
    StockTransactionItem,
    Supplier,
    User,
    Warehouse,
)
from app.scripts.mssql_discover import _build_conn_str


def _clean_str(val: Any, max_len: int) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s == "-":
        return None
    return s[:max_len]


def _clean_text(val: Any, max_len: int) -> str | None:
    """Collapse repeated whitespace and tighten spaces inside parentheses."""
    if val is None:
        return None
    s = str(val).strip()
    if not s or s == "-":
        return None
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"\(\s+", "(", s)
    s = re.sub(r"\s+\)", ")", s)
    s = re.sub(r"\s*\(", " (", s).strip()
    return s[:max_len]


def _reset_demo_data(session: Session) -> dict[str, int]:
    """Delete operational & master tables in FK-safe order while preserving users/permissions."""
    deleted: dict[str, int] = {}
    for model in (
        ProductionMilestone,
        ProductionOrder,
        StockTransactionItem,
        StockTransaction,
        StockBalance,
        Product,
        Location,
        Warehouse,
        Category,
        Supplier,
        Client,
    ):
        rows = session.exec(select(model)).all()
        deleted[model.__tablename__] = len(rows)
        for row in rows:
            session.delete(row)
        session.flush()
    session.commit()
    return deleted


def import_from_mssql(reset_demo: bool = False) -> dict[str, Any]:
    init_db()
    stats: dict[str, Any] = {
        "warehouses_created": 0,
        "locations_created": 0,
        "categories_created": 0,
        "suppliers_created": 0,
        "clients_created": 0,
        "products_created": 0,
        "products_updated": 0,
        "duplicate_barcodes_cleared": 0,
        "customer_product_links": 0,
    }

    conn_str, server_label = _build_conn_str(database="dbMaster")
    print(f"Connecting read-only to MSSQL {server_label} / dbMaster ...")

    with pyodbc.connect(conn_str, timeout=15, readonly=True) as ms_conn:
        cur = ms_conn.cursor()

        cur.execute("SELECT whid, whname, whdescription FROM dbo.tblWH ORDER BY whid")
        ms_warehouses = cur.fetchall()

        cur.execute(
            "SELECT LocationId, LocationCode, Zone, Description, IsActive, whid "
            "FROM dbo.Locations ORDER BY LocationId"
        )
        ms_locations = cur.fetchall()

        cur.execute("SELECT CategoryID, CategoryCode, CategoryName FROM dbo.tblCategories ORDER BY CategoryID")
        ms_categories = cur.fetchall()

        cur.execute("SELECT UnitId, UnitCode FROM dbo.tblUnits ORDER BY UnitId")
        ms_units = {int(r[0]): str(r[1]).strip().upper()[:32] for r in cur.fetchall() if r[1]}

        cur.execute(
            "SELECT SupplierId, SupplierCode, SupplierName, ContactName, Phone, Email, Address, IsActive "
            "FROM dbo.tblSuppliers ORDER BY SupplierId"
        )
        ms_suppliers = cur.fetchall()

        cur.execute(
            "SELECT CustomerId, CustomerCode, CustomerName, ContactName, Phone, CustomerTypes, Note, IsActive "
            "FROM dbo.tblCustomers ORDER BY CustomerId"
        )
        ms_customers = cur.fetchall()

        cur.execute("SELECT CustomerId, ProductId FROM dbo.tblCustomerProducts")
        ms_customer_products = cur.fetchall()

        cur.execute(
            """
            SELECT
                p.ProductId, p.ProductCode, p.ProductName, p.ThaiName, p.Nickname, p.Barcode,
                p.CategoryId, p.UnitId, p.SupplierId, p.SupplierCode,
                p.StandardCost, p.MinStock, p.IsActive, p.MasterStatus,
                p.PackageType, p.Specification, p.CartonQty,
                p.AllowClinicDelivery, p.AllowSevenElevenDelivery,
                p.ProID1, p.ProID2, p.ProID3, p.ProID4,
                e.MainCode, e.Code1, e.Code2, e.Code3, e.Code4
            FROM dbo.tblProducts p
            LEFT JOIN dbo.tblProductMasterEntries e ON e.ProductId = p.ProductId
            ORDER BY p.ProductId
            """
        )
        ms_products = cur.fetchall()

        cur.execute(
            """
            SELECT ProductId, PackUnit, UnitsPerPack, OuterPackUnit, PacksPerOuter
            FROM dbo.tblProductPackVersions
            WHERE IsActive = 1 AND IsDeleted = 0
            ORDER BY PackVersionId DESC
            """
        )
        ms_pack_versions = cur.fetchall()

        cur.execute(
            """
            SELECT h.FGProductId, h.BaseQuantity, l.ComponentProductId, l.Quantity
            FROM dbo.tblBOMHeaders h
            JOIN dbo.tblBOMLines l ON h.BOMId = l.BOMId
            WHERE h.Status = 'ACTIVE'
            ORDER BY h.BOMId, l.BOMLineId
            """
        )
        ms_bom_lines = cur.fetchall()

    with Session(engine) as session:
        if reset_demo:
            deleted = _reset_demo_data(session)
            print(f"DEMO_DATA_CLEARED (users preserved): {deleted}")

        # 1. Warehouses
        wh_map: dict[int, int] = {}
        existing_wh = {w.code: w for w in session.exec(select(Warehouse)).all()}
        for whid, whname, whdesc in ms_warehouses:
            code = (_clean_str(whname, 32) or f"WH{whid:02d}").upper()
            name = _clean_str(whdesc, 120) or code
            wh = existing_wh.get(code)
            if not wh:
                wh = Warehouse(code=code, name=name, is_active=True)
                session.add(wh)
                session.flush()
                existing_wh[code] = wh
                stats["warehouses_created"] += 1
            else:
                wh.name = name
                wh.is_active = True
                session.add(wh)
            wh_map[int(whid)] = wh.id  # type: ignore[assignment]

        # 2. Locations
        existing_loc = {
            (loc.warehouse_id, loc.bin_code): loc
            for loc in session.exec(select(Location)).all()
        }
        for _loc_id, loc_code, zone, desc, is_active, whid in ms_locations:
            if whid is None or int(whid) not in wh_map:
                continue
            target_wh_id = wh_map[int(whid)]
            bin_code = (_clean_str(loc_code, 64) or f"LOC-{_loc_id}").upper()
            zone_val = _clean_str(zone, 64) or "GENERAL"
            desc_val = _clean_str(desc, 200)
            active_val = bool(is_active) if is_active is not None else True

            loc = existing_loc.get((target_wh_id, bin_code))
            if not loc:
                loc = Location(
                    warehouse_id=target_wh_id,
                    bin_code=bin_code,
                    zone=zone_val,
                    description=desc_val,
                    is_active=active_val,
                )
                session.add(loc)
                existing_loc[(target_wh_id, bin_code)] = loc
                stats["locations_created"] += 1
            else:
                loc.zone = zone_val
                loc.description = desc_val
                loc.is_active = active_val
                session.add(loc)

        # 3. Categories (short code as name; full label preserved in description)
        cat_map: dict[int, tuple[int, str]] = {}
        existing_cat = {c.name: c for c in session.exec(select(Category)).all()}
        for cat_id, cat_code, cat_name in ms_categories:
            code_u = (_clean_str(cat_code, 20) or "FG").upper()
            desc_val = _clean_str(cat_name, 255) or code_u
            cat = existing_cat.get(code_u)
            if not cat:
                legacy_match = next(
                    (c for k, c in existing_cat.items() if k.startswith(f"{code_u} (")),
                    None,
                )
                if legacy_match:
                    old_name = legacy_match.name
                    legacy_match.name = code_u
                    legacy_match.description = desc_val
                    session.add(legacy_match)
                    session.flush()
                    existing_cat.pop(old_name, None)
                    existing_cat[code_u] = legacy_match
                    cat = legacy_match
                else:
                    cat = Category(name=code_u, description=desc_val)
                    session.add(cat)
                    session.flush()
                    existing_cat[code_u] = cat
                    stats["categories_created"] += 1
            else:
                cat.description = desc_val
                session.add(cat)
            cat_map[int(cat_id)] = (cat.id, code_u)  # type: ignore[assignment]

        # 4. Suppliers (normalize code to SUP-0001.. while preserving legacy_code)
        sup_by_ms_id: dict[int, int] = {}
        sup_by_code: dict[str, int] = {}
        all_existing_sups = session.exec(select(Supplier)).all()
        sup_by_legacy = {
            s.legacy_code.upper(): s for s in all_existing_sups if s.legacy_code
        }
        existing_sup = {s.code.upper(): s for s in all_existing_sups}
        used_sup_codes = {
            s.code.upper()
            for s in all_existing_sups
            if re.fullmatch(r"SUP-\d{4}", s.code.upper())
        }
        next_seq = 1

        def _next_sup_code() -> str:
            nonlocal next_seq
            while True:
                cand = f"SUP-{next_seq:04d}"
                next_seq += 1
                if cand not in used_sup_codes:
                    used_sup_codes.add(cand)
                    return cand

        stats["suppliers_renamed"] = 0
        for sup_id, sup_code, sup_name, contact, phone, email, addr, is_active in ms_suppliers:
            raw_code = (_clean_str(sup_code, 64) or f"RAW-{sup_id}").upper()
            name = _clean_text(sup_name, 150) or raw_code
            contact_clean = _clean_text(contact, 120)
            addr_clean = _clean_text(addr, 255)
            email_clean = _clean_str(email, 120)
            phone_clean = _clean_str(phone, 50)
            active_val = bool(is_active) if is_active is not None else True

            sup = sup_by_legacy.get(raw_code) or existing_sup.get(raw_code)
            if not sup:
                new_code = _next_sup_code()
                sup = Supplier(
                    code=new_code,
                    legacy_code=raw_code,
                    name=name,
                    contact_name=contact_clean,
                    phone=phone_clean,
                    email=email_clean,
                    address=addr_clean,
                    is_active=active_val,
                )
                session.add(sup)
                session.flush()
                existing_sup[new_code] = sup
                sup_by_legacy[raw_code] = sup
                stats["suppliers_created"] += 1
            else:
                if not re.fullmatch(r"SUP-\d{4}", sup.code.upper()):
                    sup.code = _next_sup_code()
                    stats["suppliers_renamed"] += 1
                sup.legacy_code = raw_code
                sup.name = name
                sup.contact_name = contact_clean
                sup.phone = phone_clean
                sup.email = email_clean
                sup.address = addr_clean
                sup.is_active = active_val
                session.add(sup)
                session.flush()
                existing_sup[sup.code.upper()] = sup
                sup_by_legacy[raw_code] = sup

            sup_by_ms_id[int(sup_id)] = sup.id  # type: ignore[assignment]
            sup_by_code[raw_code] = sup.id  # type: ignore[assignment]
            sup_by_code[sup.code.upper()] = sup.id  # type: ignore[assignment]

        # 5. Customers -> Clients
        cli_by_ms_id: dict[int, int] = {}
        existing_cli = {c.code: c for c in session.exec(select(Client)).all()}
        for cid, ccode, cname, contact, phone, ctypes, note, is_active in ms_customers:
            code = (_clean_str(ccode, 32) or f"CUST-{cid}").upper()
            name = _clean_str(cname, 150) or code
            cli = existing_cli.get(code)
            if not cli:
                cli = Client(
                    code=code,
                    name=name,
                    contact_name=_clean_str(contact, 120),
                    phone=_clean_str(phone, 50),
                    channels=_clean_str(ctypes, 120),
                    note=_clean_str(note, 500),
                    is_active=bool(is_active) if is_active is not None else True,
                )
                session.add(cli)
                session.flush()
                existing_cli[code] = cli
                stats["clients_created"] += 1
            else:
                cli.name = name
                cli.contact_name = _clean_str(contact, 120)
                cli.phone = _clean_str(phone, 50)
                cli.channels = _clean_str(ctypes, 120)
                cli.note = _clean_str(note, 500)
                cli.is_active = bool(is_active) if is_active is not None else True
                session.add(cli)
            cli_by_ms_id[int(cid)] = cli.id  # type: ignore[assignment]

        # Build customer -> product mapping from tblCustomerProducts
        cust_for_ms_product: dict[int, int] = {}
        for cust_id, ms_prod_id in ms_customer_products:
            if cust_id is not None and ms_prod_id is not None and int(cust_id) in cli_by_ms_id:
                cust_for_ms_product[int(ms_prod_id)] = cli_by_ms_id[int(cust_id)]

        # 6. Products (3,587 rows)
        existing_prod = {p.sku: p for p in session.exec(select(Product)).all()}
        seen_barcodes: set[str] = set()
        seen_skus: set[str] = set()

        status_map = {
            "READY": "ACTIVE",
            "DRAFT": "DRAFT",
            "INACTIVE": "INACTIVE",
        }

        # Pre-pass: resolve SKUs and build bidirectional alt_codes map
        resolved_skus: dict[int, str] = {}
        alias_map: dict[str, list[str]] = {}
        pre_seen_skus: set[str] = set()
        for row in ms_products:
            ms_pid_p = int(row[0])
            prod_code_p = row[1]
            raw_sku_p = _clean_str(prod_code_p, 64)
            sku_p = raw_sku_p.upper() if raw_sku_p else f"DRAFT-P{ms_pid_p:05d}"
            if sku_p in pre_seen_skus:
                sku_p = f"{sku_p[:56]}-{ms_pid_p}"
            pre_seen_skus.add(sku_p)
            resolved_skus[ms_pid_p] = sku_p

            seen_c = {sku_p}
            alts: list[str] = []
            for raw_c in row[19:28]:
                c_val = _clean_str(raw_c, 64)
                if not c_val:
                    continue
                cu = c_val.upper()
                if cu not in seen_c:
                    seen_c.add(cu)
                    alts.append(cu)
            alias_map[sku_p] = alts

        all_primary_skus = set(alias_map.keys())
        for src_sku, alts in list(alias_map.items()):
            for alt in alts:
                if alt in all_primary_skus and alt != src_sku:
                    target_alts = alias_map[alt]
                    if src_sku not in target_alts:
                        target_alts.append(src_sku)

        stats["alt_codes_populated"] = 0

        for row in ms_products:
            (
                ms_pid,
                prod_code,
                prod_name,
                thai_name,
                nickname_raw,
                barcode_raw,
                cat_id,
                unit_id,
                sup_id,
                sup_code,
                std_cost,
                min_stock,
                is_active,
                master_status,
                pack_type,
                spec,
                carton_qty,
                allow_clinic,
                allow_711,
                _p1,
                _p2,
                _p3,
                _p4,
                _mc,
                _c1,
                _c2,
                _c3,
                _c4,
            ) = row

            sku = resolved_skus[int(ms_pid)]
            seen_skus.add(sku)
            alt_list = alias_map.get(sku, [])
            alt_codes_str = ", ".join(alt_list)[:255] if alt_list else None
            if alt_codes_str:
                stats["alt_codes_populated"] += 1

            barcode = _clean_str(barcode_raw, 100)
            if barcode:
                if barcode in seen_barcodes:
                    barcode = None
                    stats["duplicate_barcodes_cleared"] += 1
                else:
                    seen_barcodes.add(barcode)

            name = _clean_str(prod_name, 200) or _clean_str(thai_name, 200) or sku
            thai_name_clean = _clean_text(thai_name, 200)
            nickname_clean = _clean_text(nickname_raw, 150)
            if nickname_clean and nickname_clean.lower() == name.lower():
                nickname_clean = None
            if thai_name_clean and thai_name_clean.lower() == name.lower():
                thai_name_clean = None
            cat_info = cat_map.get(int(cat_id)) if cat_id is not None else None
            local_cat_id = cat_info[0] if cat_info else None
            item_type = cat_info[1] if cat_info else "FG"
            if item_type not in {"RM", "PKG", "FG", "SEMI", "BULK"}:
                item_type = "FG"

            local_sup_id: int | None = None
            if sup_id is not None and int(sup_id) in sup_by_ms_id:
                local_sup_id = sup_by_ms_id[int(sup_id)]
            elif sup_code:
                sc_u = _clean_str(sup_code, 32)
                if sc_u:
                    local_sup_id = sup_by_code.get(sc_u.upper())

            local_client_id = cust_for_ms_product.get(int(ms_pid))
            if local_client_id is not None:
                stats["customer_product_links"] += 1

            unit = ms_units.get(int(unit_id), "PCS") if unit_id is not None else "PCS"
            cost_price = max(float(std_cost or 0), 0.0)
            min_lvl = max(int(min_stock or 0), 0)
            ms_status_u = (_clean_str(master_status, 20) or "READY").upper()
            p_status = status_map.get(ms_status_u, "ACTIVE")
            active_val = bool(is_active) if is_active is not None else True
            if p_status == "INACTIVE":
                active_val = False

            channels: list[str] = []
            if allow_711:
                channels.append("7-11")
            if allow_clinic:
                channels.append("คลินิก")
            sales_channel = ",".join(channels) if channels else None

            pack_size_label = _clean_str(pack_type, 64) or _clean_str(spec, 64)
            boxes_per_carton: int | None = None
            if carton_qty is not None:
                try:
                    cq = int(float(carton_qty))
                    if 1 <= cq <= 100_000:
                        boxes_per_carton = cq
                except (TypeError, ValueError):
                    boxes_per_carton = None

            track_lot = item_type in ("FG", "RM", "BULK", "SEMI")

            existing = existing_prod.get(sku)
            if not existing:
                prod = Product(
                    sku=sku,
                    source_product_id=int(ms_pid),
                    alt_codes=alt_codes_str,
                    barcode=barcode,
                    name=name,
                    nickname=nickname_clean,
                    thai_name=thai_name_clean,
                    category_id=local_cat_id,
                    default_supplier_id=local_sup_id,
                    client_id=local_client_id,
                    item_type=item_type,
                    product_status=p_status,
                    sales_channel=sales_channel,
                    pack_size_label=pack_size_label,
                    boxes_per_carton=boxes_per_carton,
                    unit=unit,
                    cost_price=cost_price,
                    selling_price=0.0,
                    min_stock_level=min_lvl,
                    track_lot_expiry=track_lot,
                    is_active=active_val,
                )
                session.add(prod)
                existing_prod[sku] = prod
                stats["products_created"] += 1
            else:
                existing.source_product_id = int(ms_pid)
                existing.alt_codes = alt_codes_str
                existing.barcode = barcode
                existing.name = name
                existing.nickname = nickname_clean
                existing.thai_name = thai_name_clean
                existing.category_id = local_cat_id
                existing.default_supplier_id = local_sup_id
                existing.client_id = local_client_id
                existing.item_type = item_type
                existing.product_status = p_status
                existing.sales_channel = sales_channel
                existing.pack_size_label = pack_size_label
                existing.boxes_per_carton = boxes_per_carton
                existing.unit = unit
                existing.cost_price = cost_price
                existing.min_stock_level = min_lvl
                existing.track_lot_expiry = track_lot
                existing.is_active = active_val
                session.add(existing)
                stats["products_updated"] += 1

        session.commit()

        # 5. Sync active Pack Versions (18 products) without overwriting custom larger values unless set in dbMaster
        pack_seen: set[int] = set()
        prod_by_spid: dict[int, Product] = {
            int(p.source_product_id): p
            for p in session.exec(select(Product)).all()
            if p.source_product_id is not None and p.id is not None
        }
        stats["pack_versions_synced"] = 0
        for ms_pid, pack_unit, units_per_pack, outer_unit, packs_per_outer in ms_pack_versions:
            if ms_pid is None or int(ms_pid) in pack_seen:
                continue
            prod = prod_by_spid.get(int(ms_pid))
            if not prod:
                continue
            pack_seen.add(int(ms_pid))
            changed = False
            if units_per_pack is not None:
                try:
                    upp = int(round(float(units_per_pack)))
                    if 1 <= upp <= 100_000:
                        prod.units_per_box = upp
                        changed = True
                except (TypeError, ValueError):
                    pass
            pu = _clean_str(pack_unit, 32)
            if pu:
                prod.box_unit_name = pu
                changed = True
            if packs_per_outer is not None:
                try:
                    ppo = int(round(float(packs_per_outer)))
                    if 1 <= ppo <= 100_000:
                        prod.boxes_per_carton = ppo
                        changed = True
                except (TypeError, ValueError):
                    pass
            ou = _clean_str(outer_unit, 32)
            if ou:
                prod.carton_unit_name = ou
                changed = True
            if changed:
                session.add(prod)
                stats["pack_versions_synced"] += 1

        # 6. Sync ACTIVE BOMs (tblBOMHeaders + tblBOMLines) -> product_components
        existing_links = {
            (pc.fg_product_id, pc.component_product_id): pc
            for pc in session.exec(select(ProductComponent)).all()
        }
        stats["bom_links_synced"] = 0
        for fg_spid, base_qty, comp_spid, line_qty in ms_bom_lines:
            if fg_spid is None or comp_spid is None:
                continue
            fg_p = prod_by_spid.get(int(fg_spid))
            comp_p = prod_by_spid.get(int(comp_spid))
            if not fg_p or not comp_p or fg_p.id is None or comp_p.id is None:
                continue
            if fg_p.id == comp_p.id:
                continue
            try:
                bq = float(base_qty or 1.0)
                lq = float(line_qty or 1.0)
                qty_ratio = round(lq / bq, 4) if bq > 0 and lq > 0 else 1.0
                if qty_ratio <= 0:
                    qty_ratio = 1.0
            except (TypeError, ValueError):
                qty_ratio = 1.0
            key = (int(fg_p.id), int(comp_p.id))
            if key not in existing_links:
                pc = ProductComponent(
                    fg_product_id=int(fg_p.id),
                    component_product_id=int(comp_p.id),
                    qty_per_fg=qty_ratio,
                    note="นำเข้าจาก BOM dbMaster",
                )
                session.add(pc)
                existing_links[key] = pc
                stats["bom_links_synced"] += 1

        session.commit()
        stats["preserved_users"] = len(session.exec(select(User)).all())

    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Import read-only dbMaster from MSSQL into WHRMK.")
    parser.add_argument(
        "--reset-demo",
        action="store_true",
        help="Clear existing demo/sample data (preserving users & permissions) before importing.",
    )
    args = parser.parse_args()
    result = import_from_mssql(reset_demo=args.reset_demo)
    print(f"MSSQL_IMPORT_COMPLETE: {result}")


if __name__ == "__main__":
    main()
