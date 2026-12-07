import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  DEFAULT_COMPETENCY_AREAS,
  evaluateStudentCompetencySummary,
  loadSchoolCompetencyAreas,
  loadStudentCompetencyChecks,
  normalizeCompetencyAreasConfig,
  sanitizeCompetencyKey,
  upsertStudentCompetencyChecks,
} from '../services/competencies.js';
import { extractClientIp } from '../services/rateLimit.js';
import { isSchoolAdminRole } from '../services/roles.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import { loadDrivingSchool, loadHydratedSchoolStudents } from '../services/workspace.js';
import type { CompetencyAreaConfigDto, CompetencyStatus } from '../types.js';

const updateCompetenciesSchema = z.object({
  updates: z
    .array(
      z.object({
        competencyKey: z.string().trim().min(2).max(48),
        status: z.enum(['red', 'yellow', 'green']),
      }),
    )
    .min(1, 'Mindestens ein Kompetenzbereich muss angegeben werden.')
    .max(12),
});

const updateSchoolCompetencyAreasSchema = z.object({
  resetToDefault: z.boolean().optional(),
  areas: z
    .array(
      z.object({
        key: z.string().trim().min(2).max(48).optional(),
        label: z.string().trim().min(2).max(120),
        description: z.string().trim().max(220).optional(),
      }),
    )
    .min(1, 'Mindestens 1 Kompetenzbereich erforderlich.')
    .max(12, 'Maximal 12 Kompetenzbereiche zulässig.')
    .optional(),
});

export async function registerCompetencyRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/students/:id/competencies', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Fahrschüler-ID.' });
    }

    const hydratedInstructorId = ctx.targetInstructorId ?? ctx.authUser.id;
    const [areas, checks, hydrated] = await Promise.all([
      loadSchoolCompetencyAreas(ctx.schoolId),
      loadStudentCompetencyChecks(id),
      loadHydratedSchoolStudents(ctx.schoolId, hydratedInstructorId),
    ]);
    const student = hydrated.students.find((s) => s.id === id);
    if (!student) {
      return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    }

    const summary = evaluateStudentCompetencySummary(student, areas, checks);
    return reply.send({
      studentId: id,
      areas,
      checks,
      summary,
    });
  });

  app.patch('/api/students/:id/competencies', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const parsed = updateCompetenciesSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success
          ? 'Ungültige Fahrschüler-ID.'
          : parsed.error.issues[0]?.message || 'Ungültige Kompetenzdaten.',
      });
    }

    const stuCheck = await getPool().query<{ id: string }>(
      `SELECT id
         FROM users
        WHERE id = $1 AND role = 'student'
          AND (school_id = $2 OR instructor_id = $2)
        LIMIT 1`,
      [id, ctx.schoolId],
    );
    if (stuCheck.rowCount === 0) {
      return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    }

    const areas = await loadSchoolCompetencyAreas(ctx.schoolId);
    const allowedKeys = new Set(areas.map((a) => a.key));
    const filteredUpdates: Array<{ competencyKey: string; status: CompetencyStatus }> = [];
    for (const u of parsed.data.updates) {
      const normalizedKey = u.competencyKey.trim().toLowerCase();
      if (!allowedKeys.has(normalizedKey)) {
        return reply.code(400).send({
          error: `Unbekannter Kompetenzbereich: ${u.competencyKey}`,
        });
      }
      filteredUpdates.push({ competencyKey: normalizedKey, status: u.status });
    }

    const checks = await withTransaction(async (client) => {
      return upsertStudentCompetencyChecks({
        schoolId: ctx.schoolId,
        studentId: id,
        instructorId: ctx.authUser.id,
        updates: filteredUpdates,
        allowedKeys,
        db: client,
      });
    });

    await recordSecurityAuditEvent({
      eventType: 'STUDENT_COMPETENCIES_UPDATED',
      userId: ctx.authUser.id,
      email: ctx.authUser.email,
      ip: extractClientIp(request),
      details: {
        schoolId: ctx.schoolId,
        studentId: id,
        updatedCount: filteredUpdates.length,
      },
    });

    const hydratedInstructorId = ctx.targetInstructorId ?? ctx.authUser.id;
    const hydrated = await loadHydratedSchoolStudents(ctx.schoolId, hydratedInstructorId);
    const student = hydrated.students.find((s) => s.id === id) ?? null;
    const summary = student
      ? evaluateStudentCompetencySummary(student, areas, checks)
      : null;

    return reply.send({
      ok: true,
      student,
      students: hydrated.students,
      areas,
      checks,
      summary,
    });
  });

  app.put('/api/school/competency-areas', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    if (!isSchoolAdminRole(ctx.authUser.role)) {
      return reply.code(403).send({
        error: 'Nur die Fahrschulleitung darf die Kompetenzbereiche der Checkliste anpassen.',
      });
    }

    const parsed = updateSchoolCompetencyAreasSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Kompetenzbereiche.',
      });
    }

    let nextConfigValue: CompetencyAreaConfigDto[] | null = null;
    if (!parsed.data.resetToDefault && parsed.data.areas && parsed.data.areas.length > 0) {
      const prepared = parsed.data.areas.map((a, idx) => ({
        key: a.key?.trim().toLowerCase() || sanitizeCompetencyKey(a.label) || `area_${idx + 1}`,
        label: a.label.trim(),
        ...(a.description?.trim() ? { description: a.description.trim() } : {}),
      }));
      nextConfigValue = normalizeCompetencyAreasConfig(prepared);
    }

    await getPool().query(
      `UPDATE driving_schools
          SET competency_areas_config = $1::jsonb,
              updated_at = NOW()
        WHERE id = $2`,
      [nextConfigValue ? JSON.stringify(nextConfigValue) : null, ctx.schoolId],
    );

    const effectiveAreas = nextConfigValue ?? DEFAULT_COMPETENCY_AREAS.map((a) => ({ ...a }));
    const school = await loadDrivingSchool(ctx.schoolId);

    await recordSecurityAuditEvent({
      eventType: 'COMPETENCY_AREAS_CONFIG_UPDATED',
      userId: ctx.authUser.id,
      email: ctx.authUser.email,
      ip: extractClientIp(request),
      details: {
        schoolId: ctx.schoolId,
        resetToDefault: Boolean(parsed.data.resetToDefault),
        areasCount: effectiveAreas.length,
      },
    });

    return reply.send({
      school,
      competencyAreas: effectiveAreas,
    });
  });
}
