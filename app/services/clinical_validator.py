"""Medical necessity & length-of-stay (LOS) validator against clinical guidelines."""

from typing import Any

from app.core.llm import llm_client
from app.models.db_models import Claim, ClaimDocument, ClinicalGuideline


def _match_guideline(claim: Claim, guidelines: list[ClinicalGuideline]) -> ClinicalGuideline | None:
    """Match claim ICD code or diagnosis/procedures against clinical guideline table."""
    icd = (claim.icd_code or "").upper()
    clinical_text = f"{claim.primary_diagnosis or ''} {' '.join(claim.procedures or [])}".lower()

    for g in guidelines:
        if icd and icd.startswith(g.condition_code.upper()):
            return g
    for g in guidelines:
        if any(kw.lower() in clinical_text for kw in (g.keywords or [])):
            return g
    return None


def validate_clinical_necessity_and_los(
    claim: Claim,
    documents: list[ClaimDocument],
    guidelines: list[ClinicalGuideline],
    use_llm: bool = True,
) -> dict[str, Any]:
    """Validate inpatient medical necessity, length of stay (LOS), ICU justification, and diagnostic evidence."""
    guideline = _match_guideline(claim, guidelines)
    all_doc_text = "\n".join(d.raw_text or "" for d in documents).lower()
    los = claim.length_of_stay_days
    if los is None and claim.admission_date and claim.discharge_date:
        los = max(1, (claim.discharge_date - claim.admission_date).days)

    if not guideline:
        # Fallback to LLM clinical necessity assessment if no local guideline matched
        llm_assess = {}
        used_llm = False
        if use_llm and llm_client.is_configured:
            llm_assess, used_llm, _ = llm_client.invoke_json(
                system_prompt=(
                    "You are a medical auditor evaluating inpatient necessity and length of stay. "
                    "Return JSON: {\"medically_necessary\": bool, \"los_status\": \"APPROPRIATE|EXCESSIVE|NEEDS_REVIEW\", "
                    "\"expected_los_range\": string, \"reasoning\": string, \"confidence\": float}"
                ),
                user_prompt=(
                    f"Diagnosis: {claim.primary_diagnosis}, ICD: {claim.icd_code}, "
                    f"Procedures: {claim.procedures}, LOS: {los} days, ICU: {claim.icu_days} days.\n"
                    f"Clinical text snippet:\n{all_doc_text[:2500]}"
                ),
                fallback={},
            )
        return {
            "guideline_matched": False,
            "guideline_source": "AI Clinical Audit (No Exact Table Match)",
            "guideline_clause": "N/A",
            "medical_necessity_status": "NEEDS_REVIEW" if not llm_assess.get("medically_necessary") else "APPROPRIATE",
            "los_days": los,
            "expected_los_range": llm_assess.get("expected_los_range", "Unknown"),
            "los_status": llm_assess.get("los_status", "NEEDS_REVIEW"),
            "icu_status": "APPROPRIATE" if (claim.icu_days or 0) == 0 else "NEEDS_REVIEW",
            "missing_clinical_evidence": [],
            "reasoning": llm_assess.get("reasoning", "No matching clinical guideline entry in table; routed for medical officer review."),
            "confidence": float(llm_assess.get("confidence", 0.65)),
            "used_llm": used_llm,
        }

    # Check LOS against guideline bounds
    los_status = "APPROPRIATE"
    los_notes = []
    if los is not None:
        if los > guideline.expected_los_max_days:
            los_status = "EXCESSIVE"
            los_notes.append(
                f"Actual LOS ({los} days) exceeds guideline max ({guideline.expected_los_max_days} days; typical {guideline.expected_los_typical_days} days) without documented complication."
            )
        elif los < guideline.expected_los_min_days:
            los_status = "SHORT_STAY_CHECK"
            los_notes.append(
                f"Actual LOS ({los} days) is below typical inpatient threshold ({guideline.expected_los_min_days} days); verify 24-hour hospitalization necessity."
            )
        else:
            los_notes.append(
                f"Actual LOS ({los} days) aligns with {guideline.guideline_source} range ({guideline.expected_los_min_days}-{guideline.expected_los_max_days} days)."
            )
    else:
        los_status = "UNKNOWN"
        los_notes.append("Length of stay not yet finalized (pre-authorization or missing discharge date).")

    # Check ICU days
    icu_status = "APPROPRIATE"
    if (claim.icu_days or 0) > guideline.max_icu_days:
        icu_status = "UNJUSTIFIED_ICU"
        los_notes.append(
            f"Claimed ICU stay ({claim.icu_days} days) exceeds guideline ICU allowance ({guideline.max_icu_days} days)."
        )

    # Check required diagnostic evidence presence
    missing_evidence = []
    doc_types_present = {d.doc_type for d in documents}
    for req in (guideline.required_evidence or []):
        req_l = req.lower()
        tokens = [t.strip().lower() for t in req.replace("/", " ").split() if len(t.strip()) >= 3]
        if "surgical" in req_l or "operative" in req_l:
            tokens.extend(["procedure", "surgery", "operative", "laparoscopic", "under ga"])
        found = any(tok in all_doc_text for tok in tokens)
        if not found and not ("discharge summary" in req_l and "DISCHARGE_SUMMARY" in doc_types_present):
            missing_evidence.append(req)

    necessity_status = "APPROPRIATE"
    confidence = 0.90
    if missing_evidence:
        necessity_status = "EVIDENCE_INCOMPLETE"
        confidence -= 0.15
    if los_status == "EXCESSIVE" or icu_status == "UNJUSTIFIED_ICU":
        necessity_status = "NEEDS_REVIEW"
        confidence -= 0.15

    # Optional LLM clinical cross-check
    llm_note = ""
    used_llm = False
    if use_llm and llm_client.is_configured and all_doc_text.strip():
        llm_res, used_llm, _ = llm_client.invoke_json(
            system_prompt=(
                "You are a clinical utilization reviewer. Briefly verify whether the clinical notes support inpatient necessity "
                "and the claimed length of stay against the guideline. Return JSON: {\"clinical_alignment\": \"ALIGNED|CONCERN\", \"note\": string}"
            ),
            user_prompt=(
                f"Guideline: {guideline.condition_name} ({guideline.guideline_clause}), Expected LOS: {guideline.expected_los_min_days}-{guideline.expected_los_max_days}d.\n"
                f"Claimed LOS: {los}d, ICU: {claim.icu_days}d.\n"
                f"Notes:\n{all_doc_text[:2500]}"
            ),
            fallback={},
        )
        if llm_res.get("note"):
            llm_note = f" AI Clinical Review: {llm_res['note']}"
            if llm_res.get("clinical_alignment") == "CONCERN" and necessity_status == "APPROPRIATE":
                necessity_status = "NEEDS_REVIEW"
                confidence = min(confidence, 0.72)

    return {
        "guideline_matched": True,
        "condition_code": guideline.condition_code,
        "condition_name": guideline.condition_name,
        "guideline_source": guideline.guideline_source,
        "guideline_clause": guideline.guideline_clause,
        "medical_necessity_status": necessity_status,
        "los_days": los,
        "expected_los_range": f"{guideline.expected_los_min_days}-{guideline.expected_los_max_days} days (typical {guideline.expected_los_typical_days})",
        "los_status": los_status,
        "icu_days": claim.icu_days or 0,
        "max_guideline_icu_days": guideline.max_icu_days,
        "icu_status": icu_status,
        "inpatient_criteria": guideline.inpatient_necessity_criteria,
        "missing_clinical_evidence": missing_evidence,
        "reasoning": " ".join(los_notes) + llm_note,
        "confidence": round(max(0.35, confidence), 2),
        "used_llm": used_llm,
    }
