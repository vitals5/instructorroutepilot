import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface DbUserRow {
  id: string;
  email: string | null;
  password_hash: string | null;
  role: 'admin' | 'instructor' | 'student';
  full_name: string;
  instructor_id: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE' | 'A' | 'A2' | 'A1' | 'AM';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  failed_login_attempts: number;
  last_failed_login_at: Date | null;
  locked_until: Date | null;
  lockout_count_24h: number;
  last_lockout_at: Date | null;
  password_updated_at: Date | null;
}

interface DbRefreshRow {
  id: string;
  user_id: string;
  family_id: string;
  token_hash: string;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by_id: string | null;
  created_at: Date;
}

interface DbInviteRow {
  id: string;
  student_id: string;
  token_hash: string;
  token_encrypted: string | null;
  expires_at: Date;
  used_at: Date | null;
  created_at: Date;
}

interface DbAuditRow {
  id: string;
  event_type: string;
  user_id: string | null;
  email_hash: string | null;
  ip_anonymized: string | null;
  details: unknown;
  created_at: Date;
}

const memDb = {
  users: [] as DbUserRow[],
  refreshTokens: [] as DbRefreshRow[],
  studentInvites: [] as DbInviteRow[],
  auditLogs: [] as DbAuditRow[],
};

function runMockQuery(sqlRaw: string, params: unknown[] = []): {
  rows: Record<string, unknown>[];
  rowCount: number;
} {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  // Users queries
  if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2')) {
    const email = String(params[0]).toLowerCase();
    const excludeId = String(params[1]);
    const hits = memDb.users.filter(
      (u) => u.email?.toLowerCase() === email && u.id !== excludeId,
    );
    return { rows: hits.map((u) => ({ id: u.id })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1')) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter((u) => u.email?.toLowerCase() === email);
    return { rows: hits.map((u) => ({ id: u.id })), rowCount: hits.length };
  }

  if (sql.startsWith('INSERT INTO users (email, password_hash, role, full_name')) {
    const u: DbUserRow = {
      id: randomUUID(),
      email: String(params[0]),
      password_hash: String(params[1]),
      role: 'instructor',
      full_name: String(params[2]),
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: new Date(),
    };
    memDb.users.push(u);
    return { rows: [{ ...u }], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT id, email, password_hash, role, full_name, instructor_id, license_class, is_active')
  ) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter((u) => u.email?.toLowerCase() === email);
    return { rows: hits.map((u) => ({ ...u })), rowCount: hits.length };
  }

  if (
    sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')
  ) {
    const id = String(params[0]);
    const hits = memDb.users.filter((u) => u.id === id);
    return { rows: hits.map((u) => ({ ...u })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT password_hash FROM users WHERE id = $1')) {
    const id = String(params[0]);
    const hits = memDb.users.filter((u) => u.id === id);
    return {
      rows: hits.map((u) => ({ password_hash: u.password_hash })),
      rowCount: hits.length,
    };
  }

  if (
    sql.startsWith(
      "SELECT id, full_name, email, license_class, is_active FROM users WHERE id = $1 AND instructor_id = $2 AND role = 'student'",
    ) ||
    sql.startsWith(
      "SELECT id, full_name, email, is_active FROM users WHERE id = $1 AND instructor_id = $2 AND role = 'student'",
    )
  ) {
    const [id, instId] = params.map(String);
    const hits = memDb.users.filter(
      (u) => u.id === id && u.instructor_id === instId && u.role === 'student',
    );
    return {
      rows: hits.map((u) => ({
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        license_class: u.license_class,
        is_active: u.is_active,
      })),
      rowCount: hits.length,
    };
  }

  if (sql.startsWith("SELECT * FROM users WHERE instructor_id = $1 AND role = 'student'")) {
    const instId = String(params[0]);
    const hits = memDb.users.filter((u) => u.instructor_id === instId && u.role === 'student');
    return { rows: hits.map((u) => ({ ...u })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT full_name FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return u ? { rows: [{ full_name: u.full_name }], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('UPDATE users SET invite_delivery_status =')) {
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET failed_login_attempts = $1, last_failed_login_at = $2')) {
    const id = String(params[5]);
    const u = memDb.users.find((x) => x.id === id);
    if (!u) return { rows: [], rowCount: 0 };
    u.failed_login_attempts = Number(params[0]);
    u.last_failed_login_at = params[1] ? new Date(String(params[1])) : null;
    u.locked_until = params[2] ? new Date(String(params[2])) : null;
    u.lockout_count_24h = Number(params[3]);
    u.last_lockout_at = params[4] ? new Date(String(params[4])) : null;
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET password_hash = $1, password_updated_at = COALESCE')) {
    const id = String(params[1]);
    const u = memDb.users.find((x) => x.id === id);
    if (!u) return { rows: [], rowCount: 0 };
    u.password_hash = String(params[0]);
    u.password_updated_at = new Date();
    u.failed_login_attempts = 0;
    u.last_failed_login_at = null;
    u.locked_until = null;
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET failed_login_attempts = 0')) {
    const id = String(params[0]);
    const u = memDb.users.find((x) => x.id === id);
    if (!u) return { rows: [], rowCount: 0 };
    u.failed_login_attempts = 0;
    u.last_failed_login_at = null;
    u.locked_until = null;
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET password_hash = $1, password_updated_at = NOW()')) {
    const id = String(params[1]);
    const u = memDb.users.find((x) => x.id === id);
    if (!u) return { rows: [], rowCount: 0 };
    u.password_hash = String(params[0]);
    u.password_updated_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET email = $1, password_hash = $2, password_updated_at = NOW()')) {
    const id = String(params[2]);
    const u = memDb.users.find((x) => x.id === id);
    if (!u) return { rows: [], rowCount: 0 };
    u.email = String(params[0]);
    u.password_hash = String(params[1]);
    u.password_updated_at = new Date();
    u.email_verified = true;
    u.admin_approved = true;
    u.failed_login_attempts = 0;
    u.last_failed_login_at = null;
    u.locked_until = null;
    return { rows: [{ ...u }], rowCount: 1 };
  }

  // Refresh tokens
  if (sql.startsWith('INSERT INTO refresh_tokens')) {
    const row: DbRefreshRow = {
      id: randomUUID(),
      user_id: String(params[0]),
      family_id: String(params[1]),
      token_hash: String(params[2]),
      expires_at: new Date(String(params[3])),
      revoked_at: null,
      replaced_by_id: null,
      created_at: new Date(),
    };
    memDb.refreshTokens.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (
    sql.startsWith(
      'SELECT id, user_id, family_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1',
    )
  ) {
    const hash = String(params[0]);
    const hits = memDb.refreshTokens.filter((r) => r.token_hash === hash);
    return { rows: hits.map((r) => ({ ...r })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT user_id, family_id FROM refresh_tokens WHERE token_hash = $1')) {
    const hash = String(params[0]);
    const hits = memDb.refreshTokens.filter((r) => r.token_hash === hash);
    return {
      rows: hits.map((r) => ({ user_id: r.user_id, family_id: r.family_id })),
      rowCount: hits.length,
    };
  }

  if (
    sql.startsWith('UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE family_id = $1')
  ) {
    const fid = String(params[0]);
    let count = 0;
    for (const r of memDb.refreshTokens) {
      if (r.family_id === fid) {
        if (!r.revoked_at) r.revoked_at = new Date();
        count += 1;
      }
    }
    return { rows: [], rowCount: count };
  }

  if (
    sql.startsWith('UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE user_id = $1')
  ) {
    const uid = String(params[0]);
    let count = 0;
    for (const r of memDb.refreshTokens) {
      if (r.user_id === uid) {
        if (!r.revoked_at) r.revoked_at = new Date();
        count += 1;
      }
    }
    return { rows: [], rowCount: count };
  }

  if (sql.startsWith('UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_id = $1 WHERE id = $2')) {
    const r = memDb.refreshTokens.find((x) => x.id === String(params[1]));
    if (!r) return { rows: [], rowCount: 0 };
    r.revoked_at = new Date();
    r.replaced_by_id = String(params[0]);
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1')) {
    const r = memDb.refreshTokens.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    r.revoked_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM refresh_tokens WHERE expires_at')) {
    return { rows: [], rowCount: 0 };
  }

  // Student invites
  if (sql.startsWith('DELETE FROM student_invites WHERE student_id = $1 AND used_at IS NULL')) {
    const sid = String(params[0]);
    memDb.studentInvites = memDb.studentInvites.filter(
      (i) => !(i.student_id === sid && i.used_at === null),
    );
    return { rows: [], rowCount: 1 };
  }

  if (
    sql.startsWith('INSERT INTO student_invites (student_id, token_hash, token_encrypted, expires_at)') ||
    sql.startsWith('INSERT INTO student_invites (student_id, token_hash, expires_at)')
  ) {
    const hasEnc = sql.includes('token_encrypted');
    memDb.studentInvites.push({
      id: randomUUID(),
      student_id: String(params[0]),
      token_hash: String(params[1]),
      token_encrypted: hasEnc ? (params[2] ? String(params[2]) : null) : null,
      expires_at: new Date(String(params[hasEnc ? 3 : 2])),
      used_at: null,
      created_at: new Date(),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT DISTINCT ON (student_id) student_id, token_encrypted, expires_at FROM student_invites')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.studentInvites
      .filter((i) => ids.includes(i.student_id) && !i.used_at && i.expires_at.getTime() > Date.now())
      .map((i) => ({
        student_id: i.student_id,
        token_encrypted: i.token_encrypted,
        expires_at: i.expires_at,
      }));
    return { rows, rowCount: rows.length };
  }

  if (
    sql.startsWith(
      'SELECT u.full_name, u.email, inst.full_name AS instructor_name, si.expires_at FROM student_invites si',
    ) ||
    sql.startsWith('SELECT u.full_name, u.email, si.expires_at FROM student_invites si JOIN users u')
  ) {
    const hash = String(params[0]);
    const inv = memDb.studentInvites.find((i) => i.token_hash === hash);
    if (!inv || inv.used_at !== null || inv.expires_at.getTime() <= Date.now()) {
      return { rows: [], rowCount: 0 };
    }
    const stu = memDb.users.find(
      (u) => u.id === inv.student_id && u.role === 'student' && u.is_active,
    );
    if (!stu) return { rows: [], rowCount: 0 };
    const inst = stu.instructor_id
      ? memDb.users.find((u) => u.id === stu.instructor_id)
      : undefined;
    return {
      rows: [
        {
          full_name: stu.full_name,
          email: stu.email,
          instructor_name: inst?.full_name ?? null,
          expires_at: inv.expires_at,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT si.id AS invite_id, si.student_id, si.expires_at, si.used_at')) {
    const hash = String(params[0]);
    const inv = memDb.studentInvites.find((i) => i.token_hash === hash);
    if (!inv) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === inv.student_id);
    if (!stu) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          invite_id: inv.id,
          student_id: inv.student_id,
          expires_at: inv.expires_at,
          used_at: inv.used_at,
          current_email: stu.email,
          full_name: stu.full_name,
          role: stu.role,
          instructor_id: stu.instructor_id,
          license_class: stu.license_class,
          is_active: stu.is_active,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE student_invites SET used_at = NOW() WHERE id = $1')) {
    const inv = memDb.studentInvites.find((i) => i.id === String(params[0]));
    if (!inv) return { rows: [], rowCount: 0 };
    inv.used_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  // Audit logs
  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditLogs.push({
      id: randomUUID(),
      event_type: String(params[0]),
      user_id: params[1] ? String(params[1]) : null,
      email_hash: params[2] ? String(params[2]) : null,
      ip_anonymized: params[3] ? String(params[3]) : null,
      details: JSON.parse(String(params[4] ?? '{}')),
      created_at: new Date(),
    });
    return { rows: [], rowCount: 1 };
  }

  // Legal documents / settings / consents (v1.5.0)
  if (sql.startsWith('SELECT value_text, updated_at FROM system_settings WHERE key = $1')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT doc_type, version, content_markdown, updated_at FROM legal_documents')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO user_consents')) {
    return { rows: [], rowCount: 1 };
  }

  // Seed/aux inserts & workspace loader helpers & multi-tenant school queries
  if (sql.startsWith('INSERT INTO driving_schools')) {
    const id = randomUUID();
    return { rows: [{ id }], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools') ||
    sql.startsWith('SELECT name FROM driving_schools')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const hit = memDb.users.find((u) => u.id === String(params[0]));
    return hit ? { rows: [{ school_id: hit.instructor_id ?? hit.id }], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, account_status FROM users WHERE id = $1') ||
    (sql.includes('FROM users') && sql.includes("role = 'student'") && sql.includes('id = $1'))
  ) {
    const stuId = String(params[0]);
    const scopeId = String(params[1]);
    const stu = memDb.users.find(
      (u) => u.id === stuId && u.role === 'student' && (u.instructor_id === scopeId || !scopeId),
    );
    return { rows: stu ? [{ ...stu, account_status: 'pending_activation' }] : [], rowCount: stu ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT * FROM vehicles WHERE instructor_id = $1') ||
    sql.includes('FROM vehicles v') ||
    sql.startsWith('SELECT * FROM work_rules WHERE instructor_id = $1') ||
    sql.startsWith('SELECT * FROM branches WHERE instructor_id = $1') ||
    sql.includes('FROM branches') ||
    sql.startsWith('SELECT * FROM student_availabilities WHERE student_id = ANY(') ||
    sql.startsWith('SELECT id FROM planned_rides WHERE student_id = $1 AND lesson_date >=') ||
    sql.startsWith('SELECT student_id FROM instructor_student_favorites') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (
    sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE instructor_id = $1') ||
    sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE school_id = $1')
  ) {
    return { rows: [{ count: '0' }], rowCount: 1 };
  }

  if (
    sql.startsWith('INSERT INTO branches') ||
    sql.startsWith('INSERT INTO vehicles') ||
    sql.startsWith('INSERT INTO work_rules') ||
    sql.startsWith('INSERT INTO instructor_work_rules') ||
    sql.startsWith('DELETE FROM driving_schools')
  ) {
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
    checkDatabaseHealth: async () => true,
  };
});

import { createApp } from '../app.js';
import { hashPassword, signJwt, verifyJwt } from '../services/crypto.js';
import {
  checkAuthIpRateLimit,
  pruneRateLimitStores,
  recordEmailFailure,
  recordIpLoginFailure,
  resetAllRateLimitStoresForTest,
} from '../services/rateLimit.js';
import { setTurnstileVerifierForTest } from '../services/turnstile.js';

describe('Auth & API Security Hardening (v1.3.0 acceptance criteria)', () => {
  const validPass = 'SicheresFahrlehrer!2026';

  beforeEach(() => {
    memDb.users = [];
    memDb.refreshTokens = [];
    memDb.studentInvites = [];
    memDb.auditLogs = [];
    resetAllRateLimitStoresForTest();
    setTurnstileVerifierForTest(null);
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_SITE_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setTurnstileVerifierForTest(null);
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_SITE_KEY;
  });

  it('AC1: locks account after 5 failed attempts even across rotating CF-Connecting-IPs and doubles lockout within 24h', async () => {
    const app = await createApp();
    const instructorId = randomUUID();
    memDb.users.push({
      id: instructorId,
      email: 'trainer@fahrschule.de',
      password_hash: await hashPassword(validPass),
      role: 'instructor',
      full_name: 'Tom Trainer',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: new Date(),
    });

    // 4 wrong attempts from different CF-Connecting-IPs -> 401 INVALID_CREDENTIALS
    for (let i = 1; i <= 4; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'cf-connecting-ip': `198.51.100.${i}` },
        payload: { email: 'Trainer@fahrschule.de', password: 'WrongPassword!123' },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ error: 'INVALID_CREDENTIALS' });
    }

    // 5th wrong attempt triggers 15-min lockout -> 423 + Retry-After
    const res5 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.55' },
      payload: { email: 'trainer@fahrschule.de', password: 'WrongPassword!123' },
    });
    expect(res5.statusCode).toBe(423);
    expect(Number(res5.headers['retry-after'])).toBeGreaterThanOrEqual(800);
    expect(res5.json()).toMatchObject({ error: 'ACCOUNT_LOCKED' });

    // 6th attempt even with CORRECT password from yet another IP must stay locked
    const res6Valid = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.66' },
      payload: { email: 'trainer@fahrschule.de', password: validPass },
    });
    expect(res6Valid.statusCode).toBe(423);
    expect(res6Valid.json()).toMatchObject({ error: 'ACCOUNT_LOCKED' });

    // Simulate first lockout expiring (<24h elapsed) and verify second lockout doubles to 30m
    memDb.users[0].locked_until = new Date(Date.now() - 1000);
    resetAllRateLimitStoresForTest();

    for (let i = 1; i <= 4; i += 1) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'cf-connecting-ip': `203.0.113.${i}` },
        payload: { email: 'trainer@fahrschule.de', password: 'AnotherWrong!2026' },
      });
      expect(r.statusCode).toBe(401);
    }
    const secondLock = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '203.0.113.99' },
      payload: { email: 'trainer@fahrschule.de', password: 'AnotherWrong!2026' },
    });
    expect(secondLock.statusCode).toBe(423);
    expect(Number(secondLock.headers['retry-after'])).toBe(1800); // 30 minutes

    // Once expired, valid login resets failed_login_attempts to 0
    memDb.users[0].locked_until = new Date(Date.now() - 1000);
    resetAllRateLimitStoresForTest();
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '203.0.113.100' },
      payload: { email: 'trainer@fahrschule.de', password: validPass },
    });
    expect(okRes.statusCode).toBe(200);
    expect(memDb.users[0].failed_login_attempts).toBe(0);
    await app.close();
  });

  it('AC2: blocks >10 auth requests per minute from same trusted CF-Connecting-IP with 429 & Retry-After', async () => {
    const app = await createApp();
    for (let i = 1; i <= 10; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'cf-connecting-ip': '192.0.2.44' },
        payload: { email: `flood${i}@example.de`, password: 'WrongPassword!123' },
      });
      expect(res.statusCode).toBe(401);
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '192.0.2.44' },
      payload: { email: 'flood11@example.de', password: 'WrongPassword!123' },
    });
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.json()).toMatchObject({ error: 'RATE_LIMITED' });
    await app.close();
  });

  it('AC3: returns identical 401 INVALID_CREDENTIALS and executes Argon2id for unknown vs existing emails', async () => {
    const app = await createApp();
    memDb.users.push({
      id: randomUUID(),
      email: 'real@fahrschule.de',
      password_hash: await hashPassword(validPass),
      role: 'instructor',
      full_name: 'Real User',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: new Date(),
    });

    const realFail = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.10' },
      payload: { email: 'real@fahrschule.de', password: 'WrongPassword!2026' },
    });
    const unknownFail = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.11' },
      payload: { email: 'does-not-exist@fahrschule.de', password: 'WrongPassword!2026' },
    });

    expect(realFail.statusCode).toBe(401);
    expect(unknownFail.statusCode).toBe(401);
    expect(unknownFail.json()).toEqual(realFail.json());

    // Unknown emails also lock out on 5th failure so lockout cannot enumerate accounts
    for (let i = 2; i <= 5; i += 1) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'cf-connecting-ip': `198.51.100.${20 + i}` },
        payload: { email: 'does-not-exist@fahrschule.de', password: 'WrongPassword!2026' },
      });
      if (i < 5) expect(r.statusCode).toBe(401);
      else expect(r.statusCode).toBe(423);
    }

    await app.close();
  });

  it('AC4: rotates 14-day refresh tokens and revokes the entire session family on token replay', async () => {
    const app = await createApp();
    memDb.users.push({
      id: randomUUID(),
      email: 'session@fahrschule.de',
      password_hash: await hashPassword(validPass),
      role: 'instructor',
      full_name: 'Session User',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: new Date(),
    });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '192.0.2.80' },
      payload: { email: 'session@fahrschule.de', password: validPass },
    });
    expect(loginRes.statusCode).toBe(200);
    const loginBody = loginRes.json();
    expect(loginBody.expiresIn).toBe(900);
    const claims = verifyJwt(loginBody.accessToken);
    expect(claims).not.toBeNull();
    expect((claims?.exp ?? 0) - (claims?.iat ?? 0)).toBe(900);

    const refresh1 = loginBody.refreshToken as string;
    expect(refresh1.length).toBeGreaterThanOrEqual(32);

    // Rotate once -> refresh2 valid, refresh1 revoked
    const rotRes = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { 'cf-connecting-ip': '192.0.2.80' },
      payload: { refreshToken: refresh1 },
    });
    expect(rotRes.statusCode).toBe(200);
    const refresh2 = rotRes.json().refreshToken as string;
    expect(refresh2).not.toBe(refresh1);

    // Replay revoked refresh1 -> triggers REFRESH_TOKEN_REUSED & revokes refresh2!
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { 'cf-connecting-ip': '192.0.2.80' },
      payload: { refreshToken: refresh1 },
    });
    expect(replayRes.statusCode).toBe(401);
    expect(replayRes.json()).toMatchObject({ error: 'REFRESH_TOKEN_REUSED' });

    // Even the previously unused refresh2 is now invalidated!
    const followUp = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { 'cf-connecting-ip': '192.0.2.80' },
      payload: { refreshToken: refresh2 },
    });
    expect(followUp.statusCode).toBe(401);
    expect(followUp.json()).toMatchObject({ error: 'REFRESH_TOKEN_REUSED' });

    await app.close();
  });

  it('AC5 + extras: maintains clean audit logs, upgrades scrypt -> Argon2id, enforces Helmet/CORS, invites, and Turnstile', async () => {
    const capturedLogs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      capturedLogs.push(args.map((a) => String(a)).join(' '));
    });

    const app = await createApp();

    // CORS & Security headers check
    const allowedHealth = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://instructorroutepilot.vs-net.uk' },
    });
    expect(allowedHealth.statusCode).toBe(200);
    expect(allowedHealth.headers['access-control-allow-origin']).toBe(
      'https://instructorroutepilot.vs-net.uk',
    );
    expect(allowedHealth.headers['x-content-type-options']).toBe('nosniff');
    expect(allowedHealth.headers['x-frame-options']).toBe('DENY');
    expect(allowedHealth.headers['referrer-policy']).toBe('no-referrer');
    expect(allowedHealth.headers['strict-transport-security']).toContain('max-age=31536000');

    const landingCorsHealth = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://fahrschulen-routepilot.vs-net.uk' },
    });
    expect(landingCorsHealth.statusCode).toBe(200);
    expect(landingCorsHealth.headers['access-control-allow-origin']).toBe(
      'https://fahrschulen-routepilot.vs-net.uk',
    );

    const evilCors = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://evil-attacker.example' },
    });
    expect(evilCors.statusCode).toBe(403);
    expect(evilCors.headers['access-control-allow-origin']).toBeUndefined();

    // Legacy scrypt account upgrades cleanly to Argon2id on successful login
    const salt = randomBytes(16).toString('hex');
    const scryptSecret = 'AltLegacyPass!2026';
    const legacyHash = `scrypt:${salt}:${scryptSync(scryptSecret, salt, 64).toString('hex')}`;
    const instructorId = randomUUID();
    memDb.users.push({
      id: instructorId,
      email: 'legacy@fahrschule.de',
      password_hash: legacyHash,
      role: 'instructor',
      full_name: 'Legacy User',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: null,
    });

    const upgradeLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '192.0.2.90' },
      payload: { email: 'legacy@fahrschule.de', password: scryptSecret },
    });
    expect(upgradeLogin.statusCode).toBe(200);
    expect(memDb.users[0].password_hash?.startsWith('$argon2id$')).toBe(true);

    // One-time student invite flow
    const studentId = randomUUID();
    memDb.users.push({
      id: studentId,
      email: null,
      password_hash: null,
      role: 'student',
      full_name: 'Lena Schülerin',
      instructor_id: instructorId,
      license_class: 'B197',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: null,
    });

    const instJwt = signJwt({ sub: instructorId, role: 'instructor', instructorId: null });
    const createInvite = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${studentId}/invite`,
      headers: { authorization: `Bearer ${instJwt}`, 'cf-connecting-ip': '192.0.2.90' },
    });
    expect(createInvite.statusCode).toBe(201);
    const inviteToken = createInvite.json().inviteToken as string;

    const inspectInvite = await app.inject({
      method: 'GET',
      url: `/api/auth/invite/${encodeURIComponent(inviteToken)}`,
      headers: { 'cf-connecting-ip': '192.0.2.91' },
    });
    expect(inspectInvite.statusCode).toBe(200);
    expect(inspectInvite.json().studentName).toBe('Lena Schülerin');

    const studentPass = 'NeuSicherPass!2026';
    const acceptInvite = await app.inject({
      method: 'POST',
      url: '/api/auth/invite/accept',
      headers: { 'cf-connecting-ip': '192.0.2.91' },
      payload: {
        token: inviteToken,
        email: 'lena.schuelerin@example.de',
        password: studentPass,
        acceptStudentNotice: true,
      },
    });
    expect(acceptInvite.statusCode).toBe(200);
    expect(acceptInvite.json().user.role).toBe('student');
    expect(acceptInvite.json().refreshToken).toBeTruthy();

    // Replay of one-time invite fails
    const replayInvite = await app.inject({
      method: 'POST',
      url: '/api/auth/invite/accept',
      headers: { 'cf-connecting-ip': '192.0.2.92' },
      payload: {
        token: inviteToken,
        email: 'lena.schuelerin@example.de',
        password: 'AnotherPassword!2026',
        acceptStudentNotice: true,
      },
    });
    expect(replayInvite.statusCode).toBe(400);
    expect(replayInvite.json()).toMatchObject({ error: 'INVITE_INVALID' });

    // Optional Turnstile adaptive challenge on 3rd failure
    process.env.TURNSTILE_SITE_KEY = '0x4AAAAAAATESTSITEKEY';
    process.env.TURNSTILE_SECRET_KEY = '0x4AAAAAAATESTSECRET';
    setTurnstileVerifierForTest(async (tok) => tok === 'valid-turnstile-token');

    for (let i = 1; i <= 2; i += 1) {
      const f = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'cf-connecting-ip': '192.0.2.93' },
        payload: { email: 'lena.schuelerin@example.de', password: 'WrongPassword!111' },
      });
      expect(f.statusCode).toBe(401);
      expect(f.json().require_captcha).toBeUndefined();
    }
    const f3 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '192.0.2.93' },
      payload: { email: 'lena.schuelerin@example.de', password: 'WrongPassword!222' },
    });
    expect(f3.statusCode).toBe(401);
    expect(f3.json().require_captcha).toBe(true);

    const noCaptchaAttempt = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '192.0.2.93' },
      payload: { email: 'lena.schuelerin@example.de', password: studentPass },
    });
    expect(noCaptchaAttempt.statusCode).toBe(403);
    expect(noCaptchaAttempt.json()).toMatchObject({
      error: 'CAPTCHA_REQUIRED',
      require_captcha: true,
    });

    const withCaptchaOk = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '192.0.2.93' },
      payload: {
        email: 'lena.schuelerin@example.de',
        password: studentPass,
        turnstile_token: 'valid-turnstile-token',
      },
    });
    expect(withCaptchaOk.statusCode).toBe(200);

    // Log hygiene check (AC5): zero plaintext passwords, raw tokens, emails, or keys in logs
    const joinedLogs = capturedLogs.join('\n');
    expect(joinedLogs).toContain('[audit]');
    expect(joinedLogs).not.toContain(scryptSecret);
    expect(joinedLogs).not.toContain(studentPass);
    expect(joinedLogs).not.toContain(inviteToken);
    expect(joinedLogs).not.toContain(upgradeLogin.json().refreshToken);
    expect(joinedLogs).not.toContain(upgradeLogin.json().accessToken);
    expect(joinedLogs).not.toContain(acceptInvite.json().refreshToken);
    expect(joinedLogs).not.toContain('sk-or-v1-');
    expect(joinedLogs).not.toContain('lena.schuelerin@example.de');
    expect(joinedLogs).not.toContain('legacy@fahrschule.de');
    expect(joinedLogs).not.toContain('192.0.2.90'); // last octet must be masked (.0)
    expect(joinedLogs).toContain('192.0.2.0');

    await app.close();
  });

  it('prunes active rate-limit and lockout entries without infinite loop when snapshot-iterating BoundedMap', () => {
    const now = Date.now();
    checkAuthIpRateLimit('203.0.113.10', 'auth', now);
    checkAuthIpRateLimit('203.0.113.11', 'refresh', now - 10_000);
    recordIpLoginFailure('203.0.113.10', now);
    recordEmailFailure('active-fail@example.de', now);

    // Must complete synchronously without hanging or throwing when entries stay fresh
    pruneRateLimitStores(now + 5 * 60 * 1000);
    // Expired prune after 2 hours must evict stale entries cleanly
    pruneRateLimitStores(now + 2 * 60 * 60 * 1000);
  });
});
