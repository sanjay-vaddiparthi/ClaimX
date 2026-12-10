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

    # 3. Duplicate & Fraudulent Claim Detection across existing claims
    fraud_signals: list[dict[str, Any]] = []
    fraud_risk_score = 0

    current_item_sigs = {
        (item.get("description", "").strip().lower(), round(float(item.get("amount", 0.0)), 2))
        for item in line_items
        if item.get("description") and float(item.get("amount", 0.0)) > 0
    }
    policy_claims_30d = 0
    policy_claims_30d_amount = 0.0

    for other in existing_claims:
        if other.id == claim.id:
            continue
        same_patient = (
            bool((other.patient_name or "").strip())
            and (other.patient_name or "").strip().lower() == (claim.patient_name or "").strip().lower()
        )
        same_policy = (
            bool((other.policy_number or "").strip())
            and (other.policy_number or "").strip().lower() == (claim.policy_number or "").strip().lower()
        )
        same_doa = bool(other.admission_date and claim.admission_date and other.admission_date == claim.admission_date)

        # 3a. Exact duplicate submission (same patient, policy, admission date)
        if same_patient and same_policy and same_doa:
            reason = (
                f"Potential duplicate claim: matches existing claim {other.claim_number} for same patient, "
                f"policy, and admission date ({claim.admission_date})."
            )
            anomalies.append({
                "type": "DUPLICATE_CLAIM_SUBMISSION",
                "severity": "CRITICAL",
                "related_claim_number": other.claim_number,
                "deduction": 0.0,
                "reason": reason,
            })
            fraud_signals.append({
                "type": "DUPLICATE_CLAIM_SUBMISSION",
                "severity": "CRITICAL",
                "related_claim_number": other.claim_number,
                "score_impact": 45,
                "reason": reason,
            })
            fraud_risk_score += 45

        # 3b. Overlapping hospitalization dates on same policy (concurrent stay / double billing)
        elif same_policy and other.admission_date and claim.admission_date:
            other_start = other.admission_date
            other_end = other.discharge_date or other.admission_date
            curr_start = claim.admission_date
            curr_end = claim.discharge_date or claim.admission_date
            if curr_start <= other_end and other_start <= curr_end:
                reason = (
                    f"Overlapping hospitalization dates ({curr_start} to {curr_end}) with existing claim "
                    f"{other.claim_number} ({other_start} to {other_end}) on policy {claim.policy_number}."
                )
                anomalies.append({
                    "type": "OVERLAPPING_CLAIM_DATES",
                    "severity": "CRITICAL",
                    "related_claim_number": other.claim_number,
                    "deduction": 0.0,
                    "reason": reason,
                })
                fraud_signals.append({
                    "type": "OVERLAPPING_CLAIM_DATES",
                    "severity": "CRITICAL",
                    "related_claim_number": other.claim_number,
                    "score_impact": 40,
                    "reason": reason,
                })
                fraud_risk_score += 40

        # 3c. Rapid repeat same-patient / same-diagnosis / identical amount within 7 days
        if (
            same_patient
            and other.admission_date
            and claim.admission_date
            and abs((claim.admission_date - other.admission_date).days) <= 7
            and claimed_amount > 0
            and abs(float(other.claimed_amount or 0.0) - claimed_amount) < 1.0
            and not same_doa
        ):
            reason = (
                f"Suspected split/repeat claim: identical amount (INR {claimed_amount:,.0f}) for same patient "
                f"within 7 days of claim {other.claim_number}."
            )
            anomalies.append({
                "type": "SUSPECTED_REPEAT_CLAIM",
                "severity": "HIGH",
                "related_claim_number": other.claim_number,
                "deduction": 0.0,
                "reason": reason,
            })
            fraud_signals.append({
                "type": "SUSPECTED_REPEAT_CLAIM",
                "severity": "HIGH",
                "related_claim_number": other.claim_number,
                "score_impact": 30,
                "reason": reason,
            })
            fraud_risk_score += 30

        # 3d. Recycled bill / identical line-item fingerprint across claims
        if current_item_sigs:
            other_items = (other.extracted_summary or {}).get("line_items") or (other.billing_audit or {}).get("line_items") or []
            other_sigs = {
                (item.get("description", "").strip().lower(), round(float(item.get("amount", 0.0)), 2))
                for item in other_items
                if item.get("description") and float(item.get("amount", 0.0)) > 0
            }
            shared_sigs = current_item_sigs & other_sigs
            if len(shared_sigs) >= 2 and (len(shared_sigs) / max(len(current_item_sigs), 1)) >= 0.6:
                reason = (
                    f"Recycled bill fingerprint: {len(shared_sigs)} itemized charge(s) match existing claim "
                    f"{other.claim_number} identically."
                )
                anomalies.append({
                    "type": "RECYCLED_BILL_FINGERPRINT",
                    "severity": "CRITICAL",
                    "related_claim_number": other.claim_number,
                    "deduction": 0.0,
                    "reason": reason,
                })
                fraud_signals.append({
                    "type": "RECYCLED_BILL_FINGERPRINT",
                    "severity": "CRITICAL",
                    "related_claim_number": other.claim_number,
                    "score_impact": 40,
                    "reason": reason,
                })
                fraud_risk_score += 40

        if same_policy and other.admission_date and claim.admission_date:
            if abs((claim.admission_date - other.admission_date).days) <= 30:
                policy_claims_30d += 1
                policy_claims_30d_amount += float(other.claimed_amount or 0.0)

    if policy_claims_30d >= 2 and (policy_claims_30d_amount + claimed_amount) >= 200000:
        reason = (
            f"High claim velocity: {policy_claims_30d + 1} claims within 30 days on policy {claim.policy_number} "
            f"totaling INR {policy_claims_30d_amount + claimed_amount:,.0f}."
        )
        fraud_signals.append({
            "type": "HIGH_CLAIM_VELOCITY",
            "severity": "HIGH",
            "score_impact": 25,
            "reason": reason,
        })
        fraud_risk_score += 25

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
                "reason": f"Document '{d.filename}' is scanned/handwritten with low extraction coverage ({d.extraction_confidence:.0%}).",
            })

    # Roll up severe inflation/duplicate/mismatch signals into fraud risk score
    severe_inflation = [a for a in anomalies if a.get("type") == "INFLATED_CHARGE" and float(a.get("inflation_pct") or 0) >= 50.0]
    if severe_inflation:
        fraud_risk_score += min(25, len(severe_inflation) * 12)
        fraud_signals.append({
            "type": "SEVERE_TARIFF_INFLATION",
            "severity": "HIGH",
            "score_impact": min(25, len(severe_inflation) * 12),
            "reason": f"{len(severe_inflation)} item(s) billed >=50% above standard tariff benchmark.",
        })
    if any(a.get("type") == "DUPLICATE_LINE_ITEM" for a in anomalies):
        fraud_risk_score += 15
        fraud_signals.append({
            "type": "DUPLICATE_LINE_ITEMS",
            "severity": "MEDIUM",
            "score_impact": 15,
            "reason": "Duplicate line items detected within the submitted bill.",
        })
    if any(m.get("type") in ("PATIENT_NAME_MISMATCH", "PROCEDURE_BILL_MISMATCH", "ADMISSION_DATE_MISMATCH") for m in mismatches):
        fraud_risk_score += 20
        fraud_signals.append({
            "type": "DOCUMENT_INTEGRITY_MISMATCH",
            "severity": "HIGH",
            "score_impact": 20,
            "reason": "Cross-document patient, admission date, or procedure mismatch flagged.",
        })

    fraud_risk_score = min(100, fraud_risk_score)
    fraud_risk_level = (
        "CRITICAL" if fraud_risk_score >= 60
        else "HIGH" if fraud_risk_score >= 35
        else "MEDIUM" if fraud_risk_score >= 15
        else "LOW"
    )

    audit_status = "CLEAN"
    if any(a["severity"] in ("HIGH", "CRITICAL") for a in anomalies) or any(m["severity"] == "HIGH" for m in mismatches) or fraud_risk_level in ("HIGH", "CRITICAL"):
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
        "fraud_risk_score": fraud_risk_score,
        "fraud_risk_level": fraud_risk_level,
        "fraud_signals": fraud_signals,
    }
