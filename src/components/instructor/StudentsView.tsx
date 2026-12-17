import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Flame,
  GraduationCap,
  History,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  MapPin,
  Moon,
  Navigation,
  Pencil,
  Plus,
  Printer,
  Radar,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Star,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  formatSingleLineAddress,
  parseSingleLineAddress,
} from '../../domain/address';
import { formatDateDe, addDays, timeToMinutes, todayIso } from '../../domain/dateUtils';
import {
  isAvailabilitySlotExpired,
  resolveAvailabilityPriority,
} from '../../domain/availabilityWindows';
import {
  computeStudentExamCountdownPreview,
  formatExamCountdownLabel,
} from '../../domain/examCountdown';
import {
  getNextOrActiveIntensivePeriod,
  isStudentIntensiveTodayOrSoon,
} from '../../domain/intensivePeriods';
import { GDPR_ART9_NOTE_HINT } from '../../domain/lessonTopics';
import {
  buildSpecialRidePackagePlan,
  resolveSpecialRideChainConfig,
} from '../../domain/specialRideChains';
import {
  findDuplicateStudentNameMatches,
  getStudentPortalState,
  type StudentPortalState,
} from '../../domain/studentPortal';
import {
  ALL_LICENSE_CLASSES,
  getB197PhaseInfo,
  getRequiredSpecialUnits,
  isRideActiveStatus,
  LICENSE_CLASS_LABELS,
  VEHICLE_TYPE_LABELS,
} from '../../domain/trainingRules';
import {
  apiCreateInstructorStudentIntensivePeriod,
  apiCreateStudentInvite,
  apiDeleteInstructorStudentIntensivePeriod,
  apiUpdateInstructorStudentIntensivePeriod,
  type StudentInviteIssueResult,
} from '../../services/apiClient';
import {
  geocodeAddressOsm,
  resolveFormCoordsOnSave,
} from '../../services/routing';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import {
  Archive as ArchiveStudentIcon,
  RotateCcw as RestoreStudentIcon,
  Zap as QuickAddIcon,
} from 'lucide-react';
import {
  SINGLE_LINE_ADDRESS_PLACEHOLDER as QUICK_ADDR_PLACEHOLDER,
} from '../../domain/address';
import {
  isStudentArchivedOrPassed,
  isStudentTrainingActive,
} from '../../domain/fahrlgCompliance';
import { isRideActiveStatus as isRideActiveForArchiveCheck } from '../../domain/trainingRules';
import {
  SUPPORTED_LANGUAGES,
  SUPPORTED_LANGUAGE_META,
} from '../../i18n/types';
import { useI18n } from '../../store/I18nContext';
import { useToast } from '../../store/ToastContext';
import type {
  AvailabilityPriority,
  AvailabilitySlotDto,
  LicenseClass,
  PlannedRideDto,
  PracticalExamStatus,
  StudentDto,
  StudentStatus,
  SupportedLanguage,
  TransmissionType,
} from '../../types/api';
import { AvailabilityLocationSelector } from '../common/AvailabilityLocationSelector';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState } from '../common/EmptyState';
import { IntensivePeriodsManager } from '../common/IntensivePeriodsManager';
import { Modal } from '../common/Modal';
import { CompetencyChecklistCard } from '../common/CompetencyChecklistCard';
import { SavedLocationsManager } from '../common/SavedLocationsManager';
import { B197ProgressBarCard } from '../common/B197ProgressBarCard';
import { TrainingProgressCard } from '../common/TrainingProgressCard';
import { evaluateStudentCompetencySummary } from '../../domain/competencies';
import { computeStudentTrainingProgress } from '../../domain/trainingProgress';
import {
  MiniProgressBar,
  SegmentedTabs,
  SummaryStrip,
  ToggleOptionCard,
} from '../common/UiChrome';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { ExamCountdownWidget } from './ExamCountdownWidget';
import { LessonTopicPicker } from './LessonTopicPicker';
import { StudentImportModal } from './StudentImportModal';
import { TrainingProofPrintModal } from './TrainingProofPrintModal';

type StudentModalTabId = 'basic' | 'training' | 'portal';

const DAY_NAMES = [
  { num: 1, label: 'Mo' },
  { num: 2, label: 'Di' },
  { num: 3, label: 'Mi' },
  { num: 4, label: 'Do' },
  { num: 5, label: 'Fr' },
  { num: 6, label: 'Sa' },
  { num: 7, label: 'So' },
];

export function buildStudentInviteLink(token: string): string {
  if (typeof window === 'undefined') return `#/invite?token=${encodeURIComponent(token)}`;
  return `${window.location.origin}${window.location.pathname}#/invite?token=${encodeURIComponent(token)}`;
}

import {
  filterQuickStudents,
  type StudentQuickFilterId,
} from '../../domain/uiNavigation';
import { StudentQuickDrawer } from './StudentQuickDrawer';

interface StudentsViewProps {
  initialQuickFilter?: StudentQuickFilterId;
  initialQuickCreateNonce?: number;
  initialFocusedStudentId?: string | null;
  onOpenSlotFinderForStudent?: (studentId: string) => void;
  onNewLessonForStudent?: (studentId: string) => void;
}

export const StudentsView: React.FC<StudentsViewProps> = ({
  initialQuickFilter,
  initialQuickCreateNonce,
  initialFocusedStudentId,
  onOpenSlotFinderForStudent,
  onNewLessonForStudent,
}) => {
  const { user } = useAuth();
  const {
    workspace,
    createStudent,
    updateStudent,
    createStudentLocation,
    updateStudentLocation,
    deleteStudentLocation,
    syncStudents,
    quickCreateStudent,
    archiveStudent,
    restoreStudent,
    anonymizeStudent,
    deleteStudent,
    toggleStudentFavorite,
    geocodeMissingCoordinates,
    patchLessonDetails,
    createTopicTemplate,
    requestStudentAvailability,
    createRideBuddy,
    deleteRideBuddy,
    updateStudentMilestones,
    updateStudentCompetencies,
    reloadWorkspace,
  } = useInstructor();
  const { pushToast } = useToast();
  const canSaveAsTemplate =
    user?.role === 'school_admin' || user?.role === 'instructor';

  const [historyStudent, setHistoryStudent] = useState<StudentDto | null>(null);
  const [proofStudent, setProofStudent] = useState<StudentDto | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [historyEditRideId, setHistoryEditRideId] = useState<string | null>(null);
  const [historyTopic, setHistoryTopic] = useState('');
  const [historyNotes, setHistoryNotes] = useState('');
  const [savingHistoryRide, setSavingHistoryRide] = useState(false);

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<'all' | LicenseClass>('all');
  const [portalFilter, setPortalFilter] = useState<
    'all' | Exclude<StudentPortalState, 'disabled'>
  >('all');
  const [favoriteFilter, setFavoriteFilter] = useState<'all' | 'favorites' | 'colleagues'>('all');
  const [archiveFilter, setArchiveFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [examFilter, setExamFilter] = useState<'all' | 'upcoming_exams' | 'bottlenecks'>('all');
  const [intensiveOnlyFilter, setIntensiveOnlyFilter] = useState(false);
  const [quickFilter, setQuickFilter] = useState<StudentQuickFilterId>(
    initialQuickFilter ?? 'all',
  );
  const [drawerStudentId, setDrawerStudentId] = useState<string | null>(
    initialFocusedStudentId ?? null,
  );

  useEffect(() => {
    if (initialQuickFilter) {
      setQuickFilter(initialQuickFilter);
    }
  }, [initialQuickFilter]);

  useEffect(() => {
    if (initialFocusedStudentId) {
      setDrawerStudentId(initialFocusedStudentId);
    }
  }, [initialFocusedStudentId]);

  useEffect(() => {
    if (initialQuickCreateNonce) {
      setQuickName('');
      setQuickPhone('');
      setQuickAddress('');
      setQuickEmail('');
      setQuickAddOpen(true);
    }
  }, [initialQuickCreateNonce]);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickClass, setQuickClass] = useState<LicenseClass>('B197');
  const [quickPhone, setQuickPhone] = useState('');
  const [quickAddress, setQuickAddress] = useState('');
  const [quickEmail, setQuickEmail] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);

  const [archiveTarget, setArchiveTarget] = useState<StudentDto | null>(null);
  const [archiveTargetStatus, setArchiveTargetStatus] = useState<'archived' | 'passed'>('archived');
  const [archiveCancelFuture, setArchiveCancelFuture] = useState(true);
  const [archivingBusy, setArchivingBusy] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [requestingAvailId, setRequestingAvailId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [studentModalTab, setStudentModalTab] = useState<StudentModalTabId>('basic');
  const [editing, setEditing] = useState<StudentDto | null>(null);
  const [anonymizeTarget, setAnonymizeTarget] = useState<StudentDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudentDto | null>(null);
  const [pendingDowngradeConfirm, setPendingDowngradeConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [batchGeocoding, setBatchGeocoding] = useState(false);
  const [creatingInviteId, setCreatingInviteId] = useState<string | null>(null);
  const [portalInviteTarget, setPortalInviteTarget] = useState<StudentDto | null>(null);
  const [portalInviteEmail, setPortalInviteEmail] = useState('');
  const [submittingPortalInvite, setSubmittingPortalInvite] = useState(false);
  const [inviteModalData, setInviteModalData] = useState<{
    studentName: string;
    studentEmail: string | null;
    inviteUrl: string;
    expiresAt: string;
    emailSent?: boolean;
    deliveryError?: string | null;
  } | null>(null);

  // Student form fields
  const [fullName, setFullName] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showManualPassword, setShowManualPassword] = useState(false);
  const [reminderEmailsEnabled, setReminderEmailsEnabled] = useState(true);
  const [reminder24hEnabled, setReminder24hEnabled] = useState(true);
  const [reminder2hEnabled, setReminder2hEnabled] = useState(false);
  const [openForShortNotice, setOpenForShortNotice] = useState(true);
  const [customFreeCancellationHours, setCustomFreeCancellationHours] = useState('');
  const [availabilityReminderOptIn, setAvailabilityReminderOptIn] = useState(true);
  const [allowRideBuddy, setAllowRideBuddy] = useState(true);
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguage>('de');
  const { t } = useI18n();
  const [theoryExamPassed, setTheoryExamPassed] = useState(false);
  const [theoryExamPassedDate, setTheoryExamPassedDate] = useState('');
  const [basicTrainingCompleted, setBasicTrainingCompleted] = useState(false);
  const [examReadinessApproved, setExamReadinessApproved] = useState(false);
  const [newBuddyPartnerId, setNewBuddyPartnerId] = useState('');
  const [savingBuddy, setSavingBuddy] = useState(false);
  const [savingMilestones, setSavingMilestones] = useState(false);
  const [savingCompetency, setSavingCompetency] = useState(false);
  const [sendInviteEmailOnSave, setSendInviteEmailOnSave] = useState(true);
  const [inviteToggleTouched, setInviteToggleTouched] = useState(false);
  const [homeAddress, setHomeAddress] = useState('');
  const [initialHomeAddress, setInitialHomeAddress] = useState('');
  const [homeLat, setHomeLat] = useState('');
  const [homeLng, setHomeLng] = useState('');
  const [defaultBranchId, setDefaultBranchId] = useState('');
  const [primaryInstructorId, setPrimaryInstructorId] = useState('');
  const [licenseClass, setLicenseClass] = useState<LicenseClass>('B197');
  const [completedRegularUnits, setCompletedRegularUnits] = useState(0);
  const [completedOverlandUnits, setCompletedOverlandUnits] = useState(0);
  const [completedHighwayUnits, setCompletedHighwayUnits] = useState(0);
  const [completedNightUnits, setCompletedNightUnits] = useState(0);
  const [completedSpecialUnits, setCompletedSpecialUnits] = useState(0);
  const [b197SwitchAtLesson, setB197SwitchAtLesson] = useState('');
  const [vehicleOverrideId, setVehicleOverrideId] = useState('');
  const [secondaryVehicleOverrideId, setSecondaryVehicleOverrideId] = useState('');
  const [transmissionOverride, setTransmissionOverride] = useState<'' | TransmissionType>('');
  const [desiredLessonsPerWeek, setDesiredLessonsPerWeek] = useState(2);
  const [lessonDurationMin, setLessonDurationMin] = useState<45 | 90 | 135>(45);
  const [studentStatus, setStudentStatus] = useState<StudentStatus>('active');
  const [notes, setNotes] = useState('');
  const [availabilities, setAvailabilities] = useState<AvailabilitySlotDto[]>([]);
  const [practicalExamStatus, setPracticalExamStatus] = useState<PracticalExamStatus>('none');
  const [practicalExamDate, setPracticalExamDate] = useState('');
  const [practicalExamTime, setPracticalExamTime] = useState('');
  const [practicalExamDurationMin, setPracticalExamDurationMin] = useState(90);
  const [practicalExamVisibleToStudent, setPracticalExamVisibleToStudent] = useState(true);
  const [estimatedRemainingRegularUnits, setEstimatedRemainingRegularUnits] = useState(0);
  const [examCountdownBufferDays, setExamCountdownBufferDays] = useState(2);
  const [examAutoAdjustWeeklyTarget, setExamAutoAdjustWeeklyTarget] = useState(false);
  const [syncExamCalendarBlock, setSyncExamCalendarBlock] = useState(false);

  const filtered = useMemo(() => {
    if (!workspace) return [];
    const today = todayIso();
    const q = search.trim().toLowerCase();
    const quickMatchedIds =
      quickFilter === 'all'
        ? null
        : new Set(
            filterQuickStudents(
              workspace.students,
              quickFilter,
              workspace.favoriteStudentIds,
              today,
            ).map((s) => s.id),
          );
    return workspace.students
      .filter((s) => {
        if (quickMatchedIds && !quickMatchedIds.has(s.id)) return false;
        if (archiveFilter === 'active' && isStudentArchivedOrPassed(s)) return false;
        if (archiveFilter === 'archived' && !isStudentArchivedOrPassed(s)) return false;
        if (favoriteFilter === 'favorites' && !s.isFavorite) return false;
        if (favoriteFilter === 'colleagues' && s.isFavorite) return false;
        if (classFilter !== 'all' && s.licenseClass !== classFilter) return false;
        if (portalFilter !== 'all' && getStudentPortalState(s) !== portalFilter) return false;
        if (intensiveOnlyFilter && !isStudentIntensiveTodayOrSoon(s, today)) return false;
        if (examFilter === 'upcoming_exams') {
          const cd = s.examCountdown;
          const isUpcoming =
            cd &&
            ((cd.examStatus === 'scheduled' && (cd.daysUntilExam ?? 999) <= 42) ||
              cd.examStatus === 'failed');
          if (!isUpcoming) return false;
        }
        if (examFilter === 'bottlenecks') {
          const st = s.examCountdown?.readinessStatus;
          if (!s.examCountdown || (st !== 'critical_bottleneck' && st !== 'tight')) {
            return false;
          }
        }
        if (!q) return true;
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.homeStreet.toLowerCase().includes(q) ||
          s.homeCity.toLowerCase().includes(q) ||
          s.homePostalCode.includes(q) ||
          (s.email ?? '').toLowerCase().includes(q) ||
          (s.primaryInstructorName ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)));
  }, [
    workspace,
    search,
    archiveFilter,
    classFilter,
    portalFilter,
    favoriteFilter,
    examFilter,
    intensiveOnlyFilter,
    quickFilter,
  ]);

  const duplicateNameMatches = useMemo(() => {
    if (!workspace || !modalOpen) return [];
    return findDuplicateStudentNameMatches(workspace.students, fullName, editing?.id ?? null);
  }, [workspace, modalOpen, fullName, editing]);

  const missingGpsStudents = useMemo(() => {
    if (!workspace) return [];
    return workspace.students.filter(
      (s) =>
        (s.homeLat === null || s.homeLng === null) &&
        Boolean(s.homeStreet.trim() || s.homePostalCode.trim() || s.homeCity.trim()),
    );
  }, [workspace]);

  if (!workspace) return null;

  const schoolInstructors = workspace.schoolInstructors ?? [];

  const handleBatchGeocode = async () => {
    setBatchGeocoding(true);
    try {
      const res = await geocodeMissingCoordinates();
      const total = res.updatedStudents + res.updatedBranches;
      if (total > 0) {
        pushToast(
          'success',
          `${res.updatedStudents} Schüler und ${res.updatedBranches} Filialen mit GPS-Koordinaten ergänzt.`,
        );
      } else {
        pushToast(
          'warning',
          'Es konnten keine weiteren Adressen über OSM lokalisiert werden.',
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'GPS-Ermittlung fehlgeschlagen.',
      );
    } finally {
      setBatchGeocoding(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setStudentModalTab('basic');
    setFullName('');
    setShortCode('');
    setPhone('');
    setEmail('');
    setPassword('');
    setShowManualPassword(false);
    setReminderEmailsEnabled(true);
    setReminder24hEnabled(workspace.school?.reminder24hDefaultEnabled ?? true);
    setReminder2hEnabled(workspace.school?.reminder2hDefaultEnabled ?? false);
    setOpenForShortNotice(true);
    setCustomFreeCancellationHours('');
    setAvailabilityReminderOptIn(true);
    setAllowRideBuddy(true);
    setPreferredLanguage('de');
    setTheoryExamPassed(false);
    setTheoryExamPassedDate('');
    setBasicTrainingCompleted(false);
    setExamReadinessApproved(false);
    setNewBuddyPartnerId('');
    setSendInviteEmailOnSave(true);
    setInviteToggleTouched(false);
    setPendingDowngradeConfirm(false);
    setHomeAddress('');
    setInitialHomeAddress('');
    setHomeLat('');
    setHomeLng('');
    setDefaultBranchId(workspace.branches[0]?.id ?? '');
    setPrimaryInstructorId(workspace.instructorProfile.id ?? '');
    setLicenseClass('B197');
    setCompletedRegularUnits(0);
    setCompletedOverlandUnits(0);
    setCompletedHighwayUnits(0);
    setCompletedNightUnits(0);
    setCompletedSpecialUnits(0);
    setB197SwitchAtLesson('');
    setVehicleOverrideId('');
    setSecondaryVehicleOverrideId('');
    setTransmissionOverride('');
    setDesiredLessonsPerWeek(2);
    setLessonDurationMin(45);
    setStudentStatus('active');
    setNotes('');
    setPracticalExamStatus('none');
    setPracticalExamDate('');
    setPracticalExamTime('');
    setPracticalExamDurationMin(90);
    setPracticalExamVisibleToStudent(true);
    setEstimatedRemainingRegularUnits(0);
    setExamCountdownBufferDays(2);
    setExamAutoAdjustWeeklyTarget(false);
    setSyncExamCalendarBlock(false);
    setAvailabilities([
      {
        dayOfWeek: 1,
        specificDate: null,
        startTime: '15:00',
        endTime: '19:00',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
    ]);
    setModalOpen(true);
  };

  const openEdit = (s: StudentDto) => {
    setEditing(s);
    setStudentModalTab('basic');
    setFullName(s.fullName);
    setShortCode(s.shortCode ?? '');
    setPhone(s.phone ?? '');
    setEmail(s.email ?? '');
    setPassword('');
    setShowManualPassword(false);
    setReminderEmailsEnabled(s.reminderEmailsEnabled ?? true);
    setReminder24hEnabled(
      s.reminder24hEnabled ?? workspace.school?.reminder24hDefaultEnabled ?? true,
    );
    setReminder2hEnabled(
      s.reminder2hEnabled ?? workspace.school?.reminder2hDefaultEnabled ?? false,
    );
    setOpenForShortNotice(s.openForShortNotice ?? true);
    setCustomFreeCancellationHours(
      s.customFreeCancellationHours !== null && s.customFreeCancellationHours !== undefined
        ? String(s.customFreeCancellationHours)
        : '',
    );
    setAvailabilityReminderOptIn(s.availabilityReminderOptIn ?? true);
    setAllowRideBuddy(s.allowRideBuddy ?? true);
    setPreferredLanguage(s.preferredLanguage ?? 'de');
    setTheoryExamPassed(Boolean(s.theoryExamPassed));
    setTheoryExamPassedDate(s.theoryExamPassedDate ?? '');
    setBasicTrainingCompleted(Boolean(s.basicTrainingCompleted));
    setExamReadinessApproved(Boolean(s.examReadinessApproved));
    setNewBuddyPartnerId('');
    setSendInviteEmailOnSave(false);
    setInviteToggleTouched(false);
    setPendingDowngradeConfirm(false);
    const formattedHome = formatSingleLineAddress({
      street: s.homeStreet,
      postalCode: s.homePostalCode,
      city: s.homeCity,
    });
    setHomeAddress(formattedHome);
    setInitialHomeAddress(formattedHome);
    setHomeLat(s.homeLat !== null ? String(s.homeLat) : '');
    setHomeLng(s.homeLng !== null ? String(s.homeLng) : '');
    setDefaultBranchId(s.defaultBranchId ?? '');
    setPrimaryInstructorId(s.primaryInstructorId ?? '');
    setLicenseClass(s.licenseClass);
    setCompletedRegularUnits(s.completedRegularUnits ?? s.completedLessonsCount);
    setCompletedOverlandUnits(s.completedOverlandUnits ?? 0);
    setCompletedHighwayUnits(s.completedHighwayUnits ?? 0);
    setCompletedNightUnits(s.completedNightUnits ?? 0);
    setCompletedSpecialUnits(s.completedSpecialUnits ?? 0);
    setB197SwitchAtLesson(
      s.b197SwitchAtLesson !== null && s.b197SwitchAtLesson !== undefined
        ? String(s.b197SwitchAtLesson)
        : '',
    );
    setVehicleOverrideId(s.vehicleOverrideId ?? '');
    setSecondaryVehicleOverrideId(s.secondaryVehicleOverrideId ?? '');
    setTransmissionOverride(s.transmissionOverride ?? '');
    setDesiredLessonsPerWeek(s.desiredLessonsPerWeek);
    setLessonDurationMin(s.lessonDurationMin);
    setStudentStatus(s.studentStatus);
    setNotes(s.notes ?? '');
    setPracticalExamStatus(s.practicalExamStatus ?? 'none');
    setPracticalExamDate(s.practicalExamDate ?? '');
    setPracticalExamTime(s.practicalExamTime ?? '');
    setPracticalExamDurationMin(s.practicalExamDurationMin ?? 90);
    setPracticalExamVisibleToStudent(s.practicalExamVisibleToStudent ?? true);
    setEstimatedRemainingRegularUnits(s.estimatedRemainingRegularUnits ?? 0);
    setExamCountdownBufferDays(s.examCountdownBufferDays ?? 2);
    setExamAutoAdjustWeeklyTarget(Boolean(s.examAutoAdjustWeeklyTarget));
    setSyncExamCalendarBlock(Boolean(s.examCountdown?.examCalendarRideId));
    setAvailabilities(s.availabilities);
    setModalOpen(true);
  };

  const generateRandomStudentPass = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!';
    let out = 'Irp!';
    for (let i = 0; i < 10; i += 1) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    setPassword(out);
  };

  const handleCopyActiveInvite = async (stu: StudentDto) => {
    if (!stu.activeInviteToken) return;
    const url = buildStudentInviteLink(stu.activeInviteToken);
    try {
      await navigator.clipboard.writeText(url);
      pushToast('success', `Aktiver Einladungslink für ${stu.fullName} kopiert.`);
    } catch {
      setInviteModalData({
        studentName: stu.fullName,
        studentEmail: stu.email,
        inviteUrl: url,
        expiresAt: stu.activeInviteExpiresAt ?? '',
      });
    }
  };

  const presentInviteOutcome = (
    studentName: string,
    studentEmail: string | null,
    inviteRes: Partial<StudentInviteIssueResult> | null | undefined,
    mode: 'create' | 'update' | 'invite',
    options?: { openModalOnEmailSent?: boolean },
  ) => {
    const cleanMail = studentEmail?.trim() || null;
    if (inviteRes?.emailSent) {
      const actionLabel =
        mode === 'create'
          ? 'Fahrschüler angelegt und Einladungs-E-Mail an'
          : mode === 'update'
            ? 'Fahrschüler aktualisiert und Einladungs-E-Mail an'
            : 'Einladungslink erstellt und per E-Mail an';
      pushToast('success', `${actionLabel} ${cleanMail ?? 'den Fahrschüler'} gesendet.`);
      if (options?.openModalOnEmailSent && inviteRes.inviteToken && inviteRes.expiresAt) {
        setInviteModalData({
          studentName,
          studentEmail: cleanMail,
          inviteUrl: buildStudentInviteLink(inviteRes.inviteToken),
          expiresAt: inviteRes.expiresAt,
          emailSent: true,
          deliveryError: null,
        });
      }
      return;
    }

    if (inviteRes?.deliveryStatus === 'failed' && inviteRes.inviteToken && inviteRes.expiresAt) {
      const prefix =
        mode === 'create'
          ? 'Fahrschüler angelegt (wartet auf Aktivierung), E-Mail fehlgeschlagen'
          : mode === 'update'
            ? 'Fahrschüler aktualisiert, aber Einladungs-E-Mail fehlgeschlagen'
            : 'Einladungslink erstellt, aber E-Mail-Versand fehlgeschlagen';
      pushToast('warning', `${prefix}: ${inviteRes.deliveryError ?? 'SMTP-Fehler'}`);
      setInviteModalData({
        studentName,
        studentEmail: cleanMail,
        inviteUrl: buildStudentInviteLink(inviteRes.inviteToken),
        expiresAt: inviteRes.expiresAt,
        emailSent: false,
        deliveryError: inviteRes.deliveryError ?? null,
      });
      return;
    }

    if (inviteRes?.inviteToken && inviteRes.expiresAt) {
      pushToast(
        'success',
        mode === 'create'
          ? 'Fahrschüler angelegt. Einladungslink ist bereit.'
          : `Neuer Einladungslink für ${studentName} erstellt.`,
      );
      setInviteModalData({
        studentName,
        studentEmail: cleanMail,
        inviteUrl: buildStudentInviteLink(inviteRes.inviteToken),
        expiresAt: inviteRes.expiresAt,
        emailSent: false,
        deliveryError: null,
      });
      return;
    }

    if (mode === 'create') {
      pushToast(
        'success',
        cleanMail
          ? 'Fahrschüler angelegt.'
          : 'Fahrschüler angelegt (Modus: Nur Planung – ohne Portal).',
      );
    } else if (mode === 'update') {
      pushToast('success', 'Fahrschüler aktualisiert.');
    }
  };

  const handleCreateInvite = async (stu: StudentDto, sendEmail = Boolean(stu.email)) => {
    setCreatingInviteId(stu.id);
    try {
      const res = await apiCreateStudentInvite(stu.id, { sendEmail });
      if (res.students) {
        syncStudents(res.students);
      }
      presentInviteOutcome(res.studentName, res.studentEmail, res, 'invite', {
        openModalOnEmailSent: true,
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einladungslink konnte nicht erstellt werden.',
      );
    } finally {
      setCreatingInviteId(null);
    }
  };

  const openPortalInviteDialog = (stu: StudentDto) => {
    setPortalInviteTarget(stu);
    setPortalInviteEmail(stu.email ?? '');
  };

  const handlePortalInviteSubmit = async (sendEmail: boolean) => {
    if (!portalInviteTarget) return;
    const trimmedEmail = portalInviteEmail.trim();
    if (sendEmail && !trimmedEmail) {
      pushToast('error', 'Bitte eine E-Mail-Adresse für die Einladung eingeben.');
      return;
    }
    setSubmittingPortalInvite(true);
    try {
      const res = await apiCreateStudentInvite(portalInviteTarget.id, {
        sendEmail,
        ...(sendEmail ? { email: trimmedEmail } : {}),
      });
      if (res.students) {
        syncStudents(res.students);
      }
      setPortalInviteTarget(null);
      presentInviteOutcome(res.studentName, res.studentEmail, res, 'invite', {
        openModalOnEmailSent: true,
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einladung konnte nicht erstellt werden.',
      );
    } finally {
      setSubmittingPortalInvite(false);
    }
  };

  const handleGeocode = async () => {
    setGeocoding(true);
    try {
      const parsedAddr = parseSingleLineAddress(homeAddress);
      const res = await geocodeAddressOsm(
        parsedAddr,
        workspace.workRules.routingSettings.geocodingMode,
      );
      if (!res) {
        pushToast('warning', 'Keine Koordinaten gefunden.');
      } else {
        setHomeLat(String(res.lat));
        setHomeLng(String(res.lng));
        pushToast('success', `Koordinaten über ${res.provider} ermittelt.`);
      }
    } finally {
      setGeocoding(false);
    }
  };

  const performSave = async () => {
    setSaving(true);
    try {
      const parsedAddr = parseSingleLineAddress(homeAddress);
      const resolvedCoords = await resolveFormCoordsOnSave({
        address: parsedAddr,
        latText: homeLat,
        lngText: homeLng,
        previous: editing
          ? {
              street: editing.homeStreet,
              postalCode: editing.homePostalCode,
              city: editing.homeCity,
              lat: editing.homeLat,
              lng: editing.homeLng,
            }
          : null,
        mode: workspace.workRules.routingSettings.geocodingMode,
      });

      const regUnits = Number(completedRegularUnits) || 0;
      const parsedB197Switch = b197SwitchAtLesson.trim()
        ? Math.max(1, Number(b197SwitchAtLesson) || 5)
        : null;
      const cleanEmailValue = email.trim() || null;

      const payload = {
        fullName: fullName.trim(),
        shortCode: shortCode.trim() || null,
        phone: phone.trim() || null,
        email: cleanEmailValue,
        password:
          editing && showManualPassword && cleanEmailValue && password
            ? password
            : undefined,
        homeStreet: parsedAddr.street,
        homePostalCode: parsedAddr.postalCode,
        homeCity: parsedAddr.city,
        homeLat: resolvedCoords.lat,
        homeLng: resolvedCoords.lng,
        defaultBranchId: defaultBranchId || null,
        primaryInstructorId: primaryInstructorId || null,
        ...(editing ? {} : { addToFavorites: true }),
        licenseClass,
        completedLessonsCount: regUnits,
        completedRegularUnits: regUnits,
        completedOverlandUnits: Number(completedOverlandUnits) || 0,
        completedHighwayUnits: Number(completedHighwayUnits) || 0,
        completedNightUnits: Number(completedNightUnits) || 0,
        completedSpecialUnits: Number(completedSpecialUnits) || 0,
        b197SwitchAtLesson: licenseClass === 'B197' ? parsedB197Switch : null,
        vehicleOverrideId: vehicleOverrideId || null,
        secondaryVehicleOverrideId: secondaryVehicleOverrideId || null,
        transmissionOverride: transmissionOverride || null,
        desiredLessonsPerWeek: Number(desiredLessonsPerWeek) || 0,
        lessonDurationMin,
        studentStatus,
        notes: notes.trim() || null,
        isActive: true,
        reminderEmailsEnabled,
        reminder24hEnabled,
        reminder2hEnabled,
        openForShortNotice,
        customFreeCancellationHours:
          customFreeCancellationHours.trim() === ''
            ? null
            : Math.max(0, Math.min(168, Math.round(Number(customFreeCancellationHours) || 0))),
        availabilityReminderOptIn,
        allowRideBuddy,
        preferredLanguage,
        theoryExamPassed,
        theoryExamPassedDate: theoryExamPassed && theoryExamPassedDate.trim() ? theoryExamPassedDate.trim() : null,
        basicTrainingCompleted,
        examReadinessApproved,
        sendInviteEmail: cleanEmailValue ? sendInviteEmailOnSave : false,
        availabilities,
        practicalExamStatus,
        practicalExamDate: practicalExamDate.trim() || null,
        practicalExamTime: practicalExamTime.trim() || null,
        practicalExamDurationMin: Math.min(240, Math.max(30, Number(practicalExamDurationMin) || 90)),
        practicalExamVisibleToStudent,
        estimatedRemainingRegularUnits: Math.max(0, Number(estimatedRemainingRegularUnits) || 0),
        examCountdownBufferDays: Math.max(0, Number(examCountdownBufferDays) || 0),
        examAutoAdjustWeeklyTarget,
        syncExamCalendarBlock:
          syncExamCalendarBlock &&
          practicalExamStatus === 'scheduled' &&
          Boolean(practicalExamDate.trim()) &&
          Boolean(practicalExamTime.trim()),
        removeExamCalendarBlock:
          !syncExamCalendarBlock && Boolean(editing?.examCountdown?.examCalendarRideId),
      };
      if (editing) {
        const inviteRes = await updateStudent(editing.id, payload);
        presentInviteOutcome(fullName.trim(), cleanEmailValue, inviteRes, 'update');
      } else {
        const inviteRes = await createStudent(payload);
        presentInviteOutcome(fullName.trim(), cleanEmailValue, inviteRes, 'create');
      }
      setModalOpen(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setStudentModalTab('basic');
      pushToast('error', 'Bitte einen Namen mit mindestens 2 Zeichen eingeben.');
      return;
    }
    if (editing && showManualPassword && password.length > 0 && !email.trim()) {
      setStudentModalTab('portal');
      pushToast('error', 'Für ein Passwort wird eine E-Mail-Adresse benötigt.');
      return;
    }
    if (password.length > 0 && password.length < 10) {
      setStudentModalTab('portal');
      pushToast(
        'error',
        'Für einen Fahrschüler-Login bitte mindestens 10 Zeichen Passwort angeben.',
      );
      return;
    }
    if (editing && getStudentPortalState(editing) === 'active' && !email.trim()) {
      setPendingDowngradeConfirm(true);
      return;
    }
    await performSave();
  };

  const activeStudentsCount = workspace.students.filter((s) =>
    isStudentTrainingActive(s),
  ).length;
  const archivedStudentsCount = workspace.students.filter((s) =>
    isStudentArchivedOrPassed(s),
  ).length;

  const openQuickCreate = () => {
    setQuickName('');
    setQuickClass('B197');
    setQuickPhone('');
    setQuickAddress('');
    setQuickEmail('');
    setQuickAddOpen(true);
  };

  const handleSubmitQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickName.trim().length < 2) {
      pushToast('error', 'Bitte einen Namen (mind. 2 Zeichen) angeben.');
      return;
    }
    setQuickSaving(true);
    try {
      const stu = await quickCreateStudent({
        fullName: quickName.trim(),
        licenseClass: quickClass,
        phone: quickPhone.trim() || null,
        email: quickEmail.trim() || null,
        homeAddress: quickAddress.trim() || undefined,
      });
      setQuickAddOpen(false);
      pushToast(
        'success',
        `${stu?.fullName ?? quickName.trim()} per 30-Sek.-Schnell-Anlage erstellt.`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Schnell-Schüler konnte nicht angelegt werden.',
      );
    } finally {
      setQuickSaving(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    setArchivingBusy(true);
    try {
      const res = await archiveStudent(archiveTarget.id, {
        targetStatus: archiveTargetStatus,
        cancelFutureRides: archiveCancelFuture,
      });
      pushToast(
        'success',
        `${archiveTarget.fullName} als „${
          archiveTargetStatus === 'passed' ? 'Bestanden' : 'Archiviert'
        }“ markiert${
          res.cancelledRidesCount > 0
            ? ` (${res.cancelledRidesCount} Zukunftsfahrt(en) storniert)`
            : ''
        }.`,
      );
      setArchiveTarget(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Archivierung fehlgeschlagen.',
      );
    } finally {
      setArchivingBusy(false);
    }
  };

  const handleRestoreStudent = async (stu: StudentDto) => {
    setRestoringId(stu.id);
    try {
      await restoreStudent(stu.id, false);
      pushToast('success', `${stu.fullName} wurde wieder als aktiver Schüler aktiviert.`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Wiederherstellung fehlgeschlagen.',
      );
    } finally {
      setRestoringId(null);
    }
  };
  const favoritesCount = workspace.students.filter((s) => Boolean(s.isFavorite)).length;
  const colleaguesCount = workspace.students.length - favoritesCount;
  const portalActiveCount = workspace.students.filter(
    (s) => getStudentPortalState(s) === 'active',
  ).length;
  const invitedCount = workspace.students.filter(
    (s) => getStudentPortalState(s) === 'invited',
  ).length;
  const noPortalCount = workspace.students.filter(
    (s) => getStudentPortalState(s) === 'no_portal',
  ).length;

  const handleToggleFavorite = async (stu: StudentDto) => {
    try {
      const next = !stu.isFavorite;
      await toggleStudentFavorite(stu.id, next);
      pushToast(
        'success',
        next
          ? `${stu.fullName} zu Favoriten von ${workspace.instructorProfile.fullName} hinzugefügt.`
          : `${stu.fullName} aus Favoriten entfernt.`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Favoritenstatus konnte nicht geändert werden.',
      );
    }
  };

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
          `${stu.fullName} hat keine E-Mail-Adresse hinterlegt — Erinnerungstext wurde in die Zwischenablage kopiert.`,
        );
      } catch {
        pushToast('warning', `${stu.fullName} hat keine E-Mail-Adresse hinterlegt.`);
      }
      return;
    }

    setRequestingAvailId(stu.id);
    try {
      const res = await requestStudentAvailability(stu.id);
      pushToast('success', `Zeitfenster-Bitte per E-Mail an ${res.sentTo} gesendet.`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'E-Mail-Anfrage konnte nicht gesendet werden.',
      );
    } finally {
      setRequestingAvailId((cur) => (cur === stu.id ? null : cur));
    }
  };

  return (
    <div className="space-y-5">
      <SummaryStrip
        items={[
          {
            label: 'Aktive Fahrschüler',
            value: `${activeStudentsCount} / ${workspace.students.length}`,
            icon: <Users className="h-4 w-4" />,
            tone: 'emerald',
          },
          {
            label: 'Portal aktiv',
            value: portalActiveCount,
            hint:
              invitedCount > 0
                ? `${invitedCount} eingeladen (ausstehend)`
                : 'Eigenes Passwort gesetzt',
            icon: <UserCheck className="h-4 w-4" />,
            tone: 'teal',
          },
          {
            label: 'Nur Planung (ohne Portal)',
            value: noPortalCount,
            hint:
              noPortalCount > 0
                ? 'Jederzeit per E-Mail/Link einladbar'
                : 'Alle mit Portal/Einladung',
            icon: <Clock className="h-4 w-4" />,
            tone: noPortalCount > 0 ? 'sky' : 'slate',
          },
          {
            label: 'Ohne GPS-Daten',
            value: missingGpsStudents.length,
            hint: missingGpsStudents.length > 0 ? 'Über OSM ergänzbar' : 'Alle lokalisiert',
            icon: <Navigation className="h-4 w-4" />,
            tone: missingGpsStudents.length > 0 ? 'amber' : 'emerald',
          },
        ]}
      />

      <ExamCountdownWidget
        students={workspace.students}
        onEditStudent={(stu) => {
          openEdit(stu);
          setStudentModalTab('training');
        }}
        onRequestAvailability={handleRequestAvailability}
        requestingStudentId={requestingAvailId}
      />

      <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-white/90 p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Alle' },
              { id: 'favorites', label: '★ Favoriten' },
              { id: 'exam_soon', label: 'Prüfung bald' },
              { id: 'missing_availability', label: 'Ohne Zeitfenster' },
              { id: 'b197_open', label: 'B197 offen' },
            ] as const
          ).map((chip) => {
            const count =
              chip.id === 'all'
                ? workspace.students.length
                : filterQuickStudents(
                    workspace.students,
                    chip.id,
                    workspace.favoriteStudentIds,
                    todayIso(),
                  ).length;
            const active = quickFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setQuickFilter(chip.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-teal-700 bg-teal-700 text-white shadow-2xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                    active ? 'bg-teal-800 text-teal-100' : 'bg-white text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px]">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Schüler oder Adresse suchen…"
              className="rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value as 'all' | LicenseClass)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">Alle Klassen ({workspace.students.length})</option>
            {ALL_LICENSE_CLASSES.map((cls) => (
              <option key={cls} value={cls}>
                {LICENSE_CLASS_LABELS[cls]}
              </option>
            ))}
          </select>
          <select
            value={portalFilter}
            onChange={(e) =>
              setPortalFilter(e.target.value as 'all' | Exclude<StudentPortalState, 'disabled'>)
            }
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">Alle Portal-Stati</option>
            <option value="active">Portal aktiv ({portalActiveCount})</option>
            <option value="invited">Eingeladen ({invitedCount})</option>
            <option value="no_portal">Nur Planung ohne Portal ({noPortalCount})</option>
          </select>
          <select
            value={examFilter}
            onChange={(e) =>
              setExamFilter(e.target.value as 'all' | 'upcoming_exams' | 'bottlenecks')
            }
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">Alle Prüfungs-Stati</option>
            <option value="upcoming_exams">Mit Prüfungstermin</option>
            <option value="bottlenecks">Nur Engpässe / erhöhter Takt</option>
          </select>
          <button
            type="button"
            onClick={() => setIntensiveOnlyFilter((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
              intensiveOnlyFilter
                ? 'border-amber-400 bg-amber-100 text-amber-950'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-amber-50'
            }`}
          >
            <Flame className="h-3.5 w-3.5 text-amber-600" />
            <span>
              Nur Intensiv-/Ferienschüler (
              {workspace.students.filter((s) => isStudentIntensiveTodayOrSoon(s, todayIso())).length})
            </span>
          </button>
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
            {(
              [
                {
                  id: 'active',
                  label: `Aktiv (${workspace.students.length - archivedStudentsCount})`,
                },
                { id: 'archived', label: `Archiviert / Bestanden (${archivedStudentsCount})` },
                { id: 'all', label: `Alle (${workspace.students.length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setArchiveFilter(opt.id)}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                  archiveFilter === opt.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {schoolInstructors.length > 1 && (
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: `Alle (${workspace.students.length})` },
                  { id: 'favorites', label: `Favoriten (${favoritesCount})` },
                  { id: 'colleagues', label: `Kollegen (${colleaguesCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFavoriteFilter(opt.id)}
                  className={`rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                    favoriteFilter === opt.id
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ContextHelpLink category="students" />
          {missingGpsStudents.length > 0 && (
            <button
              type="button"
              disabled={batchGeocoding}
              onClick={() => void handleBatchGeocode()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {batchGeocoding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Navigation className="h-3.5 w-3.5" />
              )}
              <span>
                Fehlende GPS-Daten ermitteln ({missingGpsStudents.length})
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50/70 px-3.5 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100"
          >
            <Upload className="h-4 w-4" />
            <span>Importieren</span>
          </button>
          <button
            type="button"
            onClick={openQuickCreate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100"
          >
            <QuickAddIcon className="h-4 w-4" />
            <span>+ Schnell-Schüler</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>Neuer Fahrschüler</span>
          </button>
        </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="Keine Fahrschüler gefunden"
          description="Legen Sie Fahrschüler inklusive Führerscheinklasse (B, B197, B78, BE, A/A2/A1/AM), Wohnort und optionalen Portal-Zugangsdaten an."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              Ersten Fahrschüler anlegen
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((stu) => {
            const branch = workspace.branches.find((b) => b.id === stu.defaultBranchId);
            const regUnits = stu.completedRegularUnits ?? stu.completedLessonsCount;
            const reqSpecial = stu.requiredSpecialUnits ?? getRequiredSpecialUnits(stu.licenseClass);
            const b197Phase =
              stu.licenseClass === 'B197'
                ? getB197PhaseInfo(
                    regUnits,
                    stu.b197SwitchAtLesson ?? workspace.workRules.b197ManualFromLesson,
                    workspace.workRules.b197ManualLessonCount,
                  )
                : null;

            const portalState = getStudentPortalState(stu);
            const cardBorderAccent =
              portalState === 'disabled'
                ? 'border-l-slate-300'
                : portalState === 'invited'
                  ? 'border-l-amber-400'
                  : portalState === 'no_portal'
                    ? 'border-l-sky-400'
                    : 'border-l-emerald-500';

            const isFav = Boolean(stu.isFavorite);
            const nextIntensive = getNextOrActiveIntensivePeriod(
              stu.intensivePeriods,
              todayIso(),
            );

            return (
              <div
                key={stu.id}
                className={`flex flex-col justify-between rounded-2xl border ${
                  isFav ? 'border-amber-200/90 ring-1 ring-amber-200/40' : 'border-slate-200'
                } border-l-4 ${cardBorderAccent} bg-white p-5 shadow-xs transition-shadow hover:shadow-sm`}
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleFavorite(stu)}
                          title={
                            isFav
                              ? 'Aus Favoriten entfernen'
                              : 'Als Favorit markieren (für KI-Planer)'
                          }
                          aria-label={
                            isFav
                              ? `${stu.fullName} aus Favoriten entfernen`
                              : `${stu.fullName} als Favorit markieren`
                          }
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
                            isFav
                              ? 'border-amber-300 bg-amber-50 text-amber-500 hover:bg-amber-100'
                              : 'border-slate-200 bg-white text-slate-300 hover:border-amber-200 hover:text-amber-400'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-400' : ''}`} />
                        </button>
                        <h3 className="text-base font-bold text-slate-900">
                          {stu.fullName}
                        </h3>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-800">
                          Klasse {stu.licenseClass}
                        </span>
                        {stu.preferredLanguage && stu.preferredLanguage !== 'de' && (
                          <span
                            title={`Portalsprache & E-Mails: ${SUPPORTED_LANGUAGE_META[stu.preferredLanguage]?.germanLabel ?? stu.preferredLanguage}`}
                            className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10.5px] font-bold text-indigo-800"
                          >
                            {SUPPORTED_LANGUAGE_META[stu.preferredLanguage]?.shortBadge ??
                              stu.preferredLanguage.toUpperCase()}
                          </span>
                        )}
                        {schoolInstructors.length > 1 &&
                          stu.primaryInstructorName && (
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                stu.primaryInstructorId === workspace.instructorProfile.id
                                  ? 'bg-indigo-50 text-indigo-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {stu.primaryInstructorName}
                            </span>
                          )}
                        {portalState === 'active' ? (
                          <>
                            <span
                              title={`Portal aktiv: ${stu.email}`}
                              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"
                            >
                              <UserCheck className="h-3 w-3" /> Portal aktiv
                            </span>
                            {stu.onboardingCompletedAt ? (
                              <span
                                title={`Start-Einrichtung abgeschlossen (${formatDateDe(stu.onboardingCompletedAt.slice(0, 10))})`}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200"
                              >
                                Onboarding erledigt ✓
                              </span>
                            ) : (
                              <span
                                title="Schüler hat die 3-Schritte-Start-Einrichtung noch nicht abgeschlossen"
                                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200"
                              >
                                Einrichtung noch offen
                              </span>
                            )}
                          </>
                        ) : portalState === 'disabled' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                            Deaktiviert
                          </span>
                        ) : portalState === 'invited' ? (
                          <span
                            title="Einladung offen – Schüler kann bereits vollständig verplant werden"
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                          >
                            <Clock className="h-3 w-3" /> Wartet auf Aktivierung
                          </span>
                        ) : (
                          <span
                            title="Kein Schüler-Login & keine E-Mail – voll verplanbar, jederzeit einladbar"
                            className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800"
                          >
                            <Clock className="h-3 w-3" /> Nur Planung (ohne Portal)
                          </span>
                        )}
                        {Boolean(stu.email?.trim()) && !stu.reminderEmailsEnabled && (
                          <span
                            title="Automatische E-Mail-Terminerinnerungen für diesen Schüler deaktiviert"
                            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                          >
                            <BellOff className="h-3 w-3" /> Erinnerungen aus
                          </span>
                        )}
                        {stu.openForShortNotice === false && (
                          <span
                            title="Nicht im Spontan-Nachrücker-Radar bei kurzfristigen Absagen berücksichtigen"
                            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                          >
                            <Radar className="h-3 w-3" /> Kein Spontan-Nachrücker
                          </span>
                        )}
                        {nextIntensive && (
                          <span
                            title={`${nextIntensive.title}: ${formatDateDe(nextIntensive.startDate)}–${formatDateDe(nextIntensive.endDate)} · ${nextIntensive.intensiveUnitsPerWeek} Std./Woche (${nextIntensive.dailyStartTime}–${nextIntensive.dailyEndTime})`}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 ring-1 ring-amber-300"
                          >
                            <Flame className="h-3 w-3 text-amber-600" /> Intensiv / Ferien
                          </span>
                        )}
                        {stu.createdViaQuickAdd && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
                            <QuickAddIcon className="h-3 w-3" /> Schnell-Anlage
                          </span>
                        )}
                        {stu.trainingStatus === 'passed' ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                            Bestanden
                          </span>
                        ) : isStudentArchivedOrPassed(stu) ? (
                          <span className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            Archiviert
                          </span>
                        ) : stu.trainingStatus === 'paused' || stu.studentStatus === 'paused' ? (
                          <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            Pausiert
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {regUnits} allg. Std. · Wunsch:{' '}
                        {stu.desiredLessonsPerWeek}×/Woche ({stu.lessonDurationMin} Min.) ·{' '}
                        {branch ? branch.name : 'Keine Filiale'}
                      </p>
                    </div>
                    <VehicleBadge
                      code={stu.nextLessonVehicle.vehicleCode}
                      vehicleType={stu.nextLessonVehicle.vehicleType}
                      secondaryCode={stu.nextLessonVehicle.secondaryVehicleCode}
                      secondaryVehicleType={stu.nextLessonVehicle.secondaryVehicleType}
                      transmission={stu.nextLessonVehicle.transmission}
                    />
                  </div>

                  {b197Phase && (
                    <div
                      className={`mt-2 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        b197Phase.inManualPhase
                          ? 'bg-teal-50 text-teal-800'
                          : 'bg-blue-50 text-blue-800'
                      }`}
                    >
                      B197: {b197Phase.label}
                    </div>
                  )}

                  {stu.examCountdown && stu.practicalExamStatus !== 'none' && (
                    <div
                      className={`mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                        stu.examCountdown.examStatus === 'passed'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : stu.examCountdown.examStatus === 'failed' ||
                              stu.examCountdown.readinessStatus === 'critical_bottleneck'
                            ? 'border-rose-200 bg-rose-50 text-rose-800'
                            : stu.examCountdown.readinessStatus === 'tight'
                              ? 'border-amber-200 bg-amber-50 text-amber-900'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          stu.examCountdown.examStatus === 'passed'
                            ? 'bg-emerald-500'
                            : stu.examCountdown.examStatus === 'failed' ||
                                stu.examCountdown.readinessStatus === 'critical_bottleneck'
                              ? 'bg-rose-600'
                              : stu.examCountdown.readinessStatus === 'tight'
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                        }`}
                      />
                      <GraduationCap className="h-3.5 w-3.5 shrink-0" />
                      {stu.examCountdown.examStatus === 'passed' ? (
                        <span>
                          Prüfung bestanden
                          {stu.examCountdown.examDateIso
                            ? ` (${formatDateDe(stu.examCountdown.examDateIso)})`
                            : ''}
                        </span>
                      ) : stu.examCountdown.examStatus === 'failed' ? (
                        <span>Nicht bestanden (14 T. Sperrfrist)</span>
                      ) : (
                        <span>
                          Prüfung {formatExamCountdownLabel(stu.examCountdown.daysUntilExam)}
                          {stu.examCountdown.examDateIso
                            ? ` (${formatDateDe(stu.examCountdown.examDateIso)}${
                                stu.examCountdown.examTime
                                  ? ` · ${stu.examCountdown.examTime}`
                                  : ''
                              })`
                            : ''}{' '}
                          · Soll:{' '}
                          {stu.examCountdown.requiredUnitsPerWeek.toFixed(1).replace('.', ',')}{' '}
                          Std./Wo.
                        </span>
                      )}
                    </div>
                  )}

                  {(reqSpecial.overland > 0 ||
                    reqSpecial.highway > 0 ||
                    reqSpecial.night > 0 ||
                    stu.completedSpecialUnits > 0) && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {reqSpecial.overland > 0 && (
                        <MiniProgressBar
                          label="Überland"
                          current={stu.completedOverlandUnits ?? 0}
                          target={reqSpecial.overland}
                          tone="emerald"
                        />
                      )}
                      {reqSpecial.highway > 0 && (
                        <MiniProgressBar
                          label="Autobahn"
                          current={stu.completedHighwayUnits ?? 0}
                          target={reqSpecial.highway}
                          tone="sky"
                        />
                      )}
                      {reqSpecial.night > 0 && (
                        <MiniProgressBar
                          label="Nacht"
                          current={stu.completedNightUnits ?? 0}
                          target={reqSpecial.night}
                          tone="indigo"
                        />
                      )}
                      {(stu.completedSpecialUnits ?? 0) > 0 && (
                        <span className="inline-flex items-center rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 text-[11px] font-semibold text-purple-800">
                          Klassen-SF: {stu.completedSpecialUnits}
                        </span>
                      )}
                    </div>
                  )}

                  {workspace.school &&
                    (reqSpecial.overland > 0 || reqSpecial.highway > 0 || reqSpecial.night > 0) &&
                    (() => {
                      const openOl = Math.max(
                        0,
                        reqSpecial.overland - (stu.completedOverlandUnits ?? 0),
                      );
                      const openHw = Math.max(
                        0,
                        reqSpecial.highway - (stu.completedHighwayUnits ?? 0),
                      );
                      const openNi = Math.max(
                        0,
                        reqSpecial.night - (stu.completedNightUnits ?? 0),
                      );
                      if (openOl + openHw + openNi === 0) return null;
                      const chainCfg = resolveSpecialRideChainConfig(workspace.school);
                      const chainParts: string[] = [];
                      if (openOl > 0) {
                        chainParts.push(
                          `ÜL: ${buildSpecialRidePackagePlan(openOl, chainCfg.overlandPreferredUnits).join('+')}`,
                        );
                      }
                      if (openHw > 0) {
                        chainParts.push(
                          `AB: ${buildSpecialRidePackagePlan(openHw, chainCfg.highwayPreferredUnits).join('+')}`,
                        );
                      }
                      if (openNi > 0) {
                        chainParts.push(
                          `NF: ${buildSpecialRidePackagePlan(openNi, chainCfg.nightPreferredUnits).join('+')}`,
                        );
                      }
                      return (
                        <div className="mt-1.5 text-[11px] font-medium text-emerald-800">
                          Empfohlene Block-Ketten: {chainParts.join(' · ')} Einh.
                        </div>
                      );
                    })()}

                  {(() => {
                    const prog = computeStudentTrainingProgress(stu);
                    const stuBuddies = (workspace.rideBuddies ?? []).filter(
                      (b) =>
                        b.effectiveActive &&
                        (b.studentAId === stu.id || b.studentBId === stu.id),
                    );
                    return (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ${
                            prog.theoryPassed
                              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          Theorie: {prog.theoryPassed ? '✓ Bestanden' : 'Offen'}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ${
                            prog.basicTrainingCompleted
                              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          Grundausb.: {prog.basicTrainingCompleted ? '✓' : 'Offen'}
                        </span>
                        {prog.isB197 && (
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              prog.b197ManualDone >= prog.b197ManualTarget
                                ? 'bg-teal-50 text-teal-800 ring-1 ring-teal-200'
                                : 'bg-blue-50 text-blue-800 ring-1 ring-blue-200'
                            }`}
                          >
                            Schaltwagen {prog.b197ManualDone}/{prog.b197ManualTarget}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ${
                            prog.examReadinessApproved
                              ? 'bg-teal-50 text-teal-800 ring-1 ring-teal-200'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {prog.examReadinessApproved ? 'Prüfungsreif ✓' : 'In Ausbildung'}
                        </span>
                        {(() => {
                          const comp = evaluateStudentCompetencySummary(
                            stu,
                            workspace.school?.competencyAreas,
                          );
                          return (
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold ${
                                comp.allCompetenciesGreen
                                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              Kompetenz {comp.greenCount}/{comp.totalCount}
                            </span>
                          );
                        })()}
                        {stuBuddies.length > 0 && (
                          <span className="rounded-full bg-violet-50 px-2 py-0.5 font-semibold text-violet-800 ring-1 ring-violet-200">
                            🤝{' '}
                            {stuBuddies
                              .map((b) =>
                                b.studentAId === stu.id
                                  ? b.studentBFirstName
                                  : b.studentAFirstName,
                              )
                              .join(', ')}
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  <div className="mt-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">Fahrzeugregel:</span>{' '}
                    {stu.nextLessonVehicle.reason}
                  </div>

                  <div className="mt-2 flex flex-wrap items-start justify-between gap-2 text-xs text-slate-600">
                    <div className="flex items-start gap-1.5">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>
                        {formatSingleLineAddress({
                          street: stu.homeStreet,
                          postalCode: stu.homePostalCode,
                          city: stu.homeCity,
                        }) || 'Keine Adresse hinterlegt'}
                      </span>
                    </div>
                    {stu.homeLat !== null && stu.homeLng !== null ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        GPS aktiv
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        Keine GPS-Koordinaten
                      </span>
                    )}
                  </div>

                  <div className="mt-2 text-[11px] text-slate-500">
                    Zeitfenster:{' '}
                    {
                      stu.availabilities.filter(
                        (a) => resolveAvailabilityPriority(a) !== 'blocked',
                      ).length
                    }{' '}
                    verfügbar
                    {stu.availabilities.filter(
                      (a) =>
                        resolveAvailabilityPriority(a) === 'preferred' &&
                        !isAvailabilitySlotExpired(a, todayIso()),
                    ).length > 0
                      ? ` (${
                          stu.availabilities.filter(
                            (a) =>
                              resolveAvailabilityPriority(a) === 'preferred' &&
                              !isAvailabilitySlotExpired(a, todayIso()),
                          ).length
                        } Wunschzeit)`
                      : ''}{' '}
                    ·{' '}
                    {
                      stu.availabilities.filter(
                        (a) => resolveAvailabilityPriority(a) === 'blocked',
                      ).length
                    }{' '}
                    Ausschlüsse
                    {stu.email ? ` · ${stu.email}` : ' · Ohne E-Mail-Adresse'}
                  </div>

                  {stu.inviteDeliveryStatus === 'failed' && stu.accountStatus === 'pending_activation' && (
                    <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Einladungs-E-Mail unzustellbar: {stu.inviteDeliveryError || 'SMTP-Fehler'}.
                        Bitte E-Mail prüfen oder Einladungslink direkt per Messenger kopieren.
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                  {portalState === 'no_portal' && (
                    <button
                      type="button"
                      onClick={() => openPortalInviteDialog(stu)}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Ins Portal einladen</span>
                    </button>
                  )}
                  {portalState === 'invited' && stu.activeInviteToken && (
                    <button
                      type="button"
                      onClick={() => void handleCopyActiveInvite(stu)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      title="Aktiven Einladungslink kopieren (ohne den gesendeten Link zu entwerten)"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Link kopieren</span>
                    </button>
                  )}
                  {portalState === 'invited' && (
                    <button
                      type="button"
                      disabled={creatingInviteId === stu.id || !stu.isActive}
                      onClick={() => void handleCreateInvite(stu, Boolean(stu.email))}
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                    >
                      {stu.email ? <Send className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                      <span>
                        {creatingInviteId === stu.id
                          ? 'Sende…'
                          : stu.email
                            ? 'Einladung erneut senden'
                            : 'Neuen Link erzeugen'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDrawerStudentId(stu.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    title="Kompakte Kurzansicht rechts öffnen"
                  >
                    <Eye className="h-3.5 w-3.5 text-teal-700" />
                    <span>Kurzansicht</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryStudent(stu);
                      setHistoryEditRideId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100"
                    title="Chronologische Ausbildungs- & Terminhistorie anzeigen"
                  >
                    <History className="h-3.5 w-3.5" />
                    <span>Historie</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProofStudent(stu)}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                    title="Unterschriftsreifen Sammel-Ausbildungsnachweis (A4 / PDF) drucken"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Ausbildungsnachweis</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(stu)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Bearbeiten</span>
                  </button>
                  {isStudentArchivedOrPassed(stu) ? (
                    <button
                      type="button"
                      disabled={restoringId === stu.id}
                      onClick={() => void handleRestoreStudent(stu)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <RestoreStudentIcon className="h-3.5 w-3.5" />
                      <span>
                        {restoringId === stu.id ? 'Reaktiviere…' : 'Wiederherstellen'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setArchiveTarget(stu);
                        setArchiveTargetStatus(
                          stu.practicalExamStatus === 'passed' ? 'passed' : 'archived',
                        );
                        setArchiveCancelFuture(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <ArchiveStudentIcon className="h-3.5 w-3.5" />
                      <span>Archivieren</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAnonymizeTarget(stu)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50"
                    title="Personenbezogene Daten (Name, E-Mail, Adresse, Telefon, Zeiten) unwiderruflich entfernen; Stundenstatistik bleibt anonym erhalten"
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    <span>Anonymisieren</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(stu)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Löschen</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <StudentQuickDrawer
        student={
          drawerStudentId
            ? workspace.students.find((s) => s.id === drawerStudentId) ?? null
            : null
        }
        lessons={workspace.lessons}
        school={workspace.school}
        onClose={() => setDrawerStudentId(null)}
        onOpenSlotFinder={onOpenSlotFinderForStudent}
        onNewLesson={onNewLessonForStudent}
        onEditStudent={(s) => openEdit(s)}
        onOpenHistory={(s) => {
          setHistoryStudent(s);
          setHistoryEditRideId(null);
        }}
        onOpenProof={(s) => setProofStudent(s)}
      />

      <Modal
        isOpen={modalOpen}
        title={editing ? 'Fahrschüler bearbeiten' : 'Neuen Fahrschüler anlegen'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-3xl"
      >
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <SegmentedTabs
            value={studentModalTab}
            onChange={setStudentModalTab}
            items={[
              {
                id: 'basic',
                label: 'Stammdaten & Adresse',
                icon: <MapPin className="h-3.5 w-3.5" />,
                tone: 'emerald',
              },
              {
                id: 'training',
                label: 'Ausbildung, Fahrzeug & Prüfung',
                icon: <Users className="h-3.5 w-3.5" />,
                tone: 'teal',
              },
              {
                id: 'portal',
                label: 'Zeitfenster & Portal',
                icon: <KeyRound className="h-3.5 w-3.5" />,
                badge: availabilities.length,
                tone: 'sky',
              },
            ]}
          />

          {studentModalTab === 'basic' && (
            <div className="space-y-4">
              {/* Stammdaten */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Name *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  {duplicateNameMatches.length > 0 && (
                    <div className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                      <span>
                        Hinweis: Es existiert bereits ein aktiver Fahrschüler namens „
                        {duplicateNameMatches[0].fullName}“ (Klasse{' '}
                        {duplicateNameMatches[0].licenseClass}
                        {duplicateNameMatches[0].homeCity
                          ? `, ${duplicateNameMatches[0].homeCity}`
                          : ''}
                        ). Bitte prüfe, ob es sich um einen Doppel-Eintrag handelt.
                      </span>
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Kürzel</label>
                  <input
                    type="text"
                    maxLength={12}
                    value={shortCode}
                    onChange={(e) => setShortCode(e.target.value)}
                    placeholder="z. B. LW"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Telefon
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Stammfiliale
                  </label>
                  <select
                    value={defaultBranchId}
                    onChange={(e) => setDefaultBranchId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Keine feste Filiale</option>
                    {workspace.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                {schoolInstructors.length > 0 && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Hauptfahrlehrer
                    </label>
                    <select
                      value={primaryInstructorId}
                      onChange={(e) => setPrimaryInstructorId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Kein fester (Fahrschul-Pool)</option>
                      {schoolInstructors.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
                  <select
                    value={studentStatus}
                    onChange={(e) => setStudentStatus(e.target.value as StudentStatus)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="active">Aktiv</option>
                    <option value="paused">Pausiert</option>
                    <option value="completed">Abgeschlossen</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/35 p-3.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Ausbildungsklasse
                  </label>
                  <select
                    value={licenseClass}
                    onChange={(e) => setLicenseClass(e.target.value as LicenseClass)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                  >
                    {ALL_LICENSE_CLASSES.map((cls) => (
                      <option key={cls} value={cls}>
                        {LICENSE_CLASS_LABELS[cls]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Dauer je Termin
                  </label>
                  <select
                    value={lessonDurationMin}
                    onChange={(e) =>
                      setLessonDurationMin(Number(e.target.value) as 45 | 90 | 135)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value={45}>45 Minuten</option>
                    <option value={90}>90 Minuten (Doppelstunde)</option>
                    <option value={135}>135 Minuten</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Std./Woche (Wunsch)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={desiredLessonsPerWeek}
                    onChange={(e) => setDesiredLessonsPerWeek(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Adresse + OSM */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Wohn- / Abholadresse
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleGeocode()}
                    disabled={geocoding}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 ring-1 ring-slate-200"
                  >
                    <Search className="h-3 w-3" />
                    <span>{geocoding ? 'Suche…' : 'Koordinaten über OSM ermitteln'}</span>
                  </button>
                </div>
                <div className="mt-2.5">
                  <input
                    type="text"
                    placeholder="Straße Hausnummer, PLZ Ort (z. B. Ob. Bachstraße 14, 94315 Straubing)"
                    value={homeAddress}
                    onChange={(e) => setHomeAddress(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>

                <div className="rounded-xl border border-slate-200 bg-white/90 p-3">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {t('students.preferredLanguageLabel')}
                  </label>
                  <select
                    value={preferredLanguage}
                    onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguage)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                  >
                    {SUPPORTED_LANGUAGES.map((code) => {
                      const meta = SUPPORTED_LANGUAGE_META[code];
                      return (
                        <option key={code} value={code}>
                          {meta.nativeLabel} ({meta.germanLabel})
                        </option>
                      );
                    })}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {t('students.preferredLanguageHint')}
                  </p>
                </div>
                <div className="mt-2 font-mono text-[11px] text-slate-500">
                  {!homeAddress.trim()
                    ? 'Optional: Bei Eingabe einer Adresse/eines Orts werden die GPS-Koordinaten beim Speichern automatisch bestimmt.'
                    : editing && homeAddress.trim() !== initialHomeAddress.trim()
                      ? 'Adresse geändert — GPS-Koordinaten werden beim Speichern automatisch neu bestimmt.'
                      : homeLat.trim() &&
                          homeLng.trim() &&
                          Number.isFinite(Number(homeLat)) &&
                          Number.isFinite(Number(homeLng))
                        ? `GPS: ${Number(homeLat).toFixed(4)}, ${Number(homeLng).toFixed(4)}`
                        : 'GPS-Koordinaten werden beim Speichern automatisch bestimmt.'}
                </div>
              </div>
            </div>
          )}

          {studentModalTab === 'training' &&
            (() => {
              const reqModalSpecial = getRequiredSpecialUnits(licenseClass);
              const modalB197Info =
                licenseClass === 'B197'
                  ? getB197PhaseInfo(
                      completedRegularUnits,
                      b197SwitchAtLesson.trim()
                        ? Number(b197SwitchAtLesson)
                        : workspace.workRules.b197ManualFromLesson,
                      workspace.workRules.b197ManualLessonCount,
                    )
                  : null;
              return (
                <div className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50/40 p-4">
                  <h3 className="text-xs font-bold tracking-wide text-teal-900 uppercase">
                    Fahrzeugzuordnung, B197-Schwelle &amp; Stunden-Zähler (Klasse {licenseClass})
                  </h3>

                  {modalB197Info && (
                    <div
                      className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                        modalB197Info.inManualPhase
                          ? 'bg-teal-100/80 text-teal-900'
                          : 'bg-blue-100/80 text-blue-900'
                      }`}
                    >
                      B197-Status: {modalB197Info.label}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Hauptfahrzeug-Vorgabe
                      </label>
                      <select
                        value={vehicleOverrideId}
                        onChange={(e) => {
                          const vid = e.target.value;
                          setVehicleOverrideId(vid);
                          const veh = workspace.vehicles.find((v) => v.id === vid);
                          setTransmissionOverride(veh ? veh.transmission : '');
                        }}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">Automatisch nach Klassenregel</option>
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
                        value={secondaryVehicleOverrideId}
                        onChange={(e) => setSecondaryVehicleOverrideId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">Automatisch / keins</option>
                        {workspace.vehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.code} · {v.label} ({VEHICLE_TYPE_LABELS[v.vehicleType ?? 'car_manual']})
                          </option>
                        ))}
                      </select>
                    </div>

                    {licenseClass === 'B197' && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          B197: Schaltphase ab Allg.-Std.
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          placeholder={`Standard (${workspace.workRules.b197ManualFromLesson})`}
                          value={b197SwitchAtLesson}
                          onChange={(e) => setB197SwitchAtLesson(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                        />
                      </div>
                    )}
                  </div>

                  {licenseClass === 'BE' && (
                    <div className="rounded-xl bg-teal-50/80 px-3 py-2 text-xs text-teal-900">
                      <strong>Regel Klasse BE:</strong> Zugfahrzeug (Schalter/Automatik) flexibel
                      und Übungsstunden optional auch ohne Anhänger möglich. Die{' '}
                      <strong>5 Pflicht-Sonderfahrten</strong> (3× Überland, 1× Autobahn, 1× Nacht)
                      werden immer mit Anhänger geplant.
                    </div>
                  )}

                  {['A', 'A2', 'A1', 'AM'].includes(licenseClass) && (
                    <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <strong>Verbundregel Motorrad ({licenseClass}):</strong> Das Motorrad wird
                      automatisch zusammen mit einem freien Begleitfahrzeug (PKW, Schalter oder
                      Automatik) geplant.
                    </div>
                  )}

                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-slate-700">
                      Absolvierte Einheiten (automatisch bei „Absolviert“ + manuell korrigierbar)
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Allgemein (Ist)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={completedRegularUnits}
                          onChange={(e) => setCompletedRegularUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Überland{' '}
                          {reqModalSpecial.overland > 0 ? `(Soll ${reqModalSpecial.overland})` : ''}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={completedOverlandUnits}
                          onChange={(e) => setCompletedOverlandUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Autobahn{' '}
                          {reqModalSpecial.highway > 0 ? `(Soll ${reqModalSpecial.highway})` : ''}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={completedHighwayUnits}
                          onChange={(e) => setCompletedHighwayUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Nacht{' '}
                          {reqModalSpecial.night > 0 ? `(Soll ${reqModalSpecial.night})` : ''}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={completedNightUnits}
                          onChange={(e) => setCompletedNightUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Klassen-SF (Ist)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={completedSpecialUnits}
                          onChange={(e) => setCompletedSpecialUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Praktische Prüfung: Countdown, Soll-Takt & Engpass-Warnung */}
                  {(() => {
                    const livePreviewCountdown = computeStudentExamCountdownPreview({
                      student: {
                        id: editing?.id ?? 'preview',
                        licenseClass,
                        completedOverlandUnits: Number(completedOverlandUnits) || 0,
                        completedHighwayUnits: Number(completedHighwayUnits) || 0,
                        completedNightUnits: Number(completedNightUnits) || 0,
                        completedSpecialUnits: Number(completedSpecialUnits) || 0,
                        desiredLessonsPerWeek: Number(desiredLessonsPerWeek) || 0,
                        lessonDurationMin,
                        availabilities,
                        practicalExamDate: practicalExamDate.trim() || null,
                        practicalExamTime: practicalExamTime.trim() || null,
                        practicalExamStatus,
                        estimatedRemainingRegularUnits: Math.max(
                          0,
                          Number(estimatedRemainingRegularUnits) || 0,
                        ),
                        examCountdownBufferDays: Math.max(
                          0,
                          Number(examCountdownBufferDays) || 0,
                        ),
                        examAutoAdjustWeeklyTarget,
                        practicalExamFailedAt: editing?.practicalExamFailedAt ?? null,
                      },
                      schoolLessons: workspace.schoolLessons ?? workspace.lessons,
                      workRules: workspace.workRules,
                      blockedPeriods: workspace.blockedPeriods,
                      branches: workspace.branches,
                    });
                    const canSyncExamBlock =
                      practicalExamStatus === 'scheduled' &&
                      Boolean(practicalExamDate.trim()) &&
                      Boolean(practicalExamTime.trim());

                    return (
                      <div className="space-y-3 rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                            <GraduationCap className="h-4 w-4 text-indigo-700" />
                            <span>Prüfungs-Countdown &amp; Soll-Takt</span>
                          </div>
                          {livePreviewCountdown && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                                livePreviewCountdown.examStatus === 'passed'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : livePreviewCountdown.examStatus === 'failed' ||
                                      livePreviewCountdown.readinessStatus === 'critical_bottleneck'
                                    ? 'border-rose-300 bg-rose-50 text-rose-900'
                                    : livePreviewCountdown.readinessStatus === 'tight'
                                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              }`}
                            >
                              {livePreviewCountdown.examStatus === 'passed'
                                ? 'Bestanden'
                                : livePreviewCountdown.examStatus === 'failed'
                                  ? 'Nicht bestanden (14 T. Sperrfrist)'
                                  : livePreviewCountdown.readinessStatus === 'critical_bottleneck'
                                    ? 'Kritischer Engpass'
                                    : livePreviewCountdown.readinessStatus === 'tight'
                                      ? 'Erhöhter Takt'
                                      : 'Im Plan'}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">
                              Prüfungs-Status
                            </label>
                            <select
                              value={practicalExamStatus}
                              onChange={(e) =>
                                setPracticalExamStatus(e.target.value as PracticalExamStatus)
                              }
                              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                            >
                              <option value="none">Kein Termin</option>
                              <option value="scheduled">Angesetzt</option>
                              <option value="passed">Bestanden</option>
                              <option value="failed">Nicht bestanden (Sperrfrist)</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">
                              Prüfungstermin (Datum)
                            </label>
                            <input
                              type="date"
                              value={practicalExamDate}
                              onChange={(e) => {
                                const val = e.target.value;
                                setPracticalExamDate(val);
                                if (val.trim() && practicalExamStatus === 'none') {
                                  setPracticalExamStatus('scheduled');
                                }
                              }}
                              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">
                              Prüfungsuhrzeit (optional)
                            </label>
                            <input
                              type="time"
                              value={practicalExamTime}
                              onChange={(e) => setPracticalExamTime(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-600">
                              Prüfungsdauer (Min.)
                            </label>
                            <input
                              type="number"
                              min={30}
                              max={240}
                              step={15}
                              value={practicalExamDurationMin}
                              onChange={(e) => setPracticalExamDurationMin(Number(e.target.value))}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-600">
                              Geschätzte Rest-Übungsstunden (à {lessonDurationMin}m)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={200}
                              value={estimatedRemainingRegularUnits}
                              onChange={(e) =>
                                setEstimatedRemainingRegularUnits(Number(e.target.value))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-600">
                              Puffer-Tage vor Prüfung
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={30}
                              value={examCountdownBufferDays}
                              onChange={(e) => setExamCountdownBufferDays(Number(e.target.value))}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5 rounded-lg border border-indigo-200/70 bg-white/80 p-2.5 text-xs">
                          <label className="flex items-center gap-2 text-slate-700">
                            <input
                              type="checkbox"
                              checked={practicalExamVisibleToStudent}
                              onChange={(e) => setPracticalExamVisibleToStudent(e.target.checked)}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Prüfungs-Countdown im Schüler-Portal anzeigen</span>
                          </label>
                          <label className="flex items-center gap-2 text-slate-700">
                            <input
                              type="checkbox"
                              checked={examAutoAdjustWeeklyTarget}
                              onChange={(e) => setExamAutoAdjustWeeklyTarget(e.target.checked)}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>
                              Wochenziel in der KI-Planung automatisch auf Soll-Takt anheben
                            </span>
                          </label>
                          <label
                            className={`flex items-center gap-2 ${
                              canSyncExamBlock ? 'text-slate-700' : 'text-slate-400'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={!canSyncExamBlock}
                              checked={canSyncExamBlock && syncExamCalendarBlock}
                              onChange={(e) => setSyncExamCalendarBlock(e.target.checked)}
                              className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 disabled:opacity-50"
                            />
                            <Lock className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                            <span>
                              Prüfungs-Block im Kalender reservieren (gesperrt, blockiert Fahrlehrer
                              &amp; Fahrzeug)
                            </span>
                          </label>
                          {!canSyncExamBlock && (
                            <p className="pl-6 text-[11px] text-slate-500">
                              Hinweis: Für die automatische Kalender-Reservierung Status „Angesetzt“,
                              Datum und Prüfungsuhrzeit eintragen.
                            </p>
                          )}
                        </div>

                        {livePreviewCountdown && (
                          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                            {livePreviewCountdown.examStatus === 'failed' ? (
                              <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-rose-900">
                                <p className="font-semibold">
                                  Gesetzliche Sperrfrist (14 Tage nach nicht bestandener Prüfung)
                                </p>
                                <p className="text-[11px]">
                                  Frühester Wiederholungstermin:{' '}
                                  <strong>
                                    {livePreviewCountdown.failedRetakeEarliestDateIso
                                      ? formatDateDe(
                                          livePreviewCountdown.failedRetakeEarliestDateIso,
                                        )
                                      : '–'}
                                  </strong>
                                  {livePreviewCountdown.failedRetakeRemainingDays !== null &&
                                  livePreviewCountdown.failedRetakeRemainingDays > 0
                                    ? ` (noch ${livePreviewCountdown.failedRetakeRemainingDays} Tage)`
                                    : ' (Sperrfrist abgelaufen – neuer Termin möglich)'}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPracticalExamStatus('scheduled');
                                    setPracticalExamDate(
                                      livePreviewCountdown.failedRetakeEarliestDateIso ||
                                        addDays(todayIso(), 14),
                                    );
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-800"
                                >
                                  <CalendarClock className="h-3.5 w-3.5" />
                                  <span>Neuen Wiederholungstermin setzen</span>
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                  <div className="rounded-lg bg-slate-50 p-2">
                                    <div className="text-[10px] font-semibold text-slate-500 uppercase">
                                      Countdown &amp; Stichtag
                                    </div>
                                    <div className="mt-0.5 font-bold text-slate-900">
                                      {formatExamCountdownLabel(livePreviewCountdown.daysUntilExam)}
                                    </div>
                                    <div className="text-[11px] text-slate-600">
                                      Trainings-Stichtag:{' '}
                                      {livePreviewCountdown.effectiveCutoffDateIso
                                        ? formatDateDe(livePreviewCountdown.effectiveCutoffDateIso)
                                        : '–'}{' '}
                                      ({livePreviewCountdown.effectiveTrainingDays} Tage /{' '}
                                      {livePreviewCountdown.remainingWeeks
                                        .toFixed(1)
                                        .replace('.', ',')}{' '}
                                      Wo.)
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-slate-50 p-2">
                                    <div className="text-[10px] font-semibold text-slate-500 uppercase">
                                      Offener Bedarf
                                    </div>
                                    <div className="mt-0.5 font-bold text-slate-900">
                                      {livePreviewCountdown.totalRemainingUnits} Std. noch offen
                                    </div>
                                    <div className="text-[11px] text-slate-600">
                                      SF: {livePreviewCountdown.openSpecialUnits.total} (ÜL{' '}
                                      {livePreviewCountdown.openSpecialUnits.overland}, AB{' '}
                                      {livePreviewCountdown.openSpecialUnits.highway}, N{' '}
                                      {livePreviewCountdown.openSpecialUnits.night}) · Übung:{' '}
                                      {livePreviewCountdown.estimatedRemainingRegularUnits} ·
                                      geplant: −{livePreviewCountdown.futurePlannedUnits}
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-slate-50 p-2">
                                    <div className="text-[10px] font-semibold text-slate-500 uppercase">
                                      Soll-Takt vs. Wunsch
                                    </div>
                                    <div className="mt-0.5 font-mono font-bold text-slate-900">
                                      {livePreviewCountdown.requiredUnitsPerWeek
                                        .toFixed(1)
                                        .replace('.', ',')}{' '}
                                      Std./Wo.
                                    </div>
                                    <div className="text-[11px] text-slate-600">
                                      Wunsch: {livePreviewCountdown.desiredLessonsPerWeek} Std./Wo.
                                      {livePreviewCountdown.hasAvailabilitySlots &&
                                      livePreviewCountdown.availableCapacityUnitsUntilExam !== null
                                        ? ` · Kapazität: ${livePreviewCountdown.availableCapacityUnitsUntilExam} Std.`
                                        : ''}
                                    </div>
                                  </div>
                                </div>

                                {livePreviewCountdown.nightDriveWarning && (
                                  <div className="flex items-start gap-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2 text-[11px] text-indigo-900">
                                    <Moon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                    <span>{livePreviewCountdown.nightDriveWarning}</span>
                                  </div>
                                )}

                                {livePreviewCountdown.reasons.length > 0 && (
                                  <ul className="space-y-1 text-[11px] text-slate-700">
                                    {livePreviewCountdown.reasons.map((r, idx) => (
                                      <li key={idx} className="flex items-start gap-1.5">
                                        {livePreviewCountdown.readinessStatus === 'on_track' ? (
                                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                        ) : (
                                          <AlertTriangle
                                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                              livePreviewCountdown.readinessStatus ===
                                              'critical_bottleneck'
                                                ? 'text-rose-600'
                                                : 'text-amber-600'
                                            }`}
                                          />
                                        )}
                                        <span>{r}</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}

                                {livePreviewCountdown.paceExceedsDesired &&
                                  livePreviewCountdown.recommendedWeeklyTarget >
                                    desiredLessonsPerWeek && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDesiredLessonsPerWeek(
                                          livePreviewCountdown.recommendedWeeklyTarget,
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                    >
                                      <Clock className="h-3.5 w-3.5" />
                                      <span>
                                        Wunsch-Kontingent auf{' '}
                                        {livePreviewCountdown.recommendedWeeklyTarget} Std./Wo.
                                        anheben
                                      </span>
                                    </button>
                                  )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {editing?.licenseClass === 'B197' && editing.b197Progress && (
                    <B197ProgressBarCard
                      progress={editing.b197Progress}
                      compact
                      canIssueOrPrint
                      onIssueAndPrint={() => setProofStudent(editing)}
                    />
                  )}

                  <TrainingProgressCard
                    student={{
                      ...(editing ?? {
                        id: 'preview',
                        schoolId: null,
                        instructorId: workspace.instructorProfile.id,
                        email: null,
                        hasLogin: false,
                        fullName: fullName || 'Schüler',
                        shortCode: null,
                        phone: null,
                        homeStreet: '',
                        homePostalCode: '',
                        homeCity: '',
                        homeLat: null,
                        homeLng: null,
                        defaultBranchId: null,
                        licenseClass,
                        completedLessonsCount: Number(completedRegularUnits) || 0,
                        completedRegularUnits: Number(completedRegularUnits) || 0,
                        completedOverlandUnits: Number(completedOverlandUnits) || 0,
                        completedHighwayUnits: Number(completedHighwayUnits) || 0,
                        completedNightUnits: Number(completedNightUnits) || 0,
                        completedSpecialUnits: Number(completedSpecialUnits) || 0,
                        b197SwitchAtLesson: null,
                        vehicleOverrideId: null,
                        secondaryVehicleOverrideId: null,
                        transmissionOverride: null,
                        desiredLessonsPerWeek: Number(desiredLessonsPerWeek) || 0,
                        lessonDurationMin,
                        studentStatus,
                        notes: null,
                        isActive: true,
                        availabilities: [],
                        nextLessonVehicle: workspace.students[0]?.nextLessonVehicle ?? {
                          vehicleId: null,
                          vehicleCode: '',
                          vehicleLabel: '',
                          secondaryVehicleId: null,
                          secondaryVehicleCode: null,
                          secondaryVehicleLabel: null,
                          transmission: 'manual',
                          reason: '',
                        },
                        requiredSpecialUnits: getRequiredSpecialUnits(licenseClass),
                      }),
                      licenseClass,
                      completedRegularUnits: Number(completedRegularUnits) || 0,
                      completedOverlandUnits: Number(completedOverlandUnits) || 0,
                      completedHighwayUnits: Number(completedHighwayUnits) || 0,
                      completedNightUnits: Number(completedNightUnits) || 0,
                      completedSpecialUnits: Number(completedSpecialUnits) || 0,
                      estimatedRemainingRegularUnits: Math.max(
                        0,
                        Number(estimatedRemainingRegularUnits) || 0,
                      ),
                      theoryExamPassed,
                      theoryExamPassedDate: theoryExamPassedDate.trim() || null,
                      basicTrainingCompleted,
                      examReadinessApproved,
                    }}
                    editable
                    saving={savingMilestones}
                    onUpdate={async (patch) => {
                      if (patch.theoryExamPassed !== undefined) {
                        setTheoryExamPassed(patch.theoryExamPassed);
                      }
                      if (patch.theoryExamPassedDate !== undefined) {
                        setTheoryExamPassedDate(patch.theoryExamPassedDate ?? '');
                      }
                      if (patch.basicTrainingCompleted !== undefined) {
                        setBasicTrainingCompleted(patch.basicTrainingCompleted);
                      }
                      if (patch.examReadinessApproved !== undefined) {
                        setExamReadinessApproved(patch.examReadinessApproved);
                      }
                      if (patch.estimatedRemainingRegularUnits !== undefined) {
                        setEstimatedRemainingRegularUnits(patch.estimatedRemainingRegularUnits);
                      }
                      if (editing) {
                        setSavingMilestones(true);
                        try {
                          await updateStudentMilestones(editing.id, patch);
                          pushToast('success', 'Ausbildungsstand aktualisiert.');
                        } catch (err) {
                          pushToast(
                            'error',
                            err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.',
                          );
                        } finally {
                          setSavingMilestones(false);
                        }
                      }
                    }}
                  />

                  {editing && (
                    <CompetencyChecklistCard
                      student={{
                        ...(workspace.students.find((s) => s.id === editing.id) ?? editing),
                        licenseClass,
                        completedOverlandUnits: Number(completedOverlandUnits) || 0,
                        completedHighwayUnits: Number(completedHighwayUnits) || 0,
                        completedNightUnits: Number(completedNightUnits) || 0,
                        completedSpecialUnits: Number(completedSpecialUnits) || 0,
                        examReadinessApproved,
                      }}
                      areas={workspace.school?.competencyAreas}
                      editable
                      saving={savingCompetency || savingMilestones}
                      onChangeStatus={async (competencyKey, status) => {
                        setSavingCompetency(true);
                        try {
                          await updateStudentCompetencies(editing.id, [
                            { competencyKey, status },
                          ]);
                          pushToast('success', 'Kompetenz-Ampel gespeichert.');
                        } catch (err) {
                          pushToast(
                            'error',
                            err instanceof Error
                              ? err.message
                              : 'Kompetenz-Checkliste konnte nicht gespeichert werden.',
                          );
                        } finally {
                          setSavingCompetency(false);
                        }
                      }}
                      onApproveExamReadiness={async () => {
                        setSavingMilestones(true);
                        try {
                          setExamReadinessApproved(true);
                          await updateStudentMilestones(editing.id, {
                            examReadinessApproved: true,
                          });
                          pushToast('success', 'Schüler als prüfungsreif freigegeben!');
                        } catch (err) {
                          pushToast(
                            'error',
                            err instanceof Error
                              ? err.message
                              : 'Freigabe fehlgeschlagen.',
                          );
                        } finally {
                          setSavingMilestones(false);
                        }
                      }}
                    />
                  )}
                </div>
              );
            })()}

          {studentModalTab === 'portal' && (
            <div className="space-y-4">
              {/* Portal-Zugang (passwortloses Einladungs-Onboarding & Terminerinnerungen) */}
              <div className="space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/35 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <KeyRound className="h-4 w-4 text-sky-700" />
                  <span>Fahrschüler-Zugang &amp; Benachrichtigungen (kein Initialpasswort nötig)</span>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    E-Mail-Adresse (optional für Portal-Einladung &amp; Erinnerungen)
                  </label>
                  <input
                    type="email"
                    placeholder="schueler@beispiel.de (leer = nur Planung ohne Portal)"
                    value={email}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setEmail(nextVal);
                      if (!nextVal.trim()) {
                        setPassword('');
                        setShowManualPassword(false);
                      } else if (
                        editing &&
                        !editing.email?.trim() &&
                        !editing.hasLogin &&
                        !inviteToggleTouched
                      ) {
                        setSendInviteEmailOnSave(true);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>

                <div className="rounded-xl border border-slate-200 bg-white/90 p-3">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {t('students.preferredLanguageLabel')}
                  </label>
                  <select
                    value={preferredLanguage}
                    onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguage)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                  >
                    {SUPPORTED_LANGUAGES.map((code) => {
                      const meta = SUPPORTED_LANGUAGE_META[code];
                      return (
                        <option key={code} value={code}>
                          {meta.nativeLabel} ({meta.germanLabel})
                        </option>
                      );
                    })}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {t('students.preferredLanguageHint')}
                  </p>
                </div>

                {!email.trim() && (
                  <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-white/90 p-2.5 text-[11px] leading-relaxed text-slate-700">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
                    <span>
                      <strong>Modus „Nur Planung“:</strong> Ohne E-Mail-Adresse werden kein
                      Portal-Login und keine automatischen E-Mail-Erinnerungen aktiviert. Der
                      Schüler kann trotzdem sofort verplant werden; die Einladung ist jederzeit
                      nachträglich möglich. Bitte informiere den Fahrschüler gemäß Art. 13 DSGVO
                      über die Datenverarbeitung (z. B. über den Ausbildungsvertrag).
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <ToggleOptionCard
                      tone="sky"
                      disabled={!email.trim()}
                      checked={Boolean(email.trim()) && reminderEmailsEnabled}
                      onChange={setReminderEmailsEnabled}
                      title="Automatische Terminerinnerungen per E-Mail"
                      description={
                        email.trim()
                          ? '24h-/2h-Erinnerungen inkl. .ics-Kalenderanhang, Google-Maps-Link & 1-Klick-Abmeldelink.'
                          : 'Erst aktiv, sobald eine E-Mail-Adresse hinterlegt ist.'
                      }
                    />
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs text-slate-700">
                      <span className="text-[11px] font-semibold text-slate-500">
                        Zeitpunkte (E-Mail &amp; Push):
                      </span>
                      <label className="flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={reminder24hEnabled}
                          onChange={(e) => setReminder24hEnabled(e.target.checked)}
                          className="rounded border-slate-300 text-teal-700"
                        />
                        <span>24 Std. vorher</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={reminder2hEnabled}
                          onChange={(e) => setReminder2hEnabled(e.target.checked)}
                          className="rounded border-slate-300 text-teal-700"
                        />
                        <span>2 Std. vorher (Kurz-Ping)</span>
                      </label>
                    </div>
                  </div>
                  {email.trim() && (
                    <ToggleOptionCard
                      tone="teal"
                      checked={sendInviteEmailOnSave}
                      onChange={(next) => {
                        setInviteToggleTouched(true);
                        setSendInviteEmailOnSave(next);
                      }}
                      title={
                        editing
                          ? 'Neuen Einladungslink beim Speichern senden'
                          : 'Einladungs-E-Mail beim Anlegen senden'
                      }
                      description="Versendet einen persönlichen Aktivierungslink per E-Mail."
                    />
                  )}
                  <ToggleOptionCard
                    tone="teal"
                    checked={openForShortNotice}
                    onChange={setOpenForShortNotice}
                    title="Spontan verfügbar / Nachrücker-Liste"
                    description="Bei kurzfristigen Terminabsagen im Nachrücker-Radar berücksichtigen."
                  />
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Individuelle Absagefrist (Std., optional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={168}
                      placeholder="Fahrschul-Standard"
                      value={customFreeCancellationHours}
                      onChange={(e) => setCustomFreeCancellationHours(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Überschreibt für diesen Schüler die schulweite bzw. Klassen-Stornofrist (leer = Standard).
                    </p>
                  </div>
                  <ToggleOptionCard
                    tone="amber"
                    checked={availabilityReminderOptIn}
                    onChange={setAvailabilityReminderOptIn}
                    title="Wöchentliche Zeitfenster-Erinnerung per E-Mail"
                    description="Erinnert den Schüler wöchentlich automatisch an fehlende Zeitfenster (nur falls noch keine Verfügbarkeiten für die Folgewoche vorliegen)."
                  />
                  <ToggleOptionCard
                    tone="sky"
                    checked={allowRideBuddy}
                    onChange={setAllowRideBuddy}
                    title="Ride-Buddy-Fahrgemeinschaft erlauben (0-Min.-Übergabe)"
                    description="Ermöglicht nahtlose Übergaben auf demselben Fahrzeug mit verknüpften Ride-Buddies (nur Vorname für Partner sichtbar)."
                  />
                </div>

                {editing && (() => {
                  const linkedPairs = (workspace.rideBuddies ?? []).filter(
                    (b) => b.studentAId === editing.id || b.studentBId === editing.id,
                  );
                  const alreadyPartnerIds = new Set(
                    linkedPairs.map((b) =>
                      b.studentAId === editing.id ? b.studentBId : b.studentAId,
                    ),
                  );
                  const partnerCandidates = workspace.students
                    .filter(
                      (s) =>
                        s.id !== editing.id &&
                        !alreadyPartnerIds.has(s.id) &&
                        isStudentTrainingActive(s),
                    )
                    .slice()
                    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'de'));

                  return (
                    <div className="space-y-2.5 rounded-xl border border-violet-200 bg-violet-50/40 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-violet-950">
                          🤝 Ride-Buddy-Fahrgemeinschaften
                        </span>
                        <span className="text-[11px] text-violet-800">
                          0 Min. Übergabepuffer auf selbem Fahrzeug
                        </span>
                      </div>

                      {linkedPairs.length > 0 ? (
                        <div className="space-y-1.5">
                          {linkedPairs.map((pair) => {
                            const isA = pair.studentAId === editing.id;
                            const partnerName = isA ? pair.studentBName : pair.studentAName;
                            const partnerOptIn = isA
                              ? pair.studentBAllowRideBuddy
                              : pair.studentAAllowRideBuddy;
                            return (
                              <div
                                key={pair.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-200 bg-white px-2.5 py-1.5"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-slate-900">
                                    {partnerName}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                      pair.effectiveActive
                                        ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                                        : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                                    }`}
                                  >
                                    {pair.effectiveActive
                                      ? 'Aktiv'
                                      : !allowRideBuddy
                                        ? 'Pausiert (eigener Opt-Out)'
                                        : !partnerOptIn
                                          ? 'Pausiert (Partner Opt-Out)'
                                          : 'Inaktiv'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={savingBuddy}
                                  onClick={async () => {
                                    setSavingBuddy(true);
                                    try {
                                      await deleteRideBuddy(pair.id);
                                      pushToast('success', 'Ride-Buddy-Verknüpfung entfernt.');
                                    } catch (err) {
                                      pushToast(
                                        'error',
                                        err instanceof Error ? err.message : 'Entfernen fehlgeschlagen.',
                                      );
                                    } finally {
                                      setSavingBuddy(false);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  <span>Lösen</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-600">
                          Noch kein Ride-Buddy verknüpft.
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <select
                          value={newBuddyPartnerId}
                          onChange={(e) => setNewBuddyPartnerId(e.target.value)}
                          className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="">Fahrschüler zum Verknüpfen wählen…</option>
                          {partnerCandidates.map((cand) => (
                            <option key={cand.id} value={cand.id}>
                              {cand.fullName} (Klasse {cand.licenseClass})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={savingBuddy || !newBuddyPartnerId}
                          onClick={async () => {
                            if (!newBuddyPartnerId) return;
                            setSavingBuddy(true);
                            try {
                              await createRideBuddy({
                                studentAId: editing.id,
                                studentBId: newBuddyPartnerId,
                              });
                              setNewBuddyPartnerId('');
                              pushToast('success', 'Ride-Buddy-Paar verknüpft.');
                            } catch (err) {
                              pushToast(
                                'error',
                                err instanceof Error ? err.message : 'Verknüpfung fehlgeschlagen.',
                              );
                            } finally {
                              setSavingBuddy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Buddy verknüpfen</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                <p className="text-[11px] leading-relaxed text-slate-500">
                  {email.trim()
                    ? 'Der Fahrschüler vergibt bei der Aktivierung über seinen persönlichen Link selbst ein sicheres Passwort. Bis zur Aktivierung steht der Status auf „Wartet auf Aktivierung“ und der Schüler kann bereits uneingeschränkt verplant werden.'
                    : 'Ohne E-Mail-Adresse kann jederzeit auch später über „Ins Portal einladen“ ein Einladungslink erstellt oder eine E-Mail nachgetragen werden.'}
                </p>

                {editing && (
                  <div className="border-t border-slate-200 pt-2">
                    {email.trim() ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowManualPassword((v) => !v)}
                          className="text-[11px] font-semibold text-teal-700 hover:underline"
                        >
                          {showManualPassword
                            ? 'Manuelles Passwort ausblenden'
                            : 'Optional: Passwort manuell setzen / zurücksetzen'}
                        </button>
                        {showManualPassword && (
                          <div className="mt-2 flex gap-1.5">
                            <input
                              type="text"
                              placeholder="Neues Passwort (min. 10 Zeichen)"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                            />
                            <button
                              type="button"
                              onClick={generateRandomStudentPass}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Generieren
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Optionales Passwort ist erst nach Hinterlegen einer E-Mail-Adresse möglich.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Gespeicherte Orte & Zeitfenster */}
              <div className="space-y-3">
                {(() => {
                  const editingLive = editing
                    ? workspace.students.find((s) => s.id === editing.id) ?? editing
                    : null;
                  const savedLocs = editingLive?.savedLocations ?? [];
                  const parsedHomeCoords =
                    homeLat.trim() && homeLng.trim() && Number.isFinite(Number(homeLat)) && Number.isFinite(Number(homeLng))
                      ? { lat: Number(homeLat), lng: Number(homeLng) }
                      : editingLive?.homeLat != null && editingLive?.homeLng != null
                        ? { lat: editingLive.homeLat, lng: editingLive.homeLng }
                        : null;

                  return (
                    <>
                      {editingLive ? (
                        <div className="space-y-3">
                          <IntensivePeriodsManager
                            mode="instructor"
                            periods={editingLive.intensivePeriods ?? []}
                            savedLocations={savedLocs}
                            compact
                            onCreate={async (payload) => {
                              await apiCreateInstructorStudentIntensivePeriod(
                                editingLive.id,
                                payload,
                              );
                              await reloadWorkspace();
                            }}
                            onUpdate={async (periodId, payload) => {
                              await apiUpdateInstructorStudentIntensivePeriod(
                                editingLive.id,
                                periodId,
                                payload,
                              );
                              await reloadWorkspace();
                            }}
                            onDelete={async (periodId) => {
                              await apiDeleteInstructorStudentIntensivePeriod(
                                editingLive.id,
                                periodId,
                              );
                              await reloadWorkspace();
                            }}
                          />
                          <SavedLocationsManager
                            locations={savedLocs}
                            onCreate={(payload) =>
                              createStudentLocation(editingLive.id, payload)
                            }
                            onUpdate={(locId, payload) =>
                              updateStudentLocation(editingLive.id, locId, payload)
                            }
                            onDelete={(locId) =>
                              deleteStudentLocation(editingLive.id, locId)
                            }
                            compact
                          />
                        </div>
                      ) : (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                          Hinweis: Weitere feste Abhol-/Zielorte (z. B. Berufsschule,
                          Arbeitsplatz, Bahnhof) sowie Ferien-/Intensiv-Zeiträume können
                          direkt nach dem Anlegen gepflegt werden.
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          Verfügbare Zeitfenster, Abhol-/Zielorte &amp; Ausschlüsse
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setAvailabilities((prev) => [
                                ...prev,
                                {
                                  dayOfWeek: 1,
                                  specificDate: null,
                                  startTime: '15:00',
                                  endTime: '19:00',
                                  pickupOverrideAddress: null,
                                  isExclusion: false,
                                  priority: 'preferred',
                                  validUntil: null,
                                  note: null,
                                },
                              ])
                            }
                            className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            + Wunschzeit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAvailabilities((prev) => [
                                ...prev,
                                {
                                  dayOfWeek: 1,
                                  specificDate: null,
                                  startTime: '15:00',
                                  endTime: '19:00',
                                  pickupOverrideAddress: null,
                                  isExclusion: false,
                                  priority: 'available',
                                  validUntil: null,
                                  note: null,
                                },
                              ])
                            }
                            className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800"
                          >
                            + Wöchentlich
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAvailabilities((prev) => [
                                ...prev,
                                {
                                  dayOfWeek: null,
                                  specificDate: todayIso(),
                                  startTime: '14:00',
                                  endTime: '18:00',
                                  pickupOverrideAddress: null,
                                  isExclusion: false,
                                  priority: 'available',
                                  validUntil: null,
                                  note: null,
                                },
                              ])
                            }
                            className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
                          >
                            + Einzeldatum
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAvailabilities((prev) => [
                                ...prev,
                                {
                                  dayOfWeek: 2,
                                  specificDate: null,
                                  startTime: '08:00',
                                  endTime: '13:00',
                                  pickupOverrideAddress: null,
                                  isExclusion: true,
                                  priority: 'blocked',
                                  validUntil: null,
                                  note: null,
                                },
                              ])
                            }
                            className="rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700"
                          >
                            + Sperrzeit
                          </button>
                        </div>
                      </div>

                      {availabilities.map((av, idx) => {
                        const effPrio = resolveAvailabilityPriority(av);
                        const expired = isAvailabilitySlotExpired(av, todayIso());
                        return (
                          <div
                            key={idx}
                            className={`space-y-2 rounded-xl border p-2.5 ${
                              effPrio === 'blocked'
                                ? 'border-rose-200 bg-rose-50/40'
                                : effPrio === 'preferred'
                                  ? 'border-emerald-300 bg-emerald-50/45'
                                  : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-7">
                              {av.specificDate !== null ? (
                                <input
                                  type="date"
                                  value={av.specificDate}
                                  onChange={(e) =>
                                    setAvailabilities((prev) =>
                                      prev.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              specificDate: e.target.value,
                                              dayOfWeek: null,
                                            }
                                          : x,
                                      ),
                                    )
                                  }
                                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs sm:col-span-2"
                                />
                              ) : (
                                <select
                                  value={av.dayOfWeek ?? 1}
                                  onChange={(e) =>
                                    setAvailabilities((prev) =>
                                      prev.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              dayOfWeek: Number(e.target.value),
                                              specificDate: null,
                                            }
                                          : x,
                                      ),
                                    )
                                  }
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs sm:col-span-2"
                                >
                                  {DAY_NAMES.map((d) => (
                                    <option key={d.num} value={d.num}>
                                      {d.label}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <input
                                type="time"
                                value={av.startTime}
                                onChange={(e) =>
                                  setAvailabilities((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, startTime: e.target.value } : x,
                                    ),
                                  )
                                }
                                className="rounded-lg border border-slate-300 px-2 py-1 text-xs sm:col-span-2"
                              />
                              <input
                                type="time"
                                value={av.endTime}
                                onChange={(e) =>
                                  setAvailabilities((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, endTime: e.target.value } : x,
                                    ),
                                  )
                                }
                                className="rounded-lg border border-slate-300 px-2 py-1 text-xs sm:col-span-2"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setAvailabilities((prev) =>
                                    prev.filter((_, i) => i !== idx),
                                  )
                                }
                                className="inline-flex items-center justify-center rounded-lg border border-rose-200 px-2 py-1 text-xs text-rose-600 hover:bg-rose-50 sm:col-span-1"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                              <label className="flex items-center gap-1.5 font-medium text-slate-700">
                                <span>Priorität:</span>
                                <select
                                  value={effPrio}
                                  onChange={(e) => {
                                    const nextPrio = e.target.value as AvailabilityPriority;
                                    setAvailabilities((prev) =>
                                      prev.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              priority: nextPrio,
                                              isExclusion: nextPrio === 'blocked',
                                            }
                                          : x,
                                      ),
                                    );
                                  }}
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                >
                                  <option value="preferred">Wunschzeit (KI priorisiert)</option>
                                  <option value="available">Möglich</option>
                                  <option value="blocked">Nicht verfügbar / Sperrzeit</option>
                                </select>
                              </label>
                              <label className="flex items-center gap-1.5 font-medium text-slate-700">
                                <span>Gültig bis (optional):</span>
                                <input
                                  type="date"
                                  value={av.validUntil ?? ''}
                                  onChange={(e) =>
                                    setAvailabilities((prev) =>
                                      prev.map((x, i) =>
                                        i === idx
                                          ? { ...x, validUntil: e.target.value || null }
                                          : x,
                                      ),
                                    )
                                  }
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                />
                              </label>
                              {expired && av.validUntil && (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                  Abgelaufen ({formatDateDe(av.validUntil)})
                                </span>
                              )}
                            </div>

                            {effPrio !== 'blocked' ? (
                              <AvailabilityLocationSelector
                                slot={av}
                                onChange={(next) =>
                                  setAvailabilities((prev) =>
                                    prev.map((x, i) => (i === idx ? next : x)),
                                  )
                                }
                                homeAddress={homeAddress}
                                homeCoords={parsedHomeCoords}
                                savedLocations={savedLocs}
                                branches={workspace.branches}
                                specialLocations={workspace.specialLocations ?? []}
                                compact
                              />
                            ) : (
                              <div className="text-[11px] font-medium text-rose-700">
                                Harte Sperrzeit – in diesem Zeitraum wird der Schüler nicht verplant.
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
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
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(inviteModalData)}
        title="Einmal-Einladungslink für Fahrschüler"
        subtitle={inviteModalData?.studentName}
        onClose={() => setInviteModalData(null)}
        maxWidthClass="max-w-lg"
      >
        {inviteModalData && (
          <div className="space-y-4">
            {inviteModalData.emailSent && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  Einladungs-E-Mail wurde erfolgreich an{' '}
                  <strong>{inviteModalData.studentEmail}</strong> gesendet.
                </span>
              </div>
            )}
            {inviteModalData.deliveryError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                <span>
                  E-Mail-Zustellung fehlgeschlagen: {inviteModalData.deliveryError}. Du kannst den
                  Link direkt kopieren und z. B. per WhatsApp/Signal senden.
                </span>
              </div>
            )}
            <p className="text-xs leading-relaxed text-slate-600">
              Dieser kryptografische Einladungslink ist <strong>7 Tage gültig</strong> und nach der
              einmaligen Passwort-Aktivierung durch den Fahrschüler sofort entwertet.
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] break-all text-slate-800">
              {inviteModalData.inviteUrl}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInviteModalData(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
              >
                Schließen
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(inviteModalData.inviteUrl)
                    .then(() => pushToast('success', 'Einladungslink kopiert.'))
                    .catch(() => pushToast('info', 'Bitte Link manuell markieren und kopieren.'));
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Link kopieren</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(portalInviteTarget)}
        title="Schüler ins Portal einladen"
        subtitle={portalInviteTarget?.fullName}
        onClose={() => !submittingPortalInvite && setPortalInviteTarget(null)}
        maxWidthClass="max-w-lg"
      >
        {portalInviteTarget && (
          <div className="space-y-4">
            <div className="space-y-2.5 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-950">
                <Mail className="h-4 w-4 text-teal-700" />
                <span>Weg 1 (Empfohlen): E-Mail-Adresse eintragen &amp; einladen</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600">
                Speichert die E-Mail-Adresse direkt beim Schüler, aktiviert auf Wunsch künftige
                Terminerinnerungen und sendet den Aktivierungslink per E-Mail.
              </p>
              <input
                type="email"
                placeholder="schueler@beispiel.de"
                value={portalInviteEmail}
                onChange={(e) => setPortalInviteEmail(e.target.value)}
                disabled={submittingPortalInvite}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={submittingPortalInvite || !portalInviteEmail.trim()}
                  onClick={() => void handlePortalInviteSubmit(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {submittingPortalInvite ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>E-Mail speichern &amp; Einladung senden</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Link2 className="h-4 w-4 text-sky-700" />
                <span>Weg 2: Einmal-Link für WhatsApp / Messenger erzeugen</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600">
                Kein E-Mail-Eintrag nötig: Der Fahrschüler öffnet den Link am Handy, trägt seine
                E-Mail-Adresse selbst ein und vergibt sein Passwort.
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={submittingPortalInvite}
                  onClick={() => void handlePortalInviteSubmit(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-white px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Link zum Selbst-Eintragen erzeugen</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={pendingDowngradeConfirm}
        title="E-Mail & Portal-Zugang wirklich entfernen?"
        message={`Wenn du für „${editing?.fullName ?? ''}“ die E-Mail-Adresse entfernst, werden der bestehende Portal-Login und alle aktiven Sitzungen widerrufen sowie künftige Termin-Erinnerungen gestoppt. Bereits geplante und künftige Fahrstunden bleiben im Plan („Nur Planung“) vollständig erhalten.`}
        confirmLabel="Portalzugang entfernen & speichern"
        destructive
        onConfirm={() => {
          setPendingDowngradeConfirm(false);
          void performSave();
        }}
        onCancel={() => setPendingDowngradeConfirm(false)}
      />

      <ConfirmDialog
        isOpen={Boolean(anonymizeTarget)}
        title="Fahrschüler nach DSGVO anonymisieren?"
        message={`Für „${anonymizeTarget?.fullName ?? ''}“ werden Name, E-Mail, Telefonnummer, Wohnadresse, Notizen, Portalzugang und Zeitfenster unwiderruflich entfernt. Geplante/abgeschlossene Termine bleiben anonymisiert für Ihre Ausbildungs- und Fahrzeugstatistik erhalten.`}
        confirmLabel="Unwiderruflich anonymisieren"
        destructive
        onConfirm={async () => {
          if (!anonymizeTarget) return;
          try {
            await anonymizeStudent(anonymizeTarget.id);
            pushToast('info', 'Fahrschüler nach DSGVO anonymisiert.');
            setAnonymizeTarget(null);
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Fehler beim Anonymisieren.',
            );
          }
        }}
        onCancel={() => setAnonymizeTarget(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Fahrschüler löschen?"
        message={`Möchten Sie „${deleteTarget?.fullName ?? ''}“ inklusive aller zugehörigen Termine und Zeitfenster löschen?`}
        confirmLabel="Löschen"
        destructive
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await deleteStudent(deleteTarget.id);
            pushToast('info', 'Fahrschüler gelöscht.');
            setDeleteTarget(null);
          } catch (err) {
            pushToast('error', err instanceof Error ? err.message : 'Fehler beim Löschen.');
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <Modal
        isOpen={Boolean(historyStudent)}
        title={`Ausbildungs- & Terminhistorie: ${historyStudent?.fullName ?? ''}`}
        onClose={() => {
          setHistoryStudent(null);
          setHistoryEditRideId(null);
        }}
        maxWidthClass="max-w-3xl"
      >
        {historyStudent && (() => {
          const allStudentRides: PlannedRideDto[] = (
            workspace.schoolLessons ?? workspace.lessons
          )
            .filter((l) => l.studentId === historyStudent.id)
            .slice()
            .sort((a, b) => {
              const dateCmp = b.date.localeCompare(a.date);
              if (dateCmp !== 0) return dateCmp;
              return timeToMinutes(b.startTime) - timeToMinutes(a.startTime);
            });
          const completedRides = allStudentRides.filter((r) => r.status === 'completed');
          const scheduledRides = allStudentRides.filter(
            (r) => r.status !== 'completed' && isRideActiveStatus(r.status),
          );
          const specialRidesCount = allStudentRides.filter(
            (r) => r.category !== 'regular' && isRideActiveStatus(r.status),
          ).length;

          const startHistoryEdit = (ride: PlannedRideDto) => {
            if (historyEditRideId === ride.id) {
              setHistoryEditRideId(null);
              return;
            }
            setHistoryEditRideId(ride.id);
            setHistoryTopic(ride.lessonTopic ?? '');
            setHistoryNotes(ride.internalNotes ?? '');
          };

          const saveHistoryEdit = async (ride: PlannedRideDto) => {
            if (savingHistoryRide) return;
            setSavingHistoryRide(true);
            try {
              const isSigned =
                ride.signatureStatus === 'signed_in_car' ||
                ride.signatureStatus === 'confirmed_via_portal';
              await patchLessonDetails(
                ride.id,
                isSigned
                  ? { internalNotes: historyNotes.trim() || null }
                  : {
                      lessonTopic: historyTopic.trim() || null,
                      internalNotes: historyNotes.trim() || null,
                    },
              );
              pushToast('success', 'Thema & interne Notiz gespeichert.');
              setHistoryEditRideId(null);
            } catch (err) {
              pushToast(
                'error',
                err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
              );
            } finally {
              setSavingHistoryRide(false);
            }
          };

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-2">
                  <span className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-900">
                    Absolviert: {completedRides.length}
                  </span>
                  <span className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 font-semibold text-teal-900">
                    Geplant: {scheduledRides.length}
                  </span>
                  <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-900">
                    Sonderfahrten: {specialRidesCount}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setProofStudent(historyStudent)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Ausbildungsnachweis drucken / PDF</span>
                </button>
              </div>

              {allStudentRides.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                  Für diesen Fahrschüler sind noch keine Termine im Plan vorhanden.
                </p>
              ) : (
                <div className="max-h-[65vh] space-y-2.5 overflow-y-auto pr-1">
                  {allStudentRides.map((ride) => (
                    <div
                      key={ride.id}
                      className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-2xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {formatDateDe(ride.date)} · {ride.startTime}–{ride.endTime} (
                            {ride.durationMin} Min.)
                          </span>
                          <CategoryBadge category={ride.category ?? 'regular'} compact />
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                              ride.status === 'completed'
                                ? 'bg-sky-50 text-sky-800'
                                : ride.status === 'locked'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : isRideActiveStatus(ride.status)
                                    ? 'bg-teal-50 text-teal-800'
                                    : 'bg-rose-50 text-rose-800'
                            }`}
                          >
                            {ride.status === 'completed'
                              ? 'Absolviert'
                              : ride.status === 'locked'
                                ? 'Fixiert'
                                : ride.status === 'confirmed'
                                  ? 'Bestätigt'
                                  : ride.status === 'draft'
                                    ? 'KI-Entwurf'
                                    : 'Abgesagt'}
                          </span>
                          {ride.instructorName && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] text-slate-700">
                              {ride.instructorName}
                            </span>
                          )}
                          {ride.signatureStatus === 'signed_in_car' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                              <CheckCircle2 className="h-3 w-3" />
                              Quittiert (Fzg.)
                            </span>
                          )}
                          {ride.signatureStatus === 'confirmed_via_portal' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-800 ring-1 ring-sky-200">
                              <CheckCircle2 className="h-3 w-3" />
                              Portal-Quittung
                            </span>
                          )}
                          {ride.status === 'completed' &&
                            (!ride.signatureStatus || ride.signatureStatus === 'unsigned') && (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 ring-1 ring-amber-200">
                                Quittung offen
                              </span>
                            )}
                        </div>
                        <button
                          type="button"
                          onClick={() => startHistoryEdit(ride)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Thema &amp; Notiz</span>
                        </button>
                      </div>

                      <div className="mt-1.5 text-slate-600">
                        Fahrzeug: <strong>{ride.vehicleCode}</strong>
                        {ride.secondaryVehicleCode ? ` + ${ride.secondaryVehicleCode}` : ''} ·{' '}
                        {ride.pickupLabel} → {ride.dropoffLabel}
                      </div>

                      {ride.lessonTopic?.trim() && (
                        <div className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50/70 px-2 py-0.5 font-medium text-teal-900">
                          <BookOpen className="h-3 w-3 shrink-0 text-teal-700" />
                          <span>Thema: {ride.lessonTopic.trim()}</span>
                        </div>
                      )}

                      {ride.internalNotes?.trim() && (
                        <div className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-200/80 bg-amber-50/45 px-2.5 py-1.5 text-slate-700">
                          <Lock className="mt-0.5 h-3 w-3 shrink-0 text-amber-700" />
                          <span>
                            <strong>Interne Notiz:</strong> {ride.internalNotes.trim()}
                          </span>
                        </div>
                      )}

                      {historyEditRideId === ride.id && (() => {
                        const isRideLocked =
                          ride.signatureStatus === 'signed_in_car' ||
                          ride.signatureStatus === 'confirmed_via_portal';
                        return (
                          <div className="mt-2.5 space-y-2 rounded-xl border border-teal-200 bg-slate-50/80 p-2.5">
                            {isRideLocked ? (
                              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-2.5 py-2 text-xs text-emerald-900">
                                <strong>Thema durch Schüler-Quittung gesperrt:</strong>{' '}
                                {ride.lessonTopic?.trim() || 'Kein Thema hinterlegt'}
                              </div>
                            ) : (
                              <LessonTopicPicker
                                compact
                                value={historyTopic}
                                onChange={setHistoryTopic}
                                category={ride.category ?? 'regular'}
                                licenseClass={historyStudent.licenseClass}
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
                              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                                <Lock className="h-3.5 w-3.5 text-amber-700" />
                                <span>Interne Notiz (nur für Fahrschule)</span>
                              </label>
                              <textarea
                                rows={2}
                                maxLength={1500}
                                value={historyNotes}
                                onChange={(e) => setHistoryNotes(e.target.value)}
                                className="w-full rounded-xl border border-amber-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                              <p className="mt-1 flex items-start gap-1 text-[11px] text-slate-500">
                                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                                <span>{GDPR_ART9_NOTE_HINT}</span>
                              </p>
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                disabled={savingHistoryRide}
                                onClick={() => setHistoryEditRideId(null)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
                              >
                                Abbrechen
                              </button>
                              <button
                                type="button"
                                disabled={savingHistoryRide}
                                onClick={() => void saveHistoryEdit(ride)}
                                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                              >
                                {savingHistoryRide && <Loader2 className="h-3 w-3 animate-spin" />}
                                <span>Speichern</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      <StudentImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
      />

      <TrainingProofPrintModal
        isOpen={Boolean(proofStudent)}
        student={proofStudent}
        onClose={() => setProofStudent(null)}
      />

      <Modal
        isOpen={quickAddOpen}
        title="30-Sek.-Schnell-Schüler anlegen"
        onClose={() => setQuickAddOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSubmitQuickCreate(e)} className="space-y-3.5 text-xs">
          <p className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-indigo-950">
            Für spontane Neuanmeldungen: Nur Name und Klasse sind nötig. Bei einem späteren
            CSV-Import wird dieser Datensatz automatisch erkannt und vervollständigt.
          </p>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">Name *</label>
            <input
              type="text"
              required
              autoFocus
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              placeholder="z. B. Lukas Weber"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Führerscheinklasse *</label>
              <select
                value={quickClass}
                onChange={(e) => setQuickClass(e.target.value as LicenseClass)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {ALL_LICENSE_CLASSES.map((cls) => (
                  <option key={cls} value={cls}>
                    {LICENSE_CLASS_LABELS[cls]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Telefon / Mobil</label>
              <input
                type="tel"
                value={quickPhone}
                onChange={(e) => setQuickPhone(e.target.value)}
                placeholder="optional"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              Wohnadresse / Treffpunkt (optional)
            </label>
            <input
              type="text"
              value={quickAddress}
              onChange={(e) => setQuickAddress(e.target.value)}
              placeholder={QUICK_ADDR_PLACEHOLDER}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              E-Mail-Adresse (optional)
            </label>
            <input
              type="email"
              value={quickEmail}
              onChange={(e) => setQuickEmail(e.target.value)}
              placeholder="optional (ohne E-Mail direkt im Planer nutzbar)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setQuickAddOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={quickSaving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
            >
              <QuickAddIcon className="h-3.5 w-3.5" />
              <span>{quickSaving ? 'Lege an…' : 'Schnell anlegen'}</span>
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(archiveTarget)}
        title={`Fahrschüler archivieren: ${archiveTarget?.fullName ?? ''}`}
        onClose={() => setArchiveTarget(null)}
        maxWidthClass="max-w-lg"
      >
        {archiveTarget && (() => {
          const today = todayIso();
          const futureRides = (workspace.schoolLessons ?? workspace.lessons).filter(
            (r) =>
              r.studentId === archiveTarget.id &&
              r.date >= today &&
              isRideActiveForArchiveCheck(r.status),
          );
          return (
            <div className="space-y-4 text-xs">
              <p className="text-slate-600">
                Archivierte und bestandene Schüler werden nicht mehr in der KI-Planung, den
                wöchentlichen Erinnerungsmails und dem Lückenfüller-Radar berücksichtigt. Historie,
                Quittungen und der A4-Ausbildungsnachweis bleiben erhalten.
              </p>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Ziel-Status</label>
                <select
                  value={archiveTargetStatus}
                  onChange={(e) =>
                    setArchiveTargetStatus(e.target.value as 'archived' | 'passed')
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="archived">Archiviert / Ausbildung beendet</option>
                  <option value="passed">Prüfung bestanden</option>
                </select>
              </div>
              {futureRides.length > 0 && (
                <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">
                  <div className="font-semibold">
                    Achtung: Es existieren noch {futureRides.length} zukünftige aktive Fahrstunde(n)
                    ab heute ({futureRides.slice(0, 3).map((r) => formatDateDe(r.date)).join(', ')}
                    {futureRides.length > 3 ? '…' : ''}).
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={archiveCancelFuture}
                      onChange={(e) => setArchiveCancelFuture(e.target.checked)}
                      className="rounded border-rose-400 text-rose-700"
                    />
                    <span>Zukünftige Fahrten automatisch stornieren &amp; Slots freigeben</span>
                  </label>
                </div>
              )}
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setArchiveTarget(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700"
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  disabled={archivingBusy}
                  onClick={() => void handleConfirmArchive()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                >
                  <ArchiveStudentIcon className="h-3.5 w-3.5" />
                  <span>{archivingBusy ? 'Archiviere…' : 'Jetzt archivieren'}</span>
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
