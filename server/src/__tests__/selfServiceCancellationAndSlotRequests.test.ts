import { randomUUID } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  LicenseClass,
  OpenBookingSlotStatus,
  RideCategory,
  RideTransmissionType,
  SlotRequestStatus,
} from '../types.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-m3-self-service!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-m3-self-service!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

const TEST_VAPID = generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = TEST_VAPID.publicKey;
process.env.VAPID_PRIVATE_KEY = TEST_VAPID.privateKey;
process.env.VAPID_SUBJECT = 'mailto:instructorroutepilot@vs-net.de';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const BRANCH_ID = 'bbbb2222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTRUCTOR_1_ID = '11111111-1111-4111-8111-111111111112';
const INSTRUCTOR_2_ID = '11111111-1111-4111-8111-111111111113';
const STU_CANCEL_ID = '33333333-3333-4333-8333-333333333331';
const STU_CAND_1_ID = '33333333-3333-4333-8333-333333333332';
const STU_CAND_2_ID = '33333333-3333-4333-8333-333333333333';
const VEH_MANUAL_ID = '44444444-4444-4444-8444-444444444441';

function berlinDateTimeFromNow(hoursOffset: number): {
  date: string;
  startTime: string;
  endTime: string;
} {
  const target = new Date(Date.now() + hoursOffset * 3600_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(target);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const h = Number(get('hour')) % 24;
  const m = Number(get('minute'));
  const startMin = h * 60 + m;
  const endMin = Math.min(23 * 60 + 59, startMin + 45);
  const fmt = (mins: number) =>
    `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    startTime: fmt(startMin),
    endTime: fmt(endMin),
  };
}

interface MemSchool {
  id: string;
  name: string;
  address: string;
  dpa_accepted_at: Date | null;
  dpa_version: string | null;
  created_at: Date;
  free_cancellation_hours: number;
  weekend_free_cancellation_hours: number | null;
  cancellation_class_overrides: Record<string, number>;
  billable_on_late_cancel: boolean;
  auto_trigger_standby_radar: boolean;
  standby_radar_trigger_hours: number;
  cancellation_fee_notice: string | null;
  allow_student_slot_requests: boolean;
  auto_slot_swap_enabled: boolean;
  auto_slot_swap_max_candidates: number;
  auto_slot_swap_cutoff_minutes: number;
  auto_slot_swap_waive_fee_on_fill: boolean;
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
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  license_class: LicenseClass;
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
  student_status: 'active';
  training_status: 'active';
  account_status: 'active';
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  notify_on_student_cancel: boolean;
  push_on_student_cancel: boolean;
  min_cancel_notice_hours: number;
  custom_free_cancellation_hours: number | null;
  open_for_short_notice: boolean;
  allow_spontaneous_slot_offers: boolean;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number;
  home_lng: number;
  default_branch_id: string;
  onboarding_completed_at: Date | null;
  session_version: number;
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
  cancellation_actor: string | null;
  billable_reason: string | null;
  cancellation_ip_hash: string | null;
  cancellation_fee_acknowledged: boolean;
  standby_radar_candidates: unknown;
  standby_radar_computed_at: Date | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  filled_cancelled_ride_id: string | null;
  signature_status: 'unsigned';
  is_published: boolean;
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface MemOpenSlot {
  id: string;
  school_id: string;
  instructor_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  slot_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  category: RideCategory;
  allowed_license_classes: LicenseClass[] | null;
  pickup_note: string | null;
  status: OpenBookingSlotStatus;
  booked_by_student_id: string | null;
  booked_ride_id: string | null;
  booked_at: Date | null;
  created_by_user_id: string | null;
  created_at: Date;
  updated_at: Date;
}

interface MemSlotRequest {
  id: string;
  school_id: string;
  student_id: string;
  instructor_id: string | null;
  requested_date: string;
  window_start: string;
  window_end: string;
  preferred_duration_min: number;
  category: RideCategory;
  pickup_type: 'home' | 'branch' | 'meeting_point' | 'custom';
  pickup_label: string | null;
  pickup_address: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  student_note: string | null;
  status: SlotRequestStatus;
  decided_by_user_id: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  created_ride_id: string | null;
  created_at: Date;
  updated_at: Date;
}

interface MemPushSub {
  id: string;
  user_id: string;
  school_id: string;
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
  device_label: string | null;
  is_active: boolean;
  last_used_at: Date | null;
  created_at: Date;
}

const memDb = {
  schools: [] as MemSchool[],
  users: [] as MemUser[],
  rides: [] as MemRide[],
  openSlots: [] as MemOpenSlot[],
  slotRequests: [] as MemSlotRequest[],
  subscriptions: [] as MemPushSub[],
  audits: [] as Array<{ event_type: string; user_id: string | null; details: unknown }>,
};

const VEHICLES = [
  {
    id: VEH_MANUAL_ID,
    school_id: SCHOOL_ID,
    instructor_id: INSTRUCTOR_1_ID,
    default_instructor_id: INSTRUCTOR_1_ID,
    code: 'B-SCHALT-1',
    label: 'VW Golf Schalter',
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
];

const BRANCHES = [
  {
    id: BRANCH_ID,
    school_id: SCHOOL_ID,
    instructor_id: INSTRUCTOR_1_ID,
    name: 'Hauptfiliale München',
    street: 'Leopoldstr. 10',
    postal_code: '80802',
    city: 'München',
    lat: 48.155,
    lng: 11.585,
    color: '#0f766e',
    is_default_start: true,
    is_default_end: true,
    is_active: true,
  },
];

function projectRide(r: MemRide) {
  const veh = VEHICLES.find((v) => v.id === r.vehicle_id);
  const inst = memDb.users.find((u) => u.id === r.instructor_id);
  const stu = memDb.users.find((u) => u.id === r.student_id);
  return {
    ...r,
    instructor_name: inst?.full_name ?? 'Fahrlehrer',
    student_name: stu?.full_name ?? 'Fahrschüler',
    vehicle_code: veh?.code ?? '',
    vehicle_label: veh?.label ?? 'Fahrzeug',
    vehicle_type: veh?.vehicle_type ?? 'car_manual',
    secondary_vehicle_code: null,
    secondary_vehicle_label: null,
    secondary_vehicle_type: null,
    branch_name: 'Hauptfiliale München',
  };
}

function normSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

async function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): Promise<{ rows: any[]; rowCount: number }> {
  const sql = normSql(rawSql);

  if (sql.startsWith('SELECT pg_advisory_xact_lock')) {
    return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
  }

  // Auth middleware
  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    const sch = u ? memDb.schools.find((s) => s.id === u.school_id) : null;
    return {
      rows: u ? [{ ...u, school_name: sch?.name ?? 'Fahrschule' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  // driving_schools lookups & updates
  if (
    sql.startsWith(
      'SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools WHERE id = $1',
    )
  ) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('SELECT free_cancellation_hours, weekend_free_cancellation_hours')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('UPDATE driving_schools SET free_cancellation_hours = $1')) {
    const s = memDb.schools.find((x) => x.id === String(params[8]));
    if (s) {
      s.free_cancellation_hours = Number(params[0]);
      s.weekend_free_cancellation_hours =
        params[1] !== null && params[1] !== undefined ? Number(params[1]) : null;
      s.cancellation_class_overrides = params[2]
        ? (JSON.parse(String(params[2])) as Record<string, number>)
        : {};
      s.billable_on_late_cancel = Boolean(params[3]);
      s.auto_trigger_standby_radar = Boolean(params[4]);
      s.standby_radar_trigger_hours = Number(params[5]);
      s.cancellation_fee_notice = params[6] ? String(params[6]) : null;
      s.allow_student_slot_requests = Boolean(params[7]);
    }
    return { rows: [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('SELECT enforce_fahrlg_limit,')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('SELECT auto_slot_swap_enabled')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.includes('FROM driving_schools WHERE id = $1')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }

  // users lookups
  if (sql.startsWith('SELECT license_class, custom_free_cancellation_hours FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u
        ? [
            {
              license_class: u.license_class,
              custom_free_cancellation_hours: u.custom_free_cancellation_hours,
            },
          ]
        : [],
      rowCount: u ? 1 : 0,
    };
  }
  if (sql.includes('FROM users u JOIN push_subscriptions ps ON ps.user_id = u.id')) {
    const schoolId = String(params[0]);
    const instId = String(params[1]);
    const matchingUserIds = new Set(
      memDb.subscriptions
        .filter((ps) => ps.school_id === schoolId && ps.is_active)
        .map((ps) => ps.user_id),
    );
    const rows = memDb.users
      .filter(
        (u) =>
          u.school_id === schoolId &&
          u.is_active &&
          u.push_on_student_cancel &&
          matchingUserIds.has(u.id) &&
          (u.id === instId || u.role === 'dispatcher' || u.role === 'school_admin'),
      )
      .map((u) => ({ id: u.id }));
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM push_subscriptions WHERE user_id = $1 AND is_active = TRUE')) {
    const rows = memDb.subscriptions
      .filter((ps) => ps.user_id === String(params[0]) && ps.is_active)
      .map((ps) => ({ ...ps }));
    return { rows, rowCount: rows.length };
  }
  if (sql.startsWith('UPDATE push_subscriptions SET last_used_at = NOW()')) {
    return { rows: [], rowCount: 1 };
  }
  if (sql.includes("WHERE (u.school_id = $1 OR u.instructor_id = $1) AND u.role = 'student'")) {
    const scope = String(params[0]);
    const rows = memDb.users
      .filter((u) => u.role === 'student' && (u.school_id === scope || u.instructor_id === scope))
      .map((u) => {
        const inst = memDb.users.find((x) => x.id === (u.primary_instructor_id ?? u.instructor_id));
        return { ...u, primary_instructor_name: inst?.full_name ?? null };
      });
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM users') && sql.includes("role IN ('instructor', 'school_admin')") && sql.includes('WHERE id = $1')) {
    const u = memDb.users.find(
      (x) => x.id === String(params[0]) && (x.role === 'instructor' || x.role === 'school_admin'),
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }
  if (sql.includes('FROM users WHERE id = $1') && !sql.includes('UPDATE')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  // vehicles, branches, work_rules
  if (sql.includes('FROM vehicles v')) {
    return { rows: VEHICLES.map((v) => ({ ...v })), rowCount: VEHICLES.length };
  }
  if (sql.startsWith('SELECT * FROM branches')) {
    return { rows: BRANCHES.map((b) => ({ ...b })), rowCount: BRANCHES.length };
  }
  if (sql.startsWith('SELECT * FROM work_rules WHERE instructor_id = $1')) {
    return {
      rows: [
        {
          instructor_id: String(params[0]),
          active_days: [1, 2, 3, 4, 5, 6, 7],
          day_schedules: null,
          start_time: '07:00',
          end_time: '21:00',
          buffer_minutes: 10,
          vehicle_switch_buffer_minutes: 20,
          default_lesson_duration_min: 45,
          federal_state: 'BY',
          b197_manual_from_lesson: 5,
          b197_manual_lesson_count: 10,
          routing_settings: { enableExternalRouting: false, osrmBaseUrl: '', geocodingMode: 'address' },
        },
      ],
      rowCount: 1,
    };
  }

  // planned_rides lookups & mutations
  if (sql.startsWith('SELECT pr.id, pr.instructor_id,')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]) && x.student_id === String(params[1]));
    if (!r) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
    return {
      rows: [
        {
          id: r.id,
          school_id: r.school_id,
          instructor_id: r.instructor_id,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          status: r.status,
          ai_note: r.ai_note,
          min_cancel_notice_hours: inst?.min_cancel_notice_hours ?? 24,
          is_published: r.is_published,
        },
      ],
      rowCount: 1,
    };
  }
  if (sql.startsWith('UPDATE planned_rides SET status = $1, ai_note = $2, cancellation_reason =')) {
    const r = memDb.rides.find((x) => x.id === String(params[5]) && x.student_id === String(params[6]));
    if (!r) return { rows: [], rowCount: 0 };
    r.status = String(params[0]);
    r.ai_note = params[1] ? String(params[1]) : null;
    if (String(params[2]) === 'cancelled_by_student') {
      r.cancellation_reason = params[3] ? String(params[3]) : null;
      r.cancelled_at = new Date(String(params[4]));
    }
    return { rows: [], rowCount: 1 };
  }
  if (sql.startsWith("UPDATE planned_rides SET cancellation_actor = 'student'")) {
    const r = memDb.rides.find((x) => x.id === String(params[3]) && x.student_id === String(params[4]));
    if (r) {
      r.cancellation_actor = 'student';
      r.billable_reason = params[0] ? String(params[0]) : null;
      r.cancellation_ip_hash = params[1] ? String(params[1]) : null;
      r.cancellation_fee_acknowledged = Boolean(params[2]);
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }
  if (sql.startsWith('UPDATE planned_rides SET standby_radar_candidates = $1::jsonb')) {
    const r = memDb.rides.find((x) => x.id === String(params[1]));
    if (r) {
      r.standby_radar_candidates = JSON.parse(String(params[0]));
      r.standby_radar_computed_at = new Date();
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }
  if (
    sql.includes('SELECT id, school_id, instructor_id, student_id, branch_id,') &&
    sql.includes('FROM planned_rides')
  ) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }
  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
    const scope = String(params[0]);
    const dates = params[1] as string[];
    const rows = memDb.rides
      .filter(
        (r) =>
          (r.school_id === scope || r.instructor_id === scope) &&
          dates.includes(r.lesson_date) &&
          !['cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show'].includes(r.status),
      )
      .map(projectRide);
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.student_id = $1')) {
    const rows = memDb.rides.filter((r) => r.student_id === String(params[0])).map(projectRide);
    return { rows, rowCount: rows.length };
  }
  if (
    sql.includes('FROM planned_rides pr') &&
    (sql.includes('WHERE (pr.school_id = $1') || sql.includes('WHERE pr.school_id = $1'))
  ) {
    const scope = String(params[0]);
    const rows = memDb.rides
      .filter((r) => r.school_id === scope || r.instructor_id === scope)
      .map(projectRide);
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
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      cancellation_actor: null,
      billable_reason: null,
      cancellation_ip_hash: null,
      cancellation_fee_acknowledged: false,
      standby_radar_candidates: null,
      standby_radar_computed_at: null,
      ai_note: (params[23] as string | null) ?? null,
      source: 'manual',
      filled_cancelled_ride_id: null,
      lesson_topic: (params[24] as string | null) ?? null,
      internal_notes: null,
      signature_status: 'unsigned',
      is_published: true,
      published_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.rides.push(ride);
    return { rows: [{ id }], rowCount: 1 };
  }

  // open_booking_slots queries & mutations
  if (sql.includes('FROM open_booking_slots WHERE id = $1 AND school_id = $2 FOR UPDATE')) {
    const s = memDb.openSlots.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('SELECT id, instructor_id, status FROM open_booking_slots WHERE id = $1 AND school_id = $2')) {
    const s = memDb.openSlots.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    return { rows: s ? [{ id: s.id, instructor_id: s.instructor_id, status: s.status }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith("SELECT * FROM open_booking_slots WHERE school_id = $1 AND slot_date = $2::date AND status = 'open'")) {
    const rows = memDb.openSlots
      .filter((x) => x.school_id === String(params[0]) && x.slot_date === String(params[1]) && x.status === 'open')
      .map((x) => ({ ...x }));
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM open_booking_slots obs') && sql.includes("obs.status = 'open'")) {
    const rows = memDb.openSlots
      .filter((x) => x.school_id === String(params[0]) && x.status === 'open' && x.slot_date >= String(params[1]))
      .map((x) => {
        const inst = memDb.users.find((u) => u.id === x.instructor_id);
        const veh = VEHICLES.find((v) => v.id === x.vehicle_id);
        return {
          ...x,
          instructor_name: inst?.full_name ?? null,
          branch_name: BRANCHES[0].name,
          vehicle_code: veh?.code ?? null,
          vehicle_label: veh?.label ?? null,
          vehicle_transmission: veh?.transmission ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM open_booking_slots obs')) {
    const instFilter = params[2] ? String(params[2]) : null;
    const rows = memDb.openSlots
      .filter(
        (x) =>
          x.school_id === String(params[0]) &&
          x.slot_date >= String(params[1]) &&
          (!instFilter || x.instructor_id === instFilter),
      )
      .map((x) => {
        const inst = memDb.users.find((u) => u.id === x.instructor_id);
        const stu = memDb.users.find((u) => u.id === x.booked_by_student_id);
        const veh = VEHICLES.find((v) => v.id === x.vehicle_id);
        return {
          ...x,
          instructor_name: inst?.full_name ?? null,
          branch_name: BRANCHES[0].name,
          vehicle_code: veh?.code ?? null,
          vehicle_label: veh?.label ?? null,
          vehicle_transmission: veh?.transmission ?? null,
          booked_by_student_name: stu?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }
  if (sql.startsWith('INSERT INTO open_booking_slots (')) {
    const id = randomUUID();
    const row: MemOpenSlot = {
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      branch_id: (params[2] as string | null) ?? null,
      vehicle_id: (params[3] as string | null) ?? null,
      secondary_vehicle_id: (params[4] as string | null) ?? null,
      slot_date: String(params[5]),
      start_time: String(params[6]),
      end_time: String(params[7]),
      duration_min: Number(params[8]),
      category: String(params[9]) as RideCategory,
      allowed_license_classes: (params[10] as LicenseClass[] | null) ?? null,
      pickup_note: (params[11] as string | null) ?? null,
      status: 'open',
      booked_by_student_id: null,
      booked_ride_id: null,
      booked_at: null,
      created_by_user_id: (params[12] as string | null) ?? null,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.openSlots.push(row);
    return { rows: [{ ...row }], rowCount: 1 };
  }
  if (sql.startsWith("UPDATE open_booking_slots SET status = 'booked'")) {
    const row = memDb.openSlots.find(
      (x) => x.id === String(params[2]) && x.school_id === String(params[3]),
    );
    if (row) {
      row.status = 'booked';
      row.booked_by_student_id = String(params[0]);
      row.booked_ride_id = String(params[1]);
      row.booked_at = new Date();
    }
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }
  if (sql.startsWith('DELETE FROM open_booking_slots WHERE id = $1 AND school_id = $2')) {
    const idx = memDb.openSlots.findIndex(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    if (idx >= 0) memDb.openSlots.splice(idx, 1);
    return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
  }

  // slot_requests queries & mutations
  if (sql.includes('FROM slot_requests WHERE id = $1 AND school_id = $2 FOR UPDATE')) {
    const r = memDb.slotRequests.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }
  if (sql.startsWith('SELECT instructor_id FROM slot_requests WHERE id = $1 AND school_id = $2')) {
    const r = memDb.slotRequests.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    return { rows: r ? [{ instructor_id: r.instructor_id }] : [], rowCount: r ? 1 : 0 };
  }
  if (sql.includes('FROM slot_requests sr') && sql.includes('WHERE sr.school_id = $1 AND sr.student_id = $2')) {
    const rows = memDb.slotRequests
      .filter((x) => x.school_id === String(params[0]) && x.student_id === String(params[1]))
      .map((x) => ({
        ...x,
        instructor_name: memDb.users.find((u) => u.id === x.instructor_id)?.full_name ?? null,
      }));
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM slot_requests sr') && sql.includes('WHERE sr.school_id = $1')) {
    const statusFilter = params[1] ? String(params[1]) : null;
    const instFilter = params[2] ? String(params[2]) : null;
    const rows = memDb.slotRequests
      .filter(
        (x) =>
          x.school_id === String(params[0]) &&
          (!statusFilter || x.status === statusFilter) &&
          (!instFilter || x.instructor_id === instFilter || x.instructor_id === null),
      )
      .map((x) => {
        const stu = memDb.users.find((u) => u.id === x.student_id);
        const inst = memDb.users.find((u) => u.id === x.instructor_id);
        return {
          ...x,
          student_name: stu?.full_name ?? null,
          student_license_class: stu?.license_class ?? null,
          instructor_name: inst?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }
  if (sql.startsWith('INSERT INTO slot_requests (')) {
    const id = randomUUID();
    const row: MemSlotRequest = {
      id,
      school_id: String(params[0]),
      student_id: String(params[1]),
      instructor_id: (params[2] as string | null) ?? null,
      requested_date: String(params[3]),
      window_start: String(params[4]),
      window_end: String(params[5]),
      preferred_duration_min: Number(params[6]),
      category: String(params[7]) as RideCategory,
      pickup_type: String(params[8]) as 'home',
      pickup_label: (params[9] as string | null) ?? null,
      pickup_address: (params[10] as string | null) ?? null,
      pickup_lat: (params[11] as number | null) ?? null,
      pickup_lng: (params[12] as number | null) ?? null,
      student_note: (params[13] as string | null) ?? null,
      status: 'pending',
      decided_by_user_id: null,
      decided_at: null,
      decision_note: null,
      created_ride_id: null,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.slotRequests.push(row);
    return { rows: [{ ...row }], rowCount: 1 };
  }
  if (sql.startsWith("UPDATE slot_requests SET status = 'approved'")) {
    const r = memDb.slotRequests.find(
      (x) => x.id === String(params[3]) && x.school_id === String(params[4]),
    );
    if (r) {
      r.status = 'approved';
      r.decided_by_user_id = String(params[0]);
      r.decided_at = new Date();
      r.decision_note = params[1] ? String(params[1]) : null;
      r.created_ride_id = String(params[2]);
    }
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }
  if (sql.startsWith("UPDATE slot_requests SET status = 'rejected'")) {
    const r = memDb.slotRequests.find(
      (x) =>
        x.id === String(params[2]) &&
        x.school_id === String(params[3]) &&
        x.status === 'pending',
    );
    if (!r) return { rows: [], rowCount: 0 };
    r.status = 'rejected';
    r.decided_by_user_id = String(params[0]);
    r.decided_at = new Date();
    r.decision_note = params[1] ? String(params[1]) : null;
    return { rows: [{ ...r }], rowCount: 1 };
  }
  if (sql.startsWith("UPDATE slot_requests SET status = 'withdrawn'")) {
    const r = memDb.slotRequests.find(
      (x) =>
        x.id === String(params[0]) &&
        x.school_id === String(params[1]) &&
        x.student_id === String(params[2]) &&
        x.status === 'pending',
    );
    if (!r) return { rows: [], rowCount: 0 };
    r.status = 'withdrawn';
    return { rows: [{ ...r }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.audits.push({
      event_type: String(params[0]),
      user_id: (params[1] as string | null) ?? null,
      details: params[4] ? JSON.parse(String(params[4])) : {},
    });
    return { rows: [], rowCount: 1 };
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

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';
import { setWebPushSenderForTest } from '../services/webPush.js';

function makeStudent(params: {
  id: string;
  full_name: string;
  email: string;
  license_class?: LicenseClass;
}): MemUser {
  return {
    id: params.id,
    school_id: SCHOOL_ID,
    email: params.email,
    role: 'student',
    full_name: params.full_name,
    short_code: params.full_name.slice(0, 3).toUpperCase(),
    instructor_id: INSTRUCTOR_1_ID,
    primary_instructor_id: INSTRUCTOR_1_ID,
    license_class: params.license_class ?? 'B',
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
    reminder_emails_enabled: false,
    reminders_master_enabled: false,
    notify_on_student_cancel: false,
    push_on_student_cancel: false,
    min_cancel_notice_hours: 24,
    custom_free_cancellation_hours: null,
    open_for_short_notice: true,
    allow_spontaneous_slot_offers: true,
    is_active: true,
    email_verified: true,
    admin_approved: true,
    home_street: 'Leopoldstr. 14',
    home_postal_code: '80802',
    home_city: 'München',
    home_lat: 48.156,
    home_lng: 11.586,
    default_branch_id: BRANCH_ID,
    onboarding_completed_at: new Date(),
    session_version: 1,
  };
}

function makeStaff(params: {
  id: string;
  role: 'school_admin' | 'instructor';
  full_name: string;
  email: string;
}): MemUser {
  return {
    id: params.id,
    school_id: SCHOOL_ID,
    email: params.email,
    role: params.role,
    full_name: params.full_name,
    short_code: null,
    instructor_id: null,
    primary_instructor_id: null,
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
    student_status: 'active',
    training_status: 'active',
    account_status: 'active',
    reminder_emails_enabled: false,
    reminders_master_enabled: true,
    notify_on_student_cancel: false,
    push_on_student_cancel: true,
    min_cancel_notice_hours: 24,
    custom_free_cancellation_hours: null,
    open_for_short_notice: true,
    allow_spontaneous_slot_offers: true,
    is_active: true,
    email_verified: true,
    admin_approved: true,
    home_street: 'Leopoldstr. 10',
    home_postal_code: '80802',
    home_city: 'München',
    home_lat: 48.155,
    home_lng: 11.585,
    default_branch_id: BRANCH_ID,
    onboarding_completed_at: new Date(),
    session_version: 1,
  };
}

describe('LH-M03: Self-Service Cancellation Policies, Standby Radar Push, Open Slots & Slot Requests', () => {
  beforeEach(() => {
    setWebPushSenderForTest(null);
    memDb.schools = [
      {
        id: SCHOOL_ID,
        name: 'Fahrschule Süd',
        address: 'Leopoldstr. 10, 80802 München',
        dpa_accepted_at: new Date(),
        dpa_version: '1.0',
        created_at: new Date(),
        free_cancellation_hours: 24,
        weekend_free_cancellation_hours: 48,
        cancellation_class_overrides: { BE: 48 },
        billable_on_late_cancel: true,
        auto_trigger_standby_radar: true,
        standby_radar_trigger_hours: 72,
        cancellation_fee_notice: 'Gemäß Ausbildungsvertrag wird bei Absage < 24 Std. eine Ausfallgebühr fällig.',
        allow_student_slot_requests: true,
        auto_slot_swap_enabled: false,
        auto_slot_swap_max_candidates: 3,
        auto_slot_swap_cutoff_minutes: 120,
        auto_slot_swap_waive_fee_on_fill: true,
        enforce_fahrlg_limit: true,
        max_daily_practical_minutes: 495,
        fahrlg_enforcement_mode: 'strict_block',
        count_practical_exams_in_495_limit: true,
        mandatory_break_after_minutes: 270,
        mandatory_break_duration_minutes: 30,
        mandatory_break_long_after_minutes: 405,
        mandatory_break_long_duration_minutes: 45,
      },
    ];
    memDb.users = [
      makeStaff({
        id: ADMIN_ID,
        role: 'school_admin',
        full_name: 'Admin Süd',
        email: 'admin@sued.de',
      }),
      makeStaff({
        id: INSTRUCTOR_1_ID,
        role: 'instructor',
        full_name: 'Fahrlehrer Eins',
        email: 'fl1@sued.de',
      }),
      makeStaff({
        id: INSTRUCTOR_2_ID,
        role: 'instructor',
        full_name: 'Fahrlehrer Zwei',
        email: 'fl2@sued.de',
      }),
      makeStudent({
        id: STU_CANCEL_ID,
        full_name: 'Max Geheimmuster',
        email: 'max@example.de',
      }),
      makeStudent({
        id: STU_CAND_1_ID,
        full_name: 'Lisa Nachrücker',
        email: 'lisa@example.de',
      }),
      makeStudent({
        id: STU_CAND_2_ID,
        full_name: 'Tom Schnellbucher',
        email: 'tom@example.de',
      }),
    ];
    memDb.rides = [];
    memDb.openSlots = [];
    memDb.slotRequests = [];
    memDb.subscriptions = [
      {
        id: 'sub-fl1',
        user_id: INSTRUCTOR_1_ID,
        school_id: SCHOOL_ID,
        endpoint: 'https://fcm.googleapis.com/fcm/send/fl1-device',
        p256dh_key: 'p256dh-test',
        auth_key: 'auth-test',
        device_label: 'Android Diensthandy',
        is_active: true,
        last_used_at: null,
        created_at: new Date(),
      },
    ];
    memDb.audits = [];
  });

  it('enforces school_admin RBAC on PATCH /api/school/cancellation-policy', async () => {
    const app = await createApp();
    try {
      const instrToken = signJwt({
        sub: INSTRUCTOR_1_ID,
        email: 'fl1@sued.de',
        role: 'instructor',
        sessionVersion: 1,
      });
      const adminToken = signJwt({
        sub: ADMIN_ID,
        email: 'admin@sued.de',
        role: 'school_admin',
        sessionVersion: 1,
      });

      const denied = await app.inject({
        method: 'PATCH',
        url: '/api/school/cancellation-policy',
        headers: { authorization: `Bearer ${instrToken}` },
        payload: {
          freeCancellationHours: 36,
          billableOnLateCancel: true,
          autoTriggerStandbyRadar: true,
          standbyRadarTriggerHours: 72,
          allowStudentSlotRequests: true,
        },
      });
      expect(denied.statusCode).toBe(403);

      const allowed = await app.inject({
        method: 'PATCH',
        url: '/api/school/cancellation-policy',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          freeCancellationHours: 36,
          weekendFreeCancellationHours: 48,
          cancellationClassOverrides: { BE: 72 },
          billableOnLateCancel: true,
          autoTriggerStandbyRadar: true,
          standbyRadarTriggerHours: 72,
          cancellationFeeNotice: 'Neue Frist 36 Std.',
          allowStudentSlotRequests: true,
        },
      });
      expect(allowed.statusCode).toBe(200);
      expect(allowed.json().school.cancellationPolicy).toMatchObject({
        freeCancellationHours: 36,
        weekendFreeCancellationHours: 48,
        cancellationClassOverrides: { BE: 72 },
        allowStudentSlotRequests: true,
      });
    } finally {
      await app.close();
    }
  });

  it('marks late cancellation (<24h) as cancelled_billable with IP hash, computes standby radar & sends GDPR-clean Web Push', async () => {
    const soonSlot = berlinDateTimeFromNow(10); // 10h ahead -> inside 24h & 72h window
    const lateRideId = '77777777-7777-4777-8777-777777777701';
    memDb.rides.push({
      id: lateRideId,
      school_id: SCHOOL_ID,
      instructor_id: INSTRUCTOR_1_ID,
      created_by_user_id: INSTRUCTOR_1_ID,
      student_id: STU_CANCEL_ID,
      branch_id: BRANCH_ID,
      vehicle_id: VEH_MANUAL_ID,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: null,
      internal_notes: null,
      lesson_date: soonSlot.date,
      start_time: soonSlot.startTime,
      end_time: soonSlot.endTime,
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort Max',
      pickup_address: 'Leopoldstr. 14, 80802 München',
      pickup_lat: 48.156,
      pickup_lng: 11.586,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort Max',
      dropoff_address: 'Leopoldstr. 14, 80802 München',
      dropoff_lat: 48.156,
      dropoff_lng: 11.586,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      cancellation_actor: null,
      billable_reason: null,
      cancellation_ip_hash: null,
      cancellation_fee_acknowledged: false,
      standby_radar_candidates: null,
      standby_radar_computed_at: null,
      ai_note: null,
      source: 'manual',
      filled_cancelled_ride_id: null,
      signature_status: 'unsigned',
      is_published: true,
      published_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    });

    const sentPushes: Array<{ endpoint: string; body: string }> = [];
    setWebPushSenderForTest(async (sub, payloadJson) => {
      sentPushes.push({ endpoint: sub.endpoint, body: payloadJson });
    });

    const app = await createApp();
    try {
      const stuToken = signJwt({
        sub: STU_CANCEL_ID,
        email: 'max@example.de',
        role: 'student',
        sessionVersion: 1,
      });

      // Explicit acknowledgeCancellationFee: false rejected with 400
      const noAck = await app.inject({
        method: 'PATCH',
        url: `/api/student/lessons/${lateRideId}/status`,
        headers: { authorization: `Bearer ${stuToken}` },
        payload: {
          status: 'cancelled',
          reason: 'Krank',
          acknowledgeCancellationFee: false,
        },
      });
      expect(noAck.statusCode).toBe(400);

      // With acknowledgement -> cancelled_billable + standby radar + Web Push
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/student/lessons/${lateRideId}/status`,
        headers: { authorization: `Bearer ${stuToken}` },
        payload: {
          status: 'cancelled',
          reason: 'Spontan verhindert',
          acknowledgeCancellationFee: true,
        },
      });
      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.isShortNotice).toBe(true);
      expect(json.isBillable).toBe(true);
      expect(json.billableReason).toContain('Kurzfristige Absage');
      expect(json.standbyRadar.triggered).toBe(true);
      expect(json.standbyRadar.candidateCount).toBeGreaterThanOrEqual(1);
      expect(json.standbyRadar.pushSentDevices).toBe(1);

      const stored = memDb.rides.find((r) => r.id === lateRideId)!;
      expect(stored.status).toBe('cancelled_billable');
      expect(stored.cancellation_actor).toBe('student');
      expect(stored.cancellation_ip_hash).toBeTruthy();
      expect(stored.cancellation_fee_acknowledged).toBe(true);
      expect(Array.isArray(stored.standby_radar_candidates)).toBe(true);

      expect(sentPushes).toHaveLength(1);
      expect(sentPushes[0]!.body).not.toContain('Geheimmuster');
      expect(sentPushes[0]!.body).toContain('passende Nachrücker bereit');
      const pushParsed = JSON.parse(sentPushes[0]!.body);
      expect(pushParsed.title).toContain('Kurzfristige Absage');
      expect(pushParsed.data.standby_candidates_count).toBeGreaterThanOrEqual(1);
    } finally {
      await app.close();
    }
  });

  it('treats timely cancellation (>24h / 36h before start on weekday) as cancelled_by_student and not billable', async () => {
    memDb.schools[0]!.weekend_free_cancellation_hours = 24;
    const futureSlot = berlinDateTimeFromNow(36);
    const timelyRideId = '77777777-7777-4777-8777-777777777702';
    memDb.rides.push({
      id: timelyRideId,
      school_id: SCHOOL_ID,
      instructor_id: INSTRUCTOR_1_ID,
      created_by_user_id: INSTRUCTOR_1_ID,
      student_id: STU_CANCEL_ID,
      branch_id: BRANCH_ID,
      vehicle_id: VEH_MANUAL_ID,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: null,
      internal_notes: null,
      lesson_date: futureSlot.date,
      start_time: futureSlot.startTime,
      end_time: futureSlot.endTime,
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort Max',
      pickup_address: 'Leopoldstr. 14, 80802 München',
      pickup_lat: 48.156,
      pickup_lng: 11.586,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort Max',
      dropoff_address: 'Leopoldstr. 14, 80802 München',
      dropoff_lat: 48.156,
      dropoff_lng: 11.586,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      cancellation_actor: null,
      billable_reason: null,
      cancellation_ip_hash: null,
      cancellation_fee_acknowledged: false,
      standby_radar_candidates: null,
      standby_radar_computed_at: null,
      ai_note: null,
      source: 'manual',
      filled_cancelled_ride_id: null,
      signature_status: 'unsigned',
      is_published: true,
      published_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    });

    const app = await createApp();
    try {
      const stuToken = signJwt({
        sub: STU_CANCEL_ID,
        email: 'max@example.de',
        role: 'student',
        sessionVersion: 1,
      });

      const res = await app.inject({
        method: 'PATCH',
        url: `/api/student/lessons/${timelyRideId}/status`,
        headers: { authorization: `Bearer ${stuToken}` },
        payload: { status: 'cancelled', reason: 'Rechtzeitig verschoben' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().isBillable).toBe(false);
      expect(res.json().isShortNotice).toBe(false);
      expect(memDb.rides.find((r) => r.id === timelyRideId)?.status).toBe('cancelled_by_student');
    } finally {
      await app.close();
    }
  });

  it('handles open booking slots FCFS atomically (201 vs 409) and enforces instructor ownership on DELETE', async () => {
    const app = await createApp();
    try {
      const inst1Token = signJwt({
        sub: INSTRUCTOR_1_ID,
        email: 'fl1@sued.de',
        role: 'instructor',
        sessionVersion: 1,
      });
      const inst2Token = signJwt({
        sub: INSTRUCTOR_2_ID,
        email: 'fl2@sued.de',
        role: 'instructor',
        sessionVersion: 1,
      });
      const cand1Token = signJwt({
        sub: STU_CAND_1_ID,
        email: 'lisa@example.de',
        role: 'student',
        sessionVersion: 1,
      });
      const cand2Token = signJwt({
        sub: STU_CAND_2_ID,
        email: 'tom@example.de',
        role: 'student',
        sessionVersion: 1,
      });

      const slotDate = berlinDateTimeFromNow(48).date;
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/open-slots',
        headers: { authorization: `Bearer ${inst1Token}` },
        payload: {
          slotDate,
          startTime: '14:00',
          endTime: '15:30',
          vehicleId: VEH_MANUAL_ID,
          category: 'regular',
          pickupNote: 'Treffpunkt Hauptfiliale',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const slotId = createRes.json().slot.id as string;

      // Colleague cannot delete instructor 1's slot
      const forbiddenDel = await app.inject({
        method: 'DELETE',
        url: `/api/open-slots/${slotId}`,
        headers: { authorization: `Bearer ${inst2Token}` },
      });
      expect(forbiddenDel.statusCode).toBe(403);

      // Student 1 sees eligible open slot
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/student/open-slots',
        headers: { authorization: `Bearer ${cand1Token}` },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().slots.some((s: any) => s.id === slotId)).toBe(true);

      // Student 1 books first -> 201
      const book1 = await app.inject({
        method: 'POST',
        url: `/api/student/open-slots/${slotId}/book`,
        headers: { authorization: `Bearer ${cand1Token}` },
        payload: {},
      });
      expect(book1.statusCode).toBe(201);
      expect(book1.json().rideId).toBeTruthy();
      expect(memDb.rides.some((r) => r.id === book1.json().rideId)).toBe(true);

      // Student 2 tries second -> 409 conflict
      const book2 = await app.inject({
        method: 'POST',
        url: `/api/student/open-slots/${slotId}/book`,
        headers: { authorization: `Bearer ${cand2Token}` },
        payload: {},
      });
      expect(book2.statusCode).toBe(409);
    } finally {
      await app.close();
    }
  });

  it('creates student slot request, evaluates feasibility in inbox, approves once (200) and blocks double-approve (409)', async () => {
    const app = await createApp();
    try {
      const inst1Token = signJwt({
        sub: INSTRUCTOR_1_ID,
        email: 'fl1@sued.de',
        role: 'instructor',
        sessionVersion: 1,
      });
      const stuToken = signJwt({
        sub: STU_CAND_1_ID,
        email: 'lisa@example.de',
        role: 'student',
        sessionVersion: 1,
      });

      const reqDate = berlinDateTimeFromNow(72).date;
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/student/slot-requests',
        headers: { authorization: `Bearer ${stuToken}` },
        payload: {
          requestedDate: reqDate,
          windowStart: '10:00',
          windowEnd: '13:00',
          preferredDurationMin: 90,
          category: 'regular',
          pickupType: 'home',
          studentNote: 'Gerne Einparken üben',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const reqId = createRes.json().slotRequest.id as string;

      // Dispositions-Inbox shows request with live feasibility
      const inboxRes = await app.inject({
        method: 'GET',
        url: '/api/slot-requests?status=pending',
        headers: { authorization: `Bearer ${inst1Token}` },
      });
      expect(inboxRes.statusCode).toBe(200);
      const found = inboxRes.json().requests.find((r: any) => r.id === reqId);
      expect(found).toBeTruthy();
      expect(found.feasibility.canFit).toBe(true);
      expect(found.feasibility.proposedStartTime).toBe('10:00');
      expect(found.feasibility.proposedEndTime).toBe('11:30');

      // 1-click approve creates ride & sets approved
      const appRes = await app.inject({
        method: 'POST',
        url: `/api/slot-requests/${reqId}/approve`,
        headers: { authorization: `Bearer ${inst1Token}` },
        payload: {
          decisionNote: 'Passt perfekt!',
        },
      });
      expect(appRes.statusCode).toBe(200);
      expect(appRes.json().slotRequest.status).toBe('approved');
      expect(appRes.json().rideId).toBeTruthy();

      // Second approve -> 409
      const dupRes = await app.inject({
        method: 'POST',
        url: `/api/slot-requests/${reqId}/approve`,
        headers: { authorization: `Bearer ${inst1Token}` },
        payload: {},
      });
      expect(dupRes.statusCode).toBe(409);
    } finally {
      await app.close();
    }
  });
});
