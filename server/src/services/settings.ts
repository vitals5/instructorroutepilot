import { getPool } from '../db.js';
import {
  decryptSecret,
  encryptSecret,
  generateSecurePassword,
  hashPassword,
  maskApiKey,
} from './crypto.js';
import {
  AI_SYSTEM_PROMPT_MAX_LENGTH,
  DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
} from './promptBuilder.js';

export const DEFAULT_OPENROUTER_MODEL = '~deepseek/deepseek-flash-latest';
export const DEFAULT_OPENROUTER_TEMPERATURE = 0.2;
export const DEFAULT_OPENROUTER_TIMEOUT_SECONDS = 300;
export const MIN_OPENROUTER_TIMEOUT_SECONDS = 60;
export const MAX_OPENROUTER_TIMEOUT_SECONDS = 600;
export const OPENROUTER_REASONING_EFFORTS = [
  'default',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
] as const;
export type OpenRouterReasoningEffort = (typeof OPENROUTER_REASONING_EFFORTS)[number];
export const DEFAULT_OPENROUTER_REASONING_EFFORT: OpenRouterReasoningEffort = 'default';

const KEY_OPENROUTER_API_KEY = 'openrouter_api_key';
const KEY_OPENROUTER_MODEL = 'openrouter_model';
const KEY_OPENROUTER_TEMPERATURE = 'openrouter_temperature';
const KEY_OPENROUTER_REASONING_EFFORT = 'openrouter_reasoning_effort';
const KEY_OPENROUTER_TIMEOUT_SECONDS = 'openrouter_timeout_seconds';
const KEY_AI_SYSTEM_PROMPT = 'openrouter_system_prompt';

export function normalizeOpenRouterTimeoutSeconds(
  value: unknown,
  fallback = DEFAULT_OPENROUTER_TIMEOUT_SECONDS,
): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  return Math.min(
    MAX_OPENROUTER_TIMEOUT_SECONDS,
    Math.max(MIN_OPENROUTER_TIMEOUT_SECONDS, rounded),
  );
}

export function normalizeOpenRouterTemperature(
  value: unknown,
  fallback = DEFAULT_OPENROUTER_TEMPERATURE,
): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(2, Math.max(0, num));
  return Math.round(clamped * 100) / 100;
}

export function normalizeOpenRouterReasoningEffort(
  value: unknown,
  fallback: OpenRouterReasoningEffort = DEFAULT_OPENROUTER_REASONING_EFFORT,
): OpenRouterReasoningEffort {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  return (OPENROUTER_REASONING_EFFORTS as readonly string[]).includes(trimmed)
    ? (trimmed as OpenRouterReasoningEffort)
    : fallback;
}

/**
 * Normalizes a custom AI system prompt; empty or identical-to-default values return ''.
 */
export function normalizeAiSystemPrompt(value: unknown): string {
  if (typeof value !== 'string') return '';
  const normalized = value.replace(/\r\n/g, '\n').trim();
  const defaultNormalized = DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE.replace(/\r\n/g, '\n').trim();
  if (!normalized || normalized === defaultNormalized) return '';
  return normalized.slice(0, AI_SYSTEM_PROMPT_MAX_LENGTH);
}

export interface MaskedAdminSettings {
  openrouterModel: string;
  openrouterTemperature: number;
  openrouterReasoningEffort: OpenRouterReasoningEffort;
  openrouterTimeoutSeconds: number;
  aiSystemPrompt: string;
  defaultAiSystemPrompt: string;
  isCustomSystemPrompt: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string;
  updatedAt: string | null;
}

export interface AiRuntimeConfig {
  apiKey: string;
  model: string;
  temperature: number;
  reasoningEffort: OpenRouterReasoningEffort;
  timeoutSeconds: number;
  systemPrompt: string;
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
    [
      [
        KEY_OPENROUTER_API_KEY,
        KEY_OPENROUTER_MODEL,
        KEY_OPENROUTER_TEMPERATURE,
        KEY_OPENROUTER_REASONING_EFFORT,
        KEY_OPENROUTER_TIMEOUT_SECONDS,
        KEY_AI_SYSTEM_PROMPT,
      ],
    ],
  );

  let apiKey = process.env.OPENROUTER_API_KEY?.trim() || '';
  let model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
  let temperature = normalizeOpenRouterTemperature(process.env.OPENROUTER_TEMPERATURE);
  let reasoningEffort = normalizeOpenRouterReasoningEffort(process.env.OPENROUTER_REASONING_EFFORT);
  let timeoutSeconds = normalizeOpenRouterTimeoutSeconds(process.env.OPENROUTER_TIMEOUT_SECONDS);
  let systemPrompt = normalizeAiSystemPrompt(process.env.OPENROUTER_SYSTEM_PROMPT);

  for (const row of res.rows) {
    if (row.key === KEY_OPENROUTER_MODEL && row.value_text?.trim()) {
      model = row.value_text.trim();
    } else if (row.key === KEY_OPENROUTER_TEMPERATURE && row.value_text !== null) {
      temperature = normalizeOpenRouterTemperature(row.value_text, temperature);
    } else if (row.key === KEY_OPENROUTER_REASONING_EFFORT && row.value_text !== null) {
      reasoningEffort = normalizeOpenRouterReasoningEffort(row.value_text, reasoningEffort);
    } else if (row.key === KEY_OPENROUTER_TIMEOUT_SECONDS && row.value_text !== null) {
      timeoutSeconds = normalizeOpenRouterTimeoutSeconds(row.value_text, timeoutSeconds);
    } else if (row.key === KEY_AI_SYSTEM_PROMPT && row.value_text !== null) {
      systemPrompt = normalizeAiSystemPrompt(row.value_text);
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

  return { apiKey, model, temperature, reasoningEffort, timeoutSeconds, systemPrompt };
}

export async function getMaskedAdminSettings(): Promise<MaskedAdminSettings> {
  const pool = getPool();
  const res = await pool.query<{
    key: string;
    updated_at: Date | string;
  }>(
    'SELECT key, updated_at FROM system_settings WHERE key = ANY($1::text[])',
    [
      [
        KEY_OPENROUTER_API_KEY,
        KEY_OPENROUTER_MODEL,
        KEY_OPENROUTER_TEMPERATURE,
        KEY_OPENROUTER_REASONING_EFFORT,
        KEY_OPENROUTER_TIMEOUT_SECONDS,
        KEY_AI_SYSTEM_PROMPT,
      ],
    ],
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
    openrouterTemperature: runtime.temperature,
    openrouterReasoningEffort: runtime.reasoningEffort,
    openrouterTimeoutSeconds: runtime.timeoutSeconds,
    aiSystemPrompt: runtime.systemPrompt || DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
    defaultAiSystemPrompt: DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
    isCustomSystemPrompt: runtime.systemPrompt.length > 0,
    hasApiKey: runtime.apiKey.length > 0,
    apiKeyMasked: runtime.apiKey ? maskApiKey(runtime.apiKey) : '',
    updatedAt: latestUpdate,
  };
}

export async function updateAdminSettings(
  input: {
    openrouterApiKey?: string;
    openrouterModel?: string;
    openrouterTemperature?: number;
    openrouterReasoningEffort?: OpenRouterReasoningEffort;
    openrouterTimeoutSeconds?: number;
    aiSystemPrompt?: string;
    resetAiSystemPrompt?: boolean;
  },
  adminUserId: string,
): Promise<MaskedAdminSettings> {
  const pool = getPool();

  const upsertTextSetting = async (key: string, valueText: string) => {
    await pool.query(
      `INSERT INTO system_settings (key, value_text, updated_at, updated_by)
       VALUES ($1, $2, NOW(), $3)
       ON CONFLICT (key) DO UPDATE
         SET value_text = EXCLUDED.value_text,
             updated_at = NOW(),
             updated_by = EXCLUDED.updated_by`,
      [key, valueText, adminUserId],
    );
  };

  if (typeof input.openrouterModel === 'string' && input.openrouterModel.trim()) {
    await upsertTextSetting(KEY_OPENROUTER_MODEL, input.openrouterModel.trim());
  }

  if (
    typeof input.openrouterTemperature === 'number' &&
    Number.isFinite(input.openrouterTemperature)
  ) {
    await upsertTextSetting(
      KEY_OPENROUTER_TEMPERATURE,
      String(normalizeOpenRouterTemperature(input.openrouterTemperature)),
    );
  }

  if (typeof input.openrouterReasoningEffort === 'string') {
    await upsertTextSetting(
      KEY_OPENROUTER_REASONING_EFFORT,
      normalizeOpenRouterReasoningEffort(input.openrouterReasoningEffort),
    );
  }

  if (
    typeof input.openrouterTimeoutSeconds === 'number' &&
    Number.isFinite(input.openrouterTimeoutSeconds)
  ) {
    await upsertTextSetting(
      KEY_OPENROUTER_TIMEOUT_SECONDS,
      String(normalizeOpenRouterTimeoutSeconds(input.openrouterTimeoutSeconds)),
    );
  }

  if (input.resetAiSystemPrompt === true) {
    await upsertTextSetting(KEY_AI_SYSTEM_PROMPT, '');
  } else if (typeof input.aiSystemPrompt === 'string') {
    await upsertTextSetting(KEY_AI_SYSTEM_PROMPT, normalizeAiSystemPrompt(input.aiSystemPrompt));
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
