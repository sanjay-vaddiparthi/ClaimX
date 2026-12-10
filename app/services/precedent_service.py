"""Similar past claims / precedent retrieval using ChromaDB and configured embeddings."""

from typing import Any

from sqlalchemy.orm import Session

from app.models.db_models import Claim
from app.services.vector_store import CLAIM_PRECEDENTS_COLLECTION, vector_store

DECIDED_STAGES = {
    "PRE_AUTH_APPROVED",
    "DISCHARGE_APPROVED",
    "SETTLED",
    "REJECTED",
    "QUERY_RAISED",
}


def build_claim_precedent_text(claim: Claim) -> str:
    """Create a concise clinical/billing summary string for semantic precedent matching."""
    procedures = ", ".join(claim.procedures or []) or "None"
    return (
        f"ClaimType: {claim.claim_type} | Diagnosis: {claim.primary_diagnosis or 'Unspecified'} "
        f"| ICD: {claim.icd_code or 'N/A'} | Procedures: {procedures} "
        f"| Hospital: {claim.hospital_name or 'Unspecified'} | LOS: {claim.length_of_stay_days or 0}d "
        f"| ICU: {claim.icu_days or 0}d | ClaimedINR: {claim.claimed_amount or 0:.0f} "
        f"| Decision: {claim.reviewer_decision or claim.overall_decision}"
    )


def index_claim_precedent(claim: Claim) -> bool:
    """Upsert a single claim summary into the precedents ChromaDB collection."""
    summary_text = build_claim_precedent_text(claim)
    metadata = {
        "claim_id": claim.id,
        "claim_number": claim.claim_number,
        "stage": claim.stage,
        "overall_decision": claim.overall_decision,
        "reviewer_decision": claim.reviewer_decision or "",
        "is_decided": bool(claim.reviewer_decision or claim.stage in DECIDED_STAGES),
        "primary_diagnosis": claim.primary_diagnosis or "",
    }
    _, used_jina, _ = vector_store.upsert_chunks(
        CLAIM_PRECEDENTS_COLLECTION,
        [claim.id],
        [summary_text],
        [metadata],
    )
    return used_jina


def _sync_precedents_index(db: Session) -> bool:
    """Ensure existing historical claims are indexed into the precedent collection."""
    all_claims = db.query(Claim).all()
    if not all_claims:
        return vector_store.embedder.is_configured

    col = vector_store._get_collection(CLAIM_PRECEDENTS_COLLECTION)
    existing_ids: set[str] = set()
    try:
        if col.count() > 0:
            existing_ids = set(col.get(include=[]).get("ids", []))
    except Exception:
        existing_ids = set()

    to_index = [
        c for c in all_claims
        if c.id not in existing_ids or c.reviewer_decision is not None or c.stage in DECIDED_STAGES
    ]
    if not to_index:
        return vector_store.embedder.is_configured

    ids = [c.id for c in to_index]
    texts = [build_claim_precedent_text(c) for c in to_index]
    metas = [
        {
            "claim_id": c.id,
            "claim_number": c.claim_number,
            "stage": c.stage,
            "overall_decision": c.overall_decision,
            "reviewer_decision": c.reviewer_decision or "",
            "is_decided": bool(c.reviewer_decision or c.stage in DECIDED_STAGES),
            "primary_diagnosis": c.primary_diagnosis or "",
        }
        for c in to_index
    ]
    _, used_jina, _ = vector_store.upsert_chunks(CLAIM_PRECEDENTS_COLLECTION, ids, texts, metas)
    return used_jina


def find_similar_past_claims(
    db: Session,
    claim: Claim,
    top_k: int = 5,
) -> dict[str, Any]:
    """Retrieve the nearest historical/decided claims and how they were adjudicated."""
    _sync_precedents_index(db)

    col = vector_store._get_collection(CLAIM_PRECEDENTS_COLLECTION)
    total_count = col.count()
    if total_count <= 1:
        return {
            "claim_number": claim.claim_number,
            "embedding_model": vector_store.embedder.model,
            "used_jina_embeddings": vector_store.embedder.is_configured,
            "precedents": [],
        }

    query_text = build_claim_precedent_text(claim)
    query_vecs, used_jina, _ = vector_store.embedder.embed_texts([query_text], task="retrieval.query")
    if not query_vecs:
        return {
            "claim_number": claim.claim_number,
            "embedding_model": vector_store.embedder.model,
            "used_jina_embeddings": used_jina,
            "precedents": [],
        }

    n_results = min(total_count, top_k + 8)
    res = col.query(
        query_embeddings=[query_vecs[0]],
        n_results=n_results,
        include=["metadatas", "distances"],
    )
    ids_list = (res.get("ids") or [[]])[0]
    dists_list = (res.get("distances") or [[]])[0]

    candidate_ids: list[str] = []
    sim_by_id: dict[str, float] = {}
    for cid, dist in zip(ids_list, dists_list):
        if cid == claim.id:
            continue
        candidate_ids.append(cid)
        sim_by_id[cid] = round(max(0.0, 1.0 - float(dist)), 4)

    if not candidate_ids:
        return {
            "claim_number": claim.claim_number,
            "embedding_model": vector_store.embedder.model,
            "used_jina_embeddings": used_jina,
            "precedents": [],
        }

    matched_claims = db.query(Claim).filter(Claim.id.in_(candidate_ids)).all()
    by_id = {c.id: c for c in matched_claims}

    ordered_results: list[dict[str, Any]] = []
    for cid in candidate_ids:
        other = by_id.get(cid)
        if not other:
            continue
        # Prioritize claims that have reached a reviewer/pipeline decision over un-evaluated drafts
        if not other.reviewer_decision and other.stage not in DECIDED_STAGES and other.overall_decision == "PENDING":
            continue
        ordered_results.append({
            "claim_id": other.id,
            "claim_number": other.claim_number,
            "patient_name": other.patient_name,
            "hospital_name": other.hospital_name,
            "primary_diagnosis": other.primary_diagnosis,
            "icd_code": other.icd_code,
            "procedures": other.procedures or [],
            "claimed_amount": float(other.claimed_amount or 0.0),
            "eligible_amount": float(other.eligible_amount or 0.0),
            "approved_amount": float(other.approved_amount or 0.0),
            "stage": other.stage,
            "overall_decision": other.overall_decision,
            "reviewer_decision": other.reviewer_decision,
            "reviewer_notes": other.reviewer_notes,
            "reviewed_by": other.reviewed_by,
            "reviewed_at": other.reviewed_at.isoformat() if other.reviewed_at else None,
            "similarity_score": sim_by_id.get(cid, 0.0),
        })
        if len(ordered_results) >= top_k:
            break

    return {
        "claim_number": claim.claim_number,
        "embedding_model": vector_store.embedder.model,
        "used_jina_embeddings": used_jina,
        "precedents": ordered_results,
    }
