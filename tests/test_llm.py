from types import SimpleNamespace

from app.core import llm
from app.api.routes import assistant
from app.schemas.reference import TranslateTextRequest


class FakeModels:
    def __init__(self, response_text: str = "Gemini response", error: Exception | None = None):
        self.response_text = response_text
        self.error = error
        self.calls: list[dict] = []

    def generate_content(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return SimpleNamespace(text=self.response_text)


class FakeClient:
    def __init__(self, models: FakeModels):
        self.models = models


def configure_client(monkeypatch, models: FakeModels) -> llm.LLMClient:
    monkeypatch.setattr(
        llm,
        "settings",
        SimpleNamespace(
            GEMINI_API_KEY="test-key",
            GEMINI_LLM_MODEL="gemini-text-test",
            GEMINI_OCR_MODEL="gemini-vision-test",
            LLM_TEMPERATURE=0.1,
            LLM_TIMEOUT_SECONDS=45,
        ),
    )
    monkeypatch.setattr(llm.genai, "Client", lambda **_: FakeClient(models))
    return llm.LLMClient()


def test_text_and_json_calls_use_configured_gemini_llm_model(monkeypatch):
    models = FakeModels('{"translated":"नमस्ते"}')
    client = configure_client(monkeypatch, models)

    text, used_llm, error = client.invoke_text("Translate.", "Hello.")
    parsed, used_json, json_error = client.invoke_json("Return JSON.", "Hello.")

    assert (text, used_llm, error) == ('{"translated":"नमस्ते"}', True, None)
    assert (parsed, used_json, json_error) == ({"translated": "नमस्ते"}, True, None)
    assert [call["model"] for call in models.calls] == ["gemini-text-test", "gemini-text-test"]
    assert models.calls[1]["config"].response_mime_type == "application/json"


def test_vision_calls_use_ocr_model_and_decode_image(monkeypatch):
    models = FakeModels('{"patient_name":"Asha"}')
    client = configure_client(monkeypatch, models)

    result, used_llm, error = client.invoke_vision_json(
        "Extract fields.",
        "Read this bill.",
        "aGVsbG8=",
        mime_type="image/png",
    )

    assert (result, used_llm, error) == ({"patient_name": "Asha"}, True, None)
    call = models.calls[0]
    assert call["model"] == "gemini-vision-test"
    assert call["contents"][1].inline_data.data == b"hello"
    assert call["contents"][1].inline_data.mime_type == "image/png"


def test_rate_limit_errors_are_sanitized(monkeypatch):
    class RateLimitError(Exception):
        code = 429

    models = FakeModels(error=RateLimitError("private provider response"))
    client = configure_client(monkeypatch, models)

    text, used_llm, error = client.invoke_text("System.", "Input.", fallback="safe fallback")

    assert text == "safe fallback"
    assert not used_llm
    assert error == "Gemini is rate limited or over quota. Please wait a moment and try again."
    assert "private provider response" not in error


def test_temporary_gemini_outage_has_a_friendly_error(monkeypatch):
    class ServiceUnavailableError(Exception):
        code = 503

    client = configure_client(monkeypatch, FakeModels(error=ServiceUnavailableError("private response")))

    _, used_llm, error = client.invoke_text("System.", "Input.")

    assert not used_llm
    assert error == "Gemini is temporarily unavailable. Please try again shortly."


def test_translation_route_uses_the_central_llm_client(monkeypatch):
    class TranslationClient:
        is_configured = True

        def invoke_text(self, **kwargs):
            assert "Target language: Malayalam" in kwargs["user_prompt"]
            return "നിങ്ങളുടെ ക്ലെയിം പരിശോധിക്കുന്നു.", True, None

    monkeypatch.setattr(assistant, "llm_client", TranslationClient())

    result = assistant.translate_text(
        TranslateTextRequest(text="Your claim is being reviewed.", language="ml-IN")
    )

    assert result.translated_text == "നിങ്ങളുടെ ക്ലെയിം പരിശോധിക്കുന്നു."
    assert result.language == "ml-IN"
