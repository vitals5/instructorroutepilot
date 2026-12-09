import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import {
  deleteAdminAiDiagnostic,
  getAdminAiDiagnosticDetail,
  listAdminAiDiagnostics,
  submitUserAiDiagnosticReport,
  updateAdminAiDiagnostic,
} from '../services/aiDiagnostics.js';
import {
  acknowledgeAiPlanJob,
  cancelAiPlanJob,
  getAiPlanJobDebugSnapshot,
  getLatestAiPlanJob,
  pollAiPlanJob,
  startAiPlanJob,
} from '../services/aiPlanJobs.js';
import { validateAiPlanRequestLimits } from '../services/aiUsage.js';
import { todayBerlinIso } from '../services/dateUtils.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  ALL_RIDE_CATEGORIES,
  DEFAULT_AI_PLANNING_OPTIONS,
  isStudentTrainingActive,
} from '../services/trainingRules.js';
import { loadInstructorWorkspace } from '../services/workspace.js';
import type { AiPlanningOptions } from '../types.js';

export const aiPlanRequestSchema = z.object({
  rangeStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rangeEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  targetInstructorId: z.string().uuid().optional(),
  target_instructor_id: z.string().uuid().optional(),
  selectedStudentIds: z.array(z.string().uuid()).optional(),
  selected_students: z.array(z.string().uuid()).optional(),
  customInstruction: z.string().max(1200).optional(),
  planningOptions: z
    .object({
      enabledCategories: z
        .array(
          z.enum(
            ALL_RIDE_CATEGORIES as [
              'regular',
              ...('overland' | 'highway' | 'night' | 'special_class')[],
            ],
          ),
        )
        .min(1),
      preferSpecialBlocks: z.boolean().default(true),
      maxBlockUnits: z
        .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
        .optional(),
      specialRideChainMode: z.enum(['prefer_bundled', 'strict_bundled']).optional(),
      specialRidePreferredUnits: z
        .object({
          overland: z.number().int().min(1).max(6).optional(),
          highway: z.number().int().min(1).max(6).optional(),
          night: z.number().int().min(1).max(6).optional(),
        })
        .optional(),
    })
    .optional(),
});

const reportAiDiagnosticSchema = z.object({
  diagnosticReportId: z.string().uuid().optional(),
  jobId: z.string().uuid().optional(),
  outcome: z
    .enum(['success', 'fallback', 'error', 'timeout', 'cancelled', 'client_error'])
    .optional(),
  model: z.string().max(200).optional(),
  reasoningEffort: z.string().max(40).optional(),
  periodStart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  periodEnd: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  studentCount: z.coerce.number().int().min(0).max(500).optional(),
  failedPhase: z.string().max(80).optional(),
  errorCode: z.string().max(80).optional(),
  errorMessage: z.string().max(2000).optional(),
  durationMs: z.coerce.number().int().min(0).max(3_600_000).optional(),
  userNote: z.string().max(2000).optional(),
  clientContext: z
    .object({
      appVersion: z.string().max(40).optional(),
      httpStatus: z.coerce.number().int().min(0).max(999).optional(),
      userAgent: z.string().max(400).optional(),
      clientElapsedMs: z.coerce.number().int().min(0).max(3_600_000).optional(),
      customInstructionLength: z.coerce.number().int().min(0).max(5000).optional(),
    })
    .optional(),
});

const patchDiagnosticSchema = z.object({
  status: z.enum(['open', 'acknowledged', 'resolved']).optional(),
  adminNote: z.string().max(4000).nullable().optional(),
});

export async function registerAiPlanningRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');
  const adminGuard = requireRole('admin');

  app.post(
    '/api/instructor/ai/plan/jobs',
    { preHandler: staffGuard },
    async (request, reply) => {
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

      const rawSelected =
        parsed.data.selectedStudentIds ?? parsed.data.selected_students;
      const activeStudentMap = new Map(
        ws.students
          .filter((s) => isStudentTrainingActive(s))
          .map((s) => [s.id, s]),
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
      }

      if (effectiveSelectedIds.length > 0) {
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
      }

      const started = await startAiPlanJob({
        schoolId: ctx.schoolId,
        instructorId: targetInstructorId,
        createdByUserId: ctx.authUser.id,
        createdByRole: ctx.authUser.role,
        rangeStart: parsed.data.rangeStart,
        rangeEnd: parsed.data.rangeEnd,
        workspace: ws,
        selectedStudentIds: effectiveSelectedIds,
        customInstruction: parsed.data.customInstruction,
        planningOptions: normalizedPlanningOptions,
      });

      return reply.code(202).send(started);
    },
  );

  app.get(
    '/api/instructor/ai/plan/jobs/latest',
    { preHandler: staffGuard },
    async (request, reply) => {
      const query = request.query as { reasoningOffset?: string };
      const rawOffset = Number(query?.reasoningOffset ?? 0);
      const offset =
        Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;

      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const job = await getLatestAiPlanJob({
        schoolId: ctx.schoolId,
        instructorId: ctx.targetInstructorId!,
        reasoningOffset: offset,
      });
      return reply.send({ job });
    },
  );

  app.get(
    '/api/instructor/ai/plan/jobs/:jobId',
    { preHandler: staffGuard },
    async (request, reply) => {
      const { jobId } = request.params as { jobId: string };
      if (!z.string().uuid().safeParse(jobId).success) {
        return reply.code(400).send({ error: 'Ungültige Job-ID.' });
      }
      const query = request.query as { reasoningOffset?: string };
      const rawOffset = Number(query?.reasoningOffset ?? 0);
      const offset =
        Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;

      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const snapshot = await pollAiPlanJob(
        jobId,
        ctx.schoolId,
        ctx.targetInstructorId!,
        offset,
      );
      if (!snapshot) {
        return reply.code(404).send({
          error: 'KI-Planungsjob nicht gefunden oder abgelaufen.',
        });
      }
      return reply.send(snapshot);
    },
  );

  app.post(
    '/api/instructor/ai/plan/jobs/:jobId/cancel',
    { preHandler: staffGuard },
    async (request, reply) => {
      const { jobId } = request.params as { jobId: string };
      if (!z.string().uuid().safeParse(jobId).success) {
        return reply.code(400).send({ error: 'Ungültige Job-ID.' });
      }

      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const res = await cancelAiPlanJob(
        jobId,
        ctx.schoolId,
        ctx.targetInstructorId!,
      );
      if (!res) {
        return reply.code(404).send({
          error: 'KI-Planungsjob nicht gefunden.',
        });
      }
      return reply.send(res);
    },
  );

  app.post(
    '/api/instructor/ai/plan/jobs/:jobId/acknowledge',
    { preHandler: staffGuard },
    async (request, reply) => {
      const { jobId } = request.params as { jobId: string };
      if (!z.string().uuid().safeParse(jobId).success) {
        return reply.code(400).send({ error: 'Ungültige Job-ID.' });
      }

      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const res = await acknowledgeAiPlanJob(
        jobId,
        ctx.schoolId,
        ctx.targetInstructorId!,
      );
      return reply.send(res);
    },
  );

  app.post(
    '/api/instructor/ai/diagnostics/report',
    { preHandler: staffGuard },
    async (request, reply) => {
      const parsed = reportAiDiagnosticSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Diagnosedaten.',
        });
      }

      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const scopeId = ctx.schoolId ?? ctx.targetInstructorId!;
      const studentRows = await getPool()
        .query<{
          full_name: string | null;
          home_street: string | null;
          email: string | null;
        }>(
          `SELECT full_name, home_street, email
           FROM users
           WHERE role = 'student'
             AND (school_id = $1 OR instructor_id = $1)`,
          [scopeId],
        )
        .catch(() => ({
          rows: [] as Array<{
            full_name: string | null;
            home_street: string | null;
            email: string | null;
          }>,
        }));

      const schoolPiiEntities = {
        studentNames: studentRows.rows
          .map((r) => r.full_name?.trim() || '')
          .filter(Boolean),
        studentStreets: studentRows.rows
          .map((r) => r.home_street?.trim() || '')
          .filter(Boolean),
        studentEmails: studentRows.rows
          .map((r) => r.email?.trim() || '')
          .filter(Boolean),
      };

      const jobDebugSnapshot = parsed.data.jobId
        ? await getAiPlanJobDebugSnapshot(
            parsed.data.jobId,
            ctx.schoolId,
            ctx.targetInstructorId!,
          )
        : null;

      try {
        const result = await submitUserAiDiagnosticReport({
          schoolId: ctx.schoolId,
          instructorId: ctx.targetInstructorId!,
          reporterUserId: ctx.authUser.id,
          reporterRole: ctx.authUser.role,
          payload: parsed.data,
          jobDebugSnapshot,
          schoolPiiEntities,
        });
        return reply.code(201).send(result);
      } catch (err) {
        const statusCode =
          typeof (err as { statusCode?: number }).statusCode === 'number'
            ? (err as { statusCode: number }).statusCode
            : 500;
        return reply.code(statusCode).send({
          error:
            err instanceof Error
              ? err.message
              : 'Diagnosebericht konnte nicht gespeichert werden.',
        });
      }
    },
  );

  app.get(
    '/api/admin/ai-diagnostics',
    { preHandler: adminGuard },
    async (request, reply) => {
      const q = request.query as { filter?: string; limit?: string };
      const rawFilter = (q?.filter ?? 'all').trim();
      const filter =
        rawFilter === 'open' || rawFilter === 'open_reported'
          ? 'open_reported'
          : rawFilter === 'reported'
            ? 'reported'
            : rawFilter === 'issues'
              ? 'issues'
              : 'all';
      const rawLimit = Number(q?.limit ?? 50);
      const limit = Number.isFinite(rawLimit) ? rawLimit : 50;

      const list = await listAdminAiDiagnostics({ filter, limit });
      return reply.send(list);
    },
  );

  app.get(
    '/api/admin/ai-diagnostics/:id',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Diagnose-ID.' });
      }
      const detail = await getAdminAiDiagnosticDetail(id);
      if (!detail) {
        return reply.code(404).send({ error: 'Diagnosebericht nicht gefunden.' });
      }
      return reply.send(detail);
    },
  );

  app.patch(
    '/api/admin/ai-diagnostics/:id',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Diagnose-ID.' });
      }
      const parsed = patchDiagnosticSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Aktualisierungsdaten.' });
      }

      const updated = await updateAdminAiDiagnostic(
        id,
        parsed.data,
        request.authUser!.id,
      );
      if (!updated) {
        return reply.code(404).send({ error: 'Diagnosebericht nicht gefunden.' });
      }
      return reply.send(updated);
    },
  );

  app.delete(
    '/api/admin/ai-diagnostics/:id',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Diagnose-ID.' });
      }
      const deleted = await deleteAdminAiDiagnostic(id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Diagnosebericht nicht gefunden.' });
      }
      return reply.send({ ok: true });
    },
  );
}
