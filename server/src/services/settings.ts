import { getPool } from '../db.js';
import {
  decryptSecret,
  encryptSecret,
  generateSecurePassword,
  hashPassword,
  maskApiKey,
} from './crypto.js';

export const DEFAULT_OPENROUTER_MODEL = '~deepseek/deepseek-flash-latest';

const KEY_OPENROUTER_API_KEY = 'openrouter_api_key';
const KEY_OPENROUTER_MODEL = 'openrouter_model';

export interface MaskedAdminSettings {
  openrouterModel: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  updatedAt: string | null;
}

export interface AiRuntimeConfig {
  apiKey: string;
  model: string;
}

/**
 * Seeds default OpenRouter settings and initial admin user from environment variables if absent.
 */
export async function bootstrapSystemSettingsAndAdmin(): Promise<{
  createdAdminEmail?: string;
  generatedPassword?: string;
}> {
  const pool = getPool();

  const existingModel = await pool.query<{ key: string }>(
    'SELECT key FROM system_settings WHERE key = $1',
    [KEY_OPENROUTER_MODEL],
  );
  if (existingModel.rowCount === 0) {
    const envModel = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
    await pool.query(
      'INSERT INTO system_settings (key, value_text) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [KEY_OPENROUTER_MODEL, envModel],
    );
  }

  const existingKey = await pool.query<{ key: string }>(
    'SELECT key FROM system_settings WHERE key = $1',
    [KEY_OPENROUTER_API_KEY],
  );
  const envApiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (existingKey.rowCount === 0 && envApiKey) {
    await pool.query(
      'INSERT INTO system_settings (key, value_encrypted) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [KEY_OPENROUTER_API_KEY, encryptSecret(envApiKey)],
    );
  }

  const adminEmail = (
    process.env.ADMIN_EMAIL?.trim() || 'instructorroutepilot@vs-net.de'
  ).toLowerCase();

  const existingAdmin = await pool.query<{ id: string }>(
    "SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE LIMIT 1",
  );
  if (existingAdmin.rowCount && existingAdmin.rowCount > 0) {
    return {};
  }

  const envPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  const initialPassword = envPassword || generateSecurePassword(16);
  const passwordHash = await hashPassword(initialPassword);

  const byEmail = await pool.query<{ id: string }>(
    'SELECT id FROM users WHERE LOWER(email) = $1',
    [adminEmail],
  );
  if (byEmail.rowCount === 0) {
    await pool.query(
      `INSERT INTO users (email, password_hash, role, full_name, is_active, password_updated_at, email_verified, email_verified_at, admin_approved)
       VALUES ($1, $2, 'admin', $3, TRUE, NOW(), TRUE, NOW(), TRUE)`,
      [adminEmail, passwordHash, 'System-Administrator'],
    );
    return {
      createdAdminEmail: adminEmail,
      generatedPassword: envPassword ? undefined : initialPassword,
    };
  }

  return {};
}

export async function getAiRuntimeConfig(): Promise<AiRuntimeConfig> {
  const pool = getPool();
  const res = await pool.query<{
    key: string;
    value_text: string | null;
    value_encrypted: string | null;
  }>(
    'SELECT key, value_text, value_encrypted FROM system_settings WHERE key = ANY($1::text[])',
    [[KEY_OPENROUTER_API_KEY, KEY_OPENROUTER_MODEL]],
  );

  let apiKey = process.env.OPENROUTER_API_KEY?.trim() || '';
  let model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;

  for (const row of res.rows) {
    if (row.key === KEY_OPENROUTER_MODEL && row.value_text?.trim()) {
      model = row.value_text.trim();
    } else if (row.key === KEY_OPENROUTER_API_KEY && row.value_encrypted) {
      try {
        const decrypted = decryptSecret(row.value_encrypted).trim();
        if (decrypted) {
          apiKey = decrypted;
        }
      } catch {
        // Fallback to env if decryption key changed
      }
    }
  }

  return { apiKey, model };
}

export async function getMaskedAdminSettings(): Promise<MaskedAdminSettings> {
  const pool = getPool();
  const res = await pool.query<{
    key: string;
    updated_at: Date | string;
  }>(
    'SELECT key, updated_at FROM system_settings WHERE key = ANY($1::text[])',
    [[KEY_OPENROUTER_API_KEY, KEY_OPENROUTER_MODEL]],
  );
  const runtime = await getAiRuntimeConfig();

  let latestUpdate: string | null = null;
  for (const row of res.rows) {
    const iso =
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at);
    if (!latestUpdate || iso > latestUpdate) {
      latestUpdate = iso;
    }
  }

  return {
    openrouterModel: runtime.model,
    hasApiKey: runtime.apiKey.length > 0,
    apiKeyMasked: runtime.apiKey ? maskApiKey(runtime.apiKey) : '',
    updatedAt: latestUpdate,
  };
}

export async function updateAdminSettings(
  input: { openrouterApiKey?: string; openrouterModel?: string },
  adminUserId: string,
): Promise<MaskedAdminSettings> {
  const pool = getPool();

  if (typeof input.openrouterModel === 'string' && input.openrouterModel.trim()) {
    await pool.query(
      `INSERT INTO system_settings (key, value_text, updated_at, updated_by)
       VALUES ($1, $2, NOW(), $3)
       ON CONFLICT (key) DO UPDATE
         SET value_text = EXCLUDED.value_text,
             updated_at = NOW(),
             updated_by = EXCLUDED.updated_by`,
      [KEY_OPENROUTER_MODEL, input.openrouterModel.trim(), adminUserId],
    );
  }

  if (typeof input.openrouterApiKey === 'string' && input.openrouterApiKey.trim()) {
    const encrypted = encryptSecret(input.openrouterApiKey.trim());
    await pool.query(
      `INSERT INTO system_settings (key, value_encrypted, updated_at, updated_by)
       VALUES ($1, $2, NOW(), $3)
       ON CONFLICT (key) DO UPDATE
         SET value_encrypted = EXCLUDED.value_encrypted,
             updated_at = NOW(),
             updated_by = EXCLUDED.updated_by`,
      [KEY_OPENROUTER_API_KEY, encrypted, adminUserId],
    );
  }

  return getMaskedAdminSettings();
}
