from datetime import date, datetime
from typing import Dict, List, Optional

from pydantic import BaseModel, Field


class RestaurantOut(BaseModel):
    id: int
    slug: str
    name: str
    short_name: str
    region: str
    created_at: datetime

    model_config = {"from_attributes": True}


class RestaurantSearchItemOut(BaseModel):
    id: int
    slug: str
    name: str
    short_name: str
    region: str
    review_count: int
    avg_rating: float
    positive_pct: int


class ReviewRatingIn(BaseModel):
    overall_rating: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    food_quality: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    service_quality: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    cleanliness: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    ambience: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    value_for_money: Optional[float] = Field(default=None, ge=1.0, le=5.0)


class ReviewCreate(BaseModel):
    restaurant_id: int
    review_text: str = Field(..., min_length=5, max_length=4000)
    customer_name: Optional[str] = Field(default=None, max_length=100)
    category: Optional[str] = Field(default=None, max_length=64)
    overall_rating: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    sentiment: Optional[str] = Field(default=None, pattern="^(Positive|Negative|Neutral)$")
    aspects: List[str] = Field(default_factory=list)
    review_date: Optional[date] = None
    food_score: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    service_score: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    cleanliness_score: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    wait_time_score: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    food_quality: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    service_quality: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    cleanliness: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    ambience: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    value_for_money: Optional[float] = Field(default=None, ge=1.0, le=5.0)


class ReviewUpdate(BaseModel):
    review_text: Optional[str] = Field(default=None, min_length=5, max_length=4000)
    overall_rating: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    sentiment: Optional[str] = Field(default=None, pattern="^(Positive|Negative|Neutral)$")
    aspects: Optional[List[str]] = None
    quality_status: Optional[str] = Field(default=None, max_length=40)
    review_date: Optional[date] = None
    food_quality: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    service_quality: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    cleanliness: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    ambience: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    value_for_money: Optional[float] = Field(default=None, ge=1.0, le=5.0)


class ReviewOut(BaseModel):
    id: int
    review_code: str
    restaurant_id: int
    restaurant_name: Optional[str] = None
    review_text: str
    rating: float
    overall_rating: float
    sentiment: str
    aspects: List[str]
    aspect_summary: str
    quality_status: str
    review_date: Optional[date] = None
    food_score: Optional[float] = None
    service_score: Optional[float] = None
    cleanliness_score: Optional[float] = None
    wait_time_score: Optional[float] = None
    food_quality: Optional[float] = None
    service_quality: Optional[float] = None
    cleanliness: Optional[float] = None
    ambience: Optional[float] = None
    value_for_money: Optional[float] = None
    ai_classification: Optional[str] = None
    ai_reply_draft: Optional[str] = None
    ai_topics: List[str] = []
    ai_language: Optional[str] = None
    ai_is_posted: bool = False


class ReviewListResponse(BaseModel):
    items: List[ReviewOut]
    total: int
    page: int
    page_size: int
    sentiment_counts: dict


class TrendPointOut(BaseModel):
    month: str
    positive: int
    negative: int


class MonthlyRatingTrendOut(BaseModel):
    month: str
    month_key: str
    count: int
    avg_rating: float


class DashboardTrendsOut(BaseModel):
    has_previous_data: bool = False
    avg_rating_delta: Optional[float] = None
    positive_pct_delta: Optional[int] = None
    negative_pct_delta: Optional[int] = None
    total_reviews_delta: Optional[int] = None


class RatingBucketOut(BaseModel):
    star: str
    count: int
    pct: int


class AspectHighlightOut(BaseModel):
    name: str
    pct: int
    count: int


class DashboardSummaryOut(BaseModel):
    restaurant: RestaurantOut
    total_reviews: int
    avg_rating: float
    positive_pct: int
    positive_count: int
    negative_pct: int
    negative_count: int
    neutral_pct: int
    neutral_count: int
    trend_points: List[TrendPointOut] = Field(default_factory=list)
    sentiment_trends: List[TrendPointOut] = Field(default_factory=list)
    monthly_rating_trend: List[MonthlyRatingTrendOut] = Field(default_factory=list)
    trends: Optional[DashboardTrendsOut] = None
    excluded_count: int = 0
    rating_distribution: List[RatingBucketOut] = Field(default_factory=list)
    appreciated_aspects: List[AspectHighlightOut]
    complained_aspects: List[AspectHighlightOut]
    recent_reviews: List[ReviewOut]


class AspectSentimentOut(BaseModel):
    name: str
    total: int
    positive_pct: int
    neutral_pct: int
    negative_pct: int


class ComplaintHighlightOut(BaseModel):
    title: str
    mentions: int
    tone: str
    aspect: str
    description: str
    sample_review_code: str


class SentimentSummaryOut(BaseModel):
    total_reviews: int
    positive_pct: int
    neutral_pct: int
    negative_pct: int
    aspects: List[AspectSentimentOut]
    recurring_complaints: List[ComplaintHighlightOut] = Field(default_factory=list)


class SentimentAnalyzeIn(BaseModel):
    review_text: str = Field(..., min_length=3, max_length=4000)
    overall_rating: Optional[float] = Field(default=None, ge=1.0, le=5.0)


class SentimentAnalyzeOut(BaseModel):
    sentiment: str
    confidence: float
    aspects: List[str]
    aspect_sentiments: Dict[str, str]
    positive_keywords: int
    negative_keywords: int


class RecommendationOut(BaseModel):
    id: str
    title: str
    supporting_count: int
    aspect: str
    evidence_badge: str
    evidence_tone: str
    bullets: List[str]
    quote: str
    quote_id: str


class RecommendationListOut(BaseModel):
    restaurant_name: str
    total_reviews: int
    items: List[RecommendationOut]


class CompetitorTrendPointOut(BaseModel):
    month: str
    avg_rating: float
    count: int


class CompetitorRowOut(BaseModel):
    restaurant_id: int
    name: str
    region: str
    is_self: bool
    review_count: int
    avg_rating: float
    food_sentiment: int
    service_sentiment: int
    cleanliness: int
    cuisine: str = "Multi-Cuisine"
    price_for_two: int = 400
    similarity_score: int = 100
    positive_pct: int = 0
    neutral_pct: int = 0
    negative_pct: int = 0
    top_liked: List[str] = Field(default_factory=list)
    top_disliked: List[str] = Field(default_factory=list)
    monthly_trend: List[CompetitorTrendPointOut] = Field(default_factory=list)


class CompetitorSummaryOut(BaseModel):
    restaurant_id: int
    restaurant_name: str
    leads: List[str]
    lags: List[str]
    recommendations: List[str]


class QualityRecordOut(BaseModel):
    db_id: int
    id: str
    text: str
    full_text: str = ""
    signal: str
    severity: str = "Low"
    reasons: List[str] = Field(default_factory=list)
    matched_id: str
    similarity: str
    notes: str
    status: str
    review_date: Optional[str] = None
    rating: Optional[float] = None
    category: Optional[str] = None


class QualitySummaryOut(BaseModel):
    total_reviews: int
    duplicate_matches: int
    short_generic_flags: int
    suspicious_flags: int = 0
    excluded_count: int = 0
    flagged_count: int = 0
    good_count: int = 0
    average_count: int = 0
    bad_count: int = 0
    suspected_fake_count: int = 0
    corpus_quality_pct: float
    quality_trend_delta: Optional[float] = None
    records: List[QualityRecordOut]
    categorized_reviews: List[QualityRecordOut] = Field(default_factory=list)
