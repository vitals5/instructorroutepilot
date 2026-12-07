import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { processDueNotificationJobs } from '../services/notifications.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  enqueueWeeklyInstructorBriefing,
  loadAndBuildWeeklyBriefingForInstructor,
  loadInstructorWeeklyBriefingSettings,
} from '../services/weeklyBriefing.js';
import { loadInstructorProfile } from '../services/workspace.js';

const weeklyBriefingSettingsSchema = z.object({
  enabled: z.boolean(),
  weekday: z.union([z.literal(1), z.literal(7)]),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Bitte eine gültige Uhrzeit (HH:MM) wählen.'),
});

export async function registerWeeklyBriefingRoutes(app: FastifyInstance): Promise<void> {
  const briefingGuard = requireRole('school_admin', 'instructor');

  app.get(
    '/api/instructor/weekly-briefing/settings',
    { preHandler: briefingGuard },
    async (request) => {
      const settings = await loadInstructorWeeklyBriefingSettings({
        instructorId: request.authUser!.id,
      });
      return { settings };
    },
  );

  app.put(
    '/api/instructor/weekly-briefing/settings',
    { preHandler: briefingGuard },
    async (request, reply) => {
      const parsed = weeklyBriefingSettingsSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message || 'Ungültige Einstellungen für das Wochenbriefing.',
        });
      }

      const d = parsed.data;
      const instructorId = request.authUser!.id;
      await getPool().query(
        `UPDATE users
            SET weekly_briefing_enabled = $1,
                weekly_briefing_weekday = $2,
                weekly_briefing_time = $3::time,
                updated_at = NOW()
          WHERE id = $4 AND role IN ('instructor', 'school_admin')`,
        [d.enabled, d.weekday, `${d.time}:00`, instructorId],
      );

      await recordSecurityAuditEvent({
        eventType: 'WEEKLY_BRIEFING_SETTINGS_UPDATED',
        userId: instructorId,
        email: request.authUser!.email,
        ip: extractClientIp(request),
        details: {
          enabled: d.enabled,
          weekday: d.weekday,
          time: d.time,
        },
      });

      const [settings, instructorProfile] = await Promise.all([
        loadInstructorWeeklyBriefingSettings({ instructorId }),
        loadInstructorProfile(instructorId),
      ]);
      return reply.send({ settings, instructorProfile });
    },
  );

  app.get(
    '/api/instructor/weekly-briefing/preview',
    { preHandler: briefingGuard },
    async (request, reply) => {
      const user = request.authUser!;
      const settings = await loadInstructorWeeklyBriefingSettings({
        instructorId: user.id,
      });
      const summary = await loadAndBuildWeeklyBriefingForInstructor({
        instructorId: user.id,
        schoolId: user.schoolId ?? null,
        targetWeekday: settings.weekday,
      });
      if (!summary) {
        return reply.code(404).send({ error: 'Fahrlehrerprofil nicht gefunden.' });
      }
      return reply.send({ summary, settings });
    },
  );

  app.post(
    '/api/instructor/weekly-briefing/send-test',
    { preHandler: briefingGuard },
    async (request, reply) => {
      const user = request.authUser!;
      const email = user.email?.trim().toLowerCase();
      if (!email) {
        return reply.code(400).send({
          error: 'Für dein Konto ist keine E-Mail-Adresse hinterlegt.',
        });
      }
      const settings = await loadInstructorWeeklyBriefingSettings({
        instructorId: user.id,
      });
      const summary = await loadAndBuildWeeklyBriefingForInstructor({
        instructorId: user.id,
        schoolId: user.schoolId ?? null,
        targetWeekday: settings.weekday,
      });
      if (!summary) {
        return reply.code(404).send({ error: 'Fahrlehrerprofil nicht gefunden.' });
      }

      await enqueueWeeklyInstructorBriefing({
        summary,
        recipientEmail: email,
        isTest: true,
      });
      await processDueNotificationJobs({ limit: 5 }).catch(() => {});

      return reply.send({
        ok: true,
        sentTo: email,
        weekKey: summary.weekKey,
      });
    },
  );
}
