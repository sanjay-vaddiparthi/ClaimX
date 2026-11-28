"""Billing audit engine: detects inflated charges, duplicate line items, duplicate claims, and cross-document mismatches."""

from collections import Counter
from typing import Any

from app.core.config import get_settings
from app.models.db_models import Claim, ClaimDocument, TariffBenchmark

settings = get_settings()


def _match_tariff(description: str, category: str, tariffs: list[TariffBenchmark]) -> TariffBenchmark | None:
    desc_l = description.lower()
    for t in tariffs:
        if any(kw.lower() in desc_l for kw in (t.keywords or [])):
            return t
    for t in tariffs:
        if t.category == category:
            return t
    return None


def audit_billing_and_documents(
    claim: Claim,
    documents: list[ClaimDocument],
    tariffs: list[TariffBenchmark],
    existing_claims: list[Claim],
) -> dict[str, Any]:
    """Run comprehensive billing audit and cross-document consistency verification."""
    line_items: list[dict[str, Any]] = []
    bill_totals: list[float] = []

    for doc in documents:
        ed = doc.extracted_data or {}
        if doc.doc_type == "BILL" or ed.get("line_items"):
            for item in ed.get("line_items", []):
                line_items.append(item)
            if ed.get("total_amount"):
                bill_totals.append(float(ed["total_amount"]))

    claimed_amount = claim.claimed_amount or (max(bill_totals) if bill_totals else 0.0)

    anomalies: list[dict[str, Any]] = []
    mismatches: list[dict[str, Any]] = []
    billing_deductions = 0.0

    # 1. Duplicate line items within the same bill
    seen_signatures: Counter[tuple[str, float]] = Counter()
    for idx, item in enumerate(line_items):
        sig = (item.get("description", "").strip().lower(), round(float(item.get("amount", 0.0)), 2))
        seen_signatures[sig] += 1
        if seen_signatures[sig] > 1 and sig[1] > 0:
            billing_deductions += sig[1]
            anomalies.append({
                "type": "DUPLICATE_LINE_ITEM",
                "severity": "HIGH",
                "item": item.get("description"),
                "amount": sig[1],
                "deduction": sig[1],
                "reason": f"Duplicate charge detected for '{item.get('description')}' (INR {sig[1]:,.2f}) at line #{idx + 1}.",
            })

    # 2. Inflated charges against tariff benchmarks
    for item in line_items:
        desc = item.get("description", "")
        cat = item.get("category", "other")
        qty = float(item.get("quantity", 1.0) or 1.0)
        amt = float(item.get("amount", 0.0))
        unit_rate = float(item.get("unit_price", amt / qty if qty else amt))

        tariff = _match_tariff(desc, cat, tariffs)
        if not tariff:
            continue
        if tariff.unit == "non_payable":
            # Handled in policy engine CL-6.12, note in audit without double-deducting
            anomalies.append({
                "type": "NON_MEDICAL_CONSUMABLE",
                "severity": "MEDIUM",
                "item": desc,
                "amount": amt,
                "deduction": 0.0,  # Deducted under policy CL-6.12
                "reason": f"'{desc}' classified as non-payable item per IRDAI List I (deducted under policy exclusion CL-6.12).",
            })
            continue

        # Compare rate
        compare_val = unit_rate if tariff.unit in ("per_day", "per_visit") else amt
        max_allowed = tariff.max_allowed_rate
        if max_allowed > 0 and compare_val > max_allowed * (1.0 + settings.INFLATION_ALERT_PCT):
            excess = round((compare_val - max_allowed) * (qty if tariff.unit in ("per_day", "per_visit") else 1.0), 2)
            inflation_pct = round(((compare_val - tariff.standard_rate) / max(tariff.standard_rate, 1.0)) * 100, 1)
            billing_deductions += excess
            anomalies.append({
                "type": "INFLATED_CHARGE",
                "severity": "HIGH",
                "item": desc,
                "billed_amount": amt,
                "benchmark_max": max_allowed,
                "inflation_pct": inflation_pct,
                "deduction": excess,
                "reason": f"'{desc}' billed at INR {compare_val:,.0f} ({inflation_pct}% above standard INR {tariff.standard_rate:,.0f}, max allowed INR {max_allowed:,.0f}).",
            })

    # 3. Duplicate Claim Detection across existing claims
    for other in existing_claims:
        if other.id == claim.id:
            continue
        same_patient = (other.patient_name or "").strip().lower() == (claim.patient_name or "").strip().lower()
        same_policy = (other.policy_number or "").strip().lower() == (claim.policy_number or "").strip().lower()
        same_doa = other.admission_date and claim.admission_date and other.admission_date == claim.admission_date
        if same_patient and same_policy and same_doa:
            anomalies.append({
                "type": "DUPLICATE_CLAIM_SUBMISSION",
                "severity": "CRITICAL",
                "related_claim_number": other.claim_number,
                "deduction": 0.0,
                "reason": f"Potential duplicate claim: matches existing claim {other.claim_number} for same patient, policy, and admission date ({claim.admission_date}).",
            })

    # 4. Cross-document mismatch checks
    # 4a. Bill sum vs stated total
    if line_items and claimed_amount > 0:
        line_sum = round(sum(float(i.get("amount", 0.0)) for i in line_items), 2)
        if abs(line_sum - claimed_amount) > 50.0:
            mismatches.append({
                "type": "BILL_TOTAL_MISMATCH",
                "severity": "MEDIUM",
                "reason": f"Sum of itemized charges (INR {line_sum:,.2f}) differs from claimed total (INR {claimed_amount:,.2f}).",
            })

    # 4b. Patient name / dates mismatch across documents
    doc_names = {
        (d.extracted_data or {}).get("patient_name", "").strip().lower()
        for d in documents
        if (d.extracted_data or {}).get("patient_name")
    }
    if len(doc_names) > 1:
        mismatches.append({
            "type": "PATIENT_NAME_MISMATCH",
            "severity": "HIGH",
            "reason": f"Conflicting patient names found across uploaded documents: {', '.join(sorted(doc_names))}.",
        })

    doc_admit_dates = {
        (d.extracted_data or {}).get("admission_date")
        for d in documents
        if (d.extracted_data or {}).get("admission_date")
    }
    if len(doc_admit_dates) > 1:
        mismatches.append({
            "type": "ADMISSION_DATE_MISMATCH",
            "severity": "HIGH",
            "reason": f"Conflicting admission dates across documents: {', '.join(sorted(doc_admit_dates))}.",
        })

    # 4c. Room days & ICU days billed vs documented LOS / ICU stay
    room_days_billed = sum(float(i.get("quantity", 0.0)) for i in line_items if i.get("category") in ("room_rent", "icu"))
    if claim.length_of_stay_days and room_days_billed > claim.length_of_stay_days + 1:
        mismatches.append({
            "type": "ROOM_DAYS_EXCEED_LOS",
            "severity": "HIGH",
            "reason": f"Billed bed/ICU days ({room_days_billed}) exceed documented length of stay ({claim.length_of_stay_days} days).",
        })

    icu_days_billed = sum(float(i.get("quantity", 0.0)) for i in line_items if i.get("category") == "icu")
    if icu_days_billed > 0 and (claim.icu_days or 0) == 0:
        mismatches.append({
            "type": "ICU_DAYS_MISMATCH",
            "severity": "HIGH",
            "reason": f"Bill charges for {icu_days_billed:.0f} ICU day(s), but discharge summary documents 0 ICU days.",
        })

    # 4d. Billed major surgery vs documented procedures/diagnosis
    doc_clinical_str = f"{claim.primary_diagnosis or ''} {' '.join(claim.procedures or [])}".lower()
    major_surgeries = ["appendectomy", "cholecystectomy", "knee replacement", "angioplasty", "cataract", "hernia", "cesarean"]
    if doc_clinical_str.strip():
        for item in line_items:
            if item.get("category") == "surgery":
                item_l = item.get("description", "").lower()
                for surg in major_surgeries:
                    if surg in item_l and surg not in doc_clinical_str:
                        mismatches.append({
                            "type": "PROCEDURE_BILL_MISMATCH",
                            "severity": "HIGH",
                            "reason": f"Bill includes surgical charge '{item.get('description')}', which does not match documented diagnosis/procedures ('{claim.primary_diagnosis}').",
                        })

    # 4e. Low-confidence / handwritten documents warning
    for d in documents:
        if d.is_handwritten_or_scanned and d.extraction_confidence < 0.75:
            mismatches.append({
                "type": "LOW_CONFIDENCE_SCAN",
                "severity": "MEDIUM",
                "reason": f"Document '{d.filename}' is scanned/handwritten with low extraction confidence ({d.extraction_confidence:.0%}).",
            })

    audit_status = "CLEAN"
    if any(a["severity"] in ("HIGH", "CRITICAL") for a in anomalies) or any(m["severity"] == "HIGH" for m in mismatches):
        audit_status = "ANOMALIES_FLAGGED"
    elif anomalies or mismatches:
        audit_status = "MINOR_OBSERVATIONS"

    return {
        "audit_status": audit_status,
        "claimed_amount": round(claimed_amount, 2),
        "line_item_count": len(line_items),
        "line_items": line_items,
        "anomalies": anomalies,
        "cross_document_mismatches": mismatches,
        "billing_deductions": round(billing_deductions, 2),
    }
