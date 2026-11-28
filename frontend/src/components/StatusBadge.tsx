import React from 'react';
import { formatLabel } from '../utils/format';

interface BadgeProps {
  value: string | null | undefined;
  variant?: 'stage' | 'priority' | 'owner' | 'decision' | 'neutral';
  className?: string;
}

export const StatusBadge: React.FC<BadgeProps> = ({ value, variant = 'stage', className = '' }) => {
  const raw = (value || 'UNKNOWN').toUpperCase();

  let styles = 'border-slate-300 bg-white text-slate-900';

  if (variant === 'stage' || variant === 'decision') {
    if (
      raw.includes('APPROVED') ||
      raw === 'SETTLED' ||
      raw === 'COVERED' ||
      raw === 'APPROPRIATE' ||
      raw === 'CLEAN' ||
      raw === 'PASS' ||
      raw === 'AUTO_APPROVE'
    ) {
      styles = 'bg-green-100 text-green-800 border-green-300';
    } else if (
      raw === 'HUMAN_REVIEW' ||
      raw === 'NEEDS_HUMAN_REVIEW' ||
      raw === 'QUERY_RAISED' ||
      raw === 'QUERY_RECOMMENDED' ||
      raw === 'PARTIAL' ||
      raw === 'PARTIAL_APPROVE' ||
      raw === 'WARNING' ||
      raw === 'EXCESSIVE' ||
      raw === 'FLAGGED'
    ) {
      styles = 'bg-amber-100 text-amber-900 border-amber-300';
    } else if (
      raw === 'REJECTED' ||
      raw === 'EXCLUDED' ||
      raw === 'DENIED' ||
      raw === 'FAILED' ||
      raw === 'HIGH_RISK'
    ) {
      styles = 'bg-red-100 text-red-800 border-red-300';
    } else {
      styles = 'border-slate-300 bg-white text-slate-900';
    }
  } else if (variant === 'priority') {
    if (raw === 'URGENT') {
      styles = 'bg-red-700 text-white border-red-800';
    } else if (raw === 'HIGH') {
      styles = 'bg-amber-100 text-amber-900 border-amber-300';
    } else if (raw === 'NORMAL') {
      styles = 'border-slate-300 bg-slate-100 text-slate-800';
    } else {
      styles = 'border-slate-300 bg-white text-slate-900';
    }
  } else if (variant === 'owner') {
    styles = 'border-cyan-200 bg-cyan-50 text-cyan-900';
  }

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-tight whitespace-nowrap shadow-sm ${styles} ${className}`}
    >
      {formatLabel(raw)}
    </span>
  );
};
