import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { ScheduleConflictError, mapPgConflictError } from '../services/conflicts.js';
import { FahrlgLimitError } from '../services/fahrlgCompliance.js';
import {
  applyInstructorAbsence,
  previewInstructorAbsence,
} from '../services/instructorAbsence.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const absenceWindowBaseSchema = z.object({
  startDate: z.string().regex(ISO_DATE_RE).optional(),
  endDate: z.string().regex(ISO_DATE_RE).optional(),
  startTime: z.string().regex(HHMM_RE).optional(),
  endTime: z.string().regex(HHMM_RE).optional(),
  startDatetime: z.string().min(10).max(60).optional(),
  endDatetime: z.string().min(10).max(60).optional(),
});

const previewSchema = absenceWindowBaseSchema.refine(
  (v) => Boolean(v.startDate || v.startDatetime),
  { message: 'Bitte Startdatum oder Startzeitpunkt angeben.' },
);

const applyDecisionSchema = z.object({
  rideId: z.string().uuid(),
  action: z.enum(['reassign', 'cancel_by_school', 'keep']),
  substituteInstructorId: z.string().uuid().nullable().optional(),
  vehicleId: z.string().uuid().nullable().optional(),
  secondaryVehicleId: z.string().uuid().nullable().optional(),
});

const applySchema = absenceWindowBaseSchema
  .extend({
    studentNote: z.string().trim().max(400).nullable().optional(),
    blockTitle: z.string().trim().max(140).nullable().optional(),
    createAbsenceBlock: z.boolean().optional().default(true),
    notifyStudents: z.boolean().optional().default(true),
    confirmFahrlgOverride: z.boolean().optional().default(false),
    decisions: z.array(applyDecisionSchema).max(100),
  })
  .refine((v) => Boolean(v.startDate || v.startDatetime), {
    message: 'Bitte Startdatum oder Startzeitpunkt angeben.',
  });

/**
 * Registers endpoints for instructor sick/absence substitution analysis and atomic batch reassignment.
 */
export async function registerInstructorAbsenceRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'dispatcher', 'instructor');

  app.post(
    '/api/instructors/:id/absence-preview',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Fahrlehrer-ID.' });
      }
      if (ctx.authUser.role === 'instructor' && ctx.authUser.id !== id) {
        return reply.code(403).send({
          error: 'Fahrlehrer dürfen den Ausfall-Assistenten nur für ihr eigenes Profil ausführen.',
        });
      }

      const parsed = previewSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültiger Ausfallzeitraum.',
        });
      }

      try {
        const preview = await previewInstructorAbsence({
          schoolId: ctx.schoolId,
          absentInstructorId: id,
          windowInput: parsed.data,
        });
        return reply.send(preview);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Vorschau fehlgeschlagen.';
        return reply.code(msg.includes('nicht zu dieser Fahrschule') ? 404 : 400).send({ error: msg });
      }
    },
  );

  app.post(
    '/api/instructors/:id/absence-apply',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Fahrlehrer-ID.' });
      }
      if (ctx.authUser.role === 'instructor' && ctx.authUser.id !== id) {
        return reply.code(403).send({
          error: 'Fahrlehrer dürfen Vertretungen nur für ihren eigenen Ausfall anwenden.',
        });
      }

      const parsed = applySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Vertretungs-Entscheidungen.',
        });
      }

      try {
        const result = await applyInstructorAbsence({
          schoolId: ctx.schoolId,
          absentInstructorId: id,
          callerUserId: ctx.authUser.id,
          callerIp: extractClientIp(request),
          payload: parsed.data,
        });
        return reply.send(result);
      } catch (err) {
        if (err instanceof ScheduleConflictError) {
          return reply.code(409).send({ error: err.message, code: err.code });
        }
        if (err instanceof FahrlgLimitError) {
          return reply.code(409).send({
            error: err.message,
            code: err.code,
            fahrlg: err.details,
          });
        }
        const pgConf = mapPgConflictError(err);
        if (pgConf) {
          return reply.code(409).send({ error: pgConf.message, code: pgConf.code });
        }
        const statusCode = (err as { statusCode?: number })?.statusCode ?? 400;
        return reply.code(statusCode).send({
          error: err instanceof Error ? err.message : 'Vertretungs-Aktion fehlgeschlagen.',
        });
      }
    },
  );
}
