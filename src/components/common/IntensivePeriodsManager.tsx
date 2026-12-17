import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Flame,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { addDays, formatDateDe, todayIso } from '../../domain/dateUtils';
import { getIntensivePeriodStatus } from '../../domain/intensivePeriods';
import type { IntensivePeriodUpsertPayload } from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import type {
  IntensiveDropoffLocationType,
  IntensiveWeekdayWindow,
  MaxBlockUnits,
  StudentIntensivePeriodDto,
  StudentSavedLocationDto,
} from '../../types/api';
import { useI18n } from '../../store/I18nContext';

const WEEKDAY_CHIPS: ReadonlyArray<{ num: number; short: string; label: string }> = [
  { num: 1, short: 'Mo', label: 'Montag' },
  { num: 2, short: 'Di', label: 'Dienstag' },
  { num: 3, short: 'Mi', label: 'Mittwoch' },
  { num: 4, short: 'Do', label: 'Donnerstag' },
  { num: 5, short: 'Fr', label: 'Freitag' },
  { num: 6, short: 'Sa', label: 'Samstag' },
  { num: 7, short: 'So', label: 'Sonntag' },
];

const TITLE_PRESETS = ['Sommerferien', 'Osterferien', 'Herbstferien', 'Urlaubswoche', 'Intensivwoche'];
const FOCUS_PRESETS = [
  'Sonderfahrten-Block abschließen',
  'Prüfungsvorbereitung',
  'Grundausbildung beschleunigen',
];

interface IntensivePeriodsManagerProps {
  mode: 'student' | 'instructor';
  periods: StudentIntensivePeriodDto[];
  savedLocations?: StudentSavedLocationDto[];
  onCreate: (payload: IntensivePeriodUpsertPayload) => Promise<void>;
  onUpdate: (periodId: string, payload: IntensivePeriodUpsertPayload) => Promise<void>;
  onDelete: (periodId: string) => Promise<void>;
  externalOpenCreateSignal?: number;
  compact?: boolean;
}

export const IntensivePeriodsManager: React.FC<IntensivePeriodsManagerProps> = ({
  mode,
  periods,
  savedLocations = [],
  onCreate,
  onUpdate,
  onDelete,
  externalOpenCreateSignal = 0,
  compact = false,
}) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const today = todayIso();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [title, setTitle] = useState('Ferien / Intensiv-Zeitraum');
  const [startDate, setStartDate] = useState(() => addDays(today, 1));
  const [endDate, setEndDate] = useState(() => addDays(today, 12));
  const [dailyStartTime, setDailyStartTime] = useState('08:00');
  const [dailyEndTime, setDailyEndTime] = useState('18:00');
  const [activeWeekdays, setActiveWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [showCustomWeekdays, setShowCustomWeekdays] = useState(false);
  const [weekdaySchedules, setWeekdaySchedules] = useState<
    Partial<Record<string, IntensiveWeekdayWindow>>
  >({});
  const [intensiveUnitsPerWeek, setIntensiveUnitsPerWeek] = useState(6);
  const [intensiveMaxBlockUnits, setIntensiveMaxBlockUnits] = useState<MaxBlockUnits>(3);
  const [focusGoal, setFocusGoal] = useState('');
  const [defaultPickupLocationId, setDefaultPickupLocationId] = useState('');
  const [defaultDropoffLocationType, setDefaultDropoffLocationType] =
    useState<IntensiveDropoffLocationType>('same_as_pickup');
  const [defaultDropoffLocationId, setDefaultDropoffLocationId] = useState('');

  const resetForm = () => {
    setEditingId(null);
    setTitle('Ferien / Intensiv-Zeitraum');
    setStartDate(addDays(today, 1));
    setEndDate(addDays(today, 12));
    setDailyStartTime('08:00');
    setDailyEndTime('18:00');
    setActiveWeekdays([1, 2, 3, 4, 5]);
    setShowCustomWeekdays(false);
    setWeekdaySchedules({});
    setIntensiveUnitsPerWeek(6);
    setIntensiveMaxBlockUnits(3);
    setFocusGoal('');
    setDefaultPickupLocationId('');
    setDefaultDropoffLocationType('same_as_pickup');
    setDefaultDropoffLocationId('');
  };

  useEffect(() => {
    if (externalOpenCreateSignal > 0) {
      resetForm();
      setFormOpen(true);
      containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenCreateSignal]);

  const openEdit = (p: StudentIntensivePeriodDto) => {
    setEditingId(p.id);
    setTitle(p.title);
    setStartDate(p.startDate);
    setEndDate(p.endDate);
    setDailyStartTime(p.dailyStartTime);
    setDailyEndTime(p.dailyEndTime);
    setActiveWeekdays(p.activeWeekdays.length > 0 ? p.activeWeekdays : [1, 2, 3, 4, 5]);
    setWeekdaySchedules(p.weekdaySchedules ?? {});
    setShowCustomWeekdays(Boolean(p.weekdaySchedules && Object.keys(p.weekdaySchedules).length > 0));
    setIntensiveUnitsPerWeek(p.intensiveUnitsPerWeek);
    setIntensiveMaxBlockUnits(p.intensiveMaxBlockUnits);
    setFocusGoal(p.focusGoal ?? '');
    setDefaultPickupLocationId(p.defaultPickupLocationId ?? '');
    setDefaultDropoffLocationType(p.defaultDropoffLocationType ?? 'same_as_pickup');
    setDefaultDropoffLocationId(p.defaultDropoffLocationId ?? '');
    setFormOpen(true);
  };

  const toggleWeekday = (num: number) => {
    setActiveWeekdays((prev) => {
      if (prev.includes(num)) {
        if (prev.length <= 1) return prev;
        return prev.filter((x) => x !== num);
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handleSave = async () => {
    if (!title.trim()) {
      pushToast('warning', 'Bitte einen Titel für den Intensiv-Zeitraum angeben.');
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      pushToast('warning', 'Das Enddatum muss am oder nach dem Startdatum liegen.');
      return;
    }
    if (!dailyStartTime || !dailyEndTime || dailyEndTime <= dailyStartTime) {
      pushToast('warning', 'Die Tages-Endzeit muss nach der Tages-Startzeit liegen.');
      return;
    }

    const cleanSchedules: Partial<Record<string, IntensiveWeekdayWindow>> = {};
    if (showCustomWeekdays) {
      for (const wd of activeWeekdays) {
        const cur = weekdaySchedules[String(wd)];
        if (cur && cur.startTime && cur.endTime) {
          if (cur.endTime <= cur.startTime) {
            pushToast('warning', tr('Abweichende Zeit am Wochentag {{v0}}: Endzeit muss größer als Startzeit sein.', { v0: wd }));
            return;
          }
          cleanSchedules[String(wd)] = { startTime: cur.startTime, endTime: cur.endTime };
        }
      }
    }

    const payload: IntensivePeriodUpsertPayload = {
      title: title.trim(),
      startDate,
      endDate,
      dailyStartTime,
      dailyEndTime,
      activeWeekdays,
      weekdaySchedules: Object.keys(cleanSchedules).length > 0 ? cleanSchedules : null,
      intensiveUnitsPerWeek: Math.min(20, Math.max(1, Number(intensiveUnitsPerWeek) || 6)),
      intensiveMaxBlockUnits,
      focusGoal: focusGoal.trim() || null,
      defaultPickupLocationId: defaultPickupLocationId || null,
      defaultDropoffLocationType,
      defaultDropoffLocationId:
        defaultDropoffLocationType === 'student_location'
          ? defaultDropoffLocationId || null
          : null,
    };

    setSaving(true);
    try {
      if (editingId) {
        await onUpdate(editingId, payload);
        pushToast('success', 'Ferien- / Intensiv-Zeitraum aktualisiert.');
      } else {
        await onCreate(payload);
        pushToast('success', 'Ferien- / Intensiv-Zeitraum gespeichert.');
      }
      setFormOpen(false);
      resetForm();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Intensiv-Zeitraum konnte nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: StudentIntensivePeriodDto) => {
    setDeletingId(p.id);
    try {
      await onDelete(p.id);
      if (editingId === p.id) {
        setFormOpen(false);
        resetForm();
      }
      pushToast('success', tr('Intensiv-Zeitraum „{{v0}}“ gelöscht.', { v0: p.title }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Zeitraum konnte nicht gelöscht werden.',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const nonHomeLocations = savedLocations.filter((l) => !l.isDefaultHome);

  return (
    <div
      ref={containerRef}
      className={`rounded-2xl border border-amber-200/90 bg-amber-50/35 ${
        compact ? 'p-3.5' : 'p-4'
      } space-y-3`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
            <Flame className="h-4 w-4 text-amber-600" />
            <span>{tr('Ferien- & Intensivkurs-Zeiträume')}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-amber-900/80">
            {mode === 'student'
              ? tr('Trage Schulferien oder Urlaub ein, wenn du ganztägig flexibel bist und kompakt mehr Einheiten pro Woche fahren möchtest. Danach gilt automatisch wieder dein Normalmodus.')
              : tr('Definiert befristete ganztägige Ferien-/Urlaubs-Zeitfenster mit erhöhtem Wochenziel. Nach Ablauf des Enddatums kehrt der Schüler automatisch in den Normalmodus zurück.')}
          </p>
        </div>
        {!formOpen && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 shadow-2xs hover:bg-amber-100/70"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{tr('Intensiv-Zeitraum anlegen')}</span>
          </button>
        )}
      </div>

      {periods.length === 0 && !formOpen && (
        <p className="rounded-xl border border-amber-200/60 bg-white/80 px-3 py-2.5 text-xs text-slate-600">
          {tr('Aktuell kein Ferien- oder Intensiv-Zeitraum hinterlegt.')}</p>
      )}

      {periods.length > 0 && (
        <div className="space-y-2">
          {periods.map((p) => {
            const status = getIntensivePeriodStatus(p, today);
            const pickupLoc = p.defaultPickupLocationId
              ? savedLocations.find((l) => l.id === p.defaultPickupLocationId)
              : null;
            return (
              <div
                key={p.id}
                className={`flex flex-wrap items-start justify-between gap-2 rounded-xl border bg-white p-3 ${
                  status === 'active'
                    ? 'border-amber-300 ring-1 ring-amber-200/70'
                    : status === 'upcoming'
                      ? 'border-sky-200'
                      : 'border-slate-200 opacity-75'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900">{p.title}</span>
                    {status === 'active' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-amber-900">
                        <CheckCircle2 className="h-3 w-3" /> {tr('Aktiv')}</span>
                    ) : status === 'upcoming' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-semibold text-sky-900">
                        <CalendarClock className="h-3 w-3" /> {tr('Geplant')}</span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
                        {tr('Abgelaufen · Normalmodus aktiv')}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    <span>
                      <strong>{tr('Zeitraum:')}</strong> {formatDateDe(p.startDate)} –{' '}
                      {formatDateDe(p.endDate)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-slate-400" />
                      {p.dailyStartTime}–{p.dailyEndTime} {tr('Uhr (')}{' '}{p.activeWeekdays
                        .map((d) => WEEKDAY_CHIPS.find((c) => c.num === d)?.short ?? d)
                        .join(', ')}
                      )
                    </span>
                    <span>
                      <strong>{tr('Ziel:')}</strong> {p.intensiveUnitsPerWeek} {tr('Std./Woche (max.')}{' '}
                      {p.intensiveMaxBlockUnits}{tr('er-Block)')}</span>
                    {pickupLoc && <span>{tr('Abholung:')}{' '}{pickupLoc.label}</span>}
                    {p.focusGoal && (
                      <span className="text-amber-900">{tr('Fokus:')}{' '}{p.focusGoal}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    title={tr('Bearbeiten')}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === p.id}
                    onClick={() => void handleDelete(p)}
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    title={tr('Löschen')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {formOpen && (
        <div className="space-y-3 rounded-xl border border-amber-300 bg-white p-3.5 shadow-2xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <CalendarPlus className="h-4 w-4 text-amber-600" />
              <span>
                {editingId ? tr('Intensiv-Zeitraum bearbeiten') : tr('Neuer Ferien- / Intensiv-Zeitraum')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                resetForm();
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-700">{tr('Bezeichnung')}</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              placeholder={tr('z. B. Sommerferien, Urlaubswoche')}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <div className="flex flex-wrap gap-1">
              {TITLE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTitle(tr(preset))}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-700 hover:bg-amber-50"
                >
                  {tr(preset)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('Von')}</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('Bis')}</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Tagesfenster ab')}</label>
              <input
                type="time"
                value={dailyStartTime}
                onChange={(e) => setDailyStartTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Tagesfenster bis')}</label>
              <input
                type="time"
                value={dailyEndTime}
                onChange={(e) => setDailyEndTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-700">{tr('Aktive Wochentage')}</span>
              <button
                type="button"
                onClick={() => setShowCustomWeekdays((v) => !v)}
                className="text-[11px] font-semibold text-amber-800 hover:underline"
              >
                {showCustomWeekdays
                  ? tr('Individuelle Wochentag-Zeiten ausblenden')
                  : tr('Abweichende Zeiten je Wochentag festlegen')}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_CHIPS.map((wd) => {
                const active = activeWeekdays.includes(wd.num);
                return (
                  <button
                    key={wd.num}
                    type="button"
                    onClick={() => toggleWeekday(wd.num)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      active
                        ? 'border-amber-500 bg-amber-100 text-amber-950'
                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    {wd.short}
                  </button>
                );
              })}
            </div>
            {showCustomWeekdays && (
              <div className="mt-2 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-2">
                {WEEKDAY_CHIPS.filter((wd) => activeWeekdays.includes(wd.num)).map((wd) => {
                  const cur = weekdaySchedules[String(wd.num)];
                  return (
                    <div key={wd.num} className="flex items-center gap-2 text-xs">
                      <span className="w-20 font-medium text-slate-700">{wd.label}:</span>
                      <input
                        type="time"
                        value={cur?.startTime ?? dailyStartTime}
                        onChange={(e) =>
                          setWeekdaySchedules((prev) => ({
                            ...prev,
                            [String(wd.num)]: {
                              startTime: e.target.value,
                              endTime: cur?.endTime ?? dailyEndTime,
                            },
                          }))
                        }
                        className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                      />
                      <span>–</span>
                      <input
                        type="time"
                        value={cur?.endTime ?? dailyEndTime}
                        onChange={(e) =>
                          setWeekdaySchedules((prev) => ({
                            ...prev,
                            [String(wd.num)]: {
                              startTime: cur?.startTime ?? dailyStartTime,
                              endTime: e.target.value,
                            },
                          }))
                        }
                        className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Intensiv-Wochenziel (Einheiten/Woche)')}</label>
              <input
                type="number"
                min={1}
                max={20}
                value={intensiveUnitsPerWeek}
                onChange={(e) => setIntensiveUnitsPerWeek(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Erlaubte Tages-Blockgröße im Intensivmodus')}</label>
              <select
                value={intensiveMaxBlockUnits}
                onChange={(e) => setIntensiveMaxBlockUnits(Number(e.target.value) as MaxBlockUnits)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value={1}>{tr('1 Einheit (45 Min.)')}</option>
                <option value={2}>{tr('2 Einheiten (90 Min. / Doppelstunde)')}</option>
                <option value={3}>{tr('3 Einheiten (135 Min. · Empfohlen für Überland)')}</option>
                <option value={4}>{tr('4 Einheiten (180 Min. · Kompakter Sonderfahrten-Block)')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Standard-Abholort im Zeitraum')}</label>
              <select
                value={defaultPickupLocationId}
                onChange={(e) => setDefaultPickupLocationId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">{tr('Wohnort (Standard)')}</option>
                {nonHomeLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.label} ({loc.street}, {loc.city})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Standard-Zielort')}</label>
              <select
                value={defaultDropoffLocationType}
                onChange={(e) =>
                  setDefaultDropoffLocationType(e.target.value as IntensiveDropoffLocationType)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="same_as_pickup">{tr('Wie Abholort')}</option>
                <option value="flexible">{tr('Flexibel (KI-Anschlusskette optimieren)')}</option>
                {nonHomeLocations.length > 0 && (
                  <option value="student_location">{tr('Anderer gespeicherter Ort')}</option>
                )}
              </select>
            </div>
          </div>

          {defaultDropoffLocationType === 'student_location' && (
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Gespeicherter Zielort')}</label>
              <select
                value={defaultDropoffLocationId}
                onChange={(e) => setDefaultDropoffLocationId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">{tr('Wohnort')}</option>
                {nonHomeLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.label} ({loc.street}, {loc.city})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-700">
              {tr('Optionales Fokus-Ziel')}</label>
            <input
              type="text"
              value={focusGoal}
              onChange={(e) => setFocusGoal(e.target.value)}
              maxLength={160}
              placeholder={tr('z. B. Sonderfahrten-Block abschließen')}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <div className="flex flex-wrap gap-1">
              {FOCUS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setFocusGoal(tr(preset))}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-700 hover:bg-amber-50"
                >
                  {tr(preset)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
            <span className="text-[11px] text-slate-500">
              {tr('Nach Ablauf des Enddatums gilt automatisch wieder der Normalmodus.')}</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  resetForm();
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                {tr('Abbrechen')}</button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {saving ? tr('Speichere…') : editingId ? 'Änderungen speichern' : 'Intensiv-Zeitraum speichern'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
