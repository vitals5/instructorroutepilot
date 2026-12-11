import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { loadRecentAiPlanningBatches } from '../services/aiPlanningBatches.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  B197ExamReadinessError,
  evaluateB197ExamReadinessGuard,
  loadStudentB197ProgressFromDb,
  resolveB197GuardConfig,
} from '../services/b197Progress.js';
import {
  ScheduleConflictError,
  checkRideConflictsTx,
  mapPgConflictError,
} from '../services/conflicts.js';
import {
  hashPassword,
  signShortNoticeOfferToken,
  verifyPassword,
} from '../services/crypto.js';
import {
  berlinLocalToUtcDate,
  formatDateDe,
  minutesToTime,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
  todayBerlinIso,
} from '../services/dateUtils.js';
import { formatAddress, parseSingleLineAddress } from '../services/distance.js';
import {
  evaluateNightRideDarknessWarning,
  resolveSchoolDarknessOptions,
} from '../services/darkness.js';
import { parseBerlinExamDateTime } from '../services/examCountdown.js';
import {
  evaluateExamMilestoneWarnings,
} from '../services/examSessions.js';
import {
  checkFahrlgDailyLimitTx,
  evaluateInstructorDayFahrlg,
  FahrlgLimitError,
  loadSchoolFahrlgConfig,
  resolveFahrlgComplianceConfig,
} from '../services/fahrlgCompliance.js';
import { computeGapFillerCandidates } from '../services/gapFillers.js';
import { getUserConsentsAndStatus } from '../services/legal.js';
import { INSTRUCTOR_LESSON_STATUSES } from '../services/lessonStatus.js';
import { sendStudentAvailabilityRequestEmail } from '../services/mailer.js';
import {
  cancelPendingCreatedNoticeJobs,
  cancelPendingRemindersForStudent,
  cancelRideReminderJobs,
  enqueueRideCreatedNotice,
  enqueueShortNoticeOfferJob,
  resyncUpcomingRemindersForInstructor,
  resyncUpcomingRemindersForStudent,
  syncRideReminderJob,
  triggerNotificationWorkerSoon,
} from '../services/notifications.js';
import { generateAiSchedulePlan } from '../services/openrouter.js';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  validatePasswordPolicy,
} from '../services/passwordPolicy.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  areActiveRideBuddiesFromMap,
  buildActiveBuddyPairsMap,
  linkBuddyHandoverRidesTx,
  loadSchoolRideBuddies,
} from '../services/rideBuddies.js';
import {
  normalizeRideCategory,
  syncRideCompletionCounters,
} from '../services/rideCounters.js';
import {
  isInstructorCapableRole,
  isSchoolAdminRole,
} from '../services/roles.js';
import {
  ensureMissingCoordinatesForInstructor,
  geocodeAddressServer,
  geocodeFreeformAddressServer,
} from '../services/routing.js';
import {
  doesScheduleTimeBlockApplyToInstructor,
  loadSchoolScheduleTimeBlocks,
} from '../services/scheduleTimeBlocks.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import { resolveSpecialRideChainConfig } from '../services/specialRideChains.js';
import { getActiveRidePlannerPromptVersionNumber } from '../services/settings.js';
import { issueAndMaybeSendStudentInvite } from '../services/studentInvites.js';
import {
  GEOCODING_FAILED_WARNING,
  loadSchoolSpecialLocations,
  normalizeIncomingAvailabilitySlot,
  resolveAvailabilityAdhocCoords,
  syncStudentDefaultHomeLocation,
} from '../services/studentLocations.js';
import {
  loadSchoolHolidayPeriods,
  loadSchoolTrafficProfile,
} from '../services/trafficProfiles.js';
import {
  estimateLocationTravel,
  type LocationDescriptor,
  resolveVehicleDayAnchorLocation,
} from '../services/distance.js';
import {
  SignatureLockedError,
  hasProtectedSignedFieldChanged,
  isRideSigned,
} from '../services/trainingProof.js';
import {
  resolveLessonTopicI18nKey,
  SUPPORTED_LANGUAGES,
} from '../services/i18n.js';
import {
  ALL_CALENDAR_RIDE_CATEGORIES,
  ALL_LICENSE_CLASSES,
  ALL_RIDE_CATEGORIES,
  ALL_VEHICLE_TYPES,
  DEFAULT_AI_PLANNING_OPTIONS,
  RIDE_CATEGORY_LABELS,
  isRideActiveStatus,
  isStudentTrainingActive,
} from '../services/trainingRules.js';
import {
  combineTransmissions,
  getRideUnitsCount,
  matchesPairedVehicleCategory,
  resolvePairedVehicleForPrimary,
  resolveRequiredVehicle,
} from '../services/vehicles.js';
import {
  checkVehicleSlotAvailability,
  loadSchoolVehicleAvailabilityRules,
} from '../services/vehicleAvailability.js';
import { loadSchoolVehicleBlockedPeriods } from '../services/vehicleBlockers.js';
import {
  loadDrivingSchool,
  loadExternalBusySlots,
  loadHydratedSchoolStudents,
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorFavoriteIds,
  loadInstructorLessons,
  loadInstructorProfile,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadInstructorWorkspace,
  loadLessonTopicTemplates,
  loadSchoolInstructors,
  loadSchoolLessons,
} from '../services/workspace.js';
import type {
  AiPlanningOptions,
  LessonStatus,
  LicenseClass,
  PlannedRideDto,
  PracticalExamStatus,
  RideCategory,
  RideTransmissionType,
  SignatureStatus,
  SupportedLanguage,
  TrainingStatus,
  VehicleAvailabilityMode,
  VehicleAvailabilityRuleDto,
  VehicleType,
} from '../types.js';
import { validateAiPlanRequestLimits } from '../services/aiUsage.js';
import { resolveAvailabilityPriority } from '../services/availabilityWindows.js';
import { aiPlanRequestSchema } from './aiPlanning.js';

const branchSchema = z
  .object({
    name: z.string().min(1).max(120),
    address: z.string().max(300).optional(),
    street: z.string().max(200).default(''),
    postalCode: z.string().max(20).default(''),
    city: z.string().max(120).default(''),
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0f766e'),
    isDefaultStart: z.boolean().default(false),
    isDefaultEnd: z.boolean().default(false),
    isActive: z.boolean().default(true),
  })
  .refine(
    (d) =>
      Boolean(
        d.address?.trim() || d.street.trim() || d.postalCode.trim() || d.city.trim(),
      ),
    { message: 'Bitte eine Adresse für die Filiale angeben.' },
  );

const licenseClassEnum = z.enum(ALL_LICENSE_CLASSES as [LicenseClass, ...LicenseClass[]]);
const vehicleTypeEnum = z.enum(ALL_VEHICLE_TYPES as [VehicleType, ...VehicleType[]]);

const vehicleSchema = z.object({
  code: z.string().min(1).max(40),
  label: z.string().min(1).max(120),
  vehicleType: vehicleTypeEnum.optional(),
  transmission: z.enum(['manual', 'automatic', 'none']),
  compatibleClasses: z.array(licenseClassEnum).min(1).optional(),
  homeLocation: z.string().max(250).default(''),
  homeBranchId: z.string().uuid().nullable().optional(),
  defaultInstructorId: z.string().uuid().nullable().optional(),
  usedPrivately: z.boolean().default(false),
  isDefaultForTransmission: z.boolean().default(false),
  isActive: z.boolean().default(true),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0f766e'),
  isElectric: z.boolean().default(false),
  maxConsecutiveDriveMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  requiredChargeDurationMinutes: z.number().int().min(0).max(480).nullable().optional(),
  preferredChargingLocation: z.string().trim().max(250).nullable().optional(),
  electricSeasonProfile: z.enum(['summer', 'winter']).default('summer'),
  nextInspectionDueDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()])
    .optional(),
  availabilityMode: z.enum(['unrestricted', 'scheduled_windows']).optional(),
  requiresPairedVehicle: z.boolean().optional(),
  pairedVehicleCategory: z
    .enum(['car', 'car_manual', 'car_automatic', 'motorcycle_chase', 'support_vehicle', 'trailer'])
    .nullable()
    .optional(),
  pairedVehicleId: z.string().uuid().nullable().optional(),
});

const instructorProfileSchema = z.object({
  homeAddress: z.string().max(300).optional(),
  homeStreet: z.string().max(200).default(''),
  homePostalCode: z.string().max(20).default(''),
  homeCity: z.string().max(120).default(''),
  homeLat: z.number().finite().nullable().optional(),
  homeLng: z.number().finite().nullable().optional(),
  remindersMasterEnabled: z.boolean().optional(),
  reminderOffsetHours: z.number().int().min(1).max(168).optional(),
  notifyOnStudentCancel: z.boolean().optional(),
  minCancelNoticeHours: z.number().int().min(0).max(168).optional(),
  notifyStudentOnLessonCreated: z.boolean().optional(),
  endOfDayAnchorEnabled: z.boolean().optional(),
  endOfDayAnchorType: z
    .enum(['instructor_home', 'branch', 'vehicle_home', 'custom', 'none'])
    .optional(),
  endOfDayAnchorBranchId: z.string().uuid().nullable().optional(),
  endOfDayAnchorAddress: z.string().max(300).nullable().optional(),
  endOfDayAnchorLat: z.number().finite().nullable().optional(),
  endOfDayAnchorLng: z.number().finite().nullable().optional(),
  endOfDayWeight: z.enum(['low', 'medium', 'high']).optional(),
});

const notificationSettingsSchema = z.object({
  remindersMasterEnabled: z.boolean(),
  reminderOffsetHours: z.number().int().min(1).max(168).optional(),
  notifyOnStudentCancel: z.boolean(),
  minCancelNoticeHours: z.number().int().min(0).max(168),
  notifyStudentOnLessonCreated: z.boolean().optional(),
});

function normalizeVehicleInput(d: z.infer<typeof vehicleSchema>): {
  vehicleType: VehicleType;
  compatibleClasses: LicenseClass[];
  homeLocation: string;
  homeBranchId: string | null;
  defaultInstructorId: string | null;
  isElectric: boolean;
  maxConsecutiveDriveMinutes: number | null;
  requiredChargeDurationMinutes: number | null;
  preferredChargingLocation: string | null;
  electricSeasonProfile: 'summer' | 'winter';
  nextInspectionDueDate: string | null;
} {
  const vehicleType: VehicleType =
    d.vehicleType ??
    (d.transmission === 'automatic'
      ? 'car_automatic'
      : d.transmission === 'none'
        ? 'trailer'
        : 'car_manual');

  const defaultClasses: LicenseClass[] =
    vehicleType === 'car_automatic'
      ? ['B78', 'B197']
      : vehicleType === 'trailer'
        ? ['BE']
        : vehicleType === 'motorcycle' || vehicleType === 'support_vehicle'
          ? ['A', 'A2', 'A1', 'AM']
          : ['B', 'B197'];

  const compatibleClasses =
    d.compatibleClasses && d.compatibleClasses.length > 0
      ? Array.from(new Set(d.compatibleClasses))
      : defaultClasses;

  const isElectric = Boolean(d.isElectric);
  return {
    vehicleType,
    compatibleClasses,
    homeLocation: d.homeLocation.trim(),
    homeBranchId: d.homeBranchId ?? null,
    defaultInstructorId: d.defaultInstructorId ?? null,
    isElectric,
    maxConsecutiveDriveMinutes: isElectric ? (d.maxConsecutiveDriveMinutes ?? null) : null,
    requiredChargeDurationMinutes: isElectric
      ? (d.requiredChargeDurationMinutes ?? null)
      : null,
    preferredChargingLocation: isElectric
      ? d.preferredChargingLocation?.trim() || null
      : null,
    electricSeasonProfile: isElectric && d.electricSeasonProfile === 'winter' ? 'winter' : 'summer',
    nextInspectionDueDate: d.nextInspectionDueDate?.trim() || null,
  };
}

async function buildVehicleAvailabilityBookingWarnings(
  client: import('pg').PoolClient,
  params: {
    schoolId: string;
    instructorId: string;
    candidates: Array<{
      instructorId?: string;
      vehicleId: string | null;
      secondaryVehicleId: string | null;
      date: string;
      startTime: string;
      endTime: string;
      status: LessonStatus;
    }>;
  },
): Promise<string[]> {
  const activeCandidates = params.candidates.filter((c) => isRideActiveStatus(c.status));
  if (activeCandidates.length === 0) return [];
  const vehIds = [
    ...new Set(
      activeCandidates.flatMap((c) =>
        [c.vehicleId, c.secondaryVehicleId].filter((id): id is string => Boolean(id)),
      ),
    ),
  ];
  if (vehIds.length === 0) return [];

  const vehRes = await client
    .query<{
      id: string;
      code: string;
      availability_mode?: VehicleAvailabilityMode | null;
    }>(
      `SELECT id, code, availability_mode
         FROM vehicles
        WHERE id = ANY($1::uuid[])
          AND (school_id = $2 OR instructor_id = $2)`,
      [vehIds, params.schoolId],
    )
    .catch(() => ({
      rows: [] as Array<{
        id: string;
        code: string;
        availability_mode?: VehicleAvailabilityMode | null;
      }>,
    }));

  const restrictedById = new Map(
    vehRes.rows
      .filter((v) => v.availability_mode === 'scheduled_windows')
      .map((v) => [
        v.id,
        {
          id: v.id,
          code: v.code,
          availabilityMode: 'scheduled_windows' as const,
        },
      ]),
  );
  if (restrictedById.size === 0) return [];

  const rules = await loadSchoolVehicleAvailabilityRules(params.schoolId, {
    db: client,
  }).catch(() => [] as VehicleAvailabilityRuleDto[]);

  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const cand of activeCandidates) {
    const candInstrId = cand.instructorId || params.instructorId;
    for (const vid of [cand.vehicleId, cand.secondaryVehicleId]) {
      if (!vid) continue;
      const veh = restrictedById.get(vid);
      if (!veh) continue;
      const check = checkVehicleSlotAvailability({
        vehicle: veh,
        rules,
        instructorId: candInstrId,
        dateIso: cand.date,
        startTime: cand.startTime,
        endTime: cand.endTime,
      });
      if (!check.available) {
        const nextHint = check.nextAvailableIsoWeek
          ? ` (nächste Zuweisung: ab KW ${check.nextAvailableIsoWeek})`
          : '';
        const whoHint = check.assignedInstructorName
          ? `an ${check.assignedInstructorName} zugewiesen`
          : 'nicht für diesen Fahrlehrer zugewiesen';
        const msg = `Hinweis Fahrzeug-Verfügbarkeit (${veh.code} am ${formatDateDe(cand.date)} ${cand.startTime}–${cand.endTime}): Fahrzeug ist in diesem Zeitfenster ${whoHint}${nextHint}.`;
        if (!seen.has(msg)) {
          seen.add(msg);
          warnings.push(msg);
        }
      }
    }
  }
  return warnings;
}

const dayScheduleSchema = z.object({
  enabled: z.boolean(),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

const workRulesSchema = z.object({
  activeDays: z.array(z.number().int().min(1).max(7)).min(1),
  daySchedules: z.object({
    mon: dayScheduleSchema,
    tue: dayScheduleSchema,
    wed: dayScheduleSchema,
    thu: dayScheduleSchema,
    fri: dayScheduleSchema,
    sat: dayScheduleSchema,
    sun: dayScheduleSchema,
  }),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  bufferMinutes: z.number().int().min(0).max(120),
  vehicleSwitchBufferMinutes: z.number().int().min(0).max(120),
  defaultLessonDurationMin: z.number().int().min(30).max(180),
  federalState: z.string().min(2).max(4),
  b197ManualFromLesson: z.number().int().min(1).max(100),
  b197ManualLessonCount: z.number().int().min(1).max(100).nullable(),
  routingSettings: z.object({
    enableExternalRouting: z.boolean(),
    osrmBaseUrl: z.string().url(),
    geocodingMode: z.enum(['address', 'postal_only']),
  }),
  inactiveStudentRetentionMonths: z.number().int().min(1).max(120).nullable().optional(),
  autoDeleteInactiveStudents: z.boolean().optional(),
});

const blockedPeriodSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.enum(['vacation', 'sick', 'holiday', 'other']),
  label: z.string().max(150).default(''),
});

const availabilitySlotSchema = z.object({
  dayOfWeek: z.number().int().min(1).max(7).nullable().optional(),
  specificDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  pickupOverrideAddress: z.string().max(250).nullable().optional(),
  pickupLocationType: z
    .enum(['student_location', 'branch', 'special_location', 'custom_adhoc'])
    .optional(),
  pickupLocationId: z.string().uuid().nullable().optional(),
  pickupAdhocAddress: z.string().max(250).nullable().optional(),
  dropoffLocationType: z
    .enum([
      'same_as_pickup',
      'student_location',
      'branch',
      'special_location',
      'custom_adhoc',
      'flexible',
    ])
    .optional(),
  dropoffLocationId: z.string().uuid().nullable().optional(),
  dropoffAdhocAddress: z.string().max(250).nullable().optional(),
  isExclusion: z.boolean().default(false),
  priority: z.enum(['preferred', 'available', 'blocked']).optional(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  note: z.string().max(200).nullable().optional(),
});

function findInvalidAvailabilityRangeError(
  slots: Array<z.infer<typeof availabilitySlotSchema>> | undefined,
): string | null {
  if (!slots) return null;
  for (const av of slots) {
    if (av.validFrom && av.validUntil && av.validUntil < av.validFrom) {
      return 'Das Ablaufdatum (Gültig bis) darf nicht vor dem Startdatum (Gültig ab) liegen.';
    }
  }
  return null;
}

async function insertStudentAvailabilityRowTx(
  client: import('pg').PoolClient,
  params: {
    studentId: string;
    av: z.infer<typeof availabilitySlotSchema>;
    pLat: number | null;
    pLng: number | null;
    dLat: number | null;
    dLng: number | null;
  },
): Promise<void> {
  const { studentId, av, pLat, pLng, dLat, dLng } = params;
  const norm = normalizeIncomingAvailabilitySlot(av);
  const effPriority = resolveAvailabilityPriority({
    isExclusion: av.isExclusion,
    priority: av.priority,
  });
  const effIsExclusion = effPriority === 'blocked';
  const needsPriorityCols =
    effPriority !== 'available' || Boolean(av.validFrom) || Boolean(av.validUntil);
  const hasExtendedFields =
    Boolean(av.pickupLocationType) ||
    Boolean(av.dropoffLocationType) ||
    Boolean(av.pickupAdhocAddress) ||
    Boolean(av.dropoffAdhocAddress) ||
    av.pickupLocationId !== undefined ||
    av.dropoffLocationId !== undefined;

  const runLegacyInsert = async () => {
    if (!hasExtendedFields) {
      await client.query(
        `INSERT INTO student_availabilities (
           student_id, day_of_week, specific_date, start_time, end_time,
           pickup_override_address, is_exclusion, note,
           pickup_override_lat, pickup_override_lng
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          studentId,
          av.specificDate ? null : av.dayOfWeek ?? null,
          av.specificDate ?? null,
          av.startTime,
          av.endTime,
          norm.legacyOverrideAddress,
          effIsExclusion,
          av.note?.trim() || null,
          pLat,
          pLng,
        ],
      );
    } else {
      await client.query(
        `INSERT INTO student_availabilities (
           student_id, day_of_week, specific_date, start_time, end_time,
           pickup_override_address, is_exclusion, note,
           pickup_override_lat, pickup_override_lng,
           pickup_location_type, pickup_location_id,
           pickup_adhoc_address, pickup_adhoc_lat, pickup_adhoc_lng,
           dropoff_location_type, dropoff_location_id,
           dropoff_adhoc_address, dropoff_adhoc_lat, dropoff_adhoc_lng
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [
          studentId,
          av.specificDate ? null : av.dayOfWeek ?? null,
          av.specificDate ?? null,
          av.startTime,
          av.endTime,
          norm.legacyOverrideAddress,
          effIsExclusion,
          av.note?.trim() || null,
          pLat,
          pLng,
          norm.pickupLocationType,
          norm.pickupLocationId,
          norm.pickupAdhocAddress,
          pLat,
          pLng,
          norm.dropoffLocationType,
          norm.dropoffLocationId,
          norm.dropoffAdhocAddress,
          dLat,
          dLng,
        ],
      );
    }
  };

  if (!needsPriorityCols) {
    await runLegacyInsert();
    return;
  }

  let insertedExt = false;
  try {
    await client.query('SAVEPOINT sp_inst_avail_priority');
    try {
      await client.query(
        `INSERT INTO student_availabilities (
           student_id, day_of_week, specific_date, start_time, end_time,
           pickup_override_address, is_exclusion, note,
           pickup_override_lat, pickup_override_lng,
           pickup_location_type, pickup_location_id,
           pickup_adhoc_address, pickup_adhoc_lat, pickup_adhoc_lng,
           dropoff_location_type, dropoff_location_id,
           dropoff_adhoc_address, dropoff_adhoc_lat, dropoff_adhoc_lng,
           priority, valid_from, valid_until
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
        [
          studentId,
          av.specificDate ? null : av.dayOfWeek ?? null,
          av.specificDate ?? null,
          av.startTime,
          av.endTime,
          norm.legacyOverrideAddress,
          effIsExclusion,
          av.note?.trim() || null,
          pLat,
          pLng,
          norm.pickupLocationType,
          norm.pickupLocationId,
          norm.pickupAdhocAddress,
          pLat,
          pLng,
          norm.dropoffLocationType,
          norm.dropoffLocationId,
          norm.dropoffAdhocAddress,
          dLat,
          dLng,
          effPriority,
          av.validFrom ?? null,
          av.validUntil ?? null,
        ],
      );
      await client.query('RELEASE SAVEPOINT sp_inst_avail_priority');
      insertedExt = true;
    } catch {
      await client.query('ROLLBACK TO SAVEPOINT sp_inst_avail_priority').catch(() => {});
    }
  } catch {
    // Mock DB client without SAVEPOINT support
  }
  if (!insertedExt) {
    await runLegacyInsert();
  }
}

const studentSchema = z.object({
  fullName: z.string().min(2).max(120),
  shortCode: z.string().max(20).nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  email: z.union([z.string().email(), z.literal(''), z.null()]).optional(),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH).optional(),
  primaryInstructorId: z.string().uuid().nullable().optional(),
  addToFavorites: z.boolean().optional(),
  homeAddress: z.string().max(300).optional(),
  homeStreet: z.string().max(200).default(''),
  homePostalCode: z.string().max(20).default(''),
  homeCity: z.string().max(120).default(''),
  homeLat: z.number().finite().nullable().optional(),
  homeLng: z.number().finite().nullable().optional(),
  defaultBranchId: z.string().uuid().nullable().optional(),
  licenseClass: licenseClassEnum.default('B'),
  completedLessonsCount: z.number().int().min(0).max(500).optional(),
  completedRegularUnits: z.number().int().min(0).max(500).optional(),
  completedOverlandUnits: z.number().int().min(0).max(200).default(0),
  completedHighwayUnits: z.number().int().min(0).max(200).default(0),
  completedNightUnits: z.number().int().min(0).max(200).default(0),
  completedSpecialUnits: z.number().int().min(0).max(200).default(0),
  b197SwitchAtLesson: z.number().int().min(1).max(100).nullable().optional(),
  vehicleOverrideId: z.string().uuid().nullable().optional(),
  secondaryVehicleOverrideId: z.string().uuid().nullable().optional(),
  transmissionOverride: z.enum(['manual', 'automatic', 'none']).nullable().optional(),
  desiredLessonsPerWeek: z.number().int().min(0).max(20).default(2),
  lessonDurationMin: z.union([z.literal(45), z.literal(90), z.literal(135)]).default(45),
  studentStatus: z.enum(['active', 'paused', 'completed']).default('active'),
  trainingStatus: z.enum(['active', 'paused', 'passed', 'archived']).optional(),
  createdViaQuickAdd: z.boolean().optional(),
  notes: z.string().max(1000).nullable().optional(),
  isActive: z.boolean().default(true),
  reminderEmailsEnabled: z.boolean().optional(),
  reminder24hEnabled: z.boolean().optional(),
  reminder2hEnabled: z.boolean().optional(),
  sendInviteEmail: z.boolean().optional(),
  availabilities: z.array(availabilitySlotSchema).optional(),
  practicalExamDate: z.string().max(40).nullable().optional(),
  practicalExamTime: z
    .union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal(''), z.null()])
    .optional(),
  practicalExamDurationMin: z.number().int().min(30).max(240).optional(),
  practicalExamStatus: z.enum(['none', 'scheduled', 'passed', 'failed']).optional(),
  practicalExamVisibleToStudent: z.boolean().optional(),
  estimatedRemainingRegularUnits: z.number().int().min(0).max(500).optional(),
  examCountdownBufferDays: z.number().int().min(0).max(30).optional(),
  examAutoAdjustWeeklyTarget: z.boolean().optional(),
  syncExamCalendarBlock: z.boolean().optional(),
  removeExamCalendarBlock: z.boolean().optional(),
  openForShortNotice: z.boolean().optional(),
  customFreeCancellationHours: z.number().int().min(0).max(168).nullable().optional(),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES as ['de', ...SupportedLanguage[]]).optional(),
  availabilityReminderOptIn: z.boolean().optional(),
  allowRideBuddy: z.boolean().optional(),
  theoryExamPassed: z.boolean().optional(),
  theoryExamPassedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  basicTrainingCompleted: z.boolean().optional(),
  examReadinessApproved: z.boolean().optional(),
});

const lessonSchema = z.object({
  studentId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  vehicleId: z.string().uuid().nullable().optional(),
  secondaryVehicleId: z.string().uuid().nullable().optional(),
  transmission: z.enum(['manual', 'automatic', 'mixed', 'none']).optional(),
  category: z
    .enum(ALL_CALENDAR_RIDE_CATEGORIES as ['regular', ...RideCategory[]])
    .default('regular'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  pickupType: z.enum(['home', 'branch', 'meeting_point', 'custom', 'handoff']).default('home'),
  pickupLabel: z.string().max(200).default(''),
  pickupAddress: z.string().max(300).default(''),
  pickupLat: z.number().finite().nullable().optional(),
  pickupLng: z.number().finite().nullable().optional(),
  dropoffType: z.enum(['home', 'branch', 'meeting_point', 'custom', 'handoff']).default('home'),
  dropoffLabel: z.string().max(200).default(''),
  dropoffAddress: z.string().max(300).default(''),
  dropoffLat: z.number().finite().nullable().optional(),
  dropoffLng: z.number().finite().nullable().optional(),
  estimatedDeadheadMin: z.number().int().min(0).max(300).default(0),
  estimatedDeadheadKm: z.number().min(0).max(500).default(0),
  status: z.enum(INSTRUCTOR_LESSON_STATUSES).default('confirmed'),
  lessonTopic: z.string().trim().max(250).nullable().optional(),
  internalNotes: z.string().trim().max(1500).nullable().optional(),
  aiNote: z.string().max(1200).nullable().optional(),
  source: z.enum(['manual', 'ai']).default('manual'),
  sendCreationEmail: z.boolean().optional(),
  filledCancelledRideId: z.string().uuid().nullable().optional(),
  confirmFahrlgOverride: z.boolean().optional(),
  confirmB197Override: z.boolean().optional(),
  b197OverrideReason: z.string().trim().max(500).nullable().optional(),
  isPublished: z.boolean().optional(),
  buddyHandoverRideId: z.string().uuid().nullable().optional(),
});

function normalizeIncomingAddress(raw: {
  address?: string;
  street: string;
  postalCode: string;
  city: string;
}): { street: string; postalCode: string; city: string } {
  if (raw.address?.trim()) {
    return parseSingleLineAddress(raw.address);
  }
  if (!raw.postalCode.trim() && !raw.city.trim() && raw.street.trim()) {
    return parseSingleLineAddress(raw.street);
  }
  return {
    street: raw.street.trim(),
    postalCode: raw.postalCode.trim(),
    city: raw.city.trim(),
  };
}

async function resolveCoordsOnSave(params: {
  instructorId: string;
  address: { street: string; postalCode: string; city: string };
  incomingLat: number | null | undefined;
  incomingLng: number | null | undefined;
  existing?: {
    street: string | null;
    postalCode: string | null;
    city: string | null;
    lat: number | null;
    lng: number | null;
  };
}): Promise<{ lat: number | null; lng: number | null; addressChanged: boolean }> {
  const street = params.address.street.trim();
  const postalCode = params.address.postalCode.trim();
  const city = params.address.city.trim();

  const addressChanged = Boolean(
    params.existing &&
      ((params.existing.street ?? '').trim() !== street ||
        (params.existing.postalCode ?? '').trim() !== postalCode ||
        (params.existing.city ?? '').trim() !== city),
  );
  const coordsUnchanged = Boolean(
    params.existing &&
      (params.incomingLat ?? null) === (params.existing.lat ?? null) &&
      (params.incomingLng ?? null) === (params.existing.lng ?? null),
  );

  const hasAddress = Boolean(street || postalCode || city);
  const needsLookup =
    params.incomingLat == null ||
    params.incomingLng == null ||
    (addressChanged && coordsUnchanged);

  if (needsLookup && hasAddress) {
    const rules = await loadInstructorWorkRules(params.instructorId);
    const geo = await geocodeAddressServer(
      { street, postalCode, city },
      rules.routingSettings.geocodingMode,
    );
    if (geo) {
      return { lat: geo.lat, lng: geo.lng, addressChanged };
    }
    if (addressChanged && coordsUnchanged) {
      return { lat: null, lng: null, addressChanged };
    }
  }

  return {
    lat: params.incomingLat ?? null,
    lng: params.incomingLng ?? null,
    addressChanged,
  };
}

async function validateSchoolInstructorId(
  schoolId: string,
  candidateId: string | null | undefined,
): Promise<boolean> {
  if (!candidateId) return true;
  const res = await getPool().query<{ id: string }>(
    `SELECT id FROM users
      WHERE id = $1
        AND school_id = $2
        AND role IN ('school_admin', 'instructor')`,
    [candidateId, schoolId],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function registerInstructorRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');
  const templateManageGuard = requireRole('school_admin', 'instructor');

  app.get('/api/instructor/workspace', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    return loadInstructorWorkspace(ctx.targetInstructorId!, {
      schoolId: ctx.schoolId,
      currentUserRole: ctx.authUser.role,
    });
  });

  app.put('/api/instructor/profile', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;

    const parsed = instructorProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message || 'Ungültige Profildaten.' });
    }
    const d = parsed.data;
    const normAddr = normalizeIncomingAddress({
      address: d.homeAddress,
      street: d.homeStreet,
      postalCode: d.homePostalCode,
      city: d.homeCity,
    });
    const hasAddress = Boolean(normAddr.street || normAddr.postalCode || normAddr.city);
    let resolvedLat: number | null = null;
    let resolvedLng: number | null = null;

    if (hasAddress) {
      const existing = await loadInstructorProfile(instructorId);
      const resolved = await resolveCoordsOnSave({
        instructorId,
        address: normAddr,
        incomingLat: d.homeLat,
        incomingLng: d.homeLng,
        existing: {
          street: existing.homeStreet,
          postalCode: existing.homePostalCode,
          city: existing.homeCity,
          lat: existing.homeLat,
          lng: existing.homeLng,
        },
      });
      resolvedLat = resolved.lat;
      resolvedLng = resolved.lng;
    }

    await getPool().query(
      `UPDATE users
       SET home_street = $1, home_postal_code = $2, home_city = $3,
           home_lat = $4, home_lng = $5,
           reminders_master_enabled = COALESCE($7, reminders_master_enabled),
           reminder_offset_hours = COALESCE($8, reminder_offset_hours),
           notify_on_student_cancel = COALESCE($9, notify_on_student_cancel),
           min_cancel_notice_hours = COALESCE($10, min_cancel_notice_hours),
           notify_student_on_lesson_created = COALESCE($11, notify_student_on_lesson_created),
           updated_at = NOW()
       WHERE id = $6 AND role IN ('instructor', 'school_admin')`,
      [
        normAddr.street,
        normAddr.postalCode,
        normAddr.city,
        resolvedLat,
        resolvedLng,
        instructorId,
        d.remindersMasterEnabled ?? null,
        d.reminderOffsetHours ?? null,
        d.notifyOnStudentCancel ?? null,
        d.minCancelNoticeHours ?? null,
        d.notifyStudentOnLessonCreated ?? null,
      ],
    );

    if (
      d.remindersMasterEnabled !== undefined ||
      d.reminderOffsetHours !== undefined
    ) {
      await resyncUpcomingRemindersForInstructor(instructorId).catch(() => {});
    }

    if (
      d.endOfDayAnchorEnabled !== undefined ||
      d.endOfDayAnchorType !== undefined ||
      d.endOfDayAnchorBranchId !== undefined ||
      d.endOfDayAnchorAddress !== undefined ||
      d.endOfDayWeight !== undefined
    ) {
      const eodEnabled = d.endOfDayAnchorEnabled ?? true;
      const eodType = !eodEnabled ? 'none' : d.endOfDayAnchorType ?? 'instructor_home';
      const eodWeight = d.endOfDayWeight ?? 'medium';
      const eodBranchId = eodType === 'branch' ? d.endOfDayAnchorBranchId ?? null : null;
      const eodAddress = eodType === 'custom' ? d.endOfDayAnchorAddress?.trim() || null : null;
      let eodLat: number | null = eodType === 'custom' ? d.endOfDayAnchorLat ?? null : null;
      let eodLng: number | null = eodType === 'custom' ? d.endOfDayAnchorLng ?? null : null;

      if (eodType === 'custom' && eodAddress && (eodLat == null || eodLng == null)) {
        const geo = await geocodeFreeformAddressServer(eodAddress).catch(() => ({
          lat: null,
          lng: null,
        }));
        eodLat = geo?.lat ?? null;
        eodLng = geo?.lng ?? null;
      }

      await getPool()
        .query(
          `UPDATE users
              SET end_of_day_anchor_enabled = $1,
                  end_of_day_anchor_type = $2,
                  end_of_day_anchor_branch_id = $3,
                  end_of_day_anchor_address = $4,
                  end_of_day_anchor_lat = $5,
                  end_of_day_anchor_lng = $6,
                  end_of_day_weight = $7,
                  updated_at = NOW()
            WHERE id = $8 AND role IN ('instructor', 'school_admin')`,
          [
            eodEnabled,
            eodType,
            eodBranchId,
            eodAddress,
            eodLat,
            eodLng,
            eodWeight,
            instructorId,
          ],
        )
        .catch(() => undefined);

      await recordSecurityAuditEvent({
        eventType: 'END_OF_DAY_ANCHOR_UPDATED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          instructorId,
          enabled: eodEnabled,
          anchorType: eodType,
          weight: eodWeight,
        },
      });
    }

    const instructorProfile = await loadInstructorProfile(instructorId);
    return reply.send({ instructorProfile });
  });

  app.put(
    '/api/instructor/notification-settings',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;

      const parsed = notificationSettingsSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Benachrichtigungseinstellungen.',
        });
      }
      const d = parsed.data;
      await getPool().query(
        `UPDATE users
            SET reminders_master_enabled = $1,
                reminder_offset_hours = COALESCE($2, reminder_offset_hours),
                notify_on_student_cancel = $3,
                min_cancel_notice_hours = $4,
                notify_student_on_lesson_created = COALESCE($5, notify_student_on_lesson_created),
                updated_at = NOW()
          WHERE id = $6 AND role IN ('instructor', 'school_admin')`,
        [
          d.remindersMasterEnabled,
          d.reminderOffsetHours ?? null,
          d.notifyOnStudentCancel,
          d.minCancelNoticeHours,
          d.notifyStudentOnLessonCreated ?? null,
          instructorId,
        ],
      );

      await resyncUpcomingRemindersForInstructor(instructorId).catch(() => {});
      await recordSecurityAuditEvent({
        eventType: 'NOTIFICATION_SETTINGS_UPDATED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          targetInstructorId: instructorId,
          remindersMasterEnabled: d.remindersMasterEnabled,
          reminderOffsetHours: d.reminderOffsetHours,
          notifyOnStudentCancel: d.notifyOnStudentCancel,
          minCancelNoticeHours: d.minCancelNoticeHours,
          notifyStudentOnLessonCreated: d.notifyStudentOnLessonCreated,
        },
      });

      const instructorProfile = await loadInstructorProfile(instructorId);
      return reply.send({ instructorProfile });
    },
  );

  // --- Branches (School-wide; managed by school_admin) ---
  app.post('/api/instructor/branches', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    if (!isSchoolAdminRole(ctx.authUser.role)) {
      return reply.code(403).send({
        error: 'Nur die Fahrschulleitung darf Filialen anlegen, ändern oder löschen.',
      });
    }
    const parsed = branchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Filialdaten.' });
    }
    const d = parsed.data;
    const normAddr = normalizeIncomingAddress({
      address: d.address,
      street: d.street,
      postalCode: d.postalCode,
      city: d.city,
    });
    const resolved = await resolveCoordsOnSave({
      instructorId: ctx.targetInstructorId!,
      address: normAddr,
      incomingLat: d.lat,
      incomingLng: d.lng,
    });

    await withTransaction(async (client) => {
      if (d.isDefaultStart) {
        await client.query(
          'UPDATE branches SET is_default_start = FALSE WHERE (school_id = $1 OR instructor_id = $1)',
          [ctx.schoolId],
        );
      }
      await client.query(
        `INSERT INTO branches (
           school_id, instructor_id, name, street, postal_code, city, lat, lng, color,
           is_default_start, is_default_end, is_active
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          ctx.schoolId,
          ctx.targetInstructorId,
          d.name.trim(),
          normAddr.street,
          normAddr.postalCode,
          normAddr.city,
          resolved.lat,
          resolved.lng,
          d.color,
          d.isDefaultStart,
          d.isDefaultEnd,
          d.isActive,
        ],
      );
    });
    return reply.code(201).send({ branches: await loadInstructorBranches(ctx.schoolId) });
  });

  app.put('/api/instructor/branches/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    if (!isSchoolAdminRole(ctx.authUser.role)) {
      return reply.code(403).send({
        error: 'Nur die Fahrschulleitung darf Filialen anlegen, ändern oder löschen.',
      });
    }
    const { id } = request.params as { id: string };
    const parsed = branchSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Filialdaten.' });
    }
    const d = parsed.data;
    const normAddr = normalizeIncomingAddress({
      address: d.address,
      street: d.street,
      postalCode: d.postalCode,
      city: d.city,
    });

    const existingRes = await getPool().query<{
      street: string;
      postal_code: string;
      city: string;
      lat: number | null;
      lng: number | null;
    }>(
      'SELECT street, postal_code, city, lat, lng FROM branches WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)',
      [id, ctx.schoolId],
    );
    if (existingRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Filiale nicht gefunden.' });
    }
    const prev = existingRes.rows[0];
    const resolved = await resolveCoordsOnSave({
      instructorId: ctx.targetInstructorId!,
      address: normAddr,
      incomingLat: d.lat,
      incomingLng: d.lng,
      existing: {
        street: prev.street,
        postalCode: prev.postal_code,
        city: prev.city,
        lat: prev.lat,
        lng: prev.lng,
      },
    });

    await withTransaction(async (client) => {
      if (d.isDefaultStart) {
        await client.query(
          'UPDATE branches SET is_default_start = FALSE WHERE (school_id = $1 OR instructor_id = $1)',
          [ctx.schoolId],
        );
      }
      await client.query(
        `UPDATE branches
         SET name=$1, street=$2, postal_code=$3, city=$4, lat=$5, lng=$6,
             color=$7, is_default_start=$8, is_default_end=$9, is_active=$10
         WHERE id=$11 AND (school_id=$12 OR instructor_id=$12)`,
        [
          d.name.trim(),
          normAddr.street,
          normAddr.postalCode,
          normAddr.city,
          resolved.lat,
          resolved.lng,
          d.color,
          d.isDefaultStart,
          d.isDefaultEnd,
          d.isActive,
          id,
          ctx.schoolId,
        ],
      );
      if (resolved.lat !== null && resolved.lng !== null) {
        await client.query(
          `UPDATE planned_rides SET pickup_lat = $1, pickup_lng = $2, updated_at = NOW()
           WHERE (school_id = $3 OR instructor_id = $3) AND branch_id = $4 AND pickup_type = 'branch'
             AND (pickup_lat IS NULL OR pickup_lng IS NULL OR ($5::boolean AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')))`,
          [resolved.lat, resolved.lng, ctx.schoolId, id, resolved.addressChanged],
        );
        await client.query(
          `UPDATE planned_rides SET dropoff_lat = $1, dropoff_lng = $2, updated_at = NOW()
           WHERE (school_id = $3 OR instructor_id = $3) AND branch_id = $4 AND dropoff_type = 'branch'
             AND (dropoff_lat IS NULL OR dropoff_lng IS NULL OR ($5::boolean AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_billable', 'cancelled_free', 'no_show')))`,
          [resolved.lat, resolved.lng, ctx.schoolId, id, resolved.addressChanged],
        );
      }
    });

    const [branches, lessons, schoolLessons] = await Promise.all([
      loadInstructorBranches(ctx.schoolId),
      loadInstructorLessons(ctx.targetInstructorId!, undefined, undefined, ctx.schoolId),
      loadSchoolLessons(ctx.schoolId),
    ]);
    return reply.send({ branches, lessons, schoolLessons });
  });

  app.delete('/api/instructor/branches/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    if (!isSchoolAdminRole(ctx.authUser.role)) {
      return reply.code(403).send({
        error: 'Nur die Fahrschulleitung darf Filialen anlegen, ändern oder löschen.',
      });
    }
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Filial-ID.' });
    }
    const res = await getPool().query(
      'DELETE FROM branches WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)',
      [id, ctx.schoolId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Filiale nicht gefunden.' });
    return reply.send({ branches: await loadInstructorBranches(ctx.schoolId) });
  });

  // --- Shared Fleet Vehicles (School-wide; managed by school_admin) ---
  app.post('/api/instructor/vehicles', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    if (!isSchoolAdminRole(ctx.authUser.role)) {
      return reply.code(403).send({
        error: 'Nur die Fahrschulleitung darf den gemeinsamen Fuhrpark verwalten.',
      });
    }
    const parsed = vehicleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Fahrzeugdaten.' });
    }
    const d = parsed.data;
    const norm = normalizeVehicleInput(d);
    if (norm.defaultInstructorId && !(await validateSchoolInstructorId(ctx.schoolId, norm.defaultInstructorId))) {
      return reply.code(400).send({
        error: 'Bevorzugter Stamm-Fahrlehrer gehört nicht zu dieser Fahrschule.',
      });
    }
    if (d.pairedVehicleId) {
      const partnerRes = await getPool()
        .query<{ id: string }>(
          `SELECT id FROM vehicles WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1`,
          [d.pairedVehicleId, ctx.schoolId],
        )
        .catch(() => ({ rows: [] as Array<{ id: string }> }));
      if (partnerRes.rows.length === 0) {
        return reply.code(400).send({
          error: 'Ausgewähltes gekoppeltes Partnerfahrzeug gehört nicht zu dieser Fahrschule.',
        });
      }
    }

    await withTransaction(async (client) => {
      if (d.isDefaultForTransmission) {
        await client.query(
          'UPDATE vehicles SET is_default_for_transmission = FALSE WHERE (school_id = $1 OR instructor_id = $1) AND transmission = $2',
          [ctx.schoolId, d.transmission],
        );
      }
      await client.query(
        `INSERT INTO vehicles (
           school_id, instructor_id, default_instructor_id, code, label, vehicle_type,
           transmission, compatible_classes, home_location, home_branch_id, used_privately,
           is_default_for_transmission, is_active, color,
           is_electric, max_consecutive_drive_minutes, required_charge_duration_minutes,
           preferred_charging_location, electric_season_profile, next_inspection_due_date
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::date)`,
        [
          ctx.schoolId,
          ctx.targetInstructorId,
          norm.defaultInstructorId,
          d.code.trim(),
          d.label.trim(),
          norm.vehicleType,
          d.transmission,
          norm.compatibleClasses,
          norm.homeLocation,
          norm.homeBranchId,
          d.usedPrivately,
          d.isDefaultForTransmission,
          d.isActive,
          d.color,
          norm.isElectric,
          norm.maxConsecutiveDriveMinutes,
          norm.requiredChargeDurationMinutes,
          norm.preferredChargingLocation,
          norm.electricSeasonProfile,
          norm.nextInspectionDueDate,
        ],
      );
      if (d.availabilityMode === 'scheduled_windows') {
        await client
          .query(
            `UPDATE vehicles
                SET availability_mode = $1
              WHERE (school_id = $2 OR instructor_id = $2)
                AND code = $3`,
            [d.availabilityMode, ctx.schoolId, d.code.trim()],
          )
          .catch(() => undefined);
      }
      if (
        d.requiresPairedVehicle !== undefined ||
        d.pairedVehicleCategory !== undefined ||
        d.pairedVehicleId !== undefined
      ) {
        const reqPaired = Boolean(d.requiresPairedVehicle);
        await client
          .query(
            `UPDATE vehicles
                SET requires_paired_vehicle = $1,
                    paired_vehicle_category = $2,
                    paired_vehicle_id = $3
              WHERE (school_id = $4 OR instructor_id = $4)
                AND code = $5`,
            [
              reqPaired,
              reqPaired ? d.pairedVehicleCategory ?? null : null,
              reqPaired ? d.pairedVehicleId ?? null : null,
              ctx.schoolId,
              d.code.trim(),
            ],
          )
          .catch(() => undefined);
      }
    });
    return reply.code(201).send({ vehicles: await loadInstructorVehicles(ctx.schoolId) });
  });

  app.put('/api/instructor/vehicles/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    if (!isSchoolAdminRole(ctx.authUser.role)) {
      return reply.code(403).send({
        error: 'Nur die Fahrschulleitung darf den gemeinsamen Fuhrpark verwalten.',
      });
    }
    const { id } = request.params as { id: string };
    const parsed = vehicleSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Fahrzeugdaten.' });
    }
    const d = parsed.data;
    const norm = normalizeVehicleInput(d);
    if (norm.defaultInstructorId && !(await validateSchoolInstructorId(ctx.schoolId, norm.defaultInstructorId))) {
      return reply.code(400).send({
        error: 'Bevorzugter Stamm-Fahrlehrer gehört nicht zu dieser Fahrschule.',
      });
    }
    if (d.pairedVehicleId) {
      if (d.pairedVehicleId === id) {
        return reply.code(400).send({
          error: 'Ein Fahrzeug kann nicht mit sich selbst gekoppelt werden.',
        });
      }
      const partnerRes = await getPool()
        .query<{ id: string }>(
          `SELECT id FROM vehicles WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1`,
          [d.pairedVehicleId, ctx.schoolId],
        )
        .catch(() => ({ rows: [] as Array<{ id: string }> }));
      if (partnerRes.rows.length === 0) {
        return reply.code(400).send({
          error: 'Ausgewähltes gekoppeltes Partnerfahrzeug gehört nicht zu dieser Fahrschule.',
        });
      }
    }

    const ok = await withTransaction(async (client) => {
      if (d.isDefaultForTransmission) {
        await client.query(
          'UPDATE vehicles SET is_default_for_transmission = FALSE WHERE (school_id = $1 OR instructor_id = $1) AND transmission = $2',
          [ctx.schoolId, d.transmission],
        );
      }
      const res = await client.query(
        `UPDATE vehicles
         SET code=$1, label=$2, vehicle_type=$3, transmission=$4, compatible_classes=$5,
             home_location=$6, home_branch_id=$7, default_instructor_id=$8, used_privately=$9,
             is_default_for_transmission=$10, is_active=$11, color=$12,
             is_electric=$15, max_consecutive_drive_minutes=$16, required_charge_duration_minutes=$17,
             preferred_charging_location=$18, electric_season_profile=$19, next_inspection_due_date=$20::date
         WHERE id=$13 AND (school_id=$14 OR instructor_id=$14)`,
        [
          d.code.trim(),
          d.label.trim(),
          norm.vehicleType,
          d.transmission,
          norm.compatibleClasses,
          norm.homeLocation,
          norm.homeBranchId,
          norm.defaultInstructorId,
          d.usedPrivately,
          d.isDefaultForTransmission,
          d.isActive,
          d.color,
          id,
          ctx.schoolId,
          norm.isElectric,
          norm.maxConsecutiveDriveMinutes,
          norm.requiredChargeDurationMinutes,
          norm.preferredChargingLocation,
          norm.electricSeasonProfile,
          norm.nextInspectionDueDate,
        ],
      );
      if ((res.rowCount ?? 0) > 0 && d.availabilityMode !== undefined) {
        await client
          .query(
            `UPDATE vehicles
                SET availability_mode = $1
              WHERE id = $2
                AND (school_id = $3 OR instructor_id = $3)`,
            [d.availabilityMode, id, ctx.schoolId],
          )
          .catch(() => undefined);
      }
      if (
        (res.rowCount ?? 0) > 0 &&
        (d.requiresPairedVehicle !== undefined ||
          d.pairedVehicleCategory !== undefined ||
          d.pairedVehicleId !== undefined)
      ) {
        const reqPaired = Boolean(d.requiresPairedVehicle);
        await client
          .query(
            `UPDATE vehicles
                SET requires_paired_vehicle = $1,
                    paired_vehicle_category = $2,
                    paired_vehicle_id = $3
              WHERE id = $4
                AND (school_id = $5 OR instructor_id = $5)`,
            [
              reqPaired,
              reqPaired ? d.pairedVehicleCategory ?? null : null,
              reqPaired ? d.pairedVehicleId ?? null : null,
              id,
              ctx.schoolId,
            ],
          )
          .catch(() => undefined);
      }
      return (res.rowCount ?? 0) > 0;
    });
    if (!ok) return reply.code(404).send({ error: 'Fahrzeug nicht gefunden.' });
    return reply.send({ vehicles: await loadInstructorVehicles(ctx.schoolId) });
  });

  app.patch(
    '/api/instructor/vehicles/:id/electric-profile',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { id } = request.params as { id: string };
      const bodySchema = z.object({
        electricSeasonProfile: z.enum(['summer', 'winter']),
      });
      const parsed = bodySchema.safeParse(request.body ?? {});
      if (!z.string().uuid().safeParse(id).success || !parsed.success) {
        return reply.code(400).send({ error: 'Ungültiges E-Auto-Saisonprofil.' });
      }
      const res = await getPool().query(
        `UPDATE vehicles
            SET electric_season_profile = $1
          WHERE id = $2
            AND (school_id = $3 OR instructor_id = $3)
            AND is_electric = TRUE`,
        [parsed.data.electricSeasonProfile, id, ctx.schoolId],
      );
      if ((res.rowCount ?? 0) === 0) {
        return reply.code(404).send({ error: 'E-Fahrzeug nicht gefunden.' });
      }
      return reply.send({ vehicles: await loadInstructorVehicles(ctx.schoolId) });
    },
  );

  app.delete('/api/instructor/vehicles/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    if (!isSchoolAdminRole(ctx.authUser.role)) {
      return reply.code(403).send({
        error: 'Nur die Fahrschulleitung darf den gemeinsamen Fuhrpark verwalten.',
      });
    }
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Fahrzeug-ID.' });
    }
    const res = await getPool().query(
      'DELETE FROM vehicles WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)',
      [id, ctx.schoolId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Fahrzeug nicht gefunden.' });
    return reply.send({ vehicles: await loadInstructorVehicles(ctx.schoolId) });
  });

  // --- Work Rules & B197 Settings (per targetInstructorId) ---
  app.put('/api/instructor/work-rules', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;

    const parsed = workRulesSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Arbeitszeit- oder B197-Einstellungen.' });
    }
    const d = parsed.data;
    await getPool().query(
      `INSERT INTO work_rules (
         instructor_id, active_days, day_schedules, start_time, end_time,
         buffer_minutes, vehicle_switch_buffer_minutes, default_lesson_duration_min,
         federal_state, b197_manual_from_lesson, b197_manual_lesson_count, routing_settings,
         inactive_student_retention_months, auto_delete_inactive_students
       ) VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14)
       ON CONFLICT (instructor_id) DO UPDATE SET
         active_days = EXCLUDED.active_days,
         day_schedules = EXCLUDED.day_schedules,
         start_time = EXCLUDED.start_time,
         end_time = EXCLUDED.end_time,
         buffer_minutes = EXCLUDED.buffer_minutes,
         vehicle_switch_buffer_minutes = EXCLUDED.vehicle_switch_buffer_minutes,
         default_lesson_duration_min = EXCLUDED.default_lesson_duration_min,
         federal_state = EXCLUDED.federal_state,
         b197_manual_from_lesson = EXCLUDED.b197_manual_from_lesson,
         b197_manual_lesson_count = EXCLUDED.b197_manual_lesson_count,
         routing_settings = EXCLUDED.routing_settings,
         inactive_student_retention_months = EXCLUDED.inactive_student_retention_months,
         auto_delete_inactive_students = EXCLUDED.auto_delete_inactive_students`,
      [
        instructorId,
        d.activeDays,
        JSON.stringify(d.daySchedules),
        d.startTime,
        d.endTime,
        d.bufferMinutes,
        d.vehicleSwitchBufferMinutes,
        d.defaultLessonDurationMin,
        d.federalState,
        d.b197ManualFromLesson,
        d.b197ManualLessonCount,
        JSON.stringify(d.routingSettings),
        d.inactiveStudentRetentionMonths ?? null,
        Boolean(d.autoDeleteInactiveStudents),
      ],
    );

    const workRules = await loadInstructorWorkRules(instructorId);
    const students = await loadInstructorStudents(ctx.schoolId, undefined, workRules, undefined, {
      targetInstructorId: instructorId,
    });
    return reply.send({ workRules, students });
  });

  // --- Blocked Periods (per targetInstructorId) ---
  app.post('/api/instructor/blocked-periods', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;

    const parsed = blockedPeriodSchema.safeParse(request.body);
    if (!parsed.success || parsed.data.endDate < parsed.data.startDate) {
      return reply.code(400).send({ error: 'Ungültiger Abwesenheitszeitraum.' });
    }
    const d = parsed.data;
    await getPool().query(
      'INSERT INTO blocked_periods (school_id, instructor_id, start_date, end_date, reason, label) VALUES ($1,$2,$3,$4,$5,$6)',
      [ctx.schoolId, instructorId, d.startDate, d.endDate, d.reason, d.label.trim()],
    );
    const [blockedPeriods, schoolInstructors] = await Promise.all([
      loadInstructorBlockedPeriods(instructorId),
      loadSchoolInstructors(ctx.schoolId),
    ]);
    return reply.code(201).send({ blockedPeriods, schoolInstructors });
  });

  app.delete('/api/instructor/blocked-periods/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Sperrzeit-ID.' });
    }
    const res = await getPool().query(
      'DELETE FROM blocked_periods WHERE id = $1 AND instructor_id = $2 AND (school_id = $3 OR school_id IS NULL)',
      [id, instructorId, ctx.schoolId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Eintrag nicht gefunden.' });
    const [blockedPeriods, schoolInstructors] = await Promise.all([
      loadInstructorBlockedPeriods(instructorId),
      loadSchoolInstructors(ctx.schoolId),
    ]);
    return reply.send({ blockedPeriods, schoolInstructors });
  });

  // --- Personal Student Favorites per Instructor ---
  app.put(
    '/api/instructor/favorites/:studentId',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;
      const { studentId } = request.params as { studentId: string };
      const bodySchema = z.object({ isFavorite: z.boolean() });
      const parsed = bodySchema.safeParse(request.body ?? {});
      if (!z.string().uuid().safeParse(studentId).success || !parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Favoriten-Anfrage.' });
      }

      const stuCheck = await getPool().query<{ id: string }>(
        `SELECT id FROM users
          WHERE id = $1
            AND (school_id = $2 OR instructor_id = $2)
            AND role = 'student'`,
        [studentId, ctx.schoolId],
      );
      if (stuCheck.rowCount === 0) {
        return reply.code(404).send({ error: 'Fahrschüler gehört nicht zu dieser Fahrschule.' });
      }

      if (parsed.data.isFavorite) {
        await getPool().query(
          `INSERT INTO instructor_student_favorites (instructor_id, student_id)
           VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [instructorId, studentId],
        );
      } else {
        await getPool().query(
          `DELETE FROM instructor_student_favorites
            WHERE instructor_id = $1 AND student_id = $2`,
          [instructorId, studentId],
        );
      }

      const [favoriteStudentIds, students, schoolInstructors] = await Promise.all([
        loadInstructorFavoriteIds(instructorId),
        loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: instructorId,
        }),
        loadSchoolInstructors(ctx.schoolId),
      ]);
      return reply.send({ favoriteStudentIds, students, schoolInstructors });
    },
  );

  app.post(
    '/api/instructor/favorites/bulk',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;
      const bulkSchema = z.object({
        studentIds: z.array(z.string().uuid()).max(200),
        isFavorite: z.boolean(),
      });
      const parsed = bulkSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Favoriten-Auswahl.' });
      }

      if (parsed.data.studentIds.length > 0) {
        const validStu = await getPool().query<{ id: string }>(
          `SELECT id FROM users
            WHERE id = ANY($1::uuid[])
              AND (school_id = $2 OR instructor_id = $2)
              AND role = 'student'`,
          [parsed.data.studentIds, ctx.schoolId],
        );
        const allowedIds = validStu.rows.map((r) => r.id);

        if (allowedIds.length > 0) {
          if (parsed.data.isFavorite) {
            await getPool().query(
              `INSERT INTO instructor_student_favorites (instructor_id, student_id)
               SELECT $1, UNNEST($2::uuid[]) ON CONFLICT DO NOTHING`,
              [instructorId, allowedIds],
            );
          } else {
            await getPool().query(
              `DELETE FROM instructor_student_favorites
                WHERE instructor_id = $1 AND student_id = ANY($2::uuid[])`,
              [instructorId, allowedIds],
            );
          }
        }
      }

      const [favoriteStudentIds, students, schoolInstructors] = await Promise.all([
        loadInstructorFavoriteIds(instructorId),
        loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: instructorId,
        }),
        loadSchoolInstructors(ctx.schoolId),
      ]);
      return reply.send({ favoriteStudentIds, students, schoolInstructors });
    },
  );

  // --- Substitution / Handover Assistant (on vacation / sick blocked period) ---
  app.get(
    '/api/instructor/handoff-suggestions',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const absentInstructorId = ctx.targetInstructorId!;
      const query = (request.query ?? {}) as {
        startDate?: string;
        endDate?: string;
        substituteInstructorId?: string;
      };
      const substituteId =
        query.substituteInstructorId && z.string().uuid().safeParse(query.substituteInstructorId).success
          ? query.substituteInstructorId
          : null;

      if (substituteId && !(await validateSchoolInstructorId(ctx.schoolId, substituteId))) {
        return reply.code(403).send({
          error: 'Vertretungs-Fahrlehrer gehört nicht zu dieser Fahrschule.',
        });
      }

      const [allStudents, subFavs, rangeRidesRes] = await Promise.all([
        loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: absentInstructorId,
        }),
        substituteId ? loadInstructorFavoriteIds(substituteId) : Promise.resolve([]),
        query.startDate && query.endDate
          ? getPool().query<{ student_id: string }>(
              `SELECT DISTINCT student_id
                 FROM planned_rides
                WHERE school_id = $1
                  AND instructor_id = $2
                  AND lesson_date >= $3::date
                  AND lesson_date <= $4::date`,
              [ctx.schoolId, absentInstructorId, query.startDate, query.endDate],
            )
          : Promise.resolve({ rows: [] as Array<{ student_id: string }> }),
      ]);

      const rangeStudentSet = new Set(rangeRidesRes.rows.map((r) => r.student_id));
      const subFavSet = new Set(subFavs);

      const affected = allStudents
        .filter(
          (s) =>
            s.isActive &&
            s.studentStatus === 'active' &&
            s.desiredLessonsPerWeek > 0 &&
            (s.primaryInstructorId === absentInstructorId ||
              s.instructorId === absentInstructorId ||
              rangeStudentSet.has(s.id)),
        )
        .map((s) => ({
          id: s.id,
          fullName: s.fullName,
          licenseClass: s.licenseClass,
          desiredLessonsPerWeek: s.desiredLessonsPerWeek,
          primaryInstructorName: s.primaryInstructorName ?? null,
          alreadyFavoriteForSubstitute: subFavSet.has(s.id),
          isFavoriteOfAbsent: Boolean(s.isFavorite),
          hasPlannedRideInRange: rangeStudentSet.has(s.id),
        }));

      return reply.send({ affectedStudents: affected });
    },
  );

  app.post(
    '/api/instructor/handoff-apply',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const schema = z.object({
        substituteInstructorId: z.string().uuid(),
        studentIds: z.array(z.string().uuid()).min(1).max(200),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Vertretungs-Auswahl.' });
      }
      if (!(await validateSchoolInstructorId(ctx.schoolId, parsed.data.substituteInstructorId))) {
        return reply.code(403).send({
          error: 'Vertretungs-Fahrlehrer gehört nicht zu dieser Fahrschule.',
        });
      }

      const validStu = await getPool().query<{ id: string }>(
        `SELECT id FROM users
          WHERE id = ANY($1::uuid[])
            AND (school_id = $2 OR instructor_id = $2)
            AND role = 'student'`,
        [parsed.data.studentIds, ctx.schoolId],
      );
      const validIds = validStu.rows.map((r) => r.id);
      if (validIds.length > 0) {
        await getPool().query(
          `INSERT INTO instructor_student_favorites (instructor_id, student_id)
           SELECT $1, UNNEST($2::uuid[]) ON CONFLICT DO NOTHING`,
          [parsed.data.substituteInstructorId, validIds],
        );
      }

      const [schoolInstructors, favoriteStudentIds, students] = await Promise.all([
        loadSchoolInstructors(ctx.schoolId),
        loadInstructorFavoriteIds(ctx.targetInstructorId!),
        loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: ctx.targetInstructorId!,
        }),
      ]);
      return reply.send({
        addedCount: validIds.length,
        schoolInstructors,
        favoriteStudentIds,
        students,
      });
    },
  );

  // --- Shared Student Pool (School-wide; primary_instructor_id optional) ---

  const sendConflictIfAny = (err: unknown, reply: import('fastify').FastifyReply): boolean => {
    if (err instanceof FahrlgLimitError) {
      void reply.code(409).send({
        error: err.message,
        code: err.code,
        fahrlg: err.details,
      });
      return true;
    }
    if (err instanceof B197ExamReadinessError) {
      void reply.code(422).send({
        error: err.message,
        code: err.code,
        b197: err.details,
      });
      return true;
    }
    if (err instanceof SignatureLockedError) {
      void reply.code(409).send({ error: err.message, code: err.code });
      return true;
    }
    if (err instanceof ScheduleConflictError) {
      void reply.code(409).send({ error: err.message, code: err.code });
      return true;
    }
    const mapped = mapPgConflictError(err);
    if (mapped) {
      void reply.code(409).send({ error: mapped.message, code: mapped.code });
      return true;
    }
    return false;
  };

  const recalculateInstructorDayDeadheads = async (params: {
    schoolId: string;
    instructorId: string;
    date: string;
  }): Promise<void> => {
    try {
      const [vehicles, branches, profile, rides, buddies] = await Promise.all([
        loadInstructorVehicles(params.schoolId),
        loadInstructorBranches(params.schoolId),
        loadInstructorProfile(params.instructorId),
        loadInstructorLessons(params.instructorId, undefined, undefined, params.schoolId),
        loadSchoolRideBuddies(params.schoolId).catch(() => []),
      ]);
      const buddyStudents =
        buddies.length > 0
          ? await loadInstructorStudents(params.schoolId, vehicles, undefined, undefined, {
              targetInstructorId: params.instructorId,
            }).catch(() => [])
          : [];
      const buddyMap = buildActiveBuddyPairsMap(buddyStudents, buddies);
      const dayRides = rides
        .filter((r) => r.date === params.date && isRideActiveStatus(r.status))
        .slice()
        .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
      if (dayRides.length === 0) return;

      for (let i = 0; i < dayRides.length; i += 1) {
        const cur = dayRides[i];
        const prev = i > 0 ? dayRides[i - 1] : null;
        const prevGap = prev ? timeToMinutes(cur.startTime) - timeToMinutes(prev.endTime) : null;
        const isBuddyHandover =
          prev !== null &&
          prevGap !== null &&
          prevGap >= 0 &&
          prevGap <= 5 &&
          prev.transmission === cur.transmission &&
          (!prev.vehicleId || !cur.vehicleId || prev.vehicleId === cur.vehicleId) &&
          (prev.secondaryVehicleId ?? null) === (cur.secondaryVehicleId ?? null) &&
          (cur.buddyHandoverRideId === prev.id ||
            areActiveRideBuddiesFromMap(prev.studentId, cur.studentId, buddyMap));
        if (isBuddyHandover) {
          if (cur.estimatedDeadheadMin !== 0 || cur.estimatedDeadheadKm !== 0) {
            await getPool()
              .query(
                `UPDATE planned_rides
                    SET estimated_deadhead_min = 0,
                        estimated_deadhead_km = 0
                  WHERE id = $1 AND instructor_id = $2`,
                [cur.id, params.instructorId],
              )
              .catch(() => {});
          }
          continue;
        }
        let fromLoc: LocationDescriptor;
        if (prev) {
          fromLoc = {
            label: prev.dropoffLabel,
            addressText: prev.dropoffAddress,
            lat: prev.dropoffLat,
            lng: prev.dropoffLng,
          };
        } else {
          const veh = cur.vehicleId ? vehicles.find((v) => v.id === cur.vehicleId) : null;
          const sec = cur.secondaryVehicleId
            ? vehicles.find((v) => v.id === cur.secondaryVehicleId)
            : null;
          fromLoc = resolveVehicleDayAnchorLocation({
            vehicle: veh,
            secondaryVehicle: sec,
            branches,
            instructorProfile: profile,
            role: 'start',
          }).location;
        }
        const toLoc: LocationDescriptor = {
          label: cur.pickupLabel,
          addressText: cur.pickupAddress,
          lat: cur.pickupLat,
          lng: cur.pickupLng,
        };
        const est = estimateLocationTravel(fromLoc, toLoc);
        if (
          est.minutes !== cur.estimatedDeadheadMin ||
          Math.abs(est.km - cur.estimatedDeadheadKm) > 0.05
        ) {
          await getPool()
            .query(
              `UPDATE planned_rides
                  SET estimated_deadhead_min = $1,
                      estimated_deadhead_km = $2
                WHERE id = $3 AND instructor_id = $4`,
              [est.minutes, est.km, cur.id, params.instructorId],
            )
            .catch(() => {});
        }
      }
    } catch {
      // Non-fatal in mock-DB test suites
    }
  };

  const loadHydratedStudents = (
    schoolId: string,
    instructorId: string,
    preloadedSchoolLessons?: PlannedRideDto[],
  ) => loadHydratedSchoolStudents(schoolId, instructorId, preloadedSchoolLessons);

  const syncExamCalendarBlockTx = async (
    client: import('pg').PoolClient,
    params: {
      mode: 'upsert' | 'remove';
      schoolId: string;
      instructorId: string;
      createdByUserId: string;
      studentId: string;
      studentName: string;
      licenseClass: LicenseClass;
      defaultBranchId: string | null;
      completedRegularUnits: number;
      b197SwitchAtLesson: number | null;
      vehicleOverrideId: string | null;
      secondaryVehicleOverrideId: string | null;
      transmissionOverride: import('../types.js').TransmissionType | null;
      homeAddress: string;
      homeLat: number | null;
      homeLng: number | null;
      examDateIso?: string | null;
      examTime?: string | null;
      durationMin?: number;
    },
  ): Promise<void> => {
    const today = todayBerlinIso();
    const existingRes = await client.query<{ id: string }>(
      `SELECT id
         FROM planned_rides
        WHERE student_id = $1
          AND (school_id = $2 OR instructor_id = $2)
          AND category = 'practical_exam'
          AND lesson_date >= $3::date
          AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
        ORDER BY lesson_date ASC`,
      [params.studentId, params.schoolId, today],
    );
    const existingIds = existingRes.rows.map((r) => r.id);

    if (params.mode === 'remove' || !params.examDateIso || !params.examTime) {
      if (existingIds.length > 0) {
        await client.query(
          'DELETE FROM planned_rides WHERE id = ANY($1::uuid[]) AND (school_id = $2 OR instructor_id = $2)',
          [existingIds, params.schoolId],
        );
      }
      return;
    }

    const durationMin = Math.max(30, Math.min(240, params.durationMin ?? 90));
    const startMin = timeToMinutes(params.examTime);
    const endTime = minutesToTime(Math.min(23 * 60 + 55, startMin + durationMin));
    const [vehicles, branches, workRules] = await Promise.all([
      loadInstructorVehicles(params.schoolId, client),
      loadInstructorBranches(params.schoolId, client),
      loadInstructorWorkRules(params.instructorId, client),
    ]);

    const resolvedVeh = resolveRequiredVehicle({
      student: {
        licenseClass: params.licenseClass,
        completedLessonsCount: params.completedRegularUnits,
        completedRegularUnits: params.completedRegularUnits,
        b197SwitchAtLesson: params.b197SwitchAtLesson,
        vehicleOverrideId: params.vehicleOverrideId,
        secondaryVehicleOverrideId: params.secondaryVehicleOverrideId,
        transmissionOverride: params.transmissionOverride,
      },
      vehicles,
      rules: workRules,
      category: 'practical_exam',
      targetInstructorId: params.instructorId,
    });

    const branch =
      (params.defaultBranchId
        ? branches.find((b) => b.id === params.defaultBranchId && b.isActive)
        : undefined) ??
      branches.find((b) => b.isDefaultStart && b.isActive) ??
      branches.find((b) => b.isActive);

    const existingId = existingIds[0] ?? null;
    if (existingIds.length > 1) {
      await client.query(
        'DELETE FROM planned_rides WHERE id = ANY($1::uuid[])',
        [existingIds.slice(1)],
      );
    }

    await checkRideConflictsTx(client, {
      schoolId: params.schoolId,
      candidates: [
        {
          id: existingId ?? undefined,
          instructorId: params.instructorId,
          studentId: params.studentId,
          vehicleId: resolvedVeh.vehicleId,
          secondaryVehicleId: resolvedVeh.secondaryVehicleId ?? null,
          date: params.examDateIso,
          startTime: params.examTime,
          endTime,
          status: 'locked',
        },
      ],
      excludeLessonId: existingId ?? undefined,
    });

    await checkFahrlgDailyLimitTx(client, {
      schoolId: params.schoolId,
      excludeLessonIds: existingId ? [existingId] : undefined,
      candidates: [
        {
          id: existingId ?? undefined,
          instructorId: params.instructorId,
          date: params.examDateIso,
          startTime: params.examTime,
          endTime,
          durationMin,
          category: 'practical_exam',
          status: 'locked',
        },
      ],
    });

    const pickupLabel = branch ? branch.name : `Wohnort ${params.studentName}`;
    const pickupAddr = branch
      ? formatAddress({
          street: branch.street,
          postalCode: branch.postalCode,
          city: branch.city,
        })
      : params.homeAddress;
    const pickupType = branch ? 'branch' : 'home';
    const pickupLat = branch ? branch.lat : params.homeLat;
    const pickupLng = branch ? branch.lng : params.homeLng;

    if (existingId) {
      await client.query(
        `UPDATE planned_rides SET
           instructor_id = $1,
           branch_id = $2,
           vehicle_id = $3,
           secondary_vehicle_id = $4,
           transmission = $5,
           lesson_date = $6::date,
           start_time = $7::time,
           end_time = $8::time,
           duration_min = $9,
           status = 'locked',
           lesson_topic = $10,
           updated_at = NOW()
         WHERE id = $11`,
        [
          params.instructorId,
          branch?.id ?? null,
          resolvedVeh.vehicleId,
          resolvedVeh.secondaryVehicleId ?? null,
          resolvedVeh.transmission,
          params.examDateIso,
          params.examTime,
          endTime,
          durationMin,
          'Praktische Prüfung (TÜV/DEKRA)',
          existingId,
        ],
      );
    } else {
      await client.query(
        `INSERT INTO planned_rides (
           school_id, instructor_id, created_by_user_id, student_id, branch_id,
           vehicle_id, secondary_vehicle_id, transmission, category,
           lesson_date, start_time, end_time, duration_min,
           pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
           dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
           estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source,
           lesson_topic, internal_notes
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,'practical_exam',$9,$10,$11,$12,
           $13,$14,$15,$16,$17,$18,$19,$20,$21,$22,0,0,'locked',$23,'manual',$24,NULL
         )`,
        [
          params.schoolId,
          params.instructorId,
          params.createdByUserId,
          params.studentId,
          branch?.id ?? null,
          resolvedVeh.vehicleId,
          resolvedVeh.secondaryVehicleId ?? null,
          resolvedVeh.transmission,
          params.examDateIso,
          params.examTime,
          endTime,
          durationMin,
          pickupType,
          pickupLabel,
          pickupAddr,
          pickupLat,
          pickupLng,
          pickupType,
          pickupLabel,
          pickupAddr,
          pickupLat,
          pickupLng,
          'Automatisch reservierter Prüfungsblock (TÜV/DEKRA)',
          'Praktische Prüfung (TÜV/DEKRA)',
        ],
      );
    }
  };

  app.post('/api/instructor/students', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;

    const parsed = studentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Fahrschülerdaten.',
      });
    }
    const d = parsed.data;
    const cleanEmail = d.email ? d.email.trim().toLowerCase() : null;

    if (cleanEmail) {
      const dup = await getPool().query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1',
        [cleanEmail],
      );
      if (dup.rowCount && dup.rowCount > 0) {
        return reply.code(409).send({ error: 'Diese Schüler-E-Mail ist bereits vergeben.' });
      }
    }

    const primaryInstructorId =
      d.primaryInstructorId === undefined ? instructorId : d.primaryInstructorId;
    if (
      primaryInstructorId &&
      !(await validateSchoolInstructorId(ctx.schoolId, primaryInstructorId))
    ) {
      return reply.code(400).send({
        error: 'Hauptfahrlehrer gehört nicht zu dieser Fahrschule.',
      });
    }

    if (d.password && !cleanEmail) {
      return reply.code(400).send({
        error: 'Für ein manuelles Passwort wird eine gültige E-Mail-Adresse benötigt.',
      });
    }

    if (d.password) {
      const policy = validatePasswordPolicy(d.password, {
        email: cleanEmail,
        fullName: d.fullName,
      });
      if (!policy.valid) {
        return reply.code(400).send({ error: policy.reason || 'Unsicheres Passwort.' });
      }
    }

    const createAvailRangeErr = findInvalidAvailabilityRangeError(d.availabilities);
    if (createAvailRangeErr) {
      return reply.code(400).send({ error: createAvailRangeErr });
    }

    const passwordHash = d.password ? await hashPassword(d.password) : null;
    const initialAccountStatus = !d.isActive
      ? 'disabled'
      : passwordHash
        ? 'active'
        : 'pending_activation';
    const initialReminderEmailsEnabled = d.reminderEmailsEnabled ?? true;

    const normAddr = normalizeIncomingAddress({
      address: d.homeAddress,
      street: d.homeStreet,
      postalCode: d.homePostalCode,
      city: d.homeCity,
    });

    const resolved = await resolveCoordsOnSave({
      instructorId,
      address: normAddr,
      incomingLat: d.homeLat,
      incomingLng: d.homeLng,
    });

    const createRules = await loadInstructorWorkRules(instructorId);
    const createAdhocResolved = await resolveAvailabilityAdhocCoords({
      slots: d.availabilities ?? [],
      previousSlots: [],
      geocodingMode: createRules.routingSettings.geocodingMode,
    });

    const regularUnits = d.completedRegularUnits ?? d.completedLessonsCount ?? 0;

    const examParsed = parseBerlinExamDateTime(d.practicalExamDate, d.practicalExamTime);
    const examStatus: PracticalExamStatus =
      d.practicalExamStatus ?? (examParsed.dateIso ? 'scheduled' : 'none');
    const examDurationMin = d.practicalExamDurationMin ?? 90;
    const examVisibleToStudent = d.practicalExamVisibleToStudent ?? true;
    const estRemainingRegular = d.estimatedRemainingRegularUnits ?? 0;
    const examBufferDays = d.examCountdownBufferDays ?? 2;
    const examAutoAdjustWeeklyTarget = d.examAutoAdjustWeeklyTarget ?? false;
    const examFailedAt = examStatus === 'failed' ? todayBerlinIso() : null;
    const openForShortNotice = d.openForShortNotice ?? true;
    const availabilityReminderOptIn = d.availabilityReminderOptIn ?? true;

    let createdStudentId: string;
    try {
      createdStudentId = await withTransaction(async (client) => {
        const ins = await client.query<{ id: string }>(
          `INSERT INTO users (
             email, password_hash, password_updated_at, role, full_name, short_code, phone,
             school_id, instructor_id, primary_instructor_id,
             home_street, home_postal_code, home_city, home_lat, home_lng,
             default_branch_id, license_class, completed_lessons_count,
             completed_regular_units, completed_overland_units, completed_highway_units,
             completed_night_units, completed_special_units, b197_switch_at_lesson,
             vehicle_override_id, secondary_vehicle_override_id, transmission_override,
             desired_lessons_per_week, lesson_duration_min, student_status, notes, is_active,
             email_verified, email_verified_at, admin_approved,
             account_status, activated_at, invite_delivery_status, reminder_emails_enabled,
             practical_exam_date, practical_exam_status, practical_exam_visible_to_student,
             estimated_remaining_regular_units, exam_countdown_buffer_days,
             practical_exam_has_time, practical_exam_duration_min,
             exam_auto_adjust_weekly_target, practical_exam_failed_at,
             open_for_short_notice, availability_reminder_opt_in
           ) VALUES (
             $1,$2,$3,'student',$4,$5,$6,$7,$8,$9,
             $10,$11,$12,$13,$14,
             $15,$16,$17,
             $18,$19,$20,
             $21,$22,$23,
             $24,$25,$26,
             $27,$28,$29,$30,$31,
             TRUE,NOW(),TRUE,
             $32,$33,$34,$35,
             $36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46
           ) RETURNING id`,
          [
            cleanEmail,
            passwordHash,
            passwordHash ? new Date() : null,
            d.fullName.trim(),
            d.shortCode?.trim() || null,
            d.phone?.trim() || null,
            ctx.schoolId,
            instructorId,
            primaryInstructorId ?? null,
            normAddr.street,
            normAddr.postalCode,
            normAddr.city,
            resolved.lat,
            resolved.lng,
            d.defaultBranchId ?? null,
            d.licenseClass,
            regularUnits,
            regularUnits,
            d.completedOverlandUnits,
            d.completedHighwayUnits,
            d.completedNightUnits,
            d.completedSpecialUnits,
            d.b197SwitchAtLesson ?? null,
            d.vehicleOverrideId ?? null,
            d.secondaryVehicleOverrideId ?? null,
            d.transmissionOverride ?? null,
            d.desiredLessonsPerWeek,
            d.lessonDurationMin,
            d.studentStatus,
            d.notes?.trim() || null,
            d.isActive,
            initialAccountStatus,
            passwordHash ? new Date() : null,
            passwordHash || !cleanEmail ? null : 'not_sent',
            initialReminderEmailsEnabled,
            examStatus === 'none' ? null : examParsed.timestamp,
            examStatus,
            examVisibleToStudent,
            estRemainingRegular,
            examBufferDays,
            examStatus === 'none' ? false : examParsed.hasTime,
            examDurationMin,
            examAutoAdjustWeeklyTarget,
            examFailedAt,
            openForShortNotice,
            availabilityReminderOptIn,
          ],
        );
        const studentId = ins.rows[0].id;
        if (d.customFreeCancellationHours !== undefined) {
          try {
            await client.query('SAVEPOINT sp_create_student_cancel_hours');
            try {
              await client.query(
                `UPDATE users
                    SET custom_free_cancellation_hours = $1
                  WHERE id = $2`,
                [d.customFreeCancellationHours, studentId],
              );
              await client.query('RELEASE SAVEPOINT sp_create_student_cancel_hours');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_create_student_cancel_hours')
                .catch(() => {});
            }
          } catch {
            // Mock or pre-041 schema
          }
        }
        if (d.preferredLanguage !== undefined) {
          try {
            await client.query('SAVEPOINT sp_create_student_lang');
            try {
              await client.query(
                `UPDATE users
                    SET preferred_language = $1
                  WHERE id = $2`,
                [d.preferredLanguage, studentId],
              );
              await client.query('RELEASE SAVEPOINT sp_create_student_lang');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_create_student_lang')
                .catch(() => {});
            }
          } catch {
            // Mock or pre-042 schema
          }
        }
        if (d.addToFavorites !== false) {
          const favOwner = primaryInstructorId ?? instructorId;
          await client.query(
            `INSERT INTO instructor_student_favorites (instructor_id, student_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [favOwner, studentId],
          );
        }
        if (d.availabilities && d.availabilities.length > 0) {
          for (const [idx, av] of d.availabilities.entries()) {
            const pLat = createAdhocResolved.pickupCoords[idx]?.lat ?? null;
            const pLng = createAdhocResolved.pickupCoords[idx]?.lng ?? null;
            const dLat = createAdhocResolved.dropoffCoords[idx]?.lat ?? null;
            const dLng = createAdhocResolved.dropoffCoords[idx]?.lng ?? null;
            await insertStudentAvailabilityRowTx(client, {
              studentId,
              av,
              pLat,
              pLng,
              dLat,
              dLng,
            });
          }
        }
        if (
          d.syncExamCalendarBlock &&
          examStatus === 'scheduled' &&
          examParsed.dateIso &&
          examParsed.timeStr
        ) {
          await syncExamCalendarBlockTx(client, {
            mode: 'upsert',
            schoolId: ctx.schoolId,
            instructorId: primaryInstructorId ?? instructorId,
            createdByUserId: ctx.authUser.id,
            studentId,
            studentName: d.fullName.trim(),
            licenseClass: d.licenseClass,
            defaultBranchId: d.defaultBranchId ?? null,
            completedRegularUnits: regularUnits,
            b197SwitchAtLesson: d.b197SwitchAtLesson ?? null,
            vehicleOverrideId: d.vehicleOverrideId ?? null,
            secondaryVehicleOverrideId: d.secondaryVehicleOverrideId ?? null,
            transmissionOverride: d.transmissionOverride ?? null,
            homeAddress: formatAddress(normAddr),
            homeLat: resolved.lat,
            homeLng: resolved.lng,
            examDateIso: examParsed.dateIso,
            examTime: examParsed.timeStr,
            durationMin: examDurationMin,
          });
        }
        const effectiveTrainingStatus: TrainingStatus =
          d.trainingStatus ??
          (examStatus === 'passed'
            ? 'passed'
            : d.studentStatus === 'completed'
              ? 'archived'
              : d.studentStatus === 'paused'
                ? 'paused'
                : 'active');
        if (
          effectiveTrainingStatus !== 'active' ||
          d.createdViaQuickAdd === true
        ) {
          try {
            await client.query('SAVEPOINT sp_create_student_training_status');
            try {
              await client.query(
                `UPDATE users
                    SET training_status = $1,
                        archived_at = CASE WHEN $1 IN ('archived', 'passed') THEN NOW() ELSE NULL END,
                        created_via_quick_add = COALESCE($2, FALSE)
                  WHERE id = $3`,
                [
                  effectiveTrainingStatus,
                  Boolean(d.createdViaQuickAdd),
                  studentId,
                ],
              );
              await client.query('RELEASE SAVEPOINT sp_create_student_training_status');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_create_student_training_status')
                .catch(() => {});
            }
          } catch {
            // Pre-026 schema or strict test mock without SAVEPOINT support
          }
        }
        if (
          d.allowRideBuddy !== undefined ||
          d.theoryExamPassed !== undefined ||
          d.theoryExamPassedDate !== undefined ||
          d.basicTrainingCompleted !== undefined ||
          d.examReadinessApproved !== undefined
        ) {
          try {
            await client.query('SAVEPOINT sp_create_student_milestones_buddy');
            try {
              await client.query(
                `UPDATE users
                    SET allow_ride_buddy = COALESCE($1, allow_ride_buddy),
                        theory_exam_passed = COALESCE($2, theory_exam_passed),
                        theory_exam_passed_date = CASE WHEN $3::boolean THEN $4::date ELSE theory_exam_passed_date END,
                        basic_training_completed = COALESCE($5, basic_training_completed),
                        exam_readiness_approved = COALESCE($6, exam_readiness_approved)
                  WHERE id = $7`,
                [
                  d.allowRideBuddy ?? null,
                  d.theoryExamPassed ?? null,
                  d.theoryExamPassedDate !== undefined,
                  d.theoryExamPassedDate ?? null,
                  d.basicTrainingCompleted ?? null,
                  d.examReadinessApproved ?? null,
                  studentId,
                ],
              );
              await client.query('RELEASE SAVEPOINT sp_create_student_milestones_buddy');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_create_student_milestones_buddy')
                .catch(() => {});
            }
          } catch {
            // Pre-031 schema or strict test mock without SAVEPOINT support
          }
        }
        try {
          await client.query('SAVEPOINT sp_init_student_reminder_stages');
          try {
            const schDef = await client.query<{
              reminder_24h_default_enabled?: boolean | null;
              reminder_2h_default_enabled?: boolean | null;
            }>(
              `SELECT reminder_24h_default_enabled, reminder_2h_default_enabled
                 FROM driving_schools
                WHERE id = $1
                LIMIT 1`,
              [ctx.schoolId],
            );
            const r24 = d.reminder24hEnabled ?? schDef.rows[0]?.reminder_24h_default_enabled ?? true;
            const r2 = d.reminder2hEnabled ?? schDef.rows[0]?.reminder_2h_default_enabled ?? false;
            await client.query(
              `UPDATE users
                  SET reminder_24h_enabled = $1,
                      reminder_2h_enabled = $2
                WHERE id = $3`,
              [Boolean(r24), Boolean(r2), studentId],
            );
            await client.query('RELEASE SAVEPOINT sp_init_student_reminder_stages');
          } catch {
            await client
              .query('ROLLBACK TO SAVEPOINT sp_init_student_reminder_stages')
              .catch(() => {});
          }
        } catch {
          // Pre-034 schema or mock without SAVEPOINT
        }
        return studentId;
      });
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      throw err;
    }

    let inviteResult: Awaited<ReturnType<typeof issueAndMaybeSendStudentInvite>> | null = null;
    if (!passwordHash && d.isActive && Boolean(cleanEmail)) {
      inviteResult = await issueAndMaybeSendStudentInvite({
        instructorId: primaryInstructorId ?? instructorId,
        studentId: createdStudentId,
        studentName: d.fullName.trim(),
        studentEmail: cleanEmail,
        licenseClass: d.licenseClass,
        sendEmail: Boolean(cleanEmail) && d.sendInviteEmail !== false,
        clientIp: extractClientIp(request),
      });
    }

    await syncStudentDefaultHomeLocation({
      studentId: createdStudentId,
      street: normAddr.street,
      postalCode: normAddr.postalCode,
      city: normAddr.city,
      lat: resolved.lat,
      lng: resolved.lng,
    }).catch(() => {});

    const homeGeocodeFailed =
      Boolean(normAddr.street || normAddr.postalCode || normAddr.city) &&
      (resolved.lat == null || resolved.lng == null);
    const createGeocodeWarning =
      homeGeocodeFailed || createAdhocResolved.failedAddresses.length > 0
        ? GEOCODING_FAILED_WARNING
        : null;

    const [hydrated, lessons, favoriteStudentIds, schoolInstructors] = await Promise.all([
      loadHydratedStudents(ctx.schoolId, instructorId),
      loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
      loadInstructorFavoriteIds(instructorId),
      loadSchoolInstructors(ctx.schoolId),
    ]);
    return reply.code(201).send({
      students: hydrated.students,
      lessons,
      schoolLessons: hydrated.schoolLessons,
      favoriteStudentIds,
      schoolInstructors,
      inviteResult,
      geocodingWarning: createGeocodeWarning,
    });
  });

  app.put('/api/instructor/students/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;
    const { id } = request.params as { id: string };
    const parsed = studentSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success ? 'Ungültige Schüler-ID.' : parsed.error.issues[0]?.message || 'Ungültige Schülerdaten.',
      });
    }
    const d = parsed.data;
    const cleanEmail = d.email ? d.email.trim().toLowerCase() : null;

    if (cleanEmail) {
      const dup = await getPool().query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2',
        [cleanEmail, id],
      );
      if (dup.rowCount && dup.rowCount > 0) {
        return reply.code(409).send({ error: 'Diese E-Mail-Adresse ist bereits vergeben.' });
      }
    }

    const curRes = await getPool().query<{
      id: string;
      email: string | null;
      password_hash: string | null;
      primary_instructor_id?: string | null;
      home_street: string | null;
      home_postal_code: string | null;
      home_city: string | null;
      home_lat: number | null;
      home_lng: number | null;
      reminder_emails_enabled: boolean | null;
      practical_exam_date?: Date | string | null;
      practical_exam_status?: PracticalExamStatus;
      practical_exam_has_time?: boolean | null;
      practical_exam_duration_min?: number | null;
      practical_exam_visible_to_student?: boolean | null;
      estimated_remaining_regular_units?: number | null;
      exam_countdown_buffer_days?: number | null;
      exam_auto_adjust_weekly_target?: boolean | null;
      practical_exam_failed_at?: Date | string | null;
      open_for_short_notice?: boolean | null;
      availability_reminder_opt_in?: boolean | null;
    }>(
      `SELECT id, email, password_hash, primary_instructor_id,
              home_street, home_postal_code, home_city, home_lat, home_lng,
              reminder_emails_enabled,
              practical_exam_date, practical_exam_status, practical_exam_has_time,
              practical_exam_duration_min, practical_exam_visible_to_student,
              estimated_remaining_regular_units, exam_countdown_buffer_days,
              exam_auto_adjust_weekly_target, practical_exam_failed_at,
              open_for_short_notice, availability_reminder_opt_in
       FROM users
       WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'`,
      [id, ctx.schoolId],
    );
    if (curRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    }
    const cur = curRes.rows[0];
    const nextPrimaryInstructorId =
      d.primaryInstructorId === undefined ? cur.primary_instructor_id ?? null : d.primaryInstructorId;
    if (
      nextPrimaryInstructorId &&
      !(await validateSchoolInstructorId(ctx.schoolId, nextPrimaryInstructorId))
    ) {
      return reply.code(400).send({
        error: 'Hauptfahrlehrer gehört nicht zu dieser Fahrschule.',
      });
    }

    const normAddr = normalizeIncomingAddress({
      address: d.homeAddress,
      street: d.homeStreet,
      postalCode: d.homePostalCode,
      city: d.homeCity,
    });
    const resolved = await resolveCoordsOnSave({
      instructorId,
      address: normAddr,
      incomingLat: d.homeLat,
      incomingLng: d.homeLng,
      existing: {
        street: cur.home_street,
        postalCode: cur.home_postal_code,
        city: cur.home_city,
        lat: cur.home_lat,
        lng: cur.home_lng,
      },
    });

    if (d.password && !cleanEmail) {
      return reply.code(400).send({
        error: 'Für ein manuelles Passwort wird eine gültige E-Mail-Adresse benötigt.',
      });
    }

    if (d.password) {
      const policy = validatePasswordPolicy(d.password, {
        email: cleanEmail,
        fullName: d.fullName,
      });
      if (!policy.valid) {
        return reply.code(400).send({ error: policy.reason || 'Unsicheres Passwort.' });
      }
    }

    const updateAvailRangeErr = findInvalidAvailabilityRangeError(d.availabilities);
    if (updateAvailRangeErr) {
      return reply.code(400).send({ error: updateAvailRangeErr });
    }

    const nextPasswordHash = d.password
      ? await hashPassword(d.password)
      : cleanEmail
        ? cur.password_hash
        : null;
    const nextAccountStatus = !d.isActive
      ? 'disabled'
      : nextPasswordHash
        ? 'active'
        : 'pending_activation';
    const nextReminderEnabled =
      d.reminderEmailsEnabled ?? cur.reminder_emails_enabled ?? true;
    const emailWasRemoved = Boolean(cur.email?.trim()) && !cleanEmail;
    const revokeStudentSessions = Boolean(d.password) || !cleanEmail || !d.isActive;

    let updateAdhocResolved: Awaited<ReturnType<typeof resolveAvailabilityAdhocCoords>> | null = null;
    if (d.availabilities) {
      const prevAvRes = await getPool()
        .query<{
          pickup_override_address: string | null;
          pickup_override_lat: number | null;
          pickup_override_lng: number | null;
          pickup_adhoc_address?: string | null;
          pickup_adhoc_lat?: number | null;
          pickup_adhoc_lng?: number | null;
          dropoff_adhoc_address?: string | null;
          dropoff_adhoc_lat?: number | null;
          dropoff_adhoc_lng?: number | null;
        }>(
          'SELECT * FROM student_availabilities WHERE student_id = $1',
          [id],
        )
        .catch(() => ({ rows: [] as Array<{
          pickup_override_address: string | null;
          pickup_override_lat: number | null;
          pickup_override_lng: number | null;
          pickup_adhoc_address?: string | null;
          pickup_adhoc_lat?: number | null;
          pickup_adhoc_lng?: number | null;
          dropoff_adhoc_address?: string | null;
          dropoff_adhoc_lat?: number | null;
          dropoff_adhoc_lng?: number | null;
        }> }));
      const updateRules = await loadInstructorWorkRules(instructorId);
      updateAdhocResolved = await resolveAvailabilityAdhocCoords({
        slots: d.availabilities,
        previousSlots: prevAvRes.rows.map((r) => ({
          pickupOverrideAddress: r.pickup_override_address,
          pickupOverrideLat: r.pickup_override_lat,
          pickupOverrideLng: r.pickup_override_lng,
          pickupAdhocAddress: r.pickup_adhoc_address ?? r.pickup_override_address,
          pickupAdhocLat: r.pickup_adhoc_lat ?? r.pickup_override_lat,
          pickupAdhocLng: r.pickup_adhoc_lng ?? r.pickup_override_lng,
          dropoffAdhocAddress: r.dropoff_adhoc_address ?? null,
          dropoffAdhocLat: r.dropoff_adhoc_lat ?? null,
          dropoffAdhocLng: r.dropoff_adhoc_lng ?? null,
        })),
        geocodingMode: updateRules.routingSettings.geocodingMode,
      });
    }

    const regularUnits = d.completedRegularUnits ?? d.completedLessonsCount ?? 0;

    const curExamParsed = parseBerlinExamDateTime(
      cur.practical_exam_date ? String(cur.practical_exam_date) : null,
      undefined,
    );
    const nextExamDateInput =
      d.practicalExamDate !== undefined
        ? d.practicalExamDate
        : cur.practical_exam_date
          ? String(cur.practical_exam_date)
          : null;
    const nextExamTimeInput =
      d.practicalExamTime !== undefined
        ? d.practicalExamTime
        : cur.practical_exam_has_time
          ? curExamParsed.timeStr
          : null;
    const nextExamParsed = parseBerlinExamDateTime(nextExamDateInput, nextExamTimeInput);
    const prevExamStatus: PracticalExamStatus = cur.practical_exam_status ?? 'none';
    const nextExamStatus: PracticalExamStatus =
      d.practicalExamStatus ??
      (nextExamParsed.dateIso
        ? prevExamStatus === 'none'
          ? 'scheduled'
          : prevExamStatus
        : 'none');
    const nextExamDurationMin =
      d.practicalExamDurationMin ?? cur.practical_exam_duration_min ?? 90;
    const nextExamVisibleToStudent =
      d.practicalExamVisibleToStudent ?? cur.practical_exam_visible_to_student ?? true;
    const nextEstRemainingRegular =
      d.estimatedRemainingRegularUnits ?? cur.estimated_remaining_regular_units ?? 0;
    const nextExamBufferDays =
      d.examCountdownBufferDays ?? cur.exam_countdown_buffer_days ?? 2;
    const nextExamAutoAdjustWeeklyTarget =
      d.examAutoAdjustWeeklyTarget ?? cur.exam_auto_adjust_weekly_target ?? false;
    const nextExamFailedAt =
      nextExamStatus === 'failed'
        ? prevExamStatus === 'failed' && cur.practical_exam_failed_at
          ? String(cur.practical_exam_failed_at).slice(0, 10)
          : todayBerlinIso()
        : nextExamStatus === 'scheduled' || nextExamStatus === 'none'
          ? null
          : cur.practical_exam_failed_at
            ? String(cur.practical_exam_failed_at).slice(0, 10)
            : null;
    const nextOpenForShortNotice =
      d.openForShortNotice ?? cur.open_for_short_notice ?? true;
    const nextAvailabilityReminderOptIn =
      d.availabilityReminderOptIn ?? cur.availability_reminder_opt_in ?? true;

    try {
      await withTransaction(async (client) => {
        await client.query(
          `UPDATE users SET
             email = $1,
             password_hash = $2,
             password_updated_at = CASE WHEN $30::boolean THEN NOW() ELSE password_updated_at END,
             full_name = $3,
             short_code = $4,
             phone = $5,
             primary_instructor_id = $33,
             home_street = $6,
             home_postal_code = $7,
             home_city = $8,
             home_lat = $9,
             home_lng = $10,
             default_branch_id = $11,
             license_class = $12,
             completed_lessons_count = $13,
             completed_regular_units = $14,
             completed_overland_units = $15,
             completed_highway_units = $16,
             completed_night_units = $17,
             completed_special_units = $18,
             b197_switch_at_lesson = $19,
             vehicle_override_id = $20,
             secondary_vehicle_override_id = $21,
             transmission_override = $22,
             desired_lessons_per_week = $23,
             lesson_duration_min = $24,
             student_status = $25,
             notes = $26,
             is_active = $27,
             account_status = $31,
             activated_at = CASE WHEN $31 = 'active' THEN COALESCE(activated_at, NOW()) ELSE activated_at END,
             invite_delivery_status = CASE WHEN $1::text IS NULL AND $34::boolean THEN NULL ELSE invite_delivery_status END,
             invite_delivery_error = CASE WHEN $1::text IS NULL AND $34::boolean THEN NULL ELSE invite_delivery_error END,
             reminder_emails_enabled = $32,
             practical_exam_date = $35,
             practical_exam_status = $36,
             practical_exam_visible_to_student = $37,
             estimated_remaining_regular_units = $38,
             exam_countdown_buffer_days = $39,
             practical_exam_has_time = $40,
             practical_exam_duration_min = $41,
             exam_auto_adjust_weekly_target = $42,
             practical_exam_failed_at = $43,
             open_for_short_notice = $44,
             availability_reminder_opt_in = $45,
             updated_at = NOW()
           WHERE id = $28 AND (school_id = $29 OR instructor_id = $29)`,
          [
            cleanEmail,
            nextPasswordHash,
            d.fullName.trim(),
            d.shortCode?.trim() || null,
            d.phone?.trim() || null,
            normAddr.street,
            normAddr.postalCode,
            normAddr.city,
            resolved.lat,
            resolved.lng,
            d.defaultBranchId ?? null,
            d.licenseClass,
            regularUnits,
            regularUnits,
            d.completedOverlandUnits,
            d.completedHighwayUnits,
            d.completedNightUnits,
            d.completedSpecialUnits,
            d.b197SwitchAtLesson ?? null,
            d.vehicleOverrideId ?? null,
            d.secondaryVehicleOverrideId ?? null,
            d.transmissionOverride ?? null,
            d.desiredLessonsPerWeek,
            d.lessonDurationMin,
            d.studentStatus,
            d.notes?.trim() || null,
            d.isActive,
            id,
            ctx.schoolId,
            Boolean(d.password),
            nextAccountStatus,
            nextReminderEnabled,
            nextPrimaryInstructorId,
            emailWasRemoved,
            nextExamStatus === 'none' ? null : nextExamParsed.timestamp,
            nextExamStatus,
            nextExamVisibleToStudent,
            nextEstRemainingRegular,
            nextExamBufferDays,
            nextExamStatus === 'none' ? false : nextExamParsed.hasTime,
            nextExamDurationMin,
            nextExamAutoAdjustWeeklyTarget,
            nextExamFailedAt,
            nextOpenForShortNotice,
            nextAvailabilityReminderOptIn,
          ],
        );

        if (revokeStudentSessions) {
          await client.query(
            `UPDATE refresh_tokens
             SET revoked_at = COALESCE(revoked_at, NOW())
             WHERE user_id = $1`,
            [id],
          );
        }

        if (emailWasRemoved || !d.isActive || Boolean(d.password)) {
          await client.query(
            'DELETE FROM student_invites WHERE student_id = $1 AND used_at IS NULL',
            [id],
          );
        }

        if (resolved.lat !== null && resolved.lng !== null) {
          await client.query(
            `UPDATE planned_rides SET pickup_lat = $1, pickup_lng = $2, updated_at = NOW()
             WHERE (school_id = $3 OR instructor_id = $3) AND student_id = $4 AND pickup_type = 'home'
               AND (pickup_lat IS NULL OR pickup_lng IS NULL OR ($5::boolean AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')))`,
            [resolved.lat, resolved.lng, ctx.schoolId, id, resolved.addressChanged],
          );
          await client.query(
            `UPDATE planned_rides SET dropoff_lat = $1, dropoff_lng = $2, updated_at = NOW()
             WHERE (school_id = $3 OR instructor_id = $3) AND student_id = $4 AND dropoff_type = 'home'
               AND (dropoff_lat IS NULL OR dropoff_lng IS NULL OR ($5::boolean AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')))`,
            [resolved.lat, resolved.lng, ctx.schoolId, id, resolved.addressChanged],
          );
        }

        if (d.customFreeCancellationHours !== undefined) {
          try {
            await client.query('SAVEPOINT sp_update_student_cancel_hours');
            try {
              await client.query(
                `UPDATE users
                    SET custom_free_cancellation_hours = $1
                  WHERE id = $2`,
                [d.customFreeCancellationHours, id],
              );
              await client.query('RELEASE SAVEPOINT sp_update_student_cancel_hours');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_update_student_cancel_hours')
                .catch(() => {});
            }
          } catch {
            // Mock or pre-041 schema
          }
        }
        if (d.preferredLanguage !== undefined) {
          try {
            await client.query('SAVEPOINT sp_update_student_lang');
            try {
              await client.query(
                `UPDATE users
                    SET preferred_language = $1
                  WHERE id = $2`,
                [d.preferredLanguage, id],
              );
              await client.query('RELEASE SAVEPOINT sp_update_student_lang');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_update_student_lang')
                .catch(() => {});
            }
          } catch {
            // Mock or pre-042 schema
          }
        }

        if (d.availabilities) {
          await client.query('DELETE FROM student_availabilities WHERE student_id = $1', [id]);
          for (const [idx, av] of d.availabilities.entries()) {
            const pLat = updateAdhocResolved?.pickupCoords[idx]?.lat ?? null;
            const pLng = updateAdhocResolved?.pickupCoords[idx]?.lng ?? null;
            const dLat = updateAdhocResolved?.dropoffCoords[idx]?.lat ?? null;
            const dLng = updateAdhocResolved?.dropoffCoords[idx]?.lng ?? null;
            await insertStudentAvailabilityRowTx(client, {
              studentId: id,
              av,
              pLat,
              pLng,
              dLat,
              dLng,
            });
          }
        }

        if (d.removeExamCalendarBlock || nextExamStatus === 'none' || nextExamStatus === 'failed') {
          await syncExamCalendarBlockTx(client, {
            mode: 'remove',
            schoolId: ctx.schoolId,
            instructorId: nextPrimaryInstructorId ?? instructorId,
            createdByUserId: ctx.authUser.id,
            studentId: id,
            studentName: d.fullName.trim(),
            licenseClass: d.licenseClass,
            defaultBranchId: d.defaultBranchId ?? null,
            completedRegularUnits: regularUnits,
            b197SwitchAtLesson: d.b197SwitchAtLesson ?? null,
            vehicleOverrideId: d.vehicleOverrideId ?? null,
            secondaryVehicleOverrideId: d.secondaryVehicleOverrideId ?? null,
            transmissionOverride: d.transmissionOverride ?? null,
            homeAddress: formatAddress(normAddr),
            homeLat: resolved.lat,
            homeLng: resolved.lng,
          });
        } else if (
          d.syncExamCalendarBlock &&
          nextExamStatus === 'scheduled' &&
          nextExamParsed.dateIso &&
          nextExamParsed.timeStr
        ) {
          await syncExamCalendarBlockTx(client, {
            mode: 'upsert',
            schoolId: ctx.schoolId,
            instructorId: nextPrimaryInstructorId ?? instructorId,
            createdByUserId: ctx.authUser.id,
            studentId: id,
            studentName: d.fullName.trim(),
            licenseClass: d.licenseClass,
            defaultBranchId: d.defaultBranchId ?? null,
            completedRegularUnits: regularUnits,
            b197SwitchAtLesson: d.b197SwitchAtLesson ?? null,
            vehicleOverrideId: d.vehicleOverrideId ?? null,
            secondaryVehicleOverrideId: d.secondaryVehicleOverrideId ?? null,
            transmissionOverride: d.transmissionOverride ?? null,
            homeAddress: formatAddress(normAddr),
            homeLat: resolved.lat,
            homeLng: resolved.lng,
            examDateIso: nextExamParsed.dateIso,
            examTime: nextExamParsed.timeStr,
            durationMin: nextExamDurationMin,
          });
        }

        const effectiveUpdateTrainingStatus: TrainingStatus | null =
          d.trainingStatus ??
          (nextExamStatus === 'passed'
            ? 'passed'
            : !d.isActive || d.studentStatus === 'completed'
              ? 'archived'
              : d.studentStatus === 'paused'
                ? 'paused'
                : 'active');
        if (effectiveUpdateTrainingStatus) {
          try {
            await client.query('SAVEPOINT sp_update_student_training_status');
            try {
              await client.query(
                `UPDATE users
                    SET training_status = $1,
                        archived_at = CASE WHEN $1 IN ('archived', 'passed') THEN COALESCE(archived_at, NOW()) ELSE NULL END
                  WHERE id = $2 AND (school_id = $3 OR instructor_id = $3)`,
                [effectiveUpdateTrainingStatus, id, ctx.schoolId],
              );
              await client.query('RELEASE SAVEPOINT sp_update_student_training_status');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_update_student_training_status')
                .catch(() => {});
            }
          } catch {
            // Pre-026 schema or strict test mock without SAVEPOINT support
          }
        }
        if (
          d.allowRideBuddy !== undefined ||
          d.theoryExamPassed !== undefined ||
          d.theoryExamPassedDate !== undefined ||
          d.basicTrainingCompleted !== undefined ||
          d.examReadinessApproved !== undefined
        ) {
          try {
            await client.query('SAVEPOINT sp_update_student_milestones_buddy');
            try {
              await client.query(
                `UPDATE users
                    SET allow_ride_buddy = COALESCE($1, allow_ride_buddy),
                        theory_exam_passed = COALESCE($2, theory_exam_passed),
                        theory_exam_passed_date = CASE WHEN $3::boolean THEN $4::date ELSE theory_exam_passed_date END,
                        basic_training_completed = COALESCE($5, basic_training_completed),
                        exam_readiness_approved = COALESCE($6, exam_readiness_approved)
                  WHERE id = $7 AND (school_id = $8 OR instructor_id = $8)`,
                [
                  d.allowRideBuddy ?? null,
                  d.theoryExamPassed ?? null,
                  d.theoryExamPassedDate !== undefined,
                  d.theoryExamPassedDate ?? null,
                  d.basicTrainingCompleted ?? null,
                  d.examReadinessApproved ?? null,
                  id,
                  ctx.schoolId,
                ],
              );
              await client.query('RELEASE SAVEPOINT sp_update_student_milestones_buddy');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_update_student_milestones_buddy')
                .catch(() => {});
            }
          } catch {
            // Pre-031 schema or strict test mock without SAVEPOINT support
          }
        }
        if (d.reminder24hEnabled !== undefined || d.reminder2hEnabled !== undefined) {
          try {
            await client.query('SAVEPOINT sp_update_student_reminder_stages');
            try {
              await client.query(
                `UPDATE users
                    SET reminder_24h_enabled = COALESCE($1, reminder_24h_enabled),
                        reminder_2h_enabled = COALESCE($2, reminder_2h_enabled)
                  WHERE id = $3 AND (school_id = $4 OR instructor_id = $4)`,
                [d.reminder24hEnabled ?? null, d.reminder2hEnabled ?? null, id, ctx.schoolId],
              );
              await client.query('RELEASE SAVEPOINT sp_update_student_reminder_stages');
            } catch {
              await client
                .query('ROLLBACK TO SAVEPOINT sp_update_student_reminder_stages')
                .catch(() => {});
            }
          } catch {
            // Pre-034 schema or strict test mock without SAVEPOINT support
          }
        }
      });
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      throw err;
    }

    if (nextReminderEnabled && d.isActive && cleanEmail) {
      await resyncUpcomingRemindersForStudent(id).catch(() => {});
    } else {
      await cancelPendingRemindersForStudent(
        id,
        !d.isActive
          ? 'Schülerkonto deaktiviert'
          : !cleanEmail
            ? 'Keine E-Mail-Adresse hinterlegt'
            : 'Erinnerungen deaktiviert',
      ).catch(() => {});
    }

    let inviteResult: Awaited<ReturnType<typeof issueAndMaybeSendStudentInvite>> | null = null;
    if (d.sendInviteEmail && cleanEmail && !nextPasswordHash && d.isActive) {
      inviteResult = await issueAndMaybeSendStudentInvite({
        instructorId: nextPrimaryInstructorId ?? instructorId,
        studentId: id,
        studentName: d.fullName.trim(),
        studentEmail: cleanEmail,
        licenseClass: d.licenseClass,
        sendEmail: true,
        clientIp: extractClientIp(request),
      });
    }

    if (d.password) {
      await recordSecurityAuditEvent({
        eventType: 'PASSWORD_CHANGED',
        userId: id,
        email: cleanEmail,
        ip: extractClientIp(request),
        details: { changedByUserId: ctx.authUser.id, schoolId: ctx.schoolId },
      });
    }

    await syncStudentDefaultHomeLocation({
      studentId: id,
      street: normAddr.street,
      postalCode: normAddr.postalCode,
      city: normAddr.city,
      lat: resolved.lat,
      lng: resolved.lng,
    }).catch(() => {});

    const homeGeocodeFailed =
      Boolean(normAddr.street || normAddr.postalCode || normAddr.city) &&
      (resolved.lat == null || resolved.lng == null);
    const updateGeocodeWarning =
      homeGeocodeFailed || (updateAdhocResolved?.failedAddresses.length ?? 0) > 0
        ? GEOCODING_FAILED_WARNING
        : null;

    const [hydrated, lessons] = await Promise.all([
      loadHydratedStudents(ctx.schoolId, instructorId),
      loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
    ]);
    return reply.send({
      students: hydrated.students,
      lessons,
      schoolLessons: hydrated.schoolLessons,
      inviteResult,
      geocodingWarning: updateGeocodeWarning,
    });
  });

  app.patch(
    '/api/instructor/students/:id/milestones',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
      }
      const milestoneSchema = z
        .object({
          theoryExamPassed: z.boolean().optional(),
          theoryExamPassedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
          basicTrainingCompleted: z.boolean().optional(),
          examReadinessApproved: z.boolean().optional(),
          estimatedRemainingRegularUnits: z.number().int().min(0).max(500).optional(),
          allowRideBuddy: z.boolean().optional(),
        })
        .refine(
          (v) =>
            v.theoryExamPassed !== undefined ||
            v.theoryExamPassedDate !== undefined ||
            v.basicTrainingCompleted !== undefined ||
            v.examReadinessApproved !== undefined ||
            v.estimatedRemainingRegularUnits !== undefined ||
            v.allowRideBuddy !== undefined,
          'Mindestens ein Meilenstein-Feld muss angegeben werden.',
        );
      const parsed = milestoneSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Ausbildungsstand-Daten.',
        });
      }

      const m = parsed.data;
      const pool = getPool();
      const upd = await pool.query<{ id: string }>(
        `UPDATE users
            SET theory_exam_passed = COALESCE($1, theory_exam_passed),
                theory_exam_passed_date = CASE WHEN $2::boolean THEN $3::date ELSE theory_exam_passed_date END,
                basic_training_completed = COALESCE($4, basic_training_completed),
                exam_readiness_approved = COALESCE($5, exam_readiness_approved),
                estimated_remaining_regular_units = COALESCE($6, estimated_remaining_regular_units),
                allow_ride_buddy = COALESCE($7, allow_ride_buddy),
                updated_at = NOW()
          WHERE id = $8
            AND role = 'student'
            AND (school_id = $9 OR instructor_id = $9)
          RETURNING id`,
        [
          m.theoryExamPassed ?? null,
          m.theoryExamPassedDate !== undefined,
          m.theoryExamPassedDate ?? null,
          m.basicTrainingCompleted ?? null,
          m.examReadinessApproved ?? null,
          m.estimatedRemainingRegularUnits ?? null,
          m.allowRideBuddy ?? null,
          id,
          ctx.schoolId,
        ],
      );
      if (upd.rowCount === 0) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }

      await recordSecurityAuditEvent({
        eventType: 'STUDENT_MILESTONES_UPDATED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          studentId: id,
          ...m,
        },
      });

      const hydrated = await loadHydratedStudents(ctx.schoolId, instructorId);
      const student = hydrated.students.find((s) => s.id === id) ?? null;
      return reply.send({ student, students: hydrated.students });
    },
  );

  app.post(
    '/api/instructor/students/:id/request-availability',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { id } = request.params as { id: string };
      const bodySchema = z.object({
        customMessage: z.string().trim().max(500).optional(),
      });
      const parsedBody = bodySchema.safeParse(request.body ?? {});
      if (!z.string().uuid().safeParse(id).success || !parsedBody.success) {
        return reply.code(400).send({ error: 'Ungültige Anfrageparameter.' });
      }

      const instructorId = ctx.targetInstructorId!;
      const [hydrated, profile] = await Promise.all([
        loadHydratedStudents(ctx.schoolId, instructorId),
        loadInstructorProfile(instructorId),
      ]);
      const student = hydrated.students.find((s) => s.id === id);
      if (!student) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }
      const cleanEmail = student.email?.trim() || '';
      if (!cleanEmail) {
        return reply.code(400).send({
          error:
            'Für diesen Fahrschüler ist keine E-Mail-Adresse hinterlegt. Bitte den Hinweis direkt per Telefon/Messenger senden.',
        });
      }

      const countdown = student.examCountdown;
      await sendStudentAvailabilityRequestEmail({
        to: cleanEmail,
        studentId: student.id,
        studentName: student.fullName,
        instructorName: profile.fullName || 'Deine Fahrschule',
        schoolName: ctx.schoolId ? undefined : null,
        examDateDe: countdown?.examDateIso ? formatDateDe(countdown.examDateIso) : null,
        daysUntilExam: countdown?.daysUntilExam ?? null,
        requiredUnitsPerWeek: countdown?.requiredUnitsPerWeek ?? null,
        totalRemainingUnits: countdown?.totalRemainingUnits ?? null,
        openOverland: countdown?.openSpecialUnits.overland ?? 0,
        openHighway: countdown?.openSpecialUnits.highway ?? 0,
        openNight: countdown?.openSpecialUnits.night ?? 0,
        customMessage: parsedBody.data.customMessage,
      });

      await recordSecurityAuditEvent({
        eventType: 'STUDENT_AVAILABILITY_REQUESTED',
        userId: student.id,
        email: cleanEmail,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          requestedByUserId: ctx.authUser.id,
          daysUntilExam: countdown?.daysUntilExam ?? null,
        },
      });

      return reply.send({
        ok: true,
        sentTo: cleanEmail,
        sentAt: new Date().toISOString(),
      });
    },
  );

  app.post(
    '/api/instructor/students/:id/invite',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
      }
      const inviteBodySchema = z
        .object({
          sendEmail: z.boolean().optional(),
          email: z.preprocess(
            (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
            z
              .string()
              .trim()
              .email('Bitte eine gültige E-Mail-Adresse eingeben.')
              .max(180)
              .optional(),
          ),
        })
        .optional();
      const parsedBody = inviteBodySchema.safeParse(request.body ?? {});
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: parsedBody.error.issues[0]?.message || 'Ungültige Einladungsdaten.',
        });
      }

      const stuRes = await getPool().query<{
        id: string;
        full_name: string;
        email: string | null;
        license_class: LicenseClass;
        is_active: boolean;
      }>(
        `SELECT id, full_name, email, license_class, is_active
           FROM users
          WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'`,
        [id, ctx.schoolId],
      );
      if (stuRes.rowCount === 0) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }
      const student = stuRes.rows[0];
      if (!student.is_active) {
        return reply.code(400).send({ error: 'Deaktivierter Fahrschüler kann nicht eingeladen werden.' });
      }

      let targetEmail = student.email;
      if (parsedBody.data?.email) {
        const normalizedEmail = parsedBody.data.email.trim().toLowerCase();
        const dup = await getPool().query<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2',
          [normalizedEmail, student.id],
        );
        if (dup.rowCount && dup.rowCount > 0) {
          return reply.code(409).send({ error: 'Diese E-Mail-Adresse ist bereits vergeben.' });
        }
        await getPool().query(
          'UPDATE users SET email = $1, updated_at = NOW() WHERE id = $2',
          [normalizedEmail, student.id],
        );
        targetEmail = normalizedEmail;
        await resyncUpcomingRemindersForStudent(student.id).catch(() => {});
      }

      const sendEmailFlag =
        parsedBody.data?.sendEmail !== undefined
          ? parsedBody.data.sendEmail && Boolean(targetEmail)
          : Boolean(targetEmail);

      const res = await issueAndMaybeSendStudentInvite({
        instructorId: ctx.targetInstructorId!,
        studentId: student.id,
        studentName: student.full_name,
        studentEmail: targetEmail,
        licenseClass: student.license_class,
        sendEmail: sendEmailFlag,
        clientIp: extractClientIp(request),
      });

      return reply.code(201).send({
        inviteToken: res.inviteToken,
        expiresAt: res.expiresAt,
        studentId: student.id,
        studentName: student.full_name,
        studentEmail: targetEmail ?? null,
        emailSent: res.emailSent,
        deliveryStatus: res.deliveryStatus,
        deliveryError: res.deliveryError,
        students: await loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: ctx.targetInstructorId!,
        }),
      });
    },
  );

  app.delete('/api/instructor/students/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
    }
    const res = await getPool().query(
      "DELETE FROM users WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'",
      [id, ctx.schoolId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    const [students, lessons, schoolLessons] = await Promise.all([
      loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
        targetInstructorId: ctx.targetInstructorId!,
      }),
      loadInstructorLessons(ctx.targetInstructorId!, undefined, undefined, ctx.schoolId),
      loadSchoolLessons(ctx.schoolId),
    ]);
    return reply.send({ students, lessons, schoolLessons });
  });

  // 30-Sekunden-Schnellanlage unterwegs (Quick-Add)
  app.post(
    '/api/instructor/students/quick',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;

      const quickSchema = z.object({
        fullName: z.string().trim().min(2, 'Bitte einen Namen (mind. 2 Zeichen) angeben.').max(120),
        licenseClass: licenseClassEnum.default('B'),
        phone: z.string().trim().max(50).nullable().optional(),
        email: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional(),
        homeAddress: z.string().trim().max(300).optional(),
        homeStreet: z.string().trim().max(200).optional().default(''),
        homePostalCode: z.string().trim().max(20).optional().default(''),
        homeCity: z.string().trim().max(120).optional().default(''),
        defaultBranchId: z.string().uuid().nullable().optional(),
        notes: z.string().trim().max(600).nullable().optional(),
      });
      const parsed = quickSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Schnell-Schüler-Daten.',
        });
      }
      const d = parsed.data;
      const cleanEmail = d.email ? d.email.trim().toLowerCase() : null;
      if (cleanEmail) {
        const dup = await getPool().query<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(email) = $1',
          [cleanEmail],
        );
        if (dup.rowCount && dup.rowCount > 0) {
          return reply.code(409).send({ error: 'Diese Schüler-E-Mail ist bereits vergeben.' });
        }
      }

      const normAddr = normalizeIncomingAddress({
        address: d.homeAddress,
        street: d.homeStreet,
        postalCode: d.homePostalCode,
        city: d.homeCity,
      });
      const resolved = await resolveCoordsOnSave({
        instructorId,
        address: normAddr,
        incomingLat: null,
        incomingLng: null,
      });

      const createdId = await withTransaction(async (client) => {
        const ins = await client.query<{ id: string }>(
          `INSERT INTO users (
             email, password_hash, role, full_name, phone,
             school_id, instructor_id, primary_instructor_id,
             home_street, home_postal_code, home_city, home_lat, home_lng,
             default_branch_id, license_class, completed_lessons_count,
             completed_regular_units, desired_lessons_per_week, lesson_duration_min,
             student_status, training_status, created_via_quick_add,
             notes, is_active, email_verified, email_verified_at, admin_approved,
             account_status, invite_delivery_status, reminder_emails_enabled
           ) VALUES (
             $1, NULL, 'student', $2, $3,
             $4, $5, $5,
             $6, $7, $8, $9, $10,
             $11, $12, 0,
             0, 2, 45,
             'active', 'active', TRUE,
             $13, TRUE, TRUE, NOW(), TRUE,
             'pending_activation', $14, TRUE
           ) RETURNING id`,
          [
            cleanEmail,
            d.fullName,
            d.phone?.trim() || null,
            ctx.schoolId,
            instructorId,
            normAddr.street,
            normAddr.postalCode,
            normAddr.city,
            resolved.lat,
            resolved.lng,
            d.defaultBranchId ?? null,
            d.licenseClass,
            d.notes?.trim() || null,
            cleanEmail ? 'not_sent' : null,
          ],
        );
        const sid = ins.rows[0].id;
        await client.query(
          `INSERT INTO instructor_student_favorites (instructor_id, student_id)
           VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [instructorId, sid],
        );
        return sid;
      });

      await syncStudentDefaultHomeLocation({
        studentId: createdId,
        street: normAddr.street,
        postalCode: normAddr.postalCode,
        city: normAddr.city,
        lat: resolved.lat,
        lng: resolved.lng,
      }).catch(() => {});

      await recordSecurityAuditEvent({
        eventType: 'STUDENT_QUICK_CREATED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          studentId: createdId,
          licenseClass: d.licenseClass,
        },
      });

      const [hydrated, favoriteStudentIds] = await Promise.all([
        loadHydratedStudents(ctx.schoolId, instructorId),
        loadInstructorFavoriteIds(instructorId),
      ]);
      const student = hydrated.students.find((s) => s.id === createdId) ?? null;
      return reply.code(201).send({
        student,
        students: hydrated.students,
        favoriteStudentIds,
      });
    },
  );

  // Archivieren / als bestanden markieren (inkl. optionaler Freigabe offener Zukunftstermine)
  app.post(
    '/api/instructor/students/:id/archive',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
      }
      const schema = z.object({
        targetStatus: z.enum(['archived', 'passed']).default('archived'),
        cancelFutureRides: z.boolean().default(true),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Archivierungsdaten.' });
      }

      const today = todayBerlinIso();
      let cancelledRideIds: string[] = [];

      const found = await withTransaction(async (client) => {
        const chk = await client.query<{ id: string }>(
          `SELECT id FROM users
            WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'
            FOR UPDATE`,
          [id, ctx.schoolId],
        );
        if (chk.rowCount === 0) return false;

        await client.query(
          `UPDATE users
              SET training_status = $1,
                  student_status = 'completed',
                  practical_exam_status = CASE WHEN $1 = 'passed' THEN 'passed' ELSE practical_exam_status END,
                  archived_at = COALESCE(archived_at, NOW()),
                  updated_at = NOW()
            WHERE id = $2 AND (school_id = $3 OR instructor_id = $3)`,
          [parsed.data.targetStatus, id, ctx.schoolId],
        );

        if (parsed.data.cancelFutureRides) {
          const cancelRes = await client.query<{ id: string }>(
            `UPDATE planned_rides
                SET status = 'cancelled',
                    cancellation_reason = 'Schüler archiviert/abgeschlossen (Slot freigegeben)',
                    cancelled_at = NOW(),
                    updated_at = NOW()
              WHERE student_id = $1
                AND (school_id = $2 OR instructor_id = $2)
                AND lesson_date >= $3::date
                AND status NOT IN ('completed', 'cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
              RETURNING id`,
            [id, ctx.schoolId, today],
          );
          cancelledRideIds = cancelRes.rows.map((r) => r.id);
        }
        return true;
      });

      if (!found) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }

      for (const rideId of cancelledRideIds) {
        await cancelRideReminderJobs(rideId, 'Schüler archiviert').catch(() => {});
        await cancelPendingCreatedNoticeJobs(rideId, 'Schüler archiviert').catch(() => {});
      }

      await recordSecurityAuditEvent({
        eventType: 'STUDENT_ARCHIVED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          studentId: id,
          targetStatus: parsed.data.targetStatus,
          cancelledFutureRidesCount: cancelledRideIds.length,
        },
      });

      const [hydrated, lessons] = await Promise.all([
        loadHydratedStudents(ctx.schoolId, instructorId),
        loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
      ]);
      return reply.send({
        students: hydrated.students,
        lessons,
        schoolLessons: hydrated.schoolLessons,
        cancelledRidesCount: cancelledRideIds.length,
      });
    },
  );

  // Archivierungs-Wiederherstellung
  app.post(
    '/api/instructor/students/:id/restore',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
      }
      const schema = z.object({
        resetExamStatus: z.boolean().optional().default(false),
      });
      const parsed = schema.safeParse(request.body ?? {});

      const upd = await getPool().query<{ id: string }>(
        `UPDATE users
            SET training_status = 'active',
                student_status = 'active',
                archived_at = NULL,
                is_active = TRUE,
                practical_exam_status = CASE WHEN $3::boolean THEN 'none' ELSE practical_exam_status END,
                updated_at = NOW()
          WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'
          RETURNING id`,
        [id, ctx.schoolId, Boolean(parsed.success ? parsed.data.resetExamStatus : false)],
      );
      if (upd.rowCount === 0) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }

      await recordSecurityAuditEvent({
        eventType: 'STUDENT_RESTORED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: { schoolId: ctx.schoolId, studentId: id },
      });

      const hydrated = await loadHydratedStudents(ctx.schoolId, instructorId);
      return reply.send({ students: hydrated.students });
    },
  );

  // --- Lessons / Planned Rides ---
  const resolveLessonPayload = async (
    schoolId: string,
    instructorId: string,
    d: z.infer<typeof lessonSchema>,
    excludeLessonId?: string,
  ) => {
    const [branches, vehicles, workRules, students, busyVehRes, availRules] = await Promise.all([
      loadInstructorBranches(schoolId),
      loadInstructorVehicles(schoolId),
      loadInstructorWorkRules(instructorId),
      loadInstructorStudents(schoolId, undefined, undefined, undefined, {
        targetInstructorId: instructorId,
      }),
      getPool()
        .query<{
          id?: string;
          vehicle_id: string | null;
          secondary_vehicle_id: string | null;
          start_time: string;
          end_time: string;
        }>(
          `SELECT id, vehicle_id, secondary_vehicle_id, start_time, end_time
             FROM planned_rides
            WHERE school_id = $1
              AND lesson_date = $2::date
              AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')`,
          [schoolId, d.date],
        )
        .catch(() => ({
          rows: [] as Array<{
            id?: string;
            vehicle_id: string | null;
            secondary_vehicle_id: string | null;
            start_time: string;
            end_time: string;
          }>,
        })),
      loadSchoolVehicleAvailabilityRules(schoolId).catch(() => []),
    ]);
    const student = students.find((s) => s.id === d.studentId);
    if (!student) return null;

    const busyVehicleIds = new Set<string>();
    const reqStart = timeToMinutes(d.startTime);
    const reqEnd = timeToMinutes(d.endTime);
    for (const r of busyVehRes.rows) {
      if (excludeLessonId && r.id === excludeLessonId) continue;
      const sMin = timeToMinutes(normalizePgTime(r.start_time));
      const eMin = timeToMinutes(normalizePgTime(r.end_time));
      if (rangesOverlap(reqStart, reqEnd, sMin, eMin)) {
        if (r.vehicle_id) busyVehicleIds.add(r.vehicle_id);
        if (r.secondary_vehicle_id) busyVehicleIds.add(r.secondary_vehicle_id);
      }
    }
    const dayBlockers = await loadSchoolVehicleBlockedPeriods(schoolId, {
      fromIso: d.date,
      toIso: d.date,
    }).catch(() => []);
    const reqStartUtc = berlinLocalToUtcDate(d.date, d.startTime);
    const reqEndUtc = berlinLocalToUtcDate(d.date, d.endTime);
    if (reqStartUtc && reqEndUtc && dayBlockers.length > 0) {
      for (const blk of dayBlockers) {
        const bStart = new Date(blk.startAt).getTime();
        const bEnd = new Date(blk.endAt).getTime();
        if (reqStartUtc.getTime() < bEnd && bStart < reqEndUtc.getTime()) {
          busyVehicleIds.add(blk.vehicleId);
        }
      }
    }
    if (availRules.length > 0) {
      for (const v of vehicles) {
        if (v.availabilityMode !== 'scheduled_windows') continue;
        const av = checkVehicleSlotAvailability({
          vehicle: v,
          rules: availRules,
          instructorId,
          dateIso: d.date,
          startTime: d.startTime,
          endTime: d.endTime,
        });
        if (!av.available) {
          busyVehicleIds.add(v.id);
        }
      }
    }

    const resolvedVeh = resolveRequiredVehicle({
      student,
      vehicles,
      rules: workRules,
      category: d.category,
      targetInstructorId: instructorId,
      busyVehicleIds,
      lessonOverrideVehicleId: d.vehicleId ?? null,
      lessonOverrideSecondaryVehicleId: d.secondaryVehicleId,
      lessonOverrideTransmission: d.transmission ?? null,
    });

    if (d.vehicleId && !vehicles.some((v) => v.id === d.vehicleId)) {
      return null;
    }

    const primaryVehicleObj = resolvedVeh.vehicleId
      ? vehicles.find((v) => v.id === resolvedVeh.vehicleId) ?? null
      : null;

    let secondaryVehicleId = resolvedVeh.secondaryVehicleId ?? null;
    if (d.secondaryVehicleId === null && !primaryVehicleObj?.requiresPairedVehicle) {
      secondaryVehicleId = null;
    } else if (d.secondaryVehicleId && d.secondaryVehicleId !== secondaryVehicleId) {
      const manualSec = vehicles.find((v) => v.id === d.secondaryVehicleId);
      if (manualSec) secondaryVehicleId = manualSec.id;
    }

    let finalTransmission: RideTransmissionType = resolvedVeh.transmission;
    if (primaryVehicleObj?.requiresPairedVehicle) {
      if (!secondaryVehicleId && resolvedVeh.warning) {
        throw new ScheduleConflictError('PAIRED_VEHICLE_UNAVAILABLE', resolvedVeh.warning);
      }
      const pairedCheck = resolvePairedVehicleForPrimary({
        primaryVehicle: primaryVehicleObj,
        vehicles,
        busyVehicleIds,
        preferredSecondaryId: secondaryVehicleId,
        preferredInstructorId: instructorId,
      });
      if (!secondaryVehicleId) {
        if (!pairedCheck.pairedVehicle) {
          throw new ScheduleConflictError(
            'PAIRED_VEHICLE_UNAVAILABLE',
            pairedCheck.reason ||
              `Fahrzeug ${primaryVehicleObj.code} erfordert ein freies gekoppeltes Partnerfahrzeug.`,
          );
        }
        secondaryVehicleId = pairedCheck.pairedVehicle.id;
      } else {
        const chosenSec = vehicles.find((v) => v.id === secondaryVehicleId) ?? null;
        if (!chosenSec || !chosenSec.isActive || chosenSec.id === primaryVehicleObj.id) {
          throw new ScheduleConflictError(
            'PAIRED_VEHICLE_UNAVAILABLE',
            `Gekoppeltes Partnerfahrzeug für ${primaryVehicleObj.code} ist ungültig.`,
          );
        }
        if (
          primaryVehicleObj.pairedVehicleId &&
          chosenSec.id !== primaryVehicleObj.pairedVehicleId
        ) {
          throw new ScheduleConflictError(
            'PAIRED_VEHICLE_UNAVAILABLE',
            `${primaryVehicleObj.code} ist fest an ein bestimmtes Partnerfahrzeug gekoppelt.`,
          );
        }
        if (
          !primaryVehicleObj.pairedVehicleId &&
          primaryVehicleObj.pairedVehicleCategory &&
          !matchesPairedVehicleCategory(
            chosenSec,
            primaryVehicleObj.pairedVehicleCategory,
            primaryVehicleObj,
          )
        ) {
          throw new ScheduleConflictError(
            'PAIRED_VEHICLE_UNAVAILABLE',
            `Fahrzeug ${chosenSec.code} passt nicht zur Partnerfahrzeug-Kategorie für ${primaryVehicleObj.code}.`,
          );
        }
        if (busyVehicleIds.has(chosenSec.id)) {
          throw new ScheduleConflictError(
            'PAIRED_VEHICLE_UNAVAILABLE',
            `Gekoppeltes Partnerfahrzeug ${chosenSec.code} für ${primaryVehicleObj.code} ist im gewählten Zeitraum bereits belegt oder blockiert.`,
          );
        }
      }
    }

    if (primaryVehicleObj) {
      const secObj = secondaryVehicleId
        ? vehicles.find((v) => v.id === secondaryVehicleId) ?? null
        : null;
      finalTransmission = combineTransmissions(
        d.transmission ?? primaryVehicleObj.transmission,
        secObj?.transmission,
      );
    }

    const branch =
      (d.branchId ? branches.find((b) => b.id === d.branchId) : undefined) ??
      (student.defaultBranchId ? branches.find((b) => b.id === student.defaultBranchId) : undefined);

    const [sh, sm] = d.startTime.split(':').map(Number);
    const [eh, em] = d.endTime.split(':').map(Number);
    const durationMin = Math.max(15, eh * 60 + em - (sh * 60 + sm));
    const unitsCount = getRideUnitsCount(
      { durationMin },
      student,
      workRules.defaultLessonDurationMin,
    );

    const homeAddressStr = formatAddress({
      street: student.homeStreet,
      postalCode: student.homePostalCode,
      city: student.homeCity,
    });
    const branchAddressStr = branch
      ? formatAddress({ street: branch.street, postalCode: branch.postalCode, city: branch.city })
      : '';

    const resolveEndpoint = async (
      type: z.infer<typeof lessonSchema>['pickupType'],
      rawLabel: string,
      rawAddress: string,
      rawLat: number | null | undefined,
      rawLng: number | null | undefined,
      customFallbackLabel: string,
    ): Promise<{
      label: string;
      address: string;
      lat: number | null;
      lng: number | null;
    }> => {
      const isCustom = type === 'custom' || type === 'handoff' || type === 'meeting_point';
      const address =
        rawAddress.trim() ||
        (isCustom ? '' : type === 'branch' ? branchAddressStr : homeAddressStr);
      const label =
        rawLabel.trim() ||
        (type === 'branch' && branch
          ? branch.name
          : isCustom
            ? address || (type === 'meeting_point' ? 'Treffpunkt' : customFallbackLabel)
            : `Wohnort ${student.fullName}`);

      let lat: number | null = rawLat ?? null;
      let lng: number | null = rawLng ?? null;
      if (lat === null || lng === null) {
        if (type === 'branch') {
          lat = branch?.lat ?? null;
          lng = branch?.lng ?? null;
        } else if (type === 'home') {
          lat = student.homeLat ?? null;
          lng = student.homeLng ?? null;
        } else if (address) {
          const geo = await geocodeFreeformAddressServer(
            address,
            workRules.routingSettings.geocodingMode,
          );
          lat = geo?.lat ?? null;
          lng = geo?.lng ?? null;
        }
      }
      return { label, address, lat, lng };
    };

    const pickup = await resolveEndpoint(
      d.pickupType,
      d.pickupLabel,
      d.pickupAddress,
      d.pickupLat,
      d.pickupLng,
      'Abweichender Abholort',
    );
    const dropoffSameCustom =
      (d.dropoffType === 'custom' || d.dropoffType === 'handoff' || d.dropoffType === 'meeting_point') &&
      d.dropoffAddress.trim() &&
      d.dropoffAddress.trim() === pickup.address &&
      d.dropoffLat == null &&
      d.dropoffLng == null &&
      pickup.lat !== null &&
      pickup.lng !== null;
    const dropoff = dropoffSameCustom
      ? {
          label:
            d.dropoffLabel.trim() ||
            pickup.address ||
            (d.dropoffType === 'meeting_point' ? 'Treffpunkt' : 'Abweichender Zielort'),
          address: pickup.address,
          lat: pickup.lat,
          lng: pickup.lng,
        }
      : await resolveEndpoint(
          d.dropoffType,
          d.dropoffLabel,
          d.dropoffAddress,
          d.dropoffLat,
          d.dropoffLng,
          'Abweichender Zielort',
        );

    return {
      student,
      branchId: branch?.id ?? null,
      vehicleId: resolvedVeh.vehicleId,
      secondaryVehicleId,
      transmission: finalTransmission,
      category: d.category,
      durationMin,
      unitsCount,
      pickupLabel: pickup.label,
      pickupAddress: pickup.address,
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      dropoffLabel: dropoff.label,
      dropoffAddress: dropoff.address,
      dropoffLat: dropoff.lat,
      dropoffLng: dropoff.lng,
    };
  };

  type HydratedLesson = NonNullable<Awaited<ReturnType<typeof resolveLessonPayload>>>;

  const insertLessonTx = async (
    client: import('pg').PoolClient,
    schoolId: string,
    instructorId: string,
    createdByUserId: string,
    item: z.infer<typeof lessonSchema>,
    h: HydratedLesson,
    effectiveStatus: z.infer<typeof lessonSchema>['status'],
    planBatchId?: string | null,
    options?: { isPublished?: boolean; buddyHandoverRideId?: string | null },
  ): Promise<string> => {
    let validatedCancelledRideId: string | null = null;
    if (item.filledCancelledRideId) {
      const refCheck = await client.query<{ id: string }>(
        `SELECT id FROM planned_rides
          WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)
          LIMIT 1`,
        [item.filledCancelledRideId, schoolId],
      );
      if (refCheck.rows[0]) {
        validatedCancelledRideId = refCheck.rows[0].id;
      }
    }

    const insertSql = planBatchId
      ? `INSERT INTO planned_rides (
           school_id, instructor_id, created_by_user_id, student_id, branch_id,
           vehicle_id, secondary_vehicle_id, transmission, category,
           lesson_date, start_time, end_time, duration_min,
           pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
           dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
           estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source,
           lesson_topic, internal_notes, filled_cancelled_ride_id, plan_batch_id
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32
         ) RETURNING id`
      : `INSERT INTO planned_rides (
           school_id, instructor_id, created_by_user_id, student_id, branch_id,
           vehicle_id, secondary_vehicle_id, transmission, category,
           lesson_date, start_time, end_time, duration_min,
           pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
           dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
           estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source,
           lesson_topic, internal_notes, filled_cancelled_ride_id
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31
         ) RETURNING id`;

    const baseInsertParams = [
      schoolId,
      instructorId,
      createdByUserId,
      item.studentId,
      h.branchId,
      h.vehicleId,
      h.secondaryVehicleId,
      h.transmission,
      h.category,
      item.date,
      item.startTime,
      item.endTime,
      h.durationMin,
      item.pickupType,
      h.pickupLabel,
      h.pickupAddress,
      h.pickupLat,
      h.pickupLng,
      item.dropoffType,
      h.dropoffLabel,
      h.dropoffAddress,
      h.dropoffLat,
      h.dropoffLng,
      item.estimatedDeadheadMin,
      item.estimatedDeadheadKm,
      effectiveStatus,
      item.aiNote ?? null,
      item.source,
      item.lessonTopic?.trim() || null,
      item.internalNotes?.trim() || null,
      validatedCancelledRideId,
    ];
    const insertParams = planBatchId ? [...baseInsertParams, planBatchId] : baseInsertParams;

    const ins = await client.query<{ id: string }>(insertSql, insertParams);
    const lessonId = ins.rows[0].id;
    const topicI18nKey = resolveLessonTopicI18nKey(item.lessonTopic);
    if (topicI18nKey) {
      try {
        await client.query('SAVEPOINT sp_ride_topic_i18n');
        try {
          await client.query(
            'UPDATE planned_rides SET lesson_topic_i18n_key = $1 WHERE id = $2',
            [topicI18nKey, lessonId],
          );
          await client.query('RELEASE SAVEPOINT sp_ride_topic_i18n');
        } catch {
          await client.query('ROLLBACK TO SAVEPOINT sp_ride_topic_i18n').catch(() => {});
        }
      } catch {
        // pre-042 or mock
      }
    }
    const effectiveIsPublished = options?.isPublished ?? (effectiveStatus !== 'draft');
    if (!effectiveIsPublished || options?.buddyHandoverRideId) {
      try {
        await client.query('SAVEPOINT sp_ride_publish_buddy');
        try {
          await client.query(
            `UPDATE planned_rides
                SET is_published = $1,
                    published_at = CASE WHEN $1 THEN COALESCE(published_at, NOW()) ELSE NULL END,
                    buddy_handover_ride_id = COALESCE($2, buddy_handover_ride_id)
              WHERE id = $3`,
            [effectiveIsPublished, options?.buddyHandoverRideId ?? null, lessonId],
          );
          await client.query('RELEASE SAVEPOINT sp_ride_publish_buddy');
        } catch {
          await client
            .query('ROLLBACK TO SAVEPOINT sp_ride_publish_buddy')
            .catch(() => {});
        }
      } catch {
        // Pre-031 schema or strict test mock without SAVEPOINT support
      }
    }
    if (effectiveStatus === 'completed') {
      await syncRideCompletionCounters(client, {
        rideId: lessonId,
        prevStudentId: null,
        prevCountedUnits: 0,
        prevCountedCategory: null,
        nextStudentId: item.studentId,
        nextStatus: effectiveStatus,
        nextCategory: h.category,
        nextUnits: h.unitsCount,
      });
    }
    return lessonId;
  };

  // sendConflictIfAny defined above for reuse across student & lesson handlers

  const handleCreateLesson = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;

    const parsed = lessonSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Fahrtdaten.' });
    }
    const d = parsed.data;
    if (d.endTime <= d.startTime) {
      return reply.code(400).send({ error: 'Endzeit muss nach Startzeit liegen.' });
    }
    let hydrated: HydratedLesson | null;
    try {
      hydrated = await resolveLessonPayload(ctx.schoolId, instructorId, d);
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      throw err;
    }
    if (!hydrated) {
      return reply.code(400).send({
        error: 'Fahrschüler oder Fahrzeug gehört nicht zu dieser Fahrschule.',
      });
    }

    let insertedId: string;
    let complianceWarnings: string[] = [];
    let fahrlgOverrideConfirmed = false;
    let fahrlgBreakWarnings: string[] = [];
    type B197OverrideAuditInfo = {
      studentId: string;
      studentName: string;
      missingManualMinutes: number;
      missingTestDrive: boolean;
      overrideReason: string;
    };
    let b197OverrideAudit = null as B197OverrideAuditInfo | null;
    try {
      const [schoolInfo, schoolBranches] = await Promise.all([
        loadDrivingSchool(ctx.schoolId).catch(() => null),
        loadInstructorBranches(ctx.schoolId).catch(() => []),
      ]);
      const darknessCheck = evaluateNightRideDarknessWarning({
        date: d.date,
        startTime: d.startTime,
        endTime: d.endTime,
        category: hydrated.category,
        branches: schoolBranches,
        school: schoolInfo,
      });

      insertedId = await withTransaction(async (client) => {
        await checkRideConflictsTx(client, {
          schoolId: ctx.schoolId,
          candidates: [
            {
              instructorId,
              studentId: d.studentId,
              vehicleId: hydrated.vehicleId,
              secondaryVehicleId: hydrated.secondaryVehicleId,
              date: d.date,
              startTime: d.startTime,
              endTime: d.endTime,
              status: d.status,
            },
          ],
        });
        const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
          schoolId: ctx.schoolId,
          confirmFahrlgOverride: d.confirmFahrlgOverride,
          candidates: [
            {
              instructorId,
              date: d.date,
              startTime: d.startTime,
              endTime: d.endTime,
              durationMin: hydrated.durationMin,
              category: hydrated.category,
              status: d.status,
            },
          ],
        });
        complianceWarnings = [
          ...fahrlgCheck.warnings,
          ...(darknessCheck.warningMessage ? [darknessCheck.warningMessage] : []),
          ...(await buildVehicleAvailabilityBookingWarnings(client, {
            schoolId: ctx.schoolId,
            instructorId,
            candidates: [
              {
                instructorId,
                vehicleId: hydrated.vehicleId,
                secondaryVehicleId: hydrated.secondaryVehicleId,
                date: d.date,
                startTime: d.startTime,
                endTime: d.endTime,
                status: d.status,
              },
            ],
          })),
        ];
        fahrlgOverrideConfirmed = fahrlgCheck.overrideConfirmed;
        fahrlgBreakWarnings = fahrlgCheck.breakWarnings;

        if (hydrated.category === 'practical_exam') {
          for (const mw of evaluateExamMilestoneWarnings(hydrated.student)) {
            complianceWarnings.push(mw.message);
          }
          if (
            hydrated.student.licenseClass === 'B197' &&
            isRideActiveStatus(d.status)
          ) {
            const b197Progress = await loadStudentB197ProgressFromDb({
              schoolId: ctx.schoolId,
              studentId: hydrated.student.id,
              db: client,
            }).catch(() => null);
            if (b197Progress) {
              const guardCfg = resolveB197GuardConfig(schoolInfo);
              const evalRes = evaluateB197ExamReadinessGuard({
                studentName: hydrated.student.fullName,
                licenseClass: hydrated.student.licenseClass,
                progress: b197Progress,
                guardMode: guardCfg.mode,
                confirmOverride: d.confirmB197Override,
                overrideReason: d.b197OverrideReason,
              });
              if (evalRes.blocked) {
                throw new B197ExamReadinessError(
                  evalRes.warningMessage || 'B197-Prüfungsreife unvollständig.',
                  {
                    guardMode: evalRes.guardMode,
                    canOverrideWithConfirmation: evalRes.canOverrideWithConfirmation,
                    studentId: hydrated.student.id,
                    studentName: hydrated.student.fullName,
                    missingManualMinutes: evalRes.missingManualMinutes,
                    missingManualUnits: evalRes.missingManualUnits,
                    missingTestDrive: evalRes.missingTestDrive,
                    completedManualMinutes: b197Progress.completedManualMinutes,
                    requiredMinutes: b197Progress.requiredMinutes,
                  },
                );
              }
              if (evalRes.warningMessage) {
                complianceWarnings.push(evalRes.warningMessage);
              }
              if (evalRes.overrideConfirmed) {
                b197OverrideAudit = {
                  studentId: hydrated.student.id,
                  studentName: hydrated.student.fullName,
                  missingManualMinutes: evalRes.missingManualMinutes,
                  missingTestDrive: evalRes.missingTestDrive,
                  overrideReason: (d.b197OverrideReason ?? '').trim(),
                };
              }
            }
          }
        }

        const effectiveIsPublished = d.isPublished ?? (d.status !== 'draft');
        const createdId = await insertLessonTx(
          client,
          ctx.schoolId,
          instructorId,
          ctx.authUser.id,
          d,
          hydrated,
          d.status,
          null,
          {
            isPublished: effectiveIsPublished,
            buddyHandoverRideId: d.buddyHandoverRideId ?? null,
          },
        );
        const [stuList, buddiesList] = await Promise.all([
          loadInstructorStudents(ctx.schoolId, undefined, undefined, client, {
            targetInstructorId: instructorId,
          }).catch(() => []),
          loadSchoolRideBuddies(ctx.schoolId, client).catch(() => []),
        ]);
        if (buddiesList.length > 0) {
          await linkBuddyHandoverRidesTx(client, {
            schoolId: ctx.schoolId,
            instructorId,
            dates: [d.date],
            students: stuList,
            rideBuddies: buddiesList,
          }).catch(() => 0);
        }
        return createdId;
      });
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      throw err;
    }

    if (fahrlgOverrideConfirmed) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_LIMIT_OVERRIDE_CONFIRMED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: { schoolId: ctx.schoolId, instructorId, lessonId: insertedId, date: d.date },
      });
    }
    const b197CreateAudit = b197OverrideAudit;
    if (b197CreateAudit) {
      await recordSecurityAuditEvent({
        eventType: 'B197_EXAM_GUARD_OVERRIDE_CONFIRMED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          instructorId,
          lessonId: insertedId,
          date: d.date,
          ...b197CreateAudit,
        },
      });
    }
    if (fahrlgBreakWarnings.length > 0) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_BREAK_WARNING',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          instructorId,
          lessonId: insertedId,
          date: d.date,
          warningsCount: fahrlgBreakWarnings.length,
        },
      });
    }

    const effectiveCreatePublished = d.isPublished ?? (d.status !== 'draft');
    await recalculateInstructorDayDeadheads({
      schoolId: ctx.schoolId,
      instructorId,
      date: d.date,
    }).catch(() => {});
    let createdNotice: { queued: boolean } = { queued: false };
    if (effectiveCreatePublished) {
      await syncRideReminderJob(insertedId).catch(() => {});
      createdNotice = await enqueueRideCreatedNotice(insertedId, {
        force: d.sendCreationEmail,
      }).catch(() => ({ queued: false }));
      if (createdNotice.queued) {
        triggerNotificationWorkerSoon();
      }
    }

    const [lessons, stuSnapshot] = await Promise.all([
      loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
      loadHydratedStudents(ctx.schoolId, instructorId),
    ]);
    return reply.code(201).send({
      lessons,
      schoolLessons: stuSnapshot.schoolLessons,
      students: stuSnapshot.students,
      notificationsQueued: createdNotice.queued ? 1 : 0,
      complianceWarnings,
    });
  };

  app.post('/api/instructor/lessons', { preHandler: staffGuard }, handleCreateLesson);
  app.post('/api/rides', { preHandler: staffGuard }, handleCreateLesson);

  app.post('/api/instructor/lessons/batch', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;

    const batchSchema = z.object({
      lessons: z.array(lessonSchema).min(1).max(80),
      status: z.enum(['draft', 'confirmed', 'locked']).optional(),
      isPublished: z.boolean().optional(),
      sendCreationEmail: z.boolean().optional(),
      confirmFahrlgOverride: z.boolean().optional(),
      batchMeta: z
        .object({
          periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          promptVersionNumber: z.number().int().positive().nullable().optional(),
          usedModel: z.string().max(160).nullable().optional(),
        })
        .optional(),
    });
    const parsed = batchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Batch-Fahrtdaten.' });
    }
    const items = parsed.data.lessons;

    const prepared: Array<{ item: z.infer<typeof lessonSchema>; h: HydratedLesson }> = [];
    for (const item of items) {
      const h = await resolveLessonPayload(ctx.schoolId, instructorId, item);
      if (!h) {
        return reply.code(400).send({
          error: 'Ungültiger Fahrschüler oder Fahrzeug in Auswahl.',
        });
      }
      prepared.push({ item, h });
    }

    const hasAiRides = items.some((i) => i.source === 'ai');
    const resolvedPromptVersion = hasAiRides
      ? parsed.data.batchMeta?.promptVersionNumber ??
        (await getActiveRidePlannerPromptVersionNumber().catch(() => null))
      : null;
    const sortedDates = items.map((i) => i.date).sort();
    const resolvedPeriodStart =
      parsed.data.batchMeta?.periodStart ?? sortedDates[0] ?? todayBerlinIso();
    const resolvedPeriodEnd =
      parsed.data.batchMeta?.periodEnd ??
      sortedDates[sortedDates.length - 1] ??
      resolvedPeriodStart;

    let insertedIds: { ids: string[]; publishedIds: string[] };
    let createdPlanBatchId: string | null = null;
    let complianceWarnings: string[] = [];
    let fahrlgOverrideConfirmed = false;
    let fahrlgBreakWarnings: string[] = [];
    try {
      insertedIds = await withTransaction(async (client) => {
        await checkRideConflictsTx(client, {
          schoolId: ctx.schoolId,
          candidates: prepared.map(({ item, h }) => ({
            instructorId,
            studentId: item.studentId,
            vehicleId: h.vehicleId,
            secondaryVehicleId: h.secondaryVehicleId,
            date: item.date,
            startTime: item.startTime,
            endTime: item.endTime,
            status: parsed.data.status ?? item.status,
          })),
        });

        const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
          schoolId: ctx.schoolId,
          confirmFahrlgOverride: parsed.data.confirmFahrlgOverride,
          candidates: prepared.map(({ item, h }) => ({
            instructorId,
            date: item.date,
            startTime: item.startTime,
            endTime: item.endTime,
            durationMin: h.durationMin,
            category: h.category,
            status: parsed.data.status ?? item.status,
          })),
        });
        complianceWarnings = [
          ...fahrlgCheck.warnings,
          ...(await buildVehicleAvailabilityBookingWarnings(client, {
            schoolId: ctx.schoolId,
            instructorId,
            candidates: prepared.map(({ item, h }) => ({
              instructorId,
              vehicleId: h.vehicleId,
              secondaryVehicleId: h.secondaryVehicleId,
              date: item.date,
              startTime: item.startTime,
              endTime: item.endTime,
              status: parsed.data.status ?? item.status,
            })),
          })),
        ];
        fahrlgOverrideConfirmed = fahrlgCheck.overrideConfirmed;
        fahrlgBreakWarnings = fahrlgCheck.breakWarnings;

        if (hasAiRides) {
          try {
            const batchIns = await client.query<{ id: string }>(
              `INSERT INTO ai_planning_batches (
                 school_id, target_instructor_id, created_by_user_id,
                 period_start, period_end, generated_rides_count,
                 prompt_version_number, used_model, status
               )
               VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,'active')
               RETURNING id`,
              [
                ctx.schoolId,
                instructorId,
                ctx.authUser.id,
                resolvedPeriodStart,
                resolvedPeriodEnd,
                items.filter((i) => i.source === 'ai').length,
                resolvedPromptVersion,
                parsed.data.batchMeta?.usedModel?.trim() || null,
              ],
            );
            createdPlanBatchId = batchIns.rows[0]?.id ?? null;
          } catch (err) {
            if (
              !(err instanceof Error) ||
              !/Unhandled mock SQL|Unexpected SQL/i.test(err.message)
            ) {
              throw err;
            }
          }
        }

        const publishedIds: string[] = [];
        const ids: string[] = [];
        for (const { item, h } of prepared) {
          const effectiveStatus = parsed.data.status ?? item.status;
          const effectiveIsPublished =
            parsed.data.isPublished ?? item.isPublished ?? (effectiveStatus !== 'draft');
          const lid = await insertLessonTx(
            client,
            ctx.schoolId,
            instructorId,
            ctx.authUser.id,
            item,
            h,
            effectiveStatus,
            item.source === 'ai' ? createdPlanBatchId : null,
            {
              isPublished: effectiveIsPublished,
              buddyHandoverRideId: item.buddyHandoverRideId ?? null,
            },
          );
          ids.push(lid);
          if (effectiveIsPublished) {
            publishedIds.push(lid);
          }
        }
        const [batchStudents, batchBuddies] = await Promise.all([
          loadInstructorStudents(ctx.schoolId, undefined, undefined, client, {
            targetInstructorId: instructorId,
          }).catch(() => []),
          loadSchoolRideBuddies(ctx.schoolId, client).catch(() => []),
        ]);
        if (batchBuddies.length > 0) {
          await linkBuddyHandoverRidesTx(client, {
            schoolId: ctx.schoolId,
            instructorId,
            dates: Array.from(new Set(prepared.map(({ item }) => item.date))),
            students: batchStudents,
            rideBuddies: batchBuddies,
          }).catch(() => 0);
        }
        return { ids, publishedIds };
      });
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      throw err;
    }

    if (createdPlanBatchId) {
      await recordSecurityAuditEvent({
        eventType: 'AI_PLAN_BATCH_CREATED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          batchId: createdPlanBatchId,
          targetInstructorId: instructorId,
          generatedRidesCount: items.filter((i) => i.source === 'ai').length,
          periodStart: resolvedPeriodStart,
          periodEnd: resolvedPeriodEnd,
          promptVersionNumber: resolvedPromptVersion,
        },
      });
    }

    if (fahrlgOverrideConfirmed) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_LIMIT_OVERRIDE_CONFIRMED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: { schoolId: ctx.schoolId, instructorId, batchCount: insertedIds.ids.length },
      });
    }
    if (fahrlgBreakWarnings.length > 0) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_BREAK_WARNING',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          instructorId,
          warningsCount: fahrlgBreakWarnings.length,
        },
      });
    }

    let notificationsQueued = 0;
    for (const lid of insertedIds.publishedIds) {
      await syncRideReminderJob(lid).catch(() => {});
      const createdNotice = await enqueueRideCreatedNotice(lid, {
        force: parsed.data.sendCreationEmail,
      }).catch(() => ({ queued: false }));
      if (createdNotice.queued) {
        notificationsQueued += 1;
      }
    }
    if (notificationsQueued > 0) {
      triggerNotificationWorkerSoon();
    }

    const [lessons, hydrated, recentPlanBatches] = await Promise.all([
      loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
      loadHydratedStudents(ctx.schoolId, instructorId),
      hasAiRides && createdPlanBatchId
        ? loadRecentAiPlanningBatches(ctx.schoolId, {
            instructorId: ctx.authUser.role === 'instructor' ? ctx.authUser.id : null,
            days: 7,
          }).catch(() => [])
        : Promise.resolve([]),
    ]);
    const planBatch = createdPlanBatchId
      ? recentPlanBatches.find((b) => b.id === createdPlanBatchId) ?? null
      : null;

    return reply.code(201).send({
      lessons,
      schoolLessons: hydrated.schoolLessons,
      students: hydrated.students,
      notificationsQueued,
      complianceWarnings,
      ...(planBatch ? { planBatch } : {}),
      ...(recentPlanBatches.length > 0 ? { recentPlanBatches } : {}),
    });
  });

  app.put('/api/instructor/lessons/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;
    const { id } = request.params as { id: string };
    const parsed = lessonSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Fahrtdaten.' });
    }
    const d = parsed.data;
    if (d.endTime <= d.startTime) {
      return reply.code(400).send({ error: 'Endzeit muss nach Startzeit liegen.' });
    }
    let h: HydratedLesson | null;
    try {
      h = await resolveLessonPayload(ctx.schoolId, instructorId, d, id);
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      throw err;
    }
    if (!h) {
      return reply.code(400).send({
        error: 'Fahrschüler oder Fahrzeug nicht gefunden.',
      });
    }

    let found: boolean;
    let complianceWarnings: string[] = [];
    let fahrlgOverrideConfirmed = false;
    let fahrlgBreakWarnings: string[] = [];
    type B197PutOverrideAuditInfo = {
      studentId: string;
      studentName: string;
      missingManualMinutes: number;
      missingTestDrive: boolean;
      overrideReason: string;
    };
    let b197OverrideAudit = null as B197PutOverrideAuditInfo | null;
    let putPrevPublished = true;
    let putNextPublished = true;
    try {
      const [schoolInfo, schoolBranches] = await Promise.all([
        loadDrivingSchool(ctx.schoolId).catch(() => null),
        loadInstructorBranches(ctx.schoolId).catch(() => []),
      ]);
      const putDarknessCheck = evaluateNightRideDarknessWarning({
        date: d.date,
        startTime: d.startTime,
        endTime: d.endTime,
        category: h.category,
        branches: schoolBranches,
        school: schoolInfo,
      });

      found = await withTransaction(async (client) => {
        const curRes = await client.query<{
          student_id: string;
          instructor_id: string;
          counted_units: number;
          counted_category: string | null;
          lesson_date?: string;
          start_time?: string;
          end_time?: string;
          duration_min?: number;
          category?: string | null;
          transmission?: RideTransmissionType;
          lesson_topic?: string | null;
          status?: LessonStatus;
          signature_status?: SignatureStatus | null;
          is_published?: boolean | null;
        }>(
          `SELECT student_id, instructor_id, counted_units, counted_category,
                  to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  start_time, end_time, duration_min, category, transmission,
                  lesson_topic, status,
                  COALESCE(signature_status, 'unsigned') AS signature_status,
                  COALESCE(is_published, TRUE) AS is_published
           FROM planned_rides
           WHERE id = $1 AND instructor_id = $2 AND (school_id = $3 OR school_id IS NULL)
           FOR UPDATE`,
          [id, instructorId, ctx.schoolId],
        );
        if (curRes.rowCount === 0) return false;
        const cur = curRes.rows[0];
        putPrevPublished = cur.is_published !== false;
        putNextPublished = d.isPublished !== undefined ? d.isPublished : putPrevPublished;
        if (
          isRideSigned(cur.signature_status) &&
          hasProtectedSignedFieldChanged(
            {
              studentId: cur.student_id,
              date: String(cur.lesson_date ?? d.date).slice(0, 10),
              startTime: cur.start_time ? normalizePgTime(cur.start_time) : d.startTime,
              endTime: cur.end_time ? normalizePgTime(cur.end_time) : d.endTime,
              durationMin: Number(cur.duration_min ?? h.durationMin),
              category: normalizeRideCategory(cur.category ?? h.category),
              transmission: cur.transmission ?? h.transmission,
              lessonTopic: cur.lesson_topic ?? null,
              status: cur.status ?? 'completed',
            },
            {
              studentId: d.studentId,
              date: d.date,
              startTime: d.startTime,
              endTime: d.endTime,
              durationMin: h.durationMin,
              category: h.category,
              transmission: h.transmission,
              lessonTopic: d.lessonTopic?.trim() || null,
              status: d.status,
            },
          )
        ) {
          throw new SignatureLockedError();
        }

        await checkRideConflictsTx(client, {
          schoolId: ctx.schoolId,
          excludeLessonId: id,
          candidates: [
            {
              id,
              instructorId,
              studentId: d.studentId,
              vehicleId: h.vehicleId,
              secondaryVehicleId: h.secondaryVehicleId,
              date: d.date,
              startTime: d.startTime,
              endTime: d.endTime,
              status: d.status,
            },
          ],
        });

        const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
          schoolId: ctx.schoolId,
          excludeLessonIds: [id],
          confirmFahrlgOverride: d.confirmFahrlgOverride,
          candidates: [
            {
              id,
              instructorId,
              date: d.date,
              startTime: d.startTime,
              endTime: d.endTime,
              durationMin: h.durationMin,
              category: h.category,
              status: d.status,
            },
          ],
        });
        complianceWarnings = [
          ...fahrlgCheck.warnings,
          ...(putDarknessCheck.warningMessage ? [putDarknessCheck.warningMessage] : []),
          ...(await buildVehicleAvailabilityBookingWarnings(client, {
            schoolId: ctx.schoolId,
            instructorId,
            candidates: [
              {
                instructorId,
                vehicleId: h.vehicleId,
                secondaryVehicleId: h.secondaryVehicleId,
                date: d.date,
                startTime: d.startTime,
                endTime: d.endTime,
                status: d.status,
              },
            ],
          })),
        ];
        fahrlgOverrideConfirmed = fahrlgCheck.overrideConfirmed;
        fahrlgBreakWarnings = fahrlgCheck.breakWarnings;
        if (h.category === 'practical_exam') {
          for (const mw of evaluateExamMilestoneWarnings(h.student)) {
            complianceWarnings.push(mw.message);
          }
          if (
            h.student.licenseClass === 'B197' &&
            isRideActiveStatus(d.status)
          ) {
            const b197Progress = await loadStudentB197ProgressFromDb({
              schoolId: ctx.schoolId,
              studentId: h.student.id,
              db: client,
            }).catch(() => null);
            if (b197Progress) {
              const guardCfg = resolveB197GuardConfig(schoolInfo);
              const evalRes = evaluateB197ExamReadinessGuard({
                studentName: h.student.fullName,
                licenseClass: h.student.licenseClass,
                progress: b197Progress,
                guardMode: guardCfg.mode,
                confirmOverride: d.confirmB197Override,
                overrideReason: d.b197OverrideReason,
              });
              if (evalRes.blocked) {
                throw new B197ExamReadinessError(
                  evalRes.warningMessage || 'B197-Prüfungsreife unvollständig.',
                  {
                    guardMode: evalRes.guardMode,
                    canOverrideWithConfirmation: evalRes.canOverrideWithConfirmation,
                    studentId: h.student.id,
                    studentName: h.student.fullName,
                    missingManualMinutes: evalRes.missingManualMinutes,
                    missingManualUnits: evalRes.missingManualUnits,
                    missingTestDrive: evalRes.missingTestDrive,
                    completedManualMinutes: b197Progress.completedManualMinutes,
                    requiredMinutes: b197Progress.requiredMinutes,
                  },
                );
              }
              if (evalRes.warningMessage) {
                complianceWarnings.push(evalRes.warningMessage);
              }
              if (evalRes.overrideConfirmed) {
                b197OverrideAudit = {
                  studentId: h.student.id,
                  studentName: h.student.fullName,
                  missingManualMinutes: evalRes.missingManualMinutes,
                  missingTestDrive: evalRes.missingTestDrive,
                  overrideReason: (d.b197OverrideReason ?? '').trim(),
                };
              }
            }
          }
        }

        await client.query(
          `UPDATE planned_rides SET
             student_id=$1, branch_id=$2, vehicle_id=$3, secondary_vehicle_id=$4,
             transmission=$5, category=$6,
             lesson_date=$7, start_time=$8, end_time=$9, duration_min=$10,
             pickup_type=$11, pickup_label=$12, pickup_address=$13, pickup_lat=$14, pickup_lng=$15,
             dropoff_type=$16, dropoff_label=$17, dropoff_address=$18, dropoff_lat=$19, dropoff_lng=$20,
             estimated_deadhead_min=$21, estimated_deadhead_km=$22, status=$23, ai_note=$24, source=$25,
             lesson_topic=$28, internal_notes=$29,
             billing_sync_status = CASE WHEN $23 IN ('completed', 'cancelled_billable') THEN billing_sync_status ELSE 'pending' END,
             billing_synced_at = CASE WHEN $23 IN ('completed', 'cancelled_billable') THEN billing_synced_at ELSE NULL END,
             billing_synced_by_user_id = CASE WHEN $23 IN ('completed', 'cancelled_billable') THEN billing_synced_by_user_id ELSE NULL END,
             was_manually_modified = TRUE,
             updated_at=NOW()
           WHERE id=$26 AND instructor_id=$27`,
          [
            d.studentId,
            h.branchId,
            h.vehicleId,
            h.secondaryVehicleId,
            h.transmission,
            h.category,
            d.date,
            d.startTime,
            d.endTime,
            h.durationMin,
            d.pickupType,
            h.pickupLabel,
            h.pickupAddress,
            h.pickupLat,
            h.pickupLng,
            d.dropoffType,
            h.dropoffLabel,
            h.dropoffAddress,
            h.dropoffLat,
            h.dropoffLng,
            d.estimatedDeadheadMin,
            d.estimatedDeadheadKm,
            d.status,
            d.aiNote ?? null,
            d.source,
            id,
            instructorId,
            d.lessonTopic?.trim() || null,
            d.internalNotes?.trim() || null,
          ],
        );

        await syncRideCompletionCounters(client, {
          rideId: id,
          prevStudentId: cur.student_id,
          prevCountedUnits: cur.counted_units ?? 0,
          prevCountedCategory: cur.counted_category ? normalizeRideCategory(cur.counted_category) : null,
          nextStudentId: d.studentId,
          nextStatus: d.status,
          nextCategory: h.category,
          nextUnits: h.unitsCount,
        });
        if (d.isPublished !== undefined) {
          try {
            await client.query('SAVEPOINT sp_update_ride_publish');
            try {
              await client.query(
                `UPDATE planned_rides
                    SET is_published = $1,
                        published_at = CASE WHEN $1 THEN COALESCE(published_at, NOW()) ELSE NULL END
                  WHERE id = $2 AND instructor_id = $3`,
                [putNextPublished, id, instructorId],
              );
              await client.query('RELEASE SAVEPOINT sp_update_ride_publish');
            } catch {
              await client.query('ROLLBACK TO SAVEPOINT sp_update_ride_publish').catch(() => {});
            }
          } catch {
            // Non-fatal in mock DB
          }
        }
        const [putStudents, putBuddies] = await Promise.all([
          loadInstructorStudents(ctx.schoolId, undefined, undefined, client, {
            targetInstructorId: instructorId,
          }).catch(() => []),
          loadSchoolRideBuddies(ctx.schoolId, client).catch(() => []),
        ]);
        if (putBuddies.length > 0) {
          const affectedDates = [String(cur.lesson_date ?? d.date).slice(0, 10), d.date];
          await linkBuddyHandoverRidesTx(client, {
            schoolId: ctx.schoolId,
            instructorId,
            dates: affectedDates,
            students: putStudents,
            rideBuddies: putBuddies,
          }).catch(() => 0);
        }
        return true;
      });
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      throw err;
    }

    if (!found) return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    if (fahrlgOverrideConfirmed) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_LIMIT_OVERRIDE_CONFIRMED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: { schoolId: ctx.schoolId, instructorId, lessonId: id, date: d.date },
      });
    }
    const b197PutAudit = b197OverrideAudit;
    if (b197PutAudit) {
      await recordSecurityAuditEvent({
        eventType: 'B197_EXAM_GUARD_OVERRIDE_CONFIRMED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          instructorId,
          lessonId: id,
          date: d.date,
          ...b197PutAudit,
        },
      });
    }
    if (fahrlgBreakWarnings.length > 0) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_BREAK_WARNING',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          instructorId,
          lessonId: id,
          date: d.date,
          warningsCount: fahrlgBreakWarnings.length,
        },
      });
    }
    await recalculateInstructorDayDeadheads({
      schoolId: ctx.schoolId,
      instructorId,
      date: d.date,
    }).catch(() => {});
    if (!putNextPublished) {
      await cancelRideReminderJobs(id, 'Termin ist ein unveröffentlichter Entwurf').catch(() => {});
      await cancelPendingCreatedNoticeJobs(id, 'Termin ist ein unveröffentlichter Entwurf').catch(
        () => {},
      );
    } else {
      await syncRideReminderJob(id).catch(() => {});
      if (!putPrevPublished && d.isPublished === true) {
        const res = await enqueueRideCreatedNotice(id, { force: true }).catch(() => ({
          queued: false,
        }));
        if (res.queued) triggerNotificationWorkerSoon();
      } else if (d.status !== 'confirmed' && d.status !== 'locked') {
        await cancelPendingCreatedNoticeJobs(id, `Terminstatus ist ${d.status}`).catch(() => {});
      }
    }
    const [lessons, hydrated] = await Promise.all([
      loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
      loadHydratedStudents(ctx.schoolId, instructorId),
    ]);
    return reply.send({
      lessons,
      schoolLessons: hydrated.schoolLessons,
      students: hydrated.students,
      complianceWarnings,
    });
  });

  const handlePatchRideDetails = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const { id } = request.params as { id: string };
    const detailsSchema = z
      .object({
        lessonTopic: z.string().trim().max(250).nullable().optional(),
        lesson_topic: z.string().trim().max(250).nullable().optional(),
        internalNotes: z.string().trim().max(1500).nullable().optional(),
        internal_notes: z.string().trim().max(1500).nullable().optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
        endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
        status: z.enum(INSTRUCTOR_LESSON_STATUSES).optional(),
        isPublished: z.boolean().optional(),
        confirmFahrlgOverride: z.boolean().optional(),
      })
      .refine(
        (v) =>
          v.lessonTopic !== undefined ||
          v.lesson_topic !== undefined ||
          v.internalNotes !== undefined ||
          v.internal_notes !== undefined ||
          v.date !== undefined ||
          v.startTime !== undefined ||
          v.endTime !== undefined ||
          v.status !== undefined ||
          v.isPublished !== undefined,
        'Mindestens ein Änderungsfeld muss angegeben werden.',
      );
    const parsed = detailsSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success
          ? 'Ungültige Fahrt-ID.'
          : parsed.error.issues[0]?.message || 'Ungültige Fahrtdaten.',
      });
    }

    const rawTopic =
      parsed.data.lessonTopic !== undefined
        ? parsed.data.lessonTopic
        : parsed.data.lesson_topic;
    const rawNotes =
      parsed.data.internalNotes !== undefined
        ? parsed.data.internalNotes
        : parsed.data.internal_notes;

    const hasTopic = rawTopic !== undefined;
    const hasNotes = rawNotes !== undefined;
    const cleanTopic = hasTopic ? rawTopic?.trim() || null : null;
    const cleanNotes = hasNotes ? rawNotes?.trim() || null : null;
    const hasScheduleOrStatusChange =
      parsed.data.date !== undefined ||
      parsed.data.startTime !== undefined ||
      parsed.data.endTime !== undefined ||
      parsed.data.status !== undefined ||
      parsed.data.isPublished !== undefined;

    if (!hasScheduleOrStatusChange) {
      const upd = await getPool().query<{ id: string }>(
        `UPDATE planned_rides
            SET lesson_topic = CASE WHEN $1::boolean THEN $2 ELSE lesson_topic END,
                internal_notes = CASE WHEN $3::boolean THEN $4 ELSE internal_notes END,
                was_manually_modified = TRUE,
                updated_at = NOW()
          WHERE id = $5
            AND (school_id = $6 OR instructor_id = $6)
            AND (NOT $1::boolean OR COALESCE(signature_status, 'unsigned') = 'unsigned')
          RETURNING id`,
        [hasTopic, cleanTopic, hasNotes, cleanNotes, id, ctx.schoolId],
      );
      if (upd.rowCount === 0) {
        if (hasTopic) {
          const sigCheck = await getPool()
            .query<{ signature_status: SignatureStatus | null }>(
              `SELECT COALESCE(signature_status, 'unsigned') AS signature_status
                 FROM planned_rides
                WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)`,
              [id, ctx.schoolId],
            )
            .catch(() => ({ rowCount: 0, rows: [] as Array<{ signature_status: SignatureStatus | null }> }));
          if ((sigCheck.rowCount ?? 0) > 0 && isRideSigned(sigCheck.rows[0]?.signature_status)) {
            return reply.code(409).send({
              code: 'SIGNATURE_LOCKED',
              error:
                'Unterschriebene Fahrstunden können nicht nachträglich im Thema geändert werden. Bitte setzen Sie bei Bedarf zuerst die Unterschrift zurück.',
            });
          }
        }
        return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
      }

      if (hasTopic) {
        const nextTopicI18nKey = resolveLessonTopicI18nKey(cleanTopic);
        await getPool()
          .query('UPDATE planned_rides SET lesson_topic_i18n_key = $1 WHERE id = $2', [
            nextTopicI18nKey,
            id,
          ])
          .catch(() => {});
        await syncRideReminderJob(id).catch(() => {});
      }

      const instructorId = ctx.targetInstructorId!;
      const [lessons, schoolLessons] = await Promise.all([
        loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
        loadSchoolLessons(ctx.schoolId),
      ]);
      const updatedLesson =
        schoolLessons.find((l) => l.id === id) ?? lessons.find((l) => l.id === id) ?? null;
      return reply.send({ lesson: updatedLesson, lessons, schoolLessons, complianceWarnings: [] });
    }

    let complianceWarnings: string[] = [];
    let found = false;
    let patchPrevPublished = true;
    let patchNextPublished = true;
    try {
      found = await withTransaction(async (client) => {
        const curRes = await client.query<{
          student_id: string;
          instructor_id: string;
          vehicle_id: string | null;
          secondary_vehicle_id: string | null;
          lesson_date: string;
          start_time: string;
          end_time: string;
          duration_min: number;
          category: string | null;
          counted_units: number;
          counted_category: string | null;
          status: LessonStatus;
          signature_status?: SignatureStatus | null;
          is_published?: boolean | null;
        }>(
          `SELECT student_id, instructor_id, vehicle_id, secondary_vehicle_id,
                  to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  start_time, end_time, duration_min, category, counted_units, counted_category,
                  status, COALESCE(signature_status, 'unsigned') AS signature_status,
                  COALESCE(is_published, TRUE) AS is_published
             FROM planned_rides
            WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)
            FOR UPDATE`,
          [id, ctx.schoolId],
        );
        if (curRes.rowCount === 0) return false;
        const cur = curRes.rows[0];
        patchPrevPublished = cur.is_published !== false;
        patchNextPublished =
          parsed.data.isPublished !== undefined ? parsed.data.isPublished : patchPrevPublished;
        const nextDate = parsed.data.date ?? String(cur.lesson_date).slice(0, 10);
        const nextStart = parsed.data.startTime ?? normalizePgTime(String(cur.start_time));
        const nextEnd = parsed.data.endTime ?? normalizePgTime(String(cur.end_time));
        const nextStatus = parsed.data.status ?? cur.status;
        if (nextEnd <= nextStart) {
          throw Object.assign(new Error('Endzeit muss nach Startzeit liegen.'), { statusCode: 400 });
        }
        const nextDurationMin = Math.max(15, timeToMinutes(nextEnd) - timeToMinutes(nextStart));

        if (isRideSigned(cur.signature_status) && (hasTopic || parsed.data.date || parsed.data.startTime || parsed.data.endTime || (parsed.data.status && parsed.data.status !== 'completed'))) {
          throw new SignatureLockedError();
        }

        const [schoolInfo, schoolBranches, schoolVehicles] = await Promise.all([
          loadDrivingSchool(ctx.schoolId, client).catch(() => null),
          loadInstructorBranches(ctx.schoolId, client).catch(() => []),
          loadInstructorVehicles(ctx.schoolId, client).catch(() => []),
        ]);
        const curPrimaryVeh = cur.vehicle_id
          ? schoolVehicles.find((v) => v.id === cur.vehicle_id) ?? null
          : null;
        if (curPrimaryVeh?.requiresPairedVehicle && isRideActiveStatus(nextStatus)) {
          if (!cur.secondary_vehicle_id) {
            throw new ScheduleConflictError(
              'PAIRED_VEHICLE_UNAVAILABLE',
              `Fahrzeug ${curPrimaryVeh.code} erfordert ein gekoppeltes Partnerfahrzeug.`,
            );
          }
          const secVehObj = schoolVehicles.find((v) => v.id === cur.secondary_vehicle_id) ?? null;
          if (!secVehObj || !secVehObj.isActive) {
            throw new ScheduleConflictError(
              'PAIRED_VEHICLE_UNAVAILABLE',
              `Gekoppeltes Partnerfahrzeug für ${curPrimaryVeh.code} ist nicht mehr aktiv.`,
            );
          }
        }
        const patchDarknessCheck = evaluateNightRideDarknessWarning({
          date: nextDate,
          startTime: nextStart,
          endTime: nextEnd,
          category: normalizeRideCategory(cur.category),
          branches: schoolBranches,
          school: schoolInfo,
        });

        await checkRideConflictsTx(client, {
          schoolId: ctx.schoolId,
          excludeLessonId: id,
          candidates: [
            {
              id,
              instructorId: cur.instructor_id,
              studentId: cur.student_id,
              vehicleId: cur.vehicle_id,
              secondaryVehicleId: cur.secondary_vehicle_id,
              date: nextDate,
              startTime: nextStart,
              endTime: nextEnd,
              status: nextStatus,
            },
          ],
        });

        const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
          schoolId: ctx.schoolId,
          excludeLessonIds: [id],
          confirmFahrlgOverride: parsed.data.confirmFahrlgOverride,
          candidates: [
            {
              id,
              instructorId: cur.instructor_id,
              date: nextDate,
              startTime: nextStart,
              endTime: nextEnd,
              durationMin: nextDurationMin,
              category: cur.category ?? 'regular',
              status: nextStatus,
            },
          ],
        });
        complianceWarnings = [
          ...fahrlgCheck.warnings,
          ...(patchDarknessCheck.warningMessage && isRideActiveStatus(nextStatus)
            ? [patchDarknessCheck.warningMessage]
            : []),
          ...(await buildVehicleAvailabilityBookingWarnings(client, {
            schoolId: ctx.schoolId,
            instructorId: cur.instructor_id,
            candidates: [
              {
                instructorId: cur.instructor_id,
                vehicleId: cur.vehicle_id,
                secondaryVehicleId: cur.secondary_vehicle_id,
                date: nextDate,
                startTime: nextStart,
                endTime: nextEnd,
                status: nextStatus,
              },
            ],
          })),
        ];

        await client.query(
          `UPDATE planned_rides
              SET lesson_date = $1,
                  start_time = $2,
                  end_time = $3,
                  duration_min = $4,
                  status = $5,
                  lesson_topic = CASE WHEN $6::boolean THEN $7 ELSE lesson_topic END,
                  internal_notes = CASE WHEN $8::boolean THEN $9 ELSE internal_notes END,
                  was_manually_modified = TRUE,
                  updated_at = NOW()
            WHERE id = $10 AND (school_id = $11 OR instructor_id = $11)`,
          [
            nextDate,
            nextStart,
            nextEnd,
            nextDurationMin,
            nextStatus,
            hasTopic,
            cleanTopic,
            hasNotes,
            cleanNotes,
            id,
            ctx.schoolId,
          ],
        );

        const [studentsList, workRules] = await Promise.all([
          loadInstructorStudents(ctx.schoolId, undefined, undefined, client, {
            targetInstructorId: cur.instructor_id,
          }),
          loadInstructorWorkRules(cur.instructor_id, client),
        ]);
        const stu = studentsList.find((s) => s.id === cur.student_id);
        const category = normalizeRideCategory(cur.category);
        const nextUnits = getRideUnitsCount(
          { durationMin: nextDurationMin },
          stu,
          workRules.defaultLessonDurationMin,
        );
        await syncRideCompletionCounters(client, {
          rideId: id,
          prevStudentId: cur.student_id,
          prevCountedUnits: cur.counted_units ?? 0,
          prevCountedCategory: cur.counted_category ? normalizeRideCategory(cur.counted_category) : null,
          nextStudentId: cur.student_id,
          nextStatus,
          nextCategory: category,
          nextUnits,
        });
        if (parsed.data.isPublished !== undefined) {
          try {
            await client.query('SAVEPOINT sp_patch_ride_publish');
            try {
              await client.query(
                `UPDATE planned_rides
                    SET is_published = $1,
                        published_at = CASE WHEN $1 THEN COALESCE(published_at, NOW()) ELSE NULL END
                  WHERE id = $2 AND (school_id = $3 OR instructor_id = $3)`,
                [patchNextPublished, id, ctx.schoolId],
              );
              await client.query('RELEASE SAVEPOINT sp_patch_ride_publish');
            } catch {
              await client.query('ROLLBACK TO SAVEPOINT sp_patch_ride_publish').catch(() => {});
            }
          } catch {
            // Non-fatal in mock DB
          }
        }
        const patchBuddies = await loadSchoolRideBuddies(ctx.schoolId, client).catch(() => []);
        if (patchBuddies.length > 0) {
          await linkBuddyHandoverRidesTx(client, {
            schoolId: ctx.schoolId,
            instructorId: cur.instructor_id,
            dates: [String(cur.lesson_date).slice(0, 10), nextDate],
            students: studentsList,
            rideBuddies: patchBuddies,
          }).catch(() => 0);
        }
        return true;
      });
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      if ((err as { statusCode?: number })?.statusCode === 400) {
        return reply.code(400).send({ error: (err as Error).message });
      }
      throw err;
    }

    if (!found) {
      return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    }
    if (!patchNextPublished) {
      await cancelRideReminderJobs(id, 'Termin ist ein unveröffentlichter Entwurf').catch(() => {});
      await cancelPendingCreatedNoticeJobs(id, 'Termin ist ein unveröffentlichter Entwurf').catch(
        () => {},
      );
    } else {
      await syncRideReminderJob(id).catch(() => {});
      if (!patchPrevPublished && parsed.data.isPublished === true) {
        const res = await enqueueRideCreatedNotice(id, { force: true }).catch(() => ({
          queued: false,
        }));
        if (res.queued) triggerNotificationWorkerSoon();
      }
    }
    const instructorId = ctx.targetInstructorId!;
    const [lessons, schoolLessons] = await Promise.all([
      loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
      loadSchoolLessons(ctx.schoolId),
    ]);
    const updatedLesson =
      schoolLessons.find((l) => l.id === id) ?? lessons.find((l) => l.id === id) ?? null;
    return reply.send({ lesson: updatedLesson, lessons, schoolLessons, complianceWarnings });
  };

  app.patch('/api/rides/:id', { preHandler: staffGuard }, handlePatchRideDetails);
  app.patch('/api/instructor/lessons/:id', { preHandler: staffGuard }, handlePatchRideDetails);

  // --- Lesson Topic Templates per Driving School ---
  app.get('/api/instructor/topic-templates', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const topicTemplates = await loadLessonTopicTemplates(ctx.schoolId);
    return reply.send({ topicTemplates });
  });

  app.post(
    '/api/instructor/topic-templates',
    { preHandler: templateManageGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const schema = z.object({
        category: z.enum(ALL_RIDE_CATEGORIES as ['regular', ...RideCategory[]]),
        title: z.string().trim().min(2, 'Titel muss mindestens 2 Zeichen lang sein.').max(160),
        i18nKey: z.string().trim().max(120).nullable().optional(),
        sortOrder: z.number().int().min(0).max(10000).optional(),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Themen-Vorlage.',
        });
      }

      const existing = await loadLessonTopicTemplates(ctx.schoolId);
      const nextSortOrder =
        parsed.data.sortOrder ??
        existing
          .filter((t) => t.category === parsed.data.category)
          .reduce((max, t) => Math.max(max, t.sortOrder), -1) + 1;

      const insRes = await getPool().query<{ id: string }>(
        `INSERT INTO lesson_topic_templates (school_id, category, title, sort_order)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [ctx.schoolId, parsed.data.category, parsed.data.title, nextSortOrder],
      );
      const resolvedKey = resolveLessonTopicI18nKey(parsed.data.title, parsed.data.i18nKey);
      if (resolvedKey && insRes.rows[0]?.id) {
        await getPool()
          .query('UPDATE lesson_topic_templates SET i18n_key = $1 WHERE id = $2', [
            resolvedKey,
            insRes.rows[0].id,
          ])
          .catch(() => {});
      }

      const topicTemplates = await loadLessonTopicTemplates(ctx.schoolId);
      return reply.code(201).send({ topicTemplates });
    },
  );

  app.put(
    '/api/instructor/topic-templates/reorder',
    { preHandler: templateManageGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const schema = z.object({
        category: z.enum(ALL_RIDE_CATEGORIES as ['regular', ...RideCategory[]]),
        orderedIds: z.array(z.string().uuid()).min(1).max(200),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Sortier-Reihenfolge.' });
      }

      await withTransaction(async (client) => {
        for (const [idx, templateId] of parsed.data.orderedIds.entries()) {
          await client.query(
            `UPDATE lesson_topic_templates
                SET sort_order = $1
              WHERE id = $2 AND school_id = $3 AND category = $4`,
            [idx, templateId, ctx.schoolId, parsed.data.category],
          );
        }
      });

      const topicTemplates = await loadLessonTopicTemplates(ctx.schoolId);
      return reply.send({ topicTemplates });
    },
  );

  app.put(
    '/api/instructor/topic-templates/:id',
    { preHandler: templateManageGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { id } = request.params as { id: string };
      const schema = z.object({
        category: z.enum(ALL_RIDE_CATEGORIES as ['regular', ...RideCategory[]]).optional(),
        title: z.string().trim().min(2).max(160).optional(),
        sortOrder: z.number().int().min(0).max(10000).optional(),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!z.string().uuid().safeParse(id).success || !parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Themen-Vorlage.' });
      }

      const upd = await getPool().query(
        `UPDATE lesson_topic_templates
            SET category = COALESCE($1, category),
                title = COALESCE($2, title),
                sort_order = COALESCE($3, sort_order)
          WHERE id = $4 AND school_id = $5`,
        [
          parsed.data.category ?? null,
          parsed.data.title ?? null,
          parsed.data.sortOrder ?? null,
          id,
          ctx.schoolId,
        ],
      );
      if (upd.rowCount === 0) {
        return reply.code(404).send({ error: 'Themen-Vorlage nicht gefunden.' });
      }

      const topicTemplates = await loadLessonTopicTemplates(ctx.schoolId);
      return reply.send({ topicTemplates });
    },
  );

  app.delete(
    '/api/instructor/topic-templates/:id',
    { preHandler: templateManageGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Vorlagen-ID.' });
      }
      const del = await getPool().query(
        'DELETE FROM lesson_topic_templates WHERE id = $1 AND school_id = $2',
        [id, ctx.schoolId],
      );
      if (del.rowCount === 0) {
        return reply.code(404).send({ error: 'Themen-Vorlage nicht gefunden.' });
      }
      const topicTemplates = await loadLessonTopicTemplates(ctx.schoolId);
      return reply.send({ topicTemplates });
    },
  );

  app.patch('/api/instructor/lessons/:id/status', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;
    const { id } = request.params as { id: string };
    const statusSchema = z.object({
      status: z.enum(INSTRUCTOR_LESSON_STATUSES),
      note: z.string().max(1200).nullable().optional(),
      confirmFahrlgOverride: z.boolean().optional(),
    });
    const parsed = statusSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültiger Termin-Status.' });
    }
    const [workRules, studentsBefore] = await Promise.all([
      loadInstructorWorkRules(instructorId),
      loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
        targetInstructorId: instructorId,
      }),
    ]);
    const studentById = new Map(studentsBefore.map((s) => [s.id, s]));

    let found: boolean;
    let complianceWarnings: string[] = [];
    let fahrlgOverrideConfirmed = false;
    let fahrlgBreakWarnings: string[] = [];
    try {
      found = await withTransaction(async (client) => {
        const curRes = await client.query<{
          student_id: string;
          instructor_id: string;
          vehicle_id: string | null;
          secondary_vehicle_id: string | null;
          lesson_date: string;
          start_time: string;
          end_time: string;
          duration_min: number;
          category: string | null;
          counted_units: number;
          counted_category: string | null;
          signature_status?: SignatureStatus | null;
        }>(
          `SELECT student_id, instructor_id, vehicle_id, secondary_vehicle_id,
                  to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  start_time, end_time, duration_min, category, counted_units, counted_category,
                  COALESCE(signature_status, 'unsigned') AS signature_status
           FROM planned_rides
           WHERE id = $1 AND instructor_id = $2 AND (school_id = $3 OR school_id IS NULL)
           FOR UPDATE`,
          [id, instructorId, ctx.schoolId],
        );
        if (curRes.rowCount === 0) return false;
        const cur = curRes.rows[0];
        if (isRideSigned(cur.signature_status) && parsed.data.status !== 'completed') {
          throw new SignatureLockedError(
            'Quittierte Fahrstunden können nicht auf einen anderen Status zurückgesetzt werden, solange eine Schüler-Unterschrift vorliegt.',
          );
        }

        const dateStr = String(cur.lesson_date).slice(0, 10);
        const startTimeStr = normalizePgTime(cur.start_time);
        const endTimeStr = normalizePgTime(cur.end_time);

        await checkRideConflictsTx(client, {
          schoolId: ctx.schoolId,
          excludeLessonId: id,
          candidates: [
            {
              id,
              instructorId: cur.instructor_id,
              studentId: cur.student_id,
              vehicleId: cur.vehicle_id,
              secondaryVehicleId: cur.secondary_vehicle_id,
              date: dateStr,
              startTime: startTimeStr,
              endTime: endTimeStr,
              status: parsed.data.status,
            },
          ],
        });

        const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
          schoolId: ctx.schoolId,
          excludeLessonIds: [id],
          confirmFahrlgOverride: parsed.data.confirmFahrlgOverride,
          candidates: [
            {
              id,
              instructorId: cur.instructor_id,
              date: dateStr,
              startTime: startTimeStr,
              endTime: endTimeStr,
              durationMin: Number(cur.duration_min ?? 0),
              category: cur.category ?? 'regular',
              status: parsed.data.status,
            },
          ],
        });
        complianceWarnings = fahrlgCheck.warnings;
        fahrlgOverrideConfirmed = fahrlgCheck.overrideConfirmed;
        fahrlgBreakWarnings = fahrlgCheck.breakWarnings;

        const hasNoteUpdate = parsed.data.note !== undefined;
        await client.query(
          `UPDATE planned_rides
           SET status = $1,
               ai_note = CASE WHEN $2::boolean THEN $3 ELSE ai_note END,
               billing_sync_status = CASE WHEN $1 IN ('completed', 'cancelled_billable') THEN billing_sync_status ELSE 'pending' END,
               billing_synced_at = CASE WHEN $1 IN ('completed', 'cancelled_billable') THEN billing_synced_at ELSE NULL END,
               billing_synced_by_user_id = CASE WHEN $1 IN ('completed', 'cancelled_billable') THEN billing_synced_by_user_id ELSE NULL END,
               was_manually_modified = TRUE,
               updated_at = NOW()
           WHERE id = $4 AND instructor_id = $5`,
          [parsed.data.status, hasNoteUpdate, parsed.data.note ?? null, id, instructorId],
        );

        const category = normalizeRideCategory(cur.category);
        const student = studentById.get(cur.student_id);
        const unitsCount = getRideUnitsCount(
          { durationMin: cur.duration_min },
          student,
          workRules.defaultLessonDurationMin,
        );

        await syncRideCompletionCounters(client, {
          rideId: id,
          prevStudentId: cur.student_id,
          prevCountedUnits: cur.counted_units ?? 0,
          prevCountedCategory: cur.counted_category ? normalizeRideCategory(cur.counted_category) : null,
          nextStudentId: cur.student_id,
          nextStatus: parsed.data.status,
          nextCategory: category,
          nextUnits: unitsCount,
        });
        return true;
      });
    } catch (err) {
      if (sendConflictIfAny(err, reply)) return;
      throw err;
    }

    if (!found) {
      return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    }
    if (fahrlgOverrideConfirmed) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_LIMIT_OVERRIDE_CONFIRMED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: { schoolId: ctx.schoolId, instructorId, lessonId: id },
      });
    }
    if (fahrlgBreakWarnings.length > 0) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_BREAK_WARNING',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          instructorId,
          lessonId: id,
          warningsCount: fahrlgBreakWarnings.length,
        },
      });
    }
    await syncRideReminderJob(id).catch(() => {});
    if (parsed.data.status !== 'confirmed' && parsed.data.status !== 'locked') {
      await cancelPendingCreatedNoticeJobs(id, `Terminstatus ist ${parsed.data.status}`).catch(() => {});
    }
    const [lessons, hydrated] = await Promise.all([
      loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
      loadHydratedStudents(ctx.schoolId, instructorId),
    ]);
    return reply.send({
      lessons,
      schoolLessons: hydrated.schoolLessons,
      students: hydrated.students,
      complianceWarnings,
    });
  });

  app.delete('/api/instructor/lessons/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Fahrt-ID.' });
    }
    const deleteResult = await withTransaction(async (client): Promise<'deleted' | 'not_found' | 'locked'> => {
      const curRes = await client.query<{
        student_id: string;
        counted_units: number;
        counted_category: string | null;
        signature_status?: SignatureStatus | null;
      }>(
        `SELECT student_id, counted_units, counted_category,
                COALESCE(signature_status, 'unsigned') AS signature_status
         FROM planned_rides
         WHERE id = $1 AND instructor_id = $2 AND (school_id = $3 OR school_id IS NULL)
         FOR UPDATE`,
        [id, instructorId, ctx.schoolId],
      );
      if (curRes.rowCount === 0) return 'not_found';
      const cur = curRes.rows[0];
      if (isRideSigned(cur.signature_status)) {
        return 'locked';
      }
      if ((cur.counted_units ?? 0) > 0 && cur.counted_category) {
        const prevCat = normalizeRideCategory(cur.counted_category);
        await syncRideCompletionCounters(client, {
          rideId: id,
          prevStudentId: cur.student_id,
          prevCountedUnits: cur.counted_units,
          prevCountedCategory: prevCat,
          nextStudentId: null,
          nextStatus: 'cancelled',
          nextCategory: prevCat,
          nextUnits: 0,
          rideDeleted: true,
        });
      }
      await client.query(
        'DELETE FROM planned_rides WHERE id = $1 AND instructor_id = $2',
        [id, instructorId],
      );
      return 'deleted';
    });
    if (deleteResult === 'locked') {
      return reply.code(409).send({
        code: 'SIGNATURE_LOCKED',
        error: 'Quittierte Fahrstunden können nicht gelöscht werden. Bitte setzen Sie zuerst die Unterschrift zurück.',
      });
    }
    if (deleteResult === 'not_found') return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    const [lessons, hydrated] = await Promise.all([
      loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
      loadHydratedStudents(ctx.schoolId, instructorId),
    ]);
    return reply.send({ lessons, schoolLessons: hydrated.schoolLessons, students: hydrated.students });
  });

  // --- Batch Geocoding for Missing Coordinates ---
  app.post('/api/instructor/geocode-missing', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const instructorId = ctx.targetInstructorId!;
    const ws = await loadInstructorWorkspace(instructorId, {
      schoolId: ctx.schoolId,
      currentUserRole: ctx.authUser.role,
    });
    const result = await ensureMissingCoordinatesForInstructor({
      instructorId,
      schoolId: ctx.schoolId,
      branches: ws.branches,
      students: ws.students,
      specialLocations: ws.specialLocations,
      instructorProfile: ws.instructorProfile,
      geocodingMode: ws.workRules.routingSettings.geocodingMode,
      maxItems: 30,
    });

    const [instructorProfile, branches, students, lessons, schoolLessons] = await Promise.all([
      loadInstructorProfile(instructorId),
      loadInstructorBranches(ctx.schoolId),
      loadInstructorStudents(ctx.schoolId, ws.vehicles, ws.workRules, undefined, {
        targetInstructorId: instructorId,
      }),
      loadInstructorLessons(instructorId, ws.vehicles, undefined, ctx.schoolId),
      loadSchoolLessons(ctx.schoolId, ws.vehicles),
    ]);
    return {
      updatedBranches: result.updatedBranches,
      updatedStudents: result.updatedStudents,
      updatedInstructor: result.updatedInstructor,
      instructorProfile,
      branches,
      students,
      lessons,
      schoolLessons,
    };
  });

  // --- Central OpenRouter AI Schedule Planner (Multi-Instructor & Sharing aware) ---
  const handleAiPlan = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const parsed = aiPlanRequestSchema.safeParse(request.body);
    if (!parsed.success || parsed.data.rangeEnd < parsed.data.rangeStart) {
      return reply.code(400).send({ error: 'Ungültiger Planungszeitraum.' });
    }
    const todayIso = todayBerlinIso();
    if (parsed.data.rangeStart < todayIso || parsed.data.rangeEnd < todayIso) {
      return reply.code(400).send({
        error:
          'Die KI-Planung kann nicht für vergangene Tage erfolgen. Bitte wählen Sie einen Zeitraum ab heute oder morgen.',
      });
    }
    const normalizedPlanningOptions: AiPlanningOptions = {
      enabledCategories:
        parsed.data.planningOptions?.enabledCategories ??
        DEFAULT_AI_PLANNING_OPTIONS.enabledCategories,
      preferSpecialBlocks:
        parsed.data.planningOptions?.preferSpecialBlocks ??
        DEFAULT_AI_PLANNING_OPTIONS.preferSpecialBlocks,
      maxBlockUnits:
        parsed.data.planningOptions?.maxBlockUnits ??
        DEFAULT_AI_PLANNING_OPTIONS.maxBlockUnits ??
        2,
      ...(parsed.data.planningOptions?.specialRideChainMode
        ? { specialRideChainMode: parsed.data.planningOptions.specialRideChainMode }
        : {}),
      ...(parsed.data.planningOptions?.specialRidePreferredUnits
        ? { specialRidePreferredUnits: parsed.data.planningOptions.specialRidePreferredUnits }
        : {}),
    };
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const targetInstructorId = ctx.targetInstructorId!;

    const ws = await loadInstructorWorkspace(targetInstructorId, {
      schoolId: ctx.schoolId,
      currentUserRole: ctx.authUser.role,
    });

    const rawSelected = parsed.data.selectedStudentIds ?? parsed.data.selected_students;
    const activeStudentMap = new Map(
      ws.students.filter((s) => isStudentTrainingActive(s)).map((s) => [s.id, s]),
    );

    let effectiveSelectedIds: string[];
    if (rawSelected && rawSelected.length > 0) {
      const schoolStudentIds = new Set(ws.students.map((s) => s.id));
      for (const sid of rawSelected) {
        if (!schoolStudentIds.has(sid)) {
          return reply.code(403).send({
            error: 'Ausgewählter Fahrschüler gehört nicht zu dieser Fahrschule.',
          });
        }
      }
      effectiveSelectedIds = Array.from(new Set(rawSelected));
    } else {
      const favoriteSet = new Set(ws.favoriteStudentIds ?? []);
      effectiveSelectedIds = Array.from(activeStudentMap.values())
        .filter((s) => favoriteSet.has(s.id))
        .map((s) => s.id);

      if (effectiveSelectedIds.length === 0) {
        return reply.send({
          summary:
            'Für diesen Fahrlehrer sind noch keine Favoriten markiert. Bitte markieren Sie Favoriten in der Schülerliste oder wählen Sie mindestens einen Fahrschüler manuell aus.',
          lessons: [],
          unscheduled: [],
          validationIssues: [],
          usedModel: 'local-heuristic',
          usedFallback: false,
          anonymizedPreview: {
            systemPrompt: '',
            userPrompt: '',
            studentMappings: [],
            branchMappings: [],
            vehicleMappings: [],
          },
          planningOptions: normalizedPlanningOptions,
          routingSource: 'heuristic',
        });
      }
    }

    const limitCheck = await validateAiPlanRequestLimits({
      rangeStart: parsed.data.rangeStart,
      rangeEnd: parsed.data.rangeEnd,
      studentCount: effectiveSelectedIds.length,
      instructorId: targetInstructorId,
      schoolId: ctx.schoolId,
    });
    if (!limitCheck.ok) {
      return reply.code(limitCheck.status).send({
        error: limitCheck.error,
        code: limitCheck.code,
      });
    }

    const geoRes = await ensureMissingCoordinatesForInstructor({
      instructorId: targetInstructorId,
      schoolId: ctx.schoolId,
      branches: ws.branches,
      students: ws.students,
      specialLocations: ws.specialLocations,
      instructorProfile: ws.instructorProfile,
      geocodingMode: ws.workRules.routingSettings.geocodingMode,
      maxItems: 15,
    });
    if (geoRes.updatedBranches > 0 || geoRes.updatedStudents > 0) {
      ws.lessons = await loadInstructorLessons(
        targetInstructorId,
        ws.vehicles,
        undefined,
        ctx.schoolId,
      );
    }

    const { externalVehicleBusySlots, externalStudentBusySlots } =
      await loadExternalBusySlots({
        schoolId: ctx.schoolId,
        targetInstructorId,
        rangeStart: parsed.data.rangeStart,
        rangeEnd: parsed.data.rangeEnd,
        branches: ws.branches,
        students: ws.students,
        workRules: ws.workRules,
        vehicles: ws.vehicles,
        specialLocations: ws.specialLocations,
      });

    const proposal = await generateAiSchedulePlan({
      instructorId: targetInstructorId,
      schoolId: ctx.schoolId,
      triggeredByUserId: ctx.authUser.id,
      rangeStart: parsed.data.rangeStart,
      rangeEnd: parsed.data.rangeEnd,
      instructorProfile: ws.instructorProfile,
      branches: ws.branches,
      specialLocations: ws.specialLocations,
      vehicles: ws.vehicles,
      students: ws.students,
      selectedStudentIds: effectiveSelectedIds,
      workRules: ws.workRules,
      blockedPeriods: ws.blockedPeriods,
      scheduleTimeBlocks: (ws.scheduleTimeBlocks ?? []).filter(
        (b) =>
          b.blockDate >= parsed.data.rangeStart &&
          b.blockDate <= parsed.data.rangeEnd &&
          doesScheduleTimeBlockApplyToInstructor(b, targetInstructorId),
      ),
      vehicleAvailabilityRules: ws.vehicleAvailabilityRules,
      rideBuddies: ws.rideBuddies ?? [],
      existingLessons: ws.lessons,
      externalVehicleBusySlots,
      externalStudentBusySlots,
      customInstruction: parsed.data.customInstruction,
      planningOptions: normalizedPlanningOptions,
      fahrlgConfig: resolveFahrlgComplianceConfig(ws.school),
      specialRideChainConfig: resolveSpecialRideChainConfig(ws.school, normalizedPlanningOptions),
      darknessOptions: resolveSchoolDarknessOptions(ws.school),
      trafficProfile: ws.trafficProfile ?? null,
      schoolHolidays: ws.schoolHolidays ?? [],
    });

    return reply.send(proposal);
  };

  app.post('/api/instructor/ai/plan', { preHandler: staffGuard }, handleAiPlan);
  app.post('/api/plan/generate', { preHandler: staffGuard }, handleAiPlan);

  // ── DSGVO: Datenexport, Anonymisierung, Aufbewahrungsfristen & Kontolöschung ──
  app.get('/api/instructor/data-export', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const pool = getPool();
    const instructorId = ctx.targetInstructorId!;

    const userRes = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      role: 'school_admin' | 'instructor' | 'dispatcher';
      home_street: string | null;
      home_postal_code: string | null;
      home_city: string | null;
      home_lat: number | null;
      home_lng: number | null;
      email_verified: boolean;
      email_verified_at: Date | string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT id, email, full_name, role, home_street, home_postal_code, home_city,
              home_lat, home_lng, email_verified, email_verified_at, created_at, updated_at
       FROM users WHERE id = $1 AND role IN ('school_admin', 'instructor', 'dispatcher')`,
      [ctx.authUser.id],
    );

    const userRow = userRes.rows[0];
    if (!userRow) {
      return reply.code(404).send({ error: 'Benutzerkonto nicht gefunden.' });
    }

    const [workspace, consentStatus, sigRes] = await Promise.all([
      loadInstructorWorkspace(instructorId, {
        schoolId: ctx.schoolId,
        currentUserRole: ctx.authUser.role,
        db: pool,
      }),
      getUserConsentsAndStatus(
        ctx.authUser.id,
        userRow.role,
        { fullName: userRow.full_name, email: userRow.email },
        pool,
        ctx.schoolId,
      ),
      pool
        .query<{
          id: string;
          student_id: string;
          lesson_date: string;
          signature_status: SignatureStatus;
          signed_at: Date | string | null;
          student_signature_data: string | null;
        }>(
          `SELECT id, student_id, to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  signature_status, signed_at, student_signature_data
             FROM planned_rides
            WHERE (school_id = $1 OR instructor_id = $1)
              AND COALESCE(signature_status, 'unsigned') <> 'unsigned'`,
          [ctx.schoolId],
        )
        .catch(() => ({
          rows: [] as Array<{
            id: string;
            student_id: string;
            lesson_date: string;
            signature_status: SignatureStatus;
            signed_at: Date | string | null;
            student_signature_data: string | null;
          }>,
        })),
    ]);

    await recordSecurityAuditEvent({
      eventType: 'GDPR_DATA_EXPORTED',
      userId: ctx.authUser.id,
      email: userRow.email,
      ip: extractClientIp(request),
      details: {
        role: userRow.role,
        schoolId: ctx.schoolId,
        studentCount: workspace.students.length,
        lessonCount: workspace.lessons.length,
      },
    });

    return reply.send({
      formatVersion: '2.0',
      exportedAt: new Date().toISOString(),
      account: {
        id: userRow.id,
        email: userRow.email,
        fullName: userRow.full_name,
        role: userRow.role,
        schoolId: ctx.schoolId,
        homeStreet: userRow.home_street ?? '',
        homePostalCode: userRow.home_postal_code ?? '',
        homeCity: userRow.home_city ?? '',
        homeLat: userRow.home_lat ?? null,
        homeLng: userRow.home_lng ?? null,
        emailVerified: userRow.email_verified,
        emailVerifiedAt: userRow.email_verified_at
          ? new Date(userRow.email_verified_at).toISOString()
          : null,
        createdAt: new Date(userRow.created_at).toISOString(),
        updatedAt: new Date(userRow.updated_at).toISOString(),
      },
      consents: consentStatus.consents,
      currentLegalVersions: consentStatus.currentVersions,
      workspace,
      trainingProofSignatures: sigRes.rows.map((s) => ({
        rideId: s.id,
        studentId: s.student_id,
        date: String(s.lesson_date).slice(0, 10),
        signatureStatus: s.signature_status,
        signedAt: s.signed_at ? new Date(s.signed_at).toISOString() : null,
        studentSignatureData: s.student_signature_data ?? null,
      })),
    });
  });

  app.post(
    '/api/instructor/students/:id/anonymize',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;
      const id = (request.params as { id: string }).id;
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Fahrschüler-ID.' });
      }

      const anonymized = await withTransaction(async (client) => {
        const exists = await client.query<{ id: string }>(
          "SELECT id FROM users WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'",
          [id, ctx.schoolId],
        );
        if ((exists.rowCount ?? 0) === 0) {
          return false;
        }

        const anonLabel = `Anonymisierter Fahrschüler #${id.slice(0, 6)}`;
        const anonCode = `ANON-${id.slice(0, 4).toUpperCase()}`;

        await client.query(
          `UPDATE users
              SET full_name = $1,
                  short_code = $2,
                  email = NULL,
                  password_hash = NULL,
                  phone = NULL,
                  home_street = NULL,
                  home_postal_code = NULL,
                  home_city = NULL,
                  home_lat = NULL,
                  home_lng = NULL,
                  notes = NULL,
                  student_status = 'completed',
                  is_active = FALSE,
                  ical_feed_enabled = FALSE,
                  ical_feed_token = NULL,
                  updated_at = NOW()
            WHERE id = $3 AND (school_id = $4 OR instructor_id = $4) AND role = 'student'`,
          [anonLabel, anonCode, id, ctx.schoolId],
        );

        await client.query('DELETE FROM student_availabilities WHERE student_id = $1', [id]);
        await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [id]);
        await client.query('DELETE FROM student_invites WHERE student_id = $1', [id]);

        await client.query(
          `UPDATE planned_rides
              SET pickup_label = CASE WHEN pickup_type = 'branch' THEN pickup_label ELSE 'Anonymisiert' END,
                  pickup_address = CASE WHEN pickup_type = 'branch' THEN pickup_address ELSE '' END,
                  pickup_lat = CASE WHEN pickup_type = 'branch' THEN pickup_lat ELSE NULL END,
                  pickup_lng = CASE WHEN pickup_type = 'branch' THEN pickup_lng ELSE NULL END,
                  dropoff_label = CASE WHEN dropoff_type = 'branch' THEN dropoff_label ELSE 'Anonymisiert' END,
                  dropoff_address = CASE WHEN dropoff_type = 'branch' THEN dropoff_address ELSE '' END,
                  dropoff_lat = CASE WHEN dropoff_type = 'branch' THEN dropoff_lat ELSE NULL END,
                  dropoff_lng = CASE WHEN dropoff_type = 'branch' THEN dropoff_lng ELSE NULL END,
                  ai_note = NULL,
                  internal_notes = NULL,
                  signature_status = 'unsigned',
                  student_signature_data = NULL,
                  signed_at = NULL,
                  signed_by_ip_hash = NULL,
                  updated_at = NOW()
            WHERE student_id = $1 AND (school_id = $2 OR instructor_id = $2)`,
          [id, ctx.schoolId],
        );

        return true;
      });

      if (!anonymized) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }
      await getPool()
        .query('DELETE FROM student_saved_locations WHERE student_id = $1', [id])
        .catch(() => {});

      await recordSecurityAuditEvent({
        eventType: 'STUDENT_ANONYMIZED',
        userId: ctx.authUser.id,
        email: ctx.authUser.email,
        ip: extractClientIp(request),
        details: { studentId: id, schoolId: ctx.schoolId },
      });

      return reply.send({
        ok: true,
        students: await loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: instructorId,
        }),
        lessons: await loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
        schoolLessons: await loadSchoolLessons(ctx.schoolId),
      });
    },
  );

  app.get(
    '/api/instructor/retention/inactive-students',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;
      const rules = await loadInstructorWorkRules(instructorId);
      const retentionMonths = rules.inactiveStudentRetentionMonths ?? null;
      const cutoffIso =
        retentionMonths != null
          ? new Date(Date.now() - retentionMonths * 30 * 24 * 60 * 60 * 1000).toISOString()
          : null;

      const res = await getPool().query<{
        id: string;
        full_name: string;
        student_status: 'paused' | 'completed';
        updated_at: Date | string;
        eligible: boolean;
      }>(
        `SELECT id,
                full_name,
                student_status,
                updated_at,
                CASE
                  WHEN $2::int IS NOT NULL AND updated_at < NOW() - ($2 * INTERVAL '1 month') THEN TRUE
                  ELSE FALSE
                END AS eligible
           FROM users
          WHERE (school_id = $1 OR instructor_id = $1)
            AND role = 'student'
            AND student_status IN ('completed', 'paused')
          ORDER BY updated_at ASC`,
        [ctx.schoolId, retentionMonths],
      );

      return {
        retentionMonths,
        autoDeleteInactiveStudents: Boolean(rules.autoDeleteInactiveStudents),
        cutoffEstimateIso: cutoffIso,
        inactiveStudents: res.rows.map((r) => ({
          id: r.id,
          fullName: r.full_name,
          studentStatus: r.student_status,
          updatedAt: new Date(r.updated_at).toISOString(),
          eligibleForDeletion: r.eligible,
        })),
      };
    },
  );

  app.post(
    '/api/instructor/retention/cleanup',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;
      const rules = await loadInstructorWorkRules(instructorId);
      const retentionMonths = rules.inactiveStudentRetentionMonths ?? null;
      if (retentionMonths == null) {
        return reply.code(400).send({
          error:
            'Bitte zuerst eine Aufbewahrungsfrist in Monaten in den Arbeitsregeln speichern.',
        });
      }

      const deleted = await getPool().query<{ id: string }>(
        `DELETE FROM users
          WHERE (school_id = $1 OR instructor_id = $1)
            AND role = 'student'
            AND student_status IN ('completed', 'paused')
            AND updated_at < NOW() - ($2 * INTERVAL '1 month')
          RETURNING id`,
        [ctx.schoolId, retentionMonths],
      );
      const deletedCount = deleted.rowCount ?? deleted.rows.length;

      if (deletedCount > 0) {
        await recordSecurityAuditEvent({
          eventType: 'INACTIVE_STUDENTS_CLEANED',
          userId: ctx.authUser.id,
          email: ctx.authUser.email,
          ip: extractClientIp(request),
          details: {
            deletedStudents: deletedCount,
            retentionMonths,
            schoolId: ctx.schoolId,
            trigger: 'manual',
          },
        });
      }

      return reply.send({
        deletedCount,
        students: await loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: instructorId,
        }),
        lessons: await loadInstructorLessons(instructorId, undefined, undefined, ctx.schoolId),
        schoolLessons: await loadSchoolLessons(ctx.schoolId),
      });
    },
  );

  app.delete('/api/instructor/account', { preHandler: staffGuard }, async (request, reply) => {
    const deleteAccountSchema = z.object({
      password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
      confirmText: z.string().trim().optional(),
    });
    const parsed = deleteAccountSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Bitte Passwort zur Bestätigung eingeben.' });
    }
    if (
      parsed.data.confirmText &&
      parsed.data.confirmText.toUpperCase() !== 'KONTO LÖSCHEN' &&
      parsed.data.confirmText.toUpperCase() !== 'DELETE'
    ) {
      return reply
        .code(400)
        .send({ error: 'Bestätigungstext stimmt nicht überein (erwartet: KONTO LÖSCHEN).' });
    }

    const authUser = request.authUser!;
    const pool = getPool();
    const userRes = await pool.query<{
      id: string;
      email: string;
      role: string;
      school_id: string | null;
      password_hash: string | null;
    }>(
      `SELECT id, email, role, school_id, password_hash
         FROM users
        WHERE id = $1 AND role IN ('school_admin', 'instructor', 'dispatcher')`,
      [authUser.id],
    );
    const row = userRes.rows[0];
    if (!row || !row.password_hash) {
      return reply.code(404).send({ error: 'Benutzerkonto nicht gefunden.' });
    }

    const validPassword = await verifyPassword(parsed.data.password, row.password_hash);
    if (!validPassword) {
      return reply.code(401).send({ error: 'Das eingegebene Passwort ist nicht korrekt.' });
    }

    if (row.school_id && isSchoolAdminRole(row.role)) {
      const staffRes = await pool.query<{ id: string; role: string; is_active: boolean }>(
        `SELECT id, role, is_active
           FROM users
          WHERE school_id = $1
            AND id <> $2
            AND role IN ('school_admin', 'instructor', 'dispatcher')`,
        [row.school_id, authUser.id],
      );
      const hasOtherStaff = (staffRes.rowCount ?? staffRes.rows.length) > 0;
      const hasOtherActiveAdmin = staffRes.rows.some(
        (s) => isSchoolAdminRole(s.role) && s.is_active,
      );

      if (hasOtherStaff && !hasOtherActiveAdmin) {
        return reply.code(400).send({
          error:
            'Es gibt weitere aktive Mitarbeiter in Ihrer Fahrschule. Bitte übertragen Sie die Rolle „Fahrschulleitung“ zuerst auf ein anderes Teammitglied, bevor Sie Ihr Konto löschen.',
        });
      }

      if (!hasOtherStaff) {
        await pool.query('DELETE FROM driving_schools WHERE id = $1', [row.school_id]);
      } else {
        await withTransaction(async (client) => {
          await client.query(
            'UPDATE users SET primary_instructor_id = NULL WHERE school_id = $1 AND primary_instructor_id = $2',
            [row.school_id, authUser.id],
          );
          await client.query(
            'UPDATE vehicles SET default_instructor_id = NULL WHERE school_id = $1 AND default_instructor_id = $2',
            [row.school_id, authUser.id],
          );
          await client.query('DELETE FROM users WHERE id = $1', [authUser.id]);
        });
      }
    } else {
      await pool.query('DELETE FROM users WHERE id = $1', [authUser.id]);
    }

    await recordSecurityAuditEvent({
      eventType: 'ACCOUNT_SELF_DELETED',
      email: row.email,
      ip: extractClientIp(request),
      details: {
        deletedUserId: authUser.id,
        role: row.role,
        schoolId: row.school_id,
      },
    });

    return reply.send({
      ok: true,
      message: 'Ihr Konto und die zugehörigen persönlichen Daten wurden unwiderruflich gelöscht.',
    });
  });

  const gapAnchorSchema = z.object({
    label: z.string().max(200).default('Standort'),
    addressText: z.string().max(300).default(''),
    postalCode: z.string().max(20).optional(),
    city: z.string().max(120).optional(),
    street: z.string().max(200).optional(),
    lat: z.number().finite().nullable().optional().default(null),
    lng: z.number().finite().nullable().optional().default(null),
  });

  const gapFillerSearchSchema = z.object({
    cancelledRideId: z.string().uuid().nullable().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    vehicleId: z.string().uuid().nullable().optional(),
    secondaryVehicleId: z.string().uuid().nullable().optional(),
    allowVehicleSwitch: z.boolean().optional().default(false),
    maxDetourMinutes: z.number().int().min(0).max(90).optional().default(15),
    includeWithoutAvailability: z.boolean().optional().default(false),
    includeOptedOut: z.boolean().optional().default(false),
    excludedStudentId: z.string().uuid().nullable().optional(),
    anchorBefore: gapAnchorSchema.nullable().optional(),
    anchorAfter: gapAnchorSchema.nullable().optional(),
  });

  const handleGapFillerSearch = async (request: any, reply: any) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const parsed = gapFillerSearchSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Suchparameter für Nachrücker.',
      });
    }
    const d = parsed.data;
    if (d.endTime <= d.startTime) {
      return reply.code(400).send({ error: 'Endzeit muss nach Startzeit liegen.' });
    }

    const baseInstructorId = ctx.targetInstructorId!;
    const [hydrated, baseProfile, baseFavorites, specialLocations] = await Promise.all([
      loadHydratedStudents(ctx.schoolId, baseInstructorId),
      loadInstructorProfile(baseInstructorId),
      loadInstructorFavoriteIds(baseInstructorId),
      loadSchoolSpecialLocations(ctx.schoolId).catch(() => []),
    ]);

    const cancelledRide = d.cancelledRideId
      ? hydrated.schoolLessons.find((l) => l.id === d.cancelledRideId) ?? null
      : null;
    if (d.cancelledRideId && !cancelledRide) {
      return reply.code(404).send({ error: 'Abgesagter Termin nicht gefunden.' });
    }

    const effectiveInstructorId = cancelledRide?.instructorId ?? baseInstructorId;
    const [workRules, instructorProfile, favoriteStudentIds] =
      effectiveInstructorId === baseInstructorId
        ? [hydrated.workRules, baseProfile, baseFavorites]
        : await Promise.all([
            loadInstructorWorkRules(effectiveInstructorId),
            loadInstructorProfile(effectiveInstructorId),
            loadInstructorFavoriteIds(effectiveInstructorId),
          ]);

    const [
      vehicleBlockedPeriods,
      scheduleTimeBlocks,
      fahrlgConfig,
      vehicleAvailabilityRules,
      trafficProfile,
    ] = await Promise.all([
      loadSchoolVehicleBlockedPeriods(ctx.schoolId, {
        fromIso: d.date,
        toIso: d.date,
      }).catch(() => []),
      loadSchoolScheduleTimeBlocks(ctx.schoolId, {
        fromDate: d.date,
        toDate: d.date,
      }).catch(() => []),
      loadSchoolFahrlgConfig(ctx.schoolId),
      loadSchoolVehicleAvailabilityRules(ctx.schoolId).catch(() => []),
      loadSchoolTrafficProfile(ctx.schoolId, {
        fallbackFederalState: workRules.federalState,
      }).catch(() => null),
    ]);
    const gapYear = Number(d.date.slice(0, 4)) || new Date().getFullYear();
    const schoolHolidays = trafficProfile
      ? await loadSchoolHolidayPeriods(trafficProfile.federalState ?? workRules.federalState, [
          gapYear,
          gapYear + 1,
        ]).catch(() => [])
      : [];

    const result = computeGapFillerCandidates({
      request: d,
      instructorId: effectiveInstructorId,
      instructorProfile,
      students: hydrated.students,
      schoolLessons: hydrated.schoolLessons,
      vehicles: hydrated.vehicles,
      branches: hydrated.branches,
      specialLocations,
      workRules,
      favoriteStudentIds,
      cancelledRide,
      vehicleBlockedPeriods,
      vehicleAvailabilityRules,
      scheduleTimeBlocks,
      fahrlgConfig,
      trafficProfile,
      schoolHolidays,
    });

    return reply.send(result);
  };

  app.post('/api/rides/gap-fillers', { preHandler: staffGuard }, handleGapFillerSearch);
  app.post('/api/instructor/gap-fillers', { preHandler: staffGuard }, handleGapFillerSearch);

  app.post(
    '/api/rides/gap-fillers/offer-email',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;

      const schema = z.object({
        studentId: z.string().uuid(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        vehicleId: z.string().uuid().nullable().optional(),
        secondaryVehicleId: z.string().uuid().nullable().optional(),
        category: z
          .enum(ALL_RIDE_CATEGORIES as ['regular', ...import('../types.js').PlannableRideCategory[]])
          .default('regular'),
        lessonTopic: z.string().trim().max(250).nullable().optional(),
        pickupType: z.enum(['home', 'custom']).default('home'),
        pickupLabel: z.string().max(200).optional(),
        pickupAddress: z.string().max(300).optional(),
        pickupLat: z.number().finite().nullable().optional(),
        pickupLng: z.number().finite().nullable().optional(),
        filledCancelledRideId: z.string().uuid().nullable().optional(),
        customMessage: z.string().trim().max(400).nullable().optional(),
      });

      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Angebotsdaten.',
        });
      }
      const d = parsed.data;
      if (d.endTime <= d.startTime) {
        return reply.code(400).send({ error: 'Endzeit muss nach Startzeit liegen.' });
      }

      const [hydrated, profile] = await Promise.all([
        loadHydratedStudents(ctx.schoolId, instructorId),
        loadInstructorProfile(instructorId),
      ]);
      const student = hydrated.students.find((s) => s.id === d.studentId);
      if (!student || !student.isActive || student.studentStatus !== 'active') {
        return reply.code(404).send({ error: 'Aktiver Fahrschüler nicht gefunden.' });
      }

      const cleanEmail = student.email?.trim().toLowerCase() || '';
      if (!cleanEmail) {
        return reply.code(400).send({
          error: 'Für diesen Fahrschüler ist keine E-Mail-Adresse hinterlegt.',
        });
      }
      if (student.accountStatus !== 'active') {
        return reply.code(400).send({
          error:
            'Das Schülerkonto ist noch nicht aktiviert. Bitte für nicht aktivierte Konten WhatsApp/Messenger nutzen.',
        });
      }

      const startMin = timeToMinutes(d.startTime);
      const endMin = timeToMinutes(d.endTime);
      const occupied = hydrated.schoolLessons.some(
        (l) =>
          l.instructorId === instructorId &&
          l.date === d.date &&
          isRideActiveStatus(l.status) &&
          rangesOverlap(startMin, endMin, timeToMinutes(l.startTime), timeToMinutes(l.endTime)),
      );
      if (occupied) {
        return reply.code(409).send({
          error: 'Dieser Zeitslot ist inzwischen bereits belegt.',
        });
      }

      const fahrlgConfig = await loadSchoolFahrlgConfig(ctx.schoolId);
      const durationMin = Math.max(15, endMin - startMin);
      const projectedDay = evaluateInstructorDayFahrlg({
        instructorId,
        date: d.date,
        rides: [
          ...hydrated.schoolLessons,
          {
            id: '__gap_offer_email__',
            instructorId,
            date: d.date,
            startTime: d.startTime,
            endTime: d.endTime,
            durationMin,
            category: d.category,
            status: 'confirmed',
          },
        ],
        config: fahrlgConfig,
      });
      if (projectedDay.limitExceeded && fahrlgConfig.fahrlgEnforcementMode === 'strict_block') {
        return reply.code(409).send({
          code: 'FAHRLG_DAILY_LIMIT_EXCEEDED',
          error:
            projectedDay.warnings[0] ||
            `Tageslimit (§ 28 FahrlG) von ${projectedDay.maxDailyPracticalMinutes} Min. wäre mit diesem Spontan-Angebot überschritten.`,
          fahrlg: projectedDay,
        });
      }

      const vehicle = d.vehicleId
        ? hydrated.vehicles.find((v) => v.id === d.vehicleId) ?? null
        : null;
      const secondaryVehicle = d.secondaryVehicleId
        ? hydrated.vehicles.find((v) => v.id === d.secondaryVehicleId) ?? null
        : null;
      const vehicleLabel = vehicle
        ? `${vehicle.code} (${vehicle.label})${secondaryVehicle ? ` + ${secondaryVehicle.code}` : ''}`
        : student.nextLessonVehicle?.vehicleCode || 'Ausbildungsfahrzeug';

      const homeAddr = formatAddress({
        street: student.homeStreet,
        postalCode: student.homePostalCode,
        city: student.homeCity,
      });
      const pickupAddress = d.pickupAddress?.trim() || homeAddr;
      const pickupLabel = d.pickupLabel?.trim() || `Wohnort ${student.fullName}`;

      const offerToken = signShortNoticeOfferToken({
        schoolId: ctx.schoolId,
        instructorId,
        studentId: student.id,
        date: d.date,
        startTime: d.startTime,
        endTime: d.endTime,
        durationMin,
        vehicleId: d.vehicleId ?? student.nextLessonVehicle?.vehicleId ?? null,
        secondaryVehicleId: d.secondaryVehicleId ?? student.nextLessonVehicle?.secondaryVehicleId ?? null,
        category: d.category,
        lessonTopic: d.lessonTopic?.trim() || null,
        pickupType: d.pickupType,
        pickupLabel,
        pickupAddress,
        pickupLat: d.pickupLat ?? student.homeLat ?? null,
        pickupLng: d.pickupLng ?? student.homeLng ?? null,
        filledCancelledRideId: d.filledCancelledRideId ?? null,
      });

      await enqueueShortNoticeOfferJob({
        instructorId,
        studentId: student.id,
        recipientEmail: cleanEmail,
        studentName: student.fullName,
        instructorName: profile.fullName || 'Deine Fahrschule',
        lessonDate: d.date,
        startTime: d.startTime,
        endTime: d.endTime,
        durationMin,
        categoryLabel: RIDE_CATEGORY_LABELS[d.category] ?? 'Fahrstunde',
        lessonTopic: d.lessonTopic?.trim() || null,
        vehicleLabel,
        pickupAddress,
        customMessage: d.customMessage?.trim() || null,
        offerToken,
        filledCancelledRideId: d.filledCancelledRideId ?? null,
      });
      triggerNotificationWorkerSoon();

      return reply.send({ ok: true, queued: true, sentTo: cleanEmail });
    },
  );

  // Unused helper reference guard in case isInstructorCapableRole is needed
  void isInstructorCapableRole;
}
