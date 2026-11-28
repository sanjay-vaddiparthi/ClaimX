"""Xkiro ChatOpenAI wrapper with structured JSON, text, and vision support."""

import json
import logging
import re
from typing import Any

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI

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
    """Wrapper around ChatOpenAI configured for Xkiro."""

    def __init__(self) -> None:
        self._configured = bool(settings.XKIRO_API_KEY and settings.XKIRO_BASE_URL)
        self._client: ChatOpenAI | None = None
        if self._configured:
            self._client = ChatOpenAI(
                api_key=settings.XKIRO_API_KEY,
                base_url=settings.XKIRO_BASE_URL,
                model=settings.XKIRO_MODEL,
                temperature=settings.LLM_TEMPERATURE,
                timeout=settings.LLM_TIMEOUT_SECONDS,
                max_retries=2,
            )

    @property
    def is_configured(self) -> bool:
        return self._configured and self._client is not None

    def invoke_text(
        self,
        system_prompt: str,
        user_prompt: str,
        fallback: str = "",
    ) -> tuple[str, bool, str | None]:
        """Invoke ChatOpenAI and return (text, used_llm, error_message)."""
        if not self._client:
            return fallback, False, "LLM not configured"
        try:
            resp = self._client.invoke(
                [
                    SystemMessage(content=system_prompt),
                    HumanMessage(content=user_prompt),
                ]
            )
            content = resp.content if isinstance(resp.content, str) else str(resp.content)
            cleaned = _strip_reasoning_and_fences(content)
            return cleaned or fallback, True, None
        except Exception as exc:
            logger.warning("LLM invoke_text failed: %s", exc)
            return fallback, False, str(exc)

    def invoke_json(
        self,
        system_prompt: str,
        user_prompt: str,
        fallback: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], bool, str | None]:
        """Invoke ChatOpenAI expecting JSON output with deterministic fallback."""
        default = fallback if fallback is not None else {}
        if not self._client:
            return default, False, "LLM not configured"
        try:
            resp = self._client.invoke(
                [
                    SystemMessage(
                        content=f"{system_prompt}\n\nIMPORTANT: Respond with valid JSON only, no markdown commentary."
                    ),
                    HumanMessage(content=user_prompt),
                ]
            )
            content = resp.content if isinstance(resp.content, str) else str(resp.content)
            parsed = _extract_first_json_object(content)
            if isinstance(parsed, dict):
                return parsed, True, None
            return {"data": parsed}, True, None
        except Exception as exc:
            logger.warning("LLM invoke_json failed: %s", exc)
            return default, False, str(exc)

    def invoke_vision_json(
        self,
        system_prompt: str,
        user_prompt: str,
        image_base64: str,
        mime_type: str = "image/jpeg",
        fallback: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], bool, str | None]:
        """Invoke ChatOpenAI with a base64 image for scanned bills / handwritten prescriptions."""
        default = fallback if fallback is not None else {}
        if not self._client:
            return default, False, "LLM not configured"
        try:
            resp = self._client.invoke(
                [
                    SystemMessage(
                        content=f"{system_prompt}\n\nIMPORTANT: Respond with valid JSON only."
                    ),
                    HumanMessage(
                        content=[
                            {"type": "text", "text": user_prompt},
                            {
                                "type": "image_url",
                                "image_url": {"url": f"data:{mime_type};base64,{image_base64}"},
                            },
                        ]
                    ),
                ]
            )
            content = resp.content if isinstance(resp.content, str) else str(resp.content)
            parsed = _extract_first_json_object(content)
            if isinstance(parsed, dict):
                return parsed, True, None
            return {"data": parsed}, True, None
        except Exception as exc:
            logger.warning("LLM invoke_vision_json failed (model may be text-only): %s", exc)
            return default, False, str(exc)


llm_client = LLMClient()
