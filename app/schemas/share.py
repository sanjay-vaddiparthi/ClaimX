"""Pydantic schemas for shareable read-only claim timeline links."""

from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


class ShareLinkCreateRequest(BaseModel):
    expires_in_hours: int = Field(default=72, ge=1, le=720)


class ShareLinkResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    claim_id: str
    token: str
    expires_at: datetime
    created_by: str
    revoked: bool
    created_at: datetime


class PublicTimelineEntry(BaseModel):
    id: str
    action: str
    actor_type: str
    new_stage: str | None = None
    rationale: str
    created_at: datetime


class PublicClaimTimelineResponse(BaseModel):
    claim_number: str
    claim_type: str
    patient_name: str
    hospital_name: str | None = None
    stage: str
    pending_action: str
    delay_reason: str | None = None
    language: str
    plain_language_update: str
    claimed_amount: float
    estimated_covered_amount: float
    estimated_patient_owed: float
    missing_items: list[str]
    sla_deadline: datetime | None = None
    expires_at: datetime
    timeline: list[PublicTimelineEntry]
