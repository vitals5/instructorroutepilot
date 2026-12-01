import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  encryptSecret,
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  INVITE_TOKEN_TTL_DAYS,
  verifyPassword,
} from '../services/crypto.js';
import { getUserConsentsAndStatus } from '../services/legal.js';
import { describeSmtpError, sendStudentInviteEmail } from '../services/mailer.js';
import {
  cancelPendingCreatedNoticeJobs,
  cancelPendingRemindersForStudent,
  enqueueRideCreatedNotice,
  resyncUpcomingRemindersForInstructor,
  resyncUpcomingRemindersForStudent,
  syncRideReminderJob,
  triggerNotificationWorkerSoon,
} from '../services/notifications.js';
import { formatAddress, parseSingleLineAddress } from '../services/distance.js';
import { INSTRUCTOR_LESSON_STATUSES } from '../services/lessonStatus.js';
import { generateAiSchedulePlan } from '../services/openrouter.js';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  validatePasswordPolicy,
} from '../services/passwordPolicy.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  normalizeRideCategory,
  syncRideCompletionCounters,
} from '../services/rideCounters.js';
import {
  ensureMissingCoordinatesForInstructor,
  geocodeAddressServer,
  geocodeFreeformAddressServer,
  resolveAvailabilityOverrideCoords,
} from '../services/routing.js';
import {
  ALL_LICENSE_CLASSES,
  ALL_RIDE_CATEGORIES,
  ALL_VEHICLE_TYPES,
  DEFAULT_AI_PLANNING_OPTIONS,
} from '../services/trainingRules.js';
import { getRideUnitsCount, resolveRequiredVehicle } from '../services/vehicles.js';
import {
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorLessons,
  loadInstructorProfile,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadInstructorWorkspace,
} from '../services/workspace.js';
import type { LicenseClass, VehicleType } from '../types.js';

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
  usedPrivately: z.boolean().default(false),
  isDefaultForTransmission: z.boolean().default(false),
  isActive: z.boolean().default(true),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0f766e'),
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
});

const notificationSettingsSchema = z.object({
  remindersMasterEnabled: z.boolean(),
  reminderOffsetHours: z.number().int().min(1).max(168),
  notifyOnStudentCancel: z.boolean(),
  minCancelNoticeHours: z.number().int().min(0).max(168),
  notifyStudentOnLessonCreated: z.boolean().optional(),
});

function normalizeVehicleInput(d: z.infer<typeof vehicleSchema>): {
  vehicleType: VehicleType;
  compatibleClasses: LicenseClass[];
  homeLocation: string;
  homeBranchId: string | null;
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

  return {
    vehicleType,
    compatibleClasses,
    homeLocation: d.homeLocation.trim(),
    homeBranchId: d.homeBranchId ?? null,
  };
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
  reason: z.enum(['vacation', 'holiday', 'other']),
  label: z.string().max(150).default(''),
});

const availabilitySlotSchema = z.object({
  dayOfWeek: z.number().int().min(1).max(7).nullable().optional(),
  specificDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  pickupOverrideAddress: z.string().max(250).nullable().optional(),
  isExclusion: z.boolean().default(false),
  note: z.string().max(200).nullable().optional(),
});

const studentSchema = z.object({
  fullName: z.string().min(2).max(120),
  shortCode: z.string().max(20).nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  email: z.union([z.string().email(), z.literal(''), z.null()]).optional(),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH).optional(),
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
  notes: z.string().max(1000).nullable().optional(),
  isActive: z.boolean().default(true),
  reminderEmailsEnabled: z.boolean().optional(),
  sendInviteEmail: z.boolean().optional(),
  availabilities: z.array(availabilitySlotSchema).optional(),
});

const lessonSchema = z.object({
  studentId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  vehicleId: z.string().uuid().nullable().optional(),
  secondaryVehicleId: z.string().uuid().nullable().optional(),
  transmission: z.enum(['manual', 'automatic', 'mixed', 'none']).optional(),
  category: z.enum(ALL_RIDE_CATEGORIES as ['regular', ...('overland' | 'highway' | 'night' | 'special_class')[]]).default('regular'),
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
  aiNote: z.string().max(1200).nullable().optional(),
  source: z.enum(['manual', 'ai']).default('manual'),
  sendCreationEmail: z.boolean().optional(),
});

const aiPlanRequestSchema = z.object({
  rangeStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rangeEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  selectedStudentIds: z.array(z.string().uuid()).optional(),
  customInstruction: z.string().max(1200).optional(),
  planningOptions: z
    .object({
      enabledCategories: z
        .array(z.enum(ALL_RIDE_CATEGORIES as ['regular', ...('overland' | 'highway' | 'night' | 'special_class')[]]))
        .min(1),
      preferSpecialBlocks: z.boolean().default(true),
    })
    .optional(),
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

export async function registerInstructorRoutes(app: FastifyInstance): Promise<void> {
  const instructorGuard = requireRole('instructor');

  app.get('/api/instructor/workspace', { preHandler: instructorGuard }, async (request) => {
    return loadInstructorWorkspace(request.authUser!.id);
  });

  app.put('/api/instructor/profile', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = instructorProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message || 'Ungültige Profildaten.' });
    }
    const instructorId = request.authUser!.id;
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
       WHERE id = $6 AND role = 'instructor'`,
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

    const instructorProfile = await loadInstructorProfile(instructorId);
    return reply.send({ instructorProfile });
  });

  app.put(
    '/api/instructor/notification-settings',
    { preHandler: instructorGuard },
    async (request, reply) => {
      const parsed = notificationSettingsSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Benachrichtigungseinstellungen.',
        });
      }
      const instructorId = request.authUser!.id;
      const d = parsed.data;
      await getPool().query(
        `UPDATE users
            SET reminders_master_enabled = $1,
                reminder_offset_hours = $2,
                notify_on_student_cancel = $3,
                min_cancel_notice_hours = $4,
                notify_student_on_lesson_created = COALESCE($5, notify_student_on_lesson_created),
                updated_at = NOW()
          WHERE id = $6 AND role = 'instructor'`,
        [
          d.remindersMasterEnabled,
          d.reminderOffsetHours,
          d.notifyOnStudentCancel,
          d.minCancelNoticeHours,
          d.notifyStudentOnLessonCreated ?? null,
          instructorId,
        ],
      );

      await resyncUpcomingRemindersForInstructor(instructorId).catch(() => {});
      await recordSecurityAuditEvent({
        eventType: 'NOTIFICATION_SETTINGS_UPDATED',
        userId: instructorId,
        ip: extractClientIp(request),
        details: {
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

  // --- Branches ---
  app.post('/api/instructor/branches', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = branchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Filialdaten.' });
    }
    const instructorId = request.authUser!.id;
    const d = parsed.data;
    const normAddr = normalizeIncomingAddress({
      address: d.address,
      street: d.street,
      postalCode: d.postalCode,
      city: d.city,
    });
    const resolved = await resolveCoordsOnSave({
      instructorId,
      address: normAddr,
      incomingLat: d.lat,
      incomingLng: d.lng,
    });

    await withTransaction(async (client) => {
      if (d.isDefaultStart) {
        await client.query(
          'UPDATE branches SET is_default_start = FALSE WHERE instructor_id = $1',
          [instructorId],
        );
      }
      await client.query(
        `INSERT INTO branches (
           instructor_id, name, street, postal_code, city, lat, lng, color,
           is_default_start, is_default_end, is_active
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          instructorId,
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
    return reply.code(201).send({ branches: await loadInstructorBranches(instructorId) });
  });

  app.put('/api/instructor/branches/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = branchSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Filialdaten.' });
    }
    const instructorId = request.authUser!.id;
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
      'SELECT street, postal_code, city, lat, lng FROM branches WHERE id = $1 AND instructor_id = $2',
      [id, instructorId],
    );
    if (existingRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Filiale nicht gefunden.' });
    }
    const prev = existingRes.rows[0];
    const resolved = await resolveCoordsOnSave({
      instructorId,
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
          'UPDATE branches SET is_default_start = FALSE WHERE instructor_id = $1',
          [instructorId],
        );
      }
      await client.query(
        `UPDATE branches
         SET name=$1, street=$2, postal_code=$3, city=$4, lat=$5, lng=$6,
             color=$7, is_default_start=$8, is_default_end=$9, is_active=$10
         WHERE id=$11 AND instructor_id=$12`,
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
          instructorId,
        ],
      );
      if (resolved.lat !== null && resolved.lng !== null) {
        await client.query(
          `UPDATE planned_rides SET pickup_lat = $1, pickup_lng = $2, updated_at = NOW()
           WHERE instructor_id = $3 AND branch_id = $4 AND pickup_type = 'branch'
             AND (pickup_lat IS NULL OR pickup_lng IS NULL OR ($5::boolean AND status NOT IN ('cancelled', 'cancelled_by_student', 'no_show')))`,
          [resolved.lat, resolved.lng, instructorId, id, resolved.addressChanged],
        );
        await client.query(
          `UPDATE planned_rides SET dropoff_lat = $1, dropoff_lng = $2, updated_at = NOW()
           WHERE instructor_id = $3 AND branch_id = $4 AND dropoff_type = 'branch'
             AND (dropoff_lat IS NULL OR dropoff_lng IS NULL OR ($5::boolean AND status NOT IN ('cancelled', 'cancelled_by_student', 'no_show')))`,
          [resolved.lat, resolved.lng, instructorId, id, resolved.addressChanged],
        );
      }
    });

    const [branches, lessons] = await Promise.all([
      loadInstructorBranches(instructorId),
      loadInstructorLessons(instructorId),
    ]);
    return reply.send({ branches, lessons });
  });

  app.delete('/api/instructor/branches/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Filial-ID.' });
    }
    const instructorId = request.authUser!.id;
    const res = await getPool().query(
      'DELETE FROM branches WHERE id = $1 AND instructor_id = $2',
      [id, instructorId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Filiale nicht gefunden.' });
    return reply.send({ branches: await loadInstructorBranches(instructorId) });
  });

  // --- Vehicles (Variabler Fuhrpark: PKW, Motorrad, Anhänger, Begleitfahrzeug) ---
  app.post('/api/instructor/vehicles', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = vehicleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Fahrzeugdaten.' });
    }
    const instructorId = request.authUser!.id;
    const d = parsed.data;
    const norm = normalizeVehicleInput(d);
    await withTransaction(async (client) => {
      if (d.isDefaultForTransmission) {
        await client.query(
          'UPDATE vehicles SET is_default_for_transmission = FALSE WHERE instructor_id = $1 AND transmission = $2',
          [instructorId, d.transmission],
        );
      }
      await client.query(
        `INSERT INTO vehicles (
           instructor_id, code, label, vehicle_type, transmission, compatible_classes,
           home_location, home_branch_id, used_privately, is_default_for_transmission, is_active, color
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          instructorId,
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
        ],
      );
    });
    return reply.code(201).send({ vehicles: await loadInstructorVehicles(instructorId) });
  });

  app.put('/api/instructor/vehicles/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = vehicleSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Fahrzeugdaten.' });
    }
    const instructorId = request.authUser!.id;
    const d = parsed.data;
    const norm = normalizeVehicleInput(d);
    const ok = await withTransaction(async (client) => {
      if (d.isDefaultForTransmission) {
        await client.query(
          'UPDATE vehicles SET is_default_for_transmission = FALSE WHERE instructor_id = $1 AND transmission = $2',
          [instructorId, d.transmission],
        );
      }
      const res = await client.query(
        `UPDATE vehicles
         SET code=$1, label=$2, vehicle_type=$3, transmission=$4, compatible_classes=$5,
             home_location=$6, home_branch_id=$7, used_privately=$8, is_default_for_transmission=$9, is_active=$10, color=$11
         WHERE id=$12 AND instructor_id=$13`,
        [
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
          id,
          instructorId,
        ],
      );
      return (res.rowCount ?? 0) > 0;
    });
    if (!ok) return reply.code(404).send({ error: 'Fahrzeug nicht gefunden.' });
    return reply.send({ vehicles: await loadInstructorVehicles(instructorId) });
  });

  app.delete('/api/instructor/vehicles/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Fahrzeug-ID.' });
    }
    const instructorId = request.authUser!.id;
    const res = await getPool().query(
      'DELETE FROM vehicles WHERE id = $1 AND instructor_id = $2',
      [id, instructorId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Fahrzeug nicht gefunden.' });
    return reply.send({ vehicles: await loadInstructorVehicles(instructorId) });
  });

  // --- Work Rules & B197 Settings ---
  app.put('/api/instructor/work-rules', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = workRulesSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Arbeitszeit- oder B197-Einstellungen.' });
    }
    const instructorId = request.authUser!.id;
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

    const [workRules, students] = await Promise.all([
      loadInstructorWorkRules(instructorId),
      loadInstructorStudents(instructorId),
    ]);
    return reply.send({ workRules, students });
  });

  // --- Blocked Periods ---
  app.post('/api/instructor/blocked-periods', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = blockedPeriodSchema.safeParse(request.body);
    if (!parsed.success || parsed.data.endDate < parsed.data.startDate) {
      return reply.code(400).send({ error: 'Ungültiger Abwesenheitszeitraum.' });
    }
    const instructorId = request.authUser!.id;
    const d = parsed.data;
    await getPool().query(
      'INSERT INTO blocked_periods (instructor_id, start_date, end_date, reason, label) VALUES ($1,$2,$3,$4,$5)',
      [instructorId, d.startDate, d.endDate, d.reason, d.label.trim()],
    );
    return reply.code(201).send({ blockedPeriods: await loadInstructorBlockedPeriods(instructorId) });
  });

  app.delete('/api/instructor/blocked-periods/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Sperrzeit-ID.' });
    }
    const instructorId = request.authUser!.id;
    const res = await getPool().query(
      'DELETE FROM blocked_periods WHERE id = $1 AND instructor_id = $2',
      [id, instructorId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Eintrag nicht gefunden.' });
    return reply.send({ blockedPeriods: await loadInstructorBlockedPeriods(instructorId) });
  });

  // --- Students (including license class, vehicle override, passwordless onboarding & invites) ---
  const issueAndMaybeSendStudentInvite = async (params: {
    instructorId: string;
    studentId: string;
    studentName: string;
    studentEmail: string | null;
    licenseClass: LicenseClass;
    sendEmail: boolean;
    clientIp: string;
  }): Promise<{
    inviteToken: string;
    expiresAt: string;
    emailSent: boolean;
    deliveryStatus: 'not_sent' | 'sent' | 'failed';
    deliveryError: string | null;
  }> => {
    const inviteToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(inviteToken);
    const tokenEncrypted = encryptSecret(inviteToken);
    const expiresAt = new Date(Date.now() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await withTransaction(async (client) => {
      await client.query(
        'DELETE FROM student_invites WHERE student_id = $1 AND used_at IS NULL',
        [params.studentId],
      );
      await client.query(
        `INSERT INTO student_invites (student_id, token_hash, token_encrypted, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [params.studentId, tokenHash, tokenEncrypted, expiresAt.toISOString()],
      );
    });

    await recordSecurityAuditEvent({
      eventType: 'INVITE_CREATED',
      userId: params.instructorId,
      ip: params.clientIp,
      details: { studentId: params.studentId, sendEmail: params.sendEmail },
    });

    const cleanEmail = params.studentEmail?.trim().toLowerCase() || null;
    if (!cleanEmail || !params.sendEmail) {
      await getPool().query(
        `UPDATE users
            SET invite_delivery_status = CASE
                  WHEN invite_delivery_status = 'sent' THEN invite_delivery_status
                  ELSE 'not_sent'
                END,
                updated_at = NOW()
          WHERE id = $1`,
        [params.studentId],
      );
      return {
        inviteToken,
        expiresAt: expiresAt.toISOString(),
        emailSent: false,
        deliveryStatus: 'not_sent',
        deliveryError: null,
      };
    }

    const instRes = await getPool().query<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = $1',
      [params.instructorId],
    );
    const instructorName = instRes.rows[0]?.full_name || 'Dein Fahrlehrer';

    try {
      await sendStudentInviteEmail({
        to: cleanEmail,
        studentName: params.studentName,
        instructorName,
        licenseClass: params.licenseClass,
        inviteToken,
        expiresInDays: INVITE_TOKEN_TTL_DAYS,
      });
      await getPool().query(
        `UPDATE users
            SET invite_delivery_status = 'sent',
                invite_delivery_error = NULL,
                invite_last_sent_at = NOW(),
                updated_at = NOW()
          WHERE id = $1`,
        [params.studentId],
      );
      return {
        inviteToken,
        expiresAt: expiresAt.toISOString(),
        emailSent: true,
        deliveryStatus: 'sent',
        deliveryError: null,
      };
    } catch (err) {
      const errInfo = describeSmtpError(err);
      const errMsg = `${errInfo.message}`.slice(0, 400);
      await getPool().query(
        `UPDATE users
            SET invite_delivery_status = 'failed',
                invite_delivery_error = $2,
                invite_last_sent_at = NOW(),
                updated_at = NOW()
          WHERE id = $1`,
        [params.studentId, errMsg],
      );
      await recordSecurityAuditEvent({
        eventType: 'STUDENT_INVITE_EMAIL_FAILED',
        userId: params.instructorId,
        email: cleanEmail,
        ip: params.clientIp,
        details: {
          studentId: params.studentId,
          errorCode: errInfo.errorCode,
          error: errMsg,
        },
      });
      return {
        inviteToken,
        expiresAt: expiresAt.toISOString(),
        emailSent: false,
        deliveryStatus: 'failed',
        deliveryError: errMsg,
      };
    }
  };

  app.post('/api/instructor/students', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = studentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Fahrschülerdaten.',
      });
    }
    const instructorId = request.authUser!.id;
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

    if (d.password) {
      const policy = validatePasswordPolicy(d.password, {
        email: cleanEmail,
        fullName: d.fullName,
      });
      if (!policy.valid) {
        return reply.code(400).send({ error: policy.reason || 'Unsicheres Passwort.' });
      }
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
    const createOverrideCoords = await resolveAvailabilityOverrideCoords(
      d.availabilities ?? [],
      [],
      createRules.routingSettings.geocodingMode,
    );

    const regularUnits = d.completedRegularUnits ?? d.completedLessonsCount ?? 0;

    const createdStudentId = await withTransaction(async (client) => {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO users (
           email, password_hash, password_updated_at, role, full_name, short_code, phone, instructor_id,
           home_street, home_postal_code, home_city, home_lat, home_lng,
           default_branch_id, license_class, completed_lessons_count,
           completed_regular_units, completed_overland_units, completed_highway_units,
           completed_night_units, completed_special_units, b197_switch_at_lesson,
           vehicle_override_id, secondary_vehicle_override_id, transmission_override,
           desired_lessons_per_week, lesson_duration_min, student_status, notes, is_active,
           email_verified, email_verified_at, admin_approved,
           account_status, activated_at, invite_delivery_status, reminder_emails_enabled
         ) VALUES (
           $1,$2,$3,'student',$4,$5,$6,$7,
           $8,$9,$10,$11,$12,
           $13,$14,$15,
           $16,$17,$18,
           $19,$20,$21,
           $22,$23,$24,
           $25,$26,$27,$28,$29,
           TRUE,NOW(),TRUE,
           $30,$31,$32,$33
         ) RETURNING id`,
        [
          cleanEmail,
          passwordHash,
          passwordHash ? new Date() : null,
          d.fullName.trim(),
          d.shortCode?.trim() || null,
          d.phone?.trim() || null,
          instructorId,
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
          passwordHash ? null : 'not_sent',
          initialReminderEmailsEnabled,
        ],
      );
      const studentId = ins.rows[0].id;
      if (d.availabilities && d.availabilities.length > 0) {
        for (const [idx, av] of d.availabilities.entries()) {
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
              av.pickupOverrideAddress?.trim() || null,
              av.isExclusion,
              av.note?.trim() || null,
              createOverrideCoords[idx]?.lat ?? null,
              createOverrideCoords[idx]?.lng ?? null,
            ],
          );
        }
      }
      return studentId;
    });

    let inviteResult: Awaited<ReturnType<typeof issueAndMaybeSendStudentInvite>> | null = null;
    if (!passwordHash && d.isActive) {
      inviteResult = await issueAndMaybeSendStudentInvite({
        instructorId,
        studentId: createdStudentId,
        studentName: d.fullName.trim(),
        studentEmail: cleanEmail,
        licenseClass: d.licenseClass,
        sendEmail: Boolean(cleanEmail) && d.sendInviteEmail !== false,
        clientIp: extractClientIp(request),
      });
    }

    return reply.code(201).send({
      students: await loadInstructorStudents(instructorId),
      inviteResult,
    });
  });

  app.put('/api/instructor/students/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = studentSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success ? 'Ungültige Schüler-ID.' : parsed.error.issues[0]?.message || 'Ungültige Schülerdaten.',
      });
    }
    const instructorId = request.authUser!.id;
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
      password_hash: string | null;
      home_street: string | null;
      home_postal_code: string | null;
      home_city: string | null;
      home_lat: number | null;
      home_lng: number | null;
      reminder_emails_enabled: boolean | null;
    }>(
      `SELECT id, password_hash, home_street, home_postal_code, home_city, home_lat, home_lng,
              reminder_emails_enabled
       FROM users WHERE id = $1 AND instructor_id = $2 AND role = 'student'`,
      [id, instructorId],
    );
    if (curRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    }
    const cur = curRes.rows[0];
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

    if (d.password) {
      const policy = validatePasswordPolicy(d.password, {
        email: cleanEmail,
        fullName: d.fullName,
      });
      if (!policy.valid) {
        return reply.code(400).send({ error: policy.reason || 'Unsicheres Passwort.' });
      }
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
    const revokeStudentSessions = Boolean(d.password) || !cleanEmail || !d.isActive;

    let updateOverrideCoords: Array<{ lat: number | null; lng: number | null }> = [];
    if (d.availabilities) {
      const prevAvRes = await getPool().query<{
        pickup_override_address: string | null;
        pickup_override_lat: number | null;
        pickup_override_lng: number | null;
      }>(
        'SELECT pickup_override_address, pickup_override_lat, pickup_override_lng FROM student_availabilities WHERE student_id = $1',
        [id],
      );
      const updateRules = await loadInstructorWorkRules(instructorId);
      updateOverrideCoords = await resolveAvailabilityOverrideCoords(
        d.availabilities,
        prevAvRes.rows.map((r) => ({
          address: r.pickup_override_address,
          lat: r.pickup_override_lat,
          lng: r.pickup_override_lng,
        })),
        updateRules.routingSettings.geocodingMode,
      );
    }

    const regularUnits = d.completedRegularUnits ?? d.completedLessonsCount ?? 0;

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE users SET
           email = $1,
           password_hash = $2,
           password_updated_at = CASE WHEN $30::boolean THEN NOW() ELSE password_updated_at END,
           full_name = $3,
           short_code = $4,
           phone = $5,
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
           reminder_emails_enabled = $32,
           updated_at = NOW()
         WHERE id = $28 AND instructor_id = $29`,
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
          instructorId,
          Boolean(d.password),
          nextAccountStatus,
          nextReminderEnabled,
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

      if (resolved.lat !== null && resolved.lng !== null) {
        await client.query(
          `UPDATE planned_rides SET pickup_lat = $1, pickup_lng = $2, updated_at = NOW()
           WHERE instructor_id = $3 AND student_id = $4 AND pickup_type = 'home'
             AND (pickup_lat IS NULL OR pickup_lng IS NULL OR ($5::boolean AND status NOT IN ('cancelled', 'cancelled_by_student', 'no_show')))`,
          [resolved.lat, resolved.lng, instructorId, id, resolved.addressChanged],
        );
        await client.query(
          `UPDATE planned_rides SET dropoff_lat = $1, dropoff_lng = $2, updated_at = NOW()
           WHERE instructor_id = $3 AND student_id = $4 AND dropoff_type = 'home'
             AND (dropoff_lat IS NULL OR dropoff_lng IS NULL OR ($5::boolean AND status NOT IN ('cancelled', 'cancelled_by_student', 'no_show')))`,
          [resolved.lat, resolved.lng, instructorId, id, resolved.addressChanged],
        );
      }

      if (d.availabilities) {
        await client.query('DELETE FROM student_availabilities WHERE student_id = $1', [id]);
        for (const [idx, av] of d.availabilities.entries()) {
          await client.query(
            `INSERT INTO student_availabilities (
               student_id, day_of_week, specific_date, start_time, end_time,
               pickup_override_address, is_exclusion, note,
               pickup_override_lat, pickup_override_lng
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              id,
              av.specificDate ? null : av.dayOfWeek ?? null,
              av.specificDate ?? null,
              av.startTime,
              av.endTime,
              av.pickupOverrideAddress?.trim() || null,
              av.isExclusion,
              av.note?.trim() || null,
              updateOverrideCoords[idx]?.lat ?? null,
              updateOverrideCoords[idx]?.lng ?? null,
            ],
          );
        }
      }
    });

    if (nextReminderEnabled && d.isActive) {
      await resyncUpcomingRemindersForStudent(id).catch(() => {});
    } else {
      await cancelPendingRemindersForStudent(
        id,
        !d.isActive ? 'Schülerkonto deaktiviert' : 'Erinnerungen deaktiviert',
      ).catch(() => {});
    }

    if (d.sendInviteEmail && !nextPasswordHash && d.isActive) {
      await issueAndMaybeSendStudentInvite({
        instructorId,
        studentId: id,
        studentName: d.fullName.trim(),
        studentEmail: cleanEmail,
        licenseClass: d.licenseClass,
        sendEmail: Boolean(cleanEmail),
        clientIp: extractClientIp(request),
      });
    }

    if (d.password) {
      await recordSecurityAuditEvent({
        eventType: 'PASSWORD_CHANGED',
        userId: id,
        email: cleanEmail,
        ip: extractClientIp(request),
        details: { changedByInstructorId: instructorId },
      });
    }

    const [students, lessons] = await Promise.all([
      loadInstructorStudents(instructorId),
      loadInstructorLessons(instructorId),
    ]);
    return reply.send({ students, lessons });
  });

  app.post(
    '/api/instructor/students/:id/invite',
    { preHandler: instructorGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
      }
      const inviteBodySchema = z
        .object({
          sendEmail: z.boolean().optional(),
        })
        .optional();
      const parsedBody = inviteBodySchema.safeParse(request.body ?? {});

      const instructorId = request.authUser!.id;
      const stuRes = await getPool().query<{
        id: string;
        full_name: string;
        email: string | null;
        license_class: LicenseClass;
        is_active: boolean;
      }>(
        "SELECT id, full_name, email, license_class, is_active FROM users WHERE id = $1 AND instructor_id = $2 AND role = 'student'",
        [id, instructorId],
      );
      if (stuRes.rowCount === 0) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }
      const student = stuRes.rows[0];
      if (!student.is_active) {
        return reply.code(400).send({ error: 'Deaktivierter Fahrschüler kann nicht eingeladen werden.' });
      }

      const sendEmailFlag =
        parsedBody.success && parsedBody.data?.sendEmail !== undefined
          ? parsedBody.data.sendEmail
          : Boolean(student.email);

      const res = await issueAndMaybeSendStudentInvite({
        instructorId,
        studentId: student.id,
        studentName: student.full_name,
        studentEmail: student.email,
        licenseClass: student.license_class,
        sendEmail: sendEmailFlag,
        clientIp: extractClientIp(request),
      });

      return reply.code(201).send({
        inviteToken: res.inviteToken,
        expiresAt: res.expiresAt,
        studentId: student.id,
        studentName: student.full_name,
        studentEmail: student.email ?? null,
        emailSent: res.emailSent,
        deliveryStatus: res.deliveryStatus,
        deliveryError: res.deliveryError,
        students: await loadInstructorStudents(instructorId),
      });
    },
  );

  app.delete('/api/instructor/students/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
    }
    const instructorId = request.authUser!.id;
    const res = await getPool().query(
      "DELETE FROM users WHERE id = $1 AND instructor_id = $2 AND role = 'student'",
      [id, instructorId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    return reply.send({
      students: await loadInstructorStudents(instructorId),
      lessons: await loadInstructorLessons(instructorId),
    });
  });

  // --- Lessons / Planned Rides ---
  const resolveLessonPayload = async (
    instructorId: string,
    d: z.infer<typeof lessonSchema>,
  ) => {
    const [branches, vehicles, workRules, students] = await Promise.all([
      loadInstructorBranches(instructorId),
      loadInstructorVehicles(instructorId),
      loadInstructorWorkRules(instructorId),
      loadInstructorStudents(instructorId),
    ]);
    const student = students.find((s) => s.id === d.studentId);
    if (!student) return null;

    const resolvedVeh = resolveRequiredVehicle({
      student,
      vehicles,
      rules: workRules,
      lessonOverrideVehicleId: d.vehicleId ?? null,
      lessonOverrideSecondaryVehicleId: d.secondaryVehicleId,
      lessonOverrideTransmission: d.transmission ?? null,
    });

    let secondaryVehicleId = resolvedVeh.secondaryVehicleId ?? null;
    if (d.secondaryVehicleId === null) {
      secondaryVehicleId = null;
    } else if (d.secondaryVehicleId && d.secondaryVehicleId !== secondaryVehicleId) {
      const manualSec = vehicles.find((v) => v.id === d.secondaryVehicleId);
      if (manualSec) secondaryVehicleId = manualSec.id;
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
      transmission: resolvedVeh.transmission,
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
    instructorId: string,
    item: z.infer<typeof lessonSchema>,
    h: HydratedLesson,
    effectiveStatus: z.infer<typeof lessonSchema>['status'],
  ): Promise<string> => {
    const ins = await client.query<{ id: string }>(
      `INSERT INTO planned_rides (
         instructor_id, student_id, branch_id, vehicle_id, secondary_vehicle_id,
         transmission, category,
         lesson_date, start_time, end_time, duration_min,
         pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
         dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
         estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26
       ) RETURNING id`,
      [
        instructorId,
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
      ],
    );
    const lessonId = ins.rows[0].id;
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

  app.post('/api/instructor/lessons', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = lessonSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Fahrtdaten.' });
    }
    const instructorId = request.authUser!.id;
    const d = parsed.data;
    const hydrated = await resolveLessonPayload(instructorId, d);
    if (!hydrated) return reply.code(400).send({ error: 'Fahrschüler gehört nicht zu diesem Fahrlehrer.' });

    const insertedId = await withTransaction(async (client) => {
      return insertLessonTx(client, instructorId, d, hydrated, d.status);
    });

    await syncRideReminderJob(insertedId).catch(() => {});
    const createdNotice = await enqueueRideCreatedNotice(insertedId, {
      force: d.sendCreationEmail,
    }).catch(() => ({ queued: false }));
    if (createdNotice.queued) {
      triggerNotificationWorkerSoon();
    }

    const [lessons, students] = await Promise.all([
      loadInstructorLessons(instructorId),
      loadInstructorStudents(instructorId),
    ]);
    return reply.code(201).send({
      lessons,
      students,
      notificationsQueued: createdNotice.queued ? 1 : 0,
    });
  });

  app.post('/api/instructor/lessons/batch', { preHandler: instructorGuard }, async (request, reply) => {
    const batchSchema = z.object({
      lessons: z.array(lessonSchema).min(1).max(80),
      status: z.enum(['draft', 'confirmed', 'locked']).optional(),
      sendCreationEmail: z.boolean().optional(),
    });
    const parsed = batchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Batch-Fahrtdaten.' });
    }
    const instructorId = request.authUser!.id;
    const items = parsed.data.lessons;

    const prepared: Array<{ item: z.infer<typeof lessonSchema>; h: HydratedLesson }> = [];
    for (const item of items) {
      const h = await resolveLessonPayload(instructorId, item);
      if (!h) return reply.code(400).send({ error: 'Ungültiger Fahrschüler in Auswahl.' });
      prepared.push({ item, h });
    }

    const insertedIds = await withTransaction(async (client) => {
      const ids: string[] = [];
      for (const { item, h } of prepared) {
        const lid = await insertLessonTx(
          client,
          instructorId,
          item,
          h,
          parsed.data.status ?? item.status,
        );
        ids.push(lid);
      }
      return ids;
    });

    let notificationsQueued = 0;
    for (const lid of insertedIds) {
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

    const [lessons, students] = await Promise.all([
      loadInstructorLessons(instructorId),
      loadInstructorStudents(instructorId),
    ]);
    return reply.code(201).send({ lessons, students, notificationsQueued });
  });

  app.put('/api/instructor/lessons/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = lessonSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Fahrtdaten.' });
    }
    const instructorId = request.authUser!.id;
    const d = parsed.data;
    const h = await resolveLessonPayload(instructorId, d);
    if (!h) return reply.code(400).send({ error: 'Fahrschüler nicht gefunden.' });

    const found = await withTransaction(async (client) => {
      const curRes = await client.query<{
        student_id: string;
        counted_units: number;
        counted_category: string | null;
      }>(
        `SELECT student_id, counted_units, counted_category
         FROM planned_rides
         WHERE id = $1 AND instructor_id = $2
         FOR UPDATE`,
        [id, instructorId],
      );
      if (curRes.rowCount === 0) return false;
      const cur = curRes.rows[0];

      await client.query(
        `UPDATE planned_rides SET
           student_id=$1, branch_id=$2, vehicle_id=$3, secondary_vehicle_id=$4,
           transmission=$5, category=$6,
           lesson_date=$7, start_time=$8, end_time=$9, duration_min=$10,
           pickup_type=$11, pickup_label=$12, pickup_address=$13, pickup_lat=$14, pickup_lng=$15,
           dropoff_type=$16, dropoff_label=$17, dropoff_address=$18, dropoff_lat=$19, dropoff_lng=$20,
           estimated_deadhead_min=$21, estimated_deadhead_km=$22, status=$23, ai_note=$24, source=$25,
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
      return true;
    });

    if (!found) return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    await syncRideReminderJob(id).catch(() => {});
    if (d.status !== 'confirmed' && d.status !== 'locked') {
      await cancelPendingCreatedNoticeJobs(id, `Terminstatus ist ${d.status}`).catch(() => {});
    }
    const [lessons, students] = await Promise.all([
      loadInstructorLessons(instructorId),
      loadInstructorStudents(instructorId),
    ]);
    return reply.send({ lessons, students });
  });

  app.patch('/api/instructor/lessons/:id/status', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const statusSchema = z.object({
      status: z.enum(INSTRUCTOR_LESSON_STATUSES),
      note: z.string().max(1200).nullable().optional(),
    });
    const parsed = statusSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültiger Termin-Status.' });
    }
    const instructorId = request.authUser!.id;
    const [workRules, studentsBefore] = await Promise.all([
      loadInstructorWorkRules(instructorId),
      loadInstructorStudents(instructorId),
    ]);
    const studentById = new Map(studentsBefore.map((s) => [s.id, s]));

    const found = await withTransaction(async (client) => {
      const curRes = await client.query<{
        student_id: string;
        duration_min: number;
        category: string | null;
        counted_units: number;
        counted_category: string | null;
      }>(
        `SELECT student_id, duration_min, category, counted_units, counted_category
         FROM planned_rides
         WHERE id = $1 AND instructor_id = $2
         FOR UPDATE`,
        [id, instructorId],
      );
      if (curRes.rowCount === 0) return false;
      const cur = curRes.rows[0];

      const hasNoteUpdate = parsed.data.note !== undefined;
      await client.query(
        `UPDATE planned_rides
         SET status = $1,
             ai_note = CASE WHEN $2::boolean THEN $3 ELSE ai_note END,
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

    if (!found) {
      return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    }
    await syncRideReminderJob(id).catch(() => {});
    if (parsed.data.status !== 'confirmed' && parsed.data.status !== 'locked') {
      await cancelPendingCreatedNoticeJobs(id, `Terminstatus ist ${parsed.data.status}`).catch(() => {});
    }
    const [lessons, students] = await Promise.all([
      loadInstructorLessons(instructorId),
      loadInstructorStudents(instructorId),
    ]);
    return reply.send({ lessons, students });
  });

  app.delete('/api/instructor/lessons/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Fahrt-ID.' });
    }
    const instructorId = request.authUser!.id;
    const deleted = await withTransaction(async (client) => {
      const curRes = await client.query<{
        student_id: string;
        counted_units: number;
        counted_category: string | null;
      }>(
        `SELECT student_id, counted_units, counted_category
         FROM planned_rides
         WHERE id = $1 AND instructor_id = $2
         FOR UPDATE`,
        [id, instructorId],
      );
      if (curRes.rowCount === 0) return false;
      const cur = curRes.rows[0];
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
      return true;
    });
    if (!deleted) return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    const [lessons, students] = await Promise.all([
      loadInstructorLessons(instructorId),
      loadInstructorStudents(instructorId),
    ]);
    return reply.send({ lessons, students });
  });

  // --- Batch Geocoding for Missing Coordinates ---
  app.post('/api/instructor/geocode-missing', { preHandler: instructorGuard }, async (request) => {
    const instructorId = request.authUser!.id;
    const ws = await loadInstructorWorkspace(instructorId);
    const result = await ensureMissingCoordinatesForInstructor({
      instructorId,
      branches: ws.branches,
      students: ws.students,
      instructorProfile: ws.instructorProfile,
      geocodingMode: ws.workRules.routingSettings.geocodingMode,
      maxItems: 30,
    });

    const [instructorProfile, branches, students, lessons] = await Promise.all([
      loadInstructorProfile(instructorId),
      loadInstructorBranches(instructorId),
      loadInstructorStudents(instructorId, ws.vehicles, ws.workRules),
      loadInstructorLessons(instructorId, ws.vehicles),
    ]);
    return {
      updatedBranches: result.updatedBranches,
      updatedStudents: result.updatedStudents,
      updatedInstructor: result.updatedInstructor,
      instructorProfile,
      branches,
      students,
      lessons,
    };
  });

  // --- Central OpenRouter AI Schedule Planner ---
  app.post('/api/instructor/ai/plan', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = aiPlanRequestSchema.safeParse(request.body);
    if (!parsed.success || parsed.data.rangeEnd < parsed.data.rangeStart) {
      return reply.code(400).send({ error: 'Ungültiger Planungszeitraum.' });
    }
    const instructorId = request.authUser!.id;
    const ws = await loadInstructorWorkspace(instructorId);

    const geoRes = await ensureMissingCoordinatesForInstructor({
      instructorId,
      branches: ws.branches,
      students: ws.students,
      instructorProfile: ws.instructorProfile,
      geocodingMode: ws.workRules.routingSettings.geocodingMode,
      maxItems: 15,
    });
    if (geoRes.updatedBranches > 0 || geoRes.updatedStudents > 0) {
      ws.lessons = await loadInstructorLessons(instructorId, ws.vehicles);
    }

    const proposal = await generateAiSchedulePlan({
      instructorId,
      rangeStart: parsed.data.rangeStart,
      rangeEnd: parsed.data.rangeEnd,
      instructorProfile: ws.instructorProfile,
      branches: ws.branches,
      vehicles: ws.vehicles,
      students: ws.students,
      selectedStudentIds: parsed.data.selectedStudentIds,
      workRules: ws.workRules,
      blockedPeriods: ws.blockedPeriods,
      existingLessons: ws.lessons,
      customInstruction: parsed.data.customInstruction,
      planningOptions: parsed.data.planningOptions ?? DEFAULT_AI_PLANNING_OPTIONS,
    });

    return reply.send(proposal);
  });

  // ── DSGVO: Datenexport, Anonymisierung, Aufbewahrungsfristen & Kontolöschung ──
  app.get('/api/instructor/data-export', { preHandler: instructorGuard }, async (request, reply) => {
    const instructorId = request.authUser!.id;
    const pool = getPool();

    const userRes = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      role: 'instructor';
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
       FROM users WHERE id = $1 AND role = 'instructor'`,
      [instructorId],
    );

    const userRow = userRes.rows[0];
    if (!userRow) {
      return reply.code(404).send({ error: 'Fahrlehrer-Konto nicht gefunden.' });
    }

    const [workspace, consentStatus] = await Promise.all([
      loadInstructorWorkspace(instructorId, pool),
      getUserConsentsAndStatus(
        instructorId,
        'instructor',
        { fullName: userRow.full_name, email: userRow.email },
        pool,
      ),
    ]);

    await recordSecurityAuditEvent({
      eventType: 'GDPR_DATA_EXPORTED',
      userId: instructorId,
      email: userRow.email,
      ip: extractClientIp(request),
      details: {
        role: 'instructor',
        studentCount: workspace.students.length,
        lessonCount: workspace.lessons.length,
      },
    });

    return reply.send({
      formatVersion: '1.0',
      exportedAt: new Date().toISOString(),
      account: {
        id: userRow.id,
        email: userRow.email,
        fullName: userRow.full_name,
        role: userRow.role,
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
    });
  });

  app.post(
    '/api/instructor/students/:id/anonymize',
    { preHandler: instructorGuard },
    async (request, reply) => {
      const id = (request.params as { id: string }).id;
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Fahrschüler-ID.' });
      }
      const instructorId = request.authUser!.id;

      const anonymized = await withTransaction(async (client) => {
        const exists = await client.query<{ id: string }>(
          "SELECT id FROM users WHERE id = $1 AND instructor_id = $2 AND role = 'student'",
          [id, instructorId],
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
                  updated_at = NOW()
            WHERE id = $3 AND instructor_id = $4 AND role = 'student'`,
          [anonLabel, anonCode, id, instructorId],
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
                  updated_at = NOW()
            WHERE student_id = $1 AND instructor_id = $2`,
          [id, instructorId],
        );

        return true;
      });

      if (!anonymized) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }

      await recordSecurityAuditEvent({
        eventType: 'STUDENT_ANONYMIZED',
        userId: instructorId,
        email: request.authUser!.email,
        ip: extractClientIp(request),
        details: { studentId: id },
      });

      return reply.send({
        ok: true,
        students: await loadInstructorStudents(instructorId),
        lessons: await loadInstructorLessons(instructorId),
      });
    },
  );

  app.get(
    '/api/instructor/retention/inactive-students',
    { preHandler: instructorGuard },
    async (request) => {
      const instructorId = request.authUser!.id;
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
          WHERE instructor_id = $1
            AND role = 'student'
            AND student_status IN ('completed', 'paused')
          ORDER BY updated_at ASC`,
        [instructorId, retentionMonths],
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
    { preHandler: instructorGuard },
    async (request, reply) => {
      const instructorId = request.authUser!.id;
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
          WHERE instructor_id = $1
            AND role = 'student'
            AND student_status IN ('completed', 'paused')
            AND updated_at < NOW() - ($2 * INTERVAL '1 month')
          RETURNING id`,
        [instructorId, retentionMonths],
      );
      const deletedCount = deleted.rowCount ?? deleted.rows.length;

      if (deletedCount > 0) {
        await recordSecurityAuditEvent({
          eventType: 'INACTIVE_STUDENTS_CLEANED',
          userId: instructorId,
          email: request.authUser!.email,
          ip: extractClientIp(request),
          details: { deletedStudents: deletedCount, retentionMonths, trigger: 'manual' },
        });
      }

      return reply.send({
        deletedCount,
        students: await loadInstructorStudents(instructorId),
        lessons: await loadInstructorLessons(instructorId),
      });
    },
  );

  app.delete('/api/instructor/account', { preHandler: instructorGuard }, async (request, reply) => {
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

    const instructorId = request.authUser!.id;
    const pool = getPool();
    const userRes = await pool.query<{ id: string; email: string; password_hash: string | null }>(
      "SELECT id, email, password_hash FROM users WHERE id = $1 AND role = 'instructor'",
      [instructorId],
    );
    const row = userRes.rows[0];
    if (!row || !row.password_hash) {
      return reply.code(404).send({ error: 'Fahrlehrer-Konto nicht gefunden.' });
    }

    const validPassword = await verifyPassword(parsed.data.password, row.password_hash);
    if (!validPassword) {
      return reply.code(401).send({ error: 'Das eingegebene Passwort ist nicht korrekt.' });
    }

    await pool.query("DELETE FROM users WHERE id = $1 AND role = 'instructor'", [instructorId]);

    await recordSecurityAuditEvent({
      eventType: 'ACCOUNT_SELF_DELETED',
      email: row.email,
      ip: extractClientIp(request),
      details: { deletedInstructorId: instructorId, role: 'instructor' },
    });

    return reply.send({
      ok: true,
      message: 'Ihr Fahrlehrer-Konto und alle zugehörigen Daten wurden unwiderruflich gelöscht.',
    });
  });
}
