import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileJson, Library, Search, UploadCloud } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { extractErrorMessage, ingestionApi } from '../services/api';
import type { KnowledgeBaseIngestResponse } from '../types/api';

export const KnowledgeBaseUploadPage: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState('POLICY_DOCUMENT');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<KnowledgeBaseIngestResponse | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError(null);
    setResult(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('category', category);
      const data = await ingestionApi.uploadKnowledgeBase(formData);
      setResult(data);
      setFile(null);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Reference documents"
        subtitle="Add insurance policies, care guidelines, and hospital price lists for claim checks."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Upload documents', to: '/ingestion' },
          { label: 'Reference documents' },
        ]}
        actions={
          <>
            <Link to="/ingestion" className="btn-secondary">
              <UploadCloud className="h-4 w-4" />
              Upload claim documents
            </Link>
            <Link to="/ingestion/structured" className="btn-secondary">
              <FileJson className="h-4 w-4" />
              Import claim details
            </Link>
            <Link to="/search" className="btn-soft">
              <Search className="h-4 w-4" />
              Search reference information
            </Link>
          </>
        }
      />

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      <form onSubmit={handleSubmit} className="card mb-6 space-y-5 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label-field">Document type</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-field">
              <option value="POLICY_DOCUMENT">Insurance policy</option>
              <option value="CLINICAL_GUIDELINE">Care guideline</option>
              <option value="TARIFF_SCHEDULE">Hospital price list</option>
            </select>
          </div>
          <div>
            <label className="label-field">Choose a file (PDF, text, or spreadsheet) *</label>
            <input
              type="file"
              required
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="input-field file:mr-3 file:rounded-md file:border-0 file:bg-[#2563EB] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#FFFFFF]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={uploading || !file} className="btn-primary px-6">
            <Library className="h-4 w-4" />
            {uploading ? 'Adding document…' : 'Add reference document'}
          </button>
        </div>
      </form>

      {result && (
        <div className="card p-6">
          <div className="flex items-center gap-2 text-slate-900">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900">Reference document added</h2>
          </div>
          <dl className="mt-4 grid gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="font-bold text-slate-900">File name</dt>
              <dd className="mt-1 font-semibold text-slate-900">{result.source_name}</dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
};
