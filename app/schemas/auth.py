"""Pydantic schemas for JWT authentication and user registration."""

from datetime import datetime
import re
from pydantic import BaseModel, ConfigDict, Field, field_validator

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
VALID_ROLES = {"CLAIMS_REVIEWER", "HOSPITAL_DESK", "PATIENT", "ADMIN"}


class UserRegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=128)
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=8, max_length=72)
    role: str = Field(default="PATIENT", description="Public registration is limited to PATIENT accounts.")
    organization: str | None = Field(default=None, max_length=200)

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Please enter your full name.")
        return cleaned

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Please provide a valid email address.")
        return cleaned

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must not exceed 72 UTF-8 bytes.")
        if not re.search(r"[A-Z]", value) or not re.search(r"[0-9]", value):
            raise ValueError("Password must include an uppercase letter and a number.")
        return value

    @field_validator("role")
    @classmethod
    def validate_role(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if cleaned not in VALID_ROLES:
            raise ValueError(f"Role must be one of: {', '.join(sorted(VALID_ROLES))}")
        return cleaned


class EmailVerificationRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    verification_code: str = Field(..., pattern=r"^\d{6}$")

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Please provide a valid email address.")
        return cleaned


class EmailVerificationResendRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Please provide a valid email address.")
        return cleaned


class EmailVerificationResponse(BaseModel):
    message: str
    expires_in_seconds: int
    resend_after_seconds: int


class PasswordResetRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Please provide a valid email address.")
        return cleaned


class PasswordResetConfirmRequest(PasswordResetRequest):
    verification_code: str = Field(..., pattern=r"^\d{6}$")
    new_password: str = Field(..., min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must not exceed 72 UTF-8 bytes.")
        if not re.search(r"[A-Z]", value) or not re.search(r"[0-9]", value):
            raise ValueError("Password must include an uppercase letter and a number.")
        return value


class UserLoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=1, max_length=72)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    full_name: str
    email: str
    role: str
    organization: str | None
    mobile_number: str | None
    alternate_mobile_number: str | None
    is_active: bool
    created_at: datetime


class UserProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=128)
    organization: str | None = Field(default=None, max_length=200)
    mobile_number: str | None = Field(default=None, max_length=32)
    alternate_mobile_number: str | None = Field(default=None, max_length=32)

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Please enter your full name.")
        return cleaned

    @field_validator("organization")
    @classmethod
    def normalize_organization(cls, value: str | None) -> str | None:
        cleaned = value.strip() if value is not None else None
        return cleaned or None

    @field_validator("mobile_number", "alternate_mobile_number")
    @classmethod
    def validate_mobile_number(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        cleaned = value.strip()
        digit_count = len(re.sub(r"\D", "", cleaned))
        if not re.fullmatch(r"\+?[0-9()\s-]+", cleaned) or not 7 <= digit_count <= 15:
            raise ValueError("Enter a valid phone number with 7 to 15 digits.")
        return cleaned


class UserProvisionRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=128)
    email: str = Field(..., min_length=5, max_length=255)
    role: str = Field(..., description="CLAIMS_REVIEWER | HOSPITAL_DESK | ADMIN")
    organization: str | None = Field(default=None, max_length=200)

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Please enter the user's full name.")
        return cleaned

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Please provide a valid email address.")
        return cleaned

    @field_validator("role")
    @classmethod
    def validate_provisioned_role(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if cleaned not in VALID_ROLES - {"PATIENT"}:
            raise ValueError("Administrators may provision reviewer, hospital desk, or administrator accounts.")
        return cleaned


class UserProvisionResponse(BaseModel):
    user: UserResponse
    temporary_password: str = Field(..., description="Shown only once after account creation.")
    email_sent: bool
    email_error: str | None = None


class UserStatusUpdateRequest(BaseModel):
    is_active: bool


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse
