"""Real-time document ingestion pipeline for structured (JSON/CSV) and unstructured (PDF/TXT/Image) inputs.

Extracts structured fields, persists documents to PostgreSQL, chunks content semantically,
generates Jina embeddings (jina-embeddings-v3), and indexes into ChromaDB.
"""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.models.db_models import AuditLog, Claim, ClaimDocument
from app.services.extractor import (
    _categorize_line_item,
    apply_extraction_coverage,
    extract_document_fields,
    extract_text_from_pdf_bytes,
)
from app.services.vector_store import CLAIM_DOCS_COLLECTION, KNOWLEDGE_BASE_COLLECTION, vector_store


def chunk_unstructured_text(
    text: str,
    header_prefix: str = "",
    chunk_size: int = 800,
    overlap: int = 150,
) -> list[str]:
    """Split unstructured clinical/billing/policy text into overlapping semantic chunks."""
    cleaned = text.strip()
    if not cleaned:
        return []

    paragraphs = [p.strip() for p in cleaned.split("\n\n") if p.strip()]
    chunks: list[str] = []
    current = ""

    for para in paragraphs:
        if len(para) > chunk_size:
            if current:
                chunks.append(f"{header_prefix}{current}".strip())
                current = ""
            start = 0
            while start < len(para):
                piece = para[start : start + chunk_size]
                chunks.append(f"{header_prefix}{piece}".strip())
                start += max(1, chunk_size - overlap)
        elif len(current) + len(para) + 2 <= chunk_size:
            current = f"{current}\n\n{para}".strip() if current else para
        else:
            if current:
                chunks.append(f"{header_prefix}{current}".strip())
            tail = current[-overlap:] if overlap > 0 and len(current) > overlap else ""
            current = f"{tail}\n\n{para}".strip() if tail else para

    if current:
        chunks.append(f"{header_prefix}{current}".strip())
    return chunks


def _parse_csv_bytes(file_bytes: bytes, doc_type: str) -> tuple[str, dict[str, Any], list[str]]:
    """Parse structured CSV (e.g. itemized bill or lab report table) into extracted_data + chunks."""
    text = file_bytes.decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows = [dict(r) for r in reader if any((v or "").strip() for v in r.values())]

    line_items: list[dict[str, Any]] = []
    chunk_lines: list[str] = []
    total_amt = 0.0

    for idx, row in enumerate(rows):
        norm = {k.strip().lower(): (v.strip() if isinstance(v, str) else v) for k, v in row.items() if k}
        summary = ", ".join(f"{k}: {v}" for k, v in norm.items() if v != "")
        chunk_lines.append(f"Row {idx + 1}: {summary}")

        desc = norm.get("description") or norm.get("item") or norm.get("item_name") or norm.get("service")
        amt_raw = norm.get("amount") or norm.get("total") or norm.get("price") or norm.get("charges")
        if desc and amt_raw:
            try:
                amt = float(str(amt_raw).replace(",", "").replace("INR", "").replace("Rs.", "").strip())
                qty = float(norm.get("quantity") or norm.get("qty") or 1.0)
                unit_p = float(norm.get("unit_price") or norm.get("rate") or (amt / qty if qty else amt))
                cat = norm.get("category") or _categorize_line_item(desc)
                line_items.append({
                    "description": desc,
                    "category": cat,
                    "quantity": qty,
                    "unit_price": round(unit_p, 2),
                    "amount": round(amt, 2),
                })
                total_amt += amt
            except ValueError:
                pass

    extracted: dict[str, Any] = {
        "doc_type_detected": doc_type,
        "format": "csv",
        "row_count": len(rows),
        "rows": rows,
        "warnings": [],
    }
    if line_items:
        extracted["line_items"] = line_items
        extracted["total_amount"] = round(total_amt, 2)

    raw_text = "\n".join(chunk_lines) if chunk_lines else text
    apply_extraction_coverage(extracted, doc_type)
    return raw_text, extracted, chunk_lines


def _build_structured_json_chunks(payload: dict[str, Any], header_prefix: str) -> tuple[str, list[str]]:
    """Flatten structured JSON into readable text + logical semantic chunks for ChromaDB."""
    pretty_text = json.dumps(payload, indent=2, default=str)
    chunks: list[str] = []

    top_scalars = {k: v for k, v in payload.items() if not isinstance(v, (list, dict))}
    if top_scalars:
        scalar_txt = "; ".join(f"{k}: {v}" for k, v in top_scalars.items())
        chunks.append(f"{header_prefix}Summary Fields -> {scalar_txt}")

    for k, v in payload.items():
        if isinstance(v, list) and v:
            # Group items in batches of 5 per chunk
            for i in range(0, len(v), 5):
                group = v[i : i + 5]
                body = json.dumps(group, default=str)
                chunks.append(f"{header_prefix}Section '{k}' (items {i + 1}-{i + len(group)}): {body}")
        elif isinstance(v, dict) and v:
            chunks.append(f"{header_prefix}Section '{k}': {json.dumps(v, default=str)}")

    if not chunks:
        chunks = chunk_unstructured_text(pretty_text, header_prefix=header_prefix)
    return pretty_text, chunks


def index_claim_document_to_chroma(
    claim: Claim,
    doc: ClaimDocument,
    chunks: list[str] | None = None,
    format_type: str = "unstructured",
) -> tuple[int, bool, str | None]:
    """Chunk (if not provided), embed via Jina, and upsert a ClaimDocument into ChromaDB."""
    header = f"[Claim: {claim.claim_number} | DocType: {doc.doc_type} | File: {doc.filename}] "
    final_chunks = chunks if chunks is not None else chunk_unstructured_text(
        doc.raw_text or json.dumps(doc.extracted_data or {}, default=str),
        header_prefix=header,
    )
    if not final_chunks:
        return 0, True, None

    now_iso = datetime.now(timezone.utc).isoformat()
    ids = [f"doc::{doc.id}::chunk::{i}" for i in range(len(final_chunks))]
    metadatas = [
        {
            "claim_id": claim.id,
            "claim_number": claim.claim_number,
            "document_id": doc.id,
            "doc_type": doc.doc_type,
            "filename": doc.filename,
            "format_type": format_type,
            "chunk_index": i,
            "patient_name": claim.patient_name,
            "uploaded_at": now_iso,
        }
        for i in range(len(final_chunks))
    ]
    return vector_store.upsert_chunks(CLAIM_DOCS_COLLECTION, ids, final_chunks, metadatas)


def _normalize_text_tokens(value: str) -> set[str]:
    return {tok for tok in "".join(ch if ch.isalnum() else " " for ch in value.lower()).split() if len(tok) >= 2}


def validate_document_against_claim(claim: Claim, extracted: dict[str, Any]) -> list[dict[str, Any]]:
    """Compare extracted document fields against the target claim's stored metadata."""
    checks: list[dict[str, Any]] = []

    def _compare_text(field_key: str, label: str, claim_val: str | None, doc_val: Any) -> None:
        doc_str = str(doc_val or "").strip()
        claim_str = str(claim_val or "").strip()
        if not doc_str:
            return
        if not claim_str:
            checks.append({
                "field": field_key,
                "label": label,
                "status": "INFO",
                "claim_value": None,
                "document_value": doc_str,
                "message": f"Document extracted {label.lower()} '{doc_str}' (not yet set on claim).",
            })
            return
        c_tokens = _normalize_text_tokens(claim_str)
        d_tokens = _normalize_text_tokens(doc_str)
        matched = (
            claim_str.lower() in doc_str.lower()
            or doc_str.lower() in claim_str.lower()
            or (bool(c_tokens and d_tokens) and len(c_tokens & d_tokens) / max(min(len(c_tokens), len(d_tokens)), 1) >= 0.5)
        )
        checks.append({
            "field": field_key,
            "label": label,
            "status": "MATCH" if matched else "MISMATCH",
            "claim_value": claim_str,
            "document_value": doc_str,
            "message": (
                f"{label} matches claim record."
                if matched
                else f"{label} mismatch: document shows '{doc_str}', claim has '{claim_str}'."
            ),
        })

    _compare_text("patient_name", "Patient name", claim.patient_name if claim.patient_name != "Unknown Patient" else None, extracted.get("patient_name"))
    _compare_text("hospital_name", "Hospital", claim.hospital_name, extracted.get("hospital_name"))
    _compare_text("diagnosis", "Diagnosis", claim.primary_diagnosis, extracted.get("diagnosis"))

    doc_policy = str(extracted.get("policy_number") or "").strip()
    if doc_policy:
        claim_pol = str(claim.policy_number or "").strip()
        if not claim_pol:
            checks.append({
                "field": "policy_number",
                "label": "Policy number",
                "status": "INFO",
                "claim_value": None,
                "document_value": doc_policy,
                "message": f"Document lists policy '{doc_policy}'.",
            })
        else:
            matched = doc_policy.upper() == claim_pol.upper()
            checks.append({
                "field": "policy_number",
                "label": "Policy number",
                "status": "MATCH" if matched else "MISMATCH",
                "claim_value": claim_pol,
                "document_value": doc_policy,
                "message": (
                    "Policy number matches claim record."
                    if matched
                    else f"Policy number mismatch: document has '{doc_policy}', claim has '{claim_pol}'."
                ),
            })

    for date_key, label, claim_dt in (
        ("admission_date", "Admission date", claim.admission_date),
        ("discharge_date", "Discharge date", claim.discharge_date),
    ):
        doc_dt = str(extracted.get(date_key) or "").strip()
        if doc_dt and claim_dt:
            claim_iso = str(claim_dt)
            matched = doc_dt == claim_iso
            checks.append({
                "field": date_key,
                "label": label,
                "status": "MATCH" if matched else "MISMATCH",
                "claim_value": claim_iso,
                "document_value": doc_dt,
                "message": (
                    f"{label} matches claim record ({claim_iso})."
                    if matched
                    else f"{label} mismatch: document has '{doc_dt}', claim has '{claim_iso}'."
                ),
            })

    doc_total = extracted.get("total_amount")
    if doc_total is not None and float(claim.claimed_amount or 0.0) > 0:
        try:
            doc_amt = float(doc_total)
            claim_amt = float(claim.claimed_amount)
            matched = abs(doc_amt - claim_amt) <= max(50.0, claim_amt * 0.05)
            checks.append({
                "field": "total_amount",
                "label": "Bill total",
                "status": "MATCH" if matched else "MISMATCH",
                "claim_value": f"INR {claim_amt:,.2f}",
                "document_value": f"INR {doc_amt:,.2f}",
                "message": (
                    "Document total aligns with claimed amount."
                    if matched
                    else f"Amount difference: document shows INR {doc_amt:,.2f}, claim amount is INR {claim_amt:,.2f}."
                ),
            })
        except (TypeError, ValueError):
            pass

    return checks


def build_consolidated_documents_summary(
    claim: Claim,
    docs: list[ClaimDocument],
) -> dict[str, Any]:
    """Merge extracted fields, warnings, and validations across multiple uploaded documents."""
    if not docs:
        return {}

    doc_types = sorted({d.doc_type for d in docs})
    patient_names: list[str] = []
    hospitals: list[str] = []
    policies: list[str] = []
    diagnoses: list[str] = []
    procedures: list[str] = []
    medications: list[str] = []
    lab_findings: list[str] = []
    admission_dates: list[str] = []
    discharge_dates: list[str] = []
    line_items: list[dict[str, Any]] = []
    bill_totals: list[float] = []
    warnings: list[str] = []
    mismatches: list[dict[str, Any]] = []
    matches_count = 0

    def _add_unique(target: list[str], val: Any) -> None:
        if isinstance(val, list):
            for item in val:
                _add_unique(target, item)
            return
        s = str(val or "").strip()
        if s and s.lower() not in {t.lower() for t in target}:
            target.append(s)

    for doc in docs:
        ed = doc.extracted_data or {}
        _add_unique(patient_names, ed.get("patient_name"))
        _add_unique(hospitals, ed.get("hospital_name"))
        _add_unique(policies, ed.get("policy_number"))
        _add_unique(diagnoses, ed.get("diagnosis"))
        _add_unique(procedures, ed.get("procedures"))
        _add_unique(medications, ed.get("medications"))
        _add_unique(lab_findings, ed.get("lab_findings"))
        _add_unique(admission_dates, ed.get("admission_date"))
        _add_unique(discharge_dates, ed.get("discharge_date"))
        if ed.get("line_items"):
            line_items.extend(ed["line_items"])
        if ed.get("total_amount"):
            try:
                bill_totals.append(float(ed["total_amount"]))
            except (TypeError, ValueError):
                pass
        for w in (doc.extraction_warnings or []):
            _add_unique(warnings, w)
        validations = ed.get("claim_validation") or validate_document_against_claim(claim, ed)
        for v in validations:
            if v.get("status") == "MISMATCH":
                mismatches.append({"filename": doc.filename, **v})
            elif v.get("status") == "MATCH":
                matches_count += 1

    avg_cov = round(sum(float(d.extraction_confidence or 0.0) for d in docs) / len(docs), 2)
    total_billed = round(max(bill_totals) if bill_totals else sum(float(i.get("amount", 0.0)) for i in line_items), 2)

    parts = [
        f"Consolidated summary across {len(docs)} uploaded document(s) ({', '.join(doc_types)}).",
    ]
    if patient_names:
        parts.append(f"Patient: {', '.join(patient_names)}.")
    if hospitals:
        parts.append(f"Hospital: {', '.join(hospitals)}.")
    if diagnoses:
        parts.append(f"Diagnosis: {', '.join(diagnoses)}.")
    if procedures:
        parts.append(f"Procedures: {', '.join(procedures[:5])}.")
    if total_billed > 0:
        parts.append(f"Total billed amount detected: INR {total_billed:,.2f} ({len(line_items)} line item(s)).")
    if mismatches:
        parts.append(f"{len(mismatches)} validation mismatch(es) flagged against claim {claim.claim_number}.")

    return {
        "documents_count": len(docs),
        "doc_types": doc_types,
        "patient_names": patient_names,
        "hospital_names": hospitals,
        "policy_numbers": policies,
        "admission_dates": admission_dates,
        "discharge_dates": discharge_dates,
        "diagnoses": diagnoses,
        "procedures": procedures,
        "medications": medications,
        "lab_findings": lab_findings,
        "total_billed_amount": total_billed,
        "line_items_count": len(line_items),
        "average_extraction_coverage": avg_cov,
        "matched_fields_count": matches_count,
        "validation_mismatches": mismatches,
        "warnings": warnings,
        "narrative_summary": " ".join(parts),
    }


def ingest_file_for_claim(
    db: Session,
    claim: Claim,
    filename: str,
    content_type: str,
    file_bytes: bytes,
    doc_type: str = "OTHER",
    use_llm: bool = True,
    is_handwritten_or_scanned: bool = False,
) -> tuple[ClaimDocument, dict[str, Any]]:
    """Ingest any structured (JSON/CSV) or unstructured (PDF/TXT/MD/Image) file into Postgres + ChromaDB."""
    doc_type_norm = doc_type.upper()
    lower_name = filename.lower()
    format_type = "unstructured"
    raw_text = ""
    extracted: dict[str, Any] = {}
    warnings: list[str] = []
    custom_chunks: list[str] | None = None
    header = f"[Claim: {claim.claim_number} | DocType: {doc_type_norm} | File: {filename}] "

    if content_type == "application/json" or lower_name.endswith(".json"):
        format_type = "structured"
        raw_str = file_bytes.decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw_str)
            if not isinstance(parsed, dict):
                parsed = {"records": parsed}
            raw_text, custom_chunks = _build_structured_json_chunks(parsed, header_prefix=header)
            extracted = dict(parsed)
            extracted.setdefault("doc_type_detected", doc_type_norm)
            extracted.setdefault("warnings", [])
            apply_extraction_coverage(extracted, doc_type_norm)
        except json.JSONDecodeError as exc:
            warnings.append(f"Invalid JSON structure ({exc}); parsed as unstructured text.")
            format_type = "unstructured"
            raw_text = raw_str
            extracted = extract_document_fields(raw_text, doc_type=doc_type_norm, use_llm=use_llm)

    elif content_type in ("text/csv", "application/vnd.ms-excel") or lower_name.endswith(".csv"):
        format_type = "structured"
        raw_text, extracted, row_lines = _parse_csv_bytes(file_bytes, doc_type=doc_type_norm)
        custom_chunks = [
            f"{header}" + " | ".join(row_lines[i : i + 5])
            for i in range(0, len(row_lines), 5)
        ] or chunk_unstructured_text(raw_text, header_prefix=header)

    elif content_type == "application/pdf" or lower_name.endswith(".pdf"):
        format_type = "unstructured"
        raw_text, pdf_warnings = extract_text_from_pdf_bytes(file_bytes)
        warnings.extend(pdf_warnings)
        extracted = extract_document_fields(raw_text, doc_type=doc_type_norm, use_llm=use_llm)

    elif content_type.startswith("image/") or lower_name.endswith((".png", ".jpg", ".jpeg", ".webp")):
        format_type = "unstructured"
        is_handwritten_or_scanned = True
        extracted = extract_document_fields(
            raw_text="",
            doc_type=doc_type_norm,
            use_llm=use_llm,
            image_bytes=file_bytes,
            mime_type=content_type if content_type.startswith("image/") else "image/jpeg",
        )
        raw_text = extracted.get("raw_transcription") or json.dumps(extracted, default=str)

    else:
        format_type = "unstructured"
        raw_text = file_bytes.decode("utf-8", errors="replace")
        extracted = extract_document_fields(raw_text, doc_type=doc_type_norm, use_llm=use_llm)

    extracted["claim_validation"] = validate_document_against_claim(claim, extracted)
    all_warnings = list(set(warnings + list(extracted.get("warnings", []))))
    for chk in extracted["claim_validation"]:
        if chk.get("status") == "MISMATCH":
            all_warnings.append(chk["message"])

    doc = ClaimDocument(
        claim_id=claim.id,
        doc_type=doc_type_norm,
        filename=filename,
        content_type=content_type,
        raw_text=raw_text,
        extracted_data=extracted,
        extraction_confidence=float(extracted.get("extraction_confidence", 0.75)),
        extraction_warnings=all_warnings,
        is_handwritten_or_scanned=is_handwritten_or_scanned,
    )
    db.add(doc)
    db.flush()

    # Index into ChromaDB using Jina embeddings
    chunks_indexed, used_jina, embed_err = index_claim_document_to_chroma(
        claim=claim,
        doc=doc,
        chunks=custom_chunks,
        format_type=format_type,
    )
    if embed_err:
        all_warnings.append(f"Embedding note: {embed_err}")
        doc.extraction_warnings = all_warnings

    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="HOSPITAL",
        actor_name=claim.hospital_name or "Real-Time Ingestion Desk",
        action="DOCUMENT_INGESTED_AND_INDEXED",
        previous_stage=claim.stage,
        new_stage=claim.stage,
        previous_owner=claim.current_owner,
        new_owner="INSURER_AI_COPILOT",
        rationale=(
            f"Ingested {format_type} {doc.doc_type} '{filename}' "
            f"(extraction coverage {doc.extraction_confidence:.0%}, {chunks_indexed} chunk(s) indexed in ChromaDB via {vector_store.embedder.model})."
        ),
        details={
            "document_id": doc.id,
            "format_type": format_type,
            "chunks_indexed": chunks_indexed,
            "used_jina_embeddings": used_jina,
        },
    ))
    claim.current_owner = "INSURER_AI_COPILOT"
    claim.pending_action = "Run AI Copilot evaluation on newly ingested document(s)"
    db.commit()
    db.refresh(doc)

    meta = {
        "format_type": format_type,
        "chunks_indexed": chunks_indexed,
        "used_jina_embeddings": used_jina,
        "embedding_model": vector_store.embedder.model,
        "warnings": all_warnings,
        "claim_validation": extracted.get("claim_validation", []),
    }
    return doc, meta


def ingest_structured_payload_for_claim(
    db: Session,
    claim: Claim,
    payload: dict[str, Any],
    doc_type: str = "BILL",
    source_name: str = "structured_payload.json",
) -> tuple[ClaimDocument, dict[str, Any]]:
    """Directly ingest a structured JSON dictionary into Postgres + ChromaDB."""
    raw_bytes = json.dumps(payload, default=str).encode("utf-8")
    return ingest_file_for_claim(
        db=db,
        claim=claim,
        filename=source_name,
        content_type="application/json",
        file_bytes=raw_bytes,
        doc_type=doc_type,
        use_llm=False,
    )


def ingest_knowledge_base_file(
    filename: str,
    content_type: str,
    file_bytes: bytes,
    category: str = "POLICY_DOCUMENT",
) -> dict[str, Any]:
    """Ingest a policy document or clinical guideline file directly into ChromaDB policy_knowledge_base."""
    lower_name = filename.lower()
    format_type = "unstructured"
    header = f"[KB Category: {category.upper()} | Source: {filename}] "

    if content_type == "application/json" or lower_name.endswith(".json"):
        format_type = "structured"
        parsed = json.loads(file_bytes.decode("utf-8", errors="replace"))
        if not isinstance(parsed, dict):
            parsed = {"records": parsed}
        _, chunks = _build_structured_json_chunks(parsed, header_prefix=header)
    elif content_type == "text/csv" or lower_name.endswith(".csv"):
        format_type = "structured"
        raw_text, _, row_lines = _parse_csv_bytes(file_bytes, doc_type=category)
        chunks = [f"{header}" + " | ".join(row_lines[i : i + 5]) for i in range(0, len(row_lines), 5)] or chunk_unstructured_text(raw_text, header_prefix=header)
    elif content_type == "application/pdf" or lower_name.endswith(".pdf"):
        raw_text, _ = extract_text_from_pdf_bytes(file_bytes)
        chunks = chunk_unstructured_text(raw_text, header_prefix=header)
    else:
        raw_text = file_bytes.decode("utf-8", errors="replace")
        chunks = chunk_unstructured_text(raw_text, header_prefix=header)

    now_iso = datetime.now(timezone.utc).isoformat()
    safe_source = filename.replace(" ", "_")
    ids = [f"kb::{category.upper()}::{safe_source}::{i}" for i in range(len(chunks))]
    metadatas = [
        {
            "category": category.upper(),
            "source_name": filename,
            "format_type": format_type,
            "chunk_index": i,
            "uploaded_at": now_iso,
        }
        for i in range(len(chunks))
    ]
    count, used_jina, _ = vector_store.upsert_chunks(KNOWLEDGE_BASE_COLLECTION, ids, chunks, metadatas)
    return {
        "collection": KNOWLEDGE_BASE_COLLECTION,
        "source_name": filename,
        "category": category.upper(),
        "format_type": format_type,
        "chunks_indexed": count,
        "used_jina_embeddings": used_jina,
        "embedding_model": vector_store.embedder.model,
    }
