import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Building2,
  CalendarSync,
  CarFront,
  CheckCircle2,
  Clock3,
  Copy,
  EyeOff,
  Home,
  Loader2,
  MapPin,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  evaluateStaffSetupChecklist,
  getOnboardingStepsForRole,
  resolveOnboardingRoleKind,
} from '../../domain/accountOnboarding';
import {
  formatSingleLineAddress,
  parseSingleLineAddress,
  SINGLE_LINE_ADDRESS_PLACEHOLDER,
} from '../../domain/address';
import {
  WEEKDAY_LABELS_LONG,
  WEEKDAY_TO_NUM,
  WEEKDAYS,
} from '../../domain/dateUtils';
import { GERMAN_STATES } from '../../domain/holidays';
import { resolveFahrlgComplianceConfig } from '../../domain/fahrlgCompliance';
import {
  deriveLegacyReminderOffsetHours,
  formatReminderSummaryLabel,
} from '../../domain/reminderSummary';
import { getRoleLabelDe } from '../../domain/roles';
import { VEHICLE_TYPE_LABELS } from '../../domain/trainingRules';
import {
  apiCompleteAccountOnboarding,
  apiCreateStaffInvite,
  apiGetCalendarFeedSettings,
  apiGetSchoolOverview,
  apiUpdateCalendarFeedSettings,
  apiUpdateSchool,
  apiUpdateSchoolStaff,
} from '../../services/apiClient';
import { resolveFormCoordsOnSave } from '../../services/routing';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  ActiveInstructorTab,
  CalendarFeedSettingsDto,
  DrivingSchoolDto,
  FahrlgEnforcementMode,
  GermanState,
  IcalFeedScope,
  IcalPrivacyMode,
  LicenseClass,
  SchoolStaffMemberDto,
  TransmissionType,
  VehicleType,
} from '../../types/api';
import { CalendarSubscribeActions, copyTextToClipboard } from '../common/CalendarFeedCard';
import { Modal } from '../common/Modal';
import { buildStaffInviteLink } from './SchoolTeamView';
import { useI18n } from '../../store/I18nContext';

interface StaffOnboardingWizardProps {
  isOpen: boolean;
  onClose: () => void;
  onJumpToTab: (tab: ActiveInstructorTab) => void;
}

const TEACHING_CLASS_OPTIONS: LicenseClass[] = [
  'B',
  'B197',
  'B78',
  'BE',
  'A',
  'A2',
  'A1',
  'AM',
];

function defaultClassesForType(vt: VehicleType): LicenseClass[] {
  if (vt === 'car_automatic') return ['B78', 'B197', 'BE'];
  if (vt === 'trailer') return ['BE'];
  if (vt === 'motorcycle' || vt === 'support_vehicle') return ['A', 'A2', 'A1', 'AM'];
  return ['B', 'B197', 'BE'];
}

function transmissionForType(vt: VehicleType): TransmissionType {
  if (vt === 'car_automatic') return 'automatic';
  if (vt === 'trailer') return 'none';
  return 'manual';
}

export const StaffOnboardingWizard: React.FC<StaffOnboardingWizardProps> = ({
  isOpen,
  onClose,
  onJumpToTab,
}) => {
  const { tr } = useI18n();
  const { user, markOnboardingCompleted } = useAuth();
  const {
    workspace,
    canManageSchool,
    reloadWorkspace,
    targetInstructorId,
    setTargetInstructorId,
    updateInstructorProfile,
    updateNotificationSettings,
    updateSchoolReminderDefaults,
    createBranch,
    createVehicle,
    updateWorkRules,
    updateSchoolFahrlgCompliance,
  } = useInstructor();
  const { pushToast } = useToast();

  const roleKind = resolveOnboardingRoleKind(user?.role);
  const steps = useMemo(() => getOnboardingStepsForRole(user?.role), [user?.role]);

  const [step, setStep] = useState(1);
  const [savingStep, setSavingStep] = useState(false);
  const [completing, setCompleting] = useState(false);

  // School overview (`school_admin`)
  const [loadingSchool, setLoadingSchool] = useState(false);
  const [school, setSchool] = useState<DrivingSchoolDto | null>(null);
  const [staffList, setStaffList] = useState<SchoolStaffMemberDto[]>([]);
  const [schoolNameDraft, setSchoolNameDraft] = useState('');
  const [schoolAddressDraft, setSchoolAddressDraft] = useState('');
  const [avgRevenueDraft, setAvgRevenueDraft] = useState('');

  // Quick-add Branch
  const [branchName, setBranchName] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [addingBranch, setAddingBranch] = useState(false);

  // Instructor profile address
  const [instAddressDraft, setInstAddressDraft] = useState('');

  // Quick-add Vehicle
  const [vehCode, setVehCode] = useState('');
  const [vehLabel, setVehLabel] = useState('');
  const [vehType, setVehType] = useState<VehicleType>('car_manual');
  const [vehBranchId, setVehBranchId] = useState('');
  const [vehDefaultTx, setVehDefaultTx] = useState(true);
  const [addingVehicle, setAddingVehicle] = useState(false);

  // Work rules + FahrlG
  const [activeDaysDraft, setActiveDaysDraft] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startTimeDraft, setStartTimeDraft] = useState('08:00');
  const [endTimeDraft, setEndTimeDraft] = useState('18:00');
  const [federalStateDraft, setFederalStateDraft] = useState<GermanState>('BY');
  const [durationDraft, setDurationDraft] = useState<number>(45);
  const [bufferDraft, setBufferDraft] = useState<number>(15);
  const [switchBufferDraft, setSwitchBufferDraft] = useState<number>(30);
  const [b197FromDraft, setB197FromDraft] = useState<number>(11);
  const [b197CountDraft, setB197CountDraft] = useState<string>('10');
  const [fahrlgEnabled, setFahrlgEnabled] = useState(true);
  const [fahrlgMaxMin, setFahrlgMaxMin] = useState(495);
  const [fahrlgMode, setFahrlgMode] = useState<FahrlgEnforcementMode>('strict_block');
  const [fahrlgCountExams, setFahrlgCountExams] = useState(true);
  const [fahrlgBreakAfter, setFahrlgBreakAfter] = useState(360);
  const [fahrlgBreakDur, setFahrlgBreakDur] = useState(30);

  // Team & license classes (`school_admin`)
  const [myTeachingClasses, setMyTeachingClasses] = useState<LicenseClass[]>([]);
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'instructor' | 'dispatcher' | 'school_admin'>('instructor');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null);

  // Notifications & Calendar Feed
  const [remindersMaster, setRemindersMaster] = useState(true);
  const [rem24hDefault, setRem24hDefault] = useState(true);
  const [rem2hDefault, setRem2hDefault] = useState(false);
  const [notifyCancel, setNotifyCancel] = useState(true);
  const [minCancelHours, setMinCancelHours] = useState(24);
  const [notifyCreated, setNotifyCreated] = useState(false);
  const [feedSettings, setFeedSettings] = useState<CalendarFeedSettingsDto | null>(null);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [updatingFeed, setUpdatingFeed] = useState(false);

  useEffect(() => {
    if (!isOpen || !workspace) return;
    setStep(1);
    setLastInviteLink(null);

    const prof = workspace.instructorProfile;
    setInstAddressDraft(
      formatSingleLineAddress({
        street: prof.homeStreet,
        postalCode: prof.homePostalCode,
        city: prof.homeCity,
      }),
    );
    setRemindersMaster(prof.remindersMasterEnabled ?? true);
    setRem24hDefault(workspace.school?.reminder24hDefaultEnabled ?? true);
    setRem2hDefault(workspace.school?.reminder2hDefaultEnabled ?? false);
    setNotifyCancel(prof.notifyOnStudentCancel ?? true);
    setMinCancelHours(prof.minCancelNoticeHours ?? 24);
    setNotifyCreated(prof.notifyStudentOnLessonCreated ?? false);

    const wr = workspace.workRules;
    setActiveDaysDraft(wr.activeDays?.length ? wr.activeDays : [1, 2, 3, 4, 5]);
    setStartTimeDraft(wr.startTime || '08:00');
    setEndTimeDraft(wr.endTime || '18:00');
    setFederalStateDraft(wr.federalState || 'BY');
    setDurationDraft(wr.defaultLessonDurationMin || 45);
    setBufferDraft(wr.bufferMinutes ?? 15);
    setSwitchBufferDraft(wr.vehicleSwitchBufferMinutes ?? 30);
    setB197FromDraft(wr.b197ManualFromLesson ?? 11);
    setB197CountDraft(wr.b197ManualLessonCount != null ? String(wr.b197ManualLessonCount) : '10');

    const fc = resolveFahrlgComplianceConfig(workspace.school);
    setFahrlgEnabled(fc.enforceFahrlgLimit);
    setFahrlgMaxMin(fc.maxDailyPracticalMinutes);
    setFahrlgMode(fc.fahrlgEnforcementMode);
    setFahrlgCountExams(fc.countPracticalExamsIn495Limit);
    setFahrlgBreakAfter(fc.mandatoryBreakAfterMinutes);
    setFahrlgBreakDur(fc.mandatoryBreakDurationMinutes);

    setVehBranchId(workspace.branches[0]?.id ?? '');
    if (workspace.school) {
      setSchool(workspace.school);
      setSchoolNameDraft(workspace.school.name || '');
      setSchoolAddressDraft(workspace.school.address || '');
      setAvgRevenueDraft(
        workspace.school.avgUnitRevenueEur != null
          ? String(workspace.school.avgUnitRevenueEur)
          : '',
      );
    }

    const ownStaff = workspace.schoolInstructors?.find((i) => i.id === user?.id);
    setMyTeachingClasses(
      Array.isArray(ownStaff?.teachingLicenseClasses)
        ? ownStaff.teachingLicenseClasses
        : [],
    );

    if (roleKind === 'school_admin') {
      setLoadingSchool(true);
      void apiGetSchoolOverview()
        .then((res) => {
          if (res.school) {
            setSchool(res.school);
            setSchoolNameDraft(res.school.name || '');
            setSchoolAddressDraft(res.school.address || '');
            setAvgRevenueDraft(
              res.school.avgUnitRevenueEur != null
                ? String(res.school.avgUnitRevenueEur)
                : '',
            );
          }
          setStaffList(res.staff ?? []);
          const meInStaff = res.staff?.find((m) => m.id === user?.id);
          if (meInStaff && Array.isArray(meInStaff.teachingLicenseClasses)) {
            setMyTeachingClasses(meInStaff.teachingLicenseClasses);
          }
        })
        .catch(() => {})
        .finally(() => setLoadingSchool(false));
    }

    setLoadingFeed(true);
    void apiGetCalendarFeedSettings()
      .then((dto) => setFeedSettings(dto))
      .catch(() => {})
      .finally(() => setLoadingFeed(false));
  }, [isOpen, workspace, user?.id, roleKind]);

  if (!workspace || !user) return null;

  const currentStepDef = steps[step - 1] ?? steps[0];

  const checklist = evaluateStaffSetupChecklist({
    role: user.role,
    schoolAddress: school?.address ?? workspace.school?.address ?? schoolAddressDraft,
    branches: workspace.branches,
    vehicles: workspace.vehicles,
    students: workspace.students,
    homeStreet: parseSingleLineAddress(instAddressDraft).street || workspace.instructorProfile.homeStreet,
    homeCity: parseSingleLineAddress(instAddressDraft).city || workspace.instructorProfile.homeCity,
    activeDaysCount: activeDaysDraft.length,
    calendarFeedEnabled: feedSettings?.enabled,
    schoolInstructorsCount: workspace.schoolInstructors?.filter((i) => i.isActive).length ?? 1,
  });

  const toggleDayNum = (dayNum: number) => {
    setActiveDaysDraft((prev) =>
      prev.includes(dayNum)
        ? prev.length > 1
          ? prev.filter((d) => d !== dayNum)
          : prev
        : [...prev, dayNum].sort(),
    );
  };

  const handleQuickAddBranch = async () => {
    if (!branchName.trim() || !branchAddress.trim()) {
      pushToast('error', 'Bitte Filialname und Adresse eingeben.');
      return;
    }
    setAddingBranch(true);
    try {
      const parsed = parseSingleLineAddress(branchAddress);
      const coords = await resolveFormCoordsOnSave({
        address: parsed,
        latText: '',
        lngText: '',
        previous: null,
        mode: workspace.workRules.routingSettings.geocodingMode,
      });
      await createBranch({
        name: branchName.trim(),
        street: parsed.street,
        postalCode: parsed.postalCode,
        city: parsed.city,
        lat: coords.lat,
        lng: coords.lng,
        color: '#0f766e',
        isDefaultStart: workspace.branches.length === 0,
        isDefaultEnd: workspace.branches.length === 0,
        isActive: true,
      });
      setBranchName('');
      setBranchAddress('');
      pushToast('success', 'Filiale angelegt.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Filiale konnte nicht angelegt werden.',
      );
    } finally {
      setAddingBranch(false);
    }
  };

  const handleQuickAddVehicle = async () => {
    if (!vehCode.trim()) {
      pushToast('error', 'Bitte mindestens ein Fahrzeugkürzel / Kennzeichen eingeben.');
      return;
    }
    setAddingVehicle(true);
    try {
      await createVehicle({
        code: vehCode.trim(),
        label: vehLabel.trim() || vehCode.trim(),
        vehicleType: vehType,
        transmission: transmissionForType(vehType),
        compatibleClasses: defaultClassesForType(vehType),
        homeLocation:
          workspace.branches.find((b) => b.id === vehBranchId)?.name || 'Hauptfiliale',
        homeBranchId: vehBranchId || null,
        defaultInstructorId: user.id,
        usedPrivately: false,
        isDefaultForTransmission: vehDefaultTx,
        isActive: true,
        color: '#0f766e',
      });
      setVehCode('');
      setVehLabel('');
      pushToast('success', 'Fahrzeug zum Fuhrpark hinzugefügt.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Fahrzeug konnte nicht angelegt werden.',
      );
    } finally {
      setAddingVehicle(false);
    }
  };

  const handleQuickInvite = async () => {
    if (!invName.trim() || !invEmail.trim()) {
      pushToast('error', 'Bitte Name und E-Mail-Adresse des Mitarbeiters eingeben.');
      return;
    }
    setSendingInvite(true);
    try {
      const res = await apiCreateStaffInvite({
        fullName: invName.trim(),
        email: invEmail.trim(),
        role: invRole,
        sendEmail: true,
      });
      setLastInviteLink(buildStaffInviteLink(res.inviteToken));
      setInvName('');
      setInvEmail('');
      if (res.invites) {
        const overview = await apiGetSchoolOverview().catch(() => null);
        if (overview?.staff) setStaffList(overview.staff);
      }
      pushToast(
        res.emailSent ? 'success' : 'info',
        res.emailSent
          ? 'Einladung per E-Mail versendet.'
          : 'Einladungslink erstellt — bitte unten kopieren.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einladung konnte nicht erstellt werden.',
      );
    } finally {
      setSendingInvite(false);
    }
  };

  const handleFeedUpdate = async (patch: {
    enabled?: boolean;
    privacyMode?: IcalPrivacyMode;
    scope?: IcalFeedScope;
    filterInstructorId?: string | null;
    filterBranchId?: string | null;
  }) => {
    setUpdatingFeed(true);
    try {
      const next = await apiUpdateCalendarFeedSettings(patch);
      setFeedSettings(next);
      if (patch.enabled === true) {
        pushToast('success', 'Live-Kalender-Abo aktiviert!');
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Kalender-Abo konnte nicht aktualisiert werden.',
      );
    } finally {
      setUpdatingFeed(false);
    }
  };

  const saveWorkRulesDraft = async () => {
    const nextDaySchedules = { ...workspace.workRules.daySchedules };
    for (const wk of WEEKDAYS) {
      const num = WEEKDAY_TO_NUM[wk];
      nextDaySchedules[wk] = {
        enabled: activeDaysDraft.includes(num),
        start: startTimeDraft,
        end: endTimeDraft,
      };
    }
    const parsedB197Count = b197CountDraft.trim() ? Number(b197CountDraft) : null;
    await updateWorkRules({
      ...workspace.workRules,
      activeDays: activeDaysDraft,
      daySchedules: nextDaySchedules,
      startTime: startTimeDraft,
      endTime: endTimeDraft,
      federalState: federalStateDraft,
      defaultLessonDurationMin: durationDraft,
      bufferMinutes: bufferDraft,
      vehicleSwitchBufferMinutes: switchBufferDraft,
      b197ManualFromLesson: b197FromDraft,
      b197ManualLessonCount:
        parsedB197Count != null && Number.isFinite(parsedB197Count)
          ? parsedB197Count
          : null,
    });
  };

  const persistCurrentStep = async (): Promise<boolean> => {
    setSavingStep(true);
    try {
      if (roleKind === 'school_admin') {
        if (step === 1) {
          if (schoolNameDraft.trim().length >= 2) {
            const parsedAvg = avgRevenueDraft.trim()
              ? Number(avgRevenueDraft.replace(',', '.'))
              : null;
            await apiUpdateSchool({
              name: schoolNameDraft.trim(),
              address: schoolAddressDraft.trim(),
              avgUnitRevenueEur:
                parsedAvg != null && Number.isFinite(parsedAvg) && parsedAvg >= 0
                  ? parsedAvg
                  : null,
            });
          }
        } else if (step === 2) {
          if (vehCode.trim()) {
            await handleQuickAddVehicle();
          }
        } else if (step === 3) {
          await saveWorkRulesDraft();
          await updateSchoolFahrlgCompliance({
            enforceFahrlgLimit: fahrlgEnabled,
            maxDailyPracticalMinutes: fahrlgMaxMin,
            fahrlgEnforcementMode: fahrlgMode,
            countPracticalExamsIn495Limit: fahrlgCountExams,
            mandatoryBreakAfterMinutes: fahrlgBreakAfter,
            mandatoryBreakDurationMinutes: fahrlgBreakDur,
            mandatoryBreakLongAfterMinutes: 540,
            mandatoryBreakLongDurationMinutes: 45,
          });
        } else if (step === 4) {
          await apiUpdateSchoolStaff(user.id, {
            teachingLicenseClasses:
              myTeachingClasses.length > 0 ? myTeachingClasses : null,
          });
        } else if (step === 5) {
          await updateNotificationSettings({
            remindersMasterEnabled: remindersMaster,
            reminderOffsetHours: deriveLegacyReminderOffsetHours(rem24hDefault, rem2hDefault),
            notifyOnStudentCancel: notifyCancel,
            minCancelNoticeHours: minCancelHours,
            notifyStudentOnLessonCreated: notifyCreated,
          });
          if (canManageSchool && workspace.school) {
            await updateSchoolReminderDefaults({
              reminder24hDefaultEnabled: rem24hDefault,
              reminder2hDefaultEnabled: rem2hDefault,
              applyToExistingStudents: false,
            });
          }
        }
      } else if (roleKind === 'instructor') {
        if (step === 1) {
          const parsed = parseSingleLineAddress(instAddressDraft);
          const prof = workspace.instructorProfile;
          const coords = await resolveFormCoordsOnSave({
            address: parsed,
            latText: prof.homeLat != null ? String(prof.homeLat) : '',
            lngText: prof.homeLng != null ? String(prof.homeLng) : '',
            previous: {
              street: prof.homeStreet,
              postalCode: prof.homePostalCode,
              city: prof.homeCity,
              lat: prof.homeLat,
              lng: prof.homeLng,
            },
            mode: workspace.workRules.routingSettings.geocodingMode,
          });
          await updateInstructorProfile({
            homeStreet: parsed.street,
            homePostalCode: parsed.postalCode,
            homeCity: parsed.city,
            homeLat: coords.lat,
            homeLng: coords.lng,
          });
        } else if (step === 2) {
          await saveWorkRulesDraft();
        } else if (step === 3) {
          await updateNotificationSettings({
            remindersMasterEnabled: remindersMaster,
            reminderOffsetHours: deriveLegacyReminderOffsetHours(
              workspace.school?.reminder24hDefaultEnabled ?? true,
              workspace.school?.reminder2hDefaultEnabled ?? false,
            ),
            notifyOnStudentCancel: notifyCancel,
            minCancelNoticeHours: minCancelHours,
            notifyStudentOnLessonCreated: notifyCreated,
          });
        }
      }
      return true;
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einstellungen konnten nicht gespeichert werden.',
      );
      return false;
    } finally {
      setSavingStep(false);
    }
  };

  const handleSaveAndNext = async () => {
    const ok = await persistCurrentStep();
    if (!ok) return;
    setStep((prev) => Math.min(steps.length, prev + 1));
  };

  const handleComplete = async () => {
    const ok = await persistCurrentStep();
    if (!ok) return;
    setCompleting(true);
    try {
      const res = await apiCompleteAccountOnboarding();
      markOnboardingCompleted(res.onboardingCompletedAt);
      await reloadWorkspace();
      pushToast('success', 'Start-Einrichtung abgeschlossen — viel Erfolg mit RoutePilot!');
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Abschluss konnte nicht gespeichert werden.',
      );
    } finally {
      setCompleting(false);
    }
  };

  const activeSchoolInstructors = (workspace.schoolInstructors ?? []).filter((i) => i.isActive);

  const renderWorkRulesFields = () => (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Clock3 className="h-4 w-4 text-teal-700" />
          <span>{tr('Arbeitstage & Kernarbeitszeit')}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAYS.map((wk) => {
            const num = WEEKDAY_TO_NUM[wk];
            const active = activeDaysDraft.includes(num);
            return (
              <button
                key={wk}
                type="button"
                onClick={() => toggleDayNum(num)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-teal-600 bg-teal-700 text-white'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                {WEEKDAY_LABELS_LONG[wk].slice(0, 2)}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
              {tr('Startzeit')}</label>
            <input
              type="time"
              value={startTimeDraft}
              onChange={(e) => setStartTimeDraft(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
              {tr('Feierabend')}</label>
            <input
              type="time"
              value={endTimeDraft}
              onChange={(e) => setEndTimeDraft(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
              {tr('Bundesland (Feiertage)')}</label>
            <select
              value={federalStateDraft}
              onChange={(e) => setFederalStateDraft(e.target.value as GermanState)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {GERMAN_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
              {tr('Standard-Einheit (Min.)')}</label>
            <input
              type="number"
              min={15}
              max={180}
              step={15}
              value={durationDraft}
              onChange={(e) => setDurationDraft(Math.max(15, Number(e.target.value) || 45))}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
              {tr('Puffer (Min.)')}</label>
            <input
              type="number"
              min={0}
              max={60}
              value={bufferDraft}
              onChange={(e) => setBufferDraft(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
              {tr('B197 Wechsel ab Std.')}</label>
            <input
              type="number"
              min={1}
              max={50}
              value={b197FromDraft}
              onChange={(e) => setB197FromDraft(Math.max(1, Number(e.target.value) || 11))}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
              {tr('B197 Schalt-Std.')}</label>
            <input
              type="number"
              min={1}
              max={50}
              value={b197CountDraft}
              onChange={(e) => setB197CountDraft(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>
      </div>

      {roleKind === 'school_admin' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/55 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950">
              <ShieldCheck className="h-4 w-4 text-amber-700" />
              <span>{tr('Gesetzlicher § 28 FahrlG-Tageslimit-Wächter (Betrieb)')}</span>
            </span>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-950">
              <input
                type="checkbox"
                checked={fahrlgEnabled}
                onChange={(e) => setFahrlgEnabled(e.target.checked)}
                className="rounded border-amber-400 text-teal-700"
              />
              <span>{tr('Aktiv')}</span>
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Max. Min./Tag (Gesetz: 495)')}</label>
              <input
                type="number"
                min={60}
                max={495}
                value={fahrlgMaxMin}
                onChange={(e) => setFahrlgMaxMin(Math.min(495, Math.max(60, Number(e.target.value) || 495)))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Durchsetzungs-Modus')}</label>
              <select
                value={fahrlgMode}
                onChange={(e) => setFahrlgMode(e.target.value as FahrlgEnforcementMode)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="strict_block">{tr('Strikt blockieren (§ 28 FahrlG)')}</option>
                <option value="warn_only">{tr('Warnen & begründet überschreibbar')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Pflichtpause ab 6 Std. (Min.)')}</label>
              <input
                type="number"
                min={0}
                max={120}
                value={fahrlgBreakDur}
                onChange={(e) => setFahrlgBreakDur(Math.max(0, Number(e.target.value) || 30))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-slate-700">
            <input
              type="checkbox"
              checked={fahrlgCountExams}
              onChange={(e) => setFahrlgCountExams(e.target.checked)}
              className="rounded border-slate-300 text-teal-700"
            />
            <span>{tr('Praktische Prüfungen ebenfalls auf das 495-Min.-Tageslimit anrechnen')}</span>
          </label>
        </div>
      )}
    </div>
  );

  const renderNotificationFields = () => (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
        <BellRing className="h-4 w-4 text-teal-700" />
        <span>{tr('Schüler-E-Mails & Stornofrist')}</span>
      </div>
      <label className="flex items-start gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={remindersMaster}
          onChange={(e) => setRemindersMaster(e.target.checked)}
          className="mt-0.5 rounded border-slate-300 text-teal-700"
        />
        <span>
          <strong>{tr('Automatische Terminerinnerungen an Fahrschüler senden')}</strong>
          <span className="block text-[11px] text-slate-500">
            {tr('Erinnert Schüler automatisch per E-Mail vor bestätigten Fahrstunden (sofern im Schülerkonto aktiv).')}</span>
        </span>
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-700">
            {tr('Erinnerungszeitpunkte (24 Std. & 2 Std.)')}</label>
          {canManageSchool ? (
            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2 text-xs text-slate-700">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rem24hDefault}
                  onChange={(e) => setRem24hDefault(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>{tr('24 Std. vorher (Vortag, Standard: EIN)')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rem2hDefault}
                  onChange={(e) => setRem2hDefault(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>{tr('2 Std. vorher (Kurz-Ping, Standard: AUS)')}</span>
              </label>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-[11px] text-slate-600">
              {tr('Schul-Standard:')}{' '}
              <strong>
                {formatReminderSummaryLabel({
                  remindersMasterEnabled: remindersMaster,
                  reminder24hDefaultEnabled: workspace?.school?.reminder24hDefaultEnabled ?? true,
                  reminder2hDefaultEnabled: workspace?.school?.reminder2hDefaultEnabled ?? false,
                })}
              </strong>
            </div>
          )}
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-700">
            {tr('Kostenfreie Stornofrist für Schüler (Std.)')}</label>
          <input
            type="number"
            min={0}
            max={168}
            value={minCancelHours}
            onChange={(e) => setMinCancelHours(Math.max(0, Number(e.target.value) || 24))}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={notifyCancel}
          onChange={(e) => setNotifyCancel(e.target.checked)}
          className="rounded border-slate-300 text-teal-700"
        />
        <span>{tr('E-Mail & Push-Warnung erhalten, wenn ein Schüler kurzfristig absagt')}</span>
      </label>

      <label className="flex items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={notifyCreated}
          onChange={(e) => setNotifyCreated(e.target.checked)}
          className="rounded border-slate-300 text-teal-700"
        />
        <span>{tr('Termin-Bestätigung inkl. .ics-Anhang standardmäßig direkt beim Anlegen senden')}</span>
      </label>
    </div>
  );

  const renderCalendarFeedBox = (allowOfficeScope: boolean) => (
    <div className="rounded-2xl border border-teal-200 bg-teal-50/45 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-teal-950">
          <CalendarSync className="h-4 w-4 text-teal-700" />
          <span>{tr('Live-Kalender-Abo (iCal / WebCal)')}</span>
        </div>
        {loadingFeed ? (
          <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
        ) : feedSettings?.enabled ? (
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
            {tr('Aktiv ✓')}</span>
        ) : (
          <button
            type="button"
            disabled={updatingFeed}
            onClick={() => void handleFeedUpdate({ enabled: true })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {updatingFeed && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{tr('Live-Kalender-Abo jetzt aktivieren')}</span>
          </button>
        )}
      </div>

      <p className="text-xs text-slate-600">
        {tr('Synchronisiert Fahrstunden und Theorieblöcke automatisch mit Apple Kalender, Google Calendar oder Outlook — Entwürfe (`is_published = false`) bleiben automatisch verborgen.')}</p>

      {feedSettings && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {feedSettings.canConfigurePrivacyMode && (
            <div>
              <label className="mb-1 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                <EyeOff className="h-3 w-3 text-teal-700" />
                <span>{tr('Datenschutzmodus')}</span>
              </label>
              <select
                value={feedSettings.privacyMode}
                disabled={updatingFeed}
                onChange={(e) =>
                  void handleFeedUpdate({ privacyMode: e.target.value as IcalPrivacyMode })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="full">{tr('Vollständig (Schülername & Abholort)')}</option>
                <option value="anonymized">{tr('Anonymisiert (ohne Schüler-Klarnamen)')}</option>
              </select>
            </div>
          )}

          {allowOfficeScope && feedSettings.canConfigureOfficeScope && (
            <div>
              <label className="mb-1 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                <Users className="h-3 w-3 text-indigo-700" />
                <span>{tr('Büro-Umfang')}</span>
              </label>
              <select
                value={feedSettings.scope}
                disabled={updatingFeed}
                onChange={(e) => {
                  const nextScope = e.target.value as IcalFeedScope;
                  if (nextScope === 'instructor') {
                    const instId =
                      feedSettings.filterInstructorId ||
                      feedSettings.availableInstructors[0]?.id ||
                      null;
                    if (instId) {
                      void handleFeedUpdate({
                        scope: 'instructor',
                        filterInstructorId: instId,
                        filterBranchId: null,
                      });
                    }
                  } else if (nextScope === 'branch') {
                    const brId =
                      feedSettings.filterBranchId ||
                      feedSettings.availableBranches[0]?.id ||
                      null;
                    if (brId) {
                      void handleFeedUpdate({
                        scope: 'branch',
                        filterBranchId: brId,
                        filterInstructorId: null,
                      });
                    }
                  } else {
                    void handleFeedUpdate({
                      scope: nextScope,
                      filterInstructorId: null,
                      filterBranchId: null,
                    });
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="school">{tr('Gesamte Fahrschule (alle Fahrlehrer)')}</option>
                {feedSettings.availableInstructors.length > 0 && (
                  <option value="instructor">{tr('Einzelner Fahrlehrer')}</option>
                )}
                {feedSettings.availableBranches.length > 0 && (
                  <option value="branch">{tr('Bestimmte Filiale')}</option>
                )}
              </select>
            </div>
          )}
        </div>
      )}

      {feedSettings?.enabled && feedSettings.httpsUrl && (
        <CalendarSubscribeActions
          httpsUrl={feedSettings.httpsUrl}
          webcalUrl={feedSettings.webcalUrl}
          compact
        />
      )}
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tr('Start-Einrichtung · Fahrschulen RoutePilot')}
      subtitle={tr('Rolle: {{v0}} · Schritt {{v1}} von {{v2}}: {{v3}}', { v0: tr(getRoleLabelDe(user.role)), v1: step, v2: steps.length, v3: tr(currentStepDef.title) })}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Stepper Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {steps.map((s) => {
            const active = s.step === step;
            const done = s.step < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.step)}
                className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-teal-600 bg-teal-700 text-white'
                    : done
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <span>{s.step}.</span>
                )}
                <span>{tr(s.shortTitle)}</span>
              </button>
            );
          })}
        </div>

        <p className="rounded-xl border border-slate-200 bg-slate-50/75 px-3 py-2 text-xs text-slate-600">
          <Sparkles className="mr-1 inline h-3.5 w-3.5 text-teal-700" />
          {tr(currentStepDef.description)}
        </p>

        {/* Step Content: SCHOOL_ADMIN */}
        {roleKind === 'school_admin' && step === 1 && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Building2 className="h-4 w-4 text-teal-700" />
                  <span>{tr('Fahrschul-Stammdaten')}</span>
                </span>
                {loadingSchool && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    {tr('Name der Fahrschule')}</label>
                  <input
                    type="text"
                    value={schoolNameDraft}
                    onChange={(e) => setSchoolNameDraft(e.target.value)}
                    placeholder={tr('z. B. Fahrschule Sonnenschein')}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    {tr('Ø Erlös je 45-Min.-Einheit (€ · für ROI-Report)')}</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={avgRevenueDraft}
                    onChange={(e) => setAvgRevenueDraft(e.target.value)}
                    placeholder="z. B. 55"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Hauptsitz / Adresse')}</label>
                <input
                  type="text"
                  value={schoolAddressDraft}
                  onChange={(e) => setSchoolAddressDraft(e.target.value)}
                  placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <MapPin className="h-4 w-4 text-teal-700" />
                  <span>{tr('Filialen (')}{workspace.branches.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => onJumpToTab('branches')}
                  className="text-[11px] font-semibold text-teal-700 hover:underline"
                >
                  {tr('Alle in „Filialen“ verwalten →')}</button>
              </div>
              {workspace.branches.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {workspace.branches.map((br) => (
                    <span
                      key={br.id}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700"
                    >
                      <strong>{br.name}</strong> ·{' '}
                      {formatSingleLineAddress({
                        street: br.street,
                        postalCode: br.postalCode,
                        city: br.city,
                      })}
                    </span>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
                <input
                  type="text"
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder={tr('Filialname (z. B. Hauptfiliale)')}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={branchAddress}
                  onChange={(e) => setBranchAddress(e.target.value)}
                  placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={addingBranch}
                  onClick={() => void handleQuickAddBranch()}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                >
                  {addingBranch ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>{tr('Filiale anlegen')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {roleKind === 'school_admin' && step === 2 && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <CarFront className="h-4 w-4 text-teal-700" />
                  <span>{tr('Aktiver Fuhrpark (')}{workspace.vehicles.length} {tr('Fahrzeuge)')}</span>
                </span>
                <button
                  type="button"
                  onClick={() => onJumpToTab('rules')}
                  className="text-[11px] font-semibold text-teal-700 hover:underline"
                >
                  {tr('Erweitert in „Fahrzeuge & Regeln“ →')}</button>
              </div>
              {workspace.vehicles.length === 0 ? (
                <p className="text-xs text-slate-600">
                  {tr('Noch kein Fahrzeug angelegt. Füge direkt dein erstes Ausbildungsfahrzeug hinzu (z. B. Schaltwagen & optional Automatik):')}</p>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {workspace.vehicles.map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-semibold text-slate-900">
                        {v.code} · {v.label}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {tr(VEHICLE_TYPE_LABELS[v.vehicleType ?? 'car_manual'])}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
                <div className="text-xs font-semibold text-slate-800">
                  {tr('Fahrzeug schnell hinzufügen')}</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={vehCode}
                    onChange={(e) => setVehCode(e.target.value)}
                    placeholder={tr('Kürzel / Kennzeichen (z. B. SR-RP 1)')}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={vehLabel}
                    onChange={(e) => setVehLabel(e.target.value)}
                    placeholder={tr('Modell (z. B. VW Golf 8 Schaltwagen)')}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={vehType}
                    onChange={(e) => setVehType(e.target.value as VehicleType)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="car_manual">{tr('PKW Schaltwagen (B / B197 / BE)')}</option>
                    <option value="car_automatic">{tr('PKW Automatik (B78 / B197 / BE)')}</option>
                    <option value="motorcycle">{tr('Motorrad (A / A2 / A1 / AM)')}</option>
                    <option value="trailer">{tr('Anhänger (BE)')}</option>
                  </select>
                  {workspace.branches.length > 0 && (
                    <select
                      value={vehBranchId}
                      onChange={(e) => setVehBranchId(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {workspace.branches.map((br) => (
                        <option key={br.id} value={br.id}>
                          {tr('Stammfiliale:')}{' '}{br.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
                    <input
                      type="checkbox"
                      checked={vehDefaultTx}
                      onChange={(e) => setVehDefaultTx(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>{tr('Standard-Fahrzeug für dieses Getriebe')}</span>
                  </label>
                  <button
                    type="button"
                    disabled={addingVehicle}
                    onClick={() => void handleQuickAddVehicle()}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    {addingVehicle ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    <span>{tr('Fahrzeug anlegen')}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {roleKind === 'school_admin' && step === 3 && renderWorkRulesFields()}

        {roleKind === 'school_admin' && step === 4 && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800">
                {tr('Eigene Fahrerlaubnisklassen (für Vertretungs-Assistent)')}</div>
              <div className="flex flex-wrap gap-1.5">
                {TEACHING_CLASS_OPTIONS.map((cls) => {
                  const selected = myTeachingClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() =>
                        setMyTeachingClasses((prev) =>
                          prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls],
                        )
                      }
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-teal-600 bg-teal-700 text-white'
                          : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {cls}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500">
                {tr('Keine Auswahl = alle Klassen erlaubt.')}</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Users className="h-4 w-4 text-teal-700" />
                  <span>{tr('Kollegen oder Bürokraft einladen (')}{staffList.length || activeSchoolInstructors.length} {tr('aktiv)')}</span>
                </span>
                <button
                  type="button"
                  onClick={() => onJumpToTab('team')}
                  className="text-[11px] font-semibold text-teal-700 hover:underline"
                >
                  {tr('Zur Team-Verwaltung →')}</button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  placeholder={tr('Vor- und Nachname')}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="email"
                  value={invEmail}
                  onChange={(e) => setInvEmail(e.target.value)}
                  placeholder="kollege@fahrschule.de"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <select
                  value={invRole}
                  onChange={(e) =>
                    setInvRole(e.target.value as 'instructor' | 'dispatcher' | 'school_admin')
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="instructor">{tr('Fahrlehrer')}</option>
                  <option value="dispatcher">{tr('Zuteiler / Büro')}</option>
                  <option value="school_admin">{tr('Fahrschulleitung')}</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  {tr('Aktive Fahrschüler in dieser Schule:')}{' '}<strong>{workspace.students.length}</strong>{' '}
                  (<button
                    type="button"
                    onClick={() => onJumpToTab('students')}
                    className="font-semibold text-teal-700 hover:underline"
                  >
                    {tr('Schüler / CSV-Import öffnen')}</button>)
                </span>
                <button
                  type="button"
                  disabled={sendingInvite}
                  onClick={() => void handleQuickInvite()}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                >
                  {sendingInvite ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{tr('Einladen')}</span>
                </button>
              </div>
              {lastInviteLink && (
                <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[11px]">
                  <input
                    type="text"
                    readOnly
                    value={lastInviteLink}
                    className="min-w-0 flex-1 font-mono text-slate-700 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(lastInviteLink);
                      pushToast('success', 'Einladungslink kopiert.');
                    }}
                    className="inline-flex items-center gap-1 rounded bg-teal-700 px-2 py-1 font-semibold text-white"
                  >
                    <Copy className="h-3 w-3" />
                    <span>{tr('Kopieren')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {roleKind === 'school_admin' && step === 5 && (
          <div className="space-y-4">
            {renderNotificationFields()}
            {renderCalendarFeedBox(true)}
          </div>
        )}

        {/* Step Content: INSTRUCTOR */}
        {roleKind === 'instructor' && step === 1 && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Home className="h-4 w-4 text-teal-700" />
                <span>{tr('Persönliche Start-/Heimatadresse')}</span>
              </label>
              <input
                type="text"
                value={instAddressDraft}
                onChange={(e) => setInstAddressDraft(e.target.value)}
                placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <p className="text-[11px] text-slate-500">
                {tr('Wird beim Speichern automatisch geokodiert (falls nicht von einer Filiale gestartet wird).')}</p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-3 text-xs">
                <div className="font-semibold text-slate-800">
                  {tr('Verfügbare Filialen (')}{workspace.branches.length})
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  {workspace.branches.map((b) => b.name).join(', ') || 'Noch keine Filialen hinterlegt.'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-3 text-xs">
                <div className="font-semibold text-slate-800">
                  {tr('Schulfahrzeuge (')}{workspace.vehicles.length})
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  {workspace.vehicles.map((v) => v.code).join(', ') || 'Noch keine Fahrzeuge hinterlegt.'}
                </p>
              </div>
            </div>
          </div>
        )}
        {roleKind === 'instructor' && step === 2 && renderWorkRulesFields()}
        {roleKind === 'instructor' && step === 3 && renderNotificationFields()}
        {roleKind === 'instructor' && step === 4 && renderCalendarFeedBox(false)}

        {/* Step Content: DISPATCHER */}
        {roleKind === 'dispatcher' && step === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
                <div className="text-lg font-bold text-slate-900">{activeSchoolInstructors.length}</div>
                <div className="text-[11px] text-slate-500">{tr('Aktive Fahrlehrer')}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
                <div className="text-lg font-bold text-slate-900">{workspace.branches.length}</div>
                <div className="text-[11px] text-slate-500">{tr('Filialen')}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
                <div className="text-lg font-bold text-slate-900">{workspace.vehicles.length}</div>
                <div className="text-[11px] text-slate-500">{tr('Fahrzeuge')}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
                <div className="text-lg font-bold text-slate-900">{workspace.students.length}</div>
                <div className="text-[11px] text-slate-500">{tr('Fahrschüler')}</div>
              </div>
            </div>
            {activeSchoolInstructors.length > 0 && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-950">
                  <UserCheck className="h-4 w-4 text-indigo-700" />
                  <span>{tr('Aktiven Kalender-Fahrlehrer für Ihre Büro-Disposition wählen')}</span>
                </label>
                <select
                  value={targetInstructorId ?? workspace.instructorProfile.id}
                  onChange={(e) => setTargetInstructorId(e.target.value)}
                  className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  {activeSchoolInstructors.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName} ({tr(getRoleLabelDe(inst.role))})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-indigo-900">
                  {tr('Tipp: Oben im Kopfmenü können Sie jederzeit zwischen Kollegen wechseln. Im Kalender steht zudem der Vertretungs-Assistent für Krankheitsfälle bereit.')}</p>
              </div>
            )}
          </div>
        )}
        {roleKind === 'dispatcher' && step === 2 && renderCalendarFeedBox(true)}
        {roleKind === 'dispatcher' && step === 3 && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
              <div className="text-xs font-semibold text-slate-800">
                {tr('Einrichtungs-Checkliste (')}{checklist.completedCount} / {checklist.totalCount} {tr('bereit)')}</div>
              {checklist.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/75 px-3 py-2 text-xs"
                >
                  <span className="flex items-center gap-2 text-slate-700">
                    <CheckCircle2
                      className={`h-4 w-4 shrink-0 ${
                        item.done ? 'text-emerald-600' : 'text-slate-300'
                      }`}
                    />
                    <span>{tr(item.label)}</span>
                  </span>
                  {item.tab && (
                    <button
                      type="button"
                      onClick={() => onJumpToTab(item.tab!)}
                      className="text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      {tr('Öffnen →')}</button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onJumpToTab('calendar')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {tr('Zum Kalender')}</button>
              <button
                type="button"
                onClick={() => onJumpToTab('students')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {tr('Schüler / CSV-Import')}</button>
              <button
                type="button"
                onClick={() => onJumpToTab('billing')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {tr('Abrechnungs-Abgleich')}</button>
            </div>
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                disabled={savingStep || completing}
                onClick={() => setStep((prev) => Math.max(1, prev - 1))}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {tr('Zurück')}</button>
            )}
            <button
              type="button"
              disabled={savingStep || completing}
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50"
            >
              {tr('Später weiterführen')}</button>
          </div>

          {step < steps.length ? (
            <button
              type="button"
              disabled={savingStep}
              onClick={() => void handleSaveAndNext()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
            >
              {savingStep && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{tr('Speichern & Weiter')}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={savingStep || completing}
              onClick={() => void handleComplete()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50"
            >
              {(savingStep || completing) && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{tr('Einrichtung abschließen')}</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
