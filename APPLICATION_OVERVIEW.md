# ClaimX Application Overview

This document describes the behavior implemented in the current source tree. It is based on the React routes and components, FastAPI route handlers, SQLAlchemy models, service functions, and configuration files. Where the UI exposes a concept without a corresponding backend capability, that limitation is called out rather than assumed to work.

## 1. Application Overview

ClaimX is a web application for tracking cashless health-insurance pre-authorization and discharge claims. Patients can submit and follow their own claims; hospital desk staff can create and update claim packets and upload supporting documents; claims reviewers assess automated findings and record final decisions; administrators manage staff accounts and reference data. Deterministic policy, clinical, and billing checks are combined with optional Gemini text/vision calls and ChromaDB document retrieval. The application explicitly routes the final coverage decision through a human reviewer.

### User roles

| Stored role | Purpose |
| --- | --- |
| `PATIENT` | Registers publicly, creates and follows their own claims, supplies requested information, and uploads or removes supporting documents on their claims. |
| `HOSPITAL_DESK` | Works on claims assigned to its hospital organization, submits pre-authorization/discharge information, and uploads claim documents. |
| `CLAIMS_REVIEWER` | Reviews the organization-wide queue, checks evidence and automated findings, and records approve, partial-approve, query, or reject decisions. The UI labels this role “Insurance reviewer.” |
| `ADMIN` | Has cross-organization claim access and staff, reference-data, knowledge-base, and system-health administration capabilities. |

### Technology stack and runtime

| Area | Implementation |
| --- | --- |
| Frontend | React 18, TypeScript, React Router, Axios, Vite, Tailwind CSS, Lucide icons, and Recharts. The production build is `tsc --noEmit && vite build`. |
| Backend | Python 3.11+ per the README; FastAPI, Pydantic v2, SQLAlchemy, and Uvicorn. |
| Relational database | PostgreSQL through `psycopg2` when `DATABASE_URL` is configured; SQLite is the local default and fallback. Supabase is supported through its PostgreSQL connection URL, not a separate Supabase SDK. |
| Authentication | Signed HS256 JWT bearer tokens; bcrypt password hashes. The browser stores the access token in `localStorage`. |
| Search/indexing | Persistent local ChromaDB collections with Jina `jina-embeddings-v3` API embeddings and a deterministic local fallback when Jina is unavailable. |
| AI | Google Gen AI Python SDK (`google-genai`). Gemini text and vision model names are configured separately. |
| Email | Synchronous SMTP for verification codes, password reset codes, and provisioned staff credentials. |
| Hosting/deployment | The documented local API runs on `127.0.0.1:8000`; Vite runs on port `5173` and proxies `/api` and `/health` to that API. The frontend has a production build and preview script, but the API must be hosted separately. No Docker, Compose, platform deployment manifest, or cloud hosting configuration was found, so production hosting is not specified. |

## 2. Architecture Summary

The application is a client-server system with a single FastAPI service and a single-page React frontend, not a microservice deployment. `frontend/src/App.tsx` maps browser routes to page components. `frontend/src/services/api.ts` centralizes HTTP calls and attaches the JWT bearer token. FastAPI routers under `app/api/routes/` validate/authenticate requests and call service functions. SQLAlchemy stores users, claim state, extracted document data, reference records, and audit history. ChromaDB stores searchable text chunks separately from the relational database.

At startup, `app/main.py` creates model tables, applies a small set of compatibility alterations, seeds reference/demo data, and initializes the shared knowledge-base index. The backend routes are synchronous request/response operations; document ingestion and claim evaluation run in the request that starts them.

### External integrations and configuration

| Integration | Use | Configuration variables |
| --- | --- | --- |
| Google Gemini | Text generation for claim-language summaries, assistant answers, translation, and optional clinical review; vision JSON extraction for image documents. Calls use the centralized `app/core/llm.py` wrapper. | `GEMINI_API_KEY`, `GEMINI_LLM_MODEL`, `GEMINI_OCR_MODEL`, `LLM_TEMPERATURE`, `LLM_TIMEOUT_SECONDS` |
| Jina AI | Text embeddings for claim-document and knowledge-base chunks and semantic queries. | `JINA_API_KEY`, `JINA_EMBEDDING_MODEL`, `JINA_API_URL` |
| ChromaDB | Persistent local vector collections; not a hosted service in the repository configuration. | `CHROMA_PERSIST_DIR` |
| PostgreSQL / Supabase PostgreSQL / SQLite | Relational application data. A configured non-SQLite database is checked at startup; on connection failure the backend falls back to `./claims_copilot.db`. | `DATABASE_URL` |
| SMTP server | Signup verification, password recovery, and staff account credential emails. | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_USE_TLS`, `SMTP_USE_SSL`, `FRONTEND_BASE_URL` |
| JWT configuration | JWT signing, algorithm, and token lifetime. | `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `JWT_ACCESS_TOKEN_EXPIRE_MINUTES` |
| Application/bootstrap configuration | App name/version, debug mode, optional first administrator, and claim-evaluation thresholds. | `APP_NAME`, `APP_VERSION`, `DEBUG`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`, `INITIAL_ADMIN_NAME`, `HUMAN_REVIEW_CONFIDENCE_THRESHOLD`, `HIGH_VALUE_CLAIM_THRESHOLD`, `INFLATION_ALERT_PCT` |
| Frontend API origin | Optional API base URL; blank in the provided frontend example so Vite's local proxy is used. | `VITE_API_BASE_URL` |

No payment gateway, object/file-storage service, SMS provider, WebSocket, server-sent events, push notifications, or claim-status email notification integration is present. The bell/action-items control is a link to a role-specific claims view, not a notification feed. Signup/reset/staff emails are the only implemented outbound email flows.

### Request and data flow

```text
Browser route/page
  -> Axios API client (Bearer JWT)
  -> FastAPI router / role and claim-scope dependencies
  -> SQLAlchemy models + application service
  -> PostgreSQL/SQLite and, where needed, Gemini/Jina/ChromaDB/SMTP
  -> JSON response -> page state / inline feedback / toast
```

Claim access is enforced in the backend by `get_claim_query_for_user`: administrators and reviewers can query all claims; patients are restricted to `patient_user_id`; hospital desk users are restricted to their `hospital_organization`. Frontend route guards improve navigation but do not replace these API checks.

## 3. Role-by-Role Feature Breakdown

The route list below reflects `frontend/src/App.tsx`. Public authentication routes are listed separately. Every route nested under the application layout requires an authenticated user. Routes without a specific route-level role list are open to every authenticated role in the frontend, subject to API authorization and claim ownership/organization scoping.

### Shared authenticated screens

| Route | Screen | Access and behavior |
| --- | --- | --- |
| `/dashboard` | Dashboard | All roles. Role-specific greeting, claim cards/KPIs, recent claims, and action links; patient values are scoped to their claims. |
| `/profile` | My profile | All roles. Updates name and phone details; non-patients may also update organization. Email and role are read-only. Links to password reset. |
| `/claims` | Claims | All roles. Search loaded claims by patient, claim number, hospital, diagnosis, or policy; filter status/type/priority/owner and past due for non-patients; open claim details. |
| `/claims/:claimNumber` | Claim details | All roles for claims in their API scope. Shows status, amounts, claim context, document completeness, and (for non-patients) policy, clinical, and billing findings. Controls are role-gated. |
| `/claims/:claimNumber/documents` | Claim documents | All roles for claims in scope. Lists extracted fields and warnings; upload and delete permissions are enforced by the API. |
| `/claims/:claimNumber/journey` | Claim status/history | All roles for claims in scope. Shows stage, current owner, pending action, SLA, and audit timeline; some operational details are hidden from patients. |
| `/claims/:claimNumber/patient-update` | Claim summary/update | All roles for claims in scope. Localized plain-language status, missing items, financial estimates, and read-aloud controls. |
| `/claims/:claimNumber/digital-twin` | Preview claim changes | All roles for claims in scope. Runs an advisory simulation of selected document/correction changes without saving to the claim. |
| `/assistant` | Ask about a claim | All roles. Select an accessible claim, ask a text question, choose one of the seven core languages, and receive a claim/RAG-grounded response. A “Voice question” toggle only marks the request as a voice-style transcript; it does not capture or transcribe microphone audio. |

### Patient (`PATIENT`)

- Accessible shared screens: dashboard, profile, own claims list/detail/documents/journey/patient-update/digital-twin, and assistant.
- Also has `/claims/new` (Create claim). Can create a claim for self, delete own claims, upload text/file evidence, delete documents, and respond to a query. Claim ownership is based on `patient_user_id`.
- The patient UI hides staff-only claim details such as full automated findings, claim owner, and operational risk notes. Patients do not have the claim metadata edit, evaluation, discharge submission, settlement, reviewer, bulk ingestion, reference-data, user-management, or system-health screens.
- The patient claims list emphasizes status tracking. Claim deletion is confirmed in the UI and permanently removes related database documents and audit history through cascade behavior.

### Hospital desk (`HOSPITAL_DESK`)

- Accessible shared screens plus `/claims/new`, `/ingestion`, `/ingestion/structured`, `/search`, `/reference/policies`, `/reference/guidelines`, and `/reference/tariffs`.
- Can create claims and optionally link a registered patient by email; the API binds the claim to the hospital account's organization. A hospital account must have an organization that resolves as an active hospital.
- Can edit claim metadata, submit the discharge packet, upload/delete claim documents, respond to queries, and run evaluations. The backend scopes claims to the user's hospital organization.
- Can read policies, guidelines, and tariffs, but reference mutation endpoints are administrator-only. Cannot use reviewer adjudication, knowledge-base upload, user management, or system health.

### Insurance reviewer (`CLAIMS_REVIEWER`)

- Accessible shared screens plus `/reviewer/queue`, `/reviewer/claims/:claimNumber`, `/search`, `/reference/policies`, `/reference/guidelines`, and `/reference/tariffs`.
- Can access all claims, run claim evaluation, view reviewer/audit evidence, and record approve, partial-approve, query, or reject decisions.
- Cannot create claims, upload/delete claim documents, edit claim metadata, settle claims, run hospital ingestion, or mutate reference data through the current backend permissions.
- Dashboard and queue show review-oriented counts and items. Queue defaults to `HUMAN_REVIEW` or reviewer-owned claims; `include_all_open=true` includes all claims except `SETTLED` and `REJECTED`.

### Administrator (`ADMIN`)

- Accessible shared screens, `/claims/new`, `/reviewer/queue`, `/reviewer/claims/:claimNumber`, `/ingestion`, `/ingestion/structured`, `/ingestion/knowledge-base`, `/search`, all reference pages, `/admin/users`, and `/system-health`.
- Can view all claims, edit or delete claim records, upload/delete claim documents, evaluate claims, submit discharge information, respond to queries, and record settlement after a qualifying reviewer decision.
- Can provision staff/reviewer/admin accounts, activate/deactivate accounts, manage policies and tariffs, create guidelines, upload shared knowledge-base files, and view system configuration/availability summaries.
- Cannot deactivate their own account or deactivate the last active administrator. There is no user edit or permanent-delete operation.

### Public authentication screens

| Route | Screen | Access |
| --- | --- | --- |
| `/login` | Sign in | Public; on success returns to the requested route or dashboard. |
| `/register` | Patient signup and email verification | Public; frontend submits `PATIENT`; the backend rejects public registration for other roles. |
| `/forgot-password` | Request/complete password reset | Public; uses an email code before setting a new password. |

## 4. Core Workflows / Transactional Flows

### 4.1 Patient registration and sign-in

1. Patient submits name, email, and password at `/register`. Password validation requires at least 8 characters, an uppercase letter, and a digit; bcrypt also limits the accepted password to 72 UTF-8 bytes.
2. `POST /api/v1/auth/register` accepts only `PATIENT`, stores a temporary `EmailVerification` record with a keyed code hash, a 10-minute expiry, attempt count, and last-send time, then sends an SMTP code.
3. Patient submits the six-digit code at `/register`; `POST /api/v1/auth/verify-email` checks expiry and a maximum of five attempts, creates the user, deletes the pending record, and returns a JWT.
4. The frontend stores the JWT in `localStorage`; on later loads it calls `/api/v1/auth/me`. Axios attaches the bearer token to API calls.
5. Logout calls `/api/v1/auth/logout` as an acknowledgement and clears the browser token. The API is stateless and does not revoke a token server-side.

```text
Signup form -> pending verification + SMTP code -> verify code -> PATIENT user + JWT -> authenticated pages
```

Verification codes expire after 10 minutes; resends are rate-limited to one per 60 seconds. Resend behavior does not reveal whether an email has an active pending signup.

### 4.2 Password recovery and staff provisioning

1. A user requests a reset at `/forgot-password`; `POST /api/v1/auth/request-password-reset` returns a generic response whether or not an active account exists.
2. For an active account, the backend creates or updates a hashed reset challenge and sends a code by SMTP. The code expires after 10 minutes, is limited to five failed attempts, and has a 60-second resend delay.
3. `POST /api/v1/auth/reset-password` validates the code, hashes the new password with bcrypt, updates the user, and removes the pending reset record.
4. An administrator provisions a staff/reviewer/admin account from `/admin/users`. A generated temporary password is saved as a bcrypt hash and emailed. The API response also returns the temporary password once for display if delivery fails or for the administrator to share.
5. Admin can activate/deactivate an account; inactive accounts are rejected by `get_current_user`.

### 4.3 Claim creation, evidence, assessment, and decision

1. A patient, hospital desk, or administrator creates a claim using `/claims/new` or `POST /api/v1/claims`. Claim type is `PRE_AUTH`, `DISCHARGE`, or `SETTLEMENT`; the created stage is `PRE_AUTH_SUBMITTED` for `PRE_AUTH` and `DISCHARGE_SUBMITTED` for the other types. New claims are assigned to `INSURER_AI_COPILOT` with a four-hour SLA.
2. Hospital desk and administrator can optionally link an existing patient account by email. Hospital desk claims use the hospital organization assigned to the account; patients/admins must select an active hospital.
3. Add evidence at the claim's documents screen, through text upload, or through hospital bulk/structured ingestion. Documents are extracted, stored as text/extracted JSON, and indexed in ChromaDB. Image files use Gemini vision when configured; PDF handling extracts embedded text with `pypdf` and does not rasterize scanned PDF pages for OCR.
4. A hospital desk/reviewer/admin runs evaluation (`POST /api/v1/claims/{claim}/evaluate`); batch ingestion can optionally set `auto_evaluate=true`. Deterministic policy, clinical, and billing checks calculate missing items, eligible amount, deductions, confidence, and findings. Gemini is optional for summary and clinical cross-checks.
5. Every evaluation requires human adjudication for approval: the pipeline never sets a final approved decision. Routing is:
   - Hard policy exclusion -> `HUMAN_REVIEW`, owner `CLAIMS_REVIEWER`, decision `REJECT_RECOMMENDED`.
   - Ambiguity, severe anomaly, high-value claim, or confidence below the configured threshold -> `HUMAN_REVIEW`, owner `CLAIMS_REVIEWER`.
   - Missing documents or completeness below 0.75 -> `QUERY_RAISED`, owner `HOSPITAL_DESK`.
   - Otherwise -> `HUMAN_REVIEW`, owner `CLAIMS_REVIEWER` with approve/partial-approve recommendation.
6. Reviewer records `APPROVE`, `PARTIAL_APPROVE`, `QUERY`, or `REJECT`:
   - Approval of a `PRE_AUTH` claim -> `PRE_AUTH_APPROVED`, owner `HOSPITAL_DESK`.
   - Approval of another claim type -> `DISCHARGE_APPROVED`, owner `TPA_SETTLEMENT`.
   - Query -> `QUERY_RAISED`, owner `HOSPITAL_DESK` or `PATIENT`, with requested items.
   - Reject -> `REJECTED`, owner `COMPLETED`.
7. Hospital/admin submits discharge details using `/submit-discharge`; this moves the claim to `DISCHARGE_SUBMITTED` and does not automatically run evaluation. A reviewer/admin or hospital desk must run the evaluation separately.
8. A patient, hospital desk, or administrator may answer a query using `/respond-query`. This first sets `AI_TRIAGE` and, by default, immediately reruns evaluation.
9. Only an administrator can settle a claim. Settlement is accepted only after a reviewer `APPROVE`/`PARTIAL_APPROVE` decision and an approved stage. The admin supplies a UTR reference and optional settled amount; the claim becomes `SETTLED` / `COMPLETED`.
10. Mutations and decisions append `AuditLog` entries. Status and history screens read these records; there is no separate notification dispatch on transitions.

```text
Create (PRE_AUTH_SUBMITTED / DISCHARGE_SUBMITTED)
  -> upload evidence
  -> evaluate
  -> HUMAN_REVIEW or QUERY_RAISED
  -> reviewer decision:
       QUERY -> owner responds -> AI_TRIAGE -> reevaluate
       APPROVE/PARTIAL_APPROVE -> PRE_AUTH_APPROVED or DISCHARGE_APPROVED
       REJECT -> REJECTED
  -> admin settlement (approved claims only) -> SETTLED
```

The stage values found in the model, pipeline, route handlers, and frontend are `PRE_AUTH_SUBMITTED`, `DISCHARGE_SUBMITTED`, `AI_TRIAGE`, `QUERY_RAISED`, `HUMAN_REVIEW`, `PRE_AUTH_APPROVED`, `DISCHARGE_APPROVED`, `REJECTED`, and `SETTLED`. These are string values rather than a database enum. `APPROVED_GROUP` and `UNDER_REVIEW` are frontend filter aliases, not stored stages.

### 4.4 Document ingestion and extraction

1. A user with the required permission uploads a claim file or submits text. Hospital bulk ingestion accepts one or more files and can optionally create a claim if no claim ID/number is supplied. Structured ingestion accepts a JSON object and can also auto-create a claim.
2. The ingestion service detects JSON, CSV, PDF, plain text/Markdown, or image input based on content type/extension. CSV is parsed into rows and potential bill line items; JSON is flattened to text/chunks; PDF text is extracted with `pypdf`; image input is sent to `extract_document_fields`.
3. The extractor requests structured JSON from Gemini for image OCR, or for text extraction enhancement when enabled. Deterministic parsing is used for common fields and can be returned as fallback. The extraction “confidence” displayed in the UI is the fraction of expected fields found, not a probability that the values are correct.
4. `ClaimDocument` stores file metadata, extracted data, warnings, and raw text. Original binary file bytes are not persisted to a file/object-storage service.
5. Text is chunked and embedded through Jina into one of two persistent ChromaDB collections: claim documents or policy/clinical knowledge. If Jina is unavailable or unconfigured, deterministic hash embeddings are used and the result flags that Jina was not used.
6. Ingestion appends an audit entry and updates the claim's owner/pending action. It does not automatically evaluate unless `auto_evaluate` is explicitly selected.
7. The claim documents UI can inspect extracted fields/text and delete a claim document. It has no document binary preview/download endpoint.

Supported claim document type hints include `BILL`, `DISCHARGE_SUMMARY`, `POLICY`, `PRESCRIPTION`, `LAB_REPORT`, `PRE_AUTH_FORM`, `ID_PROOF`, and `OTHER`; hospital bulk upload can infer some types from filenames.

### 4.5 Reference data, search, assistant, and simulation

- **Reference data:** administrator changes to policies and tariffs are stored in SQL. Policy coverage, clinical necessity/LOS, and tariff anomaly checks consume these records. Guidelines can be listed and created but have no update/delete route. Active hospital options are derived from active hospital-desk account organizations, enriched where possible from active policy network-hospital JSON; there is no `hospitals` table.
- **Semantic search:** `/search` submits a query to Jina/ChromaDB. It can search claim chunks, shared knowledge chunks, or both, and can filter by claim and document type. Non-admin/non-reviewer users must select an accessible claim before searching claim documents.
- **Claim assistant:** `/assistant` sends the question, selected claim, and language to an authenticated endpoint. It retrieves up to four relevant chunks plus claim values and asks Gemini for a grounded answer. If Gemini is unavailable, the response falls back to a deterministic status/financial summary. The chat is held in page state and is not persisted as a conversation.
- **Read aloud translation:** `SpeakAloud` translates non-English text through the authenticated `/api/v1/assistant/translate` endpoint and the shared Gemini wrapper, then uses browser `SpeechSynthesis`. The selected preference is stored in `sessionStorage`.
- **Digital twin:** the preview endpoint copies stored findings in memory, simulates a limited set of missing document types, room category labels, and duplicate-line-item reconciliation, and returns before/after scores and amounts. It does not persist claim changes or audit entries.

## 5. Feature Inventory (Checklist Style)

“Implemented” means a working page and corresponding backend path exist. “Partially implemented” means the capability exists with an important restriction or missing sub-feature. “Not implemented” means no corresponding functional backend or UI path was found.

| Category | Feature | Status | Current implementation / limit |
| --- | --- | --- | --- |
| Authentication & access | Login, JWT issue, and `/me` bootstrap | Implemented | JWT bearer token is stored in browser `localStorage`; bcrypt verifies passwords. |
| Authentication & access | Public patient signup and email OTP | Implemented | Signup is patient-only; code expires in 10 minutes, has five attempts, and 60-second resend delay. SMTP required. |
| Authentication & access | Password reset by email code | Implemented | Generic response avoids revealing whether an email exists; reset code expires in 10 minutes and is attempt-limited. |
| Authentication & access | Staff account provisioning | Implemented | Admin provisions hospital, reviewer, or admin accounts; temporary credentials are emailed and returned once to the admin UI. |
| Authentication & access | Role-based UI and API access | Implemented | Frontend route guards plus backend `require_roles` and claim ownership/organization filters. |
| Authentication & access | Server-side session revocation | Not implemented | JWT logout only acknowledges the request; the browser clears its copy, but the server has no token revocation list. |
| Claims / case management | Create, list, detail, and permitted claim deletion | Implemented | Claim deletion is available to patients for their own claims and administrators; relationships cascade. |
| Claims / case management | Claim metadata edit | Partially implemented | Hospital desk/admin only; reviewer and patient cannot edit. |
| Claims / case management | Search and filters | Partially implemented | Text search is client-side over returned claims; status/type/owner/priority/past-due filters are supported. No interactive sort; list ordering is by latest update. |
| Claims / case management | Claim lifecycle and SLA display | Implemented | Stage, owner, action, delay, SLA, and audit timeline are persisted. Approved stages are treated as closed for the past-due filter. |
| Claims / case management | Comments / threaded conversation | Not implemented | Query responses and reviewer notes are recorded as audit rationales; there is no comment table, thread endpoint, or persisted assistant chat. |
| Claims / case management | Final approval and settlement | Partially implemented | Reviewer records decisions; settlement is an admin-entered UTR and amount, not a payment-gateway transaction. |
| Document handling | Claim file/text upload | Implemented | Individual upload and hospital batch/structured ingestion are provided. |
| Document handling | OCR and structured extraction | Partially implemented | Gemini vision path supports image input; PDFs use embedded-text extraction only. Extracted values require review and confidence is coverage, not accuracy. |
| Document handling | Persist original binary / preview / download | Not implemented | DB stores metadata, raw text, and extracted JSON; there is no file/blob store or download/preview API. |
| Document handling | Document deletion | Implemented | Patient, hospital desk, and admin can remove claim documents; indexed chunks are also requested to be deleted. |
| Communication / collaboration | Audit trail | Implemented | Claim create/update, document operations, evaluation, review decisions, query responses, and settlement create audit records. |
| Communication / collaboration | Claim email notifications | Not implemented | SMTP is used for account verification/reset/provisioning only; claim stage changes do not send notifications. |
| Communication / collaboration | In-app notifications | Not implemented | The header bell links to a filtered claims/queue page; there is no notification model or API. |
| Accessibility | Keyboard navigation and visible focus | Implemented | Native links/forms, focus-visible styling, ARIA labels/status, and reduced-motion CSS are present. |
| Accessibility | Read Aloud controls | Partially implemented | Browser SpeechSynthesis play/pause/stop, active state, and language selector are available on selected summaries/notes/responses, not every long-text area. |
| Accessibility | Translation and additional Indian languages | Partially implemented | Seven core languages are shown; TTS discovers additional installed Indian `-IN` voices. Gemini translates before non-English speech; a browser voice may still be unavailable and uses a fallback/message. |
| Accessibility | Voice input / speech-to-text | Not implemented | Assistant’s voice toggle only marks a request as a voice-style transcript; no microphone capture or transcription exists. |
| AI / LLM | Claim summary and optional clinical review | Partially implemented | Gemini text calls are optional; deterministic checks remain primary and final reviewer decision is mandatory. |
| AI / LLM | Image OCR / extraction | Partially implemented | Gemini OCR model is configurable; provider/model availability and image readability can prevent extraction. Fallback parser cannot OCR an image by itself. |
| AI / LLM | Patient status translation | Implemented | Gemini text model is used through the centralized service; successful localized summaries are cached on the claim. |
| AI / LLM | Assistant grounded answer | Partially implemented | Gemini receives claim context and up to four Chroma results; deterministic response is returned if LLM call fails. |
| AI / LLM | Policy rules and billing anomaly detection | Implemented | Local rule engines evaluate policy clauses, waiting periods, room caps, line items, duplicate claims, anomalies, and document mismatches. |
| Admin / configuration | Policy administration | Implemented | Admin can create, edit, activate/deactivate, and delete policies; deletion is blocked while referenced by claims. |
| Admin / configuration | Clinical guideline administration | Partially implemented | Admin can create guidelines; the current UI/API do not expose edit or delete. |
| Admin / configuration | Tariff administration | Implemented | Admin can create, edit, and delete tariff benchmarks. |
| Admin / configuration | User management | Partially implemented | Admin can list, provision, activate, and deactivate users; cannot edit profile/role or permanently delete accounts. |
| Admin / configuration | Shared knowledge-base upload | Implemented | Admin can upload policy/guideline/tariff documents to ChromaDB; there is no UI/API for removing or replacing an uploaded source. |
| Admin / configuration | Dashboard analytics | Partially implemented | Operational claim/amount/confidence/completeness/SLA counts are calculated from accessible claims; no separate reporting/export service. |
| Admin / configuration | System health | Partially implemented | Admin sees DB/vector configuration and AI model configuration; health checks do not prove the configured external models are reachable. |
| UI / UX | Role-based navigation, action menus, inline errors/toasts | Implemented | Sidebar/navigation and controls vary by role; Axios surfaces mutation feedback. |
| UI / UX | Loading skeletons and transitions | Partially implemented | Skeletons are used on dashboards and claim lists; page/auth transitions and reduced-motion support are present, not every page uses skeletons. |
| UI / UX | Healthcare-themed login/signup | Implemented | Split layout, branded vector/icon artwork, soft gradients, and entrance animation are CSS/icon based. |
| UI / UX | Dark mode | Not implemented | The application styles use a light palette; no theme switch or dark theme was found. |
| UI / UX | Responsive layouts and empty states | Implemented | Responsive navigation and page-specific empty/loading states are present on major list views. |

## 6. Data Model Summary

The ORM definitions are in `app/models/db_models.py`. IDs are string UUIDs. JSON columns are used for variable policy rules, lists, and AI outputs. Claim workflow values such as stage, owner, priority, and decision are strings, not relational enums.

| Table / entity | Key fields and purpose |
| --- | --- |
| `users` (`User`) | `id`, `full_name`, unique `email`, `hashed_password`, `role`, `organization`, phone numbers, `is_active`, `created_at`. |
| `email_verifications` (`EmailVerification`) | Email-keyed temporary patient signup; name, hashed password, code hash, attempt count, expiry, last-sent time. |
| `password_resets` (`PasswordReset`) | Email-keyed temporary reset challenge; code hash, attempt count, expiry, last-sent time. |
| `policy_templates` (`PolicyTemplate`) | Unique policy number, insurer/plan/holder, policy dates, sum insured and available balance, caps/copay/waiting periods, declared PEDs, sub-limits, exclusions, network hospitals, clauses, active flag. |
| `clinical_guidelines` (`ClinicalGuideline`) | Unique condition code, condition name/keywords, expected LOS bounds, ICU limit, necessity criteria, required evidence, source/clause, notes. |
| `tariff_benchmarks` (`TariffBenchmark`) | Unique item code, item/category/keywords, standard and maximum rates, unit, city tier. |
| `claims` (`Claim`) | Unique claim number/type/stage/owner/action/SLA; patient/hospital/policy context; diagnosis, dates, LOS/ICU/procedures; claimed/eligible/approved/deducted/patient-payable amounts; AI findings/scores/summaries; reviewer decision/notes/identity/time; timestamps. |
| `claim_documents` (`ClaimDocument`) | Claim FK, document type, filename/content type, raw text, extracted JSON, extraction coverage/warnings, scanned flag, upload time. Original binary data is not a column. |
| `audit_logs` (`AuditLog`) | Claim FK, actor/action, previous/new stage and owner, rationale, details JSON, timestamp. Claim deletion cascades to logs. |

### Relationships and persistence boundaries

- `Claim.patient_user_id` references `users.id`; this is the patient ownership link used for patient scoping. Hospital ownership is a string `hospital_organization`, not a hospital-table foreign key.
- `Claim.documents` and `Claim.audit_logs` are one-to-many relationships with delete-orphan/cascade behavior. `ClaimDocument.claim_id` and `AuditLog.claim_id` reference `claims.id`.
- A claim's `policy_number` is a string lookup to `PolicyTemplate.policy_number`, not a declared foreign key. Policies, guidelines, and tariffs are independent reference tables.
- Verification/reset rows are transient challenge state keyed by email and have no user foreign key.
- Hospital dropdown options are derived from active hospital-desk user organizations and policy network-hospital JSON; there is no `hospitals` ORM table.
- ChromaDB is a separate persistent local index. No SQL entity records each vector chunk; chunk metadata lives in ChromaDB.
- Startup uses SQLAlchemy `create_all` and `ensure_schema_compatibility()` for a few additive changes. No Alembic or other versioned migration directory was found.

## 7. API Endpoint Reference

All paths below are served by FastAPI. `Authenticated` means a valid active-user Bearer JWT. Claim-scoped endpoints additionally apply the claim ownership/organization rule described above.

### Root and health

| Method | Path | Purpose | Authorization |
| --- | --- | --- | --- |
| `GET` | `/` | Service name/version and links to docs/health. | Public |
| `GET` | `/health` | Database status, configured Gemini models, Chroma/Jina stats. | Public |
| `GET` | `/docs`, `/redoc`, `/openapi.json` | FastAPI-generated API documentation/schema. | Public by FastAPI defaults |

### Authentication and account management

| Method | Path | Purpose | Authorization |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Begin patient signup and send email verification. | Public; payload role must be `PATIENT` |
| `POST` | `/api/v1/auth/resend-verification` | Resend a pending signup code subject to cooldown. | Public |
| `POST` | `/api/v1/auth/verify-email` | Verify signup code, create patient, return JWT. | Public |
| `POST` | `/api/v1/auth/request-password-reset` | Request a reset code without disclosing account existence. | Public |
| `POST` | `/api/v1/auth/reset-password` | Validate reset code and set a new password. | Public |
| `POST` | `/api/v1/auth/login` | Verify credentials and issue JWT. | Public |
| `GET` | `/api/v1/auth/me` | Return current user's profile. | Authenticated |
| `PATCH` | `/api/v1/auth/me` | Update profile name/organization/phone fields. Patients cannot update organization. | Authenticated |
| `POST` | `/api/v1/auth/logout` | Acknowledge stateless logout; token revocation is client-side. | Authenticated |
| `GET` | `/api/v1/auth/users` | List user accounts. | `ADMIN` |
| `POST` | `/api/v1/auth/users` | Provision hospital desk, reviewer, or admin account and send temporary credentials. | `ADMIN` |
| `PATCH` | `/api/v1/auth/users/{user_id}/status` | Activate/deactivate an account; protects the current/last active admin. | `ADMIN` |

### Claims and lifecycle

| Method | Path | Purpose | Authorization |
| --- | --- | --- | --- |
| `GET` | `/api/v1/claims` | List claims; filters: `stage`, `current_owner`, `claim_type`, `priority`, `past_due`. | Authenticated; results scoped to user |
| `POST` | `/api/v1/claims` | Create claim and initial audit record. | `PATIENT`, `HOSPITAL_DESK`, `ADMIN` |
| `GET` | `/api/v1/claims/analytics/dashboard` | Calculate stage/owner/priority, review/query/SLA, amount, and score KPIs. | Authenticated; scoped to user |
| `GET` | `/api/v1/claims/{claim_id_or_number}` | Return claim detail, nested documents, findings, and audit logs. | Authenticated; claim-scoped |
| `PATCH` | `/api/v1/claims/{claim_id_or_number}` | Update permitted claim metadata and log changed fields. | `HOSPITAL_DESK`, `ADMIN`; claim-scoped |
| `DELETE` | `/api/v1/claims/{claim_id_or_number}` | Permanently delete claim and related records/indexed chunks. | `PATIENT`, `ADMIN`; claim-scoped |
| `DELETE` | `/api/v1/claims/{claim_id_or_number}/documents/{doc_id}` | Remove a document and its indexed chunks; update pending action and audit. | `PATIENT`, `HOSPITAL_DESK`, `ADMIN`; claim-scoped |
| `POST` | `/api/v1/claims/{claim_id_or_number}/submit-discharge` | Set final discharge date/ICU/bill and route to AI evaluation. | `HOSPITAL_DESK`, `ADMIN`; claim-scoped |
| `POST` | `/api/v1/claims/{claim_id_or_number}/respond-query` | Record hospital/patient query response; optionally reevaluate. | `HOSPITAL_DESK`, `PATIENT`, `ADMIN`; claim-scoped |
| `POST` | `/api/v1/claims/{claim_id_or_number}/settle` | Record UTR/settled amount and complete an approved claim. | `ADMIN`; claim-scoped |
| `POST` | `/api/v1/claims/{claim_id_or_number}/documents/text` | Extract/store text evidence and index it. | `HOSPITAL_DESK`, `PATIENT`, `ADMIN`; claim-scoped |
| `POST` | `/api/v1/claims/{claim_id_or_number}/documents/upload` | Upload one file to a claim and run type-specific extraction/indexing. | `HOSPITAL_DESK`, `PATIENT`, `ADMIN`; claim-scoped |
| `POST` | `/api/v1/claims/{claim_id_or_number}/evaluate` | Run rule/AI claim evaluation. | `HOSPITAL_DESK`, `CLAIMS_REVIEWER`, `ADMIN`; claim-scoped |
| `GET` | `/api/v1/claims/{claim_id_or_number}/status` | Return stage/owner/SLA/missing-items and audit timeline. | Authenticated; claim-scoped |
| `GET` | `/api/v1/claims/{claim_id_or_number}/patient-update` | Return plain-language localized summary and financial estimates; optional `language` query. | Authenticated; claim-scoped |
| `POST` | `/api/v1/claims/{claim_id_or_number}/digital-twin` | Return non-persistent comparison for supported proposed corrections. | Authenticated; claim-scoped |

### Reviewer workflow

| Method | Path | Purpose | Authorization |
| --- | --- | --- | --- |
| `GET` | `/api/v1/reviewer/queue` | List reviewer-owned/HUMAN_REVIEW claims; optional `include_all_open`. | `CLAIMS_REVIEWER`, `ADMIN` |
| `GET` | `/api/v1/reviewer/claims/{claim_id_or_number}` | Retrieve a review packet. | `CLAIMS_REVIEWER`, `ADMIN`; claim-scoped |
| `POST` | `/api/v1/reviewer/claims/{claim_id_or_number}/decide` | Record approve/partial/query/reject decision and audit entry. | `CLAIMS_REVIEWER`, `ADMIN`; claim-scoped |
| `GET` | `/api/v1/reviewer/claims/{claim_id_or_number}/audit-trail` | Return claim audit records. | `CLAIMS_REVIEWER`, `ADMIN`; claim-scoped |

### Reference data

| Method | Path | Purpose | Authorization |
| --- | --- | --- | --- |
| `GET` | `/api/v1/reference/policies` | List policies; non-admin users see active policies only. | Authenticated |
| `GET` | `/api/v1/reference/hospitals` | List hospital options derived from accounts and active policy data. | Authenticated |
| `POST` | `/api/v1/reference/policies` | Create policy template. | `ADMIN` |
| `PUT` | `/api/v1/reference/policies/{policy_id}` | Replace policy template fields. | `ADMIN` |
| `PATCH` | `/api/v1/reference/policies/{policy_id}/status` | Activate/deactivate policy. | `ADMIN` |
| `DELETE` | `/api/v1/reference/policies/{policy_id}` | Delete policy unless referenced by a claim. | `ADMIN` |
| `GET` | `/api/v1/reference/guidelines` | List clinical guidelines. | Authenticated |
| `POST` | `/api/v1/reference/guidelines` | Create clinical guideline. | `ADMIN` |
| `GET` | `/api/v1/reference/tariffs` | List tariff benchmarks. | Authenticated |
| `POST` | `/api/v1/reference/tariffs` | Create tariff benchmark. | `ADMIN` |
| `PUT` | `/api/v1/reference/tariffs/{tariff_id}` | Replace tariff benchmark fields. | `ADMIN` |
| `DELETE` | `/api/v1/reference/tariffs/{tariff_id}` | Delete tariff benchmark. | `ADMIN` |

### Ingestion and semantic search

| Method | Path | Purpose | Authorization |
| --- | --- | --- | --- |
| `POST` | `/api/v1/ingestion/upload` | Batch upload one or more claim files; may create a claim and optionally evaluate. | `HOSPITAL_DESK`, `ADMIN` |
| `POST` | `/api/v1/ingestion/structured` | Ingest structured JSON payload; may create a claim and optionally evaluate. | `HOSPITAL_DESK`, `ADMIN` |
| `POST` | `/api/v1/ingestion/knowledge-base/upload` | Add policy/guideline/tariff source chunks to shared ChromaDB knowledge base. | `ADMIN` |
| `POST` | `/api/v1/ingestion/search` | Semantic search in claim, knowledge-base, or both collections. | Authenticated; claim-search restrictions apply |
| `GET` | `/api/v1/ingestion/stats` | Return ChromaDB chunk counts and Jina configuration. | `ADMIN`, `CLAIMS_REVIEWER` |

### Assistant and translation

| Method | Path | Purpose | Authorization |
| --- | --- | --- | --- |
| `POST` | `/api/v1/assistant/query` | Answer a question using an accessible claim, retrieved ChromaDB chunks, and optional Gemini generation. | Authenticated; claim-scoped |
| `POST` | `/api/v1/assistant/translate` | Translate up to 12,000 characters through the shared Gemini text client. | Authenticated |

## 8. Known Gaps / Incomplete Areas

### Functional gaps

- **Guideline CRUD is incomplete:** `/reference/guidelines` supports list and administrator create only. No edit or delete endpoint or UI action exists.
- **User editing/deletion is incomplete:** administrators can create and activate/deactivate accounts, but cannot edit a user's details/role or permanently delete an account.
- **No notification system:** no notification table, endpoint, WebSocket, event stream, push mechanism, or claim-transition email exists. The bell is a navigation shortcut to a claims/queue view.
- **No comments/threading:** reviewer notes and query-response text are audit rationales, not a separate threaded communication feature. Assistant messages are not persisted.
- **No real payment processing:** settlement stores an administrator-supplied UTR and amount; there is no payment gateway integration or bank reconciliation.
- **No binary document repository:** uploads are parsed and their extracted text/JSON/metadata are stored; raw binary bytes are not retained, and the UI has no download or binary preview path.
- **Scanned PDFs are not OCR'd:** PDF ingestion extracts embedded text with `pypdf`; an image-only PDF gets a warning but is not converted into page images for Gemini vision. Image uploads are the supported vision path.
- **Voice input is only a mode flag:** the assistant page has no microphone permission, speech-recognition, or audio-upload implementation.
- **Read Aloud coverage is selective:** buttons are present on patient summaries, reviewer notes, clinical notes where available, and assistant answers; they are not automatically attached to every long text/comment/description.
- **Reference index synchronization is limited:** startup seeds the shared ChromaDB policy/guideline collection only when it is empty. The SQL reference CRUD paths do not rebuild or delete corresponding knowledge-base chunks. Admin-uploaded shared documents have no removal endpoint.
- **Synchronous processing:** file extraction, indexing, LLM requests, and evaluation run during API requests. No background job queue or progress/event stream is configured.

### Configuration and operational risks evident in code

- `JWT_SECRET_KEY` has a development fallback in `app/core/config.py`; production must override it with a strong secret. `DEBUG` defaults to true.
- CORS is configured with `allow_origins=["*"]` and credentials enabled. This should be restricted to trusted origins for a production deployment.
- The claim-number generator uses `CLM-2026-` and a database row count rather than a database sequence; the year is hard-coded and concurrent creation is not protected by an atomic sequence.
- `DATABASE_URL` fallback lets the application start on local SQLite when a configured remote database is unreachable. Operators should verify `/health`'s database mode and not assume data is being written to the intended remote database.
- `/health` reports whether Gemini credentials/model names are configured, not whether live text/vision calls succeed. Jina can fall back to deterministic hash embeddings; callers receive a `used_jina_embeddings` flag, but this fallback is not equivalent to semantic model embeddings.
- Demo accounts use fixed development credentials in the seed code. Do not rely on seeded accounts or development secrets for a production deployment; configure an administrator through the optional `INITIAL_ADMIN_*` settings and disable/remove demo access as appropriate.
- No versioned database migration tool or production deployment manifest is present. Schema changes currently rely on `create_all` and a small set of compatibility SQL statements.
- Past-due filtering treats `PRE_AUTH_APPROVED` and `DISCHARGE_APPROVED` as closed along with `SETTLED` and `REJECTED`, even though approval may be followed by further workflow.
- The frontend's `UNDER_REVIEW` and `APPROVED_GROUP` tabs are aliases applied after fetching claims; they are not backend stage values or API enum values.

### Code audit notes

- No `TODO`, `FIXME`, `NotImplemented`, notification endpoint, or WebSocket implementation was found in the application and frontend source directories at the time this document was prepared.
- Configuration examples are in `.env.example` and `frontend/.env.example`. The actual `.env` is intentionally not documented; `.gitignore` excludes `.env` while allowing `.env.example`.
- Key implementation entry points are `app/api/routes/`, `app/services/`, `app/models/db_models.py`, `app/core/config.py`, `frontend/src/App.tsx`, `frontend/src/pages/`, and `frontend/src/services/api.ts`.
