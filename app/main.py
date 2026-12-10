"""FastAPI application entrypoint for AI Cashless Claims, Discharge & Claim-Status Copilot."""

from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.api.routes import assistant, auth, claims, health, ingestion, notifications, public_claims, reference, reviewer
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine, ensure_schema_compatibility
from app.services.seed_data import seed_reference_and_demo_data
from app.services.vector_store import vector_store

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Create database tables and seed reference/demo data on startup."""
    Base.metadata.create_all(bind=engine)
    ensure_schema_compatibility()
    db = SessionLocal()
    try:
        seed_reference_and_demo_data(db)
        kb_count = vector_store.seed_knowledge_base_from_db(db)
        logger.info("ChromaDB knowledge base ready (%d indexed chunks).", kb_count)
    finally:
        db.close()
    logger.info("Database schema initialized and reference/demo data verified.")
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "AI-powered backend for cashless pre-authorization, discharge validation, billing anomaly detection, "
        "claim journey tracking, plain-language patient updates, and human-in-the-loop claims review."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(ingestion.router)
app.include_router(claims.router)
app.include_router(reviewer.router)
app.include_router(reference.router)
app.include_router(assistant.router)
app.include_router(notifications.router)
app.include_router(public_claims.router)


@app.exception_handler(IntegrityError)
async def integrity_error_handler(_: Request, exc: IntegrityError) -> JSONResponse:
    logger.warning("Database integrity error: %s", exc)
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content={"detail": "Database constraint conflict (duplicate record or invalid reference)."},
    )


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_error_handler(_: Request, exc: SQLAlchemyError) -> JSONResponse:
    logger.error("Database error: %s", exc)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"detail": "Database operation failed. Please retry."},
    )


@app.get("/", tags=["Root"])
def root() -> dict:
    return {
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "docs": "/docs",
        "health": "/health",
    }
