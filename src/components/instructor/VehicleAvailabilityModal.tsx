import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarDays,
  Check,
  Clock3,
  MapPin,
  Pencil,
  Plus,
  Repeat,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  addDays,
  formatDateDe,
  formatDateShortDe,
  formatWeekdayShortDe,
  getIsoWeekNumber,
  getMondayOfWeek,
  todayIso,
  WEEKDAY_LABELS_SHORT,
  WEEKDAY_TO_NUM,
  WEEKDAYS,
} from '../../domain/dateUtils';
import {
  formatWeekdaysShortDe,
  getEffectiveVehicleAllowedWindowsForDate,
  previewRecurringRuleWeeks,
} from '../../domain/vehicleAvailability';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  VehicleAvailabilityConflictRideDto,
  VehicleAvailabilityMode,
  VehicleAvailabilityRuleDto,
  VehicleAvailabilityRuleKind,
  VehicleDto,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { VehicleBadge } from '../common/VehicleBadge';
import { useI18n } from '../../store/I18nContext';

export interface VehicleAvailabilityModalProps {
  isOpen: boolean;
  vehicle: VehicleDto | null;
  onClose: () => void;
}

type ModalTab = 'overview' | 'wizard' | 'form';

export const VehicleAvailabilityModal: React.FC<VehicleAvailabilityModalProps> = ({
  isOpen,
  vehicle,
  onClose,
}) => {
  const { tr } = useI18n();
  const {
    workspace,
    setVehicleAvailabilityMode,
    checkVehicleAvailabilityConflicts,
    createVehicleAvailabilityRule,
    applyAlternatingVehicleWizard,
    updateVehicleAvailabilityRule,
    deleteVehicleAvailabilityRule,
  } = useInstructor();
  const { pushToast } = useToast();

  const liveVehicle = useMemo(
    () => workspace?.vehicles.find((v) => v.id === vehicle?.id) ?? vehicle,
    [workspace?.vehicles, vehicle],
  );
  const currentMode: VehicleAvailabilityMode =
    liveVehicle?.availabilityMode === 'scheduled_windows'
      ? 'scheduled_windows'
      : 'unrestricted';

  const vehicleRules = useMemo(
    () =>
      (workspace?.vehicleAvailabilityRules ?? []).filter(
        (r) => liveVehicle && r.vehicleId === liveVehicle.id,
      ),
    [workspace?.vehicleAvailabilityRules, liveVehicle],
  );

  const instructors = useMemo(() => {
    if (!workspace) return [];
    if (workspace.schoolInstructors && workspace.schoolInstructors.length > 0) {
      return workspace.schoolInstructors;
    }
    return [
      {
        id: workspace.instructorProfile.id,
        fullName: workspace.instructorProfile.fullName || 'Aktueller Fahrlehrer',
        role: 'instructor' as const,
      },
    ];
  }, [workspace]);

  const [tab, setTab] = useState<ModalTab>('overview');
  const [busy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<VehicleAvailabilityConflictRideDto[]>([]);
  const [conflictsCheckedLabel, setConflictsCheckedLabel] = useState<string | null>(null);

  // Wizard state
  const defaultNextMonday = useMemo(() => getMondayOfWeek(addDays(todayIso(), 7)), []);
  const [wizInstrA, setWizInstrA] = useState('');
  const [wizInstrB, setWizInstrB] = useState('');
  const [wizAnchorDate, setWizAnchorDate] = useState(defaultNextMonday);
  const [wizIntervalWeeks, setWizIntervalWeeks] = useState(2);
  const [wizWeekdays, setWizWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [wizStartTime, setWizStartTime] = useState('07:00');
  const [wizEndTime, setWizEndTime] = useState('20:00');
  const [wizHandoverBranchId, setWizHandoverBranchId] = useState('');
  const [wizHandoverSpecialId, setWizHandoverSpecialId] = useState('');
  const [wizHandoverLabel, setWizHandoverLabel] = useState('');
  const [wizReplaceExisting, setWizReplaceExisting] = useState(true);

  // Rule / override form state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleKind, setRuleKind] = useState<VehicleAvailabilityRuleKind>('recurring_pattern');
  const [ruleInstructorId, setRuleInstructorId] = useState('');
  const [ruleIntervalWeeks, setRuleIntervalWeeks] = useState(2);
  const [ruleAnchorDate, setRuleAnchorDate] = useState(defaultNextMonday);
  const [ruleWeekdays, setRuleWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [ruleSpecificDate, setRuleSpecificDate] = useState(() => addDays(todayIso(), 1));
  const [ruleStartTime, setRuleStartTime] = useState('08:00');
  const [ruleEndTime, setRuleEndTime] = useState('18:00');
  const [ruleSwapWithInstructorId, setRuleSwapWithInstructorId] = useState('');
  const [ruleHandoverBranchId, setRuleHandoverBranchId] = useState('');
  const [ruleHandoverSpecialId, setRuleHandoverSpecialId] = useState('');
  const [ruleHandoverLabel, setRuleHandoverLabel] = useState('');
  const [ruleNotes, setRuleNotes] = useState('');

  useEffect(() => {
    if (!isOpen || !liveVehicle) return;
    setTab('overview');
    setConflicts([]);
    setConflictsCheckedLabel(null);
    setEditingRuleId(null);

    const activeInstId = workspace?.instructorProfile.id ?? '';
    const firstColleague = instructors.find((i) => i.id !== activeInstId)?.id ?? '';
    setWizInstrA(liveVehicle.defaultInstructorId || activeInstId || instructors[0]?.id || '');
    setWizInstrB(firstColleague || instructors[1]?.id || '');
    setWizAnchorDate(defaultNextMonday);
    setWizIntervalWeeks(2);
    setWizWeekdays([1, 2, 3, 4, 5]);
    setWizStartTime('07:00');
    setWizEndTime('20:00');
    setWizHandoverBranchId(liveVehicle.homeBranchId ?? '');
    setWizHandoverSpecialId('');
    setWizHandoverLabel('');
    setWizReplaceExisting(true);

    setRuleKind('date_override_deny');
    setRuleInstructorId(activeInstId || instructors[0]?.id || '');
    setRuleIntervalWeeks(2);
    setRuleAnchorDate(defaultNextMonday);
    setRuleWeekdays([1, 2, 3, 4, 5]);
    setRuleSpecificDate(addDays(todayIso(), 1));
    setRuleStartTime('08:00');
    setRuleEndTime('12:30');
    setRuleSwapWithInstructorId('');
    setRuleHandoverBranchId(liveVehicle.homeBranchId ?? '');
    setRuleHandoverSpecialId('');
    setRuleHandoverLabel('');
    setRuleNotes('');
  }, [isOpen, liveVehicle?.id, defaultNextMonday, instructors, workspace?.instructorProfile.id]);

  const wizWeeksA = useMemo(
    () => previewRecurringRuleWeeks(wizAnchorDate || defaultNextMonday, wizIntervalWeeks, 3),
    [wizAnchorDate, wizIntervalWeeks, defaultNextMonday],
  );
  const wizWeeksB = useMemo(
    () =>
      previewRecurringRuleWeeks(
        addDays(getMondayOfWeek(wizAnchorDate || defaultNextMonday), 7),
        wizIntervalWeeks,
        3,
      ),
    [wizAnchorDate, wizIntervalWeeks, defaultNextMonday],
  );

  const preview14Days = useMemo(() => {
    if (!liveVehicle || !workspace) return [];
    const today = todayIso();
    return Array.from({ length: 14 }, (_, idx) => {
      const dateIso = addDays(today, idx);
      const wins = getEffectiveVehicleAllowedWindowsForDate({
        vehicle: { ...liveVehicle, availabilityMode: currentMode },
        rules: vehicleRules,
        instructorId: workspace.instructorProfile.id,
        dateIso,
      });
      return {
        dateIso,
        isoWeek: getIsoWeekNumber(dateIso),
        allowed: wins.length > 0,
        windowLabel: wins.map((w) => `${w.startTime}–${w.endTime}`).join(', '),
      };
    });
  }, [liveVehicle, currentMode, vehicleRules, workspace]);

  if (!isOpen || !liveVehicle || !workspace) return null;

  const toggleDayInList = (dayNum: number, list: number[], setter: (next: number[]) => void) => {
    if (list.includes(dayNum)) {
      setter(list.filter((n) => n !== dayNum));
    } else {
      setter([...list, dayNum].sort((a, b) => a - b));
    }
  };

  const openEditRule = (rule: VehicleAvailabilityRuleDto) => {
    setEditingRuleId(rule.id);
    setRuleKind(rule.ruleKind);
    setRuleInstructorId(rule.instructorId ?? '');
    setRuleIntervalWeeks(rule.recurrenceIntervalWeeks || 1);
    setRuleAnchorDate(rule.anchorDate || defaultNextMonday);
    setRuleWeekdays(rule.weekdays.length > 0 ? rule.weekdays : [1, 2, 3, 4, 5]);
    setRuleSpecificDate(rule.specificDate || addDays(todayIso(), 1));
    setRuleStartTime(rule.startTime);
    setRuleEndTime(rule.endTime);
    setRuleSwapWithInstructorId('');
    setRuleHandoverBranchId(rule.handoverBranchId ?? '');
    setRuleHandoverSpecialId(rule.handoverSpecialLocationId ?? '');
    setRuleHandoverLabel(rule.handoverLocationLabel ?? '');
    setRuleNotes(rule.notes ?? '');
    setConflicts([]);
    setConflictsCheckedLabel(null);
    setTab('form');
  };

  const handleModeSwitch = async (nextMode: VehicleAvailabilityMode) => {
    if (nextMode === currentMode || busy) return;
    setBusy(true);
    try {
      const res = await setVehicleAvailabilityMode(liveVehicle.id, nextMode);
      setConflicts(res.conflictingRides);
      setConflictsCheckedLabel(
        nextMode === 'scheduled_windows'
          ? 'Modus auf „Zeitfenster / Rhythmus-Teilung“ umgestellt.'
          : 'Modus auf „Uneingeschränkt (ganzer Pool)“ umgestellt.',
      );
      pushToast(
        res.conflictingRides.length > 0 ? 'info' : 'success',
        res.conflictingRides.length > 0
          ? `Modus gespeichert (${res.conflictingRides.length} bestehende Fahrt(en) außerhalb der Fenster).`
          : 'Verfügbarkeitsmodus gespeichert.',
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Moduswechsel fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckWizardConflicts = async () => {
    if (!wizInstrA || !wizInstrB) return;
    setBusy(true);
    try {
      const found = await checkVehicleAvailabilityConflicts({
        vehicleId: liveVehicle.id,
        wizard: {
          instructorAId: wizInstrA,
          instructorBId: wizInstrB,
          anchorDate: wizAnchorDate,
          weekdays: wizWeekdays,
          startTime: wizStartTime,
          endTime: wizEndTime,
          intervalWeeks: wizIntervalWeeks,
          handoverBranchId: wizHandoverBranchId || null,
          handoverSpecialLocationId: wizHandoverSpecialId || null,
          handoverLocationLabel: wizHandoverLabel.trim() || null,
          replaceExistingRecurring: wizReplaceExisting,
        },
      });
      setConflicts(found);
      setConflictsCheckedLabel(
        found.length === 0
          ? 'Keine Terminkonflikte in den nächsten 12 Wochen gefunden.'
          : `${found.length} bestehende Fahrt(en) kollidieren mit dem neuen Wechselrhythmus:`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Konfliktprüfung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyWizard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wizInstrA || !wizInstrB) {
      pushToast('error', 'Bitte beide Fahrlehrer auswählen.');
      return;
    }
    if (wizInstrA === wizInstrB) {
      pushToast('error', 'Bitte zwei unterschiedliche Fahrlehrer wählen.');
      return;
    }
    if (wizWeekdays.length === 0) {
      pushToast('error', 'Bitte mindestens einen Wochentag wählen.');
      return;
    }
    setBusy(true);
    try {
      const res = await applyAlternatingVehicleWizard({
        vehicleId: liveVehicle.id,
        instructorAId: wizInstrA,
        instructorBId: wizInstrB,
        anchorDate: wizAnchorDate,
        weekdays: wizWeekdays,
        startTime: wizStartTime,
        endTime: wizEndTime,
        intervalWeeks: wizIntervalWeeks,
        handoverBranchId: wizHandoverBranchId || null,
        handoverSpecialLocationId: wizHandoverSpecialId || null,
        handoverLocationLabel: wizHandoverLabel.trim() || null,
        replaceExistingRecurring: wizReplaceExisting,
      });
      setConflicts(res.conflictingRides);
      setConflictsCheckedLabel(
        res.conflictingRides.length > 0
          ? `Wechselrhythmus gespeichert · ${res.conflictingRides.length} bestehende Fahrt(en) prüfen:`
          : null,
      );
      pushToast(
        'success',
        tr('{{v0}}-Wochen-Wechsel eingerichtet (A: KW {{v1}}; B: KW {{v2}}).', { v0: wizIntervalWeeks, v1: res.previewWeeksA.join(', '), v2: res.previewWeeksB.join(', ') }),
      );
      setTab('overview');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Wechselrhythmus fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const buildRuleFormPayload = () => ({
    instructorId: ruleInstructorId || null,
    ruleKind,
    recurrenceIntervalWeeks: ruleKind === 'recurring_pattern' ? ruleIntervalWeeks : 1,
    anchorDate: ruleKind === 'recurring_pattern' ? ruleAnchorDate : null,
    weekdays: ruleKind === 'recurring_pattern' ? ruleWeekdays : [],
    specificDate: ruleKind === 'recurring_pattern' ? null : ruleSpecificDate,
    startTime: ruleStartTime,
    endTime: ruleEndTime,
    handoverBranchId: ruleHandoverBranchId || null,
    handoverSpecialLocationId: ruleHandoverSpecialId || null,
    handoverLocationLabel: ruleHandoverLabel.trim() || null,
    notes: ruleNotes.trim() || null,
    ...(ruleKind !== 'recurring_pattern' && !editingRuleId && ruleSwapWithInstructorId
      ? { swapWithInstructorId: ruleSwapWithInstructorId }
      : {}),
  });

  const handleCheckRuleConflicts = async () => {
    setBusy(true);
    try {
      const candidate = buildRuleFormPayload();
      const found = await checkVehicleAvailabilityConflicts({
        vehicleId: liveVehicle.id,
        mode: 'scheduled_windows',
        candidateRule: candidate,
        ...(editingRuleId ? { replaceRuleId: editingRuleId } : {}),
      });
      setConflicts(found);
      setConflictsCheckedLabel(
        found.length === 0
          ? 'Keine bestehenden Fahrten im Konflikt.'
          : `${found.length} bestehende Fahrt(en) werden durch diese Regel betroffen:`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Konfliktprüfung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRuleForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = buildRuleFormPayload();
      if (editingRuleId) {
        const res = await updateVehicleAvailabilityRule(editingRuleId, payload);
        setConflicts(res.conflictingRides);
        pushToast('success', 'Verfügbarkeitsregel aktualisiert.');
      } else {
        const res = await createVehicleAvailabilityRule({
          vehicleId: liveVehicle.id,
          ...payload,
        });
        setConflicts(res.conflictingRides);
        pushToast(
          'success',
          payload.swapWithInstructorId
            ? 'Tausch-Ausnahme für beide Kollegen gespeichert.'
            : 'Verfügbarkeitsregel gespeichert.',
        );
      }
      setEditingRuleId(null);
      setTab('overview');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (id: string) => {
    setBusy(true);
    try {
      const res = await deleteVehicleAvailabilityRule(id);
      setConflicts(res.conflictingRides);
      pushToast('info', 'Regel entfernt.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tr('Fahrzeug-Verfügbarkeit & Rhythmus-Teilung')}
      subtitle={`${liveVehicle.code} · ${liveVehicle.label}`}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <VehicleBadge
            code={liveVehicle.code}
            vehicleType={liveVehicle.vehicleType}
            transmission={liveVehicle.transmission}
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleModeSwitch('unrestricted')}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                currentMode === 'unrestricted'
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {tr('Uneingeschränkt (ganzer Pool)')}</button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleModeSwitch('scheduled_windows')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                currentMode === 'scheduled_windows'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>{tr('Feste Zeitfenster / Teilen')}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'overview'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {tr('Übersicht & Regeln (')}{vehicleRules.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingRuleId(null);
              setConflicts([]);
              setConflictsCheckedLabel(null);
              setTab('wizard');
            }}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'wizard'
                ? 'bg-teal-700 text-white'
                : 'bg-teal-50 text-teal-900 hover:bg-teal-100'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>{tr('2-Wochen-Wechsel Assistent')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingRuleId(null);
              setConflicts([]);
              setConflictsCheckedLabel(null);
              setTab('form');
            }}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'form'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{editingRuleId ? tr('Regel bearbeiten') : tr('Ausnahme / Tausch / Regel')}</span>
          </button>
        </div>

        {(conflicts.length > 0 || conflictsCheckedLabel) && (
          <div
            className={`rounded-xl border p-3 text-xs ${
              conflicts.length > 0
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {conflicts.length > 0 ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
              )}
              <span>{conflictsCheckedLabel}</span>
            </div>
            {conflicts.length > 0 && (
              <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto pl-5 list-disc">
                {conflicts.map((c) => (
                  <li key={c.rideId}>
                    <strong>{formatDateDe(c.date)}</strong> {c.startTime}–{c.endTime} ·{' '}
                    {c.studentName} ({c.instructorName})
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'overview' && (
          <div className="space-y-4">
            {currentMode === 'scheduled_windows' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>{tr('14-Tage-Vorschau für')}{' '}{workspace.instructorProfile.fullName || 'Sie'}</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {tr('Grün = zugewiesen · Grau schraffiert = Kollege / nicht zugewiesen')}</span>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {preview14Days.map((day) => (
                    <div
                      key={day.dateIso}
                      title={
                        day.allowed
                          ? `${formatDateDe(day.dateIso)}: ${day.windowLabel}`
                          : tr('{{v0}}: nicht zugewiesen', { v0: formatDateDe(day.dateIso) })
                      }
                      className={`rounded-lg border px-1.5 py-1 text-center text-[10px] ${
                        day.allowed
                          ? 'border-teal-300 bg-teal-50 text-teal-950'
                          : 'border-dashed border-slate-300 bg-slate-100 text-slate-600'
                      }`}
                    >
                      <div className="font-bold">
                        {formatWeekdayShortDe(day.dateIso)} {formatDateShortDe(day.dateIso)}
                      </div>
                      <div className="text-[9.5px] opacity-80">{tr('KW')}{' '}{day.isoWeek}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {vehicleRules.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-600">
                <p className="font-semibold text-slate-800">
                  {tr('Noch keine Verfügbarkeitsregeln oder Ausnahmen hinterlegt.')}</p>
                <p className="mt-1">
                  {tr('Starten Sie z. B. den')}{' '}<strong>{tr('2-Wochen-Wechsel Assistenten')}</strong>{tr(', um das Fahrzeug im KW-Rhythmus zwischen zwei Fahrlehrern aufzuteilen.')}</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {vehicleRules.map((r) => {
                  const isRecurring = r.ruleKind === 'recurring_pattern';
                  const isDeny = r.ruleKind === 'date_override_deny';
                  const kwPreview = isRecurring
                    ? previewRecurringRuleWeeks(
                        r.anchorDate || r.createdAt.slice(0, 10),
                        r.recurrenceIntervalWeeks,
                        4,
                      )
                    : [];
                  const handoverText =
                    r.handoverLocationLabel ||
                    r.handoverSpecialLocationName ||
                    (r.handoverBranchName ? `Filiale ${r.handoverBranchName}` : null);
                  return (
                    <div
                      key={r.id}
                      className={`flex flex-wrap items-start justify-between gap-2 rounded-xl border p-3 text-xs ${
                        isRecurring
                          ? 'border-slate-200 bg-white'
                          : isDeny
                            ? 'border-rose-200 bg-rose-50/50'
                            : 'border-emerald-200 bg-emerald-50/50'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-bold ${
                              isRecurring
                                ? 'bg-slate-900 text-white'
                                : isDeny
                                  ? 'bg-rose-700 text-white'
                                  : 'bg-emerald-700 text-white'
                            }`}
                          >
                            {isRecurring
                              ? r.recurrenceIntervalWeeks > 1
                                ? `Alle ${r.recurrenceIntervalWeeks} Wochen`
                                : 'Jede Woche'
                              : isDeny
                                ? 'Sperre / Abgabe'
                                : 'Sonder-Freigabe'}
                          </span>
                          <span className="font-bold text-slate-900">
                            {r.instructorName || 'Alle Fahrlehrer'}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-slate-700">
                            <Clock3 className="h-3 w-3" />
                            {r.startTime}–{r.endTime}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                          {isRecurring ? (
                            <>
                              <span>{formatWeekdaysShortDe(r.weekdays)}</span>
                              {kwPreview.map((kw) => (
                                <span
                                  key={kw.mondayIso}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700"
                                >
                                  {tr('KW')}{' '}{kw.isoWeek}
                                </span>
                              ))}
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                              <CalendarDays className="h-3 w-3" />
                              {r.specificDate ? formatDateDe(r.specificDate) : tr('Datum')}
                            </span>
                          )}
                          {handoverText && (
                            <span className="inline-flex items-center gap-1 text-slate-700">
                              <MapPin className="h-3 w-3" />
                              {tr('Übergabe:')}{' '}{handoverText}
                            </span>
                          )}
                        </div>
                        {r.notes && <div className="text-[11px] italic text-slate-500">{r.notes}</div>}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openEditRule(r)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                          title={tr('Regel bearbeiten')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteRule(r.id)}
                          className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                          title={tr('Regel löschen')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'wizard' && (
          <form onSubmit={handleApplyWizard} className="space-y-3 text-xs">
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-teal-950">
              {tr('Richtet das abwechselnde Fahrzeug-Sharing mit einem Klick ein und aktiviert automatisch die Zeitfenster-Steuerung für dieses Fahrzeug.')}</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  {tr('Fahrlehrer A (startet ab Startwoche)')}</label>
                <select
                  value={wizInstrA}
                  onChange={(e) => setWizInstrA(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">{tr('Bitte wählen…')}</option>
                  {instructors.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName}
                    </option>
                  ))}
                </select>
                <div className="mt-1 flex flex-wrap gap-1">
                  {wizWeeksA.map((w) => (
                    <span
                      key={w.mondayIso}
                      className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-900"
                    >
                      {tr('KW')}{' '}{w.isoWeek}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  {tr('Fahrlehrer B (Folgewoche)')}</label>
                <select
                  value={wizInstrB}
                  onChange={(e) => setWizInstrB(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">{tr('Bitte wählen…')}</option>
                  {instructors.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName}
                    </option>
                  ))}
                </select>
                <div className="mt-1 flex flex-wrap gap-1">
                  {wizWeeksB.map((w) => (
                    <span
                      key={w.mondayIso}
                      className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-900"
                    >
                      {tr('KW')}{' '}{w.isoWeek}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-1">
                <label className="mb-1 block font-semibold text-slate-700">{tr('Startwoche (Datum)')}</label>
                <input
                  type="date"
                  value={wizAnchorDate}
                  onChange={(e) => setWizAnchorDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">{tr('Rhythmus (Wochen)')}</label>
                <input
                  type="number"
                  min={2}
                  max={8}
                  value={wizIntervalWeeks}
                  onChange={(e) => setWizIntervalWeeks(Number(e.target.value) || 2)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">{tr('Von')}</label>
                <input
                  type="time"
                  value={wizStartTime}
                  onChange={(e) => setWizStartTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">{tr('Bis')}</label>
                <input
                  type="time"
                  value={wizEndTime}
                  onChange={(e) => setWizEndTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">{tr('Wochentage')}</label>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((wd) => {
                  const num = WEEKDAY_TO_NUM[wd];
                  const active = wizWeekdays.includes(num);
                  return (
                    <button
                      key={wd}
                      type="button"
                      onClick={() => toggleDayInList(num, wizWeekdays, setWizWeekdays)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {tr(WEEKDAY_LABELS_SHORT[wd])}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  {tr('Übergabe-Filiale (optional)')}</label>
                <select
                  value={wizHandoverBranchId}
                  onChange={(e) => setWizHandoverBranchId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="">{tr('Keine')}</option>
                  {workspace.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  {tr('Übergabe-Sonderort (optional)')}</label>
                <select
                  value={wizHandoverSpecialId}
                  onChange={(e) => setWizHandoverSpecialId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="">{tr('Keiner')}</option>
                  {(workspace.specialLocations ?? []).map((sl) => (
                    <option key={sl.id} value={sl.id}>
                      {sl.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  {tr('Übergabe-Hinweis (optional)')}</label>
                <input
                  type="text"
                  value={wizHandoverLabel}
                  onChange={(e) => setWizHandoverLabel(e.target.value)}
                  placeholder={tr('z. B. Schlüsselbox Filiale Nord')}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={wizReplaceExisting}
                onChange={(e) => setWizReplaceExisting(e.target.checked)}
              />
              <span>{tr('Bestehende wiederkehrende Rhythmus-Regeln dieses Fahrzeugs ersetzen')}</span>
            </label>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCheckWizardConflicts()}
                className="rounded-xl border border-slate-300 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                {tr('Konflikte prüfen')}</button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{tr('Wechselrhythmus aktivieren')}</span>
              </button>
            </div>
          </form>
        )}

        {tab === 'form' && (
          <form onSubmit={handleSaveRuleForm} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">{tr('Regeltyp')}</label>
                <select
                  value={ruleKind}
                  onChange={(e) => setRuleKind(e.target.value as VehicleAvailabilityRuleKind)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="date_override_deny">{tr('Einmalige Sperre / Abgabe')}</option>
                  <option value="date_override_allow">{tr('Einmalige Sonder-Freigabe')}</option>
                  <option value="recurring_pattern">{tr('Wiederkehrendes Muster')}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">{tr('Fahrlehrer')}</label>
                <select
                  value={ruleInstructorId}
                  onChange={(e) => setRuleInstructorId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">{tr('Alle Fahrlehrer')}</option>
                  {instructors.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {ruleKind === 'recurring_pattern' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">{tr('Alle X Wochen')}</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={ruleIntervalWeeks}
                      onChange={(e) => setRuleIntervalWeeks(Number(e.target.value) || 1)}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">{tr('Startwoche')}</label>
                    <input
                      type="date"
                      value={ruleAnchorDate}
                      onChange={(e) => setRuleAnchorDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">{tr('Von')}</label>
                    <input
                      type="time"
                      value={ruleStartTime}
                      onChange={(e) => setRuleStartTime(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">{tr('Bis')}</label>
                    <input
                      type="time"
                      value={ruleEndTime}
                      onChange={(e) => setRuleEndTime(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((wd) => {
                    const num = WEEKDAY_TO_NUM[wd];
                    const active = ruleWeekdays.includes(num);
                    return (
                      <button
                        key={wd}
                        type="button"
                        onClick={() => toggleDayInList(num, ruleWeekdays, setRuleWeekdays)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {tr(WEEKDAY_LABELS_SHORT[wd])}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">{tr('Datum')}</label>
                    <input
                      type="date"
                      value={ruleSpecificDate}
                      onChange={(e) => setRuleSpecificDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">{tr('Von')}</label>
                    <input
                      type="time"
                      value={ruleStartTime}
                      onChange={(e) => setRuleStartTime(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">{tr('Bis')}</label>
                    <input
                      type="time"
                      value={ruleEndTime}
                      onChange={(e) => setRuleEndTime(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                </div>

                {!editingRuleId && (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-2.5">
                    <label className="mb-1 block font-semibold text-indigo-950">
                      {tr('Optional: Direkt mit Kollege tauschen (Gegenbuchung automatisch anlegen)')}</label>
                    <select
                      value={ruleSwapWithInstructorId}
                      onChange={(e) => setRuleSwapWithInstructorId(e.target.value)}
                      className="w-full rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5"
                    >
                      <option value="">{tr('Kein automatischer Tausch (nur diese Ausnahme)')}</option>
                      {instructors
                        .filter((i) => i.id !== ruleInstructorId)
                        .map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.fullName} {tr('(bekommt automatisch Gegenregel)')}</option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">{tr('Übergabe-Filiale')}</label>
                <select
                  value={ruleHandoverBranchId}
                  onChange={(e) => setRuleHandoverBranchId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="">{tr('Keine')}</option>
                  {workspace.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">{tr('Übergabe-Sonderort')}</label>
                <select
                  value={ruleHandoverSpecialId}
                  onChange={(e) => setRuleHandoverSpecialId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="">{tr('Keiner')}</option>
                  {(workspace.specialLocations ?? []).map((sl) => (
                    <option key={sl.id} value={sl.id}>
                      {sl.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">{tr('Übergabe-Hinweis')}</label>
                <input
                  type="text"
                  value={ruleHandoverLabel}
                  onChange={(e) => setRuleHandoverLabel(e.target.value)}
                  placeholder={tr('Optional')}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">{tr('Notiz (optional)')}</label>
              <input
                type="text"
                value={ruleNotes}
                onChange={(e) => setRuleNotes(e.target.value)}
                placeholder={tr('z. B. Prüfung vormittags bei Kollege B')}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCheckRuleConflicts()}
                className="rounded-xl border border-slate-300 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                {tr('Konflikte prüfen')}</button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{editingRuleId ? tr('Regel aktualisieren') : tr('Regel speichern')}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};
