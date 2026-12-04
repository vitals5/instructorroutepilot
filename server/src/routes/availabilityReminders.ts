import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  buildAvailabilityCoverageSummary,
  buildWeeklyReminderSettingsDto,
  enqueueAvailabilityReminders,
} from '../services/availabilityReminders.js';
import { triggerNotificationWorkerSoon } from '../services/notifications.js';
import { extractClientIp } from '../services/rateLimit.js';
import { isSchoolAdminRole } from '../services/roles.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  loadDrivingSchool,
  loadInstructorWorkspace,
  loadSchoolInstructors,
} from '../services/workspace.js';

const updateSettingsSchema = z.object({
  enabled: z.boolean(),
  weekday: z.number().int().min(1).max(7),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Bitte gültige Uhrzeit (HH:MM) angeben.'),
  horizonDays: z.number().int().min(7).max(14),
  minSlots: z.number().int().min(1).max(7).default(1),
  scope: z.enum(['school', 'instructor']).optional(),
});

const coverageRequestSchema = z.object({
  rangeStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rangeEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  selectedStudentIds: z.array(z.string().uuid()).optional(),
});

const sendMissingRequestSchema = z.object({
  rangeStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rangeEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  selectedStudentIds: z.array(z.string().uuid()).optional(),
  studentIds: z.array(z.string().uuid()).optional(),
  customMessage: z.string().trim().max(500).optional(),
});

export async function registerAvailabilityReminderRoutes(
  app: FastifyInstance,
): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get(
    '/api/instructor/availability-reminder/settings',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const settings = await buildWeeklyReminderSettingsDto({
        schoolId: ctx.schoolId,
        userId: ctx.targetInstructorId ?? ctx.authUser.id,
        canEditSchoolDefaults: isSchoolAdminRole(ctx.authUser.role),
      });
      return reply.send({ settings });
    },
  );

  app.put(
    '/api/instructor/availability-reminder/settings',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const parsed = updateSettingsSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Reminder-Einstellungen.',
        });
      }

      const d = parsed.data;
      const canEditSchool = isSchoolAdminRole(ctx.authUser.role);
      const targetUserId = ctx.targetInstructorId ?? ctx.authUser.id;
      const pool = getPool();

      if (canEditSchool && d.scope !== 'instructor') {
        await pool.query(
          `UPDATE driving_schools
              SET weekly_reminder_enabled = $1,
                  weekly_reminder_weekday = $2,
                  weekly_reminder_time = $3,
                  weekly_reminder_horizon_days = $4,
                  weekly_reminder_min_slots = $5,
                  updated_at = NOW()
            WHERE id = $6`,
          [d.enabled, d.weekday, d.time, d.horizonDays, d.minSlots, ctx.schoolId],
        );
        await pool.query(
          `UPDATE users
              SET weekly_reminder_enabled = NULL,
                  weekly_reminder_weekday = NULL,
                  weekly_reminder_time = NULL,
                  weekly_reminder_horizon_days = NULL,
                  weekly_reminder_min_slots = NULL,
                  updated_at = NOW()
            WHERE id = $1 AND school_id = $2`,
          [targetUserId, ctx.schoolId],
        );
      } else {
        await pool.query(
          `UPDATE users
              SET weekly_reminder_enabled = $1,
                  weekly_reminder_weekday = $2,
                  weekly_reminder_time = $3,
                  weekly_reminder_horizon_days = $4,
                  weekly_reminder_min_slots = $5,
                  updated_at = NOW()
            WHERE id = $6 AND school_id = $7`,
          [d.enabled, d.weekday, d.time, d.horizonDays, d.minSlots, targetUserId, ctx.schoolId],
        );
      }

      await recordSecurityAuditEvent({
        eventType: 'AVAILABILITY_REMINDER_SETTINGS_UPDATED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          targetInstructorId: targetUserId,
          scope: canEditSchool && d.scope !== 'instructor' ? 'school' : 'instructor',
          enabled: d.enabled,
          weekday: d.weekday,
          time: d.time,
          horizonDays: d.horizonDays,
          minSlots: d.minSlots,
        },
      });

      const settings = await buildWeeklyReminderSettingsDto({
        schoolId: ctx.schoolId,
        userId: targetUserId,
        canEditSchoolDefaults: canEditSchool,
      });
      return reply.send({ settings });
    },
  );

  app.post(
    '/api/instructor/availability-reminder/coverage',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const parsed = coverageRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success || parsed.data.rangeEnd < parsed.data.rangeStart) {
        return reply.code(400).send({ error: 'Ungültiger Zielzeitraum.' });
      }

      const targetInstructorId = ctx.targetInstructorId!;
      const [ws, settings] = await Promise.all([
        loadInstructorWorkspace(targetInstructorId, {
          schoolId: ctx.schoolId,
          currentUserRole: ctx.authUser.role,
        }),
        buildWeeklyReminderSettingsDto({
          schoolId: ctx.schoolId,
          userId: targetInstructorId,
          canEditSchoolDefaults: isSchoolAdminRole(ctx.authUser.role),
        }),
      ]);

      const schoolStudentIds = new Set(ws.students.map((s) => s.id));
      let targetStudents = ws.students;
      if (parsed.data.selectedStudentIds && parsed.data.selectedStudentIds.length > 0) {
        for (const sid of parsed.data.selectedStudentIds) {
          if (!schoolStudentIds.has(sid)) {
            return reply.code(403).send({
              error: 'Ausgewählter Fahrschüler gehört nicht zu dieser Fahrschule.',
            });
          }
        }
        const selectedSet = new Set(parsed.data.selectedStudentIds);
        targetStudents = ws.students.filter((s) => selectedSet.has(s.id));
      } else if ((ws.favoriteStudentIds ?? []).length > 0) {
        const favSet = new Set(ws.favoriteStudentIds ?? []);
        targetStudents = ws.students.filter((s) => favSet.has(s.id));
      }

      const coverage = buildAvailabilityCoverageSummary({
        students: targetStudents,
        ridesInRange: ws.schoolLessons ?? ws.lessons,
        rangeStart: parsed.data.rangeStart,
        rangeEnd: parsed.data.rangeEnd,
        minSlots: settings.minSlots,
        defaultLessonDurationMin: ws.workRules.defaultLessonDurationMin,
      });

      return reply.send({ coverage });
    },
  );

  app.post(
    '/api/instructor/availability-reminder/send-missing',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const parsed = sendMissingRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success || parsed.data.rangeEnd < parsed.data.rangeStart) {
        return reply.code(400).send({ error: 'Ungültige Anfrageparameter.' });
      }

      const targetInstructorId = ctx.targetInstructorId!;
      const [ws, settings, school, schoolInstructors] = await Promise.all([
        loadInstructorWorkspace(targetInstructorId, {
          schoolId: ctx.schoolId,
          currentUserRole: ctx.authUser.role,
        }),
        buildWeeklyReminderSettingsDto({
          schoolId: ctx.schoolId,
          userId: targetInstructorId,
          canEditSchoolDefaults: isSchoolAdminRole(ctx.authUser.role),
        }),
        loadDrivingSchool(ctx.schoolId),
        loadSchoolInstructors(ctx.schoolId),
      ]);

      const schoolStudentIds = new Set(ws.students.map((s) => s.id));
      const filterIds =
        parsed.data.studentIds && parsed.data.studentIds.length > 0
          ? parsed.data.studentIds
          : parsed.data.selectedStudentIds;

      let poolStudents = ws.students;
      if (parsed.data.selectedStudentIds && parsed.data.selectedStudentIds.length > 0) {
        for (const sid of parsed.data.selectedStudentIds) {
          if (!schoolStudentIds.has(sid)) {
            return reply.code(403).send({
              error: 'Ausgewählter Fahrschüler gehört nicht zu dieser Fahrschule.',
            });
          }
        }
        const selectedSet = new Set(parsed.data.selectedStudentIds);
        poolStudents = ws.students.filter((s) => selectedSet.has(s.id));
      } else if ((ws.favoriteStudentIds ?? []).length > 0) {
        const favSet = new Set(ws.favoriteStudentIds ?? []);
        poolStudents = ws.students.filter((s) => favSet.has(s.id));
      }

      let remindTargets = poolStudents;
      if (filterIds && filterIds.length > 0) {
        for (const sid of filterIds) {
          if (!schoolStudentIds.has(sid)) {
            return reply.code(403).send({
              error: 'Ausgewählter Fahrschüler gehört nicht zu dieser Fahrschule.',
            });
          }
        }
        const idSet = new Set(filterIds);
        remindTargets = ws.students.filter((s) => idSet.has(s.id));
      }

      const instructorNamesById = new Map(schoolInstructors.map((i) => [i.id, i.fullName]));
      const enqueueRes = await enqueueAvailabilityReminders({
        schoolId: ctx.schoolId,
        schoolName: school?.name ?? null,
        defaultInstructorId: targetInstructorId,
        defaultInstructorName: ws.instructorProfile.fullName || 'Deine Fahrschule',
        instructorNamesById,
        students: remindTargets,
        ridesInRange: ws.schoolLessons ?? ws.lessons,
        rangeStart: parsed.data.rangeStart,
        rangeEnd: parsed.data.rangeEnd,
        minSlots: settings.minSlots,
        mode: 'manual',
        customMessage: parsed.data.customMessage,
      });

      if (enqueueRes.enqueuedCount > 0) {
        triggerNotificationWorkerSoon();
      }

      const enqueuedSet = new Set(enqueueRes.enqueuedStudentIds);
      const updatedPoolStudents = poolStudents.map((s) =>
        enqueuedSet.has(s.id) ? { ...s, lastAvailabilityReminderWeek: enqueueRes.weekKey } : s,
      );

      const coverage = buildAvailabilityCoverageSummary({
        students: updatedPoolStudents,
        ridesInRange: ws.schoolLessons ?? ws.lessons,
        rangeStart: parsed.data.rangeStart,
        rangeEnd: parsed.data.rangeEnd,
        minSlots: settings.minSlots,
        defaultLessonDurationMin: ws.workRules.defaultLessonDurationMin,
      });

      await recordSecurityAuditEvent({
        eventType: 'MANUAL_AVAILABILITY_REMINDER_TRIGGERED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          targetInstructorId,
          rangeStart: parsed.data.rangeStart,
          rangeEnd: parsed.data.rangeEnd,
          weekKey: enqueueRes.weekKey,
          enqueuedCount: enqueueRes.enqueuedCount,
        },
      });

      return reply.send({
        ok: true,
        ...enqueueRes,
        coverage,
      });
    },
  );
}
