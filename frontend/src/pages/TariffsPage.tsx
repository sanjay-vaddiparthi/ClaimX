import React, { useEffect, useState } from 'react';
import { IndianRupee, Plus, RefreshCw, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage, referenceApi } from '../services/api';
import type { TariffBenchmark } from '../types/api';
import { formatINR, formatLabel } from '../utils/format';

export const TariffsPage: React.FC = () => {
  const { user } = useAuth();
  const [tariffs, setTariffs] = useState<TariffBenchmark[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    item_code: '',
    item_name: '',
    category: 'surgery',
    keywords: '',
    standard_rate: '10000',
    max_allowed_rate: '15000',
    unit: 'per_procedure',
    city_tier: 'Tier-1',
  });

  const loadTariffs = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await referenceApi.listTariffs();
      setTariffs(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTariffs();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await referenceApi.createTariff({
        item_code: form.item_code.trim().toUpperCase(),
        item_name: form.item_name.trim(),
        category: form.category,
        keywords: form.keywords.split(',').map((s) => s.trim()).filter(Boolean),
        standard_rate: Number(form.standard_rate),
        max_allowed_rate: Number(form.max_allowed_rate),
        unit: form.unit.trim(),
        city_tier: form.city_tier,
      });
      setShowForm(false);
      setForm((p) => ({ ...p, item_code: '', item_name: '', keywords: '' }));
      await loadTariffs();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Common hospital rates"
        subtitle="Maintain reference prices used to highlight charges that may need a closer look."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Reference information' },
          { label: 'Hospital rates' },
        ]}
        actions={
          <>
            <button type="button" onClick={loadTariffs} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {user?.role === 'ADMIN' && (
              <button type="button" onClick={() => setShowForm((s) => !s)} className="btn-primary">
                {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {showForm ? 'Close form' : 'Add hospital rate'}
              </button>
            )}
          </>
        }
      />

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      {showForm && user?.role === 'ADMIN' && (
        <form onSubmit={handleCreate} className="card mb-6 space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">Add a reference rate</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label-field">Reference code *</label>
              <input
                required
                minLength={2}
                placeholder="TRF-SURG-HERNIA"
                value={form.item_code}
                onChange={(e) => setForm({ ...form, item_code: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-field">Hospital service or item *</label>
              <input
                required
                placeholder="Laparoscopic Hernia Repair Package"
                value={form.item_name}
                onChange={(e) => setForm({ ...form, item_name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Type</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="input-field"
              >
                <option value="room_rent">Room</option>
                <option value="icu">ICU</option>
                <option value="surgery">Surgery</option>
                <option value="diagnostics">Tests and scans</option>
                <option value="pharmacy">Pharmacy</option>
                <option value="consultation">Consultation</option>
                <option value="consumables">Medical supplies</option>
              </select>
            </div>
            <div>
              <label className="label-field">Usual rate (INR)</label>
              <input
                type="number"
                min={0}
                value={form.standard_rate}
                onChange={(e) => setForm({ ...form, standard_rate: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Upper reference rate (INR)</label>
              <input
                type="number"
                min={0}
                value={form.max_allowed_rate}
                onChange={(e) => setForm({ ...form, max_allowed_rate: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Rate applies per</label>
              <input
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="day, procedure, or hospital stay"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">City group</label>
              <select
                value={form.city_tier}
                onChange={(e) => setForm({ ...form, city_tier: e.target.value })}
                className="input-field"
              >
                <option value="Tier-1">Tier-1</option>
                <option value="Tier-2">Tier-2</option>
                <option value="Tier-3">Tier-3</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="label-field">Related terms (comma-separated)</label>
              <input
                placeholder="hernia, hernioplasty, mesh repair"
                value={form.keywords}
                onChange={(e) => setForm({ ...form, keywords: e.target.value })}
                className="input-field"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Saving…' : 'Save rate'}
            </button>
          </div>
        </form>
      )}

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#2563EB]/15 px-5 py-4">
          <div className="flex items-center gap-2">
            <IndianRupee className="h-5 w-5 text-slate-900" />
            <h2 className="text-base font-bold text-slate-900">
              Current reference rates ({tariffs.length} items)
            </h2>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-blue-50 text-xs font-bold uppercase tracking-wider text-slate-700">
              <tr>
                <th className="px-5 py-3">Reference code</th>
                <th className="px-5 py-3">Service or item</th>
                <th className="px-5 py-3">Type</th>
                <th className="px-5 py-3">Rate applies per · City</th>
                <th className="px-5 py-3 text-right">Usual rate</th>
                <th className="px-5 py-3 text-right">Upper reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2563EB]/10">
              {tariffs.map((t) => (
                <tr key={t.id} className="transition-colors hover:bg-blue-50">
                  <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-900">{t.item_code}</td>
                  <td className="px-5 py-3.5">
                    <p className="font-bold text-slate-900">{t.item_name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-600">{t.keywords.join(', ')}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge value={t.category} variant="owner" />
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-700">
                    {formatLabel(t.unit)} · {t.city_tier}
                  </td>
                  <td className="px-5 py-3.5 text-right font-semibold text-slate-900">
                    {formatINR(t.standard_rate)}
                  </td>
                  <td className="px-5 py-3.5 text-right font-extrabold text-slate-900">
                    {formatINR(t.max_allowed_rate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
