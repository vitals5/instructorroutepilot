import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface SchoolRow {
  id: string;
  name: string;
  address: string;
  dpa_accepted_at: Date | null;
  dpa_version: string | null;
  created_at: Date;
}

interface UserRow {
  id: string;
  school_id: string | null;
  email: string | null;
  password_hash: string | null;
  role: 'admin' | 'platform_admin' | 'school_admin' | 'instructor' | 'dispatcher' | 'student';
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
  transmission_override: 'manual' | 'automatic' | null;
  desired_lessons_per_week: number;
  lesson_duration_min: 45 | 90 | 135;
  student_status: 'active' | 'paused' | 'completed';
  notes: string | null;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  account_status: 'pending_activation' | 'active' | 'disabled';
  activated_at: Date | null;
  invite_delivery_status: 'not_sent' | 'sent' | 'failed';
  invite_delivery_error: string | null;
  invite_last_sent_at: Date | null;
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  reminder_offset_hours: number;
  notify_on_student_cancel: boolean;
  min_cancel_notice_hours: number;
  notify_student_on_lesson_created: boolean;
  created_at: Date;
}

interface BranchRow {
  id: string;
  school_id: string;
  instructor_id: string | null;
  name: string;
  street: string;
  postal_code: string;
  city: string;
  lat: number | null;
  lng: number | null;
  color: string;
  is_default_start: boolean;
  is_default_end: boolean;
  is_active: boolean;
}

interface VehicleRow {
  id: string;
  school_id: string;
  instructor_id: string | null;
  default_instructor_id: string | null;
  code: string;
  label: string;
  vehicle_type: 'car_manual' | 'car_automatic' | 'trailer' | 'motorcycle_a' | 'motorcycle_a2' | 'motorcycle_a1' | 'moped_am' | 'other';
  transmission: 'manual' | 'automatic' | 'none';
  compatible_classes: string[];
  home_location: string;
  home_branch_id: string | null;
  used_privately: boolean;
  is_default_for_transmission: boolean;
  is_active: boolean;
  color: string;
}

interface BlockedPeriodRow {
  id: string;
  school_id: string;
  instructor_id: string;
  start_date: string;
  end_date: string;
  reason: 'vacation' | 'sick' | 'holiday' | 'other';
  label: string;
}

interface RideRow {
  id: string;
  school_id: string;
  instructor_id: string;
  created_by_user_id: string | null;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: 'manual' | 'automatic' | 'mixed' | 'none';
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
  ai_note: string | null;
  source: 'manual' | 'ai';
}

interface StaffInviteRow {
  id: string;
  school_id: string;
  invited_by_user_id: string | null;
  email: string;
  full_name: string;
  role: 'school_admin' | 'instructor' | 'dispatcher';
  token_hash: string;
  token_encrypted: string | null;
  expires_at: Date;
  used_at: Date | null;
  accepted_user_id: string | null;
  created_at: Date;
}

interface FavoriteRow {
  instructor_id: string;
  student_id: string;
}

const memDb = {
  schools: [] as SchoolRow[],
  users: [] as UserRow[],
  branches: [] as BranchRow[],
  vehicles: [] as VehicleRow[],
  blockedPeriods: [] as BlockedPeriodRow[],
  rides: [] as RideRow[],
  staffInvites: [] as StaffInviteRow[],
  favorites: [] as FavoriteRow[],
  workRules: new Map<string, Record<string, unknown>>(),
};

const capturedAiPlanCalls: Array<Record<string, unknown>> = [];

function normalizeSql(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function runMockQuery(
  sqlRaw: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = normalizeSql(sqlRaw);

  if (
    sql === 'SELECT 1' ||
    sql === 'BEGIN' ||
    sql === 'COMMIT' ||
    sql === 'ROLLBACK' ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (
    sql.includes('FROM smtp_settings WHERE id = 1') ||
    sql.startsWith('SELECT value_text, updated_at FROM system_settings') ||
    sql.startsWith('SELECT key, value_text, value_encrypted FROM system_settings') ||
    sql.startsWith('SELECT doc_type, version, content_markdown, updated_at FROM legal_documents') ||
    sql.startsWith('SELECT * FROM student_availabilities') ||
    sql.startsWith('SELECT DISTINCT ON (student_id) student_id, token_encrypted, expires_at FROM student_invites')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (
    sql.startsWith('SELECT COUNT(*)::text AS count FROM ai_planning_logs') ||
    sql.startsWith('SELECT COALESCE(SUM(COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0)), 0)::text AS tokens FROM ai_planning_logs')
  ) {
    return { rows: [{ count: '0', tokens: '0' }], rowCount: 1 };
  }

  if (
    sql.startsWith('INSERT INTO security_audit_logs') ||
    sql.startsWith('INSERT INTO user_consents') ||
    sql.startsWith('INSERT INTO refresh_tokens') ||
    sql.startsWith('UPDATE refresh_tokens') ||
    sql.startsWith('INSERT INTO email_verifications') ||
    sql.startsWith('INSERT INTO work_rules') ||
    sql.startsWith('INSERT INTO instructor_work_rules')
  ) {
    if (sql.startsWith('INSERT INTO refresh_tokens')) {
      return { rows: [{ id: randomUUID() }], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  }

  // Driving schools
  if (sql.startsWith('INSERT INTO driving_schools')) {
    const row: SchoolRow = {
      id: randomUUID(),
      name: String(params[0] ?? 'Fahrschule'),
      address: '',
      dpa_accepted_at: params[1] ? new Date(String(params[1])) : new Date(),
      dpa_version: params[2] ? String(params[2]) : '1.0',
      created_at: new Date(),
    };
    memDb.schools.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools WHERE id = $1') ||
    sql.startsWith('SELECT name FROM driving_schools WHERE id = $1')
  ) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE driving_schools SET name = $1, address = $2')) {
    const s = memDb.schools.find((x) => x.id === String(params[2]));
    if (s) {
      s.name = String(params[0]);
      s.address = String(params[1]);
    }
    return { rows: [], rowCount: s ? 1 : 0 };
  }

  // Auth & Users lookups
  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (!u) return { rows: [], rowCount: 0 };
    const s = memDb.schools.find((sc) => sc.id === u.school_id);
    return { rows: [{ ...u, school_name: s?.name ?? null }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, school_id, role, is_active FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ school_id: u.school_id }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT id FROM users WHERE school_id = $1 AND role IN') &&
    sql.includes('LIMIT 1')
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
    sql.startsWith("SELECT id FROM users WHERE id = $1 AND school_id = $2 AND role IN ('school_admin', 'instructor')")
  ) {
    const inst = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        u.school_id === String(params[1]) &&
        (u.role === 'school_admin' || u.role === 'instructor') &&
        u.is_active,
    );
    return { rows: inst ? [{ id: inst.id }] : [], rowCount: inst ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1')) {
    const email = String(params[0]).toLowerCase();
    const excludeId = params[1] ? String(params[1]) : null;
    const hit = memDb.users.find((u) => u.email?.toLowerCase() === email && u.id !== excludeId);
    return { rows: hit ? [{ id: hit.id }] : [], rowCount: hit ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, email, full_name, role, is_active') && sql.includes('staff_invites')) {
    return { rows: [], rowCount: 0 };
  }

  if (
    sql.startsWith("SELECT id, email, full_name, role, is_active, COALESCE(email_verified, TRUE) AS email_verified, created_at FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor', 'dispatcher')")
  ) {
    const staff = memDb.users.filter(
      (u) =>
        u.school_id === String(params[0]) &&
        ['school_admin', 'instructor', 'dispatcher'].includes(u.role),
    );
    return { rows: staff.map((u) => ({ ...u })), rowCount: staff.length };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1')
  ) {
    const insts = memDb.users.filter(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'school_admin' || u.role === 'instructor'),
    );
    return { rows: insts.map((u) => ({ ...u })), rowCount: insts.length };
  }

  if (
    sql.startsWith('SELECT id, role, is_active FROM users WHERE id = $1 AND school_id = $2')
  ) {
    const target = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        u.school_id === String(params[1]) &&
        ['school_admin', 'instructor', 'dispatcher'].includes(u.role),
    );
    return { rows: target ? [{ ...target }] : [], rowCount: target ? 1 : 0 };
  }

  if (sql.startsWith("SELECT COUNT(*)::text AS count FROM users WHERE school_id = $1 AND role = 'school_admin'")) {
    const count = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && u.role === 'school_admin' && u.is_active,
    ).length;
    return { rows: [{ count: String(count) }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, full_name, email, role, school_id, home_street')) {
    const inst = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        (u.role === 'instructor' || u.role === 'school_admin'),
    );
    return { rows: inst ? [{ ...inst }] : [], rowCount: inst ? 1 : 0 };
  }

  if (sql.startsWith('SELECT u.*, prim.full_name AS primary_instructor_name FROM users u')) {
    const schoolId = String(params[0]);
    const students = memDb.users
      .filter((u) => u.school_id === schoolId && u.role === 'student')
      .map((u) => {
        const prim = memDb.users.find(
          (p) => p.id === (u.primary_instructor_id ?? u.instructor_id),
        );
        return { ...u, primary_instructor_name: prim?.full_name ?? null };
      });
    return { rows: students, rowCount: students.length };
  }

  if (
    sql.includes('FROM users') &&
    sql.includes('id = ANY(') &&
    sql.includes("role = 'student'")
  ) {
    const ids = (params[0] as string[]) ?? [];
    const schoolOrInstId = params[1] ? String(params[1]) : null;
    const rows = memDb.users
      .filter(
        (u) =>
          ids.includes(u.id) &&
          u.role === 'student' &&
          (!schoolOrInstId || u.school_id === schoolOrInstId || u.instructor_id === schoolOrInstId),
      )
      .map((u) => ({ id: u.id }));
    return { rows, rowCount: rows.length };
  }

  if (
    sql.includes('FROM users') &&
    sql.includes("role = 'student'") &&
    sql.includes('id = $1')
  ) {
    const stuId = String(params[0]);
    const schoolOrInstId = params[1] ? String(params[1]) : null;
    const stu = memDb.users.find(
      (u) =>
        u.id === stuId &&
        u.role === 'student' &&
        (!schoolOrInstId || u.school_id === schoolOrInstId || u.instructor_id === schoolOrInstId),
    );
    return { rows: stu ? [{ ...stu }] : [], rowCount: stu ? 1 : 0 };
  }

  if (sql.startsWith('INSERT INTO users (')) {
    const id = randomUUID();
    if (sql.includes("'student'")) {
      const stu: UserRow = {
        id,
        school_id: String(params[6]),
        email: params[0] ? String(params[0]) : null,
        password_hash: params[1] ? String(params[1]) : null,
        role: 'student',
        full_name: String(params[3]),
        short_code: params[4] ? String(params[4]) : null,
        phone: params[5] ? String(params[5]) : null,
        instructor_id: String(params[7]),
        primary_instructor_id: params[8] ? String(params[8]) : null,
        home_street: String(params[9] ?? ''),
        home_postal_code: String(params[10] ?? ''),
        home_city: String(params[11] ?? ''),
        home_lat: (params[12] as number | null) ?? null,
        home_lng: (params[13] as number | null) ?? null,
        default_branch_id: (params[14] as string | null) ?? null,
        license_class: (params[15] as UserRow['license_class']) ?? 'B',
        completed_lessons_count: Number(params[16] ?? 0),
        completed_regular_units: Number(params[17] ?? 0),
        completed_overland_units: Number(params[18] ?? 0),
        completed_highway_units: Number(params[19] ?? 0),
        completed_night_units: Number(params[20] ?? 0),
        completed_special_units: Number(params[21] ?? 0),
        b197_switch_at_lesson: (params[22] as number | null) ?? null,
        vehicle_override_id: (params[23] as string | null) ?? null,
        secondary_vehicle_override_id: (params[24] as string | null) ?? null,
        transmission_override: (params[25] as UserRow['transmission_override']) ?? null,
        desired_lessons_per_week: Number(params[26] ?? 2),
        lesson_duration_min: (Number(params[27] ?? 45) as 45 | 90 | 135),
        student_status: (params[28] as UserRow['student_status']) ?? 'active',
        notes: (params[29] as string | null) ?? null,
        is_active: Boolean(params[30] ?? true),
        email_verified: true,
        admin_approved: true,
        account_status: (params[31] as UserRow['account_status']) ?? 'pending_activation',
        activated_at: (params[32] as Date | null) ?? null,
        invite_delivery_status: (params[33] as UserRow['invite_delivery_status']) ?? 'not_sent',
        invite_delivery_error: null,
        invite_last_sent_at: null,
        reminder_emails_enabled: Boolean(params[34] ?? true),
        reminders_master_enabled: true,
        reminder_offset_hours: 12,
        notify_on_student_cancel: true,
        min_cancel_notice_hours: 24,
        notify_student_on_lesson_created: false,
        created_at: new Date(),
      };
      memDb.users.push(stu);
      return { rows: [{ id }], rowCount: 1 };
    }

    // Staff invite activation user insert
    const staff: UserRow = {
      id,
      email: String(params[0]),
      password_hash: String(params[1]),
      role: params[2] as UserRow['role'],
      full_name: String(params[3]),
      school_id: String(params[4]),
      short_code: null,
      phone: null,
      instructor_id: null,
      primary_instructor_id: null,
      home_street: '',
      home_postal_code: '',
      home_city: '',
      home_lat: null,
      home_lng: null,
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
      created_at: new Date(),
    };
    memDb.users.push(staff);
    return { rows: [{ ...staff }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET primary_instructor_id = NULL')) {
    const schoolId = String(params[0]);
    const instId = String(params[1]);
    for (const u of memDb.users) {
      if (u.school_id === schoolId && u.primary_instructor_id === instId) {
        u.primary_instructor_id = null;
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM users WHERE id = $1 AND school_id = $2')) {
    const before = memDb.users.length;
    memDb.users = memDb.users.filter(
      (u) => !(u.id === String(params[0]) && u.school_id === String(params[1])),
    );
    return { rows: [], rowCount: before - memDb.users.length };
  }

  if (sql.startsWith('UPDATE users SET completed_')) {
    const delta = Number(params[0] ?? 0);
    const studentId = String(params[1]);
    const stu = memDb.users.find((u) => u.id === studentId && u.role === 'student');
    if (stu) {
      if (sql.includes('completed_regular_units =')) {
        stu.completed_regular_units = Math.max(0, stu.completed_regular_units + delta);
        stu.completed_lessons_count = Math.max(0, stu.completed_lessons_count + delta);
      } else if (sql.includes('completed_overland_units =')) {
        stu.completed_overland_units = Math.max(0, stu.completed_overland_units + delta);
      } else if (sql.includes('completed_highway_units =')) {
        stu.completed_highway_units = Math.max(0, stu.completed_highway_units + delta);
      } else if (sql.includes('completed_night_units =')) {
        stu.completed_night_units = Math.max(0, stu.completed_night_units + delta);
      } else if (sql.includes('completed_special_units =')) {
        stu.completed_special_units = Math.max(0, stu.completed_special_units + delta);
      }
    }
    return { rows: [], rowCount: stu ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET') && sql.includes('role =') && sql.includes('WHERE id = $')) {
    return { rows: [], rowCount: 1 };
  }

  // Staff invites
  if (sql.startsWith('DELETE FROM staff_invites WHERE school_id = $1 AND LOWER(email) = $2')) {
    const sid = String(params[0]);
    const em = String(params[1]).toLowerCase();
    memDb.staffInvites = memDb.staffInvites.filter(
      (i) => !(i.school_id === sid && i.email.toLowerCase() === em && !i.used_at),
    );
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO staff_invites (')) {
    const row: StaffInviteRow = {
      id: randomUUID(),
      school_id: String(params[0]),
      invited_by_user_id: params[1] ? String(params[1]) : null,
      email: String(params[2]),
      full_name: String(params[3]),
      role: params[4] as StaffInviteRow['role'],
      token_hash: String(params[5]),
      token_encrypted: params[6] ? String(params[6]) : null,
      expires_at: new Date(String(params[7])),
      used_at: null,
      accepted_user_id: null,
      created_at: new Date(),
    };
    memDb.staffInvites.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (sql.includes('FROM staff_invites si') && sql.includes('WHERE si.token_hash = $1')) {
    const inv = memDb.staffInvites.find((i) => i.token_hash === String(params[0]));
    if (!inv) return { rows: [], rowCount: 0 };
    const school = memDb.schools.find((s) => s.id === inv.school_id);
    return {
      rows: [{ ...inv, school_name: school?.name ?? 'Fahrschule' }],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM staff_invites WHERE school_id = $1')) {
    const rows = memDb.staffInvites
      .filter((i) => i.school_id === String(params[0]) && !i.used_at && i.expires_at.getTime() > Date.now())
      .map((i) => ({ ...i }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE staff_invites SET used_at = NOW(), accepted_user_id = $1 WHERE id = $2')) {
    const inv = memDb.staffInvites.find((i) => i.id === String(params[1]));
    if (inv) {
      inv.used_at = new Date();
      inv.accepted_user_id = String(params[0]);
    }
    return { rows: [], rowCount: inv ? 1 : 0 };
  }

  // Favorites
  if (sql.startsWith('SELECT student_id FROM instructor_student_favorites WHERE instructor_id = $1')) {
    const rows = memDb.favorites
      .filter((f) => f.instructor_id === String(params[0]))
      .map((f) => ({ student_id: f.student_id }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM instructor_student_favorites WHERE instructor_id = ANY(')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = ids.map((instId) => ({
      instructor_id: instId,
      count: String(memDb.favorites.filter((f) => f.instructor_id === instId).length),
    }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO instructor_student_favorites')) {
    const instId = String(params[0]);
    if (sql.includes('UNNEST')) {
      const stuIds = (params[1] as string[]) ?? [];
      for (const stuId of stuIds) {
        if (!memDb.favorites.some((f) => f.instructor_id === instId && f.student_id === stuId)) {
          memDb.favorites.push({ instructor_id: instId, student_id: stuId });
        }
      }
      return { rows: [], rowCount: stuIds.length };
    }
    const stuId = String(params[1]);
    if (!memDb.favorites.some((f) => f.instructor_id === instId && f.student_id === stuId)) {
      memDb.favorites.push({ instructor_id: instId, student_id: stuId });
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM instructor_student_favorites WHERE instructor_id = $1')) {
    const instId = String(params[0]);
    if (sql.includes('ANY(')) {
      const stuIds = (params[1] as string[]) ?? [];
      memDb.favorites = memDb.favorites.filter(
        (f) => !(f.instructor_id === instId && stuIds.includes(f.student_id)),
      );
      return { rows: [], rowCount: stuIds.length };
    }
    memDb.favorites = memDb.favorites.filter(
      (f) => !(f.instructor_id === instId && f.student_id === String(params[1])),
    );
    return { rows: [], rowCount: 1 };
  }

  // Branches & Vehicles
  if (sql.startsWith('SELECT * FROM branches WHERE (school_id = $1 OR instructor_id = $1)')) {
    const rows = memDb.branches.filter((b) => b.school_id === String(params[0]));
    return { rows: rows.map((b) => ({ ...b })), rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE branches SET is_default_start = FALSE')) {
    for (const b of memDb.branches) {
      if (b.school_id === String(params[0])) b.is_default_start = false;
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO branches (')) {
    const row: BranchRow = {
      id: randomUUID(),
      school_id: String(params[0]),
      instructor_id: params[1] ? String(params[1]) : null,
      name: String(params[2]),
      street: String(params[3]),
      postal_code: String(params[4]),
      city: String(params[5]),
      lat: (params[6] as number | null) ?? null,
      lng: (params[7] as number | null) ?? null,
      color: String(params[8]),
      is_default_start: Boolean(params[9]),
      is_default_end: Boolean(params[10]),
      is_active: Boolean(params[11]),
    };
    memDb.branches.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT v.*, def_inst.full_name AS default_instructor_name FROM vehicles v')) {
    const rows = memDb.vehicles
      .filter((v) => v.school_id === String(params[0]))
      .map((v) => {
        const di = memDb.users.find((u) => u.id === v.default_instructor_id);
        return { ...v, default_instructor_name: di?.full_name ?? null };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE vehicles SET is_default_for_transmission = FALSE')) {
    for (const v of memDb.vehicles) {
      if (v.school_id === String(params[0]) && v.transmission === String(params[1])) {
        v.is_default_for_transmission = false;
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO vehicles (')) {
    const row: VehicleRow = {
      id: randomUUID(),
      school_id: String(params[0]),
      instructor_id: params[1] ? String(params[1]) : null,
      default_instructor_id: params[2] ? String(params[2]) : null,
      code: String(params[3]),
      label: String(params[4]),
      vehicle_type: params[5] as VehicleRow['vehicle_type'],
      transmission: params[6] as VehicleRow['transmission'],
      compatible_classes: (params[7] as string[]) ?? ['B'],
      home_location: String(params[8] ?? ''),
      home_branch_id: (params[9] as string | null) ?? null,
      used_privately: Boolean(params[10]),
      is_default_for_transmission: Boolean(params[11]),
      is_active: Boolean(params[12]),
      color: String(params[13]),
    };
    memDb.vehicles.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE vehicles SET default_instructor_id = NULL')) {
    for (const v of memDb.vehicles) {
      if (v.school_id === String(params[0]) && v.default_instructor_id === String(params[1])) {
        v.default_instructor_id = null;
      }
    }
    return { rows: [], rowCount: 1 };
  }

  // Blocked periods & Work rules
  if (sql.startsWith('SELECT * FROM work_rules WHERE instructor_id = $1')) {
    const wr = memDb.workRules.get(String(params[0]));
    return { rows: wr ? [wr] : [], rowCount: wr ? 1 : 0 };
  }

  if (sql.startsWith('SELECT * FROM blocked_periods WHERE instructor_id = $1')) {
    const rows = memDb.blockedPeriods.filter((b) => b.instructor_id === String(params[0]));
    return { rows: rows.map((b) => ({ ...b })), rowCount: rows.length };
  }

  if (sql.includes('FROM lesson_topic_templates')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT instructor_id, reason, label FROM blocked_periods')) {
    const ids = (params[0] as string[]) ?? [];
    const targetDate = String(params[1]);
    const rows = memDb.blockedPeriods
      .filter((b) => ids.includes(b.instructor_id) && b.start_date <= targetDate && b.end_date >= targetDate)
      .map((b) => ({ ...b }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO blocked_periods')) {
    const row: BlockedPeriodRow = {
      id: randomUUID(),
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      start_date: String(params[2]),
      end_date: String(params[3]),
      reason: params[4] as BlockedPeriodRow['reason'],
      label: String(params[5] ?? ''),
    };
    memDb.blockedPeriods.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  // Planned rides & conflict queries
  if (sql.includes('FROM planned_rides pr') && sql.includes('AND pr.instructor_id <> $2')) {
    const schoolId = String(params[0]);
    const targetInstId = String(params[1]);
    const weekStart = String(params[2]);
    const weekEnd = String(params[3]);
    const rows = memDb.rides
      .filter(
        (r) =>
          r.school_id === schoolId &&
          r.instructor_id !== targetInstId &&
          r.lesson_date >= weekStart &&
          r.lesson_date <= weekEnd &&
          !['cancelled', 'cancelled_by_student', 'no_show'].includes(r.status),
      )
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        return { ...r, instructor_name: inst?.full_name ?? null };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.instructor_id = $1')) {
    const rows = memDb.rides
      .filter((r) => r.instructor_id === String(params[0]))
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const creator = memDb.users.find((u) => u.id === r.created_by_user_id);
        return {
          ...r,
          instructor_name: inst?.full_name ?? null,
          created_by_user_name: creator?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE (pr.school_id = $1')) {
    const rows = memDb.rides
      .filter((r) => r.school_id === String(params[0]))
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const creator = memDb.users.find((u) => u.id === r.created_by_user_id);
        return {
          ...r,
          instructor_name: inst?.full_name ?? null,
          created_by_user_name: creator?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides r') && sql.includes('LEFT JOIN users inst ON inst.id = r.instructor_id')) {
    const schoolId = String(params[0]);
    const dates = (params[1] as string[]) ?? [];
    const rows = memDb.rides
      .filter(
        (r) =>
          r.school_id === schoolId &&
          dates.includes(r.lesson_date) &&
          !['cancelled', 'cancelled_by_student', 'no_show'].includes(r.status),
      )
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const stu = memDb.users.find((u) => u.id === r.student_id);
        const v = memDb.vehicles.find((vh) => vh.id === r.vehicle_id);
        const sv = memDb.vehicles.find((vh) => vh.id === r.secondary_vehicle_id);
        return {
          ...r,
          instructor_name: inst?.full_name ?? null,
          student_name: stu?.full_name ?? null,
          vehicle_code: v?.code ?? null,
          secondary_vehicle_code: sv?.code ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('AND lesson_date = $2::date')) {
    const schoolId = String(params[0]);
    const date = String(params[1]);
    const rows = memDb.rides
      .filter(
        (r) =>
          r.school_id === schoolId &&
          r.lesson_date === date &&
          !['cancelled', 'cancelled_by_student', 'no_show'].includes(r.status),
      )
      .map((r) => ({ ...r }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT DISTINCT student_id FROM planned_rides')) {
    const rows = memDb.rides
      .filter(
        (r) =>
          r.school_id === String(params[0]) &&
          r.instructor_id === String(params[1]) &&
          r.lesson_date >= String(params[2]) &&
          r.lesson_date <= String(params[3]),
      )
      .map((r) => ({ student_id: r.student_id }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO planned_rides (')) {
    const row: RideRow = {
      id: randomUUID(),
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      created_by_user_id: params[2] ? String(params[2]) : null,
      student_id: String(params[3]),
      branch_id: (params[4] as string | null) ?? null,
      vehicle_id: (params[5] as string | null) ?? null,
      secondary_vehicle_id: (params[6] as string | null) ?? null,
      transmission: params[7] as RideRow['transmission'],
      category: String(params[8]),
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
      estimated_deadhead_min: Number(params[23]),
      estimated_deadhead_km: Number(params[24]),
      counted_units: 0,
      counted_category: null,
      status: String(params[25]),
      ai_note: (params[26] as string | null) ?? null,
      source: (params[27] as 'manual' | 'ai') ?? 'manual',
    };
    memDb.rides.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT student_id, instructor_id, vehicle_id, secondary_vehicle_id')) {
    const r = memDb.rides.find(
      (x) =>
        x.id === String(params[0]) &&
        x.instructor_id === String(params[1]) &&
        x.school_id === String(params[2]),
    );
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET status = $1')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[3]) && x.instructor_id === String(params[4]),
    );
    if (r) r.status = String(params[0]);
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET counted_units = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[2]));
    if (r) {
      r.counted_units = Number(params[0]);
      r.counted_category = params[1] ? String(params[1]) : null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE school_id = $1')) {
    const count = memDb.vehicles.filter((v) => v.school_id === String(params[0])).length;
    return { rows: [{ count: String(count) }], rowCount: 1 };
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

vi.mock('../services/openrouter.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/openrouter.js')>();
  return {
    ...actual,
    generateAiSchedulePlan: async (params: Record<string, unknown>) => {
      capturedAiPlanCalls.push(params);
      return {
        summary: 'Test-KI-Planung',
        lessons: [],
        unscheduled: [],
        validationIssues: [],
        usedModel: 'test-model',
        usedFallback: false,
        anonymizedPreview: {
          systemPrompt: '',
          userPrompt: '',
          studentMappings: [],
          branchMappings: [],
          vehicleMappings: [],
        },
        planningOptions: params.planningOptions,
        routingSource: 'heuristic',
      };
    },
  };
});

import { createApp } from '../app.js';
import { findLeakedStudentPii } from '../services/anonymizer.js';
import { hashPassword, signJwt } from '../services/crypto.js';
import { setMailSenderForTest, type OutgoingEmailPayload } from '../services/mailer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import { resetAllRateLimitStoresForTest } from '../services/rateLimit.js';
import { validateSchedulePlan } from '../services/validator.js';
import type {
  BranchDto,
  ExternalStudentBusySlot,
  ExternalVehicleBusySlot,
  InstructorProfileDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

function makeUser(overrides: Partial<UserRow> & { id: string; role: UserRow['role']; full_name: string }): UserRow {
  return {
    school_id: null,
    email: null,
    password_hash: null,
    short_code: null,
    phone: '+49 170 111',
    instructor_id: null,
    primary_instructor_id: null,
    home_street: 'Theresienplatz 1',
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
    created_at: new Date(),
    ...overrides,
  };
}

describe('Multi-Instructor Driving School Tenancy, Fleet Sharing, Favorites & Dispatcher (v2.0.0)', () => {
  const sentEmails: OutgoingEmailPayload[] = [];
  let schoolAId: string;
  let schoolBId: string;
  let adminAId: string;
  let instA2Id: string;
  let dispAId: string;
  let adminBId: string;
  let vehManualId: string;
  let vehTrailerId: string;
  let vehBId: string;
  let stuA1Id: string;
  let stuA2Id: string;
  let stuB1Id: string;
  let branchA1Id: string;

  beforeEach(async () => {
    memDb.schools = [];
    memDb.users = [];
    memDb.branches = [];
    memDb.vehicles = [];
    memDb.blockedPeriods = [];
    memDb.rides = [];
    memDb.staffInvites = [];
    memDb.favorites = [];
    memDb.workRules.clear();
    capturedAiPlanCalls.length = 0;
    sentEmails.length = 0;
    resetAllRateLimitStoresForTest();

    setMailSenderForTest(async (p) => {
      sentEmails.push(p);
    });

    schoolAId = randomUUID();
    schoolBId = randomUUID();
    adminAId = randomUUID();
    instA2Id = randomUUID();
    dispAId = randomUUID();
    adminBId = randomUUID();
    vehManualId = randomUUID();
    vehTrailerId = randomUUID();
    vehBId = randomUUID();
    stuA1Id = randomUUID();
    stuA2Id = randomUUID();
    stuB1Id = randomUUID();
    branchA1Id = randomUUID();

    memDb.schools.push(
      {
        id: schoolAId,
        name: 'Fahrschule Alpha GmbH',
        address: 'Stadtgraben 10, 94315 Straubing',
        dpa_accepted_at: new Date(),
        dpa_version: '1.0',
        created_at: new Date(),
      },
      {
        id: schoolBId,
        name: 'Fahrschule Beta',
        address: 'Donaupassage 1, 94032 Passau',
        dpa_accepted_at: new Date(),
        dpa_version: '1.0',
        created_at: new Date(),
      },
    );

    const pwHash = await hashPassword('PasswortStark!2026');
    memDb.users.push(
      makeUser({
        id: adminAId,
        school_id: schoolAId,
        role: 'school_admin',
        full_name: 'Anna Leitung',
        email: 'anna@alpha.de',
        password_hash: pwHash,
      }),
      makeUser({
        id: instA2Id,
        school_id: schoolAId,
        role: 'instructor',
        full_name: 'Ben Kollege',
        email: 'ben@alpha.de',
        password_hash: pwHash,
      }),
      makeUser({
        id: dispAId,
        school_id: schoolAId,
        role: 'dispatcher',
        full_name: 'Clara Zuteilung',
        email: 'clara@alpha.de',
        password_hash: pwHash,
      }),
      makeUser({
        id: adminBId,
        school_id: schoolBId,
        role: 'school_admin',
        full_name: 'Boris Fremd',
        email: 'boris@beta.de',
        password_hash: pwHash,
      }),
      makeUser({
        id: stuA1Id,
        school_id: schoolAId,
        role: 'student',
        full_name: 'Max Alpha',
        instructor_id: adminAId,
        primary_instructor_id: adminAId,
        license_class: 'B',
      }),
      makeUser({
        id: stuA2Id,
        school_id: schoolAId,
        role: 'student',
        full_name: 'Mia Kollegin',
        instructor_id: instA2Id,
        primary_instructor_id: instA2Id,
        license_class: 'B',
      }),
      makeUser({
        id: stuB1Id,
        school_id: schoolBId,
        role: 'student',
        full_name: 'Tobias Beta',
        instructor_id: adminBId,
        primary_instructor_id: adminBId,
        license_class: 'B',
      }),
    );

    memDb.favorites.push(
      { instructor_id: adminAId, student_id: stuA1Id },
      { instructor_id: instA2Id, student_id: stuA2Id },
    );

    memDb.branches.push({
      id: branchA1Id,
      school_id: schoolAId,
      instructor_id: adminAId,
      name: 'Zentrale Alpha',
      street: 'Stadtgraben 10',
      postal_code: '94315',
      city: 'Straubing',
      lat: 48.882,
      lng: 12.574,
      color: '#0f766e',
      is_default_start: true,
      is_default_end: true,
      is_active: true,
    });

    memDb.vehicles.push(
      {
        id: vehManualId,
        school_id: schoolAId,
        instructor_id: adminAId,
        default_instructor_id: adminAId,
        code: 'SR-A1',
        label: 'VW Golf Schalter',
        vehicle_type: 'car_manual',
        transmission: 'manual',
        compatible_classes: ['B', 'B197'],
        home_location: 'Straubing',
        home_branch_id: branchA1Id,
        used_privately: false,
        is_default_for_transmission: true,
        is_active: true,
        color: '#0f766e',
      },
      {
        id: vehTrailerId,
        school_id: schoolAId,
        instructor_id: adminAId,
        default_instructor_id: null,
        code: 'SR-AN1',
        label: 'Anhänger B96',
        vehicle_type: 'trailer',
        transmission: 'none',
        compatible_classes: ['BE'],
        home_location: 'Straubing',
        home_branch_id: branchA1Id,
        used_privately: false,
        is_default_for_transmission: false,
        is_active: true,
        color: '#2563eb',
      },
      {
        id: vehBId,
        school_id: schoolBId,
        instructor_id: adminBId,
        default_instructor_id: adminBId,
        code: 'PA-B1',
        label: 'BMW Beta',
        vehicle_type: 'car_manual',
        transmission: 'manual',
        compatible_classes: ['B'],
        home_location: 'Passau',
        home_branch_id: null,
        used_privately: false,
        is_default_for_transmission: true,
        is_active: true,
        color: '#dc2626',
      },
    );
  });

  afterEach(() => {
    setMailSenderForTest(null);
    vi.restoreAllMocks();
  });

  const tokenFor = (u: { id: string; role: UserRow['role']; schoolId: string | null }) =>
    signJwt({ sub: u.id, role: u.role, instructorId: null, schoolId: u.schoolId });

  it('AK1: enforces strict tenant isolation between driving school A and school B', async () => {
    const app = await createApp();
    const tokenB = tokenFor({ id: adminBId, role: 'school_admin', schoolId: schoolBId });

    // School B cannot impersonate School A instructor via X-Target-Instructor-Id
    const crossSwitch = await app.inject({
      method: 'GET',
      url: '/api/instructor/workspace',
      headers: {
        authorization: `Bearer ${tokenB}`,
        'x-target-instructor-id': adminAId,
      },
    });
    expect(crossSwitch.statusCode).toBe(403);

    // School B cannot schedule a lesson for a student of School A
    const crossLesson = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${tokenB}` },
      payload: {
        studentId: stuA1Id,
        date: '2099-06-15',
        startTime: '09:00',
        endTime: '10:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect([400, 403, 404]).toContain(crossLesson.statusCode);
    expect(memDb.rides).toHaveLength(0);

    // School B workspace sees only School B resources
    const wsB = await app.inject({
      method: 'GET',
      url: '/api/instructor/workspace',
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(wsB.statusCode).toBe(200);
    expect(wsB.json().students.map((s: StudentDto) => s.id)).toEqual([stuB1Id]);
    expect(wsB.json().vehicles.map((v: VehicleDto) => v.id)).toEqual([vehBId]);

    await app.close();
  });

  it('AK2: shares school fleet across instructors, blocks double-bookings (409) on primary & secondary vehicles, and anonymizes vehicle_busy_slots without PII', async () => {
    const app = await createApp();
    const tokA1 = tokenFor({ id: adminAId, role: 'school_admin', schoolId: schoolAId });
    const tokA2 = tokenFor({ id: instA2Id, role: 'instructor', schoolId: schoolAId });

    // A1 books SR-A1 (primary) + SR-AN1 (secondary) at 10:00–11:30
    const res1 = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${tokA1}` },
      payload: {
        studentId: stuA1Id,
        vehicleId: vehManualId,
        secondaryVehicleId: vehTrailerId,
        date: '2099-06-20',
        startTime: '10:00',
        endTime: '11:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(res1.statusCode).toBe(201);

    // A2 attempts overlapping booking on primary vehicle SR-A1 -> 409 VEHICLE_CONFLICT
    const conflictPrimary = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${tokA2}` },
      payload: {
        studentId: stuA2Id,
        vehicleId: vehManualId,
        date: '2099-06-20',
        startTime: '11:00',
        endTime: '12:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(conflictPrimary.statusCode).toBe(409);
    expect(conflictPrimary.json().code).toBe('VEHICLE_CONFLICT');

    // A2 attempts overlapping booking using trailer SR-AN1 as secondaryVehicleId -> 409 VEHICLE_CONFLICT
    const conflictSecondary = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${tokA2}` },
      payload: {
        studentId: stuA2Id,
        secondaryVehicleId: vehTrailerId,
        date: '2099-06-20',
        startTime: '09:30',
        endTime: '10:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(conflictSecondary.statusCode).toBe(409);
    expect(conflictSecondary.json().code).toBe('VEHICLE_CONFLICT');

    // Non-overlapping booking at 12:00–13:30 succeeds
    const nonOverlap = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${tokA2}` },
      payload: {
        studentId: stuA2Id,
        vehicleId: vehManualId,
        date: '2099-06-20',
        startTime: '12:00',
        endTime: '13:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(nonOverlap.statusCode).toBe(201);

    // Anonymizer + Validator verification for shared fleet busy slots & handover deadhead
    const workRules: WorkRulesDto = {
      instructorId: instA2Id,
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
      vehicleSwitchBufferMinutes: 15,
      defaultLessonDurationMin: 90,
      federalState: 'BY',
      b197ManualFromLesson: 5,
      b197ManualLessonCount: 10,
      routingSettings: {
        enableExternalRouting: false,
        osrmBaseUrl: '',
        geocodingMode: 'postal_only',
      },
    };
    const branches: BranchDto[] = [
      {
        id: branchA1Id,
        instructorId: adminAId,
        name: 'Zentrale Alpha',
        street: 'Stadtgraben 10',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.882,
        lng: 12.574,
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      },
    ];
    const vehicles: VehicleDto[] = [
      {
        id: vehManualId,
        instructorId: adminAId,
        defaultInstructorId: adminAId,
        code: 'SR-A1',
        label: 'VW Golf Schalter',
        vehicleType: 'car_manual',
        transmission: 'manual',
        compatibleClasses: ['B'],
        homeLocation: 'Straubing',
        homeBranchId: branchA1Id,
        usedPrivately: false,
        isDefaultForTransmission: true,
        isActive: true,
        color: '#0f766e',
      },
    ];
    const students: StudentDto[] = [
      {
        id: stuA2Id,
        instructorId: instA2Id,
        primaryInstructorId: instA2Id,
        fullName: 'Mia Kollegin',
        shortCode: 'MK',
        homeStreet: 'Regensburger Straße 12',
        homePostalCode: '93047',
        homeCity: 'Regensburg',
        homeLat: 49.013,
        homeLng: 12.101,
        defaultBranchId: null,
        licenseClass: 'B',
        completedLessonsCount: 0,
        b197SwitchAtLesson: null,
        vehicleOverrideId: null,
        secondaryVehicleOverrideId: null,
        transmissionOverride: null,
        desiredLessonsPerWeek: 2,
        lessonDurationMin: 90,
        studentStatus: 'active',
        notes: null,
        isActive: true,
        availabilities: [],
        nextLessonVehicle: {
          transmission: 'manual',
          vehicleId: vehManualId,
          vehicleCode: 'SR-A1',
          vehicleLabel: 'VW Golf Schalter',
          reason: 'Standardfahrzeug',
        },
        requiredSpecialUnits: { overland: 5, highway: 4, night: 3 },
      },
    ];
    const profile: InstructorProfileDto = {
      id: instA2Id,
      fullName: 'Ben Kollege',
      email: 'ben@alpha.de',
      homeStreet: 'Stadtgraben 10',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.882,
      homeLng: 12.574,
    };

    const externalVehicleBusySlots: ExternalVehicleBusySlot[] = [
      {
        rideId: randomUUID(),
        schoolId: schoolAId,
        instructorId: adminAId,
        instructorName: 'Anna Leitung',
        vehicleId: vehManualId,
        secondaryVehicleId: null,
        date: '2099-06-22',
        startTime: '10:00',
        endTime: '11:30',
        pickupBranchId: branchA1Id,
        pickupLat: 48.882,
        pickupLng: 12.574,
        pickupPostalCode: '94315',
        dropoffBranchId: branchA1Id,
        dropoffLat: 48.882,
        dropoffLng: 12.574,
        dropoffPostalCode: '94315',
        lastKnownLocationLabel: 'Zentrale Alpha (94315 Straubing)',
      },
    ];

    const prompts = buildSchedulingPrompts({
      rangeStart: '2099-06-22',
      rangeEnd: '2099-06-22',
      instructorProfile: profile,
      branches,
      vehicles,
      students,
      selectedStudentIds: [stuA2Id],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      externalVehicleBusySlots,
    });
    expect(prompts.userPrompt).not.toContain('Max Alpha');
    expect(prompts.userPrompt).not.toContain('Ben Kollege');
    expect(prompts.userPrompt).not.toContain('Regensburger Straße');
    expect(findLeakedStudentPii(prompts.userPrompt, students, branches)).toEqual([]);
    expect(prompts.userPrompt).toContain('vehicle_busy_slots');
    expect(prompts.userPrompt).toContain('SR-A1');

    const baseProposed: PlannedRideDto = {
      id: randomUUID(),
      instructorId: instA2Id,
      studentId: stuA2Id,
      branchId: null,
      vehicleId: vehManualId,
      secondaryVehicleId: null,
      transmission: 'manual',
      vehicleCode: 'SR-A1',
      vehicleLabel: 'VW Golf Schalter',
      category: 'regular',
      date: '2099-06-22',
      startTime: '11:00',
      endTime: '12:30',
      durationMin: 90,
      pickupType: 'home',
      pickupLabel: '93047 Regensburg',
      pickupAddress: '93047 Regensburg',
      pickupLat: 49.013,
      pickupLng: 12.101,
      dropoffType: 'home',
      dropoffLabel: '93047 Regensburg',
      dropoffAddress: '93047 Regensburg',
      dropoffLat: 49.013,
      dropoffLng: 12.101,
      estimatedDeadheadMin: 0,
      estimatedDeadheadKm: 0,
      status: 'draft',
      aiNote: null,
      source: 'ai',
    };

    // 1) Overlapping proposed lesson triggers SHARED_VEHICLE_CONFLICT
    const overlapIssues = validateSchedulePlan([baseProposed], [], {
      rangeStart: '2099-06-22',
      rangeEnd: '2099-06-22',
      students,
      branches,
      vehicles,
      workRules,
      blockedPeriods: [],
      externalVehicleBusySlots,
    });
    expect(overlapIssues.some((i) => i.code === 'SHARED_VEHICLE_CONFLICT')).toBe(true);

    // 2) Non-overlapping 10 min later at far city Regensburg triggers VEHICLE_HANDOVER_CONFLICT
    const handoverIssues = validateSchedulePlan(
      [
        {
          ...baseProposed,
          id: randomUUID(),
          startTime: '11:40',
          endTime: '13:10',
        },
      ],
      [],
      {
        rangeStart: '2099-06-22',
        rangeEnd: '2099-06-22',
        students,
        branches,
        vehicles,
        workRules,
        blockedPeriods: [],
        externalVehicleBusySlots,
      },
    );
    expect(handoverIssues.some((i) => i.code === 'VEHICLE_HANDOVER_CONFLICT')).toBe(true);

    await app.close();
  });

  it('AK3: shares student pool with centralized counters and prevents cross-instructor student double-bookings (409 & AI validator)', async () => {
    const app = await createApp();
    const tokA1 = tokenFor({ id: adminAId, role: 'school_admin', schoolId: schoolAId });
    const tokA2 = tokenFor({ id: instA2Id, role: 'instructor', schoolId: schoolAId });

    // A1 books stuA1 on 2099-07-05 09:00–10:30
    const res1 = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${tokA1}` },
      payload: {
        studentId: stuA1Id,
        vehicleId: vehManualId,
        date: '2099-07-05',
        startTime: '09:00',
        endTime: '10:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(res1.statusCode).toBe(201);

    // Colleague A2 tries to book same student stuA1 at overlapping 09:45–11:15 -> 409 STUDENT_CONFLICT
    const resConflict = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${tokA2}` },
      payload: {
        studentId: stuA1Id,
        date: '2099-07-05',
        startTime: '09:45',
        endTime: '11:15',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(resConflict.statusCode).toBe(409);
    expect(resConflict.json().code).toBe('STUDENT_CONFLICT');

    // Colleague A2 completes a 90-min substitute ride (2 units) for stuA1 at 13:00–14:30 -> counter increases centrally!
    const resSubCompleted = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${tokA2}` },
      payload: {
        studentId: stuA1Id,
        date: '2099-07-05',
        startTime: '13:00',
        endTime: '14:30',
        status: 'completed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(resSubCompleted.statusCode).toBe(201);
    const stuAfter = resSubCompleted.json().students.find((s: StudentDto) => s.id === stuA1Id);
    expect(stuAfter.completedLessonsCount).toBe(2);

    // AI Validator detects EXTERNAL_STUDENT_CONFLICT
    const externalStudentBusySlots: ExternalStudentBusySlot[] = [
      {
        rideId: randomUUID(),
        schoolId: schoolAId,
        instructorId: adminAId,
        instructorName: 'Anna Leitung',
        studentId: stuA1Id,
        date: '2099-07-05',
        startTime: '09:00',
        endTime: '10:30',
        durationMin: 90,
        unitsCount: 2,
        category: 'regular',
      },
    ];
    const issues = validateSchedulePlan(
      [
        {
          id: randomUUID(),
          instructorId: instA2Id,
          studentId: stuA1Id,
          branchId: null,
          vehicleId: vehManualId,
          secondaryVehicleId: null,
          transmission: 'manual',
          vehicleCode: 'SR-A1',
          vehicleLabel: 'VW Golf Schalter',
          category: 'regular',
          date: '2099-07-05',
          startTime: '09:30',
          endTime: '11:00',
          durationMin: 90,
          pickupType: 'home',
          pickupLabel: 'Straubing',
          pickupAddress: 'Straubing',
          pickupLat: 48.881,
          pickupLng: 12.573,
          dropoffType: 'home',
          dropoffLabel: 'Straubing',
          dropoffAddress: 'Straubing',
          dropoffLat: 48.881,
          dropoffLng: 12.573,
          estimatedDeadheadMin: 0,
          estimatedDeadheadKm: 0,
          status: 'draft',
          aiNote: null,
          source: 'ai',
        },
      ],
      [],
      {
        rangeStart: '2099-07-05',
        rangeEnd: '2099-07-05',
        students: [
          {
            id: stuA1Id,
            instructorId: adminAId,
            primaryInstructorId: adminAId,
            fullName: 'Max Alpha',
            shortCode: 'MA',
            homeStreet: 'Theresienplatz 1',
            homePostalCode: '94315',
            homeCity: 'Straubing',
            homeLat: 48.881,
            homeLng: 12.573,
            defaultBranchId: null,
            licenseClass: 'B',
            completedLessonsCount: 2,
            b197SwitchAtLesson: null,
            vehicleOverrideId: null,
            secondaryVehicleOverrideId: null,
            transmissionOverride: null,
            desiredLessonsPerWeek: 2,
            lessonDurationMin: 90,
            studentStatus: 'active',
            notes: null,
            isActive: true,
            availabilities: [],
            nextLessonVehicle: {
              transmission: 'manual',
              vehicleId: vehManualId,
              vehicleCode: 'SR-A1',
              vehicleLabel: 'VW Golf Schalter',
              reason: 'Standardfahrzeug',
            },
            requiredSpecialUnits: { overland: 5, highway: 4, night: 3 },
          },
        ],
        branches: [],
        vehicles: [
          {
            id: vehManualId,
            instructorId: adminAId,
            code: 'SR-A1',
            label: 'VW Golf Schalter',
            vehicleType: 'car_manual',
            transmission: 'manual',
            compatibleClasses: ['B'],
            homeLocation: 'Straubing',
            homeBranchId: branchA1Id,
            usedPrivately: false,
            isDefaultForTransmission: true,
            isActive: true,
            color: '#0f766e',
          },
        ],
        workRules: {
          instructorId: instA2Id,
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
          vehicleSwitchBufferMinutes: 15,
          defaultLessonDurationMin: 90,
          federalState: 'BY',
          b197ManualFromLesson: 5,
          b197ManualLessonCount: 10,
          routingSettings: { enableExternalRouting: false, osrmBaseUrl: '', geocodingMode: 'postal_only' },
        },
        blockedPeriods: [],
        externalStudentBusySlots,
      },
    );
    expect(issues.some((i) => i.code === 'EXTERNAL_STUDENT_CONFLICT')).toBe(true);

    await app.close();
  });

  it('AK4: manages N:M personal favorites and applies 0-selected->favorites vs >=1 manual selection rule in AI planner', async () => {
    const app = await createApp();
    const tokA1 = tokenFor({ id: adminAId, role: 'school_admin', schoolId: schoolAId });
    const tokA2 = tokenFor({ id: instA2Id, role: 'instructor', schoolId: schoolAId });

    // Initially A1 has favorite=[stuA1], A2 has favorite=[stuA2]
    // 1) 0 manual selection on POST /api/instructor/ai/plan -> plans ONLY A1's favorites ([stuA1Id])
    const autoPlanA1 = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan',
      headers: { authorization: `Bearer ${tokA1}` },
      payload: {
        rangeStart: '2099-08-03',
        rangeEnd: '2099-08-07',
        selectedStudentIds: [],
      },
    });
    expect(autoPlanA1.statusCode).toBe(200);
    expect(capturedAiPlanCalls[0].selectedStudentIds).toEqual([stuA1Id]);

    // 2) >= 1 manual selection (e.g. colleague's student stuA2Id) -> plans exact selection ([stuA2Id])
    const manualPlanA1 = await app.inject({
      method: 'POST',
      url: '/api/plan/generate',
      headers: { authorization: `Bearer ${tokA1}` },
      payload: {
        rangeStart: '2099-08-03',
        rangeEnd: '2099-08-07',
        selectedStudentIds: [stuA2Id],
      },
    });
    expect(manualPlanA1.statusCode).toBe(200);
    expect(capturedAiPlanCalls[1].selectedStudentIds).toEqual([stuA2Id]);

    // 3) Toggle favorites independently for A2 without affecting A1
    const addFavA2 = await app.inject({
      method: 'PUT',
      url: `/api/instructor/favorites/${stuA1Id}`,
      headers: { authorization: `Bearer ${tokA2}` },
      payload: { isFavorite: true },
    });
    expect(addFavA2.statusCode).toBe(200);
    expect(addFavA2.json().favoriteStudentIds.sort()).toEqual([stuA1Id, stuA2Id].sort());

    const autoPlanA2 = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan',
      headers: { authorization: `Bearer ${tokA2}` },
      payload: {
        rangeStart: '2099-08-03',
        rangeEnd: '2099-08-07',
      },
    });
    expect(autoPlanA2.statusCode).toBe(200);
    expect((capturedAiPlanCalls[2].selectedStudentIds as string[]).sort()).toEqual(
      [stuA1Id, stuA2Id].sort(),
    );

    // Bulk remove favorites for A2
    const bulkClearA2 = await app.inject({
      method: 'POST',
      url: '/api/instructor/favorites/bulk',
      headers: { authorization: `Bearer ${tokA2}` },
      payload: { studentIds: [stuA1Id, stuA2Id], isFavorite: false },
    });
    expect(bulkClearA2.statusCode).toBe(200);
    expect(bulkClearA2.json().favoriteStudentIds).toEqual([]);

    await app.close();
  });

  it('AK5: enforces school_admin/instructor/dispatcher RBAC, invites & activates staff, audits createdByUserId, and supports absence handoff assistant', async () => {
    const app = await createApp();
    const tokAdmin = tokenFor({ id: adminAId, role: 'school_admin', schoolId: schoolAId });
    const tokInst = tokenFor({ id: instA2Id, role: 'instructor', schoolId: schoolAId });
    const tokDisp = tokenFor({ id: dispAId, role: 'dispatcher', schoolId: schoolAId });

    // Non-school_admin roles blocked from /api/school & branches/vehicles CRUD
    expect(
      (await app.inject({ method: 'GET', url: '/api/school', headers: { authorization: `Bearer ${tokInst}` } }))
        .statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: '/api/school', headers: { authorization: `Bearer ${tokDisp}` } }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/instructor/branches',
          headers: { authorization: `Bearer ${tokDisp}` },
          payload: { name: 'F', street: 'X', postalCode: '94315', city: 'Straubing', color: '#000', isDefaultStart: false, isDefaultEnd: false, isActive: true },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/instructor/vehicles',
          headers: { authorization: `Bearer ${tokInst}` },
          payload: { code: 'X', label: 'X', vehicleType: 'car_manual', transmission: 'manual', compatibleClasses: ['B'], color: '#000' },
        })
      ).statusCode,
    ).toBe(403);

    // school_admin updates school name and invites a new dispatcher
    const updSchool = await app.inject({
      method: 'PUT',
      url: '/api/school',
      headers: { authorization: `Bearer ${tokAdmin}` },
      payload: { name: 'Fahrschule Alpha AG', address: 'Stadtgraben 10, Straubing' },
    });
    expect(updSchool.statusCode).toBe(200);
    expect(updSchool.json().school.name).toBe('Fahrschule Alpha AG');

    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/school/invites',
      headers: { authorization: `Bearer ${tokAdmin}` },
      payload: {
        email: 'neu-buero@alpha.de',
        fullName: 'Lisa Empfang',
        role: 'dispatcher',
        sendEmail: false,
      },
    });
    expect(inviteRes.statusCode).toBe(201);
    const inviteToken = inviteRes.json().inviteToken as string;

    const inspectInvite = await app.inject({
      method: 'GET',
      url: `/api/auth/staff-invite/${encodeURIComponent(inviteToken)}`,
    });
    expect(inspectInvite.statusCode).toBe(200);
    expect(inspectInvite.json()).toMatchObject({
      valid: true,
      role: 'dispatcher',
      schoolName: 'Fahrschule Alpha AG',
    });

    const activateInvite = await app.inject({
      method: 'POST',
      url: '/api/auth/activate-staff-invite',
      payload: {
        token: inviteToken,
        password: 'SehrSicherDispatcher!2026',
        acceptTermsAndPrivacy: true,
      },
    });
    expect(activateInvite.statusCode).toBe(200);
    const newDispToken = activateInvite.json().accessToken as string;
    expect(activateInvite.json().user.role).toBe('dispatcher');
    expect(activateInvite.json().user.schoolId).toBe(schoolAId);

    // Dispatcher switches target instructor to A2 via X-Target-Instructor-Id & creates a lesson -> createdByUserId recorded
    const dispCreateLesson = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: {
        authorization: `Bearer ${newDispToken}`,
        'x-target-instructor-id': instA2Id,
      },
      payload: {
        studentId: stuA1Id,
        vehicleId: vehManualId,
        date: '2099-09-10',
        startTime: '14:00',
        endTime: '15:30',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
        source: 'manual',
      },
    });
    expect(dispCreateLesson.statusCode).toBe(201);
    const createdRide = dispCreateLesson.json().lessons.find(
      (l: { date: string }) => l.date === '2099-09-10',
    );
    expect(createdRide.instructorId).toBe(instA2Id);
    expect(createdRide.createdByUserId).toBe(activateInvite.json().user.id);
    expect(createdRide.createdByUserName).toBe('Lisa Empfang');

    // Sick absence + Handover Assistant suggestions & apply
    const addSick = await app.inject({
      method: 'POST',
      url: '/api/instructor/blocked-periods',
      headers: { authorization: `Bearer ${tokAdmin}` },
      payload: {
        startDate: '2099-10-01',
        endDate: '2099-10-05',
        reason: 'sick',
        label: 'Krankheitsvertretung',
      },
    });
    expect(addSick.statusCode).toBe(201);

    const suggestions = await app.inject({
      method: 'GET',
      url: `/api/instructor/handoff-suggestions?startDate=2099-10-01&endDate=2099-10-05&substituteInstructorId=${instA2Id}`,
      headers: { authorization: `Bearer ${tokAdmin}` },
    });
    expect(suggestions.statusCode).toBe(200);
    expect(suggestions.json().affectedStudents.some((s: { id: string }) => s.id === stuA1Id)).toBe(true);

    const applyHandoff = await app.inject({
      method: 'POST',
      url: '/api/instructor/handoff-apply',
      headers: { authorization: `Bearer ${tokAdmin}` },
      payload: {
        substituteInstructorId: instA2Id,
        studentIds: [stuA1Id],
      },
    });
    expect(applyHandoff.statusCode).toBe(200);
    expect(
      memDb.favorites.some((f) => f.instructor_id === instA2Id && f.student_id === stuA1Id),
    ).toBe(true);

    await app.close();
  });
});
