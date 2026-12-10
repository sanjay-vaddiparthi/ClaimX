"""Read-only pre-submission cost and coverage estimator using policy, clinical, and tariff rules."""

from datetime import date, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models.db_models import Claim, ClinicalGuideline, PolicyTemplate, TariffBenchmark
from app.schemas.estimator import (
    CoverageEstimateRequest,
    CoverageEstimateResponse,
    DeductionBreakdownItem,
)
from app.services.clinical_validator import _match_guideline
from app.services.policy_engine import evaluate_policy_coverage

DEFAULT_ROOM_RATES: dict[str, float] = {
    "general_ward": 2500.0,
    "semi_private": 4500.0,
    "single_private": 7500.0,
    "deluxe_suite": 14000.0,
}

BASE_REQUIRED_DOCS = [
    "Pre-authorization / cashless request form",
    "Photo ID proof & active insurance policy card",
    "Treating doctor consultation & admission advice note",
]


def _resolve_room_rate(
    room_category: str,
    override_rate: float | None,
    tariffs: list[TariffBenchmark],
) -> float:
    if override_rate is not None:
        return round(float(override_rate), 2)
    cat_tokens = room_category.replace("_", " ").lower().split()
    for tariff in tariffs:
        if tariff.category == "room_rent":
            name_l = tariff.item_name.lower()
            if all(tok in name_l for tok in cat_tokens):
                return float(tariff.standard_rate)
    return DEFAULT_ROOM_RATES.get(room_category, 7500.0)


def _build_synthetic_line_items(
    room_category: str,
    daily_room_rate: float,
    los_days: int,
    icu_days: int,
    total_amount: float | None,
    consumables_amount: float,
    procedures: list[str],
    tariffs: list[TariffBenchmark],
) -> tuple[list[dict[str, Any]], float]:
    ward_days = max(0, los_days - icu_days)
    line_items: list[dict[str, Any]] = []

    if ward_days > 0 and daily_room_rate > 0:
        room_total = round(daily_room_rate * ward_days, 2)
        line_items.append({
            "description": f"{room_category.replace('_', ' ').title()} Room Rent ({ward_days} days)",
            "category": "room_rent",
            "quantity": ward_days,
            "unit_price": daily_room_rate,
            "amount": room_total,
        })

    icu_rate = next(
        (float(t.standard_rate) for t in tariffs if t.category == "icu"),
        12000.0,
    )
    if icu_days > 0:
        icu_total = round(icu_rate * icu_days, 2)
        line_items.append({
            "description": f"ICU Charges ({icu_days} days)",
            "category": "icu",
            "quantity": icu_days,
            "unit_price": icu_rate,
            "amount": icu_total,
        })

    if consumables_amount > 0:
        line_items.append({
            "description": "Estimated Admission Kit & Non-Medical Consumables",
            "category": "consumables",
            "quantity": 1,
            "unit_price": round(consumables_amount, 2),
            "amount": round(consumables_amount, 2),
        })

    fixed_sum = sum(float(item["amount"]) for item in line_items)
    if total_amount is not None and total_amount > 0:
        computed_total = round(float(total_amount), 2)
        remaining = max(0.0, computed_total - fixed_sum)
        if remaining > 0:
            surgery_share = round(remaining * 0.65, 2)
            diagnostics_share = round(remaining - surgery_share, 2)
            proc_label = ", ".join(procedures) if procedures else "Procedure / Clinical Care Charges"
            line_items.append({
                "description": proc_label,
                "category": "surgery",
                "quantity": 1,
                "unit_price": surgery_share,
                "amount": surgery_share,
            })
            if diagnostics_share > 0:
                line_items.append({
                    "description": "Diagnostics, Labs & Consultation",
                    "category": "diagnostics",
                    "quantity": 1,
                    "unit_price": diagnostics_share,
                    "amount": diagnostics_share,
                })
    else:
        proc_estimate = 0.0
        if procedures:
            for proc in procedures:
                proc_l = proc.lower()
                matched = next(
                    (
                        t for t in tariffs
                        if t.category in ("surgery", "diagnostics")
                        and (t.item_name.lower() in proc_l or any(kw.lower() in proc_l for kw in (t.keywords or [])))
                    ),
                    None,
                )
                amt = float(matched.standard_rate) if matched else 25000.0
                proc_estimate += amt
                line_items.append({
                    "description": proc,
                    "category": matched.category if matched else "surgery",
                    "quantity": 1,
                    "unit_price": amt,
                    "amount": amt,
                })
        else:
            default_care = round(los_days * 4500.0, 2)
            line_items.append({
                "description": "Inpatient Medical & Diagnostic Care",
                "category": "diagnostics",
                "quantity": 1,
                "unit_price": default_care,
                "amount": default_care,
            })
        computed_total = round(sum(float(i["amount"]) for i in line_items), 2)

    return line_items, computed_total


def estimate_pre_submission_coverage(
    db: Session,
    payload: CoverageEstimateRequest,
) -> CoverageEstimateResponse:
    """Estimate coverage, deductions, out-of-pocket share, and required docs before creating a claim."""
    policy_num = payload.policy_number.strip()
    registered_policy = db.query(PolicyTemplate).filter(PolicyTemplate.policy_number == policy_num).first()
    policy = registered_policy if (registered_policy and registered_policy.is_active) else None
    policy_inactive = bool(registered_policy and not registered_policy.is_active)

    guidelines = db.query(ClinicalGuideline).all()
    tariffs = db.query(TariffBenchmark).all()

    admission_dt = payload.admission_date or date.today()
    ephemeral_claim = Claim(
        claim_number="ESTIMATE-PREVIEW",
        policy_number=policy_num,
        hospital_name=payload.hospital_name,
        hospital_id=payload.hospital_id,
        admission_date=admission_dt,
        primary_diagnosis=payload.primary_diagnosis,
        icd_code=payload.icd_code,
        procedures=payload.procedures,
        icu_days=payload.estimated_icu_days,
    )
    guideline = _match_guideline(ephemeral_claim, guidelines)

    los_days = payload.estimated_los_days or (guideline.expected_los_typical_days if guideline else 3)
    ephemeral_claim.discharge_date = admission_dt + timedelta(days=los_days)
    ephemeral_claim.length_of_stay_days = los_days

    room_cat = payload.room_category.strip().lower()
    daily_room_rate = _resolve_room_rate(room_cat, payload.daily_room_rate, tariffs)
    line_items, total_cost = _build_synthetic_line_items(
        room_category=room_cat,
        daily_room_rate=daily_room_rate,
        los_days=los_days,
        icu_days=payload.estimated_icu_days,
        total_amount=payload.estimated_total_amount,
        consumables_amount=payload.estimated_consumables_amount,
        procedures=payload.procedures,
        tariffs=tariffs,
    )
    ephemeral_claim.claimed_amount = total_cost

    policy_res = evaluate_policy_coverage(
        ephemeral_claim,
        policy,
        line_items,
        policy_inactive=policy_inactive,
    )

    checks = policy_res.get("checks", [])
    has_exclusion = any(chk.get("status") == "EXCLUDED" for chk in checks)
    has_review = any(chk.get("status") == "NEEDS_REVIEW" for chk in checks)
    copay_pct = float(policy_res.get("copay_pct", 0.0))
    prop_ratio = float(policy_res.get("proportionate_deduction_ratio", 1.0))
    available_balance = float(policy_res.get("available_balance", 0.0))

    breakdown: list[DeductionBreakdownItem] = []
    if not policy_res.get("policy_found"):
        estimated_covered = 0.0
        estimated_deductions = total_cost
        breakdown.append(
            DeductionBreakdownItem(
                label="Policy verification required",
                category="policy",
                clause_id="POLICY-INACTIVE" if policy_inactive else "POLICY-MISSING",
                amount=total_cost,
                explanation=(
                    "Policy is inactive in the registry."
                    if policy_inactive
                    else f"Policy '{policy_num}' was not found in active policy templates."
                ),
            )
        )
    elif has_exclusion:
        estimated_covered = 0.0
        estimated_deductions = total_cost
        for chk in checks:
            if chk.get("status") == "EXCLUDED":
                breakdown.append(
                    DeductionBreakdownItem(
                        label=chk.get("check_name", "Policy Exclusion"),
                        category="exclusion",
                        clause_id=chk.get("clause_id"),
                        amount=round(float(chk.get("financial_deduction") or total_cost), 2),
                        explanation=chk.get("reasoning", ""),
                    )
                )
    else:
        policy_deductions = 0.0
        for chk in checks:
            ded = float(chk.get("financial_deduction") or 0.0)
            if ded > 0:
                if chk.get("check_name") != "Sum Insured Balance":
                    policy_deductions += ded
                breakdown.append(
                    DeductionBreakdownItem(
                        label=chk.get("check_name", "Policy Rule"),
                        category="policy_rule",
                        clause_id=chk.get("clause_id"),
                        amount=round(ded, 2),
                        explanation=chk.get("reasoning", ""),
                    )
                )

        eligible_before_copay = max(0.0, total_cost - min(total_cost, policy_deductions))
        copay_amt = round(eligible_before_copay * (copay_pct / 100.0), 2)
        if copay_amt > 0:
            breakdown.append(
                DeductionBreakdownItem(
                    label=f"Mandatory Co-pay ({copay_pct:.0f}%)",
                    category="copay",
                    clause_id="CL-4.3",
                    amount=copay_amt,
                    explanation=f"Policy applies {copay_pct:.0f}% co-payment on eligible charges.",
                )
            )

        after_copay = max(0.0, eligible_before_copay - copay_amt)
        estimated_covered = round(min(available_balance, after_copay), 2)
        estimated_deductions = round(max(0.0, total_cost - estimated_covered), 2)

    patient_payable = round(max(0.0, total_cost - estimated_covered), 2)

    if not policy_res.get("policy_found"):
        verdict = "POLICY_UNVERIFIED"
    elif has_exclusion:
        verdict = "LIKELY_EXCLUDED"
    elif has_review or estimated_deductions > 0:
        verdict = "PARTIAL_OR_REVIEW_EXPECTED"
    else:
        verdict = "LIKELY_COVERED"

    in_network = any(
        chk.get("check_name") == "Network Hospital Status" and chk.get("status") == "COVERED"
        for chk in checks
    )
    clinical_notes: list[str] = []
    expected_los_range = None
    if guideline:
        expected_los_range = (
            f"{guideline.expected_los_min_days}-{guideline.expected_los_max_days} days "
            f"(typical {guideline.expected_los_typical_days})"
        )
        if los_days > guideline.expected_los_max_days:
            clinical_notes.append(
                f"Planned stay ({los_days} days) exceeds typical {guideline.condition_name} guideline max "
                f"({guideline.expected_los_max_days} days) and may trigger a medical-necessity query."
            )
        if payload.estimated_icu_days > guideline.max_icu_days:
            clinical_notes.append(
                f"Planned ICU stay ({payload.estimated_icu_days} days) exceeds guideline allowance ({guideline.max_icu_days} days)."
            )
    else:
        clinical_notes.append(
            "No exact clinical guideline matched this diagnosis; standard inpatient justification notes will be reviewed."
        )

    required_docs = list(BASE_REQUIRED_DOCS)
    if guideline and guideline.required_evidence:
        for item in guideline.required_evidence:
            if item not in required_docs:
                required_docs.append(item)

    citations = list(policy_res.get("citations", []))
    if guideline:
        citations.append({
            "source": guideline.guideline_source,
            "clause_id": guideline.guideline_clause,
            "title": guideline.condition_name,
            "text": guideline.notes or f"Expected LOS {expected_los_range}",
        })

    return CoverageEstimateResponse(
        disclaimer=(
            "Advisory pre-submission estimate based on active policy rules, clinical guidelines, and tariff benchmarks. "
            "Final cashless approval depends on submitted clinical evidence and human reviewer adjudication."
        ),
        policy_found=bool(policy_res.get("policy_found")),
        policy_number=policy_num,
        insurer_name=policy.insurer_name if policy else None,
        plan_name=policy.plan_name if policy else None,
        in_network_hospital=in_network,
        guideline_matched=guideline is not None,
        guideline_condition=guideline.condition_name if guideline else None,
        expected_los_range=expected_los_range,
        estimated_los_days=los_days,
        estimated_icu_days=payload.estimated_icu_days,
        room_category=room_cat,
        daily_room_rate=daily_room_rate,
        room_rent_daily_cap=float(policy.room_rent_daily_cap) if policy else 0.0,
        proportionate_deduction_ratio=prop_ratio,
        copay_pct=copay_pct,
        available_balance=available_balance,
        estimated_total_cost=total_cost,
        estimated_covered_amount=estimated_covered,
        estimated_deductions_total=estimated_deductions,
        estimated_patient_payable=patient_payable,
        coverage_verdict=verdict,
        coverage_checks=checks,
        deduction_breakdown=breakdown,
        required_documents=required_docs,
        clinical_notes=clinical_notes,
        citations=citations,
    )
