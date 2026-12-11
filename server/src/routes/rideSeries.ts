import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { ScheduleConflictError, mapPgConflictError } from '../services/conflicts.js';
import { FahrlgLimitError } from '../services/fahrlgCompliance.js';
import { INSTRUCTOR_LESSON_STATUSES } from '../services/lessonStatus.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  cancelOrDeleteRideSeriesFuture,
  createRideSeries,
  previewRideSeries,
  updateRideSeriesFuture,
} from '../services/rideSeries.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import { ALL_CALENDAR_RIDE_CATEGORIES } from '../services/trainingRules.js';
import type { RideCategory } from '../types.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const seriesOccurrenceOverrideSchema = z.object({
  originalDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Ursprungsdatum bei Einzelanpassung.'),
  date: z.string().regex(ISO_DATE_RE, 'Ungültiges Zieldatum bei Einzelanpassung.'),
  startTime: z.string().regex(HHMM_RE, 'Ungültige Startzeit bei Einzelanpassung.'),
  endTime: z.string().regex(HHMM_RE, 'Ungültige Endzeit bei Einzelanpassung.'),
});

const seriesBaseSchema = z.object({
  studentId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  vehicleId: z.string().uuid().nullable().optional(),
  secondaryVehicleId: z.string().uuid().nullable().optional(),
  transmission: z.enum(['manual', 'automatic', 'mixed', 'none']).optional(),
  category: z
    .enum(ALL_CALENDAR_RIDE_CATEGORIES as ['regular', ...RideCategory[]])
    .default('regular'),
  startDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Startdatum.'),
  startTime: z.string().regex(HHMM_RE, 'Ungültige Startzeit.'),
  endTime: z.string().regex(HHMM_RE, 'Ungültige Endzeit.'),
  recurrenceIntervalWeeks: z.union([z.literal(1), z.literal(2)]).default(1),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
  occurrencesCount: z.coerce.number().int().min(1).max(12).optional(),
  untilDate: z.string().regex(ISO_DATE_RE).nullable().optional(),
  selectedDates: z.array(z.string().regex(ISO_DATE_RE)).max(12).optional(),
  occurrenceOverrides: z.array(seriesOccurrenceOverrideSchema).max(12).optional(),
  pickupType: z.enum(['home', 'branch', 'meeting_point', 'custom', 'handoff']).default('home'),
  pickupLabel: z.string().max(200).optional(),
  pickupAddress: z.string().max(300).optional(),
  pickupLat: z.number().finite().nullable().optional(),
  pickupLng: z.number().finite().nullable().optional(),
  dropoffType: z.enum(['home', 'branch', 'meeting_point', 'custom', 'handoff']).default('home'),
  dropoffLabel: z.string().max(200).optional(),
  dropoffAddress: z.string().max(300).optional(),
  dropoffLat: z.number().finite().nullable().optional(),
  dropoffLng: z.number().finite().nullable().optional(),
  lessonTopic: z.string().trim().max(250).nullable().optional(),
  internalNotes: z.string().trim().max(1500).nullable().optional(),
  aiNote: z.string().max(1200).nullable().optional(),
  isLocked: z.boolean().optional().default(true),
  status: z.enum(INSTRUCTOR_LESSON_STATUSES).optional(),
  isPublished: z.boolean().optional(),
  sendCreationEmail: z.boolean().optional(),
  confirmFahrlgOverride: z.boolean().optional(),
});

const seriesFutureUpdateSchema = z.object({
  anchorRideId: z.string().uuid(),
  studentId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  vehicleId: z.string().uuid().nullable().optional(),
  secondaryVehicleId: z.string().uuid().nullable().optional(),
  transmission: z.enum(['manual', 'automatic', 'mixed', 'none']).optional(),
  category: z
    .enum(ALL_CALENDAR_RIDE_CATEGORIES as ['regular', ...RideCategory[]])
    .default('regular'),
  date: z.string().regex(ISO_DATE_RE),
  startTime: z.string().regex(HHMM_RE),
  endTime: z.string().regex(HHMM_RE),
  pickupType: z.enum(['home', 'branch', 'meeting_point', 'custom', 'handoff']).default('home'),
  pickupLabel: z.string().max(200).optional(),
  pickupAddress: z.string().max(300).optional(),
  pickupLat: z.number().finite().nullable().optional(),
  pickupLng: z.number().finite().nullable().optional(),
  dropoffType: z.enum(['home', 'branch', 'meeting_point', 'custom', 'handoff']).default('home'),
  dropoffLabel: z.string().max(200).optional(),
  dropoffAddress: z.string().max(300).optional(),
  dropoffLat: z.number().finite().nullable().optional(),
  dropoffLng: z.number().finite().nullable().optional(),
  lessonTopic: z.string().trim().max(250).nullable().optional(),
  internalNotes: z.string().trim().max(1500).nullable().optional(),
  aiNote: z.string().max(1200).nullable().optional(),
  status: z.enum(INSTRUCTOR_LESSON_STATUSES).default('locked'),
  confirmFahrlgOverride: z.boolean().optional(),
});

const seriesCancelFutureSchema = z.object({
  anchorRideId: z.string().uuid(),
  mode: z.enum(['cancel', 'delete']).default('cancel'),
  cancelStatus: z.enum(['cancelled', 'cancelled_by_school']).optional().default('cancelled'),
  reason: z.string().trim().max(400).nullable().optional(),
  notifyStudent: z.boolean().optional().default(true),
});

/**
 * Registers endpoints for recurring `ride_series` preview, atomic creation, and future-scope mutations.
 */
export async function registerRideSeriesRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  const handlePreview = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const parsed = seriesBaseSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Serientermin-Daten.',
      });
    }
    try {
      const result = await previewRideSeries({
        schoolId: ctx.schoolId,
        instructorId: ctx.targetInstructorId!,
        input: parsed.data,
      });
      return reply.send(result);
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Serien-Vorschau fehlgeschlagen.',
      });
    }
  };

  const handleCreate = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const parsed = seriesBaseSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Serientermin-Daten.',
      });
    }
    try {
      const result = await createRideSeries({
        schoolId: ctx.schoolId,
        instructorId: ctx.targetInstructorId!,
        callerUserId: ctx.authUser.id,
        callerIp: extractClientIp(request),
        input: parsed.data,
      });
      return reply.code(201).send(result);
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
        error: err instanceof Error ? err.message : 'Serientermin konnte nicht angelegt werden.',
      });
    }
  };

  const handleUpdateFuture = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const { seriesId } = request.params as { seriesId: string };
    const parsed = seriesFutureUpdateSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(seriesId).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success
          ? 'Ungültige Serien-ID.'
          : parsed.error.issues[0]?.message || 'Ungültige Serien-Änderung.',
      });
    }
    try {
      const result = await updateRideSeriesFuture({
        schoolId: ctx.schoolId,
        instructorId: ctx.targetInstructorId!,
        seriesId,
        anchorRideId: parsed.data.anchorRideId,
        callerUserId: ctx.authUser.id,
        callerIp: extractClientIp(request),
        input: parsed.data,
      });
      return reply.send(result);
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
        error: err instanceof Error ? err.message : 'Serientermine konnten nicht aktualisiert werden.',
      });
    }
  };

  const handleCancelFuture = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const { seriesId } = request.params as { seriesId: string };
    const parsed = seriesCancelFutureSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(seriesId).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Serien-Stornierungsanfrage.' });
    }
    try {
      const result = await cancelOrDeleteRideSeriesFuture({
        schoolId: ctx.schoolId,
        instructorId: ctx.targetInstructorId!,
        seriesId,
        anchorRideId: parsed.data.anchorRideId,
        mode: parsed.data.mode,
        cancelStatus: parsed.data.cancelStatus,
        reason: parsed.data.reason,
        notifyStudent: parsed.data.notifyStudent,
        callerUserId: ctx.authUser.id,
        callerIp: extractClientIp(request),
      });
      return reply.send(result);
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
      return reply.code(statusCode).send({
        error: err instanceof Error ? err.message : 'Serientermine konnten nicht storniert werden.',
      });
    }
  };

  app.post('/api/rides/series/preview', { preHandler: staffGuard }, handlePreview);
  app.post('/api/instructor/rides/series/preview', { preHandler: staffGuard }, handlePreview);
  app.post('/api/rides/series', { preHandler: staffGuard }, handleCreate);
  app.post('/api/instructor/rides/series', { preHandler: staffGuard }, handleCreate);
  app.put('/api/rides/series/:seriesId/future', { preHandler: staffGuard }, handleUpdateFuture);
  app.put('/api/instructor/rides/series/:seriesId/future', { preHandler: staffGuard }, handleUpdateFuture);
  app.post('/api/rides/series/:seriesId/cancel-future', { preHandler: staffGuard }, handleCancelFuture);
  app.post('/api/instructor/rides/series/:seriesId/cancel-future', { preHandler: staffGuard }, handleCancelFuture);
}
