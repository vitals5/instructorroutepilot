import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-lesson-creation-ics!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-lesson-creation-ics!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface UserRow {
  id: string;
  email: string | null;
  password_hash: string | null;
  role: 'admin' | 'instructor' | 'student';
  full_name: string;
  short_code: string | null;
  phone: string | null;
  instructor_id: string | null;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE' | 'A' | 'A2' | 'A1' | 'AM';
  completed_lessons_count: number;
  completed_regular_units: number;
  completed_overland_units: number;
  completed_highway_units: number;
  completed_night_units: number;
  completed_special_units: number;
  b197_switch_at_lesson: number | null;
  vehicle_override_id: string | null;
  secondary_vehicle_override_id: string | null;
  transmission_override: null;
  desired_lessons_per_week: number;
  lesson_duration_min: number;
  student_status: 'active' | 'paused' | 'completed';
  notes: string | null;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  account_status: 'pending_activation' | 'active' | 'disabled';
  activated_at: Date | null;
  invite_delivery_status: 'not_sent' | 'sent' | 'failed' | null;
  invite_delivery_error: string | null;
  invite_last_sent_at: Date | null;
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  reminder_offset_hours: number;
  notify_on_student_cancel: boolean;
  min_cancel_notice_hours: number;
  notify_student_on_lesson_created: boolean;
}

interface VehicleRow {
  id: string;
  instructor_id: string;
  code: string;
  label: string;
  vehicle_type: string;
  transmission: 'manual' | 'automatic' | 'none';
  compatible_classes: string[];
  home_location: string;
  home_branch_id: string | null;
  used_privately: boolean;
  is_default_for_transmission: boolean;
  is_active: boolean;
  color: string;
}

interface RideRow {
  id: string;
  instructor_id: string;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: string;
  category: string;
  lesson_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  pickup_type: string;
  pickup_label: string;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_type: string;
  dropoff_label: string;
  dropoff_address: string;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  estimated_deadhead_min: number;
  estimated_deadhead_km: number;
  counted_units: number;
  counted_category: string | null;
  status: string;
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
}

interface JobRow {
  id: string;
  job_type: 'ride_reminder' | 'ride_created_notice' | 'student_cancellation_alert';
  idempotency_key: string;
  instructor_id: string;
  student_id: string;
  lesson_id: string | null;
  recipient_email: string;
  payload: Record<string, unknown>;
  scheduled_for: Date;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled';
  attempts: number;
  max_attempts: number;
  next_attempt_at: Date;
  sent_at: Date | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
}

const memDb = {
  users: [] as UserRow[],
  vehicles: [] as VehicleRow[],
  rides: [] as RideRow[],
  jobs: [] as JobRow[],
  auditLogs: [] as Array<{ eventType: string; emailHash: string | null; details: unknown }>,
};

function runMockQuery(
  sqlRaw: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditLogs.push({
      eventType: String(params[0]),
      emailHash: params[2] ? String(params[2]) : null,
      details: JSON.parse(String(params[4] ?? '{}')),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM smtp_settings WHERE id = 1')) {
    return { rows: [], rowCount: 0 };
  }

  // Auth lookup
  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const user = memDb.users.find((u) => u.id === String(params[0]));
    return { rows: user ? [{ ...user }] : [], rowCount: user ? 1 : 0 };
  }

  // Instructor profile load & notification update
  if (
    sql.includes("FROM users WHERE id = $1 AND role IN ('instructor', 'school_admin')") ||
    sql.includes("FROM users WHERE id = $1 AND role = 'instructor'")
  ) {
    const user = memDb.users.find(
      (u) => u.id === String(params[0]) && (u.role === 'instructor' || (u.role as string) === 'school_admin'),
    );
    return { rows: user ? [{ ...user }] : [], rowCount: user ? 1 : 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const user = memDb.users.find((u) => u.id === String(params[0]));
    return { rows: user ? [{ school_id: user.instructor_id ?? user.id }] : [], rowCount: user ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1') ||
    sql.startsWith('SELECT id, full_name FROM users WHERE school_id = $1')
  ) {
    const insts = memDb.users.filter((u) => u.role === 'instructor' || (u.role as string) === 'school_admin');
    return { rows: insts.map((u) => ({ ...u })), rowCount: insts.length };
  }

  if (sql.startsWith('UPDATE users SET reminders_master_enabled = $1,')) {
    const inst = memDb.users.find(
      (u) => u.id === String(params[5]) && (u.role === 'instructor' || (u.role as string) === 'school_admin'),
    );
    if (inst) {
      inst.reminders_master_enabled = Boolean(params[0]);
      if (params[1] !== null && params[1] !== undefined) {
        inst.reminder_offset_hours = Number(params[1]);
      }
      inst.notify_on_student_cancel = Boolean(params[2]);
      inst.min_cancel_notice_hours = Number(params[3]);
      if (params[4] !== null && params[4] !== undefined) {
        inst.notify_student_on_lesson_created = Boolean(params[4]);
      }
    }
    return { rows: [], rowCount: inst ? 1 : 0 };
  }

  // Workspace & conflict loaders
  if (sql.startsWith('SELECT * FROM work_rules WHERE instructor_id = $1')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.startsWith('SELECT * FROM branches')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.startsWith('SELECT * FROM blocked_periods WHERE instructor_id = $1') || sql.includes('FROM blocked_periods')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes('FROM lesson_topic_templates')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.startsWith('SELECT * FROM vehicles WHERE instructor_id = $1') || sql.includes('FROM vehicles v')) {
    const rows = memDb.vehicles.filter((v) => v.instructor_id === String(params[0]));
    return { rows: rows.map((v) => ({ ...v })), rowCount: rows.length };
  }
  if (
    sql.startsWith("SELECT * FROM users WHERE instructor_id = $1 AND role = 'student'") ||
    (sql.includes('FROM users u') && sql.includes("u.role = 'student'"))
  ) {
    const rows = memDb.users.filter(
      (u) => u.instructor_id === String(params[0]) && u.role === 'student',
    );
    return { rows: rows.map((u) => ({ ...u })), rowCount: rows.length };
  }
  if (
    sql.startsWith('SELECT * FROM student_availabilities') ||
    sql.startsWith('SELECT student_id FROM instructor_student_favorites') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools') ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.startsWith('SELECT DISTINCT ON (student_id) student_id, token_encrypted, expires_at')) {
    return { rows: [], rowCount: 0 };
  }
  if (
    sql.startsWith('SELECT * FROM planned_rides WHERE instructor_id = $1') ||
    (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.instructor_id = $1')) ||
    (sql.includes('FROM planned_rides pr') && sql.includes('WHERE (pr.school_id = $1'))
  ) {
    const rows = memDb.rides.filter((r) => r.instructor_id === String(params[0]));
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }
  if (sql.includes('FROM planned_rides r') && sql.includes('LEFT JOIN users inst ON inst.id = r.instructor_id')) {
    const dates = (params[1] as string[]) ?? [];
    const rows = memDb.rides
      .filter((r) => dates.includes(r.lesson_date) && !['cancelled', 'cancelled_by_student', 'no_show'].includes(r.status))
      .map((r) => ({ ...r }));
    return { rows, rowCount: rows.length };
  }
  if (
    sql.includes('FROM planned_rides') &&
    sql.includes('WHERE school_id = $1') &&
    sql.includes('AND lesson_date = $2::date')
  ) {
    const rows = memDb.rides
      .filter((r) => r.lesson_date === String(params[1]) && !['cancelled', 'cancelled_by_student', 'no_show'].includes(r.status))
      .map((r) => ({ ...r }));
    return { rows, rowCount: rows.length };
  }

  // Resync helpers
  if (sql.startsWith('SELECT id FROM planned_rides WHERE instructor_id = $1 AND lesson_date >=')) {
    const rows = memDb.rides
      .filter((r) => r.instructor_id === String(params[0]) && r.lesson_date >= String(params[1]))
      .map((r) => ({ id: r.id }));
    return { rows, rowCount: rows.length };
  }

  // Insert planned_rides (v2.0.0: includes school_id & created_by_user_id prefix)
  if (sql.startsWith('INSERT INTO planned_rides (')) {
    const id = randomUUID();
    const hasSchoolCols = sql.includes('school_id, instructor_id, created_by_user_id');
    const off = hasSchoolCols ? 2 : 0;
    const row: RideRow = {
      id,
      instructor_id: String(params[hasSchoolCols ? 1 : 0]),
      student_id: String(params[1 + off]),
      branch_id: (params[2 + off] as string | null) ?? null,
      vehicle_id: (params[3 + off] as string | null) ?? null,
      secondary_vehicle_id: (params[4 + off] as string | null) ?? null,
      transmission: String(params[5 + off]),
      category: String(params[6 + off]),
      lesson_date: String(params[7 + off]),
      start_time: String(params[8 + off]),
      end_time: String(params[9 + off]),
      duration_min: Number(params[10 + off]),
      pickup_type: String(params[11 + off]),
      pickup_label: String(params[12 + off]),
      pickup_address: String(params[13 + off]),
      pickup_lat: (params[14 + off] as number | null) ?? null,
      pickup_lng: (params[15 + off] as number | null) ?? null,
      dropoff_type: String(params[16 + off]),
      dropoff_label: String(params[17 + off]),
      dropoff_address: String(params[18 + off]),
      dropoff_lat: (params[19 + off] as number | null) ?? null,
      dropoff_lng: (params[20 + off] as number | null) ?? null,
      estimated_deadhead_min: Number(params[21 + off]),
      estimated_deadhead_km: Number(params[22 + off]),
      counted_units: 0,
      counted_category: null,
      status: String(params[23 + off]),
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: (params[24 + off] as string | null) ?? null,
      source: (params[25 + off] as 'manual' | 'ai') ?? 'manual',
    };
    memDb.rides.push(row);
    return { rows: [{ id }], rowCount: 1 };
  }

  // Status update on planned_rides (PATCH /api/instructor/lessons/:id/status)
  if (
    sql.startsWith('SELECT student_id, instructor_id, vehicle_id, secondary_vehicle_id,') ||
    sql.startsWith('SELECT student_id, duration_min, category, counted_units, counted_category FROM planned_rides')
  ) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[0]) && x.instructor_id === String(params[1]),
    );
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }
  if (sql.startsWith('UPDATE planned_rides SET status = $1, ai_note = CASE WHEN $2::boolean')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[3]) && x.instructor_id === String(params[4]),
    );
    if (r) {
      r.status = String(params[0]);
      if (params[1]) {
        r.ai_note = params[2] ? String(params[2]) : null;
      }
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }
  if (sql.startsWith('UPDATE planned_rides SET counted_units = $1, counted_category = $2 WHERE id = $3')) {
    const r = memDb.rides.find((x) => x.id === String(params[2]));
    if (r) {
      r.counted_units = Number(params[0]);
      r.counted_category = params[1] ? String(params[1]) : null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // Notification queries: syncRideReminderJob vs enqueueRideCreatedNotice
  if (
    sql.includes('FROM planned_rides r') &&
    (sql.includes('i.reminders_master_enabled') || sql.includes('i.notify_student_on_lesson_created'))
  ) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id);
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
    const veh = memDb.vehicles.find((v) => v.id === r.vehicle_id);
    if (!stu || !inst) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          lesson_id: r.id,
          instructor_id: r.instructor_id,
          student_id: r.student_id,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          end_time: r.end_time,
          duration_min: r.duration_min,
          category: r.category,
          pickup_label: r.pickup_label,
          pickup_address: r.pickup_address,
          dropoff_label: r.dropoff_label,
          dropoff_address: r.dropoff_address,
          lesson_status: r.status,
          vehicle_code: veh?.code ?? '',
          vehicle_label: veh?.label ?? 'Ausbildungsfahrzeug',
          student_name: stu.full_name,
          student_email: stu.email,
          student_is_active: stu.is_active,
          student_account_status: stu.account_status,
          reminder_emails_enabled: stu.reminder_emails_enabled,
          instructor_name: inst.full_name,
          reminders_master_enabled: inst.reminders_master_enabled,
          reminder_offset_hours: inst.reminder_offset_hours,
          notify_student_on_lesson_created: inst.notify_student_on_lesson_created,
        },
      ],
      rowCount: 1,
    };
  }

  // Live checks inside processDueNotificationJobs
  if (sql.startsWith('SELECT r.status AS lesson_status,')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id);
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
    if (!stu || !inst) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          lesson_status: r.status,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          end_time: r.end_time,
          student_email: stu.email,
          student_is_active: stu.is_active,
          student_account_status: stu.account_status,
          reminder_emails_enabled: stu.reminder_emails_enabled,
          reminders_master_enabled: inst.reminders_master_enabled,
        },
      ],
      rowCount: 1,
    };
  }

  // Cancel pending jobs
  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'")) {
    let count = 0;
    const isCreatedNotice = sql.includes("AND job_type = 'ride_created_notice'");
    const targetType = isCreatedNotice ? 'ride_created_notice' : 'ride_reminder';
    const keepKey = sql.includes('idempotency_key <> $2') ? String(params[1]) : null;
    for (const j of memDb.jobs) {
      if (
        j.lesson_id === String(params[0]) &&
        j.job_type === targetType &&
        j.status === 'pending' &&
        (!keepKey || j.idempotency_key !== keepKey)
      ) {
        j.status = 'cancelled';
        j.last_error = String(params[1]);
        count += 1;
      }
    }
    return { rows: [], rowCount: count };
  }

  // Insert ride_reminder or ride_created_notice job
  if (sql.startsWith("INSERT INTO notification_jobs ( job_type, idempotency_key, instructor_id, student_id, lesson_id, recipient_email, payload, scheduled_for, status, next_attempt_at ) VALUES ('ride_reminder'")) {
    const key = String(params[0]);
    const scheduled = new Date(String(params[6]));
    const existing = memDb.jobs.find((j) => j.idempotency_key === key);
    if (!existing) {
      memDb.jobs.push({
        id: randomUUID(),
        job_type: 'ride_reminder',
        idempotency_key: key,
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: String(params[3]),
        recipient_email: String(params[4]),
        payload: JSON.parse(String(params[5])),
        scheduled_for: scheduled,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        next_attempt_at: scheduled,
        sent_at: null,
        last_error: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
    } else if (existing.status === 'cancelled') {
      existing.status = 'pending';
      existing.payload = JSON.parse(String(params[5]));
      existing.scheduled_for = scheduled;
      existing.next_attempt_at = scheduled;
      existing.last_error = null;
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith("INSERT INTO notification_jobs ( job_type, idempotency_key, instructor_id, student_id, lesson_id, recipient_email, payload, scheduled_for, status, next_attempt_at ) VALUES ('ride_created_notice'")) {
    const key = String(params[0]);
    const scheduled = new Date(String(params[6]));
    if (!memDb.jobs.some((j) => j.idempotency_key === key)) {
      memDb.jobs.push({
        id: randomUUID(),
        job_type: 'ride_created_notice',
        idempotency_key: key,
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: String(params[3]),
        recipient_email: String(params[4]),
        payload: JSON.parse(String(params[5])),
        scheduled_for: scheduled,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        next_attempt_at: scheduled,
        sent_at: null,
        last_error: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
    }
    return { rows: [], rowCount: 1 };
  }

  // Worker job queries
  if (sql.includes("FROM notification_jobs WHERE status = 'pending' AND next_attempt_at <=")) {
    const nowMs = new Date(String(params[0])).getTime();
    const limit = Number(params[1]);
    const due = memDb.jobs
      .filter((j) => j.status === 'pending' && j.next_attempt_at.getTime() <= nowMs)
      .slice(0, limit);
    return { rows: due as unknown as Record<string, unknown>[], rowCount: due.length };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'processing'")) {
    const ids = (params[0] as string[]) ?? [];
    for (const j of memDb.jobs) {
      if (ids.includes(j.id)) j.status = 'processing';
    }
    return { rows: [], rowCount: ids.length };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'sent'")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'sent';
      j.attempts += 1;
      j.sent_at = new Date();
      j.last_error = null;
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled', last_error =")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) j.status = 'cancelled';
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'failed'")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'failed';
      j.attempts = Number(params[1]);
      j.last_error = String(params[2]);
    }
    return { rows: [], rowCount: j ? 1 : 0 };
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

vi.mock('../services/notifications.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/notifications.js')>();
  return {
    ...actual,
    triggerNotificationWorkerSoon: vi.fn(),
  };
});

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';
import { buildSingleLessonIcs, foldIcsLine } from '../services/icsBuilder.js';
import { type OutgoingEmailPayload, setMailSenderForTest } from '../services/mailer.js';
import * as notificationsService from '../services/notifications.js';
import { resetAllRateLimitStoresForTest } from '../services/rateLimit.js';

function makeUser(overrides: Partial<UserRow> & { id: string; role: UserRow['role']; full_name: string }): UserRow {
  return {
    email: null,
    password_hash: null,
    short_code: null,
    phone: null,
    instructor_id: null,
    home_street: 'Theresienplatz 10',
    home_postal_code: '94315',
    home_city: 'Straubing',
    home_lat: 48.881,
    home_lng: 12.573,
    default_branch_id: null,
    license_class: 'B',
    completed_lessons_count: 0,
    completed_regular_units: 0,
    completed_overland_units: 0,
    completed_highway_units: 0,
    completed_night_units: 0,
    completed_special_units: 0,
    b197_switch_at_lesson: null,
    vehicle_override_id: null,
    secondary_vehicle_override_id: null,
    transmission_override: null,
    desired_lessons_per_week: 2,
    lesson_duration_min: 45,
    student_status: 'active',
    notes: null,
    is_active: true,
    email_verified: true,
    admin_approved: true,
    account_status: 'active',
    activated_at: new Date(),
    invite_delivery_status: 'sent',
    invite_delivery_error: null,
    invite_last_sent_at: new Date(),
    reminder_emails_enabled: true,
    reminders_master_enabled: true,
    reminder_offset_hours: 12,
    notify_on_student_cancel: true,
    min_cancel_notice_hours: 24,
    notify_student_on_lesson_created: false,
    ...overrides,
  };
}

describe('Lesson Creation Notification Emails & .ics Attachments', () => {
  const sentEmails: OutgoingEmailPayload[] = [];
  let instructorId: string;
  let vehicleId: string;
  let studentActiveId: string;
  let studentOptOutId: string;
  let studentNoEmailId: string;
  let instructorJwt: string;

  beforeEach(() => {
    memDb.users = [];
    memDb.vehicles = [];
    memDb.rides = [];
    memDb.jobs = [];
    memDb.auditLogs = [];
    sentEmails.length = 0;
    resetAllRateLimitStoresForTest();

    process.env.SMTP_HOST = 'smtp.test.local';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_SECURE = 'starttls';
    process.env.SMTP_FROM_EMAIL = 'noreply@vs-net.uk';

    instructorId = randomUUID();
    vehicleId = randomUUID();
    studentActiveId = randomUUID();
    studentOptOutId = randomUUID();
    studentNoEmailId = randomUUID();

    memDb.users.push(
      makeUser({
        id: instructorId,
        role: 'instructor',
        full_name: 'Viktor Steckler',
        email: 'viktor@vs-net.uk',
      }),
      makeUser({
        id: studentActiveId,
        role: 'student',
        instructor_id: instructorId,
        full_name: 'Mia Schüler',
        email: 'mia@example.de',
        reminder_emails_enabled: true,
      }),
      makeUser({
        id: studentOptOutId,
        role: 'student',
        instructor_id: instructorId,
        full_name: 'Paul OptOut',
        email: 'paul@example.de',
        reminder_emails_enabled: false,
      }),
      makeUser({
        id: studentNoEmailId,
        role: 'student',
        instructor_id: instructorId,
        full_name: 'Lena OhneMail',
        email: null,
        reminder_emails_enabled: true,
      }),
    );

    memDb.vehicles.push({
      id: vehicleId,
      instructor_id: instructorId,
      code: 'RMB 828',
      label: 'VW Golf Schalter',
      vehicle_type: 'car_manual',
      transmission: 'manual',
      compatible_classes: ['B', 'B197'],
      home_location: 'Straubing',
      home_branch_id: null,
      used_privately: false,
      is_default_for_transmission: true,
      is_active: true,
      color: '#0f766e',
    });

    instructorJwt = signJwt({
      sub: instructorId,
      role: 'instructor',
      instructorId: null,
    });

    setMailSenderForTest((payload) => {
      sentEmails.push(payload);
    });
  });

  afterEach(() => {
    setMailSenderForTest(null);
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_SECURE;
    delete process.env.SMTP_FROM_EMAIL;
    vi.restoreAllMocks();
  });

  it('builds RFC 5545 single-lesson .ics files with VTIMEZONE, escaping, VALARM, and UTF-8 safe line folding', () => {
    const ics = buildSingleLessonIcs({
      lessonId: 'lesson-123',
      lessonDate: '2099-07-15',
      startTime: '14:00',
      endTime: '',
      durationMin: 90,
      categoryLabel: 'Überlandfahrt, B197; Test',
      vehicleLabel: 'RMB 828 (VW Golf)',
      studentName: 'Jürgen Müller-Straße',
      instructorName: 'Viktor Steckler',
      pickupLabel: 'Wohnort\\Nord',
      pickupAddress: 'Äußere Passauer Straße 123, 94315 Straubing — Treffpunkt direkt an der Einfahrt gegenüber dem Café',
      dropoffLabel: 'Filiale',
      dropoffAddress: 'Bahnhofplatz 1, 94315 Straubing',
      now: new Date('2026-12-01T10:00:00.000Z'),
    });

    expect(ics.filename).toBe('fahrstunde-2099-07-15-1400.ics');
    expect(ics.contentType).toBe('text/calendar; charset=utf-8; method=PUBLISH');
    expect(ics.content.endsWith('\r\n')).toBe(true);
    expect(ics.content).toContain('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n');
    expect(ics.content).toContain('TZID:Europe/Berlin');
    expect(ics.content).toContain('UID:lesson-123@instructorroutepilot.local');
    expect(ics.content).toContain('DTSTART;TZID=Europe/Berlin:20990715T140000');
    expect(ics.content).toContain('DTEND;TZID=Europe/Berlin:20990715T153000');
    expect(ics.content).toContain('BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT60M');

    const unfolded = ics.content.replace(/\r\n /g, '');
    expect(unfolded).toContain('SUMMARY:Fahrstunde (Überlandfahrt\\, B197\\; Test) · Viktor Steckler');
    expect(unfolded).toContain('LOCATION:Äußere Passauer Straße 123\\, 94315 Straubing');

    const physicalLines = ics.content.split('\r\n').filter((l) => l.length > 0);
    for (const line of physicalLines) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }

    const foldedSample = foldIcsLine(
      'DESCRIPTION:Sehr langer Text mit vielen Ümläuten äöüß äöüß äöüß äöüß äöüß äöüß äöüß',
    );
    for (const part of foldedSample.split('\r\n')) {
      expect(Buffer.byteLength(part, 'utf8')).toBeLessThanOrEqual(75);
      expect(Buffer.from(part, 'utf8').toString('utf8')).toBe(part);
    }
  });

  it('persists notifyStudentOnLessonCreated in notification settings and triggers manual lesson emails optionally with .ics attachment', async () => {
    const app = await createApp();

    // Default workspace setting is false
    const wsBefore = await app.inject({
      method: 'GET',
      url: '/api/instructor/workspace',
      headers: { authorization: `Bearer ${instructorJwt}` },
    });
    expect(wsBefore.statusCode).toBe(200);
    expect(wsBefore.json().instructorProfile.notifyStudentOnLessonCreated).toBe(false);

    // Enable instructor default via PUT /api/instructor/notification-settings
    const putSettings = await app.inject({
      method: 'PUT',
      url: '/api/instructor/notification-settings',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        remindersMasterEnabled: true,
        reminderOffsetHours: 12,
        notifyOnStudentCancel: true,
        minCancelNoticeHours: 24,
        notifyStudentOnLessonCreated: true,
      },
    });
    expect(putSettings.statusCode).toBe(200);
    expect(putSettings.json().instructorProfile.notifyStudentOnLessonCreated).toBe(true);

    // Unified settings form may omit legacy reminderOffsetHours -> preserves existing DB offset
    const putWithoutOffset = await app.inject({
      method: 'PUT',
      url: '/api/instructor/notification-settings',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        remindersMasterEnabled: true,
        notifyOnStudentCancel: true,
        minCancelNoticeHours: 24,
        notifyStudentOnLessonCreated: true,
      },
    });
    expect(putWithoutOffset.statusCode).toBe(200);
    expect(putWithoutOffset.json().instructorProfile.reminderOffsetHours).toBe(12);

    // Manual lesson creation inherits default TRUE when sendCreationEmail is omitted
    const createDefault = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        studentId: studentActiveId,
        date: '2099-08-10',
        startTime: '10:00',
        endTime: '11:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(createDefault.statusCode).toBe(201);
    expect(createDefault.json().notificationsQueued).toBe(1);

    // Explicit override sendCreationEmail: false suppresses email despite default true
    const createSuppressed = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        studentId: studentActiveId,
        date: '2099-08-11',
        startTime: '10:00',
        endTime: '11:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
        sendCreationEmail: false,
      },
    });
    expect(createSuppressed.statusCode).toBe(201);
    expect(createSuppressed.json().notificationsQueued).toBe(0);

    // Draft / past / opted-out lessons do NOT queue creation emails even if sendCreationEmail: true
    const createDraft = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        studentId: studentActiveId,
        date: '2099-08-12',
        startTime: '10:00',
        endTime: '11:30',
        status: 'draft',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
        sendCreationEmail: true,
      },
    });
    expect(createDraft.statusCode).toBe(201);
    expect(createDraft.json().notificationsQueued).toBe(0);

    const createPast = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        studentId: studentActiveId,
        date: '2020-01-10',
        startTime: '10:00',
        endTime: '11:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
        sendCreationEmail: true,
      },
    });
    expect(createPast.statusCode).toBe(201);
    expect(createPast.json().notificationsQueued).toBe(0);

    // Process pending creation notice now
    const workerRes = await notificationsService.processDueNotificationJobs({
      now: new Date(),
      batchDelayMs: 0,
    });
    expect(workerRes.sent).toBe(1);
    const createdMails = sentEmails.filter((m) => m.kind === 'ride_created_notice');
    expect(createdMails).toHaveLength(1);
    expect(createdMails[0].to).toBe('mia@example.de');
    expect(createdMails[0].attachments).toHaveLength(1);
    expect(createdMails[0].attachments?.[0].filename).toBe('fahrstunde-2099-08-10-1000.ics');
    expect(createdMails[0].attachments?.[0].content).toContain(
      `UID:${memDb.rides[0].id}@instructorroutepilot.local`,
    );
    expect(createdMails[0].attachments?.[0].content).toContain(
      'DTSTART;TZID=Europe/Berlin:20990810T100000',
    );
    expect(memDb.auditLogs.some((a) => a.eventType === 'LESSON_CREATED_NOTICE_SENT')).toBe(true);

    await app.close();
  });

  it('queues AI planner batch creation notices for confirmed lessons only and respects opt-out & pre-send cancellation', async () => {
    const app = await createApp();

    // Batch as 'draft' with sendCreationEmail: true must NOT send emails
    const draftBatch = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons/batch',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        status: 'draft',
        sendCreationEmail: true,
        lessons: [
          {
            studentId: studentActiveId,
            date: '2099-09-01',
            startTime: '09:00',
            endTime: '10:30',
            status: 'draft',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
        ],
      },
    });
    expect(draftBatch.statusCode).toBe(201);
    expect(draftBatch.json().notificationsQueued).toBe(0);

    // Batch as 'confirmed' with sendCreationEmail: true only queues eligible active student
    const confirmedBatch = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons/batch',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        status: 'confirmed',
        sendCreationEmail: true,
        lessons: [
          {
            studentId: studentActiveId,
            date: '2099-09-02',
            startTime: '11:00',
            endTime: '12:30',
            status: 'confirmed',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
          {
            studentId: studentOptOutId,
            date: '2099-09-02',
            startTime: '13:00',
            endTime: '14:30',
            status: 'confirmed',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
          {
            studentId: studentNoEmailId,
            date: '2099-09-02',
            startTime: '15:00',
            endTime: '16:30',
            status: 'confirmed',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
        ],
      },
    });
    expect(confirmedBatch.statusCode).toBe(201);
    expect(confirmedBatch.json().notificationsQueued).toBe(1);

    // Create another lesson then cancel it before worker runs -> notice job gets cancelled
    const tempLessonRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: {
        studentId: studentActiveId,
        date: '2099-09-03',
        startTime: '14:00',
        endTime: '15:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
        sendCreationEmail: true,
      },
    });
    expect(tempLessonRes.statusCode).toBe(201);
    expect(tempLessonRes.json().notificationsQueued).toBe(1);
    const tempRide = memDb.rides.find((r) => r.lesson_date === '2099-09-03')!;

    const cancelRes = await app.inject({
      method: 'PATCH',
      url: `/api/instructor/lessons/${tempRide.id}/status`,
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: { status: 'cancelled' },
    });
    expect(cancelRes.statusCode).toBe(200);

    // Run worker at creation time -> only 2099-09-02 created notice should be sent
    const runImmediate = await notificationsService.processDueNotificationJobs({
      now: new Date(),
      batchDelayMs: 0,
    });
    expect(runImmediate.sent).toBe(1);
    expect(sentEmails.filter((m) => m.kind === 'ride_created_notice')).toHaveLength(1);
    expect(sentEmails[0].attachments?.[0].filename).toBe('fahrstunde-2099-09-02-1100.ics');

    // Run worker near 2099-09-02 11:00 Berlin -> scheduled ride_reminder ALSO contains matching .ics attachment
    const reminderDue = new Date('2099-09-02T01:00:00.000Z');
    const runReminder = await notificationsService.processDueNotificationJobs({
      now: reminderDue,
      batchDelayMs: 0,
    });
    expect(runReminder.sent).toBe(1);
    const reminderMail = sentEmails.find((m) => m.kind === 'ride_reminder');
    expect(reminderMail).toBeDefined();
    expect(reminderMail?.attachments).toHaveLength(1);
    expect(reminderMail?.attachments?.[0].filename).toBe('fahrstunde-2099-09-02-1100.ics');
    expect(reminderMail?.attachments?.[0].content).toContain(
      'DTSTART;TZID=Europe/Berlin:20990902T110000',
    );
    expect(reminderMail?.attachments?.[0].content).toContain(
      'DTEND;TZID=Europe/Berlin:20990902T123000',
    );

    await app.close();
  });
});
