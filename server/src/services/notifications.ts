import { createHash } from 'node:crypto';
import { getPool } from '../db.js';
import type { LessonStatus, RideCategory, SupportedLanguage } from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import { signReminderUnsubscribeToken } from './crypto.js';
import {
  addDays,
  berlinLocalToUtcDate,
  formatWeekdayDateDe,
  minutesToTime,
  normalizePgTime,
  timeToMinutes,
} from './dateUtils.js';
import { formatWeekdayDateLocalized, loadUserPreferredLanguage } from './i18n.js';
import { getBerlinTodayIso } from './lessonStatus.js';
import {
  dispatchMultiChannelNotification,
  type MultiChannelMessagePayload,
} from './notificationDispatcher.js';
import {
  describeSmtpError,
  sendPracticalExamReminderEmail,
  sendRideCancelledEmail,
  sendRideCreatedEmail,
  sendRideReassignedEmail,
  sendRideReminderEmail,
  sendShortNoticeOfferEmail,
  sendSlotSwapOfferEmail,
  sendStudentCancellationAlertEmail,
  sendWeeklyAvailabilityReminderEmail,
  sendWeeklyInstructorBriefingEmail,
  sendWeeklyPlanPublishedEmail,
  type WeeklyBriefingEmailDayRow,
  type WeeklyPlanEmailLessonItem,
} from './mailer.js';
import { getEffectiveSmtpConfig } from './smtpSettings.js';
import { isRideActiveStatus, RIDE_CATEGORY_LABELS } from './trainingRules.js';
import {
  buildCancellationPushPayload,
  buildStudentReminderPushPayload,
  dispatchPushToUserSubscriptions,
  getVapidConfig,
} from './webPush.js';

export interface QueryRunner {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
}

interface PoolLike extends QueryRunner {
  connect?: () => Promise<{
    query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
    release: () => void;
  }>;
}

const SHORT_NOTICE_REMINDER_MIN_MINUTES = 60;
const PAST_LEAD_GRACE_MS = 2 * 60 * 1000;
const WORKER_INTERVAL_MS = 60 * 1000;
const DEFAULT_BATCH_LIMIT = 25;
const DEFAULT_SEND_DELAY_MS = 120;

let workerTimer: NodeJS.Timeout | null = null;
let isWorkerRunning = false;
let rerunWorkerRequested = false;

function getDb(db?: QueryRunner): QueryRunner {
  return db ?? getPool();
}

function resolveLocalizedDateLabel(
  isoDate: string,
  fallbackLabel: unknown,
  lang: SupportedLanguage,
): string {
  const cleanIso = String(isoDate ?? '').trim();
  if (lang !== 'de' && /^\d{4}-\d{2}-\d{2}/.test(cleanIso)) {
    return formatWeekdayDateLocalized(cleanIso.slice(0, 10), lang);
  }
  const fb = typeof fallbackLabel === 'string' ? fallbackLabel.trim() : '';
  return fb || formatWeekdayDateLocalized(cleanIso, lang);
}

async function loadBuddyFirstNameForRideSafe(
  lessonId: string,
  db: QueryRunner,
): Promise<string | null> {
  try {
    const res = await db.query(
      `SELECT bs.full_name AS buddy_full_name
         FROM planned_rides r
         JOIN planned_rides br ON br.id = r.buddy_handover_ride_id
         JOIN users bs ON bs.id = br.student_id
        WHERE r.id = $1
        LIMIT 1`,
      [lessonId],
    );
    const fullName = String(res.rows[0]?.buddy_full_name ?? '').trim();
    if (!fullName) return null;
    return fullName.split(/\s+/)[0] || null;
  } catch {
    return null;
  }
}

export function isPermanentSmtpBounceError(err: unknown): boolean {
  const errObj = err as { responseCode?: number; code?: string; message?: string } | null;
  const responseCode = Number(errObj?.responseCode ?? 0);
  if ([550, 551, 553].includes(responseCode)) {
    return true;
  }
  const msg = String(errObj?.message ?? err ?? '');
  return /\b55[013]\b|5\.1\.[01]|user unknown|no such user|mailbox unavailable|recipient address rejected/i.test(
    msg,
  );
}

export function computeRetryBackoffMinutes(failedAttemptsCount: number): number {
  const table = [5, 15, 60];
  return table[Math.min(Math.max(0, failedAttemptsCount - 1), table.length - 1)] ?? 60;
}

function buildRideReminderIdempotencyKey(params: {
  lessonId: string;
  lessonDate: string;
  startTime: string;
  offsetHours: number;
  recipientEmail: string;
}): string {
  return `ride_reminder:${params.lessonId}:${params.lessonDate}:${params.startTime}:${params.offsetHours}:${params.recipientEmail.toLowerCase()}`;
}

export async function cancelRideReminderJobs(
  lessonId: string,
  reason = 'Termin geändert oder storniert',
  db?: QueryRunner,
): Promise<void> {
  const runner = getDb(db);
  await runner.query(
    `UPDATE notification_jobs
        SET status = 'cancelled',
            last_error = $2,
            updated_at = NOW()
      WHERE lesson_id = $1
        AND job_type = 'ride_reminder'
        AND status = 'pending'`,
    [lessonId, reason],
  );
  await runner
    .query(
      `UPDATE notification_jobs
          SET status = 'cancelled',
              last_error = $2,
              updated_at = NOW()
        WHERE lesson_id = $1
          AND job_type IN ('ride_reminder_24h', 'ride_reminder_2h')
          AND status = 'pending'`,
      [lessonId, reason],
    )
    .catch(() => {});
}

export async function cancelPendingRemindersForStudent(
  studentId: string,
  reason = 'Terminerinnerungen für Fahrschüler deaktiviert',
  db?: QueryRunner,
): Promise<void> {
  const runner = getDb(db);
  await runner.query(
    `UPDATE notification_jobs
        SET status = 'cancelled',
            last_error = $2,
            updated_at = NOW()
      WHERE student_id = $1
        AND job_type IN ('ride_reminder', 'practical_exam_reminder')
        AND status = 'pending'`,
    [studentId, reason],
  );
  await runner
    .query(
      `UPDATE notification_jobs
          SET status = 'cancelled',
              last_error = $2,
              updated_at = NOW()
        WHERE student_id = $1
          AND job_type IN ('ride_reminder_24h', 'ride_reminder_2h')
          AND status = 'pending'`,
      [studentId, reason],
    )
    .catch(() => {});
}

export async function cancelPracticalExamReminderJobs(
  params: { lessonId?: string; lessonIds?: string[]; studentId?: string },
  reason = 'Prüfungstermin geändert oder abgeschlossen',
  db?: QueryRunner,
): Promise<void> {
  const runner = getDb(db);
  if (params.lessonId) {
    await runner.query(
      `UPDATE notification_jobs
          SET status = 'cancelled',
              last_error = $2,
              updated_at = NOW()
        WHERE lesson_id = $1
          AND job_type = 'practical_exam_reminder'
          AND status = 'pending'`,
      [params.lessonId, reason],
    );
  }
  if (params.lessonIds && params.lessonIds.length > 0) {
    await runner.query(
      `UPDATE notification_jobs
          SET status = 'cancelled',
              last_error = $2,
              updated_at = NOW()
        WHERE lesson_id = ANY($1::uuid[])
          AND job_type = 'practical_exam_reminder'
          AND status = 'pending'`,
      [params.lessonIds, reason],
    );
  }
  if (params.studentId) {
    await runner.query(
      `UPDATE notification_jobs
          SET status = 'cancelled',
              last_error = $2,
              updated_at = NOW()
        WHERE student_id = $1
          AND job_type IN ('practical_exam_reminder', 'weekly_availability_reminder')
          AND status = 'pending'`,
      [params.studentId, reason],
    );
  }
}

export async function enqueuePracticalExamReminderJob(
  params: {
    instructorId: string;
    studentId: string;
    examRideId: string;
    studentName: string;
    studentEmail: string | null;
    studentIsActive: boolean;
    studentAccountStatus?: string | null;
    studentReminderEmailsEnabled?: boolean | null;
    instructorName: string;
    instructorRemindersEnabled?: boolean | null;
    schoolName?: string | null;
    examDate: string;
    examStartTime: string;
    examEndTime: string;
    examLocationLabel: string;
    examLocationAddress: string;
    vehicleLabel: string;
    licenseClass?: string | null;
    warmUpStartTime?: string | null;
    warmUpEndTime?: string | null;
    warmUpPickupLabel?: string | null;
    warmUpPickupAddress?: string | null;
    now?: Date;
  },
  db?: QueryRunner,
): Promise<{ action: 'scheduled' | 'skipped'; reason?: string; scheduledFor?: string }> {
  const runner = getDb(db);
  const now = params.now ?? new Date();
  const cleanEmail = String(params.studentEmail ?? '').trim().toLowerCase();
  if (
    !cleanEmail ||
    !params.studentIsActive ||
    params.studentAccountStatus === 'disabled' ||
    params.studentReminderEmailsEnabled === false ||
    params.instructorRemindersEnabled === false
  ) {
    return { action: 'skipped', reason: 'disabled_or_no_email' };
  }

  const examStartUtc = berlinLocalToUtcDate(params.examDate, params.examStartTime);
  if (!examStartUtc || examStartUtc.getTime() - now.getTime() < SHORT_NOTICE_REMINDER_MIN_MINUTES * 60 * 1000) {
    return { action: 'skipped', reason: 'short_notice' };
  }

  const prevDay = addDays(params.examDate, -1);
  const prevDayEveUtc = berlinLocalToUtcDate(prevDay, '17:00');
  const effectiveScheduledAt =
    prevDayEveUtc && prevDayEveUtc.getTime() > now.getTime() ? prevDayEveUtc : now;

  const idempotencyKey = `practical_exam_reminder:${params.examRideId}:${params.examDate}:${params.examStartTime}:${cleanEmail}`;
  const payload = {
    lessonId: params.examRideId,
    studentName: params.studentName,
    instructorName: params.instructorName,
    schoolName: params.schoolName ?? null,
    examDate: params.examDate,
    dateLabel: formatWeekdayDateDe(params.examDate),
    examStartTime: params.examStartTime,
    examEndTime: params.examEndTime,
    examLocationLabel: params.examLocationLabel,
    examLocationAddress: params.examLocationAddress,
    vehicleLabel: params.vehicleLabel,
    licenseClass: params.licenseClass ?? null,
    warmUpStartTime: params.warmUpStartTime ?? null,
    warmUpEndTime: params.warmUpEndTime ?? null,
    warmUpPickupLabel: params.warmUpPickupLabel ?? null,
    warmUpPickupAddress: params.warmUpPickupAddress ?? null,
  };

  await runner.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('practical_exam_reminder', $1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $7)
     ON CONFLICT (idempotency_key) DO UPDATE
       SET status = 'pending',
           payload = EXCLUDED.payload,
           scheduled_for = EXCLUDED.scheduled_for,
           next_attempt_at = EXCLUDED.next_attempt_at,
           last_error = NULL,
           updated_at = NOW()
     WHERE notification_jobs.status = 'cancelled'`,
    [
      idempotencyKey,
      params.instructorId,
      params.studentId,
      params.examRideId,
      cleanEmail,
      JSON.stringify(payload),
      effectiveScheduledAt.toISOString(),
    ],
  );

  return { action: 'scheduled', scheduledFor: effectiveScheduledAt.toISOString() };
}

export async function syncRideReminderJob(
  lessonId: string,
  options?: { db?: QueryRunner; now?: Date },
): Promise<{ action: 'scheduled' | 'cancelled' | 'skipped'; reason?: string; scheduledFor?: string }> {
  const db = getDb(options?.db);
  const now = options?.now ?? new Date();

  const { rows } = await db.query(
    `SELECT
       r.id AS lesson_id,
       r.instructor_id,
       r.student_id,
       to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
       r.start_time,
       r.end_time,
       r.duration_min,
       r.category,
       r.lesson_topic,
       r.pickup_label,
       r.pickup_address,
       r.dropoff_label,
       r.dropoff_address,
       r.status AS lesson_status,
       COALESCE(r.is_published, TRUE) AS is_published,
       COALESCE(v.code, '') AS vehicle_code,
       COALESCE(v.label, 'Ausbildungsfahrzeug') AS vehicle_label,
       s.full_name AS student_name,
       s.email AS student_email,
       s.is_active AS student_is_active,
       s.account_status AS student_account_status,
       s.reminder_emails_enabled,
       i.full_name AS instructor_name,
       i.reminders_master_enabled,
       i.reminder_offset_hours
     FROM planned_rides r
     JOIN users s ON s.id = r.student_id
     JOIN users i ON i.id = r.instructor_id
     LEFT JOIN vehicles v ON v.id = r.vehicle_id
     WHERE r.id = $1
     LIMIT 1`,
    [lessonId],
  );

  if (rows.length === 0) {
    await cancelRideReminderJobs(lessonId, 'Termin nicht mehr vorhanden', db);
    return { action: 'skipped', reason: 'not_found' };
  }

  const row = rows[0];
  const studentEmail = String(row.student_email ?? '').trim().toLowerCase();
  const lessonStatus = row.lesson_status as LessonStatus;

  if (!isRideActiveStatus(lessonStatus) || row.is_published === false) {
    await cancelRideReminderJobs(
      lessonId,
      row.is_published === false ? 'Termin noch im Entwurfsmodus' : `Terminstatus ist ${lessonStatus}`,
      db,
    );
    return { action: 'cancelled', reason: row.is_published === false ? 'unpublished_draft' : 'inactive_lesson_status' };
  }
  if (!row.student_is_active || row.student_account_status === 'disabled') {
    await cancelRideReminderJobs(lessonId, 'Schülerkonto deaktiviert', db);
    return { action: 'cancelled', reason: 'student_disabled' };
  }

  // Check v2.18.0 stage preferences (24h & 2h email + web push) with safe fallback to legacy single ride_reminder
  const stageRes = await db
    .query(
      `SELECT u.reminder_24h_enabled, u.reminder_2h_enabled, u.reminder_push_enabled,
              ds.reminder_24h_default_enabled, ds.reminder_2h_default_enabled,
              r.pickup_lat, r.pickup_lng
         FROM planned_rides r
         JOIN users u ON u.id = r.student_id
         LEFT JOIN driving_schools ds ON ds.id = COALESCE(r.school_id, u.school_id)
        WHERE r.id = $1
        LIMIT 1`,
      [lessonId],
    )
    .catch(() => ({ rows: [] as Record<string, unknown>[] }));

  const stageRow = stageRes.rows[0] as
    | {
        reminder_24h_enabled?: boolean | null;
        reminder_2h_enabled?: boolean | null;
        reminder_push_enabled?: boolean | null;
        reminder_24h_default_enabled?: boolean | null;
        reminder_2h_default_enabled?: boolean | null;
        pickup_lat?: number | null;
        pickup_lng?: number | null;
      }
    | undefined;
  if (stageRow) {
    const startTime = normalizePgTime(String(row.start_time));
    const lessonStartUtc = berlinLocalToUtcDate(String(row.lesson_date), startTime);
    if (!lessonStartUtc) {
      await cancelRideReminderJobs(lessonId, 'Ungültige Startzeit', db);
      return { action: 'skipped', reason: 'invalid_time' };
    }

    const wantEmail = Boolean(row.reminder_emails_enabled) && Boolean(studentEmail);
    const wantPush = Boolean(stageRow.reminder_push_enabled ?? true);
    if (!row.reminders_master_enabled || (!wantEmail && !wantPush)) {
      await cancelRideReminderJobs(lessonId, 'Erinnerungen deaktiviert oder kein Zustellkanal', db);
      return { action: 'cancelled', reason: 'reminders_disabled_or_no_channel' };
    }

    const enable24h = Boolean(
      stageRow.reminder_24h_enabled ?? stageRow.reminder_24h_default_enabled ?? true,
    );
    const enable2h = Boolean(
      stageRow.reminder_2h_enabled ?? stageRow.reminder_2h_default_enabled ?? false,
    );

    const msUntilLesson = lessonStartUtc.getTime() - now.getTime();
    if (msUntilLesson < 30 * 60 * 1000) {
      await cancelRideReminderJobs(lessonId, 'Weniger als 30 Minuten bis Terminbeginn', db);
      return { action: 'skipped', reason: 'short_notice' };
    }

    // Replace legacy single-reminder jobs so no duplicate mail fires alongside 24h/2h jobs
    await db
      .query(
        `UPDATE notification_jobs
            SET status = 'cancelled',
                last_error = 'Durch 24h/2h Erinnerungsstufen ersetzt',
                updated_at = NOW()
          WHERE lesson_id = $1
            AND job_type = 'ride_reminder'
            AND status = 'pending'`,
        [lessonId],
      )
      .catch(() => {});

    const pickupLat = stageRow.pickup_lat ?? null;
    const pickupLng = stageRow.pickup_lng ?? null;
    const pickupAddrStr = String(row.pickup_address ?? '').trim();
    const pickupNavUrl =
      typeof pickupLat === 'number' &&
      typeof pickupLng === 'number' &&
      Number.isFinite(pickupLat) &&
      Number.isFinite(pickupLng)
        ? `https://www.google.com/maps/search/?api=1&query=${pickupLat},${pickupLng}`
        : pickupAddrStr
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pickupAddrStr)}`
          : null;
    const buddyFirstName = await loadBuddyFirstNameForRideSafe(String(row.lesson_id), db);
    const basePayload = {
      ...buildStudentLessonEmailPayload(row),
      pickupLat,
      pickupLng,
      pickupNavUrl,
      wantEmail,
      wantPush,
      ...(buddyFirstName ? { buddyFirstName } : {}),
    };

    const recipientKey = studentEmail || `push-only:${row.student_id}`;
    const stages: Array<{
      jobType: 'ride_reminder_24h' | 'ride_reminder_2h';
      stageLabel: '24h' | '2h';
      enabled: boolean;
      leadMs: number;
      minRemainingMs: number;
    }> = [
      {
        jobType: 'ride_reminder_24h',
        stageLabel: '24h',
        enabled: enable24h,
        leadMs: 24 * 3600 * 1000,
        minRemainingMs: 180 * 60 * 1000,
      },
      {
        jobType: 'ride_reminder_2h',
        stageLabel: '2h',
        enabled: enable2h,
        leadMs: 2 * 3600 * 1000,
        minRemainingMs: 30 * 60 * 1000,
      },
    ];

    let scheduledAny: string | undefined;
    for (const st of stages) {
      const targetAt = new Date(lessonStartUtc.getTime() - st.leadMs);
      const canSchedule =
        st.enabled &&
        msUntilLesson >= st.minRemainingMs &&
        targetAt.getTime() >= now.getTime() - PAST_LEAD_GRACE_MS;

      if (!canSchedule) {
        await db.query(
          `UPDATE notification_jobs
              SET status = 'cancelled',
                  last_error = $3,
                  updated_at = NOW()
            WHERE lesson_id = $1
              AND job_type = $2
              AND status = 'pending'`,
          [
            lessonId,
            st.jobType,
            !st.enabled ? 'Stufe deaktiviert' : 'Vorlaufzeitfenster bereits verstrichen',
          ],
        );
        continue;
      }

      const effectiveAt = targetAt.getTime() < now.getTime() ? now : targetAt;
      const idempotencyKey = `${st.jobType}:${String(row.lesson_id)}:${String(row.lesson_date)}:${startTime}:${recipientKey}`;
      await db.query(
        `UPDATE notification_jobs
            SET status = 'cancelled',
                last_error = 'Durch aktualisierte Terminplanung ersetzt',
                updated_at = NOW()
          WHERE lesson_id = $1
            AND job_type = $2
            AND status = 'pending'
            AND idempotency_key <> $3`,
        [lessonId, st.jobType, idempotencyKey],
      );
      await db.query(
        `INSERT INTO notification_jobs (
           job_type, idempotency_key, instructor_id, student_id, lesson_id,
           recipient_email, payload, scheduled_for, status, next_attempt_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, 'pending', $8)
         ON CONFLICT (idempotency_key) DO UPDATE
           SET status = 'pending',
               payload = EXCLUDED.payload,
               scheduled_for = EXCLUDED.scheduled_for,
               next_attempt_at = EXCLUDED.next_attempt_at,
               last_error = NULL,
               updated_at = NOW()
         WHERE notification_jobs.status = 'cancelled'`,
        [
          st.jobType,
          idempotencyKey,
          row.instructor_id,
          row.student_id,
          row.lesson_id,
          recipientKey,
          JSON.stringify({ ...basePayload, reminderStage: st.stageLabel }),
          effectiveAt.toISOString(),
        ],
      );
      if (!scheduledAny) {
        scheduledAny = effectiveAt.toISOString();
      }
    }

    if (scheduledAny) {
      return { action: 'scheduled', scheduledFor: scheduledAny };
    }
    return { action: 'cancelled', reason: 'no_active_stage_in_window' };
  }

  if (!row.reminders_master_enabled || !row.reminder_emails_enabled || !studentEmail) {
    await cancelRideReminderJobs(lessonId, 'E-Mail-Erinnerung deaktiviert oder keine E-Mail-Adresse', db);
    return { action: 'cancelled', reason: 'reminders_disabled_or_no_email' };
  }

  const startTime = normalizePgTime(String(row.start_time));
  const offsetHours = Math.min(168, Math.max(1, Number(row.reminder_offset_hours ?? 12)));
  const lessonStartUtc = berlinLocalToUtcDate(String(row.lesson_date), startTime);

  if (!lessonStartUtc) {
    await cancelRideReminderJobs(lessonId, 'Ungültige Startzeit', db);
    return { action: 'skipped', reason: 'invalid_time' };
  }

  const msUntilLesson = lessonStartUtc.getTime() - now.getTime();
  if (msUntilLesson < SHORT_NOTICE_REMINDER_MIN_MINUTES * 60 * 1000) {
    await cancelRideReminderJobs(lessonId, 'Weniger als 60 Minuten bis Terminbeginn', db);
    return { action: 'skipped', reason: 'short_notice' };
  }

  const reminderAtUtc = new Date(lessonStartUtc.getTime() - offsetHours * 3600 * 1000);
  if (reminderAtUtc.getTime() < now.getTime() - PAST_LEAD_GRACE_MS) {
    await cancelRideReminderJobs(lessonId, 'Vorlaufzeitfenster bereits verstrichen', db);
    return { action: 'skipped', reason: 'past_lead_window' };
  }

  const effectiveScheduledAt = reminderAtUtc.getTime() < now.getTime() ? now : reminderAtUtc;
  const idempotencyKey = buildRideReminderIdempotencyKey({
    lessonId: String(row.lesson_id),
    lessonDate: String(row.lesson_date),
    startTime,
    offsetHours,
    recipientEmail: studentEmail,
  });

  await db.query(
    `UPDATE notification_jobs
        SET status = 'cancelled',
            last_error = 'Durch aktualisierte Terminplanung ersetzt',
            updated_at = NOW()
      WHERE lesson_id = $1
        AND job_type = 'ride_reminder'
        AND status = 'pending'
        AND idempotency_key <> $2`,
    [lessonId, idempotencyKey],
  );

  const buddyFirstName = await loadBuddyFirstNameForRideSafe(String(row.lesson_id), db);
  const payload = {
    ...buildStudentLessonEmailPayload(row),
    offsetHours,
    ...(buddyFirstName ? { buddyFirstName } : {}),
  };

  await db.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('ride_reminder', $1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $7)
     ON CONFLICT (idempotency_key) DO UPDATE
       SET status = 'pending',
           payload = EXCLUDED.payload,
           scheduled_for = EXCLUDED.scheduled_for,
           next_attempt_at = EXCLUDED.next_attempt_at,
           last_error = NULL,
           updated_at = NOW()
     WHERE notification_jobs.status = 'cancelled'`,
    [
      idempotencyKey,
      row.instructor_id,
      row.student_id,
      row.lesson_id,
      studentEmail,
      JSON.stringify(payload),
      effectiveScheduledAt.toISOString(),
    ],
  );

  return { action: 'scheduled', scheduledFor: effectiveScheduledAt.toISOString() };
}

function buildStudentLessonEmailPayload(row: Record<string, any>) {
  const startTime = normalizePgTime(String(row.start_time));
  const durationMin = Math.max(15, Number(row.duration_min ?? 45));
  const rawEnd = row.end_time ? normalizePgTime(String(row.end_time)) : '';
  const endTime = rawEnd || minutesToTime(timeToMinutes(startTime) + durationMin);
  const vehicleDisplay = row.vehicle_code
    ? `${row.vehicle_code} (${row.vehicle_label})`
    : String(row.vehicle_label || 'Ausbildungsfahrzeug');

  return {
    lessonId: String(row.lesson_id),
    lessonDate: String(row.lesson_date),
    dateLabel: formatWeekdayDateDe(String(row.lesson_date)),
    startTime,
    endTime,
    durationMin,
    category: row.category as RideCategory,
    categoryLabel: RIDE_CATEGORY_LABELS[row.category as RideCategory] ?? 'Fahrstunde',
    lessonTopic: row.lesson_topic ? String(row.lesson_topic).trim() : null,
    vehicleLabel: vehicleDisplay,
    pickupLabel: String(row.pickup_label ?? ''),
    pickupAddress: String(row.pickup_address ?? ''),
    dropoffLabel: String(row.dropoff_label ?? ''),
    dropoffAddress: String(row.dropoff_address ?? ''),
    studentName: String(row.student_name ?? 'Fahrschüler'),
    instructorName: String(row.instructor_name ?? 'Fahrlehrer'),
  };
}

function buildRideCreatedIdempotencyKey(params: {
  lessonId: string;
  recipientEmail: string;
}): string {
  return `ride_created:${params.lessonId}:${params.recipientEmail.toLowerCase()}`;
}

export async function cancelPendingCreatedNoticeJobs(
  lessonId: string,
  reason = 'Termin geändert oder storniert',
  db?: QueryRunner,
): Promise<void> {
  await getDb(db).query(
    `UPDATE notification_jobs
        SET status = 'cancelled',
            last_error = $2,
            updated_at = NOW()
      WHERE lesson_id = $1
        AND job_type = 'ride_created_notice'
        AND status = 'pending'`,
    [lessonId, reason],
  );
}

export async function cancelPendingNotificationJobsForLessons(
  lessonIds: string[],
  reason = 'KI-Plan rückgängig gemacht',
  db?: QueryRunner,
): Promise<number> {
  if (lessonIds.length === 0) return 0;
  const res = await getDb(db).query(
    `UPDATE notification_jobs
        SET status = 'cancelled',
            last_error = $2,
            updated_at = NOW()
      WHERE lesson_id = ANY($1::uuid[])
        AND status = 'pending'
      RETURNING id`,
    [lessonIds, reason],
  );
  return res.rows.length;
}

export async function enqueueRideCancelledNoticeFromSnapshot(
  params: {
    batchId: string;
    lessonId: string;
    instructorId: string;
    studentId: string;
    recipientEmail: string;
    studentName: string;
    instructorName: string;
    lessonDate: string;
    startTime: string;
    endTime: string;
    durationMin: number;
    category: RideCategory;
    vehicleLabel: string;
    pickupLabel: string;
    pickupAddress: string;
    reason?: string | null;
  },
  db?: QueryRunner,
  now = new Date(),
): Promise<{ queued: boolean }> {
  const cleanEmail = params.recipientEmail.trim().toLowerCase();
  if (!cleanEmail) return { queued: false };
  const idempotencyKey = `ride_cancelled_rollback:${params.batchId}:${params.lessonId}:${cleanEmail}`;
  const categoryLabel = RIDE_CATEGORY_LABELS[params.category] ?? 'Fahrstunde';
  const payload = {
    batchId: params.batchId,
    lessonId: params.lessonId,
    lessonDate: params.lessonDate,
    dateLabel: formatWeekdayDateDe(params.lessonDate),
    startTime: params.startTime,
    endTime: params.endTime,
    durationMin: params.durationMin,
    category: params.category,
    categoryLabel,
    vehicleLabel: params.vehicleLabel,
    pickupLabel: params.pickupLabel,
    pickupAddress: params.pickupAddress,
    studentName: params.studentName,
    instructorName: params.instructorName,
    reason: params.reason ?? null,
  };

  // lesson_id is intentionally NULL so ON DELETE CASCADE on planned_rides does not remove this cancellation notice
  await getDb(db).query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('ride_cancelled_notice', $1, $2, $3, NULL, $4, $5::jsonb, $6, 'pending', $6)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      idempotencyKey,
      params.instructorId,
      params.studentId,
      cleanEmail,
      JSON.stringify(payload),
      now.toISOString(),
    ],
  );
  return { queued: true };
}

export async function enqueueRideReassignedNotice(
  params: {
    lessonId: string;
    newInstructorId: string;
    newInstructorName: string;
    originalInstructorName: string;
    studentId: string;
    studentEmail: string | null | undefined;
    studentName: string;
    studentIsActive: boolean;
    studentAccountStatus?: string | null;
    reminderEmailsEnabled?: boolean;
    lessonDate: string;
    startTime: string;
    endTime: string;
    durationMin: number;
    category: RideCategory;
    vehicleLabel: string;
    pickupLabel: string;
    pickupAddress: string;
    dropoffLabel: string;
    dropoffAddress: string;
    note?: string | null;
  },
  options?: { db?: QueryRunner; now?: Date },
): Promise<{ queued: boolean; reason?: string }> {
  const db = getDb(options?.db);
  const now = options?.now ?? new Date();
  const cleanEmail = String(params.studentEmail ?? '').trim().toLowerCase();
  if (!params.studentIsActive || params.studentAccountStatus === 'disabled') {
    return { queued: false, reason: 'student_disabled' };
  }
  if (params.reminderEmailsEnabled === false || !cleanEmail) {
    return { queued: false, reason: 'student_opted_out_or_no_email' };
  }

  const categoryLabel = RIDE_CATEGORY_LABELS[params.category] ?? 'Fahrstunde';
  const idempotencyKey = `ride_reassigned:${params.lessonId}:${params.newInstructorId}:${now.getTime()}`;
  const payload = {
    lessonId: params.lessonId,
    newInstructorId: params.newInstructorId,
    newInstructorName: params.newInstructorName,
    originalInstructorName: params.originalInstructorName,
    studentName: params.studentName,
    lessonDate: params.lessonDate,
    dateLabel: formatWeekdayDateDe(params.lessonDate),
    startTime: params.startTime,
    endTime: params.endTime,
    durationMin: params.durationMin,
    category: params.category,
    categoryLabel,
    vehicleLabel: params.vehicleLabel,
    pickupLabel: params.pickupLabel,
    pickupAddress: params.pickupAddress,
    dropoffLabel: params.dropoffLabel,
    dropoffAddress: params.dropoffAddress,
    note: params.note?.trim() || null,
  };

  await db.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('ride_reassigned_notice', $1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $7)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      idempotencyKey,
      params.newInstructorId,
      params.studentId,
      params.lessonId,
      cleanEmail,
      JSON.stringify(payload),
      now.toISOString(),
    ],
  );
  return { queued: true };
}

export async function enqueueSchoolAbsenceCancelledNotice(
  params: {
    lessonId: string;
    instructorId: string;
    studentId: string;
    studentEmail: string | null | undefined;
    studentName: string;
    instructorName: string;
    studentIsActive: boolean;
    studentAccountStatus?: string | null;
    reminderEmailsEnabled?: boolean;
    lessonDate: string;
    startTime: string;
    endTime: string;
    durationMin: number;
    category: RideCategory;
    vehicleLabel: string;
    pickupLabel: string;
    pickupAddress: string;
    reason?: string | null;
  },
  options?: { db?: QueryRunner; now?: Date },
): Promise<{ queued: boolean; reason?: string }> {
  const db = getDb(options?.db);
  const now = options?.now ?? new Date();
  const cleanEmail = String(params.studentEmail ?? '').trim().toLowerCase();
  if (!params.studentIsActive || params.studentAccountStatus === 'disabled') {
    return { queued: false, reason: 'student_disabled' };
  }
  if (params.reminderEmailsEnabled === false || !cleanEmail) {
    return { queued: false, reason: 'student_opted_out_or_no_email' };
  }

  const idempotencyKey = `school_absence_cancel:${params.lessonId}:${cleanEmail}:${now.getTime()}`;
  const categoryLabel = RIDE_CATEGORY_LABELS[params.category] ?? 'Fahrstunde';
  const payload = {
    lessonId: params.lessonId,
    lessonDate: params.lessonDate,
    dateLabel: formatWeekdayDateDe(params.lessonDate),
    startTime: params.startTime,
    endTime: params.endTime,
    durationMin: params.durationMin,
    category: params.category,
    categoryLabel,
    vehicleLabel: params.vehicleLabel,
    pickupLabel: params.pickupLabel,
    pickupAddress: params.pickupAddress,
    studentName: params.studentName,
    instructorName: params.instructorName,
    reason: params.reason?.trim() || null,
    isSchoolAbsence: true,
  };

  await db.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('ride_cancelled_notice', $1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $7)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      idempotencyKey,
      params.instructorId,
      params.studentId,
      params.lessonId,
      cleanEmail,
      JSON.stringify(payload),
      now.toISOString(),
    ],
  );
  return { queued: true };
}

export async function enqueueRideCreatedNotice(
  lessonId: string,
  options?: { db?: QueryRunner; now?: Date; force?: boolean; buddyFirstName?: string | null },
): Promise<{ queued: boolean; reason?: string }> {
  const db = getDb(options?.db);
  const now = options?.now ?? new Date();

  const { rows } = await db.query(
    `SELECT
       r.id AS lesson_id,
       r.instructor_id,
       r.student_id,
       to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
       r.start_time,
       r.end_time,
       r.duration_min,
       r.category,
       r.lesson_topic,
       r.pickup_label,
       r.pickup_address,
       r.dropoff_label,
       r.dropoff_address,
       r.status AS lesson_status,
       COALESCE(r.is_published, TRUE) AS is_published,
       COALESCE(v.code, '') AS vehicle_code,
       COALESCE(v.label, 'Ausbildungsfahrzeug') AS vehicle_label,
       s.full_name AS student_name,
       s.email AS student_email,
       s.is_active AS student_is_active,
       s.account_status AS student_account_status,
       s.reminder_emails_enabled,
       i.full_name AS instructor_name,
       i.notify_student_on_lesson_created
     FROM planned_rides r
     JOIN users s ON s.id = r.student_id
     JOIN users i ON i.id = r.instructor_id
     LEFT JOIN vehicles v ON v.id = r.vehicle_id
     WHERE r.id = $1
     LIMIT 1`,
    [lessonId],
  );

  if (rows.length === 0) {
    return { queued: false, reason: 'not_found' };
  }

  const row = rows[0];
  if (row.is_published === false) {
    return { queued: false, reason: 'unpublished_draft' };
  }
  const lessonStatus = row.lesson_status as LessonStatus;
  if (lessonStatus !== 'confirmed' && lessonStatus !== 'locked') {
    return { queued: false, reason: 'status_not_confirmed' };
  }
  if (!row.student_is_active || row.student_account_status === 'disabled') {
    return { queued: false, reason: 'student_disabled' };
  }

  const studentEmail = String(row.student_email ?? '').trim().toLowerCase();
  if (!row.reminder_emails_enabled || !studentEmail) {
    return { queued: false, reason: 'student_opted_out_or_no_email' };
  }

  if (options?.force === false) {
    return { queued: false, reason: 'disabled_by_request' };
  }
  if (options?.force === undefined && !row.notify_student_on_lesson_created) {
    return { queued: false, reason: 'instructor_setting_disabled' };
  }

  const buddyFirstName =
    options?.buddyFirstName !== undefined
      ? options.buddyFirstName
      : await loadBuddyFirstNameForRideSafe(String(row.lesson_id), db);
  const payload = {
    ...buildStudentLessonEmailPayload(row),
    ...(buddyFirstName ? { buddyFirstName } : {}),
  };
  const lessonEndUtc =
    berlinLocalToUtcDate(payload.lessonDate, payload.endTime) ??
    berlinLocalToUtcDate(payload.lessonDate, payload.startTime);

  if (!lessonEndUtc || lessonEndUtc.getTime() <= now.getTime()) {
    return { queued: false, reason: 'lesson_in_past' };
  }

  const idempotencyKey = buildRideCreatedIdempotencyKey({
    lessonId: String(row.lesson_id),
    recipientEmail: studentEmail,
  });

  await db.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('ride_created_notice', $1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $7)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      idempotencyKey,
      row.instructor_id,
      row.student_id,
      row.lesson_id,
      studentEmail,
      JSON.stringify(payload),
      now.toISOString(),
    ],
  );

  return { queued: true };
}

/**
 * Enqueues a single bundled weekly-plan email job for multiple newly published
 * lessons belonging to the same student (`job_type = 'weekly_plan_published'`).
 */
export async function enqueueWeeklyPlanPublishedNotice(params: {
  instructorId: string;
  studentId: string;
  studentEmail: string | null | undefined;
  studentName: string;
  instructorName: string;
  schoolName?: string | null;
  studentIsActive: boolean;
  studentAccountStatus?: string | null;
  reminderEmailsEnabled?: boolean;
  lessons: WeeklyPlanEmailLessonItem[];
  db?: QueryRunner;
  now?: Date;
}): Promise<{ queued: boolean; reason?: string }> {
  const db = getDb(params.db);
  const now = params.now ?? new Date();
  const studentEmail = String(params.studentEmail ?? '').trim().toLowerCase();

  if (!params.studentIsActive || params.studentAccountStatus === 'disabled') {
    return { queued: false, reason: 'student_disabled' };
  }
  if (params.reminderEmailsEnabled === false || !studentEmail) {
    return { queued: false, reason: 'student_opted_out_or_no_email' };
  }
  if (params.lessons.length === 0) {
    return { queued: false, reason: 'empty_lessons' };
  }

  const sortedIds = params.lessons
    .map((l) => l.lessonId)
    .slice()
    .sort()
    .join(',');
  const digest = createHash('sha256').update(sortedIds).digest('hex').slice(0, 24);
  const idempotencyKey = `weekly_plan:${params.studentId}:${digest}`;

  const payload = {
    studentName: params.studentName,
    instructorName: params.instructorName,
    schoolName: params.schoolName ?? null,
    lessons: params.lessons,
  };

  await db.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('weekly_plan_published', $1, $2, $3, NULL, $4, $5::jsonb, $6, 'pending', $6)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      idempotencyKey,
      params.instructorId,
      params.studentId,
      studentEmail,
      JSON.stringify(payload),
      now.toISOString(),
    ],
  );

  return { queued: true };
}

export async function enqueueShortNoticeOfferJob(
  params: {
    instructorId: string;
    studentId: string;
    recipientEmail: string;
    studentName: string;
    instructorName: string;
    lessonDate: string;
    startTime: string;
    endTime: string;
    durationMin: number;
    categoryLabel: string;
    lessonTopic?: string | null;
    vehicleLabel: string;
    pickupAddress: string;
    customMessage?: string | null;
    offerToken: string;
    filledCancelledRideId?: string | null;
  },
  options?: { db?: QueryRunner; now?: Date },
): Promise<{ queued: boolean }> {
  const db = getDb(options?.db);
  const now = options?.now ?? new Date();
  const minuteBucket = now.toISOString().slice(0, 16);
  const cleanEmail = params.recipientEmail.trim().toLowerCase();
  const idempotencyKey = `short_notice_offer:${params.instructorId}:${params.studentId}:${params.lessonDate}:${params.startTime}:${params.endTime}:${minuteBucket}`;

  const payload = {
    studentName: params.studentName,
    instructorName: params.instructorName,
    lessonDate: params.lessonDate,
    dateLabel: formatWeekdayDateDe(params.lessonDate),
    startTime: params.startTime,
    endTime: params.endTime,
    durationMin: params.durationMin,
    categoryLabel: params.categoryLabel,
    lessonTopic: params.lessonTopic ?? null,
    vehicleLabel: params.vehicleLabel,
    pickupAddress: params.pickupAddress,
    customMessage: params.customMessage ?? null,
    offerToken: params.offerToken,
    filledCancelledRideId: params.filledCancelledRideId ?? null,
  };

  await db.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('short_notice_offer', $1, $2, $3, NULL, $4, $5::jsonb, $6, 'pending', $6)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      idempotencyKey,
      params.instructorId,
      params.studentId,
      cleanEmail,
      JSON.stringify(payload),
      now.toISOString(),
    ],
  );

  return { queued: true };
}

export async function resyncUpcomingRemindersForInstructor(
  instructorId: string,
  options?: { db?: QueryRunner; now?: Date },
): Promise<number> {
  const db = getDb(options?.db);
  const todayIso = getBerlinTodayIso();
  const { rows } = await db.query(
    `SELECT id
       FROM planned_rides
      WHERE instructor_id = $1
        AND lesson_date >= $2::date`,
    [instructorId, todayIso],
  );
  for (const row of rows) {
    await syncRideReminderJob(String(row.id), options);
  }
  return rows.length;
}

export async function resyncUpcomingRemindersForSchool(
  schoolId: string,
  options?: { db?: QueryRunner; now?: Date },
): Promise<number> {
  const db = getDb(options?.db);
  const todayIso = getBerlinTodayIso();
  const { rows } = await db.query(
    `SELECT id
       FROM planned_rides
      WHERE school_id = $1
        AND lesson_date >= $2::date`,
    [schoolId, todayIso],
  );
  for (const row of rows) {
    await syncRideReminderJob(String(row.id), options);
  }
  return rows.length;
}

export async function resyncUpcomingRemindersForStudent(
  studentId: string,
  options?: { db?: QueryRunner; now?: Date },
): Promise<number> {
  const db = getDb(options?.db);
  const todayIso = getBerlinTodayIso();
  const { rows } = await db.query(
    `SELECT id
       FROM planned_rides
      WHERE student_id = $1
        AND lesson_date >= $2::date`,
    [studentId, todayIso],
  );
  for (const row of rows) {
    await syncRideReminderJob(String(row.id), options);
  }
  return rows.length;
}

export async function enqueueStudentCancellationAlert(
  params: {
    lessonId: string;
    reason: string | null;
    isShortNotice: boolean;
    minCancelNoticeHours: number;
    cancelledAtIso: string;
  },
  options?: { db?: QueryRunner; now?: Date },
): Promise<{ queued: boolean }> {
  const db = getDb(options?.db);
  const now = options?.now ?? new Date();

  const { rows } = await db.query(
    `SELECT
       r.id AS lesson_id,
       r.instructor_id,
       r.student_id,
       to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
       r.start_time,
       r.end_time,
       r.pickup_address,
       COALESCE(v.code, '') AS vehicle_code,
       COALESCE(v.label, 'Ausbildungsfahrzeug') AS vehicle_label,
       s.full_name AS student_name,
       s.email AS student_email,
       s.phone AS student_phone,
       i.full_name AS instructor_name,
       i.email AS instructor_email,
       i.notify_on_student_cancel
     FROM planned_rides r
     JOIN users s ON s.id = r.student_id
     JOIN users i ON i.id = r.instructor_id
     LEFT JOIN vehicles v ON v.id = r.vehicle_id
     WHERE r.id = $1
     LIMIT 1`,
    [params.lessonId],
  );

  if (rows.length === 0) {
    return { queued: false };
  }

  const row = rows[0];
  const instructorEmail = String(row.instructor_email ?? '').trim().toLowerCase();
  if (!row.notify_on_student_cancel || !instructorEmail) {
    return { queued: false };
  }

  const vehicleDisplay = row.vehicle_code
    ? `${row.vehicle_code} (${row.vehicle_label})`
    : String(row.vehicle_label || 'Ausbildungsfahrzeug');

  const payload = {
    lessonId: String(row.lesson_id),
    instructorName: String(row.instructor_name ?? 'Fahrlehrer'),
    studentName: String(row.student_name ?? 'Fahrschüler'),
    studentEmail: row.student_email ? String(row.student_email) : null,
    studentPhone: row.student_phone ? String(row.student_phone) : null,
    lessonDate: String(row.lesson_date),
    dateLabel: formatWeekdayDateDe(String(row.lesson_date)),
    startTime: normalizePgTime(String(row.start_time)),
    endTime: normalizePgTime(String(row.end_time)),
    vehicleLabel: vehicleDisplay,
    pickupAddress: String(row.pickup_address ?? ''),
    reason: params.reason,
    isShortNotice: params.isShortNotice,
    minCancelNoticeHours: params.minCancelNoticeHours,
  };

  const idempotencyKey = `student_cancel:${row.lesson_id}:${params.cancelledAtIso}`;

  await db.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('student_cancellation_alert', $1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $7)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      idempotencyKey,
      row.instructor_id,
      row.student_id,
      row.lesson_id,
      instructorEmail,
      JSON.stringify(payload),
      now.toISOString(),
    ],
  );

  return { queued: true };
}

/**
 * Enqueues GDPR-minimized Web Push notifications to the lesson's instructor as well as
 * all active dispatchers and school admins within the same school who enabled push on cancellations.
 */
export async function enqueueStudentCancellationPush(
  params: {
    lessonId: string;
    cancelledAtIso: string;
    isShortNotice?: boolean;
  },
  options?: { db?: QueryRunner; now?: Date },
): Promise<{ queuedCount: number }> {
  const db = getDb(options?.db);
  const now = options?.now ?? new Date();

  if (!getVapidConfig().configured) {
    return { queuedCount: 0 };
  }

  const rideRes = await db.query(
    `SELECT
       r.id AS lesson_id,
       r.school_id,
       r.instructor_id,
       r.student_id,
       to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
       r.start_time,
       r.end_time
     FROM planned_rides r
     WHERE r.id = $1
     LIMIT 1`,
    [params.lessonId],
  );

  if (rideRes.rows.length === 0) {
    return { queuedCount: 0 };
  }

  const row = rideRes.rows[0];
  const schoolId = String(row.school_id ?? row.instructor_id);
  const instructorId = String(row.instructor_id);
  const lessonId = String(row.lesson_id);
  const studentId = String(row.student_id);
  const lessonDate = String(row.lesson_date);
  const startTime = normalizePgTime(String(row.start_time));
  const endTime = normalizePgTime(String(row.end_time));

  const recipRes = await db.query(
    `SELECT DISTINCT u.id, u.email, u.role
       FROM users u
       JOIN push_subscriptions ps ON ps.user_id = u.id AND ps.is_active = TRUE
      WHERE u.school_id = $1
        AND u.is_active = TRUE
        AND COALESCE(u.push_on_student_cancel, TRUE) = TRUE
        AND (
          u.id = $2
          OR u.role IN ('dispatcher', 'school_admin')
        )`,
    [schoolId, instructorId],
  );

  if (recipRes.rows.length === 0) {
    return { queuedCount: 0 };
  }

  let queuedCount = 0;
  for (const recipient of recipRes.rows) {
    const recipientId = String(recipient.id);
    const recipientEmail = String(
      recipient.email ?? `push+${recipientId}@routepilot.local`,
    );
    const idempotencyKey = `student_cancel_push:${lessonId}:${recipientId}:${params.cancelledAtIso}`;
    const pushPayload = {
      recipientUserId: recipientId,
      schoolId,
      rideId: lessonId,
      instructorId,
      lessonDate,
      startTime,
      endTime,
      isShortNotice: Boolean(params.isShortNotice),
      openGapFiller: true,
    };

    await db.query(
      `INSERT INTO notification_jobs (
         job_type, idempotency_key, instructor_id, student_id, lesson_id,
         recipient_email, payload, scheduled_for, status, next_attempt_at
       )
       VALUES ('student_cancellation_push', $1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $7)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        idempotencyKey,
        recipientId,
        studentId,
        lessonId,
        recipientEmail,
        JSON.stringify(pushPayload),
        now.toISOString(),
      ],
    );
    queuedCount += 1;
  }

  return { queuedCount };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function claimDueNotificationJobs(
  db: QueryRunner,
  nowIso: string,
  limit: number,
): Promise<any[]> {
  const poolCandidate = db as PoolLike;
  if (typeof poolCandidate.connect === 'function') {
    const client = await poolCandidate.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE notification_jobs
            SET status = 'pending',
                updated_at = NOW()
          WHERE status = 'processing'
            AND updated_at < ($1::timestamptz - INTERVAL '10 minutes')`,
        [nowIso],
      );
      const { rows } = await client.query(
        `SELECT id, job_type, idempotency_key, instructor_id, student_id, lesson_id,
                recipient_email, payload, scheduled_for, attempts, max_attempts
           FROM notification_jobs
          WHERE status = 'pending'
            AND next_attempt_at <= $1::timestamptz
          ORDER BY next_attempt_at ASC, created_at ASC
          LIMIT $2
          FOR UPDATE SKIP LOCKED`,
        [nowIso, limit],
      );
      if (rows.length > 0) {
        const ids = rows.map((r) => String(r.id));
        await client.query(
          `UPDATE notification_jobs
              SET status = 'processing',
                  updated_at = NOW()
            WHERE id = ANY($1::uuid[])`,
          [ids],
        );
      }
      await client.query('COMMIT');
      return rows;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // Fallback for lightweight unit-test mock QueryRunners without connect()
  const { rows } = await db.query(
    `SELECT id, job_type, idempotency_key, instructor_id, student_id, lesson_id,
            recipient_email, payload, scheduled_for, attempts, max_attempts
       FROM notification_jobs
      WHERE status = 'pending'
        AND next_attempt_at <= $1::timestamptz
      ORDER BY next_attempt_at ASC, created_at ASC
      LIMIT $2
      FOR UPDATE SKIP LOCKED`,
    [nowIso, limit],
  );
  if (rows.length > 0) {
    const ids = rows.map((r) => String(r.id));
    await db.query(
      `UPDATE notification_jobs
          SET status = 'processing',
              updated_at = NOW()
        WHERE id = ANY($1::uuid[])`,
      [ids],
    );
  }
  return rows;
}

export async function processDueNotificationJobs(options?: {
  db?: QueryRunner;
  now?: Date;
  limit?: number;
  batchDelayMs?: number;
}): Promise<{ claimed: number; sent: number; cancelled: number; retried: number; failed: number }> {
  const db = getDb(options?.db);
  const now = options?.now ?? new Date();
  const limit = Math.max(1, Math.min(100, options?.limit ?? DEFAULT_BATCH_LIMIT));
  const batchDelayMs = options?.batchDelayMs ?? DEFAULT_SEND_DELAY_MS;

  const jobs = await claimDueNotificationJobs(db, now.toISOString(), limit);
  const summary = {
    claimed: jobs.length,
    sent: 0,
    cancelled: 0,
    retried: 0,
    failed: 0,
  };

  if (jobs.length === 0) {
    return summary;
  }

  const smtpConfig = await getEffectiveSmtpConfig();

  for (let idx = 0; idx < jobs.length; idx += 1) {
    const job = jobs[idx];
    const jobId = String(job.id);
    const jobType = String(job.job_type);
    const payload =
      typeof job.payload === 'string'
        ? JSON.parse(job.payload)
        : ((job.payload ?? {}) as Record<string, any>);

    try {
      if (jobType === 'ride_reminder') {
        const lessonId = String(job.lesson_id ?? payload.lessonId ?? '');
        const check = await db.query(
          `SELECT r.status AS lesson_status,
                  to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  r.start_time,
                  r.lesson_topic,
                  s.email AS student_email,
                  s.is_active AS student_is_active,
                  s.account_status AS student_account_status,
                  s.reminder_emails_enabled,
                  i.reminders_master_enabled
             FROM planned_rides r
             JOIN users s ON s.id = r.student_id
             JOIN users i ON i.id = r.instructor_id
            WHERE r.id = $1
            LIMIT 1`,
          [lessonId],
        );

        const live = check.rows[0];
        if (!live) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Termin gelöscht', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }
        if (
          !isRideActiveStatus(live.lesson_status as LessonStatus) ||
          !live.student_is_active ||
          live.student_account_status === 'disabled' ||
          !live.reminder_emails_enabled ||
          !live.reminders_master_enabled ||
          !String(live.student_email ?? '').trim()
        ) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Deaktiviert oder abgesagt', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const lessonStartUtc = berlinLocalToUtcDate(
          String(live.lesson_date),
          normalizePgTime(String(live.start_time)),
        );
        if (
          !lessonStartUtc ||
          lessonStartUtc.getTime() - now.getTime() < SHORT_NOTICE_REMINDER_MIN_MINUTES * 60 * 1000
        ) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Weniger als 60 Minuten bis Fahrbeginn', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const unsubscribeToken = signReminderUnsubscribeToken(String(job.student_id));
        const studentLang = await loadUserPreferredLanguage(String(job.student_id), db);
        const effectiveLessonDate = String(payload.lessonDate ?? live.lesson_date ?? '');
        const effectiveStartTime = String(
          payload.startTime ?? normalizePgTime(String(live.start_time)),
        );
        const effectiveDurationMin = Number(payload.durationMin ?? 45);
        const effectiveEndTime =
          String(payload.endTime ?? '').trim() ||
          minutesToTime(timeToMinutes(effectiveStartTime) + effectiveDurationMin);

        await sendRideReminderEmail({
          to: String(live.student_email).trim().toLowerCase(),
          studentId: String(job.student_id),
          lessonId,
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          lessonDate: effectiveLessonDate,
          dateLabel: resolveLocalizedDateLabel(effectiveLessonDate, payload.dateLabel, studentLang),
          startTime: effectiveStartTime,
          endTime: effectiveEndTime,
          durationMin: effectiveDurationMin,
          category: (payload.category as RideCategory | undefined) ?? undefined,
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          lessonTopic:
            live.lesson_topic !== undefined
              ? live.lesson_topic
                ? String(live.lesson_topic).trim()
                : null
              : payload.lessonTopic
                ? String(payload.lessonTopic).trim()
                : null,
          lessonTopicI18nKey: payload.lessonTopicI18nKey
            ? String(payload.lessonTopicI18nKey)
            : null,
          language: studentLang,
          vehicleLabel: String(payload.vehicleLabel ?? 'Ausbildungsfahrzeug'),
          pickupLabel: String(payload.pickupLabel ?? ''),
          pickupAddress: String(payload.pickupAddress ?? ''),
          dropoffLabel: String(payload.dropoffLabel ?? ''),
          dropoffAddress: String(payload.dropoffAddress ?? ''),
          buddyFirstName: payload.buddyFirstName ? String(payload.buddyFirstName) : null,
          unsubscribeToken,
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'REMINDER_SENT',
          userId: String(job.student_id),
          email: String(live.student_email).trim().toLowerCase(),
          details: { lessonId, instructorId: String(job.instructor_id) },
        });
        summary.sent += 1;
      } else if (jobType === 'ride_reminder_24h' || jobType === 'ride_reminder_2h') {
        const lessonId = String(job.lesson_id ?? payload.lessonId ?? '');
        const stage: '24h' | '2h' = jobType === 'ride_reminder_2h' ? '2h' : '24h';
        const check = await db.query(
          `SELECT r.status AS lesson_status,
                  to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  r.start_time,
                  r.lesson_topic,
                  COALESCE(r.is_published, TRUE) AS is_published,
                  r.pickup_lat,
                  r.pickup_lng,
                  s.email AS student_email,
                  s.is_active AS student_is_active,
                  s.account_status AS student_account_status,
                  s.reminder_emails_enabled,
                  COALESCE(s.reminder_24h_enabled, TRUE) AS reminder_24h_enabled,
                  COALESCE(s.reminder_2h_enabled, FALSE) AS reminder_2h_enabled,
                  COALESCE(s.reminder_push_enabled, TRUE) AS reminder_push_enabled,
                  i.reminders_master_enabled
             FROM planned_rides r
             JOIN users s ON s.id = r.student_id
             JOIN users i ON i.id = r.instructor_id
            WHERE r.id = $1
            LIMIT 1`,
          [lessonId],
        );

        const live = check.rows[0];
        if (!live) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Termin gelöscht', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }
        const stageStillEnabled =
          stage === '2h' ? Boolean(live.reminder_2h_enabled) : Boolean(live.reminder_24h_enabled);
        if (
          !isRideActiveStatus(live.lesson_status as LessonStatus) ||
          live.is_published === false ||
          !live.student_is_active ||
          live.student_account_status === 'disabled' ||
          !live.reminders_master_enabled ||
          !stageStillEnabled
        ) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Deaktiviert oder abgesagt', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const lessonStartUtc = berlinLocalToUtcDate(
          String(live.lesson_date),
          normalizePgTime(String(live.start_time)),
        );
        if (!lessonStartUtc || lessonStartUtc.getTime() - now.getTime() < 20 * 60 * 1000) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Weniger als 20 Minuten bis Fahrbeginn', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const liveEmail = String(live.student_email ?? '').trim().toLowerCase();
        const shouldSendEmail = Boolean(live.reminder_emails_enabled) && Boolean(liveEmail);
        const shouldSendPush = Boolean(live.reminder_push_enabled);

        const effectiveLessonDate = String(payload.lessonDate ?? live.lesson_date ?? '');
        const effectiveStartTime = String(
          payload.startTime ?? normalizePgTime(String(live.start_time)),
        );
        const effectiveDurationMin = Number(payload.durationMin ?? 45);
        const effectiveEndTime =
          String(payload.endTime ?? '').trim() ||
          minutesToTime(timeToMinutes(effectiveStartTime) + effectiveDurationMin);

        let deliveredEmail = false;
        let deliveredPushCount = 0;
        const studentLang =
          shouldSendEmail || shouldSendPush
            ? await loadUserPreferredLanguage(String(job.student_id), db)
            : 'de';

        if (shouldSendEmail) {
          const unsubscribeToken = signReminderUnsubscribeToken(String(job.student_id));
          await sendRideReminderEmail({
            to: liveEmail,
            studentId: String(job.student_id),
            lessonId,
            studentName: String(payload.studentName ?? 'Fahrschüler'),
            instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
            lessonDate: effectiveLessonDate,
            dateLabel: resolveLocalizedDateLabel(effectiveLessonDate, payload.dateLabel, studentLang),
            startTime: effectiveStartTime,
            endTime: effectiveEndTime,
            durationMin: effectiveDurationMin,
            category: (payload.category as RideCategory | undefined) ?? undefined,
            categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
            lessonTopic:
              live.lesson_topic !== undefined
                ? live.lesson_topic
                  ? String(live.lesson_topic).trim()
                  : null
                : payload.lessonTopic
                  ? String(payload.lessonTopic).trim()
                  : null,
            lessonTopicI18nKey: payload.lessonTopicI18nKey
              ? String(payload.lessonTopicI18nKey)
              : null,
            language: studentLang,
            vehicleLabel: String(payload.vehicleLabel ?? 'Ausbildungsfahrzeug'),
            pickupLabel: String(payload.pickupLabel ?? ''),
            pickupAddress: String(payload.pickupAddress ?? ''),
            pickupLat:
              (live.pickup_lat as number | null | undefined) ??
              (payload.pickupLat as number | null | undefined) ??
              null,
            pickupLng:
              (live.pickup_lng as number | null | undefined) ??
              (payload.pickupLng as number | null | undefined) ??
              null,
            pickupNavUrl: payload.pickupNavUrl ? String(payload.pickupNavUrl) : null,
            dropoffLabel: String(payload.dropoffLabel ?? ''),
            dropoffAddress: String(payload.dropoffAddress ?? ''),
            buddyFirstName: payload.buddyFirstName ? String(payload.buddyFirstName) : null,
            unsubscribeToken,
            reminderStage: stage,
            config: smtpConfig,
          });
          deliveredEmail = true;
        }

        if (shouldSendPush) {
          const vapid = getVapidConfig();
          if (vapid.configured) {
            const pickupShort =
              String(payload.pickupLabel ?? '').trim() ||
              String(payload.pickupAddress ?? '').trim() ||
              '';
            const pushRes = await dispatchPushToUserSubscriptions({
              userId: String(job.student_id),
              payload: buildStudentReminderPushPayload({
                stage,
                lessonId,
                lessonDate: effectiveLessonDate,
                startTime: effectiveStartTime,
                instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
                pickupLabel: pickupShort || null,
                language: studentLang,
              }),
              vapidConfig: vapid,
              db,
            }).catch(() => ({
              totalDevices: 0,
              sentCount: 0,
              expiredCleanedCount: 0,
              failedCount: 0,
              lastError: null,
            }));
            deliveredPushCount = pushRes.sentCount;
          }
        }

        let deliveredExternalCount = 0;
        let reminderSchoolId = payload.schoolId ? String(payload.schoolId).trim() : '';
        if (!reminderSchoolId && lessonId) {
          const schoolRes = await db
            .query(`SELECT school_id FROM planned_rides WHERE id = $1 LIMIT 1`, [lessonId])
            .catch(() => ({ rows: [] as Array<{ school_id?: string | null }> }));
          reminderSchoolId = schoolRes.rows[0]?.school_id
            ? String(schoolRes.rows[0].school_id)
            : '';
        }
        if (reminderSchoolId && job.student_id) {
          const multiRes = await dispatchMultiChannelNotification(
            {
              schoolId: reminderSchoolId,
              studentId: String(job.student_id),
              lessonId,
              jobId,
              mode: 'cascade',
              scheduleCascadeFallback: true,
              skipEmailChannel: true,
              alreadyDeliveredPush: deliveredPushCount > 0,
              message: {
                eventType: stage === '2h' ? 'ride_reminder_2h' : 'ride_reminder_24h',
                language: studentLang,
                studentName: String(payload.studentName ?? 'Fahrschüler'),
                instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
                schoolName: payload.schoolName ? String(payload.schoolName) : null,
                lessonDate: effectiveLessonDate,
                startTime: effectiveStartTime,
                endTime: effectiveEndTime,
                durationMin: effectiveDurationMin,
                category: (payload.category as RideCategory | undefined) ?? undefined,
                categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
                lessonTopic:
                  live.lesson_topic !== undefined
                    ? live.lesson_topic
                      ? String(live.lesson_topic).trim()
                      : null
                    : payload.lessonTopic
                      ? String(payload.lessonTopic).trim()
                      : null,
                lessonTopicI18nKey: payload.lessonTopicI18nKey
                  ? String(payload.lessonTopicI18nKey)
                  : null,
                pickupAddress: String(payload.pickupAddress ?? ''),
              },
            },
            { db, now },
          ).catch(() => ({
            deliveredChannels: [] as string[],
            skippedChannels: [],
            fallbackScheduled: false,
          }));
          deliveredExternalCount = multiRes.deliveredChannels.filter(
            (ch) => ch === 'whatsapp' || ch === 'sms',
          ).length;
        }

        if (!deliveredEmail && deliveredPushCount === 0 && deliveredExternalCount === 0) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = 'Weder E-Mail noch aktives Web-Push-Gerät zustellbar',
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'REMINDER_SENT',
          userId: String(job.student_id),
          email: liveEmail || undefined,
          details: {
            lessonId,
            instructorId: String(job.instructor_id),
            stage,
            deliveredEmail,
            deliveredPushCount,
          },
        });
        summary.sent += 1;
      } else if (jobType === 'ride_created_notice') {
        const lessonId = String(job.lesson_id ?? payload.lessonId ?? '');
        const check = await db.query(
          `SELECT r.status AS lesson_status,
                  to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  r.start_time,
                  r.end_time,
                  r.lesson_topic,
                  s.email AS student_email,
                  s.is_active AS student_is_active,
                  s.account_status AS student_account_status,
                  s.reminder_emails_enabled
             FROM planned_rides r
             JOIN users s ON s.id = r.student_id
            WHERE r.id = $1
            LIMIT 1`,
          [lessonId],
        );

        const live = check.rows[0];
        if (!live) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Termin gelöscht', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }
        const liveStatus = live.lesson_status as LessonStatus;
        if (
          (liveStatus !== 'confirmed' && liveStatus !== 'locked') ||
          !live.student_is_active ||
          live.student_account_status === 'disabled' ||
          !live.reminder_emails_enabled ||
          !String(live.student_email ?? '').trim()
        ) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Deaktiviert oder abgesagt', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const liveLessonDate = String(live.lesson_date ?? payload.lessonDate ?? '');
        const liveStartTime = normalizePgTime(String(live.start_time ?? payload.startTime ?? '09:00'));
        const durationMin = Math.max(15, Number(payload.durationMin ?? 45));
        const liveEndTime =
          normalizePgTime(String(live.end_time ?? payload.endTime ?? '')) ||
          minutesToTime(timeToMinutes(liveStartTime) + durationMin);
        const studentEmail = String(live.student_email).trim().toLowerCase();
        const unsubscribeToken = signReminderUnsubscribeToken(String(job.student_id));
        const studentLang = await loadUserPreferredLanguage(String(job.student_id), db);

        await sendRideCreatedEmail({
          to: studentEmail,
          studentId: String(job.student_id),
          lessonId,
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          lessonDate: liveLessonDate,
          dateLabel: resolveLocalizedDateLabel(liveLessonDate, null, studentLang),
          startTime: liveStartTime,
          endTime: liveEndTime,
          durationMin,
          category: (payload.category as RideCategory | undefined) ?? undefined,
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          lessonTopic:
            live.lesson_topic !== undefined
              ? live.lesson_topic
                ? String(live.lesson_topic).trim()
                : null
              : payload.lessonTopic
                ? String(payload.lessonTopic).trim()
                : null,
          lessonTopicI18nKey: payload.lessonTopicI18nKey
            ? String(payload.lessonTopicI18nKey)
            : null,
          language: studentLang,
          vehicleLabel: String(payload.vehicleLabel ?? 'Ausbildungsfahrzeug'),
          pickupLabel: String(payload.pickupLabel ?? ''),
          pickupAddress: String(payload.pickupAddress ?? ''),
          dropoffLabel: String(payload.dropoffLabel ?? ''),
          dropoffAddress: String(payload.dropoffAddress ?? ''),
          buddyFirstName: payload.buddyFirstName ? String(payload.buddyFirstName) : null,
          unsubscribeToken,
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'LESSON_CREATED_NOTICE_SENT',
          userId: String(job.student_id),
          email: studentEmail,
          details: { lessonId, instructorId: String(job.instructor_id) },
        });
        summary.sent += 1;
      } else if (jobType === 'ride_cancelled_notice') {
        const studentEmail = String(job.recipient_email ?? '').trim().toLowerCase();
        const unsubscribeToken = signReminderUnsubscribeToken(String(job.student_id));
        const studentLang = await loadUserPreferredLanguage(String(job.student_id), db);
        const cancelLessonId = String(payload.lessonId ?? job.lesson_id ?? '');
        const cancelDate = String(payload.lessonDate ?? '');
        await sendRideCancelledEmail({
          to: studentEmail,
          studentId: String(job.student_id),
          lessonId: cancelLessonId,
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          lessonDate: cancelDate,
          dateLabel: resolveLocalizedDateLabel(cancelDate, payload.dateLabel, studentLang),
          startTime: String(payload.startTime ?? ''),
          endTime: String(payload.endTime ?? ''),
          durationMin: Math.max(15, Number(payload.durationMin ?? 45)),
          category: (payload.category as RideCategory | undefined) ?? undefined,
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          language: studentLang,
          vehicleLabel: String(payload.vehicleLabel ?? 'Ausbildungsfahrzeug'),
          pickupLabel: String(payload.pickupLabel ?? ''),
          pickupAddress: String(payload.pickupAddress ?? ''),
          reason: payload.reason ? String(payload.reason) : null,
          isSchoolAbsence: Boolean(payload.isSchoolAbsence),
          unsubscribeToken,
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'LESSON_CANCELLED_NOTICE_SENT',
          userId: String(job.student_id),
          email: studentEmail,
          details: {
            lessonId: cancelLessonId,
            batchId: payload.batchId ? String(payload.batchId) : null,
            isSchoolAbsence: Boolean(payload.isSchoolAbsence),
            instructorId: String(job.instructor_id),
          },
        });
        summary.sent += 1;
      } else if (jobType === 'ride_reassigned_notice') {
        const studentEmail = String(job.recipient_email ?? '').trim().toLowerCase();
        const unsubscribeToken = signReminderUnsubscribeToken(String(job.student_id));
        const studentLang = await loadUserPreferredLanguage(String(job.student_id), db);
        const reassignedLessonId = String(payload.lessonId ?? job.lesson_id ?? '');
        const reassignedDate = String(payload.lessonDate ?? '');
        await sendRideReassignedEmail({
          to: studentEmail,
          studentId: String(job.student_id),
          lessonId: reassignedLessonId,
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          newInstructorName: String(payload.newInstructorName ?? 'Vertretungsfahrlehrer'),
          originalInstructorName: String(payload.originalInstructorName ?? 'Bisheriger Fahrlehrer'),
          lessonDate: reassignedDate,
          dateLabel: resolveLocalizedDateLabel(reassignedDate, payload.dateLabel, studentLang),
          startTime: String(payload.startTime ?? ''),
          endTime: String(payload.endTime ?? ''),
          durationMin: Math.max(15, Number(payload.durationMin ?? 45)),
          category: (payload.category as RideCategory | undefined) ?? undefined,
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          language: studentLang,
          vehicleLabel: String(payload.vehicleLabel ?? 'Ausbildungsfahrzeug'),
          pickupLabel: String(payload.pickupLabel ?? ''),
          pickupAddress: String(payload.pickupAddress ?? ''),
          dropoffLabel: String(payload.dropoffLabel ?? ''),
          dropoffAddress: String(payload.dropoffAddress ?? ''),
          note: payload.note ? String(payload.note) : null,
          unsubscribeToken,
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'RIDE_REASSIGNED_NOTICE_SENT',
          userId: String(job.student_id),
          email: studentEmail,
          details: {
            lessonId: reassignedLessonId,
            newInstructorId: payload.newInstructorId ? String(payload.newInstructorId) : null,
          },
        });
        summary.sent += 1;
      } else if (jobType === 'student_cancellation_alert') {
        await sendStudentCancellationAlertEmail({
          to: String(job.recipient_email),
          studentId: String(job.student_id),
          lessonId: String(job.lesson_id ?? payload.lessonId ?? ''),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          studentEmail: payload.studentEmail ? String(payload.studentEmail) : null,
          studentPhone: payload.studentPhone ? String(payload.studentPhone) : null,
          lessonDate: String(payload.lessonDate ?? ''),
          dateLabel: String(payload.dateLabel ?? ''),
          startTime: String(payload.startTime ?? ''),
          endTime: String(payload.endTime ?? ''),
          vehicleLabel: String(payload.vehicleLabel ?? ''),
          pickupAddress: String(payload.pickupAddress ?? ''),
          reason: payload.reason ? String(payload.reason) : null,
          isShortNotice: Boolean(payload.isShortNotice),
          minCancelNoticeHours: Number(payload.minCancelNoticeHours ?? 24),
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        summary.sent += 1;
      } else if (jobType === 'short_notice_offer') {
        const offerDate = String(payload.lessonDate ?? '');
        const offerStart = normalizePgTime(String(payload.startTime ?? ''));
        const offerEnd = normalizePgTime(String(payload.endTime ?? ''));

        const liveRides = await db.query(
          `SELECT id, start_time, end_time, status
             FROM planned_rides
            WHERE instructor_id = $1
              AND lesson_date = $2::date
              AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')`,
          [String(job.instructor_id), offerDate],
        );

        const reqStartMin = timeToMinutes(offerStart);
        const reqEndMin = timeToMinutes(offerEnd);
        const isOccupied = liveRides.rows.some((r) => {
          const st = String(r.status ?? '');
          if (!isRideActiveStatus(st as LessonStatus)) return false;
          const rStart = timeToMinutes(normalizePgTime(String(r.start_time ?? '00:00')));
          const rEnd = timeToMinutes(normalizePgTime(String(r.end_time ?? '00:00')));
          return reqStartMin < rEnd && rStart < reqEndMin;
        });

        if (isOccupied) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = 'Slot bereits vergeben',
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const recipient = String(job.recipient_email ?? '').trim().toLowerCase();
        const studentLang = await loadUserPreferredLanguage(String(job.student_id), db);
        await sendShortNoticeOfferEmail({
          to: recipient,
          studentId: String(job.student_id),
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          lessonDate: offerDate,
          dateLabel: resolveLocalizedDateLabel(offerDate, payload.dateLabel, studentLang),
          startTime: offerStart,
          endTime: offerEnd,
          durationMin: Number(payload.durationMin ?? 45),
          category: (payload.category as RideCategory | undefined) ?? undefined,
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          lessonTopic: payload.lessonTopic ? String(payload.lessonTopic) : null,
          lessonTopicI18nKey: payload.lessonTopicI18nKey
            ? String(payload.lessonTopicI18nKey)
            : null,
          language: studentLang,
          vehicleLabel: String(payload.vehicleLabel ?? 'Ausbildungsfahrzeug'),
          pickupAddress: String(payload.pickupAddress ?? ''),
          customMessage: payload.customMessage ? String(payload.customMessage) : null,
          offerToken: String(payload.offerToken ?? ''),
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'SHORT_NOTICE_OFFER_SENT',
          userId: String(job.student_id),
          email: recipient,
          details: {
            instructorId: String(job.instructor_id),
            lessonDate: offerDate,
            startTime: offerStart,
            endTime: offerEnd,
          },
        });
        summary.sent += 1;
      } else if (jobType === 'student_cancellation_push') {
        const vapid = getVapidConfig();
        if (!vapid.configured) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = 'VAPID nicht konfiguriert',
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const recipientUserId = String(payload.recipientUserId ?? job.instructor_id);
        const rideId = String(job.lesson_id ?? payload.rideId ?? '');
        const pushPayload = buildCancellationPushPayload({
          rideId,
          instructorId: payload.instructorId ? String(payload.instructorId) : null,
          lessonDate: String(payload.lessonDate ?? ''),
          startTime: normalizePgTime(String(payload.startTime ?? '')),
          endTime: normalizePgTime(String(payload.endTime ?? '')),
        });

        const dispatchRes = await dispatchPushToUserSubscriptions({
          userId: recipientUserId,
          payload: pushPayload,
          db,
          vapidConfig: vapid,
        });

        if (
          dispatchRes.totalDevices === 0 ||
          (dispatchRes.sentCount === 0 && dispatchRes.failedCount === 0)
        ) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = $2,
                    updated_at = NOW()
              WHERE id = $1`,
            [
              jobId,
              dispatchRes.expiredCleanedCount > 0
                ? 'Abgelaufene Push-Registrierung(en) automatisch bereinigt'
                : 'Keine aktive Push-Registrierung vorhanden',
            ],
          );
          summary.cancelled += 1;
          continue;
        }

        if (dispatchRes.sentCount === 0 && dispatchRes.failedCount > 0) {
          throw new Error(dispatchRes.lastError || 'Web-Push-Zustellung fehlgeschlagen');
        }

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'STUDENT_CANCELLATION_PUSH_SENT',
          userId: recipientUserId,
          details: {
            rideId,
            sentCount: dispatchRes.sentCount,
            expiredCleanedCount: dispatchRes.expiredCleanedCount,
          },
        });
        summary.sent += 1;
      } else if (jobType === 'weekly_availability_reminder') {
        const studentCheck = await db.query(
          `SELECT email, is_active, account_status, student_status,
                  availability_reminder_opt_in, practical_exam_status,
                  training_status
             FROM users
            WHERE id = $1 AND role = 'student'
            LIMIT 1`,
          [String(job.student_id)],
        ).catch(() =>
          db.query(
            `SELECT email, is_active, account_status, student_status,
                    availability_reminder_opt_in, practical_exam_status
               FROM users
              WHERE id = $1 AND role = 'student'
              LIMIT 1`,
            [String(job.student_id)],
          ),
        );
        const stuLive = studentCheck.rows[0];
        const studentEmail = String(stuLive?.email ?? job.recipient_email ?? '')
          .trim()
          .toLowerCase();
        const liveTrainingStatus = String(
          (stuLive as { training_status?: string | null } | undefined)?.training_status ?? 'active',
        );

        if (
          !stuLive ||
          !stuLive.is_active ||
          stuLive.account_status !== 'active' ||
          stuLive.student_status !== 'active' ||
          liveTrainingStatus !== 'active' ||
          stuLive.practical_exam_status === 'passed' ||
          stuLive.availability_reminder_opt_in === false ||
          !studentEmail
        ) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = 'Schüler inaktiv, abgemeldet, bestanden oder ohne gültige E-Mail',
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        await sendWeeklyAvailabilityReminderEmail({
          to: studentEmail,
          studentId: String(job.student_id),
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Deine Fahrschule'),
          schoolName: payload.schoolName ? String(payload.schoolName) : null,
          targetPeriodLabel: String(payload.targetPeriodLabel ?? payload.targetWeekKey ?? 'nächste Woche'),
          targetWeekKey: String(payload.targetWeekKey ?? ''),
          examDateDe: payload.examDateDe ? String(payload.examDateDe) : null,
          daysUntilExam:
            payload.daysUntilExam !== undefined && payload.daysUntilExam !== null
              ? Number(payload.daysUntilExam)
              : null,
          openOverland: Number(payload.openOverland ?? 0),
          openHighway: Number(payload.openHighway ?? 0),
          openNight: Number(payload.openNight ?? 0),
          customMessage: payload.customMessage ? String(payload.customMessage) : null,
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'WEEKLY_AVAILABILITY_REMINDER_SENT',
          userId: String(job.student_id),
          email: studentEmail,
          details: {
            instructorId: String(job.instructor_id),
            weekKey: String(payload.targetWeekKey ?? ''),
            mode: String(payload.mode ?? 'auto'),
          },
        });
        summary.sent += 1;
      } else if (jobType === 'practical_exam_reminder') {
        const lessonId = String(job.lesson_id ?? payload.lessonId ?? '');
        const check = await db.query(
          `SELECT r.status AS lesson_status,
                  to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  r.start_time,
                  s.email AS student_email,
                  s.is_active AS student_is_active,
                  s.account_status AS student_account_status,
                  s.practical_exam_status,
                  s.reminder_emails_enabled,
                  i.reminders_master_enabled
             FROM planned_rides r
             JOIN users s ON s.id = r.student_id
             JOIN users i ON i.id = r.instructor_id
            WHERE r.id = $1
            LIMIT 1`,
          [lessonId],
        );

        const live = check.rows[0];
        if (!live) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Prüfungstermin gelöscht', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }
        const studentEmail = String(live.student_email ?? '').trim().toLowerCase();
        if (
          !isRideActiveStatus(live.lesson_status as LessonStatus) ||
          live.lesson_status === 'completed' ||
          live.practical_exam_status === 'passed' ||
          !live.student_is_active ||
          live.student_account_status === 'disabled' ||
          !live.reminder_emails_enabled ||
          !live.reminders_master_enabled ||
          !studentEmail
        ) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Prüfung abgeschlossen, abgesagt oder Erinnerungen deaktiviert', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const examStartUtc = berlinLocalToUtcDate(
          String(live.lesson_date),
          normalizePgTime(String(live.start_time)),
        );
        if (
          !examStartUtc ||
          examStartUtc.getTime() - now.getTime() < SHORT_NOTICE_REMINDER_MIN_MINUTES * 60 * 1000
        ) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Weniger als 60 Minuten bis Prüfungsbeginn', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const unsubscribeToken = signReminderUnsubscribeToken(String(job.student_id));
        const examDate = String(payload.examDate ?? live.lesson_date ?? '');
        await sendPracticalExamReminderEmail({
          to: studentEmail,
          studentId: String(job.student_id),
          lessonId,
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          schoolName: payload.schoolName ? String(payload.schoolName) : null,
          examDate,
          dateLabel: String(payload.dateLabel ?? formatWeekdayDateDe(examDate)),
          examStartTime: String(payload.examStartTime ?? normalizePgTime(String(live.start_time))),
          examEndTime: String(payload.examEndTime ?? ''),
          examLocationLabel: String(payload.examLocationLabel ?? 'Prüfungszentrum'),
          examLocationAddress: String(payload.examLocationAddress ?? ''),
          vehicleLabel: String(payload.vehicleLabel ?? 'Prüfungsfahrzeug'),
          licenseClass: payload.licenseClass ? String(payload.licenseClass) : null,
          warmUpStartTime: payload.warmUpStartTime ? String(payload.warmUpStartTime) : null,
          warmUpEndTime: payload.warmUpEndTime ? String(payload.warmUpEndTime) : null,
          warmUpPickupLabel: payload.warmUpPickupLabel ? String(payload.warmUpPickupLabel) : null,
          warmUpPickupAddress: payload.warmUpPickupAddress
            ? String(payload.warmUpPickupAddress)
            : null,
          unsubscribeToken,
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'PRACTICAL_EXAM_REMINDER_SENT',
          userId: String(job.student_id),
          email: studentEmail,
          details: { lessonId, examDate, instructorId: String(job.instructor_id) },
        });
        summary.sent += 1;
      } else if (jobType === 'weekly_plan_published') {
        const stuCheck = await db.query(
          `SELECT email, is_active, account_status, reminder_emails_enabled
             FROM users
            WHERE id = $1
            LIMIT 1`,
          [String(job.student_id)],
        );
        const liveStu = stuCheck.rows[0];
        const studentEmail = String(
          liveStu?.email ?? job.recipient_email ?? '',
        )
          .trim()
          .toLowerCase();
        if (
          !liveStu ||
          !liveStu.is_active ||
          liveStu.account_status === 'disabled' ||
          !liveStu.reminder_emails_enabled ||
          !studentEmail
        ) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Schülerkonto deaktiviert oder abbestellt', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const lessonsList = Array.isArray(payload.lessons)
          ? (payload.lessons as WeeklyPlanEmailLessonItem[])
          : [];
        if (lessonsList.length === 0) {
          await db.query(
            `UPDATE notification_jobs SET status = 'cancelled', last_error = 'Keine Termine im Wochenplan-Payload', updated_at = NOW() WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const unsubscribeToken = signReminderUnsubscribeToken(String(job.student_id));
        await sendWeeklyPlanPublishedEmail({
          to: studentEmail,
          studentId: String(job.student_id),
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          schoolName: payload.schoolName ? String(payload.schoolName) : null,
          lessons: lessonsList,
          unsubscribeToken,
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'WEEKLY_PLAN_PUBLISHED_NOTICE_SENT',
          userId: String(job.student_id),
          email: studentEmail,
          details: {
            instructorId: String(job.instructor_id),
            ridesCount: lessonsList.length,
          },
        });
        summary.sent += 1;
      } else if (jobType === 'slot_swap_offer') {
        const offerId = String(payload.offerId ?? '');
        const offerCheck = offerId
          ? await db.query(
              `SELECT status, expires_at
                 FROM slot_swap_offers
                WHERE id = $1
                LIMIT 1`,
              [offerId],
            )
          : { rows: [] as Array<{ status: string; expires_at: Date | string }> };
        const liveOffer = offerCheck.rows[0];
        if (
          !liveOffer ||
          liveOffer.status !== 'pending' ||
          new Date(liveOffer.expires_at).getTime() <= now.getTime()
        ) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = 'Slot-Tausch-Angebot nicht mehr aktiv oder abgelaufen',
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const recipient = String(job.recipient_email ?? '').trim().toLowerCase();
        const studentLang = await loadUserPreferredLanguage(
          job.student_id ? String(job.student_id) : null,
          db,
        );
        const swapDate = String(payload.lessonDate ?? '');
        await sendSlotSwapOfferEmail({
          to: recipient,
          studentId: String(job.student_id ?? ''),
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          schoolName: payload.schoolName ? String(payload.schoolName) : null,
          lessonDate: swapDate || undefined,
          dateLabel: swapDate
            ? resolveLocalizedDateLabel(swapDate, payload.dateLabel, studentLang)
            : String(payload.dateLabel ?? ''),
          startTime: String(payload.startTime ?? ''),
          endTime: String(payload.endTime ?? ''),
          durationMin: Number(payload.durationMin ?? 45),
          category: (payload.category as RideCategory | undefined) ?? undefined,
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          lessonTopic: payload.lessonTopic ? String(payload.lessonTopic) : null,
          lessonTopicI18nKey: payload.lessonTopicI18nKey
            ? String(payload.lessonTopicI18nKey)
            : null,
          language: studentLang,
          vehicleLabel: String(payload.vehicleLabel ?? 'Ausbildungsfahrzeug'),
          pickupAddress: String(payload.pickupAddress ?? ''),
          offerToken: String(payload.offerToken ?? ''),
          config: smtpConfig,
        });

        if (payload.schoolId && job.student_id) {
          await dispatchMultiChannelNotification(
            {
              schoolId: String(payload.schoolId),
              studentId: String(job.student_id),
              lessonId: job.lesson_id ? String(job.lesson_id) : null,
              jobId,
              mode: 'broadcast',
              alreadyDeliveredPush: true,
              skipEmailChannel: true,
              message: {
                eventType: 'slot_swap_offer',
                language: studentLang,
                studentName: String(payload.studentName ?? 'Fahrschüler'),
                instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
                schoolName: payload.schoolName ? String(payload.schoolName) : null,
                lessonDate: swapDate || undefined,
                startTime: String(payload.startTime ?? ''),
                endTime: String(payload.endTime ?? ''),
                durationMin: Number(payload.durationMin ?? 45),
                category: (payload.category as RideCategory | undefined) ?? undefined,
                categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
                lessonTopic: payload.lessonTopic ? String(payload.lessonTopic) : null,
                lessonTopicI18nKey: payload.lessonTopicI18nKey
                  ? String(payload.lessonTopicI18nKey)
                  : null,
                pickupAddress: String(payload.pickupAddress ?? ''),
                offerToken: String(payload.offerToken ?? ''),
              },
            },
            { db, now },
          ).catch(() => {});
        }

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        await recordSecurityAuditEvent({
          eventType: 'SLOT_SWAP_OFFER_SENT',
          userId: job.student_id ? String(job.student_id) : null,
          email: recipient,
          details: {
            offerId,
            cancelledRideId: payload.cancelledRideId ? String(payload.cancelledRideId) : null,
            instructorId: String(job.instructor_id),
            lessonDate: String(payload.lessonDate ?? ''),
          },
        });
        summary.sent += 1;
      } else if (jobType === 'weekly_instructor_briefing') {
        const instCheck = await db.query(
          `SELECT email, is_active, COALESCE(weekly_briefing_enabled, FALSE) AS weekly_briefing_enabled
             FROM users
            WHERE id = $1
            LIMIT 1`,
          [String(job.instructor_id)],
        );
        const liveInst = instCheck.rows[0];
        const isTest = Boolean(payload.isTest);
        const instEmail = String(liveInst?.email ?? job.recipient_email ?? '')
          .trim()
          .toLowerCase();
        if (
          !liveInst ||
          !liveInst.is_active ||
          !instEmail ||
          (!isTest && !liveInst.weekly_briefing_enabled)
        ) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = 'Fahrlehrer deaktiviert oder Wochenbriefing ausgeschaltet',
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        const weekKey = String(payload.weekKey ?? '');
        await sendWeeklyInstructorBriefingEmail({
          to: instEmail,
          instructorId: String(job.instructor_id),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          schoolName: payload.schoolName ? String(payload.schoolName) : null,
          weekKey,
          weekStartLabel: String(payload.weekStartLabel ?? ''),
          weekEndLabel: String(payload.weekEndLabel ?? ''),
          publishedLessonsCount: Number(payload.publishedLessonsCount ?? 0),
          publishedPracticalMinutes: Number(payload.publishedPracticalMinutes ?? 0),
          unpublishedDraftCount: Number(payload.unpublishedDraftCount ?? 0),
          days: Array.isArray(payload.days)
            ? (payload.days as WeeklyBriefingEmailDayRow[])
            : [],
          exams: Array.isArray(payload.exams) ? payload.exams : [],
          timeBlocks: Array.isArray(payload.timeBlocks) ? payload.timeBlocks : [],
          hasAnyManualWeekVehicle: Boolean(payload.hasAnyManualWeekVehicle),
          mondayCalendarUrl: String(payload.mondayCalendarUrl ?? ''),
          icalFeedEnabled: Boolean(payload.icalFeedEnabled),
          isTest,
          config: smtpConfig,
        });

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        if (!isTest && weekKey) {
          await db.query(
            `UPDATE users
                SET last_weekly_briefing_week = $1,
                    updated_at = NOW()
              WHERE id = $2`,
            [weekKey, String(job.instructor_id)],
          );
        }
        await recordSecurityAuditEvent({
          eventType: 'WEEKLY_INSTRUCTOR_BRIEFING_SENT',
          userId: String(job.instructor_id),
          email: instEmail,
          details: {
            weekKey,
            isTest,
            publishedLessonsCount: Number(payload.publishedLessonsCount ?? 0),
          },
        });
        summary.sent += 1;
      } else if (jobType === 'cascade_fallback') {
        const fbSchoolId = payload.schoolId ? String(payload.schoolId) : '';
        const fbStudentId = job.student_id ? String(job.student_id) : '';
        const fbLessonId = job.lesson_id ? String(job.lesson_id) : null;
        const rawMessage = payload.message as MultiChannelMessagePayload | undefined;
        const preferredFallbackChannels = Array.isArray(payload.preferredFallbackChannels)
          ? (payload.preferredFallbackChannels.filter(
              (c: unknown): c is 'whatsapp' | 'sms' => c === 'whatsapp' || c === 'sms',
            ) as Array<'whatsapp' | 'sms'>)
          : (['whatsapp', 'sms'] as Array<'whatsapp' | 'sms'>);

        if (!fbSchoolId || !fbStudentId || !rawMessage || preferredFallbackChannels.length === 0) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = 'Unvollständiger Cascade-Fallback-Payload',
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        let cancelReason: string | null = null;
        if (fbLessonId) {
          const liveRideRes = await db
            .query(
              `SELECT status, COALESCE(is_published, TRUE) AS is_published
                 FROM planned_rides
                WHERE id = $1
                LIMIT 1`,
              [fbLessonId],
            )
            .catch(() => ({ rows: [] as Array<{ status?: string; is_published?: boolean }> }));
          const liveRide = liveRideRes.rows[0];
          if (
            liveRide &&
            (!isRideActiveStatus(liveRide.status as LessonStatus) ||
              liveRide.is_published === false)
          ) {
            cancelReason = 'Termin inzwischen abgesagt oder nicht mehr aktiv';
          }
          if (!cancelReason) {
            const readRes = await db
              .query(
                `SELECT 1 FROM notification_logs
                  WHERE school_id = $1 AND user_id = $2 AND lesson_id = $3 AND status = 'read'
                  LIMIT 1`,
                [fbSchoolId, fbStudentId, fbLessonId],
              )
              .catch(() => ({ rows: [] }));
            if (readRes.rows.length > 0) {
              cancelReason = 'Bereits als gelesen/bestätigt protokolliert';
            }
          }
        }

        if (cancelReason) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = $2,
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId, cancelReason],
          );
          summary.cancelled += 1;
          continue;
        }

        const fbRes = await dispatchMultiChannelNotification(
          {
            schoolId: fbSchoolId,
            studentId: fbStudentId,
            lessonId: fbLessonId,
            jobId,
            mode: 'cascade',
            scheduleCascadeFallback: false,
            skipEmailChannel: true,
            cascadeOverride: preferredFallbackChannels,
            message: rawMessage,
          },
          { db, now },
        );

        if (fbRes.deliveredChannels.length === 0) {
          await db.query(
            `UPDATE notification_jobs
                SET status = 'cancelled',
                    last_error = 'Kein aktiver Fallback-Kanal (WhatsApp/SMS) zustellbar',
                    updated_at = NOW()
              WHERE id = $1`,
            [jobId],
          );
          summary.cancelled += 1;
          continue;
        }

        await db.query(
          `UPDATE notification_jobs
              SET status = 'sent',
                  sent_at = NOW(),
                  attempts = attempts + 1,
                  last_error = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId],
        );
        summary.sent += 1;
      }

      if (batchDelayMs > 0 && idx < jobs.length - 1) {
        await sleep(batchDelayMs);
      }
    } catch (err) {
      const nextAttempts = Number(job.attempts ?? 0) + 1;
      const maxAttempts = Number(job.max_attempts ?? 3);
      const permanentBounce =
        jobType !== 'student_cancellation_push' && isPermanentSmtpBounceError(err);
      const errInfo =
        jobType === 'student_cancellation_push'
          ? {
              errorCode: 'WEB_PUSH_FAILED',
              message: err instanceof Error ? err.message : String(err),
            }
          : describeSmtpError(err);
      const errText = `${errInfo.errorCode}: ${errInfo.message}`.slice(0, 500);

      if (permanentBounce || nextAttempts >= maxAttempts) {
        await db.query(
          `UPDATE notification_jobs
              SET status = 'failed',
                  attempts = $2,
                  last_error = $3,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId, nextAttempts, errText],
        );
        summary.failed += 1;
      } else {
        const delayMin = computeRetryBackoffMinutes(nextAttempts);
        const nextRetryAt = new Date(now.getTime() + delayMin * 60 * 1000);
        await db.query(
          `UPDATE notification_jobs
              SET status = 'pending',
                  attempts = $2,
                  next_attempt_at = $3,
                  last_error = $4,
                  updated_at = NOW()
            WHERE id = $1`,
          [jobId, nextAttempts, nextRetryAt.toISOString(), errText],
        );
        summary.retried += 1;
      }
    }
  }

  return summary;
}

export function triggerNotificationWorkerSoon(): void {
  if (isWorkerRunning) {
    rerunWorkerRequested = true;
    return;
  }
  void (async () => {
    if (isWorkerRunning) {
      rerunWorkerRequested = true;
      return;
    }
    isWorkerRunning = true;
    try {
      do {
        rerunWorkerRequested = false;
        await processDueNotificationJobs({ limit: DEFAULT_BATCH_LIMIT });
      } while (rerunWorkerRequested);
    } catch (err) {
      console.error('[notification-worker] Sofortverarbeitung fehlgeschlagen:', err);
    } finally {
      isWorkerRunning = false;
    }
  })();
}

export function startNotificationWorker(): void {
  if (workerTimer) return;
  workerTimer = setInterval(async () => {
    if (isWorkerRunning) return;
    isWorkerRunning = true;
    try {
      const res = await processDueNotificationJobs({ limit: DEFAULT_BATCH_LIMIT });
      if (res.sent > 0 || res.failed > 0 || res.retried > 0) {
        console.log('[notification-worker] Verarbeitet:', JSON.stringify(res));
      }
    } catch (err) {
      console.error('[notification-worker] Tick-Fehler:', err);
    } finally {
      isWorkerRunning = false;
    }
  }, WORKER_INTERVAL_MS);
  workerTimer.unref();
}

export function stopNotificationWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
