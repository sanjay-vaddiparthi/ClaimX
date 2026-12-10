"""Claims reviewer-in-the-loop queue, adjudication, and audit trail endpoints."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_claim_for_user
from app.core.database import get_db
from app.core.security import require_roles
from app.schemas.claim import AuditLogResponse, ClaimDetailResponse
from app.schemas.review import ReviewerActionRequest, ReviewerQueueItem
from app.services.precedent_service import find_similar_past_claims
from app.services.reviewer_service import apply_reviewer_decision, get_reviewer_queue
from app.models.db_models import User

router = APIRouter(
    prefix="/api/v1/reviewer",
    tags=["Claims Reviewer Workflow"],
    dependencies=[Depends(require_roles("CLAIMS_REVIEWER", "ADMIN"))],
)


@router.get("/queue", response_model=list[ReviewerQueueItem])
def list_reviewer_queue(
    include_all_open: bool = Query(default=False, description="Include all non-closed claims, not only HUMAN_REVIEW"),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("CLAIMS_REVIEWER", "ADMIN")),
) -> list[ReviewerQueueItem]:
    claims = get_reviewer_queue(db, include_all_open=include_all_open)
    return [
        ReviewerQueueItem(
            claim_id=c.id,
            claim_number=c.claim_number,
            claim_type=c.claim_type,
            stage=c.stage,
            priority=c.priority,
            patient_name=c.patient_name,
            hospital_name=c.hospital_name,
            primary_diagnosis=c.primary_diagnosis,
            claimed_amount=c.claimed_amount,
            eligible_amount=c.eligible_amount,
            overall_decision=c.overall_decision,
            confidence_score=c.confidence_score,
            completeness_score=c.completeness_score,
            ambiguity_reasons=c.ambiguity_reasons or [],
            pending_action=c.pending_action,
            sla_deadline=c.sla_deadline,
            updated_at=c.updated_at,
        )
        for c in claims
    ]


@router.get("/claims/{claim_id_or_number}", response_model=ClaimDetailResponse)
def get_claim_for_reviewer(
    claim_id_or_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("CLAIMS_REVIEWER", "ADMIN")),
) -> object:
    return get_claim_for_user(db, claim_id_or_number, current_user)


@router.post("/claims/{claim_id_or_number}/decide", response_model=ClaimDetailResponse)
def decide_claim(
    claim_id_or_number: str,
    payload: ReviewerActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("CLAIMS_REVIEWER", "ADMIN")),
) -> object:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    payload.reviewer_name = current_user.full_name
    try:
        return apply_reviewer_decision(db, claim, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/claims/{claim_id_or_number}/audit-trail", response_model=list[AuditLogResponse])
def get_claim_audit_trail(
    claim_id_or_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("CLAIMS_REVIEWER", "ADMIN")),
) -> object:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    return sorted(claim.audit_logs, key=lambda item: item.created_at, reverse=True)


@router.get("/claims/{claim_id_or_number}/precedents")
def get_claim_precedents(
    claim_id_or_number: str,
    top_k: int = Query(default=5, ge=1, le=10),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("CLAIMS_REVIEWER", "ADMIN")),
) -> dict:
    """Retrieve similar historical/decided claims and their reviewer outcomes."""
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    return find_similar_past_claims(db, claim, top_k=top_k)
