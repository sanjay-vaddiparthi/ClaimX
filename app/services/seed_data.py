"""Seed realistic policies, clinical guidelines, tariff benchmarks, and demo claims on startup."""

from datetime import date, datetime, timedelta, timezone
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password
from app.models.db_models import (
    AuditLog,
    Claim,
    ClaimDocument,
    ClinicalGuideline,
    PolicyTemplate,
    TariffBenchmark,
    User,
)


def seed_reference_and_demo_data(db: Session) -> None:
    """Idempotently populate reference tables, demo users, and sample claims if empty."""
    settings = get_settings()
    if db.query(User).count() == 0 and settings.DEBUG:
        _seed_users(db)
    _bootstrap_admin(db)
    if db.query(PolicyTemplate).count() == 0:
        _seed_policies(db)
    if db.query(ClinicalGuideline).count() == 0:
        _seed_clinical_guidelines(db)
    if db.query(TariffBenchmark).count() == 0:
        _seed_tariffs(db)
    if db.query(Claim).count() == 0 and settings.DEBUG:
        _seed_demo_claims(db)
    db.commit()


def _bootstrap_admin(db: Session) -> None:
    settings = get_settings()
    email = settings.INITIAL_ADMIN_EMAIL.strip().lower()
    password = settings.INITIAL_ADMIN_PASSWORD
    if not email or not password or db.query(User).filter(User.email == email).first():
        return
    db.add(User(
        full_name=settings.INITIAL_ADMIN_NAME.strip() or "Platform Administrator",
        email=email,
        hashed_password=hash_password(password),
        role="ADMIN",
        is_active=True,
    ))


def _seed_users(db: Session) -> None:
    users = [
        User(
            full_name="Dr. Meera Nair",
            email="reviewer@claimscopilot.ai",
            hashed_password=hash_password("Demo@1234"),
            role="CLAIMS_REVIEWER",
            organization="StarCare Health TPA Adjudication",
            is_active=True,
        ),
        User(
            full_name="Arjun Mehta",
            email="hospital@apollodesk.in",
            hashed_password=hash_password("Demo@1234"),
            role="HOSPITAL_DESK",
            organization="Apollo Specialty Hospital, Bengaluru",
            is_active=True,
        ),
    ]
    db.add_all(users)


def _seed_policies(db: Session) -> None:
    policies = [
        PolicyTemplate(
            policy_number="POL-STAR-2025-8891",
            insurer_name="StarCare Health Insurance",
            plan_name="Comprehensive Gold Floater",
            holder_name="Rajesh Sharma",
            policy_start_date=date(2025, 1, 15),
            policy_end_date=date(2027, 1, 14),
            sum_insured=500000.0,
            available_balance=460000.0,
            room_rent_daily_cap=5000.0,
            icu_daily_cap=10000.0,
            copay_pct=0.0,
            initial_waiting_days=30,
            ped_waiting_days=1095,
            declared_peds=["Type 2 Diabetes Mellitus", "Hypertension"],
            specific_waiting_periods={
                "cataract": 730,
                "hernia": 730,
                "cholecystectomy": 730,
                "gallbladder": 730,
                "joint replacement": 1460,
                "knee replacement": 1460,
                "kidney stone": 730,
            },
            sub_limits=[
                {
                    "procedure_keyword": "cataract",
                    "max_amount": 40000.0,
                    "clause_id": "CL-4.2.1",
                    "description": "Cataract surgery capped at INR 40,000 per eye.",
                },
                {
                    "procedure_keyword": "knee replacement",
                    "max_amount": 180000.0,
                    "clause_id": "CL-4.2.4",
                    "description": "Total Knee Replacement capped at INR 1,80,000 per joint.",
                },
            ],
            exclusions=[
                {
                    "keyword": "cosmetic",
                    "clause_id": "CL-6.1",
                    "title": "Cosmetic & Aesthetic Procedures",
                    "description": "Cosmetic or plastic surgery unless necessitated by accident or burns.",
                },
                {
                    "keyword": "weight loss",
                    "clause_id": "CL-6.4",
                    "title": "Obesity & Weight Control",
                    "description": "Treatment for obesity or bariatric procedures without morbid comorbidities.",
                },
                {
                    "keyword": "opd",
                    "clause_id": "CL-6.9",
                    "title": "Outpatient / Diagnostic-only Admission",
                    "description": "Hospitalization primarily for diagnostic evaluation without active inpatient therapy.",
                },
                {
                    "keyword": "non-medical consumables",
                    "clause_id": "CL-6.12",
                    "title": "Non-Payable Consumables (IRDAI List I)",
                    "description": "Admission kits, toiletries, gloves, diapers, thermometer, and administrative charges.",
                },
            ],
            network_hospitals=[
                {"hospital_id": "HOSP-BLR-001", "hospital_name": "Apollo Specialty Hospital, Bengaluru", "city": "Bengaluru", "tier": "Tier-1"},
                {"hospital_id": "HOSP-BLR-002", "hospital_name": "Manipal Hospital, Old Airport Road", "city": "Bengaluru", "tier": "Tier-1"},
                {"hospital_id": "HOSP-MUM-003", "hospital_name": "Fortis Hospital, Mulund", "city": "Mumbai", "tier": "Tier-1"},
                {"hospital_id": "HOSP-DEL-004", "hospital_name": "Max Super Speciality Hospital, Saket", "city": "New Delhi", "tier": "Tier-1"},
            ],
            clauses={
                "CL-2.1": {"title": "Inpatient Hospitalization", "text": "Covers medically necessary inpatient admission exceeding 24 consecutive hours."},
                "CL-3.1": {"title": "30-Day Initial Waiting Period", "text": "Expenses for any illness contracted within 30 days of policy inception are excluded, except accidental injuries."},
                "CL-3.2": {"title": "24-Month Specific Illness Waiting Period", "text": "Specified procedures including cataract, hernia, cholecystectomy, and calculi have a 24-month waiting period from inception."},
                "CL-3.3": {"title": "36-Month Pre-Existing Disease (PED) Waiting Period", "text": "Declared pre-existing conditions and their direct complications are covered after 36 months of continuous coverage."},
                "CL-4.1": {"title": "Room Rent & Proportionate Deduction", "text": "Single private room capped at 1% of Sum Insured (INR 5,000/day). Choosing a higher room triggers proportionate deduction on associated medical charges."},
                "CL-4.2.1": {"title": "Cataract Sub-limit", "text": "Maximum payable amount for unilateral cataract surgery is INR 40,000."},
                "CL-4.2.4": {"title": "Joint Replacement Sub-limit", "text": "Total knee/hip replacement capped at INR 1,80,000 per joint."},
                "CL-5.1": {"title": "Cashless Network Requirement", "text": "Cashless facility is available exclusively at empanelled network hospitals upon timely pre-authorization."},
                "CL-6.12": {"title": "Non-Medical Expenses Exclusion", "text": "Items listed under IRDAI Annexure I (non-medical consumables, registration/file charges) are non-payable."},
            },
        ),
        PolicyTemplate(
            policy_number="POL-HDFC-2026-4410",
            insurer_name="HDFC Ergo Health",
            plan_name="Optima Secure Plus",
            holder_name="Ananya Verma",
            policy_start_date=date(2026, 10, 1),
            policy_end_date=date(2027, 9, 30),
            sum_insured=1000000.0,
            available_balance=1000000.0,
            room_rent_daily_cap=10000.0,
            icu_daily_cap=20000.0,
            copay_pct=10.0,
            initial_waiting_days=30,
            ped_waiting_days=1095,
            declared_peds=["Asthma"],
            specific_waiting_periods={"cataract": 730, "hernia": 730, "cholecystectomy": 730},
            sub_limits=[],
            exclusions=[
                {
                    "keyword": "cosmetic",
                    "clause_id": "CL-6.1",
                    "title": "Cosmetic Procedures",
                    "description": "Aesthetic or cosmetic surgery not due to trauma.",
                },
                {
                    "keyword": "non-medical consumables",
                    "clause_id": "CL-6.12",
                    "title": "Non-Medical Consumables",
                    "description": "Administrative, admission kit, and non-medical items.",
                },
            ],
            network_hospitals=[
                {"hospital_id": "HOSP-BLR-001", "hospital_name": "Apollo Specialty Hospital, Bengaluru", "city": "Bengaluru", "tier": "Tier-1"},
                {"hospital_id": "HOSP-HYD-005", "hospital_name": "KIMS Hospital, Secunderabad", "city": "Hyderabad", "tier": "Tier-1"},
            ],
            clauses={
                "CL-2.1": {"title": "Inpatient Hospitalization", "text": "Covers medically necessary hospitalization >= 24 hours."},
                "CL-3.1": {"title": "30-Day Initial Waiting Period", "text": "Illnesses within first 30 days are excluded unless due to accident."},
                "CL-3.2": {"title": "24-Month Specific Illness Waiting Period", "text": "Hernia, cataract, and gallbladder surgeries require 24 months continuous coverage."},
                "CL-4.1": {"title": "Room Rent Cap", "text": "Room rent capped at INR 10,000/day; 10% mandatory co-pay applies to all admissible claims."},
                "CL-5.1": {"title": "Cashless Network", "text": "Cashless processing applies only at network hospitals."},
            },
        ),
    ]
    db.add_all(policies)


def _seed_clinical_guidelines(db: Session) -> None:
    guidelines = [
        ClinicalGuideline(
            condition_code="K35",
            condition_name="Acute Appendicitis / Laparoscopic Appendectomy",
            keywords=["appendicitis", "appendectomy", "appendix", "k35"],
            expected_los_min_days=2,
            expected_los_typical_days=3,
            expected_los_max_days=4,
            max_icu_days=0,
            inpatient_necessity_criteria=[
                "RLQ abdominal pain with rebound tenderness or leukocytosis",
                "USG abdomen or CT confirming acute appendicitis",
                "Surgical intervention (laparoscopic or open appendectomy)",
            ],
            required_evidence=["USG Abdomen / CT Report", "CBC Report", "Surgical Notes", "Discharge Summary"],
            guideline_source="ICMR Standard Treatment Guidelines - General Surgery",
            guideline_clause="STG-SURG-04",
            notes="Uncomplicated laparoscopic appendectomy typically requires 2-4 days inpatient stay; >4 days requires documented post-op complication (e.g. perforation, peritonitis).",
        ),
        ClinicalGuideline(
            condition_code="A97",
            condition_name="Dengue Fever / Dengue Hemorrhagic Fever",
            keywords=["dengue", "ns1", "thrombocytopenia", "a97", "hemorrhagic"],
            expected_los_min_days=2,
            expected_los_typical_days=4,
            expected_los_max_days=6,
            max_icu_days=2,
            inpatient_necessity_criteria=[
                "Positive NS1 antigen or IgM Dengue serology",
                "Warning signs: platelets < 50,000/mm3, persistent vomiting, plasma leakage, or hypotension",
            ],
            required_evidence=["Dengue NS1/IgM Report", "Serial CBC / Platelet Count", "Clinical Progress Notes", "Discharge Summary"],
            guideline_source="NVBDCP / ICMR Dengue Management Protocol",
            guideline_clause="ICMR-DEN-2023",
            notes="Mild dengue without warning signs can be managed OPD. Inpatient care justified when platelets drop significantly or IV hydration is clinically indicated.",
        ),
        ClinicalGuideline(
            condition_code="J18",
            condition_name="Community-Acquired Pneumonia (CAP)",
            keywords=["pneumonia", "cap", "lower respiratory", "j18", "consolidation", "hypoxia"],
            expected_los_min_days=3,
            expected_los_typical_days=5,
            expected_los_max_days=7,
            max_icu_days=3,
            inpatient_necessity_criteria=[
                "Chest X-ray / CT showing lobar or patchy consolidation",
                "CURB-65 >= 2, SpO2 < 92%, tachypnea, or inability to tolerate oral antibiotics",
            ],
            required_evidence=["Chest X-Ray Report", "CBC & CRP", "SpO2 / Vitals Chart", "Discharge Summary"],
            guideline_source="ICMR Respiratory Infection Guidelines",
            guideline_clause="ICMR-RESP-11",
            notes="ICU stay justified only with respiratory failure, sepsis, or NIV/ventilator support.",
        ),
        ClinicalGuideline(
            condition_code="K80",
            condition_name="Cholelithiasis / Laparoscopic Cholecystectomy",
            keywords=["cholecystectomy", "gallstone", "cholelithiasis", "gallbladder", "k80"],
            expected_los_min_days=2,
            expected_los_typical_days=3,
            expected_los_max_days=4,
            max_icu_days=0,
            inpatient_necessity_criteria=[
                "Symptomatic gallstones or acute cholecystitis on USG",
                "Planned or emergency cholecystectomy",
            ],
            required_evidence=["USG Abdomen", "LFT & CBC", "Operative Notes", "Discharge Summary"],
            guideline_source="ICMR Standard Treatment Guidelines - GI Surgery",
            guideline_clause="STG-GI-09",
            notes="Routine laparoscopic cholecystectomy rarely exceeds 3-4 days unless CBD exploration or conversion to open surgery occurs.",
        ),
        ClinicalGuideline(
            condition_code="I21",
            condition_name="Acute Coronary Syndrome / Coronary Angioplasty (PTCA)",
            keywords=["angioplasty", "ptca", "stent", "myocardial infarction", "stemi", "nstemi", "acs", "i21"],
            expected_los_min_days=3,
            expected_los_typical_days=4,
            expected_los_max_days=6,
            max_icu_days=3,
            inpatient_necessity_criteria=[
                "ECG ischemic changes and/or elevated Troponin I/T",
                "Coronary angiography confirming significant stenosis",
            ],
            required_evidence=["ECG", "Troponin Report", "Cath Lab / Angiography Report", "Discharge Summary"],
            guideline_source="Cardiological Society of India (CSI) ACS Guidelines",
            guideline_clause="CSI-ACS-02",
            notes="2-3 days CCU/ICU monitoring post-PCI is clinically appropriate.",
        ),
        ClinicalGuideline(
            condition_code="M17",
            condition_name="Osteoarthritis Knee / Total Knee Replacement (TKR)",
            keywords=["knee replacement", "tkr", "arthroplasty", "osteoarthritis", "m17"],
            expected_los_min_days=4,
            expected_los_typical_days=5,
            expected_los_max_days=7,
            max_icu_days=1,
            inpatient_necessity_criteria=[
                "Grade III/IV osteoarthritis on weight-bearing radiograph",
                "Failure of conservative therapy documented",
            ],
            required_evidence=["Knee X-Ray", "Pre-anesthetic Clearance", "Implant Invoice & Sticker", "Discharge Summary"],
            guideline_source="Indian Orthopaedic Association Arthroplasty Protocol",
            guideline_clause="IOA-TKR-05",
            notes="Unilateral TKR typical stay 4-6 days including early physiotherapy.",
        ),
    ]
    db.add_all(guidelines)


def _seed_tariffs(db: Session) -> None:
    tariffs = [
        TariffBenchmark(
            item_code="TRF-ROOM-PVT",
            item_name="Single Private Room Rent",
            category="room_rent",
            keywords=["room rent", "private room", "bed charges", "ward charges"],
            standard_rate=4500.0,
            max_allowed_rate=5500.0,
            unit="per_day",
        ),
        TariffBenchmark(
            item_code="TRF-ICU-DAY",
            item_name="ICU / CCU Bed & Monitoring Charges",
            category="icu",
            keywords=["icu", "ccu", "intensive care"],
            standard_rate=9000.0,
            max_allowed_rate=12000.0,
            unit="per_day",
        ),
        TariffBenchmark(
            item_code="TRF-SURG-APP",
            item_name="Laparoscopic Appendectomy Package",
            category="surgery",
            keywords=["appendectomy", "laparoscopic appendectomy", "surgeon fee"],
            standard_rate=35000.0,
            max_allowed_rate=48000.0,
            unit="per_procedure",
        ),
        TariffBenchmark(
            item_code="TRF-SURG-CHOL",
            item_name="Laparoscopic Cholecystectomy",
            category="surgery",
            keywords=["cholecystectomy", "gallbladder surgery"],
            standard_rate=42000.0,
            max_allowed_rate=55000.0,
            unit="per_procedure",
        ),
        TariffBenchmark(
            item_code="TRF-OT-CHG",
            item_name="Operation Theatre & Anesthesia Charges",
            category="surgery",
            keywords=["operation theatre", "ot charges", "anesthesia", "anaesthesia"],
            standard_rate=15000.0,
            max_allowed_rate=22000.0,
            unit="per_procedure",
        ),
        TariffBenchmark(
            item_code="TRF-LAB-PANEL",
            item_name="Diagnostic & Pathology Panel (CBC/LFT/RFT/CRP/USG)",
            category="diagnostics",
            keywords=["pathology", "lab", "blood test", "cbc", "usg", "ultrasound", "x-ray", "diagnostics"],
            standard_rate=3500.0,
            max_allowed_rate=6500.0,
            unit="per_stay",
        ),
        TariffBenchmark(
            item_code="TRF-CONS-DOC",
            item_name="Specialist / Surgeon Consultation Visit",
            category="consultation",
            keywords=["consultation", "doctor visit", "physician fee", "visit charges"],
            standard_rate=1200.0,
            max_allowed_rate=1800.0,
            unit="per_visit",
        ),
        TariffBenchmark(
            item_code="TRF-PHARM-IP",
            item_name="Inpatient Pharmacy & IV Medications",
            category="pharmacy",
            keywords=["pharmacy", "medicines", "drugs", "iv fluids", "antibiotics"],
            standard_rate=8000.0,
            max_allowed_rate=15000.0,
            unit="per_stay",
        ),
        TariffBenchmark(
            item_code="TRF-NONMED-KIT",
            item_name="Non-Medical Consumables / Admission Kit",
            category="consumables",
            keywords=["admission kit", "gloves", "toiletries", "thermometer", "registration fee", "file charges", "non-medical"],
            standard_rate=0.0,
            max_allowed_rate=0.0,
            unit="non_payable",
        ),
    ]
    db.add_all(tariffs)


def _seed_demo_claims(db: Session) -> None:
    now = datetime.now(timezone.utc)

    # Demo Claim 1: Clean Discharge Ready (or Evaluated) - Appendectomy
    claim1 = Claim(
        claim_number="CLM-2026-0001",
        claim_type="DISCHARGE",
        stage="PRE_AUTH_SUBMITTED",
        current_owner="INSURER_AI_COPILOT",
        pending_action="Run AI Copilot completeness, coverage, and billing evaluation",
        priority="HIGH",
        patient_name="Rajesh Sharma",
        patient_age=34,
        patient_gender="Male",
        patient_phone="+91-9845012345",
        preferred_language="en",
        policy_number="POL-STAR-2025-8891",
        hospital_name="Apollo Specialty Hospital, Bengaluru",
        hospital_id="HOSP-BLR-001",
        admission_date=date(2026, 11, 20),
        discharge_date=date(2026, 11, 23),
        length_of_stay_days=3,
        icu_days=0,
        primary_diagnosis="Acute Appendicitis",
        icd_code="K35.8",
        procedures=["Laparoscopic Appendectomy"],
        claimed_amount=82500.0,
        sla_deadline=now + timedelta(hours=2),
    )
    db.add(claim1)
    db.flush()

    db.add_all([
        ClaimDocument(
            claim_id=claim1.id,
            doc_type="DISCHARGE_SUMMARY",
            filename="discharge_summary_rajesh.txt",
            content_type="text/plain",
            raw_text=(
                "DISCHARGE SUMMARY - Apollo Specialty Hospital, Bengaluru\n"
                "Patient: Rajesh Sharma | Age/Sex: 34Y/M | Policy: POL-STAR-2025-8891\n"
                "DOA: 2026-11-20 | DOD: 2026-11-23 | LOS: 3 Days | Ward: Single Private Room\n"
                "Diagnosis: Acute Uncomplicated Appendicitis (ICD-10: K35.8)\n"
                "Procedure: Laparoscopic Appendectomy done on 2026-11-20 under GA.\n"
                "Clinical Findings: RLQ tenderness, WBC 14,800/mm3, USG abdomen confirmed inflamed appendix (9mm).\n"
                "Course: Uneventful post-op recovery, afebrile, tolerating soft diet at discharge.\n"
                "Discharge Medications: Tab Cefixime 200mg BD x 5 days, Tab Pantoprazole 40mg OD, Tab Paracetamol 650mg SOS."
            ),
            extracted_data={
                "patient_name": "Rajesh Sharma",
                "patient_age": 34,
                "patient_gender": "Male",
                "policy_number": "POL-STAR-2025-8891",
                "hospital_name": "Apollo Specialty Hospital, Bengaluru",
                "admission_date": "2026-11-20",
                "discharge_date": "2026-11-23",
                "diagnosis": "Acute Appendicitis",
                "icd_code": "K35.8",
                "procedures": ["Laparoscopic Appendectomy"],
                "medications": ["Cefixime 200mg", "Pantoprazole 40mg", "Paracetamol 650mg"],
            },
            extraction_confidence=0.95,
        ),
        ClaimDocument(
            claim_id=claim1.id,
            doc_type="BILL",
            filename="final_bill_rajesh.txt",
            content_type="text/plain",
            raw_text=(
                "FINAL ITEMIZED BILL - Apollo Specialty Hospital, Bengaluru\n"
                "Patient: Rajesh Sharma | Bill No: INV-88412 | Admission: 2026-11-20 | Discharge: 2026-11-23\n"
                "1. Single Private Room Rent (3 days x 4500) = 13500\n"
                "2. Laparoscopic Appendectomy Surgeon Fee = 36000\n"
                "3. Operation Theatre & Anesthesia Charges = 16000\n"
                "4. Diagnostic Panel (CBC, USG Abdomen, Pre-op Labs) = 4800\n"
                "5. Inpatient Pharmacy & IV Fluids = 8200\n"
                "6. Specialist Consultation Visits (3 x 1000) = 3000\n"
                "7. Admission Kit & Gloves (Non-Medical) = 1000\n"
                "Total Bill Amount: INR 82,500"
            ),
            extracted_data={
                "patient_name": "Rajesh Sharma",
                "bill_number": "INV-88412",
                "total_amount": 82500.0,
                "line_items": [
                    {"description": "Single Private Room Rent (3 days)", "category": "room_rent", "quantity": 3, "unit_price": 4500.0, "amount": 13500.0},
                    {"description": "Laparoscopic Appendectomy Surgeon Fee", "category": "surgery", "quantity": 1, "unit_price": 36000.0, "amount": 36000.0},
                    {"description": "Operation Theatre & Anesthesia Charges", "category": "surgery", "quantity": 1, "unit_price": 16000.0, "amount": 16000.0},
                    {"description": "Diagnostic Panel (CBC, USG Abdomen, Pre-op Labs)", "category": "diagnostics", "quantity": 1, "unit_price": 4800.0, "amount": 4800.0},
                    {"description": "Inpatient Pharmacy & IV Fluids", "category": "pharmacy", "quantity": 1, "unit_price": 8200.0, "amount": 8200.0},
                    {"description": "Specialist Consultation Visits", "category": "consultation", "quantity": 3, "unit_price": 1000.0, "amount": 3000.0},
                    {"description": "Admission Kit & Gloves (Non-Medical)", "category": "consumables", "quantity": 1, "unit_price": 1000.0, "amount": 1000.0},
                ],
            },
            extraction_confidence=0.96,
        ),
        ClaimDocument(
            claim_id=claim1.id,
            doc_type="LAB_REPORT",
            filename="usg_cbc_rajesh.txt",
            content_type="text/plain",
            raw_text="USG Abdomen: Blind-ending aperistaltic tubular structure 9mm in RIF with probe tenderness suggestive of acute appendicitis. CBC: WBC 14,800/mm3, Neutrophils 82%.",
            extracted_data={"reports": ["USG Abdomen", "CBC"], "findings": "Acute appendicitis confirmed"},
            extraction_confidence=0.94,
        ),
    ])

    db.add(AuditLog(
        claim_id=claim1.id,
        actor_type="HOSPITAL",
        actor_name="Apollo Insurance Desk",
        action="CLAIM_SUBMITTED",
        new_stage="PRE_AUTH_SUBMITTED",
        new_owner="INSURER_AI_COPILOT",
        rationale="Hospital uploaded discharge summary, itemized bill, and USG/CBC lab reports for cashless discharge approval.",
    ))

    # Demo Claim 2: High-anomaly / Inflated Billing + Excessive LOS + Duplicate Line Item -> Routes to Human Reviewer
    claim2 = Claim(
        claim_number="CLM-2026-0002",
        claim_type="DISCHARGE",
        stage="HUMAN_REVIEW",
        current_owner="CLAIMS_REVIEWER",
        pending_action="Senior reviewer adjudication required: inflated surgery/room charges, excessive 8-day LOS, and duplicate line item",
        delay_reason="Flagged for potential upcoding/inflated billing and 8-day stay for routine cholecystectomy (guideline max 4 days).",
        priority="URGENT",
        patient_name="Suresh Menon",
        patient_age=52,
        patient_gender="Male",
        patient_phone="+91-9811122233",
        preferred_language="hi",
        policy_number="POL-STAR-2025-8891",
        hospital_name="Manipal Hospital, Old Airport Road",
        hospital_id="HOSP-BLR-002",
        admission_date=date(2026, 11, 10),
        discharge_date=date(2026, 11, 18),
        length_of_stay_days=8,
        icu_days=2,
        primary_diagnosis="Cholelithiasis - Laparoscopic Cholecystectomy",
        icd_code="K80.2",
        procedures=["Laparoscopic Cholecystectomy"],
        claimed_amount=235000.0,
        eligible_amount=112000.0,
        deducted_amount=123000.0,
        patient_payable_amount=123000.0,
        overall_decision="NEEDS_HUMAN_REVIEW",
        confidence_score=0.61,
        completeness_score=0.88,
        ambiguity_reasons=[
            "Length of stay (8 days + 2 ICU days) exceeds clinical guideline max (4 days, 0 ICU days) without complication notes.",
            "Policy specific waiting period check required for Cholecystectomy (24-month waiting period vs policy start 2025-01-15).",
            "Billing audit detected duplicate OT charge and inflated surgeon fee (+82% above benchmark).",
        ],
        patient_plain_summary=(
            "Your discharge claim CLM-2026-0002 is currently under review by a senior claims specialist. "
            "Two policy and billing questions were flagged: the 8-day stay exceeds the standard 3-4 day guideline for gallbladder surgery, "
            "and your policy has a 24-month waiting period for cholecystectomy (started Jan 2025). An estimated INR 1,23,000 may not be covered pending review."
        ),
        sla_deadline=now + timedelta(hours=1),
    )
    db.add(claim2)
    db.flush()

    db.add_all([
        ClaimDocument(
            claim_id=claim2.id,
            doc_type="DISCHARGE_SUMMARY",
            filename="discharge_suresh.txt",
            content_type="text/plain",
            raw_text=(
                "DISCHARGE SUMMARY - Manipal Hospital\n"
                "Patient: Suresh Menon | 52Y/M | Policy: POL-STAR-2025-8891\n"
                "DOA: 2026-11-10 | DOD: 2026-11-18 | LOS: 8 Days (including 2 days ICU)\n"
                "Diagnosis: Symptomatic Cholelithiasis (K80.2)\n"
                "Procedure: Elective Laparoscopic Cholecystectomy on 2026-11-11."
            ),
            extracted_data={
                "patient_name": "Suresh Menon",
                "admission_date": "2026-11-10",
                "discharge_date": "2026-11-18",
                "diagnosis": "Symptomatic Cholelithiasis",
                "icd_code": "K80.2",
                "procedures": ["Laparoscopic Cholecystectomy"],
            },
            extraction_confidence=0.92,
        ),
        ClaimDocument(
            claim_id=claim2.id,
            doc_type="BILL",
            filename="final_bill_suresh.txt",
            content_type="text/plain",
            raw_text=(
                "ITEMIZED BILL - Manipal Hospital\n"
                "1. Deluxe Suite Room Rent (6 days x 9000) = 54000\n"
                "2. ICU Bed Charges (2 days x 16000) = 32000\n"
                "3. Laparoscopic Cholecystectomy Surgeon Fee = 95000\n"
                "4. Operation Theatre & Anesthesia Charges = 22000\n"
                "5. Operation Theatre & Anesthesia Charges = 22000\n"
                "6. Diagnostic & Lab Panel = 10000\n"
                "Total: 235000"
            ),
            extracted_data={
                "patient_name": "Suresh Menon",
                "total_amount": 235000.0,
                "line_items": [
                    {"description": "Deluxe Suite Room Rent", "category": "room_rent", "quantity": 6, "unit_price": 9000.0, "amount": 54000.0},
                    {"description": "ICU Bed Charges", "category": "icu", "quantity": 2, "unit_price": 16000.0, "amount": 32000.0},
                    {"description": "Laparoscopic Cholecystectomy Surgeon Fee", "category": "surgery", "quantity": 1, "unit_price": 95000.0, "amount": 95000.0},
                    {"description": "Operation Theatre & Anesthesia Charges", "category": "surgery", "quantity": 1, "unit_price": 22000.0, "amount": 22000.0},
                    {"description": "Operation Theatre & Anesthesia Charges", "category": "surgery", "quantity": 1, "unit_price": 22000.0, "amount": 22000.0},
                    {"description": "Diagnostic & Lab Panel", "category": "diagnostics", "quantity": 1, "unit_price": 10000.0, "amount": 10000.0},
                ],
            },
            extraction_confidence=0.93,
        ),
    ])

    db.add(AuditLog(
        claim_id=claim2.id,
        actor_type="AI_COPILOT",
        actor_name="Claims Copilot v1",
        action="ROUTED_TO_HUMAN_REVIEW",
        previous_stage="AI_TRIAGE",
        new_stage="HUMAN_REVIEW",
        previous_owner="INSURER_AI_COPILOT",
        new_owner="CLAIMS_REVIEWER",
        rationale="Confidence 0.61 < 0.78 threshold; 24-month waiting period violation risk, 8-day LOS anomaly, and duplicate OT charge.",
    ))

    # Demo Claim 3: Pre-Auth stalled waiting on Hospital for missing lab reports
    claim3 = Claim(
        claim_number="CLM-2026-0003",
        claim_type="PRE_AUTH",
        stage="QUERY_RAISED",
        current_owner="HOSPITAL_DESK",
        pending_action="Upload Dengue NS1/IgM lab report and serial platelet count",
        delay_reason="Waiting on Apollo Hospital insurance desk to submit diagnostic lab confirmation for Dengue inpatient necessity.",
        priority="HIGH",
        patient_name="Ananya Verma",
        patient_age=28,
        patient_gender="Female",
        patient_phone="+91-9900112233",
        preferred_language="en",
        policy_number="POL-HDFC-2026-4410",
        hospital_name="Apollo Specialty Hospital, Bengaluru",
        hospital_id="HOSP-BLR-001",
        admission_date=date(2026, 11, 25),
        length_of_stay_days=3,
        icu_days=0,
        primary_diagnosis="Dengue Fever with Thrombocytopenia",
        icd_code="A97.1",
        procedures=["IV Fluid Therapy & Platelet Monitoring"],
        claimed_amount=45000.0,
        overall_decision="QUERY_RECOMMENDED",
        confidence_score=0.72,
        completeness_score=0.55,
        missing_documents=["Dengue NS1/IgM Report", "Serial CBC / Platelet Count", "Initial Consultation Prescription"],
        patient_plain_summary=(
            "Your cashless pre-authorization (CLM-2026-0003) is currently on hold with Apollo Hospital's insurance desk. "
            "The insurer needs your Dengue NS1/IgM lab report and latest platelet count to confirm inpatient coverage. "
            "Also note your policy started on 2026-10-01 (past the 30-day initial waiting period), and has a 10% co-pay."
        ),
        sla_deadline=now + timedelta(hours=4),
    )
    db.add(claim3)
    db.flush()

    db.add(AuditLog(
        claim_id=claim3.id,
        actor_type="AI_COPILOT",
        actor_name="Claims Copilot v1",
        action="QUERY_RAISED_FOR_MISSING_DOCS",
        previous_stage="PRE_AUTH_SUBMITTED",
        new_stage="QUERY_RAISED",
        previous_owner="INSURER_AI_COPILOT",
        new_owner="HOSPITAL_DESK",
        rationale="Missing Dengue NS1/IgM lab report and serial platelet count required by ICMR-DEN-2023 inpatient criteria.",
    ))
