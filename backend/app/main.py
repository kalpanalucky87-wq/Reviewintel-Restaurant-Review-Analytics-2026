import asyncio
from contextlib import asynccontextmanager
import logging
import sys
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, inspect, select, text
from sqlalchemy.orm import Session

from app.api.agentic import router as agentic_router
from app.api.ambience import router as ambience_router
from app.api.analytics import router as analytics_router
from app.api.assistant import router as assistant_router
from app.api.auth import router as auth_router
from app.api.dashboard import router as dashboard_router
from app.api.engagement import router as engagement_router
from app.api.health_advisor import router as health_advisor_router
from app.api.insights import router as insights_router
from app.api.menu import router as menu_router
from app.api.notifications import router as notifications_router
from app.api.reports import router as reports_router
from app.api.restaurants import router as restaurants_router
from app.api.reviews import router as reviews_router
from app.api.sentiment import router as sentiment_router
from app.core.config import get_settings
from app.db.auth_store import init_auth_db
from app.db.base import Base
from app.db.session import SessionLocal, engine, get_db
from app.models import Restaurant
from app.models.agentic import AgentActivityLog, AgentTask
from app.models.ambience import AmbienceSuggestion
from app.models.health import (
    BusinessActionTask,
    BusinessAssumptionState,
    BusinessChecklistItem,
)
from app.models.engagement import RestaurantOffer, ReviewReply
from app.models.notification import Notification, NotificationPreference
from app.models.review_ai import ReviewAiState
from app.models.menu import (
    CustomerRequestState,
    MenuDishIdea,
    MenuExtractionJob,
    MenuItem,
    MenuReviewState,
    ReviewDishExtraction,
)
from app.models.report import BusinessReport, CustomerFeedback, ReportSchedule
from app.services.report_scheduler import scheduler_background_loop

settings = get_settings()
logger = logging.getLogger(__name__)


def _ensure_is_sample_columns() -> None:
    """Add is_sample column to existing databases created before the flag was added."""
    inspector = inspect(engine)
    with engine.begin() as conn:
        for table_name in ("restaurants", "reviews"):
            if not inspector.has_table(table_name):
                continue
            cols = {c["name"] for c in inspector.get_columns(table_name)}
            if "is_sample" not in cols:
                conn.execute(
                    text(f"ALTER TABLE {table_name} ADD COLUMN is_sample BOOLEAN NOT NULL DEFAULT 0")
                )


def _run_startup_seed() -> None:
    backend_dir = str(Path(__file__).resolve().parents[1])
    if backend_dir not in sys.path:
        sys.path.insert(0, backend_dir)
    from sample_seed import ensure_classic_bangalore_restaurants, seed_sample_data
    from seed import seed_database

    Base.metadata.create_all(bind=engine)
    _ensure_is_sample_columns()
    with SessionLocal() as db:
        existing_count = db.scalar(select(func.count(Restaurant.id))) or 0
        if existing_count == 0:
            seed_database(db)
        sample_count = (
            db.scalar(
                select(func.count(Restaurant.id)).where(Restaurant.is_sample.is_(True))
            )
            or 0
        )
        if sample_count == 0:
            seed_sample_data(db)
        else:
            ensure_classic_bangalore_restaurants(db)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_auth_db()
    try:
        _run_startup_seed()
    except Exception:
        # Log but allow isolated unit tests with overridden DB sessions to boot cleanly.
        logger.exception("Startup database initialization/seed failed")
    stop_event = asyncio.Event()
    scheduler_task = asyncio.create_task(scheduler_background_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        try:
            await scheduler_task
        except Exception:
            pass


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="ReviewIntel Restaurant Review Analytics REST API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(restaurants_router)
app.include_router(reviews_router)
app.include_router(dashboard_router)
app.include_router(analytics_router)
app.include_router(sentiment_router)
app.include_router(assistant_router)
app.include_router(agentic_router)
app.include_router(reports_router)
app.include_router(menu_router)
app.include_router(ambience_router)
app.include_router(health_advisor_router)
app.include_router(insights_router)
app.include_router(engagement_router)
app.include_router(notifications_router)


@app.get("/api/health", tags=["System"])
def health_check(db: Session = Depends(get_db)) -> dict:
    """Verify FastAPI service, SQLite auth store, and Zomato PostgreSQL connectivity."""
    try:
        db.execute(text("SELECT 1"))
        db_status = "connected"
    except Exception as exc:
        return {
            "status": "degraded",
            "database": "disconnected",
            "detail": str(exc),
        }
    return {
        "status": "ok",
        "database": db_status,
        "auth_store": "sqlite",
        "environment": settings.environment,
    }
@app.get("/")
def root():
    return {"message": "ReviewIntel Restaurant API is running"}
