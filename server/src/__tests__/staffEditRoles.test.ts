import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserRole } from '../types.js';

interface SchoolRow {
  id: string;
  name: string;
}

interface UserRow {
  id: string;
  school_id: string | null;
  email: string | null;
  password_hash: string | null;
  role: UserRole;
  full_name: string;
  instructor_id: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE' | 'A' | 'A2' | 'A1' | 'AM';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  created_at: Date;
}

interface RideRow {
  id: string;
  school_id: string;
  instructor_id: string;
  lesson_date: string;
  status: 'draft' | 'confirmed' | 'completed' | 'cancelled';
}

interface AuditRow {
  event_type: string;
  user_id: string | null;
  details: unknown;
}

const memDb = {
  schools: [] as SchoolRow[],
  users: [] as UserRow[],
  rides: [] as RideRow[],
  revokedRefreshTokenUsers: [] as string[],
  auditLogs: [] as AuditRow[],
};

function normalizeSql(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function runMockQuery(
  sqlRaw: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = normalizeSql(sqlRaw);

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  // authenticateRequest lookup
  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (!u) return { rows: [], rowCount: 0 };
    const school = memDb.schools.find((s) => s.id === u.school_id);
    return {
      rows: [{ ...u, school_name: school?.name ?? null }],
      rowCount: 1,
    };
  }

  // school.ts target lookup
  if (
    sql.startsWith(
      "SELECT id, email, full_name, role, is_active FROM users WHERE id = $1 AND school_id = $2 AND role IN ('school_admin', 'instructor', 'dispatcher')",
    )
  ) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        x.school_id === String(params[1]) &&
        ['school_admin', 'instructor', 'dispatcher'].includes(x.role),
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  // admin.ts target lookup
  if (
    sql.startsWith(
      'SELECT id, email, full_name, role, school_id, is_active FROM users WHERE id = $1',
    )
  ) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  // hasOtherActiveSchoolAdmin
  if (
    sql.startsWith(
      "SELECT COUNT(*)::text AS count FROM users WHERE school_id = $1 AND role = 'school_admin' AND is_active = TRUE AND id <> $2",
    )
  ) {
    const schoolId = String(params[0]);
    const excludeId = String(params[1]);
    const count = memDb.users.filter(
      (u) =>
        u.school_id === schoolId &&
        u.role === 'school_admin' &&
        u.is_active &&
        u.id !== excludeId,
    ).length;
    return { rows: [{ count: String(count) }], rowCount: 1 };
  }

  // countUpcomingActiveInstructorRides
  if (
    sql.startsWith(
      'SELECT COUNT(*)::text AS count FROM planned_rides WHERE instructor_id = $1 AND school_id = $2',
    )
  ) {
    const instId = String(params[0]);
    const schoolId = String(params[1]);
    const todayIso = new Date().toISOString().slice(0, 10);
    const count = memDb.rides.filter(
      (r) =>
        r.instructor_id === instId &&
        r.school_id === schoolId &&
        r.lesson_date >= todayIso &&
        (r.status === 'draft' || r.status === 'confirmed'),
    ).length;
    return { rows: [{ count: String(count) }], rowCount: 1 };
  }

  // loadSchoolStaff
  if (
    sql.startsWith(
      "SELECT id, email, full_name, role, is_active, COALESCE(email_verified, TRUE) AS email_verified, created_at FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor', 'dispatcher')",
    )
  ) {
    const schoolId = String(params[0]);
    const staff = memDb.users
      .filter(
        (u) =>
          u.school_id === schoolId &&
          ['school_admin', 'instructor', 'dispatcher'].includes(u.role),
      )
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'de'));
    return { rows: staff.map((u) => ({ ...u })), rowCount: staff.length };
  }

  // Dynamic UPDATE users SET ...
  if (sql.startsWith('UPDATE users SET ')) {
    const hasSchoolConstraint = sql.includes('AND school_id = $');
    const idParam = String(params[hasSchoolConstraint ? params.length - 2 : params.length - 1]);
    const schoolParam = hasSchoolConstraint ? String(params[params.length - 1]) : null;
    const user = memDb.users.find(
      (u) => u.id === idParam && (!schoolParam || u.school_id === schoolParam),
    );
    if (!user) return { rows: [], rowCount: 0 };

    const setClause = sql.slice('UPDATE users SET '.length, sql.indexOf(' WHERE '));
    const assignments = setClause.split(',').map((s) => s.trim());
    for (const a of assignments) {
      const match = /^([a-z_]+)\s*=\s*\$(\d+)$/i.exec(a);
      if (!match) continue;
      const col = match[1];
      const idx = Number(match[2]) - 1;
      const val = params[idx];
      if (col === 'role') user.role = val as UserRole;
      if (col === 'full_name') user.full_name = String(val);
      if (col === 'is_active') user.is_active = Boolean(val);
      if (col === 'email_verified') user.email_verified = Boolean(val);
      if (col === 'admin_approved') user.admin_approved = Boolean(val);
      if (col === 'password_hash') user.password_hash = String(val);
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE refresh_tokens SET revoked_at')) {
    memDb.revokedRefreshTokenUsers.push(String(params[0]));
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditLogs.push({
      event_type: String(params[0]),
      user_id: params[1] ? String(params[1]) : null,
      details: params[4] ? JSON.parse(String(params[4])) : {},
    });
    return { rows: [], rowCount: 1 };
  }

  throw new Error(`Unhandled mock SQL query: ${sql}`);
}

vi.mock('../db.js', () => {
  const query = async (sql: string, params?: unknown[]) => runMockQuery(sql, params);
  return {
    getPool: () => ({ query }),
    withTransaction: async <T>(fn: (client: { query: typeof query }) => Promise<T>): Promise<T> =>
      fn({ query }),
    closePool: async () => undefined,
    runMigrations: async () => [],
    checkDatabaseHealth: async () => true,
  };
});

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';

function makeUser(
  overrides: Partial<UserRow> & { id: string; role: UserRole; full_name: string },
): UserRow {
  return {
    school_id: null,
    email: null,
    password_hash: 'hashed-pw',
    instructor_id: null,
    license_class: 'B',
    is_active: true,
    email_verified: true,
    admin_approved: true,
    created_at: new Date(),
    ...overrides,
  };
}

function tokenFor(u: { id: string; role: UserRole; school_id: string | null }): string {
  return signJwt(
    {
      sub: u.id,
      role: u.role,
      instructorId: u.role === 'school_admin' || u.role === 'instructor' ? u.id : null,
      schoolId: u.school_id,
    },
    3600,
  );
}

describe('Staff Name & Role Editing (school_admin & platform admin)', () => {
  let platformAdminId: string;
  let schoolAId: string;
  let schoolBId: string;
  let adminAId: string;
  let instAId: string;
  let dispAId: string;
  let studentAId: string;
  let foreignInstBId: string;

  beforeEach(() => {
    memDb.schools = [];
    memDb.users = [];
    memDb.rides = [];
    memDb.revokedRefreshTokenUsers = [];
    memDb.auditLogs = [];

    platformAdminId = randomUUID();
    schoolAId = randomUUID();
    schoolBId = randomUUID();
    adminAId = randomUUID();
    instAId = randomUUID();
    dispAId = randomUUID();
    studentAId = randomUUID();
    foreignInstBId = randomUUID();

    memDb.schools.push(
      { id: schoolAId, name: 'Fahrschule Alpha' },
      { id: schoolBId, name: 'Fahrschule Beta' },
    );

    memDb.users.push(
      makeUser({
        id: platformAdminId,
        role: 'admin',
        full_name: 'Plattform Admin',
        email: 'admin@routepilot.de',
        school_id: null,
      }),
      makeUser({
        id: adminAId,
        role: 'school_admin',
        full_name: 'Anna Leitung',
        email: 'anna@alpha.de',
        school_id: schoolAId,
      }),
      makeUser({
        id: instAId,
        role: 'instructor',
        full_name: 'Ben Lehrer',
        email: 'ben@alpha.de',
        school_id: schoolAId,
      }),
      makeUser({
        id: dispAId,
        role: 'dispatcher',
        full_name: 'Clara Büro',
        email: 'clara@alpha.de',
        school_id: schoolAId,
      }),
      makeUser({
        id: studentAId,
        role: 'student',
        full_name: 'Max Schüler',
        email: 'max@schueler.de',
        school_id: schoolAId,
        instructor_id: instAId,
      }),
      makeUser({
        id: foreignInstBId,
        role: 'instructor',
        full_name: 'Boris Fremd',
        email: 'boris@beta.de',
        school_id: schoolBId,
      }),
    );

    // Upcoming confirmed/draft rides + 1 completed ride for instAId
    memDb.rides.push(
      {
        id: randomUUID(),
        school_id: schoolAId,
        instructor_id: instAId,
        lesson_date: '2099-06-10',
        status: 'confirmed',
      },
      {
        id: randomUUID(),
        school_id: schoolAId,
        instructor_id: instAId,
        lesson_date: '2099-06-11',
        status: 'draft',
      },
      {
        id: randomUUID(),
        school_id: schoolAId,
        instructor_id: instAId,
        lesson_date: '2099-06-12',
        status: 'completed',
      },
    );
  });

  it('PATCH /api/school/staff/:id renames self/staff trimmed, rejects blank names, revokes tokens on colleague role change, and counts upcoming rides when switching to dispatcher', async () => {
    const app = await createApp();
    const tokAdminA = tokenFor({ id: adminAId, role: 'school_admin', school_id: schoolAId });

    // Reject whitespace-only name
    const blankRes = await app.inject({
      method: 'PATCH',
      url: `/api/school/staff/${instAId}`,
      headers: { authorization: `Bearer ${tokAdminA}` },
      payload: { fullName: '   ' },
    });
    expect(blankRes.statusCode).toBe(400);

    // Rename self (should trim, succeed, and NOT revoke own refresh tokens)
    const selfRenameRes = await app.inject({
      method: 'PATCH',
      url: `/api/school/staff/${adminAId}`,
      headers: { authorization: `Bearer ${tokAdminA}` },
      payload: { fullName: '  Anna Inhaberin  ' },
    });
    expect(selfRenameRes.statusCode).toBe(200);
    expect(memDb.users.find((u) => u.id === adminAId)?.full_name).toBe('Anna Inhaberin');
    expect(memDb.revokedRefreshTokenUsers).not.toContain(adminAId);

    // Change colleague instructor -> dispatcher + rename simultaneously
    const toDispRes = await app.inject({
      method: 'PATCH',
      url: `/api/school/staff/${instAId}`,
      headers: { authorization: `Bearer ${tokAdminA}` },
      payload: { fullName: 'Ben Disposition', role: 'dispatcher' },
    });
    expect(toDispRes.statusCode).toBe(200);
    const body = toDispRes.json();
    expect(body.upcomingRidesCount).toBe(2); // 1 confirmed + 1 draft, excludes completed
    expect(
      body.staff.find((s: { id: string }) => s.id === instAId),
    ).toMatchObject({
      fullName: 'Ben Disposition',
      role: 'dispatcher',
    });
    expect(memDb.revokedRefreshTokenUsers).toContain(instAId);
    expect(
      memDb.auditLogs.some(
        (a) =>
          a.event_type === 'STAFF_ROLE_CHANGED' &&
          a.user_id === instAId &&
          (a.details as Record<string, unknown>).previousRole === 'instructor' &&
          (a.details as Record<string, unknown>).nextRole === 'dispatcher',
      ),
    ).toBe(true);

    await app.close();
  });

  it('PATCH /api/school/staff/:id protects last active school_admin, blocks self-deactivation, enforces school scope and RBAC', async () => {
    const app = await createApp();
    const tokAdminA = tokenFor({ id: adminAId, role: 'school_admin', school_id: schoolAId });
    const tokInstA = tokenFor({ id: instAId, role: 'instructor', school_id: schoolAId });
    const tokDispA = tokenFor({ id: dispAId, role: 'dispatcher', school_id: schoolAId });

    // Non-school_admin roles blocked (403)
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/school/staff/${dispAId}`,
          headers: { authorization: `Bearer ${tokInstA}` },
          payload: { fullName: 'Hack' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/school/staff/${instAId}`,
          headers: { authorization: `Bearer ${tokDispA}` },
          payload: { fullName: 'Hack' },
        })
      ).statusCode,
    ).toBe(403);

    // Cross-school staff edit blocked (404)
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/school/staff/${foreignInstBId}`,
          headers: { authorization: `Bearer ${tokAdminA}` },
          payload: { fullName: 'Fremder' },
        })
      ).statusCode,
    ).toBe(404);

    // Self-deactivation blocked (400)
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/school/staff/${adminAId}`,
          headers: { authorization: `Bearer ${tokAdminA}` },
          payload: { isActive: false },
        })
      ).statusCode,
    ).toBe(400);

    // Demoting only active school_admin blocked (400)
    const demoteLastRes = await app.inject({
      method: 'PATCH',
      url: `/api/school/staff/${adminAId}`,
      headers: { authorization: `Bearer ${tokAdminA}` },
      payload: { role: 'instructor' },
    });
    expect(demoteLastRes.statusCode).toBe(400);

    // Promote instA to school_admin, then demote adminA -> allowed!
    const promoteRes = await app.inject({
      method: 'PATCH',
      url: `/api/school/staff/${instAId}`,
      headers: { authorization: `Bearer ${tokAdminA}` },
      payload: { role: 'school_admin' },
    });
    expect(promoteRes.statusCode).toBe(200);

    const demoteNowRes = await app.inject({
      method: 'PATCH',
      url: `/api/school/staff/${adminAId}`,
      headers: { authorization: `Bearer ${tokAdminA}` },
      payload: { role: 'instructor' },
    });
    expect(demoteNowRes.statusCode).toBe(200);
    expect(memDb.users.find((u) => u.id === adminAId)?.role).toBe('instructor');

    await app.close();
  });

  it('PATCH /api/admin/users/:id edits name & staff roles, enforces last school_admin demotion guard, allows single school_admin deactivation, and blocks invalid cross-category role edits', async () => {
    const app = await createApp();
    const tokPlatformAdmin = tokenFor({ id: platformAdminId, role: 'admin', school_id: null });

    // Edit name and role: instAId (instructor) -> dispatcher
    const resToDisp = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${instAId}`,
      headers: { authorization: `Bearer ${tokPlatformAdmin}` },
      payload: { fullName: 'Ben Admin-Geändert', role: 'dispatcher' },
    });
    expect(resToDisp.statusCode).toBe(200);
    expect(resToDisp.json()).toEqual({ ok: true, upcomingRidesCount: 2 });
    expect(memDb.users.find((u) => u.id === instAId)).toMatchObject({
      full_name: 'Ben Admin-Geändert',
      role: 'dispatcher',
    });
    expect(memDb.revokedRefreshTokenUsers).toContain(instAId);
    expect(
      memDb.auditLogs.some(
        (a) => a.event_type === 'STAFF_ROLE_CHANGED' && a.user_id === instAId,
      ),
    ).toBe(true);

    // Blocking demoting last active school_admin (adminAId)
    const blockDemote = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${adminAId}`,
      headers: { authorization: `Bearer ${tokPlatformAdmin}` },
      payload: { role: 'instructor' },
    });
    expect(blockDemote.statusCode).toBe(400);

    // STILL allows deactivating single school_admin (platform admin suspension of school)
    const disableSchoolAdmin = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${adminAId}`,
      headers: { authorization: `Bearer ${tokPlatformAdmin}` },
      payload: { isActive: false },
    });
    expect(disableSchoolAdmin.statusCode).toBe(200);
    expect(memDb.users.find((u) => u.id === adminAId)?.is_active).toBe(false);

    // Blocks changing student role -> instructor (400), but allows renaming student (200)
    const studentRoleBlocked = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${studentAId}`,
      headers: { authorization: `Bearer ${tokPlatformAdmin}` },
      payload: { role: 'instructor' },
    });
    expect(studentRoleBlocked.statusCode).toBe(400);

    const studentRenameOk = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${studentAId}`,
      headers: { authorization: `Bearer ${tokPlatformAdmin}` },
      payload: { fullName: 'Max Mustermann' },
    });
    expect(studentRenameOk.statusCode).toBe(200);
    expect(memDb.users.find((u) => u.id === studentAId)?.full_name).toBe('Max Mustermann');

    // Blocks changing platform admin's role (400), allows renaming platform admin (200)
    const adminRoleBlocked = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${platformAdminId}`,
      headers: { authorization: `Bearer ${tokPlatformAdmin}` },
      payload: { role: 'school_admin' },
    });
    expect(adminRoleBlocked.statusCode).toBe(400);

    const adminRenameOk = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${platformAdminId}`,
      headers: { authorization: `Bearer ${tokPlatformAdmin}` },
      payload: { fullName: 'Plattform Leiter' },
    });
    expect(adminRenameOk.statusCode).toBe(200);
    expect(memDb.users.find((u) => u.id === platformAdminId)?.full_name).toBe('Plattform Leiter');

    // Blocks promoting school staff (dispAId) to student or platform_admin (400)
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/admin/users/${dispAId}`,
          headers: { authorization: `Bearer ${tokPlatformAdmin}` },
          payload: { role: 'student' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/admin/users/${dispAId}`,
          headers: { authorization: `Bearer ${tokPlatformAdmin}` },
          payload: { role: 'admin' },
        })
      ).statusCode,
    ).toBe(400);

    // Promote dispAId (dispatcher) -> school_admin (valid staff transition)
    const promoteDisp = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${dispAId}`,
      headers: { authorization: `Bearer ${tokPlatformAdmin}` },
      payload: { role: 'school_admin' },
    });
    expect(promoteDisp.statusCode).toBe(200);
    expect(memDb.users.find((u) => u.id === dispAId)?.role).toBe('school_admin');

    await app.close();
  });
});
