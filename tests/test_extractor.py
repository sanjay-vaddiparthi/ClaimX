from app.services.extractor import extract_document_fields


def test_model_confidence_does_not_override_field_coverage(monkeypatch):
    import app.services.extractor as extractor

    class MockLLMClient:
        is_configured = True

        @staticmethod
        def invoke_json(**_kwargs):
            return ({"extraction_confidence": 0.95}, True, None)

    monkeypatch.setattr(extractor, "llm_client", MockLLMClient())

    result = extract_document_fields(
        "Unreadable bill content",
        doc_type="BILL",
        use_llm=True,
    )

    assert result["extraction_confidence"] == 0.0
    assert result["extraction_fields_detected"] == 0


def test_bill_extraction_coverage_varies_with_detected_fields():
    complete_bill = extract_document_fields(
        "1. Single Private Room Rent (2 days x 3000) = 6000\n"
        "Total Bill Amount: INR 6000",
        doc_type="BILL",
        use_llm=False,
    )
    sparse_bill = extract_document_fields(
        "Final bill with unclear line items and no readable total.",
        doc_type="BILL",
        use_llm=False,
    )

    assert complete_bill["extraction_fields_detected"] == 2
    assert complete_bill["extraction_fields_expected"] == 2
    assert complete_bill["extraction_confidence"] == 1.0
    assert sparse_bill["extraction_fields_detected"] == 0
    assert sparse_bill["extraction_confidence"] == 0.0


def test_lab_report_coverage_counts_extracted_test_findings():
    report = extract_document_fields(
        "Patient Name: K Santhosh | Age/Sex: 25Y/M\n"
        "Hospital: Example Hospital\n"
        "Diagnosis: Acute Appendicitis\n"
        "CBC Report: WBC 14,000/mm3",
        doc_type="LAB_REPORT",
        use_llm=False,
    )

    assert report["lab_findings"] == ["CBC Report: WBC 14,000/mm3"]
    assert report["extraction_fields_detected"] == 4
    assert report["extraction_fields_expected"] == 4
    assert report["extraction_confidence"] == 1.0
