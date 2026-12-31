from collections.abc import Generator
from sqlalchemy import event, inspect, text
from sqlmodel import Session, SQLModel, create_engine
from app.core.config import DATABASE_URL

is_sqlite = DATABASE_URL.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {}

engine = create_engine(DATABASE_URL, echo=False, connect_args=connect_args)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def _ensure_additive_migrations() -> None:
    """Safely add newly introduced columns on existing databases without data loss."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "users" in tables:
        columns = {col["name"] for col in inspector.get_columns("users")}
        with engine.begin() as conn:
            if "token_version" not in columns:
                conn.execute(
                    text(
                        "ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1"
                    )
                )
            if "email" not in columns:
                conn.execute(text("ALTER TABLE users ADD COLUMN email VARCHAR(150)"))
            if "google_sub" not in columns:
                conn.execute(
                    text("ALTER TABLE users ADD COLUMN google_sub VARCHAR(128)")
                )
            if "approval_status" not in columns:
                conn.execute(
                    text(
                        "ALTER TABLE users ADD COLUMN approval_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED'"
                    )
                )
            if "ui_preferences" not in columns:
                conn.execute(text("ALTER TABLE users ADD COLUMN ui_preferences TEXT"))

    if "suppliers" in tables:
        columns = {col["name"] for col in inspector.get_columns("suppliers")}
        if "legacy_code" not in columns:
            with engine.begin() as conn:
                conn.execute(
                    text("ALTER TABLE suppliers ADD COLUMN legacy_code VARCHAR(64)")
                )

    if "products" in tables:
        columns = {col["name"] for col in inspector.get_columns("products")}
        product_additions = [
            ("source_product_id", "INTEGER"),
            ("alt_codes", "VARCHAR(255)"),
            ("nickname", "VARCHAR(150)"),
            ("thai_name", "VARCHAR(200)"),
            ("client_id", "INTEGER"),
            ("item_type", "VARCHAR(10) NOT NULL DEFAULT 'FG'"),
            ("product_status", "VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'"),
            ("sales_channel", "VARCHAR(80)"),
            ("pack_size_label", "VARCHAR(64)"),
            ("units_per_box", "INTEGER"),
            ("boxes_per_carton", "INTEGER"),
            ("box_unit_name", "VARCHAR(32) NOT NULL DEFAULT 'กล่อง'"),
            ("carton_unit_name", "VARCHAR(32) NOT NULL DEFAULT 'ลัง'"),
            ("cartons_per_pallet", "INTEGER"),
            ("pallet_ti", "INTEGER"),
            ("pallet_hi", "INTEGER"),
            ("pallet_unit_name", "VARCHAR(32) NOT NULL DEFAULT 'เลท'"),
            ("image_url", "VARCHAR(255)"),
            ("qty_decimals", "INTEGER"),
        ]
        with engine.begin() as conn:
            for col_name, col_sql in product_additions:
                if col_name not in columns:
                    conn.execute(
                        text(f"ALTER TABLE products ADD COLUMN {col_name} {col_sql}")
                    )

    if "stock_transaction_items" in tables:
        tx_item_cols = {col["name"] for col in inspector.get_columns("stock_transaction_items")}
        tx_item_additions = [
            ("input_qty", "REAL"),
            ("input_unit", "VARCHAR(32)"),
            ("units_per_input", "REAL"),
            ("calc_note", "VARCHAR(200)"),
        ]
        with engine.begin() as conn:
            for col_name, col_sql in tx_item_additions:
                if col_name not in tx_item_cols:
                    conn.execute(
                        text(f"ALTER TABLE stock_transaction_items ADD COLUMN {col_name} {col_sql}")
                    )

    if "stock_balances" in tables:
        sb_cols = {col["name"] for col in inspector.get_columns("stock_balances")}
        sb_additions = [
            ("mfg_date", "DATE"),
            ("received_at", "TIMESTAMP"),
        ]
        with engine.begin() as conn:
            for col_name, col_sql in sb_additions:
                if col_name not in sb_cols:
                    conn.execute(
                        text(f"ALTER TABLE stock_balances ADD COLUMN {col_name} {col_sql}")
                    )

    if "inbound_orders" in tables:
        inb_cols = {col["name"] for col in inspector.get_columns("inbound_orders")}
        bool_default_sql = (
            "INTEGER NOT NULL DEFAULT 0"
            if is_sqlite
            else "BOOLEAN NOT NULL DEFAULT FALSE"
        )
        with engine.begin() as conn:
            if "production_order_id" not in inb_cols:
                conn.execute(
                    text("ALTER TABLE inbound_orders ADD COLUMN production_order_id INTEGER")
                )
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_inbound_orders_production_order_id "
                        "ON inbound_orders (production_order_id)"
                    )
                )
            if "request_id" not in inb_cols:
                conn.execute(
                    text("ALTER TABLE inbound_orders ADD COLUMN request_id VARCHAR(80)")
                )
                conn.execute(
                    text(
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_inbound_orders_request_id "
                        "ON inbound_orders (request_id)"
                    )
                )
            if "is_closed" not in inb_cols:
                conn.execute(
                    text(
                        f"ALTER TABLE inbound_orders ADD COLUMN is_closed {bool_default_sql}"
                    )
                )
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_inbound_orders_is_closed "
                        "ON inbound_orders (is_closed)"
                    )
                )

    if "production_orders" in tables:
        po_cols = {col["name"] for col in inspector.get_columns("production_orders")}
        bool_default_sql = (
            "INTEGER NOT NULL DEFAULT 0"
            if is_sqlite
            else "BOOLEAN NOT NULL DEFAULT FALSE"
        )
        with engine.begin() as conn:
            if "planned_start_date" not in po_cols:
                conn.execute(
                    text(
                        "ALTER TABLE production_orders ADD COLUMN planned_start_date DATE"
                    )
                )
            if "over_receive_pct" not in po_cols:
                conn.execute(
                    text(
                        "ALTER TABLE production_orders "
                        "ADD COLUMN over_receive_pct REAL NOT NULL DEFAULT 10.0"
                    )
                )
            if "is_dummy_po" not in po_cols:
                conn.execute(
                    text(
                        f"ALTER TABLE production_orders ADD COLUMN is_dummy_po {bool_default_sql}"
                    )
                )
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_production_orders_is_dummy_po "
                        "ON production_orders (is_dummy_po)"
                    )
                )
            if "dummy_po_reference" not in po_cols:
                conn.execute(
                    text(
                        "ALTER TABLE production_orders ADD COLUMN dummy_po_reference VARCHAR(80)"
                    )
                )
            if "is_dummy_client" not in po_cols:
                conn.execute(
                    text(
                        f"ALTER TABLE production_orders ADD COLUMN is_dummy_client {bool_default_sql}"
                    )
                )
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_production_orders_is_dummy_client "
                        "ON production_orders (is_dummy_client)"
                    )
                )

    if "inbound_receipts" in tables:
        rc_cols = {col["name"] for col in inspector.get_columns("inbound_receipts")}
        if "receive_channel" not in rc_cols:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE inbound_receipts "
                        "ADD COLUMN receive_channel VARCHAR(16) NOT NULL DEFAULT 'DESKTOP'"
                    )
                )

    if "user_menu_permissions" in tables:
        with engine.begin() as conn:
            legacy_rows = conn.execute(
                text(
                    "SELECT user_id, can_read, can_create "
                    "FROM user_menu_permissions WHERE menu_key = 'operations'"
                )
            ).fetchall()
            if legacy_rows:
                new_op_keys = (
                    "receiving",
                    "putaway",
                    "production_issue",
                    "outsource_issue",
                    "dispatch",
                    "transfer",
                    "returns",
                )
                for user_id, can_read, can_create in legacy_rows:
                    existing_keys = {
                        r[0]
                        for r in conn.execute(
                            text(
                                "SELECT menu_key FROM user_menu_permissions "
                                "WHERE user_id = :uid"
                            ),
                            {"uid": user_id},
                        ).fetchall()
                    }
                    has_any_new_op = any(k in existing_keys for k in new_op_keys)
                    if not has_any_new_op:
                        for k in new_op_keys:
                            conn.execute(
                                text(
                                    "INSERT INTO user_menu_permissions "
                                    "(user_id, menu_key, can_read, can_create, can_update) "
                                    "VALUES (:uid, :mkey, :cr, :cc, :cu)"
                                ),
                                {
                                    "uid": user_id,
                                    "mkey": k,
                                    "cr": bool(can_read),
                                    "cc": bool(can_create),
                                    "cu": False,
                                },
                            )
                    if "summary" not in existing_keys:
                        conn.execute(
                            text(
                                "INSERT INTO user_menu_permissions "
                                "(user_id, menu_key, can_read, can_create, can_update) "
                                "VALUES (:uid, 'summary', :cr, :cc, :cu)"
                            ),
                            {
                                "uid": user_id,
                                "cr": bool(can_read),
                                "cc": False,
                                "cu": False,
                            },
                        )
                    conn.execute(
                        text(
                            "DELETE FROM user_menu_permissions "
                            "WHERE user_id = :uid AND menu_key = 'operations'"
                        ),
                        {"uid": user_id},
                    )

            outbound_rows = conn.execute(
                text(
                    "SELECT user_id, can_read, can_create "
                    "FROM user_menu_permissions WHERE menu_key = 'outbound'"
                )
            ).fetchall()
            if outbound_rows:
                split_outbound_keys = (
                    "production_issue",
                    "outsource_issue",
                    "dispatch",
                )
                for user_id, can_read, can_create in outbound_rows:
                    existing_keys = {
                        r[0]
                        for r in conn.execute(
                            text(
                                "SELECT menu_key FROM user_menu_permissions "
                                "WHERE user_id = :uid"
                            ),
                            {"uid": user_id},
                        ).fetchall()
                    }
                    for k in split_outbound_keys:
                        if k not in existing_keys:
                            conn.execute(
                                text(
                                    "INSERT INTO user_menu_permissions "
                                    "(user_id, menu_key, can_read, can_create, can_update) "
                                    "VALUES (:uid, :mkey, :cr, :cc, :cu)"
                                ),
                                {
                                    "uid": user_id,
                                    "mkey": k,
                                    "cr": bool(can_read),
                                    "cc": bool(can_create),
                                    "cu": False,
                                },
                            )
                    conn.execute(
                        text(
                            "DELETE FROM user_menu_permissions "
                            "WHERE user_id = :uid AND menu_key = 'outbound'"
                        ),
                        {"uid": user_id},
                    )


def init_db() -> None:
    SQLModel.metadata.create_all(engine)
    _ensure_additive_migrations()


def get_session() -> Generator[Session, None, None]:
    with Session(engine) as session:
        yield session
