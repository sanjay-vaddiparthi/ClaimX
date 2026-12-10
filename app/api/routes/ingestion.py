"""Real-time structured & unstructured document ingestion and ChromaDB semantic search endpoints."""

from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_claim_for_user
from app.core.database import get_db
from app.core.security import get_current_user, require_roles
from app.models.db_models import AuditLog, Claim, User
from app.schemas.ingestion import (
    BatchIngestionResponse,
    IngestedDocumentResult,
    KnowledgeBaseIngestResponse,
    StructuredIngestionRequest,
    VectorSearchHit,
    VectorSearchRequest,
    VectorSearchResponse,
    VectorStoreStatsResponse,
)
from app.services.copilot_pipeline import run_copilot_evaluation
from app.services.ingestion_service import (
    build_consolidated_documents_summary,
    ingest_file_for_claim,
    ingest_knowledge_base_file,
    ingest_structured_payload_for_claim,
)
from app.services.vector_store import vector_store

router = APIRouter(
    prefix="/api/v1/ingestion",
    tags=["Real-Time Ingestion & Vector Search"],
    dependencies=[Depends(get_current_user)],
)


def _next_claim_number(db: Session) -> str:
    count = db.query(Claim).count() + 1
    while True:
        candidate = f"CLM-2026-{count:04d}"
        exists = db.query(Claim.id).filter(Claim.claim_number == candidate).first()
        if not exists:
            return candidate
        count += 1


def _resolve_or_create_claim(
    db: Session,
    claim_id_or_number: str | None,
    current_user: User,
    claim_type: str = "DISCHARGE",
) -> tuple[Claim, bool]:
    if claim_id_or_number:
        return get_claim_for_user(db, claim_id_or_number, current_user), False

    now = datetime.now(timezone.utc)
    ctype = claim_type.upper()
    claim = Claim(
        claim_number=_next_claim_number(db),
        claim_type=ctype,
        stage="PRE_AUTH_SUBMITTED" if ctype == "PRE_AUTH" else "DISCHARGE_SUBMITTED",
        current_owner="INSURER_AI_COPILOT",
        pending_action="Processing newly ingested real-time claim packet",
        priority="NORMAL",
        hospital_name=current_user.organization if current_user.role == "HOSPITAL_DESK" else None,
        hospital_organization=current_user.organization if current_user.role == "HOSPITAL_DESK" else None,
        sla_deadline=now + timedelta(hours=4),
    )
    db.add(claim)
    db.flush()
    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="HOSPITAL",
        actor_name="Real-Time Ingestion API",
        action="CLAIM_CREATED_VIA_INGESTION",
        new_stage=claim.stage,
        new_owner=claim.current_owner,
        rationale=f"Auto-created {ctype} claim during real-time document ingestion.",
    ))
    db.commit()
    db.refresh(claim)
    return claim, True


@router.post("/upload", response_model=BatchIngestionResponse, status_code=status.HTTP_201_CREATED)
async def realtime_upload_documents(
    files: list[UploadFile] = File(..., description="One or more structured (.json, .csv) or unstructured (.pdf, .txt, .md, image) files"),
    claim_id_or_number: str | None = Form(default=None, description="Existing claim ID/number, or leave blank to auto-create a new claim"),
    claim_type: str = Form(default="DISCHARGE", description="PRE_AUTH | DISCHARGE | SETTLEMENT"),
    doc_type: str = Form(default="AUTO", description="AUTO | BILL | DISCHARGE_SUMMARY | POLICY | PRESCRIPTION | LAB_REPORT | PRE_AUTH_FORM | OTHER"),
    use_llm: bool = Form(default=True),
    auto_evaluate: bool = Form(default=False, description="Automatically run AI Copilot evaluation after indexing into ChromaDB"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("HOSPITAL_DESK", "ADMIN")),
) -> BatchIngestionResponse:
    """Real-time ingestion endpoint for uploading structured & unstructured claim documents into PostgreSQL + ChromaDB (Jina embeddings)."""
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="At least one file is required.")

    claim, created_new = _resolve_or_create_claim(db, claim_id_or_number, current_user, claim_type=claim_type)
    results: list[IngestedDocumentResult] = []
    total_chunks = 0

    ingested_docs = []
    for up_file in files:
        file_bytes = await up_file.read()
        filename = up_file.filename or "uploaded_document"
        content_type = up_file.content_type or "application/octet-stream"

        inferred_type = doc_type.upper()
        if inferred_type == "AUTO":
            fname_l = filename.lower()
            if "bill" in fname_l or "invoice" in fname_l or fname_l.endswith(".csv"):
                inferred_type = "BILL"
            elif "discharge" in fname_l or "summary" in fname_l:
                inferred_type = "DISCHARGE_SUMMARY"
            elif "policy" in fname_l:
                inferred_type = "POLICY"
            elif "rx" in fname_l or "prescrip" in fname_l:
                inferred_type = "PRESCRIPTION"
            elif "lab" in fname_l or "report" in fname_l or "usg" in fname_l or "cbc" in fname_l:
                inferred_type = "LAB_REPORT"
            else:
                inferred_type = "OTHER"

        doc, meta = ingest_file_for_claim(
            db=db,
            claim=claim,
            filename=filename,
            content_type=content_type,
            file_bytes=file_bytes,
            doc_type=inferred_type,
            use_llm=use_llm,
        )
        ingested_docs.append(doc)
        total_chunks += meta["chunks_indexed"]
        results.append(IngestedDocumentResult(
            document_id=doc.id,
            filename=doc.filename,
            doc_type=doc.doc_type,
            format_type=meta["format_type"],
            extraction_confidence=doc.extraction_confidence,
            chunks_indexed=meta["chunks_indexed"],
            used_jina_embeddings=meta["used_jina_embeddings"],
            embedding_model=meta["embedding_model"],
            extracted_data=doc.extracted_data or {},
            warnings=meta["warnings"],
            claim_validation=meta.get("claim_validation", []),
        ))

    consolidated = build_consolidated_documents_summary(claim, ingested_docs)

    eval_stage = None
    eval_owner = None
    eval_decision = None
    if auto_evaluate:
        claim = run_copilot_evaluation(db=db, claim=claim, use_llm=use_llm)
        eval_stage = claim.stage
        eval_owner = claim.current_owner
        eval_decision = claim.overall_decision

    return BatchIngestionResponse(
        claim_id=claim.id,
        claim_number=claim.claim_number,
        created_new_claim=created_new,
        documents_ingested=len(results),
        total_chunks_indexed=total_chunks,
        embedding_model=vector_store.embedder.model,
        results=results,
        consolidated_summary=consolidated,
        evaluated_stage=eval_stage,
        evaluated_owner=eval_owner,
        overall_decision=eval_decision,
    )


@router.post("/structured", response_model=BatchIngestionResponse, status_code=status.HTTP_201_CREATED)
def realtime_ingest_structured(
    request: StructuredIngestionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("HOSPITAL_DESK", "ADMIN")),
) -> BatchIngestionResponse:
    """Real-time ingestion endpoint for structured JSON payloads (EHR/HMS records, itemized bills, policy schedules)."""
    claim, created_new = _resolve_or_create_claim(
        db, request.claim_id_or_number, current_user, claim_type=request.claim_type
    )
    doc, meta = ingest_structured_payload_for_claim(
        db=db,
        claim=claim,
        payload=request.payload,
        doc_type=request.doc_type,
        source_name=request.source_name,
    )

    eval_stage = None
    eval_owner = None
    eval_decision = None
    if request.auto_evaluate:
        claim = run_copilot_evaluation(db=db, claim=claim, use_llm=request.use_llm)
        eval_stage = claim.stage
        eval_owner = claim.current_owner
        eval_decision = claim.overall_decision

    return BatchIngestionResponse(
        claim_id=claim.id,
        claim_number=claim.claim_number,
        created_new_claim=created_new,
        documents_ingested=1,
        total_chunks_indexed=meta["chunks_indexed"],
        embedding_model=meta["embedding_model"],
        results=[
            IngestedDocumentResult(
                document_id=doc.id,
                filename=doc.filename,
                doc_type=doc.doc_type,
                format_type=meta["format_type"],
                extraction_confidence=doc.extraction_confidence,
                chunks_indexed=meta["chunks_indexed"],
                used_jina_embeddings=meta["used_jina_embeddings"],
                embedding_model=meta["embedding_model"],
                extracted_data=doc.extracted_data or {},
                warnings=meta["warnings"],
            )
        ],
        evaluated_stage=eval_stage,
        evaluated_owner=eval_owner,
        overall_decision=eval_decision,
    )


@router.post("/knowledge-base/upload", response_model=KnowledgeBaseIngestResponse, status_code=status.HTTP_201_CREATED)
async def upload_knowledge_base_document(
    file: UploadFile = File(...),
    category: str = Form(default="POLICY_DOCUMENT", description="POLICY_DOCUMENT | CLINICAL_GUIDELINE | TARIFF_SCHEDULE"),
    _: User = Depends(require_roles("ADMIN")),
) -> KnowledgeBaseIngestResponse:
    """Ingest a policy wording PDF/JSON/CSV or clinical guideline directly into the shared ChromaDB knowledge base."""
    file_bytes = await file.read()
    filename = file.filename or "knowledge_doc.txt"
    content_type = file.content_type or "text/plain"
    info = ingest_knowledge_base_file(
        filename=filename,
        content_type=content_type,
        file_bytes=file_bytes,
        category=category,
    )
    return KnowledgeBaseIngestResponse(**info)


@router.post("/search", response_model=VectorSearchResponse)
def semantic_search(
    payload: VectorSearchRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> VectorSearchResponse:
    """Semantic search across indexed claim documents and policy/clinical knowledge base via Jina + ChromaDB."""
    resolved_claim_id = None
    if payload.claim_id_or_number:
        claim = get_claim_for_user(db, payload.claim_id_or_number, current_user)
        resolved_claim_id = claim.id
    elif current_user.role not in ("ADMIN", "CLAIMS_REVIEWER") and payload.collection in ("claims", "all"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Select one of your accessible claims before searching claim documents.",
        )

    hits, used_jina, _ = vector_store.search(
        query=payload.query,
        collection=payload.collection,
        claim_id=resolved_claim_id,
        doc_type=payload.doc_type,
        top_k=payload.top_k,
    )
    return VectorSearchResponse(
        query=payload.query,
        embedding_model=vector_store.embedder.model,
        used_jina_embeddings=used_jina,
        total_hits=len(hits),
        hits=[VectorSearchHit(**h) for h in hits],
    )


@router.get("/stats", response_model=VectorStoreStatsResponse)
def get_vector_store_stats(
    _: User = Depends(require_roles("ADMIN", "CLAIMS_REVIEWER")),
) -> VectorStoreStatsResponse:
    """Return ChromaDB chunk counts and Jina embedding configuration status."""
    return VectorStoreStatsResponse(**vector_store.get_stats())
