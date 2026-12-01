import { getPool } from '../db.js';
import { decryptSecret, encryptSecret } from './crypto.js';

export type SmtpSecureMode = 'starttls' | 'tls' | 'none';

export const DEFAULT_VERIFICATION_TTL_MINUTES = 60;
export const DEFAULT_SMTP_FROM_NAME = 'Fahrschulen RoutePilot';

export interface EffectiveSmtpConfig {
  source: 'database' | 'env' | 'none';
  configured: boolean;
  host: string;
  port: number;
  secure: SmtpSecureMode;
  user: string;
  password: string;
  hasPassword: boolean;
  fromName: string;
  fromEmail: string;
  verificationTtlMinutes: number;
  blockDisposableEmails: boolean;
  allowedEmailDomains: string;
  requireAdminApproval: boolean;
  updatedAt: string | null;
}

export interface MaskedSmtpSettings {
  source: 'database' | 'env' | 'none';
  configured: boolean;
  host: string;
  port: number;
  secure: SmtpSecureMode;
  user: string;
  hasPassword: boolean;
  passwordMasked: string;
  fromName: string;
  fromEmail: string;
  verificationTtlMinutes: number;
  blockDisposableEmails: boolean;
  allowedEmailDomains: string;
  requireAdminApproval: boolean;
  updatedAt: string | null;
}

export interface UpdateSmtpSettingsInput {
  host?: string;
  port?: number;
  secure?: SmtpSecureMode;
  user?: string;
  password?: string;
  clearPassword?: boolean;
  fromName?: string;
  fromEmail?: string;
  verificationTtlMinutes?: number;
  blockDisposableEmails?: boolean;
  allowedEmailDomains?: string;
  requireAdminApproval?: boolean;
}

interface SmtpSettingsRow {
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_secure: SmtpSecureMode;
  smtp_user: string | null;
  smtp_password_encrypted: string | null;
  smtp_from_name: string | null;
  smtp_from_email: string | null;
  verification_ttl_minutes: number;
  block_disposable_emails: boolean;
  allowed_email_domains: string;
  require_admin_approval: boolean;
  updated_at: Date | string;
}

function parseEnvSecureMode(raw: string | undefined): SmtpSecureMode {
  const val = (raw ?? '').trim().toLowerCase();
  if (val === 'tls' || val === 'ssl' || val === 'smtps' || val === 'true') {
    return 'tls';
  }
  if (val === 'none' || val === 'plain' || val === 'false') {
    return 'none';
  }
  return 'starttls';
}

function readEnvSmtpDefaults(): {
  host: string;
  port: number;
  secure: SmtpSecureMode;
  user: string;
  password: string;
  fromName: string;
  fromEmail: string;
  ttlMinutes: number;
} {
  const host = process.env.SMTP_HOST?.trim() || '';
  const secure = parseEnvSecureMode(process.env.SMTP_SECURE);
  const envPort = Number(process.env.SMTP_PORT);
  const port =
    Number.isFinite(envPort) && envPort >= 1 && envPort <= 65535
      ? Math.floor(envPort)
      : secure === 'tls'
        ? 465
        : 587;
  const user = process.env.SMTP_USER?.trim() || '';
  const password = process.env.SMTP_PASSWORD ?? '';
  const fromName = process.env.SMTP_FROM_NAME?.trim() || DEFAULT_SMTP_FROM_NAME;
  const fromEmail = process.env.SMTP_FROM_EMAIL?.trim() || user || 'noreply@vs-net.uk';
  const envTtl = Number(process.env.EMAIL_VERIFICATION_TTL_MINUTES);
  const ttlMinutes =
    Number.isFinite(envTtl) && envTtl >= 5 && envTtl <= 10080
      ? Math.floor(envTtl)
      : DEFAULT_VERIFICATION_TTL_MINUTES;

  return { host, port, secure, user, password, fromName, fromEmail, ttlMinutes };
}

export async function getEffectiveSmtpConfig(): Promise<EffectiveSmtpConfig> {
  const envDefaults = readEnvSmtpDefaults();
  const res = await getPool().query<SmtpSettingsRow>(
    `SELECT smtp_host, smtp_port, smtp_secure, smtp_user, smtp_password_encrypted,
            smtp_from_name, smtp_from_email, verification_ttl_minutes,
            block_disposable_emails, allowed_email_domains, require_admin_approval,
            updated_at
     FROM smtp_settings
     WHERE id = 1`,
  );

  const row = res.rows[0];
  const dbHost = row?.smtp_host?.trim() || '';

  if (dbHost) {
    let decryptedPassword = '';
    if (row.smtp_password_encrypted) {
      try {
        decryptedPassword = decryptSecret(row.smtp_password_encrypted);
      } catch {
        decryptedPassword = '';
      }
    }
    const secure: SmtpSecureMode = row.smtp_secure || 'starttls';
    const port =
      row.smtp_port && row.smtp_port >= 1 && row.smtp_port <= 65535
        ? row.smtp_port
        : secure === 'tls'
          ? 465
          : 587;
    const user = row.smtp_user?.trim() || '';
    const fromEmail = row.smtp_from_email?.trim() || envDefaults.fromEmail;
    const fromName = row.smtp_from_name?.trim() || DEFAULT_SMTP_FROM_NAME;

    return {
      source: 'database',
      configured: Boolean(dbHost && fromEmail),
      host: dbHost,
      port,
      secure,
      user,
      password: decryptedPassword,
      hasPassword: decryptedPassword.length > 0 || Boolean(row.smtp_password_encrypted),
      fromName,
      fromEmail,
      verificationTtlMinutes:
        row.verification_ttl_minutes || envDefaults.ttlMinutes,
      blockDisposableEmails: row.block_disposable_emails ?? true,
      allowedEmailDomains: row.allowed_email_domains ?? '',
      requireAdminApproval: row.require_admin_approval ?? false,
      updatedAt:
        row.updated_at instanceof Date
          ? row.updated_at.toISOString()
          : row.updated_at
            ? String(row.updated_at)
            : null,
    };
  }

  return {
    source: envDefaults.host ? 'env' : 'none',
    configured: Boolean(envDefaults.host && envDefaults.fromEmail),
    host: envDefaults.host,
    port: row?.smtp_port || envDefaults.port,
    secure: envDefaults.secure,
    user: envDefaults.user,
    password: envDefaults.password,
    hasPassword: envDefaults.password.length > 0,
    fromName: row?.smtp_from_name?.trim() || envDefaults.fromName,
    fromEmail: row?.smtp_from_email?.trim() || envDefaults.fromEmail,
    verificationTtlMinutes:
      row?.verification_ttl_minutes || envDefaults.ttlMinutes,
    blockDisposableEmails: row?.block_disposable_emails ?? true,
    allowedEmailDomains: row?.allowed_email_domains ?? '',
    requireAdminApproval: row?.require_admin_approval ?? false,
    updatedAt: row?.updated_at
      ? row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at)
      : null,
  };
}

export async function getMaskedSmtpSettings(): Promise<MaskedSmtpSettings> {
  const cfg = await getEffectiveSmtpConfig();
  return {
    source: cfg.source,
    configured: cfg.configured,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    user: cfg.user,
    hasPassword: cfg.hasPassword,
    passwordMasked: cfg.hasPassword ? '••••••••••••' : '',
    fromName: cfg.fromName,
    fromEmail: cfg.fromEmail,
    verificationTtlMinutes: cfg.verificationTtlMinutes,
    blockDisposableEmails: cfg.blockDisposableEmails,
    allowedEmailDomains: cfg.allowedEmailDomains,
    requireAdminApproval: cfg.requireAdminApproval,
    updatedAt: cfg.updatedAt,
  };
}

export async function updateSmtpSettings(
  input: UpdateSmtpSettingsInput,
  adminUserId: string,
): Promise<MaskedSmtpSettings> {
  const pool = getPool();
  const existingRes = await pool.query<SmtpSettingsRow>(
    `SELECT smtp_host, smtp_port, smtp_secure, smtp_user, smtp_password_encrypted,
            smtp_from_name, smtp_from_email, verification_ttl_minutes,
            block_disposable_emails, allowed_email_domains, require_admin_approval,
            updated_at
     FROM smtp_settings
     WHERE id = 1`,
  );
  const existing = existingRes.rows[0];

  const nextHost =
    input.host !== undefined ? input.host.trim() || null : (existing?.smtp_host ?? null);
  const nextSecure: SmtpSecureMode =
    input.secure ?? existing?.smtp_secure ?? 'starttls';
  const nextPort =
    input.port !== undefined
      ? Math.floor(input.port)
      : existing?.smtp_port ?? (nextSecure === 'tls' ? 465 : 587);
  const nextUser =
    input.user !== undefined ? input.user.trim() || null : (existing?.smtp_user ?? null);

  let nextEncryptedPassword = existing?.smtp_password_encrypted ?? null;
  if (input.clearPassword) {
    nextEncryptedPassword = null;
  } else if (typeof input.password === 'string' && input.password.length > 0) {
    nextEncryptedPassword = encryptSecret(input.password);
  }

  const nextFromName =
    input.fromName !== undefined
      ? input.fromName.trim() || DEFAULT_SMTP_FROM_NAME
      : existing?.smtp_from_name ?? DEFAULT_SMTP_FROM_NAME;
  const nextFromEmail =
    input.fromEmail !== undefined
      ? input.fromEmail.trim() || null
      : (existing?.smtp_from_email ?? null);
  const nextTtl =
    input.verificationTtlMinutes !== undefined
      ? Math.floor(input.verificationTtlMinutes)
      : existing?.verification_ttl_minutes ?? DEFAULT_VERIFICATION_TTL_MINUTES;
  const nextBlockDisposable =
    input.blockDisposableEmails !== undefined
      ? input.blockDisposableEmails
      : existing?.block_disposable_emails ?? true;
  const nextAllowedDomains =
    input.allowedEmailDomains !== undefined
      ? input.allowedEmailDomains.trim()
      : existing?.allowed_email_domains ?? '';
  const nextRequireApproval =
    input.requireAdminApproval !== undefined
      ? input.requireAdminApproval
      : existing?.require_admin_approval ?? false;

  await pool.query(
    `INSERT INTO smtp_settings (
       id, smtp_host, smtp_port, smtp_secure, smtp_user, smtp_password_encrypted,
       smtp_from_name, smtp_from_email, verification_ttl_minutes,
       block_disposable_emails, allowed_email_domains, require_admin_approval,
       updated_at, updated_by
     ) VALUES (
       1, $1, $2, $3, $4, $5,
       $6, $7, $8,
       $9, $10, $11,
       NOW(), $12
     )
     ON CONFLICT (id) DO UPDATE
       SET smtp_host = EXCLUDED.smtp_host,
           smtp_port = EXCLUDED.smtp_port,
           smtp_secure = EXCLUDED.smtp_secure,
           smtp_user = EXCLUDED.smtp_user,
           smtp_password_encrypted = EXCLUDED.smtp_password_encrypted,
           smtp_from_name = EXCLUDED.smtp_from_name,
           smtp_from_email = EXCLUDED.smtp_from_email,
           verification_ttl_minutes = EXCLUDED.verification_ttl_minutes,
           block_disposable_emails = EXCLUDED.block_disposable_emails,
           allowed_email_domains = EXCLUDED.allowed_email_domains,
           require_admin_approval = EXCLUDED.require_admin_approval,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by`,
    [
      nextHost,
      nextPort,
      nextSecure,
      nextUser,
      nextEncryptedPassword,
      nextFromName,
      nextFromEmail,
      nextTtl,
      nextBlockDisposable,
      nextAllowedDomains,
      nextRequireApproval,
      adminUserId,
    ],
  );

  return getMaskedSmtpSettings();
}
