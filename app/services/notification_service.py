"""Real-time notification persistence, SSE pub/sub broker, SLA escalation checks, and email alerts."""

import asyncio
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import threading
from typing import Any

from sqlalchemy.orm import Session

from app.models.db_models import Claim, Notification, User
from app.services.email_service import send_claim_notification_email

SLA_CLOSED_STAGES = ("SETTLED", "REJECTED", "DISCHARGE_APPROVED", "PRE_AUTH_APPROVED")


class NotificationBroker:
    """Thread-safe in-memory pub/sub fan-out to push new notifications to live SSE listeners."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subscribers: dict[str, list[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = defaultdict(list)

    def subscribe(self, user_id: str, loop: asyncio.AbstractEventLoop) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)
        with self._lock:
            self._subscribers[user_id].append((loop, queue))
        return queue

    def unsubscribe(self, user_id: str, queue: asyncio.Queue) -> None:
        with self._lock:
            entries = self._subscribers.get(user_id, [])
            self._subscribers[user_id] = [(lp, q) for lp, q in entries if q is not queue]
            if not self._subscribers[user_id]:
                self._subscribers.pop(user_id, None)

    def publish(self, user_id: str, payload: dict[str, Any]) -> None:
        with self._lock:
            targets = list(self._subscribers.get(user_id, []))
        for loop, queue in targets:
            if loop.is_closed():
                continue

            def _enqueue(q: asyncio.Queue = queue, data: dict[str, Any] = payload) -> None:
                try:
                    q.put_nowait(data)
                except asyncio.QueueFull:
                    pass

            loop.call_soon_threadsafe(_enqueue)


notification_broker = NotificationBroker()


def _serialize_notification(n: Notification) -> dict[str, Any]:
    return {
        "id": n.id,
        "user_id": n.user_id,
        "claim_id": n.claim_id,
        "claim_number": n.claim_number,
        "title": n.title,
        "message": n.message,
        "category": n.category,
        "is_read": n.is_read,
        "created_at": n.created_at.isoformat() if n.created_at else None,
    }


def resolve_claim_recipients(
    db: Session,
    claim: Claim,
    *,
    include_patient: bool = True,
    include_hospital: bool = True,
    include_reviewers: bool = True,
    exclude_user_id: str | None = None,
) -> list[User]:
    """Return active stakeholder users associated with a claim."""
    recipients: dict[str, User] = {}

    if include_patient and claim.patient_user_id:
        patient = db.query(User).filter(User.id == claim.patient_user_id, User.is_active.is_(True)).first()
        if patient:
            recipients[patient.id] = patient

    if include_hospital and claim.hospital_organization:
        desk_users = (
            db.query(User)
            .filter(
                User.role == "HOSPITAL_DESK",
                User.organization == claim.hospital_organization,
                User.is_active.is_(True),
            )
            .all()
        )
        for u in desk_users:
            recipients[u.id] = u

    if include_reviewers:
        staff_users = (
            db.query(User)
            .filter(
                User.role.in_(("CLAIMS_REVIEWER", "ADMIN")),
                User.is_active.is_(True),
            )
            .all()
        )
        for u in staff_users:
            recipients[u.id] = u

    if exclude_user_id:
        recipients.pop(exclude_user_id, None)

    return list(recipients.values())


def notify_claim_stakeholders(
    db: Session,
    claim: Claim,
    title: str,
    message: str,
    category: str = "STAGE_CHANGE",
    *,
    include_patient: bool = True,
    include_hospital: bool = True,
    include_reviewers: bool = True,
    exclude_user_id: str | None = None,
    send_email: bool = False,
) -> list[Notification]:
    """Persist notifications for relevant stakeholders and fan them out to live SSE streams."""
    recipients = resolve_claim_recipients(
        db,
        claim,
        include_patient=include_patient,
        include_hospital=include_hospital,
        include_reviewers=include_reviewers,
        exclude_user_id=exclude_user_id,
    )
    if not recipients:
        return []

    created: list[Notification] = []
    for user in recipients:
        notif = Notification(
            user_id=user.id,
            claim_id=claim.id,
            claim_number=claim.claim_number,
            title=title[:160],
            message=message,
            category=category,
            is_read=False,
        )
        db.add(notif)
        created.append(notif)

    db.commit()
    for notif in created:
        db.refresh(notif)
        notification_broker.publish(notif.user_id, _serialize_notification(notif))

    if send_email:
        email_targets = [
            user.email
            for user in recipients
            if user.email and not user.email.endswith((".test", ".invalid", ".example"))
        ]
        if email_targets:
            claim_num = claim.claim_number

            def _send_emails_bg() -> None:
                for recipient in email_targets:
                    send_claim_notification_email(recipient, claim_num, title, message)

            threading.Thread(target=_send_emails_bg, daemon=True).start()

    return created


def check_and_create_sla_escalations(db: Session) -> tuple[int, int]:
    """Scan open claims past SLA deadline and emit deduplicated escalation notifications."""
    now = datetime.now(timezone.utc)
    recent_cutoff = now - timedelta(hours=4)

    open_claims = db.query(Claim).filter(
        Claim.sla_deadline.is_not(None),
        Claim.stage.notin_(SLA_CLOSED_STAGES),
    ).all()

    overdue_claims = []
    for c in open_claims:
        deadline = c.sla_deadline if c.sla_deadline.tzinfo else c.sla_deadline.replace(tzinfo=timezone.utc)
        if deadline < now:
            overdue_claims.append(c)

    created_count = 0
    for claim in overdue_claims:
        already_sent = (
            db.query(Notification.id)
            .filter(
                Notification.claim_id == claim.id,
                Notification.category == "SLA_ESCALATION",
                Notification.created_at >= recent_cutoff,
            )
            .first()
        )
        if already_sent:
            continue
        notifs = notify_claim_stakeholders(
            db,
            claim,
            title=f"SLA Overdue: {claim.claim_number}",
            message=(
                f"Claim {claim.claim_number} ({claim.stage}) is past its SLA deadline "
                f"and currently awaits {claim.current_owner.replace('_', ' ').title()}."
            ),
            category="SLA_ESCALATION",
            include_patient=False,
            include_hospital=claim.current_owner == "HOSPITAL_DESK",
            include_reviewers=True,
            send_email=True,
        )
        created_count += len(notifs)

    return len(overdue_claims), created_count
