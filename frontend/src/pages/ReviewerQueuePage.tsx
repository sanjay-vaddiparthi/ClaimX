import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ClipboardCheck, Clock, RefreshCw } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { extractErrorMessage, reviewerApi } from '../services/api';
import type { ReviewerQueueItem } from '../types/api';
import { formatDateTime, formatINR, formatPercent } from '../utils/format';

export const ReviewerQueuePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const includeAllOpen = searchParams.get('include_all_open') === 'true';

  const [items, setItems] = useState<ReviewerQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await reviewerApi.getQueue(includeAllOpen);
      setItems(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueue();
  }, [includeAllOpen]);

  const toggleAllOpen = () => {
    setSearchParams(includeAllOpen ? {} : { include_all_open: 'true' });
  };

  return (
    <div>
      <PageHeader
        title="Claims to review"
        subtitle="Review claims with policy questions, unusual charges, or missing information. AI findings are suggestions."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'To review' },
        ]}
        actions={
          <>
            <button
              type="button"
              onClick={toggleAllOpen}
              className={includeAllOpen ? 'btn-navy' : 'btn-secondary'}
            >
              {includeAllOpen ? 'Showing all open claims' : 'Show all open claims'}
            </button>
            <button type="button" onClick={loadQueue} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </>
        }
      />

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      <div className="space-y-4">
        {items.map((item) => (
          <div key={item.claim_id} className="card p-5 transition-all hover:border-[#1E405F]">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/reviewer/claims/${item.claim_number}`}
                    className="font-mono text-sm font-extrabold text-slate-900 hover:underline"
                  >
                    {item.claim_number}
                  </Link>
                  <StatusBadge value={item.stage} variant="stage" />
                  <StatusBadge value={item.priority} variant="priority" />
                  <StatusBadge value={item.overall_decision} variant="decision" />
                </div>

                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {item.patient_name}{' '}
                    <span className="font-normal text-slate-600">
                      — {item.primary_diagnosis || 'Diagnosis pending'}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-900">{item.hospital_name || 'Hospital not specified'}</p>
                </div>

                <p className="text-xs font-medium text-slate-700">
                  <strong>Next step:</strong> {item.pending_action}
                </p>

                {item.ambiguity_reasons.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-800" />
                      Items to check ({item.ambiguity_reasons.length})
                    </p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-700">
                      {item.ambiguity_reasons.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 flex-col items-start gap-3 lg:items-end">
                <div className="grid grid-cols-2 gap-3 text-xs lg:text-right">
                  <div>
                    <p className="text-slate-600">Requested</p>
                    <p className="text-sm font-extrabold text-slate-900">{formatINR(item.claimed_amount)}</p>
                  </div>
                  <div>
                    <p className="text-slate-600">Estimated coverage</p>
                    <p className="text-sm font-extrabold text-slate-900">{formatINR(item.eligible_amount)}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                  <span>Assessment confidence: <strong>{formatPercent(item.confidence_score)}</strong></span>
                  <span>Documents: <strong>{formatPercent(item.completeness_score)}</strong></span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-900" />
                    Due: {formatDateTime(item.sla_deadline)}
                    {item.sla_deadline && new Date(item.sla_deadline).getTime() < Date.now() && (
                      <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        Overdue
                      </span>
                    )}
                  </span>
                </div>

                <div className="flex gap-2">
                  <Link to={`/claims/${item.claim_number}`} className="btn-secondary py-2 text-xs">
                    Open claim
                  </Link>
                  <Link to={`/reviewer/claims/${item.claim_number}`} className="btn-primary py-2 text-xs">
                    <ClipboardCheck className="h-4 w-4" />
                    Review claim
                  </Link>
                </div>
              </div>
            </div>
          </div>
        ))}

        {!loading && items.length === 0 && (
          <div className="card p-10 text-center">
            <ClipboardCheck className="mx-auto h-10 w-10 text-slate-900" />
            <p className="mt-3 text-base font-bold text-slate-900">Nothing needs review right now</p>
            <p className="mt-1 text-xs text-slate-600">
              No claims are waiting for review. Choose &ldquo;Show all open claims&rdquo; to see other active cases.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
