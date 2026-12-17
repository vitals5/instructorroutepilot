import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Clock3,
  Inbox,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatDateDe, formatWeekdayShortDe, minutesToTime, timeToMinutes, todayIso } from '../../domain/dateUtils';
import {
  ALL_LICENSE_CLASSES,
  ALL_RIDE_CATEGORIES,
  RIDE_CATEGORY_LABELS,
} from '../../domain/trainingRules';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { LicenseClass, RideCategory, SlotRequestDto } from '../../types/api';
import { Modal } from '../common/Modal';
import { SegmentedTabs } from '../common/UiChrome';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';
import { useI18n } from '../../store/I18nContext';

interface SlotRequestsInboxModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDate?: string;
}

interface RequestDraftOverride {
  startTime: string;
  endTime: string;
  vehicleId: string;
  decisionNote: string;
}

export const SlotRequestsInboxModal: React.FC<SlotRequestsInboxModalProps> = ({
  isOpen,
  onClose,
  defaultDate,
}) => {
  const { tr } = useI18n();
  const {
    workspace,
    slotRequests,
    openBookingSlots,
    pendingSlotRequestsCount,
    reloadSlotRequests,
    createOpenBookingSlot,
    deleteOpenBookingSlot,
    approveSlotRequest,
    rejectSlotRequest,
  } = useInstructor();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<'inbox' | 'open_slots'>('inbox');
  const [showDecided, setShowDecided] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draftsById, setDraftsById] = useState<Record<string, RequestDraftOverride>>({});

  // Create Open Slot form
  const [slotDate, setSlotDate] = useState(defaultDate || todayIso());
  const [slotStart, setSlotStart] = useState('14:00');
  const [slotEnd, setSlotEnd] = useState('15:30');
  const [slotVehicleId, setSlotVehicleId] = useState('');
  const [slotCategory, setSlotCategory] = useState<RideCategory>('regular');
  const [slotAllowedClasses, setSlotAllowedClasses] = useState<LicenseClass[]>([]);
  const [slotPickupNote, setSlotPickupNote] = useState('');
  const [creatingSlot, setCreatingSlot] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (defaultDate) setSlotDate(defaultDate);
    const defaultVeh =
      workspace?.vehicles.find(
        (v) => v.isActive && v.defaultInstructorId === workspace.instructorProfile.id,
      )?.id ??
      workspace?.vehicles.find((v) => v.isActive)?.id ??
      '';
    setSlotVehicleId((prev) => prev || defaultVeh);
    setReloading(true);
    void reloadSlotRequests().finally(() => setReloading(false));
  }, [isOpen, defaultDate, reloadSlotRequests, workspace]);

  const getDraft = (req: SlotRequestDto): RequestDraftOverride => {
    const existing = draftsById[req.id];
    if (existing) return existing;
    const startTime = req.feasibility?.proposedStartTime ?? req.windowStart;
    const endTime =
      req.feasibility?.proposedEndTime ??
      minutesToTime(timeToMinutes(startTime) + req.preferredDurationMin);
    const vehicleId = req.feasibility?.vehicleId ?? '';
    return { startTime, endTime, vehicleId, decisionNote: '' };
  };

  const patchDraft = (req: SlotRequestDto, patch: Partial<RequestDraftOverride>) => {
    const base = getDraft(req);
    setDraftsById((prev) => ({
      ...prev,
      [req.id]: { ...base, ...patch },
    }));
  };

  const handleApprove = async (req: SlotRequestDto) => {
    if (busyId) return;
    const d = getDraft(req);
    setBusyId(req.id);
    try {
      const res = await approveSlotRequest(req.id, {
        date: req.requestedDate,
        startTime: d.startTime,
        endTime: d.endTime,
        vehicleId: d.vehicleId || null,
        category: req.category,
        decisionNote: d.decisionNote.trim() || null,
      });
      pushToast(
        'success',
        `Terminwunsch für ${req.studentName ?? 'Schüler'} am ${formatDateDe(req.requestedDate)} (${d.startTime}–${d.endTime}) übernommen.`,
      );
      if (res.warnings.length > 0) {
        pushToast('warning', res.warnings[0]);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Terminwunsch konnte nicht übernommen werden.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (req: SlotRequestDto) => {
    if (busyId) return;
    const d = getDraft(req);
    setBusyId(req.id);
    try {
      await rejectSlotRequest(req.id, d.decisionNote.trim() || null);
      pushToast('info', tr('Terminwunsch von {{v0}} abgelehnt.', { v0: req.studentName ?? 'Schüler' }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Ablehnung fehlgeschlagen.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateOpenSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingSlot) return;
    setCreatingSlot(true);
    try {
      await createOpenBookingSlot({
        slotDate,
        startTime: slotStart,
        endTime: slotEnd,
        vehicleId: slotVehicleId || null,
        category: slotCategory,
        allowedLicenseClasses: slotAllowedClasses.length > 0 ? slotAllowedClasses : null,
        pickupNote: slotPickupNote.trim() || null,
      });
      setSlotPickupNote('');
      pushToast('success', tr('Offener Buchungs-Slot für {{v0}} erstellt.', { v0: formatDateDe(slotDate) }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Offener Buchungs-Slot konnte nicht angelegt werden.',
      );
    } finally {
      setCreatingSlot(false);
    }
  };

  const handleDeleteOpenSlot = async (slotId: string) => {
    if (busyId) return;
    setBusyId(slotId);
    try {
      await deleteOpenBookingSlot(slotId);
      pushToast('info', 'Offener Buchungs-Slot entfernt.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Buchungs-Slot konnte nicht entfernt werden.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const visibleRequests = showDecided
    ? slotRequests
    : slotRequests.filter((r) => r.status === 'pending');

  const activeVehicles = (workspace?.vehicles ?? []).filter((v) => v.isActive);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tr('Terminwünsche & Offene Buchungs-Slots (Self-Service)')}
      subtitle={tr('Prüft Schüler-Terminwünsche live gegen Routen-, Verkehrs- & § 28 FahrlG-Regeln und verwaltet direkt buchbare freie Lücken.')}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            items={[
              {
                id: 'inbox',
                label: 'Dispositions-Inbox',
                icon: <Inbox className="h-4 w-4" />,
                badge: pendingSlotRequestsCount,
                tone: 'amber',
              },
              {
                id: 'open_slots',
                label: 'Offene Buchungs-Slots',
                icon: <CalendarPlus className="h-4 w-4" />,
                badge: openBookingSlots.filter((s) => s.status === 'open').length,
                tone: 'teal',
              },
            ]}
          />
          <button
            type="button"
            disabled={reloading}
            onClick={() => {
              setReloading(true);
              void reloadSlotRequests().finally(() => setReloading(false));
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reloading ? 'animate-spin' : ''}`} />
            <span>{tr('Aktualisieren')}</span>
          </button>
        </div>

        {tab === 'inbox' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                {pendingSlotRequestsCount === 0
                  ? tr('Aktuell keine offenen Terminwünsche.')
                  : tr('{{v0}} offene {{v1}} warten auf Disposition.', { v0: pendingSlotRequestsCount, v1: pendingSlotRequestsCount === 1 ? 'Anfrage' : 'Anfragen' })}
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={showDecided}
                  onChange={(e) => setShowDecided(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>{tr('Bearbeitete anzeigen')}</span>
              </label>
            </div>

            {visibleRequests.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                {tr('Keine passenden Terminwunsch-Anfragen vorhanden.')}</div>
            ) : (
              <div className="space-y-3">
                {visibleRequests.map((req) => {
                  const d = getDraft(req);
                  const feas = req.feasibility;
                  const isBusy = busyId === req.id;
                  return (
                    <div
                      key={req.id}
                      className={`rounded-2xl border p-4 text-xs shadow-2xs ${
                        req.status === 'pending'
                          ? 'border-slate-200 bg-white'
                          : 'border-slate-200 bg-slate-50/70 opacity-85'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {req.studentName ?? 'Fahrschüler'}
                            </span>
                            {req.studentLicenseClass && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                {tr('Klasse')}{' '}{req.studentLicenseClass}
                              </span>
                            )}
                            <CategoryBadge category={req.category} compact />
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                req.status === 'pending'
                                  ? 'bg-amber-100 text-amber-900'
                                  : req.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : req.status === 'rejected'
                                      ? 'bg-rose-100 text-rose-900'
                                      : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {req.status === 'pending'
                                ? tr('Offen')
                                : req.status === 'approved'
                                  ? 'Übernommen'
                                  : req.status === 'rejected'
                                    ? 'Abgelehnt'
                                    : 'Zurückgezogen'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-slate-700">
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Clock3 className="h-3.5 w-3.5 text-teal-700" />
                              {formatWeekdayShortDe(req.requestedDate)}, {formatDateDe(req.requestedDate)}{' '}
                              {tr('· Fenster')}{' '}{req.windowStart}–{req.windowEnd} ({req.preferredDurationMin}{' '}
                              {tr('Min.)')}</span>
                            <span className="inline-flex items-center gap-1 text-slate-600">
                              <MapPin className="h-3.5 w-3.5 text-slate-400" />
                              {req.pickupLabel || req.pickupAddress || req.pickupType}
                            </span>
                          </div>
                          {req.studentNote && (
                            <p className="rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700">
                              {tr('Schüler-Hinweis: „')}{req.studentNote}“
                            </p>
                          )}
                        </div>

                        {req.status === 'pending' && feas && (
                          <div
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${
                              feas.canFit
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                : 'border-rose-200 bg-rose-50 text-rose-900'
                            }`}
                          >
                            {feas.canFit ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                                <span>
                                  {tr('Passt (')}{feas.proposedStartTime}–{feas.proposedEndTime}
                                  {feas.vehicleCode ? ` · ${feas.vehicleCode}` : ''}
                                  {feas.travelBeforeMin !== null ? tr('· +{{v0}} Min. Anfahrt', { v0: feas.travelBeforeMin }) : ''}
                                  {feas.trafficLabel ? ` · ${feas.trafficLabel}` : ''})
                                </span>
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-700" />
                                <span>{feas.conflictSummary || 'Konflikt / Zeitfenster prüfen'}</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {req.status === 'pending' && (
                        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-12">
                          <div className="sm:col-span-2">
                            <label className="mb-0.5 block text-[10.5px] font-semibold text-slate-600">
                              {tr('Start')}</label>
                            <input
                              type="time"
                              value={d.startTime}
                              onChange={(e) => patchDraft(req, { startTime: e.target.value })}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-0.5 block text-[10.5px] font-semibold text-slate-600">
                              {tr('Ende')}</label>
                            <input
                              type="time"
                              value={d.endTime}
                              onChange={(e) => patchDraft(req, { endTime: e.target.value })}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="mb-0.5 block text-[10.5px] font-semibold text-slate-600">
                              {tr('Fahrzeug')}</label>
                            <select
                              value={d.vehicleId}
                              onChange={(e) => patchDraft(req, { vehicleId: e.target.value })}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              <option value="">{tr('Automatisch wählen')}</option>
                              {activeVehicles.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.code} · {v.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-5">
                            <label className="mb-0.5 block text-[10.5px] font-semibold text-slate-600">
                              {tr('Hinweis an Schüler (optional)')}</label>
                            <input
                              type="text"
                              value={d.decisionNote}
                              onChange={(e) => patchDraft(req, { decisionNote: e.target.value })}
                              placeholder={tr('z. B. Treffpunkt Bahnhof oder Alternativvorschlag')}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                          </div>

                          <div className="flex flex-wrap justify-end gap-2 sm:col-span-12 pt-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReject(req)}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>{tr('Ablehnen')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleApprove(req)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              )}
                              <span>{tr('1-Klick übernehmen')}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'open_slots' && (
          <div className="space-y-4">
            <form
              onSubmit={(e) => void handleCreateOpenSlot(e)}
              className="rounded-2xl border border-teal-200 bg-teal-50/45 p-4 text-xs space-y-3"
            >
              <div className="font-bold text-teal-950">
                {tr('Neuen offenen Buchungs-Slot freigeben (First-Come-First-Served)')}</div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[11px] font-semibold text-slate-700">{tr('Datum')}</label>
                  <input
                    type="date"
                    required
                    value={slotDate}
                    onChange={(e) => setSlotDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[11px] font-semibold text-slate-700">{tr('Start')}</label>
                  <input
                    type="time"
                    required
                    value={slotStart}
                    onChange={(e) => setSlotStart(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[11px] font-semibold text-slate-700">{tr('Ende')}</label>
                  <input
                    type="time"
                    required
                    value={slotEnd}
                    onChange={(e) => setSlotEnd(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[11px] font-semibold text-slate-700">{tr('Kategorie')}</label>
                  <select
                    value={slotCategory}
                    onChange={(e) => setSlotCategory(e.target.value as RideCategory)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {ALL_RIDE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {tr(RIDE_CATEGORY_LABELS[cat])}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-0.5 block text-[11px] font-semibold text-slate-700">{tr('Fahrzeug')}</label>
                  <select
                    value={slotVehicleId}
                    onChange={(e) => setSlotVehicleId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">{tr('Standard-Fahrzeug')}</option>
                    {activeVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.code} · {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-0.5 block text-[11px] font-semibold text-slate-700">
                    {tr('Treffpunkt-/Hinweis für Schüler (optional)')}</label>
                  <input
                    type="text"
                    value={slotPickupNote}
                    onChange={(e) => setSlotPickupNote(e.target.value)}
                    placeholder={tr('z. B. Abholung Filiale Nord oder Wohnort')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-600">
                    {tr('Klassen (leer = alle kompatiblen):')}</span>
                  {ALL_LICENSE_CLASSES.map((cls) => {
                    const selected = slotAllowedClasses.includes(cls);
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() =>
                          setSlotAllowedClasses((prev) =>
                            selected ? prev.filter((c) => c !== cls) : [...prev, cls],
                          )
                        }
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          selected
                            ? 'bg-teal-700 text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {cls}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="submit"
                  disabled={creatingSlot}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
                >
                  {creatingSlot ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>{tr('Slot freigeben')}</span>
                </button>
              </div>
            </form>

            {openBookingSlots.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                {tr('Noch keine offenen Buchungs-Slots angelegt.')}</div>
            ) : (
              <div className="space-y-2">
                {openBookingSlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">
                        {formatWeekdayShortDe(slot.slotDate)}, {formatDateDe(slot.slotDate)}
                      </span>
                      <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800">
                        {slot.startTime}–{slot.endTime} ({slot.durationMin} {tr('Min.)')}</span>
                      <CategoryBadge category={slot.category} compact />
                      {slot.vehicleCode && (
                        <VehicleBadge
                          code={slot.vehicleCode}
                          vehicleType={
                            activeVehicles.find((v) => v.id === slot.vehicleId)?.vehicleType
                          }
                          transmission={slot.vehicleTransmission ?? 'none'}
                          compact
                        />
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          slot.status === 'open'
                            ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                            : 'bg-sky-50 text-sky-900 ring-1 ring-sky-200'
                        }`}
                      >
                        {slot.status === 'open'
                          ? tr('Frei buchbar')
                          : tr('Gebucht ({{v0}})', { v0: slot.bookedByStudentName ?? 'Schüler' })}
                      </span>
                      {slot.pickupNote && (
                        <span className="text-slate-600">· {slot.pickupNote}</span>
                      )}
                    </div>
                    {slot.status === 'open' && (
                      <button
                        type="button"
                        disabled={busyId === slot.id}
                        onClick={() => void handleDeleteOpenSlot(slot.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{tr('Entfernen')}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
