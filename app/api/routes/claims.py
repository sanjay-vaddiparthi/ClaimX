"""Claims, document ingestion, AI evaluation, journey status, and patient update routes."""

from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_claim_for_user, get_claim_query_for_user
from app.core.database import get_db
from app.core.llm import llm_client
from app.core.security import get_current_user, require_roles
from app.models.db_models import AuditLog, Claim, ClaimComment, ClaimDocument, ClaimShareToken, User
from app.schemas.claim import (
    ClaimCreateRequest,
    ClaimDetailResponse,
    ClaimStatusJourneyResponse,
    ClaimSummaryResponse,
    ClaimUpdateRequest,
    DashboardSummaryResponse,
    DischargeSubmissionRequest,
    EvaluateClaimRequest,
    PatientUpdateResponse,
    QueryResponseRequest,
    SettlementRequest,
)
from app.schemas.collaboration import ClaimCommentCreateRequest, ClaimCommentResponse
from app.schemas.document import ClaimDocumentResponse, DocumentTextUploadRequest
from app.schemas.digital_twin import DigitalTwinRequest, DigitalTwinResponse
from app.schemas.estimator import CoverageEstimateRequest, CoverageEstimateResponse
from app.schemas.share import ShareLinkCreateRequest, ShareLinkResponse
from app.services.copilot_pipeline import LANGUAGE_NAMES, run_copilot_evaluation
from app.services.coverage_estimator import estimate_pre_submission_coverage
from app.services.digital_twin import simulate_claim
from app.services.extractor import extract_document_fields, extract_text_from_pdf_bytes
from app.services.hospital_directory import list_active_hospitals
from app.services.ingestion_service import index_claim_document_to_chroma, ingest_file_for_claim, validate_document_against_claim
from app.services.notification_service import notify_claim_stakeholders
from app.services.share_service import create_share_token
from app.services.vector_store import vector_store

router = APIRouter(
    prefix="/api/v1/claims",
    tags=["Claims & Copilot"],
    dependencies=[Depends(get_current_user)],
)

SLA_CLOSED_STAGES = ("SETTLED", "REJECTED", "DISCHARGE_APPROVED", "PRE_AUTH_APPROVED")


def _next_claim_number(db: Session) -> str:
    count = db.query(Claim).count() + 1
    while True:
        candidate = f"CLM-2026-{count:04d}"
        exists = db.query(Claim.id).filter(Claim.claim_number == candidate).first()
        if not exists:
            return candidate
        count += 1


@router.get("", response_model=list[ClaimSummaryResponse])
def list_claims(
    stage: str | None = Query(default=None),
    current_owner: str | None = Query(default=None),
    claim_type: str | None = Query(default=None),
    priority: str | None = Query(default=None),
    past_due: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[Claim]:
    q = get_claim_query_for_user(db, current_user)
    if stage:
        q = q.filter(Claim.stage == stage)
    if current_owner:
        q = q.filter(Claim.current_owner == current_owner)
    if claim_type:
        q = q.filter(Claim.claim_type == claim_type)
    if priority:
        q = q.filter(Claim.priority == priority)
    if past_due:
        now = datetime.now(timezone.utc)
        q = q.filter(
            Claim.sla_deadline.is_not(None),
            Claim.sla_deadline < now,
            Claim.stage.notin_(SLA_CLOSED_STAGES),
        )
    return q.order_by(Claim.updated_at.desc()).all()


@router.post("", response_model=ClaimDetailResponse, status_code=status.HTTP_201_CREATED)
def create_claim(
    payload: ClaimCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("PATIENT", "HOSPITAL_DESK", "ADMIN")),
) -> Claim:
    hospitals = list_active_hospitals(db)
    if current_user.role == "HOSPITAL_DESK":
        hospital_name = current_user.organization
        selected_hospital = next(
            (hospital for hospital in hospitals if hospital.hospital_name == hospital_name),
            None,
        )
        if not selected_hospital:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Your account must have an active hospital organization before creating claims.",
            )
    else:
        selected_hospital = next(
            (hospital for hospital in hospitals if hospital.hospital_name == payload.hospital_name),
            None,
        )
        if not selected_hospital:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Select a hospital with an active hospital team.",
            )
        hospital_name = selected_hospital.hospital_name

    linked_patient = None
    if current_user.role in ("HOSPITAL_DESK", "ADMIN") and payload.patient_email:
        linked_patient = db.query(User).filter(
            User.email == payload.patient_email.strip().lower(),
            User.role == "PATIENT",
        ).first()
        if not linked_patient:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="No patient account was found for the supplied email address.",
            )

    los = None
    if payload.admission_date and payload.discharge_date:
        los = max(1, (payload.discharge_date - payload.admission_date).days)

    now = datetime.now(timezone.utc)
    claim = Claim(
        claim_number=_next_claim_number(db),
        claim_type=payload.claim_type.upper(),
        stage="PRE_AUTH_SUBMITTED" if payload.claim_type.upper() == "PRE_AUTH" else "DISCHARGE_SUBMITTED",
        current_owner="INSURER_AI_COPILOT",
        pending_action="Upload claim documents and run AI Copilot evaluation",
        priority=payload.priority.upper(),
        patient_name=payload.patient_name or current_user.full_name,
        patient_age=payload.patient_age,
        patient_gender=payload.patient_gender,
        patient_phone=payload.patient_phone,
        preferred_language=payload.preferred_language,
        policy_number=payload.policy_number,
        hospital_name=hospital_name,
        hospital_id=selected_hospital.hospital_id,
        patient_user_id=current_user.id if current_user.role == "PATIENT" else (linked_patient.id if linked_patient else None),
        hospital_organization=hospital_name,
        admission_date=payload.admission_date,
        discharge_date=payload.discharge_date,
        length_of_stay_days=los,
        icu_days=payload.icu_days,
        primary_diagnosis=payload.primary_diagnosis,
        icd_code=payload.icd_code,
        procedures=payload.procedures,
        claimed_amount=payload.claimed_amount,
        sla_deadline=now + timedelta(hours=4),
    )
    db.add(claim)
    db.flush()

    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="HOSPITAL",
        actor_name=hospital_name or "Hospital Insurance Desk",
        action="CLAIM_CREATED",
        new_stage=claim.stage,
        new_owner=claim.current_owner,
        rationale=f"New {claim.claim_type} claim initiated for {claim.patient_name}.",
    ))
    db.commit()
    db.refresh(claim)
    notify_claim_stakeholders(
        db,
        claim,
        title=f"New {claim.claim_type.replace('_', ' ').title()} Claim Created",
        message=f"Claim {claim.claim_number} for {claim.patient_name} ({claim.hospital_name}) was submitted.",
        category="STAGE_CHANGE",
        exclude_user_id=current_user.id,
    )
    return claim


@router.post("/estimate", response_model=CoverageEstimateResponse)
def estimate_coverage_before_submission(
    payload: CoverageEstimateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> CoverageEstimateResponse:
    """Run read-only policy, guideline, and tariff simulation before creating a claim."""
    return estimate_pre_submission_coverage(db, payload)


@router.get("/analytics/dashboard", response_model=DashboardSummaryResponse)
def get_dashboard_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DashboardSummaryResponse:
    """Operational KPIs for hospital insurance desks and insurer review teams."""
    claims = get_claim_query_for_user(db, current_user).all()
    now = datetime.now(timezone.utc)

    by_stage: dict[str, int] = {}
    by_owner: dict[str, int] = {}
    by_priority: dict[str, int] = {}
    sla_overdue = 0

    for c in claims:
        by_stage[c.stage] = by_stage.get(c.stage, 0) + 1
        by_owner[c.current_owner] = by_owner.get(c.current_owner, 0) + 1
        by_priority[c.priority] = by_priority.get(c.priority, 0) + 1
        if c.sla_deadline and c.stage not in SLA_CLOSED_STAGES:
            deadline = c.sla_deadline if c.sla_deadline.tzinfo else c.sla_deadline.replace(tzinfo=timezone.utc)
            if deadline < now:
                sla_overdue += 1

    total = len(claims)
    evaluated = [c for c in claims if (c.confidence_score or 0) > 0]
    avg_conf = round(sum(c.confidence_score for c in evaluated) / len(evaluated), 2) if evaluated else 0.0
    avg_comp = round(sum(c.completeness_score for c in evaluated) / len(evaluated), 2) if evaluated else 0.0

    return DashboardSummaryResponse(
        total_claims=total,
        by_stage=by_stage,
        by_owner=by_owner,
        by_priority=by_priority,
        pending_human_review=by_stage.get("HUMAN_REVIEW", 0),
        queries_waiting_on_hospital_or_patient=by_stage.get("QUERY_RAISED", 0),
        sla_overdue_count=sla_overdue,
        total_claimed_amount=round(sum(c.claimed_amount or 0.0 for c in claims), 2),
        total_eligible_amount=round(sum(c.eligible_amount or 0.0 for c in claims), 2),
        total_approved_amount=round(sum(c.approved_amount or 0.0 for c in claims), 2),
        total_deducted_amount=round(sum(c.deducted_amount or 0.0 for c in claims), 2),
        average_confidence_score=avg_conf,
        average_completeness_score=avg_comp,
    )


@router.get("/{claim_id_or_number}", response_model=ClaimDetailResponse)
def get_claim_detail(
    claim_id_or_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Claim:
    return get_claim_for_user(db, claim_id_or_number, current_user)


@router.patch("/{claim_id_or_number}", response_model=ClaimDetailResponse)
def update_claim(
    claim_id_or_number: str,
    payload: ClaimUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("HOSPITAL_DESK", "ADMIN")),
) -> Claim:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    updates = payload.model_dump(exclude_unset=True)
    for field, val in updates.items():
        if field == "priority" and isinstance(val, str):
            val = val.upper()
        setattr(claim, field, val)
    if claim.admission_date and claim.discharge_date:
        claim.length_of_stay_days = max(1, (claim.discharge_date - claim.admission_date).days)
    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="HOSPITAL",
        actor_name=claim.hospital_name or "Hospital Desk",
        action="CLAIM_UPDATED",
        previous_stage=claim.stage,
        new_stage=claim.stage,
        previous_owner=claim.current_owner,
        new_owner=claim.current_owner,
        rationale=f"Updated claim fields: {', '.join(sorted(updates.keys()))}.",
        details={"updated_fields": sorted(updates.keys())},
    ))
    db.commit()
    db.refresh(claim)
    return claim


@router.delete("/{claim_id_or_number}", status_code=status.HTTP_200_OK)
def delete_claim(
    claim_id_or_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("PATIENT", "ADMIN")),
) -> dict:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    claim_id = claim.id
    claim_num = claim.claim_number
    db.delete(claim)
    db.commit()
    vector_store.delete_by_claim(claim_id)
    return {"deleted": True, "claim_number": claim_num}


@router.delete("/{claim_id_or_number}/documents/{doc_id}", status_code=status.HTTP_200_OK)
def delete_claim_document(
    claim_id_or_number: str,
    doc_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("PATIENT", "HOSPITAL_DESK", "ADMIN")),
) -> dict:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    doc = db.query(ClaimDocument).filter(ClaimDocument.id == doc_id, ClaimDocument.claim_id == claim.id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Document '{doc_id}' not found on claim.")
    filename = doc.filename
    previous_owner = claim.current_owner
    claim.current_owner = "INSURER_AI_COPILOT"
    claim.pending_action = "Re-run AI Copilot evaluation after a document was removed"
    db.delete(doc)
    db.add(AuditLog(
        claim_id=claim.id,
        actor_type={"PATIENT": "PATIENT", "HOSPITAL_DESK": "HOSPITAL", "ADMIN": "ADMIN"}[current_user.role],
        actor_name=current_user.full_name,
        action="DOCUMENT_DELETED",
        previous_stage=claim.stage,
        new_stage=claim.stage,
        previous_owner=previous_owner,
        new_owner=claim.current_owner,
        rationale=f"Removed document '{filename}' from claim packet.",
    ))
    db.commit()
    vector_store.delete_by_document(doc_id)
    return {"deleted": True, "document_id": doc_id, "filename": filename}


@router.post("/{claim_id_or_number}/submit-discharge", response_model=ClaimDetailResponse)
def submit_for_discharge(
    claim_id_or_number: str,
    payload: DischargeSubmissionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("HOSPITAL_DESK", "ADMIN")),
) -> Claim:
    """Transition a Pre-Auth claim into Discharge approval stage."""
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    payload.submitted_by = current_user.full_name
    prev_stage = claim.stage
    prev_owner = claim.current_owner

    claim.claim_type = "DISCHARGE"
    claim.discharge_date = payload.discharge_date
    if payload.icu_days is not None:
        claim.icu_days = payload.icu_days
    if payload.final_bill_amount is not None:
        claim.claimed_amount = round(float(payload.final_bill_amount), 2)
    if claim.admission_date and claim.discharge_date:
        claim.length_of_stay_days = max(1, (claim.discharge_date - claim.admission_date).days)

    claim.stage = "DISCHARGE_SUBMITTED"
    claim.current_owner = "INSURER_AI_COPILOT"
    claim.pending_action = "Run AI Copilot discharge completeness, LOS, and final bill audit"
    claim.delay_reason = None
    claim.sla_deadline = datetime.now(timezone.utc) + timedelta(hours=2)

    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="HOSPITAL",
        actor_name=payload.submitted_by,
        action="DISCHARGE_PACKET_SUBMITTED",
        previous_stage=prev_stage,
        new_stage=claim.stage,
        previous_owner=prev_owner,
        new_owner=claim.current_owner,
        rationale=payload.notes,
        details={"discharge_date": str(payload.discharge_date), "final_bill_amount": claim.claimed_amount},
    ))
    db.commit()
    db.refresh(claim)
    notify_claim_stakeholders(
        db,
        claim,
        title=f"Discharge Packet Submitted: {claim.claim_number}",
        message=f"Final discharge bill (INR {claim.claimed_amount:,.0f}) submitted for {claim.patient_name}.",
        category="STAGE_CHANGE",
        exclude_user_id=current_user.id,
    )
    return claim


@router.post("/{claim_id_or_number}/respond-query", response_model=ClaimDetailResponse)
def respond_to_query(
    claim_id_or_number: str,
    payload: QueryResponseRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("HOSPITAL_DESK", "PATIENT", "ADMIN")),
) -> Claim:
    """Hospital or patient responds to an open query; optionally re-runs AI Copilot evaluation."""
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    payload.responder_name = current_user.full_name
    prev_stage = claim.stage
    prev_owner = claim.current_owner

    claim.stage = "AI_TRIAGE"
    claim.current_owner = "INSURER_AI_COPILOT"
    claim.pending_action = "Re-evaluating claim with query response"
    claim.delay_reason = None

    db.add(AuditLog(
        claim_id=claim.id,
        actor_type=payload.responder_type.upper(),
        actor_name=payload.responder_name,
        action="QUERY_RESPONDED",
        previous_stage=prev_stage,
        new_stage=claim.stage,
        previous_owner=prev_owner,
        new_owner=claim.current_owner,
        rationale=payload.response_notes,
    ))
    db.commit()
    db.refresh(claim)
    notify_claim_stakeholders(
        db,
        claim,
        title=f"Query Response Submitted: {claim.claim_number}",
        message=f"{payload.responder_name} responded to the open query on claim {claim.claim_number}.",
        category="QUERY",
        exclude_user_id=current_user.id,
    )

    if payload.auto_reevaluate:
        return run_copilot_evaluation(db=db, claim=claim, use_llm=payload.use_llm)
    return claim


@router.post("/{claim_id_or_number}/settle", response_model=ClaimDetailResponse)
def settle_claim(
    claim_id_or_number: str,
    payload: SettlementRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("ADMIN")),
) -> Claim:
    """Mark an approved claim as settled and complete its journey."""
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    payload.settled_by = current_user.full_name
    if claim.stage not in ("DISCHARGE_APPROVED", "PRE_AUTH_APPROVED") or claim.reviewer_decision not in (
        "APPROVE", "PARTIAL_APPROVE"
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A human reviewer must approve the claim before settlement.",
        )

    prev_stage = claim.stage
    prev_owner = claim.current_owner
    settled_amt = float(payload.settled_amount) if payload.settled_amount is not None else (claim.approved_amount or claim.eligible_amount)

    claim.approved_amount = round(settled_amt, 2)
    claim.patient_payable_amount = round(max(0.0, (claim.claimed_amount or settled_amt) - settled_amt), 2)
    claim.stage = "SETTLED"
    claim.current_owner = "COMPLETED"
    claim.pending_action = f"Settled via UTR {payload.utr_reference}"
    claim.delay_reason = None
    claim.patient_plain_summary = (
        f"Your cashless claim {claim.claim_number} has been settled for INR {settled_amt:,.0f} "
        f"(UTR: {payload.utr_reference}). Total patient payable: INR {claim.patient_payable_amount:,.0f}."
    )

    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="SYSTEM",
        actor_name=payload.settled_by,
        action="CLAIM_SETTLED",
        previous_stage=prev_stage,
        new_stage=claim.stage,
        previous_owner=prev_owner,
        new_owner=claim.current_owner,
        rationale=payload.notes,
        details={"utr_reference": payload.utr_reference, "settled_amount": settled_amt},
    ))
    db.commit()
    db.refresh(claim)
    notify_claim_stakeholders(
        db,
        claim,
        title=f"Claim Settled: {claim.claim_number}",
        message=f"Settled INR {settled_amt:,.0f} (UTR: {payload.utr_reference}). Patient payable: INR {claim.patient_payable_amount:,.0f}.",
        category="SETTLEMENT",
        exclude_user_id=current_user.id,
        send_email=True,
    )
    return claim


@router.post("/{claim_id_or_number}/documents/text", response_model=ClaimDocumentResponse, status_code=status.HTTP_201_CREATED)
def ingest_text_document(
    claim_id_or_number: str,
    payload: DocumentTextUploadRequest,
    use_llm: bool = Query(default=True),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("HOSPITAL_DESK", "PATIENT", "ADMIN")),
) -> ClaimDocument:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    extracted = extract_document_fields(
        raw_text=payload.raw_text,
        doc_type=payload.doc_type.upper(),
        use_llm=use_llm,
    )
    extracted["claim_validation"] = validate_document_against_claim(claim, extracted)
    doc_warnings = list(extracted.get("warnings", []))
    for chk in extracted["claim_validation"]:
        if chk.get("status") == "MISMATCH":
            doc_warnings.append(chk["message"])

    doc = ClaimDocument(
        claim_id=claim.id,
        doc_type=payload.doc_type.upper(),
        filename=payload.filename,
        content_type="text/plain",
        raw_text=payload.raw_text,
        extracted_data=extracted,
        extraction_confidence=float(extracted.get("extraction_confidence", 0.80)),
        extraction_warnings=list(set(doc_warnings)),
        is_handwritten_or_scanned=payload.is_handwritten_or_scanned,
    )
    db.add(doc)
    db.flush()
    chunks_indexed, _, _ = index_claim_document_to_chroma(claim=claim, doc=doc, format_type="unstructured")
    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="HOSPITAL",
        actor_name=claim.hospital_name or "Hospital Desk",
        action="DOCUMENT_UPLOADED",
        previous_stage=claim.stage,
        new_stage=claim.stage,
        previous_owner=claim.current_owner,
        new_owner="INSURER_AI_COPILOT",
        rationale=f"Ingested {doc.doc_type} document '{doc.filename}' (confidence {doc.extraction_confidence:.2f}, {chunks_indexed} chunk(s) indexed in ChromaDB).",
        details={"doc_type": doc.doc_type, "filename": doc.filename, "chunks_indexed": chunks_indexed},
    ))
    claim.current_owner = "INSURER_AI_COPILOT"
    claim.pending_action = "Re-run AI Copilot evaluation with newly uploaded document"
    db.commit()
    db.refresh(doc)
    return doc


@router.post("/{claim_id_or_number}/documents/upload", response_model=ClaimDocumentResponse, status_code=status.HTTP_201_CREATED)
async def upload_claim_file(
    claim_id_or_number: str,
    doc_type: str = Form(default="OTHER"),
    is_handwritten_or_scanned: bool = Form(default=False),
    use_llm: bool = Form(default=True),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("HOSPITAL_DESK", "PATIENT", "ADMIN")),
) -> ClaimDocument:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    file_bytes = await file.read()
    filename = file.filename or "uploaded_document"
    content_type = file.content_type or "application/octet-stream"
    doc, _ = ingest_file_for_claim(
        db=db,
        claim=claim,
        filename=filename,
        content_type=content_type,
        file_bytes=file_bytes,
        doc_type=doc_type,
        use_llm=use_llm,
        is_handwritten_or_scanned=is_handwritten_or_scanned,
    )
    return doc


@router.post("/{claim_id_or_number}/evaluate", response_model=ClaimDetailResponse)
def evaluate_claim(
    claim_id_or_number: str,
    payload: EvaluateClaimRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("HOSPITAL_DESK", "CLAIMS_REVIEWER", "ADMIN")),
) -> Claim:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    opts = payload or EvaluateClaimRequest()
    return run_copilot_evaluation(
        db=db,
        claim=claim,
        use_llm=opts.use_llm,
        target_language=opts.target_language,
    )


@router.get("/{claim_id_or_number}/status", response_model=ClaimStatusJourneyResponse)
def get_claim_journey_status(
    claim_id_or_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ClaimStatusJourneyResponse:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    return ClaimStatusJourneyResponse(
        claim_id=claim.id,
        claim_number=claim.claim_number,
        claim_type=claim.claim_type,
        stage=claim.stage,
        current_owner=claim.current_owner,
        pending_action=claim.pending_action,
        delay_reason=claim.delay_reason,
        priority=claim.priority,
        sla_deadline=claim.sla_deadline,
        overall_decision=claim.overall_decision,
        confidence_score=claim.confidence_score,
        completeness_score=claim.completeness_score,
        missing_documents=claim.missing_documents or [],
        timeline=sorted(claim.audit_logs, key=lambda item: item.created_at, reverse=True),
    )


@router.get("/{claim_id_or_number}/patient-update", response_model=PatientUpdateResponse)
def get_patient_plain_update(
    claim_id_or_number: str,
    language: str | None = Query(default=None, description="en | hi | ta | te | kn | mr | bn"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PatientUpdateResponse:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    target_lang = (language or claim.preferred_language or "en").lower()

    localized_map = dict(claim.patient_summary_localized or {})
    base_summary = claim.patient_plain_summary or (
        f"Claim {claim.claim_number} is currently at stage {claim.stage} with {claim.current_owner}. "
        f"Next step: {claim.pending_action}."
    )

    if target_lang in localized_map:
        plain_text = localized_map[target_lang]
    elif target_lang != "en" and llm_client.is_configured:
        lang_name = LANGUAGE_NAMES.get(target_lang, target_lang)
        translated, used_llm, _ = llm_client.invoke_text(
            system_prompt="You are a compassionate healthcare insurance assistant translating claim status updates.",
            user_prompt=f"Translate and keep all INR numbers exact into {lang_name}:\n\n{base_summary}",
            fallback=base_summary,
        )
        plain_text = translated if used_llm else base_summary
        if used_llm:
            localized_map[target_lang] = plain_text
            claim.patient_summary_localized = localized_map
            db.commit()
    else:
        plain_text = base_summary

    deduction_reasons = []
    for chk in (claim.coverage_checks or []):
        if chk.get("financial_deduction", 0) > 0:
            deduction_reasons.append(f"{chk['check_name']} ({chk['clause_id']}): INR {chk['financial_deduction']:,.0f}")
    for anom in (claim.billing_audit or {}).get("anomalies", []):
        if anom.get("deduction", 0) > 0:
            deduction_reasons.append(f"{anom['type']}: INR {anom['deduction']:,.0f}")

    estimated_covered = claim.approved_amount if claim.approved_amount > 0 else claim.eligible_amount
    return PatientUpdateResponse(
        claim_id=claim.id,
        claim_number=claim.claim_number,
        patient_name=claim.patient_name,
        stage=claim.stage,
        current_owner=claim.current_owner,
        pending_action=claim.pending_action,
        delay_reason=claim.delay_reason,
        language=target_lang,
        plain_language_update=plain_text,
        missing_items=claim.missing_documents or [],
        claimed_amount=claim.claimed_amount,
        estimated_covered_amount=estimated_covered,
        estimated_patient_owed=claim.patient_payable_amount,
        deduction_reasons=deduction_reasons,
    )


@router.post("/{claim_id_or_number}/digital-twin", response_model=DigitalTwinResponse)
def preview_claim_simulation(
    claim_id_or_number: str,
    payload: DigitalTwinRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DigitalTwinResponse:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    try:
        return simulate_claim(claim, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/{claim_id_or_number}/share-links", response_model=list[ShareLinkResponse])
def list_claim_share_links(
    claim_id_or_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ClaimShareToken]:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    return (
        db.query(ClaimShareToken)
        .filter(ClaimShareToken.claim_id == claim.id, ClaimShareToken.revoked.is_(False))
        .order_by(ClaimShareToken.created_at.desc())
        .all()
    )


@router.post("/{claim_id_or_number}/share-links", response_model=ShareLinkResponse, status_code=status.HTTP_201_CREATED)
def create_claim_share_link(
    claim_id_or_number: str,
    payload: ShareLinkCreateRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ClaimShareToken:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    opts = payload or ShareLinkCreateRequest()
    return create_share_token(db, claim, current_user, expires_in_hours=opts.expires_in_hours)


@router.delete("/{claim_id_or_number}/share-links/{token_id}", status_code=status.HTTP_200_OK)
def revoke_claim_share_link(
    claim_id_or_number: str,
    token_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    share = (
        db.query(ClaimShareToken)
        .filter(ClaimShareToken.id == token_id, ClaimShareToken.claim_id == claim.id)
        .first()
    )
    if not share:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Share link not found.")
    share.revoked = True
    db.commit()
    return {"revoked": True, "token_id": token_id}


@router.get("/{claim_id_or_number}/comments", response_model=list[ClaimCommentResponse])
def list_claim_comments(
    claim_id_or_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ClaimComment]:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    query = db.query(ClaimComment).filter(ClaimComment.claim_id == claim.id)
    if current_user.role == "PATIENT":
        query = query.filter(ClaimComment.visibility == "ALL")
    return query.order_by(ClaimComment.created_at.asc()).all()


@router.post("/{claim_id_or_number}/comments", response_model=ClaimCommentResponse, status_code=status.HTTP_201_CREATED)
def add_claim_comment(
    claim_id_or_number: str,
    payload: ClaimCommentCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ClaimComment:
    claim = get_claim_for_user(db, claim_id_or_number, current_user)
    visibility = "ALL" if current_user.role == "PATIENT" else payload.visibility
    comment = ClaimComment(
        claim_id=claim.id,
        author_user_id=current_user.id,
        author_name=current_user.full_name,
        author_role=current_user.role,
        visibility=visibility,
        body=payload.body,
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)

    notify_claim_stakeholders(
        db,
        claim,
        title=f"New Comment on {claim.claim_number}",
        message=f"{current_user.full_name} ({current_user.role.replace('_', ' ').title()}): {payload.body[:140]}",
        category="COMMENT",
        include_patient=visibility == "ALL",
        exclude_user_id=current_user.id,
    )
    return comment
