"""Pydantic schemas for document ingestion, extraction, and representation."""

from datetime import datetime
from typing import Any
from pydantic import BaseModel, ConfigDict, Field


class DocumentTextUploadRequest(BaseModel):
    """Ingest raw text or structured JSON document directly into a claim."""

    doc_type: str = Field(
        default="OTHER",
        description="BILL | DISCHARGE_SUMMARY | POLICY | PRESCRIPTION | LAB_REPORT | PRE_AUTH_FORM | ID_PROOF | OTHER",
    )
    filename: str = Field(default="document.txt")
    raw_text: str = Field(..., min_length=1)
    is_handwritten_or_scanned: bool = Field(default=False)


class ClaimDocumentResponse(BaseModel):
    """Serialized representation of an uploaded claim document and its extracted fields."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    claim_id: str
    doc_type: str
    filename: str
    content_type: str
    raw_text: str
    extracted_data: dict[str, Any]
    extraction_confidence: float = Field(
        description="Estimated fraction of expected document-type fields extracted; not a probability of correctness."
    )
    extraction_warnings: list[str]
    is_handwritten_or_scanned: bool
    uploaded_at: datetime
