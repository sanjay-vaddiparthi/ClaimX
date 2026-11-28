import React, { useEffect, useState } from 'react';
import { Search, Sparkles } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { claimsApi, extractErrorMessage, ingestionApi } from '../services/api';
import type { ClaimSummary, VectorSearchResponse } from '../types/api';
import { DOC_TYPES, formatLabel } from '../utils/format';

export const SemanticSearchPage: React.FC = () => {
  const [claims, setClaims] = useState<ClaimSummary[]>([]);

  const [query, setQuery] = useState('Are room charges covered by this policy?');
  const [collection, setCollection] = useState<'all' | 'claims' | 'knowledge_base'>('all');
  const [claimFilter, setClaimFilter] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [topK, setTopK] = useState(5);

  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<VectorSearchResponse | null>(null);

  useEffect(() => {
    claimsApi.list().then(setClaims).catch((err) => setError(extractErrorMessage(err)));
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const data = await ingestionApi.search({
        query: query.trim(),
        collection,
        claim_id_or_number: claimFilter || null,
        doc_type: docTypeFilter || null,
        top_k: topK,
      });
      setResponse(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSearching(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Search claim and policy information"
        subtitle="Find details in uploaded claim documents, insurance policies, and care guidelines."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Search records' }]}
      />

      <form onSubmit={handleSearch} className="card mb-6 space-y-4 p-5">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
            <input
              type="text"
              required
              minLength={2}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask a question or enter a phrase to find…"
              className="input-field pl-10"
            />
          </div>
          <button type="submit" disabled={searching} className="btn-primary px-6">
            <Sparkles className="h-4 w-4" />
            {searching ? 'Searching…' : 'Search'}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label-field">Search in</label>
            <select
              value={collection}
              onChange={(e) => setCollection(e.target.value as 'all' | 'claims' | 'knowledge_base')}
              className="input-field"
            >
              <option value="all">Everything</option>
              <option value="claims">Claim documents</option>
              <option value="knowledge_base">Policies and care guidelines</option>
            </select>
          </div>
          <div>
            <label className="label-field">Limit to one claim (optional)</label>
            <select
              value={claimFilter}
              onChange={(e) => setClaimFilter(e.target.value)}
              className="input-field"
            >
              <option value="">All claims</option>
              {claims.map((c) => (
                <option key={c.id} value={c.claim_number}>
                  {c.claim_number} — {c.patient_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-field">Document type (optional)</label>
            <select
              value={docTypeFilter}
              onChange={(e) => setDocTypeFilter(e.target.value)}
              className="input-field"
            >
              <option value="">Any type</option>
              {DOC_TYPES.filter((d) => d !== 'AUTO').map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-field">Number of results ({topK})</label>
            <input
              type="range"
              min={1}
              max={20}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="mt-2.5 w-full accent-[#2563EB]"
            />
          </div>
        </div>
      </form>

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      {response && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-900">
            <span>Found <strong>{response.total_hits}</strong> possible matches.</span>
          </div>

          {response.hits.map((hit, idx) => (
            <div key={`${hit.chunk_id}-${idx}`} className="card p-5">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-[#2563EB] px-2.5 py-0.5 font-mono text-xs font-bold text-[#FFFFFF]">
                    #{idx + 1}
                  </span>
                  <span className="rounded-md border border-blue-200 bg-blue-100 px-2.5 py-0.5 font-mono text-xs font-bold text-blue-900">
                    {hit.collection}
                  </span>
                </div>
                <span className="rounded-full bg-[#2563EB] px-3 py-0.5 text-xs font-bold text-[#FFFFFF]">
                  Match: {(hit.similarity_score * 100).toFixed(1)}%
                </span>
              </div>
              <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-900">
                {hit.text}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {Object.entries(hit.metadata || {}).map(([k, v]) => (
                  <span
                    key={k}
                    className="rounded-md border border-[#2563EB]/15 bg-[#FFFFFF] px-2 py-0.5 text-[11px] text-slate-700"
                  >
                    {formatLabel(k)}: {String(v)}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
