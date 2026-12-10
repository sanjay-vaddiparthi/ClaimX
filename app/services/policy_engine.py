"""Policy coverage validation engine with exact policy clause citations."""

from datetime import date
from typing import Any

from app.models.db_models import Claim, PolicyTemplate


def evaluate_policy_coverage(
    claim: Claim,
    policy: PolicyTemplate | None,
    line_items: list[dict[str, Any]],
    policy_inactive: bool = False,
) -> dict[str, Any]:
    """Validate policy active status, network hospital, waiting periods, exclusions, sub-limits, room rent cap, and sum insured.

    Returns structured checks with exact clause citations, deductions, and confidence.
    """
    if not policy:
        inactive_reason = policy_inactive
        return {
            "policy_found": False,
            "checks": [
                {
                    "check_name": "Policy Verification",
                    "status": "NEEDS_REVIEW",
                    "clause_id": "POLICY-INACTIVE" if inactive_reason else "POLICY-MISSING",
                    "clause_title": "Inactive Policy" if inactive_reason else "Active Policy Verification",
                    "citation_text": (
                        "This policy is deactivated and cannot be used for an automated coverage assessment."
                        if inactive_reason
                        else "No matching policy record found for the supplied policy number."
                    ),
                    "reasoning": (
                        f"Policy '{claim.policy_number}' is deactivated and requires manual review."
                        if inactive_reason
                        else f"Policy '{claim.policy_number}' was not found in policy registry."
                    ),
                    "confidence": 0.40,
                    "financial_deduction": 0.0,
                }
            ],
            "citations": [],
            "policy_deductions": 0.0,
            "proportionate_deduction_ratio": 1.0,
            "copay_pct": 0.0,
            "available_balance": 0.0,
            "confidence": 0.40,
        }

    checks: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    policy_deductions = 0.0
    proportionate_ratio = 1.0

    def _add_check(
        name: str,
        status: str,
        clause_id: str,
        reasoning: str,
        confidence: float,
        deduction: float = 0.0,
        custom_title: str | None = None,
        custom_text: str | None = None,
    ) -> None:
        clause_info = policy.clauses.get(clause_id, {})
        if isinstance(clause_info, str):
            clause_info = {"text": clause_info}
        page_reference = clause_info.get("page_reference", clause_info.get("page"))
        title = custom_title or clause_info.get("title", clause_id)
        text = custom_text or clause_info.get("text", "")
        checks.append({
            "check_name": name,
            "status": status,
            "clause_id": clause_id,
            "clause_title": title,
            "citation_text": text,
            "page_reference": page_reference,
            "reasoning": reasoning,
            "confidence": round(confidence, 2),
            "financial_deduction": round(deduction, 2),
        })
        if clause_id and text:
            citations.append({
                "source": f"{policy.insurer_name} ({policy.plan_name})",
                "clause_id": clause_id,
                "title": title,
                "text": text,
                "page_reference": page_reference,
            })

    admission_dt = claim.admission_date or date.today()

    # 1. Policy Active Window Check
    if policy.policy_start_date <= admission_dt <= policy.policy_end_date:
        _add_check(
            "Policy Active Period",
            "COVERED",
            "CL-2.1",
            f"Admission date {admission_dt} falls within active policy window ({policy.policy_start_date} to {policy.policy_end_date}).",
            0.98,
        )
    else:
        _add_check(
            "Policy Active Period",
            "EXCLUDED",
            "CL-2.1",
            f"Admission date {admission_dt} is outside policy coverage period ({policy.policy_start_date} to {policy.policy_end_date}).",
            0.97,
            deduction=claim.claimed_amount,
        )

    # 2. Network Hospital Verification
    hospital_text = (claim.hospital_name or "").lower()
    hospital_id = (claim.hospital_id or "").lower()
    in_network = any(
        (h.get("hospital_id", "").lower() == hospital_id and hospital_id)
        or (h.get("hospital_name", "").lower() in hospital_text or hospital_text in h.get("hospital_name", "").lower())
        for h in (policy.network_hospitals or [])
        if hospital_text or hospital_id
    )
    if in_network:
        _add_check(
            "Network Hospital Status",
            "COVERED",
            "CL-5.1",
            f"Hospital '{claim.hospital_name}' is an empanelled cashless network provider.",
            0.96,
        )
    else:
        _add_check(
            "Network Hospital Status",
            "NEEDS_REVIEW",
            "CL-5.1",
            f"Hospital '{claim.hospital_name or 'Unspecified'}' not matched in cashless network directory; verify reimbursement vs cashless exception.",
            0.65,
        )

    # 3. Initial 30-day Waiting Period
    days_since_start = (admission_dt - policy.policy_start_date).days
    diag_lower = (claim.primary_diagnosis or "").lower()
    procs_lower = " ".join(claim.procedures or []).lower()
    combined_clinical = f"{diag_lower} {procs_lower}"
    is_accident = any(w in combined_clinical for w in ("accident", "trauma", "fracture", "burn"))

    if days_since_start < policy.initial_waiting_days and not is_accident:
        _add_check(
            "Initial Waiting Period",
            "EXCLUDED",
            "CL-3.1",
            f"Claimed illness occurred {days_since_start} days after policy inception, within the {policy.initial_waiting_days}-day initial waiting period.",
            0.95,
            deduction=claim.claimed_amount,
        )
    else:
        _add_check(
            "Initial Waiting Period",
            "COVERED",
            "CL-3.1",
            f"Policy has been active for {max(days_since_start, 0)} days (> {policy.initial_waiting_days}-day initial waiting period).",
            0.96,
        )

    # 4. Specific Procedure / Disease Waiting Period
    triggered_specific = []
    for keyword, wait_days in (policy.specific_waiting_periods or {}).items():
        if keyword.lower() in combined_clinical and days_since_start < wait_days:
            triggered_specific.append((keyword, wait_days))
    if triggered_specific:
        kw, wd = triggered_specific[0]
        _add_check(
            "Specific Illness Waiting Period",
            "NEEDS_REVIEW",
            "CL-3.2",
            f"Condition/procedure matches '{kw}' which carries a {wd}-day waiting period; policy elapsed {days_since_start} days. Requires prior-policy portability verification.",
            0.70,
        )
    else:
        _add_check(
            "Specific Illness Waiting Period",
            "COVERED",
            "CL-3.2",
            "Diagnosis/procedure does not violate any specific illness waiting period.",
            0.92,
        )

    # 5. Pre-Existing Disease (PED) Waiting Period
    matched_ped = [p for p in (policy.declared_peds or []) if p.lower() in combined_clinical]
    if matched_ped and days_since_start < policy.ped_waiting_days:
        _add_check(
            "Pre-Existing Disease (PED) Check",
            "NEEDS_REVIEW",
            "CL-3.3",
            f"Diagnosis relates to declared PED ({', '.join(matched_ped)}) within {policy.ped_waiting_days}-day waiting period ({days_since_start} days elapsed).",
            0.68,
        )
    else:
        _add_check(
            "Pre-Existing Disease (PED) Check",
            "COVERED",
            "CL-3.3",
            "No active PED waiting period conflict detected for primary diagnosis.",
            0.90,
        )

    # 6. Policy Exclusions Check (diagnosis, procedures, and non-medical consumables)
    excluded_hits = []
    for excl in (policy.exclusions or []):
        kw = excl.get("keyword", "").lower()
        if kw and kw in combined_clinical:
            excluded_hits.append(excl)
    if excluded_hits:
        for ex in excluded_hits:
            _add_check(
                f"Exclusion Check ({ex.get('title')})",
                "EXCLUDED",
                ex.get("clause_id", "CL-6.1"),
                f"Matched policy exclusion: {ex.get('description')}",
                0.91,
                custom_title=ex.get("title"),
                custom_text=ex.get("description"),
            )
    else:
        _add_check(
            "General Policy Exclusions",
            "COVERED",
            "CL-2.1",
            "Primary diagnosis and procedures do not fall under cosmetic, OPD-only, or general exclusions.",
            0.91,
        )

    # Non-medical consumables in bill line items
    consumable_deduction = 0.0
    for item in line_items:
        desc_l = item.get("description", "").lower()
        if item.get("category") == "consumables" or any(
            k in desc_l for k in ("admission kit", "non-medical", "toiletries", "gloves", "file charge", "registration")
        ):
            consumable_deduction += float(item.get("amount", 0.0))
    if consumable_deduction > 0:
        policy_deductions += consumable_deduction
        _add_check(
            "Non-Medical Consumables (IRDAI List I)",
            "PARTIALLY_COVERED",
            "CL-6.12",
            f"Deducted INR {consumable_deduction:,.2f} for non-payable consumables/admission kits.",
            0.95,
            deduction=consumable_deduction,
        )

    # 7. Room Rent Cap & Proportionate Deduction
    room_items = [i for i in line_items if i.get("category") == "room_rent"]
    if room_items:
        total_room = sum(float(i.get("amount", 0.0)) for i in room_items)
        total_room_days = sum(float(i.get("quantity", 1.0)) for i in room_items) or float(claim.length_of_stay_days or 1)
        avg_daily_room = total_room / max(total_room_days, 1.0)
        if avg_daily_room > policy.room_rent_daily_cap:
            excess_room = (avg_daily_room - policy.room_rent_daily_cap) * total_room_days
            proportionate_ratio = round(policy.room_rent_daily_cap / avg_daily_room, 3)
            # Apply proportionate deduction to associated non-room/non-pharmacy/non-consumable charges (~50% of excess impact estimate)
            associated_charges = sum(
                float(i.get("amount", 0.0))
                for i in line_items
                if i.get("category") in ("surgery", "consultation", "diagnostics")
            )
            prop_deduction = round(associated_charges * (1.0 - proportionate_ratio), 2)
            total_room_deduction = round(excess_room + prop_deduction, 2)
            policy_deductions += total_room_deduction
            _add_check(
                "Room Rent Cap & Proportionate Deduction",
                "PARTIALLY_COVERED",
                "CL-4.1",
                (
                    f"Billed room rent INR {avg_daily_room:,.0f}/day exceeds policy cap INR {policy.room_rent_daily_cap:,.0f}/day. "
                    f"Excess room rent (INR {excess_room:,.0f}) + proportionate deduction at {proportionate_ratio:.1%} on associated fees (INR {prop_deduction:,.0f})."
                ),
                0.93,
                deduction=total_room_deduction,
            )
        else:
            _add_check(
                "Room Rent Cap",
                "COVERED",
                "CL-4.1",
                f"Room rent INR {avg_daily_room:,.0f}/day is within policy cap INR {policy.room_rent_daily_cap:,.0f}/day.",
                0.96,
            )

    # 8. Procedure Sub-limits
    for sl in (policy.sub_limits or []):
        kw = sl.get("procedure_keyword", "").lower()
        if kw and kw in combined_clinical:
            max_amt = float(sl.get("max_amount", 0.0))
            if claim.claimed_amount > max_amt:
                sl_deduction = claim.claimed_amount - max_amt
                policy_deductions += sl_deduction
                _add_check(
                    f"Procedure Sub-limit ({kw.title()})",
                    "PARTIALLY_COVERED",
                    sl.get("clause_id", "CL-4.2.1"),
                    f"{sl.get('description')} Excess of INR {sl_deduction:,.2f} exceeds sub-limit.",
                    0.94,
                    deduction=sl_deduction,
                    custom_title=f"Sub-limit: {kw.title()}",
                    custom_text=sl.get("description"),
                )

    # 9. Sum Insured / Balance Check
    if claim.claimed_amount > policy.available_balance:
        excess_si = claim.claimed_amount - policy.available_balance
        _add_check(
            "Sum Insured Balance",
            "PARTIALLY_COVERED",
            "CL-2.1",
            f"Claimed amount INR {claim.claimed_amount:,.2f} exceeds available policy balance INR {policy.available_balance:,.2f}.",
            0.97,
            deduction=excess_si,
        )
    else:
        _add_check(
            "Sum Insured Balance",
            "COVERED",
            "CL-2.1",
            f"Available balance INR {policy.available_balance:,.2f} covers claimed amount INR {claim.claimed_amount:,.2f}.",
            0.98,
        )

    avg_conf = sum(c["confidence"] for c in checks) / len(checks) if checks else 0.75
    return {
        "policy_found": True,
        "insurer_name": policy.insurer_name,
        "plan_name": policy.plan_name,
        "checks": checks,
        "citations": citations,
        "policy_deductions": round(policy_deductions, 2),
        "proportionate_deduction_ratio": proportionate_ratio,
        "copay_pct": policy.copay_pct,
        "available_balance": policy.available_balance,
        "confidence": round(avg_conf, 2),
    }
