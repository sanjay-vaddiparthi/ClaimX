import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Clock3, Eye, FilePlus2, FileText, Filter, Pencil, RefreshCw, Search, Trash2, UploadCloud } from 'lucide-react';
import { ActionMenu, IconLinkAction } from '../components/ActionMenu';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { claimsApi, extractErrorMessage } from '../services/api';
import type { ClaimSummary } from '../types/api';
import { CLAIM_OWNERS, CLAIM_STAGES, formatDateTime, formatINR, formatLabel, formatPercent } from '../utils/format';

export const ClaimsListPage: React.FC = () => {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteClaim, setPendingDeleteClaim] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const stage = searchParams.get('stage') || '';
  const currentOwner = searchParams.get('current_owner') || '';
  const claimType = searchParams.get('claim_type') || '';
  const priority = searchParams.get('priority') || '';
  const pastDue = searchParams.get('past_due') === 'true';
  const canEditClaim = user?.role === 'ADMIN' || user?.role === 'HOSPITAL_DESK';

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  const resetFilters = () => {
    setSearchParams(new URLSearchParams());
    setSearchTerm('');
  };

  const fetchClaims = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await claimsApi.list({
        stage: stage && !['UNDER_REVIEW', 'APPROVED_GROUP'].includes(stage) ? stage : undefined,
        current_owner: currentOwner || undefined,
        claim_type: claimType || undefined,
        priority: priority || undefined,
        past_due: pastDue || undefined,
      });
      setClaims(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClaims();
  }, [stage, currentOwner, claimType, priority, pastDue]);

  const handleDelete = async () => {
    if (!pendingDeleteClaim) return;
    const claimNumber = pendingDeleteClaim;
    setDeletingId(claimNumber);
    setError(null);
    setNotice(null);
    try {
      await claimsApi.remove(claimNumber);
      setClaims((prev) => prev.filter((c) => c.claim_number !== claimNumber));
      setNotice(`Claim ${claimNumber} was deleted.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDeletingId(null);
      setPendingDeleteClaim(null);
    }
  };

  const filtered = claims.filter((c) => {
    if (stage === 'UNDER_REVIEW' && !['AI_TRIAGE', 'HUMAN_REVIEW'].includes(c.stage)) return false;
    if (stage === 'APPROVED_GROUP' && !c.stage.includes('APPROVED')) return false;
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      c.claim_number.toLowerCase().includes(q) ||
      c.patient_name.toLowerCase().includes(q) ||
      (c.hospital_name || '').toLowerCase().includes(q) ||
      (c.primary_diagnosis || '').toLowerCase().includes(q) ||
      (c.policy_number || '').toLowerCase().includes(q)
    );
  });

  return (
    <div>
      <PageHeader
        title="Claims"
        subtitle="Find claims and check what needs attention."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Claims' }]}
        actions={
          <>
            <button type="button" onClick={fetchClaims} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {['HOSPITAL_DESK', 'ADMIN'].includes(user?.role || '') && (
              <Link to="/ingestion" className="btn-soft">
                <UploadCloud className="h-4 w-4" />
                Upload documents
              </Link>
            )}
            {['PATIENT', 'HOSPITAL_DESK', 'ADMIN'].includes(user?.role || '') && (
              <Link to="/claims/new" className="btn-primary">
                <FilePlus2 className="h-4 w-4" />
                Create claim
              </Link>
            )}
          </>
        }
      />

      {error && (
        <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>
      )}
      {notice && (
        <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800">{notice}</div>
      )}

      {/* Filter Bar */}
      <div className="card mb-6 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
            <Filter className="h-3.5 w-3.5 text-slate-900" />
            Find a claim
            {pastDue && (
              <span className="rounded-full bg-rose-100 px-2.5 py-1 text-[10px] font-bold normal-case tracking-normal text-rose-800">
                Past due only
              </span>
            )}
          </div>
          {(stage || currentOwner || claimType || priority || pastDue || searchTerm) && (
            <button type="button" onClick={resetFilters} className="text-xs font-semibold text-slate-900 hover:underline">
              Clear all filters
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search patient, claim #…"
              className="input-field pl-9"
            />
          </div>

          {user?.role !== 'PATIENT' && (
            <>
              <select value={stage} onChange={(e) => updateFilter('stage', e.target.value)} className="input-field">
                <option value="">All statuses</option>
                <option value="UNDER_REVIEW">Under review</option>
                <option value="APPROVED_GROUP">Approved</option>
                {CLAIM_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {formatLabel(s)}
                  </option>
                ))}
              </select>

              <select
                value={currentOwner}
                onChange={(e) => updateFilter('current_owner', e.target.value)}
                className="input-field"
              >
                <option value="">All teams</option>
                {CLAIM_OWNERS.map((o) => (
                  <option key={o} value={o}>
                    {formatLabel(o)}
                  </option>
                ))}
              </select>

              <select value={claimType} onChange={(e) => updateFilter('claim_type', e.target.value)} className="input-field">
                <option value="">All claim types</option>
                <option value="PRE_AUTH">Pre-approval</option>
                <option value="DISCHARGE">Discharge</option>
                <option value="SETTLEMENT">Settlement</option>
              </select>

              <select value={priority} onChange={(e) => updateFilter('priority', e.target.value)} className="input-field">
                <option value="">All priorities</option>
                <option value="URGENT">Urgent</option>
                <option value="HIGH">High</option>
                <option value="NORMAL">Normal</option>
                <option value="LOW">Low</option>
              </select>
            </>
          )}
        </div>
      </div>

      {user?.role === 'PATIENT' ? (
      <section className="space-y-3" aria-label="Your claims">
        {loading && filtered.length === 0 && [0, 1, 2].map((item) => (
          <div key={item} className="card flex items-center justify-between gap-4 p-5" aria-hidden="true">
            <div className="space-y-2">
              <span className="skeleton h-4 w-28" />
              <span className="skeleton block h-4 w-40" />
              <span className="skeleton block h-3 w-56" />
            </div>
            <span className="skeleton h-8 w-28" />
          </div>
        ))}
        {filtered.map((claim) => (
          <article key={claim.id} className="card p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/claims/${claim.claim_number}`} className="font-mono text-sm font-bold text-brand-ink hover:underline">
                    {claim.claim_number}
                  </Link>
                  <StatusBadge value={claim.stage} />
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-900">{formatLabel(claim.claim_type)}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {claim.primary_diagnosis || 'Claim submitted'} · Updated {formatDateTime(claim.updated_at)}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <p className="text-sm font-bold text-slate-800">{formatINR(claim.claimed_amount)}</p>
                <Link to={`/claims/${claim.claim_number}/journey`} className="btn-primary py-2 text-xs">
                  Track status
                </Link>
                <ActionMenu
                  label={`More actions for claim ${claim.claim_number}`}
                  items={[
                    ...(user?.role === 'PATIENT'
                      ? [{
                          label: 'Delete claim',
                          icon: Trash2,
                          destructive: true,
                          onSelect: () => setPendingDeleteClaim(claim.claim_number),
                          disabled: deletingId === claim.claim_number,
                        }]
                      : []),
                  ]}
                />
              </div>
            </div>
          </article>
        ))}
        {!loading && filtered.length === 0 && (
          <div className="card p-8 text-center">
            <p className="font-semibold text-slate-900">No claims found</p>
            <p className="mt-1 text-sm text-slate-600">Try another search or start a new claim.</p>
            <Link to="/claims/new" className="btn-primary mt-4">Start a claim</Link>
          </div>
        )}
      </section>
      ) : user?.role === 'HOSPITAL_DESK' ? (
      <section className="space-y-3" aria-label="Hospital claims">
        {loading && filtered.length === 0 && [0, 1, 2].map((item) => (
          <div key={item} className="card flex items-center justify-between gap-4 p-5" aria-hidden="true">
            <div className="space-y-2">
              <span className="skeleton h-4 w-28" />
              <span className="skeleton block h-4 w-40" />
              <span className="skeleton block h-3 w-56" />
            </div>
            <span className="skeleton h-8 w-28" />
          </div>
        ))}
        {filtered.map((claim) => (
          <article key={claim.id} className="card p-4 sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/claims/${claim.claim_number}`} className="font-mono text-sm font-bold text-brand-ink hover:underline">
                    {claim.claim_number}
                  </Link>
                  <StatusBadge value={claim.stage} />
                  <StatusBadge value={claim.priority} variant="priority" />
                </div>
                <p className="mt-2 font-semibold text-slate-900">{claim.patient_name}</p>
                <p className="text-sm text-slate-700">{claim.primary_diagnosis || 'Diagnosis not recorded'}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {claim.hospital_name || user?.organization || 'Hospital'} · Updated {formatDateTime(claim.updated_at)}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
                <div className="text-xs text-slate-600">
                  <p>Assigned to</p>
                  <StatusBadge value={claim.current_owner} variant="owner" className="mt-1" />
                </div>
                <div className="flex items-center gap-1.5">
                  <IconLinkAction to={`/claims/${claim.claim_number}`} label="Open claim" icon={Eye} />
                  <IconLinkAction to={`/claims/${claim.claim_number}/documents`} label="View documents" icon={FileText} />
                  <ActionMenu
                    label={`More actions for claim ${claim.claim_number}`}
                    items={[
                      { label: 'Track status', icon: Clock3, to: `/claims/${claim.claim_number}/journey` },
                      { label: 'View summary', icon: FileText, to: `/claims/${claim.claim_number}/patient-update` },
                      ...(user?.role === 'HOSPITAL_DESK'
                        ? [{ label: 'Edit claim details', icon: Pencil, to: `/claims/${claim.claim_number}?edit=true` }]
                        : []),
                    ]}
                  />
                </div>
              </div>
            </div>
          </article>
        ))}
        {!loading && filtered.length === 0 && (
          <div className="card p-8 text-center">
            <p className="font-semibold text-slate-900">No claims found</p>
            <p className="mt-1 text-sm text-slate-600">Try another search or create a claim to get started.</p>
            <Link to="/claims/new" className="btn-primary mt-4">Create a claim</Link>
          </div>
        )}
      </section>
      ) : (
      <>
      {/* Claims Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-blue-50 text-xs font-bold uppercase tracking-wider text-slate-900">
              <tr>
                <th className="px-4 py-3.5">Claim number</th>
                <th className="px-4 py-3.5">Patient / hospital</th>
                <th className="px-4 py-3.5">Status / team</th>
                <th className="px-4 py-3.5">Priority</th>
                <th className="px-4 py-3.5">Amounts</th>
                <th className="px-4 py-3.5">Checks</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((c) => (
                <tr key={c.id} className="transition-colors hover:bg-blue-50">
                  <td className="px-4 py-3.5 align-top">
                    <Link
                      to={`/claims/${c.claim_number}`}
                      className="font-mono text-xs font-bold text-slate-900 hover:underline"
                    >
                      {c.claim_number}
                    </Link>
                    <p className="mt-1 text-[11px] font-semibold text-slate-700">{formatLabel(c.claim_type)}</p>
                    <p className="text-[11px] text-slate-600">{formatDateTime(c.updated_at)}</p>
                    {pastDue && c.sla_deadline && (
                      <p className="mt-1 text-[11px] font-semibold text-rose-800">
                        SLA due {formatDateTime(c.sla_deadline)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <p className="font-bold text-slate-900">{c.patient_name}</p>
                    <p className="text-xs text-slate-700">{c.primary_diagnosis || '—'}</p>
                    <p className="mt-0.5 text-[11px] text-slate-900">
                      {c.hospital_name || 'No hospital'} {c.policy_number ? `· ${c.policy_number}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="flex flex-col items-start gap-1.5">
                      <StatusBadge value={c.stage} variant="stage" />
                      <StatusBadge value={c.current_owner} variant="owner" />
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <StatusBadge value={c.priority} variant="priority" />
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs">
                    <p className="font-bold text-slate-900">Requested: {formatINR(c.claimed_amount)}</p>
                    <p className="text-slate-900">Estimated coverage: {formatINR(c.eligible_amount)}</p>
                    <p className="text-slate-700">Patient: {formatINR(c.patient_payable_amount)}</p>
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs">
                    <p className="font-semibold text-slate-900">Assessment confidence: {formatPercent(c.confidence_score)}</p>
                    <p className="text-slate-700">Documents: {formatPercent(c.completeness_score)}</p>
                  </td>
                  <td className="px-4 py-3.5 align-top text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <IconLinkAction to={`/claims/${c.claim_number}`} label="Open claim" icon={Eye} />
                      <IconLinkAction to={`/claims/${c.claim_number}/documents`} label="View documents" icon={FileText} />
                      <ActionMenu
                        label={`More actions for claim ${c.claim_number}`}
                        items={[
                          { label: 'Track status', icon: Clock3, to: `/claims/${c.claim_number}/journey` },
                          { label: 'View summary', icon: FileText, to: `/claims/${c.claim_number}/patient-update` },
                          ...(canEditClaim ? [
                            { label: 'Edit claim details', icon: Pencil, to: `/claims/${c.claim_number}?edit=true` },
                          ] : []),
                          ...((user?.role === 'ADMIN' || user?.role === 'PATIENT') ? [{
                            label: 'Delete claim',
                            icon: Trash2,
                            destructive: true,
                            onSelect: () => setPendingDeleteClaim(c.claim_number),
                            disabled: deletingId === c.claim_number,
                          }] : []),
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))}
              {loading && filtered.length === 0 && (
                <tr aria-label="Loading claims" aria-busy="true">
                  <td colSpan={7} className="px-5 py-5">
                    <div className="space-y-3">
                      {[0, 1, 2, 3].map((item) => <span key={item} className="skeleton block h-8 w-full" />)}
                    </div>
                  </td>
                </tr>
              )}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-sm text-slate-600">
                    No claims match your current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}
      {pendingDeleteClaim && (
        <ConfirmDialog
          title="Delete claim?"
          message={`Permanently delete claim ${pendingDeleteClaim}, its documents, and its history? This cannot be undone.`}
          confirmLabel="Delete claim"
          variant="danger"
          onConfirm={handleDelete}
          onCancel={() => setPendingDeleteClaim(null)}
        />
      )}
    </div>
  );
};
