import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutgoingEmailPayload } from '../services/mailer.js';
import type { LicenseClass, RideCategory, RideTransmissionType } from '../types.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-absence-series-v215!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-absence-series-v215!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';
process.env.SMTP_HOST = 'smtp.example.test';
process.env.SMTP_PORT = '587';
process.env.SMTP_FROM_EMAIL = 'noreply@fahrschulen-routepilot.de';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const BRANCH_ID = 'bbbb2222-2222-4222-8222-222222222222';
const INSTR_A1 = '11111111-1111-4111-8111-111111111111';
const INSTR_A2 = '22222222-2222-4222-8222-222222222222';
const STU_B = '33333333-3333-4333-8333-333333333331';
const STU_A_MOTO = '33333333-3333-4333-8333-333333333332';
const VEH_MANUAL = '44444444-4444-4444-8444-444444444441';
const VEH_MOTO = '44444444-4444-4444-8444-444444444442';

interface MemUser {
  id: string;
  school_id: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'student';
  full_name: string;
  short_code: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  license_class: LicenseClass;
  teaching_license_classes: LicenseClass[] | null;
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
  student_status: 'active' | 'paused' | 'completed';
  training_status: 'active' | 'paused' | 'passed' | 'archived';
  account_status: 'active';
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  notify_student_on_lesson_created: boolean;
  reminder_offset_hours: number;
  min_cancel_notice_hours: number;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  geocoding_status: string;
  default_branch_id: string | null;
  onboarding_completed_at: Date | null;
  allow_ride_buddy: boolean;
  theory_exam_passed: boolean;
  theory_exam_passed_date: string | null;
  basic_training_completed: boolean;
  exam_readiness_approved: boolean;
}

interface MemRide {
  id: string;
  school_id: string;
  instructor_id: string;
  original_instructor_id: string | null;
  created_by_user_id: string | null;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: RideTransmissionType;
  category: RideCategory;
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
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  billing_sync_status: string;
  counted_units: number;
  counted_category: string | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  signature_status: 'unsigned' | 'signed_in_car' | 'confirmed_via_portal';
  series_id: string | null;
  plan_batch_id: string | null;
  is_published: boolean;
  published_at: Date | null;
  buddy_handover_ride_id: string | null;
  was_manually_modified: boolean;
  ical_uid: string | null;
  ical_sequence: number;
  is_warm_up: boolean;
  created_at: Date;
  updated_at: Date;
}

interface MemSeries {
  id: string;
  school_id: string;
  instructor_id: string;
  student_id: string;
  vehicle_id: string | null;
  recurrence_interval_weeks: 1 | 2;
  weekday: number;
  start_time: string;
  duration_min: number;
  created_by_user_id: string | null;
  created_at: Date;
}

interface MemTimeBlock {
  id: string;
  school_id: string;
  instructor_id: string | null;
  branch_id: string | null;
  block_category: string;
  title: string;
  block_date: string;
  start_time: string;
  end_time: string;
  buffer_before_min: number;
  buffer_after_min: number;
  created_by_user_id: string | null;
  created_at: Date;
  updated_at: Date;
}

interface MemJob {
  id: string;
  job_type: string;
  idempotency_key: string;
  instructor_id: string;
  student_id: string;
  lesson_id: string | null;
  recipient_email: string;
  payload: Record<string, unknown>;
  scheduled_for: Date;
  next_attempt_at: Date;
  status: 'pending' | 'processing' | 'sent' | 'cancelled' | 'failed';
  attempts: number;
  max_attempts: number;
  sent_at: Date | null;
  last_error: string | null;
}

interface MemSavedLoc {
  id: string;
  student_id: string;
  label: string;
  category: string;
  street: string;
  postal_code: string;
  city: string;
  lat: number | null;
  lng: number | null;
  is_default: boolean;
}

const memDb = {
  users: [] as MemUser[],
  rides: [] as MemRide[],
  series: [] as MemSeries[],
  timeBlocks: [] as MemTimeBlock[],
  jobs: [] as MemJob[],
  savedLocations: [] as MemSavedLoc[],
  auditEvents: [] as string[],
};

const VEHICLES = [
  {
    id: VEH_MANUAL,
    school_id: SCHOOL_ID,
    instructor_id: INSTR_A1,
    code: 'SR-RP 10',
    label: 'VW Golf Schalter',
    vehicle_type: 'car_manual',
    transmission: 'manual',
    compatible_classes: ['B', 'B197', 'BE'],
    home_location: 'Filiale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: true,
    is_active: true,
    color: '#0f766e',
    availability_mode: 'always',
  },
  {
    id: VEH_MOTO,
    school_id: SCHOOL_ID,
    instructor_id: INSTR_A1,
    code: 'SR-RP M1',
    label: 'Yamaha MT-07',
    vehicle_type: 'motorcycle_a',
    transmission: 'manual',
    compatible_classes: ['A', 'A2', 'A1', 'AM'],
    home_location: 'Filiale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: false,
    is_active: true,
    color: '#2563eb',
    availability_mode: 'always',
  },
];

function normSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function projectRideRow(r: MemRide) {
  const inst = memDb.users.find((u) => u.id === r.instructor_id);
  const orig = r.original_instructor_id
    ? memDb.users.find((u) => u.id === r.original_instructor_id)
    : undefined;
  const stu = memDb.users.find((u) => u.id === r.student_id);
  const veh = VEHICLES.find((v) => v.id === r.vehicle_id);
  return {
    ...r,
    instructor_name: inst?.full_name ?? 'Fahrlehrer',
    original_instructor_name: orig?.full_name ?? null,
    student_name: stu?.full_name ?? 'Fahrschüler',
    student_email: stu?.email ?? null,
    student_license_class: stu?.license_class ?? 'B',
    vehicle_code: veh?.code ?? 'AUTO',
    vehicle_label: veh?.label ?? 'Schulfahrzeug',
    vehicle_type: veh?.vehicle_type ?? 'car_manual',
    secondary_vehicle_code: null,
    secondary_vehicle_type: null,
    branch_name: 'Hauptfiliale',
    created_by_name: inst?.full_name ?? null,
  };
}

async function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): Promise<{ rows: any[]; rowCount: number }> {
  const sql = normSql(rawSql);

  if (
    sql === 'BEGIN' ||
    sql === 'COMMIT' ||
    sql === 'ROLLBACK' ||
    sql.startsWith('SAVEPOINT ') ||
    sql.startsWith('RELEASE SAVEPOINT ') ||
    sql.startsWith('ROLLBACK TO SAVEPOINT ')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('INSERT INTO security_audit_logs')) {
    memDb.auditEvents.push(String(params[0]));
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM driving_schools WHERE id = $1')) {
    return {
      rows: [
        {
          id: SCHOOL_ID,
          name: 'Fahrschule RoutePilot Test',
          slug: 'test',
          fahrlg_max_daily_practical_minutes: 495,
          fahrlg_enforcement_mode: 'warn_only',
          fahrlg_count_practical_exams: true,
          fahrlg_mandatory_break_after_minutes: 360,
          fahrlg_mandatory_break_duration_minutes: 30,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT id, school_id, role, is_active FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ id: u.id, school_id: u.school_id, role: u.role, is_active: u.is_active }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('SELECT id, teaching_license_classes FROM users WHERE id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.users
      .filter((u) => ids.includes(u.id))
      .map((u) => ({ id: u.id, teaching_license_classes: u.teaching_license_classes }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id, original_instructor_id FROM planned_rides WHERE id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.rides
      .filter((r) => ids.includes(r.id))
      .map((r) => ({ id: r.id, original_instructor_id: r.original_instructor_id }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id, series_id FROM planned_rides WHERE id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.rides
      .filter((r) => ids.includes(r.id))
      .map((r) => ({ id: r.id, series_id: r.series_id }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id, full_name FROM users WHERE id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.users
      .filter((u) => ids.includes(u.id))
      .map((u) => ({ id: u.id, full_name: u.full_name }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id, onboarding_completed_at FROM users WHERE id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.users
      .filter((u) => ids.includes(u.id))
      .map((u) => ({ id: u.id, onboarding_completed_at: u.onboarding_completed_at }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM users') && sql.includes("role IN ('school_admin', 'instructor')")) {
    const schoolId = String(params[0]);
    const rows = memDb.users
      .filter((u) => u.school_id === schoolId && (u.role === 'school_admin' || u.role === 'instructor'))
      .map((u) => ({
        ...u,
        vehicle_count: u.id === INSTR_A1 ? 2 : 0,
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM users WHERE id = $1') && !sql.includes('UPDATE users')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (!u) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((x) => x.id === (u.primary_instructor_id ?? u.instructor_id));
    return {
      rows: [
        {
          ...u,
          school_name: 'Fahrschule RoutePilot Test',
          instructor_name: inst?.full_name ?? 'Max Ausfall',
          reminders_enabled: u.reminders_master_enabled,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM users u') && sql.includes('WHERE u.id = $1')) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        (!sql.includes("u.role = 'student'") || x.role === 'student'),
    );
    if (!u) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((x) => x.id === (u.primary_instructor_id ?? u.instructor_id));
    return {
      rows: [
        {
          ...u,
          school_name: 'Fahrschule RoutePilot Test',
          instructor_name: inst?.full_name ?? 'Max Ausfall',
          instructor_reminders_enabled: true,
          branch_name: 'Hauptfiliale',
          branch_street: 'Ludwigsplatz 1',
          branch_postal_code: '94315',
          branch_city: 'Straubing',
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM users u') && sql.includes("u.role = 'student'")) {
    const scope = String(params[0]);
    const rows = memDb.users
      .filter((u) => u.role === 'student' && (u.school_id === scope || u.instructor_id === scope))
      .map((u) => ({
        ...u,
        primary_instructor_name:
          memDb.users.find((x) => x.id === u.primary_instructor_id)?.full_name ?? 'Max Ausfall',
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT full_name FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ full_name: u.full_name }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET home_street = $1')) {
    const stu = memDb.users.find((u) => u.id === String(params[6]) && u.role === 'student');
    if (stu) {
      stu.home_street = String(params[0]);
      stu.home_postal_code = String(params[1]);
      stu.home_city = String(params[2]);
      stu.home_lat = (params[3] as number | null) ?? null;
      stu.home_lng = (params[4] as number | null) ?? null;
      stu.geocoding_status = String(params[5]);
    }
    return { rows: [], rowCount: stu ? 1 : 0 };
  }

  if (sql.startsWith('SELECT onboarding_completed_at FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ onboarding_completed_at: u.onboarding_completed_at }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('UPDATE users SET onboarding_completed_at =')) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        (!sql.includes("role = 'student'") || x.role === 'student'),
    );
    if (!u) return { rows: [], rowCount: 0 };
    if (!u.onboarding_completed_at) {
      u.onboarding_completed_at = new Date();
    }
    return {
      rows: [{ onboarding_completed_at: u.onboarding_completed_at }],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM student_saved_locations')) {
    const stuId = String(params[0]);
    const rows = memDb.savedLocations.filter((l) => l.student_id === stuId);
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO student_saved_locations')) {
    const id = randomUUID();
    const loc: MemSavedLoc = {
      id,
      student_id: String(params[0]),
      label: String(params[1] ?? 'Zuhause'),
      category: String(params[2] ?? 'home'),
      street: String(params[3] ?? ''),
      postal_code: String(params[4] ?? ''),
      city: String(params[5] ?? ''),
      lat: (params[6] as number | null) ?? null,
      lng: (params[7] as number | null) ?? null,
      is_default: true,
    };
    memDb.savedLocations.push(loc);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE student_saved_locations')) {
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM branches')) {
    return {
      rows: [
        {
          id: BRANCH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTR_A1,
          name: 'Hauptfiliale',
          street: 'Ludwigsplatz 1',
          postal_code: '94315',
          city: 'Straubing',
          lat: 48.881,
          lng: 12.573,
          is_default_start: true,
          is_active: true,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM vehicles') && sql.includes('SELECT')) {
    return { rows: VEHICLES.map((v) => ({ ...v })), rowCount: VEHICLES.length };
  }

  if (sql.includes('FROM work_rules')) {
    return {
      rows: [
        {
          instructor_id: INSTR_A1,
          start_time: '07:00',
          end_time: '20:00',
          active_days: [1, 2, 3, 4, 5],
          buffer_minutes: 15,
          vehicle_switch_buffer_minutes: 30,
          default_lesson_duration_min: 45,
          federal_state: 'BY',
          b197_manual_from_lesson: 11,
          b197_manual_lesson_count: 10,
          routing_settings: { geocodingMode: 'nominatim' },
          day_schedules: null,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('INSERT INTO schedule_time_blocks (')) {
    const id = randomUUID();
    const row: MemTimeBlock = {
      id,
      school_id: String(params[0]),
      instructor_id: (params[1] as string | null) ?? null,
      branch_id: null,
      block_category: 'absence_sick',
      title: String(params[2]),
      block_date: String(params[3]),
      start_time: String(params[4]),
      end_time: String(params[5]),
      buffer_before_min: 0,
      buffer_after_min: 0,
      created_by_user_id: (params[6] as string | null) ?? null,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.timeBlocks.push(row);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.includes('FROM schedule_time_blocks')) {
    const schoolId = String(params[0]);
    const rows = memDb.timeBlocks
      .filter((b) => b.school_id === schoolId)
      .map((b) => ({
        ...b,
        instructor_name: memDb.users.find((u) => u.id === b.instructor_id)?.full_name ?? null,
        branch_name: null,
      }));
    return { rows, rowCount: rows.length };
  }

  if (
    sql.includes('FROM blocked_periods') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.includes('FROM student_availabilities') ||
    sql.includes('FROM student_invites') ||
    sql.includes('FROM lesson_topic_templates') ||
    sql.includes('FROM special_locations') ||
    sql.includes('FROM vehicle_blocked_periods') ||
    sql.includes('FROM vehicle_availability_rules') ||
    sql.includes('FROM exam_sessions') ||
    sql.includes('FROM instructor_settings') ||
    sql.includes('FROM student_intensive_periods') ||
    sql.includes('FROM student_ride_buddies') ||
    sql.includes('FROM ai_planning_batches')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO ride_series (')) {
    const id = randomUUID();
    const s: MemSeries = {
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      student_id: String(params[2]),
      vehicle_id: (params[3] as string | null) ?? null,
      recurrence_interval_weeks: Number(params[4]) === 2 ? 2 : 1,
      weekday: Number(params[5]),
      start_time: String(params[6]),
      duration_min: Number(params[7]),
      created_by_user_id: (params[8] as string | null) ?? null,
      created_at: new Date(),
    };
    memDb.series.push(s);
    return { rows: [{ id, created_at: s.created_at }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE ride_series')) {
    const s = memDb.series.find((x) => x.id === String(params[4]));
    if (s) {
      s.vehicle_id = (params[0] as string | null) ?? null;
      s.weekday = Number(params[1]);
      s.start_time = String(params[2]);
      s.duration_min = Number(params[3]);
    }
    return { rows: [], rowCount: s ? 1 : 0 };
  }

  // Specific planned_rides FOR UPDATE in absence & series services
  if (sql.includes('FROM planned_rides r') && sql.includes('WHERE r.id = $1') && sql.includes('s.license_class AS student_license_class')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]) && x.school_id === String(params[1]));
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id)!;
    return {
      rows: [
        {
          ...r,
          student_name: stu.full_name,
          student_email: stu.email,
          student_license_class: stu.license_class,
          student_is_active: stu.is_active,
          student_account_status: stu.account_status,
          reminder_emails_enabled: stu.reminder_emails_enabled,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('WHERE id = $1 AND series_id = $2')) {
    const r = memDb.rides.find(
      (x) =>
        x.id === String(params[0]) &&
        x.series_id === String(params[1]) &&
        (x.school_id === String(params[2]) || x.instructor_id === String(params[2])),
    );
    return {
      rows: r ? [{ id: r.id, lesson_date: r.lesson_date, instructor_id: r.instructor_id, series_id: r.series_id }] : [],
      rowCount: r ? 1 : 0,
    };
  }

  if (
    sql.includes('FROM planned_rides') &&
    (sql.includes('WHERE series_id = $1') || sql.includes('WHERE r.series_id = $1')) &&
    (sql.includes('lesson_date >= $3::date') || sql.includes('r.lesson_date >= $3::date'))
  ) {
    const sid = String(params[0]);
    const scope = String(params[1]);
    const anchorDate = String(params[2]);
    const rows = memDb.rides
      .filter(
        (r) =>
          r.series_id === sid &&
          (r.school_id === scope || r.instructor_id === scope) &&
          r.lesson_date >= anchorDate,
      )
      .sort((a, b) => `${a.lesson_date}_${a.start_time}`.localeCompare(`${b.lesson_date}_${b.start_time}`))
      .map((r) => {
        const stu = memDb.users.find((u) => u.id === r.student_id)!;
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const veh = VEHICLES.find((v) => v.id === r.vehicle_id);
        return {
          ...r,
          student_name: stu.full_name,
          student_email: stu.email,
          student_is_active: stu.is_active,
          reminder_emails_enabled: stu.reminder_emails_enabled,
          instructor_name: inst?.full_name ?? 'Fahrlehrer',
          vehicle_code: veh?.code ?? null,
          vehicle_label: veh?.label ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  // Conflict & FahrlG checks
  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
    const scope = String(params[0]);
    const dates = params[1] as string[];
    const rows = memDb.rides
      .filter(
        (r) =>
          (r.school_id === scope || r.instructor_id === scope) &&
          dates.includes(r.lesson_date) &&
          !['cancelled', 'cancelled_by_student', 'cancelled_by_school', 'no_show'].includes(r.status),
      )
      .map(projectRideRow);
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('lesson_date = ANY($2::date[])')) {
    const instId = String(params[0]);
    const dates = params[1] as string[];
    const rows = memDb.rides.filter(
      (r) =>
        r.instructor_id === instId &&
        dates.includes(r.lesson_date) &&
        !['cancelled', 'cancelled_by_student', 'cancelled_by_school', 'no_show'].includes(r.status),
    );
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.student_id = $1')) {
    const stuId = String(params[0]);
    const rows = memDb.rides
      .filter((r) => r.student_id === stuId)
      .sort((a, b) => `${a.lesson_date}_${a.start_time}`.localeCompare(`${b.lesson_date}_${b.start_time}`))
      .map(projectRideRow);
    return { rows, rowCount: rows.length };
  }

  if (
    sql.includes('FROM planned_rides pr') &&
    (sql.includes('WHERE pr.instructor_id = $1') || sql.includes('WHERE (pr.school_id = $1'))
  ) {
    const scope = String(params[0]);
    const rows = memDb.rides
      .filter((r) => r.instructor_id === scope || r.school_id === scope)
      .sort((a, b) => `${a.lesson_date}_${a.start_time}`.localeCompare(`${b.lesson_date}_${b.start_time}`))
      .map(projectRideRow);
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO planned_rides (')) {
    const id = randomUUID();
    const ride: MemRide = {
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      original_instructor_id: null,
      created_by_user_id: (params[2] as string | null) ?? null,
      student_id: String(params[3]),
      branch_id: (params[4] as string | null) ?? null,
      vehicle_id: (params[5] as string | null) ?? null,
      secondary_vehicle_id: (params[6] as string | null) ?? null,
      transmission: String(params[7]) as RideTransmissionType,
      category: String(params[8]) as RideCategory,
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
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: String(params[23]),
      cancellation_reason: null,
      cancelled_at: null,
      billing_sync_status: 'pending',
      counted_units: 0,
      counted_category: null,
      ai_note: (params[24] as string | null) ?? null,
      source: 'manual',
      lesson_topic: (params[25] as string | null) ?? null,
      internal_notes: (params[26] as string | null) ?? null,
      signature_status: 'unsigned',
      series_id: (params[27] as string | null) ?? null,
      plan_batch_id: null,
      is_published: Boolean(params[28]),
      published_at: params[29] ? new Date(String(params[29])) : null,
      buddy_handover_ride_id: null,
      was_manually_modified: false,
      ical_uid: `ride-${id}@fahrschulen-routepilot.de`,
      ical_sequence: 0,
      is_warm_up: false,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.rides.push(ride);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith("UPDATE planned_rides SET status = 'cancelled_by_school'")) {
    const r = memDb.rides.find((x) => x.id === String(params[1]));
    if (r) {
      r.status = 'cancelled_by_school';
      r.cancellation_reason = String(params[0]);
      r.cancelled_at = new Date();
      r.was_manually_modified = true;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET instructor_id = $1, original_instructor_id =')) {
    const r = memDb.rides.find((x) => x.id === String(params[5]));
    if (r) {
      r.instructor_id = String(params[0]);
      r.original_instructor_id = r.original_instructor_id ?? String(params[1]);
      r.vehicle_id = (params[2] as string | null) ?? null;
      r.secondary_vehicle_id = (params[3] as string | null) ?? null;
      r.transmission = String(params[4]) as RideTransmissionType;
      r.was_manually_modified = true;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET student_id = $1, branch_id = $2')) {
    const r = memDb.rides.find((x) => x.id === String(params[24]));
    if (r) {
      r.student_id = String(params[0]);
      r.branch_id = (params[1] as string | null) ?? null;
      r.vehicle_id = (params[2] as string | null) ?? null;
      r.secondary_vehicle_id = (params[3] as string | null) ?? null;
      r.transmission = String(params[4]) as RideTransmissionType;
      r.category = String(params[5]) as RideCategory;
      r.lesson_date = String(params[6]);
      r.start_time = String(params[7]);
      r.end_time = String(params[8]);
      r.duration_min = Number(params[9]);
      r.status = String(params[20]);
      r.lesson_topic = (params[22] as string | null) ?? null;
      r.was_manually_modified = true;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET status = $1, cancellation_reason = $2')) {
    const r = memDb.rides.find((x) => x.id === String(params[2]));
    if (r) {
      r.status = String(params[0]);
      r.cancellation_reason = String(params[1]);
      r.cancelled_at = new Date();
      r.was_manually_modified = true;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('DELETE FROM planned_rides WHERE id = $1')) {
    const idx = memDb.rides.findIndex((x) => x.id === String(params[0]));
    if (idx >= 0) memDb.rides.splice(idx, 1);
    return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'")) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO notification_jobs')) {
    let job: MemJob | null = null;
    if (sql.includes("'ride_cancelled_notice'")) {
      const hasLessonParam = params.length >= 7;
      const when = new Date(String(params[hasLessonParam ? 6 : 5]));
      job = {
        id: randomUUID(),
        job_type: 'ride_cancelled_notice',
        idempotency_key: String(params[0]),
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: hasLessonParam ? ((params[3] as string | null) ?? null) : null,
        recipient_email: String(params[hasLessonParam ? 4 : 3]),
        payload: JSON.parse(String(params[hasLessonParam ? 5 : 4])),
        scheduled_for: when,
        next_attempt_at: when,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        sent_at: null,
        last_error: null,
      };
    } else if (sql.includes("'ride_reassigned_notice'")) {
      const when = new Date(String(params[6]));
      job = {
        id: randomUUID(),
        job_type: 'ride_reassigned_notice',
        idempotency_key: String(params[0]),
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: (params[3] as string | null) ?? null,
        recipient_email: String(params[4]),
        payload: JSON.parse(String(params[5])),
        scheduled_for: when,
        next_attempt_at: when,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        sent_at: null,
        last_error: null,
      };
    } else if (sql.includes("'ride_created_notice'")) {
      const when = new Date(String(params[6]));
      job = {
        id: randomUUID(),
        job_type: 'ride_created_notice',
        idempotency_key: String(params[0]),
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: (params[3] as string | null) ?? null,
        recipient_email: String(params[4]),
        payload: JSON.parse(String(params[5])),
        scheduled_for: when,
        next_attempt_at: when,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        sent_at: null,
        last_error: null,
      };
    }
    if (job && !memDb.jobs.some((j) => j.idempotency_key === job!.idempotency_key)) {
      memDb.jobs.push(job);
    }
    return { rows: job ? [{ id: job.id }] : [], rowCount: job ? 1 : 0 };
  }

  if (sql.includes('FROM notification_jobs') && sql.includes("status = 'pending'")) {
    const cutoffMs = params[0] ? new Date(String(params[0])).getTime() : Date.now();
    const rows = memDb.jobs
      .filter((j) => j.status === 'pending' && j.next_attempt_at.getTime() <= cutoffMs)
      .map((j) => ({ ...j }));
    return { rows, rowCount: rows.length };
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
      j.sent_at = new Date();
      j.attempts += 1;
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => ({
  getPool: () => ({
    query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
  }),
  withTransaction: async <T>(
    fn: (client: {
      query: (sql: string, params?: unknown[]) => Promise<ReturnType<typeof runMockQuery>>;
    }) => Promise<T>,
  ) =>
    fn({
      query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
    }),
  closePool: async () => undefined,
  runMigrations: async () => [],
  checkDatabaseHealth: async () => true,
}));

vi.mock('../services/routing.js', async () => {
  const actual = await vi.importActual<typeof import('../services/routing.js')>('../services/routing.js');
  return {
    ...actual,
    geocodeAddressServer: vi.fn(async () => ({ lat: 48.8842, lng: 12.5799 })),
  };
});

const { createApp } = await import('../app.js');
const { signJwt } = await import('../services/crypto.js');
const { setMailSenderForTest } = await import('../services/mailer.js');
const { processDueNotificationJobs } = await import('../services/notifications.js');
const { normalizeAbsenceWindow, isVehicleCompatibleForRide } = await import(
  '../services/instructorAbsence.js'
);
const { generateSeriesOccurrenceDates } = await import('../services/rideSeries.js');

function resetDb() {
  memDb.rides = [];
  memDb.series = [];
  memDb.timeBlocks = [];
  memDb.jobs = [];
  memDb.savedLocations = [];
  memDb.auditEvents = [];
  memDb.users = [
    {
      id: INSTR_A1,
      school_id: SCHOOL_ID,
      email: 'max@fahrschule.de',
      role: 'school_admin',
      full_name: 'Max Ausfall',
      short_code: 'MA',
      instructor_id: null,
      primary_instructor_id: null,
      license_class: 'B',
      teaching_license_classes: null,
      lesson_duration_min: 45,
      desired_lessons_per_week: 0,
      completed_lessons_count: 0,
      completed_regular_units: 0,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 0,
      b197_switch_at_lesson: null,
      student_status: 'active',
      training_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: true,
      reminder_offset_hours: 12,
      min_cancel_notice_hours: 24,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Ringstr. 1',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.882,
      home_lng: 12.575,
      geocoding_status: 'resolved',
      default_branch_id: BRANCH_ID,
      onboarding_completed_at: null,
      allow_ride_buddy: true,
      theory_exam_passed: false,
      theory_exam_passed_date: null,
      basic_training_completed: false,
      exam_readiness_approved: false,
    },
    {
      id: INSTR_A2,
      school_id: SCHOOL_ID,
      email: 'lisa@fahrschule.de',
      role: 'instructor',
      full_name: 'Lisa Vertretung',
      short_code: 'LV',
      instructor_id: null,
      primary_instructor_id: null,
      license_class: 'B',
      teaching_license_classes: ['B', 'B197'],
      lesson_duration_min: 45,
      desired_lessons_per_week: 0,
      completed_lessons_count: 0,
      completed_regular_units: 0,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 0,
      b197_switch_at_lesson: null,
      student_status: 'active',
      training_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: true,
      reminder_offset_hours: 12,
      min_cancel_notice_hours: 24,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Ringstr. 2',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.882,
      home_lng: 12.575,
      geocoding_status: 'resolved',
      default_branch_id: BRANCH_ID,
      onboarding_completed_at: null,
      allow_ride_buddy: true,
      theory_exam_passed: false,
      theory_exam_passed_date: null,
      basic_training_completed: false,
      exam_readiness_approved: false,
    },
    {
      id: STU_B,
      school_id: SCHOOL_ID,
      email: 'ben@example.de',
      role: 'student',
      full_name: 'Ben Schüler',
      short_code: 'BS',
      instructor_id: INSTR_A1,
      primary_instructor_id: INSTR_A1,
      license_class: 'B',
      teaching_license_classes: null,
      lesson_duration_min: 45,
      desired_lessons_per_week: 2,
      completed_lessons_count: 2,
      completed_regular_units: 2,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 8,
      b197_switch_at_lesson: null,
      student_status: 'active',
      training_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: true,
      reminder_offset_hours: 12,
      min_cancel_notice_hours: 24,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Hauptstr. 1',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.881,
      home_lng: 12.574,
      geocoding_status: 'resolved',
      default_branch_id: BRANCH_ID,
      onboarding_completed_at: null,
      allow_ride_buddy: true,
      theory_exam_passed: false,
      theory_exam_passed_date: null,
      basic_training_completed: false,
      exam_readiness_approved: false,
    },
    {
      id: STU_A_MOTO,
      school_id: SCHOOL_ID,
      email: 'mio.moto@example.de',
      role: 'student',
      full_name: 'Mio Motorrad',
      short_code: 'MM',
      instructor_id: INSTR_A1,
      primary_instructor_id: INSTR_A1,
      license_class: 'A',
      teaching_license_classes: null,
      lesson_duration_min: 45,
      desired_lessons_per_week: 1,
      completed_lessons_count: 1,
      completed_regular_units: 1,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 6,
      b197_switch_at_lesson: null,
      student_status: 'active',
      training_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: true,
      reminder_offset_hours: 12,
      min_cancel_notice_hours: 24,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Bergweg 3',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.883,
      home_lng: 12.576,
      geocoding_status: 'resolved',
      default_branch_id: BRANCH_ID,
      onboarding_completed_at: null,
      allow_ride_buddy: true,
      theory_exam_passed: false,
      theory_exam_passed_date: null,
      basic_training_completed: false,
      exam_readiness_approved: false,
    },
  ];
}

describe('v2.15.0 Absence Reassignment, Recurring Ride Series & Student Onboarding', () => {
  const sentEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    resetDb();
    sentEmails.length = 0;
    setMailSenderForTest(async (payload) => {
      sentEmails.push(payload);
    });
  });

  it('normalizes absence windows, checks vehicle/transmission compatibility, and generates up to 12 series dates', () => {
    const win = normalizeAbsenceWindow({
      startDate: '2099-07-10',
      endDate: '2099-07-11',
      startTime: '08:00',
      endTime: '17:00',
    });
    expect(win).toEqual({
      startDate: '2099-07-10',
      endDate: '2099-07-11',
      startTime: '08:00',
      endTime: '17:00',
    });

    const manualVeh = {
      id: VEH_MANUAL,
      instructorId: INSTR_A1,
      code: 'SR-RP 10',
      label: 'Golf',
      vehicleType: 'car_manual' as const,
      transmission: 'manual' as const,
      compatibleClasses: ['B', 'B197', 'BE'] as LicenseClass[],
      homeLocation: 'Filiale',
      homeBranchId: BRANCH_ID,
      usedPrivately: false,
      isDefaultForTransmission: true,
      isActive: true,
    };
    expect(
      isVehicleCompatibleForRide({
        vehicle: manualVeh,
        studentLicenseClass: 'B',
        requiredTransmission: 'manual',
        category: 'regular',
      }),
    ).toBe(true);
    expect(
      isVehicleCompatibleForRide({
        vehicle: manualVeh,
        studentLicenseClass: 'A',
        requiredTransmission: 'manual',
        category: 'regular',
      }),
    ).toBe(false);

    const biWeekly = generateSeriesOccurrenceDates({
      startDate: '2099-08-03',
      recurrenceIntervalWeeks: 2,
      occurrencesCount: 15,
    });
    expect(biWeekly).toHaveLength(12);
    expect(biWeekly[0]).toBe('2099-08-03');
    expect(biWeekly[1]).toBe('2099-08-17');
  });

  it('previews and applies instructor absence (reassign + school-cancel + absence_sick block + notifications)', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: INSTR_A1, role: 'school_admin', email: 'max@fahrschule.de' });

    const rideBId = randomUUID();
    const rideMotoId = randomUUID();
    memDb.rides.push(
      {
        id: rideBId,
        school_id: SCHOOL_ID,
        instructor_id: INSTR_A1,
        original_instructor_id: null,
        created_by_user_id: INSTR_A1,
        student_id: STU_B,
        branch_id: BRANCH_ID,
        vehicle_id: VEH_MANUAL,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_topic: 'Abbiegen',
        internal_notes: null,
        lesson_date: '2099-07-10',
        start_time: '09:00',
        end_time: '09:45',
        duration_min: 45,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Hauptstr. 1, 94315 Straubing',
        pickup_lat: 48.881,
        pickup_lng: 12.574,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Hauptstr. 1, 94315 Straubing',
        dropoff_lat: 48.881,
        dropoff_lng: 12.574,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'locked',
        cancellation_reason: null,
        cancelled_at: null,
        billing_sync_status: 'pending',
        counted_units: 0,
        counted_category: null,
        ai_note: null,
        source: 'manual',
        signature_status: 'unsigned',
        series_id: null,
        plan_batch_id: null,
        is_published: true,
        published_at: new Date(),
        buddy_handover_ride_id: null,
        was_manually_modified: false,
        ical_uid: null,
        ical_sequence: 0,
        is_warm_up: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: rideMotoId,
        school_id: SCHOOL_ID,
        instructor_id: INSTR_A1,
        original_instructor_id: null,
        created_by_user_id: INSTR_A1,
        student_id: STU_A_MOTO,
        branch_id: BRANCH_ID,
        vehicle_id: VEH_MOTO,
        secondary_vehicle_id: VEH_MANUAL,
        transmission: 'manual',
        category: 'regular',
        lesson_topic: 'Grundfahraufgaben',
        internal_notes: null,
        lesson_date: '2099-07-10',
        start_time: '11:00',
        end_time: '11:45',
        duration_min: 45,
        pickup_type: 'branch',
        pickup_label: 'Hauptfiliale',
        pickup_address: 'Ludwigsplatz 1, 94315 Straubing',
        pickup_lat: 48.881,
        pickup_lng: 12.573,
        dropoff_type: 'branch',
        dropoff_label: 'Hauptfiliale',
        dropoff_address: 'Ludwigsplatz 1, 94315 Straubing',
        dropoff_lat: 48.881,
        dropoff_lng: 12.573,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'confirmed',
        cancellation_reason: null,
        cancelled_at: null,
        billing_sync_status: 'pending',
        counted_units: 0,
        counted_category: null,
        ai_note: null,
        source: 'manual',
        signature_status: 'unsigned',
        series_id: null,
        plan_batch_id: null,
        is_published: true,
        published_at: new Date(),
        buddy_handover_ride_id: null,
        was_manually_modified: false,
        ical_uid: null,
        ical_sequence: 0,
        is_warm_up: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
    );

    const previewRes = await app.inject({
      method: 'POST',
      url: `/api/instructors/${INSTR_A1}/absence-preview`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        startDate: '2099-07-10',
        endDate: '2099-07-10',
        startTime: '06:00',
        endTime: '22:00',
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const previewJson = previewRes.json();
    expect(previewJson.summary.totalAffectedCount).toBe(2);
    expect(previewJson.summary.reassignableCount).toBe(1);
    expect(previewJson.summary.withoutCandidateCount).toBe(1);

    const rideBPreview = previewJson.affectedRides.find((r: any) => r.rideId === rideBId);
    expect(rideBPreview.recommendedSubstituteId).toBe(INSTR_A2);
    expect(rideBPreview.candidates[0].eligible).toBe(true);
    expect(rideBPreview.candidates[0].fahrlgOk).toBe(true);

    const rideMotoPreview = previewJson.affectedRides.find((r: any) => r.rideId === rideMotoId);
    expect(rideMotoPreview.recommendedSubstituteId).toBeNull();
    expect(rideMotoPreview.candidates[0].eligible).toBe(false);
    expect(rideMotoPreview.candidates[0].licenseClassCompatible).toBe(false);

    const applyRes = await app.inject({
      method: 'POST',
      url: `/api/instructors/${INSTR_A1}/absence-apply`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        startDate: '2099-07-10',
        endDate: '2099-07-10',
        startTime: '06:00',
        endTime: '22:00',
        studentNote: 'Krankheitsbedingter Ausfall',
        blockTitle: 'Krankheitsbedingter Ausfall',
        createAbsenceBlock: true,
        notifyStudents: true,
        decisions: [
          {
            rideId: rideBId,
            action: 'reassign',
            substituteInstructorId: INSTR_A2,
            vehicleId: VEH_MANUAL,
          },
          {
            rideId: rideMotoId,
            action: 'cancel_by_school',
          },
        ],
      },
    });
    expect(applyRes.statusCode).toBe(200);
    const applyJson = applyRes.json();
    expect(applyJson.reassignedCount).toBe(1);
    expect(applyJson.cancelledCount).toBe(1);
    expect(applyJson.createdAbsenceBlocksCount).toBe(1);
    expect(applyJson.notificationsQueued).toBe(2);

    const updatedRideB = memDb.rides.find((r) => r.id === rideBId)!;
    expect(updatedRideB.instructor_id).toBe(INSTR_A2);
    expect(updatedRideB.original_instructor_id).toBe(INSTR_A1);

    const updatedRideMoto = memDb.rides.find((r) => r.id === rideMotoId)!;
    expect(updatedRideMoto.status).toBe('cancelled_by_school');

    expect(memDb.timeBlocks).toHaveLength(1);
    expect(memDb.timeBlocks[0].block_category).toBe('absence_sick');
    expect(memDb.timeBlocks[0].instructor_id).toBe(INSTR_A1);

    await processDueNotificationJobs({
      now: new Date(Date.now() + 5_000),
      batchDelayMs: 0,
    });
    await vi.waitFor(() => {
      expect(sentEmails.length).toBe(2);
    });
    const reassignMail = sentEmails.find((e) => e.to === 'ben@example.de');
    expect(reassignMail).toBeDefined();
    expect(reassignMail!.subject).toContain('Vertretung');
    expect(reassignMail!.attachments?.length ?? 0).toBeGreaterThan(0);

    const cancelMail = sentEmails.find((e) => e.to === 'mio.moto@example.de');
    expect(cancelMail).toBeDefined();
    expect(cancelMail!.subject).toContain('Ausfallbedingte Terminabsage');
    expect(cancelMail!.text).toContain('nicht angelastet');

    await app.close();
  });

  it('previews, creates, updates (this_and_future), and school-cancels recurring ride series while protecting signed rides', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: INSTR_A1, role: 'school_admin', email: 'max@fahrschule.de' });

    // Seed conflict on week 2 (2099-08-10 at 14:00-14:45)
    memDb.rides.push({
      id: randomUUID(),
      school_id: SCHOOL_ID,
      instructor_id: INSTR_A1,
      original_instructor_id: null,
      created_by_user_id: INSTR_A1,
      student_id: STU_A_MOTO,
      branch_id: BRANCH_ID,
      vehicle_id: VEH_MOTO,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Blockiert Woche 2',
      internal_notes: null,
      lesson_date: '2099-08-10',
      start_time: '14:00',
      end_time: '14:45',
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Bergweg 3',
      pickup_lat: 48.883,
      pickup_lng: 12.576,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Bergweg 3',
      dropoff_lat: 48.883,
      dropoff_lng: 12.576,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'locked',
      cancellation_reason: null,
      cancelled_at: null,
      billing_sync_status: 'pending',
      counted_units: 0,
      counted_category: null,
      ai_note: null,
      source: 'manual',
      signature_status: 'unsigned',
      series_id: null,
      plan_batch_id: null,
      is_published: true,
      published_at: new Date(),
      buddy_handover_ride_id: null,
      was_manually_modified: false,
      ical_uid: null,
      ical_sequence: 0,
      is_warm_up: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/rides/series/preview',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        studentId: STU_B,
        vehicleId: VEH_MANUAL,
        category: 'regular',
        startDate: '2099-08-03',
        startTime: '14:00',
        endTime: '14:45',
        recurrenceIntervalWeeks: 1,
        occurrencesCount: 4,
        pickupType: 'home',
        dropoffType: 'home',
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const previewJson = previewRes.json();
    expect(previewJson.totalCount).toBe(4);
    expect(previewJson.conflictFreeCount).toBe(3);
    expect(previewJson.occurrences[1].date).toBe('2099-08-10');
    expect(previewJson.occurrences[1].hasConflict).toBe(true);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rides/series',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        studentId: STU_B,
        vehicleId: VEH_MANUAL,
        category: 'regular',
        startDate: '2099-08-03',
        startTime: '14:00',
        endTime: '14:45',
        recurrenceIntervalWeeks: 1,
        occurrencesCount: 4,
        selectedDates: ['2099-08-03', '2099-08-17', '2099-08-24'],
        pickupType: 'home',
        dropoffType: 'home',
        isLocked: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdJson = createRes.json();
    expect(createdJson.createdCount).toBe(3);
    const seriesId = createdJson.series.id as string;
    const seriesRideIds = createdJson.createdRideIds as string[];
    expect(seriesRideIds).toHaveLength(3);

    // Mark 3rd occurrence completed & signed -> must remain protected
    const thirdRide = memDb.rides.find((r) => r.id === seriesRideIds[2])!;
    thirdRide.signature_status = 'signed_in_car';
    thirdRide.status = 'completed';

    const updateRes = await app.inject({
      method: 'PUT',
      url: `/api/rides/series/${seriesId}/future`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        anchorRideId: seriesRideIds[0],
        studentId: STU_B,
        vehicleId: VEH_MANUAL,
        category: 'regular',
        date: '2099-08-03',
        startTime: '15:00',
        endTime: '15:45',
        pickupType: 'home',
        dropoffType: 'home',
        lessonTopic: 'Autobahn Vorbereitung',
        status: 'locked',
      },
    });
    expect(updateRes.statusCode).toBe(200);
    const updateJson = updateRes.json();
    expect(updateJson.updatedCount).toBe(2);
    expect(updateJson.skippedSignedCount).toBe(1);
    expect(memDb.rides.find((r) => r.id === seriesRideIds[0])!.start_time).toBe('15:00');
    expect(memDb.rides.find((r) => r.id === seriesRideIds[2])!.start_time).toBe('14:00');

    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/rides/series/${seriesId}/cancel-future`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        anchorRideId: seriesRideIds[0],
        mode: 'cancel',
        cancelStatus: 'cancelled_by_school',
        reason: 'Kursplan geändert',
        notifyStudent: false,
      },
    });
    expect(cancelRes.statusCode).toBe(200);
    const cancelJson = cancelRes.json();
    expect(cancelJson.cancelledCount).toBe(2);
    expect(cancelJson.skippedSignedCount).toBe(1);
    expect(memDb.rides.find((r) => r.id === seriesRideIds[0])!.status).toBe('cancelled_by_school');
    expect(memDb.rides.find((r) => r.id === seriesRideIds[2])!.status).toBe('completed');

    await app.close();
  });

  it('completes 3-step student onboarding (home-address + completion timestamp visible to student & instructor)', async () => {
    const app = await createApp();
    const stuToken = signJwt({ sub: STU_B, role: 'student', email: 'ben@example.de' });
    const instToken = signJwt({ sub: INSTR_A1, role: 'school_admin', email: 'max@fahrschule.de' });

    const initialMe = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(initialMe.statusCode).toBe(200);
    expect(initialMe.json().profile.onboardingCompletedAt).toBeNull();
    expect(initialMe.json().profile.homeAddress.lat).toBeCloseTo(48.881);

    const addrRes = await app.inject({
      method: 'PATCH',
      url: '/api/student/home-address',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: {
        street: 'Theresienplatz 12',
        postalCode: '94315',
        city: 'Straubing',
      },
    });
    expect(addrRes.statusCode).toBe(200);
    expect(addrRes.json().homeAddress.street).toBe('Theresienplatz 12');
    expect(addrRes.json().homeAddress.lat).toBeCloseTo(48.8842);

    const doneRes = await app.inject({
      method: 'POST',
      url: '/api/student/onboarding/complete',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(doneRes.statusCode).toBe(200);
    expect(typeof doneRes.json().onboardingCompletedAt).toBe('string');

    const finalMe = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(finalMe.statusCode).toBe(200);
    expect(finalMe.json().profile.onboardingCompletedAt).toBeTruthy();

    const wsRes = await app.inject({
      method: 'GET',
      url: '/api/instructor/workspace',
      headers: { authorization: `Bearer ${instToken}` },
    });
    expect(wsRes.statusCode).toBe(200);
    const ben = wsRes.json().students.find((s: any) => s.id === STU_B);
    expect(ben.onboardingCompletedAt).toBeTruthy();

    await app.close();
  });

  it('exposes and completes universal onboardingCompletedAt via /api/auth/me and /api/auth/onboarding/complete for school_admin and instructor', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: INSTR_A1, role: 'school_admin', email: 'max@fahrschule.de' });
    const instToken = signJwt({ sub: INSTR_A2, role: 'instructor', email: 'lisa@fahrschule.de' });

    const initialAdminMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(initialAdminMe.statusCode).toBe(200);
    expect(initialAdminMe.json().user.onboardingCompletedAt).toBeNull();

    const initialInstMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${instToken}` },
    });
    expect(initialInstMe.statusCode).toBe(200);
    expect(initialInstMe.json().user.onboardingCompletedAt).toBeNull();

    const completeAdmin = await app.inject({
      method: 'POST',
      url: '/api/auth/onboarding/complete',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(completeAdmin.statusCode).toBe(200);
    expect(typeof completeAdmin.json().onboardingCompletedAt).toBe('string');
    expect(memDb.auditEvents).toContain('USER_ONBOARDING_COMPLETED');

    const updatedAdminMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(updatedAdminMe.json().user.onboardingCompletedAt).toBeTruthy();

    const stillOpenInstMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${instToken}` },
    });
    expect(stillOpenInstMe.json().user.onboardingCompletedAt).toBeNull();

    await app.close();
  });
});
