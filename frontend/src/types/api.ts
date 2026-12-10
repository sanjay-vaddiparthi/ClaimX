// Complete TypeScript interfaces matching all FastAPI backend schemas

export interface User {
  id: string;
  full_name: string;
  email: string;
  role: 'CLAIMS_REVIEWER' | 'HOSPITAL_DESK' | 'PATIENT' | 'ADMIN' | string;
  organization: string | null;
  mobile_number: string | null;
  alternate_mobile_number: string | null;
  is_active: boolean;
  created_at: string;
}

export interface UserProfileUpdatePayload {
  full_name?: string;
  organization?: string | null;
  mobile_number?: string | null;
  alternate_mobile_number?: string | null;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  password: string;
  role?: 'PATIENT';
}

export interface EmailVerificationPayload {
  email: string;
  verification_code: string;
}

export interface EmailVerificationResponse {
  message: string;
  expires_in_seconds: number;
  resend_after_seconds: number;
}

export interface PasswordResetPayload {
  email: string;
  verification_code: string;
  new_password: string;
}

export interface UserProvisionPayload {
  full_name: string;
  email: string;
  role: 'CLAIMS_REVIEWER' | 'HOSPITAL_DESK' | 'ADMIN';
  organization?: string;
}

export interface UserProvisionResult {
  user: User;
  temporary_password: string;
  email_sent: boolean;
  email_error: string | null;
}

export interface RootResponse {
  service: string;
  version: string;
  docs: string;
  health: string;
}

export interface VectorStoreStats {
  connected: boolean;
  persist_dir: string;
  jina_configured: boolean;
  embedding_model: string;
  claim_documents_chunks: number;
  knowledge_base_chunks: number;
  error?: string | null;
}

export interface HealthResponse {
  status: string;
  app: string;
  version: string;
  database: {
    connected: boolean;
    mode: string;
    primary_error?: string | null;
    error?: string | null;
  };
  ai_service: {
    configured: boolean;
    provider: string;
    llm_model: string;
    ocr_model: string;
    ocr_configured: boolean;
  };
  vector_store: VectorStoreStats;
}

export interface ClaimDocument {
  id: string;
  claim_id: string;
  doc_type: string;
  filename: string;
  content_type: string;
  raw_text: string;
  extracted_data: Record<string, unknown>;
  extraction_confidence: number;
  extraction_warnings: string[];
  is_handwritten_or_scanned: boolean;
  uploaded_at: string;
}

export interface AuditLog {
  id: string;
  claim_id: string;
  actor_type: string;
  actor_name: string;
  action: string;
  previous_stage: string | null;
  new_stage: string | null;
  previous_owner: string | null;
  new_owner: string | null;
  rationale: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface CoverageCheck {
  check_name: string;
  clause_id: string;
  clause_title?: string;
  citation_text?: string;
  page_reference?: string | number | null;
  reasoning?: string;
  status: string;
  details: string;
  financial_deduction?: number;
}

export interface BillingAnomaly {
  type: string;
  severity?: string;
  item?: string;
  reason?: string;
  description?: string;
  details?: string;
  billed_amount?: number;
  benchmark_rate?: number;
  deduction?: number;
}

export interface CitationItem {
  clause_id?: string;
  source?: string;
  title?: string;
  text?: string;
  relevance?: string;
  page_reference?: string | number | null;
}

export interface DigitalTwinRequest {
  uploaded_document_types: Array<'BILL' | 'DISCHARGE_SUMMARY' | 'PRESCRIPTION' | 'LAB_REPORT' | 'POLICY'>;
  corrected_room_category?: 'GENERAL' | 'SHARED' | 'PRIVATE' | 'DELUXE' | 'ICU' | null;
  reconciled_anomaly_indices: number[];
}

export interface DigitalTwinResponse {
  claim_number: string;
  disclaimer: string;
  original_readiness_score: number;
  simulated_readiness_score: number;
  original_eligible_amount: number;
  simulated_eligible_amount: number;
  original_patient_payable_amount: number;
  simulated_patient_payable_amount: number;
  original_missing_documents: string[];
  simulated_missing_documents: string[];
  original_coverage_checks: CoverageCheck[];
  simulated_coverage_checks: CoverageCheck[];
  original_billing_anomalies: BillingAnomaly[];
  simulated_billing_anomalies: BillingAnomaly[];
  original_issues: string[];
  simulated_issues: string[];
  applied_changes: string[];
}

export interface ClaimSummary {
  id: string;
  claim_number: string;
  claim_type: string;
  stage: string;
  current_owner: string;
  pending_action: string;
  delay_reason: string | null;
  priority: string;
  patient_name: string;
  policy_number: string | null;
  hospital_name: string | null;
  primary_diagnosis: string | null;
  claimed_amount: number;
  eligible_amount: number;
  approved_amount: number;
  patient_payable_amount: number;
  overall_decision: string;
  confidence_score: number;
  completeness_score: number;
  created_at: string;
  updated_at: string;
  sla_deadline: string | null;
}

export interface ClaimDetail extends ClaimSummary {
  patient_age: number | null;
  patient_gender: string | null;
  patient_phone: string | null;
  preferred_language: string;
  hospital_id: string | null;
  admission_date: string | null;
  discharge_date: string | null;
  length_of_stay_days: number | null;
  icu_days: number;
  icd_code: string | null;
  procedures: string[];
  deducted_amount: number;
  missing_documents: string[];
  extracted_summary: Record<string, unknown>;
  coverage_checks: CoverageCheck[];
  clinical_validation: {
    matched_guideline?: string;
    condition_code?: string;
    guideline_clause?: string;
    los_status?: string;
    actual_los_days?: number;
    expected_los_range?: string;
    icu_status?: string;
    inpatient_necessary?: boolean;
    missing_clinical_evidence?: string[];
    clinical_notes?: string;
    [key: string]: unknown;
  };
  billing_audit: {
    status?: string;
    audit_status?: string;
    total_billed?: number;
    total_deductions?: number;
    billing_deductions?: number;
    anomalies?: BillingAnomaly[];
    cross_doc_mismatches?: string[];
    cross_document_mismatches?: Array<{ type?: string; severity?: string; reason?: string }>;
    fraud_risk_score?: number;
    fraud_risk_level?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
    fraud_signals?: Array<{
      type: string;
      severity: string;
      related_claim_number?: string;
      score_impact?: number;
      reason: string;
    }>;
    [key: string]: unknown;
  };
  citations: CitationItem[];
  ambiguity_reasons: string[];
  patient_plain_summary: string;
  patient_summary_localized: Record<string, string>;
  reviewer_decision: string | null;
  reviewer_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  sla_deadline: string | null;
  documents: ClaimDocument[];
  audit_logs: AuditLog[];
}

export interface ClaimCreatePayload {
  claim_type: string;
  patient_name?: string;
  patient_age?: number | null;
  patient_gender?: string;
  patient_phone?: string;
  patient_email?: string;
  preferred_language: string;
  policy_number?: string;
  hospital_name?: string;
  hospital_id?: string;
  admission_date?: string | null;
  discharge_date?: string | null;
  icu_days: number;
  primary_diagnosis?: string;
  icd_code?: string;
  procedures: string[];
  claimed_amount: number;
  priority: string;
}

export interface ClaimUpdatePayload {
  patient_name?: string;
  patient_age?: number | null;
  patient_gender?: string;
  patient_phone?: string;
  preferred_language?: string;
  policy_number?: string;
  hospital_name?: string;
  hospital_id?: string;
  admission_date?: string | null;
  discharge_date?: string | null;
  icu_days?: number;
  primary_diagnosis?: string;
  icd_code?: string;
  procedures?: string[];
  claimed_amount?: number;
  priority?: string;
}

export interface DashboardSummary {
  total_claims: number;
  by_stage: Record<string, number>;
  by_owner: Record<string, number>;
  by_priority: Record<string, number>;
  pending_human_review: number;
  queries_waiting_on_hospital_or_patient: number;
  sla_overdue_count: number;
  total_claimed_amount: number;
  total_eligible_amount: number;
  total_approved_amount: number;
  total_deducted_amount: number;
  average_confidence_score: number;
  average_completeness_score: number;
}

export interface ClaimStatusJourney {
  claim_id: string;
  claim_number: string;
  claim_type: string;
  stage: string;
  current_owner: string;
  pending_action: string;
  delay_reason: string | null;
  priority: string;
  sla_deadline: string | null;
  overall_decision: string;
  confidence_score: number;
  completeness_score: number;
  missing_documents: string[];
  timeline: AuditLog[];
}

export interface PatientUpdate {
  claim_id: string;
  claim_number: string;
  patient_name: string;
  stage: string;
  current_owner: string;
  pending_action: string;
  delay_reason: string | null;
  language: string;
  plain_language_update: string;
  missing_items: string[];
  claimed_amount: number;
  estimated_covered_amount: number;
  estimated_patient_owed: number;
  deduction_reasons: string[];
}

export interface ReviewerQueueItem {
  claim_id: string;
  claim_number: string;
  claim_type: string;
  stage: string;
  priority: string;
  patient_name: string;
  hospital_name: string | null;
  primary_diagnosis: string | null;
  claimed_amount: number;
  eligible_amount: number;
  overall_decision: string;
  confidence_score: number;
  completeness_score: number;
  ambiguity_reasons: string[];
  pending_action: string;
  sla_deadline: string | null;
  updated_at: string;
}

export interface ReviewerActionPayload {
  decision: 'APPROVE' | 'PARTIAL_APPROVE' | 'QUERY' | 'REJECT';
  reviewer_name: string;
  notes: string;
  approved_amount?: number | null;
  requested_items?: string[];
  query_target_owner?: 'HOSPITAL_DESK' | 'PATIENT';
  cited_clauses?: string[];
}

export interface ClaimValidationCheck {
  field: string;
  label: string;
  status: 'MATCH' | 'MISMATCH' | 'INFO';
  claim_value?: string | null;
  document_value: string;
  message: string;
}

export interface ConsolidatedDocumentsSummary {
  documents_count: number;
  doc_types: string[];
  patient_names: string[];
  hospital_names: string[];
  policy_numbers: string[];
  admission_dates: string[];
  discharge_dates: string[];
  diagnoses: string[];
  procedures: string[];
  medications: string[];
  lab_findings: string[];
  total_billed_amount: number;
  line_items_count: number;
  average_extraction_coverage: number;
  matched_fields_count: number;
  validation_mismatches: Array<ClaimValidationCheck & { filename?: string }>;
  warnings: string[];
  narrative_summary: string;
}

export interface IngestedDocumentResult {
  document_id: string;
  filename: string;
  doc_type: string;
  format_type: string;
  extraction_confidence: number;
  chunks_indexed: number;
  used_jina_embeddings: boolean;
  embedding_model: string;
  extracted_data: Record<string, unknown>;
  warnings: string[];
  claim_validation?: ClaimValidationCheck[];
}

export interface BatchIngestionResponse {
  claim_id: string;
  claim_number: string;
  created_new_claim: boolean;
  documents_ingested: number;
  total_chunks_indexed: number;
  embedding_model: string;
  results: IngestedDocumentResult[];
  consolidated_summary?: ConsolidatedDocumentsSummary | null;
  evaluated_stage: string | null;
  evaluated_owner: string | null;
  overall_decision: string | null;
}

export interface ClaimPrecedent {
  claim_id: string;
  claim_number: string;
  patient_name: string;
  hospital_name?: string | null;
  primary_diagnosis?: string | null;
  icd_code?: string | null;
  procedures: string[];
  claimed_amount: number;
  eligible_amount: number;
  approved_amount: number;
  stage: string;
  overall_decision: string;
  reviewer_decision?: string | null;
  reviewer_notes?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  similarity_score: number;
}

export interface ClaimPrecedentsResponse {
  claim_number: string;
  embedding_model: string;
  used_jina_embeddings: boolean;
  precedents: ClaimPrecedent[];
}

export interface StructuredIngestionPayload {
  claim_id_or_number?: string | null;
  claim_type: string;
  doc_type: string;
  source_name: string;
  payload: Record<string, unknown>;
  auto_evaluate: boolean;
  use_llm: boolean;
}

export interface KnowledgeBaseIngestResponse {
  collection: string;
  source_name: string;
  category: string;
  format_type: string;
  chunks_indexed: number;
  used_jina_embeddings: boolean;
  embedding_model: string;
}

export interface VectorSearchPayload {
  query: string;
  collection: 'all' | 'claims' | 'knowledge_base';
  claim_id_or_number?: string | null;
  doc_type?: string | null;
  top_k: number;
}

export interface VectorSearchHit {
  chunk_id: string;
  collection: string;
  similarity_score: number;
  text: string;
  metadata: Record<string, unknown>;
}

export interface VectorSearchResponse {
  query: string;
  embedding_model: string;
  used_jina_embeddings: boolean;
  total_hits: number;
  hits: VectorSearchHit[];
}

export interface PolicyTemplate {
  id: string;
  policy_number: string;
  insurer_name: string;
  plan_name: string;
  holder_name: string;
  policy_start_date: string;
  policy_end_date: string;
  sum_insured: number;
  available_balance: number;
  room_rent_daily_cap: number;
  icu_daily_cap: number;
  copay_pct: number;
  initial_waiting_days: number;
  ped_waiting_days: number;
  declared_peds: string[];
  specific_waiting_periods: Record<string, number>;
  sub_limits: Array<Record<string, unknown>>;
  exclusions: Array<Record<string, unknown>>;
  network_hospitals: Array<Record<string, unknown>>;
  clauses: Record<string, { title?: string; text?: string } | string>;
  is_active: boolean;
}

export interface HospitalOption {
  hospital_name: string;
  hospital_id: string | null;
  city: string | null;
  tier: string | null;
}

export interface PolicyTemplateCreatePayload {
  policy_number: string;
  insurer_name: string;
  plan_name: string;
  holder_name: string;
  policy_start_date: string;
  policy_end_date: string;
  sum_insured: number;
  available_balance?: number | null;
  room_rent_daily_cap: number;
  icu_daily_cap: number;
  copay_pct: number;
  initial_waiting_days: number;
  ped_waiting_days: number;
  declared_peds: string[];
  specific_waiting_periods: Record<string, number>;
  sub_limits: Array<Record<string, unknown>>;
  exclusions: Array<Record<string, unknown>>;
  network_hospitals: Array<Record<string, unknown>>;
  clauses: Record<string, unknown>;
}

export interface ClinicalGuideline {
  id: string;
  condition_code: string;
  condition_name: string;
  keywords: string[];
  expected_los_min_days: number;
  expected_los_typical_days: number;
  expected_los_max_days: number;
  max_icu_days: number;
  inpatient_necessity_criteria: string[];
  required_evidence: string[];
  guideline_source: string;
  guideline_clause: string;
  notes: string;
}

export interface ClinicalGuidelineCreatePayload {
  condition_code: string;
  condition_name: string;
  keywords: string[];
  expected_los_min_days: number;
  expected_los_typical_days: number;
  expected_los_max_days: number;
  max_icu_days: number;
  inpatient_necessity_criteria: string[];
  required_evidence: string[];
  guideline_source: string;
  guideline_clause: string;
  notes: string;
}

export interface TariffBenchmark {
  id: string;
  item_code: string;
  item_name: string;
  category: string;
  keywords: string[];
  standard_rate: number;
  max_allowed_rate: number;
  unit: string;
  city_tier: string;
}

export interface TariffBenchmarkCreatePayload {
  item_code: string;
  item_name: string;
  category: string;
  keywords: string[];
  standard_rate: number;
  max_allowed_rate: number;
  unit: string;
  city_tier: string;
}

export interface AssistantQueryPayload {
  claim_number_or_id: string;
  question: string;
  language: string;
  is_voice_transcript: boolean;
}

export interface AssistantQueryResponse {
  claim_id: string;
  claim_number: string;
  language: string;
  answer: string;
  structured_status: {
    claim_number: string;
    patient_name: string;
    stage: string;
    current_owner: string;
    pending_action: string;
    delay_reason: string | null;
    claimed_amount: number;
    eligible_amount: number;
    approved_amount: number;
    patient_payable_amount: number;
    missing_documents: string[];
    citations: CitationItem[];
    retrieved_rag_chunks?: Array<{
      collection: string;
      similarity_score: number;
      metadata: Record<string, unknown>;
    }>;
  };
  used_llm: boolean;
}

export interface TranslateTextPayload {
  text: string;
  language: string;
}

export interface TranslateTextResponse {
  translated_text: string;
  language: string;
}

export interface AssistantMessageRecord {
  id: string;
  claim_id: string;
  role: 'user' | 'assistant';
  content: string;
  language: string;
  is_voice: boolean;
  citations: CitationItem[];
  used_llm: boolean;
  created_at: string;
}

export interface AssistantTranscribeResponse {
  transcript: string;
  language: string;
  used_llm: boolean;
}

export interface CoverageEstimateRequest {
  policy_number: string;
  hospital_name?: string;
  hospital_id?: string;
  primary_diagnosis: string;
  icd_code?: string;
  procedures: string[];
  room_category: string;
  daily_room_rate?: number;
  estimated_los_days?: number;
  estimated_icu_days: number;
  estimated_total_amount?: number;
  estimated_consumables_amount: number;
  admission_date?: string;
}

export interface DeductionBreakdownItem {
  label: string;
  category: string;
  clause_id?: string | null;
  amount: number;
  explanation: string;
}

export interface CoverageEstimateResponse {
  disclaimer: string;
  policy_found: boolean;
  policy_number: string;
  insurer_name?: string | null;
  plan_name?: string | null;
  in_network_hospital: boolean;
  guideline_matched: boolean;
  guideline_condition?: string | null;
  expected_los_range?: string | null;
  estimated_los_days: number;
  estimated_icu_days: number;
  room_category: string;
  daily_room_rate: number;
  room_rent_daily_cap: number;
  proportionate_deduction_ratio: number;
  copay_pct: number;
  available_balance: number;
  estimated_total_cost: number;
  estimated_covered_amount: number;
  estimated_deductions_total: number;
  estimated_patient_payable: number;
  coverage_verdict: string;
  coverage_checks: CoverageCheck[];
  deduction_breakdown: DeductionBreakdownItem[];
  required_documents: string[];
  clinical_notes: string[];
  citations: CitationItem[];
}

export interface ShareLink {
  id: string;
  claim_id: string;
  token: string;
  expires_at: string;
  created_by: string;
  revoked: boolean;
  created_at: string;
}

export interface PublicTimelineEntry {
  id: string;
  action: string;
  actor_type: string;
  new_stage?: string | null;
  rationale: string;
  created_at: string;
}

export interface PublicClaimTimeline {
  claim_number: string;
  claim_type: string;
  patient_name: string;
  hospital_name?: string | null;
  stage: string;
  pending_action: string;
  delay_reason?: string | null;
  language: string;
  plain_language_update: string;
  claimed_amount: number;
  estimated_covered_amount: number;
  estimated_patient_owed: number;
  missing_items: string[];
  sla_deadline?: string | null;
  expires_at: string;
  timeline: PublicTimelineEntry[];
}

export interface AppNotification {
  id: string;
  user_id: string;
  claim_id?: string | null;
  claim_number?: string | null;
  title: string;
  message: string;
  category: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationListResponse {
  unread_count: number;
  items: AppNotification[];
}

export interface SlaCheckResponse {
  overdue_claims_checked: number;
  notifications_created: number;
}

export interface ClaimComment {
  id: string;
  claim_id: string;
  author_user_id?: string | null;
  author_name: string;
  author_role: string;
  visibility: 'ALL' | 'INTERNAL';
  body: string;
  created_at: string;
}

export interface ClaimCommentCreatePayload {
  body: string;
  visibility: 'ALL' | 'INTERNAL';
}
