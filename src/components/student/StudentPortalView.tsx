import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  BellRing,
  BookOpen,
  CalendarDays,
  CalendarPlus,
  CalendarSync,
  CheckCircle2,
  Clock3,
  Download,
  Flame,
  GraduationCap,
  HelpCircle,
  Loader2,
  LogOut,
  MapPin,
  MessageCircle,
  Moon,
  Navigation,
  PenTool,
  Plane,
  Plus,
  Radar,
  RefreshCw,
  Repeat,
  Route,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { formatSingleLineAddress } from '../../domain/address';
import {
  isAvailabilitySlotExpired,
  resolveAvailabilityPriority,
} from '../../domain/availabilityWindows';
import { evaluateCancellationPolicy } from '../../domain/cancellationPolicies';
import {
  addDays,
  formatDateDe,
  todayIso,
} from '../../domain/dateUtils';
import { formatExamCountdownLabel } from '../../domain/examCountdown';
import { isOneWayRide } from '../../domain/locationHelpers';
import {
  buildSpecialRidePackagePlan,
  resolveSpecialRideChainConfig,
} from '../../domain/specialRideChains';
import { APP_VERSION_INFO } from '../../domain/version';
import {
  ALL_RIDE_CATEGORIES,
  getB197PhaseInfo,
  isRideActiveStatus,
} from '../../domain/trainingRules';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import {
  apiAcceptSlotSwapOffer,
  apiBookStudentOpenSlot,
  apiConfirmStudentLessonProof,
  apiConfirmStudentMessagingOptIn,
  apiCreateStudentIntensivePeriod,
  apiCreateStudentLocation,
  apiCreateStudentSlotRequest,
  apiDeclineSlotSwapOffer,
  apiDeleteStudentAccount,
  apiDeleteStudentIntensivePeriod,
  apiDeleteStudentLocation,
  apiGetStudentAvailabilities,
  apiGetStudentDataExport,
  apiGetStudentLessons,
  apiGetStudentMessagingPreferences,
  apiGetStudentOpenSlots,
  apiGetStudentProfile,
  apiGetStudentPushSubscriptions,
  apiGetStudentSlotRequests,
  apiGetStudentSwapOffers,
  apiGetStudentVapidPublicKey,
  apiOptOutStudentMessaging,
  apiRequestStudentMessagingOptIn,
  apiSaveStudentAvailabilities,
  apiSubscribeStudentPush,
  apiUnsubscribeStudentPushEndpoint,
  apiUpdateStudentIntensivePeriod,
  apiUpdateStudentLessonStatus,
  apiUpdateStudentLocation,
  apiUpdateStudentMessagingPreferences,
  apiUpdateStudentPreferences,
  apiWithdrawStudentSlotRequest,
} from '../../services/apiClient';
import {
  getCurrentBrowserPushSubscription,
  isWebPushSupported,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
} from '../../services/webPush';
import {
  translateLessonTopic,
  translateRideCategory,
} from '../../i18n/lessonTopicsI18n';
import { SUPPORTED_LANGUAGE_META } from '../../i18n/types';
import { exportTextToFile } from '../../services/routing';
import { useAuth } from '../../store/AuthContext';
import { HelpProvider, useHelp } from '../../store/HelpContext';
import { useI18n } from '../../store/I18nContext';
import { useLegal } from '../../store/LegalContext';
import { useToast } from '../../store/ToastContext';
import type {
  AvailabilityPriority,
  AvailabilitySlotDto,
  ExternalMessagingChannel,
  MessagingChannel,
  MessagingOptInStatus,
  OpenBookingSlotDto,
  RideCategory,
  SlotRequestDto,
  SlotSwapOfferDto,
  StudentMessagingPreferencesDto,
  StudentPortalLesson,
  StudentPortalProfile,
  SupportedLanguage,
} from '../../types/api';
import { LegalFooter } from '../legal/LegalFooter';
import { AvailabilityLocationSelector } from '../common/AvailabilityLocationSelector';
import { CalendarFeedCard, CalendarFeedModal } from '../common/CalendarFeedCard';
import { ChangePasswordCard } from '../common/ChangePasswordCard';
import { BrandLogo } from '../common/BrandLogo';
import { CompetencyChecklistCard } from '../common/CompetencyChecklistCard';
import { DateRangeExportPanel } from '../common/DateRangeExportPanel';
import { IntensivePeriodsManager } from '../common/IntensivePeriodsManager';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';
import { SavedLocationsManager } from '../common/SavedLocationsManager';
import { B197ProgressBarCard } from '../common/B197ProgressBarCard';
import { TrainingProgressCard } from '../common/TrainingProgressCard';
import {
  loadB197ProgressSnapshot,
  saveB197ProgressSnapshot,
} from '../../services/offlineB197Cache';
import { SignaturePadCanvas } from '../common/SignaturePadCanvas';
import { StudentOnboardingWizard } from './StudentOnboardingWizard';
import {
  MiniProgressBar,
  SectionCard,
  SegmentedTabs,
  ToggleOptionCard,
} from '../common/UiChrome';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { HelpManualView } from '../help/HelpManualView';
import { HelpQuickDrawer } from '../help/HelpQuickDrawer';

const DAY_OPTIONS = [
  { num: 1, label: 'Montag' },
  { num: 2, label: 'Dienstag' },
  { num: 3, label: 'Mittwoch' },
  { num: 4, label: 'Donnerstag' },
  { num: 5, label: 'Freitag' },
  { num: 6, label: 'Samstag' },
  { num: 7, label: 'Sonntag' },
];

type StudentPortalTab = 'lessons' | 'requests' | 'availability' | 'profile' | 'help';

export const StudentPortalView: React.FC = () => {
  const [tab, setTab] = useState<StudentPortalTab>(() => {
    const h = window.location.hash.toLowerCase();
    if (h.startsWith('#/student/requests')) {
      return 'requests';
    }
    if (h.startsWith('#/student/availability') || h.startsWith('#/student/intensive') || h.startsWith('#/availability')) {
      return 'availability';
    }
    if (h.startsWith('#/student/profile')) {
      return 'profile';
    }
    return 'lessons';
  });
  const [openIntensiveSignal, setOpenIntensiveSignal] = useState<number>(() =>
    window.location.hash.toLowerCase().startsWith('#/student/intensive') ? 1 : 0,
  );

  useEffect(() => {
    const applyHash = () => {
      const h = window.location.hash.toLowerCase();
      if (h.startsWith('#/student/intensive')) {
        setTab('availability');
        setOpenIntensiveSignal((n) => n + 1);
      } else if (h.startsWith('#/student/availability') || h.startsWith('#/availability')) {
        setTab('availability');
      } else if (h.startsWith('#/student/profile')) {
        setTab('profile');
      }
    };
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, []);

  return (
    <HelpProvider
      currentRole="student"
      onNavigate={(deepLink) => {
        if (deepLink.role === 'student') {
          setTab(deepLink.tab);
        }
      }}
      onOpenFullManual={() => setTab('help')}
    >
      <StudentPortalInner
        tab={tab}
        setTab={setTab}
        openIntensiveSignal={openIntensiveSignal}
        onTriggerIntensiveCreate={() => setOpenIntensiveSignal((n) => n + 1)}
      />
      <HelpQuickDrawer />
    </HelpProvider>
  );
};

interface StudentPortalInnerProps {
  tab: StudentPortalTab;
  setTab: (tab: StudentPortalTab) => void;
  openIntensiveSignal: number;
  onTriggerIntensiveCreate: () => void;
}

const StudentPortalInner: React.FC<StudentPortalInnerProps> = ({
  tab,
  setTab,
  openIntensiveSignal,
  onTriggerIntensiveCreate,
}) => {
  const { logout } = useAuth();
  const {
    language,
    languageMeta,
    setLanguage,
    t,
    formatDateLocalized,
    formatWeekdayShortLocalized, tr,
  } = useI18n();
  const { openQuickHelp } = useHelp();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<StudentPortalProfile | null>(null);
  const [offlineB197Progress, setOfflineB197Progress] = useState<
    import('../../types/api').B197ProgressSummaryDto | null
  >(null);
  const [lessons, setLessons] = useState<StudentPortalLesson[]>([]);
  const [slots, setSlots] = useState<AvailabilitySlotDto[]>([]);
  const [swapOffers, setSwapOffers] = useState<SlotSwapOfferDto[]>([]);
  const [studentOpenSlots, setStudentOpenSlots] = useState<OpenBookingSlotDto[]>([]);
  const [studentSlotRequests, setStudentSlotRequests] = useState<SlotRequestDto[]>([]);
  const [bookingOpenSlotId, setBookingOpenSlotId] = useState<string | null>(null);
  const [reqDate, setReqDate] = useState(() => addDays(todayIso(), 1));
  const [reqWindowStart, setReqWindowStart] = useState('15:00');
  const [reqWindowEnd, setReqWindowEnd] = useState('18:00');
  const [reqDurationMin, setReqDurationMin] = useState<number>(90);
  const [reqCategory, setReqCategory] = useState<RideCategory>('regular');
  const [reqPickupType, setReqPickupType] = useState<'home' | 'branch' | 'custom'>('home');
  const [reqPickupAddress, setReqPickupAddress] = useState('');
  const [reqNote, setReqNote] = useState('');
  const [submittingSlotRequest, setSubmittingSlotRequest] = useState(false);
  const [withdrawingRequestId, setWithdrawingRequestId] = useState<string | null>(null);
  const [actingSwapOfferId, setActingSwapOfferId] = useState<string | null>(null);
  const [savingSlots, setSavingSlots] = useState(false);
  const [slotGeocodingWarning, setSlotGeocodingWarning] = useState<string | null>(null);
  const [busyLessonId, setBusyLessonId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<StudentPortalLesson | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelFeeAck, setCancelFeeAck] = useState(false);
  const [proofConfirmTarget, setProofConfirmTarget] = useState<StudentPortalLesson | null>(null);
  const [portalSignatureData, setPortalSignatureData] = useState<string | null>(null);
  const [confirmingProof, setConfirmingProof] = useState(false);
  const [savingReminderPref, setSavingReminderPref] = useState(false);
  const [studentPushConfigured, setStudentPushConfigured] = useState(false);
  const [studentPushSubCount, setStudentPushSubCount] = useState(0);
  const [studentPushHasThisDevice, setStudentPushHasThisDevice] = useState(false);
  const [togglingStudentDevicePush, setTogglingStudentDevicePush] = useState(false);
  const [savingShortNoticePref, setSavingShortNoticePref] = useState(false);
  const [savingWeeklyAvailReminderPref, setSavingWeeklyAvailReminderPref] = useState(false);
  const [savingRideBuddyPref, setSavingRideBuddyPref] = useState(false);
  const [vacationFormOpen, setVacationFormOpen] = useState(false);
  const [vacationStartDate, setVacationStartDate] = useState(() => addDays(todayIso(), 1));
  const [vacationEndDate, setVacationEndDate] = useState(() => addDays(todayIso(), 7));
  const [vacationReason, setVacationReason] = useState('Urlaub / Verreist');
  const [savingVacation, setSavingVacation] = useState(false);
  const [calendarFeedModalOpen, setCalendarFeedModalOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const onboardingAutoOpenedRef = useRef(false);
  const [messagingPrefs, setMessagingPrefs] =
    useState<StudentMessagingPreferencesDto | null>(null);
  const [cascadeDraft, setCascadeDraft] = useState<MessagingChannel[]>([
    'web_push',
    'whatsapp',
    'sms',
    'email',
  ]);
  const [cascadeFallbackMinDraft, setCascadeFallbackMinDraft] = useState(30);
  const [busyOptInChannel, setBusyOptInChannel] =
    useState<ExternalMessagingChannel | null>(null);
  const [savingCascade, setSavingCascade] = useState(false);

  const applyMessagingPrefsState = useCallback(
    (prefs: StudentMessagingPreferencesDto | null | undefined) => {
      if (!prefs) return;
      setMessagingPrefs(prefs);
      if (Array.isArray(prefs.notificationChannelCascade) && prefs.notificationChannelCascade.length > 0) {
        setCascadeDraft(prefs.notificationChannelCascade);
      }
      if (typeof prefs.notificationCascadeFallbackMinutes === 'number') {
        setCascadeFallbackMinDraft(prefs.notificationCascadeFallbackMinutes);
      }
    },
    [],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, lRes, aRes, sRes, osRes, srRes, msgRes] = await Promise.all([
        apiGetStudentProfile(),
        apiGetStudentLessons(),
        apiGetStudentAvailabilities(),
        apiGetStudentSwapOffers().catch(() => ({ offers: [] as SlotSwapOfferDto[] })),
        apiGetStudentOpenSlots().catch(() => ({ slots: [] as OpenBookingSlotDto[] })),
        apiGetStudentSlotRequests().catch(() => ({ requests: [] as SlotRequestDto[] })),
        apiGetStudentMessagingPreferences().catch(() => null),
      ]);
      setProfile(pRes.profile);
      applyMessagingPrefsState(msgRes?.preferences ?? pRes.profile.messagingPreferences);
      if (pRes.profile.licenseClass === 'B197') {
        if (pRes.profile.b197Progress) {
          setOfflineB197Progress(pRes.profile.b197Progress);
          void saveB197ProgressSnapshot(pRes.profile.id, pRes.profile.b197Progress);
        } else {
          void loadB197ProgressSnapshot(pRes.profile.id).then((snap) => {
            if (snap?.progress) setOfflineB197Progress(snap.progress);
          });
        }
      }
      setLessons(lRes.lessons);
      setSlots(aRes.availabilities);
      setSwapOffers(sRes.offers ?? []);
      setStudentOpenSlots(osRes.slots ?? []);
      setStudentSlotRequests(srRes.requests ?? []);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Schülerdaten konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [applyMessagingPrefsState, pushToast]);

  const loadStudentPushStatus = useCallback(async () => {
    try {
      const ov = await apiGetStudentPushSubscriptions();
      setStudentPushConfigured(Boolean(ov.configured && ov.publicKey));
      setStudentPushSubCount(ov.subscriptions.length);
      const localSub = await getCurrentBrowserPushSubscription().catch(() => null);
      setStudentPushHasThisDevice(
        Boolean(localSub && ov.subscriptions.some((s) => s.endpoint === localSub.endpoint)),
      );
    } catch {
      // ignore offline/unsupported push status
    }
  }, []);

  useEffect(() => {
    void loadData();
    void loadStudentPushStatus();
  }, [loadData, loadStudentPushStatus]);

  useEffect(() => {
    if (profile && !profile.onboardingCompletedAt && !onboardingAutoOpenedRef.current) {
      onboardingAutoOpenedRef.current = true;
      setOnboardingOpen(true);
    }
  }, [profile]);

  const addSlot = (mode: 'preferred' | 'weekly' | 'date' | 'exclusion') => {
    if (profile?.allowStudentPreferredSlots === false) return;
    setSlots((prev) => [
      ...prev,
      {
        dayOfWeek: mode === 'date' ? null : 1,
        specificDate: mode === 'date' ? todayIso() : null,
        startTime: mode === 'exclusion' ? '08:00' : '15:00',
        endTime: mode === 'exclusion' ? '13:00' : '18:00',
        pickupOverrideAddress: null,
        isExclusion: mode === 'exclusion',
        priority:
          mode === 'preferred'
            ? 'preferred'
            : mode === 'exclusion'
              ? 'blocked'
              : 'available',
        validUntil: null,
        note: null,
      },
    ]);
  };

  const updateSlot = (index: number, patch: Partial<AvailabilitySlotDto>) => {
    setSlots((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  };

  const removeSlot = (index: number) => {
    if (profile?.allowStudentPreferredSlots === false) return;
    setSlots((prev) => prev.filter((_, idx) => idx !== index));
  };

  const [quickDays, setQuickDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [quickPresetKey, setQuickPresetKey] = useState<'morning' | 'afternoon' | 'evening' | 'fullday'>(
    'afternoon',
  );

  const handleApplyQuickAvailability = () => {
    if (profile?.allowStudentPreferredSlots === false) return;
    if (quickDays.length === 0) {
      pushToast('warning', 'Bitte mindestens einen Wochentag auswählen.');
      return;
    }
    const presetMap = {
      morning: { startTime: '08:00', endTime: '12:00' },
      afternoon: { startTime: '14:00', endTime: '18:00' },
      evening: { startTime: '17:00', endTime: '20:00' },
      fullday: { startTime: '08:00', endTime: '18:00' },
    } as const;
    const { startTime, endTime } = presetMap[quickPresetKey];
    let addedCount = 0;
    setSlots((prev) => {
      const next = [...prev];
      for (const dow of quickDays) {
        const exists = next.some(
          (s) =>
            !s.isExclusion &&
            s.specificDate == null &&
            s.dayOfWeek === dow &&
            s.startTime === startTime &&
            s.endTime === endTime,
        );
        if (!exists) {
          next.push({
            dayOfWeek: dow,
            specificDate: null,
            startTime,
            endTime,
            pickupOverrideAddress: null,
            isExclusion: false,
            priority: 'available',
            validUntil: null,
            note: null,
          });
          addedCount += 1;
        }
      }
      return next;
    });
    if (addedCount > 0) {
      pushToast(
        'success',
        tr('{{v0}} Zeitfenster hinzugefügt — bitte unten auf „Speichern“ klicken.', { v0: addedCount }),
      );
    } else {
      pushToast('info', 'Diese Zeitfenster sind bereits eingetragen.');
    }
  };

  const handleSaveSlots = async () => {
    if (profile?.allowStudentPreferredSlots === false) {
      pushToast(
        'error',
        'Die Selbstpflege der Zeitfenster ist durch deine Fahrschule deaktiviert.',
      );
      return;
    }
    for (const slot of slots) {
      if (slot.validFrom && slot.validUntil && slot.validUntil < slot.validFrom) {
        pushToast(
          'error',
          'Das Ablaufdatum (Gültig bis) darf nicht vor dem Startdatum (Gültig ab) liegen.',
        );
        return;
      }
    }
    setSavingSlots(true);
    try {
      const res = await apiSaveStudentAvailabilities(slots);
      setSlots(res.availabilities);
      setSlotGeocodingWarning(res.geocodingWarning ?? null);
      if (res.geocodingWarning) {
        pushToast('info', res.geocodingWarning);
      } else {
        pushToast('success', 'Deine Zeitfenster wurden gespeichert.');
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Zeitfenster konnten nicht gespeichert werden.',
      );
    } finally {
      setSavingSlots(false);
    }
  };

  const handleStudentLessonStatus = async (
    lesson: StudentPortalLesson,
    nextStatus: 'confirmed' | 'cancelled',
    reason?: string,
    acknowledgeCancellationFee?: boolean,
  ) => {
    if (busyLessonId === lesson.id) return;
    setBusyLessonId(lesson.id);
    try {
      const res = await apiUpdateStudentLessonStatus(
        lesson.id,
        nextStatus,
        reason,
        acknowledgeCancellationFee,
      );
      setLessons(res.lessons);
      if (nextStatus === 'confirmed') {
        pushToast('success', 'Termin bestätigt.');
      } else if (res.isBillable) {
        pushToast(
          'warning',
          res.billableReason ||
            'Termin wurde außerhalb der kostenfreien Frist abgesagt und als ggf. kostenpflichtig vermerkt.',
        );
      } else if (res.isShortNotice) {
        if (res.autoSlotSwap?.triggered && res.autoSlotSwap.offersSentCount > 0) {
          pushToast(
            'info',
            tr('Termin kurzfristig abgesagt – {{v0}} passende Nachrücker wurden automatisch angefragt.', { v0: res.autoSlotSwap.offersSentCount }),
          );
        } else {
          pushToast(
            'warning',
            tr('Termin abgesagt (kurzfristig < {{v0}} Std. — Fahrlehrer wurde informiert).', { v0: res.effectiveFreeCancellationHours ?? res.minCancelNoticeHours ?? 24 }),
          );
        }
      } else {
        pushToast('success', 'Termin kostenfrei abgesagt. Dein Fahrlehrer wurde benachrichtigt.');
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Termin-Status konnte nicht aktualisiert werden.',
      );
    } finally {
      setBusyLessonId((cur) => (cur === lesson.id ? null : cur));
    }
  };

  const handleBookOpenSlot = async (slot: OpenBookingSlotDto) => {
    if (bookingOpenSlotId) return;
    setBookingOpenSlotId(slot.id);
    try {
      await apiBookStudentOpenSlot(slot.id);
      const [lRes, osRes] = await Promise.all([
        apiGetStudentLessons(),
        apiGetStudentOpenSlots().catch(() => ({ slots: [] as OpenBookingSlotDto[] })),
      ]);
      setLessons(lRes.lessons);
      setStudentOpenSlots(osRes.slots ?? []);
      pushToast(
        'success',
        tr('Fahrstunde am {{v0}} ({{v1}}–{{v2}}) verbindlich gebucht!', { v0: formatDateDe(slot.slotDate), v1: slot.startTime, v2: slot.endTime }),
      );
    } catch (err) {
      const osRes = await apiGetStudentOpenSlots().catch(() => ({
        slots: [] as OpenBookingSlotDto[],
      }));
      setStudentOpenSlots(osRes.slots ?? []);
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Dieser offene Buchungs-Slot ist nicht mehr verfügbar.',
      );
    } finally {
      setBookingOpenSlotId(null);
    }
  };

  const handleCreateSlotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingSlotRequest) return;
    setSubmittingSlotRequest(true);
    try {
      const res = await apiCreateStudentSlotRequest({
        requestedDate: reqDate,
        windowStart: reqWindowStart,
        windowEnd: reqWindowEnd,
        preferredDurationMin: reqDurationMin,
        category: reqCategory,
        pickupType: reqPickupType,
        pickupAddress: reqPickupType === 'custom' ? reqPickupAddress.trim() || null : null,
        studentNote: reqNote.trim() || null,
      });
      setStudentSlotRequests((prev) => [res.slotRequest, ...prev]);
      setReqNote('');
      setReqPickupAddress('');
      pushToast(
        'success',
        'Dein Terminwunsch wurde an deine Fahrschule übermittelt und wird geprüft.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Terminwunsch konnte nicht gesendet werden.',
      );
    } finally {
      setSubmittingSlotRequest(false);
    }
  };

  const handleWithdrawSlotRequest = async (requestId: string) => {
    if (withdrawingRequestId) return;
    setWithdrawingRequestId(requestId);
    try {
      const res = await apiWithdrawStudentSlotRequest(requestId);
      setStudentSlotRequests((prev) =>
        prev.map((item) => (item.id === requestId ? res.slotRequest : item)),
      );
      pushToast('info', 'Terminwunsch zurückgezogen.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Zurückziehen fehlgeschlagen.',
      );
    } finally {
      setWithdrawingRequestId(null);
    }
  };

  const handleToggleStudentPrefField = async (
    patch: {
      reminderEmailsEnabled?: boolean;
      reminder24hEnabled?: boolean;
      reminder2hEnabled?: boolean;
      reminderPushEnabled?: boolean;
      preferredLanguage?: SupportedLanguage;
    },
    successMsg: string,
  ) => {
    setSavingReminderPref(true);
    try {
      const res = await apiUpdateStudentPreferences(patch);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              reminderEmailsEnabled:
                res.reminderEmailsEnabled ??
                patch.reminderEmailsEnabled ??
                prev.reminderEmailsEnabled,
              reminder24hEnabled:
                res.reminder24hEnabled ?? patch.reminder24hEnabled ?? prev.reminder24hEnabled,
              reminder2hEnabled:
                res.reminder2hEnabled ?? patch.reminder2hEnabled ?? prev.reminder2hEnabled,
              reminderPushEnabled:
                res.reminderPushEnabled ?? patch.reminderPushEnabled ?? prev.reminderPushEnabled,
              preferredLanguage:
                res.preferredLanguage ?? patch.preferredLanguage ?? prev.preferredLanguage,
            }
          : prev,
      );
      pushToast('success', successMsg);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Benachrichtigungseinstellung konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingReminderPref(false);
    }
  };

  const handleToggleStudentDevicePush = async () => {
    setTogglingStudentDevicePush(true);
    try {
      if (studentPushHasThisDevice) {
        const endpoint = await unsubscribeBrowserPush();
        if (endpoint) {
          await apiUnsubscribeStudentPushEndpoint(endpoint);
        }
        await loadStudentPushStatus();
        pushToast('info', 'Web-Push auf diesem Gerät deaktiviert.');
      } else {
        const vapid = await apiGetStudentVapidPublicKey();
        if (!vapid.configured || !vapid.publicKey) {
          pushToast('warning', 'Web-Push ist auf diesem Server aktuell nicht konfiguriert.');
          return;
        }
        const sub = await subscribeBrowserPush(vapid.publicKey);
        await apiSubscribeStudentPush(sub);
        await handleToggleStudentPrefField(
          { reminderPushEnabled: true },
          'Web-Push-Erinnerungen für dieses Gerät aktiviert.',
        );
        await loadStudentPushStatus();
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Web-Push konnte nicht umgeschaltet werden.',
      );
    } finally {
      setTogglingStudentDevicePush(false);
    }
  };

  const handleToggleShortNotice = async (nextOpen: boolean) => {
    setSavingShortNoticePref(true);
    try {
      const res = await apiUpdateStudentPreferences({
        openForShortNotice: nextOpen,
        allowSpontaneousSlotOffers: nextOpen,
      });
      const effective =
        res.allowSpontaneousSlotOffers ?? res.openForShortNotice ?? nextOpen;
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              openForShortNotice: effective,
              allowSpontaneousSlotOffers: effective,
            }
          : prev,
      );
      pushToast(
        'success',
        effective
          ? 'Du stehst ab sofort für spontane Nachrücker-Anfragen bereit.'
          : 'Du erhältst vorerst keine spontanen Nachrücker-Anfragen.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Nachrücker-Einstellung konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingShortNoticePref(false);
    }
  };

  const handleRespondSwapOffer = async (
    offer: SlotSwapOfferDto,
    action: 'accept' | 'decline',
  ) => {
    if (!offer.offerToken || actingSwapOfferId) return;
    setActingSwapOfferId(offer.id);
    try {
      if (action === 'accept') {
        const res = await apiAcceptSlotSwapOffer(offer.offerToken);
        pushToast(res.ok ? 'success' : 'warning', res.message);
      } else {
        const res = await apiDeclineSlotSwapOffer(offer.offerToken);
        pushToast('info', res.message);
      }
      await loadData();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Slot-Angebot konnte nicht bearbeitet werden.',
      );
    } finally {
      setActingSwapOfferId(null);
    }
  };

  const handleToggleWeeklyAvailReminders = async (nextOptIn: boolean) => {
    setSavingWeeklyAvailReminderPref(true);
    try {
      const res = await apiUpdateStudentPreferences({ availabilityReminderOptIn: nextOptIn });
      const effective = res.availabilityReminderOptIn ?? nextOptIn;
      setProfile((prev) =>
        prev ? { ...prev, availabilityReminderOptIn: effective } : prev,
      );
      pushToast(
        'success',
        effective
          ? 'Wöchentliche Zeitfenster-Erinnerung aktiviert.'
          : 'Wöchentliche Zeitfenster-Erinnerung deaktiviert.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Erinnerungseinstellung konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingWeeklyAvailReminderPref(false);
    }
  };

  const handleToggleRideBuddy = async (nextAllow: boolean) => {
    setSavingRideBuddyPref(true);
    try {
      const res = await apiUpdateStudentPreferences({ allowRideBuddy: nextAllow });
      const effective = res.allowRideBuddy ?? nextAllow;
      setProfile((prev) => (prev ? { ...prev, allowRideBuddy: effective } : prev));
      pushToast(
        'success',
        effective
          ? 'Ride-Buddy-Fahrgemeinschaften aktiviert (nur Vorname sichtbar).'
          : 'Ride-Buddy-Fahrgemeinschaften deaktiviert.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Ride-Buddy-Einstellung konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingRideBuddyPref(false);
    }
  };

  const handleSaveVacationExclusions = async () => {
    if (!vacationStartDate || !vacationEndDate || vacationEndDate < vacationStartDate) {
      pushToast('warning', 'Bitte gültiges Start- und Enddatum für die Sperrzeit wählen.');
      return;
    }
    const newExclusions: AvailabilitySlotDto[] = [];
    let cursor = vacationStartDate;
    let guard = 0;
    while (cursor <= vacationEndDate && guard < 45) {
      newExclusions.push({
        dayOfWeek: null,
        specificDate: cursor,
        startTime: '00:00',
        endTime: '23:59',
        pickupOverrideAddress: null,
        isExclusion: true,
        priority: 'blocked',
        note: vacationReason.trim() || 'Verreist / Sperrzeit',
      });
      cursor = addDays(cursor, 1);
      guard += 1;
    }

    const existingKeys = new Set(
      slots.map((s) => `${s.isExclusion ? '1' : '0'}|${s.specificDate ?? ''}|${s.startTime}|${s.endTime}`),
    );
    const mergedSlots = [
      ...slots,
      ...newExclusions.filter(
        (ex) => !existingKeys.has(`1|${ex.specificDate ?? ''}|${ex.startTime}|${ex.endTime}`),
      ),
    ];

    setSavingVacation(true);
    try {
      const res = await apiSaveStudentAvailabilities(mergedSlots);
      setSlots(res.availabilities);
      setVacationFormOpen(false);
      pushToast(
        'success',
        tr('Sperrzeit für {{v0}} bis {{v1}} gespeichert.', { v0: formatDateDe(vacationStartDate), v1: formatDateDe(vacationEndDate) }),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Sperrzeit konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingVacation(false);
    }
  };

  const evaluateLessonCancel = (lesson: StudentPortalLesson) =>
    evaluateCancellationPolicy({
      lessonDateIso: lesson.date,
      startTime: lesson.startTime,
      policy: profile?.cancellationPolicy ?? null,
      studentLicenseClass: profile?.licenseClass ?? null,
      studentCustomFreeCancellationHours: profile?.customFreeCancellationHours ?? null,
      instructorMinCancelNoticeHours: profile?.minCancelNoticeHours ?? 24,
    });

  const today = todayIso();
  const upcomingLessons = lessons.filter(
    (l) => l.date >= today && isRideActiveStatus(l.status) && l.status !== 'completed',
  );
  const cancelledUpcomingLessons = lessons.filter(
    (l) => l.date >= today && !isRideActiveStatus(l.status),
  );
  const completedLessons = lessons
    .filter((l) => l.status === 'completed')
    .slice()
    .sort((a, b) => `${b.date}_${b.startTime}`.localeCompare(`${a.date}_${a.startTime}`));
  const unsignedCompletedCount = completedLessons.filter(
    (l) => !l.signatureStatus || l.signatureStatus === 'unsigned',
  ).length;
  const otherPastLessons = lessons
    .filter((l) => l.date < today && l.status !== 'completed')
    .slice()
    .reverse();

  const handleConfirmLessonProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proofConfirmTarget || confirmingProof) return;
    setConfirmingProof(true);
    try {
      const res = await apiConfirmStudentLessonProof(proofConfirmTarget.id, {
        signatureData: portalSignatureData,
      });
      setLessons(res.lessons);
      setProofConfirmTarget(null);
      setPortalSignatureData(null);
      pushToast('success', 'Fahrstunde erfolgreich bestätigt.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Bestätigung konnte nicht gespeichert werden.',
      );
    } finally {
      setConfirmingProof(false);
    }
  };

  return (
    <div className="min-h-screen irp-shell-bg">
      <header className="no-print border-b border-slate-200/80 bg-white/90 px-4 py-3.5 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo className="h-10 w-10 rounded-xl" />
            <div>
              <h1 className="text-base font-bold text-slate-900 sm:text-lg">
                {profile
                  ? t('student.welcome', { name: profile.fullName })
                  : t('student.portalTitle')}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{profile?.schoolName || 'Fahrschulen RoutePilot'}</span>
                {profile && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                    {tr('Klasse')}{' '}{profile.licenseClass}
                  </span>
                )}
                <span className="font-mono text-[11px]">{APP_VERSION_INFO.label}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LanguageSwitcher compact />
            {pwa.hasUpdate ? (
              <button
                type="button"
                onClick={pwa.reloadForUpdate}
                className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{tr('Update')}</span>
              </button>
            ) : (
              !pwa.isStandalone &&
              !pwa.isInstalled &&
              pwa.canPromptInstall && (
                <button
                  type="button"
                  onClick={() => void pwa.promptInstall()}
                  className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{tr('App installieren')}</span>
                </button>
              )
            )}
            {profile && (
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                title={tr('3-Schritte-Start-Einrichtung öffnen')}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  !profile.onboardingCompletedAt
                    ? 'border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-teal-700" />
                <span>{tr('Start-Einrichtung')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openQuickHelp()}
              title={tr('Hilfe & Handbuch öffnen (Strg+K)')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <HelpCircle className="h-3.5 w-3.5 text-teal-700" />
              <span>{tr('Hilfe')}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
              title={tr('Aktualisieren')}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t('common.logout')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 p-4 pb-24 sm:p-6 sm:pb-8">
        {profile && tab !== 'help' && (
          <div className="no-print overflow-hidden rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/75 via-white to-sky-50/55 shadow-xs">
            <div className="h-[3px] w-full bg-gradient-to-r from-teal-600 via-emerald-500 to-sky-500" />
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs text-slate-600">
                  <div className="font-semibold text-slate-900">
                    {tr('Nächste geplante Fahrzeugzuordnung (Allg. Std.')}{' '}
                    {(profile.completedCounts?.regular ?? profile.completedLessonsCount) + 1})
                  </div>
                  <div>{profile.nextLessonVehicle.reason}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ContextHelpLink category="student-portal" />
                  <VehicleBadge
                    code={profile.nextLessonVehicle.vehicleCode}
                    vehicleType={profile.nextLessonVehicle.vehicleType}
                    secondaryCode={profile.nextLessonVehicle.secondaryVehicleCode}
                    secondaryVehicleType={profile.nextLessonVehicle.secondaryVehicleType}
                    transmission={profile.nextLessonVehicle.transmission}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-stretch gap-2 border-t border-teal-100/80 pt-3 text-[11px]">
                <div className="flex items-center rounded-lg border border-slate-200 bg-white/90 px-3 py-1.5 font-semibold text-slate-800">
                  {tr('Allg. Stunden:')}{' '}{profile.completedCounts?.regular ?? profile.completedLessonsCount}
                </div>
                {profile.requiredSpecialUnits?.overland > 0 && (
                  <MiniProgressBar
                    label={tr('Überland')}
                    current={profile.completedCounts?.overland ?? 0}
                    target={profile.requiredSpecialUnits.overland}
                    tone="emerald"
                  />
                )}
                {profile.requiredSpecialUnits?.highway > 0 && (
                  <MiniProgressBar
                    label={tr('Autobahn')}
                    current={profile.completedCounts?.highway ?? 0}
                    target={profile.requiredSpecialUnits.highway}
                    tone="sky"
                  />
                )}
                {profile.requiredSpecialUnits?.night > 0 && (
                  <MiniProgressBar
                    label={tr('Nacht')}
                    current={profile.completedCounts?.night ?? 0}
                    target={profile.requiredSpecialUnits.night}
                    tone="indigo"
                  />
                )}
                {profile.completedCounts?.specialClass > 0 && (
                  <div className="flex items-center rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 font-semibold text-purple-800">
                    {tr('Klassen-SF:')}{' '}{profile.completedCounts.specialClass}
                  </div>
                )}
              </div>
              <TrainingProgressCard student={profile} compact />
              {profile.licenseClass === 'B197' &&
                (profile.b197Progress ?? offlineB197Progress) && (
                  <B197ProgressBarCard
                    progress={(profile.b197Progress ?? offlineB197Progress)!}
                    isOfflineCached={!profile.b197Progress && Boolean(offlineB197Progress)}
                    compact
                  />
                )}
              {profile.schoolSpecialRideChains &&
                (profile.requiredSpecialUnits?.overland > 0 ||
                  profile.requiredSpecialUnits?.highway > 0 ||
                  profile.requiredSpecialUnits?.night > 0) &&
                (() => {
                  const cfg = resolveSpecialRideChainConfig(profile.schoolSpecialRideChains);
                  const openOl = Math.max(
                    0,
                    (profile.requiredSpecialUnits?.overland ?? 0) -
                      (profile.completedCounts?.overland ?? 0),
                  );
                  const openHw = Math.max(
                    0,
                    (profile.requiredSpecialUnits?.highway ?? 0) -
                      (profile.completedCounts?.highway ?? 0),
                  );
                  const openNi = Math.max(
                    0,
                    (profile.requiredSpecialUnits?.night ?? 0) -
                      (profile.completedCounts?.night ?? 0),
                  );
                  if (openOl + openHw + openNi === 0) return null;
                  const parts: string[] = [];
                  if (openOl > 0) {
                    parts.push(
                      `Überland ${buildSpecialRidePackagePlan(openOl, cfg.overlandPreferredUnits).join(' + ')} Einh.`,
                    );
                  }
                  if (openHw > 0) {
                    parts.push(
                      `Autobahn ${buildSpecialRidePackagePlan(openHw, cfg.highwayPreferredUnits).join(' + ')} Einh.`,
                    );
                  }
                  if (openNi > 0) {
                    parts.push(
                      `Nacht ${buildSpecialRidePackagePlan(openNi, cfg.nightPreferredUnits).join(' + ')} Einh.`,
                    );
                  }
                  return (
                    <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-2.5 py-1.5 text-[11px] font-medium text-emerald-950">
                      <strong>{tr('Empfohlene Sonderfahrten-Pakete:')}</strong> {parts.join(' · ')}
                    </div>
                  );
                })()}
              <CompetencyChecklistCard
                student={profile}
                areas={profile.competencyAreas}
                editable={false}
              />
            </div>
          </div>
        )}

        {profile &&
          tab !== 'help' &&
          profile.examCountdown &&
          profile.practicalExamStatus &&
          profile.practicalExamStatus !== 'none' && (() => {
            const cd = profile.examCountdown;
            const isFailed = cd.examStatus === 'failed';
            const isPassed = cd.examStatus === 'passed';
            const isRed = cd.readinessStatus === 'critical_bottleneck';
            const isYellow = cd.readinessStatus === 'tight';
            const boxStyle = isPassed
              ? 'border-emerald-200 bg-emerald-50/60'
              : isRed || isFailed
                ? 'border-rose-200 bg-rose-50/45'
                : isYellow
                  ? 'border-amber-200 bg-amber-50/50'
                  : 'border-indigo-200 bg-indigo-50/45';

            return (
              <div className={`no-print rounded-2xl border p-4 shadow-xs ${boxStyle}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <GraduationCap className="h-4.5 w-4.5 text-teal-800" />
                      <span className="text-sm font-bold text-slate-900">
                        {isPassed
                          ? tr('Praktische Prüfung bestanden – Herzlichen Glückwunsch!')
                          : isFailed
                            ? 'Praktische Prüfung nicht bestanden – Wiederholungsplanung'
                            : 'Dein Prüfungs-Countdown'}
                      </span>
                      {cd.examDateIso && !isPassed && !isFailed && (
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-indigo-800 ring-1 ring-indigo-200">
                          {language === 'de'
                            ? formatExamCountdownLabel(cd.daysUntilExam)
                            : cd.daysUntilExam === 0
                              ? t('student.examCountdownToday')
                              : t('student.examCountdownDays', { days: cd.daysUntilExam ?? 0 })}{' '}
                          ({formatDateLocalized(cd.examDateIso)}
                          {cd.examTime ? ` · ${cd.examTime}` : ''})
                        </span>
                      )}
                    </div>

                    {isFailed && cd.failedRetakeEarliestDateIso ? (
                      <p className="text-xs text-rose-900">
                        {tr('Hinweis zur gesetzlichen Sperrfrist: Die Wiederholungsprüfung ist frühestens ab')}{' '}
                        <strong>{formatDateDe(cd.failedRetakeEarliestDateIso)}</strong> {tr('möglich')}{' '}{cd.failedRetakeRemainingDays !== null && cd.failedRetakeRemainingDays > 0
                          ? tr('(noch {{v0}} Tage)', { v0: cd.failedRetakeRemainingDays })
                          : ''}
                        .
                      </p>
                    ) : !isPassed ? (
                      <div className="space-y-1 text-xs text-slate-700">
                        <p>
                          {t('student.examTargetRate', {
                            rate: cd.requiredUnitsPerWeek.toFixed(1),
                            open: cd.totalRemainingUnits,
                          })}
                          {(isRed || isYellow) &&
                            language === 'de' &&
                            ' Bitte trage möglichst viele freie Zeitfenster ein, damit alle Pflicht- und Übungsfahrten rechtzeitig stattfinden können.'}
                        </p>
                        {cd.nightDriveWarning && (
                          <p className="inline-flex items-center gap-1.5 rounded-lg bg-white/85 px-2.5 py-1 text-[11px] font-medium text-indigo-900 ring-1 ring-indigo-200">
                            <Moon className="h-3.5 w-3.5 shrink-0" />
                            <span>{cd.nightDriveWarning}</span>
                          </p>
                        )}
                      </div>
                    ) : null}
                  </div>

                  {!isPassed && (
                    <button
                      type="button"
                      onClick={() => setTab('availability')}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <Clock3 className="h-3.5 w-3.5" />
                      <span>{tr('Zeitfenster jetzt ergänzen')}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

        <div className="hidden sm:block">
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            items={[
              {
                id: 'lessons',
                label: t('student.tabRides'),
                icon: <CalendarDays className="h-4 w-4" />,
                badge: upcomingLessons.length,
                tone: 'teal',
              },
              ...(profile?.cancellationPolicy?.allowStudentSlotRequests !== false ||
              studentOpenSlots.length > 0 ||
              studentSlotRequests.length > 0
                ? [
                    {
                      id: 'requests' as const,
                      label: t('student.tabBooking'),
                      icon: <CalendarPlus className="h-4 w-4" />,
                      badge:
                        studentOpenSlots.length +
                        studentSlotRequests.filter((r) => r.status === 'pending').length,
                      tone: 'indigo' as const,
                    },
                  ]
                : []),
              {
                id: 'availability',
                label: t('student.tabAvailability'),
                icon: <Clock3 className="h-4 w-4" />,
                badge: slots.length,
                tone: 'sky',
              },
              {
                id: 'profile',
                label: t('student.tabProfile'),
                icon: <User className="h-4 w-4" />,
                tone: 'emerald',
              },
              {
                id: 'help',
                label: t('nav.help'),
                icon: <BookOpen className="h-4 w-4" />,
                tone: 'slate',
              },
            ]}
          />
        </div>

        {tab === 'lessons' && (
          <div className="space-y-4">
            {upcomingLessons.length > 0 && (() => {
              const nextLesson = upcomingLessons[0];
              const nextBusy = busyLessonId === nextLesson.id;
              const nextNavQuery =
                nextLesson.pickupAddress?.trim() || nextLesson.pickupLabel?.trim() || '';
              return (
                <div className="no-print overflow-hidden rounded-2xl border border-teal-300 bg-gradient-to-br from-teal-700 via-teal-700 to-emerald-700 p-4 text-white shadow-md">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-teal-100">
                        {tr('Deine nächste Fahrstunde')}</div>
                      <div className="mt-1 text-lg font-bold">
                        {formatWeekdayShortLocalized(nextLesson.date)},{' '}
                        {formatDateLocalized(nextLesson.date)} · {nextLesson.startTime}–{nextLesson.endTime}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-teal-50">
                        <span>{nextLesson.pickupLabel}</span>
                        {nextLesson.pickupAddress && (
                          <span className="opacity-90">({nextLesson.pickupAddress})</span>
                        )}
                        {nextLesson.instructorName && (
                          <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold">
                            {t('common.instructor')}: {nextLesson.instructorName}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold text-white">
                      {nextLesson.vehicleCode}
                    </span>
                  </div>

                  <div className="mt-3.5 flex flex-wrap gap-2">
                    {nextNavQuery && (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(nextNavQuery)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-teal-800 shadow-2xs hover:bg-teal-50"
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        <span>{tr('Treffpunkt in Maps')}</span>
                      </a>
                    )}
                    {nextLesson.status === 'draft' && (
                      <button
                        type="button"
                        disabled={nextBusy}
                        onClick={() => void handleStudentLessonStatus(nextLesson, 'confirmed')}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-400 disabled:opacity-50"
                      >
                        {nextBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>{tr('Termin bestätigen')}</span>
                      </button>
                    )}
                    {nextLesson.status !== 'completed' && (
                      <button
                        type="button"
                        disabled={nextBusy}
                        onClick={() => {
                          setCancelReason('');
                          setCancelFeeAck(false);
                          setCancelTarget(nextLesson);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/30 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>{t('student.cancelButton')}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
            {swapOffers.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-emerald-300 bg-emerald-50/75 p-4 text-xs">
                <div className="flex items-center gap-2 font-bold text-emerald-950">
                  <Sparkles className="h-4 w-4 text-emerald-700" />
                  <span>{tr('Kurzfristig freie Fahrtermine (Slot-Tausch-Angebote)')}</span>
                </div>
                <div className="space-y-2">
                  {swapOffers.map((offer) => (
                    <div
                      key={offer.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2.5"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">
                          {offer.date
                            ? `${formatWeekdayShortLocalized(offer.date)}, ${formatDateLocalized(offer.date)}`
                            : t('offer.slotSwapTitle')}{' '}
                          ·{' '}
                          <span className="ltr-content">
                            {offer.startTime}–{offer.endTime}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {offer.instructorName ? `${t('common.instructor')}: ${offer.instructorName}` : ''}
                          {offer.vehicleLabel ? ` · ${offer.vehicleLabel}` : ''}
                          {offer.pickupAddress ? ` · ${t('common.pickup')}: ${offer.pickupAddress}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={actingSwapOfferId === offer.id}
                          onClick={() => void handleRespondSwapOffer(offer, 'accept')}
                          className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {tr('Termin übernehmen')}</button>
                        <button
                          type="button"
                          disabled={actingSwapOfferId === offer.id}
                          onClick={() => void handleRespondSwapOffer(offer, 'decline')}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {tr('Ablehnen')}</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200/80 bg-teal-50/55 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5 text-slate-800">
                <CalendarSync className="h-4.5 w-4.5 shrink-0 text-teal-700" />
                <div>
                  <div className="font-semibold text-slate-900">
                    {tr('Fahrstunden automatisch im Smartphone-Kalender')}</div>
                  <div className="text-[11px] text-slate-600">
                    {tr('Abonniere deinen Live-Kalender (iCal / WebCal) einmalig für Apple Kalender, Google Calendar oder Outlook — Verschiebungen erscheinen automatisch.')}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCalendarFeedModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 font-semibold text-white shadow-2xs hover:bg-teal-800"
              >
                <CalendarSync className="h-3.5 w-3.5" />
                <span>{tr('Kalender-Abo (iCal / WebCal)')}</span>
              </button>
            </div>

            {upcomingLessons.length === 0 && cancelledUpcomingLessons.length === 0 ? (
              <EmptyState
                icon={<CalendarDays className="h-6 w-6" />}
                title={t('student.upcomingHeading')}
                description={t('student.noUpcoming')}
              />
            ) : (
              <div className="space-y-3">
                {upcomingLessons.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
                    {t('student.noUpcoming')}
                  </div>
                ) : (
                  upcomingLessons.map((lesson) => {
                    const isBusy = busyLessonId === lesson.id;
                    const localizedTopic = lesson.lessonTopic?.trim()
                      ? translateLessonTopic(
                          lesson.lessonTopic.trim(),
                          language,
                          lesson.lessonTopicI18nKey,
                        )
                      : null;
                    return (
                      <div
                        key={lesson.id}
                        className={`rounded-2xl border border-slate-200 border-s-4 ${
                          lesson.status === 'locked'
                            ? 'border-s-emerald-500'
                            : lesson.status === 'draft'
                              ? 'border-s-amber-400'
                              : 'border-s-teal-600'
                        } bg-white p-4 shadow-xs`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {formatWeekdayShortLocalized(lesson.date)},{' '}
                              {formatDateLocalized(lesson.date)}
                            </span>
                            <span className="ltr-content rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                              {lesson.startTime}–{lesson.endTime} ({lesson.durationMin}{' '}
                              {t('common.minShort')})
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                lesson.status === 'completed'
                                  ? 'bg-sky-50 text-sky-700'
                                  : lesson.status === 'locked'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : lesson.status === 'confirmed'
                                      ? 'bg-teal-50 text-teal-700'
                                      : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {lesson.status === 'completed'
                                ? t('student.statusCompleted')
                                : lesson.status === 'locked'
                                  ? t('student.statusLocked')
                                  : lesson.status === 'confirmed'
                                    ? t('student.statusConfirmed')
                                    : t('student.statusPlanned')}
                            </span>
                            <CategoryBadge category={lesson.category ?? 'regular'} compact />
                            {lesson.instructorName && (
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                                {t('common.instructor')}: {lesson.instructorName}
                              </span>
                            )}
                            {lesson.originalInstructorName && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                                <UserCheck className="h-3 w-3" />
                                {tr('Vertretung für')}{' '}{lesson.originalInstructorName}
                              </span>
                            )}
                            {lesson.seriesId && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900">
                                <Repeat className="h-3 w-3" />
                                {tr('Serientermin')}</span>
                            )}
                            {isOneWayRide(lesson) && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-cyan-800 ring-1 ring-cyan-200">
                                <Route className="h-3 w-3" />
                                <span>{tr('Einwegfahrt')}</span>
                              </span>
                            )}
                            {lesson.buddyHandoverFirstName && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-200">
                                🤝{' '}
                                {t('student.rideBuddyBadge', {
                                  name: lesson.buddyHandoverFirstName,
                                })}
                              </span>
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
                        {localizedTopic && (
                          <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-xs font-medium text-teal-900">
                            <BookOpen className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                            <span>
                              <strong>{t('common.topic')}:</strong> {localizedTopic}
                            </span>
                          </div>
                        )}
                        <div className="mt-2.5 grid grid-cols-1 gap-2 text-xs text-slate-600 sm:grid-cols-2">
                          <div className="flex items-start gap-1.5">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                            <div>
                              <span className="font-semibold text-slate-800">
                                {t('common.pickup')}:
                              </span>{' '}
                              {lesson.pickupLabel}
                              {lesson.pickupAddress ? ` (${lesson.pickupAddress})` : ''}
                            </div>
                          </div>
                          <div className="flex items-start gap-1.5">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <div>
                              <span className="font-semibold text-slate-800">
                                {t('common.dropoff')}:
                              </span>{' '}
                              {lesson.dropoffLabel}
                              {lesson.dropoffAddress
                                ? ` (${lesson.dropoffAddress})`
                                : ''}
                            </div>
                          </div>
                        </div>

                        {lesson.status !== 'completed' && (() => {
                          const ce = evaluateLessonCancel(lesson);
                          const dl = new Date(ce.deadlineIso);
                          const dlLabel = !Number.isNaN(dl.getTime())
                            ? dl.toLocaleString(languageMeta.localeTag, {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : null;
                          return (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                              {ce.effectiveFreeCancellationHours > 0 && (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                                    ce.isLateCancellation
                                      ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                                      : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                                  }`}
                                >
                                  <Clock3 className="h-3 w-3 shrink-0" />
                                  {ce.isLateCancellation
                                    ? ce.isBillable
                                      ? t('student.statusCancelledBillable')
                                      : ce.effectiveRuleLabel
                                    : dlLabel
                                      ? `${t('student.cancelModalFreeBadge', { hours: ce.effectiveFreeCancellationHours })} · ${dlLabel}`
                                      : ce.effectiveRuleLabel}
                                </span>
                              )}
                              <div className="ms-auto flex flex-wrap items-center gap-2">
                                {lesson.status === 'draft' ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleStudentLessonStatus(lesson, 'confirmed')
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                                  >
                                    {isBusy ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                    )}
                                    <span>{tr('Termin bestätigen')}</span>
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-semibold text-emerald-700">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    <span>{tr('Bestätigt')}</span>
                                  </span>
                                )}

                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setCancelReason('');
                                    setCancelFeeAck(false);
                                    setCancelTarget(lesson);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  <span>{t('student.cancelButton')}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })
                )}

                {cancelledUpcomingLessons.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      {tr('Abgesagte / Ausgefallene Termine (')}{cancelledUpcomingLessons.length})
                    </h2>
                    {cancelledUpcomingLessons.map((lesson) => (
                      <div
                        key={lesson.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 opacity-85"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-700">
                              {formatWeekdayShortLocalized(lesson.date)},{' '}
                              {formatDateLocalized(lesson.date)}
                            </span>
                            <span className="ltr-content rounded-lg bg-slate-200 px-2 py-0.5 font-mono text-xs font-semibold text-slate-600 line-through">
                              {lesson.startTime}–{lesson.endTime}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                lesson.status === 'cancelled_by_school'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {lesson.status === 'no_show'
                                ? t('student.statusNoShow')
                                : lesson.status === 'cancelled_by_student'
                                  ? t('student.statusCancelledStudent')
                                  : lesson.status === 'cancelled_by_school'
                                    ? t('student.statusCancelledSchool')
                                    : lesson.status === 'cancelled_billable'
                                      ? t('student.statusCancelledBillable')
                                      : lesson.status === 'cancelled_free'
                                        ? t('student.statusCancelledFree')
                                        : t('student.statusCancelledStudent')}
                            </span>
                            {lesson.originalInstructorName && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                                {tr('Vertretung für')}{' '}{lesson.originalInstructorName}
                              </span>
                            )}
                            <CategoryBadge category={lesson.category ?? 'regular'} compact />
                            {lesson.instructorName && (
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                                {tr('Fahrlehrer:')}{' '}{lesson.instructorName}
                              </span>
                            )}
                            {lesson.originalInstructorName && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                                <UserCheck className="h-3 w-3" />
                                {tr('Vertretung für')}{' '}{lesson.originalInstructorName}
                              </span>
                            )}
                            {lesson.seriesId && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900">
                                <Repeat className="h-3 w-3" />
                                {tr('Serientermin')}</span>
                            )}
                            {isOneWayRide(lesson) && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-cyan-800 ring-1 ring-cyan-200">
                                <Route className="h-3 w-3" />
                                <span>{tr('Einwegfahrt')}</span>
                              </span>
                            )}
                            {lesson.buddyHandoverFirstName && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-200">
                                {tr('🤝 Direkte Übergabe mit')}{' '}{lesson.buddyHandoverFirstName}
                              </span>
                            )}
                          </div>
                          <VehicleBadge
                            code={lesson.vehicleCode}
                            vehicleType={lesson.vehicleType}
                            secondaryCode={lesson.secondaryVehicleCode}
                            secondaryVehicleType={lesson.secondaryVehicleType}
                            transmission={lesson.transmission}
                            compact
                          />
                        </div>
                        {lesson.cancellationReason && (
                          <div className="mt-1.5 text-xs text-slate-600">
                            <strong>{tr('Grund:')}</strong> {lesson.cancellationReason}
                          </div>
                        )}
                        {lesson.status === 'cancelled_by_school' && (
                          <div className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                            {tr('Hinweis: Dieser Termin wurde fahrschulseitig abgesagt (kostenfrei – dein Fahrlehrer meldet sich ggf. für einen Ersatztermin).')}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {completedLessons.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                    {t('student.pastHeading')} ({completedLessons.length})
                  </h2>
                  {unsignedCompletedCount > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                      <Clock3 className="h-3 w-3" />
                      {unsignedCompletedCount} {tr('offen zur Bestätigung')}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" />
                      {tr('Alle Fahrten bestätigt')}</span>
                  )}
                </div>

                <div className="divide-y divide-slate-100 text-xs">
                  {completedLessons.slice(0, 40).map((l) => {
                    const sigStatus = l.signatureStatus ?? 'unsigned';
                    const isSigned =
                      sigStatus === 'signed_in_car' || sigStatus === 'confirmed_via_portal';
                    return (
                      <div
                        key={l.id}
                        className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {formatDateLocalized(l.date)} ·{' '}
                              <span className="ltr-content">
                                {l.startTime}–{l.endTime}
                              </span>{' '}
                              ({l.durationMin} {t('common.minShort')})
                              {l.instructorName ? ` · ${l.instructorName}` : ''}
                            </span>
                            <CategoryBadge category={l.category ?? 'regular'} compact />
                            {sigStatus === 'signed_in_car' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                                <CheckCircle2 className="h-3 w-3" />
                                {t('student.proofSigned')}
                              </span>
                            ) : sigStatus === 'confirmed_via_portal' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 ring-1 ring-sky-200">
                                <CheckCircle2 className="h-3 w-3" />
                                {t('student.proofSigned')}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                                <Clock3 className="h-3 w-3" />
                                {t('progress.b197Open')}
                              </span>
                            )}
                          </div>
                          {l.lessonTopic?.trim() && (
                            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800">
                              <BookOpen className="h-3 w-3 shrink-0 text-teal-700" />
                              <span>
                                {t('common.topic')}:{' '}
                                {translateLessonTopic(
                                  l.lessonTopic.trim(),
                                  language,
                                  l.lessonTopicI18nKey,
                                )}
                              </span>
                            </div>
                          )}
                          {isSigned && l.signedAt && (
                            <div className="text-[11px] text-slate-500">
                              {t('student.proofSigned')}:{' '}
                              {new Date(l.signedAt).toLocaleString(languageMeta.localeTag, {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <VehicleBadge
                            code={l.vehicleCode}
                            vehicleType={l.vehicleType}
                            secondaryCode={l.secondaryVehicleCode}
                            secondaryVehicleType={l.secondaryVehicleType}
                            transmission={l.transmission}
                            compact
                          />
                          {!isSigned && (
                            <button
                              type="button"
                              onClick={() => {
                                setPortalSignatureData(null);
                                setProofConfirmTarget(l);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                            >
                              <PenTool className="h-3.5 w-3.5" />
                              <span>{t('student.confirmProofButton')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {otherPastLessons.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  {tr('Weitere vergangene Termine (')}{otherPastLessons.length})
                </h2>
                <div className="mt-2 divide-y divide-slate-100 text-xs">
                  {otherPastLessons.slice(0, 25).map((l) => (
                    <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span>
                            {formatDateLocalized(l.date)} ·{' '}
                            <span className="ltr-content">
                              {l.startTime}–{l.endTime}
                            </span>
                            {l.instructorName ? ` · ${l.instructorName}` : ''}
                          </span>
                          <CategoryBadge category={l.category ?? 'regular'} compact />
                        </div>
                        {l.lessonTopic?.trim() && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-teal-800">
                            <BookOpen className="h-3 w-3 shrink-0 text-teal-700" />
                            <span>
                              {t('common.topic')}:{' '}
                              {translateLessonTopic(
                                l.lessonTopic.trim(),
                                language,
                                l.lessonTopicI18nKey,
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                      <VehicleBadge
                        code={l.vehicleCode}
                        vehicleType={l.vehicleType}
                        secondaryCode={l.secondaryVehicleCode}
                        secondaryVehicleType={l.secondaryVehicleType}
                        transmission={l.transmission}
                        compact
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <DateRangeExportPanel
              mode="student"
              studentLessons={lessons}
              studentProfile={profile}
            />
          </div>
        )}

        {tab === 'requests' && (
          <div className="space-y-5">
            <SectionCard
              tone="teal"
              icon={<Sparkles className="h-4.5 w-4.5" />}
              title={t('student.openSlotsHeading')}
              subtitle={tr('First-Come-First-Served')}
            >
              {studentOpenSlots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600">
                  {t('student.noOpenSlots')}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {studentOpenSlots.map((slot) => (
                    <div
                      key={slot.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/45 px-3.5 py-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">
                            {formatWeekdayShortLocalized(slot.slotDate)},{' '}
                            {formatDateLocalized(slot.slotDate)}
                          </span>
                          <span className="ltr-content rounded-lg bg-white px-2 py-0.5 font-mono font-semibold text-slate-800 ring-1 ring-slate-200">
                            {slot.startTime}–{slot.endTime} ({slot.durationMin} {t('common.minShort')})
                          </span>
                          <CategoryBadge category={slot.category} compact />
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {slot.instructorName ? `${t('common.instructor')}: ${slot.instructorName}` : ''}
                          {slot.vehicleLabel ? ` · ${t('common.vehicle')}: ${slot.vehicleLabel}` : ''}
                          {slot.pickupNote ? ` · ${slot.pickupNote}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={bookingOpenSlotId === slot.id}
                        onClick={() => void handleBookOpenSlot(slot)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
                      >
                        {bookingOpenSlotId === slot.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>{t('student.bookSlotBtn')}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            {profile?.cancellationPolicy?.allowStudentSlotRequests !== false && (
              <SectionCard
                tone="indigo"
                icon={<CalendarPlus className="h-4.5 w-4.5" />}
                title={t('student.requestHeading')}
                subtitle={t('student.requestNotesLabel')}
              >
                <form onSubmit={(e) => void handleCreateSlotRequest(e)} className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-slate-700">
                        {t('student.requestPreferredDate')}
                      </label>
                      <input
                        type="date"
                        required
                        min={todayIso()}
                        value={reqDate}
                        onChange={(e) => setReqDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700">
                        {t('student.requestWindowFrom')}
                      </label>
                      <input
                        type="time"
                        required
                        value={reqWindowStart}
                        onChange={(e) => setReqWindowStart(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700">
                        {t('student.requestWindowTo')}
                      </label>
                      <input
                        type="time"
                        required
                        value={reqWindowEnd}
                        onChange={(e) => setReqWindowEnd(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700">
                        {t('common.duration')}
                      </label>
                      <select
                        value={reqDurationMin}
                        onChange={(e) => setReqDurationMin(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                      >
                        <option value={45}>45 {t('common.minShort')} (1 {t('common.unitsShort')})</option>
                        <option value={90}>90 {t('common.minShort')} (2 {t('common.unitsShort')})</option>
                        <option value={135}>135 {t('common.minShort')} (3 {t('common.unitsShort')})</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700">
                        {t('common.category')}
                      </label>
                      <select
                        value={reqCategory}
                        onChange={(e) => setReqCategory(e.target.value as RideCategory)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                      >
                        {ALL_RIDE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {translateRideCategory(cat, language)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700">
                        {t('student.requestPickupLabel')}
                      </label>
                      <select
                        value={reqPickupType}
                        onChange={(e) =>
                          setReqPickupType(e.target.value as 'home' | 'branch' | 'custom')
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      >
                        <option value="home">{tr('Wohnadresse')}</option>
                        <option value="branch">{tr('Fahrschul-Filiale')}</option>
                        <option value="custom">{tr('Abweichende Adresse / Treffpunkt')}</option>
                      </select>
                    </div>
                    {reqPickupType === 'custom' && (
                      <div className="sm:col-span-2">
                        <label className="mb-1 block font-semibold text-slate-700">
                          {tr('Abholadresse')}</label>
                        <input
                          type="text"
                          required
                          value={reqPickupAddress}
                          onChange={(e) => setReqPickupAddress(e.target.value)}
                          placeholder={tr('Straße Hausnummer, PLZ Ort')}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                    )}
                    <div className={reqPickupType === 'custom' ? 'sm:col-span-3' : 'sm:col-span-2'}>
                      <label className="mb-1 block font-semibold text-slate-700">
                        {tr('Hinweis an deinen Fahrlehrer (optional)')}</label>
                      <input
                        type="text"
                        maxLength={400}
                        value={reqNote}
                        onChange={(e) => setReqNote(e.target.value)}
                        placeholder={tr('z. B. Gerne Einparken üben oder direkt ab Berufsschule')}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submittingSlotRequest}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-800 disabled:opacity-50"
                    >
                      {submittingSlotRequest ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      <span>{t('student.requestSubmitBtn')}</span>
                    </button>
                  </div>
                </form>

                {studentSlotRequests.length > 0 && (
                  <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {t('student.myRequestsHeading')} ({studentSlotRequests.length})
                    </h3>
                    {studentSlotRequests.map((sr) => (
                      <div
                        key={sr.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">
                              {formatWeekdayShortLocalized(sr.requestedDate)},{' '}
                              {formatDateLocalized(sr.requestedDate)}
                            </span>
                            <span className="ltr-content font-mono text-slate-700">
                              {sr.windowStart}–{sr.windowEnd} ({sr.preferredDurationMin}{' '}
                              {t('common.minShort')})
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                sr.status === 'pending'
                                  ? 'bg-amber-100 text-amber-900'
                                  : sr.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : sr.status === 'rejected'
                                      ? 'bg-rose-100 text-rose-900'
                                      : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {sr.status === 'pending'
                                ? t('student.requestStatusPending')
                                : sr.status === 'approved'
                                  ? t('student.requestStatusApproved')
                                  : sr.status === 'rejected'
                                    ? t('student.requestStatusRejected')
                                    : t('student.requestStatusWithdrawn')}
                            </span>
                          </div>
                          {sr.decisionNote && (
                            <p className="text-[11px] text-slate-600">
                              {sr.decisionNote}
                            </p>
                          )}
                        </div>
                        {sr.status === 'pending' && (
                          <button
                            type="button"
                            disabled={withdrawingRequestId === sr.id}
                            onClick={() => void handleWithdrawSlotRequest(sr.id)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>{t('student.withdrawRequestBtn')}</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            )}
          </div>
        )}

        {tab === 'availability' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
            <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/80 via-white to-amber-50/70 p-4 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {tr('Ferien oder Urlaub eintragen? Wähle direkt aus:')}</h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {tr('Damit keine Verwechslung passiert: Gib kurz an, ob du im Zeitraum nicht da bist oder ob du in den Ferien extra viel fahren möchtest.')}</p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setVacationFormOpen((v) => !v)}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-start transition-all ${
                    vacationFormOpen
                      ? 'border-rose-400 bg-rose-50/80 ring-2 ring-rose-200'
                      : 'border-rose-200 bg-white hover:bg-rose-50/50'
                  }`}
                >
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
                    <Plane className="h-4 w-4" />
                  </span>
                  <span>
                    <span className="block text-xs font-bold text-slate-900">
                      {tr('Ich bin verreist / nicht da (Sperrzeit eintragen)')}</span>
                    <span className="mt-0.5 block text-[11px] text-slate-600">
                      {tr('Blockiert den Zeitraum zuverlässig für deine Fahrstundenplanung.')}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setVacationFormOpen(false);
                    onTriggerIntensiveCreate();
                  }}
                  className="flex items-start gap-3 rounded-xl border border-amber-300 bg-white p-3 text-start transition-all hover:bg-amber-50/70"
                >
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                    <Flame className="h-4 w-4" />
                  </span>
                  <span>
                    <span className="block text-xs font-bold text-slate-900">
                      {tr('Ich habe frei / Ferien und möchte intensiv fahren')}</span>
                    <span className="mt-0.5 block text-[11px] text-slate-600">
                      {tr('Erhöht dein Wochenziel & nutzt ganztägige Vormittags-/Ferienzeiten.')}</span>
                  </span>
                </button>
              </div>

              {vacationFormOpen && (
                <div className="rounded-xl border border-rose-200 bg-white p-3.5 space-y-3">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                        {tr('Nicht da ab')}</label>
                      <input
                        type="date"
                        value={vacationStartDate}
                        onChange={(e) => setVacationStartDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                        {tr('Bis einschließlich')}</label>
                      <input
                        type="date"
                        value={vacationEndDate}
                        onChange={(e) => setVacationEndDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                        {tr('Grund (optional)')}</label>
                      <input
                        type="text"
                        value={vacationReason}
                        onChange={(e) => setVacationReason(e.target.value)}
                        maxLength={80}
                        placeholder={tr('z. B. Urlaub')}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setVacationFormOpen(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600"
                    >
                      {tr('Abbrechen')}</button>
                    <button
                      type="button"
                      disabled={savingVacation}
                      onClick={() => void handleSaveVacationExclusions()}
                      className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {savingVacation ? tr('Speichere…') : tr('Sperrzeit direkt speichern')}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <IntensivePeriodsManager
              mode="student"
              periods={profile?.intensivePeriods ?? []}
              savedLocations={profile?.savedLocations ?? []}
              externalOpenCreateSignal={openIntensiveSignal}
              onCreate={async (payload) => {
                const res = await apiCreateStudentIntensivePeriod(payload);
                setProfile((prev) =>
                  prev ? { ...prev, intensivePeriods: res.intensivePeriods } : prev,
                );
              }}
              onUpdate={async (periodId, payload) => {
                const res = await apiUpdateStudentIntensivePeriod(periodId, payload);
                setProfile((prev) =>
                  prev ? { ...prev, intensivePeriods: res.intensivePeriods } : prev,
                );
              }}
              onDelete={async (periodId) => {
                const res = await apiDeleteStudentIntensivePeriod(periodId);
                setProfile((prev) =>
                  prev ? { ...prev, intensivePeriods: res.intensivePeriods } : prev,
                );
              }}
            />

            <SavedLocationsManager
              locations={profile?.savedLocations ?? []}
              onCreate={async (payload) => {
                const res = await apiCreateStudentLocation(payload);
                setProfile((prev) =>
                  prev ? { ...prev, savedLocations: res.locations } : prev,
                );
                return {
                  location: res.location,
                  geocodingWarning: res.geocodingWarning,
                };
              }}
              onUpdate={async (id, payload) => {
                const res = await apiUpdateStudentLocation(id, payload);
                setProfile((prev) =>
                  prev ? { ...prev, savedLocations: res.locations } : prev,
                );
                return {
                  location: res.location,
                  geocodingWarning: res.geocodingWarning,
                };
              }}
              onDelete={async (id) => {
                const res = await apiDeleteStudentLocation(id);
                setProfile((prev) =>
                  prev ? { ...prev, savedLocations: res.locations } : prev,
                );
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {t('student.availabilityHeading')}
                </h2>
                <p className="text-xs text-slate-500">
                  {t('student.availabilityHint')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={profile?.allowStudentPreferredSlots === false}
                  onClick={() => addSlot('preferred')}
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{tr('+ Wunschzeit')}</span>
                </button>
                <button
                  type="button"
                  disabled={profile?.allowStudentPreferredSlots === false}
                  onClick={() => addSlot('weekly')}
                  className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tr('Wöchentlich')}</span>
                </button>
                <button
                  type="button"
                  disabled={profile?.allowStudentPreferredSlots === false}
                  onClick={() => addSlot('date')}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tr('Einzeldatum')}</span>
                </button>
                <button
                  type="button"
                  disabled={profile?.allowStudentPreferredSlots === false}
                  onClick={() => addSlot('exclusion')}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tr('Sperrzeit')}</span>
                </button>
              </div>
            </div>

            {profile?.allowStudentPreferredSlots === false && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">{tr('Zeitfenster schreibgeschützt')}</p>
                  <p>
                    {tr('Deine Fahrschule hat die Selbstpflege von Wunsch-Zeitfenstern und Verfügbarkeiten im Schüler-Portal deaktiviert. Bitte wende dich für Änderungen direkt an deinen Fahrlehrer.')}</p>
                </div>
              </div>
            )}

            {slotGeocodingWarning && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">{tr('Hinweis zur Adress-Verortung')}</p>
                  <p>{slotGeocodingWarning}</p>
                </div>
              </div>
            )}

            {profile?.allowStudentPreferredSlots !== false && (
              <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-sky-950">
                      {tr('1-Tap-Schnellauswahl für regelmäßige Wochenzeiten')}</div>
                    <div className="text-[11px] text-sky-800">
                      {tr('Zeitraum & Wochentage antippen und mit einem Klick hinzufügen.')}</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { key: 'morning', label: 'Vormittag (08–12)' },
                      { key: 'afternoon', label: 'Nachmittag (14–18)' },
                      { key: 'evening', label: 'Abend (17–20)' },
                      { key: 'fullday', label: 'Ganztägig (08–18)' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setQuickPresetKey(p.key)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        quickPresetKey === p.key
                          ? 'border-sky-700 bg-sky-700 text-white shadow-2xs'
                          : 'border-sky-200 bg-white text-sky-900 hover:bg-sky-100/60'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { dow: 1, label: 'Mo' },
                        { dow: 2, label: 'Di' },
                        { dow: 3, label: 'Mi' },
                        { dow: 4, label: 'Do' },
                        { dow: 5, label: 'Fr' },
                        { dow: 6, label: 'Sa' },
                      ] as const
                    ).map((d) => {
                      const active = quickDays.includes(d.dow);
                      return (
                        <button
                          key={d.dow}
                          type="button"
                          onClick={() =>
                            setQuickDays((prev) =>
                              prev.includes(d.dow)
                                ? prev.filter((x) => x !== d.dow)
                                : [...prev, d.dow].sort((a, b) => a - b),
                            )
                          }
                          className={`h-8 min-w-9 rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                            active
                              ? 'border-teal-700 bg-teal-700 text-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyQuickAvailability}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{tr('Zeitfenster hinzufügen')}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {slots.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
                  {tr('Noch keine Zeitfenster eingetragen (ohne Eintrag gilt: flexibel innerhalb der Arbeitszeiten deines Fahrlehrers).')}</p>
              ) : (
                slots.map((slot, idx) => {
                  const canEditSlots = profile?.allowStudentPreferredSlots !== false;
                  const effPrio = resolveAvailabilityPriority(slot);
                  const expired = isAvailabilitySlotExpired(slot, todayIso());
                  return (
                    <div
                      key={idx}
                      className={`rounded-xl border p-3.5 ${
                        effPrio === 'blocked'
                          ? 'border-rose-200 bg-rose-50/40'
                          : effPrio === 'preferred'
                            ? 'border-emerald-300 bg-emerald-50/45'
                            : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              effPrio === 'blocked'
                                ? 'bg-rose-100 text-rose-800'
                                : effPrio === 'preferred'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-800'
                            }`}
                          >
                            {effPrio === 'blocked'
                              ? t('student.priorityBlocked')
                              : effPrio === 'preferred'
                                ? t('student.priorityPreferred')
                                : t('student.priorityAvailable')}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              slot.specificDate
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-teal-100 text-teal-800'
                            }`}
                          >
                            {slot.specificDate ? tr('Konkretes Datum') : tr('Wöchentlich')}
                          </span>
                          {expired && slot.validUntil && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              {tr('Abgelaufen (')}{formatDateDe(slot.validUntil)})
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!canEditSlots}
                          onClick={() => removeSlot(idx)}
                          className="rounded-lg p-1 text-rose-600 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                          title={tr('Eintrag entfernen')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {slot.specificDate !== null ? (
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                              {tr('Datum')}</label>
                            <input
                              type="date"
                              disabled={!canEditSlots}
                              value={slot.specificDate}
                              onChange={(e) =>
                                updateSlot(idx, { specificDate: e.target.value, dayOfWeek: null })
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                              {tr('Wochentag')}</label>
                            <select
                              disabled={!canEditSlots}
                              value={slot.dayOfWeek ?? 1}
                              onChange={(e) =>
                                updateSlot(idx, {
                                  dayOfWeek: Number(e.target.value),
                                  specificDate: null,
                                })
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                            >
                              {DAY_OPTIONS.map((d) => (
                                <option key={d.num} value={d.num}>
                                  {tr(d.label)}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            {tr('Von')}</label>
                          <input
                            type="time"
                            disabled={!canEditSlots}
                            value={slot.startTime}
                            onChange={(e) => updateSlot(idx, { startTime: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            {tr('Bis')}</label>
                          <input
                            type="time"
                            disabled={!canEditSlots}
                            value={slot.endTime}
                            onChange={(e) => updateSlot(idx, { endTime: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                          />
                        </div>
                      </div>

                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            {tr('Priorität')}</label>
                          <select
                            disabled={!canEditSlots}
                            value={effPrio}
                            onChange={(e) => {
                              const nextPrio = e.target.value as AvailabilityPriority;
                              updateSlot(idx, {
                                priority: nextPrio,
                                isExclusion: nextPrio === 'blocked',
                              });
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                          >
                            <option value="preferred">{t('student.priorityPreferred')}</option>
                            <option value="available">{t('student.priorityAvailable')}</option>
                            <option value="blocked">{t('student.priorityBlocked')}</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            {tr('Gültig bis (optional)')}</label>
                          <input
                            type="date"
                            disabled={!canEditSlots}
                            value={slot.validUntil ?? ''}
                            onChange={(e) =>
                              updateSlot(idx, { validUntil: e.target.value || null })
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                          />
                        </div>
                      </div>

                      {effPrio !== 'blocked' && (
                        <fieldset
                          disabled={!canEditSlots}
                          className={`mt-2.5 ${!canEditSlots ? 'pointer-events-none opacity-65' : ''}`}
                        >
                          <AvailabilityLocationSelector
                            slot={slot}
                            onChange={(next) => updateSlot(idx, next)}
                            homeAddress={
                              profile ? formatSingleLineAddress(profile.homeAddress) : ''
                            }
                            savedLocations={profile?.savedLocations ?? []}
                            branches={profile?.schoolBranches ?? []}
                            specialLocations={profile?.schoolSpecialLocations ?? []}
                            compact
                          />
                        </fieldset>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingSlots || profile?.allowStudentPreferredSlots === false}
                onClick={() => void handleSaveSlots()}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>
                  {savingSlots ? t('common.saving') : t('student.saveAvailabilityBtn')}
                </span>
              </button>
            </div>
          </section>
        )}

        {tab === 'profile' && profile && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/60 via-white to-slate-50 p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {t('student.languageCardTitle')}
                  </h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
                    {t('student.languageCardHint')}
                  </p>
                </div>
                <LanguageSwitcher
                  showLabel
                  persistToServer={false}
                  selectClassName="border-slate-300"
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(Object.keys(SUPPORTED_LANGUAGE_META) as SupportedLanguage[]).map((code) => {
                  const meta = SUPPORTED_LANGUAGE_META[code];
                  const active = language === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      disabled={savingReminderPref}
                      onClick={async () => {
                        await setLanguage(code, { persistToServer: true });
                        await handleToggleStudentPrefField(
                          { preferredLanguage: code },
                          t('student.languageSavedToast', { label: meta.nativeLabel }),
                        );
                      }}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'border-teal-600 bg-teal-700 text-white shadow-2xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50'
                      }`}
                    >
                      {meta.nativeLabel}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="border-b border-slate-100 pb-3 text-base font-semibold text-slate-900">
                {tr('Ausbildungsprofil & Zuordnung')}</h2>
              <dl className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-3">
                  <dt className="text-slate-500">{tr('Fahrlehrer')}</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {profile.instructorName}
                  </dd>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <dt className="text-slate-500">{tr('Ausbildungsvariante')}</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {tr('Klasse')}{' '}{profile.licenseClass} · {profile.completedLessonsCount}{' '}
                    {tr('absolvierte Termine')}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <dt className="text-slate-500">{tr('Hinterlegte Wohnadresse')}</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {formatSingleLineAddress(profile.homeAddress) ||
                      'Keine Adresse hinterlegt'}
                  </dd>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <dt className="text-slate-500">{tr('Stammfiliale')}</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {profile.defaultBranch
                      ? `${profile.defaultBranch.name} (${formatSingleLineAddress(
                          profile.defaultBranch,
                        )})`
                      : tr('Keine Stammfiliale')}
                  </dd>
                </div>
              </dl>
              {profile.licenseClass === 'B197' && (
                <p className="mt-3 rounded-xl bg-teal-50 p-3 text-xs text-teal-800">
                  <strong>{tr('B197-Hinweis:')}</strong>{' '}
                  {
                    getB197PhaseInfo(
                      profile.completedCounts?.regular ?? profile.completedLessonsCount,
                      profile.b197SwitchAtLesson ?? profile.b197Rule.manualFromLesson,
                      profile.b197Rule.manualLessonCount,
                    ).label
                  }
                </p>
              )}
            </section>

            <CalendarFeedCard />

            <SectionCard
              tone="sky"
              icon={
                profile.reminderEmailsEnabled ? (
                  <BellRing className="h-4.5 w-4.5" />
                ) : (
                  <BellOff className="h-4.5 w-4.5" />
                )
              }
              title={t('student.remindersHeading')}
              subtitle={t('student.reminderEmails')}
            >
              <div className="space-y-2.5">
                <ToggleOptionCard
                  tone="sky"
                  checked={profile.reminderEmailsEnabled}
                  disabled={savingReminderPref}
                  onChange={(checked) =>
                    void handleToggleStudentPrefField(
                      { reminderEmailsEnabled: checked },
                      checked
                        ? t('student.reminderEmails')
                        : t('common.save'),
                    )
                  }
                  title={t('student.reminderEmails')}
                  description={tr('24h / 2h + .ics')}
                />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <ToggleOptionCard
                    tone="teal"
                    checked={profile.reminder24hEnabled ?? true}
                    disabled={savingReminderPref}
                    onChange={(checked) =>
                      void handleToggleStudentPrefField(
                        { reminder24hEnabled: checked },
                        t('student.reminder24h'),
                      )
                    }
                    title={t('student.reminder24h')}
                    description="24h"
                  />
                  <ToggleOptionCard
                    tone="teal"
                    checked={profile.reminder2hEnabled ?? false}
                    disabled={savingReminderPref}
                    onChange={(checked) =>
                      void handleToggleStudentPrefField(
                        { reminder2hEnabled: checked },
                        t('student.reminder2h'),
                      )
                    }
                    title={t('student.reminder2h')}
                    description="2h"
                  />
                </div>
                <ToggleOptionCard
                  tone="indigo"
                  checked={profile.reminderPushEnabled ?? true}
                  disabled={savingReminderPref}
                  onChange={(checked) =>
                    void handleToggleStudentPrefField(
                      { reminderPushEnabled: checked },
                      t('student.reminderPush'),
                    )
                  }
                  title={t('student.reminderPush')}
                  description={tr('Web-Push')}
                />
                {isWebPushSupported() && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/55 px-3 py-2.5 text-xs">
                    <div className="text-indigo-950">
                      <strong>{tr('Dieses Gerät:')}</strong>{' '}
                      {studentPushHasThisDevice
                        ? tr('Push-Benachrichtigungen sind auf diesem Gerät aktiv.')
                        : studentPushConfigured
                          ? `Noch nicht auf diesem Gerät aktiviert (${studentPushSubCount} Gerät(e) verknüpft).`
                          : 'Browser-Push bereit (abhängig von Server-Konfiguration).'}
                    </div>
                    <button
                      type="button"
                      disabled={togglingStudentDevicePush}
                      onClick={() => void handleToggleStudentDevicePush()}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                        studentPushHasThisDevice
                          ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          : 'bg-indigo-700 text-white hover:bg-indigo-800'
                      } disabled:opacity-50`}
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      <span>
                        {togglingStudentDevicePush
                          ? tr('Speichere…')
                          : studentPushHasThisDevice
                            ? 'Push auf diesem Gerät deaktivieren'
                            : 'Push auf diesem Gerät aktivieren'}
                      </span>
                    </button>
                  </div>
                )}
                {!profile.reminderEmailsEnabled && !(profile.reminderPushEnabled ?? true) && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                    {tr('Hinweis: Sowohl E-Mail- als auch Push-Erinnerungen sind aktuell deaktiviert – aktiviere mindestens einen Kanal, um 24h-/2h-Erinnerungen zu erhalten.')}</p>
                )}
                {!profile.instructorRemindersEnabled && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                    {tr('Hinweis: Dein Fahrlehrer hat globale Erinnerungen aktuell deaktiviert.')}</p>
                )}
                <ToggleOptionCard
                  tone="amber"
                  checked={profile.availabilityReminderOptIn !== false}
                  disabled={savingWeeklyAvailReminderPref}
                  onChange={(checked) => void handleToggleWeeklyAvailReminders(checked)}
                  title={
                    profile.availabilityReminderOptIn !== false
                      ? tr('Wöchentlicher Zeitfenster-Reminder aktiviert')
                      : tr('Wöchentlicher Zeitfenster-Reminder deaktiviert')
                  }
                  description={tr('Erinnert dich einmal wöchentlich nur dann per E-Mail, wenn du für die nächste Woche noch keine freien Zeitfenster hinterlegt hast (und dein Wochenkontingent noch nicht ausgebucht ist).')}
                />
              </div>
            </SectionCard>

            {messagingPrefs && (
              <SectionCard
                tone="indigo"
                icon={<MessageCircle className="h-4.5 w-4.5" />}
                title={t('messaging.studentCardTitle')}
                subtitle={t('messaging.studentCardSubtitle')}
              >
                <div className="space-y-4">
                  {!messagingPrefs.hasPhone && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      {t('messaging.noPhoneHint')}
                    </div>
                  )}

                  {messagingPrefs.phoneMasked && (
                    <div className="text-xs text-slate-600">
                      <strong>{tr('Tel:')}</strong> <code>{messagingPrefs.phoneMasked}</code>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(['whatsapp', 'sms'] as ExternalMessagingChannel[]).map((ch) => {
                      const status: MessagingOptInStatus =
                        ch === 'whatsapp'
                          ? messagingPrefs.whatsappOptInStatus
                          : messagingPrefs.smsOptInStatus;
                      const isBusyCh = busyOptInChannel === ch;
                      const label =
                        ch === 'whatsapp'
                          ? t('messaging.whatsappLabel')
                          : t('messaging.smsLabel');
                      const statusLabel =
                        status === 'confirmed'
                          ? t('messaging.statusConfirmed')
                          : status === 'pending_confirmation'
                            ? t('messaging.statusPending')
                            : status === 'opted_out'
                              ? t('messaging.statusOptedOut')
                              : t('messaging.statusNone');
                      const badgeCls =
                        status === 'confirmed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : status === 'pending_confirmation'
                            ? 'bg-amber-100 text-amber-900'
                            : status === 'opted_out'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-700';

                      return (
                        <div
                          key={ch}
                          className="flex flex-col justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">{label}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${badgeCls}`}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {(status === 'none' || status === 'opted_out') && (
                              <button
                                type="button"
                                disabled={!messagingPrefs.hasPhone || isBusyCh}
                                onClick={async () => {
                                  setBusyOptInChannel(ch);
                                  try {
                                    const res = await apiRequestStudentMessagingOptIn(ch);
                                    applyMessagingPrefsState(res.preferences);
                                    pushToast('success', t('messaging.optInRequestedToast'));
                                  } catch (err) {
                                    pushToast(
                                      'error',
                                      err instanceof Error
                                        ? err.message
                                        : 'Opt-In konnte nicht angefordert werden.',
                                    );
                                  } finally {
                                    setBusyOptInChannel(null);
                                  }
                                }}
                                className="rounded-lg bg-teal-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                              >
                                {isBusyCh ? '…' : t('messaging.requestOptInBtn')}
                              </button>
                            )}
                            {status === 'pending_confirmation' && (
                              <button
                                type="button"
                                disabled={isBusyCh}
                                onClick={async () => {
                                  setBusyOptInChannel(ch);
                                  try {
                                    const res = await apiConfirmStudentMessagingOptIn(ch);
                                    applyMessagingPrefsState(res.preferences);
                                    pushToast('success', t('messaging.optInConfirmedToast'));
                                  } catch (err) {
                                    pushToast(
                                      'error',
                                      err instanceof Error
                                        ? err.message
                                        : 'Bestätigung fehlgeschlagen.',
                                    );
                                  } finally {
                                    setBusyOptInChannel(null);
                                  }
                                }}
                                className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                {isBusyCh ? '…' : t('messaging.confirmOptInBtn')}
                              </button>
                            )}
                            {(status === 'confirmed' || status === 'pending_confirmation') && (
                              <button
                                type="button"
                                disabled={isBusyCh}
                                onClick={async () => {
                                  setBusyOptInChannel(ch);
                                  try {
                                    const res = await apiOptOutStudentMessaging(ch);
                                    applyMessagingPrefsState(res.preferences);
                                    pushToast('info', t('messaging.optedOutToast'));
                                  } catch (err) {
                                    pushToast(
                                      'error',
                                      err instanceof Error
                                        ? err.message
                                        : 'Abmeldung fehlgeschlagen.',
                                    );
                                  } finally {
                                    setBusyOptInChannel(null);
                                  }
                                }}
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                              >
                                {t('messaging.optOutStopBtn')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                    <div className="font-semibold text-slate-900">
                      {t('messaging.cascadeHeading')}
                    </div>
                    <p className="text-[11px] text-slate-500">{t('messaging.cascadeHint')}</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <select
                          value={cascadeDraft.join(',')}
                          onChange={(e) =>
                            setCascadeDraft(
                              e.target.value.split(',') as MessagingChannel[],
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="web_push,whatsapp,sms,email">
                            {`${t('messaging.webPushLabel')} → ${t('messaging.whatsappLabel')} → ${t('messaging.smsLabel')} → ${t('messaging.emailLabel')}`}
                          </option>
                          <option value="whatsapp,web_push,sms,email">
                            {`${t('messaging.whatsappLabel')} → ${t('messaging.webPushLabel')} → ${t('messaging.smsLabel')} → ${t('messaging.emailLabel')}`}
                          </option>
                          <option value="sms,web_push,whatsapp,email">
                            {`${t('messaging.smsLabel')} → ${t('messaging.webPushLabel')} → ${t('messaging.whatsappLabel')} → ${t('messaging.emailLabel')}`}
                          </option>
                          <option value="email,web_push,whatsapp,sms">
                            {`${t('messaging.emailLabel')} → ${t('messaging.webPushLabel')} → ${t('messaging.whatsappLabel')} → ${t('messaging.smsLabel')}`}
                          </option>
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] text-slate-600">
                          {t('messaging.fallbackMinutesLabel')}:
                        </label>
                        <select
                          value={cascadeFallbackMinDraft}
                          onChange={(e) =>
                            setCascadeFallbackMinDraft(Number(e.target.value))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value={15}>{tr('15 Min.')}</option>
                          <option value={30}>{tr('30 Min.')}</option>
                          <option value={45}>{tr('45 Min.')}</option>
                          <option value={60}>{tr('60 Min.')}</option>
                          <option value={90}>{tr('90 Min.')}</option>
                          <option value={120}>{tr('120 Min.')}</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingCascade}
                        onClick={async () => {
                          setSavingCascade(true);
                          try {
                            const res = await apiUpdateStudentMessagingPreferences({
                              notificationChannelCascade: cascadeDraft,
                              notificationCascadeFallbackMinutes: cascadeFallbackMinDraft,
                            });
                            applyMessagingPrefsState(res.preferences);
                            pushToast('success', t('messaging.cascadeSavedToast'));
                          } catch (err) {
                            pushToast(
                              'error',
                              err instanceof Error
                                ? err.message
                                : 'Kaskade konnte nicht gespeichert werden.',
                            );
                          } finally {
                            setSavingCascade(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                      >
                        {savingCascade ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        <span>{t('messaging.saveCascadeBtn')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </SectionCard>
            )}

            <SectionCard
              tone="teal"
              icon={<Radar className="h-4.5 w-4.5" />}
              title={tr('Spontan-Nachrücker-Liste')}
              subtitle={tr('Kurzfristige Lückenfüller-Anfragen bei Terminabsagen anderer Fahrschüler.')}
            >
              <ToggleOptionCard
                tone="teal"
                checked={profile.openForShortNotice !== false}
                disabled={savingShortNoticePref}
                onChange={(checked) => void handleToggleShortNotice(checked)}
                title={
                  profile.openForShortNotice !== false
                    ? tr('Spontan verfügbar (aktiviert)')
                    : tr('Keine Spontan-Anfragen')
                }
                description={tr('Erlaube deiner Fahrschule, dich bei kurzfristigen Terminabsagen für frei gewordene Fahrstunden anzufragen.')}
              />
              <div className="mt-2.5">
                <ToggleOptionCard
                  tone="sky"
                  checked={profile.allowRideBuddy !== false}
                  disabled={savingRideBuddyPref}
                  onChange={(checked) => void handleToggleRideBuddy(checked)}
                  title={
                    profile.allowRideBuddy !== false
                      ? tr('Ride-Buddy-Fahrgemeinschaft erlauben')
                      : tr('Ride-Buddy-Fahrgemeinschaft deaktiviert')
                  }
                  description={tr('Ermöglicht nahtlose 0-Minuten-Übergaben mit dir verknüpften Fahrschülern (aus Datenschutzgründen wird dabei ausschließlich der Vorname angezeigt).')}
                />
              </div>
            </SectionCard>

            <ChangePasswordCard />

            <StudentPrivacyExportCard />
          </div>
        )}

        {tab === 'help' && <HelpManualView />}
      </main>

      <LegalFooter />

      {(() => {
        const cancelEval = cancelTarget ? evaluateLessonCancel(cancelTarget) : null;
        const requiresFeeAck = Boolean(cancelEval?.isBillable);
        const deadlineText =
          cancelEval && !Number.isNaN(new Date(cancelEval.deadlineIso).getTime())
            ? new Date(cancelEval.deadlineIso).toLocaleString('de-DE', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : null;
        return (
          <Modal
            isOpen={Boolean(cancelTarget)}
            title={tr('Fahrstunde absagen?')}
            onClose={() => {
              setCancelTarget(null);
              setCancelReason('');
              setCancelFeeAck(false);
            }}
            maxWidthClass="max-w-md"
            footer={
              <>
                <button
                  type="button"
                  onClick={() => {
                    setCancelTarget(null);
                    setCancelReason('');
                    setCancelFeeAck(false);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {tr('Zurück')}</button>
                <button
                  type="button"
                  disabled={requiresFeeAck && !cancelFeeAck}
                  onClick={async () => {
                    if (!cancelTarget) return;
                    const target = cancelTarget;
                    const reasonText = cancelReason.trim();
                    const ack = requiresFeeAck ? cancelFeeAck : false;
                    setCancelTarget(null);
                    setCancelReason('');
                    setCancelFeeAck(false);
                    await handleStudentLessonStatus(target, 'cancelled', reasonText, ack);
                  }}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>{t('student.cancelConfirmBtn')}</span>
                </button>
              </>
            }
          >
            {cancelTarget && cancelEval && (
              <div className="space-y-3">
                <p className="text-sm text-slate-700">
                  {t('student.cancelModalTitle')}:{' '}
                  <strong>{formatDateLocalized(cancelTarget.date)}</strong> (
                  <span className="ltr-content">
                    {cancelTarget.startTime}–{cancelTarget.endTime}
                  </span>
                  )
                </p>

                <div
                  className={`rounded-xl border p-3 text-xs ${
                    cancelEval.isLateCancellation
                      ? 'border-rose-300 bg-rose-50 text-rose-950'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        cancelEval.isLateCancellation ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    />
                    <div className="space-y-1">
                      <div>
                        <strong>
                          {cancelEval.isLateCancellation
                            ? cancelEval.isBillable
                              ? 'Verspätete Absage (ggf. kostenpflichtig):'
                              : 'Kurzfristige Absage (Frist abgelaufen):'
                            : tr('Kostenfreie Absage möglich:')}
                        </strong>{' '}
                        {cancelEval.effectiveRuleLabel}
                        {deadlineText ? tr('· Fristende: {{v0}} Uhr', { v0: deadlineText }) : ''}.
                      </div>
                      {profile?.cancellationPolicy?.cancellationFeeNotice &&
                        cancelEval.isLateCancellation && (
                          <p className="text-[11px] leading-snug text-rose-900">
                            {profile.cancellationPolicy.cancellationFeeNotice}
                          </p>
                        )}
                      {profile?.schoolAutoSlotSwapEnabled && cancelEval.isLateCancellation && (
                        <p className="text-[11px] text-amber-900">
                          {tr('Wir fragen automatisch passende Nachrücker an')}{' '}{profile.schoolAutoSlotSwapWaiveFeeOnFill !== false
                            ? tr('– wird dein Termin übernommen, entfällt eine eventuelle Ausfallgebühr.')
                            : '.'}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {requiresFeeAck && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-rose-200 bg-white p-3 text-xs text-slate-800">
                    <input
                      type="checkbox"
                      checked={cancelFeeAck}
                      onChange={(e) => setCancelFeeAck(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>
                      {t('student.cancelModalBillableAck')}
                    </span>
                  </label>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {t('student.cancelReasonLabel')}
                  </label>
                  <textarea
                    rows={3}
                    maxLength={400}
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder={t('student.cancelReasonPlaceholder')}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </Modal>
        );
      })()}

      <Modal
        isOpen={Boolean(proofConfirmTarget)}
        title={tr('Absolvierte Fahrstunde bestätigen')}
        subtitle={
          proofConfirmTarget
            ? `${formatDateDe(proofConfirmTarget.date)} · ${proofConfirmTarget.startTime}–${proofConfirmTarget.endTime} Uhr (${proofConfirmTarget.durationMin} Min.)`
            : undefined
        }
        onClose={() => {
          setProofConfirmTarget(null);
          setPortalSignatureData(null);
        }}
        maxWidthClass="max-w-lg"
      >
        {proofConfirmTarget && (
          <form onSubmit={(e) => void handleConfirmLessonProof(e)} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CategoryBadge category={proofConfirmTarget.category ?? 'regular'} />
                <VehicleBadge
                  code={proofConfirmTarget.vehicleCode}
                  vehicleType={proofConfirmTarget.vehicleType}
                  secondaryCode={proofConfirmTarget.secondaryVehicleCode}
                  secondaryVehicleType={proofConfirmTarget.secondaryVehicleType}
                  transmission={proofConfirmTarget.transmission}
                  compact
                />
              </div>
              {proofConfirmTarget.instructorName && (
                <div className="text-slate-700">
                  {tr('Fahrlehrer:')}{' '}<strong>{proofConfirmTarget.instructorName}</strong>
                </div>
              )}
              <div className="text-slate-700">
                {tr('Thema:')}{' '}<strong>{proofConfirmTarget.lessonTopic?.trim() || '—'}</strong>
              </div>
            </div>

            <SignaturePadCanvas
              value={portalSignatureData}
              onChange={setPortalSignatureData}
              disabled={confirmingProof}
              heightClass="h-36"
              label={tr('Optionale Finger-Unterschrift (oder direkt per Klick bestätigen)')}
            />

            <p className="text-[11px] leading-snug text-slate-500">
              {tr('Mit deiner Bestätigung über dein persönliches Schüler-Portal gilt diese Ausbildungsfahrt für den digitalen Ausbildungsnachweis als quittiert.')}</p>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={confirmingProof}
                onClick={() => {
                  setProofConfirmTarget(null);
                  setPortalSignatureData(null);
                }}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                {tr('Abbrechen')}</button>
              <button
                type="submit"
                disabled={confirmingProof}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {confirmingProof ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>{tr('Jetzt verbindlich bestätigen')}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      <CalendarFeedModal
        isOpen={calendarFeedModalOpen}
        onClose={() => setCalendarFeedModalOpen(false)}
      />

      {profile && (
        <StudentOnboardingWizard
          isOpen={onboardingOpen}
          profile={profile}
          availabilities={slots}
          onClose={() => setOnboardingOpen(false)}
          onRefreshAll={loadData}
        />
      )}

      <nav
        aria-label={tr('Mobile Schüler-Navigation')}
        className="no-print fixed inset-x-0 bottom-0 z-[1020] flex items-center justify-around border-t border-slate-200 bg-white/95 px-1 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] backdrop-blur-md shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.12)] sm:hidden"
      >
        {(
          [
            {
              id: 'lessons' as const,
              label: t('student.tabRides'),
              icon: <CalendarDays className="h-5 w-5" />,
              badge: upcomingLessons.length > 0 ? upcomingLessons.length : undefined,
            },
            ...(profile?.cancellationPolicy?.allowStudentSlotRequests !== false ||
            studentOpenSlots.length > 0 ||
            studentSlotRequests.length > 0
              ? [
                  {
                    id: 'requests' as const,
                    label: t('student.tabBooking'),
                    icon: <CalendarPlus className="h-5 w-5" />,
                    badge:
                      studentOpenSlots.length +
                        studentSlotRequests.filter((r) => r.status === 'pending').length ||
                      undefined,
                  },
                ]
              : []),
            {
              id: 'availability' as const,
              label: t('student.tabAvailability'),
              icon: <Clock3 className="h-5 w-5" />,
              badge: undefined,
            },
            {
              id: 'profile' as const,
              label: t('student.tabProfile'),
              icon: <User className="h-5 w-5" />,
              badge: undefined,
            },
            {
              id: 'help' as const,
              label: t('nav.help'),
              icon: <BookOpen className="h-5 w-5" />,
              badge: undefined,
            },
          ] as const
        ).map((navItem) => {
          const isActive = tab === navItem.id;
          return (
            <button
              key={navItem.id}
              type="button"
              onClick={() => setTab(navItem.id)}
              className={`relative flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors ${
                isActive ? 'text-teal-700' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {navItem.icon}
              <span className="max-w-full truncate px-1">{navItem.label}</span>
              {navItem.badge !== undefined && navItem.badge > 0 && (
                <span className="absolute top-1 end-2 rounded-full bg-teal-600 px-1 text-[9px] font-bold text-white">
                  {navItem.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};

const StudentPrivacyExportCard: React.FC = () => {
  const { tr } = useI18n();
  const { logout } = useAuth();
  const { openLegalDocument, openConsentSettings } = useLegal();
  const { pushToast } = useToast();
  const [exporting, setExporting] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const data = await apiGetStudentDataExport();
      await exportTextToFile(
        `instructorroutepilot-meine-daten-${todayIso()}.json`,
        JSON.stringify(data, null, 2),
        'application/json;charset=utf-8',
      );
      pushToast('success', 'Deine DSGVO-Daten (JSON) wurden heruntergeladen.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Datenexport fehlgeschlagen.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div>
          <h2 className="border-b border-slate-100 pb-3 text-base font-semibold text-slate-900">
            {tr('Datenschutz & meine Daten (DSGVO)')}</h2>
          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            {tr('Gemäß Art. 15 / Art. 20 DSGVO kannst du deine gespeicherten Profildaten, Zeitfenster, Fahrstunden und Einwilligungsnachweise jederzeit maschinenlesbar als JSON-Datei herunterladen oder deine Konto-Löschung (AGB § 6 Abs. 2) selbst durchführen.')}</p>
          <div className="mt-3.5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? tr('Exportiere…') : tr('Meine Daten exportieren (JSON, Art. 20)')}
            </button>
            <button
              type="button"
              onClick={() => openLegalDocument('privacy')}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tr('Datenschutzerklärung')}</button>
            <button
              type="button"
              onClick={() => openLegalDocument('terms')}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tr('AGB')}</button>
            <button
              type="button"
              onClick={openConsentSettings}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tr('Cookie- / Speicher-Einstellungen')}</button>
          </div>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-rose-900">
                <ShieldAlert className="h-4 w-4 text-rose-700" />
                {tr('Mein Fahrschüler-Konto unwiderruflich löschen (Art. 17 DSGVO / AGB § 6)')}</h3>
              <p className="mt-1 text-xs text-rose-800">
                {tr('Löscht dein Schüler-Konto inklusive Zeitfenstern, Terminhistorie und Zugangsdaten dauerhaft.')}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDeletePassword('');
                setDeleteConfirmText('');
                setDeleteModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {tr('Konto endgültig löschen…')}</button>
          </div>
        </div>
      </section>

      <Modal
        isOpen={deleteModalOpen}
        title={tr('Fahrschüler-Konto unwiderruflich löschen')}
        subtitle={tr('Diese Aktion kann nicht rückgängig gemacht werden.')}
        onClose={() => setDeleteModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (deleteConfirmText.trim().toUpperCase() !== 'KONTO LÖSCHEN') {
              pushToast('error', 'Bitte exakt „KONTO LÖSCHEN“ zur Bestätigung eingeben.');
              return;
            }
            setDeleting(true);
            try {
              const res = await apiDeleteStudentAccount(deletePassword, deleteConfirmText);
              pushToast('info', res.message);
              setDeleteModalOpen(false);
              logout();
            } catch (err) {
              pushToast(
                'error',
                err instanceof Error ? err.message : 'Kontolöschung fehlgeschlagen.',
              );
            } finally {
              setDeleting(false);
            }
          }}
          className="space-y-4"
        >
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-900">
            {tr('Dein Portalzugang, deine Wunschzeiten und alle zugeordneten Termin-Einträge werden endgültig gelöscht. Lade bei Bedarf vorher oben deinen JSON-Datenexport herunter.')}</p>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Aktuelles Passwort *')}</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Zur Bestätigung eingeben:')}{' '}<code>KONTO LÖSCHEN</code> *
            </label>
            <input
              type="text"
              required
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="KONTO LÖSCHEN"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeleteModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              {tr('Abbrechen')}</button>
            <button
              type="submit"
              disabled={deleting}
              className="rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              {deleting ? tr('Lösche Konto…') : tr('Endgültig löschen')}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
};
