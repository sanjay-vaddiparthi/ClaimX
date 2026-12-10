import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Clock, Globe2, HeartHandshake, RefreshCw, Shield, ShieldCheck } from 'lucide-react';
import { ClaimWorkflowStepper } from '../components/ClaimWorkflowStepper';
import { SpeakAloud, setSpeechLanguagePreference } from '../components/SpeakAloud';
import { StatusBadge } from '../components/StatusBadge';
import { extractErrorMessage, shareLinksApi } from '../services/api';
import type { PublicClaimTimeline } from '../types/api';
import { SUPPORTED_LANGUAGES, formatDateTime, formatINR, formatLabel } from '../utils/format';

export const PublicClaimPage: React.FC = () => {
  const { token = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const language = searchParams.get('lang') || 'en';

  const [data, setData] = useState<PublicClaimTimeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    shareLinksApi
      .getPublicTimeline(token, language)
      .then(setData)
      .catch((err) => setError(extractErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [token, language]);

  const handleLanguageChange = (nextLang: string) => {
    setSpeechLanguagePreference(nextLang);
    setSearchParams({ lang: nextLang });
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-4xl">
        {/* Public Header */}
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-brand-ink">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-slate-900">ClaimX Shared Status</p>
              <p className="text-xs text-slate-600">Read-only claim timeline · No sign-in required</p>
            </div>
          </div>
          <Link to="/login" className="btn-secondary text-xs">
            Sign in to ClaimX
          </Link>
        </header>

        {loading && (
          <div className="card flex items-center justify-center gap-2 p-10 text-sm text-slate-700">
            <RefreshCw className="h-4 w-4 animate-spin" />
            Loading shared claim update…
          </div>
        )}

        {error && (
          <div role="alert" className="card border-rose-300 bg-rose-50 p-6 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-rose-700" />
            <p className="mt-2 text-base font-bold text-rose-900">Unable to view shared claim</p>
            <p className="mt-1 text-sm text-rose-800">{error}</p>
          </div>
        )}

        {!loading && data && (
          <div className="space-y-6">
            {/* Language Switcher */}
            <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Globe2 className="h-4 w-4" />
                Language
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SUPPORTED_LANGUAGES.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => handleLanguageChange(l.code)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                      language === l.code
                        ? 'bg-[#1E405F] text-white'
                        : 'border border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            <ClaimWorkflowStepper stage={data.stage} />

            {/* Plain Update Hero */}
            <div className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1E405F] px-6 py-4 text-white">
                <div className="flex items-center gap-2">
                  <HeartHandshake className="h-5 w-5" />
                  <div>
                    <h1 className="text-base font-bold">
                      {data.claim_number} — {data.patient_name}
                    </h1>
                    {data.hospital_name && (
                      <p className="text-xs text-sky-100">{data.hospital_name}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value={data.stage} variant="stage" />
                </div>
              </div>
              <div className="p-6">
                <div className="flex items-start justify-between gap-3">
                  <p className="whitespace-pre-line text-base leading-relaxed text-slate-900">
                    {data.plain_language_update}
                  </p>
                  <SpeakAloud text={data.plain_language_update} publicToken={token} />
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-slate-50 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Next step</p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">{data.pending_action}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Link validity</p>
                    <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-900">
                      <Clock className="h-4 w-4 text-slate-600" />
                      Expires {formatDateTime(data.expires_at)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Financials */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="card p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Hospital bill total</p>
                <p className="mt-2 text-2xl font-extrabold text-slate-900">{formatINR(data.claimed_amount)}</p>
              </div>
              <div className="card bg-[#1E405F] p-5 text-white">
                <p className="text-xs font-bold uppercase tracking-wider">Estimated cover</p>
                <p className="mt-2 text-2xl font-extrabold">{formatINR(data.estimated_covered_amount)}</p>
              </div>
              <div className="card bg-[#1E405F] p-5 text-white">
                <p className="text-xs font-bold uppercase tracking-wider">Estimated patient share</p>
                <p className="mt-2 text-2xl font-extrabold">{formatINR(data.estimated_patient_owed)}</p>
              </div>
            </div>

            {data.missing_items.length > 0 && (
              <div className="card border-amber-200 bg-amber-50 p-5">
                <h2 className="text-sm font-bold text-amber-950">Documents still needed</h2>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900">
                  {data.missing_items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Timeline */}
            <div className="card p-6">
              <div className="mb-4 flex items-center gap-2">
                <Shield className="h-5 w-5 text-slate-900" />
                <h2 className="text-base font-bold text-slate-900">
                  Activity timeline ({data.timeline.length})
                </h2>
              </div>
              <div className="relative space-y-4 border-l-2 border-[#1E405F]/15 pl-6">
                {[...data.timeline]
                  .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                  .map((log) => (
                  <div key={log.id} className="relative rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <span className="absolute -left-[33px] top-4 flex h-4 w-4 items-center justify-center rounded-full bg-[#1E405F] ring-4 ring-white">
                      <CheckCircle2 className="h-2.5 w-2.5 text-white" />
                    </span>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">{formatLabel(log.action)}</span>
                      <span className="text-xs text-slate-600">{formatDateTime(log.created_at)}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{log.rationale}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
