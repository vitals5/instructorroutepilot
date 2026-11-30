import type { FastifyReply, FastifyRequest } from 'fastify';
import { getPool } from '../db.js';
import { verifyJwt } from '../services/crypto.js';
import type { AuthUser, LicenseClass, UserRole } from '../types.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
  }
}

export async function authenticateRequest(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const header = request.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    await reply.code(401).send({ error: 'Anmeldung erforderlich.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const claims = verifyJwt(token);
  if (!claims) {
    await reply.code(401).send({ error: 'Sitzung ungültig oder abgelaufen.' });
    return;
  }

  const res = await getPool().query<{
    id: string;
    email: string | null;
    role: UserRole;
    full_name: string;
    instructor_id: string | null;
    license_class: LicenseClass;
    is_active: boolean;
  }>(
    'SELECT id, email, role, full_name, instructor_id, license_class, is_active FROM users WHERE id = $1',
    [claims.sub],
  );

  const row = res.rows[0];
  if (!row || !row.is_active) {
    await reply.code(401).send({ error: 'Benutzerkonto ist deaktiviert oder nicht vorhanden.' });
    return;
  }

  request.authUser = {
    id: row.id,
    email: row.email ?? '',
    role: row.role,
    fullName: row.full_name,
    instructorId: row.instructor_id,
    licenseClass: row.license_class,
    isActive: row.is_active,
  };
}

export function requireRole(...roles: UserRole[]) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await authenticateRequest(request, reply);
    if (reply.sent) return;
    if (!request.authUser || !roles.includes(request.authUser.role)) {
      await reply.code(403).send({ error: 'Keine Berechtigung für diesen Bereich.' });
    }
  };
}
