import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, FilePlus2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { claimsApi, extractErrorMessage, referenceApi } from '../services/api';
import type { HospitalOption, PolicyTemplate } from '../types/api';
import { SUPPORTED_LANGUAGES } from '../utils/format';

export const CreateClaimPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = (location.state as { prefill?: Record<string, string> } | null)?.prefill;
  const { user } = useAuth();
  const [policies, setPolicies] = useState<PolicyTemplate[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [hospitalsLoading, setHospitalsLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    claim_type: 'PRE_AUTH',
    priority: 'NORMAL',
    preferred_language: 'en',
    patient_name: user?.role === 'PATIENT' ? user.full_name : '',
    patient_age: '',
    patient_gender: '',
    patient_phone: '',
    patient_email: '',
    policy_number: prefill?.policy_number || '',
    hospital_name: prefill?.hospital_name || '',
    hospital_id: prefill?.hospital_id || '',
    admission_date: '',
    discharge_date: '',
    icu_days: prefill?.icu_days || '0',
    primary_diagnosis: prefill?.primary_diagnosis || '',
    icd_code: prefill?.icd_code || '',
    procedures: prefill?.procedures || '',
    claimed_amount: prefill?.claimed_amount || '',
  });

  useEffect(() => {
    referenceApi.listPolicies().then(setPolicies).catch((err) => setError(extractErrorMessage(err)));
    referenceApi.listHospitals()
      .then((availableHospitals) => {
        setHospitals(availableHospitals);
        if (user?.role === 'HOSPITAL_DESK' && user.organization) {
          const hospital = availableHospitals.find((item) => item.hospital_name === user.organization);
          setForm((prev) => ({
            ...prev,
            hospital_name: user.organization || '',
            hospital_id: hospital?.hospital_id || '',
          }));
        }
      })
      .catch((err) => setError(extractErrorMessage(err)))
      .finally(() => setHospitalsLoading(false));
  }, [user?.role, user?.organization]);

  const handleChange = (field: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setError(null);
  };

  const handleHospitalChange = (hospitalName: string) => {
    const selected = hospitals.find((hospital) => hospital.hospital_name === hospitalName);
    setForm((prev) => ({
      ...prev,
      hospital_name: hospitalName,
      hospital_id: selected?.hospital_id || '',
    }));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.patient_name.trim().length < 2) {
      setError('Enter the patient’s full name.');
      return;
    }

    const phoneDigits = form.patient_phone.replace(/\D/g, '');
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      setError('Enter a valid phone number with 7 to 15 digits.');
      return;
    }

    if (form.policy_number.trim().length < 3) {
      setError('Enter a valid policy number.');
      return;
    }

    if (
      user?.role !== 'HOSPITAL_DESK' &&
      !hospitals.some((hospital) => hospital.hospital_name === form.hospital_name)
    ) {
      setError('Select a hospital from the available hospital teams.');
      return;
    }

    if (form.primary_diagnosis.trim().length < 3) {
      setError('Enter the primary diagnosis.');
      return;
    }

    const claimedAmount = Number(form.claimed_amount);
    if (!Number.isFinite(claimedAmount) || claimedAmount <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }

    if (form.admission_date && form.discharge_date && form.discharge_date < form.admission_date) {
      setError('Discharge date cannot be before admission date.');
      return;
    }

    if (form.claim_type !== 'PRE_AUTH' && (!form.admission_date || !form.discharge_date)) {
      setError('Enter the admission and discharge dates for a final bill review or payment claim.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await claimsApi.create({
        claim_type: form.claim_type,
        priority: form.priority,
        preferred_language: form.preferred_language,
        patient_name: form.patient_name.trim(),
        patient_age: form.patient_age ? Number(form.patient_age) : null,
        patient_gender: form.patient_gender,
        patient_phone: form.patient_phone.trim(),
        patient_email: form.patient_email.trim() || undefined,
        policy_number: form.policy_number.trim(),
        hospital_name: user?.role === 'HOSPITAL_DESK'
          ? user.organization || undefined
          : form.hospital_name.trim(),
        hospital_id: form.hospital_id.trim() || undefined,
        admission_date: form.admission_date || null,
        discharge_date: form.discharge_date || null,
        icu_days: Number(form.icu_days || 0),
        primary_diagnosis: form.primary_diagnosis.trim(),
        icd_code: form.icd_code.trim() || undefined,
        procedures: form.procedures
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
        claimed_amount: Number(form.claimed_amount),
      });
      navigate(`/claims/${created.claim_number}`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Create a claim"
        subtitle="Enter the patient and hospital details. You can add supporting documents next."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Claims', to: '/claims' },
          { label: 'New Claim' },
        ]}
        actions={
          <Link to="/claims" className="btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Back to Claims
          </Link>
        }
      />

      {error && (
        <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="card p-6">
          <h2 className="mb-4 text-base font-bold text-slate-900">1. Claim details</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label-field">What are you requesting?</label>
              <select
                value={form.claim_type}
                onChange={(e) => handleChange('claim_type', e.target.value)}
                className="input-field"
              >
                <option value="PRE_AUTH">Pre-approval</option>
                <option value="DISCHARGE">Final bill review</option>
                <option value="SETTLEMENT">Payment</option>
              </select>
            </div>
            <div>
              <label className="label-field">Priority</label>
              <select
                value={form.priority}
                onChange={(e) => handleChange('priority', e.target.value)}
                className="input-field"
              >
                <option value="LOW">Low</option>
                <option value="NORMAL">Normal</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
            <div>
              <label className="label-field">Preferred language</label>
              <select
                value={form.preferred_language}
                onChange={(e) => handleChange('preferred_language', e.target.value)}
                className="input-field"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="card p-6">
          <h2 className="mb-4 text-base font-bold text-slate-900">2. Patient and insurance details</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="label-field">Patient name *</label>
              <input
                type="text"
                required
                minLength={2}
                value={form.patient_name}
                onChange={(e) => handleChange('patient_name', e.target.value)}
                placeholder="e.g. Kavita Rao"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Age *</label>
              <input
                type="number"
                required
                min={0}
                max={120}
                step={1}
                value={form.patient_age}
                onChange={(e) => handleChange('patient_age', e.target.value)}
                placeholder="38"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Gender *</label>
              <select
                required
                value={form.patient_gender}
                onChange={(e) => handleChange('patient_gender', e.target.value)}
                className="input-field"
              >
                <option value="">Choose gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="label-field">Patient phone *</label>
              <input
                type="tel"
                required
                pattern="[+]?[0-9][0-9 ()-]{6,19}"
                title="Enter a phone number with at least 7 digits. Spaces, parentheses, hyphens, and a leading + are allowed."
                value={form.patient_phone}
                onChange={(e) => handleChange('patient_phone', e.target.value)}
                placeholder="+91-9845012345"
                className="input-field"
              />
            </div>
            {user?.role !== 'PATIENT' && (
              <div>
                <label className="label-field">Patient's registered email (optional)</label>
                <input
                  type="email"
                  value={form.patient_email}
                  onChange={(e) => handleChange('patient_email', e.target.value)}
                  placeholder="Enter the email used for their account"
                  className="input-field"
                />
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="label-field">Policy number *</label>
              <input
                type="text"
                required
                minLength={3}
                list="policy-options"
                value={form.policy_number}
                onChange={(e) => handleChange('policy_number', e.target.value)}
                placeholder="POL-STAR-2025-8891"
                className="input-field"
              />
              <datalist id="policy-options">
                {policies.map((p) => (
                  <option key={p.id} value={p.policy_number}>
                    {p.insurer_name} — {p.plan_name}
                  </option>
                ))}
              </datalist>
            </div>
            <div>
              <label className="label-field">Amount billed (INR) *</label>
              <input
                type="number"
                required
                min={0.01}
                step="0.01"
                value={form.claimed_amount}
                onChange={(e) => handleChange('claimed_amount', e.target.value)}
                className="input-field"
              />
            </div>
          </div>
        </div>

        <div className="card p-6">
          <h2 className="mb-4 text-base font-bold text-slate-900">3. Hospital stay details</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {user?.role === 'HOSPITAL_DESK' ? (
              <div>
                <label className="label-field">Hospital</label>
                <input type="text" value={user.organization || ''} disabled className="input-field" />
              </div>
            ) : (
              <div>
                <label className="label-field">Hospital name *</label>
                <select
                  required
                  value={form.hospital_name}
                  disabled={hospitalsLoading || hospitals.length === 0}
                  onChange={(e) => handleHospitalChange(e.target.value)}
                  className="input-field"
                >
                  <option value="">
                    {hospitalsLoading ? 'Loading hospitals…' : hospitals.length ? 'Select a hospital' : 'No active hospital teams available'}
                  </option>
                  {hospitals.map((hospital) => (
                    <option key={hospital.hospital_name} value={hospital.hospital_name}>
                      {hospital.hospital_name}{hospital.city ? ` — ${hospital.city}` : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  The selected hospital team will be able to view this claim.
                </p>
              </div>
            )}
            <div>
              <label className="label-field">Hospital reference</label>
              <input
                type="text"
                value={form.hospital_id}
                readOnly
                placeholder="Not available for this hospital"
                className="input-field read-only:bg-slate-50"
              />
              <p className="mt-1 text-xs text-slate-500">
                Filled automatically when a reference ID is configured.
              </p>
            </div>
            <div>
              <label className="label-field">Diagnosis code (optional)</label>
              <input
                type="text"
                value={form.icd_code}
                onChange={(e) => handleChange('icd_code', e.target.value)}
                placeholder="e.g. K35.8, J18.9, A97.1"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">
                Admission date {form.claim_type !== 'PRE_AUTH' ? '*' : '(optional)'}
              </label>
              <input
                type="date"
                required={form.claim_type !== 'PRE_AUTH'}
                max={form.discharge_date || undefined}
                value={form.admission_date}
                onChange={(e) => handleChange('admission_date', e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">
                Discharge date {form.claim_type !== 'PRE_AUTH' ? '*' : '(optional)'}
              </label>
              <input
                type="date"
                required={form.claim_type !== 'PRE_AUTH'}
                min={form.admission_date || undefined}
                value={form.discharge_date}
                onChange={(e) => handleChange('discharge_date', e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Days in intensive care</label>
              <input
                type="number"
                min={0}
                step={1}
                value={form.icu_days}
                onChange={(e) => handleChange('icu_days', e.target.value)}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-field">Primary diagnosis *</label>
              <input
                type="text"
                required
                minLength={3}
                value={form.primary_diagnosis}
                onChange={(e) => handleChange('primary_diagnosis', e.target.value)}
                placeholder="e.g. Acute Appendicitis"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Treatment or procedure</label>
              <input
                type="text"
                value={form.procedures}
                onChange={(e) => handleChange('procedures', e.target.value)}
                placeholder="Laparoscopic Appendectomy"
                className="input-field"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3">
          <Link to="/claims" className="btn-secondary">
            Cancel
          </Link>
          <button type="submit" disabled={submitting} className="btn-primary px-6">
            <FilePlus2 className="h-4 w-4" />
            {submitting ? 'Creating claim…' : 'Create claim'}
          </button>
        </div>
      </form>
    </div>
  );
};
