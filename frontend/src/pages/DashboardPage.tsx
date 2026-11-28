import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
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
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { claimsApi, extractErrorMessage } from '../services/api';
import type { ClaimSummary, DashboardSummary } from '../types/api';
import { formatINR, formatLabel, formatPercent } from '../utils/format';

const CHART_COLORS = ['#2563EB', '#0F766E', '#15803D', '#D97706', '#7C3AED', '#E11D48'];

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

  return (
    <div>
      <PageHeader
        title="Claims Overview"
        subtitle="See claim progress, items waiting for action, and payment amounts."
        breadcrumbs={[{ label: 'Overview' }, { label: 'Dashboard' }]}
        actions={
          <>
            <button type="button" onClick={loadData} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {canUploadDocuments && (
              <Link to="/ingestion" className="btn-soft">
                <UploadCloud className="h-4 w-4" />
                Upload documents
              </Link>
            )}
            {canCreateClaim && (
              <Link to="/claims/new" className="btn-primary">
                <FilePlus2 className="h-4 w-4" />
                Create claim
              </Link>
            )}
          </>
        }
      />

      {error && (
        <div role="alert" className="mb-6 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card border-l-4 border-l-blue-500 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">All claims</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-blue-700 shadow-sm">
              <FileText className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">{summary?.total_claims ?? '—'}</p>
          <Link to="/claims" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline">
            See all claims <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="card border-l-4 border-l-violet-500 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Waiting for review</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-violet-200 bg-violet-100 text-violet-800 shadow-sm">
              <ClipboardCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">{summary?.pending_human_review ?? '—'}</p>
          {canReviewClaims && (
            <Link to="/reviewer/queue" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline">
              Review claims <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        <div className={`card border-l-4 p-5 ${hasClaimsWaitingForInformation ? 'border-l-amber-500' : 'border-l-blue-300'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Waiting for information</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-200 bg-amber-100 text-amber-900 shadow-sm">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {summary?.queries_waiting_on_hospital_or_patient ?? '—'}
          </p>
          <Link
            to="/claims?stage=QUERY_RAISED"
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline"
          >
            See claims needing information <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className={`card border-l-4 p-5 ${hasOverdueClaims ? 'border-l-rose-600' : 'border-l-slate-300'}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold uppercase tracking-wider ${hasOverdueClaims ? 'text-rose-800' : 'text-slate-600'}`}>Past due</span>
            <div className={`flex h-9 w-9 items-center justify-center rounded-lg border shadow-sm ${hasOverdueClaims ? 'border-rose-200 bg-rose-100 text-rose-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <p className={`mt-3 text-3xl font-extrabold ${hasOverdueClaims ? 'text-rose-800' : 'text-slate-900'}`}>{summary?.sla_overdue_count ?? '—'}</p>
          <p className="mt-2 text-xs text-slate-600">Open claims that need attention</p>
        </div>
      </div>

      {/* Financial Overview + AI Metrics */}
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
                <span className="text-slate-700">AI certainty</span>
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

      {/* Charts */}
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
                      borderColor: '#BFDBFE',
                      borderRadius: '8px',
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

      {/* Recent Claims Table */}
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
                <th className="px-5 py-3">AI certainty</th>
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
                          className="h-full rounded-full bg-[#2563EB]"
                          style={{ width: `${Math.round((c.confidence_score || 0) * 100)}%` }}
                        />
                      </div>
                      <span className="text-xs font-semibold text-slate-900">{formatPercent(c.confidence_score)}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        to={`/claims/${c.claim_number}`}
                        className="rounded-md bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white shadow-sm hover:bg-blue-800"
                      >
                        Open
                      </Link>
                      <Link
                        to={`/claims/${c.claim_number}/journey`}
                        className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                      >
                        Status
                      </Link>
                      <Link
                        to={`/claims/${c.claim_number}/patient-update`}
                        className="rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                      >
                        Summary
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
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
    </div>
  );
};
