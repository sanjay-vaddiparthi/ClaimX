"""Real-time notification center (REST + SSE stream) and SLA escalation triggers."""

import asyncio
import json

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import bearer_scheme, decode_access_token, get_current_user, require_roles
from app.models.db_models import Notification, User
from app.schemas.collaboration import NotificationListResponse, NotificationResponse, SlaCheckResponse
from app.services.notification_service import check_and_create_sla_escalations, notification_broker

router = APIRouter(
    prefix="/api/v1/notifications",
    tags=["Real-Time Notifications"],
)


def _resolve_stream_user(
    token: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    raw_token = credentials.credentials if credentials and credentials.scheme.lower() == "bearer" else token
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token.",
        )
    payload = decode_access_token(raw_token)
    user_id = payload.get("sub")
    user = db.query(User).filter(User.id == user_id, User.is_active.is_(True)).first() if user_id else None
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive.",
        )
    return user


@router.get("", response_model=NotificationListResponse)
def list_notifications(
    limit: int = Query(default=30, ge=1, le=100),
    unread_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NotificationListResponse:
    base_q = db.query(Notification).filter(Notification.user_id == current_user.id)
    unread_count = base_q.filter(Notification.is_read.is_(False)).count()
    if unread_only:
        base_q = base_q.filter(Notification.is_read.is_(False))
    items = base_q.order_by(Notification.created_at.desc()).limit(limit).all()
    return NotificationListResponse(
        unread_count=unread_count,
        items=[NotificationResponse.model_validate(item) for item in items],
    )


@router.post("/{notification_id}/read", response_model=NotificationResponse)
def mark_notification_read(
    notification_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Notification:
    item = (
        db.query(Notification)
        .filter(Notification.id == notification_id, Notification.user_id == current_user.id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    item.is_read = True
    db.commit()
    db.refresh(item)
    return item


@router.post("/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, int]:
    updated = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .update({"is_read": True})
    )
    db.commit()
    return {"marked_read": int(updated)}


@router.post("/check-sla", response_model=SlaCheckResponse)
def run_sla_escalation_check(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("HOSPITAL_DESK", "CLAIMS_REVIEWER", "ADMIN")),
) -> SlaCheckResponse:
    overdue_count, created_count = check_and_create_sla_escalations(db)
    return SlaCheckResponse(
        overdue_claims_checked=overdue_count,
        notifications_created=created_count,
    )


@router.get("/stream")
async def stream_notifications(
    request: Request,
    current_user: User = Depends(_resolve_stream_user),
) -> StreamingResponse:
    """Server-Sent Events stream delivering real-time claim notifications to the signed-in user."""
    loop = asyncio.get_running_loop()
    queue = notification_broker.subscribe(current_user.id, loop)

    async def event_generator():
        try:
            yield f"event: connected\ndata: {json.dumps({'user_id': current_user.id})}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    payload = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield f"event: notification\ndata: {json.dumps(payload)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            notification_broker.unsubscribe(current_user.id, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
