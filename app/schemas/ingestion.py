"""Pydantic schemas for real-time structured/unstructured document ingestion and ChromaDB semantic search."""

from typing import Any
from pydantic import BaseModel, Field


class StructuredIngestionRequest(BaseModel):
    """Ingest structured JSON data (e.g. EHR/HMS discharge summary, itemized bill, policy schedule, or lab panel)."""

    claim_id_or_number: str | None = Field(
        default=None,
        description="Existing claim ID or claim number. If omitted, a new claim is created automatically.",
    )
    claim_type: str = Field(default="DISCHARGE", description="PRE_AUTH | DISCHARGE | SETTLEMENT (used if creating new claim)")
    doc_type: str = Field(
        default="BILL",
        description="BILL | DISCHARGE_SUMMARY | POLICY | PRESCRIPTION | LAB_REPORT | PRE_AUTH_FORM | OTHER",
    )
    source_name: str = Field(default="structured_payload.json")
    payload: dict[str, Any] = Field(..., description="Structured JSON document payload")
    auto_evaluate: bool = Field(default=False, description="Run AI Copilot evaluation immediately after ingestion")
    use_llm: bool = Field(default=True)


class IngestedDocumentResult(BaseModel):
    """Result summary for each ingested document."""

    document_id: str
    filename: str
    doc_type: str
    format_type: str  # structured | unstructured
    extraction_confidence: float
    chunks_indexed: int
    used_jina_embeddings: bool
    embedding_model: str
    extracted_data: dict[str, Any]
    warnings: list[str] = Field(default_factory=list)
    claim_validation: list[dict[str, Any]] = Field(default_factory=list)


class BatchIngestionResponse(BaseModel):
    """Response for real-time single or multi-document ingestion into PostgreSQL + ChromaDB."""

    claim_id: str
    claim_number: str
    created_new_claim: bool
    documents_ingested: int
    total_chunks_indexed: int
    embedding_model: str
    results: list[IngestedDocumentResult]
    consolidated_summary: dict[str, Any] | None = None
    evaluated_stage: str | None = None
    evaluated_owner: str | None = None
    overall_decision: str | None = None


class KnowledgeBaseIngestResponse(BaseModel):
    """Response after ingesting policy or clinical guideline documents into ChromaDB knowledge base."""

    collection: str
    source_name: str
    category: str
    format_type: str
    chunks_indexed: int
    used_jina_embeddings: bool
    embedding_model: str


class VectorSearchRequest(BaseModel):
    """Semantic search query against ChromaDB using Jina embeddings."""

    query: str = Field(..., min_length=2)
    collection: str = Field(default="all", description="claims | knowledge_base | all")
    claim_id_or_number: str | None = Field(default=None, description="Optional filter to search inside a specific claim")
    doc_type: str | None = Field(default=None, description="Optional filter by document type (BILL, POLICY, etc.)")
    top_k: int = Field(default=5, ge=1, le=20)


class VectorSearchHit(BaseModel):
    chunk_id: str
    collection: str
    similarity_score: float
    text: str
    metadata: dict[str, Any]


class VectorSearchResponse(BaseModel):
    query: str
    embedding_model: str
    used_jina_embeddings: bool
    total_hits: int
    hits: list[VectorSearchHit]


class VectorStoreStatsResponse(BaseModel):
    connected: bool
    persist_dir: str
    jina_configured: bool
    embedding_model: str
    claim_documents_chunks: int
    knowledge_base_chunks: int
    error: str | None = None
