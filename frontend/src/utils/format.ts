export function formatINR(amount: number | null | undefined): string {
  const val = Number(amount || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(val);
}

export function formatPercent(score: number | null | undefined): string {
  const val = Number(score || 0);
  return `${Math.round(val * 100)}%`;
}

const EXPECTED_DOCUMENT_FIELDS: Record<string, string[]> = {
  BILL: ['line_items', 'total_amount'],
  DISCHARGE_SUMMARY: ['patient_name', 'hospital_name', 'admission_date', 'discharge_date', 'diagnosis', 'procedures'],
  POLICY: ['policy_number', 'insurer_name', 'sum_insured', 'policy_start_date', 'policy_end_date'],
  PRESCRIPTION: ['patient_name', 'diagnosis', 'medications'],
  LAB_REPORT: ['patient_name', 'hospital_name', 'diagnosis', 'lab_findings'],
  PRE_AUTH_FORM: ['patient_name', 'policy_number', 'hospital_name', 'diagnosis'],
  ID_PROOF: ['patient_name', 'patient_age', 'patient_gender'],
};

export function getDocumentExtractionCoverage(
  docType: string,
  extractedData: Record<string, unknown>,
  rawText = '',
): { detected: number; expected: number; score: number } {
  const expectedFields = EXPECTED_DOCUMENT_FIELDS[docType.toUpperCase()] || [
    'patient_name',
    'policy_number',
    'hospital_name',
    'diagnosis',
    'admission_date',
    'total_amount',
    'line_items',
  ];
  const storedDetected = extractedData.extraction_fields_detected;
  const storedExpected = extractedData.extraction_fields_expected;

  if (typeof storedDetected === 'number' && typeof storedExpected === 'number' && storedExpected > 0) {
    return {
      detected: storedDetected,
      expected: storedExpected,
      score: storedDetected / storedExpected,
    };
  }

  const detected = expectedFields.filter((field) => {
    const value = extractedData[field];
    if (field === 'lab_findings' && !Array.isArray(value)) {
      return /\b(?:USG|CBC|CT|MRI|ECG|Troponin|LFT|RFT|platelet|CRP|X-Ray)\b/i.test(rawText);
    }
    if (typeof value === 'string') return Boolean(value.trim());
    if (Array.isArray(value)) return value.length > 0;
    if (value && typeof value === 'object') return Object.keys(value).length > 0;
    return value !== undefined && value !== null;
  }).length;

  return {
    detected,
    expected: expectedFields.length,
    score: detected / expectedFields.length,
  };
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatLabel(raw: string | null | undefined): string {
  if (!raw) return '—';
  const normalized = raw.trim().toUpperCase();
  const friendlyLabels: Record<string, string> = {
    PRE_AUTH: 'Pre-approval',
    DISCHARGE: 'Discharge',
    SETTLEMENT: 'Payment',
    PRE_AUTH_SUBMITTED: 'Pre-approval submitted',
    DISCHARGE_SUBMITTED: 'Discharge details submitted',
    AI_TRIAGE: 'Claim checks',
    QUERY_RAISED: 'More information needed',
    HUMAN_REVIEW: 'Under review',
    PRE_AUTH_APPROVED: 'Pre-approval granted',
    DISCHARGE_APPROVED: 'Claim approved',
    SETTLED: 'Payment complete',
    REJECTED: 'Not approved',
    INSURER_AI_COPILOT: 'Claim support',
    CLAIMS_REVIEWER: 'Insurance reviewer',
    HOSPITAL_DESK: 'Hospital team',
    TPA_SETTLEMENT: 'Payment team',
    COMPLETED: 'Complete',
    PARTIAL_APPROVE: 'Partly approved',
    QUERY: 'Request more information',
    PARTIALLY_COVERED: 'Partly covered',
    NOT_COVERED: 'Not covered',
    APPROPRIATE: 'Within expected range',
    EXCESSIVE: 'Above expected range',
    HIGH_RISK: 'Needs attention',
    DUPLICATE_LINE_ITEM: 'Possible duplicate charge',
    INFLATED_CHARGE: 'Charge above usual rate',
    BILL: 'Hospital bill',
    DISCHARGE_SUMMARY: 'Discharge summary',
    LAB_REPORT: 'Test results',
    POLICY: 'Insurance policy',
    PRESCRIPTION: 'Prescription',
    PRE_AUTH_FORM: 'Pre-approval form',
    ID_PROOF: 'Identity document',
    OTHER: 'Other document',
  };
  if (friendlyLabels[normalized]) return friendlyLabels[normalized];
  return normalized
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English (EN)' },
  { code: 'hi', label: 'Hindi — हिन्दी (HI)' },
  { code: 'ta', label: 'Tamil — தமிழ் (TA)' },
  { code: 'te', label: 'Telugu — తెలుగు (TE)' },
  { code: 'kn', label: 'Kannada — ಕನ್ನಡ (KN)' },
  { code: 'mr', label: 'Marathi — मराठी (MR)' },
  { code: 'bn', label: 'Bengali — বাংলা (BN)' },
];

export const CLAIM_STAGES = [
  'PRE_AUTH_SUBMITTED',
  'DISCHARGE_SUBMITTED',
  'AI_TRIAGE',
  'QUERY_RAISED',
  'HUMAN_REVIEW',
  'PRE_AUTH_APPROVED',
  'DISCHARGE_APPROVED',
  'SETTLED',
  'REJECTED',
];

export const CLAIM_OWNERS = [
  'INSURER_AI_COPILOT',
  'CLAIMS_REVIEWER',
  'HOSPITAL_DESK',
  'PATIENT',
  'TPA_SETTLEMENT',
  'COMPLETED',
];

export const DOC_TYPES = [
  'AUTO',
  'DISCHARGE_SUMMARY',
  'BILL',
  'POLICY',
  'PRESCRIPTION',
  'LAB_REPORT',
  'PRE_AUTH_FORM',
  'ID_PROOF',
  'OTHER',
];
