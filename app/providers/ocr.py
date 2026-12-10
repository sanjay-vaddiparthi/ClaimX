"""Image OCR provider with local RapidOCR and Gemini Vision fallback."""

import base64
from dataclasses import dataclass, field
import io
import logging
from typing import Any

from PIL import Image

from app.core.config import get_settings
from app.core.llm import llm_client

logger = logging.getLogger(__name__)

_OCR_SYSTEM_PROMPT = (
    "You are an accurate OCR transcription engine for medical insurance claim documents. "
    "Transcribe all legible printed and handwritten text faithfully."
)
_OCR_USER_PROMPT = (
    "Transcribe all text visible in this document image in reading order. "
    'Return ONLY JSON with keys "text" (string) and "confidence" (number from 0.0 to 1.0).'
)
_RAPIDOCR_LOW_CONFIDENCE_THRESHOLD = 0.60
_rapidocr_engine: Any = None
_rapidocr_checked = False


@dataclass
class OCRResult:
    """Structured OCR output with extracted text, confidence, and layout evidence."""

    text: str
    avg_confidence: float = 0.0
    method: str = "RAPIDOCR"
    bounding_boxes: list[dict[str, Any]] = field(default_factory=list)
    warning: str | None = None


def _get_rapidocr_engine() -> tuple[Any, str | None]:
    """Lazily initialize RapidOCR if an installed package is available."""
    global _rapidocr_engine, _rapidocr_checked
    if _rapidocr_checked:
        return _rapidocr_engine, None if _rapidocr_engine is not None else "RapidOCR is not installed."

    _rapidocr_checked = True
    for module_name in ("rapidocr", "rapidocr_onnxruntime"):
        try:
            module = __import__(module_name, fromlist=["RapidOCR"])
            _rapidocr_engine = module.RapidOCR()
            return _rapidocr_engine, None
        except ImportError:
            continue
        except Exception as exc:
            logger.warning("Failed to initialize %s: %s", module_name, exc)
            return None, f"RapidOCR initialization failed: {exc}"
    return None, "RapidOCR is not installed."


def _serialize_box(box: Any) -> Any:
    if hasattr(box, "tolist"):
        return box.tolist()
    return box


def _parse_rapidocr_output(raw_output: Any) -> OCRResult:
    """Normalize RapidOCR v3 RapidOCROutput or v1 tuple/list into an OCRResult."""
    if raw_output is None:
        return OCRResult("", 0.0, method="RAPIDOCR")

    # rapidocr >= 2.0/3.x returns RapidOCROutput with .txts, .scores, .boxes
    if hasattr(raw_output, "txts"):
        txts = getattr(raw_output, "txts", None) or ()
        scores = getattr(raw_output, "scores", None) or ()
        boxes_raw = getattr(raw_output, "boxes", None)
        if boxes_raw is None:
            boxes_raw = []

        lines: list[str] = []
        confidences: list[float] = []
        boxes: list[dict[str, Any]] = []
        for idx, raw_text in enumerate(txts):
            text = str(raw_text or "").strip()
            if not text:
                continue
            try:
                score = float(scores[idx]) if idx < len(scores) and scores[idx] is not None else 0.0
            except (TypeError, ValueError):
                score = 0.0
            bbox = _serialize_box(boxes_raw[idx]) if idx < len(boxes_raw) else []
            lines.append(text)
            confidences.append(score)
            boxes.append({"box": bbox, "text": text, "confidence": round(score, 4)})

        avg_conf = round(sum(confidences) / len(confidences), 4) if confidences else 0.0
        return OCRResult(
            text="\n".join(lines).strip(),
            avg_confidence=avg_conf,
            method="RAPIDOCR",
            bounding_boxes=boxes,
        )

    # rapidocr_onnxruntime 1.x returns ([(bbox, text, score), ...], elapse)
    items = raw_output[0] if isinstance(raw_output, tuple) and len(raw_output) >= 1 else raw_output
    if not items:
        return OCRResult("", 0.0, method="RAPIDOCR")

    lines = []
    confidences = []
    boxes = []
    for item in items:
        if not isinstance(item, (list, tuple)) or len(item) < 2:
            continue
        bbox = _serialize_box(item[0])
        text = str(item[1] or "").strip()
        try:
            score = float(item[2]) if len(item) > 2 and item[2] is not None else 0.0
        except (TypeError, ValueError):
            score = 0.0
        if text:
            lines.append(text)
            confidences.append(score)
            boxes.append({"box": bbox, "text": text, "confidence": round(score, 4)})

    avg_conf = round(sum(confidences) / len(confidences), 4) if confidences else 0.0
    return OCRResult(
        text="\n".join(lines).strip(),
        avg_confidence=avg_conf,
        method="RAPIDOCR",
        bounding_boxes=boxes,
    )


def _run_rapidocr(image_bytes: bytes) -> tuple[OCRResult | None, str | None]:
    """Run local RapidOCR on image bytes."""
    engine, init_err = _get_rapidocr_engine()
    if engine is None:
        return None, init_err

    try:
        import numpy as np

        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb_array = np.array(img.convert("RGB"))
        raw_output = engine(rgb_array)
        return _parse_rapidocr_output(raw_output), None
    except Exception as exc:
        logger.warning("RapidOCR execution failed: %s", exc)
        return None, f"RapidOCR failed: {exc}"


def _run_gemini_vision(image_bytes: bytes, mime_type: str) -> tuple[OCRResult | None, str | None]:
    """Run Gemini Vision OCR via the central LLM client."""
    if not llm_client.is_vision_configured:
        return None, "Gemini vision OCR is not configured."

    b64_image = base64.b64encode(image_bytes).decode("utf-8")
    payload, used_vision, err = llm_client.invoke_vision_json(
        system_prompt=_OCR_SYSTEM_PROMPT,
        user_prompt=_OCR_USER_PROMPT,
        image_base64=b64_image,
        mime_type=mime_type,
        fallback={},
    )
    if not used_vision or not isinstance(payload, dict):
        return None, err or "Gemini vision OCR returned no result."

    text = str(payload.get("text") or "").strip()
    try:
        confidence = float(payload.get("confidence", 0.85 if text else 0.0))
    except (TypeError, ValueError):
        confidence = 0.85 if text else 0.0
    confidence = max(0.0, min(1.0, round(confidence, 4)))

    return (
        OCRResult(
            text=text,
            avg_confidence=confidence,
            method="VISION_LLM",
            bounding_boxes=[],
            warning=None if text else "Gemini vision OCR returned empty text.",
        ),
        None,
    )


def extract_image_with_evidence(
    image_bytes: bytes,
    mime_type: str = "image/png",
    use_llm: bool = True,
) -> OCRResult:
    """Extract text from image bytes using RapidOCR and/or Gemini Vision."""
    if not image_bytes:
        return OCRResult("", 0.0, method="RAPIDOCR", warning="Empty image input.")

    provider = (get_settings().OCR_PROVIDER or "auto").strip().lower()
    if provider == "rapidocr":
        local_res, local_err = _run_rapidocr(image_bytes)
        if local_res is not None:
            return local_res
        return OCRResult("", 0.0, method="RAPIDOCR", warning=local_err)

    if provider in {"gemini", "vision", "vision_llm"} and use_llm:
        vision_res, vision_err = _run_gemini_vision(image_bytes, mime_type)
        if vision_res is not None and vision_res.text:
            return vision_res
        local_res, local_err = _run_rapidocr(image_bytes)
        if local_res is not None and local_res.text:
            local_res.warning = vision_err or local_res.warning
            return local_res
        return vision_res or local_res or OCRResult(
            "",
            0.0,
            method="VISION_LLM",
            warning=vision_err or local_err,
        )

    local_res, local_err = _run_rapidocr(image_bytes)
    if local_res is not None and local_res.text and (
        not use_llm or local_res.avg_confidence >= _RAPIDOCR_LOW_CONFIDENCE_THRESHOLD
    ):
        return local_res

    if use_llm:
        vision_res, vision_err = _run_gemini_vision(image_bytes, mime_type)
        if vision_res is not None and vision_res.text:
            return vision_res
        if local_res is not None and local_res.text:
            local_res.warning = vision_err or local_res.warning
            return local_res
        return OCRResult(
            "",
            0.0,
            method="RAPIDOCR",
            warning=vision_err or local_err,
        )

    if local_res is not None:
        return local_res
    return OCRResult("", 0.0, method="RAPIDOCR", warning=local_err)
