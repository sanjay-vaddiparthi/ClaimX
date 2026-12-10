"""Email delivery for account verification and password recovery."""

import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import get_settings


class EmailDeliveryError(Exception):
    """Raised when an account email cannot be delivered."""


def send_verification_email(recipient: str, code: str) -> None:
    settings = get_settings()
    if not settings.SMTP_HOST or not settings.SMTP_FROM_EMAIL:
        raise EmailDeliveryError("Email verification is not configured. Contact the administrator.")
    if bool(settings.SMTP_USERNAME) != bool(settings.SMTP_PASSWORD):
        raise EmailDeliveryError("Email delivery credentials are incomplete. Contact the administrator.")

    message = EmailMessage()
    message["Subject"] = "Your ClaimX verification code"
    message["From"] = settings.SMTP_FROM_EMAIL
    message["To"] = recipient
    message.set_content(
        f"Your ClaimX verification code is {code}.\n\n"
        "It expires in 10 minutes. If you did not request this, you can ignore this email."
    )

    _send_message(settings, message)


def send_password_reset_email(recipient: str, code: str) -> None:
    settings = get_settings()
    if not settings.SMTP_HOST or not settings.SMTP_FROM_EMAIL:
        raise EmailDeliveryError("Email verification is not configured. Contact the administrator.")
    if bool(settings.SMTP_USERNAME) != bool(settings.SMTP_PASSWORD):
        raise EmailDeliveryError("Email delivery credentials are incomplete. Contact the administrator.")

    message = EmailMessage()
    message["Subject"] = "Reset your ClaimX password"
    message["From"] = settings.SMTP_FROM_EMAIL
    message["To"] = recipient
    message.set_content(
        f"Your ClaimX password reset code is {code}.\n\n"
        "It expires in 10 minutes. If you did not request a password reset, you can ignore this email."
    )
    _send_message(settings, message)


def send_staff_credentials_email(
    recipient: str,
    full_name: str,
    role: str,
    temporary_password: str,
) -> None:
    settings = get_settings()
    if not settings.SMTP_HOST or not settings.SMTP_FROM_EMAIL:
        raise EmailDeliveryError("Email delivery is not configured. Contact the administrator.")
    if bool(settings.SMTP_USERNAME) != bool(settings.SMTP_PASSWORD):
        raise EmailDeliveryError("Email delivery credentials are incomplete. Contact the administrator.")

    sign_in_url = f"{settings.FRONTEND_BASE_URL.rstrip('/')}/login"
    message = EmailMessage()
    message["Subject"] = "Your ClaimX team account"
    message["From"] = settings.SMTP_FROM_EMAIL
    message["To"] = recipient
    message.set_content(
        f"Hello {full_name},\n\n"
        "An administrator created a ClaimX account for you.\n\n"
        f"Role: {role.replace('_', ' ').title()}\n"
        f"Email: {recipient}\n"
        f"Temporary password: {temporary_password}\n"
        f"Sign in: {sign_in_url}\n\n"
        "Please sign in and use Forgot password to set a new password as soon as possible. "
        "Do not share this email or your password.\n"
    )
    _send_message(settings, message)


def send_claim_notification_email(
    recipient: str,
    claim_number: str,
    title: str,
    body: str,
) -> bool:
    """Best-effort claim update email when SMTP is configured; returns whether sent."""
    settings = get_settings()
    if not settings.SMTP_HOST or not settings.SMTP_FROM_EMAIL:
        return False
    if bool(settings.SMTP_USERNAME) != bool(settings.SMTP_PASSWORD):
        return False

    claim_url = f"{settings.FRONTEND_BASE_URL.rstrip('/')}/claims/{claim_number}"
    message = EmailMessage()
    message["Subject"] = f"[ClaimX] {claim_number}: {title}"
    message["From"] = settings.SMTP_FROM_EMAIL
    message["To"] = recipient
    message.set_content(f"{title}\n\n{body}\n\nView claim: {claim_url}\n")
    try:
        _send_message(settings, message)
        return True
    except EmailDeliveryError:
        return False


def _send_message(settings, message: EmailMessage) -> None:
    try:
        if settings.SMTP_USE_SSL:
            with smtplib.SMTP_SSL(
                settings.SMTP_HOST,
                settings.SMTP_PORT,
                timeout=10,
                context=ssl.create_default_context(),
            ) as smtp:
                if settings.SMTP_USERNAME:
                    smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as smtp:
                if settings.SMTP_USE_TLS:
                    smtp.starttls(context=ssl.create_default_context())
                if settings.SMTP_USERNAME:
                    smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                smtp.send_message(message)
    except smtplib.SMTPAuthenticationError as exc:
        raise EmailDeliveryError(
            "SMTP authentication failed. Verify SMTP_USERNAME and SMTP_PASSWORD; Gmail accounts usually require an App Password."
        ) from exc
    except ssl.SSLError as exc:
        raise EmailDeliveryError(
            "SMTP secure connection failed. Check the TLS/SSL setting for the configured port."
        ) from exc
    except smtplib.SMTPRecipientsRefused as exc:
        raise EmailDeliveryError(
            "The SMTP server rejected the recipient. Check the sender account's delivery permissions."
        ) from exc
    except smtplib.SMTPServerDisconnected as exc:
        raise EmailDeliveryError(
            "The SMTP server closed the connection unexpectedly. Check the host, port, and TLS/SSL settings."
        ) from exc
    except smtplib.SMTPNotSupportedError as exc:
        raise EmailDeliveryError(
            "The SMTP server does not support the configured authentication or encryption mode. Check TLS/SSL settings."
        ) from exc
    except smtplib.SMTPResponseException as exc:
        if exc.smtp_code >= 500:
            detail = (
                f"The SMTP server rejected the message (code {exc.smtp_code}). "
                "Check the sender address and provider policy."
            )
        else:
            detail = f"The SMTP server temporarily rejected the message (code {exc.smtp_code}). Please try again later."
        raise EmailDeliveryError(detail) from exc
    except (TimeoutError, ConnectionError) as exc:
        raise EmailDeliveryError(
            "Could not connect to the SMTP server. Check the host, port, and network access."
        ) from exc
    except OSError as exc:
        raise EmailDeliveryError(
            f"An SMTP network error ({type(exc).__name__}) interrupted delivery. "
            "Check the SMTP host, port, and firewall settings."
        ) from exc
    except smtplib.SMTPException as exc:
        raise EmailDeliveryError(
            f"An SMTP protocol error ({type(exc).__name__}) interrupted delivery. "
            "Check the provider's authentication and encryption requirements."
        ) from exc
