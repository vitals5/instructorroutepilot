import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutgoingEmailPayload } from '../services/mailer.js';
import type {
  CompetencyAreaConfigDto,
  CompetencyStatus,
  LicenseClass,
  RideCategory,
  RideTransmissionType,
  SlotSwapOfferStatus,
} from '../types.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-v217-slot-swap!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-v217-slot-swap!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';
process.env.SMTP_HOST = 'smtp.example.test';
process.env.SMTP_PORT = '587';
process.env.SMTP_FROM_EMAIL = 'noreply@fahrschulen-routepilot.de';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const BRANCH_ID = 'bbbb2222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const DISPATCHER_ID = '11111111-1111-4111-8111-111111111112';
const INSTRUCTOR_ID = '11111111-1111-4111-8111-111111111113';
const STU_CANCEL_ID = '33333333-3333-4333-8333-333333333331';
const STU_CAND_B1_ID = '33333333-3333-4333-8333-333333333332';
const STU_CAND_B2_ID = '33333333-3333-4333-8333-333333333333';
const STU_OPT_OUT_ID = '33333333-3333-4333-8333-333333333334';
const STU_WRONG_TX_ID = '33333333-3333-4333-8333-333333333335';
const VEH_AUTO_ID = '44444444-4444-4444-8444-444444444441';
const VEH_MANUAL_ID = '44444444-4444-4444-8444-444444444442';

interface MemSchool {
  id: string;
  name: string;
  address: string;
  dpa_accepted_at: Date | null;
  dpa_version: string | null;
  created_at: Date;
  auto_slot_swap_enabled: boolean;
  auto_slot_swap_max_candidates: number;
  auto_slot_swap_cutoff_minutes: number;
  auto_slot_swap_waive_fee_on_fill: boolean;
  competency_areas_config: CompetencyAreaConfigDto[] | null;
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
  student_status: 'active' | 'paused' | 'completed';
  training_status: 'active' | 'paused' | 'passed' | 'archived';
  account_status: 'active';
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  notify_on_student_cancel: boolean;
  min_cancel_notice_hours: number;
  open_for_short_notice: boolean;
  allow_spontaneous_slot_offers: boolean;
  weekly_briefing_enabled: boolean;
  weekly_briefing_weekday: number;
  weekly_briefing_time: string;
  last_weekly_briefing_week: string | null;
  ical_feed_enabled: boolean;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id: string | null;
  onboarding_completed_at: Date | null;
  theory_exam_passed: boolean;
  basic_training_completed: boolean;
  exam_readiness_approved: boolean;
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
  billing_sync_status: string;
  billing_synced_at: Date | null;
  billing_synced_by_user_id: string | null;
  counted_units: number;
  counted_category: string | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  filled_cancelled_ride_id: string | null;
  signature_status: 'unsigned' | 'signed_in_car' | 'confirmed_via_portal';
  student_signature_data: string | null;
  signed_at: Date | null;
  is_published: boolean;
  published_at: Date | null;
  is_warm_up: boolean;
  created_at: Date;
  updated_at: Date;
}

interface MemSwapOffer {
  id: string;
  school_id: string;
  cancelled_ride_id: string;
  candidate_student_id: string;
  offer_token: string;
  status: SlotSwapOfferStatus;
  expires_at: Date;
  responded_at: Date | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  category: string;
  lesson_topic: string | null;
  pickup_type: string;
  pickup_label: string | null;
  pickup_address: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  created_at: Date;
}

interface MemCompetency {
  id: string;
  school_id: string;
  student_id: string;
  competency_key: string;
  status: CompetencyStatus;
  updated_by_instructor_id: string | null;
  updated_at: Date;
}

interface MemJob {
  id: string;
  job_type: string;
  idempotency_key: string;
  instructor_id: string;
  student_id: string | null;
  lesson_id: string | null;
  recipient_email: string;
  payload: Record<string, unknown>;
  scheduled_for: Date;
  next_attempt_at: Date;
  status: string;
  attempts: number;
  max_attempts: number;
  sent_at: Date | null;
  last_error: string | null;
}

interface MemExamSession {
  id: string;
  school_id: string;
  instructor_id: string;
  vehicle_id: string;
  exam_date: string;
  exam_location_label: string;
  exam_location_address: string;
  slots: Array<{
    examRideId: string;
    studentId: string;
    studentName: string;
    examStartTime: string;
    examEndTime: string;
    examDurationMin: number;
    examStatus: string;
  }>;
}

interface MemTimeBlock {
  id: string;
  school_id: string;
  instructor_id: string | null;
  block_category: string;
  title: string;
  block_date: string;
  start_time: string;
  end_time: string;
}

const memDb = {
  schools: [] as MemSchool[],
  users: [] as MemUser[],
  rides: [] as MemRide[],
  swapOffers: [] as MemSwapOffer[],
  competencies: [] as MemCompetency[],
  jobs: [] as MemJob[],
  examSessions: [] as MemExamSession[],
  timeBlocks: [] as MemTimeBlock[],
  audits: [] as Array<{ event_type: string; user_id: string | null; details: unknown }>,
};

function normSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

const VEHICLES = [
  {
    id: VEH_AUTO_ID,
    school_id: SCHOOL_ID,
    instructor_id: ADMIN_ID,
    default_instructor_id: ADMIN_ID,
    code: 'B-AUTO-1',
    label: 'VW ID.3 Automatik',
    vehicle_type: 'car_automatic',
    transmission: 'automatic',
    compatible_classes: ['B78', 'B197'],
    home_location: 'Hauptfiliale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: true,
    is_active: true,
    color: '#0f766e',
  },
  {
    id: VEH_MANUAL_ID,
    school_id: SCHOOL_ID,
    instructor_id: ADMIN_ID,
    default_instructor_id: ADMIN_ID,
    code: 'B-SCHALT-1',
    label: 'VW Golf Schalter',
    vehicle_type: 'car_manual',
    transmission: 'manual',
    compatible_classes: ['B', 'B197'],
    home_location: 'Hauptfiliale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: true,
    is_active: true,
    color: '#0284c7',
  },
];

const BRANCHES = [
  {
    id: BRANCH_ID,
    school_id: SCHOOL_ID,
    instructor_id: ADMIN_ID,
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
    vehicle_type: veh?.vehicle_type ?? 'car_automatic',
    secondary_vehicle_code: null,
    secondary_vehicle_label: null,
    secondary_vehicle_type: null,
    branch_name: 'Hauptfiliale München',
  };
}

async function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): Promise<{ rows: any[]; rowCount: number }> {
  const sql = normSql(rawSql);

  if (sql.startsWith('SELECT pg_advisory_xact_lock')) {
    return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
  }

  // Auth middleware user lookup
  if (sql.includes('FROM users') && sql.includes('is_active') && sql.includes('WHERE id = $1') && sql.includes('school_id') && !sql.includes('weekly_briefing')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u, email_verified: true, admin_approved: true }] : [], rowCount: u ? 1 : 0 };
  }

  // driving_schools lookups & updates
  if (sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools WHERE id = $1')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('SELECT avg_unit_revenue_eur FROM driving_schools WHERE id = $1')) {
    return { rows: [{ avg_unit_revenue_eur: 60 }], rowCount: 1 };
  }
  if (sql.startsWith('SELECT enforce_fahrlg_limit,')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('SELECT auto_slot_swap_enabled, auto_slot_swap_max_candidates')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('SELECT auto_slot_swap_enabled, auto_slot_swap_waive_fee_on_fill FROM driving_schools WHERE id = $1')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return { rows: s ? [{ ...s }] : [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('SELECT competency_areas_config FROM driving_schools WHERE id = $1')) {
    const s = memDb.schools.find((x) => x.id === String(params[0]));
    return {
      rows: s ? [{ competency_areas_config: s.competency_areas_config }] : [],
      rowCount: s ? 1 : 0,
    };
  }
  if (sql.startsWith('UPDATE driving_schools SET auto_slot_swap_enabled = $1')) {
    const s = memDb.schools.find((x) => x.id === String(params[4]));
    if (s) {
      s.auto_slot_swap_enabled = Boolean(params[0]);
      s.auto_slot_swap_max_candidates = Number(params[1]);
      s.auto_slot_swap_cutoff_minutes = Number(params[2]);
      s.auto_slot_swap_waive_fee_on_fill = Boolean(params[3]);
    }
    return { rows: [], rowCount: s ? 1 : 0 };
  }
  if (sql.startsWith('UPDATE driving_schools SET competency_areas_config = $1::jsonb')) {
    const s = memDb.schools.find((x) => x.id === String(params[1]));
    if (s) {
      s.competency_areas_config = params[0]
        ? (JSON.parse(String(params[0])) as CompetencyAreaConfigDto[])
        : null;
    }
    return { rows: [], rowCount: s ? 1 : 0 };
  }

  // Competency checks
  if (sql.includes('FROM student_competency_checks') && sql.includes('ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.competencies
      .filter((c) => ids.includes(c.student_id))
      .map((c) => ({ ...c }));
    return { rows, rowCount: rows.length };
  }
  if (sql.startsWith('INSERT INTO student_competency_checks')) {
    const schoolId = String(params[0]);
    const studentId = String(params[1]);
    const key = String(params[2]);
    const status = String(params[3]) as CompetencyStatus;
    const instId = (params[4] as string | null) ?? null;
    const existing = memDb.competencies.find(
      (c) => c.student_id === studentId && c.competency_key === key,
    );
    if (existing) {
      existing.status = status;
      existing.updated_by_instructor_id = instId;
      existing.updated_at = new Date();
    } else {
      memDb.competencies.push({
        id: randomUUID(),
        school_id: schoolId,
        student_id: studentId,
        competency_key: key,
        status,
        updated_by_instructor_id: instId,
        updated_at: new Date(),
      });
    }
    return { rows: [], rowCount: 1 };
  }

  // Student queries & profile
  if (sql.includes("WHERE u.id = $1 AND u.role = 'student'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]) && x.role === 'student');
    if (!u) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((x) => x.id === (u.primary_instructor_id ?? u.instructor_id));
    const sch = memDb.schools.find((s) => s.id === u.school_id);
    return {
      rows: [
        {
          ...u,
          school_name: sch?.name ?? 'Fahrschule',
          instructor_name: inst?.full_name ?? 'Fahrlehrer',
          instructor_reminders_enabled: inst?.reminders_master_enabled ?? true,
          min_cancel_notice_hours: inst?.min_cancel_notice_hours ?? 24,
          branch_name: BRANCHES[0].name,
          branch_street: BRANCHES[0].street,
          branch_postal_code: BRANCHES[0].postal_code,
          branch_city: BRANCHES[0].city,
        },
      ],
      rowCount: 1,
    };
  }
  if (sql.startsWith('SELECT allow_spontaneous_slot_offers FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ allow_spontaneous_slot_offers: u.allow_spontaneous_slot_offers }] : [],
      rowCount: u ? 1 : 0,
    };
  }
  if (sql.includes("WHERE id = $1 AND role = 'student'") && !sql.includes('UPDATE')) {
    const u = memDb.users.find((x) => x.id === String(params[0]) && x.role === 'student');
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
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
  if (sql.includes('UPDATE users') && sql.includes("role = 'student'") && sql.includes('allow_spontaneous_slot_offers')) {
    const val = Boolean(params[0]);
    const u = memDb.users.find((x) => x.id === String(params[1]) && x.role === 'student');
    if (u) {
      u.allow_spontaneous_slot_offers = val;
      u.open_for_short_notice = val;
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }
  if (sql.includes('UPDATE users SET') && sql.includes("role = 'student'")) {
    const stuId = String(params[params.length - 1]);
    const u = memDb.users.find((x) => x.id === stuId && x.role === 'student');
    if (u && sql.includes('open_for_short_notice =')) {
      u.open_for_short_notice = Boolean(params[0]);
      u.allow_spontaneous_slot_offers = Boolean(params[0]);
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  // Weekly briefing user queries & updates
  if (sql.startsWith('SELECT weekly_briefing_enabled, weekly_briefing_weekday, weekly_briefing_time, last_weekly_briefing_week FROM users')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u
        ? [
            {
              weekly_briefing_enabled: u.weekly_briefing_enabled,
              weekly_briefing_weekday: u.weekly_briefing_weekday,
              weekly_briefing_time: u.weekly_briefing_time,
              last_weekly_briefing_week: u.last_weekly_briefing_week,
            },
          ]
        : [],
      rowCount: u ? 1 : 0,
    };
  }
  if (sql.startsWith('UPDATE users SET weekly_briefing_enabled = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[3]));
    if (u) {
      u.weekly_briefing_enabled = Boolean(params[0]);
      u.weekly_briefing_weekday = Number(params[1]);
      u.weekly_briefing_time = String(params[2]);
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }
  if (sql.includes("COALESCE(weekly_briefing_enabled, FALSE) = TRUE")) {
    const rows = memDb.users
      .filter(
        (u) =>
          (u.role === 'instructor' || u.role === 'school_admin') &&
          u.is_active &&
          u.weekly_briefing_enabled &&
          Boolean(u.email),
      )
      .map((u) => ({ ...u }));
    return { rows, rowCount: rows.length };
  }
  if (sql.startsWith('SELECT u.id, u.full_name, ds.name AS school_name')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    const sch = u ? memDb.schools.find((s) => s.id === u.school_id) : null;
    return {
      rows: u
        ? [
            {
              id: u.id,
              full_name: u.full_name,
              school_name: sch?.name ?? null,
              ical_feed_enabled: u.ical_feed_enabled,
            },
          ]
        : [],
      rowCount: u ? 1 : 0,
    };
  }
  if (sql.startsWith('SELECT email, is_active, COALESCE(weekly_briefing_enabled, FALSE) AS weekly_briefing_enabled FROM users')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }
  if (sql.startsWith('UPDATE users SET last_weekly_briefing_week = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[1]));
    if (u) u.last_weekly_briefing_week = String(params[0]);
    return { rows: [], rowCount: u ? 1 : 0 };
  }
  if (sql.includes("FROM users WHERE id = $1 AND role IN ('instructor', 'school_admin')")) {
    const u = memDb.users.find(
      (x) => x.id === String(params[0]) && (x.role === 'instructor' || x.role === 'school_admin'),
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }
  if (sql.startsWith('SELECT id, full_name, email FROM users WHERE school_id = $1') || sql.startsWith('SELECT id, full_name, email FROM users WHERE id = $1')) {
    if (sql.includes('WHERE id = $1')) {
      const u = memDb.users.find((x) => x.id === String(params[0]));
      return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
    }
    const instId = String(params[1] ?? '');
    const rows = memDb.users
      .filter(
        (u) =>
          u.school_id === String(params[0]) &&
          u.is_active &&
          (u.id === instId || u.role === 'dispatcher' || u.role === 'school_admin'),
      )
      .map((u) => ({ ...u }));
    return { rows, rowCount: rows.length };
  }
  if (sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1')) {
    const rows = memDb.users
      .filter((u) => u.school_id === String(params[0]) && (u.role === 'school_admin' || u.role === 'instructor'))
      .map((u) => ({ ...u }));
    return { rows, rowCount: rows.length };
  }

  // Vehicles, branches, work_rules, exam_sessions, time_blocks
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
          active_days: [1, 2, 3, 4, 5, 6],
          day_schedules: null,
          start_time: '07:00',
          end_time: '20:00',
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
  if (sql.includes('FROM exam_sessions')) {
    const scope = String(params[0]);
    const rows = memDb.examSessions
      .filter((s) => s.school_id === scope)
      .map((s) => ({
        ...s,
        instructor_name: memDb.users.find((u) => u.id === s.instructor_id)?.full_name ?? null,
        vehicle_code: VEHICLES.find((v) => v.id === s.vehicle_id)?.code ?? 'B-AUTO-1',
        vehicle_label: VEHICLES.find((v) => v.id === s.vehicle_id)?.label ?? 'Fahrzeug',
        vehicle_type: 'car_automatic',
        vehicle_transmission: 'automatic',
        secondary_vehicle_id: null,
        secondary_vehicle_code: null,
        secondary_vehicle_label: null,
        secondary_vehicle_type: null,
        notes: null,
        created_at: new Date(),
      }));
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM planned_rides pr') && sql.includes('exam_session_id = ANY')) {
    const out: any[] = [];
    for (const es of memDb.examSessions) {
      for (const sl of es.slots) {
        out.push({
          id: sl.examRideId,
          exam_session_id: es.id,
          is_warm_up: false,
          student_id: sl.studentId,
          student_name: sl.studentName,
          license_class: 'B',
          practical_exam_status: 'scheduled',
          practical_exam_failed_at: null,
          start_time: sl.examStartTime,
          end_time: sl.examEndTime,
          duration_min: sl.examDurationMin,
          status: sl.examStatus,
          billable_exam_fee: true,
          dropoff_label: 'TÜV',
          dropoff_address: 'TÜV',
          pickup_label: 'TÜV',
          pickup_address: 'TÜV',
        });
      }
    }
    return { rows: out, rowCount: out.length };
  }
  if (sql.includes('FROM schedule_time_blocks')) {
    const rows = memDb.timeBlocks.map((tb) => ({
      ...tb,
      branch_id: null,
      buffer_before_min: 0,
      buffer_after_min: 0,
      notes: null,
      created_at: new Date(),
      updated_at: new Date(),
    }));
    return { rows, rowCount: rows.length };
  }

  // planned_rides queries
  if (sql.startsWith('SELECT pr.id, pr.instructor_id,') && !sql.includes('FOR UPDATE OF pr')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[0]) && x.student_id === String(params[1]),
    );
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
  if (sql.includes('FROM planned_rides') && sql.includes('filled_cancelled_ride_id = $1')) {
    const rows = memDb.rides.filter(
      (r) =>
        r.filled_cancelled_ride_id === String(params[0]) &&
        !['cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show'].includes(r.status),
    );
    return { rows: rows.map((r) => ({ id: r.id })), rowCount: rows.length };
  }
  if (sql.startsWith('SELECT id, start_time, end_time, status FROM planned_rides WHERE instructor_id = $1')) {
    const instId = String(params[0]);
    const dateIso = String(params[1]);
    const rows = memDb.rides.filter(
      (r) =>
        r.instructor_id === instId &&
        r.lesson_date === dateIso &&
        !['cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show'].includes(r.status),
    );
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }
  if (
    sql.includes('FROM planned_rides') &&
    (sql.includes('WHERE id = $1') || sql.includes('WHERE pr.id = $1')) &&
    sql.includes('FOR UPDATE OF pr')
  ) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id);
    return {
      rows: [
        {
          ...r,
          student_lesson_duration_min: stu?.lesson_duration_min ?? 45,
          default_unit_duration: 45,
        },
      ],
      rowCount: 1,
    };
  }
  if (sql.startsWith("UPDATE planned_rides SET status = 'completed'") && sql.includes("signature_status = 'signed_in_car'")) {
    const r = memDb.rides.find((x) => x.id === String(params[4]));
    if (r) {
      r.status = 'completed';
      r.signature_status = 'signed_in_car';
      r.student_signature_data = String(params[2]);
      r.signed_at = new Date(String(params[3]));
      if (params[0]) r.lesson_topic = params[1] ? String(params[1]) : null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }
  if (sql.includes('FROM planned_rides') && sql.includes('WHERE id = $1')) {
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
    const rows = memDb.rides
      .filter((r) => r.student_id === String(params[0]))
      .map(projectRide);
    return { rows, rowCount: rows.length };
  }
  if (
    sql.includes('FROM planned_rides pr') &&
    (sql.includes('WHERE pr.instructor_id = $1') || sql.includes('WHERE (pr.school_id = $1') || sql.includes('WHERE pr.school_id = $1'))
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
      status: String(params[25]),
      cancellation_reason: null,
      cancelled_at: null,
      billing_sync_status: 'pending',
      billing_synced_at: null,
      billing_synced_by_user_id: null,
      counted_units: 0,
      counted_category: null,
      ai_note: (params[26] as string | null) ?? null,
      source: 'manual',
      lesson_topic: (params[28] as string | null) ?? null,
      internal_notes: (params[29] as string | null) ?? null,
      filled_cancelled_ride_id: (params[30] as string | null) ?? null,
      signature_status: 'unsigned',
      student_signature_data: null,
      signed_at: null,
      is_published: true,
      published_at: new Date(),
      is_warm_up: false,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.rides.push(ride);
    return { rows: [{ id }], rowCount: 1 };
  }
  if (sql.startsWith("UPDATE planned_rides SET status = 'cancelled_free'")) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (r) {
      r.status = 'cancelled_free';
      r.billing_sync_status = 'pending';
      r.billing_synced_at = null;
      r.billing_synced_by_user_id = null;
      r.ai_note = String(params[1]);
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // slot_swap_offers queries & mutations
  if (sql.startsWith('INSERT INTO slot_swap_offers (')) {
    const id = randomUUID();
    memDb.swapOffers.push({
      id,
      school_id: String(params[0]),
      cancelled_ride_id: String(params[1]),
      candidate_student_id: String(params[2]),
      offer_token: String(params[3]),
      status: 'pending',
      expires_at: new Date(String(params[4])),
      responded_at: null,
      vehicle_id: (params[5] as string | null) ?? null,
      secondary_vehicle_id: (params[6] as string | null) ?? null,
      category: String(params[7] ?? 'regular'),
      lesson_topic: (params[8] as string | null) ?? null,
      pickup_type: String(params[9] ?? 'home'),
      pickup_label: (params[10] as string | null) ?? null,
      pickup_address: (params[11] as string | null) ?? null,
      pickup_lat: (params[12] as number | null) ?? null,
      pickup_lng: (params[13] as number | null) ?? null,
      created_at: new Date(),
    });
    return { rows: [{ id }], rowCount: 1 };
  }
  if (sql.includes('FROM slot_swap_offers sso JOIN planned_rides pr') && sql.includes('WHERE sso.offer_token = $1')) {
    const off = memDb.swapOffers.find((o) => o.offer_token === String(params[0]));
    if (!off) return { rows: [], rowCount: 0 };
    const r = memDb.rides.find((x) => x.id === off.cancelled_ride_id)!;
    const stu = memDb.users.find((u) => u.id === off.candidate_student_id)!;
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
    const sch = memDb.schools.find((s) => s.id === off.school_id);
    const veh = VEHICLES.find((v) => v.id === (off.vehicle_id ?? r.vehicle_id));
    return {
      rows: [
        {
          ...off,
          pickup_address: off.pickup_address ?? r.pickup_address,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          end_time: r.end_time,
          duration_min: r.duration_min,
          instructor_id: r.instructor_id,
          instructor_name: inst?.full_name ?? 'Fahrlehrer',
          school_name: sch?.name ?? 'Fahrschule',
          student_full_name: stu.full_name,
          student_is_active: stu.is_active,
          student_training_status: stu.training_status,
          vehicle_code: veh?.code ?? null,
          vehicle_label: veh?.label ?? null,
        },
      ],
      rowCount: 1,
    };
  }
  if (sql.includes('FROM slot_swap_offers') && sql.includes('WHERE offer_token = $1') && sql.includes('FOR UPDATE')) {
    const off = memDb.swapOffers.find((o) => o.offer_token === String(params[0]));
    return { rows: off ? [{ ...off }] : [], rowCount: off ? 1 : 0 };
  }
  if (sql.startsWith('SELECT status, expires_at FROM slot_swap_offers WHERE id = $1')) {
    const off = memDb.swapOffers.find((o) => o.id === String(params[0]));
    return { rows: off ? [{ status: off.status, expires_at: off.expires_at }] : [], rowCount: off ? 1 : 0 };
  }
  if (sql.startsWith("UPDATE slot_swap_offers SET status = 'accepted'")) {
    const off = memDb.swapOffers.find((o) => o.id === String(params[0]));
    if (off) {
      off.status = 'accepted';
      off.responded_at = new Date(String(params[1]));
    }
    return { rows: [], rowCount: off ? 1 : 0 };
  }
  if (sql.startsWith("UPDATE slot_swap_offers SET status = 'expired'") && sql.includes('cancelled_ride_id = $1')) {
    let cnt = 0;
    for (const o of memDb.swapOffers) {
      if (o.cancelled_ride_id === String(params[0]) && o.id !== String(params[1]) && o.status === 'pending') {
        o.status = 'expired';
        o.responded_at = o.responded_at ?? new Date(String(params[2]));
        cnt += 1;
      }
    }
    return { rows: [], rowCount: cnt };
  }
  if (sql.startsWith("UPDATE slot_swap_offers SET status = 'expired'") && sql.includes('WHERE id = $1')) {
    const o = memDb.swapOffers.find((x) => x.id === String(params[0]));
    if (o) o.status = 'expired';
    return { rows: [], rowCount: o ? 1 : 0 };
  }
  if (sql.startsWith("UPDATE slot_swap_offers SET status = 'declined'")) {
    const o = memDb.swapOffers.find((x) => x.offer_token === String(params[0]) && x.status === 'pending');
    if (!o) return { rows: [], rowCount: 0 };
    o.status = 'declined';
    o.responded_at = new Date();
    return {
      rows: [{ id: o.id, school_id: o.school_id, cancelled_ride_id: o.cancelled_ride_id, candidate_student_id: o.candidate_student_id }],
      rowCount: 1,
    };
  }
  if (sql.includes('FROM slot_swap_offers sso JOIN planned_rides pr') && sql.includes('WHERE sso.candidate_student_id = $1')) {
    const rows = memDb.swapOffers
      .filter((o) => o.candidate_student_id === String(params[0]) && o.status === 'pending' && o.expires_at.getTime() > Date.now())
      .map((o) => {
        const r = memDb.rides.find((x) => x.id === o.cancelled_ride_id)!;
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const veh = VEHICLES.find((v) => v.id === (o.vehicle_id ?? r.vehicle_id));
        return {
          ...o,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          end_time: r.end_time,
          duration_min: r.duration_min,
          instructor_name: inst?.full_name ?? null,
          vehicle_code: veh?.code ?? null,
          vehicle_label: veh?.label ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM slot_swap_offers sso JOIN planned_rides pr') && sql.includes('WHERE sso.school_id = $1')) {
    const rideFilter = params[1] ? String(params[1]) : null;
    const rows = memDb.swapOffers
      .filter((o) => o.school_id === String(params[0]) && (!rideFilter || o.cancelled_ride_id === rideFilter))
      .map((o) => {
        const r = memDb.rides.find((x) => x.id === o.cancelled_ride_id)!;
        const stu = memDb.users.find((u) => u.id === o.candidate_student_id);
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        return {
          ...o,
          candidate_student_name: stu?.full_name ?? null,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          end_time: r.end_time,
          duration_min: r.duration_min,
          instructor_name: inst?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  // Notification jobs
  if (sql.startsWith('INSERT INTO notification_jobs')) {
    let job: MemJob | null = null;
    if (sql.includes("'slot_swap_offer'")) {
      // $1 key, $2 inst, $3 stu, $4 ride, $5 email, $6 payload, $7 now
      const pTime = new Date(String(params[6]));
      job = {
        id: randomUUID(),
        job_type: 'slot_swap_offer',
        idempotency_key: String(params[0]),
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: String(params[3]),
        recipient_email: String(params[4]),
        payload: JSON.parse(String(params[5])),
        scheduled_for: pTime,
        next_attempt_at: pTime,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        sent_at: null,
        last_error: null,
      };
    } else if (sql.includes("'weekly_instructor_briefing'")) {
      // $1 key, $2 inst, $3 email, $4 payload, $5 now
      const pTime = new Date(String(params[4]));
      job = {
        id: randomUUID(),
        job_type: 'weekly_instructor_briefing',
        idempotency_key: String(params[0]),
        instructor_id: String(params[1]),
        student_id: null,
        lesson_id: null,
        recipient_email: String(params[2]),
        payload: JSON.parse(String(params[3])),
        scheduled_for: pTime,
        next_attempt_at: pTime,
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        sent_at: null,
        last_error: null,
      };
    }
    if (job) {
      if (memDb.jobs.some((j) => j.idempotency_key === job!.idempotency_key)) {
        return { rows: [], rowCount: 0 };
      }
      memDb.jobs.push(job);
      return { rows: [{ id: job.id }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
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
  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'")) {
    return { rows: [], rowCount: 0 };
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
import { setMailSenderForTest } from '../services/mailer.js';
import { processDueNotificationJobs } from '../services/notifications.js';
import { DEFAULT_COMPETENCY_AREAS, evaluateStudentCompetencySummary } from '../services/competencies.js';
import { runWeeklyInstructorBriefingTick } from '../services/weeklyBriefing.js';

function makeStudent(params: {
  id: string;
  full_name: string;
  email: string;
  license_class: LicenseClass;
  allow_spontaneous_slot_offers?: boolean;
  completed_regular_units?: number;
  b197_switch_at_lesson?: number | null;
}): MemUser {
  const allow = params.allow_spontaneous_slot_offers ?? true;
  return {
    id: params.id,
    school_id: SCHOOL_ID,
    email: params.email,
    role: 'student',
    full_name: params.full_name,
    short_code: params.full_name.slice(0, 3).toUpperCase(),
    instructor_id: ADMIN_ID,
    primary_instructor_id: ADMIN_ID,
    license_class: params.license_class,
    lesson_duration_min: 45,
    desired_lessons_per_week: 2,
    completed_lessons_count: params.completed_regular_units ?? 0,
    completed_regular_units: params.completed_regular_units ?? 0,
    completed_overland_units: 5,
    completed_highway_units: 4,
    completed_night_units: 3,
    completed_special_units: 0,
    estimated_remaining_regular_units: 6,
    b197_switch_at_lesson: params.b197_switch_at_lesson ?? null,
    student_status: 'active',
    training_status: 'active',
    account_status: 'active',
    reminder_emails_enabled: true,
    reminders_master_enabled: true,
    notify_on_student_cancel: false,
    min_cancel_notice_hours: 24,
    open_for_short_notice: allow,
    allow_spontaneous_slot_offers: allow,
    weekly_briefing_enabled: false,
    weekly_briefing_weekday: 7,
    weekly_briefing_time: '18:00:00',
    last_weekly_briefing_week: null,
    ical_feed_enabled: false,
    is_active: true,
    email_verified: true,
    admin_approved: true,
    home_street: 'Leopoldstr. 12',
    home_postal_code: '80802',
    home_city: 'München',
    home_lat: 48.155,
    home_lng: 11.585,
    default_branch_id: BRANCH_ID,
    onboarding_completed_at: new Date(),
    theory_exam_passed: true,
    basic_training_completed: true,
    exam_readiness_approved: false,
  };
}

describe('v2.17.0: Auto-Slot-Tausch (Opt-In), Kompetenz-Ampel & Wochenbriefing', () => {
  let sentEmails: OutgoingEmailPayload[] = [];
  let adminToken: string;
  let instructorToken: string;
  let cancelStudentToken: string;
  let cand1Token: string;

  beforeEach(() => {
    memDb.schools = [
      {
        id: SCHOOL_ID,
        name: 'Fahrschule Alpin',
        address: 'Leopoldstr. 10, 80802 München',
        dpa_accepted_at: new Date(),
        dpa_version: '2.0',
        created_at: new Date(),
        auto_slot_swap_enabled: false,
        auto_slot_swap_max_candidates: 3,
        auto_slot_swap_cutoff_minutes: 120,
        auto_slot_swap_waive_fee_on_fill: true,
        competency_areas_config: null,
        enforce_fahrlg_limit: true,
        max_daily_practical_minutes: 495,
        fahrlg_enforcement_mode: 'strict_block',
        count_practical_exams_in_495_limit: true,
        mandatory_break_after_minutes: 360,
        mandatory_break_duration_minutes: 30,
        mandatory_break_long_after_minutes: 540,
        mandatory_break_long_duration_minutes: 45,
      },
    ];
    memDb.users = [
      {
        id: ADMIN_ID,
        school_id: SCHOOL_ID,
        email: 'chef@alpin-fs.de',
        role: 'school_admin',
        full_name: 'Markus Chef',
        short_code: 'MC',
        instructor_id: null,
        primary_instructor_id: null,
        license_class: 'B',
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
        notify_on_student_cancel: false,
        min_cancel_notice_hours: 48,
        open_for_short_notice: true,
        allow_spontaneous_slot_offers: true,
        weekly_briefing_enabled: false,
        weekly_briefing_weekday: 7,
        weekly_briefing_time: '18:00:00',
        last_weekly_briefing_week: null,
        ical_feed_enabled: true,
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
        theory_exam_passed: false,
        basic_training_completed: false,
        exam_readiness_approved: false,
      },
      {
        id: DISPATCHER_ID,
        school_id: SCHOOL_ID,
        email: 'buero@alpin-fs.de',
        role: 'dispatcher',
        full_name: 'Sabine Büro',
        short_code: 'SB',
        instructor_id: null,
        primary_instructor_id: null,
        license_class: 'B',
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
        notify_on_student_cancel: false,
        min_cancel_notice_hours: 48,
        open_for_short_notice: true,
        allow_spontaneous_slot_offers: true,
        weekly_briefing_enabled: false,
        weekly_briefing_weekday: 7,
        weekly_briefing_time: '18:00:00',
        last_weekly_briefing_week: null,
        ical_feed_enabled: false,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: '',
        home_postal_code: '',
        home_city: '',
        home_lat: null,
        home_lng: null,
        default_branch_id: BRANCH_ID,
        onboarding_completed_at: new Date(),
        theory_exam_passed: false,
        basic_training_completed: false,
        exam_readiness_approved: false,
      },
      {
        id: INSTRUCTOR_ID,
        school_id: SCHOOL_ID,
        email: 'tim@alpin-fs.de',
        role: 'instructor',
        full_name: 'Tim Fahrlehrer',
        short_code: 'TF',
        instructor_id: null,
        primary_instructor_id: null,
        license_class: 'B',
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
        notify_on_student_cancel: false,
        min_cancel_notice_hours: 48,
        open_for_short_notice: true,
        allow_spontaneous_slot_offers: true,
        weekly_briefing_enabled: false,
        weekly_briefing_weekday: 7,
        weekly_briefing_time: '18:00:00',
        last_weekly_briefing_week: null,
        ical_feed_enabled: false,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: '',
        home_postal_code: '',
        home_city: '',
        home_lat: null,
        home_lng: null,
        default_branch_id: BRANCH_ID,
        onboarding_completed_at: new Date(),
        theory_exam_passed: false,
        basic_training_completed: false,
        exam_readiness_approved: false,
      },
      makeStudent({
        id: STU_CANCEL_ID,
        full_name: 'Mia Absage',
        email: 'mia@example.de',
        license_class: 'B78',
      }),
      makeStudent({
        id: STU_CAND_B1_ID,
        full_name: 'Ben Nachrücker',
        email: 'ben@example.de',
        license_class: 'B78',
      }),
      makeStudent({
        id: STU_CAND_B2_ID,
        full_name: 'Lina Zweite',
        email: 'lina@example.de',
        license_class: 'B197',
        completed_regular_units: 1, // Automatikphase -> kompatibel mit B-AUTO-1!
        b197_switch_at_lesson: 5,
      }),
      makeStudent({
        id: STU_OPT_OUT_ID,
        full_name: 'Paul OptOut',
        email: 'paul@example.de',
        license_class: 'B78',
        allow_spontaneous_slot_offers: false,
      }),
      makeStudent({
        id: STU_WRONG_TX_ID,
        full_name: 'Jonas Schalter',
        email: 'jonas@example.de',
        license_class: 'B', // braucht Schaltgetriebe -> darf Automatik-Slot nicht erhalten!
      }),
    ];
    memDb.rides = [];
    memDb.swapOffers = [];
    memDb.competencies = [];
    memDb.jobs = [];
    memDb.examSessions = [];
    memDb.timeBlocks = [];
    memDb.audits = [];
    sentEmails = [];
    setMailSenderForTest((payload) => {
      sentEmails.push(payload);
    });

    adminToken = signJwt({
      sub: ADMIN_ID,
      role: 'school_admin',
      email: 'chef@alpin-fs.de',
      schoolId: SCHOOL_ID,
    });
    instructorToken = signJwt({
      sub: INSTRUCTOR_ID,
      role: 'instructor',
      email: 'tim@alpin-fs.de',
      schoolId: SCHOOL_ID,
    });
    cancelStudentToken = signJwt({
      sub: STU_CANCEL_ID,
      role: 'student',
      email: 'mia@example.de',
      schoolId: SCHOOL_ID,
      instructorId: ADMIN_ID,
    });
    cand1Token = signJwt({
      sub: STU_CAND_B1_ID,
      role: 'student',
      email: 'ben@example.de',
      schoolId: SCHOOL_ID,
      instructorId: ADMIN_ID,
    });
  });

  it('AC1: Auto-Slot-Tausch is OFF by default, triggers when enabled on short-notice cancel, accepts First-Come First-Served & waives fee', async () => {
    const app = await createApp();

    // Standard: OFF auf school & student/me
    const profileBefore = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { Authorization: `Bearer ${cancelStudentToken}` },
    });
    expect(profileBefore.statusCode).toBe(200);
    expect(profileBefore.json().profile.schoolAutoSlotSwapEnabled).toBe(false);

    // Termine morgen anlegen (garantiert < 48 Std. Stornofrist UND >= 120 Min. Cutoff)
    const tomorrowDt = new Date(Date.now() + 24 * 3600_000);
    const tomorrowIso = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Berlin',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(tomorrowDt);

    const ride1Id = randomUUID();
    memDb.rides.push({
      id: ride1Id,
      school_id: SCHOOL_ID,
      instructor_id: ADMIN_ID,
      created_by_user_id: ADMIN_ID,
      student_id: STU_CANCEL_ID,
      branch_id: BRANCH_ID,
      vehicle_id: VEH_AUTO_ID,
      secondary_vehicle_id: null,
      transmission: 'automatic',
      category: 'regular',
      lesson_topic: 'Abbiegen',
      internal_notes: null,
      lesson_date: tomorrowIso,
      start_time: '14:00',
      end_time: '14:45',
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort Mia',
      pickup_address: 'Leopoldstr. 12, 80802 München',
      pickup_lat: 48.155,
      pickup_lng: 11.585,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort Mia',
      dropoff_address: 'Leopoldstr. 12, 80802 München',
      dropoff_lat: 48.155,
      dropoff_lng: 11.585,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      billing_sync_status: 'pending',
      billing_synced_at: null,
      billing_synced_by_user_id: null,
      counted_units: 0,
      counted_category: null,
      ai_note: null,
      source: 'manual',
      filled_cancelled_ride_id: null,
      signature_status: 'unsigned',
      student_signature_data: null,
      signed_at: null,
      is_published: true,
      published_at: new Date(),
      is_warm_up: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    // Wenn deaktiviert: Storno bleibt cancelled_by_student, 0 Angebote
    const cancelDisabled = await app.inject({
      method: 'PATCH',
      url: `/api/student/lessons/${ride1Id}/status`,
      headers: { Authorization: `Bearer ${cancelStudentToken}` },
      payload: { status: 'cancelled', reason: 'Unwohlsein' },
    });
    expect(cancelDisabled.statusCode).toBe(200);
    expect(cancelDisabled.json().autoSlotSwap.triggered).toBe(false);
    expect(memDb.rides[0].status).toBe('cancelled_by_student');
    expect(memDb.swapOffers).toHaveLength(0);

    // Nur school_admin darf Auto-Slot-Tausch aktivieren (instructor -> 403)
    const forbidRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/auto-slot-swap',
      headers: { Authorization: `Bearer ${instructorToken}` },
      payload: { enabled: true, maxCandidates: 3, cutoffMinutes: 120, waiveFeeOnFill: true },
    });
    expect(forbidRes.statusCode).toBe(403);

    const enableRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/auto-slot-swap',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { enabled: true, maxCandidates: 3, cutoffMinutes: 120, waiveFeeOnFill: true },
    });
    expect(enableRes.statusCode).toBe(200);
    expect(enableRes.json().school.autoSlotSwapEnabled).toBe(true);

    // Zweiten kurzfristigen Termin anlegen und als Schüler stornieren (jetzt mit aktivem Auto-Slot-Tausch!)
    const ride2Id = randomUUID();
    memDb.rides.push({
      ...memDb.rides[0],
      id: ride2Id,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      lesson_date: tomorrowIso,
      start_time: '15:00',
      end_time: '15:45',
    });

    const cancelEnabled = await app.inject({
      method: 'PATCH',
      url: `/api/student/lessons/${ride2Id}/status`,
      headers: { Authorization: `Bearer ${cancelStudentToken}` },
      payload: { status: 'cancelled', reason: 'Zahnarzt' },
    });
    expect(cancelEnabled.statusCode).toBe(200);
    expect(cancelEnabled.json().autoSlotSwap.triggered).toBe(true);
    expect(cancelEnabled.json().autoSlotSwap.offersSentCount).toBe(2); // Ben (B78) & Lina (B197 Automatikphase); Paul (opt-out) & Jonas (Klasse B Schalter) ausgeschlossen!

    const origRide2 = memDb.rides.find((r) => r.id === ride2Id)!;
    expect(origRide2.status).toBe('cancelled_billable');

    const candidateIdsOffered = memDb.swapOffers.map((o) => o.candidate_student_id);
    expect(candidateIdsOffered).toContain(STU_CAND_B1_ID);
    expect(candidateIdsOffered).toContain(STU_CAND_B2_ID);
    expect(candidateIdsOffered).not.toContain(STU_OPT_OUT_ID);
    expect(candidateIdsOffered).not.toContain(STU_WRONG_TX_ID);

    // Notification Worker (ggf. bereits über triggerNotificationWorkerSoon gestartet) verarbeitet die 2 slot_swap_offer Mails
    await vi.waitFor(
      async () => {
        await processDueNotificationJobs({ limit: 10, batchDelayMs: 0 });
        expect(sentEmails.filter((m) => m.kind === 'slot_swap_offer')).toHaveLength(2);
      },
      { timeout: 2500, interval: 40 },
    );
    const offerMails = sentEmails.filter((m) => m.kind === 'slot_swap_offer');
    expect(offerMails).toHaveLength(2);
    expect(offerMails[0].html).toContain('/#/slot-swap-offer?token=');

    // Kandidat 1 sieht sein Angebot im Schülerportal
    const stuOffersRes = await app.inject({
      method: 'GET',
      url: '/api/student/swap-offers',
      headers: { Authorization: `Bearer ${cand1Token}` },
    });
    expect(stuOffersRes.statusCode).toBe(200);
    expect(stuOffersRes.json().offers).toHaveLength(1);

    const offer1 = memDb.swapOffers.find((o) => o.candidate_student_id === STU_CAND_B1_ID)!;
    const offer2 = memDb.swapOffers.find((o) => o.candidate_student_id === STU_CAND_B2_ID)!;

    // Erste Bestätigung gewinnt verbindlich!
    const acceptRes = await app.inject({
      method: 'POST',
      url: `/api/rides/swap-offers/${offer1.offer_token}/accept`,
    });
    expect(acceptRes.statusCode).toBe(200);
    expect(acceptRes.json().ok).toBe(true);
    expect(acceptRes.json().feeWaived).toBe(true);

    expect(offer1.status).toBe('accepted');
    expect(offer2.status).toBe('expired');
    expect(origRide2.status).toBe('cancelled_free');

    const createdReplacement = memDb.rides.find((r) => r.filled_cancelled_ride_id === ride2Id);
    expect(createdReplacement).toBeTruthy();
    expect(createdReplacement!.student_id).toBe(STU_CAND_B1_ID);
    expect(createdReplacement!.status).toBe('confirmed');

    // Info-Mails an Team + Gebührenbefreiungs-Mail an Mia wurden versendet
    expect(sentEmails.some((m) => m.kind === 'slot_swap_filled_notice')).toBe(true);
    expect(sentEmails.some((m) => m.kind === 'slot_swap_fee_waived_notice')).toBe(true);

    // Zweiter Kandidat bekommt 409 SLOT_ALREADY_TAKEN
    const secondAccept = await app.inject({
      method: 'POST',
      url: `/api/rides/swap-offers/${offer2.offer_token}/accept`,
    });
    expect(secondAccept.statusCode).toBe(409);
    expect(secondAccept.json().alreadyTaken).toBe(true);
  });

  it('AC2: Competency Ampel checklist supports quick-update in car & suggests exam_readiness_approved when all green + special rides done', async () => {
    const app = await createApp();

    // 1. Bereiche & Checkliste für Schüler abrufen (6 Standardbereiche)
    const getInit = await app.inject({
      method: 'GET',
      url: `/api/students/${STU_CANCEL_ID}/competencies`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(getInit.statusCode).toBe(200);
    expect(getInit.json().areas).toHaveLength(6);
    expect(getInit.json().summary.greenCount).toBe(0);
    expect(getInit.json().summary.suggestExamReadinessApproval).toBe(false);

    // 2. 4 Bereiche über PATCH auf green setzen, 1 auf yellow
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/students/${STU_CANCEL_ID}/competencies`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        updates: [
          { competencyKey: 'vehicle_control', status: 'green' },
          { competencyKey: 'basic_maneuvers', status: 'green' },
          { competencyKey: 'city_right_of_way', status: 'green' },
          { competencyKey: 'overland', status: 'green' },
          { competencyKey: 'highway', status: 'yellow' },
        ],
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().summary.greenCount).toBe(4);
    expect(patchRes.json().summary.yellowCount).toBe(1);
    expect(patchRes.json().summary.suggestExamReadinessApproval).toBe(false);

    // 3. Restliche 2 Bereiche direkt beim Termin-Abschluss (`sign-in-car`) auf green setzen!
    const rideSignId = randomUUID();
    memDb.rides.push({
      id: rideSignId,
      school_id: SCHOOL_ID,
      instructor_id: ADMIN_ID,
      created_by_user_id: ADMIN_ID,
      student_id: STU_CANCEL_ID,
      branch_id: BRANCH_ID,
      vehicle_id: VEH_AUTO_ID,
      secondary_vehicle_id: null,
      transmission: 'automatic',
      category: 'highway',
      lesson_topic: 'Autobahn & Prüfungssimulation',
      internal_notes: null,
      lesson_date: '2026-12-08',
      start_time: '10:00',
      end_time: '11:30',
      duration_min: 90,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Leopoldstr. 12',
      pickup_lat: 48.155,
      pickup_lng: 11.585,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Leopoldstr. 12',
      dropoff_lat: 48.155,
      dropoff_lng: 11.585,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      billing_sync_status: 'pending',
      billing_synced_at: null,
      billing_synced_by_user_id: null,
      counted_units: 0,
      counted_category: null,
      ai_note: null,
      source: 'manual',
      filled_cancelled_ride_id: null,
      signature_status: 'unsigned',
      student_signature_data: null,
      signed_at: null,
      is_published: true,
      published_at: new Date(),
      is_warm_up: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const signRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${rideSignId}/sign-in-car`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        signatureData: tinyPngDataUrl,
        lessonTopic: 'Autobahn & Wegweiserfahrt',
        competencyUpdates: [
          { competencyKey: 'highway', status: 'green' },
          { competencyKey: 'exam_simulation', status: 'green' },
        ],
      },
    });
    expect(signRes.statusCode).toBe(200);

    // 4. Schülerportal sieht alle 6 grünen Checks & Check-Abfrage schlägt Prüfungsreife-Freigabe vor!
    const stuMeRes = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { Authorization: `Bearer ${cancelStudentToken}` },
    });
    expect(stuMeRes.statusCode).toBe(200);
    const stuProfile = stuMeRes.json().profile;
    expect(stuProfile.competencyChecks).toHaveLength(6);
    expect(stuProfile.competencyChecks.every((c: { status: string }) => c.status === 'green')).toBe(true);

    const getFinal = await app.inject({
      method: 'GET',
      url: `/api/students/${STU_CANCEL_ID}/competencies`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(getFinal.statusCode).toBe(200);
    expect(getFinal.json().summary.allCompetenciesGreen).toBe(true);
    expect(getFinal.json().summary.specialRidesComplete).toBe(true);
    expect(getFinal.json().summary.suggestExamReadinessApproval).toBe(true);

    const finalSummary = evaluateStudentCompetencySummary(
      {
        ...stuProfile,
        completedOverlandUnits: stuProfile.completedCounts.overland,
        completedHighwayUnits: stuProfile.completedCounts.highway,
        completedNightUnits: stuProfile.completedCounts.night,
        completedSpecialUnits: stuProfile.completedCounts.specialClass,
      },
      DEFAULT_COMPETENCY_AREAS,
      stuProfile.competencyChecks,
    );
    expect(finalSummary.allCompetenciesGreen).toBe(true);
    expect(finalSummary.suggestExamReadinessApproval).toBe(true);
  });

  it('AC3: Weekly briefing is OFF by default, sends once per week when enabled on Sunday 18:00 with published rides, drafts, exams, time blocks & 495-min load', async () => {
    const app = await createApp();

    // Standard: OFF
    const sunday1800 = new Date('2026-12-13T17:00:00Z'); // 18:00 MEZ am Sonntag 13.12.2026 (Folgewoche: 2026-12-14..2026-12-20 = KW 51)
    const tickOff = await runWeeklyInstructorBriefingTick({ now: sunday1800 });
    expect(tickOff.enqueuedCount).toBe(0);

    // Fahrlehrer aktiviert Wochenbriefing für Sonntag 18:00 Uhr
    const putSettings = await app.inject({
      method: 'PUT',
      url: '/api/instructor/weekly-briefing/settings',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { enabled: true, weekday: 7, time: '18:00' },
    });
    expect(putSettings.statusCode).toBe(200);
    expect(putSettings.json().settings.enabled).toBe(true);

    // Freigegebene Fahrten, einen unveröffentlichten Entwurf, Prüfung & Theorieblock in Woche 14.–20.12.2026 anlegen
    // Montag 2026-12-14 mit 450 Min. (>= 405 Min. -> hohe Auslastung nahe 495-Min.-Limit)
    memDb.rides.push(
      {
        id: randomUUID(),
        school_id: SCHOOL_ID,
        instructor_id: ADMIN_ID,
        created_by_user_id: ADMIN_ID,
        student_id: STU_CANCEL_ID,
        branch_id: BRANCH_ID,
        vehicle_id: VEH_MANUAL_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_topic: 'Stadtverkehr',
        internal_notes: null,
        lesson_date: '2026-12-14',
        start_time: '08:00',
        end_time: '15:30',
        duration_min: 450,
        pickup_type: 'home',
        pickup_label: 'Leopoldstr. 12',
        pickup_address: 'Leopoldstr. 12, München',
        pickup_lat: 48.155,
        pickup_lng: 11.585,
        dropoff_type: 'home',
        dropoff_label: 'Leopoldstr. 12',
        dropoff_address: 'Leopoldstr. 12, München',
        dropoff_lat: 48.155,
        dropoff_lng: 11.585,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'confirmed',
        cancellation_reason: null,
        cancelled_at: null,
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        counted_units: 0,
        counted_category: null,
        ai_note: null,
        source: 'manual',
        filled_cancelled_ride_id: null,
        signature_status: 'unsigned',
        student_signature_data: null,
        signed_at: null,
        is_published: true,
        published_at: new Date(),
        is_warm_up: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: randomUUID(),
        school_id: SCHOOL_ID,
        instructor_id: ADMIN_ID,
        created_by_user_id: ADMIN_ID,
        student_id: STU_CAND_B1_ID,
        branch_id: BRANCH_ID,
        vehicle_id: VEH_AUTO_ID,
        secondary_vehicle_id: null,
        transmission: 'automatic',
        category: 'regular',
        lesson_topic: null,
        internal_notes: null,
        lesson_date: '2026-12-15',
        start_time: '09:00',
        end_time: '09:45',
        duration_min: 45,
        pickup_type: 'home',
        pickup_label: 'Entwurf',
        pickup_address: 'Entwurfstr. 1',
        pickup_lat: null,
        pickup_lng: null,
        dropoff_type: 'home',
        dropoff_label: 'Entwurf',
        dropoff_address: 'Entwurfstr. 1',
        dropoff_lat: null,
        dropoff_lng: null,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'draft',
        cancellation_reason: null,
        cancelled_at: null,
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        counted_units: 0,
        counted_category: null,
        ai_note: null,
        source: 'ai',
        filled_cancelled_ride_id: null,
        signature_status: 'unsigned',
        student_signature_data: null,
        signed_at: null,
        is_published: false,
        published_at: null,
        is_warm_up: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
    );
    memDb.examSessions.push({
      id: randomUUID(),
      school_id: SCHOOL_ID,
      instructor_id: ADMIN_ID,
      vehicle_id: VEH_AUTO_ID,
      exam_date: '2026-12-16',
      exam_location_label: 'TÜV Süd Ridlerstraße',
      exam_location_address: 'Ridlerstr. 57, München',
      slots: [
        {
          examRideId: randomUUID(),
          studentId: STU_CANCEL_ID,
          studentName: 'Mia Absage',
          examStartTime: '10:00',
          examEndTime: '10:55',
          examDurationMin: 55,
          examStatus: 'confirmed',
        },
      ],
    });
    memDb.timeBlocks.push({
      id: randomUUID(),
      school_id: SCHOOL_ID,
      instructor_id: ADMIN_ID,
      block_category: 'theory_class',
      title: 'Theorie Lektion 7 (Grundstoff)',
      block_date: '2026-12-17',
      start_time: '18:00',
      end_time: '19:30',
    });

    const tickOn = await runWeeklyInstructorBriefingTick({ now: sunday1800 });
    expect(tickOn.enqueuedCount).toBe(1);

    const proc = await processDueNotificationJobs({ now: sunday1800, limit: 10, batchDelayMs: 0 });
    expect(proc.sent).toBe(1);

    const briefingEmail = sentEmails.find((m) => m.kind === 'weekly_instructor_briefing');
    expect(briefingEmail).toBeTruthy();
    expect(briefingEmail!.html).toContain('2026-W51');
    expect(briefingEmail!.html).toContain('1 Fahrstunden'); // Nur freigegebene Fahrstunde gezählt
    expect(briefingEmail!.html).toContain('Entwurfs-Termine'); // Entwurf-Hinweis enthalten
    expect(briefingEmail!.html).toContain('Schaltwagen');
    expect(briefingEmail!.html).toContain('TÜV Süd Ridlerstraße');
    expect(briefingEmail!.html).toContain('Theorie Lektion 7');
    expect(briefingEmail!.html).toContain('450');
    expect(briefingEmail!.html).toContain('/#/calendar?date=2026-12-14');

    // Zweiter Tick in derselben Woche: Idempotenz verhindert doppelten Versand!
    const tickRepeat = await runWeeklyInstructorBriefingTick({ now: new Date('2026-12-13T18:30:00Z') });
    expect(tickRepeat.enqueuedCount).toBe(0);
  });
});
