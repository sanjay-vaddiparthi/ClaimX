"""Pydantic schemas for pre-submission cost and coverage estimation."""

from datetime import date
from typing import Any

from pydantic import BaseModel, Field


class CoverageEstimateRequest(BaseModel):
    """Advisory pre-admission / pre-submission cost and coverage estimation input."""

    policy_number: str = Field(..., min_length=3, max_length=64)
    hospital_name: str | None = Field(default=None, max_length=200)
    hospital_id: str | None = Field(default=None, max_length=64)
    primary_diagnosis: str = Field(..., min_length=2, max_length=255)
    icd_code: str | None = Field(default=None, max_length=32)
    procedures: list[str] = Field(default_factory=list)
    room_category: str = Field(
        default="single_private",
        description="general_ward | semi_private | single_private | deluxe_suite",
    )
    daily_room_rate: float | None = Field(default=None, ge=0.0)
    estimated_los_days: int | None = Field(default=None, ge=1, le=90)
    estimated_icu_days: int = Field(default=0, ge=0, le=60)
    estimated_total_amount: float | None = Field(default=None, ge=0.0)
    estimated_consumables_amount: float = Field(default=0.0, ge=0.0)
    admission_date: date | None = None


class DeductionBreakdownItem(BaseModel):
    """Single line in the itemized estimated out-of-pocket breakdown."""

    label: str
    category: str
    clause_id: str | None = None
    amount: float
    explanation: str


class CoverageEstimateResponse(BaseModel):
    """Advisory pre-submission coverage, out-of-pocket breakdown, and required documents."""

    disclaimer: str
    policy_found: bool
    policy_number: str
    insurer_name: str | None = None
    plan_name: str | None = None
    in_network_hospital: bool = False
    guideline_matched: bool = False
    guideline_condition: str | None = None
    expected_los_range: str | None = None
    estimated_los_days: int
    estimated_icu_days: int
    room_category: str
    daily_room_rate: float
    room_rent_daily_cap: float
    proportionate_deduction_ratio: float
    copay_pct: float
    available_balance: float
    estimated_total_cost: float
    estimated_covered_amount: float
    estimated_deductions_total: float
    estimated_patient_payable: float
    coverage_verdict: str
    coverage_checks: list[dict[str, Any]]
    deduction_breakdown: list[DeductionBreakdownItem]
    required_documents: list[str]
    clinical_notes: list[str]
    citations: list[dict[str, Any]]
