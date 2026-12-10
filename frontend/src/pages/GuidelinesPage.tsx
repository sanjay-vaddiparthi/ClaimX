import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Stethoscope, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { SpeakAloud } from '../components/SpeakAloud';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage, referenceApi } from '../services/api';
import type { ClinicalGuideline } from '../types/api';

export const GuidelinesPage: React.FC = () => {
  const { user } = useAuth();
  const [guidelines, setGuidelines] = useState<ClinicalGuideline[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    condition_code: '',
    condition_name: '',
    keywords: '',
    expected_los_min_days: '2',
    expected_los_typical_days: '3',
    expected_los_max_days: '5',
    max_icu_days: '1',
    inpatient_necessity_criteria: '',
    required_evidence: '',
    guideline_source: 'ICMR Standard Treatment Guidelines',
    guideline_clause: 'STG-CUSTOM',
    notes: '',
  });

  const loadGuidelines = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await referenceApi.listGuidelines();
      setGuidelines(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGuidelines();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await referenceApi.createGuideline({
        condition_code: form.condition_code.trim().toUpperCase(),
        condition_name: form.condition_name.trim(),
        keywords: form.keywords.split(',').map((s) => s.trim()).filter(Boolean),
        expected_los_min_days: Number(form.expected_los_min_days),
        expected_los_typical_days: Number(form.expected_los_typical_days),
        expected_los_max_days: Number(form.expected_los_max_days),
        max_icu_days: Number(form.max_icu_days),
        inpatient_necessity_criteria: form.inpatient_necessity_criteria
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        required_evidence: form.required_evidence.split(',').map((s) => s.trim()).filter(Boolean),
        guideline_source: form.guideline_source.trim(),
        guideline_clause: form.guideline_clause.trim(),
        notes: form.notes.trim(),
      });
      setShowForm(false);
      setForm((p) => ({
        ...p,
        condition_code: '',
        condition_name: '',
        keywords: '',
        inpatient_necessity_criteria: '',
        required_evidence: '',
        notes: '',
      }));
      await loadGuidelines();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Care guidelines"
        subtitle="Usual hospital stays, intensive-care limits, and information that supports treatment."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Reference information' },
          { label: 'Care guidelines' },
        ]}
        actions={
          <>
            <button type="button" onClick={loadGuidelines} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {user?.role === 'ADMIN' && (
              <button type="button" onClick={() => setShowForm((s) => !s)} className="btn-primary">
                {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {showForm ? 'Close form' : 'Add care guideline'}
              </button>
            )}
          </>
        }
      />

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}
      {user?.role === 'ADMIN' && (
        <p className="mb-4 text-xs text-slate-600">
          Guidelines can be added and viewed. Editing and deletion require API support that is not currently available.
        </p>
      )}

      {showForm && user?.role === 'ADMIN' && (
        <form onSubmit={handleCreate} className="card mb-6 space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">Add care guidance</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label-field">Diagnosis code *</label>
              <input
                required
                minLength={2}
                placeholder="N20"
                value={form.condition_code}
                onChange={(e) => setForm({ ...form, condition_code: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-field">Condition name *</label>
              <input
                required
                placeholder="Renal Calculi / Ureteroscopy"
                value={form.condition_name}
                onChange={(e) => setForm({ ...form, condition_name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Guideline reference</label>
              <input
                value={form.guideline_clause}
                onChange={(e) => setForm({ ...form, guideline_clause: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Shortest usual hospital stay (days)</label>
              <input
                type="number"
                min={0}
                value={form.expected_los_min_days}
                onChange={(e) => setForm({ ...form, expected_los_min_days: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Typical hospital stay (days)</label>
              <input
                type="number"
                min={0}
                value={form.expected_los_typical_days}
                onChange={(e) => setForm({ ...form, expected_los_typical_days: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Longest expected hospital stay (days)</label>
              <input
                type="number"
                min={0}
                value={form.expected_los_max_days}
                onChange={(e) => setForm({ ...form, expected_los_max_days: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Longest expected intensive-care stay (days)</label>
              <input
                type="number"
                min={0}
                value={form.max_icu_days}
                onChange={(e) => setForm({ ...form, max_icu_days: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-field">Related terms (comma-separated)</label>
              <input
                placeholder="kidney stone, ureteroscopy, calculi"
                value={form.keywords}
                onChange={(e) => setForm({ ...form, keywords: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-field">Supporting documents or test results</label>
              <input
                placeholder="CT KUB, Urine Culture, Operative Notes"
                value={form.required_evidence}
                onChange={(e) => setForm({ ...form, required_evidence: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-field">Reasons for hospital admission (one per line)</label>
              <textarea
                rows={3}
                value={form.inpatient_necessity_criteria}
                onChange={(e) => setForm({ ...form, inpatient_necessity_criteria: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-field">Guideline Source & Notes</label>
              <input
                value={form.guideline_source}
                onChange={(e) => setForm({ ...form, guideline_source: e.target.value })}
                className="input-field mb-2"
              />
              <textarea
                rows={2}
                placeholder="Additional clinical guidance…"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="input-field"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Saving…' : 'Save care guidance'}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {guidelines.map((g) => (
          <div key={g.id} className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E405F] font-mono text-xs font-extrabold text-[#FFFFFF]">
                  {g.condition_code}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">{g.condition_name}</h3>
                  <p className="text-xs text-slate-900">
                    {g.guideline_source} · <span className="font-mono font-bold">{g.guideline_clause}</span>
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <SpeakAloud
                  text={[
                    g.condition_name,
                    g.guideline_source,
                    g.guideline_clause,
                    ...g.inpatient_necessity_criteria,
                    ...g.required_evidence,
                    g.notes,
                  ].filter(Boolean).join('. ')}
                />
                <Stethoscope className="h-5 w-5 text-slate-900" />
              </div>
            </div>

            <div className="mt-4 grid grid-cols-4 gap-2 text-center text-xs">
              <div className="rounded-lg bg-slate-50 p-2">
                <p className="text-slate-600">Shortest stay</p>
                <p className="font-extrabold text-slate-900">{g.expected_los_min_days}d</p>
              </div>
              <div className="rounded-lg border border-blue-100 bg-blue-50 p-2">
                <p className="text-slate-600">Typical</p>
                <p className="font-extrabold text-slate-900">{g.expected_los_typical_days}d</p>
              </div>
              <div className="rounded-lg bg-[#1E405F] p-2 text-[#FFFFFF]">
                <p className="text-[#FFFFFF]">Longest stay</p>
                <p className="font-extrabold">{g.expected_los_max_days}d</p>
              </div>
              <div className="rounded-lg bg-[#1E405F] p-2 text-[#FFFFFF]">
                <p className="text-[#FFFFFF]">Intensive care</p>
                <p className="font-extrabold">{g.max_icu_days}d</p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div>
                <p className="font-bold text-slate-900">Supporting documents or test results:</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {g.required_evidence.map((ev) => (
                    <span key={ev} className="rounded-md bg-[#FFFFFF] px-2 py-0.5 font-semibold text-slate-900">
                      {ev}
                    </span>
                  ))}
                </div>
              </div>
              {g.inpatient_necessity_criteria.length > 0 && (
                <div>
                  <p className="font-bold text-slate-900">Reasons for hospital admission:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-700">
                    {g.inpatient_necessity_criteria.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
              {g.notes && <p className="text-slate-600 italic">{g.notes}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
