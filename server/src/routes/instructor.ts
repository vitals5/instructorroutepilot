import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { hashPassword } from '../services/crypto.js';
import { formatAddress, parseSingleLineAddress } from '../services/distance.js';
import { INSTRUCTOR_LESSON_STATUSES } from '../services/lessonStatus.js';
import { generateAiSchedulePlan } from '../services/openrouter.js';
import {
  ensureMissingCoordinatesForInstructor,
  geocodeAddressServer,
  geocodeFreeformAddressServer,
  resolveAvailabilityOverrideCoords,
} from '../services/routing.js';
import { resolveRequiredVehicle } from '../services/vehicles.js';
import {
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorLessons,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadInstructorWorkspace,
} from '../services/workspace.js';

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

const vehicleSchema = z.object({
  code: z.string().min(1).max(40),
  label: z.string().min(1).max(120),
  transmission: z.enum(['manual', 'automatic']),
  isDefaultForTransmission: z.boolean().default(false),
  isActive: z.boolean().default(true),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0f766e'),
});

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
  password: z.string().min(8).max(128).optional(),
  homeAddress: z.string().max(300).optional(),
  homeStreet: z.string().max(200).default(''),
  homePostalCode: z.string().max(20).default(''),
  homeCity: z.string().max(120).default(''),
  homeLat: z.number().finite().nullable().optional(),
  homeLng: z.number().finite().nullable().optional(),
  defaultBranchId: z.string().uuid().nullable().optional(),
  licenseClass: z.enum(['B', 'B197', 'B78']).default('B'),
  completedLessonsCount: z.number().int().min(0).max(500).default(0),
  vehicleOverrideId: z.string().uuid().nullable().optional(),
  transmissionOverride: z.enum(['manual', 'automatic']).nullable().optional(),
  desiredLessonsPerWeek: z.number().int().min(0).max(20).default(2),
  lessonDurationMin: z.union([z.literal(45), z.literal(90), z.literal(135)]).default(45),
  studentStatus: z.enum(['active', 'paused', 'completed']).default('active'),
  notes: z.string().max(1000).nullable().optional(),
  isActive: z.boolean().default(true),
  availabilities: z.array(availabilitySlotSchema).optional(),
});

const lessonSchema = z.object({
  studentId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  vehicleId: z.string().uuid().nullable().optional(),
  transmission: z.enum(['manual', 'automatic']).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  pickupType: z.enum(['home', 'branch', 'custom', 'handoff']).default('home'),
  pickupLabel: z.string().max(200).default(''),
  pickupAddress: z.string().max(300).default(''),
  pickupLat: z.number().finite().nullable().optional(),
  pickupLng: z.number().finite().nullable().optional(),
  dropoffType: z.enum(['home', 'branch', 'custom', 'handoff']).default('home'),
  dropoffLabel: z.string().max(200).default(''),
  dropoffAddress: z.string().max(300).default(''),
  dropoffLat: z.number().finite().nullable().optional(),
  dropoffLng: z.number().finite().nullable().optional(),
  estimatedDeadheadMin: z.number().int().min(0).max(300).default(0),
  estimatedDeadheadKm: z.number().min(0).max(500).default(0),
  status: z.enum(['draft', 'confirmed', 'locked', 'cancelled']).default('confirmed'),
  aiNote: z.string().max(1200).nullable().optional(),
  source: z.enum(['manual', 'ai']).default('manual'),
});

const aiPlanRequestSchema = z.object({
  rangeStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rangeEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  selectedStudentIds: z.array(z.string().uuid()).optional(),
  customInstruction: z.string().max(1200).optional(),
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
             AND (pickup_lat IS NULL OR pickup_lng IS NULL OR ($5::boolean AND status <> 'cancelled'))`,
          [resolved.lat, resolved.lng, instructorId, id, resolved.addressChanged],
        );
        await client.query(
          `UPDATE planned_rides SET dropoff_lat = $1, dropoff_lng = $2, updated_at = NOW()
           WHERE instructor_id = $3 AND branch_id = $4 AND dropoff_type = 'branch'
             AND (dropoff_lat IS NULL OR dropoff_lng IS NULL OR ($5::boolean AND status <> 'cancelled'))`,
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

  // --- Vehicles (RMB 828 Schalter / RMB 833 Automatik / etc.) ---
  app.post('/api/instructor/vehicles', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = vehicleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Fahrzeugdaten.' });
    }
    const instructorId = request.authUser!.id;
    const d = parsed.data;
    await withTransaction(async (client) => {
      if (d.isDefaultForTransmission) {
        await client.query(
          'UPDATE vehicles SET is_default_for_transmission = FALSE WHERE instructor_id = $1 AND transmission = $2',
          [instructorId, d.transmission],
        );
      }
      await client.query(
        `INSERT INTO vehicles (
           instructor_id, code, label, transmission, is_default_for_transmission, is_active, color
         ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          instructorId,
          d.code.trim(),
          d.label.trim(),
          d.transmission,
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
    const ok = await withTransaction(async (client) => {
      if (d.isDefaultForTransmission) {
        await client.query(
          'UPDATE vehicles SET is_default_for_transmission = FALSE WHERE instructor_id = $1 AND transmission = $2',
          [instructorId, d.transmission],
        );
      }
      const res = await client.query(
        `UPDATE vehicles
         SET code=$1, label=$2, transmission=$3, is_default_for_transmission=$4, is_active=$5, color=$6
         WHERE id=$7 AND instructor_id=$8`,
        [
          d.code.trim(),
          d.label.trim(),
          d.transmission,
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
         federal_state, b197_manual_from_lesson, b197_manual_lesson_count, routing_settings
       ) VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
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
         routing_settings = EXCLUDED.routing_settings`,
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

  // --- Students (including license class, vehicle override, & optional login credentials) ---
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

    await withTransaction(async (client) => {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO users (
           email, password_hash, role, full_name, short_code, phone, instructor_id,
           home_street, home_postal_code, home_city, home_lat, home_lng,
           default_branch_id, license_class, completed_lessons_count,
           vehicle_override_id, transmission_override, desired_lessons_per_week,
           lesson_duration_min, student_status, notes, is_active
         ) VALUES (
           $1,$2,'student',$3,$4,$5,$6,
           $7,$8,$9,$10,$11,
           $12,$13,$14,
           $15,$16,$17,
           $18,$19,$20,$21
         ) RETURNING id`,
        [
          cleanEmail,
          d.password ? hashPassword(d.password) : null,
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
          d.completedLessonsCount,
          d.vehicleOverrideId ?? null,
          d.transmissionOverride ?? null,
          d.desiredLessonsPerWeek,
          d.lessonDurationMin,
          d.studentStatus,
          d.notes?.trim() || null,
          d.isActive,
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
    });

    return reply.code(201).send({ students: await loadInstructorStudents(instructorId) });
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
    }>(
      `SELECT id, password_hash, home_street, home_postal_code, home_city, home_lat, home_lng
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

    const nextPasswordHash = d.password
      ? hashPassword(d.password)
      : cleanEmail
        ? cur.password_hash
        : null;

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

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE users SET
           email = $1,
           password_hash = $2,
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
           vehicle_override_id = $14,
           transmission_override = $15,
           desired_lessons_per_week = $16,
           lesson_duration_min = $17,
           student_status = $18,
           notes = $19,
           is_active = $20,
           updated_at = NOW()
         WHERE id = $21 AND instructor_id = $22`,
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
          d.completedLessonsCount,
          d.vehicleOverrideId ?? null,
          d.transmissionOverride ?? null,
          d.desiredLessonsPerWeek,
          d.lessonDurationMin,
          d.studentStatus,
          d.notes?.trim() || null,
          d.isActive,
          id,
          instructorId,
        ],
      );

      if (resolved.lat !== null && resolved.lng !== null) {
        await client.query(
          `UPDATE planned_rides SET pickup_lat = $1, pickup_lng = $2, updated_at = NOW()
           WHERE instructor_id = $3 AND student_id = $4 AND pickup_type = 'home'
             AND (pickup_lat IS NULL OR pickup_lng IS NULL OR ($5::boolean AND status <> 'cancelled'))`,
          [resolved.lat, resolved.lng, instructorId, id, resolved.addressChanged],
        );
        await client.query(
          `UPDATE planned_rides SET dropoff_lat = $1, dropoff_lng = $2, updated_at = NOW()
           WHERE instructor_id = $3 AND student_id = $4 AND dropoff_type = 'home'
             AND (dropoff_lat IS NULL OR dropoff_lng IS NULL OR ($5::boolean AND status <> 'cancelled'))`,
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

    const [students, lessons] = await Promise.all([
      loadInstructorStudents(instructorId),
      loadInstructorLessons(instructorId),
    ]);
    return reply.send({ students, lessons });
  });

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
      lessonOverrideTransmission: d.transmission ?? null,
    });

    const branch =
      (d.branchId ? branches.find((b) => b.id === d.branchId) : undefined) ??
      (student.defaultBranchId ? branches.find((b) => b.id === student.defaultBranchId) : undefined);

    const [sh, sm] = d.startTime.split(':').map(Number);
    const [eh, em] = d.endTime.split(':').map(Number);
    const durationMin = Math.max(15, eh * 60 + em - (sh * 60 + sm));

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
      const isCustom = type === 'custom' || type === 'handoff';
      const address =
        rawAddress.trim() ||
        (isCustom ? '' : type === 'branch' ? branchAddressStr : homeAddressStr);
      const label =
        rawLabel.trim() ||
        (type === 'branch' && branch
          ? branch.name
          : isCustom
            ? address || customFallbackLabel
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
      (d.dropoffType === 'custom' || d.dropoffType === 'handoff') &&
      d.dropoffAddress.trim() &&
      d.dropoffAddress.trim() === pickup.address &&
      d.dropoffLat == null &&
      d.dropoffLng == null &&
      pickup.lat !== null &&
      pickup.lng !== null;
    const dropoff = dropoffSameCustom
      ? {
          label: d.dropoffLabel.trim() || pickup.address || 'Abweichender Zielort',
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
      transmission: resolvedVeh.transmission,
      durationMin,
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

  app.post('/api/instructor/lessons', { preHandler: instructorGuard }, async (request, reply) => {
    const parsed = lessonSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Fahrtdaten.' });
    }
    const instructorId = request.authUser!.id;
    const d = parsed.data;
    const hydrated = await resolveLessonPayload(instructorId, d);
    if (!hydrated) return reply.code(400).send({ error: 'Fahrschüler gehört nicht zu diesem Fahrlehrer.' });

    await getPool().query(
      `INSERT INTO planned_rides (
         instructor_id, student_id, branch_id, vehicle_id, transmission,
         lesson_date, start_time, end_time, duration_min,
         pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
         dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
         estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24
       )`,
      [
        instructorId,
        d.studentId,
        hydrated.branchId,
        hydrated.vehicleId,
        hydrated.transmission,
        d.date,
        d.startTime,
        d.endTime,
        hydrated.durationMin,
        d.pickupType,
        hydrated.pickupLabel,
        hydrated.pickupAddress,
        hydrated.pickupLat,
        hydrated.pickupLng,
        d.dropoffType,
        hydrated.dropoffLabel,
        hydrated.dropoffAddress,
        hydrated.dropoffLat,
        hydrated.dropoffLng,
        d.estimatedDeadheadMin,
        d.estimatedDeadheadKm,
        d.status,
        d.aiNote ?? null,
        d.source,
      ],
    );

    return reply.code(201).send({ lessons: await loadInstructorLessons(instructorId) });
  });

  app.post('/api/instructor/lessons/batch', { preHandler: instructorGuard }, async (request, reply) => {
    const batchSchema = z.object({
      lessons: z.array(lessonSchema).min(1).max(80),
      status: z.enum(['draft', 'confirmed', 'locked']).optional(),
    });
    const parsed = batchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Batch-Fahrtdaten.' });
    }
    const instructorId = request.authUser!.id;
    const items = parsed.data.lessons;

    const prepared: Array<{
      item: z.infer<typeof lessonSchema>;
      h: NonNullable<Awaited<ReturnType<typeof resolveLessonPayload>>>;
    }> = [];
    for (const item of items) {
      const h = await resolveLessonPayload(instructorId, item);
      if (!h) return reply.code(400).send({ error: 'Ungültiger Fahrschüler in Auswahl.' });
      prepared.push({ item, h });
    }

    await withTransaction(async (client) => {
      for (const { item, h } of prepared) {
        await client.query(
          `INSERT INTO planned_rides (
             instructor_id, student_id, branch_id, vehicle_id, transmission,
             lesson_date, start_time, end_time, duration_min,
             pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
             dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
             estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24
           )`,
          [
            instructorId,
            item.studentId,
            h.branchId,
            h.vehicleId,
            h.transmission,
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
            parsed.data.status ?? item.status,
            item.aiNote ?? null,
            item.source,
          ],
        );
      }
    });

    return reply.code(201).send({ lessons: await loadInstructorLessons(instructorId) });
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

    const res = await getPool().query(
      `UPDATE planned_rides SET
         student_id=$1, branch_id=$2, vehicle_id=$3, transmission=$4,
         lesson_date=$5, start_time=$6, end_time=$7, duration_min=$8,
         pickup_type=$9, pickup_label=$10, pickup_address=$11, pickup_lat=$12, pickup_lng=$13,
         dropoff_type=$14, dropoff_label=$15, dropoff_address=$16, dropoff_lat=$17, dropoff_lng=$18,
         estimated_deadhead_min=$19, estimated_deadhead_km=$20, status=$21, ai_note=$22, source=$23,
         updated_at=NOW()
       WHERE id=$24 AND instructor_id=$25`,
      [
        d.studentId,
        h.branchId,
        h.vehicleId,
        h.transmission,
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
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    return reply.send({ lessons: await loadInstructorLessons(instructorId) });
  });

  app.patch('/api/instructor/lessons/:id/status', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const statusSchema = z.object({
      status: z.enum(INSTRUCTOR_LESSON_STATUSES),
    });
    const parsed = statusSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültiger Termin-Status.' });
    }
    const instructorId = request.authUser!.id;
    const res = await getPool().query(
      `UPDATE planned_rides
       SET status = $1, updated_at = NOW()
       WHERE id = $2 AND instructor_id = $3`,
      [parsed.data.status, id, instructorId],
    );
    if (res.rowCount === 0) {
      return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    }
    return reply.send({ lessons: await loadInstructorLessons(instructorId) });
  });

  app.delete('/api/instructor/lessons/:id', { preHandler: instructorGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Fahrt-ID.' });
    }
    const instructorId = request.authUser!.id;
    const res = await getPool().query(
      'DELETE FROM planned_rides WHERE id = $1 AND instructor_id = $2',
      [id, instructorId],
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Fahrt nicht gefunden.' });
    return reply.send({ lessons: await loadInstructorLessons(instructorId) });
  });

  // --- Batch Geocoding for Missing Coordinates ---
  app.post('/api/instructor/geocode-missing', { preHandler: instructorGuard }, async (request) => {
    const instructorId = request.authUser!.id;
    const ws = await loadInstructorWorkspace(instructorId);
    const result = await ensureMissingCoordinatesForInstructor({
      instructorId,
      branches: ws.branches,
      students: ws.students,
      geocodingMode: ws.workRules.routingSettings.geocodingMode,
      maxItems: 30,
    });

    const [branches, students, lessons] = await Promise.all([
      loadInstructorBranches(instructorId),
      loadInstructorStudents(instructorId, ws.vehicles, ws.workRules),
      loadInstructorLessons(instructorId, ws.vehicles),
    ]);
    return {
      updatedBranches: result.updatedBranches,
      updatedStudents: result.updatedStudents,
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
      branches: ws.branches,
      vehicles: ws.vehicles,
      students: ws.students,
      selectedStudentIds: parsed.data.selectedStudentIds,
      workRules: ws.workRules,
      blockedPeriods: ws.blockedPeriods,
      existingLessons: ws.lessons,
      customInstruction: parsed.data.customInstruction,
    });

    return reply.send(proposal);
  });
}
