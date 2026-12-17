import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  Users,
} from 'lucide-react';
import { formatDateDe, todayIso } from '../../domain/dateUtils';
import {
  SCHEDULE_TIME_BLOCK_CATEGORY_LABELS,
  SCHEDULE_TIME_BLOCK_QUICK_PRESETS,
  computeEffectiveBlockWindow,
  findLocalRidesConflictingWithBlock,
  type ScheduleTimeBlockPreset,
} from '../../domain/scheduleTimeBlocks';
import { RIDE_CATEGORY_SHORT_LABELS } from '../../domain/trainingRules';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  ScheduleTimeBlockCategory,
  ScheduleTimeBlockConflictRideDto,
  ScheduleTimeBlockDto,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { useI18n } from '../../store/I18nContext';

export interface ScheduleTimeBlockPrefill {
  blockDate?: string;
  startTime?: string;
  endTime?: string;
  bufferBeforeMin?: number;
  bufferAfterMin?: number;
  blockCategory?: ScheduleTimeBlockCategory;
  title?: string;
  branchId?: string | null;
  instructorId?: string | null;
}

interface ScheduleTimeBlockModalProps {
  isOpen: boolean;
  initialBlock?: ScheduleTimeBlockDto | null;
  prefill?: ScheduleTimeBlockPrefill;
  onClose: () => void;
  onSaved?: (block: ScheduleTimeBlockDto, conflicts: ScheduleTimeBlockConflictRideDto[]) => void;
}

const BUFFER_QUICK_OPTIONS = [0, 10, 15, 30] as const;

export const ScheduleTimeBlockModal: React.FC<ScheduleTimeBlockModalProps> = ({
  isOpen,
  initialBlock = null,
  prefill,
  onClose,
  onSaved,
}) => {
  const { tr } = useI18n();
  const { user } = useAuth();
  const {
    workspace,
    createScheduleTimeBlock,
    updateScheduleTimeBlock,
    deleteScheduleTimeBlock,
    checkScheduleTimeBlockConflicts,
  } = useInstructor();
  const { pushToast } = useToast();

  const canChooseSchoolScope =
    user?.role === 'school_admin' || user?.role === 'dispatcher';
  const defaultInstructorId = workspace?.instructorProfile.id ?? user?.id ?? null;

  const [blockCategory, setBlockCategory] =
    useState<ScheduleTimeBlockCategory>('theory_class');
  const [title, setTitle] = useState('Theorieunterricht');
  const [blockDate, setBlockDate] = useState(todayIso());
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('19:30');
  const [bufferBeforeMin, setBufferBeforeMin] = useState(15);
  const [bufferAfterMin, setBufferAfterMin] = useState(0);
  const [branchId, setBranchId] = useState<string>('');
  const [scopeInstructorId, setScopeInstructorId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const [serverConflicts, setServerConflicts] = useState<
    ScheduleTimeBlockConflictRideDto[] | null
  >(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialBlock) {
      setBlockCategory(initialBlock.blockCategory);
      setTitle(initialBlock.title);
      setBlockDate(initialBlock.blockDate);
      setStartTime(initialBlock.startTime);
      setEndTime(initialBlock.endTime);
      setBufferBeforeMin(initialBlock.bufferBeforeMin);
      setBufferAfterMin(initialBlock.bufferAfterMin);
      setBranchId(initialBlock.branchId ?? '');
      setScopeInstructorId(initialBlock.instructorId ?? '__school_wide__');
    } else {
      const defBranch =
        workspace?.branches.find((b) => b.isDefaultStart && b.isActive)?.id ??
        workspace?.branches.find((b) => b.isActive)?.id ??
        '';
      setBlockCategory(prefill?.blockCategory ?? 'theory_class');
      setTitle(prefill?.title ?? 'Theorieunterricht');
      setBlockDate(prefill?.blockDate ?? todayIso());
      setStartTime(prefill?.startTime ?? '18:00');
      setEndTime(prefill?.endTime ?? '19:30');
      setBufferBeforeMin(prefill?.bufferBeforeMin ?? 15);
      setBufferAfterMin(prefill?.bufferAfterMin ?? 0);
      setBranchId(prefill?.branchId !== undefined ? (prefill.branchId ?? '') : defBranch);
      if (!canChooseSchoolScope) {
        setScopeInstructorId(user?.id ?? defaultInstructorId ?? '');
      } else if (prefill?.instructorId === null) {
        setScopeInstructorId('__school_wide__');
      } else {
        setScopeInstructorId(prefill?.instructorId ?? defaultInstructorId ?? '__school_wide__');
      }
    }
    setServerConflicts(null);
  }, [isOpen, initialBlock, prefill, workspace, canChooseSchoolScope, user?.id, defaultInstructorId]);

  const resolvedInstructorId: string | null = useMemo(() => {
    if (!canChooseSchoolScope) {
      return user?.id ?? defaultInstructorId;
    }
    return scopeInstructorId === '__school_wide__' || !scopeInstructorId
      ? null
      : scopeInstructorId;
  }, [canChooseSchoolScope, scopeInstructorId, user?.id, defaultInstructorId]);

  const isValidRange = Boolean(blockDate && startTime && endTime && endTime > startTime);

  const effectiveWindow = useMemo(
    () =>
      isValidRange
        ? computeEffectiveBlockWindow({
            startTime,
            endTime,
            bufferBeforeMin,
            bufferAfterMin,
          })
        : null,
    [isValidRange, startTime, endTime, bufferBeforeMin, bufferAfterMin],
  );

  const localConflicts = useMemo(() => {
    if (!isOpen || !isValidRange || !workspace) return [];
    const poolLessons = workspace.schoolLessons ?? workspace.lessons;
    return findLocalRidesConflictingWithBlock({
      block: {
        instructorId: resolvedInstructorId,
        blockDate,
        startTime,
        endTime,
        bufferBeforeMin,
        bufferAfterMin,
      },
      lessons: poolLessons,
      students: workspace.students,
    });
  }, [
    isOpen,
    isValidRange,
    workspace,
    resolvedInstructorId,
    blockDate,
    startTime,
    endTime,
    bufferBeforeMin,
    bufferAfterMin,
  ]);

  useEffect(() => {
    if (!isOpen || !isValidRange) {
      setServerConflicts(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setCheckingConflicts(true);
      void checkScheduleTimeBlockConflicts({
        instructorId: resolvedInstructorId,
        blockDate,
        startTime,
        endTime,
        bufferBeforeMin,
        bufferAfterMin,
      })
        .then((list) => {
          if (!cancelled) setServerConflicts(list);
        })
        .catch(() => {
          if (!cancelled) setServerConflicts(null);
        })
        .finally(() => {
          if (!cancelled) setCheckingConflicts(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    isValidRange,
    resolvedInstructorId,
    blockDate,
    startTime,
    endTime,
    bufferBeforeMin,
    bufferAfterMin,
    checkScheduleTimeBlockConflicts,
  ]);

  const displayedConflicts = serverConflicts ?? localConflicts;

  const applyPreset = (preset: ScheduleTimeBlockPreset) => {
    setBlockCategory(preset.blockCategory);
    setTitle(preset.title);
    setStartTime(preset.startTime);
    setEndTime(preset.endTime);
    setBufferBeforeMin(preset.bufferBeforeMin);
    setBufferAfterMin(preset.bufferAfterMin);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      pushToast('error', 'Bitte einen Titel angeben (z. B. Theorieunterricht Lektion 4).');
      return;
    }
    if (!isValidRange) {
      pushToast('error', 'Die Endzeit muss nach der Startzeit liegen.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        instructorId: resolvedInstructorId,
        branchId: branchId || null,
        blockCategory,
        title: title.trim(),
        blockDate,
        startTime,
        endTime,
        bufferBeforeMin,
        bufferAfterMin,
      };
      const res = initialBlock
        ? await updateScheduleTimeBlock(initialBlock.id, payload)
        : await createScheduleTimeBlock(payload);

      if (res.conflictingRides.length > 0) {
        pushToast(
          'warning',
          tr('Zeitblock „{{v0}}“ gespeichert ({{v1}} bestehende Fahrstunde(n) kollidieren in diesem Zeitfenster — bitte prüfen!).', { v0: res.block.title, v1: res.conflictingRides.length }),
        );
      } else {
        pushToast(
          'success',
          initialBlock
            ? `Zeitblock „${res.block.title}“ aktualisiert.`
            : `Zeitblock „${res.block.title}“ am ${formatDateDe(res.block.blockDate)} gespeichert.`,
        );
      }
      onSaved?.(res.block, res.conflictingRides);
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Zeitblock konnte nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialBlock || deleting) return;
    setDeleting(true);
    try {
      await deleteScheduleTimeBlock(initialBlock.id);
      pushToast('info', tr('Zeitblock „{{v0}}“ gelöscht.', { v0: initialBlock.title }));
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Zeitblock konnte nicht gelöscht werden.',
      );
    } finally {
      setDeleting(false);
    }
  };

  const activeBranches = (workspace?.branches ?? []).filter((b) => b.isActive);
  const schoolInstructors = workspace?.schoolInstructors ?? [];

  return (
    <Modal
      isOpen={isOpen}
      title={initialBlock ? tr('Zeitblock / Theorieunterricht bearbeiten') : tr('Wochen-Zeitblock / Theorieunterricht anlegen')}
      subtitle={tr('Harte Sperrzeit für KI-Planung & manuelle Buchungen — zählt nicht in das praktische 495-Min.-Limit (§ 28 FahrlG).')}
      onClose={onClose}
      maxWidthClass="max-w-xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div>
            {initialBlock && (
              <button
                type="button"
                disabled={deleting || saving}
                onClick={() => void handleDelete()}
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                {deleting ? tr('Wird gelöscht...') : tr('Zeitblock löschen')}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tr('Abbrechen')}</button>
            <button
              type="submit"
              form="schedule-time-block-form"
              disabled={saving || !isValidRange}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-violet-800 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{initialBlock ? tr('Änderungen speichern') : tr('Zeitblock speichern')}</span>
            </button>
          </div>
        </div>
      }
    >
      <form id="schedule-time-block-form" onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {!initialBlock && (
          <div>
            <div className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              {tr('Schnell-Vorlagen')}</div>
            <div className="flex flex-wrap gap-1.5">
              {SCHEDULE_TIME_BLOCK_QUICK_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-[11px] font-semibold text-violet-900 hover:bg-violet-100"
                >
                  <BookOpen className="h-3 w-3" />
                  <span>{preset.chipLabel}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Kategorie')}</label>
            <select
              value={blockCategory}
              onChange={(e) => {
                const nextCat = e.target.value as ScheduleTimeBlockCategory;
                setBlockCategory(nextCat);
                if (
                  !title.trim() ||
                  Object.values(SCHEDULE_TIME_BLOCK_CATEGORY_LABELS).includes(title.trim())
                ) {
                  setTitle(SCHEDULE_TIME_BLOCK_CATEGORY_LABELS[nextCat]);
                }
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {Object.entries(SCHEDULE_TIME_BLOCK_CATEGORY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Titel / Lektion *')}</label>
            <input
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr('z. B. Theorieunterricht Lektion 4')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Datum *')}</label>
            <input
              type="date"
              required
              value={blockDate}
              onChange={(e) => setBlockDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Beginn *')}</label>
            <input
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Ende *')}</label>
            <input
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <Clock className="h-3.5 w-3.5 text-violet-700" />
              {tr('Anfahrt- / Vorbereitungs- & Nachlauf-Puffer')}</span>
            {effectiveWindow && (
              <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-950">
                {tr('Effektiv gesperrt:')}{' '}{effectiveWindow.effectiveStartTime}–{effectiveWindow.effectiveEndTime} {tr('Uhr')}</span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                {tr('Vorlauf-Puffer davor (Min.)')}</label>
              <div className="flex flex-wrap items-center gap-1.5">
                {BUFFER_QUICK_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBufferBeforeMin(m)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      bufferBeforeMin === m
                        ? 'border-violet-600 bg-violet-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m} {tr('Min.')}</button>
                ))}
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={bufferBeforeMin}
                  onChange={(e) => setBufferBeforeMin(Math.max(0, Math.min(180, Number(e.target.value) || 0)))}
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                {tr('Nachlauf-Puffer danach (Min.)')}</label>
              <div className="flex flex-wrap items-center gap-1.5">
                {BUFFER_QUICK_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBufferAfterMin(m)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      bufferAfterMin === m
                        ? 'border-violet-600 bg-violet-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m} {tr('Min.')}</button>
                ))}
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={bufferAfterMin}
                  onChange={(e) => setBufferAfterMin(Math.max(0, Math.min(180, Number(e.target.value) || 0)))}
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
              <Building2 className="h-3.5 w-3.5 text-slate-500" />
              <span>{tr('Filiale / Theorieraum (optional)')}</span>
            </label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">{tr('Ohne feste Filial-Bindung')}</option>
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.city})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[10.5px] text-slate-500">
              {tr('Mit Filiale nutzt die KI den Standort als räumlichen Anker vor/nach dem Block.')}</p>
          </div>

          <div>
            <label className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
              <Users className="h-3.5 w-3.5 text-slate-500" />
              <span>{tr('Geltungsbereich / Fahrlehrer')}</span>
            </label>
            {canChooseSchoolScope ? (
              <select
                value={scopeInstructorId}
                onChange={(e) => setScopeInstructorId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="__school_wide__">
                  {tr('Fahrschulweit (alle Fahrlehrer gesperrt)')}</option>
                {schoolInstructors.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {tr('Nur')}{' '}{inst.fullName}
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-700">
                {tr('Nur eigener Account (')}{workspace?.instructorProfile.fullName ?? user?.fullName})
              </div>
            )}
            <p className="mt-1 text-[10.5px] text-slate-500">
              {tr('Einzel-Blöcke sperren nur diesen Fahrlehrer — Kollegen fahren weiter.')}</p>
          </div>
        </div>

        {isValidRange && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              displayedConflicts.length > 0
                ? 'border-rose-300 bg-rose-50 text-rose-950'
                : 'border-emerald-200 bg-emerald-50/75 text-emerald-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="inline-flex items-center gap-1.5">
                {displayedConflicts.length > 0 ? (
                  <AlertTriangle className="h-4 w-4 text-rose-700" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                )}
                <span>
                  {displayedConflicts.length > 0
                    ? tr('Warnung: {{v0}} bestehende Fahrstunde(n) kollidieren mit diesem Zeitfenster!', { v0: displayedConflicts.length })
                    : tr('Konfliktfrei — keine bestehenden Fahrstunden im gewählten Zeitfenster.')}
                </span>
              </span>
              {checkingConflicts && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" />}
            </div>

            {displayedConflicts.length > 0 && (
              <ul className="mt-2 space-y-1 text-[11px]">
                {displayedConflicts.map((c) => (
                  <li
                    key={c.rideId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-white/90 px-2.5 py-1.5 text-slate-800"
                  >
                    <span>
                      <strong className="font-mono">
                        {c.startTime}–{c.endTime}
                      </strong>{' '}
                      · {c.studentName} ({tr(RIDE_CATEGORY_SHORT_LABELS[c.category] ?? c.category)},{' '}
                      {c.vehicleCode}, {c.instructorName})
                    </span>
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                      {c.overlapType === 'buffer' ? tr('Puffer-Überschneidung') : tr('Kernzeit-Kollision')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
};
