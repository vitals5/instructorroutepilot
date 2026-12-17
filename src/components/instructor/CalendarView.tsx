import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BatteryCharging,
  BookOpen,
  Building2,
  CalendarDays,
  CalendarPlus,
  CalendarSync,
  CalendarX2,
  CarFront,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  Copy,
  FileText,
  GraduationCap,
  History,
  Loader2,
  Lock,
  LockOpen,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Moon,
  MoreHorizontal,
  Pencil,
  PenTool,
  Plus,
  Radar,
  Repeat,
  RotateCcw,
  Route,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  WifiOff,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  addDays,
  formatDateDe,
  formatDateShortDe,
  formatMonthYearDe,
  formatWeekdayLongDe,
  formatWeekdayShortDe,
  getIsoWeekNumber,
  getMonthGridDates,
  getWeekDates,
  minutesToTime,
  parseIsoDate,
  timeToMinutes,
  todayIso,
} from '../../domain/dateUtils';
import { isDateBlocked } from '../../domain/holidays';
import {
  calculateDarknessWindow,
  evaluateNightRideDarknessWarning,
} from '../../domain/darkness';
import { isOneWayRide } from '../../domain/locationHelpers';
import { GDPR_ART9_NOTE_HINT } from '../../domain/lessonTopics';
import {
  calculateRealisticTravelTime,
  estimateCoordsDistanceTravel,
  evaluateTransitionTrafficLight,
  inferSegmentsFromDistanceDuration,
} from '../../domain/trafficProfiles';
import {
  findLatestRevertibleBatch,
  formatBatchPeriodLabel,
} from '../../domain/aiPlanningBatches';
import {
  SCHEDULE_TIME_BLOCK_BADGE_CLASSES,
  SCHEDULE_TIME_BLOCK_CATEGORY_SHORT,
  computeEffectiveBlockWindow,
  computeScheduleTimeBlockDaySummary,
  doesScheduleTimeBlockApplyToInstructor,
  findLocalRidesConflictingWithBlock,
} from '../../domain/scheduleTimeBlocks';
import { formatLessonShareText } from '../../domain/studentPortal';
import { isRideActiveStatus, RIDE_CATEGORY_SHORT_LABELS } from '../../domain/trainingRules';
import {
  VEHICLE_BLOCK_TYPE_LABELS,
  expandVehicleBlockerForDate,
  formatBlockerRangeLabel,
  getVehicleBlockBadgeClass,
} from '../../domain/vehicleBlockers';
import { computeVehicleUnavailableWindowsForDate } from '../../domain/vehicleAvailability';
import { apiSendRideDelayNotice } from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { ShieldAlert as FahrlgShieldIcon } from 'lucide-react';
import {
  evaluateInstructorDayFahrlg,
  resolveFahrlgComplianceConfig,
} from '../../domain/fahrlgCompliance';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  ExamSessionDto,
  GapFillerRequestDto,
  LessonStatus,
  PlannedRideDto,
  RecordExamResultResponse,
  ScheduleTimeBlockDto,
  StudentDto,
  VehicleBlockedPeriodDto,
  VehicleBlockType,
  VehicleDto,
} from '../../types/api';
import { CalendarFeedModal } from '../common/CalendarFeedCard';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';
import { SummaryStrip } from '../common/UiChrome';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { RouteMap } from '../map/RouteMap';
import { ExamCountdownWidget } from './ExamCountdownWidget';
import { ExamRunSheetModal } from './ExamRunSheetModal';
import { ExamSessionModal } from './ExamSessionModal';
import { GapFillerDrawer } from './GapFillerDrawer';
import { InstructorAbsenceModal } from './InstructorAbsenceModal';
import { LessonTopicPicker } from './LessonTopicPicker';
import { AiPlanRollbackModal } from './AiPlanRollbackModal';
import { ScheduleTimeBlockModal, type ScheduleTimeBlockPrefill } from './ScheduleTimeBlockModal';
import { VehicleAvailabilityModal } from './VehicleAvailabilityModal';
import { VehicleBlockerModal } from './VehicleBlockerModal';
import { SlotRequestsInboxModal } from './SlotRequestsInboxModal';
import { VehicleLiveLocationsPanel } from './VehicleLiveLocationsPanel';
import { CarModeNextRideCard } from './CarModeNextRideCard';
import { selectNextRideForCarMode } from '../../domain/uiNavigation';
import { useI18n } from '../../store/I18nContext';

export type CalendarExternalModalKey =
  | 'vehicle_locations'
  | 'ical_feed'
  | 'absence'
  | 'slot_inbox'
  | 'exam_session'
  | 'time_block'
  | 'vehicle_blocker'
  | 'rollback'
  | 'gap_filler';

interface CalendarViewProps {
  onOpenLessonModal: (
    lesson: PlannedRideDto | null,
    prefill?: { date: string; startTime: string; studentId?: string },
  ) => void;
  onOpenSignatureModal?: (lesson: PlannedRideDto) => void;
  externalOpenModal?: { modal: CalendarExternalModalKey; nonce: number } | null;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  onOpenLessonModal,
  onOpenSignatureModal,
  externalOpenModal,
}) => {
  const { tr } = useI18n();
  const { user } = useAuth();
  const {
    workspace,
    canSwitchInstructor,
    setTargetInstructorId,
    selectedDate,
    setSelectedDate,
    pendingGapFillerTarget,
    clearPendingGapFillerTarget,
    pendingOfflineSignatures,
    patchLessonDetails,
    updateLessonStatus,
    deleteLesson,
    deleteExamSession,
    recordExamResult,
    deleteVehicleBlocker,
    deleteScheduleTimeBlock,
    createTopicTemplate,
    requestStudentAvailability,
    submitLessonTrafficFeedback,
    publishRides,
    pendingSlotRequestsCount,
    lastAcceptedPlanBatch,
    dismissLastAcceptedPlanBatch,
  } = useInstructor();
  const { pushToast } = useToast();
  const [requestingAvailId, setRequestingAvailId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month' | 'map'>('day');
  const [calendarScope, setCalendarScope] = useState<'instructor' | 'school'>('instructor');
  const [busyLessonId, setBusyLessonId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PlannedRideDto | null>(null);
  const [cancelBillable, setCancelBillable] = useState(false);
  const [cancelWeatherReason, setCancelWeatherReason] = useState(false);
  const [openRadarAfterCancel, setOpenRadarAfterCancel] = useState(true);
  const [blockerModalState, setBlockerModalState] = useState<{
    isOpen: boolean;
    blocker: VehicleBlockedPeriodDto | null;
    prefillDate?: string;
    prefillBlockType?: VehicleBlockType;
  }>({ isOpen: false, blocker: null });
  const [gapFillerRequest, setGapFillerRequest] = useState<GapFillerRequestDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PlannedRideDto | null>(null);
  const [editingDetailsId, setEditingDetailsId] = useState<string | null>(null);
  const [quickTopic, setQuickTopic] = useState('');
  const [quickInternalNotes, setQuickInternalNotes] = useState('');
  const [savingDetails, setSavingDetails] = useState(false);
  const [examSessionModalState, setExamSessionModalState] = useState<{
    isOpen: boolean;
    initialDate: string;
    initialStudentId?: string | null;
  }>({ isOpen: false, initialDate: selectedDate, initialStudentId: null });
  const [runSheetSession, setRunSheetSession] = useState<ExamSessionDto | null>(null);
  const [deleteExamSessionTarget, setDeleteExamSessionTarget] =
    useState<ExamSessionDto | null>(null);
  const [busyExamRideId, setBusyExamRideId] = useState<string | null>(null);
  const [examResultFeedback, setExamResultFeedback] =
    useState<RecordExamResultResponse | null>(null);
  const [timeBlockModalState, setTimeBlockModalState] = useState<{
    isOpen: boolean;
    initialBlock: ScheduleTimeBlockDto | null;
    prefill?: ScheduleTimeBlockPrefill;
  }>({ isOpen: false, initialBlock: null });
  const [availabilityModalVehicle, setAvailabilityModalVehicle] = useState<VehicleDto | null>(null);
  const [publishingRides, setPublishingRides] = useState(false);
  const [rollbackModalState, setRollbackModalState] = useState<{
    isOpen: boolean;
    initialMode: 'preview' | 'history';
    batchId?: string | null;
  }>({ isOpen: false, initialMode: 'history' });
  const [calendarFeedModalOpen, setCalendarFeedModalOpen] = useState(false);
  const [absenceModalOpen, setAbsenceModalOpen] = useState(false);
  const [vehicleLocationsOpen, setVehicleLocationsOpen] = useState(false);
  const [slotInboxModalOpen, setSlotInboxModalOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const lastHandledExternalNonceRef = useRef<number | null>(null);
  const [trafficFeedbackOpenId, setTrafficFeedbackOpenId] = useState<string | null>(null);
  const [trafficFeedbackBusyId, setTrafficFeedbackBusyId] = useState<string | null>(null);
  const [submittedTrafficFeedbackById, setSubmittedTrafficFeedbackById] = useState<
    Record<string, number>
  >({});
  const [delayNoticeBusyId, setDelayNoticeBusyId] = useState<string | null>(null);
  const [sentDelayNoticeById, setSentDelayNoticeById] = useState<
    Record<string, { delayMinutes: number; newExpectedStartTime: string }>
  >({});

  const handleSendDelayNotice = async (lesson: PlannedRideDto, delayMinutes = 10) => {
    const studentName =
      workspace?.students.find((s) => s.id === lesson.studentId)?.fullName || 'Schüler';
    setDelayNoticeBusyId(lesson.id);
    try {
      const res = await apiSendRideDelayNotice(lesson.id, { delayMinutes });
      setSentDelayNoticeById((prev) => ({
        ...prev,
        [lesson.id]: {
          delayMinutes: res.delayMinutes,
          newExpectedStartTime: res.newExpectedStartTime,
        },
      }));
      if (res.deliveredChannels.length > 0) {
        pushToast(
          'success',
          `Verspätungs-Info (+${res.delayMinutes} Min., neu ca. ${res.newExpectedStartTime} Uhr) an ${studentName} gesendet (${res.deliveredChannels.join(', ')}).`,
        );
      } else {
        pushToast(
          'warning',
          tr('Keine aktive Push-/WhatsApp-/SMS-Verbindung für {{v0}} gefunden (Opt-In/Push prüfen).', { v0: studentName }),
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Verspätungs-Info konnte nicht gesendet werden.',
      );
    } finally {
      setDelayNoticeBusyId(null);
    }
  };

  const handleReportLessonTraffic = async (
    lesson: PlannedRideDto,
    extraMin: 10 | 15,
    windowLabel?: string | null,
  ) => {
    setTrafficFeedbackBusyId(lesson.id);
    try {
      await submitLessonTrafficFeedback(lesson.id, {
        reportedExtraMin: extraMin,
        plannedTransferMin: lesson.estimatedDeadheadMin ?? 0,
        windowLabel: windowLabel ?? null,
      });
      setSubmittedTrafficFeedbackById((p) => ({ ...p, [lesson.id]: extraMin }));
      setTrafficFeedbackOpenId(null);
      pushToast('success', tr('Stau-Feedback (+{{v0}} Min.) für die Kalibrierung gespeichert.', { v0: extraMin }));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Feedback fehlgeschlagen.');
    } finally {
      setTrafficFeedbackBusyId(null);
    }
  };

  useEffect(() => {
    if (!pendingGapFillerTarget || !workspace) return;
    setViewMode('day');
    const targetDate = pendingGapFillerTarget.date;
    if (selectedDate !== targetDate) {
      setSelectedDate(targetDate);
    }
    const pool = [...workspace.lessons, ...(workspace.schoolLessons ?? [])];
    const matchedRide = pendingGapFillerTarget.rideId
      ? pool.find((l) => l.id === pendingGapFillerTarget.rideId)
      : undefined;
    if (matchedRide) {
      setGapFillerRequest({
        cancelledRideId: matchedRide.id,
        date: matchedRide.date,
        startTime: matchedRide.startTime,
        endTime: matchedRide.endTime,
        vehicleId: matchedRide.vehicleId ?? null,
        secondaryVehicleId: matchedRide.secondaryVehicleId ?? null,
        excludedStudentId: matchedRide.studentId,
      });
    } else {
      const firstCancelledOnDay = workspace.lessons.find(
        (l) =>
          l.date === targetDate &&
          (l.status === 'cancelled_by_student' ||
            l.status === 'cancelled' ||
            l.status === 'cancelled_billable'),
      );
      if (firstCancelledOnDay) {
        setGapFillerRequest({
          cancelledRideId: firstCancelledOnDay.id,
          date: firstCancelledOnDay.date,
          startTime: firstCancelledOnDay.startTime,
          endTime: firstCancelledOnDay.endTime,
          vehicleId: firstCancelledOnDay.vehicleId ?? null,
          secondaryVehicleId: firstCancelledOnDay.secondaryVehicleId ?? null,
          excludedStudentId: firstCancelledOnDay.studentId,
        });
      } else {
        setGapFillerRequest({
          date: targetDate,
          startTime: '14:00',
          endTime: '15:30',
          vehicleId: null,
          secondaryVehicleId: null,
        });
      }
    }
    clearPendingGapFillerTarget();
    if (typeof window !== 'undefined' && window.location.hash.includes('gapFiller')) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#/calendar?date=${encodeURIComponent(targetDate)}`,
      );
    }
  }, [
    pendingGapFillerTarget,
    workspace,
    selectedDate,
    setSelectedDate,
    clearPendingGapFillerTarget,
  ]);

  const canSaveAsTemplate =
    user?.role === 'school_admin' || user?.role === 'instructor';

  const openQuickDetails = (lesson: PlannedRideDto) => {
    if (editingDetailsId === lesson.id) {
      setEditingDetailsId(null);
      return;
    }
    setEditingDetailsId(lesson.id);
    setQuickTopic(lesson.lessonTopic ?? '');
    setQuickInternalNotes(lesson.internalNotes ?? '');
  };

  const handleSaveQuickDetails = async (lessonId: string) => {
    if (savingDetails) return;
    setSavingDetails(true);
    try {
      const targetLesson = (workspace?.schoolLessons ?? workspace?.lessons ?? []).find(
        (l) => l.id === lessonId,
      );
      const isLockedBySignature =
        targetLesson?.signatureStatus === 'signed_in_car' ||
        targetLesson?.signatureStatus === 'confirmed_via_portal';
      await patchLessonDetails(
        lessonId,
        isLockedBySignature
          ? { internalNotes: quickInternalNotes.trim() || null }
          : {
              lessonTopic: quickTopic.trim() || null,
              internalNotes: quickInternalNotes.trim() || null,
            },
      );
      pushToast('success', 'Thema & interne Notiz gespeichert.');
      setEditingDetailsId(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Speichern von Thema & Notiz fehlgeschlagen.',
      );
    } finally {
      setSavingDetails(false);
    }
  };

  if (!workspace) return null;

  const handleRequestAvailability = async (stu: StudentDto) => {
    if (!stu.email?.trim()) {
      const cd = stu.examCountdown;
      const shareText = `Hallo ${stu.fullName.split(/\s+/)[0] || stu.fullName}, ${
        cd?.examDateIso
          ? `deine praktische Prüfung am ${formatDateDe(cd.examDateIso)} ist in ${cd.daysUntilExam} Tagen`
          : 'für deine weitere Fahrstundenplanung'
      }. Bitte teile mir noch weitere freie Zeitfenster mit${
        cd && cd.requiredUnitsPerWeek > 0
          ? ` (empfohlen ca. ${cd.requiredUnitsPerWeek.toFixed(1).replace('.', ',')} Std./Woche)`
          : ''
      }, damit wir alle benötigten Stunden rechtzeitig einplanen können.`;
      try {
        await navigator.clipboard?.writeText(shareText);
        pushToast(
          'info',
          tr('{{v0}} hat keine E-Mail-Adresse hinterlegt — Erinnerungstext wurde in die Zwischenablage kopiert.', { v0: stu.fullName }),
        );
      } catch {
        pushToast('warning', tr('{{v0}} hat keine E-Mail-Adresse hinterlegt.', { v0: stu.fullName }));
      }
      return;
    }

    setRequestingAvailId(stu.id);
    try {
      const res = await requestStudentAvailability(stu.id);
      pushToast('success', tr('Zeitfenster-Bitte per E-Mail an {{v0}} gesendet.', { v0: res.sentTo }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'E-Mail-Anfrage konnte nicht gesendet werden.',
      );
    } finally {
      setRequestingAvailId((cur) => (cur === stu.id ? null : cur));
    }
  };

  const hasTeamPool =
    (workspace.schoolInstructors?.length ?? 0) > 1 || canSwitchInstructor;
  const effectiveLessons =
    calendarScope === 'school' && workspace.schoolLessons
      ? workspace.schoolLessons
      : workspace.lessons;

  const dayBlock = isDateBlocked(
    selectedDate,
    workspace.workRules.federalState,
    workspace.blockedPeriods,
  );

  const fahrlgConfig = resolveFahrlgComplianceConfig(workspace.school);
  const allSchoolLessonsForCompliance = workspace.schoolLessons ?? workspace.lessons;
  const activeDayFahrlg = evaluateInstructorDayFahrlg({
    instructorId: workspace.instructorProfile.id,
    date: selectedDate,
    rides: allSchoolLessonsForCompliance,
    config: fahrlgConfig,
  });

  const stepDate = (dir: -1 | 1) => {
    if (viewMode === 'week') setSelectedDate(addDays(selectedDate, dir * 7));
    else if (viewMode === 'month') setSelectedDate(addDays(selectedDate, dir * 28));
    else setSelectedDate(addDays(selectedDate, dir));
  };

  const dayLessons = effectiveLessons
    .filter((l) => l.date === selectedDate && isRideActiveStatus(l.status))
    .slice()
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const cancelledDayLessons = effectiveLessons
    .filter((l) => l.date === selectedDate && !isRideActiveStatus(l.status))
    .slice()
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const dayExamSessions = (workspace.examSessions ?? []).filter(
    (sess) =>
      sess.examDate === selectedDate &&
      (calendarScope === 'school' || sess.instructorId === workspace.instructorProfile.id),
  );

  const dayScheduleTimeBlocks = (workspace.scheduleTimeBlocks ?? [])
    .filter(
      (tb) =>
        tb.blockDate === selectedDate &&
        (calendarScope === 'school' ||
          doesScheduleTimeBlockApplyToInstructor(tb, workspace.instructorProfile.id)),
    )
    .slice()
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const dayDutySummary = computeScheduleTimeBlockDaySummary({
    blocks: workspace.scheduleTimeBlocks ?? [],
    instructorId: workspace.instructorProfile.id,
    date: selectedDate,
  });

  const handleRecordExamOutcome = async (
    rideId: string,
    outcome: 'passed' | 'failed',
    sessionId?: string | null,
  ) => {
    if (busyExamRideId) return;
    setBusyExamRideId(rideId);
    try {
      const res = await recordExamResult(rideId, { outcome }, sessionId);
      setExamResultFeedback(res);
      if (outcome === 'passed') {
        pushToast(
          'success',
          res.futureRidesWarning.length > 0
            ? `${res.studentName} hat bestanden! Hinweis: ${res.futureRidesWarning.length} zukünftige(r) Termin(e) offen.`
            : `${res.studentName} hat bestanden! Schüler ist für künftige KI-Planungen abgeschlossen.`,
        );
      } else {
        pushToast(
          'warning',
          tr('{{v0}}: Nicht bestanden verbucht (14-Tage-Sperrfrist bis {{v1}}).', { v0: res.studentName, v1: formatDateDe(
            res.retakeEarliestDateIso || addDays(res.examDate, 14),
          ) }),
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Prüfungsergebnis konnte nicht verbucht werden.',
      );
    } finally {
      setBusyExamRideId(null);
    }
  };

  const dayVehicleBlockers = (workspace.vehicleBlockedPeriods ?? [])
    .map((blocker) => ({
      blocker,
      window: expandVehicleBlockerForDate(blocker, selectedDate),
    }))
    .filter(
      (x): x is { blocker: VehicleBlockedPeriodDto; window: { startTime: string; endTime: string } } =>
        Boolean(x.window),
    )
    .sort((a, b) => timeToMinutes(a.window.startTime) - timeToMinutes(b.window.startTime));

  const weekDates = getWeekDates(selectedDate);
  const visibleDraftStart = viewMode === 'day' ? selectedDate : weekDates[0];
  const visibleDraftEnd = viewMode === 'day' ? selectedDate : weekDates[6];
  const unpublishedVisibleRides = effectiveLessons.filter(
    (l) =>
      l.isPublished === false &&
      isRideActiveStatus(l.status) &&
      l.date >= visibleDraftStart &&
      l.date <= visibleDraftEnd &&
      (calendarScope === 'instructor' || l.instructorId === workspace.instructorProfile.id),
  );
  const unpublishedVisibleStudentCount = new Set(
    unpublishedVisibleRides.map((l) => l.studentId),
  ).size;
  const unpublishedLastBatchCount = lastAcceptedPlanBatch
    ? workspace.lessons.filter(
        (l) =>
          l.planBatchId === lastAcceptedPlanBatch.id &&
          l.isPublished === false &&
          isRideActiveStatus(l.status),
      ).length
    : 0;

  const handlePublishRidesBatch = async (
    payload: Parameters<typeof publishRides>[0],
    confirmMessage?: string,
  ) => {
    if (publishingRides) return;
    if (confirmMessage && typeof window !== 'undefined' && !window.confirm(confirmMessage)) {
      return;
    }
    setPublishingRides(true);
    try {
      const res = await publishRides(payload);
      if (res.publishedCount === 0) {
        pushToast('info', 'Alle ausgewählten Fahrstunden waren bereits freigegeben.');
      } else {
        pushToast(
          'success',
          tr('{{v0}} Fahrstunde(n) freigegeben ({{v1}} gebündelte Wochenplan-E-Mail(s), {{v2}} Einzel-E-Mail(s) eingereiht).', { v0: res.publishedCount, v1: res.bundledEmailsQueued, v2: res.singleEmailsQueued }),
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Freigabe fehlgeschlagen.',
      );
    } finally {
      setPublishingRides(false);
    }
  };
  const dayVehicleUnassignedWindows =
    calendarScope === 'school'
      ? []
      : workspace.vehicles
          .filter((v) => v.isActive && v.availabilityMode === 'scheduled_windows')
          .flatMap((v) =>
            computeVehicleUnavailableWindowsForDate({
              vehicle: v,
              rules: workspace.vehicleAvailabilityRules ?? [],
              instructorId: workspace.instructorProfile.id,
              dateIso: selectedDate,
            }).map((win) => ({ vehicle: v, window: win })),
          );
  const parsedSel = parseIsoDate(selectedDate);
  const monthGrid = getMonthGridDates(parsedSel.getFullYear(), parsedSel.getMonth());

  const openGapFillerForCancelledRide = (lesson: PlannedRideDto) => {
    setGapFillerRequest({
      cancelledRideId: lesson.id,
      date: lesson.date,
      startTime: lesson.startTime,
      endTime: lesson.endTime,
      vehicleId: lesson.vehicleId ?? null,
      secondaryVehicleId: lesson.secondaryVehicleId ?? null,
      excludedStudentId: lesson.studentId,
    });
  };

  const openGapFillerManual = (prefill?: Partial<GapFillerRequestDto>) => {
    setGapFillerRequest({
      date: prefill?.date ?? selectedDate,
      startTime: prefill?.startTime ?? '14:00',
      endTime: prefill?.endTime ?? '15:30',
      vehicleId: prefill?.vehicleId ?? null,
      secondaryVehicleId: prefill?.secondaryVehicleId ?? null,
      anchorBefore: prefill?.anchorBefore ?? null,
      anchorAfter: prefill?.anchorAfter ?? null,
    });
  };

  useEffect(() => {
    if (!toolsMenuOpen) return undefined;
    const onPointerDown = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setToolsMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [toolsMenuOpen]);

  useEffect(() => {
    if (!externalOpenModal || !workspace) return;
    if (lastHandledExternalNonceRef.current === externalOpenModal.nonce) return;
    lastHandledExternalNonceRef.current = externalOpenModal.nonce;

    switch (externalOpenModal.modal) {
      case 'vehicle_locations':
        setVehicleLocationsOpen(true);
        break;
      case 'ical_feed':
        setCalendarFeedModalOpen(true);
        break;
      case 'absence':
        setAbsenceModalOpen(true);
        break;
      case 'slot_inbox':
        setSlotInboxModalOpen(true);
        break;
      case 'exam_session':
        setExamSessionModalState({
          isOpen: true,
          initialDate: selectedDate,
          initialStudentId: null,
        });
        break;
      case 'time_block':
        setTimeBlockModalState({ isOpen: true, initialBlock: null });
        break;
      case 'vehicle_blocker':
        setBlockerModalState({
          isOpen: true,
          blocker: null,
          prefillDate: selectedDate,
        });
        break;
      case 'rollback':
        setRollbackModalState({
          isOpen: true,
          initialMode: 'history',
          batchId: null,
        });
        break;
      case 'gap_filler': {
        const openCancelled = workspace.lessons.find(
          (l) =>
            !l.filledCancelledRideId &&
            (l.status === 'cancelled_by_student' ||
              l.status === 'cancelled_billable' ||
              l.status === 'cancelled'),
        );
        if (openCancelled) {
          setViewMode('day');
          setSelectedDate(openCancelled.date);
          openGapFillerForCancelledRide(openCancelled);
        } else {
          openGapFillerManual();
        }
        break;
      }
      default:
        break;
    }
  }, [externalOpenModal, workspace, selectedDate, setSelectedDate]);

  const currentTodayIso = todayIso();
  const nowObj = new Date();
  const nowMinutes = nowObj.getHours() * 60 + nowObj.getMinutes();
  const carModeInfo =
    viewMode === 'day' && selectedDate === currentTodayIso
      ? selectNextRideForCarMode(
          workspace.lessons,
          workspace.students,
          currentTodayIso,
          nowMinutes,
        )
      : null;

  const handleStatusChange = async (
    lesson: PlannedRideDto,
    nextStatus: LessonStatus,
    note?: string | null,
  ) => {
    if (busyLessonId === lesson.id) return;
    setBusyLessonId(lesson.id);
    try {
      await updateLessonStatus(lesson.id, nextStatus, note);
      const msg =
        nextStatus === 'completed'
          ? 'Fahrt als absolviert markiert (Zähler aktualisiert).'
          : nextStatus === 'no_show'
            ? 'Termin als Nicht erschienen markiert.'
            : nextStatus === 'locked'
              ? 'Termin fixiert (für KI gesperrt).'
              : nextStatus === 'cancelled_billable'
                ? 'Als kostenpflichtige Ausfallstunde markiert (im Abrechnungs-Abgleich).'
                : nextStatus === 'cancelled'
                  ? 'Termin abgesagt.'
                : nextStatus === 'draft'
                  ? 'Als Entwurf markiert.'
                  : lesson.status === 'locked'
                    ? 'Fixierung aufgehoben.'
                    : !isRideActiveStatus(lesson.status)
                      ? 'Termin wiederhergestellt.'
                      : 'Termin bestätigt.';
      pushToast('success', msg);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Status konnte nicht aktualisiert werden.',
      );
    } finally {
      setBusyLessonId((cur) => (cur === lesson.id ? null : cur));
    }
  };

  return (
    <div className="space-y-4">
      {lastAcceptedPlanBatch &&
        lastAcceptedPlanBatch.status !== 'reverted' &&
        lastAcceptedPlanBatch.remainingRidesCount > 0 && (
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-300 bg-teal-50/90 px-4 py-3 text-xs text-teal-950 shadow-xs">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
              <div>
                <strong>{tr('KI-Plan übernommen:')}</strong> {tr('Zeitraum')}{' '}
                {formatBatchPeriodLabel(
                  lastAcceptedPlanBatch.periodStart,
                  lastAcceptedPlanBatch.periodEnd,
                )}{' '}
                mit <strong>{lastAcceptedPlanBatch.remainingRidesCount} {tr('Termin(en)')}</strong> {tr('im Kalender')}{' '}{unpublishedLastBatchCount > 0 && (
                  <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-amber-900">
                    davon {unpublishedLastBatchCount} {tr('Entwürfe noch unsichtbar')}</span>
                )}
                .
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {unpublishedLastBatchCount > 0 && (
                <button
                  type="button"
                  disabled={publishingRides}
                  onClick={() =>
                    void handlePublishRidesBatch(
                      { planBatchId: lastAcceptedPlanBatch.id },
                      `${unpublishedLastBatchCount} KI-Entwurf/-Entwürfe für Schüler freigeben und Sammel-Benachrichtigungen einreihen?`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{tr('KI-Plan jetzt freigeben (')}{unpublishedLastBatchCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setRollbackModalState({
                    isOpen: true,
                    initialMode: 'preview',
                    batchId: lastAcceptedPlanBatch.id,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-800 hover:bg-rose-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>
                  {tr('Letzten KI-Plan rückgängig machen (')}{' '}{lastAcceptedPlanBatch.remainingRidesCount} {tr('Termine)')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setRollbackModalState({
                    isOpen: true,
                    initialMode: 'history',
                    batchId: lastAcceptedPlanBatch.id,
                  })
                }
                className="inline-flex items-center gap-1 rounded-xl border border-teal-300 bg-white px-2.5 py-1.5 font-semibold text-teal-900 hover:bg-teal-100"
              >
                <History className="h-3.5 w-3.5" />
                <span>{tr('Historie')}</span>
              </button>
              <button
                type="button"
                onClick={dismissLastAcceptedPlanBatch}
                className="rounded-lg p-1 text-teal-700 hover:bg-teal-100"
                title={tr('Hinweis ausblenden')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

      {unpublishedVisibleRides.length > 0 && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-950 shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <strong>{tr('Entwurfsmodus:')}</strong>{' '}
              <strong>{unpublishedVisibleRides.length} {tr('Fahrstunde(n)')}</strong> {tr('für')}{' '}
              <strong>{unpublishedVisibleStudentCount} {tr('Schüler')}</strong> {tr('im Zeitraum')}{' '}
              {formatDateDe(visibleDraftStart)}
              {visibleDraftEnd !== visibleDraftStart ? ` – ${formatDateDe(visibleDraftEnd)}` : ''}{' '}
              {tr('sind noch nicht freigegeben (für Schüler-Portal, WebCal & E-Mails unsichtbar).')}</div>
          </div>
          <button
            type="button"
            disabled={publishingRides}
            onClick={() =>
              void handlePublishRidesBatch(
                {
                  periodStart: visibleDraftStart,
                  periodEnd: visibleDraftEnd,
                  instructorId: workspace.instructorProfile.id,
                },
                `${unpublishedVisibleRides.length} Entwurf/-Entwürfe für ${unpublishedVisibleStudentCount} Schüler jetzt freigeben und benachrichtigen?`,
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-2 font-semibold text-white shadow-xs hover:bg-amber-800 disabled:opacity-50"
          >
            {publishingRides ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            <span>
              {viewMode === 'day'
                ? tr('Tag freigeben & Schüler benachrichtigen')
                : tr('Woche freigeben & Schüler benachrichtigen')}
            </span>
          </button>
        </div>
      )}

      <div
        data-testid="calendar-sticky-date-bar"
        className="no-print sticky top-0 z-20 -mx-4 flex items-center justify-between gap-2 border-b border-slate-200/90 bg-white/95 px-4 py-2.5 shadow-xs backdrop-blur-md sm:mx-0 sm:rounded-2xl sm:border sm:px-3.5 sm:py-2.5"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => stepDate(-1)}
            aria-label={tr('Vorheriger Zeitraum')}
            title={tr('Zurück')}
            className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(todayIso())}
            className="shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:px-3"
          >
            {tr('Heute')}</button>
          <button
            type="button"
            onClick={() => stepDate(1)}
            aria-label={tr('Nächster Zeitraum')}
            title={tr('Weiter')}
            className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="relative ml-0.5 inline-flex min-w-0 items-center gap-1.5 rounded-xl px-2 py-1 text-sm font-bold text-slate-900 transition-colors hover:bg-slate-100/80 sm:ml-1">
            <CalendarDays className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
            <span className="truncate">
              {viewMode === 'month'
                ? formatMonthYearDe(parsedSel.getFullYear(), parsedSel.getMonth())
                : viewMode === 'week'
                  ? `KW ${getIsoWeekNumber(selectedDate)} (${formatDateShortDe(
                      weekDates[0],
                    )} – ${formatDateShortDe(weekDates[6])})`
                  : `${formatWeekdayLongDe(selectedDate)}, ${formatDateDe(selectedDate)}`}
            </span>
            <input
              type="date"
              aria-label={tr('Datum direkt auswählen')}
              title={tr('Datum direkt auswählen')}
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              onClick={(e) => {
                try {
                  (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
                } catch {
                  // Ignore browsers that block or do not support showPicker()
                }
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {pendingSlotRequestsCount > 0 && (
            <button
              type="button"
              onClick={() => setSlotInboxModalOpen(true)}
              className="no-print inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              title={tr('Offene Schüler-Terminwünsche verwalten')}
            >
              <CalendarPlus className="h-3.5 w-3.5 text-amber-700" />
              <span>{tr('Terminwünsche')}</span>
              <span className="rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {pendingSlotRequestsCount}
              </span>
            </button>
          )}

          {(() => {
            const latestBatch = findLatestRevertibleBatch(
              workspace.recentPlanBatches,
              workspace.instructorProfile.id,
              canSwitchInstructor,
            );
            if (!latestBatch) return null;
            return (
              <button
                type="button"
                onClick={() =>
                  setRollbackModalState({
                    isOpen: true,
                    initialMode: 'preview',
                    batchId: latestBatch.id,
                  })
                }
                className="no-print inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                title={tr('Zuletzt übernommenen KI-Plan selektiv rückgängig machen')}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{tr('KI-Plan rückgängig (')}{latestBatch.remainingRidesCount})</span>
              </button>
            );
          })()}

          <div ref={toolsMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setToolsMenuOpen((prev) => !prev)}
              aria-expanded={toolsMenuOpen}
              className="no-print inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              <MoreHorizontal className="h-3.5 w-3.5 text-slate-600" />
              <span>{tr('Werkzeuge & Aktionen')}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-500 transition-transform ${
                  toolsMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {toolsMenuOpen && (
              <div className="absolute start-0 top-full z-[1045] mt-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="p-1.5">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {tr('Planung & Termine')}</div>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setExamSessionModalState({
                        isOpen: true,
                        initialDate: selectedDate,
                        initialStudentId: null,
                      });
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-xs font-medium text-slate-800 hover:bg-indigo-50"
                  >
                    <GraduationCap className="h-4 w-4 text-indigo-600" />
                    <span>{tr('Prüfungstag (TÜV/DEKRA)')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setTimeBlockModalState({
                        isOpen: true,
                        initialBlock: null,
                        prefill: {
                          blockDate: selectedDate,
                          startTime: '18:00',
                          endTime: '19:30',
                          bufferBeforeMin: 15,
                          bufferAfterMin: 0,
                          blockCategory: 'theory_class',
                          title: 'Theorieunterricht',
                          branchId: workspace.branches[0]?.id ?? null,
                          instructorId: workspace.instructorProfile.id,
                        },
                      });
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-xs font-medium text-slate-800 hover:bg-violet-50"
                  >
                    <BookOpen className="h-4 w-4 text-violet-600" />
                    <span>{tr('Zeitblock / Theorie eintragen')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      openGapFillerManual({
                        date: selectedDate,
                        startTime: '14:00',
                        endTime: '15:30',
                      });
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-xs font-medium text-slate-800 hover:bg-teal-50"
                  >
                    <Radar className="h-4 w-4 text-teal-600" />
                    <span>{tr('Nachrücker-Radar öffnen')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setSlotInboxModalOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-medium text-slate-800 hover:bg-indigo-50"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <CalendarPlus className="h-4 w-4 text-indigo-600" />
                      <span>{tr('Terminwünsche & Slots')}</span>
                    </span>
                    {pendingSlotRequestsCount > 0 && (
                      <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {pendingSlotRequestsCount}
                      </span>
                    )}
                  </button>
                  {(workspace.recentPlanBatches?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const latestBatch = findLatestRevertibleBatch(
                          workspace.recentPlanBatches,
                          workspace.instructorProfile.id,
                          canSwitchInstructor,
                        );
                        setToolsMenuOpen(false);
                        setRollbackModalState({
                          isOpen: true,
                          initialMode: 'history',
                          batchId: latestBatch?.id ?? null,
                        });
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-xs font-medium text-slate-800 hover:bg-slate-50"
                    >
                      <History className="h-4 w-4 text-slate-600" />
                      <span>{tr('KI-Plan-Historie / Rückgängig')}</span>
                    </button>
                  )}
                </div>

                <div className="border-t border-slate-100 p-1.5">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {tr('Fuhrpark & Betrieb')}</div>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setBlockerModalState({
                        isOpen: true,
                        blocker: null,
                        prefillDate: selectedDate,
                        prefillBlockType: workspace.vehicles.some((v) => v.isElectric)
                          ? 'charging'
                          : 'maintenance',
                      });
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-xs font-medium text-slate-800 hover:bg-amber-50"
                  >
                    {workspace.vehicles.some((v) => v.isElectric) ? (
                      <BatteryCharging className="h-4 w-4 text-sky-600" />
                    ) : (
                      <Wrench className="h-4 w-4 text-amber-600" />
                    )}
                    <span>{tr('Laden / Werkstatt-Blocker')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setVehicleLocationsOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-xs font-medium text-slate-800 hover:bg-sky-50"
                  >
                    <CarFront className="h-4 w-4 text-sky-600" />
                    <span>{tr('Wo steht das Auto? (Live)')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setAbsenceModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-xs font-medium text-slate-800 hover:bg-rose-50"
                  >
                    <CalendarX2 className="h-4 w-4 text-rose-600" />
                    <span>{tr('Ausfall / Vertretung regeln')}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setCalendarFeedModalOpen(true);
                    }}
                    className="flex flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold text-teal-800 hover:bg-teal-50"
                  >
                    <CalendarSync className="h-4 w-4 text-teal-700" />
                    <span>{tr('Kalender-Abo (WebCal)')}</span>
                  </button>
                  <div onClick={() => setToolsMenuOpen(false)} className="pe-1">
                    <ContextHelpLink category="calendar" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasTeamPool && (
            <div className="flex gap-1 rounded-xl bg-indigo-50 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setCalendarScope('instructor')}
                className={`rounded-lg px-2.5 py-1 transition-colors ${
                  calendarScope === 'instructor'
                    ? 'bg-white text-indigo-900 shadow-xs'
                    : 'text-indigo-700 hover:text-indigo-900'
                }`}
              >
                {tr('Mein Plan')}</button>
              <button
                type="button"
                onClick={() => setCalendarScope('school')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors ${
                  calendarScope === 'school'
                    ? 'bg-white text-indigo-900 shadow-xs'
                    : 'text-indigo-700 hover:text-indigo-900'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>{tr('Team & Fuhrpark')}</span>
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            {(
              [
                { id: 'day', label: 'Tag & Kette' },
                { id: 'week', label: 'Woche' },
                { id: 'month', label: 'Monat' },
                { id: 'map', label: 'Karte' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition-colors ${
                  viewMode === m.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.id === 'map' && <MapIcon className="h-3.5 w-3.5" />}
                <span>{m.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {dayBlock.blocked && (viewMode === 'day' || viewMode === 'map') && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {formatDateDe(selectedDate)} {tr('ist blockiert (')}{dayBlock.label}{tr(') — reguläre Fahrstunden werden an diesem Tag gesperrt.')}</span>
        </div>
      )}

      <ExamCountdownWidget
        compact
        students={workspace.students}
        onJumpToDate={(iso) => {
          setSelectedDate(iso);
          setViewMode('day');
        }}
        onOpenExamSessionWizard={(prefill) =>
          setExamSessionModalState({
            isOpen: true,
            initialDate: prefill?.date || selectedDate,
            initialStudentId: prefill?.studentId ?? null,
          })
        }
        onRequestAvailability={handleRequestAvailability}
        requestingStudentId={requestingAvailId}
      />

      {examResultFeedback && examResultFeedback.outcome === 'failed' && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-2xs">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <div className="font-bold">
                {examResultFeedback.studentName}{tr(': Nicht bestanden – gesetzliche 14-Tage-Sperrfrist')}</div>
              <div className="mt-0.5 text-amber-900">
                {tr('Eine Wiederholungsprüfung ist frühestens ab')}{' '}
                <strong>
                  {formatDateDe(
                    examResultFeedback.retakeEarliestDateIso ||
                      addDays(examResultFeedback.examDate, 14),
                  )}
                </strong>{' '}
                {tr('zulässig. Du kannst jetzt direkt neue Übungsstunden einplanen.')}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenLessonModal(null, {
                  date: addDays(examResultFeedback.examDate, 1),
                  startTime: '09:00',
                  studentId: examResultFeedback.studentId,
                })
              }
              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{tr('Neue Übungsstunde planen')}</span>
            </button>
            <button
              type="button"
              onClick={() => setExamResultFeedback(null)}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-semibold text-amber-900"
            >
              {tr('Ausblenden')}</button>
          </div>
        </div>
      )}

      {viewMode === 'day' && (
        <div className="space-y-3">
          {carModeInfo && (
            <CarModeNextRideCard
              info={carModeInfo}
              onEditRide={(ride) => onOpenLessonModal(ride)}
              onOpenSignatureModal={(ride) =>
                onOpenSignatureModal ? onOpenSignatureModal(ride) : onOpenLessonModal(ride)
              }
            />
          )}
          {(dayLessons.length > 0 || cancelledDayLessons.length > 0 || activeDayFahrlg.practicalMinutes > 0) && (() => {
            const vehicleSwitches = dayLessons.reduce((acc, l, i) => {
              if (i === 0) return 0;
              const p = dayLessons[i - 1];
              const switched =
                p.transmission !== l.transmission ||
                (p.vehicleId && l.vehicleId && p.vehicleId !== l.vehicleId);
              return switched ? acc + 1 : acc;
            }, 0);
            const limitUnits = (activeDayFahrlg.maxDailyPracticalMinutes / 45)
              .toFixed(1)
              .replace('.0', '');
            return (
              <div className="no-print space-y-2">
                <SummaryStrip
                  items={[
                    {
                      label: 'Aktive Fahrten',
                      value: dayLessons.length,
                      hint: formatDateDe(selectedDate),
                      icon: <CalendarDays className="h-4 w-4" />,
                      tone: 'teal',
                    },
                    {
                      label: '§ 28 FahrlG Tageskonto',
                      value: `${activeDayFahrlg.practicalMinutes} / ${activeDayFahrlg.maxDailyPracticalMinutes} Min.`,
                      hint:
                        dayDutySummary.totalDutyMinutes > 0
                          ? `${activeDayFahrlg.practicalUnits} / ${limitUnits} Std. · Noch ${activeDayFahrlg.remainingMinutes} Min. frei (+ ${dayDutySummary.totalDutyMinutes} Min. Theorie / Sonstige Dienstzeit)`
                          : `${activeDayFahrlg.practicalUnits} / ${limitUnits} Std. · Noch ${activeDayFahrlg.remainingMinutes} Min. frei`,
                      icon: <Clock3 className="h-4 w-4" />,
                      tone: activeDayFahrlg.limitExceeded
                        ? 'rose'
                        : activeDayFahrlg.trafficLight === 'warning' || activeDayFahrlg.breakViolation
                          ? 'amber'
                          : 'emerald',
                    },
                    {
                      label: 'Fahrzeugwechsel & Pausen',
                      value: vehicleSwitches,
                      hint: `Qualif. Pausen (≥15m): ${activeDayFahrlg.qualifyingBreakMinutes} Min.`,
                      icon: <CarFront className="h-4 w-4" />,
                      tone: activeDayFahrlg.breakViolation
                        ? 'amber'
                        : vehicleSwitches > 0
                          ? 'amber'
                          : 'sky',
                    },
                    {
                      label: 'Absagen am Tag',
                      value: cancelledDayLessons.length,
                      hint: cancelledDayLessons.length > 0 ? 'Unten protokolliert' : 'Keine Absagen',
                      icon: <Ban className="h-4 w-4" />,
                      tone: cancelledDayLessons.length > 0 ? 'rose' : 'slate',
                    },
                  ]}
                />
                {fahrlgConfig.enforceFahrlgLimit &&
                  (activeDayFahrlg.limitExceeded ||
                    activeDayFahrlg.breakViolation ||
                    activeDayFahrlg.trafficLight === 'warning') && (
                    <div
                      className={`flex flex-wrap items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium ${
                        activeDayFahrlg.limitExceeded
                          ? 'border-rose-300 bg-rose-50 text-rose-900'
                          : 'border-amber-300 bg-amber-50 text-amber-950'
                      }`}
                    >
                      <FahrlgShieldIcon
                        className={`h-4 w-4 shrink-0 ${
                          activeDayFahrlg.limitExceeded ? 'text-rose-700' : 'text-amber-700'
                        }`}
                      />
                      <span>
                        {activeDayFahrlg.warnings.length > 0
                          ? activeDayFahrlg.warnings.join(' · ')
                          : tr('Auslastungshinweis: {{v0}} von {{v1}} Min. verplant (Gelb-Bereich ab 405 Min.).', { v0: activeDayFahrlg.practicalMinutes, v1: activeDayFahrlg.maxDailyPracticalMinutes })}
                      </span>
                    </div>
                  )}
              </div>
            );
          })()}

          {(() => {
            const firstB = workspace.branches.find((b) => b.lat != null && b.lng != null);
            const lat =
              firstB?.lat ?? workspace.instructorProfile.homeLat ?? 48.88;
            const lng =
              firstB?.lng ?? workspace.instructorProfile.homeLng ?? 12.57;
            const dayDark = calculateDarknessWindow(selectedDate, lat, lng, {
              mode: workspace.school?.nightRideRuleMode ?? 'after_civil_dusk',
              offsetMinutes: workspace.school?.nightRideOffsetMinutes ?? 0,
            });
            return (
              <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200/75 bg-indigo-50/45 px-3 py-1.5 text-[11px] text-indigo-950">
                <span className="inline-flex items-center gap-1.5">
                  <Moon className="h-3.5 w-3.5 text-indigo-700" />
                  <span>
                    <strong>{tr('Dunkelheitsfenster')}{' '}{formatDateDe(selectedDate)}:</strong> {tr('Sonnenuntergang')}{' '}
                    {dayDark.sunset} {tr('Uhr · Bürgerl. Dämmerung')}{' '}{dayDark.civilDusk} {tr('Uhr → Nachtfahrt ab')}{' '}
                    <strong>{dayDark.eveningDarkFrom} {tr('Uhr')}</strong> {tr('(morgens bis')}{' '}
                    {dayDark.morningDarkUntil} {tr('Uhr)')}</span>
                </span>
              </div>
            );
          })()}

          {dayExamSessions.length > 0 && (
            <div className="space-y-2.5">
              {dayExamSessions.map((sess) => {
                const sortedSlots = sess.slots
                  .slice()
                  .sort((a, b) => a.examStartTime.localeCompare(b.examStartTime));
                return (
                  <div
                    key={sess.id}
                    className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/75 via-white to-rose-50/45 p-4 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-indigo-100 pb-2.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-900 px-2.5 py-0.5 text-[11px] font-bold text-white">
                            <GraduationCap className="h-3.5 w-3.5" />
                            <span>{tr('TÜV/DEKRA-Prüfungstag')}</span>
                          </span>
                          <span className="text-sm font-bold text-slate-900">
                            {sess.examLocationLabel}
                          </span>
                          <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                            {sess.vehicleCode}
                            {sess.secondaryVehicleCode ? ` + ${sess.secondaryVehicleCode}` : ''}
                          </span>
                          {sess.instructorName && (
                            <span className="text-xs text-slate-600">
                              {tr('Fahrlehrer:')}{' '}<strong>{sess.instructorName}</strong>
                            </span>
                          )}
                        </div>
                        {sess.examLocationAddress && (
                          <div className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                            <MapPin className="h-3.5 w-3.5 text-indigo-700" />
                            <span>{sess.examLocationAddress}</span>
                          </div>
                        )}
                      </div>

                      <div className="no-print flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setRunSheetSession(sess)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50"
                        >
                          <ClipboardList className="h-3.5 w-3.5" />
                          <span>{tr('Laufzettel / A4')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteExamSessionTarget(sess)}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{tr('Block löschen')}</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 space-y-1.5">
                      {sortedSlots.map((slot, idx) => {
                        const isExamBusy = busyExamRideId === slot.examRideId;
                        return (
                          <div
                            key={slot.examRideId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[10.5px] font-bold text-white">
                                {idx + 1}
                              </span>
                              <span className="font-bold text-slate-900">{slot.studentName}</span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-700">
                                {tr('Kl.')}{' '}{slot.licenseClass}
                              </span>
                              {slot.warmUpStartTime && slot.warmUpEndTime && (
                                <span className="rounded-md bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-900 ring-1 ring-teal-200">
                                  {tr('Aufwärmen')}{' '}{slot.warmUpStartTime}–{slot.warmUpEndTime}
                                </span>
                              )}
                              <span className="rounded-md bg-rose-50 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-900 ring-1 ring-rose-200">
                                {tr('Prüfung')}{' '}{slot.examStartTime}–{slot.examEndTime}
                              </span>
                              {slot.practicalExamStatus === 'passed' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                                  <CheckCircle2 className="h-3 w-3" /> {tr('Bestanden')}</span>
                              )}
                              {slot.practicalExamStatus === 'failed' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-900">
                                  <XCircle className="h-3 w-3" /> {tr('Nicht bestanden (14 T.)')}</span>
                              )}
                            </div>

                            <div className="no-print flex flex-wrap items-center gap-1.5">
                              {slot.practicalExamStatus !== 'passed' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isExamBusy}
                                    onClick={() =>
                                      void handleRecordExamOutcome(
                                        slot.examRideId,
                                        'passed',
                                        sess.id,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    <span>{tr('Bestanden ✓')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isExamBusy}
                                    onClick={() =>
                                      void handleRecordExamOutcome(
                                        slot.examRideId,
                                        'failed',
                                        sess.id,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-50"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    <span>{tr('Nicht bestanden ✗')}</span>
                                  </button>
                                </>
                              )}
                              {slot.practicalExamStatus === 'failed' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenLessonModal(null, {
                                      date: addDays(sess.examDate, 1),
                                      startTime: '09:00',
                                      studentId: slot.studentId,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-900 hover:bg-teal-100"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>{tr('Übungsstunde')}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {dayVehicleBlockers.length > 0 && (
            <div className="space-y-2">
              {dayVehicleBlockers.map(({ blocker, window }) => {
                const veh = workspace.vehicles.find((v) => v.id === blocker.vehicleId);
                const isCharging = blocker.blockType === 'charging';
                return (
                  <div
                    key={blocker.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${getVehicleBlockBadgeClass(
                      blocker.blockType,
                    )}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {isCharging ? (
                        <BatteryCharging className="h-4 w-4 shrink-0 text-sky-700" />
                      ) : (
                        <Wrench className="h-4 w-4 shrink-0 text-amber-700" />
                      )}
                      <span className="rounded bg-white/80 px-2 py-0.5 font-mono font-bold text-slate-900">
                        {window.startTime}–{window.endTime}
                      </span>
                      <VehicleBadge
                        code={blocker.vehicleCode || veh?.code || 'Fahrzeug'}
                        vehicleType={blocker.vehicleType ?? veh?.vehicleType}
                        transmission={veh?.transmission ?? 'manual'}
                        compact
                      />
                      <span className="font-bold">
                        {tr(VEHICLE_BLOCK_TYPE_LABELS[blocker.blockType])}
                      </span>
                      {(blocker.locationBranchName || blocker.locationLabel) && (
                        <span>
                          {tr('· Ort:')}{' '}
                          {blocker.locationBranchName
                            ? tr('Filiale {{v0}}', { v0: blocker.locationBranchName })
                            : blocker.locationLabel}
                        </span>
                      )}
                      {blocker.notes && <span className="italic">({blocker.notes})</span>}
                    </div>
                    <div className="no-print flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setBlockerModalState({ isOpen: true, blocker })
                        }
                        className="rounded-lg border border-black/10 bg-white/90 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white"
                      >
                        <Pencil className="mr-1 inline h-3 w-3" />
                        {tr('Bearbeiten')}</button>
                      <button
                        type="button"
                        onClick={() =>
                          void deleteVehicleBlocker(blocker.id).then(() =>
                            pushToast('info', 'Fahrzeug-Blocker gelöscht.'),
                          )
                        }
                        className="rounded-lg border border-rose-200 bg-white/90 p-1 text-rose-600 hover:bg-rose-50"
                        title={tr('Blocker löschen ({{v0}})', { v0: formatBlockerRangeLabel(blocker) })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {dayVehicleUnassignedWindows.length > 0 && (
            <div className="space-y-1.5">
              {dayVehicleUnassignedWindows.map(({ vehicle: uv, window: uw }, idx) => {
                const isAllDay = uw.startTime === '00:00' && uw.endTime === '23:59';
                return (
                  <div
                    key={`${uv.id}-${uw.startTime}-${uw.endTime}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-slate-300 bg-[repeating-linear-gradient(45deg,#f8fafc,#f8fafc_6px,#e2e8f0_6px,#e2e8f0_12px)] px-3.5 py-2 text-xs text-slate-700"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Repeat className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="rounded bg-white/90 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                        {isAllDay ? tr('Ganztägig') : `${uw.startTime}–${uw.endTime}`}
                      </span>
                      <VehicleBadge
                        code={uv.code}
                        vehicleType={uv.vehicleType}
                        transmission={uv.transmission}
                        compact
                      />
                      <span className="font-semibold text-slate-800">
                        {tr('Fahrzeug nicht zugewiesen')}{' '}{uw.assignedInstructorName ? tr('(bei {{v0}})', { v0: uw.assignedInstructorName }) : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAvailabilityModalVehicle(uv)}
                      className="no-print rounded-lg border border-slate-300 bg-white/90 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white"
                    >
                      {tr('Zeiten / Tausch')}</button>
                  </div>
                );
              })}
            </div>
          )}

          {dayScheduleTimeBlocks.length > 0 && (
            <div className="space-y-2">
              {dayScheduleTimeBlocks.map((tb) => {
                const win = computeEffectiveBlockWindow(tb);
                const brName =
                  tb.branchName ||
                  workspace.branches.find((b) => b.id === tb.branchId)?.name ||
                  null;
                const conflicts = findLocalRidesConflictingWithBlock({
                  block: {
                    instructorId: tb.instructorId,
                    blockDate: tb.blockDate,
                    startTime: tb.startTime,
                    endTime: tb.endTime,
                    bufferBeforeMin: tb.bufferBeforeMin,
                    bufferAfterMin: tb.bufferAfterMin,
                  },
                  lessons: workspace.schoolLessons ?? workspace.lessons,
                  students: workspace.students,
                });
                return (
                  <div
                    key={tb.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${SCHEDULE_TIME_BLOCK_BADGE_CLASSES[tb.blockCategory]}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {tb.blockCategory === 'absence_sick' ? (
                        <CalendarX2 className="h-4 w-4 shrink-0 text-rose-700" />
                      ) : (
                        <BookOpen className="h-4 w-4 shrink-0 text-violet-700" />
                      )}
                      <span className="rounded bg-white/85 px-2 py-0.5 font-mono font-bold text-slate-900">
                        {tb.startTime}–{tb.endTime}
                      </span>
                      <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-bold uppercase ring-1 ring-black/10">
                        {tr(SCHEDULE_TIME_BLOCK_CATEGORY_SHORT[tb.blockCategory])}
                      </span>
                      <span className="font-bold">{tb.title}</span>
                      {tb.instructorId ? (
                        tb.instructorName && (
                          <span className="rounded-full bg-white/75 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {tb.instructorName}
                          </span>
                        )
                      ) : (
                        <span className="rounded-full bg-purple-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                          {tr('Fahrschulweit')}</span>
                      )}
                      {brName && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          <Building2 className="h-3 w-3" />
                          {brName}
                        </span>
                      )}
                      {(tb.bufferBeforeMin > 0 || tb.bufferAfterMin > 0) && (
                        <span className="text-[11px] opacity-85">
                          {tr('· Sperrzeit inkl. Puffer:')}{' '}{win.effectiveStartTime}–
                          {win.effectiveEndTime}
                        </span>
                      )}
                      {conflicts.length > 0 && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-950">
                          <AlertTriangle className="h-3 w-3" />
                          {conflicts.length} {tr('Fahrt-Konflikt(e)')}</span>
                      )}
                    </div>
                    <div className="no-print flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setTimeBlockModalState({ isOpen: true, initialBlock: tb })
                        }
                        className="rounded-lg border border-black/10 bg-white/90 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white"
                      >
                        <Pencil className="mr-1 inline h-3 w-3" />
                        {tr('Bearbeiten')}</button>
                      <button
                        type="button"
                        onClick={() =>
                          void deleteScheduleTimeBlock(tb.id).then(() =>
                            pushToast('info', tr('Zeitblock „{{v0}}“ gelöscht.', { v0: tb.title })),
                          )
                        }
                        className="rounded-lg border border-rose-200 bg-white/90 p-1 text-rose-600 hover:bg-rose-50"
                        title={tr('Zeitblock löschen ({{v0}}–{{v1}})', { v0: tb.startTime, v1: tb.endTime })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {dayLessons.length === 0 &&
          cancelledDayLessons.length === 0 &&
          dayVehicleBlockers.length === 0 &&
          dayScheduleTimeBlocks.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" />}
              title={tr('Keine Fahrten am {{v0}}', { v0: formatDateDe(selectedDate) })}
              description={tr('Legen Sie manuell eine Fahrt an oder lassen Sie den KI-Planer eine optimierte Tageskette berechnen.')}
              action={
                <button
                  type="button"
                  onClick={() =>
                    onOpenLessonModal(null, { date: selectedDate, startTime: '09:00' })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
                >
                  <Plus className="h-4 w-4" />
                  <span>{tr('Fahrt eintragen')}</span>
                </button>
              }
            />
          ) : (
            <>
              {dayLessons.length === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
                  <span>
                    {tr('Keine aktiven Fahrten am')}{' '}{formatDateDe(selectedDate)}.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenLessonModal(null, { date: selectedDate, startTime: '09:00' })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{tr('Fahrt eintragen')}</span>
                  </button>
                </div>
              )}
              {dayLessons.map((lesson, idx) => {
                const student = workspace.students.find((s) => s.id === lesson.studentId);
                const isOwnTargetLesson =
                  lesson.instructorId === workspace.instructorProfile.id;
                const colleagueName =
                  lesson.instructorName ||
                  workspace.schoolInstructors?.find((i) => i.id === lesson.instructorId)?.fullName ||
                  'Kollege';
                const prev = idx > 0 ? dayLessons[idx - 1] : null;
                const gapMin = prev
                  ? timeToMinutes(lesson.startTime) - timeToMinutes(prev.endTime)
                  : null;
                const isVehicleSwitch =
                  calendarScope === 'instructor' &&
                  prev &&
                  (prev.transmission !== lesson.transmission ||
                    (prev.vehicleId && lesson.vehicleId && prev.vehicleId !== lesson.vehicleId));
                const isBusy = busyLessonId === lesson.id;
                const isLessonSigned =
                  lesson.signatureStatus === 'signed_in_car' ||
                  lesson.signatureStatus === 'confirmed_via_portal';
                const isOfflineBuffered = pendingOfflineSignatures.some(
                  (p) => p.rideId === lesson.id,
                );
                const lessonVeh = lesson.vehicleId
                  ? workspace.vehicles.find((v) => v.id === lesson.vehicleId)
                  : undefined;

                return (
                  <React.Fragment key={lesson.id}>
                    {calendarScope === 'instructor' && gapMin !== null && (() => {
                      const buf = workspace.workRules.bufferMinutes;
                      const slotStart = prev ? timeToMinutes(prev.endTime) + buf : 0;
                      const slotEnd = prev
                        ? Math.min(slotStart + 90, timeToMinutes(lesson.startTime) - buf)
                        : 0;
                      const canFillGap = Boolean(prev && slotEnd - slotStart >= 45);
                      const isBuddyHandover = Boolean(
                        prev &&
                          (lesson.buddyHandoverRideId === prev.id ||
                            prev.buddyHandoverRideId === lesson.id),
                      );
                      const baseCoordsEst =
                        lesson.estimatedDeadheadMin > 0
                          ? {
                              distanceM: Math.round(
                                Math.max(
                                  0.4,
                                  lesson.estimatedDeadheadKm || lesson.estimatedDeadheadMin * 0.6,
                                ) * 1000,
                              ),
                              baseDurationSec: lesson.estimatedDeadheadMin * 60,
                              km:
                                lesson.estimatedDeadheadKm ||
                                Math.round(lesson.estimatedDeadheadMin * 6) / 10,
                              baseMin: lesson.estimatedDeadheadMin,
                            }
                          : prev
                            ? estimateCoordsDistanceTravel(
                                {
                                  lat: prev.dropoffLat,
                                  lng: prev.dropoffLng,
                                  address: prev.dropoffAddress,
                                },
                                {
                                  lat: lesson.pickupLat,
                                  lng: lesson.pickupLng,
                                  address: lesson.pickupAddress,
                                },
                              )
                            : null;
                      const trafficEst =
                        baseCoordsEst && prev
                          ? calculateRealisticTravelTime({
                              segments: inferSegmentsFromDistanceDuration(
                                baseCoordsEst.distanceM,
                                baseCoordsEst.baseDurationSec,
                              ),
                              profile: workspace.trafficProfile,
                              departureDate: selectedDate,
                              departureTime: prev.endTime,
                              contextType:
                                lesson.category === 'practical_exam' ? 'exam' : 'transfer',
                              isVehicleSwitch: Boolean(isVehicleSwitch),
                              isBuddyHandover,
                              includeHandoverBuffer: prev.studentId !== lesson.studentId,
                              holidayPeriods: workspace.schoolHolidays,
                            })
                          : null;
                      const lightEval = trafficEst
                        ? evaluateTransitionTrafficLight({
                            gapMin,
                            realDriveMin:
                              trafficEst.driveWithTrafficMin + trafficEst.fixedBufferMin,
                            extraBufferMin:
                              trafficEst.handoverBufferMin +
                              trafficEst.vehicleSwitchBufferMin +
                              trafficEst.examSafetyMin,
                            isBuddyHandover,
                          })
                        : isVehicleSwitch
                          ? {
                              light: (gapMin < workspace.workRules.vehicleSwitchBufferMinutes
                                ? 'red'
                                : 'yellow') as 'green' | 'yellow' | 'red',
                              slackMin: gapMin - workspace.workRules.vehicleSwitchBufferMinutes,
                              requiredMin: workspace.workRules.vehicleSwitchBufferMinutes,
                            }
                          : null;
                      const pillColorClass =
                        lightEval?.light === 'red'
                          ? 'border border-rose-300 bg-rose-100 text-rose-900'
                          : lightEval?.light === 'yellow'
                            ? 'border border-amber-300 bg-amber-50 text-amber-900'
                            : trafficEst && (trafficEst.driveWithTrafficMin > 0 || isVehicleSwitch)
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'bg-slate-100 text-slate-600';
                      const transferMinDisplay =
                        trafficEst && trafficEst.driveWithTrafficMin > 0
                          ? trafficEst.driveWithTrafficMin
                          : lesson.estimatedDeadheadMin;
                      const transferKmDisplay =
                        trafficEst && trafficEst.km > 0
                          ? trafficEst.km
                          : lesson.estimatedDeadheadKm;

                      return (
                        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
                          <span className={`rounded-full px-3 py-0.5 font-medium ${pillColorClass}`}>
                            {tr('Pause:')}{' '}{gapMin} {tr('Min.')}{' '}{lightEval?.light === 'red' && ' · Verspätungsrisiko'}
                            {lightEval?.light === 'yellow' && ' · Knapper Übergang'}
                            {isVehicleSwitch &&
                              ` · Fahrzeugwechsel ${prev?.vehicleCode} → ${lesson.vehicleCode}`}
                            {transferMinDisplay > 0 &&
                              ` · Anfahrt ~${transferMinDisplay} Min.${
                                trafficEst && trafficEst.trafficDelayMin > 0
                                  ? ` (inkl. +${trafficEst.trafficDelayMin} Min. ${trafficEst.appliedWindowLabel})`
                                  : ''
                              }${transferKmDisplay > 0 ? ` (${transferKmDisplay} km)` : ''}`}
                          </span>
                          {canFillGap && prev && (
                            <button
                              type="button"
                              onClick={() =>
                                openGapFillerManual({
                                  date: selectedDate,
                                  startTime: minutesToTime(slotStart),
                                  endTime: minutesToTime(slotEnd),
                                  vehicleId: prev.vehicleId ?? null,
                                  secondaryVehicleId: prev.secondaryVehicleId ?? null,
                                  anchorBefore: {
                                    label: prev.dropoffLabel,
                                    addressText: prev.dropoffAddress,
                                    lat: prev.dropoffLat,
                                    lng: prev.dropoffLng,
                                  },
                                  anchorAfter: {
                                    label: lesson.pickupLabel,
                                    addressText: lesson.pickupAddress,
                                    lat: lesson.pickupLat,
                                    lng: lesson.pickupLng,
                                  },
                                })
                              }
                              className="no-print inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                            >
                              <Radar className="h-3 w-3" />
                              <span>{tr('Lücke füllen')}</span>
                            </button>
                          )}
                        </div>
                      );
                    })()}

                    <div
                      onClick={() => {
                        if (isOwnTargetLesson) {
                          onOpenLessonModal(lesson);
                        } else if (canSwitchInstructor) {
                          setTargetInstructorId(lesson.instructorId);
                        } else {
                          pushToast(
                            'info',
                            tr('Dieser Termin gehört zu {{v0}}. Nur Fahrlehrer/Zuteiler im jeweiligen Kalender können ihn bearbeiten.', { v0: colleagueName }),
                          );
                        }
                      }}
                      className={`cursor-pointer rounded-2xl border border-l-4 p-4 shadow-xs transition-all hover:shadow-sm ${
                        lesson.isPublished === false
                          ? 'border-dashed border-amber-400 bg-amber-50/40 hover:border-amber-500'
                          : lesson.category === 'practical_exam'
                            ? 'border-rose-200 bg-rose-50/45 hover:border-rose-300'
                            : isOwnTargetLesson
                              ? 'border-slate-200 bg-white hover:border-teal-300'
                              : 'border-slate-200 bg-slate-50/70 hover:border-indigo-300'
                      }`}
                      style={{
                        borderLeftColor:
                          lesson.category === 'practical_exam'
                            ? '#e11d48'
                            : lessonVeh?.color || '#0f766e',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-white">
                            {lesson.startTime}–{lesson.endTime}
                          </span>
                          <span className="text-sm font-bold text-slate-900">
                            {student?.fullName ?? 'Fahrschüler'}
                          </span>
                          {student && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                              {tr('Klasse')}{' '}{student.licenseClass}
                            </span>
                          )}
                          {student && !student.email?.trim() && (
                            <span
                              title={tr('Schüler ohne hinterlegte E-Mail-Adresse – bitte manuell per Telefon/WhatsApp benachrichtigen')}
                              className="rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-800"
                            >
                              {tr('Ohne E-Mail')}</span>
                          )}
                          {(calendarScope === 'school' || !isOwnTargetLesson) && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                isOwnTargetLesson
                                  ? 'bg-teal-100 text-teal-900'
                                  : 'bg-indigo-100 text-indigo-900'
                              }`}
                            >
                              {tr('Fahrlehrer:')}{' '}{colleagueName}
                            </span>
                          )}
                          {lesson.createdByUserId &&
                            lesson.createdByUserId !== lesson.instructorId &&
                            lesson.createdByUserName && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900">
                                <UserCheck className="h-3 w-3" />
                                {tr('Geplant von')}{' '}{lesson.createdByUserName}
                              </span>
                            )}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              lesson.status === 'completed'
                                ? 'bg-sky-50 text-sky-800'
                                : lesson.status === 'locked'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : lesson.status === 'draft'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-teal-50 text-teal-800'
                            }`}
                          >
                            {lesson.status === 'completed'
                              ? tr('Absolviert')
                              : lesson.status === 'locked'
                                ? 'Fixiert'
                                : lesson.status === 'draft'
                                  ? 'KI-Entwurf'
                                  : 'Bestätigt'}
                          </span>
                          <CategoryBadge category={lesson.category ?? 'regular'} />
                          {lesson.category === 'night' &&
                            isRideActiveStatus(lesson.status) &&
                            (() => {
                              const nightWarn = evaluateNightRideDarknessWarning({
                                date: lesson.date,
                                startTime: lesson.startTime,
                                endTime: lesson.endTime,
                                category: lesson.category,
                                branches: workspace.branches,
                                school: workspace.school,
                              });
                              if (!nightWarn.isTooEarly) return null;
                              return (
                                <span
                                  title={nightWarn.warningMessage ?? undefined}
                                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold text-amber-950"
                                >
                                  <Moon className="h-3 w-3 text-amber-700" />
                                  {tr('Vor Dunkelheit (')}{nightWarn.darknessWindow.eveningDarkFrom})
                                </span>
                              );
                            })()}
                          {lesson.seriesId && (
                            <span
                              title={tr('Bestandteil eines wiederkehrenden Serientermins')}
                              className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900"
                            >
                              <Repeat className="h-3 w-3" />
                              {tr('Serie')}</span>
                          )}
                          {lesson.originalInstructorName && (
                            <span
                              title={tr('Ursprünglich bei {{v0}} geplant', { v0: lesson.originalInstructorName })}
                              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900"
                            >
                              <UserCheck className="h-3 w-3" />
                              {tr('Vertretung für')}{' '}{lesson.originalInstructorName}
                            </span>
                          )}
                          {lesson.isPublished === false && (
                            <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                              {tr('Entwurf (unsichtbar)')}</span>
                          )}
                          {lesson.buddyHandoverFirstName && (
                            <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                              {tr('🤝 Übergabe:')}{' '}{lesson.buddyHandoverFirstName}
                            </span>
                          )}
                          {lesson.isWarmUp && (
                            <span className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-900">
                              {tr('Aufwärmfahrt')}</span>
                          )}
                          {lesson.examSessionId && (
                            <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900">
                              {tr('TÜV/DEKRA-Block')}</span>
                          )}
                          {lesson.category === 'practical_exam' && lesson.billableExamFee && (
                            <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              {tr('Prüfungsgebühr')}</span>
                          )}
                          {lesson.signatureStatus === 'signed_in_car' && (
                            <span
                              title={tr('Direkt im Fahrzeug vom Schüler unterschrieben')}
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {tr('Quittiert ✓')}</span>
                          )}
                          {lesson.signatureStatus === 'confirmed_via_portal' && (
                            <span
                              title={tr('Über das Schüler-Portal bestätigt')}
                              className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {tr('Portal-Quittung ✓')}</span>
                          )}
                          {!isLessonSigned && isOfflineBuffered && (
                            <span
                              title={tr('Unterschrift im Browser offline gepuffert')}
                              className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
                            >
                              <WifiOff className="h-3 w-3" />
                              {tr('Offline gepuffert')}</span>
                          )}
                        </div>

                        <VehicleBadge
                          code={lesson.vehicleCode}
                          vehicleType={lesson.vehicleType}
                          secondaryCode={lesson.secondaryVehicleCode}
                          secondaryVehicleType={lesson.secondaryVehicleType}
                          transmission={lesson.transmission}
                        />
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span
                          className="inline-flex items-center gap-1"
                          title={
                            isOneWayRide(lesson)
                              ? tr('Abholung: {{v0}} → Ziel: {{v1}}', { v0: lesson.pickupAddress || lesson.pickupLabel, v1: lesson.dropoffAddress || lesson.dropoffLabel })
                              : lesson.pickupAddress || lesson.pickupLabel
                          }
                        >
                          <MapPin className="h-3.5 w-3.5 text-teal-700" />
                          <span>
                            {lesson.pickupLabel} → {lesson.dropoffLabel}
                          </span>
                          {isOneWayRide(lesson) && (
                            <span className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-cyan-50 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-800 ring-1 ring-cyan-200">
                              <Route className="h-2.5 w-2.5" />
                              <span>{tr('Einweg')}</span>
                            </span>
                          )}
                        </span>
                        {lesson.lessonTopic?.trim() ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50/70 px-2 py-0.5 font-medium text-teal-900">
                            <BookOpen className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                            <span>{tr('Thema:')}{' '}{lesson.lessonTopic.trim()}</span>
                          </span>
                        ) : lesson.category !== 'regular' && !isLessonSigned ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openQuickDetails(lesson);
                            }}
                            className="no-print inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            <BookOpen className="h-3 w-3 shrink-0" />
                            <span>{tr('Thema ergänzen')}</span>
                          </button>
                        ) : null}
                        {lesson.aiNote && (
                          <span className="text-slate-500 italic">{lesson.aiNote}</span>
                        )}
                      </div>

                      {lesson.internalNotes?.trim() && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-200/80 bg-amber-50/45 px-2.5 py-1.5 text-xs text-slate-700">
                          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                          <div>
                            <span className="font-semibold text-amber-900">
                              {tr('Interne Notiz (nur Fahrschule):')}</span>{' '}
                            {lesson.internalNotes.trim()}
                          </div>
                        </div>
                      )}

                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="no-print mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-2.5"
                      >
                        {isOwnTargetLesson &&
                          lesson.category === 'practical_exam' &&
                          student?.practicalExamStatus !== 'passed' && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy || busyExamRideId === lesson.id}
                                onClick={() =>
                                  void handleRecordExamOutcome(
                                    lesson.id,
                                    'passed',
                                    lesson.examSessionId ?? null,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>{tr('Bestanden ✓')}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy || busyExamRideId === lesson.id}
                                onClick={() =>
                                  void handleRecordExamOutcome(
                                    lesson.id,
                                    'failed',
                                    lesson.examSessionId ?? null,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>{tr('Nicht bestanden ✗')}</span>
                              </button>
                            </div>
                          )}

                        {isOwnTargetLesson && onOpenSignatureModal && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onOpenSignatureModal(lesson)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              isLessonSigned
                                ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'bg-emerald-700 text-white shadow-2xs hover:bg-emerald-800'
                            }`}
                          >
                            <PenTool className="h-3.5 w-3.5" />
                            <span>
                              {isLessonSigned
                                ? tr('Quittung ansehen')
                                : lesson.status === 'completed'
                                  ? 'Quittieren'
                                  : 'Stunde abschließen & quittieren'}
                            </span>
                          </button>
                        )}

                        {lesson.isPublished === false && (
                          <button
                            type="button"
                            disabled={publishingRides}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handlePublishRidesBatch({ rideIds: [lesson.id] });
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{tr('Freigeben')}</span>
                          </button>
                        )}
                        {lesson.status === 'draft' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleStatusChange(lesson, 'confirmed')}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            <span>{tr('Termin bestätigen')}</span>
                          </button>
                        )}

                        {lesson.status !== 'draft' && (
                          <button
                            type="button"
                            disabled={isBusy || isLessonSigned}
                            onClick={() =>
                              void handleStatusChange(
                                lesson,
                                lesson.status === 'completed' ? 'confirmed' : 'completed',
                              )
                            }
                            title={
                              isLessonSigned
                                ? tr('Bereits quittiert – bitte Unterschrift über „Quittung ansehen“ zurücksetzen')
                                : lesson.status === 'completed'
                                  ? 'Als nicht absolviert zurücksetzen (Zähler wird angepasst)'
                                  : 'Fahrt als wahrgenommen/absolviert markieren (inkrementiert Schüler-Zähler)'
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              lesson.status === 'completed'
                                ? 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100'
                                : 'border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {lesson.status === 'completed' ? tr('Absolviert ✓') : tr('Absolviert')}
                            </span>
                          </button>
                        )}

                        {isOwnTargetLesson &&
                          isRideActiveStatus(lesson.status) &&
                          lesson.status !== 'completed' && (
                            <button
                              type="button"
                              disabled={delayNoticeBusyId === lesson.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleSendDelayNotice(lesson, 10);
                              }}
                              title={tr('1-Klick-Verspätungsinfo (+10 Min.) per WhatsApp / SMS / Push an diesen Schüler senden')}
                              className={`no-print inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                                sentDelayNoticeById[lesson.id]
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : 'border-sky-200 bg-sky-50/80 text-sky-900 hover:bg-sky-100'
                              }`}
                            >
                              {delayNoticeBusyId === lesson.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <MessageCircle className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {sentDelayNoticeById[lesson.id]
                                  ? tr('Verspätung +{{v0}} Min. ✓', { v0: sentDelayNoticeById[lesson.id].delayMinutes })
                                  : tr('+10 Min. Verspätung')}
                              </span>
                            </button>
                          )}

                        {isOwnTargetLesson &&
                          (submittedTrafficFeedbackById[lesson.id] ? (
                            <span className="no-print inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                              {tr('Stau +')}{submittedTrafficFeedbackById[lesson.id]} {tr('Min. gemeldet')}</span>
                          ) : trafficFeedbackOpenId === lesson.id ? (
                            <div className="no-print inline-flex flex-wrap items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2 py-1">
                              <span className="text-[11px] font-semibold text-amber-950">
                                {tr('Verzögerung:')}</span>
                              <button
                                type="button"
                                disabled={trafficFeedbackBusyId === lesson.id}
                                onClick={() => void handleReportLessonTraffic(lesson, 10)}
                                className="rounded-lg bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                              >
                                {tr('+10 Min.')}</button>
                              <button
                                type="button"
                                disabled={trafficFeedbackBusyId === lesson.id}
                                onClick={() => void handleReportLessonTraffic(lesson, 15)}
                                className="rounded-lg bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                              >
                                {tr('+15 Min.')}</button>
                              <button
                                type="button"
                                onClick={() => setTrafficFeedbackOpenId(null)}
                                className="rounded p-0.5 text-slate-500 hover:text-slate-800"
                                title={tr('Schließen')}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setTrafficFeedbackOpenId(lesson.id)}
                              title={tr('Unerwarteten Stau oder Verzögerung für die monatliche Kalibrierung melden')}
                              className="no-print inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                            >
                              <Clock3 className="h-3.5 w-3.5" />
                              <span>{tr('Stau melden')}</span>
                            </button>
                          ))}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleStatusChange(
                              lesson,
                              lesson.status === 'locked' ? 'confirmed' : 'locked',
                            )
                          }
                          title={
                            lesson.status === 'locked'
                              ? tr('Fixierung aufheben')
                              : tr('Termin für KI-Planung fixieren')
                          }
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                            lesson.status === 'locked'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : lesson.status === 'locked' ? (
                            <Lock className="h-3.5 w-3.5" />
                          ) : (
                            <LockOpen className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {lesson.status === 'locked' ? tr('Fixiert') : tr('Termin fixieren')}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const shareText = formatLessonShareText({
                              studentName: student?.fullName,
                              date: lesson.date,
                              startTime: lesson.startTime,
                              endTime: lesson.endTime,
                              category: lesson.category,
                              lessonTopic: lesson.lessonTopic,
                              pickupLabel: lesson.pickupLabel,
                              pickupAddress: lesson.pickupAddress,
                              dropoffLabel: lesson.dropoffLabel,
                              vehicleCode: lesson.vehicleCode,
                            });
                            void navigator.clipboard
                              .writeText(shareText)
                              .then(() =>
                                pushToast('success', 'Termintext für WhatsApp/SMS kopiert.'),
                              )
                              .catch(() =>
                                pushToast(
                                  'info',
                                  'Zwischenablage nicht verfügbar – bitte Termindaten manuell senden.',
                                ),
                              );
                          }}
                          title={tr('Formatierten Termintext für WhatsApp/SMS kopieren')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{tr('Text kopieren')}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openQuickDetails(lesson)}
                          title={tr('Thema & interne Notiz direkt bearbeiten (auch nach Fahrt-Abschluss)')}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                            editingDetailsId === lesson.id
                              ? 'border-teal-600 bg-teal-50 text-teal-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>{tr('Thema & Notiz')}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy || isLessonSigned}
                          onClick={() => {
                            setCancelWeatherReason(false);
                            setCancelTarget(lesson);
                          }}
                          title={
                            isLessonSigned
                              ? tr('Quittierte Stunden können nicht direkt abgesagt werden')
                              : tr('Fahrstunde absagen')
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-45"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>{tr('Termin absagen')}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy || isLessonSigned}
                          onClick={() => setDeleteTarget(lesson)}
                          title={
                            isLessonSigned
                              ? tr('Quittierte Stunden sind geschützt (zuerst Unterschrift zurücksetzen)')
                              : tr('Termin endgültig löschen')
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-45"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{tr('Löschen')}</span>
                        </button>
                      </div>

                      {editingDetailsId === lesson.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="no-print mt-3 space-y-2.5 rounded-xl border border-teal-200 bg-slate-50/90 p-3"
                        >
                          {isLessonSigned ? (
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900">
                              <div className="flex items-center gap-1.5 font-semibold">
                                <Lock className="h-3.5 w-3.5 text-emerald-700" />
                                <span>{tr('Thema durch Schüler-Quittung gesperrt:')}</span>
                              </div>
                              <div className="mt-0.5 text-slate-700">
                                {lesson.lessonTopic?.trim() || 'Kein Thema hinterlegt'} {tr('(Interne Notizen bleiben weiterhin bearbeitbar).')}</div>
                            </div>
                          ) : (
                            <LessonTopicPicker
                              compact
                              value={quickTopic}
                              onChange={setQuickTopic}
                              category={lesson.category ?? 'regular'}
                              licenseClass={student?.licenseClass}
                              customTemplates={workspace.topicTemplates ?? []}
                              canSaveAsTemplate={canSaveAsTemplate}
                              onSaveAsTemplate={async (title, cat) => {
                                await createTopicTemplate({ category: cat, title });
                                pushToast('success', 'Themen-Vorlage gespeichert.');
                              }}
                              showGdprHint={false}
                            />
                          )}

                          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-2.5">
                            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                                <Lock className="h-3.5 w-3.5 text-amber-700" />
                                <span>{tr('Interne Notiz (nur für Fahrschule)')}</span>
                              </label>
                              <span className="rounded-full border border-amber-300 bg-amber-100/90 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                {tr('Nur intern')}</span>
                            </div>
                            <textarea
                              rows={2}
                              maxLength={1500}
                              value={quickInternalNotes}
                              onChange={(e) => setQuickInternalNotes(e.target.value)}
                              placeholder={tr('Interne Notizen zu Lernstand / Details (niemals für Schüler sichtbar)')}
                              className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-amber-500"
                            />
                            <p className="mt-1 flex items-start gap-1 text-[11px] leading-snug text-slate-500">
                              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                              <span>{GDPR_ART9_NOTE_HINT}</span>
                            </p>
                          </div>

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              disabled={savingDetails}
                              onClick={() => setEditingDetailsId(null)}
                              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              {tr('Abbrechen')}</button>
                            <button
                              type="button"
                              disabled={savingDetails}
                              onClick={() => void handleSaveQuickDetails(lesson.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                            >
                              {savingDetails && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              <span>{tr('Speichern')}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}

              {cancelledDayLessons.length > 0 && (
                <div className="space-y-2 pt-2">
                  <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    {tr('Abgesagte / Ausgefallene Termine (')}{cancelledDayLessons.length})
                  </h3>
                  {cancelledDayLessons.map((lesson) => {
                    const student = workspace.students.find(
                      (s) => s.id === lesson.studentId,
                    );
                    const replacementRide = effectiveLessons.find(
                      (l) =>
                        isRideActiveStatus(l.status) &&
                        (l.filledCancelledRideId === lesson.id ||
                          (l.date === lesson.date &&
                            l.instructorId === lesson.instructorId &&
                            timeToMinutes(l.startTime) < timeToMinutes(lesson.endTime) &&
                            timeToMinutes(lesson.startTime) < timeToMinutes(l.endTime))),
                    );
                    const replacementStudent = replacementRide
                      ? workspace.students.find((s) => s.id === replacementRide.studentId)
                      : undefined;
                    const canOpenRadarForLesson =
                      !replacementRide &&
                      (calendarScope === 'instructor' ||
                        lesson.instructorId === workspace.instructorProfile.id);
                    const isBusy = busyLessonId === lesson.id;
                    return (
                      <div
                        key={lesson.id}
                        onClick={() => onOpenLessonModal(lesson)}
                        className="cursor-pointer rounded-2xl border border-slate-200 border-l-4 border-l-rose-400 bg-rose-50/35 p-3.5 opacity-90 transition-colors hover:border-rose-300"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg bg-slate-200 px-2 py-0.5 font-mono text-xs font-semibold text-slate-600 line-through">
                              {lesson.startTime}–{lesson.endTime}
                            </span>
                            <span className="text-sm font-semibold text-slate-700">
                              {student?.fullName ?? 'Fahrschüler'}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                lesson.status === 'cancelled_by_school'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {lesson.status === 'no_show'
                                ? tr('Nicht erschienen')
                                : lesson.status === 'cancelled_by_student'
                                  ? 'Vom Schüler abgesagt'
                                  : lesson.status === 'cancelled_by_school'
                                    ? 'Fahrschulseitig abgesagt'
                                    : lesson.status === 'cancelled_billable'
                                      ? 'Kostenpflichtig abgesagt (Abrechnung)'
                                      : lesson.status === 'cancelled_free'
                                        ? 'Kostenfrei storniert (Slot übernommen)'
                                        : 'Abgesagt (kostenfrei)'}
                            </span>
                            {lesson.seriesId && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900">
                                <Repeat className="h-3 w-3" />
                                {tr('Serie')}</span>
                            )}
                            {lesson.originalInstructorName && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                                {tr('Vertretung für')}{' '}{lesson.originalInstructorName}
                              </span>
                            )}
                            <CategoryBadge category={lesson.category ?? 'regular'} compact />
                            {lesson.cancellationReason && (
                              <span className="rounded-md bg-rose-50 px-2 py-0.5 text-xs text-rose-800">
                                {tr('Grund:')}{' '}{lesson.cancellationReason}
                              </span>
                            )}
                            {lesson.billableReason && lesson.status === 'cancelled_billable' && (
                              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-amber-200">
                                {lesson.billableReason}
                              </span>
                            )}
                            {lesson.aiNote && (
                              <span className="text-xs text-rose-700 italic">
                                {lesson.aiNote}
                              </span>
                            )}
                          </div>
                          <div className="no-print flex flex-wrap items-center gap-2">
                            {canOpenRadarForLesson &&
                              lesson.standbyRadarCandidates &&
                              lesson.standbyRadarCandidates.length > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openGapFillerForCancelledRide(lesson);
                                  }}
                                  title={lesson.standbyRadarCandidates
                                    .map((c) => `${c.studentName} (+${c.totalDetourMin} Min.)`)
                                    .join(' · ')}
                                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                                >
                                  <Radar className="h-3.5 w-3.5 text-emerald-700" />
                                  <span>
                                    {tr('Nachrücker bereit (')}{lesson.standbyRadarCandidates.length})
                                  </span>
                                </button>
                              )}
                            {replacementRide && (
                              <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>
                                  {tr('Nachbesetzt (')}{replacementStudent?.fullName ?? 'Nachrücker'})
                                </span>
                              </span>
                            )}
                            {canOpenRadarForLesson && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openGapFillerForCancelledRide(lesson);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1 text-xs font-semibold text-white shadow-xs hover:bg-teal-800"
                              >
                                <Radar className="h-3.5 w-3.5" />
                                <span>{tr('Lücke füllen (Nachrücker suchen)')}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleStatusChange(
                                  lesson,
                                  lesson.status === 'cancelled_billable'
                                    ? 'cancelled'
                                    : 'cancelled_billable',
                                );
                              }}
                              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${
                                lesson.status === 'cancelled_billable'
                                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                  : 'border-rose-300 bg-white text-rose-800 hover:bg-rose-50'
                              }`}
                            >
                              <span>
                                {lesson.status === 'cancelled_billable'
                                  ? tr('Auf kostenfrei ändern')
                                  : tr('Als kostenpflichtig markieren')}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleStatusChange(lesson, 'confirmed');
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              <span>{tr('Wieder bestätigen')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(lesson);
                              }}
                              title={tr('Termin endgültig löschen')}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{tr('Löschen')}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {viewMode === 'week' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
          {weekDates.map((d) => {
            const items = effectiveLessons
              .filter((l) => l.date === d && isRideActiveStatus(l.status))
              .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
            const cancelledItems = effectiveLessons.filter(
              (l) => l.date === d && !isRideActiveStatus(l.status),
            );
            const cancelledCount = cancelledItems.length;
            const firstOpenCancelled = cancelledItems.find(
              (c) =>
                !effectiveLessons.some(
                  (a) =>
                    isRideActiveStatus(a.status) &&
                    (a.filledCancelledRideId === c.id ||
                      (a.date === c.date &&
                        a.instructorId === c.instructorId &&
                        timeToMinutes(a.startTime) < timeToMinutes(c.endTime) &&
                        timeToMinutes(c.startTime) < timeToMinutes(a.endTime))),
                ),
            );
            const blk = isDateBlocked(
              d,
              workspace.workRules.federalState,
              workspace.blockedPeriods,
            );
            return (
              <div
                key={d}
                className={`flex min-h-[220px] flex-col rounded-2xl border p-2.5 ${
                  d === selectedDate
                    ? 'border-teal-500 bg-teal-50/20'
                    : blk.blocked
                      ? 'border-rose-200 bg-rose-50/40'
                      : 'border-slate-200 bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDate(d);
                    setViewMode('day');
                  }}
                  className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5 text-left text-xs font-bold text-slate-800"
                >
                  <span>
                    {formatWeekdayShortDe(d)} {formatDateShortDe(d)}
                  </span>
                  {(() => {
                    const wkDayStatus = evaluateInstructorDayFahrlg({
                      instructorId: workspace.instructorProfile.id,
                      date: d,
                      rides: allSchoolLessonsForCompliance,
                      config: fahrlgConfig,
                    });
                    const pillCls = wkDayStatus.limitExceeded
                      ? 'bg-rose-100 text-rose-800'
                      : wkDayStatus.trafficLight === 'warning' || wkDayStatus.breakViolation
                        ? 'bg-amber-100 text-amber-800'
                        : wkDayStatus.practicalMinutes > 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'text-slate-400';
                    return (
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${pillCls}`}
                      >
                        {wkDayStatus.practicalMinutes > 0
                          ? `${wkDayStatus.practicalMinutes}m`
                          : items.length}
                      </span>
                    );
                  })()}
                </button>
                {blk.blocked && (
                  <div className="mb-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                    {blk.label}
                  </div>
                )}
                {(workspace.vehicleBlockedPeriods ?? [])
                  .map((vb) => ({ vb, win: expandVehicleBlockerForDate(vb, d) }))
                  .filter(
                    (x): x is { vb: VehicleBlockedPeriodDto; win: { startTime: string; endTime: string } } =>
                      Boolean(x.win),
                  )
                  .map(({ vb, win }) => (
                    <button
                      key={vb.id}
                      type="button"
                      onClick={() => setBlockerModalState({ isOpen: true, blocker: vb })}
                      className={`mb-1 flex w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 text-left text-[10px] font-semibold ${getVehicleBlockBadgeClass(
                        vb.blockType,
                      )}`}
                      title={`${vb.vehicleCode || ''} · ${VEHICLE_BLOCK_TYPE_LABELS[vb.blockType]} (${win.startTime}–${win.endTime})`}
                    >
                      {vb.blockType === 'charging' ? (
                        <BatteryCharging className="h-2.5 w-2.5 shrink-0" />
                      ) : (
                        <Wrench className="h-2.5 w-2.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {vb.vehicleCode || 'Fzg'} {win.startTime}–{win.endTime}
                      </span>
                    </button>
                  ))}
                {(workspace.scheduleTimeBlocks ?? [])
                  .filter(
                    (tb) =>
                      tb.blockDate === d &&
                      (calendarScope === 'school' ||
                        doesScheduleTimeBlockApplyToInstructor(
                          tb,
                          workspace.instructorProfile.id,
                        )),
                  )
                  .slice()
                  .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime))
                  .map((tb) => (
                    <button
                      key={tb.id}
                      type="button"
                      onClick={() =>
                        setTimeBlockModalState({ isOpen: true, initialBlock: tb })
                      }
                      className={`mb-1 flex w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 text-left text-[10px] font-semibold ${SCHEDULE_TIME_BLOCK_BADGE_CLASSES[tb.blockCategory]}`}
                      title={`${tb.title} (${tb.startTime}–${tb.endTime})`}
                    >
                      <BookOpen className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">
                        {tb.startTime}–{tb.endTime} {tb.title}
                      </span>
                    </button>
                  ))}
                {calendarScope !== 'school' &&
                  workspace.vehicles
                    .filter((v) => v.isActive && v.availabilityMode === 'scheduled_windows')
                    .flatMap((v) =>
                      computeVehicleUnavailableWindowsForDate({
                        vehicle: v,
                        rules: workspace.vehicleAvailabilityRules ?? [],
                        instructorId: workspace.instructorProfile.id,
                        dateIso: d,
                      }).map((win) => ({ vehicle: v, window: win })),
                    )
                    .map(({ vehicle: uv, window: uw }, idx) => (
                      <button
                        key={`avail-${uv.id}-${d}-${idx}`}
                        type="button"
                        onClick={() => setAvailabilityModalVehicle(uv)}
                        className="mb-1 flex w-full items-center gap-1 truncate rounded border border-dashed border-slate-300 bg-[repeating-linear-gradient(45deg,#f8fafc,#f8fafc_5px,#e2e8f0_5px,#e2e8f0_10px)] px-1.5 py-0.5 text-left text-[10px] font-semibold text-slate-700"
                        title={tr('{{v0}} · Fahrzeug nicht zugewiesen{{v1}} ({{v2}})', { v0: uv.code, v1: uw.assignedInstructorName ? ` (bei ${uw.assignedInstructorName})` : '', v2: uw.startTime === '00:00' && uw.endTime === '23:59' ? 'Ganztägig' : `${uw.startTime}–${uw.endTime}` })}
                      >
                        <Repeat className="h-2.5 w-2.5 shrink-0 text-slate-500" />
                        <span className="truncate">
                          {uv.code} ·{' '}
                          {uw.assignedInstructorName
                            ? `bei ${uw.assignedInstructorName}`
                            : tr('nicht zugewiesen')}
                        </span>
                      </button>
                    ))}
                <div className="space-y-1.5">
                  {items.map((l) => {
                    const stu = workspace.students.find((s) => s.id === l.studentId);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => onOpenLessonModal(l)}
                        className={`w-full rounded-xl border p-2 text-left text-[11px] shadow-2xs hover:border-teal-400 ${
                          l.isPublished === false
                            ? 'border-dashed border-amber-400 bg-amber-50/45'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 font-mono font-bold text-slate-900">
                          <span>
                            {l.startTime}–{l.endTime}
                          </span>
                          <div className="flex items-center gap-1">
                            {l.isPublished === false && (
                              <span className="rounded bg-amber-100 px-1 py-0.2 text-[9.5px] font-sans font-bold text-amber-900">
                                {tr('Entwurf')}</span>
                            )}
                            {l.seriesId && (
                              <span title={tr('Serientermin')} className="text-indigo-600">
                                <Repeat className="h-3 w-3 shrink-0" />
                              </span>
                            )}
                            {l.status === 'locked' && (
                              <Lock className="h-3 w-3 shrink-0 text-emerald-700" />
                            )}
                          </div>
                        </div>
                        <div className="truncate font-semibold text-slate-800">
                          {stu?.fullName ?? 'Schüler'}
                        </div>
                        {l.originalInstructorName && (
                          <div className="truncate text-[10px] font-semibold text-sky-800">
                            {tr('Vertretung (')}{l.originalInstructorName})
                          </div>
                        )}
                        {l.buddyHandoverFirstName && (
                          <div className="truncate text-[10px] font-semibold text-violet-800">
                            {tr('🤝 Übergabe:')}{' '}{l.buddyHandoverFirstName}
                          </div>
                        )}
                        {l.lessonTopic?.trim() && (
                          <div
                            title={l.lessonTopic.trim()}
                            className="truncate text-[10px] font-medium text-teal-800"
                          >
                            {l.lessonTopic.trim()}
                          </div>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <VehicleBadge
                            code={l.vehicleCode}
                            vehicleType={l.vehicleType}
                            secondaryCode={l.secondaryVehicleCode}
                            secondaryVehicleType={l.secondaryVehicleType}
                            transmission={l.transmission}
                            compact
                          />
                          <CategoryBadge category={l.category ?? 'regular'} compact />
                        </div>
                      </button>
                    );
                  })}
                </div>
                {cancelledCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(d);
                      setViewMode('day');
                      if (firstOpenCancelled) {
                        openGapFillerForCancelledRide(firstOpenCancelled);
                      }
                    }}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-rose-50 px-1.5 py-0.5 text-left text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Radar className="h-3 w-3 shrink-0" />
                    <span>
                      {cancelledCount} abgesagt
                      {firstOpenCancelled ? tr('· Nachrücker suchen') : ''}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'month' && (
        <div className="grid grid-cols-7 gap-1.5">
          {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => (
            <div
              key={w}
              className="py-1 text-center text-xs font-semibold text-slate-500"
            >
              {w}
            </div>
          ))}
          {monthGrid.map((d) => {
            const count = workspace.lessons.filter(
              (l) => l.date === d && isRideActiveStatus(l.status),
            ).length;
            const tbCount = (workspace.scheduleTimeBlocks ?? []).filter(
              (tb) =>
                tb.blockDate === d &&
                (calendarScope === 'school' ||
                  doesScheduleTimeBlockApplyToInstructor(tb, workspace.instructorProfile.id)),
            ).length;
            const inMonth = parseIsoDate(d).getMonth() === parsedSel.getMonth();
            const blk = isDateBlocked(
              d,
              workspace.workRules.federalState,
              workspace.blockedPeriods,
            );
            return (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setSelectedDate(d);
                  setViewMode('day');
                }}
                className={`min-h-[72px] rounded-xl border p-2 text-left text-xs transition-colors ${
                  d === selectedDate
                    ? 'border-teal-600 bg-teal-50/50'
                    : blk.blocked
                      ? 'border-rose-200 bg-rose-50/40'
                      : inMonth
                        ? 'border-slate-200 bg-white hover:bg-slate-50'
                        : 'border-slate-100 bg-slate-50 text-slate-400'
                }`}
              >
                <div className="font-semibold">{d.slice(8, 10)}</div>
                {count > 0 && (
                  <div className="mt-1 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">
                    {count} {count === 1 ? tr('Fahrt') : tr('Fahrten')}
                  </div>
                )}
                {tbCount > 0 && (
                  <div className="mt-1 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-900">
                    {tbCount} {tbCount === 1 ? tr('Zeitblock') : tr('Zeitblöcke')}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {viewMode === 'map' && (
        <RouteMap
          date={selectedDate}
          lessons={workspace.lessons}
          branches={workspace.branches}
          students={workspace.students}
          vehicles={workspace.vehicles}
          instructorProfile={workspace.instructorProfile}
          routingSettings={workspace.workRules.routingSettings}
          showAllStudents
          heightClass="h-[440px]"
          onSelectLesson={(l) => onOpenLessonModal(l)}
        />
      )}

      <Modal
        isOpen={Boolean(cancelTarget)}
        title={tr('Termin absagen?')}
        onClose={() => {
          setCancelTarget(null);
          setCancelBillable(false);
        }}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setCancelTarget(null);
                setCancelBillable(false);
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {tr('Abbrechen')}</button>
            <button
              type="button"
              onClick={async () => {
                if (!cancelTarget) return;
                const target = cancelTarget;
                const isBillable = cancelBillable;
                const shouldOpenRadar = openRadarAfterCancel;
                const weatherNote = cancelWeatherReason
                  ? target.aiNote
                    ? `${target.aiNote} · Witterungsbedingt abgesagt (Schnee/Glätte/Unwetter)`
                    : 'Witterungsbedingt abgesagt (Schnee/Glätte/Unwetter)'
                  : undefined;
                setCancelTarget(null);
                setCancelBillable(false);
                setCancelWeatherReason(false);
                await handleStatusChange(
                  target,
                  isBillable ? 'cancelled_billable' : 'cancelled',
                  weatherNote,
                );
                if (shouldOpenRadar) {
                  openGapFillerForCancelledRide(target);
                }
              }}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-rose-700"
            >
              {cancelBillable ? tr('Kostenpflichtig absagen') : tr('Kostenfrei absagen')}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <p className="text-sm leading-relaxed text-slate-600">
              {cancelTarget
                ? tr('Möchten Sie die Fahrstunde am {{v0}} ({{v1}}–{{v2}}) wirklich absagen?', { v0: formatDateDe(cancelTarget.date), v1: cancelTarget.startTime, v2: cancelTarget.endTime })
                : ''}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setCancelBillable(false)}
              className={`rounded-xl border p-2.5 text-left text-xs transition-colors ${
                !cancelBillable
                  ? 'border-teal-600 bg-teal-50 text-teal-950 ring-1 ring-teal-600/20'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="font-bold">{tr('Kostenfrei / Kulant')}</div>
              <div className="mt-0.5 text-[11px] text-slate-600">
                {tr('Erscheint nicht in der Abrechnungsliste.')}</div>
            </button>
            <button
              type="button"
              onClick={() => setCancelBillable(true)}
              className={`rounded-xl border p-2.5 text-left text-xs transition-colors ${
                cancelBillable
                  ? 'border-rose-600 bg-rose-50 text-rose-950 ring-1 ring-rose-600/20'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="font-bold">{tr('Kostenpflichtig (kurzfristig)')}</div>
              <div className="mt-0.5 text-[11px] text-slate-600">
                {tr('Erscheint direkt im Abrechnungs-Abgleich.')}</div>
            </button>
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={cancelWeatherReason}
              onChange={(e) => setCancelWeatherReason(e.target.checked)}
            />
            <span>{tr('Witterungsbedingt abgesagt (Schnee / Glätte / Unwetter)')}</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs font-medium text-teal-900">
            <input
              type="checkbox"
              checked={openRadarAfterCancel}
              onChange={(e) => setOpenRadarAfterCancel(e.target.checked)}
            />
            <span>{tr('Direkt Nachrücker-Radar öffnen')}</span>
          </label>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={tr('Termin endgültig löschen?')}
        message={
          deleteTarget
            ? tr('Möchten Sie die Fahrstunde am {{v0}} ({{v1}}–{{v2}}) wirklich endgültig löschen? Der Termin wird vollständig entfernt.', { v0: formatDateDe(deleteTarget.date), v1: deleteTarget.startTime, v2: deleteTarget.endTime })
            : ''
        }
        confirmLabel={tr('Endgültig löschen')}
        destructive
        onConfirm={async () => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          setDeleteTarget(null);
          setBusyLessonId(target.id);
          try {
            await deleteLesson(target.id);
            pushToast('info', 'Termin endgültig gelöscht.');
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Löschen fehlgeschlagen.',
            );
          } finally {
            setBusyLessonId((cur) => (cur === target.id ? null : cur));
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <GapFillerDrawer
        isOpen={Boolean(gapFillerRequest)}
        initialRequest={gapFillerRequest}
        onClose={() => setGapFillerRequest(null)}
      />

      <VehicleBlockerModal
        isOpen={blockerModalState.isOpen}
        initialBlocker={blockerModalState.blocker}
        prefillDate={blockerModalState.prefillDate}
        prefillBlockType={blockerModalState.prefillBlockType}
        onClose={() => setBlockerModalState({ isOpen: false, blocker: null })}
      />

      <VehicleAvailabilityModal
        isOpen={Boolean(availabilityModalVehicle)}
        vehicle={availabilityModalVehicle}
        onClose={() => setAvailabilityModalVehicle(null)}
      />

      <CalendarFeedModal
        isOpen={calendarFeedModalOpen}
        onClose={() => setCalendarFeedModalOpen(false)}
      />

      <ExamSessionModal
        isOpen={examSessionModalState.isOpen}
        initialDate={examSessionModalState.initialDate}
        initialStudentId={examSessionModalState.initialStudentId}
        onClose={() => setExamSessionModalState((prev) => ({ ...prev, isOpen: false }))}
        onCreated={(res) => {
          setSelectedDate(res.session.examDate);
          setViewMode('day');
        }}
      />

      <ExamRunSheetModal
        isOpen={Boolean(runSheetSession)}
        session={runSheetSession}
        schoolName={
          workspace.school?.name || workspace.instructorProfile.fullName || 'Fahrschule'
        }
        onClose={() => setRunSheetSession(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteExamSessionTarget)}
        title={tr('TÜV/DEKRA-Prüfungstag wirklich löschen?')}
        message={
          deleteExamSessionTarget
            ? tr('Alle nicht abgeschlossenen Prüfungstermine und verknüpften Aufwärmfahrten vom {{v0}} ({{v1}}) werden aus dem Kalender entfernt.', { v0: formatDateDe(
                deleteExamSessionTarget.examDate,
              ), v1: deleteExamSessionTarget.examLocationLabel })
            : ''
        }
        confirmLabel={tr('Prüfungstag löschen')}
        destructive
        onConfirm={async () => {
          if (!deleteExamSessionTarget) return;
          const target = deleteExamSessionTarget;
          setDeleteExamSessionTarget(null);
          try {
            await deleteExamSession(target.id);
            pushToast('info', 'Prüfungstag wurde entfernt.');
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Prüfungstag konnte nicht gelöscht werden.',
            );
          }
        }}
        onCancel={() => setDeleteExamSessionTarget(null)}
      />

      <Modal
        isOpen={Boolean(
          examResultFeedback &&
            examResultFeedback.outcome === 'passed' &&
            examResultFeedback.futureRidesWarning.length > 0,
        )}
        title={tr('Bestanden ✓ — Offene Folgetermine für {{v0}}', { v0: examResultFeedback?.studentName ?? '' })}
        subtitle={tr('Der Fahrschüler wurde für zukünftige KI-Planungen abgeschlossen. Folgende bereits eingetragene Zukunftstermine existieren noch:')}
        onClose={() => setExamResultFeedback(null)}
        maxWidthClass="max-w-lg"
      >
        {examResultFeedback && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              {examResultFeedback.futureRidesWarning.map((fr) => (
                <div
                  key={fr.rideId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-slate-900">
                      {formatDateDe(fr.date)} · {fr.startTime}–{fr.endTime}
                    </span>{' '}
                    <span className="text-slate-600">
                      ({tr(RIDE_CATEGORY_SHORT_LABELS[fr.category] ?? fr.category)})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(fr.date);
                        setViewMode('day');
                        setExamResultFeedback(null);
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {tr('Anzeigen')}</button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await updateLessonStatus(
                            fr.rideId,
                            'cancelled',
                            'Prüfung bereits bestanden',
                          );
                          setExamResultFeedback((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  futureRidesWarning: prev.futureRidesWarning.filter(
                                    (x) => x.rideId !== fr.rideId,
                                  ),
                                }
                              : null,
                          );
                          pushToast('info', 'Zukunftstermin abgesagt.');
                        } catch (err) {
                          pushToast(
                            'error',
                            err instanceof Error ? err.message : 'Absagen fehlgeschlagen.',
                          );
                        }
                      }}
                      className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      {tr('Absagen')}</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => setExamResultFeedback(null)}
                className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
              >
                {tr('Verstanden')}</button>
            </div>
          </div>
        )}
      </Modal>

      <ScheduleTimeBlockModal
        isOpen={timeBlockModalState.isOpen}
        initialBlock={timeBlockModalState.initialBlock}
        prefill={timeBlockModalState.prefill}
        onClose={() =>
          setTimeBlockModalState({ isOpen: false, initialBlock: null })
        }
      />

      <AiPlanRollbackModal
        isOpen={rollbackModalState.isOpen}
        initialMode={rollbackModalState.initialMode}
        initialBatchId={rollbackModalState.batchId}
        onClose={() =>
          setRollbackModalState({ isOpen: false, initialMode: 'history', batchId: null })
        }
      />

      <InstructorAbsenceModal
        isOpen={absenceModalOpen}
        initialInstructorId={workspace?.targetInstructorId ?? workspace?.instructorProfile.id}
        initialDate={selectedDate}
        onClose={() => setAbsenceModalOpen(false)}
      />

      <VehicleLiveLocationsPanel
        mode="modal"
        isOpen={vehicleLocationsOpen}
        onClose={() => setVehicleLocationsOpen(false)}
        initialDate={selectedDate}
      />

      <SlotRequestsInboxModal
        isOpen={slotInboxModalOpen}
        onClose={() => setSlotInboxModalOpen(false)}
        defaultDate={selectedDate}
      />
    </div>
  );
};
