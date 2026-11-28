"""SQLAlchemy database engine, session management, and base model.

Attempts the configured DATABASE_URL (e.g. PostgreSQL/Supabase) first and
gracefully falls back to local SQLite if the remote host is unreachable/NXDOMAIN
so local development and automated tests remain functional.
"""

from collections.abc import Generator
import logging

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

DB_BACKEND_MODE = "primary"
DB_PRIMARY_ERROR: str | None = None


def _build_engine(raw_url: str):
    connect_args: dict = {}
    db_url = raw_url.strip()

    if db_url.startswith("postgresql://"):
        db_url = db_url.replace("postgresql://", "postgresql+psycopg2://", 1)
    elif db_url.startswith("postgres://"):
        db_url = db_url.replace("postgres://", "postgresql+psycopg2://", 1)

    if db_url.startswith("sqlite"):
        connect_args = {"check_same_thread": False}
        return create_engine(db_url, connect_args=connect_args, pool_pre_ping=True)

    if "supabase." in db_url and "sslmode=" not in db_url:
        connect_args = {"sslmode": "require", "connect_timeout": 5}
    elif db_url.startswith("postgresql"):
        connect_args = {"connect_timeout": 5}

    return create_engine(
        db_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=5,
        pool_recycle=300,
    )


engine = _build_engine(settings.DATABASE_URL)

if not settings.DATABASE_URL.strip().startswith("sqlite"):
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception as exc:
        DB_BACKEND_MODE = "sqlite_fallback"
        DB_PRIMARY_ERROR = str(exc).splitlines()[0]
        logger.warning(
            "Primary DATABASE_URL unreachable (%s). Falling back to local SQLite (claims_copilot.db).",
            DB_PRIMARY_ERROR,
        )
        engine = _build_engine("sqlite:///./claims_copilot.db")

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Declarative base for all ORM models."""


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_schema_compatibility() -> None:
    """Add nullable claim ownership fields to databases created by earlier versions."""
    inspector = inspect(engine)
    if "claims" not in inspector.get_table_names():
        return

    existing_columns = {column["name"] for column in inspector.get_columns("claims")}
    with engine.begin() as connection:
        if "patient_user_id" not in existing_columns:
            connection.execute(text("ALTER TABLE claims ADD COLUMN patient_user_id VARCHAR(36)"))
        if "hospital_organization" not in existing_columns:
            connection.execute(text("ALTER TABLE claims ADD COLUMN hospital_organization VARCHAR(200)"))
        connection.execute(text(
            "UPDATE claims SET hospital_organization = hospital_name "
            "WHERE hospital_organization IS NULL AND hospital_name IS NOT NULL"
        ))
