import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileJson, Library, UploadCloud } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';
import { claimsApi, extractErrorMessage, ingestionApi } from '../services/api';
import type { BatchIngestionResponse, ClaimSummary } from '../types/api';
import { DOC_TYPES, formatLabel } from '../utils/format';

const SAMPLE_TEMPLATES: Record<string, Record<string, unknown>> = {
  LAB_REPORT: {
    patient_name: 'Deepak Kulkarni',
    lab_findings: ['CBC Report: WBC 15,200/mm3', 'CRP: 42 mg/L', 'USG Abdomen: 10mm inflamed appendix'],
    reported_at: '2026-11-24',
  },
  BILL: {
    patient_name: 'Rajesh Sharma',
    bill_number: 'HMS-2026-9910',
    total_amount: 49400,
    line_items: [
      { description: 'Single Private Room Rent', category: 'room_rent', quantity: 3, unit_price: 4500, amount: 13500 },
      { description: 'Laparoscopic Appendectomy Surgeon Fee', category: 'surgery', quantity: 1, unit_price: 35000, amount: 35000 },
      { description: 'Admission Kit & Gloves', category: 'consumables', quantity: 1, unit_price: 900, amount: 900 },
    ],
  },
  DISCHARGE_SUMMARY: {
    patient_name: 'Meera Iyer',
    policy_number: 'POL-STAR-2025-8891',
    hospital_name: 'Apollo Specialty Hospital, Bengaluru',
    admission_date: '2026-11-20',
    discharge_date: '2026-11-23',
    diagnosis: 'Acute Appendicitis',
    icd_code: 'K35.8',
    procedures: ['Laparoscopic Appendectomy'],
  },
};

export const StructuredIngestionPage: React.FC = () => {
  const { user } = useAuth();
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [claimIdOrNumber, setClaimIdOrNumber] = useState('');
  const [claimType, setClaimType] = useState('DISCHARGE');
  const [docType, setDocType] = useState('LAB_REPORT');
  const [sourceName, setSourceName] = useState('claim-information.json');
  const [jsonText, setJsonText] = useState(JSON.stringify(SAMPLE_TEMPLATES.LAB_REPORT, null, 2));
  const [autoEvaluate, setAutoEvaluate] = useState(true);
  const [useLlm, setUseLlm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchIngestionResponse | null>(null);

  useEffect(() => {
    claimsApi.list().then(setClaims).catch((err) => setError(extractErrorMessage(err)));
  }, []);

  const loadTemplate = (type: string) => {
    setDocType(type);
    if (SAMPLE_TEMPLATES[type]) {
      setJsonText(JSON.stringify(SAMPLE_TEMPLATES[type], null, 2));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonText);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('Enter claim information as a JSON object.');
      }
    } catch (err) {
      setError(`Could not read the claim information: ${err instanceof Error ? err.message : 'Please check the format.'}`);
      return;
    }

    setSubmitting(true);
    try {
      const data = await ingestionApi.ingestStructured({
        claim_id_or_number: claimIdOrNumber.trim() || null,
        claim_type: claimType,
        doc_type: docType,
        source_name: sourceName.trim() || 'claim-information.json',
        payload: parsed,
        auto_evaluate: autoEvaluate,
        use_llm: useLlm,
      });
      setResult(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Add claim details from your hospital system"
        subtitle="Paste claim details copied from your hospital system to add them to ClaimX."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Upload documents', to: '/ingestion' },
          { label: 'Add claim details' },
        ]}
        actions={
          <>
            <Link to="/ingestion" className="btn-secondary">
              <UploadCloud className="h-4 w-4" />
              Upload documents
            </Link>
            {user?.role === 'ADMIN' && (
              <Link to="/ingestion/knowledge-base" className="btn-soft">
                <Library className="h-4 w-4" />
                Reference documents
              </Link>
            )}
          </>
        }
      />

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      <form onSubmit={handleSubmit} className="card mb-6 space-y-5 p-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label-field">Add to a claim</label>
            <select
              value={claimIdOrNumber}
              onChange={(e) => setClaimIdOrNumber(e.target.value)}
              className="input-field"
            >
              <option value="">Create a new claim</option>
              {claims.map((c) => (
                <option key={c.id} value={c.claim_number}>
                  {c.claim_number} — {c.patient_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-field">Claim type</label>
            <select value={claimType} onChange={(e) => setClaimType(e.target.value)} className="input-field">
              <option value="DISCHARGE">Final bill review</option>
              <option value="PRE_AUTH">Pre-approval</option>
              <option value="SETTLEMENT">Payment</option>
            </select>
          </div>
          <div>
            <label className="label-field">Document type</label>
            <select value={docType} onChange={(e) => setDocType(e.target.value)} className="input-field">
              {DOC_TYPES.filter((d) => d !== 'AUTO').map((d) => (
                <option key={d} value={d}>
                  {formatLabel(d)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-field">File name</label>
            <input
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              className="input-field"
            />
          </div>
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label className="label-field mb-0">Claim details *</label>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(SAMPLE_TEMPLATES).map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => loadTemplate(tpl)}
                  className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
                >
                  Use {formatLabel(tpl)} example
                </button>
              ))}
            </div>
          </div>
          <textarea
            required
            rows={12}
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            className="input-field bg-[#1E405F] font-mono text-xs text-[#FFFFFF] focus:border-[#1E405F]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-5 text-xs font-semibold text-slate-900">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={autoEvaluate} onChange={(e) => setAutoEvaluate(e.target.checked)} />
              Check for missing documents, policy questions, and unusual charges
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} />
              Use AI to read this information
            </label>
          </div>
          <button type="submit" disabled={submitting} className="btn-primary px-6">
            <FileJson className="h-4 w-4" />
            {submitting ? 'Adding claim information…' : 'Add claim information'}
          </button>
        </div>
      </form>

      {result && (
        <div className="card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-700" />
              <p className="text-sm font-bold text-slate-900">
                Claim information added to {result.claim_number}.
              </p>
              {result.evaluated_stage && <StatusBadge value={result.evaluated_stage} />}
            </div>
            <Link to={`/claims/${result.claim_number}`} className="btn-primary py-2 text-xs">
              Open claim →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};
