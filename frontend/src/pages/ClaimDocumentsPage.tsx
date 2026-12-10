import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  Info,
  Layers,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ActionMenu } from '../components/ActionMenu';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { getUploadFileKey, MultiFileUpload, type UploadFileProgress } from '../components/MultiFileUpload';
import { SpeakAloud } from '../components/SpeakAloud';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { claimsApi, extractErrorMessage } from '../services/api';
import type { ClaimDetail, ClaimDocument, ClaimValidationCheck } from '../types/api';
import {
  DOC_TYPES,
  formatDateTime,
  formatINR,
  formatLabel,
  formatPercent,
  getDocumentExtractionCoverage,
} from '../utils/format';

const HIDDEN_EXTRACTION_FIELDS = new Set([
  'doc_type_detected',
  'extraction_confidence',
  'extraction_fields_detected',
  'extraction_fields_expected',
  'warnings',
  'used_llm',
  'used_vision_llm',
  'claim_validation',
  'layout_metadata',
]);

function buildClientValidationFallback(claim: ClaimDetail | null, doc: ClaimDocument): ClaimValidationCheck[] {
  const stored = doc.extracted_data?.claim_validation;
  if (Array.isArray(stored) && stored.length > 0) {
    return stored as ClaimValidationCheck[];
  }
  if (!claim) return [];
  const ed = doc.extracted_data || {};
  const checks: ClaimValidationCheck[] = [];
  const checkText = (field: string, label: string, claimVal: string | null | undefined, docVal: unknown) => {
    const dStr = String(docVal || '').trim();
    const cStr = String(claimVal || '').trim();
    if (!dStr || !cStr) return;
    const matched = cStr.toLowerCase().includes(dStr.toLowerCase()) || dStr.toLowerCase().includes(cStr.toLowerCase());
    checks.push({
      field,
      label,
      status: matched ? 'MATCH' : 'MISMATCH',
      claim_value: cStr,
      document_value: dStr,
      message: matched ? `${label} matches claim record.` : `${label} mismatch: doc '${dStr}' vs claim '${cStr}'.`,
    });
  };
  checkText('patient_name', 'Patient name', claim.patient_name, ed.patient_name);
  checkText('policy_number', 'Policy number', claim.policy_number, ed.policy_number);
  checkText('hospital_name', 'Hospital', claim.hospital_name, ed.hospital_name);
  checkText('diagnosis', 'Diagnosis', claim.primary_diagnosis, ed.diagnosis);
  return checks;
}

function buildConsolidatedSummary(claim: ClaimDetail) {
  const docs = claim.documents || [];
  const addUnique = (arr: string[], val: unknown) => {
    if (Array.isArray(val)) {
      val.forEach((v) => addUnique(arr, v));
      return;
    }
    const s = String(val || '').trim();
    if (s && !arr.some((x) => x.toLowerCase() === s.toLowerCase())) arr.push(s);
  };

  const patientNames: string[] = [];
  const hospitals: string[] = [];
  const diagnoses: string[] = [];
  const procedures: string[] = [];
  const medications: string[] = [];
  const labFindings: string[] = [];
  const billTotals: number[] = [];
  const mismatches: Array<ClaimValidationCheck & { filename: string }> = [];
  let matchesCount = 0;

  docs.forEach((doc) => {
    const ed = doc.extracted_data || {};
    addUnique(patientNames, ed.patient_name);
    addUnique(hospitals, ed.hospital_name);
    addUnique(diagnoses, ed.diagnosis);
    addUnique(procedures, ed.procedures);
    addUnique(medications, ed.medications);
    addUnique(labFindings, ed.lab_findings);
    if (typeof ed.total_amount === 'number' && ed.total_amount > 0) billTotals.push(ed.total_amount);
    buildClientValidationFallback(claim, doc).forEach((chk) => {
      if (chk.status === 'MISMATCH') mismatches.push({ filename: doc.filename, ...chk });
      if (chk.status === 'MATCH') matchesCount += 1;
    });
  });

  const avgCoverage =
    docs.length > 0
      ? docs.reduce((sum, d) => sum + getDocumentExtractionCoverage(d.doc_type, d.extracted_data, d.raw_text).score, 0) / docs.length
      : 0;

  return {
    count: docs.length,
    docTypes: Array.from(new Set(docs.map((d) => formatLabel(d.doc_type)))),
    patientNames,
    hospitals,
    diagnoses,
    procedures,
    medications,
    labFindings,
    totalBilled: billTotals.length > 0 ? Math.max(...billTotals) : 0,
    avgCoverage,
    matchesCount,
    mismatches,
  };
}

function validateFile(file: File): string | null {
  if (file.size === 0) {
    return 'The selected file is empty. Choose a document with readable content.';
  }
  return null;
}

export const ClaimDocumentsPage: React.FC = () => {
  const { user } = useAuth();
  const { claimNumber = '' } = useParams();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<'file' | 'text'>('file');

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileProgress, setFileProgress] = useState<Record<string, UploadFileProgress>>({});
  const [fileDocType, setFileDocType] = useState('');
  const [fileScanned, setFileScanned] = useState(false);
  const [fileUseLlm, setFileUseLlm] = useState(true);
  const [uploadingFile, setUploadingFile] = useState(false);

  const [textDocType, setTextDocType] = useState('');
  const [textFilename, setTextFilename] = useState('document.txt');
  const [rawText, setRawText] = useState('');
  const [textScanned, setTextScanned] = useState(false);
  const [textUseLlm, setTextUseLlm] = useState(true);
  const [uploadingText, setUploadingText] = useState(false);
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null);
  const [pendingDocument, setPendingDocument] = useState<{ id: string; filename: string } | null>(null);

  const canManageDocuments = ['PATIENT', 'HOSPITAL_DESK', 'ADMIN'].includes(user?.role || '');

  const loadClaim = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError(null);
    try {
      const data = await claimsApi.getDetail(claimNumber);
      setClaim(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    void loadClaim();
  }, [claimNumber]);

  const handleFileUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!fileDocType) {
      setError('Choose a document type before uploading.');
      return;
    }
    const pendingFiles = selectedFiles.filter((file) => fileProgress[getUploadFileKey(file)]?.status !== 'success');
    if (pendingFiles.length === 0) {
      setError('Choose at least one document file to upload.');
      return;
    }

    setUploadingFile(true);
    setFileProgress((current) => ({
      ...current,
      ...Object.fromEntries(
        pendingFiles.map((file) => [getUploadFileKey(file), { status: 'uploading', progress: 0 }]),
      ),
    }));
    const errors: string[] = [];
    const uploadedNames: string[] = [];
    for (const file of pendingFiles) {
      const key = getUploadFileKey(file);
      const validationError = validateFile(file);
      if (validationError) {
        errors.push(`${file.name}: ${validationError}`);
        setFileProgress((current) => ({
          ...current,
          [key]: { status: 'error', progress: 0, message: validationError },
        }));
        continue;
      }

      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('doc_type', fileDocType);
        formData.append('is_handwritten_or_scanned', String(fileScanned));
        formData.append('use_llm', String(fileUseLlm));
        const doc = await claimsApi.uploadFileDocument(claimNumber, formData, (loaded) => {
          setFileProgress((current) => ({
            ...current,
            [key]: { status: 'uploading', progress: Math.min(99, Math.round((loaded / file.size) * 100)) },
          }));
        });
        const coverage = getDocumentExtractionCoverage(doc.doc_type, doc.extracted_data, doc.raw_text);
        uploadedNames.push(`${doc.filename} (${coverage.detected}/${coverage.expected} fields)`);
        setFileProgress((current) => ({ ...current, [key]: { status: 'success', progress: 100 } }));
      } catch (err) {
        const message = extractErrorMessage(err);
        errors.push(`${file.name}: ${message}`);
        setFileProgress((current) => ({
          ...current,
          [key]: {
            status: 'error',
            progress: current[key]?.progress || 0,
            message,
          },
        }));
      }
    }
    if (uploadedNames.length > 0) setNotice(`Added ${uploadedNames.join('; ')}.`);
    if (errors.length > 0) setError(errors.join(' '));
    if (uploadedNames.length > 0) await loadClaim(false);
    setUploadingFile(false);
  };

  const handleTextUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!textDocType) {
      setError('Choose a document type before adding text.');
      return;
    }
    if (!rawText.trim()) {
      setError('Paste the document text before adding it.');
      return;
    }

    setUploadingText(true);
    try {
      const doc = await claimsApi.ingestTextDocument(
        claimNumber,
        {
          doc_type: textDocType,
          filename: textFilename.trim() || 'document.txt',
          raw_text: rawText.trim(),
          is_handwritten_or_scanned: textScanned,
        },
        textUseLlm,
      );
      const coverage = getDocumentExtractionCoverage(doc.doc_type, doc.extracted_data, doc.raw_text);
      setRawText('');
      setNotice(
        `Added ${doc.filename}. ${coverage.detected} of ${coverage.expected} expected fields were extracted.`,
      );
      await loadClaim(false);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploadingText(false);
    }
  };

  const handleDeleteDocument = (docId: string, filename: string) => {
    setPendingDocument({ id: docId, filename });
  };

  const confirmDeleteDocument = async () => {
    if (!pendingDocument) return;
    const { id: docId, filename } = pendingDocument;
    setDeletingDocumentId(docId);
    setError(null);
    setNotice(null);
    try {
      await claimsApi.deleteDocument(claimNumber, docId);
      setNotice(`Deleted ${filename}. Re-run the claim checks to refresh the assessment.`);
      await loadClaim(false);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDeletingDocumentId(null);
      setPendingDocument(null);
    }
  };

  return (
    <div>
      <PageHeader
        title={`Documents for ${claimNumber}`}
        subtitle="Review the files already attached, remove incorrect uploads, or add supporting evidence."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Claims', to: '/claims' },
          { label: claimNumber, to: `/claims/${claimNumber}` },
          { label: 'Documents' },
        ]}
        actions={
          <Link to={`/claims/${claimNumber}`} className="btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            Back to claim
          </Link>
        }
      />

      {error && (
        <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-900">
          <CheckCircle2 className="h-4 w-4 text-green-700" />
          {notice}
        </div>
      )}

      <section className="card mb-6 p-5" aria-labelledby="uploaded-documents-heading">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="uploaded-documents-heading" className="text-base font-bold text-slate-900">
              Uploaded documents ({claim?.documents.length ?? 0})
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              These files are currently part of this claim packet.
            </p>
          </div>
          {claim && (
            <div className="flex flex-wrap gap-2">
              <StatusBadge value={claim.stage} variant="stage" />
              <StatusBadge value={claim.current_owner} variant="owner" />
            </div>
          )}
        </div>

        <div className="mb-4 flex items-start gap-2 rounded-lg border border-indigo-100 bg-indigo-50 p-3 text-xs text-indigo-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <strong>Extraction coverage</strong> is the share of expected fields found for that document type.
            It is not a probability that the extracted values are correct; review the extracted details before
            relying on them.
          </p>
        </div>

        {loading && !claim && <p className="py-5 text-sm text-slate-600">Loading claim documents…</p>}
        {loading && claim && <p className="pb-3 text-xs text-slate-500">Refreshing document list…</p>}
        {!loading && claim?.documents.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
            <FileText className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-800">No documents uploaded yet</p>
            <p className="mt-1 text-xs text-slate-600">Add a file below to start the claim packet.</p>
          </div>
        )}

        {claim && claim.documents.length > 1 && (() => {
          const consolidated = buildConsolidatedSummary(claim);
          return (
            <div className="mb-5 rounded-xl border border-sky-200 bg-sky-50/70 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 pb-2.5">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Layers className="h-4 w-4 text-brand-ink" />
                  Consolidated summary across {consolidated.count} documents
                </div>
                <span className="rounded-full bg-white px-2.5 py-0.5 font-bold text-slate-800 ring-1 ring-sky-200">
                  Avg coverage: {formatPercent(consolidated.avgCoverage)} · Verified matches: {consolidated.matchesCount}
                </span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="font-bold text-slate-700">Document types</p>
                  <p className="mt-0.5 text-slate-900">{consolidated.docTypes.join(', ')}</p>
                </div>
                <div>
                  <p className="font-bold text-slate-700">Patient / Hospital</p>
                  <p className="mt-0.5 text-slate-900">
                    {consolidated.patientNames.join(', ') || '—'} · {consolidated.hospitals.join(', ') || '—'}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-slate-700">Diagnoses &amp; procedures</p>
                  <p className="mt-0.5 text-slate-900">
                    {[...consolidated.diagnoses, ...consolidated.procedures].slice(0, 4).join(', ') || '—'}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-slate-700">Combined billed total</p>
                  <p className="mt-0.5 font-extrabold text-slate-900">
                    {consolidated.totalBilled > 0 ? formatINR(consolidated.totalBilled) : '—'}
                  </p>
                </div>
              </div>
              {(consolidated.medications.length > 0 || consolidated.labFindings.length > 0) && (
                <p className="mt-2.5 text-slate-800">
                  {consolidated.medications.length > 0 && (
                    <span><strong>Medications:</strong> {consolidated.medications.slice(0, 6).join(', ')}. </span>
                  )}
                  {consolidated.labFindings.length > 0 && (
                    <span><strong>Lab findings:</strong> {consolidated.labFindings.slice(0, 4).join('; ')}.</span>
                  )}
                </p>
              )}
              {consolidated.mismatches.length > 0 && (
                <div className="mt-3 rounded-lg border border-rose-300 bg-rose-50 p-2.5 text-rose-900">
                  <p className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Claim verification mismatches ({consolidated.mismatches.length})
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {consolidated.mismatches.map((m, i) => (
                      <li key={i}><strong>{m.filename}:</strong> {m.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          );
        })()}

        <div className="divide-y divide-slate-200">
          {claim?.documents.map((doc) => {
            const coverage = getDocumentExtractionCoverage(doc.doc_type, doc.extracted_data, doc.raw_text);
            const visibleFields = Object.entries(doc.extracted_data || {}).filter(
              ([key]) => !HIDDEN_EXTRACTION_FIELDS.has(key),
            );
            const validations = buildClientValidationFallback(claim, doc);
            const deleting = deletingDocumentId === doc.id;

            return (
              <article key={doc.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-indigo-600" />
                      <h3 className="break-all text-sm font-bold text-slate-900">{doc.filename}</h3>
                      <StatusBadge value={doc.doc_type} variant="owner" />
                      {doc.is_handwritten_or_scanned && (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                          Scanned
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">Uploaded {formatDateTime(doc.uploaded_at)}</p>
                    <p
                      className="mt-2 text-xs font-semibold text-slate-700"
                      title="Field coverage is estimated from values extracted for this document type; it is not verified accuracy."
                    >
                      Extraction coverage: {formatPercent(coverage.score)} ({coverage.detected}/{coverage.expected} expected fields found)
                    </p>
                  </div>
                  {canManageDocuments && (
                    <ActionMenu
                      label={`More actions for ${doc.filename}`}
                      items={[{
                        label: deleting ? 'Deleting document…' : 'Delete document',
                        icon: Trash2,
                        destructive: true,
                        disabled: deletingDocumentId !== null,
                        onSelect: () => handleDeleteDocument(doc.id, doc.filename),
                      }]}
                    />
                  )}
                </div>

                {validations.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {validations.map((chk, idx) => (
                      <span
                        key={idx}
                        title={chk.message}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                          chk.status === 'MATCH'
                            ? 'bg-emerald-100 text-emerald-900'
                            : chk.status === 'MISMATCH'
                              ? 'bg-rose-100 text-rose-900'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {chk.status === 'MATCH' ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : chk.status === 'MISMATCH' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : null}
                        {chk.label}: {chk.status === 'MATCH' ? 'Verified' : chk.status === 'MISMATCH' ? chk.message : chk.document_value}
                      </span>
                    ))}
                  </div>
                )}

                {doc.extraction_warnings?.length > 0 && (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <strong>Review needed:</strong> {doc.extraction_warnings.join(' · ')}
                  </div>
                )}

                <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50">
                  <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-indigo-800">
                    View extracted fields and document text
                  </summary>
                  <div className="grid gap-4 border-t border-slate-200 p-3 lg:grid-cols-2">
                    <div>
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                        Extracted fields
                      </h4>
                      {visibleFields.length > 0 ? (
                        <dl className="space-y-2 text-xs">
                          {visibleFields.map(([key, value]) => (
                            <div key={key} className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-3 border-b border-slate-200 pb-1.5 last:border-0">
                              <dt className="font-semibold text-slate-700">{formatLabel(key)}</dt>
                              <dd className="break-words text-slate-800">
                                {value == null
                                  ? '—'
                                  : Array.isArray(value)
                                    ? value.map((item) => typeof item === 'object' ? JSON.stringify(item) : String(item)).join(', ')
                                    : typeof value === 'object'
                                      ? JSON.stringify(value)
                                      : String(value)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="text-xs text-slate-600">No structured fields were extracted.</p>
                      )}
                    </div>
                    <div>
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                        Extracted text
                      </h4>
                      <SpeakAloud text={doc.raw_text || ''} className="mb-2" />
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-slate-700">
                        {doc.raw_text || 'No readable text was extracted.'}
                      </pre>
                    </div>
                  </div>
                </details>
              </article>
            );
          })}
        </div>
      </section>

      {canManageDocuments ? (
        <section className="card p-5" aria-labelledby="add-document-heading">
          <div className="mb-4">
            <h2 id="add-document-heading" className="text-base font-bold text-slate-900">Add supporting evidence</h2>
            <p className="mt-1 text-xs text-slate-600">
              Select several files to add them together, or paste document text. Choose one type for the selected files.
            </p>
          </div>

          <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Document input method">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'file'}
              onClick={() => { setMode('file'); setError(null); }}
              className={mode === 'file' ? 'btn-primary py-2 text-xs' : 'btn-secondary py-2 text-xs'}
            >
              <UploadCloud className="h-4 w-4" />
              Upload a file
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'text'}
              onClick={() => { setMode('text'); setError(null); }}
              className={mode === 'text' ? 'btn-primary py-2 text-xs' : 'btn-secondary py-2 text-xs'}
            >
              <FileText className="h-4 w-4" />
              Paste text instead
            </button>
          </div>

          {mode === 'file' ? (
            <form onSubmit={handleFileUpload} className="max-w-3xl space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="file-doc-type" className="label-field">Document type *</label>
                  <select
                    id="file-doc-type"
                    required
                    value={fileDocType}
                    onChange={(e) => setFileDocType(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Choose a type</option>
                    {DOC_TYPES.filter((type) => type !== 'AUTO').map((type) => (
                      <option key={type} value={type}>{formatLabel(type)}</option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-xs text-slate-600">
                Supported: PDF, TXT, MD, CSV, JSON, PNG, JPG, JPEG, and WEBP. A scanned PDF needs selectable/OCR text; otherwise upload a clear page image with AI reading enabled.
              </p>
              <MultiFileUpload
                files={selectedFiles}
                onFilesChange={(nextFiles) => {
                  setSelectedFiles(nextFiles);
                  const remainingKeys = new Set(nextFiles.map(getUploadFileKey));
                  setFileProgress((current) =>
                    Object.fromEntries(Object.entries(current).filter(([key]) => remainingKeys.has(key))),
                  );
                }}
                disabled={uploadingFile}
                progress={fileProgress}
                onValidationError={setError}
              />
              <details className="rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer text-xs font-semibold text-slate-700">Optional extraction settings</summary>
                <div className="mt-3 flex flex-wrap gap-4 text-xs font-medium text-slate-700">
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={fileScanned} onChange={(e) => setFileScanned(e.target.checked)} />
                    This is scanned or handwritten
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={fileUseLlm} onChange={(e) => setFileUseLlm(e.target.checked)} />
                    Use AI to read the document
                  </label>
                </div>
              </details>
              <button
                type="submit"
                disabled={
                  uploadingFile ||
                  !fileDocType ||
                  !selectedFiles.some((file) => fileProgress[getUploadFileKey(file)]?.status !== 'success')
                }
                className="btn-primary"
              >
                <UploadCloud className="h-4 w-4" />
                {uploadingFile ? 'Uploading…' : 'Upload documents'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleTextUpload} className="max-w-3xl space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="text-doc-type" className="label-field">Document type *</label>
                  <select
                    id="text-doc-type"
                    required
                    value={textDocType}
                    onChange={(e) => setTextDocType(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Choose a type</option>
                    {DOC_TYPES.filter((type) => type !== 'AUTO').map((type) => (
                      <option key={type} value={type}>{formatLabel(type)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="text-document-filename" className="label-field">Document name</label>
                  <input
                    id="text-document-filename"
                    type="text"
                    value={textFilename}
                    onChange={(e) => setTextFilename(e.target.value)}
                    maxLength={255}
                    className="input-field"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="document-raw-text" className="label-field">Paste document text *</label>
                <textarea
                  id="document-raw-text"
                  required
                  rows={8}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Paste text from a bill, discharge summary, test result, prescription, or policy…"
                  className="input-field font-mono text-xs"
                />
              </div>
              <details className="rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer text-xs font-semibold text-slate-700">Optional extraction settings</summary>
                <div className="mt-3 flex flex-wrap gap-4 text-xs font-medium text-slate-700">
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={textScanned} onChange={(e) => setTextScanned(e.target.checked)} />
                    Text came from a scan or handwritten document
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={textUseLlm} onChange={(e) => setTextUseLlm(e.target.checked)} />
                    Use AI to help extract fields
                  </label>
                </div>
              </details>
              <button
                type="submit"
                disabled={uploadingText || !rawText.trim() || !textDocType}
                className="btn-primary"
              >
                <FileText className="h-4 w-4" />
                {uploadingText ? 'Adding text…' : 'Add document text'}
              </button>
            </form>
          )}
        </section>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          You can review this claim’s documents. Only the patient, hospital desk, or administrator can upload or delete them.
        </div>
      )}
      {pendingDocument && (
        <ConfirmDialog
          title="Delete document?"
          message={`Permanently delete "${pendingDocument.filename}" from claim ${claimNumber}?`}
          confirmLabel="Delete document"
          variant="danger"
          onConfirm={confirmDeleteDocument}
          onCancel={() => setPendingDocument(null)}
        />
      )}
    </div>
  );
};
