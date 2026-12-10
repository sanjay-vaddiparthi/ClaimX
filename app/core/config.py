"""Application configuration loaded from environment variables."""

from functools import lru_cache
from urllib.parse import parse_qs, urlparse

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Central settings loaded from .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "AI Cashless Claims, Discharge & Claim-Status Copilot"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = True

    # Google Gemini text generation and vision OCR.
    GEMINI_API_KEY: str = ""
    GEMINI_LLM_MODEL: str = "gemini-2.5-flash"
    GEMINI_OCR_MODEL: str = "gemini-2.5-flash"
    OCR_PROVIDER: str = "auto"
    LLM_TEMPERATURE: float = 0.1
    LLM_TIMEOUT_SECONDS: int = 45

    # Embeddings & Vector Store (Jina AI + ChromaDB)
    JINA_API_KEY: str = ""
    JINA_EMBEDDING_MODEL: str = "jina-embeddings-v3"
    JINA_API_URL: str = "https://api.jina.ai/v1/embeddings"
    CHROMA_PERSIST_DIR: str = "./chroma_db"

    # Database
    DATABASE_URL: str = "sqlite:///./claims_copilot.db"

    # Authentication (JWT)
    JWT_SECRET_KEY: str = "hexa-claims-copilot-super-secret-jwt-key-change-in-production-2026"
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440  # 24 hours

    # Email verification (SMTP)
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_USE_TLS: bool = True
    SMTP_USE_SSL: bool = False
    FRONTEND_BASE_URL: str = "http://localhost:5173"

    # Optional one-time administrator bootstrap (set both credentials to enable).
    INITIAL_ADMIN_EMAIL: str = ""
    INITIAL_ADMIN_PASSWORD: str = ""
    INITIAL_ADMIN_NAME: str = "Platform Administrator"

    # Copilot Decision & Routing Thresholds
    HUMAN_REVIEW_CONFIDENCE_THRESHOLD: float = 0.78
    HIGH_VALUE_CLAIM_THRESHOLD: float = 250000.0
    INFLATION_ALERT_PCT: float = 0.20  # 20% above max allowed tariff

    @property
    def jina_model_name(self) -> str:
        """Resolve Jina model name whether configured as a bare model ID or a Jina URL."""
        raw = (self.JINA_EMBEDDING_MODEL or "jina-embeddings-v3").strip().strip('"').strip("'")
        if raw.startswith("http://") or raw.startswith("https://"):
            qs = parse_qs(urlparse(raw).query)
            if qs.get("model"):
                return qs["model"][0].strip()
            return "jina-embeddings-v3"
        return raw or "jina-embeddings-v3"


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
