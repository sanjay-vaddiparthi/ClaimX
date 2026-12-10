"""Unauthenticated public read-only claim timeline routes via expiring share tokens."""

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.reference import TranslateTextRequest
from app.schemas.share import PublicClaimTimelineResponse
from app.services.share_service import build_public_claim_timeline
from app.services.tts_service import synthesize_speech_mp3

router = APIRouter(
    prefix="/api/v1/public/claims",
    tags=["Public Shared Claim Timeline"],
)


@router.get("/{token}", response_model=PublicClaimTimelineResponse)
def get_public_claim_timeline(
    token: str,
    language: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> PublicClaimTimelineResponse:
    """Return a read-only, PII-minimized claim status view for a valid unexpired share token."""
    result = build_public_claim_timeline(db, token=token, language=language)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This share link is invalid, expired, or has been revoked.",
        )
    return result


@router.post("/{token}/speak")
async def speak_public_claim_text(
    token: str,
    payload: TranslateTextRequest,
    db: Session = Depends(get_db),
) -> Response:
    """Synthesize read-aloud MP3 audio for an active shared claim link."""
    result = build_public_claim_timeline(db, token=token)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This share link is invalid, expired, or has been revoked.",
        )
    try:
        audio_bytes, provider = await synthesize_speech_mp3(payload.text, payload.language)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Speech synthesis unavailable: {exc}",
        ) from exc
    return Response(
        content=audio_bytes,
        media_type="audio/mpeg",
        headers={"X-TTS-Provider": provider, "Cache-Control": "no-store"},
    )
