import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileJson, Library, Search, UploadCloud } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { getUploadFileKey, MultiFileUpload, type UploadFileProgress } from '../components/MultiFileUpload';
import { extractErrorMessage, ingestionApi } from '../services/api';
import type { KnowledgeBaseIngestResponse } from '../types/api';

export const KnowledgeBaseUploadPage: React.FC = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [category, setCategory] = useState('POLICY_DOCUMENT');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<KnowledgeBaseIngestResponse[]>([]);
  const [fileProgress, setFileProgress] = useState<Record<string, UploadFileProgress>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pendingFiles = files.filter((selected) => fileProgress[getUploadFileKey(selected)]?.status !== 'success');
    if (pendingFiles.length === 0) return;
    setUploading(true);
    setError(null);
    setResults([]);
    setFileProgress((current) => ({
      ...current,
      ...Object.fromEntries(
        pendingFiles.map((selected) => [getUploadFileKey(selected), { status: 'uploading', progress: 0 }]),
      ),
    }));

    const errors: string[] = [];
    for (const selected of pendingFiles) {
      const key = getUploadFileKey(selected);
      try {
        const formData = new FormData();
        formData.append('file', selected);
        formData.append('category', category);
        const data = await ingestionApi.uploadKnowledgeBase(formData, (loaded) => {
          setFileProgress((current) => ({
            ...current,
            [key]: {
              status: 'uploading',
              progress: Math.min(99, Math.round((loaded / selected.size) * 100)),
            },
          }));
        });
        setResults((current) => [...current, data]);
        setFileProgress((current) => ({ ...current, [key]: { status: 'success', progress: 100 } }));
      } catch (err) {
        const message = extractErrorMessage(err);
        errors.push(`${selected.name}: ${message}`);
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
    if (errors.length > 0) setError(errors.join(' '));
    setUploading(false);
  };

  const updateFiles = (nextFiles: File[]) => {
    setFiles(nextFiles);
    const selectedKeys = new Set(nextFiles.map(getUploadFileKey));
    setFileProgress((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => selectedKeys.has(key))),
    );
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
          <div className="sm:col-span-2">
            <label className="label-field">Choose reference documents *</label>
            <MultiFileUpload
              files={files}
              onFilesChange={updateFiles}
              accept=".pdf,.txt,.md,.json,.csv"
              disabled={uploading}
              progress={fileProgress}
              onValidationError={setError}
              helperText="PDF, text, Markdown, CSV, or JSON files · up to 25 MB each"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={uploading || !files.some((selected) => fileProgress[getUploadFileKey(selected)]?.status !== 'success')}
            className="btn-primary px-6"
          >
            <Library className="h-4 w-4" />
            {uploading ? 'Adding documents…' : 'Add reference documents'}
          </button>
        </div>
      </form>

      {results.length > 0 && (
        <div className="card p-6">
          <div className="flex items-center gap-2 text-slate-900">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900">
              {results.length} reference document{results.length === 1 ? '' : 's'} added
            </h2>
          </div>
          <ul className="mt-4 space-y-2">
            {results.map((result, index) => (
              <li key={`${result.source_name}-${index}`} className="rounded-lg bg-slate-50 p-3 text-sm">
                <span className="font-semibold text-slate-900">{result.source_name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
