import re
from typing import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

settings = get_settings()


def _normalize_pg_url(url: str) -> str:
    """Use installed psycopg v3 driver even if URL specifies postgresql:// or psycopg2."""
    if url.startswith("postgres://"):
        return re.sub(r"^postgres://", "postgresql+psycopg://", url, count=1)
    if url.startswith("postgresql+psycopg2://"):
        return re.sub(r"^postgresql\+psycopg2://", "postgresql+psycopg://", url, count=1)
    if url.startswith("postgresql://"):
        return re.sub(r"^postgresql://", "postgresql+psycopg://", url, count=1)
    return url


engine = create_engine(
    _normalize_pg_url(settings.database_url),
    pool_pre_ping=True,
    future=True,
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
    class_=Session,
)


def get_db() -> Generator[Session, None, None]:
    """Provide a transactional database session per FastAPI request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
