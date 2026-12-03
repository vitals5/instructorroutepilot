import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-exam-countdown-test!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-exam-countdown-test!';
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
  created_at: Date;
  updated_at: Date;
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
  status: 'draft' | 'confirmed' | 'locked' | 'completed' | 'cancelled';
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  counted_units: number;
  counted_category: string | null;
}

const SCHOOL_ID = '11111111-1111-4111-8111-111111111111';
const INSTRUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const VEHICLE_MANUAL_ID = '33333333-3333-4333-8333-333333333333';
const BRANCH_ID = '44444444-4444-4444-8444-444444444444';

const memDb = {
  users: [] as MemUser[],
  rides: [] as MemRide[],
};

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
      rows: u ? [{ ...u, school_name: 'Fahrschule Musterstadt' }] : [],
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

  if (
    sql.startsWith(
      "SELECT id FROM users WHERE id = $1 AND school_id = $2 AND role IN ('school_admin', 'instructor')",
    )
  ) {
    const inst = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        u.school_id === String(params[1]) &&
        (u.role === 'school_admin' || u.role === 'instructor'),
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
      (u) => u.school_id === String(params[0]) && (u.role === 'instructor' || u.role === 'school_admin'),
    );
    return { rows: list.map((u) => ({ ...u })), rowCount: list.length };
  }

  if (sql.includes('SELECT id, full_name, email, role, school_id, home_street')) {
    const inst = memDb.users.find(
      (u) => u.id === String(params[0]) && (u.role === 'instructor' || u.role === 'school_admin'),
    );
    return { rows: inst ? [{ ...inst }] : [], rowCount: inst ? 1 : 0 };
  }

  if (sql.startsWith('SELECT full_name FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ full_name: u.full_name }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ school_id: u.school_id }] : [], rowCount: u ? 1 : 0 };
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
    const list = memDb.users
      .filter((u) => u.school_id === String(params[0]) && u.role === 'student')
      .map((u) => ({ ...u, is_favorite: true }));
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
          instructor_name: inst?.full_name ?? 'Ben Lehrer',
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('INSERT INTO users (')) {
    const id = randomUUID();
    const row: MemUser = {
      id,
      school_id: String(params[6] ?? SCHOOL_ID),
      email: params[0] ? String(params[0]) : null,
      password_hash: params[1] ? String(params[1]) : null,
      role: 'student',
      full_name: String(params[3]),
      short_code: params[4] ? String(params[4]) : null,
      phone: params[5] ? String(params[5]) : null,
      instructor_id: String(params[7] ?? INSTRUCTOR_ID),
      primary_instructor_id: (params[8] as string | null) ?? INSTRUCTOR_ID,
      home_street: String(params[9] ?? ''),
      home_postal_code: String(params[10] ?? ''),
      home_city: String(params[11] ?? ''),
      home_lat: (params[12] as number | null) ?? null,
      home_lng: (params[13] as number | null) ?? null,
      default_branch_id: (params[14] as string | null) ?? null,
      license_class: (params[15] as MemUser['license_class']) ?? 'B197',
      completed_lessons_count: Number(params[16] ?? 0),
      completed_regular_units: Number(params[17] ?? 0),
      completed_overland_units: Number(params[18] ?? 0),
      completed_highway_units: Number(params[19] ?? 0),
      completed_night_units: Number(params[20] ?? 0),
      completed_special_units: Number(params[21] ?? 0),
      b197_switch_at_lesson: (params[22] as number | null) ?? null,
      vehicle_override_id: (params[23] as string | null) ?? null,
      secondary_vehicle_override_id: (params[24] as string | null) ?? null,
      transmission_override: (params[25] as null) ?? null,
      desired_lessons_per_week: Number(params[26] ?? 2),
      lesson_duration_min: Number(params[27] ?? 45),
      student_status: (params[28] as MemUser['student_status']) ?? 'active',
      notes: (params[29] as string | null) ?? null,
      is_active: Boolean(params[30] ?? true),
      email_verified: true,
      email_verified_at: new Date(),
      admin_approved: true,
      account_status: (params[31] as MemUser['account_status']) ?? 'pending_activation',
      activated_at: (params[32] as Date | null) ?? null,
      invite_delivery_status: (params[33] as string | null) ?? null,
      invite_delivery_error: null,
      reminder_emails_enabled: Boolean(params[34] ?? true),
      reminders_master_enabled: true,
      reminder_offset_hours: 12,
      notify_on_student_cancel: true,
      min_cancel_notice_hours: 24,
      notify_student_on_lesson_created: true,
      practical_exam_date: (params[35] as Date | string | null) ?? null,
      practical_exam_status: (params[36] as MemUser['practical_exam_status']) ?? 'none',
      practical_exam_visible_to_student: Boolean(params[37] ?? true),
      estimated_remaining_regular_units: Number(params[38] ?? 0),
      exam_countdown_buffer_days: Number(params[39] ?? 2),
      practical_exam_has_time: Boolean(params[40] ?? false),
      practical_exam_duration_min: Number(params[41] ?? 90),
      exam_auto_adjust_weekly_target: Boolean(params[42] ?? false),
      practical_exam_failed_at: (params[43] as string | null) ?? null,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.users.push(row);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET email = $1, password_hash = $2, password_updated_at = CASE')) {
    const id = String(params[27]);
    const schoolId = String(params[28]);
    const u = memDb.users.find(
      (x) =>
        x.id === id &&
        (x.school_id === schoolId || x.instructor_id === schoolId) &&
        x.role === 'student',
    );
    if (!u) return { rows: [], rowCount: 0 };
    u.email = params[0] ? String(params[0]) : null;
    u.full_name = String(params[2]);
    u.license_class = params[11] as MemUser['license_class'];
    u.completed_overland_units = Number(params[14]);
    u.completed_highway_units = Number(params[15]);
    u.completed_night_units = Number(params[16]);
    u.completed_special_units = Number(params[17]);
    u.desired_lessons_per_week = Number(params[22]);
    u.lesson_duration_min = Number(params[23]);
    u.student_status = params[24] as MemUser['student_status'];
    u.is_active = Boolean(params[26]);
    u.practical_exam_date = (params[34] as Date | string | null) ?? null;
    u.practical_exam_status = params[35] as MemUser['practical_exam_status'];
    u.practical_exam_visible_to_student = Boolean(params[36]);
    u.estimated_remaining_regular_units = Number(params[37]);
    u.exam_countdown_buffer_days = Number(params[38]);
    u.practical_exam_has_time = Boolean(params[39]);
    u.practical_exam_duration_min = Number(params[40]);
    u.exam_auto_adjust_weekly_target = Boolean(params[41]);
    u.practical_exam_failed_at = (params[42] as string | null) ?? null;
    u.updated_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET completed_regular_units = GREATEST(0, completed_regular_units + $1)')) {
    const delta = Number(params[0]);
    const u = memDb.users.find((x) => x.id === String(params[1]) && x.role === 'student');
    if (u) {
      u.completed_regular_units = Math.max(0, u.completed_regular_units + delta);
      u.completed_lessons_count = u.completed_regular_units;
      if (sql.includes('estimated_remaining_regular_units')) {
        u.estimated_remaining_regular_units = Math.max(
          0,
          u.estimated_remaining_regular_units - delta,
        );
      }
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT v.*, def_inst.full_name AS default_instructor_name FROM vehicles v')) {
    return {
      rows: [
        {
          id: VEHICLE_MANUAL_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTRUCTOR_ID,
          default_instructor_id: INSTRUCTOR_ID,
          default_instructor_name: 'Ben Lehrer',
          code: 'SR-RP 10',
          label: 'Golf 8',
          vehicle_type: 'car_manual',
          transmission: 'manual',
          compatible_classes: ['B', 'B197'],
          home_location: '',
          home_branch_id: BRANCH_ID,
          used_privately: false,
          is_default_for_transmission: true,
          is_active: true,
          color: '#0f766e',
        },
      ],
      rowCount: 1,
    };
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

  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
    const scopeId = String(params[0]);
    const dates = new Set((params[1] as string[]) ?? []);
    const hits = memDb.rides.filter(
      (r) =>
        (r.school_id === scopeId || r.instructor_id === scopeId) &&
        dates.has(r.lesson_date) &&
        r.status !== 'cancelled',
    );
    return {
      rows: hits.map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const stu = memDb.users.find((u) => u.id === r.student_id);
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
          vehicle_code: 'SR-RP 10',
          vehicle_label: 'Golf 8',
          secondary_vehicle_code: null,
          secondary_vehicle_label: null,
        };
      }),
      rowCount: hits.length,
    };
  }

  if (sql.startsWith('SELECT id FROM planned_rides WHERE student_id = $1') && sql.includes("category = 'practical_exam'")) {
    const studentId = String(params[0]);
    const scopeId = String(params[1]);
    const fromDate = String(params[2]);
    const hits = memDb.rides.filter(
      (r) =>
        r.student_id === studentId &&
        (r.school_id === scopeId || r.instructor_id === scopeId) &&
        r.category === 'practical_exam' &&
        r.lesson_date >= fromDate &&
        r.status !== 'cancelled',
    );
    return { rows: hits.map((r) => ({ id: r.id })), rowCount: hits.length };
  }

  if (sql.startsWith('INSERT INTO planned_rides (')) {
    const id = randomUUID();
    const isPracticalExamLiteral = sql.includes("'practical_exam'");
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
      category: isPracticalExamLiteral ? 'practical_exam' : 'regular',
      lesson_topic: isPracticalExamLiteral ? String(params[23] ?? '') : null,
      internal_notes: null,
      lesson_date: String(params[isPracticalExamLiteral ? 8 : 9]),
      start_time: String(params[isPracticalExamLiteral ? 9 : 10]),
      end_time: String(params[isPracticalExamLiteral ? 10 : 11]),
      duration_min: Number(params[isPracticalExamLiteral ? 11 : 12]),
      pickup_type: String(params[isPracticalExamLiteral ? 12 : 13]),
      pickup_label: String(params[isPracticalExamLiteral ? 13 : 14]),
      pickup_address: String(params[isPracticalExamLiteral ? 14 : 15]),
      pickup_lat: (params[isPracticalExamLiteral ? 15 : 16] as number | null) ?? null,
      pickup_lng: (params[isPracticalExamLiteral ? 16 : 17] as number | null) ?? null,
      dropoff_type: String(params[isPracticalExamLiteral ? 17 : 18]),
      dropoff_label: String(params[isPracticalExamLiteral ? 18 : 19]),
      dropoff_address: String(params[isPracticalExamLiteral ? 19 : 20]),
      dropoff_lat: (params[isPracticalExamLiteral ? 20 : 21] as number | null) ?? null,
      dropoff_lng: (params[isPracticalExamLiteral ? 21 : 22] as number | null) ?? null,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: isPracticalExamLiteral ? 'locked' : 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: isPracticalExamLiteral ? String(params[22] ?? '') : null,
      source: 'manual',
      counted_units: 0,
      counted_category: null,
    };
    memDb.rides.push(row);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE planned_rides SET instructor_id = $1, branch_id = $2')) {
    const id = String(params[10]);
    const r = memDb.rides.find((x) => x.id === id);
    if (r) {
      r.instructor_id = String(params[0]);
      r.branch_id = params[1] ? String(params[1]) : null;
      r.vehicle_id = params[2] ? String(params[2]) : null;
      r.secondary_vehicle_id = params[3] ? String(params[3]) : null;
      r.transmission = params[4] as MemRide['transmission'];
      r.lesson_date = String(params[5]);
      r.start_time = String(params[6]);
      r.end_time = String(params[7]);
      r.duration_min = Number(params[8]);
      r.status = 'locked';
      r.lesson_topic = String(params[9]);
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('DELETE FROM planned_rides WHERE id = ANY($1::uuid[])')) {
    const ids = new Set((params[0] as string[]) ?? []);
    const before = memDb.rides.length;
    memDb.rides = memDb.rides.filter((r) => !ids.has(r.id));
    return { rows: [], rowCount: before - memDb.rides.length };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('FOR UPDATE')) {
    const id = String(params[0]);
    const instId = String(params[1]);
    const schoolId = String(params[2]);
    const r = memDb.rides.find(
      (x) => x.id === id && x.instructor_id === instId && x.school_id === schoolId,
    );
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET status = $1, ai_note = CASE WHEN $2::boolean')) {
    const id = String(params[3]);
    const r = memDb.rides.find((x) => x.id === id);
    if (r) {
      r.status = params[0] as MemRide['status'];
      if (params[1]) r.ai_note = (params[2] as string | null) ?? null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET counted_units = $1, counted_category = $2')) {
    const r = memDb.rides.find((x) => x.id === String(params[2]));
    if (r) {
      r.counted_units = Number(params[0]);
      r.counted_category = (params[1] as string | null) ?? null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.includes('FROM planned_rides pr')) {
    const scope = String(params[0]);
    const list = memDb.rides
      .filter((r) =>
        sql.includes('WHERE pr.student_id = $1')
          ? r.student_id === scope
          : sql.includes('WHERE (pr.school_id = $1')
            ? r.school_id === scope
            : r.instructor_id === scope,
      )
      .map((r) => ({ ...r, instructor_name: 'Ben Lehrer', created_by_user_name: 'Ben Lehrer' }));
    return { rows: list, rowCount: list.length };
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
    sql.startsWith('SELECT instructor_id, reason, label FROM blocked_periods') ||
    sql.startsWith('SELECT * FROM student_availabilities') ||
    sql.startsWith('SELECT student_id FROM instructor_student_favorites') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.startsWith('SELECT DISTINCT ON (student_id)') ||
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools') ||
    (sql.includes('FROM planned_rides r') && sql.includes('i.reminders_master_enabled')) ||
    sql.includes('FROM legal_documents') ||
    sql.includes('FROM user_consents') ||
    sql.startsWith('SELECT value_text, updated_at FROM system_settings') ||
    sql.startsWith('DELETE FROM student_invites') ||
    sql.startsWith('INSERT INTO student_invites') ||
    sql.startsWith('UPDATE users SET invite_delivery_status') ||
    sql.startsWith('INSERT INTO instructor_student_favorites') ||
    sql.startsWith('DELETE FROM instructor_student_favorites') ||
    sql.startsWith('DELETE FROM notification_jobs') ||
    sql.startsWith('DELETE FROM student_availabilities') ||
    sql.startsWith('INSERT INTO student_availabilities') ||
    sql.startsWith('INSERT INTO user_consents') ||
    sql.startsWith('INSERT INTO security_audit_logs') ||
    sql.startsWith('UPDATE refresh_tokens') ||
    sql.startsWith('UPDATE planned_rides SET pickup_lat =') ||
    sql.startsWith('UPDATE planned_rides SET dropoff_lat =') ||
    sql.startsWith('UPDATE notification_jobs') ||
    sql.startsWith('INSERT INTO notification_jobs') ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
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
    closePool: async () => undefined,
    runMigrations: async () => [],
    checkDatabaseHealth: async () => true,
  };
});

import { createApp } from '../app.js';
import { createAnonymizationSession, findLeakedStudentPii } from '../services/anonymizer.js';
import { signJwt } from '../services/crypto.js';
import { computeStudentExamCountdown } from '../services/examCountdown.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { setMailSenderForTest, type OutgoingEmailPayload } from '../services/mailer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import type { BranchDto, StudentDto, VehicleDto, WorkRulesDto } from '../types.js';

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

const VEHICLES: VehicleDto[] = [
  {
    id: VEHICLE_MANUAL_ID,
    instructorId: INSTRUCTOR_ID,
    code: 'SR-RP 10',
    label: 'Golf 8 (Schalter)',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197'],
    homeLocation: '',
    homeBranchId: BRANCH_ID,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
];

const WORK_RULES: WorkRulesDto = {
  instructorId: INSTRUCTOR_ID,
  activeDays: [1, 2, 3, 4, 5],
  daySchedules: {
    mon: { enabled: true, start: '08:00', end: '18:00' },
    tue: { enabled: true, start: '08:00', end: '18:00' },
    wed: { enabled: true, start: '08:00', end: '18:00' },
    thu: { enabled: true, start: '08:00', end: '18:00' },
    fri: { enabled: true, start: '08:00', end: '18:00' },
    sat: { enabled: false, start: '08:00', end: '14:00' },
    sun: { enabled: false, start: '08:00', end: '14:00' },
  },
  startTime: '08:00',
  endTime: '18:00',
  bufferMinutes: 10,
  vehicleSwitchBufferMinutes: 20,
  defaultLessonDurationMin: 45,
  federalState: 'BY',
  b197ManualFromLesson: 5,
  b197ManualLessonCount: 10,
  routingSettings: {
    enableExternalRouting: false,
    osrmBaseUrl: 'https://router.project-osrm.org',
    geocodingMode: 'address',
  },
};

function makeStudentDto(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: 'stu-a',
    instructorId: INSTRUCTOR_ID,
    email: 'clara@student.de',
    hasLogin: true,
    fullName: 'Clara Testschülerin',
    shortCode: 'CT',
    phone: null,
    homeStreet: 'Bahnhofstraße 5',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.882,
    homeLng: 12.576,
    defaultBranchId: BRANCH_ID,
    licenseClass: 'B197',
    completedLessonsCount: 10,
    completedRegularUnits: 10,
    completedOverlandUnits: 5,
    completedHighwayUnits: 4,
    completedNightUnits: 3,
    completedSpecialUnits: 0,
    b197SwitchAtLesson: null,
    vehicleOverrideId: null,
    secondaryVehicleOverrideId: null,
    transmissionOverride: null,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    notes: null,
    isActive: true,
    availabilities: [
      {
        id: 'av-mon',
        studentId: 'stu-a',
        dayOfWeek: 1,
        specificDate: null,
        startTime: '08:00',
        endTime: '16:00',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
      {
        id: 'av-wed',
        studentId: 'stu-a',
        dayOfWeek: 3,
        specificDate: null,
        startTime: '08:00',
        endTime: '16:00',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
    ],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: VEHICLE_MANUAL_ID,
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'Golf 8 (Schalter)',
      reason: 'Klasse B197',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    practicalExamDate: '2026-03-22',
    practicalExamTime: '09:00',
    practicalExamHasTime: true,
    practicalExamDurationMin: 90,
    practicalExamStatus: 'scheduled',
    practicalExamVisibleToStudent: true,
    estimatedRemainingRegularUnits: 8,
    examCountdownBufferDays: 2,
    examAutoAdjustWeeklyTarget: true,
    practicalExamFailedAt: null,
    ...overrides,
  };
}

function addDaysUtc(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

describe('Practical Exam Countdown, Pace Calculation, Bottleneck Alerts & Calendar Block (v2.0.12)', () => {
  const sentEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    sentEmails.length = 0;
    setMailSenderForTest((payload) => {
      sentEmails.push(payload);
    });
    memDb.rides = [];
    memDb.users = [
      {
        id: INSTRUCTOR_ID,
        school_id: SCHOOL_ID,
        email: 'ben@fahrschule.de',
        password_hash: 'hash',
        role: 'instructor',
        full_name: 'Ben Lehrer',
        short_code: 'BL',
        phone: null,
        instructor_id: null,
        primary_instructor_id: null,
        home_street: 'Stadtgraben 1',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.881,
        home_lng: 12.573,
        default_branch_id: BRANCH_ID,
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
        desired_lessons_per_week: 0,
        lesson_duration_min: 45,
        student_status: 'active',
        notes: null,
        is_active: true,
        email_verified: true,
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
        estimated_remaining_regular_units: 0,
        exam_countdown_buffer_days: 2,
        practical_exam_has_time: false,
        practical_exam_duration_min: 90,
        exam_auto_adjust_weekly_target: false,
        practical_exam_failed_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ];
  });

  afterEach(() => {
    setMailSenderForTest(null);
  });

  it('AC1: calculates 3.0 Std./Wo. for 21d countdown, 2d buffer, 8 remaining units and subtracts blocked days & active rides', () => {
    const stu = makeStudentDto({ availabilities: [] });
    const base = computeStudentExamCountdown({
      student: stu,
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(base).not.toBeNull();
    expect(base!.daysUntilExam).toBe(21);
    expect(base!.totalRemainingUnits).toBe(8);
    expect(base!.requiredUnitsPerWeek).toBe(3);

    const withHolidayBlock = computeStudentExamCountdown({
      student: stu,
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [
        {
          id: 'blk-1',
          instructorId: INSTRUCTOR_ID,
          startDate: '2026-03-09',
          endDate: '2026-03-15',
          reason: 'vacation',
          label: 'Urlaub',
        },
      ],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(withHolidayBlock!.requiredUnitsPerWeek).toBeGreaterThan(3);

    const withFutureRides = computeStudentExamCountdown({
      student: stu,
      schoolLessons: [
        {
          id: 'r-regular',
          instructorId: INSTRUCTOR_ID,
          studentId: 'stu-a',
          branchId: BRANCH_ID,
          vehicleId: VEHICLE_MANUAL_ID,
          secondaryVehicleId: null,
          transmission: 'manual',
          vehicleCode: 'SR-RP 10',
          vehicleLabel: 'Golf 8',
          secondaryVehicleCode: null,
          secondaryVehicleLabel: null,
          category: 'regular',
          date: '2026-03-04',
          startTime: '10:00',
          endTime: '11:30',
          durationMin: 90,
          pickupType: 'home',
          pickupLabel: 'Wohnort',
          pickupAddress: 'Bahnhofstraße 5',
          pickupLat: 48.882,
          pickupLng: 12.576,
          dropoffType: 'home',
          dropoffLabel: 'Wohnort',
          dropoffAddress: 'Bahnhofstraße 5',
          dropoffLat: 48.882,
          dropoffLng: 12.576,
          estimatedDeadheadMin: 0,
          estimatedDeadheadKm: 0,
          status: 'confirmed',
          aiNote: null,
          source: 'manual',
        },
        {
          id: 'r-exam',
          instructorId: INSTRUCTOR_ID,
          studentId: 'stu-a',
          branchId: BRANCH_ID,
          vehicleId: VEHICLE_MANUAL_ID,
          secondaryVehicleId: null,
          transmission: 'manual',
          vehicleCode: 'SR-RP 10',
          vehicleLabel: 'Golf 8',
          secondaryVehicleCode: null,
          secondaryVehicleLabel: null,
          category: 'practical_exam',
          date: '2026-03-22',
          startTime: '09:00',
          endTime: '10:30',
          durationMin: 90,
          pickupType: 'branch',
          pickupLabel: 'Hauptfiliale',
          pickupAddress: 'Stadtgraben 1',
          pickupLat: 48.881,
          pickupLng: 12.573,
          dropoffType: 'branch',
          dropoffLabel: 'Hauptfiliale',
          dropoffAddress: 'Stadtgraben 1',
          dropoffLat: 48.881,
          dropoffLng: 12.573,
          estimatedDeadheadMin: 0,
          estimatedDeadheadKm: 0,
          status: 'locked',
          aiNote: null,
          source: 'manual',
        },
      ],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(withFutureRides!.futurePlannedUnits).toBe(2);
    expect(withFutureRides!.totalRemainingUnits).toBe(6);
    expect(withFutureRides!.examCalendarRideId).toBe('r-exam');
  });

  it('AC2: detects critical_bottleneck, tight, and seasonal May/June sunset night-drive warnings', () => {
    const tight = computeStudentExamCountdown({
      student: makeStudentDto({ desiredLessonsPerWeek: 2, estimatedRemainingRegularUnits: 8 }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(tight!.paceExceedsDesired).toBe(true);
    expect(tight!.readinessStatus).toBe('tight');

    const seasonalNight = computeStudentExamCountdown({
      student: makeStudentDto({
        completedNightUnits: 0,
        estimatedRemainingRegularUnits: 0,
        practicalExamDate: '2026-06-25',
      }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-06-01',
    });
    expect(seasonalNight!.openNightUnits).toBe(3);
    expect(seasonalNight!.possibleNightEveningsUntilExam).toBe(0);
    expect(seasonalNight!.nightDriveWarning).toBeTruthy();
    expect(seasonalNight!.readinessStatus).toBe('critical_bottleneck');
  });

  it('AC3: injects non-PII exam fields in promptBuilder without leaking PII and prioritizes urgent exam candidates fairly in localOptimizer', () => {
    const examCd = computeStudentExamCountdown({
      student: makeStudentDto({ id: 'stu-urgent', fullName: 'Clara Testschülerin' }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    })!;

    const urgentStudent = makeStudentDto({
      id: 'stu-urgent',
      fullName: 'Clara Testschülerin',
      desiredLessonsPerWeek: 1,
      examAutoAdjustWeeklyTarget: true,
      examCountdown: examCd,
    });
    const regularStudent = makeStudentDto({
      id: 'stu-normal',
      fullName: 'Jonas Normal',
      shortCode: 'JN',
      email: 'jonas@student.de',
      desiredLessonsPerWeek: 2,
      practicalExamDate: null,
      practicalExamTime: null,
      practicalExamStatus: 'none',
      examAutoAdjustWeeklyTarget: false,
      examCountdown: null,
      availabilities: [
        {
          id: 'av-jn-tue',
          studentId: 'stu-normal',
          dayOfWeek: 2,
          specificDate: null,
          startTime: '08:00',
          endTime: '16:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
        {
          id: 'av-jn-thu',
          studentId: 'stu-normal',
          dayOfWeek: 4,
          specificDate: null,
          startTime: '08:00',
          endTime: '16:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });

    const built = buildSchedulingPrompts({
      instructorProfile: {
        fullName: 'Ben Lehrer',
        homeStreet: 'Stadtgraben 1',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.881,
        homeLng: 12.573,
      },
      rangeStart: '2099-07-06',
      rangeEnd: '2099-07-10',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [urgentStudent, regularStudent],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
    });

    expect(built.userPrompt).toContain('"days_until_exam": 21');
    expect(built.userPrompt).toContain('"required_units_per_week": 3');
    expect(built.userPrompt).toContain('"total_remaining_units": 8');
    expect(built.userPrompt).toContain('"exam_readiness_status": "tight"');
    expect(built.userPrompt).toContain('"effective_weekly_target": 3');
    expect(
      findLeakedStudentPii(
        `${built.systemPrompt}\n${built.userPrompt}`,
        [urgentStudent, regularStudent],
        BRANCHES,
        VEHICLES,
        {
          fullName: 'Ben Lehrer',
          homeStreet: 'Stadtgraben 1',
          homePostalCode: '94315',
          homeCity: 'Straubing',
          homeLat: 48.881,
          homeLng: 12.573,
        },
      ),
    ).toEqual([]);

    // Constrained common availability day so urgency determines allocation while breadth still includes regularStudent on Tue
    const urgentConstrained = makeStudentDto({
      ...urgentStudent,
      availabilities: [
        {
          id: 'av-u-mon',
          studentId: 'stu-urgent',
          dayOfWeek: 1,
          specificDate: null,
          startTime: '08:00',
          endTime: '12:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });
    const optSession = createAnonymizationSession({
      instructorProfile: {
        fullName: 'Ben Lehrer',
        homeStreet: 'Stadtgraben 1',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.881,
        homeLng: 12.573,
      },
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [regularStudent, urgentConstrained],
      lockedLessons: [],
      workRules: WORK_RULES,
      rangeStart: '2099-07-06',
      rangeEnd: '2099-07-10',
    });
    const plan = generateLocalHeuristicPlan({
      rangeStart: '2099-07-06',
      rangeEnd: '2099-07-10',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [regularStudent, urgentConstrained],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      session: optSession,
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
    });
    const urgentUnits = plan.lessons
      .filter((l) => l.studentId === 'stu-urgent')
      .reduce((s, l) => s + l.unitsCount, 0);
    const normalUnits = plan.lessons
      .filter((l) => l.studentId === 'stu-normal')
      .reduce((s, l) => s + l.unitsCount, 0);
    expect(urgentUnits).toBeGreaterThanOrEqual(3);
    expect(normalUnits).toBeGreaterThanOrEqual(1);
  });

  it('AC4 & AC5: creates/blocks practical_exam rides (409 on conflict), skips exam counters, decrements remaining regular units, respects portal visibility & sends availability email', async () => {
    const app = await createApp();
    const instToken = signJwt(
      { sub: INSTRUCTOR_ID, role: 'instructor', instructorId: INSTRUCTOR_ID, schoolId: SCHOOL_ID },
      3600,
    );
    const examDate = addDaysUtc(new Date().toISOString().slice(0, 10), 21);

    // 1. Create student WITH exam & syncExamCalendarBlock = true
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        fullName: 'Clara Testschülerin',
        email: 'clara@student.de',
        homeStreet: 'Bahnhofstraße 5',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.882,
        homeLng: 12.576,
        licenseClass: 'B197',
        desiredLessonsPerWeek: 2,
        estimatedRemainingRegularUnits: 8,
        examCountdownBufferDays: 2,
        practicalExamStatus: 'scheduled',
        practicalExamDate: examDate,
        practicalExamTime: '09:00',
        practicalExamDurationMin: 90,
        practicalExamVisibleToStudent: true,
        syncExamCalendarBlock: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.json();
    const clara = createdBody.students.find((s: StudentDto) => s.fullName === 'Clara Testschülerin');
    expect(clara).toBeDefined();
    expect(clara.examCountdown?.daysUntilExam).toBeGreaterThanOrEqual(20);
    expect(clara.examCountdown?.examCalendarRideId).toBeTruthy();

    const examRide = memDb.rides.find((r) => r.id === clara.examCountdown.examCalendarRideId)!;
    expect(examRide.category).toBe('practical_exam');
    expect(examRide.status).toBe('locked');

    // 2. Completing practical_exam must NOT increment completed_regular_units or decrement estimated_remaining_regular_units
    const completeExamRes = await app.inject({
      method: 'PATCH',
      url: `/api/instructor/lessons/${examRide.id}/status`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: { status: 'completed' },
    });
    expect(completeExamRes.statusCode).toBe(200);
    const claraRowAfterExam = memDb.users.find((u) => u.id === clara.id)!;
    expect(claraRowAfterExam.completed_regular_units).toBe(0);
    expect(claraRowAfterExam.estimated_remaining_regular_units).toBe(8);

    // 3. Completing a regular ride MUST increment completed_regular_units AND decrement estimated_remaining_regular_units
    const regRideId = randomUUID();
    memDb.rides.push({
      id: regRideId,
      school_id: SCHOOL_ID,
      instructor_id: INSTRUCTOR_ID,
      created_by_user_id: INSTRUCTOR_ID,
      student_id: clara.id,
      branch_id: BRANCH_ID,
      vehicle_id: VEHICLE_MANUAL_ID,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Übungsfahrt',
      internal_notes: null,
      lesson_date: addDaysUtc(new Date().toISOString().slice(0, 10), 2),
      start_time: '14:00',
      end_time: '15:30',
      duration_min: 90,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Bahnhofstraße 5',
      pickup_lat: 48.882,
      pickup_lng: 12.576,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Bahnhofstraße 5',
      dropoff_lat: 48.882,
      dropoff_lng: 12.576,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: null,
      source: 'manual',
      counted_units: 0,
      counted_category: null,
    });
    const completeRegRes = await app.inject({
      method: 'PATCH',
      url: `/api/instructor/lessons/${regRideId}/status`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: { status: 'completed' },
    });
    expect(completeRegRes.statusCode).toBe(200);
    expect(claraRowAfterExam.completed_regular_units).toBe(2);
    expect(claraRowAfterExam.estimated_remaining_regular_units).toBe(6);

    // 4. Overlap check: another student trying to book exam block at same date/time returns 409
    const conflictCreateRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        fullName: 'Jonas Normal',
        email: 'jonas@student.de',
        homeStreet: 'Marktplatz 2',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.882,
        homeLng: 12.576,
        licenseClass: 'B',
        practicalExamStatus: 'scheduled',
        practicalExamDate: examDate,
        practicalExamTime: '09:30',
        practicalExamDurationMin: 90,
        syncExamCalendarBlock: true,
      },
    });
    expect(conflictCreateRes.statusCode).toBe(409);

    // 5. AC5: request-availability sends email with exam details; 400 when student has no email
    const emailReqRes = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${clara.id}/request-availability`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: { customMessage: 'Bitte bis Freitag melden.' },
    });
    expect(emailReqRes.statusCode).toBe(200);
    expect(emailReqRes.json().sentTo).toBe('clara@student.de');
    expect(sentEmails.some((m) => m.to === 'clara@student.de' && m.subject.includes('Zeitfenster'))).toBe(true);

    const noMailStudentRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        fullName: 'Ohne Mail Schüler',
        email: null,
        homeStreet: 'Dorfweg 1',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.882,
        homeLng: 12.576,
        licenseClass: 'B',
      },
    });
    expect(noMailStudentRes.statusCode).toBe(201);
    const noMailId = noMailStudentRes.json().students.find((s: StudentDto) => !s.email).id;
    const errMailReq = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${noMailId}/request-availability`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: {},
    });
    expect(errMailReq.statusCode).toBe(400);

    // 6. AC5: Student portal /api/student/me returns profile.examCountdown when visible, null when hidden
    const claraToken = signJwt({ sub: clara.id, role: 'student', schoolId: SCHOOL_ID }, 3600);
    const meVisible = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${claraToken}` },
    });
    expect(meVisible.statusCode).toBe(200);
    expect(meVisible.json().profile.examCountdown).toBeDefined();
    expect(meVisible.json().profile.examCountdown).not.toBeNull();
    expect(meVisible.json().profile.examCountdown.daysUntilExam).toBeGreaterThanOrEqual(20);
    expect(meVisible.json().profile.practicalExamStatus).toBe('scheduled');

    const hideRes = await app.inject({
      method: 'PUT',
      url: `/api/instructor/students/${clara.id}`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        fullName: 'Clara Testschülerin',
        email: 'clara@student.de',
        homeStreet: 'Bahnhofstraße 5',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.882,
        homeLng: 12.576,
        licenseClass: 'B197',
        practicalExamStatus: 'scheduled',
        practicalExamDate: examDate,
        practicalExamTime: '09:00',
        practicalExamVisibleToStudent: false,
      },
    });
    expect(hideRes.statusCode).toBe(200);

    const meHidden = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${claraToken}` },
    });
    expect(meHidden.statusCode).toBe(200);
    expect(meHidden.json().profile.examCountdown).toBeNull();
    expect(meHidden.json().profile.practicalExamStatus).toBe('none');

    // Removing the exam calendar block deletes locked practical_exam ride
    const removeBlockRes = await app.inject({
      method: 'PUT',
      url: `/api/instructor/students/${clara.id}`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        fullName: 'Clara Testschülerin',
        email: 'clara@student.de',
        homeStreet: 'Bahnhofstraße 5',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.882,
        homeLng: 12.576,
        licenseClass: 'B197',
        practicalExamStatus: 'failed',
        removeExamCalendarBlock: true,
      },
    });
    expect(removeBlockRes.statusCode).toBe(200);
    expect(memDb.rides.some((r) => r.id === examRide.id)).toBe(false);

    await app.close();
  });
});
