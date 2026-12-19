from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field


class AgentEvidenceOut(BaseModel):
    model_config = {"from_attributes": True}

    review_code: str
    rating: float
    excerpt: str


class AgentTaskOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    restaurant_id: int
    title: str
    description: str
    category: Literal["food", "taste", "price", "service"]
    priority: Literal["high", "medium", "low"]
    priority_score: float
    frequency: int
    severity_score: float
    evidence: List[AgentEvidenceOut]
    status: Literal["pending", "approved", "rejected"]
    decision_note: Optional[str] = None
    decided_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime


class AgentActivityLogOut(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    restaurant_id: int
    run_id: str
    step: str
    status: str
    message: str
    details: Dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class AgentRunIn(BaseModel):
    restaurant_id: Optional[int] = None


class AgentTaskDecisionIn(BaseModel):
    status: Literal["approved", "rejected"]
    note: Optional[str] = Field(default=None, max_length=500)


class AgentOverviewOut(BaseModel):
    restaurant_id: int
    restaurant_name: str
    total_reviews: int
    negative_reviews_count: int
    summary: Dict[str, int]
    category_counts: Dict[str, int]
    tasks: List[AgentTaskOut]
    logs: List[AgentActivityLogOut]
    last_run_id: Optional[str] = None
    tasks_created: int = 0
