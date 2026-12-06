import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import {
  AiPlanningBatchError,
  buildAiPlanRollbackPreview,
  executeAiPlanRollbackTx,
  loadRecentAiPlanningBatches,
} from '../services/aiPlanningBatches.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { triggerNotificationWorkerSoon } from '../services/notifications.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  loadHydratedSchoolStudents,
  loadInstructorLessons,
} from '../services/workspace.js';

export async function registerAiPlanningBatchRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/plan/batches', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const querySchema = z.object({
      days: z.coerce.number().int().min(1).max(30).optional().default(7),
      limit: z.coerce.number().int().min(1).max(50).optional().default(15),
      instructorId: z.union([z.string().uuid(), z.literal('')]).optional(),
    });
    const parsed = querySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Filterparameter für KI-Planungsläufe.' });
    }

    const reqInstId = parsed.data.instructorId?.trim() || null;
    if (ctx.authUser.role === 'instructor' && reqInstId && reqInstId !== ctx.authUser.id) {
      return reply.code(403).send({
        error: 'Fahrlehrer dürfen nur ihre eigenen KI-Planungsläufe einsehen.',
      });
    }

    const filterInstructorId =
      ctx.authUser.role === 'instructor' ? ctx.authUser.id : reqInstId;

    const batches = await loadRecentAiPlanningBatches(ctx.schoolId, {
      instructorId: filterInstructorId,
      days: parsed.data.days,
      limit: parsed.data.limit,
    });

    return reply.send({ batches });
  });

  app.get(
    '/api/plan/batches/:id/preview-rollback',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Planungs-Batch-ID.' });
      }

      try {
        const preview = await buildAiPlanRollbackPreview({
          schoolId: ctx.schoolId,
          batchId: id,
          role: ctx.authUser.role,
          authUserId: ctx.authUser.id,
        });
        return reply.send(preview);
      } catch (err) {
        if (err instanceof AiPlanningBatchError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.post(
    '/api/plan/batches/:id/rollback',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Planungs-Batch-ID.' });
      }

      const rollbackSchema = z.object({
        includeModifiedAndLocked: z.boolean().optional().default(false),
        sendCancellationEmails: z.boolean().optional().default(false),
      });
      const parsed = rollbackSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Rollback-Parameter.' });
      }

      let result: Awaited<ReturnType<typeof executeAiPlanRollbackTx>>;
      try {
        result = await withTransaction((client) =>
          executeAiPlanRollbackTx(client, {
            schoolId: ctx.schoolId,
            batchId: id,
            role: ctx.authUser.role,
            authUserId: ctx.authUser.id,
            includeModifiedAndLocked: parsed.data.includeModifiedAndLocked,
            sendCancellationEmails: parsed.data.sendCancellationEmails,
          }),
        );
      } catch (err) {
        if (err instanceof AiPlanningBatchError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }

      if (result.cancellationEmailsQueued > 0) {
        triggerNotificationWorkerSoon();
      }

      await recordSecurityAuditEvent({
        eventType: 'AI_PLAN_BATCH_REVERTED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          batchId: result.batchId,
          targetInstructorId: result.targetInstructorId,
          removedCount: result.removedCount,
          keptCount: result.keptCount,
          includeModifiedAndLocked: parsed.data.includeModifiedAndLocked,
          cancelledPendingNotifications: result.cancelledPendingNotifications,
          cancellationEmailsQueued: result.cancellationEmailsQueued,
        },
      });

      const scopeInstructorId =
        ctx.authUser.role === 'instructor' ? ctx.authUser.id : null;

      const [batches, lessons, hydrated] = await Promise.all([
        loadRecentAiPlanningBatches(ctx.schoolId, {
          instructorId: scopeInstructorId,
          days: 7,
        }).catch(() => []),
        loadInstructorLessons(
          result.targetInstructorId,
          undefined,
          undefined,
          ctx.schoolId,
        ).catch(() => []),
        loadHydratedSchoolStudents(ctx.schoolId, result.targetInstructorId).catch(
          () => null,
        ),
      ]);

      const updatedBatch =
        batches.find((b) => b.id === result.batchId) ??
        (
          await loadRecentAiPlanningBatches(ctx.schoolId, {
            instructorId: scopeInstructorId,
            days: 30,
            limit: 50,
          }).catch(() => [])
        ).find((b) => b.id === result.batchId) ??
        null;

      return reply.send({
        ok: true,
        batch: updatedBatch,
        batches,
        removedCount: result.removedCount,
        keptCount: result.keptCount,
        cancelledPendingNotifications: result.cancelledPendingNotifications,
        cancellationEmailsQueued: result.cancellationEmailsQueued,
        lessons,
        ...(hydrated
          ? {
              schoolLessons: hydrated.schoolLessons,
              students: hydrated.students,
            }
          : {}),
      });
    },
  );
}
