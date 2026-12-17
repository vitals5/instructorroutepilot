import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  Lock,
  Moon,
  Navigation,
  PenTool,
  Repeat,
  RotateCcw,
  Route,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  formatSingleLineAddress,
  SINGLE_LINE_ADDRESS_PLACEHOLDER,
} from '../../domain/address';
import { BILLING_SYNC_STATUS_LABELS } from '../../domain/billingSyncExport';
import {
  formatDateDe,
  getWeekdayNumber,
  minutesToTime,
  timeToMinutes,
} from '../../domain/dateUtils';
import {
  evaluateInstructorDayFahrlg,
  resolveFahrlgComplianceConfig,
} from '../../domain/fahrlgCompliance';
import { evaluateExamMilestoneWarnings } from '../../domain/examSessions';
import { evaluateNightRideDarknessWarning } from '../../domain/darkness';
import {
  computeRecommendedSpecialBlock,
  evaluateSpecialBlockExcessWarning,
  isBundledSpecialRideCategory,
  resolveSpecialRideChainConfig,
  SPECIAL_RIDE_UNIT_RANGES,
} from '../../domain/specialRideChains';
import { ApiError, type ApiB197ErrorDetails } from '../../services/apiClient';
import {
  generateSeriesOccurrenceDates,
  MAX_SERIES_OCCURRENCES,
  SERIES_INTERVAL_LABELS,
} from '../../domain/rideSeries';
import type {
  RideSeriesOccurrenceOverride,
  RideSeriesPreviewResponseDto,
} from '../../types/api';
import { formatSignatureStatusLabel } from '../../domain/trainingProofExport';
import {
  estimateHaversineMinutes,
  formatSavedLocationAddress,
  isOneWayRide,
  resolveSlotLocationsForDisplay,
} from '../../domain/locationHelpers';
import {
  VEHICLE_BLOCK_TYPE_LABELS,
  berlinDateTimeToIso,
  formatBlockerRangeLabel,
} from '../../domain/vehicleBlockers';
import { checkVehicleSlotAvailability } from '../../domain/vehicleAvailability';
import {
  GDPR_ART9_NOTE_HINT,
  getDefaultLessonTopicForCategory,
} from '../../domain/lessonTopics';
import {
  COMPETENCY_STATUS_META,
  DEFAULT_COMPETENCY_AREAS,
} from '../../domain/competencies';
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
  CompetencyStatus,
  LessonLocationType,
  LessonStatus,
  PlannedRideDto,
  RideCategory,
  RideTransmissionType,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';
import { LessonTopicPicker } from './LessonTopicPicker';
import { useI18n } from '../../store/I18nContext';

const SERIES_WEEKDAY_PILLS: Array<{ num: number; label: string }> = [
  { num: 1, label: 'Mo' },
  { num: 2, label: 'Di' },
  { num: 3, label: 'Mi' },
  { num: 4, label: 'Do' },
  { num: 5, label: 'Fr' },
  { num: 6, label: 'Sa' },
  { num: 7, label: 'So' },
];

interface LessonModalProps {
  isOpen: boolean;
  initialLesson: PlannedRideDto | null;
  prefillDate?: string;
  prefillStartTime?: string;
  prefillStudentId?: string;
  onOpenSignatureModal?: (lesson: PlannedRideDto) => void;
  onClose: () => void;
}

export const LessonModal: React.FC<LessonModalProps> = ({
  isOpen,
  initialLesson,
  prefillDate,
  prefillStartTime,
  prefillStudentId,
  onOpenSignatureModal,
  onClose,
}) => {
  const { tr } = useI18n();
  const { user } = useAuth();
  const {
    workspace,
    createLesson,
    updateLesson,
    publishRides,
    deleteLesson,
    previewRideSeries,
    createRideSeries,
    updateRideSeriesFuture,
    cancelRideSeriesFuture,
    createTopicTemplate,
    resetLessonSignature,
    updateStudentCompetencies,
  } = useInstructor();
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
  const [pickupLabel, setPickupLabel] = useState('');
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupLat, setPickupLat] = useState<number | null>(null);
  const [pickupLng, setPickupLng] = useState<number | null>(null);
  const [pickupPreset, setPickupPreset] = useState('home');
  const [dropoffType, setDropoffType] = useState<LessonLocationType>('home');
  const [dropoffLabel, setDropoffLabel] = useState('');
  const [dropoffAddress, setDropoffAddress] = useState('');
  const [dropoffLat, setDropoffLat] = useState<number | null>(null);
  const [dropoffLng, setDropoffLng] = useState<number | null>(null);
  const [dropoffPreset, setDropoffPreset] = useState('same_as_pickup');
  const [status, setStatus] = useState<LessonStatus>('confirmed');
  const [lessonTopic, setLessonTopic] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [sendCreationEmail, setSendCreationEmail] = useState(false);
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [publishingDraft, setPublishingDraft] = useState(false);
  const [seriesEnabled, setSeriesEnabled] = useState(false);
  const [seriesIntervalWeeks, setSeriesIntervalWeeks] = useState<1 | 2>(1);
  const [seriesEndMode, setSeriesEndMode] = useState<'count' | 'until'>('count');
  const [seriesCount, setSeriesCount] = useState<number>(6);
  const [seriesUntilDate, setSeriesUntilDate] = useState('');
  const [seriesPreview, setSeriesPreview] = useState<RideSeriesPreviewResponseDto | null>(null);
  const [seriesLoadingPreview, setSeriesLoadingPreview] = useState(false);
  const [selectedSeriesDates, setSelectedSeriesDates] = useState<string[]>([]);
  const [seriesWeekdays, setSeriesWeekdays] = useState<number[]>(() => [
    getWeekdayNumber(prefillDate ?? new Date().toISOString().slice(0, 10)),
  ]);
  const [seriesOverrides, setSeriesOverrides] = useState<RideSeriesOccurrenceOverride[]>([]);
  const [editingSeriesOrigDate, setEditingSeriesOrigDate] = useState<string | null>(null);
  const [overrideDraftDate, setOverrideDraftDate] = useState('');
  const [overrideDraftStart, setOverrideDraftStart] = useState('');
  const [overrideDraftEnd, setOverrideDraftEnd] = useState('');
  const [seriesEditScope, setSeriesEditScope] = useState<'single' | 'this_and_future'>('single');
  const [seriesCancellingFuture, setSeriesCancellingFuture] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmFahrlgOverride, setConfirmFahrlgOverride] = useState(false);
  const [serverOverridePrompt, setServerOverridePrompt] = useState<string | null>(null);
  const [confirmB197Override, setConfirmB197Override] = useState(false);
  const [b197OverrideReason, setB197OverrideReason] = useState('');
  const [b197ErrorDetails, setB197ErrorDetails] = useState<ApiB197ErrorDetails | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sigResetOpen, setSigResetOpen] = useState(false);
  const [sigResetReason, setSigResetReason] = useState('');
  const [resettingSig, setResettingSig] = useState(false);
  const [competencyDraft, setCompetencyDraft] = useState<Record<string, CompetencyStatus>>({});
  const [accordionLocationOpen, setAccordionLocationOpen] = useState(false);
  const [accordionDetailsOpen, setAccordionDetailsOpen] = useState(false);
  const [accordionSeriesOpen, setAccordionSeriesOpen] = useState(false);

  useEffect(() => {
    if (!isOpen || !workspace) return;
    setAccordionLocationOpen(Boolean(initialLesson));
    setAccordionDetailsOpen(
      Boolean(
        initialLesson &&
          (initialLesson.lessonTopic ||
            initialLesson.internalNotes ||
            initialLesson.status === 'completed' ||
            initialLesson.status.startsWith('cancelled')),
      ),
    );
    setAccordionSeriesOpen(Boolean(initialLesson?.isPublished === false));
    setConfirmDelete(false);
    setSaveError(null);
    setConfirmFahrlgOverride(false);
    setServerOverridePrompt(null);
    setConfirmB197Override(false);
    setB197OverrideReason('');
    setB197ErrorDetails(null);
    setSigResetOpen(false);
    setSigResetReason('');
    setCompetencyDraft({});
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
      setPickupLabel(initialLesson.pickupLabel);
      setPickupAddress(initialLesson.pickupAddress);
      setPickupLat(initialLesson.pickupLat ?? null);
      setPickupLng(initialLesson.pickupLng ?? null);
      setPickupPreset('manual');
      setDropoffType(initialLesson.dropoffType);
      setDropoffLabel(initialLesson.dropoffLabel);
      setDropoffAddress(initialLesson.dropoffAddress);
      setDropoffLat(initialLesson.dropoffLat ?? null);
      setDropoffLng(initialLesson.dropoffLng ?? null);
      setDropoffPreset('manual');
      setStatus(initialLesson.status);
      setLessonTopic(initialLesson.lessonTopic ?? '');
      setInternalNotes(initialLesson.internalNotes ?? '');
      setAiNote(initialLesson.aiNote ?? '');
      setSaveAsDraft(initialLesson.isPublished === false);
      setSendCreationEmail(false);
      setSeriesEnabled(false);
      setSeriesPreview(null);
      setSelectedSeriesDates([]);
      setSeriesWeekdays([getWeekdayNumber(initialLesson.date)]);
      setSeriesOverrides([]);
      setEditingSeriesOrigDate(null);
      setSeriesEditScope('single');
    } else {
      const sorted = workspace.students
        .slice()
        .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)));
      const firstStu =
        (prefillStudentId ? workspace.students.find((s) => s.id === prefillStudentId) : undefined) ??
        sorted[0];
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
      const initDate = prefillDate ?? new Date().toISOString().slice(0, 10);
      setDate(initDate);
      setStartTime(start);
      setEndTime(minutesToTime(timeToMinutes(start) + dur));
      setPickupType('home');
      setPickupLabel('');
      setPickupAddress('');
      setPickupLat(firstStu?.homeLat ?? null);
      setPickupLng(firstStu?.homeLng ?? null);
      setPickupPreset('home');
      setDropoffType('home');
      setDropoffLabel('');
      setDropoffAddress('');
      setDropoffLat(firstStu?.homeLat ?? null);
      setDropoffLng(firstStu?.homeLng ?? null);
      setDropoffPreset('same_as_pickup');
      setStatus('confirmed');
      setLessonTopic('');
      setInternalNotes('');
      setAiNote('');
      setSaveAsDraft(false);
      setSendCreationEmail(Boolean(workspace.instructorProfile.notifyStudentOnLessonCreated));
      setSeriesEnabled(false);
      setSeriesIntervalWeeks(1);
      setSeriesEndMode('count');
      setSeriesCount(6);
      setSeriesUntilDate('');
      setSeriesPreview(null);
      setSelectedSeriesDates([]);
      setSeriesWeekdays([getWeekdayNumber(initDate)]);
      setSeriesOverrides([]);
      setEditingSeriesOrigDate(null);
      setSeriesEditScope('single');
    }
  }, [isOpen, initialLesson, prefillDate, prefillStartTime, prefillStudentId, workspace]);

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
  const examMilestoneWarnings = useMemo(
    () =>
      category === 'practical_exam' && selectedStudent
        ? evaluateExamMilestoneWarnings(selectedStudent)
        : [],
    [category, selectedStudent],
  );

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

    const effVehObj = effVehId ? workspace.vehicles.find((v) => v.id === effVehId) : undefined;
    if (effVehObj?.requiresPairedVehicle && !effSecId) {
      msgs.push(
        `Begleit-/Partnerfahrzeug fehlt: ${effVehObj.code} benötigt ein gekoppeltes Zweitfahrzeug.`,
      );
    }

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

    const activeInstrId = workspace.instructorProfile.id;
    const availRules = workspace.vehicleAvailabilityRules ?? [];
    for (const [labelPrefix, vid] of [
      ['Fahrzeug', effVehId],
      ['Zweitfahrzeug', effSecId],
    ] as const) {
      if (!vid) continue;
      const vehObj = workspace.vehicles.find((v) => v.id === vid);
      if (!vehObj || vehObj.availabilityMode !== 'scheduled_windows') continue;
      const avail = checkVehicleSlotAvailability({
        vehicle: vehObj,
        rules: availRules,
        instructorId: activeInstrId,
        dateIso: date,
        startTime,
        endTime,
      });
      if (!avail.available) {
        const who = avail.assignedInstructorName
          ? `an ${avail.assignedInstructorName} zugewiesen`
          : 'nicht für diesen Fahrlehrer zugewiesen';
        const nextHint = avail.nextAvailableIsoWeek
          ? ` · Nächste Zuweisung: ab KW ${avail.nextAvailableIsoWeek}`
          : '';
        msgs.push(
          `${labelPrefix} ${vehObj.code} (${startTime}–${endTime}): im gewählten Zeitfenster ${who}${nextHint}.`,
        );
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

  const nightDarknessWarning = useMemo(() => {
    if (!workspace || category !== 'night' || !date || !startTime || !endTime) {
      return null;
    }
    const res = evaluateNightRideDarknessWarning({
      date,
      startTime,
      endTime,
      category,
      branches: workspace.branches,
      school: workspace.school,
    });
    return res.isTooEarly ? res : null;
  }, [workspace, category, date, startTime, endTime]);

  const fahrlgConfig = useMemo(
    () => resolveFahrlgComplianceConfig(workspace?.school),
    [workspace?.school],
  );
  const schoolChainConfig = useMemo(
    () => resolveSpecialRideChainConfig(workspace?.school),
    [workspace?.school],
  );
  const specialBlockRec = useMemo(() => {
    if (!selectedStudent || !isBundledSpecialRideCategory(category)) return null;
    return computeRecommendedSpecialBlock({
      category,
      student: selectedStudent,
      schoolConfig: schoolChainConfig,
      activeLessons: workspace?.schoolLessons ?? workspace?.lessons ?? [],
      excludeLessonId: initialLesson?.id ?? null,
      defaultLessonDurationMin: workspace?.workRules.defaultLessonDurationMin ?? 45,
    });
  }, [selectedStudent, category, schoolChainConfig, workspace, initialLesson?.id]);
  const selectedDurationUnits = useMemo(() => {
    const sMin = timeToMinutes(startTime);
    const eMin = timeToMinutes(endTime);
    if (!Number.isFinite(sMin) || !Number.isFinite(eMin) || eMin <= sMin) return 1;
    return Math.max(1, Math.round((eMin - sMin) / 45));
  }, [startTime, endTime]);
  const specialExcessWarning = useMemo(
    () =>
      specialBlockRec
        ? evaluateSpecialBlockExcessWarning({
            category,
            proposedUnits: selectedDurationUnits,
            recommendation: specialBlockRec,
          })
        : null,
    [specialBlockRec, category, selectedDurationUnits],
  );

  const liveFahrlgStatus = useMemo(() => {
    if (!workspace || !date) return null;
    const effectiveInstId = initialLesson?.instructorId ?? workspace.instructorProfile.id;
    const baseRides = (workspace.schoolLessons ?? workspace.lessons).filter(
      (r) => !initialLesson || r.id !== initialLesson.id,
    );
    const sMin = timeToMinutes(startTime);
    const eMin = timeToMinutes(endTime);
    const durMin = Number.isFinite(sMin) && Number.isFinite(eMin) && eMin > sMin ? eMin - sMin : 0;
    const combinedRides =
      durMin > 0 && isRideActiveStatus(status)
        ? [
            ...baseRides,
            {
              id: initialLesson?.id ?? '__draft_lesson__',
              instructorId: effectiveInstId,
              date,
              startTime,
              endTime,
              durationMin: durMin,
              category,
              status,
              isWarmUp: initialLesson?.isWarmUp,
            },
          ]
        : baseRides;

    return evaluateInstructorDayFahrlg({
      instructorId: effectiveInstId,
      date,
      rides: combinedRides,
      config: fahrlgConfig,
    });
  }, [workspace, initialLesson, date, startTime, endTime, category, status, fahrlgConfig]);

  const requiresFahrlgStrictBlock =
    Boolean(fahrlgConfig.enforceFahrlgLimit && liveFahrlgStatus?.limitExceeded) &&
    fahrlgConfig.fahrlgEnforcementMode === 'strict_block' &&
    !serverOverridePrompt;

  const needsFahrlgOverrideCheckbox =
    Boolean(fahrlgConfig.enforceFahrlgLimit && liveFahrlgStatus?.limitExceeded) &&
    (fahrlgConfig.fahrlgEnforcementMode === 'warn_only' || Boolean(serverOverridePrompt));

  if (!workspace) return null;

  const liveLesson = initialLesson
    ? (workspace.schoolLessons ?? workspace.lessons).find((l) => l.id === initialLesson.id) ??
      initialLesson
    : null;
  const isSigned =
    liveLesson?.signatureStatus === 'signed_in_car' ||
    liveLesson?.signatureStatus === 'confirmed_via_portal';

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
      const specialRecForStu = isBundledSpecialRideCategory(category)
        ? computeRecommendedSpecialBlock({
            category,
            student: stu,
            schoolConfig: schoolChainConfig,
            activeLessons: workspace.schoolLessons ?? workspace.lessons,
            defaultLessonDurationMin: workspace.workRules.defaultLessonDurationMin,
          })
        : null;
      const targetDur = specialRecForStu
        ? specialRecForStu.recommendedDurationMin
        : stu.lessonDurationMin;
      setEndTime(minutesToTime(timeToMinutes(startTime) + targetDur));
      setPickupPreset('home');
      setPickupType('home');
      setPickupLabel('');
      setPickupAddress('');
      setPickupLat(stu.homeLat ?? null);
      setPickupLng(stu.homeLng ?? null);
      setDropoffPreset('same_as_pickup');
      setDropoffType('home');
      setDropoffLabel('');
      setDropoffAddress('');
      setDropoffLat(stu.homeLat ?? null);
      setDropoffLng(stu.homeLng ?? null);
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
      } else if (isBundledSpecialRideCategory(nextCat) && selectedStudent) {
        const rec = computeRecommendedSpecialBlock({
          category: nextCat,
          student: selectedStudent,
          schoolConfig: schoolChainConfig,
          activeLessons: workspace.schoolLessons ?? workspace.lessons,
          defaultLessonDurationMin: workspace.workRules.defaultLessonDurationMin,
        });
        setEndTime(minutesToTime(timeToMinutes(startTime) + rec.recommendedDurationMin));
      } else if (
        (category === 'practical_exam' || isBundledSpecialRideCategory(category)) &&
        nextCat === 'regular' &&
        selectedStudent
      ) {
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

  const handleVehicleOverrideChange = (nextVehId: string) => {
    setVehicleOverrideId(nextVehId);
    if (!workspace || initialLesson) return;
    const vehObj = workspace.vehicles.find((v) => v.id === nextVehId);
    if (!vehObj?.requiresPairedVehicle) return;
    const fixedPartner =
      vehObj.pairedVehicleId &&
      workspace.vehicles.find((v) => v.id === vehObj.pairedVehicleId && v.isActive);
    if (fixedPartner) {
      setSecondaryVehicleId(fixedPartner.id);
      return;
    }
    const catMatch = workspace.vehicles.find((v) => {
      if (!v.isActive || v.id === vehObj.id) return false;
      const pc = vehObj.pairedVehicleCategory;
      if (!pc) return v.vehicleType === 'car_manual' || v.vehicleType === 'car_automatic';
      if (pc === 'car' || pc === 'motorcycle_chase') {
        return v.vehicleType === 'car_manual' || v.vehicleType === 'car_automatic';
      }
      return v.vehicleType === pc;
    });
    if (catMatch) {
      setSecondaryVehicleId(catMatch.id);
    }
  };

  const handleStartTimeChange = (nextStart: string) => {
    setStartTime(nextStart);
    if (!initialLesson) {
      const sOld = timeToMinutes(startTime);
      const eOld = timeToMinutes(endTime);
      const preservedDur =
        Number.isFinite(sOld) && Number.isFinite(eOld) && eOld > sOld
          ? eOld - sOld
          : selectedStudent?.lessonDurationMin ?? 45;
      setEndTime(minutesToTime(timeToMinutes(nextStart) + preservedDur));
    }
  };

  useEffect(() => {
    if (!seriesEnabled) return;
    setSeriesWeekdays((prev) => (prev.length <= 1 ? [getWeekdayNumber(date)] : prev));
  }, [date, seriesEnabled]);

  const plannedSeriesDates = useMemo(() => {
    if (initialLesson || !seriesEnabled) return [];
    return generateSeriesOccurrenceDates({
      startDate: date,
      recurrenceIntervalWeeks: seriesIntervalWeeks,
      occurrencesCount: seriesEndMode === 'count' ? seriesCount : undefined,
      untilDate: seriesEndMode === 'until' ? seriesUntilDate || null : undefined,
      weekdays: seriesWeekdays,
    });
  }, [
    initialLesson,
    seriesEnabled,
    date,
    seriesIntervalWeeks,
    seriesEndMode,
    seriesCount,
    seriesUntilDate,
    seriesWeekdays,
  ]);

  useEffect(() => {
    setSeriesPreview(null);
    setSelectedSeriesDates([]);
    setSeriesOverrides([]);
    setEditingSeriesOrigDate(null);
  }, [
    studentId,
    branchId,
    vehicleOverrideId,
    secondaryVehicleId,
    category,
    date,
    startTime,
    endTime,
    seriesEnabled,
    seriesIntervalWeeks,
    seriesWeekdays,
    seriesEndMode,
    seriesCount,
    seriesUntilDate,
  ]);

  const buildSeriesPayload = (overridesArg?: RideSeriesOccurrenceOverride[]) => {
    const isPickupFree = pickupType === 'custom' || pickupType === 'meeting_point';
    const isDropoffFree = dropoffType === 'custom' || dropoffType === 'meeting_point';
    const activeOverrides = overridesArg ?? seriesOverrides;
    return {
      studentId,
      branchId: branchId || null,
      vehicleId: vehicleOverrideId || null,
      secondaryVehicleId: secondaryVehicleId || null,
      transmission: selectedVehicle?.transmission,
      category,
      startDate: date,
      startTime,
      endTime,
      recurrenceIntervalWeeks: seriesIntervalWeeks,
      weekdays: seriesWeekdays,
      ...(seriesEndMode === 'count'
        ? { occurrencesCount: seriesCount }
        : { untilDate: seriesUntilDate || null }),
      ...(activeOverrides.length > 0 ? { occurrenceOverrides: activeOverrides } : {}),
      pickupType,
      pickupLabel:
        pickupLabel.trim() ||
        (isPickupFree
          ? pickupAddress.trim() ||
            (pickupType === 'meeting_point' ? 'Treffpunkt' : 'Abweichender Abholort')
          : ''),
      pickupAddress: pickupAddress.trim(),
      pickupLat,
      pickupLng,
      dropoffType,
      dropoffLabel:
        dropoffLabel.trim() ||
        (isDropoffFree
          ? dropoffAddress.trim() ||
            (dropoffType === 'meeting_point' ? 'Treffpunkt' : 'Abweichender Zielort')
          : ''),
      dropoffAddress: dropoffAddress.trim(),
      dropoffLat,
      dropoffLng,
      lessonTopic: lessonTopic.trim() || null,
      internalNotes: internalNotes.trim() || null,
      aiNote: aiNote.trim() || null,
      isLocked: status === 'locked',
      status,
      isPublished: !saveAsDraft,
      ...(confirmFahrlgOverride ? { confirmFahrlgOverride: true } : {}),
      sendCreationEmail: !saveAsDraft && canSendCreationEmail && sendCreationEmail,
    };
  };

  const handleLoadSeriesPreview = async (
    overridesOverride?: RideSeriesOccurrenceOverride[],
    preserveSelectionForOrigDate?: string,
  ) => {
    if (!studentId) {
      pushToast('error', 'Bitte zuerst einen Fahrschüler auswählen.');
      return;
    }
    setSeriesLoadingPreview(true);
    setSaveError(null);
    try {
      const res = await previewRideSeries(buildSeriesPayload(overridesOverride));
      setSeriesPreview(res);
      if (preserveSelectionForOrigDate) {
        const updatedOcc = res.occurrences.find(
          (o) => (o.originalDate ?? o.date) === preserveSelectionForOrigDate,
        );
        setSelectedSeriesDates((prev) => {
          const validKeys = new Set(res.occurrences.map((o) => o.originalDate ?? o.date));
          const kept = prev.filter((k) => validKeys.has(k) && k !== preserveSelectionForOrigDate);
          if (updatedOcc && !updatedOcc.hasConflict) {
            kept.push(preserveSelectionForOrigDate);
          }
          return kept.sort();
        });
      } else {
        setSelectedSeriesDates(
          res.occurrences.filter((o) => !o.hasConflict).map((o) => o.originalDate ?? o.date),
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Serienprüfung fehlgeschlagen.';
      setSaveError(msg);
      pushToast('error', msg);
    } finally {
      setSeriesLoadingPreview(false);
    }
  };

  const toggleSeriesDate = (origDate: string) => {
    setSelectedSeriesDates((prev) =>
      prev.includes(origDate) ? prev.filter((d) => d !== origDate) : [...prev, origDate].sort(),
    );
  };

  const toggleSeriesWeekday = (wd: number) => {
    setSeriesWeekdays((prev) => {
      if (prev.includes(wd)) {
        if (prev.length <= 1) return prev;
        return prev.filter((d) => d !== wd);
      }
      return [...prev, wd].sort((a, b) => a - b);
    });
  };

  const startEditSeriesOccurrence = (occ: RideSeriesPreviewResponseDto['occurrences'][number]) => {
    const origKey = occ.originalDate ?? occ.date;
    setEditingSeriesOrigDate(origKey);
    setOverrideDraftDate(occ.date);
    setOverrideDraftStart(occ.startTime);
    setOverrideDraftEnd(occ.endTime);
  };

  const applySeriesOccurrenceOverride = () => {
    if (!editingSeriesOrigDate) return;
    if (!overrideDraftDate || !overrideDraftStart || !overrideDraftEnd || overrideDraftEnd <= overrideDraftStart) {
      pushToast('error', 'Bitte gültiges Datum und eine Endzeit nach der Startzeit wählen.');
      return;
    }
    const nextOverride: RideSeriesOccurrenceOverride = {
      originalDate: editingSeriesOrigDate,
      date: overrideDraftDate,
      startTime: overrideDraftStart,
      endTime: overrideDraftEnd,
    };
    const nextOverrides = [
      ...seriesOverrides.filter((o) => o.originalDate !== editingSeriesOrigDate),
      nextOverride,
    ];
    const targetOrig = editingSeriesOrigDate;
    setSeriesOverrides(nextOverrides);
    setEditingSeriesOrigDate(null);
    void handleLoadSeriesPreview(nextOverrides, targetOrig);
  };

  const resetSeriesOccurrenceOverride = (origDate: string) => {
    const nextOverrides = seriesOverrides.filter((o) => o.originalDate !== origDate);
    setSeriesOverrides(nextOverrides);
    if (editingSeriesOrigDate === origDate) {
      setEditingSeriesOrigDate(null);
    }
    void handleLoadSeriesPreview(nextOverrides, origDate);
  };

  const handleCancelFutureSeries = async () => {
    if (!initialLesson?.seriesId) return;
    setSeriesCancellingFuture(true);
    try {
      const res = await cancelRideSeriesFuture(initialLesson.seriesId, {
        anchorRideId: initialLesson.id,
        mode: 'cancel',
        cancelStatus: 'cancelled_by_school',
        notifyStudent: true,
      });
      pushToast(
        'info',
        tr('{{v0}} zukünftige Serientermine fahrschulseitig abgesagt.', { v0: res.cancelledCount ?? 0 }),
      );
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Absage der Serie fehlgeschlagen.',
      );
    } finally {
      setSeriesCancellingFuture(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) {
      pushToast('error', 'Bitte zuerst einen Fahrschüler auswählen.');
      return;
    }
    if (!initialLesson && seriesEnabled && seriesPreview && selectedSeriesDates.length === 0) {
      pushToast('error', 'Bitte mindestens einen konfliktfreien Serientermin auswählen.');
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
        pickupLabel:
          pickupLabel.trim() ||
          (isPickupFree
            ? pickupAddress.trim() ||
              (pickupType === 'meeting_point' ? 'Treffpunkt' : 'Abweichender Abholort')
            : ''),
        pickupAddress: pickupAddress.trim(),
        pickupLat,
        pickupLng,
        dropoffType,
        dropoffLabel:
          dropoffLabel.trim() ||
          (isDropoffFree
            ? dropoffAddress.trim() ||
              (dropoffType === 'meeting_point' ? 'Treffpunkt' : 'Abweichender Zielort')
            : ''),
        dropoffAddress: dropoffAddress.trim(),
        dropoffLat,
        dropoffLng,
        status,
        lessonTopic: lessonTopic.trim() || null,
        internalNotes: internalNotes.trim() || null,
        aiNote: aiNote.trim() || null,
        source: initialLesson?.source ?? ('manual' as const),
        isPublished: !saveAsDraft,
        ...(confirmFahrlgOverride ? { confirmFahrlgOverride: true } : {}),
        ...(confirmB197Override && b197OverrideReason.trim().length >= 5
          ? {
              confirmB197Override: true,
              b197OverrideReason: b197OverrideReason.trim(),
            }
          : {}),
        ...(!initialLesson
          ? { sendCreationEmail: !saveAsDraft && canSendCreationEmail && sendCreationEmail }
          : {}),
      };

      if (initialLesson) {
        if (initialLesson.seriesId && seriesEditScope === 'this_and_future') {
          const res = await updateRideSeriesFuture(initialLesson.seriesId, {
            anchorRideId: initialLesson.id,
            ...payload,
          });
          pushToast(
            'success',
            tr('{{v0}} Serientermine (dieser & zukünftige) aktualisiert.', { v0: res.updatedCount ?? 0 }),
          );
        } else {
          await updateLesson(initialLesson.id, payload);
          pushToast('success', 'Fahrstunde aktualisiert.');
        }
      } else if (seriesEnabled) {
        const res = await createRideSeries({
          ...buildSeriesPayload(),
          ...(seriesPreview ? { selectedDates: selectedSeriesDates } : {}),
        });
        pushToast(
          'success',
          res.notificationsQueued > 0
            ? `${res.createdCount} Serientermine angelegt (${res.notificationsQueued} Benachrichtigungen eingereiht).`
            : `${res.createdCount} Serientermine angelegt.`,
        );
      } else {
        const res = await createLesson(payload);
        pushToast(
          'success',
          res.notificationsQueued > 0
            ? 'Fahrstunde angelegt und Termin-E-Mail (.ics) eingereiht.'
            : 'Fahrstunde angelegt.',
        );
      }

      if (status === 'completed' && studentId && Object.keys(competencyDraft).length > 0) {
        const updates = Object.entries(competencyDraft).map(([competencyKey, st]) => ({
          competencyKey,
          status: st,
        }));
        await updateStudentCompetencies(studentId, updates).catch(() => {});
      }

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
      if (initialLesson.seriesId && seriesEditScope === 'this_and_future') {
        const res = await cancelRideSeriesFuture(initialLesson.seriesId, {
          anchorRideId: initialLesson.id,
          mode: 'delete',
        });
        pushToast(
          'info',
          tr('{{v0}} zukünftige Serientermine gelöscht.', { v0: res.deletedCount ?? 0 }),
        );
      } else {
        await deleteLesson(initialLesson.id);
        pushToast('info', 'Fahrstunde gelöscht.');
      }
      onClose();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={initialLesson ? tr('Fahrstunde bearbeiten') : tr('Neue Fahrstunde anlegen')}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        {liveLesson && !isSigned && isRideActiveStatus(liveLesson.status) && onOpenSignatureModal && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/75 p-3 text-xs">
            <div>
              <strong className="block text-emerald-950">{tr('Digitaler Ausbildungsnachweis')}</strong>
              <span className="text-emerald-800">
                {tr('Nach der Fahrt direkt vom Schüler per Finger-Unterschrift quittieren lassen.')}</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenSignatureModal(liveLesson)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <PenTool className="h-3.5 w-3.5" />
              <span>{tr('Stunde abschließen & quittieren')}</span>
            </button>
          </div>
        )}

        {liveLesson && isSigned && (
          <div className="space-y-2.5 rounded-2xl border border-emerald-300 bg-emerald-50/80 p-3.5 text-xs text-emerald-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                <span>{tr(formatSignatureStatusLabel(liveLesson.signatureStatus))}</span>
              </div>
              {liveLesson.signedAt && (
                <span className="text-[11px] text-emerald-800">
                  am{' '}
                  {new Date(liveLesson.signedAt).toLocaleString('de-DE', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                  {' · '}
                  {formatDateDe(liveLesson.date)}
                </span>
              )}
            </div>
            <div className="flex items-start gap-1.5 text-emerald-900">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {tr('Nachträglicher Änderungsschutz aktiv: Schüler, Datum, Zeit, Kategorie, Fahrzeug und Thema sind gesperrt (interne Notizen bleiben bearbeitbar).')}</span>
            </div>
            {!sigResetOpen ? (
              <button
                type="button"
                onClick={() => setSigResetOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{tr('Unterschrift für Korrektur zurücksetzen…')}</span>
              </button>
            ) : (
              <div className="space-y-2 rounded-xl border border-amber-300 bg-white p-2.5">
                <input
                  type="text"
                  maxLength={300}
                  value={sigResetReason}
                  onChange={(e) => setSigResetReason(e.target.value)}
                  placeholder={tr('Korrekturgrund (mind. 3 Zeichen, wird im Audit-Log gespeichert)')}
                  className="w-full rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={resettingSig}
                    onClick={() => setSigResetOpen(false)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700"
                  >
                    {tr('Abbrechen')}</button>
                  <button
                    type="button"
                    disabled={resettingSig || sigResetReason.trim().length < 3}
                    onClick={() => {
                      setResettingSig(true);
                      void resetLessonSignature(liveLesson.id, sigResetReason.trim())
                        .then(() => {
                          pushToast('info', 'Unterschrift zurückgesetzt. Fahrt ist wieder entsperrt.');
                          setSigResetOpen(false);
                        })
                        .catch((err) => {
                          pushToast(
                            'error',
                            err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.',
                          );
                        })
                        .finally(() => setResettingSig(false));
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    {resettingSig && <Loader2 className="h-3 w-3 animate-spin" />}
                    <span>{tr('Zurücksetzen bestätigen')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {initialLesson?.seriesId && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/75 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                <Repeat className="h-4 w-4 text-indigo-700" />
                <span>{tr('Serientermin bearbeiten oder stornieren')}</span>
              </div>
              {!isSigned && seriesEditScope === 'this_and_future' && (
                <button
                  type="button"
                  disabled={seriesCancellingFuture}
                  onClick={() => void handleCancelFutureSeries()}
                  className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  {seriesCancellingFuture
                    ? tr('Sage ab…')
                    : tr('Zukünftige Serientermine absagen')}
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-slate-800">
              <label className="flex cursor-pointer items-center gap-1.5 font-medium">
                <input
                  type="radio"
                  name="seriesEditScope"
                  checked={seriesEditScope === 'single'}
                  onChange={() => setSeriesEditScope('single')}
                />
                <span>{tr('Nur diesen einzelnen Termin')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 font-medium">
                <input
                  type="radio"
                  name="seriesEditScope"
                  checked={seriesEditScope === 'this_and_future'}
                  onChange={() => setSeriesEditScope('this_and_future')}
                />
                <span>{tr('Diesen und alle zukünftigen Termine der Serie')}</span>
              </label>
            </div>
            <p className="mt-1 text-[11px] text-indigo-900">
              {tr('Quittierte Termine bleiben immer geschützt und werden nicht überschrieben.')}</p>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Fahrschüler *')}</label>
            <select
              required
              disabled={isSigned}
              value={studentId}
              onChange={(e) => handleStudentChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
            >
              {sortedStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.isFavorite ? '★ ' : ''}
                  {s.fullName} {tr('(Klasse')}{' '}{s.licenseClass} · {s.nextLessonVehicle.vehicleCode}
                  {s.primaryInstructorName ? tr('· bei {{v0}}', { v0: s.primaryInstructorName }) : ''})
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

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              {tr('Kategorie (Grundausbildung / Sonderfahrt)')}</label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_CALENDAR_RIDE_CATEGORIES.map((cat) => {
                const active = category === cat;
                const shortTitle =
                  cat === 'regular'
                    ? 'Übung'
                    : cat === 'overland'
                      ? 'Überland'
                      : cat === 'highway'
                        ? 'Autobahn'
                        : cat === 'night'
                          ? 'Nachtfahrt'
                          : cat === 'special_class'
                            ? 'Sonderklasse'
                            : 'Prüfung';
                return (
                  <button
                    key={cat}
                    type="button"
                    disabled={isSigned}
                    onClick={() => handleCategoryChange(cat)}
                    title={tr(RIDE_CATEGORY_LABELS[cat])}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      active
                        ? 'border-teal-700 bg-teal-700 text-white shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {shortTitle}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Datum *')}</label>
            <input
              type="date"
              required
              disabled={isSigned}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Start')}</label>
              <input
                type="time"
                required
                disabled={isSigned}
                value={startTime}
                onChange={(e) => handleStartTimeChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Ende')}</label>
              <input
                type="time"
                required
                disabled={isSigned}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">{tr('Dauer-Schnellwahl:')}</span>
            <div className="flex flex-wrap gap-1.5">
              {([45, 90, 135, 180] as const).map((durMin) => {
                const currentDur = timeToMinutes(endTime) - timeToMinutes(startTime);
                const active = currentDur === durMin;
                return (
                  <button
                    key={durMin}
                    type="button"
                    disabled={isSigned}
                    onClick={() =>
                      setEndTime(minutesToTime(timeToMinutes(startTime) + durMin))
                    }
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      active
                        ? 'border-indigo-700 bg-indigo-700 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {durMin} {tr('Min.')}</button>
                );
              })}
            </div>
          </div>

          {specialBlockRec && specialBlockRec.isBundledSpecial && (
            <div className="sm:col-span-2 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/55 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-950">
                  <Layers className="h-3.5 w-3.5 text-emerald-700" />
                  <span>{tr('Sonderfahrt als Block anlegen')}</span>
                </div>
                <span className="text-[11px] font-medium text-emerald-900">
                  {tr('Absolviert:')}{' '}{specialBlockRec.completedUnits}/{specialBlockRec.requiredUnits}
                  {specialBlockRec.scheduledUnits > 0
                    ? tr('· Geplant: {{v0}}', { v0: specialBlockRec.scheduledUnits })
                    : ''}{' '}
                  {tr('· Offen:')}{' '}<strong>{specialBlockRec.remainingUnits} {tr('Einh.')}</strong>
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(SPECIAL_RIDE_UNIT_RANGES[
                  category as 'overland' | 'highway' | 'night'
                ] ?? [1, 2, 3, 4]).map((u) => {
                  const active = selectedDurationUnits === u;
                  const isRec = specialBlockRec.recommendedUnits === u;
                  return (
                    <button
                      key={u}
                      type="button"
                      disabled={isSigned}
                      onClick={() =>
                        setEndTime(minutesToTime(timeToMinutes(startTime) + u * 45))
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                        active
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : isRec
                            ? 'border-emerald-400 bg-white text-emerald-900 hover:bg-emerald-50'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>
                        {u} {tr('Einh. (')}{u * 45} {tr('Min.)')}</span>
                      {isRec && (
                        <span
                          className={`rounded px-1 text-[9px] font-bold uppercase ${
                            active
                              ? 'bg-emerald-800 text-emerald-100'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {tr('Empfohlen')}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {specialBlockRec.wasCappedToRemaining && (
                <p className="text-[11px] font-medium text-sky-900">
                  {tr('Hinweis Rest-Einheit: Standard-Blockgröße (')}{specialBlockRec.preferredUnits} {tr('Einh.) wurde automatisch auf')}{' '}{specialBlockRec.recommendedDurationMin} {tr('Min. (')}{' '}{specialBlockRec.recommendedUnits} {tr('Einh.) begrenzt, da nur noch')}{' '}
                  {specialBlockRec.remainingUnits} {tr('Pflicht-Einheit')}{' '}{specialBlockRec.remainingUnits === 1 ? '' : 'en'} {tr('offen ist.')}</p>
              )}

              {specialBlockRec.packageBreakdown.length > 0 && (
                <p className="text-[11px] text-slate-600">
                  {tr('Rest-Aufteilung laut Ketten-Regel:')}{' '}{specialBlockRec.packageBreakdown.join(' + ')} {tr('Einh.')}</p>
              )}

              {specialExcessWarning && (
                <div className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-950">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span>{specialExcessWarning.message}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setAccordionLocationOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-3 bg-slate-50/75 px-3.5 py-2.5 text-start hover:bg-slate-100/70"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-800">
                {tr('Abhol-/Zielort, Fahrzeug & Filiale')}</div>
              <div className="truncate text-[11px] text-slate-500">
                {pickupLabel || 'Wohnort'}
                {dropoffLabel && dropoffLabel !== pickupLabel ? ` → ${dropoffLabel}` : ''} ·{' '}
                {selectedVehicle?.code ?? selectedStudent?.nextLessonVehicle.vehicleCode ?? 'Auto'}
              </div>
            </div>
            {accordionLocationOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
            )}
          </button>

          {accordionLocationOpen && (
            <div className="space-y-3 border-t border-slate-100 p-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Filiale')}</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">{tr('Keine Filiale')}</option>
                    {workspace.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {tr('Hauptfahrzeug (Terminvorgabe)')}</label>
                  <select
                    disabled={isSigned}
                    value={vehicleOverrideId}
                    onChange={(e) => handleVehicleOverrideChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    <option value="">
                      {tr('Automatisch (')}{selectedStudent?.nextLessonVehicle.vehicleCode ?? 'Regel'})
                    </option>
                    {workspace.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.code} · {tr(VEHICLE_TYPE_LABELS[v.vehicleType ?? 'car_manual'])}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {tr('Zweitfahrzeug / Anhänger / Begleitung')}</label>
                  <select
                    disabled={isSigned}
                    value={secondaryVehicleId}
                    onChange={(e) => setSecondaryVehicleId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    <option value="">
                      {selectedStudent?.licenseClass === 'BE'
                        ? tr('Keines (Übungsstunde ohne Anhänger)')
                        : tr('Keines')}
                    </option>
                    {workspace.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.code} · {v.label} ({tr(VEHICLE_TYPE_LABELS[v.vehicleType ?? 'car_manual'])})
                      </option>
                    ))}
                  </select>
                  {selectedStudent &&
                    ['A', 'A2', 'A1', 'AM'].includes(selectedStudent.licenseClass) &&
                    !secondaryVehicleId && (
                      <p className="mt-1 text-[11px] font-medium text-amber-700">
                        {tr('Hinweis: Motorrad-Schulung (')}{selectedStudent.licenseClass}{tr(') benötigt ein Begleitfahrzeug (PKW, Schalter oder Automatik).')}</p>
                    )}
                  {selectedStudent?.licenseClass === 'BE' &&
                    (category === 'overland' ||
                      category === 'highway' ||
                      category === 'night' ||
                      category === 'special_class') &&
                    !secondaryVehicleId && (
                      <p className="mt-1 text-[11px] font-medium text-amber-700">
                        {tr('Pflichthinweis BE: Für die 5 vorgeschriebenen Sonderfahrten (3× Überland, 1× Autobahn, 1× Nacht) ist ein Anhänger erforderlich.')}</p>
                    )}
                  {selectedStudent?.licenseClass === 'BE' && category === 'regular' && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {tr('Klasse BE: Bei Übungsstunden ist der Anhänger optional und das Zugfahrzeug (Schalter/Automatik) flexibel. Pflicht mit Anhänger sind die 5 Sonderfahrten.')}</p>
                  )}
                </div>
              </div>

          {(() => {
            const stuHomeAddr = selectedStudent
              ? formatSingleLineAddress({
                  street: selectedStudent.homeStreet,
                  postalCode: selectedStudent.homePostalCode,
                  city: selectedStudent.homeCity,
                })
              : '';
            const savedLocs = selectedStudent?.savedLocations ?? [];
            const activeSpecials = (workspace?.specialLocations ?? []).filter(
              (sl) => sl.isActive,
            );
            const targetWeekday = date
              ? (() => {
                  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
                  return d === 0 ? 7 : d;
                })()
              : null;
            const startMin = timeToMinutes(startTime);
            const matchingSlot = (selectedStudent?.availabilities ?? []).find((av) => {
              if (av.isExclusion) return false;
              const dayMatch = av.specificDate
                ? av.specificDate === date
                : targetWeekday !== null && av.dayOfWeek === targetWeekday;
              if (!dayMatch) return false;
              const avS = timeToMinutes(av.startTime);
              const avE = timeToMinutes(av.endTime);
              return startMin >= avS && startMin < avE;
            });

            const applyPickupPreset = (presetVal: string) => {
              setPickupPreset(presetVal);
              if (presetVal === 'home') {
                setPickupType('home');
                setPickupLabel(selectedStudent ? `Wohnort ${selectedStudent.fullName}` : 'Wohnort');
                setPickupAddress(stuHomeAddr);
                setPickupLat(selectedStudent?.homeLat ?? null);
                setPickupLng(selectedStudent?.homeLng ?? null);
                if (dropoffPreset === 'same_as_pickup') {
                  setDropoffType('home');
                  setDropoffLabel(selectedStudent ? `Wohnort ${selectedStudent.fullName}` : 'Wohnort');
                  setDropoffAddress(stuHomeAddr);
                  setDropoffLat(selectedStudent?.homeLat ?? null);
                  setDropoffLng(selectedStudent?.homeLng ?? null);
                }
                return;
              }
              if (presetVal.startsWith('student_loc:')) {
                const loc = savedLocs.find((l) => l.id === presetVal.slice('student_loc:'.length));
                if (loc) {
                  const addr = formatSavedLocationAddress(loc);
                  setPickupType(loc.isDefaultHome ? 'home' : 'custom');
                  setPickupLabel(loc.label);
                  setPickupAddress(addr);
                  setPickupLat(loc.latitude);
                  setPickupLng(loc.longitude);
                  if (dropoffPreset === 'same_as_pickup') {
                    setDropoffType(loc.isDefaultHome ? 'home' : 'custom');
                    setDropoffLabel(loc.label);
                    setDropoffAddress(addr);
                    setDropoffLat(loc.latitude);
                    setDropoffLng(loc.longitude);
                  }
                }
                return;
              }
              if (presetVal.startsWith('branch:')) {
                const b = workspace?.branches.find((x) => x.id === presetVal.slice('branch:'.length));
                if (b) {
                  const addr = formatSavedLocationAddress(b);
                  setPickupType('branch');
                  setPickupLabel(b.name);
                  setPickupAddress(addr);
                  setPickupLat(b.lat);
                  setPickupLng(b.lng);
                  if (dropoffPreset === 'same_as_pickup') {
                    setDropoffType('branch');
                    setDropoffLabel(b.name);
                    setDropoffAddress(addr);
                    setDropoffLat(b.lat);
                    setDropoffLng(b.lng);
                  }
                }
                return;
              }
              if (presetVal.startsWith('special:')) {
                const sl = activeSpecials.find((x) => x.id === presetVal.slice('special:'.length));
                if (sl) {
                  const addr = formatSavedLocationAddress(sl);
                  setPickupType('meeting_point');
                  setPickupLabel(sl.label);
                  setPickupAddress(addr);
                  setPickupLat(sl.latitude);
                  setPickupLng(sl.longitude);
                  if (dropoffPreset === 'same_as_pickup') {
                    setDropoffType('meeting_point');
                    setDropoffLabel(sl.label);
                    setDropoffAddress(addr);
                    setDropoffLat(sl.latitude);
                    setDropoffLng(sl.longitude);
                  }
                }
              }
            };

            const applyDropoffPreset = (presetVal: string) => {
              setDropoffPreset(presetVal);
              if (presetVal === 'same_as_pickup') {
                setDropoffType(pickupType);
                setDropoffLabel(pickupLabel);
                setDropoffAddress(pickupAddress);
                setDropoffLat(pickupLat);
                setDropoffLng(pickupLng);
                return;
              }
              if (presetVal === 'home') {
                setDropoffType('home');
                setDropoffLabel(selectedStudent ? `Wohnort ${selectedStudent.fullName}` : 'Wohnort');
                setDropoffAddress(stuHomeAddr);
                setDropoffLat(selectedStudent?.homeLat ?? null);
                setDropoffLng(selectedStudent?.homeLng ?? null);
                return;
              }
              if (presetVal.startsWith('student_loc:')) {
                const loc = savedLocs.find((l) => l.id === presetVal.slice('student_loc:'.length));
                if (loc) {
                  setDropoffType(loc.isDefaultHome ? 'home' : 'custom');
                  setDropoffLabel(loc.label);
                  setDropoffAddress(formatSavedLocationAddress(loc));
                  setDropoffLat(loc.latitude);
                  setDropoffLng(loc.longitude);
                }
                return;
              }
              if (presetVal.startsWith('branch:')) {
                const b = workspace?.branches.find((x) => x.id === presetVal.slice('branch:'.length));
                if (b) {
                  setDropoffType('branch');
                  setDropoffLabel(b.name);
                  setDropoffAddress(formatSavedLocationAddress(b));
                  setDropoffLat(b.lat);
                  setDropoffLng(b.lng);
                }
                return;
              }
              if (presetVal.startsWith('special:')) {
                const sl = activeSpecials.find((x) => x.id === presetVal.slice('special:'.length));
                if (sl) {
                  setDropoffType('meeting_point');
                  setDropoffLabel(sl.label);
                  setDropoffAddress(formatSavedLocationAddress(sl));
                  setDropoffLat(sl.latitude);
                  setDropoffLng(sl.longitude);
                }
              }
            };

            const applyFromMatchingSlot = () => {
              if (!matchingSlot || !selectedStudent || !workspace) return;
              const resolved = resolveSlotLocationsForDisplay(matchingSlot, {
                homeAddress: stuHomeAddr,
                homeCoords:
                  selectedStudent.homeLat != null && selectedStudent.homeLng != null
                    ? { lat: selectedStudent.homeLat, lng: selectedStudent.homeLng }
                    : null,
                savedLocations: savedLocs,
                branches: workspace.branches,
                specialLocations: workspace.specialLocations ?? [],
              });
              const pType: LessonLocationType =
                matchingSlot.pickupLocationType === 'branch'
                  ? 'branch'
                  : matchingSlot.pickupLocationType === 'special_location'
                    ? 'meeting_point'
                    : matchingSlot.pickupLocationType === 'custom_adhoc'
                      ? 'custom'
                      : 'home';
              setPickupPreset('manual');
              setPickupType(pType);
              setPickupLabel(resolved.pickupLabel);
              setPickupAddress(resolved.pickupAddress);
              setPickupLat(resolved.pickupCoords?.lat ?? null);
              setPickupLng(resolved.pickupCoords?.lng ?? null);

              if (!resolved.isFlexibleDropoff) {
                const dType: LessonLocationType =
                  matchingSlot.dropoffLocationType === 'same_as_pickup' || !matchingSlot.dropoffLocationType
                    ? pType
                    : matchingSlot.dropoffLocationType === 'branch'
                      ? 'branch'
                      : matchingSlot.dropoffLocationType === 'special_location'
                        ? 'meeting_point'
                        : matchingSlot.dropoffLocationType === 'custom_adhoc'
                          ? 'custom'
                          : 'home';
                setDropoffPreset('manual');
                setDropoffType(dType);
                setDropoffLabel(resolved.dropoffLabel);
                setDropoffAddress(resolved.dropoffAddress);
                setDropoffLat(resolved.dropoffCoords?.lat ?? null);
                setDropoffLng(resolved.dropoffCoords?.lng ?? null);
              }
              pushToast('success', 'Abhol- und Zielort aus Zeitfenster übernommen.');
            };

            // Live neighbor transfer preview on selected date
            const cStartMin = timeToMinutes(startTime);
            const cEndMin = timeToMinutes(endTime);
            const sameDayActive = (workspace?.lessons ?? [])
              .filter(
                (l) =>
                  l.date === date &&
                  isRideActiveStatus(l.status) &&
                  (!initialLesson || l.id !== initialLesson.id),
              )
              .slice()
              .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
            const prevRide = [...sameDayActive]
              .reverse()
              .find((l) => timeToMinutes(l.endTime) <= cStartMin);
            const nextRide = sameDayActive.find((l) => timeToMinutes(l.startTime) >= cEndMin);
            const prevTransferMin =
              prevRide?.dropoffLat != null &&
              prevRide?.dropoffLng != null &&
              pickupLat != null &&
              pickupLng != null
                ? estimateHaversineMinutes(
                    { lat: prevRide.dropoffLat, lng: prevRide.dropoffLng },
                    { lat: pickupLat, lng: pickupLng },
                  )
                : null;
            const nextTransferMin =
              nextRide?.pickupLat != null &&
              nextRide?.pickupLng != null &&
              dropoffLat != null &&
              dropoffLng != null
                ? estimateHaversineMinutes(
                    { lat: dropoffLat, lng: dropoffLng },
                    { lat: nextRide.pickupLat, lng: nextRide.pickupLng },
                  )
                : null;
            const prevGapMin = prevRide ? cStartMin - timeToMinutes(prevRide.endTime) : null;
            const nextGapMin = nextRide ? timeToMinutes(nextRide.startTime) - cEndMin : null;

            return (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Route className="h-3.5 w-3.5 text-teal-700" />
                    <span>{tr('Abhol- & Zielort')}</span>
                  </span>
                  {matchingSlot && (
                    <button
                      type="button"
                      onClick={applyFromMatchingSlot}
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      <Navigation className="h-3 w-3" />
                      <span>{tr('Aus passendem Zeitfenster übernehmen')}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {tr('Abholort')}</label>
                    <select
                      value={pickupPreset}
                      onChange={(e) => applyPickupPreset(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                    >
                      <option value="home">{tr('Wohnort Fahrschüler')}</option>
                      {savedLocs.length > 0 && (
                        <optgroup label={tr('Gespeicherte Schüler-Orte')}>
                          {savedLocs.map((loc) => (
                            <option key={loc.id} value={`student_loc:${loc.id}`}>
                              {loc.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {(workspace?.branches.length ?? 0) > 0 && (
                        <optgroup label={tr('Filialen')}>
                          {workspace?.branches.map((b) => (
                            <option key={b.id} value={`branch:${b.id}`}>
                              {tr('Filiale:')}{' '}{b.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {activeSpecials.length > 0 && (
                        <optgroup label={tr('Sonder-Treffpunkte')}>
                          {activeSpecials.map((sl) => (
                            <option key={sl.id} value={`special:${sl.id}`}>
                              {tr('Treffpunkt:')}{' '}{sl.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="manual">{tr('Manuell / Typ wählen…')}</option>
                    </select>

                    {pickupPreset === 'manual' && (
                      <div className="mt-1.5 space-y-1.5">
                        <select
                          value={pickupType}
                          onChange={(e) => {
                            setPickupType(e.target.value as LessonLocationType);
                            setPickupLat(null);
                            setPickupLng(null);
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="home">{tr('Wohnort Fahrschüler')}</option>
                          <option value="branch">{tr('Fahrschul-Filiale')}</option>
                          <option value="meeting_point">{tr('Treffpunkt (Anhänger / Zweirad / Sonderort)')}</option>
                          <option value="custom">{tr('Abweichende Adresse')}</option>
                        </select>
                        {(pickupType === 'custom' || pickupType === 'meeting_point') && (
                          <input
                            type="text"
                            placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                            value={pickupAddress}
                            onChange={(e) => {
                              setPickupAddress(e.target.value);
                              setPickupLat(null);
                              setPickupLng(null);
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </div>
                    )}
                    {pickupAddress && pickupPreset !== 'manual' && (
                      <p className="mt-1 truncate text-[11px] text-slate-500">{pickupAddress}</p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {tr('Zielort')}</label>
                    <select
                      value={dropoffPreset}
                      onChange={(e) => applyDropoffPreset(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                    >
                      <option value="same_as_pickup">{tr('Wie Abholort')}</option>
                      <option value="home">{tr('Wohnort Fahrschüler')}</option>
                      {savedLocs.length > 0 && (
                        <optgroup label={tr('Gespeicherte Schüler-Orte')}>
                          {savedLocs.map((loc) => (
                            <option key={loc.id} value={`student_loc:${loc.id}`}>
                              {loc.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {(workspace?.branches.length ?? 0) > 0 && (
                        <optgroup label={tr('Filialen')}>
                          {workspace?.branches.map((b) => (
                            <option key={b.id} value={`branch:${b.id}`}>
                              {tr('Filiale:')}{' '}{b.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {activeSpecials.length > 0 && (
                        <optgroup label={tr('Sonder-Treffpunkte')}>
                          {activeSpecials.map((sl) => (
                            <option key={sl.id} value={`special:${sl.id}`}>
                              {tr('Treffpunkt:')}{' '}{sl.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="manual">{tr('Manuell / Typ wählen…')}</option>
                    </select>

                    {dropoffPreset === 'manual' && (
                      <div className="mt-1.5 space-y-1.5">
                        <select
                          value={dropoffType}
                          onChange={(e) => {
                            setDropoffType(e.target.value as LessonLocationType);
                            setDropoffLat(null);
                            setDropoffLng(null);
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="home">{tr('Wohnort Fahrschüler')}</option>
                          <option value="branch">{tr('Fahrschul-Filiale')}</option>
                          <option value="meeting_point">{tr('Treffpunkt (Anhänger / Zweirad / Sonderort)')}</option>
                          <option value="custom">{tr('Abweichende Adresse')}</option>
                        </select>
                        {(dropoffType === 'custom' || dropoffType === 'meeting_point') && (
                          <input
                            type="text"
                            placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                            value={dropoffAddress}
                            onChange={(e) => {
                              setDropoffAddress(e.target.value);
                              setDropoffLat(null);
                              setDropoffLng(null);
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </div>
                    )}
                    {dropoffAddress && dropoffPreset !== 'manual' && (
                      <p className="mt-1 truncate text-[11px] text-slate-500">{dropoffAddress}</p>
                    )}
                  </div>
                </div>

                {(prevTransferMin !== null ||
                  nextTransferMin !== null ||
                  isOneWayRide({
                    pickupLabel,
                    pickupAddress,
                    dropoffLabel,
                    dropoffAddress,
                  })) && (
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    {prevTransferMin !== null && prevGapMin !== null && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          prevTransferMin > prevGapMin
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-200/80 text-slate-700'
                        }`}
                      >
                        {tr('Anfahrt von vorherigem Termin (')}{prevRide?.endTime}): ~{prevTransferMin}{' '}
                        {tr('Min. (Lücke')}{' '}{prevGapMin} {tr('Min.)')}</span>
                    )}
                    {nextTransferMin !== null && nextGapMin !== null && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          nextTransferMin > nextGapMin
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-200/80 text-slate-700'
                        }`}
                      >
                        {tr('Weg zum nächsten Termin (')}{nextRide?.startTime}): ~{nextTransferMin}{' '}
                        {tr('Min. (Lücke')}{' '}{nextGapMin} {tr('Min.)')}</span>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setAccordionDetailsOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-3 bg-slate-50/75 px-3.5 py-2.5 text-start hover:bg-slate-100/70"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-800">
                {tr('Thema, Notizen, Status & Kompetenz-Ampel')}</div>
              <div className="truncate text-[11px] text-slate-500">
                {status === 'confirmed'
                  ? tr('Bestätigt')
                  : status === 'locked'
                    ? 'Fixiert'
                    : status === 'completed'
                      ? 'Absolviert'
                      : status}{' '}
                · {lessonTopic.trim() ? lessonTopic.trim() : tr('Ohne Thema')}
                {internalNotes.trim() ? tr('· Notiz hinterlegt') : ''}
              </div>
            </div>
            {accordionDetailsOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
            )}
          </button>

          {accordionDetailsOpen && (
            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 p-3.5 sm:grid-cols-2">

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Status')}</label>
            <select
              disabled={isSigned}
              value={status}
              onChange={(e) => setStatus(e.target.value as LessonStatus)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="confirmed">{tr('Bestätigt')}</option>
              <option value="locked">{tr('Fixiert (gesperrt für KI)')}</option>
              <option value="completed">{tr('Absolviert / wahrgenommen (zählt auf Konto)')}</option>
              <option value="draft">{tr('KI-Entwurf')}</option>
              <option value="cancelled">{tr('Abgesagt (kostenfrei · blockiert nichts)')}</option>
              <option value="cancelled_by_student">
                {tr('Vom Schüler abgesagt (kostenfrei · blockiert nichts)')}</option>
              <option value="cancelled_by_school">
                {tr('Fahrschulseitig abgesagt / Ausfall (kostenfrei)')}</option>
              <option value="cancelled_billable">
                {tr('Kostenpflichtig abgesagt (Abrechnung · blockiert nichts)')}</option>
              <option value="cancelled_free">
                {tr('Kostenfrei storniert (Slot übernommen · blockiert nichts)')}</option>
              <option value="no_show">{tr('Nicht erschienen (blockiert nichts)')}</option>
            </select>
            {(status === 'completed' || status === 'cancelled_billable') && (
              <p className="mt-1 text-[11px] text-teal-800">
                {tr('Erscheint automatisch im Abrechnungs-Abgleich (Status:')}{' '}
                <strong>
                  {tr(BILLING_SYNC_STATUS_LABELS[initialLesson?.billingSyncStatus ?? 'pending'])}
                </strong>
                ).
              </p>
            )}
            {status === 'completed' && selectedStudent && (
              <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50/75 p-2.5 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-700">
                  {tr('Schnell-Check Kompetenz-Ampel (optional):')}</div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {(workspace.school?.competencyAreas?.length
                    ? workspace.school.competencyAreas
                    : DEFAULT_COMPETENCY_AREAS
                  ).map((area) => {
                    const existing =
                      selectedStudent.competencyChecks?.find((c) => c.competencyKey === area.key)
                        ?.status ?? 'red';
                    const activeStatus = competencyDraft[area.key] ?? existing;
                    return (
                      <div
                        key={area.key}
                        className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                      >
                        <span className="truncate text-slate-800" title={area.label}>
                          {area.label}
                        </span>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {(['red', 'yellow', 'green'] as CompetencyStatus[]).map((st) => {
                            const meta = COMPETENCY_STATUS_META[st];
                            const isSelected = activeStatus === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() =>
                                  setCompetencyDraft((prev) => ({
                                    ...prev,
                                    [area.key]: st,
                                  }))
                                }
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isSelected
                                    ? meta.activeButtonClass
                                    : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                                }`}
                              >
                                {meta.shortLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Planungs- / KI-Hinweis (intern)')}</label>
            <input
              type="text"
              value={aiNote}
              onChange={(e) => setAiNote(e.target.value)}
              placeholder={tr('Optionaler Ablauf-Hinweis')}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            {isSigned ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                <div className="mb-1 flex items-center gap-1.5 font-semibold text-emerald-900">
                  <Lock className="h-3.5 w-3.5 text-emerald-700" />
                  <span>{tr('Thema der Fahrstunde (durch Schüler-Quittung gesperrt)')}</span>
                </div>
                <p className="text-slate-800">{lessonTopic.trim() || 'Kein Thema hinterlegt'}</p>
              </div>
            ) : (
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
            )}
          </div>

          <div className="sm:col-span-2 rounded-xl border border-amber-200/80 bg-amber-50/35 p-3">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Lock className="h-3.5 w-3.5 text-amber-700" />
                <span>{tr('Interne Notiz (nur für Fahrschule)')}</span>
              </label>
              <span className="rounded-full border border-amber-300 bg-amber-100/90 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                {tr('Nur intern – nicht für Schüler sichtbar')}</span>
            </div>
            <textarea
              rows={2}
              maxLength={1500}
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
              placeholder={tr('Interne Notizen zu Lernstand, Manöver-Schwerpunkt oder Prüfreife (niemals im Schüler-Portal)')}
              className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
            />
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-snug text-slate-500">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>{GDPR_ART9_NOTE_HINT}</span>
            </p>
          </div>
            </div>
          )}
        </section>

        {examMilestoneWarnings.length > 0 && (
          <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>{tr('Hinweis zur Prüfungsreife (nicht blockierend)')}</span>
            </div>
            {examMilestoneWarnings.map((w) => (
              <p key={w.code} className="text-[11px]">
                • {w.message}
              </p>
            ))}
          </div>
        )}

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setAccordionSeriesOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-3 bg-slate-50/75 px-3.5 py-2.5 text-start hover:bg-slate-100/70"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-800">
                {tr('Serientermin, Entwurfsmodus & Benachrichtigung')}</div>
              <div className="truncate text-[11px] text-slate-500">
                {saveAsDraft ? tr('Entwurf (intern)') : tr('Veröffentlicht')}
                {seriesEnabled ? tr('· Serie ({{v0}} Termine)', { v0: selectedSeriesDates.length }) : ''}
                {!saveAsDraft && sendCreationEmail ? tr('· E-Mail an Schüler') : ''}
              </div>
            </div>
            {accordionSeriesOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
            )}
          </button>

          {accordionSeriesOpen && (
            <div className="space-y-3 border-t border-slate-100 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-2.5 text-xs">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-amber-950">
                  <input
                    type="checkbox"
                    disabled={isSigned}
                    checked={saveAsDraft}
                    onChange={(e) => {
                      setSaveAsDraft(e.target.checked);
                      if (e.target.checked) setSendCreationEmail(false);
                    }}
                    className="h-4 w-4 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                  />
                  <span>{tr('Als Entwurf speichern (noch unsichtbar für Schüler & Kalender-Feed)')}</span>
                </label>
                {initialLesson?.buddyHandoverFirstName && (
                  <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-semibold text-violet-900 ring-1 ring-violet-200">
                    {tr('🤝 Übergabe mit')}{' '}{initialLesson.buddyHandoverFirstName}
                  </span>
                )}
              </div>

        {!initialLesson && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/55 p-3 text-xs">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={seriesEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setSeriesEnabled(next);
                  if (next && status === 'confirmed') {
                    setStatus('locked');
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-indigo-400 text-indigo-700 focus:ring-indigo-500"
              />
              <span>
                <strong className="flex items-center gap-1.5 text-slate-900">
                  <Repeat className="h-3.5 w-3.5 text-indigo-700" />
                  <span>{tr('Als wöchentlichen Serientermin anlegen')}</span>
                </strong>
                <span className="text-slate-600">
                  {tr('Plant bis zu')}{' '}{MAX_SERIES_OCCURRENCES} {tr('feste Stamm-Termine im gleichen Zeitslot (standardmäßig fixiert für den KI-Planer).')}</span>
              </span>
            </label>

            {seriesEnabled && (
              <div className="mt-3 space-y-3 border-t border-indigo-200/80 pt-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {tr('Rhythmus')}</label>
                    <select
                      value={seriesIntervalWeeks}
                      onChange={(e) =>
                        setSeriesIntervalWeeks(Number(e.target.value) === 2 ? 2 : 1)
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value={1}>{tr(SERIES_INTERVAL_LABELS[1])}</option>
                      <option value={2}>{tr(SERIES_INTERVAL_LABELS[2])}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {tr('Laufzeit')}</label>
                    <select
                      value={seriesEndMode}
                      onChange={(e) =>
                        setSeriesEndMode(e.target.value === 'until' ? 'until' : 'count')
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="count">{tr('Anzahl Termine (1–12)')}</option>
                      <option value="until">{tr('Enddatum festlegen')}</option>
                    </select>
                  </div>
                  <div>
                    {seriesEndMode === 'count' ? (
                      <>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                          {tr('Anzahl (')}{plannedSeriesDates.length} {tr('Termine)')}</label>
                        <div className="flex items-center gap-1">
                          {[4, 6, 8, 12].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setSeriesCount(n)}
                              className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                                seriesCount === n
                                  ? 'border-indigo-600 bg-indigo-700 text-white'
                                  : 'border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {n}×
                            </button>
                          ))}
                          <input
                            type="number"
                            min={1}
                            max={MAX_SERIES_OCCURRENCES}
                            value={seriesCount}
                            onChange={(e) =>
                              setSeriesCount(
                                Math.max(
                                  1,
                                  Math.min(MAX_SERIES_OCCURRENCES, Number(e.target.value) || 1),
                                ),
                              )
                            }
                            className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                          {tr('Enddatum (max.')}{' '}{MAX_SERIES_OCCURRENCES})
                        </label>
                        <input
                          type="date"
                          value={seriesUntilDate}
                          min={date}
                          onChange={(e) => setSeriesUntilDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                        />
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {tr('Wochentage (Mehrfachauswahl möglich)')}</span>
                    <div className="flex flex-wrap gap-1">
                      {SERIES_WEEKDAY_PILLS.map((wd) => {
                        const active = seriesWeekdays.includes(wd.num);
                        return (
                          <button
                            key={wd.num}
                            type="button"
                            onClick={() => toggleSeriesWeekday(wd.num)}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              active
                                ? 'border-indigo-600 bg-indigo-700 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {wd.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-600">
                    {tr('Vorgeschlagene Daten:')}{' '}{plannedSeriesDates.map(formatDateDe).join(', ') || '—'}
                  </span>
                  <button
                    type="button"
                    disabled={seriesLoadingPreview || !studentId}
                    onClick={() => void handleLoadSeriesPreview()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {seriesLoadingPreview ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>{tr('Termine & Konflikte prüfen')}</span>
                  </button>
                </div>

                {seriesPreview && (
                  <div className="space-y-2 rounded-lg border border-indigo-200 bg-white p-2.5">
                    <div className="font-semibold text-slate-900">
                      {seriesPreview.summaryText} {tr('· Ausgewählt:')}{' '}{selectedSeriesDates.length}
                    </div>
                    <div className="max-h-64 space-y-1.5 overflow-y-auto">
                      {seriesPreview.occurrences.map((occ) => {
                        const origKey = occ.originalDate ?? occ.date;
                        const checked = selectedSeriesDates.includes(origKey);
                        const isEditing = editingSeriesOrigDate === origKey;
                        return (
                          <div
                            key={origKey}
                            className={`rounded-lg border px-2.5 py-1.5 ${
                              occ.hasConflict
                                ? 'border-amber-300 bg-amber-50/70'
                                : 'border-emerald-200 bg-emerald-50/50'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <label className="flex flex-1 cursor-pointer items-start gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSeriesDate(origKey)}
                                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-indigo-700"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                                    <span>
                                      {formatDateDe(occ.date)} · {occ.startTime}–{occ.endTime}
                                    </span>
                                    {occ.isAdjusted && (
                                      <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                                        {tr('Angepasst (statt')}{' '}{formatDateDe(origKey)})
                                      </span>
                                    )}
                                    {occ.holidayName && (
                                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                                        {tr('Feiertag:')}{' '}{occ.holidayName}
                                      </span>
                                    )}
                                    {occ.preferenceMatch === 'preferred' && (
                                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                        {tr('Wunschzeit')}</span>
                                    )}
                                    {occ.preferenceMatch === 'blocked' && (
                                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                                        {tr('Gesperrt')}</span>
                                    )}
                                  </div>
                                  {occ.conflicts.length > 0 && (
                                    <div className="text-[11px] text-amber-900">
                                      {tr('Konflikt:')}{' '}{occ.conflicts.join(' · ')}
                                    </div>
                                  )}
                                  {occ.warnings.length > 0 && (
                                    <div className="text-[11px] text-slate-600">
                                      {tr('Hinweis:')}{' '}{occ.warnings.join(' · ')}
                                    </div>
                                  )}
                                </div>
                              </label>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => startEditSeriesOccurrence(occ)}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  {tr('Anpassen')}</button>
                                {occ.isAdjusted && (
                                  <button
                                    type="button"
                                    onClick={() => resetSeriesOccurrenceOverride(origKey)}
                                    className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800 hover:bg-indigo-100"
                                  >
                                    {tr('Zurücksetzen')}</button>
                                )}
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    occ.hasConflict
                                      ? 'bg-amber-200 text-amber-950'
                                      : 'bg-emerald-200 text-emerald-950'
                                  }`}
                                >
                                  {occ.hasConflict ? tr('Konflikt') : tr('Frei')}
                                </span>
                              </div>
                            </div>

                            {isEditing && (
                              <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-slate-200/80 pt-2">
                                <div>
                                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                                    {tr('Ausweichdatum')}</label>
                                  <input
                                    type="date"
                                    value={overrideDraftDate}
                                    onChange={(e) => setOverrideDraftDate(e.target.value)}
                                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                                    {tr('Start')}</label>
                                  <input
                                    type="time"
                                    value={overrideDraftStart}
                                    onChange={(e) => setOverrideDraftStart(e.target.value)}
                                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                                    {tr('Ende')}</label>
                                  <input
                                    type="time"
                                    value={overrideDraftEnd}
                                    onChange={(e) => setOverrideDraftEnd(e.target.value)}
                                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                  />
                                </div>
                                <button
                                  type="button"
                                  disabled={seriesLoadingPreview}
                                  onClick={applySeriesOccurrenceOverride}
                                  className="rounded-lg bg-indigo-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                                >
                                  {tr('Übernehmen & neu prüfen')}</button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSeriesOrigDate(null)}
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  {tr('Abbrechen')}</button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!initialLesson && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
            <label
              className={`flex items-start gap-2.5 text-xs ${
                canSendCreationEmail && !saveAsDraft
                  ? 'cursor-pointer'
                  : 'cursor-not-allowed opacity-70'
              }`}
            >
              <input
                type="checkbox"
                disabled={!canSendCreationEmail || saveAsDraft}
                checked={!saveAsDraft && canSendCreationEmail && sendCreationEmail}
                onChange={(e) => setSendCreationEmail(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 disabled:opacity-50"
              />
              <span>
                <strong className="block text-slate-900">
                  {tr('Termin-E-Mail inkl. Kalenderdatei (.ics) sofort an Fahrschüler senden')}</strong>
                <span className="text-slate-600">
                  {status !== 'confirmed' && status !== 'locked'
                    ? tr('Hinweis: Nur bestätigte oder fixierte künftige Termine lösen eine Termin-E-Mail aus.')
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
            </div>
          )}
        </section>

        {nightDarknessWarning && (
          <div className="sm:col-span-2 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
            <Moon className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <div className="font-semibold">
                {tr('Dunkelheits-Hinweis (Nachtfahrt · nicht blockierend)')}</div>
              <p className="mt-0.5 text-[11px]">{nightDarknessWarning.warningMessage}</p>
            </div>
          </div>
        )}

        {liveFahrlgStatus && date && (
          <div
            className={`space-y-1.5 rounded-xl border p-3 text-xs ${
              liveFahrlgStatus.limitExceeded
                ? 'border-rose-300 bg-rose-50 text-rose-950'
                : liveFahrlgStatus.trafficLight === 'warning' || liveFahrlgStatus.breakViolation
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
              <span>
                {tr('§ 28 FahrlG-Tagesvorschau (')}{formatDateDe(date)}):{' '}
                {liveFahrlgStatus.practicalMinutes} / {liveFahrlgStatus.maxDailyPracticalMinutes} {tr('Min. (')}{' '}{liveFahrlgStatus.practicalUnits} {tr('EH)')}</span>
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
                {tr('Speichern gesperrt: Tageslimit gemäß schulweiter FahrlG-Regel (strict_block) überschritten.')}</p>
            )}
            {needsFahrlgOverrideCheckbox && (
              <label className="mt-1 flex items-start gap-2 rounded-lg border border-amber-300 bg-white/80 p-2 font-medium text-amber-950">
                <input
                  type="checkbox"
                  checked={confirmFahrlgOverride}
                  onChange={(e) => setConfirmFahrlgOverride(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                />
                <span>
                  {tr('Trotz FahrlG-Warnung speichern und Compliance-Hinweis ausdrücklich bestätigen (wird im Audit-Protokoll vermerkt).')}</span>
              </label>
            )}
          </div>
        )}

        {b197ErrorDetails && category === 'practical_exam' && (
          <div className="space-y-2 rounded-xl border border-indigo-300 bg-indigo-50 p-3 text-xs text-indigo-950">
            <div className="flex items-center gap-1.5 font-bold">
              <ShieldAlert className="h-4 w-4 shrink-0 text-indigo-700" />
              <span>{tr('B197-Prüfungsanmelde-Wächter (§ 17a FeV)')}</span>
            </div>
            <p>
              {tr('Für')}{' '}<strong>{b197ErrorDetails.studentName}</strong> {tr('fehlen noch Voraussetzungen:')}{' '}
              {b197ErrorDetails.missingManualMinutes > 0 && (
                <span>
                  <strong>
                    {b197ErrorDetails.missingManualMinutes} {tr('Min. (')}{' '}{b197ErrorDetails.missingManualUnits} {tr('Einheiten)')}</strong>{' '}
                  {tr('Schaltwagenpraxis')}</span>
              )}
              {b197ErrorDetails.missingManualMinutes > 0 &&
                b197ErrorDetails.missingTestDrive &&
                ' sowie '}
              {b197ErrorDetails.missingTestDrive && (
                <span>{tr('die quittierte 15-Min.-Testfahrt')}</span>
              )}
              .
            </p>
            {b197ErrorDetails.canOverrideWithConfirmation ? (
              <div className="space-y-2 rounded-lg border border-amber-300 bg-white/90 p-2.5 text-amber-950">
                <label className="flex items-start gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={confirmB197Override}
                    onChange={(e) => setConfirmB197Override(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                  />
                  <span>
                    {tr('Prüfungstermin trotzdem anlegen (z. B. fehlende Schaltstunden sind bis zum Prüfungstag fest eingeplant) und im Audit-Log dokumentieren')}</span>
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
                {tr('Buchung blockiert: Der schulweite B197-Wächter (strict_block) erlaubt die Prüfungsbuchung erst nach vollständigem B197-Nachweis.')}</p>
            )}
          </div>
        )}

        {(liveConflicts.length > 0 || saveError) && (
          <div className="space-y-1.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
              <span>{tr('Konflikt erkannt')}</span>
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
                <span className="text-xs font-semibold text-rose-700">{tr('Wirklich löschen?')}</span>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  {tr('Ja, endgültig löschen')}</button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  {tr('Abbrechen')}</button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isSigned}
                onClick={() => setConfirmDelete(true)}
                title={
                  isSigned
                    ? tr('Quittierte Stunden können nicht gelöscht werden (Unterschrift zuerst zurücksetzen)')
                    : tr('Termin endgültig löschen')
                }
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{tr('Endgültig löschen')}</span>
              </button>
            )
          ) : (
            <span />
          )}
          <div className="flex flex-wrap gap-2">
            {initialLesson?.isPublished === false && (
              <button
                type="button"
                disabled={saving || publishingDraft}
                onClick={async () => {
                  if (!initialLesson) return;
                  setPublishingDraft(true);
                  try {
                    const res = await publishRides({ rideIds: [initialLesson.id] });
                    pushToast(
                      'success',
                      res.notificationsQueued > 0
                        ? 'Entwurf freigegeben und Schüler benachrichtigt.'
                        : 'Entwurf für Schüler freigegeben.',
                    );
                    onClose();
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error ? err.message : 'Freigabe fehlgeschlagen.',
                    );
                  } finally {
                    setPublishingDraft(false);
                  }
                }}
                className="rounded-xl border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
              >
                {publishingDraft ? tr('Gebe frei…') : tr('Jetzt freigeben')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              {tr('Abbrechen')}</button>
            <button
              type="submit"
              disabled={
                saving ||
                publishingDraft ||
                requiresFahrlgStrictBlock ||
                (needsFahrlgOverrideCheckbox && !confirmFahrlgOverride) ||
                (b197ErrorDetails !== null &&
                  category === 'practical_exam' &&
                  (!b197ErrorDetails.canOverrideWithConfirmation ||
                    !confirmB197Override ||
                    b197OverrideReason.trim().length < 5))
              }
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? tr('Speichere…') : tr('Speichern')}
            </button>
          </div>
        </div>
      </form>
      </div>
    </Modal>
  );
};
