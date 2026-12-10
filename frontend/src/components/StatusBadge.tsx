import React from 'react';
import { AlertCircle, CheckCircle2, Circle, Clock3, XCircle } from 'lucide-react';
import { formatLabel } from '../utils/format';

interface BadgeProps {
  value: string | null | undefined;
  variant?: 'stage' | 'priority' | 'owner' | 'decision' | 'neutral';
  className?: string;
}

export const StatusBadge: React.FC<BadgeProps> = ({ value, variant = 'stage', className = '' }) => {
  const raw = (value || 'UNKNOWN').toUpperCase();
  const isApproved =
    raw.includes('APPROVED') ||
    raw === 'SETTLED' ||
    raw === 'COVERED' ||
    raw === 'APPROPRIATE' ||
    raw === 'CLEAN' ||
    raw === 'PASS' ||
    raw === 'AUTO_APPROVE';
  const isActionNeeded = ['QUERY_RAISED', 'QUERY_RECOMMENDED', 'PARTIAL', 'PARTIAL_APPROVE', 'WARNING', 'EXCESSIVE', 'FLAGGED'].includes(raw);
  const isRejected = ['REJECTED', 'EXCLUDED', 'DENIED', 'FAILED', 'HIGH_RISK'].includes(raw);
  const statusIcon = isApproved
    ? CheckCircle2
    : isActionNeeded
      ? AlertCircle
      : isRejected
        ? XCircle
        : raw === 'UNKNOWN' || raw === 'DRAFT'
          ? Circle
          : Clock3;
  const patientLabels: Record<string, string> = {
    PRE_AUTH_SUBMITTED: 'Submitted',
    DISCHARGE_SUBMITTED: 'Submitted',
    AI_TRIAGE: 'Under review',
    HUMAN_REVIEW: 'Under review',
    NEEDS_HUMAN_REVIEW: 'Under review',
    QUERY_RAISED: 'Action needed',
    PRE_AUTH_APPROVED: 'Approved',
    DISCHARGE_APPROVED: 'Approved',
    PARTIALLY_APPROVED: 'Partly approved',
    PARTIAL_APPROVED: 'Partly approved',
    REJECTED: 'Not approved',
    SETTLED: 'Paid',
  };
  const ownerLabels: Record<string, string> = {
    INSURER_AI_COPILOT: 'Review team',
    CLAIMS_REVIEWER: 'Claims reviewer',
    HOSPITAL_DESK: 'Hospital team',
    PATIENT: 'Policyholder',
    TPA_SETTLEMENT: 'Payment team',
    COMPLETED: 'Completed',
  };

  let styles = 'border-slate-200 bg-slate-50 text-slate-700';

  if (variant === 'stage' || variant === 'decision') {
    if (
      isApproved
    ) {
      styles = 'border-emerald-200 bg-emerald-50 text-emerald-800';
    } else if (
      isActionNeeded
    ) {
      styles = 'border-amber-200 bg-amber-50 text-amber-900';
    } else if (
      raw === 'REJECTED' ||
      raw === 'EXCLUDED' ||
      raw === 'DENIED' ||
      raw === 'FAILED' ||
      raw === 'HIGH_RISK'
    ) {
      styles = 'border-rose-200 bg-rose-50 text-rose-800';
    } else if (raw === 'DRAFT' || raw === 'UNKNOWN') {
      styles = 'border-slate-200 bg-slate-50 text-slate-700';
    } else {
      styles = 'border-sky-200 bg-sky-50 text-sky-900';
    }
  } else if (variant === 'priority') {
    if (raw === 'URGENT') {
      styles = 'border-rose-700 bg-rose-600 text-white';
    } else if (raw === 'HIGH') {
      styles = 'border-amber-200 bg-amber-50 text-amber-900';
    } else if (raw === 'NORMAL') {
      styles = 'border-indigo-200 bg-indigo-50 text-indigo-800';
    } else {
      styles = 'border-slate-200 bg-slate-50 text-slate-700';
    }
  } else if (variant === 'owner') {
    styles = 'border-cyan-200 bg-cyan-50 text-cyan-900';
  }

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-tight whitespace-nowrap shadow-sm ${styles} ${className}`}
    >
      {(variant === 'stage' || variant === 'decision') &&
        React.createElement(statusIcon, { className: 'mr-1 h-3.5 w-3.5 shrink-0', 'aria-hidden': true })}
      {variant === 'owner' ? ownerLabels[raw] || formatLabel(raw) : patientLabels[raw] || formatLabel(raw)}
    </span>
  );
};
