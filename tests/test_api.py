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


def test_hospital_directory_lists_active_teams_and_reference_details(client: TestClient):
    import uuid

    from app.core.database import SessionLocal
    from app.models.db_models import User

    db = SessionLocal()
    user_ids = []
    try:
        suffix = uuid.uuid4().hex
        active = User(
            full_name="Chettinad Directory Test",
            email=f"chettinad-{suffix}@example.test",
            hashed_password="test-only",
            role="HOSPITAL_DESK",
            organization="Chettinad Hospitals",
            is_active=True,
        )
        inactive = User(
            full_name="Inactive Directory Test",
            email=f"inactive-hospital-{suffix}@example.test",
            hashed_password="test-only",
            role="HOSPITAL_DESK",
            organization=f"Inactive Hospital {suffix}",
            is_active=False,
        )
        db.add_all([active, inactive])
        db.commit()
        db.refresh(active)
        db.refresh(inactive)
        user_ids = [active.id, inactive.id]

        response = client.get("/api/v1/reference/hospitals")
        assert response.status_code == 200
        hospitals = {item["hospital_name"]: item for item in response.json()}
        assert "Chettinad Hospitals" in hospitals
        assert f"Inactive Hospital {suffix}" not in hospitals
        assert hospitals["Apollo Specialty Hospital, Bengaluru"]["hospital_id"] == "HOSP-BLR-001"
        assert hospitals["Apollo Specialty Hospital, Bengaluru"]["city"] == "Bengaluru"
    finally:
        if user_ids:
            db.query(User).filter(User.id.in_(user_ids)).delete(synchronize_session=False)
            db.commit()
        db.close()


def test_admin_provisioning_generates_and_emails_temporary_password(client: TestClient, monkeypatch):
    import re
    import uuid

    from app.api.routes import auth as auth_routes
    from app.core.database import SessionLocal
    from app.core.security import verify_password
    from app.models.db_models import User

    email = f"provisioned-{uuid.uuid4().hex}@example.test"
    sent = []
    monkeypatch.setattr(
        auth_routes,
        "send_staff_credentials_email",
        lambda recipient, full_name, role, password: sent.append((recipient, full_name, role, password)),
    )
    db = SessionLocal()
    user_id = None
    try:
        response = client.post(
            "/api/v1/auth/users",
            json={
                "full_name": "Provisioned Staff",
                "email": email,
                "role": "CLAIMS_REVIEWER",
            },
        )
        assert response.status_code == 201
        result = response.json()
        assert result["email_sent"] is True
        assert result["email_error"] is None
        assert result["user"]["role"] == "CLAIMS_REVIEWER"
        temporary_password = result["temporary_password"]
        assert len(temporary_password) == 24
        assert re.search(r"[A-Z]", temporary_password)
        assert re.search(r"\d", temporary_password)
        assert sent == [(email, "Provisioned Staff", "CLAIMS_REVIEWER", temporary_password)]

        user = db.query(User).filter(User.email == email).one()
        user_id = user.id
        assert verify_password(temporary_password, user.hashed_password)
    finally:
        if user_id:
            db.query(User).filter(User.id == user_id).delete(synchronize_session=False)
            db.commit()
        db.close()


def test_provisioned_account_remains_visible_when_credentials_email_fails(
    client: TestClient,
    monkeypatch,
):
    import uuid

    from app.api.routes import auth as auth_routes
    from app.core.database import SessionLocal
    from app.services.email_service import EmailDeliveryError
    from app.models.db_models import User

    email = f"provision-failed-{uuid.uuid4().hex}@example.test"

    def fail_email(*_args):
        raise EmailDeliveryError("Email delivery is not configured.")

    monkeypatch.setattr(auth_routes, "send_staff_credentials_email", fail_email)
    db = SessionLocal()
    user_id = None
    try:
        response = client.post(
            "/api/v1/auth/users",
            json={
                "full_name": "Email Failure Staff",
                "email": email,
                "role": "CLAIMS_REVIEWER",
            },
        )
        assert response.status_code == 201
        result = response.json()
        assert result["email_sent"] is False
        assert "not configured" in result["email_error"]
        assert len(result["temporary_password"]) == 24
        user = db.query(User).filter(User.email == email).one()
        user_id = user.id
        assert user.is_active is True
    finally:
        if user_id:
            db.query(User).filter(User.id == user_id).delete(synchronize_session=False)
            db.commit()
        db.close()


def test_admin_can_deactivate_and_reactivate_users_but_not_self(client: TestClient):
    import uuid

    from app.core.database import SessionLocal
    from app.core.security import create_access_token, decode_access_token, hash_password
    from app.models.db_models import User

    email = f"status-user-{uuid.uuid4().hex}@example.test"
    db = SessionLocal()
    user = User(
        full_name="Status Test User",
        email=email,
        hashed_password=hash_password("StrongPassword@2026"),
        role="PATIENT",
        is_active=True,
    )
    try:
        db.add(user)
        db.commit()
        db.refresh(user)
        token, _ = create_access_token({"sub": user.id, "email": user.email, "role": user.role})
        user_headers = {"Authorization": f"Bearer {token}"}

        deactivated = client.patch(
            f"/api/v1/auth/users/{user.id}/status",
            json={"is_active": False},
        )
        assert deactivated.status_code == 200
        assert deactivated.json()["is_active"] is False
        assert client.get("/api/v1/auth/me", headers=user_headers).status_code == 401

        activated = client.patch(
            f"/api/v1/auth/users/{user.id}/status",
            json={"is_active": True},
        )
        assert activated.status_code == 200
        assert activated.json()["is_active"] is True
        assert client.get("/api/v1/auth/me", headers=user_headers).status_code == 200

        admin_token = client.headers["Authorization"].split(" ", 1)[1]
        admin_id = decode_access_token(admin_token)["sub"]
        self_deactivation = client.patch(
            f"/api/v1/auth/users/{admin_id}/status",
            json={"is_active": False},
        )
        assert self_deactivation.status_code == 409
    finally:
        db.delete(user)
        db.commit()
        db.close()


def test_admin_can_update_deactivate_and_safely_delete_policy(client: TestClient):
    import uuid

    from app.core.database import SessionLocal
    from app.core.security import create_access_token
    from app.models.db_models import Claim, PolicyTemplate, User

    suffix = uuid.uuid4().hex[:12]
    policy_number = f"POL-TEST-{suffix}"
    payload = {
        "policy_number": policy_number,
        "insurer_name": "Test Health",
        "plan_name": "Test Gold",
        "holder_name": "Test Holder",
        "policy_start_date": "2025-01-01",
        "policy_end_date": "2027-12-31",
        "sum_insured": 100000,
        "available_balance": 90000,
        "room_rent_daily_cap": 5000,
        "icu_daily_cap": 10000,
        "copay_pct": 0,
        "initial_waiting_days": 30,
        "ped_waiting_days": 1095,
        "declared_peds": [],
        "specific_waiting_periods": {},
        "sub_limits": [],
        "exclusions": [],
        "network_hospitals": [],
        "clauses": {},
    }
    db = SessionLocal()
    policy_id = None
    test_claim = None
    reviewer = None
    try:
        created = client.post("/api/v1/reference/policies", json=payload)
        assert created.status_code == 201
        policy_id = created.json()["id"]
        assert created.json()["is_active"] is True

        updated_payload = {**payload, "room_rent_daily_cap": 7500}
        updated = client.put(f"/api/v1/reference/policies/{policy_id}", json=updated_payload)
        assert updated.status_code == 200
        assert updated.json()["room_rent_daily_cap"] == 7500

        deactivated = client.patch(
            f"/api/v1/reference/policies/{policy_id}/status",
            json={"is_active": False},
        )
        assert deactivated.status_code == 200
        assert deactivated.json()["is_active"] is False

        reviewer = User(
            full_name="Policy Visibility Reviewer",
            email=f"policy-reviewer-{suffix}@example.test",
            hashed_password="test-only",
            role="CLAIMS_REVIEWER",
            is_active=True,
        )
        db.add(reviewer)
        db.commit()
        db.refresh(reviewer)
        token, _ = create_access_token({
            "sub": reviewer.id,
            "email": reviewer.email,
            "role": reviewer.role,
        })
        hidden_from_staff = client.get(
            "/api/v1/reference/policies",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert hidden_from_staff.status_code == 200
        assert all(item["id"] != policy_id for item in hidden_from_staff.json())

        test_claim = Claim(
            claim_number=f"CLM-TEST-POLICY-{suffix}",
            claim_type="DISCHARGE",
            stage="HUMAN_REVIEW",
            current_owner="INSURER_AI_COPILOT",
            pending_action="Test policy reference",
            priority="NORMAL",
            patient_name="Policy Reference Test",
            policy_number=policy_number,
        )
        db.add(test_claim)
        db.commit()

        evaluation = client.post(
            f"/api/v1/claims/{test_claim.claim_number}/evaluate",
            json={"use_llm": False},
        )
        assert evaluation.status_code == 200
        inactive_check = next(
            check for check in evaluation.json()["coverage_checks"]
            if check["clause_id"] == "POLICY-INACTIVE"
        )
        assert inactive_check["status"] == "NEEDS_REVIEW"

        blocked_delete = client.delete(f"/api/v1/reference/policies/{policy_id}")
        assert blocked_delete.status_code == 409
        assert "deactivate it instead" in blocked_delete.json()["detail"].lower()

        db.delete(test_claim)
        db.commit()
        deleted = client.delete(f"/api/v1/reference/policies/{policy_id}")
        assert deleted.status_code == 204
    finally:
        if test_claim is not None:
            db.expire_all()
            persisted_claim = db.query(Claim).filter(Claim.id == test_claim.id).first()
            if persisted_claim:
                db.delete(persisted_claim)
        if policy_id:
            db.query(PolicyTemplate).filter(PolicyTemplate.id == policy_id).delete(synchronize_session=False)
        if reviewer is not None:
            db.query(User).filter(User.id == reviewer.id).delete(synchronize_session=False)
        db.commit()
        db.close()


def test_admin_can_update_and_delete_hospital_rates(client: TestClient):
    import uuid

    suffix = uuid.uuid4().hex[:12].upper()
    payload = {
        "item_code": f"TRF-TEST-{suffix}",
        "item_name": "Test hospital service",
        "category": "surgery",
        "keywords": ["test service"],
        "standard_rate": 1000,
        "max_allowed_rate": 2000,
        "unit": "per_procedure",
        "city_tier": "Tier-1",
    }
    created = client.post("/api/v1/reference/tariffs", json=payload)
    assert created.status_code == 201
    tariff_id = created.json()["id"]

    updated_payload = {**payload, "standard_rate": 1500, "max_allowed_rate": 2500}
    updated = client.put(f"/api/v1/reference/tariffs/{tariff_id}", json=updated_payload)
    assert updated.status_code == 200
    assert updated.json()["standard_rate"] == 1500

    deleted = client.delete(f"/api/v1/reference/tariffs/{tariff_id}")
    assert deleted.status_code == 204


def test_past_due_claim_filter_excludes_future_and_closed_claims(client: TestClient):
    from datetime import datetime, timedelta, timezone
    import uuid

    from app.core.database import SessionLocal
    from app.models.db_models import Claim

    db = SessionLocal()
    suffix = uuid.uuid4().hex[:12]
    now = datetime.now(timezone.utc)
    claims = [
        Claim(
            claim_number=f"CLM-TEST-OVERDUE-{suffix}",
            claim_type="DISCHARGE",
            stage="HUMAN_REVIEW",
            current_owner="INSURER_AI_COPILOT",
            pending_action="Review overdue claim",
            priority="HIGH",
            patient_name="Past Due Test",
            sla_deadline=now - timedelta(hours=1),
        ),
        Claim(
            claim_number=f"CLM-TEST-FUTURE-{suffix}",
            claim_type="DISCHARGE",
            stage="HUMAN_REVIEW",
            current_owner="INSURER_AI_COPILOT",
            pending_action="Review future claim",
            priority="HIGH",
            patient_name="Future Test",
            sla_deadline=now + timedelta(hours=1),
        ),
        Claim(
            claim_number=f"CLM-TEST-CLOSED-{suffix}",
            claim_type="DISCHARGE",
            stage="SETTLED",
            current_owner="INSURER_AI_COPILOT",
            pending_action="Closed claim",
            priority="HIGH",
            patient_name="Closed Test",
            sla_deadline=now - timedelta(hours=1),
        ),
    ]
    try:
        db.add_all(claims)
        db.commit()
        overdue_number = claims[0].claim_number

        response = client.get("/api/v1/claims", params={"past_due": "true"})

        assert response.status_code == 200
        results = response.json()
        by_number = {claim["claim_number"]: claim for claim in results}
        assert overdue_number in by_number
        assert claims[0].sla_deadline is not None
        assert claims[1].claim_number not in by_number
        assert claims[2].claim_number not in by_number
        assert by_number[overdue_number]["sla_deadline"] is not None
    finally:
        for claim in claims:
            db.delete(claim)
        db.commit()
        db.close()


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
            "hospital_name": "Apollo Specialty Hospital, Bengaluru",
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
        json={
            "claim_type": "DISCHARGE",
            "patient_name": "Vikram Das",
            "hospital_name": "Apollo Specialty Hospital, Bengaluru",
        },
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

    # Query multilingual assistant using live Gemini LLM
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


def test_patient_can_delete_document_on_own_claim(client: TestClient, monkeypatch):
    import uuid

    from app.api.routes import claims as claims_routes
    from app.core.database import SessionLocal
    from app.core.security import create_access_token
    from app.models.db_models import AuditLog, Claim, ClaimDocument, User

    db = SessionLocal()
    patient = User(
        full_name="Test Patient",
        email=f"test-patient-{uuid.uuid4().hex}@example.test",
        hashed_password="test-only",
        role="PATIENT",
        is_active=True,
    )
    claim = None
    original_auth = client.headers.get("Authorization")
    try:
        db.add(patient)
        db.flush()
        claim = Claim(
            claim_number=f"CLM-TEST-DOC-{uuid.uuid4().hex[:12]}",
            claim_type="DISCHARGE",
            patient_name=patient.full_name,
            patient_user_id=patient.id,
        )
        db.add(claim)
        db.flush()
        doc = ClaimDocument(
            claim_id=claim.id,
            doc_type="BILL",
            filename="test-bill.txt",
            content_type="text/plain",
            raw_text="Test document",
            extracted_data={},
            extraction_confidence=0.0,
            extraction_warnings=[],
        )
        db.add(doc)
        db.commit()
        claim_number = claim.claim_number
        claim_id = claim.id
        doc_id = doc.id

        monkeypatch.setattr(claims_routes.vector_store, "delete_by_document", lambda _: None)
        token, _ = create_access_token({
            "sub": patient.id,
            "email": patient.email,
            "role": patient.role,
        })
        client.headers["Authorization"] = f"Bearer {token}"

        response = client.delete(f"/api/v1/claims/{claim_number}/documents/{doc_id}")

        assert response.status_code == 200
        assert response.json() == {
            "deleted": True,
            "document_id": doc_id,
            "filename": "test-bill.txt",
        }
        db.expire_all()
        assert db.query(ClaimDocument).filter(ClaimDocument.id == doc_id).first() is None
        audit = db.query(AuditLog).filter(AuditLog.claim_id == claim_id).one()
        assert audit.actor_type == "PATIENT"
        assert audit.action == "DOCUMENT_DELETED"
        refreshed_claim = db.query(Claim).filter(Claim.id == claim_id).one()
        assert refreshed_claim.current_owner == "INSURER_AI_COPILOT"
        assert refreshed_claim.pending_action == "Re-run AI Copilot evaluation after a document was removed"
    finally:
        client.headers["Authorization"] = original_auth or ""
        if claim is not None:
            db.delete(claim)
        db.delete(patient)
        db.commit()
        db.close()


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


def test_otp_password_reset_and_generic_unknown_email_response(client: TestClient, monkeypatch):
    import uuid
    from app.api.routes import auth as auth_routes
    from app.core.database import SessionLocal
    from app.core.security import hash_password
    from app.models.db_models import PasswordReset, User

    email = f"password-reset-{uuid.uuid4().hex}@example.test"
    old_password = "OldPassword@2026"
    new_password = "NewPassword@2026"
    sent_codes: dict[str, str] = {}
    monkeypatch.setattr(
        auth_routes,
        "send_password_reset_email",
        lambda recipient, code: sent_codes.__setitem__(recipient, code),
    )
    db = SessionLocal()
    try:
        db.add(
            User(
                full_name="Password Reset Test",
                email=email,
                hashed_password=hash_password(old_password),
                role="PATIENT",
                is_active=True,
            )
        )
        db.commit()
    finally:
        db.close()

    try:
        request = client.post(
            "/api/v1/auth/request-password-reset",
            headers={"Authorization": ""},
            json={"email": email},
        )
        assert request.status_code == 202
        assert email in sent_codes
        assert sent_codes[email] not in request.text

        unknown = client.post(
            "/api/v1/auth/request-password-reset",
            headers={"Authorization": ""},
            json={"email": f"missing-{uuid.uuid4().hex}@example.test"},
        )
        assert unknown.status_code == 202
        assert unknown.json()["message"] == request.json()["message"]

        throttled = client.post(
            "/api/v1/auth/request-password-reset",
            headers={"Authorization": ""},
            json={"email": email},
        )
        assert throttled.status_code == 202
        assert len(sent_codes) == 1

        wrong_code = "000000" if sent_codes[email] != "000000" else "000001"
        invalid = client.post(
            "/api/v1/auth/reset-password",
            headers={"Authorization": ""},
            json={"email": email, "verification_code": wrong_code, "new_password": new_password},
        )
        assert invalid.status_code == 400

        reset = client.post(
            "/api/v1/auth/reset-password",
            headers={"Authorization": ""},
            json={
                "email": email,
                "verification_code": sent_codes[email],
                "new_password": new_password,
            },
        )
        assert reset.status_code == 200
        assert client.post(
            "/api/v1/auth/login",
            headers={"Authorization": ""},
            json={"email": email, "password": old_password},
        ).status_code == 401
        assert client.post(
            "/api/v1/auth/login",
            headers={"Authorization": ""},
            json={"email": email, "password": new_password},
        ).status_code == 200
        assert client.post(
            "/api/v1/auth/reset-password",
            headers={"Authorization": ""},
            json={
                "email": email,
                "verification_code": sent_codes[email],
                "new_password": old_password,
            },
        ).status_code == 400
    finally:
        db = SessionLocal()
        try:
            db.query(PasswordReset).filter(PasswordReset.email == email).delete()
            db.query(User).filter(User.email == email).delete()
            db.commit()
        finally:
            db.close()


def test_profile_can_be_updated_for_every_role(client: TestClient):
    import uuid
    from app.core.database import SessionLocal
    from app.core.security import create_access_token
    from app.models.db_models import User

    roles = ("PATIENT", "HOSPITAL_DESK", "CLAIMS_REVIEWER", "ADMIN")
    users: list[User] = []
    db = SessionLocal()
    try:
        for role in roles:
            user = User(
                full_name=f"Profile {role}",
                email=f"profile-{role.lower()}-{uuid.uuid4().hex}@example.test",
                hashed_password="test-only",
                role=role,
                organization=None if role == "PATIENT" else "Initial Organization",
                is_active=True,
            )
            db.add(user)
            users.append(user)
        db.commit()
        for user in users:
            db.refresh(user)
    finally:
        db.close()

    try:
        for user in users:
            token, _ = create_access_token({"sub": user.id, "email": user.email, "role": user.role})
            profile = client.patch(
                "/api/v1/auth/me",
                headers={"Authorization": f"Bearer {token}"},
                json={
                    "full_name": f"Updated {user.role}",
                    "mobile_number": "+1 (415) 555-0132",
                    "alternate_mobile_number": "415-555-0144",
                    **({"organization": "Updated Organization"} if user.role != "PATIENT" else {}),
                },
            )
            assert profile.status_code == 200
            assert profile.json()["full_name"] == f"Updated {user.role}"
            assert profile.json()["mobile_number"] == "+1 (415) 555-0132"
            assert profile.json()["alternate_mobile_number"] == "415-555-0144"
            if user.role != "PATIENT":
                assert profile.json()["organization"] == "Updated Organization"

        patient = users[0]
        patient_token, _ = create_access_token(
            {"sub": patient.id, "email": patient.email, "role": patient.role}
        )
        assert client.patch(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {patient_token}"},
            json={"organization": "Not permitted"},
        ).status_code == 403
        assert client.patch(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {patient_token}"},
            json={"mobile_number": "invalid"},
        ).status_code == 422
    finally:
        db = SessionLocal()
        try:
            db.query(User).filter(User.id.in_([user.id for user in users])).delete(
                synchronize_session=False
            )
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
        json={"hospital_name": "Hospital Without a Team", "claimed_amount": 1},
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
    assert created.json()["hospital_id"] == "HOSP-BLR-001"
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
            "hospital_name": "Apollo Specialty Hospital, Bengaluru",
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


