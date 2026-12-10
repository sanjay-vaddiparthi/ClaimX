import React, { useCallback, useEffect, useState } from 'react';
import { Lock, MessageSquare, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { commentsApi, extractErrorMessage } from '../services/api';
import type { ClaimComment } from '../types/api';
import { formatDateTime, formatLabel } from '../utils/format';

interface ClaimDiscussionPanelProps {
  claimNumber: string;
}

export const ClaimDiscussionPanel: React.FC<ClaimDiscussionPanelProps> = ({ claimNumber }) => {
  const { user } = useAuth();
  const isStaff = user?.role !== 'PATIENT';
  const [comments, setComments] = useState<ClaimComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState<'ALL' | 'INTERNAL'>('ALL');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadComments = useCallback(async () => {
    try {
      const data = await commentsApi.list(claimNumber);
      setComments(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [claimNumber]);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await commentsApi.create(claimNumber, {
        body: body.trim(),
        visibility: isStaff ? visibility : 'ALL',
      });
      setComments((prev) => [...prev, created]);
      setBody('');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card mt-6 p-5" aria-labelledby="claim-discussion-heading">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-brand-ink" />
          <h2 id="claim-discussion-heading" className="text-base font-bold text-slate-900">
            Claim discussion ({comments.length})
          </h2>
        </div>
        <button
          type="button"
          onClick={loadComments}
          className="text-xs font-semibold text-blue-800 hover:underline"
        >
          Refresh thread
        </button>
      </div>

      {error && (
        <div role="alert" className="mb-3 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      <div className="mb-4 max-h-80 space-y-3 overflow-y-auto pr-1">
        {loading ? (
          <p className="text-xs text-slate-500">Loading discussion…</p>
        ) : comments.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-600">
            No comments yet. Use this thread to coordinate between the patient, hospital desk, and claims reviewer.
          </p>
        ) : (
          comments.map((comment) => (
            <div
              key={comment.id}
              className={`rounded-xl border p-3.5 ${
                comment.visibility === 'INTERNAL'
                  ? 'border-amber-200 bg-amber-50/70'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-900">{comment.author_name}</span>
                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700 ring-1 ring-slate-200">
                    {formatLabel(comment.author_role)}
                  </span>
                  {comment.visibility === 'INTERNAL' && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                      <Lock className="h-2.5 w-2.5" />
                      Staff internal
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-500">{formatDateTime(comment.created_at)}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{comment.body}</p>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3 border-t border-slate-200 pt-4">
        <textarea
          rows={2}
          required
          className="input-field"
          placeholder="Add a comment or follow-up note…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          {isStaff ? (
            <div className="flex items-center gap-3 text-xs font-semibold text-slate-700">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="comment-visibility"
                  checked={visibility === 'ALL'}
                  onChange={() => setVisibility('ALL')}
                />
                Visible to patient &amp; staff
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="comment-visibility"
                  checked={visibility === 'INTERNAL'}
                  onChange={() => setVisibility('INTERNAL')}
                />
                Internal staff only
              </label>
            </div>
          ) : (
            <span className="text-xs text-slate-500">Visible to your hospital desk and insurance team</span>
          )}
          <button type="submit" disabled={submitting || !body.trim()} className="btn-primary">
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Posting…' : 'Post comment'}
          </button>
        </div>
      </form>
    </section>
  );
};
