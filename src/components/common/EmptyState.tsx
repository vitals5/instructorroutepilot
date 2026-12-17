import React from 'react';
import { useI18n } from '../../store/I18nContext';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
}) => {
  const { tr } = useI18n();
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/90 bg-gradient-to-b from-white to-slate-50/75 px-6 py-10 text-center shadow-xs">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/70">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{tr(title)}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{tr(description)}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};
