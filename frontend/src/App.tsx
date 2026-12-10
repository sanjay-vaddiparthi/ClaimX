import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AssistantPage } from './pages/AssistantPage';
import { ClaimDetailPage } from './pages/ClaimDetailPage';
import { ClaimDocumentsPage } from './pages/ClaimDocumentsPage';
import { ClaimJourneyPage } from './pages/ClaimJourneyPage';
import { ClaimsListPage } from './pages/ClaimsListPage';
import { CoverageEstimatorPage } from './pages/CoverageEstimatorPage';
import { CreateClaimPage } from './pages/CreateClaimPage';
import { DashboardPage } from './pages/DashboardPage';
import { DigitalTwinPage } from './pages/DigitalTwinPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { GuidelinesPage } from './pages/GuidelinesPage';
import { IngestionUploadPage } from './pages/IngestionUploadPage';
import { KnowledgeBaseUploadPage } from './pages/KnowledgeBaseUploadPage';
import { LoginPage } from './pages/LoginPage';
import { PatientUpdatePage } from './pages/PatientUpdatePage';
import { PoliciesPage } from './pages/PoliciesPage';
import { ProfilePage } from './pages/ProfilePage';
import { PublicClaimPage } from './pages/PublicClaimPage';
import { RegisterPage } from './pages/RegisterPage';
import { ReviewerAdjudicationPage } from './pages/ReviewerAdjudicationPage';
import { ReviewerQueuePage } from './pages/ReviewerQueuePage';
import { SemanticSearchPage } from './pages/SemanticSearchPage';
import { StructuredIngestionPage } from './pages/StructuredIngestionPage';
import { SystemHealthPage } from './pages/SystemHealthPage';
import { TariffsPage } from './pages/TariffsPage';
import { UserManagementPage } from './pages/UserManagementPage';

const PATIENT_HOSPITAL_ADMIN = ['PATIENT', 'HOSPITAL_DESK', 'ADMIN'];
const HOSPITAL_ADMIN = ['HOSPITAL_DESK', 'ADMIN'];
const REVIEWER_ADMIN = ['CLAIMS_REVIEWER', 'ADMIN'];
const STAFF = ['HOSPITAL_DESK', 'CLAIMS_REVIEWER', 'ADMIN'];

const withRoles = (page: React.ReactNode, roles: string[]) => (
  <ProtectedRoute allowedRoles={roles}>{page}</ProtectedRoute>
);

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public Auth & Shared Timeline Routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/claims/public/:token" element={<PublicClaimPage />} />

        {/* Protected Application Routes */}
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/profile" element={<ProfilePage />} />

          {/* Claims & Lifecycle Routes */}
          <Route path="/claims" element={<ClaimsListPage />} />
          <Route path="/claims/new" element={withRoles(<CreateClaimPage />, PATIENT_HOSPITAL_ADMIN)} />
          <Route path="/claims/:claimNumber" element={<ClaimDetailPage />} />
          <Route path="/claims/:claimNumber/documents" element={<ClaimDocumentsPage />} />
          <Route path="/claims/:claimNumber/journey" element={<ClaimJourneyPage />} />
          <Route path="/claims/:claimNumber/patient-update" element={<PatientUpdatePage />} />
          <Route path="/claims/:claimNumber/digital-twin" element={<DigitalTwinPage />} />

          {/* Human Reviewer HITL Routes */}
          <Route path="/reviewer/queue" element={withRoles(<ReviewerQueuePage />, REVIEWER_ADMIN)} />
          <Route path="/reviewer/claims/:claimNumber" element={withRoles(<ReviewerAdjudicationPage />, REVIEWER_ADMIN)} />

          {/* Real-Time Ingestion & Semantic Search Routes */}
          <Route path="/ingestion" element={withRoles(<IngestionUploadPage />, HOSPITAL_ADMIN)} />
          <Route path="/ingestion/structured" element={withRoles(<StructuredIngestionPage />, HOSPITAL_ADMIN)} />
          <Route path="/ingestion/knowledge-base" element={withRoles(<KnowledgeBaseUploadPage />, ['ADMIN'])} />
          <Route path="/search" element={withRoles(<SemanticSearchPage />, STAFF)} />

          {/* Multilingual Assistant & Coverage Estimator Routes */}
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/estimator" element={<CoverageEstimatorPage />} />

          {/* Reference Rules, Guidelines & Tariffs Routes */}
          <Route path="/reference/policies" element={withRoles(<PoliciesPage />, STAFF)} />
          <Route path="/reference/guidelines" element={withRoles(<GuidelinesPage />, STAFF)} />
          <Route path="/reference/tariffs" element={withRoles(<TariffsPage />, STAFF)} />

          {/* Platform Health Route */}
          <Route path="/system-health" element={withRoles(<SystemHealthPage />, ['ADMIN'])} />
          <Route path="/admin/users" element={withRoles(<UserManagementPage />, ['ADMIN'])} />
        </Route>

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
