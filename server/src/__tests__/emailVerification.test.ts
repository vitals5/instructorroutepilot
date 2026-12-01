import { randomUUID } from 'node:crypto';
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
  email_verified_at: Date | null;
  admin_approved: boolean;
  failed_login_attempts: number;
  last_failed_login_at: Date | null;
  locked_until: Date | null;
  lockout_count_24h: number;
  last_lockout_at: Date | null;
  password_updated_at: Date | null;
  created_at: Date;
}

interface DbVerificationRow {
  id: string;
  user_id: string;
  token_hash: string;
  code_hash: string | null;
  attempts: number;
  expires_at: Date;
  used_at: Date | null;
  created_at: Date;
}

interface DbSmtpRow {
  id: number;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_secure: 'starttls' | 'tls' | 'none';
  smtp_user: string | null;
  smtp_password_encrypted: string | null;
  smtp_from_name: string | null;
  smtp_from_email: string | null;
  verification_ttl_minutes: number;
  block_disposable_emails: boolean;
  allowed_email_domains: string;
  require_admin_approval: boolean;
  updated_at: Date;
  updated_by: string | null;
}

interface DbRefreshRow {
  id: string;
  user_id: string;
  family_id: string;
  token_hash: string;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by_id: string | null;
}

const memDb = {
  users: [] as DbUserRow[],
  emailVerifications: [] as DbVerificationRow[],
  smtpSettings: null as DbSmtpRow | null,
  refreshTokens: [] as DbRefreshRow[],
  auditLogs: [] as Array<{ eventType: string; emailHash: string | null; details: unknown }>,
};

function defaultSmtpRow(): DbSmtpRow {
  return {
    id: 1,
    smtp_host: null,
    smtp_port: null,
    smtp_secure: 'starttls',
    smtp_user: null,
    smtp_password_encrypted: null,
    smtp_from_name: null,
    smtp_from_email: null,
    verification_ttl_minutes: 60,
    block_disposable_emails: true,
    allowed_email_domains: '',
    require_admin_approval: false,
    updated_at: new Date(),
    updated_by: null,
  };
}

function runMockQuery(sqlRaw: string, params: unknown[] = []): {
  rows: Record<string, unknown>[];
  rowCount: number;
} {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  // SMTP Settings
  if (sql.includes('FROM smtp_settings WHERE id = 1')) {
    return {
      rows: memDb.smtpSettings ? [{ ...memDb.smtpSettings }] : [],
      rowCount: memDb.smtpSettings ? 1 : 0,
    };
  }

  if (sql.startsWith('INSERT INTO smtp_settings')) {
    memDb.smtpSettings = {
      id: 1,
      smtp_host: (params[0] as string | null) ?? null,
      smtp_port: (params[1] as number | null) ?? null,
      smtp_secure: (params[2] as 'starttls' | 'tls' | 'none') ?? 'starttls',
      smtp_user: (params[3] as string | null) ?? null,
      smtp_password_encrypted: (params[4] as string | null) ?? null,
      smtp_from_name: (params[5] as string | null) ?? null,
      smtp_from_email: (params[6] as string | null) ?? null,
      verification_ttl_minutes: Number(params[7] ?? 60),
      block_disposable_emails: Boolean(params[8]),
      allowed_email_domains: String(params[9] ?? ''),
      require_admin_approval: Boolean(params[10]),
      updated_at: new Date(),
      updated_by: (params[11] as string | null) ?? null,
    };
    return { rows: [{ ...memDb.smtpSettings }], rowCount: 1 };
  }

  // Users
  if (sql.startsWith('SELECT id, role, full_name, is_active, COALESCE(email_verified, TRUE) AS email_verified FROM users WHERE LOWER(email) = $1')) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter((u) => u.email?.toLowerCase() === email);
    return { rows: hits.map((u) => ({ ...u })), rowCount: hits.length };
  }

  if (
    sql.startsWith('INSERT INTO users ( email, password_hash, role, full_name, school_id, is_active, password_updated_at, email_verified, admin_approved') ||
    sql.startsWith('INSERT INTO users ( email, password_hash, role, full_name, is_active, password_updated_at, email_verified, admin_approved')
  ) {
    const hasSchoolId = sql.includes('school_id');
    const u: DbUserRow = {
      id: randomUUID(),
      email: String(params[0]),
      password_hash: String(params[1]),
      role: hasSchoolId ? ('school_admin' as DbUserRow['role']) : 'instructor',
      full_name: String(params[2]),
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: false,
      email_verified_at: null,
      admin_approved: Boolean(hasSchoolId ? params[4] : params[3]),
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: new Date(),
      created_at: new Date(),
    };
    memDb.users.push(u);
    return { rows: [{ ...u }], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM users WHERE id = $1 AND email_verified = FALSE')) {
    const id = String(params[0]);
    const before = memDb.users.length;
    memDb.users = memDb.users.filter((u) => !(u.id === id && !u.email_verified));
    return { rows: [], rowCount: before - memDb.users.length };
  }

  if (sql.startsWith("DELETE FROM users WHERE role = 'instructor' AND email_verified = FALSE AND created_at < NOW()")) {
    const hours = Number(params[0]);
    const cutoff = Date.now() - hours * 3_600_000;
    const removed: Array<{ id: string }> = [];
    memDb.users = memDb.users.filter((u) => {
      if (u.role === 'instructor' && !u.email_verified && u.created_at.getTime() < cutoff) {
        removed.push({ id: u.id });
        return false;
      }
      return true;
    });
    const removedIds = new Set(removed.map((r) => r.id));
    memDb.emailVerifications = memDb.emailVerifications.filter((ev) => !removedIds.has(ev.user_id));
    return { rows: removed, rowCount: removed.length };
  }

  if (sql.startsWith('SELECT id, email, password_hash, role, full_name, instructor_id, license_class, is_active')) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter((u) => u.email?.toLowerCase() === email);
    return { rows: hits.map((u) => ({ ...u })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT id, email, is_active, COALESCE(email_verified, TRUE) AS email_verified')) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter(
      (u) =>
        u.email?.toLowerCase() === email &&
        (u.role === 'instructor' || (u.role as string) === 'school_admin'),
    );
    return { rows: hits.map((u) => ({ ...u })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const id = String(params[0]);
    const hits = memDb.users.filter((u) => u.id === id);
    return { rows: hits.map((u) => ({ ...u })), rowCount: hits.length };
  }

  if (sql.startsWith('UPDATE users SET email_verified = TRUE')) {
    const id = String(params[0]);
    const u = memDb.users.find((x) => x.id === id);
    if (!u) return { rows: [], rowCount: 0 };
    u.email_verified = true;
    if (!u.email_verified_at) u.email_verified_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET failed_login_attempts = 0')) {
    const id = String(params[0]);
    const u = memDb.users.find((x) => x.id === id);
    if (u) {
      u.failed_login_attempts = 0;
      u.last_failed_login_at = null;
      u.locked_until = null;
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET failed_login_attempts = $1')) {
    const id = String(params[5]);
    const u = memDb.users.find((x) => x.id === id);
    if (u) {
      u.failed_login_attempts = Number(params[0]);
      u.locked_until = params[2] ? new Date(String(params[2])) : null;
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, email, full_name FROM users WHERE id = $1')) {
    const id = String(params[0]);
    const hits = memDb.users.filter((u) => u.id === id);
    return { rows: hits.map((u) => ({ id: u.id, email: u.email, full_name: u.full_name })), rowCount: hits.length };
  }

  if (sql.startsWith('UPDATE users SET ') && sql.includes('WHERE id = $')) {
    const id = String(params[params.length - 1]);
    const u = memDb.users.find((x) => x.id === id);
    if (!u) return { rows: [], rowCount: 0 };
    if (sql.includes('admin_approved = $1')) {
      u.admin_approved = Boolean(params[0]);
    }
    if (sql.includes('email_verified = $1')) {
      u.email_verified = Boolean(params[0]);
    }
    return { rows: [], rowCount: 1 };
  }

  // Email verifications
  if (sql.startsWith('UPDATE email_verifications SET used_at = COALESCE(used_at, NOW()) WHERE user_id = $1 AND used_at IS NULL')) {
    const uid = String(params[0]);
    for (const ev of memDb.emailVerifications) {
      if (ev.user_id === uid && ev.used_at === null) {
        ev.used_at = new Date();
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO email_verifications')) {
    memDb.emailVerifications.push({
      id: randomUUID(),
      user_id: String(params[0]),
      token_hash: String(params[1]),
      code_hash: params[2] ? String(params[2]) : null,
      attempts: 0,
      expires_at: new Date(String(params[3])),
      used_at: null,
      created_at: new Date(),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT ev.id AS verification_id, ev.user_id')) {
    const hash = String(params[0]);
    const ev = memDb.emailVerifications.find((x) => x.token_hash === hash);
    if (!ev) return { rows: [], rowCount: 0 };
    const u = memDb.users.find((x) => x.id === ev.user_id);
    if (!u) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          verification_id: ev.id,
          user_id: ev.user_id,
          expires_at: ev.expires_at,
          used_at: ev.used_at,
          attempts: ev.attempts,
          email: u.email,
          is_active: u.is_active,
          admin_approved: u.admin_approved,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT id, code_hash, attempts, expires_at, used_at FROM email_verifications WHERE user_id = $1 AND used_at IS NULL')) {
    const uid = String(params[0]);
    const open = memDb.emailVerifications
      .filter((x) => x.user_id === uid && x.used_at === null)
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
    return {
      rows: open.slice(0, 1).map((x) => ({ ...x })),
      rowCount: Math.min(1, open.length),
    };
  }

  if (sql.startsWith('UPDATE email_verifications SET attempts = $1, used_at = NOW() WHERE id = $2')) {
    const ev = memDb.emailVerifications.find((x) => x.id === String(params[1]));
    if (ev) {
      ev.attempts = Number(params[0]);
      ev.used_at = new Date();
    }
    return { rows: [], rowCount: ev ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE email_verifications SET attempts = $1 WHERE id = $2')) {
    const ev = memDb.emailVerifications.find((x) => x.id === String(params[1]));
    if (ev) ev.attempts = Number(params[0]);
    return { rows: [], rowCount: ev ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE email_verifications SET used_at = NOW() WHERE id = $1')) {
    const ev = memDb.emailVerifications.find((x) => x.id === String(params[0]));
    if (ev) ev.used_at = new Date();
    return { rows: [], rowCount: ev ? 1 : 0 };
  }

  if (sql.startsWith('DELETE FROM email_verifications WHERE expires_at')) {
    return { rows: [], rowCount: 0 };
  }

  // Refresh & seed & audit
  if (sql.startsWith('INSERT INTO refresh_tokens')) {
    memDb.refreshTokens.push({
      id: randomUUID(),
      user_id: String(params[0]),
      family_id: String(params[1]),
      token_hash: String(params[2]),
      expires_at: new Date(String(params[3])),
      revoked_at: null,
      replaced_by_id: null,
    });
    return { rows: [{ id: memDb.refreshTokens[memDb.refreshTokens.length - 1].id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE refresh_tokens SET revoked_at')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditLogs.push({
      eventType: String(params[0]),
      emailHash: params[2] ? String(params[2]) : null,
      details: JSON.parse(String(params[4] ?? '{}')),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO driving_schools')) {
    return { rows: [{ id: randomUUID() }], rowCount: 1 };
  }

  if (sql.startsWith("DELETE FROM users WHERE role IN ('instructor', 'school_admin') AND email_verified = FALSE")) {
    const hours = Number(params[0]);
    const cutoff = Date.now() - hours * 3_600_000;
    const removed: Array<{ id: string }> = [];
    memDb.users = memDb.users.filter((u) => {
      const hit =
        (u.role === 'instructor' || (u.role as string) === 'school_admin') &&
        !u.email_verified &&
        u.created_at.getTime() < cutoff;
      if (hit) removed.push({ id: u.id });
      return !hit;
    });
    return { rows: removed, rowCount: removed.length };
  }

  if (
    sql.startsWith('SELECT id, email, is_active, COALESCE(email_verified, TRUE) AS email_verified') &&
    sql.includes('WHERE LOWER(email) = $1')
  ) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter(
      (u) =>
        u.email?.toLowerCase() === email &&
        (u.role === 'instructor' || (u.role as string) === 'school_admin'),
    );
    return { rows: hits.map((u) => ({ ...u })), rowCount: hits.length };
  }

  if (
    sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE instructor_id = $1') ||
    sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE school_id = $1')
  ) {
    return { rows: [{ count: '0' }], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT value_text, updated_at FROM system_settings WHERE key = $1') ||
    sql.startsWith('SELECT doc_type, version, content_markdown, updated_at FROM legal_documents') ||
    sql.startsWith('SELECT name FROM driving_schools WHERE id = $1') ||
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO user_consents')) {
    return { rows: [], rowCount: 1 };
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
import { hashPassword, signJwt } from '../services/crypto.js';
import { type OutgoingEmailPayload, setMailSenderForTest } from '../services/mailer.js';
import { resetAllRateLimitStoresForTest } from '../services/rateLimit.js';
import { cleanupExpiredUnverifiedAccounts } from '../services/unverifiedCleanup.js';

describe('Instructor Registration Hardening, Email Verification & Admin SMTP', () => {
  const validPass = 'SicheresKonto!2026';
  const adminId = randomUUID();
  const sentEmails: Array<{ payload: OutgoingEmailPayload; host: string; password: string }> = [];

  function seedAdminUser(): void {
    memDb.users.push({
      id: adminId,
      email: 'admin@instructorroutepilot.de',
      password_hash: 'unused',
      role: 'admin',
      full_name: 'System-Administrator',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      email_verified_at: new Date(),
      admin_approved: true,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: new Date(),
      created_at: new Date(),
    });
  }

  beforeEach(() => {
    memDb.users = [];
    memDb.emailVerifications = [];
    memDb.smtpSettings = defaultSmtpRow();
    memDb.refreshTokens = [];
    memDb.auditLogs = [];
    sentEmails.length = 0;
    resetAllRateLimitStoresForTest();
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASSWORD;
    delete process.env.SMTP_FROM_EMAIL;

    seedAdminUser();
    setMailSenderForTest((payload, cfg) => {
      sentEmails.push({ payload, host: cfg.host, password: cfg.password });
    });
  });

  afterEach(() => {
    setMailSenderForTest(null);
    vi.restoreAllMocks();
  });

  it('AC1: saves SMTP settings encrypted in PostgreSQL, masks secret on read, supports env fallback & test-email diagnostics', async () => {
    const app = await createApp();
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });

    // Env fallback when DB smtp_host is empty
    process.env.SMTP_HOST = 'smtp.env-fallback.example';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_FROM_EMAIL = 'noreply@env-fallback.example';

    const envRes = await app.inject({
      method: 'GET',
      url: '/api/admin/smtp',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(envRes.statusCode).toBe(200);
    expect(envRes.json()).toMatchObject({
      source: 'env',
      configured: true,
      host: 'smtp.env-fallback.example',
    });

    // Save DB SMTP config with secret password
    const smtpSecret = 'SuperGeheimesSmtpPasswort!99';
    const saveRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/smtp',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        host: 'smtp.strato.de',
        port: 465,
        secure: 'tls',
        user: 'noreply@vs-net.uk',
        password: smtpSecret,
        fromName: 'Fahrschulen RoutePilot',
        fromEmail: 'noreply@vs-net.uk',
        verificationTtlMinutes: 60,
        blockDisposableEmails: true,
      },
    });
    expect(saveRes.statusCode).toBe(200);
    expect(saveRes.json()).toMatchObject({
      source: 'database',
      configured: true,
      host: 'smtp.strato.de',
      port: 465,
      secure: 'tls',
      hasPassword: true,
      passwordMasked: '••••••••••••',
    });
    expect(JSON.stringify(saveRes.json())).not.toContain(smtpSecret);
    expect(memDb.smtpSettings?.smtp_password_encrypted).toMatch(/^enc:v1:/);
    expect(memDb.smtpSettings?.smtp_password_encrypted).not.toContain(smtpSecret);

    // Updating another field preserves stored encrypted password
    const updateTtlRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/smtp',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { verificationTtlMinutes: 120 },
    });
    expect(updateTtlRes.statusCode).toBe(200);
    expect(updateTtlRes.json().hasPassword).toBe(true);

    // Send test email cleanly
    const testOkRes = await app.inject({
      method: 'POST',
      url: '/api/admin/smtp/test',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { toEmail: 'check@vs-net.uk' },
    });
    expect(testOkRes.statusCode).toBe(200);
    expect(testOkRes.json().ok).toBe(true);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].payload.kind).toBe('admin_test');
    expect(sentEmails[0].password).toBe(smtpSecret);

    // Test email error translation (EAUTH -> user-friendly German message)
    setMailSenderForTest(() => {
      const err = new Error('Invalid login: 535 Authentication failed') as Error & {
        code?: string;
        responseCode?: number;
      };
      err.code = 'EAUTH';
      err.responseCode = 535;
      throw err;
    });
    const testFailRes = await app.inject({
      method: 'POST',
      url: '/api/admin/smtp/test',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { toEmail: 'check@vs-net.uk' },
    });
    expect(testFailRes.statusCode).toBe(200);
    expect(testFailRes.json()).toMatchObject({
      ok: false,
      errorCode: 'SMTP_AUTH_FAILED',
    });

    await app.close();
  });

  it('AC2: blocks login (403 EMAIL_NOT_VERIFIED) and never returns session tokens before email confirmation', async () => {
    memDb.smtpSettings = {
      ...defaultSmtpRow(),
      smtp_host: 'smtp.strato.de',
      smtp_port: 587,
      smtp_secure: 'starttls',
      smtp_from_name: 'Fahrschulen RoutePilot',
      smtp_from_email: 'noreply@vs-net.uk',
    };

    const app = await createApp();

    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.10' },
      payload: {
        full_name: 'Max Mustermann',
        email: 'Max.Mustermann@Fahrschule.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    expect(regRes.statusCode).toBe(202);
    const regBody = regRes.json();
    expect(regBody.requiresVerification).toBe(true);
    expect(regBody.accessToken).toBeUndefined();
    expect(regBody.token).toBeUndefined();
    expect(regBody.refreshToken).toBeUndefined();

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].payload.meta?.verificationUrl).toContain('#/verify-email?token=');
    expect(sentEmails[0].payload.meta?.verificationCode).toMatch(/^\d{6}$/);

    // Correct password before verification -> 403 EMAIL_NOT_VERIFIED
    const loginUnverified = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.10' },
      payload: { email: 'max.mustermann@fahrschule.de', password: validPass },
    });
    expect(loginUnverified.statusCode).toBe(403);
    expect(loginUnverified.json()).toMatchObject({ error: 'EMAIL_NOT_VERIFIED' });
    expect(loginUnverified.json().accessToken).toBeUndefined();

    // Wrong password on unverified account still returns generic 401 INVALID_CREDENTIALS
    const loginWrongPass = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.11' },
      payload: { email: 'max.mustermann@fahrschule.de', password: 'WrongPassword!2026' },
    });
    expect(loginWrongPass.statusCode).toBe(401);
    expect(loginWrongPass.json()).toMatchObject({ error: 'INVALID_CREDENTIALS' });

    await app.close();
  });

  it('AC3: verifies link token once, rejects expired/reused tokens, invalidates 6-digit code after 5 failed attempts, and enforces resend cooldown', async () => {
    memDb.smtpSettings = {
      ...defaultSmtpRow(),
      smtp_host: 'smtp.strato.de',
      smtp_port: 587,
      smtp_secure: 'starttls',
      smtp_from_email: 'noreply@vs-net.uk',
    };

    const app = await createApp();

    // 1) Token flow: single use + login works afterwards
    await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.20' },
      payload: {
        fullName: 'Erika Muster',
        email: 'erika@fahrschule.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    const rawToken1 = sentEmails[0].payload.meta!.verificationToken!;

    // Stored in DB exclusively as SHA-256 hash
    expect(memDb.emailVerifications[0].token_hash).not.toBe(rawToken1);
    expect(memDb.emailVerifications[0].code_hash).not.toBe(
      sentEmails[0].payload.meta!.verificationCode,
    );

    const verifyOk = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: { 'cf-connecting-ip': '198.51.100.20' },
      payload: { token: rawToken1 },
    });
    expect(verifyOk.statusCode).toBe(200);
    expect(verifyOk.json().verified).toBe(true);

    // Replay same token fails
    const replayToken = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: { 'cf-connecting-ip': '198.51.100.20' },
      payload: { token: rawToken1 },
    });
    expect(replayToken.statusCode).toBe(400);

    // Login succeeds now
    const loginOk = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.20' },
      payload: { email: 'erika@fahrschule.de', password: validPass },
    });
    expect(loginOk.statusCode).toBe(200);
    expect(loginOk.json().accessToken).toBeTruthy();

    // 2) Code flow: 5 wrong attempts invalidate code permanently; resend creates new one & enforces cooldown
    await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.21' },
      payload: {
        fullName: 'Karl Code',
        email: 'karl@fahrschule.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    const oldTokenKarl = sentEmails[1].payload.meta!.verificationToken!;
    const firstCodeKarl = sentEmails[1].payload.meta!.verificationCode!;

    for (let i = 1; i <= 4; i += 1) {
      const bad = await app.inject({
        method: 'POST',
        url: '/api/auth/verify-email',
        headers: { 'cf-connecting-ip': `198.51.100.${30 + i}` },
        payload: { email: 'karl@fahrschule.de', code: '000000' === firstCodeKarl ? '999999' : '000000' },
      });
      expect(bad.statusCode).toBe(400);
      expect(bad.json().error).toBe('VERIFICATION_CODE_INVALID');
    }
    const bad5 = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: { 'cf-connecting-ip': '198.51.100.39' },
      payload: { email: 'karl@fahrschule.de', code: '000000' === firstCodeKarl ? '999999' : '000000' },
    });
    expect(bad5.statusCode).toBe(400);
    expect(bad5.json().error).toBe('VERIFICATION_CODE_LOCKED');

    // Now even the previously correct code fails!
    const validAfter5 = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: { 'cf-connecting-ip': '198.51.100.40' },
      payload: { email: 'karl@fahrschule.de', code: firstCodeKarl },
    });
    expect(validAfter5.statusCode).toBe(400);

    // Resend generates new code/token and invalidates old token
    const resend1 = await app.inject({
      method: 'POST',
      url: '/api/auth/resend-verification',
      headers: { 'cf-connecting-ip': '198.51.100.41' },
      payload: { email: 'karl@fahrschule.de' },
    });
    expect(resend1.statusCode).toBe(202);
    expect(sentEmails).toHaveLength(3);
    const secondCodeKarl = sentEmails[2].payload.meta!.verificationCode!;

    // Immediate second resend is rate-limited by 60s cooldown
    const resendTooFast = await app.inject({
      method: 'POST',
      url: '/api/auth/resend-verification',
      headers: { 'cf-connecting-ip': '198.51.100.42' },
      payload: { email: 'karl@fahrschule.de' },
    });
    expect(resendTooFast.statusCode).toBe(429);
    expect(Number(resendTooFast.headers['retry-after'])).toBeGreaterThan(0);

    // Old token invalidated
    const oldTokCheck = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: { 'cf-connecting-ip': '198.51.100.43' },
      payload: { token: oldTokenKarl },
    });
    expect(oldTokCheck.statusCode).toBe(400);

    // New 6-digit code verifies cleanly
    const codeOk = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: { 'cf-connecting-ip': '198.51.100.44' },
      payload: { email: 'karl@fahrschule.de', code: secondCodeKarl },
    });
    expect(codeOk.statusCode).toBe(200);
    expect(codeOk.json().verified).toBe(true);

    // Expired verification rejected
    await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.45' },
      payload: {
        fullName: 'Abgelaufen Tester',
        email: 'expired@fahrschule.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    const expToken = sentEmails[3].payload.meta!.verificationToken!;
    const expRow = memDb.emailVerifications[memDb.emailVerifications.length - 1];
    expRow.expires_at = new Date(Date.now() - 10_000);

    const expVerify = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: { 'cf-connecting-ip': '198.51.100.45' },
      payload: { token: expToken },
    });
    expect(expVerify.statusCode).toBe(400);

    await app.close();
  });

  it('AC4: prevents account enumeration, enforces IP limits (3/h), blocks disposable emails & honors domain whitelist', async () => {
    memDb.smtpSettings = {
      ...defaultSmtpRow(),
      smtp_host: 'smtp.strato.de',
      smtp_port: 587,
      smtp_secure: 'starttls',
      smtp_from_email: 'noreply@vs-net.uk',
      block_disposable_emails: true,
    };

    const app = await createApp();

    // Disposable email rejected
    const dispRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.60' },
      payload: {
        fullName: 'Bot Trash',
        email: 'bot@mailinator.com',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    expect(dispRes.statusCode).toBe(400);
    expect(dispRes.json()).toMatchObject({ error: 'DISPOSABLE_EMAIL_NOT_ALLOWED' });

    // Verified existing instructor
    memDb.users.push({
      id: randomUUID(),
      email: 'existing@fahrschule-aktiv.de',
      password_hash: await hashPassword(validPass),
      role: 'instructor',
      full_name: 'Bereits Aktiv',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      email_verified_at: new Date(),
      admin_approved: true,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: new Date(),
      created_at: new Date(),
    });

    const dupReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.61' },
      payload: {
        fullName: 'Fake Attempt',
        email: 'existing@fahrschule-aktiv.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    const freshReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.62' },
      payload: {
        fullName: 'Neu Lehrer',
        email: 'neu@fahrschule-aktiv.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });

    // Identical 202 response hides whether account existed
    expect(dupReg.statusCode).toBe(202);
    expect(freshReg.statusCode).toBe(202);
    expect(dupReg.json()).toEqual(freshReg.json());
    expect(sentEmails[0].payload.kind).toBe('duplicate_notice');
    expect(sentEmails[1].payload.kind).toBe('verification');

    // Domain whitelist check
    memDb.smtpSettings.allowed_email_domains = 'erlaubt-schule.de';
    const notWhitelisted = await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.63' },
      payload: {
        fullName: 'Fremd Domain',
        email: 'user@andere-domain.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    expect(notWhitelisted.statusCode).toBe(400);
    expect(notWhitelisted.json()).toMatchObject({ error: 'EMAIL_DOMAIN_NOT_ALLOWED' });

    // IP limit: max 3 registrations per hour from one IP -> 4th gets HTTP 429
    memDb.smtpSettings.allowed_email_domains = '';
    for (let i = 1; i <= 3; i += 1) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/auth/register-instructor',
        headers: { 'cf-connecting-ip': '203.0.113.77' },
        payload: {
          fullName: `Trainer ${i}`,
          email: `rate${i}@fahrschule-test.de`,
          password: validPass,
          acceptTermsAndPrivacy: true,
          acceptDpaAvv: true,
        },
      });
      expect(r.statusCode).toBe(202);
    }
    const r4 = await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '203.0.113.77' },
      payload: {
        fullName: 'Trainer 4',
        email: 'rate4@fahrschule-test.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    expect(r4.statusCode).toBe(429);
    expect(Number(r4.headers['retry-after'])).toBeGreaterThan(0);

    await app.close();
  });

  it('AC5 & log hygiene: cleans up unverified instructors older than 48h and never logs raw tokens/codes/emails', async () => {
    const capturedLogs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      capturedLogs.push(args.map((a) => String(a)).join(' '));
    });

    const staleUnverifiedId = randomUUID();
    const freshUnverifiedId = randomUUID();
    const oldVerifiedId = randomUUID();
    const oldStudentId = randomUUID();

    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

    memDb.users.push(
      {
        id: staleUnverifiedId,
        email: 'stale@bot.de',
        password_hash: 'h',
        role: 'instructor',
        full_name: 'Stale Bot',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: false,
        email_verified_at: null,
        admin_approved: true,
        failed_login_attempts: 0,
        last_failed_login_at: null,
        locked_until: null,
        lockout_count_24h: 0,
        last_lockout_at: null,
        password_updated_at: null,
        created_at: hoursAgo(49),
      },
      {
        id: freshUnverifiedId,
        email: 'fresh@fahrschule.de',
        password_hash: 'h',
        role: 'instructor',
        full_name: 'Fresh User',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: false,
        email_verified_at: null,
        admin_approved: true,
        failed_login_attempts: 0,
        last_failed_login_at: null,
        locked_until: null,
        lockout_count_24h: 0,
        last_lockout_at: null,
        password_updated_at: null,
        created_at: hoursAgo(10),
      },
      {
        id: oldVerifiedId,
        email: 'verified@fahrschule.de',
        password_hash: 'h',
        role: 'instructor',
        full_name: 'Old Verified',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        email_verified_at: hoursAgo(90),
        admin_approved: true,
        failed_login_attempts: 0,
        last_failed_login_at: null,
        locked_until: null,
        lockout_count_24h: 0,
        last_lockout_at: null,
        password_updated_at: null,
        created_at: hoursAgo(96),
      },
      {
        id: oldStudentId,
        email: null,
        password_hash: null,
        role: 'student',
        full_name: 'Student',
        instructor_id: oldVerifiedId,
        license_class: 'B',
        is_active: true,
        email_verified: false,
        email_verified_at: null,
        admin_approved: true,
        failed_login_attempts: 0,
        last_failed_login_at: null,
        locked_until: null,
        lockout_count_24h: 0,
        last_lockout_at: null,
        password_updated_at: null,
        created_at: hoursAgo(96),
      },
    );

    const cleanupRes = await cleanupExpiredUnverifiedAccounts(48);
    expect(cleanupRes.deletedAccounts).toBe(1);
    const remainingIds = new Set(memDb.users.map((u) => u.id));
    expect(remainingIds.has(staleUnverifiedId)).toBe(false);
    expect(remainingIds.has(freshUnverifiedId)).toBe(true);
    expect(remainingIds.has(oldVerifiedId)).toBe(true);
    expect(remainingIds.has(oldStudentId)).toBe(true);

    // Log hygiene check on registration + verification + SMTP update
    memDb.smtpSettings = {
      ...defaultSmtpRow(),
      smtp_host: 'smtp.strato.de',
      smtp_port: 587,
      smtp_secure: 'starttls',
      smtp_from_email: 'noreply@vs-net.uk',
    };
    const app = await createApp();
    await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.88' },
      payload: {
        fullName: 'Hygiene Trainer',
        email: 'hygiene@fahrschule.de',
        password: validPass,
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    const tok = sentEmails[0].payload.meta!.verificationToken!;
    const code = sentEmails[0].payload.meta!.verificationCode!;
    await app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: { 'cf-connecting-ip': '198.51.100.88' },
      payload: { email: 'hygiene@fahrschule.de', code },
    });

    const logDump = capturedLogs.join('\n');
    expect(logDump).toContain('REGISTER_PENDING_VERIFICATION');
    expect(logDump).toContain('EMAIL_VERIFIED');
    expect(logDump).not.toContain('hygiene@fahrschule.de');
    expect(logDump).not.toContain(tok);
    expect(logDump).not.toContain(code);
    expect(logDump).not.toContain(validPass);

    await app.close();
  });
});
