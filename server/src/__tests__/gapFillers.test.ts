import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-gap-fillers-test!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-gap-fillers-test!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemUser {
  id: string;
  school_id: string;
  email: string | null;
  password_hash: string | null;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code: string | null;
  phone: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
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
  transmission_override: 'manual' | 'automatic' | 'none' | null;
  desired_lessons_per_week: number;
  lesson_duration_min: number;
  student_status: 'active' | 'paused' | 'completed';
  notes: string | null;
  is_active: boolean;
  email_verified: boolean;
  email_verified_at?: Date | null;
  admin_approved: boolean;
  account_status: 'pending_activation' | 'active' | 'disabled';
  activated_at: Date | null;
  invite_delivery_status: string | null;
  invite_delivery_error: string | null;
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  reminder_offset_hours: number;
  notify_on_student_cancel: boolean;
  min_cancel_notice_hours: number;
  notify_student_on_lesson_created: boolean;
  practical_exam_date: Date | string | null;
  practical_exam_status: 'none' | 'scheduled' | 'passed' | 'failed';
  practical_exam_visible_to_student: boolean;
  estimated_remaining_regular_units: number;
  exam_countdown_buffer_days: number;
  practical_exam_has_time: boolean;
  practical_exam_duration_min: number;
  exam_auto_adjust_weekly_target: boolean;
  practical_exam_failed_at: string | null;
  open_for_short_notice: boolean;
  created_at: Date;
  updated_at: Date;
}

interface MemAvailability {
  id: string;
  student_id: string;
  day_of_week: number | null;
  specific_date: string | null;
  start_time: string;
  end_time: string;
  pickup_override_address: string | null;
  pickup_override_lat: number | null;
  pickup_override_lng: number | null;
  is_exclusion: boolean;
  note: string | null;
}

interface MemRide {
  id: string;
  school_id: string;
  instructor_id: string;
  created_by_user_id: string | null;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: 'manual' | 'automatic' | 'mixed' | 'none';
  category: 'regular' | 'overland' | 'highway' | 'night' | 'special_class' | 'practical_exam';
  lesson_topic: string | null;
  internal_notes: string | null;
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
  status: 'draft' | 'confirmed' | 'locked' | 'completed' | 'cancelled' | 'cancelled_by_student' | 'no_show';
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  counted_units: number;
  counted_category: string | null;
  filled_cancelled_ride_id: string | null;
}

interface MemNotificationJob {
  id: string;
  job_type: string;
  idempotency_key: string;
  instructor_id: string;
  student_id: string | null;
  lesson_id: string | null;
  recipient_email: string;
  payload: Record<string, unknown>;
  scheduled_for: string;
  status: 'pending' | 'processing' | 'sent' | 'cancelled' | 'failed';
  attempts: number;
  max_attempts: number;
  next_attempt_at: string;
  sent_at: string | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
}

const SCHOOL_ID = '11111111-1111-4111-8111-111111111111';
const INSTRUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const COLLEAGUE_ID = '22222222-2222-4222-8222-222222222223';
const VEHICLE_MANUAL_ID = '33333333-3333-4333-8333-333333333331';
const VEHICLE_AUTO_ID = '33333333-3333-4333-8333-333333333332';
const VEHICLE_TRAILER_ID = '33333333-3333-4333-8333-333333333333';
const BRANCH_ID = '44444444-4444-4444-8444-444444444444';

const VEHICLES_ROWS = [
  {
    id: VEHICLE_MANUAL_ID,
    school_id: SCHOOL_ID,
    instructor_id: INSTRUCTOR_ID,
    default_instructor_id: INSTRUCTOR_ID,
    default_instructor_name: 'Ben Lehrer',
    code: 'SR-RP 10',
    label: 'Golf 8 Schalter',
    vehicle_type: 'car_manual',
    transmission: 'manual',
    compatible_classes: ['B', 'B197', 'BE'],
    home_location: 'Hauptfiliale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: true,
    is_active: true,
    color: '#0f766e',
  },
  {
    id: VEHICLE_AUTO_ID,
    school_id: SCHOOL_ID,
    instructor_id: INSTRUCTOR_ID,
    default_instructor_id: INSTRUCTOR_ID,
    default_instructor_name: 'Ben Lehrer',
    code: 'SR-RP 20',
    label: 'ID.3 Automatik',
    vehicle_type: 'car_automatic',
    transmission: 'automatic',
    compatible_classes: ['B197', 'B78', 'B'],
    home_location: 'Hauptfiliale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: true,
    is_active: true,
    color: '#2563eb',
  },
  {
    id: VEHICLE_TRAILER_ID,
    school_id: SCHOOL_ID,
    instructor_id: INSTRUCTOR_ID,
    default_instructor_id: INSTRUCTOR_ID,
    default_instructor_name: 'Ben Lehrer',
    code: 'SR-RP 90',
    label: 'Anhänger BE',
    vehicle_type: 'trailer',
    transmission: 'none',
    compatible_classes: ['BE'],
    home_location: 'Hauptfiliale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: false,
    is_active: true,
    color: '#7c3aed',
  },
];

const memDb = {
  users: [] as MemUser[],
  availabilities: [] as MemAvailability[],
  rides: [] as MemRide[],
  favorites: [] as Array<{ instructor_id: string; student_id: string }>,
  notificationJobs: [] as MemNotificationJob[],
};

function isActiveStatusMock(status: string): boolean {
  return status === 'draft' || status === 'confirmed' || status === 'locked' || status === 'completed';
}

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Straubing' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.startsWith(
      "SELECT id FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor') AND is_active = TRUE",
    )
  ) {
    const inst = memDb.users.find(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'school_admin' || u.role === 'instructor') &&
        u.is_active,
    );
    return { rows: inst ? [{ id: inst.id }] : [], rowCount: inst ? 1 : 0 };
  }

  if (sql.includes("FROM users WHERE id = $1 AND role IN ('instructor', 'school_admin')")) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        (x.role === 'instructor' || x.role === 'school_admin'),
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1') ||
    sql.startsWith('SELECT id, full_name FROM users WHERE school_id = $1')
  ) {
    const list = memDb.users.filter(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'instructor' || u.role === 'school_admin'),
    );
    return { rows: list.map((u) => ({ ...u })), rowCount: list.length };
  }

  if (sql.includes('SELECT id, full_name, email, role, school_id, home_street')) {
    const inst = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        (u.role === 'instructor' || u.role === 'school_admin'),
    );
    return { rows: inst ? [{ ...inst }] : [], rowCount: inst ? 1 : 0 };
  }

  if (sql.startsWith('SELECT full_name FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ full_name: u.full_name }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith("SELECT full_name, is_active, student_status FROM users WHERE id = $1 AND role = 'student'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]) && x.role === 'student');
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.includes('FROM users') &&
    sql.includes("WHERE id = $1 AND role = 'student'") &&
    sql.includes('(school_id = $2 OR instructor_id = $2)')
  ) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        x.role === 'student' &&
        (x.school_id === String(params[1]) || x.instructor_id === String(params[1])),
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.includes('FROM users') &&
    sql.includes('(school_id = $2 OR instructor_id = $2)') &&
    sql.includes("role = 'student'")
  ) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        (x.school_id === String(params[1]) || x.instructor_id === String(params[1])) &&
        x.role === 'student',
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes('WHERE (u.school_id = $1') && sql.includes("u.role = 'student'")) {
    const scopeId = String(params[0]);
    const list = memDb.users
      .filter((u) => (u.school_id === scopeId || u.instructor_id === scopeId) && u.role === 'student')
      .map((u) => {
        const prim = memDb.users.find((inst) => inst.id === (u.primary_instructor_id ?? u.instructor_id));
        const isFav = memDb.favorites.some((f) => f.student_id === u.id);
        return {
          ...u,
          primary_instructor_name: prim?.full_name ?? 'Ben Lehrer',
          is_favorite: isFav,
        };
      });
    return { rows: list, rowCount: list.length };
  }

  if (sql.includes('FROM users u') && sql.includes("WHERE u.id = $1 AND u.role = 'student'")) {
    const stu = memDb.users.find((u) => u.id === String(params[0]) && u.role === 'student');
    if (!stu) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === (stu.primary_instructor_id ?? stu.instructor_id));
    return {
      rows: [
        {
          ...stu,
          school_name: 'Fahrschule Straubing',
          instructor_name: inst?.full_name ?? 'Ben Lehrer',
          instructor_reminders_enabled: true,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE users SET open_for_short_notice = $1')) {
    const nextOpen = Boolean(params[0]);
    const u = memDb.users.find((x) => x.id === String(params[1]) && x.role === 'student');
    if (u) {
      u.open_for_short_notice = nextOpen;
      u.updated_at = new Date();
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET reminder_emails_enabled = $1, open_for_short_notice = $2')) {
    const u = memDb.users.find((x) => x.id === String(params[2]) && x.role === 'student');
    if (u) {
      u.reminder_emails_enabled = Boolean(params[0]);
      u.open_for_short_notice = Boolean(params[1]);
      u.updated_at = new Date();
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET reminder_emails_enabled = $1, updated_at = NOW()')) {
    const u = memDb.users.find((x) => x.id === String(params[1]) && x.role === 'student');
    if (u) {
      u.reminder_emails_enabled = Boolean(params[0]);
      u.updated_at = new Date();
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT v.*, def_inst.full_name AS default_instructor_name FROM vehicles v')) {
    return { rows: VEHICLES_ROWS.map((v) => ({ ...v })), rowCount: VEHICLES_ROWS.length };
  }

  if (sql.startsWith('SELECT * FROM branches')) {
    return {
      rows: [
        {
          id: BRANCH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTRUCTOR_ID,
          name: 'Hauptfiliale',
          street: 'Stadtgraben 1',
          postal_code: '94315',
          city: 'Straubing',
          lat: 48.881,
          lng: 12.573,
          color: '#0f766e',
          is_default_start: true,
          is_default_end: true,
          is_active: true,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT * FROM student_availabilities WHERE student_id = $1')) {
    const hits = memDb.availabilities.filter((a) => a.student_id === String(params[0]));
    return { rows: hits.map((a) => ({ ...a })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT * FROM student_availabilities WHERE student_id = ANY($1::uuid[])')) {
    const ids = new Set((params[0] as string[]) ?? []);
    const hits = memDb.availabilities.filter((a) => ids.has(a.student_id));
    return { rows: hits.map((a) => ({ ...a })), rowCount: hits.length };
  }

  if (sql.includes('FROM instructor_student_favorites')) {
    const instId = String(params[0]);
    const hits = memDb.favorites.filter((f) => f.instructor_id === instId);
    return { rows: hits.map((f) => ({ student_id: f.student_id })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT id FROM planned_rides WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)')) {
    const r = memDb.rides.find(
      (x) =>
        x.id === String(params[0]) &&
        (x.school_id === String(params[1]) || x.instructor_id === String(params[1])),
    );
    return { rows: r ? [{ id: r.id }] : [], rowCount: r ? 1 : 0 };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('WHERE filled_cancelled_ride_id = $1')) {
    const targetId = String(params[0]);
    const hits = memDb.rides.filter(
      (r) => r.filled_cancelled_ride_id === targetId && isActiveStatusMock(r.status),
    );
    return { rows: hits.map((r) => ({ id: r.id })), rowCount: hits.length };
  }

  if (
    sql.includes('SELECT id, start_time, end_time, status FROM planned_rides') &&
    sql.includes('WHERE instructor_id = $1')
  ) {
    const instId = String(params[0]);
    const dateIso = String(params[1]);
    const hits = memDb.rides.filter(
      (r) =>
        r.instructor_id === instId &&
        r.lesson_date === dateIso &&
        isActiveStatusMock(r.status),
    );
    return {
      rows: hits.map((r) => ({
        id: r.id,
        start_time: r.start_time,
        end_time: r.end_time,
        status: r.status,
      })),
      rowCount: hits.length,
    };
  }

  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
    const scopeId = String(params[0]);
    const dates = new Set((params[1] as string[]) ?? []);
    const hits = memDb.rides.filter(
      (r) =>
        (r.school_id === scopeId || r.instructor_id === scopeId) &&
        dates.has(r.lesson_date) &&
        isActiveStatusMock(r.status),
    );
    return {
      rows: hits.map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const stu = memDb.users.find((u) => u.id === r.student_id);
        const veh = VEHICLES_ROWS.find((v) => v.id === r.vehicle_id);
        return {
          id: r.id,
          instructor_id: r.instructor_id,
          student_id: r.student_id,
          vehicle_id: r.vehicle_id,
          secondary_vehicle_id: r.secondary_vehicle_id,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          end_time: r.end_time,
          instructor_name: inst?.full_name ?? 'Ben Lehrer',
          student_name: stu?.full_name ?? 'Fahrschüler',
          vehicle_code: veh?.code ?? 'SR-RP 10',
          vehicle_label: veh?.label ?? 'Golf 8 Schalter',
          secondary_vehicle_code: null,
          secondary_vehicle_label: null,
        };
      }),
      rowCount: hits.length,
    };
  }

  if (sql.startsWith('INSERT INTO planned_rides (')) {
    const id = randomUUID();
    const row: MemRide = {
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      created_by_user_id: params[2] ? String(params[2]) : null,
      student_id: String(params[3]),
      branch_id: params[4] ? String(params[4]) : null,
      vehicle_id: params[5] ? String(params[5]) : null,
      secondary_vehicle_id: params[6] ? String(params[6]) : null,
      transmission: params[7] as MemRide['transmission'],
      category: params[8] as MemRide['category'],
      lesson_date: String(params[9]),
      start_time: String(params[10]),
      end_time: String(params[11]),
      duration_min: Number(params[12]),
      pickup_type: String(params[13]),
      pickup_label: String(params[14]),
      pickup_address: String(params[15]),
      pickup_lat: (params[16] as number | null) ?? null,
      pickup_lng: (params[17] as number | null) ?? null,
      dropoff_type: String(params[18]),
      dropoff_label: String(params[19]),
      dropoff_address: String(params[20]),
      dropoff_lat: (params[21] as number | null) ?? null,
      dropoff_lng: (params[22] as number | null) ?? null,
      estimated_deadhead_min: Number(params[23] ?? 0),
      estimated_deadhead_km: Number(params[24] ?? 0),
      status: params[25] as MemRide['status'],
      ai_note: (params[26] as string | null) ?? null,
      source: params[27] as MemRide['source'],
      lesson_topic: (params[28] as string | null) ?? null,
      internal_notes: (params[29] as string | null) ?? null,
      filled_cancelled_ride_id: (params[30] as string | null) ?? null,
      cancellation_reason: null,
      cancelled_at: null,
      counted_units: 0,
      counted_category: null,
    };
    memDb.rides.push(row);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.includes('FROM planned_rides pr')) {
    const scope = String(params[0]);
    const list = memDb.rides
      .filter((r) =>
        sql.includes('WHERE pr.student_id = $1')
          ? r.student_id === scope
          : sql.includes('WHERE (pr.school_id = $1')
            ? r.school_id === scope || r.instructor_id === scope
            : r.instructor_id === scope,
      )
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        return {
          ...r,
          instructor_name: inst?.full_name ?? 'Ben Lehrer',
          created_by_user_name: inst?.full_name ?? 'Ben Lehrer',
        };
      });
    return { rows: list, rowCount: list.length };
  }

  if (sql.startsWith('INSERT INTO notification_jobs')) {
    const isShortNoticeOffer = sql.includes("'short_notice_offer'") || params.length === 6;
    const idempotencyKey = String(params[0]);
    const exists = memDb.notificationJobs.some((j) => j.idempotency_key === idempotencyKey);
    if (!exists) {
      const id = randomUUID();
      memDb.notificationJobs.push({
        id,
        job_type: isShortNoticeOffer ? 'short_notice_offer' : 'ride_created_notice',
        idempotency_key: idempotencyKey,
        instructor_id: String(params[1]),
        student_id: params[2] ? String(params[2]) : null,
        lesson_id: isShortNoticeOffer ? null : params[3] ? String(params[3]) : null,
        recipient_email: String(params[isShortNoticeOffer ? 3 : 4]),
        payload: JSON.parse(String(params[isShortNoticeOffer ? 4 : 5])),
        scheduled_for: String(params[isShortNoticeOffer ? 5 : 6]),
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        next_attempt_at: String(params[isShortNoticeOffer ? 5 : 6]),
        sent_at: null,
        last_error: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
    }
    return { rows: [], rowCount: exists ? 0 : 1 };
  }

  if (sql.includes('FROM notification_jobs') && sql.includes("WHERE status = 'pending'")) {
    const nowIso = String(params[0]);
    const limit = Number(params[1] ?? 25);
    const due = memDb.notificationJobs
      .filter((j) => j.status === 'pending' && j.next_attempt_at <= nowIso)
      .slice(0, limit);
    return { rows: due.map((j) => ({ ...j })), rowCount: due.length };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'processing'")) {
    const ids = new Set((params[0] as string[]) ?? []);
    for (const j of memDb.notificationJobs) {
      if (ids.has(j.id)) j.status = 'processing';
    }
    return { rows: [], rowCount: ids.size };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'sent'")) {
    const j = memDb.notificationJobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'sent';
      j.attempts += 1;
      j.sent_at = new Date().toISOString();
      j.last_error = null;
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'")) {
    const j = memDb.notificationJobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'cancelled';
      j.last_error = params.length > 1 ? String(params[1] ?? 'Slot bereits vergeben') : 'Slot bereits vergeben';
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  if (sql.includes('FROM smtp_settings')) {
    return {
      rows: [
        {
          id: 1,
          smtp_host: 'smtp.strato.de',
          smtp_port: 465,
          smtp_secure: 'tls',
          smtp_user: 'noreply@vs-net.uk',
          smtp_password_encrypted: 'encrypted-test',
          smtp_from_name: 'Fahrschulen RoutePilot',
          smtp_from_email: 'noreply@vs-net.uk',
          verification_ttl_minutes: 60,
          block_disposable_emails: true,
          allowed_email_domains: '',
          require_admin_approval: false,
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.startsWith('SELECT * FROM work_rules') ||
    sql.startsWith('SELECT * FROM blocked_periods') ||
    sql.startsWith('SELECT id, instructor_id, full_name,') ||
    sql.startsWith('SELECT DISTINCT ON (student_id)') ||
    sql.startsWith('SELECT value_text, updated_at FROM system_settings') ||
    sql.startsWith('SELECT pg_advisory_xact_lock') ||
    sql.startsWith('INSERT INTO security_audit_logs') ||
    sql.startsWith('UPDATE planned_rides SET counted_units')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('FROM planned_rides r') && (sql.includes('i.reminders_master_enabled') || sql.includes('i.notify_student_on_lesson_created'))) {
    return { rows: [], rowCount: 0 };
  }

  throw new Error(`Unhandled mock SQL query: ${sql}`);
}

vi.mock('../db.js', () => {
  const query = async (sql: string, params?: unknown[]) => runMockQuery(sql, params);
  return {
    getPool: () => ({ query }),
    withTransaction: async <T>(fn: (client: { query: typeof query }) => Promise<T>): Promise<T> =>
      fn({ query }),
    closePool: async () => undefined,
    runMigrations: async () => [],
    checkDatabaseHealth: async () => true,
  };
});

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';
import {
  buildShortNoticeMessengerText,
  checkStudentVehicleCompatibility,
  computeGapFillerCandidates,
  normalizeWhatsappPhone,
} from '../services/gapFillers.js';
import { setMailSenderForTest, type OutgoingEmailPayload } from '../services/mailer.js';
import { processDueNotificationJobs } from '../services/notifications.js';
import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

const BRANCHES: BranchDto[] = [
  {
    id: BRANCH_ID,
    instructorId: INSTRUCTOR_ID,
    name: 'Hauptfiliale',
    street: 'Stadtgraben 1',
    postalCode: '94315',
    city: 'Straubing',
    lat: 48.881,
    lng: 12.573,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

const VEHICLES: VehicleDto[] = VEHICLES_ROWS.map((v) => ({
  id: v.id,
  instructorId: v.instructor_id,
  defaultInstructorId: v.default_instructor_id,
  defaultInstructorName: v.default_instructor_name,
  code: v.code,
  label: v.label,
  vehicleType: v.vehicle_type as VehicleDto['vehicleType'],
  transmission: v.transmission as VehicleDto['transmission'],
  compatibleClasses: v.compatible_classes as VehicleDto['compatibleClasses'],
  homeLocation: v.home_location,
  homeBranchId: v.home_branch_id,
  usedPrivately: v.used_privately,
  isDefaultForTransmission: v.is_default_for_transmission,
  isActive: v.is_active,
  color: v.color,
}));

const WORK_RULES: WorkRulesDto = {
  id: 'wr-1',
  instructorId: INSTRUCTOR_ID,
  workStartTime: '07:30',
  workEndTime: '20:00',
  workingDays: [1, 2, 3, 4, 5],
  bufferMinutes: 15,
  vehicleSwitchBufferMinutes: 30,
  lunchBreakEnabled: true,
  lunchBreakStart: '12:00',
  lunchBreakEnd: '13:00',
  dailyMaxUnits: 12,
  b197ManualFromLesson: 5,
  b197ManualLessonCount: 10,
  planningUnitMin: 45,
  preferDoubleLessons: true,
  maxConsecutiveUnits: 2,
  federalState: 'BY',
  lessonDurationOptions: [45, 90],
  routingSettings: {
    routingEngine: 'osrm',
    speedModel: 'realistic',
    allowManualTimeAdjustment: true,
    geocodingMode: 'address',
  },
  maxDeadheadMinBetweenStudents: 35,
};

const INSTRUCTOR_PROFILE: InstructorProfileDto = {
  id: INSTRUCTOR_ID,
  schoolId: SCHOOL_ID,
  email: 'ben@fahrschule.de',
  role: 'instructor',
  fullName: 'Ben Lehrer',
  phone: null,
  homeStreet: 'Stadtgraben 1',
  homePostalCode: '94315',
  homeCity: 'Straubing',
  homeLat: 48.881,
  homeLng: 12.573,
  remindersMasterEnabled: true,
  reminderOffsetHours: 12,
  notifyOnStudentCancel: true,
  minCancelNoticeHours: 24,
  notifyStudentOnLessonCreated: true,
  canUseAiPlanner: true,
};

function makeStudent(overrides: Partial<StudentDto> & { id: string; fullName: string }): StudentDto {
  return {
    id: overrides.id,
    email: overrides.email ?? `${overrides.fullName.toLowerCase().replace(/[^a-z]/g, '')}@example.de`,
    fullName: overrides.fullName,
    shortCode: null,
    phone: overrides.phone ?? '0176 55443322',
    instructorId: INSTRUCTOR_ID,
    primaryInstructorId: INSTRUCTOR_ID,
    primaryInstructorName: 'Ben Lehrer',
    homeStreet: 'Theresienplatz 5',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.8812,
    homeLng: 12.5738,
    defaultBranchId: BRANCH_ID,
    licenseClass: 'B197',
    completedLessonsCount: 6,
    completedRegularUnits: 6,
    completedOverlandUnits: 0,
    completedHighwayUnits: 0,
    completedNightUnits: 0,
    completedSpecialUnits: 0,
    b197SwitchAtLesson: 5,
    vehicleOverrideId: null,
    secondaryVehicleOverrideId: null,
    transmissionOverride: null,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    notes: null,
    isActive: true,
    hasLogin: true,
    accountStatus: 'active',
    activatedAt: '2026-01-01T10:00:00Z',
    inviteDeliveryStatus: null,
    inviteDeliveryError: null,
    reminderEmailsEnabled: true,
    openForShortNotice: true,
    availabilities: [
      {
        id: `av-${overrides.id}`,
        studentId: overrides.id,
        dayOfWeek: 4, // Thursday 2026-03-19 is Thursday
        specificDate: null,
        startTime: '08:00',
        endTime: '22:30',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
    ],
    nextLessonVehicle: {
      vehicleId: VEHICLE_MANUAL_ID,
      secondaryVehicleId: null,
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'Golf 8 Schalter',
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      transmission: 'manual',
      reason: 'Golf 8',
      isFallback: false,
    },
    practicalExamDate: null,
    practicalExamTime: null,
    practicalExamHasTime: false,
    practicalExamDurationMin: 90,
    practicalExamStatus: 'none',
    practicalExamVisibleToStudent: true,
    estimatedRemainingRegularUnits: 4,
    examCountdownBufferDays: 2,
    examAutoAdjustWeeklyTarget: false,
    practicalExamFailedAt: null,
    ...overrides,
  };
}

function makeMemUser(overrides: Partial<MemUser> & { id: string; full_name: string }): MemUser {
  return {
    id: overrides.id,
    school_id: SCHOOL_ID,
    email: `${overrides.full_name.toLowerCase().replace(/[^a-z]/g, '')}@example.de`,
    password_hash: 'hash',
    role: 'student',
    full_name: overrides.full_name,
    short_code: null,
    phone: '0176 11223344',
    instructor_id: INSTRUCTOR_ID,
    primary_instructor_id: INSTRUCTOR_ID,
    home_street: 'Theresienplatz 5',
    home_postal_code: '94315',
    home_city: 'Straubing',
    home_lat: 48.8812,
    home_lng: 12.5738,
    default_branch_id: BRANCH_ID,
    license_class: 'B197',
    completed_lessons_count: 6,
    completed_regular_units: 6,
    completed_overland_units: 0,
    completed_highway_units: 0,
    completed_night_units: 0,
    completed_special_units: 0,
    b197_switch_at_lesson: 5,
    vehicle_override_id: null,
    secondary_vehicle_override_id: null,
    transmission_override: null,
    desired_lessons_per_week: 2,
    lesson_duration_min: 45,
    student_status: 'active',
    notes: null,
    is_active: true,
    email_verified: true,
    email_verified_at: new Date(),
    admin_approved: true,
    account_status: 'active',
    activated_at: new Date(),
    invite_delivery_status: null,
    invite_delivery_error: null,
    reminder_emails_enabled: true,
    reminders_master_enabled: true,
    reminder_offset_hours: 12,
    notify_on_student_cancel: true,
    min_cancel_notice_hours: 24,
    notify_student_on_lesson_created: true,
    practical_exam_date: null,
    practical_exam_status: 'none',
    practical_exam_visible_to_student: true,
    estimated_remaining_regular_units: 4,
    exam_countdown_buffer_days: 2,
    practical_exam_has_time: false,
    practical_exam_duration_min: 90,
    exam_auto_adjust_weekly_target: false,
    practical_exam_failed_at: null,
    open_for_short_notice: true,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

describe('Gap-Filler & Short-Notice Radar (v2.0.13)', () => {
  const sentEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    sentEmails.length = 0;
    setMailSenderForTest((payload) => {
      sentEmails.push(payload);
    });
    memDb.users = [
      makeMemUser({
        id: INSTRUCTOR_ID,
        role: 'instructor',
        email: 'ben@fahrschule.de',
        full_name: 'Ben Lehrer',
        primary_instructor_id: null,
        instructor_id: null,
        license_class: 'B',
        home_lat: 48.881,
        home_lng: 12.573,
      }),
      makeMemUser({
        id: COLLEAGUE_ID,
        role: 'instructor',
        email: 'tom@fahrschule.de',
        full_name: 'Tom Kollege',
        primary_instructor_id: null,
        instructor_id: null,
        license_class: 'B',
        home_lat: 48.881,
        home_lng: 12.573,
      }),
    ];
    memDb.availabilities = [];
    memDb.rides = [];
    memDb.favorites = [];
    memDb.notificationJobs = [];
  });

  afterEach(() => {
    setMailSenderForTest(null);
  });

  it('AC4 helper: normalizes German phone numbers for WhatsApp and formats messenger text', () => {
    expect(normalizeWhatsappPhone('0176 1234-5678')).toBe('4917612345678');
    expect(normalizeWhatsappPhone('+49 170 9876543')).toBe('491709876543');
    expect(normalizeWhatsappPhone('0043 664 1234567')).toBe('436641234567');
    expect(normalizeWhatsappPhone('123')).toBeNull();

    const msg = buildShortNoticeMessengerText({
      studentName: 'Lena Hartmann',
      date: '2026-03-19',
      startTime: '14:00',
      endTime: '15:30',
      pickupType: 'custom',
      pickupAddress: 'Stadtgraben 1, 94315 Straubing',
      todayIso: '2026-03-18',
    });
    expect(msg).toContain('Hallo Lena');
    expect(msg).toContain('morgen');
    expect(msg).toContain('14:00 bis 15:30 Uhr');
    expect(msg).toContain('Stadtgraben 1, 94315 Straubing');
  });

  it('AC2: enforces exact B197 automatic/manual phase boundary, BE trailer, and vehicleSwitch flag', () => {
    // Student has completed 3 regular units, B197 switch at 5 -> next lesson is #4 -> needs AUTOMATIC
    const b197AutoStudent = makeStudent({
      id: 'stu-b197-auto',
      fullName: 'Nina Brandt',
      licenseClass: 'B197',
      completedLessonsCount: 3,
      completedRegularUnits: 3,
      b197SwitchAtLesson: 5,
    });
    const manualSlotVeh = VEHICLES[0];
    const autoSlotVeh = VEHICLES[1];

    const rejectedManual = checkStudentVehicleCompatibility({
      student: b197AutoStudent,
      vehicles: VEHICLES,
      workRules: WORK_RULES,
      instructorId: INSTRUCTOR_ID,
      slotVehicle: manualSlotVeh,
      slotSecondaryVehicle: null,
      busyVehicleIds: new Set(),
      allowVehicleSwitch: false,
    });
    expect(rejectedManual.compatible).toBe(false);
    expect(rejectedManual.reason).toContain('Automatik');

    const switchedAuto = checkStudentVehicleCompatibility({
      student: b197AutoStudent,
      vehicles: VEHICLES,
      workRules: WORK_RULES,
      instructorId: INSTRUCTOR_ID,
      slotVehicle: manualSlotVeh,
      slotSecondaryVehicle: null,
      busyVehicleIds: new Set(),
      allowVehicleSwitch: true,
    });
    expect(switchedAuto.compatible).toBe(true);
    expect(switchedAuto.requiresVehicleSwitch).toBe(true);
    expect(switchedAuto.vehicleId).toBe(VEHICLE_AUTO_ID);

    // Student has completed 4 regular units -> next lesson is #5 >= 5 -> needs MANUAL
    const b197ManualStudent = makeStudent({
      id: 'stu-b197-manual',
      fullName: 'Felix Neumann',
      licenseClass: 'B197',
      completedLessonsCount: 4,
      completedRegularUnits: 4,
      b197SwitchAtLesson: 5,
    });
    const rejectedAuto = checkStudentVehicleCompatibility({
      student: b197ManualStudent,
      vehicles: VEHICLES,
      workRules: WORK_RULES,
      instructorId: INSTRUCTOR_ID,
      slotVehicle: autoSlotVeh,
      slotSecondaryVehicle: null,
      busyVehicleIds: new Set(),
      allowVehicleSwitch: false,
    });
    expect(rejectedAuto.compatible).toBe(false);
    expect(rejectedAuto.reason).toContain('Schaltgetriebe');

    // BE student may take regular lessons without trailer, while BE special rides require trailer
    const beStudent = makeStudent({
      id: 'stu-be',
      fullName: 'Klara Wolf',
      licenseClass: 'BE',
    });
    const allowedBeRegularNoTrailer = checkStudentVehicleCompatibility({
      student: beStudent,
      vehicles: VEHICLES,
      workRules: WORK_RULES,
      instructorId: INSTRUCTOR_ID,
      slotVehicle: manualSlotVeh,
      slotSecondaryVehicle: null,
      busyVehicleIds: new Set(),
      allowVehicleSwitch: false,
      category: 'regular',
    });
    expect(allowedBeRegularNoTrailer.compatible).toBe(true);
    expect(allowedBeRegularNoTrailer.secondaryVehicleId).toBeNull();
    expect(allowedBeRegularNoTrailer.vehicleType).toBe('car_manual');

    const rejectedBeSpecialNoTrailer = checkStudentVehicleCompatibility({
      student: beStudent,
      vehicles: VEHICLES,
      workRules: WORK_RULES,
      instructorId: INSTRUCTOR_ID,
      slotVehicle: manualSlotVeh,
      slotSecondaryVehicle: null,
      busyVehicleIds: new Set(),
      allowVehicleSwitch: false,
      category: 'overland',
    });
    expect(rejectedBeSpecialNoTrailer.compatible).toBe(false);
    expect(rejectedBeSpecialNoTrailer.reason).toContain('Anhänger');

    // Motorcycle student requires escort PKW when PKWs are in fleet
    const motoVeh: VehicleDto = {
      id: 'veh-moto',
      instructorId: INSTRUCTOR_ID,
      code: 'FS-KRAD',
      label: 'Schulungs-Motorrad A',
      vehicleType: 'motorcycle',
      transmission: 'manual',
      compatibleClasses: ['A', 'A2', 'A1', 'AM'],
      homeLocation: '',
      homeBranchId: null,
      usedPrivately: false,
      isDefaultForTransmission: false,
      isActive: true,
      color: '#d97706',
    };
    const motoStudent = makeStudent({
      id: 'stu-a',
      fullName: 'Max Biker',
      licenseClass: 'A',
    });
    const rejectedMotoNoEscort = checkStudentVehicleCompatibility({
      student: motoStudent,
      vehicles: [...VEHICLES, motoVeh],
      workRules: WORK_RULES,
      instructorId: INSTRUCTOR_ID,
      slotVehicle: motoVeh,
      slotSecondaryVehicle: null,
      busyVehicleIds: new Set(),
      allowVehicleSwitch: false,
    });
    expect(rejectedMotoNoEscort.compatible).toBe(false);
    expect(rejectedMotoNoEscort.reason).toContain('Begleitfahrzeug');

    const allowedMotoWithAutoEscort = checkStudentVehicleCompatibility({
      student: motoStudent,
      vehicles: [...VEHICLES, motoVeh],
      workRules: WORK_RULES,
      instructorId: INSTRUCTOR_ID,
      slotVehicle: motoVeh,
      slotSecondaryVehicle: VEHICLES.find((v) => v.vehicleType === 'car_automatic')!,
      busyVehicleIds: new Set(),
      allowVehicleSwitch: false,
    });
    expect(allowedMotoWithAutoEscort.compatible).toBe(true);
    expect(allowedMotoWithAutoEscort.vehicleType).toBe('motorcycle');
    expect(allowedMotoWithAutoEscort.secondaryVehicleType).toBe('car_automatic');
  });

  it('AC1/AC2/AC3: ranks exam bottlenecks & closer candidates higher, respects darkness bonus, and filters hard exclusions/busy colleagues/opt-outs', () => {
    const cancelledStudent = makeStudent({
      id: 'stu-cancelled',
      fullName: 'Jonas Berg',
    });
    const examStudent = makeStudent({
      id: 'stu-exam',
      fullName: 'Lena Hartmann',
      practicalExamStatus: 'scheduled',
      practicalExamDate: '2026-03-26',
      estimatedRemainingRegularUnits: 8,
      desiredLessonsPerWeek: 3,
      completedNightUnits: 0,
      homeLat: 48.882,
      homeLng: 12.574,
      examCountdown: {
        examStatus: 'scheduled',
        examDateIso: '2026-03-26',
        examTime: null,
        hasExplicitTime: false,
        examDurationMin: 90,
        daysUntilExam: 7,
        effectivePlanningDays: 5,
        weeksRemaining: 1,
        openOverlandUnits: 5,
        openHighwayUnits: 4,
        openNightUnits: 3,
        openSpecialClassUnits: 0,
        openSpecialUnitsTotal: 12,
        estimatedRemainingRegularUnits: 8,
        totalRemainingUnits: 20,
        scheduledFutureUnitsBeforeExam: 0,
        netRemainingUnitsToSchedule: 20,
        requiredUnitsPerWeek: 12,
        configuredDesiredLessonsPerWeek: 3,
        recommendedTargetPerWeek: 12,
        effectiveWeeklyTarget: 12,
        examAutoAdjustWeeklyTarget: true,
        freeSlotCapacityUnitsTotal: 2,
        freeSlotCapacityPerWeek: 2,
        bottleneckDetected: true,
        shortageUnitsTotal: 18,
        readinessStatus: 'critical_bottleneck',
        failedCooldownUntilIso: null,
        examCalendarRideId: null,
      },
    });
    const closeStudent = makeStudent({
      id: 'stu-close',
      fullName: 'Tobias Weber',
      homeLat: 48.8815,
      homeLng: 12.5735,
      completedNightUnits: 3,
      completedOverlandUnits: 5,
      completedHighwayUnits: 4,
    });
    const farStudent = makeStudent({
      id: 'stu-far',
      fullName: 'Hannah Koch',
      homeLat: 48.951, // ~7.8 km / ~22 min travel -> fits in 30m gap, > 15m radius -> fartherCandidates
      homeLng: 12.573,
      homeCity: 'Bogen Umland',
    });
    const overflowStudent = makeStudent({
      id: 'stu-overflow',
      fullName: 'Tim Schulze',
      homeLat: 49.05, // ~26 km / ~60 min travel -> exceeds 30m buffer/gap -> bufferOrSlotOverflow
      homeLng: 12.82,
      homeCity: 'Deggendorf',
    });
    const busyColleagueStudent = makeStudent({
      id: 'stu-busy',
      fullName: 'Lukas Richter',
    });
    const excludedStudent = makeStudent({
      id: 'stu-excluded',
      fullName: 'Paula Seidel',
      availabilities: [
        {
          id: 'av-excl',
          studentId: 'stu-excluded',
          dayOfWeek: null,
          specificDate: '2026-03-19',
          startTime: '13:00',
          endTime: '17:00',
          pickupOverrideAddress: null,
          isExclusion: true,
          note: 'Krank / Klausur',
        },
      ],
    });
    const optedOutStudent = makeStudent({
      id: 'stu-opted-out',
      fullName: 'Mia Kramer',
      openForShortNotice: false,
    });
    const noAvailStudent = makeStudent({
      id: 'stu-no-avail',
      fullName: 'Leon Becker',
      availabilities: [],
    });

    const colleagueRide: PlannedRideDto = {
      id: 'ride-colleague',
      instructorId: COLLEAGUE_ID,
      studentId: busyColleagueStudent.id,
      branchId: BRANCH_ID,
      vehicleId: VEHICLE_AUTO_ID,
      vehicleCode: 'SR-RP 20',
      vehicleLabel: 'ID.3 Automatik',
      secondaryVehicleId: null,
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      transmission: 'automatic',
      category: 'regular',
      date: '2026-03-19',
      startTime: '14:15',
      endTime: '15:00',
      durationMin: 45,
      pickupType: 'home',
      pickupLabel: 'Zuhause',
      pickupAddress: 'Straubing',
      pickupLat: 48.881,
      pickupLng: 12.573,
      dropoffType: 'home',
      dropoffLabel: 'Zuhause',
      dropoffAddress: 'Straubing',
      dropoffLat: 48.881,
      dropoffLng: 12.573,
      estimatedDeadheadMin: 5,
      estimatedDeadheadKm: 2,
      status: 'confirmed',
      aiNote: null,
      source: 'manual',
    };

    const cancelledRide: PlannedRideDto = {
      ...colleagueRide,
      id: 'ride-cancelled',
      instructorId: INSTRUCTOR_ID,
      studentId: cancelledStudent.id,
      vehicleId: VEHICLE_MANUAL_ID,
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'Golf 8 Schalter',
      transmission: 'manual',
      startTime: '14:00',
      endTime: '15:30',
      durationMin: 90,
      status: 'cancelled_by_student',
    };

    const prevRide: PlannedRideDto = {
      ...cancelledRide,
      id: 'ride-prev',
      studentId: 'other-stu',
      startTime: '12:15',
      endTime: '13:30',
      durationMin: 75,
      status: 'confirmed',
    };

    const nextRide: PlannedRideDto = {
      ...cancelledRide,
      id: 'ride-next',
      studentId: 'other-stu-2',
      startTime: '16:00',
      endTime: '17:30',
      durationMin: 90,
      status: 'confirmed',
    };

    const res = computeGapFillerCandidates({
      request: {
        cancelledRideId: cancelledRide.id,
        date: '2026-03-19',
        startTime: '14:00',
        endTime: '15:30',
        maxDetourMinutes: 15,
      },
      instructorId: INSTRUCTOR_ID,
      instructorProfile: INSTRUCTOR_PROFILE,
      students: [
        cancelledStudent,
        examStudent,
        closeStudent,
        farStudent,
        overflowStudent,
        busyColleagueStudent,
        excludedStudent,
        optedOutStudent,
        noAvailStudent,
      ],
      schoolLessons: [colleagueRide, cancelledRide, prevRide, nextRide],
      vehicles: VEHICLES,
      branches: BRANCHES,
      workRules: WORK_RULES,
      favoriteStudentIds: [examStudent.id],
      cancelledRide,
      todayIso: '2026-03-19',
    });

    expect(res.computedInMs).toBeLessThan(1000);
    expect(res.slot.prevLessonEndTime).toBe('13:30');
    expect(res.slot.nextLessonStartTime).toBe('16:00');
    expect(res.candidates.map((c) => c.studentId)).toEqual([examStudent.id, closeStudent.id]);
    expect(res.candidates[0].scoreBreakdown.examBoost).toBeGreaterThanOrEqual(75);
    expect(res.fartherCandidates.map((c) => c.studentId)).toEqual([farStudent.id]);
    expect(res.excludedCountByReason.bufferOrSlotOverflow).toBe(1);
    expect(res.excludedCountByReason.studentBusyConflict).toBe(1);
    expect(res.excludedCountByReason.availabilityOrExclusion).toBe(2);
    expect(res.excludedCountByReason.optedOut).toBe(1);

    // Toggle includeWithoutAvailability = true -> Leon Becker appears with no_slot_fallback penalty,
    // while Paula Seidel (hard exclusion) stays excluded!
    const withFallback = computeGapFillerCandidates({
      request: {
        date: '2026-03-19',
        startTime: '14:00',
        endTime: '15:30',
        vehicleId: VEHICLE_MANUAL_ID,
        includeWithoutAvailability: true,
        excludedStudentId: cancelledStudent.id,
      },
      instructorId: INSTRUCTOR_ID,
      instructorProfile: INSTRUCTOR_PROFILE,
      students: [excludedStudent, noAvailStudent, closeStudent],
      schoolLessons: [],
      vehicles: VEHICLES,
      branches: BRANCHES,
      workRules: WORK_RULES,
      favoriteStudentIds: [],
      todayIso: '2026-03-19',
    });
    const leon = withFallback.candidates.find((c) => c.studentId === noAvailStudent.id);
    expect(leon?.availabilityMatch).toBe('no_slot_fallback');
    expect(leon?.scoreBreakdown.penalties).toBe(35);
    expect(withFallback.candidates.some((c) => c.studentId === excludedStudent.id)).toBe(false);

    // Darkness evening slot in winter boosts student with open night rides & suggests category = 'night'
    const nightRes = computeGapFillerCandidates({
      request: {
        date: '2026-01-15',
        startTime: '20:30',
        endTime: '22:00',
        vehicleId: VEHICLE_MANUAL_ID,
        includeWithoutAvailability: true,
      },
      instructorId: INSTRUCTOR_ID,
      instructorProfile: INSTRUCTOR_PROFILE,
      students: [examStudent, closeStudent],
      schoolLessons: [],
      vehicles: VEHICLES,
      branches: BRANCHES,
      workRules: WORK_RULES,
      favoriteStudentIds: [],
      todayIso: '2026-01-15',
    });
    expect(nightRes.slot.isDarknessSlot).toBe(true);
    const examCandidate = nightRes.candidates.find((c) => c.studentId === examStudent.id);
    const completedNightCandidate = nightRes.candidates.find((c) => c.studentId === closeStudent.id);
    expect(examCandidate?.suggestedCategory).toBe('night');
    expect(examCandidate?.scoreBreakdown.nightDarknessBoost).toBe(30);
    expect(completedNightCandidate?.suggestedCategory).toBe('regular');
    expect(completedNightCandidate?.scoreBreakdown.nightDarknessBoost).toBe(0);
  });

  it('AC1 & AC4 integration: gap-filler API, queued email offer, direct booking preserving cancelled ride, atomic claim, and student opt-out', async () => {
    const cancelledId = '55555555-5555-4555-8555-555555555551';
    const candidateOneId = '55555555-5555-4555-8555-555555555552';
    const candidateTwoId = '55555555-5555-4555-8555-555555555553';
    const cancelledRideId = '66666666-6666-4666-8666-666666666661';

    memDb.users.push(
      makeMemUser({
        id: cancelledId,
        full_name: 'Jonas Berg',
        email: 'jonas@example.de',
      }),
      makeMemUser({
        id: candidateOneId,
        full_name: 'Lena Hartmann',
        email: 'lena@example.de',
        practical_exam_status: 'scheduled',
        practical_exam_date: '2026-03-26',
        estimated_remaining_regular_units: 8,
      }),
      makeMemUser({
        id: candidateTwoId,
        full_name: 'Tobias Weber',
        email: 'tobias@example.de',
      }),
    );

    memDb.availabilities.push(
      {
        id: randomUUID(),
        student_id: candidateOneId,
        day_of_week: 4,
        specific_date: null,
        start_time: '08:00',
        end_time: '20:00',
        pickup_override_address: null,
        pickup_override_lat: null,
        pickup_override_lng: null,
        is_exclusion: false,
        note: null,
      },
      {
        id: randomUUID(),
        student_id: candidateTwoId,
        day_of_week: 4,
        specific_date: null,
        start_time: '08:00',
        end_time: '20:00',
        pickup_override_address: null,
        pickup_override_lat: null,
        pickup_override_lng: null,
        is_exclusion: false,
        note: null,
      },
    );

    memDb.rides.push({
      id: cancelledRideId,
      school_id: SCHOOL_ID,
      instructor_id: INSTRUCTOR_ID,
      created_by_user_id: INSTRUCTOR_ID,
      student_id: cancelledId,
      branch_id: BRANCH_ID,
      vehicle_id: VEHICLE_MANUAL_ID,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Einparken',
      internal_notes: null,
      lesson_date: '2026-03-19',
      start_time: '14:00',
      end_time: '15:30',
      duration_min: 90,
      pickup_type: 'home',
      pickup_label: 'Zuhause',
      pickup_address: 'Theresienplatz 5, 94315 Straubing',
      pickup_lat: 48.8812,
      pickup_lng: 12.5738,
      dropoff_type: 'home',
      dropoff_label: 'Zuhause',
      dropoff_address: 'Theresienplatz 5, 94315 Straubing',
      dropoff_lat: 48.8812,
      dropoff_lng: 12.5738,
      estimated_deadhead_min: 5,
      estimated_deadhead_km: 2,
      status: 'cancelled_by_student',
      cancellation_reason: 'Krankheit',
      cancelled_at: new Date(),
      ai_note: null,
      source: 'manual',
      counted_units: 0,
      counted_category: null,
      filled_cancelled_ride_id: null,
    });

    const instructorToken = signJwt({
      sub: INSTRUCTOR_ID,
      email: 'ben@fahrschule.de',
      role: 'instructor',
      schoolId: SCHOOL_ID,
      fullName: 'Ben Lehrer',
    });

    const studentOneToken = signJwt({
      sub: candidateOneId,
      email: 'lena@example.de',
      role: 'student',
      schoolId: SCHOOL_ID,
      instructorId: INSTRUCTOR_ID,
      fullName: 'Lena Hartmann',
    });

    const app = await createApp({ enableCors: false, enableHelmet: false });

    // 1. Search gap-fillers via POST /api/rides/gap-fillers
    const searchRes = await app.inject({
      method: 'POST',
      url: '/api/rides/gap-fillers',
      headers: { authorization: `Bearer ${instructorToken}` },
      payload: {
        cancelledRideId,
        date: '2026-03-19',
        startTime: '14:00',
        endTime: '15:30',
      },
    });
    expect(searchRes.statusCode).toBe(200);
    const searchBody = searchRes.json();
    expect(searchBody.computedInMs).toBeLessThan(1000);
    expect(searchBody.candidates.map((c: { studentId: string }) => c.studentId)).toEqual([
      candidateOneId,
      candidateTwoId,
    ]);

    // 2. Send short-notice offer emails to both candidates via queue
    const offerOneRes = await app.inject({
      method: 'POST',
      url: '/api/rides/gap-fillers/offer-email',
      headers: { authorization: `Bearer ${instructorToken}` },
      payload: {
        studentId: candidateOneId,
        date: '2026-03-19',
        startTime: '14:00',
        endTime: '15:30',
        vehicleId: VEHICLE_MANUAL_ID,
        category: 'regular',
        filledCancelledRideId: cancelledRideId,
        customMessage: 'Bitte kurz Bescheid geben!',
      },
    });
    expect(offerOneRes.statusCode).toBe(200);

    const offerTwoRes = await app.inject({
      method: 'POST',
      url: '/api/rides/gap-fillers/offer-email',
      headers: { authorization: `Bearer ${instructorToken}` },
      payload: {
        studentId: candidateTwoId,
        date: '2026-03-19',
        startTime: '14:00',
        endTime: '15:30',
        vehicleId: VEHICLE_MANUAL_ID,
        category: 'regular',
        filledCancelledRideId: cancelledRideId,
      },
    });
    expect(offerTwoRes.statusCode).toBe(200);

    expect(memDb.notificationJobs.length).toBe(2);
    expect(memDb.notificationJobs.every((j) => j.job_type === 'short_notice_offer')).toBe(true);

    // Wait briefly in case background worker started via triggerNotificationWorkerSoon(), then flush queue
    await new Promise((r) => setTimeout(r, 40));
    await processDueNotificationJobs({ batchDelayMs: 0 });
    expect(
      memDb.notificationJobs.filter((j) => j.job_type === 'short_notice_offer' && j.status === 'sent').length,
    ).toBe(2);
    expect(sentEmails.filter((e) => e.kind === 'short_notice_offer').length).toBe(2);
    expect(sentEmails[0].kind).toBe('short_notice_offer');
    expect(sentEmails[0].text).toContain('?short_notice_offer=');

    const urlOne = new URL(sentEmails[0].meta?.offerUrl ?? '');
    const tokenOne = urlOne.searchParams.get('short_notice_offer') ?? '';
    const urlTwo = new URL(sentEmails[1].meta?.offerUrl ?? '');
    const tokenTwo = urlTwo.searchParams.get('short_notice_offer') ?? '';
    expect(tokenOne.startsWith('sno1.')).toBe(true);
    expect(tokenTwo.startsWith('sno1.')).toBe(true);

    // 3. Check offer status before claiming
    const statusBefore = await app.inject({
      method: 'GET',
      url: `/api/auth/short-notice-offer?token=${encodeURIComponent(tokenOne)}`,
    });
    expect(statusBefore.statusCode).toBe(200);
    expect(statusBefore.json().alreadyTaken).toBe(false);

    // 4. First student claims via public link ("Wer zuerst zusagt") -> 201 + new confirmed lesson
    const claimOne = await app.inject({
      method: 'POST',
      url: '/api/auth/short-notice-offer/claim',
      payload: { token: tokenOne },
    });
    expect(claimOne.statusCode).toBe(201);
    expect(claimOne.json().ok).toBe(true);

    const origCancelled = memDb.rides.find((r) => r.id === cancelledRideId);
    expect(origCancelled?.status).toBe('cancelled_by_student');
    const replacementRides = memDb.rides.filter(
      (r) => r.filled_cancelled_ride_id === cancelledRideId && r.status === 'confirmed',
    );
    expect(replacementRides.length).toBe(1);
    expect(replacementRides[0].student_id).toBe(candidateOneId);

    // 5. Second student checks status & attempts to claim -> alreadyTaken: true + 409 SLOT_ALREADY_TAKEN
    const statusAfter = await app.inject({
      method: 'GET',
      url: `/api/auth/short-notice-offer?token=${encodeURIComponent(tokenTwo)}`,
    });
    expect(statusAfter.statusCode).toBe(200);
    expect(statusAfter.json().alreadyTaken).toBe(true);

    const claimTwo = await app.inject({
      method: 'POST',
      url: '/api/auth/short-notice-offer/claim',
      payload: { token: tokenTwo },
    });
    expect(claimTwo.statusCode).toBe(409);
    expect(claimTwo.json().alreadyTaken).toBe(true);

    // 6. Verify queued short_notice_offer is auto-cancelled if slot was already occupied before send
    memDb.notificationJobs.push({
      id: randomUUID(),
      job_type: 'short_notice_offer',
      idempotency_key: 'stale-offer-job',
      instructor_id: INSTRUCTOR_ID,
      student_id: candidateTwoId,
      lesson_id: null,
      recipient_email: 'tobias@example.de',
      payload: {
        studentName: 'Tobias Weber',
        instructorName: 'Ben Lehrer',
        lessonDate: '2026-03-19',
        dateLabel: 'Do., 19.03.2026',
        startTime: '14:00',
        endTime: '15:30',
        durationMin: 90,
        categoryLabel: 'Übungsfahrt',
        vehicleLabel: 'SR-RP 10',
        pickupAddress: 'Straubing',
        offerToken: tokenTwo,
        filledCancelledRideId: cancelledRideId,
      },
      scheduled_for: new Date(Date.now() - 1000).toISOString(),
      status: 'pending',
      attempts: 0,
      max_attempts: 3,
      next_attempt_at: new Date(Date.now() - 1000).toISOString(),
      sent_at: null,
      last_error: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
    const staleSummary = await processDueNotificationJobs({ batchDelayMs: 0 });
    expect(staleSummary.cancelled).toBe(1);
    expect(sentEmails.length).toBe(2);

    // 7. Direct booking via POST /api/instructor/lessons on another cancelled slot preserves original cancelled row
    const secondCancelledId = '66666666-6666-4666-8666-666666666662';
    memDb.rides.push({
      ...memDb.rides[0],
      id: secondCancelledId,
      start_time: '16:00',
      end_time: '17:30',
      status: 'cancelled_by_student',
      filled_cancelled_ride_id: null,
    });

    const directBookRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instructorToken}` },
      payload: {
        studentId: candidateTwoId,
        date: '2026-03-19',
        startTime: '16:00',
        endTime: '17:30',
        vehicleId: VEHICLE_MANUAL_ID,
        category: 'regular',
        lessonTopic: 'Nachrücker-Übungsstunde',
        pickupType: 'home',
        dropoffType: 'home',
        status: 'confirmed',
        filledCancelledRideId: secondCancelledId,
      },
    });
    expect(directBookRes.statusCode).toBe(201);
    const secondOrig = memDb.rides.find((r) => r.id === secondCancelledId);
    expect(secondOrig?.status).toBe('cancelled_by_student');
    const secondReplacement = memDb.rides.find((r) => r.filled_cancelled_ride_id === secondCancelledId);
    expect(secondReplacement?.student_id).toBe(candidateTwoId);
    expect(secondReplacement?.status).toBe('confirmed');

    // 8. Student Portal opt-out toggle PATCH /api/student/preferences persists & excludes from subsequent radar search
    const prefRes = await app.inject({
      method: 'PATCH',
      url: '/api/student/preferences',
      headers: { authorization: `Bearer ${studentOneToken}` },
      payload: { openForShortNotice: false },
    });
    expect(prefRes.statusCode).toBe(200);
    expect(prefRes.json().openForShortNotice).toBe(false);

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${studentOneToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().profile.openForShortNotice).toBe(false);

    const afterOptOutSearch = await app.inject({
      method: 'POST',
      url: '/api/instructor/gap-fillers',
      headers: { authorization: `Bearer ${instructorToken}` },
      payload: {
        date: '2026-03-26',
        startTime: '10:00',
        endTime: '11:30',
        vehicleId: VEHICLE_MANUAL_ID,
      },
    });
    expect(afterOptOutSearch.statusCode).toBe(200);
    const afterIds = afterOptOutSearch
      .json()
      .candidates.map((c: { studentId: string }) => c.studentId);
    expect(afterIds).not.toContain(candidateOneId);
    expect(afterIds).toContain(candidateTwoId);

    await app.close();
  });
});
