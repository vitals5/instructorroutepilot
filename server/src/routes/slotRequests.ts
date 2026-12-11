import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { ScheduleConflictError, mapPgConflictError } from '../services/conflicts.js';
import { FahrlgLimitError } from '../services/fahrlgCompliance.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  approveSlotRequest,
  bookOpenBookingSlotAtomic,
  createOpenBookingSlot,
  createStudentSlotRequest,
  deleteOpenBookingSlot,
  listOpenBookingSlots,
  listSchoolSlotRequestsWithFeasibility,
  listStudentEligibleOpenBookingSlots,
  listStudentSlotRequests,
  rejectSlotRequest,
  withdrawStudentSlotRequest,
} from '../services/slotRequests.js';
import { ALL_LICENSE_CLASSES, ALL_RIDE_CATEGORIES } from '../services/trainingRules.js';
import type { LicenseClass, RideCategory, SlotRequestStatus } from '../types.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const createOpenSlotSchema = z.object({
  slotDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Datum.'),
  startTime: z.string().regex(HHMM_RE, 'Ungültige Startzeit.'),
  endTime: z.string().regex(HHMM_RE, 'Ungültige Endzeit.'),
  branchId: z.string().uuid().nullable().optional(),
  vehicleId: z.string().uuid().nullable().optional(),
  secondaryVehicleId: z.string().uuid().nullable().optional(),
  category: z.enum(ALL_RIDE_CATEGORIES as ['regular', ...RideCategory[]]).default('regular'),
  allowedLicenseClasses: z
    .array(z.enum(ALL_LICENSE_CLASSES as ['B', ...LicenseClass[]]))
    .nullable()
    .optional(),
  pickupNote: z.string().trim().max(240).nullable().optional(),
});

const createStudentSlotRequestSchema = z.object({
  instructorId: z.string().uuid().nullable().optional(),
  requestedDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Wunschdatum.'),
  windowStart: z.string().regex(HHMM_RE, 'Ungültige Startzeit.'),
  windowEnd: z.string().regex(HHMM_RE, 'Ungültige Endzeit.'),
  preferredDurationMin: z.coerce.number().int().min(45).max(180).default(90),
  category: z.enum(ALL_RIDE_CATEGORIES as ['regular', ...RideCategory[]]).default('regular'),
  pickupType: z.enum(['home', 'branch', 'meeting_point', 'custom']).default('home'),
  pickupLabel: z.string().trim().max(200).nullable().optional(),
  pickupAddress: z.string().trim().max(300).nullable().optional(),
  studentNote: z.string().trim().max(400).nullable().optional(),
});

const approveSlotRequestSchema = z.object({
  instructorId: z.string().uuid().optional(),
  date: z.string().regex(ISO_DATE_RE).optional(),
  startTime: z.string().regex(HHMM_RE).optional(),
  endTime: z.string().regex(HHMM_RE).optional(),
  vehicleId: z.string().uuid().nullable().optional(),
  secondaryVehicleId: z.string().uuid().nullable().optional(),
  category: z.enum(ALL_RIDE_CATEGORIES as ['regular', ...RideCategory[]]).optional(),
  lessonTopic: z.string().trim().max(250).nullable().optional(),
  decisionNote: z.string().trim().max(400).nullable().optional(),
  confirmFahrlgOverride: z.boolean().optional(),
});

const rejectSlotRequestSchema = z.object({
  decisionNote: z.string().trim().max(400).nullable().optional(),
});

export async function registerSlotRequestRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');
  const studentGuard = requireRole('student');

  app.get('/api/open-slots', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;
    const query = (request.query ?? {}) as { includePast?: string; instructorId?: string };
    const slots = await listOpenBookingSlots({
      schoolId: ctx.schoolId,
      instructorId: ctx.canSwitchInstructor ? query.instructorId ?? null : ctx.authUser.id,
      includePast: query.includePast === 'true',
    });
    return reply.send({ slots });
  });

  app.post('/api/open-slots', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: true,
    });
    if (!ctx) return;
    const parsed = createOpenSlotSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Daten für offenen Buchungs-Slot.',
      });
    }
    try {
      const slot = await createOpenBookingSlot({
        schoolId: ctx.schoolId,
        instructorId: ctx.targetInstructorId!,
        callerUserId: ctx.authUser.id,
        callerIp: extractClientIp(request),
        input: parsed.data,
      });
      return reply.code(201).send({ slot });
    } catch (err) {
      if (err instanceof ScheduleConflictError) {
        return reply.code(409).send({ error: err.message, code: err.code });
      }
      if (err instanceof FahrlgLimitError) {
        return reply.code(409).send({ error: err.message, code: err.code, fahrlg: err.details });
      }
      const pgConf = mapPgConflictError(err);
      if (pgConf) {
        return reply.code(409).send({ error: pgConf.message, code: pgConf.code });
      }
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
      return reply.code(statusCode).send({
        error: err instanceof Error ? err.message : 'Offener Buchungs-Slot konnte nicht erstellt werden.',
      });
    }
  });

  app.delete('/api/open-slots/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Slot-ID.' });
    }
    try {
      await deleteOpenBookingSlot({
        schoolId: ctx.schoolId,
        slotId: id,
        restrictToInstructorId: ctx.canSwitchInstructor ? null : ctx.authUser.id,
      });
      return reply.send({ ok: true });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
      return reply.code(statusCode).send({
        error: err instanceof Error ? err.message : 'Buchungs-Slot konnte nicht entfernt werden.',
      });
    }
  });

  app.get('/api/slot-requests', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;
    const query = (request.query ?? {}) as { status?: SlotRequestStatus | 'all' };
    const requests = await listSchoolSlotRequestsWithFeasibility({
      schoolId: ctx.schoolId,
      instructorId: ctx.canSwitchInstructor ? ctx.targetInstructorId : ctx.authUser.id,
      status: query.status ?? 'all',
    });
    return reply.send({ requests });
  });

  app.post('/api/slot-requests/:id/approve', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;
    const { id } = request.params as { id: string };
    const parsed = approveSlotRequestSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success
          ? 'Ungültige Anfrage-ID.'
          : parsed.error.issues[0]?.message || 'Ungültige Übernahme-Parameter.',
      });
    }
    try {
      const res = await approveSlotRequest({
        schoolId: ctx.schoolId,
        callerUserId: ctx.authUser.id,
        callerIp: extractClientIp(request),
        requestId: id,
        restrictToInstructorId: ctx.canSwitchInstructor ? null : ctx.authUser.id,
        overrides: parsed.data,
      });
      return reply.send(res);
    } catch (err) {
      if (err instanceof ScheduleConflictError) {
        return reply.code(409).send({ error: err.message, code: err.code });
      }
      if (err instanceof FahrlgLimitError) {
        return reply.code(409).send({ error: err.message, code: err.code, fahrlg: err.details });
      }
      const pgConf = mapPgConflictError(err);
      if (pgConf) {
        return reply.code(409).send({ error: pgConf.message, code: pgConf.code });
      }
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
      return reply.code(statusCode).send({
        error: err instanceof Error ? err.message : 'Terminwunsch konnte nicht übernommen werden.',
      });
    }
  });

  app.post('/api/slot-requests/:id/reject', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;
    const { id } = request.params as { id: string };
    const parsed = rejectSlotRequestSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Anfrage.' });
    }
    try {
      const slotRequest = await rejectSlotRequest({
        schoolId: ctx.schoolId,
        callerUserId: ctx.authUser.id,
        callerIp: extractClientIp(request),
        requestId: id,
        restrictToInstructorId: ctx.canSwitchInstructor ? null : ctx.authUser.id,
        decisionNote: parsed.data.decisionNote,
      });
      return reply.send({ slotRequest });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
      return reply.code(statusCode).send({
        error: err instanceof Error ? err.message : 'Terminwunsch konnte nicht abgelehnt werden.',
      });
    }
  });

  // ────────────────────── Student Self-Service Routes ──────────────────────

  app.get('/api/student/open-slots', { preHandler: studentGuard }, async (request, reply) => {
    const student = request.authUser!;
    const schoolId = student.schoolId ?? student.instructorId;
    if (!schoolId) {
      return reply.send({ slots: [] });
    }
    const slots = await listStudentEligibleOpenBookingSlots({
      schoolId,
      studentId: student.id,
    });
    return reply.send({ slots });
  });

  app.post('/api/student/open-slots/:id/book', { preHandler: studentGuard }, async (request, reply) => {
    const student = request.authUser!;
    const schoolId = student.schoolId ?? student.instructorId;
    const { id } = request.params as { id: string };
    if (!schoolId || !z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Slot-Buchungsanfrage.' });
    }
    try {
      const res = await bookOpenBookingSlotAtomic({
        schoolId,
        studentId: student.id,
        slotId: id,
        callerIp: extractClientIp(request),
      });
      return reply.code(201).send(res);
    } catch (err) {
      if (err instanceof ScheduleConflictError) {
        return reply.code(409).send({ error: err.message, code: err.code });
      }
      if (err instanceof FahrlgLimitError) {
        return reply.code(409).send({ error: err.message, code: err.code, fahrlg: err.details });
      }
      const pgConf = mapPgConflictError(err);
      if (pgConf) {
        return reply.code(409).send({ error: pgConf.message, code: pgConf.code });
      }
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
      return reply.code(statusCode).send({
        error: err instanceof Error ? err.message : 'Der offene Slot konnte nicht gebucht werden.',
      });
    }
  });

  app.get('/api/student/slot-requests', { preHandler: studentGuard }, async (request, reply) => {
    const student = request.authUser!;
    const schoolId = student.schoolId ?? student.instructorId;
    if (!schoolId) {
      return reply.send({ requests: [] });
    }
    const requests = await listStudentSlotRequests({
      schoolId,
      studentId: student.id,
    });
    return reply.send({ requests });
  });

  app.post('/api/student/slot-requests', { preHandler: studentGuard }, async (request, reply) => {
    const student = request.authUser!;
    const schoolId = student.schoolId ?? student.instructorId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const parsed = createStudentSlotRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Terminwunsch-Daten.',
      });
    }
    try {
      const slotRequest = await createStudentSlotRequest({
        schoolId,
        studentId: student.id,
        callerIp: extractClientIp(request),
        input: parsed.data,
      });
      return reply.code(201).send({ slotRequest });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
      return reply.code(statusCode).send({
        error: err instanceof Error ? err.message : 'Terminwunsch konnte nicht gesendet werden.',
      });
    }
  });

  app.delete('/api/student/slot-requests/:id', { preHandler: studentGuard }, async (request, reply) => {
    const student = request.authUser!;
    const schoolId = student.schoolId ?? student.instructorId;
    const { id } = request.params as { id: string };
    if (!schoolId || !z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Anfrage-ID.' });
    }
    try {
      const slotRequest = await withdrawStudentSlotRequest({
        schoolId,
        studentId: student.id,
        requestId: id,
      });
      return reply.send({ slotRequest });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
      return reply.code(statusCode).send({
        error: err instanceof Error ? err.message : 'Terminwunsch konnte nicht zurückgezogen werden.',
      });
    }
  });
}
