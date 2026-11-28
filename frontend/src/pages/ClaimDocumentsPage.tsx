import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  FileCode2,
  FileText,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { claimsApi, extractErrorMessage } from '../services/api';
import type { ClaimDetail } from '../types/api';
import { DOC_TYPES, formatDateTime, formatLabel, formatPercent } from '../utils/format';

export const ClaimDocumentsPage: React.FC = () => {
  const { user } = useAuth();
  const { claimNumber = '' } = useParams();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // File upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDocType, setFileDocType] = useState('BILL');
  const [fileScanned, setFileScanned] = useState(false);
  const [fileUseLlm, setFileUseLlm] = useState(true);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Raw text ingestion state
  const [textDocType, setTextDocType] = useState('DISCHARGE_SUMMARY');
  const [textFilename, setTextFilename] = useState('document.txt');
  const [rawText, setRawText] = useState('');
  const [textScanned, setTextScanned] = useState(false);
  const [textUseLlm, setTextUseLlm] = useState(true);
  const [uploadingText, setUploadingText] = useState(false);

  const loadClaim = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await claimsApi.getDetail(claimNumber);
      setClaim(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClaim();
  }, [claimNumber]);

  const handleFileUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setUploadingFile(true);
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('doc_type', fileDocType);
      formData.append('is_handwritten_or_scanned', String(fileScanned));
      formData.append('use_llm', String(fileUseLlm));
      const doc = await claimsApi.uploadFileDocument(claimNumber, formData);
      setSelectedFile(null);
      setNotice(`Added ${doc.filename}. AI certainty: ${formatPercent(doc.extraction_confidence)}.`);
      await loadClaim();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploadingFile(false);
    }
  };

  const handleTextUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim()) return;
    setUploadingText(true);
    setError(null);
    setNotice(null);
    try {
      const doc = await claimsApi.ingestTextDocument(
        claimNumber,
        {
          doc_type: textDocType,
          filename: textFilename.trim() || 'document.txt',
          raw_text: rawText,
          is_handwritten_or_scanned: textScanned,
        },
        textUseLlm
      );
      setRawText('');
      setNotice(`Added text from ${doc.filename}.`);
      await loadClaim();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploadingText(false);
    }
  };

  const handleDeleteDoc = async (docId: string, filename: string) => {
    if (!window.confirm(`Delete document '${filename}' from claim ${claimNumber}?`)) return;
    setError(null);
    try {
      await claimsApi.deleteDocument(claimNumber, docId);
      setNotice(`Removed ${filename}.`);
      await loadClaim();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title={`Documents for ${claimNumber}`}
        subtitle="Add a hospital bill, discharge summary, prescription, test result, or insurance policy."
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

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}
      {notice && (
        <div role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-900">
          <CheckCircle2 className="h-4 w-4 text-green-700" />
          {notice}
        </div>
      )}

      {/* Upload Forms */}
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        {/* Single File Upload */}
        <form onSubmit={handleFileUpload} className="card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UploadCloud className="h-5 w-5 text-slate-900" />
            <h2 className="text-base font-bold text-slate-900">Add a document</h2>
          </div>
          <div>
            <label className="label-field">What kind of document is this?</label>
            <select value={fileDocType} onChange={(e) => setFileDocType(e.target.value)} className="input-field">
              {DOC_TYPES.filter((d) => d !== 'AUTO').map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-field">Choose a file (PDF, photo, or document)</label>
            <input
              type="file"
              required
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="input-field file:mr-3 file:rounded-md file:border-0 file:bg-[#2563EB] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#FFFFFF]"
            />
          </div>
          <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-900">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={fileScanned}
                onChange={(e) => setFileScanned(e.target.checked)}
              />
              This is a scan or handwritten document
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={fileUseLlm}
                onChange={(e) => setFileUseLlm(e.target.checked)}
              />
              Use AI to read the document
            </label>
          </div>
          <button type="submit" disabled={uploadingFile || !selectedFile} className="btn-primary w-full">
            <UploadCloud className="h-4 w-4" />
            {uploadingFile ? 'Adding document…' : 'Add document'}
          </button>
        </form>

        {/* Add text copied from a document */}
        <form onSubmit={handleTextUpload} className="card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-5 w-5 text-slate-900" />
            <h2 className="text-base font-bold text-slate-900">Add text from a document</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label-field">What kind of document is this?</label>
              <select value={textDocType} onChange={(e) => setTextDocType(e.target.value)} className="input-field">
                {DOC_TYPES.filter((d) => d !== 'AUTO').map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-field">Filename</label>
              <input
                type="text"
                value={textFilename}
                onChange={(e) => setTextFilename(e.target.value)}
                className="input-field"
              />
            </div>
          </div>
          <div>
            <label className="label-field">Document text *</label>
            <textarea
              required
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste text from a discharge summary, bill, test result, or policy…"
              className="input-field font-mono text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-900">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={textScanned}
                onChange={(e) => setTextScanned(e.target.checked)}
              />
              This is a scan or handwritten document
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={textUseLlm}
                onChange={(e) => setTextUseLlm(e.target.checked)}
              />
              Use AI to read the document
            </label>
          </div>
          <button type="submit" disabled={uploadingText || !rawText.trim()} className="btn-navy w-full">
            <FileText className="h-4 w-4" />
            {uploadingText ? 'Reading document…' : 'Read and add document'}
          </button>
        </form>
      </div>

      {/* Existing Documents List */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-slate-900">
          Added documents ({claim?.documents.length ?? 0})
        </h2>
        {loading && !claim && <div className="card p-6 text-sm text-slate-600">Loading documents…</div>}
        {claim?.documents.map((doc) => (
          <div key={doc.id} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{doc.filename}</span>
                  <StatusBadge value={doc.doc_type} variant="owner" />
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                    AI certainty: {formatPercent(doc.extraction_confidence)}
                  </span>
                  {doc.is_handwritten_or_scanned && (
                    <span className="rounded-full bg-[#2563EB] px-2.5 py-0.5 text-xs font-semibold text-[#FFFFFF]">
                      Scanned
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600">Added {formatDateTime(doc.uploaded_at)}</p>
              </div>
              {(user?.role === 'HOSPITAL_DESK' || user?.role === 'ADMIN') && (
                <button
                  type="button"
                  onClick={() => handleDeleteDoc(doc.id, doc.filename)}
                  className="btn-danger py-1.5 text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>

            {doc.extraction_warnings?.length > 0 && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <strong>Please check:</strong> {doc.extraction_warnings.join(' · ')}
              </div>
            )}

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-900">Information found</p>
                <dl className="max-h-56 space-y-2 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  {Object.entries(doc.extracted_data || {}).map(([key, value]) => (
                    <div key={key} className="flex flex-wrap justify-between gap-2 border-b border-[#2563EB]/10 pb-1.5 last:border-0">
                      <dt className="font-semibold text-slate-900">{formatLabel(key)}</dt>
                      <dd className="text-right text-slate-700">
                        {value == null
                          ? '—'
                          : Array.isArray(value)
                            ? value.join(', ')
                            : typeof value === 'object'
                              ? JSON.stringify(value)
                              : String(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-900">Document text</p>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                  {doc.raw_text || '—'}
                </pre>
              </div>
            </div>
          </div>
        ))}
        {!loading && claim && claim.documents.length === 0 && (
          <div className="card p-8 text-center text-sm text-slate-600">
            No documents added yet. Choose a file or paste text above.
          </div>
        )}
      </div>
    </div>
  );
};
