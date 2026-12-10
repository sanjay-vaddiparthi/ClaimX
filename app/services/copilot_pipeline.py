"""End-to-end AI Copilot orchestration pipeline for cashless claims & discharge."""

from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.llm import llm_client
from app.models.db_models import (
    AuditLog,
    Claim,
    ClaimDocument,
    ClinicalGuideline,
    PolicyTemplate,
    TariffBenchmark,
)
from app.services.billing_auditor import audit_billing_and_documents
from app.services.clinical_validator import validate_clinical_necessity_and_los
from app.services.policy_engine import evaluate_policy_coverage

settings = get_settings()

LANGUAGE_NAMES = {
    "en": "English",
    "hi": "Hindi",
    "ta": "Tamil",
    "te": "Telugu",
    "kn": "Kannada",
    "mr": "Marathi",
    "bn": "Bengali",
    "as": "Assamese",
    "gu": "Gujarati",
    "ml": "Malayalam",
    "or": "Odia",
    "pa": "Punjabi",
    "ur": "Urdu",
    "ne": "Nepali",
    "sd": "Sindhi",
}


def _parse_iso_date(val: Any) -> date | None:
    if isinstance(val, date):
        return val
    if isinstance(val, str) and val:
        try:
            return date.fromisoformat(val[:10])
        except ValueError:
            return None
    return None


def _sync_claim_fields_from_documents(claim: Claim, documents: list[ClaimDocument]) -> dict[str, Any]:
    """Consolidate extracted metadata from uploaded documents into the Claim record."""
    merged: dict[str, Any] = {
        "patient_name": claim.patient_name if claim.patient_name != "Unknown Patient" else None,
        "patient_age": claim.patient_age,
        "patient_gender": claim.patient_gender,
        "policy_number": claim.policy_number,
        "hospital_name": claim.hospital_name,
        "admission_date": claim.admission_date.isoformat() if claim.admission_date else None,
        "discharge_date": claim.discharge_date.isoformat() if claim.discharge_date else None,
        "diagnosis": claim.primary_diagnosis,
        "icd_code": claim.icd_code,
        "procedures": list(claim.procedures or []),
        "medications": [],
        "lab_findings": [],
        "line_items": [],
        "total_amount": claim.claimed_amount or 0.0,
    }

    for doc in documents:
        ed = doc.extracted_data or {}
        for field in ("patient_name", "patient_age", "patient_gender", "policy_number", "hospital_name", "diagnosis", "icd_code"):
            if not merged.get(field) and ed.get(field):
                merged[field] = ed[field]
        if not merged["admission_date"] and ed.get("admission_date"):
            merged["admission_date"] = ed["admission_date"]
        if not merged["discharge_date"] and ed.get("discharge_date"):
            merged["discharge_date"] = ed["discharge_date"]
        if ed.get("icu_days") and (claim.icu_days or 0) == 0:
            claim.icu_days = int(ed["icu_days"])
        for p in ed.get("procedures", []) or []:
            if p and p not in merged["procedures"]:
                merged["procedures"].append(p)
        for m in ed.get("medications", []) or []:
            if m and m not in merged["medications"]:
                merged["medications"].append(m)
        for lf in ed.get("lab_findings", []) or []:
            if lf and lf not in merged["lab_findings"]:
                merged["lab_findings"].append(lf)
        if ed.get("line_items"):
            merged["line_items"].extend(ed["line_items"])
        if (not claim.claimed_amount or claim.claimed_amount <= 0) and ed.get("total_amount"):
            merged["total_amount"] = max(float(merged["total_amount"] or 0.0), float(ed["total_amount"]))

    # Update Claim attributes
    if merged["patient_name"]:
        claim.patient_name = merged["patient_name"]
    if merged["patient_age"]:
        claim.patient_age = int(merged["patient_age"])
    if merged["patient_gender"]:
        claim.patient_gender = merged["patient_gender"]
    if merged["policy_number"]:
        claim.policy_number = merged["policy_number"]
    if merged["hospital_name"]:
        claim.hospital_name = merged["hospital_name"]
    if not claim.admission_date and merged["admission_date"]:
        claim.admission_date = _parse_iso_date(merged["admission_date"])
    if not claim.discharge_date and merged["discharge_date"]:
        claim.discharge_date = _parse_iso_date(merged["discharge_date"])
    if claim.admission_date and claim.discharge_date:
        claim.length_of_stay_days = max(1, (claim.discharge_date - claim.admission_date).days)
    if merged["diagnosis"]:
        claim.primary_diagnosis = merged["diagnosis"]
    if merged["icd_code"]:
        claim.icd_code = merged["icd_code"]
    if merged["procedures"]:
        claim.procedures = merged["procedures"]
    if merged["total_amount"] and (not claim.claimed_amount or claim.claimed_amount <= 0):
        claim.claimed_amount = float(merged["total_amount"])

    return merged


def _check_document_completeness(
    claim: Claim,
    documents: list[ClaimDocument],
    clinical_missing: list[str],
) -> tuple[float, list[str]]:
    """Evaluate packet completeness against claim_type requirements."""
    doc_types = {d.doc_type for d in documents}
    missing: list[str] = []

    if not claim.policy_number and "POLICY" not in doc_types:
        missing.append("Policy Number or Policy Schedule Copy")

    if claim.claim_type in ("DISCHARGE", "SETTLEMENT"):
        checks = [
            ("DISCHARGE_SUMMARY" in doc_types, "Signed Discharge Summary"),
            ("BILL" in doc_types, "Itemized Final Hospital Bill"),
            (bool(claim.primary_diagnosis), "Confirmed Primary Diagnosis / ICD Code"),
        ]
    else:  # PRE_AUTH
        checks = [
            (bool(doc_types & {"PRE_AUTH_FORM", "PRESCRIPTION", "DISCHARGE_SUMMARY"}), "Pre-Authorization Form or Treating Doctor Prescription"),
            (bool(doc_types & {"LAB_REPORT", "DISCHARGE_SUMMARY"}) or bool(claim.primary_diagnosis), "Initial Clinical Notes / Diagnostic Report"),
            (claim.claimed_amount > 0 or "BILL" in doc_types, "Estimated Treatment Cost / Tariff Estimate"),
        ]

    passed = sum(1 for ok, _ in checks if ok)
    for ok, label in checks:
        if not ok:
            missing.append(label)

    # Include missing clinical guideline evidence if not already covered
    for ce in clinical_missing:
        if ce not in missing:
            missing.append(ce)

    total_reqs = len(checks) + len(clinical_missing) + 1  # +1 for policy
    policy_ok = 1 if (claim.policy_number or "POLICY" in doc_types) else 0
    score = (passed + policy_ok) / max(total_reqs, 1)
    return round(min(1.0, max(0.0, score)), 2), missing


def _build_plain_language_update(
    claim: Claim,
    policy_res: dict[str, Any],
    clinical_res: dict[str, Any],
    billing_res: dict[str, Any],
    missing_docs: list[str],
    language: str,
    use_llm: bool,
) -> tuple[str, dict[str, str]]:
    """Create a plain-language patient summary and optionally localize it."""
    deduction_reasons = []
    for chk in policy_res.get("checks", []):
        if chk.get("financial_deduction", 0) > 0:
            deduction_reasons.append(f"{chk['check_name']} ({chk['clause_id']}): -INR {chk['financial_deduction']:,.0f}")
    for anom in billing_res.get("anomalies", []):
        if anom.get("deduction", 0) > 0:
            deduction_reasons.append(f"{anom['type'].replace('_', ' ').title()}: -INR {anom['deduction']:,.0f}")

    missing_txt = f" Missing items needed: {', '.join(missing_docs)}." if missing_docs else " All required documents are on file."
    ded_txt = f" Estimated non-payable/deducted items: {'; '.join(deduction_reasons)}." if deduction_reasons else ""

    english_summary = (
        f"Claim {claim.claim_number} for {claim.patient_name} is currently at stage '{claim.stage}' "
        f"(held by {claim.current_owner.replace('_', ' ').title()}). "
        f"Pending action: {claim.pending_action}. "
        f"Out of INR {claim.claimed_amount:,.0f} claimed, estimated covered amount is INR {claim.eligible_amount:,.0f} "
        f"and estimated patient payable is INR {claim.patient_payable_amount:,.0f}."
        f"{missing_txt}{ded_txt}"
    )

    localized: dict[str, str] = {"en": english_summary}

    if use_llm and llm_client.is_configured:
        lang_name = LANGUAGE_NAMES.get(language, "English")
        prompt = (
            f"Rewrite this medical insurance claim status update clearly and empathetically in {lang_name} "
            f"for the patient/family in 3-4 concise sentences. Keep exact INR numbers accurate:\n\n{english_summary}"
        )
        translated, used_llm, _ = llm_client.invoke_text(
            system_prompt="You are a helpful hospital cashless desk patient communication assistant.",
            user_prompt=prompt,
            fallback=english_summary,
        )
        if used_llm and translated:
            if language == "en":
                english_summary = translated
            localized[language] = translated

    return english_summary, localized


def run_copilot_evaluation(
    db: Session,
    claim: Claim,
    use_llm: bool = True,
    target_language: str | None = None,
) -> Claim:
    """Execute the full AI Copilot pipeline on a claim, update its journey state, and log an immutable audit record."""
    prev_stage = claim.stage
    prev_owner = claim.current_owner

    documents = db.query(ClaimDocument).filter(ClaimDocument.claim_id == claim.id).all()
    extracted_summary = _sync_claim_fields_from_documents(claim, documents)

    # Fetch reference data (or synthesize ephemeral PolicyTemplate from an uploaded POLICY document)
    policy = None
    policy_inactive = False
    if claim.policy_number:
        registered_policy = db.query(PolicyTemplate).filter(
            PolicyTemplate.policy_number == claim.policy_number
        ).first()
        if registered_policy:
            if registered_policy.is_active:
                policy = registered_policy
            else:
                policy_inactive = True
    if policy is None and not policy_inactive:
        policy_doc = next((d for d in documents if d.doc_type == "POLICY"), None)
        if policy_doc and policy_doc.extracted_data:
            ped = policy_doc.extracted_data
            start_dt = _parse_iso_date(ped.get("policy_start_date")) or date(2025, 1, 1)
            end_dt = _parse_iso_date(ped.get("policy_end_date")) or date(2027, 12, 31)
            si = float(ped.get("sum_insured") or 500000.0)
            rr_cap = float(ped.get("room_rent_daily_cap") or 5000.0)
            policy = PolicyTemplate(
                policy_number=claim.policy_number or ped.get("policy_number") or "UPLOADED-POLICY",
                insurer_name=ped.get("insurer_name") or "Uploaded Policy Document",
                plan_name=ped.get("plan_name") or "Extracted Policy Schedule",
                holder_name=claim.patient_name,
                policy_start_date=start_dt,
                policy_end_date=end_dt,
                sum_insured=si,
                available_balance=si,
                room_rent_daily_cap=rr_cap,
                icu_daily_cap=rr_cap * 2.0,
                copay_pct=float(ped.get("copay_pct") or 0.0),
                initial_waiting_days=30,
                ped_waiting_days=1095,
                declared_peds=[],
                specific_waiting_periods={},
                sub_limits=[],
                exclusions=[],
                network_hospitals=[{"hospital_name": claim.hospital_name}] if claim.hospital_name else [],
                clauses={
                    "CL-2.1": {"title": "Inpatient Hospitalization (Extracted Policy)", "text": f"Sum Insured INR {si:,.0f} active from {start_dt} to {end_dt}."},
                    "CL-3.1": {"title": "30-Day Initial Waiting Period", "text": "Standard 30-day initial waiting period applies."},
                    "CL-4.1": {"title": "Room Rent Cap (Extracted Policy)", "text": f"Room rent capped at INR {rr_cap:,.0f}/day."},
                    "CL-5.1": {"title": "Network Verification", "text": "Cashless coverage subject to network hospital eligibility."},
                    "CL-6.12": {"title": "Non-Medical Expenses Exclusion", "text": "IRDAI List I non-medical consumables are non-payable."},
                },
            )
    guidelines = db.query(ClinicalGuideline).all()
    tariffs = db.query(TariffBenchmark).all()
    other_claims = db.query(Claim).filter(Claim.id != claim.id).all()

    line_items = extracted_summary.get("line_items", [])

    # 1. Policy Coverage Check
    policy_res = evaluate_policy_coverage(claim, policy, line_items, policy_inactive=policy_inactive)

    # 2. Clinical Necessity & LOS Check
    clinical_res = validate_clinical_necessity_and_los(claim, documents, guidelines, use_llm=use_llm)

    # 3. Billing Audit & Cross-Document Verification
    billing_res = audit_billing_and_documents(claim, documents, tariffs, other_claims)

    # 4. Completeness Check
    completeness_score, missing_docs = _check_document_completeness(
        claim, documents, clinical_res.get("missing_clinical_evidence", [])
    )

    # 5. Financial Calculation
    claimed_amt = float(claim.claimed_amount or billing_res.get("claimed_amount", 0.0) or 0.0)
    claim.claimed_amount = round(claimed_amt, 2)

    policy_ded = float(policy_res.get("policy_deductions", 0.0))
    billing_ded = float(billing_res.get("billing_deductions", 0.0))
    total_deductions = min(claimed_amt, round(policy_ded + billing_ded, 2))
    eligible_before_copay = max(0.0, claimed_amt - total_deductions)
    copay_pct = float(policy_res.get("copay_pct", 0.0))
    copay_amt = round(eligible_before_copay * (copay_pct / 100.0), 2)
    available_bal = float(policy_res.get("available_balance", claimed_amt) or claimed_amt)

    eligible_amt = round(min(available_bal, max(0.0, eligible_before_copay - copay_amt)), 2)
    patient_owed = round(max(0.0, claimed_amt - eligible_amt), 2)

    claim.eligible_amount = eligible_amt
    claim.deducted_amount = round(claimed_amt - eligible_amt, 2)
    claim.patient_payable_amount = patient_owed

    # 6. Citations & Ambiguity / Risk Assessment
    citations = list(policy_res.get("citations", []))
    if clinical_res.get("guideline_matched"):
        citations.append({
            "source": clinical_res.get("guideline_source"),
            "clause_id": clinical_res.get("guideline_clause"),
            "title": clinical_res.get("condition_name"),
            "text": clinical_res.get("reasoning"),
        })

    ambiguity_reasons: list[str] = []
    has_hard_exclusion = any(c["status"] == "EXCLUDED" for c in policy_res.get("checks", []))
    needs_policy_review = any(c["status"] == "NEEDS_REVIEW" for c in policy_res.get("checks", []))
    high_anomalies = [a for a in billing_res.get("anomalies", []) if a.get("severity") in ("HIGH", "CRITICAL")]
    high_mismatches = [m for m in billing_res.get("cross_document_mismatches", []) if m.get("severity") == "HIGH"]

    if needs_policy_review:
        for c in policy_res["checks"]:
            if c["status"] == "NEEDS_REVIEW":
                ambiguity_reasons.append(f"{c['check_name']} ({c['clause_id']}): {c['reasoning']}")
    if clinical_res.get("los_status") == "EXCESSIVE" or clinical_res.get("icu_status") == "UNJUSTIFIED_ICU":
        ambiguity_reasons.append(f"Clinical/LOS variance ({clinical_res.get('guideline_clause')}): {clinical_res.get('reasoning')}")
    if high_anomalies:
        for a in high_anomalies:
            ambiguity_reasons.append(f"Billing anomaly: {a['reason']}")
    if high_mismatches:
        for m in high_mismatches:
            ambiguity_reasons.append(f"Document mismatch: {m['reason']}")
    if billing_res.get("fraud_risk_level") in ("HIGH", "CRITICAL"):
        for sig in billing_res.get("fraud_signals", []):
            if sig.get("severity") in ("HIGH", "CRITICAL"):
                ambiguity_reasons.append(f"Fraud/duplicate alert ({sig['type']}): {sig['reason']}")
    if claimed_amt >= settings.HIGH_VALUE_CLAIM_THRESHOLD:
        ambiguity_reasons.append(f"High-value claim (INR {claimed_amt:,.0f} >= INR {settings.HIGH_VALUE_CLAIM_THRESHOLD:,.0f}) requires mandatory human sign-off.")

    doc_conf = (
        sum(d.extraction_confidence for d in documents) / len(documents)
        if documents
        else 0.60
    )
    raw_conf = (
        0.35 * float(policy_res.get("confidence", 0.7))
        + 0.30 * float(clinical_res.get("confidence", 0.7))
        + 0.20 * completeness_score
        + 0.15 * doc_conf
    )
    if high_anomalies or high_mismatches:
        raw_conf -= 0.12 * min(2, len(high_anomalies) + len(high_mismatches))
    confidence_score = round(min(0.99, max(0.25, raw_conf)), 2)

    # 7. Decision & Stakeholder Routing (HITL before final submission)
    now = datetime.now(timezone.utc)
    if has_hard_exclusion:
        claim.overall_decision = "REJECT_RECOMMENDED"
        claim.stage = "HUMAN_REVIEW"
        claim.current_owner = "CLAIMS_REVIEWER"
        claim.pending_action = "Human reviewer sign-off required before issuing policy exclusion rejection"
        claim.delay_reason = "Hard policy exclusion triggered; routed for mandatory human confirmation."
        claim.priority = "HIGH"
    elif ambiguity_reasons or confidence_score < settings.HUMAN_REVIEW_CONFIDENCE_THRESHOLD:
        claim.overall_decision = "NEEDS_HUMAN_REVIEW"
        claim.stage = "HUMAN_REVIEW"
        claim.current_owner = "CLAIMS_REVIEWER"
        claim.pending_action = "Claims reviewer adjudication required for flagged policy/clinical/billing ambiguities"
        claim.delay_reason = ambiguity_reasons[0] if ambiguity_reasons else "AI confidence below auto-decision threshold."
        claim.priority = "URGENT" if high_anomalies else "HIGH"
    elif missing_docs or completeness_score < 0.75:
        claim.overall_decision = "QUERY_RECOMMENDED"
        claim.stage = "QUERY_RAISED"
        claim.current_owner = "HOSPITAL_DESK"
        claim.pending_action = f"Hospital desk to upload missing documents: {', '.join(missing_docs)}"
        claim.delay_reason = f"Incomplete claim packet ({len(missing_docs)} required item(s) missing)."
    else:
        claim.overall_decision = (
            "PARTIAL_APPROVE_RECOMMENDED" if claim.deducted_amount > 0 else "APPROVE_RECOMMENDED"
        )
        claim.stage = "HUMAN_REVIEW"
        claim.current_owner = "CLAIMS_REVIEWER"
        claim.pending_action = "Human reviewer must record the final claim decision"
        claim.delay_reason = "Awaiting a human reviewer decision."

    claim.approved_amount = 0.0
    claim.reviewer_decision = None
    claim.reviewer_notes = None
    claim.reviewed_by = None
    claim.reviewed_at = None

    claim.confidence_score = confidence_score
    claim.completeness_score = completeness_score
    claim.missing_documents = missing_docs
    claim.extracted_summary = extracted_summary
    claim.coverage_checks = policy_res.get("checks", [])
    claim.clinical_validation = clinical_res
    claim.billing_audit = billing_res
    claim.citations = citations
    claim.ambiguity_reasons = ambiguity_reasons
    claim.sla_deadline = now + timedelta(hours=2 if claim.priority in ("HIGH", "URGENT") else 6)

    lang = target_language or claim.preferred_language or "en"
    plain_en, localized = _build_plain_language_update(
        claim, policy_res, clinical_res, billing_res, missing_docs, lang, use_llm=use_llm
    )
    claim.patient_plain_summary = plain_en
    existing_loc = dict(claim.patient_summary_localized or {})
    existing_loc.update(localized)
    claim.patient_summary_localized = existing_loc

    # 8. Record Immutable Audit Log
    db.add(AuditLog(
        claim_id=claim.id,
        actor_type="AI_COPILOT",
        actor_name="Claims Copilot v1 (Gemini + Rule Engine)",
        action="AI_EVALUATION_COMPLETED",
        previous_stage=prev_stage,
        new_stage=claim.stage,
        previous_owner=prev_owner,
        new_owner=claim.current_owner,
        rationale=(
            f"Decision={claim.overall_decision}, Confidence={confidence_score:.2f}, Completeness={completeness_score:.2f}, "
            f"Eligible=INR {eligible_amt:,.2f}, PatientPayable=INR {patient_owed:,.2f}."
        ),
        details={
            "missing_documents": missing_docs,
            "ambiguity_count": len(ambiguity_reasons),
            "anomalies_count": len(billing_res.get("anomalies", [])),
            "used_llm": use_llm and llm_client.is_configured,
        },
    ))
    db.commit()
    db.refresh(claim)

    from app.services.notification_service import notify_claim_stakeholders

    is_query = claim.stage == "QUERY_RAISED"
    notify_claim_stakeholders(
        db,
        claim,
        title=(
            f"Action Needed on {claim.claim_number}"
            if is_query
            else f"Ready for Review: {claim.claim_number}"
        ),
        message=claim.pending_action,
        category="QUERY" if is_query else "STAGE_CHANGE",
        include_patient=is_query,
        include_hospital=is_query,
        include_reviewers=not is_query,
        send_email=is_query,
    )
    return claim
