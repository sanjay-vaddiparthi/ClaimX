import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  History,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SpeakAloud } from '../components/SpeakAloud';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage, reviewerApi } from '../services/api';
import type { AuditLog, ClaimDetail, ClaimPrecedentsResponse } from '../types/api';
import { deriveFraudRisk, formatDateTime, formatINR, formatLabel, formatPercent } from '../utils/format';

export const ReviewerAdjudicationPage: React.FC = () => {
  const { claimNumber = '' } = useParams();
  const { user } = useAuth();

  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [precedents, setPrecedents] = useState<ClaimPrecedentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDecisionOpen, setConfirmDecisionOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [decision, setDecision] = useState<'APPROVE' | 'PARTIAL_APPROVE' | 'QUERY' | 'REJECT'>('PARTIAL_APPROVE');
  const [reviewerName, setReviewerName] = useState(user?.full_name || 'Dr. Meera Nair (Senior Claims Reviewer)');
  const [notes, setNotes] = useState('');
  const [approvedAmount, setApprovedAmount] = useState('');
  const [requestedItems, setRequestedItems] = useState('');
  const [queryTargetOwner, setQueryTargetOwner] = useState<'HOSPITAL_DESK' | 'PATIENT'>('HOSPITAL_DESK');
  const [citedClauses, setCitedClauses] = useState('');

  const loadPacket = async () => {
    setLoading(true);
    setError(null);
    try {
      const [packet, logs, prec] = await Promise.all([
        reviewerApi.getClaimPacket(claimNumber),
        reviewerApi.getAuditTrail(claimNumber),
        reviewerApi.getPrecedents(claimNumber, 5).catch(() => null),
      ]);
      setClaim(packet);
      setAuditLogs(logs);
      setPrecedents(prec);
      setApprovedAmount(String(packet.eligible_amount || packet.claimed_amount || ''));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPacket();
  }, [claimNumber]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmDecisionOpen(true);
  };

  const confirmDecision = async () => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await reviewerApi.decide(claimNumber, {
        decision,
        reviewer_name: reviewerName.trim() || 'Senior Claims Reviewer',
        notes: notes.trim(),
        approved_amount:
          (decision === 'APPROVE' || decision === 'PARTIAL_APPROVE') && approvedAmount
            ? Number(approvedAmount)
            : null,
        requested_items:
          decision === 'QUERY'
            ? requestedItems
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
        query_target_owner: queryTargetOwner,
        cited_clauses: citedClauses
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setClaim(updated);
      const freshLogs = await reviewerApi.getAuditTrail(claimNumber);
      setAuditLogs(freshLogs);
      setNotes('');
      setNotice(`${formatLabel(decision)} saved to the claim history.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
      setConfirmDecisionOpen(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={`Review claim ${claimNumber}`}
        subtitle="Check the documents and policy details, then record your decision. AI suggestions are not final."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'To review', to: '/reviewer/queue' },
          { label: claimNumber },
        ]}
        actions={
          <>
            <button type="button" onClick={loadPacket} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Link to={`/claims/${claimNumber}`} className="btn-soft">
              Full claim details
            </Link>
            <Link to="/reviewer/queue" className="btn-secondary">
              <ArrowLeft className="h-4 w-4" />
              Back to list
            </Link>
          </>
        }
      />

      <nav aria-label="Claim review sections" className="mb-5 flex flex-wrap gap-2">
        <Link
          to={`/reviewer/claims/${claimNumber}`}
          aria-current="page"
          className="btn-navy py-2 text-xs"
        >
          Review
        </Link>
        <Link to={`/claims/${claimNumber}`} className="btn-secondary py-2 text-xs">Overview</Link>
        <Link to={`/claims/${claimNumber}/documents`} className="btn-secondary py-2 text-xs">Documents</Link>
        <Link to={`/claims/${claimNumber}/journey`} className="btn-secondary py-2 text-xs">History</Link>
        <Link to={`/claims/${claimNumber}/patient-update`} className="btn-secondary py-2 text-xs">Communication</Link>
      </nav>

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}
      {notice && (
        <div role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-900">
          <CheckCircle2 className="h-4 w-4 text-green-700" />
          {notice}
        </div>
      )}

      {claim && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Evidence & AI Findings (7 cols) */}
          <div className="space-y-6 lg:col-span-7">
            <div className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{claim.patient_name}</h2>
                  <p className="text-xs text-slate-900">
                    {claim.hospital_name || '—'} · Policy {claim.policy_number || '—'}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Updated {formatDateTime(claim.updated_at)}
                    {claim.sla_deadline && ` · SLA due ${formatDateTime(claim.sla_deadline)}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge value={claim.stage} variant="stage" />
                  <StatusBadge value={claim.current_owner} variant="owner" />
                  <StatusBadge value={claim.priority} variant="priority" />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
                  <p className="text-[11px] font-bold text-slate-900">Requested amount</p>
                  <p className="text-sm font-extrabold text-slate-900">{formatINR(claim.claimed_amount)}</p>
                </div>
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
                  <p className="text-[11px] font-bold text-slate-900">Estimated coverage</p>
                  <p className="text-sm font-extrabold text-slate-900">{formatINR(claim.eligible_amount)}</p>
                </div>
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
                  <p
                    className="text-[11px] font-bold text-slate-900"
                    title="Composite estimate from policy, clinical, document, and completeness checks; not a probability of correctness."
                  >
                    Assessment confidence
                  </p>
                  <p className="text-sm font-extrabold text-slate-900">{formatPercent(claim.confidence_score)}</p>
                </div>
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
                  <p className="text-[11px] font-bold text-slate-900">Hospital stay / ICU</p>
                  <p className="text-sm font-extrabold text-slate-900">
                    {claim.length_of_stay_days ?? '—'}d / {claim.icu_days}d
                  </p>
                </div>
              </div>

              {claim.ambiguity_reasons.length > 0 && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                      <AlertTriangle className="h-4 w-4" />
                      Why this claim needs a closer look
                    </p>
                    <SpeakAloud text={claim.ambiguity_reasons.join('. ')} />
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-900">
                    {claim.ambiguity_reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Coverage Checks & Billing Anomalies */}
            <div className="card p-5">
              <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-900">
                Policy checks ({claim.coverage_checks.length})
              </h3>
              <div className="space-y-2">
                {claim.coverage_checks.map((c, i) => (
                  <div key={i} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{c.clause_id}</span>{' '}
                      <span className="font-bold text-slate-900">{c.check_name}</span>
                      <p className="mt-0.5 text-slate-700">{c.reasoning || c.details}</p>
                      <SpeakAloud text={c.reasoning || c.details} className="mt-1" />
                      {c.citation_text && <p className="mt-1 text-slate-600">{c.citation_text}</p>}
                      {c.page_reference != null && (
                        <p className="mt-1 font-semibold text-slate-900">Policy page {c.page_reference}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <StatusBadge value={c.status} variant="decision" />
                      {c.financial_deduction ? (
                        <p className="mt-1 font-bold text-slate-900">-{formatINR(c.financial_deduction)}</p>
                      ) : null}
                    </div>
                  </div>
                ))}
                {claim.coverage_checks.length === 0 && (
                  <p className="text-xs text-slate-600">No coverage checks recorded yet.</p>
                )}
              </div>

              {(claim.billing_audit?.anomalies || []).length > 0 && (
                <div className="mt-5">
                  <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-900">
                    Possible billing issues ({claim.billing_audit.anomalies?.length})
                  </h3>
                  <div className="space-y-2">
                    {claim.billing_audit.anomalies?.map((a, i) => (
                      <div key={i} className="rounded-lg border border-[#1E405F]/15 bg-[#FFFFFF] p-3 text-xs">
                        <div className="flex justify-between font-bold text-slate-900">
                          <span>{formatLabel(a.type)}</span>
                          {a.deduction ? <span className="text-slate-900">-{formatINR(a.deduction)}</span> : null}
                        </div>
                        <p className="mt-1 text-slate-700">{a.reason || a.details || a.description || a.item}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(() => {
                const fraud = deriveFraudRisk(claim.billing_audit);
                if (!fraud) return null;
                return (
                  <div
                    className={`mt-5 rounded-xl border p-4 text-xs ${
                      ['HIGH', 'CRITICAL'].includes(fraud.level)
                        ? 'border-rose-300 bg-rose-50'
                        : fraud.level === 'MEDIUM'
                          ? 'border-amber-200 bg-amber-50'
                          : 'border-emerald-200 bg-emerald-50/70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                        <ShieldAlert className="h-4 w-4" />
                        Duplicate &amp; fraud risk: {fraud.level}
                      </span>
                      <span className="rounded-full bg-white px-2.5 py-0.5 font-extrabold text-slate-900 ring-1 ring-slate-200">
                        Risk score: {fraud.score}/100
                      </span>
                    </div>
                    {fraud.signals.length > 0 ? (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800">
                        {fraud.signals.map((sig, idx) => (
                          <li key={idx}>
                            <strong>{formatLabel(sig.type)}:</strong> {sig.reason}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-emerald-900">No duplicate claim or fraud signals detected.</p>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Similar Past Claims / Precedent Finder */}
            <div className="card p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-brand-ink" />
                  <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                    Similar past claims &amp; precedents ({precedents?.precedents.length ?? 0})
                  </h3>
                </div>
                {precedents && (
                  <span className="text-[11px] font-semibold text-slate-500">
                    {precedents.used_jina_embeddings ? precedents.embedding_model : 'Local semantic index'}
                  </span>
                )}
              </div>
              {precedents && precedents.precedents.length > 0 ? (
                <div className="space-y-3">
                  {precedents.precedents.map((item) => (
                    <div key={item.claim_id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/claims/${encodeURIComponent(item.claim_number)}`}
                            className="font-bold text-blue-800 hover:underline"
                          >
                            {item.claim_number}
                          </Link>
                          <StatusBadge value={item.reviewer_decision || item.overall_decision} variant="decision" />
                          <span className="rounded-full bg-[#1E405F] px-2 py-0.5 text-[10px] font-bold text-white">
                            {Math.round(item.similarity_score * 100)}% match
                          </span>
                        </div>
                        <span className="font-semibold text-slate-700">
                          Claimed {formatINR(item.claimed_amount)} · Approved {formatINR(item.approved_amount)}
                        </span>
                      </div>
                      <p className="mt-1.5 font-semibold text-slate-900">
                        {item.primary_diagnosis || 'Unspecified diagnosis'}
                        {item.hospital_name ? ` · ${item.hospital_name}` : ''}
                      </p>
                      {item.reviewer_notes && (
                        <p className="mt-1 text-slate-700">
                          <strong>Reviewer note:</strong> {item.reviewer_notes}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-600">No similar decided claims found yet for comparison.</p>
              )}
            </div>

            {/* Immutable Audit Trail */}
            <div className="card p-5">
              <div className="mb-3 flex items-center gap-2">
                <History className="h-4 w-4 text-slate-900" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                  Decision history ({auditLogs.length})
                </h3>
              </div>
              <div className="space-y-3">
                {[...auditLogs]
                  .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                  .map((log) => (
                  <div key={log.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {formatLabel(log.action)} · <span className="text-slate-900">{log.actor_name}</span>
                      </span>
                      <span className="text-slate-600">{formatDateTime(log.created_at)}</span>
                    </div>
                    <p className="mt-1 text-slate-700">{log.rationale}</p>
                    <SpeakAloud text={log.rationale} className="mt-1" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Decision Form (5 cols) */}
          <div className="lg:col-span-5">
            <form onSubmit={handleSubmit} className="card sticky top-20 space-y-4 p-6 shadow-elevated">
              <div className="flex items-center gap-2 border-b border-[#1E405F]/15 pb-3">
                <ClipboardCheck className="h-5 w-5 text-slate-900" />
                <h2 className="text-base font-bold text-slate-900">Record your decision</h2>
              </div>

              <div>
                <label className="label-field">Your decision</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['APPROVE', 'PARTIAL_APPROVE', 'QUERY', 'REJECT'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setDecision(opt)}
                      className={`rounded-lg border px-3 py-2 text-xs font-bold transition-all ${
                        decision === opt
                          ? opt === 'APPROVE'
                            ? 'border-green-700 bg-green-700 text-white shadow-md'
                            : opt === 'REJECT'
                              ? 'border-red-700 bg-red-700 text-white shadow-md'
                              : opt === 'QUERY'
                                ? 'border-amber-800 bg-amber-800 text-white shadow-md'
                                : 'border-blue-700 bg-blue-700 text-white shadow-md'
                          : 'border-blue-200 bg-white text-blue-800 hover:border-blue-300 hover:bg-blue-50'
                      }`}
                    >
                      {formatLabel(opt)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="label-field">Reviewer Name *</label>
                <input
                  required
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  className="input-field"
                />
              </div>

              {(decision === 'APPROVE' || decision === 'PARTIAL_APPROVE') && (
                <div>
                  <label className="label-field">Approved amount (INR)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={approvedAmount}
                    onChange={(e) => setApprovedAmount(e.target.value)}
                    placeholder="Enter the amount to approve"
                    className="input-field"
                  />
                </div>
              )}

              {decision === 'QUERY' && (
                <>
                  <div>
                    <label className="label-field">Who should respond?</label>
                    <select
                      value={queryTargetOwner}
                      onChange={(e) => setQueryTargetOwner(e.target.value as 'HOSPITAL_DESK' | 'PATIENT')}
                      className="input-field"
                    >
                      <option value="HOSPITAL_DESK">Hospital team</option>
                      <option value="PATIENT">Patient / Policyholder</option>
                    </select>
                  </div>
                  <div>
                    <label className="label-field">Information or documents needed</label>
                    <input
                      value={requestedItems}
                      onChange={(e) => setRequestedItems(e.target.value)}
                      placeholder="Chest X-Ray Report, Revised Final Bill"
                      className="input-field"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="label-field">Policy references (optional)</label>
                <input
                  value={citedClauses}
                  onChange={(e) => setCitedClauses(e.target.value)}
                  placeholder="CL-4.1, CL-6.12, STG-GI-09"
                  className="input-field"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="reviewer-notes" className="label-field mb-0">Reason for your decision *</label>
                  <SpeakAloud text={claim.reviewer_notes || notes} />
                </div>
                <textarea
                  id="reviewer-notes"
                  required
                  minLength={3}
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Briefly explain the reason for this decision."
                  className="input-field"
                />
              </div>

              <button type="submit" disabled={submitting} className="btn-primary w-full py-3">
                <ClipboardCheck className="h-4 w-4" />
                {submitting ? 'Saving decision…' : `Save ${formatLabel(decision)}`}
              </button>
            </form>
          </div>
        </div>
      )}
      {confirmDecisionOpen && (
        <ConfirmDialog
          title="Save claim decision?"
          message={`Save ${formatLabel(decision)} for claim ${claimNumber}? The decision and your note will be added to claim history.`}
          confirmLabel={`Save ${formatLabel(decision)}`}
          variant="warning"
          onConfirm={confirmDecision}
          onCancel={() => setConfirmDecisionOpen(false)}
        />
      )}
    </div>
  );
};
