import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CarFront,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  GraduationCap,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Moon,
  Radar,
  RefreshCw,
  Send,
  Star,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  formatDateDe,
  formatWeekdayShortDe,
  minutesToTime,
  timeToMinutes,
} from '../../domain/dateUtils';
import { formatExamCountdownLabel } from '../../domain/examCountdown';
import { getDefaultLessonTopicForCategory } from '../../domain/lessonTopics';
import {
  ALL_RIDE_CATEGORIES,
  RIDE_CATEGORY_LABELS,
} from '../../domain/trainingRules';
import {
  apiBroadcastGapFillerOffers,
  apiGetInstructorSwapOffers,
} from '../../services/apiClient';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  GapFillerCandidateDto,
  GapFillerRequestDto,
  GapFillerSearchResponseDto,
  MessagingChannel,
  PlannableRideCategory,
  RideCategory,
  SlotSwapOfferDto,
} from '../../types/api';
import { VehicleBadge } from '../common/VehicleBadge';
import { useI18n } from '../../store/I18nContext';

interface GapFillerDrawerProps {
  isOpen: boolean;
  initialRequest: GapFillerRequestDto | null;
  onClose: () => void;
  onBookedSuccess?: () => void;
}

export const GapFillerDrawer: React.FC<GapFillerDrawerProps> = ({
  isOpen,
  initialRequest,
  onClose,
  onBookedSuccess,
}) => {
  const { tr } = useI18n();
  const {
    workspace,
    searchGapFillers,
    sendShortNoticeOfferEmail,
    createLesson,
  } = useInstructor();
  const { pushToast } = useToast();

  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [vehicleId, setVehicleId] = useState<string>('');
  const [secondaryVehicleId, setSecondaryVehicleId] = useState<string | null>(null);
  const [cancelledRideId, setCancelledRideId] = useState<string | null>(null);
  const [excludedStudentId, setExcludedStudentId] = useState<string | null>(null);
  const [allowVehicleSwitch, setAllowVehicleSwitch] = useState(false);
  const [maxDetourMinutes, setMaxDetourMinutes] = useState(15);
  const [includeWithoutAvailability, setIncludeWithoutAvailability] = useState(false);
  const [includeOptedOut, setIncludeOptedOut] = useState(false);
  const [onlyIntensiveFilter, setOnlyIntensiveFilter] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GapFillerSearchResponseDto | null>(null);
  const [showFarther, setShowFarther] = useState(false);

  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, RideCategory>>({});
  const [topicOverrides, setTopicOverrides] = useState<Record<string, string>>({});
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null);
  const [emailedStudentIds, setEmailedStudentIds] = useState<Set<string>>(() => new Set());
  const [bookingStudentId, setBookingStudentId] = useState<string | null>(null);
  const [autoSwapOffers, setAutoSwapOffers] = useState<SlotSwapOfferDto[]>([]);
  const [selectedBroadcastIds, setSelectedBroadcastIds] = useState<Set<string>>(() => new Set());
  const [broadcastSendEmailFallback, setBroadcastSendEmailFallback] = useState(true);
  const [broadcastingOffers, setBroadcastingOffers] = useState(false);
  const [broadcastResultsByStudentId, setBroadcastResultsByStudentId] = useState<
    Record<string, { deliveredChannels: MessagingChannel[] }>
  >({});

  useEffect(() => {
    if (!isOpen || !initialRequest) return;
    setDate(initialRequest.date);
    setStartTime(initialRequest.startTime);
    setEndTime(initialRequest.endTime);
    setVehicleId(initialRequest.vehicleId ?? '');
    setSecondaryVehicleId(initialRequest.secondaryVehicleId ?? null);
    setCancelledRideId(initialRequest.cancelledRideId ?? null);
    setExcludedStudentId(initialRequest.excludedStudentId ?? null);
    setAllowVehicleSwitch(Boolean(initialRequest.allowVehicleSwitch));
    setMaxDetourMinutes(initialRequest.maxDetourMinutes ?? 15);
    setIncludeWithoutAvailability(Boolean(initialRequest.includeWithoutAvailability));
    setIncludeOptedOut(Boolean(initialRequest.includeOptedOut));
    setShowFarther(false);
    setEmailedStudentIds(new Set());
    setCategoryOverrides({});
    setTopicOverrides({});
    setError(null);
    setAutoSwapOffers([]);
    if (initialRequest.cancelledRideId) {
      void apiGetInstructorSwapOffers(initialRequest.cancelledRideId)
        .then((res) => setAutoSwapOffers(res.offers ?? []))
        .catch(() => {});
    }
  }, [isOpen, initialRequest]);

  useEffect(() => {
    if (!isOpen || !date || !startTime || !endTime || endTime <= startTime) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const reqPayload: GapFillerRequestDto = {
      cancelledRideId,
      date,
      startTime,
      endTime,
      vehicleId: vehicleId || null,
      secondaryVehicleId: vehicleId ? secondaryVehicleId : null,
      allowVehicleSwitch,
      maxDetourMinutes,
      includeWithoutAvailability,
      includeOptedOut,
      excludedStudentId,
      ...(initialRequest?.anchorBefore && date === initialRequest.date && startTime === initialRequest.startTime
        ? { anchorBefore: initialRequest.anchorBefore }
        : {}),
      ...(initialRequest?.anchorAfter && date === initialRequest.date && endTime === initialRequest.endTime
        ? { anchorAfter: initialRequest.anchorAfter }
        : {}),
    };

    searchGapFillers(reqPayload)
      .then((res) => {
        if (cancelled) return;
        setResult(res);
        setSelectedBroadcastIds(new Set(res.candidates.slice(0, 5).map((c) => c.studentId)));
        setBroadcastResultsByStudentId({});
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Nachrücker-Suche fehlgeschlagen.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    date,
    startTime,
    endTime,
    vehicleId,
    secondaryVehicleId,
    allowVehicleSwitch,
    maxDetourMinutes,
    includeWithoutAvailability,
    includeOptedOut,
    cancelledRideId,
    excludedStudentId,
    initialRequest,
    searchGapFillers,
  ]);

  if (!isOpen || !workspace) return null;

  const getCandidateCategory = (c: GapFillerCandidateDto): RideCategory =>
    categoryOverrides[c.studentId] ?? c.suggestedCategory ?? 'regular';

  const getCandidateTopic = (c: GapFillerCandidateDto): string => {
    if (topicOverrides[c.studentId] !== undefined) {
      return topicOverrides[c.studentId];
    }
    return (
      getDefaultLessonTopicForCategory(getCandidateCategory(c), c.licenseClass) ??
      c.suggestedTopic ??
      ''
    );
  };

  const handleToggleBroadcastStudent = (studentId: string) => {
    setSelectedBroadcastIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        if (next.size >= 5) {
          pushToast('warning', 'Maximal 5 Nachrücker gleichzeitig für die Blitzanfrage auswählbar.');
          return prev;
        }
        next.add(studentId);
      }
      return next;
    });
  };

  const handleBroadcastSelectedOffers = async (visibleCandidates: GapFillerCandidateDto[]) => {
    if (!result) return;
    const chosen = visibleCandidates
      .filter((c) => selectedBroadcastIds.has(c.studentId))
      .slice(0, 5);
    if (chosen.length === 0) {
      pushToast('warning', 'Bitte mindestens einen Nachrücker-Kandidaten auswählen.');
      return;
    }

    const first = chosen[0];
    const rawCat = getCandidateCategory(first);
    const plannableCat: PlannableRideCategory =
      rawCat === 'practical_exam' ? 'regular' : rawCat;
    const topic = getCandidateTopic(first).trim() || null;

    setBroadcastingOffers(true);
    try {
      const res = await apiBroadcastGapFillerOffers({
        studentIds: chosen.map((c) => c.studentId),
        date: result.slot.date,
        startTime: result.slot.startTime,
        endTime: result.slot.endTime,
        vehicleId: first.vehicleMatch.vehicleId,
        secondaryVehicleId: first.vehicleMatch.secondaryVehicleId,
        category: plannableCat,
        lessonTopic: topic,
        filledCancelledRideId: result.slot.cancelledRideId,
        sendEmailFallback: broadcastSendEmailFallback,
      });
      const resultMap: Record<string, { deliveredChannels: MessagingChannel[] }> = {};
      const nextEmailed = new Set(emailedStudentIds);
      for (const item of res.results) {
        resultMap[item.studentId] = { deliveredChannels: item.deliveredChannels };
        if (item.deliveredChannels.includes('email')) {
          nextEmailed.add(item.studentId);
        }
      }
      setBroadcastResultsByStudentId((prev) => ({ ...prev, ...resultMap }));
      setEmailedStudentIds(nextEmailed);
      pushToast(
        'success',
        tr('Einmal-Buchungslink gleichzeitig an {{v0}} von {{v1}} Nachrücker(n) gesendet (First-Come, First-Served).', { v0: res.dispatchedCount, v1: res.totalRequested }),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Multi-Channel-Nachrückeranfrage fehlgeschlagen.',
      );
    } finally {
      setBroadcastingOffers(false);
    }
  };

  const handleCopyMessenger = async (c: GapFillerCandidateDto) => {
    try {
      await navigator.clipboard?.writeText(c.messengerText);
      pushToast('success', tr('Nachricht für {{v0}} in die Zwischenablage kopiert.', { v0: c.fullName }));
    } catch {
      pushToast('warning', 'Zwischenablage nicht verfügbar.');
    }
  };

  const handleSendOfferEmail = async (c: GapFillerCandidateDto) => {
    if (!result) return;
    setSendingEmailId(c.studentId);
    try {
      const cat = getCandidateCategory(c);
      const topic = getCandidateTopic(c).trim() || null;
      const res = await sendShortNoticeOfferEmail({
        studentId: c.studentId,
        date: result.slot.date,
        startTime: result.slot.startTime,
        endTime: result.slot.endTime,
        vehicleId: c.vehicleMatch.vehicleId,
        secondaryVehicleId: c.vehicleMatch.secondaryVehicleId,
        category: cat,
        lessonTopic: topic,
        pickupType: c.pickupType === 'custom' ? 'custom' : 'home',
        pickupLabel: c.pickupLabel,
        pickupAddress: c.pickupAddress,
        pickupLat: c.pickupLat,
        pickupLng: c.pickupLng,
        filledCancelledRideId: result.slot.cancelledRideId,
      });
      setEmailedStudentIds((prev) => new Set(prev).add(c.studentId));
      pushToast('success', tr('Spontan-Anfrage per E-Mail an {{v0}} gesendet.', { v0: res.sentTo }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'E-Mail-Anfrage konnte nicht gesendet werden.',
      );
    } finally {
      setSendingEmailId((cur) => (cur === c.studentId ? null : cur));
    }
  };

  const handleBookCandidate = async (c: GapFillerCandidateDto) => {
    if (!result) return;
    setBookingStudentId(c.studentId);
    try {
      const cat = getCandidateCategory(c);
      const topic = getCandidateTopic(c).trim() || null;
      const stuObj = workspace.students.find((s) => s.id === c.studentId);
      const defaultBranch =
        (stuObj?.defaultBranchId
          ? workspace.branches.find((b) => b.id === stuObj.defaultBranchId)
          : undefined) ??
        workspace.branches.find((b) => b.isDefaultStart && b.isActive) ??
        workspace.branches[0];

      const { notificationsQueued } = await createLesson({
        studentId: c.studentId,
        branchId: defaultBranch?.id ?? null,
        vehicleId: c.vehicleMatch.vehicleId,
        secondaryVehicleId: c.vehicleMatch.secondaryVehicleId,
        transmission: c.vehicleMatch.transmission,
        category: cat,
        date: result.slot.date,
        startTime: result.slot.startTime,
        endTime: result.slot.endTime,
        pickupType: c.pickupType === 'custom' ? 'custom' : 'home',
        pickupLabel: c.pickupLabel,
        pickupAddress: c.pickupAddress,
        pickupLat: c.pickupLat,
        pickupLng: c.pickupLng,
        dropoffType: c.pickupType,
        dropoffLabel: c.pickupLabel,
        dropoffAddress: c.pickupAddress,
        dropoffLat: c.pickupLat,
        dropoffLng: c.pickupLng,
        estimatedDeadheadMin: c.detourBeforeMin,
        estimatedDeadheadKm: 0,
        status: 'confirmed',
        lessonTopic: topic,
        aiNote: `Nachrücker (${c.detourSummaryLabel})`,
        source: 'manual',
        sendCreationEmail:
          c.accountStatus === 'active' && Boolean(c.email?.trim()),
        filledCancelledRideId: result.slot.cancelledRideId,
      });

      pushToast(
        'success',
        `${c.fullName} am ${formatDateDe(result.slot.date)} (${result.slot.startTime}–${result.slot.endTime}) eingebucht.${
          notificationsQueued > 0 ? ' Terminbestätigung wird versendet.' : ''
        }`,
      );
      onBookedSuccess?.();
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Termin konnte nicht eingebucht werden.',
      );
    } finally {
      setBookingStudentId((cur) => (cur === c.studentId ? null : cur));
    }
  };

  const fahrlgStatus = result?.fahrlgStatus ?? null;
  const fahrlgHardBlocked = Boolean(
    fahrlgStatus?.exceedsDailyLimit && fahrlgStatus.enforcementMode === 'strict_block',
  );
  const timeBlockConflict = result?.timeBlockConflict ?? null;
  const slotHardBlocked =
    Boolean(result?.slot.slotAlreadyOccupied) || Boolean(timeBlockConflict);
  const canShortenForFahrlg =
    fahrlgHardBlocked &&
    Boolean(fahrlgStatus && fahrlgStatus.remainingMinutesBeforeSlot >= 45 && startTime);
  const handleShortenSlotToFahrlgLimit = () => {
    if (!fahrlgStatus || !startTime) return;
    const avail = Math.max(45, Math.floor(fahrlgStatus.remainingMinutesBeforeSlot / 15) * 15);
    const nextEnd = minutesToTime(Math.min(23 * 60 + 55, timeToMinutes(startTime) + avail));
    setEndTime(nextEnd);
    pushToast(
      'info',
      tr('Slot-Ende auf {{v0}} Uhr verkürzt ({{v1}} Min. innerhalb FahrlG-Limit).', { v0: nextEnd, v1: avail }),
    );
  };

  const renderCandidateCard = (c: GapFillerCandidateDto, isFarther = false) => {
    const chosenCat = getCandidateCategory(c);
    const chosenTopic = getCandidateTopic(c);
    const isBooking = bookingStudentId === c.studentId;
    const isSendingMail = sendingEmailId === c.studentId;
    const emailAlreadySent = emailedStudentIds.has(c.studentId);
    const broadcastItem = broadcastResultsByStudentId[c.studentId];
    const isSelectedForBroadcast = selectedBroadcastIds.has(c.studentId);
    const canSendMail = c.accountStatus === 'active' && Boolean(c.email?.trim());
    const waUrl = c.whatsappPhone
      ? `https://wa.me/${c.whatsappPhone}?text=${encodeURIComponent(c.messengerText)}`
      : null;

    return (
      <div
        key={c.studentId}
        className={`space-y-2.5 rounded-2xl border p-3.5 transition-all ${
          isFarther
            ? 'border-slate-200 bg-slate-50/75'
            : c.examCountdown?.readinessStatus === 'critical_bottleneck'
              ? 'border-rose-300 bg-rose-50/25 shadow-xs'
              : c.examCountdown?.readinessStatus === 'tight'
                ? 'border-amber-300 bg-amber-50/20 shadow-xs'
                : 'border-slate-200 bg-white shadow-xs'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {!isFarther && (
                <input
                  type="checkbox"
                  checked={isSelectedForBroadcast}
                  onChange={() => handleToggleBroadcastStudent(c.studentId)}
                  aria-label={`Nachrücker ${c.fullName} für Multi-Channel-Anfrage auswählen`}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
              )}
              <span className="text-sm font-bold text-slate-900">{c.fullName}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                {tr('Klasse')}{' '}{c.licenseClass}
              </span>
              {c.isFavorite ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900">
                  <Star className="h-3 w-3 fill-amber-500 text-amber-600" />
                  {tr('Favorit')}</span>
              ) : c.isPrimaryInstructor ? (
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10.5px] font-semibold text-teal-800">
                  {tr('Stammschüler')}</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-800">
                  <Users className="h-3 w-3" />
                  {tr('Vertretung (')}{c.primaryInstructorName || 'Kollege'})
                </span>
              )}
              {c.availabilityMatch === 'no_slot_fallback' && (
                <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900">
                  {tr('Ohne Zeitfenster (Rücksprache)')}</span>
              )}
              {!c.openForShortNotice && (
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10.5px] font-semibold text-slate-700">
                  {tr('Opt-Out')}</span>
              )}
              {c.isIntensiveActive && (
                <span
                  title={tr('Intensiv-/Ferien-Zeitraum{{v0}}{{v1}}', { v0: c.intensivePeriodTitle ? `: ${c.intensivePeriodTitle}` : '', v1: c.intensiveUnitsPerWeek ? ` (${c.intensiveUnitsPerWeek} Std./Wo.)` : '' })}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-amber-900 ring-1 ring-amber-300"
                >
                  <Flame className="h-3 w-3 text-amber-600" />
                  {tr('Intensiv / Ferien')}</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1 font-medium text-teal-800">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                {c.detourSummaryLabel}
              </span>
              {(c.trafficDelayBeforeMin ?? 0) + (c.trafficDelayAfterMin ?? 0) > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                  +{(c.trafficDelayBeforeMin ?? 0) + (c.trafficDelayAfterMin ?? 0)} {tr('Min. Stau (')}{' '}{c.trafficWindowLabel || 'Stoßzeit'})
                </span>
              )}
              <span className="text-slate-400">·</span>
              <span>
                {tr('Abholung:')}{' '}<strong className="text-slate-700">{c.pickupAddress || c.pickupLabel}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
            <span
              title={`Prüfung: +${c.scoreBreakdown.examBoost}, Favorit/Stamm: +${c.scoreBreakdown.favoriteOrOwnBoost}, Nähe: +${c.scoreBreakdown.proximityBoost}, Wochen-Soll: +${c.scoreBreakdown.weeklyDeficitBoost}, Nacht: +${c.scoreBreakdown.nightDarknessBoost}, Abzug: -${c.scoreBreakdown.penalties}`}
              className="rounded-full bg-slate-900 px-2.5 py-0.5 font-mono text-[11px] font-bold text-white"
            >
              {tr('Score')}{' '}{c.score}
            </span>
            <VehicleBadge
              code={c.vehicleMatch.vehicleCode}
              vehicleType={c.vehicleMatch.vehicleType}
              secondaryCode={c.vehicleMatch.secondaryVehicleCode}
              secondaryVehicleType={c.vehicleMatch.secondaryVehicleType}
              transmission={c.vehicleMatch.transmission}
              compact
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {c.examCountdown && (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${
                c.examCountdown.readinessStatus === 'critical_bottleneck'
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : c.examCountdown.readinessStatus === 'tight'
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <GraduationCap className="h-3 w-3" />
              {tr('Prüfung')}{' '}{formatExamCountdownLabel(c.examCountdown.daysUntilExam)} {tr('· Soll:')}{' '}
              {c.examCountdown.requiredUnitsPerWeek.toFixed(1).replace('.', ',')} {tr('Std./Wo.')}</span>
          )}
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
            {tr('Woche:')}{' '}{c.plannedUnitsThisWeek}/{c.desiredLessonsPerWeek} {tr('Std.')}{' '}{c.weeklyDeficitUnits > 0 ? tr('(Defizit {{v0}})', { v0: c.weeklyDeficitUnits }) : ''}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
            {tr('Offen: ÜL')}{' '}{c.remainingUnitsSummary.openOverland} {tr('· AB')}{' '}
            {c.remainingUnitsSummary.openHighway} · N {c.remainingUnitsSummary.openNight} {tr('· Übung')}{' '}{c.remainingUnitsSummary.estimatedRemainingRegular}
          </span>
          {c.scoreBreakdown.nightDarknessBoost > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-900">
              <Moon className="h-3 w-3" />
              {tr('Nachtfahrt möglich')}</span>
          )}
          {c.vehicleMatch.requiresVehicleSwitch && (
            <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">
              {c.vehicleMatch.reason}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-100 bg-slate-50/90 p-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[10.5px] font-semibold text-slate-500">
              {tr('Kategorie für Einbuchung')}</label>
            <select
              value={chosenCat}
              onChange={(e) => {
                const nextCat = e.target.value as RideCategory;
                setCategoryOverrides((p) => ({ ...p, [c.studentId]: nextCat }));
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {ALL_RIDE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {tr(RIDE_CATEGORY_LABELS[cat])}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10.5px] font-semibold text-slate-500">
              {tr('Thema der Fahrstunde (optional)')}</label>
            <input
              type="text"
              maxLength={250}
              value={chosenTopic}
              onChange={(e) =>
                setTopicOverrides((p) => ({ ...p, [c.studentId]: e.target.value }))
              }
              placeholder={tr('z. B. Überlandfahrt oder Grundfahraufgaben')}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>{tr('WhatsApp öffnen')}</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => void handleCopyMessenger(c)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{tr('Messenger-Text kopieren')}</span>
          </button>
          <button
            type="button"
            disabled={!canSendMail || isSendingMail || slotHardBlocked || fahrlgHardBlocked}
            title={
              timeBlockConflict
                ? tr('Blockiert durch Zeitblock „{{v0}}“ ({{v1}}–{{v2}})', { v0: timeBlockConflict.title, v1: timeBlockConflict.effectiveStartTime, v2: timeBlockConflict.effectiveEndTime })
                : fahrlgHardBlocked
                  ? 'Tageslimit (§ 28 FahrlG) erreicht – bitte zuerst Slot verkürzen oder strict_block prüfen'
                  : !c.email?.trim()
                    ? 'Keine E-Mail-Adresse hinterlegt'
                    : c.accountStatus !== 'active'
                      ? 'Schülerkonto noch nicht aktiviert – bitte WhatsApp/Messenger verwenden'
                      : 'Spontan-Anfrage per E-Mail über Warteschlange senden'
            }
            onClick={() => void handleSendOfferEmail(c)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSendingMail ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : emailAlreadySent ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
            ) : (
              <Mail className="h-3.5 w-3.5" />
            )}
            <span>{emailAlreadySent ? tr('Angefragt ✓') : tr('Per E-Mail anfragen')}</span>
          </button>
          {broadcastItem && broadcastItem.deliveredChannels.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-900">
              <CheckCircle2 className="h-3 w-3" />
              {broadcastItem.deliveredChannels.join(' + ')}
            </span>
          )}
          <button
            type="button"
            disabled={isBooking || slotHardBlocked || fahrlgHardBlocked}
            title={
              timeBlockConflict
                ? tr('Blockiert durch Zeitblock „{{v0}}“ ({{v1}}–{{v2}})', { v0: timeBlockConflict.title, v1: timeBlockConflict.effectiveStartTime, v2: timeBlockConflict.effectiveEndTime })
                : fahrlgHardBlocked
                  ? 'Tageslimit (§ 28 FahrlG) erreicht – Einbuchung gesperrt'
                  : undefined
            }
            onClick={() => void handleBookCandidate(c)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isBooking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <UserPlus className="h-3.5 w-3.5" />
            )}
            <span>{tr('Direkt einbuchen')}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-3xl flex-col bg-slate-50 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-teal-700 text-white">
              <Radar className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  {tr('Lückenfüller- & Spontan-Nachrücker-Radar')}</h2>
                {result && (
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-teal-800">
                    {result.computedInMs} ms
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600">
                {date ? `${formatWeekdayShortDe(date)}, ${formatDateDe(date)}` : ''} · {startTime}–
                {endTime} {tr('Uhr')}{' '}{result?.slot.cancelledStudentName
                  ? tr('(Absage: {{v0}})', { v0: result.slot.cancelledStudentName })
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            aria-label={tr('Radar schließen')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Parameter Controls */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="col-span-2 sm:col-span-1">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Datum')}</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Von')}</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Bis')}</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Fahrzeug im Slot')}</label>
                <select
                  value={vehicleId}
                  onChange={(e) => {
                    setVehicleId(e.target.value);
                    setSecondaryVehicleId(null);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">{tr('Fuhrpark flexibel')}</option>
                  {workspace.vehicles
                    .filter((v) => v.isActive)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.code} ({v.label})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Max. Umweg')}</label>
                <select
                  value={maxDetourMinutes}
                  onChange={(e) => setMaxDetourMinutes(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value={10}>{tr('bis 10 Min.')}</option>
                  <option value={15}>{tr('bis 15 Min. (Standard)')}</option>
                  <option value={20}>{tr('bis 20 Min.')}</option>
                  <option value={30}>{tr('bis 30 Min.')}</option>
                  <option value={45}>{tr('bis 45 Min.')}</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-2.5 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeWithoutAvailability}
                  onChange={(e) => setIncludeWithoutAvailability(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>
                  {tr('Auch Schüler ohne hinterlegtes Zeitfenster anzeigen (nur nach Rücksprache)')}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowVehicleSwitch}
                  onChange={(e) => setAllowVehicleSwitch(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>{tr('Fahrzeugwechsel über Filiale erlauben')}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeOptedOut}
                  onChange={(e) => setIncludeOptedOut(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>{tr('Auch Opt-Out-Schüler')}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={onlyIntensiveFilter}
                  onChange={(e) => setOnlyIntensiveFilter(e.target.checked)}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span className="inline-flex items-center gap-1 font-medium text-amber-900">
                  <Flame className="h-3.5 w-3.5 text-amber-600" />
                  {tr('Nur Intensiv-/Ferienschüler')}</span>
              </label>
            </div>
          </div>

          {/* Slot Anchors & Status */}
          {result && (
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3 text-slate-700">
                  <span>
                    <strong>{tr('Vorher:')}</strong> {result.slot.anchorBefore.label}
                    {result.slot.availableMinutesBefore !== null
                      ? tr('({{v0}} Min. Pause)', { v0: result.slot.availableMinutesBefore })
                      : ''}
                  </span>
                  <span className="text-slate-300">→</span>
                  <span>
                    <strong>{tr('Nachher:')}</strong> {result.slot.anchorAfter.label}
                    {result.slot.availableMinutesAfter !== null
                      ? tr('({{v0}} Min. Pause)', { v0: result.slot.availableMinutesAfter })
                      : ''}
                  </span>
                </div>
                {result.slot.isDarknessSlot && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                    <Moon className="h-3.5 w-3.5" />
                    {result.slot.darknessWindowLabel}
                  </span>
                )}
              </div>

              {fahrlgStatus && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    fahrlgStatus.exceedsDailyLimit
                      ? 'border-rose-300 bg-rose-50 text-rose-900'
                      : fahrlgStatus.breakWarning || fahrlgStatus.breakViolationAfterSlot
                        ? 'border-amber-300 bg-amber-50 text-amber-950'
                        : 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  }`}
                >
                  <div>
                    <span className="font-semibold">
                      {fahrlgStatus.exceedsDailyLimit
                        ? tr('Tageslimit erreicht (§ 28 FahrlG):')
                        : tr('§ 28 FahrlG Tagesbilanz:')}
                    </span>
                    <span>
                      {fahrlgStatus.label} {tr('(Aktuell')}{' '}{fahrlgStatus.currentPracticalMinutes} {tr('Min. →')}{' '}
                      <strong>
                        {fahrlgStatus.projectedPracticalMinutes} /{' '}
                        {fahrlgStatus.maxDailyPracticalMinutes} {tr('Min.')}</strong>
                      )
                    </span>
                    {fahrlgStatus.breakWarning && (
                      <span className="mt-0.5 block text-[11px] text-amber-900">
                        {fahrlgStatus.breakWarning}
                      </span>
                    )}
                  </div>
                  {canShortenForFahrlg && (
                    <button
                      type="button"
                      onClick={handleShortenSlotToFahrlgLimit}
                      className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                    >
                      {tr('Auf verbleibende')}{' '}{fahrlgStatus.remainingMinutesBeforeSlot} {tr('Min. verkürzen')}</button>
                  )}
                </div>
              )}

              {timeBlockConflict && (
                <div className="flex items-start gap-2 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-950">
                  <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-violet-700" />
                  <span>
                    {tr('Zeitblock-Sperre („')}{timeBlockConflict.title}“,{' '}
                    {timeBlockConflict.startTime}–{timeBlockConflict.endTime} {tr('Uhr')}{' '}{timeBlockConflict.effectiveStartTime !== timeBlockConflict.startTime ||
                    timeBlockConflict.effectiveEndTime !== timeBlockConflict.endTime
                      ? tr(', inkl. Puffer {{v0}}–{{v1}}', { v0: timeBlockConflict.effectiveStartTime, v1: timeBlockConflict.effectiveEndTime })
                      : ''}
                    {tr('): Direktbuchung und Nachrücker-E-Mail sind gesperrt.')}</span>
                </div>
              )}

              {autoSwapOffers.length > 0 && (() => {
                const acceptedOffer = autoSwapOffers.find((o) => o.status === 'accepted');
                const pendingCount = autoSwapOffers.filter((o) => o.status === 'pending').length;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/75 px-3 py-2 text-xs text-emerald-950">
                    <div className="flex items-center gap-2 font-semibold">
                      <RefreshCw className="h-3.5 w-3.5 text-emerald-700" />
                      {acceptedOffer ? (
                        <span>
                          {tr('Auto-Slot-Tausch erfolgreich: Übernommen von')}{' '}
                          <strong>{acceptedOffer.candidateStudentName || 'Nachrücker'}</strong>
                        </span>
                      ) : pendingCount > 0 ? (
                        <span>
                          {tr('Auto-Slot-Tausch aktiv:')}{' '}{pendingCount} {tr('automatische Nachrücker-Anfrage(n) offen (First-Come, First-Served)')}</span>
                      ) : (
                        <span>
                          {tr('Auto-Slot-Tausch:')}{' '}{autoSwapOffers.length} {tr('Angebot(e) abgelaufen/abgelehnt – reguläre Nachrücker-Liste verfügbar')}</span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {result.slot.slotAlreadyOccupied && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {tr('Achtung: In diesem Zeitraum ist bereits ein aktiver Termin eingetragen. Direktbuchung und E-Mail-Versand sind gesperrt.')}</span>
                </div>
              )}
            </div>
          )}

          {loading && (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-8 text-xs font-medium text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              <span>{tr('Prüfe Zeitfenster, B197-/Fuhrpark-Regeln & Anfahrtsradien…')}</span>
            </div>
          )}

          {error && !loading && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
              {error}
            </div>
          )}

          {!loading && !error && result && (() => {
            const visibleCandidates = onlyIntensiveFilter
              ? result.candidates.filter((c) => Boolean(c.isIntensiveActive))
              : result.candidates;
            const visibleFarther = onlyIntensiveFilter
              ? result.fartherCandidates.filter((c) => Boolean(c.isIntensiveActive))
              : result.fartherCandidates;
            return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-slate-700 uppercase">
                  <Clock className="h-4 w-4 text-teal-700" />
                  <span>{tr('Passende Nachrücker (')}{visibleCandidates.length})</span>
                </div>
                {visibleCandidates.length > 0 && (
                  <span className="text-[11px] text-slate-500">
                    {tr('Sortiert nach Prüfungs-Dringlichkeit, Favoriten, Nähe & Wochen-Soll')}</span>
                )}
              </div>

              {visibleCandidates.length > 0 &&
                !result.slot.slotAlreadyOccupied &&
                !timeBlockConflict &&
                !fahrlgHardBlocked && (() => {
                  const selectedVisibleCount = visibleCandidates.filter((c) =>
                    selectedBroadcastIds.has(c.studentId),
                  ).length;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs">
                      <div className="space-y-0.5 text-teal-950">
                        <div className="font-bold">
                          {tr('Multi-Channel-Blitzanfrage (')}{selectedVisibleCount}/5 ausgewählt · First-Come, First-Served)
                        </div>
                        <div className="text-[11px] text-teal-800">
                          {tr('Versendet den Einmal-Buchungslink gleichzeitig per WhatsApp, SMS & Web-Push. Der erste Klick bucht den Termin fest ein (HTTP 409 für alle anderen).')}</div>
                        <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-teal-900">
                          <input
                            type="checkbox"
                            checked={broadcastSendEmailFallback}
                            onChange={(e) => setBroadcastSendEmailFallback(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                          />
                          <span>{tr('Zusätzlich E-Mail-Fallback einreihen')}</span>
                        </label>
                      </div>
                      <button
                        type="button"
                        disabled={selectedVisibleCount === 0 || broadcastingOffers}
                        onClick={() => void handleBroadcastSelectedOffers(visibleCandidates)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
                      >
                        {broadcastingOffers ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {tr('An')}{' '}{selectedVisibleCount} {tr('Nachrücker senden (WhatsApp / SMS / Push)')}</span>
                      </button>
                    </div>
                  );
                })()}

              {visibleCandidates.length === 0 ? (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-600">
                  <p className="font-semibold text-slate-800">
                    {tr('Keine direkten Nachrücker im aktuellen Filter gefunden.')}</p>
                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-500">
                    <span>{tr('Ausgeschlossen — Zeitfenster/Ausschluss:')}{' '}{result.excludedCountByReason.availabilityOrExclusion}</span>
                    <span>{tr('· Fahrzeug/B197:')}{' '}{result.excludedCountByReason.vehicleOrB197Incompatible}</span>
                    <span>{tr('· Puffer/Slot:')}{' '}{result.excludedCountByReason.bufferOrSlotOverflow}</span>
                    <span>{tr('· Zu weit entfernt:')}{' '}{result.excludedCountByReason.detourTooFar}</span>
                    <span>{tr('· Paralleltermin:')}{' '}{result.excludedCountByReason.studentBusyConflict}</span>
                    <span>{tr('· Opt-Out:')}{' '}{result.excludedCountByReason.optedOut}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {onlyIntensiveFilter && (
                      <button
                        type="button"
                        onClick={() => setOnlyIntensiveFilter(false)}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        <span>{tr('Intensiv-Filter zurücksetzen')}</span>
                      </button>
                    )}
                    {!includeWithoutAvailability && (
                      <button
                        type="button"
                        onClick={() => setIncludeWithoutAvailability(true)}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{tr('Ohne Zeitfenster einbeziehen')}</span>
                      </button>
                    )}
                    {maxDetourMinutes < 30 && (
                      <button
                        type="button"
                        onClick={() => setMaxDetourMinutes(30)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <CarFront className="h-3.5 w-3.5" />
                        <span>{tr('Max. Umweg auf 30 Min. erweitern')}</span>
                      </button>
                    )}
                    {!allowVehicleSwitch && (
                      <button
                        type="button"
                        onClick={() => setAllowVehicleSwitch(true)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <span>{tr('Fahrzeugwechsel erlauben')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {visibleCandidates.map((c) => renderCandidateCard(c, false))}
                </div>
              )}

              {visibleFarther.length > 0 && (
                <div className="space-y-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowFarther((p) => !p)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <span>
                      {tr('Weiter entfernt (>')}{' '}{result.slot.maxDetourMinutes} {tr('Min. Umweg):')}{' '}
                      {visibleFarther.length} {tr('Kandidaten')}</span>
                    <span className="text-teal-700">
                      {showFarther ? tr('Ausblenden') : tr('Anzeigen')}
                    </span>
                  </button>
                  {showFarther && (
                    <div className="space-y-2.5">
                      {visibleFarther.map((c) => renderCandidateCard(c, true))}
                    </div>
                  )}
                </div>
              )}
            </>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
