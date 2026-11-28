"""Request and response models for non-persistent claim readiness simulations."""

from typing import Any, Literal
from pydantic import BaseModel, Field


class DigitalTwinRequest(BaseModel):
    uploaded_document_types: list[
        Literal["BILL", "DISCHARGE_SUMMARY", "PRESCRIPTION", "LAB_REPORT", "POLICY"]
    ] = Field(default_factory=list)
    corrected_room_category: Literal["GENERAL", "SHARED", "PRIVATE", "DELUXE", "ICU"] | None = None
    reconciled_anomaly_indices: list[int] = Field(default_factory=list)


class DigitalTwinResponse(BaseModel):
    claim_number: str
    disclaimer: str
    original_readiness_score: int
    simulated_readiness_score: int
    original_eligible_amount: float
    simulated_eligible_amount: float
    original_patient_payable_amount: float
    simulated_patient_payable_amount: float
    original_missing_documents: list[str]
    simulated_missing_documents: list[str]
    original_coverage_checks: list[dict[str, Any]]
    simulated_coverage_checks: list[dict[str, Any]]
    original_billing_anomalies: list[dict[str, Any]]
    simulated_billing_anomalies: list[dict[str, Any]]
    original_issues: list[str]
    simulated_issues: list[str]
    applied_changes: list[str]
