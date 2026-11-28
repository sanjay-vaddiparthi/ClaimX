"""Email delivery for account verification."""

import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import get_settings


class EmailDeliveryError(Exception):
    """Raised when verification email cannot be delivered."""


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
    except smtplib.SMTPResponseException as exc:
        if exc.smtp_code >= 500:
            detail = "The SMTP server rejected the message. Check the sender address and provider policy."
        else:
            detail = "The SMTP server temporarily rejected the message. Please try again later."
        raise EmailDeliveryError(detail) from exc
    except (TimeoutError, ConnectionError) as exc:
        raise EmailDeliveryError(
            "Could not connect to the SMTP server. Check the host, port, and network access."
        ) from exc
    except (OSError, smtplib.SMTPException) as exc:
        raise EmailDeliveryError("Unable to send the verification email. Please try again later.") from exc
