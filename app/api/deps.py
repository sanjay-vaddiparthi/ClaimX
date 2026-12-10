"""API dependencies and lookup helpers."""

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.db_models import Claim, User


def get_claim_or_404(db: Session, claim_id_or_number: str) -> Claim:
    """Resolve a claim by UUID or human-readable claim_number."""
    claim = (
        db.query(Claim)
        .filter((Claim.id == claim_id_or_number) | (Claim.claim_number == claim_id_or_number))
        .first()
    )
    if not claim:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Claim '{claim_id_or_number}' not found.",
        )
    return claim


def get_claim_for_user(db: Session, claim_id_or_number: str, user: User) -> Claim:
    """Resolve a claim only when it belongs to the authenticated user's scope."""
    query = get_claim_query_for_user(db, user).filter(
        (Claim.id == claim_id_or_number) | (Claim.claim_number == claim_id_or_number)
    )
    claim = query.first()
    if not claim:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Claim '{claim_id_or_number}' not found.",
        )
    return claim


def get_claim_query_for_user(db: Session, user: User):
    """Return a claim query constrained to the authenticated user's organization or ownership."""
    query = db.query(Claim)
    if user.role in ("ADMIN", "CLAIMS_REVIEWER"):
        return query
    elif user.role == "PATIENT":
        return query.filter(Claim.patient_user_id == user.id)
    elif user.role == "HOSPITAL_DESK" and user.organization:
        return query.filter(Claim.hospital_organization == user.organization)
    return query.filter(False)
