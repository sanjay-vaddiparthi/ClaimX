import smtplib

import pytest

from app.core.config import get_settings
from app.services import email_service


def test_smtp_authentication_failure_is_actionable_without_exposing_credentials(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.test")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USERNAME", "user@example.test")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "private-password")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "no-reply@example.test")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(settings, "SMTP_USE_SSL", False)

    def reject_authentication(*args, **kwargs):
        raise smtplib.SMTPAuthenticationError(535, b"authentication failed")

    monkeypatch.setattr(email_service.smtplib, "SMTP", reject_authentication)

    with pytest.raises(email_service.EmailDeliveryError) as error:
        email_service.send_verification_email("patient@example.test", "123456")

    assert "authentication failed" in str(error.value).lower()
    assert "private-password" not in str(error.value)


def test_password_reset_email_reports_smtp_disconnect_actionably(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.test")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USERNAME", "")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "no-reply@example.test")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(settings, "SMTP_USE_SSL", False)

    def disconnect(*args, **kwargs):
        raise smtplib.SMTPServerDisconnected("connection dropped")

    monkeypatch.setattr(email_service.smtplib, "SMTP", disconnect)

    with pytest.raises(email_service.EmailDeliveryError) as error:
        email_service.send_password_reset_email("patient@example.test", "123456")

    assert "closed the connection unexpectedly" in str(error.value).lower()


def test_staff_credentials_email_contains_login_details_without_logging_password(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.test")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USERNAME", "")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "no-reply@example.test")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(settings, "SMTP_USE_SSL", False)
    monkeypatch.setattr(settings, "FRONTEND_BASE_URL", "https://claims.example.test")

    delivered = {}

    def capture_message(_settings, message):
        delivered["message"] = message

    monkeypatch.setattr(email_service, "_send_message", capture_message)
    email_service.send_staff_credentials_email(
        "reviewer@example.test",
        "Test Reviewer",
        "CLAIMS_REVIEWER",
        "TempPass123!Abc",
    )

    message = delivered["message"]
    body = message.get_content()
    assert message["To"] == "reviewer@example.test"
    assert "Test Reviewer" in body
    assert "Claims Reviewer" in body
    assert "TempPass123!Abc" in body
    assert "https://claims.example.test/login" in body
