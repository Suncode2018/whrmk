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
    if "users" in inspector.get_table_names():
        columns = {col["name"] for col in inspector.get_columns("users")}
        if "token_version" not in columns:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1"
                    )
                )


def init_db() -> None:
    SQLModel.metadata.create_all(engine)
    _ensure_additive_migrations()


def get_session() -> Generator[Session, None, None]:
    with Session(engine) as session:
        yield session
