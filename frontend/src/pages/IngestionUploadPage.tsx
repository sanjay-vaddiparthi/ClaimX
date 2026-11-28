import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  FileJson,
  Library,
  UploadCloud,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';
import { claimsApi, extractErrorMessage, ingestionApi } from '../services/api';
import type { BatchIngestionResponse, ClaimSummary } from '../types/api';
import { DOC_TYPES, formatLabel, formatPercent } from '../utils/format';

export const IngestionUploadPage: React.FC = () => {
  const { user } = useAuth();
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [claimIdOrNumber, setClaimIdOrNumber] = useState('');
  const [claimType, setClaimType] = useState('DISCHARGE');
  const [docType, setDocType] = useState('AUTO');
  const [useLlm, setUseLlm] = useState(true);
  const [autoEvaluate, setAutoEvaluate] = useState(true);

  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchIngestionResponse | null>(null);

  const loadMeta = async () => {
    try {
      setClaims(await claimsApi.list());
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) return;
    setUploading(true);
    setError(null);
    setResult(null);
    try {
      const formData = new FormData();
      files.forEach((f) => formData.append('files', f));
      if (claimIdOrNumber.trim()) {
        formData.append('claim_id_or_number', claimIdOrNumber.trim());
      }
      formData.append('claim_type', claimType);
      formData.append('doc_type', docType);
      formData.append('use_llm', String(useLlm));
      formData.append('auto_evaluate', String(autoEvaluate));

      const data = await ingestionApi.uploadBatch(formData);
      setResult(data);
      setFiles([]);
      await loadMeta();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Upload claim documents"
        subtitle="Add bills, discharge summaries, prescriptions, test results, insurance policies, or other supporting documents."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Upload documents' },
        ]}
        actions={
          <>
            <Link to="/ingestion/structured" className="btn-secondary">
              <FileJson className="h-4 w-4" />
              Import claim details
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
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label-field">Add to a claim (optional)</label>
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
            <label className="label-field">Claim type (for a new claim)</label>
            <select value={claimType} onChange={(e) => setClaimType(e.target.value)} className="input-field">
              <option value="DISCHARGE">Final bill review</option>
              <option value="PRE_AUTH">Pre-approval</option>
              <option value="SETTLEMENT">Payment</option>
            </select>
          </div>
          <div>
            <label className="label-field">Document type</label>
            <select value={docType} onChange={(e) => setDocType(e.target.value)} className="input-field">
              {DOC_TYPES.map((d) => (
                <option key={d} value={d}>
                  {formatLabel(d)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="label-field">Select One or More Files *</label>
          <div className="rounded-xl border-2 border-dashed border-[#2563EB]/50 bg-slate-50 p-6 text-center">
            <UploadCloud className="mx-auto h-9 w-9 text-slate-900" />
            <p className="mt-2 text-sm font-semibold text-slate-900">
              Choose bills, summaries, prescriptions, test results, policies, or scanned documents.
            </p>
            <input
              type="file"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files || []))}
              className="mt-4 inline-block text-xs text-[#FFFFFF] file:mr-3 file:rounded-lg file:border-0 file:bg-[#2563EB] file:px-4 file:py-2 file:text-xs file:font-semibold file:text-[#FFFFFF]"
            />
            {files.length > 0 && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {files.map((f) => (
                  <span
                    key={f.name}
                    className="rounded-full bg-[#FFFFFF] border border-[#2563EB]/15 px-3 py-1 text-xs font-semibold text-slate-900"
                  >
                    {f.name} ({Math.ceil(f.size / 1024)} KB)
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-5 text-xs font-semibold text-slate-900">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} />
              Use AI to read the documents
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={autoEvaluate}
                onChange={(e) => setAutoEvaluate(e.target.checked)}
              />
              Check for missing information, policy questions, and unusual charges
            </label>
          </div>
          <button type="submit" disabled={uploading || files.length === 0} className="btn-primary px-6">
            <UploadCloud className="h-4 w-4" />
            {uploading ? 'Adding documents…' : 'Add documents'}
          </button>
        </div>
      </form>

      {result && (
        <div className="card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-700" />
              <h2 className="text-base font-bold text-slate-900">
                Documents added to {result.claim_number}
              </h2>
              {result.created_new_claim && (
                <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-800">
                  New claim created
                </span>
              )}
            </div>
            <Link to={`/claims/${result.claim_number}`} className="btn-primary py-2 text-xs">
              Open claim →
            </Link>
          </div>

          <div className="grid gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-slate-900 font-bold">Documents added</p>
              <p className="mt-1 text-base font-extrabold">{result.documents_ingested}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-slate-900 font-bold">Documents recognized</p>
              <p className="mt-1 text-base font-extrabold">{result.results.length}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-slate-900 font-bold">Claim status</p>
              <p className="mt-1">{result.evaluated_stage ? <StatusBadge value={result.evaluated_stage} /> : 'Checks not run'}</p>
            </div>
          </div>

          <div className="space-y-3">
            {result.results.map((doc) => (
              <div key={doc.document_id} className="rounded-xl border border-[#2563EB]/15 bg-[#FFFFFF] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">{doc.filename}</span>
                  <div className="flex flex-wrap gap-2">
                    <StatusBadge value={doc.doc_type} variant="owner" />
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-800">
                      AI certainty: {formatPercent(doc.extraction_confidence)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
