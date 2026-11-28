# AI Cashless Claims, Discharge & Claim-Status Copilot (Backend)

FastAPI backend for end-to-end **cashless hospitalization pre-authorization, discharge approval, billing anomaly detection, policy coverage citation, clinical length-of-stay (LOS) validation, claim journey tracking, plain-language patient updates, real-time document ingestion (ChromaDB + Jina Embeddings), and human-in-the-loop (HITL) reviewer workflows**.

---

## Table of Contents

1. [End-to-End Backend Flow](#end-to-end-backend-flow)
2. [Tech Stack](#tech-stack)
3. [Project Structure](#project-structure)
4. [Database Schema & Vector Collections](#database-schema--vector-collections)
5. [Setup & Installation Instructions](#setup--installation-instructions)
6. [Complete API Endpoint Reference](#complete-api-endpoint-reference)
7. [Quick End-to-End Demo Walkthrough](#quick-end-to-end-demo-walkthrough)
8. [Running Tests](#running-tests)

---

## End-to-End Backend Flow

```mermaid
flowchart TD
    A["Hospital Desk / EHR / Patient Uploads Docs (PDF, TXT, CSV, JSON, Image)"] --> B["Real-Time Ingestion Pipeline (extractor.py + ingestion_service.py)"]
    B --> C["Structured Field Extraction (Regex/CSV/JSON + Xkiro ChatOpenAI)"]
    B --> D["Semantic Chunking + Jina Embeddings (jina-embeddings-v3)"]
    C --> E[("Supabase PostgreSQL (claims, claim_documents, audit_logs)")]
    D --> F[("ChromaDB Persistent Store (claim_documents_index + policy_knowledge_base)")]

    E --> G["AI Copilot Evaluation Pipeline (copilot_pipeline.py)"]
    G --> G1["1. Completeness Check (Pre-Auth vs Discharge Required Docs)"]
    G --> G2["2. Policy Coverage Engine (Waiting Periods, Exclusions, Sub-Limits, Room Rent Cap + Clause Citations)"]
    G --> G3["3. Clinical Necessity & LOS Validator (ICMR/STG Guideline Table + Xkiro Review)"]
    G --> G4["4. Billing Auditor (Inflated Charges, Duplicate Items/Claims, Cross-Doc Mismatches)"]

    G1 & G2 & G3 & G4 --> H["Financial Calculation, Confidence Score & HITL Routing"]
    H -->|"Missing Required Docs"| I["QUERY_RAISED -> Owner: HOSPITAL_DESK"]
    H -->|"AI findings and recommendation"| J["HUMAN_REVIEW -> Owner: CLAIMS_REVIEWER"]

    I -->|"Hospital Responds / Uploads Docs"| G
    J -->|"Reviewer: APPROVE / PARTIAL_APPROVE"| K["PRE_AUTH_APPROVED / DISCHARGE_APPROVED -> Owner: TPA_SETTLEMENT"]
    J -->|"Reviewer: QUERY / REJECT"| L["Immutable Audit Trail + Updated Journey State"]
    K --> M["TPA Settlement (UTR) -> Stage: SETTLED, Owner: COMPLETED"]

    E & F --> N["Claim Journey Tracker, Plain-Language Patient Updates & Multilingual RAG Voice/Chat Assistant"]
```

### How Each Stage Works

1. **Real-Time Ingestion (Structured & Unstructured)**
   - Accepts unstructured files (`.pdf`, `.txt`, `.md`, scanned images) and structured inputs (`.csv`, `.json`, or direct EHR/HMS JSON payloads) via `/api/v1/ingestion/upload` or `/api/v1/ingestion/structured`.
   - Extracts patient details, hospital info, admission/discharge dates, diagnosis/ICD-10, procedures, medications, policy schedule rules, and itemized bill lines using deterministic parsers enhanced with **Xkiro `ChatOpenAI` (`cohere/command-a-reasoning`)**.
   - Splits content into semantic chunks, generates **1024-dim embeddings via Jina (`jina-embeddings-v3`)**, and indexes them into **ChromaDB** while persisting structured metadata in **Supabase PostgreSQL**.

2. **AI Copilot Multi-Engine Evaluation (`POST /api/v1/claims/{id}/evaluate`)**
   - **Document Consolidation & Completeness**: Merges fields from all uploaded documents onto the claim and checks mandatory requirements for `PRE_AUTH` vs `DISCHARGE`/`SETTLEMENT` plus clinical guideline evidence.
   - **Policy Coverage Engine**: Validates policy active window (`CL-2.1`), network hospital status (`CL-5.1`), 30-day initial waiting period (`CL-3.1`), 24-month specific illness waiting period (`CL-3.2`), 36-month PED waiting period (`CL-3.3`), exclusions (`CL-6.1`–`CL-6.12`), IRDAI non-medical consumables (`CL-6.12`), room rent cap & proportionate deduction (`CL-4.1`), procedure sub-limits (`CL-4.2.*`), and sum insured balance. Supports both pre-stored policies and ad-hoc uploaded `POLICY` documents.
   - **Clinical Necessity & Length-of-Stay (LOS) Validator**: Matches ICD-10 / clinical keywords against the `clinical_guidelines` table (expected min/typical/max LOS, max ICU days, necessity criteria, required diagnostic evidence) and runs an optional Xkiro AI clinical cross-check.
   - **Billing Auditor**: Flags duplicate line items, inflated charges (>20% above max tariff benchmark), duplicate claim submissions across existing claims, bill total mismatches, patient name/date mismatches, room days > LOS, ICU day mismatches, and billed surgery vs documented procedure mismatches.
   - **Confidence Scoring & Human-in-the-Loop (HITL) Routing**: Computes weighted `confidence_score` and `ambiguity_reasons`. Incomplete claims request missing documents; complete claims go to `HUMAN_REVIEW` with AI findings and recommendations. AI never issues the final approval or rejection, and settlement requires a recorded human reviewer approval.

3. **Claim Journey Tracking, Plain-Language Patient Updates & Multilingual RAG Assistant**
   - Tracks `stage`, `current_owner` (`HOSPITAL_DESK`, `PATIENT`, `INSURER_AI_COPILOT`, `CLAIMS_REVIEWER`, `TPA_SETTLEMENT`, `COMPLETED`), `pending_action`, `delay_reason`, `sla_deadline`, and chronological `audit_logs`.
   - Generates clear plain-language updates (covered amount, deductions, missing items, estimated patient payable) in English or localized languages (`en`, `hi`, `ta`, `te`, `kn`, `mr`, `bn`).
   - `/api/v1/assistant/query` performs semantic RAG retrieval over ChromaDB (`claim_documents_index` + `policy_knowledge_base`) using Jina `retrieval.query` embeddings and answers patient/hospital voice or chat questions via Xkiro LLM.

4. **Human Reviewer-in-the-Loop Workflow**
   - Claims reviewers view prioritized queues (`/api/v1/reviewer/queue`), inspect full claim packets with clause citations and anomaly flags, and issue `APPROVE`, `PARTIAL_APPROVE`, `QUERY` (returning ownership to `HOSPITAL_DESK` or `PATIENT`), or `REJECT` decisions — every transition is appended to the immutable `audit_logs` table.

5. **Claim Digital Twin**
   - The Digital Twin screen previews how simulated document uploads, room-category corrections, and duplicate-charge reconciliation affect readiness, findings, and estimated amounts. Simulations do not modify the claim or audit trail; readiness is advisory and does not predict or guarantee approval.

---

## Tech Stack

- **Web Framework**: FastAPI + Uvicorn + Pydantic v2
- **Relational Database**: Supabase PostgreSQL (via SQLAlchemy 2.0 + `psycopg2-binary`, with automatic local SQLite fallback if primary DB is unreachable)
- **LLM Reasoning & Extraction**: Xkiro OpenAI-compatible API (`cohere/command-a-reasoning`) via `langchain-openai` (`ChatOpenAI`)
- **Vector Database & Embeddings**: ChromaDB (`PersistentClient`) + Jina Embeddings API (`jina-embeddings-v3`, 1024 dimensions)
- **Document Parsing**: `pypdf` (PDF), Python `csv`/`json` (structured files), `Pillow` + Vision `ChatOpenAI` (image handling)
- **Testing**: `pytest` + FastAPI `TestClient`

---

## Project Structure

```text
Hexa_Designathon/
├── .env                          # Local secrets (git-ignored)
├── .env.example                  # Template environment variables for collaborators
├── .gitignore                    # Ignores .env, venv/, chroma_db/, caches, local DBs
├── requirements.txt              # All Python dependencies
├── README.md                     # Project documentation
├── app/
│   ├── main.py                   # FastAPI app, CORS, lifespan startup seeding, global error handlers
│   ├── core/
│   │   ├── config.py             # Pydantic settings (Xkiro, Supabase DB, Jina, ChromaDB, thresholds)
│   │   ├── database.py           # SQLAlchemy engine, SSL/pooling, SQLite fallback, get_db dependency
│   │   └── llm.py                # ChatOpenAI client wrapper (text, JSON, vision)
│   ├── models/
│   │   └── db_models.py          # ORM models (Claim, ClaimDocument, PolicyTemplate, ClinicalGuideline, TariffBenchmark, AuditLog)
│   ├── schemas/
│   │   ├── claim.py              # Claim, lifecycle, journey, patient update, dashboard schemas
│   │   ├── document.py           # Document upload & extraction response schemas
│   │   ├── ingestion.py          # Real-time ingestion, structured payload, vector search & stats schemas
│   │   ├── review.py             # Reviewer queue & adjudication decision schemas
│   │   └── reference.py          # Policy, guideline, tariff, and multilingual assistant schemas
│   ├── services/
│   │   ├── extractor.py          # Multi-format parser (PDF, text, JSON, policy schedule, vision)
│   │   ├── vector_store.py       # JinaEmbedder (jina-embeddings-v3) + ChromaDB PersistentClient manager
│   │   ├── ingestion_service.py  # Structured (CSV/JSON) & unstructured (PDF/TXT/Image) chunking & indexing
│   │   ├── policy_engine.py      # Deterministic policy coverage checks with exact clause citations
│   │   ├── clinical_validator.py # Medical necessity, diagnostic evidence, ICU & LOS validation
│   │   ├── billing_auditor.py    # Inflated tariff, duplicate item/claim, and cross-doc mismatch detection
│   │   ├── copilot_pipeline.py   # Orchestrator: completeness, scoring, HITL routing, patient updates
│   │   ├── reviewer_service.py   # Reviewer queue filtering, decisions, and audit logging
│   │   └── seed_data.py          # Idempotent startup seeding (policies, guidelines, tariffs, 3 demo claims)
│   └── api/
│       ├── deps.py               # Shared claim lookup dependency (by UUID or claim_number)
│       └── routes/
│           ├── health.py         # /health (DB, Xkiro, ChromaDB + Jina status)
│           ├── ingestion.py      # /api/v1/ingestion/* (real-time upload, structured, KB, search, stats)
│           ├── claims.py         # /api/v1/claims/* (CRUD, docs, evaluate, lifecycle, status, patient, dashboard)
│           ├── reviewer.py       # /api/v1/reviewer/* (queue, packet, decide, audit trail)
│           ├── reference.py      # /api/v1/reference/* (policies, guidelines, tariffs)
│           └── assistant.py      # /api/v1/assistant/query (multilingual RAG voice/chat)
└── tests/
    └── test_api.py               # End-to-end automated test suite
```

---

## Database Schema & Vector Collections

### PostgreSQL Tables (Supabase)

| Table | Purpose |
| :--- | :--- |
| `email_verifications` | Short-lived pending patient signups; stores only a keyed code hash, password hash, expiry, and failed-attempt count. Removed after successful verification. |
| `claims` | Core pre-auth/discharge/settlement claim record, financials, AI evaluation JSONs, journey state (`stage`, `current_owner`, `pending_action`, `delay_reason`, `sla_deadline`), and reviewer outcome |
| `claim_documents` | Uploaded structured/unstructured documents, raw text, `extracted_data`, `extraction_confidence`, warnings, and scan flags |
| `audit_logs` | Immutable chronological trail of all system, AI Copilot, hospital, patient, and human reviewer actions |
| `policy_templates` | Insurer policy rules: sum insured, room/ICU caps, co-pay, waiting periods, sub-limits, exclusions, network hospitals, and clause text dictionary |
| `clinical_guidelines` | Evidence-based LOS table (`expected_los_min/typical/max_days`, `max_icu_days`), inpatient necessity criteria, required evidence, and ICMR/STG citations |
| `tariff_benchmarks` | Standard and max allowed hospital rates by category (`room_rent`, `icu`, `surgery`, `diagnostics`, `pharmacy`, `consultation`, `consumables`) |

### ChromaDB Collections (`./chroma_db`)

| Collection | Embedding Model | Contents |
| :--- | :--- | :--- |
| `claim_documents_index` | `jina-embeddings-v3` (1024-dim, cosine) | Chunked structured & unstructured uploaded claim documents with `claim_id`, `claim_number`, `document_id`, `doc_type`, and `format_type` metadata |
| `policy_knowledge_base` | `jina-embeddings-v3` (1024-dim, cosine) | Auto-seeded policy clauses, exclusions, clinical guidelines, plus any uploaded policy/guideline PDFs/CSVs/JSONs |

### Pre-Seeded Demo Data (Auto-Created on Startup if Empty)
- **Policies**: `POL-STAR-2025-8891` (StarCare Gold Floater) and `POL-HDFC-2026-4410` (HDFC Ergo Optima Secure Plus)
- **Clinical Guidelines**: `K35` (Appendicitis), `A97` (Dengue), `J18` (Pneumonia), `K80` (Cholelithiasis), `I21` (ACS/Angioplasty), `M17` (Total Knee Replacement)
- **Demo Claims**:
  - `CLM-2026-0001` — Clean laparoscopic appendectomy discharge (AI assessment recommends approval; a human reviewer must decide)
  - `CLM-2026-0002` — High-risk cholecystectomy in `HUMAN_REVIEW` (8-day LOS + 2 ICU days vs 4-day max, inflated surgeon fee, duplicate OT charge, 24-month waiting period risk)
  - `CLM-2026-0003` — Dengue pre-auth stalled in `QUERY_RAISED` (`HOSPITAL_DESK`) waiting on NS1/IgM and serial platelet lab reports

---

## Setup & Installation Instructions

### Prerequisites
- Python **3.11+**
- A **Supabase PostgreSQL** database URI (Session Pooler URI recommended on IPv4 networks)
- **Xkiro API Key** (OpenAI-compatible endpoint)
- **Jina AI API Key** (`jina-embeddings-v3`)

### 1. Clone the Repository
```powershell
git clone <YOUR_REPO_URL>
cd Hexa_Designathon
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your credentials:
```powershell
Copy-Item .env.example .env
```

Edit `.env`:
```env
DEBUG=false
JWT_SECRET_KEY=replace_with_a_long_random_secret
INITIAL_ADMIN_EMAIL=admin@example.com
INITIAL_ADMIN_PASSWORD=replace_with_a_unique_strong_password
INITIAL_ADMIN_NAME=Claims Platform Administrator

XKIRO_API_KEY=your_xkiro_api_key_here
XKIRO_BASE_URL=https://api.xkiro.com/v1
XKIRO_MODEL=cohere/command-a-reasoning

# Use Supabase Session Pooler URI on IPv4 networks; URL-encode special chars in password (e.g. @ -> %40)
DATABASE_URL=postgresql://postgres.<project_ref>:<url_encoded_password>@aws-1-<region>.pooler.supabase.com:5432/postgres

JINA_API_KEY=your_jina_api_key_here
JINA_EMBEDDING_MODEL=jina-embeddings-v3

# Email verification for patient sign-up (SMTP credentials from your mail provider)
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USERNAME=your_smtp_username
SMTP_PASSWORD=your_smtp_password
SMTP_FROM_EMAIL=no-reply@example.com
SMTP_USE_TLS=true
SMTP_USE_SSL=false
CHROMA_PERSIST_DIR=./chroma_db
```

### 3. Create & Activate the Virtual Environment (`venv`)
```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```

*(On macOS/Linux: `source venv/bin/activate`)*

### 4. Install Dependencies Inside `venv`
```powershell
.\venv\Scripts\python.exe -m pip install --upgrade pip
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

### 5. Start the FastAPI Backend (Inside `venv`)
```powershell
.\venv\Scripts\uvicorn.exe app.main:app --reload --host 0.0.0.0 --port 8000
```

On first startup, the server automatically:
1. Connects to Supabase PostgreSQL (`mode: "primary"`).
2. Creates or upgrades the claims ownership columns needed for scoped access.
3. Creates the configured initial administrator if the account does not already exist.
4. Seeds reference policies, clinical guidelines, tariffs, and demo claims if empty.
5. Indexes policy clauses and clinical guidelines into ChromaDB (`./chroma_db`) via Jina `jina-embeddings-v3`.

Public registration creates patient accounts only and requires a one-time email code. Configure the SMTP settings above before enabling sign-up; accounts are created only after the code is verified. Codes expire after 10 minutes, can be resent after 60 seconds, and allow five verification attempts. Administrators provision hospital-desk and reviewer accounts from **Team access** in the application. Hospital users can access claims associated with their assigned organization; patients can access claims linked to their account. Set `DEBUG=true` only for local development if you need the seeded demo accounts and claims.

### 6. Verify Health & Interactive Docs
- **Health Check**: `http://127.0.0.1:8000/health`
- **Swagger UI**: `http://127.0.0.1:8000/docs`
- **ReDoc**: `http://127.0.0.1:8000/redoc`

---

## Complete API Endpoint Reference

### 1. Root & Health

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Service metadata and links to `/docs` and `/health`. |
| `GET` | `/health` | Verifies live database connectivity (`mode: "primary"` or `"sqlite_fallback"`), Xkiro LLM configuration, and ChromaDB + Jina vector store stats (`claim_documents_chunks`, `knowledge_base_chunks`). |

---

### 2. Real-Time Ingestion & Semantic Vector Search (`/api/v1/ingestion`)

| Method | Endpoint | Description & Key Parameters |
| :--- | :--- | :--- |
| `POST` | `/api/v1/ingestion/upload` | **Real-time multi-file upload** (`multipart/form-data`). Accepts one or more structured (`.json`, `.csv`) and/or unstructured (`.pdf`, `.txt`, `.md`, `.png/.jpg/.jpeg/.webp`) files via `files`. Optional form fields: `claim_id_or_number` (omit to auto-create a new claim), `claim_type` (`PRE_AUTH`/`DISCHARGE`/`SETTLEMENT`), `doc_type` (`AUTO` or explicit type), `use_llm` (`true`/`false`), `auto_evaluate` (`true`/`false`). Persists to Supabase PostgreSQL, embeds chunks with Jina `jina-embeddings-v3`, and indexes into ChromaDB. |
| `POST` | `/api/v1/ingestion/structured` | **Real-time structured JSON ingestion** (`application/json`). Body: `claim_id_or_number` (optional), `claim_type`, `doc_type`, `source_name`, `payload` (structured EHR/HMS/bill/policy/lab JSON object), `auto_evaluate`, `use_llm`. Stores in PostgreSQL and indexes logical semantic chunks into ChromaDB via Jina. |
| `POST` | `/api/v1/ingestion/knowledge-base/upload` | **Knowledge base upload** (`multipart/form-data`). Uploads insurer policy wordings, clinical guidelines, or tariff files (`.pdf`, `.json`, `.csv`, `.txt`) into the shared `policy_knowledge_base` ChromaDB collection. Form fields: `file`, `category` (`POLICY_DOCUMENT` / `CLINICAL_GUIDELINE` / `TARIFF_SCHEDULE`). |
| `POST` | `/api/v1/ingestion/search` | **Semantic RAG search** (`application/json`). Embeds `query` via Jina (`retrieval.query`) and searches ChromaDB. Body: `query`, `collection` (`claims` / `knowledge_base` / `all`), `claim_id_or_number` (optional), `doc_type` (optional), `top_k` (`1-20`). Returns ranked chunks with cosine similarity scores and metadata. |
| `GET` | `/api/v1/ingestion/stats` | Returns live ChromaDB connection status, persistence path, Jina configuration, `embedding_model`, and chunk counts for both collections. |

---

### Authentication & Email Verification (`/api/v1/auth`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Starts patient signup and emails a six-digit code. Requires SMTP configuration; returns no access token before verification. |
| `POST` | `/api/v1/auth/verify-email` | Verifies `{ "email": "...", "verification_code": "123456" }`, creates the patient account, and returns a JWT. Codes expire in 10 minutes and allow five attempts. |
| `POST` | `/api/v1/auth/resend-verification` | Resends a code for a pending signup, subject to a 60-second cooldown. |
| `POST` | `/api/v1/auth/login` | Logs in using the verified account's email and password. |

### 3. Claims, Documents, Copilot Evaluation & Lifecycle (`/api/v1/claims`)

| Method | Endpoint | Description & Key Parameters |
| :--- | :--- | :--- |
| `GET` | `/api/v1/claims` | List all claims ordered by `updated_at` desc. Optional query filters: `stage`, `current_owner`, `claim_type`, `priority`. |
| `POST` | `/api/v1/claims` | Create a new claim (`PRE_AUTH`, `DISCHARGE`, or `SETTLEMENT`). Auto-generates `CLM-2026-XXXX`, sets SLA deadline, and logs initial `CLAIM_CREATED` audit entry. |
| `GET` | `/api/v1/claims/analytics/dashboard` | Operational KPIs for hospital/insurer dashboards: `total_claims`, `by_stage`, `by_owner`, `by_priority`, `pending_human_review`, `queries_waiting_on_hospital_or_patient`, `sla_overdue_count`, financial totals (`claimed`, `eligible`, `approved`, `deducted`), `average_confidence_score`, `average_completeness_score`. |
| `GET` | `/api/v1/claims/{claim_id_or_number}` | Retrieve full claim packet (lookup by UUID or `CLM-2026-XXXX`): patient/hospital fields, extracted summary, policy coverage checks with citations, clinical/LOS validation, billing audit, missing docs, patient summary, all documents, and audit trail. |
| `PATCH` | `/api/v1/claims/{claim_id_or_number}` | Partially update claim metadata (patient info, dates, diagnosis, ICD code, procedures, claimed amount, priority, preferred language). Auto-recomputes `length_of_stay_days` and records `CLAIM_UPDATED` audit log. |
| `DELETE` | `/api/v1/claims/{claim_id_or_number}` | Delete a claim (cascades `claim_documents` & `audit_logs` in PostgreSQL and removes all vectors for that claim from ChromaDB). |
| `POST` | `/api/v1/claims/{claim_id_or_number}/documents/text` | Ingest raw text or JSON string directly onto an existing claim. Body: `doc_type`, `filename`, `raw_text`, `is_handwritten_or_scanned`. Query param: `use_llm` (default `true`). Extracts fields, saves to PostgreSQL, and indexes into ChromaDB. |
| `POST` | `/api/v1/claims/{claim_id_or_number}/documents/upload` | Single-file multipart upload onto an existing claim (`file`, `doc_type`, `is_handwritten_or_scanned`, `use_llm`). Supports `.pdf`, `.txt`, `.csv`, `.json`, and images; indexes into ChromaDB. |
| `DELETE` | `/api/v1/claims/{claim_id_or_number}/documents/{doc_id}` | Remove a specific document from a claim in PostgreSQL, delete its chunks from ChromaDB, and log `DOCUMENT_DELETED`. |
| `POST` | `/api/v1/claims/{claim_id_or_number}/evaluate` | Run the full **AI Copilot evaluation pipeline** (consolidation, completeness, policy coverage + citations, clinical/LOS validation, billing audit, financial calculation, confidence/HITL routing, plain-language summary, audit log). Optional body: `{"use_llm": true, "target_language": "en"}`. |
| `POST` | `/api/v1/claims/{claim_id_or_number}/digital-twin` | Preview a non-persistent readiness simulation. Body accepts `uploaded_document_types`, `corrected_room_category`, and `reconciled_anomaly_indices`; response compares original and simulated issues and amounts. This is advisory and never changes claim data or determines approval. |
| `POST` | `/api/v1/claims/{claim_id_or_number}/submit-discharge` | Transition a pre-auth claim to `DISCHARGE_SUBMITTED`. Body: `discharge_date`, `icu_days` (optional), `final_bill_amount` (optional), `submitted_by`, `notes`. |
| `POST` | `/api/v1/claims/{claim_id_or_number}/respond-query` | Hospital or patient submits a response to an open `QUERY_RAISED`. Body: `responder_type` (`HOSPITAL`/`PATIENT`), `responder_name`, `response_notes`, `auto_reevaluate` (default `true`), `use_llm`. |
| `POST` | `/api/v1/claims/{claim_id_or_number}/settle` | Finalize cashless settlement for an approved claim (`SETTLED` / `COMPLETED`). Body: `utr_reference`, `settled_amount` (optional), `settled_by`, `notes`. |
| `GET` | `/api/v1/claims/{claim_id_or_number}/status` | **Claim Journey Tracker** view returning `stage`, `current_owner`, `pending_action`, `delay_reason`, `priority`, `sla_deadline`, `overall_decision`, `confidence_score`, `completeness_score`, `missing_documents`, and chronological `timeline`. |
| `GET` | `/api/v1/claims/{claim_id_or_number}/patient-update` | **Plain-Language Patient Update**. Optional query param: `?language=en\|hi\|ta\|te\|kn\|mr\|bn`. Translates & caches localized update via Xkiro LLM and returns `missing_items`, `claimed_amount`, `estimated_covered_amount`, `estimated_patient_owed`, and `deduction_reasons`. |

---

### 4. Human Claims Reviewer-in-the-Loop Workflow (`/api/v1/reviewer`)

| Method | Endpoint | Description & Key Parameters |
| :--- | :--- | :--- |
| `GET` | `/api/v1/reviewer/queue` | List claims currently awaiting human review (`HUMAN_REVIEW` / `CLAIMS_REVIEWER`). Optional query param: `?include_all_open=true` to show all non-closed claims. |
| `GET` | `/api/v1/reviewer/claims/{claim_id_or_number}` | Retrieve full reviewer adjudication packet (same rich structure as claim detail). |
| `POST` | `/api/v1/reviewer/claims/{claim_id_or_number}/decide` | Submit human reviewer decision. Body: `decision` (`APPROVE` \| `PARTIAL_APPROVE` \| `QUERY` \| `REJECT`), `reviewer_name`, `notes`, `approved_amount` (optional), `requested_items` (list for `QUERY`), `query_target_owner` (`HOSPITAL_DESK` \| `PATIENT`), `cited_clauses`. Updates stage, owner, patient summary, and logs immutable `AuditLog`. |
| `GET` | `/api/v1/reviewer/claims/{claim_id_or_number}/audit-trail` | Return the full immutable audit log array for the specified claim. |

---

### 5. Reference Rules, Clinical Guidelines & Tariffs (`/api/v1/reference`)

| Method | Endpoint | Description & Key Parameters |
| :--- | :--- | :--- |
| `GET` | `/api/v1/reference/policies` | List all health insurance policy templates with clauses, waiting periods, exclusions, sub-limits, and network hospitals. |
| `POST` | `/api/v1/reference/policies` | Create a new policy template (returns `409` if `policy_number` already exists). |
| `GET` | `/api/v1/reference/guidelines` | List all clinical guidelines & length-of-stay (LOS) benchmark rows. |
| `POST` | `/api/v1/reference/guidelines` | Add a new clinical LOS guideline entry (returns `409` if `condition_code` exists). |
| `GET` | `/api/v1/reference/tariffs` | List all standard hospital tariff benchmarks used by the billing auditor. |
| `POST` | `/api/v1/reference/tariffs` | Add a new tariff benchmark item (returns `409` if `item_code` exists). |

---

### 6. Multilingual Voice / Chat Status Assistant (`/api/v1/assistant`)

| Method | Endpoint | Description & Key Parameters |
| :--- | :--- | :--- |
| `POST` | `/api/v1/assistant/query` | Multilingual RAG-powered Q&A endpoint for voice transcripts or chat queries. Body: `claim_number_or_id`, `question`, `language` (`en`, `hi`, `ta`, `te`, `kn`, `mr`, `bn`), `is_voice_transcript` (`true`/`false`). Retrieves top ChromaDB chunks via Jina embeddings, invokes Xkiro LLM, and returns grounded `answer` + `structured_status` (including `retrieved_rag_chunks`). |

---

## Quick End-to-End Demo Walkthrough

With the server running at `http://127.0.0.1:8000`:

1. **Check System Health (DB + Xkiro + ChromaDB + Jina)**
   ```powershell
   curl http://127.0.0.1:8000/health
   ```
2. **Evaluate Seeded Clean Discharge Claim (`CLM-2026-0001`)**
   ```powershell
   curl -X POST http://127.0.0.1:8000/api/v1/claims/CLM-2026-0001/evaluate -H "Content-Type: application/json" -d '{"use_llm": true}'
   ```
3. **Inspect Reviewer Queue (Shows Flagged Anomaly Claim `CLM-2026-0002`)**
   ```powershell
   curl http://127.0.0.1:8000/api/v1/reviewer/queue
   ```
4. **Semantic Search Across ChromaDB via Jina Embeddings**
   ```powershell
   curl -X POST http://127.0.0.1:8000/api/v1/ingestion/search -H "Content-Type: application/json" -d '{"query": "room rent cap proportionate deduction", "collection": "all", "top_k": 3}'
   ```
5. **Ask Multilingual Assistant in Hindi**
   ```powershell
   curl -X POST http://127.0.0.1:8000/api/v1/assistant/query -H "Content-Type: application/json" -d '{"claim_number_or_id": "CLM-2026-0002", "question": "Why is my claim delayed?", "language": "hi", "is_voice_transcript": true}'
   ```

---

## Running Tests

Run the full automated test suite inside `venv` (tests live Supabase PostgreSQL, ChromaDB, Jina `jina-embeddings-v3`, Xkiro `ChatOpenAI`, lifecycle transitions, anomaly detection, reviewer workflow, and cleans up test claims automatically):

```powershell
.\venv\Scripts\pytest.exe -v
```
