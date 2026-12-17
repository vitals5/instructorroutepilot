import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bug,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  Flame,
  History,
  Home,
  Loader2,
  Mail,
  Moon,
  Plus,
  Repeat,
  RotateCcw,
  Route,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDateDe,
  getNextWorkWeekRange,
  getRemainingCurrentWeekRange,
  timeToMinutes,
  todayIso,
} from '../../domain/dateUtils';
import { formatLessonShareText } from '../../domain/studentPortal';
import {
  findActiveIntensivePeriodsForRange,
  isStudentIntensiveInRange,
} from '../../domain/intensivePeriods';
import { isOneWayRide } from '../../domain/locationHelpers';
import {
  findLatestRevertibleBatch,
  formatBatchPeriodLabel,
} from '../../domain/aiPlanningBatches';
import {
  SCHEDULE_TIME_BLOCK_BADGE_CLASSES,
  SCHEDULE_TIME_BLOCK_CATEGORY_SHORT,
  SCHEDULE_TIME_BLOCK_QUICK_PRESETS,
  computeEffectiveBlockWindow,
  doesScheduleTimeBlockApplyToInstructor,
  findLocalRidesConflictingWithBlock,
  type ScheduleTimeBlockPreset,
} from '../../domain/scheduleTimeBlocks';
import {
  ALL_RIDE_CATEGORIES,
  DEFAULT_AI_PLANNING_OPTIONS,
  isRideActiveStatus,
  MAX_BLOCK_UNIT_OPTIONS,
  RIDE_CATEGORY_LABELS,
} from '../../domain/trainingRules';
import { APP_VERSION_INFO } from '../../domain/version';
import { isStudentTrainingActive } from '../../domain/fahrlgCompliance';
import {
  resolveSpecialRideChainConfig,
  SPECIAL_RIDE_UNIT_RANGES,
} from '../../domain/specialRideChains';
import {
  apiGetAvailabilityReminderCoverage,
  apiReportAiDiagnostic,
  apiSendMissingAvailabilityReminders,
} from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  AiPlanJobPhase,
  AvailabilityReminderCoverageResponseDto,
  CopyPrevWeekTimeBlocksDraftDto,
  MaxBlockUnits,
  PlannedRideDto,
  ReportAiDiagnosticResponseDto,
  RideCategory,
  ScheduleTimeBlockDto,
  SpecialRideChainMode,
} from '../../types/api';
import { BrandBenefitBadge } from '../common/BrandLogo';
import { SectionCard } from '../common/UiChrome';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { RouteMap } from '../map/RouteMap';
import { AiPlanRollbackModal } from './AiPlanRollbackModal';
import { ScheduleTimeBlockModal, type ScheduleTimeBlockPrefill } from './ScheduleTimeBlockModal';
import { VehicleAvailabilityModal } from './VehicleAvailabilityModal';
import {
  findNextAvailableDateForVehicle,
  getEffectiveVehicleAllowedWindowsForDate,
} from '../../domain/vehicleAvailability';
import type { VehicleDto } from '../../types/api';
import { useI18n } from '../../store/I18nContext';

const PLANNER_PROGRESS_STEPS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'geocoding', label: 'GPS' },
  { id: 'routing', label: 'Routen' },
  { id: 'prompt', label: 'DSGVO' },
  { id: 'ai_reasoning', label: 'KI-Analyse' },
  { id: 'ai_generating', label: 'Fahrplan' },
  { id: 'validating', label: 'Prüfung' },
];

function getPlannerStepIndex(phase: AiPlanJobPhase): number {
  switch (phase) {
    case 'queued':
    case 'geocoding':
      return 0;
    case 'routing':
      return 1;
    case 'prompt':
      return 2;
    case 'ai_waiting':
    case 'ai_reasoning':
      return 3;
    case 'ai_generating':
    case 'ai_repairing':
      return 4;
    case 'validating':
    case 'fallback':
    case 'completed':
      return 5;
    default:
      return 0;
  }
}

function formatClockDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function computeInclusiveDaysLocal(rangeStart: string, rangeEnd: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rangeStart);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rangeEnd);
  if (!m1 || !m2) return 0;
  const startUtc = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const endUtc = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  if (endUtc < startUtc) return 0;
  return Math.floor((endUtc - startUtc) / 86_400_000) + 1;
}

function addDaysIsoLocal(isoDate: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const utc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return utc.toISOString().slice(0, 10);
}

export const AiPlannerView: React.FC = () => {
  const { tr } = useI18n();
  const { user } = useAuth();
  const {
    workspace,
    canSwitchInstructor,
    stagedProposal,
    setStagedProposal,
    generateAiPlan,
    aiJobState,
    cancelAiPlanJob,
    clearAiJobState,
    acceptStagedProposal,
    deleteScheduleTimeBlock,
    copyPrevWeekScheduleTimeBlocks,
  } = useInstructor();
  const { pushToast } = useToast();

  const [rangeStart, setRangeStart] = useState(
    () => getRemainingCurrentWeekRange(todayIso(), workspace?.workRules.activeDays).start,
  );
  const [rangeEnd, setRangeEnd] = useState(
    () => getRemainingCurrentWeekRange(todayIso(), workspace?.workRules.activeDays).end,
  );
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [availabilityModalVehicle, setAvailabilityModalVehicle] = useState<VehicleDto | null>(null);
  const [studentPoolFilter, setStudentPoolFilter] = useState<'all' | 'favorites' | 'colleagues'>(
    'all',
  );
  const [onlyIntensiveFilter, setOnlyIntensiveFilter] = useState(false);
  const [availabilityCoverage, setAvailabilityCoverage] =
    useState<AvailabilityReminderCoverageResponseDto | null>(null);
  const [loadingCoverage, setLoadingCoverage] = useState(false);
  const [showMissingCoverageDetails, setShowMissingCoverageDetails] = useState(false);
  const [sendingMissingReminders, setSendingMissingReminders] = useState(false);
  const [enabledCategories, setEnabledCategories] = useState<RideCategory[]>(
    DEFAULT_AI_PLANNING_OPTIONS.enabledCategories,
  );
  const [preferSpecialBlocks, setPreferSpecialBlocks] = useState<boolean>(
    DEFAULT_AI_PLANNING_OPTIONS.preferSpecialBlocks,
  );
  const [maxBlockUnits, setMaxBlockUnits] = useState<MaxBlockUnits>(
    DEFAULT_AI_PLANNING_OPTIONS.maxBlockUnits ?? 2,
  );
  const [specialChainMode, setSpecialChainMode] = useState<SpecialRideChainMode>(() =>
    resolveSpecialRideChainConfig(workspace?.school).specialRideChainMode,
  );
  const [specialPreferredUnits, setSpecialPreferredUnits] = useState(() => {
    const cfg = resolveSpecialRideChainConfig(workspace?.school);
    return {
      overland: cfg.overlandPreferredUnits,
      highway: cfg.highwayPreferredUnits,
      night: cfg.nightPreferredUnits,
    };
  });
  const [customInstruction, setCustomInstruction] = useState('');
  const [generating, setGenerating] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [sendCreationEmails, setSendCreationEmails] = useState(false);
  const [showPrivacyPreview, setShowPrivacyPreview] = useState(false);
  const [showLiveReasoning, setShowLiveReasoning] = useState(false);
  const [promptPreviewMode, setPromptPreviewMode] = useState<
    'response' | 'reasoning' | 'user' | 'system'
  >('response');
  const [mapDate, setMapDate] = useState('');
  const [includeExistingOnMap, setIncludeExistingOnMap] = useState(true);
  const [showFallbackReportForm, setShowFallbackReportForm] = useState(false);
  const [reportNoteDraft, setReportNoteDraft] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [reportResult, setReportResult] = useState<ReportAiDiagnosticResponseDto | null>(null);
  const [timeBlockModalState, setTimeBlockModalState] = useState<{
    isOpen: boolean;
    initialBlock: ScheduleTimeBlockDto | null;
    prefill?: ScheduleTimeBlockPrefill;
  }>({ isOpen: false, initialBlock: null });
  const [confirmedNoTimeBlocks, setConfirmedNoTimeBlocks] = useState(false);
  const [prevWeekDrafts, setPrevWeekDrafts] = useState<{
    sourceRangeStart: string;
    sourceRangeEnd: string;
    items: CopyPrevWeekTimeBlocksDraftDto[];
  } | null>(null);
  const [selectedPrevDraftIds, setSelectedPrevDraftIds] = useState<string[]>([]);
  const [loadingPrevDrafts, setLoadingPrevDrafts] = useState(false);
  const [applyingPrevDrafts, setApplyingPrevDrafts] = useState(false);
  const [deletingTimeBlockId, setDeletingTimeBlockId] = useState<string | null>(null);
  const [rollbackModalState, setRollbackModalState] = useState<{
    isOpen: boolean;
    initialMode: 'preview' | 'history';
    batchId?: string | null;
  }>({ isOpen: false, initialMode: 'history' });
  const liveReasoningPreRef = useRef<HTMLPreElement | null>(null);
  const [plannerStep, setPlannerStep] = useState<1 | 2 | 3>(() =>
    aiJobState?.status === 'running' || stagedProposal ? 3 : 1,
  );
  const [advancedOptionsOpen, setAdvancedOptionsOpen] = useState(false);

  useEffect(() => {
    if (aiJobState?.status === 'running' || stagedProposal) {
      setPlannerStep(3);
    }
  }, [aiJobState?.status, stagedProposal]);

  useEffect(() => {
    setConfirmedNoTimeBlocks(false);
    setPrevWeekDrafts(null);
    setSelectedPrevDraftIds([]);
  }, [rangeStart, rangeEnd]);

  const isJobRunning = aiJobState?.status === 'running' || generating;

  useEffect(() => {
    setSendCreationEmails(
      Boolean(workspace?.instructorProfile.notifyStudentOnLessonCreated),
    );
    if (stagedProposal?.lessons && stagedProposal.lessons.length > 0) {
      setMapDate(stagedProposal.lessons[0].date);
    }
  }, [stagedProposal, workspace?.instructorProfile.notifyStudentOnLessonCreated]);

  useEffect(() => {
    const cfg = resolveSpecialRideChainConfig(workspace?.school);
    setSpecialChainMode(cfg.specialRideChainMode);
    setSpecialPreferredUnits({
      overland: cfg.overlandPreferredUnits,
      highway: cfg.highwayPreferredUnits,
      night: cfg.nightPreferredUnits,
    });
  }, [workspace?.school]);

  useEffect(() => {
    const el = liveReasoningPreRef.current;
    if (!showLiveReasoning || !el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 80) {
      el.scrollTop = el.scrollHeight;
    }
  }, [showLiveReasoning, aiJobState?.reasoningText]);

  const selectedIdsKey = selectedStudentIds.join(',');
  useEffect(() => {
    if (!workspace || !rangeStart || !rangeEnd || rangeEnd < rangeStart) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingCoverage(true);
      void apiGetAvailabilityReminderCoverage({
        rangeStart,
        rangeEnd,
        selectedStudentIds: selectedIdsKey ? selectedIdsKey.split(',') : undefined,
      })
        .then((res) => {
          if (!cancelled) {
            setAvailabilityCoverage(res.coverage);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setAvailabilityCoverage(null);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingCoverage(false);
          }
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [workspace, workspace?.instructorProfile.id, workspace?.students, rangeStart, rangeEnd, selectedIdsKey]);

  if (!workspace) return null;

  const schoolInstructors = workspace.schoolInstructors ?? [];
  const schoolLessons = workspace.schoolLessons ?? workspace.lessons;
  const latestRevertibleBatch = findLatestRevertibleBatch(
    workspace.recentPlanBatches,
    workspace.instructorProfile.id,
    canSwitchInstructor,
  );
  const hasRecentPlanBatches = (workspace.recentPlanBatches?.length ?? 0) > 0;
  const canChooseSchoolTimeBlockScope =
    user?.role === 'school_admin' || user?.role === 'dispatcher';
  const rangeTimeBlocks = (workspace.scheduleTimeBlocks ?? [])
    .filter(
      (b) =>
        b.blockDate >= rangeStart &&
        b.blockDate <= rangeEnd &&
        doesScheduleTimeBlockApplyToInstructor(b, workspace.instructorProfile.id),
    )
    .sort((a, b) =>
      `${a.blockDate}T${a.startTime}`.localeCompare(`${b.blockDate}T${b.startTime}`),
    );
  const branchNameById = new Map(workspace.branches.map((br) => [br.id, br.name]));

  const openNewTimeBlockModal = (preset?: ScheduleTimeBlockPreset) => {
    setTimeBlockModalState({
      isOpen: true,
      initialBlock: null,
      prefill: {
        blockDate: rangeStart,
        startTime: preset?.startTime ?? '18:00',
        endTime: preset?.endTime ?? '19:30',
        bufferBeforeMin: preset?.bufferBeforeMin ?? 15,
        bufferAfterMin: preset?.bufferAfterMin ?? 0,
        blockCategory: preset?.blockCategory ?? 'theory_class',
        title: preset?.title ?? 'Theorieunterricht',
        branchId: workspace.branches[0]?.id ?? null,
        instructorId: workspace.instructorProfile.id,
      },
    });
  };

  const handleLoadPrevWeekDrafts = async () => {
    setLoadingPrevDrafts(true);
    try {
      const res = await copyPrevWeekScheduleTimeBlocks({
        targetRangeStart: rangeStart,
        targetRangeEnd: rangeEnd,
        instructorId: workspace.instructorProfile.id,
        includeSchoolWide: canChooseSchoolTimeBlockScope,
        mode: 'preview',
      });
      if (res.draftBlocks.length === 0) {
        setPrevWeekDrafts(null);
        setSelectedPrevDraftIds([]);
        pushToast(
          'info',
          tr('Keine Wochen-Blocker in der Vorwoche ({{v0}}–{{v1}}) gefunden.', { v0: formatDateDe(res.sourceRangeStart), v1: formatDateDe(res.sourceRangeEnd) }),
        );
        return;
      }
      setPrevWeekDrafts({
        sourceRangeStart: res.sourceRangeStart,
        sourceRangeEnd: res.sourceRangeEnd,
        items: res.draftBlocks,
      });
      setSelectedPrevDraftIds(
        res.draftBlocks
          .filter((d) => !d.duplicateInTargetRange)
          .map((d) => d.sourceBlockId),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Vorwochen-Entwurf konnte nicht geladen werden.',
      );
    } finally {
      setLoadingPrevDrafts(false);
    }
  };

  const handleApplyPrevWeekDrafts = async () => {
    if (!prevWeekDrafts || selectedPrevDraftIds.length === 0) return;
    setApplyingPrevDrafts(true);
    try {
      const res = await copyPrevWeekScheduleTimeBlocks({
        targetRangeStart: rangeStart,
        targetRangeEnd: rangeEnd,
        instructorId: workspace.instructorProfile.id,
        includeSchoolWide: canChooseSchoolTimeBlockScope,
        mode: 'apply',
        sourceBlockIds: selectedPrevDraftIds,
      });
      setPrevWeekDrafts(null);
      setSelectedPrevDraftIds([]);
      setConfirmedNoTimeBlocks(false);
      const createdCount = res.createdBlocks.length;
      if (res.conflictingRides.length > 0) {
        pushToast(
          'warning',
          tr('{{v0}} Blocker übernommen, aber {{v1}} bestehende Fahrt(en) überschneiden sich!', { v0: createdCount, v1: res.conflictingRides.length }),
        );
      } else {
        pushToast(
          'success',
          tr('{{v0}} Wochen-Blocker als feste Planungssperre übernommen.', { v0: createdCount }),
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Vorwochen-Blocker konnten nicht übernommen werden.',
      );
    } finally {
      setApplyingPrevDrafts(false);
    }
  };

  const handleDeleteRangeTimeBlock = async (block: ScheduleTimeBlockDto) => {
    setDeletingTimeBlockId(block.id);
    try {
      await deleteScheduleTimeBlock(block.id);
      pushToast('info', tr('Zeitblock „{{v0}}“ gelöscht.', { v0: block.title }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Zeitblock konnte nicht gelöscht werden.',
      );
    } finally {
      setDeletingTimeBlockId(null);
    }
  };
  const activeStudents = workspace.students
    .filter((s) => isStudentTrainingActive(s) && s.practicalExamStatus !== 'passed')
    .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)));
  const favoriteStudents = activeStudents.filter((s) => Boolean(s.isFavorite));
  const intensiveInRangeCount = activeStudents.filter((s) =>
    isStudentIntensiveInRange(s, rangeStart, rangeEnd),
  ).length;
  const visibleStudents = activeStudents.filter((s) => {
    if (onlyIntensiveFilter && !isStudentIntensiveInRange(s, rangeStart, rangeEnd)) return false;
    if (studentPoolFilter === 'favorites') return Boolean(s.isFavorite);
    if (studentPoolFilter === 'colleagues') return !s.isFavorite;
    return true;
  });
  const colleagueBookedStudentIds = new Set(
    schoolLessons
      .filter(
        (l) =>
          isRideActiveStatus(l.status) &&
          l.date >= rangeStart &&
          l.date <= rangeEnd &&
          Boolean(l.instructorId) &&
          l.instructorId !== workspace.instructorProfile.id,
      )
      .map((l) => l.studentId),
  );
  const missingGpsCount = activeStudents.filter(
    (s) =>
      (s.homeLat === null || s.homeLng === null) &&
      Boolean(s.homeStreet.trim() || s.homePostalCode.trim() || s.homeCity.trim()),
  ).length;

  const aiLimits = workspace.aiLimits ?? {
    maxStudentsPerPlan: 24,
    maxPlanningDays: 7,
    maxRunsPerInstructorPerDay: 20,
    monthlyTokenBudgetPerSchool: 0,
    allowAutoRepair: true,
    timeoutSeconds: 300,
    todayRunsUsed: 0,
    monthTokensUsedSchool: 0,
  };
  const effectiveStudentIds =
    selectedStudentIds.length > 0
      ? selectedStudentIds
      : favoriteStudents.length > 0
        ? favoriteStudents.map((s) => s.id)
        : activeStudents.map((s) => s.id);
  const effectiveStudentCount = effectiveStudentIds.length;
  const selectedDaysCount = computeInclusiveDaysLocal(rangeStart, rangeEnd);
  const daysExceeded =
    aiLimits.maxPlanningDays > 0 && selectedDaysCount > aiLimits.maxPlanningDays;
  const studentsExceeded =
    aiLimits.maxStudentsPerPlan > 0 && effectiveStudentCount > aiLimits.maxStudentsPerPlan;
  const dailyLimitReached =
    aiLimits.maxRunsPerInstructorPerDay > 0 &&
    (aiLimits.todayRunsUsed ?? 0) >= aiLimits.maxRunsPerInstructorPerDay;
  const monthlyBudgetReached =
    aiLimits.monthlyTokenBudgetPerSchool > 0 &&
    (aiLimits.monthTokensUsedSchool ?? 0) >= aiLimits.monthlyTokenBudgetPerSchool;
  const hasHardLimitBlock =
    daysExceeded || studentsExceeded || dailyLimitReached || monthlyBudgetReached;

  const toggleStudent = (id: string) => {
    setSelectedStudentIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((x) => x !== id);
      }
      if (aiLimits.maxStudentsPerPlan > 0 && prev.length >= aiLimits.maxStudentsPerPlan) {
        pushToast(
          'warning',
          tr('Maximal {{v0}} Fahrschüler pro KI-Planungslauf auswählbar (Schulbestand bleibt unbegrenzt).', { v0: aiLimits.maxStudentsPerPlan }),
        );
        return prev;
      }
      return [...prev, id];
    });
  };

  const selectTopStudentsForPlan = () => {
    const maxCount =
      aiLimits.maxStudentsPerPlan > 0 ? aiLimits.maxStudentsPerPlan : activeStudents.length;
    const source = favoriteStudents.length > 0 ? favoriteStudents : activeStudents;
    setSelectedStudentIds(source.slice(0, maxCount).map((s) => s.id));
  };

  const toggleCategory = (cat: RideCategory) => {
    setEnabledCategories((prev) => {
      if (prev.includes(cat)) {
        if (prev.length <= 1) {
          pushToast('warning', 'Mindestens eine Fahrten-Kategorie muss aktiviert bleiben.');
          return prev;
        }
        return prev.filter((c) => c !== cat);
      }
      return [...prev, cat];
    });
  };

  const minDate = todayIso();

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const today = todayIso();
    if (rangeStart < today || rangeEnd < today) {
      pushToast(
        'error',
        'Die KI-Planung kann nicht für vergangene Tage erfolgen. Bitte ein Datum ab heute oder morgen wählen.',
      );
      return;
    }
    if (rangeEnd < rangeStart) {
      pushToast('error', 'Das Enddatum darf nicht vor dem Startdatum liegen.');
      return;
    }
    if (daysExceeded) {
      pushToast(
        'error',
        tr('Maximal {{v0}} Planungstage pro KI-Lauf erlaubt ({{v1}} ausgewählt).', { v0: aiLimits.maxPlanningDays, v1: selectedDaysCount }),
      );
      return;
    }
    if (studentsExceeded) {
      pushToast(
        'error',
        tr('Maximal {{v0}} Schüler pro KI-Planungslauf erlaubt ({{v1}} aktiv). Bitte Auswahl aufteilen.', { v0: aiLimits.maxStudentsPerPlan, v1: effectiveStudentCount }),
      );
      return;
    }
    if (dailyLimitReached) {
      pushToast(
        'error',
        tr('Tageslimit von {{v0}} KI-Planungsläufen erreicht.', { v0: aiLimits.maxRunsPerInstructorPerDay }),
      );
      return;
    }
    if (monthlyBudgetReached) {
      pushToast(
        'error',
        'Monatliches Token-Budget dieser Fahrschule erreicht. Bitte Administrator kontaktieren.',
      );
      return;
    }
    setGenerating(true);
    setShowLiveReasoning(false);
    setReportResult(null);
    setShowFallbackReportForm(false);
    setReportNoteDraft('');
    try {
      const prop = await generateAiPlan({
        rangeStart,
        rangeEnd,
        selectedStudentIds:
          selectedStudentIds.length > 0 ? selectedStudentIds : undefined,
        customInstruction: customInstruction.trim() || undefined,
        planningOptions: {
          enabledCategories,
          preferSpecialBlocks,
          maxBlockUnits,
          specialRideChainMode: specialChainMode,
          specialRidePreferredUnits: specialPreferredUnits,
        },
      });
      setMapDate(prop.lessons[0]?.date ?? rangeStart);
      pushToast(
        prop.usedFallback ? 'warning' : 'success',
        prop.usedFallback
          ? 'Planung mit lokalem Optimierungs-Fallback erstellt.'
          : `KI-Plan erstellt (${prop.lessons.length} Fahrstunden).`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'KI-Planung fehlgeschlagen.';
      if (msg === 'KI-Planung wurde abgebrochen.') {
        pushToast('info', msg);
      } else {
        pushToast('error', msg);
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmitDiagnosticReport = async (sourceType: 'job_failure' | 'proposal_fallback') => {
    setSubmittingReport(true);
    try {
      const targetStudentCount =
        sourceType === 'job_failure' && aiJobState
          ? aiJobState.studentCount > 0
            ? aiJobState.studentCount
            : selectedStudentIds.length || favoriteStudents.length || activeStudents.length
          : stagedProposal?.anonymizedPreview.studentMappings.length ??
            (selectedStudentIds.length || favoriteStudents.length || activeStudents.length);

      const res = await apiReportAiDiagnostic(
        sourceType === 'job_failure' && aiJobState
          ? {
              diagnosticReportId: aiJobState.diagnosticReportId ?? undefined,
              jobId: aiJobState.jobId ?? undefined,
              outcome:
                aiJobState.errorCode === 'OPENROUTER_TIMEOUT' ||
                aiJobState.errorCode === 'OPENROUTER_STALL_TIMEOUT'
                  ? 'timeout'
                  : aiJobState.status === 'cancelled'
                    ? 'cancelled'
                    : aiJobState.httpStatus !== null && aiJobState.httpStatus !== undefined
                      ? 'client_error'
                      : 'error',
              model: aiJobState.model ?? undefined,
              reasoningEffort: aiJobState.reasoningEffort ?? undefined,
              periodStart: aiJobState.requestParams.rangeStart,
              periodEnd: aiJobState.requestParams.rangeEnd,
              studentCount: targetStudentCount,
              failedPhase: aiJobState.phase,
              errorCode: aiJobState.errorCode ?? undefined,
              errorMessage: aiJobState.error ?? undefined,
              durationMs: aiJobState.elapsedMs,
              userNote: reportNoteDraft.trim() || undefined,
              clientContext: {
                appVersion: APP_VERSION_INFO.version,
                httpStatus: aiJobState.httpStatus ?? undefined,
                userAgent:
                  typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
                clientElapsedMs: aiJobState.elapsedMs,
                customInstructionLength: aiJobState.requestParams.customInstructionLength,
              },
            }
          : {
              diagnosticReportId: stagedProposal?.debugInfo?.diagnosticReportId,
              outcome: 'fallback',
              model: stagedProposal?.usedModel,
              periodStart: rangeStart,
              periodEnd: rangeEnd,
              studentCount: targetStudentCount,
              failedPhase: 'fallback',
              errorCode: stagedProposal?.debugInfo?.errorCode ?? 'AI_FALLBACK',
              errorMessage: stagedProposal?.debugInfo?.fallbackReason ?? stagedProposal?.routingWarning,
              durationMs: stagedProposal?.debugInfo?.durationMs,
              userNote: reportNoteDraft.trim() || undefined,
              clientContext: {
                appVersion: APP_VERSION_INFO.version,
                userAgent:
                  typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
                customInstructionLength: customInstruction.trim().length,
              },
            },
      );
      setReportResult(res);
      setShowFallbackReportForm(false);
      pushToast(
        'success',
        res.emailSent
          ? `Diagnosebericht ${res.reportCode} an den Admin gesendet (inkl. E-Mail).`
          : `Diagnosebericht ${res.reportCode} im Admin-Portal hinterlegt.`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Diagnosebericht konnte nicht gesendet werden.',
      );
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleAccept = async (mode: 'draft' | 'confirmed') => {
    setAccepting(true);
    try {
      const publishNow = mode === 'confirmed';
      const res = await acceptStagedProposal(mode, undefined, {
        isPublished: publishNow,
        sendCreationEmail: publishNow ? sendCreationEmails : false,
      });
      pushToast(
        'success',
        publishNow
          ? res.notificationsQueued > 0
            ? `KI-Vorschlag verbindlich übernommen und freigegeben (${res.notificationsQueued} Benachrichtigung(en) eingereiht).`
            : 'KI-Vorschlag verbindlich übernommen und für Schüler freigegeben.'
          : 'KI-Vorschlag als Entwurf übernommen (noch unsichtbar für Schüler — im Kalender per Klick freigeben).',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Übernahme fehlgeschlagen.',
      );
    } finally {
      setAccepting(false);
    }
  };

  const uniqueProposedDates = stagedProposal
    ? Array.from(new Set(stagedProposal.lessons.map((l) => l.date))).sort()
    : [];
  const activeMapDate =
    uniqueProposedDates.includes(mapDate) ? mapDate : uniqueProposedDates[0] ?? rangeStart;

  const existingOnActiveDate = workspace.lessons.filter(
    (l) => l.date === activeMapDate && isRideActiveStatus(l.status),
  );

  const mapLessons: PlannedRideDto[] = [];
  if (stagedProposal) {
    const seenIds = new Set<string>();
    const combined = includeExistingOnMap
      ? [...existingOnActiveDate, ...stagedProposal.lessons]
      : [...stagedProposal.lessons];
    for (const item of combined) {
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      mapLessons.push(item);
    }
  }

  const activeDateStopIndex = new Map<string, number>();
  mapLessons
    .filter((l) => l.date === activeMapDate && isRideActiveStatus(l.status))
    .slice()
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime))
    .forEach((l, idx) => activeDateStopIndex.set(l.id, idx + 1));

  return (
    <div className="space-y-6">
      {(latestRevertibleBatch || hasRecentPlanBatches) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200/80 bg-linear-to-r from-rose-50/80 via-white to-indigo-50/70 px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2.5 text-xs text-slate-700">
            <RotateCcw className="h-4 w-4 shrink-0 text-rose-700" />
            <div>
              {latestRevertibleBatch ? (
                <span>
                  <strong>{tr('Letzter übernommener KI-Plan:')}</strong>{' '}
                  {formatBatchPeriodLabel(
                    latestRevertibleBatch.periodStart,
                    latestRevertibleBatch.periodEnd,
                  )}{' '}
                  ({latestRevertibleBatch.remainingRidesCount} {tr('aktive Termin(e)')}{' '}{latestRevertibleBatch.protectedCount > 0
                    ? tr(', davon {{v0}} geschützt', { v0: latestRevertibleBatch.protectedCount })
                    : ''}
                  ).
                </span>
              ) : (
                <span>{tr('KI-Planungshistorie der letzten 7 Tage einsehen oder prüfen.')}</span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {latestRevertibleBatch && (
              <button
                type="button"
                onClick={() =>
                  setRollbackModalState({
                    isOpen: true,
                    initialMode: 'preview',
                    batchId: latestRevertibleBatch.id,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>
                  {tr('Letzten KI-Plan rückgängig machen (')}{latestRevertibleBatch.remainingRidesCount}{' '}
                  {tr('Termine)')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setRollbackModalState({
                  isOpen: true,
                  initialMode: 'history',
                  batchId: latestRevertibleBatch?.id ?? null,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <History className="h-3.5 w-3.5" />
              <span>{tr('Letzte KI-Läufe (7 Tage)')}</span>
            </button>
          </div>
        </div>
      )}

      <div className="no-print grid grid-cols-1 gap-2 rounded-2xl border border-indigo-200/80 bg-white p-2 shadow-xs sm:grid-cols-3">
        {(
          [
            {
              step: 1 as const,
              title: '1. Zeitraum & Blocker',
              subtitle:
                rangeStart && rangeEnd
                  ? `${formatDateDe(rangeStart)} – ${formatDateDe(rangeEnd)} · ${rangeTimeBlocks.length} Blocker`
                  : 'Zeitraum festlegen',
            },
            {
              step: 2 as const,
              title: '2. Schüler & Optionen',
              subtitle: `${
                selectedStudentIds.length > 0
                  ? `${selectedStudentIds.length} Schüler`
                  : favoriteStudents.length > 0
                    ? `${favoriteStudents.length} Favoriten`
                    : `${activeStudents.length} Schüler`
              } · ${enabledCategories.length} Kat.`,
            },
            {
              step: 3 as const,
              title: '3. Vorschau & Freigabe',
              subtitle: stagedProposal
                ? `${stagedProposal.lessons.length} Vorschläge bereit`
                : isJobRunning
                  ? 'Berechnung läuft…'
                  : 'Noch kein Vorschlag',
            },
          ] as const
        ).map((item) => {
          const active = plannerStep === item.step;
          const completed =
            (item.step === 1 && plannerStep > 1) ||
            (item.step === 2 && Boolean(stagedProposal || isJobRunning));
          return (
            <button
              key={item.step}
              type="button"
              onClick={() => setPlannerStep(item.step)}
              className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors ${
                active
                  ? 'border-indigo-600 bg-indigo-50/90 text-indigo-950 shadow-2xs'
                  : 'border-transparent bg-slate-50/70 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : completed
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-700'
                }`}
              >
                {item.step}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold">{item.title}</div>
                <div className="truncate text-[11px] text-slate-500">{item.subtitle}</div>
              </div>
            </button>
          );
        })}
      </div>

      <SectionCard
        tone="indigo"
        leadingVisual={
          <BrandBenefitBadge variant="ki-planung" className="h-11 w-11 shrink-0 drop-shadow-2xs" />
        }
        title={tr('KI-Routenoptimierung starten')}
        subtitle={tr('Alle Schüler-, Filial- und Sonderort-Daten werden vor dem OpenRouter-Aufruf auf dem EU-Server DSGVO-konform pseudonymisiert (S#, F#, X#).')}
        action={
          <>
            <ContextHelpLink category="ai-planner" />
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" /> {tr('EU-Proxy aktiv')}</span>
          </>
        }
      >
        <form noValidate onSubmit={(e) => void handleGenerate(e)} className={plannerStep === 3 ? 'hidden' : 'space-y-4'}>
          <div className={plannerStep === 1 ? 'space-y-4' : 'hidden'}>
          <div className="space-y-4 rounded-xl border border-indigo-200/75 bg-indigo-50/35 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold tracking-wide text-indigo-900 uppercase">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                  1
                </span>
                <span>{tr('Zeitraum & Fahrten-Kategorien')}</span>
              </div>
              {aiLimits.maxPlanningDays > 0 && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold normal-case ring-1 ${
                    daysExceeded
                      ? 'bg-rose-50 text-rose-800 ring-rose-200'
                      : 'bg-white text-indigo-800 ring-indigo-200'
                  }`}
                >
                  {selectedDaysCount > 0 ? `${selectedDaysCount} / ` : ''}max.{' '}
                  {aiLimits.maxPlanningDays} {tr('Tage pro Lauf')}</span>
              )}
            </div>

            {daysExceeded && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                <span>
                  {tr('Der Zeitraum umfasst')}{' '}<strong>{selectedDaysCount} {tr('Kalendertage')}</strong> {tr('(zulässig: maximal')}{' '}<strong>{aiLimits.maxPlanningDays} {tr('Tage')}</strong> {tr('pro KI-Planungslauf).')}</span>
                <button
                  type="button"
                  onClick={() =>
                    setRangeEnd(addDaysIsoLocal(rangeStart, Math.max(0, aiLimits.maxPlanningDays - 1)))
                  }
                  className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                >
                  {tr('Auf')}{' '}{aiLimits.maxPlanningDays} {tr('Tage kürzen')}</button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {tr('Zeitraum von')}</label>
                <input
                  type="date"
                  required
                  min={minDate}
                  value={rangeStart}
                  onChange={(e) => {
                    const next = e.target.value;
                    setRangeStart(next);
                    if (next && rangeEnd && next > rangeEnd) {
                      setRangeEnd(next);
                    }
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {tr('Zeitraum bis')}</label>
                <input
                  type="date"
                  required
                  min={rangeStart >= minDate ? rangeStart : minDate}
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const res = getRemainingCurrentWeekRange(
                      todayIso(),
                      workspace.workRules.activeDays,
                    );
                    setRangeStart(res.start);
                    setRangeEnd(res.end);
                    if (res.shiftedToNextWeek) {
                      pushToast(
                        'info',
                        'In dieser Woche liegen ab morgen keine aktiven Arbeitstage mehr — nächste Woche wurde ausgewählt.',
                      );
                    }
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {tr('Diese Woche')}</button>
                <button
                  type="button"
                  onClick={() => {
                    const res = getNextWorkWeekRange(todayIso(), workspace.workRules.activeDays);
                    setRangeStart(res.start);
                    setRangeEnd(res.end);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {tr('Nächste Woche')}</button>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              {tr('Hinweis: Keine Planung für vergangene Tage. „Diese Woche“ wählt die Restwoche ab morgen.')}</p>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 font-medium text-teal-900">
                <Home className="h-3.5 w-3.5 text-teal-700" />
                {workspace.instructorProfile.endOfDayAnchorEnabled !== false ? (
                  <>
                    {tr('Tagesend-Zielort-Anker:')}{' '}<strong>
                      {workspace.instructorProfile.endOfDayAnchorType === 'branch'
                        ? tr('Filiale')
                        : workspace.instructorProfile.endOfDayAnchorType === 'vehicle_home'
                          ? 'Fahrzeug-Stellplatz'
                          : workspace.instructorProfile.endOfDayAnchorType === 'custom'
                            ? workspace.instructorProfile.endOfDayAnchorAddress || 'Wunschadresse'
                            : 'Wohnort Fahrlehrer'}
                    </strong>{' '}
                    ({workspace.instructorProfile.endOfDayWeight === 'high'
                      ? tr('Stark')
                      : workspace.instructorProfile.endOfDayWeight === 'low'
                        ? 'Leicht'
                        : 'Mittel'})
                  </>
                ) : (
                  <span>{tr('Tagesend-Zielort-Anker: Ausgeschaltet')}</span>
                )}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 font-medium text-indigo-900">
                <Moon className="h-3.5 w-3.5 text-indigo-700" />
                {tr('Nachtfahrten:')}{' '}
                <strong>
                  {workspace.school?.nightRideRuleMode === 'after_sunset'
                    ? tr('ab Sonnenuntergang')
                    : tr('ab bürgerl. Dämmerung')}
                </strong>
                {(workspace.school?.nightRideOffsetMinutes ?? 0) !== 0
                  ? tr('({{v0}}{{v1}} Min.)', { v0: (workspace.school?.nightRideOffsetMinutes ?? 0) > 0 ? '+' : '', v1: workspace.school?.nightRideOffsetMinutes })
                  : ''}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 font-medium text-emerald-900">
                {tr('Sonderfahrten-Blöcke: ÜL')}{' '}{specialPreferredUnits.overland} {tr('· AB')}{' '}
                {specialPreferredUnits.highway} {tr('· NF')}{' '}{specialPreferredUnits.night} {tr('Einh. (')}{' '}{specialChainMode === 'strict_bundled' ? tr('Strikt') : tr('Bevorzugt')})
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-violet-200/80 bg-violet-50/35 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-violet-950 uppercase">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[11px] font-bold text-white">
                  2
                </span>
                <span>
                  {tr('Wochen-Blocker & Theorieunterricht für diesen Planungszeitraum prüfen / ergänzen')}</span>
              </div>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-200">
                {rangeTimeBlocks.length === 1
                  ? tr('1 Blocker im Zeitraum')
                  : tr('{{v0}} Blocker im Zeitraum', { v0: rangeTimeBlocks.length })}
              </span>
            </div>

            <p className="mb-3 text-xs text-slate-600">
              {tr('Flexible Zeitblöcke (z. B. wechselnde Theoriekurse, Besprechungen) sperren den Fahrlehrer inklusive Pufferzeit für praktische KI-Fahrten und setzen optional einen Filial-Anker. Theoriezeiten zählen')}{' '}<strong>nicht</strong> {tr('auf das 495-Min.-FahrlG-Praxiskonto.')}</p>

            {rangeTimeBlocks.length === 0 && (
              <div
                className={`mb-3 flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${
                  confirmedNoTimeBlocks
                    ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                    : 'border-amber-300 bg-amber-50/90 text-amber-950'
                }`}
              >
                <div className="flex items-start gap-2 text-xs">
                  {confirmedNoTimeBlocks ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  )}
                  <div>
                    <div className="font-semibold">
                      {confirmedNoTimeBlocks
                        ? tr('Keine Wochen-Blocker nötig — Planung erfolgt bewusst ohne Theorie-Sperrzeiten.')
                        : tr('Für diesen Zeitraum sind noch 0 Wochen-Blocker (z. B. Theorieunterricht) eingetragen.')}
                    </div>
                    {!confirmedNoTimeBlocks && (
                      <div className="mt-0.5 text-[11px] text-amber-900">
                        {tr('Sanfte Erinnerung: Falls diese Woche Theorieunterricht oder eine Filial-Sperrzeit ansteht, am besten vorab ergänzen — sonst einfach als „Keine Blocker nötig“ bestätigen.')}</div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmedNoTimeBlocks((v) => !v)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    confirmedNoTimeBlocks
                      ? 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100'
                      : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{confirmedNoTimeBlocks ? tr('Hinweis wieder zeigen') : tr('Keine Blocker nötig')}</span>
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {SCHEDULE_TIME_BLOCK_QUICK_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => openNewTimeBlockModal(preset)}
                  className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-violet-900 hover:bg-violet-100"
                >
                  <Plus className="h-3 w-3" />
                  <span>{preset.chipLabel}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => openNewTimeBlockModal()}
                className="inline-flex items-center gap-1 rounded-lg bg-violet-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{tr('Eigener Zeitblock')}</span>
              </button>
              <button
                type="button"
                onClick={handleLoadPrevWeekDrafts}
                disabled={loadingPrevDrafts}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {loadingPrevDrafts ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{tr('Blöcke der Vorwoche als Entwurf laden')}</span>
              </button>
            </div>

            {prevWeekDrafts && (
              <div className="mt-3 rounded-xl border border-violet-300 bg-white p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-violet-950">
                      {tr('Entwurf aus Vorwoche (')}{formatDateDe(prevWeekDrafts.sourceRangeStart)} –{' '}
                      {formatDateDe(prevWeekDrafts.sourceRangeEnd)} {tr('→ +7 Tage)')}</div>
                    <p className="text-[11px] text-slate-600">
                      {tr('Uhrzeiten/Filialen prüfen, gewünschte Einträge anhaken und übernehmen.')}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPrevWeekDrafts(null);
                        setSelectedPrevDraftIds([]);
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                    >
                      {tr('Schließen')}</button>
                    <button
                      type="button"
                      onClick={handleApplyPrevWeekDrafts}
                      disabled={applyingPrevDrafts || selectedPrevDraftIds.length === 0}
                      className="inline-flex items-center gap-1 rounded-lg bg-violet-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
                    >
                      {applyingPrevDrafts && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{tr('Übernehmen (')}{selectedPrevDraftIds.length})</span>
                    </button>
                  </div>
                </div>
                <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                  {prevWeekDrafts.items.map((draft) => {
                    const checked = selectedPrevDraftIds.includes(draft.sourceBlockId);
                    const bName =
                      draft.branchName ||
                      (draft.branchId ? branchNameById.get(draft.branchId) : null);
                    const draftConflicts = findLocalRidesConflictingWithBlock({
                      block: {
                        instructorId: draft.instructorId,
                        blockDate: draft.targetDate,
                        startTime: draft.startTime,
                        endTime: draft.endTime,
                        bufferBeforeMin: draft.bufferBeforeMin,
                        bufferAfterMin: draft.bufferAfterMin,
                      },
                      lessons: schoolLessons,
                      students: workspace.students,
                    });
                    return (
                      <label
                        key={draft.sourceBlockId}
                        className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                          checked
                            ? 'border-violet-300 bg-violet-50/70'
                            : 'border-slate-200 bg-slate-50/50 opacity-75'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={draft.duplicateInTargetRange}
                            onChange={() =>
                              setSelectedPrevDraftIds((prev) =>
                                prev.includes(draft.sourceBlockId)
                                  ? prev.filter((id) => id !== draft.sourceBlockId)
                                  : [...prev, draft.sourceBlockId],
                              )
                            }
                          />
                          <span className="font-semibold text-slate-900">
                            {formatDateDe(draft.targetDate)} · {draft.startTime}–{draft.endTime}
                          </span>
                          <span className="text-slate-700">{draft.title}</span>
                          {bName && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">
                              <Building2 className="h-2.5 w-2.5" />
                              {bName}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {draft.duplicateInTargetRange && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              {tr('Bereits eingetragen')}</span>
                          )}
                          {draftConflicts.length > 0 && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                              {draftConflicts.length} {tr('Fahrt-Konflikt(e)')}</span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {rangeTimeBlocks.length > 0 && (
              <div className="mt-3 space-y-2">
                {rangeTimeBlocks.map((block) => {
                  const win = computeEffectiveBlockWindow(block);
                  const bName = block.branchId ? branchNameById.get(block.branchId) : null;
                  const conflicts = findLocalRidesConflictingWithBlock({
                    block: {
                      instructorId: block.instructorId,
                      blockDate: block.blockDate,
                      startTime: block.startTime,
                      endTime: block.endTime,
                      bufferBeforeMin: block.bufferBeforeMin,
                      bufferAfterMin: block.bufferAfterMin,
                    },
                    lessons: schoolLessons,
                    students: workspace.students,
                  });
                  return (
                    <div
                      key={block.id}
                      className={`flex flex-col gap-2 rounded-xl border p-2.5 sm:flex-row sm:items-center sm:justify-between ${
                        SCHEDULE_TIME_BLOCK_BADGE_CLASSES[block.blockCategory]
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-white/85 px-1.5 py-0.5 text-[10px] font-bold uppercase ring-1 ring-black/10">
                            {tr(SCHEDULE_TIME_BLOCK_CATEGORY_SHORT[block.blockCategory])}
                          </span>
                          <span className="font-bold">{block.title}</span>
                          {!block.instructorId && (
                            <span className="rounded-full bg-purple-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                              {tr('Fahrschulweit')}</span>
                          )}
                          {bName && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-medium text-slate-800 ring-1 ring-black/10">
                              <Building2 className="h-3 w-3" />
                              {bName}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] opacity-90">
                          <span className="font-semibold">
                            {formatDateDe(block.blockDate)} · {block.startTime}–{block.endTime} {tr('Uhr')}</span>
                          {(block.bufferBeforeMin > 0 || block.bufferAfterMin > 0) && (
                            <span>
                              {tr('(KI-Sperrzeit mit Puffer:')}{' '}{win.effectiveStartTime}–
                              {win.effectiveEndTime})
                            </span>
                          )}
                          {conflicts.length > 0 && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-950">
                              <AlertTriangle className="h-3 w-3" />
                              {tr('Überschneidet')}{' '}{conflicts.length} {tr('bestehende Fahrt(en)')}</span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setTimeBlockModalState({ isOpen: true, initialBlock: block })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-black/15 bg-white/90 px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-white"
                          title={tr('Zeitblock bearbeiten')}
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>{tr('Bearbeiten')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRangeTimeBlock(block)}
                          disabled={deletingTimeBlockId === block.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white/90 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          title={tr('Zeitblock löschen')}
                        >
                          {deletingTimeBlockId === block.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {(() => {
              const effInstrId = workspace.instructorProfile.id;
              const availRules = workspace.vehicleAvailabilityRules ?? [];
              const sharedVehicles = workspace.vehicles.filter(
                (v) => v.isActive && v.availabilityMode === 'scheduled_windows',
              );
              if (sharedVehicles.length === 0) return null;

              const rangeDates: string[] = [];
              if (rangeStart && rangeEnd && rangeEnd >= rangeStart) {
                let cur = rangeStart;
                let guard = 0;
                while (cur <= rangeEnd && guard < 35) {
                  rangeDates.push(cur);
                  cur = addDaysIsoLocal(cur, 1);
                  guard += 1;
                }
              }

              const manualPkws = workspace.vehicles.filter(
                (v) =>
                  v.isActive &&
                  v.vehicleType === 'car_manual' &&
                  (!v.usedPrivately ||
                    v.defaultInstructorId === effInstrId ||
                    v.instructorId === effInstrId),
              );
              const allManualRestricted =
                manualPkws.length > 0 &&
                manualPkws.every((v) => v.availabilityMode === 'scheduled_windows');
              const anyManualAvailInRange =
                rangeDates.length > 0 &&
                manualPkws.some((v) =>
                  v.availabilityMode !== 'scheduled_windows'
                    ? true
                    : rangeDates.some(
                        (d) =>
                          getEffectiveVehicleAllowedWindowsForDate({
                            vehicle: v,
                            rules: availRules,
                            instructorId: effInstrId,
                            dateIso: d,
                          }).length > 0,
                      ),
                );

              const targetPool =
                selectedStudentIds.length > 0
                  ? activeStudents.filter((s) => selectedStudentIds.includes(s.id))
                  : favoriteStudents.length > 0
                    ? favoriteStudents
                    : activeStudents;
              const b197From = workspace.workRules.b197ManualFromLesson ?? 5;
              const b197Count = workspace.workRules.b197ManualLessonCount;
              const needingManualCount = targetPool.filter((s) => {
                if (s.licenseClass === 'B') return true;
                if (s.licenseClass !== 'B197') return false;
                const nextNum = (s.completedRegularUnits ?? s.completedLessonsCount) + 1;
                const sw = Math.max(1, s.b197SwitchAtLesson ?? b197From);
                return nextNum >= sw && (b197Count === null || nextNum < sw + b197Count);
              }).length;

              let earliestNextManual: { vehicle: VehicleDto; date: string; isoWeek: number } | null =
                null;
              if (allManualRestricted && !anyManualAvailInRange && rangeEnd) {
                for (const mv of manualPkws) {
                  const nxt = findNextAvailableDateForVehicle({
                    vehicle: mv,
                    rules: availRules,
                    instructorId: effInstrId,
                    afterDateIso: rangeEnd,
                  });
                  if (nxt && (!earliestNextManual || nxt.date < earliestNextManual.date)) {
                    earliestNextManual = { vehicle: mv, date: nxt.date, isoWeek: nxt.isoWeek };
                  }
                }
              }

              return (
                <div className="mt-3 space-y-2">
                  {allManualRestricted && !anyManualAvailInRange && needingManualCount > 0 && (
                    <div className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50/90 p-3 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-2">
                        <Repeat className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <div>
                          <div className="font-semibold">
                            {tr('Schaltwagen-Hinweis: Im gewählten Zeitraum ist kein Schaltwagen für Sie zugewiesen')}</div>
                          <div className="mt-0.5 text-[11px] text-amber-900">
                            {needingManualCount} {tr('Schüler der Klasse B / B197 (Schaltphase) in der Auswahl')}{' '}
                            {earliestNextManual
                              ? tr('· Nächste Schaltwagen-Zuweisung ({{v0}}): ab KW {{v1}} ({{v2}})', { v0: earliestNextManual.vehicle.code, v1: earliestNextManual.isoWeek, v2: formatDateDe(earliestNextManual.date) })
                              : tr('· Keine Schaltwagen-Freigabe in den nächsten 8 Wochen hinterlegt')}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAvailabilityModalVehicle(manualPkws[0])}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
                      >
                        <Repeat className="h-3.5 w-3.5" />
                        <span>{tr('Zeiten / Tausch prüfen')}</span>
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-[11px] text-slate-700">
                    <Repeat className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                    <span className="font-semibold">{tr('Geteilte Pool-Fahrzeuge:')}</span>
                    {sharedVehicles.map((sv) => {
                      const daysAssigned = rangeDates.filter(
                        (d) =>
                          getEffectiveVehicleAllowedWindowsForDate({
                            vehicle: sv,
                            rules: availRules,
                            instructorId: effInstrId,
                            dateIso: d,
                          }).length > 0,
                      ).length;
                      return (
                        <button
                          key={sv.id}
                          type="button"
                          onClick={() => setAvailabilityModalVehicle(sv)}
                          className={`rounded-md border px-2 py-0.5 font-semibold transition-colors ${
                            daysAssigned > 0
                              ? 'border-teal-200 bg-teal-50 text-teal-900 hover:bg-teal-100'
                              : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {sv.code}: {daysAssigned}/{rangeDates.length} {tr('Tage zugewiesen')}</button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setPlannerStep(2)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-800"
            >
              <span>{tr('Weiter zu Schritt 2: Schüler & Optionen →')}</span>
            </button>
          </div>
          </div>

          <div className={plannerStep === 2 ? 'space-y-4' : 'hidden'}>
          <div className="rounded-xl border border-teal-200/75 bg-teal-50/35 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-teal-900 uppercase">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                  3
                </span>
                <span>
                  {selectedStudentIds.length > 0
                    ? tr('Fahrschüler-Auswahl ({{v0}} manuell ausgewählt)', { v0: selectedStudentIds.length })
                    : favoriteStudents.length > 0
                      ? `Fahrschüler-Auswahl (leer = ${favoriteStudents.length} Favoriten von ${workspace.instructorProfile.fullName})`
                      : `Fahrschüler-Auswahl (leer = alle ${activeStudents.length} aktiven Schüler)`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {aiLimits.maxStudentsPerPlan > 0 && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                      studentsExceeded
                        ? 'bg-rose-50 text-rose-800 ring-rose-200'
                        : 'bg-white text-teal-800 ring-teal-200'
                    }`}
                  >
                    {effectiveStudentCount} / max. {aiLimits.maxStudentsPerPlan} {tr('pro KI-Lauf')}</span>
                )}
                {schoolInstructors.length > 1 && (
                  <div className="inline-flex rounded-lg border border-teal-200 bg-white p-0.5 text-[11px]">
                    {(
                      [
                        { id: 'all', label: `Alle (${activeStudents.length})` },
                        { id: 'favorites', label: `Meine Favoriten (${favoriteStudents.length})` },
                        {
                          id: 'colleagues',
                          label: `Vertretung / Kollegen (${activeStudents.length - favoriteStudents.length})`,
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStudentPoolFilter(opt.id)}
                        className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                          studentPoolFilter === opt.id
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setOnlyIntensiveFilter((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    onlyIntensiveFilter
                      ? 'border-amber-400 bg-amber-100 text-amber-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-amber-50'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5 text-amber-600" />
                  <span>{tr('Nur Intensiv-/Ferienschüler (')}{intensiveInRangeCount})</span>
                </button>
                {selectedStudentIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedStudentIds([])}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    {tr('Auswahl leeren')}</button>
                )}
              </div>
            </div>
            {schoolInstructors.length > 1 && selectedStudentIds.length === 0 && (
              <p className="mb-2.5 text-[11px] text-teal-900/80">
                {tr('Ohne Einzelauswahl plant die KI automatisch')}{' '}
                {favoriteStudents.length > 0
                  ? tr('die {{v0}} als Favorit (★) markierten Schüler von {{v1}}', { v0: favoriteStudents.length, v1: workspace.instructorProfile.fullName })
                  : tr('alle aktiven Schüler der Fahrschule')}
                {tr('. Für Urlaubs- oder Krankheitsvertretung einfach zusätzliche Schüler anklicken.')}</p>
            )}
            {aiLimits.maxStudentsPerPlan > 0 &&
              activeStudents.length > aiLimits.maxStudentsPerPlan &&
              !studentsExceeded && (
                <p className="mb-2 text-[11px] text-teal-900/75">
                  {tr('Hinweis: Das Limit von maximal')}{' '}{aiLimits.maxStudentsPerPlan} {tr('Schülern gilt nur')}{' '}
                  <strong>{tr('pro KI-Planungslauf')}</strong> {tr('– in Ihrer Fahrschule können beliebig viele Schüler verwaltet werden.')}</p>
              )}
            {studentsExceeded && (
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                <span>
                  {tr('Für diesen Lauf wären')}{' '}<strong>{effectiveStudentCount} {tr('Schüler')}</strong> {tr('aktiv (maximal zulässig pro KI-Planungslauf:')}{' '}<strong>{aiLimits.maxStudentsPerPlan}</strong>
                  {tr('). Der gesamte Schülerbestand bleibt natürlich unberührt – bitte Planung in zwei Läufe aufteilen.')}</span>
                <button
                  type="button"
                  onClick={selectTopStudentsForPlan}
                  className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                >
                  {tr('Erste')}{' '}{aiLimits.maxStudentsPerPlan}{' '}
                  {favoriteStudents.length > 0 ? tr('Favoriten') : tr('Schüler')} {tr('auswählen')}</button>
              </div>
            )}
            {missingGpsCount > 0 && (
              <div className="mb-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {tr('Hinweis:')}{' '}{missingGpsCount}{' '}
                {missingGpsCount === 1
                  ? tr('aktiver Fahrschüler hat')
                  : tr('aktive Fahrschüler haben')}{' '}
                {tr('noch keine GPS-Koordinaten — diese werden beim Start der KI-Planung automatisch über OSM ermittelt.')}</div>
            )}

            {availabilityCoverage && availabilityCoverage.totalSelected > 0 && (
              <div
                className={`mb-2.5 rounded-xl border px-3 py-2 text-xs ${
                  availabilityCoverage.missingCount === 0
                    ? 'border-emerald-200 bg-emerald-50/75 text-emerald-900'
                    : 'border-amber-200 bg-amber-50/75 text-amber-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {availabilityCoverage.coveredCount} von {availabilityCoverage.totalSelected}{' '}
                      {tr('ausgewählten Schülern haben Zeitfenster (oder ihr Wochenkontingent) für')}{' '}
                      {availabilityCoverage.weekKey} hinterlegt
                    </span>
                    {loadingCoverage && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" />
                    )}
                    {availabilityCoverage.missingCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowMissingCoverageDetails((v) => !v)}
                        className="rounded-md bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200 hover:bg-white"
                      >
                        {showMissingCoverageDetails
                          ? tr('Liste ausblenden')
                          : tr('{{v0}} fehlend anzeigen', { v0: availabilityCoverage.missingCount })}
                      </button>
                    )}
                  </div>
                  {availabilityCoverage.missingCount > 0 && (
                    <button
                      type="button"
                      disabled={
                        sendingMissingReminders || availabilityCoverage.remindableCount === 0
                      }
                      onClick={async () => {
                        setSendingMissingReminders(true);
                        try {
                          const res = await apiSendMissingAvailabilityReminders({
                            rangeStart,
                            rangeEnd,
                            selectedStudentIds:
                              selectedStudentIds.length > 0 ? selectedStudentIds : undefined,
                          });
                          setAvailabilityCoverage(res.coverage);
                          pushToast(
                            'success',
                            res.enqueuedCount > 0
                              ? `${res.enqueuedCount} Zeitfenster-Erinnerung(en) werden per E-Mail versendet.`
                              : 'Keine versendbaren E-Mail-Erinnerungen (fehlendes Portal/Opt-Out).',
                          );
                        } catch (err) {
                          pushToast(
                            'error',
                            err instanceof Error
                              ? err.message
                              : 'Erinnerungen konnten nicht versendet werden.',
                          );
                        } finally {
                          setSendingMissingReminders(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-2xs hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {sendingMissingReminders ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Mail className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {availabilityCoverage.remindableCount > 0
                          ? tr('Jetzt {{v0}} säumige Schüler erinnern', { v0: availabilityCoverage.remindableCount })
                          : tr('Keine E-Mail-Adresse / Opt-Out')}
                      </span>
                    </button>
                  )}
                </div>

                {showMissingCoverageDetails && availabilityCoverage.missingStudents.length > 0 && (
                  <div className="mt-2 grid grid-cols-1 gap-1.5 border-t border-amber-200/70 pt-2 sm:grid-cols-2">
                    {availabilityCoverage.missingStudents.map((ms) => (
                      <div
                        key={ms.studentId}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white/85 px-2.5 py-1 text-[11px] text-slate-700"
                      >
                        <span className="font-semibold text-slate-900">{ms.fullName}</span>
                        <span className="text-slate-500">
                          {ms.skipReason
                            ? ms.skipReason
                            : ms.alreadyRemindedThisWeek
                              ? 'Bereits erinnert (erneut möglich)'
                              : 'E-Mail bereit'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {visibleStudents.map((s) => {
                const checked = selectedStudentIds.includes(s.id);
                const isFav = Boolean(s.isFavorite);
                const hasColleagueBooking = colleagueBookedStudentIds.has(s.id);
                const activeIntensivePeriods = findActiveIntensivePeriodsForRange(
                  s.intensivePeriods,
                  rangeStart,
                  rangeEnd,
                );
                const activeIntensive = activeIntensivePeriods[0] ?? null;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleStudent(s.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                      checked
                        ? 'border-teal-600 bg-white text-teal-900 ring-2 ring-teal-500/35'
                        : isFav
                          ? 'border-amber-200 bg-amber-50/45 text-slate-800 hover:bg-amber-50'
                          : 'border-slate-200 bg-white/80 text-slate-700 hover:bg-white'
                    }`}
                  >
                    {isFav && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />}
                    <span>
                      {s.fullName} ({s.licenseClass})
                    </span>
                    {activeIntensive && (
                      <span
                        title={`${activeIntensive.title}: ${formatDateDe(activeIntensive.startDate)}–${formatDateDe(activeIntensive.endDate)} · ${activeIntensive.intensiveUnitsPerWeek} Std./Wo.`}
                        className="inline-flex items-center gap-0.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 ring-1 ring-amber-300"
                      >
                        <Flame className="h-3 w-3 text-amber-600" />
                        {tr('Intensiv / Ferien')}</span>
                    )}
                    {s.practicalExamStatus === 'scheduled' && s.examCountdown && (
                      <span
                        title={tr('Praktische Prüfung am {{v0}} · Soll: {{v1}} Std./Wo.', { v0: s.examCountdown.examDateIso ?? '', v1: s.examCountdown.requiredUnitsPerWeek.toFixed(1).replace('.', ',') })}
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1 ${
                          s.examCountdown.readinessStatus === 'critical_bottleneck'
                            ? 'bg-rose-50 text-rose-800 ring-rose-200'
                            : s.examCountdown.readinessStatus === 'tight'
                              ? 'bg-amber-50 text-amber-800 ring-amber-200'
                              : 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                        }`}
                      >
                        {tr('Prüf.')}{' '}{s.examCountdown.daysUntilExam ?? '?'}T
                      </span>
                    )}
                    <VehicleBadge
                      code={s.nextLessonVehicle.vehicleCode}
                      vehicleType={s.nextLessonVehicle.vehicleType}
                      secondaryCode={s.nextLessonVehicle.secondaryVehicleCode}
                      secondaryVehicleType={s.nextLessonVehicle.secondaryVehicleType}
                      transmission={s.nextLessonVehicle.transmission}
                      compact
                    />
                    {hasColleagueBooking && (
                      <span
                        title={tr('Im gewählten Zeitraum bereits bei einem Kollegen verplant')}
                        className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200"
                      >
                        {tr('Kollege')}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => setAdvancedOptionsOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-3 bg-slate-50/80 px-4 py-2.5 text-start hover:bg-slate-100/70"
            >
              <div>
                <div className="text-xs font-bold text-slate-800">
                  {tr('Erweiterte KI-Optionen (Blockgröße, Kategorien & Sonderfahrten-Ketten)')}</div>
                <div className="text-[11px] text-slate-500">
                  {tr('Max.')}{' '}{maxBlockUnits} {tr('Std. (')}{maxBlockUnits * 45} {tr('Min.) ·')}{' '}{enabledCategories.length}{' '}
                  {tr('Kategorien ·')}{' '}{specialChainMode === 'strict_bundled' ? tr('Strikt gebündelt') : tr('Bevorzugt gebündelt')}
                </div>
              </div>
              {advancedOptionsOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
              )}
            </button>

            {advancedOptionsOpen && (
              <div className="space-y-3 border-t border-slate-100 p-4">
                <div className="rounded-xl border border-indigo-200/70 bg-white/85 p-3.5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-xs font-semibold text-slate-700">
                        {tr('Maximale Blockgröße (nacheinander)')}</div>
                      <p className="text-[11px] text-slate-500">
                        {tr('Begrenzt einzelne und nahtlos gebündelte Fahrstunden (à 45 Min.) pro Schüler.')}</p>
                    </div>
                    <div
                      className="inline-flex shrink-0 flex-wrap gap-1.5"
                      role="group"
                      aria-label={tr('Maximale Blockgröße')}
                    >
                      {MAX_BLOCK_UNIT_OPTIONS.map((units) => {
                        const active = maxBlockUnits === units;
                        return (
                          <button
                            key={units}
                            type="button"
                            onClick={() => setMaxBlockUnits(units)}
                            className={`rounded-xl border px-3 py-1.5 text-left transition-colors ${
                              active
                                ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="text-xs font-bold">{units} {tr('Std.')}</div>
                            <div
                              className={`text-[10px] ${
                                active ? 'text-indigo-100' : 'text-slate-500'
                              }`}
                            >
                              max. {units * 45} {tr('Min.')}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-indigo-200/70 bg-white/85 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {tr('Fahrten-Kategorien für diese KI-Planung')}</span>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={preferSpecialBlocks}
                        onChange={(e) => setPreferSpecialBlocks(e.target.checked)}
                      />
                      <span>{tr('Sonderfahrten bevorzugt als Verbundblock bündeln')}</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ALL_RIDE_CATEGORIES.map((cat) => {
                      const checked = enabledCategories.includes(cat);
                      return (
                        <label
                          key={cat}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                            checked
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCategory(cat)}
                          />
                          <span>
                            {tr(RIDE_CATEGORY_LABELS[cat])}
                            {cat === 'night' ? tr('(nutzt saisonale Dunkelzeiten)') : ''}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {preferSpecialBlocks &&
                    enabledCategories.some((c) => c === 'overland' || c === 'highway' || c === 'night') && (
                      <div className="mt-3 space-y-2 border-t border-slate-200/80 pt-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-700">
                            {tr('Ketten- & Blockungs-Regel für Sonderfahrten')}</span>
                          <select
                            value={specialChainMode}
                            onChange={(e) =>
                              setSpecialChainMode(e.target.value as SpecialRideChainMode)
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                          >
                            <option value="prefer_bundled">{tr('Bevorzugt gebündelt')}</option>
                            <option value="strict_bundled">{tr('Strikt gebündelt')}</option>
                          </select>
                        </div>
                        <div className="flex flex-wrap gap-3 text-[11px]">
                          {enabledCategories.includes('overland') && (
                            <label className="inline-flex items-center gap-1.5 font-medium text-emerald-900">
                              <span>{tr('Überland-Block:')}</span>
                              <select
                                value={specialPreferredUnits.overland}
                                onChange={(e) =>
                                  setSpecialPreferredUnits((p) => ({
                                    ...p,
                                    overland: Number(e.target.value),
                                  }))
                                }
                                className="rounded-lg border border-emerald-300 bg-emerald-50/60 px-2 py-0.5 text-xs font-semibold"
                              >
                                {SPECIAL_RIDE_UNIT_RANGES.overland.map((u) => (
                                  <option key={u} value={u}>
                                    {u} {tr('Einh. (')}{u * 45} {tr('Min.)')}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          {enabledCategories.includes('highway') && (
                            <label className="inline-flex items-center gap-1.5 font-medium text-sky-900">
                              <span>{tr('Autobahn-Block:')}</span>
                              <select
                                value={specialPreferredUnits.highway}
                                onChange={(e) =>
                                  setSpecialPreferredUnits((p) => ({
                                    ...p,
                                    highway: Number(e.target.value),
                                  }))
                                }
                                className="rounded-lg border border-sky-300 bg-sky-50/60 px-2 py-0.5 text-xs font-semibold"
                              >
                                {SPECIAL_RIDE_UNIT_RANGES.highway.map((u) => (
                                  <option key={u} value={u}>
                                    {u} {tr('Einh. (')}{u * 45} {tr('Min.)')}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          {enabledCategories.includes('night') && (
                            <label className="inline-flex items-center gap-1.5 font-medium text-indigo-900">
                              <span>{tr('Nacht-Block:')}</span>
                              <select
                                value={specialPreferredUnits.night}
                                onChange={(e) =>
                                  setSpecialPreferredUnits((p) => ({
                                    ...p,
                                    night: Number(e.target.value),
                                  }))
                                }
                                className="rounded-lg border border-indigo-300 bg-indigo-50/60 px-2 py-0.5 text-xs font-semibold"
                              >
                                {SPECIAL_RIDE_UNIT_RANGES.night.map((u) => (
                                  <option key={u} value={u}>
                                    {u} {tr('Einh. (')}{u * 45} {tr('Min.)')}</option>
                                ))}
                              </select>
                            </label>
                          )}
                        </div>
                        {maxBlockUnits === 1 && (
                          <p className="text-[11px] font-medium text-amber-700">
                            {tr('Hinweis: Da oben „Maximale Blockgröße = 1 Std.“ gewählt ist, werden alle Fahrten für diesen Lauf auf 45 Min. begrenzt.')}</p>
                        )}
                      </div>
                    )}
                </div>
              </div>
            )}
          </section>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold tracking-wide text-slate-800 uppercase">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-700 text-[11px] font-bold text-white">
                  4
                </span>
                <span>{tr('Optionaler Hinweis & Berechnung starten')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium normal-case">
                <span className="rounded-full bg-white px-2 py-0.5 text-slate-600 ring-1 ring-slate-200">
                  {tr('Timeout:')}{' '}{aiLimits.timeoutSeconds} s
                </span>
                {aiLimits.maxRunsPerInstructorPerDay > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 ring-1 ${
                      dailyLimitReached
                        ? 'bg-rose-50 font-semibold text-rose-800 ring-rose-200'
                        : 'bg-white text-slate-600 ring-slate-200'
                    }`}
                  >
                    {tr('Heute:')}{' '}{aiLimits.todayRunsUsed ?? 0}/{aiLimits.maxRunsPerInstructorPerDay} {tr('Läufe')}</span>
                )}
                {aiLimits.monthlyTokenBudgetPerSchool > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 ring-1 ${
                      monthlyBudgetReached
                        ? 'bg-rose-50 font-semibold text-rose-800 ring-rose-200'
                        : 'bg-white text-slate-600 ring-slate-200'
                    }`}
                  >
                    {tr('Monat Schule:')}{' '}
                    {(aiLimits.monthTokensUsedSchool ?? 0).toLocaleString('de-DE')} /{' '}
                    {aiLimits.monthlyTokenBudgetPerSchool.toLocaleString('de-DE')} {tr('Tokens')}</span>
                )}
              </div>
            </div>

            {hasHardLimitBlock && (
              <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                {dailyLimitReached
                  ? tr('Das Tageslimit von {{v0}} KI-Planungsläufen ist heute erreicht.', { v0: aiLimits.maxRunsPerInstructorPerDay })
                  : monthlyBudgetReached
                    ? `Das monatliche Token-Budget dieser Fahrschule (${aiLimits.monthlyTokenBudgetPerSchool.toLocaleString('de-DE')} Tokens) ist ausgeschöpft.`
                    : daysExceeded
                      ? `Zeitraum überschreitet ${aiLimits.maxPlanningDays} Tage — bitte oben in Schritt 1 kürzen.`
                      : `Mehr als ${aiLimits.maxStudentsPerPlan} Schüler aktiv — bitte oben in Schritt 2 auf max. ${aiLimits.maxStudentsPerPlan} eingrenzen.`}
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  {tr('Regieanweisung an den KI-Planer (wird vor Übertragung anonymisiert)')}</label>
                <input
                  type="text"
                  value={customInstruction}
                  onChange={(e) => setCustomInstruction(e.target.value)}
                  placeholder={tr('z. B. Nachmittags möglichst Prüfungsgebiet anfahren oder Schalt-Termine bündeln')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={isJobRunning || activeStudents.length === 0 || hasHardLimitBlock}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-800 disabled:opacity-50"
              >
                {isJobRunning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>
                  {isJobRunning ? tr('Optimiere Fahrplan…') : tr('KI-Fahrplan berechnen')}
                </span>
              </button>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPlannerStep(1)}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {tr('← Zurück zu Schritt 1')}</button>
              </div>
            </div>
          </div>
          </div>
        </form>

        {plannerStep === 3 &&
          !isJobRunning &&
          !stagedProposal &&
          aiJobState?.status !== 'failed' &&
          aiJobState?.status !== 'cancelled' && (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
              <p className="text-sm font-semibold text-slate-800">
                {tr('Aktuell liegt noch kein KI-Planvorschlag vor.')}</p>
              <p className="mt-1 text-xs text-slate-500">
                {tr('Starte in Schritt 2 eine Berechnung, um hier den Routen- und Terminvorschlag zu prüfen.')}</p>
              <button
                type="button"
                onClick={() => setPlannerStep(2)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800"
              >
                <span>{tr('← Zu Schritt 2: Planung starten')}</span>
              </button>
            </div>
          )}

        {aiJobState && aiJobState.status === 'running' && (() => {
          const activeStepIdx = getPlannerStepIndex(aiJobState.phase);
          return (
            <div className="mt-4 rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-indigo-600" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {aiJobState.phaseLabel}
                      </span>
                      {aiJobState.attempt > 1 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          {tr('Korrekturlauf')}{' '}{aiJobState.attempt - 1}/{aiJobState.maxRepairPasses || 5}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {aiJobState.phaseDetail ||
                        (aiJobState.geocodingProgress
                          ? `${aiJobState.geocodingProgress.done}/${aiJobState.geocodingProgress.total} Adressen geocodiert`
                          : aiJobState.detectedRidesCount > 0
                            ? `${aiJobState.detectedRidesCount} Fahrstunden bislang entworfen`
                            : 'Die Berechnung läuft asynchron auf dem EU-Server (kein Browser-/Proxy-Timeout).')}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-indigo-800/90">
                      {tr('Läuft im Hintergrund auf dem Server weiter – du kannst die App am Handy wechseln oder schließen und später zurückkehren.')}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-800"
                    title={
                      aiJobState.attempt > 1
                        ? tr('Aktueller Korrekturlauf startet wieder ab 0 (Gesamtlaufzeit: {{v0}})', { v0: formatClockDuration(aiJobState.elapsedMs) })
                        : tr('Aktuelle Laufzeit / Timeout pro Durchlauf')
                    }
                  >
                    <Clock className="h-3.5 w-3.5 text-indigo-600" />
                    {formatClockDuration(aiJobState.attemptElapsedMs)} /{' '}
                    {formatClockDuration(aiJobState.timeoutMs)}
                    {aiJobState.attempt > 1 && (
                      <span className="ml-0.5 text-[10px] font-normal text-slate-500">
                        {tr('(Ges.')}{' '}{formatClockDuration(aiJobState.elapsedMs)})
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => void cancelAiPlanJob()}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Square className="h-3 w-3 fill-rose-600" />
                    <span>{tr('Abbrechen')}</span>
                  </button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                {aiJobState.model && (
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                    {aiJobState.model}
                  </span>
                )}
                {aiJobState.reasoningEffort && (
                  <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800">
                    {tr('Reasoning:')}{' '}{aiJobState.reasoningEffort}
                  </span>
                )}
                {aiJobState.studentCount > 0 && (
                  <span className="rounded-md bg-teal-50 px-2 py-0.5 font-medium text-teal-800">
                    {aiJobState.studentCount} {tr('Schüler')}</span>
                )}
                {aiJobState.detectedRidesCount > 0 && (
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                    {aiJobState.detectedRidesCount} {tr('Fahrstunden entworfen')}</span>
                )}
              </div>

              <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {PLANNER_PROGRESS_STEPS.map((step, idx) => {
                  const done = idx < activeStepIdx;
                  const current = idx === activeStepIdx;
                  return (
                    <div
                      key={step.id}
                      className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                        done
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : current
                            ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                            : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : current ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600" />
                      ) : (
                        <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-slate-300" />
                      )}
                      <span className="truncate">{step.label}</span>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setShowLiveReasoning((prev) => !prev)}
                  className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/70"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span>
                      {showLiveReasoning
                        ? tr('KI-Gedankengang (Reasoning) ausblenden')
                        : tr('KI-Gedankengang (Reasoning) anzeigen')}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10.5px] font-medium text-slate-600 ring-1 ring-slate-200">
                      {aiJobState.reasoningChars.toLocaleString('de-DE')} {tr('Zeichen')}</span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-800 ring-1 ring-emerald-200">
                      {tr('DSGVO-Pseudonyme (S#/F#/V#)')}</span>
                  </span>
                  {showLiveReasoning ? (
                    <ChevronUp className="h-4 w-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500" />
                  )}
                </button>
                {showLiveReasoning && (
                  <div className="border-t border-slate-200 p-3">
                    {aiJobState.reasoningTruncated && (
                      <p className="mb-1.5 text-[11px] text-amber-800">
                        {tr('Live-Anzeige auf 64.000 Zeichen begrenzt (Stream läuft im Hintergrund weiter).')}</p>
                    )}
                    <pre
                      ref={liveReasoningPreRef}
                      className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-100"
                    >
                      {aiJobState.reasoningText.trim()
                        ? aiJobState.reasoningText
                        : 'Warte auf Reasoning-Stream vom KI-Modell… (Manche Modelle liefern Denk-Tokens erst nach Abschluss der Analyse oder senden direkt das Ergebnis.)'}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {aiJobState && (aiJobState.status === 'failed' || aiJobState.status === 'cancelled') && (
          <div
            className={`mt-4 rounded-2xl border p-4 shadow-xs ${
              aiJobState.status === 'failed'
                ? 'border-rose-200 bg-rose-50/80'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className={`mt-0.5 h-5 w-5 shrink-0 ${
                    aiJobState.status === 'failed' ? 'text-rose-600' : 'text-slate-500'
                  }`}
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {aiJobState.phaseLabel}
                    </span>
                    {aiJobState.diagnosticReportCode && (
                      <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                        {tr('Diagnose-ID:')}{' '}{aiJobState.diagnosticReportCode}
                      </span>
                    )}
                    <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200">
                      {tr('Laufzeit:')}{' '}{formatClockDuration(aiJobState.elapsedMs)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-700">
                    {aiJobState.error || 'Die KI-Planung konnte nicht abgeschlossen werden.'}
                  </p>
                  {(aiJobState.errorCode || aiJobState.httpStatus) && (
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {tr('Code:')}{' '}{aiJobState.errorCode ?? 'ERROR'}
                      {aiJobState.httpStatus ? tr('· HTTP {{v0}}', { v0: aiJobState.httpStatus }) : ''}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={clearAiJobState}
                title={tr('Meldung schließen')}
                className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {aiJobState.status === 'failed' && (
              <div className="mt-3 border-t border-rose-200/70 pt-3">
                {reportResult ? (
                  <div className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>
                      {tr('Diagnosebericht')}{' '}<code className="font-mono font-bold">{reportResult.reportCode}</code> {tr('an Admin übermittelt')}{' '}{reportResult.emailSent
                        ? tr('(E-Mail-Benachrichtigung versendet).')
                        : tr('(im Admin-Portal gespeichert).')}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      {tr('Diagnose für den Admin melden (DSGVO-anonymisiert, ohne Schüler-Klarnamen)')}</label>
                    <textarea
                      rows={2}
                      maxLength={1200}
                      value={reportNoteDraft}
                      onChange={(e) => setReportNoteDraft(e.target.value)}
                      placeholder={tr('Optionaler kurzer Hinweis, was passiert ist (bitte keine Schüler-Klarnamen eintragen)…')}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        {tr('Sendet Modell, Phasen-Timings, Fehlercode und anonymisierte Debug-Daten per Portal & E-Mail an den Admin.')}</span>
                      <button
                        type="button"
                        disabled={submittingReport}
                        onClick={() => void handleSubmitDiagnosticReport('job_failure')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                      >
                        {submittingReport ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {submittingReport ? tr('Sende Diagnose…') : tr('Diagnose an Admin senden')}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </SectionCard>

      {stagedProposal && (
        <div className="overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-xs">
          <div className="h-[3px] w-full bg-gradient-to-r from-indigo-600 via-teal-600 to-emerald-500" />
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {tr('Planungsvorschlag (')}{stagedProposal.lessons.length} {tr('Fahrstunden)')}</h3>
              <p className="mt-0.5 text-xs text-slate-600">{stagedProposal.summary}</p>
              {stagedProposal.summaryDetails?.vehicleBlocksNote &&
                !stagedProposal.summary.includes(
                  stagedProposal.summaryDetails.vehicleBlocksNote,
                ) && (
                  <p className="mt-0.5 text-xs font-medium text-teal-800">
                    {stagedProposal.summaryDetails.vehicleBlocksNote}
                  </p>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono font-semibold text-slate-700">
                {stagedProposal.usedModel}
              </span>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                {stagedProposal.routingSource === 'osrm' ? tr('OSRM-Straßenrouten') : tr('PLZ-Schätzung')}
              </span>
            </div>
          </div>

          {stagedProposal.usedFallback && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-xs text-amber-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                  <span className="font-semibold">
                    {tr('Lokaler Optimierungs-Fallback wurde aktiviert')}{' '}{stagedProposal.debugInfo?.fallbackReason
                      ? `: ${stagedProposal.debugInfo.fallbackReason}`
                      : '.'}
                  </span>
                  {stagedProposal.debugInfo?.diagnosticReportCode && (
                    <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">
                      {stagedProposal.debugInfo.diagnosticReportCode}
                    </span>
                  )}
                </div>
                {reportResult ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-900">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {tr('An Admin gemeldet (')}{reportResult.reportCode})
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowFallbackReportForm((p) => !p)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <Send className="h-3 w-3" />
                    <span>{tr('Problem / Fallback an Admin melden')}</span>
                  </button>
                )}
              </div>
              {showFallbackReportForm && !reportResult && (
                <div className="mt-2.5 space-y-2 border-t border-amber-200/80 pt-2.5">
                  <textarea
                    rows={2}
                    maxLength={1200}
                    value={reportNoteDraft}
                    onChange={(e) => setReportNoteDraft(e.target.value)}
                    placeholder={tr('Optionaler Hinweis für den Admin (DSGVO: bitte keine Schüler-Klarnamen eingeben)…')}
                    className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={submittingReport}
                      onClick={() => void handleSubmitDiagnosticReport('proposal_fallback')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-900 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>
                        {submittingReport ? tr('Sende…') : tr('Diagnosebericht absenden')}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {stagedProposal.validationIssues.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                <span>{tr('Validierungshinweise (')}{stagedProposal.validationIssues.length})</span>
              </div>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                {stagedProposal.validationIssues.map((iss) => (
                  <li key={iss.id}>{iss.message}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2">
            {stagedProposal.lessons.map((l) => {
              const s = workspace.students.find((x) => x.id === l.studentId);
              const stopNum = activeDateStopIndex.get(l.id);
              const unitsCount = l.unitsCount ?? Math.max(1, Math.round(l.durationMin / 45));
              const isCombined = Boolean(l.isCombinedBlock || unitsCount > 1);
              return (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {stopNum !== undefined && (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-teal-700 px-1.5 font-mono text-[11px] font-bold text-white">
                          #{stopNum}
                        </span>
                      )}
                      <span className="font-mono font-bold text-slate-900">
                        {formatDateDe(l.date)} · {l.startTime}–{l.endTime} ({l.durationMin} {tr('Min.)')}</span>
                      <span className="font-bold text-slate-900">
                        {s?.fullName ?? l.studentId}
                      </span>
                      {s && !s.email?.trim() && (
                        <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-800 ring-1 ring-sky-200">
                          {tr('Ohne E-Mail')}</span>
                      )}
                      <CategoryBadge category={l.category ?? 'regular'} />
                      <VehicleBadge
                        code={l.vehicleCode}
                        vehicleType={l.vehicleType}
                        secondaryCode={l.secondaryVehicleCode}
                        secondaryVehicleType={l.secondaryVehicleType}
                        transmission={l.transmission}
                      />
                      {isCombined && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
                          {tr('Verbundblock (')}{unitsCount}×)
                        </span>
                      )}
                      {l.attachedToLockedRideId && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                          {tr('Angedockt')}</span>
                      )}
                      {l.buddyHandoverFirstName && (
                        <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10.5px] font-semibold text-violet-800 ring-1 ring-violet-200">
                          {tr('🤝 Übergabe:')}{' '}{l.buddyHandoverFirstName}
                        </span>
                      )}
                      {l.lessonTopic?.trim() && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10.5px] font-semibold text-teal-800 ring-1 ring-teal-200">
                          <BookOpen className="h-3 w-3 shrink-0" />
                          <span>{tr('Thema:')}{' '}{l.lessonTopic.trim()}</span>
                        </span>
                      )}
                      {l.lessonNumberFrom !== undefined && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] font-medium text-slate-700 ring-1 ring-slate-200">
                          {tr('Termin #')}{l.lessonNumberFrom}
                          {l.lessonNumberTo && l.lessonNumberTo !== l.lessonNumberFrom
                            ? `–#${l.lessonNumberTo}`
                            : ''}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-slate-600">
                      <span>
                        {l.pickupLabel} → {l.dropoffLabel} {tr('· Anfahrt ~')}{l.estimatedDeadheadMin} {tr('Min.')}{' '}{l.aiNote ? ` · ${l.aiNote}` : ''}
                      </span>
                      {isOneWayRide(l) && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-cyan-50 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-800 ring-1 ring-cyan-200">
                          <Route className="h-2.5 w-2.5" />
                          <span>{tr('Einweg')}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const shareText = formatLessonShareText({
                        studentName: s?.fullName,
                        date: l.date,
                        startTime: l.startTime,
                        endTime: l.endTime,
                        category: l.category,
                        lessonTopic: l.lessonTopic,
                        pickupLabel: l.pickupLabel,
                        pickupAddress: l.pickupAddress,
                        dropoffLabel: l.dropoffLabel,
                        vehicleCode: l.vehicleCode,
                      });
                      void navigator.clipboard
                        .writeText(shareText)
                        .then(() =>
                          pushToast('success', 'Termintext für WhatsApp/SMS kopiert.'),
                        )
                        .catch(() =>
                          pushToast(
                            'info',
                            'Zwischenablage nicht verfügbar – bitte Text manuell senden.',
                          ),
                        );
                    }}
                    title={tr('Termintext für WhatsApp/SMS in die Zwischenablage kopieren')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{tr('Text kopieren')}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {stagedProposal.unscheduled.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="font-semibold text-slate-800">
                {tr('Nicht eingeplante Wünsche:')}</div>
              <ul className="mt-1 space-y-1 text-slate-600">
                {stagedProposal.unscheduled.map((u, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-1.5">
                    <strong>{u.studentName}</strong>
                    {u.category && <CategoryBadge category={u.category} compact showRegular />}
                    <span>
                      ({u.scheduledLessons}/{u.requestedLessons} {tr('Std.):')}{' '}{u.reason}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {stagedProposal.darknessWindows && stagedProposal.darknessWindows.length > 0 && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs text-indigo-950">
              <div className="font-semibold">
                {tr('Saisonale Dunkelheitsfenster (Nachtfahrten nur in diesen Zeiten):')}</div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {stagedProposal.darknessWindows.map((dw) => (
                  <span
                    key={dw.date}
                    className="rounded-lg bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-indigo-200"
                  >
                    {dw.weekday.slice(0, 2)} {formatDateDe(dw.date)}{tr(': bis')}{' '}{dw.morningDarkUntil} / ab{' '}
                    {dw.eveningDarkFrom} {tr('(SA')}{' '}{dw.sunrise} {tr('· SU')}{' '}{dw.sunset}
                    {dw.civilDusk ? tr('· BDG {{v0}}', { v0: dw.civilDusk }) : ''})
                  </span>
                ))}
              </div>
            </div>
          )}

          {uniqueProposedDates.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {uniqueProposedDates.map((d) => {
                    const propCount = stagedProposal.lessons.filter(
                      (l) => l.date === d,
                    ).length;
                    const existCount = workspace.lessons.filter(
                      (l) => l.date === d && isRideActiveStatus(l.status),
                    ).length;
                    const countLabel =
                      includeExistingOnMap && existCount > 0
                        ? `${propCount}+${existCount}`
                        : String(propCount);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setMapDate(d)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          activeMapDate === d
                            ? 'bg-teal-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {formatDateDe(d)} ({countLabel})
                      </button>
                    );
                  })}
                </div>
                {existingOnActiveDate.length > 0 && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={includeExistingOnMap}
                      onChange={(e) => setIncludeExistingOnMap(e.target.checked)}
                    />
                    <span>{tr('Bestandstermine einblenden (')}{existingOnActiveDate.length})</span>
                  </label>
                )}
              </div>
              <RouteMap
                date={activeMapDate}
                lessons={mapLessons}
                branches={workspace.branches}
                students={workspace.students}
                vehicles={workspace.vehicles}
                instructorProfile={workspace.instructorProfile}
                routingSettings={workspace.workRules.routingSettings}
                proposedLessonIds={stagedProposal.lessons.map((l) => l.id)}
                heightClass="h-80"
              />
            </div>
          )}

          {/* DSGVO Preview & KI-Debug */}
          <div className="rounded-xl border border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => setShowPrivacyPreview((p) => !p)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-slate-700"
            >
              <span className="inline-flex items-center gap-1.5">
                <Bug className="h-4 w-4 text-teal-700" />
                {tr('DSGVO-Vorschau & KI-Debug (KI-Response & Prompts prüfen)')}</span>
              {showPrivacyPreview ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            {showPrivacyPreview && (() => {
              const dbg = stagedProposal.debugInfo;
              const currentText =
                promptPreviewMode === 'system'
                  ? stagedProposal.anonymizedPreview.systemPrompt
                  : promptPreviewMode === 'user'
                    ? stagedProposal.anonymizedPreview.userPrompt
                    : promptPreviewMode === 'reasoning'
                      ? dbg?.reasoningText?.trim() || 'Kein Reasoning-Protokoll für diesen Lauf vorhanden.'
                      : dbg?.rawResponse ?? 'Keine KI-Rohantwort verfügbar.';

              const totalAnonStudents = stagedProposal.anonymizedPreview.studentMappings.length;
              const coveredStudentIds = new Set<string>([
                ...stagedProposal.lessons.map((l) => l.studentId),
                ...stagedProposal.unscheduled.map((u) => u.studentId),
              ]);
              const plannedDatesCount = uniqueProposedDates.length;

              return (
                <div className="space-y-2.5 border-t border-slate-200 p-3.5 text-[11px] text-slate-600">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-2">
                      {stagedProposal.anonymizedPreview.studentMappings.map((m) => (
                        <span key={m.anonId} className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-200">
                          <strong>{m.anonId}</strong> = {m.realName} ({m.licenseClass})
                        </span>
                      ))}
                      {stagedProposal.anonymizedPreview.branchMappings.map((b) => (
                        <span key={b.anonId} className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-200">
                          <strong>{b.anonId}</strong> = {b.realName}
                        </span>
                      ))}
                      {stagedProposal.anonymizedPreview.vehicleMappings.map((v) => (
                        <span key={v.code} className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-200">
                          <strong>{v.code}</strong> ({v.transmission})
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
                        <button
                          type="button"
                          onClick={() => setPromptPreviewMode('response')}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            promptPreviewMode === 'response'
                              ? 'bg-teal-700 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {tr('KI-Response (Debug)')}</button>
                        {(dbg?.reasoningText || (dbg?.reasoningChars ?? 0) > 0) && (
                          <button
                            type="button"
                            onClick={() => setPromptPreviewMode('reasoning')}
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              promptPreviewMode === 'reasoning'
                                ? 'bg-teal-700 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {tr('Reasoning (')}{(dbg?.reasoningChars ?? dbg?.reasoningText?.length ?? 0).toLocaleString('de-DE')} Z.)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPromptPreviewMode('user')}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            promptPreviewMode === 'user'
                              ? 'bg-teal-700 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {tr('User-Prompt')}</button>
                        <button
                          type="button"
                          onClick={() => setPromptPreviewMode('system')}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            promptPreviewMode === 'system'
                              ? 'bg-teal-700 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {tr('System-Prompt')}</button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            ?.writeText(currentText)
                            .then(() => pushToast('success', 'In Zwischenablage kopiert.'))
                            .catch(() => pushToast('warning', 'Kopieren nicht möglich.'));
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{tr('Kopieren')}</span>
                      </button>
                    </div>
                  </div>

                  {promptPreviewMode === 'response' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${
                            stagedProposal.usedFallback
                              ? 'bg-amber-50 text-amber-800 ring-amber-200'
                              : 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                          }`}
                        >
                          {stagedProposal.usedFallback ? tr('Fallback aktiv') : tr('KI erfolgreich')}
                        </span>
                        {dbg && (
                          <>
                            <span className="rounded-full bg-white px-2 py-0.5 font-mono ring-1 ring-slate-200">
                              {tr('Versuche:')}{' '}{dbg.attempts}
                            </span>
                            <span className="rounded-full bg-white px-2 py-0.5 font-mono ring-1 ring-slate-200">
                              {tr('Dauer:')}{' '}{(dbg.durationMs / 1000).toFixed(2)}s
                            </span>
                            {dbg.diagnosticReportCode && (
                              <span className="rounded-full bg-white px-2 py-0.5 font-mono ring-1 ring-slate-200">
                                {tr('Diagnose:')}{' '}{dbg.diagnosticReportCode}
                              </span>
                            )}
                            {dbg.phaseTimings && (
                              <span className="rounded-full bg-white px-2 py-0.5 font-mono ring-1 ring-slate-200">
                                {tr('Timings:')}{' '}{[
                                  dbg.phaseTimings.geocodingMs !== undefined
                                    ? `GPS ${(dbg.phaseTimings.geocodingMs / 1000).toFixed(1)}s`
                                    : null,
                                  dbg.phaseTimings.routingMs !== undefined
                                    ? `OSRM ${(dbg.phaseTimings.routingMs / 1000).toFixed(1)}s`
                                    : null,
                                  dbg.phaseTimings.reasoningMs !== undefined
                                    ? `Reasoning ${(dbg.phaseTimings.reasoningMs / 1000).toFixed(1)}s`
                                    : null,
                                  dbg.phaseTimings.generationMs !== undefined
                                    ? `JSON ${(dbg.phaseTimings.generationMs / 1000).toFixed(1)}s`
                                    : null,
                                  dbg.phaseTimings.repairMs !== undefined
                                    ? `Korrektur ${(dbg.phaseTimings.repairMs / 1000).toFixed(1)}s`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || '–'}
                              </span>
                            )}
                            {(dbg.promptTokens !== undefined || dbg.completionTokens !== undefined) && (
                              <span className="rounded-full bg-white px-2 py-0.5 font-mono ring-1 ring-slate-200">
                                {tr('Tokens:')}{' '}{(dbg.promptTokens ?? 0).toLocaleString('de-DE')} {tr('In /')}{' '}
                                {(dbg.completionTokens ?? 0).toLocaleString('de-DE')} {tr('Out')}{' '}{dbg.reasoningTokens !== undefined && dbg.reasoningTokens > 0
                                  ? tr('({{v0}} Reasoning)', { v0: dbg.reasoningTokens.toLocaleString('de-DE') })
                                  : ''}
                                {dbg.tokensEstimated ? tr('· geschätzt') : ''}
                              </span>
                            )}
                            {dbg.costUsd !== undefined && (
                              <span className="rounded-full bg-white px-2 py-0.5 font-mono ring-1 ring-slate-200">
                                {tr('Kosten: $')}{dbg.costUsd.toFixed(4)}
                                {dbg.costIsEstimated ? tr('(geschätzt)') : ''}
                              </span>
                            )}
                            {dbg.finishReason && (
                              <span
                                className={`rounded-full px-2 py-0.5 font-mono ring-1 ${
                                  dbg.finishReason === 'length'
                                    ? 'bg-rose-50 font-bold text-rose-700 ring-rose-200'
                                    : 'bg-white text-slate-700 ring-slate-200'
                                }`}
                              >
                                finish_reason: {dbg.finishReason}
                              </span>
                            )}
                          </>
                        )}
                        <span className="rounded-full bg-white px-2 py-0.5 font-medium ring-1 ring-slate-200">
                          {tr('Abdeckung:')}{' '}{plannedDatesCount} {tr('Tag(e) ·')}{' '}
                          {Math.min(coveredStudentIds.size, totalAnonStudents)}/{totalAnonStudents} {tr('Schüler berücksichtigt')}</span>
                      </div>

                      {dbg?.fallbackReason && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
                          <div className="font-semibold">
                            {tr('Fallback-Ursache:')}{' '}{dbg.fallbackReason}
                          </div>
                          {dbg.validationErrors && dbg.validationErrors.length > 0 && (
                            <ul className="mt-1 list-disc space-y-0.5 pl-4">
                              {dbg.validationErrors.map((errLine, idx) => (
                                <li key={idx}>{errLine}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <pre className="max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[10.5px] text-slate-100">
                    {currentText}
                  </pre>

                  {promptPreviewMode === 'response' && dbg?.repairedFromRawResponse && (
                    <details className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <summary className="cursor-pointer font-semibold text-slate-700">
                        {tr('Ersten KI-Entwurf vor automatischer Reparatur anzeigen')}</summary>
                      <pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[10.5px] text-slate-100">
                        {dbg.repairedFromRawResponse}
                      </pre>
                    </details>
                  )}
                </div>
              );
            })()}
          </div>

          <div className="space-y-3 border-t border-slate-100 pt-3">
            {(() => {
              const eligibleCount = stagedProposal.lessons.filter((l) => {
                const stu = workspace.students.find((s) => s.id === l.studentId);
                return (
                  stu &&
                  stu.isActive &&
                  stu.accountStatus !== 'disabled' &&
                  stu.reminderEmailsEnabled !== false &&
                  Boolean(stu.email?.trim())
                );
              }).length;

              const noEmailLessons = stagedProposal.lessons.filter((l) => {
                const stu = workspace.students.find((s) => s.id === l.studentId);
                return stu && !stu.email?.trim();
              });
              const noEmailNames = Array.from(
                new Set(
                  noEmailLessons
                    .map((l) => workspace.students.find((s) => s.id === l.studentId)?.fullName)
                    .filter((name): name is string => Boolean(name)),
                ),
              );

              return (
                <div className="space-y-2">
                  <label
                    className={`flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs ${
                      eligibleCount === 0 ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={eligibleCount === 0}
                      checked={eligibleCount > 0 && sendCreationEmails}
                      onChange={(e) => setSendCreationEmails(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 disabled:opacity-50"
                    />
                    <span>
                      <strong className="block text-slate-900">
                        {tr('Termin-E-Mails inkl. Kalenderdatei (.ics) bei verbindlicher Übernahme an Fahrschüler senden')}</strong>
                      <span className="text-slate-600">
                        {tr('Für')}{' '}{eligibleCount} von {stagedProposal.lessons.length} {tr('vorgeschlagenen Terminen ist eine aktive Schüler-E-Mail hinterlegt (Opt-outs werden respektiert). Bei „Als KI-Entwürfe übernehmen“ werden grundsätzlich keine E-Mails versendet.')}</span>
                    </span>
                  </label>

                  {noEmailLessons.length > 0 && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      <span>
                        <strong>
                          {noEmailLessons.length}{' '}
                          {noEmailLessons.length === 1
                            ? tr('vorgeschlagener Termin betrifft einen Schüler')
                            : tr('vorgeschlagene Termine betreffen Schüler')}{' '}
                          {tr('ohne E-Mail-Adresse')}</strong>{' '}
                        ({noEmailNames.join(', ')}{tr('). Bitte informiere diese Fahrschüler manuell per Telefon oder WhatsApp (z. B. über „Text kopieren“).')}</span>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setStagedProposal(null)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{tr('Verwerfen')}</span>
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={accepting}
                  onClick={() => void handleAccept('draft')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{tr('Als Entwurf übernehmen (unsichtbar für Schüler)')}</span>
                </button>
                <button
                  type="button"
                  disabled={accepting}
                  onClick={() => void handleAccept('confirmed')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-600 bg-teal-50 px-4 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                >
                  <span>{tr('Direkt freigeben & benachrichtigen')}</span>
                </button>
              </div>
            </div>
          </div>
          </div>
        </div>
      )}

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

      <VehicleAvailabilityModal
        isOpen={Boolean(availabilityModalVehicle)}
        vehicle={availabilityModalVehicle}
        onClose={() => setAvailabilityModalVehicle(null)}
      />
    </div>
  );
};
