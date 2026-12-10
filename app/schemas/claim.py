"""Pydantic schemas for claims, AI evaluation outputs, claim journey status, and patient views."""

from datetime import date, datetime
from typing import Any
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.document import ClaimDocumentResponse


class ClaimCreateRequest(BaseModel):
    """Create a new claim (optionally with initial patient/hospital metadata or inline documents)."""

    claim_type: str = Field(default="PRE_AUTH", description="PRE_AUTH | DISCHARGE | SETTLEMENT")
    patient_name: str | None = None
    patient_age: int | None = Field(default=None, ge=0, le=120)
    patient_gender: str | None = None
    patient_phone: str | None = None
    patient_email: str | None = Field(default=None, description="Optional registered patient account to link to this claim.")
    preferred_language: str = Field(default="en", description="en | hi | ta | te | kn | mr | bn")
    policy_number: str | None = None
    hospital_name: str | None = None
    hospital_id: str | None = None
    admission_date: date | None = None
    discharge_date: date | None = None
    icu_days: int = Field(default=0, ge=0)
    primary_diagnosis: str | None = None
    icd_code: str | None = None
    procedures: list[str] = Field(default_factory=list)
    claimed_amount: float = Field(default=0.0, gt=0)
    priority: str = Field(default="NORMAL", description="LOW | NORMAL | HIGH | URGENT")

    @model_validator(mode="after")
    def validate_stay_dates(self) -> "ClaimCreateRequest":
        if self.admission_date and self.discharge_date and self.discharge_date < self.admission_date:
            raise ValueError("Discharge date cannot be before admission date.")
        return self


class EvaluateClaimRequest(BaseModel):
    """Options for running the AI Copilot evaluation pipeline on a claim."""

    use_llm: bool = Field(default=True, description="Whether to invoke Google Gemini in addition to rule engines")
    target_language: str | None = Field(default=None, description="Optional override for patient plain-language summary")


class ClaimUpdateRequest(BaseModel):
    """Partially update claim metadata."""

    patient_name: str | None = None
    patient_age: int | None = Field(default=None, ge=0, le=120)
    patient_gender: str | None = None
    patient_phone: str | None = None
    preferred_language: str | None = None
    policy_number: str | None = None
    hospital_name: str | None = None
    hospital_id: str | None = None
    admission_date: date | None = None
    discharge_date: date | None = None
    icu_days: int | None = Field(default=None, ge=0)
    primary_diagnosis: str | None = None
    icd_code: str | None = None
    procedures: list[str] | None = None
    claimed_amount: float | None = Field(default=None, ge=0)
    priority: str | None = None


class DischargeSubmissionRequest(BaseModel):
    """Transition an existing pre-auth claim to discharge approval stage."""

    discharge_date: date
    icu_days: int | None = None
    final_bill_amount: float | None = None
    submitted_by: str = Field(default="Hospital Insurance Desk")
    notes: str = Field(default="Final discharge packet submitted for cashless discharge approval.")


class QueryResponseRequest(BaseModel):
    """Hospital or patient response to an open reviewer/copilot query."""

    responder_type: str = Field(default="HOSPITAL", description="HOSPITAL | PATIENT")
    responder_name: str = Field(default="Hospital Insurance Desk")
    response_notes: str = Field(..., min_length=3)
    auto_reevaluate: bool = Field(default=True)
    use_llm: bool = Field(default=True)


class SettlementRequest(BaseModel):
    """Mark an approved claim as settled by TPA/Insurer."""

    settled_by: str = Field(default="TPA Settlement Desk")
    utr_reference: str = Field(..., min_length=3)
    settled_amount: float | None = None
    notes: str = Field(default="Cashless claim settled with network hospital.")


class DashboardSummaryResponse(BaseModel):
    """Operational KPIs for hospital desk and claims reviewer dashboards."""

    total_claims: int
    by_stage: dict[str, int]
    by_owner: dict[str, int]
    by_priority: dict[str, int]
    pending_human_review: int
    queries_waiting_on_hospital_or_patient: int
    sla_overdue_count: int
    total_claimed_amount: float
    total_eligible_amount: float
    total_approved_amount: float
    total_deducted_amount: float
    average_confidence_score: float
    average_completeness_score: float


class AuditLogResponse(BaseModel):
    """Serialized audit trail entry."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    claim_id: str
    actor_type: str
    actor_name: str
    action: str
    previous_stage: str | None
    new_stage: str | None
    previous_owner: str | None
    new_owner: str | None
    rationale: str
    details: dict[str, Any]
    created_at: datetime


class ClaimStatusJourneyResponse(BaseModel):
    """Claim journey tracker view showing owner, pending action, delay reason, and timeline."""

    claim_id: str
    claim_number: str
    claim_type: str
    stage: str
    current_owner: str
    pending_action: str
    delay_reason: str | None
    priority: str
    sla_deadline: datetime | None
    overall_decision: str
    confidence_score: float
    completeness_score: float
    missing_documents: list[str]
    timeline: list[AuditLogResponse]


class PatientUpdateResponse(BaseModel):
    """Plain-language patient-facing update on coverage, missing items, and estimated out-of-pocket owed."""

    claim_id: str
    claim_number: str
    patient_name: str
    stage: str
    current_owner: str
    pending_action: str
    delay_reason: str | None
    language: str
    plain_language_update: str
    missing_items: list[str]
    claimed_amount: float
    estimated_covered_amount: float
    estimated_patient_owed: float
    deduction_reasons: list[str]


class ClaimSummaryResponse(BaseModel):
    """Compact claim summary for list views."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    claim_number: str
    claim_type: str
    stage: str
    current_owner: str
    pending_action: str
    delay_reason: str | None
    priority: str
    patient_name: str
    policy_number: str | None
    hospital_name: str | None
    primary_diagnosis: str | None
    claimed_amount: float
    eligible_amount: float
    approved_amount: float
    patient_payable_amount: float
    overall_decision: str
    confidence_score: float
    completeness_score: float
    created_at: datetime
    updated_at: datetime
    sla_deadline: datetime | None


class ClaimDetailResponse(ClaimSummaryResponse):
    """Full claim packet including extracted summary, policy checks, clinical validation, billing audit, docs, and audit logs."""

    patient_age: int | None
    patient_gender: str | None
    patient_phone: str | None
    preferred_language: str
    hospital_id: str | None
    admission_date: date | None
    discharge_date: date | None
    length_of_stay_days: int | None
    icu_days: int
    icd_code: str | None
    procedures: list[str]
    deducted_amount: float
    missing_documents: list[str]
    extracted_summary: dict[str, Any]
    coverage_checks: list[dict[str, Any]]
    clinical_validation: dict[str, Any]
    billing_audit: dict[str, Any]
    citations: list[dict[str, Any]]
    ambiguity_reasons: list[str]
    patient_plain_summary: str
    patient_summary_localized: dict[str, Any]
    reviewer_decision: str | None
    reviewer_notes: str | None
    reviewed_by: str | None
    reviewed_at: datetime | None
    sla_deadline: datetime | None
    documents: list[ClaimDocumentResponse] = Field(default_factory=list)
    audit_logs: list[AuditLogResponse] = Field(default_factory=list)
