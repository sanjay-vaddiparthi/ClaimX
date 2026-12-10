"""Pydantic schemas for real-time notifications, SLA alerts, and threaded claim comments."""

from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    claim_id: str | None = None
    claim_number: str | None = None
    title: str
    message: str
    category: str
    is_read: bool
    created_at: datetime


class NotificationListResponse(BaseModel):
    unread_count: int
    items: list[NotificationResponse]


class SlaCheckResponse(BaseModel):
    overdue_claims_checked: int
    notifications_created: int


class ClaimCommentCreateRequest(BaseModel):
    body: str = Field(..., min_length=1, max_length=4000)
    visibility: str = Field(default="ALL", description="ALL | INTERNAL")

    @field_validator("body")
    @classmethod
    def clean_body(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Comment cannot be empty.")
        return cleaned

    @field_validator("visibility")
    @classmethod
    def normalize_visibility(cls, value: str) -> str:
        cleaned = value.strip().upper()
        return cleaned if cleaned in ("ALL", "INTERNAL") else "ALL"


class ClaimCommentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    claim_id: str
    author_user_id: str | None = None
    author_name: str
    author_role: str
    visibility: str
    body: str
    created_at: datetime
