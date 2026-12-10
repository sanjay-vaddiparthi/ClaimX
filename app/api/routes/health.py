"""Health check endpoint verifying DB connectivity and AI service configuration."""

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core import database as db_module
from app.core.config import get_settings
from app.core.database import get_db
from app.core.llm import llm_client
from app.services.vector_store import vector_store

router = APIRouter(tags=["Health"])
settings = get_settings()


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict:
    db_ok = False
    db_error = None
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception as exc:
        db_error = str(exc)

    return {
        "status": "healthy" if db_ok else "degraded",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "database": {
            "connected": db_ok,
            "mode": db_module.DB_BACKEND_MODE,
            "primary_error": db_module.DB_PRIMARY_ERROR,
            "error": db_error,
        },
        "ai_service": {
            "configured": llm_client.is_configured,
            "provider": "Google Gemini",
            "llm_model": settings.GEMINI_LLM_MODEL,
            "ocr_model": settings.GEMINI_OCR_MODEL,
            "ocr_configured": llm_client.is_vision_configured,
        },
        "vector_store": vector_store.get_stats(),
    }
