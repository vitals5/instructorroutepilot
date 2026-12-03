import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Lock, ShieldAlert, Trash2 } from 'lucide-react';
import { SINGLE_LINE_ADDRESS_PLACEHOLDER } from '../../domain/address';
import { BILLING_SYNC_STATUS_LABELS } from '../../domain/billingSyncExport';
import { minutesToTime, timeToMinutes } from '../../domain/dateUtils';
import {
  VEHICLE_BLOCK_TYPE_LABELS,
  berlinDateTimeToIso,
  formatBlockerRangeLabel,
} from '../../domain/vehicleBlockers';
import {
  GDPR_ART9_NOTE_HINT,
  getDefaultLessonTopicForCategory,
} from '../../domain/lessonTopics';
import {
  ALL_CALENDAR_RIDE_CATEGORIES,
  isRideActiveStatus,
  RIDE_CATEGORY_LABELS,
  VEHICLE_TYPE_LABELS,
} from '../../domain/trainingRules';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  LessonLocationType,
  LessonStatus,
  PlannedRideDto,
  RideCategory,
  RideTransmissionType,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';
import { LessonTopicPicker } from './LessonTopicPicker';

interface LessonModalProps {
  isOpen: boolean;
  initialLesson: PlannedRideDto | null;
  prefillDate?: string;
  prefillStartTime?: string;
  onClose: () => void;
}

export const LessonModal: React.FC<LessonModalProps> = ({
  isOpen,
  initialLesson,
  prefillDate,
  prefillStartTime,
  onClose,
}) => {
  const { user } = useAuth();
  const { workspace, createLesson, updateLesson, deleteLesson, createTopicTemplate } =
    useInstructor();
  const { pushToast } = useToast();
  const canSaveAsTemplate =
    user?.role === 'school_admin' || user?.role === 'instructor';

  const [studentId, setStudentId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [vehicleOverrideId, setVehicleOverrideId] = useState('');
  const [secondaryVehicleId, setSecondaryVehicleId] = useState('');
  const [category, setCategory] = useState<RideCategory>('regular');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('09:45');
  const [pickupType, setPickupType] = useState<LessonLocationType>('home');
  const [pickupAddress, setPickupAddress] = useState('');
  const [dropoffType, setDropoffType] = useState<LessonLocationType>('home');
  const [dropoffAddress, setDropoffAddress] = useState('');
  const [status, setStatus] = useState<LessonStatus>('confirmed');
  const [lessonTopic, setLessonTopic] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [sendCreationEmail, setSendCreationEmail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!isOpen || !workspace) return;
    setConfirmDelete(false);
    setSaveError(null);
    if (initialLesson) {
      setStudentId(initialLesson.studentId);
      setBranchId(initialLesson.branchId ?? '');
      setVehicleOverrideId(initialLesson.vehicleId ?? '');
      setSecondaryVehicleId(initialLesson.secondaryVehicleId ?? '');
      setCategory(initialLesson.category ?? 'regular');
      setDate(initialLesson.date);
      setStartTime(initialLesson.startTime);
      setEndTime(initialLesson.endTime);
      setPickupType(initialLesson.pickupType);
      setPickupAddress(initialLesson.pickupAddress);
      setDropoffType(initialLesson.dropoffType);
      setDropoffAddress(initialLesson.dropoffAddress);
      setStatus(initialLesson.status);
      setLessonTopic(initialLesson.lessonTopic ?? '');
      setInternalNotes(initialLesson.internalNotes ?? '');
      setAiNote(initialLesson.aiNote ?? '');
      setSendCreationEmail(false);
    } else {
      const sorted = workspace.students
        .slice()
        .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)));
      const firstStu = sorted[0];
      const dur = firstStu?.lessonDurationMin ?? workspace.workRules.defaultLessonDurationMin ?? 45;
      const start = prefillStartTime ?? '09:00';
      setStudentId(firstStu?.id ?? '');
      setBranchId(firstStu?.defaultBranchId ?? workspace.branches[0]?.id ?? '');
      setVehicleOverrideId('');
      setSecondaryVehicleId(
        firstStu?.licenseClass === 'BE'
          ? firstStu.secondaryVehicleOverrideId ?? ''
          : firstStu?.nextLessonVehicle.secondaryVehicleId ?? '',
      );
      setCategory('regular');
      setDate(prefillDate ?? new Date().toISOString().slice(0, 10));
      setStartTime(start);
      setEndTime(minutesToTime(timeToMinutes(start) + dur));
      setPickupType('home');
      setPickupAddress('');
      setDropoffType('home');
      setDropoffAddress('');
      setStatus('confirmed');
      setLessonTopic('');
      setInternalNotes('');
      setAiNote('');
      setSendCreationEmail(Boolean(workspace.instructorProfile.notifyStudentOnLessonCreated));
    }
  }, [isOpen, initialLesson, prefillDate, prefillStartTime, workspace]);

  const sortedStudents = useMemo(
    () =>
      (workspace?.students ?? []).slice().sort((a, b) => {
        const favDiff = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
        return favDiff !== 0 ? favDiff : a.fullName.localeCompare(b.fullName, 'de');
      }),
    [workspace?.students],
  );

  const selectedStudent = workspace?.students.find((s) => s.id === studentId);
  const selectedVehicle = workspace?.vehicles.find((v) => v.id === vehicleOverrideId);
  const selectedSecondary = workspace?.vehicles.find((v) => v.id === secondaryVehicleId);

  const liveConflicts = useMemo(() => {
    if (!workspace || !date || !startTime || !endTime || !isRideActiveStatus(status)) {
      return [];
    }
    const cStart = timeToMinutes(startTime);
    const cEnd = timeToMinutes(endTime);
    if (!Number.isFinite(cStart) || !Number.isFinite(cEnd) || cEnd <= cStart) return [];

    const effVehId =
      vehicleOverrideId || selectedStudent?.nextLessonVehicle.vehicleId || null;
    const effSecId = secondaryVehicleId || null;
    const activePool = workspace.schoolLessons ?? workspace.lessons;
    const msgs: string[] = [];

    for (const ex of activePool) {
      if (initialLesson && ex.id === initialLesson.id) continue;
      if (ex.date !== date || !isRideActiveStatus(ex.status)) continue;
      const exStart = timeToMinutes(ex.startTime);
      const exEnd = timeToMinutes(ex.endTime);
      if (!(cStart < exEnd && exStart < cEnd)) continue;

      const colleague = ex.instructorName || 'einem Kollegen';
      if (studentId && ex.studentId === studentId) {
        msgs.push(
          `Schüler-Doppelbuchung: ${selectedStudent?.fullName ?? 'Schüler'} hat bereits ${ex.startTime}–${ex.endTime} bei ${colleague}.`,
        );
      }
      if (effVehId && (ex.vehicleId === effVehId || ex.secondaryVehicleId === effVehId)) {
        msgs.push(
          `Fahrzeug ${ex.vehicleCode} bereits ${ex.startTime}–${ex.endTime} durch ${colleague} belegt.`,
        );
      }
      if (effSecId && (ex.vehicleId === effSecId || ex.secondaryVehicleId === effSecId)) {
        msgs.push(
          `Zweitfahrzeug ${ex.secondaryVehicleCode || ex.vehicleCode} bereits ${ex.startTime}–${ex.endTime} durch ${colleague} belegt.`,
        );
      }
    }

    const reqStartIso = berlinDateTimeToIso(date, startTime);
    const reqEndIso = berlinDateTimeToIso(date, endTime);
    if (reqStartIso && reqEndIso) {
      const reqStartMs = new Date(reqStartIso).getTime();
      const reqEndMs = new Date(reqEndIso).getTime();
      for (const blk of workspace.vehicleBlockedPeriods ?? []) {
        const bStart = new Date(blk.startAt).getTime();
        const bEnd = new Date(blk.endAt).getTime();
        if (!(reqStartMs < bEnd && bStart < reqEndMs)) continue;
        if (effVehId && blk.vehicleId === effVehId) {
          msgs.push(
            `Fahrzeug-Blocker: ${blk.vehicleCode || 'Fahrzeug'} ist wegen „${
              VEHICLE_BLOCK_TYPE_LABELS[blk.blockType]
            }“ (${formatBlockerRangeLabel(blk)}) gesperrt.`,
          );
        } else if (effSecId && blk.vehicleId === effSecId) {
          msgs.push(
            `Zweitfahrzeug-Blocker: ${blk.vehicleCode || 'Zweitfahrzeug'} ist wegen „${
              VEHICLE_BLOCK_TYPE_LABELS[blk.blockType]
            }“ (${formatBlockerRangeLabel(blk)}) gesperrt.`,
          );
        }
      }
    }
    return msgs;
  }, [
    workspace,
    date,
    startTime,
    endTime,
    status,
    studentId,
    vehicleOverrideId,
    secondaryVehicleId,
    selectedStudent,
    initialLesson,
  ]);

  if (!workspace) return null;

  const canSendCreationEmail =
    (status === 'confirmed' || status === 'locked') &&
    Boolean(selectedStudent?.isActive) &&
    selectedStudent?.accountStatus !== 'disabled' &&
    Boolean(selectedStudent?.email?.trim()) &&
    selectedStudent?.reminderEmailsEnabled !== false;

  const previewTx: RideTransmissionType = selectedVehicle
    ? selectedSecondary &&
      selectedSecondary.transmission !== 'none' &&
      selectedSecondary.transmission !== selectedVehicle.transmission
      ? 'mixed'
      : selectedVehicle.transmission
    : selectedStudent?.nextLessonVehicle.transmission ?? 'manual';

  const handleStudentChange = (nextId: string) => {
    setStudentId(nextId);
    const stu = workspace.students.find((s) => s.id === nextId);
    if (stu && !initialLesson) {
      setBranchId(stu.defaultBranchId ?? workspace.branches[0]?.id ?? '');
      const needsBeTrailerForCat =
        stu.licenseClass === 'BE' &&
        (category === 'overland' ||
          category === 'highway' ||
          category === 'night' ||
          category === 'special_class');
      const fallbackTrailerId = needsBeTrailerForCat
        ? stu.secondaryVehicleOverrideId ??
          workspace.vehicles.find((v) => v.isActive && v.vehicleType === 'trailer')?.id ??
          ''
        : stu.secondaryVehicleOverrideId ?? '';
      setSecondaryVehicleId(
        stu.licenseClass === 'BE'
          ? fallbackTrailerId
          : stu.nextLessonVehicle.secondaryVehicleId ?? '',
      );
      setEndTime(minutesToTime(timeToMinutes(startTime) + stu.lessonDurationMin));
      if (category !== 'regular') {
        const prevDef = getDefaultLessonTopicForCategory(
          category,
          selectedStudent?.licenseClass,
        );
        if (!lessonTopic.trim() || (prevDef && lessonTopic.trim() === prevDef)) {
          setLessonTopic(
            getDefaultLessonTopicForCategory(category, stu.licenseClass) ?? '',
          );
        }
      }
    }
  };

  const handleCategoryChange = (nextCat: RideCategory) => {
    if (!initialLesson) {
      const prevDef = getDefaultLessonTopicForCategory(
        category,
        selectedStudent?.licenseClass,
      );
      if (!lessonTopic.trim() || (prevDef && lessonTopic.trim() === prevDef)) {
        setLessonTopic(
          getDefaultLessonTopicForCategory(nextCat, selectedStudent?.licenseClass) ?? '',
        );
      }
      if (nextCat === 'practical_exam') {
        setStatus('locked');
        setEndTime(minutesToTime(timeToMinutes(startTime) + 90));
      } else if (category === 'practical_exam' && selectedStudent) {
        setEndTime(minutesToTime(timeToMinutes(startTime) + selectedStudent.lessonDurationMin));
      }
      if (selectedStudent?.licenseClass === 'BE') {
        const isBeSpecial =
          nextCat === 'overland' ||
          nextCat === 'highway' ||
          nextCat === 'night' ||
          nextCat === 'special_class';
        if (isBeSpecial && !secondaryVehicleId) {
          const trailerId =
            selectedStudent.secondaryVehicleOverrideId ??
            workspace.vehicles.find((v) => v.isActive && v.vehicleType === 'trailer')?.id ??
            '';
          if (trailerId) setSecondaryVehicleId(trailerId);
        } else if (nextCat === 'regular' && !selectedStudent.secondaryVehicleOverrideId) {
          setSecondaryVehicleId('');
        }
      }
    }
    setCategory(nextCat);
  };

  const handleStartTimeChange = (nextStart: string) => {
    setStartTime(nextStart);
    if (selectedStudent && !initialLesson) {
      setEndTime(
        minutesToTime(timeToMinutes(nextStart) + selectedStudent.lessonDurationMin),
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) {
      pushToast('error', 'Bitte zuerst einen Fahrschüler auswählen.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const isPickupFree = pickupType === 'custom' || pickupType === 'meeting_point';
      const isDropoffFree = dropoffType === 'custom' || dropoffType === 'meeting_point';
      const payload = {
        studentId,
        branchId: branchId || null,
        vehicleId: vehicleOverrideId || null,
        secondaryVehicleId: secondaryVehicleId || null,
        transmission: selectedVehicle?.transmission,
        category,
        date,
        startTime,
        endTime,
        pickupType,
        pickupLabel: isPickupFree
          ? pickupAddress.trim() ||
            (pickupType === 'meeting_point' ? 'Treffpunkt' : 'Abweichender Abholort')
          : '',
        pickupAddress: isPickupFree ? pickupAddress : '',
        dropoffType,
        dropoffLabel: isDropoffFree
          ? dropoffAddress.trim() ||
            (dropoffType === 'meeting_point' ? 'Treffpunkt' : 'Abweichender Zielort')
          : '',
        dropoffAddress: isDropoffFree ? dropoffAddress : '',
        status,
        lessonTopic: lessonTopic.trim() || null,
        internalNotes: internalNotes.trim() || null,
        aiNote: aiNote.trim() || null,
        source: initialLesson?.source ?? ('manual' as const),
        ...(!initialLesson
          ? { sendCreationEmail: canSendCreationEmail && sendCreationEmail }
          : {}),
      };

      if (initialLesson) {
        await updateLesson(initialLesson.id, payload);
        pushToast('success', 'Fahrstunde aktualisiert.');
      } else {
        const res = await createLesson(payload);
        pushToast(
          'success',
          res.notificationsQueued > 0
            ? 'Fahrstunde angelegt und Termin-E-Mail (.ics) eingereiht.'
            : 'Fahrstunde angelegt.',
        );
      }
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Fahrstunde konnte nicht gespeichert werden.';
      setSaveError(msg);
      pushToast('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialLesson) return;
    try {
      await deleteLesson(initialLesson.id);
      pushToast('info', 'Fahrstunde gelöscht.');
      onClose();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={initialLesson ? 'Fahrstunde bearbeiten' : 'Neue Fahrstunde anlegen'}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Fahrschüler *
            </label>
            <select
              required
              value={studentId}
              onChange={(e) => handleStudentChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {sortedStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.isFavorite ? '★ ' : ''}
                  {s.fullName} (Klasse {s.licenseClass} · {s.nextLessonVehicle.vehicleCode}
                  {s.primaryInstructorName ? ` · bei ${s.primaryInstructorName}` : ''})
                </option>
              ))}
            </select>
          </div>

          {selectedStudent && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-2.5 text-xs sm:col-span-2">
              <span className="text-slate-600">{selectedStudent.nextLessonVehicle.reason}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <CategoryBadge category={category} showRegular={category !== 'regular'} />
                <VehicleBadge
                  code={
                    selectedVehicle
                      ? selectedVehicle.code
                      : selectedStudent.nextLessonVehicle.vehicleCode
                  }
                  vehicleType={
                    selectedVehicle
                      ? selectedVehicle.vehicleType
                      : selectedStudent.nextLessonVehicle.vehicleType
                  }
                  secondaryCode={
                    selectedSecondary
                      ? selectedSecondary.code
                      : secondaryVehicleId === ''
                        ? null
                        : selectedStudent.nextLessonVehicle.secondaryVehicleCode
                  }
                  secondaryVehicleType={
                    selectedSecondary
                      ? selectedSecondary.vehicleType
                      : secondaryVehicleId === ''
                        ? null
                        : selectedStudent.nextLessonVehicle.secondaryVehicleType
                  }
                  transmission={previewTx}
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Kategorie (Grundausbildung / Sonderfahrt)
            </label>
            <select
              value={category}
              onChange={(e) => handleCategoryChange(e.target.value as RideCategory)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {ALL_CALENDAR_RIDE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {RIDE_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Filiale</label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Keine Filiale</option>
              {workspace.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Hauptfahrzeug (Terminvorgabe)
            </label>
            <select
              value={vehicleOverrideId}
              onChange={(e) => setVehicleOverrideId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">
                Automatisch ({selectedStudent?.nextLessonVehicle.vehicleCode ?? 'Regel'})
              </option>
              {workspace.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code} · {VEHICLE_TYPE_LABELS[v.vehicleType ?? 'car_manual']}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Zweitfahrzeug / Anhänger / Begleitung
            </label>
            <select
              value={secondaryVehicleId}
              onChange={(e) => setSecondaryVehicleId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">
                {selectedStudent?.licenseClass === 'BE'
                  ? 'Keines (Übungsstunde ohne Anhänger)'
                  : 'Keines'}
              </option>
              {workspace.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code} · {v.label} ({VEHICLE_TYPE_LABELS[v.vehicleType ?? 'car_manual']})
                </option>
              ))}
            </select>
            {selectedStudent &&
              ['A', 'A2', 'A1', 'AM'].includes(selectedStudent.licenseClass) &&
              !secondaryVehicleId && (
                <p className="mt-1 text-[11px] font-medium text-amber-700">
                  Hinweis: Motorrad-Schulung ({selectedStudent.licenseClass}) benötigt ein
                  Begleitfahrzeug (PKW, Schalter oder Automatik).
                </p>
              )}
            {selectedStudent?.licenseClass === 'BE' &&
              (category === 'overland' ||
                category === 'highway' ||
                category === 'night' ||
                category === 'special_class') &&
              !secondaryVehicleId && (
                <p className="mt-1 text-[11px] font-medium text-amber-700">
                  Pflichthinweis BE: Für die 5 vorgeschriebenen Sonderfahrten (3× Überland, 1×
                  Autobahn, 1× Nacht) ist ein Anhänger erforderlich.
                </p>
              )}
            {selectedStudent?.licenseClass === 'BE' && category === 'regular' && (
              <p className="mt-1 text-[11px] text-slate-500">
                Klasse BE: Bei Übungsstunden ist der Anhänger optional und das Zugfahrzeug
                (Schalter/Automatik) flexibel. Pflicht mit Anhänger sind die 5 Sonderfahrten.
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Datum *</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Start</label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => handleStartTimeChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Ende</label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Abholort</label>
            <select
              value={pickupType}
              onChange={(e) => setPickupType(e.target.value as LessonLocationType)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="home">Wohnort Fahrschüler</option>
              <option value="branch">Fahrschul-Filiale</option>
              <option value="meeting_point">Treffpunkt (Anhänger / Zweirad)</option>
              <option value="custom">Abweichende Adresse</option>
            </select>
            {(pickupType === 'custom' || pickupType === 'meeting_point') && (
              <input
                type="text"
                placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Zielort</label>
            <select
              value={dropoffType}
              onChange={(e) => setDropoffType(e.target.value as LessonLocationType)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="home">Wohnort Fahrschüler</option>
              <option value="branch">Fahrschul-Filiale</option>
              <option value="meeting_point">Treffpunkt (Anhänger / Zweirad)</option>
              <option value="custom">Abweichende Adresse</option>
            </select>
            {(dropoffType === 'custom' || dropoffType === 'meeting_point') && (
              <input
                type="text"
                placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                value={dropoffAddress}
                onChange={(e) => setDropoffAddress(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as LessonStatus)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="confirmed">Bestätigt</option>
              <option value="locked">Fixiert (gesperrt für KI)</option>
              <option value="completed">Absolviert / wahrgenommen (zählt auf Konto)</option>
              <option value="draft">KI-Entwurf</option>
              <option value="cancelled">Abgesagt (kostenfrei · blockiert nichts)</option>
              <option value="cancelled_by_student">
                Vom Schüler abgesagt (kostenfrei · blockiert nichts)
              </option>
              <option value="cancelled_billable">
                Kostenpflichtig abgesagt (Abrechnung · blockiert nichts)
              </option>
              <option value="no_show">Nicht erschienen (blockiert nichts)</option>
            </select>
            {(status === 'completed' || status === 'cancelled_billable') && (
              <p className="mt-1 text-[11px] text-teal-800">
                Erscheint automatisch im Abrechnungs-Abgleich (Status:{' '}
                <strong>
                  {BILLING_SYNC_STATUS_LABELS[initialLesson?.billingSyncStatus ?? 'pending']}
                </strong>
                ).
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Planungs- / KI-Hinweis (intern)
            </label>
            <input
              type="text"
              value={aiNote}
              onChange={(e) => setAiNote(e.target.value)}
              placeholder="Optionaler Ablauf-Hinweis"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <LessonTopicPicker
              value={lessonTopic}
              onChange={setLessonTopic}
              category={category}
              licenseClass={selectedStudent?.licenseClass}
              customTemplates={workspace.topicTemplates ?? []}
              canSaveAsTemplate={canSaveAsTemplate}
              onSaveAsTemplate={async (title, cat) => {
                await createTopicTemplate({ category: cat, title });
                pushToast('success', 'Themen-Vorlage für Fahrschule gespeichert.');
              }}
              showGdprHint={false}
            />
          </div>

          <div className="sm:col-span-2 rounded-xl border border-amber-200/80 bg-amber-50/35 p-3">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Lock className="h-3.5 w-3.5 text-amber-700" />
                <span>Interne Notiz (nur für Fahrschule)</span>
              </label>
              <span className="rounded-full border border-amber-300 bg-amber-100/90 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                Nur intern – nicht für Schüler sichtbar
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={1500}
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
              placeholder="Interne Notizen zu Lernstand, Manöver-Schwerpunkt oder Prüfreife (niemals im Schüler-Portal)"
              className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
            />
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-snug text-slate-500">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>{GDPR_ART9_NOTE_HINT}</span>
            </p>
          </div>
        </div>

        {!initialLesson && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
            <label
              className={`flex items-start gap-2.5 text-xs ${
                canSendCreationEmail ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
              }`}
            >
              <input
                type="checkbox"
                disabled={!canSendCreationEmail}
                checked={canSendCreationEmail && sendCreationEmail}
                onChange={(e) => setSendCreationEmail(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 disabled:opacity-50"
              />
              <span>
                <strong className="block text-slate-900">
                  Termin-E-Mail inkl. Kalenderdatei (.ics) sofort an Fahrschüler senden
                </strong>
                <span className="text-slate-600">
                  {status !== 'confirmed' && status !== 'locked'
                    ? 'Hinweis: Nur bestätigte oder fixierte künftige Termine lösen eine Termin-E-Mail aus.'
                    : !selectedStudent?.isActive || selectedStudent?.accountStatus === 'disabled'
                      ? 'Hinweis: Schülerkonto ist deaktiviert – es wird keine E-Mail versendet.'
                      : !selectedStudent?.email?.trim()
                        ? 'Hinweis: Für diesen Fahrschüler ist keine E-Mail-Adresse hinterlegt.'
                        : selectedStudent?.reminderEmailsEnabled === false
                          ? 'Hinweis: Der Fahrschüler hat Termin-E-Mails deaktiviert (Opt-out wird beachtet).'
                          : 'Versendet nach dem Speichern eine Bestätigungs-E-Mail mit .ics-Kalenderdatei im Anhang.'}
                </span>
              </span>
            </label>
          </div>
        )}

        {(liveConflicts.length > 0 || saveError) && (
          <div className="space-y-1.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
              <span>Konflikt erkannt</span>
            </div>
            {liveConflicts.map((msg, i) => (
              <p key={i}>{msg}</p>
            ))}
            {saveError && <p className="font-semibold">{saveError}</p>}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          {initialLesson ? (
            confirmDelete ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-rose-700">Wirklich löschen?</span>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Ja, endgültig löschen
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Abbrechen
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Endgültig löschen</span>
              </button>
            )
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? 'Speichere…' : 'Speichern'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
