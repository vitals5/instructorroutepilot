import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { extractClientIp } from '../services/rateLimit.js';
import { publishRidesAndNotify } from '../services/ridePublish.js';
import { isInstructorCapableRole } from '../services/roles.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';

const publishRidesSchema = z
  .object({
    rideIds: z.array(z.string().uuid()).min(1).max(200).optional(),
    planBatchId: z.string().uuid().optional(),
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    instructorId: z.string().uuid().optional(),
    publishAllUnpublished: z.boolean().optional(),
    sendNotifications: z.boolean().optional().default(true),
  })
  .refine(
    (v) =>
      Boolean(v.rideIds?.length) ||
      Boolean(v.planBatchId) ||
      Boolean(v.periodStart) ||
      Boolean(v.periodEnd) ||
      Boolean(v.instructorId) ||
      v.publishAllUnpublished === true,
    {
      message:
        'Bitte wählen Sie mindestens ein Freigabe-Kriterium (Termine, Zeitraum, Batch oder alle Entwürfe).',
    },
  );

/**
 * Publishes draft schedule blocks/rides (`is_published = TRUE`) and queues bundled
 * weekly-plan student notifications.
 */
export async function registerRidePublishRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  const handlePublish = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = publishRidesSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Freigabe-Anfrage.',
      });
    }
    const payload = parsed.data;

    if (
      ctx.authUser.role === 'instructor' &&
      payload.instructorId &&
      payload.instructorId !== ctx.authUser.id
    ) {
      return reply.code(403).send({
        error: 'Als Fahrlehrer können Sie nur Ihre eigenen Entwürfe freigeben.',
      });
    }

    if (payload.instructorId && ctx.authUser.role !== 'instructor') {
      const check = await getPool().query<{
        id: string;
        school_id: string | null;
        role: string;
      }>('SELECT id, school_id, role FROM users WHERE id = $1 LIMIT 1', [
        payload.instructorId,
      ]);
      const inst = check.rows[0];
      if (!inst || inst.school_id !== ctx.schoolId || !isInstructorCapableRole(inst.role)) {
        return reply.code(403).send({
          error: 'Ausgewählter Fahrlehrer gehört nicht zu dieser Fahrschule.',
        });
      }
    }

    const res = await publishRidesAndNotify({
      schoolId: ctx.schoolId,
      callerUserId: ctx.authUser.id,
      callerRole: ctx.authUser.role,
      callerIp: extractClientIp(request),
      targetInstructorId: ctx.targetInstructorId,
      payload,
    });

    return reply.send(res);
  };

  app.post('/api/rides/publish', { preHandler: staffGuard }, handlePublish);
  app.post('/api/instructor/rides/publish', { preHandler: staffGuard }, handlePublish);
}
