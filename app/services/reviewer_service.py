"""Human claims reviewer-in-the-loop workflow & audit trail service."""

from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models.db_models import AuditLog, Claim
from app.schemas.review import ReviewerActionRequest


VALID_DECISIONS = {"APPROVE", "PARTIAL_APPROVE", "QUERY", "REJECT"}


def get_reviewer_queue(db: Session, include_all_open: bool = False) -> list[Claim]:
    """Return claims requiring human review (or all open non-final claims)."""
    query = db.query(Claim)
    if include_all_open:
        query = query.filter(Claim.stage.notin_(["SETTLED", "REJECTED"]))
    else:
        query = query.filter(
            (Claim.stage == "HUMAN_REVIEW") | (Claim.current_owner == "CLAIMS_REVIEWER")
        )
    return query.order_by(Claim.updated_at.desc()).all()


def apply_reviewer_decision(
    db: Session,
    claim: Claim,
    payload: ReviewerActionRequest,
) -> Claim:
    """Apply a human reviewer decision (APPROVE, PARTIAL_APPROVE, QUERY, REJECT) with full audit logging."""
    decision = payload.decision.upper().strip()
    if decision not in VALID_DECISIONS:
        raise ValueError(f"Invalid reviewer decision '{payload.decision}'. Expected one of {sorted(VALID_DECISIONS)}.")

    prev_stage = claim.stage
    prev_owner = claim.current_owner
    now = datetime.now(timezone.utc)

    claim.reviewer_decision = decision
    claim.reviewer_notes = payload.notes
    claim.reviewed_by = payload.reviewer_name
    claim.reviewed_at = now

    if decision in ("APPROVE", "PARTIAL_APPROVE"):
        approved_amt = (
            float(payload.approved_amount)
            if payload.approved_amount is not None
            else (claim.eligible_amount if claim.eligible_amount > 0 else claim.claimed_amount)
        )
        approved_amt = min(claim.claimed_amount or approved_amt, max(0.0, approved_amt))
        claim.approved_amount = round(approved_amt, 2)
        claim.deducted_amount = round(max(0.0, (claim.claimed_amount or approved_amt) - approved_amt), 2)
        claim.patient_payable_amount = claim.deducted_amount

        if claim.claim_type == "PRE_AUTH":
            claim.stage = "PRE_AUTH_APPROVED"
            claim.current_owner = "HOSPITAL_DESK"
            claim.pending_action = "Pre-authorization approved by reviewer; proceed with treatment and upload discharge packet later"
        else:
            claim.stage = "DISCHARGE_APPROVED"
            claim.current_owner = "TPA_SETTLEMENT"
            claim.pending_action = f"Cashless discharge approved for INR {approved_amt:,.0f}; proceed with settlement & patient discharge"
        claim.delay_reason = None
        claim.overall_decision = decision
        claim.patient_plain_summary = (
            f"Good news: Claim {claim.claim_number} has been {decision.replace('_', ' ').lower()} by {payload.reviewer_name}. "
            f"Approved amount: INR {approved_amt:,.0f}. Estimated patient payable: INR {claim.patient_payable_amount:,.0f}. "
            f"Reviewer note: {payload.notes}"
        )

    elif decision == "QUERY":
        target_owner = payload.query_target_owner if payload.query_target_owner in ("HOSPITAL_DESK", "PATIENT") else "HOSPITAL_DESK"
        requested = payload.requested_items or claim.missing_documents or ["Additional clinical justification / missing documents"]
        claim.missing_documents = requested
        claim.stage = "QUERY_RAISED"
        claim.current_owner = target_owner
        claim.pending_action = f"Submit requested items: {', '.join(requested)}"
        claim.delay_reason = f"Reviewer query: {payload.notes}"
        claim.overall_decision = "QUERY_RAISED"
        claim.patient_plain_summary = (
            f"Claim {claim.claim_number} requires additional information from {target_owner.replace('_', ' ').title()}. "
            f"Requested items: {', '.join(requested)}. Note: {payload.notes}"
        )

    elif decision == "REJECT":
        claim.approved_amount = 0.0
        claim.deducted_amount = claim.claimed_amount
        claim.patient_payable_amount = claim.claimed_amount
        claim.stage = "REJECTED"
        claim.current_owner = "COMPLETED"
        claim.pending_action = "Claim closed as rejected; patient/hospital may file an appeal with supporting records"
        claim.delay_reason = f"Rejected: {payload.notes}"
        claim.overall_decision = "REJECTED"
        clause_txt = f" (Cited clauses: {', '.join(payload.cited_clauses)})" if payload.cited_clauses else ""
        claim.patient_plain_summary = (
            f"Claim {claim.claim_number} was not approved{clause_txt}. Reason: {payload.notes}. "
            f"Please contact the hospital insurance desk for reimbursement or appeal options."
        )

    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="HUMAN_REVIEWER",
        actor_name=payload.reviewer_name,
        action=f"REVIEWER_{decision}",
        previous_stage=prev_stage,
        new_stage=claim.stage,
        previous_owner=prev_owner,
        new_owner=claim.current_owner,
        rationale=payload.notes,
        details={
            "approved_amount": claim.approved_amount,
            "requested_items": payload.requested_items,
            "cited_clauses": payload.cited_clauses,
        },
    ))
    db.commit()
    db.refresh(claim)

    from app.services.notification_service import notify_claim_stakeholders
    from app.services.precedent_service import index_claim_precedent

    try:
        index_claim_precedent(claim)
    except Exception:
        pass

    category = "QUERY" if decision == "QUERY" else "DECISION"
    notify_claim_stakeholders(
        db,
        claim,
        title=f"Reviewer {decision.replace('_', ' ').title()}: {claim.claim_number}",
        message=claim.pending_action,
        category=category,
        include_patient=True,
        include_hospital=True,
        include_reviewers=False,
        send_email=True,
    )
    return claim
