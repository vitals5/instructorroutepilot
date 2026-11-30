import React from 'react';
import { Car } from 'lucide-react';
import type { TransmissionType } from '../../types/api';

interface VehicleBadgeProps {
  code: string;
  transmission: TransmissionType;
  compact?: boolean;
}

export const VehicleBadge: React.FC<VehicleBadgeProps> = ({
  code,
  transmission,
  compact = false,
}) => {
  const isManual = transmission === 'manual';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${
        isManual
          ? 'border-teal-200 bg-teal-50 text-teal-800'
          : 'border-blue-200 bg-blue-50 text-blue-800'
      }`}
    >
      <Car className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      <span>{code}</span>
      {!compact && (
        <span className="opacity-75">· {isManual ? 'Schalter' : 'Automatik'}</span>
      )}
    </span>
  );
};
