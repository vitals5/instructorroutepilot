import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  buildCalendarFeedSettingsDto,
  generateLiveCalendarFeedForUser,
  ICAL_ARCHIVED_STUDENT_GRACE_DAYS,
  ICAL_TOKEN_FILE_RE,
  isArchivedStudentPastFeedGracePeriod,
  isStudentAccountArchivedOrPassed,
  loadCalendarFeedUserById,
  loadCalendarFeedUserByToken,
  resolvePublicApiBaseUrl,
} from '../services/calendarFeed.js';
import { generateOpaqueToken } from '../services/crypto.js';
import {
  checkIcalFeedInvalidTokenLimit,
  checkIcalFeedIpRateLimit,
  extractClientIp,
  recordIcalFeedInvalidTokenFailure,
} from '../services/rateLimit.js';
import { isDispatcherRole, isInstructorCapableRole, isSchoolAdminRole, isSchoolStaffRole } from '../services/roles.js';
import type { IcalFeedScope, IcalPrivacyMode } from '../types.js';

const updateCalendarFeedSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  privacyMode: z.enum(['full', 'anonymized']).optional(),
  scope: z.enum(['own', 'school', 'instructor', 'branch']).optional(),
  filterInstructorId: z.string().uuid().nullable().optional(),
  filterBranchId: z.string().uuid().nullable().optional(),
});

/**
 * Registers authenticated iCal feed management endpoints and the public
 * token-authenticated `.ics` subscription endpoint (RFC 5545).
 */
export async function registerCalendarFeedRoutes(app: FastifyInstance): Promise<void> {
  const userGuard = requireRole('instructor', 'school_admin', 'dispatcher', 'student');

  app.get('/api/calendar/feed/settings', { preHandler: userGuard }, async (request, reply) => {
    const user = await loadCalendarFeedUserById(request.authUser!.id);
    if (!user) {
      return reply.code(404).send({ error: 'Benutzerkonto nicht gefunden.' });
    }
    const dto = await buildCalendarFeedSettingsDto(user, resolvePublicApiBaseUrl(request));
    return reply.send(dto);
  });

  app.patch('/api/calendar/feed/settings', { preHandler: userGuard }, async (request, reply) => {
    const parsed = updateCalendarFeedSettingsSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Kalender-Abo-Einstellung.',
      });
    }

    const user = await loadCalendarFeedUserById(request.authUser!.id);
    if (!user) {
      return reply.code(404).send({ error: 'Benutzerkonto nicht gefunden.' });
    }

    const payload = parsed.data;
    const isStaff = isSchoolStaffRole(user.role);
    const canConfigureOfficeScope =
      isSchoolAdminRole(user.role) || isDispatcherRole(user.role);

    if (payload.privacyMode !== undefined && !isStaff) {
      return reply.code(403).send({
        error: 'Der Datenschutzmodus ist nur für Fahrlehrer und Büro-Personal verfügbar.',
      });
    }

    if (payload.scope !== undefined && payload.scope !== 'own' && !canConfigureOfficeScope) {
      return reply.code(403).send({
        error: 'Filial- und Gesamt-Feeds stehen nur Zuteilern und der Fahrschulleitung zur Verfügung.',
      });
    }

    if (
      (payload.filterInstructorId !== undefined || payload.filterBranchId !== undefined) &&
      !canConfigureOfficeScope
    ) {
      return reply.code(403).send({
        error: 'Fahrlehrer- und Filialfilter sind nur für Zuteiler und die Fahrschulleitung zulässig.',
      });
    }

    if (payload.enabled === true && isStudentAccountArchivedOrPassed(user)) {
      return reply.code(409).send({
        error:
          'Dein Schüler-Konto ist bereits abgeschlossen/archiviert. Ein neues Kalender-Abo kann nicht mehr aktiviert werden.',
      });
    }

    let nextPrivacyMode: IcalPrivacyMode = user.ical_privacy_mode;
    if (payload.privacyMode !== undefined) {
      nextPrivacyMode = payload.privacyMode;
    }

    let nextScope: IcalFeedScope = user.ical_feed_scope;
    let nextInstructorFilter: string | null = user.ical_feed_instructor_id;
    let nextBranchFilter: string | null = user.ical_feed_branch_id;

    if (payload.scope !== undefined) {
      nextScope =
        isDispatcherRole(user.role) && payload.scope === 'own' ? 'school' : payload.scope;
    } else if (isDispatcherRole(user.role) && nextScope === 'own') {
      nextScope = 'school';
    }

    if (payload.filterInstructorId !== undefined) {
      nextInstructorFilter = payload.filterInstructorId;
    }
    if (payload.filterBranchId !== undefined) {
      nextBranchFilter = payload.filterBranchId;
    }

    if (nextScope === 'own' || nextScope === 'school') {
      nextInstructorFilter = null;
      nextBranchFilter = null;
    } else if (nextScope === 'instructor') {
      nextBranchFilter = null;
      if (!nextInstructorFilter) {
        return reply.code(400).send({
          error: 'Bitte wählen Sie einen Fahrlehrer für den Kalender-Filter aus.',
        });
      }
      const instRes = await getPool().query<{
        id: string;
        school_id: string | null;
        role: string;
        is_active: boolean;
      }>(
        'SELECT id, school_id, role, is_active FROM users WHERE id = $1 LIMIT 1',
        [nextInstructorFilter],
      );
      const targetInst = instRes.rows[0];
      if (!targetInst || targetInst.school_id !== user.school_id) {
        return reply.code(403).send({
          error: 'Zugriff verweigert: Ausgewählter Fahrlehrer gehört nicht zu Ihrer Fahrschule.',
        });
      }
      if (!isInstructorCapableRole(targetInst.role) || !targetInst.is_active) {
        return reply.code(400).send({
          error: 'Ausgewählter Benutzer ist kein aktiver Fahrlehrer.',
        });
      }
    } else if (nextScope === 'branch') {
      nextInstructorFilter = null;
      if (!nextBranchFilter) {
        return reply.code(400).send({
          error: 'Bitte wählen Sie eine Filiale für den Kalender-Filter aus.',
        });
      }
      const branchRes = await getPool().query<{ id: string; school_id: string }>(
        'SELECT id, school_id FROM branches WHERE id = $1 LIMIT 1',
        [nextBranchFilter],
      );
      const targetBranch = branchRes.rows[0];
      if (!targetBranch || targetBranch.school_id !== user.school_id) {
        return reply.code(403).send({
          error: 'Zugriff verweigert: Ausgewählte Filiale gehört nicht zu Ihrer Fahrschule.',
        });
      }
    }

    const wasEnabled = Boolean(user.ical_feed_enabled && user.ical_feed_token);
    const nextEnabled = payload.enabled !== undefined ? payload.enabled : wasEnabled;
    let nextToken = user.ical_feed_token;
    let nextLastAccessedAt = user.ical_feed_last_accessed_at;

    if (nextEnabled && !nextToken) {
      nextToken = generateOpaqueToken(32);
    } else if (!nextEnabled) {
      nextToken = null;
      nextLastAccessedAt = null;
    }

    await getPool().query(
      `UPDATE users
          SET ical_feed_enabled = $1,
              ical_feed_token = $2,
              ical_privacy_mode = $3,
              ical_feed_scope = $4,
              ical_feed_instructor_id = $5,
              ical_feed_branch_id = $6,
              ical_feed_last_accessed_at = $7,
              updated_at = NOW()
        WHERE id = $8`,
      [
        nextEnabled,
        nextToken,
        nextPrivacyMode,
        nextScope,
        nextInstructorFilter,
        nextBranchFilter,
        nextLastAccessedAt,
        user.id,
      ],
    );

    const clientIp = extractClientIp(request);
    if (!wasEnabled && nextEnabled) {
      await recordSecurityAuditEvent({
        eventType: 'ICAL_FEED_ENABLED',
        userId: user.id,
        email: request.authUser!.email,
        ip: clientIp,
        details: { role: user.role, privacyMode: nextPrivacyMode, scope: nextScope },
      });
    } else if (wasEnabled && !nextEnabled) {
      await recordSecurityAuditEvent({
        eventType: 'ICAL_FEED_DISABLED',
        userId: user.id,
        email: request.authUser!.email,
        ip: clientIp,
        details: { role: user.role },
      });
    } else {
      await recordSecurityAuditEvent({
        eventType: 'ICAL_FEED_SETTINGS_UPDATED',
        userId: user.id,
        email: request.authUser!.email,
        ip: clientIp,
        details: { role: user.role, privacyMode: nextPrivacyMode, scope: nextScope },
      });
    }

    const updatedUser = await loadCalendarFeedUserById(user.id);
    const dto = await buildCalendarFeedSettingsDto(
      updatedUser ?? user,
      resolvePublicApiBaseUrl(request),
    );
    return reply.send(dto);
  });

  app.post('/api/calendar/feed/rotate-token', { preHandler: userGuard }, async (request, reply) => {
    const user = await loadCalendarFeedUserById(request.authUser!.id);
    if (!user) {
      return reply.code(404).send({ error: 'Benutzerkonto nicht gefunden.' });
    }
    if (!user.ical_feed_enabled) {
      return reply.code(400).send({
        error: 'Bitte aktivieren Sie das Kalender-Abo zuerst, bevor Sie den Link neu generieren.',
      });
    }
    if (isStudentAccountArchivedOrPassed(user)) {
      return reply.code(409).send({
        error:
          'Für archivierte/bestandene Schülerkonten kann kein neuer Kalender-Link generiert werden.',
      });
    }

    const freshToken = generateOpaqueToken(32);
    await getPool().query(
      `UPDATE users
          SET ical_feed_token = $1,
              ical_feed_last_accessed_at = NULL,
              updated_at = NOW()
        WHERE id = $2`,
      [freshToken, user.id],
    );

    await recordSecurityAuditEvent({
      eventType: 'ICAL_FEED_TOKEN_ROTATED',
      userId: user.id,
      email: request.authUser!.email,
      ip: extractClientIp(request),
      details: { role: user.role },
    });

    const updatedUser = await loadCalendarFeedUserById(user.id);
    const dto = await buildCalendarFeedSettingsDto(
      updatedUser ?? user,
      resolvePublicApiBaseUrl(request),
    );
    return reply.send(dto);
  });

  app.get('/api/calendar/feed/:tokenFile', async (request, reply) => {
    const clientIp = extractClientIp(request);

    const ipRate = checkIcalFeedIpRateLimit(clientIp);
    if (!ipRate.allowed) {
      return reply
        .code(429)
        .header('Retry-After', String(ipRate.retryAfterSec))
        .header('Cache-Control', 'no-store')
        .send({ error: 'Zu viele Kalender-Abrufe. Bitte kurz warten.' });
    }

    const invalidLimit = checkIcalFeedInvalidTokenLimit(clientIp);
    if (!invalidLimit.allowed) {
      return reply
        .code(429)
        .header('Retry-After', String(invalidLimit.retryAfterSec))
        .header('Cache-Control', 'no-store')
        .send({ error: 'Zu viele ungültige Kalender-Token-Anfragen.' });
    }

    const { tokenFile } = request.params as { tokenFile: string };
    const match = ICAL_TOKEN_FILE_RE.exec(String(tokenFile ?? '').trim());
    if (!match) {
      recordIcalFeedInvalidTokenFailure(clientIp);
      return reply
        .code(404)
        .header('Cache-Control', 'no-store')
        .header('X-Robots-Tag', 'noindex, nofollow')
        .send({ error: 'Kalender-Feed nicht gefunden oder ungültiger Link.' });
    }

    const token = match[1];
    const user = await loadCalendarFeedUserByToken(token);

    if (
      !user ||
      !user.ical_feed_enabled ||
      !user.is_active ||
      !user.email_verified ||
      !user.admin_approved
    ) {
      recordIcalFeedInvalidTokenFailure(clientIp);
      return reply
        .code(404)
        .header('Cache-Control', 'no-store')
        .header('X-Robots-Tag', 'noindex, nofollow')
        .send({ error: 'Kalender-Feed deaktiviert oder nicht gefunden.' });
    }

    const now = new Date();
    if (isArchivedStudentPastFeedGracePeriod(user, now, ICAL_ARCHIVED_STUDENT_GRACE_DAYS)) {
      await getPool().query(
        `UPDATE users
            SET ical_feed_enabled = FALSE,
                ical_feed_token = NULL
          WHERE id = $1`,
        [user.id],
      );
      await recordSecurityAuditEvent({
        eventType: 'ICAL_FEED_AUTO_DISABLED_ARCHIVED',
        userId: user.id,
        ip: clientIp,
        details: { graceDays: ICAL_ARCHIVED_STUDENT_GRACE_DAYS },
      });
      return reply
        .code(410)
        .header('Cache-Control', 'no-store')
        .header('X-Robots-Tag', 'noindex, nofollow')
        .send({
          error:
            'Dieses Schüler-Konto wurde archiviert; das Kalender-Abo wurde automatisch beendet.',
        });
    }

    await getPool().query(
      'UPDATE users SET ical_feed_last_accessed_at = NOW() WHERE id = $1',
      [user.id],
    );

    const { icsContent } = await generateLiveCalendarFeedForUser({ user, now });

    return reply
      .code(200)
      .header('Content-Type', 'text/calendar; charset=utf-8')
      .header('Cache-Control', 'private, max-age=300')
      .header('Content-Disposition', 'inline; filename="routepilot-kalender.ics"')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .send(icsContent);
  });
}
