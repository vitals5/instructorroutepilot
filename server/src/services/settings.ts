import type pg from 'pg';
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
  type AiSystemPromptVariables,
  DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
} from './promptBuilder.js';

export const DEFAULT_OPENROUTER_MODEL = '~deepseek/deepseek-flash-latest';
export const DEFAULT_OPENROUTER_TEMPERATURE = 0.2;
export const DEFAULT_OPENROUTER_TIMEOUT_SECONDS = 300;
export const MIN_OPENROUTER_TIMEOUT_SECONDS = 60;
export const MAX_OPENROUTER_TIMEOUT_SECONDS = 900;
export const DEFAULT_AI_MAX_STUDENTS_PER_PLAN = 24;
export const DEFAULT_AI_MAX_PLANNING_DAYS = 7;
export const DEFAULT_AI_MAX_RUNS_PER_INSTRUCTOR_DAY = 20;
export const DEFAULT_AI_MONTHLY_TOKEN_BUDGET_SCHOOL = 0;
export const DEFAULT_AI_ALLOW_AUTO_REPAIR = true;
export const DEFAULT_AI_USD_TO_EUR_RATE = 0.92;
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
const KEY_AI_MAX_STUDENTS = 'ai_max_students_per_plan';
const KEY_AI_MAX_PLANNING_DAYS = 'ai_max_planning_days';
const KEY_AI_MAX_RUNS_PER_DAY = 'ai_max_runs_per_instructor_day';
const KEY_AI_MONTHLY_TOKEN_BUDGET = 'ai_monthly_token_budget_school';
const KEY_AI_ALLOW_AUTO_REPAIR = 'ai_allow_auto_repair';
const KEY_AI_USD_TO_EUR_RATE = 'ai_usd_to_eur_rate';
const KEY_AI_META_PROMPT_MODEL = 'openrouter_meta_prompt_model';
const KEY_AI_LAST_PLANNING_SNAPSHOT = 'ai_last_planning_snapshot';

export interface AnonymizedPlanningSnapshot {
  capturedAt: string;
  periodStart: string;
  periodEnd: string;
  studentCount: number;
  vehicleCount: number;
  branchCount: number;
  promptVars: AiSystemPromptVariables;
  userPrompt: string;
}

function normalizeBoundedInt(
  value: unknown,
  fallback: number,
  minVal: number,
  maxVal: number,
): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.min(maxVal, Math.max(minVal, Math.round(num)));
}

export function normalizeOpenRouterTimeoutSeconds(
  value: unknown,
  fallback = DEFAULT_OPENROUTER_TIMEOUT_SECONDS,
): number {
  return normalizeBoundedInt(
    value,
    fallback,
    MIN_OPENROUTER_TIMEOUT_SECONDS,
    MAX_OPENROUTER_TIMEOUT_SECONDS,
  );
}

export function normalizeAiMaxStudentsPerPlan(
  value: unknown,
  fallback = DEFAULT_AI_MAX_STUDENTS_PER_PLAN,
): number {
  return normalizeBoundedInt(value, fallback, 0, 100);
}

export function normalizeAiMaxPlanningDays(
  value: unknown,
  fallback = DEFAULT_AI_MAX_PLANNING_DAYS,
): number {
  return normalizeBoundedInt(value, fallback, 0, 31);
}

export function normalizeAiMaxRunsPerInstructorDay(
  value: unknown,
  fallback = DEFAULT_AI_MAX_RUNS_PER_INSTRUCTOR_DAY,
): number {
  return normalizeBoundedInt(value, fallback, 0, 500);
}

export function normalizeAiMonthlyTokenBudgetSchool(
  value: unknown,
  fallback = DEFAULT_AI_MONTHLY_TOKEN_BUDGET_SCHOOL,
): number {
  return normalizeBoundedInt(value, fallback, 0, 100_000_000);
}

export function normalizeAiAllowAutoRepair(
  value: unknown,
  fallback = DEFAULT_AI_ALLOW_AUTO_REPAIR,
): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === 'true' || trimmed === '1') return true;
    if (trimmed === 'false' || trimmed === '0') return false;
  }
  return fallback;
}

export function normalizeAiUsdToEurRate(
  value: unknown,
  fallback = DEFAULT_AI_USD_TO_EUR_RATE,
): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(5, Math.max(0.1, num));
  return Math.round(clamped * 10_000) / 10_000;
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
  aiMaxStudentsPerPlan: number;
  aiMaxPlanningDays: number;
  aiMaxRunsPerInstructorPerDay: number;
  aiMonthlyTokenBudgetPerSchool: number;
  aiAllowAutoRepair: boolean;
  aiUsdToEurRate: number;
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
  maxStudentsPerPlan: number;
  maxPlanningDays: number;
  maxRunsPerInstructorPerDay: number;
  monthlyTokenBudgetPerSchool: number;
  allowAutoRepair: boolean;
  usdToEurRate: number;
  systemPrompt: string;
  systemPromptVersionNumber: number | null;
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
        KEY_AI_MAX_STUDENTS,
        KEY_AI_MAX_PLANNING_DAYS,
        KEY_AI_MAX_RUNS_PER_DAY,
        KEY_AI_MONTHLY_TOKEN_BUDGET,
        KEY_AI_ALLOW_AUTO_REPAIR,
        KEY_AI_USD_TO_EUR_RATE,
        KEY_AI_SYSTEM_PROMPT,
      ],
    ],
  );

  let apiKey = process.env.OPENROUTER_API_KEY?.trim() || '';
  let model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
  let temperature = normalizeOpenRouterTemperature(process.env.OPENROUTER_TEMPERATURE);
  let reasoningEffort = normalizeOpenRouterReasoningEffort(process.env.OPENROUTER_REASONING_EFFORT);
  let timeoutSeconds = normalizeOpenRouterTimeoutSeconds(process.env.OPENROUTER_TIMEOUT_SECONDS);
  let maxStudentsPerPlan = normalizeAiMaxStudentsPerPlan(process.env.AI_MAX_STUDENTS_PER_PLAN);
  let maxPlanningDays = normalizeAiMaxPlanningDays(process.env.AI_MAX_PLANNING_DAYS);
  let maxRunsPerInstructorPerDay = normalizeAiMaxRunsPerInstructorDay(
    process.env.AI_MAX_RUNS_PER_INSTRUCTOR_DAY,
  );
  let monthlyTokenBudgetPerSchool = normalizeAiMonthlyTokenBudgetSchool(
    process.env.AI_MONTHLY_TOKEN_BUDGET_SCHOOL,
  );
  let allowAutoRepair = normalizeAiAllowAutoRepair(process.env.AI_ALLOW_AUTO_REPAIR);
  let usdToEurRate = normalizeAiUsdToEurRate(process.env.AI_USD_TO_EUR_RATE);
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
    } else if (row.key === KEY_AI_MAX_STUDENTS && row.value_text !== null) {
      maxStudentsPerPlan = normalizeAiMaxStudentsPerPlan(row.value_text, maxStudentsPerPlan);
    } else if (row.key === KEY_AI_MAX_PLANNING_DAYS && row.value_text !== null) {
      maxPlanningDays = normalizeAiMaxPlanningDays(row.value_text, maxPlanningDays);
    } else if (row.key === KEY_AI_MAX_RUNS_PER_DAY && row.value_text !== null) {
      maxRunsPerInstructorPerDay = normalizeAiMaxRunsPerInstructorDay(
        row.value_text,
        maxRunsPerInstructorPerDay,
      );
    } else if (row.key === KEY_AI_MONTHLY_TOKEN_BUDGET && row.value_text !== null) {
      monthlyTokenBudgetPerSchool = normalizeAiMonthlyTokenBudgetSchool(
        row.value_text,
        monthlyTokenBudgetPerSchool,
      );
    } else if (row.key === KEY_AI_ALLOW_AUTO_REPAIR && row.value_text !== null) {
      allowAutoRepair = normalizeAiAllowAutoRepair(row.value_text, allowAutoRepair);
    } else if (row.key === KEY_AI_USD_TO_EUR_RATE && row.value_text !== null) {
      usdToEurRate = normalizeAiUsdToEurRate(row.value_text, usdToEurRate);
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

  let systemPromptVersionNumber: number | null = null;
  try {
    const activePromptRes = await pool.query<{
      prompt_text: string;
      version_number: number | null;
    }>(
      `SELECT prompt_text, version_number
       FROM system_prompt_versions
       WHERE prompt_key = 'ride_planner_system' AND is_active = TRUE
       LIMIT 1`,
    );
    if (activePromptRes.rowCount && activePromptRes.rows[0]?.prompt_text) {
      systemPrompt = normalizeAiSystemPrompt(activePromptRes.rows[0].prompt_text);
      const parsedVer = Number(activePromptRes.rows[0].version_number);
      if (Number.isInteger(parsedVer) && parsedVer > 0) {
        systemPromptVersionNumber = parsedVer;
      }
    }
  } catch {
    // Fallback gracefully to system_settings / DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE
  }

  return {
    apiKey,
    model,
    temperature,
    reasoningEffort,
    timeoutSeconds,
    maxStudentsPerPlan,
    maxPlanningDays,
    maxRunsPerInstructorPerDay,
    monthlyTokenBudgetPerSchool,
    allowAutoRepair,
    usdToEurRate,
    systemPrompt,
    systemPromptVersionNumber,
  };
}

export async function getActiveRidePlannerPromptVersionNumber(
  db?: import('pg').Pool | import('pg').PoolClient,
): Promise<number | null> {
  try {
    const runner = db ?? getPool();
    const res = await runner.query<{ version_number: number | null }>(
      `SELECT version_number
         FROM system_prompt_versions
        WHERE prompt_key = 'ride_planner_system' AND is_active = TRUE
        LIMIT 1`,
    );
    const parsed = Number(res.rows[0]?.version_number ?? 0);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export async function getMetaPromptModelSetting(): Promise<string> {
  try {
    const res = await getPool().query<{ value_text: string | null }>(
      'SELECT value_text FROM system_settings WHERE key = $1',
      [KEY_AI_META_PROMPT_MODEL],
    );
    return res.rows[0]?.value_text?.trim() || '';
  } catch {
    return '';
  }
}

export async function setMetaPromptModelSetting(
  model: string,
  adminUserId: string,
): Promise<string> {
  const clean = model.trim().slice(0, 200);
  await getPool().query(
    `INSERT INTO system_settings (key, value_text, updated_at, updated_by)
     VALUES ($1, $2, NOW(), $3)
     ON CONFLICT (key) DO UPDATE
       SET value_text = EXCLUDED.value_text,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by`,
    [KEY_AI_META_PROMPT_MODEL, clean, adminUserId],
  );
  return clean;
}

export async function syncLegacySystemPromptSetting(
  promptText: string,
  adminUserId: string | null,
  db?: pg.Pool | pg.PoolClient,
): Promise<void> {
  const client = db ?? getPool();
  const normalized = normalizeAiSystemPrompt(promptText);
  await client.query(
    `INSERT INTO system_settings (key, value_text, updated_at, updated_by)
     VALUES ($1, $2, NOW(), $3)
     ON CONFLICT (key) DO UPDATE
       SET value_text = EXCLUDED.value_text,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by`,
    [KEY_AI_SYSTEM_PROMPT, normalized, adminUserId],
  );
}

export async function saveLastPlanningSnapshot(
  snapshot: AnonymizedPlanningSnapshot,
  userId?: string | null,
): Promise<void> {
  const truncatedUserPrompt = snapshot.userPrompt.slice(0, 48_000);
  const serialized = JSON.stringify({
    ...snapshot,
    userPrompt: truncatedUserPrompt,
  });
  await getPool().query(
    `INSERT INTO system_settings (key, value_text, updated_at, updated_by)
     VALUES ($1, $2, NOW(), $3)
     ON CONFLICT (key) DO UPDATE
       SET value_text = EXCLUDED.value_text,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by`,
    [KEY_AI_LAST_PLANNING_SNAPSHOT, serialized, userId ?? null],
  );
}

export async function getLastPlanningSnapshot(): Promise<AnonymizedPlanningSnapshot | null> {
  try {
    const res = await getPool().query<{ value_text: string | null }>(
      'SELECT value_text FROM system_settings WHERE key = $1',
      [KEY_AI_LAST_PLANNING_SNAPSHOT],
    );
    const raw = res.rows[0]?.value_text;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AnonymizedPlanningSnapshot>;
    if (
      typeof parsed.userPrompt === 'string' &&
      parsed.userPrompt.trim().length > 0 &&
      parsed.promptVars &&
      typeof parsed.promptVars === 'object'
    ) {
      return {
        capturedAt: typeof parsed.capturedAt === 'string' ? parsed.capturedAt : new Date().toISOString(),
        periodStart: typeof parsed.periodStart === 'string' ? parsed.periodStart : '',
        periodEnd: typeof parsed.periodEnd === 'string' ? parsed.periodEnd : '',
        studentCount: typeof parsed.studentCount === 'number' ? parsed.studentCount : 0,
        vehicleCount: typeof parsed.vehicleCount === 'number' ? parsed.vehicleCount : 0,
        branchCount: typeof parsed.branchCount === 'number' ? parsed.branchCount : 0,
        promptVars: parsed.promptVars,
        userPrompt: parsed.userPrompt,
      };
    }
    return null;
  } catch {
    return null;
  }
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
        KEY_AI_MAX_STUDENTS,
        KEY_AI_MAX_PLANNING_DAYS,
        KEY_AI_MAX_RUNS_PER_DAY,
        KEY_AI_MONTHLY_TOKEN_BUDGET,
        KEY_AI_ALLOW_AUTO_REPAIR,
        KEY_AI_USD_TO_EUR_RATE,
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
    aiMaxStudentsPerPlan: runtime.maxStudentsPerPlan,
    aiMaxPlanningDays: runtime.maxPlanningDays,
    aiMaxRunsPerInstructorPerDay: runtime.maxRunsPerInstructorPerDay,
    aiMonthlyTokenBudgetPerSchool: runtime.monthlyTokenBudgetPerSchool,
    aiAllowAutoRepair: runtime.allowAutoRepair,
    aiUsdToEurRate: runtime.usdToEurRate,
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
    aiMaxStudentsPerPlan?: number;
    aiMaxPlanningDays?: number;
    aiMaxRunsPerInstructorPerDay?: number;
    aiMonthlyTokenBudgetPerSchool?: number;
    aiAllowAutoRepair?: boolean;
    aiUsdToEurRate?: number;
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

  if (
    typeof input.aiMaxStudentsPerPlan === 'number' &&
    Number.isFinite(input.aiMaxStudentsPerPlan)
  ) {
    await upsertTextSetting(
      KEY_AI_MAX_STUDENTS,
      String(normalizeAiMaxStudentsPerPlan(input.aiMaxStudentsPerPlan)),
    );
  }

  if (
    typeof input.aiMaxPlanningDays === 'number' &&
    Number.isFinite(input.aiMaxPlanningDays)
  ) {
    await upsertTextSetting(
      KEY_AI_MAX_PLANNING_DAYS,
      String(normalizeAiMaxPlanningDays(input.aiMaxPlanningDays)),
    );
  }

  if (
    typeof input.aiMaxRunsPerInstructorPerDay === 'number' &&
    Number.isFinite(input.aiMaxRunsPerInstructorPerDay)
  ) {
    await upsertTextSetting(
      KEY_AI_MAX_RUNS_PER_DAY,
      String(normalizeAiMaxRunsPerInstructorDay(input.aiMaxRunsPerInstructorPerDay)),
    );
  }

  if (
    typeof input.aiMonthlyTokenBudgetPerSchool === 'number' &&
    Number.isFinite(input.aiMonthlyTokenBudgetPerSchool)
  ) {
    await upsertTextSetting(
      KEY_AI_MONTHLY_TOKEN_BUDGET,
      String(normalizeAiMonthlyTokenBudgetSchool(input.aiMonthlyTokenBudgetPerSchool)),
    );
  }

  if (typeof input.aiAllowAutoRepair === 'boolean') {
    await upsertTextSetting(
      KEY_AI_ALLOW_AUTO_REPAIR,
      input.aiAllowAutoRepair ? 'true' : 'false',
    );
  }

  if (
    typeof input.aiUsdToEurRate === 'number' &&
    Number.isFinite(input.aiUsdToEurRate)
  ) {
    await upsertTextSetting(
      KEY_AI_USD_TO_EUR_RATE,
      String(normalizeAiUsdToEurRate(input.aiUsdToEurRate)),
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
