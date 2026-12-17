import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CarFront,
  CheckCircle2,
  Clock3,
  Loader2,
  MapPin,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { formatDateDe, minutesToTime, timeToMinutes } from '../../domain/dateUtils';
import {
  computeExamBlockSchedule,
  countStudentManualUnitsUpToDate,
  evaluateExamVehicleCompliance,
  getDefaultExamDurationMin,
} from '../../domain/examSessions';
import { formatSavedLocationAddress } from '../../domain/locationHelpers';
import {
  evaluateInstructorDayFahrlg,
  isStudentTrainingActive,
  resolveFahrlgComplianceConfig,
} from '../../domain/fahrlgCompliance';
import { ApiError, type ApiB197ErrorDetails } from '../../services/apiClient';
import { VEHICLE_TYPE_LABELS } from '../../domain/trainingRules';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  CreateExamSessionResponse,
  CreateExamSessionSlotInput,
  PostExamDropoffType,
  WarmUpPickupType,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { useI18n } from '../../store/I18nContext';

interface ExamSessionModalProps {
  isOpen: boolean;
  initialDate: string;
  initialStudentId?: string | null;
  onClose: () => void;
  onCreated?: (res: CreateExamSessionResponse) => void;
}

interface DraftSlotState {
  key: string;
  studentId: string;
  examStartTime: string;
  examDurationMin: number;
  billableExamFee: boolean;
  includeWarmUp: boolean;
  warmUpDurationMin: 30 | 45 | 60;
  warmUpBufferMin: 5 | 10 | 15;
  warmUpStartTimeOverride: string;
  warmUpPickupType: WarmUpPickupType;
  warmUpPickupLocationId: string;
  warmUpPickupLabel: string;
  warmUpPickupAddress: string;
  postExamDropoffType: PostExamDropoffType;
  postExamDropoffLocationId: string;
  postExamDropoffLabel: string;
  postExamDropoffAddress: string;
}

function makeSlotKey(): string {
  return `slot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const ExamSessionModal: React.FC<ExamSessionModalProps> = ({
  isOpen,
  initialDate,
  initialStudentId = null,
  onClose,
  onCreated,
}) => {
  const { tr } = useI18n();
  const { workspace, canSwitchInstructor, createExamSession } = useInstructor();
  const { pushToast } = useToast();

  const [examDate, setExamDate] = useState(initialDate);
  const [instructorId, setInstructorId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [secondaryVehicleId, setSecondaryVehicleId] = useState('');
  const [examLocationSpecialId, setExamLocationSpecialId] = useState('');
  const [examLocationLabel, setExamLocationLabel] = useState('');
  const [examLocationAddress, setExamLocationAddress] = useState('');
  const [examLocationLat, setExamLocationLat] = useState<number | null>(null);
  const [examLocationLng, setExamLocationLng] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [sendExamReminders, setSendExamReminders] = useState(true);
  const [slots, setSlots] = useState<DraftSlotState[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmFahrlgOverride, setConfirmFahrlgOverride] = useState(false);
  const [serverOverridePrompt, setServerOverridePrompt] = useState<string | null>(null);
  const [confirmB197Override, setConfirmB197Override] = useState(false);
  const [b197OverrideReason, setB197OverrideReason] = useState('');
  const [b197ErrorDetails, setB197ErrorDetails] = useState<ApiB197ErrorDetails | null>(null);

  const activeStudents = useMemo(() => {
    if (!workspace) return [];
    return workspace.students
      .filter((s) => isStudentTrainingActive(s))
      .slice()
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'de'));
  }, [workspace]);

  const activeVehicles = useMemo(() => {
    if (!workspace) return [];
    return workspace.vehicles.filter((v) => v.isActive && v.vehicleType !== 'trailer');
  }, [workspace]);

  const secondaryVehicles = useMemo(() => {
    if (!workspace) return [];
    return workspace.vehicles.filter((v) => v.isActive);
  }, [workspace]);

  const examSpecialLocations = useMemo(() => {
    if (!workspace) return [];
    const all = (workspace.specialLocations ?? []).filter((l) => l.isActive);
    return all.slice().sort((a, b) => {
      const aExam = a.locationCategory === 'exam_center' ? 0 : 1;
      const bExam = b.locationCategory === 'exam_center' ? 0 : 1;
      if (aExam !== bExam) return aExam - bExam;
      return a.label.localeCompare(b.label, 'de');
    });
  }, [workspace]);

  useEffect(() => {
    if (!isOpen || !workspace) return;
    setErrorMsg(null);
    setConfirmFahrlgOverride(false);
    setServerOverridePrompt(null);
    setConfirmB197Override(false);
    setB197OverrideReason('');
    setB197ErrorDetails(null);
    setExamDate(initialDate);
    setInstructorId(workspace.targetInstructorId ?? workspace.instructorProfile.id);

    const eligible = workspace.students
      .filter((s) => isStudentTrainingActive(s) && s.practicalExamStatus !== 'passed')
      .slice()
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'de'));
    const preferredStudent =
      (initialStudentId ? workspace.students.find((s) => s.id === initialStudentId) : undefined) ??
      eligible[0] ??
      workspace.students[0];

    const defaultManualVeh =
      workspace.vehicles.find(
        (v) => v.isActive && v.vehicleType === 'car_manual' && v.isDefaultForTransmission,
      ) ??
      workspace.vehicles.find((v) => v.isActive && v.vehicleType === 'car_manual') ??
      workspace.vehicles.find((v) => v.isActive && v.vehicleType !== 'trailer') ??
      workspace.vehicles[0];

    const stuVehId =
      preferredStudent?.vehicleOverrideId &&
      workspace.vehicles.some((v) => v.id === preferredStudent.vehicleOverrideId && v.isActive)
        ? preferredStudent.vehicleOverrideId
        : defaultManualVeh?.id ?? '';
    setVehicleId(stuVehId);

    const defaultTrailer =
      workspace.vehicles.find((v) => v.isActive && v.vehicleType === 'trailer')?.id ?? '';
    setSecondaryVehicleId(
      preferredStudent?.secondaryVehicleOverrideId ??
        (preferredStudent?.licenseClass === 'BE' ? defaultTrailer : ''),
    );

    const preferredExamLoc = examSpecialLocations.find(
      (l) => l.locationCategory === 'exam_center',
    ) ?? examSpecialLocations[0];
    if (preferredExamLoc) {
      setExamLocationSpecialId(preferredExamLoc.id);
      setExamLocationLabel(preferredExamLoc.label);
      setExamLocationAddress(formatSavedLocationAddress(preferredExamLoc));
      setExamLocationLat(preferredExamLoc.latitude ?? null);
      setExamLocationLng(preferredExamLoc.longitude ?? null);
    } else {
      setExamLocationSpecialId('');
      setExamLocationLabel('TÜV / DEKRA Prüfzentrum');
      setExamLocationAddress('');
      setExamLocationLat(null);
      setExamLocationLng(null);
    }

    setNotes('');
    setSendExamReminders(true);

    const startTime =
      preferredStudent?.practicalExamDate === initialDate && preferredStudent?.practicalExamTime
        ? preferredStudent.practicalExamTime
        : '08:30';
    const durMin = preferredStudent ? getDefaultExamDurationMin(preferredStudent.licenseClass) : 55;

    setSlots(
      preferredStudent
        ? [
            {
              key: makeSlotKey(),
              studentId: preferredStudent.id,
              examStartTime: startTime,
              examDurationMin: durMin,
              billableExamFee: true,
              includeWarmUp: true,
              warmUpDurationMin: 45,
              warmUpBufferMin: 10,
              warmUpStartTimeOverride: '',
              warmUpPickupType: 'exam_location',
              warmUpPickupLocationId: '',
              warmUpPickupLabel: '',
              warmUpPickupAddress: '',
              postExamDropoffType: 'exam_location',
              postExamDropoffLocationId: '',
              postExamDropoffLabel: '',
              postExamDropoffAddress: '',
            },
          ]
        : [],
    );
  }, [isOpen, workspace, initialDate, initialStudentId, examSpecialLocations]);

  const scheduleEval = useMemo(() => {
    if (!workspace) {
      return computeExamBlockSchedule([]);
    }
    return computeExamBlockSchedule(
      slots.map((s) => {
        const stu = workspace.students.find((x) => x.id === s.studentId);
        const endTime = minutesToTime(timeToMinutes(s.examStartTime) + s.examDurationMin);
        return {
          studentId: s.studentId,
          studentName: stu?.fullName,
          examStartTime: s.examStartTime,
          examEndTime: endTime,
          includeWarmUp: s.includeWarmUp,
          warmUpDurationMin: s.warmUpDurationMin,
          warmUpBufferMin: s.warmUpBufferMin,
          warmUpStartTime: s.warmUpStartTimeOverride.trim() || undefined,
        };
      }),
    );
  }, [slots, workspace]);

  const complianceWarnings = useMemo(() => {
    if (!workspace || !vehicleId) return [];
    const veh = workspace.vehicles.find((v) => v.id === vehicleId);
    if (!veh) return [];
    const secVeh = secondaryVehicleId
      ? workspace.vehicles.find((v) => v.id === secondaryVehicleId) ?? null
      : null;

    const candidates = slots
      .map((s) => {
        const stu = workspace.students.find((x) => x.id === s.studentId);
        if (!stu) return null;
        const existingManual = countStudentManualUnitsUpToDate({
          student: stu,
          schoolLessons: workspace.schoolLessons ?? workspace.lessons,
          examDate,
          defaultLessonDurationMin: workspace.workRules.defaultLessonDurationMin,
        });
        return {
          student: stu,
          includeWarmUp: s.includeWarmUp,
          warmUpDurationMin: s.warmUpDurationMin,
          existingManualUnitsCompletedAndPlanned: existingManual,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return evaluateExamVehicleCompliance({
      candidates,
      vehicle: veh,
      secondaryVehicle: secVeh,
      examDate,
      b197RequiredManualUnits: workspace.workRules.b197ManualLessonCount ?? 10,
      defaultLessonDurationMin: workspace.workRules.defaultLessonDurationMin ?? 45,
    });
  }, [workspace, vehicleId, secondaryVehicleId, slots, examDate]);

  const fahrlgConfig = useMemo(
    () => resolveFahrlgComplianceConfig(workspace?.school),
    [workspace?.school],
  );

  const liveFahrlgStatus = useMemo(() => {
    if (!workspace || !examDate) return null;
    const effInstId =
      (canSwitchInstructor && instructorId) || workspace.instructorProfile.id;
    const existingRides = workspace.schoolLessons ?? workspace.lessons;
    const proposedRides = slots.flatMap((s, idx) => {
      const sched = scheduleEval.items[idx];
      const out: Array<{
        id: string;
        instructorId: string;
        date: string;
        startTime: string;
        endTime: string;
        durationMin: number;
        category: 'regular' | 'practical_exam';
        status: 'locked';
        isWarmUp?: boolean;
      }> = [];
      if (s.includeWarmUp && sched?.warmUpStartTime && sched?.warmUpEndTime) {
        out.push({
          id: `__exam_wu_${idx}`,
          instructorId: effInstId,
          date: examDate,
          startTime: sched.warmUpStartTime,
          endTime: sched.warmUpEndTime,
          durationMin: s.warmUpDurationMin,
          category: 'regular',
          status: 'locked',
          isWarmUp: true,
        });
      }
      out.push({
        id: `__exam_slot_${idx}`,
        instructorId: effInstId,
        date: examDate,
        startTime: s.examStartTime,
        endTime: minutesToTime(timeToMinutes(s.examStartTime) + s.examDurationMin),
        durationMin: s.examDurationMin,
        category: 'practical_exam',
        status: 'locked',
      });
      return out;
    });

    return evaluateInstructorDayFahrlg({
      instructorId: effInstId,
      date: examDate,
      rides: [...existingRides, ...proposedRides],
      config: fahrlgConfig,
    });
  }, [
    workspace,
    examDate,
    canSwitchInstructor,
    instructorId,
    slots,
    scheduleEval.items,
    fahrlgConfig,
  ]);

  if (!workspace || !isOpen) return null;

  const requiresFahrlgStrictBlock =
    Boolean(fahrlgConfig.enforceFahrlgLimit && liveFahrlgStatus?.limitExceeded) &&
    fahrlgConfig.fahrlgEnforcementMode === 'strict_block' &&
    !serverOverridePrompt;

  const needsFahrlgOverrideCheckbox =
    Boolean(fahrlgConfig.enforceFahrlgLimit && liveFahrlgStatus?.limitExceeded) &&
    (fahrlgConfig.fahrlgEnforcementMode === 'warn_only' || Boolean(serverOverridePrompt));

  const selectedVehicle = workspace.vehicles.find((v) => v.id === vehicleId) ?? null;

  const handleSelectSpecialLocation = (specialId: string) => {
    setExamLocationSpecialId(specialId);
    if (!specialId) return;
    const found = examSpecialLocations.find((l) => l.id === specialId);
    if (found) {
      setExamLocationLabel(found.label);
      setExamLocationAddress(formatSavedLocationAddress(found));
      setExamLocationLat(found.latitude ?? null);
      setExamLocationLng(found.longitude ?? null);
    }
  };

  const handleAddSlot = () => {
    const usedIds = new Set(slots.map((s) => s.studentId));
    const nextStu =
      activeStudents.find((s) => !usedIds.has(s.id) && s.practicalExamStatus !== 'passed') ??
      activeStudents.find((s) => !usedIds.has(s.id)) ??
      activeStudents[0];
    if (!nextStu) {
      pushToast('warning', 'Keine weiteren Fahrschüler verfügbar.');
      return;
    }
    const last = slots[slots.length - 1];
    const nextStart = last
      ? minutesToTime(timeToMinutes(last.examStartTime) + last.examDurationMin + 5)
      : '09:30';
    setSlots((prev) => [
      ...prev,
      {
        key: makeSlotKey(),
        studentId: nextStu.id,
        examStartTime: nextStart,
        examDurationMin: getDefaultExamDurationMin(nextStu.licenseClass),
        billableExamFee: true,
        includeWarmUp: true,
        warmUpDurationMin: 45,
        warmUpBufferMin: 10,
        warmUpStartTimeOverride: '',
        warmUpPickupType: 'exam_location',
        warmUpPickupLocationId: '',
        warmUpPickupLabel: '',
        warmUpPickupAddress: '',
        postExamDropoffType: 'exam_location',
        postExamDropoffLocationId: '',
        postExamDropoffLabel: '',
        postExamDropoffAddress: '',
      },
    ]);
  };

  const updateSlot = (key: string, patch: Partial<DraftSlotState>) => {
    setSlots((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  };

  const handleArrangeConflictFree = () => {
    // Clearing manual warm-up time overrides lets computeExamBlockSchedule place all warm-ups conflict-free.
    setSlots((prev) => prev.map((s) => ({ ...s, warmUpStartTimeOverride: '' })));
    pushToast('info', 'Aufwärmfahrten wurden automatisch konfliktfrei angeordnet.');
  };

  const timelinePreview = slots
    .flatMap((s, idx) => {
      const stu = workspace.students.find((x) => x.id === s.studentId);
      const name = stu?.fullName ?? `Prüfling ${idx + 1}`;
      const sched = scheduleEval.items[idx];
      const examEnd = minutesToTime(timeToMinutes(s.examStartTime) + s.examDurationMin);
      const entries: Array<{
        id: string;
        kind: 'warm_up' | 'exam';
        start: string;
        end: string;
        title: string;
        sub: string;
      }> = [];
      if (s.includeWarmUp && sched?.warmUpStartTime && sched?.warmUpEndTime) {
        entries.push({
          id: `${s.key}_wu`,
          kind: 'warm_up',
          start: sched.warmUpStartTime,
          end: sched.warmUpEndTime,
          title: `Aufwärmfahrt · ${name}`,
          sub: `${s.warmUpDurationMin} Min. · Ziel: ${examLocationLabel || 'Prüfungszentrum'}`,
        });
      }
      entries.push({
        id: `${s.key}_ex`,
        kind: 'exam',
        start: s.examStartTime,
        end: examEnd,
        title: `Praktische Prüfung · ${name} (Kl. ${stu?.licenseClass ?? 'B'})`,
        sub: `${s.examDurationMin} Min. · ${examLocationLabel || 'Prüfungszentrum'}`,
      });
      return entries;
    })
    .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!vehicleId) {
      setErrorMsg('Bitte ein Prüfungsfahrzeug auswählen.');
      return;
    }
    if (!examLocationLabel.trim()) {
      setErrorMsg('Bitte einen Prüfungsort (z. B. TÜV Prüfstelle) angeben.');
      return;
    }
    if (slots.length === 0) {
      setErrorMsg('Bitte mindestens einen Prüfling hinzufügen.');
      return;
    }
    if (scheduleEval.hasExamOverlap) {
      setErrorMsg(scheduleEval.examOverlapMessages[0]);
      return;
    }
    if (scheduleEval.hasWarmUpConflict) {
      setErrorMsg(
        'Mindestens eine Aufwärmfahrt kollidiert zeitlich. Bitte „Konfliktfrei anordnen“ klicken.',
      );
      return;
    }

    const payloadSlots: CreateExamSessionSlotInput[] = slots.map((s, idx) => {
      const sched = scheduleEval.items[idx];
      const examEndTime = minutesToTime(timeToMinutes(s.examStartTime) + s.examDurationMin);
      return {
        studentId: s.studentId,
        examStartTime: s.examStartTime,
        examEndTime,
        examDurationMin: s.examDurationMin,
        billableExamFee: s.billableExamFee,
        includeWarmUp: s.includeWarmUp,
        warmUpStartTime:
          s.includeWarmUp && sched?.warmUpStartTime ? sched.warmUpStartTime : undefined,
        warmUpDurationMin: s.warmUpDurationMin,
        warmUpBufferMin: s.warmUpBufferMin,
        warmUpPickupType: s.warmUpPickupType,
        warmUpPickupLocationId: s.warmUpPickupLocationId || null,
        warmUpPickupLabel: s.warmUpPickupLabel.trim() || undefined,
        warmUpPickupAddress: s.warmUpPickupAddress.trim() || undefined,
        postExamDropoffType: s.postExamDropoffType,
        postExamDropoffLocationId: s.postExamDropoffLocationId || null,
        postExamDropoffLabel: s.postExamDropoffLabel.trim() || undefined,
        postExamDropoffAddress: s.postExamDropoffAddress.trim() || undefined,
      };
    });

    setSaving(true);
    try {
      const res = await createExamSession({
        instructorId: canSwitchInstructor ? instructorId : undefined,
        vehicleId,
        secondaryVehicleId: secondaryVehicleId || null,
        examDate,
        examLocationSpecialId: examLocationSpecialId || null,
        examLocationLabel: examLocationLabel.trim(),
        examLocationAddress: examLocationAddress.trim(),
        examLocationLat: examLocationLat ?? null,
        examLocationLng: examLocationLng ?? null,
        notes: notes.trim() || null,
        sendExamReminders,
        ...(confirmFahrlgOverride ? { confirmFahrlgOverride: true } : {}),
        ...(confirmB197Override && b197OverrideReason.trim().length >= 5
          ? {
              confirmB197Override: true,
              b197OverrideReason: b197OverrideReason.trim(),
            }
          : {}),
        slots: payloadSlots,
      });

      const warmUpsCount = res.rides.filter((r) => r.isWarmUp).length;
      pushToast(
        'success',
        `Prüfungstag am ${formatDateDe(examDate)} angelegt (${res.session.slots.length} Prüfung(en), ${warmUpsCount} Aufwärmfahrt(en)${
          res.remindersQueued > 0 ? `, ${res.remindersQueued} Erinnerung(en) vorgemerkt` : ''
        }).`,
      );
      if (res.warnings.length > 0) {
        pushToast('warning', res.warnings[0].message);
      }
      onCreated?.(res);
      onClose();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === 'B197_EXAM_READINESS_INCOMPLETE' &&
        err.b197
      ) {
        setB197ErrorDetails(err.b197);
      }
      if (
        err instanceof ApiError &&
        err.code === 'FAHRLG_DAILY_LIMIT_EXCEEDED' &&
        err.fahrlg?.canOverrideWithConfirmation
      ) {
        setServerOverridePrompt(err.message);
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Prüfungstag konnte nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={tr('TÜV / DEKRA Prüfungstag bündeln')}
      subtitle={tr('Mehrere praktische Prüfungen inkl. vorgelagerter Aufwärm-Fahrstunden & KI-Standortanker anlegen')}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Eckdaten */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Prüfungsdatum')}</label>
            <input
              type="date"
              required
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            />
          </div>

          {canSwitchInstructor && workspace.schoolInstructors && workspace.schoolInstructors.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Zuständiger Fahrlehrer')}</label>
              <select
                value={instructorId}
                onChange={(e) => setInstructorId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                {workspace.schoolInstructors.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Prüfungsfahrzeug')}</label>
            <select
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            >
              {activeVehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code} · {v.label} ({tr(VEHICLE_TYPE_LABELS[v.vehicleType])})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Zweitfahrzeug / Anhänger (BE / Zweirad optional)')}</label>
            <select
              value={secondaryVehicleId}
              onChange={(e) => setSecondaryVehicleId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            >
              <option value="">{tr('Kein Zweitfahrzeug')}</option>
              {secondaryVehicles
                .filter((v) => v.id !== vehicleId)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.code} · {v.label} ({tr(VEHICLE_TYPE_LABELS[v.vehicleType])})
                  </option>
                ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Prüfungszentrum aus Sonder-Treffpunkten wählen (oder frei eingeben)')}</label>
            <select
              value={examLocationSpecialId}
              onChange={(e) => handleSelectSpecialLocation(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            >
              <option value="">{tr('— Adresse manuell eingeben —')}</option>
              {examSpecialLocations.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.label} · {formatSavedLocationAddress(sp)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Bezeichnung Prüfungsort')}</label>
            <input
              type="text"
              required
              value={examLocationLabel}
              onChange={(e) => {
                setExamLocationSpecialId('');
                setExamLocationLabel(e.target.value);
              }}
              placeholder={tr('z. B. TÜV SÜD Prüfstelle')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Adresse Prüfungsort (wird automatisch geokodiert)')}</label>
            <input
              type="text"
              value={examLocationAddress}
              onChange={(e) => {
                setExamLocationSpecialId('');
                setExamLocationAddress(e.target.value);
                setExamLocationLat(null);
                setExamLocationLng(null);
              }}
              placeholder={tr('Straße Hausnr., PLZ Ort')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Notiz zum Prüfungstag (optional, erscheint auf dem Laufzettel)')}</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={tr('z. B. Prüfer Herr Müller · B197-Bescheinigungen einstecken')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            />
          </div>

          <label className="sm:col-span-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={sendExamReminders}
              onChange={(e) => setSendExamReminders(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
            />
            <span>
              {tr('Vortags-Prüfungserinnerung per E-Mail an Prüflinge einreihen (inkl. Treffpunkt, Aufwärmfahrt & Ausweis-Checkliste)')}</span>
          </label>
        </div>

        {/* Compliance Warnungen (B197 / B78 Automatik / BE Anhänger / 14-Tage-Sperrfrist) */}
        {complianceWarnings.length > 0 && (
          <div className="space-y-1.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
            <div className="flex items-center gap-1.5 font-bold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>{tr('Prüfungsfahrzeug- & Regelprüfung')}</span>
            </div>
            {complianceWarnings.map((w, i) => (
              <div
                key={`${w.studentId}_${w.code}_${i}`}
                className={`rounded-lg px-2.5 py-1.5 ${
                  w.severity === 'error'
                    ? 'bg-rose-100 font-semibold text-rose-900'
                    : 'bg-white/80 text-amber-950'
                }`}
              >
                {w.message}
              </div>
            ))}
          </div>
        )}

        {/* Zeitkonflikt / Konfliktfrei-Vorschlag */}
        {(scheduleEval.hasExamOverlap || scheduleEval.hasWarmUpConflict) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
            <div className="space-y-0.5">
              {scheduleEval.examOverlapMessages.map((msg, i) => (
                <div key={i} className="font-semibold">
                  {msg}
                </div>
              ))}
              {scheduleEval.items
                .filter((it) => it.hasConflict && it.conflictReason)
                .map((it, i) => (
                  <div key={i} className="font-semibold">
                    {it.conflictReason}
                  </div>
                ))}
            </div>
            {scheduleEval.hasWarmUpConflict && !scheduleEval.hasExamOverlap && (
              <button
                type="button"
                onClick={handleArrangeConflictFree}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{tr('Konfliktfrei anordnen')}</span>
              </button>
            )}
          </div>
        )}

        {/* Prüflings-Slots */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {tr('Prüflinge am')}{' '}{formatDateDe(examDate)} ({slots.length})
            </h3>
            <button
              type="button"
              onClick={handleAddSlot}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-100"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{tr('Weiteren Prüfling hinzufügen')}</span>
            </button>
          </div>

          {slots.map((slot, idx) => {
            const stu = workspace.students.find((x) => x.id === slot.studentId);
            const sched = scheduleEval.items[idx];
            const examEnd = minutesToTime(timeToMinutes(slot.examStartTime) + slot.examDurationMin);
            const stuSavedLocs = stu?.savedLocations ?? [];

            return (
              <div
                key={slot.key}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white">
                      {idx + 1}
                    </span>
                    <span className="text-xs font-bold text-slate-900">{tr('Prüfungs-Slot')}{' '}{idx + 1}</span>
                    {stu && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {tr('Klasse')}{' '}{stu.licenseClass}
                      </span>
                    )}
                    {selectedVehicle && (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        <CarFront className="h-3 w-3" />
                        {selectedVehicle.code}
                      </span>
                    )}
                  </div>
                  {slots.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSlots((prev) => prev.filter((x) => x.key !== slot.key))}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{tr('Entfernen')}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {tr('Fahrschüler')}</label>
                    <select
                      value={slot.studentId}
                      onChange={(e) => {
                        const nextStu = workspace.students.find((x) => x.id === e.target.value);
                        updateSlot(slot.key, {
                          studentId: e.target.value,
                          examDurationMin: nextStu
                            ? getDefaultExamDurationMin(nextStu.licenseClass)
                            : 55,
                          warmUpPickupLocationId: '',
                        });
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {activeStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} {tr('(Kl.')}{' '}{s.licenseClass}
                          {s.practicalExamStatus === 'passed' ? tr('· bereits bestanden') : ''})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {tr('Prüfungsbeginn')}</label>
                    <input
                      type="time"
                      required
                      value={slot.examStartTime}
                      onChange={(e) => updateSlot(slot.key, { examStartTime: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {tr('Prüfungsdauer (bis')}{' '}{examEnd})
                    </label>
                    <select
                      value={slot.examDurationMin}
                      onChange={(e) =>
                        updateSlot(slot.key, { examDurationMin: Number(e.target.value) })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value={30}>{tr('30 Min. (AM)')}</option>
                      <option value={45}>{tr('45 Min.')}</option>
                      <option value={55}>{tr('55 Min. (B / BE / A1)')}</option>
                      <option value={60}>{tr('60 Min.')}</option>
                      <option value={70}>{tr('70 Min. (A / A2)')}</option>
                      <option value={90}>{tr('90 Min.')}</option>
                    </select>
                  </div>
                </div>

                {/* Aufwärmfahrt + Prüfungsgebühr + Rücktransfer */}
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-teal-900">
                      <input
                        type="checkbox"
                        checked={slot.includeWarmUp}
                        onChange={(e) => updateSlot(slot.key, { includeWarmUp: e.target.checked })}
                        className="h-4 w-4 rounded border-slate-300 text-teal-700"
                      />
                      <span>{tr('Aufwärm-Fahrstunde direkt davor einplanen')}</span>
                    </label>

                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={slot.billableExamFee}
                        onChange={(e) =>
                          updateSlot(slot.key, { billableExamFee: e.target.checked })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                      />
                      <span>{tr('Vorstellung zur Prüfung in Abrechnung führen')}</span>
                    </label>
                  </div>

                  {slot.includeWarmUp && (
                    <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          {tr('Dauer Aufwärmen')}</label>
                        <select
                          value={slot.warmUpDurationMin}
                          onChange={(e) =>
                            updateSlot(slot.key, {
                              warmUpDurationMin: Number(e.target.value) as 30 | 45 | 60,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value={30}>{tr('30 Min.')}</option>
                          <option value={45}>{tr('45 Min. (Standard)')}</option>
                          <option value={60}>{tr('60 Min.')}</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          {tr('Puffer vor Prüfung')}</label>
                        <select
                          value={slot.warmUpBufferMin}
                          onChange={(e) =>
                            updateSlot(slot.key, {
                              warmUpBufferMin: Number(e.target.value) as 5 | 10 | 15,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value={5}>{tr('5 Min.')}</option>
                          <option value={10}>{tr('10 Min. (Standard)')}</option>
                          <option value={15}>{tr('15 Min.')}</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          {tr('Startzeit (leer = Auto:')}{' '}{sched?.warmUpStartTime ?? '—'})
                        </label>
                        <input
                          type="time"
                          value={slot.warmUpStartTimeOverride}
                          onChange={(e) =>
                            updateSlot(slot.key, { warmUpStartTimeOverride: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          {tr('Abholort Aufwärmen')}</label>
                        <select
                          value={slot.warmUpPickupType}
                          onChange={(e) =>
                            updateSlot(slot.key, {
                              warmUpPickupType: e.target.value as WarmUpPickupType,
                              warmUpPickupLocationId: '',
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="exam_location">{tr('Direkt am Prüfungszentrum')}</option>
                          <option value="home">{tr('Wohnort des Prüflings')}</option>
                          {stuSavedLocs.length > 0 && (
                            <option value="student_location">{tr('Gespeicherter Schüler-Ort (Schule/Arbeit)')}</option>
                          )}
                          <option value="branch">{tr('Fahrschul-Filiale')}</option>
                          <option value="special_location">{tr('Sonder-Treffpunkt')}</option>
                          <option value="custom">{tr('Individuelle Adresse')}</option>
                        </select>
                      </div>

                      {slot.warmUpPickupType === 'student_location' && stuSavedLocs.length > 0 && (
                        <div className="sm:col-span-4">
                          <select
                            value={slot.warmUpPickupLocationId}
                            onChange={(e) =>
                              updateSlot(slot.key, { warmUpPickupLocationId: e.target.value })
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="">{tr('Standard-Schülerort wählen')}</option>
                            {stuSavedLocs.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.label} · {formatSavedLocationAddress(loc)}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {slot.warmUpPickupType === 'branch' && (
                        <div className="sm:col-span-4">
                          <select
                            value={slot.warmUpPickupLocationId}
                            onChange={(e) =>
                              updateSlot(slot.key, { warmUpPickupLocationId: e.target.value })
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="">{tr('Standard-Filiale')}</option>
                            {workspace.branches.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name} ({b.city})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {slot.warmUpPickupType === 'special_location' && (
                        <div className="sm:col-span-4">
                          <select
                            value={slot.warmUpPickupLocationId}
                            onChange={(e) =>
                              updateSlot(slot.key, { warmUpPickupLocationId: e.target.value })
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="">{tr('Sonder-Treffpunkt wählen…')}</option>
                            {(workspace.specialLocations ?? []).map((sp) => (
                              <option key={sp.id} value={sp.id}>
                                {sp.label} ({sp.city})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {slot.warmUpPickupType === 'custom' && (
                        <div className="grid grid-cols-1 gap-2 sm:col-span-4 sm:grid-cols-2">
                          <input
                            type="text"
                            placeholder={tr('Bezeichnung (z. B. Bahnhof)')}
                            value={slot.warmUpPickupLabel}
                            onChange={(e) =>
                              updateSlot(slot.key, { warmUpPickupLabel: e.target.value })
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            placeholder={tr('Straße, PLZ Ort')}
                            value={slot.warmUpPickupAddress}
                            onChange={(e) =>
                              updateSlot(slot.key, { warmUpPickupAddress: e.target.value })
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      )}

                      {sched?.wasRescheduled && sched.rescheduleReason && (
                        <div className="sm:col-span-4 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-medium text-sky-900">
                          <strong>{tr('Automatische Übergabe (')}{sched.warmUpStartTime}–{sched.warmUpEndTime}):</strong>{' '}
                          {sched.rescheduleReason}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Rücktransfer / Absetzort nach Prüfung */}
                  <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {tr('Nach der Prüfung / Rücktransfer')}</label>
                      <select
                        value={slot.postExamDropoffType}
                        onChange={(e) =>
                          updateSlot(slot.key, {
                            postExamDropoffType: e.target.value as PostExamDropoffType,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="exam_location">
                          {tr('Verbleibt am Prüfungszentrum (nahtlose Übergabe)')}</option>
                        <option value="branch">{tr('Rückfahrt zur Filiale')}</option>
                        <option value="home">{tr('Rücktransfer zum Wohnort des Schülers')}</option>
                        <option value="custom">{tr('Individueller Absetzort')}</option>
                      </select>
                    </div>
                    {slot.postExamDropoffType === 'branch' && (
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          {tr('Zielfiliale')}</label>
                        <select
                          value={slot.postExamDropoffLocationId}
                          onChange={(e) =>
                            updateSlot(slot.key, { postExamDropoffLocationId: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="">{tr('Standard-Filiale')}</option>
                          {workspace.branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {slot.postExamDropoffType === 'custom' && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder={tr('Ziel-Bezeichnung')}
                          value={slot.postExamDropoffLabel}
                          onChange={(e) =>
                            updateSlot(slot.key, { postExamDropoffLabel: e.target.value })
                          }
                          className="mt-5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder={tr('Adresse')}
                          value={slot.postExamDropoffAddress}
                          onChange={(e) =>
                            updateSlot(slot.key, { postExamDropoffAddress: e.target.value })
                          }
                          className="mt-5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Chronologische Vorschau */}
        {timelinePreview.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Clock3 className="h-3.5 w-3.5 text-teal-700" />
              <span>{tr('Geplanter Tagesblock am')}{' '}{formatDateDe(examDate)} {tr('(Fixierte KI-Anker)')}</span>
            </div>
            <div className="space-y-1.5">
              {timelinePreview.map((item) => (
                <div
                  key={item.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                    item.kind === 'exam'
                      ? 'border-rose-200 bg-rose-50/70 text-rose-950'
                      : 'border-teal-200 bg-teal-50/70 text-teal-950'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                      {item.start}–{item.end}
                    </span>
                    <span className="font-bold">{item.title}</span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                    <MapPin className="h-3 w-3 text-slate-400" />
                    {item.sub}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {liveFahrlgStatus && examDate && slots.length > 0 && (
          <div
            className={`space-y-1.5 rounded-2xl border p-3 text-xs ${
              liveFahrlgStatus.limitExceeded
                ? 'border-rose-300 bg-rose-50 text-rose-950'
                : liveFahrlgStatus.trafficLight === 'warning' || liveFahrlgStatus.breakViolation
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
              <span>
                {tr('§ 28 FahrlG-Tagesbilanz (')}{formatDateDe(examDate)}):{' '}
                {liveFahrlgStatus.practicalMinutes} / {liveFahrlgStatus.maxDailyPracticalMinutes} {tr('Min. (')}{' '}{liveFahrlgStatus.practicalUnits} {tr('EH · inkl. Aufwärmfahrten')}{' '}{fahrlgConfig.countPracticalExamsIn495Limit ? tr('& Prüfungen') : tr(', ohne Prüfungszeit')})
              </span>
              <span>
                {liveFahrlgStatus.limitExceeded
                  ? tr('+{{v0}} Min. drüber', { v0: liveFahrlgStatus.exceededByMinutes })
                  : tr('Noch {{v0}} Min. frei', { v0: liveFahrlgStatus.remainingMinutes })}
              </span>
            </div>
            {liveFahrlgStatus.warnings.map((w, idx) => (
              <p key={idx} className="text-[11px]">
                {w}
              </p>
            ))}
            {requiresFahrlgStrictBlock && (
              <p className="font-semibold text-rose-800">
                {tr('Anlegen blockiert: Das schulweite FahrlG-Tageslimit (strict_block) wird durch diesen Prüfungsblock überschritten.')}</p>
            )}
            {needsFahrlgOverrideCheckbox && (
              <label className="mt-1 flex items-start gap-2 rounded-xl border border-amber-300 bg-white/80 p-2 font-medium text-amber-950">
                <input
                  type="checkbox"
                  checked={confirmFahrlgOverride}
                  onChange={(e) => setConfirmFahrlgOverride(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                />
                <span>
                  {tr('Trotz FahrlG-Warnung anlegen und Compliance-Hinweis ausdrücklich bestätigen.')}</span>
              </label>
            )}
          </div>
        )}

        {b197ErrorDetails && (
          <div className="space-y-2 rounded-2xl border border-indigo-300 bg-indigo-50/90 p-3.5 text-xs text-indigo-950">
            <div className="flex items-center gap-2 font-bold">
              <ShieldAlert className="h-4 w-4 shrink-0 text-indigo-700" />
              <span>{tr('B197-Prüfungsanmelde-Wächter (§ 17a FeV)')}</span>
            </div>
            {b197ErrorDetails.incompleteCandidates &&
            b197ErrorDetails.incompleteCandidates.length > 0 ? (
              <ul className="list-disc pl-5 space-y-1">
                {b197ErrorDetails.incompleteCandidates.map((c) => (
                  <li key={c.studentId}>
                    <strong>{c.studentName}</strong>: {c.warningMessage}
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                <strong>{b197ErrorDetails.studentName}</strong>:{' '}
                {b197ErrorDetails.missingManualMinutes > 0 && (
                  <span>
                    noch <strong>{b197ErrorDetails.missingManualMinutes} {tr('Min.')}</strong> (
                    {b197ErrorDetails.missingManualUnits} {tr('Einheiten) Schaltwagenpraxis')}</span>
                )}
                {b197ErrorDetails.missingManualMinutes > 0 &&
                  b197ErrorDetails.missingTestDrive &&
                  ' · '}
                {b197ErrorDetails.missingTestDrive && (
                  <span>{tr('15-Min.-Testfahrt (§ 17a FeV) noch offen')}</span>
                )}
              </p>
            )}
            {b197ErrorDetails.canOverrideWithConfirmation ? (
              <div className="space-y-2 rounded-xl border border-amber-300 bg-white/90 p-2.5 text-amber-950">
                <label className="flex items-start gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={confirmB197Override}
                    onChange={(e) => setConfirmB197Override(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                  />
                  <span>
                    {tr('Prüfungstag trotzdem anlegen (z. B. Schaltstunden bis Prüfung fest geplant) und im Audit-Log dokumentieren')}</span>
                </label>
                {confirmB197Override && (
                  <input
                    type="text"
                    required
                    minLength={5}
                    maxLength={500}
                    value={b197OverrideReason}
                    onChange={(e) => setB197OverrideReason(e.target.value)}
                    placeholder={tr('Pflicht-Begründung für Audit-Log (mind. 5 Zeichen)…')}
                    className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  />
                )}
              </div>
            ) : (
              <p className="font-semibold text-rose-800">
                {tr('Anlegen blockiert: Der schulweite B197-Wächter (strict_block) verhindert die Prüfungsbuchung bis zur Erfüllung aller §-17a-FeV-Nachweise.')}</p>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
          >
            {tr('Abbrechen')}</button>
          <button
            type="submit"
            disabled={
              saving ||
              slots.length === 0 ||
              scheduleEval.hasExamOverlap ||
              requiresFahrlgStrictBlock ||
              (needsFahrlgOverrideCheckbox && !confirmFahrlgOverride) ||
              (b197ErrorDetails !== null &&
                (!b197ErrorDetails.canOverrideWithConfirmation ||
                  !confirmB197Override ||
                  b197OverrideReason.trim().length < 5))
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{tr('Speichere Prüfungstag…')}</span>
              </>
            ) : (
              <>
                {scheduleEval.hasWarmUpConflict ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>{tr('Prüfungstag anlegen (')}{slots.length} {tr('Prüfling/e)')}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
};
