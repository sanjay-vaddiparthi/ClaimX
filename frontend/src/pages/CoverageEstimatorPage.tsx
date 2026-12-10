import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  FileCheck2,
  IndianRupee,
  ShieldCheck,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { estimatorApi, extractErrorMessage, referenceApi } from '../services/api';
import type { CoverageEstimateResponse, HospitalOption, PolicyTemplate } from '../types/api';
import { formatINR, formatLabel } from '../utils/format';

const ROOM_OPTIONS = [
  { value: 'general_ward', label: 'General ward (~INR 2,500/day)' },
  { value: 'semi_private', label: 'Semi-private (~INR 4,500/day)' },
  { value: 'single_private', label: 'Single private (~INR 7,500/day)' },
  { value: 'deluxe_suite', label: 'Deluxe suite (~INR 14,000/day)' },
];

export const CoverageEstimatorPage: React.FC = () => {
  const navigate = useNavigate();
  const [policies, setPolicies] = useState<PolicyTemplate[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CoverageEstimateResponse | null>(null);

  const [form, setForm] = useState({
    policy_number: '',
    hospital_name: '',
    hospital_id: '',
    primary_diagnosis: '',
    icd_code: '',
    procedures: '',
    room_category: 'single_private',
    daily_room_rate: '',
    estimated_los_days: '',
    estimated_icu_days: '0',
    estimated_total_amount: '',
    estimated_consumables_amount: '0',
  });

  useEffect(() => {
    referenceApi.listPolicies().then((list) => {
      setPolicies(list);
      if (list.length > 0) {
        setForm((prev) => ({ ...prev, policy_number: prev.policy_number || list[0].policy_number }));
      }
    }).catch(() => {});
    referenceApi.listHospitals().then((list) => {
      setHospitals(list);
      if (list.length > 0) {
        setForm((prev) => ({
          ...prev,
          hospital_name: prev.hospital_name || list[0].hospital_name,
          hospital_id: prev.hospital_id || list[0].hospital_id || '',
        }));
      }
    }).catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const procedures = form.procedures
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const data = await estimatorApi.estimate({
        policy_number: form.policy_number.trim(),
        hospital_name: form.hospital_name || undefined,
        hospital_id: form.hospital_id || undefined,
        primary_diagnosis: form.primary_diagnosis.trim(),
        icd_code: form.icd_code.trim() || undefined,
        procedures,
        room_category: form.room_category,
        daily_room_rate: form.daily_room_rate ? Number(form.daily_room_rate) : undefined,
        estimated_los_days: form.estimated_los_days ? Number(form.estimated_los_days) : undefined,
        estimated_icu_days: Number(form.estimated_icu_days || 0),
        estimated_total_amount: form.estimated_total_amount ? Number(form.estimated_total_amount) : undefined,
        estimated_consumables_amount: Number(form.estimated_consumables_amount || 0),
      });
      setResult(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCreateClaimFromEstimate = () => {
    navigate('/claims/new', {
      state: {
        prefill: {
          policy_number: form.policy_number,
          hospital_name: form.hospital_name,
          hospital_id: form.hospital_id,
          primary_diagnosis: form.primary_diagnosis,
          icd_code: form.icd_code,
          procedures: form.procedures,
          icu_days: form.estimated_icu_days,
          claimed_amount: String(result?.estimated_total_cost ?? form.estimated_total_amount ?? ''),
        },
      },
    });
  };

  return (
    <div>
      <PageHeader
        title="Pre-submission cost & coverage estimator"
        subtitle="Check expected policy coverage, room-rent deductions, out-of-pocket costs, and required documents before admitting or filing a claim."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Coverage estimator' }]}
      />

      {error && (
        <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Form (5 cols) */}
        <form onSubmit={handleSubmit} className="card space-y-4 p-5 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <Calculator className="h-5 w-5 text-brand-ink" />
            <h2 className="text-base font-bold text-slate-900">Planned admission details</h2>
          </div>

          <div>
            <label className="label-field">Policy *</label>
            {policies.length > 0 ? (
              <select
                value={form.policy_number}
                onChange={(e) => setForm({ ...form, policy_number: e.target.value })}
                className="input-field"
                required
              >
                {policies.map((p) => (
                  <option key={p.id} value={p.policy_number}>
                    {p.policy_number} — {p.insurer_name} ({p.plan_name})
                  </option>
                ))}
              </select>
            ) : (
              <input
                required
                placeholder="POL-STAR-2026-001"
                className="input-field"
                value={form.policy_number}
                onChange={(e) => setForm({ ...form, policy_number: e.target.value })}
              />
            )}
          </div>

          <div>
            <label className="label-field">Hospital</label>
            <select
              value={form.hospital_name}
              onChange={(e) => {
                const match = hospitals.find((h) => h.hospital_name === e.target.value);
                setForm({
                  ...form,
                  hospital_name: e.target.value,
                  hospital_id: match?.hospital_id || '',
                });
              }}
              className="input-field"
            >
              <option value="">Select hospital (optional)</option>
              {hospitals.map((h) => (
                <option key={h.hospital_name} value={h.hospital_name}>
                  {h.hospital_name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="label-field">Primary diagnosis *</label>
              <input
                required
                placeholder="Acute Appendicitis"
                className="input-field"
                value={form.primary_diagnosis}
                onChange={(e) => setForm({ ...form, primary_diagnosis: e.target.value })}
              />
            </div>
            <div>
              <label className="label-field">ICD code</label>
              <input
                placeholder="K35.8"
                className="input-field"
                value={form.icd_code}
                onChange={(e) => setForm({ ...form, icd_code: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="label-field">Planned procedures (comma-separated)</label>
            <input
              placeholder="Laparoscopic Appendectomy"
              className="input-field"
              value={form.procedures}
              onChange={(e) => setForm({ ...form, procedures: e.target.value })}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field">Room category</label>
              <select
                value={form.room_category}
                onChange={(e) => setForm({ ...form, room_category: e.target.value })}
                className="input-field"
              >
                {ROOM_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-field">Daily room rate (INR)</label>
              <input
                type="number"
                min={0}
                placeholder="Auto from tariff"
                className="input-field"
                value={form.daily_room_rate}
                onChange={(e) => setForm({ ...form, daily_room_rate: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field">Planned stay (days)</label>
              <input
                type="number"
                min={1}
                placeholder="Auto from guideline"
                className="input-field"
                value={form.estimated_los_days}
                onChange={(e) => setForm({ ...form, estimated_los_days: e.target.value })}
              />
            </div>
            <div>
              <label className="label-field">Planned ICU days</label>
              <input
                type="number"
                min={0}
                className="input-field"
                value={form.estimated_icu_days}
                onChange={(e) => setForm({ ...form, estimated_icu_days: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field">Estimated total bill (INR)</label>
              <input
                type="number"
                min={0}
                placeholder="Auto from tariffs"
                className="input-field"
                value={form.estimated_total_amount}
                onChange={(e) => setForm({ ...form, estimated_total_amount: e.target.value })}
              />
            </div>
            <div>
              <label className="label-field">Est. consumables (INR)</label>
              <input
                type="number"
                min={0}
                className="input-field"
                value={form.estimated_consumables_amount}
                onChange={(e) => setForm({ ...form, estimated_consumables_amount: e.target.value })}
              />
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full justify-center">
            <IndianRupee className="h-4 w-4" />
            {loading ? 'Estimating coverage…' : 'Estimate coverage & out-of-pocket'}
          </button>
        </form>

        {/* Results (7 cols) */}
        <div className="space-y-6 lg:col-span-7">
          {!result ? (
            <div className="card flex h-full min-h-[340px] flex-col items-center justify-center p-8 text-center">
              <ShieldCheck className="h-10 w-10 text-brand-ink" />
              <h2 className="mt-3 text-base font-bold text-slate-900">Instant pre-admission coverage check</h2>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-600">
                Uses your active policy caps, waiting periods, network hospital list, clinical LOS guidelines, and tariff benchmarks without creating a claim.
              </p>
            </div>
          ) : (
            <>
              {/* Verdict Banner */}
              <div
                className={`card flex flex-wrap items-center justify-between gap-4 p-5 ${
                  result.coverage_verdict === 'LIKELY_COVERED'
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : result.coverage_verdict === 'LIKELY_EXCLUDED' || result.coverage_verdict === 'POLICY_UNVERIFIED'
                      ? 'border-rose-300 bg-rose-50/70'
                      : 'border-amber-300 bg-amber-50/70'
                }`}
              >
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    {result.insurer_name ? `${result.insurer_name} — ${result.plan_name}` : result.policy_number}
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-slate-900">
                    {formatLabel(result.coverage_verdict)}
                  </p>
                  <p className="mt-1 text-xs text-slate-700">{result.disclaimer}</p>
                </div>
                <button type="button" onClick={handleCreateClaimFromEstimate} className="btn-primary shrink-0">
                  Start claim
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {/* Financial Cards */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="card p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Estimated total bill</p>
                  <p className="mt-1.5 text-2xl font-extrabold text-slate-900">{formatINR(result.estimated_total_cost)}</p>
                  <p className="mt-1 text-[11px] text-slate-600">
                    {result.estimated_los_days}d stay · Room {formatINR(result.daily_room_rate)}/day
                  </p>
                </div>
                <div className="card bg-[#1E405F] p-4 text-white">
                  <p className="text-xs font-bold uppercase tracking-wider">Estimated covered</p>
                  <p className="mt-1.5 text-2xl font-extrabold">{formatINR(result.estimated_covered_amount)}</p>
                  <p className="mt-1 text-[11px] text-sky-100">
                    Balance: {formatINR(result.available_balance)}
                  </p>
                </div>
                <div className="card bg-[#1E405F] p-4 text-white">
                  <p className="text-xs font-bold uppercase tracking-wider">Est. out-of-pocket</p>
                  <p className="mt-1.5 text-2xl font-extrabold">{formatINR(result.estimated_patient_payable)}</p>
                  <p className="mt-1 text-[11px] text-sky-100">
                    Co-pay: {result.copay_pct}% · Prop. ratio: {Math.round(result.proportionate_deduction_ratio * 100)}%
                  </p>
                </div>
              </div>

              {/* Deduction Breakdown */}
              <div className="card p-5">
                <h3 className="mb-3 text-sm font-bold text-slate-900">Itemized estimated deductions</h3>
                {result.deduction_breakdown.length === 0 ? (
                  <p className="flex items-center gap-2 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" />
                    No rule-based deductions triggered for these planned parameters.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {result.deduction_breakdown.map((item, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            {item.label} {item.clause_id ? `(${item.clause_id})` : ''}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600">{item.explanation}</p>
                        </div>
                        <span className="shrink-0 text-xs font-extrabold text-rose-700">
                          -{formatINR(item.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Required Documents & Clinical Notes */}
              <div className="grid gap-6 md:grid-cols-2">
                <div className="card p-5">
                  <div className="mb-2 flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-brand-ink" />
                    <h3 className="text-sm font-bold text-slate-900">Documents you will need</h3>
                  </div>
                  <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                    {result.required_documents.map((doc) => (
                      <li key={doc}>{doc}</li>
                    ))}
                  </ul>
                </div>

                <div className="card p-5">
                  <div className="mb-2 flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                    <h3 className="text-sm font-bold text-slate-900">Clinical &amp; policy notes</h3>
                  </div>
                  <p className="text-xs font-semibold text-slate-800">
                    {result.guideline_matched
                      ? `${result.guideline_condition} · Expected stay: ${result.expected_los_range}`
                      : 'No exact clinical guideline match'}
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-700">
                    {result.clinical_notes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                    {result.coverage_checks
                      .filter((chk) => chk.status !== 'COVERED')
                      .map((chk, idx) => (
                        <li key={`chk-${idx}`}>{chk.check_name}: {chk.reasoning}</li>
                      ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
