import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LicenseClass, RideCategory, RideTransmissionType, StudentDto, BranchDto, VehicleDto, WorkRulesDto } from '../types.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-m2-series-prefs-test!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-m2-series-prefs!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const BRANCH_ID = 'bbbb2222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_ID = '22222222-2222-4222-8222-222222222222';
const STU_ID = '33333333-3333-4333-8333-333333333331';
const OTHER_STU_ID = '33333333-3333-4333-8333-333333333332';
const VEH_ID = '44444444-4444-4444-8444-444444444441';

interface MemUser {
  id: string;
  school_id: string;
  email: string;
  password_hash: string | null;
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
  vehicle_override_id: string | null;
  secondary_vehicle_override_id: string | null;
  transmission_override: 'manual' | 'automatic' | null;
  student_status: 'active' | 'paused' | 'completed';
  training_status: 'active' | 'paused' | 'passed' | 'archived';
  account_status: 'active';
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  notify_student_on_lesson_created: boolean;
  min_cancel_notice_hours: number;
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
  pickup_location_type: string;
  pickup_location_id: string | null;
  pickup_adhoc_address: string | null;
  pickup_adhoc_lat: number | null;
  pickup_adhoc_lng: number | null;
  dropoff_location_type: string;
  dropoff_location_id: string | null;
  dropoff_adhoc_address: string | null;
  dropoff_adhoc_lat: number | null;
  dropoff_adhoc_lng: number | null;
  is_exclusion: boolean;
  priority: 'preferred' | 'available' | 'blocked';
  valid_from: string | null;
  valid_until: string | null;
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
  transmission: RideTransmissionType;
  category: RideCategory;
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
  ai_note: string | null;
  source: 'manual' | 'ai';
  lesson_topic: string | null;
  internal_notes: string | null;
  signature_status: 'unsigned';
  series_id: string | null;
  is_published: boolean;
  published_at: Date | null;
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
  weekdays?: number[];
  occurrences_count?: number | null;
  until_date?: string | null;
  start_time: string;
  duration_min: number;
  created_by_user_id: string | null;
  created_at: Date;
}

const memDb = {
  allowStudentPreferredSlots: true,
  federalState: 'BY',
  users: [] as MemUser[],
  availabilities: [] as MemAvailability[],
  rides: [] as MemRide[],
  series: [] as MemSeries[],
  auditEvents: [] as string[],
};

const VEHICLES = [
  {
    id: VEH_ID,
    school_id: SCHOOL_ID,
    instructor_id: ADMIN_ID,
    code: 'M-100',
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
];

function normSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function projectRideRow(r: MemRide) {
  const inst = memDb.users.find((u) => u.id === r.instructor_id);
  const stu = memDb.users.find((u) => u.id === r.student_id);
  const veh = VEHICLES.find((v) => v.id === r.vehicle_id);
  return {
    ...r,
    instructor_name: inst?.full_name ?? 'Max Lehrer',
    student_name: stu?.full_name ?? 'Schüler',
    student_email: stu?.email ?? null,
    student_license_class: stu?.license_class ?? 'B',
    vehicle_code: veh?.code ?? 'M-100',
    vehicle_label: veh?.label ?? 'VW Golf Schalter',
    vehicle_type: veh?.vehicle_type ?? 'car_manual',
    secondary_vehicle_code: null,
    secondary_vehicle_type: null,
    branch_name: 'Hauptfiliale',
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
    sql.startsWith('ROLLBACK TO SAVEPOINT ') ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.includes('INSERT INTO security_audit_logs')) {
    memDb.auditEvents.push(String(params[0]));
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT allow_student_preferred_slots FROM driving_schools WHERE id = $1')) {
    return {
      rows: [{ allow_student_preferred_slots: memDb.allowStudentPreferredSlots }],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE driving_schools SET allow_student_preferred_slots = $1')) {
    memDb.allowStudentPreferredSlots = Boolean(params[0]);
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM driving_schools WHERE id = $1')) {
    return {
      rows: [
        {
          id: SCHOOL_ID,
          name: 'Fahrschulen RoutePilot Test',
          address: 'Marienplatz 1, 80331 München',
          dpa_accepted_at: null,
          dpa_version: null,
          created_at: '2025-01-01T00:00:00.000Z',
          fahrlg_max_daily_practical_minutes: 495,
          fahrlg_enforcement_mode: 'warn_only',
          fahrlg_count_practical_exams: true,
          fahrlg_mandatory_break_after_minutes: 360,
          fahrlg_mandatory_break_duration_minutes: 30,
          allow_student_preferred_slots: memDb.allowStudentPreferredSlots,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschulen RoutePilot Test' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('SELECT id, school_id, role, is_active FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ id: u.id, school_id: u.school_id, role: u.role, is_active: u.is_active }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (
    sql.includes("FROM users WHERE id = $1 AND role IN ('school_admin', 'instructor')") ||
    sql.includes("FROM users WHERE id = $1 AND school_id = $2 AND role IN ('school_admin', 'instructor')")
  ) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ school_id: u.school_id }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes('FROM users') && sql.includes('WHERE id = $1') && sql.includes("role = 'student'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]) && x.role === 'student');
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes('FROM users u') && sql.includes('WHERE u.id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (!u) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((x) => x.id === (u.primary_instructor_id ?? u.instructor_id));
    return {
      rows: [
        {
          ...u,
          school_name: 'Fahrschulen RoutePilot Test',
          instructor_name: inst?.full_name ?? 'Max Lehrer',
          instructor_reminders_enabled: true,
          branch_name: 'Hauptfiliale',
          branch_street: 'Marienplatz 1',
          branch_postal_code: '80331',
          branch_city: 'München',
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
        primary_instructor_name: 'Max Lehrer',
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT full_name FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ full_name: u.full_name }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET') && sql.includes('WHERE id = $1')) {
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM student_availabilities WHERE student_id = $1')) {
    const stuId = String(params[0]);
    memDb.availabilities = memDb.availabilities.filter((a) => a.student_id !== stuId);
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO student_availabilities (')) {
    const hasPriority = sql.includes('priority, valid_from, valid_until');
    const row: MemAvailability = hasPriority
      ? {
          id: randomUUID(),
          student_id: String(params[0]),
          day_of_week: (params[1] as number | null) ?? null,
          specific_date: (params[2] as string | null) ?? null,
          start_time: String(params[3]),
          end_time: String(params[4]),
          pickup_override_address: (params[5] as string | null) ?? null,
          is_exclusion: Boolean(params[6]),
          note: (params[7] as string | null) ?? null,
          pickup_override_lat: (params[8] as number | null) ?? null,
          pickup_override_lng: (params[9] as number | null) ?? null,
          pickup_location_type: String(params[10] ?? 'student_location'),
          pickup_location_id: (params[11] as string | null) ?? null,
          pickup_adhoc_address: (params[12] as string | null) ?? null,
          pickup_adhoc_lat: (params[13] as number | null) ?? null,
          pickup_adhoc_lng: (params[14] as number | null) ?? null,
          dropoff_location_type: String(params[15] ?? 'same_as_pickup'),
          dropoff_location_id: (params[16] as string | null) ?? null,
          dropoff_adhoc_address: (params[17] as string | null) ?? null,
          dropoff_adhoc_lat: (params[18] as number | null) ?? null,
          dropoff_adhoc_lng: (params[19] as number | null) ?? null,
          priority: (params[20] as 'preferred' | 'available' | 'blocked') ?? 'available',
          valid_from: (params[21] as string | null) ?? null,
          valid_until: (params[22] as string | null) ?? null,
        }
      : {
          id: randomUUID(),
          student_id: String(params[0]),
          day_of_week: (params[1] as number | null) ?? null,
          specific_date: (params[2] as string | null) ?? null,
          start_time: String(params[3]),
          end_time: String(params[4]),
          pickup_override_address: (params[5] as string | null) ?? null,
          is_exclusion: Boolean(params[6]),
          note: (params[7] as string | null) ?? null,
          pickup_override_lat: (params[8] as number | null) ?? null,
          pickup_override_lng: (params[9] as number | null) ?? null,
          pickup_location_type: 'student_location',
          pickup_location_id: null,
          pickup_adhoc_address: null,
          pickup_adhoc_lat: null,
          pickup_adhoc_lng: null,
          dropoff_location_type: 'same_as_pickup',
          dropoff_location_id: null,
          dropoff_adhoc_address: null,
          dropoff_adhoc_lat: null,
          dropoff_adhoc_lng: null,
          priority: Boolean(params[6]) ? 'blocked' : 'available',
          valid_from: null,
          valid_until: null,
        };
    memDb.availabilities.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (sql.includes('FROM student_availabilities WHERE student_id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.availabilities.filter((a) => ids.includes(a.student_id));
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.includes('FROM student_availabilities WHERE student_id = $1')) {
    const stuId = String(params[0]);
    const rows = memDb.availabilities.filter((a) => a.student_id === stuId);
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.includes('FROM branches')) {
    return {
      rows: [
        {
          id: BRANCH_ID,
          school_id: SCHOOL_ID,
          instructor_id: ADMIN_ID,
          name: 'Hauptfiliale',
          street: 'Marienplatz 1',
          postal_code: '80331',
          city: 'München',
          lat: 48.137,
          lng: 11.575,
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
          instructor_id: ADMIN_ID,
          start_time: '07:00',
          end_time: '20:00',
          active_days: [1, 2, 3, 4, 5],
          buffer_minutes: 10,
          vehicle_switch_buffer_minutes: 20,
          default_lesson_duration_min: 45,
          federal_state: memDb.federalState,
          b197_manual_from_lesson: 5,
          b197_manual_lesson_count: 10,
          routing_settings: { enableExternalRouting: false, geocodingMode: 'address' },
        },
      ],
      rowCount: 1,
    };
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

  if (sql.startsWith('UPDATE ride_series SET weekdays = $2')) {
    const s = memDb.series.find((x) => x.id === String(params[0]));
    if (s) {
      s.weekdays = (params[1] as number[]) ?? [s.weekday];
      s.occurrences_count = (params[2] as number | null) ?? null;
      s.until_date = (params[3] as string | null) ?? null;
    }
    return { rows: [], rowCount: s ? 1 : 0 };
  }

  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
    const scope = String(params[0]);
    const dates = (params[1] as string[]) ?? [];
    const rows = memDb.rides
      .filter(
        (r) =>
          (r.school_id === scope || r.instructor_id === scope) &&
          dates.includes(r.lesson_date) &&
          !['cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show'].includes(
            r.status,
          ),
      )
      .map(projectRideRow);
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE (pr.school_id = $1')) {
    const scope = String(params[0]);
    const rows = memDb.rides
      .filter((r) => r.instructor_id === scope || r.school_id === scope)
      .map(projectRideRow);
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.instructor_id = $1')) {
    const instId = String(params[0]);
    const rows = memDb.rides.filter((r) => r.instructor_id === instId).map(projectRideRow);
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO planned_rides (')) {
    const id = randomUUID();
    const ride: MemRide = {
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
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
      ai_note: (params[24] as string | null) ?? null,
      source: 'manual',
      lesson_topic: (params[25] as string | null) ?? null,
      internal_notes: (params[26] as string | null) ?? null,
      signature_status: 'unsigned',
      series_id: (params[27] as string | null) ?? null,
      is_published: Boolean(params[28]),
      published_at: params[29] ? new Date(String(params[29])) : null,
      is_warm_up: false,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.rides.push(ride);
    return { rows: [{ id }], rowCount: 1 };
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

const { createApp } = await import('../app.js');
const { signJwt } = await import('../services/crypto.js');
const {
  evaluateStudentSlotPreference,
  isAvailabilitySlotActiveOnDate,
  isAvailabilitySlotExpired,
  resolveAvailabilityPriority,
} = await import('../services/availabilityWindows.js');
const { generateSeriesOccurrenceDates, MAX_SERIES_OCCURRENCES } = await import(
  '../services/rideSeries.js'
);
const { createAnonymizationSession, findLeakedStudentPii } = await import('../services/anonymizer.js');
const { buildSchedulingPrompts } = await import('../services/promptBuilder.js');
const { generateLocalHeuristicPlan } = await import('../services/localOptimizer.js');

function resetDb() {
  memDb.allowStudentPreferredSlots = true;
  memDb.federalState = 'BY';
  memDb.availabilities = [];
  memDb.rides = [];
  memDb.series = [];
  memDb.auditEvents = [];
  memDb.users = [
    {
      id: ADMIN_ID,
      school_id: SCHOOL_ID,
      email: 'admin@fahrschule.de',
      password_hash: null,
      role: 'school_admin',
      full_name: 'Max Admin',
      short_code: 'MA',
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
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      training_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: false,
      min_cancel_notice_hours: 24,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Marienplatz 1',
      home_postal_code: '80331',
      home_city: 'München',
      home_lat: 48.137,
      home_lng: 11.575,
      default_branch_id: BRANCH_ID,
    },
    {
      id: INSTR_ID,
      school_id: SCHOOL_ID,
      email: 'lehrer@fahrschule.de',
      password_hash: null,
      role: 'instructor',
      full_name: 'Lisa Lehrer',
      short_code: 'LL',
      instructor_id: null,
      primary_instructor_id: null,
      license_class: 'B',
      teaching_license_classes: ['B'],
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
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      training_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: false,
      min_cancel_notice_hours: 24,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Marienplatz 1',
      home_postal_code: '80331',
      home_city: 'München',
      home_lat: 48.137,
      home_lng: 11.575,
      default_branch_id: BRANCH_ID,
    },
    {
      id: STU_ID,
      school_id: SCHOOL_ID,
      email: 'schueler@fahrschule.de',
      password_hash: null,
      role: 'student',
      full_name: 'Tim Schüler',
      short_code: 'TS',
      instructor_id: ADMIN_ID,
      primary_instructor_id: ADMIN_ID,
      license_class: 'B',
      teaching_license_classes: null,
      lesson_duration_min: 45,
      desired_lessons_per_week: 2,
      completed_lessons_count: 4,
      completed_regular_units: 4,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 0,
      b197_switch_at_lesson: null,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      training_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: false,
      min_cancel_notice_hours: 24,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Sendlinger Str. 10',
      home_postal_code: '80331',
      home_city: 'München',
      home_lat: 48.136,
      home_lng: 11.573,
      default_branch_id: BRANCH_ID,
    },
    {
      id: OTHER_STU_ID,
      school_id: SCHOOL_ID,
      email: 'anna@fahrschule.de',
      password_hash: null,
      role: 'student',
      full_name: 'Anna Zweit',
      short_code: 'AZ',
      instructor_id: ADMIN_ID,
      primary_instructor_id: ADMIN_ID,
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
      estimated_remaining_regular_units: 0,
      b197_switch_at_lesson: null,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      training_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: false,
      min_cancel_notice_hours: 24,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Leopoldstr. 20',
      home_postal_code: '80802',
      home_city: 'München',
      home_lat: 48.155,
      home_lng: 11.585,
      default_branch_id: BRANCH_ID,
    },
  ];
}

const BRANCH: BranchDto = {
  id: BRANCH_ID,
  instructorId: ADMIN_ID,
  schoolId: SCHOOL_ID,
  name: 'Hauptfiliale',
  street: 'Marienplatz 1',
  postalCode: '80331',
  city: 'München',
  lat: 48.137,
  lng: 11.575,
  color: '#0f766e',
  isDefaultStart: true,
  isDefaultEnd: true,
  isActive: true,
};

const VEH_MANUAL: VehicleDto = {
  id: VEH_ID,
  instructorId: ADMIN_ID,
  schoolId: SCHOOL_ID,
  code: 'M-100',
  label: 'VW Golf Schalter',
  vehicleType: 'car_manual',
  transmission: 'manual',
  compatibleClasses: ['B', 'B197', 'BE'],
  homeLocation: '',
  homeBranchId: BRANCH_ID,
  usedPrivately: false,
  isDefaultForTransmission: true,
  isActive: true,
  color: '#0f766e',
};

const WORK_RULES: WorkRulesDto = {
  instructorId: ADMIN_ID,
  activeDays: [1, 2, 3, 4, 5],
  startTime: '08:00',
  endTime: '20:00',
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

describe('LH-M02 recurring series, availability priorities & student portal policy', () => {
  beforeEach(() => {
    resetDb();
  });

  it('evaluates availability priorities, validity ranges, expiry, and multi-weekday series dates', () => {
    expect(resolveAvailabilityPriority({ isExclusion: false, priority: 'preferred' })).toBe('preferred');
    expect(resolveAvailabilityPriority({ isExclusion: true, priority: 'preferred' })).toBe('blocked');
    expect(resolveAvailabilityPriority({ isExclusion: false, priority: 'blocked' })).toBe('blocked');
    expect(
      isAvailabilitySlotActiveOnDate({ validFrom: '2026-04-01', validUntil: '2026-04-30' }, '2026-04-15'),
    ).toBe(true);
    expect(
      isAvailabilitySlotExpired({ validUntil: '2026-04-30' }, '2026-05-01'),
    ).toBe(true);

    const prefStudent: Pick<StudentDto, 'availabilities' | 'intensivePeriods'> = {
      intensivePeriods: [],
      availabilities: [
        {
          id: 'av-1',
          studentId: STU_ID,
          dayOfWeek: 2,
          specificDate: null,
          startTime: '15:00',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          priority: 'preferred',
          validFrom: '2026-01-01',
          validUntil: '2026-12-31',
          note: null,
        },
        {
          id: 'av-2',
          studentId: STU_ID,
          dayOfWeek: 4,
          specificDate: null,
          startTime: '14:00',
          endTime: '17:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          priority: 'blocked',
          note: 'Berufsschule',
        },
      ],
    };
    expect(evaluateStudentSlotPreference(prefStudent, '2026-03-17', 16 * 60, 17 * 60 + 30)).toBe('preferred');
    expect(evaluateStudentSlotPreference(prefStudent, '2026-03-19', 15 * 60, 16 * 60 + 30)).toBe('blocked');

    const tueThu = generateSeriesOccurrenceDates({
      startDate: '2026-01-06',
      recurrenceIntervalWeeks: 1,
      occurrencesCount: 4,
      weekdays: [2, 4],
    });
    expect(tueThu).toEqual(['2026-01-06', '2026-01-08', '2026-01-13', '2026-01-15']);

    const capped = generateSeriesOccurrenceDates({
      startDate: '2026-01-05',
      recurrenceIntervalWeeks: 2,
      occurrencesCount: 30,
      weekdays: [1, 3, 5],
    });
    expect(capped).toHaveLength(MAX_SERIES_OCCURRENCES);
  });

  it('filters expired slots and prioritizes preferred windows in promptBuilder & localOptimizer without PII leak', () => {
    const stu: StudentDto = {
      id: STU_ID,
      schoolId: SCHOOL_ID,
      instructorId: ADMIN_ID,
      primaryInstructorId: ADMIN_ID,
      email: 'tim.secret@example.com',
      hasLogin: true,
      fullName: 'Tim Geheimname',
      shortCode: 'TG',
      phone: '+491700001',
      homeStreet: 'Geheimweg 9',
      homePostalCode: '80331',
      homeCity: 'München',
      homeLat: 48.136,
      homeLng: 11.573,
      defaultBranchId: BRANCH_ID,
      licenseClass: 'B',
      completedLessonsCount: 4,
      completedRegularUnits: 4,
      completedOverlandUnits: 0,
      completedHighwayUnits: 0,
      completedNightUnits: 0,
      completedSpecialUnits: 0,
      b197SwitchAtLesson: null,
      vehicleOverrideId: null,
      secondaryVehicleOverrideId: null,
      transmissionOverride: null,
      desiredLessonsPerWeek: 2,
      lessonDurationMin: 45,
      studentStatus: 'active',
      accountStatus: 'active',
      notes: null,
      isActive: true,
      savedLocations: [],
      availabilities: [
        {
          id: 'av-expired',
          studentId: STU_ID,
          dayOfWeek: 1,
          specificDate: null,
          startTime: '08:00',
          endTime: '10:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          priority: 'preferred',
          validUntil: '2026-04-30',
          note: null,
        },
        {
          id: 'av-blocked',
          studentId: STU_ID,
          dayOfWeek: 1,
          specificDate: null,
          startTime: '10:00',
          endTime: '12:00',
          pickupOverrideAddress: null,
          isExclusion: true,
          priority: 'blocked',
          note: 'Schule',
        },
        {
          id: 'av-regular',
          studentId: STU_ID,
          dayOfWeek: 1,
          specificDate: null,
          startTime: '12:30',
          endTime: '14:30',
          pickupOverrideAddress: null,
          isExclusion: false,
          priority: 'available',
          note: null,
        },
        {
          id: 'av-pref',
          studentId: STU_ID,
          dayOfWeek: 1,
          specificDate: null,
          startTime: '16:00',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          priority: 'preferred',
          validFrom: '2026-05-01',
          validUntil: '2026-09-30',
          note: 'Wunschzeit',
        },
      ],
      intensivePeriods: [],
      nextLessonVehicle: {
        transmission: 'manual',
        vehicleId: VEH_ID,
        vehicleCode: 'M-100',
        vehicleLabel: 'VW Golf Schalter',
        reason: 'Klasse B',
        source: 'class_rule',
      },
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    };

    const session = createAnonymizationSession({
      branches: [BRANCH],
      vehicles: [VEH_MANUAL],
      students: [stu],
      lockedLessons: [],
      workRules: WORK_RULES,
      rangeStart: '2026-05-04',
      rangeEnd: '2026-05-04',
    });

    const prompts = buildSchedulingPrompts({
      rangeStart: '2026-05-04',
      rangeEnd: '2026-05-04',
      branches: [BRANCH],
      vehicles: [VEH_MANUAL],
      students: [stu],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      existingSession: session,
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: false,
        maxBlockUnits: 2,
      },
    });

    // Expired 08:00-10:00 slot must not be sent to OpenRouter
    expect(prompts.userPrompt).not.toContain('"08:00-10:00"');
    expect(prompts.userPrompt).toContain('"priority": "preferred"');
    expect(prompts.userPrompt).toContain('"is_preferred": true');
    expect(prompts.userPrompt).toContain('"valid_until": "2026-09-30"');
    expect(prompts.userPrompt).toContain('"exclusions"');
    expect(findLeakedStudentPii(prompts.userPrompt, [stu], [BRANCH], [VEH_MANUAL], null, [])).toEqual([]);

    const plan = generateLocalHeuristicPlan({
      instructorId: ADMIN_ID,
      rangeStart: '2026-05-04',
      rangeEnd: '2026-05-04',
      branches: [BRANCH],
      vehicles: [VEH_MANUAL],
      students: [stu],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: false,
        maxBlockUnits: 2,
      },
      session,
    });

    expect(plan.lessons.length).toBeGreaterThanOrEqual(1);
    const scheduled = plan.lessons[0];
    // Preferred 16:00-18:00 must beat available 12:30-14:30 despite later hour
    expect(scheduled.startTime).toBe('16:00');
    expect(scheduled.endTime).toBe('17:30');
  });

  it('detects public holiday & vehicle conflicts in 8-week preview, applies occurrenceOverrides, and saves atomically', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@fahrschule.de' });

    // Student prefers Tuesdays 15:30-19:00 and Wednesdays 15:30-19:00
    memDb.availabilities.push(
      {
        id: randomUUID(),
        student_id: STU_ID,
        day_of_week: 2,
        specific_date: null,
        start_time: '15:30',
        end_time: '19:00',
        pickup_override_address: null,
        pickup_override_lat: null,
        pickup_override_lng: null,
        pickup_location_type: 'student_location',
        pickup_location_id: null,
        pickup_adhoc_address: null,
        pickup_adhoc_lat: null,
        pickup_adhoc_lng: null,
        dropoff_location_type: 'same_as_pickup',
        dropoff_location_id: null,
        dropoff_adhoc_address: null,
        dropoff_adhoc_lat: null,
        dropoff_adhoc_lng: null,
        is_exclusion: false,
        priority: 'preferred',
        valid_from: null,
        valid_until: null,
        note: null,
      },
      {
        id: randomUUID(),
        student_id: STU_ID,
        day_of_week: 3,
        specific_date: null,
        start_time: '15:30',
        end_time: '19:00',
        pickup_override_address: null,
        pickup_override_lat: null,
        pickup_override_lng: null,
        pickup_location_type: 'student_location',
        pickup_location_id: null,
        pickup_adhoc_address: null,
        pickup_adhoc_lat: null,
        pickup_adhoc_lng: null,
        dropoff_location_type: 'same_as_pickup',
        dropoff_location_id: null,
        dropoff_location_id_dup: undefined as never,
        dropoff_adhoc_address: null,
        dropoff_adhoc_lat: null,
        dropoff_adhoc_lng: null,
        is_exclusion: false,
        priority: 'available',
        valid_from: null,
        valid_until: null,
        note: null,
      } as MemAvailability,
    );

    // Week 6 (2026-01-20) vehicle conflict on M-100
    memDb.rides.push({
      id: randomUUID(),
      school_id: SCHOOL_ID,
      instructor_id: ADMIN_ID,
      created_by_user_id: ADMIN_ID,
      student_id: OTHER_STU_ID,
      branch_id: BRANCH_ID,
      vehicle_id: VEH_ID,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_date: '2026-01-20',
      start_time: '16:00',
      end_time: '17:30',
      duration_min: 90,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Leopoldstr. 20',
      pickup_lat: 48.155,
      pickup_lng: 11.585,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Leopoldstr. 20',
      dropoff_lat: 48.155,
      dropoff_lng: 11.585,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'locked',
      ai_note: null,
      source: 'manual',
      lesson_topic: null,
      internal_notes: null,
      signature_status: 'unsigned',
      series_id: null,
      is_published: true,
      published_at: new Date(),
      is_warm_up: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    // 8-week Tuesday 16:00-17:30 starting 2025-12-16 -> Week 4 is Tue 2026-01-06 (Heilige Drei Könige in BY)
    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/rides/series/preview',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        studentId: STU_ID,
        vehicleId: VEH_ID,
        category: 'regular',
        startDate: '2025-12-16',
        startTime: '16:00',
        endTime: '17:30',
        recurrenceIntervalWeeks: 1,
        occurrencesCount: 8,
        pickupType: 'home',
        dropoffType: 'home',
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json();
    expect(preview.totalCount).toBe(8);
    expect(preview.conflictFreeCount).toBe(6);
    expect(preview.occurrences[0].preferenceMatch).toBe('preferred');

    const holidayOcc = preview.occurrences[3];
    expect(holidayOcc.date).toBe('2026-01-06');
    expect(holidayOcc.hasConflict).toBe(true);
    expect(holidayOcc.holidayName).toBe('Heilige Drei Könige');
    expect(holidayOcc.conflicts.some((c: string) => c.includes('Heilige Drei Könige'))).toBe(true);

    const vehConflictOcc = preview.occurrences[5];
    expect(vehConflictOcc.date).toBe('2026-01-20');
    expect(vehConflictOcc.hasConflict).toBe(true);

    // Adjust Week 4 holiday to Wednesday 2026-01-07 16:00-17:30 via occurrenceOverrides
    const overrides = [
      {
        originalDate: '2026-01-06',
        date: '2026-01-07',
        startTime: '16:00',
        endTime: '17:30',
      },
    ];
    const adjustedPreviewRes = await app.inject({
      method: 'POST',
      url: '/api/rides/series/preview',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        studentId: STU_ID,
        vehicleId: VEH_ID,
        category: 'regular',
        startDate: '2025-12-16',
        startTime: '16:00',
        endTime: '17:30',
        recurrenceIntervalWeeks: 1,
        occurrencesCount: 8,
        occurrenceOverrides: overrides,
        pickupType: 'home',
        dropoffType: 'home',
      },
    });
    expect(adjustedPreviewRes.statusCode).toBe(200);
    const adjPreview = adjustedPreviewRes.json();
    expect(adjPreview.conflictFreeCount).toBe(7);
    expect(adjPreview.occurrences[3]).toMatchObject({
      originalDate: '2026-01-06',
      date: '2026-01-07',
      isAdjusted: true,
      hasConflict: false,
      holidayName: null,
    });

    // Save selected conflict-free occurrences (all 7 excluding 2026-01-20)
    const selectedOrigDates = adjPreview.occurrences
      .filter((o: { hasConflict: boolean }) => !o.hasConflict)
      .map((o: { originalDate?: string; date: string }) => o.originalDate ?? o.date);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rides/series',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        studentId: STU_ID,
        vehicleId: VEH_ID,
        category: 'regular',
        startDate: '2025-12-16',
        startTime: '16:00',
        endTime: '17:30',
        recurrenceIntervalWeeks: 1,
        occurrencesCount: 8,
        selectedDates: selectedOrigDates,
        occurrenceOverrides: overrides,
        pickupType: 'home',
        dropoffType: 'home',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.createdCount).toBe(7);
    expect(created.series.occurrencesCount).toBe(8);
    expect(created.series.weekdays).toEqual([2]);

    const stuRides = memDb.rides.filter((r) => r.student_id === STU_ID);
    expect(stuRides.some((r) => r.lesson_date === '2026-01-07')).toBe(true);
    expect(stuRides.some((r) => r.lesson_date === '2026-01-06')).toBe(false);
    expect(stuRides.some((r) => r.lesson_date === '2026-01-20')).toBe(false);

    await app.close();
  });

  it('supports multi-weekday preview, flags blocked student slots, and rejects self-overlapping overrides with 400', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@fahrschule.de' });

    memDb.availabilities.push(
      {
        id: randomUUID(),
        student_id: STU_ID,
        day_of_week: 2,
        specific_date: null,
        start_time: '15:00',
        end_time: '18:00',
        pickup_override_address: null,
        pickup_override_lat: null,
        pickup_override_lng: null,
        pickup_location_type: 'student_location',
        pickup_location_id: null,
        pickup_adhoc_address: null,
        pickup_adhoc_lat: null,
        pickup_adhoc_lng: null,
        dropoff_location_type: 'same_as_pickup',
        dropoff_location_id: null,
        dropoff_adhoc_address: null,
        dropoff_adhoc_lat: null,
        dropoff_adhoc_lng: null,
        is_exclusion: false,
        priority: 'preferred',
        valid_from: null,
        valid_until: null,
        note: null,
      },
      {
        id: randomUUID(),
        student_id: STU_ID,
        day_of_week: 4,
        specific_date: null,
        start_time: '15:00',
        end_time: '17:00',
        pickup_override_address: null,
        pickup_override_lat: null,
        pickup_override_lng: null,
        pickup_location_type: 'student_location',
        pickup_location_id: null,
        pickup_adhoc_address: null,
        pickup_adhoc_lat: null,
        pickup_adhoc_lng: null,
        dropoff_location_type: 'same_as_pickup',
        dropoff_location_id: null,
        dropoff_adhoc_address: null,
        dropoff_adhoc_lat: null,
        dropoff_adhoc_lng: null,
        is_exclusion: true,
        priority: 'blocked',
        valid_from: null,
        valid_until: null,
        note: 'Schichtarbeit',
      },
    );

    const multiRes = await app.inject({
      method: 'POST',
      url: '/api/rides/series/preview',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        studentId: STU_ID,
        vehicleId: VEH_ID,
        category: 'regular',
        startDate: '2026-03-03',
        startTime: '15:30',
        endTime: '16:15',
        recurrenceIntervalWeeks: 1,
        weekdays: [2, 4],
        occurrencesCount: 4,
        pickupType: 'home',
        dropoffType: 'home',
      },
    });
    expect(multiRes.statusCode).toBe(200);
    const multi = multiRes.json();
    expect(multi.weekdays).toEqual([2, 4]);
    expect(multi.occurrences.map((o: { date: string }) => o.date)).toEqual([
      '2026-03-03',
      '2026-03-05',
      '2026-03-10',
      '2026-03-12',
    ]);
    expect(multi.occurrences[0].preferenceMatch).toBe('preferred');
    expect(multi.occurrences[0].hasConflict).toBe(false);
    expect(multi.occurrences[1].preferenceMatch).toBe('blocked');
    expect(multi.occurrences[1].hasConflict).toBe(true);

    // Moving 2026-03-05 onto already selected 2026-03-03 at same time -> 400
    const overlapCreate = await app.inject({
      method: 'POST',
      url: '/api/rides/series',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        studentId: STU_ID,
        vehicleId: VEH_ID,
        category: 'regular',
        startDate: '2026-03-03',
        startTime: '15:30',
        endTime: '16:15',
        recurrenceIntervalWeeks: 1,
        weekdays: [2, 4],
        occurrencesCount: 2,
        occurrenceOverrides: [
          {
            originalDate: '2026-03-05',
            date: '2026-03-03',
            startTime: '15:30',
            endTime: '16:15',
          },
        ],
        pickupType: 'home',
        dropoffType: 'home',
      },
    });
    expect(overlapCreate.statusCode).toBe(400);

    await app.close();
  });

  it('enforces admin portal availability toggle (RBAC + 403) and persists priority & validity bounds', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@fahrschule.de' });
    const instToken = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'lehrer@fahrschule.de' });
    const stuToken = signJwt({ sub: STU_ID, role: 'student', email: 'schueler@fahrschule.de' });

    // Non-admin instructor cannot change school-wide student portal availability policy
    const forbiddenToggle = await app.inject({
      method: 'PATCH',
      url: '/api/school/student-portal-availability',
      headers: { authorization: `Bearer ${instToken}` },
      payload: { allowStudentPreferredSlots: false },
    });
    expect(forbiddenToggle.statusCode).toBe(403);

    // School admin disables student portal self-service editing
    const disableRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/student-portal-availability',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { allowStudentPreferredSlots: false },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().school.allowStudentPreferredSlots).toBe(false);

    // Student /me reflects policy toggle
    const meBlocked = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(meBlocked.statusCode).toBe(200);
    expect(meBlocked.json().profile.allowStudentPreferredSlots).toBe(false);

    // PUT /api/student/availabilities is rejected with 403 while disabled
    const blockedPut = await app.inject({
      method: 'PUT',
      url: '/api/student/availabilities',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: {
        availabilities: [
          {
            dayOfWeek: 1,
            specificDate: null,
            startTime: '15:00',
            endTime: '18:00',
            isExclusion: false,
            priority: 'preferred',
          },
        ],
      },
    });
    expect(blockedPut.statusCode).toBe(403);

    // Admin re-enables self-service editing
    const enableRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/student-portal-availability',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { allowStudentPreferredSlots: true },
    });
    expect(enableRes.statusCode).toBe(200);

    // Invalid date order (validUntil < validFrom) returns 400
    const badRangeRes = await app.inject({
      method: 'PUT',
      url: '/api/student/availabilities',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: {
        availabilities: [
          {
            dayOfWeek: 1,
            specificDate: null,
            startTime: '15:00',
            endTime: '18:00',
            isExclusion: false,
            priority: 'preferred',
            validFrom: '2026-06-15',
            validUntil: '2026-06-01',
          },
        ],
      },
    });
    expect(badRangeRes.statusCode).toBe(400);

    // Valid preferred + blocked slots persist priority, synced isExclusion, validFrom, validUntil
    const validPutRes = await app.inject({
      method: 'PUT',
      url: '/api/student/availabilities',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: {
        availabilities: [
          {
            dayOfWeek: 1,
            specificDate: null,
            startTime: '16:00',
            endTime: '19:00',
            isExclusion: false,
            priority: 'preferred',
            validFrom: '2026-05-01',
            validUntil: '2026-08-31',
          },
          {
            dayOfWeek: 5,
            specificDate: null,
            startTime: '08:00',
            endTime: '12:00',
            isExclusion: false,
            priority: 'blocked',
          },
        ],
      },
    });
    expect(validPutRes.statusCode).toBe(200);
    const savedAvs = validPutRes.json().availabilities;
    expect(savedAvs).toHaveLength(2);
    expect(savedAvs[0]).toMatchObject({
      priority: 'preferred',
      isExclusion: false,
      validFrom: '2026-05-01',
      validUntil: '2026-08-31',
    });
    expect(savedAvs[1]).toMatchObject({
      priority: 'blocked',
      isExclusion: true,
    });

    // Instructor PUT /api/instructor/students/:id validates validFrom/validUntil and persists priority
    const badInstUpdate = await app.inject({
      method: 'PUT',
      url: `/api/instructor/students/${STU_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        fullName: 'Tim Schüler',
        availabilities: [
          {
            dayOfWeek: 3,
            specificDate: null,
            startTime: '14:00',
            endTime: '17:00',
            isExclusion: false,
            priority: 'preferred',
            validFrom: '2026-09-10',
            validUntil: '2026-09-01',
          },
        ],
      },
    });
    expect(badInstUpdate.statusCode).toBe(400);

    const goodInstUpdate = await app.inject({
      method: 'PUT',
      url: `/api/instructor/students/${STU_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        fullName: 'Tim Schüler',
        availabilities: [
          {
            dayOfWeek: 3,
            specificDate: null,
            startTime: '14:00',
            endTime: '17:00',
            isExclusion: false,
            priority: 'preferred',
            validUntil: '2026-10-31',
          },
        ],
      },
    });
    expect(goodInstUpdate.statusCode).toBe(200);
    expect(memDb.availabilities.some((a) => a.priority === 'preferred' && a.valid_until === '2026-10-31')).toBe(
      true,
    );

    await app.close();
  });
});
