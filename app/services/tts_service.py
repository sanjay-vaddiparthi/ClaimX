"""Server-side text-to-speech synthesis for Indian and English languages."""

import asyncio
from collections import OrderedDict
import logging
import re

import httpx

try:
    import edge_tts
except ImportError:  # pragma: no cover - graceful fallback when edge-tts is absent
    edge_tts = None

logger = logging.getLogger(__name__)

EDGE_VOICES: dict[str, str] = {
    "en": "en-IN-NeerjaNeural",
    "hi": "hi-IN-SwaraNeural",
    "ta": "ta-IN-PallaviNeural",
    "te": "te-IN-ShrutiNeural",
    "kn": "kn-IN-SapnaNeural",
    "mr": "mr-IN-AarohiNeural",
    "bn": "bn-IN-TanishaaNeural",
    "ml": "ml-IN-SobhanaNeural",
    "gu": "gu-IN-DhwaniNeural",
    "pa": "pa-IN-OjasNeural",
    "ur": "ur-IN-GulNeural",
    "ne": "ne-NP-HemkalaNeural",
}

GTTS_LANG_MAP: dict[str, str] = {
    "en": "en",
    "hi": "hi",
    "ta": "ta",
    "te": "te",
    "kn": "kn",
    "mr": "mr",
    "bn": "bn",
    "ml": "ml",
    "gu": "gu",
    "pa": "pa",
    "ur": "ur",
    "ne": "ne",
}

_TTS_CACHE: OrderedDict[tuple[str, str], tuple[bytes, str]] = OrderedDict()
_TTS_CACHE_MAX = 64


async def _synthesize_edge_tts(text: str, voice: str, timeout_s: float = 12.0) -> bytes:
    if edge_tts is None:
        raise ImportError("edge-tts package is not installed")

    async def _run() -> bytes:
        communicate = edge_tts.Communicate(text, voice)
        chunks: list[bytes] = []
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                chunks.append(chunk["data"])
        return b"".join(chunks)

    return await asyncio.wait_for(_run(), timeout=timeout_s)


def _split_tts_chunks(text: str, max_len: int = 180) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?।])\s+|\n+", text) if p.strip()]
    chunks: list[str] = []
    for part in parts:
        if len(part) <= max_len:
            chunks.append(part)
        else:
            words = part.split()
            cur = ""
            for w in words:
                if len(cur) + len(w) + 1 <= max_len:
                    cur = f"{cur} {w}".strip()
                else:
                    if cur:
                        chunks.append(cur)
                    cur = w[:max_len]
            if cur:
                chunks.append(cur)
    return chunks or [text[:max_len]]


async def _synthesize_google_tts_http(text: str, lang_code: str, timeout_s: float = 8.0) -> bytes:
    """Lightweight HTTP MP3 fallback using httpx (avoids gTTS click dependency conflict)."""
    audio_parts: list[bytes] = []
    async with httpx.AsyncClient(timeout=timeout_s, follow_redirects=True) as client:
        for chunk in _split_tts_chunks(text):
            resp = await client.get(
                "https://translate.google.com/translate_tts",
                params={"ie": "UTF-8", "client": "tw-ob", "tl": lang_code, "q": chunk},
                headers={"User-Agent": "Mozilla/5.0"},
            )
            resp.raise_for_status()
            if resp.content:
                audio_parts.append(resp.content)
    return b"".join(audio_parts)


async def synthesize_speech_mp3(text: str, language: str = "en") -> tuple[bytes, str]:
    """Synthesize MP3 audio for the requested language using Edge Neural TTS with HTTP fallback."""
    cleaned = text.strip()[:4000]
    if not cleaned:
        raise ValueError("Text for speech synthesis is empty.")

    lang_code = (language or "en").lower().split("-")[0].strip()
    cache_key = (lang_code, cleaned)
    if cache_key in _TTS_CACHE:
        _TTS_CACHE.move_to_end(cache_key)
        return _TTS_CACHE[cache_key]

    edge_voice = EDGE_VOICES.get(lang_code, EDGE_VOICES["en"])
    edge_err: str | None = None

    try:
        audio = await _synthesize_edge_tts(cleaned, edge_voice, timeout_s=12.0)
        if audio:
            result = (audio, f"edge-tts:{edge_voice}")
            _TTS_CACHE[cache_key] = result
            if len(_TTS_CACHE) > _TTS_CACHE_MAX:
                _TTS_CACHE.popitem(last=False)
            return result
    except Exception as exc:
        edge_err = f"{type(exc).__name__}: {exc or 'timed out'}"
        logger.warning("edge-tts failed for lang=%s (%s); falling back to HTTP TTS.", lang_code, edge_err)

    gtts_code = GTTS_LANG_MAP.get(lang_code, "en")
    try:
        audio = await _synthesize_google_tts_http(cleaned, gtts_code, timeout_s=8.0)
    except Exception as exc:
        http_err = f"{type(exc).__name__}: {exc or 'timed out'}"
        raise RuntimeError(f"edge-tts ({edge_err or 'empty'}); http-tts ({http_err})") from exc

    if not audio:
        raise RuntimeError(f"TTS returned empty audio for language '{lang_code}'.")
    result = (audio, f"http-tts:{gtts_code}")
    _TTS_CACHE[cache_key] = result
    if len(_TTS_CACHE) > _TTS_CACHE_MAX:
        _TTS_CACHE.popitem(last=False)
    return result
