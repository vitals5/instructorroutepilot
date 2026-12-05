import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BranchDto, PlannedRideDto, StudentDto, VehicleDto, WorkRulesDto } from '../types.js';

interface MemSchool {
  id: string;
  name: string;
  address: string;
  avg_unit_revenue_eur: number | null;
  enforce_fahrlg_limit: boolean;
  max_daily_practical_minutes: number;
  fahrlg_enforcement_mode: 'strict_block' | 'warn_only';
  count_practical_exams_in_495_limit: boolean;
  mandatory_break_after_minutes: number;
  mandatory_break_duration_minutes: number;
  mandatory_break_long_after_minutes: number;
  mandatory_break_long_duration_minutes: number;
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
  phone: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE';
  completed_lessons_count: number;
  completed_regular_units: number;
  completed_overland_units: number;
  completed_highway_units: number;
  completed_night_units: number;
  completed_special_units: number;
  estimated_remaining_regular_units: number;
  b197_switch_at_lesson: number | null;
  vehicle_override_id: string | null;
  secondary_vehicle_override_id: string | null;
  transmission_override: null;
  desired_lessons_per_week: number;
  lesson_duration_min: number;
  max_block_units: number;
  student_status: 'active' | 'paused' | 'completed';
  training_status: 'active' | 'paused' | 'passed' | 'archived';
  archived_at: Date | null;
  created_via_quick_add: boolean;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  account_status: 'active' | 'pending_activation';
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  notify_student_on_lesson_created: boolean;
  open_for_short_notice: boolean;
  availability_reminder_opt_in: boolean;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id: string | null;
  practical_exam_date: string | null;
  practical_exam_status: 'none' | 'scheduled' | 'passed' | 'failed';
  practical_exam_has_time: boolean;
  practical_exam_duration_min: number;
  practical_exam_visible_to_student: boolean;
  practical_exam_failed_at: string | null;
  exam_countdown_buffer_days: number;
  exam_auto_adjust_weekly_target: boolean;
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
  transmission: 'manual' | 'automatic' | 'mixed';
  category: 'regular' | 'overland' | 'highway' | 'night' | 'special_class' | 'practical_exam';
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
  is_warm_up: boolean;
  billable_exam_fee: boolean;
  exam_session_id: string | null;
  lesson_topic: string | null;
  internal_notes: string | null;
  ai_note: string | null;
  source: string;
  signature_status: 'unsigned' | 'signed_in_car' | 'confirmed_via_portal';
  signed_at: Date | null;
  student_signature_data: string | null;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INST_ID = '22222222-2222-4222-8222-222222222222';
const STU_ID = '33333333-3333-4333-8333-333333333333';
const STU2_ID = '44444444-4444-4444-8444-444444444444';
const BRANCH_ID = '55555555-5555-4555-8555-555555555555';
const VEH_ID = '66666666-6666-4666-8666-666666666666';

const memDb = {
  school: null as unknown as MemSchool,
  users: [] as MemUser[],
  rides: [] as MemRide[],
  examSessions: [] as Array<Record<string, unknown>>,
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

  if (sql.startsWith('SELECT id, school_id, role, is_active FROM users WHERE id = $1')) {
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

  if (sql.includes('WHERE (u.school_id = $1') && sql.includes("u.role = 'student'")) {
    const list = memDb.users
      .filter((u) => u.school_id === String(params[0]) && u.role === 'student')
      .map((u) => ({ ...u, is_favorite: true, primary_instructor_name: 'Max Lehrer' }));
    return { rows: list, rowCount: list.length };
  }

  if (
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools')
  ) {
    return {
      rows: [
        {
          id: memDb.school.id,
          name: memDb.school.name,
          address: memDb.school.address,
          dpa_accepted_at: null,
          dpa_version: null,
          created_at: new Date('2026-01-01T00:00:00Z'),
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT avg_unit_revenue_eur FROM driving_schools')) {
    return {
      rows: [{ avg_unit_revenue_eur: memDb.school.avg_unit_revenue_eur }],
      rowCount: 1,
    };
  }

  if (sql.includes('enforce_fahrlg_limit') && sql.includes('FROM driving_schools')) {
    return { rows: [{ ...memDb.school }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE driving_schools SET enforce_fahrlg_limit = $1')) {
    memDb.school.enforce_fahrlg_limit = Boolean(params[0]);
    memDb.school.max_daily_practical_minutes = Number(params[1]);
    memDb.school.fahrlg_enforcement_mode = params[2] as 'strict_block' | 'warn_only';
    memDb.school.count_practical_exams_in_495_limit = Boolean(params[3]);
    memDb.school.mandatory_break_after_minutes = Number(params[4]);
    memDb.school.mandatory_break_duration_minutes = Number(params[5]);
    memDb.school.mandatory_break_long_after_minutes = Number(params[6]);
    memDb.school.mandatory_break_long_duration_minutes = Number(params[7]);
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT * FROM branches')) {
    return {
      rows: [
        {
          id: BRANCH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INST_ID,
          name: 'Hauptfiliale',
          street: 'Stadtplatz 1',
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

  if (sql.startsWith('SELECT v.*, def_inst.full_name AS default_instructor_name FROM vehicles v')) {
    return {
      rows: [
        {
          id: VEH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INST_ID,
          default_instructor_id: INST_ID,
          default_instructor_name: 'Max Lehrer',
          code: 'SR-SW 1',
          label: 'Golf Schalter',
          vehicle_type: 'car_manual',
          transmission: 'manual',
          compatible_classes: ['B', 'B197'],
          home_location: 'Hauptfiliale',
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

  if (
    sql.includes('FROM planned_rides r') &&
    sql.includes('LEFT JOIN users inst ON inst.id = r.instructor_id')
  ) {
    const dates = (params[1] as string[]) ?? [];
    const active = memDb.rides.filter(
      (r) =>
        r.school_id === String(params[0]) &&
        dates.includes(r.lesson_date) &&
        !['cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show'].includes(r.status),
    );
    return {
      rows: active.map((r) => ({
        ...r,
        instructor_name: 'Max Lehrer',
        student_name: memDb.users.find((u) => u.id === r.student_id)?.full_name ?? 'Schüler',
        vehicle_code: 'SR-SW 1',
        secondary_vehicle_code: null,
      })),
      rowCount: active.length,
    };
  }

  if (sql.includes('FROM planned_rides pr')) {
    if (sql.includes('pr.lesson_date >= $2::date')) {
      const schoolId = String(params[0]);
      const start = String(params[1]);
      const end = String(params[2]);
      const filterInst = params[3] ? String(params[3]) : null;
      const rows = memDb.rides
        .filter(
          (r) =>
            r.school_id === schoolId &&
            r.lesson_date >= start &&
            r.lesson_date <= end &&
            (!filterInst || r.instructor_id === filterInst) &&
            !['cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show'].includes(r.status),
        )
        .map((r) => ({
          ...r,
          instructor_name:
            memDb.users.find((u) => u.id === r.instructor_id)?.full_name ?? 'Max Lehrer',
        }));
      return { rows, rowCount: rows.length };
    }

    const scope = String(params[0]);
    const list = memDb.rides
      .filter((r) =>
        sql.includes('WHERE pr.student_id = $1')
          ? r.student_id === scope
          : sql.includes('WHERE (pr.school_id = $1')
            ? r.school_id === scope || r.instructor_id === scope
            : r.instructor_id === scope,
      )
      .map((r) => ({
        ...r,
        instructor_name:
          memDb.users.find((u) => u.id === r.instructor_id)?.full_name ?? 'Max Lehrer',
        created_by_user_name:
          memDb.users.find((u) => u.id === r.instructor_id)?.full_name ?? 'Max Lehrer',
        student_name:
          memDb.users.find((u) => u.id === r.student_id)?.full_name ?? 'Schüler',
        vehicle_code: 'SR-SW 1',
        vehicle_label: 'Golf Schalter',
        vehicle_type: 'car_manual',
        secondary_vehicle_code: null,
        secondary_vehicle_label: null,
        secondary_vehicle_type: null,
      }));
    return { rows: list, rowCount: list.length };
  }

  if (sql.startsWith('INSERT INTO exam_sessions')) {
    const id = randomUUID();
    memDb.examSessions.push({ id });
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO planned_rides')) {
    const id = randomUUID();
    const isExamBlockInsert = params.length >= 28 && !sql.includes('filled_cancelled_ride_id');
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
      estimated_deadhead_min: isExamBlockInsert ? 0 : Number(params[23] ?? 0),
      estimated_deadhead_km: isExamBlockInsert ? 0 : Number(params[24] ?? 0),
      counted_units: 0,
      counted_category: null,
      status: isExamBlockInsert ? 'locked' : String(params[25] ?? 'confirmed'),
      is_warm_up: isExamBlockInsert ? Boolean(params[26]) : false,
      billable_exam_fee: isExamBlockInsert ? Boolean(params[27]) : false,
      exam_session_id: isExamBlockInsert ? ((params[25] as string | null) ?? null) : null,
      lesson_topic: null,
      internal_notes: null,
      ai_note: null,
      source: 'manual',
      signature_status: 'unsigned',
      signed_at: null,
      student_signature_data: null,
    };
    memDb.rides.push(r);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (
    sql.includes('FROM planned_rides') &&
    sql.includes('FOR UPDATE') &&
    sql.includes('WHERE id = $1 AND instructor_id = $2')
  ) {
    const ride = memDb.rides.find(
      (r) => r.id === String(params[0]) && r.instructor_id === String(params[1]),
    );
    return { rows: ride ? [{ ...ride }] : [], rowCount: ride ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET status = $1')) {
    const ride = memDb.rides.find(
      (r) => r.id === String(params[3]) && r.instructor_id === String(params[4]),
    );
    if (ride) ride.status = String(params[0]);
    return { rows: [], rowCount: ride ? 1 : 0 };
  }

  if (sql.includes('FROM planned_rides r') && sql.includes('r.instructor_id = $1') && sql.includes('r.lesson_date = $2')) {
    const instId = String(params[0]);
    const date = String(params[1]);
    const active = memDb.rides
      .filter(
        (r) =>
          r.instructor_id === instId &&
          r.lesson_date === date &&
          !['cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show'].includes(r.status),
      )
      .map((r) => ({
        ...r,
        student_name: memDb.users.find((u) => u.id === r.student_id)?.full_name ?? 'Schüler',
        vehicle_code: 'SR-SW 1',
      }));
    return { rows: active, rowCount: active.length };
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
import { createAnonymizationSession } from '../services/anonymizer.js';
import { signJwt } from '../services/crypto.js';
import { evaluateInstructorDayFahrlg } from '../services/fahrlgCompliance.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { validateSchedulePlan } from '../services/validator.js';

describe('Gesetzlicher FahrlG-Tageslimit-Wächter (§ 28 FahrlG & ArbZG) & Behörden-Protokoll', () => {
  beforeEach(() => {
    memDb.auditLogs = [];
    memDb.examSessions = [];
    memDb.school = {
      id: SCHOOL_ID,
      name: 'Fahrschule Straubing',
      address: 'Stadtplatz 1, 94315 Straubing',
      avg_unit_revenue_eur: 60,
      enforce_fahrlg_limit: true,
      max_daily_practical_minutes: 495,
      fahrlg_enforcement_mode: 'strict_block',
      count_practical_exams_in_495_limit: true,
      mandatory_break_after_minutes: 360,
      mandatory_break_duration_minutes: 30,
      mandatory_break_long_after_minutes: 540,
      mandatory_break_long_duration_minutes: 45,
    };
    memDb.users = [
      {
        id: ADMIN_ID,
        school_id: SCHOOL_ID,
        instructor_id: null,
        primary_instructor_id: null,
        email: 'admin@fahrschule.de',
        role: 'school_admin',
        full_name: 'Chef Admin',
        short_code: 'CA',
        phone: null,
        license_class: 'B',
        completed_lessons_count: 0,
        completed_regular_units: 0,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        estimated_remaining_regular_units: 10,
        b197_switch_at_lesson: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
        max_block_units: 2,
        student_status: 'active',
        training_status: 'active',
        archived_at: null,
        created_via_quick_add: false,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'active',
        reminder_emails_enabled: true,
        reminders_master_enabled: true,
        notify_student_on_lesson_created: false,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        home_street: 'Stadtplatz 1',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.881,
        home_lng: 12.573,
        default_branch_id: BRANCH_ID,
        practical_exam_date: null,
        practical_exam_status: 'none',
        practical_exam_has_time: false,
        practical_exam_duration_min: 90,
        practical_exam_visible_to_student: true,
        practical_exam_failed_at: null,
        exam_countdown_buffer_days: 2,
        exam_auto_adjust_weekly_target: false,
      },
      {
        id: INST_ID,
        school_id: SCHOOL_ID,
        instructor_id: null,
        primary_instructor_id: null,
        email: 'max@fahrschule.de',
        role: 'instructor',
        full_name: 'Max Lehrer',
        short_code: 'ML',
        phone: null,
        license_class: 'B',
        completed_lessons_count: 0,
        completed_regular_units: 0,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        estimated_remaining_regular_units: 10,
        b197_switch_at_lesson: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
        max_block_units: 2,
        student_status: 'active',
        training_status: 'active',
        archived_at: null,
        created_via_quick_add: false,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'active',
        reminder_emails_enabled: true,
        reminders_master_enabled: true,
        notify_student_on_lesson_created: false,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        home_street: 'Stadtplatz 2',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.881,
        home_lng: 12.573,
        default_branch_id: BRANCH_ID,
        practical_exam_date: null,
        practical_exam_status: 'none',
        practical_exam_has_time: false,
        practical_exam_duration_min: 90,
        practical_exam_visible_to_student: true,
        practical_exam_failed_at: null,
        exam_countdown_buffer_days: 2,
        exam_auto_adjust_weekly_target: false,
      },
      {
        id: STU_ID,
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        primary_instructor_id: INST_ID,
        email: 'lara@schueler.de',
        role: 'student',
        full_name: 'Lara Schülerin',
        short_code: null,
        phone: null,
        license_class: 'B',
        completed_lessons_count: 2,
        completed_regular_units: 2,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        estimated_remaining_regular_units: 8,
        b197_switch_at_lesson: null,
        vehicle_override_id: VEH_ID,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
        max_block_units: 2,
        student_status: 'active',
        training_status: 'active',
        archived_at: null,
        created_via_quick_add: false,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'active',
        reminder_emails_enabled: true,
        reminders_master_enabled: true,
        notify_student_on_lesson_created: false,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        home_street: 'Bahnhofstr. 8',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.882,
        home_lng: 12.575,
        default_branch_id: BRANCH_ID,
        practical_exam_date: null,
        practical_exam_status: 'none',
        practical_exam_has_time: false,
        practical_exam_duration_min: 90,
        practical_exam_visible_to_student: true,
        practical_exam_failed_at: null,
        exam_countdown_buffer_days: 2,
        exam_auto_adjust_weekly_target: false,
      },
      {
        id: STU2_ID,
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        primary_instructor_id: INST_ID,
        email: 'tim@schueler.de',
        role: 'student',
        full_name: 'Tim Fahrschüler',
        short_code: null,
        phone: null,
        license_class: 'B',
        completed_lessons_count: 2,
        completed_regular_units: 2,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        estimated_remaining_regular_units: 8,
        b197_switch_at_lesson: null,
        vehicle_override_id: VEH_ID,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
        max_block_units: 2,
        student_status: 'active',
        training_status: 'active',
        archived_at: null,
        created_via_quick_add: false,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'active',
        reminder_emails_enabled: true,
        reminders_master_enabled: true,
        notify_student_on_lesson_created: false,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        home_street: 'Ringweg 4',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.883,
        home_lng: 12.576,
        default_branch_id: BRANCH_ID,
        practical_exam_date: null,
        practical_exam_status: 'none',
        practical_exam_has_time: false,
        practical_exam_duration_min: 90,
        practical_exam_visible_to_student: true,
        practical_exam_failed_at: null,
        exam_countdown_buffer_days: 2,
        exam_auto_adjust_weekly_target: false,
      },
    ];
    memDb.rides = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('evaluates 495-min limit, ArbZG >=15-min rest break rule, and practical_exam toggle accurately', () => {
    const baseCfg = {
      enforceFahrlgLimit: true,
      maxDailyPracticalMinutes: 495,
      fahrlgEnforcementMode: 'strict_block' as const,
      countPracticalExamsIn495Limit: true,
      mandatoryBreakAfterMinutes: 360,
      mandatoryBreakDurationMinutes: 30,
      mandatoryBreakLongAfterMinutes: 540,
      mandatoryBreakLongDurationMinutes: 45,
    };

    const ok495 = evaluateInstructorDayFahrlg({
      instructorId: INST_ID,
      date: '2026-12-09',
      rides: [
        { instructorId: INST_ID, date: '2026-12-09', startTime: '07:00', endTime: '11:30', durationMin: 270, status: 'confirmed', category: 'regular' },
        { instructorId: INST_ID, date: '2026-12-09', startTime: '12:00', endTime: '14:15', durationMin: 135, status: 'completed', category: 'overland' },
        { instructorId: INST_ID, date: '2026-12-09', startTime: '14:30', endTime: '16:00', durationMin: 90, status: 'locked', category: 'practical_exam' },
      ],
      config: baseCfg,
    });
    expect(ok495.practicalMinutes).toBe(495);
    expect(ok495.practicalUnits).toBe(11);
    expect(ok495.limitExceeded).toBe(false);
    expect(ok495.breakViolation).toBe(false);
    expect(ok495.qualifyingBreakMinutes).toBe(45);
    expect(ok495.trafficLight).toBe('warning');

    const excludedExam = evaluateInstructorDayFahrlg({
      instructorId: INST_ID,
      date: '2026-12-09',
      rides: [
        { instructorId: INST_ID, date: '2026-12-09', startTime: '07:00', endTime: '11:30', durationMin: 270, status: 'confirmed', category: 'regular' },
        { instructorId: INST_ID, date: '2026-12-09', startTime: '12:00', endTime: '13:30', durationMin: 90, status: 'locked', category: 'practical_exam' },
      ],
      config: { ...baseCfg, countPracticalExamsIn495Limit: false },
    });
    expect(excludedExam.practicalMinutes).toBe(270);
    expect(excludedExam.trafficLight).toBe('normal');

    // 10-min gap must not satisfy ArbZG break
    const shortGap = evaluateInstructorDayFahrlg({
      instructorId: INST_ID,
      date: '2026-12-09',
      rides: [
        { instructorId: INST_ID, date: '2026-12-09', startTime: '07:00', endTime: '10:00', durationMin: 180, status: 'confirmed' },
        { instructorId: INST_ID, date: '2026-12-09', startTime: '10:10', endTime: '13:55', durationMin: 225, status: 'confirmed' },
      ],
      config: baseCfg,
    });
    expect(shortGap.practicalMinutes).toBe(405);
    expect(shortGap.qualifyingBreakMinutes).toBe(0);
    expect(shortGap.breakViolation).toBe(true);
    expect(shortGap.trafficLight).toBe('critical');
  });

  it('enforces 495-min limit across lessons, /api/rides, status reactivation, exam sessions, gap fillers & protocol report', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@fahrschule.de' });
    const instToken = signJwt({ sub: INST_ID, role: 'instructor', email: 'max@fahrschule.de' });

    // Non-admin cannot change school compliance settings
    const forbiddenCfg = await app.inject({
      method: 'PATCH',
      url: '/api/school/fahrlg-compliance',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        enforceFahrlgLimit: false,
        maxDailyPracticalMinutes: 600,
        fahrlgEnforcementMode: 'warn_only',
        countPracticalExamsIn495Limit: true,
        mandatoryBreakAfterMinutes: 360,
        mandatoryBreakDurationMinutes: 30,
        mandatoryBreakLongAfterMinutes: 540,
        mandatoryBreakLongDurationMinutes: 45,
      },
    });
    expect(forbiddenCfg.statusCode).toBe(403);

    // Seed 450 min on 2026-12-10 with a 30-min ArbZG break (08:00-11:45 = 225, 12:15-16:00 = 225)
    memDb.rides.push(
      {
        id: randomUUID(),
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        created_by_user_id: INST_ID,
        student_id: STU_ID,
        branch_id: BRANCH_ID,
        vehicle_id: VEH_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_date: '2026-12-10',
        start_time: '08:00',
        end_time: '11:45',
        duration_min: 225,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Bahnhofstr. 8',
        pickup_lat: 48.882,
        pickup_lng: 12.575,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Bahnhofstr. 8',
        dropoff_lat: 48.882,
        dropoff_lng: 12.575,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        counted_units: 0,
        counted_category: null,
        status: 'confirmed',
        is_warm_up: false,
        billable_exam_fee: false,
        exam_session_id: null,
        lesson_topic: null,
        internal_notes: null,
        ai_note: null,
        source: 'manual',
        signature_status: 'unsigned',
        signed_at: null,
        student_signature_data: null,
      },
      {
        id: randomUUID(),
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        created_by_user_id: INST_ID,
        student_id: STU2_ID,
        branch_id: BRANCH_ID,
        vehicle_id: VEH_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'overland',
        lesson_date: '2026-12-10',
        start_time: '12:15',
        end_time: '16:00',
        duration_min: 225,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Ringweg 4',
        pickup_lat: 48.883,
        pickup_lng: 12.576,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Ringweg 4',
        dropoff_lat: 48.883,
        dropoff_lng: 12.576,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        counted_units: 0,
        counted_category: null,
        status: 'completed',
        is_warm_up: false,
        billable_exam_fee: false,
        exam_session_id: null,
        lesson_topic: null,
        internal_notes: null,
        ai_note: null,
        source: 'manual',
        signature_status: 'unsigned',
        signed_at: null,
        student_signature_data: null,
      },
    );

    // Cancelled ride at 17:30-19:00 (90 min) initially does NOT count
    const cancelledId = randomUUID();
    memDb.rides.push({
      ...memDb.rides[0],
      id: cancelledId,
      start_time: '17:30',
      end_time: '19:00',
      duration_min: 90,
      status: 'cancelled',
    });

    // Adding 45 min (450 -> 495 min) via POST /api/instructor/lessons succeeds!
    const ok45 = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU_ID,
        category: 'regular',
        date: '2026-12-10',
        startTime: '16:30',
        endTime: '17:15',
        pickupType: 'home',
        pickupLabel: 'Wohnort',
        pickupAddress: 'Bahnhofstr. 8, 94315 Straubing',
        dropoffType: 'home',
        dropoffLabel: 'Wohnort',
        dropoffAddress: 'Bahnhofstr. 8, 94315 Straubing',
        status: 'confirmed',
        sendCreationEmail: false,
      },
    });
    expect(ok45.statusCode).toBe(201);

    // At 495 min, adding another 45 min via POST /api/rides is blocked with 409 FAHRLG_DAILY_LIMIT_EXCEEDED even with confirmFahrlgOverride
    const blockedRide = await app.inject({
      method: 'POST',
      url: '/api/rides',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU2_ID,
        category: 'regular',
        date: '2026-12-10',
        startTime: '19:15',
        endTime: '20:00',
        pickupType: 'home',
        pickupLabel: 'Wohnort',
        pickupAddress: 'Ringweg 4, 94315 Straubing',
        dropoffType: 'home',
        dropoffLabel: 'Wohnort',
        dropoffAddress: 'Ringweg 4, 94315 Straubing',
        status: 'confirmed',
        confirmFahrlgOverride: true,
        sendCreationEmail: false,
      },
    });
    expect(blockedRide.statusCode).toBe(409);
    expect(blockedRide.json().code).toBe('FAHRLG_DAILY_LIMIT_EXCEEDED');
    expect(blockedRide.json().fahrlg.canOverrideWithConfirmation).toBe(false);

    // Reactivating the 90-min cancelled ride is also blocked in strict_block mode
    const blockedReactivate = await app.inject({
      method: 'PATCH',
      url: `/api/instructor/lessons/${cancelledId}/status`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: { status: 'confirmed' },
    });
    expect(blockedReactivate.statusCode).toBe(409);
    expect(blockedReactivate.json().code).toBe('FAHRLG_DAILY_LIMIT_EXCEEDED');

    // Exam session at 19:15 (would push day > 495) is blocked in strict_block mode
    const blockedExam = await app.inject({
      method: 'POST',
      url: '/api/exam-sessions',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        vehicleId: VEH_ID,
        examDate: '2026-12-10',
        examLocationLabel: 'TÜV Straubing',
        examLocationAddress: 'Chamer Str. 10, 94315 Straubing',
        sendExamReminders: false,
        slots: [
          {
            studentId: STU_ID,
            examStartTime: '19:15',
            examDurationMin: 55,
            includeWarmUp: false,
          },
        ],
      },
    });
    expect(blockedExam.statusCode).toBe(409);
    expect(blockedExam.json().code).toBe('FAHRLG_DAILY_LIMIT_EXCEEDED');

    // Gap filler search exposes fahrlgStatus.exceedsDailyLimit = true
    const gapRes = await app.inject({
      method: 'POST',
      url: '/api/rides/gap-fillers',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        date: '2026-12-10',
        startTime: '17:30',
        endTime: '19:00',
        includeWithoutAvailability: true,
      },
    });
    expect(gapRes.statusCode).toBe(200);
    expect(gapRes.json().fahrlgStatus.exceedsDailyLimit).toBe(true);
    expect(gapRes.json().fahrlgStatus.enforcementMode).toBe('strict_block');

    // Admin cannot configure > 495 min/day when enforceFahrlgLimit is enabled (strict 400 validation)
    const invalidCfg = await app.inject({
      method: 'PATCH',
      url: '/api/school/fahrlg-compliance',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        enforceFahrlgLimit: true,
        maxDailyPracticalMinutes: 600,
        fahrlgEnforcementMode: 'warn_only',
        countPracticalExamsIn495Limit: true,
        mandatoryBreakAfterMinutes: 360,
        mandatoryBreakDurationMinutes: 30,
        mandatoryBreakLongAfterMinutes: 540,
        mandatoryBreakLongDurationMinutes: 45,
      },
    });
    expect(invalidCfg.statusCode).toBe(400);

    // Admin switches to warn_only with legal 495 min cap
    const warnCfg = await app.inject({
      method: 'PATCH',
      url: '/api/school/fahrlg-compliance',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        enforceFahrlgLimit: true,
        maxDailyPracticalMinutes: 495,
        fahrlgEnforcementMode: 'warn_only',
        countPracticalExamsIn495Limit: true,
        mandatoryBreakAfterMinutes: 360,
        mandatoryBreakDurationMinutes: 30,
        mandatoryBreakLongAfterMinutes: 540,
        mandatoryBreakLongDurationMinutes: 45,
      },
    });
    expect(warnCfg.statusCode).toBe(200);
    expect(warnCfg.json().school.maxDailyPracticalMinutes).toBe(495);
    expect(warnCfg.json().school.fahrlgEnforcementMode).toBe('warn_only');

    // Without confirmation still 409 with canOverrideWithConfirmation = true
    const warnNeedConfirm = await app.inject({
      method: 'POST',
      url: '/api/rides',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU2_ID,
        category: 'regular',
        date: '2026-12-10',
        startTime: '19:15',
        endTime: '20:00',
        pickupType: 'home',
        pickupLabel: 'Wohnort',
        pickupAddress: 'Ringweg 4, 94315 Straubing',
        dropoffType: 'home',
        dropoffLabel: 'Wohnort',
        dropoffAddress: 'Ringweg 4, 94315 Straubing',
        status: 'confirmed',
        sendCreationEmail: false,
      },
    });
    expect(warnNeedConfirm.statusCode).toBe(409);
    expect(warnNeedConfirm.json().fahrlg.canOverrideWithConfirmation).toBe(true);

    // With explicit confirmation succeeds and audits FAHRLG_LIMIT_OVERRIDE_CONFIRMED
    const warnOverrideOk = await app.inject({
      method: 'POST',
      url: '/api/rides',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU2_ID,
        category: 'regular',
        date: '2026-12-10',
        startTime: '19:15',
        endTime: '20:00',
        pickupType: 'home',
        pickupLabel: 'Wohnort',
        pickupAddress: 'Ringweg 4, 94315 Straubing',
        dropoffType: 'home',
        dropoffLabel: 'Wohnort',
        dropoffAddress: 'Ringweg 4, 94315 Straubing',
        status: 'confirmed',
        confirmFahrlgOverride: true,
        sendCreationEmail: false,
      },
    });
    expect(warnOverrideOk.statusCode).toBe(201);
    expect(warnOverrideOk.json().complianceWarnings.length).toBeGreaterThan(0);
    expect(
      memDb.auditLogs.some((a) => a.eventType === 'FAHRLG_LIMIT_OVERRIDE_CONFIRMED'),
    ).toBe(true);

    // Monthly Behörden-Protokoll shows Dec 10 with 540 min (limit violation) and ArbZG RBAC checks
    const forbiddenReport = await app.inject({
      method: 'GET',
      url: `/api/reports/fahrlg-protocol?month=2026-12&instructorId=${ADMIN_ID}`,
      headers: { authorization: `Bearer ${instToken}` },
    });
    expect(forbiddenReport.statusCode).toBe(403);

    const protocolRes = await app.inject({
      method: 'GET',
      url: '/api/reports/fahrlg-protocol?month=2026-12',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(protocolRes.statusCode).toBe(200);
    const report = protocolRes.json();
    expect(report.summary.activeDaysCount).toBe(1);
    expect(report.summary.limitViolationDaysCount).toBe(1);
    expect(report.days[0].practicalMinutes).toBe(540);
    expect(report.days[0].limitExceeded).toBe(true);
    expect(report.days[0].trafficLight).toBe('critical');

    await app.close();
  });

  it('enforces 495-min limit & ArbZG break in AI validator and localOptimizer', () => {
    const branches: BranchDto[] = [
      {
        id: BRANCH_ID,
        instructorId: INST_ID,
        name: 'Hauptfiliale',
        street: 'Stadtplatz 1',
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
    const vehicles: VehicleDto[] = [
      {
        id: VEH_ID,
        instructorId: INST_ID,
        code: 'SR-SW 1',
        label: 'Golf Schalter',
        vehicleType: 'car_manual',
        transmission: 'manual',
        compatibleClasses: ['B', 'B197'],
        homeLocation: 'Hauptfiliale',
        homeBranchId: BRANCH_ID,
        usedPrivately: false,
        isDefaultForTransmission: true,
        isActive: true,
        color: '#0f766e',
      },
    ];
    const workRules: WorkRulesDto = {
      instructorId: INST_ID,
      activeDays: [1, 2, 3, 4, 5],
      daySchedules: {
        mon: { enabled: true, start: '07:00', end: '20:00' },
        tue: { enabled: true, start: '07:00', end: '20:00' },
        wed: { enabled: true, start: '07:00', end: '20:00' },
        thu: { enabled: true, start: '07:00', end: '20:00' },
        fri: { enabled: true, start: '07:00', end: '20:00' },
        sat: { enabled: false, start: '09:00', end: '14:00' },
        sun: { enabled: false, start: '09:00', end: '14:00' },
      },
      startTime: '07:00',
      endTime: '20:00',
      bufferMinutes: 10,
      vehicleSwitchBufferMinutes: 15,
      defaultLessonDurationMin: 45,
      b197ManualFromLesson: 5,
      b197ManualLessonCount: 10,
      federalState: 'BY',
      routingSettings: {
        geocodingMode: 'nominatim',
        travelTimeProvider: 'haversine',
        averageSpeedKmh: 38,
      },
    };
    const student: StudentDto = {
      id: STU_ID,
      instructorId: INST_ID,
      primaryInstructorId: INST_ID,
      primaryInstructorName: 'Max Lehrer',
      email: 'lara@schueler.de',
      fullName: 'Lara Schülerin',
      shortCode: null,
      phone: null,
      homeAddress: 'Bahnhofstr. 8, 94315 Straubing',
      homeStreet: 'Bahnhofstr. 8',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.882,
      homeLng: 12.575,
      defaultBranchId: BRANCH_ID,
      licenseClass: 'B',
      completedLessonsCount: 2,
      completedRegularUnits: 2,
      completedOverlandUnits: 0,
      completedHighwayUnits: 0,
      completedNightUnits: 0,
      completedSpecialUnits: 0,
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
      b197SwitchAtLesson: null,
      vehicleOverrideId: VEH_ID,
      secondaryVehicleOverrideId: null,
      transmissionOverride: null,
      desiredLessonsPerWeek: 8,
      lessonDurationMin: 45,
      maxBlockUnits: 4,
      studentStatus: 'active',
      trainingStatus: 'active',
      isActive: true,
      accountStatus: 'active',
      reminderEmailsEnabled: true,
      openForShortNotice: true,
      availabilityReminderOptIn: true,
      practicalExamStatus: 'none',
      practicalExamDate: null,
      practicalExamTime: null,
      practicalExamDurationMin: 90,
      practicalExamVisibleToStudent: true,
      estimatedRemainingRegularUnits: 12,
      examCountdownBufferDays: 2,
      examAutoAdjustWeeklyTarget: false,
      availabilities: [
        {
          id: 'av-stu-mon',
          studentId: STU_ID,
          dayOfWeek: 1,
          specificDate: null,
          startTime: '07:00',
          endTime: '20:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
      notes: null,
      nextLessonVehicle: {
        vehicleId: VEH_ID,
        vehicleCode: 'SR-SW 1',
        vehicleLabel: 'Golf Schalter',
        vehicleType: 'car_manual',
        secondaryVehicleId: null,
        secondaryVehicleCode: null,
        transmission: 'manual',
        reason: 'Standard',
        b197InManualPhase: false,
        nextLessonNumber: 3,
      },
    };

    const existing: PlannedRideDto[] = [
      {
        id: 'ex-1',
        instructorId: INST_ID,
        studentId: STU_ID,
        branchId: BRANCH_ID,
        vehicleId: VEH_ID,
        vehicleCode: 'SR-SW 1',
        transmission: 'manual',
        category: 'regular',
        date: '2026-12-07',
        startTime: '07:00',
        endTime: '13:00',
        durationMin: 360,
        pickupType: 'home',
        pickupLabel: 'Wohnort',
        pickupAddress: 'Bahnhofstr. 8',
        pickupLat: 48.882,
        pickupLng: 12.575,
        dropoffType: 'home',
        dropoffLabel: 'Wohnort',
        dropoffAddress: 'Bahnhofstr. 8',
        dropoffLat: 48.882,
        dropoffLng: 12.575,
        estimatedDeadheadMin: 0,
        estimatedDeadheadKm: 0,
        status: 'locked',
        source: 'manual',
      },
    ];
    const excessiveProposed: PlannedRideDto[] = [
      {
        ...existing[0],
        id: 'prop-1',
        startTime: '13:10',
        endTime: '15:40',
        durationMin: 150,
        status: 'draft',
        source: 'ai',
      },
    ];

    const issues = validateSchedulePlan(excessiveProposed, existing, {
      students: [student],
      vehicles,
      branches,
      workRules,
      blockedPeriods: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-07',
      targetInstructorId: INST_ID,
    });
    expect(issues.some((i) => i.code === 'FAHRLG_DAILY_LIMIT_EXCEEDED' && i.lessonId === 'prop-1')).toBe(true);
    expect(issues.some((i) => i.code === 'FAHRLG_BREAK_REQUIRED')).toBe(true);

    // Local optimizer must never exceed 495 min/day even on 13h workday with high demand across multiple students
    const optStudents: StudentDto[] = [1, 2, 3, 4].map((idx) => {
      const id = `33333333-3333-4333-8333-33333333330${idx}`;
      return {
        ...student,
        id,
        email: `lara-${idx}@schueler.de`,
        fullName: `Lara Schülerin ${idx}`,
        desiredLessonsPerWeek: 6,
        maxBlockUnits: 4,
        availabilities: [
          {
            id: `av-stu-${idx}-mon`,
            studentId: id,
            dayOfWeek: 1,
            specificDate: null,
            startTime: '07:00',
            endTime: '20:00',
            pickupOverrideAddress: null,
            isExclusion: false,
            note: null,
          },
        ],
      };
    });
    const optSession = createAnonymizationSession({
      branches,
      vehicles,
      students: optStudents,
      lockedLessons: [],
      workRules,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-07',
    });
    const optPlan = generateLocalHeuristicPlan({
      instructorId: INST_ID,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-07',
      students: optStudents,
      branches,
      vehicles,
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      session: optSession,
      planningOptions: {
        maxBlockUnits: 4,
        preferSpecialBlocks: false,
        enabledCategories: ['regular'],
      },
    });
    expect(optPlan.lessons.length).toBeGreaterThan(0);
    const totalDayMin = optPlan.lessons.reduce((sum, l) => sum + l.durationMin, 0);
    expect(totalDayMin).toBeLessThanOrEqual(495);
    const dayEval = evaluateInstructorDayFahrlg({
      instructorId: INST_ID,
      date: '2026-12-07',
      rides: optPlan.lessons.map((l) => ({ ...l, instructorId: INST_ID })),
    });
    expect(dayEval.limitExceeded).toBe(false);
    expect(dayEval.breakViolation).toBe(false);
  });
});
