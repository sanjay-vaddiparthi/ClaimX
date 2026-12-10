"""Pydantic schemas for human reviewer-in-the-loop workflow."""

from datetime import datetime
from pydantic import BaseModel, Field


class ReviewerActionRequest(BaseModel):
    """Human claims reviewer decision payload."""

    decision: str = Field(..., description="APPROVE | PARTIAL_APPROVE | QUERY | REJECT")
    reviewer_name: str = Field(default="Dr. Meera Nair (Senior Claims Reviewer)")
    notes: str = Field(..., min_length=3)
    approved_amount: float | None = Field(default=None, description="Override approved amount for APPROVE / PARTIAL_APPROVE")
    requested_items: list[str] = Field(default_factory=list, description="Specific documents or clarifications requested on QUERY")
    query_target_owner: str = Field(default="HOSPITAL_DESK", description="HOSPITAL_DESK | PATIENT")
    cited_clauses: list[str] = Field(default_factory=list)


class ReviewerQueueItem(BaseModel):
    """Item in the claims reviewer queue."""

    claim_id: str
    claim_number: str
    claim_type: str
    stage: str
    priority: str
    patient_name: str
    hospital_name: str | None
    primary_diagnosis: str | None
    claimed_amount: float
    eligible_amount: float
    overall_decision: str
    confidence_score: float
    completeness_score: float
    ambiguity_reasons: list[str]
    pending_action: str
    sla_deadline: datetime | None
    updated_at: datetime
