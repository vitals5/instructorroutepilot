import { createHash } from 'node:crypto';
import { getPool } from '../db.js';
import type {
  ExternalMessagingChannel,
  ExternalMessagingProvider,
  MessagingChannel,
  MessagingOptInStatus,
  NotificationEventType,
  NotificationLogDto,
  NotificationLogStatus,
  RideCategory,
  SchoolIntegrationConfigDto,
  SchoolIntegrationSummaryDto,
  StudentMessagingPreferencesDto,
  SupportedLanguage,
} from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  hashOpaqueToken,
  maskApiKey,
} from './crypto.js';
import { formatWeekdayDateDe } from './dateUtils.js';
import {
  formatWeekdayDateLocalized,
  normalizeSupportedLanguage,
  translateLessonTopic,
  translateRideCategory,
} from './i18n.js';
import { getFrontendOrigin } from './mailer.js';
import { dispatchPushToUserSubscriptions, getVapidConfig } from './webPush.js';

export interface QueryRunner {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
}

export interface DecryptedChannelCredentials {
  // WhatsApp Cloud API
  accessToken?: string;
  appSecret?: string;
  webhookVerifyToken?: string;
  // SMS (seven.io / Twilio EU / Sipgate)
  apiKey?: string;
  accountSid?: string;
  authToken?: string;
  tokenId?: string;
  tokenSecret?: string;
}

export interface LoadedSchoolIntegration {
  id: string | null;
  schoolId: string;
  channel: ExternalMessagingChannel;
  provider: ExternalMessagingProvider;
  isEnabled: boolean;
  configured: boolean;
  credentials: DecryptedChannelCredentials;
  credentialsMasked: Record<string, string>;
  config: SchoolIntegrationConfigDto;
  monthlyMessageLimit: number;
  monthlyCostLimitEur: number;
  estimatedCostPerMessageEur: number;
  updatedAt: string | null;
}

export interface ExternalSendRequest {
  schoolId: string;
  channel: ExternalMessagingChannel;
  provider: ExternalMessagingProvider;
  toE164: string;
  text: string;
  templateName?: string;
  templateLanguage: SupportedLanguage;
  templateParams?: string[];
  config: SchoolIntegrationConfigDto;
  credentials: DecryptedChannelCredentials;
  metadata?: Record<string, unknown>;
}

export interface ExternalSendResult {
  ok: boolean;
  providerMessageId: string | null;
  status: 'sent' | 'failed';
  errorMessage?: string | null;
}

export type ExternalMessagingTestSender = (
  req: ExternalSendRequest,
) => Promise<ExternalSendResult>;

let testExternalSender: ExternalMessagingTestSender | null = null;

export function setExternalMessagingSenderForTest(
  sender: ExternalMessagingTestSender | null,
): void {
  testExternalSender = sender;
}

function getDb(db?: QueryRunner): QueryRunner {
  return db ?? getPool();
}

export function normalizePhoneToE164(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let clean = raw.trim().replace(/[\s\-()/.,]+/g, '');
  if (!clean) return null;
  if (clean.startsWith('00')) {
    clean = `+${clean.slice(2)}`;
  } else if (clean.startsWith('0') && !clean.startsWith('00')) {
    clean = `+49${clean.slice(1)}`;
  } else if (/^\d{8,15}$/.test(clean) && !clean.startsWith('+')) {
    clean = `+${clean}`;
  }
  if (!/^\+[1-9]\d{6,14}$/.test(clean)) {
    return null;
  }
  return clean;
}

export function maskPhoneNumber(raw: string | null | undefined): string | null {
  const e164 = normalizePhoneToE164(raw);
  if (!e164) {
    const trimmed = raw?.trim();
    if (!trimmed) return null;
    return trimmed.length <= 4 ? '••••' : `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  }
  if (e164.length <= 6) return '••••';
  return `${e164.slice(0, 5)}••••${e164.slice(-2)}`;
}

export function hashRecipientForLog(raw: string): string {
  return createHash('sha256').update(raw.trim().toLowerCase()).digest('hex').slice(0, 24);
}

const DEFAULT_CASCADE: MessagingChannel[] = ['web_push', 'whatsapp', 'sms', 'email'];

export function normalizeMessagingCascade(input: unknown): MessagingChannel[] {
  const valid: MessagingChannel[] = ['web_push', 'whatsapp', 'sms', 'email'];
  if (!Array.isArray(input)) return [...DEFAULT_CASCADE];
  const seen = new Set<MessagingChannel>();
  const out: MessagingChannel[] = [];
  for (const item of input) {
    if (typeof item === 'string' && (valid as string[]).includes(item)) {
      const ch = item as MessagingChannel;
      if (!seen.has(ch)) {
        seen.add(ch);
        out.push(ch);
      }
    }
  }
  for (const ch of valid) {
    if (!seen.has(ch)) {
      seen.add(ch);
    }
  }
  return out.length > 0 ? out : [...DEFAULT_CASCADE];
}

function defaultProviderForChannel(channel: ExternalMessagingChannel): ExternalMessagingProvider {
  return channel === 'whatsapp' ? 'meta_whatsapp_cloud' : 'seven_io';
}

function defaultCostForChannel(channel: ExternalMessagingChannel): number {
  return channel === 'whatsapp' ? 0.055 : 0.075;
}

function buildCredentialsMasked(
  creds: DecryptedChannelCredentials,
): Record<string, string> {
  const masked: Record<string, string> = {};
  if (creds.accessToken) masked.accessToken = maskApiKey(creds.accessToken);
  if (creds.appSecret) masked.appSecret = maskApiKey(creds.appSecret);
  if (creds.webhookVerifyToken) masked.webhookVerifyToken = maskApiKey(creds.webhookVerifyToken);
  if (creds.apiKey) masked.apiKey = maskApiKey(creds.apiKey);
  if (creds.accountSid) masked.accountSid = maskApiKey(creds.accountSid);
  if (creds.authToken) masked.authToken = maskApiKey(creds.authToken);
  if (creds.tokenId) masked.tokenId = maskApiKey(creds.tokenId);
  if (creds.tokenSecret) masked.tokenSecret = maskApiKey(creds.tokenSecret);
  return masked;
}

function isChannelConfigured(
  channel: ExternalMessagingChannel,
  provider: ExternalMessagingProvider,
  creds: DecryptedChannelCredentials,
  config: SchoolIntegrationConfigDto,
): boolean {
  if (channel === 'whatsapp' || provider === 'meta_whatsapp_cloud') {
    return Boolean(creds.accessToken?.trim() && config.phoneNumberId?.trim());
  }
  if (provider === 'seven_io') {
    return Boolean(creds.apiKey?.trim());
  }
  if (provider === 'twilio_eu') {
    return Boolean(creds.accountSid?.trim() && creds.authToken?.trim() && config.senderId?.trim());
  }
  if (provider === 'sipgate') {
    return Boolean(creds.tokenId?.trim() && creds.tokenSecret?.trim());
  }
  return false;
}

function decryptStoredCredentials(raw: string | null | undefined): DecryptedChannelCredentials {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const jsonText = raw.startsWith('enc:v1:') ? decryptSecret(raw) : raw;
    const parsed = JSON.parse(jsonText) as DecryptedChannelCredentials | null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function loadSchoolIntegration(
  schoolId: string,
  channel: ExternalMessagingChannel,
  db?: QueryRunner,
): Promise<LoadedSchoolIntegration> {
  const runner = getDb(db);
  const fallbackProvider = defaultProviderForChannel(channel);
  try {
    const res = await runner.query(
      `SELECT id, school_id, channel, provider, is_enabled, credentials_encrypted, config_json,
              monthly_message_limit, monthly_cost_limit_eur, estimated_cost_per_message_eur,
              updated_at
         FROM school_integrations
        WHERE school_id = $1 AND channel = $2
        LIMIT 1`,
      [schoolId, channel],
    );
    const row = res.rows[0];
    if (!row) {
      return {
        id: null,
        schoolId,
        channel,
        provider: fallbackProvider,
        isEnabled: false,
        configured: false,
        credentials: {},
        credentialsMasked: {},
        config: channel === 'whatsapp' ? { apiVersion: 'v21.0' } : { senderId: 'RoutePilot' },
        monthlyMessageLimit: 500,
        monthlyCostLimitEur: 50,
        estimatedCostPerMessageEur: defaultCostForChannel(channel),
        updatedAt: null,
      };
    }
    const provider = (row.provider ?? fallbackProvider) as ExternalMessagingProvider;
    const config = ((row.config_json ?? {}) as SchoolIntegrationConfigDto) || {};
    const credentials = decryptStoredCredentials(row.credentials_encrypted);
    return {
      id: String(row.id),
      schoolId: String(row.school_id),
      channel,
      provider,
      isEnabled: Boolean(row.is_enabled),
      configured: isChannelConfigured(channel, provider, credentials, config),
      credentials,
      credentialsMasked: buildCredentialsMasked(credentials),
      config,
      monthlyMessageLimit: Number(row.monthly_message_limit ?? 500),
      monthlyCostLimitEur: Number(row.monthly_cost_limit_eur ?? 50),
      estimatedCostPerMessageEur: Number(
        row.estimated_cost_per_message_eur ?? defaultCostForChannel(channel),
      ),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  } catch {
    return {
      id: null,
      schoolId,
      channel,
      provider: fallbackProvider,
      isEnabled: false,
      configured: false,
      credentials: {},
      credentialsMasked: {},
      config: channel === 'whatsapp' ? { apiVersion: 'v21.0' } : { senderId: 'RoutePilot' },
      monthlyMessageLimit: 500,
      monthlyCostLimitEur: 50,
      estimatedCostPerMessageEur: defaultCostForChannel(channel),
      updatedAt: null,
    };
  }
}

export async function getMonthlyChannelUsage(
  schoolId: string,
  channel: ExternalMessagingChannel,
  db?: QueryRunner,
): Promise<{ sentCount: number; estimatedCostEur: number }> {
  const runner = getDb(db);
  try {
    const res = await runner.query(
      `SELECT COUNT(*)::int AS sent_count,
              COALESCE(SUM(estimated_cost_eur), 0)::float8 AS total_cost_eur
         FROM notification_logs
        WHERE school_id = $1
          AND channel = $2
          AND status IN ('sent', 'delivered', 'read')
          AND created_at >= date_trunc('month', NOW())`,
      [schoolId, channel],
    );
    return {
      sentCount: Number(res.rows[0]?.sent_count ?? 0),
      estimatedCostEur: Number(res.rows[0]?.total_cost_eur ?? 0),
    };
  } catch {
    return { sentCount: 0, estimatedCostEur: 0 };
  }
}

export async function getSchoolIntegrationsOverview(
  schoolId: string,
  db?: QueryRunner,
): Promise<SchoolIntegrationSummaryDto[]> {
  const [wa, sms, waUsage, smsUsage] = await Promise.all([
    loadSchoolIntegration(schoolId, 'whatsapp', db),
    loadSchoolIntegration(schoolId, 'sms', db),
    getMonthlyChannelUsage(schoolId, 'whatsapp', db),
    getMonthlyChannelUsage(schoolId, 'sms', db),
  ]);

  const toDto = (
    loaded: LoadedSchoolIntegration,
    usage: { sentCount: number; estimatedCostEur: number },
  ): SchoolIntegrationSummaryDto => ({
    id: loaded.id,
    schoolId: loaded.schoolId,
    channel: loaded.channel,
    provider: loaded.provider,
    isEnabled: loaded.isEnabled,
    configured: loaded.configured,
    credentialsMasked: loaded.credentialsMasked,
    config: loaded.config,
    monthlyMessageLimit: loaded.monthlyMessageLimit,
    monthlyCostLimitEur: loaded.monthlyCostLimitEur,
    estimatedCostPerMessageEur: loaded.estimatedCostPerMessageEur,
    monthMessagesSent: usage.sentCount,
    monthEstimatedCostEur: Number(usage.estimatedCostEur.toFixed(4)),
    updatedAt: loaded.updatedAt,
  });

  return [toDto(wa, waUsage), toDto(sms, smsUsage)];
}

export async function upsertSchoolIntegration(
  params: {
    schoolId: string;
    channel: ExternalMessagingChannel;
    provider: ExternalMessagingProvider;
    isEnabled: boolean;
    credentials?: DecryptedChannelCredentials;
    clearCredentials?: boolean;
    config?: SchoolIntegrationConfigDto;
    monthlyMessageLimit?: number;
    monthlyCostLimitEur?: number;
    estimatedCostPerMessageEur?: number;
  },
  db?: QueryRunner,
): Promise<SchoolIntegrationSummaryDto> {
  const runner = getDb(db);
  const existing = await loadSchoolIntegration(params.schoolId, params.channel, runner);

  const mergedCreds: DecryptedChannelCredentials = params.clearCredentials
    ? {}
    : { ...existing.credentials };
  if (params.credentials && !params.clearCredentials) {
    for (const [k, v] of Object.entries(params.credentials)) {
      if (typeof v === 'string' && v.trim().length > 0) {
        (mergedCreds as Record<string, string>)[k] = v.trim();
      }
    }
  }

  const hasAnyCreds = Object.values(mergedCreds).some(
    (v) => typeof v === 'string' && v.trim().length > 0,
  );
  const encrypted = hasAnyCreds ? encryptSecret(JSON.stringify(mergedCreds)) : null;

  const mergedConfig: SchoolIntegrationConfigDto = {
    ...existing.config,
    ...(params.config ?? {}),
  };

  const monthlyMessageLimit = Math.max(
    0,
    Math.min(100000, Math.round(params.monthlyMessageLimit ?? existing.monthlyMessageLimit)),
  );
  const monthlyCostLimitEur = Math.max(
    0,
    Math.min(100000, Number((params.monthlyCostLimitEur ?? existing.monthlyCostLimitEur).toFixed(2))),
  );
  const estimatedCostPerMessageEur = Math.max(
    0,
    Math.min(
      5,
      Number((params.estimatedCostPerMessageEur ?? existing.estimatedCostPerMessageEur).toFixed(4)),
    ),
  );

  await runner.query(
    `INSERT INTO school_integrations (
       school_id, channel, provider, is_enabled, credentials_encrypted, config_json,
       monthly_message_limit, monthly_cost_limit_eur, estimated_cost_per_message_eur,
       created_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, NOW(), NOW())
     ON CONFLICT (school_id, channel)
     DO UPDATE SET
       provider = EXCLUDED.provider,
       is_enabled = EXCLUDED.is_enabled,
       credentials_encrypted = EXCLUDED.credentials_encrypted,
       config_json = EXCLUDED.config_json,
       monthly_message_limit = EXCLUDED.monthly_message_limit,
       monthly_cost_limit_eur = EXCLUDED.monthly_cost_limit_eur,
       estimated_cost_per_message_eur = EXCLUDED.estimated_cost_per_message_eur,
       updated_at = NOW()`,
    [
      params.schoolId,
      params.channel,
      params.provider,
      params.isEnabled,
      encrypted,
      JSON.stringify(mergedConfig),
      monthlyMessageLimit,
      monthlyCostLimitEur,
      estimatedCostPerMessageEur,
    ],
  );

  const overview = await getSchoolIntegrationsOverview(params.schoolId, runner);
  return overview.find((item) => item.channel === params.channel)!;
}

export async function checkMonthlyChannelQuota(
  loaded: LoadedSchoolIntegration,
  db?: QueryRunner,
): Promise<{
  allowed: boolean;
  reason?: string;
  sentCount: number;
  estimatedCostEur: number;
}> {
  const usage = await getMonthlyChannelUsage(loaded.schoolId, loaded.channel, db);
  if (loaded.monthlyMessageLimit > 0 && usage.sentCount >= loaded.monthlyMessageLimit) {
    return {
      allowed: false,
      reason: `Monatslimit (${usage.sentCount}/${loaded.monthlyMessageLimit} Nachrichten) erreicht.`,
      ...usage,
    };
  }
  if (
    loaded.monthlyCostLimitEur > 0 &&
    usage.estimatedCostEur + loaded.estimatedCostPerMessageEur > loaded.monthlyCostLimitEur + 0.0001
  ) {
    return {
      allowed: false,
      reason: `Monats-Kostenlimit (${usage.estimatedCostEur.toFixed(2)} € / ${loaded.monthlyCostLimitEur.toFixed(2)} €) erreicht.`,
      ...usage,
    };
  }
  return { allowed: true, ...usage };
}

export async function recordNotificationLog(
  entry: {
    schoolId: string;
    userId?: string | null;
    lessonId?: string | null;
    jobId?: string | null;
    eventType: NotificationEventType;
    channel: MessagingChannel;
    provider: string;
    status: NotificationLogStatus;
    providerMessageId?: string | null;
    recipientHash?: string | null;
    language?: SupportedLanguage;
    estimatedCostEur?: number;
    errorMessage?: string | null;
    metadata?: Record<string, unknown>;
    sentAt?: Date | null;
    deliveredAt?: Date | null;
    readAt?: Date | null;
  },
  db?: QueryRunner,
): Promise<string | null> {
  const runner = getDb(db);
  try {
    const res = await runner.query(
      `INSERT INTO notification_logs (
         school_id, user_id, lesson_id, job_id, event_type, channel, provider,
         status, provider_message_id, recipient_hash, language, estimated_cost_eur,
         error_message, metadata, sent_at, delivered_at, read_at, created_at, updated_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,NOW(),NOW())
       RETURNING id`,
      [
        entry.schoolId,
        entry.userId ?? null,
        entry.lessonId ?? null,
        entry.jobId ?? null,
        entry.eventType,
        entry.channel,
        entry.provider,
        entry.status,
        entry.providerMessageId ?? null,
        entry.recipientHash ?? null,
        entry.language ?? 'de',
        Number((entry.estimatedCostEur ?? 0).toFixed(4)),
        entry.errorMessage ?? null,
        JSON.stringify(entry.metadata ?? {}),
        entry.sentAt ? entry.sentAt.toISOString() : entry.status === 'sent' ? new Date().toISOString() : null,
        entry.deliveredAt ? entry.deliveredAt.toISOString() : null,
        entry.readAt ? entry.readAt.toISOString() : null,
      ],
    );
    return res.rows[0]?.id ? String(res.rows[0].id) : null;
  } catch {
    return null;
  }
}

export async function listSchoolNotificationLogs(
  schoolId: string,
  options?: {
    channel?: MessagingChannel | null;
    status?: NotificationLogStatus | null;
    limit?: number;
  },
  db?: QueryRunner,
): Promise<{
  logs: NotificationLogDto[];
  monthlySummary: {
    totalSent: number;
    totalDelivered: number;
    totalRead: number;
    totalFailed: number;
    whatsappCount: number;
    smsCount: number;
    webPushCount: number;
    emailCount: number;
    estimatedCostEur: number;
  };
}> {
  const runner = getDb(db);
  const limit = Math.max(1, Math.min(200, Math.round(options?.limit ?? 60)));
  try {
    const filters: string[] = ['l.school_id = $1'];
    const params: unknown[] = [schoolId];
    if (options?.channel) {
      params.push(options.channel);
      filters.push(`l.channel = $${params.length}`);
    }
    if (options?.status) {
      params.push(options.status);
      filters.push(`l.status = $${params.length}`);
    }
    params.push(limit);

    const [logsRes, summaryRes] = await Promise.all([
      runner.query(
        `SELECT l.*, u.full_name AS user_name
           FROM notification_logs l
           LEFT JOIN users u ON u.id = l.user_id
          WHERE ${filters.join(' AND ')}
          ORDER BY l.created_at DESC
          LIMIT $${params.length}`,
        params,
      ),
      runner.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'sent')::int AS sent_count,
           COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered_count,
           COUNT(*) FILTER (WHERE status = 'read')::int AS read_count,
           COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count,
           COUNT(*) FILTER (WHERE channel = 'whatsapp' AND status IN ('sent','delivered','read'))::int AS wa_count,
           COUNT(*) FILTER (WHERE channel = 'sms' AND status IN ('sent','delivered','read'))::int AS sms_count,
           COUNT(*) FILTER (WHERE channel = 'web_push' AND status IN ('sent','delivered','read'))::int AS push_count,
           COUNT(*) FILTER (WHERE channel = 'email' AND status IN ('sent','delivered','read'))::int AS email_count,
           COALESCE(SUM(estimated_cost_eur) FILTER (WHERE status IN ('sent','delivered','read')), 0)::float8 AS total_cost_eur
         FROM notification_logs
        WHERE school_id = $1
          AND created_at >= date_trunc('month', NOW())`,
        [schoolId],
      ),
    ]);

    const logs: NotificationLogDto[] = logsRes.rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      userId: r.user_id ? String(r.user_id) : null,
      userName: r.user_name ? String(r.user_name) : null,
      lessonId: r.lesson_id ? String(r.lesson_id) : null,
      jobId: r.job_id ? String(r.job_id) : null,
      eventType: r.event_type as NotificationEventType,
      channel: r.channel as MessagingChannel,
      provider: String(r.provider),
      status: r.status as NotificationLogStatus,
      providerMessageId: r.provider_message_id ? String(r.provider_message_id) : null,
      recipientHash: r.recipient_hash ? String(r.recipient_hash) : null,
      language: normalizeSupportedLanguage(r.language),
      estimatedCostEur: Number(r.estimated_cost_eur ?? 0),
      errorMessage: r.error_message ? String(r.error_message) : null,
      metadata: (r.metadata as Record<string, unknown>) ?? {},
      sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
      deliveredAt: r.delivered_at ? new Date(r.delivered_at).toISOString() : null,
      readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));

    const s = summaryRes.rows[0] ?? {};
    return {
      logs,
      monthlySummary: {
        totalSent: Number(s.sent_count ?? 0) + Number(s.delivered_count ?? 0) + Number(s.read_count ?? 0),
        totalDelivered: Number(s.delivered_count ?? 0) + Number(s.read_count ?? 0),
        totalRead: Number(s.read_count ?? 0),
        totalFailed: Number(s.failed_count ?? 0),
        whatsappCount: Number(s.wa_count ?? 0),
        smsCount: Number(s.sms_count ?? 0),
        webPushCount: Number(s.push_count ?? 0),
        emailCount: Number(s.email_count ?? 0),
        estimatedCostEur: Number(Number(s.total_cost_eur ?? 0).toFixed(4)),
      },
    };
  } catch {
    return {
      logs: [],
      monthlySummary: {
        totalSent: 0,
        totalDelivered: 0,
        totalRead: 0,
        totalFailed: 0,
        whatsappCount: 0,
        smsCount: 0,
        webPushCount: 0,
        emailCount: 0,
        estimatedCostEur: 0,
      },
    };
  }
}

export async function loadStudentMessagingPreferences(
  studentId: string,
  db?: QueryRunner,
): Promise<StudentMessagingPreferencesDto> {
  const runner = getDb(db);
  const fallback: StudentMessagingPreferencesDto = {
    hasPhone: false,
    phoneMasked: null,
    whatsappOptInStatus: 'none',
    whatsappOptInAt: null,
    whatsappOptOutAt: null,
    smsOptInStatus: 'none',
    smsOptInAt: null,
    smsOptOutAt: null,
    notificationChannelCascade: [...DEFAULT_CASCADE],
    notificationCascadeFallbackMinutes: 30,
    schoolWhatsappEnabled: false,
    schoolSmsEnabled: false,
  };
  try {
    const res = await runner.query(
      `SELECT phone, school_id,
              whatsapp_opt_in_status, whatsapp_opt_in_at, whatsapp_opt_out_at,
              sms_opt_in_status, sms_opt_in_at, sms_opt_out_at,
              notification_channel_cascade, notification_cascade_fallback_minutes
         FROM users
        WHERE id = $1
        LIMIT 1`,
      [studentId],
    );
    const row = res.rows[0];
    if (!row) return fallback;
    const e164 = normalizePhoneToE164(row.phone);
    let schoolWhatsappEnabled = false;
    let schoolSmsEnabled = false;
    if (row.school_id) {
      const [wa, sms] = await Promise.all([
        loadSchoolIntegration(String(row.school_id), 'whatsapp', runner),
        loadSchoolIntegration(String(row.school_id), 'sms', runner),
      ]);
      schoolWhatsappEnabled = wa.isEnabled && wa.configured;
      schoolSmsEnabled = sms.isEnabled && sms.configured;
    }

    return {
      hasPhone: Boolean(e164),
      phoneMasked: maskPhoneNumber(row.phone),
      whatsappOptInStatus: (row.whatsapp_opt_in_status ?? 'none') as MessagingOptInStatus,
      whatsappOptInAt: row.whatsapp_opt_in_at ? new Date(row.whatsapp_opt_in_at).toISOString() : null,
      whatsappOptOutAt: row.whatsapp_opt_out_at ? new Date(row.whatsapp_opt_out_at).toISOString() : null,
      smsOptInStatus: (row.sms_opt_in_status ?? 'none') as MessagingOptInStatus,
      smsOptInAt: row.sms_opt_in_at ? new Date(row.sms_opt_in_at).toISOString() : null,
      smsOptOutAt: row.sms_opt_out_at ? new Date(row.sms_opt_out_at).toISOString() : null,
      notificationChannelCascade: normalizeMessagingCascade(row.notification_channel_cascade),
      notificationCascadeFallbackMinutes: Math.max(
        5,
        Math.min(180, Number(row.notification_cascade_fallback_minutes ?? 30)),
      ),
      schoolWhatsappEnabled,
      schoolSmsEnabled,
    };
  } catch {
    return fallback;
  }
}

export async function updateStudentMessagingCascade(
  studentId: string,
  patch: {
    notificationChannelCascade?: MessagingChannel[];
    notificationCascadeFallbackMinutes?: number;
  },
  db?: QueryRunner,
): Promise<StudentMessagingPreferencesDto> {
  const runner = getDb(db);
  const current = await loadStudentMessagingPreferences(studentId, runner);
  const nextCascade = patch.notificationChannelCascade
    ? normalizeMessagingCascade(patch.notificationChannelCascade)
    : current.notificationChannelCascade;
  const nextFallbackMin = Math.max(
    5,
    Math.min(
      180,
      Math.round(
        patch.notificationCascadeFallbackMinutes ?? current.notificationCascadeFallbackMinutes,
      ),
    ),
  );

  await runner.query(
    `UPDATE users
        SET notification_channel_cascade = $1::text[],
            notification_cascade_fallback_minutes = $2,
            updated_at = NOW()
      WHERE id = $3`,
    [nextCascade, nextFallbackMin, studentId],
  );

  return loadStudentMessagingPreferences(studentId, runner);
}

export interface MultiChannelMessagePayload {
  eventType: NotificationEventType;
  language: SupportedLanguage;
  studentName: string;
  instructorName: string;
  schoolName?: string | null;
  lessonDate?: string;
  startTime?: string;
  endTime?: string;
  durationMin?: number;
  delayMinutes?: number;
  newExpectedStartTime?: string;
  category?: RideCategory;
  categoryLabel?: string;
  lessonTopic?: string | null;
  lessonTopicI18nKey?: string | null;
  pickupAddress?: string | null;
  offerToken?: string | null;
  optInConfirmToken?: string | null;
  note?: string | null;
}

export function buildLocalizedMultiChannelTexts(
  payload: MultiChannelMessagePayload,
  integrationConfig?: SchoolIntegrationConfigDto,
): {
  smsText: string;
  pushTitle: string;
  pushBody: string;
  whatsappTemplateName: string;
  whatsappTemplateParams: string[];
  targetUrl: string;
} {
  const lang = normalizeSupportedLanguage(payload.language);
  const firstName = payload.studentName.trim().split(/\s+/)[0] || payload.studentName.trim();
  const origin = getFrontendOrigin();
  const langSuffix = lang !== 'de' ? `&lang=${encodeURIComponent(lang)}` : '';
  const dateLabel = payload.lessonDate
    ? lang === 'de'
      ? formatWeekdayDateDe(payload.lessonDate)
      : formatWeekdayDateLocalized(payload.lessonDate, lang)
    : '';
  const timeRange =
    payload.startTime && payload.endTime
      ? `${payload.startTime}–${payload.endTime}`
      : payload.startTime ?? '';
  const pickup = payload.pickupAddress?.trim() || 'Treffpunkt laut Portal';
  const catLabel = payload.category
    ? translateRideCategory(payload.category, lang)
    : payload.categoryLabel ?? translateRideCategory('regular', lang);
  const topicLabel =
    translateLessonTopic(payload.lessonTopic, lang, payload.lessonTopicI18nKey) ?? '';

  if (payload.eventType === 'short_notice_offer' || payload.eventType === 'slot_swap_offer') {
    const deepLink =
      payload.eventType === 'short_notice_offer'
        ? `${origin}/?short_notice_offer=${encodeURIComponent(payload.offerToken ?? '')}${langSuffix}`
        : `${origin}/#/slot-swap-offer?token=${encodeURIComponent(payload.offerToken ?? '')}${langSuffix}`;
    const tplDefault =
      payload.eventType === 'short_notice_offer' ? 'irp_short_notice_offer' : 'irp_slot_swap_offer';
    const templateName =
      payload.eventType === 'short_notice_offer'
        ? integrationConfig?.templateShortNotice?.trim() || tplDefault
        : integrationConfig?.templateSlotSwap?.trim() || tplDefault;

    const smsByLang: Record<SupportedLanguage, string> = {
      de: `Hallo ${firstName}, spontan frei: ${dateLabel} ${timeRange} Uhr (${payload.instructorName}). Abholung: ${pickup}. Jetzt buchen: ${deepLink} · STOP zum Abmelden`,
      en: `Hi ${firstName}, lesson slot free: ${dateLabel} ${timeRange} (${payload.instructorName}). Pickup: ${pickup}. Book now: ${deepLink} · Reply STOP to opt out`,
      tr: `Merhaba ${firstName}, boş ders saati: ${dateLabel} ${timeRange} (${payload.instructorName}). Alış: ${pickup}. Hemen ayırt: ${deepLink} · STOP`,
      ar: `مرحباً ${firstName}، موعد شاغر مفاجئ: ${dateLabel} الساعة ${timeRange} (${payload.instructorName}). الاستلام: ${pickup}. للحجز: ${deepLink} · STOP`,
      ru: `Привет, ${firstName}! Свободное окно: ${dateLabel}, ${timeRange} (${payload.instructorName}). Посадка: ${pickup}. Бронь: ${deepLink} · STOP`,
      uk: `Вітаємо, ${firstName}! Вільний слот: ${dateLabel}, ${timeRange} (${payload.instructorName}). Посадка: ${pickup}. Бронювати: ${deepLink} · STOP`,
    };
    const pushTitleByLang: Record<SupportedLanguage, string> = {
      de: 'Freier Fahrtermin verfügbar!',
      en: 'Open driving lesson available!',
      tr: 'Boş direksiyon dersi açıldı!',
      ar: 'موعد قيادة شاغر متاح!',
      ru: 'Свободное занятие по вождению!',
      uk: 'Вільне заняття з водіння!',
    };
    return {
      smsText: smsByLang[lang],
      pushTitle: pushTitleByLang[lang],
      pushBody: `${dateLabel} · ${timeRange} · ${payload.instructorName}`,
      whatsappTemplateName: templateName,
      whatsappTemplateParams: [firstName, dateLabel, timeRange, pickup, deepLink],
      targetUrl: deepLink,
    };
  }

  if (payload.eventType === 'delay_notice') {
    const mins = Math.max(5, Number(payload.delayMinutes ?? 10));
    const eta = payload.newExpectedStartTime || payload.startTime || '';
    const portalLink = `${origin}/#/student${lang !== 'de' ? `?lang=${encodeURIComponent(lang)}` : ''}`;
    const noteSuffix = payload.note?.trim() ? ` (${payload.note.trim()})` : '';
    const smsByLang: Record<SupportedLanguage, string> = {
      de: `Info von ${payload.instructorName}: Verspätung ca. +${mins} Min.${eta ? ` (neu ca. ${eta} Uhr)` : ''}${noteSuffix}. ${portalLink}`,
      en: `Update from ${payload.instructorName}: approx. +${mins} min delay${eta ? ` (est. ${eta})` : ''}${noteSuffix}. ${portalLink}`,
      tr: `${payload.instructorName} bilgisi: yakl. +${mins} dk. gecikme${eta ? ` (yeni saat ~${eta})` : ''}${noteSuffix}. ${portalLink}`,
      ar: `تنبيه من ${payload.instructorName}: تأخير حوالي +${mins} دقيقة${eta ? ` (الوقت المتوقع ${eta})` : ''}${noteSuffix}. ${portalLink}`,
      ru: `Сообщение от ${payload.instructorName}: задержка ок. +${mins} мин.${eta ? ` (новое время ~${eta})` : ''}${noteSuffix}. ${portalLink}`,
      uk: `Повідомлення від ${payload.instructorName}: затримка бл. +${mins} хв.${eta ? ` (новий час ~${eta})` : ''}${noteSuffix}. ${portalLink}`,
    };
    const pushTitleByLang: Record<SupportedLanguage, string> = {
      de: `Verspätung: +${mins} Min.`,
      en: `Delay notice: +${mins} min`,
      tr: `Gecikme bilgisi: +${mins} dk.`,
      ar: `تنبيه تأخير: +${mins} دقيقة`,
      ru: `Задержка: +${mins} мин.`,
      uk: `Затримка: +${mins} хв.`,
    };
    return {
      smsText: smsByLang[lang],
      pushTitle: pushTitleByLang[lang],
      pushBody: `${payload.instructorName}${eta ? ` · ${eta}` : ''}${noteSuffix}`,
      whatsappTemplateName:
        integrationConfig?.templateDelayNotice?.trim() || 'irp_lesson_delay_notice',
      whatsappTemplateParams: [firstName, payload.instructorName, String(mins), eta || '-'],
      targetUrl: portalLink,
    };
  }

  if (payload.eventType === 'opt_in_confirmation') {
    const confirmLink = `${origin}/#/messaging-opt-in?token=${encodeURIComponent(
      payload.optInConfirmToken ?? '',
    )}${langSuffix}`;
    const smsByLang: Record<SupportedLanguage, string> = {
      de: `Fahrschulen RoutePilot: Bitte bestätige deine Benachrichtigungen: ${confirmLink} (Abmelden jederzeit mit STOP)`,
      en: `Fahrschulen RoutePilot: Please confirm your message notifications: ${confirmLink} (Reply STOP to opt out)`,
      tr: `Fahrschulen RoutePilot: Mesaj bildirimlerini onaylayın: ${confirmLink} (İptal için STOP)`,
      ar: `Fahrschulen RoutePilot: يرجى تأكيد تفعيل الإشعارات: ${confirmLink} (أرسل STOP للإلغاء)`,
      ru: `Fahrschulen RoutePilot: Подтвердите получение уведомлений: ${confirmLink} (Отписка: STOP)`,
      uk: `Fahrschulen RoutePilot: Підтвердьте отримання сповіщень: ${confirmLink} (Відписка: STOP)`,
    };
    return {
      smsText: smsByLang[lang],
      pushTitle: 'Opt-In',
      pushBody: smsByLang[lang],
      whatsappTemplateName:
        integrationConfig?.templateOptIn?.trim() || 'irp_messaging_opt_in',
      whatsappTemplateParams: [firstName, payload.schoolName || 'Fahrschulen RoutePilot', confirmLink],
      targetUrl: confirmLink,
    };
  }

  if (payload.eventType === 'test_message') {
    const portalLink = `${origin}/`;
    const msg = `Fahrschulen RoutePilot Test: Multi-Channel-Zustellung für ${payload.schoolName || 'Fahrschule'} ist aktiv.`;
    return {
      smsText: msg,
      pushTitle: 'RoutePilot Test',
      pushBody: msg,
      whatsappTemplateName:
        integrationConfig?.templateReminder24h?.trim() || 'irp_lesson_reminder_24h',
      whatsappTemplateParams: [firstName, dateLabel || 'Heute', timeRange || '10:00', pickup, portalLink],
      targetUrl: portalLink,
    };
  }

  // ride_reminder_24h / ride_reminder_2h
  const portalLink = `${origin}/#/student${lang !== 'de' ? `?lang=${encodeURIComponent(lang)}` : ''}`;
  const is2h = payload.eventType === 'ride_reminder_2h';
  const templateName = is2h
    ? integrationConfig?.templateReminder2h?.trim() || 'irp_lesson_reminder_2h'
    : integrationConfig?.templateReminder24h?.trim() || 'irp_lesson_reminder_24h';
  const smsByLang: Record<SupportedLanguage, string> = {
    de: is2h
      ? `RoutePilot: In ~2 Std. (${payload.startTime ?? ''} Uhr) Fahrstunde mit ${payload.instructorName}. Treffpunkt: ${pickup}. ${portalLink}`
      : `RoutePilot Erinnerung: ${dateLabel}, ${timeRange} Uhr mit ${payload.instructorName} (${catLabel}). Treffpunkt: ${pickup}. ${portalLink}`,
    en: is2h
      ? `RoutePilot: Lesson in ~2h (${payload.startTime ?? ''}) with ${payload.instructorName}. Pickup: ${pickup}. ${portalLink}`
      : `RoutePilot reminder: ${dateLabel}, ${timeRange} with ${payload.instructorName} (${catLabel}). Pickup: ${pickup}. ${portalLink}`,
    tr: is2h
      ? `RoutePilot: Yakl. 2 saat sonra (${payload.startTime ?? ''}) ${payload.instructorName} ile ders. Buluşma: ${pickup}. ${portalLink}`
      : `RoutePilot hatırlatma: ${dateLabel}, ${timeRange} · ${payload.instructorName} (${catLabel}). Alış: ${pickup}. ${portalLink}`,
    ar: is2h
      ? `RoutePilot: درس القيادة خلال ساعتين (${payload.startTime ?? ''}) مع ${payload.instructorName}. الاستلام: ${pickup}. ${portalLink}`
      : `تذكير RoutePilot: ${dateLabel} الساعة ${timeRange} مع ${payload.instructorName} (${catLabel}). الاستلام: ${pickup}. ${portalLink}`,
    ru: is2h
      ? `RoutePilot: Через ~2 ч. (${payload.startTime ?? ''}) занятие с ${payload.instructorName}. Место: ${pickup}. ${portalLink}`
      : `Напоминание RoutePilot: ${dateLabel}, ${timeRange} с ${payload.instructorName} (${catLabel}). Место: ${pickup}. ${portalLink}`,
    uk: is2h
      ? `RoutePilot: За ~2 год. (${payload.startTime ?? ''}) заняття з ${payload.instructorName}. Місце: ${pickup}. ${portalLink}`
      : `Нагадування RoutePilot: ${dateLabel}, ${timeRange} з ${payload.instructorName} (${catLabel}). Місце: ${pickup}. ${portalLink}`,
  };

  return {
    smsText: smsByLang[lang],
    pushTitle: is2h ? `Fahrstunde ${payload.startTime ?? ''}` : `Erinnerung: ${dateLabel}`,
    pushBody: `${timeRange} · ${payload.instructorName} · ${pickup}${topicLabel ? ` · ${topicLabel}` : ''}`,
    whatsappTemplateName: templateName,
    whatsappTemplateParams: [firstName, dateLabel, timeRange, pickup, portalLink],
    targetUrl: portalLink,
  };
}

export async function sendViaMetaWhatsAppCloud(
  req: ExternalSendRequest,
): Promise<ExternalSendResult> {
  if (testExternalSender) {
    return testExternalSender(req);
  }
  const accessToken = req.credentials.accessToken?.trim();
  const phoneNumberId = req.config.phoneNumberId?.trim();
  if (!accessToken || !phoneNumberId) {
    return {
      ok: false,
      providerMessageId: null,
      status: 'failed',
      errorMessage: 'Meta WhatsApp Cloud API Zugangsdaten oder Phone-Number-ID fehlen.',
    };
  }

  const version = (req.config.apiVersion?.trim() || 'v21.0').replace(/[^a-zA-Z0-9._-]/g, '');
  const toDigits = req.toE164.replace(/^\+/, '');
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`;
  const templateName = req.templateName?.trim() || 'irp_lesson_reminder_24h';
  const paramsList = (req.templateParams ?? []).filter((p) => p !== undefined && p !== null);

  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: toDigits,
    type: 'template',
    template: {
      name: templateName,
      language: { code: req.templateLanguage },
      ...(paramsList.length > 0
        ? {
            components: [
              {
                type: 'body',
                parameters: paramsList.map((txt) => ({ type: 'text', text: String(txt).slice(0, 500) })),
              },
            ],
          }
        : {}),
    },
  };

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const json = (await resp.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!resp.ok) {
      return {
        ok: false,
        providerMessageId: null,
        status: 'failed',
        errorMessage: json?.error?.message || `Meta API HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      providerMessageId: json?.messages?.[0]?.id ? String(json.messages[0].id) : null,
      status: 'sent',
      errorMessage: null,
    };
  } catch (err) {
    return {
      ok: false,
      providerMessageId: null,
      status: 'failed',
      errorMessage: err instanceof Error ? err.message : 'Meta WhatsApp Cloud Request fehlgeschlagen.',
    };
  }
}

export async function sendViaSmsGateway(
  req: ExternalSendRequest,
): Promise<ExternalSendResult> {
  if (testExternalSender) {
    return testExternalSender(req);
  }

  try {
    if (req.provider === 'seven_io') {
      const apiKey = req.credentials.apiKey?.trim();
      if (!apiKey) {
        return {
          ok: false,
          providerMessageId: null,
          status: 'failed',
          errorMessage: 'seven.io API-Key fehlt.',
        };
      }
      const resp = await fetch('https://gateway.seven.io/api/sms', {
        method: 'POST',
        headers: {
          'X-Api-Key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          to: req.toE164,
          text: req.text,
          from: req.config.senderId?.trim() || 'RoutePilot',
          json: 1,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        success?: string | number;
        messages?: Array<{ id?: string; success?: boolean }>;
        text?: string;
      };
      if (!resp.ok || String(json?.success) === '900') {
        return {
          ok: false,
          providerMessageId: null,
          status: 'failed',
          errorMessage: json?.text || `seven.io HTTP ${resp.status}`,
        };
      }
      return {
        ok: true,
        providerMessageId: json?.messages?.[0]?.id ? String(json.messages[0].id) : null,
        status: 'sent',
        errorMessage: null,
      };
    }

    if (req.provider === 'twilio_eu') {
      const accountSid = req.credentials.accountSid?.trim();
      const authToken = req.credentials.authToken?.trim();
      const from = req.config.senderId?.trim();
      if (!accountSid || !authToken || !from) {
        return {
          ok: false,
          providerMessageId: null,
          status: 'failed',
          errorMessage: 'Twilio EU Credentials oder Absender fehlen.',
        };
      }
      const subdomain = req.config.region === 'global' ? 'api.twilio.com' : 'api.ie1.twilio.com';
      const url = `https://${subdomain}/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
      const form = new URLSearchParams({
        To: req.toE164,
        From: from,
        Body: req.text,
      });
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const json = (await resp.json().catch(() => ({}))) as { sid?: string; message?: string };
      if (!resp.ok) {
        return {
          ok: false,
          providerMessageId: null,
          status: 'failed',
          errorMessage: json?.message || `Twilio EU HTTP ${resp.status}`,
        };
      }
      return {
        ok: true,
        providerMessageId: json?.sid ? String(json.sid) : null,
        status: 'sent',
        errorMessage: null,
      };
    }

    if (req.provider === 'sipgate') {
      const tokenId = req.credentials.tokenId?.trim();
      const tokenSecret = req.credentials.tokenSecret?.trim();
      if (!tokenId || !tokenSecret) {
        return {
          ok: false,
          providerMessageId: null,
          status: 'failed',
          errorMessage: 'Sipgate Token-ID oder Token fehlt.',
        };
      }
      const resp = await fetch('https://api.sipgate.com/v2/sessions/sms', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${tokenId}:${tokenSecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          smsId: req.config.senderId?.trim() || 's0',
          recipient: req.toE164,
          message: req.text,
        }),
      });
      if (!resp.ok) {
        return {
          ok: false,
          providerMessageId: null,
          status: 'failed',
          errorMessage: `Sipgate HTTP ${resp.status}`,
        };
      }
      return {
        ok: true,
        providerMessageId: null,
        status: 'sent',
        errorMessage: null,
      };
    }

    return {
      ok: false,
      providerMessageId: null,
      status: 'failed',
      errorMessage: `Unbekannter SMS-Provider: ${req.provider}`,
    };
  } catch (err) {
    return {
      ok: false,
      providerMessageId: null,
      status: 'failed',
      errorMessage: err instanceof Error ? err.message : 'SMS-Gateway Request fehlgeschlagen.',
    };
  }
}

export async function dispatchMultiChannelNotification(
  params: {
    schoolId: string;
    studentId: string;
    lessonId?: string | null;
    jobId?: string | null;
    mode: 'cascade' | 'broadcast';
    scheduleCascadeFallback?: boolean;
    skipEmailChannel?: boolean;
    alreadyDeliveredPush?: boolean;
    bypassOptInCheck?: boolean;
    cascadeOverride?: MessagingChannel[];
    message: MultiChannelMessagePayload;
  },
  options?: { db?: QueryRunner; now?: Date },
): Promise<{
  deliveredChannels: MessagingChannel[];
  skippedChannels: Array<{ channel: MessagingChannel; reason: string }>;
  fallbackScheduled: boolean;
}> {
  const runner = getDb(options?.db);
  const now = options?.now ?? new Date();
  const deliveredChannels: MessagingChannel[] = [];
  const skippedChannels: Array<{ channel: MessagingChannel; reason: string }> = [];
  let fallbackScheduled = false;

  const userRes = await runner
    .query(
      `SELECT id, full_name, phone, email, preferred_language,
              whatsapp_opt_in_status, sms_opt_in_status,
              notification_channel_cascade, notification_cascade_fallback_minutes
         FROM users
        WHERE id = $1
        LIMIT 1`,
      [params.studentId],
    )
    .catch(() => ({ rows: [] as Record<string, unknown>[] }));

  const stu = userRes.rows[0];
  if (!stu) {
    return {
      deliveredChannels,
      skippedChannels: [{ channel: 'whatsapp', reason: 'student_not_found' }],
      fallbackScheduled,
    };
  }

  const lang = normalizeSupportedLanguage(
    params.message.language ?? (stu.preferred_language as string | undefined),
  );
  const phoneE164 = normalizePhoneToE164(stu.phone ? String(stu.phone) : null);
  const recipientHash = phoneE164 ? hashRecipientForLog(phoneE164) : null;
  const waOptStatus = String(stu.whatsapp_opt_in_status ?? 'none') as MessagingOptInStatus;
  const smsOptStatus = String(stu.sms_opt_in_status ?? 'none') as MessagingOptInStatus;
  const cascade =
    params.cascadeOverride && params.cascadeOverride.length > 0
      ? normalizeMessagingCascade(params.cascadeOverride)
      : normalizeMessagingCascade(stu.notification_channel_cascade);
  const fallbackMinutes = Math.max(
    5,
    Math.min(180, Number(stu.notification_cascade_fallback_minutes ?? 30)),
  );

  const [waConfig, smsConfig] = await Promise.all([
    loadSchoolIntegration(params.schoolId, 'whatsapp', runner),
    loadSchoolIntegration(params.schoolId, 'sms', runner),
  ]);

  const attemptExternalChannel = async (
    channel: ExternalMessagingChannel,
  ): Promise<{ delivered: boolean; reason?: string }> => {
    const integration = channel === 'whatsapp' ? waConfig : smsConfig;
    const optStatus = channel === 'whatsapp' ? waOptStatus : smsOptStatus;

    if (!integration.isEnabled || !integration.configured) {
      return { delivered: false, reason: 'channel_disabled_or_unconfigured' };
    }
    if (!phoneE164) {
      return { delivered: false, reason: 'missing_valid_phone' };
    }
    if (!params.bypassOptInCheck && optStatus !== 'confirmed') {
      await recordNotificationLog(
        {
          schoolId: params.schoolId,
          userId: params.studentId,
          lessonId: params.lessonId ?? null,
          jobId: params.jobId ?? null,
          eventType: params.message.eventType,
          channel,
          provider: integration.provider,
          status: 'skipped_opt_out',
          recipientHash,
          language: lang,
          errorMessage: `Opt-In-Status: ${optStatus}`,
        },
        runner,
      );
      return { delivered: false, reason: `opt_in_${optStatus}` };
    }

    const quota = await checkMonthlyChannelQuota(integration, runner);
    if (!quota.allowed) {
      await recordNotificationLog(
        {
          schoolId: params.schoolId,
          userId: params.studentId,
          lessonId: params.lessonId ?? null,
          jobId: params.jobId ?? null,
          eventType: params.message.eventType,
          channel,
          provider: integration.provider,
          status: 'skipped_budget',
          recipientHash,
          language: lang,
          errorMessage: quota.reason ?? 'budget_exceeded',
        },
        runner,
      );
      return { delivered: false, reason: 'skipped_budget' };
    }

    const texts = buildLocalizedMultiChannelTexts(
      { ...params.message, language: lang },
      integration.config,
    );
    const sendReq: ExternalSendRequest = {
      schoolId: params.schoolId,
      channel,
      provider: integration.provider,
      toE164: phoneE164,
      text: texts.smsText,
      templateName: channel === 'whatsapp' ? texts.whatsappTemplateName : undefined,
      templateLanguage: lang,
      templateParams: channel === 'whatsapp' ? texts.whatsappTemplateParams : undefined,
      config: integration.config,
      credentials: integration.credentials,
      metadata: {
        eventType: params.message.eventType,
        lessonId: params.lessonId ?? null,
      },
    };

    const res =
      channel === 'whatsapp'
        ? await sendViaMetaWhatsAppCloud(sendReq)
        : await sendViaSmsGateway(sendReq);

    await recordNotificationLog(
      {
        schoolId: params.schoolId,
        userId: params.studentId,
        lessonId: params.lessonId ?? null,
        jobId: params.jobId ?? null,
        eventType: params.message.eventType,
        channel,
        provider: integration.provider,
        status: res.ok ? 'sent' : 'failed',
        providerMessageId: res.providerMessageId,
        recipientHash,
        language: lang,
        estimatedCostEur: res.ok ? integration.estimatedCostPerMessageEur : 0,
        errorMessage: res.errorMessage ?? null,
        metadata: {
          templateName: channel === 'whatsapp' ? texts.whatsappTemplateName : undefined,
        },
      },
      runner,
    );

    return {
      delivered: res.ok,
      reason: res.ok ? undefined : res.errorMessage ?? 'send_failed',
    };
  };

  const attemptWebPushChannel = async (): Promise<{ delivered: boolean; reason?: string }> => {
    if (params.alreadyDeliveredPush) {
      return { delivered: true };
    }
    const vapid = getVapidConfig();
    if (!vapid.configured) {
      return { delivered: false, reason: 'vapid_not_configured' };
    }
    const texts = buildLocalizedMultiChannelTexts({ ...params.message, language: lang });
    const pushRes = await dispatchPushToUserSubscriptions({
      userId: params.studentId,
      payload: {
        title: texts.pushTitle,
        body: texts.pushBody,
        icon: './icons/icon-192-v2.png',
        badge: './icons/icon-192-v2.png',
        tag: `irp-mc-${params.message.eventType}-${params.lessonId ?? params.studentId}`,
        data: {
          type:
            params.message.eventType === 'ride_reminder_2h'
              ? 'ride_reminder_2h'
              : params.message.eventType === 'slot_swap_offer'
                ? 'slot_swap_offer'
                : 'ride_reminder_24h',
          ...(params.lessonId ? { ride_id: params.lessonId } : {}),
          ...(params.message.lessonDate ? { date: params.message.lessonDate } : {}),
          target_url: texts.targetUrl,
        },
      },
      vapidConfig: vapid,
      db: runner,
    }).catch(() => ({
      totalDevices: 0,
      sentCount: 0,
      expiredCleanedCount: 0,
      failedCount: 0,
      lastError: null,
    }));

    if (pushRes.sentCount > 0) {
      await recordNotificationLog(
        {
          schoolId: params.schoolId,
          userId: params.studentId,
          lessonId: params.lessonId ?? null,
          jobId: params.jobId ?? null,
          eventType: params.message.eventType,
          channel: 'web_push',
          provider: 'web_push',
          status: 'sent',
          language: lang,
          estimatedCostEur: 0,
          metadata: { sentDevices: pushRes.sentCount },
        },
        runner,
      );
      return { delivered: true };
    }

    return {
      delivered: false,
      reason: pushRes.totalDevices === 0 ? 'no_push_subscription' : pushRes.lastError ?? 'push_failed',
    };
  };

  if (params.mode === 'broadcast') {
    const pushAttempt = await attemptWebPushChannel();
    if (pushAttempt.delivered && !params.alreadyDeliveredPush) {
      deliveredChannels.push('web_push');
    } else if (!pushAttempt.delivered) {
      skippedChannels.push({ channel: 'web_push', reason: pushAttempt.reason ?? 'skipped' });
    }

    const waAttempt = await attemptExternalChannel('whatsapp');
    if (waAttempt.delivered) {
      deliveredChannels.push('whatsapp');
    } else {
      skippedChannels.push({ channel: 'whatsapp', reason: waAttempt.reason ?? 'skipped' });
      const smsAttempt = await attemptExternalChannel('sms');
      if (smsAttempt.delivered) {
        deliveredChannels.push('sms');
      } else {
        skippedChannels.push({ channel: 'sms', reason: smsAttempt.reason ?? 'skipped' });
      }
    }

    return { deliveredChannels, skippedChannels, fallbackScheduled };
  }

  // Cascade mode
  for (let i = 0; i < cascade.length; i += 1) {
    const ch = cascade[i];
    if (ch === 'web_push') {
      const pushRes = await attemptWebPushChannel();
      if (pushRes.delivered) {
        deliveredChannels.push('web_push');
        if (params.scheduleCascadeFallback) {
          const hasNextConfirmedExternal = cascade.slice(i + 1).some(
            (nextCh) =>
              (nextCh === 'whatsapp' &&
                waConfig.isEnabled &&
                waConfig.configured &&
                waOptStatus === 'confirmed') ||
              (nextCh === 'sms' &&
                smsConfig.isEnabled &&
                smsConfig.configured &&
                smsOptStatus === 'confirmed'),
          );
          if (hasNextConfirmedExternal && phoneE164) {
            const fallbackAt = new Date(now.getTime() + fallbackMinutes * 60_000);
            const idempotencyKey = `cascade_fallback:${params.message.eventType}:${params.studentId}:${params.lessonId ?? 'none'}:${fallbackAt.toISOString().slice(0, 16)}`;
            await runner
              .query(
                `INSERT INTO notification_jobs (
                   job_type, idempotency_key, instructor_id, student_id, lesson_id,
                   recipient_email, payload, scheduled_for, status, next_attempt_at
                 )
                 VALUES ('cascade_fallback', $1, NULL, $2, $3, $4, $5::jsonb, $6, 'pending', $6)
                 ON CONFLICT (idempotency_key) DO NOTHING`,
                [
                  idempotencyKey,
                  params.studentId,
                  params.lessonId ?? null,
                  String(stu.email ?? ''),
                  JSON.stringify({
                    schoolId: params.schoolId,
                    message: { ...params.message, language: lang },
                    preferredFallbackChannels: cascade.slice(i + 1).filter((c) => c === 'whatsapp' || c === 'sms'),
                  }),
                  fallbackAt.toISOString(),
                ],
              )
              .then(() => {
                fallbackScheduled = true;
              })
              .catch(() => {});
          }
        }
        break;
      }
      skippedChannels.push({ channel: 'web_push', reason: pushRes.reason ?? 'skipped' });
      continue;
    }

    if (ch === 'whatsapp' || ch === 'sms') {
      const extRes = await attemptExternalChannel(ch);
      if (extRes.delivered) {
        deliveredChannels.push(ch);
        break;
      }
      skippedChannels.push({ channel: ch, reason: extRes.reason ?? 'skipped' });
      continue;
    }

    if (ch === 'email') {
      if (params.skipEmailChannel) {
        skippedChannels.push({ channel: 'email', reason: 'handled_by_caller' });
      }
      break;
    }
  }

  return { deliveredChannels, skippedChannels, fallbackScheduled };
}

export async function requestStudentChannelOptIn(
  params: {
    studentId: string;
    schoolId: string;
    channel: ExternalMessagingChannel;
    ip?: string | null;
  },
  db?: QueryRunner,
): Promise<{
  ok: boolean;
  channel: ExternalMessagingChannel;
  status: MessagingOptInStatus;
  error?: string;
}> {
  const runner = getDb(db);
  const userRes = await runner.query(
    `SELECT u.id, u.full_name, u.phone, u.email, u.preferred_language, ds.name AS school_name
       FROM users u
       LEFT JOIN driving_schools ds ON ds.id = u.school_id
      WHERE u.id = $1 AND u.school_id = $2
      LIMIT 1`,
    [params.studentId, params.schoolId],
  );
  const stu = userRes.rows[0];
  if (!stu) {
    return { ok: false, channel: params.channel, status: 'none', error: 'Fahrschüler nicht gefunden.' };
  }
  const phoneE164 = normalizePhoneToE164(stu.phone);
  if (!phoneE164) {
    return {
      ok: false,
      channel: params.channel,
      status: 'none',
      error: 'Bitte hinterlege zuerst eine gültige Mobilnummer.',
    };
  }

  const integration = await loadSchoolIntegration(params.schoolId, params.channel, runner);
  if (!integration.isEnabled || !integration.configured) {
    return {
      ok: false,
      channel: params.channel,
      status: 'none',
      error: `Der Kanal ${params.channel === 'whatsapp' ? 'WhatsApp' : 'SMS'} ist in der Fahrschule noch nicht aktiviert.`,
    };
  }

  const rawToken = generateOpaqueToken(24);
  const tokenHash = hashOpaqueToken(rawToken);
  const colStatus = params.channel === 'whatsapp' ? 'whatsapp_opt_in_status' : 'sms_opt_in_status';
  const colHash = params.channel === 'whatsapp' ? 'whatsapp_opt_in_token_hash' : 'sms_opt_in_token_hash';

  await runner.query(
    `UPDATE users
        SET ${colStatus} = 'pending_confirmation',
            ${colHash} = $1,
            updated_at = NOW()
      WHERE id = $2`,
    [tokenHash, params.studentId],
  );

  const lang = normalizeSupportedLanguage(stu.preferred_language);
  const texts = buildLocalizedMultiChannelTexts(
    {
      eventType: 'opt_in_confirmation',
      language: lang,
      studentName: String(stu.full_name ?? 'Fahrschüler'),
      instructorName: '',
      schoolName: stu.school_name ? String(stu.school_name) : null,
      optInConfirmToken: rawToken,
    },
    integration.config,
  );

  const sendReq: ExternalSendRequest = {
    schoolId: params.schoolId,
    channel: params.channel,
    provider: integration.provider,
    toE164: phoneE164,
    text: texts.smsText,
    templateName: params.channel === 'whatsapp' ? texts.whatsappTemplateName : undefined,
    templateLanguage: lang,
    templateParams: params.channel === 'whatsapp' ? texts.whatsappTemplateParams : undefined,
    config: integration.config,
    credentials: integration.credentials,
  };
  const sendRes =
    params.channel === 'whatsapp'
      ? await sendViaMetaWhatsAppCloud(sendReq)
      : await sendViaSmsGateway(sendReq);

  await recordNotificationLog(
    {
      schoolId: params.schoolId,
      userId: params.studentId,
      eventType: 'opt_in_confirmation',
      channel: params.channel,
      provider: integration.provider,
      status: sendRes.ok ? 'sent' : 'failed',
      providerMessageId: sendRes.providerMessageId,
      recipientHash: hashRecipientForLog(phoneE164),
      language: lang,
      estimatedCostEur: sendRes.ok ? integration.estimatedCostPerMessageEur : 0,
      errorMessage: sendRes.errorMessage ?? null,
    },
    runner,
  );

  await recordSecurityAuditEvent({
    eventType: 'MESSAGING_OPT_IN_REQUESTED',
    userId: params.studentId,
    email: stu.email ? String(stu.email) : null,
    ip: params.ip,
    details: { schoolId: params.schoolId, channel: params.channel, sent: sendRes.ok },
  });

  return {
    ok: sendRes.ok,
    channel: params.channel,
    status: 'pending_confirmation',
    ...(sendRes.ok ? {} : { error: sendRes.errorMessage ?? 'Opt-In-Nachricht fehlgeschlagen.' }),
  };
}

export async function confirmStudentChannelOptInByToken(
  rawToken: string,
  ip?: string | null,
  db?: QueryRunner,
): Promise<{
  ok: boolean;
  channel?: ExternalMessagingChannel;
  userId?: string;
}> {
  const runner = getDb(db);
  const clean = rawToken.trim();
  if (!clean) return { ok: false };
  const tokenHash = hashOpaqueToken(clean);

  const res = await runner.query(
    `SELECT id, school_id, email, whatsapp_opt_in_token_hash, sms_opt_in_token_hash
       FROM users
      WHERE whatsapp_opt_in_token_hash = $1 OR sms_opt_in_token_hash = $1
      LIMIT 1`,
    [tokenHash],
  );
  const row = res.rows[0];
  if (!row) return { ok: false };

  const channel: ExternalMessagingChannel =
    row.whatsapp_opt_in_token_hash === tokenHash ? 'whatsapp' : 'sms';
  await confirmStudentChannelOptInDirect(String(row.id), channel, ip, runner);
  return { ok: true, channel, userId: String(row.id) };
}

export async function confirmStudentChannelOptInDirect(
  studentId: string,
  channel: ExternalMessagingChannel,
  ip?: string | null,
  db?: QueryRunner,
): Promise<StudentMessagingPreferencesDto> {
  const runner = getDb(db);
  const colStatus = channel === 'whatsapp' ? 'whatsapp_opt_in_status' : 'sms_opt_in_status';
  const colAt = channel === 'whatsapp' ? 'whatsapp_opt_in_at' : 'sms_opt_in_at';
  const colHash = channel === 'whatsapp' ? 'whatsapp_opt_in_token_hash' : 'sms_opt_in_token_hash';

  await runner.query(
    `UPDATE users
        SET ${colStatus} = 'confirmed',
            ${colAt} = NOW(),
            ${colHash} = NULL,
            updated_at = NOW()
      WHERE id = $1`,
    [studentId],
  );

  await recordSecurityAuditEvent({
    eventType: 'MESSAGING_OPT_IN_CONFIRMED',
    userId: studentId,
    ip,
    details: { channel },
  });

  return loadStudentMessagingPreferences(studentId, runner);
}

export async function optOutStudentChannel(
  studentId: string,
  channel: ExternalMessagingChannel,
  reason = 'portal_or_stop',
  ip?: string | null,
  db?: QueryRunner,
): Promise<StudentMessagingPreferencesDto> {
  const runner = getDb(db);
  const colStatus = channel === 'whatsapp' ? 'whatsapp_opt_in_status' : 'sms_opt_in_status';
  const colOutAt = channel === 'whatsapp' ? 'whatsapp_opt_out_at' : 'sms_opt_out_at';
  const colHash = channel === 'whatsapp' ? 'whatsapp_opt_in_token_hash' : 'sms_opt_in_token_hash';

  await runner.query(
    `UPDATE users
        SET ${colStatus} = 'opted_out',
            ${colOutAt} = NOW(),
            ${colHash} = NULL,
            updated_at = NOW()
      WHERE id = $1`,
    [studentId],
  );

  await recordSecurityAuditEvent({
    eventType: 'MESSAGING_OPT_OUT_RECORDED',
    userId: studentId,
    ip,
    details: { channel, reason },
  });

  return loadStudentMessagingPreferences(studentId, runner);
}

async function findStudentsByPhoneInSchool(
  schoolId: string,
  phoneE164: string,
  db: QueryRunner,
): Promise<Array<{ id: string; phone: string | null }>> {
  const res = await db.query(
    `SELECT id, phone
       FROM users
      WHERE school_id = $1 AND role = 'student' AND phone IS NOT NULL`,
    [schoolId],
  );
  return res.rows
    .filter((r) => normalizePhoneToE164(String(r.phone ?? '')) === phoneE164)
    .map((r) => ({ id: String(r.id), phone: String(r.phone ?? '') }));
}

export async function updateNotificationLogDeliveryStatus(
  providerMessageId: string,
  status: 'sent' | 'delivered' | 'read' | 'failed',
  errorMessage?: string | null,
  db?: QueryRunner,
): Promise<number> {
  if (!providerMessageId.trim()) return 0;
  const runner = getDb(db);
  const res = await runner.query(
    `UPDATE notification_logs
        SET status = $1,
            delivered_at = CASE WHEN $1 IN ('delivered', 'read') AND delivered_at IS NULL THEN NOW() ELSE delivered_at END,
            read_at = CASE WHEN $1 = 'read' AND read_at IS NULL THEN NOW() ELSE read_at END,
            error_message = COALESCE($2, error_message),
            updated_at = NOW()
      WHERE provider_message_id = $3`,
    [status, errorMessage ?? null, providerMessageId.trim()],
  );
  return Number(res.rowCount ?? 0);
}

export async function processWhatsAppWebhook(
  schoolId: string,
  payload: unknown,
  db?: QueryRunner,
): Promise<{ statusUpdates: number; inboundActions: number }> {
  const runner = getDb(db);
  let statusUpdates = 0;
  let inboundActions = 0;
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: Record<string, unknown> }> }> })?.entry;
  if (!Array.isArray(entries)) return { statusUpdates, inboundActions };

  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      const val = change.value ?? {};
      const statuses = val.statuses as
        | Array<{ id?: string; status?: string; errors?: Array<{ message?: string }> }>
        | undefined;
      if (Array.isArray(statuses)) {
        for (const st of statuses) {
          if (!st.id || !st.status) continue;
          const normStatus =
            st.status === 'read'
              ? 'read'
              : st.status === 'delivered'
                ? 'delivered'
                : st.status === 'failed'
                  ? 'failed'
                  : st.status === 'sent'
                    ? 'sent'
                    : null;
          if (!normStatus) continue;
          const errMsg = st.errors?.[0]?.message ?? null;
          statusUpdates += await updateNotificationLogDeliveryStatus(
            st.id,
            normStatus,
            errMsg,
            runner,
          );
        }
      }

      const messages = val.messages as
        | Array<{ from?: string; text?: { body?: string }; type?: string }>
        | undefined;
      if (Array.isArray(messages)) {
        for (const msg of messages) {
          const fromE164 = normalizePhoneToE164(msg.from ?? null);
          const bodyUpper = String(msg.text?.body ?? '').trim().toUpperCase();
          if (!fromE164 || !bodyUpper) continue;
          const matchedStudents = await findStudentsByPhoneInSchool(schoolId, fromE164, runner);
          if (/^(STOP|STOPP|ABMELDEN|UNSUBSCRIBE|IPTAL)$/.test(bodyUpper)) {
            for (const s of matchedStudents) {
              await optOutStudentChannel(s.id, 'whatsapp', `webhook:${bodyUpper}`, null, runner);
              inboundActions += 1;
            }
          } else if (/^(JA|YES|OK|BESTAETIGEN|BESTÄTIGEN|CONFIRM)$/.test(bodyUpper)) {
            for (const s of matchedStudents) {
              await confirmStudentChannelOptInDirect(s.id, 'whatsapp', null, runner);
              inboundActions += 1;
            }
          }
        }
      }
    }
  }

  return { statusUpdates, inboundActions };
}

export async function processSmsWebhook(
  schoolId: string,
  payload: Record<string, unknown>,
  db?: QueryRunner,
): Promise<{ statusUpdates: number; inboundActions: number }> {
  const runner = getDb(db);
  let statusUpdates = 0;
  let inboundActions = 0;

  const messageId = String(
    payload.MessageSid ?? payload.messageId ?? payload.id ?? '',
  ).trim();
  const rawStatus = String(
    payload.MessageStatus ?? payload.status ?? '',
  )
    .trim()
    .toLowerCase();

  if (messageId && rawStatus) {
    const mapped =
      rawStatus === 'delivered'
        ? 'delivered'
        : rawStatus === 'read'
          ? 'read'
          : rawStatus === 'failed' || rawStatus === 'undelivered'
            ? 'failed'
            : rawStatus === 'sent'
              ? 'sent'
              : null;
    if (mapped) {
      statusUpdates += await updateNotificationLogDeliveryStatus(
        messageId,
        mapped,
        payload.error ? String(payload.error) : null,
        runner,
      );
    }
  }

  const fromE164 = normalizePhoneToE164(
    String(payload.From ?? payload.sender ?? payload.from ?? ''),
  );
  const textUpper = String(payload.Body ?? payload.text ?? '')
    .trim()
    .toUpperCase();
  if (fromE164 && /^(STOP|STOPP|ABMELDEN|UNSUBSCRIBE|IPTAL)$/.test(textUpper)) {
    const matched = await findStudentsByPhoneInSchool(schoolId, fromE164, runner);
    for (const s of matched) {
      await optOutStudentChannel(s.id, 'sms', `sms_webhook:${textUpper}`, null, runner);
      inboundActions += 1;
    }
  }

  return { statusUpdates, inboundActions };
}
