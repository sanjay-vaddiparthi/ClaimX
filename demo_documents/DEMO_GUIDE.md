# ClaimX Demo Runbook

All records in this folder are synthetic. The PDFs are searchable training samples for a local ClaimX demonstration only; they are not medical records, insurance documents, or valid claim evidence. Each PDF is visibly marked "SYNTHETIC DEMO ONLY - NOT FOR SUBMISSION."

## Before the demo

1. Start the API and frontend as described in the repository README.
2. Use a local development database with `DEBUG=true`. The demo policy `POL-STAR-2025-8891` is seeded when the policy table is empty. Demo staff accounts are seeded only if the users table is empty; see **Roles and demo access** in the repository README for the local credentials.
3. Sign in as a hospital desk user or administrator to create claims and upload documents. For review actions, use a claims reviewer or administrator account.
4. Open **Claims → Create claim**. Create each claim as a **Final bill review (DISCHARGE)** claim and use the case details below.
5. On each claim, open **Documents** and upload the listed `.pdf` files one at a time, selecting the matching document type. The files contain selectable text (not scanned images); the application extracts it from PDFs before running its field extractor. Leave **This is a scan or handwritten document** and **Use AI to read the document** unchecked. On the claim details screen, turn off **Use AI to help check details** before evaluating for the most repeatable demonstration. Deterministic extraction, confidence scores, policy checks, citations, status routing, and audit history still run.
6. Return to claim details and select **Evaluate claim** after all documents for that scenario have been uploaded.

The evaluator uses the supplied claim fields as well as extracted document content. Keep names, policy numbers, dates, diagnosis, hospital, and amount consistent between the claim form and its documents.

## Synthetic claim details

Use these values in **Create claim** for each case. The hospital desk role uses its assigned organization automatically.

| Field | Scenario 1: Clean | Scenario 2: Missing summary | Scenario 3: Duplicate charge |
| --- | --- | --- | --- |
| Claim type | Final bill review (`DISCHARGE`) | Final bill review (`DISCHARGE`) | Final bill review (`DISCHARGE`) |
| Patient | K Santhosh, 25, Male | K Santhosh, 25, Male | K Santhosh, 25, Male |
| Patient phone | `+1-202-555-0101` | `+1-202-555-0101` | `+1-202-555-0101` |
| Policy | `POL-STAR-2025-8891` | `POL-STAR-2025-8891` | `POL-STAR-2025-8891` |
| Hospital | Apollo Specialty Hospital, Bengaluru | Apollo Specialty Hospital, Bengaluru | Apollo Specialty Hospital, Bengaluru |
| Hospital ID | `HOSP-BLR-001` | `HOSP-BLR-001` | `HOSP-BLR-001` |
| Admission → discharge | 2026-11-20 → 2026-11-23 | 2026-11-22 → 2026-11-25 | 2026-11-24 → 2026-11-27 |
| Diagnosis / ICD-10 | Acute Appendicitis / `K35.8` | Acute Appendicitis / `K35.8` | Acute Appendicitis / `K35.8` |
| Procedure | Laparoscopic Appendectomy | Laparoscopic Appendectomy | Laparoscopic Appendectomy |
| Amount | INR 79,000 | INR 79,000 | INR 83,800 |
| ICU days | 0 | 0 | 0 |

Use English as the preferred language. The phone numbers use the reserved 555-01xx range for fictional examples.

## Scenario 1 — clean claim

Upload all three PDFs:

- `scenario-1-clean/scenario-1-discharge-summary.pdf` as **DISCHARGE_SUMMARY**
- `scenario-1-clean/scenario-1-final-bill.pdf` as **BILL**
- `scenario-1-clean/scenario-1-clinical-evidence.pdf` as **LAB_REPORT**

Expected result: complete packet, no duplicate or inflated charges, active policy, and a human-review recommendation such as `APPROVE_RECOMMENDED`. The system does **not** make the final approval.

Demo sequence:

1. Open the **Documents** section and point out each extraction-confidence score.
2. Evaluate the claim; show the policy checks and clause citations (for example `CL-2.1`, `CL-3.1`, and `CL-5.1`).
3. Open the claim journey to show ownership and status history.
4. As a reviewer, open the claim from **To review**, inspect the evidence, and record an **Approve** decision with a short note.
5. Refresh the claim and audit history to show the reviewer decision and the next settlement owner.

## Scenario 2 — missing discharge summary

Upload only these two PDFs:

- `scenario-2-missing-summary/scenario-2-final-bill.pdf` as **BILL**
- `scenario-2-missing-summary/scenario-2-clinical-evidence.pdf` as **LAB_REPORT**

Do **not** upload a discharge-summary file. This omission is intentional.

Expected result: the evaluator identifies the missing signed discharge summary and routes the claim to `QUERY_RAISED` / `HOSPITAL_DESK` for additional information.

Demo sequence:

1. Evaluate and show the missing-document list, completeness score, pending action, and status owner.
2. As a reviewer, turn on **Show all open claims** in the reviewer queue to find this query-stage claim.
3. Open it and record a reviewer **Query** asking for the signed discharge summary and operative course. This adds a human action to the audit history.
4. If you want to complete this case after the demo, prepare a separate synthetic discharge summary matching K Santhosh and the Scenario 2 dates (2026-11-22 to 2026-11-25). It is intentionally not included, so the missing-document result remains easy to reproduce.

## Scenario 3 — duplicate billing line

Upload all three PDFs:

- `scenario-3-billing-anomaly/scenario-3-discharge-summary.pdf` as **DISCHARGE_SUMMARY**
- `scenario-3-billing-anomaly/scenario-3-final-bill-duplicate.pdf` as **BILL**
- `scenario-3-billing-anomaly/scenario-3-clinical-evidence.pdf` as **LAB_REPORT**

Expected result: the bill contains two identical Diagnostic Panel charges. The billing audit should flag `DUPLICATE_LINE_ITEM` as a high-severity anomaly and route the claim to `HUMAN_REVIEW`.

Demo sequence:

1. Open the claim’s billing audit and point out the duplicate item, amount, and explanation.
2. Show that the evaluator also records policy and clinical evidence rather than treating the duplicate as an automatic rejection.
3. Open the reviewer packet; record a **Query** requesting a reconciled bill and explanation for the duplicate Diagnostic Panel charge.
4. Show the updated claim status, current owner, reviewer action, and audit entry.

## Demo checklist

- **Extraction confidence:** open each claim’s document list after upload.
- **Policy clause citations:** inspect coverage checks and citations on the claim detail screen.
- **Status tracking:** use the claim detail and journey views before and after each evaluation/reviewer action.
- **Reviewer actions:** use the reviewer queue and record an approval or query.
- **Audit history:** refresh/open the audit trail after every action; distinguish `AI_EVALUATION_COMPLETED` from `REVIEWER_APPROVE` or `REVIEWER_QUERY`.

## Files

```text
demo_documents/
├── DEMO_GUIDE.md
├── scenario-1-clean/
│   ├── scenario-1-clinical-evidence.pdf
│   ├── scenario-1-discharge-summary.pdf
│   └── scenario-1-final-bill.pdf
├── scenario-2-missing-summary/
│   ├── scenario-2-clinical-evidence.pdf
│   └── scenario-2-final-bill.pdf
└── scenario-3-billing-anomaly/
    ├── scenario-3-clinical-evidence.pdf
    ├── scenario-3-discharge-summary.pdf
    └── scenario-3-final-bill-duplicate.pdf
```

Text source copies are also present beside the PDFs for troubleshooting; upload the `.pdf` files listed above.
