import { createHash } from 'node:crypto';
import { getPool } from '../db.js';
import type { LessonStatus, RideCategory } from '../types.js';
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
import { getBerlinTodayIso } from './lessonStatus.js';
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
  await getDb(db).query(
    `UPDATE notification_jobs
        SET status = 'cancelled',
            last_error = $2,
            updated_at = NOW()
      WHERE lesson_id = $1
        AND job_type = 'ride_reminder'
        AND status = 'pending'`,
    [lessonId, reason],
  );
}

export async function cancelPendingRemindersForStudent(
  studentId: string,
  reason = 'Terminerinnerungen für Fahrschüler deaktiviert',
  db?: QueryRunner,
): Promise<void> {
  await getDb(db).query(
    `UPDATE notification_jobs
        SET status = 'cancelled',
            last_error = $2,
            updated_at = NOW()
      WHERE student_id = $1
        AND job_type IN ('ride_reminder', 'practical_exam_reminder')
        AND status = 'pending'`,
    [studentId, reason],
  );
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
          dateLabel: String(payload.dateLabel ?? formatWeekdayDateDe(effectiveLessonDate)),
          startTime: effectiveStartTime,
          endTime: effectiveEndTime,
          durationMin: effectiveDurationMin,
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          lessonTopic:
            live.lesson_topic !== undefined
              ? live.lesson_topic
                ? String(live.lesson_topic).trim()
                : null
              : payload.lessonTopic
                ? String(payload.lessonTopic).trim()
                : null,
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

        await sendRideCreatedEmail({
          to: studentEmail,
          studentId: String(job.student_id),
          lessonId,
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          lessonDate: liveLessonDate,
          dateLabel: formatWeekdayDateDe(liveLessonDate),
          startTime: liveStartTime,
          endTime: liveEndTime,
          durationMin,
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          lessonTopic:
            live.lesson_topic !== undefined
              ? live.lesson_topic
                ? String(live.lesson_topic).trim()
                : null
              : payload.lessonTopic
                ? String(payload.lessonTopic).trim()
                : null,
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
        const cancelLessonId = String(payload.lessonId ?? job.lesson_id ?? '');
        const cancelDate = String(payload.lessonDate ?? '');
        await sendRideCancelledEmail({
          to: studentEmail,
          studentId: String(job.student_id),
          lessonId: cancelLessonId,
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          lessonDate: cancelDate,
          dateLabel: String(payload.dateLabel ?? formatWeekdayDateDe(cancelDate)),
          startTime: String(payload.startTime ?? ''),
          endTime: String(payload.endTime ?? ''),
          durationMin: Math.max(15, Number(payload.durationMin ?? 45)),
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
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
          dateLabel: String(payload.dateLabel ?? formatWeekdayDateDe(reassignedDate)),
          startTime: String(payload.startTime ?? ''),
          endTime: String(payload.endTime ?? ''),
          durationMin: Math.max(15, Number(payload.durationMin ?? 45)),
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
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
        await sendShortNoticeOfferEmail({
          to: recipient,
          studentId: String(job.student_id),
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          dateLabel: String(payload.dateLabel ?? formatWeekdayDateDe(offerDate)),
          startTime: offerStart,
          endTime: offerEnd,
          durationMin: Number(payload.durationMin ?? 45),
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          lessonTopic: payload.lessonTopic ? String(payload.lessonTopic) : null,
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
        await sendSlotSwapOfferEmail({
          to: recipient,
          studentId: String(job.student_id ?? ''),
          studentName: String(payload.studentName ?? 'Fahrschüler'),
          instructorName: String(payload.instructorName ?? 'Fahrlehrer'),
          schoolName: payload.schoolName ? String(payload.schoolName) : null,
          dateLabel: String(payload.dateLabel ?? ''),
          startTime: String(payload.startTime ?? ''),
          endTime: String(payload.endTime ?? ''),
          durationMin: Number(payload.durationMin ?? 45),
          categoryLabel: String(payload.categoryLabel ?? 'Fahrstunde'),
          lessonTopic: payload.lessonTopic ? String(payload.lessonTopic) : null,
          vehicleLabel: String(payload.vehicleLabel ?? 'Ausbildungsfahrzeug'),
          pickupAddress: String(payload.pickupAddress ?? ''),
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
