import React from 'react';
import { HelpCircle } from 'lucide-react';
import type { HelpCategoryId } from '../../help/manualTypes';
import { useHelp } from '../../store/HelpContext';

interface ContextHelpLinkProps {
  category: HelpCategoryId;
  entryId?: string;
  label?: string;
  className?: string;
}

export const ContextHelpLink: React.FC<ContextHelpLinkProps> = ({
  category,
  entryId,
  label = 'Hilfe zu diesem Bereich',
  className = '',
}) => {
  const { openQuickHelp } = useHelp();

  return (
    <button
      type="button"
      onClick={() => openQuickHelp({ category, entryId: entryId ?? null, query: '' })}
      className={`no-print inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-teal-700 transition-colors hover:bg-teal-50 hover:text-teal-900 ${className}`}
    >
      <HelpCircle className="h-3.5 w-3.5 shrink-0" />
      <span>{label}</span>
    </button>
  );
};
