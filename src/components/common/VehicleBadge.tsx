import React from 'react';
import { Car } from 'lucide-react';
import { RIDE_CATEGORY_SHORT_LABELS } from '../../domain/trainingRules';
import type { RideCategory, RideTransmissionType } from '../../types/api';

interface VehicleBadgeProps {
  code: string;
  transmission: RideTransmissionType;
  secondaryCode?: string | null;
  compact?: boolean;
}

export const VehicleBadge: React.FC<VehicleBadgeProps> = ({
  code,
  transmission,
  secondaryCode,
  compact = false,
}) => {
  const displayCode = secondaryCode ? `${code} + ${secondaryCode}` : code;
  const colorClass =
    transmission === 'manual'
      ? 'border-teal-200 bg-teal-50 text-teal-800'
      : transmission === 'automatic'
        ? 'border-blue-200 bg-blue-50 text-blue-800'
        : transmission === 'mixed'
          ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
          : 'border-slate-200 bg-slate-100 text-slate-700';

  const txText =
    transmission === 'manual'
      ? 'Schalter'
      : transmission === 'automatic'
        ? 'Automatik'
        : transmission === 'mixed'
          ? 'Gespann'
          : 'Ohne Getriebe';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${colorClass}`}
    >
      <Car className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      <span>{displayCode}</span>
      {!compact && <span className="opacity-75">· {txText}</span>}
    </span>
  );
};

interface CategoryBadgeProps {
  category: RideCategory;
  compact?: boolean;
  showRegular?: boolean;
}

export const CategoryBadge: React.FC<CategoryBadgeProps> = ({
  category,
  compact = false,
  showRegular = false,
}) => {
  if (category === 'regular' && !showRegular) {
    return null;
  }

  const styleMap: Record<RideCategory, string> = {
    regular: 'border-slate-200 bg-slate-100 text-slate-700',
    overland: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    highway: 'border-sky-200 bg-sky-50 text-sky-800',
    night: 'border-indigo-300 bg-indigo-950 text-indigo-100',
    special_class: 'border-purple-200 bg-purple-50 text-purple-800',
    practical_exam: 'border-rose-300 bg-rose-600 text-white',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[10px]'
      } ${styleMap[category]}`}
    >
      {RIDE_CATEGORY_SHORT_LABELS[category]}
    </span>
  );
};
