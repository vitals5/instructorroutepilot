import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { authenticateRequest } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  generateNumericVerificationCode,
  generateOpaqueToken,
  getAccessTokenTtlSeconds,
  getDummyPasswordHash,
  hashOpaqueToken,
  hashPassword,
  hashVerificationCode,
  isLegacyPasswordHash,
  REFRESH_TOKEN_TTL_DAYS,
  signJwt,
  timingSafeHexEqual,
  verifyJwt,
  verifyPassword,
  verifyReminderUnsubscribeToken,
  verifyShortNoticeOfferToken,
} from '../services/crypto.js';
import {
  ScheduleConflictError,
  checkRideConflictsTx,
  mapPgConflictError,
} from '../services/conflicts.js';
import {
  formatWeekdayDateDe,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
} from '../services/dateUtils.js';
import { formatAddress } from '../services/distance.js';
import { validateEmailDomainPolicy } from '../services/emailPolicy.js';
import { checkFahrlgDailyLimitTx, FahrlgLimitError } from '../services/fahrlgCompliance.js';
import { getAllLegalDocuments, recordUserConsents } from '../services/legal.js';
import {
  formatSmtpError,
  sendDuplicateRegistrationNoticeEmail,
  sendVerificationEmail,
} from '../services/mailer.js';
import {
  cancelPendingRemindersForStudent,
  enqueueRideCreatedNotice,
  resyncUpcomingRemindersForStudent,
  syncRideReminderJob,
  triggerNotificationWorkerSoon,
} from '../services/notifications.js';
import { MAX_PASSWORD_LENGTH, validatePasswordPolicy } from '../services/passwordPolicy.js';
import {
  checkAuthIpRateLimit,
  checkRegistrationIpRateLimit,
  checkResendEmailRateLimit,
  clearEmailFailures,
  computeNextUserLockoutState,
  EMAIL_FAIL_WINDOW_MS,
  extractClientIp,
  getEmailLockoutState,
  getIpLoginFailureCount,
  recordEmailFailure,
  recordIpLoginFailure,
} from '../services/rateLimit.js';
import { getEffectiveSmtpConfig } from '../services/smtpSettings.js';
import {
  CAPTCHA_FAILURE_THRESHOLD,
  getTurnstileConfig,
  verifyTurnstileToken,
} from '../services/turnstile.js';
import {
  seedInstructorDefaults,
  seedInstructorWorkRules,
  resolveRequiredVehicle,
} from '../services/vehicles.js';
import { getDefaultLessonTopicForCategory } from '../services/lessonTopics.js';
import { isRideActiveStatus } from '../services/trainingRules.js';
import {
  loadInstructorBranches,
  loadInstructorVehicles,
  loadInstructorWorkRules,
} from '../services/workspace.js';
import {
  isDispatcherRole,
  isInstructorCapableRole,
  isSchoolAdminRole,
  isStudentRole,
} from '../services/roles.js';
import {
  loadUserPreferredLanguage,
  SUPPORTED_LANGUAGES,
} from '../services/i18n.js';
import type { AuthUser, LicenseClass, SupportedLanguage, UserRole } from '../types.js';

const VERIFICATION_MAX_CODE_ATTEMPTS = 5;
const UNIFIED_REGISTER_MESSAGE =
  'Falls die E-Mail-Adresse gültig ist, wurde eine Bestätigungs-E-Mail versendet. Bitte prüfen Sie Ihr Postfach (auch den Spam-Ordner).';

const registerSchema = z.object({
  email: z.string().email('Bitte eine gültige E-Mail-Adresse eingeben.'),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  fullName: z.string().min(2, 'Bitte vollständigen Namen angeben.').max(120).optional(),
  full_name: z.string().min(2, 'Bitte vollständigen Namen angeben.').max(120).optional(),
  schoolName: z.string().min(2, 'Bitte einen Fahrschulnamen mit mindestens 2 Zeichen angeben.').max(160).optional(),
  school_name: z.string().min(2, 'Bitte einen Fahrschulnamen mit mindestens 2 Zeichen angeben.').max(160).optional(),
  acceptTermsAndPrivacy: z.boolean().optional(),
  accept_terms_and_privacy: z.boolean().optional(),
  acceptDpaAvv: z.boolean().optional(),
  accept_dpa_avv: z.boolean().optional(),
});

const verifyEmailSchema = z.union([
  z.object({
    token: z.string().min(20, 'Ungültiger Verifizierungs-Token.').max(512),
  }),
  z.object({
    email: z.string().email('Bitte eine gültige E-Mail-Adresse eingeben.'),
    code: z.string().min(4, 'Bitte den 6-stelligen Bestätigungscode eingeben.').max(16),
  }),
]);

const resendVerificationSchema = z.object({
  email: z.string().email('Bitte eine gültige E-Mail-Adresse eingeben.'),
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
  acceptStudentNotice: z.boolean().optional(),
  accept_student_notice: z.boolean().optional(),
});

const acceptStaffInviteSchema = z.object({
  token: z.string().min(20).max(512),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  fullName: z.string().min(2).max(120).optional(),
  acceptTermsAndPrivacy: z.boolean().optional(),
  accept_terms_and_privacy: z.boolean().optional(),
});

interface AuthUserRow {
  id: string;
  email: string | null;
  role: UserRole;
  full_name: string;
  school_id?: string | null;
  school_name?: string | null;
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
    schoolId: row.school_id ?? null,
    schoolName: row.school_name ?? null,
    instructorId: row.instructor_id,
    licenseClass: row.license_class,
    isActive: row.is_active,
  };
}

async function loadUserOnboardingCompletedAt(
  db: pg.Pool | pg.PoolClient,
  userId: string,
): Promise<string | null> {
  try {
    const res = await db.query<{ onboarding_completed_at?: Date | string | null }>(
      'SELECT onboarding_completed_at FROM users WHERE id = $1 LIMIT 1',
      [userId],
    );
    const raw = res.rows[0]?.onboarding_completed_at;
    return raw ? new Date(raw).toISOString() : null;
  } catch {
    return null;
  }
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
  const [onboardingCompletedAt, preferredLanguage] = await Promise.all([
    user.onboardingCompletedAt !== undefined
      ? Promise.resolve(user.onboardingCompletedAt)
      : loadUserOnboardingCompletedAt(db, user.id),
    user.preferredLanguage !== undefined
      ? Promise.resolve(user.preferredLanguage)
      : loadUserPreferredLanguage(user.id, db),
  ]);
  const enrichedUser: AuthUser = { ...user, onboardingCompletedAt, preferredLanguage };
  const expiresIn = getAccessTokenTtlSeconds();
  const accessToken = signJwt(
    {
      sub: enrichedUser.id,
      role: enrichedUser.role,
      instructorId: enrichedUser.instructorId,
      schoolId: enrichedUser.schoolId ?? null,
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
    [enrichedUser.id, familyId, tokenHash, expiresAt.toISOString()],
  );

  return {
    token: accessToken,
    accessToken,
    refreshToken,
    expiresIn,
    user: enrichedUser,
  };
}

async function issueVerificationChallenge(
  client: pg.PoolClient,
  userId: string,
  ttlMinutes: number,
): Promise<{ rawToken: string; rawCode: string }> {
  await client.query(
    `UPDATE email_verifications
     SET used_at = COALESCE(used_at, NOW())
     WHERE user_id = $1 AND used_at IS NULL`,
    [userId],
  );

  const rawToken = generateOpaqueToken(32);
  const rawCode = generateNumericVerificationCode(6);
  const tokenHash = hashOpaqueToken(rawToken);
  const codeHash = hashVerificationCode(userId, rawCode);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);

  await client.query(
    `INSERT INTO email_verifications (user_id, token_hash, code_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, tokenHash, codeHash, expiresAt.toISOString()],
  );

  return { rawToken, rawCode };
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  const handleRegisterInstructor = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const clientIp = extractClientIp(request);
    const rateRes = checkRegistrationIpRateLimit(clientIp);
    if (!rateRes.allowed) {
      await recordSecurityAuditEvent({
        eventType: 'RATE_LIMITED',
        ip: clientIp,
        details: {
          route: request.url,
          hourCount: rateRes.hourCount,
          dayCount: rateRes.dayCount,
        },
      });
      reply.header('Retry-After', String(rateRes.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Zu viele Registrierungsversuche von dieser IP-Adresse. Bitte warten Sie ${Math.max(1, Math.ceil(rateRes.retryAfterSec / 60))} Min.`,
        retryAfterSec: rateRes.retryAfterSec,
      });
    }

    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Ungültige Registrierungsdaten.',
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const fullName = (parsed.data.fullName ?? parsed.data.full_name ?? '').trim();
    if (fullName.length < 2) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: 'Bitte vollständigen Namen (mindestens 2 Zeichen) angeben.',
      });
    }

    const acceptTermsAndPrivacy =
      parsed.data.acceptTermsAndPrivacy === true ||
      parsed.data.accept_terms_and_privacy === true;
    const acceptDpaAvv =
      parsed.data.acceptDpaAvv === true ||
      parsed.data.accept_dpa_avv === true;
    if (!acceptTermsAndPrivacy || !acceptDpaAvv) {
      return reply.code(400).send({
        error: 'CONSENT_REQUIRED',
        message:
          'Bitte akzeptieren Sie die AGB / Datenschutzerklärung sowie den Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO).',
      });
    }

    const policy = validatePasswordPolicy(parsed.data.password, { email, fullName });
    if (!policy.valid) {
      return reply.code(400).send({
        error: 'WEAK_PASSWORD',
        message: policy.reason,
      });
    }

    const smtpCfg = await getEffectiveSmtpConfig();
    const domainCheck = validateEmailDomainPolicy(email, {
      blockDisposable: smtpCfg.blockDisposableEmails,
      allowedDomainsRaw: smtpCfg.allowedEmailDomains,
    });
    if (!domainCheck.ok) {
      return reply.code(400).send({
        error: domainCheck.errorCode,
        message: domainCheck.message,
      });
    }

    if (!smtpCfg.configured) {
      return reply.code(503).send({
        error: 'SMTP_NOT_CONFIGURED',
        message:
          'Die E-Mail-Verifizierung ist aktuell nicht konfiguriert. Bitte kontaktieren Sie den Administrator.',
      });
    }

    // Equalize password-hashing time before querying existing users
    const passwordHash = await hashPassword(parsed.data.password);

    const existingRes = await getPool().query<{
      id: string;
      role: UserRole;
      full_name: string;
      is_active: boolean;
      email_verified: boolean;
    }>(
      `SELECT id, role, full_name, is_active, COALESCE(email_verified, TRUE) AS email_verified
       FROM users
       WHERE LOWER(email) = $1`,
      [email],
    );

    const existing = existingRes.rows[0];

    if (!existing) {
      const legalInfo = await getAllLegalDocuments();
      const versionMap = new Map(legalInfo.documents.map((d) => [d.docType, d.version]));
      const schoolName =
        (parsed.data.schoolName ?? parsed.data.school_name ?? '').trim() ||
        `Fahrschule ${fullName}`;
      const dpaVersion = versionMap.get('dpa_avv') || '1.0';

      const created = await withTransaction(async (client) => {
        const schoolRes = await client.query<{ id: string }>(
          `INSERT INTO driving_schools (name, dpa_accepted_at, dpa_version)
           VALUES ($1, NOW(), $2)
           RETURNING id`,
          [schoolName, dpaVersion],
        );
        const schoolId = schoolRes.rows[0]?.id ?? randomUUID();

        const insertRes = await client.query<AuthUserRow>(
          `INSERT INTO users (
             email, password_hash, role, full_name, school_id, is_active, password_updated_at,
             email_verified, admin_approved
           )
           VALUES ($1, $2, 'school_admin', $3, $4, TRUE, NOW(), FALSE, $5)
           RETURNING id, email, role, full_name, school_id, instructor_id, license_class, is_active`,
          [email, passwordHash, fullName, schoolId, !smtpCfg.requireAdminApproval],
        );
        const user = formatAuthUser({ ...insertRes.rows[0], school_name: schoolName });
        await seedInstructorDefaults(client, user.id, schoolId);
        await recordUserConsents(
          client,
          user.id,
          [
            { consentType: 'terms', documentVersion: versionMap.get('terms') || '1.0' },
            { consentType: 'privacy', documentVersion: versionMap.get('privacy') || '1.0' },
            { consentType: 'dpa_avv', documentVersion: dpaVersion },
          ],
          clientIp,
        );
        const challenge = await issueVerificationChallenge(
          client,
          user.id,
          smtpCfg.verificationTtlMinutes,
        );
        return { user, challenge, schoolId };
      });

      try {
        await sendVerificationEmail({
          to: email,
          fullName: created.user.fullName,
          token: created.challenge.rawToken,
          code: created.challenge.rawCode,
          ttlMinutes: smtpCfg.verificationTtlMinutes,
          config: smtpCfg,
        });
      } catch (err) {
        // Clean up unverified user (and newly created empty school) if initial email dispatch failed
        await getPool()
          .query('DELETE FROM users WHERE id = $1 AND email_verified = FALSE', [
            created.user.id,
          ])
          .catch(() => undefined);
        await getPool()
          .query(
            'DELETE FROM driving_schools WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM users WHERE school_id = $1)',
            [created.schoolId],
          )
          .catch(() => undefined);
        const formatted = formatSmtpError(err);
        return reply.code(502).send({
          error: 'SMTP_DELIVERY_FAILED',
          message: `Bestätigungs-E-Mail konnte nicht gesendet werden (${formatted.message}).`,
        });
      }

      clearEmailFailures(email);
      await recordSecurityAuditEvent({
        eventType: 'REGISTER_PENDING_VERIFICATION',
        userId: created.user.id,
        email,
        ip: clientIp,
        details: { schoolId: created.schoolId, role: created.user.role },
      });

      return reply.code(202).send({
        ok: true,
        requiresVerification: true,
        message: UNIFIED_REGISTER_MESSAGE,
      });
    }

    // Existing account: never reveal existence (HTTP 202 with identical body & no tokens)
    if (isInstructorCapableRole(existing.role) && !existing.email_verified && existing.is_active) {
      const resendLimit = checkResendEmailRateLimit(email);
      if (resendLimit.allowed) {
        const challenge = await withTransaction((client) =>
          issueVerificationChallenge(client, existing.id, smtpCfg.verificationTtlMinutes),
        );
        await sendVerificationEmail({
          to: email,
          fullName: existing.full_name,
          token: challenge.rawToken,
          code: challenge.rawCode,
          ttlMinutes: smtpCfg.verificationTtlMinutes,
          config: smtpCfg,
        }).catch(() => undefined);
      }
    } else if (existing.is_active && existing.email_verified) {
      const noticeLimit = checkResendEmailRateLimit(email);
      if (noticeLimit.allowed) {
        await sendDuplicateRegistrationNoticeEmail({
          to: email,
          fullName: existing.full_name,
          config: smtpCfg,
        }).catch(() => undefined);
      }
    }

    await recordSecurityAuditEvent({
      eventType: 'REGISTER_DUPLICATE_ATTEMPT',
      userId: existing.id,
      email,
      ip: clientIp,
      details: { alreadyVerified: existing.email_verified },
    });

    return reply.code(202).send({
      ok: true,
      requiresVerification: true,
      message: UNIFIED_REGISTER_MESSAGE,
    });
  };

  app.post('/api/auth/register-instructor', handleRegisterInstructor);
  app.post('/api/auth/register', handleRegisterInstructor);

  app.post('/api/auth/verify-email', async (request, reply) => {
    const clientIp = extractClientIp(request);
    const rateRes = checkAuthIpRateLimit(clientIp, 'auth');
    if (!rateRes.allowed) {
      await recordSecurityAuditEvent({
        eventType: 'RATE_LIMITED',
        ip: clientIp,
        details: { route: '/api/auth/verify-email', minuteCount: rateRes.minuteCount },
      });
      reply.header('Retry-After', String(rateRes.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Zu viele Anfragen. Bitte warten Sie ${rateRes.retryAfterSec} Sekunden.`,
        retryAfterSec: rateRes.retryAfterSec,
      });
    }

    const parsed = verifyEmailSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Ungültige Verifizierungsdaten.',
      });
    }

    if ('token' in parsed.data) {
      const tokenHash = hashOpaqueToken(parsed.data.token.trim());
      const outcome = await withTransaction(async (client) => {
        const res = await client.query<{
          verification_id: string;
          user_id: string;
          expires_at: Date | string;
          used_at: Date | string | null;
          attempts: number;
          email: string | null;
          is_active: boolean;
          admin_approved: boolean;
        }>(
          `SELECT ev.id AS verification_id, ev.user_id, ev.expires_at, ev.used_at, ev.attempts,
                  u.email, u.is_active, COALESCE(u.admin_approved, TRUE) AS admin_approved
           FROM email_verifications ev
           JOIN users u ON u.id = ev.user_id
           WHERE ev.token_hash = $1
           FOR UPDATE`,
          [tokenHash],
        );

        if (res.rowCount === 0) {
          return {
            ok: false as const,
            error: 'VERIFICATION_INVALID',
            message: 'Der Bestätigungslink ist ungültig oder abgelaufen.',
            userId: null,
          };
        }

        const row = res.rows[0];
        if (
          row.used_at !== null ||
          row.attempts >= VERIFICATION_MAX_CODE_ATTEMPTS ||
          new Date(row.expires_at).getTime() <= Date.now() ||
          !row.is_active
        ) {
          return {
            ok: false as const,
            error: 'VERIFICATION_INVALID',
            message: 'Dieser Bestätigungslink ist abgelaufen oder wurde bereits verwendet.',
            userId: row.user_id,
          };
        }

        await client.query(
          `UPDATE email_verifications
           SET used_at = COALESCE(used_at, NOW())
           WHERE user_id = $1 AND used_at IS NULL`,
          [row.user_id],
        );
        await client.query(
          `UPDATE users
           SET email_verified = TRUE,
               email_verified_at = COALESCE(email_verified_at, NOW()),
               updated_at = NOW()
           WHERE id = $1`,
          [row.user_id],
        );

        return {
          ok: true as const,
          userId: row.user_id,
          email: row.email ?? '',
          requiresAdminApproval: !row.admin_approved,
        };
      });

      if (!outcome.ok) {
        await recordSecurityAuditEvent({
          eventType: 'EMAIL_VERIFICATION_FAILED',
          userId: outcome.userId,
          ip: clientIp,
          details: { mode: 'token', error: outcome.error },
        });
        return reply.code(400).send({
          error: outcome.error,
          message: outcome.message,
        });
      }

      await recordSecurityAuditEvent({
        eventType: 'EMAIL_VERIFIED',
        userId: outcome.userId,
        email: outcome.email,
        ip: clientIp,
        details: { mode: 'token' },
      });

      return reply.send({
        ok: true,
        verified: true,
        email: outcome.email,
        requiresAdminApproval: outcome.requiresAdminApproval,
        message: outcome.requiresAdminApproval
          ? 'Ihre E-Mail-Adresse wurde bestätigt. Ihr Konto wartet nun noch auf die Freigabe durch einen Administrator.'
          : 'Ihre E-Mail-Adresse wurde erfolgreich bestätigt. Sie können sich jetzt anmelden.',
      });
    }

    // 6-digit code mode
    const email = parsed.data.email.trim().toLowerCase();
    const cleanCode = parsed.data.code.replace(/[\s-]+/g, '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return reply.code(400).send({
        error: 'VERIFICATION_CODE_INVALID',
        message: 'Bitte einen gültigen 6-stelligen Zahlencode eingeben.',
      });
    }

    const codeOutcome = await withTransaction(async (client) => {
      const userRes = await client.query<{
        id: string;
        email: string;
        is_active: boolean;
        email_verified: boolean;
        admin_approved: boolean;
      }>(
        `SELECT id, email, is_active,
                COALESCE(email_verified, TRUE) AS email_verified,
                COALESCE(admin_approved, TRUE) AS admin_approved
         FROM users
         WHERE LOWER(email) = $1 AND role IN ('instructor', 'school_admin')`,
        [email],
      );

      const user = userRes.rows[0];
      if (!user || !user.is_active) {
        return {
          ok: false as const,
          error: 'VERIFICATION_CODE_INVALID',
          message: 'Bestätigungscode ungültig oder abgelaufen.',
          userId: null,
        };
      }

      const evRes = await client.query<{
        id: string;
        code_hash: string | null;
        attempts: number;
        expires_at: Date | string;
        used_at: Date | string | null;
      }>(
        `SELECT id, code_hash, attempts, expires_at, used_at
         FROM email_verifications
         WHERE user_id = $1 AND used_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [user.id],
      );

      if (evRes.rowCount === 0) {
        return {
          ok: false as const,
          error: 'VERIFICATION_CODE_INVALID',
          message:
            'Kein aktiver Bestätigungscode vorhanden. Bitte fordern Sie eine neue E-Mail an.',
          userId: user.id,
        };
      }

      const ev = evRes.rows[0];
      if (new Date(ev.expires_at).getTime() <= Date.now()) {
        await client.query(
          'UPDATE email_verifications SET used_at = NOW() WHERE id = $1',
          [ev.id],
        );
        return {
          ok: false as const,
          error: 'VERIFICATION_INVALID',
          message:
            'Dieser Bestätigungscode ist abgelaufen. Bitte fordern Sie eine neue Bestätigungs-E-Mail an.',
          userId: user.id,
        };
      }

      if (ev.attempts >= VERIFICATION_MAX_CODE_ATTEMPTS || !ev.code_hash) {
        await client.query(
          'UPDATE email_verifications SET used_at = NOW() WHERE id = $1',
          [ev.id],
        );
        return {
          ok: false as const,
          error: 'VERIFICATION_CODE_LOCKED',
          message:
            'Zu viele Fehlversuche. Dieser Code wurde ungültig — bitte fordern Sie einen neuen Code an.',
          userId: user.id,
        };
      }

      const candidateHash = hashVerificationCode(user.id, cleanCode);
      if (!timingSafeHexEqual(candidateHash, ev.code_hash)) {
        const nextAttempts = ev.attempts + 1;
        if (nextAttempts >= VERIFICATION_MAX_CODE_ATTEMPTS) {
          await client.query(
            'UPDATE email_verifications SET attempts = $1, used_at = NOW() WHERE id = $2',
            [nextAttempts, ev.id],
          );
          return {
            ok: false as const,
            error: 'VERIFICATION_CODE_LOCKED',
            message:
              'Zu viele Fehlversuche (5/5). Der Code wurde ungültig — bitte fordern Sie eine neue E-Mail an.',
            userId: user.id,
          };
        }

        await client.query(
          'UPDATE email_verifications SET attempts = $1 WHERE id = $2',
          [nextAttempts, ev.id],
        );
        const remaining = VERIFICATION_MAX_CODE_ATTEMPTS - nextAttempts;
        return {
          ok: false as const,
          error: 'VERIFICATION_CODE_INVALID',
          message: `Bestätigungscode ist falsch (${remaining} ${
            remaining === 1 ? 'Versuch' : 'Versuche'
          } verbleibend).`,
          userId: user.id,
          attemptsRemaining: remaining,
        };
      }

      await client.query(
        `UPDATE email_verifications
         SET used_at = COALESCE(used_at, NOW())
         WHERE user_id = $1 AND used_at IS NULL`,
        [user.id],
      );
      await client.query(
        `UPDATE users
         SET email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             updated_at = NOW()
         WHERE id = $1`,
        [user.id],
      );

      return {
        ok: true as const,
        userId: user.id,
        email: user.email,
        requiresAdminApproval: !user.admin_approved,
      };
    });

    if (!codeOutcome.ok) {
      await recordSecurityAuditEvent({
        eventType: 'EMAIL_VERIFICATION_FAILED',
        userId: codeOutcome.userId,
        email,
        ip: clientIp,
        details: { mode: 'code', error: codeOutcome.error },
      });
      return reply.code(400).send({
        error: codeOutcome.error,
        message: codeOutcome.message,
        ...('attemptsRemaining' in codeOutcome
          ? { attemptsRemaining: codeOutcome.attemptsRemaining }
          : {}),
      });
    }

    await recordSecurityAuditEvent({
      eventType: 'EMAIL_VERIFIED',
      userId: codeOutcome.userId,
      email: codeOutcome.email,
      ip: clientIp,
      details: { mode: 'code' },
    });

    return reply.send({
      ok: true,
      verified: true,
      email: codeOutcome.email,
      requiresAdminApproval: codeOutcome.requiresAdminApproval,
      message: codeOutcome.requiresAdminApproval
        ? 'Ihre E-Mail-Adresse wurde bestätigt. Ihr Konto wartet nun noch auf die Freigabe durch einen Administrator.'
        : 'Ihre E-Mail-Adresse wurde erfolgreich bestätigt. Sie können sich jetzt anmelden.',
    });
  });

  app.post('/api/auth/resend-verification', async (request, reply) => {
    const clientIp = extractClientIp(request);
    const rateRes = checkAuthIpRateLimit(clientIp, 'auth');
    if (!rateRes.allowed) {
      await recordSecurityAuditEvent({
        eventType: 'RATE_LIMITED',
        ip: clientIp,
        details: { route: '/api/auth/resend-verification', minuteCount: rateRes.minuteCount },
      });
      reply.header('Retry-After', String(rateRes.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Zu viele Anfragen. Bitte warten Sie ${rateRes.retryAfterSec} Sekunden.`,
        retryAfterSec: rateRes.retryAfterSec,
      });
    }

    const parsed = resendVerificationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Bitte eine gültige E-Mail-Adresse eingeben.',
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const resendLimit = checkResendEmailRateLimit(email);
    if (!resendLimit.allowed) {
      await recordSecurityAuditEvent({
        eventType: 'RATE_LIMITED',
        email,
        ip: clientIp,
        details: { route: '/api/auth/resend-verification', hourCount: resendLimit.hourCount },
      });
      reply.header('Retry-After', String(resendLimit.retryAfterSec));
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Bitte warten Sie ${resendLimit.retryAfterSec} Sekunden, bevor Sie eine neue Bestätigungs-E-Mail anfordern.`,
        retryAfterSec: resendLimit.retryAfterSec,
      });
    }

    const smtpCfg = await getEffectiveSmtpConfig();
    if (!smtpCfg.configured) {
      return reply.code(503).send({
        error: 'SMTP_NOT_CONFIGURED',
        message:
          'Die E-Mail-Verifizierung ist aktuell nicht konfiguriert. Bitte kontaktieren Sie den Administrator.',
      });
    }

    const userRes = await getPool().query<{
      id: string;
      role: UserRole;
      full_name: string;
      is_active: boolean;
      email_verified: boolean;
    }>(
      `SELECT id, role, full_name, is_active, COALESCE(email_verified, TRUE) AS email_verified
       FROM users
       WHERE LOWER(email) = $1`,
      [email],
    );
    const user = userRes.rows[0];

    if (user && isInstructorCapableRole(user.role) && user.is_active && !user.email_verified) {
      const challenge = await withTransaction((client) =>
        issueVerificationChallenge(client, user.id, smtpCfg.verificationTtlMinutes),
      );
      try {
        await sendVerificationEmail({
          to: email,
          fullName: user.full_name,
          token: challenge.rawToken,
          code: challenge.rawCode,
          ttlMinutes: smtpCfg.verificationTtlMinutes,
          config: smtpCfg,
        });
      } catch (err) {
        const formatted = formatSmtpError(err);
        return reply.code(502).send({
          error: 'SMTP_DELIVERY_FAILED',
          message: `Bestätigungs-E-Mail konnte nicht gesendet werden (${formatted.message}).`,
        });
      }
      await recordSecurityAuditEvent({
        eventType: 'VERIFICATION_RESENT',
        userId: user.id,
        email,
        ip: clientIp,
      });
    }

    return reply.code(202).send({
      ok: true,
      cooldownSec: 60,
      message:
        'Falls ein noch nicht bestätigtes Fahrlehrer-Konto für diese Adresse existiert, wurde eine neue Bestätigungs-E-Mail versendet.',
    });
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
        email_verified: boolean;
        admin_approved: boolean;
        failed_login_attempts: number;
        last_failed_login_at: Date | null;
        locked_until: Date | null;
        lockout_count_24h: number;
        last_lockout_at: Date | null;
      }
    >(
      `SELECT id, email, password_hash, role, full_name, instructor_id, license_class, is_active,
              school_id,
              (SELECT name FROM driving_schools WHERE id = users.school_id) AS school_name,
              COALESCE(email_verified, TRUE) AS email_verified,
              COALESCE(admin_approved, TRUE) AS admin_approved,
              COALESCE(account_status, 'active') AS account_status,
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

    if (!row.is_active || (row as { account_status?: string }).account_status === 'disabled') {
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

    if ((row as { account_status?: string }).account_status === 'pending_activation') {
      return reply.code(403).send({
        error: 'ACCOUNT_PENDING_ACTIVATION',
        message:
          'Dein Fahrschüler-Konto wurde noch nicht aktiviert. Bitte öffne den Einladungslink deines Fahrlehrers.',
      });
    }

    if (!row.email_verified) {
      await recordSecurityAuditEvent({
        eventType: 'LOGIN_BLOCKED_UNVERIFIED',
        userId: row.id,
        email,
        ip: clientIp,
      });
      return reply.code(403).send({
        error: 'EMAIL_NOT_VERIFIED',
        message:
          'Bitte bestätigen Sie zuerst Ihre E-Mail-Adresse über den Bestätigungslink oder den 6-stelligen Code.',
      });
    }

    if (!row.admin_approved) {
      await recordSecurityAuditEvent({
        eventType: 'LOGIN_BLOCKED_PENDING_APPROVAL',
        userId: row.id,
        email,
        ip: clientIp,
      });
      return reply.code(403).send({
        error: 'ADMIN_APPROVAL_REQUIRED',
        message:
          'Ihre E-Mail-Adresse ist bestätigt, aber Ihr Konto wartet noch auf die Freigabe durch einen Administrator.',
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

      const userRes = await client.query<
        AuthUserRow & { email_verified: boolean; admin_approved: boolean }
      >(
        `SELECT id, email, role, full_name, instructor_id, license_class, is_active,
                school_id,
                (SELECT name FROM driving_schools WHERE id = users.school_id) AS school_name,
                COALESCE(email_verified, TRUE) AS email_verified,
                COALESCE(admin_approved, TRUE) AS admin_approved
         FROM users
         WHERE id = $1`,
        [rt.user_id],
      );
      const userRow = userRes.rows[0];
      if (!userRow || !userRow.is_active || !userRow.email_verified || !userRow.admin_approved) {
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

      const baseUser = formatAuthUser(userRow);
      const onboardingCompletedAt = await loadUserOnboardingCompletedAt(client, baseUser.id);
      const user: AuthUser = { ...baseUser, onboardingCompletedAt };
      const expiresIn = getAccessTokenTtlSeconds();
      const accessToken = signJwt(
        {
          sub: user.id,
          role: user.role,
          instructorId: user.instructorId,
          schoolId: user.schoolId ?? null,
        },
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
    const [onboardingCompletedAt, preferredLanguage] = await Promise.all([
      loadUserOnboardingCompletedAt(getPool(), request.authUser!.id),
      loadUserPreferredLanguage(request.authUser!.id),
    ]);
    return {
      user: {
        ...request.authUser!,
        onboardingCompletedAt,
        preferredLanguage,
      },
    };
  });

  app.patch('/api/auth/language', { preHandler: authenticateRequest }, async (request, reply) => {
    const langSchema = z.object({
      preferredLanguage: z.enum(SUPPORTED_LANGUAGES as ['de', ...SupportedLanguage[]]),
    });
    const parsed = langSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültiger Sprachcode.' });
    }
    const authUser = request.authUser!;
    const nextLang = parsed.data.preferredLanguage;
    await getPool()
      .query(
        `UPDATE users
            SET preferred_language = $1,
                updated_at = NOW()
          WHERE id = $2`,
        [nextLang, authUser.id],
      )
      .catch(() => undefined);

    await recordSecurityAuditEvent({
      eventType: 'USER_LANGUAGE_UPDATED',
      userId: authUser.id,
      email: authUser.email,
      ip: extractClientIp(request),
      details: { preferredLanguage: nextLang, role: authUser.role },
    });

    return reply.send({ preferredLanguage: nextLang });
  });

  app.post('/api/auth/onboarding/complete', { preHandler: authenticateRequest }, async (request, reply) => {
    const authUser = request.authUser!;
    const nowIso = new Date().toISOString();
    const res = await getPool().query<{ onboarding_completed_at: Date | string }>(
      `UPDATE users
          SET onboarding_completed_at = COALESCE(onboarding_completed_at, NOW()),
              updated_at = NOW()
        WHERE id = $1
        RETURNING onboarding_completed_at`,
      [authUser.id],
    );
    const completedAt = res.rows[0]?.onboarding_completed_at
      ? new Date(res.rows[0].onboarding_completed_at).toISOString()
      : nowIso;

    await recordSecurityAuditEvent({
      eventType: authUser.role === 'student' ? 'STUDENT_ONBOARDING_COMPLETED' : 'USER_ONBOARDING_COMPLETED',
      userId: authUser.id,
      ip: extractClientIp(request),
      details: { role: authUser.role },
    });

    return reply.send({ onboardingCompletedAt: completedAt });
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
      instructor_name: string | null;
      expires_at: Date | string;
    }>(
      `SELECT u.full_name, u.email, inst.full_name AS instructor_name, si.expires_at
       FROM student_invites si
       JOIN users u ON u.id = si.student_id
       LEFT JOIN users inst ON inst.id = u.instructor_id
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
    const legal = await getAllLegalDocuments();
    const privacyVer =
      legal.documents.find((d) => d.docType === 'privacy')?.version || '1.0';
    const termsVer =
      legal.documents.find((d) => d.docType === 'terms')?.version || '1.0';
    return reply.send({
      valid: true,
      studentName: row.full_name,
      email: row.email ?? '',
      instructorName: row.instructor_name ?? null,
      privacyVersion: privacyVer,
      termsVersion: termsVer,
      expiresAt:
        row.expires_at instanceof Date ? row.expires_at.toISOString() : String(row.expires_at),
    });
  });

  const handleAcceptStudentInvite = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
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

    const acceptStudentNotice =
      parsed.data.acceptStudentNotice === true ||
      parsed.data.accept_student_notice === true;
    if (!acceptStudentNotice) {
      return reply.code(400).send({
        error: 'CONSENT_REQUIRED',
        message:
          'Bitte bestätigen Sie den Datenschutzhinweis, um Ihren Schüler-Zugang zu aktivieren.',
      });
    }

    const cleanToken = parsed.data.token.trim();
    const tokenHash = hashOpaqueToken(cleanToken);
    const legalDocs = await getAllLegalDocuments();
    const privacyVer =
      legalDocs.documents.find((d) => d.docType === 'privacy')?.version || '1.0';
    const termsVer =
      legalDocs.documents.find((d) => d.docType === 'terms')?.version || '1.0';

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
             email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             admin_approved = TRUE,
             account_status = 'active',
             activated_at = COALESCE(activated_at, NOW()),
             reminder_emails_enabled = TRUE,
             failed_login_attempts = 0,
             last_failed_login_at = NULL,
             locked_until = NULL,
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, email, role, full_name, school_id, instructor_id, license_class, is_active`,
        [finalEmail, pwHash, row.student_id],
      );

      await client.query(
        `UPDATE refresh_tokens
         SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE user_id = $1`,
        [row.student_id],
      );

      await recordUserConsents(
        client,
        row.student_id,
        [
          { consentType: 'student_notice', documentVersion: privacyVer },
          { consentType: 'terms', documentVersion: termsVer },
        ],
        clientIp,
      );

      const user = formatAuthUser(updUser.rows[0]);
      if (user.schoolId) {
        const sRes = await client
          .query<{ name: string }>('SELECT name FROM driving_schools WHERE id = $1', [user.schoolId])
          .catch(() => ({ rows: [] as Array<{ name: string }> }));
        user.schoolName = sRes.rows[0]?.name ?? null;
      }
      const session = await issueSessionTokens(client, user);
      return { ok: true as const, session, email: finalEmail };
    });

    if (!outcome.ok) {
      return reply.code(outcome.status).send({
        error: outcome.error,
        message: outcome.message,
      });
    }

    await resyncUpcomingRemindersForStudent(outcome.session.user.id).catch(() => {});
    clearEmailFailures(outcome.email);
    await recordSecurityAuditEvent({
      eventType: 'INVITE_USED',
      userId: outcome.session.user.id,
      email: outcome.email,
      ip: clientIp,
    });

    return reply.send(outcome.session);
  };

  app.post('/api/auth/invite/accept', handleAcceptStudentInvite);
  app.post('/api/auth/activate-invite', handleAcceptStudentInvite);

  // --- Staff Invites (instructor, dispatcher, school_admin) ---
  app.get('/api/auth/staff-invite/:token', async (request, reply) => {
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
        message: 'Mitarbeiter-Einladungslink ist ungültig oder abgelaufen.',
      });
    }

    const res = await getPool().query<{
      full_name: string;
      email: string;
      role: 'school_admin' | 'instructor' | 'dispatcher';
      school_name: string | null;
      expires_at: Date | string;
    }>(
      `SELECT si.full_name, si.email, si.role, ds.name AS school_name, si.expires_at
         FROM staff_invites si
         JOIN driving_schools ds ON ds.id = si.school_id
        WHERE si.token_hash = $1
          AND si.used_at IS NULL
          AND si.expires_at > NOW()`,
      [hashOpaqueToken(cleanToken)],
    );

    if (res.rowCount === 0) {
      return reply.code(404).send({
        error: 'INVITE_INVALID',
        message: 'Mitarbeiter-Einladungslink ist ungültig oder abgelaufen.',
      });
    }

    const row = res.rows[0];
    const legal = await getAllLegalDocuments();
    const privacyVer =
      legal.documents.find((d) => d.docType === 'privacy')?.version || '1.0';
    const termsVer =
      legal.documents.find((d) => d.docType === 'terms')?.version || '1.0';

    return reply.send({
      valid: true,
      fullName: row.full_name,
      email: row.email,
      role: row.role,
      schoolName: row.school_name ?? 'Fahrschule',
      privacyVersion: privacyVer,
      termsVersion: termsVer,
      expiresAt:
        row.expires_at instanceof Date ? row.expires_at.toISOString() : String(row.expires_at),
    });
  });

  const handleAcceptStaffInvite = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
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

    const parsed = acceptStaffInviteSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Ungültige Einladungsdaten.',
      });
    }

    const acceptTerms =
      parsed.data.acceptTermsAndPrivacy === true ||
      parsed.data.accept_terms_and_privacy === true;
    if (!acceptTerms) {
      return reply.code(400).send({
        error: 'CONSENT_REQUIRED',
        message:
          'Bitte akzeptieren Sie die AGB und Datenschutzerklärung zur Aktivierung Ihres Zugangs.',
      });
    }

    const cleanToken = parsed.data.token.trim();
    const tokenHash = hashOpaqueToken(cleanToken);
    const legalDocs = await getAllLegalDocuments();
    const privacyVer =
      legalDocs.documents.find((d) => d.docType === 'privacy')?.version || '1.0';
    const termsVer =
      legalDocs.documents.find((d) => d.docType === 'terms')?.version || '1.0';

    const outcome = await withTransaction(async (client) => {
      const invRes = await client.query<{
        id: string;
        school_id: string;
        email: string;
        full_name: string;
        role: 'school_admin' | 'instructor' | 'dispatcher';
        expires_at: Date | string;
        used_at: Date | string | null;
        school_name: string | null;
      }>(
        `SELECT si.id, si.school_id, si.email, si.full_name, si.role, si.expires_at, si.used_at,
                ds.name AS school_name
           FROM staff_invites si
           JOIN driving_schools ds ON ds.id = si.school_id
          WHERE si.token_hash = $1
          FOR UPDATE OF si`,
        [tokenHash],
      );

      if (invRes.rowCount === 0) {
        return {
          ok: false as const,
          status: 404,
          error: 'INVITE_INVALID',
          message: 'Mitarbeiter-Einladungslink ist ungültig oder abgelaufen.',
        };
      }

      const inv = invRes.rows[0];
      if (inv.used_at !== null || new Date(inv.expires_at).getTime() <= Date.now()) {
        return {
          ok: false as const,
          status: 400,
          error: 'INVITE_INVALID',
          message: 'Mitarbeiter-Einladungslink ist abgelaufen oder wurde bereits verwendet.',
        };
      }

      const email = inv.email.trim().toLowerCase();
      const fullName = parsed.data.fullName?.trim() || inv.full_name;
      const dup = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1',
        [email],
      );
      if (dup.rowCount && dup.rowCount > 0) {
        return {
          ok: false as const,
          status: 409,
          error: 'EMAIL_EXISTS',
          message: 'Ein Benutzerkonto mit dieser E-Mail-Adresse existiert bereits.',
        };
      }

      const policy = validatePasswordPolicy(parsed.data.password, { email, fullName });
      if (!policy.valid) {
        return {
          ok: false as const,
          status: 400,
          error: 'WEAK_PASSWORD',
          message: policy.reason || 'Passwort entspricht nicht den Sicherheitsanforderungen.',
        };
      }

      const pwHash = await hashPassword(parsed.data.password);
      const insUser = await client.query<AuthUserRow>(
        `INSERT INTO users (
           email, password_hash, password_updated_at, role, full_name, school_id,
           is_active, email_verified, email_verified_at, admin_approved,
           account_status, activated_at
         ) VALUES (
           $1, $2, NOW(), $3, $4, $5,
           TRUE, TRUE, NOW(), TRUE,
           'active', NOW()
         )
         RETURNING id, email, role, full_name, school_id, instructor_id, license_class, is_active`,
        [email, pwHash, inv.role, fullName, inv.school_id],
      );

      const createdUser = formatAuthUser({
        ...insUser.rows[0],
        school_name: inv.school_name ?? null,
      });

      if (isInstructorCapableRole(createdUser.role) || isSchoolAdminRole(createdUser.role)) {
        await seedInstructorWorkRules(client, createdUser.id);
      } else if (isDispatcherRole(createdUser.role)) {
        // Dispatcher does not teach own rides; no work_rules required
      }

      await client.query(
        'UPDATE staff_invites SET used_at = NOW(), accepted_user_id = $1 WHERE id = $2',
        [createdUser.id, inv.id],
      );

      await recordUserConsents(
        client,
        createdUser.id,
        [
          { consentType: 'terms', documentVersion: termsVer },
          { consentType: 'privacy', documentVersion: privacyVer },
        ],
        clientIp,
      );

      const session = await issueSessionTokens(client, createdUser);
      return { ok: true as const, session, email, schoolId: inv.school_id };
    });

    if (!outcome.ok) {
      return reply.code(outcome.status).send({
        error: outcome.error,
        message: outcome.message,
      });
    }

    clearEmailFailures(outcome.email);
    await recordSecurityAuditEvent({
      eventType: 'STAFF_INVITE_USED',
      userId: outcome.session.user.id,
      email: outcome.email,
      ip: clientIp,
      details: {
        role: outcome.session.user.role,
        schoolId: outcome.schoolId,
      },
    });

    return reply.send(outcome.session);
  };

  app.post('/api/auth/activate-staff-invite', handleAcceptStaffInvite);
  app.post('/api/auth/staff-invite/accept', handleAcceptStaffInvite);

  app.get('/api/auth/unsubscribe-reminders', async (request, reply) => {
    const query = (request.query ?? {}) as { token?: string };
    const rawToken = String(query.token ?? '').trim();
    const studentId = rawToken ? verifyReminderUnsubscribeToken(rawToken) : null;
    if (!studentId || !isStudentRole('student')) {
      return reply.code(400).send({
        error: 'INVALID_UNSUBSCRIBE_TOKEN',
        message: 'Der Abmeldelink ist ungültig oder abgelaufen.',
      });
    }

    const res = await getPool().query<{
      id: string;
      full_name: string;
      reminder_emails_enabled: boolean;
    }>(
      "SELECT id, full_name, reminder_emails_enabled FROM users WHERE id = $1 AND role = 'student'",
      [studentId],
    );
    if (res.rowCount === 0) {
      return reply.code(404).send({
        error: 'STUDENT_NOT_FOUND',
        message: 'Zugehöriges Schüler-Konto nicht gefunden.',
      });
    }

    return reply.send({
      valid: true,
      studentName: res.rows[0].full_name,
      reminderEmailsEnabled: Boolean(res.rows[0].reminder_emails_enabled),
    });
  });

  app.post('/api/auth/unsubscribe-reminders', async (request, reply) => {
    const schema = z.object({
      token: z.string().min(10).max(512),
      enabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_UNSUBSCRIBE_TOKEN',
        message: 'Ungültiger Abmelde-Token.',
      });
    }

    const studentId = verifyReminderUnsubscribeToken(parsed.data.token);
    if (!studentId) {
      return reply.code(400).send({
        error: 'INVALID_UNSUBSCRIBE_TOKEN',
        message: 'Der Abmeldelink ist ungültig oder abgelaufen.',
      });
    }

    const targetEnabled = parsed.data.enabled === true;
    const upd = await getPool().query<{
      id: string;
      email: string | null;
      full_name: string;
      reminder_emails_enabled: boolean;
    }>(
      `UPDATE users
          SET reminder_emails_enabled = $1,
              updated_at = NOW()
        WHERE id = $2 AND role = 'student'
        RETURNING id, email, full_name, reminder_emails_enabled`,
      [targetEnabled, studentId],
    );

    if (upd.rowCount === 0) {
      return reply.code(404).send({
        error: 'STUDENT_NOT_FOUND',
        message: 'Zugehöriges Schüler-Konto nicht gefunden.',
      });
    }

    if (targetEnabled) {
      await resyncUpcomingRemindersForStudent(studentId).catch(() => {});
    } else {
      await cancelPendingRemindersForStudent(
        studentId,
        'Über 1-Klick-Link in Erinnerungs-E-Mail abbestellt',
      ).catch(() => {});
      await recordSecurityAuditEvent({
        eventType: 'REMINDER_UNSUBSCRIBED',
        userId: studentId,
        email: upd.rows[0].email,
        ip: extractClientIp(request),
      });
    }

    return reply.send({
      ok: true,
      studentName: upd.rows[0].full_name,
      reminderEmailsEnabled: Boolean(upd.rows[0].reminder_emails_enabled),
      message: targetEnabled
        ? 'Terminerinnerungen per E-Mail wurden wieder aktiviert.'
        : 'Du erhältst ab sofort keine automatischen Terminerinnerungen mehr per E-Mail.',
    });
  });

  app.get('/api/auth/short-notice-offer', async (request, reply) => {
    const query = (request.query ?? {}) as { token?: string };
    const rawToken = String(query.token ?? '').trim();
    const offer = rawToken ? verifyShortNoticeOfferToken(rawToken) : null;
    if (!offer) {
      return reply.code(400).send({
        error: 'INVALID_OFFER_TOKEN',
        valid: false,
        alreadyTaken: false,
        message: 'Dieser Angebotslink ist ungültig oder bereits abgelaufen.',
      });
    }

    const [instRes, stuRes, dayRidesRes, filledRes] = await Promise.all([
      getPool().query<{ full_name: string }>(
        'SELECT full_name FROM users WHERE id = $1 LIMIT 1',
        [offer.instructorId],
      ),
      getPool().query<{ full_name: string; is_active: boolean; student_status: string }>(
        "SELECT full_name, is_active, student_status FROM users WHERE id = $1 AND role = 'student' LIMIT 1",
        [offer.studentId],
      ),
      getPool().query<{ id: string; start_time: string; end_time: string; status: string }>(
        `SELECT id, start_time, end_time, status
           FROM planned_rides
          WHERE instructor_id = $1
            AND lesson_date = $2::date
            AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')`,
        [offer.instructorId, offer.date],
      ),
      offer.filledCancelledRideId
        ? getPool().query<{ id: string }>(
            `SELECT id
               FROM planned_rides
              WHERE filled_cancelled_ride_id = $1
                AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
              LIMIT 1`,
            [offer.filledCancelledRideId],
          )
        : Promise.resolve({ rows: [] as Array<{ id: string }>, rowCount: 0 }),
    ]);

    const stuRow = stuRes.rows[0];
    if (!stuRow || !stuRow.is_active || stuRow.student_status !== 'active') {
      return reply.code(404).send({
        error: 'STUDENT_NOT_FOUND',
        valid: false,
        alreadyTaken: false,
        message: 'Zugehöriges Schüler-Konto wurde nicht gefunden oder ist nicht aktiv.',
      });
    }

    const offerStartMin = timeToMinutes(offer.startTime);
    const offerEndMin = timeToMinutes(offer.endTime);
    const overlap = dayRidesRes.rows.some((r) => {
      if (!isRideActiveStatus(r.status as Parameters<typeof isRideActiveStatus>[0])) return false;
      return rangesOverlap(
        offerStartMin,
        offerEndMin,
        timeToMinutes(normalizePgTime(r.start_time)),
        timeToMinutes(normalizePgTime(r.end_time)),
      );
    });
    const alreadyTaken = overlap || filledRes.rows.length > 0;
    const instructorName = instRes.rows[0]?.full_name || 'Deine Fahrschule';
    const studentFirstName = stuRow.full_name.trim().split(/\s+/)[0] || stuRow.full_name;

    return reply.send({
      valid: true,
      alreadyTaken,
      date: offer.date,
      startTime: offer.startTime,
      endTime: offer.endTime,
      instructorName,
      studentFirstName,
      pickupAddress: offer.pickupAddress,
      message: alreadyTaken
        ? 'Dieser Termin wurde leider bereits an einen anderen Fahrschüler vergeben.'
        : `Dieser freie Termin bei ${instructorName} am ${formatWeekdayDateDe(offer.date)} (${offer.startTime}–${offer.endTime} Uhr) ist noch verfügbar.`,
    });
  });

  app.post('/api/auth/short-notice-offer/claim', async (request, reply) => {
    const schema = z.object({ token: z.string().min(10).max(2048) });
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        ok: false,
        alreadyTaken: false,
        error: 'INVALID_OFFER_TOKEN',
        message: 'Ungültiger Angebots-Token.',
      });
    }

    const offer = verifyShortNoticeOfferToken(parsed.data.token);
    if (!offer) {
      return reply.code(400).send({
        ok: false,
        alreadyTaken: false,
        error: 'INVALID_OFFER_TOKEN',
        message: 'Dieser Angebotslink ist ungültig oder abgelaufen.',
      });
    }

    let createdLessonId: string;
    let studentEmail: string | null = null;
    try {
      const txRes = await withTransaction(async (client) => {
        const stuRes = await client.query<{
          id: string;
          email: string | null;
          full_name: string;
          license_class: LicenseClass;
          completed_lessons_count: number;
          completed_regular_units: number | null;
          b197_switch_at_lesson: number | null;
          vehicle_override_id: string | null;
          secondary_vehicle_override_id: string | null;
          transmission_override: 'manual' | 'automatic' | 'none' | null;
          home_street: string | null;
          home_postal_code: string | null;
          home_city: string | null;
          home_lat: number | null;
          home_lng: number | null;
          default_branch_id: string | null;
          is_active: boolean;
          student_status: string;
        }>(
          `SELECT id, email, full_name, license_class, completed_lessons_count,
                  completed_regular_units, b197_switch_at_lesson,
                  vehicle_override_id, secondary_vehicle_override_id, transmission_override,
                  home_street, home_postal_code, home_city, home_lat, home_lng,
                  default_branch_id, is_active, student_status
             FROM users
            WHERE id = $1 AND role = 'student'
              AND (school_id = $2 OR instructor_id = $2)
            LIMIT 1`,
          [offer.studentId, offer.schoolId],
        );
        const stu = stuRes.rows[0];
        if (!stu || !stu.is_active || stu.student_status !== 'active') {
          throw Object.assign(new Error('Schülerkonto nicht aktiv.'), { statusCode: 404 });
        }

        if (offer.filledCancelledRideId) {
          const filledRes = await client.query<{ id: string }>(
            `SELECT id
               FROM planned_rides
              WHERE filled_cancelled_ride_id = $1
                AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
              LIMIT 1`,
            [offer.filledCancelledRideId],
          );
          if (filledRes.rows.length > 0) {
            throw new ScheduleConflictError(
              'INSTRUCTOR_CONFLICT',
              'Dieser Termin wurde leider bereits vergeben.',
            );
          }
        }

        const [vehicles, branches, workRules] = await Promise.all([
          loadInstructorVehicles(offer.schoolId, client),
          loadInstructorBranches(offer.schoolId, client),
          loadInstructorWorkRules(offer.instructorId, client),
        ]);

        const allowedCategory = ['regular', 'overland', 'highway', 'night', 'special_class'].includes(
          offer.category,
        )
          ? (offer.category as 'regular' | 'overland' | 'highway' | 'night' | 'special_class')
          : 'regular';

        const resolvedVeh = resolveRequiredVehicle({
          student: {
            licenseClass: stu.license_class,
            completedLessonsCount: stu.completed_lessons_count,
            completedRegularUnits: stu.completed_regular_units ?? stu.completed_lessons_count,
            b197SwitchAtLesson: stu.b197_switch_at_lesson,
            vehicleOverrideId: stu.vehicle_override_id,
            secondaryVehicleOverrideId: stu.secondary_vehicle_override_id,
            transmissionOverride: stu.transmission_override,
          },
          vehicles,
          rules: workRules,
          targetInstructorId: offer.instructorId,
          lessonOverrideVehicleId: offer.vehicleId,
          lessonOverrideSecondaryVehicleId: offer.secondaryVehicleId,
          category: allowedCategory,
        });

        await checkRideConflictsTx(client, {
          schoolId: offer.schoolId,
          candidates: [
            {
              instructorId: offer.instructorId,
              studentId: stu.id,
              vehicleId: resolvedVeh.vehicleId,
              secondaryVehicleId: resolvedVeh.secondaryVehicleId ?? null,
              date: offer.date,
              startTime: offer.startTime,
              endTime: offer.endTime,
              status: 'confirmed',
            },
          ],
        });

        await checkFahrlgDailyLimitTx(client, {
          schoolId: offer.schoolId,
          candidates: [
            {
              instructorId: offer.instructorId,
              date: offer.date,
              startTime: offer.startTime,
              endTime: offer.endTime,
              durationMin: offer.durationMin,
              category: allowedCategory,
              status: 'confirmed',
            },
          ],
          confirmFahrlgOverride: false,
        });

        const homeAddress = formatAddress({
          street: stu.home_street ?? '',
          postalCode: stu.home_postal_code ?? '',
          city: stu.home_city ?? '',
        });
        const pickupAddress = offer.pickupAddress?.trim() || homeAddress;
        const pickupLabel = offer.pickupLabel?.trim() || `Wohnort ${stu.full_name}`;
        const branch =
          (stu.default_branch_id
            ? branches.find((b) => b.id === stu.default_branch_id && b.isActive)
            : undefined) ??
          branches.find((b) => b.isDefaultStart && b.isActive) ??
          null;
        const effectiveTopic =
          offer.lessonTopic?.trim() ||
          getDefaultLessonTopicForCategory(allowedCategory, stu.license_class);

        const ins = await client.query<{ id: string }>(
          `INSERT INTO planned_rides (
             school_id, instructor_id, created_by_user_id, student_id, branch_id,
             vehicle_id, secondary_vehicle_id, transmission, category,
             lesson_date, start_time, end_time, duration_min,
             pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
             dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
             estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source,
             lesson_topic, internal_notes, filled_cancelled_ride_id
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31
           ) RETURNING id`,
          [
            offer.schoolId,
            offer.instructorId,
            stu.id,
            stu.id,
            branch?.id ?? null,
            resolvedVeh.vehicleId,
            resolvedVeh.secondaryVehicleId ?? null,
            resolvedVeh.transmission,
            allowedCategory,
            offer.date,
            offer.startTime,
            offer.endTime,
            offer.durationMin,
            offer.pickupType === 'custom' ? 'custom' : 'home',
            pickupLabel,
            pickupAddress,
            offer.pickupLat ?? stu.home_lat ?? null,
            offer.pickupLng ?? stu.home_lng ?? null,
            offer.pickupType === 'custom' ? 'custom' : 'home',
            pickupLabel,
            pickupAddress,
            offer.pickupLat ?? stu.home_lat ?? null,
            offer.pickupLng ?? stu.home_lng ?? null,
            0,
            0,
            'confirmed',
            'Spontan über Nachrücker-Angebot bestätigt',
            'manual',
            effectiveTopic,
            null,
            offer.filledCancelledRideId ?? null,
          ],
        );

        return { lessonId: ins.rows[0].id, studentEmail: stu.email };
      });
      createdLessonId = txRes.lessonId;
      studentEmail = txRes.studentEmail;
    } catch (err) {
      if (err instanceof FahrlgLimitError) {
        return reply.code(409).send({
          ok: false,
          alreadyTaken: false,
          error: 'FAHRLG_DAILY_LIMIT_EXCEEDED',
          message:
            'Dieses Nachrücker-Angebot kann nicht mehr gebucht werden, da das gesetzliche Tageslimit (495 Min. nach § 28 FahrlG) beim Fahrlehrer bereits erreicht ist.',
        });
      }
      if (err instanceof ScheduleConflictError) {
        return reply.code(409).send({
          ok: false,
          alreadyTaken: true,
          error: 'SLOT_ALREADY_TAKEN',
          message: 'Dieser Termin wurde leider bereits vergeben.',
        });
      }
      const mapped = mapPgConflictError(err);
      if (mapped) {
        return reply.code(409).send({
          ok: false,
          alreadyTaken: true,
          error: 'SLOT_ALREADY_TAKEN',
          message: 'Dieser Termin wurde leider bereits vergeben.',
        });
      }
      if ((err as { statusCode?: number })?.statusCode === 404) {
        return reply.code(404).send({
          ok: false,
          alreadyTaken: false,
          error: 'STUDENT_NOT_FOUND',
          message: 'Zugehöriges Schülerkonto nicht gefunden oder nicht aktiv.',
        });
      }
      throw err;
    }

    await syncRideReminderJob(createdLessonId).catch(() => {});
    const notice = await enqueueRideCreatedNotice(createdLessonId, { force: true }).catch(() => ({
      queued: false,
    }));
    if (notice.queued) {
      triggerNotificationWorkerSoon();
    }

    await recordSecurityAuditEvent({
      eventType: 'SHORT_NOTICE_OFFER_CLAIMED',
      userId: offer.studentId,
      email: studentEmail,
      ip: extractClientIp(request),
      details: {
        lessonId: createdLessonId,
        instructorId: offer.instructorId,
        lessonDate: offer.date,
        startTime: offer.startTime,
        endTime: offer.endTime,
      },
    });

    return reply.code(201).send({
      ok: true,
      alreadyTaken: false,
      lessonId: createdLessonId,
      message: 'Super! Der freie Termin wurde verbindlich für dich eingebucht.',
    });
  });
}
