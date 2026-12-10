import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Globe2, HeartHandshake, MessageSquare, RefreshCw, Share2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ClaimWorkflowStepper } from '../components/ClaimWorkflowStepper';
import { ShareClaimModal } from '../components/ShareClaimModal';
import { setSpeechLanguagePreference, SpeakAloud } from '../components/SpeakAloud';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { claimsApi, extractErrorMessage } from '../services/api';
import type { PatientUpdate } from '../types/api';
import { SUPPORTED_LANGUAGES, formatINR } from '../utils/format';

export const PatientUpdatePage: React.FC = () => {
  const { claimNumber = '' } = useParams();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const language = searchParams.get('lang') || 'en';

  const [update, setUpdate] = useState<PatientUpdate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);

  const loadUpdate = async (lang: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await claimsApi.getPatientUpdate(claimNumber, lang);
      setUpdate(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUpdate(language);
  }, [claimNumber, language]);

  const handleLanguageChange = (nextLang: string) => {
    setSpeechLanguagePreference(nextLang);
    setSearchParams({ lang: nextLang });
  };

  return (
    <div>
      <PageHeader
        title={`Your claim update — ${claimNumber}`}
        subtitle="A clear summary of your claim, estimated cover, and what happens next."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Claims', to: '/claims' },
          { label: claimNumber, to: `/claims/${claimNumber}` },
          { label: 'Claim update' },
        ]}
        actions={
          <>
            <button type="button" onClick={() => setShareOpen(true)} className="btn-secondary">
              <Share2 className="h-4 w-4" />
              Share link
            </button>
            <Link to={`/assistant?claim=${encodeURIComponent(claimNumber)}`} className="btn-soft">
              <MessageSquare className="h-4 w-4" />
              Ask a question
            </Link>
            <Link to={`/claims/${claimNumber}`} className="btn-secondary">
              <ArrowLeft className="h-4 w-4" />
              Back to claim
            </Link>
          </>
        }
      />

      {/* Language Bar */}
      <div className="card mb-6 flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Globe2 className="h-5 w-5 text-slate-900" />
          Choose language
        </div>
        <div className="flex flex-wrap gap-2">
          {SUPPORTED_LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => handleLanguageChange(l.code)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                language === l.code
                  ? 'bg-[#1E405F] text-[#FFFFFF]'
                  : 'border border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      {loading && (
        <div className="card flex items-center justify-center gap-2 p-10 text-sm text-slate-900">
          <RefreshCw className="h-4 w-4 animate-spin" />
          Preparing your update in {language.toUpperCase()}…
        </div>
      )}

      {!loading && update && (
        <div className="space-y-6">
          <ClaimWorkflowStepper stage={update.stage} />
          {/* Plain Language Hero Card */}
          <div className="card overflow-hidden">
            <div className="bg-[#1E405F] px-6 py-4 text-[#FFFFFF]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HeartHandshake className="h-5 w-5 text-[#FFFFFF]" />
                  <h2 className="text-base font-bold">Hello, {update.patient_name}</h2>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value={update.stage} variant="stage" />
                  <StatusBadge value={update.current_owner} variant="owner" />
                </div>
              </div>
            </div>
            <div className="p-6">
              <div className="flex items-start justify-between gap-3">
                <p className="text-base leading-relaxed text-slate-900 whitespace-pre-line">
                  {update.plain_language_update}
                </p>
                <SpeakAloud text={update.plain_language_update} textLanguage={update.language} />
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-900">What happens next</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">{update.pending_action}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-900">Delay</p>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {update.delay_reason || 'No active hold — processing normally.'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Financial Breakdown */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Hospital bill total</p>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">{formatINR(update.claimed_amount)}</p>
            </div>
            <div className="card bg-[#1E405F] p-5 text-[#FFFFFF]">
              <p className="text-xs font-bold uppercase tracking-wider text-[#FFFFFF]">Estimated insurance cover</p>
              <p className="mt-2 text-2xl font-extrabold">{formatINR(update.estimated_covered_amount)}</p>
            </div>
            <div className="card bg-[#1E405F] p-5 text-[#FFFFFF]">
              <p className="text-xs font-bold uppercase tracking-wider text-[#FFFFFF]">Estimated amount you may pay</p>
              <p className="mt-2 text-2xl font-extrabold">{formatINR(update.estimated_patient_owed)}</p>
            </div>
          </div>

          {/* Missing Items & Deduction Reasons */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="card p-5">
              <h3 className="mb-3 text-base font-bold text-slate-900">Documents still needed</h3>
              {update.missing_items.length > 0 ? (
                <>
                  <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-900">
                    {update.missing_items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  {['PATIENT', 'HOSPITAL_DESK', 'ADMIN'].includes(user?.role || '') && (
                    <Link to={`/claims/${claimNumber}/documents`} className="btn-primary mt-4">
                      Upload missing documents
                    </Link>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-900 font-medium">All required documents have been submitted.</p>
              )}
            </div>

            <div className="card p-5">
              <h3 className="mb-3 text-base font-bold text-slate-900">Reasons for amount changes</h3>
              {update.deduction_reasons.length > 0 ? (
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-900">
                  {update.deduction_reasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-900 font-medium">No deductions recorded on this claim.</p>
              )}
            </div>
          </div>
        </div>
      )}
      <ShareClaimModal claimNumber={claimNumber} open={shareOpen} onClose={() => setShareOpen(false)} />
    </div>
  );
};
