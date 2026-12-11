import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-b197-progress-test!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-b197-progress-test!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemSchool {
  id: string;
  name: string;
  address: string;
  avg_unit_revenue_eur: number | null;
  b197_exam_guard_mode: 'warn_only' | 'warn_confirm' | 'strict_block';
  b197_required_manual_minutes: number;
}

interface MemUser {
  id: string;
  school_id: string;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  email: string | null;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code: string | null;
  license_class: 'B' | 'B197' | 'BE';
  lesson_duration_min: number;
  desired_lessons_per_week: number;
  completed_lessons_count: number;
  completed_regular_units: number;
  completed_overland_units: number;
  completed_highway_units: number;
  completed_night_units: number;
  completed_special_units: number;
  estimated_remaining_regular_units: number;
  b197_switch_at_lesson: number | null;
  b197_certificate_issued_at: Date | null;
  b197_certificate_issued_by_user_id: string | null;
  b197_certificate_number: string | null;
  vehicle_override_id: string | null;
  secondary_vehicle_override_id: string | null;
  transmission_override: 'manual' | 'automatic' | null;
  student_status: 'active' | 'paused' | 'completed';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id: string | null;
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
  transmission_used: 'manual' | 'automatic' | 'mixed' | 'none' | null;
  manual_minutes: number | null;
  is_b197_test_drive: boolean;
  b197_test_drive_duration_min: number | null;
  b197_test_drive_urban_rural_confirmed: boolean;
  b197_test_drive_passed: boolean;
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
  status: string;
  billing_sync_status: string;
  billing_synced_at: Date | null;
  billing_synced_by_user_id: string | null;
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  counted_units: number;
  counted_category: string | null;
  filled_cancelled_ride_id: string | null;
  signature_status: 'unsigned' | 'signed_in_car' | 'confirmed_via_portal';
  student_signature_data: string | null;
  signed_at: Date | null;
  signed_by_ip_hash: string | null;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INST_ID = '22222222-2222-4222-8222-222222222222';
const STU_B197_ID = '55555555-5555-4555-8555-555555555555';
const BRANCH_ID = '77777777-7777-4777-8777-777777777777';
const VEH_MANUAL_ID = '88888888-8888-4888-8888-888888888888';

const VALID_SVG_SIG = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 150"><path d="M12 75 Q60 30 120 75"/></svg>',
  'utf8',
).toString('base64')}`;

const memDb = {
  school: null as unknown as MemSchool,
  users: [] as MemUser[],
  rides: [] as MemRide[],
  auditLogs: [] as Array<{ eventType: string; details: Record<string, unknown> }>,
};

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (
    sql === 'SELECT 1' ||
    sql === 'BEGIN' ||
    sql === 'COMMIT' ||
    sql === 'ROLLBACK' ||
    sql.startsWith('SAVEPOINT ') ||
    sql.startsWith('RELEASE SAVEPOINT ') ||
    sql.startsWith('ROLLBACK TO SAVEPOINT ') ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditLogs.push({
      eventType: String(params[0]),
      details: JSON.parse(String(params[4] ?? '{}')) as Record<string, unknown>,
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: memDb.school.name }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ school_id: u.school_id }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.includes("FROM users WHERE id = $1 AND role IN ('school_admin', 'instructor')") ||
    sql.includes("FROM users WHERE id = $1 AND role IN ('instructor', 'school_admin')") ||
    sql.includes("FROM users WHERE id = $1 AND role = 'instructor'") ||
    (sql.includes("role IN ('school_admin', 'instructor')") &&
      sql.includes('reminders_master_enabled'))
  ) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        (x.role === 'school_admin' || x.role === 'instructor'),
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1') ||
    sql.startsWith('SELECT id, full_name FROM users WHERE school_id = $1')
  ) {
    const rows = memDb.users.filter(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'school_admin' || u.role === 'instructor'),
    );
    return { rows: rows.map((u) => ({ ...u })), rowCount: rows.length };
  }

  if (
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools WHERE id = $1')
  ) {
    return {
      rows: [
        {
          id: memDb.school.id,
          name: memDb.school.name,
          address: memDb.school.address,
          dpa_accepted_at: null,
          dpa_version: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('enforce_fahrlg_limit') && sql.includes('FROM driving_schools')) {
    return {
      rows: [
        {
          enforce_fahrlg_limit: true,
          max_daily_practical_minutes: 495,
          fahrlg_enforcement_mode: 'warn_only',
          count_practical_exams_in_495_limit: true,
          mandatory_break_after_minutes: 360,
          mandatory_break_duration_minutes: 30,
          mandatory_break_long_after_minutes: 540,
          mandatory_break_long_duration_minutes: 45,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql === 'SELECT avg_unit_revenue_eur FROM driving_schools WHERE id = $1') {
    return {
      rows: [{ avg_unit_revenue_eur: memDb.school.avg_unit_revenue_eur }],
      rowCount: 1,
    };
  }

  if (sql.includes('b197_exam_guard_mode') && sql.includes('FROM driving_schools')) {
    return {
      rows: [
        {
          b197_exam_guard_mode: memDb.school.b197_exam_guard_mode,
          b197_required_manual_minutes: memDb.school.b197_required_manual_minutes,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('b197_required_manual_minutes') && sql.includes('FROM driving_schools')) {
    return {
      rows: [
        {
          b197_required_manual_minutes: memDb.school.b197_required_manual_minutes,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE driving_schools SET b197_exam_guard_mode = $1, b197_required_manual_minutes = $2')) {
    memDb.school.b197_exam_guard_mode = params[0] as MemSchool['b197_exam_guard_mode'];
    memDb.school.b197_required_manual_minutes = Number(params[1]);
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT * FROM work_rules')) {
    return {
      rows: [
        {
          instructor_id: String(params[0]),
          active_days: [1, 2, 3, 4, 5],
          day_schedules: null,
          start_time: '08:00',
          end_time: '18:00',
          buffer_minutes: 10,
          vehicle_switch_buffer_minutes: 15,
          default_lesson_duration_min: 45,
          enable_external_routing: false,
          osrm_base_url: '',
          geocoding_mode: 'address',
          b197_manual_from_lesson: 5,
          b197_manual_lesson_count: 10,
          ai_planning_options: null,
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
          instructor_id: INST_ID,
          name: 'Hauptfiliale',
          street: 'Bahnhofstr. 1',
          postal_code: '80335',
          city: 'München',
          lat: 48.14,
          lng: 11.56,
          color: '#0f766e',
          is_default_start: true,
          is_default_end: true,
          is_active: true,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT v.*, def_inst.full_name AS default_instructor_name FROM vehicles v')) {
    return {
      rows: [
        {
          id: VEH_MANUAL_ID,
          school_id: SCHOOL_ID,
          instructor_id: INST_ID,
          default_instructor_id: INST_ID,
          default_instructor_name: 'Max Fahrlehrer',
          code: 'M-SW 1',
          label: 'VW Golf Schalt',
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

  if (sql.startsWith('SELECT id, license_class, b197_certificate_issued_at')) {
    const stu = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        (u.school_id === String(params[1]) || u.instructor_id === String(params[1])) &&
        u.role === 'student',
    );
    return { rows: stu ? [{ ...stu }] : [], rowCount: stu ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET b197_certificate_issued_at =')) {
    const stu = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        (u.school_id === String(params[3]) || u.instructor_id === String(params[3])) &&
        u.role === 'student',
    );
    if (!stu) return { rows: [], rowCount: 0 };
    if (!stu.b197_certificate_issued_at) stu.b197_certificate_issued_at = new Date();
    if (!stu.b197_certificate_issued_by_user_id) {
      stu.b197_certificate_issued_by_user_id = String(params[1]);
    }
    if (!stu.b197_certificate_number) {
      stu.b197_certificate_number = String(params[2]);
    }
    return {
      rows: [
        {
          b197_certificate_issued_at: stu.b197_certificate_issued_at,
          b197_certificate_number: stu.b197_certificate_number,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('WHERE (u.school_id = $1') && sql.includes("u.role = 'student'")) {
    const list = memDb.users
      .filter((u) => u.school_id === String(params[0]) && u.role === 'student')
      .map((u) => ({ ...u, is_favorite: true }));
    return { rows: list, rowCount: list.length };
  }

  if (sql.includes('FROM users u') && sql.includes("WHERE u.id = $1 AND u.role = 'student'")) {
    const stu = memDb.users.find((u) => u.id === String(params[0]) && u.role === 'student');
    return { rows: stu ? [{ ...stu }] : [], rowCount: stu ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET completed_regular_units = GREATEST(0, completed_regular_units + $1)')) {
    const delta = Number(params[0]);
    const stu = memDb.users.find((x) => x.id === String(params[1]) && x.role === 'student');
    if (stu) {
      stu.completed_regular_units = Math.max(0, stu.completed_regular_units + delta);
      stu.completed_lessons_count = stu.completed_regular_units;
    }
    return { rows: [], rowCount: stu ? 1 : 0 };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('FOR UPDATE OF pr')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id);
    return {
      rows: [
        {
          ...r,
          student_lesson_duration_min: stu?.lesson_duration_min ?? 45,
          student_license_class: stu?.license_class ?? 'B197',
          default_unit_duration: 45,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith("UPDATE planned_rides SET status = 'completed'") && sql.includes("signature_status = 'signed_in_car'")) {
    const hasTopic = Boolean(params[0]);
    const cleanTopic = (params[1] as string | null) ?? null;
    const sigData = String(params[2]);
    const signedAt = new Date(String(params[3]));
    const rideId = String(params[4]);
    const r = memDb.rides.find((x) => x.id === rideId);
    if (r) {
      r.status = 'completed';
      if (hasTopic) r.lesson_topic = cleanTopic;
      r.signature_status = 'signed_in_car';
      r.student_signature_data = sigData;
      r.signed_at = signedAt;
      r.signed_by_ip_hash = null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET transmission_used = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[6]));
    if (r) {
      r.transmission_used = (params[0] as MemRide['transmission_used']) ?? null;
      r.manual_minutes = params[1] !== null && params[1] !== undefined ? Number(params[1]) : null;
      r.is_b197_test_drive = Boolean(params[2]);
      r.b197_test_drive_duration_min =
        params[3] !== null && params[3] !== undefined ? Number(params[3]) : null;
      r.b197_test_drive_urban_rural_confirmed = Boolean(params[4]);
      r.b197_test_drive_passed = Boolean(params[5]);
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

  if (sql.startsWith('INSERT INTO planned_rides')) {
    const id = randomUUID();
    const r: MemRide = {
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      created_by_user_id: (params[2] as string | null) ?? null,
      student_id: String(params[3]),
      branch_id: (params[4] as string | null) ?? null,
      vehicle_id: (params[5] as string | null) ?? null,
      secondary_vehicle_id: (params[6] as string | null) ?? null,
      transmission: params[7] as MemRide['transmission'],
      transmission_used: null,
      manual_minutes: null,
      is_b197_test_drive: false,
      b197_test_drive_duration_min: null,
      b197_test_drive_urban_rural_confirmed: false,
      b197_test_drive_passed: false,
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
      counted_units: 0,
      counted_category: null,
      status: String(params[25] ?? 'confirmed'),
      billing_sync_status: 'pending',
      billing_synced_at: null,
      billing_synced_by_user_id: null,
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: null,
      source: 'manual',
      filled_cancelled_ride_id: null,
      lesson_topic: null,
      internal_notes: null,
      signature_status: 'unsigned',
      signed_at: null,
      signed_by_ip_hash: null,
      student_signature_data: null,
    };
    memDb.rides.push(r);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes("AND pr.status = 'completed'")) {
    const stuId = String(params[0]);
    const schoolId = String(params[1]);
    const rows = memDb.rides
      .filter((r) => r.student_id === stuId && r.school_id === schoolId && r.status === 'completed')
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        return {
          ...r,
          vehicle_code: 'M-SW 1',
          vehicle_label: 'VW Golf Schalt',
          instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
          default_unit_duration: 45,
        };
      });
    return { rows, rowCount: rows.length };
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
      .map((r) => ({
        ...r,
        vehicle_code: 'M-SW 1',
        vehicle_label: 'VW Golf Schalt',
        vehicle_type: 'car_manual',
        secondary_vehicle_code: null,
        secondary_vehicle_type: null,
        branch_name: 'Hauptfiliale',
        instructor_name: 'Max Fahrlehrer',
      }));
    return { rows: list, rowCount: list.length };
  }

  return { rows: [], rowCount: 0 };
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
import {
  computeStudentB197Progress,
  evaluateB197ExamReadinessGuard,
  validateB197TestDriveAttempt,
} from '../services/b197Progress.js';
import { signJwt } from '../services/crypto.js';

function addRide(overrides: Partial<MemRide> = {}): MemRide {
  return {
    id: randomUUID(),
    school_id: SCHOOL_ID,
    instructor_id: INST_ID,
    created_by_user_id: INST_ID,
    student_id: STU_B197_ID,
    branch_id: BRANCH_ID,
    vehicle_id: VEH_MANUAL_ID,
    secondary_vehicle_id: null,
    transmission: 'manual',
    transmission_used: null,
    manual_minutes: null,
    is_b197_test_drive: false,
    b197_test_drive_duration_min: null,
    b197_test_drive_urban_rural_confirmed: false,
    b197_test_drive_passed: false,
    category: 'regular',
    lesson_topic: 'Übung',
    internal_notes: null,
    lesson_date: '2026-12-01',
    start_time: '09:00',
    end_time: '09:45',
    duration_min: 45,
    pickup_type: 'branch',
    pickup_label: 'Hauptfiliale',
    pickup_address: 'Bahnhofstr. 1',
    pickup_lat: null,
    pickup_lng: null,
    dropoff_type: 'branch',
    dropoff_label: 'Hauptfiliale',
    dropoff_address: 'Bahnhofstr. 1',
    dropoff_lat: null,
    dropoff_lng: null,
    estimated_deadhead_min: 0,
    estimated_deadhead_km: 0,
    status: 'completed',
    billing_sync_status: 'pending',
    billing_synced_at: null,
    billing_synced_by_user_id: null,
    cancellation_reason: null,
    cancelled_at: null,
    ai_note: null,
    source: 'manual',
    counted_units: 1,
    counted_category: 'regular',
    filled_cancelled_ride_id: null,
    signature_status: 'signed_in_car',
    student_signature_data: VALID_SVG_SIG,
    signed_at: new Date(),
    signed_by_ip_hash: null,
    ...overrides,
  };
}

describe('LH-M01: B197-Fortschritts-Tracker & Prüfungsreife-Prüfung (§ 17a FeV)', () => {
  beforeEach(() => {
    memDb.auditLogs = [];
    memDb.school = {
      id: SCHOOL_ID,
      name: 'Fahrschule Alpha',
      address: 'Bahnhofstr. 1, 80335 München',
      avg_unit_revenue_eur: 60,
      b197_exam_guard_mode: 'warn_confirm',
      b197_required_manual_minutes: 450,
    };
    memDb.users = [
      {
        id: ADMIN_ID,
        school_id: SCHOOL_ID,
        instructor_id: null,
        primary_instructor_id: null,
        email: 'admin@alpha.de',
        role: 'school_admin',
        full_name: 'Admin Alpha',
        short_code: null,
        license_class: 'B',
        lesson_duration_min: 45,
        desired_lessons_per_week: 2,
        completed_lessons_count: 0,
        completed_regular_units: 0,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        estimated_remaining_regular_units: 0,
        b197_switch_at_lesson: null,
        b197_certificate_issued_at: null,
        b197_certificate_issued_by_user_id: null,
        b197_certificate_number: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        student_status: 'active',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: '',
        home_postal_code: '',
        home_city: '',
        home_lat: null,
        home_lng: null,
        default_branch_id: BRANCH_ID,
      },
      {
        id: INST_ID,
        school_id: SCHOOL_ID,
        instructor_id: null,
        primary_instructor_id: null,
        email: 'max@alpha.de',
        role: 'instructor',
        full_name: 'Max Fahrlehrer',
        short_code: null,
        license_class: 'B',
        lesson_duration_min: 45,
        desired_lessons_per_week: 2,
        completed_lessons_count: 0,
        completed_regular_units: 0,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        estimated_remaining_regular_units: 0,
        b197_switch_at_lesson: null,
        b197_certificate_issued_at: null,
        b197_certificate_issued_by_user_id: null,
        b197_certificate_number: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        student_status: 'active',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: '',
        home_postal_code: '',
        home_city: '',
        home_lat: null,
        home_lng: null,
        default_branch_id: BRANCH_ID,
      },
      {
        id: STU_B197_ID,
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        primary_instructor_id: INST_ID,
        email: 'lisa@alpha.de',
        role: 'student',
        full_name: 'Lisa B197',
        short_code: 'LB-1',
        license_class: 'B197',
        lesson_duration_min: 45,
        desired_lessons_per_week: 2,
        completed_lessons_count: 0,
        completed_regular_units: 0,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        estimated_remaining_regular_units: 0,
        b197_switch_at_lesson: 5,
        b197_certificate_issued_at: null,
        b197_certificate_issued_by_user_id: null,
        b197_certificate_number: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        student_status: 'active',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: 'Schülerweg 2',
        home_postal_code: '80335',
        home_city: 'München',
        home_lat: 48.15,
        home_lng: 11.57,
        default_branch_id: BRANCH_ID,
      },
    ];
    memDb.rides = [];
  });

  it('unit: aggregates manual minutes, validates Testfahrt rules, and warns/blocks incomplete exam readiness', () => {
    const prog9 = computeStudentB197Progress({
      licenseClass: 'B197',
      rides: [
        {
          id: 'r1',
          date: '2026-12-01',
          startTime: '09:00',
          durationMin: 405,
          status: 'completed',
          category: 'regular',
          transmission: 'manual',
          signatureStatus: 'signed_in_car',
        },
        {
          id: 'r2',
          date: '2026-12-02',
          startTime: '09:00',
          durationMin: 90,
          status: 'completed',
          category: 'regular',
          transmission: 'manual',
          transmissionUsed: 'automatic',
          signatureStatus: 'signed_in_car',
        },
        {
          id: 'r3',
          date: '2026-12-03',
          startTime: '09:00',
          durationMin: 55,
          status: 'completed',
          category: 'practical_exam',
          transmission: 'manual',
          signatureStatus: 'signed_in_car',
        },
      ],
    });
    expect(prog9.completedManualMinutes).toBe(405);
    expect(prog9.completedManualUnits).toBe(9);
    expect(prog9.missingManualMinutes).toBe(45);
    expect(prog9.readyForPracticalExam).toBe(false);

    const guardWarnConfirm = evaluateB197ExamReadinessGuard({
      studentName: 'Lisa B197',
      licenseClass: 'B197',
      progress: prog9,
      guardMode: 'warn_confirm',
    });
    expect(guardWarnConfirm.incomplete).toBe(true);
    expect(guardWarnConfirm.blocked).toBe(true);
    expect(guardWarnConfirm.missingManualMinutes).toBe(45);
    expect(guardWarnConfirm.missingTestDrive).toBe(true);
    expect(guardWarnConfirm.warningMessage).toContain('45 Minuten');
    expect(guardWarnConfirm.warningMessage).toContain('Testfahrt');

    const guardWithReason = evaluateB197ExamReadinessGuard({
      studentName: 'Lisa B197',
      licenseClass: 'B197',
      progress: prog9,
      guardMode: 'warn_confirm',
      confirmOverride: true,
      overrideReason: 'Restliche 45 Min. sind vor Prüfungstermin fest gebucht.',
    });
    expect(guardWithReason.blocked).toBe(false);
    expect(guardWithReason.overrideConfirmed).toBe(true);

    expect(
      validateB197TestDriveAttempt({
        priorManualMinutes: 360,
        currentRideManualMinutes: 45,
        testDriveDurationMin: 15,
        urbanRuralConfirmed: true,
        effectiveTransmission: 'manual',
        isSigned: true,
      }).ok,
    ).toBe(false);

    expect(
      validateB197TestDriveAttempt({
        priorManualMinutes: 405,
        currentRideManualMinutes: 45,
        testDriveDurationMin: 15,
        urbanRuralConfirmed: true,
        effectiveTransmission: 'manual',
        isSigned: true,
      }).ok,
    ).toBe(true);
  });

  it('HTTP routes: records Testfahrt on sign-in-car, issues Anlage-7 certificate, and enforces exam guard', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, email: 'admin@alpha.de', role: 'school_admin' });
    const instToken = signJwt({ sub: INST_ID, email: 'max@alpha.de', role: 'instructor' });

    // Seed 9 manual units (405 min) + 1 unsigned 45-min confirmed manual ride (10th unit)
    memDb.rides.push(addRide({ duration_min: 405, lesson_date: '2026-12-01' }));
    const ride10 = addRide({
      id: '91111111-1111-4111-8111-111111111111',
      duration_min: 45,
      lesson_date: '2026-12-04',
      status: 'confirmed',
      signature_status: 'unsigned',
      student_signature_data: null,
      signed_at: null,
      counted_units: 0,
      counted_category: null,
    });
    memDb.rides.push(ride10);

    // 1. Booking practical_exam at 405 min triggers HTTP 422 B197_EXAM_READINESS_INCOMPLETE in warn_confirm
    const blockedExamRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { Authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU_B197_ID,
        vehicleId: VEH_MANUAL_ID,
        category: 'practical_exam',
        date: '2026-12-18',
        startTime: '10:00',
        endTime: '10:55',
        status: 'locked',
      },
    });
    expect(blockedExamRes.statusCode).toBe(422);
    expect(blockedExamRes.json().code).toBe('B197_EXAM_READINESS_INCOMPLETE');
    expect(blockedExamRes.json().b197.missingManualMinutes).toBe(45);
    expect(blockedExamRes.json().b197.missingTestDrive).toBe(true);
    expect(blockedExamRes.json().b197.canOverrideWithConfirmation).toBe(true);

    // 2. Issuing Anlage-7 certificate before Testfahrt fails with 400
    const prematureCertRes = await app.inject({
      method: 'POST',
      url: `/api/students/${STU_B197_ID}/b197-certificate/issue`,
      headers: { Authorization: `Bearer ${instToken}` },
    });
    expect(prematureCertRes.statusCode).toBe(400);

    // 3. Attempting Testfahrt on a short ride without 450 total manual minutes fails
    const shortRide = addRide({
      id: '92222222-2222-4222-8222-222222222222',
      duration_min: 30,
      lesson_date: '2026-12-03',
      status: 'confirmed',
      signature_status: 'unsigned',
      student_signature_data: null,
      signed_at: null,
      counted_units: 0,
      counted_category: null,
    });
    memDb.rides.push(shortRide);
    const badTdRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${shortRide.id}/sign-in-car`,
      headers: { Authorization: `Bearer ${instToken}` },
      payload: {
        signatureData: VALID_SVG_SIG,
        transmissionUsed: 'manual',
        manualMinutes: 30,
        isB197TestDrive: true,
        b197TestDriveDurationMin: 20,
        b197TestDriveUrbanRuralConfirmed: true,
        b197TestDrivePassed: true,
      },
    });
    expect(badTdRes.statusCode).toBe(400);
    // Remove unreached shortRide so ride10 tests exact 405 -> 450 transition
    memDb.rides = memDb.rides.filter((r) => r.id !== shortRide.id);

    // 4. Sign 10th manual ride AS the 15-min Testfahrt (405 + 45 = 450 min!)
    const signTdRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${ride10.id}/sign-in-car`,
      headers: { Authorization: `Bearer ${instToken}` },
      payload: {
        signatureData: VALID_SVG_SIG,
        lessonTopic: 'B197 Testfahrt',
        transmissionUsed: 'manual',
        manualMinutes: 45,
        isB197TestDrive: true,
        b197TestDriveDurationMin: 20,
        b197TestDriveUrbanRuralConfirmed: true,
        b197TestDrivePassed: true,
      },
    });
    expect(signTdRes.statusCode).toBe(200);
    expect(memDb.auditLogs.some((a) => a.eventType === 'B197_TEST_DRIVE_RECORDED')).toBe(true);

    // 5. GET /api/students/:id/b197-progress now shows ready_to_print
    const progRes = await app.inject({
      method: 'GET',
      url: `/api/students/${STU_B197_ID}/b197-progress`,
      headers: { Authorization: `Bearer ${instToken}` },
    });
    expect(progRes.statusCode).toBe(200);
    expect(progRes.json().progress.completedManualMinutes).toBe(450);
    expect(progRes.json().progress.testDriveStatus).toBe('passed');
    expect(progRes.json().progress.certificateStatus).toBe('ready_to_print');
    expect(progRes.json().progress.readyForPracticalExam).toBe(true);

    // 6. Issue Anlage-7 certificate succeeds
    const issueCertRes = await app.inject({
      method: 'POST',
      url: `/api/students/${STU_B197_ID}/b197-certificate/issue`,
      headers: { Authorization: `Bearer ${instToken}` },
    });
    expect(issueCertRes.statusCode).toBe(200);
    expect(issueCertRes.json().certificateNumber).toMatch(/^B197-/);
    expect(issueCertRes.json().progress.certificateStatus).toBe('issued');
    expect(memDb.auditLogs.some((a) => a.eventType === 'B197_CERTIFICATE_ISSUED')).toBe(true);

    // 7. Booking practical_exam now succeeds without override!
    const okExamRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { Authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU_B197_ID,
        vehicleId: VEH_MANUAL_ID,
        category: 'practical_exam',
        date: '2026-12-18',
        startTime: '10:00',
        endTime: '10:55',
        status: 'locked',
      },
    });
    expect(okExamRes.statusCode).toBe(201);

    // 8. Admin updates guard mode to strict_block, instructor cannot update it (403)
    const instGuardForbidden = await app.inject({
      method: 'PATCH',
      url: '/api/school/b197-guard',
      headers: { Authorization: `Bearer ${instToken}` },
      payload: { b197ExamGuardMode: 'strict_block', b197RequiredManualMinutes: 450 },
    });
    expect(instGuardForbidden.statusCode).toBe(403);

    const adminGuardRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/b197-guard',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { b197ExamGuardMode: 'strict_block', b197RequiredManualMinutes: 450 },
    });
    expect(adminGuardRes.statusCode).toBe(200);
    expect(memDb.school.b197_exam_guard_mode).toBe('strict_block');
    expect(memDb.auditLogs.some((a) => a.eventType === 'B197_GUARD_CONFIG_UPDATED')).toBe(true);

    // Reset rides to incomplete and verify strict_block rejects even with override reason
    memDb.rides = [addRide({ duration_min: 405, lesson_date: '2026-12-01' })];
    const strictBlockedRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { Authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU_B197_ID,
        vehicleId: VEH_MANUAL_ID,
        category: 'practical_exam',
        date: '2026-12-19',
        startTime: '10:00',
        endTime: '10:55',
        status: 'locked',
        confirmB197Override: true,
        b197OverrideReason: 'Darf bei strict_block trotzdem nicht greifen',
      },
    });
    expect(strictBlockedRes.statusCode).toBe(422);
    expect(strictBlockedRes.json().b197.canOverrideWithConfirmation).toBe(false);

    // Switch to warn_confirm and confirm override audit works
    memDb.school.b197_exam_guard_mode = 'warn_confirm';
    const overrideOkRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { Authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU_B197_ID,
        vehicleId: VEH_MANUAL_ID,
        category: 'practical_exam',
        date: '2026-12-19',
        startTime: '10:00',
        endTime: '10:55',
        status: 'locked',
        confirmB197Override: true,
        b197OverrideReason: 'Schüler holt die 10. Schaltstunde am Vortag nach.',
      },
    });
    expect(overrideOkRes.statusCode).toBe(201);
    expect(
      memDb.auditLogs.some(
        (a) =>
          a.eventType === 'B197_EXAM_GUARD_OVERRIDE_CONFIRMED' &&
          a.details.missingManualMinutes === 45,
      ),
    ).toBe(true);

    await app.close();
  });
});
