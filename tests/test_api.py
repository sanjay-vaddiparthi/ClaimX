"""End-to-end API tests for AI Cashless Claims, Discharge & Claim-Status Copilot."""

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        import uuid
        from app.core.database import SessionLocal
        from app.core.security import create_access_token
        from app.models.db_models import User

        admin_id = None
        db = SessionLocal()
        try:
            admin = User(
                full_name="Test Administrator",
                email=f"test-admin-{uuid.uuid4().hex}@example.test",
                hashed_password="test-only",
                role="ADMIN",
                is_active=True,
            )
            db.add(admin)
            db.commit()
            db.refresh(admin)
            admin_id = admin.id
            token, _ = create_access_token({"sub": admin.id, "email": admin.email, "role": admin.role})
            c.headers["Authorization"] = f"Bearer {token}"
        finally:
            db.close()
        yield c
        db = SessionLocal()
        try:
            db.query(User).filter(User.id == admin_id).delete()
            db.commit()
        finally:
            db.close()


def test_root_and_health(client: TestClient):
    r_root = client.get("/")
    assert r_root.status_code == 200
    assert "docs" in r_root.json()

    r_health = client.get("/health")
    assert r_health.status_code == 200
    data = r_health.json()
    assert data["database"]["connected"] is True
    assert data["ai_service"]["configured"] is True


def test_reference_endpoints_and_dashboard(client: TestClient):
    policies = client.get("/api/v1/reference/policies").json()
    assert len(policies) >= 2
    assert any(p["policy_number"] == "POL-STAR-2025-8891" for p in policies)

    guidelines = client.get("/api/v1/reference/guidelines").json()
    assert len(guidelines) >= 5
    assert any(g["condition_code"] == "K35" for g in guidelines)

    tariffs = client.get("/api/v1/reference/tariffs").json()
    assert len(tariffs) >= 6

    dash = client.get("/api/v1/claims/analytics/dashboard")
    assert dash.status_code == 200
    d = dash.json()
    assert d["total_claims"] >= 3
    assert "by_stage" in d and "by_owner" in d


def test_demo_claims_seeded_and_evaluatable(client: TestClient):
    r_list = client.get("/api/v1/claims")
    assert r_list.status_code == 200
    claims = r_list.json()
    assert len(claims) >= 3

    # Evaluate CLM-2026-0001 (clean appendectomy discharge)
    r_eval = client.post("/api/v1/claims/CLM-2026-0001/evaluate", json={"use_llm": False})
    assert r_eval.status_code == 200
    evaluated = r_eval.json()
    assert evaluated["claimed_amount"] == 82500.0
    assert evaluated["deducted_amount"] == 1000.0  # Non-medical kit CL-6.12
    assert evaluated["eligible_amount"] == 81500.0
    assert evaluated["completeness_score"] >= 0.85
    assert evaluated["confidence_score"] >= 0.85
    assert evaluated["stage"] == "HUMAN_REVIEW"
    assert evaluated["approved_amount"] == 0
    assert any(c["clause_id"] == "CL-6.12" for c in evaluated["coverage_checks"])
    assert evaluated["clinical_validation"]["los_status"] == "APPROPRIATE"
    settlement = client.post(
        "/api/v1/claims/CLM-2026-0001/settle",
        json={"utr_reference": "UTR-TEST-BEFORE-REVIEW", "settled_amount": 81500.0},
    )
    assert settlement.status_code == 400
    assert "human reviewer must approve" in settlement.json()["detail"].lower()


def test_full_lifecycle_anomalies_reviewer_and_settlement(client: TestClient):
    # 1. Create a fresh PRE_AUTH claim and test full Pre-Auth -> Discharge -> Query -> Respond -> Approve -> Settle lifecycle
    r_create = client.post(
        "/api/v1/claims",
        json={
            "claim_type": "PRE_AUTH",
            "preferred_language": "en",
            "priority": "HIGH",
        },
    )
    assert r_create.status_code == 201
    claim_num = r_create.json()["claim_number"]

    try:
        # 2. Transition to Discharge + update metadata
        r_disch = client.post(
            f"/api/v1/claims/{claim_num}/submit-discharge",
            json={
                "discharge_date": "2026-11-20",
                "icu_days": 0,
                "final_bill_amount": 101500.0,
            },
        )
        assert r_disch.status_code == 200
        assert r_disch.json()["stage"] == "DISCHARGE_SUBMITTED"

        # 3. Ingest messy discharge summary + inflated duplicate bill with unmatched surgery
        r_doc1 = client.post(
            f"/api/v1/claims/{claim_num}/documents/text?use_llm=false",
            json={
                "doc_type": "DISCHARGE_SUMMARY",
                "filename": "discharge.txt",
                "raw_text": (
                    "Patient Name: Kavita Rao | 41Y/F | Policy Number: POL-STAR-2025-8891\n"
                    "Hospital: Apollo Specialty Hospital, Bengaluru\n"
                    "DOA: 2026-11-12 | DOD: 2026-11-20\n"
                    "Diagnosis: Community-Acquired Pneumonia (ICD-10: J18.9)\n"
                    "Procedure: IV Antibiotics and Oxygen Support"
                ),
            },
        )
        assert r_doc1.status_code == 201

        r_doc2 = client.post(
            f"/api/v1/claims/{claim_num}/documents/text?use_llm=false",
            json={
                "doc_type": "BILL",
                "filename": "bill.txt",
                "raw_text": (
                    "Single Private Room Rent (8 days x 8000) = 64000\n"
                    "Diagnostic & Pathology Panel = 18000\n"
                    "Diagnostic & Pathology Panel = 18000\n"
                    "Admission Kit & Gloves = 1500\n"
                    "Total Bill Amount: 101500"
                ),
            },
        )
        assert r_doc2.status_code == 201

        # 4. Evaluate -> flags room rent cap, duplicate line item, inflated lab panel, excessive LOS (8d > max 7d)
        r_eval = client.post(f"/api/v1/claims/{claim_num}/evaluate", json={"use_llm": False})
        assert r_eval.status_code == 200
        ev = r_eval.json()
        assert ev["stage"] == "HUMAN_REVIEW"
        assert ev["current_owner"] == "CLAIMS_REVIEWER"
        assert ev["clinical_validation"]["los_status"] == "EXCESSIVE"
        anom_types = {a["type"] for a in ev["billing_audit"]["anomalies"]}
        assert "DUPLICATE_LINE_ITEM" in anom_types
        assert "INFLATED_CHARGE" in anom_types

        # 5. Reviewer raises a QUERY -> owner shifts to HOSPITAL_DESK
        r_query = client.post(
            f"/api/v1/reviewer/claims/{claim_num}/decide",
            json={
                "decision": "QUERY",
                "reviewer_name": "Dr. Meera Nair",
                "notes": "Please submit Chest X-Ray report and clarify duplicate lab panel.",
                "requested_items": ["Chest X-Ray Report", "Revised Final Bill"],
                "query_target_owner": "HOSPITAL_DESK",
            },
        )
        assert r_query.status_code == 200
        assert r_query.json()["stage"] == "QUERY_RAISED"
        assert r_query.json()["current_owner"] == "HOSPITAL_DESK"

        # 6. Hospital responds to query -> auto re-evaluates
        r_resp = client.post(
            f"/api/v1/claims/{claim_num}/respond-query",
            json={
                "responder_type": "HOSPITAL",
                "responder_name": "Apollo Insurance Desk",
                "response_notes": "Uploaded Chest X-Ray and revised bill removing duplicate lab entry.",
                "auto_reevaluate": True,
                "use_llm": False,
            },
        )
        assert r_resp.status_code == 200

        # 7. Reviewer approves partially -> TPA settles
        r_approve = client.post(
            f"/api/v1/reviewer/claims/{claim_num}/decide",
            json={
                "decision": "PARTIAL_APPROVE",
                "reviewer_name": "Dr. Meera Nair",
                "notes": "Approved after removing duplicate lab charge and applying room rent cap.",
                "approved_amount": 55000.0,
            },
        )
        assert r_approve.status_code == 200
        assert r_approve.json()["stage"] == "DISCHARGE_APPROVED"

        r_settle = client.post(
            f"/api/v1/claims/{claim_num}/settle",
            json={
                "utr_reference": "UTR2026112700918",
                "settled_amount": 55000.0,
            },
        )
        assert r_settle.status_code == 200
        assert r_settle.json()["stage"] == "SETTLED"
        assert r_settle.json()["current_owner"] == "COMPLETED"

        # 8. Verify full audit trail recorded every step
        r_audit = client.get(f"/api/v1/reviewer/claims/{claim_num}/audit-trail")
        assert r_audit.status_code == 200
        actions = {a["action"] for a in r_audit.json()}
        assert {"CLAIM_CREATED", "DISCHARGE_PACKET_SUBMITTED", "REVIEWER_QUERY", "QUERY_RESPONDED", "REVIEWER_PARTIAL_APPROVE", "CLAIM_SETTLED"}.issubset(actions)
    finally:
        # Clean up test claim so live Supabase stays pristine
        client.delete(f"/api/v1/claims/{claim_num}")


def test_adhoc_uploaded_policy_extraction_and_multilingual_assistant(client: TestClient):
    # Test evaluating a claim whose policy is uploaded directly as a POLICY document (not pre-seeded)
    r_create = client.post(
        "/api/v1/claims",
        json={"claim_type": "DISCHARGE", "patient_name": "Vikram Das"},
    )
    assert r_create.status_code == 201
    claim_num = r_create.json()["claim_number"]

    try:
        r_pol = client.post(
            f"/api/v1/claims/{claim_num}/documents/text?use_llm=false",
            json={
                "doc_type": "POLICY",
                "filename": "policy_schedule.txt",
                "raw_text": (
                    "Insurer: Niva Bupa Health\n"
                    "Policy Number: POL-NIVA-ADHOC-99\n"
                    "Policy Start Date: 2025-02-01 | Policy End Date: 2027-01-31\n"
                    "Sum Insured: INR 400000 | Room Rent Cap: INR 4000 | Co-pay: 10%"
                ),
            },
        )
        assert r_pol.status_code == 201
        assert r_pol.json()["extracted_data"]["sum_insured"] == 400000.0

        r_up = client.post(
            f"/api/v1/claims/{claim_num}/documents/upload",
            data={"doc_type": "BILL", "use_llm": "false"},
            files={"file": ("bill.txt", b"Single Private Room Rent (2 days x 4000) = 8000\nTotal Bill Amount: 8000", "text/plain")},
        )
        assert r_up.status_code == 201
        doc_id = r_up.json()["id"]

        r_eval = client.post(f"/api/v1/claims/{claim_num}/evaluate", json={"use_llm": False})
        assert r_eval.status_code == 200
        ev = r_eval.json()
        assert any(c["clause_id"] == "CL-4.1" and c["status"] == "COVERED" for c in ev["coverage_checks"])

        # Test document deletion endpoint
        r_del_doc = client.delete(f"/api/v1/claims/{claim_num}/documents/{doc_id}")
        assert r_del_doc.status_code == 200
    finally:
        client.delete(f"/api/v1/claims/{claim_num}")

    # Query multilingual assistant using live Xkiro LLM
    r_assist = client.post(
        "/api/v1/assistant/query",
        json={
            "claim_number_or_id": "CLM-2026-0001",
            "question": "What is my current claim status and how much is covered?",
            "language": "hi",
            "is_voice_transcript": True,
        },
    )
    assert r_assist.status_code == 200
    body = r_assist.json()
    assert body["claim_number"] == "CLM-2026-0001"
    assert body["language"] == "hi"
    assert body["used_llm"] is True
    assert len(body["answer"]) > 10


def test_realtime_ingestion_chromadb_and_jina_embeddings(client: TestClient):
    # 1. Check vector store stats (knowledge base seeded via Jina into ChromaDB)
    r_stats = client.get("/api/v1/ingestion/stats")
    assert r_stats.status_code == 200
    stats = r_stats.json()
    assert stats["connected"] is True
    assert stats["jina_configured"] is True
    assert stats["embedding_model"] == "jina-embeddings-v3"
    assert stats["knowledge_base_chunks"] > 0

    # 2. Real-time batch upload of BOTH unstructured (.txt) and structured (.csv) files, auto-creating a claim
    csv_bill = (
        "description,category,quantity,unit_price,amount\n"
        "Single Private Room Rent,room_rent,3,4500,13500\n"
        "Laparoscopic Appendectomy Surgeon Fee,surgery,1,35000,35000\n"
        "Admission Kit & Gloves,consumables,1,900,900\n"
    ).encode("utf-8")
    unstructured_discharge = (
        "DISCHARGE SUMMARY - Apollo Specialty Hospital, Bengaluru\n"
        "Patient Name: Deepak Kulkarni | 39Y/M | Policy Number: POL-STAR-2025-8891\n"
        "DOA: 2026-11-21 | DOD: 2026-11-24\n"
        "Diagnosis: Acute Appendicitis (ICD-10: K35.8)\n"
        "Procedure: Laparoscopic Appendectomy under GA.\n"
        "USG Abdomen confirmed 10mm inflamed appendix. WBC 15,200/mm3."
    ).encode("utf-8")

    r_upload = client.post(
        "/api/v1/ingestion/upload",
        data={
            "claim_type": "DISCHARGE",
            "doc_type": "AUTO",
            "use_llm": "false",
            "auto_evaluate": "true",
        },
        files=[
            ("files", ("discharge_deepak.txt", unstructured_discharge, "text/plain")),
            ("files", ("itemized_bill_deepak.csv", csv_bill, "text/csv")),
        ],
    )
    assert r_upload.status_code == 201
    ing = r_upload.json()
    claim_num = ing["claim_number"]

    try:
        assert ing["created_new_claim"] is True
        assert ing["documents_ingested"] == 2
        assert ing["total_chunks_indexed"] >= 2
        assert ing["embedding_model"] == "jina-embeddings-v3"
        assert all(res["used_jina_embeddings"] is True for res in ing["results"])
        assert {res["format_type"] for res in ing["results"]} == {"structured", "unstructured"}
        # Missing CBC report initially triggers QUERY_RAISED
        assert ing["evaluated_stage"] == "QUERY_RAISED"

        # 3. Upload structured JSON lab report (with CBC) and auto re-evaluate -> resolves to DISCHARGE_APPROVED
        r_struct = client.post(
            "/api/v1/ingestion/structured",
            json={
                "claim_id_or_number": claim_num,
                "doc_type": "LAB_REPORT",
                "source_name": "ehr_labs.json",
                "payload": {
                    "patient_name": "Deepak Kulkarni",
                    "lab_findings": ["CBC Report: WBC 15200/mm3", "CRP 42 mg/L", "USG: Acute Appendicitis"],
                },
                "auto_evaluate": True,
                "use_llm": False,
            },
        )
        assert r_struct.status_code == 201
        struct_body = r_struct.json()
        assert struct_body["results"][0]["used_jina_embeddings"] is True
        assert struct_body["evaluated_stage"] == "HUMAN_REVIEW"

        # 4. Semantic search via ChromaDB + Jina retrieval.query embeddings
        r_search = client.post(
            "/api/v1/ingestion/search",
            json={
                "query": "appendicitis inflamed appendix room rent cap",
                "collection": "all",
                "claim_id_or_number": claim_num,
                "top_k": 5,
            },
        )
        assert r_search.status_code == 200
        s_body = r_search.json()
        assert s_body["used_jina_embeddings"] is True
        assert s_body["total_hits"] >= 2
        assert any("CL-4.1" in h["text"] or "Appendicitis" in h["text"] for h in s_body["hits"])
    finally:
        client.delete(f"/api/v1/claims/{claim_num}")


def test_jwt_authentication_and_bcrypt_password_hashing(client: TestClient, monkeypatch):
    import uuid
    from app.api.routes import auth as auth_routes
    from app.core.database import SessionLocal
    from app.models.db_models import EmailVerification, User

    unique_email = f"test_{uuid.uuid4().hex[:8]}@claimscopilot.ai"
    raw_password = "StrongPassword@2026"
    sent_codes: dict[str, str] = {}
    monkeypatch.setattr(
        auth_routes,
        "send_verification_email",
        lambda recipient, code: sent_codes.__setitem__(recipient, code),
    )

    weak_password = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Weak Password",
            "email": f"weak-{uuid.uuid4().hex[:8]}@example.test",
            "password": "password123",
        },
    )
    assert weak_password.status_code == 422

    # 1. Registration sends a code but does not create an account or issue a token.
    r_reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Priya Menon",
            "email": unique_email,
            "password": raw_password,
            "role": "PATIENT",
            "organization": "Test TPA Desk",
        },
    )
    assert r_reg.status_code == 202
    assert "access_token" not in r_reg.json()
    assert unique_email in sent_codes
    assert sent_codes[unique_email] not in r_reg.text
    assert client.post(
        "/api/v1/auth/resend-verification",
        json={"email": unique_email},
    ).status_code == 429
    assert client.post(
        "/api/v1/auth/login",
        json={"email": unique_email, "password": raw_password},
    ).status_code == 401

    incorrect_code = "000000" if sent_codes[unique_email] != "000000" else "000001"
    r_invalid_code = client.post(
        "/api/v1/auth/verify-email",
        json={"email": unique_email, "verification_code": incorrect_code},
    )
    assert r_invalid_code.status_code == 400

    r_verify = client.post(
        "/api/v1/auth/verify-email",
        json={"email": unique_email, "verification_code": sent_codes[unique_email]},
    )
    assert r_verify.status_code == 200
    reg_body = r_verify.json()
    assert reg_body["token_type"] == "bearer"
    assert len(reg_body["access_token"]) > 20
    assert reg_body["user"]["email"] == unique_email
    assert reg_body["user"]["role"] == "PATIENT"

    try:
        # 2. Verify password is stored as bcrypt hash, never plaintext.
        db = SessionLocal()
        try:
            user_row = db.query(User).filter(User.email == unique_email).first()
            assert user_row is not None
            assert user_row.hashed_password != raw_password
            assert user_row.hashed_password.startswith("$2")
        finally:
            db.close()

        # 3. Verify /me requires a valid JWT.
        assert client.get("/api/v1/auth/me", headers={"Authorization": ""}).status_code == 401
        r_me = client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {reg_body['access_token']}"},
        )
        assert r_me.status_code == 200
        assert r_me.json()["email"] == unique_email

        # 4. Login with wrong password fails, right password succeeds.
        r_bad = client.post(
            "/api/v1/auth/login",
            json={"email": unique_email, "password": "WrongPassword!"},
        )
        assert r_bad.status_code == 401

        r_login = client.post(
            "/api/v1/auth/login",
            json={"email": unique_email, "password": raw_password},
        )
        assert r_login.status_code == 200
        assert len(r_login.json()["access_token"]) > 20
    finally:
        db = SessionLocal()
        try:
            db.query(EmailVerification).filter(EmailVerification.email == unique_email).delete()
            db.query(User).filter(User.email == unique_email).delete()
            db.commit()
        finally:
            db.close()


def test_role_scoping_and_privileged_routes(client: TestClient, monkeypatch):
    import uuid
    from app.api.routes import auth as auth_routes
    from app.core.database import SessionLocal
    from app.models.db_models import EmailVerification, User

    sent_codes: dict[str, str] = {}
    monkeypatch.setattr(
        auth_routes,
        "send_verification_email",
        lambda recipient, code: sent_codes.__setitem__(recipient, code),
    )

    def register_patient(email: str, full_name: str) -> dict:
        started = client.post(
            "/api/v1/auth/register",
            headers={"Authorization": ""},
            json={"full_name": full_name, "email": email, "password": "StrongPassword@2026"},
        )
        assert started.status_code == 202
        verified = client.post(
            "/api/v1/auth/verify-email",
            headers={"Authorization": ""},
            json={"email": email, "verification_code": sent_codes[email]},
        )
        assert verified.status_code == 200
        return verified.json()

    email = f"patient-{uuid.uuid4().hex}@example.test"
    register = register_patient(email, "Test Patient")
    patient_headers = {"Authorization": f"Bearer {register['access_token']}"}

    other_email = f"patient-{uuid.uuid4().hex}@example.test"
    other = register_patient(other_email, "Other Patient")
    other_headers = {"Authorization": f"Bearer {other['access_token']}"}

    escalated = client.post(
        "/api/v1/auth/register",
        headers={"Authorization": ""},
        json={
            "full_name": "Untrusted Admin",
            "email": f"admin-{uuid.uuid4().hex}@example.test",
            "password": "StrongPassword@2026",
            "role": "ADMIN",
        },
    )
    assert escalated.status_code == 403
    assert client.get("/api/v1/claims", headers={"Authorization": ""}).status_code == 401
    assert client.get("/api/v1/reviewer/queue", headers=patient_headers).status_code == 403
    assert client.post(
        "/api/v1/claims",
        headers=patient_headers,
        json={"patient_age": 121},
    ).status_code == 422
    assert client.post(
        "/api/v1/claims",
        headers=patient_headers,
        json={"claimed_amount": 0},
    ).status_code == 422
    assert client.post(
        "/api/v1/claims",
        headers=patient_headers,
        json={
            "admission_date": "2026-11-20",
            "discharge_date": "2026-11-19",
        },
    ).status_code == 422
    assert client.post(
        "/api/v1/auth/users",
        headers=patient_headers,
        json={
            "full_name": "Unauthorized Staff",
            "email": f"staff-{uuid.uuid4().hex}@example.test",
            "password": "StrongPassword@2026",
            "role": "CLAIMS_REVIEWER",
        },
    ).status_code == 403

    created = client.post(
        "/api/v1/claims",
        json={
            "claim_type": "PRE_AUTH",
            "patient_name": "Test Patient",
            "patient_email": email,
            "hospital_name": "Apollo Specialty Hospital, Bengaluru",
            "preferred_language": "en",
        },
    )
    assert created.status_code == 201
    claim_number = created.json()["claim_number"]
    try:
        own_claims = client.get("/api/v1/claims", headers=patient_headers)
        assert own_claims.status_code == 200
        assert [claim["claim_number"] for claim in own_claims.json()] == [claim_number]
        assert client.get(f"/api/v1/claims/{claim_number}", headers=other_headers).status_code == 404

        hospital_login = client.post(
            "/api/v1/auth/login",
            headers={"Authorization": ""},
            json={"email": "hospital@apollodesk.in", "password": "Demo@1234"},
        )
        assert hospital_login.status_code == 200
        hospital_headers = {"Authorization": f"Bearer {hospital_login.json()['access_token']}"}
        assert client.get(f"/api/v1/claims/{claim_number}", headers=hospital_headers).status_code == 200
        assert client.delete(
            f"/api/v1/claims/{claim_number}",
            headers=other_headers,
        ).status_code == 404
        deleted = client.delete(
            f"/api/v1/claims/{claim_number}",
            headers=patient_headers,
        )
        assert deleted.status_code == 200
        assert deleted.json()["claim_number"] == claim_number
        assert client.get(f"/api/v1/claims/{claim_number}", headers=patient_headers).status_code == 404
    finally:
        client.delete(f"/api/v1/claims/{claim_number}")
        db = SessionLocal()
        try:
            db.query(EmailVerification).filter(
                EmailVerification.email.in_([email, other_email])
            ).delete(synchronize_session=False)
            db.query(User).filter(User.email.in_([email, other_email])).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()


def test_digital_twin_is_advisory_and_does_not_mutate_claim(client: TestClient):
    from app.core.database import SessionLocal
    from app.models.db_models import Claim

    created = client.post(
        "/api/v1/claims",
        json={
            "claim_type": "DISCHARGE",
            "patient_name": "Digital Twin Test",
            "claimed_amount": 1000,
            "preferred_language": "en",
        },
    )
    assert created.status_code == 201
    claim_number = created.json()["claim_number"]

    db = SessionLocal()
    try:
        claim = db.query(Claim).filter(Claim.claim_number == claim_number).first()
        claim.eligible_amount = 800
        claim.patient_payable_amount = 200
        claim.missing_documents = ["Initial prescription"]
        claim.coverage_checks = [{
            "check_name": "Room Rent Cap",
            "status": "PARTIALLY_COVERED",
            "clause_id": "CL-4.1",
            "reasoning": "Room charges exceed the policy limit.",
        }]
        claim.clinical_validation = {"los_status": "APPROPRIATE", "medical_necessity_status": "APPROPRIATE"}
        claim.billing_audit = {
            "anomalies": [{
                "type": "DUPLICATE_LINE_ITEM",
                "item": "Duplicate lab panel",
                "deduction": 100,
            }]
        }
        db.commit()
    finally:
        db.close()

    try:
        response = client.post(
            f"/api/v1/claims/{claim_number}/digital-twin",
            json={
                "uploaded_document_types": ["PRESCRIPTION"],
                "corrected_room_category": "SHARED",
                "reconciled_anomaly_indices": [0],
            },
        )
        assert response.status_code == 200
        preview = response.json()
        assert preview["original_missing_documents"] == ["Initial prescription"]
        assert preview["simulated_missing_documents"] == []
        assert preview["original_readiness_score"] < preview["simulated_readiness_score"]
        assert preview["simulated_eligible_amount"] == 900
        assert "Simulation only" in preview["disclaimer"]

        actual = client.get(f"/api/v1/claims/{claim_number}").json()
        assert actual["missing_documents"] == ["Initial prescription"]
        assert actual["eligible_amount"] == 800
        assert actual["billing_audit"]["anomalies"][0]["type"] == "DUPLICATE_LINE_ITEM"
    finally:
        client.delete(f"/api/v1/claims/{claim_number}")


