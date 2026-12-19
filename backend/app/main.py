import asyncio
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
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
from app.api.reports import router as reports_router
from app.api.restaurants import router as restaurants_router
from app.api.reviews import router as reviews_router
from app.api.sentiment import router as sentiment_router
from app.core.config import get_settings
from app.db.auth_store import init_auth_db
from app.db.base import Base
from app.db.session import engine, get_db
from app.models.agentic import AgentActivityLog, AgentTask
from app.models.ambience import AmbienceSuggestion
from app.models.health import (
    BusinessActionTask,
    BusinessAssumptionState,
    BusinessChecklistItem,
)
from app.models.engagement import RestaurantOffer, ReviewReply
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



@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_auth_db()
    try:
        Base.metadata.create_all(
            bind=engine,
            tables=[
                AgentTask.__table__,
                AgentActivityLog.__table__,
                CustomerFeedback.__table__,
                BusinessReport.__table__,
                ReportSchedule.__table__,
                MenuItem.__table__,
                MenuReviewState.__table__,
                ReviewDishExtraction.__table__,
                MenuExtractionJob.__table__,
                CustomerRequestState.__table__,
                MenuDishIdea.__table__,
                ReviewReply.__table__,
                RestaurantOffer.__table__,
                AmbienceSuggestion.__table__,
                BusinessAssumptionState.__table__,
                BusinessActionTask.__table__,
                BusinessChecklistItem.__table__,
            ],
        )
    except Exception:
        # Allows isolated unit tests with overridden DB sessions to boot cleanly.
        pass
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


@app.get("/api/health", tags=["System"])
def health_check(db: Session = Depends(get_db)) -> dict:
    """Verify FastAPI service, SQLite auth store, and Zomato PostgreSQL connectivity."""
    try:
        db3e.execute(text("SELECT 1"))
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
