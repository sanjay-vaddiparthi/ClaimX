import React from 'react';
import { Check, Circle, Clock3 } from 'lucide-react';

const STEPS = ['Submitted', 'Under review', 'Decision', 'Closed'];

function getProgress(stage: string): { index: number; actionNeeded: boolean } {
  const value = stage.toUpperCase();
  if (value === 'QUERY_RAISED') return { index: 1, actionNeeded: true };
  if (value === 'HUMAN_REVIEW' || value === 'AI_TRIAGE') return { index: 1, actionNeeded: false };
  if (value === 'SETTLED') return { index: 3, actionNeeded: false };
  if (value === 'REJECTED') return { index: 3, actionNeeded: false };
  if (value.includes('APPROVED') || value === 'REJECTED') return { index: 2, actionNeeded: false };
  return { index: 0, actionNeeded: false };
}

interface ClaimWorkflowStepperProps {
  stage: string;
}

export const ClaimWorkflowStepper: React.FC<ClaimWorkflowStepperProps> = ({ stage }) => {
  const { index: currentIndex, actionNeeded } = getProgress(stage);

  return (
    <nav aria-label="Claim progress" className="card mb-6 p-4 sm:p-5">
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {STEPS.map((step, index) => {
          const current = index === currentIndex;
          const complete = index < currentIndex;
          const needsAction = current && actionNeeded;
          return (
            <li
              key={step}
              aria-current={current ? 'step' : undefined}
              className={`flex items-center gap-2 rounded-xl px-3 py-2 ${
                current
                  ? needsAction
                    ? 'bg-amber-50 text-amber-900'
                    : 'bg-sky-50 text-brand-ink'
                  : complete
                    ? 'text-emerald-800'
                    : 'text-slate-500'
              }`}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full">
                {complete ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : needsAction ? (
                  <Clock3 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Circle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </span>
              <span className={`text-xs sm:text-sm ${current ? 'font-bold' : 'font-medium'}`}>
                {needsAction ? 'Action needed' : step}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
