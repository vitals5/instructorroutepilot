import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { authenticateRequest } from '../middleware/auth.js';
import { hashPassword, signJwt, verifyPassword } from '../services/crypto.js';
import { seedInstructorDefaults } from '../services/vehicles.js';
import type { AuthUser, LicenseClass, UserRole } from '../types.js';

const registerSchema = z.object({
  email: z.string().email('Bitte eine gültige E-Mail-Adresse eingeben.'),
  password: z.string().min(8, 'Passwort muss mindestens 8 Zeichen lang sein.').max(128),
  fullName: z.string().min(2, 'Bitte vollständigen Namen angeben.').max(120),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

function formatAuthUser(row: {
  id: string;
  email: string | null;
  role: UserRole;
  full_name: string;
  instructor_id: string | null;
  license_class: LicenseClass;
  is_active: boolean;
}): AuthUser {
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

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/register', async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Registrierungsdaten.',
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const fullName = parsed.data.fullName.trim();
    const passwordHash = hashPassword(parsed.data.password);

    const existing = await getPool().query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [email],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      return reply.code(409).send({
        error: 'Diese E-Mail-Adresse ist bereits registriert.',
      });
    }

    const user = await withTransaction(async (client) => {
      const insertRes = await client.query<{
        id: string;
        email: string | null;
        role: UserRole;
        full_name: string;
        instructor_id: string | null;
        license_class: LicenseClass;
        is_active: boolean;
      }>(
        `INSERT INTO users (email, password_hash, role, full_name, is_active)
         VALUES ($1, $2, 'instructor', $3, TRUE)
         RETURNING id, email, role, full_name, instructor_id, license_class, is_active`,
        [email, passwordHash, fullName],
      );
      const created = insertRes.rows[0];
      await seedInstructorDefaults(client, created.id);
      return formatAuthUser(created);
    });

    const token = signJwt({
      sub: user.id,
      role: user.role,
      instructorId: user.instructorId,
    });

    return reply.code(201).send({ token, user });
  });

  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'E-Mail und Passwort sind erforderlich.' });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const res = await getPool().query<{
      id: string;
      email: string | null;
      password_hash: string | null;
      role: UserRole;
      full_name: string;
      instructor_id: string | null;
      license_class: LicenseClass;
      is_active: boolean;
    }>(
      'SELECT id, email, password_hash, role, full_name, instructor_id, license_class, is_active FROM users WHERE LOWER(email) = $1',
      [email],
    );

    const row = res.rows[0];
    if (!row || !row.password_hash || !verifyPassword(parsed.data.password, row.password_hash)) {
      return reply.code(401).send({ error: 'E-Mail-Adresse oder Passwort ungültig.' });
    }

    if (!row.is_active) {
      return reply.code(403).send({
        error: 'Dieses Konto wurde vom Administrator deaktiviert.',
      });
    }

    const user = formatAuthUser(row);
    const token = signJwt({
      sub: user.id,
      role: user.role,
      instructorId: user.instructorId,
    });

    return reply.send({ token, user });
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
      const res = await getPool().query<{ password_hash: string | null }>(
        'SELECT password_hash FROM users WHERE id = $1',
        [authUser.id],
      );
      const currentHash = res.rows[0]?.password_hash;
      if (!currentHash || !verifyPassword(parsed.data.currentPassword, currentHash)) {
        return reply.code(400).send({ error: 'Aktuelles Passwort stimmt nicht.' });
      }

      const nextHash = hashPassword(parsed.data.newPassword);
      await getPool().query(
        'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
        [nextHash, authUser.id],
      );

      return reply.send({ ok: true, message: 'Passwort wurde aktualisiert.' });
    },
  );
}
