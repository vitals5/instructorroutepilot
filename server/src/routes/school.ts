import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  hashOpaqueToken,
  INVITE_TOKEN_TTL_DAYS,
} from '../services/crypto.js';
import { describeSmtpError, sendStaffInviteEmail } from '../services/mailer.js';
import { extractClientIp } from '../services/rateLimit.js';
import { isInstructorCapableRole, isSchoolAdminRole } from '../services/roles.js';
import { loadDrivingSchool } from '../services/workspace.js';
import type { SchoolStaffMemberDto, StaffInviteDto } from '../types.js';

const updateSchoolSchema = z.object({
  name: z.string().min(2, 'Bitte einen Fahrschulnamen mit mindestens 2 Zeichen angeben.').max(160),
  address: z.string().max(300).default(''),
  avgUnitRevenueEur: z.number().min(0).max(1000).nullable().optional(),
});

const revenueRateSchema = z.object({
  avgUnitRevenueEur: z
    .number()
    .min(0, 'Stundensatz darf nicht negativ sein.')
    .max(1000, 'Stundensatz darf maximal 1.000,00 € betragen.')
    .nullable(),
});

const createInviteSchema = z.object({
  email: z.string().email('Bitte eine gültige E-Mail-Adresse eingeben.').max(255),
  fullName: z.string().min(2, 'Bitte vollständigen Namen eingeben.').max(120),
  role: z.enum(['school_admin', 'instructor', 'dispatcher']).default('instructor'),
  sendEmail: z.boolean().optional(),
});

const patchStaffSchema = z.object({
  role: z.enum(['school_admin', 'instructor', 'dispatcher']).optional(),
  isActive: z.boolean().optional(),
  fullName: z
    .string()
    .trim()
    .min(2, 'Name muss mindestens 2 Zeichen lang sein.')
    .max(120)
    .optional(),
});

/** Returns true if the school has at least one other active `school_admin`. */
export async function hasOtherActiveSchoolAdmin(
  schoolId: string,
  excludeUserId: string,
): Promise<boolean> {
  const res = await getPool().query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM users
      WHERE school_id = $1
        AND role = 'school_admin'
        AND is_active = TRUE
        AND id <> $2`,
    [schoolId, excludeUserId],
  );
  return Number(res.rows[0]?.count ?? '0') >= 1;
}

/** Counts upcoming draft or confirmed rides currently assigned to the instructor. */
export async function countUpcomingActiveInstructorRides(
  instructorId: string,
  schoolId: string,
): Promise<number> {
  const res = await getPool().query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM planned_rides
      WHERE instructor_id = $1
        AND school_id = $2
        AND lesson_date >= CURRENT_DATE
        AND status IN ('draft', 'confirmed')`,
    [instructorId, schoolId],
  );
  return Number(res.rows[0]?.count ?? '0');
}

async function loadSchoolStaff(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<SchoolStaffMemberDto[]> {
  const res = await db.query<{
    id: string;
    email: string | null;
    full_name: string;
    role: 'school_admin' | 'instructor' | 'dispatcher';
    is_active: boolean;
    email_verified: boolean;
    created_at: Date | string;
  }>(
    `SELECT id, email, full_name, role, is_active,
            COALESCE(email_verified, TRUE) AS email_verified,
            created_at
       FROM users
      WHERE school_id = $1
        AND role IN ('school_admin', 'instructor', 'dispatcher')
      ORDER BY CASE role WHEN 'school_admin' THEN 0 WHEN 'instructor' THEN 1 ELSE 2 END, full_name ASC`,
    [schoolId],
  );

  return res.rows.map((r) => ({
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    role: r.role,
    isActive: r.is_active,
    emailVerified: Boolean(r.email_verified),
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }));
}

async function loadSchoolInvites(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<StaffInviteDto[]> {
  const res = await db.query<{
    id: string;
    school_id: string;
    email: string;
    full_name: string;
    role: 'school_admin' | 'instructor' | 'dispatcher';
    token_encrypted: string | null;
    expires_at: Date | string;
    used_at: Date | string | null;
    created_at: Date | string;
  }>(
    `SELECT id, school_id, email, full_name, role, token_encrypted, expires_at, used_at, created_at
       FROM staff_invites
      WHERE school_id = $1
        AND used_at IS NULL
        AND expires_at > NOW()
      ORDER BY created_at DESC`,
    [schoolId],
  );

  return res.rows.map((r) => {
    let activeInviteToken: string | null = null;
    if (r.token_encrypted) {
      try {
        activeInviteToken = decryptSecret(r.token_encrypted);
      } catch {
        activeInviteToken = null;
      }
    }
    return {
      id: r.id,
      schoolId: r.school_id,
      email: r.email,
      fullName: r.full_name,
      role: r.role,
      expiresAt:
        r.expires_at instanceof Date ? r.expires_at.toISOString() : String(r.expires_at),
      usedAt: r.used_at ? new Date(r.used_at).toISOString() : null,
      createdAt:
        r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      activeInviteToken,
    };
  });
}

export async function registerSchoolRoutes(app: FastifyInstance): Promise<void> {
  const schoolAdminGuard = requireRole('school_admin');

  app.get('/api/school', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const schoolId = request.authUser?.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const [school, staff, invites] = await Promise.all([
      loadDrivingSchool(schoolId),
      loadSchoolStaff(schoolId),
      loadSchoolInvites(schoolId),
    ]);
    return reply.send({ school, staff, invites });
  });

  app.put('/api/school', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const schoolId = request.authUser?.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const parsed = updateSchoolSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Fahrschul-Stammdaten.',
      });
    }

    await getPool().query(
      `UPDATE driving_schools
          SET name = $1,
              address = $2,
              updated_at = NOW()
        WHERE id = $3`,
      [parsed.data.name.trim(), parsed.data.address.trim(), schoolId],
    );

    if (parsed.data.avgUnitRevenueEur !== undefined) {
      const normalizedRate =
        parsed.data.avgUnitRevenueEur === null
          ? null
          : Math.round(parsed.data.avgUnitRevenueEur * 100) / 100;
      await getPool().query(
        `UPDATE driving_schools
            SET avg_unit_revenue_eur = $1,
                updated_at = NOW()
          WHERE id = $2`,
        [normalizedRate, schoolId],
      );
    }

    const school = await loadDrivingSchool(schoolId);
    return reply.send({ school });
  });

  app.patch(
    '/api/school/revenue-rate',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const schoolId = request.authUser?.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = revenueRateSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültiger Stundensatz.',
        });
      }
      const normalizedRate =
        parsed.data.avgUnitRevenueEur === null
          ? null
          : Math.round(parsed.data.avgUnitRevenueEur * 100) / 100;
      await getPool().query(
        `UPDATE driving_schools
            SET avg_unit_revenue_eur = $1,
                updated_at = NOW()
          WHERE id = $2`,
        [normalizedRate, schoolId],
      );
      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school, avgUnitRevenueEur: school?.avgUnitRevenueEur ?? normalizedRate });
    },
  );

  app.post('/api/school/invites', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const authUser = request.authUser!;
    const schoolId = authUser.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }

    const parsed = createInviteSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Einladungsdaten.',
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const fullName = parsed.data.fullName.trim();
    const role = parsed.data.role;
    const pool = getPool();

    const dupUser = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [email],
    );
    if (dupUser.rowCount && dupUser.rowCount > 0) {
      return reply.code(409).send({
        error: 'Ein Konto mit dieser E-Mail-Adresse existiert bereits.',
      });
    }

    const inviteToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(inviteToken);
    const tokenEncrypted = encryptSecret(inviteToken);
    const expiresAt = new Date(Date.now() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await withTransaction(async (client) => {
      await client.query(
        'DELETE FROM staff_invites WHERE school_id = $1 AND LOWER(email) = $2 AND used_at IS NULL',
        [schoolId, email],
      );
      await client.query(
        `INSERT INTO staff_invites (
           school_id, invited_by_user_id, email, full_name, role,
           token_hash, token_encrypted, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          schoolId,
          authUser.id,
          email,
          fullName,
          role,
          tokenHash,
          tokenEncrypted,
          expiresAt.toISOString(),
        ],
      );
    });

    const school = await loadDrivingSchool(schoolId);
    let emailSent = false;
    let emailError: string | null = null;

    if (parsed.data.sendEmail !== false) {
      try {
        await sendStaffInviteEmail({
          to: email,
          fullName,
          role,
          schoolName: school?.name || 'Fahrschule',
          invitedByName: authUser.fullName,
          inviteToken,
          expiresInDays: INVITE_TOKEN_TTL_DAYS,
        });
        emailSent = true;
      } catch (err) {
        emailError = describeSmtpError(err).message;
      }
    }

    await recordSecurityAuditEvent({
      eventType: 'STAFF_INVITE_CREATED',
      userId: authUser.id,
      email,
      ip: extractClientIp(request),
      details: { schoolId, invitedRole: role, emailSent },
    });

    const invites = await loadSchoolInvites(schoolId);
    return reply.code(201).send({
      inviteToken,
      expiresAt: expiresAt.toISOString(),
      emailSent,
      emailError,
      invites,
    });
  });

  app.delete('/api/school/invites/:id', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const schoolId = request.authUser?.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Einladungs-ID.' });
    }
    const res = await getPool().query(
      'DELETE FROM staff_invites WHERE id = $1 AND school_id = $2 AND used_at IS NULL',
      [id, schoolId],
    );
    if (res.rowCount === 0) {
      return reply.code(404).send({ error: 'Offene Einladung nicht gefunden.' });
    }
    return reply.send({ invites: await loadSchoolInvites(schoolId) });
  });

  app.patch('/api/school/staff/:id', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const authUser = request.authUser!;
    const schoolId = authUser.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const { id } = request.params as { id: string };
    const parsed = patchStaffSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Mitarbeiterdaten.' });
    }

    const pool = getPool();
    const targetRes = await pool.query<{
      id: string;
      email: string | null;
      full_name: string;
      role: 'school_admin' | 'instructor' | 'dispatcher';
      is_active: boolean;
    }>(
      `SELECT id, email, full_name, role, is_active
         FROM users
        WHERE id = $1
          AND school_id = $2
          AND role IN ('school_admin', 'instructor', 'dispatcher')`,
      [id, schoolId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      return reply.code(404).send({ error: 'Mitarbeiter gehört nicht zu dieser Fahrschule.' });
    }

    if (id === authUser.id && parsed.data.isActive === false) {
      return reply.code(400).send({ error: 'Sie können sich nicht selbst deaktivieren.' });
    }

    const roleChanged = parsed.data.role !== undefined && parsed.data.role !== target.role;
    const willDemoteOrDisableAdmin =
      isSchoolAdminRole(target.role) &&
      ((roleChanged && !isSchoolAdminRole(parsed.data.role)) ||
        parsed.data.isActive === false);

    if (willDemoteOrDisableAdmin && !(await hasOtherActiveSchoolAdmin(schoolId, id))) {
      return reply.code(400).send({
        error:
          'Es muss mindestens eine aktive Fahrschulleitung (school_admin) in dieser Fahrschule verbleiben.',
      });
    }

    const fields: string[] = [];
    const values: unknown[] = [];
    if (parsed.data.role) {
      values.push(parsed.data.role);
      fields.push(`role = $${values.length}`);
    }
    if (typeof parsed.data.isActive === 'boolean') {
      values.push(parsed.data.isActive);
      fields.push(`is_active = $${values.length}`);
    }
    if (typeof parsed.data.fullName === 'string') {
      values.push(parsed.data.fullName.trim());
      fields.push(`full_name = $${values.length}`);
    }
    if (fields.length === 0) {
      return reply.code(400).send({ error: 'Keine Änderungen angegeben.' });
    }

    values.push(id, schoolId);
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE users SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${
          values.length - 1
        } AND school_id = $${values.length}`,
        values,
      );
      if (parsed.data.isActive === false || (roleChanged && id !== authUser.id)) {
        await client.query(
          'UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE user_id = $1',
          [id],
        );
      }
    });

    if (roleChanged) {
      await recordSecurityAuditEvent({
        eventType: 'STAFF_ROLE_CHANGED',
        userId: id,
        email: target.email,
        ip: extractClientIp(request),
        details: {
          changedByUserId: authUser.id,
          schoolId,
          previousRole: target.role,
          nextRole: parsed.data.role,
        },
      });
    }

    const upcomingRidesCount =
      roleChanged && isInstructorCapableRole(target.role) && parsed.data.role === 'dispatcher'
        ? await countUpcomingActiveInstructorRides(id, schoolId)
        : 0;

    return reply.send({ staff: await loadSchoolStaff(schoolId), upcomingRidesCount });
  });

  app.delete('/api/school/staff/:id', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const authUser = request.authUser!;
    const schoolId = authUser.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Mitarbeiter-ID.' });
    }
    if (id === authUser.id) {
      return reply.code(400).send({
        error: 'Das eigene Konto können Sie nicht über die Teamliste löschen.',
      });
    }

    const pool = getPool();
    const targetRes = await pool.query<{ id: string; role: string }>(
      `SELECT id, role
         FROM users
        WHERE id = $1
          AND school_id = $2
          AND role IN ('school_admin', 'instructor', 'dispatcher')`,
      [id, schoolId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      return reply.code(404).send({ error: 'Mitarbeiter gehört nicht zu dieser Fahrschule.' });
    }

    if (isSchoolAdminRole(target.role)) {
      const adminsRes = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
           FROM users
          WHERE school_id = $1 AND role = 'school_admin' AND is_active = TRUE`,
        [schoolId],
      );
      if (Number(adminsRes.rows[0]?.count ?? '0') <= 1) {
        return reply.code(400).send({
          error: 'Die letzte aktive Fahrschulleitung kann nicht entfernt werden.',
        });
      }
    }

    await withTransaction(async (client) => {
      await client.query(
        'UPDATE users SET primary_instructor_id = NULL WHERE school_id = $1 AND primary_instructor_id = $2',
        [schoolId, id],
      );
      await client.query(
        'UPDATE vehicles SET default_instructor_id = NULL WHERE school_id = $1 AND default_instructor_id = $2',
        [schoolId, id],
      );
      await client.query('DELETE FROM users WHERE id = $1 AND school_id = $2', [id, schoolId]);
    });

    return reply.send({ staff: await loadSchoolStaff(schoolId) });
  });
}
