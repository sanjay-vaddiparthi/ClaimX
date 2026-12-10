import React, { useState } from 'react';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatLabel } from '../utils/format';

interface WelcomeBannerProps {
  name: string;
  role: string;
  userId: string;
  pendingCount: number;
  actionTo: string;
  actionLabel: string;
}

const roleCopy: Record<string, (count: number) => string> = {
  PATIENT: (count) =>
    count > 0
      ? `You have ${count} claim${count === 1 ? '' : 's'} to check. See the latest update or send us the information we requested.`
      : 'Track your claim progress, upload supporting documents, or ask us a question.',
  HOSPITAL_DESK: (count) =>
    count > 0
      ? `${count} claim${count === 1 ? '' : 's'} need follow-up. Review the latest requests and keep each case moving.`
      : 'Submit a claim or add documents to help the review team move cases forward.',
  CLAIMS_REVIEWER: (count) =>
    count > 0
      ? `${count} claim${count === 1 ? '' : 's'} are waiting for your review. Open your queue to see the next steps.`
      : 'Your review queue is clear. You can check open cases or search claim records.',
  ADMIN: (count) =>
    `${count} claim${count === 1 ? '' : 's'} currently need attention. Monitor operations and keep your team and reference data up to date.`,
};

export const WelcomeBanner: React.FC<WelcomeBannerProps> = ({
  name,
  role,
  userId,
  pendingCount,
  actionTo,
  actionLabel,
}) => {
  const storageKey = `claimx:welcome-dismissed:${userId}`;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem(storageKey) === 'true';
    } catch {
      return false;
    }
  });

  if (dismissed) return null;

  const dismiss = () => {
    try {
      window.sessionStorage.setItem(storageKey, 'true');
    } catch {
      // Session storage can be unavailable in private browsing contexts.
    }
    setDismissed(true);
  };

  const greetingName = name.trim().split(/\s+/)[0] || 'there';
  const copy = roleCopy[role]?.(pendingCount) || 'Your workspace is ready.';

  return (
    <section className="mb-6 flex flex-col gap-4 rounded-2xl border border-sky-200 bg-gradient-to-r from-sky-50 via-white to-emerald-50 p-5 shadow-card sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-brand-ink">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{formatLabel(role)} workspace</p>
          <h2 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900">Welcome back, {greetingName}</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-700">{copy}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:justify-end">
        <Link to={actionTo} className="btn-primary">
          {actionLabel}
          <ArrowRight className="h-4 w-4" />
        </Link>
        <button type="button" onClick={dismiss} className="btn-secondary px-2.5" aria-label="Dismiss welcome message">
          <X className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
};
