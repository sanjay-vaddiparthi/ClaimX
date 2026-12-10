-- Synthetic ClaimX test data for the claims, claim_documents, audit_logs,
-- policy_templates, and clinical_guidelines tables.
-- Run only against a development/test database. No real patient data is used.
-- The stable IDs and unique identifiers make this script safe to rerun.

BEGIN;

INSERT INTO policy_templates (
    id, policy_number, insurer_name, plan_name, holder_name,
    policy_start_date, policy_end_date, sum_insured, available_balance,
    room_rent_daily_cap, icu_daily_cap, copay_pct, initial_waiting_days,
    ped_waiting_days, declared_peds, specific_waiting_periods, sub_limits
) VALUES
(
    'd1000000-0000-4000-8000-000000000001', 'TEST-POL-2026-001',
    'Demo Health Assurance', 'Test Silver', 'Test Patient One',
    '2026-01-01', '2027-12-31', 500000, 420000,
    5000, 10000, 10, 30, 1095,
    '[]'::json, '{"cataract":730,"hernia":730}'::json,
    '[{"procedure_keyword":"cataract","max_amount":40000,"clause_id":"TEST-4.2","description":"Test cataract sub-limit."}]'::json
),
(
    'd1000000-0000-4000-8000-000000000002', 'TEST-POL-2026-002',
    'Demo Health Assurance', 'Test Gold', 'Test Patient Two',
    '2026-01-01', '2027-12-31', 750000, 680000,
    7000, 14000, 0, 30, 1095,
    '[]'::json, '{"gallbladder":730}'::json,
    '[{"procedure_keyword":"room rent","max_amount":7000,"clause_id":"TEST-4.4","description":"Test daily room rent limit."}]'::json
)
ON CONFLICT DO NOTHING;

INSERT INTO clinical_guidelines (
    id, condition_code, condition_name, keywords,
    expected_los_min_days, expected_los_typical_days, expected_los_max_days,
    max_icu_days, inpatient_necessity_criteria, required_evidence,
    guideline_source, guideline_clause, notes
) VALUES
(
    'd2000000-0000-4000-8000-000000000001', 'TEST-K35',
    'Test Appendicitis Admission', '["appendicitis","appendectomy","test-k35"]'::json,
    2, 3, 4, 0,
    '["Documented abdominal findings","Imaging supporting diagnosis","Surgical notes"]'::json,
    '["Investigation report","Discharge summary","Prescription"]'::json,
    'ClaimX Demo Clinical Reference', 'TEST-CLIN-01',
    'Synthetic guideline for exercising a routine inpatient claim.'
),
(
    'd2000000-0000-4000-8000-000000000002', 'TEST-K80',
    'Test Gallbladder Surgery Admission', '["cholecystectomy","gallstone","test-k80"]'::json,
    2, 3, 4, 0,
    '["Imaging supporting diagnosis","Procedure documented in operative notes"]'::json,
    '["Investigation report","Discharge summary","Operative notes"]'::json,
    'ClaimX Demo Clinical Reference', 'TEST-CLIN-02',
    'Synthetic guideline for testing extended-stay and billing-review flags.'
),
(
    'd2000000-0000-4000-8000-000000000003', 'TEST-A97',
    'Test Dengue Admission', '["dengue","thrombocytopenia","test-a97"]'::json,
    2, 4, 6, 2,
    '["Positive diagnostic test or documented warning signs","Serial blood counts"]'::json,
    '["Investigation report","Discharge summary","Prescription"]'::json,
    'ClaimX Demo Clinical Reference', 'TEST-CLIN-03',
    'Synthetic guideline for testing a claim waiting for supporting documents.'
)
ON CONFLICT DO NOTHING;

INSERT INTO claims (
    id, claim_number, claim_type, stage, current_owner, pending_action,
    delay_reason, priority, patient_name, patient_age, patient_gender,
    patient_phone, preferred_language, policy_number, hospital_name,
    hospital_id, admission_date, discharge_date, length_of_stay_days,
    icu_days, primary_diagnosis, icd_code, procedures, claimed_amount,
    eligible_amount, approved_amount, deducted_amount, patient_payable_amount,
    overall_decision, confidence_score, completeness_score, missing_documents,
    extracted_summary, coverage_checks, clinical_validation, billing_audit,
    citations, ambiguity_reasons, patient_plain_summary,
    patient_summary_localized, reviewer_decision, reviewer_notes, reviewed_by,
    reviewed_at, sla_deadline, created_at, updated_at
) VALUES
(
    'a1000000-0000-4000-8000-000000000001', 'TEST-CLM-2026-001',
    'DISCHARGE', 'HUMAN_REVIEW', 'CLAIMS_REVIEWER',
    'Reviewer to record the final decision',
    'Waiting for a human reviewer; no automated approval has been made.',
    'NORMAL', 'Test Patient One', 36, 'Female', NULL, 'en',
    'TEST-POL-2026-001', 'Sample City Medical Centre', 'TEST-HOSP-001',
    '2026-11-10', '2026-11-13', 3, 0,
    'Acute Appendicitis', 'K35.8', '["Laparoscopic Appendectomy"]'::json,
    92000, 90000, 0, 2000, 2000,
    'PARTIAL_APPROVE_RECOMMENDED', 0.94, 1.0, '[]'::json,
    '{"patient_name":"Test Patient One","diagnosis":"Acute Appendicitis","policy_number":"TEST-POL-2026-001","hospital_name":"Sample City Medical Centre","requested_amount":92000}'::json,
    '[{"check_name":"Policy active period","status":"COVERED","clause_id":"TEST-2.1","clause_title":"Active coverage","page_reference":"Page 4","reasoning":"The admission date is within the test policy period.","financial_deduction":0},{"check_name":"Room rent limit","status":"COVERED","clause_id":"TEST-4.4","clause_title":"Room rent limit","page_reference":"Page 8","reasoning":"The billed room rate is within the daily limit.","financial_deduction":0},{"check_name":"Non-medical item","status":"PARTIALLY_COVERED","clause_id":"TEST-6.2","clause_title":"Non-medical expenses","page_reference":"Page 15","reasoning":"A small non-medical item is excluded from eligible expenses.","financial_deduction":2000}]'::json,
    '{"guideline_matched":true,"condition_code":"TEST-K35","condition_name":"Test Appendicitis Admission","guideline_source":"ClaimX Demo Clinical Reference","guideline_clause":"TEST-CLIN-01","medical_necessity_status":"APPROPRIATE","los_days":3,"expected_los_range":"2-4 days","los_status":"APPROPRIATE","icu_days":0,"max_guideline_icu_days":0,"icu_status":"APPROPRIATE","missing_clinical_evidence":[],"reasoning":"The stay and supplied evidence are consistent with the synthetic test guideline.","confidence":0.92,"used_llm":false}'::json,
    '{"billing_deductions":0,"anomalies":[],"cross_document_mismatches":[],"line_items":[{"description":"Room rent","category":"room_rent","quantity":3,"unit_price":5000,"amount":15000},{"description":"Surgery and theatre","category":"surgery","quantity":1,"unit_price":56000,"amount":56000},{"description":"Medicines and diagnostics","category":"medical","quantity":1,"unit_price":19000,"amount":19000},{"description":"Non-medical item","category":"consumables","quantity":1,"unit_price":2000,"amount":2000}],"claimed_amount":92000}'::json,
    '[{"source":"Demo Health Assurance (Test Silver)","clause_id":"TEST-6.2","title":"Non-medical expenses","text":"Non-medical items listed in the policy are not eligible for reimbursement.","page_reference":"Page 15"},{"source":"ClaimX Demo Clinical Reference","clause_id":"TEST-CLIN-01","title":"Test Appendicitis Admission","text":"The expected inpatient stay is 2 to 4 days with supporting investigation and discharge records."}]'::json,
    '[]'::json,
    'Your claim information has been received and is waiting for a reviewer. The estimated eligible amount is not a final decision.',
    '{"en":"Your claim information has been received and is waiting for a reviewer. The estimated eligible amount is not a final decision."}'::json,
    NULL, NULL, NULL, NULL,
    '2026-11-28 18:00:00+05:30', '2026-11-14 10:00:00+05:30',
    '2026-11-14 10:00:00+05:30'
),
(
    'a1000000-0000-4000-8000-000000000002', 'TEST-CLM-2026-002',
    'PRE_AUTH', 'QUERY_RAISED', 'HOSPITAL_DESK',
    'Upload the missing prescription and dengue investigation report',
    'The reviewer needs clinical documents before continuing the assessment.',
    'HIGH', 'Test Patient Two', 29, 'Male', NULL, 'en',
    'TEST-POL-2026-002', 'Sample City Medical Centre', 'TEST-HOSP-001',
    '2026-11-20', NULL, NULL, 0,
    'Dengue with low platelet count', 'A97.1',
    '["Inpatient observation and supportive care"]'::json,
    48000, 0, 0, 0, 0,
    'QUERY_RECOMMENDED', 0.72, 0.55,
    '["Prescription","Dengue investigation report","Serial platelet count"]'::json,
    '{"patient_name":"Test Patient Two","diagnosis":"Dengue with low platelet count","policy_number":"TEST-POL-2026-002","hospital_name":"Sample City Medical Centre","requested_amount":48000}'::json,
    '[{"check_name":"Policy active period","status":"COVERED","clause_id":"TEST-2.1","clause_title":"Active coverage","page_reference":"Page 4","reasoning":"The admission date is within the test policy period.","financial_deduction":0},{"check_name":"Required documents","status":"NEEDS_REVIEW","clause_id":"TEST-3.1","clause_title":"Required clinical records","page_reference":"Page 6","reasoning":"The prescription and supporting investigation report are not present.","financial_deduction":0}]'::json,
    '{"guideline_matched":true,"condition_code":"TEST-A97","condition_name":"Test Dengue Admission","guideline_source":"ClaimX Demo Clinical Reference","guideline_clause":"TEST-CLIN-03","medical_necessity_status":"EVIDENCE_INCOMPLETE","los_days":null,"expected_los_range":"2-6 days","los_status":"UNKNOWN","icu_days":0,"max_guideline_icu_days":2,"icu_status":"APPROPRIATE","missing_clinical_evidence":["Investigation report","Prescription"],"reasoning":"Additional clinical evidence is required for review.","confidence":0.75,"used_llm":false}'::json,
    '{"billing_deductions":0,"anomalies":[],"cross_document_mismatches":[],"line_items":[],"claimed_amount":48000}'::json,
    '[{"source":"Demo Health Assurance (Test Gold)","clause_id":"TEST-3.1","title":"Required clinical records","text":"Clinical records should support the requested inpatient care.","page_reference":"Page 6"},{"source":"ClaimX Demo Clinical Reference","clause_id":"TEST-CLIN-03","title":"Test Dengue Admission","text":"Diagnostic testing and serial blood counts support assessment of this admission."}]'::json,
    '["Missing prescription and investigation report prevent a complete clinical assessment."]'::json,
    'We need a few more medical documents before the review can continue. Please ask the hospital to upload them.',
    '{"en":"We need a few more medical documents before the review can continue. Please ask the hospital to upload them."}'::json,
    NULL, NULL, NULL, NULL,
    '2026-11-28 16:00:00+05:30', '2026-11-20 12:00:00+05:30',
    '2026-11-20 12:00:00+05:30'
),
(
    'a1000000-0000-4000-8000-000000000003', 'TEST-CLM-2026-003',
    'DISCHARGE', 'HUMAN_REVIEW', 'CLAIMS_REVIEWER',
    'Review duplicate and above-benchmark billing items',
    'Billing and length-of-stay findings require human review.',
    'URGENT', 'Test Patient Three', 54, 'Female', NULL, 'en',
    'TEST-POL-2026-002', 'Sample Riverside Hospital', 'TEST-HOSP-002',
    '2026-11-02', '2026-11-09', 7, 1,
    'Gallbladder stones', 'K80.2', '["Laparoscopic Cholecystectomy"]'::json,
    248000, 165000, 0, 83000, 83000,
    'NEEDS_HUMAN_REVIEW', 0.63, 0.88, '[]'::json,
    '{"patient_name":"Test Patient Three","diagnosis":"Gallbladder stones","policy_number":"TEST-POL-2026-002","hospital_name":"Sample Riverside Hospital","requested_amount":248000}'::json,
    '[{"check_name":"Policy active period","status":"COVERED","clause_id":"TEST-2.1","clause_title":"Active coverage","page_reference":"Page 4","reasoning":"The admission date is within the test policy period.","financial_deduction":0},{"check_name":"Room rent limit","status":"NEEDS_REVIEW","clause_id":"TEST-4.4","clause_title":"Room rent limit","page_reference":"Page 8","reasoning":"The claimed room rate is above the stated test limit.","financial_deduction":18000}]'::json,
    '{"guideline_matched":true,"condition_code":"TEST-K80","condition_name":"Test Gallbladder Surgery Admission","guideline_source":"ClaimX Demo Clinical Reference","guideline_clause":"TEST-CLIN-02","medical_necessity_status":"NEEDS_REVIEW","los_days":7,"expected_los_range":"2-4 days","los_status":"EXCESSIVE","icu_days":1,"max_guideline_icu_days":0,"icu_status":"UNJUSTIFIED_ICU","missing_clinical_evidence":[],"reasoning":"The stay is longer than the synthetic guideline range; supporting notes should be reviewed.","confidence":0.6,"used_llm":false}'::json,
    '{"billing_deductions":20000,"anomalies":[{"type":"DUPLICATE_LINE_ITEM","severity":"HIGH","item":"Operation theatre charge","amount":18000,"deduction":18000,"reason":"The operation theatre charge appears twice."},{"type":"INFLATED_CHARGE","severity":"HIGH","item":"Surgeon fee","billed_amount":70000,"benchmark_max":52000,"inflation_pct":34.6,"deduction":2000,"reason":"The billed surgeon fee is above the synthetic benchmark."}],"cross_document_mismatches":[{"type":"ROOM_DAYS_EXCEED_LOS","severity":"MEDIUM","reason":"Review billed bed-days against the documented stay."}],"line_items":[{"description":"Room rent","category":"room_rent","quantity":6,"unit_price":8000,"amount":48000},{"description":"Surgeon fee","category":"surgery","quantity":1,"unit_price":70000,"amount":70000},{"description":"Operation theatre charge","category":"surgery","quantity":1,"unit_price":18000,"amount":18000},{"description":"Operation theatre charge","category":"surgery","quantity":1,"unit_price":18000,"amount":18000},{"description":"Diagnostics and medicines","category":"medical","quantity":1,"unit_price":94000,"amount":94000}],"claimed_amount":248000}'::json,
    '[{"source":"Demo Health Assurance (Test Gold)","clause_id":"TEST-4.4","title":"Room rent limit","text":"Room rent above the daily cap may be subject to adjustment.","page_reference":"Page 8"},{"source":"ClaimX Demo Clinical Reference","clause_id":"TEST-CLIN-02","title":"Test Gallbladder Surgery Admission","text":"Routine inpatient stay is expected to be 2 to 4 days; exceptions need supporting notes."}]'::json,
    '["Duplicate operation theatre charge requires verification.","Billed surgeon fee is above the synthetic benchmark.","Length of stay and ICU use need clinical review."]'::json,
    'Your claim is being reviewed because some bill items and the hospital stay need to be checked. A reviewer will make the final decision.',
    '{"en":"Your claim is being reviewed because some bill items and the hospital stay need to be checked. A reviewer will make the final decision."}'::json,
    NULL, NULL, NULL, NULL,
    '2026-11-28 12:00:00+05:30', '2026-11-10 09:00:00+05:30',
    '2026-11-10 09:00:00+05:30'
)
ON CONFLICT DO NOTHING;

INSERT INTO claim_documents (
    id, claim_id, doc_type, filename, content_type, raw_text,
    extracted_data, extraction_confidence, extraction_warnings,
    is_handwritten_or_scanned, uploaded_at
) VALUES
(
    'b1000000-0000-4000-8000-000000000001',
    'a1000000-0000-4000-8000-000000000001',
    'DISCHARGE_SUMMARY', 'test-001-discharge-summary.txt', 'text/plain',
    'DEMO DATA ONLY. Test Patient One, admitted 2026-11-10 and discharged 2026-11-13. Diagnosis: Acute Appendicitis. Laparoscopic appendectomy completed. Recovery was uncomplicated.',
    '{"patient_name":"Test Patient One","admission_date":"2026-11-10","discharge_date":"2026-11-13","diagnosis":"Acute Appendicitis","procedure":"Laparoscopic Appendectomy"}'::json,
    0.96, '[]'::json, false, '2026-11-14 09:00:00+05:30'
),
(
    'b1000000-0000-4000-8000-000000000002',
    'a1000000-0000-4000-8000-000000000001',
    'BILL', 'test-001-itemized-bill.txt', 'text/plain',
    'DEMO DATA ONLY. Sample City Medical Centre bill. Room rent INR 15000; surgery and theatre INR 56000; medicines and diagnostics INR 19000; non-medical item INR 2000. Total INR 92000.',
    '{"patient_name":"Test Patient One","total_amount":92000,"line_items":[{"description":"Room rent","category":"room_rent","quantity":3,"unit_price":5000,"amount":15000},{"description":"Surgery and theatre","category":"surgery","quantity":1,"unit_price":56000,"amount":56000},{"description":"Medicines and diagnostics","category":"medical","quantity":1,"unit_price":19000,"amount":19000},{"description":"Non-medical item","category":"consumables","quantity":1,"unit_price":2000,"amount":2000}]}'::json,
    0.97, '[]'::json, false, '2026-11-14 09:05:00+05:30'
),
(
    'b1000000-0000-4000-8000-000000000003',
    'a1000000-0000-4000-8000-000000000001',
    'PRESCRIPTION', 'test-001-prescription.txt', 'text/plain',
    'DEMO DATA ONLY. Test Patient One. Discharge medication instructions supplied by the treating clinician.',
    '{"patient_name":"Test Patient One","document_type":"Prescription","medication_count":3}'::json,
    0.91, '[]'::json, false, '2026-11-14 09:10:00+05:30'
),
(
    'b1000000-0000-4000-8000-000000000004',
    'a1000000-0000-4000-8000-000000000001',
    'INVESTIGATION_REPORT', 'test-001-investigation-report.txt', 'text/plain',
    'DEMO DATA ONLY. Test Patient One. Abdominal imaging and blood test findings support the documented diagnosis.',
    '{"patient_name":"Test Patient One","findings":"Test findings consistent with diagnosis","report_date":"2026-11-10"}'::json,
    0.93, '[]'::json, false, '2026-11-14 09:15:00+05:30'
),
(
    'b1000000-0000-4000-8000-000000000005',
    'a1000000-0000-4000-8000-000000000002',
    'DISCHARGE_SUMMARY', 'test-002-preauth-note.txt', 'text/plain',
    'DEMO DATA ONLY. Test Patient Two is under observation for dengue with a low platelet count. Additional investigation report and prescription are pending.',
    '{"patient_name":"Test Patient Two","diagnosis":"Dengue with low platelet count","admission_date":"2026-11-20","discharge_date":null}'::json,
    0.82, '["Supporting investigation report not provided"]'::json, false,
    '2026-11-20 12:10:00+05:30'
),
(
    'b1000000-0000-4000-8000-000000000006',
    'a1000000-0000-4000-8000-000000000003',
    'DISCHARGE_SUMMARY', 'test-003-discharge-summary.txt', 'text/plain',
    'DEMO DATA ONLY. Test Patient Three was admitted 2026-11-02 and discharged 2026-11-09 after gallbladder surgery. One ICU day is documented; additional supporting notes should be reviewed.',
    '{"patient_name":"Test Patient Three","admission_date":"2026-11-02","discharge_date":"2026-11-09","diagnosis":"Gallbladder stones","procedure":"Laparoscopic Cholecystectomy","icu_days":1}'::json,
    0.9, '[]'::json, false, '2026-11-10 09:00:00+05:30'
),
(
    'b1000000-0000-4000-8000-000000000007',
    'a1000000-0000-4000-8000-000000000003',
    'BILL', 'test-003-itemized-bill.txt', 'text/plain',
    'DEMO DATA ONLY. Sample Riverside Hospital bill. Room rent INR 48000; surgeon fee INR 70000; operation theatre charge INR 18000 listed twice; diagnostics and medicines INR 94000. Total INR 248000.',
    '{"patient_name":"Test Patient Three","total_amount":248000,"line_items":[{"description":"Room rent","category":"room_rent","quantity":6,"unit_price":8000,"amount":48000},{"description":"Surgeon fee","category":"surgery","quantity":1,"unit_price":70000,"amount":70000},{"description":"Operation theatre charge","category":"surgery","quantity":1,"unit_price":18000,"amount":18000},{"description":"Operation theatre charge","category":"surgery","quantity":1,"unit_price":18000,"amount":18000},{"description":"Diagnostics and medicines","category":"medical","quantity":1,"unit_price":94000,"amount":94000}]}'::json,
    0.95, '[]'::json, false, '2026-11-10 09:10:00+05:30'
)
ON CONFLICT DO NOTHING;

INSERT INTO audit_logs (
    id, claim_id, actor_type, actor_name, action, previous_stage, new_stage,
    previous_owner, new_owner, rationale, details, created_at
) VALUES
(
    'c1000000-0000-4000-8000-000000000001',
    'a1000000-0000-4000-8000-000000000001',
    'HOSPITAL', 'Sample City Medical Centre', 'CLAIM_SUBMITTED',
    NULL, 'HUMAN_REVIEW', NULL, 'CLAIMS_REVIEWER',
    'Synthetic claim packet submitted for reviewer assessment.',
    '{"claim_number":"TEST-CLM-2026-001","documents":["discharge summary","itemized bill","prescription","investigation report"]}'::json,
    '2026-11-14 10:00:00+05:30'
),
(
    'c1000000-0000-4000-8000-000000000002',
    'a1000000-0000-4000-8000-000000000001',
    'AI_COPILOT', 'ClaimX Demo Assistant', 'ASSESSMENT_COMPLETED',
    'HUMAN_REVIEW', 'HUMAN_REVIEW', 'CLAIMS_REVIEWER', 'CLAIMS_REVIEWER',
    'Synthetic assessment completed; the reviewer remains responsible for the decision.',
    '{"confidence":0.94,"completeness":1.0,"recommendation":"PARTIAL_APPROVE_RECOMMENDED"}'::json,
    '2026-11-14 10:05:00+05:30'
),
(
    'c1000000-0000-4000-8000-000000000003',
    'a1000000-0000-4000-8000-000000000002',
    'AI_COPILOT', 'ClaimX Demo Assistant', 'QUERY_RAISED',
    'PRE_AUTH_SUBMITTED', 'QUERY_RAISED', 'INSURER_AI_COPILOT', 'HOSPITAL_DESK',
    'Prescription and investigation report are missing from the synthetic claim packet.',
    '{"claim_number":"TEST-CLM-2026-002","requested_documents":["Prescription","Dengue investigation report","Serial platelet count"]}'::json,
    '2026-11-20 12:15:00+05:30'
),
(
    'c1000000-0000-4000-8000-000000000004',
    'a1000000-0000-4000-8000-000000000003',
    'HOSPITAL', 'Sample Riverside Hospital', 'CLAIM_SUBMITTED',
    NULL, 'HUMAN_REVIEW', NULL, 'CLAIMS_REVIEWER',
    'Synthetic discharge claim submitted with itemized billing.',
    '{"claim_number":"TEST-CLM-2026-003","documents":["discharge summary","itemized bill"]}'::json,
    '2026-11-10 09:15:00+05:30'
),
(
    'c1000000-0000-4000-8000-000000000005',
    'a1000000-0000-4000-8000-000000000003',
    'AI_COPILOT', 'ClaimX Demo Assistant', 'ROUTED_TO_HUMAN_REVIEW',
    'AI_TRIAGE', 'HUMAN_REVIEW', 'INSURER_AI_COPILOT', 'CLAIMS_REVIEWER',
    'Duplicate billing and clinical length-of-stay findings require human assessment.',
    '{"claim_number":"TEST-CLM-2026-003","finding_types":["DUPLICATE_LINE_ITEM","INFLATED_CHARGE","EXCESSIVE_LOS"]}'::json,
    '2026-11-10 09:20:00+05:30'
)
ON CONFLICT DO NOTHING;

COMMIT;
