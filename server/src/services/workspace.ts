import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  AccountStatus,
  AvailabilityDropoffLocationType,
  AvailabilityPickupLocationType,
  AvailabilityPriority,
  AvailabilitySlotDto,
  AiPlanningBatchDto,
  B197ExamGuardMode,
  BillingSyncStatus,
  BlockedPeriodDto,
  BranchDto,
  CancellationActor,
  DaySchedule,
  DrivingSchoolDto,
  ElectricSeasonProfile,
  ExamSessionDto,
  ExternalStudentBusySlot,
  ExternalVehicleBusySlot,
  FahrlgEnforcementMode,
  GermanState,
  InstructorLiveStatus,
  InstructorProfileDto,
  InstructorWorkspaceDto,
  InviteDeliveryStatus,
  LessonStatus,
  LessonTopicTemplateDto,
  LicenseClass,
  PlannedRideDto,
  PracticalExamStatus,
  RideCategory,
  RideTransmissionType,
  RoutingSettings,
  ScheduleTimeBlockDto,
  SchoolHolidayPeriodDto,
  SchoolInstructorSummaryDto,
  SignatureStatus,
  SpecialLocationDto,
  SpecialRideChainMode,
  StandbyRadarCandidateSummaryDto,
  StudentCompetencyCheckDto,
  StudentDto,
  StudentIntensivePeriodDto,
  StudentRideBuddyDto,
  StudentSavedLocationDto,
  StudentStatus,
  SupportedLanguage,
  TrafficProfileDto,
  TrainingStatus,
  TransmissionType,
  UserRole,
  VehicleAvailabilityMode,
  VehicleAvailabilityRuleDto,
  VehicleBlockedPeriodDto,
  VehicleDto,
  VehicleType,
  WeekdayKey,
  WorkRulesDto,
} from '../types.js';
import {
  DEFAULT_COMPETENCY_AREAS,
  loadStudentCompetencyChecksByStudentIds,
  normalizeCompetencyAreasConfig,
} from './competencies.js';
import { resolveAvailabilityPriority } from './availabilityWindows.js';
import { loadSchoolCancellationPolicy } from './cancellationPolicies.js';
import {
  loadUserPreferredLanguage,
  normalizeSupportedLanguage,
  resolveLessonTopicI18nKey,
} from './i18n.js';
import { getAiPlanningLimitsSnapshot } from './aiUsage.js';
import {
  computeStudentB197Progress,
  DEFAULT_B197_REQUIRED_MINUTES,
} from './b197Progress.js';
import { loadRecentAiPlanningBatches } from './aiPlanningBatches.js';
import { loadSchoolScheduleTimeBlocks } from './scheduleTimeBlocks.js';
import { loadSchoolExamSessions } from './examSessions.js';
import { extractFirstName, loadSchoolRideBuddies } from './rideBuddies.js';
import {
  sanitizeLegacyCustomLabel,
  sanitizeLegacyCustomNote,
} from './anonymizer.js';
import { decryptSecret } from './crypto.js';
import { addDays, formatIsoDate, normalizePgTime } from './dateUtils.js';
import {
  computeStudentExamCountdown,
  extractBerlinDateAndTime,
} from './examCountdown.js';
import { loadIntensivePeriodsByStudentIds } from './intensivePeriods.js';
import { getBerlinTodayIso } from './lessonStatus.js';
import {
  loadSchoolVehicleAvailabilityRules,
  vehicleAvailabilityToExternalBusySlots,
} from './vehicleAvailability.js';
import {
  loadSchoolVehicleBlockedPeriods,
  vehicleBlockersToExternalBusySlots,
} from './vehicleBlockers.js';
import {
  loadSchoolSpecialLocations,
  loadStudentSavedLocationsByStudentIds,
} from './studentLocations.js';
import { getRequiredSpecialUnits } from './trainingRules.js';
import { getRideUnitsCount, resolveRequiredVehicle } from './vehicles.js';
import {
  loadSchoolHolidayPeriods,
  loadSchoolTrafficProfile,
} from './trafficProfiles.js';

const DEFAULT_DAY_SCHEDULES: Record<WeekdayKey, DaySchedule> = {
  mon: { enabled: true, start: '08:00', end: '20:00' },
  tue: { enabled: true, start: '08:00', end: '20:00' },
  wed: { enabled: true, start: '08:00', end: '20:00' },
  thu: { enabled: true, start: '08:00', end: '20:00' },
  fri: { enabled: true, start: '08:00', end: '18:00' },
  sat: { enabled: false, start: '09:00', end: '14:00' },
  sun: { enabled: false, start: '09:00', end: '14:00' },
};

const DEFAULT_ROUTING: RoutingSettings = {
  enableExternalRouting: true,
  osrmBaseUrl: 'https://router.project-osrm.org',
  geocodingMode: 'address',
};

function extractPostalFromAddress(addr: string | null | undefined): string | undefined {
  if (!addr) return undefined;
  const m = addr.match(/\b(\d{5})\b/);
  return m?.[1];
}

export async function loadDrivingSchool(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<DrivingSchoolDto | null> {
  try {
    const res = await db.query<{
      id: string;
      name: string;
      address: string | null;
      dpa_accepted_at: Date | string | null;
      dpa_version: string | null;
      created_at: Date | string;
    }>(
      'SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools WHERE id = $1',
      [schoolId],
    );
    const row = res.rows[0];
    if (!row) return null;
    let avgUnitRevenueEur: number | null = null;
    try {
      const rateRes = await db.query<{ avg_unit_revenue_eur: string | number | null }>(
        'SELECT avg_unit_revenue_eur FROM driving_schools WHERE id = $1',
        [schoolId],
      );
      const rawRate = rateRes.rows[0]?.avg_unit_revenue_eur;
      if (rawRate !== null && rawRate !== undefined && Number.isFinite(Number(rawRate))) {
        avgUnitRevenueEur = Number(rawRate);
      }
    } catch {
      // Ignore if test mock or pre-023 schema omits avg_unit_revenue_eur
    }

    let enforceFahrlgLimit = true;
    let maxDailyPracticalMinutes = 495;
    let fahrlgEnforcementMode: FahrlgEnforcementMode = 'strict_block';
    let countPracticalExamsIn495Limit = true;
    let mandatoryBreakAfterMinutes = 360;
    let mandatoryBreakDurationMinutes = 30;
    let mandatoryBreakLongAfterMinutes = 540;
    let mandatoryBreakLongDurationMinutes = 45;

    try {
      const flRes = await db.query<{
        enforce_fahrlg_limit?: boolean | null;
        max_daily_practical_minutes?: number | null;
        fahrlg_enforcement_mode?: string | null;
        count_practical_exams_in_495_limit?: boolean | null;
        mandatory_break_after_minutes?: number | null;
        mandatory_break_duration_minutes?: number | null;
        mandatory_break_long_after_minutes?: number | null;
        mandatory_break_long_duration_minutes?: number | null;
      }>(
        `SELECT enforce_fahrlg_limit, max_daily_practical_minutes, fahrlg_enforcement_mode,
                count_practical_exams_in_495_limit, mandatory_break_after_minutes,
                mandatory_break_duration_minutes, mandatory_break_long_after_minutes,
                mandatory_break_long_duration_minutes
           FROM driving_schools
          WHERE id = $1`,
        [schoolId],
      );
      const fl = flRes.rows?.[0];
      if (fl) {
        if (typeof fl.enforce_fahrlg_limit === 'boolean') {
          enforceFahrlgLimit = fl.enforce_fahrlg_limit;
        }
        if (fl.max_daily_practical_minutes != null && Number.isFinite(Number(fl.max_daily_practical_minutes))) {
          maxDailyPracticalMinutes = Math.max(
            60,
            Math.min(enforceFahrlgLimit ? 495 : 720, Math.round(Number(fl.max_daily_practical_minutes))),
          );
        }
        if (fl.fahrlg_enforcement_mode === 'warn_only' || fl.fahrlg_enforcement_mode === 'strict_block') {
          fahrlgEnforcementMode = fl.fahrlg_enforcement_mode;
        }
        if (typeof fl.count_practical_exams_in_495_limit === 'boolean') {
          countPracticalExamsIn495Limit = fl.count_practical_exams_in_495_limit;
        }
        if (fl.mandatory_break_after_minutes != null) {
          mandatoryBreakAfterMinutes = Number(fl.mandatory_break_after_minutes);
        }
        if (fl.mandatory_break_duration_minutes != null) {
          mandatoryBreakDurationMinutes = Number(fl.mandatory_break_duration_minutes);
        }
        if (fl.mandatory_break_long_after_minutes != null) {
          mandatoryBreakLongAfterMinutes = Number(fl.mandatory_break_long_after_minutes);
        }
        if (fl.mandatory_break_long_duration_minutes != null) {
          mandatoryBreakLongDurationMinutes = Number(fl.mandatory_break_long_duration_minutes);
        }
      }
    } catch {
      // Ignore if test mock or pre-026 schema omits FahrlG compliance columns
    }

    let autoSlotSwapEnabled = false;
    let autoSlotSwapMaxCandidates = 3;
    let autoSlotSwapCutoffMinutes = 120;
    let autoSlotSwapWaiveFeeOnFill = true;
    let competencyAreas = DEFAULT_COMPETENCY_AREAS.map((a) => ({ ...a }));

    try {
      const extRes = await db.query<{
        auto_slot_swap_enabled?: boolean | null;
        auto_slot_swap_max_candidates?: number | null;
        auto_slot_swap_cutoff_minutes?: number | null;
        auto_slot_swap_waive_fee_on_fill?: boolean | null;
        competency_areas_config?: unknown;
      }>(
        `SELECT auto_slot_swap_enabled, auto_slot_swap_max_candidates,
                auto_slot_swap_cutoff_minutes, auto_slot_swap_waive_fee_on_fill,
                competency_areas_config
           FROM driving_schools
          WHERE id = $1`,
        [schoolId],
      );
      const ext = extRes.rows?.[0];
      if (ext) {
        if (typeof ext.auto_slot_swap_enabled === 'boolean') {
          autoSlotSwapEnabled = ext.auto_slot_swap_enabled;
        }
        if (
          ext.auto_slot_swap_max_candidates != null &&
          Number.isFinite(Number(ext.auto_slot_swap_max_candidates))
        ) {
          autoSlotSwapMaxCandidates = Math.max(
            1,
            Math.min(10, Math.round(Number(ext.auto_slot_swap_max_candidates))),
          );
        }
        if (
          ext.auto_slot_swap_cutoff_minutes != null &&
          Number.isFinite(Number(ext.auto_slot_swap_cutoff_minutes))
        ) {
          autoSlotSwapCutoffMinutes = Math.max(
            30,
            Math.round(Number(ext.auto_slot_swap_cutoff_minutes)),
          );
        }
        if (typeof ext.auto_slot_swap_waive_fee_on_fill === 'boolean') {
          autoSlotSwapWaiveFeeOnFill = ext.auto_slot_swap_waive_fee_on_fill;
        }
        if (ext.competency_areas_config !== undefined && ext.competency_areas_config !== null) {
          competencyAreas = normalizeCompetencyAreasConfig(ext.competency_areas_config);
        }
      }
    } catch {
      // Ignore if test mock or pre-033 schema omits auto_slot_swap / competency_areas columns
    }

    let nightRideRuleMode: 'after_sunset' | 'after_civil_dusk' = 'after_civil_dusk';
    let nightRideOffsetMinutes = 0;
    let reminder24hDefaultEnabled = true;
    let reminder2hDefaultEnabled = false;
    try {
      const ext218 = await db.query<{
        night_ride_rule_mode?: string | null;
        night_ride_offset_minutes?: number | null;
        reminder_24h_default_enabled?: boolean | null;
        reminder_2h_default_enabled?: boolean | null;
      }>(
        `SELECT night_ride_rule_mode, night_ride_offset_minutes,
                reminder_24h_default_enabled, reminder_2h_default_enabled
           FROM driving_schools
          WHERE id = $1`,
        [schoolId],
      );
      const r218 = ext218.rows?.[0];
      if (r218) {
        if (r218.night_ride_rule_mode === 'after_sunset' || r218.night_ride_rule_mode === 'after_civil_dusk') {
          nightRideRuleMode = r218.night_ride_rule_mode;
        }
        if (r218.night_ride_offset_minutes != null && Number.isFinite(Number(r218.night_ride_offset_minutes))) {
          nightRideOffsetMinutes = Math.max(-60, Math.min(60, Math.round(Number(r218.night_ride_offset_minutes))));
        }
        if (typeof r218.reminder_24h_default_enabled === 'boolean') {
          reminder24hDefaultEnabled = r218.reminder_24h_default_enabled;
        }
        if (typeof r218.reminder_2h_default_enabled === 'boolean') {
          reminder2hDefaultEnabled = r218.reminder_2h_default_enabled;
        }
      }
    } catch {
      // Ignore if test mock or pre-034 schema omits v2.18.0 driving_schools columns
    }

    let overlandPreferredUnits = 2;
    let highwayPreferredUnits = 2;
    let nightPreferredUnits = 2;
    let specialRideChainMode: SpecialRideChainMode = 'prefer_bundled';
    try {
      const ext219 = await db.query<{
        overland_preferred_units?: number | null;
        highway_preferred_units?: number | null;
        night_preferred_units?: number | null;
        special_ride_chain_mode?: string | null;
      }>(
        `SELECT overland_preferred_units, highway_preferred_units,
                night_preferred_units, special_ride_chain_mode
           FROM driving_schools
          WHERE id = $1`,
        [schoolId],
      );
      const r219 = ext219.rows?.[0];
      if (r219) {
        if (r219.overland_preferred_units != null && Number.isFinite(Number(r219.overland_preferred_units))) {
          overlandPreferredUnits = Math.max(1, Math.min(6, Math.round(Number(r219.overland_preferred_units))));
        }
        if (r219.highway_preferred_units != null && Number.isFinite(Number(r219.highway_preferred_units))) {
          highwayPreferredUnits = Math.max(1, Math.min(6, Math.round(Number(r219.highway_preferred_units))));
        }
        if (r219.night_preferred_units != null && Number.isFinite(Number(r219.night_preferred_units))) {
          nightPreferredUnits = Math.max(1, Math.min(6, Math.round(Number(r219.night_preferred_units))));
        }
        if (
          r219.special_ride_chain_mode === 'prefer_bundled' ||
          r219.special_ride_chain_mode === 'strict_bundled'
        ) {
          specialRideChainMode = r219.special_ride_chain_mode;
        }
      }
    } catch {
      // Ignore if test mock or pre-035 schema omits v2.19.0 driving_schools columns
    }

    let b197ExamGuardMode: B197ExamGuardMode | undefined;
    let b197RequiredManualMinutes: number | undefined;
    try {
      const ext039 = await db.query<{
        b197_exam_guard_mode?: string | null;
        b197_required_manual_minutes?: number | null;
      }>(
        `SELECT b197_exam_guard_mode, b197_required_manual_minutes
           FROM driving_schools
          WHERE id = $1`,
        [schoolId],
      );
      const r039 = ext039.rows?.[0];
      if (r039) {
        if (
          r039.b197_exam_guard_mode === 'warn_only' ||
          r039.b197_exam_guard_mode === 'warn_confirm' ||
          r039.b197_exam_guard_mode === 'strict_block'
        ) {
          b197ExamGuardMode = r039.b197_exam_guard_mode;
        }
        if (
          r039.b197_required_manual_minutes != null &&
          Number.isFinite(Number(r039.b197_required_manual_minutes))
        ) {
          b197RequiredManualMinutes = Math.max(
            45,
            Math.min(1800, Math.round(Number(r039.b197_required_manual_minutes))),
          );
        }
      }
    } catch {
      // Ignore if test mock or pre-039 schema omits b197 guard columns
    }

    let allowStudentPreferredSlots = true;
    try {
      const ext040 = await db.query<{ allow_student_preferred_slots?: boolean | null }>(
        `SELECT allow_student_preferred_slots
           FROM driving_schools
          WHERE id = $1`,
        [schoolId],
      );
      if (typeof ext040.rows?.[0]?.allow_student_preferred_slots === 'boolean') {
        allowStudentPreferredSlots = ext040.rows[0].allow_student_preferred_slots;
      }
    } catch {
      // Ignore if test mock or pre-040 schema omits allow_student_preferred_slots
    }

    const cancelPolicyLoaded = await loadSchoolCancellationPolicy(schoolId, db);

    return {
      id: row.id,
      name: row.name,
      address: row.address ?? '',
      dpaAcceptedAt: row.dpa_accepted_at
        ? new Date(row.dpa_accepted_at).toISOString()
        : null,
      dpaVersion: row.dpa_version ?? null,
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      avgUnitRevenueEur,
      enforceFahrlgLimit,
      maxDailyPracticalMinutes,
      fahrlgEnforcementMode,
      countPracticalExamsIn495Limit,
      mandatoryBreakAfterMinutes,
      mandatoryBreakDurationMinutes,
      mandatoryBreakLongAfterMinutes,
      mandatoryBreakLongDurationMinutes,
      autoSlotSwapEnabled,
      autoSlotSwapMaxCandidates,
      autoSlotSwapCutoffMinutes,
      autoSlotSwapWaiveFeeOnFill,
      competencyAreas,
      nightRideRuleMode,
      nightRideOffsetMinutes,
      reminder24hDefaultEnabled,
      reminder2hDefaultEnabled,
      overlandPreferredUnits,
      highwayPreferredUnits,
      nightPreferredUnits,
      specialRideChainMode,
      ...(b197ExamGuardMode ? { b197ExamGuardMode } : {}),
      ...(b197RequiredManualMinutes !== undefined
        ? { b197RequiredManualMinutes }
        : {}),
      allowStudentPreferredSlots,
      ...(cancelPolicyLoaded.hasMigration041
        ? { cancellationPolicy: cancelPolicyLoaded.policy }
        : {}),
    };
  } catch {
    return null;
  }
}

export async function loadSchoolInstructors(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<SchoolInstructorSummaryDto[]> {
  try {
    const res = await db.query<{
      id: string;
      full_name: string;
      email: string | null;
      role: 'school_admin' | 'instructor';
      is_active: boolean;
    }>(
      `SELECT id, full_name, email, role, is_active
         FROM users
        WHERE school_id = $1
          AND role IN ('school_admin', 'instructor')
        ORDER BY CASE WHEN role = 'school_admin' THEN 0 ELSE 1 END, full_name ASC`,
      [schoolId],
    );

    if (res.rows.length === 0) return [];
    const todayIso = getBerlinTodayIso();
    const instructorIds = res.rows.map((r) => r.id);

    const [blocksRes, favRes, teachingRes] = await Promise.all([
      db
        .query<{
          instructor_id: string;
          reason: 'vacation' | 'sick' | 'holiday' | 'other';
          label: string;
        }>(
          `SELECT instructor_id, reason, label
             FROM blocked_periods
            WHERE instructor_id = ANY($1::uuid[])
              AND start_date <= $2::date
              AND end_date >= $2::date`,
          [instructorIds, todayIso],
        )
        .catch(() => ({ rows: [] as Array<{ instructor_id: string; reason: 'vacation' | 'sick' | 'holiday' | 'other'; label: string }> })),
      db
        .query<{ instructor_id: string; count: string }>(
          `SELECT instructor_id, COUNT(*)::text AS count
             FROM instructor_student_favorites
            WHERE instructor_id = ANY($1::uuid[])
            GROUP BY instructor_id`,
          [instructorIds],
        )
        .catch(() => ({ rows: [] as Array<{ instructor_id: string; count: string }> })),
      db
        .query<{ id: string; teaching_license_classes: LicenseClass[] | null }>(
          `SELECT id, teaching_license_classes
             FROM users
            WHERE id = ANY($1::uuid[])`,
          [instructorIds],
        )
        .catch(() => ({
          rows: [] as Array<{ id: string; teaching_license_classes: LicenseClass[] | null }>,
        })),
    ]);

    const blockMap = new Map<
      string,
      { status: InstructorLiveStatus; label: string | null }
    >();
    for (const b of blocksRes.rows) {
      if (!blockMap.has(b.instructor_id) || b.reason === 'sick') {
        blockMap.set(b.instructor_id, {
          status: b.reason,
          label: b.label?.trim() || null,
        });
      }
    }

    const favCountMap = new Map<string, number>();
    for (const f of favRes.rows) {
      favCountMap.set(f.instructor_id, Number(f.count ?? '0'));
    }

    const teachingClassesMap = new Map<string, LicenseClass[] | null>();
    for (const tc of teachingRes.rows) {
      teachingClassesMap.set(
        tc.id,
        Array.isArray(tc.teaching_license_classes) && tc.teaching_license_classes.length > 0
          ? tc.teaching_license_classes
          : null,
      );
    }

    return res.rows.map((r) => {
      const blk = blockMap.get(r.id);
      return {
        id: r.id,
        fullName: r.full_name,
        email: r.email ?? null,
        role: r.role,
        isActive: r.is_active,
        currentStatus: blk?.status ?? 'active',
        currentBlockLabel: blk?.label ?? null,
        favoriteStudentsCount: favCountMap.get(r.id) ?? 0,
        teachingLicenseClasses: teachingClassesMap.get(r.id) ?? null,
      };
    });
  } catch {
    return [];
  }
}

export async function loadSchoolInstructorProfiles(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<InstructorProfileDto[]> {
  try {
    const baseRes = await db.query<{
      id: string;
      full_name: string | null;
      email: string | null;
      role: 'school_admin' | 'instructor';
      school_id: string | null;
      home_street: string | null;
      home_postal_code: string | null;
      home_city: string | null;
      home_lat: number | null;
      home_lng: number | null;
    }>(
      `SELECT id, full_name, email, role, school_id,
              home_street, home_postal_code, home_city, home_lat, home_lng
         FROM users
        WHERE school_id = $1
          AND role IN ('school_admin', 'instructor')`,
      [schoolId],
    );
    if (baseRes.rows.length === 0) return [];

    const eodMap = new Map<
      string,
      {
        end_of_day_anchor_enabled?: boolean | null;
        end_of_day_anchor_type?: string | null;
        end_of_day_anchor_branch_id?: string | null;
        end_of_day_anchor_address?: string | null;
        end_of_day_anchor_lat?: number | null;
        end_of_day_anchor_lng?: number | null;
        end_of_day_weight?: string | null;
      }
    >();

    try {
      const eodRes = await db.query<{
        id: string;
        end_of_day_anchor_enabled?: boolean | null;
        end_of_day_anchor_type?: string | null;
        end_of_day_anchor_branch_id?: string | null;
        end_of_day_anchor_address?: string | null;
        end_of_day_anchor_lat?: number | null;
        end_of_day_anchor_lng?: number | null;
        end_of_day_weight?: string | null;
      }>(
        `SELECT id, end_of_day_anchor_enabled, end_of_day_anchor_type,
                end_of_day_anchor_branch_id, end_of_day_anchor_address,
                end_of_day_anchor_lat, end_of_day_anchor_lng, end_of_day_weight
           FROM users
          WHERE school_id = $1
            AND role IN ('school_admin', 'instructor')`,
        [schoolId],
      );
      for (const r of eodRes.rows) {
        eodMap.set(r.id, r);
      }
    } catch {
      // Ignore if test mock or pre-034 schema omits end_of_day columns
    }

    return baseRes.rows.map((row) => {
      const eod = eodMap.get(row.id);
      const anchorType: InstructorProfileDto['endOfDayAnchorType'] =
        eod?.end_of_day_anchor_type === 'instructor_home' ||
        eod?.end_of_day_anchor_type === 'branch' ||
        eod?.end_of_day_anchor_type === 'vehicle_home' ||
        eod?.end_of_day_anchor_type === 'custom' ||
        eod?.end_of_day_anchor_type === 'none'
          ? eod.end_of_day_anchor_type
          : 'instructor_home';
      const weight: InstructorProfileDto['endOfDayWeight'] =
        eod?.end_of_day_weight === 'low' ||
        eod?.end_of_day_weight === 'medium' ||
        eod?.end_of_day_weight === 'high'
          ? eod.end_of_day_weight
          : 'medium';
      return {
        id: row.id,
        fullName: row.full_name ?? '',
        email: row.email ?? null,
        role: row.role,
        schoolId: row.school_id ?? null,
        homeStreet: row.home_street ?? '',
        homePostalCode: row.home_postal_code ?? '',
        homeCity: row.home_city ?? '',
        homeLat: row.home_lat != null ? Number(row.home_lat) : null,
        homeLng: row.home_lng != null ? Number(row.home_lng) : null,
        endOfDayAnchorEnabled:
          typeof eod?.end_of_day_anchor_enabled === 'boolean'
            ? eod.end_of_day_anchor_enabled
            : true,
        endOfDayAnchorType: anchorType,
        endOfDayAnchorBranchId: eod?.end_of_day_anchor_branch_id ?? null,
        endOfDayAnchorAddress: eod?.end_of_day_anchor_address ?? null,
        endOfDayAnchorLat:
          eod?.end_of_day_anchor_lat != null ? Number(eod.end_of_day_anchor_lat) : null,
        endOfDayAnchorLng:
          eod?.end_of_day_anchor_lng != null ? Number(eod.end_of_day_anchor_lng) : null,
        endOfDayWeight: weight,
      };
    });
  } catch {
    return [];
  }
}

export async function loadInstructorFavoriteIds(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<string[]> {
  try {
    const res = await db.query<{ student_id: string }>(
      'SELECT student_id FROM instructor_student_favorites WHERE instructor_id = $1',
      [instructorId],
    );
    return res.rows.map((r) => r.student_id);
  } catch {
    return [];
  }
}

export async function loadInstructorWorkRules(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<WorkRulesDto> {
  const res = await db.query<{
    instructor_id: string;
    active_days: number[];
    day_schedules: Record<WeekdayKey, DaySchedule> | null;
    start_time: string;
    end_time: string;
    buffer_minutes: number;
    vehicle_switch_buffer_minutes: number;
    default_lesson_duration_min: number;
    federal_state: GermanState;
    b197_manual_from_lesson: number;
    b197_manual_lesson_count: number | null;
    routing_settings: RoutingSettings | null;
    inactive_student_retention_months?: number | null;
    auto_delete_inactive_students?: boolean | null;
  }>('SELECT * FROM work_rules WHERE instructor_id = $1', [instructorId]);

  const row = res.rows[0];
  if (!row) {
    return {
      instructorId,
      activeDays: [1, 2, 3, 4, 5],
      daySchedules: DEFAULT_DAY_SCHEDULES,
      startTime: '08:00',
      endTime: '20:00',
      bufferMinutes: 10,
      vehicleSwitchBufferMinutes: 20,
      defaultLessonDurationMin: 45,
      federalState: 'BY',
      b197ManualFromLesson: 5,
      b197ManualLessonCount: 10,
      routingSettings: DEFAULT_ROUTING,
      inactiveStudentRetentionMonths: null,
      autoDeleteInactiveStudents: false,
    };
  }

  return {
    instructorId: row.instructor_id,
    activeDays: row.active_days ?? [1, 2, 3, 4, 5],
    daySchedules: row.day_schedules ?? DEFAULT_DAY_SCHEDULES,
    startTime: normalizePgTime(String(row.start_time)),
    endTime: normalizePgTime(String(row.end_time)),
    bufferMinutes: row.buffer_minutes,
    vehicleSwitchBufferMinutes: row.vehicle_switch_buffer_minutes,
    defaultLessonDurationMin: row.default_lesson_duration_min,
    federalState: row.federal_state || 'BY',
    b197ManualFromLesson: row.b197_manual_from_lesson,
    b197ManualLessonCount: row.b197_manual_lesson_count,
    routingSettings: row.routing_settings ?? DEFAULT_ROUTING,
    inactiveStudentRetentionMonths: row.inactive_student_retention_months ?? null,
    autoDeleteInactiveStudents: Boolean(row.auto_delete_inactive_students),
  };
}

export async function loadInstructorVehicles(
  schoolOrInstructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<VehicleDto[]> {
  const res = await db.query<{
    id: string;
    school_id?: string | null;
    instructor_id: string | null;
    default_instructor_id?: string | null;
    default_instructor_name?: string | null;
    code: string;
    label: string;
    vehicle_type: VehicleType | null;
    transmission: TransmissionType;
    compatible_classes: LicenseClass[] | null;
    home_location: string | null;
    home_branch_id: string | null;
    used_privately: boolean | null;
    is_default_for_transmission: boolean;
    is_active: boolean;
    color: string;
    is_electric?: boolean | null;
    max_consecutive_drive_minutes?: number | null;
    required_charge_duration_minutes?: number | null;
    preferred_charging_location?: string | null;
    electric_season_profile?: ElectricSeasonProfile | null;
    next_inspection_due_date?: string | Date | null;
    availability_mode?: VehicleAvailabilityMode | null;
    requires_paired_vehicle?: boolean | null;
    paired_vehicle_category?: VehicleDto['pairedVehicleCategory'];
    paired_vehicle_id?: string | null;
  }>(
    `SELECT v.*, def_inst.full_name AS default_instructor_name
       FROM vehicles v
       LEFT JOIN users def_inst ON def_inst.id = v.default_instructor_id
      WHERE (v.school_id = $1 OR v.instructor_id = $1)
      ORDER BY v.vehicle_type ASC, v.is_default_for_transmission DESC, v.code ASC`,
    [schoolOrInstructorId],
  );

  const rawById = new Map(res.rows.map((row) => [row.id, row]));

  return res.rows.map((r) => {
    const pairedRow = r.paired_vehicle_id ? rawById.get(r.paired_vehicle_id) ?? null : null;
    return {
      id: r.id,
      ...(r.school_id ? { schoolId: r.school_id } : {}),
      instructorId: r.instructor_id ?? null,
      defaultInstructorId: r.default_instructor_id ?? null,
      defaultInstructorName: r.default_instructor_name ?? null,
      code: r.code,
      label: r.label,
      vehicleType:
        r.vehicle_type ?? (r.transmission === 'automatic' ? 'car_automatic' : 'car_manual'),
      transmission: r.transmission,
      compatibleClasses:
        Array.isArray(r.compatible_classes) && r.compatible_classes.length > 0
          ? r.compatible_classes
          : r.transmission === 'automatic'
            ? ['B78', 'B197']
            : ['B', 'B197'],
      homeLocation: r.home_location ?? '',
      homeBranchId: r.home_branch_id ?? null,
      usedPrivately: Boolean(r.used_privately),
      isDefaultForTransmission: r.is_default_for_transmission,
      isActive: r.is_active,
      color: r.color,
      isElectric: Boolean(r.is_electric),
      maxConsecutiveDriveMinutes:
        r.max_consecutive_drive_minutes !== undefined &&
        r.max_consecutive_drive_minutes !== null
          ? Number(r.max_consecutive_drive_minutes)
          : null,
      requiredChargeDurationMinutes:
        r.required_charge_duration_minutes !== undefined &&
        r.required_charge_duration_minutes !== null
          ? Number(r.required_charge_duration_minutes)
          : null,
      preferredChargingLocation: r.preferred_charging_location ?? null,
      electricSeasonProfile: r.electric_season_profile === 'winter' ? 'winter' : 'summer',
      nextInspectionDueDate: r.next_inspection_due_date
        ? r.next_inspection_due_date instanceof Date
          ? formatIsoDate(r.next_inspection_due_date)
          : String(r.next_inspection_due_date).slice(0, 10)
        : null,
      availabilityMode: r.availability_mode === 'scheduled_windows' ? 'scheduled_windows' : 'unrestricted',
      requiresPairedVehicle: Boolean(r.requires_paired_vehicle ?? false),
      pairedVehicleCategory: r.paired_vehicle_category ?? null,
      pairedVehicleId: r.paired_vehicle_id ?? null,
      pairedVehicleCode: pairedRow?.code ?? null,
      pairedVehicleLabel: pairedRow?.label ?? null,
    };
  });
}

export async function loadInstructorBranches(
  schoolOrInstructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<BranchDto[]> {
  const res = await db.query<{
    id: string;
    school_id?: string | null;
    instructor_id: string | null;
    name: string;
    street: string;
    postal_code: string;
    city: string;
    lat: number | null;
    lng: number | null;
    color: string;
    is_default_start: boolean;
    is_default_end: boolean;
    is_active: boolean;
  }>(
    `SELECT *
       FROM branches
      WHERE (school_id = $1 OR instructor_id = $1)
      ORDER BY is_default_start DESC, name ASC`,
    [schoolOrInstructorId],
  );

  return res.rows.map((r) => ({
    id: r.id,
    ...(r.school_id ? { schoolId: r.school_id } : {}),
    instructorId: r.instructor_id ?? null,
    name: r.name,
    street: r.street,
    postalCode: r.postal_code,
    city: r.city,
    lat: r.lat,
    lng: r.lng,
    color: r.color,
    isDefaultStart: r.is_default_start,
    isDefaultEnd: r.is_default_end,
    isActive: r.is_active,
  }));
}

export async function loadInstructorBlockedPeriods(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<BlockedPeriodDto[]> {
  const res = await db.query<{
    id: string;
    school_id?: string | null;
    instructor_id: string;
    start_date: string;
    end_date: string;
    reason: 'vacation' | 'sick' | 'holiday' | 'other';
    label: string;
  }>('SELECT * FROM blocked_periods WHERE instructor_id = $1 ORDER BY start_date ASC', [
    instructorId,
  ]);

  return res.rows.map((r) => ({
    id: r.id,
    ...(r.school_id ? { schoolId: r.school_id } : {}),
    instructorId: r.instructor_id,
    startDate: String(r.start_date).slice(0, 10),
    endDate: String(r.end_date).slice(0, 10),
    reason: r.reason,
    label: r.label,
  }));
}

export async function loadInstructorStudents(
  schoolOrInstructorId: string,
  vehicles?: VehicleDto[],
  workRules?: WorkRulesDto,
  db: pg.Pool | pg.PoolClient = getPool(),
  options?: {
    targetInstructorId?: string | null;
    favoriteIds?: string[];
  },
): Promise<StudentDto[]> {
  const targetInstructorId = options?.targetInstructorId ?? workRules?.instructorId ?? schoolOrInstructorId;
  const vList = vehicles ?? (await loadInstructorVehicles(schoolOrInstructorId, db));
  const rules = workRules ?? (await loadInstructorWorkRules(targetInstructorId, db));
  const favSet = new Set(
    options?.favoriteIds ??
      (await loadInstructorFavoriteIds(targetInstructorId, db)),
  );

  const stuRes = await db.query<{
    id: string;
    school_id?: string | null;
    instructor_id: string | null;
    primary_instructor_id?: string | null;
    primary_instructor_name?: string | null;
    email: string | null;
    password_hash: string | null;
    full_name: string;
    short_code: string | null;
    phone: string | null;
    home_street: string | null;
    home_postal_code: string | null;
    home_city: string | null;
    home_lat: number | null;
    home_lng: number | null;
    default_branch_id: string | null;
    license_class: LicenseClass;
    completed_lessons_count: number;
    completed_regular_units: number | null;
    completed_overland_units: number | null;
    completed_highway_units: number | null;
    completed_night_units: number | null;
    completed_special_units: number | null;
    b197_switch_at_lesson: number | null;
    vehicle_override_id: string | null;
    secondary_vehicle_override_id: string | null;
    transmission_override: TransmissionType | null;
    desired_lessons_per_week: number;
    lesson_duration_min: number;
    student_status: StudentStatus;
    account_status?: AccountStatus;
    activated_at?: Date | string | null;
    invite_delivery_status?: InviteDeliveryStatus | null;
    invite_delivery_error?: string | null;
    invite_last_sent_at?: Date | string | null;
    reminder_emails_enabled?: boolean;
    notes: string | null;
    is_active: boolean;
    geocoding_status?: 'pending' | 'resolved' | 'failed' | 'skipped';
    import_batch_id?: string | null;
    max_block_units?: number | null;
    practical_exam_date?: Date | string | null;
    practical_exam_status?: PracticalExamStatus;
    practical_exam_visible_to_student?: boolean | null;
    estimated_remaining_regular_units?: number | null;
    exam_countdown_buffer_days?: number | null;
    practical_exam_has_time?: boolean | null;
    practical_exam_duration_min?: number | null;
    exam_auto_adjust_weekly_target?: boolean | null;
    practical_exam_failed_at?: Date | string | null;
    open_for_short_notice?: boolean | null;
    allow_spontaneous_slot_offers?: boolean | null;
    availability_reminder_opt_in?: boolean | null;
    last_availability_reminder_week?: string | null;
    training_status?: TrainingStatus | null;
    archived_at?: Date | string | null;
    created_via_quick_add?: boolean | null;
    allow_ride_buddy?: boolean | null;
    theory_exam_passed?: boolean | null;
    theory_exam_passed_date?: Date | string | null;
    basic_training_completed?: boolean | null;
    exam_readiness_approved?: boolean | null;
    onboarding_completed_at?: Date | string | null;
    reminder_24h_enabled?: boolean | null;
    reminder_2h_enabled?: boolean | null;
    reminder_push_enabled?: boolean | null;
    b197_certificate_issued_at?: Date | string | null;
    b197_certificate_number?: string | null;
  }>(
    `SELECT u.*, prim.full_name AS primary_instructor_name
       FROM users u
       LEFT JOIN users prim ON prim.id = COALESCE(u.primary_instructor_id, u.instructor_id)
      WHERE (u.school_id = $1 OR u.instructor_id = $1)
        AND u.role = 'student'
      ORDER BY u.full_name ASC`,
    [schoolOrInstructorId],
  );

  const studentIds = stuRes.rows.map((s) => s.id);
  const availByStudent = new Map<string, AvailabilitySlotDto[]>();
  const savedLocsByStudent = new Map<string, StudentSavedLocationDto[]>();
  const intensiveByStudent = new Map<string, StudentIntensivePeriodDto[]>();
  const competencyChecksByStudent = new Map<string, StudentCompetencyCheckDto[]>();
  const customCancelHoursByStudent = new Map<string, number | null>();
  const preferredLangByStudent = new Map<string, SupportedLanguage>();
  const activeInviteByStudent = new Map<string, { token: string; expiresAt: string }>();

  if (studentIds.length > 0) {
    const [avRes, invRes, loadedLocsMap, loadedIntensiveMap, loadedCompetenciesMap, customCancelRes, prefLangRes] = await Promise.all([
      db.query<{
        id: string;
        student_id: string;
        day_of_week: number | null;
        specific_date: string | null;
        start_time: string;
        end_time: string;
        pickup_override_address: string | null;
        pickup_override_lat: number | null;
        pickup_override_lng: number | null;
        pickup_location_type?: AvailabilityPickupLocationType | null;
        pickup_location_id?: string | null;
        pickup_adhoc_address?: string | null;
        pickup_adhoc_lat?: number | null;
        pickup_adhoc_lng?: number | null;
        dropoff_location_type?: AvailabilityDropoffLocationType | null;
        dropoff_location_id?: string | null;
        dropoff_adhoc_address?: string | null;
        dropoff_adhoc_lat?: number | null;
        dropoff_adhoc_lng?: number | null;
        is_exclusion: boolean;
        priority?: AvailabilityPriority | null;
        valid_from?: Date | string | null;
        valid_until?: Date | string | null;
        note: string | null;
      }>(
        'SELECT * FROM student_availabilities WHERE student_id = ANY($1::uuid[]) ORDER BY specific_date ASC NULLS LAST, day_of_week ASC NULLS LAST, start_time ASC',
        [studentIds],
      ),
      db.query<{
        student_id: string;
        token_encrypted: string | null;
        expires_at: Date | string;
      }>(
        `SELECT DISTINCT ON (student_id) student_id, token_encrypted, expires_at
           FROM student_invites
          WHERE student_id = ANY($1::uuid[])
            AND used_at IS NULL
            AND expires_at > NOW()
          ORDER BY student_id, created_at DESC`,
        [studentIds],
      ),
      loadStudentSavedLocationsByStudentIds(studentIds, db).catch(
        () => new Map<string, StudentSavedLocationDto[]>(),
      ),
      loadIntensivePeriodsByStudentIds(studentIds, db).catch(
        () => new Map<string, StudentIntensivePeriodDto[]>(),
      ),
      loadStudentCompetencyChecksByStudentIds(studentIds, db).catch(
        () => new Map<string, StudentCompetencyCheckDto[]>(),
      ),
      db
        .query<{ id: string; custom_free_cancellation_hours?: number | null }>(
          'SELECT id, custom_free_cancellation_hours FROM users WHERE id = ANY($1::uuid[])',
          [studentIds],
        )
        .catch(() => ({
          rows: [] as Array<{ id: string; custom_free_cancellation_hours?: number | null }>,
        })),
      db
        .query<{ id: string; preferred_language?: string | null }>(
          'SELECT id, preferred_language FROM users WHERE id = ANY($1::uuid[])',
          [studentIds],
        )
        .catch(() => ({
          rows: [] as Array<{ id: string; preferred_language?: string | null }>,
        })),
    ]);

    for (const plr of prefLangRes.rows) {
      if (plr.preferred_language) {
        preferredLangByStudent.set(String(plr.id), normalizeSupportedLanguage(plr.preferred_language));
      }
    }

    for (const ccr of customCancelRes.rows) {
      if (
        ccr.custom_free_cancellation_hours !== undefined &&
        ccr.custom_free_cancellation_hours !== null
      ) {
        customCancelHoursByStudent.set(
          String(ccr.id),
          Number(ccr.custom_free_cancellation_hours),
        );
      }
    }

    for (const [sid, list] of loadedLocsMap.entries()) {
      savedLocsByStudent.set(sid, list);
    }
    for (const [sid, list] of loadedIntensiveMap.entries()) {
      intensiveByStudent.set(sid, list);
    }
    for (const [sid, list] of loadedCompetenciesMap.entries()) {
      competencyChecksByStudent.set(sid, list);
    }

    for (const a of avRes.rows) {
      const legacyOverride = a.pickup_override_address ?? null;
      const pickupAdhoc = a.pickup_adhoc_address ?? legacyOverride ?? null;
      const pickupType: AvailabilityPickupLocationType =
        a.pickup_location_type ?? (pickupAdhoc ? 'custom_adhoc' : 'student_location');
      const dropoffType: AvailabilityDropoffLocationType =
        a.dropoff_location_type ?? 'same_as_pickup';

      const slot: AvailabilitySlotDto = {
        id: a.id,
        studentId: a.student_id,
        dayOfWeek: a.day_of_week,
        specificDate: a.specific_date ? String(a.specific_date).slice(0, 10) : null,
        startTime: normalizePgTime(String(a.start_time)),
        endTime: normalizePgTime(String(a.end_time)),
        pickupOverrideAddress: legacyOverride,
        pickupOverrideLat: a.pickup_override_lat ?? null,
        pickupOverrideLng: a.pickup_override_lng ?? null,
        pickupLocationType: pickupType,
        pickupLocationId: a.pickup_location_id ?? null,
        pickupAdhocAddress: pickupAdhoc,
        pickupAdhocLat: a.pickup_adhoc_lat ?? a.pickup_override_lat ?? null,
        pickupAdhocLng: a.pickup_adhoc_lng ?? a.pickup_override_lng ?? null,
        dropoffLocationType: dropoffType,
        dropoffLocationId: a.dropoff_location_id ?? null,
        dropoffAdhocAddress: a.dropoff_adhoc_address ?? null,
        dropoffAdhocLat: a.dropoff_adhoc_lat ?? null,
        dropoffAdhocLng: a.dropoff_adhoc_lng ?? null,
        isExclusion: Boolean(a.is_exclusion) || a.priority === 'blocked',
        priority: resolveAvailabilityPriority({
          isExclusion: Boolean(a.is_exclusion),
          priority: a.priority ?? undefined,
        }),
        validFrom: a.valid_from ? String(a.valid_from).slice(0, 10) : null,
        validUntil: a.valid_until ? String(a.valid_until).slice(0, 10) : null,
        note: a.note,
      };
      const arr = availByStudent.get(a.student_id) ?? [];
      arr.push(slot);
      availByStudent.set(a.student_id, arr);
    }

    for (const inv of invRes.rows) {
      if (!inv.token_encrypted) continue;
      try {
        const plainToken = decryptSecret(inv.token_encrypted);
        activeInviteByStudent.set(inv.student_id, {
          token: plainToken,
          expiresAt:
            inv.expires_at instanceof Date
              ? inv.expires_at.toISOString()
              : String(inv.expires_at),
        });
      } catch {
        // Legacy or unreadable token stays hidden; instructor can regenerate one
      }
    }
  }

  return stuRes.rows.map((r) => {
    const completedRegular = r.completed_regular_units ?? r.completed_lessons_count ?? 0;
    const primaryId = r.primary_instructor_id ?? r.instructor_id ?? null;
    const nextLessonVehicle = resolveRequiredVehicle({
      student: {
        licenseClass: r.license_class,
        completedLessonsCount: completedRegular,
        completedRegularUnits: completedRegular,
        b197SwitchAtLesson: r.b197_switch_at_lesson,
        vehicleOverrideId: r.vehicle_override_id,
        secondaryVehicleOverrideId: r.secondary_vehicle_override_id,
        transmissionOverride: r.transmission_override,
      },
      vehicles: vList,
      rules,
      targetInstructorId,
    });

    const { examDateIso, examTime } = extractBerlinDateAndTime(
      r.practical_exam_date ?? null,
      r.practical_exam_has_time ?? false,
    );
    const failedAtIso = r.practical_exam_failed_at
      ? extractBerlinDateAndTime(r.practical_exam_failed_at, false).examDateIso
      : null;

    return {
      id: r.id,
      ...(r.school_id ? { schoolId: r.school_id } : {}),
      instructorId: r.instructor_id ?? primaryId,
      primaryInstructorId: primaryId,
      primaryInstructorName: r.primary_instructor_name ?? null,
      isFavorite: favSet.has(r.id),
      email: r.email,
      hasLogin: Boolean(r.email && r.password_hash),
      fullName: r.full_name,
      shortCode: r.short_code,
      phone: r.phone,
      homeStreet: r.home_street ?? '',
      homePostalCode: r.home_postal_code ?? '',
      homeCity: r.home_city ?? '',
      homeLat: r.home_lat,
      homeLng: r.home_lng,
      ...(r.geocoding_status ? { geocodingStatus: r.geocoding_status } : {}),
      ...(r.import_batch_id !== undefined ? { importBatchId: r.import_batch_id } : {}),
      ...(r.max_block_units !== undefined
        ? {
            maxBlockUnits:
              r.max_block_units && r.max_block_units >= 1 && r.max_block_units <= 4
                ? (r.max_block_units as 1 | 2 | 3 | 4)
                : null,
          }
        : {}),
      defaultBranchId: r.default_branch_id,
      licenseClass: r.license_class,
      completedLessonsCount: completedRegular,
      completedRegularUnits: completedRegular,
      completedOverlandUnits: r.completed_overland_units ?? 0,
      completedHighwayUnits: r.completed_highway_units ?? 0,
      completedNightUnits: r.completed_night_units ?? 0,
      completedSpecialUnits: r.completed_special_units ?? 0,
      b197SwitchAtLesson: r.b197_switch_at_lesson ?? null,
      vehicleOverrideId: r.vehicle_override_id,
      secondaryVehicleOverrideId: r.secondary_vehicle_override_id ?? null,
      transmissionOverride: r.transmission_override,
      desiredLessonsPerWeek: r.desired_lessons_per_week,
      lessonDurationMin: r.lesson_duration_min,
      studentStatus: r.student_status,
      trainingStatus:
        r.training_status ??
        (r.practical_exam_status === 'passed'
          ? 'passed'
          : !r.is_active || r.student_status === 'completed'
            ? 'archived'
            : r.student_status === 'paused'
              ? 'paused'
              : 'active'),
      archivedAt: r.archived_at ? new Date(r.archived_at).toISOString() : null,
      createdViaQuickAdd: Boolean(r.created_via_quick_add),
      accountStatus:
        r.account_status ??
        (!r.is_active ? 'disabled' : r.password_hash ? 'active' : 'pending_activation'),
      activatedAt: r.activated_at ? new Date(r.activated_at).toISOString() : null,
      inviteDeliveryStatus: r.invite_delivery_status ?? null,
      inviteDeliveryError: r.invite_delivery_error ?? null,
      inviteLastSentAt: r.invite_last_sent_at ? new Date(r.invite_last_sent_at).toISOString() : null,
      activeInviteToken: activeInviteByStudent.get(r.id)?.token ?? null,
      activeInviteExpiresAt: activeInviteByStudent.get(r.id)?.expiresAt ?? null,
      reminderEmailsEnabled: r.reminder_emails_enabled ?? true,
      reminder24hEnabled: r.reminder_24h_enabled ?? true,
      reminder2hEnabled: r.reminder_2h_enabled ?? false,
      reminderPushEnabled: r.reminder_push_enabled ?? true,
      notes: r.notes,
      isActive: r.is_active,
      savedLocations: savedLocsByStudent.get(r.id) ?? [],
      availabilities: availByStudent.get(r.id) ?? [],
      nextLessonVehicle,
      requiredSpecialUnits: getRequiredSpecialUnits(r.license_class),
      practicalExamDate: examDateIso,
      practicalExamTime: examTime,
      practicalExamHasTime: Boolean(r.practical_exam_has_time),
      practicalExamDurationMin: r.practical_exam_duration_min ?? 90,
      practicalExamStatus: r.practical_exam_status ?? 'none',
      practicalExamVisibleToStudent: r.practical_exam_visible_to_student ?? true,
      estimatedRemainingRegularUnits: Number(r.estimated_remaining_regular_units ?? 0),
      examCountdownBufferDays: Number(r.exam_countdown_buffer_days ?? 2),
      examAutoAdjustWeeklyTarget: Boolean(r.exam_auto_adjust_weekly_target),
      practicalExamFailedAt: failedAtIso,
      openForShortNotice: r.open_for_short_notice ?? true,
      allowSpontaneousSlotOffers:
        r.allow_spontaneous_slot_offers ?? r.open_for_short_notice ?? true,
      availabilityReminderOptIn: r.availability_reminder_opt_in ?? true,
      lastAvailabilityReminderWeek: r.last_availability_reminder_week ?? null,
      intensivePeriods: intensiveByStudent.get(r.id) ?? [],
      allowRideBuddy: r.allow_ride_buddy ?? true,
      theoryExamPassed: Boolean(r.theory_exam_passed),
      theoryExamPassedDate: r.theory_exam_passed_date
        ? extractBerlinDateAndTime(r.theory_exam_passed_date, false).examDateIso
        : null,
      basicTrainingCompleted: Boolean(r.basic_training_completed),
      examReadinessApproved: Boolean(r.exam_readiness_approved),
      competencyChecks: competencyChecksByStudent.get(r.id) ?? [],
      onboardingCompletedAt: r.onboarding_completed_at
        ? new Date(r.onboarding_completed_at).toISOString()
        : null,
      b197CertificateIssuedAt: r.b197_certificate_issued_at
        ? new Date(r.b197_certificate_issued_at).toISOString()
        : null,
      b197CertificateNumber: r.b197_certificate_number ?? null,
      ...(customCancelHoursByStudent.has(r.id)
        ? { customFreeCancellationHours: customCancelHoursByStudent.get(r.id) ?? null }
        : {}),
      preferredLanguage: preferredLangByStudent.get(r.id) ?? 'de',
    };
  });
}

export function attachExamCountdownsToStudents(
  students: StudentDto[],
  schoolLessons: PlannedRideDto[],
  workRules: WorkRulesDto,
  blockedPeriods: BlockedPeriodDto[],
  branches: BranchDto[],
  todayIso?: string,
  school?: Pick<DrivingSchoolDto, 'b197RequiredManualMinutes'> | null,
): StudentDto[] {
  const unitBaseDefault = Math.max(30, workRules.defaultLessonDurationMin || 45);
  const b197Target = Math.max(1, workRules.b197ManualLessonCount ?? 10);
  const b197ReqMinutes = Math.max(
    45,
    Math.round(
      school?.b197RequiredManualMinutes ??
        (workRules.b197ManualLessonCount
          ? workRules.b197ManualLessonCount * 45
          : DEFAULT_B197_REQUIRED_MINUTES),
    ),
  );

  const lessonsByStudent = new Map<string, PlannedRideDto[]>();
  for (const l of schoolLessons) {
    const arr = lessonsByStudent.get(l.studentId);
    if (arr) {
      arr.push(l);
    } else {
      lessonsByStudent.set(l.studentId, [l]);
    }
  }

  return students.map((student) => {
    const stuLessons = lessonsByStudent.get(student.id) ?? [];
    const unitMin = Math.max(30, student.lessonDurationMin || unitBaseDefault);
    let completedManualUnits = 0;
    for (const l of stuLessons) {
      const effectiveTx = l.transmissionUsed ?? l.transmission;
      if (
        l.status === 'completed' &&
        l.category !== 'practical_exam' &&
        effectiveTx === 'manual'
      ) {
        completedManualUnits += Math.max(1, Math.round((l.durationMin || unitMin) / unitMin));
      }
    }

    const b197Progress =
      student.licenseClass === 'B197'
        ? computeStudentB197Progress({
            licenseClass: student.licenseClass,
            requiredManualMinutes: b197ReqMinutes,
            b197CertificateIssuedAt: student.b197CertificateIssuedAt ?? null,
            b197CertificateNumber: student.b197CertificateNumber ?? null,
            rides: stuLessons.map((l) => ({
              id: l.id,
              date: l.date,
              startTime: l.startTime,
              durationMin: l.durationMin,
              category: l.category,
              status: l.status,
              transmission: l.transmission,
              transmissionUsed: l.transmissionUsed ?? null,
              manualMinutes: l.manualMinutes ?? null,
              signatureStatus: l.signatureStatus ?? 'unsigned',
              isB197TestDrive: Boolean(l.isB197TestDrive),
              b197TestDriveDurationMin: l.b197TestDriveDurationMin ?? null,
              b197TestDriveUrbanRuralConfirmed: Boolean(l.b197TestDriveUrbanRuralConfirmed),
              b197TestDrivePassed: Boolean(l.b197TestDrivePassed),
              instructorName: l.instructorName ?? null,
              vehicleCode: l.vehicleCode ?? null,
            })),
          })
        : null;

    return {
      ...student,
      b197ManualUnitsCompleted: b197Progress
        ? b197Progress.completedManualUnits
        : completedManualUnits,
      ...(student.licenseClass === 'B197'
        ? {
            b197ManualUnitsTarget: b197Progress?.requiredUnits ?? b197Target,
            b197Progress: b197Progress ?? undefined,
          }
        : {}),
      examCountdown: computeStudentExamCountdown({
        student,
        schoolLessons,
        workRules,
        blockedPeriods,
        branches,
        todayIso,
      }),
    };
  });
}

function genericVehicleLabel(tx: RideTransmissionType): string {
  if (tx === 'automatic') return 'Automatikfahrzeug';
  if (tx === 'none') return 'Ausbildungsfahrzeug';
  if (tx === 'mixed') return 'Fahrzeugkombination';
  return 'Schaltfahrzeug';
}

interface RawRideRow {
  id: string;
  school_id?: string | null;
  instructor_id: string;
  instructor_name?: string | null;
  created_by_user_id?: string | null;
  created_by_user_name?: string | null;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: RideTransmissionType;
  transmission_used?: RideTransmissionType | null;
  manual_minutes?: number | null;
  is_b197_test_drive?: boolean | null;
  b197_test_drive_duration_min?: number | null;
  b197_test_drive_urban_rural_confirmed?: boolean | null;
  b197_test_drive_passed?: boolean | null;
  category: RideCategory | null;
  lesson_topic?: string | null;
  lesson_topic_i18n_key?: string | null;
  internal_notes?: string | null;
  lesson_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  pickup_type: PlannedRideDto['pickupType'];
  pickup_label: string;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_type: PlannedRideDto['dropoffType'];
  dropoff_label: string;
  dropoff_address: string;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  estimated_deadhead_min: number;
  estimated_deadhead_km: number;
  status: PlannedRideDto['status'];
  billing_sync_status?: BillingSyncStatus | null;
  billing_synced_at?: Date | string | null;
  billing_synced_by_user_id?: string | null;
  cancellation_reason?: string | null;
  cancelled_at?: Date | string | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  filled_cancelled_ride_id?: string | null;
  signature_status?: SignatureStatus | null;
  signed_at?: Date | string | null;
  student_signature_data?: string | null;
  exam_session_id?: string | null;
  is_warm_up?: boolean;
  billable_exam_fee?: boolean;
  plan_batch_id?: string | null;
  was_manually_modified?: boolean | null;
  is_published?: boolean | null;
  published_at?: Date | string | null;
  buddy_handover_ride_id?: string | null;
  buddy_student_full_name?: string | null;
  series_id?: string | null;
  original_instructor_id?: string | null;
  original_instructor_name?: string | null;
  cancellation_actor?: CancellationActor | null;
  billable_reason?: string | null;
  cancellation_fee_acknowledged?: boolean | null;
  standby_radar_candidates?: StandbyRadarCandidateSummaryDto[] | string | null;
  standby_radar_computed_at?: Date | string | null;
}

function parseStandbyCandidatesField(
  raw: StandbyRadarCandidateSummaryDto[] | string | null | undefined,
): StandbyRadarCandidateSummaryDto[] | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as StandbyRadarCandidateSummaryDto[]) : null;
    } catch {
      return null;
    }
  }
  return null;
}

function mapRideRows(rows: RawRideRow[], vehicles: VehicleDto[]): PlannedRideDto[] {
  const vMap = new Map(vehicles.map((v) => [v.id, v]));
  return rows.map((r) => {
    const veh = r.vehicle_id ? vMap.get(r.vehicle_id) : undefined;
    const secVeh = r.secondary_vehicle_id ? vMap.get(r.secondary_vehicle_id) : undefined;
    const fallbackLabel = genericVehicleLabel(r.transmission);

    return {
      id: r.id,
      ...(r.school_id ? { schoolId: r.school_id } : {}),
      instructorId: r.instructor_id,
      instructorName: r.instructor_name ?? null,
      createdByUserId: r.created_by_user_id ?? null,
      createdByUserName: r.created_by_user_name ?? null,
      studentId: r.student_id,
      branchId: r.branch_id,
      vehicleId: r.vehicle_id,
      secondaryVehicleId: r.secondary_vehicle_id ?? null,
      transmission: r.transmission,
      transmissionUsed: r.transmission_used ?? null,
      manualMinutes: r.manual_minutes ?? null,
      isB197TestDrive: Boolean(r.is_b197_test_drive),
      b197TestDriveDurationMin: r.b197_test_drive_duration_min ?? null,
      b197TestDriveUrbanRuralConfirmed: Boolean(r.b197_test_drive_urban_rural_confirmed),
      b197TestDrivePassed: Boolean(r.b197_test_drive_passed),
      vehicleCode: veh?.code ?? fallbackLabel,
      vehicleLabel: veh?.label ?? fallbackLabel,
      vehicleType: veh?.vehicleType ?? null,
      secondaryVehicleCode: secVeh?.code ?? null,
      secondaryVehicleLabel: secVeh?.label ?? null,
      secondaryVehicleType: secVeh?.vehicleType ?? null,
      category: r.category ?? 'regular',
      lessonTopic: r.lesson_topic ?? null,
      lessonTopicI18nKey: resolveLessonTopicI18nKey(r.lesson_topic, r.lesson_topic_i18n_key),
      internalNotes: r.internal_notes ?? null,
      date: String(r.lesson_date).slice(0, 10),
      startTime: normalizePgTime(r.start_time),
      endTime: normalizePgTime(r.end_time),
      durationMin: r.duration_min,
      pickupType: r.pickup_type,
      pickupLabel: sanitizeLegacyCustomLabel(r.pickup_label, r.pickup_address),
      pickupAddress: r.pickup_address,
      pickupLat: r.pickup_lat,
      pickupLng: r.pickup_lng,
      dropoffType: r.dropoff_type,
      dropoffLabel: sanitizeLegacyCustomLabel(r.dropoff_label, r.dropoff_address),
      dropoffAddress: r.dropoff_address,
      dropoffLat: r.dropoff_lat,
      dropoffLng: r.dropoff_lng,
      estimatedDeadheadMin: r.estimated_deadhead_min,
      estimatedDeadheadKm: r.estimated_deadhead_km,
      status: r.status,
      billingSyncStatus: r.billing_sync_status ?? 'pending',
      billingSyncedAt: r.billing_synced_at
        ? new Date(r.billing_synced_at).toISOString()
        : null,
      billingSyncedByUserId: r.billing_synced_by_user_id ?? null,
      cancellationReason: r.cancellation_reason ?? null,
      cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
      aiNote: sanitizeLegacyCustomNote(r.ai_note, r.pickup_address, r.dropoff_address),
      source: r.source,
      filledCancelledRideId: r.filled_cancelled_ride_id ?? null,
      signatureStatus: r.signature_status ?? 'unsigned',
      signedAt: r.signed_at ? new Date(r.signed_at).toISOString() : null,
      hasSignatureData: Boolean(r.student_signature_data),
      examSessionId: r.exam_session_id ?? null,
      isWarmUp: Boolean(r.is_warm_up),
      billableExamFee: Boolean(r.billable_exam_fee),
      planBatchId: r.plan_batch_id ?? null,
      wasManuallyModified: Boolean(r.was_manually_modified),
      isPublished: r.is_published !== false,
      publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
      buddyHandoverRideId: r.buddy_handover_ride_id ?? null,
      buddyHandoverFirstName: r.buddy_student_full_name
        ? extractFirstName(r.buddy_student_full_name)
        : null,
      seriesId: r.series_id ?? null,
      originalInstructorId: r.original_instructor_id ?? null,
      originalInstructorName: r.original_instructor_name ?? null,
      ...(r.cancellation_actor !== undefined
        ? { cancellationActor: r.cancellation_actor ?? null }
        : {}),
      ...(r.billable_reason !== undefined ? { billableReason: r.billable_reason ?? null } : {}),
      ...(typeof r.cancellation_fee_acknowledged === 'boolean'
        ? { cancellationFeeAcknowledged: r.cancellation_fee_acknowledged }
        : {}),
      ...(r.standby_radar_candidates !== undefined
        ? { standbyRadarCandidates: parseStandbyCandidatesField(r.standby_radar_candidates) }
        : {}),
      ...(r.standby_radar_computed_at !== undefined
        ? {
            standbyRadarComputedAt: r.standby_radar_computed_at
              ? new Date(r.standby_radar_computed_at).toISOString()
              : null,
          }
        : {}),
    };
  });
}

export async function loadInstructorLessons(
  instructorId: string,
  vehicles?: VehicleDto[],
  db: pg.Pool | pg.PoolClient = getPool(),
  schoolOrLookupId?: string | null,
): Promise<PlannedRideDto[]> {
  const vList = vehicles ?? (await loadInstructorVehicles(schoolOrLookupId || instructorId, db));

  const res = await db.query<RawRideRow>(
    `SELECT pr.*,
            inst.full_name AS instructor_name,
            creator.full_name AS created_by_user_name,
            bstu.full_name AS buddy_student_full_name,
            orig_inst.full_name AS original_instructor_name
       FROM planned_rides pr
       LEFT JOIN users inst ON inst.id = pr.instructor_id
       LEFT JOIN users creator ON creator.id = pr.created_by_user_id
       LEFT JOIN planned_rides br ON br.id = pr.buddy_handover_ride_id
       LEFT JOIN users bstu ON bstu.id = br.student_id
       LEFT JOIN users orig_inst ON orig_inst.id = pr.original_instructor_id
      WHERE pr.instructor_id = $1
      ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
    [instructorId],
  );

  return mapRideRows(res.rows, vList);
}

export async function loadSchoolLessons(
  schoolId: string,
  vehicles?: VehicleDto[],
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<PlannedRideDto[]> {
  const vList = vehicles ?? (await loadInstructorVehicles(schoolId, db));

  const res = await db.query<RawRideRow>(
    `SELECT pr.*,
            inst.full_name AS instructor_name,
            creator.full_name AS created_by_user_name,
            bstu.full_name AS buddy_student_full_name,
            orig_inst.full_name AS original_instructor_name
       FROM planned_rides pr
       LEFT JOIN users inst ON inst.id = pr.instructor_id
       LEFT JOIN users creator ON creator.id = pr.created_by_user_id
       LEFT JOIN planned_rides br ON br.id = pr.buddy_handover_ride_id
       LEFT JOIN users bstu ON bstu.id = br.student_id
       LEFT JOIN users orig_inst ON orig_inst.id = pr.original_instructor_id
      WHERE (pr.school_id = $1 OR (pr.school_id IS NULL AND pr.instructor_id = $1))
      ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
    [schoolId],
  );

  return mapRideRows(res.rows, vList);
}

export async function loadExternalBusySlots(params: {
  schoolId: string;
  targetInstructorId: string;
  rangeStart: string;
  rangeEnd: string;
  branches: BranchDto[];
  students: StudentDto[];
  workRules: WorkRulesDto;
  vehicles?: VehicleDto[];
  specialLocations?: SpecialLocationDto[];
  db?: pg.Pool | pg.PoolClient;
}): Promise<{
  externalVehicleBusySlots: ExternalVehicleBusySlot[];
  externalStudentBusySlots: ExternalStudentBusySlot[];
}> {
  const db = params.db ?? getPool();
  const weekStart = addDays(params.rangeStart, -6);
  const weekEnd = addDays(params.rangeEnd, 6);

  const res = await db.query<{
    id: string;
    school_id: string | null;
    instructor_id: string;
    instructor_name: string | null;
    student_id: string;
    branch_id: string | null;
    vehicle_id: string | null;
    secondary_vehicle_id: string | null;
    category: RideCategory | null;
    lesson_date: string;
    start_time: string;
    end_time: string;
    duration_min: number;
    pickup_type: PlannedRideDto['pickupType'];
    pickup_label: string;
    pickup_address: string;
    pickup_lat: number | null;
    pickup_lng: number | null;
    dropoff_type: PlannedRideDto['dropoffType'];
    dropoff_label: string;
    dropoff_address: string;
    dropoff_lat: number | null;
    dropoff_lng: number | null;
  }>(
    `SELECT pr.id, pr.school_id, pr.instructor_id, inst.full_name AS instructor_name,
            pr.student_id, pr.branch_id, pr.vehicle_id, pr.secondary_vehicle_id,
            pr.category, pr.lesson_date, pr.start_time, pr.end_time, pr.duration_min,
            pr.pickup_type, pr.pickup_label, pr.pickup_address, pr.pickup_lat, pr.pickup_lng,
            pr.dropoff_type, pr.dropoff_label, pr.dropoff_address, pr.dropoff_lat, pr.dropoff_lng
       FROM planned_rides pr
       LEFT JOIN users inst ON inst.id = pr.instructor_id
      WHERE pr.school_id = $1
        AND pr.instructor_id <> $2
        AND pr.lesson_date >= $3::date
        AND pr.lesson_date <= $4::date
        AND pr.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
      ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
    [params.schoolId, params.targetInstructorId, weekStart, weekEnd],
  );

  const branchById = new Map(params.branches.map((b) => [b.id, b]));
  const studentById = new Map(params.students.map((s) => [s.id, s]));

  const externalVehicleBusySlots: ExternalVehicleBusySlot[] = [];
  const externalStudentBusySlots: ExternalStudentBusySlot[] = [];

  for (const r of res.rows) {
    const dateIso = String(r.lesson_date).slice(0, 10);
    const startTime = normalizePgTime(r.start_time);
    const endTime = normalizePgTime(r.end_time);
    const instructorName = r.instructor_name?.trim() || 'Kollege';
    const student = studentById.get(r.student_id);
    const category = r.category ?? 'regular';
    const unitsCount = getRideUnitsCount(
      { durationMin: r.duration_min },
      student,
      params.workRules.defaultLessonDurationMin,
    );

    externalStudentBusySlots.push({
      rideId: r.id,
      schoolId: r.school_id ?? params.schoolId,
      instructorId: r.instructor_id,
      instructorName,
      studentId: r.student_id,
      date: dateIso,
      startTime,
      endTime,
      durationMin: r.duration_min,
      unitsCount,
      category,
    });

    if (dateIso < params.rangeStart || dateIso > params.rangeEnd) {
      continue;
    }

    const pickupBranch =
      r.pickup_type === 'branch' && r.branch_id ? branchById.get(r.branch_id) : undefined;
    const dropoffBranch =
      r.dropoff_type === 'branch' && r.branch_id ? branchById.get(r.branch_id) : undefined;

    const pickupLat =
      r.pickup_lat ?? pickupBranch?.lat ?? (r.pickup_type === 'home' ? student?.homeLat ?? null : null);
    const pickupLng =
      r.pickup_lng ?? pickupBranch?.lng ?? (r.pickup_type === 'home' ? student?.homeLng ?? null : null);
    const dropoffLat =
      r.dropoff_lat ?? dropoffBranch?.lat ?? (r.dropoff_type === 'home' ? student?.homeLat ?? null : null);
    const dropoffLng =
      r.dropoff_lng ?? dropoffBranch?.lng ?? (r.dropoff_type === 'home' ? student?.homeLng ?? null : null);

    const pickupPostal =
      extractPostalFromAddress(r.pickup_address) ??
      pickupBranch?.postalCode ??
      (r.pickup_type === 'home' ? student?.homePostalCode : undefined);
    const dropoffPostal =
      extractPostalFromAddress(r.dropoff_address) ??
      dropoffBranch?.postalCode ??
      (r.dropoff_type === 'home' ? student?.homePostalCode : undefined);

    const lastKnownLocationLabel = dropoffBranch
      ? `Filiale ${dropoffBranch.name}`
      : r.dropoff_type === 'home'
        ? 'Wohnort Schüler'
        : sanitizeLegacyCustomLabel(r.dropoff_label, r.dropoff_address);

    if (r.vehicle_id) {
      externalVehicleBusySlots.push({
        rideId: r.id,
        schoolId: r.school_id ?? params.schoolId,
        instructorId: r.instructor_id,
        instructorName,
        vehicleId: r.vehicle_id,
        secondaryVehicleId: r.secondary_vehicle_id,
        date: dateIso,
        startTime,
        endTime,
        pickupBranchId: pickupBranch?.id ?? null,
        pickupLat,
        pickupLng,
        pickupPostalCode: pickupPostal,
        dropoffBranchId: dropoffBranch?.id ?? null,
        dropoffLat,
        dropoffLng,
        dropoffPostalCode: dropoffPostal,
        lastKnownLocationLabel,
      });
    }

    if (r.secondary_vehicle_id && r.secondary_vehicle_id !== r.vehicle_id) {
      externalVehicleBusySlots.push({
        rideId: r.id,
        schoolId: r.school_id ?? params.schoolId,
        instructorId: r.instructor_id,
        instructorName,
        vehicleId: r.secondary_vehicle_id,
        secondaryVehicleId: r.vehicle_id,
        date: dateIso,
        startTime,
        endTime,
        pickupBranchId: pickupBranch?.id ?? null,
        pickupLat,
        pickupLng,
        pickupPostalCode: pickupPostal,
        dropoffBranchId: dropoffBranch?.id ?? null,
        dropoffLat,
        dropoffLng,
        dropoffPostalCode: dropoffPostal,
        lastKnownLocationLabel,
      });
    }
  }

  const blockers = await loadSchoolVehicleBlockedPeriods(params.schoolId, {
    fromIso: params.rangeStart,
    toIso: params.rangeEnd,
    db,
  }).catch(() => []);
  externalVehicleBusySlots.push(
    ...vehicleBlockersToExternalBusySlots(
      blockers,
      params.branches,
      params.rangeStart,
      params.rangeEnd,
    ),
  );

  const [vehiclesForAvail, availabilityRules] = await Promise.all([
    params.vehicles
      ? Promise.resolve(params.vehicles)
      : loadInstructorVehicles(params.schoolId, db).catch(() => [] as VehicleDto[]),
    loadSchoolVehicleAvailabilityRules(params.schoolId, { db }).catch(
      () => [] as VehicleAvailabilityRuleDto[],
    ),
  ]);

  if (vehiclesForAvail.some((v) => v.availabilityMode === 'scheduled_windows')) {
    externalVehicleBusySlots.push(
      ...vehicleAvailabilityToExternalBusySlots({
        vehicles: vehiclesForAvail,
        rules: availabilityRules,
        instructorId: params.targetInstructorId,
        branches: params.branches,
        specialLocations: params.specialLocations ?? [],
        rangeStart: params.rangeStart,
        rangeEnd: params.rangeEnd,
      }),
    );
  }

  return { externalVehicleBusySlots, externalStudentBusySlots };
}

export async function loadInstructorProfile(
  instructorId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<InstructorProfileDto> {
  const res = await db.query<{
    id: string;
    full_name: string;
    email: string | null;
    role?: 'school_admin' | 'instructor';
    school_id?: string | null;
    home_street: string;
    home_postal_code: string;
    home_city: string;
    home_lat: number | null;
    home_lng: number | null;
    reminders_master_enabled?: boolean;
    reminder_offset_hours?: number;
    notify_on_student_cancel?: boolean;
    min_cancel_notice_hours?: number;
    notify_student_on_lesson_created?: boolean;
  }>(
    `SELECT id, full_name, email, role, school_id, home_street, home_postal_code, home_city, home_lat, home_lng,
            reminders_master_enabled, reminder_offset_hours, notify_on_student_cancel,
            min_cancel_notice_hours, notify_student_on_lesson_created
     FROM users
     WHERE id = $1 AND role IN ('instructor', 'school_admin')`,
    [instructorId],
  );

  const row = res.rows[0];
  if (!row) {
    return {
      id: instructorId,
      fullName: '',
      email: null,
      homeStreet: '',
      homePostalCode: '',
      homeCity: '',
      homeLat: null,
      homeLng: null,
      remindersMasterEnabled: true,
      reminderOffsetHours: 12,
      notifyOnStudentCancel: true,
      minCancelNoticeHours: 24,
      notifyStudentOnLessonCreated: false,
    };
  }

  let weeklyBriefingEnabled = false;
  let weeklyBriefingWeekday: 1 | 7 = 7;
  let weeklyBriefingTime = '18:00';
  let lastWeeklyBriefingWeek: string | null = null;
  try {
    const wbRes = await db.query<{
      weekly_briefing_enabled?: boolean | null;
      weekly_briefing_weekday?: number | null;
      weekly_briefing_time?: string | null;
      last_weekly_briefing_week?: string | null;
    }>(
      `SELECT weekly_briefing_enabled, weekly_briefing_weekday,
              weekly_briefing_time, last_weekly_briefing_week
         FROM users
        WHERE id = $1`,
      [instructorId],
    );
    const wb = wbRes.rows?.[0];
    if (wb) {
      if (typeof wb.weekly_briefing_enabled === 'boolean') {
        weeklyBriefingEnabled = wb.weekly_briefing_enabled;
      }
      if (Number(wb.weekly_briefing_weekday) === 1 || Number(wb.weekly_briefing_weekday) === 7) {
        weeklyBriefingWeekday = Number(wb.weekly_briefing_weekday) as 1 | 7;
      }
      if (wb.weekly_briefing_time) {
        weeklyBriefingTime = normalizePgTime(String(wb.weekly_briefing_time));
      }
      if (wb.last_weekly_briefing_week) {
        lastWeeklyBriefingWeek = wb.last_weekly_briefing_week;
      }
    }
  } catch {
    // Ignore if test mock or pre-033 schema omits weekly_briefing columns
  }

  let endOfDayAnchorEnabled = true;
  let endOfDayAnchorType: InstructorProfileDto['endOfDayAnchorType'] = 'instructor_home';
  let endOfDayAnchorBranchId: string | null = null;
  let endOfDayAnchorAddress: string | null = null;
  let endOfDayAnchorLat: number | null = null;
  let endOfDayAnchorLng: number | null = null;
  let endOfDayWeight: InstructorProfileDto['endOfDayWeight'] = 'medium';
  try {
    const eodRes = await db.query<{
      end_of_day_anchor_enabled?: boolean | null;
      end_of_day_anchor_type?: string | null;
      end_of_day_anchor_branch_id?: string | null;
      end_of_day_anchor_address?: string | null;
      end_of_day_anchor_lat?: number | null;
      end_of_day_anchor_lng?: number | null;
      end_of_day_weight?: string | null;
    }>(
      `SELECT end_of_day_anchor_enabled, end_of_day_anchor_type,
              end_of_day_anchor_branch_id, end_of_day_anchor_address,
              end_of_day_anchor_lat, end_of_day_anchor_lng, end_of_day_weight
         FROM users
        WHERE id = $1`,
      [instructorId],
    );
    const eod = eodRes.rows?.[0];
    if (eod) {
      if (typeof eod.end_of_day_anchor_enabled === 'boolean') {
        endOfDayAnchorEnabled = eod.end_of_day_anchor_enabled;
      }
      if (
        eod.end_of_day_anchor_type === 'instructor_home' ||
        eod.end_of_day_anchor_type === 'branch' ||
        eod.end_of_day_anchor_type === 'vehicle_home' ||
        eod.end_of_day_anchor_type === 'custom' ||
        eod.end_of_day_anchor_type === 'none'
      ) {
        endOfDayAnchorType = eod.end_of_day_anchor_type;
      }
      endOfDayAnchorBranchId = eod.end_of_day_anchor_branch_id ?? null;
      endOfDayAnchorAddress = eod.end_of_day_anchor_address ?? null;
      endOfDayAnchorLat = eod.end_of_day_anchor_lat ?? null;
      endOfDayAnchorLng = eod.end_of_day_anchor_lng ?? null;
      if (
        eod.end_of_day_weight === 'low' ||
        eod.end_of_day_weight === 'medium' ||
        eod.end_of_day_weight === 'high'
      ) {
        endOfDayWeight = eod.end_of_day_weight;
      }
    }
  } catch {
    // Ignore if test mock or pre-034 schema omits end_of_day columns
  }

  return {
    id: row.id,
    fullName: row.full_name ?? '',
    email: row.email ?? null,
    ...(row.role ? { role: row.role } : {}),
    schoolId: row.school_id ?? null,
    homeStreet: row.home_street ?? '',
    homePostalCode: row.home_postal_code ?? '',
    homeCity: row.home_city ?? '',
    homeLat: row.home_lat ?? null,
    homeLng: row.home_lng ?? null,
    remindersMasterEnabled: row.reminders_master_enabled ?? true,
    reminderOffsetHours: row.reminder_offset_hours ?? 12,
    notifyOnStudentCancel: row.notify_on_student_cancel ?? true,
    minCancelNoticeHours: row.min_cancel_notice_hours ?? 24,
    notifyStudentOnLessonCreated: row.notify_student_on_lesson_created ?? false,
    weeklyBriefingEnabled,
    weeklyBriefingWeekday,
    weeklyBriefingTime,
    lastWeeklyBriefingWeek,
    endOfDayAnchorEnabled,
    endOfDayAnchorType,
    endOfDayAnchorBranchId,
    endOfDayAnchorAddress,
    endOfDayAnchorLat,
    endOfDayAnchorLng,
    endOfDayWeight,
    preferredLanguage: await loadUserPreferredLanguage(instructorId, db),
  };
}

export async function loadLessonTopicTemplates(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<LessonTopicTemplateDto[]> {
  if (!schoolId) return [];
  const res = await db.query<{
    id: string;
    school_id: string;
    category: RideCategory;
    title: string;
    i18n_key?: string | null;
    sort_order: number;
    created_at?: Date | string;
  }>(
    `SELECT id, school_id, category, title, sort_order, created_at
       FROM lesson_topic_templates
      WHERE school_id = $1
      ORDER BY category ASC, sort_order ASC, created_at ASC`,
    [schoolId],
  );
  const i18nKeyMap = new Map<string, string | null>();
  try {
    const keyRes = await db.query<{ id: string; i18n_key: string | null }>(
      'SELECT id, i18n_key FROM lesson_topic_templates WHERE school_id = $1',
      [schoolId],
    );
    for (const kr of keyRes.rows) {
      i18nKeyMap.set(kr.id, kr.i18n_key ?? null);
    }
  } catch {
    // pre-042 schema or minimal mock
  }
  return res.rows.map((r) => ({
    id: r.id,
    schoolId: r.school_id,
    category: r.category,
    title: r.title,
    i18nKey: resolveLessonTopicI18nKey(r.title, r.i18n_key ?? i18nKeyMap.get(r.id) ?? null),
    sortOrder: Number(r.sort_order ?? 0),
    ...(r.created_at ? { createdAt: new Date(r.created_at).toISOString() } : {}),
  }));
}

export async function loadInstructorWorkspace(
  targetInstructorId: string,
  dbOrOptions?:
    | pg.Pool
    | pg.PoolClient
    | {
        schoolId?: string | null;
        currentUserRole?: UserRole;
        db?: pg.Pool | pg.PoolClient;
      },
): Promise<InstructorWorkspaceDto> {
  const isPoolOrClient =
    dbOrOptions && typeof (dbOrOptions as pg.Pool).query === 'function';
  const opts = isPoolOrClient
    ? { db: dbOrOptions as pg.Pool | pg.PoolClient }
    : (dbOrOptions as {
        schoolId?: string | null;
        currentUserRole?: UserRole;
        db?: pg.Pool | pg.PoolClient;
      }) ?? {};
  const db = opts.db ?? getPool();

  const instructorProfile = await loadInstructorProfile(targetInstructorId, db);
  const schoolOrLookupId =
    opts.schoolId ?? instructorProfile.schoolId ?? targetInstructorId;

  const [
    school,
    schoolInstructors,
    branches,
    vehicles,
    workRules,
    blockedPeriods,
    favoriteStudentIds,
    topicTemplates,
  ] = await Promise.all([
    opts.schoolId || instructorProfile.schoolId
      ? loadDrivingSchool(schoolOrLookupId, db)
      : Promise.resolve(null),
    opts.schoolId || instructorProfile.schoolId
      ? loadSchoolInstructors(schoolOrLookupId, db)
      : Promise.resolve([]),
    loadInstructorBranches(schoolOrLookupId, db),
    loadInstructorVehicles(schoolOrLookupId, db),
    loadInstructorWorkRules(targetInstructorId, db),
    loadInstructorBlockedPeriods(targetInstructorId, db),
    loadInstructorFavoriteIds(targetInstructorId, db),
    opts.schoolId || instructorProfile.schoolId
      ? loadLessonTopicTemplates(schoolOrLookupId, db)
      : Promise.resolve([]),
  ]);

  const effectiveRole = opts.currentUserRole ?? instructorProfile.role ?? 'instructor';
  const currentYear = Number(getBerlinTodayIso().slice(0, 4)) || new Date().getFullYear();
  const trafficProfilePromise: Promise<TrafficProfileDto | null> =
    opts.schoolId || instructorProfile.schoolId
      ? loadSchoolTrafficProfile(schoolOrLookupId, {
          fallbackFederalState: workRules.federalState,
          db,
        }).catch(() => null)
      : Promise.resolve(null);
  const [
    students,
    lessons,
    schoolLessons,
    specialLocations,
    vehicleBlockedPeriods,
    vehicleAvailabilityRules,
    openBillingSyncCount,
    examSessions,
    scheduleTimeBlocks,
    recentPlanBatches,
    aiLimits,
    rideBuddies,
    trafficProfile,
    schoolHolidays,
  ] = await Promise.all([
    loadInstructorStudents(schoolOrLookupId, vehicles, workRules, db, {
      targetInstructorId,
      favoriteIds: favoriteStudentIds,
    }),
    loadInstructorLessons(targetInstructorId, vehicles, db, schoolOrLookupId),
    loadSchoolLessons(schoolOrLookupId, vehicles, db),
    loadSchoolSpecialLocations(schoolOrLookupId, db).catch(() => [] as SpecialLocationDto[]),
    opts.schoolId || instructorProfile.schoolId
      ? loadSchoolVehicleBlockedPeriods(schoolOrLookupId, {
          fromIso: addDays(getBerlinTodayIso(), -30),
          db,
        }).catch(() => [] as VehicleBlockedPeriodDto[])
      : Promise.resolve([] as VehicleBlockedPeriodDto[]),
    opts.schoolId || instructorProfile.schoolId
      ? loadSchoolVehicleAvailabilityRules(schoolOrLookupId, { db }).catch(
          () => [] as VehicleAvailabilityRuleDto[],
        )
      : Promise.resolve([] as VehicleAvailabilityRuleDto[]),
    db
      .query<{ cnt: string }>(
        effectiveRole === 'instructor'
          ? `SELECT COUNT(*)::text AS cnt
                 FROM planned_rides
                WHERE instructor_id = $1
                  AND status IN ('completed', 'cancelled_billable')
                  AND billing_sync_status IN ('pending', 'exported')
                  AND (category <> 'practical_exam' OR COALESCE(billable_exam_fee, FALSE) = TRUE)`
          : `SELECT COUNT(*)::text AS cnt
                 FROM planned_rides
                WHERE (school_id = $1 OR (school_id IS NULL AND instructor_id = $1))
                  AND status IN ('completed', 'cancelled_billable')
                  AND billing_sync_status IN ('pending', 'exported')
                  AND (category <> 'practical_exam' OR COALESCE(billable_exam_fee, FALSE) = TRUE)`,
        [effectiveRole === 'instructor' ? targetInstructorId : schoolOrLookupId],
      )
      .then((res) => Number(res.rows[0]?.cnt ?? 0))
      .catch(() => 0),
    loadSchoolExamSessions(schoolOrLookupId, db, {
      instructorId: effectiveRole === 'instructor' ? targetInstructorId : null,
    }).catch(() => [] as ExamSessionDto[]),
    opts.schoolId || instructorProfile.schoolId
      ? loadSchoolScheduleTimeBlocks(schoolOrLookupId, {
          fromDate: addDays(getBerlinTodayIso(), -30),
          db,
        }).catch(() => [] as ScheduleTimeBlockDto[])
      : Promise.resolve([] as ScheduleTimeBlockDto[]),
    opts.schoolId || instructorProfile.schoolId
      ? loadRecentAiPlanningBatches(schoolOrLookupId, {
          instructorId: effectiveRole === 'instructor' ? targetInstructorId : null,
          days: 7,
          db,
        }).catch(() => [] as AiPlanningBatchDto[])
      : Promise.resolve([] as AiPlanningBatchDto[]),
    getAiPlanningLimitsSnapshot({
      instructorId: targetInstructorId,
      schoolId: schoolOrLookupId,
      db,
    }).catch(() => undefined),
    opts.schoolId || instructorProfile.schoolId
      ? loadSchoolRideBuddies(schoolOrLookupId, db).catch(() => [] as StudentRideBuddyDto[])
      : Promise.resolve([] as StudentRideBuddyDto[]),
    trafficProfilePromise,
    trafficProfilePromise.then((tp) =>
      loadSchoolHolidayPeriods(
        tp?.federalState ?? workRules.federalState ?? 'BY',
        [currentYear, currentYear + 1],
        { db },
      ).catch(() => [] as SchoolHolidayPeriodDto[]),
    ),
  ]);

  const studentsWithCountdown = attachExamCountdownsToStudents(
    students,
    schoolLessons,
    workRules,
    blockedPeriods,
    branches,
    undefined,
    school,
  );

  return {
    school,
    currentUserRole: effectiveRole,
    targetInstructorId,
    schoolInstructors,
    favoriteStudentIds,
    instructorProfile,
    branches,
    vehicles,
    workRules,
    blockedPeriods,
    students: studentsWithCountdown,
    lessons,
    schoolLessons,
    topicTemplates,
    specialLocations,
    vehicleBlockedPeriods,
    vehicleAvailabilityRules,
    openBillingSyncCount,
    examSessions,
    scheduleTimeBlocks,
    recentPlanBatches,
    ...(aiLimits ? { aiLimits } : {}),
    rideBuddies,
    ...(trafficProfile ? { trafficProfile } : {}),
    schoolHolidays,
  };
}

export async function loadHydratedSchoolStudents(
  schoolId: string,
  instructorId: string,
  preloadedSchoolLessons?: PlannedRideDto[],
  db: pg.Pool | pg.PoolClient = getPool(),
) {
  const [branches, vehicles, workRules, blockedPeriods, schoolLessons, school] = await Promise.all([
    loadInstructorBranches(schoolId, db),
    loadInstructorVehicles(schoolId, db),
    loadInstructorWorkRules(instructorId, db),
    loadInstructorBlockedPeriods(instructorId, db),
    preloadedSchoolLessons
      ? Promise.resolve(preloadedSchoolLessons)
      : loadSchoolLessons(schoolId, undefined, db),
    loadDrivingSchool(schoolId, db).catch(() => null),
  ]);
  const rawStudents = await loadInstructorStudents(schoolId, vehicles, workRules, db, {
    targetInstructorId: instructorId,
  });
  return {
    branches,
    vehicles,
    workRules,
    blockedPeriods,
    schoolLessons,
    students: attachExamCountdownsToStudents(
      rawStudents,
      schoolLessons,
      workRules,
      blockedPeriods,
      branches,
      undefined,
      school,
    ),
  };
}

export async function loadStudentLessonsForPortal(
  studentId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
) {
  type PortalRideRow = {
    id: string;
    lesson_date: string;
    start_time: string;
    end_time: string;
    duration_min: number;
    category: RideCategory | null;
    lesson_topic?: string | null;
    transmission: RideTransmissionType;
    transmission_used?: RideTransmissionType | null;
    manual_minutes?: number | null;
    is_b197_test_drive?: boolean | null;
    b197_test_drive_duration_min?: number | null;
    b197_test_drive_urban_rural_confirmed?: boolean | null;
    b197_test_drive_passed?: boolean | null;
    vehicle_code: string | null;
    vehicle_label: string | null;
    vehicle_type: VehicleType | null;
    secondary_vehicle_code: string | null;
    secondary_vehicle_type: VehicleType | null;
    branch_name: string | null;
    instructor_id: string | null;
    instructor_name: string | null;
    pickup_label: string;
    pickup_address: string;
    dropoff_label: string;
    dropoff_address: string;
    status: LessonStatus;
    cancellation_reason?: string | null;
    cancelled_at?: Date | string | null;
    signature_status?: SignatureStatus | null;
    signed_at?: Date | string | null;
    student_signature_data?: string | null;
    is_warm_up?: boolean;
    buddy_handover_ride_id?: string | null;
    buddy_student_full_name?: string | null;
    series_id?: string | null;
    original_instructor_id?: string | null;
    original_instructor_name?: string | null;
    billable_reason?: string | null;
    cancellation_fee_acknowledged?: boolean | null;
  };

  const res = await db
    .query<PortalRideRow>(
      `SELECT
         pr.id, pr.lesson_date, pr.start_time, pr.end_time, pr.duration_min,
         pr.category, pr.lesson_topic, pr.transmission,
         pr.transmission_used, pr.manual_minutes,
         COALESCE(pr.is_b197_test_drive, FALSE) AS is_b197_test_drive,
         pr.b197_test_drive_duration_min,
         COALESCE(pr.b197_test_drive_urban_rural_confirmed, FALSE) AS b197_test_drive_urban_rural_confirmed,
         COALESCE(pr.b197_test_drive_passed, FALSE) AS b197_test_drive_passed,
         v.code AS vehicle_code, v.label AS vehicle_label, v.vehicle_type AS vehicle_type,
         sv.code AS secondary_vehicle_code, sv.vehicle_type AS secondary_vehicle_type,
         b.name AS branch_name,
         pr.instructor_id,
         inst.full_name AS instructor_name,
         pr.pickup_label, pr.pickup_address,
         pr.dropoff_label, pr.dropoff_address,
         pr.status, pr.cancellation_reason, pr.cancelled_at,
         pr.billable_reason, COALESCE(pr.cancellation_fee_acknowledged, FALSE) AS cancellation_fee_acknowledged,
         pr.signature_status, pr.signed_at, pr.student_signature_data,
         COALESCE(pr.is_warm_up, FALSE) AS is_warm_up,
         pr.buddy_handover_ride_id,
         bstu.full_name AS buddy_student_full_name,
         pr.series_id,
         pr.original_instructor_id,
         orig_inst.full_name AS original_instructor_name
       FROM planned_rides pr
       LEFT JOIN vehicles v ON v.id = pr.vehicle_id
       LEFT JOIN vehicles sv ON sv.id = pr.secondary_vehicle_id
       LEFT JOIN branches b ON b.id = pr.branch_id
       LEFT JOIN users inst ON inst.id = pr.instructor_id
       LEFT JOIN planned_rides br ON br.id = pr.buddy_handover_ride_id
       LEFT JOIN users bstu ON bstu.id = br.student_id
       LEFT JOIN users orig_inst ON orig_inst.id = pr.original_instructor_id
       WHERE pr.student_id = $1
         AND COALESCE(pr.is_published, TRUE) = TRUE
       ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
      [studentId],
    )
    .catch(async () =>
      db.query<PortalRideRow>(
        `SELECT
           pr.id, pr.lesson_date, pr.start_time, pr.end_time, pr.duration_min,
           pr.category, pr.lesson_topic, pr.transmission,
           v.code AS vehicle_code, v.label AS vehicle_label, v.vehicle_type AS vehicle_type,
           sv.code AS secondary_vehicle_code, sv.vehicle_type AS secondary_vehicle_type,
           b.name AS branch_name,
           pr.instructor_id,
           inst.full_name AS instructor_name,
           pr.pickup_label, pr.pickup_address,
           pr.dropoff_label, pr.dropoff_address,
           pr.status, pr.cancellation_reason, pr.cancelled_at,
           pr.signature_status, pr.signed_at, pr.student_signature_data,
           COALESCE(pr.is_warm_up, FALSE) AS is_warm_up,
           pr.buddy_handover_ride_id,
           bstu.full_name AS buddy_student_full_name,
           pr.series_id,
           pr.original_instructor_id,
           orig_inst.full_name AS original_instructor_name
         FROM planned_rides pr
         LEFT JOIN vehicles v ON v.id = pr.vehicle_id
         LEFT JOIN vehicles sv ON sv.id = pr.secondary_vehicle_id
         LEFT JOIN branches b ON b.id = pr.branch_id
         LEFT JOIN users inst ON inst.id = pr.instructor_id
         LEFT JOIN planned_rides br ON br.id = pr.buddy_handover_ride_id
         LEFT JOIN users bstu ON bstu.id = br.student_id
         LEFT JOIN users orig_inst ON orig_inst.id = pr.original_instructor_id
         WHERE pr.student_id = $1
           AND COALESCE(pr.is_published, TRUE) = TRUE
         ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
        [studentId],
      ),
    );

  return res.rows.map((r) => {
    const fallbackLabel =
      r.transmission === 'automatic'
        ? 'Automatik'
        : r.transmission === 'none'
          ? 'Fahrzeug'
          : r.transmission === 'mixed'
            ? 'Kombination'
            : 'Schalter';
    return {
      id: r.id,
      date: String(r.lesson_date).slice(0, 10),
      startTime: normalizePgTime(r.start_time),
      endTime: normalizePgTime(r.end_time),
      durationMin: r.duration_min,
      category: r.category ?? 'regular',
      lessonTopic: r.lesson_topic ?? null,
      lessonTopicI18nKey: resolveLessonTopicI18nKey(r.lesson_topic, null),
      transmission: r.transmission,
      transmissionUsed: r.transmission_used ?? null,
      manualMinutes: r.manual_minutes ?? null,
      isB197TestDrive: Boolean(r.is_b197_test_drive),
      b197TestDriveDurationMin: r.b197_test_drive_duration_min ?? null,
      b197TestDriveUrbanRuralConfirmed: Boolean(r.b197_test_drive_urban_rural_confirmed),
      b197TestDrivePassed: Boolean(r.b197_test_drive_passed),
      vehicleCode: r.vehicle_code ?? fallbackLabel,
      vehicleLabel: r.vehicle_label ?? fallbackLabel,
      vehicleType: r.vehicle_type ?? null,
      secondaryVehicleCode: r.secondary_vehicle_code ?? null,
      secondaryVehicleType: r.secondary_vehicle_type ?? null,
      branchName: r.branch_name,
      instructorId: r.instructor_id ?? null,
      instructorName: r.instructor_name ?? null,
      pickupLabel: sanitizeLegacyCustomLabel(r.pickup_label, r.pickup_address),
      pickupAddress: r.pickup_address,
      dropoffLabel: sanitizeLegacyCustomLabel(r.dropoff_label, r.dropoff_address),
      dropoffAddress: r.dropoff_address,
      status: r.status,
      cancellationReason: r.cancellation_reason ?? null,
      cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
      signatureStatus: r.signature_status ?? 'unsigned',
      signedAt: r.signed_at ? new Date(r.signed_at).toISOString() : null,
      studentSignatureData: r.student_signature_data ?? null,
      isWarmUp: Boolean(r.is_warm_up),
      isPublished: true,
      buddyHandoverRideId: r.buddy_handover_ride_id ?? null,
      buddyHandoverFirstName: r.buddy_student_full_name
        ? extractFirstName(r.buddy_student_full_name)
        : null,
      seriesId: r.series_id ?? null,
      originalInstructorId: r.original_instructor_id ?? null,
      originalInstructorName: r.original_instructor_name ?? null,
      ...(r.billable_reason !== undefined ? { billableReason: r.billable_reason ?? null } : {}),
      ...(typeof r.cancellation_fee_acknowledged === 'boolean'
        ? { cancellationFeeAcknowledged: r.cancellation_fee_acknowledged }
        : {}),
    };
  });
}
