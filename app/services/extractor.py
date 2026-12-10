"""Multi-format document ingestion & structured field extraction service.

Supports:
- Plain text / Markdown / structured JSON documents
- PDF files via pypdf
- Scanned bills / handwritten prescription images via Gemini Vision with graceful fallback
- Hybrid deterministic regex + LLM structured extraction with confidence scores
"""

import io
import json
import re
from typing import Any

import pymupdf as fitz
from pypdf import PdfReader

from app.core.config import get_settings
from app.core.llm import llm_client
from app.providers.ocr import OCRResult, extract_image_with_evidence


EXTRACTION_SYSTEM_PROMPT = """You are a medical insurance claims document extraction specialist.
Extract structured fields from the provided healthcare document (bill, discharge summary, policy, prescription, or lab report).
Return ONLY valid JSON matching this schema:
{
  "doc_type_detected": "BILL | DISCHARGE_SUMMARY | POLICY | PRESCRIPTION | LAB_REPORT | PRE_AUTH_FORM | OTHER",
  "patient_name": string or null,
  "patient_age": integer or null,
  "patient_gender": string or null,
  "policy_number": string or null,
  "hospital_name": string or null,
  "admission_date": "YYYY-MM-DD" or null,
  "discharge_date": "YYYY-MM-DD" or null,
  "icu_days": integer or 0,
  "diagnosis": string or null,
  "icd_code": string or null,
  "procedures": [string],
  "medications": [string],
  "lab_findings": [string],
  "total_amount": number or null,
  "line_items": [
    {
      "description": string,
      "category": "room_rent | icu | surgery | diagnostics | pharmacy | consultation | consumables | other",
      "quantity": number,
      "unit_price": number,
      "amount": number
    }
  ],
  "warnings": [string]
}"""

EXPECTED_EXTRACTION_FIELDS = {
    "BILL": ("line_items", "total_amount"),
    "DISCHARGE_SUMMARY": (
        "patient_name",
        "hospital_name",
        "admission_date",
        "discharge_date",
        "diagnosis",
        "procedures",
    ),
    "POLICY": ("policy_number", "insurer_name", "sum_insured", "policy_start_date", "policy_end_date"),
    "PRESCRIPTION": ("patient_name", "diagnosis", "medications"),
    "LAB_REPORT": ("patient_name", "hospital_name", "diagnosis", "lab_findings"),
    "PRE_AUTH_FORM": ("patient_name", "policy_number", "hospital_name", "diagnosis"),
    "ID_PROOF": ("patient_name", "patient_age", "patient_gender"),
}
GENERIC_EXTRACTION_FIELDS = (
    "patient_name",
    "policy_number",
    "hospital_name",
    "diagnosis",
    "admission_date",
    "total_amount",
    "line_items",
)


def apply_extraction_coverage(
    extracted: dict[str, Any],
    doc_type: str,
) -> dict[str, Any]:
    """Set a document-type-specific field coverage score, not a probability of correctness."""
    expected_fields = EXPECTED_EXTRACTION_FIELDS.get(doc_type.upper(), GENERIC_EXTRACTION_FIELDS)

    def has_value(value: Any) -> bool:
        if isinstance(value, str):
            return bool(value.strip())
        if isinstance(value, (list, dict, tuple, set)):
            return bool(value)
        return value is not None

    detected = sum(1 for field in expected_fields if has_value(extracted.get(field)))
    extracted["extraction_fields_detected"] = detected
    extracted["extraction_fields_expected"] = len(expected_fields)
    extracted["extraction_confidence"] = round(detected / len(expected_fields), 2)
    return extracted


def extract_text_from_pdf_bytes(file_bytes: bytes) -> tuple[str, list[str]]:
    """Extract text from PDF bytes using pypdf."""
    warnings: list[str] = []
    try:
        reader = PdfReader(io.BytesIO(file_bytes))
        pages_text = []
        for idx, page in enumerate(reader.pages):
            txt = page.extract_text() or ""
            if txt.strip():
                pages_text.append(txt)
            else:
                warnings.append(f"PDF page {idx + 1} yielded no embedded text (may be scanned).")
        combined = "\n\n".join(pages_text).strip()
        if not combined:
            warnings.append("PDF appears to be image-only or empty; use page-aware OCR for scanned pages.")
        return combined, warnings
    except Exception as exc:
        return "", [f"PDF parsing error: {exc}"]


def extract_text_from_image_bytes(
    image_bytes: bytes,
    mime_type: str = "image/png",
    use_llm: bool = True,
) -> OCRResult:
    """Extract image text with the configured OCR provider and page layout evidence."""
    return extract_image_with_evidence(image_bytes, mime_type=mime_type, use_llm=use_llm)


def extract_pdf_pages_with_evidence(
    file_bytes: bytes,
    use_llm: bool = True,
) -> tuple[str, list[str], list[dict[str, Any]]]:
    """Extract embedded PDF text and locally OCR scanned pages with per-page evidence."""
    warnings: list[str] = []
    pages: list[dict[str, Any]] = []
    pdf_document = None
    try:
        reader = PdfReader(io.BytesIO(file_bytes))
        pdf_document = fitz.open(stream=file_bytes, filetype="pdf")
        for index, pdf_page in enumerate(reader.pages):
            page_number = index + 1
            embedded_text = (pdf_page.extract_text() or "").strip()
            if len(embedded_text) >= 30:
                pages.append({
                    "page_number": page_number,
                    "text": embedded_text,
                    "ocr_method": "PDF_TEXT",
                    "ocr_confidence": None,
                    "bounding_boxes": [],
                    "layout_metadata": {
                        "ocr_method": "PDF_TEXT",
                        "ocr_confidence": None,
                        "bounding_boxes": [],
                    },
                })
                continue

            if index >= len(pdf_document):
                warnings.append(f"PDF page {page_number} could not be rendered for OCR.")
                page_text = embedded_text
                ocr_result = OCRResult("", 0.0, method="RAPIDOCR")
            else:
                try:
                    pixmap = pdf_document[index].get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
                    image_bytes = pixmap.tobytes("png")
                    ocr_result = extract_text_from_image_bytes(
                        image_bytes,
                        mime_type="image/png",
                        use_llm=use_llm,
                    )
                    page_text = ocr_result.text.strip() or embedded_text
                    if ocr_result.warning:
                        warnings.append(f"PDF page {page_number}: {ocr_result.warning}")
                except Exception as exc:
                    warnings.append(f"PDF page {page_number} OCR failed: {exc}")
                    page_text = embedded_text
                    ocr_result = OCRResult("", 0.0, method="RAPIDOCR")

            if not page_text:
                warnings.append(f"PDF page {page_number} yielded no readable text.")
            layout_metadata = {
                "ocr_method": ocr_result.method,
                "ocr_confidence": ocr_result.avg_confidence,
                "bounding_boxes": ocr_result.bounding_boxes,
            }
            pages.append({
                "page_number": page_number,
                "text": page_text,
                "ocr_method": ocr_result.method,
                "ocr_confidence": ocr_result.avg_confidence,
                "bounding_boxes": ocr_result.bounding_boxes,
                "layout_metadata": layout_metadata,
            })

        combined = "\n\n".join(page["text"] for page in pages if page["text"]).strip()
        if not combined:
            warnings.append("PDF appears to be image-only or empty; no readable text was extracted.")
        return combined, warnings, pages
    except Exception as exc:
        return "", [f"PDF page extraction error: {exc}"], []
    finally:
        if pdf_document is not None:
            pdf_document.close()


def _deterministic_parse(raw_text: str, doc_type: str) -> dict[str, Any]:
    """Regex/heuristic parser for messy bills, discharge summaries, and reports."""
    data: dict[str, Any] = {
        "doc_type_detected": doc_type,
        "patient_name": None,
        "patient_age": None,
        "patient_gender": None,
        "policy_number": None,
        "hospital_name": None,
        "admission_date": None,
        "discharge_date": None,
        "icu_days": 0,
        "diagnosis": None,
        "icd_code": None,
        "procedures": [],
        "medications": [],
        "lab_findings": [],
        "total_amount": None,
        "line_items": [],
        "warnings": [],
    }

    # Try direct JSON document first
    stripped = raw_text.strip()
    if stripped.startswith("{") and stripped.endswith("}"):
        try:
            parsed = json.loads(stripped)
            if isinstance(parsed, dict):
                data.update({k: v for k, v in parsed.items() if v is not None})
                data["extraction_confidence"] = float(parsed.get("extraction_confidence", 0.95))
                return data
        except json.JSONDecodeError:
            pass

    # Extract key patterns
    patterns = {
        "patient_name": r"(?:Patient(?:\s*Name)?|Name)\s*[:\-]\s*([A-Za-z][A-Za-z\s\.]{2,40}?)(?:\||,|\n|$)",
        "policy_number": r"(?:Policy(?:\s*No\.?|\s*Number)?)\s*[:\-]\s*([A-Z0-9\-]{5,32})",
        "hospital_name": r"(?:Hospital(?:\s*Name)?)\s*[:\-]\s*([^\n\|]{3,80})",
        "admission_date": r"(?:DOA|Admission(?:\s*Date)?|Admitted\s*on)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})",
        "discharge_date": r"(?:DOD|Discharge(?:\s*Date)?|Discharged\s*on)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})",
        "diagnosis": r"(?:Diagnosis|Primary\s*Diagnosis|Provisional\s*Diagnosis)\s*[:\-]\s*([^\n]{3,120})",
        "icd_code": r"(?:ICD(?:-10)?(?:\s*Code)?)\s*[:\-]?\s*([A-TV-Z]\d{2}(?:\.\d{1,2})?)",
    }

    for field, pat in patterns.items():
        match = re.search(pat, raw_text, flags=re.IGNORECASE)
        if match:
            val = match.group(1).strip()
            if field in ("admission_date", "discharge_date"):
                val = _normalize_date_str(val)
            data[field] = val

    # Fallback hospital name extraction from header lines like "DISCHARGE SUMMARY - Apollo Specialty Hospital, Bengaluru"
    if not data.get("hospital_name"):
        hosp_fallback = re.search(
            r"(?:-\s*|\n|^)([A-Z][A-Za-z\s&\.]{1,45}Hospital(?:,\s*[A-Za-z\s]{2,30})?)",
            raw_text,
        )
        if hosp_fallback:
            data["hospital_name"] = hosp_fallback.group(1).strip()

    # Age & gender
    age_match = re.search(r"(\d{1,3})\s*(?:Y|Yrs|Years)\s*(?:/|,)?\s*(M|F|Male|Female)?", raw_text, flags=re.IGNORECASE)
    if age_match:
        age_val = int(age_match.group(1))
        if 0 < age_val < 120:
            data["patient_age"] = age_val
        if age_match.group(2):
            g = age_match.group(2).upper()
            data["patient_gender"] = "Male" if g.startswith("M") else "Female"

    # ICU days
    icu_match = re.search(r"(\d+)\s*days?\s*(?:in\s*)?ICU|ICU\s*\(?(\d+)\s*days?", raw_text, flags=re.IGNORECASE)
    if icu_match:
        data["icu_days"] = int(icu_match.group(1) or icu_match.group(2) or 0)

    # Procedures
    proc_match = re.search(r"(?:Procedure|Surgery|Operation)\s*[:\-]\s*([^\n]{3,120})", raw_text, flags=re.IGNORECASE)
    if proc_match:
        data["procedures"] = [p.strip() for p in re.split(r",|;", proc_match.group(1)) if p.strip()]

    # Medications
    med_match = re.search(r"(?:Medications|Discharge\s*Medications|Rx)\s*[:\-]\s*([^\n]{3,200})", raw_text, flags=re.IGNORECASE)
    if med_match:
        data["medications"] = [m.strip() for m in re.split(r",|;", med_match.group(1)) if m.strip()]

    if doc_type.upper() == "LAB_REPORT":
        data["lab_findings"] = [
            line.strip()
            for line in raw_text.splitlines()
            if re.search(r"\b(?:USG|CBC|CT|MRI|ECG|Troponin|LFT|RFT|platelet|CRP|X-Ray)\b", line, flags=re.IGNORECASE)
        ]

    # Bill line items: e.g. "1. Single Private Room Rent (3 days x 4500) = 13500" or "Room Rent - INR 13,500"
    line_items = []
    for line in raw_text.splitlines():
        line_clean = line.strip()
        if not line_clean or re.search(r"total\s*(?:bill|amount|charges)?\s*[:\-=]", line_clean, flags=re.IGNORECASE):
            continue
        m = re.match(
            r"^(?:\d+[\.\)]\s*)?([A-Za-z][A-Za-z0-9\s,&/\(\)\-\+]{2,70}?)\s*(?:=|:|-|INR|Rs\.?)\s*(?:INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)\s*$",
            line_clean,
            flags=re.IGNORECASE,
        )
        if m:
            desc = m.group(1).strip()
            amount = float(m.group(2).replace(",", ""))
            qty = 1.0
            qty_match = re.search(r"(\d+)\s*(?:days?|visits?|units?)\s*[x\*]\s*([\d,]+)", desc, flags=re.IGNORECASE)
            if qty_match:
                qty = float(qty_match.group(1))
                unit_price = float(qty_match.group(2).replace(",", ""))
            else:
                unit_price = amount / qty if qty else amount
            line_items.append({
                "description": desc,
                "category": _categorize_line_item(desc),
                "quantity": qty,
                "unit_price": round(unit_price, 2),
                "amount": round(amount, 2),
            })

    if line_items:
        data["line_items"] = line_items

    total_match = re.search(
        r"(?:Total(?:\s*Bill)?(?:\s*Amount)?|Grand\s*Total)\s*[:\-=]\s*(?:INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)",
        raw_text,
        flags=re.IGNORECASE,
    )
    if total_match:
        data["total_amount"] = float(total_match.group(1).replace(",", ""))
    elif line_items:
        data["total_amount"] = round(sum(i["amount"] for i in line_items), 2)

    # Extract policy-specific fields when doc_type == POLICY or text looks like a policy schedule
    if doc_type.upper() == "POLICY" or "sum insured" in raw_text.lower() or "room rent" in raw_text.lower():
        si_m = re.search(r"Sum\s*Insured\s*[:\-]\s*(?:INR|Rs\.?)?\s*([\d,]+)", raw_text, flags=re.IGNORECASE)
        if si_m:
            data["sum_insured"] = float(si_m.group(1).replace(",", ""))
        rr_m = re.search(r"Room\s*Rent(?:\s*Cap|\s*Limit)?\s*[:\-]\s*(?:INR|Rs\.?)?\s*([\d,]+)", raw_text, flags=re.IGNORECASE)
        if rr_m:
            data["room_rent_daily_cap"] = float(rr_m.group(1).replace(",", ""))
        cp_m = re.search(r"Co-?pay\s*[:\-]\s*(\d+(?:\.\d+)?)\s*%", raw_text, flags=re.IGNORECASE)
        if cp_m:
            data["copay_pct"] = float(cp_m.group(1))
        ins_m = re.search(r"(?:Insurer|Insurance\s*Company)\s*[:\-]\s*([^\n\|]{3,80})", raw_text, flags=re.IGNORECASE)
        if ins_m:
            data["insurer_name"] = ins_m.group(1).strip()
        ps_m = re.search(r"Policy\s*Start(?:\s*Date)?\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})", raw_text, flags=re.IGNORECASE)
        if ps_m:
            data["policy_start_date"] = _normalize_date_str(ps_m.group(1))
        pe_m = re.search(r"Policy\s*End(?:\s*Date)?\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})", raw_text, flags=re.IGNORECASE)
        if pe_m:
            data["policy_end_date"] = _normalize_date_str(pe_m.group(1))

    return data


def _normalize_date_str(val: str) -> str:
    if re.match(r"^\d{4}-\d{2}-\d{2}$", val):
        return val
    m = re.match(r"^(\d{2})[/-](\d{2})[/-](\d{4})$", val)
    if m:
        return f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
    return val


def _categorize_line_item(desc: str) -> str:
    d = desc.lower()
    if any(k in d for k in ("icu", "ccu", "intensive")):
        return "icu"
    if any(k in d for k in ("room", "ward", "bed", "suite")):
        return "room_rent"
    if any(k in d for k in ("surgery", "surgeon", "operation", "ot ", "anesthesia", "anaesthesia", "appendectomy", "cholecystectomy")):
        return "surgery"
    if any(k in d for k in ("lab", "usg", "x-ray", "ct", "mri", "cbc", "pathology", "diagnostic", "blood")):
        return "diagnostics"
    if any(k in d for k in ("pharmacy", "medicine", "drug", "iv ", "tablet", "injection")):
        return "pharmacy"
    if any(k in d for k in ("consult", "visit", "doctor", "physician")):
        return "consultation"
    if any(k in d for k in ("kit", "glove", "toiletries", "non-medical", "registration", "file", "consumable")):
        return "consumables"
    return "other"


def extract_document_fields(
    raw_text: str,
    doc_type: str = "OTHER",
    use_llm: bool = True,
    image_bytes: bytes | None = None,
    mime_type: str = "image/jpeg",
) -> dict[str, Any]:
    """Extract structured claim data from text, PDF text, or image bytes."""
    warnings: list[str] = []
    ocr_result: OCRResult | None = None

    # 1. OCR images locally first, escalating through the configured provider if needed.
    if image_bytes:
        try:
            ocr_provider_name = get_settings().OCR_PROVIDER.strip().lower()
            local_only = ocr_provider_name == "rapidocr"
            ocr_result = extract_text_from_image_bytes(
                image_bytes,
                mime_type=mime_type,
                use_llm=use_llm and not local_only,
            )
            raw_text = ocr_result.text or raw_text
            if ocr_result.warning:
                warnings.append(f"OCR note: {ocr_result.warning}")
        except (RuntimeError, ValueError) as exc:
            warnings.append(f"OCR failed ({exc}); falling back to supplied text.")

    # 2. Deterministic baseline extraction
    det_data = _deterministic_parse(raw_text, doc_type)
    det_data["warnings"] = list(det_data.get("warnings", [])) + warnings
    if ocr_result:
        det_data["raw_transcription"] = raw_text
        det_data["ocr_method"] = ocr_result.method
        det_data["ocr_confidence"] = ocr_result.avg_confidence
        det_data["layout_metadata"] = {
            "ocr_method": ocr_result.method,
            "ocr_confidence": ocr_result.avg_confidence,
            "bounding_boxes": ocr_result.bounding_boxes,
        }
        det_data["used_vision_llm"] = ocr_result.method == "VISION_LLM"

    if not raw_text.strip():
        det_data["warnings"].append("No readable text extracted; manual review required.")
        det_data["used_llm"] = False
        return apply_extraction_coverage(det_data, doc_type)

    # 3. Enhance extracted fields with Gemini if enabled
    allow_llm_for_fields = use_llm and not (
        image_bytes and get_settings().OCR_PROVIDER.strip().lower() == "rapidocr"
    )
    if allow_llm_for_fields and llm_client.is_configured:
        llm_res, used_llm, err = llm_client.invoke_json(
            system_prompt=EXTRACTION_SYSTEM_PROMPT,
            user_prompt=f"Document type hint: {doc_type}\n\nDocument text:\n{raw_text[:6000]}",
            fallback={},
        )
        if used_llm and llm_res:
            merged = dict(det_data)
            for k, v in llm_res.items():
                if v is not None and v != [] and v != "":
                    merged[k] = v
            merged["warnings"] = list(set(det_data.get("warnings", []) + llm_res.get("warnings", [])))
            merged["used_llm"] = True
            return apply_extraction_coverage(merged, doc_type)
        if err:
            det_data["warnings"].append(f"LLM extraction skipped ({err}); deterministic parser used.")

    det_data["used_llm"] = False
    return apply_extraction_coverage(det_data, doc_type)
