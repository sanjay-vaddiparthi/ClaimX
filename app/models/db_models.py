"""SQLAlchemy ORM models for claims, documents, policy templates, guidelines, tariffs, and audit logs."""

import uuid
from datetime import date, datetime, timezone

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    """Registered platform user with bcrypt-hashed password and role-based identity."""

    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    full_name: Mapped[str] = mapped_column(String(128))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    hashed_password: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(32), default="CLAIMS_REVIEWER")  # CLAIMS_REVIEWER | HOSPITAL_DESK | PATIENT | ADMIN
    organization: Mapped[str | None] = mapped_column(String(200), nullable=True)
    mobile_number: Mapped[str | None] = mapped_column(String(32), nullable=True)
    alternate_mobile_number: Mapped[str | None] = mapped_column(String(32), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class EmailVerification(Base):
    """Short-lived pending patient signup and one-time email verification state."""

    __tablename__ = "email_verifications"

    email: Mapped[str] = mapped_column(String(255), primary_key=True)
    full_name: Mapped[str] = mapped_column(String(128))
    hashed_password: Mapped[str] = mapped_column(String(255))
    code_hash: Mapped[str] = mapped_column(String(64))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PasswordReset(Base):
    """Short-lived one-time password reset challenge."""

    __tablename__ = "password_resets"

    email: Mapped[str] = mapped_column(String(255), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PolicyTemplate(Base):
    """Health insurance policy rules, waiting periods, sub-limits, exclusions, and network hospitals."""

    __tablename__ = "policy_templates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    policy_number: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    insurer_name: Mapped[str] = mapped_column(String(128))
    plan_name: Mapped[str] = mapped_column(String(128))
    holder_name: Mapped[str] = mapped_column(String(128))
    policy_start_date: Mapped[date] = mapped_column(Date)
    policy_end_date: Mapped[date] = mapped_column(Date)
    sum_insured: Mapped[float] = mapped_column(Float, default=500000.0)
    available_balance: Mapped[float] = mapped_column(Float, default=500000.0)
    room_rent_daily_cap: Mapped[float] = mapped_column(Float, default=5000.0)
    icu_daily_cap: Mapped[float] = mapped_column(Float, default=10000.0)
    copay_pct: Mapped[float] = mapped_column(Float, default=0.0)
    initial_waiting_days: Mapped[int] = mapped_column(Integer, default=30)
    ped_waiting_days: Mapped[int] = mapped_column(Integer, default=1095)
    declared_peds: Mapped[list] = mapped_column(JSON, default=list)
    specific_waiting_periods: Mapped[dict] = mapped_column(JSON, default=dict)
    sub_limits: Mapped[list] = mapped_column(JSON, default=list)
    exclusions: Mapped[list] = mapped_column(JSON, default=list)
    network_hospitals: Mapped[list] = mapped_column(JSON, default=list)
    clauses: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class ClinicalGuideline(Base):
    """Evidence-based clinical guidelines and length-of-stay benchmarks."""

    __tablename__ = "clinical_guidelines"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    condition_code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    condition_name: Mapped[str] = mapped_column(String(200))
    keywords: Mapped[list] = mapped_column(JSON, default=list)
    expected_los_min_days: Mapped[int] = mapped_column(Integer, default=1)
    expected_los_typical_days: Mapped[int] = mapped_column(Integer, default=3)
    expected_los_max_days: Mapped[int] = mapped_column(Integer, default=5)
    max_icu_days: Mapped[int] = mapped_column(Integer, default=1)
    inpatient_necessity_criteria: Mapped[list] = mapped_column(JSON, default=list)
    required_evidence: Mapped[list] = mapped_column(JSON, default=list)
    guideline_source: Mapped[str] = mapped_column(String(128))
    guideline_clause: Mapped[str] = mapped_column(String(128))
    notes: Mapped[str] = mapped_column(Text, default="")


class TariffBenchmark(Base):
    """Standard hospital tariff rates for billing anomaly and inflation detection."""

    __tablename__ = "tariff_benchmarks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    item_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    item_name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(64))
    keywords: Mapped[list] = mapped_column(JSON, default=list)
    standard_rate: Mapped[float] = mapped_column(Float)
    max_allowed_rate: Mapped[float] = mapped_column(Float)
    unit: Mapped[str] = mapped_column(String(32), default="per_unit")
    city_tier: Mapped[str] = mapped_column(String(32), default="Tier-1")


class Claim(Base):
    """Core cashless claim / pre-auth / discharge record with journey state and AI assessment."""

    __tablename__ = "claims"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    claim_number: Mapped[str] = mapped_column(String(48), unique=True, index=True)
    claim_type: Mapped[str] = mapped_column(String(32), default="PRE_AUTH")  # PRE_AUTH | DISCHARGE | SETTLEMENT
    stage: Mapped[str] = mapped_column(String(48), default="PRE_AUTH_SUBMITTED", index=True)
    current_owner: Mapped[str] = mapped_column(String(48), default="INSURER_AI_COPILOT", index=True)
    pending_action: Mapped[str] = mapped_column(String(255), default="Run AI completeness and coverage check")
    delay_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    priority: Mapped[str] = mapped_column(String(16), default="NORMAL")

    # Patient & Hospital Context
    patient_name: Mapped[str] = mapped_column(String(128), default="Unknown Patient")
    patient_age: Mapped[int | None] = mapped_column(Integer, nullable=True)
    patient_gender: Mapped[str | None] = mapped_column(String(24), nullable=True)
    patient_phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    patient_user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id"), nullable=True, index=True
    )
    hospital_organization: Mapped[str | None] = mapped_column(String(200), nullable=True, index=True)
    preferred_language: Mapped[str] = mapped_column(String(16), default="en")
    policy_number: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    hospital_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    hospital_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    admission_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    discharge_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    length_of_stay_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    icu_days: Mapped[int] = mapped_column(Integer, default=0)
    primary_diagnosis: Mapped[str | None] = mapped_column(String(255), nullable=True)
    icd_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    procedures: Mapped[list] = mapped_column(JSON, default=list)

    # Financials
    claimed_amount: Mapped[float] = mapped_column(Float, default=0.0)
    eligible_amount: Mapped[float] = mapped_column(Float, default=0.0)
    approved_amount: Mapped[float] = mapped_column(Float, default=0.0)
    deducted_amount: Mapped[float] = mapped_column(Float, default=0.0)
    patient_payable_amount: Mapped[float] = mapped_column(Float, default=0.0)

    # AI Evaluation Outputs
    overall_decision: Mapped[str] = mapped_column(String(48), default="PENDING")
    confidence_score: Mapped[float] = mapped_column(Float, default=0.0)
    completeness_score: Mapped[float] = mapped_column(Float, default=0.0)
    missing_documents: Mapped[list] = mapped_column(JSON, default=list)
    extracted_summary: Mapped[dict] = mapped_column(JSON, default=dict)
    coverage_checks: Mapped[list] = mapped_column(JSON, default=list)
    clinical_validation: Mapped[dict] = mapped_column(JSON, default=dict)
    billing_audit: Mapped[dict] = mapped_column(JSON, default=dict)
    citations: Mapped[list] = mapped_column(JSON, default=list)
    ambiguity_reasons: Mapped[list] = mapped_column(JSON, default=list)
    patient_plain_summary: Mapped[str] = mapped_column(Text, default="")
    patient_summary_localized: Mapped[dict] = mapped_column(JSON, default=dict)

    # Reviewer-in-the-loop fields
    reviewer_decision: Mapped[str | None] = mapped_column(String(32), nullable=True)
    reviewer_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    sla_deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    documents: Mapped[list["ClaimDocument"]] = relationship(
        "ClaimDocument", back_populates="claim", cascade="all, delete-orphan"
    )
    audit_logs: Mapped[list["AuditLog"]] = relationship(
        "AuditLog", back_populates="claim", cascade="all, delete-orphan", order_by="AuditLog.created_at.desc()"
    )
    share_tokens: Mapped[list["ClaimShareToken"]] = relationship(
        "ClaimShareToken", back_populates="claim", cascade="all, delete-orphan", passive_deletes=True
    )
    comments: Mapped[list["ClaimComment"]] = relationship(
        "ClaimComment", back_populates="claim", cascade="all, delete-orphan", passive_deletes=True, order_by="ClaimComment.created_at"
    )
    assistant_messages: Mapped[list["AssistantMessage"]] = relationship(
        "AssistantMessage", back_populates="claim", cascade="all, delete-orphan", passive_deletes=True, order_by="AssistantMessage.created_at"
    )


class ClaimDocument(Base):
    """Uploaded or ingested claim documents (bills, discharge summaries, policies, prescriptions, labs)."""

    __tablename__ = "claim_documents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    claim_id: Mapped[str] = mapped_column(String(36), ForeignKey("claims.id", ondelete="CASCADE"), index=True)
    doc_type: Mapped[str] = mapped_column(String(48), default="OTHER")
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(128), default="text/plain")
    raw_text: Mapped[str] = mapped_column(Text, default="")
    extracted_data: Mapped[dict] = mapped_column(JSON, default=dict)
    extraction_confidence: Mapped[float] = mapped_column(Float, default=0.0)
    extraction_warnings: Mapped[list] = mapped_column(JSON, default=list)
    is_handwritten_or_scanned: Mapped[bool] = mapped_column(Boolean, default=False)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    claim: Mapped["Claim"] = relationship("Claim", back_populates="documents")


class AuditLog(Base):
    """Immutable audit trail for all AI evaluations, document uploads, and reviewer decisions."""

    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    claim_id: Mapped[str] = mapped_column(String(36), ForeignKey("claims.id", ondelete="CASCADE"), index=True)
    actor_type: Mapped[str] = mapped_column(String(32))  # SYSTEM | AI_COPILOT | HOSPITAL | PATIENT | HUMAN_REVIEWER
    actor_name: Mapped[str] = mapped_column(String(128))
    action: Mapped[str] = mapped_column(String(64))
    previous_stage: Mapped[str | None] = mapped_column(String(48), nullable=True)
    new_stage: Mapped[str | None] = mapped_column(String(48), nullable=True)
    previous_owner: Mapped[str | None] = mapped_column(String(48), nullable=True)
    new_owner: Mapped[str | None] = mapped_column(String(48), nullable=True)
    rationale: Mapped[str] = mapped_column(Text, default="")
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    claim: Mapped["Claim"] = relationship("Claim", back_populates="audit_logs")


class ClaimShareToken(Base):
    """Scoped, expiring read-only share token for external claim timeline viewing."""

    __tablename__ = "claim_share_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    claim_id: Mapped[str] = mapped_column(String(36), ForeignKey("claims.id", ondelete="CASCADE"), index=True)
    token: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[str] = mapped_column(String(128))
    created_by_user_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    claim: Mapped["Claim"] = relationship("Claim", back_populates="share_tokens")


class Notification(Base):
    """User-targeted real-time notification for claim transitions, queries, comments, and SLA alerts."""

    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    claim_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("claims.id", ondelete="CASCADE"), nullable=True, index=True
    )
    claim_number: Mapped[str | None] = mapped_column(String(48), nullable=True)
    title: Mapped[str] = mapped_column(String(160))
    message: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(32), default="STAGE_CHANGE")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class ClaimComment(Base):
    """Threaded discussion comment on a claim between hospital desk, reviewer, admin, and patient."""

    __tablename__ = "claim_comments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    claim_id: Mapped[str] = mapped_column(String(36), ForeignKey("claims.id", ondelete="CASCADE"), index=True)
    author_user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    author_name: Mapped[str] = mapped_column(String(128))
    author_role: Mapped[str] = mapped_column(String(32))
    visibility: Mapped[str] = mapped_column(String(16), default="ALL")  # ALL | INTERNAL
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    claim: Mapped["Claim"] = relationship("Claim", back_populates="comments")


class AssistantMessage(Base):
    """Persisted multilingual assistant conversation turns scoped by user and claim."""

    __tablename__ = "assistant_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    claim_id: Mapped[str] = mapped_column(String(36), ForeignKey("claims.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(16))  # user | assistant
    content: Mapped[str] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(16), default="en")
    is_voice: Mapped[bool] = mapped_column(Boolean, default=False)
    citations: Mapped[list] = mapped_column(JSON, default=list)
    used_llm: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    claim: Mapped["Claim"] = relationship("Claim", back_populates="assistant_messages")
