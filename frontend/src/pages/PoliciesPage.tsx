import React, { useEffect, useState } from 'react';
import { BookOpen, Pencil, Plus, Power, RefreshCw, Trash2, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ActionMenu } from '../components/ActionMenu';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SpeakAloud } from '../components/SpeakAloud';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage, referenceApi } from '../services/api';
import type { PolicyTemplate } from '../types/api';
import { formatDate, formatINR } from '../utils/format';

type PendingPolicyAction =
  | { kind: 'toggle'; policy: PolicyTemplate; nextActive: boolean }
  | { kind: 'delete'; policy: PolicyTemplate };

export const PoliciesPage: React.FC = () => {
  const { user } = useAuth();
  const [policies, setPolicies] = useState<PolicyTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<PolicyTemplate | null>(null);
  const [actingPolicyId, setActingPolicyId] = useState<string | null>(null);
  const [pendingPolicyAction, setPendingPolicyAction] = useState<PendingPolicyAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    policy_number: '',
    insurer_name: '',
    plan_name: '',
    holder_name: '',
    policy_start_date: '2025-01-01',
    policy_end_date: '2027-12-31',
    sum_insured: '500000',
    available_balance: '500000',
    room_rent_daily_cap: '5000',
    icu_daily_cap: '10000',
    copay_pct: '0',
    initial_waiting_days: '30',
    ped_waiting_days: '1095',
    declared_peds: '',
  });

  const loadPolicies = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await referenceApi.listPolicies();
      setPolicies(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPolicies();
  }, []);

  const handleEdit = (policy: PolicyTemplate) => {
    setEditingPolicy(policy);
    setForm({
      policy_number: policy.policy_number,
      insurer_name: policy.insurer_name,
      plan_name: policy.plan_name,
      holder_name: policy.holder_name,
      policy_start_date: policy.policy_start_date,
      policy_end_date: policy.policy_end_date,
      sum_insured: String(policy.sum_insured),
      available_balance: String(policy.available_balance),
      room_rent_daily_cap: String(policy.room_rent_daily_cap),
      icu_daily_cap: String(policy.icu_daily_cap),
      copay_pct: String(policy.copay_pct),
      initial_waiting_days: String(policy.initial_waiting_days),
      ped_waiting_days: String(policy.ped_waiting_days),
      declared_peds: policy.declared_peds.join(', '),
    });
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingPolicy(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (new Date(form.policy_end_date) < new Date(form.policy_start_date)) {
        setError('The policy end date must be on or after the start date.');
        return;
      }
      const clauses: Record<string, unknown> = editingPolicy ? { ...editingPolicy.clauses } : {
        'CL-2.1': { title: 'Inpatient Hospitalization', text: 'Covers medically necessary inpatient admission >= 24 hours.' },
      };
      clauses['CL-4.1'] = {
        title: 'Room Rent Cap',
        text: `Room rent capped at INR ${form.room_rent_daily_cap}/day.`,
      };
      const payload = {
        policy_number: form.policy_number.trim(),
        insurer_name: form.insurer_name.trim(),
        plan_name: form.plan_name.trim(),
        holder_name: form.holder_name.trim(),
        policy_start_date: form.policy_start_date,
        policy_end_date: form.policy_end_date,
        sum_insured: Number(form.sum_insured),
        available_balance: form.available_balance ? Number(form.available_balance) : null,
        room_rent_daily_cap: Number(form.room_rent_daily_cap),
        icu_daily_cap: Number(form.icu_daily_cap),
        copay_pct: Number(form.copay_pct),
        initial_waiting_days: Number(form.initial_waiting_days),
        ped_waiting_days: Number(form.ped_waiting_days),
        declared_peds: form.declared_peds
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        specific_waiting_periods: editingPolicy?.specific_waiting_periods ?? {
          cataract: 730,
          hernia: 730,
          cholecystectomy: 730,
        },
        sub_limits: editingPolicy?.sub_limits ?? [],
        exclusions: editingPolicy?.exclusions ?? [],
        network_hospitals: editingPolicy?.network_hospitals ?? [],
        clauses,
      };
      if (editingPolicy) {
        await referenceApi.updatePolicy(editingPolicy.id, payload);
        setNotice(`${form.policy_number} was updated.`);
      } else {
        await referenceApi.createPolicy(payload);
        setNotice(`${form.policy_number} was created.`);
      }
      setShowForm(false);
      setEditingPolicy(null);
      setForm((p) => ({ ...p, policy_number: '', insurer_name: '', plan_name: '', holder_name: '' }));
      await loadPolicies();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = (policy: PolicyTemplate) => {
    setPendingPolicyAction({ kind: 'toggle', policy, nextActive: !policy.is_active });
  };

  const handleDelete = (policy: PolicyTemplate) => {
    setPendingPolicyAction({ kind: 'delete', policy });
  };

  const confirmPolicyAction = async () => {
    if (!pendingPolicyAction) return;
    const action = pendingPolicyAction;
    const policy = action.policy;
    setActingPolicyId(policy.id);
    setError(null);
    setNotice(null);
    try {
      if (action.kind === 'toggle') {
        const updated = await referenceApi.setPolicyActive(policy.id, action.nextActive);
        setPolicies((previous) => previous.map((entry) => entry.id === updated.id ? updated : entry));
        setNotice(`${updated.policy_number} is now ${updated.is_active ? 'active' : 'deactivated'}.`);
      } else {
        await referenceApi.deletePolicy(policy.id);
        setPolicies((previous) => previous.filter((entry) => entry.id !== policy.id));
        setNotice(`Policy ${policy.policy_number} was deleted.`);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setActingPolicyId(null);
      setPendingPolicyAction(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Insurance policies"
        subtitle="Review policy cover, waiting periods, room limits, exclusions, and participating hospitals."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Reference information' },
          { label: 'Policies' },
        ]}
        actions={
          <>
            <button type="button" onClick={loadPolicies} disabled={loading} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {user?.role === 'ADMIN' && (
              <button type="button" onClick={() => setShowForm((s) => !s)} className="btn-primary">
                {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {showForm ? 'Close form' : 'Add insurance policy'}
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
            {editingPolicy ? `Update policy ${editingPolicy.policy_number}` : 'Add an insurance policy'}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label-field">Policy number *</label>
              <input
                required
                minLength={3}
                placeholder="POL-ICICI-2026-1001"
                readOnly={!!editingPolicy}
                value={form.policy_number}
                onChange={(e) => setForm({ ...form, policy_number: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Insurance company *</label>
              <input
                required
                placeholder="ICICI Lombard Health"
                value={form.insurer_name}
                onChange={(e) => setForm({ ...form, insurer_name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Plan name *</label>
              <input
                required
                placeholder="Complete Health Shield"
                value={form.plan_name}
                onChange={(e) => setForm({ ...form, plan_name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Policyholder *</label>
              <input
                required
                placeholder="Neha Kapoor"
                value={form.holder_name}
                onChange={(e) => setForm({ ...form, holder_name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Start Date *</label>
              <input
                type="date"
                required
                value={form.policy_start_date}
                onChange={(e) => setForm({ ...form, policy_start_date: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">End Date *</label>
              <input
                type="date"
                required
                value={form.policy_end_date}
                onChange={(e) => setForm({ ...form, policy_end_date: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Maximum policy cover (INR)</label>
              <input
                type="number"
                value={form.sum_insured}
                onChange={(e) => setForm({ ...form, sum_insured: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Cover remaining (INR)</label>
              <input
                type="number"
                value={form.available_balance}
                onChange={(e) => setForm({ ...form, available_balance: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Maximum room cost per day</label>
              <input
                type="number"
                value={form.room_rent_daily_cap}
                onChange={(e) => setForm({ ...form, room_rent_daily_cap: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Maximum intensive-care cost per day</label>
              <input
                type="number"
                value={form.icu_daily_cap}
                onChange={(e) => setForm({ ...form, icu_daily_cap: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Patient share of covered costs (%)</label>
              <input
                type="number"
                step="0.1"
                value={form.copay_pct}
                onChange={(e) => setForm({ ...form, copay_pct: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Pre-existing conditions</label>
              <input
                placeholder="Hypertension, Diabetes"
                value={form.declared_peds}
                onChange={(e) => setForm({ ...form, declared_peds: e.target.value })}
                className="input-field"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={closeForm} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Saving…' : editingPolicy ? 'Update policy' : 'Save policy'}
            </button>
          </div>
        </form>
      )}

      <div className="space-y-5">
        {policies.map((p) => (
          <div key={p.id} className="card overflow-hidden">
            <div className={`flex flex-wrap items-center justify-between gap-3 px-6 py-4 text-[#FFFFFF] ${p.is_active ? 'bg-[#1E405F]' : 'bg-slate-600'}`}>
              <div className="flex items-center gap-3">
              <SpeakAloud
                text={[
                  p.insurer_name,
                  p.plan_name,
                  `Policy ${p.policy_number} for ${p.holder_name}`,
                  ...Object.entries(p.clauses || {}).map(([code, clause]) =>
                    `${code}: ${typeof clause === 'object' ? `${clause.title}. ${clause.text}` : String(clause)}`,
                  ),
                ].join('. ')}
              />
                <BookOpen className="h-5 w-5 text-[#FFFFFF]" />
                <div>
                  <h3 className="text-base font-bold">
                    {p.insurer_name} — {p.plan_name}
                  </h3>
                  <p className="font-mono text-xs text-[#FFFFFF]">
                    {p.policy_number} · Holder: {p.holder_name} · Valid {formatDate(p.policy_start_date)} to {formatDate(p.policy_end_date)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <div className="text-right">
                  <p className="text-[11px] text-[#FFFFFF]">Total cover / Remaining</p>
                  <p className="text-sm font-extrabold">{formatINR(p.sum_insured)} / {formatINR(p.available_balance)}</p>
                </div>
                {user?.role === 'ADMIN' && (
                  <>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${p.is_active ? 'bg-emerald-100 text-emerald-900' : 'bg-white/20 text-white'}`}>
                      {p.is_active ? 'Active' : 'Deactivated'}
                    </span>
                    <ActionMenu
                      label={`More actions for policy ${p.policy_number}`}
                      items={[
                        { label: 'Edit policy', icon: Pencil, onSelect: () => handleEdit(p) },
                        {
                          label: p.is_active ? 'Deactivate policy' : 'Activate policy',
                          icon: Power,
                          disabled: actingPolicyId === p.id,
                          onSelect: () => handleToggleActive(p),
                        },
                        {
                          label: 'Delete policy',
                          icon: Trash2,
                          destructive: true,
                          disabled: actingPolicyId === p.id,
                          onSelect: () => handleDelete(p),
                        },
                      ]}
                    />
                  </>
                )}
              </div>
            </div>

            <div className="space-y-4 p-6">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs">
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="font-bold text-slate-900">Room limit per day</p>
                  <p className="mt-1 text-sm font-extrabold">{formatINR(p.room_rent_daily_cap)}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="font-bold text-slate-900">Intensive care limit per day</p>
                  <p className="mt-1 text-sm font-extrabold">{formatINR(p.icu_daily_cap)}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="font-bold text-slate-900">Your share</p>
                  <p className="mt-1 text-sm font-extrabold">{p.copay_pct}%</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="font-bold text-slate-900">Initial waiting period</p>
                  <p className="mt-1 text-sm font-extrabold">{p.initial_waiting_days} days</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="font-bold text-slate-900">Pre-existing condition wait</p>
                  <p className="mt-1 text-sm font-extrabold">{p.ped_waiting_days} days</p>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-900">
                    Key Clauses ({Object.keys(p.clauses || {}).length})
                  </p>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {Object.entries(p.clauses || {}).map(([cid, cval]) => (
                      <div key={cid} className="rounded-lg bg-slate-50 p-2.5">
                        <span className="font-mono font-bold text-slate-900">{cid}</span>{' '}
                        <span className="font-bold text-slate-900">
                          {typeof cval === 'object' ? cval.title : ''}
                        </span>
                        <p className="mt-0.5 text-slate-700">
                          {typeof cval === 'object' ? cval.text : String(cval)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-900">
                    Participating hospitals ({p.network_hospitals.length}) & pre-existing conditions
                  </p>
                  <div className="space-y-1.5 text-xs">
                    {p.network_hospitals.map((h, idx) => (
                      <div key={idx} className="rounded-lg border border-[#1E405F]/15 bg-[#FFFFFF] px-3 py-2">
                        <span className="font-bold text-slate-900">{String(h.hospital_name || '')}</span>{' '}
                        <span className="text-slate-900">({String(h.city || '')})</span>
                      </div>
                    ))}
                    {p.declared_peds.length > 0 && (
                      <p className="pt-2 text-slate-900">
                        <strong>Pre-existing conditions listed:</strong> {p.declared_peds.join(', ')}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      {pendingPolicyAction && (
        <ConfirmDialog
          title={
            pendingPolicyAction.kind === 'delete'
              ? 'Delete policy?'
              : pendingPolicyAction.nextActive
                ? 'Activate policy?'
                : 'Deactivate policy?'
          }
          message={
            pendingPolicyAction.kind === 'delete'
              ? `Permanently delete policy ${pendingPolicyAction.policy.policy_number}? This is only allowed when no claims reference it.`
              : pendingPolicyAction.nextActive
                ? `Activate policy ${pendingPolicyAction.policy.policy_number} for new automated assessments?`
                : `Deactivate policy ${pendingPolicyAction.policy.policy_number}? It will no longer be used for new automated assessments.`
          }
          confirmLabel={
            pendingPolicyAction.kind === 'delete'
              ? 'Delete policy'
              : pendingPolicyAction.nextActive
                ? 'Activate policy'
                : 'Deactivate policy'
          }
          variant={
            pendingPolicyAction.kind === 'delete'
              ? 'danger'
              : pendingPolicyAction.nextActive
                ? 'default'
                : 'warning'
          }
          onConfirm={confirmPolicyAction}
          onCancel={() => setPendingPolicyAction(null)}
        />
      )}
    </div>
  );
};
