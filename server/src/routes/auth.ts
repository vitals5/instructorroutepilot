import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { authenticateRequest } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  generateOpaqueToken,
  getAccessTokenTtlSeconds,
  getDummyPasswordHash,
  hashOpaqueToken,
  hashPassword,
  isLegacyPasswordHash,
  REFRESH_TOKEN_TTL_DAYS,
  signJwt,
  verifyJwt,
  verifyPassword,
} from '../services/crypto.js';
import { MAX_PASSWORD_LENGTH, validatePasswordPolicy } from '../services/passwordPolicy.js';
import {
  checkAuthIpRateLimit,
  clearEmailFailures,
  computeNextUserLockoutState,
  EMAIL_FAIL_WINDOW_MS,
  extractClientIp,
  getEmailLockoutState,
  getIpLoginFailureCount,
  recordEmailFailure,
  recordIpLoginFailure,
} from '../services/rateLimit.js';
import {
  CAPTCHA_FAILURE_THRESHOLD,
  getTurnstileConfig,
  verifyTurnstileToken,
} from '../services/turnstile.js';
import { seedInstructorDefaults } from '../services/vehicles.js';
import type { AuthUser, LicenseClass, UserRole } from '../types.js';

const registerSchema = z.object({
  email: z.string().email('Bitte eine gültige E-Mail-Adresse eingeben.'),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  fullName: z.string().min(2, 'Bitte vollständigen Namen angeben.').max(120),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  turnstile_token: z.string().max(2048).optional(),
  turnstileToken: z.string().max(2048).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20).max(512),
});

const logoutSchema = z
  .object({
    refreshToken: z.string().min(1).max(512).optional(),
  })
  .optional();

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  newPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

const acceptInviteSchema = z.object({
  token: z.string().min(20).max(512),
  email: z.string().email('Bitte eine gültige E-Mail-Adresse eingeben.').optional(),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

interface AuthUserRow {
  id: string;
  email: string | null;
  role: UserRole;
  full_name: string;
  instructor_id: string | null;
  license_class: LicenseClass;
  is_active: boolean;
}

function formatAuthUser(row: AuthUserRow): AuthUser {
  return {
    id: row.id,
    email: row.email ?? '',
    role: row.role,
    fullName: row.full_name,
    instructorId: row.instructor_id,
    licenseClass: row.license_class,
    isActive: row.is_active,
  };
}

async function issueSessionTokens(
  db: pg.Pool | pg.PoolClient,
  user: AuthUser,
): Promise<{
  token: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: AuthUser;
}> {
  const expiresIn = getAccessTokenTtlSeconds();
  const accessToken = signJwt(
    {
      sub: user.id,
      role: user.role,
      instructorId: user.instructorId,
    },
    expiresIn,
  );
  const refreshToken = generateOpaqueToken(32);
  const tokenHash = hashOpaqueToken(refreshToken);
  const familyId = randomUUID();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db.query(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [user.id, familyId, tokenHash, expiresAt.toISOString()],
  );

  return {
    token: accessToken,
    accessToken,
    refreshToken,
    expiresIn,
    user,
  };
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/register', async (request, reply) => {
    const clientIp = extractClientIp(request);
    const rateRes = checkAuthIpRateLimit(clientIp, 'auth');
    if (!rateRes.allowed) {
      await recordSecurityAuditEvent({
        eventType: 'RATE_LIMITED',
        ip: clientIp,
        details: { route: '/api/auth/register', minuteCount: rateRes.minuteCount },
      });
      reply.header('Retry-After', String(rateRes.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Zu viele Registrierungsversuche. Bitte warten Sie ${rateRes.retryAfterSec} Sekunden.`,
        retryAfterSec: rateRes.retryAfterSec,
      });
    }

    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Registrierungsdaten.',
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const fullName = parsed.data.fullName.trim();
    const policy = validatePasswordPolicy(parsed.data.password, { email, fullName });
    if (!policy.valid) {
      return reply.code(400).send({
        error: 'WEAK_PASSWORD',
        message: policy.reason,
      });
    }

    const existing = await getPool().query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [email],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      return reply.code(409).send({
        error: 'EMAIL_EXISTS',
        message: 'Diese E-Mail-Adresse ist bereits registriert.',
      });
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const session = await withTransaction(async (client) => {
      const insertRes = await client.query<AuthUserRow>(
        `INSERT INTO users (email, password_hash, role, full_name, is_active, password_updated_at)
         VALUES ($1, $2, 'instructor', $3, TRUE, NOW())
         RETURNING id, email, role, full_name, instructor_id, license_class, is_active`,
        [email, passwordHash, fullName],
      );
      const user = formatAuthUser(insertRes.rows[0]);
      await seedInstructorDefaults(client, user.id);
      return issueSessionTokens(client, user);
    });

    clearEmailFailures(email);
    await recordSecurityAuditEvent({
      eventType: 'REGISTER_SUCCESS',
      userId: session.user.id,
      email,
      ip: clientIp,
    });

    return reply.code(201).send(session);
  });

  app.post('/api/auth/login', async (request, reply) => {
    const clientIp = extractClientIp(request);
    const rateRes = checkAuthIpRateLimit(clientIp, 'auth');
    if (!rateRes.allowed) {
      await recordSecurityAuditEvent({
        eventType: 'RATE_LIMITED',
        ip: clientIp,
        details: { route: '/api/auth/login', minuteCount: rateRes.minuteCount },
      });
      reply.header('Retry-After', String(rateRes.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Zu viele Anmeldeversuche von dieser IP-Adresse. Bitte warten Sie ${rateRes.retryAfterSec} Sekunden.`,
        retryAfterSec: rateRes.retryAfterSec,
      });
    }

    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: 'E-Mail und Passwort sind erforderlich.',
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const nowMs = Date.now();

    const res = await getPool().query<
      AuthUserRow & {
        password_hash: string | null;
        failed_login_attempts: number;
        last_failed_login_at: Date | null;
        locked_until: Date | null;
        lockout_count_24h: number;
        last_lockout_at: Date | null;
      }
    >(
      `SELECT id, email, password_hash, role, full_name, instructor_id, license_class, is_active,
              failed_login_attempts, last_failed_login_at, locked_until, lockout_count_24h, last_lockout_at
       FROM users
       WHERE LOWER(email) = $1`,
      [email],
    );

    const row = res.rows[0];
    const dbLockedUntilMs = row?.locked_until ? new Date(row.locked_until).getTime() : 0;
    const memLock = getEmailLockoutState(email, nowMs);

    if (dbLockedUntilMs > nowMs || memLock.locked) {
      const retryAfterSec = Math.max(
        dbLockedUntilMs > nowMs ? Math.ceil((dbLockedUntilMs - nowMs) / 1000) : 0,
        memLock.retryAfterSec,
        1,
      );
      reply.header('Retry-After', String(retryAfterSec));
      return reply.code(423).send({
        error: 'ACCOUNT_LOCKED',
        message: `Zu viele fehlgeschlagene Anmeldeversuche. Konto temporär gesperrt (${Math.max(1, Math.ceil(retryAfterSec / 60))} Min. warten).`,
        retryAfterSec,
      });
    }

    const turnstileCfg = getTurnstileConfig();
    const activeDbFails =
      row?.last_failed_login_at &&
      nowMs - new Date(row.last_failed_login_at).getTime() <= EMAIL_FAIL_WINDOW_MS
        ? row.failed_login_attempts
        : 0;
    const failureCountBefore = Math.max(
      activeDbFails,
      memLock.failureCount,
      getIpLoginFailureCount(clientIp, nowMs),
    );

    if (turnstileCfg.enabled && failureCountBefore >= CAPTCHA_FAILURE_THRESHOLD) {
      const providedToken = (
        parsed.data.turnstile_token ??
        parsed.data.turnstileToken ??
        ''
      ).trim();
      const captchaValid = providedToken
        ? await verifyTurnstileToken(providedToken, clientIp)
        : false;
      if (!captchaValid) {
        await recordSecurityAuditEvent({
          eventType: 'CAPTCHA_CHALLENGE',
          userId: row?.id ?? null,
          email,
          ip: clientIp,
          details: { reason: providedToken ? 'invalid_token' : 'missing_token' },
        });
        return reply.code(403).send({
          error: 'CAPTCHA_REQUIRED',
          message: 'Bitte bestätigen Sie die Sicherheitsprüfung (Turnstile), bevor Sie fortfahren.',
          require_captcha: true,
          turnstile_site_key: turnstileCfg.siteKey,
        });
      }
    }

    // Always verify against Argon2id (real or dummy hash) to prevent timing-based enumeration
    let passwordOk = false;
    if (!row || !row.password_hash) {
      await verifyPassword(parsed.data.password, await getDummyPasswordHash());
      passwordOk = false;
    } else {
      passwordOk = await verifyPassword(parsed.data.password, row.password_hash);
    }

    if (!passwordOk) {
      const ipFailCount = recordIpLoginFailure(clientIp, nowMs);
      const memNext = recordEmailFailure(email, nowMs);

      let locked = memNext.locked;
      let retryAfterSec = memNext.retryAfterSec;
      let lockDurationMin = memNext.lockDurationMin;
      let nextFailCount = Math.max(memNext.failureCount, ipFailCount);

      if (row) {
        const nextDb = computeNextUserLockoutState(
          {
            failedAttempts: row.failed_login_attempts,
            lastFailedAt: row.last_failed_login_at,
            lockoutCount24h: row.lockout_count_24h,
            lastLockoutAt: row.last_lockout_at,
          },
          nowMs,
        );
        await getPool().query(
          `UPDATE users
           SET failed_login_attempts = $1,
               last_failed_login_at = $2,
               locked_until = $3,
               lockout_count_24h = $4,
               last_lockout_at = $5
           WHERE id = $6`,
          [
            nextDb.failedAttempts,
            nextDb.lastFailedAt.toISOString(),
            nextDb.lockedUntil ? nextDb.lockedUntil.toISOString() : null,
            nextDb.lockoutCount24h,
            nextDb.lastLockoutAt ? nextDb.lastLockoutAt.toISOString() : null,
            row.id,
          ],
        );
        locked = locked || nextDb.locked;
        retryAfterSec = Math.max(retryAfterSec, nextDb.retryAfterSec);
        lockDurationMin = Math.max(lockDurationMin, nextDb.lockMinutes);
        nextFailCount = Math.max(nextFailCount, nextDb.failureCountForCaptcha);
      }

      await recordSecurityAuditEvent({
        eventType: 'LOGIN_FAILED',
        userId: row?.id ?? null,
        email,
        ip: clientIp,
        details: { locked },
      });

      if (locked) {
        await recordSecurityAuditEvent({
          eventType: 'ACCOUNT_LOCKED',
          userId: row?.id ?? null,
          email,
          ip: clientIp,
          details: { lockMinutes: lockDurationMin },
        });
        reply.header('Retry-After', String(retryAfterSec));
        return reply.code(423).send({
          error: 'ACCOUNT_LOCKED',
          message: `Zu viele fehlgeschlagene Anmeldeversuche. Konto für ${lockDurationMin} Minuten gesperrt.`,
          retryAfterSec,
        });
      }

      return reply.code(401).send({
        error: 'INVALID_CREDENTIALS',
        message: 'E-Mail-Adresse oder Passwort ungültig.',
        ...(turnstileCfg.enabled && nextFailCount >= CAPTCHA_FAILURE_THRESHOLD
          ? { require_captcha: true, turnstile_site_key: turnstileCfg.siteKey }
          : {}),
      });
    }

    if (!row.is_active) {
      await recordSecurityAuditEvent({
        eventType: 'LOGIN_FAILED',
        userId: row.id,
        email,
        ip: clientIp,
        details: { reason: 'account_disabled' },
      });
      return reply.code(403).send({
        error: 'ACCOUNT_DISABLED',
        message: 'Dieses Konto wurde vom Administrator deaktiviert.',
      });
    }

    const user = formatAuthUser(row);
    const shouldRehash = row.password_hash ? isLegacyPasswordHash(row.password_hash) : false;
    const upgradedHash = shouldRehash ? await hashPassword(parsed.data.password) : null;

    const session = await withTransaction(async (client) => {
      if (upgradedHash) {
        await client.query(
          `UPDATE users
           SET password_hash = $1,
               password_updated_at = COALESCE(password_updated_at, NOW()),
               failed_login_attempts = 0,
               last_failed_login_at = NULL,
               locked_until = NULL,
               updated_at = NOW()
           WHERE id = $2`,
          [upgradedHash, user.id],
        );
      } else {
        await client.query(
          `UPDATE users
           SET failed_login_attempts = 0,
               last_failed_login_at = NULL,
               locked_until = NULL
           WHERE id = $1`,
          [user.id],
        );
      }
      return issueSessionTokens(client, user);
    });

    clearEmailFailures(email);
    await recordSecurityAuditEvent({
      eventType: 'LOGIN_SUCCESS',
      userId: user.id,
      email,
      ip: clientIp,
      ...(shouldRehash ? { details: { hashUpgraded: 'argon2id' } } : {}),
    });

    return reply.send(session);
  });

  app.post('/api/auth/refresh', async (request, reply) => {
    const clientIp = extractClientIp(request);
    const rateRes = checkAuthIpRateLimit(clientIp, 'refresh');
    if (!rateRes.allowed) {
      await recordSecurityAuditEvent({
        eventType: 'RATE_LIMITED',
        ip: clientIp,
        details: { route: '/api/auth/refresh', minuteCount: rateRes.minuteCount },
      });
      reply.header('Retry-After', String(rateRes.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: 'Zu viele Sitzungs-Aktualisierungen.',
        retryAfterSec: rateRes.retryAfterSec,
      });
    }

    const parsed = refreshSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: 'Aktualisierungs-Token erforderlich.',
      });
    }

    const tokenHash = hashOpaqueToken(parsed.data.refreshToken.trim());

    const outcome = await withTransaction(async (client) => {
      const rtRes = await client.query<{
        id: string;
        user_id: string;
        family_id: string;
        expires_at: Date | string;
        revoked_at: Date | string | null;
      }>(
        `SELECT id, user_id, family_id, expires_at, revoked_at
         FROM refresh_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash],
      );

      if (rtRes.rowCount === 0) {
        return { ok: false as const, error: 'INVALID_REFRESH_TOKEN' as const };
      }

      const rt = rtRes.rows[0];
      if (rt.revoked_at !== null) {
        await client.query(
          `UPDATE refresh_tokens
           SET revoked_at = COALESCE(revoked_at, NOW())
           WHERE family_id = $1`,
          [rt.family_id],
        );
        return {
          ok: false as const,
          error: 'REFRESH_TOKEN_REUSED' as const,
          userId: rt.user_id,
          familyId: rt.family_id,
        };
      }

      if (new Date(rt.expires_at).getTime() <= Date.now()) {
        await client.query(
          'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1',
          [rt.id],
        );
        return { ok: false as const, error: 'REFRESH_TOKEN_EXPIRED' as const };
      }

      const userRes = await client.query<AuthUserRow>(
        'SELECT id, email, role, full_name, instructor_id, license_class, is_active FROM users WHERE id = $1',
        [rt.user_id],
      );
      const userRow = userRes.rows[0];
      if (!userRow || !userRow.is_active) {
        await client.query(
          `UPDATE refresh_tokens
           SET revoked_at = COALESCE(revoked_at, NOW())
           WHERE family_id = $1`,
          [rt.family_id],
        );
        return { ok: false as const, error: 'ACCOUNT_DISABLED' as const };
      }

      const nextRefreshToken = generateOpaqueToken(32);
      const nextHash = hashOpaqueToken(nextRefreshToken);
      const nextExpiresAt = new Date(
        Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      );

      const insRes = await client.query<{ id: string }>(
        `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [userRow.id, rt.family_id, nextHash, nextExpiresAt.toISOString()],
      );

      await client.query(
        'UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_id = $1 WHERE id = $2',
        [insRes.rows[0].id, rt.id],
      );

      await client.query(
        "DELETE FROM refresh_tokens WHERE expires_at < NOW() - INTERVAL '7 days'",
      );

      const user = formatAuthUser(userRow);
      const expiresIn = getAccessTokenTtlSeconds();
      const accessToken = signJwt(
        { sub: user.id, role: user.role, instructorId: user.instructorId },
        expiresIn,
      );

      return {
        ok: true as const,
        payload: {
          token: accessToken,
          accessToken,
          refreshToken: nextRefreshToken,
          expiresIn,
          user,
        },
      };
    });

    if (!outcome.ok) {
      if (outcome.error === 'REFRESH_TOKEN_REUSED') {
        await recordSecurityAuditEvent({
          eventType: 'REFRESH_REPLAY_DETECTED',
          userId: outcome.userId,
          ip: clientIp,
          details: { familyId: outcome.familyId },
        });
        return reply.code(401).send({
          error: 'REFRESH_TOKEN_REUSED',
          message: 'Sitzung aus Sicherheitsgründen beendet. Bitte neu anmelden.',
        });
      }
      if (outcome.error === 'REFRESH_TOKEN_EXPIRED') {
        return reply.code(401).send({
          error: 'REFRESH_TOKEN_EXPIRED',
          message: 'Sitzung abgelaufen. Bitte neu anmelden.',
        });
      }
      if (outcome.error === 'ACCOUNT_DISABLED') {
        return reply.code(401).send({
          error: 'ACCOUNT_DISABLED',
          message: 'Benutzerkonto ist deaktiviert oder nicht vorhanden.',
        });
      }
      return reply.code(401).send({
        error: 'INVALID_REFRESH_TOKEN',
        message: 'Sitzung ungültig. Bitte neu anmelden.',
      });
    }

    return reply.send(outcome.payload);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const clientIp = extractClientIp(request);
    const parsed = logoutSchema.safeParse(request.body);
    const rawRefresh = parsed.success ? parsed.data?.refreshToken?.trim() : undefined;

    let auditUserId: string | null = null;
    const authHeader = request.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const claims = verifyJwt(authHeader.slice('Bearer '.length).trim());
      if (claims) auditUserId = claims.sub;
    }

    if (rawRefresh) {
      const tokenHash = hashOpaqueToken(rawRefresh);
      await withTransaction(async (client) => {
        const res = await client.query<{ user_id: string; family_id: string }>(
          'SELECT user_id, family_id FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE',
          [tokenHash],
        );
        if (res.rowCount && res.rowCount > 0) {
          auditUserId = res.rows[0].user_id;
          await client.query(
            `UPDATE refresh_tokens
             SET revoked_at = COALESCE(revoked_at, NOW())
             WHERE family_id = $1`,
            [res.rows[0].family_id],
          );
        }
      });
    }

    if (auditUserId) {
      await recordSecurityAuditEvent({
        eventType: 'LOGOUT',
        userId: auditUserId,
        ip: clientIp,
      });
    }

    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', { preHandler: authenticateRequest }, async (request) => {
    return { user: request.authUser };
  });

  app.post(
    '/api/auth/change-password',
    { preHandler: authenticateRequest },
    async (request, reply) => {
      const parsed = changePasswordSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültiges Passwort.',
        });
      }

      const authUser = request.authUser!;
      const clientIp = extractClientIp(request);

      const policy = validatePasswordPolicy(parsed.data.newPassword, {
        email: authUser.email,
        fullName: authUser.fullName,
      });
      if (!policy.valid) {
        return reply.code(400).send({
          error: 'WEAK_PASSWORD',
          message: policy.reason,
        });
      }

      const res = await getPool().query<{ password_hash: string | null }>(
        'SELECT password_hash FROM users WHERE id = $1',
        [authUser.id],
      );
      const currentHash = res.rows[0]?.password_hash;
      if (!currentHash || !(await verifyPassword(parsed.data.currentPassword, currentHash))) {
        return reply.code(400).send({ error: 'Aktuelles Passwort stimmt nicht.' });
      }

      const nextHash = await hashPassword(parsed.data.newPassword);
      const nextSession = await withTransaction(async (client) => {
        await client.query(
          `UPDATE users
           SET password_hash = $1, password_updated_at = NOW(), updated_at = NOW()
           WHERE id = $2`,
          [nextHash, authUser.id],
        );
        await client.query(
          `UPDATE refresh_tokens
           SET revoked_at = COALESCE(revoked_at, NOW())
           WHERE user_id = $1`,
          [authUser.id],
        );
        return issueSessionTokens(client, authUser);
      });

      await recordSecurityAuditEvent({
        eventType: 'PASSWORD_CHANGED',
        userId: authUser.id,
        email: authUser.email,
        ip: clientIp,
      });

      return reply.send({
        ok: true,
        message: 'Passwort wurde aktualisiert.',
        token: nextSession.token,
        accessToken: nextSession.accessToken,
        refreshToken: nextSession.refreshToken,
        expiresIn: nextSession.expiresIn,
      });
    },
  );

  app.get('/api/auth/invite/:token', async (request, reply) => {
    const clientIp = extractClientIp(request);
    const rateRes = checkAuthIpRateLimit(clientIp, 'auth');
    if (!rateRes.allowed) {
      reply.header('Retry-After', String(rateRes.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Zu viele Anfragen. Bitte warten Sie ${rateRes.retryAfterSec} Sekunden.`,
        retryAfterSec: rateRes.retryAfterSec,
      });
    }

    const { token } = request.params as { token: string };
    const cleanToken = (token ?? '').trim();
    if (cleanToken.length < 20 || cleanToken.length > 512) {
      return reply.code(404).send({
        error: 'INVITE_INVALID',
        message: 'Einladungslink ist ungültig oder abgelaufen.',
      });
    }

    const res = await getPool().query<{
      full_name: string;
      email: string | null;
      expires_at: Date | string;
    }>(
      `SELECT u.full_name, u.email, si.expires_at
       FROM student_invites si
       JOIN users u ON u.id = si.student_id
       WHERE si.token_hash = $1
         AND si.used_at IS NULL
         AND si.expires_at > NOW()
         AND u.role = 'student'
         AND u.is_active = TRUE`,
      [hashOpaqueToken(cleanToken)],
    );

    if (res.rowCount === 0) {
      return reply.code(404).send({
        error: 'INVITE_INVALID',
        message: 'Einladungslink ist ungültig oder abgelaufen.',
      });
    }

    const row = res.rows[0];
    return reply.send({
      valid: true,
      studentName: row.full_name,
      email: row.email ?? '',
      expiresAt:
        row.expires_at instanceof Date ? row.expires_at.toISOString() : String(row.expires_at),
    });
  });

  app.post('/api/auth/invite/accept', async (request, reply) => {
    const clientIp = extractClientIp(request);
    const rateRes = checkAuthIpRateLimit(clientIp, 'auth');
    if (!rateRes.allowed) {
      await recordSecurityAuditEvent({
        eventType: 'RATE_LIMITED',
        ip: clientIp,
        details: { route: '/api/auth/invite/accept', minuteCount: rateRes.minuteCount },
      });
      reply.header('Retry-After', String(rateRes.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Zu viele Anfragen. Bitte warten Sie ${rateRes.retryAfterSec} Sekunden.`,
        retryAfterSec: rateRes.retryAfterSec,
      });
    }

    const parsed = acceptInviteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Ungültige Einladungsdaten.',
      });
    }

    const cleanToken = parsed.data.token.trim();
    const tokenHash = hashOpaqueToken(cleanToken);

    const outcome = await withTransaction(async (client) => {
      const invRes = await client.query<{
        invite_id: string;
        student_id: string;
        expires_at: Date | string;
        used_at: Date | string | null;
        current_email: string | null;
        full_name: string;
        role: UserRole;
        instructor_id: string | null;
        license_class: LicenseClass;
        is_active: boolean;
      }>(
        `SELECT si.id AS invite_id, si.student_id, si.expires_at, si.used_at,
                u.email AS current_email, u.full_name, u.role, u.instructor_id, u.license_class, u.is_active
         FROM student_invites si
         JOIN users u ON u.id = si.student_id
         WHERE si.token_hash = $1
         FOR UPDATE`,
        [tokenHash],
      );

      if (invRes.rowCount === 0) {
        return {
          ok: false as const,
          status: 404,
          error: 'INVITE_INVALID',
          message: 'Einladungslink ist ungültig oder abgelaufen.',
        };
      }

      const row = invRes.rows[0];
      if (
        row.used_at !== null ||
        new Date(row.expires_at).getTime() <= Date.now() ||
        !row.is_active ||
        row.role !== 'student'
      ) {
        return {
          ok: false as const,
          status: 400,
          error: 'INVITE_INVALID',
          message: 'Einladungslink ist ungültig, abgelaufen oder wurde bereits verwendet.',
        };
      }

      const finalEmail = (
        parsed.data.email?.trim().toLowerCase() ||
        row.current_email?.trim().toLowerCase() ||
        ''
      );
      if (!finalEmail || !z.string().email().safeParse(finalEmail).success) {
        return {
          ok: false as const,
          status: 400,
          error: 'EMAIL_REQUIRED',
          message: 'Bitte eine gültige E-Mail-Adresse angeben.',
        };
      }

      const dup = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2',
        [finalEmail, row.student_id],
      );
      if (dup.rowCount && dup.rowCount > 0) {
        return {
          ok: false as const,
          status: 409,
          error: 'EMAIL_EXISTS',
          message: 'Diese E-Mail-Adresse wird bereits verwendet.',
        };
      }

      const policy = validatePasswordPolicy(parsed.data.password, {
        email: finalEmail,
        fullName: row.full_name,
      });
      if (!policy.valid) {
        return {
          ok: false as const,
          status: 400,
          error: 'WEAK_PASSWORD',
          message: policy.reason || 'Passwort entspricht nicht den Sicherheitsanforderungen.',
        };
      }

      const pwHash = await hashPassword(parsed.data.password);

      await client.query(
        'UPDATE student_invites SET used_at = NOW() WHERE id = $1',
        [row.invite_id],
      );

      const updUser = await client.query<AuthUserRow>(
        `UPDATE users
         SET email = $1,
             password_hash = $2,
             password_updated_at = NOW(),
             failed_login_attempts = 0,
             last_failed_login_at = NULL,
             locked_until = NULL,
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, email, role, full_name, instructor_id, license_class, is_active`,
        [finalEmail, pwHash, row.student_id],
      );

      await client.query(
        `UPDATE refresh_tokens
         SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE user_id = $1`,
        [row.student_id],
      );

      const user = formatAuthUser(updUser.rows[0]);
      const session = await issueSessionTokens(client, user);
      return { ok: true as const, session, email: finalEmail };
    });

    if (!outcome.ok) {
      return reply.code(outcome.status).send({
        error: outcome.error,
        message: outcome.message,
      });
    }

    clearEmailFailures(outcome.email);
    await recordSecurityAuditEvent({
      eventType: 'INVITE_USED',
      userId: outcome.session.user.id,
      email: outcome.email,
      ip: clientIp,
    });

    return reply.send(outcome.session);
  });
}
