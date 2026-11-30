import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { hashPassword } from '../services/crypto.js';
import { fetchOpenRouterModels, testOpenRouterConnection } from '../services/openrouter.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, validatePasswordPolicy } from '../services/passwordPolicy.js';
import { extractClientIp } from '../services/rateLimit.js';
import { getMaskedAdminSettings, updateAdminSettings } from '../services/settings.js';
import { seedInstructorDefaults } from '../services/vehicles.js';
import type { LicenseClass, UserRole } from '../types.js';

const updateSettingsSchema = z.object({
  openrouterApiKey: z.string().max(400).optional(),
  openrouterModel: z.string().min(2).max(200).optional(),
});

const testOpenRouterSchema = z.object({
  apiKey: z.string().max(400).optional(),
  model: z.string().min(2).max(200).optional(),
});

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  fullName: z.string().min(2).max(120),
  role: z.enum(['instructor', 'admin']).default('instructor'),
});

const patchUserSchema = z.object({
  isActive: z.boolean().optional(),
  fullName: z.string().min(2).max(120).optional(),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH).optional(),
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

  app.get('/api/admin/users', { preHandler: adminGuard }, async () => {
    const res = await getPool().query<{
      id: string;
      email: string | null;
      password_hash: string | null;
      role: UserRole;
      full_name: string;
      instructor_id: string | null;
      instructor_name: string | null;
      license_class: LicenseClass;
      student_status: string;
      is_active: boolean;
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
        u.instructor_id,
        inst.full_name AS instructor_name,
        u.license_class,
        u.student_status,
        u.is_active,
        u.created_at,
        (
          SELECT COUNT(*)::text FROM planned_rides pr
          WHERE pr.instructor_id = u.id OR pr.student_id = u.id
        ) AS rides_count,
        (
          SELECT COUNT(*)::text FROM users s
          WHERE s.instructor_id = u.id AND s.role = 'student'
        ) AS students_count
      FROM users u
      LEFT JOIN users inst ON inst.id = u.instructor_id
      ORDER BY
        CASE u.role WHEN 'admin' THEN 1 WHEN 'instructor' THEN 2 ELSE 3 END,
        u.created_at DESC
    `);

    return {
      users: res.rows.map((r) => ({
        id: r.id,
        email: r.email,
        hasLogin: Boolean(r.email && r.password_hash),
        role: r.role,
        fullName: r.full_name,
        instructorId: r.instructor_id,
        instructorName: r.instructor_name,
        licenseClass: r.license_class,
        studentStatus: r.student_status,
        isActive: r.is_active,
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

    const passwordHash = await hashPassword(parsed.data.password);
    const created = await withTransaction(async (client) => {
      const ins = await client.query<{
        id: string;
        email: string;
        role: UserRole;
        full_name: string;
        is_active: boolean;
      }>(
        `INSERT INTO users (email, password_hash, role, full_name, is_active, password_updated_at)
         VALUES ($1, $2, $3, $4, TRUE, NOW())
         RETURNING id, email, role, full_name, is_active`,
        [email, passwordHash, parsed.data.role, parsed.data.fullName.trim()],
      );
      const user = ins.rows[0];
      if (user.role === 'instructor') {
        await seedInstructorDefaults(client, user.id);
      }
      return user;
    });

    return reply.code(201).send({
      user: {
        id: created.id,
        email: created.email,
        role: created.role,
        fullName: created.full_name,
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

    const targetRes = await getPool().query<{ id: string; email: string | null; full_name: string }>(
      'SELECT id, email, full_name FROM users WHERE id = $1',
      [id],
    );
    if (targetRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Benutzer nicht gefunden.' });
    }
    const target = targetRes.rows[0];

    const fields: string[] = [];
    const values: unknown[] = [];

    if (typeof parsed.data.isActive === 'boolean') {
      values.push(parsed.data.isActive);
      fields.push(`is_active = $${values.length}`);
    }
    if (typeof parsed.data.fullName === 'string') {
      values.push(parsed.data.fullName.trim());
      fields.push(`full_name = $${values.length}`);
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
      return reply.code(400).send({ error: 'Keine Änderungen übergeben.' });
    }

    values.push(id);
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE users SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`,
        values,
      );
      if (typeof parsed.data.password === 'string' || parsed.data.isActive === false) {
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

    return reply.send({ ok: true });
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
    const [usersRes, ridesRes, logsRes] = await Promise.all([
      pool.query<{ role: UserRole; count: string }>(
        'SELECT role, COUNT(*)::text AS count FROM users GROUP BY role',
      ),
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
          COUNT(*) FILTER (WHERE status = 'fallback')::text AS fallback_runs,
          COALESCE(SUM(prompt_tokens), 0)::text AS prompt_tokens,
          COALESCE(SUM(completion_tokens), 0)::text AS completion_tokens
        FROM ai_planning_logs
      `),
    ]);

    const counts: Record<UserRole, number> = { admin: 0, instructor: 0, student: 0 };
    for (const r of usersRes.rows) {
      counts[r.role] = Number(r.count);
    }

    const logRow = logsRes.rows[0];
    return {
      totalAdmins: counts.admin,
      totalInstructors: counts.instructor,
      totalStudents: counts.student,
      totalLessons: Number(ridesRes.rows[0]?.count ?? '0'),
      totalAiRuns: Number(logRow?.total_runs ?? '0'),
      aiSuccessRuns: Number(logRow?.success_runs ?? '0'),
      aiFallbackRuns: Number(logRow?.fallback_runs ?? '0'),
      totalPromptTokens: Number(logRow?.prompt_tokens ?? '0'),
      totalCompletionTokens: Number(logRow?.completion_tokens ?? '0'),
    };
  });
}
