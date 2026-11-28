"""Authentication routes for registration, login, session verification, and logout (JWT + bcrypt)."""

import hashlib
import hmac
import logging
import math
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
)
from app.models.db_models import EmailVerification, User
from app.schemas.auth import (
    EmailVerificationRequest,
    EmailVerificationResendRequest,
    EmailVerificationResponse,
    TokenResponse,
    UserProvisionRequest,
    UserLoginRequest,
    UserRegisterRequest,
    UserResponse,
)
from app.services.email_service import EmailDeliveryError, send_verification_email

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])
logger = logging.getLogger(__name__)

VERIFICATION_CODE_TTL = timedelta(minutes=10)
VERIFICATION_RESEND_DELAY = timedelta(seconds=60)
VERIFICATION_MAX_ATTEMPTS = 5


def _utc_datetime(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def _verification_code_hash(email: str, code: str) -> str:
    secret = get_settings().JWT_SECRET_KEY.encode("utf-8")
    return hmac.new(secret, f"{email}:{code}".encode("utf-8"), hashlib.sha256).hexdigest()


def _verification_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


@router.post("/register", response_model=EmailVerificationResponse, status_code=status.HTTP_202_ACCEPTED)
def register_user(
    payload: UserRegisterRequest,
    db: Session = Depends(get_db),
) -> EmailVerificationResponse:
    """Begin patient registration and send a short-lived email verification code."""
    if payload.role != "PATIENT":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Public registration is limited to patient accounts. Ask an administrator to provision staff access.",
        )
    existing = db.query(User).filter(User.email == payload.email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    pending = db.query(EmailVerification).filter(EmailVerification.email == payload.email).first()
    if pending:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Signup is already in progress. Request a new verification code.",
        )

    now = datetime.now(timezone.utc)
    code = _verification_code()
    pending = EmailVerification(
        email=payload.email,
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        code_hash=_verification_code_hash(payload.email, code),
        attempts=0,
        expires_at=now + VERIFICATION_CODE_TTL,
        last_sent_at=now,
    )
    db.add(pending)
    db.commit()
    try:
        send_verification_email(payload.email, code)
    except EmailDeliveryError as exc:
        db.delete(pending)
        db.commit()
        logger.warning("Email verification delivery failed.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return EmailVerificationResponse(
        message="Verification code sent. Check your email to continue.",
        expires_in_seconds=int(VERIFICATION_CODE_TTL.total_seconds()),
        resend_after_seconds=int(VERIFICATION_RESEND_DELAY.total_seconds()),
    )


@router.post(
    "/resend-verification",
    response_model=EmailVerificationResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def resend_verification_code(
    payload: EmailVerificationResendRequest,
    db: Session = Depends(get_db),
) -> EmailVerificationResponse:
    """Resend a pending signup code without revealing whether an email is registered."""
    pending = db.query(EmailVerification).filter(EmailVerification.email == payload.email).first()
    if not pending:
        return EmailVerificationResponse(
            message="If a signup is pending for this address, a new code will be sent.",
            expires_in_seconds=int(VERIFICATION_CODE_TTL.total_seconds()),
            resend_after_seconds=int(VERIFICATION_RESEND_DELAY.total_seconds()),
        )

    now = datetime.now(timezone.utc)
    elapsed = (now - _utc_datetime(pending.last_sent_at)).total_seconds()
    if elapsed < VERIFICATION_RESEND_DELAY.total_seconds():
        retry_after = max(1, math.ceil(VERIFICATION_RESEND_DELAY.total_seconds() - elapsed))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Please wait {retry_after} seconds before requesting another code.",
            headers={"Retry-After": str(retry_after)},
        )

    code = _verification_code()
    previous_values = (pending.code_hash, pending.expires_at, pending.attempts, pending.last_sent_at)
    pending.code_hash = _verification_code_hash(payload.email, code)
    pending.expires_at = now + VERIFICATION_CODE_TTL
    pending.attempts = 0
    pending.last_sent_at = now
    db.commit()
    try:
        send_verification_email(payload.email, code)
    except EmailDeliveryError as exc:
        (
            pending.code_hash,
            pending.expires_at,
            pending.attempts,
            pending.last_sent_at,
        ) = previous_values
        db.commit()
        logger.warning("Resent verification email delivery failed.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return EmailVerificationResponse(
        message="A new verification code has been sent.",
        expires_in_seconds=int(VERIFICATION_CODE_TTL.total_seconds()),
        resend_after_seconds=int(VERIFICATION_RESEND_DELAY.total_seconds()),
    )


@router.post("/verify-email", response_model=TokenResponse)
def verify_email(
    payload: EmailVerificationRequest,
    db: Session = Depends(get_db),
) -> TokenResponse:
    """Verify a pending signup and create its patient account."""
    pending = db.query(EmailVerification).filter(EmailVerification.email == payload.email).first()
    if not pending:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The verification code is invalid or expired. Request a new code.",
        )
    if pending.attempts >= VERIFICATION_MAX_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many incorrect attempts. Request a new verification code.",
        )
    if datetime.now(timezone.utc) >= _utc_datetime(pending.expires_at):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The verification code is invalid or expired. Request a new code.",
        )

    expected_hash = _verification_code_hash(payload.email, payload.verification_code)
    if not hmac.compare_digest(pending.code_hash, expected_hash):
        pending.attempts += 1
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The verification code is invalid or expired. Request a new code.",
        )

    if db.query(User).filter(User.email == payload.email).first():
        db.delete(pending)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    user = User(
        full_name=pending.full_name,
        email=pending.email,
        hashed_password=pending.hashed_password,
        role="PATIENT",
        organization=None,
        is_active=True,
    )
    db.add(user)
    db.delete(pending)
    db.commit()
    db.refresh(user)

    token, expires_in = create_access_token(
        data={"sub": user.id, "email": user.email, "role": user.role}
    )
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


@router.get("/users", response_model=list[UserResponse])
def list_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> list[User]:
    return db.query(User).order_by(User.created_at.desc()).all()


@router.post("/users", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def provision_user(
    payload: UserProvisionRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> User:
    existing = db.query(User).filter(User.email == payload.email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )
    if payload.role == "HOSPITAL_DESK" and not payload.organization:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Hospital desk accounts must be assigned an organization.",
        )
    user = User(
        full_name=payload.full_name.strip(),
        email=payload.email,
        hashed_password=hash_password(payload.password),
        role=payload.role,
        organization=payload.organization.strip() if payload.organization else None,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.post("/login", response_model=TokenResponse)
def login_user(payload: UserLoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    """Authenticate user credentials against bcrypt hash and return a signed JWT access token."""
    user = db.query(User).filter(User.email == payload.email).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This user account has been deactivated.",
        )

    token, expires_in = create_access_token(
        data={"sub": user.id, "email": user.email, "role": user.role}
    )
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)) -> UserResponse:
    """Return the authenticated user's profile based on the Bearer JWT."""
    return UserResponse.model_validate(current_user)


@router.post("/logout")
def logout_user(current_user: User = Depends(get_current_user)) -> dict:
    """Acknowledge logout for stateless JWT clients."""
    return {"logged_out": True, "email": current_user.email}
