import React, { useEffect, useState } from 'react';
import { Check, Copy, Link2, Share2, Trash2, X } from 'lucide-react';
import { extractErrorMessage, shareLinksApi } from '../services/api';
import type { ShareLink } from '../types/api';
import { formatDateTime } from '../utils/format';

interface ShareClaimModalProps {
  claimNumber: string;
  open: boolean;
  onClose: () => void;
}

export const ShareClaimModal: React.FC<ShareClaimModalProps> = ({ claimNumber, open, onClose }) => {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [hours, setHours] = useState(72);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLinks = async () => {
    setLoading(true);
    setError(null);
    try {
      setLinks(await shareLinksApi.list(claimNumber));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) loadLinks();
  }, [open, claimNumber]);

  if (!open) return null;

  const buildPublicUrl = (token: string) => `${window.location.origin}/claims/public/${token}`;

  const handleCreate = async () => {
    setCreating(true);
    setError(null);
    try {
      const created = await shareLinksApi.create(claimNumber, hours);
      setLinks((prev) => [created, ...prev]);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (link: ShareLink) => {
    await navigator.clipboard.writeText(buildPublicUrl(link.token));
    setCopiedId(link.id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  const handleRevoke = async (linkId: string) => {
    try {
      await shareLinksApi.revoke(claimNumber, linkId);
      setLinks((prev) => prev.filter((item) => item.id !== linkId));
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="card w-full max-w-lg p-6">
        <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Share2 className="h-5 w-5 text-brand-ink" />
            <h3 className="text-base font-bold text-slate-900">Share read-only timeline — {claimNumber}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close share dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-4 text-xs leading-relaxed text-slate-600">
          Create a temporary read-only link for family members or caregivers. No sign-in is required, and sensitive contact/internal notes are hidden.
        </p>

        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        <div className="mb-5 flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <label className="label-field">Link expires in</label>
            <select
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              className="input-field"
            >
              <option value={24}>24 hours</option>
              <option value={72}>3 days (recommended)</option>
              <option value={168}>7 days</option>
              <option value={720}>30 days</option>
            </select>
          </div>
          <button type="button" onClick={handleCreate} disabled={creating} className="btn-primary">
            <Link2 className="h-4 w-4" />
            {creating ? 'Generating…' : 'Create share link'}
          </button>
        </div>

        <div className="max-h-64 space-y-2.5 overflow-y-auto">
          {loading ? (
            <p className="text-xs text-slate-500">Loading active links…</p>
          ) : links.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
              No active share links for this claim.
            </p>
          ) : (
            links.map((link) => (
              <div key={link.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-mono text-xs text-slate-800">{buildPublicUrl(link.token)}</p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopy(link)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-sky-50"
                    >
                      {copiedId === link.id ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedId === link.id ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRevoke(link.id)}
                      className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-700 hover:bg-rose-50"
                      title="Revoke link"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-600">
                  Created by {link.created_by} · Expires {formatDateTime(link.expires_at)}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
