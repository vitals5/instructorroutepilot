import { isIP } from 'node:net';
import { sendNotification } from 'web-push';
import { getPool } from '../db.js';
import type { PushSubscriptionDto, SupportedLanguage } from '../types.js';
import {
  formatWeekdayDateLocalized,
  getEmailBundle,
  normalizeSupportedLanguage,
} from './i18n.js';

export interface QueryRunner {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
}

export interface VapidConfig {
  configured: boolean;
  publicKey: string | null;
  privateKey: string | null;
  subject: string;
}

export interface WebPushPayloadData {
  type:
    | 'ride_cancelled'
    | 'test_push'
    | 'slot_swap_offer'
    | 'slot_swap_filled'
    | 'slot_request_created'
    | 'slot_request_booked'
    | 'ride_reminder_24h'
    | 'ride_reminder_2h'
    | 'ai_plan_completed'
    | 'ai_plan_failed';
  ride_id?: string;
  job_id?: string;
  slot_request_id?: string;
  date?: string;
  open_gap_filler?: boolean;
  standby_candidates_count?: number;
  instructor_id?: string;
  target_url?: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data: WebPushPayloadData;
}

export interface StoredPushSubscriptionRow {
  id: string;
  user_id: string;
  school_id: string;
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
  device_label: string | null;
  is_active: boolean;
  last_used_at: Date | string | null;
  created_at: Date | string;
}

export type TestWebPushSender = (
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  },
  payloadJson: string,
  vapidConfig: VapidConfig,
) => Promise<{ statusCode: number } | void>;

let testWebPushSender: TestWebPushSender | null = null;

/**
 * Registers or clears an in-memory push transport override for automated tests.
 */
export function setWebPushSenderForTest(fn: TestWebPushSender | null): void {
  testWebPushSender = fn;
}

function getDb(runner?: QueryRunner): QueryRunner {
  return runner ?? getPool();
}

/**
 * Reads Web Push VAPID keys and subject from environment variables.
 */
export function getVapidConfig(): VapidConfig {
  const publicKey = (process.env.VAPID_PUBLIC_KEY ?? '').trim() || null;
  const privateKey = (process.env.VAPID_PRIVATE_KEY ?? '').trim() || null;
  const subject =
    (process.env.VAPID_SUBJECT ?? '').trim() || 'mailto:instructorroutepilot@vs-net.de';

  return {
    configured: Boolean(publicKey && privateKey),
    publicKey,
    privateKey,
    subject,
  };
}

/**
 * Validates that a browser push endpoint uses HTTPS and targets a public host.
 */
export function isValidPushEndpointUrl(endpoint: string): boolean {
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) return false;
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '::1' ||
    hostname === '0.0.0.0'
  ) {
    return false;
  }

  const ipType = isIP(hostname);
  if (ipType === 4) {
    const parts = hostname.split('.').map((p) => Number(p));
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return false;
    if (parts[0] === 169 && parts[1] === 254) return false;
    if (parts[0] === 192 && parts[1] === 168) return false;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false;
  } else if (ipType === 6) {
    if (hostname.startsWith('fc') || hostname.startsWith('fd') || hostname.startsWith('fe80')) {
      return false;
    }
  }

  return true;
}

/**
 * Derives a compact, privacy-friendly device label from a browser User-Agent string.
 */
export function deriveDeviceLabelFromUserAgent(userAgent?: string | null): string {
  const ua = (userAgent ?? '').trim();
  if (!ua) return 'Browser-Gerät';

  let os = '';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = '';
  if (/EdgA?|Edge/i.test(ua)) browser = 'Edge';
  else if (/FxiOS|Firefox/i.test(ua)) browser = 'Firefox';
  else if (/OPR|Opera/i.test(ua)) browser = 'Opera';
  else if (/CriOS|Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  if (browser && os) return `${browser} auf ${os}`;
  if (browser) return browser;
  if (os) return `Browser (${os})`;
  return 'Browser-Gerät';
}

function formatIsoDateDe(isoDate: string): string {
  const clean = isoDate.trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) return clean;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

/**
 * Builds a GDPR-minimized Web Push payload for student cancellations with no student PII.
 */
export function buildCancellationPushPayload(params: {
  rideId: string;
  instructorId?: string | null;
  lessonDate: string;
  startTime: string;
  endTime: string;
  standbyCandidateCount?: number;
  isBillable?: boolean;
}): WebPushPayload {
  const dateLabel = formatIsoDateDe(params.lessonDate);
  const start = params.startTime.trim().slice(0, 5);
  const end = params.endTime.trim().slice(0, 5);
  const standbySuffix =
    typeof params.standbyCandidateCount === 'number' && params.standbyCandidateCount > 0
      ? ` – ${params.standbyCandidateCount} passende Nachrücker bereit. Zum Nachrücker-Radar tippen.`
      : ' – Slot jetzt frei.';

  return {
    title: params.isBillable ? 'Kurzfristige Absage (Ausfall) in RoutePilot' : 'Termin-Storno in RoutePilot',
    body: `Fahrstunde am ${dateLabel} (${start}–${end} Uhr) wurde abgesagt${standbySuffix}`,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: `irp-cancel-${params.rideId}`,
    data: {
      type: 'ride_cancelled',
      ride_id: params.rideId,
      date: params.lessonDate.trim().slice(0, 10),
      open_gap_filler: true,
      ...(typeof params.standbyCandidateCount === 'number'
        ? { standby_candidates_count: params.standbyCandidateCount }
        : {}),
      ...(params.instructorId ? { instructor_id: params.instructorId } : {}),
    },
  };
}

/**
 * Builds a GDPR-minimized Web Push payload for student slot requests or instant open-slot bookings.
 */
export function buildSlotRequestPushPayload(params: {
  kind: 'created' | 'booked';
  slotRequestId?: string;
  rideId?: string;
  instructorId?: string | null;
  date: string;
  startTime: string;
  endTime: string;
}): WebPushPayload {
  const dateLabel = formatIsoDateDe(params.date);
  const start = params.startTime.trim().slice(0, 5);
  const end = params.endTime.trim().slice(0, 5);
  const targetUrl = `#/calendar?date=${encodeURIComponent(params.date.trim().slice(0, 10))}`;

  if (params.kind === 'booked') {
    return {
      title: 'Offener Slot gebucht',
      body: `Ein offener Buchungs-Slot am ${dateLabel} (${start}–${end} Uhr) wurde über das Schüler-Portal verbindlich gebucht.`,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: `irp-open-slot-${params.rideId ?? params.date}`,
      data: {
        type: 'slot_request_booked',
        ...(params.rideId ? { ride_id: params.rideId } : {}),
        date: params.date.trim().slice(0, 10),
        open_gap_filler: false,
        target_url: targetUrl,
        ...(params.instructorId ? { instructor_id: params.instructorId } : {}),
      },
    };
  }

  return {
    title: 'Neue Terminwunsch-Anfrage',
    body: `Neuer Terminwunsch für den ${dateLabel} (Zeitfenster ${start}–${end} Uhr) in der Dispositions-Inbox.`,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: `irp-slot-req-${params.slotRequestId ?? params.date}`,
    data: {
      type: 'slot_request_created',
      ...(params.slotRequestId ? { slot_request_id: params.slotRequestId } : {}),
      date: params.date.trim().slice(0, 10),
      open_gap_filler: false,
      target_url: targetUrl,
      ...(params.instructorId ? { instructor_id: params.instructorId } : {}),
    },
  };
}

/**
 * Builds a test push payload for verifying device delivery.
 */
export function buildTestPushPayload(): WebPushPayload {
  return {
    title: 'Test-Push – Fahrschulen RoutePilot',
    body: 'Push-Benachrichtigungen sind auf diesem Gerät aktiv. Bei Termin-Stornos wirst du sofort informiert.',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: 'irp-test-push',
    data: {
      type: 'test_push',
      open_gap_filler: false,
    },
  };
}

/**
 * Builds a localized GDPR-minimized reminder Web Push payload for a student.
 */
export function buildStudentReminderPushPayload(params: {
  stage: '24h' | '2h';
  lessonId: string;
  lessonDate: string;
  startTime: string;
  instructorName: string;
  pickupLabel?: string | null;
  language?: SupportedLanguage;
}): WebPushPayload {
  const lang = normalizeSupportedLanguage(params.language);
  const b = getEmailBundle(lang);
  const dateLabel = formatWeekdayDateLocalized(params.lessonDate, lang);
  const jobType = params.stage === '2h' ? 'ride_reminder_2h' : 'ride_reminder_24h';
  const pickupShort = String(params.pickupLabel ?? '').trim();

  if (lang === 'de') {
    const pickupText = pickupShort || 'Treffpunkt laut Portal';
    return {
      title:
        params.stage === '2h'
          ? `Fahrstunde in 2 Std. (${params.startTime} Uhr)`
          : `Erinnerung: Fahrstunde morgen (${params.startTime} Uhr)`,
      body: `${dateLabel} · ${params.instructorName} · Abholort: ${pickupText}`,
      icon: './icons/icon-192-v2.png',
      badge: './icons/icon-192-v2.png',
      tag: `irp-${jobType}-${params.lessonId}`,
      data: {
        type: jobType,
        ride_id: params.lessonId,
        date: params.lessonDate,
        target_url: '#/student',
      },
    };
  }

  const baseBody =
    params.stage === '2h'
      ? b.pushRem2h(params.startTime)
      : b.pushRem24h(dateLabel, params.startTime);
  const body = pickupShort
    ? `${baseBody} · ${b.pickupLabel}: ${pickupShort}`
    : baseBody;

  return {
    title: b.pushRemTitle,
    body,
    icon: './icons/icon-192-v2.png',
    badge: './icons/icon-192-v2.png',
    tag: `irp-${jobType}-${params.lessonId}`,
    data: {
      type: jobType,
      ride_id: params.lessonId,
      date: params.lessonDate,
      target_url: `#/student?lang=${encodeURIComponent(lang)}`,
    },
  };
}

/**
 * Builds a GDPR-minimized Web Push payload when a background AI planning job completes or fails.
 */
export function buildAiPlanJobPushPayload(params: {
  jobId: string;
  instructorId: string;
  status: 'completed' | 'failed';
  lessonsCount?: number;
  usedFallback?: boolean;
  rangeStart: string;
  rangeEnd: string;
}): WebPushPayload {
  const fromDe = formatIsoDateDe(params.rangeStart);
  const toDe = formatIsoDateDe(params.rangeEnd);
  const periodLabel = fromDe === toDe ? fromDe : `${fromDe}–${toDe}`;
  const targetUrl = `#/planner?jobId=${encodeURIComponent(params.jobId)}&instructorId=${encodeURIComponent(params.instructorId)}`;

  if (params.status === 'failed') {
    return {
      title: 'KI-Planung fehlgeschlagen',
      body: `Planungslauf (${periodLabel}) konnte nicht abgeschlossen werden. Tippen, um Details anzusehen.`,
      icon: './icons/icon-192-v2.png',
      badge: './icons/icon-192-v2.png',
      tag: `irp-ai-plan-${params.jobId}`,
      data: {
        type: 'ai_plan_failed',
        job_id: params.jobId,
        instructor_id: params.instructorId,
        open_gap_filler: false,
        target_url: targetUrl,
      },
    };
  }

  const count = Math.max(0, Math.round(params.lessonsCount ?? 0));
  const summaryBody = params.usedFallback
    ? `Plan (${periodLabel}) per lokalem Fallback erstellt (${count} Fahrstunden). Jetzt prüfen.`
    : count > 0
      ? `${count} Fahrstunde${count === 1 ? '' : 'n'} für ${periodLabel} vorgeschlagen. Jetzt prüfen & übernehmen.`
      : `Planungslauf (${periodLabel}) abgeschlossen. Ergebnis in der App ansehen.`;

  return {
    title: 'KI-Planung fertig',
    body: summaryBody,
    icon: './icons/icon-192-v2.png',
    badge: './icons/icon-192-v2.png',
    tag: `irp-ai-plan-${params.jobId}`,
    data: {
      type: 'ai_plan_completed',
      job_id: params.jobId,
      instructor_id: params.instructorId,
      open_gap_filler: false,
      target_url: targetUrl,
    },
  };
}

export function mapPushSubscriptionRow(r: StoredPushSubscriptionRow): PushSubscriptionDto {
  return {
    id: String(r.id),
    endpoint: String(r.endpoint),
    deviceLabel: String(r.device_label?.trim() || 'Browser-Gerät'),
    isActive: Boolean(r.is_active),
    lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listUserPushSubscriptions(
  userId: string,
  db: QueryRunner = getPool(),
): Promise<PushSubscriptionDto[]> {
  const res = await db.query(
    `SELECT id, user_id, school_id, endpoint, p256dh_key, auth_key, device_label,
            is_active, last_used_at, created_at
       FROM push_subscriptions
      WHERE user_id = $1 AND is_active = TRUE
      ORDER BY created_at DESC`,
    [userId],
  );
  return res.rows.map((r) => mapPushSubscriptionRow(r as StoredPushSubscriptionRow));
}

export async function sendWebPushToSubscription(
  subscription: {
    endpoint: string;
    p256dhKey: string;
    authKey: string;
  },
  payload: WebPushPayload,
  vapidConfig: VapidConfig = getVapidConfig(),
): Promise<{ ok: boolean; expired: boolean; statusCode?: number; errorMessage?: string }> {
  if (!vapidConfig.configured || !vapidConfig.publicKey || !vapidConfig.privateKey) {
    return {
      ok: false,
      expired: false,
      errorMessage: 'Web Push VAPID-Schlüssel sind auf dem Server nicht konfiguriert.',
    };
  }

  const pushSub = {
    endpoint: subscription.endpoint,
    keys: {
      p256dh: subscription.p256dhKey,
      auth: subscription.authKey,
    },
  };
  const bodyJson = JSON.stringify(payload);

  try {
    if (testWebPushSender) {
      await testWebPushSender(pushSub, bodyJson, vapidConfig);
      return { ok: true, expired: false, statusCode: 201 };
    }

    const res = await sendNotification(pushSub, bodyJson, {
      vapidDetails: {
        subject: vapidConfig.subject,
        publicKey: vapidConfig.publicKey,
        privateKey: vapidConfig.privateKey,
      },
      TTL: 3600,
      urgency: 'high',
    });
    return { ok: true, expired: false, statusCode: res.statusCode };
  } catch (err) {
    const statusCode =
      typeof (err as { statusCode?: unknown })?.statusCode === 'number'
        ? ((err as { statusCode: number }).statusCode)
        : undefined;
    const message = err instanceof Error ? err.message : String(err);
    const expired = statusCode === 404 || statusCode === 410;
    return {
      ok: false,
      expired,
      statusCode,
      errorMessage: statusCode ? `HTTP ${statusCode}: ${message}` : message,
    };
  }
}

export interface DispatchUserPushResult {
  totalDevices: number;
  sentCount: number;
  expiredCleanedCount: number;
  failedCount: number;
  lastError: string | null;
}

/**
 * Sends a Web Push notification to all active devices (or one selected device) of a user,
 * automatically cleaning up 404/410 expired push subscriptions.
 */
export async function dispatchPushToUserSubscriptions(params: {
  userId: string;
  payload: WebPushPayload;
  subscriptionId?: string;
  db?: QueryRunner;
  vapidConfig?: VapidConfig;
}): Promise<DispatchUserPushResult> {
  const db = getDb(params.db);
  const vapidConfig = params.vapidConfig ?? getVapidConfig();

  const rowsRes = params.subscriptionId
    ? await db.query(
        `SELECT id, user_id, school_id, endpoint, p256dh_key, auth_key, device_label,
                is_active, last_used_at, created_at
           FROM push_subscriptions
          WHERE id = $1 AND user_id = $2 AND is_active = TRUE`,
        [params.subscriptionId, params.userId],
      )
    : await db.query(
        `SELECT id, user_id, school_id, endpoint, p256dh_key, auth_key, device_label,
                is_active, last_used_at, created_at
           FROM push_subscriptions
          WHERE user_id = $1 AND is_active = TRUE
          ORDER BY created_at DESC`,
        [params.userId],
      );

  const subs = rowsRes.rows as StoredPushSubscriptionRow[];
  const result: DispatchUserPushResult = {
    totalDevices: subs.length,
    sentCount: 0,
    expiredCleanedCount: 0,
    failedCount: 0,
    lastError: null,
  };

  for (const sub of subs) {
    const sendRes = await sendWebPushToSubscription(
      {
        endpoint: String(sub.endpoint),
        p256dhKey: String(sub.p256dh_key),
        authKey: String(sub.auth_key),
      },
      params.payload,
      vapidConfig,
    );

    if (sendRes.ok) {
      result.sentCount += 1;
      await db.query(
        'UPDATE push_subscriptions SET last_used_at = NOW() WHERE id = $1',
        [sub.id],
      );
    } else if (sendRes.expired) {
      result.expiredCleanedCount += 1;
      await db.query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id]);
    } else {
      result.failedCount += 1;
      result.lastError = sendRes.errorMessage ?? 'Unbekannter Push-Fehler';
    }
  }

  return result;
}
