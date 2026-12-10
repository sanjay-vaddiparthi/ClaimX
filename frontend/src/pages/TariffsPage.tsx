import React, { useEffect, useState } from 'react';
import { IndianRupee, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ActionMenu } from '../components/ActionMenu';
import { ConfirmDialog } from '../components/ConfirmDialog';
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
  const [editingTariff, setEditingTariff] = useState<TariffBenchmark | null>(null);
  const [actingTariffId, setActingTariffId] = useState<string | null>(null);
  const [pendingDeleteTariff, setPendingDeleteTariff] = useState<TariffBenchmark | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const handleEdit = (tariff: TariffBenchmark) => {
    setEditingTariff(tariff);
    setForm({
      item_code: tariff.item_code,
      item_name: tariff.item_name,
      category: tariff.category,
      keywords: tariff.keywords.join(', '),
      standard_rate: String(tariff.standard_rate),
      max_allowed_rate: String(tariff.max_allowed_rate),
      unit: tariff.unit,
      city_tier: tariff.city_tier,
    });
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingTariff(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const standardRate = Number(form.standard_rate);
      const maxAllowedRate = Number(form.max_allowed_rate);
      if (!Number.isFinite(standardRate) || !Number.isFinite(maxAllowedRate) ||
          standardRate < 0 || maxAllowedRate < standardRate) {
        setError('Rates must be non-negative, and the upper reference rate must be at least the usual rate.');
        return;
      }
      const payload = {
        item_code: form.item_code.trim().toUpperCase(),
        item_name: form.item_name.trim(),
        category: form.category,
        keywords: form.keywords.split(',').map((s) => s.trim()).filter(Boolean),
        standard_rate: standardRate,
        max_allowed_rate: maxAllowedRate,
        unit: form.unit.trim(),
        city_tier: form.city_tier,
      };
      if (editingTariff) {
        await referenceApi.updateTariff(editingTariff.id, payload);
        setNotice(`${form.item_code} was updated.`);
      } else {
        await referenceApi.createTariff(payload);
        setNotice(`${form.item_code} was created.`);
      }
      setShowForm(false);
      setEditingTariff(null);
      setForm((p) => ({ ...p, item_code: '', item_name: '', keywords: '' }));
      await loadTariffs();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (tariff: TariffBenchmark) => {
    setPendingDeleteTariff(tariff);
  };

  const confirmDeleteTariff = async () => {
    if (!pendingDeleteTariff) return;
    const tariff = pendingDeleteTariff;
    setActingTariffId(tariff.id);
    setError(null);
    setNotice(null);
    try {
      await referenceApi.deleteTariff(tariff.id);
      setTariffs((previous) => previous.filter((entry) => entry.id !== tariff.id));
      setNotice(`Hospital rate ${tariff.item_code} was deleted.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setActingTariffId(null);
      setPendingDeleteTariff(null);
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
      {notice && <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800">{notice}</div>}

      {showForm && user?.role === 'ADMIN' && (
        <form onSubmit={handleSave} className="card mb-6 space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">
            {editingTariff ? `Update rate ${editingTariff.item_code}` : 'Add a reference rate'}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label-field">Reference code *</label>
              <input
                required
                minLength={2}
                placeholder="TRF-SURG-HERNIA"
                readOnly={!!editingTariff}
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
            <button type="button" onClick={closeForm} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Saving…' : editingTariff ? 'Update rate' : 'Save rate'}
            </button>
          </div>
        </form>
      )}

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#1E405F]/15 px-5 py-4">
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
                {user?.role === 'ADMIN' && <th className="px-5 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E405F]/10">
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
                  {user?.role === 'ADMIN' && (
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex justify-end">
                        <ActionMenu
                          label={`More actions for rate ${t.item_code}`}
                          items={[
                            { label: 'Edit hospital rate', icon: Pencil, onSelect: () => handleEdit(t) },
                            {
                              label: 'Delete hospital rate',
                              icon: Trash2,
                              destructive: true,
                              disabled: actingTariffId === t.id,
                              onSelect: () => handleDelete(t),
                            },
                          ]}
                        />
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {pendingDeleteTariff && (
        <ConfirmDialog
          title="Delete hospital rate?"
          message={`Permanently delete hospital rate ${pendingDeleteTariff.item_code} (${pendingDeleteTariff.item_name})?`}
          confirmLabel="Delete rate"
          variant="danger"
          onConfirm={confirmDeleteTariff}
          onCancel={() => setPendingDeleteTariff(null)}
        />
      )}
    </div>
  );
};
