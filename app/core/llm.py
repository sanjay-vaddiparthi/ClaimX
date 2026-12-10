"""Google Gemini wrapper with structured JSON, text, and vision support."""

import base64
import binascii
import json
import logging
import re
from typing import Any

from google import genai
from google.genai import types

from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


def _strip_reasoning_and_fences(raw: str) -> str:
    """Remove <think>...</think> reasoning blocks and markdown code fences."""
    cleaned = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
    fence_match = re.search(r"```(?:json)?\s*(.*?)```", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    return cleaned


def _extract_first_json_object(raw: str) -> Any:
    """Best-effort JSON extraction from LLM text output."""
    cleaned = _strip_reasoning_and_fences(raw)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass

    # Try locating outermost { ... } or [ ... ]
    for start_ch, end_ch in [("{", "}"), ("[", "]")]:
        start = cleaned.find(start_ch)
        end = cleaned.rfind(end_ch)
        if start != -1 and end != -1 and end > start:
            candidate = cleaned[start : end + 1]
            try:
                return json.loads(candidate)
            except json.JSONDecodeError:
                continue
    raise ValueError("Unable to parse JSON from LLM response")


class LLMClient:
    """Centralized Google Gemini client used for text generation and OCR."""

    def __init__(self) -> None:
        self._configured = bool(settings.GEMINI_API_KEY and settings.GEMINI_LLM_MODEL)
        self._vision_configured = bool(settings.GEMINI_API_KEY and settings.GEMINI_OCR_MODEL)
        self._client: genai.Client | None = None
        if settings.GEMINI_API_KEY:
            self._client = genai.Client(
                api_key=settings.GEMINI_API_KEY,
                http_options=types.HttpOptions(timeout=settings.LLM_TIMEOUT_SECONDS * 1000),
            )

    @property
    def is_configured(self) -> bool:
        return self._configured and self._client is not None

    @property
    def is_vision_configured(self) -> bool:
        return self._vision_configured and self._client is not None

    @staticmethod
    def _friendly_error(exc: Exception) -> str:
        message = str(exc).lower()
        code = str(getattr(exc, "code", getattr(exc, "status", ""))).lower()

        if code == "429" or any(term in message for term in ("429", "rate limit", "resource_exhausted", "quota")):
            return "Gemini is rate limited or over quota. Please wait a moment and try again."
        if code in {"401", "403"} or any(term in message for term in ("api_key_invalid", "invalid api key", "unauthorized")):
            return "The Gemini API key is invalid or does not have access. Check the server configuration."
        if code == "404" or any(term in message for term in ("model not found", "not_found", "unknown model")):
            return "The configured Gemini model was not found. Check the model name in the server configuration."
        if code in {"500", "502", "503", "504"}:
            return "Gemini is temporarily unavailable. Please try again shortly."
        if "unable to parse json" in message:
            return "Gemini returned an invalid structured response. Please try again."
        return "Gemini could not complete the request. Please try again."

    @staticmethod
    def _response_text(response: Any) -> str:
        text = getattr(response, "text", None)
        if not isinstance(text, str) or not text.strip():
            raise ValueError("Gemini returned no generated text")
        return text.strip()

    def invoke_text(
        self,
        system_prompt: str,
        user_prompt: str,
        fallback: str = "",
    ) -> tuple[str, bool, str | None]:
        """Invoke Gemini and return (text, used_llm, user_friendly_error)."""
        if not self.is_configured:
            return fallback, False, "Gemini text generation is not configured."
        try:
            response = self._client.models.generate_content(
                model=settings.GEMINI_LLM_MODEL,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=settings.LLM_TEMPERATURE,
                ),
            )
            content = _strip_reasoning_and_fences(self._response_text(response))
            return content, True, None
        except Exception as exc:
            error = self._friendly_error(exc)
            logger.warning("Gemini text generation failed (model=%s): %s", settings.GEMINI_LLM_MODEL, error)
            return fallback, False, error

    def invoke_json(
        self,
        system_prompt: str,
        user_prompt: str,
        fallback: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], bool, str | None]:
        """Invoke Gemini expecting JSON output with deterministic fallback."""
        default = fallback if fallback is not None else {}
        if not self.is_configured:
            return default, False, "Gemini text generation is not configured."
        try:
            response = self._client.models.generate_content(
                model=settings.GEMINI_LLM_MODEL,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=f"{system_prompt}\n\nRespond with valid JSON only, no markdown commentary.",
                    temperature=settings.LLM_TEMPERATURE,
                    response_mime_type="application/json",
                ),
            )
            content = self._response_text(response)
            parsed = _extract_first_json_object(content)
            if isinstance(parsed, dict):
                return parsed, True, None
            return {"data": parsed}, True, None
        except Exception as exc:
            error = self._friendly_error(exc)
            logger.warning("Gemini JSON generation failed (model=%s): %s", settings.GEMINI_LLM_MODEL, error)
            return default, False, error

    def invoke_vision_json(
        self,
        system_prompt: str,
        user_prompt: str,
        image_base64: str,
        mime_type: str = "image/jpeg",
        fallback: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], bool, str | None]:
        """Invoke the configured Gemini OCR model with an image and extraction prompt."""
        default = fallback if fallback is not None else {}
        if not self.is_vision_configured:
            return default, False, "Gemini vision OCR is not configured."
        try:
            image_bytes = base64.b64decode(image_base64, validate=True)
            response = self._client.models.generate_content(
                model=settings.GEMINI_OCR_MODEL,
                contents=[
                    types.Part.from_text(text=user_prompt),
                    types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
                ],
                config=types.GenerateContentConfig(
                    system_instruction=f"{system_prompt}\n\nRespond with valid JSON only.",
                    temperature=settings.LLM_TEMPERATURE,
                    response_mime_type="application/json",
                ),
            )
            content = self._response_text(response)
            parsed = _extract_first_json_object(content)
            if isinstance(parsed, dict):
                return parsed, True, None
            return {"data": parsed}, True, None
        except binascii.Error:
            return default, False, "The uploaded image data could not be decoded."
        except Exception as exc:
            error = self._friendly_error(exc)
            logger.warning("Gemini vision generation failed (model=%s): %s", settings.GEMINI_OCR_MODEL, error)
            return default, False, error

    def transcribe_audio(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/webm",
        language_name: str = "English",
    ) -> tuple[str, bool, str | None]:
        """Transcribe spoken audio bytes using the configured Gemini multimodal model."""
        if not self.is_configured:
            return "", False, "Gemini voice transcription is not configured."
        if not audio_bytes:
            return "", False, "Uploaded audio recording is empty."
        try:
            response = self._client.models.generate_content(
                model=settings.GEMINI_LLM_MODEL,
                contents=[
                    types.Part.from_text(
                        text=(
                            f"Transcribe the user's spoken health-insurance claim question accurately. "
                            f"Expected language (or mixed Indian language/English): {language_name}. "
                            f"Return only the transcribed text with no commentary or quotes."
                        )
                    ),
                    types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
                ],
                config=types.GenerateContentConfig(temperature=0.0),
            )
            transcript = _strip_reasoning_and_fences(self._response_text(response))
            return transcript.strip(), True, None
        except Exception as exc:
            error = self._friendly_error(exc)
            logger.warning("Gemini audio transcription failed (model=%s): %s", settings.GEMINI_LLM_MODEL, error)
            return "", False, error


llm_client = LLMClient()
