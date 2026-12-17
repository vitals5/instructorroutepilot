import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  BatteryCharging,
  BookOpen,
  Calendar,
  CalendarOff,
  CarFront,
  Check,
  Clock3,
  Home,
  Info,
  Layers,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Moon,
  Navigation,
  Pencil,
  Plus,
  Repeat,
  Save,
  Snowflake,
  Sun,
  Trash2,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { formatSingleLineAddress, parseSingleLineAddress } from '../../domain/address';
import {
  DEFAULT_B197_REQUIRED_MINUTES,
  resolveB197GuardConfig,
} from '../../domain/b197Progress';
import {
  formatDateDe,
  todayIso,
  WEEKDAY_LABELS_LONG,
  WEEKDAY_TO_NUM,
  WEEKDAYS,
} from '../../domain/dateUtils';
import { GERMAN_STATES } from '../../domain/holidays';
import { BUILT_IN_LESSON_TOPICS } from '../../domain/lessonTopics';
import {
  ALL_LICENSE_CLASSES,
  ALL_RIDE_CATEGORIES,
  ALL_VEHICLE_TYPES,
  RIDE_CATEGORY_LABELS,
  VEHICLE_TYPE_LABELS,
} from '../../domain/trainingRules';
import {
  ALL_VEHICLE_BLOCK_TYPES,
  VEHICLE_BLOCK_TYPE_LABELS,
  formatBlockerRangeLabel,
  getEffectiveEvMaxDriveMinutesClient,
  getInspectionDueStatus,
  getVehicleBlockBadgeClass,
} from '../../domain/vehicleBlockers';
import { summarizeVehicleAvailabilityForInstructor } from '../../domain/vehicleAvailability';
import {
  calculateDarknessWindow,
  resolveSchoolReferenceCoords,
} from '../../domain/darkness';
import {
  buildSpecialRidePackagePlan,
  resolveSpecialRideChainConfig,
  SPECIAL_RIDE_UNIT_RANGES,
} from '../../domain/specialRideChains';
import { apiGetHandoffSuggestions } from '../../services/apiClient';
import { resolveFormCoordsOnSave } from '../../services/routing';
import { useAuth } from '../../store/AuthContext';
import { Scale as FahrlgScaleIcon, ShieldAlert as FahrlgShieldIcon, Save as FahrlgSaveIcon } from 'lucide-react';
import {
  FAHRLG_LEGAL_MAX_DAILY_MINUTES,
  resolveFahrlgComplianceConfig,
} from '../../domain/fahrlgCompliance';
import type { FahrlgComplianceConfig, FahrlgEnforcementMode } from '../../types/api';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  B197ExamGuardMode,
  ElectricSeasonProfile,
  EndOfDayAnchorType,
  EndOfDayWeight,
  GermanState,
  HandoffAffectedStudentDto,
  LessonTopicTemplateDto,
  LicenseClass,
  NightRideRuleMode,
  PairedVehicleCategory,
  RideCategory,
  SpecialRideChainConfig,
  SpecialRideChainMode,
  TransmissionType,
  VehicleAvailabilityMode,
  VehicleBlockedPeriodDto,
  VehicleBlockType,
  VehicleDto,
  VehicleType,
  WorkRulesDto,
} from '../../types/api';
import { BrandBenefitBadge } from '../common/BrandLogo';
import { Modal } from '../common/Modal';
import { SectionCard, SegmentedTabs, SummaryStrip } from '../common/UiChrome';
import { VehicleBadge, VehicleTypeIcon } from '../common/VehicleBadge';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { VehicleAvailabilityModal } from './VehicleAvailabilityModal';
import { VehicleBlockerModal } from './VehicleBlockerModal';
import { VehicleLiveLocationsPanel } from './VehicleLiveLocationsPanel';
import { TrafficProfileEditorCard } from './TrafficProfileEditorCard';

export type ScheduleRulesEmbeddedMode =
  | 'full'
  | 'fleet_only'
  | 'profile_hours'
  | 'planning_rules';

interface ScheduleRulesViewProps {
  embeddedMode?: ScheduleRulesEmbeddedMode;
}

type RulesTabId = 'fleet' | 'vehicle_blockers' | 'hours_b197' | 'traffic' | 'blocked' | 'topics';

function defaultClassesForType(vt: VehicleType): LicenseClass[] {
  if (vt === 'car_automatic') return ['B78', 'B197', 'BE'];
  if (vt === 'trailer') return ['BE'];
  if (vt === 'motorcycle' || vt === 'support_vehicle') return ['A', 'A2', 'A1', 'AM'];
  return ['B', 'B197', 'BE'];
}

const VEHICLE_COLOR_PRESETS = [
  '#0f766e',
  '#2563eb',
  '#7c3aed',
  '#e11d48',
  '#059669',
  '#0284c7',
  '#c026d3',
  '#ea580c',
] as const;

export const ScheduleRulesView: React.FC<ScheduleRulesViewProps> = ({
  embeddedMode = 'full',
}) => {
  const { user } = useAuth();
  const {
    workspace,
    canManageSchool,
    updateInstructorProfile,
    createVehicle,
    updateVehicle,
    deleteVehicle,
    setVehicleElectricProfile,
    deleteVehicleBlocker,
    updateWorkRules,
    updateSchoolFahrlgCompliance,
    updateSchoolNightRideRules,
    updateSchoolSpecialRideChains,
    updateSchoolB197Guard,
    updateSchoolStudentPortalAvailability,
    createBlockedPeriod,
    deleteBlockedPeriod,
    createTopicTemplate,
    updateTopicTemplate,
    reorderTopicTemplates,
    deleteTopicTemplate,
    applyHandoff,
  } = useInstructor();
  const canEditTopicTemplates =
    user?.role === 'school_admin' || user?.role === 'instructor';

  const [fahrlgDraft, setFahrlgDraft] = useState<FahrlgComplianceConfig>(() =>
    resolveFahrlgComplianceConfig(workspace?.school),
  );
  const [savingFahrlg, setSavingFahrlg] = useState(false);
  const [nightModeDraft, setNightModeDraft] = useState<NightRideRuleMode>(
    () => workspace?.school?.nightRideRuleMode ?? 'after_civil_dusk',
  );
  const [nightOffsetDraft, setNightOffsetDraft] = useState<number>(
    () => workspace?.school?.nightRideOffsetMinutes ?? 0,
  );
  const [savingNightRules, setSavingNightRules] = useState(false);
  const [specialChainsDraft, setSpecialChainsDraft] = useState<SpecialRideChainConfig>(() =>
    resolveSpecialRideChainConfig(workspace?.school),
  );
  const [savingSpecialChains, setSavingSpecialChains] = useState(false);
  const [b197GuardModeDraft, setB197GuardModeDraft] = useState<B197ExamGuardMode>(
    () => workspace?.school?.b197ExamGuardMode ?? 'warn_confirm',
  );
  const [b197RequiredMinutesDraft, setB197RequiredMinutesDraft] = useState<number>(
    () => workspace?.school?.b197RequiredManualMinutes ?? DEFAULT_B197_REQUIRED_MINUTES,
  );
  const [savingB197Guard, setSavingB197Guard] = useState(false);
  const [allowStudentPreferredSlotsDraft, setAllowStudentPreferredSlotsDraft] = useState<boolean>(
    () => workspace?.school?.allowStudentPreferredSlots ?? true,
  );
  const [savingPortalAvailability, setSavingPortalAvailability] = useState(false);

  useEffect(() => {
    setFahrlgDraft(resolveFahrlgComplianceConfig(workspace?.school));
    setNightModeDraft(workspace?.school?.nightRideRuleMode ?? 'after_civil_dusk');
    setNightOffsetDraft(workspace?.school?.nightRideOffsetMinutes ?? 0);
    setSpecialChainsDraft(resolveSpecialRideChainConfig(workspace?.school));
    const resolvedB197 = resolveB197GuardConfig(workspace?.school);
    setB197GuardModeDraft(workspace?.school?.b197ExamGuardMode ?? 'warn_confirm');
    setB197RequiredMinutesDraft(resolvedB197.requiredManualMinutes);
    setAllowStudentPreferredSlotsDraft(workspace?.school?.allowStudentPreferredSlots ?? true);
  }, [workspace?.school]);

  const handleSavePortalAvailability = async () => {
    setSavingPortalAvailability(true);
    try {
      const saved = await updateSchoolStudentPortalAvailability({
        allowStudentPreferredSlots: allowStudentPreferredSlotsDraft,
      });
      if (saved?.allowStudentPreferredSlots !== undefined) {
        setAllowStudentPreferredSlotsDraft(saved.allowStudentPreferredSlots);
      }
      pushToast('success', 'Einstellung für Schüler-Wunsch-Zeitfenster gespeichert.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingPortalAvailability(false);
    }
  };

  const handleSaveB197Guard = async () => {
    setSavingB197Guard(true);
    try {
      const clampedMin = Math.max(
        45,
        Math.min(1800, Math.round(Number(b197RequiredMinutesDraft) || DEFAULT_B197_REQUIRED_MINUTES)),
      );
      const saved = await updateSchoolB197Guard({
        b197ExamGuardMode: b197GuardModeDraft,
        b197RequiredManualMinutes: clampedMin,
      });
      if (saved?.b197ExamGuardMode) setB197GuardModeDraft(saved.b197ExamGuardMode);
      if (saved?.b197RequiredManualMinutes) setB197RequiredMinutesDraft(saved.b197RequiredManualMinutes);
      pushToast('success', 'B197-Prüfungsanmelde-Wächter gespeichert.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingB197Guard(false);
    }
  };

  const handleSaveSpecialChains = async () => {
    setSavingSpecialChains(true);
    try {
      const saved = await updateSchoolSpecialRideChains(specialChainsDraft);
      setSpecialChainsDraft(resolveSpecialRideChainConfig(saved ?? specialChainsDraft));
      pushToast('success', 'Sonderfahrten-Blockung & Ketten-Regel gespeichert.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingSpecialChains(false);
    }
  };

  const handleSaveNightRules = async () => {
    setSavingNightRules(true);
    try {
      const clampedOffset = Math.max(-60, Math.min(60, Math.round(Number(nightOffsetDraft) || 0)));
      await updateSchoolNightRideRules({
        nightRideRuleMode: nightModeDraft,
        nightRideOffsetMinutes: clampedOffset,
      });
      pushToast('success', 'Dunkelheits-Automatik für Nachtfahrten gespeichert.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingNightRules(false);
    }
  };

  const handleSaveFahrlg = async () => {
    setSavingFahrlg(true);
    try {
      const effectiveMax = fahrlgDraft.enforceFahrlgLimit
        ? Math.min(
            FAHRLG_LEGAL_MAX_DAILY_MINUTES,
            Math.max(45, Math.round(fahrlgDraft.maxDailyPracticalMinutes)),
          )
        : Math.max(45, Math.min(720, Math.round(fahrlgDraft.maxDailyPracticalMinutes)));
      const saved = await updateSchoolFahrlgCompliance({
        ...fahrlgDraft,
        maxDailyPracticalMinutes: effectiveMax,
      });
      setFahrlgDraft(resolveFahrlgComplianceConfig(saved));
      pushToast('success', 'FahrlG-Tageslimit- & ArbZG-Pausenregeln gespeichert.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingFahrlg(false);
    }
  };
  const { pushToast } = useToast();

  const [rulesTab, setRulesTab] = useState<RulesTabId>(
    embeddedMode === 'planning_rules' || embeddedMode === 'profile_hours'
      ? 'hours_b197'
      : 'fleet',
  );

  useEffect(() => {
    if (embeddedMode === 'fleet_only') {
      setRulesTab((prev) =>
        prev === 'fleet' || prev === 'vehicle_blockers' ? prev : 'fleet',
      );
    } else if (embeddedMode === 'profile_hours') {
      setRulesTab('hours_b197');
    } else if (embeddedMode === 'planning_rules') {
      setRulesTab((prev) =>
        prev === 'hours_b197' || prev === 'blocked' || prev === 'topics' || prev === 'traffic'
          ? prev
          : 'hours_b197',
      );
    }
  }, [embeddedMode]);
  const [rulesDraft, setRulesDraft] = useState<Omit<WorkRulesDto, 'instructorId'> | null>(
    null,
  );
  const [savingRules, setSavingRules] = useState(false);

  // Instructor home address & End-of-Day Anchor (#1)
  const [homeAddressInput, setHomeAddressInput] = useState('');
  const [savingHome, setSavingHome] = useState(false);
  const [eodEnabled, setEodEnabled] = useState(true);
  const [eodType, setEodType] = useState<EndOfDayAnchorType>('instructor_home');
  const [eodBranchId, setEodBranchId] = useState('');
  const [eodCustomAddress, setEodCustomAddress] = useState('');
  const [eodWeight, setEodWeight] = useState<EndOfDayWeight>('medium');
  const [savingEod, setSavingEod] = useState(false);

  // Vehicle modal
  const [vehModalOpen, setVehModalOpen] = useState(false);
  const [editingVeh, setEditingVeh] = useState<VehicleDto | null>(null);
  const [vehCode, setVehCode] = useState('');
  const [vehLabel, setVehLabel] = useState('');
  const [vehType, setVehType] = useState<VehicleType>('car_manual');
  const [vehTransmission, setVehTransmission] = useState<TransmissionType>('manual');
  const [vehCompatibleClasses, setVehCompatibleClasses] = useState<LicenseClass[]>(['B', 'B197']);
  const [vehHomeBranchId, setVehHomeBranchId] = useState('');
  const [vehDefaultInstructorId, setVehDefaultInstructorId] = useState('');
  const [vehHomeLocation, setVehHomeLocation] = useState('');
  const [vehUsedPrivately, setVehUsedPrivately] = useState(false);
  const [vehDefault, setVehDefault] = useState(false);
  const [vehActive, setVehActive] = useState(true);
  const [vehColor, setVehColor] = useState<string>(VEHICLE_COLOR_PRESETS[0]);
  const [vehIsElectric, setVehIsElectric] = useState(false);
  const [vehMaxConsecutiveDriveMinutes, setVehMaxConsecutiveDriveMinutes] = useState<string>('270');
  const [vehRequiredChargeDurationMinutes, setVehRequiredChargeDurationMinutes] = useState<string>('45');
  const [vehPreferredChargingLocation, setVehPreferredChargingLocation] = useState<string>('');
  const [vehElectricSeasonProfile, setVehElectricSeasonProfile] =
    useState<ElectricSeasonProfile>('summer');
  const [vehNextInspectionDueDate, setVehNextInspectionDueDate] = useState<string>('');
  const [vehAvailabilityMode, setVehAvailabilityMode] =
    useState<VehicleAvailabilityMode>('unrestricted');
  const [vehRequiresPaired, setVehRequiresPaired] = useState(false);
  const [vehPairedCategory, setVehPairedCategory] = useState<PairedVehicleCategory>('car');
  const [vehPairedVehicleId, setVehPairedVehicleId] = useState('');
  const [availabilityModalVehicle, setAvailabilityModalVehicle] = useState<VehicleDto | null>(null);

  // Vehicle Blocker modal & filters
  const [vehBlockerModalState, setVehBlockerModalState] = useState<{
    isOpen: boolean;
    blocker: VehicleBlockedPeriodDto | null;
    prefillVehicleId?: string;
    prefillBlockType?: VehicleBlockType;
  }>({ isOpen: false, blocker: null });
  const [blockerFilterVehicleId, setBlockerFilterVehicleId] = useState('');
  const [blockerFilterType, setBlockerFilterType] = useState<'' | VehicleBlockType>('');
  const [busyEvId, setBusyEvId] = useState<string | null>(null);

  // Blocked period form
  const [bpStart, setBpStart] = useState('');
  const [bpEnd, setBpEnd] = useState('');
  const [bpReason, setBpReason] = useState<'vacation' | 'sick' | 'holiday' | 'other'>('vacation');
  const [bpLabel, setBpLabel] = useState('');
  const [recentAbsenceRange, setRecentAbsenceRange] = useState<{
    startDate: string;
    endDate: string;
    label: string;
  } | null>(null);

  // Vacation / Sick Handoff Assistant Modal
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffRangeStart, setHandoffRangeStart] = useState('');
  const [handoffRangeEnd, setHandoffRangeEnd] = useState('');
  const [handoffSubstituteId, setHandoffSubstituteId] = useState('');
  const [handoffSuggestions, setHandoffSuggestions] = useState<HandoffAffectedStudentDto[]>([]);
  const [handoffSelectedIds, setHandoffSelectedIds] = useState<string[]>([]);
  const [handoffLoading, setHandoffLoading] = useState(false);
  const [handoffApplying, setHandoffApplying] = useState(false);

  // Topic templates per category
  const [selectedTopicCat, setSelectedTopicCat] = useState<RideCategory>('overland');
  const [newTemplateTitle, setNewTemplateTitle] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [editingTemplateTitle, setEditingTemplateTitle] = useState('');
  const [busyTemplateId, setBusyTemplateId] = useState<string | null>(null);

  useEffect(() => {
    if (workspace) {
      const { instructorId: _ignored, ...rest } = workspace.workRules;
      setRulesDraft(rest);
      setHomeAddressInput(
        formatSingleLineAddress({
          street: workspace.instructorProfile.homeStreet,
          postalCode: workspace.instructorProfile.homePostalCode,
          city: workspace.instructorProfile.homeCity,
        }),
      );
      setEodEnabled(workspace.instructorProfile.endOfDayAnchorEnabled ?? true);
      setEodType(workspace.instructorProfile.endOfDayAnchorType ?? 'instructor_home');
      setEodBranchId(workspace.instructorProfile.endOfDayAnchorBranchId ?? '');
      setEodCustomAddress(workspace.instructorProfile.endOfDayAnchorAddress ?? '');
      setEodWeight(workspace.instructorProfile.endOfDayWeight ?? 'medium');
    }
  }, [workspace]);

  if (!workspace || !rulesDraft) return null;

  const schoolInstructors = workspace.schoolInstructors ?? [];

  const hasInstructorHome = Boolean(
    workspace.instructorProfile.homeStreet.trim() ||
      workspace.instructorProfile.homePostalCode.trim() ||
      workspace.instructorProfile.homeCity.trim(),
  );
  const hasInstructorCoords =
    workspace.instructorProfile.homeLat !== null && workspace.instructorProfile.homeLng !== null;
  const defaultStartBranch =
    workspace.branches.find((b) => b.isActive && b.isDefaultStart) ??
    workspace.branches.find((b) => b.isActive);

  const handleSaveInstructorHome = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHome(true);
    try {
      const trimmed = homeAddressInput.trim();
      if (!trimmed) {
        await updateInstructorProfile({
          homeAddress: '',
          homeStreet: '',
          homePostalCode: '',
          homeCity: '',
          homeLat: null,
          homeLng: null,
        });
        pushToast('info', 'Fahrlehrer-Wohnort entfernt.');
        return;
      }

      const parsedAddr = parseSingleLineAddress(trimmed);
      const resolvedCoords = await resolveFormCoordsOnSave({
        address: parsedAddr,
        latText:
          workspace.instructorProfile.homeLat != null
            ? String(workspace.instructorProfile.homeLat)
            : '',
        lngText:
          workspace.instructorProfile.homeLng != null
            ? String(workspace.instructorProfile.homeLng)
            : '',
        previous: {
          street: workspace.instructorProfile.homeStreet,
          postalCode: workspace.instructorProfile.homePostalCode,
          city: workspace.instructorProfile.homeCity,
          lat: workspace.instructorProfile.homeLat,
          lng: workspace.instructorProfile.homeLng,
        },
        mode: workspace.workRules.routingSettings.geocodingMode,
      });

      await updateInstructorProfile({
        homeAddress: trimmed,
        homeStreet: parsedAddr.street,
        homePostalCode: parsedAddr.postalCode,
        homeCity: parsedAddr.city,
        homeLat: resolvedCoords.lat,
        homeLng: resolvedCoords.lng,
      });
      pushToast('success', 'Fahrlehrer-Wohnort gespeichert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Wohnort konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingHome(false);
    }
  };

  const handleSaveEodAnchor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEod(true);
    try {
      await updateInstructorProfile({
        homeAddress: formatSingleLineAddress({
          street: workspace.instructorProfile.homeStreet,
          postalCode: workspace.instructorProfile.homePostalCode,
          city: workspace.instructorProfile.homeCity,
        }),
        homeStreet: workspace.instructorProfile.homeStreet,
        homePostalCode: workspace.instructorProfile.homePostalCode,
        homeCity: workspace.instructorProfile.homeCity,
        homeLat: workspace.instructorProfile.homeLat,
        homeLng: workspace.instructorProfile.homeLng,
        endOfDayAnchorEnabled: eodEnabled,
        endOfDayAnchorType: eodType,
        endOfDayAnchorBranchId: eodType === 'branch' ? eodBranchId || null : null,
        endOfDayAnchorAddress: eodType === 'custom' ? eodCustomAddress.trim() || null : null,
        endOfDayAnchorLat:
          eodType === 'custom' &&
          eodCustomAddress.trim() === (workspace.instructorProfile.endOfDayAnchorAddress ?? '').trim()
            ? workspace.instructorProfile.endOfDayAnchorLat ?? null
            : null,
        endOfDayAnchorLng:
          eodType === 'custom' &&
          eodCustomAddress.trim() === (workspace.instructorProfile.endOfDayAnchorAddress ?? '').trim()
            ? workspace.instructorProfile.endOfDayAnchorLng ?? null
            : null,
        endOfDayWeight: eodWeight,
      });
      pushToast('success', 'Tagesend-Zielort-Anker gespeichert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Tagesend-Anker konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingEod(false);
    }
  };

  const openCreateVehicle = () => {
    const used = new Set(workspace.vehicles.map((v) => (v.color || '').toLowerCase()));
    const nextColor =
      VEHICLE_COLOR_PRESETS.find((c) => !used.has(c.toLowerCase())) ??
      VEHICLE_COLOR_PRESETS[workspace.vehicles.length % VEHICLE_COLOR_PRESETS.length];
    setEditingVeh(null);
    setVehCode('');
    setVehLabel('');
    setVehType('car_manual');
    setVehTransmission('manual');
    setVehCompatibleClasses(['B', 'B197']);
    setVehHomeBranchId('');
    setVehDefaultInstructorId(workspace.instructorProfile.id ?? '');
    setVehHomeLocation('');
    setVehUsedPrivately(false);
    setVehDefault(false);
    setVehActive(true);
    setVehColor(nextColor);
    setVehIsElectric(false);
    setVehMaxConsecutiveDriveMinutes('270');
    setVehRequiredChargeDurationMinutes('45');
    setVehPreferredChargingLocation('');
    setVehElectricSeasonProfile('summer');
    setVehNextInspectionDueDate('');
    setVehAvailabilityMode('unrestricted');
    setVehRequiresPaired(false);
    setVehPairedCategory('car');
    setVehPairedVehicleId('');
    setVehModalOpen(true);
  };

  const openEditVehicle = (v: VehicleDto) => {
    setEditingVeh(v);
    setVehCode(v.code);
    setVehLabel(v.label);
    setVehType(v.vehicleType ?? 'car_manual');
    setVehTransmission(v.transmission);
    setVehCompatibleClasses(
      v.compatibleClasses && v.compatibleClasses.length > 0 ? v.compatibleClasses : ['B', 'B197'],
    );
    setVehHomeBranchId(v.homeBranchId ?? '');
    setVehDefaultInstructorId(v.defaultInstructorId ?? '');
    setVehHomeLocation(v.homeLocation ?? '');
    setVehUsedPrivately(Boolean(v.usedPrivately));
    setVehDefault(v.isDefaultForTransmission);
    setVehActive(v.isActive);
    setVehColor(v.color || '#0f766e');
    setVehIsElectric(Boolean(v.isElectric));
    setVehMaxConsecutiveDriveMinutes(
      v.maxConsecutiveDriveMinutes != null ? String(v.maxConsecutiveDriveMinutes) : '270',
    );
    setVehRequiredChargeDurationMinutes(
      v.requiredChargeDurationMinutes != null ? String(v.requiredChargeDurationMinutes) : '45',
    );
    setVehPreferredChargingLocation(v.preferredChargingLocation ?? '');
    setVehElectricSeasonProfile(v.electricSeasonProfile ?? 'summer');
    setVehNextInspectionDueDate(v.nextInspectionDueDate ?? '');
    setVehAvailabilityMode(v.availabilityMode ?? 'unrestricted');
    setVehRequiresPaired(Boolean(v.requiresPairedVehicle));
    setVehPairedCategory(
      v.pairedVehicleCategory ??
        (v.vehicleType === 'motorcycle' ? 'motorcycle_chase' : 'car'),
    );
    setVehPairedVehicleId(v.pairedVehicleId ?? '');
    setVehModalOpen(true);
  };

  const handleVehTypeChange = (nextType: VehicleType) => {
    setVehType(nextType);
    if (nextType === 'car_automatic') setVehTransmission('automatic');
    else if (nextType === 'trailer') setVehTransmission('none');
    else if (nextType === 'car_manual') setVehTransmission('manual');
    else if (nextType === 'support_vehicle' && vehTransmission === 'none') setVehTransmission('manual');
    if (!editingVeh) {
      setVehCompatibleClasses(defaultClassesForType(nextType));
    }
  };

  const toggleVehCompatibleClass = (cls: LicenseClass) => {
    setVehCompatibleClasses((prev) => {
      if (prev.includes(cls)) {
        return prev.length > 1 ? prev.filter((c) => c !== cls) : prev;
      }
      return [...prev, cls];
    });
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        code: vehCode.trim(),
        label: vehLabel.trim() || vehCode.trim(),
        vehicleType: vehType,
        transmission: vehTransmission,
        compatibleClasses:
          vehCompatibleClasses.length > 0
            ? vehCompatibleClasses
            : defaultClassesForType(vehType),
        homeLocation: vehHomeLocation.trim(),
        homeBranchId: vehHomeBranchId || null,
        defaultInstructorId: vehDefaultInstructorId || null,
        usedPrivately: vehUsedPrivately,
        isDefaultForTransmission: vehDefault,
        isActive: vehActive,
        color: vehColor || '#0f766e',
        isElectric: vehIsElectric,
        maxConsecutiveDriveMinutes: vehIsElectric
          ? vehMaxConsecutiveDriveMinutes.trim() === ''
            ? null
            : Math.max(0, Number(vehMaxConsecutiveDriveMinutes) || 0)
          : null,
        requiredChargeDurationMinutes: vehIsElectric
          ? vehRequiredChargeDurationMinutes.trim() === ''
            ? null
            : Math.max(0, Number(vehRequiredChargeDurationMinutes) || 0)
          : null,
        preferredChargingLocation: vehIsElectric
          ? vehPreferredChargingLocation.trim() || null
          : null,
        electricSeasonProfile: vehIsElectric ? vehElectricSeasonProfile : 'summer',
        nextInspectionDueDate: vehNextInspectionDueDate.trim() || null,
        availabilityMode: vehAvailabilityMode,
        requiresPairedVehicle: vehRequiresPaired,
        pairedVehicleCategory: vehRequiresPaired ? vehPairedCategory : null,
        pairedVehicleId: vehRequiresPaired && vehPairedVehicleId ? vehPairedVehicleId : null,
      };
      if (editingVeh) {
        await updateVehicle(editingVeh.id, payload);
        pushToast('success', 'Fahrzeug aktualisiert.');
      } else {
        await createVehicle(payload);
        pushToast('success', 'Fahrzeug hinzugefügt.');
      }
      setVehModalOpen(false);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Fehler beim Speichern.');
    }
  };

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      const activeDays = WEEKDAYS.filter((w) => rulesDraft.daySchedules[w].enabled).map(
        (w) => WEEKDAY_TO_NUM[w],
      );
      await updateWorkRules({
        ...rulesDraft,
        activeDays: activeDays.length > 0 ? activeDays : [1, 2, 3, 4, 5],
      });
      pushToast('success', 'Arbeitszeit- & B197-Regeln gespeichert.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingRules(false);
    }
  };

  const loadHandoffSuggestions = async (
    startDate: string,
    endDate: string,
    substituteInstructorId: string,
  ) => {
    setHandoffLoading(true);
    try {
      const res = await apiGetHandoffSuggestions({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        substituteInstructorId: substituteInstructorId || undefined,
      });
      const hasSelectionHints = res.affectedStudents.some(
        (x) => Boolean(x.hasPlannedRideInRange || x.isFavoriteOfAbsent),
      );
      setHandoffSuggestions(res.affectedStudents);
      setHandoffSelectedIds(
        res.affectedStudents
          .filter((s) =>
            hasSelectionHints
              ? Boolean(s.hasPlannedRideInRange || s.isFavoriteOfAbsent) &&
                !s.alreadyFavoriteForSubstitute
              : !s.alreadyFavoriteForSubstitute,
          )
          .map((s) => s.id),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Betroffene Schüler konnten nicht geladen werden.',
      );
    } finally {
      setHandoffLoading(false);
    }
  };

  const openHandoffAssistant = (startDate = '', endDate = '') => {
    const colleagues = schoolInstructors.filter(
      (inst) => inst.id !== workspace.instructorProfile.id && inst.isActive,
    );
    const defaultSubId = colleagues[0]?.id ?? '';
    setHandoffRangeStart(startDate);
    setHandoffRangeEnd(endDate || startDate);
    setHandoffSubstituteId(defaultSubId);
    setHandoffSuggestions([]);
    setHandoffSelectedIds([]);
    setHandoffOpen(true);
    if (defaultSubId) {
      void loadHandoffSuggestions(startDate, endDate || startDate, defaultSubId);
    }
  };

  const handleApplyHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoffSubstituteId || handoffSelectedIds.length === 0) return;
    setHandoffApplying(true);
    try {
      const addedCount = await applyHandoff(handoffSubstituteId, handoffSelectedIds);
      const subName =
        schoolInstructors.find((i) => i.id === handoffSubstituteId)?.fullName ??
        'Vertretung';
      pushToast(
        'success',
        `${handoffSelectedIds.length} Schüler an ${subName} übergeben (${addedCount} neue Favoriten hinzugefügt).`,
      );
      setHandoffOpen(false);
      setRecentAbsenceRange(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Übergabe fehlgeschlagen.',
      );
    } finally {
      setHandoffApplying(false);
    }
  };

  const handleAddBlockedPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bpStart || !bpEnd) return;
    const effectiveEnd = bpEnd < bpStart ? bpStart : bpEnd;
    const effectiveLabel =
      bpLabel.trim() ||
      (bpReason === 'sick'
        ? 'Krankmeldung'
        : bpReason === 'holiday'
          ? 'Feiertag'
          : bpReason === 'other'
            ? 'Abwesenheit'
            : 'Urlaub');
    try {
      await createBlockedPeriod({
        startDate: bpStart,
        endDate: effectiveEnd,
        reason: bpReason,
        label: effectiveLabel,
      });
      if ((bpReason === 'vacation' || bpReason === 'sick') && schoolInstructors.length > 1) {
        setRecentAbsenceRange({
          startDate: bpStart,
          endDate: effectiveEnd,
          label: effectiveLabel,
        });
      }
      setBpStart('');
      setBpEnd('');
      setBpLabel('');
      pushToast('success', 'Sperrzeit eingetragen.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Fehler beim Eintragen.');
    }
  };

  const handleToggleEvSeasonProfile = async (v: VehicleDto) => {
    const nextProfile: ElectricSeasonProfile =
      v.electricSeasonProfile === 'winter' ? 'summer' : 'winter';
    setBusyEvId(v.id);
    try {
      await setVehicleElectricProfile(v.id, nextProfile);
      pushToast(
        'success',
        `${v.code}: E-Auto-Reichweite auf ${
          nextProfile === 'winter' ? 'Winter-Profil (−20 %)' : 'Sommer-Profil'
        } umgestellt.`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Saison-Profil konnte nicht umgestellt werden.',
      );
    } finally {
      setBusyEvId((cur) => (cur === v.id ? null : cur));
    }
  };

  const todayDateIso = todayIso();
  const vehicleBlockers = workspace.vehicleBlockedPeriods ?? [];
  const activeVehiclesCount = workspace.vehicles.filter((v) => v.isActive).length;
  const activeWeekdaysCount = WEEKDAYS.filter((wd) => rulesDraft.daySchedules[wd].enabled).length;

  return (
    <div className="space-y-5">
      {embeddedMode === 'full' && (
        <SummaryStrip
          items={[
            {
              label: 'Aktive Fahrzeuge',
              value: `${activeVehiclesCount} / ${workspace.vehicles.length}`,
              hint: hasInstructorHome ? 'Privat-Wohnort H1 gesetzt' : 'Start ab Filiale',
              icon: <CarFront className="h-4 w-4" />,
              tone: 'emerald',
            },
            {
              label: 'Arbeitstage / Woche',
              value: `${activeWeekdaysCount} Tage`,
              hint: `Puffer ${rulesDraft.bufferMinutes} Min.`,
              icon: <Clock3 className="h-4 w-4" />,
              tone: 'teal',
            },
            {
              label: 'B197-Wechselschwelle',
              value: `Ab ${rulesDraft.b197ManualFromLesson}. Std.`,
              hint: rulesDraft.b197ManualLessonCount
                ? `${rulesDraft.b197ManualLessonCount} Schalt-Termine`
                : 'Danach flexibel',
              icon: <Save className="h-4 w-4" />,
              tone: 'amber',
            },
            {
              label: 'Urlaube & Sperrtage',
              value: workspace.blockedPeriods.length,
              hint: `Bundesland ${rulesDraft.federalState}`,
              icon: <CalendarOff className="h-4 w-4" />,
              tone: workspace.blockedPeriods.length > 0 ? 'rose' : 'slate',
            },
          ]}
        />
      )}

      {embeddedMode !== 'profile_hours' && (
        <SegmentedTabs
          value={rulesTab}
          onChange={setRulesTab}
          items={[
            ...(embeddedMode === 'full' || embeddedMode === 'fleet_only'
              ? [
                  {
                    id: 'fleet' as const,
                    label: embeddedMode === 'fleet_only' ? 'Fahrzeugpool' : 'Fuhrpark & Wohnort',
                    icon: <CarFront className="h-4 w-4" />,
                    badge: activeVehiclesCount,
                    tone: 'emerald' as const,
                  },
                  {
                    id: 'vehicle_blockers' as const,
                    label: 'Fahrzeug-Blocker',
                    icon: <Wrench className="h-4 w-4" />,
                    badge: vehicleBlockers.length > 0 ? vehicleBlockers.length : undefined,
                    tone: 'amber' as const,
                  },
                ]
              : []),
            ...(embeddedMode === 'full' || embeddedMode === 'planning_rules'
              ? [
                  {
                    id: 'hours_b197' as const,
                    label: 'Arbeitszeit & B197',
                    icon: <Clock3 className="h-4 w-4" />,
                    tone: 'amber' as const,
                  },
                  {
                    id: 'traffic' as const,
                    label: 'Verkehrsprofile',
                    icon: <Navigation className="h-4 w-4" />,
                    tone: 'indigo' as const,
                  },
                  {
                    id: 'blocked' as const,
                    label: 'Urlaub & Sperrtage',
                    icon: <CalendarOff className="h-4 w-4" />,
                    badge:
                      workspace.blockedPeriods.length > 0
                        ? workspace.blockedPeriods.length
                        : undefined,
                    tone: 'rose' as const,
                  },
                  {
                    id: 'topics' as const,
                    label: 'Themen-Vorlagen',
                    icon: <BookOpen className="h-4 w-4" />,
                    badge:
                      (workspace.topicTemplates?.length ?? 0) > 0
                        ? workspace.topicTemplates?.length
                        : undefined,
                    tone: 'teal' as const,
                  },
                ]
              : []),
          ]}
        />
      )}

      {(embeddedMode === 'profile_hours' || rulesTab === 'fleet') && (
        <div className="space-y-5">
          {embeddedMode !== 'fleet_only' && (
            <>
          {/* 0. Wohnort des Fahrlehrers (Start/Ende für Privatfahrzeuge) */}
          <SectionCard
            tone="indigo"
            icon={<Home className="h-4.5 w-4.5" />}
            title="Wohnort des Fahrlehrers (für Privatfahrzeuge)"
            subtitle="Wird ein Fahrzeug privat genutzt, startet die erste Fahrt des Tages ab diesem Wohnort und der Feierabend wird bevorzugt wieder in diese Richtung geplant."
            action={
              <>
                <ContextHelpLink category="vehicles-classes" />
                {hasInstructorHome && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      hasInstructorCoords
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    <MapPin className="h-3 w-3" />
                    {hasInstructorCoords ? 'GPS ermittelt' : 'GPS ausstehend'}
                  </span>
                )}
              </>
            }
          >
            <form
              onSubmit={(e) => void handleSaveInstructorHome(e)}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={homeAddressInput}
                onChange={(e) => setHomeAddressInput(e.target.value)}
                placeholder="z. B. Musterstraße 12, 94315 Straubing"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={savingHome}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingHome ? 'Ermittle & speichere…' : 'Wohnort speichern'}</span>
              </button>
            </form>
            <p className="mt-2 text-[11px] text-slate-500">
              Die GPS-Koordinaten werden beim Speichern automatisch bestimmt. Datenschutz: Der
              Wohnort wird nur pseudonymisiert als <strong>H1</strong> an die KI übergeben und ist
              für Fahrschüler nicht sichtbar.
            </p>
          </SectionCard>

          {/* 0b. Tagesend-Zielort-Anker (#1 End-of-Day Home-Routing) */}
          <SectionCard
            tone="teal"
            icon={<Home className="h-4.5 w-4.5" />}
            title="Tagesend-Zielort-Anker (Feierabend-Routing)"
            subtitle="Steuert, wo die jeweils letzte Fahrstunde des Tages bevorzugt endet — spart abendliche Leerfahrten (pseudonymisiert als EOD1)."
          >
            <form onSubmit={(e) => void handleSaveEodAnchor(e)} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={eodEnabled}
                    onChange={(e) => setEodEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span>Tagesend-Zielort bei der KI-Planung bevorzugen</span>
                </label>
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-semibold text-slate-600">Gewichtung:</span>
                  {(
                    [
                      { id: 'low', label: 'Leicht' },
                      { id: 'medium', label: 'Mittel' },
                      { id: 'high', label: 'Stark' },
                    ] as const
                  ).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      disabled={!eodEnabled}
                      onClick={() => setEodWeight(w.id)}
                      className={`rounded-lg border px-2.5 py-1 font-semibold transition-colors disabled:opacity-45 ${
                        eodWeight === w.id
                          ? 'border-teal-600 bg-teal-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>

              {eodEnabled && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Zielort-Typ am Feierabend
                    </label>
                    <select
                      value={eodType}
                      onChange={(e) => setEodType(e.target.value as EndOfDayAnchorType)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                    >
                      <option value="instructor_home">Wohnort Fahrlehrer</option>
                      <option value="branch">Fahrschul-Filiale</option>
                      <option value="vehicle_home">Fahrzeug-Stellplatz</option>
                      <option value="custom">Abweichende Wunschadresse</option>
                      <option value="none">Kein fester Tagesend-Anker</option>
                    </select>
                  </div>

                  {eodType === 'branch' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Ziel-Filiale
                      </label>
                      <select
                        value={eodBranchId}
                        onChange={(e) => setEodBranchId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      >
                        <option value="">Standard-Filiale nutzen</option>
                        {workspace.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.city})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {eodType === 'custom' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Feierabend-Adresse (wird geocodiert)
                      </label>
                      <input
                        type="text"
                        value={eodCustomAddress}
                        onChange={(e) => setEodCustomAddress(e.target.value)}
                        placeholder="Straße, PLZ Ort"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingEod}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{savingEod ? 'Speichere…' : 'Feierabend-Anker speichern'}</span>
                </button>
              </div>
            </form>
          </SectionCard>
            </>
          )}

          {embeddedMode !== 'profile_hours' && (
          <SectionCard
            tone="emerald"
            leadingVisual={
              <BrandBenefitBadge
                variant="fahrzeugsharing"
                className="h-11 w-11 shrink-0 drop-shadow-2xs"
              />
            }
            title="Fahrzeugpool (PKW, Zweirad, Anhänger & Begleitfahrzeuge)"
            subtitle="Variabler Fuhrpark mit Fahrzeugtyp, Getriebeart, kompatiblen Führerscheinklassen sowie Standort/Filial-Depot."
            action={
              canManageSchool ? (
                <button
                  type="button"
                  onClick={openCreateVehicle}
                  className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Fahrzeug hinzufügen</span>
                </button>
              ) : undefined
            }
          >
            {!canManageSchool && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>
                  Gemeinsamer Fuhrpark der Fahrschule: Änderungen am Fuhrpark werden durch die
                  Fahrschulleitung vorgenommen. Alle aktiven Fahrzeuge können für Ihre Fahrten
                  gebucht werden.
                </span>
              </div>
            )}
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-teal-200/80 bg-teal-50/70 px-3 py-2 text-xs text-teal-900">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
              <div className="space-y-0.5 leading-relaxed">
                <div>
                  <strong>Verbund- &amp; Fahrzeugregeln:</strong> Jede{' '}
                  <strong>Motorrad-Fahrstunde</strong> (A/A2/A1/AM) wird automatisch mit einem
                  freien Begleit-PKW (Begleitfahrzeug oder freier Schalter-/Automatik-PKW) im
                  Verbund geplant.
                </div>
                <div>
                  <strong>Anhänger (BE):</strong> Das Zugfahrzeug (Schalter oder Automatik) bleibt
                  flexibel. Übungsstunden dürfen ohne Anhänger stattfinden; die{' '}
                  <strong>5 Pflicht-Sonderfahrten</strong> (3× Überland, 1× Autobahn, 1× Nacht)
                  werden fest mit Anhänger geplant.
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {workspace.vehicles.map((v) => {
                const depotBranch = v.homeBranchId
                  ? workspace.branches.find((b) => b.id === v.homeBranchId)
                  : undefined;
                const defaultInst =
                  v.defaultInstructorName ||
                  (v.defaultInstructorId
                    ? schoolInstructors.find((i) => i.id === v.defaultInstructorId)?.fullName
                    : null);
                const effectiveStartBranchName =
                  depotBranch?.name || defaultStartBranch?.name || 'Standard-Filiale';
                const privateWithHome = Boolean(v.usedPrivately && hasInstructorHome);
                const privateMissingHome = Boolean(v.usedPrivately && !hasInstructorHome);
                return (
                  <div
                    key={v.id}
                    className={`flex items-start justify-between gap-2 rounded-xl border border-slate-200 border-l-4 p-3.5 transition-shadow hover:shadow-xs ${
                      v.isActive ? 'bg-slate-50/65' : 'bg-slate-100/60 opacity-75'
                    }`}
                    style={{ borderLeftColor: v.color || '#0f766e' }}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10"
                          style={{ backgroundColor: v.color || '#0f766e' }}
                          title="Kartenfarbe"
                        />
                        <VehicleBadge
                          code={v.code}
                          transmission={v.transmission}
                          vehicleType={v.vehicleType}
                        />
                      </div>
                      <div className="mt-1.5 text-xs font-medium text-slate-800">{v.label}</div>
                      <div className="text-[11px] text-slate-500">
                        {VEHICLE_TYPE_LABELS[v.vehicleType ?? 'car_manual']}
                        {v.isDefaultForTransmission ? ' · Standard' : ''}
                        {!v.isActive ? ' · Deaktiviert' : ''}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {(v.compatibleClasses ?? []).map((cls) => (
                          <span
                            key={cls}
                            className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200"
                          >
                            {cls}
                          </span>
                        ))}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {defaultInst && (
                          <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200">
                            Stamm: {defaultInst}
                          </span>
                        )}
                        {privateWithHome ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                            <Home className="h-2.5 w-2.5" />
                            Privatfahrzeug · Start: Wohnort
                          </span>
                        ) : privateMissingHome ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            Privatfahrzeug (Wohnort fehlt → {effectiveStartBranchName})
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800 ring-1 ring-teal-200">
                            Start-Filiale: {effectiveStartBranchName}
                          </span>
                        )}
                      </div>
                      {v.homeLocation && !depotBranch && (
                        <div className="mt-1 truncate text-[11px] text-slate-500">
                          Hinweis: {v.homeLocation}
                        </div>
                      )}
                      {(() => {
                        const huInfo = getInspectionDueStatus(
                          v.nextInspectionDueDate,
                          todayDateIso,
                        );
                        const effMaxEv = getEffectiveEvMaxDriveMinutesClient(v);
                        const prefChargeBranch = v.preferredChargingLocation
                          ? workspace.branches.find((b) => b.id === v.preferredChargingLocation)
                          : undefined;
                        const prefChargeLabel = prefChargeBranch
                          ? `Filiale ${prefChargeBranch.name}`
                          : v.preferredChargingLocation ||
                            (depotBranch ? `Filiale ${depotBranch.name}` : 'Wallbox / Filiale');
                        return (
                          <div className="mt-2 space-y-1.5">
                            {huInfo.status !== 'none' && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${
                                    huInfo.status === 'overdue'
                                      ? 'bg-rose-50 text-rose-800 ring-rose-200'
                                      : huInfo.status === 'due_soon'
                                        ? 'bg-amber-50 text-amber-900 ring-amber-200'
                                        : 'bg-slate-100 text-slate-600 ring-slate-200'
                                  }`}
                                >
                                  <Wrench className="h-2.5 w-2.5" />
                                  <span>{huInfo.label}</span>
                                </span>
                                {(huInfo.status === 'overdue' || huInfo.status === 'due_soon') && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setVehBlockerModalState({
                                        isOpen: true,
                                        blocker: null,
                                        prefillVehicleId: v.id,
                                        prefillBlockType: 'inspection',
                                      })
                                    }
                                    className="rounded-md border border-amber-300 bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-200"
                                  >
                                    HU-Termin blocken
                                  </button>
                                )}
                              </div>
                            )}

                            {v.isElectric && (
                              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2 text-[10.5px] text-sky-950">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span className="inline-flex items-center gap-1 font-bold text-sky-900">
                                    <BatteryCharging className="h-3.5 w-3.5 text-sky-700" />
                                    <span>E-Auto</span>
                                  </span>
                                  <button
                                    type="button"
                                    disabled={busyEvId === v.id}
                                    onClick={() => void handleToggleEvSeasonProfile(v)}
                                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                                      v.electricSeasonProfile === 'winter'
                                        ? 'border-indigo-300 bg-indigo-100 text-indigo-900 hover:bg-indigo-200'
                                        : 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200'
                                    }`}
                                    title="Zwischen Sommer- und Winter-Reichweitenprofil (-20 %) umschalten"
                                  >
                                    {v.electricSeasonProfile === 'winter' ? (
                                      <>
                                        <Snowflake className="h-2.5 w-2.5" />
                                        <span>Winter (−20 %)</span>
                                      </>
                                    ) : (
                                      <>
                                        <Sun className="h-2.5 w-2.5" />
                                        <span>Sommer</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                                <div className="mt-1 text-sky-900">
                                  {effMaxEv > 0
                                    ? `Max. ${effMaxEv} Min. am Stück · Pause ${
                                        v.requiredChargeDurationMinutes ?? 30
                                      } Min.`
                                    : 'Kein automatischer Zwangspuffer'}
                                </div>
                                <div className="truncate text-[10px] text-sky-800">
                                  Ladeort: {prefChargeLabel}
                                </div>
                              </div>
                            )}

                            {(() => {
                              const availSummary = summarizeVehicleAvailabilityForInstructor(
                                v,
                                workspace.vehicleAvailabilityRules ?? [],
                                workspace.instructorProfile.id,
                                todayDateIso,
                              );
                              return (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${
                                      availSummary.tone === 'teal'
                                        ? 'bg-teal-50 text-teal-900 ring-teal-200'
                                        : availSummary.tone === 'amber'
                                          ? 'bg-amber-50 text-amber-900 ring-amber-200'
                                          : 'bg-slate-100 text-slate-600 ring-slate-200'
                                    }`}
                                    title={availSummary.detail}
                                  >
                                    <Repeat className="h-2.5 w-2.5" />
                                    <span>{availSummary.badgeLabel}</span>
                                  </span>
                                  {v.requiresPairedVehicle && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
                                      <Link2 className="h-2.5 w-2.5" />
                                      <span>
                                        Kopplung:{' '}
                                        {v.pairedVehicleCode
                                          ? v.pairedVehicleCode
                                          : v.pairedVehicleCategory === 'motorcycle_chase'
                                            ? 'Begleit-PKW'
                                            : v.pairedVehicleCategory === 'trailer'
                                              ? 'Anhänger'
                                              : v.pairedVehicleCategory || 'Partner'}
                                      </span>
                                    </span>
                                  )}
                                </div>
                              );
                            })()}

                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              <button
                                type="button"
                                onClick={() => setAvailabilityModalVehicle(v)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Repeat className="h-3 w-3 text-teal-700" />
                                <span>Verfügbarkeit / Teilen</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setVehBlockerModalState({
                                    isOpen: true,
                                    blocker: null,
                                    prefillVehicleId: v.id,
                                    prefillBlockType: v.isElectric ? 'charging' : 'maintenance',
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                {v.isElectric ? (
                                  <BatteryCharging className="h-3 w-3 text-sky-700" />
                                ) : (
                                  <Wrench className="h-3 w-3 text-amber-700" />
                                )}
                                <span>{v.isElectric ? 'Laden / Werkstatt' : 'Werkstatt-Blocker'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                    {canManageSchool && (
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() => openEditVehicle(v)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {workspace.vehicles.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void deleteVehicle(v.id)}
                            className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SectionCard>
          )}

          {embeddedMode === 'full' && <VehicleLiveLocationsPanel mode="panel" />}
        </div>
      )}

      {rulesTab === 'vehicle_blockers' && (() => {
        const filteredBlockers = vehicleBlockers.filter((blk) => {
          if (blockerFilterVehicleId && blk.vehicleId !== blockerFilterVehicleId) return false;
          if (blockerFilterType && blk.blockType !== blockerFilterType) return false;
          return true;
        });

        return (
          <SectionCard
            tone="amber"
            icon={<Wrench className="h-4.5 w-4.5" />}
            title="Fuhrpark-Blocker: Werkstatt, HU/AU, Reifenwechsel & E-Auto-Ladefenster"
            subtitle="Zentrale Fahrzeugsperren blockieren betroffene Fahrzeuge über alle Fahrlehrer der Fahrschule und warnen direkt bei Terminkonflikten."
            action={
              <button
                type="button"
                onClick={() =>
                  setVehBlockerModalState({
                    isOpen: true,
                    blocker: null,
                    prefillVehicleId: blockerFilterVehicleId || undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Fahrzeug-Blocker anlegen</span>
              </button>
            }
          >
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nach Fahrzeug filtern
                </label>
                <select
                  value={blockerFilterVehicleId}
                  onChange={(e) => setBlockerFilterVehicleId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">Alle Fahrzeuge ({workspace.vehicles.length})</option>
                  {workspace.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.code} · {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nach Kategorie filtern
                </label>
                <select
                  value={blockerFilterType}
                  onChange={(e) => setBlockerFilterType(e.target.value as '' | VehicleBlockType)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">Alle Kategorien</option>
                  {ALL_VEHICLE_BLOCK_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {VEHICLE_BLOCK_TYPE_LABELS[bt]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredBlockers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                Keine Fahrzeug-Blocker im ausgewählten Filter eingetragen.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredBlockers.map((blk) => {
                  const veh = workspace.vehicles.find((v) => v.id === blk.vehicleId);
                  return (
                    <div
                      key={blk.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <VehicleBadge
                            code={blk.vehicleCode || veh?.code || 'Fahrzeug'}
                            vehicleType={blk.vehicleType ?? veh?.vehicleType}
                            transmission={veh?.transmission ?? 'manual'}
                            compact
                          />
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getVehicleBlockBadgeClass(
                              blk.blockType,
                            )}`}
                          >
                            {blk.blockType === 'charging' ? (
                              <BatteryCharging className="h-3 w-3" />
                            ) : (
                              <Wrench className="h-3 w-3" />
                            )}
                            <span>{VEHICLE_BLOCK_TYPE_LABELS[blk.blockType]}</span>
                          </span>
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {formatBlockerRangeLabel(blk)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                          {(blk.locationBranchName || blk.locationLabel) && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-teal-700" />
                              <span>
                                Rückgabe-/Standort:{' '}
                                {blk.locationBranchName
                                  ? `Filiale ${blk.locationBranchName}`
                                  : blk.locationLabel}
                              </span>
                            </span>
                          )}
                          {blk.notes && <span>Notiz: {blk.notes}</span>}
                          {blk.createdByName && (
                            <span className="text-[11px] text-slate-400">
                              Erstellt von {blk.createdByName}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setVehBlockerModalState({ isOpen: true, blocker: blk })
                          }
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                          title="Bearbeiten"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void deleteVehicleBlocker(blk.id).then(() =>
                              pushToast('info', 'Fahrzeug-Blocker entfernt.'),
                            )
                          }
                          className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                          title="Löschen"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        );
      })()}

      {(embeddedMode === 'profile_hours' || rulesTab === 'hours_b197') && (
        <>
        <SectionCard
          tone="amber"
          icon={<Clock3 className="h-4.5 w-4.5" />}
          title="B197-Getriebelogik, Arbeitszeitkorridor & Feiertage"
          subtitle="Steuert automatische B197-Schaltwechsel, Wechselpuffer und Blockierung von Feiertagen."
          action={
            <button
              type="button"
              onClick={() => void handleSaveRules()}
              disabled={savingRules}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{savingRules ? 'Speichere…' : 'Regeln speichern'}</span>
            </button>
          }
        >
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-amber-200/70 bg-amber-50/35 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                B197: Schalter ab Termin Nr.
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={rulesDraft.b197ManualFromLesson}
                onChange={(e) =>
                  setRulesDraft((prev) =>
                    prev ? { ...prev, b197ManualFromLesson: Number(e.target.value) || 1 } : prev,
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                B197: Anzahl Schalt-Termine (leer = ab dort offen)
              </label>
              <input
                type="number"
                min={1}
                max={50}
                placeholder="z. B. 10"
                value={rulesDraft.b197ManualLessonCount ?? ''}
                onChange={(e) =>
                  setRulesDraft((prev) =>
                    prev
                      ? {
                          ...prev,
                          b197ManualLessonCount: e.target.value ? Number(e.target.value) : null,
                        }
                      : prev,
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Standard-Puffer (Min.)
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={rulesDraft.bufferMinutes}
                onChange={(e) =>
                  setRulesDraft((prev) =>
                    prev ? { ...prev, bufferMinutes: Number(e.target.value) || 0 } : prev,
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Wechselpuffer Fahrzeugwechsel (Min.)
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={rulesDraft.vehicleSwitchBufferMinutes}
                onChange={(e) =>
                  setRulesDraft((prev) =>
                    prev
                      ? { ...prev, vehicleSwitchBufferMinutes: Number(e.target.value) || 0 }
                      : prev,
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Bundesland (gesetzliche Feiertage)
              </label>
              <select
                value={rulesDraft.federalState}
                onChange={(e) =>
                  setRulesDraft((prev) =>
                    prev ? { ...prev, federalState: e.target.value as GermanState } : prev,
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {GERMAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {WEEKDAYS.map((wd) => {
              const cfg = rulesDraft.daySchedules[wd];
              return (
                <div
                  key={wd}
                  className={`flex flex-col gap-2 rounded-xl border p-3 text-xs transition-colors ${
                    cfg.enabled
                      ? 'border-teal-200 bg-teal-50/45'
                      : 'border-slate-200 bg-slate-50/80 opacity-75'
                  }`}
                >
                  <label className="flex cursor-pointer items-center justify-between font-semibold text-slate-800">
                    <span>{WEEKDAY_LABELS_LONG[wd]}</span>
                    <input
                      type="checkbox"
                      checked={cfg.enabled}
                      onChange={(e) =>
                        setRulesDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                daySchedules: {
                                  ...prev.daySchedules,
                                  [wd]: { ...cfg, enabled: e.target.checked },
                                },
                              }
                            : prev,
                        )
                      }
                    />
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      disabled={!cfg.enabled}
                      value={cfg.start}
                      onChange={(e) =>
                        setRulesDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                daySchedules: {
                                  ...prev.daySchedules,
                                  [wd]: { ...cfg, start: e.target.value },
                                },
                              }
                            : prev,
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 disabled:opacity-50"
                    />
                    <span>–</span>
                    <input
                      type="time"
                      disabled={!cfg.enabled}
                      value={cfg.end}
                      onChange={(e) =>
                        setRulesDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                daySchedules: {
                                  ...prev.daySchedules,
                                  [wd]: { ...cfg, end: e.target.value },
                                },
                              }
                            : prev,
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 disabled:opacity-50"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        {embeddedMode !== 'profile_hours' && (
          <>
        <SectionCard
          tone="indigo"
          icon={<FahrlgShieldIcon className="h-4.5 w-4.5" />}
          title="B197-Prüfungsanmelde-Wächter (§ 17a FeV)"
          subtitle="Prüft vor praktischen Prüfungen automatisch die 10 Schalt-Einheiten (450 Min.) und die quittierte 15-Min.-Testfahrt."
          action={
            canManageSchool ? (
              <button
                type="button"
                disabled={savingB197Guard}
                onClick={() => void handleSaveB197Guard()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingB197Guard ? 'Speichere…' : 'B197-Wächter speichern'}</span>
              </button>
            ) : undefined
          }
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Verhalten bei fehlenden B197-Nachweisen
              </label>
              <select
                disabled={!canManageSchool}
                value={b197GuardModeDraft}
                onChange={(e) => setB197GuardModeDraft(e.target.value as B197ExamGuardMode)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium disabled:bg-slate-50"
              >
                <option value="warn_confirm">
                  Warnen + Pflicht-Begründung im Audit-Log (warn_confirm · Empfohlen)
                </option>
                <option value="strict_block">
                  Prüfungsanmeldung strikt blockieren (strict_block)
                </option>
                <option value="warn_only">
                  Nur unverbindlicher Hinweis (warn_only)
                </option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Erforderliche Schalt-Minuten (Standard: 450 Min. = 10 × 45 Min.)
              </label>
              <input
                type="number"
                disabled={!canManageSchool}
                min={45}
                max={1800}
                step={45}
                value={b197RequiredMinutesDraft}
                onChange={(e) =>
                  setB197RequiredMinutesDraft(
                    Math.max(45, Math.min(1800, Number(e.target.value) || DEFAULT_B197_REQUIRED_MINUTES)),
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium disabled:bg-slate-50"
              />
            </div>
          </div>
        </SectionCard>

        <SectionCard
          tone="teal"
          icon={<Calendar className="h-4.5 w-4.5" />}
          title="Schüler-Portal: Wunsch-Zeitfenster & Verfügbarkeiten"
          subtitle="Steuert, ob Fahrschüler im Portal ihre eigenen Wunschzeiten, verfügbaren Fenster und Sperrzeiten bearbeiten dürfen."
          action={
            canManageSchool ? (
              <button
                type="button"
                disabled={savingPortalAvailability}
                onClick={() => void handleSavePortalAvailability()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingPortalAvailability ? 'Speichere…' : 'Portal-Regel speichern'}</span>
              </button>
            ) : undefined
          }
        >
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
            <input
              type="checkbox"
              disabled={!canManageSchool}
              checked={allowStudentPreferredSlotsDraft}
              onChange={(e) => setAllowStudentPreferredSlotsDraft(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-500 disabled:opacity-50"
            />
            <span>
              <strong className="block text-slate-900">
                Schüler dürfen Wunsch-Zeitfenster &amp; Verfügbarkeiten im Portal selbst pflegen
              </strong>
              <span className="text-slate-600">
                Wenn deaktiviert, sind die Zeitfenster im Schüler-Portal schreibgeschützt und können nur noch durch Fahrlehrer oder Zuteiler geändert werden.
              </span>
            </span>
          </label>
        </SectionCard>

        <SectionCard
          tone="amber"
          icon={<FahrlgScaleIcon className="h-4.5 w-4.5" />}
          title="Gesetzlicher FahrlG-Tageslimit-Wächter (§ 28 FahrlG & ArbZG)"
          subtitle="Überwacht das gesetzliche 495-Min.-Tageslimit (11 EH à 45 Min.) & Pausenregeln in KI-Planer, Kalender & Nachrücker-Radar"
          action={
            canManageSchool ? (
              <button
                type="button"
                disabled={savingFahrlg}
                onClick={() => void handleSaveFahrlg()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                <FahrlgSaveIcon className="h-3.5 w-3.5" />
                <span>{savingFahrlg ? 'Speichere…' : 'Compliance speichern'}</span>
              </button>
            ) : undefined
          }
        >
          {!canManageSchool && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <FahrlgShieldIcon className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Hinweis: Diese gesetzlichen Schwellenwerte gelten schulweit und können nur durch
                die Fahrschulleitung (<code>school_admin</code>) geändert werden.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
              <input
                type="checkbox"
                disabled={!canManageSchool}
                checked={fahrlgDraft.enforceFahrlgLimit}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setFahrlgDraft((prev) => ({
                    ...prev,
                    enforceFahrlgLimit: checked,
                    maxDailyPracticalMinutes: checked
                      ? Math.min(FAHRLG_LEGAL_MAX_DAILY_MINUTES, prev.maxDailyPracticalMinutes)
                      : prev.maxDailyPracticalMinutes,
                  }));
                }}
                className="mt-0.5 rounded border-slate-300 text-amber-700 focus:ring-amber-600"
              />
              <span>
                <strong className="block text-slate-900">
                  § 28 FahrlG Tageslimit überwachen (max. 495 Min. / Tag)
                </strong>
                <span className="text-slate-600">
                  Begrenzt automatische und manuelle Fahrstunden pro Fahrlehrer auf höchstens 495
                  Minuten (11 × 45 Min.) über alle Filialen hinweg.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
              <input
                type="checkbox"
                disabled={!canManageSchool}
                checked={fahrlgDraft.countPracticalExamsIn495Limit}
                onChange={(e) =>
                  setFahrlgDraft((prev) => ({
                    ...prev,
                    countPracticalExamsIn495Limit: e.target.checked,
                  }))
                }
                className="mt-0.5 rounded border-slate-300 text-amber-700 focus:ring-amber-600"
              />
              <span>
                <strong className="block text-slate-900">
                  Praktische Prüfungen (TÜV/DEKRA) mitzählen
                </strong>
                <span className="text-slate-600">
                  Bezieht Prüfungsfahrten direkt in die 495-Min.-Tagesbilanz ein (Aufwärmfahrten
                  zählen immer als praktischer Unterricht).
                </span>
              </span>
            </label>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Max. Praxiszeit / Tag (Min.)
              </label>
              <input
                type="number"
                disabled={!canManageSchool}
                min={45}
                max={fahrlgDraft.enforceFahrlgLimit ? FAHRLG_LEGAL_MAX_DAILY_MINUTES : 720}
                step={15}
                value={fahrlgDraft.maxDailyPracticalMinutes}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10) || 495;
                  setFahrlgDraft((prev) => ({
                    ...prev,
                    maxDailyPracticalMinutes: prev.enforceFahrlgLimit
                      ? Math.min(FAHRLG_LEGAL_MAX_DAILY_MINUTES, Math.max(45, val))
                      : Math.min(720, Math.max(45, val)),
                  }));
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold disabled:bg-slate-50"
              />
              <span className="mt-1 block text-[11px] text-slate-500">
                Entspricht {(fahrlgDraft.maxDailyPracticalMinutes / 45).toFixed(1).replace('.0', '')}{' '}
                Einheiten à 45 Min. (Ampel Gelb ab 405 Min.)
              </span>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Durchsetzungs-Modus
              </label>
              <select
                disabled={!canManageSchool}
                value={fahrlgDraft.fahrlgEnforcementMode}
                onChange={(e) =>
                  setFahrlgDraft((prev) => ({
                    ...prev,
                    fahrlgEnforcementMode: e.target.value as FahrlgEnforcementMode,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium disabled:bg-slate-50"
              >
                <option value="strict_block">
                  Strikte Blockade (strict_block – Empfohlen)
                </option>
                <option value="warn_only">
                  Warnung mit Bestätigung &amp; Audit (warn_only)
                </option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ArbZG-Pause ab / Dauer (&gt;6h)
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  disabled={!canManageSchool}
                  min={180}
                  max={600}
                  step={15}
                  value={fahrlgDraft.mandatoryBreakAfterMinutes}
                  onChange={(e) =>
                    setFahrlgDraft((prev) => ({
                      ...prev,
                      mandatoryBreakAfterMinutes: Math.max(
                        180,
                        Number.parseInt(e.target.value, 10) || 360,
                      ),
                    }))
                  }
                  title="Unterrichtsminuten bis Pausenpflicht (Standard 360 = 6h)"
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-50"
                />
                <input
                  type="number"
                  disabled={!canManageSchool}
                  min={15}
                  max={90}
                  step={5}
                  value={fahrlgDraft.mandatoryBreakDurationMinutes}
                  onChange={(e) =>
                    setFahrlgDraft((prev) => ({
                      ...prev,
                      mandatoryBreakDurationMinutes: Math.max(
                        15,
                        Number.parseInt(e.target.value, 10) || 30,
                      ),
                    }))
                  }
                  title="Erforderliche Pausenminuten (Standard 30)"
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-50"
                />
              </div>
              <span className="mt-1 block text-[11px] text-slate-500">
                Pausenlücken ab 15 Min. werden angerechnet
              </span>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ArbZG-Pause lang ab / Dauer (&gt;9h)
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  disabled={!canManageSchool}
                  min={360}
                  max={720}
                  step={15}
                  value={fahrlgDraft.mandatoryBreakLongAfterMinutes}
                  onChange={(e) =>
                    setFahrlgDraft((prev) => ({
                      ...prev,
                      mandatoryBreakLongAfterMinutes: Math.max(
                        360,
                        Number.parseInt(e.target.value, 10) || 540,
                      ),
                    }))
                  }
                  title="Unterrichtsminuten für lange Pause (Standard 540 = 9h)"
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-50"
                />
                <input
                  type="number"
                  disabled={!canManageSchool}
                  min={15}
                  max={120}
                  step={5}
                  value={fahrlgDraft.mandatoryBreakLongDurationMinutes}
                  onChange={(e) =>
                    setFahrlgDraft((prev) => ({
                      ...prev,
                      mandatoryBreakLongDurationMinutes: Math.max(
                        15,
                        Number.parseInt(e.target.value, 10) || 45,
                      ),
                    }))
                  }
                  title="Erforderliche lange Pausenminuten (Standard 45)"
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-50"
                />
              </div>
            </div>
          </div>
        </SectionCard>

        {/* 2. Dunkelheits-Automatik für Nachtfahrten (#6) */}
        <SectionCard
          tone="indigo"
          icon={<Moon className="h-4.5 w-4.5" />}
          title="Dunkelheits-Automatik für Nachtfahrten (§ 5 FahrschAusbO)"
          subtitle="Steuert anhand astronomischer Zeiten (Koordinaten & Datum), ab wann Nachtfahrten in KI-Planung & Kalender zulässig sind."
          action={
            canManageSchool ? (
              <button
                type="button"
                disabled={savingNightRules}
                onClick={() => void handleSaveNightRules()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingNightRules ? 'Speichere…' : 'Nachtfahrt-Regel speichern'}</span>
              </button>
            ) : undefined
          }
        >
          {(() => {
            const refCoords = resolveSchoolReferenceCoords(workspace.branches);
            const preview = calculateDarknessWindow(
              todayIso(),
              refCoords.lat,
              refCoords.lng,
              { mode: nightModeDraft, offsetMinutes: nightOffsetDraft },
            );
            return (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Beginn der Nachtfahrt-Zeit
                    </label>
                    <select
                      disabled={!canManageSchool}
                      value={nightModeDraft}
                      onChange={(e) => setNightModeDraft(e.target.value as NightRideRuleMode)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs disabled:bg-slate-50"
                    >
                      <option value="after_civil_dusk">
                        Ab bürgerlicher Abenddämmerung (ca. 30–35 Min. nach Sonnenuntergang · Empfohlen)
                      </option>
                      <option value="after_sunset">
                        Ab astronomischem Sonnenuntergang
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Sicherheits-Puffer / Offset (Min., −60 bis +60)
                    </label>
                    <input
                      type="number"
                      disabled={!canManageSchool}
                      min={-60}
                      max={60}
                      step={5}
                      value={nightOffsetDraft}
                      onChange={(e) =>
                        setNightOffsetDraft(Number.parseInt(e.target.value, 10) || 0)
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs disabled:bg-slate-50"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-[11px] text-indigo-950">
                  <Moon className="h-3.5 w-3.5 text-indigo-700" />
                  <span>
                    <strong>Vorschau heute ({formatDateDe(todayIso())}):</strong>{' '}
                    Sonnenuntergang {preview.sunset} Uhr · Bürgerl. Dämmerung {preview.civilDusk}{' '}
                    Uhr → <strong>Nachtfahrten ab {preview.eveningDarkFrom} Uhr</strong>{' '}
                    (bzw. morgens bis {preview.morningDarkUntil} Uhr)
                  </span>
                </div>
              </div>
            );
          })()}
        </SectionCard>

        {/* 3. Sonderfahrten-Ketten-Optimierer & Blockungs-Regel (#6) */}
        <SectionCard
          tone="emerald"
          icon={<Layers className="h-4.5 w-4.5" />}
          title="Sonderfahrten-Ketten & Blockungs-Regel (Überland, Autobahn & Nacht)"
          subtitle="Definiert bevorzugte Blockgrößen (à 45 Min.) für Sonderfahrten im KI-Planer und als Schnell-Vorschlag im Termin-Dialog."
          action={
            canManageSchool ? (
              <button
                type="button"
                disabled={savingSpecialChains}
                onClick={() => void handleSaveSpecialChains()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingSpecialChains ? 'Speichere…' : 'Blockungs-Regeln speichern'}</span>
              </button>
            ) : undefined
          }
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-emerald-200/80 bg-white/90 p-3">
                <div className="mb-1 font-semibold text-slate-800">Überlandfahrt (Soll Kl. B: 5)</div>
                <p className="mb-2 text-[11px] text-slate-500">
                  Bevorzugte Einheiten pro Block (Empfehlung: 2–3 Einh.)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SPECIAL_RIDE_UNIT_RANGES.overland.map((u) => {
                    const active = specialChainsDraft.overlandPreferredUnits === u;
                    return (
                      <button
                        key={u}
                        type="button"
                        disabled={!canManageSchool}
                        onClick={() =>
                          setSpecialChainsDraft((prev) => ({
                            ...prev,
                            overlandPreferredUnits: u,
                          }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          active
                            ? 'border-emerald-700 bg-emerald-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-emerald-50'
                        }`}
                      >
                        {u} ({u * 45} Min.)
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-sky-200/80 bg-white/90 p-3">
                <div className="mb-1 font-semibold text-slate-800">Autobahnfahrt (Soll Kl. B: 4)</div>
                <p className="mb-2 text-[11px] text-slate-500">
                  Bevorzugte Einheiten pro Block (Empfehlung: 2 Einh.)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SPECIAL_RIDE_UNIT_RANGES.highway.map((u) => {
                    const active = specialChainsDraft.highwayPreferredUnits === u;
                    return (
                      <button
                        key={u}
                        type="button"
                        disabled={!canManageSchool}
                        onClick={() =>
                          setSpecialChainsDraft((prev) => ({
                            ...prev,
                            highwayPreferredUnits: u,
                          }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          active
                            ? 'border-sky-700 bg-sky-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-sky-50'
                        }`}
                      >
                        {u} ({u * 45} Min.)
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-indigo-200/80 bg-white/90 p-3">
                <div className="mb-1 font-semibold text-slate-800">Nachtfahrt (Soll Kl. B: 3)</div>
                <p className="mb-2 text-[11px] text-slate-500">
                  Bevorzugte Einheiten im Dunkelfenster (Empfehlung: 2–3 Einh.)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SPECIAL_RIDE_UNIT_RANGES.night.map((u) => {
                    const active = specialChainsDraft.nightPreferredUnits === u;
                    return (
                      <button
                        key={u}
                        type="button"
                        disabled={!canManageSchool}
                        onClick={() =>
                          setSpecialChainsDraft((prev) => ({
                            ...prev,
                            nightPreferredUnits: u,
                          }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          active
                            ? 'border-indigo-700 bg-indigo-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-indigo-50'
                        }`}
                      >
                        {u} ({u * 45} Min.)
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Planungs-Modus im KI-Planer
                </label>
                <select
                  disabled={!canManageSchool}
                  value={specialChainsDraft.specialRideChainMode}
                  onChange={(e) =>
                    setSpecialChainsDraft((prev) => ({
                      ...prev,
                      specialRideChainMode: e.target.value as SpecialRideChainMode,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs disabled:bg-slate-50"
                >
                  <option value="prefer_bundled">
                    Bevorzugt gebündelt (Standard) – bevorzugt Blöcke, erlaubt bei knappen Fenstern Einzelstunden
                  </option>
                  <option value="strict_bundled">
                    Strikt gebündelt – nur konfigurierte Blockgrößen (bzw. verbleibende Rest-Einheiten)
                  </option>
                </select>
              </div>
              <div className="flex items-center rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-950">
                <span>
                  <strong>Ketten-Vorschau (Klasse B / B197):</strong> Überland{' '}
                  {buildSpecialRidePackagePlan(5, specialChainsDraft.overlandPreferredUnits).join(' + ')}{' '}
                  Einh. · Autobahn{' '}
                  {buildSpecialRidePackagePlan(4, specialChainsDraft.highwayPreferredUnits).join(' + ')}{' '}
                  Einh. · Nacht{' '}
                  {buildSpecialRidePackagePlan(3, specialChainsDraft.nightPreferredUnits).join(' + ')}{' '}
                  Einh.
                </span>
              </div>
            </div>
          </div>
        </SectionCard>
          </>
        )}
        </>
      )}

      {rulesTab === 'blocked' && (
        <SectionCard
          tone="rose"
          icon={<CalendarOff className="h-4.5 w-4.5" />}
          title="Urlaube & individuelle Sperrtage"
          subtitle="Blockieren reguläre Planungen im Kalender und in der KI-Planung."
          action={
            schoolInstructors.length > 1 ? (
              <button
                type="button"
                onClick={() => openHandoffAssistant()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                <span>Vertretungs-Übergabe</span>
              </button>
            ) : undefined
          }
        >
          {recentAbsenceRange && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <span>
                <strong>{recentAbsenceRange.label}</strong> (
                {formatDateDe(recentAbsenceRange.startDate)} –{' '}
                {formatDateDe(recentAbsenceRange.endDate)}) eingetragen. Sollen Favoriten oder
                betroffene Schüler für diese Zeit an eine Vertretung übergeben werden?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openHandoffAssistant(recentAbsenceRange.startDate, recentAbsenceRange.endDate)
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>Übergabe starten</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRecentAbsenceRange(null)}
                  className="rounded-lg px-2 py-1 text-amber-800 hover:bg-amber-100"
                >
                  Später
                </button>
              </div>
            </div>
          )}
          <form
            onSubmit={(e) => void handleAddBlockedPeriod(e)}
            className="grid grid-cols-1 gap-2.5 rounded-xl border border-rose-200/70 bg-rose-50/30 p-3.5 sm:grid-cols-5"
          >
            <input
              type="date"
              required
              value={bpStart}
              onChange={(e) => {
                setBpStart(e.target.value);
                if (!bpEnd) setBpEnd(e.target.value);
              }}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="date"
              required
              value={bpEnd}
              onChange={(e) => setBpEnd(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={bpReason}
              onChange={(e) =>
                setBpReason(e.target.value as 'vacation' | 'sick' | 'holiday' | 'other')
              }
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="vacation">Urlaub</option>
              <option value="sick">Krankheit</option>
              <option value="holiday">Eigener Feiertag</option>
              <option value="other">Sonstige Abwesenheit</option>
            </select>
            <input
              type="text"
              placeholder="Bezeichnung (z. B. Sommerurlaub)"
              value={bpLabel}
              onChange={(e) => setBpLabel(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
            >
              Eintragen
            </button>
          </form>

          <div className="mt-4 divide-y divide-slate-100 text-xs">
            {workspace.blockedPeriods.length === 0 ? (
              <p className="py-4 text-center text-slate-500">
                Aktuell keine individuellen Sperrzeiten eingetragen.
              </p>
            ) : (
              workspace.blockedPeriods.map((bp) => (
                <div key={bp.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-800">
                      {bp.reason === 'vacation'
                        ? 'Urlaub'
                        : bp.reason === 'sick'
                          ? 'Krankheit'
                          : bp.reason === 'holiday'
                            ? 'Feiertag'
                            : 'Abwesenheit'}
                    </span>
                    <span className="font-semibold text-slate-900">{bp.label}</span>
                    <span className="text-slate-500">
                      ({formatDateDe(bp.startDate)}
                      {bp.endDate !== bp.startDate ? ` – ${formatDateDe(bp.endDate)}` : ''})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {schoolInstructors.length > 1 &&
                      (bp.reason === 'vacation' || bp.reason === 'sick') && (
                        <button
                          type="button"
                          onClick={() => openHandoffAssistant(bp.startDate, bp.endDate)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          <span>Übergabe</span>
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => void deleteBlockedPeriod(bp.id)}
                      className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </SectionCard>
      )}

      {rulesTab === 'topics' && (() => {
        const customForCategory: LessonTopicTemplateDto[] = (workspace.topicTemplates ?? [])
          .filter((t) => t.category === selectedTopicCat)
          .slice()
          .sort((a, b) => a.sortOrder - b.sortOrder);
        const builtInForCategory = BUILT_IN_LESSON_TOPICS[selectedTopicCat] ?? [];

        const handleCreateTemplate = async (e: React.FormEvent) => {
          e.preventDefault();
          const clean = newTemplateTitle.trim();
          if (clean.length < 2 || !canEditTopicTemplates || savingTemplate) return;
          setSavingTemplate(true);
          try {
            await createTopicTemplate({ category: selectedTopicCat, title: clean });
            setNewTemplateTitle('');
            pushToast('success', 'Themen-Vorlage hinzugefügt.');
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Vorlage konnte nicht gespeichert werden.',
            );
          } finally {
            setSavingTemplate(false);
          }
        };

        const handleMoveTemplate = async (index: number, delta: -1 | 1) => {
          const targetIdx = index + delta;
          if (targetIdx < 0 || targetIdx >= customForCategory.length) return;
          const ordered = customForCategory.slice();
          const [moved] = ordered.splice(index, 1);
          ordered.splice(targetIdx, 0, moved);
          setBusyTemplateId(moved.id);
          try {
            await reorderTopicTemplates({
              category: selectedTopicCat,
              orderedIds: ordered.map((t) => t.id),
            });
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Reihenfolge konnte nicht gespeichert werden.',
            );
          } finally {
            setBusyTemplateId(null);
          }
        };

        const handleSaveTemplateEdit = async (templateId: string) => {
          const clean = editingTemplateTitle.trim();
          if (clean.length < 2) {
            pushToast('error', 'Titel muss mindestens 2 Zeichen lang sein.');
            return;
          }
          setBusyTemplateId(templateId);
          try {
            await updateTopicTemplate(templateId, { title: clean });
            setEditingTemplateId(null);
            pushToast('success', 'Vorlage aktualisiert.');
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.',
            );
          } finally {
            setBusyTemplateId(null);
          }
        };

        const handleDeleteTemplate = async (templateId: string) => {
          setBusyTemplateId(templateId);
          try {
            await deleteTopicTemplate(templateId);
            pushToast('info', 'Themen-Vorlage entfernt.');
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Löschen fehlgeschlagen.',
            );
          } finally {
            setBusyTemplateId(null);
          }
        };

        return (
          <SectionCard
            tone="teal"
            icon={<BookOpen className="h-4.5 w-4.5" />}
            title="Themen-Vorlagen je Fahrstunden-Kategorie"
            subtitle="One-Tap-Chips für den Termin-Dialog und die Schnellbearbeitung im Kalender (pro Fahrschule verwaltet)."
          >
            <div className="space-y-4">
              {!canEditTopicTemplates && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>
                    Schreibgeschützte Ansicht: Als Zuteiler können Sie alle Vorlagen in Terminen
                    per One-Tap wählen; das Bearbeiten oder Löschen ist Fahrlehrern und der
                    Fahrschulleitung vorbehalten.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {ALL_RIDE_CATEGORIES.map((cat) => {
                  const count = (workspace.topicTemplates ?? []).filter(
                    (t) => t.category === cat,
                  ).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedTopicCat(cat);
                        setEditingTemplateId(null);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        selectedTopicCat === cat
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{RIDE_CATEGORY_LABELS[cat]}</span>
                      {count > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                            selectedTopicCat === cat
                              ? 'bg-white/20 text-white'
                              : 'bg-teal-50 text-teal-800'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {canEditTopicTemplates && (
                <form
                  onSubmit={(e) => void handleCreateTemplate(e)}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3"
                >
                  <input
                    type="text"
                    minLength={2}
                    maxLength={160}
                    value={newTemplateTitle}
                    onChange={(e) => setNewTemplateTitle(e.target.value)}
                    placeholder={`Neue Vorlage für ${RIDE_CATEGORY_LABELS[selectedTopicCat]} (z. B. Kreisel B20)`}
                    className="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingTemplate || newTemplateTitle.trim().length < 2}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {savingTemplate ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    <span>Vorlage hinzufügen</span>
                  </button>
                </form>
              )}

              <div className="space-y-2">
                <h4 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  Eigene Fahrschul-Vorlagen ({customForCategory.length})
                </h4>
                {customForCategory.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-3 text-xs text-slate-500">
                    Für „{RIDE_CATEGORY_LABELS[selectedTopicCat]}“ sind noch keine eigenen
                    Schul-Vorlagen hinterlegt.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {customForCategory.map((tmpl, idx) => {
                      const isEditing = editingTemplateId === tmpl.id;
                      const isBusy = busyTemplateId === tmpl.id;
                      return (
                        <div
                          key={tmpl.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5"
                        >
                          {isEditing ? (
                            <div className="flex flex-1 flex-wrap items-center gap-2">
                              <input
                                type="text"
                                minLength={2}
                                maxLength={160}
                                value={editingTemplateTitle}
                                onChange={(e) => setEditingTemplateTitle(e.target.value)}
                                className="min-w-[200px] flex-1 rounded-lg border border-teal-400 px-2.5 py-1 text-sm"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveTemplateEdit(tmpl.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Speichern</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTemplateId(null)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Abbrechen</span>
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="text-sm font-medium text-slate-800">
                                {tmpl.title}
                              </span>
                              {canEditTopicTemplates && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isBusy || idx === 0}
                                    onClick={() => void handleMoveTemplate(idx, -1)}
                                    title="Nach oben"
                                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy || idx === customForCategory.length - 1}
                                    onClick={() => void handleMoveTemplate(idx, 1)}
                                    title="Nach unten"
                                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setEditingTemplateId(tmpl.id);
                                      setEditingTemplateTitle(tmpl.title);
                                    }}
                                    title="Bearbeiten"
                                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleDeleteTemplate(tmpl.id)}
                                    title="Löschen"
                                    className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="mb-1.5 text-xs font-semibold text-slate-700">
                  Integrierte Standard-Chips für „{RIDE_CATEGORY_LABELS[selectedTopicCat]}“
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {builtInForCategory.map((item) => (
                    <span
                      key={item}
                      className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </SectionCard>
        );
      })()}

      {rulesTab === 'traffic' && <TrafficProfileEditorCard />}

      <Modal
        isOpen={vehModalOpen}
        title={editingVeh ? 'Fahrzeug / Gespann-Komponente bearbeiten' : 'Neues Fahrzeug anlegen'}
        onClose={() => setVehModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveVehicle(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fahrzeugkennung / Kennzeichen *
              </label>
              <input
                type="text"
                required
                value={vehCode}
                onChange={(e) => setVehCode(e.target.value)}
                placeholder="z. B. SR-FS 101"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Beschreibung
              </label>
              <input
                type="text"
                value={vehLabel}
                onChange={(e) => setVehLabel(e.target.value)}
                placeholder="z. B. VW Golf / Anhänger / Motorrad"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Fahrzeugtyp / Kategorie (mit Symbol) *
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ALL_VEHICLE_TYPES.map((vt) => {
                  const selected = vehType === vt;
                  return (
                    <button
                      key={vt}
                      type="button"
                      onClick={() => handleVehTypeChange(vt)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-600/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <VehicleTypeIcon vehicleType={vt} className="h-4 w-4 shrink-0" />
                      <span className="truncate">{VEHICLE_TYPE_LABELS[vt]}</span>
                    </button>
                  );
                })}
              </div>
              {vehType === 'motorcycle' && (
                <p className="mt-1.5 text-[11px] text-amber-800">
                  Hinweis: Motorrad-Termine belegen im Kalender und in der KI-Planung automatisch
                  ein freies Begleitfahrzeug (PKW, Schalter oder Automatik).
                </p>
              )}
              {vehType === 'trailer' && (
                <p className="mt-1.5 text-[11px] text-slate-600">
                  Hinweis: Erforderlich für die 5 BE-Sonderfahrten (3× Überland, 1× Autobahn, 1×
                  Nacht). Das Zugfahrzeug bleibt je nach Verfügbarkeit flexibel.
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Getriebeart *
              </label>
              <select
                value={vehTransmission}
                onChange={(e) => setVehTransmission(e.target.value as TransmissionType)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="manual">Schaltgetriebe (Schalter)</option>
                <option value="automatic">Automatikgetriebe (Automatik)</option>
                <option value="none">Kein Getriebe (Anhänger / Sonder)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Kompatible Führerscheinklassen *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_LICENSE_CLASSES.map((cls) => {
                const selected = vehCompatibleClasses.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleVehCompatibleClass(cls)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      selected
                        ? 'border-teal-600 bg-teal-50 text-teal-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cls}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Start- / Heimat-Filiale (Depot)
              </label>
              <select
                value={vehHomeBranchId}
                onChange={(e) => setVehHomeBranchId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Keine feste Filiale (Standard-Filiale nutzen)</option>
                {workspace.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Abstellort / Standort-Hinweis (optional)
              </label>
              <input
                type="text"
                value={vehHomeLocation}
                onChange={(e) => setVehHomeLocation(e.target.value)}
                placeholder="z. B. Anhänger-Stellplatz Nord"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {schoolInstructors.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Stamm-Fahrlehrer (optional)
              </label>
              <select
                value={vehDefaultInstructorId}
                onChange={(e) => setVehDefaultInstructorId(e.target.value)}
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

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Fahrzeug-Verfügbarkeit / Teilen zwischen Kollegen
            </label>
            <select
              value={vehAvailabilityMode}
              onChange={(e) => setVehAvailabilityMode(e.target.value as VehicleAvailabilityMode)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
            >
              <option value="unrestricted">Uneingeschränkt (ganzer Fahrschul-Pool)</option>
              <option value="scheduled_windows">
                Feste Zeitfenster / Rhythmus-Teilung (z. B. 2-Wochen-Wechsel)
              </option>
            </select>
            <p className="mt-1 text-[10.5px] text-slate-500">
              Detaillierte Wochenmuster, 2-Wochen-Assistent &amp; Tagesausnahmen lassen sich direkt
              über „Verfügbarkeit / Teilen“ an der Fahrzeugkarte pflegen.
            </p>
          </div>

          <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
            <label className="flex cursor-pointer items-start gap-2 text-xs font-semibold text-indigo-950">
              <input
                type="checkbox"
                checked={vehRequiresPaired}
                onChange={(e) => setVehRequiresPaired(e.target.checked)}
                className="mt-0.5"
              />
              <span className="flex items-center gap-1.5">
                <Link2 className="h-4 w-4 text-indigo-700" />
                <span>
                  Benötigt festes Begleit-/Partnerfahrzeug (z. B. Anhänger/Motorrad + PKW)
                </span>
              </span>
            </label>
            {vehRequiresPaired && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Erforderliche Partner-Kategorie
                  </label>
                  <select
                    value={vehPairedCategory}
                    onChange={(e) =>
                      setVehPairedCategory(e.target.value as PairedVehicleCategory)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="motorcycle_chase">Begleitfahrzeug Motorrad (PKW)</option>
                    <option value="car">Beliebiger PKW (Schalter oder Automatik)</option>
                    <option value="car_manual">PKW Schaltgetriebe</option>
                    <option value="car_automatic">PKW Automatik</option>
                    <option value="support_vehicle">Begleit-/Supportfahrzeug</option>
                    <option value="trailer">Anhänger</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Bevorzugtes Partnerfahrzeug (optional fest)
                  </label>
                  <select
                    value={vehPairedVehicleId}
                    onChange={(e) => setVehPairedVehicleId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">Automatisch aus passender Kategorie wählen</option>
                    {workspace.vehicles
                      .filter((cand) => !editingVeh || cand.id !== editingVeh.id)
                      .map((cand) => (
                        <option key={cand.id} value={cand.id}>
                          {cand.code} · {cand.label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <label className="flex cursor-pointer items-start gap-2 text-xs font-medium text-slate-800">
              <input
                type="checkbox"
                checked={vehUsedPrivately}
                onChange={(e) => setVehUsedPrivately(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Wird auch privat genutzt (erste Fahrt des Tages ab Fahrlehrer-Wohnort, Feierabend
                Richtung Wohnort)
              </span>
            </label>
            {vehUsedPrivately && !hasInstructorHome && (
              <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 ring-1 ring-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  Warnung: Oben ist noch kein Fahrlehrer-Wohnort hinterlegt. Solange kein Wohnort
                  gespeichert ist, startet die Planung automatisch ab der gewählten bzw.
                  Standard-Filiale.
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nächste HU / AU oder Inspektion fällig am (optional)
              </label>
              <input
                type="date"
                value={vehNextInspectionDueDate}
                onChange={(e) => setVehNextInspectionDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <p className="mt-1 text-[10.5px] text-slate-500">
                30 Tage vorher erscheint im Fuhrpark-Panel ein Hinweis-Badge.
              </p>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-3">
            <label className="flex cursor-pointer items-start gap-2 text-xs font-semibold text-sky-950">
              <input
                type="checkbox"
                checked={vehIsElectric}
                onChange={(e) => setVehIsElectric(e.target.checked)}
                className="mt-0.5"
              />
              <span className="flex items-center gap-1.5">
                <BatteryCharging className="h-4 w-4 text-sky-700" />
                <span>Elektrofahrzeug (E-Auto) mit Ladefenster- &amp; Reichweitenregeln</span>
              </span>
            </label>

            {vehIsElectric && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Max. durchgehende Fahrzeit (Min.; 0 = aus)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={vehMaxConsecutiveDriveMinutes}
                    onChange={(e) => setVehMaxConsecutiveDriveMinutes(e.target.value)}
                    placeholder="z. B. 270 (6×45 Min.)"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Erforderliche Ladepause (Min.)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={480}
                    value={vehRequiredChargeDurationMinutes}
                    onChange={(e) => setVehRequiredChargeDurationMinutes(e.target.value)}
                    placeholder="z. B. 45"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Saison-Profil (Winter = −20 % Fahrzeit)
                  </label>
                  <select
                    value={vehElectricSeasonProfile}
                    onChange={(e) =>
                      setVehElectricSeasonProfile(e.target.value as ElectricSeasonProfile)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="summer">Sommer-Profil (100 %)</option>
                    <option value="winter">Winter-Profil (−20 % Puffer)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Bevorzugter Ladeort (Filiale oder Sonderort)
                  </label>
                  <select
                    value={
                      workspace.branches.some((b) => b.id === vehPreferredChargingLocation)
                        ? vehPreferredChargingLocation
                        : vehPreferredChargingLocation
                          ? '__custom__'
                          : ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        if (
                          !vehPreferredChargingLocation ||
                          workspace.branches.some((b) => b.id === vehPreferredChargingLocation)
                        ) {
                          setVehPreferredChargingLocation('Schnellladepark');
                        }
                      } else {
                        setVehPreferredChargingLocation(val);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Heimat-/Standard-Filiale nutzen</option>
                    {workspace.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        Filiale {b.name} (Wallbox)
                      </option>
                    ))}
                    <option value="__custom__">Eigener Schnellladepark / Adresse…</option>
                  </select>
                  {vehPreferredChargingLocation &&
                    !workspace.branches.some((b) => b.id === vehPreferredChargingLocation) && (
                      <input
                        type="text"
                        value={vehPreferredChargingLocation}
                        onChange={(e) => setVehPreferredChargingLocation(e.target.value)}
                        placeholder="z. B. Schnellladepark Autobahnausfahrt"
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    )}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-700">Kartenfarbe:</span>
            {VEHICLE_COLOR_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setVehColor(c)}
                className={`h-6 w-6 rounded-full border-2 transition-transform ${
                  vehColor.toLowerCase() === c.toLowerCase()
                    ? 'scale-110 border-slate-900'
                    : 'border-white ring-1 ring-slate-200'
                }`}
                style={{ backgroundColor: c }}
                aria-label={`Farbe ${c}`}
              />
            ))}
          </div>

          <div className="flex items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={vehDefault}
                onChange={(e) => setVehDefault(e.target.checked)}
              />
              Standard für diese Getriebeart
            </label>
            <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={vehActive}
                onChange={(e) => setVehActive(e.target.checked)}
              />
              Aktiv
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setVehModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              Speichern
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={handoffOpen}
        title="Vertretungs-Übergabe (Urlaub / Krankheit)"
        subtitle={`Schüler-Favoriten temporär an einen Kollegen der Fahrschule übergeben`}
        onClose={() => setHandoffOpen(false)}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleApplyHandoff(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Vertretung (Kollege) *
              </label>
              <select
                required
                value={handoffSubstituteId}
                onChange={(e) => {
                  const nextSub = e.target.value;
                  setHandoffSubstituteId(nextSub);
                  if (nextSub) {
                    void loadHandoffSuggestions(handoffRangeStart, handoffRangeEnd, nextSub);
                  }
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Bitte wählen…</option>
                {schoolInstructors
                  .filter((inst) => inst.id !== workspace.instructorProfile.id && inst.isActive)
                  .map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Abwesenheit von
              </label>
              <input
                type="date"
                value={handoffRangeStart}
                onChange={(e) => setHandoffRangeStart(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Abwesenheit bis
              </label>
              <input
                type="date"
                value={handoffRangeEnd}
                onChange={(e) => setHandoffRangeEnd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!handoffSubstituteId || handoffLoading}
              onClick={() =>
                void loadHandoffSuggestions(
                  handoffRangeStart,
                  handoffRangeEnd,
                  handoffSubstituteId,
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {handoffLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Schülerliste aktualisieren</span>
            </button>
            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setHandoffSelectedIds(handoffSuggestions.map((s) => s.id))}
                className="font-medium text-teal-700 hover:underline"
              >
                Alle wählen
              </button>
              <button
                type="button"
                onClick={() => setHandoffSelectedIds([])}
                className="font-medium text-slate-500 hover:underline"
              >
                Keine
              </button>
            </div>
          </div>

          <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
            {handoffLoading ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Ermittle betroffene Schüler…
              </div>
            ) : handoffSuggestions.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Keine aktiven Schüler für die Übergabe gefunden.
              </div>
            ) : (
              handoffSuggestions.map((stu) => {
                const checked = handoffSelectedIds.includes(stu.id);
                return (
                  <label
                    key={stu.id}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                      checked
                        ? 'border-teal-300 bg-white text-slate-900'
                        : 'border-transparent bg-white/70 text-slate-600'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setHandoffSelectedIds((prev) =>
                            prev.includes(stu.id)
                              ? prev.filter((id) => id !== stu.id)
                              : [...prev, stu.id],
                          )
                        }
                      />
                      <span className="font-semibold">{stu.fullName}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {stu.licenseClass}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      {stu.hasPlannedRideInRange && (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          Termin im Zeitraum
                        </span>
                      )}
                      {stu.isFavoriteOfAbsent && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          Eigener Favorit
                        </span>
                      )}
                      {stu.alreadyFavoriteForSubstitute && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Bereits bei Vertretung
                        </span>
                      )}
                    </span>
                  </label>
                );
              })
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setHandoffOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={!handoffSubstituteId || handoffSelectedIds.length === 0 || handoffApplying}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <UserCheck className="h-4 w-4" />
              <span>
                {handoffApplying
                  ? 'Übertrage…'
                  : `Ausgewählte (${handoffSelectedIds.length}) übergeben`}
              </span>
            </button>
          </div>
        </form>
      </Modal>
      <VehicleBlockerModal
        isOpen={vehBlockerModalState.isOpen}
        initialBlocker={vehBlockerModalState.blocker}
        prefillVehicleId={vehBlockerModalState.prefillVehicleId}
        prefillBlockType={vehBlockerModalState.prefillBlockType}
        onClose={() => setVehBlockerModalState({ isOpen: false, blocker: null })}
      />
      <VehicleAvailabilityModal
        isOpen={Boolean(availabilityModalVehicle)}
        vehicle={availabilityModalVehicle}
        onClose={() => setAvailabilityModalVehicle(null)}
      />
    </div>
  );
};
