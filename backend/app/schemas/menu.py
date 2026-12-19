from datetime import date, datetime
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field


CuisineType = Literal["Indian", "Chinese", "Italian", "Other"]


class MenuExtractIn(BaseModel):
    restaurant_id: Optional[int] = None
    background: bool = False
    model_version: Optional[str] = None


class MenuExtractionJobOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    restaurant_id: int
    status: str
    total_reviews: int
    processed_reviews: int
    skipped_unchanged: int
    dishes_found: int
    model_version: str
    error_message: Optional[str] = None
    started_at: datetime
    completed_at: Optional[datetime] = None


class DishAttributeScoreOut(BaseModel):
    attribute: str
    score: float
    positive_pct: int
    mentions: int
    positive_count: int
    negative_count: int


class DishSummaryOut(BaseModel):
    dish_name: str
    cuisine: str
    mentions: int
    low_data: bool
    avg_rating: float
    positive_count: int
    neutral_count: int
    negative_count: int
    positive_pct: int
    neutral_pct: int
    negative_pct: int
    attributes: Dict[str, DishAttributeScoreOut] = Field(default_factory=dict)


class CuisineSummaryOut(BaseModel):
    cuisine: str
    dish_count: int
    mentions: int
    avg_rating: float
    positive_pct: int
    neutral_pct: int
    negative_pct: int


class DishRecommendationOut(BaseModel):
    dish_name: str
    cuisine: str
    priority: str
    focus_attribute: str
    message: str
    evidence: List[dict] = Field(default_factory=list)


class MenuDashboardOut(BaseModel):
    restaurant_id: int
    restaurant_name: str
    total_reviews: int
    analyzed_reviews: int
    total_dish_mentions: int
    min_mentions_threshold: int
    model_version: str
    has_structured_menu: bool
    top_dishes: List[DishSummaryOut] = Field(default_factory=list)
    appreciated_dishes: List[DishSummaryOut] = Field(default_factory=list)
    complained_dishes: List[DishSummaryOut] = Field(default_factory=list)
    cuisine_comparison: List[CuisineSummaryOut] = Field(default_factory=list)
    recommendations: List[DishRecommendationOut] = Field(default_factory=list)
    last_job: Optional[MenuExtractionJobOut] = None


class DishReviewEvidenceOut(BaseModel):
    review_id: int
    review_code: str
    review_date: Optional[date] = None
    rating: float
    dish_sentiment: str
    matched_text: str
    review_text: str
    attributes: Dict[str, dict] = Field(default_factory=dict)


class DishTrendPointOut(BaseModel):
    period: str
    mentions: int
    avg_rating: float
    positive_pct: int
    negative_pct: int


class DishDetailOut(BaseModel):
    restaurant_id: int
    restaurant_name: str
    summary: DishSummaryOut
    trend: List[DishTrendPointOut] = Field(default_factory=list)
    recommendations: List[DishRecommendationOut] = Field(default_factory=list)
    reviews: List[DishReviewEvidenceOut] = Field(default_factory=list)


class DishMergeIn(BaseModel):
    restaurant_id: int
    source_dish: str = Field(..., min_length=2, max_length=140)
    target_dish: str = Field(..., min_length=2, max_length=140)


class DishHideIn(BaseModel):
    restaurant_id: int
    dish_name: str = Field(..., min_length=2, max_length=140)
    hidden: bool = True


class DishCuisineIn(BaseModel):
    restaurant_id: int
    dish_name: str = Field(..., min_length=2, max_length=140)
    cuisine: CuisineType


class StructuredMenuItemsIn(BaseModel):
    restaurant_id: int
    items: List[dict] = Field(..., min_length=1)


class MenuConfigUpdateIn(BaseModel):
    min_mentions_threshold: Optional[int] = Field(default=None, ge=1, le=50)
    appreciated_min_positive_pct: Optional[int] = Field(default=None, ge=1, le=100)
    complained_min_negative_pct: Optional[int] = Field(default=None, ge=1, le=100)
    model_version: Optional[str] = Field(default=None, min_length=2, max_length=40)
