import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-onboarding-reminders!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-onboarding-reminders!!';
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
  home_street: string | null;
  home_postal_code: string | null;
  home_city: string | null;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id: string | null;
  license_class: string;
  completed_lessons_count: number;
  completed_regular_units: number;
  completed_overland_units: number;
  completed_highway_units: number;
  completed_night_units: number;
  completed_special_units: number;
  b197_switch_at_lesson: number | null;
  vehicle_override_id: string | null;
  secondary_vehicle_override_id: string | null;
  transmission_override: string | null;
  desired_lessons_per_week: number;
  lesson_duration_min: number;
  student_status: 'active' | 'paused' | 'completed';
  notes: string | null;
  is_active: boolean;
  email_verified: boolean;
  email_verified_at: Date | null;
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
  failed_login_attempts: number;
  last_failed_login_at: Date | null;
  locked_until: Date | null;
  lockout_count_24h: number;
  last_lockout_at: Date | null;
  password_updated_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface InviteRow {
  id: string;
  student_id: string;
  token_hash: string;
  token_encrypted: string | null;
  expires_at: Date;
  used_at: Date | null;
  created_at: Date;
}

interface VehicleRow {
  id: string;
  instructor_id: string;
  code: string;
  label: string;
  vehicle_type: string;
  transmission: string;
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
  source: string;
}

interface NotificationJobRow {
  id: string;
  job_type: 'ride_reminder' | 'student_cancellation_alert';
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
  invites: [] as InviteRow[],
  vehicles: [] as VehicleRow[],
  rides: [] as RideRow[],
  jobs: [] as NotificationJobRow[],
};

function runMockQuery(sqlRaw: string, params: unknown[] = []): {
  rows: Record<string, unknown>[];
  rowCount: number;
} {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.includes('FROM smtp_settings WHERE id = 1')) {
    return {
      rows: [
        {
          id: 1,
          smtp_host: 'smtp.test.local',
          smtp_port: 587,
          smtp_secure: 'starttls',
          smtp_user: 'user',
          smtp_password_encrypted: null,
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

  if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2')) {
    const email = String(params[0]).toLowerCase();
    const excludeId = String(params[1]);
    const hits = memDb.users.filter((u) => u.email?.toLowerCase() === email && u.id !== excludeId);
    return { rows: hits.map((u) => ({ id: u.id })), rowCount: hits.length };
  }

  if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1')) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter((u) => u.email?.toLowerCase() === email);
    return { rows: hits.map((u) => ({ id: u.id })), rowCount: hits.length };
  }

  if (sql.includes('FROM users WHERE LOWER(email) = $1')) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter((u) => u.email?.toLowerCase() === email);
    return { rows: hits as unknown as Record<string, unknown>[], rowCount: hits.length };
  }

  if (
    sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active') &&
    sql.includes('FROM users WHERE id = $1')
  ) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return u ? { rows: [u as unknown as Record<string, unknown>], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT full_name FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return u ? { rows: [{ full_name: u.full_name }], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith("SELECT id, full_name, reminder_emails_enabled FROM users WHERE id = $1 AND role = 'student'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]) && x.role === 'student');
    return u
      ? {
          rows: [
            {
              id: u.id,
              full_name: u.full_name,
              reminder_emails_enabled: u.reminder_emails_enabled,
            },
          ],
          rowCount: 1,
        }
      : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith("SELECT id, full_name, email, license_class, is_active FROM users WHERE id = $1 AND instructor_id = $2 AND role = 'student'")) {
    const [id, instId] = params.map(String);
    const u = memDb.users.find((x) => x.id === id && x.instructor_id === instId && x.role === 'student');
    return u ? { rows: [u as unknown as Record<string, unknown>], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith("SELECT * FROM users WHERE instructor_id = $1 AND role = 'student'")) {
    const hits = memDb.users.filter((x) => x.instructor_id === String(params[0]) && x.role === 'student');
    return { rows: hits as unknown as Record<string, unknown>[], rowCount: hits.length };
  }

  if (sql.startsWith('INSERT INTO users (')) {
    const id = randomUUID();
    const hasSchoolCol = sql.includes('school_id');
    const hasPrimCol = sql.includes('primary_instructor_id');
    const instIdx = hasSchoolCol ? 7 : 6;
    const off = (hasSchoolCol ? 1 : 0) + (hasPrimCol ? 1 : 0);
    const row: UserRow = {
      id,
      email: params[0] ? String(params[0]) : null,
      password_hash: params[1] ? String(params[1]) : null,
      role: 'student',
      full_name: String(params[3]),
      short_code: params[4] ? String(params[4]) : null,
      phone: params[5] ? String(params[5]) : null,
      instructor_id: String(params[instIdx]),
      home_street: String(params[7 + off] ?? ''),
      home_postal_code: String(params[8 + off] ?? ''),
      home_city: String(params[9 + off] ?? ''),
      home_lat: (params[10 + off] as number | null) ?? null,
      home_lng: (params[11 + off] as number | null) ?? null,
      default_branch_id: (params[12 + off] as string | null) ?? null,
      license_class: String(params[13 + off] ?? 'B'),
      completed_lessons_count: Number(params[14 + off] ?? 0),
      completed_regular_units: Number(params[15 + off] ?? 0),
      completed_overland_units: Number(params[16 + off] ?? 0),
      completed_highway_units: Number(params[17 + off] ?? 0),
      completed_night_units: Number(params[18 + off] ?? 0),
      completed_special_units: Number(params[19 + off] ?? 0),
      b197_switch_at_lesson: (params[20 + off] as number | null) ?? null,
      vehicle_override_id: (params[21 + off] as string | null) ?? null,
      secondary_vehicle_override_id: (params[22 + off] as string | null) ?? null,
      transmission_override: (params[23 + off] as string | null) ?? null,
      desired_lessons_per_week: Number(params[24 + off] ?? 2),
      lesson_duration_min: Number(params[25 + off] ?? 45),
      student_status: (params[26 + off] as UserRow['student_status']) ?? 'active',
      notes: (params[27 + off] as string | null) ?? null,
      is_active: Boolean(params[28 + off] ?? true),
      email_verified: true,
      email_verified_at: new Date(),
      admin_approved: true,
      account_status: (params[sql.includes('primary_instructor_id') ? 31 : 29] as UserRow['account_status']) ?? 'pending_activation',
      activated_at: (params[sql.includes('primary_instructor_id') ? 32 : 30] as Date | null) ?? null,
      invite_delivery_status:
        params[sql.includes('primary_instructor_id') ? 33 : 31] === undefined
          ? 'not_sent'
          : (params[sql.includes('primary_instructor_id') ? 33 : 31] as UserRow['invite_delivery_status']),
      invite_delivery_error: null,
      invite_last_sent_at: null,
      reminder_emails_enabled: Boolean(params[sql.includes('primary_instructor_id') ? 34 : 32] ?? true),
      reminders_master_enabled: true,
      reminder_offset_hours: 12,
      notify_on_student_cancel: true,
      min_cancel_notice_hours: 24,
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
      lockout_count_24h: 0,
      last_lockout_at: null,
      password_updated_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.users.push(row);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith("UPDATE users SET invite_delivery_status = 'sent'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (u) {
      u.invite_delivery_status = 'sent';
      u.invite_delivery_error = null;
      u.invite_last_sent_at = new Date();
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE users SET invite_delivery_status = 'failed'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (u) {
      u.invite_delivery_status = 'failed';
      u.invite_delivery_error = String(params[1]);
      u.invite_last_sent_at = new Date();
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET invite_delivery_status = CASE')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (u && u.invite_delivery_status !== 'sent') {
      u.invite_delivery_status = 'not_sent';
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET email = $1, password_hash = $2, password_updated_at = NOW()')) {
    const u = memDb.users.find((x) => x.id === String(params[2]));
    if (!u) return { rows: [], rowCount: 0 };
    u.email = String(params[0]);
    u.password_hash = String(params[1]);
    u.account_status = 'active';
    u.activated_at = new Date();
    u.reminder_emails_enabled = true;
    return { rows: [u as unknown as Record<string, unknown>], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET email = $1, updated_at = NOW() WHERE id = $2')) {
    const u = memDb.users.find((x) => x.id === String(params[1]));
    if (!u) return { rows: [], rowCount: 0 };
    u.email = params[0] ? String(params[0]) : null;
    u.updated_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET email = $1, password_hash = $2, password_updated_at = CASE')) {
    const id = String(params[27]);
    const schoolId = String(params[28]);
    const u = memDb.users.find(
      (x) => x.id === id && x.instructor_id === schoolId && x.role === 'student',
    );
    if (!u) return { rows: [], rowCount: 0 };
    u.email = params[0] ? String(params[0]) : null;
    u.password_hash = params[1] ? String(params[1]) : null;
    u.full_name = String(params[2]);
    u.short_code = params[3] ? String(params[3]) : null;
    u.phone = params[4] ? String(params[4]) : null;
    u.is_active = Boolean(params[26]);
    u.account_status = params[30] as UserRow['account_status'];
    if (params[0] === null && Boolean(params[33])) {
      u.invite_delivery_status = null;
      u.invite_delivery_error = null;
    }
    u.reminder_emails_enabled = Boolean(params[31]);
    u.updated_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET reminder_emails_enabled = $1')) {
    const enabled = Boolean(params[0]);
    const id = String(params[1]);
    const u = memDb.users.find((x) => x.id === id && x.role === 'student');
    if (!u) return { rows: [], rowCount: 0 };
    u.reminder_emails_enabled = enabled;
    return {
      rows: [
        {
          id: u.id,
          email: u.email,
          full_name: u.full_name,
          reminder_emails_enabled: u.reminder_emails_enabled,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE users SET failed_login_attempts = 0')) {
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET failed_login_attempts = $1')) {
    const id = String(params[5]);
    const u = memDb.users.find((x) => x.id === id);
    if (u) {
      u.failed_login_attempts = Number(params[0]);
      u.last_failed_login_at = params[1] ? new Date(String(params[1])) : null;
      u.locked_until = params[2] ? new Date(String(params[2])) : null;
      u.lockout_count_24h = Number(params[3]);
      u.last_lockout_at = params[4] ? new Date(String(params[4])) : null;
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  // Invites
  if (sql.startsWith('DELETE FROM student_invites WHERE student_id = $1 AND used_at IS NULL')) {
    const sid = String(params[0]);
    memDb.invites = memDb.invites.filter((i) => !(i.student_id === sid && i.used_at === null));
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO student_invites (student_id, token_hash, token_encrypted, expires_at)')) {
    memDb.invites.push({
      id: randomUUID(),
      student_id: String(params[0]),
      token_hash: String(params[1]),
      token_encrypted: params[2] ? String(params[2]) : null,
      expires_at: new Date(String(params[3])),
      used_at: null,
      created_at: new Date(),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT DISTINCT ON (student_id) student_id, token_encrypted, expires_at FROM student_invites')) {
    const ids = (params[0] as string[]) ?? [];
    const hits = memDb.invites.filter(
      (i) => ids.includes(i.student_id) && !i.used_at && i.expires_at.getTime() > Date.now(),
    );
    return { rows: hits as unknown as Record<string, unknown>[], rowCount: hits.length };
  }

  if (sql.startsWith('SELECT si.id AS invite_id, si.student_id, si.expires_at, si.used_at')) {
    const inv = memDb.invites.find((i) => i.token_hash === String(params[0]));
    if (!inv) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === inv.student_id);
    if (!stu) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          invite_id: inv.id,
          student_id: inv.student_id,
          expires_at: inv.expires_at,
          used_at: inv.used_at,
          current_email: stu.email,
          full_name: stu.full_name,
          role: stu.role,
          instructor_id: stu.instructor_id,
          license_class: stu.license_class,
          is_active: stu.is_active,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE student_invites SET used_at = NOW() WHERE id = $1')) {
    const inv = memDb.invites.find((i) => i.id === String(params[0]));
    if (inv) inv.used_at = new Date();
    return { rows: [], rowCount: inv ? 1 : 0 };
  }

  // Workspace tables
  if (sql.startsWith('SELECT * FROM vehicles WHERE instructor_id = $1') || sql.includes('FROM vehicles v')) {
    const rows = memDb.vehicles.filter((v) => v.instructor_id === String(params[0]));
    return { rows: rows as unknown as Record<string, unknown>[], rowCount: rows.length };
  }

  if (
    sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE instructor_id = $1') ||
    sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE school_id = $1')
  ) {
    const c = memDb.vehicles.filter((v) => v.instructor_id === String(params[0])).length;
    return { rows: [{ count: String(c) }], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT * FROM work_rules WHERE instructor_id = $1') ||
    sql.startsWith('SELECT * FROM blocked_periods') ||
    sql.startsWith('SELECT * FROM branches') ||
    sql.startsWith('SELECT * FROM student_availabilities WHERE student_id = ANY(') ||
    sql.startsWith('SELECT student_id FROM instructor_student_favorites') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools') ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [], rowCount: 0 };
  }

  // Planned rides & syncRideReminderJob / enqueueStudentCancellationAlert queries
  if (
    sql.includes('FROM planned_rides r') &&
    sql.includes('i.notify_on_student_cancel')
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
          pickup_address: r.pickup_address,
          vehicle_code: veh?.code ?? '',
          vehicle_label: veh?.label ?? 'Schalter',
          student_name: stu.full_name,
          student_email: stu.email,
          student_phone: stu.phone,
          instructor_name: inst.full_name,
          instructor_email: inst.email,
          notify_on_student_cancel: inst.notify_on_student_cancel,
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.includes('FROM planned_rides r') &&
    sql.includes('i.reminders_master_enabled')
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
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT pr.id, pr.instructor_id,')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[0]) && x.student_id === String(params[1]),
    );
    if (!r) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
    return {
      rows: [
        {
          id: r.id,
          instructor_id: r.instructor_id,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          status: r.status,
          ai_note: r.ai_note,
          min_cancel_notice_hours: inst?.min_cancel_notice_hours ?? 24,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE planned_rides SET status = $1, ai_note = $2, cancellation_reason =')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[5]) && x.student_id === String(params[6]),
    );
    if (!r) return { rows: [], rowCount: 0 };
    r.status = String(params[0]);
    r.ai_note = params[1] ? String(params[1]) : null;
    if (String(params[2]) === 'cancelled_by_student') {
      r.cancellation_reason = params[3] ? String(params[3]) : null;
      r.cancelled_at = new Date(String(params[4]));
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT pr.id, pr.lesson_date, pr.start_time') && sql.includes('WHERE pr.student_id = $1')) {
    const rows = memDb.rides
      .filter((r) => r.student_id === String(params[0]))
      .map((r) => ({
        ...r,
        vehicle_code: 'RMB 828',
        vehicle_label: 'Schalter',
        secondary_vehicle_code: null,
        branch_name: null,
      }));
    return { rows: rows as unknown as Record<string, unknown>[], rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id FROM planned_rides WHERE student_id = $1 AND lesson_date >=')) {
    const rows = memDb.rides
      .filter((r) => r.student_id === String(params[0]) && r.lesson_date >= String(params[1]))
      .map((r) => ({ id: r.id }));
    return { rows, rowCount: rows.length };
  }

  if (
    sql.includes('FROM planned_rides') &&
    sql.includes("category = 'practical_exam'") &&
    sql.startsWith('SELECT id')
  ) {
    return { rows: [], rowCount: 0 };
  }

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

  // Notification jobs
  if (sql.startsWith('UPDATE notification_jobs SET status = \'cancelled\'')) {
    let count = 0;
    if (sql.includes('WHERE lesson_id = $1 AND job_type = \'ride_reminder\' AND status = \'pending\' AND idempotency_key <> $2')) {
      for (const j of memDb.jobs) {
        if (
          j.lesson_id === String(params[0]) &&
          j.job_type === 'ride_reminder' &&
          j.status === 'pending' &&
          j.idempotency_key !== String(params[1])
        ) {
          j.status = 'cancelled';
          count += 1;
        }
      }
    } else if (sql.includes('WHERE lesson_id = $1')) {
      for (const j of memDb.jobs) {
        if (j.lesson_id === String(params[0]) && j.job_type === 'ride_reminder' && j.status === 'pending') {
          j.status = 'cancelled';
          j.last_error = String(params[1]);
          count += 1;
        }
      }
    } else if (sql.includes('WHERE student_id = $1')) {
      for (const j of memDb.jobs) {
        if (j.student_id === String(params[0]) && j.job_type === 'ride_reminder' && j.status === 'pending') {
          j.status = 'cancelled';
          j.last_error = String(params[1]);
          count += 1;
        }
      }
    }
    return { rows: [], rowCount: count };
  }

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

  if (sql.startsWith("INSERT INTO notification_jobs ( job_type, idempotency_key, instructor_id, student_id, lesson_id, recipient_email, payload, scheduled_for, status, next_attempt_at ) VALUES ('student_cancellation_alert'")) {
    const key = String(params[0]);
    const scheduled = new Date(String(params[6]));
    if (!memDb.jobs.some((j) => j.idempotency_key === key)) {
      memDb.jobs.push({
        id: randomUUID(),
        job_type: 'student_cancellation_alert',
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

  if (sql.startsWith("UPDATE notification_jobs SET status = 'pending', attempts = $2")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'pending';
      j.attempts = Number(params[1]);
      j.next_attempt_at = new Date(String(params[2]));
      j.last_error = String(params[3]);
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  if (
    sql.startsWith("SELECT id, full_name, email, account_status FROM users WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'") ||
    sql.startsWith("SELECT id, full_name, email, license_class, is_active FROM users WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'") ||
    (sql.includes('FROM users') && sql.includes('(school_id = $2 OR instructor_id = $2)') && sql.includes("role = 'student'"))
  ) {
    const stu = memDb.users.find(
      (u) => u.id === String(params[0]) && u.instructor_id === String(params[1]) && u.role === 'student',
    );
    return { rows: stu ? [{ ...stu }] : [], rowCount: stu ? 1 : 0 };
  }

  if (
    sql.includes("FROM users WHERE id = $1 AND role IN ('instructor', 'school_admin')") ||
    sql.includes('SELECT id, full_name, email, role, school_id, home_street') ||
    (sql.startsWith('SELECT id FROM users WHERE id = $1') && sql.includes("role IN ('school_admin', 'instructor')"))
  ) {
    const inst = memDb.users.find(
      (u) => u.id === String(params[0]) && (u.role === 'instructor' || (u.role as string) === 'school_admin'),
    );
    return { rows: inst ? [{ ...inst }] : [], rowCount: inst ? 1 : 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ school_id: u.instructor_id ?? u.id }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1') ||
    sql.startsWith('SELECT id, full_name FROM users WHERE school_id = $1')
  ) {
    const insts = memDb.users.filter((u) => u.role === 'instructor' || (u.role as string) === 'school_admin');
    return { rows: insts.map((u) => ({ ...u })), rowCount: insts.length };
  }

  if (sql.includes('FROM users u') && sql.includes("u.role = 'student'")) {
    const rows = memDb.users.filter(
      (u) => u.instructor_id === String(params[0]) && u.role === 'student',
    );
    return { rows: rows.map((u) => ({ ...u })), rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr')) {
    const rows = memDb.rides.filter((r) => r.instructor_id === String(params[0]));
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (
    sql.startsWith('INSERT INTO security_audit_logs') ||
    sql.startsWith('INSERT INTO refresh_tokens') ||
    sql.startsWith('UPDATE refresh_tokens') ||
    sql.startsWith('UPDATE planned_rides SET pickup_lat =') ||
    sql.startsWith('UPDATE planned_rides SET dropoff_lat =') ||
    sql.startsWith('SELECT pickup_override_address, pickup_override_lat, pickup_override_lng FROM student_availabilities') ||
    sql.startsWith('DELETE FROM student_availabilities') ||
    sql.startsWith('INSERT INTO student_availabilities') ||
    sql.startsWith('INSERT INTO user_consents') ||
    sql.startsWith('INSERT INTO branches') ||
    sql.startsWith('INSERT INTO vehicles') ||
    sql.startsWith('INSERT INTO work_rules') ||
    sql.startsWith('INSERT INTO instructor_work_rules') ||
    sql.startsWith('INSERT INTO instructor_student_favorites') ||
    sql.startsWith('DELETE FROM instructor_student_favorites') ||
    sql.startsWith('SELECT value_text, updated_at FROM system_settings') ||
    sql.startsWith('SELECT doc_type, version, content_markdown, updated_at FROM legal_documents')
  ) {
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
    checkDatabaseHealth: async () => true,
  };
});

import { createApp } from '../app.js';
import {
  hashPassword,
  signJwt,
  signReminderUnsubscribeToken,
} from '../services/crypto.js';
import { berlinLocalToUtcDate } from '../services/dateUtils.js';
import { setMailSenderForTest, type OutgoingEmailPayload } from '../services/mailer.js';
import {
  processDueNotificationJobs,
  syncRideReminderJob,
} from '../services/notifications.js';
import { resetAllRateLimitStoresForTest } from '../services/rateLimit.js';

function makeUser(overrides: Partial<UserRow>): UserRow {
  return {
    id: randomUUID(),
    email: null,
    password_hash: null,
    role: 'student',
    full_name: 'Test Nutzer',
    short_code: null,
    phone: '+49 170 0000',
    instructor_id: null,
    home_street: 'Teststraße 1',
    home_postal_code: '94315',
    home_city: 'Straubing',
    home_lat: 48.88,
    home_lng: 12.57,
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
    email_verified_at: new Date(),
    admin_approved: true,
    account_status: 'pending_activation',
    activated_at: null,
    invite_delivery_status: 'not_sent',
    invite_delivery_error: null,
    invite_last_sent_at: null,
    reminder_emails_enabled: true,
    reminders_master_enabled: true,
    reminder_offset_hours: 12,
    notify_on_student_cancel: true,
    min_cancel_notice_hours: 24,
    failed_login_attempts: 0,
    last_failed_login_at: null,
    locked_until: null,
    lockout_count_24h: 0,
    last_lockout_at: null,
    password_updated_at: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

describe('Student Passwordless Onboarding, Reminders, Cancellations & Unsubscribe (v1.6.0)', () => {
  let sentEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    memDb.users = [];
    memDb.invites = [];
    memDb.vehicles = [];
    memDb.rides = [];
    memDb.jobs = [];
    sentEmails = [];
    resetAllRateLimitStoresForTest();
    setMailSenderForTest(async (payload) => {
      sentEmails.push(payload);
    });
  });

  afterEach(() => {
    setMailSenderForTest(null);
    vi.restoreAllMocks();
  });

  it('converts Europe/Berlin CET and CEST wall-clock times accurately to UTC', () => {
    const winter = berlinLocalToUtcDate('2026-01-15', '14:00');
    expect(winter?.toISOString()).toBe('2026-01-15T13:00:00.000Z'); // CET = UTC+1

    const summer = berlinLocalToUtcDate('2026-07-15', '14:00');
    expect(summer?.toISOString()).toBe('2026-07-15T12:00:00.000Z'); // CEST = UTC+2
  });

  it('creates pending_activation student without initial password, handles SMTP bounce cleanly, resends & activates', async () => {
    const app = await createApp();
    const instId = randomUUID();
    memDb.users.push(
      makeUser({
        id: instId,
        role: 'instructor',
        full_name: 'Viktor Fahrlehrer',
        email: 'instructor@vs-net.uk',
        account_status: 'active',
        password_hash: await hashPassword('Instructor!2026'),
      }),
    );

    const instToken = signJwt({ sub: instId, role: 'instructor', instructorId: null });

    // 1) Simulate SMTP bounce while creating student
    setMailSenderForTest(async () => {
      const err = new Error('550 5.1.1 User unknown in virtual mailbox table') as Error & {
        responseCode?: number;
      };
      err.responseCode = 550;
      throw err;
    });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students',
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.10' },
      payload: {
        fullName: 'Max Bounce',
        email: 'bounced@example.de',
        homeStreet: 'Hauptstraße 1',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.57,
        licenseClass: 'B197',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.json();
    expect(createdBody.inviteResult.deliveryStatus).toBe('failed');
    expect(createdBody.inviteResult.inviteToken).toBeTruthy();

    const savedStu = createdBody.students[0];
    expect(savedStu.accountStatus).toBe('pending_activation');
    expect(savedStu.inviteDeliveryStatus).toBe('failed');
    expect(savedStu.activeInviteToken).toBe(createdBody.inviteResult.inviteToken);

    const firstToken = createdBody.inviteResult.inviteToken as string;

    // 2) Pending student cannot log in with password before activation
    const pendingLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '192.0.2.11' },
      payload: { email: 'bounced@example.de', password: 'SomePassword!2026' },
    });
    expect(pendingLogin.statusCode).toBe(401);

    // 3) Resend invite invalidates first token and sends mail cleanly
    setMailSenderForTest(async (payload) => {
      sentEmails.push(payload);
    });
    const resendRes = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${savedStu.id}/invite`,
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.12' },
    });
    expect(resendRes.statusCode).toBe(201);
    const secondToken = resendRes.json().inviteToken as string;
    expect(secondToken).not.toBe(firstToken);
    expect(resendRes.json().emailSent).toBe(true);
    expect(sentEmails.some((m) => m.kind === 'student_invite' && m.meta?.inviteToken === secondToken)).toBe(true);

    // Old token must be rejected
    const oldTokenCheck = await app.inject({
      method: 'POST',
      url: '/api/auth/activate-invite',
      headers: { 'cf-connecting-ip': '192.0.2.13' },
      payload: {
        token: firstToken,
        password: 'StrongStudent!2026',
        acceptStudentNotice: true,
      },
    });
    expect(oldTokenCheck.statusCode).toBe(404);

    // New token activates student account
    const activateRes = await app.inject({
      method: 'POST',
      url: '/api/auth/activate-invite',
      headers: { 'cf-connecting-ip': '192.0.2.14' },
      payload: {
        token: secondToken,
        password: 'StrongStudent!2026',
        acceptStudentNotice: true,
      },
    });
    expect(activateRes.statusCode).toBe(200);
    expect(activateRes.json().user.role).toBe('student');
    expect(memDb.users.find((u) => u.id === savedStu.id)?.account_status).toBe('active');
    expect(memDb.users.find((u) => u.id === savedStu.id)?.reminder_emails_enabled).toBe(true);
  });

  it('processes 10 parallel 14:00 Berlin reminders idempotently and respects short-notice & retry/bounce rules', async () => {
    const instId = randomUUID();
    const vehId = randomUUID();
    memDb.users.push(
      makeUser({
        id: instId,
        role: 'instructor',
        full_name: 'Viktor Fahrlehrer',
        email: 'inst@vs-net.uk',
        account_status: 'active',
        reminder_offset_hours: 12,
        reminders_master_enabled: true,
      }),
    );
    memDb.vehicles.push({
      id: vehId,
      instructor_id: instId,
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

    const syncNow = new Date('2026-07-14T10:00:00.000Z'); // 12:00 Berlin CEST, 26h before 14:00
    for (let i = 0; i < 10; i += 1) {
      const stuId = randomUUID();
      const rideId = randomUUID();
      memDb.users.push(
        makeUser({
          id: stuId,
          instructor_id: instId,
          full_name: `Schüler ${i + 1}`,
          email: `schueler${i + 1}@example.de`,
          account_status: 'pending_activation',
          reminder_emails_enabled: true,
        }),
      );
      memDb.rides.push({
        id: rideId,
        instructor_id: instId,
        student_id: stuId,
        branch_id: null,
        vehicle_id: vehId,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_date: '2026-07-15',
        start_time: '14:00',
        end_time: '15:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Teststraße 1, 94315 Straubing',
        pickup_lat: null,
        pickup_lng: null,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Teststraße 1, 94315 Straubing',
        dropoff_lat: null,
        dropoff_lng: null,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        counted_units: 0,
        counted_category: null,
        status: 'confirmed',
        cancellation_reason: null,
        cancelled_at: null,
        ai_note: null,
        source: 'manual',
      });
      const res = await syncRideReminderJob(rideId, { now: syncNow });
      expect(res.action).toBe('scheduled');
      // 14:00 Berlin CEST (12:00Z) minus 12h = 00:00Z!
      expect(res.scheduledFor).toBe('2026-07-15T00:00:00.000Z');
    }

    // Short-notice ride (<60 min) must NOT schedule a reminder
    const snRideId = randomUUID();
    memDb.rides.push({
      id: snRideId,
      instructor_id: instId,
      student_id: memDb.users[1].id,
      branch_id: null,
      vehicle_id: vehId,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_date: '2026-07-14',
      start_time: '12:45', // only 45m after 12:00 Berlin
      end_time: '13:30',
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Teststraße 1',
      pickup_lat: null,
      pickup_lng: null,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Teststraße 1',
      dropoff_lat: null,
      dropoff_lng: null,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      counted_units: 0,
      counted_category: null,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: null,
      source: 'manual',
    });
    const snRes = await syncRideReminderJob(snRideId, { now: syncNow });
    expect(snRes.action).toBe('skipped');
    expect(snRes.reason).toBe('short_notice');

    // Run worker right at reminder trigger time (00:05Z = 02:05 Berlin, ~11h55m before lesson)
    const dueNow = new Date('2026-07-15T00:05:00.000Z');
    const firstRun = await processDueNotificationJobs({ now: dueNow, batchDelayMs: 0, limit: 25 });
    expect(firstRun.claimed).toBe(10);
    expect(firstRun.sent).toBe(10);
    expect(sentEmails.filter((m) => m.kind === 'ride_reminder')).toHaveLength(10);
    expect(sentEmails[0].meta?.unsubscribeUrl).toContain('#/unsubscribe-reminders?token=');

    // Re-running worker or re-syncing must NOT send duplicates (idempotent!)
    await syncRideReminderJob(memDb.rides[0].id, { now: syncNow });
    const secondRun = await processDueNotificationJobs({ now: dueNow, batchDelayMs: 0 });
    expect(secondRun.claimed).toBe(0);
    expect(sentEmails.filter((m) => m.kind === 'ride_reminder')).toHaveLength(10);

    // Test retry backoff & permanent 550 bounce
    const retryStu = memDb.users[1];
    memDb.jobs.push(
      {
        id: randomUUID(),
        job_type: 'student_cancellation_alert',
        idempotency_key: 'transient-test',
        instructor_id: instId,
        student_id: retryStu.id,
        lesson_id: memDb.rides[0].id,
        recipient_email: 'inst@vs-net.uk',
        payload: { studentName: 'Test', lessonDate: '2026-07-15', dateLabel: 'Mi, 15.07.2026', startTime: '14:00', endTime: '15:30', vehicleLabel: 'RMB 828', pickupAddress: 'Test' },
        scheduled_for: dueNow,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        next_attempt_at: dueNow,
        sent_at: null,
        last_error: null,
        created_at: dueNow,
        updated_at: dueNow,
      },
      {
        id: randomUUID(),
        job_type: 'student_cancellation_alert',
        idempotency_key: 'bounce-test',
        instructor_id: instId,
        student_id: retryStu.id,
        lesson_id: memDb.rides[1].id,
        recipient_email: 'bad@vs-net.uk',
        payload: { studentName: 'Test2', lessonDate: '2026-07-15', dateLabel: 'Mi, 15.07.2026', startTime: '14:00', endTime: '15:30', vehicleLabel: 'RMB 828', pickupAddress: 'Test' },
        scheduled_for: dueNow,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        next_attempt_at: dueNow,
        sent_at: null,
        last_error: null,
        created_at: dueNow,
        updated_at: dueNow,
      },
    );

    setMailSenderForTest(async (p) => {
      if (p.to === 'bad@vs-net.uk') {
        const err = new Error('550 5.1.1 Mailbox unavailable') as Error & { responseCode?: number };
        err.responseCode = 550;
        throw err;
      }
      throw new Error('ETIMEDOUT temporary failure');
    });

    const failRun = await processDueNotificationJobs({ now: dueNow, batchDelayMs: 0 });
    expect(failRun.retried).toBe(1);
    expect(failRun.failed).toBe(1);
    const transientJob = memDb.jobs.find((j) => j.idempotency_key === 'transient-test')!;
    const bounceJob = memDb.jobs.find((j) => j.idempotency_key === 'bounce-test')!;
    expect(transientJob.status).toBe('pending');
    expect(transientJob.attempts).toBe(1);
    expect(transientJob.next_attempt_at.getTime()).toBe(dueNow.getTime() + 5 * 60 * 1000);
    expect(bounceJob.status).toBe('failed');
    expect(bounceJob.attempts).toBe(1);
  });

  it('alerts instructor on student cancellation with reason and processes 1-click unsubscribe', async () => {
    const app = await createApp();
    const instId = randomUUID();
    const stuId = randomUUID();
    const rideId = randomUUID();

    memDb.users.push(
      makeUser({
        id: instId,
        role: 'instructor',
        full_name: 'Viktor Fahrlehrer',
        email: 'instructor@vs-net.uk',
        account_status: 'active',
        notify_on_student_cancel: true,
        min_cancel_notice_hours: 48,
      }),
      makeUser({
        id: stuId,
        role: 'student',
        instructor_id: instId,
        full_name: 'Lukas Schüler',
        email: 'lukas@example.de',
        account_status: 'active',
        reminder_emails_enabled: true,
      }),
    );

    // Date ~10 hours from now -> definitely within 48h short-notice threshold
    const soon = new Date(Date.now() + 10 * 3600 * 1000);
    const yyyyMmDd = soon.toISOString().slice(0, 10);
    memDb.rides.push({
      id: rideId,
      instructor_id: instId,
      student_id: stuId,
      branch_id: null,
      vehicle_id: null,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_date: yyyyMmDd,
      start_time: '23:30',
      end_time: '23:59',
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Straubing',
      pickup_lat: null,
      pickup_lng: null,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Straubing',
      dropoff_lat: null,
      dropoff_lng: null,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      counted_units: 0,
      counted_category: null,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: null,
      source: 'manual',
    });

    // Pending reminder job exists for this lesson
    memDb.jobs.push({
      id: randomUUID(),
      job_type: 'ride_reminder',
      idempotency_key: `ride_reminder:${rideId}:pending`,
      instructor_id: instId,
      student_id: stuId,
      lesson_id: rideId,
      recipient_email: 'lukas@example.de',
      payload: {},
      scheduled_for: new Date(Date.now() + 3600_000),
      status: 'pending',
      attempts: 0,
      max_attempts: 3,
      next_attempt_at: new Date(Date.now() + 3600_000),
      sent_at: null,
      last_error: null,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const stuToken = signJwt({ sub: stuId, role: 'student', instructorId: instId });
    const cancelRes = await app.inject({
      method: 'PATCH',
      url: `/api/student/lessons/${rideId}/status`,
      headers: { authorization: `Bearer ${stuToken}`, 'cf-connecting-ip': '192.0.2.20' },
      payload: {
        status: 'cancelled',
        reason: 'Arzttermin kurzfristig verschoben',
      },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(memDb.rides[0].status).toBe('cancelled_by_student');
    expect(memDb.rides[0].cancellation_reason).toBe('Arzttermin kurzfristig verschoben');
    expect(memDb.jobs.find((j) => j.idempotency_key === `ride_reminder:${rideId}:pending`)?.status).toBe('cancelled');

    // Let background triggerNotificationWorkerSoon() settle if running, then flush any remaining pending job
    await new Promise((r) => setTimeout(r, 40));
    await processDueNotificationJobs({ now: new Date(Date.now() + 1000), batchDelayMs: 0 });
    const alertEmail = sentEmails.find((m) => m.kind === 'student_cancellation_alert');
    expect(alertEmail).toBeTruthy();
    expect(alertEmail?.to).toBe('instructor@vs-net.uk');
    expect(alertEmail?.text).toContain('Arzttermin kurzfristig verschoben');
    expect(alertEmail?.text).toContain('#/calendar?date=');

    // 1-click unsubscribe test
    const unsubToken = signReminderUnsubscribeToken(stuId);
    const badUnsub = await app.inject({
      method: 'POST',
      url: '/api/auth/unsubscribe-reminders',
      payload: { token: 'invalid.token.signature' },
    });
    expect(badUnsub.statusCode).toBe(400);

    const previewUnsub = await app.inject({
      method: 'GET',
      url: `/api/auth/unsubscribe-reminders?token=${encodeURIComponent(unsubToken)}`,
    });
    expect(previewUnsub.statusCode).toBe(200);
    expect(previewUnsub.json().reminderEmailsEnabled).toBe(true);

    const applyUnsub = await app.inject({
      method: 'POST',
      url: '/api/auth/unsubscribe-reminders',
      payload: { token: unsubToken },
    });
    expect(applyUnsub.statusCode).toBe(200);
    expect(applyUnsub.json().reminderEmailsEnabled).toBe(false);
    expect(memDb.users.find((u) => u.id === stuId)?.reminder_emails_enabled).toBe(false);
  });

  it('supports planning-only students without email, rejects password without email, and cleanly upgrades & downgrades portal access', async () => {
    const app = await createApp();
    const instId = randomUUID();
    const existingOtherEmailId = randomUUID();
    memDb.users.push(
      makeUser({
        id: instId,
        role: 'instructor',
        full_name: 'Viktor Fahrlehrer',
        email: 'instructor-noemail@vs-net.uk',
        account_status: 'active',
        password_hash: await hashPassword('Instructor!2026'),
      }),
      makeUser({
        id: existingOtherEmailId,
        role: 'student',
        instructor_id: instId,
        full_name: 'Vergebener Schüler',
        email: 'taken@example.de',
        account_status: 'active',
      }),
    );

    const instToken = signJwt({ sub: instId, role: 'instructor', instructorId: null });

    // 1) Password without email is rejected with 400 on POST
    const badCreateWithPw = await app.inject({
      method: 'POST',
      url: '/api/instructor/students',
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.30' },
      payload: {
        fullName: 'Ohne Mail Passwort',
        email: null,
        password: 'StrongPassword!2026',
        homeStreet: 'Hauptstraße 2',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.57,
        licenseClass: 'B',
      },
    });
    expect(badCreateWithPw.statusCode).toBe(400);

    // 2) Create student without email -> 201, no invite created, inviteResult is null
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students',
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.31' },
      payload: {
        fullName: 'Paula Planung',
        email: null,
        phone: '+49 171 9999999',
        homeStreet: 'Ringstraße 5',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.57,
        licenseClass: 'B197',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.json();
    expect(createdBody.inviteResult).toBeNull();
    expect(memDb.invites).toHaveLength(0);
    expect(sentEmails).toHaveLength(0);

    const paula = createdBody.students.find((s: { fullName: string }) => s.fullName === 'Paula Planung');
    expect(paula).toBeTruthy();
    expect(paula.email).toBeNull();
    expect(paula.hasLogin).toBe(false);
    expect(paula.inviteDeliveryStatus).toBeNull();
    expect(paula.activeInviteToken).toBeNull();

    // Syncing reminders skips cleanly when no email is set
    const rideId = randomUUID();
    memDb.rides.push({
      id: rideId,
      instructor_id: instId,
      student_id: paula.id,
      branch_id: null,
      vehicle_id: null,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_date: '2027-08-20',
      start_time: '14:00',
      end_time: '15:30',
      duration_min: 90,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Ringstraße 5, 94315 Straubing',
      pickup_lat: null,
      pickup_lng: null,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Ringstraße 5, 94315 Straubing',
      dropoff_lat: null,
      dropoff_lng: null,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      counted_units: 0,
      counted_category: null,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: null,
      source: 'manual',
    });
    const skippedSync = await syncRideReminderJob(rideId, {
      now: new Date('2027-08-19T10:00:00.000Z'),
    });
    expect(skippedSync.action).toBe('cancelled');
    expect(skippedSync.reason).toBe('reminders_disabled_or_no_email');

    // 3) Password without email is also rejected on PUT
    const badUpdatePw = await app.inject({
      method: 'PUT',
      url: `/api/instructor/students/${paula.id}`,
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.32' },
      payload: {
        fullName: 'Paula Planung',
        email: null,
        password: 'StrongPassword!2026',
        homeStreet: 'Ringstraße 5',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.57,
        licenseClass: 'B197',
      },
    });
    expect(badUpdatePw.statusCode).toBe(400);

    // 4) Upgrade via POST /invite with duplicate email rejects 409; valid email saves & sends mail
    const dupInvite = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${paula.id}/invite`,
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.33' },
      payload: { email: 'taken@example.de', sendEmail: true },
    });
    expect(dupInvite.statusCode).toBe(409);

    const upgradeViaInvite = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${paula.id}/invite`,
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.34' },
      payload: { email: 'paula.neu@example.de', sendEmail: true },
    });
    expect(upgradeViaInvite.statusCode).toBe(201);
    expect(upgradeViaInvite.json().studentEmail).toBe('paula.neu@example.de');
    expect(upgradeViaInvite.json().emailSent).toBe(true);
    expect(memDb.users.find((u) => u.id === paula.id)?.email).toBe('paula.neu@example.de');
    expect(sentEmails.some((m) => m.kind === 'student_invite' && m.to === 'paula.neu@example.de')).toBe(true);

    // 5) Downgrade back to email: null clears invites and invite delivery metadata
    const downgradeRes = await app.inject({
      method: 'PUT',
      url: `/api/instructor/students/${paula.id}`,
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.35' },
      payload: {
        fullName: 'Paula Planung',
        email: null,
        homeStreet: 'Ringstraße 5',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.57,
        licenseClass: 'B197',
      },
    });
    expect(downgradeRes.statusCode).toBe(200);
    expect(memDb.users.find((u) => u.id === paula.id)?.email).toBeNull();
    expect(memDb.users.find((u) => u.id === paula.id)?.invite_delivery_status).toBeNull();
    expect(memDb.invites.filter((i) => i.student_id === paula.id && i.used_at === null)).toHaveLength(0);

    // 6) Upgrade via PUT with email + sendInviteEmail returns inviteResult
    const upgradeViaPut = await app.inject({
      method: 'PUT',
      url: `/api/instructor/students/${paula.id}`,
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.36' },
      payload: {
        fullName: 'Paula Planung',
        email: 'paula.put@example.de',
        sendInviteEmail: true,
        homeStreet: 'Ringstraße 5',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.57,
        licenseClass: 'B197',
      },
    });
    expect(upgradeViaPut.statusCode).toBe(200);
    expect(upgradeViaPut.json().inviteResult?.emailSent).toBe(true);
    expect(upgradeViaPut.json().inviteResult?.inviteToken).toBeTruthy();

    // 7) Self-service invite link without email ({ sendEmail: false }) issues token & student can enter email during activation
    const selfServiceStudent = await app.inject({
      method: 'POST',
      url: '/api/instructor/students',
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.37' },
      payload: {
        fullName: 'Ben OhneMail',
        email: null,
        homeStreet: 'Marktplatz 4',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.57,
        licenseClass: 'B',
      },
    });
    expect(selfServiceStudent.statusCode).toBe(201);
    const ben = selfServiceStudent.json().students.find((s: { fullName: string }) => s.fullName === 'Ben OhneMail');

    const selfLinkRes = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${ben.id}/invite`,
      headers: { authorization: `Bearer ${instToken}`, 'cf-connecting-ip': '192.0.2.38' },
      payload: { sendEmail: false },
    });
    expect(selfLinkRes.statusCode).toBe(201);
    expect(selfLinkRes.json().emailSent).toBe(false);
    const benToken = selfLinkRes.json().inviteToken as string;

    const activateBen = await app.inject({
      method: 'POST',
      url: '/api/auth/activate-invite',
      headers: { 'cf-connecting-ip': '192.0.2.39' },
      payload: {
        token: benToken,
        email: 'ben.selbst@example.de',
        password: 'BenStrongPassword!2026',
        acceptStudentNotice: true,
      },
    });
    expect(activateBen.statusCode).toBe(200);
    expect(activateBen.json().user.email).toBe('ben.selbst@example.de');
    expect(memDb.users.find((u) => u.id === ben.id)?.account_status).toBe('active');
  });
});
