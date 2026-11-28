"""Build an isolated, advisory-only preview of proposed claim corrections."""

from copy import deepcopy

from app.models.db_models import Claim
from app.schemas.digital_twin import DigitalTwinRequest, DigitalTwinResponse

DOCUMENT_MATCHES = {
    "BILL": ("bill", "invoice", "itemized"),
    "DISCHARGE_SUMMARY": ("discharge", "summary"),
    "PRESCRIPTION": ("prescription", "consultation", "medication"),
    "LAB_REPORT": ("lab", "investigation", "diagnostic", "test report"),
    "POLICY": ("policy", "insurance schedule"),
}


def _readiness_score(
    missing: list[str],
    checks: list[dict],
    clinical: dict,
    anomalies: list[dict],
    evaluated: bool,
) -> int:
    if not evaluated:
        return 0
    unresolved_checks = sum(
        check.get("status") not in ("COVERED", "SIMULATED_RESOLVED")
        for check in checks
    )
    clinical_issues = sum(
        clinical.get(key) not in (None, "", "APPROPRIATE", "COVERED")
        for key in ("medical_necessity_status", "los_status", "icu_status")
    )
    penalty = len(missing) * 12 + unresolved_checks * 8 + clinical_issues * 8 + len(anomalies) * 10
    return max(0, 100 - penalty)


def _issues(
    missing: list[str],
    checks: list[dict],
    clinical: dict,
    anomalies: list[dict],
    evaluated: bool,
) -> list[str]:
    if not evaluated:
        return ["Run claim evaluation before comparing readiness."]

    issues = [f"Missing document: {item}" for item in missing]
    issues.extend(
        f"Policy check: {check.get('check_name', 'Unresolved policy finding')}"
        for check in checks
        if check.get("status") not in ("COVERED", "SIMULATED_RESOLVED")
    )
    for key in ("medical_necessity_status", "los_status", "icu_status"):
        value = clinical.get(key)
        if value and value not in ("APPROPRIATE", "COVERED"):
            issues.append(f"Clinical check: {key.replace('_', ' ').title()} — {value}")
    issues.extend(
        f"Billing anomaly: {item.get('type', 'Unclassified')} — {item.get('item') or item.get('reason') or 'Review required'}"
        for item in anomalies
    )
    return issues


def simulate_claim(claim: Claim, request: DigitalTwinRequest) -> DigitalTwinResponse:
    """Apply corrections to copied evaluation findings without mutating persisted claim data."""
    original_missing = list(claim.missing_documents or [])
    original_checks = deepcopy(claim.coverage_checks or [])
    original_anomalies = deepcopy((claim.billing_audit or {}).get("anomalies", []))
    clinical = deepcopy(claim.clinical_validation or {})
    simulated_missing = original_missing.copy()
    simulated_checks = deepcopy(original_checks)
    simulated_anomalies = deepcopy(original_anomalies)
    applied_changes: list[str] = []
    reconciled_deduction = 0.0

    for doc_type in request.uploaded_document_types:
        terms = DOCUMENT_MATCHES[doc_type]
        matched = [
            item for item in simulated_missing
            if any(term in item.lower() for term in terms)
        ]
        if matched:
            simulated_missing = [item for item in simulated_missing if item not in matched]
            applied_changes.append(
                f"Simulated upload of {doc_type.replace('_', ' ').lower()} resolves: {', '.join(matched)}"
            )
        else:
            applied_changes.append(
                f"Simulated {doc_type.replace('_', ' ').lower()} upload; no matching missing-document finding was cleared."
            )

    if request.corrected_room_category:
        room_checks = [
            check for check in simulated_checks
            if "room rent" in check.get("check_name", "").lower()
        ]
        if room_checks:
            for check in room_checks:
                check["simulation_note"] = (
                    f"Room category changed to {request.corrected_room_category} for this preview. "
                    "Verify the billed rate against the policy cap; this correction alone does not clear the finding."
                )
            applied_changes.append(
                f"Room category set to {request.corrected_room_category} for simulation; related policy checks remain subject to verification."
            )
        else:
            applied_changes.append(
                f"Room category set to {request.corrected_room_category} for simulation; no room-rent policy finding was present."
            )

    for index in sorted(set(request.reconciled_anomaly_indices), reverse=True):
        if index < 0 or index >= len(simulated_anomalies):
            raise ValueError(f"Billing anomaly index {index} is not present on this claim.")
        anomaly = simulated_anomalies[index]
        if anomaly.get("type") != "DUPLICATE_LINE_ITEM":
            raise ValueError("Only duplicate-line-item findings can be reconciled in this simulation.")
        description = anomaly.get("item") or "duplicate charge"
        reconciled_deduction += float(anomaly.get("deduction") or 0.0)
        simulated_anomalies.pop(index)
        applied_changes.append(f"Marked duplicate charge '{description}' as reconciled in this simulation.")

    evaluated = bool(original_checks or original_missing or claim.clinical_validation or claim.billing_audit)
    simulated_eligible_amount = min(
        float(claim.claimed_amount or 0.0),
        float(claim.eligible_amount or 0.0) + reconciled_deduction,
    )
    return DigitalTwinResponse(
        claim_number=claim.claim_number,
        disclaimer=(
            "Simulation only. The actual claim and its audit trail are unchanged. "
            "Readiness is an advisory issue-count estimate, not an approval prediction or guarantee."
        ),
        original_readiness_score=_readiness_score(
            original_missing, original_checks, clinical, original_anomalies, evaluated
        ),
        simulated_readiness_score=_readiness_score(
            simulated_missing, simulated_checks, clinical, simulated_anomalies, evaluated
        ),
        original_eligible_amount=float(claim.eligible_amount or 0.0),
        simulated_eligible_amount=simulated_eligible_amount,
        original_patient_payable_amount=float(claim.patient_payable_amount or 0.0),
        simulated_patient_payable_amount=max(
            0.0, float(claim.claimed_amount or 0.0) - simulated_eligible_amount
        ),
        original_missing_documents=original_missing,
        simulated_missing_documents=simulated_missing,
        original_coverage_checks=original_checks,
        simulated_coverage_checks=simulated_checks,
        original_billing_anomalies=original_anomalies,
        simulated_billing_anomalies=simulated_anomalies,
        original_issues=_issues(original_missing, original_checks, clinical, original_anomalies, evaluated),
        simulated_issues=_issues(simulated_missing, simulated_checks, clinical, simulated_anomalies, evaluated),
        applied_changes=applied_changes,
    )
