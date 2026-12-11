import React from 'react';
import { Car, CarFront, Caravan, Motorbike, Van } from 'lucide-react';
import { RIDE_CATEGORY_SHORT_LABELS } from '../../domain/trainingRules';
import { translateRideCategory } from '../../i18n/lessonTopicsI18n';
import { useI18n } from '../../store/I18nContext';
import type { RideCategory, RideTransmissionType, VehicleType } from '../../types/api';

export function resolveEffectiveVehicleType(
  vehicleType?: VehicleType | null,
  transmission?: RideTransmissionType,
): VehicleType {
  if (vehicleType) return vehicleType;
  if (transmission === 'automatic') return 'car_automatic';
  if (transmission === 'none') return 'trailer';
  return 'car_manual';
}

export const VehicleTypeIcon: React.FC<{
  vehicleType?: VehicleType | null;
  transmission?: RideTransmissionType;
  className?: string;
}> = ({ vehicleType, transmission, className = 'h-3 w-3' }) => {
  const effective = resolveEffectiveVehicleType(vehicleType, transmission);
  if (effective === 'motorcycle') return <Motorbike className={className} />;
  if (effective === 'trailer') return <Caravan className={className} />;
  if (effective === 'support_vehicle') return <Van className={className} />;
  if (effective === 'car_automatic') return <CarFront className={className} />;
  return <Car className={className} />;
};

interface VehicleBadgeProps {
  code: string;
  transmission: RideTransmissionType;
  secondaryCode?: string | null;
  vehicleType?: VehicleType | null;
  secondaryVehicleType?: VehicleType | null;
  compact?: boolean;
}

export const VehicleBadge: React.FC<VehicleBadgeProps> = ({
  code,
  transmission,
  secondaryCode,
  vehicleType,
  secondaryVehicleType,
  compact = false,
}) => {
  const primaryType = resolveEffectiveVehicleType(vehicleType, transmission);
  const secondaryType: VehicleType | null = secondaryCode
    ? secondaryVehicleType ?? (primaryType === 'motorcycle' ? 'support_vehicle' : 'trailer')
    : null;

  const colorClass =
    primaryType === 'motorcycle'
      ? 'border-amber-200 bg-amber-50 text-amber-900'
      : primaryType === 'trailer'
        ? 'border-orange-200 bg-orange-50 text-orange-800'
        : primaryType === 'support_vehicle'
          ? 'border-violet-200 bg-violet-50 text-violet-800'
          : secondaryCode || transmission === 'mixed'
            ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
            : transmission === 'automatic'
              ? 'border-blue-200 bg-blue-50 text-blue-800'
              : transmission === 'manual'
                ? 'border-teal-200 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-slate-100 text-slate-700';

  const txText =
    primaryType === 'motorcycle'
      ? secondaryCode
        ? 'Krad + PKW'
        : 'Motorrad'
      : primaryType === 'trailer'
        ? 'Anhänger'
        : primaryType === 'support_vehicle'
          ? 'Begleitfahrzeug'
          : secondaryCode
            ? transmission === 'automatic'
              ? 'Automatik-Gespann'
              : transmission === 'manual'
                ? 'Schalt-Gespann'
                : 'Gespann'
            : transmission === 'manual'
              ? 'Schalter'
              : transmission === 'automatic'
                ? 'Automatik'
                : transmission === 'mixed'
                  ? 'Gespann'
                  : 'Ohne Getriebe';

  const iconClass = compact ? 'h-2.5 w-2.5 shrink-0' : 'h-3 w-3 shrink-0';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${colorClass}`}
    >
      <VehicleTypeIcon vehicleType={primaryType} transmission={transmission} className={iconClass} />
      <span>{code}</span>
      {secondaryCode && secondaryType && (
        <>
          <span className="opacity-60">+</span>
          <VehicleTypeIcon vehicleType={secondaryType} className={iconClass} />
          <span>{secondaryCode}</span>
        </>
      )}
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
  const { language } = useI18n();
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

  const label =
    language !== 'de' ? translateRideCategory(category, language) : RIDE_CATEGORY_SHORT_LABELS[category];

  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[10px]'
      } ${styleMap[category]}`}
    >
      {label}
    </span>
  );
};
