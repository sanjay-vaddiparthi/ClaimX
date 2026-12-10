import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface ActionMenuItem {
  label: string;
  icon: LucideIcon;
  to?: string;
  onSelect?: () => void;
  disabled?: boolean;
  destructive?: boolean;
  title?: string;
}

interface ActionMenuProps {
  label: string;
  items: ActionMenuItem[];
}

export const ActionMenu: React.FC<ActionMenuProps> = ({ label, items }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 hover:text-slate-900 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`${label} actions`}
          className="absolute right-0 top-full z-40 mt-1.5 min-w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-elevated animate-soft-in"
        >
          {items.map((item) => {
            const Icon = item.icon;
            const className = `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              item.destructive
                ? 'text-rose-700 hover:bg-rose-50'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
            }`;
            const content = (
              <>
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </>
            );
            return item.to ? (
              <Link
                key={item.label}
                to={item.to}
                role="menuitem"
                title={item.title}
                className={className}
                onClick={() => setOpen(false)}
              >
                {content}
              </Link>
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                title={item.title}
                disabled={item.disabled}
                className={className}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface IconLinkActionProps {
  to: string;
  label: string;
  icon: LucideIcon;
}

export const IconLinkAction: React.FC<IconLinkActionProps> = ({ to, label, icon: Icon }) => (
  <Link
    to={to}
    aria-label={label}
    title={label}
    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 hover:text-brand-ink active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
  >
    <Icon className="h-4 w-4" aria-hidden="true" />
  </Link>
);
