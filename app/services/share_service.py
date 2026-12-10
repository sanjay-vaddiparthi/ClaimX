"""Scoped, expiring share-token service for read-only public claim status views."""

from datetime import datetime, timedelta, timezone
import secrets

from sqlalchemy.orm import Session

from app.core.llm import llm_client
from app.models.db_models import Claim, ClaimShareToken, User
from app.schemas.share import PublicClaimTimelineResponse, PublicTimelineEntry
from app.services.copilot_pipeline import LANGUAGE_NAMES


def create_share_token(
    db: Session,
    claim: Claim,
    user: User,
    expires_in_hours: int = 72,
) -> ClaimShareToken:
    """Create a cryptographically random expiring share token for a claim."""
    now = datetime.now(timezone.utc)
    token_str = secrets.token_urlsafe(32)
    share = ClaimShareToken(
        claim_id=claim.id,
        token=token_str,
        expires_at=now + timedelta(hours=expires_in_hours),
        created_by=user.full_name,
        created_by_user_id=user.id,
        revoked=False,
    )
    db.add(share)
    db.commit()
    db.refresh(share)
    return share


def _ensure_aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def build_public_claim_timeline(
    db: Session,
    token: str,
    language: str | None = None,
) -> PublicClaimTimelineResponse | None:
    """Resolve an active, unexpired share token into a PII-minimized read-only timeline."""
    share = db.query(ClaimShareToken).filter(ClaimShareToken.token == token.strip()).first()
    if not share or share.revoked:
        return None
    if datetime.now(timezone.utc) >= _ensure_aware(share.expires_at):
        return None

    claim = share.claim
    if not claim:
        return None

    target_lang = (language or claim.preferred_language or "en").lower()
    localized_map = dict(claim.patient_summary_localized or {})
    base_summary = claim.patient_plain_summary or (
        f"Claim {claim.claim_number} is currently at stage {claim.stage}. "
        f"Next step: {claim.pending_action}."
    )

    if target_lang in localized_map:
        plain_text = localized_map[target_lang]
    elif target_lang != "en" and llm_client.is_configured:
        lang_name = LANGUAGE_NAMES.get(target_lang, target_lang)
        translated, used_llm, _ = llm_client.invoke_text(
            system_prompt="You are a compassionate healthcare insurance assistant translating claim status updates.",
            user_prompt=f"Translate and keep all INR numbers exact into {lang_name}:\n\n{base_summary}",
            fallback=base_summary,
        )
        plain_text = translated if used_llm else base_summary
        if used_llm:
            localized_map[target_lang] = plain_text
            claim.patient_summary_localized = localized_map
            db.commit()
    else:
        plain_text = base_summary

    estimated_covered = claim.approved_amount if claim.approved_amount > 0 else claim.eligible_amount
    timeline = [
        PublicTimelineEntry(
            id=log.id,
            action=log.action,
            actor_type=log.actor_type,
            new_stage=log.new_stage,
            rationale=log.rationale,
            created_at=log.created_at,
        )
        for log in sorted((claim.audit_logs or []), key=lambda item: item.created_at, reverse=True)
    ]

    return PublicClaimTimelineResponse(
        claim_number=claim.claim_number,
        claim_type=claim.claim_type,
        patient_name=claim.patient_name,
        hospital_name=claim.hospital_name,
        stage=claim.stage,
        pending_action=claim.pending_action,
        delay_reason=claim.delay_reason,
        language=target_lang,
        plain_language_update=plain_text,
        claimed_amount=float(claim.claimed_amount or 0.0),
        estimated_covered_amount=float(estimated_covered or 0.0),
        estimated_patient_owed=float(claim.patient_payable_amount or 0.0),
        missing_items=list(claim.missing_documents or []),
        sla_deadline=claim.sla_deadline,
        expires_at=share.expires_at,
        timeline=timeline,
    )
