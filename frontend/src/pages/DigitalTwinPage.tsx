import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, FlaskConical, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { claimsApi, extractErrorMessage } from '../services/api';
import type { ClaimDetail, DigitalTwinResponse } from '../types/api';
import { formatINR, formatLabel } from '../utils/format';

const DOCUMENT_OPTIONS = [
  { value: 'BILL', label: 'Hospital bill' },
  { value: 'DISCHARGE_SUMMARY', label: 'Discharge summary' },
  { value: 'PRESCRIPTION', label: 'Prescription' },
  { value: 'LAB_REPORT', label: 'Investigation report' },
  { value: 'POLICY', label: 'Insurance policy' },
] as const;

export const DigitalTwinPage: React.FC = () => {
  const { claimNumber = '' } = useParams();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [preview, setPreview] = useState<DigitalTwinResponse | null>(null);
  const [documents, setDocuments] = useState<string[]>([]);
  const [roomCategory, setRoomCategory] = useState('');
  const [anomalyIndices, setAnomalyIndices] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadClaim = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await claimsApi.getDetail(claimNumber);
      setClaim(data);
      setPreview(await claimsApi.simulate(claimNumber, {
        uploaded_document_types: [],
        reconciled_anomaly_indices: [],
      }));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClaim();
  }, [claimNumber]);

  const runSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimulating(true);
    setError(null);
    try {
      setPreview(await claimsApi.simulate(claimNumber, {
        uploaded_document_types: documents as Array<
          'BILL' | 'DISCHARGE_SUMMARY' | 'PRESCRIPTION' | 'LAB_REPORT' | 'POLICY'
        >,
        corrected_room_category: roomCategory
          ? roomCategory as 'GENERAL' | 'SHARED' | 'PRIVATE' | 'DELUXE' | 'ICU'
          : null,
        reconciled_anomaly_indices: anomalyIndices,
      }));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSimulating(false);
    }
  };

  const toggleValue = (values: string[], value: string, update: (next: string[]) => void) => {
    update(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  };

  const duplicateAnomalies = (claim?.billing_audit.anomalies || [])
    .map((anomaly, index) => ({ anomaly, index }))
    .filter(({ anomaly }) => anomaly.type === 'DUPLICATE_LINE_ITEM');

  return (
    <div>
      <PageHeader
        title="Preview claim changes"
        subtitle={`Try possible corrections for ${claimNumber} without changing the actual claim.`}
        breadcrumbs={[
          { label: 'Claims', to: '/claims' },
          { label: claimNumber, to: `/claims/${claimNumber}` },
          { label: 'Preview changes' },
        ]}
        actions={
          <>
            <Link to={`/claims/${claimNumber}`} className="btn-secondary">
              <ArrowLeft className="h-4 w-4" />
              Back to claim
            </Link>
            <button type="button" onClick={loadClaim} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </>
        }
      />

      <div className="mb-6 flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        <p>
          This is only a preview. Nothing is saved or uploaded, and the result does not promise approval.
          An insurance reviewer makes the final decision.
        </p>
      </div>

      {error && <div role="alert" className="mb-5 rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
      {loading && <div className="card p-6 text-sm text-slate-600">Loading claim checks…</div>}

      {claim && (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.6fr)]">
          <form onSubmit={runSimulation} className="card space-y-5 p-5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">Try a change</h2>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-800">Try adding a missing document</legend>
              <div className="space-y-2">
                {DOCUMENT_OPTIONS.map((option) => (
                  <label key={option.value} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={documents.includes(option.value)}
                      onChange={() => toggleValue(documents, option.value, setDocuments)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">This will not upload a file or change the claim.</p>
            </fieldset>

            <div>
              <label htmlFor="room-category" className="mb-2 block text-sm font-medium text-slate-800">
                Change the hospital room type
              </label>
              <select
                id="room-category"
                value={roomCategory}
                onChange={(e) => setRoomCategory(e.target.value)}
                className="input-field"
              >
                <option value="">No change</option>
                {['GENERAL', 'SHARED', 'PRIVATE', 'DELUXE', 'ICU'].map((value) => (
                  <option key={value} value={value}>{formatLabel(value)}</option>
                ))}
              </select>
              <p className="mt-2 text-xs text-slate-500">A room-charge concern remains until the rate is checked against the policy.</p>
            </div>

            {duplicateAnomalies.length > 0 && (
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-slate-800">Mark a possible duplicate charge as corrected</legend>
                <div className="space-y-2">
                  {duplicateAnomalies.map(({ anomaly, index }) => (
                    <label key={index} className="flex items-start gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={anomalyIndices.includes(index)}
                        onChange={() => toggleValue(
                          anomalyIndices.map(String),
                          String(index),
                          (next) => setAnomalyIndices(next.map(Number))
                        )}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>
                        {anomaly.item || 'Duplicate bill item'}
                        {anomaly.deduction ? ` · ${formatINR(anomaly.deduction)}` : ''}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <button type="submit" disabled={simulating} className="btn-primary w-full">
              <FlaskConical className="h-4 w-4" />
              {simulating ? 'Updating preview…' : 'Show preview'}
            </button>
          </form>

          <div className="space-y-5">
            {preview && (
              <>
                <p className="text-sm text-slate-600">{preview.disclaimer}</p>
                <div className="grid gap-4 md:grid-cols-2">
                  <ReadinessCard
                    title="Current claim"
                    score={preview.original_readiness_score}
                    issues={preview.original_issues}
                  />
                  <ReadinessCard
                    title="After your changes"
                    score={preview.simulated_readiness_score}
                    issues={preview.simulated_issues}
                  />
                </div>
                <div className="card grid gap-4 p-5 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-slate-600">Estimated coverage now</p>
                    <p className="mt-1 text-lg font-semibold text-slate-900">{formatINR(preview.original_eligible_amount)}</p>
                    <p className="mt-2 text-xs font-medium text-slate-600">Estimated amount you may owe</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">{formatINR(preview.original_patient_payable_amount)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-600">Estimated coverage after changes</p>
                    <p className="mt-1 text-lg font-semibold text-slate-900">{formatINR(preview.simulated_eligible_amount)}</p>
                    <p className="mt-2 text-xs font-medium text-slate-600">Estimated amount you may owe after changes</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">{formatINR(preview.simulated_patient_payable_amount)}</p>
                  </div>
                </div>
                <div className="card p-5">
                  <h2 className="mb-3 text-sm font-semibold text-slate-900">Changes you tried</h2>
                  {preview.applied_changes.length ? (
                    <ul className="list-disc space-y-1 pl-5 text-sm text-slate-900">
                      {preview.applied_changes.map((change) => <li key={change}>{change}</li>)}
                    </ul>
                  ) : (
                    <p className="text-sm text-slate-600">Choose one or more corrections to compare a preview.</p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const ReadinessCard: React.FC<{ title: string; score: number; issues: string[] }> = ({
  title,
  score,
  issues,
}) => (
  <section className="card p-5">
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      <span className="text-2xl font-semibold tabular-nums text-slate-900">{score}%</span>
    </div>
    <p className="mt-1 text-xs text-slate-600">A simple comparison of open issues, not an approval estimate.</p>
    <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-slate-600">
      Still needs attention ({issues.length})
    </h3>
    {issues.length ? (
      <ul className="mt-2 space-y-2 text-sm text-slate-900">
        {issues.map((issue) => <li key={issue} className="rounded-lg bg-[#FFFFFF] p-2.5">{issue}</li>)}
      </ul>
    ) : (
      <p className="mt-2 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-slate-700">
        No issues are listed here. An insurance reviewer still makes the final decision.
      </p>
    )}
  </section>
);
