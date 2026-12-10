import React, { useEffect, useState } from 'react';
import { Activity, CheckCircle2, Cpu, Database, Layers, RefreshCw, ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage, healthApi, ingestionApi } from '../services/api';
import type { HealthResponse, VectorStoreStats } from '../types/api';
import { formatLabel } from '../utils/format';

export const SystemHealthPage: React.FC = () => {
  const { user } = useAuth();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [vectorStats, setVectorStats] = useState<VectorStoreStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, v] = await Promise.all([healthApi.getHealth(), ingestionApi.getStats()]);
      setHealth(h);
      setVectorStats(v);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHealth();
  }, []);

  return (
    <div>
      <PageHeader
        title="System status"
        subtitle="Check that claim records, document search, and claim checks are available."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'System status' }]}
        actions={
          <button type="button" onClick={loadHealth} disabled={loading} className="btn-primary">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Check now
          </button>
        }
      />

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      {health && (
        <div className="space-y-6">
          {/* Overall Hero */}
          <div className="card flex flex-wrap items-center justify-between gap-4 bg-[#1E405F] p-6 text-[#FFFFFF]">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1E405F]">
                <Activity className="h-6 w-6 text-[#FFFFFF]" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold">{health.app}</h2>
                <p className="text-xs text-[#FFFFFF]">Version {health.version}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-full bg-[#1E405F] px-4 py-2 text-xs font-extrabold uppercase tracking-wider">
              <CheckCircle2 className="h-4 w-4" />
              {health.status === 'HEALTHY' ? 'Everything is working' : 'Some services need attention'}
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            {/* Database */}
            <div className="card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Database className="h-5 w-5 text-slate-900" />
                  <h3 className="text-base font-bold text-slate-900">Claim records</h3>
                </div>
                <StatusBadge value={health.database.connected ? 'Available' : 'Unavailable'} variant="neutral" />
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="font-semibold text-slate-600">Status</dt>
                  <dd className="font-bold text-slate-900">{health.database.connected ? 'Available' : 'Unavailable'}</dd>
                </div>
                {health.database.primary_error && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
                    <strong>Connection note:</strong> {health.database.primary_error}
                  </div>
                )}
              </dl>
            </div>

            {/* AI Service */}
            <div className="card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="h-5 w-5 text-slate-900" />
                  <h3 className="text-base font-bold text-slate-900">Claim checks</h3>
                </div>
                <StatusBadge value={health.ai_service.configured ? 'Available' : 'Needs setup'} variant="neutral" />
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="font-semibold text-slate-600">Status</dt>
                  <dd className="font-bold text-slate-900">{health.ai_service.configured ? 'Available' : 'Needs setup'}</dd>
                </div>
                <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="font-semibold text-slate-600">Provider</dt>
                  <dd className="font-bold text-slate-900">{health.ai_service.provider}</dd>
                </div>
                <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="font-semibold text-slate-600">Text model</dt>
                  <dd className="font-bold text-slate-900">{health.ai_service.llm_model}</dd>
                </div>
                <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="font-semibold text-slate-600">Vision OCR</dt>
                  <dd className="font-bold text-slate-900">
                    {health.ai_service.ocr_configured ? health.ai_service.ocr_model : 'Needs setup'}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Vector Store */}
            <div className="card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="h-5 w-5 text-slate-900" />
                  <h3 className="text-base font-bold text-slate-900">Document search</h3>
                </div>
                <StatusBadge
                  value={(vectorStats || health.vector_store).connected ? 'Available' : 'Unavailable'}
                  variant="neutral"
                />
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="font-semibold text-slate-600">Claim document sections</dt>
                  <dd className="font-bold text-slate-900">
                    {(vectorStats || health.vector_store).claim_documents_chunks}
                  </dd>
                </div>
                <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="font-semibold text-slate-600">Reference document sections</dt>
                  <dd className="font-bold text-slate-900">
                    {(vectorStats || health.vector_store).knowledge_base_chunks}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Account details */}
          <div className="card p-5">
            <div className="flex items-center gap-2 mb-3">
              <ShieldCheck className="h-5 w-5 text-slate-900" />
              <h3 className="text-base font-bold text-slate-900">Your account</h3>
            </div>
            <div className="grid gap-3 text-xs sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="font-bold text-slate-900">User</p>
                <p className="mt-1 font-bold text-slate-900">{user?.full_name}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="font-bold text-slate-900">Email</p>
                <p className="mt-1 font-semibold text-slate-900">{user?.email}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="font-bold text-slate-900">Role</p>
                <p className="mt-1 font-semibold text-slate-900">{formatLabel(user?.role)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="font-bold text-slate-900">Security</p>
                <p className="mt-1 font-semibold text-slate-900">Protected</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
