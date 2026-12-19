from pathlib import Path
import re
from typing import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import BASE_DIR, get_settings

settings = get_settings()


def _resolve_database_url() -> str:
    """Use DATABASE_PATH (SQLite on Volume) if configured, or fallback to SQLite in prod if DATABASE_URL is localhost."""
    db_path_str = (settings.database_path or "").strip()
    if db_path_str:
        db_path = Path(db_path_str)
        if db_path_str.endswith(("/", "\\")) or db_path.is_dir() or not db_path.suffix:
            db_path = db_path / "reviewintel.db"
        elif db_path.name == "users.db":
            # Keep auth_store's users.db separate from SQLAlchemy's restaurant/analytics DB on the same Volume.
            db_path = db_path.parent / "reviewintel.db"
        db_path.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{db_path.as_posix()}"

    raw_url = (settings.database_url or "").strip()
    if settings.environment.lower() == "production" and (
        not raw_url or "localhost" in raw_url or "127.0.0.1" in raw_url
    ):
        fallback = BASE_DIR / "reviewintel.db"
        fallback.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{fallback.as_posix()}"

    if raw_url.startswith("postgres://"):
        return re.sub(r"^postgres://", "postgresql+psycopg://", raw_url, count=1)
    if raw_url.startswith("postgresql+psycopg2://"):
        return re.sub(r"^postgresql\+psycopg2://", "postgresql+psycopg://", raw_url, count=1)
    if raw_url.startswith("postgresql://"):
        return re.sub(r"^postgresql://", "postgresql+psycopg://", raw_url, count=1)
    return raw_url


_resolved_url = _resolve_database_url()
_engine_kwargs = {"pool_pre_ping": True, "future": True}
if _resolved_url.startswith("sqlite:"):
    _engine_kwargs["connect_args"] = {"check_same_thread": False}

engine = create_engine(_resolved_url, **_engine_kwargs)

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
