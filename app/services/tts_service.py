"""Server-side text-to-speech synthesis for Indian and English languages."""

import asyncio
from collections import OrderedDict
import io
import logging
import socket

import edge_tts
from gtts import gTTS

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


async def _synthesize_edge_tts(text: str, voice: str, timeout_s: float = 20.0) -> bytes:
    async def _run() -> bytes:
        communicate = edge_tts.Communicate(text, voice)
        chunks: list[bytes] = []
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                chunks.append(chunk["data"])
        return b"".join(chunks)

    return await asyncio.wait_for(_run(), timeout=timeout_s)


def _synthesize_gtts(text: str, lang_code: str) -> bytes:
    prev_timeout = socket.getdefaulttimeout()
    socket.setdefaulttimeout(15.0)
    try:
        buf = io.BytesIO()
        gTTS(text=text, lang=lang_code).write_to_fp(buf)
        return buf.getvalue()
    finally:
        socket.setdefaulttimeout(prev_timeout)


async def synthesize_speech_mp3(text: str, language: str = "en") -> tuple[bytes, str]:
    """Synthesize MP3 audio for the requested language using Edge Neural TTS with gTTS fallback."""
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
        audio = await _synthesize_edge_tts(cleaned, edge_voice, timeout_s=10.0)
        if audio:
            result = (audio, f"edge-tts:{edge_voice}")
            _TTS_CACHE[cache_key] = result
            if len(_TTS_CACHE) > _TTS_CACHE_MAX:
                _TTS_CACHE.popitem(last=False)
            return result
    except Exception as exc:
        edge_err = f"{type(exc).__name__}: {exc or 'timed out'}"
        logger.warning("edge-tts failed for lang=%s (%s); falling back to gTTS.", lang_code, edge_err)

    gtts_code = GTTS_LANG_MAP.get(lang_code, "en")
    try:
        audio = await asyncio.wait_for(
            asyncio.to_thread(_synthesize_gtts, cleaned, gtts_code),
            timeout=20.0,
        )
    except Exception as exc:
        gtts_err = f"{type(exc).__name__}: {exc or 'timed out'}"
        raise RuntimeError(f"edge-tts ({edge_err or 'empty'}); gTTS ({gtts_err})") from exc

    if not audio:
        raise RuntimeError(f"TTS returned empty audio for language '{lang_code}'.")
    result = (audio, f"gtts:{gtts_code}")
    _TTS_CACHE[cache_key] = result
    if len(_TTS_CACHE) > _TTS_CACHE_MAX:
        _TTS_CACHE.popitem(last=False)
    return result
