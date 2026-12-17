import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Wrench,
} from 'lucide-react';
import { formatDateDe, todayIso } from '../../domain/dateUtils';
import {
  ALL_VEHICLE_BLOCK_TYPES,
  VEHICLE_BLOCK_TYPE_LABELS,
  berlinDateTimeToIso,
  isoToBerlinDateTime,
} from '../../domain/vehicleBlockers';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  VehicleBlockedPeriodDto,
  VehicleBlockerConflictRideDto,
  VehicleBlockType,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { useI18n } from '../../store/I18nContext';

interface VehicleBlockerModalProps {
  isOpen: boolean;
  initialBlocker?: VehicleBlockedPeriodDto | null;
  prefillVehicleId?: string;
  prefillDate?: string;
  prefillBlockType?: VehicleBlockType;
  onClose: () => void;
}

export const VehicleBlockerModal: React.FC<VehicleBlockerModalProps> = ({
  isOpen,
  initialBlocker = null,
  prefillVehicleId,
  prefillDate,
  prefillBlockType,
  onClose,
}) => {
  const { tr } = useI18n();
  const {
    workspace,
    checkVehicleBlockerConflicts,
    createVehicleBlocker,
    updateVehicleBlocker,
  } = useInstructor();
  const { pushToast } = useToast();

  const [vehicleId, setVehicleId] = useState('');
  const [blockType, setBlockType] = useState<VehicleBlockType>('maintenance');
  const [startDate, setStartDate] = useState('');
  const [startTime, setStartTime] = useState('08:00');
  const [endDate, setEndDate] = useState('');
  const [endTime, setEndTime] = useState('12:00');
  const [locationBranchId, setLocationBranchId] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [notes, setNotes] = useState('');

  const [conflicts, setConflicts] = useState<VehicleBlockerConflictRideDto[]>([]);
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const [conflictAction, setConflictAction] = useState<
    'none' | 'reassign_vehicle' | 'mark_reschedule'
  >('none');
  const [reassignments, setReassignments] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !workspace) return;
    setFormError(null);
    setConflicts([]);
    setConflictAction('none');
    setReassignments({});

    if (initialBlocker) {
      const s = isoToBerlinDateTime(initialBlocker.startAt);
      const e = isoToBerlinDateTime(initialBlocker.endAt);
      setVehicleId(initialBlocker.vehicleId);
      setBlockType(initialBlocker.blockType);
      setStartDate(s.date || todayIso());
      setStartTime(s.time || '08:00');
      setEndDate(e.date || s.date || todayIso());
      setEndTime(e.time || '12:00');
      setLocationBranchId(initialBlocker.locationBranchId ?? '');
      setLocationLabel(initialBlocker.locationLabel ?? '');
      setNotes(initialBlocker.notes ?? '');
      return;
    }

    const activeVehs = workspace.vehicles.filter((v) => v.isActive);
    const defaultVeh =
      (prefillVehicleId ? workspace.vehicles.find((v) => v.id === prefillVehicleId) : null) ??
      activeVehs[0] ??
      workspace.vehicles[0];
    const nextType = prefillBlockType ?? 'maintenance';
    const d = prefillDate || todayIso();

    setVehicleId(defaultVeh?.id ?? '');
    setBlockType(nextType);
    setStartDate(d);
    setStartTime(nextType === 'charging' ? '12:00' : '08:00');
    setEndDate(d);
    setEndTime(nextType === 'charging' ? '12:45' : '13:00');
    setLocationBranchId(defaultVeh?.homeBranchId ?? '');
    setLocationLabel('');
    setNotes('');
  }, [isOpen, initialBlocker, prefillVehicleId, prefillDate, prefillBlockType, workspace]);

  useEffect(() => {
    if (!isOpen || !vehicleId || !startDate || !endDate) return;
    const startIso = berlinDateTimeToIso(startDate, startTime);
    const endIso = berlinDateTimeToIso(endDate, endTime);
    if (!startIso || !endIso || endIso <= startIso) {
      setConflicts([]);
      return;
    }

    let cancelled = false;
    setCheckingConflicts(true);
    const timer = window.setTimeout(() => {
      void checkVehicleBlockerConflicts({
        vehicleId,
        startAt: startIso,
        endAt: endIso,
        excludeBlockerId: initialBlocker?.id,
      })
        .then((list) => {
          if (cancelled) return;
          setConflicts(list);
          if (list.length > 0) {
            const defaults: Record<string, string> = {};
            let allHaveRepl = true;
            for (const c of list) {
              if (c.compatibleReplacementVehicles.length > 0) {
                defaults[c.rideId] = c.compatibleReplacementVehicles[0].id;
              } else {
                allHaveRepl = false;
              }
            }
            setReassignments(defaults);
            setConflictAction((prev) =>
              prev === 'none'
                ? allHaveRepl
                  ? 'reassign_vehicle'
                  : 'mark_reschedule'
                : prev,
            );
          } else {
            setConflictAction('none');
          }
        })
        .catch(() => {
          if (!cancelled) setConflicts([]);
        })
        .finally(() => {
          if (!cancelled) setCheckingConflicts(false);
        });
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    vehicleId,
    startDate,
    startTime,
    endDate,
    endTime,
    initialBlocker?.id,
    checkVehicleBlockerConflicts,
  ]);

  if (!workspace) return null;

  const selectedVeh = workspace.vehicles.find((v) => v.id === vehicleId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const startIso = berlinDateTimeToIso(startDate, startTime);
    const endIso = berlinDateTimeToIso(endDate, endTime);
    if (!vehicleId || !startIso || !endIso || endIso <= startIso) {
      setFormError('Bitte gültiges Fahrzeug und einen Endzeitpunkt nach dem Startzeitpunkt angeben.');
      return;
    }

    if (conflicts.length > 0 && conflictAction === 'reassign_vehicle') {
      const missingRepl = conflicts.some((c) => !reassignments[c.rideId]);
      if (missingRepl) {
        setFormError(
          'Für mindestens eine betroffene Fahrt steht kein Ersatzfahrzeug fest. Bitte wählen Sie pro Fahrt ein Ersatzfahrzeug oder nutzen Sie „Zur Umplanung markieren“.',
        );
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        vehicleId,
        blockType,
        startAt: startIso,
        endAt: endIso,
        locationBranchId: locationBranchId || null,
        locationLabel: locationLabel.trim() || null,
        notes: notes.trim() || null,
        conflictAction: conflicts.length > 0 ? conflictAction : ('none' as const),
        reassignments:
          conflicts.length > 0 && conflictAction === 'reassign_vehicle'
            ? conflicts.map((c) => ({
                rideId: c.rideId,
                replacementVehicleId: reassignments[c.rideId],
              }))
            : undefined,
      };

      const res = initialBlocker
        ? await updateVehicleBlocker(initialBlocker.id, payload)
        : await createVehicleBlocker(payload);

      if (res.resolvedCount > 0) {
        pushToast(
          'success',
          tr('Fahrzeug-Blocker gespeichert ({{v0}} betroffene Termin{{v1}} angepasst).', { v0: res.resolvedCount, v1: res.resolvedCount === 1 ? '' : 'e' }),
        );
      } else {
        pushToast(
          'success',
          initialBlocker ? 'Fahrzeug-Blocker aktualisiert.' : 'Fahrzeug-Blocker eingetragen.',
        );
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={
        initialBlocker
          ? tr('Fahrzeug-Blocker bearbeiten')
          : blockType === 'charging'
            ? 'E-Auto Ladefenster / Fahrzeug-Blocker anlegen'
            : 'Werkstatt-, HU- oder Lade-Blocker anlegen'
      }
      subtitle={tr('Sperrt das ausgewählte Fahrzeug zentral über alle Fahrlehrer der Fahrschule.')}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Betroffenes Fahrzeug *')}</label>
            <select
              required
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {workspace.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code} · {v.label}
                  {v.isElectric ? tr('(E-Auto)') : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Kategorie / Grund *')}</label>
            <select
              value={blockType}
              onChange={(e) => {
                const next = e.target.value as VehicleBlockType;
                setBlockType(next);
                if (!initialBlocker && next === 'charging' && selectedVeh?.isElectric) {
                  const dur = selectedVeh.requiredChargeDurationMinutes || 45;
                  const [hh, mm] = startTime.split(':').map(Number);
                  const endMin = Math.min(23 * 60 + 55, hh * 60 + mm + dur);
                  setEndTime(
                    `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`,
                  );
                }
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {ALL_VEHICLE_BLOCK_TYPES.map((bt) => (
                <option key={bt} value={bt}>
                  {tr(VEHICLE_BLOCK_TYPE_LABELS[bt])}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Startdatum *')}</label>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (endDate < e.target.value) setEndDate(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Startzeit *')}</label>
            <input
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Enddatum *')}</label>
            <input
              type="date"
              required
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Endzeit *')}</label>
            <input
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Übergabe-Filiale nach Ende (für KI & Anschlussplanung)')}</label>
            <select
              value={locationBranchId}
              onChange={(e) => setLocationBranchId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">{tr('Kein fester Filialbezug / Siehe Adresse')}</option>
              {workspace.branches
                .filter((b) => b.isActive)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {tr('Filiale')}{' '}{b.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {blockType === 'charging' ? tr('Ladeort / Wallbox') : tr('Werkstatt- / Übergabeort')}
            </label>
            <input
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder={
                blockType === 'charging'
                  ? tr('z. B. Schnellladepark Nord / Wallbox Filiale')
                  : tr('z. B. Autohaus Müller, Industriestr. 4')
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            {tr('Notiz / Erinnerungsvermerk (optional)')}</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={tr('z. B. Inspektion 60.000 km oder nächste HU am 01.06.2027')}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {checkingConflicts && (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700" />
            <span>{tr('Prüfe bestehende Fahrstunden in der Fahrschule auf Terminkonflikte…')}</span>
          </div>
        )}

        {conflicts.length > 0 && (
          <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50/75 p-3.5 text-xs">
            <div className="flex items-start gap-2 text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <div className="font-bold">
                  {conflicts.length} {tr('bestehende Fahrstunde')}{conflicts.length === 1 ? '' : 'n'} {tr('im Sperrzeitraum gefunden!')}</div>
                <p className="mt-0.5 text-amber-900">
                  {tr('Wählen Sie, ob ein freies Ersatzfahrzeug zugewiesen oder die betroffenen Termine zur Umplanung als Entwurf markiert werden sollen.')}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setConflictAction('reassign_vehicle')}
                className={`rounded-xl border px-2.5 py-1.5 font-semibold transition-colors ${
                  conflictAction === 'reassign_vehicle'
                    ? 'border-teal-600 bg-teal-700 text-white'
                    : 'border-amber-300 bg-white text-slate-700 hover:bg-amber-100'
                }`}
              >
                {tr('Kompatibles Ersatzfahrzeug zuweisen')}</button>
              <button
                type="button"
                onClick={() => setConflictAction('mark_reschedule')}
                className={`rounded-xl border px-2.5 py-1.5 font-semibold transition-colors ${
                  conflictAction === 'mark_reschedule'
                    ? 'border-amber-700 bg-amber-700 text-white'
                    : 'border-amber-300 bg-white text-slate-700 hover:bg-amber-100'
                }`}
              >
                {tr('Zur Umplanung markieren (Entwurf)')}</button>
            </div>

            <div className="space-y-2">
              {conflicts.map((c) => (
                <div
                  key={c.rideId}
                  className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-white p-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {formatDateDe(c.date)} · {c.startTime}–{c.endTime} {tr('Uhr ·')}{' '}{c.studentName} {tr('(Kl.')}{' '}
                      {c.licenseClass})
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {tr('Fahrlehrer:')}{' '}{c.instructorName}
                      {c.isSecondaryVehicleBlocked ? tr('· Gesperrt als Zweitfahrzeug/Anhänger') : ''}
                    </div>
                  </div>
                  {conflictAction === 'reassign_vehicle' && (
                    <div className="sm:w-56">
                      {c.compatibleReplacementVehicles.length > 0 ? (
                        <select
                          value={reassignments[c.rideId] ?? ''}
                          onChange={(e) =>
                            setReassignments((prev) => ({
                              ...prev,
                              [c.rideId]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="">{tr('Ersatzfahrzeug wählen…')}</option>
                          {c.compatibleReplacementVehicles.map((rv) => (
                            <option key={rv.id} value={rv.id}>
                              {rv.code} · {rv.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700">
                          {tr('Kein freies Ersatzfahrzeug – bitte „Zur Umplanung markieren“ nutzen')}</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {formError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {formError}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            {tr('Abbrechen')}</button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : blockType === 'charging' ? (
              <BatteryCharging className="h-4 w-4" />
            ) : conflicts.length > 0 ? (
              <CalendarClock className="h-4 w-4" />
            ) : initialBlocker ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <Wrench className="h-4 w-4" />
            )}
            <span>
              {saving
                ? tr('Speichere…')
                : initialBlocker
                  ? 'Änderungen speichern'
                  : 'Fahrzeug-Blocker speichern'}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
