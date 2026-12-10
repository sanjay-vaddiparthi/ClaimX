import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  FilePlus2,
  FileText,
  IndianRupee,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '../components/PageHeader';
import { ActionMenu, IconLinkAction } from '../components/ActionMenu';
import { StatusBadge } from '../components/StatusBadge';
import { WelcomeBanner } from '../components/WelcomeBanner';
import { useAuth } from '../context/AuthContext';
import { claimsApi, extractErrorMessage } from '../services/api';
import type { ClaimSummary, DashboardSummary } from '../types/api';
import { formatINR, formatLabel, formatPercent } from '../utils/format';

const CHART_COLORS = ['#1E405F', '#3B82A0', '#059669', '#D97706', '#64748B', '#B91C1C'];

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashData, claimsData] = await Promise.all([
        claimsApi.getDashboard(),
        claimsApi.list(),
      ]);
      setSummary(dashData);
      setClaims(claimsData);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const stageChartData = Object.entries(summary?.by_stage || {}).map(([name, count]) => ({
    name: formatLabel(name),
    count,
  }));

  const ownerChartData = Object.entries(summary?.by_owner || {}).map(([name, count]) => ({
    name: formatLabel(name),
    count,
  }));
  const canCreateClaim = ['PATIENT', 'HOSPITAL_DESK', 'ADMIN'].includes(user?.role || '');
  const canUploadDocuments = ['HOSPITAL_DESK', 'ADMIN'].includes(user?.role || '');
  const canReviewClaims = ['CLAIMS_REVIEWER', 'ADMIN'].includes(user?.role || '');
  const hasOverdueClaims = (summary?.sla_overdue_count ?? 0) > 0;
  const hasClaimsWaitingForInformation = (summary?.queries_waiting_on_hospital_or_patient ?? 0) > 0;
  const pendingCount =
    user?.role === 'CLAIMS_REVIEWER'
      ? summary?.pending_human_review ?? 0
      : user?.role === 'PATIENT'
        ? summary?.queries_waiting_on_hospital_or_patient ?? 0
        : (summary?.pending_human_review ?? 0) + (summary?.queries_waiting_on_hospital_or_patient ?? 0);
  const welcomeAction =
    user?.role === 'PATIENT'
      ? { to: '/claims/new', label: 'Start a claim' }
      : user?.role === 'HOSPITAL_DESK'
        ? { to: '/ingestion', label: 'Upload documents' }
        : user?.role === 'CLAIMS_REVIEWER'
          ? { to: '/reviewer/queue', label: 'Open review queue' }
          : { to: '/system-health', label: 'View system status' };

  return (
    <div>
      <PageHeader
        title={user?.role === 'PATIENT' ? 'Your claims' : 'Claims overview'}
        subtitle={
          user?.role === 'PATIENT'
            ? 'See where your claims are and what to do next.'
            : 'See claim progress, items waiting for action, and payment amounts.'
        }
        breadcrumbs={[{ label: 'Overview' }, { label: 'Dashboard' }]}
        actions={
          <>
            <button type="button" onClick={loadData} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {canUploadDocuments && user?.role !== 'HOSPITAL_DESK' && (
              <Link to="/ingestion" className="btn-soft">
                <UploadCloud className="h-4 w-4" />
                Upload documents
              </Link>
            )}
            {canCreateClaim && user?.role !== 'PATIENT' && (
              <Link to="/claims/new" className="btn-primary">
                <FilePlus2 className="h-4 w-4" />
                Create claim
              </Link>
            )}
          </>
        }
      />

      {user && (
        <WelcomeBanner
          name={user.full_name}
          role={user.role}
          userId={user.id}
          pendingCount={pendingCount}
          actionTo={welcomeAction.to}
          actionLabel={welcomeAction.label}
        />
      )}

      {error && (
        <div role="alert" className="mb-6 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card border-l-4 border-l-blue-500 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
              {user?.role === 'PATIENT' ? 'Your claims' : 'All claims'}
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-blue-700 shadow-sm">
              <FileText className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {loading ? <span className="skeleton h-8 w-16 align-middle" aria-label="Loading claim count" /> : summary?.total_claims ?? '—'}
          </p>
          <Link to="/claims" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline">
            {user?.role === 'PATIENT' ? 'Track status' : 'See all claims'} <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="card border-l-4 border-l-blue-500 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
              {user?.role === 'PATIENT' ? 'Action needed' : 'Waiting for review'}
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-brand-ink shadow-sm">
              <ClipboardCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {loading ? <span className="skeleton h-8 w-16 align-middle" aria-label="Loading pending count" /> : user?.role === 'PATIENT'
              ? summary?.queries_waiting_on_hospital_or_patient ?? '—'
              : summary?.pending_human_review ?? '—'}
          </p>
          {canReviewClaims && (
            <Link to="/reviewer/queue" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline">
              Review claims <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {user?.role === 'PATIENT' && (
            <Link to="/claims?stage=QUERY_RAISED" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline">
              See what needs attention <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        {user?.role !== 'PATIENT' && (
        <div className={`card border-l-4 p-5 ${hasClaimsWaitingForInformation ? 'border-l-amber-500' : 'border-l-blue-300'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Waiting for information</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-200 bg-amber-100 text-amber-900 shadow-sm">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {loading ? <span className="skeleton h-8 w-16 align-middle" aria-label="Loading information request count" /> : summary?.queries_waiting_on_hospital_or_patient ?? '—'}
          </p>
          <Link
            to="/claims?stage=QUERY_RAISED"
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline"
          >
            See claims needing information <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        )}

        {user?.role !== 'PATIENT' && (
        <Link
          to="/claims?past_due=true"
          aria-label={`View ${summary?.sla_overdue_count ?? 0} past due claims`}
          className={`card group block border-l-4 p-5 transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${hasOverdueClaims ? 'border-l-rose-600' : 'border-l-slate-300'}`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold uppercase tracking-wider ${hasOverdueClaims ? 'text-rose-800' : 'text-slate-600'}`}>Past due</span>
            <div className={`flex h-9 w-9 items-center justify-center rounded-lg border shadow-sm ${hasOverdueClaims ? 'border-rose-200 bg-rose-100 text-rose-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <p className={`mt-3 text-3xl font-extrabold ${hasOverdueClaims ? 'text-rose-800' : 'text-slate-900'}`}>
            {loading ? <span className="skeleton h-8 w-16 align-middle" aria-label="Loading past due count" /> : summary?.sla_overdue_count ?? '—'}
          </p>
          <p className="mt-2 text-xs text-slate-600">Open claims that need attention</p>
          <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 group-hover:underline">
            View past due claims <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </Link>
        )}
      </div>

      {/* Financial Overview + AI Metrics */}
      {user?.role !== 'PATIENT' && (
      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Claim amounts</h2>
              <p className="text-xs text-slate-600">Totals across open and completed claims</p>
            </div>
            <IndianRupee className="h-5 w-5 text-slate-900" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Requested', val: summary?.total_claimed_amount, bg: 'bg-blue-50', text: 'text-slate-900' },
              { label: 'Estimated coverage', val: summary?.total_eligible_amount, bg: 'bg-cyan-50', text: 'text-cyan-900' },
              { label: 'Approved', val: summary?.total_approved_amount, bg: 'bg-green-100', text: 'text-green-800' },
              { label: 'Not covered', val: summary?.total_deducted_amount, bg: 'bg-rose-50', text: 'text-rose-800' },
            ].map((item) => (
              <div key={item.label} className={`rounded-xl p-4 ${item.bg}`}>
                <p className={`text-[11px] font-semibold uppercase tracking-wider opacity-80 ${item.text}`}>
                  {item.label}
                </p>
                <p className={`mt-1.5 text-lg font-extrabold ${item.text}`}>{formatINR(item.val)}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="card flex flex-col justify-between p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Claim information checks</h2>
            <ShieldCheck className="h-5 w-5 text-slate-900" />
          </div>
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-700" title="Composite estimate from claim checks; not a probability of correctness.">
                  Assessment confidence
                </span>
                <span className="text-slate-900">{formatPercent(summary?.average_confidence_score)}</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-100">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all"
                  style={{ width: `${Math.round((summary?.average_confidence_score || 0) * 100)}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-700">Documents received</span>
                <span className="text-slate-900">{formatPercent(summary?.average_completeness_score)}</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-100">
                <div
                  className="h-full rounded-full bg-teal-600 transition-all"
                  style={{ width: `${Math.round((summary?.average_completeness_score || 0) * 100)}%` }}
                />
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-medium text-slate-900">
            <CheckCircle2 className="h-4 w-4 text-green-700" />
            A reviewer makes the final decision on every claim.
          </div>
        </div>
      </div>
      )}

      {/* Charts */}
      {user?.role !== 'PATIENT' && (
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="mb-1 text-base font-bold text-slate-900">Claims by status</h2>
          <p className="mb-4 text-xs text-slate-600">From first submission through payment</p>
          <div className="h-64 w-full">
            {stageChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stageChartData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} angle={-15} textAnchor="end" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E0E7FF',
                      borderRadius: '12px',
                      boxShadow: '0 12px 30px -12px rgb(15 23 42 / 0.25)',
                      color: '#0F172A',
                    }}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                    {stageChartData.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-600">No stage data yet</div>
            )}
          </div>
        </div>

        <div className="card p-5">
          <h2 className="mb-1 text-base font-bold text-slate-900">Claims by responsible team</h2>
          <p className="mb-4 text-xs text-slate-600">Who is handling each claim now</p>
          <div className="h-64 w-full">
            {ownerChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ownerChartData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} angle={-15} textAnchor="end" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#BFDBFE',
                      borderRadius: '8px',
                      color: '#0F172A',
                    }}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                    {ownerChartData.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-600">No team assignment data yet</div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Recent Claims Table */}
      {user?.role === 'PATIENT' ? (
        <section className="space-y-3" aria-label="Recent claims">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Your recent claims</h2>
              <p className="text-xs text-slate-600">Open a claim to see its latest update.</p>
            </div>
            <Link to="/claims" className="text-sm font-bold text-brand-ink hover:underline">View all</Link>
          </div>
          {claims.slice(0, 5).map((claim) => (
            <Link
              key={claim.id}
              to={`/claims/${claim.claim_number}`}
              className="card flex flex-col gap-3 p-4 transition hover:border-sky-300 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-mono text-xs font-bold text-slate-600">{claim.claim_number}</p>
                <p className="mt-1 font-semibold text-slate-900">{formatLabel(claim.claim_type)}</p>
                <p className="mt-1 text-xs text-slate-600">{claim.primary_diagnosis || 'Claim details submitted'}</p>
              </div>
              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <StatusBadge value={claim.stage} />
                <ArrowUpRight className="h-4 w-4 text-brand-ink" aria-hidden="true" />
              </div>
            </Link>
          ))}
          {loading && claims.length === 0 && (
            <div className="space-y-3" aria-label="Loading recent claims" aria-busy="true">
              {[0, 1, 2].map((item) => (
                <div key={item} className="card flex items-center justify-between gap-4 p-4">
                  <div className="space-y-2">
                    <span className="skeleton h-3 w-24" />
                    <span className="skeleton block h-4 w-44" />
                    <span className="skeleton block h-3 w-60 max-w-full" />
                  </div>
                  <span className="skeleton h-6 w-24" />
                </div>
              ))}
            </div>
          )}
          {!loading && claims.length === 0 && (
            <div className="card p-8 text-center">
              <p className="font-semibold text-slate-900">No claims yet</p>
              <p className="mt-1 text-sm text-slate-600">Start a claim to see updates here.</p>
              <Link to="/claims/new" className="btn-primary mt-4">Start a claim</Link>
            </div>
          )}
        </section>
      ) : (
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Recent claims</h2>
            <p className="text-xs text-slate-600">Open a claim to see its documents, checks, and status.</p>
          </div>
          <Link to="/claims" className="text-xs font-bold text-slate-900 hover:underline">
            View all claims →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-blue-50 text-xs font-bold uppercase tracking-wider text-blue-900">
              <tr>
                <th className="px-5 py-3">Claim number</th>
                <th className="px-5 py-3">Patient & Diagnosis</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Responsible team</th>
                <th className="px-5 py-3">Requested</th>
                <th className="px-5 py-3">Assessment confidence</th>
                <th className="px-5 py-3 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {claims.slice(0, 8).map((c) => (
                <tr key={c.id} className="transition-colors hover:bg-blue-50">
                  <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-900">
                    <Link to={`/claims/${c.claim_number}`} className="hover:underline">
                      {c.claim_number}
                    </Link>
                    <div className="mt-0.5 font-sans text-[11px] font-medium text-slate-600">
                      {formatLabel(c.claim_type)}
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-slate-900">{c.patient_name}</p>
                    <p className="max-w-xs truncate text-xs text-slate-600">
                      {c.primary_diagnosis || 'Diagnosis not yet available'}
                    </p>
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge value={c.stage} variant="stage" />
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge value={c.current_owner} variant="owner" />
                  </td>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">{formatINR(c.claimed_amount)}</td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-blue-100">
                        <div
                          className="h-full rounded-full bg-[#1E405F]"
                          style={{ width: `${Math.round((c.confidence_score || 0) * 100)}%` }}
                        />
                      </div>
                      <span className="text-xs font-semibold text-slate-900">{formatPercent(c.confidence_score)}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <IconLinkAction to={`/claims/${c.claim_number}`} label="Open claim" icon={Eye} />
                      <ActionMenu
                        label={`More actions for claim ${c.claim_number}`}
                        items={[
                          { label: 'Track status', icon: Clock, to: `/claims/${c.claim_number}/journey` },
                          { label: 'View summary', icon: FileText, to: `/claims/${c.claim_number}/patient-update` },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))}
              {loading && claims.length === 0 && (
                <tr aria-label="Loading recent claims" aria-busy="true">
                  <td colSpan={7} className="px-5 py-5">
                    <div className="space-y-3">
                      {[0, 1, 2, 3].map((item) => <span key={item} className="skeleton block h-8 w-full" />)}
                    </div>
                  </td>
                </tr>
              )}
              {!loading && claims.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-600">
                    No claims found. Create a claim or upload documents to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
};
