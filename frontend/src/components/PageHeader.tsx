import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SpeakAloud } from './SpeakAloud';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  breadcrumbs,
  actions,
}) => {
  return (
    <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-indigo-100 border-l-4 border-l-indigo-500 bg-gradient-to-r from-white via-white to-indigo-50/70 px-5 py-4 shadow-card sm:flex-row sm:items-end sm:justify-between sm:px-6 sm:py-5">
      <div>
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="mb-1.5 flex flex-wrap items-center gap-1 text-xs font-medium text-slate-600">
            {breadcrumbs.map((item, idx) => (
              <React.Fragment key={`${item.label}-${idx}`}>
                {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                {item.to ? (
                  <Link to={item.to} className="font-bold text-indigo-700 hover:text-violet-800 hover:underline">
                    {item.label}
                  </Link>
                ) : (
                  <span className="font-semibold text-slate-700">{item.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <SpeakAloud text={[title, subtitle].filter(Boolean).join('. ')} />
        {actions}
      </div>
    </div>
  );
};
