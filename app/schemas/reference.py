"""Pydantic schemas for reference data (policies, clinical guidelines, tariffs) and voice/text assistant."""

from datetime import date, datetime
from typing import Any
from pydantic import BaseModel, ConfigDict, Field, model_validator


class PolicyTemplateCreateRequest(BaseModel):
    policy_number: str = Field(..., min_length=3)
    insurer_name: str = Field(..., min_length=2, max_length=128)
    plan_name: str = Field(..., min_length=2, max_length=128)
    holder_name: str = Field(..., min_length=2, max_length=128)
    policy_start_date: date
    policy_end_date: date
    sum_insured: float = Field(default=500000.0, gt=0)
    available_balance: float | None = Field(default=None, ge=0)
    room_rent_daily_cap: float = Field(default=5000.0, gt=0)
    icu_daily_cap: float = Field(default=10000.0, gt=0)
    copay_pct: float = Field(default=0.0, ge=0, le=100)
    initial_waiting_days: int = Field(default=30, ge=0)
    ped_waiting_days: int = Field(default=1095, ge=0)
    declared_peds: list[str] = Field(default_factory=list)
    specific_waiting_periods: dict[str, int] = Field(default_factory=dict)
    sub_limits: list[dict[str, Any]] = Field(default_factory=list)
    exclusions: list[dict[str, Any]] = Field(default_factory=list)
    network_hospitals: list[dict[str, Any]] = Field(default_factory=list)
    clauses: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_policy_dates_and_balance(self):
        if self.policy_end_date < self.policy_start_date:
            raise ValueError("Policy end date must be on or after the start date.")
        if self.available_balance is not None and self.available_balance > self.sum_insured:
            raise ValueError("Available balance cannot exceed the sum insured.")
        return self


class ClinicalGuidelineCreateRequest(BaseModel):
    condition_code: str = Field(..., min_length=2)
    condition_name: str
    keywords: list[str] = Field(default_factory=list)
    expected_los_min_days: int = 1
    expected_los_typical_days: int = 3
    expected_los_max_days: int = 5
    max_icu_days: int = 1
    inpatient_necessity_criteria: list[str] = Field(default_factory=list)
    required_evidence: list[str] = Field(default_factory=list)
    guideline_source: str = "ICMR Standard Treatment Guidelines"
    guideline_clause: str = "STG-CUSTOM"
    notes: str = ""


class TariffBenchmarkCreateRequest(BaseModel):
    item_code: str = Field(..., min_length=2)
    item_name: str
    category: str
    keywords: list[str] = Field(default_factory=list)
    standard_rate: float = Field(..., ge=0)
    max_allowed_rate: float = Field(..., ge=0)
    unit: str = "per_unit"
    city_tier: str = "Tier-1"

    @model_validator(mode="after")
    def validate_rate_range(self):
        if self.max_allowed_rate < self.standard_rate:
            raise ValueError("Upper reference rate must be at least the standard rate.")
        return self


class PolicyTemplateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    policy_number: str
    insurer_name: str
    plan_name: str
    holder_name: str
    policy_start_date: date
    policy_end_date: date
    sum_insured: float
    available_balance: float
    room_rent_daily_cap: float
    icu_daily_cap: float
    copay_pct: float
    initial_waiting_days: int
    ped_waiting_days: int
    declared_peds: list[str]
    specific_waiting_periods: dict[str, int]
    sub_limits: list[dict[str, Any]]
    exclusions: list[dict[str, Any]]
    network_hospitals: list[dict[str, Any]]
    clauses: dict[str, Any]
    is_active: bool


class PolicyStatusUpdateRequest(BaseModel):
    is_active: bool


class HospitalOptionResponse(BaseModel):
    hospital_name: str
    hospital_id: str | None = None
    city: str | None = None
    tier: str | None = None


class ClinicalGuidelineResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    condition_code: str
    condition_name: str
    keywords: list[str]
    expected_los_min_days: int
    expected_los_typical_days: int
    expected_los_max_days: int
    max_icu_days: int
    inpatient_necessity_criteria: list[str]
    required_evidence: list[str]
    guideline_source: str
    guideline_clause: str
    notes: str


class TariffBenchmarkResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    item_code: str
    item_name: str
    category: str
    keywords: list[str]
    standard_rate: float
    max_allowed_rate: float
    unit: str
    city_tier: str


class AssistantQueryRequest(BaseModel):
    """Multilingual status or voice-transcript query for a claim."""

    claim_number_or_id: str = Field(..., description="Claim ID or claim number (e.g. CLM-2026-0001)")
    question: str = Field(..., min_length=2)
    language: str = Field(default="en", description="Response language code: en | hi | ta | te | kn | mr | bn")
    is_voice_transcript: bool = Field(default=False)


class AssistantQueryResponse(BaseModel):
    claim_id: str
    claim_number: str
    language: str
    answer: str
    structured_status: dict[str, Any]
    used_llm: bool


class TranslateTextRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=12000)
    language: str = Field(..., min_length=2, max_length=12, pattern=r"^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})?$")


class TranslateTextResponse(BaseModel):
    translated_text: str
    language: str


class AssistantMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    claim_id: str
    role: str
    content: str
    language: str
    is_voice: bool
    citations: list[dict[str, Any]]
    used_llm: bool
    created_at: datetime


class AssistantTranscribeResponse(BaseModel):
    transcript: str
    language: str
    used_llm: bool
