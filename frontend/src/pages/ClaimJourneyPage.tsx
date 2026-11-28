import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Clock, RefreshCw, Shield } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { claimsApi, extractErrorMessage } from '../services/api';
import type { ClaimStatusJourney } from '../types/api';
import { formatDateTime, formatLabel, formatPercent } from '../utils/format';

const JOURNEY_STEPS = [
  { key: 'PRE_AUTH_SUBMITTED', label: 'Claim started' },
  { key: 'DISCHARGE_SUBMITTED', label: 'Hospital details' },
  { key: 'AI_TRIAGE', label: 'Claim checks' },
  { key: 'HUMAN_REVIEW', label: 'Team review' },
  { key: 'APPROVED', label: 'Decision' },
  { key: 'SETTLED', label: 'Payment' },
];

function getStepIndex(stage: string): number {
  const s = stage.toUpperCase();
  if (s === 'PRE_AUTH_SUBMITTED') return 0;
  if (s === 'DISCHARGE_SUBMITTED') return 1;
  if (s === 'AI_TRIAGE') return 2;
  if (s === 'HUMAN_REVIEW' || s === 'QUERY_RAISED') return 3;
  if (s === 'PRE_AUTH_APPROVED' || s === 'DISCHARGE_APPROVED') return 4;
  if (s === 'SETTLED') return 5;
  return 3;
}

export const ClaimJourneyPage: React.FC = () => {
  const { claimNumber = '' } = useParams();
  const [journey, setJourney] = useState<ClaimStatusJourney | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadJourney = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await claimsApi.getStatus(claimNumber);
      setJourney(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadJourney();
  }, [claimNumber]);

  const currentStep = journey ? getStepIndex(journey.stage) : 0;

  return (
    <div>
      <PageHeader
        title={`Claim status — ${claimNumber}`}
        subtitle="See who has the claim, what is needed next, and when it is due."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Claims', to: '/claims' },
          { label: claimNumber, to: `/claims/${claimNumber}` },
          { label: 'Status' },
        ]}
        actions={
          <>
            <button type="button" onClick={loadJourney} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Link to={`/claims/${claimNumber}/patient-update`} className="btn-soft">
              Claim summary
            </Link>
            <Link to={`/claims/${claimNumber}`} className="btn-primary">
              <ArrowLeft className="h-4 w-4" />
              Claim details
            </Link>
          </>
        }
      />

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      {journey && (
        <div className="space-y-6">
          {/* Progress Stepper */}
          <div className="card p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge value={journey.stage} variant="stage" />
                <StatusBadge value={journey.current_owner} variant="owner" />
                <StatusBadge value={journey.priority} variant="priority" />
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Clock className="h-4 w-4" />
                Due: {formatDateTime(journey.sla_deadline)}
              </span>
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-6">
              {JOURNEY_STEPS.map((step, idx) => {
                const completed = idx < currentStep;
                const active = idx === currentStep;
                return (
                  <div
                    key={step.key}
                    className={`rounded-xl border p-3 text-center transition-all ${
                      active
                        ? 'border-blue-700 bg-blue-700 text-white shadow-md'
                        : completed
                          ? 'border-green-300 bg-green-50 text-green-900'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    <p className="text-[11px] font-bold">Step {idx + 1}</p>
                    <p className="mt-1 text-xs font-bold">{step.label}</p>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-900">What's next</p>
                <p className="mt-1 text-sm font-bold text-slate-900">{journey.pending_action}</p>
              </div>
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-900">Why it's waiting</p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {journey.delay_reason || 'No delays reported.'}
                </p>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-blue-700 to-blue-900 p-4 text-white shadow-md">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#FFFFFF]">Automated checks</p>
                <p className="mt-1 text-sm font-bold">{formatLabel(journey.overall_decision)}</p>
                <p className="mt-1 text-xs text-[#FFFFFF]">
                  AI certainty {formatPercent(journey.confidence_score)} · Documents received {formatPercent(journey.completeness_score)}
                </p>
              </div>
            </div>

            {journey.missing_documents.length > 0 && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
                <div>
                  <p className="font-bold">Still needed:</p>
                  <p className="mt-1">{journey.missing_documents.join(' · ')}</p>
                </div>
              </div>
            )}
          </div>

          {/* Chronological Audit Timeline */}
          <div className="card p-6">
            <div className="mb-5 flex items-center gap-2">
              <Shield className="h-5 w-5 text-slate-900" />
              <h2 className="text-base font-bold text-slate-900">
                Activity history ({journey.timeline.length} updates)
              </h2>
            </div>

            <div className="relative space-y-5 border-l-2 border-[#2563EB]/15 pl-6">
              {journey.timeline.map((log) => (
                <div key={log.id} className="relative rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
                  <span className="absolute -left-[33px] top-4 flex h-4 w-4 items-center justify-center rounded-full bg-[#2563EB] ring-4 ring-[#FFFFFF]">
                    <CheckCircle2 className="h-2.5 w-2.5 text-[#FFFFFF]" />
                  </span>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{formatLabel(log.action)}</span>
                      <StatusBadge value={log.actor_type} variant="owner" />
                      <span className="text-xs font-medium text-slate-900">{log.actor_name}</span>
                    </div>
                    <span className="text-xs text-slate-600">{formatDateTime(log.created_at)}</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-700">{log.rationale}</p>
                  {(log.previous_stage || log.new_stage) && (
                    <p className="mt-2 font-mono text-[11px] text-slate-900">
                      Status: {formatLabel(log.previous_stage) || 'Started'} → {formatLabel(log.new_stage)} | Team: {formatLabel(log.previous_owner)} → {formatLabel(log.new_owner)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
