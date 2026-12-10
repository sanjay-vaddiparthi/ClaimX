import axios from 'axios';
import type {
  AppNotification,
  AssistantMessageRecord,
  AssistantQueryPayload,
  AssistantQueryResponse,
  AssistantTranscribeResponse,
  AuditLog,
  BatchIngestionResponse,
  ClaimComment,
  ClaimCommentCreatePayload,
  ClaimCreatePayload,
  ClaimDetail,
  ClaimDocument,
  ClaimPrecedentsResponse,
  ClaimStatusJourney,
  ClaimSummary,
  ClaimUpdatePayload,
  ClinicalGuideline,
  ClinicalGuidelineCreatePayload,
  CoverageEstimateRequest,
  CoverageEstimateResponse,
  DashboardSummary,
  DigitalTwinRequest,
  DigitalTwinResponse,
  EmailVerificationPayload,
  EmailVerificationResponse,
  HealthResponse,
  HospitalOption,
  KnowledgeBaseIngestResponse,
  LoginPayload,
  NotificationListResponse,
  PasswordResetPayload,
  PatientUpdate,
  PolicyTemplate,
  PolicyTemplateCreatePayload,
  PublicClaimTimeline,
  RegisterPayload,
  ReviewerActionPayload,
  ReviewerQueueItem,
  RootResponse,
  ShareLink,
  SlaCheckResponse,
  StructuredIngestionPayload,
  TariffBenchmark,
  TariffBenchmarkCreatePayload,
  TokenResponse,
  TranslateTextPayload,
  TranslateTextResponse,
  User,
  UserProfileUpdatePayload,
  UserProvisionPayload,
  UserProvisionResult,
  VectorSearchPayload,
  VectorSearchResponse,
  VectorStoreStats,
} from '../types/api';
import { emitToast } from '../utils/toast';

const TOKEN_KEY = 'claims_copilot_jwt';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const NON_TRANSACTION_PATHS = [
  /\/api\/v1\/auth\/(login|register|verify-email|resend-verification|request-password-reset|reset-password|logout)$/,
  /\/api\/v1\/assistant\/(query|translate|transcribe|speak)$/,
  /\/api\/v1\/public\/claims\/[^/]+\/speak$/,
  /\/api\/v1\/ingestion\/search$/,
  /\/api\/v1\/claims\/estimate$/,
  /\/api\/v1\/notifications\/.+/,
];

function isTransactionRequest(config?: { method?: string; url?: string }): boolean {
  const method = config?.method?.toLowerCase();
  const path = (config?.url || '').split('?')[0];
  return (
    ['post', 'put', 'patch', 'delete'].includes(method || '') &&
    !NON_TRANSACTION_PATHS.some((pattern) => pattern.test(path))
  );
}

function transactionSuccessMessage(config: { method?: string; url?: string }): string {
  const method = config.method?.toLowerCase();
  const path = (config.url || '').split('?')[0];

  if (method === 'post' && path === '/api/v1/claims') return 'Claim created successfully.';
  if (path.endsWith('/digital-twin')) return 'Simulation preview is ready. The claim was not changed.';
  if (path.endsWith('/share-links')) return 'Shareable timeline link created.';
  if (path.endsWith('/comments')) return 'Comment posted.';
  if (/\/reviewer\/claims\/[^/]+\/decide$/.test(path)) return 'Decision saved to the claim history.';
  if (/\/documents\/(upload|text)$/.test(path)) return 'Claim document uploaded successfully.';
  if (path.endsWith('/evaluate')) return 'Claim checks completed.';
  if (path.endsWith('/respond-query')) return 'Your response was submitted.';
  if (path.endsWith('/submit-discharge')) return 'Discharge details submitted.';
  if (path.endsWith('/settle')) return 'Settlement recorded.';
  if (path.startsWith('/api/v1/ingestion/')) return 'Upload completed successfully.';
  if (path.startsWith('/api/v1/reference/')) return 'Reference information saved.';
  if (path.startsWith('/api/v1/auth/users')) return 'Team member saved.';
  if (method === 'delete') return 'Deleted successfully.';
  if (method === 'patch' || method === 'put') return 'Changes saved successfully.';
  return 'Completed successfully.';
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => {
    if (isTransactionRequest(response.config)) {
      emitToast({ type: 'success', message: transactionSuccessMessage(response.config) });
    }
    return response;
  },
  (error) => {
    if (isTransactionRequest(error?.config) && error?.response?.status !== 401) {
      emitToast({ type: 'error', message: extractErrorMessage(error) });
    }
    if (error?.response?.status === 401 && !error?.config?.url?.includes('/auth/login')) {
      localStorage.removeItem(TOKEN_KEY);
      if (window.location.pathname !== '/login' && window.location.pathname !== '/register') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function extractErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
      return detail.map((d) => d.msg || JSON.stringify(d)).join('; ');
    }
    return err.message || 'Network request failed';
  }
  if (err instanceof Error) return err.message;
  return 'An unexpected error occurred';
}

// ==================== Auth ====================
export const authApi = {
  login: async (payload: LoginPayload): Promise<TokenResponse> => {
    const { data } = await apiClient.post<TokenResponse>('/api/v1/auth/login', payload);
    return data;
  },
  register: async (payload: RegisterPayload): Promise<EmailVerificationResponse> => {
    const { data } = await apiClient.post<EmailVerificationResponse>('/api/v1/auth/register', payload);
    return data;
  },
  verifyEmail: async (payload: EmailVerificationPayload): Promise<TokenResponse> => {
    const { data } = await apiClient.post<TokenResponse>('/api/v1/auth/verify-email', payload);
    return data;
  },
  resendVerification: async (email: string): Promise<EmailVerificationResponse> => {
    const { data } = await apiClient.post<EmailVerificationResponse>(
      '/api/v1/auth/resend-verification',
      { email }
    );
    return data;
  },
  requestPasswordReset: async (email: string): Promise<EmailVerificationResponse> => {
    const { data } = await apiClient.post<EmailVerificationResponse>(
      '/api/v1/auth/request-password-reset',
      { email }
    );
    return data;
  },
  resetPassword: async (payload: PasswordResetPayload): Promise<{ message: string }> => {
    const { data } = await apiClient.post<{ message: string }>(
      '/api/v1/auth/reset-password',
      payload
    );
    return data;
  },
  me: async (): Promise<User> => {
    const { data } = await apiClient.get<User>('/api/v1/auth/me');
    return data;
  },
  updateProfile: async (payload: UserProfileUpdatePayload): Promise<User> => {
    const { data } = await apiClient.patch<User>('/api/v1/auth/me', payload);
    return data;
  },
  logout: async (): Promise<{ logged_out: boolean }> => {
    const { data } = await apiClient.post('/api/v1/auth/logout');
    return data;
  },
  listUsers: async (): Promise<User[]> => {
    const { data } = await apiClient.get<User[]>('/api/v1/auth/users');
    return data;
  },
  provisionUser: async (payload: UserProvisionPayload): Promise<UserProvisionResult> => {
    const { data } = await apiClient.post<UserProvisionResult>('/api/v1/auth/users', payload);
    return data;
  },
  setUserActive: async (userId: string, isActive: boolean): Promise<User> => {
    const { data } = await apiClient.patch<User>(`/api/v1/auth/users/${userId}/status`, {
      is_active: isActive,
    });
    return data;
  },
};

// ==================== Health & Root ====================
export const healthApi = {
  getRoot: async (): Promise<RootResponse> => {
    const { data } = await apiClient.get<RootResponse>('/');
    return data;
  },
  getHealth: async (): Promise<HealthResponse> => {
    const { data } = await apiClient.get<HealthResponse>('/health');
    return data;
  },
};

// ==================== Claims & Lifecycle ====================
export const claimsApi = {
  list: async (params?: {
    stage?: string;
    current_owner?: string;
    claim_type?: string;
    priority?: string;
    past_due?: boolean;
  }): Promise<ClaimSummary[]> => {
    const cleanParams = Object.fromEntries(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== '')
    );
    const { data } = await apiClient.get<ClaimSummary[]>('/api/v1/claims', { params: cleanParams });
    return data;
  },
  create: async (payload: ClaimCreatePayload): Promise<ClaimDetail> => {
    const { data } = await apiClient.post<ClaimDetail>('/api/v1/claims', payload);
    return data;
  },
  getDashboard: async (): Promise<DashboardSummary> => {
    const { data } = await apiClient.get<DashboardSummary>('/api/v1/claims/analytics/dashboard');
    return data;
  },
  getDetail: async (claimIdOrNumber: string): Promise<ClaimDetail> => {
    const { data } = await apiClient.get<ClaimDetail>(`/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}`);
    return data;
  },
  update: async (claimIdOrNumber: string, payload: ClaimUpdatePayload): Promise<ClaimDetail> => {
    const { data } = await apiClient.patch<ClaimDetail>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}`,
      payload
    );
    return data;
  },
  remove: async (claimIdOrNumber: string): Promise<{ deleted: boolean; claim_number: string }> => {
    const { data } = await apiClient.delete(`/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}`);
    return data;
  },
  ingestTextDocument: async (
    claimIdOrNumber: string,
    payload: {
      doc_type: string;
      filename: string;
      raw_text: string;
      is_handwritten_or_scanned: boolean;
    },
    useLlm = true
  ): Promise<ClaimDocument> => {
    const { data } = await apiClient.post<ClaimDocument>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/documents/text`,
      payload,
      { params: { use_llm: useLlm } }
    );
    return data;
  },
  uploadFileDocument: async (
    claimIdOrNumber: string,
    formData: FormData,
    onUploadProgress?: (loaded: number) => void
  ): Promise<ClaimDocument> => {
    const { data } = await apiClient.post<ClaimDocument>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/documents/upload`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (event) => onUploadProgress?.(event.loaded),
      }
    );
    return data;
  },
  deleteDocument: async (
    claimIdOrNumber: string,
    docId: string
  ): Promise<{ deleted: boolean; document_id: string; filename: string }> => {
    const { data } = await apiClient.delete(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/documents/${encodeURIComponent(docId)}`
    );
    return data;
  },
  evaluate: async (
    claimIdOrNumber: string,
    payload: { use_llm: boolean; target_language?: string | null }
  ): Promise<ClaimDetail> => {
    const { data } = await apiClient.post<ClaimDetail>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/evaluate`,
      payload
    );
    return data;
  },
  submitDischarge: async (
    claimIdOrNumber: string,
    payload: {
      discharge_date: string;
      icu_days?: number | null;
      final_bill_amount?: number | null;
      submitted_by: string;
      notes: string;
    }
  ): Promise<ClaimDetail> => {
    const { data } = await apiClient.post<ClaimDetail>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/submit-discharge`,
      payload
    );
    return data;
  },
  respondQuery: async (
    claimIdOrNumber: string,
    payload: {
      responder_type: 'HOSPITAL' | 'PATIENT';
      responder_name: string;
      response_notes: string;
      auto_reevaluate: boolean;
      use_llm: boolean;
    }
  ): Promise<ClaimDetail> => {
    const { data } = await apiClient.post<ClaimDetail>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/respond-query`,
      payload
    );
    return data;
  },
  settle: async (
    claimIdOrNumber: string,
    payload: {
      settled_by: string;
      utr_reference: string;
      settled_amount?: number | null;
      notes: string;
    }
  ): Promise<ClaimDetail> => {
    const { data } = await apiClient.post<ClaimDetail>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/settle`,
      payload
    );
    return data;
  },
  getStatus: async (claimIdOrNumber: string): Promise<ClaimStatusJourney> => {
    const { data } = await apiClient.get<ClaimStatusJourney>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/status`
    );
    return data;
  },
  simulate: async (
    claimIdOrNumber: string,
    payload: DigitalTwinRequest
  ): Promise<DigitalTwinResponse> => {
    const { data } = await apiClient.post<DigitalTwinResponse>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/digital-twin`,
      payload
    );
    return data;
  },
  getPatientUpdate: async (claimIdOrNumber: string, language?: string): Promise<PatientUpdate> => {
    const { data } = await apiClient.get<PatientUpdate>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/patient-update`,
      { params: language ? { language } : undefined }
    );
    return data;
  },
};

// ==================== Reviewer Workflow ====================
export const reviewerApi = {
  getQueue: async (includeAllOpen = false): Promise<ReviewerQueueItem[]> => {
    const { data } = await apiClient.get<ReviewerQueueItem[]>('/api/v1/reviewer/queue', {
      params: { include_all_open: includeAllOpen },
    });
    return data;
  },
  getClaimPacket: async (claimIdOrNumber: string): Promise<ClaimDetail> => {
    const { data } = await apiClient.get<ClaimDetail>(
      `/api/v1/reviewer/claims/${encodeURIComponent(claimIdOrNumber)}`
    );
    return data;
  },
  decide: async (claimIdOrNumber: string, payload: ReviewerActionPayload): Promise<ClaimDetail> => {
    const { data } = await apiClient.post<ClaimDetail>(
      `/api/v1/reviewer/claims/${encodeURIComponent(claimIdOrNumber)}/decide`,
      payload
    );
    return data;
  },
  getAuditTrail: async (claimIdOrNumber: string): Promise<AuditLog[]> => {
    const { data } = await apiClient.get<AuditLog[]>(
      `/api/v1/reviewer/claims/${encodeURIComponent(claimIdOrNumber)}/audit-trail`
    );
    return data;
  },
  getPrecedents: async (claimIdOrNumber: string, topK = 5): Promise<ClaimPrecedentsResponse> => {
    const { data } = await apiClient.get<ClaimPrecedentsResponse>(
      `/api/v1/reviewer/claims/${encodeURIComponent(claimIdOrNumber)}/precedents`,
      { params: { top_k: topK } }
    );
    return data;
  },
};

// ==================== Ingestion & Vector Search ====================
export const ingestionApi = {
  uploadBatch: async (
    formData: FormData,
    onUploadProgress?: (loaded: number) => void
  ): Promise<BatchIngestionResponse> => {
    const { data } = await apiClient.post<BatchIngestionResponse>(
      '/api/v1/ingestion/upload',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (event) => onUploadProgress?.(event.loaded),
      }
    );
    return data;
  },
  ingestStructured: async (payload: StructuredIngestionPayload): Promise<BatchIngestionResponse> => {
    const { data } = await apiClient.post<BatchIngestionResponse>(
      '/api/v1/ingestion/structured',
      payload
    );
    return data;
  },
  uploadKnowledgeBase: async (
    formData: FormData,
    onUploadProgress?: (loaded: number) => void
  ): Promise<KnowledgeBaseIngestResponse> => {
    const { data } = await apiClient.post<KnowledgeBaseIngestResponse>(
      '/api/v1/ingestion/knowledge-base/upload',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (event) => onUploadProgress?.(event.loaded),
      }
    );
    return data;
  },
  search: async (payload: VectorSearchPayload): Promise<VectorSearchResponse> => {
    const { data } = await apiClient.post<VectorSearchResponse>('/api/v1/ingestion/search', payload);
    return data;
  },
  getStats: async (): Promise<VectorStoreStats> => {
    const { data } = await apiClient.get<VectorStoreStats>('/api/v1/ingestion/stats');
    return data;
  },
};

// ==================== Reference Rules & Guidelines ====================
export const referenceApi = {
  listHospitals: async (): Promise<HospitalOption[]> => {
    const { data } = await apiClient.get<HospitalOption[]>('/api/v1/reference/hospitals');
    return data;
  },
  listPolicies: async (): Promise<PolicyTemplate[]> => {
    const { data } = await apiClient.get<PolicyTemplate[]>('/api/v1/reference/policies');
    return data;
  },
  createPolicy: async (payload: PolicyTemplateCreatePayload): Promise<PolicyTemplate> => {
    const { data } = await apiClient.post<PolicyTemplate>('/api/v1/reference/policies', payload);
    return data;
  },
  updatePolicy: async (policyId: string, payload: PolicyTemplateCreatePayload): Promise<PolicyTemplate> => {
    const { data } = await apiClient.put<PolicyTemplate>(`/api/v1/reference/policies/${policyId}`, payload);
    return data;
  },
  setPolicyActive: async (policyId: string, isActive: boolean): Promise<PolicyTemplate> => {
    const { data } = await apiClient.patch<PolicyTemplate>(`/api/v1/reference/policies/${policyId}/status`, {
      is_active: isActive,
    });
    return data;
  },
  deletePolicy: async (policyId: string): Promise<void> => {
    await apiClient.delete(`/api/v1/reference/policies/${policyId}`);
  },
  listGuidelines: async (): Promise<ClinicalGuideline[]> => {
    const { data } = await apiClient.get<ClinicalGuideline[]>('/api/v1/reference/guidelines');
    return data;
  },
  createGuideline: async (payload: ClinicalGuidelineCreatePayload): Promise<ClinicalGuideline> => {
    const { data } = await apiClient.post<ClinicalGuideline>('/api/v1/reference/guidelines', payload);
    return data;
  },
  listTariffs: async (): Promise<TariffBenchmark[]> => {
    const { data } = await apiClient.get<TariffBenchmark[]>('/api/v1/reference/tariffs');
    return data;
  },
  createTariff: async (payload: TariffBenchmarkCreatePayload): Promise<TariffBenchmark> => {
    const { data } = await apiClient.post<TariffBenchmark>('/api/v1/reference/tariffs', payload);
    return data;
  },
  updateTariff: async (tariffId: string, payload: TariffBenchmarkCreatePayload): Promise<TariffBenchmark> => {
    const { data } = await apiClient.put<TariffBenchmark>(`/api/v1/reference/tariffs/${tariffId}`, payload);
    return data;
  },
  deleteTariff: async (tariffId: string): Promise<void> => {
    await apiClient.delete(`/api/v1/reference/tariffs/${tariffId}`);
  },
};

// ==================== Multilingual Voice / Chat Assistant ====================
export const assistantApi = {
  query: async (payload: AssistantQueryPayload): Promise<AssistantQueryResponse> => {
    const { data } = await apiClient.post<AssistantQueryResponse>('/api/v1/assistant/query', payload);
    return data;
  },
  translateText: async (payload: TranslateTextPayload): Promise<TranslateTextResponse> => {
    const { data } = await apiClient.post<TranslateTextResponse>('/api/v1/assistant/translate', payload);
    return data;
  },
  speak: async (payload: TranslateTextPayload): Promise<Blob> => {
    const { data } = await apiClient.post<Blob>('/api/v1/assistant/speak', payload, {
      responseType: 'blob',
    });
    return data;
  },
  getHistory: async (claimNumberOrId: string): Promise<AssistantMessageRecord[]> => {
    const { data } = await apiClient.get<AssistantMessageRecord[]>('/api/v1/assistant/history', {
      params: { claim_number_or_id: claimNumberOrId },
    });
    return data;
  },
  clearHistory: async (claimNumberOrId: string): Promise<void> => {
    await apiClient.delete('/api/v1/assistant/history', {
      params: { claim_number_or_id: claimNumberOrId },
    });
  },
  transcribeAudio: async (audioBlob: Blob, language: string): Promise<AssistantTranscribeResponse> => {
    const formData = new FormData();
    formData.append('file', audioBlob, 'voice-question.webm');
    formData.append('language', language);
    const { data } = await apiClient.post<AssistantTranscribeResponse>('/api/v1/assistant/transcribe', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
  },
};

// ==================== Pre-Submission Cost & Coverage Estimator ====================
export const estimatorApi = {
  estimate: async (payload: CoverageEstimateRequest): Promise<CoverageEstimateResponse> => {
    const { data } = await apiClient.post<CoverageEstimateResponse>('/api/v1/claims/estimate', payload);
    return data;
  },
};

// ==================== Shareable Read-Only Timeline Links ====================
export const shareLinksApi = {
  list: async (claimIdOrNumber: string): Promise<ShareLink[]> => {
    const { data } = await apiClient.get<ShareLink[]>(`/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/share-links`);
    return data;
  },
  create: async (claimIdOrNumber: string, expiresInHours = 72): Promise<ShareLink> => {
    const { data } = await apiClient.post<ShareLink>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/share-links`,
      { expires_in_hours: expiresInHours }
    );
    return data;
  },
  revoke: async (claimIdOrNumber: string, tokenId: string): Promise<void> => {
    await apiClient.delete(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/share-links/${encodeURIComponent(tokenId)}`
    );
  },
  getPublicTimeline: async (token: string, language?: string): Promise<PublicClaimTimeline> => {
    const { data } = await apiClient.get<PublicClaimTimeline>(
      `/api/v1/public/claims/${encodeURIComponent(token)}`,
      { params: language ? { language } : undefined }
    );
    return data;
  },
  speakPublic: async (token: string, payload: TranslateTextPayload): Promise<Blob> => {
    const { data } = await apiClient.post<Blob>(
      `/api/v1/public/claims/${encodeURIComponent(token)}/speak`,
      payload,
      { responseType: 'blob' }
    );
    return data;
  },
};

// ==================== Notifications & Claim Discussion ====================
export const notificationsApi = {
  list: async (limit = 30): Promise<NotificationListResponse> => {
    const { data } = await apiClient.get<NotificationListResponse>('/api/v1/notifications', {
      params: { limit },
    });
    return data;
  },
  markRead: async (notificationId: string): Promise<AppNotification> => {
    const { data } = await apiClient.post<AppNotification>(
      `/api/v1/notifications/${encodeURIComponent(notificationId)}/read`
    );
    return data;
  },
  markAllRead: async (): Promise<void> => {
    await apiClient.post('/api/v1/notifications/read-all');
  },
  checkSla: async (): Promise<SlaCheckResponse> => {
    const { data } = await apiClient.post<SlaCheckResponse>('/api/v1/notifications/check-sla');
    return data;
  },
  getStreamUrl: (token: string): string =>
    `${API_BASE_URL}/api/v1/notifications/stream?token=${encodeURIComponent(token)}`,
};

export const commentsApi = {
  list: async (claimIdOrNumber: string): Promise<ClaimComment[]> => {
    const { data } = await apiClient.get<ClaimComment[]>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/comments`
    );
    return data;
  },
  create: async (claimIdOrNumber: string, payload: ClaimCommentCreatePayload): Promise<ClaimComment> => {
    const { data } = await apiClient.post<ClaimComment>(
      `/api/v1/claims/${encodeURIComponent(claimIdOrNumber)}/comments`,
      payload
    );
    return data;
  },
};
