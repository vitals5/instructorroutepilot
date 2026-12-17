import React, { useState } from 'react';
import {
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  MapPin,
  Navigation,
  PenLine,
  Phone,
} from 'lucide-react';
import type { CarModeRideInfo } from '../../domain/uiNavigation';
import { useI18n } from '../../store/I18nContext';
import type { PlannedRideDto } from '../../types/api';

interface CarModeNextRideCardProps {
  info: CarModeRideInfo;
  onEditRide: (ride: PlannedRideDto) => void;
  onOpenSignatureModal: (ride: PlannedRideDto) => void;
}

const CATEGORY_LABELS: Record<PlannedRideDto['category'], string> = {
  regular: 'Übungsfahrt',
  overland: 'Überland',
  highway: 'Autobahn',
  night: 'Nachtfahrt',
  special_class: 'Sonderstunde',
  practical_exam: 'Prüfung',
};

function buildMapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

/**
 * Sticky cockpit card ("Car Mode") displayed at the top of today's Day view.
 * Gives the instructor immediate access to Navigation, Phone/Edit, and Sign-off
 * with oversized tap targets tailored for quick glances between lessons.
 */
export const CarModeNextRideCard: React.FC<CarModeNextRideCardProps> = ({
  info,
  onEditRide,
  onOpenSignatureModal,
}) => {
  const { tr } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const { ride, student, state, unsignedNeedsSignature } = info;

  const badgeText =
    state === 'active'
      ? 'Läuft gerade'
      : state === 'next'
        ? 'Als Nächstes'
        : unsignedNeedsSignature
          ? 'Quittung offen'
          : 'Letzte Fahrt heute';

  const cardTone =
    state === 'active'
      ? 'border-emerald-300 bg-gradient-to-br from-emerald-50/90 via-white to-white'
      : state === 'next'
        ? 'border-indigo-300 bg-gradient-to-br from-indigo-50/90 via-white to-white'
        : 'border-amber-300 bg-gradient-to-br from-amber-50/80 via-white to-white';

  const pillTone =
    state === 'active'
      ? 'bg-emerald-600 text-white'
      : state === 'next'
        ? 'bg-indigo-600 text-white'
        : 'bg-amber-600 text-white';

  const navAddress = ride.pickupAddress || ride.pickupLabel;
  const telHref = student?.phone
    ? `tel:${student.phone.replace(/[^+\d]/g, '')}`
    : null;

  return (
    <div
      className={`no-print rounded-2xl border p-3.5 shadow-sm transition-colors ${cardTone}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${pillTone}`}
            >
              <Clock className="h-3 w-3" />
              {tr(badgeText)} · {ride.startTime}–{ride.endTime}
            </span>
            <span className="rounded-lg bg-white/90 px-2 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
              {tr(CATEGORY_LABELS[ride.category] ?? ride.category)}
            </span>
            {ride.vehicleCode && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
                <Car className="h-3 w-3 text-slate-500" />
                {ride.vehicleCode}
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h3 className="text-base font-bold text-slate-900 sm:text-lg">
              {student?.fullName ?? 'Fahrschüler'}
            </h3>
            {student?.licenseClass && (
              <span className="text-xs font-semibold text-slate-500">
                {tr('Klasse')}{' '}{student.licenseClass}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
          title={collapsed ? tr('Fahrten-Cockpit aufklappen') : tr('Fahrten-Cockpit minimieren')}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700"
        >
          {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>

      {!collapsed && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <strong className="text-slate-800">{ride.pickupLabel}:</strong>{' '}
              <span>{ride.pickupAddress || 'Adresse im Termin'}</span>
            </span>
            {ride.dropoffLabel && ride.dropoffLabel !== ride.pickupLabel && (
              <span className="inline-flex items-center gap-1 text-slate-500">
                {tr('→ Ziel:')}{' '}<strong className="text-slate-700">{ride.dropoffLabel}</strong>
              </span>
            )}
            {ride.lessonTopic && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                {tr('Thema:')}{' '}{ride.lessonTopic}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
            {navAddress && (
              <a
                href={buildMapsUrl(navAddress)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-2xs transition-colors hover:bg-indigo-700"
              >
                <Navigation className="h-4 w-4" />
                <span>{tr('Navigation starten')}</span>
              </a>
            )}

            {telHref && (
              <a
                href={telHref}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Phone className="h-4 w-4 text-slate-600" />
                <span>{tr('Anrufen')}</span>
              </a>
            )}

            {unsignedNeedsSignature ? (
              <button
                type="button"
                onClick={() => onOpenSignatureModal(ride)}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-2xs transition-colors hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{tr('Quittieren & abschließen')}</span>
              </button>
            ) : (
              <span className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                <span>{tr('Bereits quittiert')}</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => onEditRide(ride)}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <PenLine className="h-3.5 w-3.5" />
              <span>{tr('Termin öffnen')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
