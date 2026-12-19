from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class ReportGenerateIn(BaseModel):
    restaurant_id: Optional[int] = None
    report_type: Literal["daily", "weekly", "monthly", "custom"] = "monthly"
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    anchor_date: Optional[date] = None


class ReportTrendPointOut(BaseModel):
    label: str
    avg_rating: float
    review_count: int
    positive_count: int
    negative_count: int


class ReportAspectScoreOut(BaseModel):
    name: str
    total: int
    positive_pct: int
    neutral_pct: int
    negative_pct: int
    avg_rating: float


class ReportRatingBucketOut(BaseModel):
    star: str
    count: int
    pct: int


class ReportAspectHighlightOut(BaseModel):
    name: str
    pct: int
    count: int


class ReportComparisonOut(BaseModel):
    prev_start_date: date
    prev_end_date: date
    prev_total_reviews: int
    prev_avg_rating: float
    prev_positive_pct: int
    delta_reviews: int
    delta_rating: float
    delta_positive_pct: int


class CustomerFeedbackIn(BaseModel):
    restaurant_id: int
    customer_name: Optional[str] = Field(default=None, max_length=100)
    rating: float = Field(..., ge=1.0, le=5.0)
    comment_text: str = Field(..., min_length=5, max_length=2000)
    category: Optional[str] = Field(default=None, max_length=64)


class CustomerFeedbackOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    restaurant_id: int
    review_id: Optional[int] = None
    review_code: Optional[str] = None
    customer_name: Optional[str] = None
    rating: float
    comment_text: str
    sentiment: str
    category: str
    submitted_at: datetime


class ReportDetailOut(BaseModel):
    id: int
    restaurant_id: int
    restaurant_name: str
    report_type: str
    title: str
    start_date: date
    end_date: date
    has_data: bool
    message: str = ""
    total_reviews: int
    avg_rating: float
    positive_count: int
    negative_count: int
    neutral_count: int
    positive_pct: int
    negative_pct: int
    neutral_pct: int
    food_quality_score: float
    food_quality_pct: int
    service_score: float
    service_pct: int
    customer_satisfaction_score: int
    satisfaction_label: str
    rating_distribution: List[ReportRatingBucketOut] = Field(default_factory=list)
    rating_trend: List[ReportTrendPointOut] = Field(default_factory=list)
    aspect_scores: List[ReportAspectScoreOut] = Field(default_factory=list)
    appreciated_aspects: List[ReportAspectHighlightOut] = Field(default_factory=list)
    complained_aspects: List[ReportAspectHighlightOut] = Field(default_factory=list)
    recommendations: List[str] = Field(default_factory=list)
    comparison: ReportComparisonOut
    feedback_count: int = 0
    feedback_avg_rating: float = 0.0
    feedback_items: List[CustomerFeedbackOut] = Field(default_factory=list)
    is_scheduled: bool = False
    created_at: datetime


class ReportHistoryItemOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    restaurant_id: int
    report_type: str
    title: str
    start_date: date
    end_date: date
    total_reviews: int
    avg_rating: float
    positive_pct: int
    is_scheduled: bool
    created_at: datetime


class ReportScheduleUpdateIn(BaseModel):
    restaurant_id: int
    frequency: Literal["daily", "weekly", "monthly"]
    enabled: bool


class ReportScheduleOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    restaurant_id: int
    frequency: str
    enabled: bool
    last_run_at: Optional[datetime] = None
    next_run_at: Optional[datetime] = None
    updated_at: datetime
