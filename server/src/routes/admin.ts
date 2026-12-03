import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import {
  buildAdminAiUsageCsv,
  getAdminAiUsageReport,
} from '../services/aiUsage.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { hashPassword } from '../services/crypto.js';
import { sendAdminTestEmail } from '../services/mailer.js';
import { fetchOpenRouterModels, testOpenRouterConnection } from '../services/openrouter.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, validatePasswordPolicy } from '../services/passwordPolicy.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  isInstructorCapableRole,
  isPlatformAdminRole,
  isSchoolAdminRole,
  isSchoolStaffRole,
} from '../services/roles.js';
import { AI_SYSTEM_PROMPT_MAX_LENGTH } from '../services/promptBuilder.js';
import {
  OPENROUTER_REASONING_EFFORTS,
  getMaskedAdminSettings,
  updateAdminSettings,
} from '../services/settings.js';
import { getMaskedSmtpSettings, updateSmtpSettings } from '../services/smtpSettings.js';
import { cleanupExpiredUnverifiedAccounts } from '../services/unverifiedCleanup.js';
import { seedInstructorDefaults } from '../services/vehicles.js';
import type { LicenseClass, UserRole } from '../types.js';
import { countUpcomingActiveInstructorRides, hasOtherActiveSchoolAdmin } from './school.js';

const updateSettingsSchema = z.object({
  openrouterApiKey: z.string().max(400).optional(),
  openrouterModel: z.string().min(2).max(200).optional(),
  openrouterTemperature: z.number().min(0).max(2).optional(),
  openrouterReasoningEffort: z.enum(OPENROUTER_REASONING_EFFORTS).optional(),
  openrouterTimeoutSeconds: z.coerce.number().int().min(60).max(900).optional(),
  aiMaxStudentsPerPlan: z.coerce.number().int().min(0).max(100).optional(),
  aiMaxPlanningDays: z.coerce.number().int().min(0).max(31).optional(),
  aiMaxRunsPerInstructorPerDay: z.coerce.number().int().min(0).max(500).optional(),
  aiMonthlyTokenBudgetPerSchool: z.coerce.number().int().min(0).max(100_000_000).optional(),
  aiAllowAutoRepair: z.boolean().optional(),
  aiUsdToEurRate: z.coerce.number().min(0.1).max(5).optional(),
  aiSystemPrompt: z.string().max(AI_SYSTEM_PROMPT_MAX_LENGTH).optional(),
  resetAiSystemPrompt: z.boolean().optional(),
});

const updateSmtpSchema = z.object({
  host: z.string().max(255).optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  secure: z.enum(['starttls', 'tls', 'none']).optional(),
  user: z.string().max(255).optional(),
  password: z.string().max(400).optional(),
  clearPassword: z.boolean().optional(),
  fromName: z.string().max(120).optional(),
  fromEmail: z
    .union([z.string().email('Bitte eine gültige Absender-E-Mail eingeben.').max(255), z.literal('')])
    .optional(),
  verificationTtlMinutes: z.coerce.number().int().min(5).max(10080).optional(),
  blockDisposableEmails: z.boolean().optional(),
  allowedEmailDomains: z.string().max(2000).optional(),
  requireAdminApproval: z.boolean().optional(),
});

const testSmtpSchema = z.object({
  toEmail: z.string().email('Bitte eine gültige Ziel-E-Mail-Adresse eingeben.').optional(),
  host: z.string().max(255).optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  secure: z.enum(['starttls', 'tls', 'none']).optional(),
  user: z.string().max(255).optional(),
  password: z.string().max(400).optional(),
  clearPassword: z.boolean().optional(),
  fromName: z.string().max(120).optional(),
  fromEmail: z
    .union([z.string().email().max(255), z.literal('')])
    .optional(),
});

const testOpenRouterSchema = z.object({
  apiKey: z.string().max(400).optional(),
  model: z.string().min(2).max(200).optional(),
  temperature: z.number().min(0).max(2).optional(),
  reasoningEffort: z.enum(OPENROUTER_REASONING_EFFORTS).optional(),
});

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  fullName: z.string().min(2).max(120),
  role: z
    .enum(['school_admin', 'instructor', 'dispatcher', 'admin', 'platform_admin'])
    .default('school_admin'),
  schoolId: z.string().uuid().optional(),
  schoolName: z.string().min(2).max(160).optional(),
});

const patchUserSchema = z.object({
  isActive: z.boolean().optional(),
  emailVerified: z.boolean().optional(),
  adminApproved: z.boolean().optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH).optional(),
  role: z
    .enum(['admin', 'platform_admin', 'school_admin', 'instructor', 'dispatcher', 'student'])
    .optional(),
});

export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requireRole('admin');

  app.get('/api/admin/settings', { preHandler: adminGuard }, async () => {
    return getMaskedAdminSettings();
  });

  app.put('/api/admin/settings', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = updateSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Einstellungen.' });
    }
    const updated = await updateAdminSettings(parsed.data, request.authUser!.id);
    return reply.send(updated);
  });

  app.get('/api/admin/openrouter/models', { preHandler: adminGuard }, async (_req, reply) => {
    try {
      const models = await fetchOpenRouterModels();
      return reply.send({ models });
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'OpenRouter-Modelle nicht abrufbar.',
      });
    }
  });

  app.post('/api/admin/openrouter/test', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = testOpenRouterSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Testparameter.' });
    }
    const result = await testOpenRouterConnection(parsed.data);
    return reply.send(result);
  });

  app.get('/api/admin/smtp', { preHandler: adminGuard }, async () => {
    return getMaskedSmtpSettings();
  });

  app.put('/api/admin/smtp', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = updateSmtpSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_SMTP_SETTINGS',
        message: parsed.error.issues[0]?.message || 'Ungültige SMTP-Einstellungen.',
      });
    }
    const updated = await updateSmtpSettings(parsed.data, request.authUser!.id);
    await recordSecurityAuditEvent({
      eventType: 'SMTP_SETTINGS_UPDATED',
      userId: request.authUser!.id,
      ip: extractClientIp(request),
      details: {
        host: updated.host,
        port: updated.port,
        secure: updated.secure,
        blockDisposableEmails: updated.blockDisposableEmails,
        requireAdminApproval: updated.requireAdminApproval,
      },
    });
    return reply.send(updated);
  });

  app.post('/api/admin/smtp/test', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = testSmtpSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        ok: false,
        errorCode: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Ungültige SMTP-Testdaten.',
      });
    }
    const to = (parsed.data.toEmail ?? request.authUser!.email ?? '').trim();
    if (!to) {
      return reply.code(400).send({
        ok: false,
        errorCode: 'EMAIL_REQUIRED',
        message: 'Bitte eine gültige Ziel-E-Mail-Adresse für die Test-Mail angeben.',
      });
    }

    const result = await sendAdminTestEmail({
      to,
      override: parsed.data,
    });

    await recordSecurityAuditEvent({
      eventType: 'SMTP_TEST_SENT',
      userId: request.authUser!.id,
      ip: extractClientIp(request),
      details: { ok: result.ok, ...(result.errorCode ? { errorCode: result.errorCode } : {}) },
    });

    return reply.send(result);
  });

  app.post(
    '/api/admin/cleanup/unverified',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const result = await cleanupExpiredUnverifiedAccounts();
      return reply.send({ ok: true, ...result });
    },
  );

  app.get('/api/admin/users', { preHandler: adminGuard }, async () => {
    const res = await getPool().query<{
      id: string;
      email: string | null;
      password_hash: string | null;
      role: UserRole;
      full_name: string;
      school_id: string | null;
      school_name: string | null;
      instructor_id: string | null;
      primary_instructor_id: string | null;
      instructor_name: string | null;
      license_class: LicenseClass;
      student_status: string;
      is_active: boolean;
      email_verified: boolean;
      email_verified_at: Date | string | null;
      admin_approved: boolean;
      created_at: Date | string;
      rides_count: string;
      students_count: string;
    }>(`
      SELECT
        u.id,
        u.email,
        u.password_hash,
        u.role,
        u.full_name,
        u.school_id,
        ds.name AS school_name,
        u.instructor_id,
        u.primary_instructor_id,
        COALESCE(prim.full_name, inst.full_name) AS instructor_name,
        u.license_class,
        u.student_status,
        u.is_active,
        u.email_verified,
        u.email_verified_at,
        u.admin_approved,
        u.created_at,
        (
          SELECT COUNT(*)::text FROM planned_rides pr
          WHERE pr.instructor_id = u.id OR pr.student_id = u.id
        ) AS rides_count,
        (
          SELECT COUNT(*)::text FROM users s
          WHERE (s.primary_instructor_id = u.id OR s.instructor_id = u.id)
            AND s.role = 'student'
        ) AS students_count
      FROM users u
      LEFT JOIN driving_schools ds ON ds.id = u.school_id
      LEFT JOIN users inst ON inst.id = u.instructor_id
      LEFT JOIN users prim ON prim.id = u.primary_instructor_id
      ORDER BY
        CASE u.role
          WHEN 'admin' THEN 1
          WHEN 'platform_admin' THEN 1
          WHEN 'school_admin' THEN 2
          WHEN 'instructor' THEN 3
          WHEN 'dispatcher' THEN 4
          ELSE 5
        END,
        u.created_at DESC
    `);

    return {
      users: res.rows.map((r) => ({
        id: r.id,
        email: r.email,
        hasLogin: Boolean(r.email && r.password_hash),
        role: r.role,
        fullName: r.full_name,
        schoolId: r.school_id ?? null,
        schoolName: r.school_name ?? null,
        instructorId: r.instructor_id,
        primaryInstructorId: r.primary_instructor_id ?? null,
        instructorName: r.instructor_name,
        licenseClass: r.license_class,
        studentStatus: r.student_status,
        isActive: r.is_active,
        emailVerified: r.email_verified,
        emailVerifiedAt: r.email_verified_at
          ? r.email_verified_at instanceof Date
            ? r.email_verified_at.toISOString()
            : String(r.email_verified_at)
          : null,
        adminApproved: r.admin_approved,
        ridesCount: Number(r.rides_count),
        studentsCount: Number(r.students_count),
        createdAt:
          r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      })),
    };
  });

  app.post('/api/admin/users', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = createUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Benutzerdaten.',
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const policy = validatePasswordPolicy(parsed.data.password, {
      email,
      fullName: parsed.data.fullName,
    });
    if (!policy.valid) {
      return reply.code(400).send({ error: policy.reason || 'Unsicheres Passwort.' });
    }

    const existing = await getPool().query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [email],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      return reply.code(409).send({ error: 'E-Mail-Adresse ist bereits vergeben.' });
    }

    if (parsed.data.schoolId) {
      const sch = await getPool().query<{ id: string }>(
        'SELECT id FROM driving_schools WHERE id = $1',
        [parsed.data.schoolId],
      );
      if (sch.rowCount === 0) {
        return reply.code(400).send({ error: 'Ausgewählte Fahrschule wurde nicht gefunden.' });
      }
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const created = await withTransaction(async (client) => {
      let targetSchoolId: string | null = parsed.data.schoolId ?? null;
      if (isSchoolStaffRole(parsed.data.role) && !targetSchoolId) {
        const sName =
          parsed.data.schoolName?.trim() || `Fahrschule ${parsed.data.fullName.trim()}`;
        const schIns = await client.query<{ id: string }>(
          'INSERT INTO driving_schools (name) VALUES ($1) RETURNING id',
          [sName],
        );
        targetSchoolId = schIns.rows[0]?.id ?? null;
      }

      const ins = await client.query<{
        id: string;
        email: string;
        role: UserRole;
        full_name: string;
        school_id: string | null;
        is_active: boolean;
      }>(
        `INSERT INTO users (
           email, password_hash, role, full_name, school_id, is_active,
           password_updated_at, email_verified, email_verified_at, admin_approved
         )
         VALUES ($1, $2, $3, $4, $5, TRUE, NOW(), TRUE, NOW(), TRUE)
         RETURNING id, email, role, full_name, school_id, is_active`,
        [email, passwordHash, parsed.data.role, parsed.data.fullName.trim(), targetSchoolId],
      );
      const user = ins.rows[0];
      if (isInstructorCapableRole(user.role)) {
        await seedInstructorDefaults(client, user.id, user.school_id);
      }
      return user;
    });

    return reply.code(201).send({
      user: {
        id: created.id,
        email: created.email,
        role: created.role,
        fullName: created.full_name,
        schoolId: created.school_id,
        isActive: created.is_active,
      },
    });
  });

  app.patch('/api/admin/users/:id', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Benutzer-ID.' });
    }

    const parsed = patchUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Änderungsdaten.' });
    }

    if (id === request.authUser!.id && parsed.data.isActive === false) {
      return reply.code(400).send({ error: 'Sie können sich nicht selbst deaktivieren.' });
    }

    const targetRes = await getPool().query<{
      id: string;
      email: string | null;
      full_name: string;
      role: UserRole;
      school_id: string | null;
      is_active: boolean;
    }>(
      'SELECT id, email, full_name, role, school_id, is_active FROM users WHERE id = $1',
      [id],
    );
    if (targetRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Benutzer nicht gefunden.' });
    }
    const target = targetRes.rows[0];

    const roleChanged = parsed.data.role !== undefined && parsed.data.role !== target.role;
    if (roleChanged) {
      if (!isSchoolStaffRole(target.role)) {
        return reply.code(400).send({
          error:
            'Die Rolle kann nur bei Fahrschul-Mitarbeitern (Fahrschulleitung, Fahrlehrer, Zuteiler) geändert werden.',
        });
      }
      if (!isSchoolStaffRole(parsed.data.role)) {
        return reply.code(400).send({
          error: 'Zulässige Zielrollen sind nur Fahrschulleitung, Fahrlehrer oder Zuteiler.',
        });
      }
      if (!target.school_id) {
        return reply.code(400).send({ error: 'Benutzer ist keiner Fahrschule zugeordnet.' });
      }
      if (
        isSchoolAdminRole(target.role) &&
        !isSchoolAdminRole(parsed.data.role) &&
        !(await hasOtherActiveSchoolAdmin(target.school_id, id))
      ) {
        return reply.code(400).send({
          error:
            'Es muss mindestens eine aktive Fahrschulleitung (school_admin) in dieser Fahrschule verbleiben.',
        });
      }
    }

    const fields: string[] = [];
    const values: unknown[] = [];

    if (typeof parsed.data.isActive === 'boolean') {
      values.push(parsed.data.isActive);
      fields.push(`is_active = $${values.length}`);
    }
    if (typeof parsed.data.emailVerified === 'boolean') {
      values.push(parsed.data.emailVerified);
      fields.push(`email_verified = $${values.length}`);
      if (parsed.data.emailVerified) {
        fields.push('email_verified_at = COALESCE(email_verified_at, NOW())');
      } else {
        fields.push('email_verified_at = NULL');
      }
    }
    if (typeof parsed.data.adminApproved === 'boolean') {
      values.push(parsed.data.adminApproved);
      fields.push(`admin_approved = $${values.length}`);
    }
    if (typeof parsed.data.fullName === 'string') {
      values.push(parsed.data.fullName.trim());
      fields.push(`full_name = $${values.length}`);
    }
    if (roleChanged) {
      values.push(parsed.data.role);
      fields.push(`role = $${values.length}`);
    }
    if (typeof parsed.data.password === 'string') {
      const policy = validatePasswordPolicy(parsed.data.password, {
        email: target.email,
        fullName: parsed.data.fullName ?? target.full_name,
      });
      if (!policy.valid) {
        return reply.code(400).send({ error: policy.reason || 'Unsicheres Passwort.' });
      }
      values.push(await hashPassword(parsed.data.password));
      fields.push(`password_hash = $${values.length}`);
      fields.push('password_updated_at = NOW()');
    }

    if (fields.length === 0) {
      if (parsed.data.role !== undefined) {
        return reply.send({ ok: true, upcomingRidesCount: 0 });
      }
      return reply.code(400).send({ error: 'Keine Änderungen übergeben.' });
    }

    values.push(id);
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE users SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`,
        values,
      );
      if (
        typeof parsed.data.password === 'string' ||
        parsed.data.isActive === false ||
        parsed.data.adminApproved === false ||
        parsed.data.emailVerified === false ||
        roleChanged
      ) {
        await client.query(
          `UPDATE refresh_tokens
           SET revoked_at = COALESCE(revoked_at, NOW())
           WHERE user_id = $1`,
          [id],
        );
      }
    });

    if (typeof parsed.data.password === 'string') {
      await recordSecurityAuditEvent({
        eventType: 'PASSWORD_CHANGED',
        userId: id,
        email: target.email,
        ip: extractClientIp(request),
        details: { changedByAdminId: request.authUser!.id },
      });
    }

    if (roleChanged) {
      await recordSecurityAuditEvent({
        eventType: 'STAFF_ROLE_CHANGED',
        userId: id,
        email: target.email,
        ip: extractClientIp(request),
        details: {
          changedByAdminId: request.authUser!.id,
          schoolId: target.school_id,
          previousRole: target.role,
          nextRole: parsed.data.role,
        },
      });
    }

    const upcomingRidesCount =
      roleChanged &&
      isInstructorCapableRole(target.role) &&
      parsed.data.role === 'dispatcher' &&
      target.school_id
        ? await countUpcomingActiveInstructorRides(id, target.school_id)
        : 0;

    return reply.send({ ok: true, upcomingRidesCount });
  });

  app.delete('/api/admin/users/:id', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Benutzer-ID.' });
    }

    if (id === request.authUser!.id) {
      return reply.code(400).send({ error: 'Der eigene Admin-Zugang kann nicht gelöscht werden.' });
    }

    const res = await getPool().query<{ id: string; role: UserRole; full_name: string }>(
      'DELETE FROM users WHERE id = $1 RETURNING id, role, full_name',
      [id],
    );
    if (res.rowCount === 0) {
      return reply.code(404).send({ error: 'Benutzer nicht gefunden.' });
    }

    return reply.send({
      ok: true,
      deletedUser: {
        id: res.rows[0].id,
        role: res.rows[0].role,
        fullName: res.rows[0].full_name,
      },
    });
  });

  app.get('/api/admin/stats', { preHandler: adminGuard }, async () => {
    const pool = getPool();
    const [usersRes, schoolsRes, ridesRes, logsRes, diagRes] = await Promise.all([
      pool.query<{ role: UserRole; count: string }>(
        'SELECT role, COUNT(*)::text AS count FROM users GROUP BY role',
      ),
      pool
        .query<{ count: string }>('SELECT COUNT(*)::text AS count FROM driving_schools')
        .catch(() => ({ rows: [{ count: '0' }] })),
      pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM planned_rides'),
      pool.query<{
        total_runs: string;
        success_runs: string;
        fallback_runs: string;
        prompt_tokens: string;
        completion_tokens: string;
      }>(`
        SELECT
          COUNT(*)::text AS total_runs,
          COUNT(*) FILTER (WHERE status = 'success')::text AS success_runs,
          COUNT(*) FILTER (WHERE status IN ('fallback', 'timeout'))::text AS fallback_runs,
          COALESCE(SUM(prompt_tokens), 0)::text AS prompt_tokens,
          COALESCE(SUM(completion_tokens), 0)::text AS completion_tokens
        FROM ai_planning_logs
      `),
      pool
        .query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM ai_diagnostic_reports
           WHERE user_reported = TRUE AND status <> 'resolved'`,
        )
        .catch(() => ({ rows: [{ count: '0' }] })),
    ]);

    const counts: Record<UserRole, number> = {
      admin: 0,
      platform_admin: 0,
      school_admin: 0,
      instructor: 0,
      dispatcher: 0,
      student: 0,
    };
    for (const r of usersRes.rows) {
      counts[r.role] = Number(r.count);
    }

    const logRow = logsRes.rows[0];
    return {
      totalAdmins:
        counts.admin + counts.platform_admin + (isPlatformAdminRole('platform_admin') ? 0 : 0),
      totalSchools: Number(schoolsRes.rows[0]?.count ?? '0'),
      totalInstructors: counts.school_admin + counts.instructor,
      totalDispatchers: counts.dispatcher,
      totalStudents: counts.student,
      totalLessons: Number(ridesRes.rows[0]?.count ?? '0'),
      totalAiRuns: Number(logRow?.total_runs ?? '0'),
      aiSuccessRuns: Number(logRow?.success_runs ?? '0'),
      aiFallbackRuns: Number(logRow?.fallback_runs ?? '0'),
      totalPromptTokens: Number(logRow?.prompt_tokens ?? '0'),
      totalCompletionTokens: Number(logRow?.completion_tokens ?? '0'),
      openAiDiagnosticReports: Number(diagRes.rows[0]?.count ?? '0'),
    };
  });

  const usageQuerySchema = z.object({
    range: z
      .enum(['today', '7d', '30d', 'month', 'all', 'custom'])
      .optional()
      .default('30d'),
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    feature: z
      .enum(['all', 'schedule_plan', 'csv_import_mapping', 'admin_test'])
      .optional()
      .default('all'),
  });

  app.get(
    '/api/admin/ai-usage',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = usageQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Filterparameter.' });
      }
      const report = await getAdminAiUsageReport(parsed.data);
      return reply.send(report);
    },
  );

  app.get(
    '/api/admin/ai-usage/export.csv',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = usageQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Filterparameter.' });
      }
      const report = await getAdminAiUsageReport(parsed.data);
      const csv = buildAdminAiUsageCsv(report);
      const todayStamp = new Date().toISOString().slice(0, 10);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header(
          'Content-Disposition',
          `attachment; filename="routepilot-ki-verbrauch-${todayStamp}.csv"`,
        )
        .send(csv);
    },
  );
}
