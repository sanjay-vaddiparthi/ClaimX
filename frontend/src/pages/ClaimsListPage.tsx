import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FilePlus2, Filter, RefreshCw, Search, Trash2, UploadCloud } from 'lucide-react';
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

  const stage = searchParams.get('stage') || '';
  const currentOwner = searchParams.get('current_owner') || '';
  const claimType = searchParams.get('claim_type') || '';
  const priority = searchParams.get('priority') || '';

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
        stage: stage || undefined,
        current_owner: currentOwner || undefined,
        claim_type: claimType || undefined,
        priority: priority || undefined,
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
  }, [stage, currentOwner, claimType, priority]);

  const handleDelete = async (claimNumber: string) => {
    if (!window.confirm(`Permanently delete claim ${claimNumber}, its documents, and its history? This cannot be undone.`)) {
      return;
    }
    setDeletingId(claimNumber);
    try {
      await claimsApi.remove(claimNumber);
      setClaims((prev) => prev.filter((c) => c.claim_number !== claimNumber));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = claims.filter((c) => {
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

      {/* Filter Bar */}
      <div className="card mb-6 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
            <Filter className="h-3.5 w-3.5 text-slate-900" />
            Find a claim
          </div>
          {(stage || currentOwner || claimType || priority || searchTerm) && (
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

          <select value={stage} onChange={(e) => updateFilter('stage', e.target.value)} className="input-field">
            <option value="">All statuses</option>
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
        </div>
      </div>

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
                    <p className="font-semibold text-slate-900">AI certainty: {formatPercent(c.confidence_score)}</p>
                    <p className="text-slate-700">Documents: {formatPercent(c.completeness_score)}</p>
                  </td>
                  <td className="px-4 py-3.5 align-top text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Link
                        to={`/claims/${c.claim_number}`}
                        className="rounded-md bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white shadow-sm hover:bg-blue-800"
                      >
                        Open
                      </Link>
                      <Link
                        to={`/claims/${c.claim_number}/documents`}
                        className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                      >
                        Documents
                      </Link>
                      <Link
                        to={`/claims/${c.claim_number}/journey`}
                        className="rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                      >
                        Status
                      </Link>
                      <Link
                        to={`/claims/${c.claim_number}/patient-update`}
                        className="rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                      >
                        Summary
                      </Link>
                      {(user?.role === 'ADMIN' || user?.role === 'PATIENT') && (
                        <button
                          type="button"
                          onClick={() => handleDelete(c.claim_number)}
                          disabled={deletingId === c.claim_number}
                          className="rounded-md border border-rose-200 p-1 text-rose-700 hover:bg-rose-50"
                          title={user.role === 'PATIENT' ? 'Delete your claim' : 'Delete claim'}
                          aria-label={user.role === 'PATIENT' ? `Delete your claim ${c.claim_number}` : `Delete claim ${c.claim_number}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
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
    </div>
  );
};
