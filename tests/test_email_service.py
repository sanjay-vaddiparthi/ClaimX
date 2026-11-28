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
