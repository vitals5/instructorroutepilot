import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  buildTestPushPayload,
  deriveDeviceLabelFromUserAgent,
  dispatchPushToUserSubscriptions,
  getVapidConfig,
  isValidPushEndpointUrl,
  listUserPushSubscriptions,
  mapPushSubscriptionRow,
  type StoredPushSubscriptionRow,
} from '../services/webPush.js';

const subscribeSchema = z.object({
  endpoint: z.string().trim().min(10).max(2048),
  keys: z.object({
    p256dh: z.string().trim().min(16).max(512),
    auth: z.string().trim().min(8).max(256),
  }),
  deviceLabel: z.string().trim().max(120).optional(),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().trim().min(10).max(2048),
});

const preferencesSchema = z.object({
  pushOnStudentCancel: z.boolean(),
});

const testPushBodySchema = z
  .object({
    subscriptionId: z.string().uuid().optional(),
  })
  .optional();

/**
 * Registers authenticated Web Push subscription, preference, and test delivery routes
 * for instructors, dispatchers, and school admins.
 */
export async function registerPushRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('instructor', 'school_admin', 'dispatcher');

  app.get('/api/push/vapid-public-key', { preHandler: staffGuard }, async (_request, reply) => {
    const vapid = getVapidConfig();
    return reply.send({
      configured: vapid.configured,
      publicKey: vapid.configured ? vapid.publicKey : null,
    });
  });

  app.get('/api/push/subscriptions', { preHandler: staffGuard }, async (request, reply) => {
    const userId = request.authUser!.id;
    const vapid = getVapidConfig();

    const [prefRes, subscriptions] = await Promise.all([
      getPool().query<{ push_on_student_cancel?: boolean }>(
        'SELECT COALESCE(push_on_student_cancel, TRUE) AS push_on_student_cancel FROM users WHERE id = $1 LIMIT 1',
        [userId],
      ),
      listUserPushSubscriptions(userId),
    ]);

    const pushOnStudentCancel =
      prefRes.rows[0]?.push_on_student_cancel !== undefined
        ? Boolean(prefRes.rows[0].push_on_student_cancel)
        : true;

    return reply.send({
      configured: vapid.configured,
      publicKey: vapid.configured ? vapid.publicKey : null,
      pushOnStudentCancel,
      subscriptions,
    });
  });

  app.post('/api/push/subscribe', { preHandler: staffGuard }, async (request, reply) => {
    const parsed = subscribeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Push-Subscription.',
      });
    }

    const { endpoint, keys, deviceLabel } = parsed.data;
    if (!isValidPushEndpointUrl(endpoint)) {
      return reply.code(400).send({
        error: 'Ungültiger Push-Endpunkt: nur öffentliche HTTPS-Push-URLs sind zulässig.',
      });
    }

    const userId = request.authUser!.id;
    const schoolId = request.authUser!.schoolId || userId;
    const effectiveLabel =
      deviceLabel?.trim() || deriveDeviceLabelFromUserAgent(request.headers['user-agent']);

    const upsertRes = await getPool().query<StoredPushSubscriptionRow>(
      `INSERT INTO push_subscriptions (
         user_id, school_id, endpoint, p256dh_key, auth_key, device_label, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             school_id = EXCLUDED.school_id,
             p256dh_key = EXCLUDED.p256dh_key,
             auth_key = EXCLUDED.auth_key,
             device_label = EXCLUDED.device_label,
             is_active = TRUE
       RETURNING id, user_id, school_id, endpoint, p256dh_key, auth_key, device_label,
                 is_active, last_used_at, created_at`,
      [userId, schoolId, endpoint, keys.p256dh, keys.auth, effectiveLabel],
    );

    const savedRow = upsertRes.rows[0];
    const subscription = savedRow ? mapPushSubscriptionRow(savedRow) : null;
    const subscriptions = await listUserPushSubscriptions(userId);

    await recordSecurityAuditEvent({
      eventType: 'PUSH_SUBSCRIPTION_SAVED',
      userId,
      email: request.authUser!.email,
      ip: extractClientIp(request),
      details: {
        subscriptionId: subscription?.id,
        deviceLabel: effectiveLabel,
      },
    });

    return reply.code(201).send({
      subscription,
      subscriptions,
    });
  });

  app.delete('/api/push/subscriptions/:id', { preHandler: staffGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Geräte-ID.' });
    }

    const userId = request.authUser!.id;
    const delRes = await getPool().query<{ id: string }>(
      'DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId],
    );
    if ((delRes.rowCount ?? 0) === 0) {
      return reply.code(404).send({
        error: 'Push-Gerät nicht gefunden oder keine Berechtigung.',
      });
    }

    await recordSecurityAuditEvent({
      eventType: 'PUSH_SUBSCRIPTION_DELETED',
      userId,
      email: request.authUser!.email,
      ip: extractClientIp(request),
      details: { subscriptionId: id },
    });

    const subscriptions = await listUserPushSubscriptions(userId);
    return reply.send({ ok: true, subscriptions });
  });

  app.post('/api/push/unsubscribe', { preHandler: staffGuard }, async (request, reply) => {
    const parsed = unsubscribeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültiger Push-Endpunkt.' });
    }
    const userId = request.authUser!.id;
    const delRes = await getPool().query<{ id: string }>(
      'DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2 RETURNING id',
      [parsed.data.endpoint, userId],
    );
    if ((delRes.rowCount ?? 0) > 0) {
      await recordSecurityAuditEvent({
        eventType: 'PUSH_SUBSCRIPTION_DELETED',
        userId,
        email: request.authUser!.email,
        ip: extractClientIp(request),
        details: { subscriptionId: delRes.rows[0]?.id },
      });
    }
    const subscriptions = await listUserPushSubscriptions(userId);
    return reply.send({
      ok: true,
      removed: (delRes.rowCount ?? 0) > 0,
      subscriptions,
    });
  });

  app.patch('/api/push/preferences', { preHandler: staffGuard }, async (request, reply) => {
    const parsed = preferencesSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Push-Einstellung.' });
    }

    const userId = request.authUser!.id;
    const { pushOnStudentCancel } = parsed.data;
    await getPool().query(
      'UPDATE users SET push_on_student_cancel = $1, updated_at = NOW() WHERE id = $2',
      [pushOnStudentCancel, userId],
    );

    await recordSecurityAuditEvent({
      eventType: 'PUSH_PREFERENCES_UPDATED',
      userId,
      email: request.authUser!.email,
      ip: extractClientIp(request),
      details: { pushOnStudentCancel },
    });

    return reply.send({ pushOnStudentCancel });
  });

  app.post('/api/push/test', { preHandler: staffGuard }, async (request, reply) => {
    const vapid = getVapidConfig();
    if (!vapid.configured) {
      return reply.code(503).send({
        error: 'Web-Push ist auf dem Server noch nicht konfiguriert (VAPID-Schlüssel fehlen).',
      });
    }

    const parsed = testPushBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Test-Push-Anfrage.' });
    }

    const userId = request.authUser!.id;
    const subscriptionId = parsed.data?.subscriptionId;

    const dispatchRes = await dispatchPushToUserSubscriptions({
      userId,
      payload: buildTestPushPayload(),
      subscriptionId,
      vapidConfig: vapid,
    });

    if (subscriptionId && dispatchRes.totalDevices === 0) {
      return reply.code(404).send({
        error: 'Push-Gerät nicht gefunden oder keine Berechtigung.',
      });
    }

    const subscriptions = await listUserPushSubscriptions(userId);

    await recordSecurityAuditEvent({
      eventType: 'PUSH_TEST_SENT',
      userId,
      email: request.authUser!.email,
      ip: extractClientIp(request),
      details: {
        sentCount: dispatchRes.sentCount,
        expiredCleanedCount: dispatchRes.expiredCleanedCount,
        failedCount: dispatchRes.failedCount,
      },
    });

    let message = 'Kein aktives Push-Gerät gefunden.';
    if (dispatchRes.sentCount > 0) {
      message =
        dispatchRes.sentCount === 1
          ? 'Test-Push erfolgreich an 1 Gerät zugestellt.'
          : `Test-Push erfolgreich an ${dispatchRes.sentCount} Geräte zugestellt.`;
      if (dispatchRes.expiredCleanedCount > 0) {
        message += ` (${dispatchRes.expiredCleanedCount} abgelaufene Registrierung(en) automatisch bereinigt.)`;
      }
    } else if (dispatchRes.expiredCleanedCount > 0) {
      message =
        'Das Gerät hat sein Push-Abo beendet (404/410) und wurde automatisch aus deiner Liste entfernt.';
    } else if (dispatchRes.failedCount > 0) {
      message = `Test-Push fehlgeschlagen: ${dispatchRes.lastError || 'Unbekannter Fehler'}`;
    }

    return reply.send({
      ok: dispatchRes.sentCount > 0,
      sentCount: dispatchRes.sentCount,
      expiredCleanedCount: dispatchRes.expiredCleanedCount,
      failedCount: dispatchRes.failedCount,
      subscriptions,
      message,
    });
  });
}
