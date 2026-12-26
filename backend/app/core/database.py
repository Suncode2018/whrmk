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
            ("image_url", "VARCHAR(255)"),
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


def init_db() -> None:
    SQLModel.metadata.create_all(engine)
    _ensure_additive_migrations()


def get_session() -> Generator[Session, None, None]:
    with Session(engine) as session:
        yield session
