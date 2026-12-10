# ClaimX

**AI-assisted cashless health-insurance claims management** for patients, hospital teams, claims reviewers, and administrators.

ClaimX brings claim submission, document intake, policy and clinical checks, human review, and patient updates into one application. AI provides supporting analysis; a human reviewer makes the final claim decision.

## Contents

- [What ClaimX does](#what-claimx-does)
- [Technology](#technology)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [Roles and demo access](#roles-and-demo-access)
- [How it works](#how-it-works)
- [Data stores](#data-stores)
- [API overview](#api-overview)
- [Tests](#tests)
- [Troubleshooting](#troubleshooting)

## What ClaimX does

- **Patient workspace:** create and follow claims, view document requirements, ask questions, and update profile details.
- **Hospital workspace:** submit claims and discharge information, upload documents, and respond to reviewer queries.
- **Reviewer workspace:** inspect claim evidence, policy citations, clinical checks, and billing findings before recording a decision.
- **Administrator workspace:** provision staff accounts and manage reference information.
- **Claim evaluation:** consolidate submitted documents; check completeness, policy coverage, clinical evidence, and billing anomalies.
- **Claim journey:** track ownership, pending actions, deadlines, audit history, and plain-language patient updates.
- **Knowledge and assistant:** search uploaded claim/reference material and ask multilingual questions grounded in retrieved content.
- **Digital Twin:** preview the effect of proposed document or claim corrections. Simulations are advisory and do not change the claim.
- **Account security:** email OTP verification for patient sign-up and password recovery; profiles are available to every role.

## Technology

| Area | Components |
| --- | --- |
| API | FastAPI, Pydantic v2, SQLAlchemy |
| Web app | React, TypeScript, Vite, Tailwind CSS |
| Relational data | PostgreSQL/Supabase or local SQLite |
| Document search | ChromaDB with Jina `jina-embeddings-v3` |
| AI features | Google Gemini (`google-genai`) |
| Tests | pytest, FastAPI `TestClient` |

## Run locally

### Prerequisites

- Python 3.11 or later
- Node.js 18 or later and npm
- Optional service credentials: Google Gemini, Jina, SMTP, and PostgreSQL/Supabase

### 1. Configure the backend

From the repository root, create a virtual environment and install Python dependencies:

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `.env` and follow [Configuration](#configuration). For a local-only database, set:

```env
DATABASE_URL=sqlite:///./claims_copilot.db
```

### 2. Start the API

In the repository root:

```powershell
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

The API is available at `http://127.0.0.1:8000`. Interactive API documentation is at `http://127.0.0.1:8000/docs`; health status is at `http://127.0.0.1:8000/health`.

At startup, ClaimX creates missing tables, applies supported schema compatibility updates, seeds empty reference tables, optionally creates a configured bootstrap administrator, and initializes the vector knowledge base.

### 3. Start the web app

In a second terminal:

```powershell
Set-Location frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/health` requests to the local API at port 8000. To check the production frontend build, run `npm run build` from `frontend`.

## Configuration

`.env.example` lists the main provider settings. Copy it to `.env`, then replace placeholders with your own values. Never commit `.env` or share its credentials.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL/Supabase URL, or `sqlite:///./claims_copilot.db` for local development. If a configured remote database is unreachable, the application may fall back to local SQLite. |
| `GEMINI_API_KEY` | Enables server-side Gemini text generation, reasoning, translation, and vision OCR. |
| `GEMINI_LLM_MODEL` | Gemini model used for text generation, claim evaluation, assistant responses, and translation. |
| `GEMINI_OCR_MODEL` | Gemini vision model used to read scanned bills and handwritten documents. |
| `JINA_API_KEY` | Enables Jina embeddings for semantic search and vector indexing. |
| `CHROMA_PERSIST_DIR` | Local ChromaDB persistence directory; defaults to `./chroma_db`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` | Email delivery for registration verification, password-reset OTPs, and staff account credentials. Use the TLS/SSL mode required by your provider. |
| `FRONTEND_BASE_URL` | ClaimX web app URL included in staff credential emails; defaults to `http://localhost:5173`. |
| `JWT_SECRET_KEY` | Signing key for access tokens. Set a unique, long random value outside local development. |
| `DEBUG` | Enables seeded demo users and demo claims when the corresponding tables are empty. Defaults to `true`; set to `false` outside local development. |
| `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`, `INITIAL_ADMIN_NAME` | Optional one-time administrator bootstrap. Set both email and password to create the account. |

Generate a signing key locally with:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Patient registration and password recovery require working SMTP delivery. Public registration is limited to patient accounts; administrators provision staff accounts. Provisioning generates a temporary password, displays it once in the admin screen, and emails it to the new team member. If delivery fails, the account is still created and the password remains visible in the admin screen response.

## Roles and demo access

| Role | Typical access |
| --- | --- |
| `PATIENT` | Own claims, claim updates, assistant, and profile |
| `HOSPITAL_DESK` | Organization claims, uploads, query responses, and reference information |
| `CLAIMS_REVIEWER` | Reviewer queue, claim decisions, audit trail, and reference information |
| `ADMIN` | User provisioning/deactivation, operational workspaces, policy and hospital-rate management, reference documents, and system status |

Admins can activate or deactivate staff accounts; their own account and the last active administrator are protected from deactivation. Policies can be edited or deactivated; hard deletion is blocked while any claim references the policy. Hospital rates can be edited or deleted.

When `DEBUG=true` and the users table is empty, the app seeds these local demo accounts:

| Role | Email | Password |
| --- | --- | --- |
| Claims reviewer | `reviewer@claimscopilot.ai` | `Demo@1234` |
| Hospital desk | `hospital@apollodesk.in` | `Demo@1234` |

Demo credentials are for local testing only. Do not use them in a deployed environment. Demo claims are also seeded only when `DEBUG=true` and the claims table is empty.

The profile page is available to every role. Users can update their name and mobile numbers; non-patient roles can also update their organization. Email and role are read-only in the profile screen. Password recovery uses an email OTP.

## How it works

```mermaid
flowchart LR
    A["Patient or hospital submits claim and documents"] --> B["Extract and index documents"]
    B --> C["Completeness, policy, clinical, and billing checks"]
    C --> D{"Needs more information?"}
    D -->|Yes| E["Query hospital or patient"]
    E --> C
    D -->|No| F["Human reviewer assesses findings"]
    F --> G["Approve, partially approve, query, or reject"]
    G --> H["Claim journey, audit trail, and patient update"]
    H --> I["Settlement after human approval"]
    B --> J["ChromaDB search and grounded assistant"]
```

The evaluation pipeline combines deterministic rules with optional AI assistance. It can flag missing evidence, policy limits and exclusions, clinical evidence gaps, duplicate or inflated charges, and mismatches across documents. Document extraction coverage is the share of expected, document-type-specific fields found; it is not a calibrated probability that extracted values are correct. Claim assessment confidence is a separate composite estimate across policy, clinical, extraction, and completeness checks. AI output is advisory; it does not approve or reject claims.

## Data stores

| Store | Data |
| --- | --- |
| `users` | Account identity, role, organization, and contact details |
| `email_verifications`, `password_resets` | Short-lived, hashed OTP challenges |
| `claims`, `claim_documents`, `audit_logs` | Claim records, submitted evidence, and journey history |
| `policy_templates`, `clinical_guidelines`, `tariff_benchmarks` | Reference rules used during evaluation |
| ChromaDB `claim_documents_index` | Searchable chunks from claim documents |
| ChromaDB `policy_knowledge_base` | Seeded and uploaded reference material |

Reference data is seeded when its table is empty. With `DEBUG=true`, demo users and claims are seeded only when their respective tables are empty.

## API overview

Detailed schemas, parameters, and response examples are available in Swagger at `/docs`.

| Area | Endpoints |
| --- | --- |
| Health | `GET /health` |
| Authentication and profile | `/api/v1/auth`: register, verify/resend email OTP, login/logout, request/reset password, `GET/PATCH /me`, and administrator user provisioning |
| Claims | `/api/v1/claims`: list/create, retrieve/update/delete, dashboard analytics, document upload, evaluate, discharge submission, query response, settlement, journey, patient update, and Digital Twin |
| Reviewer | `/api/v1/reviewer`: queue, claim packet, decision, and audit trail |
| Ingestion and search | `/api/v1/ingestion`: file upload, structured ingestion, knowledge-base upload, semantic search, and vector-store stats |
| Reference data | `/api/v1/reference`: list/create policies, guidelines, and tariffs |
| Assistant | `POST /api/v1/assistant/query` |

## Tests

Run the test suite from the repository root:

```powershell
.\venv\Scripts\python.exe -m pytest -q
```

Some integration tests exercise configured database, Gemini, Jina, and ChromaDB services. Configure the services used by the tests and provide network access before running the full suite.

## Troubleshooting

- **API unavailable from the web app:** start the API on `127.0.0.1:8000`; the Vite development proxy uses that address by default.
- **Unexpected SQLite data:** check `DATABASE_URL` and the API startup logs for a remote database connection failure and fallback.
- **No OTP email:** check the SMTP host, port, sender address, provider authentication, and TLS/SSL settings. Check the API response and backend logs for the delivery reason.
- **No demo accounts or claims:** verify `DEBUG=true`; seeding only occurs when the relevant table is empty.
- **AI or semantic-search features unavailable:** verify the Gemini/Jina keys and inspect `/health`.
