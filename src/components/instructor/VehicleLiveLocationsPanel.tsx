import React, { useCallback, useEffect, useState } from 'react';
import {
  CarFront,
  Clock3,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { formatDateDe, todayIso } from '../../domain/dateUtils';
import { apiGetVehicleLiveLocations } from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import type { VehicleLiveLocationDto } from '../../types/api';
import { Modal } from '../common/Modal';
import { SectionCard } from '../common/UiChrome';
import { VehicleBadge } from '../common/VehicleBadge';
import { useI18n } from '../../store/I18nContext';

interface VehicleLiveLocationsPanelProps {
  mode?: 'panel' | 'modal';
  isOpen?: boolean;
  onClose?: () => void;
  initialDate?: string;
  initialTime?: string;
}

function currentLocalHm(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export const VehicleLiveLocationsPanel: React.FC<VehicleLiveLocationsPanelProps> = ({
  mode = 'panel',
  isOpen = true,
  onClose,
  initialDate,
  initialTime,
}) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();
  const [date, setDate] = useState<string>(() => initialDate || todayIso());
  const [atTime, setAtTime] = useState<string>(() => initialTime || currentLocalHm());
  const [loading, setLoading] = useState(false);
  const [vehicles, setVehicles] = useState<VehicleLiveLocationDto[]>([]);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string | null>(null);

  useEffect(() => {
    if (initialDate) setDate(initialDate);
  }, [initialDate]);

  useEffect(() => {
    if (initialTime) setAtTime(initialTime);
  }, [initialTime]);

  const loadLocations = useCallback(
    async (targetDate: string, targetTime: string) => {
      setLoading(true);
      try {
        const res = await apiGetVehicleLiveLocations({
          date: targetDate,
          at: targetTime,
        });
        setVehicles(res.vehicles);
        setLastUpdatedLabel(`${formatDateDe(res.date)} · ${res.atTime} Uhr`);
      } catch (err) {
        pushToast(
          'error',
          err instanceof Error
            ? err.message
            : 'Fahrzeugstandorte konnten nicht geladen werden.',
        );
      } finally {
        setLoading(false);
      }
    },
    [pushToast],
  );

  useEffect(() => {
    if (mode === 'modal' && !isOpen) return;
    void loadLocations(date, atTime);
  }, [mode, isOpen, date, atTime, loadLocations]);

  const inRideCount = vehicles.filter((v) => v.status === 'in_ride').length;
  const blockedCount = vehicles.filter((v) => v.status === 'blocked').length;
  const parkedCount = vehicles.filter((v) => v.status === 'parked').length;

  const content = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              {tr('Datum')}</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              {tr('Zeitpunkt (Uhrzeit)')}</label>
            <input
              type="time"
              value={atTime}
              onChange={(e) => setAtTime(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const t = todayIso();
              const hm = currentLocalHm();
              setDate(t);
              setAtTime(hm);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {tr('Jetzt')}</button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLocations(date, atTime)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{tr('Aktualisieren')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900">
            {tr('In Fahrt:')}{' '}{inRideCount}
          </span>
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-900">
            {tr('Geparkt/Frei:')}{' '}{parkedCount}
          </span>
          {blockedCount > 0 && (
            <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-rose-900">
              {tr('Blockiert:')}{' '}{blockedCount}
            </span>
          )}
          {lastUpdatedLabel && (
            <span className="ml-1 text-[10.5px] font-normal text-slate-500">
              {tr('Stand:')}{' '}{lastUpdatedLabel}
            </span>
          )}
        </div>
      </div>

      {loading && vehicles.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
          <span>{tr('Ermittle aktuelle Fahrzeugstandorte…')}</span>
        </div>
      ) : vehicles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
          {tr('Keine aktiven Fahrzeuge im Fuhrpark vorhanden.')}</div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {vehicles.map((v) => {
            const statusClasses =
              v.status === 'in_ride'
                ? 'border-amber-200 bg-amber-50/45'
                : v.status === 'blocked'
                  ? 'border-rose-200 bg-rose-50/45'
                  : 'border-emerald-200 bg-emerald-50/35';
            const badgeClasses =
              v.status === 'in_ride'
                ? 'bg-amber-100 text-amber-900 ring-amber-200'
                : v.status === 'blocked'
                  ? 'bg-rose-100 text-rose-900 ring-rose-200'
                  : 'bg-emerald-100 text-emerald-900 ring-emerald-200';
            return (
              <div
                key={v.vehicleId}
                className={`rounded-2xl border p-3.5 shadow-2xs transition-colors ${statusClasses}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15"
                      style={{ backgroundColor: v.color || '#0f766e' }}
                    />
                    <VehicleBadge
                      code={v.code}
                      vehicleType={v.vehicleType}
                      transmission={v.transmission}
                      compact
                    />
                    <span className="text-xs font-bold text-slate-900">{v.label}</span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${badgeClasses}`}
                  >
                    {v.status === 'blocked' && <Wrench className="h-3 w-3" />}
                    {v.status === 'in_ride' && <Navigation className="h-3 w-3" />}
                    {v.status === 'parked' && <MapPin className="h-3 w-3" />}
                    <span>{v.statusLabel}</span>
                  </span>
                </div>

                {v.requiresPairedVehicle && (
                  <div className="mt-2 inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
                    <Link2 className="h-3 w-3" />
                    <span>
                      {tr('Kopplung aktiv')}{' '}{v.pairedVehicleCode ? `: ${v.pairedVehicleCode}` : ''}
                    </span>
                  </div>
                )}

                <div className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                  {v.currentInstructorName && (
                    <div className="flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span>
                        <strong>{tr('Fahrer:')}</strong> {v.currentInstructorName}
                        {v.currentStudentName ? tr('(mit {{v0}})', { v0: v.currentStudentName }) : ''}
                        {v.isSecondaryRole ? tr('· als Begleit-/Zweitfahrzeug') : ''}
                      </span>
                    </div>
                  )}

                  {v.freeAt && (
                    <div className="flex items-center gap-1.5">
                      <Clock3 className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                      <span>
                        <strong>{tr('Frei ab:')}</strong> {v.freeAt} {tr('Uhr')}{' '}{v.currentRideStartTime && v.currentRideEndTime
                          ? ` (${v.currentRideStartTime}–${v.currentRideEndTime})`
                          : ''}
                      </span>
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-2 rounded-xl border border-white/80 bg-white/85 px-2.5 py-2">
                    <div className="min-w-0">
                      <div className="text-[10.5px] font-semibold text-slate-500 uppercase">
                        {v.status === 'in_ride'
                          ? tr('Zielort nach Fahrt')
                          : v.status === 'parked' && v.parkingReason === 'shift_end'
                            ? 'Standort nach Schichtende'
                            : v.status === 'parked' && v.parkingReason === 'handover'
                              ? 'Übergabe-Standort'
                              : 'Aktueller Standort'}
                      </div>
                      <div className="truncate font-semibold text-slate-900">
                        {v.locationLabel}
                      </div>
                      {v.locationAddress && (
                        <div className="truncate text-[11px] text-slate-600">
                          {v.locationAddress}
                        </div>
                      )}
                      {v.blockerNotes && (
                        <div className="text-[11px] text-rose-700">{v.blockerNotes}</div>
                      )}
                    </div>
                    {v.navigationUrl && (
                      <a
                        href={v.navigationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                        title={tr('Standort in Google Maps öffnen')}
                      >
                        <span>{tr('Maps')}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  {v.nextRideStartTime && (
                    <div className="text-[11px] text-slate-600">
                      <strong>{tr('Nächster Einsatz:')}</strong> ab {v.nextRideStartTime} {tr('Uhr')}{' '}{v.nextInstructorName ? ` · ${v.nextInstructorName}` : ''}
                      {v.nextPickupLabel ? ` (${v.nextPickupLabel})` : ''}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-1.5 text-[11px] text-slate-600">
                    <span
                      className="truncate"
                      title={v.endOfDayLocation.address || v.endOfDayLocation.label}
                    >
                      <strong>{tr('Tagesende:')}</strong> {v.endOfDayLocation.label}
                      {v.endOfDayLocation.address &&
                      v.endOfDayLocation.address !== v.endOfDayLocation.label
                        ? ` (${v.endOfDayLocation.address})`
                        : ''}
                      {v.endOfDayLocation.expectedAt
                        ? tr('· ab {{v0}} Uhr', { v0: v.endOfDayLocation.expectedAt })
                        : ''}
                    </span>
                    {v.endOfDayLocation.navigationUrl && (
                      <a
                        href={v.endOfDayLocation.navigationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-teal-700 hover:underline"
                      >
                        <span>{tr('Karte')}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  if (mode === 'modal') {
    return (
      <Modal
        isOpen={isOpen}
        onClose={onClose ?? (() => undefined)}
        title={tr('Live-Fahrzeugstandort („Wo steht das Auto gerade?“)')}
        subtitle={tr('Zeigt je Fahrzeug Status, aktuellen Fahrer, Verfügbarkeit („Frei ab“) sowie aktuellen und voraussichtlichen Tagesend-Standort.')}
        maxWidthClass="max-w-4xl"
      >
        {content}
      </Modal>
    );
  }

  return (
    <SectionCard
      tone="sky"
      icon={<CarFront className="h-4.5 w-4.5" />}
      title={tr('Live-Fahrzeugstandort („Wo steht das Auto gerade?“)')}
      subtitle={tr('Echtzeit-Überblick über Fahrzeuge im Einsatz, Frei-ab-Zeiten, Standort-Navigation und Tagesend-Stellplätze.')}
    >
      {content}
    </SectionCard>
  );
};
