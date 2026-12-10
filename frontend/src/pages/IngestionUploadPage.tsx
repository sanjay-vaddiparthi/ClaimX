import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  FileJson,
  Layers,
  Library,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { getUploadFileKey, MultiFileUpload, type UploadFileProgress } from '../components/MultiFileUpload';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';
import { claimsApi, extractErrorMessage, ingestionApi } from '../services/api';
import type { BatchIngestionResponse, ClaimSummary } from '../types/api';
import { DOC_TYPES, formatINR, formatLabel, formatPercent, getDocumentExtractionCoverage } from '../utils/format';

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
  const [fileProgress, setFileProgress] = useState<Record<string, UploadFileProgress>>({});

  const loadMeta = async () => {
    try {
      setClaims(await claimsApi.list());
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const updateFiles = (nextFiles: File[]) => {
    setFiles(nextFiles);
    const selectedKeys = new Set(nextFiles.map(getUploadFileKey));
    setFileProgress((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => selectedKeys.has(key))),
    );
  };

  useEffect(() => {
    loadMeta();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pendingFiles = files.filter((file) => fileProgress[getUploadFileKey(file)]?.status !== 'success');
    if (pendingFiles.length === 0) return;
    setUploading(true);
    setError(null);
    setResult(null);
    setFileProgress((current) => ({
      ...current,
      ...Object.fromEntries(
        pendingFiles.map((file) => [getUploadFileKey(file), { status: 'uploading', progress: 0 }]),
      ),
    }));
    try {
      const formData = new FormData();
      pendingFiles.forEach((f) => formData.append('files', f));
      if (claimIdOrNumber.trim()) {
        formData.append('claim_id_or_number', claimIdOrNumber.trim());
      }
      formData.append('claim_type', claimType);
      formData.append('doc_type', docType);
      formData.append('use_llm', String(useLlm));
      formData.append('auto_evaluate', String(autoEvaluate));

      const totalBytes = pendingFiles.reduce((sum, file) => sum + file.size, 0);
      const data = await ingestionApi.uploadBatch(formData, (loaded) => {
        let consumed = Math.min(loaded, totalBytes);
        const nextProgress: Record<string, UploadFileProgress> = {};
        pendingFiles.forEach((file) => {
          const progress = Math.min(99, Math.max(0, Math.round((consumed / file.size) * 100)));
          nextProgress[getUploadFileKey(file)] = { status: 'uploading', progress };
          consumed = Math.max(0, consumed - file.size);
        });
        setFileProgress((current) => ({ ...current, ...nextProgress }));
      });
      setResult(data);
      setFileProgress((current) => ({
        ...current,
        ...Object.fromEntries(
          pendingFiles.map((file) => [getUploadFileKey(file), { status: 'success', progress: 100 }]),
        ),
      }));
      await loadMeta();
    } catch (err) {
      setError(extractErrorMessage(err));
      setFileProgress((current) => ({
        ...current,
        ...Object.fromEntries(
          pendingFiles.map((file) => [
            getUploadFileKey(file),
            { status: 'error', progress: current[getUploadFileKey(file)]?.progress || 0, message: 'Upload failed. You can retry this file.' },
          ]),
        ),
      }));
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
          <label className="label-field">Choose documents *</label>
          <MultiFileUpload
            files={files}
            onFilesChange={updateFiles}
            disabled={uploading}
            progress={fileProgress}
            onValidationError={setError}
          />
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
          <button
            type="submit"
            disabled={uploading || !files.some((file) => fileProgress[getUploadFileKey(file)]?.status !== 'success')}
            className="btn-primary px-6"
          >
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

          {result.consolidated_summary && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 pb-2.5">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Layers className="h-4 w-4 text-brand-ink" />
                  Consolidated summary ({result.consolidated_summary.documents_count} document{result.consolidated_summary.documents_count === 1 ? '' : 's'})
                </div>
                <span className="rounded-full bg-white px-2.5 py-0.5 font-bold text-slate-800 ring-1 ring-sky-200">
                  Avg coverage: {formatPercent(result.consolidated_summary.average_extraction_coverage)} · Verified matches: {result.consolidated_summary.matched_fields_count}
                </span>
              </div>
              <p className="mt-2.5 leading-relaxed text-slate-800">
                {result.consolidated_summary.narrative_summary}
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="font-bold text-slate-700">Types</p>
                  <p className="mt-0.5 text-slate-900">{result.consolidated_summary.doc_types.map(formatLabel).join(', ')}</p>
                </div>
                <div>
                  <p className="font-bold text-slate-700">Diagnoses</p>
                  <p className="mt-0.5 text-slate-900">{result.consolidated_summary.diagnoses.join(', ') || '—'}</p>
                </div>
                <div>
                  <p className="font-bold text-slate-700">Procedures &amp; meds</p>
                  <p className="mt-0.5 text-slate-900">
                    {[...result.consolidated_summary.procedures, ...result.consolidated_summary.medications].slice(0, 5).join(', ') || '—'}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-slate-700">Total billed</p>
                  <p className="mt-0.5 font-extrabold text-slate-900">
                    {result.consolidated_summary.total_billed_amount > 0 ? formatINR(result.consolidated_summary.total_billed_amount) : '—'}
                  </p>
                </div>
              </div>
              {result.consolidated_summary.validation_mismatches.length > 0 && (
                <div className="mt-3 rounded-lg border border-rose-300 bg-rose-50 p-2.5 text-rose-900">
                  <p className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Validation mismatches against claim info
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {result.consolidated_summary.validation_mismatches.map((m, idx) => (
                      <li key={idx}><strong>{m.filename}:</strong> {m.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <details className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <summary className="cursor-pointer text-xs font-bold text-slate-900">
              Individual document details ({result.results.length})
            </summary>
            <div className="mt-3 space-y-3">
              {result.results.map((doc) => {
                const coverage = getDocumentExtractionCoverage(doc.doc_type, doc.extracted_data);
                return (
                  <div key={doc.document_id} className="rounded-xl border border-[#1E405F]/15 bg-[#FFFFFF] p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{doc.filename}</span>
                      <div className="flex flex-wrap gap-2">
                        <StatusBadge value={doc.doc_type} variant="owner" />
                        <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-800">
                          Extraction coverage: {formatPercent(coverage.score)} ({coverage.detected}/{coverage.expected})
                        </span>
                      </div>
                    </div>
                    {(doc.claim_validation || []).length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {doc.claim_validation?.map((chk, idx) => (
                          <span
                            key={idx}
                            title={chk.message}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              chk.status === 'MATCH'
                                ? 'bg-emerald-100 text-emerald-900'
                                : chk.status === 'MISMATCH'
                                  ? 'bg-rose-100 text-rose-900'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {chk.status === 'MATCH' ? <ShieldCheck className="h-3 w-3" /> : chk.status === 'MISMATCH' ? <AlertTriangle className="h-3 w-3" /> : null}
                            {chk.label}: {chk.status === 'MATCH' ? 'Verified' : chk.status === 'MISMATCH' ? chk.message : chk.document_value}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        </div>
      )}
    </div>
  );
};
