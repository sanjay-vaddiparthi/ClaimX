"""Tests for pre-submission estimator, shareable timelines, notifications/comments, and persistent voice assistant."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def auth_clients():
    with TestClient(app) as admin_client:
        from app.core.database import SessionLocal
        from app.core.security import create_access_token
        from app.models.db_models import Claim, User

        db = SessionLocal()
        admin_id = None
        patient_id = None
        created_claim_numbers: list[str] = []
        try:
            admin = User(
                full_name="Feature Test Admin",
                email=f"feature-admin-{uuid.uuid4().hex}@example.test",
                hashed_password="test-only",
                role="ADMIN",
                is_active=True,
            )
            patient = User(
                full_name="Feature Test Patient",
                email=f"feature-patient-{uuid.uuid4().hex}@example.test",
                hashed_password="test-only",
                role="PATIENT",
                is_active=True,
            )
            db.add_all([admin, patient])
            db.commit()
            db.refresh(admin)
            db.refresh(patient)
            admin_id = admin.id
            patient_id = patient.id

            admin_token, _ = create_access_token({"sub": admin.id, "email": admin.email, "role": admin.role})
            patient_token, _ = create_access_token({"sub": patient.id, "email": patient.email, "role": patient.role})
            admin_client.headers["Authorization"] = f"Bearer {admin_token}"

            yield {
                "admin": admin_client,
                "patient_headers": {"Authorization": f"Bearer {patient_token}"},
                "patient_email": patient.email,
                "created_claims": created_claim_numbers,
            }
        finally:
            db = SessionLocal()
            try:
                for cn in created_claim_numbers:
                    c = db.query(Claim).filter(Claim.claim_number == cn).first()
                    if c:
                        db.delete(c)
                for uid in (admin_id, patient_id):
                    if uid:
                        u = db.query(User).filter(User.id == uid).first()
                        if u:
                            db.delete(u)
                db.commit()
            finally:
                db.close()


def test_pre_submission_coverage_estimator(auth_clients):
    client: TestClient = auth_clients["admin"]
    policies = client.get("/api/v1/reference/policies").json()
    assert policies, "Seeded policies expected"
    pol_num = policies[0]["policy_number"]

    res = client.post(
        "/api/v1/claims/estimate",
        json={
            "policy_number": pol_num,
            "primary_diagnosis": "Acute Appendicitis",
            "icd_code": "K35.8",
            "procedures": ["Laparoscopic Appendectomy"],
            "room_category": "deluxe_suite",
            "daily_room_rate": 14000,
            "estimated_los_days": 3,
            "estimated_icu_days": 0,
            "estimated_total_amount": 90000,
            "estimated_consumables_amount": 2500,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["policy_found"] is True
    assert body["estimated_total_cost"] == 90000.0
    assert body["estimated_patient_payable"] > 0
    assert any(item["category"] == "policy_rule" for item in body["deduction_breakdown"])
    assert len(body["required_documents"]) >= 3

    missing_res = client.post(
        "/api/v1/claims/estimate",
        json={
            "policy_number": "POL-UNKNOWN-9999",
            "primary_diagnosis": "Fever",
            "room_category": "general_ward",
        },
    )
    assert missing_res.status_code == 200
    assert missing_res.json()["policy_found"] is False
    assert missing_res.json()["coverage_verdict"] == "POLICY_UNVERIFIED"


def test_share_links_comments_notifications_and_assistant(auth_clients, monkeypatch):
    client: TestClient = auth_clients["admin"]
    patient_headers = auth_clients["patient_headers"]
    hospitals = client.get("/api/v1/reference/hospitals").json()
    policies = client.get("/api/v1/reference/policies").json()
    assert hospitals and policies

    created = client.post(
        "/api/v1/claims",
        json={
            "claim_type": "PRE_AUTH",
            "priority": "NORMAL",
            "patient_name": "Feature Test Patient",
            "patient_email": auth_clients["patient_email"],
            "patient_phone": "9876543210",
            "policy_number": policies[0]["policy_number"],
            "hospital_name": hospitals[0]["hospital_name"],
            "hospital_id": hospitals[0]["hospital_id"],
            "primary_diagnosis": "Acute Appendicitis",
            "icd_code": "K35.8",
            "procedures": ["Laparoscopic Appendectomy"],
            "claimed_amount": 65000,
        },
    )
    assert created.status_code == 201
    claim_number = created.json()["claim_number"]
    auth_clients["created_claims"].append(claim_number)

    # 1. Shareable Read-Only Timeline Link (public without auth)
    share_res = client.post(f"/api/v1/claims/{claim_number}/share-links", json={"expires_in_hours": 24})
    assert share_res.status_code == 201
    share_data = share_res.json()
    token = share_data["token"]

    anon = TestClient(app)
    pub = anon.get(f"/api/v1/public/claims/{token}")
    assert pub.status_code == 200
    assert pub.json()["claim_number"] == claim_number
    assert len(pub.json()["timeline"]) >= 1

    revoke_res = client.delete(f"/api/v1/claims/{claim_number}/share-links/{share_data['id']}")
    assert revoke_res.status_code == 200
    assert anon.get(f"/api/v1/public/claims/{token}").status_code == 404

    # 2. Threaded comments & visibility filtering + notifications
    c_public = client.post(
        f"/api/v1/claims/{claim_number}/comments",
        json={"body": "Please confirm admission time.", "visibility": "ALL"},
    )
    assert c_public.status_code == 201
    c_internal = client.post(
        f"/api/v1/claims/{claim_number}/comments",
        json={"body": "Internal tariff check pending.", "visibility": "INTERNAL"},
    )
    assert c_internal.status_code == 201

    patient_comments = client.get(f"/api/v1/claims/{claim_number}/comments", headers=patient_headers)
    assert patient_comments.status_code == 200
    assert [c["body"] for c in patient_comments.json()] == ["Please confirm admission time."]

    patient_notifs = client.get("/api/v1/notifications", headers=patient_headers)
    assert patient_notifs.status_code == 200
    assert patient_notifs.json()["unread_count"] >= 1
    assert client.post("/api/v1/notifications/read-all", headers=patient_headers).status_code == 200
    assert client.get("/api/v1/notifications", headers=patient_headers).json()["unread_count"] == 0

    # SLA escalation check
    from app.core.database import SessionLocal
    from app.models.db_models import Claim

    db = SessionLocal()
    try:
        db_claim = db.query(Claim).filter(Claim.claim_number == claim_number).first()
        db_claim.sla_deadline = datetime.now(timezone.utc) - timedelta(hours=2)
        db.commit()
    finally:
        db.close()

    sla_res = client.post("/api/v1/notifications/check-sla")
    assert sla_res.status_code == 200
    assert sla_res.json()["overdue_claims_checked"] >= 1

    # 3. Persisted Assistant History & Audio Transcription
    import app.api.routes.assistant as assistant_route

    class FakeAssistantLLM:
        is_configured = True

        @staticmethod
        def invoke_text(**_kwargs):
            return ("Your claim is currently submitted.", True, None)

        @staticmethod
        def transcribe_audio(**_kwargs):
            return ("What is my claim status?", True, None)

    monkeypatch.setattr(assistant_route, "llm_client", FakeAssistantLLM())

    transcribe_res = client.post(
        "/api/v1/assistant/transcribe",
        data={"language": "en"},
        files={"file": ("question.webm", b"fake-audio-bytes", "audio/webm")},
    )
    assert transcribe_res.status_code == 200
    assert transcribe_res.json()["transcript"] == "What is my claim status?"

    q_res = client.post(
        "/api/v1/assistant/query",
        json={
            "claim_number_or_id": claim_number,
            "question": "What is my claim status?",
            "language": "en",
            "is_voice_transcript": True,
        },
    )
    assert q_res.status_code == 200
    assert q_res.json()["used_llm"] is True

    hist = client.get("/api/v1/assistant/history", params={"claim_number_or_id": claim_number})
    assert hist.status_code == 200
    assert [m["role"] for m in hist.json()] == ["user", "assistant"]
    assert hist.json()[0]["is_voice"] is True

    assert client.delete("/api/v1/assistant/history", params={"claim_number_or_id": claim_number}).status_code == 200
    assert client.get("/api/v1/assistant/history", params={"claim_number_or_id": claim_number}).json() == []


def test_precedents_fraud_doc_validation_consolidated_desc_and_tts(auth_clients, monkeypatch):
    client: TestClient = auth_clients["admin"]
    hospitals = client.get("/api/v1/reference/hospitals").json()
    policies = client.get("/api/v1/reference/policies").json()
    assert hospitals and policies

    # Create and adjudicate a precedent claim
    c1 = client.post(
        "/api/v1/claims",
        json={
            "claim_type": "DISCHARGE",
            "priority": "NORMAL",
            "patient_name": "Precedent Patient A",
            "patient_phone": "9876543211",
            "policy_number": policies[0]["policy_number"],
            "hospital_name": hospitals[0]["hospital_name"],
            "hospital_id": hospitals[0]["hospital_id"],
            "admission_date": "2026-10-01",
            "discharge_date": "2026-10-04",
            "primary_diagnosis": "Acute Appendicitis",
            "icd_code": "K35.8",
            "procedures": ["Laparoscopic Appendectomy"],
            "claimed_amount": 55000,
        },
    )
    assert c1.status_code == 201
    c1_num = c1.json()["claim_number"]
    auth_clients["created_claims"].append(c1_num)

    # Batch upload 2 documents -> check consolidated_summary and claim_validation
    batch = client.post(
        "/api/v1/ingestion/upload",
        data={"claim_id_or_number": c1_num, "doc_type": "AUTO", "use_llm": "false", "auto_evaluate": "false"},
        files=[
            (
                "files",
                (
                    "discharge_summary.txt",
                    (
                        f"Patient Name: Precedent Patient A\nPolicy Number: {policies[0]['policy_number']}\n"
                        "Diagnosis: Acute Appendicitis\nProcedure: Laparoscopic Appendectomy\n"
                    ).encode("utf-8"),
                    "text/plain",
                ),
            ),
            (
                "files",
                (
                    "final_bill.txt",
                    (
                        "Patient Name: Wrong Person Name\n"
                        "Laparoscopic Appendectomy = 35000\n"
                        "Room Rent = 20000\n"
                        "Total Bill Amount: 55000\n"
                    ).encode("utf-8"),
                    "text/plain",
                ),
            ),
        ],
    )
    assert batch.status_code == 201
    batch_body = batch.json()
    assert batch_body["consolidated_summary"]["documents_count"] == 2
    assert batch_body["consolidated_summary"]["total_billed_amount"] == 55000.0
    assert any(m["field"] == "patient_name" for m in batch_body["consolidated_summary"]["validation_mismatches"])

    assert client.post(
        f"/api/v1/reviewer/claims/{c1_num}/decide",
        json={
            "decision": "APPROVE",
            "reviewer_name": "Dr. Meera Nair",
            "notes": "Approved standard appendectomy claim.",
            "approved_amount": 55000,
        },
    ).status_code == 200

    # Verify status & history order is DESC (newest first)
    status_res = client.get(f"/api/v1/claims/{c1_num}/status")
    assert status_res.status_code == 200
    timeline = status_res.json()["timeline"]
    assert len(timeline) >= 3
    assert timeline[0]["action"] == "REVIEWER_APPROVE"
    assert timeline[0]["created_at"] >= timeline[-1]["created_at"]

    # Create a second overlapping/duplicate claim -> check fraud detection + precedent finder
    c2 = client.post(
        "/api/v1/claims",
        json={
            "claim_type": "DISCHARGE",
            "priority": "NORMAL",
            "patient_name": "Precedent Patient A",
            "patient_phone": "9876543211",
            "policy_number": policies[0]["policy_number"],
            "hospital_name": hospitals[0]["hospital_name"],
            "hospital_id": hospitals[0]["hospital_id"],
            "admission_date": "2026-10-02",
            "discharge_date": "2026-10-04",
            "primary_diagnosis": "Acute Appendicitis",
            "icd_code": "K35.8",
            "procedures": ["Laparoscopic Appendectomy"],
            "claimed_amount": 55000,
        },
    )
    assert c2.status_code == 201
    c2_num = c2.json()["claim_number"]
    auth_clients["created_claims"].append(c2_num)

    ev2 = client.post(f"/api/v1/claims/{c2_num}/evaluate", json={"use_llm": False})
    assert ev2.status_code == 200
    audit2 = ev2.json()["billing_audit"]
    assert audit2["fraud_risk_score"] >= 35
    assert audit2["fraud_risk_level"] in ("HIGH", "CRITICAL")
    assert any(s["type"] == "OVERLAPPING_CLAIM_DATES" for s in audit2["fraud_signals"])

    prec = client.get(f"/api/v1/reviewer/claims/{c2_num}/precedents")
    assert prec.status_code == 200
    assert any(p["claim_number"] == c1_num for p in prec.json()["precedents"])

    # Verify TTS /speak endpoint for Tamil & Telugu
    import app.api.routes.assistant as assistant_route

    async def fake_tts(text: str, language: str = "en"):
        return b"ID3-fake-mp3-audio", f"mock:{language}"

    monkeypatch.setattr(assistant_route, "synthesize_speech_mp3", fake_tts)
    for lang_code, sample in [("ta", "வணக்கம்"), ("te", "నమస్కారం"), ("hi", "नमस्ते")]:
        tts_res = client.post("/api/v1/assistant/speak", json={"text": sample, "language": lang_code})
        assert tts_res.status_code == 200
        assert tts_res.headers["content-type"].startswith("audio/mpeg")
        assert tts_res.content == b"ID3-fake-mp3-audio"
