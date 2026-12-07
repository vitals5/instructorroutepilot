import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutgoingEmailPayload } from '../services/mailer.js';
import type { StudentDto, StudentRideBuddyDto, VehicleDto, WorkRulesDto } from '../types.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-draft-buddies-progress!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-draft-buddies-progress!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';
process.env.SMTP_HOST = 'smtp.example.test';
process.env.SMTP_PORT = '587';
process.env.SMTP_FROM_EMAIL = 'noreply@fahrschulen-routepilot.de';

const SCHOOL_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_ID = '22222222-2222-4222-8222-222222222222';
const BRANCH_ID = '33333333-3333-4333-8333-333333333333';
const VEH_ID = '44444444-4444-4444-8444-444444444444';
const STU_A_ID = '55555555-5555-4555-8555-555555555551';
const STU_B_ID = '55555555-5555-4555-8555-555555555552';
const STU_C_ID = '55555555-5555-4555-8555-555555555553';
const FUTURE_MON = '2099-06-15';
const FUTURE_TUE = '2099-06-16';
const FUTURE_WED = '2099-06-17';

interface MemUser {
  id: string;
  school_id: string;
  email: string;
  role: 'instructor' | 'student';
  full_name: string;
  short_code: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  license_class: 'B' | 'B197';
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
  default_branch_id: string | null;
  ical_feed_enabled: boolean;
  ical_feed_token: string | null;
  ical_privacy_mode: 'full' | 'anonymized';
  ical_feed_scope: 'own' | 'school' | 'instructor' | 'branch';
  ical_feed_instructor_id: string | null;
  ical_feed_branch_id: string | null;
  ical_feed_last_accessed_at: Date | null;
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
  created_by_user_id: string | null;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: 'manual' | 'automatic';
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
  ai_note: string | null;
  source: 'manual' | 'ai';
  signature_status: string;
  plan_batch_id: string | null;
  is_published: boolean;
  published_at: Date | null;
  buddy_handover_ride_id: string | null;
  ical_uid: string | null;
  ical_sequence: number;
  created_at: Date;
  updated_at: Date;
}

interface MemBuddy {
  id: string;
  school_id: string;
  student_a_id: string;
  student_b_id: string;
  notes: string | null;
  created_by_user_id: string | null;
  created_at: Date;
}

interface MemBatch {
  id: string;
  school_id: string;
  target_instructor_id: string;
  created_by_user_id: string | null;
  period_start: string;
  period_end: string;
  generated_rides_count: number;
  status: 'active' | 'partial_reverted' | 'reverted';
  created_at: Date;
}

interface MemJob {
  id: string;
  job_type: string;
  lesson_id: string | null;
  instructor_id: string;
  student_id: string;
  recipient_email: string;
  scheduled_for: Date;
  next_attempt_at: Date;
  status: 'pending' | 'processing' | 'sent' | 'cancelled' | 'failed';
  payload: Record<string, unknown>;
  idempotency_key: string;
  attempts: number;
  max_attempts: number;
  sent_at: Date | null;
  last_error: string | null;
}

const memDb = {
  users: [] as MemUser[],
  rides: [] as MemRide[],
  buddies: [] as MemBuddy[],
  batches: [] as MemBatch[],
  jobs: [] as MemJob[],
  auditEvents: [] as string[],
};

function normSql(sql: string) {
  return sql.replace(/\s+/g, ' ').trim();
}

function projectPortalOrIcsRide(r: MemRide) {
  const inst = memDb.users.find((u) => u.id === r.instructor_id);
  const stu = memDb.users.find((u) => u.id === r.student_id);
  const partnerRide = r.buddy_handover_ride_id
    ? memDb.rides.find((x) => x.id === r.buddy_handover_ride_id)
    : undefined;
  const partnerStu = partnerRide ? memDb.users.find((u) => u.id === partnerRide.student_id) : undefined;
  return {
    ...r,
    vehicle_code: 'SR-RP 1',
    vehicle_label: 'VW Golf',
    vehicle_type: 'car_manual',
    secondary_vehicle_code: null,
    secondary_vehicle_label: null,
    secondary_vehicle_type: null,
    branch_name: 'Hauptfiliale',
    instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
    student_name: stu?.full_name ?? 'Schüler',
    license_class: stu?.license_class ?? 'B',
    exam_location_label: null,
    exam_location_address: null,
    buddy_student_full_name: partnerStu?.full_name ?? null,
    buddy_handover_ride_id: r.buddy_handover_ride_id,
    is_warm_up: false,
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

  if (sql.includes('INSERT INTO security_audit_events')) {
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

  if (sql.includes('FROM users WHERE id = $1') && !sql.includes('UPDATE users')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (!u) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          ...u,
          school_name: 'Fahrschule RoutePilot Test',
          instructor_name: 'Max Fahrlehrer',
          reminders_enabled: u.reminders_master_enabled,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM users u') && sql.includes('WHERE u.id = $1')) {
    const stu = memDb.users.find((u) => u.id === String(params[0]) && u.role === 'student');
    if (!stu) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          ...stu,
          school_name: 'Fahrschule RoutePilot Test',
          instructor_name: 'Max Fahrlehrer',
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
        primary_instructor_name: 'Max Fahrlehrer',
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM users') && sql.includes("role = 'instructor'") && sql.includes('reminders_master_enabled')) {
    const inst = memDb.users.find((u) => u.id === String(params[0]));
    return {
      rows: inst
        ? [{ full_name: inst.full_name, reminders_master_enabled: true }]
        : [],
      rowCount: inst ? 1 : 0,
    };
  }

  if (sql.includes('FROM branches')) {
    return {
      rows: [
        {
          id: BRANCH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTR_ID,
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
    return {
      rows: [
        {
          id: VEH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTR_ID,
          code: 'SR-RP 1',
          label: 'VW Golf',
          vehicle_type: 'car_manual',
          transmission: 'manual',
          compatible_classes: ['B', 'B197'],
          home_location: 'Filiale',
          home_branch_id: BRANCH_ID,
          used_privately: false,
          is_default_for_transmission: true,
          is_active: true,
          color: '#0f766e',
          availability_mode: 'always',
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM work_rules')) {
    return {
      rows: [
        {
          instructor_id: INSTR_ID,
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
    sql.includes('FROM schedule_time_blocks') ||
    sql.includes('FROM instructor_settings')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('FROM ai_planning_batches')) {
    const rows = memDb.batches.filter((b) => b.school_id === String(params[0]));
    return { rows: rows.map((b) => ({ ...b, used_model: null, prompt_version_number: null })), rowCount: rows.length };
  }

  if (sql.includes('INSERT INTO ai_planning_batches')) {
    const id = randomUUID();
    const b: MemBatch = {
      id,
      school_id: String(params[0]),
      target_instructor_id: String(params[1]),
      created_by_user_id: (params[2] as string | null) ?? null,
      period_start: String(params[3]),
      period_end: String(params[4]),
      generated_rides_count: Number(params[5]),
      status: 'active',
      created_at: new Date(),
    };
    memDb.batches.push(b);
    return { rows: [{ id }], rowCount: 1 };
  }

  // Ride-Buddies queries
  if (sql.includes('FROM student_ride_buddies b')) {
    const schoolId = String(params[0]);
    const rows = memDb.buddies
      .filter((b) => b.school_id === schoolId)
      .map((b) => {
        const ua = memDb.users.find((u) => u.id === b.student_a_id)!;
        const ub = memDb.users.find((u) => u.id === b.student_b_id)!;
        return {
          ...b,
          student_a_name: ua.full_name,
          student_a_allow: ua.allow_ride_buddy,
          student_a_active: ua.is_active,
          student_b_name: ub.full_name,
          student_b_allow: ub.allow_ride_buddy,
          student_b_active: ub.is_active,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM users') && sql.includes('WHERE id = ANY($1::uuid[])')) {
    const ids = params[0] as string[];
    const scope = params[1] ? String(params[1]) : null;
    const rows = memDb.users.filter(
      (u) => ids.includes(u.id) && (!scope || u.school_id === scope || u.instructor_id === scope),
    );
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO student_ride_buddies')) {
    const schoolId = String(params[0]);
    const a = String(params[1]);
    const b = String(params[2]);
    const existing = memDb.buddies.find(
      (x) => x.school_id === schoolId && x.student_a_id === a && x.student_b_id === b,
    );
    if (existing) {
      const err = new Error('duplicate key value violates unique constraint') as Error & { code?: string };
      err.code = '23505';
      throw err;
    }
    const row: MemBuddy = {
      id: randomUUID(),
      school_id: schoolId,
      student_a_id: a,
      student_b_id: b,
      notes: (params[3] as string | null) ?? null,
      created_by_user_id: (params[4] as string | null) ?? null,
      created_at: new Date(),
    };
    memDb.buddies.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM student_ride_buddies')) {
    const idx = memDb.buddies.findIndex(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    if (idx < 0) return { rows: [], rowCount: 0 };
    const [removed] = memDb.buddies.splice(idx, 1);
    for (const r of memDb.rides) {
      if (r.student_id === removed.student_a_id || r.student_id === removed.student_b_id) {
        r.buddy_handover_ride_id = null;
      }
    }
    return { rows: [removed], rowCount: 1 };
  }

  // Student milestones / preferences UPDATE
  if (sql.startsWith('UPDATE users SET theory_exam_passed = COALESCE($1')) {
    const stuId = String(params[7]);
    const scope = String(params[8]);
    const stu = memDb.users.find(
      (u) => u.id === stuId && u.role === 'student' && (u.school_id === scope || u.instructor_id === scope),
    );
    if (!stu) return { rows: [], rowCount: 0 };
    if (params[0] !== null && params[0] !== undefined) stu.theory_exam_passed = Boolean(params[0]);
    if (params[1]) stu.theory_exam_passed_date = (params[2] as string | null) ?? null;
    if (params[3] !== null && params[3] !== undefined) stu.basic_training_completed = Boolean(params[3]);
    if (params[4] !== null && params[4] !== undefined) stu.exam_readiness_approved = Boolean(params[4]);
    if (params[5] !== null && params[5] !== undefined) {
      stu.estimated_remaining_regular_units = Number(params[5]);
    }
    if (params[6] !== null && params[6] !== undefined) stu.allow_ride_buddy = Boolean(params[6]);
    return { rows: [{ id: stu.id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET') && sql.includes('allow_ride_buddy')) {
    const stuId = String(params[params.length - 1]);
    const stu = memDb.users.find((u) => u.id === stuId);
    if (stu && params.length === 2) {
      if (params[0] !== null && params[0] !== undefined) stu.allow_ride_buddy = Boolean(params[0]);
      return {
        rows: [
          {
            reminder_emails_enabled: stu.reminder_emails_enabled,
            open_for_short_notice: true,
            availability_reminder_opt_in: true,
            allow_ride_buddy: stu.allow_ride_buddy,
          },
        ],
        rowCount: 1,
      };
    }
    if (stu) {
      if (params[0] !== null && params[0] !== undefined) stu.allow_ride_buddy = Boolean(params[0]);
      if (params[1] !== null && params[1] !== undefined) stu.theory_exam_passed = Boolean(params[1]);
      if (params[2]) stu.theory_exam_passed_date = (params[3] as string | null) ?? null;
      if (params[4] !== null && params[4] !== undefined) stu.basic_training_completed = Boolean(params[4]);
      if (params[5] !== null && params[5] !== undefined) stu.exam_readiness_approved = Boolean(params[5]);
      return { rows: [{ id: stu.id }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }

  // planned_rides conflict & FahrlG check
  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
    const scope = String(params[0]);
    const dates = params[1] as string[];
    const rows = memDb.rides
      .filter(
        (r) =>
          (r.school_id === scope || r.instructor_id === scope) &&
          dates.includes(r.lesson_date) &&
          !['cancelled', 'cancelled_by_student', 'no_show'].includes(r.status),
      )
      .map((r) => projectPortalOrIcsRide(r));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('AND lesson_date = $2::date')) {
    const scope = String(params[0]);
    const date = String(params[1]);
    const rows = memDb.rides.filter(
      (r) =>
        (r.school_id === scope || r.instructor_id === scope) &&
        r.lesson_date === date &&
        !['cancelled', 'cancelled_by_student', 'no_show'].includes(r.status),
    );
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.student_id = $1')) {
    const stuId = String(params[0]);
    const rows = memDb.rides
      .filter((r) => {
        if (r.student_id !== stuId) return false;
        if (sql.includes('COALESCE(pr.is_published, TRUE) = TRUE') && !r.is_published) return false;
        return true;
      })
      .sort((a, b) => `${a.lesson_date}_${a.start_time}`.localeCompare(`${b.lesson_date}_${b.start_time}`))
      .map(projectPortalOrIcsRide);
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
      .map(projectPortalOrIcsRide);
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('INSERT INTO planned_rides (')) {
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
      transmission: String(params[7]) as 'manual' | 'automatic',
      category: String(params[8]) as MemRide['category'],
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
      status: String(params[25]),
      billing_sync_status: 'pending',
      ai_note: (params[26] as string | null) ?? null,
      source: String(params[27]) as 'manual' | 'ai',
      lesson_topic: (params[28] as string | null) ?? null,
      internal_notes: (params[29] as string | null) ?? null,
      signature_status: 'unsigned',
      plan_batch_id: params[31] ? String(params[31]) : null,
      is_published: true,
      published_at: new Date(),
      buddy_handover_ride_id: null,
      ical_uid: `ride-${id}@fahrschulen-routepilot.de`,
      ical_sequence: 0,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.rides.push(ride);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE planned_rides SET is_published = $1')) {
    const rideId = String(params[2]);
    const r = memDb.rides.find((x) => x.id === rideId);
    if (r) {
      r.is_published = Boolean(params[0]);
      r.published_at = r.is_published ? new Date() : null;
      if (params[1]) r.buddy_handover_ride_id = String(params[1]);
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // linkBuddyHandoverRidesTx query
  if (sql.includes('SELECT id,') && sql.includes('buddy_handover_ride_id') && sql.includes('lesson_date = ANY($3::date[])')) {
    const dates = params[2] as string[];
    const rows = memDb.rides
      .filter((r) => r.instructor_id === String(params[1]) && dates.includes(r.lesson_date))
      .sort((a, b) => `${a.lesson_date}_${a.start_time}`.localeCompare(`${b.lesson_date}_${b.start_time}`));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE planned_rides SET buddy_handover_ride_id = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[1]));
    if (r) {
      r.buddy_handover_ride_id = String(params[0]);
      if (sql.includes('estimated_deadhead_min = 0')) {
        r.estimated_deadhead_min = 0;
        r.estimated_deadhead_km = 0;
      }
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET buddy_handover_ride_id = NULL')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (r) r.buddy_handover_ride_id = null;
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // Publish rides UPDATE ... RETURNING id
  if (sql.startsWith('UPDATE planned_rides SET is_published = TRUE, published_at = NOW()')) {
    const schoolId = String(params[0]);
    let filtered = memDb.rides.filter(
      (r) =>
        (r.school_id === schoolId || r.instructor_id === schoolId) &&
        !r.is_published &&
        !['cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show'].includes(r.status),
    );
    let pIdx = 1;
    if (sql.includes('instructor_id = $')) {
      const instId = String(params[pIdx++]);
      filtered = filtered.filter((r) => r.instructor_id === instId);
    }
    if (sql.includes('id = ANY($')) {
      const ids = params[pIdx++] as string[];
      filtered = filtered.filter((r) => ids.includes(r.id));
    }
    if (sql.includes('plan_batch_id = $')) {
      const bid = String(params[pIdx++]);
      filtered = filtered.filter((r) => r.plan_batch_id === bid);
    }
    const publishedIds: Array<{ id: string }> = [];
    for (const r of filtered) {
      r.is_published = true;
      r.published_at = new Date();
      if (r.status === 'draft') r.status = 'confirmed';
      r.ical_sequence += 1;
      publishedIds.push({ id: r.id });
    }
    return { rows: publishedIds, rowCount: publishedIds.length };
  }

  // Publish metadata query
  if (sql.includes('FROM planned_rides r') && sql.includes('bs.full_name AS buddy_student_full_name')) {
    const ids = params[0] as string[];
    const rows = memDb.rides
      .filter((r) => ids.includes(r.id))
      .sort((a, b) => `${a.lesson_date}_${a.start_time}`.localeCompare(`${b.lesson_date}_${b.start_time}`))
      .map((r) => {
        const stu = memDb.users.find((u) => u.id === r.student_id)!;
        const inst = memDb.users.find((u) => u.id === r.instructor_id)!;
        const partnerRide = r.buddy_handover_ride_id
          ? memDb.rides.find((x) => x.id === r.buddy_handover_ride_id)
          : undefined;
        const partnerStu = partnerRide
          ? memDb.users.find((u) => u.id === partnerRide.student_id)
          : undefined;
        return {
          ...r,
          school_name: 'Fahrschule RoutePilot Test',
          instructor_name: inst.full_name,
          student_name: stu.full_name,
          student_email: stu.email,
          student_is_active: stu.is_active,
          student_account_status: stu.account_status,
          reminder_emails_enabled: stu.reminder_emails_enabled,
          vehicle_code: 'SR-RP 1',
          vehicle_label: 'VW Golf',
          buddy_student_full_name: partnerStu?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides br') && sql.includes('br.id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.rides
      .filter((r) => ids.includes(r.id))
      .map((r) => ({
        ride_id: r.id,
        full_name: memDb.users.find((u) => u.id === r.student_id)?.full_name ?? '',
      }));
    return { rows, rowCount: rows.length };
  }

  // Student status & confirm-proof guards
  if (sql.includes('FROM planned_rides') && sql.includes('student_id = $2') && !sql.startsWith('UPDATE planned_rides')) {
    const ride = memDb.rides.find(
      (r) =>
        r.id === String(params[0]) &&
        r.student_id === String(params[1]) &&
        (!sql.includes('COALESCE(is_published, TRUE) = TRUE') || r.is_published),
    );
    return { rows: ride ? [{ ...ride }] : [], rowCount: ride ? 1 : 0 };
  }

  // Notifications
  if (
    sql.includes('FROM planned_rides r') &&
    sql.includes('WHERE r.id = $1') &&
    (sql.includes('JOIN users s ON s.id = r.student_id') || sql.includes('JOIN users stu'))
  ) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id)!;
    const inst = memDb.users.find((u) => u.id === r.instructor_id)!;
    const partnerRide = r.buddy_handover_ride_id
      ? memDb.rides.find((x) => x.id === r.buddy_handover_ride_id)
      : undefined;
    const partnerStu = partnerRide
      ? memDb.users.find((u) => u.id === partnerRide.student_id)
      : undefined;
    return {
      rows: [
        {
          ...r,
          lesson_id: r.id,
          lesson_status: r.status,
          is_published: r.is_published,
          instructor_name: inst.full_name,
          instructor_reminders_master: true,
          instructor_reminder_offset_hours: 12,
          instructor_notify_created: true,
          notify_student_on_lesson_created: true,
          student_name: stu.full_name,
          student_email: stu.email,
          student_is_active: stu.is_active,
          student_account_status: stu.account_status,
          student_reminders_enabled: stu.reminder_emails_enabled,
          reminder_emails_enabled: stu.reminder_emails_enabled,
          vehicle_code: 'SR-RP 1',
          vehicle_label: 'VW Golf',
          school_name: 'Fahrschule RoutePilot Test',
          buddy_student_full_name: partnerStu?.full_name ?? null,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'") || sql.startsWith("UPDATE notification_jobs SET status = 'pending'")) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO notification_jobs')) {
    let job: MemJob | null = null;
    if (sql.includes("'weekly_plan_published'")) {
      const when = new Date(String(params[5]));
      job = {
        id: randomUUID(),
        job_type: 'weekly_plan_published',
        idempotency_key: String(params[0]),
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: null,
        recipient_email: String(params[3]),
        payload: JSON.parse(String(params[4])),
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
    } else if (sql.includes('VALUES')) {
      const when = new Date(String(params[6] ?? Date.now()));
      job = {
        id: randomUUID(),
        job_type: 'ride_reminder',
        idempotency_key: String(params[0]),
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: (params[3] as string | null) ?? null,
        recipient_email: String(params[4]),
        payload: typeof params[5] === 'string' ? JSON.parse(params[5]) : {},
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

  if (sql.includes('ical_feed_token = $1')) {
    const stu = memDb.users.find((u) => u.ical_feed_token === String(params[0]));
    return {
      rows: stu
        ? [
            {
              ...stu,
              school_name: 'Fahrschule RoutePilot Test',
              school_street: 'Ludwigsplatz 1, 94315 Straubing',
              practical_exam_visible_to_student: true,
              archived_at: null,
              updated_at: new Date(),
              min_cancel_notice_hours: 24,
            },
          ]
        : [],
      rowCount: stu ? 1 : 0,
    };
  }

  if (sql.startsWith('UPDATE users SET ical_feed_last_accessed_at = NOW()')) {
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

const { createApp } = await import('../app.js');
const { signJwt } = await import('../services/crypto.js');
const { setMailSenderForTest } = await import('../services/mailer.js');
const { processDueNotificationJobs } = await import('../services/notifications.js');
const { buildSchedulingPrompts } = await import('../services/promptBuilder.js');
const { generateLocalHeuristicPlan } = await import('../services/localOptimizer.js');
const { validateSchedulePlan } = await import('../services/validator.js');
const { createAnonymizationSession } = await import('../services/anonymizer.js');
const { evaluateExamMilestoneWarnings, evaluateExamVehicleCompliance } = await import(
  '../services/examSessions.js'
);

function resetDb() {
  memDb.rides = [];
  memDb.buddies = [];
  memDb.batches = [];
  memDb.jobs = [];
  memDb.auditEvents = [];
  memDb.users = [
    {
      id: INSTR_ID,
      school_id: SCHOOL_ID,
      email: 'max@fahrschule.de',
      role: 'instructor',
      full_name: 'Max Fahrlehrer',
      short_code: 'MF',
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
      default_branch_id: BRANCH_ID,
      ical_feed_enabled: false,
      ical_feed_token: null,
      ical_privacy_mode: 'full',
      ical_feed_scope: 'own',
      ical_feed_instructor_id: null,
      ical_feed_branch_id: null,
      ical_feed_last_accessed_at: null,
      allow_ride_buddy: true,
      theory_exam_passed: false,
      theory_exam_passed_date: null,
      basic_training_completed: false,
      exam_readiness_approved: false,
    },
    {
      id: STU_A_ID,
      school_id: SCHOOL_ID,
      email: 'anna.schmidt@example.de',
      role: 'student',
      full_name: 'Anna Schmidt',
      short_code: 'AS',
      instructor_id: INSTR_ID,
      primary_instructor_id: INSTR_ID,
      license_class: 'B197',
      lesson_duration_min: 45,
      desired_lessons_per_week: 2,
      completed_lessons_count: 10,
      completed_regular_units: 10,
      completed_overland_units: 2,
      completed_highway_units: 1,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 4,
      b197_switch_at_lesson: 11,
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
      home_street: 'Geheimweg 99',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.883,
      home_lng: 12.576,
      default_branch_id: BRANCH_ID,
      ical_feed_enabled: true,
      ical_feed_token: 'stu-a-feed-token-001-32-chars-minimum-0001',
      ical_privacy_mode: 'full',
      ical_feed_scope: 'own',
      ical_feed_instructor_id: null,
      ical_feed_branch_id: null,
      ical_feed_last_accessed_at: null,
      allow_ride_buddy: true,
      theory_exam_passed: true,
      theory_exam_passed_date: '2026-10-01',
      basic_training_completed: true,
      exam_readiness_approved: true,
    },
    {
      id: STU_B_ID,
      school_id: SCHOOL_ID,
      email: 'ben.mayer@example.de',
      role: 'student',
      full_name: 'Ben Mayer',
      short_code: 'BM',
      instructor_id: INSTR_ID,
      primary_instructor_id: INSTR_ID,
      license_class: 'B',
      lesson_duration_min: 45,
      desired_lessons_per_week: 2,
      completed_lessons_count: 4,
      completed_regular_units: 4,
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
      home_street: 'Vertraulichallee 42',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.925,
      home_lng: 12.695,
      default_branch_id: BRANCH_ID,
      ical_feed_enabled: true,
      ical_feed_token: 'stu-b-feed-token-002-32-chars-minimum-0002',
      ical_privacy_mode: 'full',
      ical_feed_scope: 'own',
      ical_feed_instructor_id: null,
      ical_feed_branch_id: null,
      ical_feed_last_accessed_at: null,
      allow_ride_buddy: true,
      theory_exam_passed: false,
      theory_exam_passed_date: null,
      basic_training_completed: false,
      exam_readiness_approved: false,
    },
    {
      id: STU_C_ID,
      school_id: SCHOOL_ID,
      email: 'clara.optout@example.de',
      role: 'student',
      full_name: 'Clara OptOut',
      short_code: 'CO',
      instructor_id: INSTR_ID,
      primary_instructor_id: INSTR_ID,
      license_class: 'B',
      lesson_duration_min: 45,
      desired_lessons_per_week: 1,
      completed_lessons_count: 2,
      completed_regular_units: 2,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 10,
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
      home_street: 'Dorfstr. 5',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.885,
      home_lng: 12.58,
      default_branch_id: BRANCH_ID,
      ical_feed_enabled: false,
      ical_feed_token: null,
      ical_privacy_mode: 'full',
      ical_feed_scope: 'own',
      ical_feed_instructor_id: null,
      ical_feed_branch_id: null,
      ical_feed_last_accessed_at: null,
      allow_ride_buddy: false,
      theory_exam_passed: false,
      theory_exam_passed_date: null,
      basic_training_completed: false,
      exam_readiness_approved: false,
    },
  ];
}

describe('v2.14.0 Draft-Publish Workflow, Ride-Buddies & Training Progress', () => {
  const sentEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    resetDb();
    sentEmails.length = 0;
    setMailSenderForTest(async (payload) => {
      sentEmails.push(payload);
    });
  });

  it('keeps draft batches invisible in Student Portal & WebCal until published, then bundles weekly emails cleanly', async () => {
    const app = await createApp();
    const instToken = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'max@fahrschule.de' });
    const stuAToken = signJwt({ sub: STU_A_ID, role: 'student', email: 'anna.schmidt@example.de' });
    const stuBToken = signJwt({ sub: STU_B_ID, role: 'student', email: 'ben.mayer@example.de' });

    // Link Anna & Ben as Ride-Buddies first
    const buddyRes = await app.inject({
      method: 'POST',
      url: '/api/ride-buddies',
      headers: { authorization: `Bearer ${instToken}` },
      payload: { studentAId: STU_A_ID, studentBId: STU_B_ID, notes: 'Geschwister' },
    });
    expect(buddyRes.statusCode).toBe(201);
    expect(buddyRes.json().pair.effectiveActive).toBe(true);

    // 1. Create draft AI batch with Anna (2 rides) & Ben (1 ride back-to-back with Anna's 1st ride = 0-min handover)
    const draftBatchRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons/batch',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        status: 'draft',
        isPublished: false,
        sendCreationEmail: true,
        batchMeta: { periodStart: FUTURE_MON, periodEnd: FUTURE_WED },
        lessons: [
          {
            studentId: STU_A_ID,
            vehicleId: VEH_ID,
            date: FUTURE_MON,
            startTime: '09:00',
            endTime: '09:45',
            status: 'draft',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
          {
            studentId: STU_B_ID,
            vehicleId: VEH_ID,
            date: FUTURE_MON,
            startTime: '09:45',
            endTime: '10:30',
            status: 'draft',
            pickupType: 'handoff',
            dropoffType: 'home',
            source: 'ai',
          },
          {
            studentId: STU_A_ID,
            vehicleId: VEH_ID,
            date: FUTURE_TUE,
            startTime: '11:00',
            endTime: '11:45',
            status: 'draft',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
        ],
      },
    });
    expect(draftBatchRes.statusCode).toBe(201);
    const batchJson = draftBatchRes.json();
    expect(batchJson.notificationsQueued).toBe(0);
    expect(memDb.jobs).toHaveLength(0);
    expect(memDb.rides.every((r) => r.is_published === false)).toBe(true);
    // Bidirectional buddy handover link + 0 deadhead on incoming handover ride
    expect(memDb.rides[1].buddy_handover_ride_id).toBe(memDb.rides[0].id);
    expect(memDb.rides[0].buddy_handover_ride_id).toBe(memDb.rides[1].id);
    expect(memDb.rides[1].estimated_deadhead_min).toBe(0);

    // 2. Unpublished draft STILL reserves calendar slot (409 conflict on manual overlap)
    const conflictRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU_C_ID,
        vehicleId: VEH_ID,
        date: FUTURE_MON,
        startTime: '09:15',
        endTime: '10:00',
        status: 'confirmed',
        pickupType: 'home',
        dropoffType: 'home',
      },
    });
    expect(conflictRes.statusCode).toBe(409);

    // 3. Unpublished rides are completely invisible in Student Portal, WebCal .ics, and status/proof routes
    const stuLessonsHidden = await app.inject({
      method: 'GET',
      url: '/api/student/lessons',
      headers: { authorization: `Bearer ${stuAToken}` },
    });
    expect(stuLessonsHidden.statusCode).toBe(200);
    expect(stuLessonsHidden.json().lessons).toHaveLength(0);

    const webcalHidden = await app.inject({
      method: 'GET',
      url: '/api/calendar/feed/stu-a-feed-token-001-32-chars-minimum-0001.ics',
    });
    expect(webcalHidden.statusCode).toBe(200);
    expect(webcalHidden.body).not.toContain('BEGIN:VEVENT');

    const cancelDraftAttempt = await app.inject({
      method: 'PATCH',
      url: `/api/student/lessons/${memDb.rides[0].id}/status`,
      headers: { authorization: `Bearer ${stuAToken}` },
      payload: { status: 'cancelled', reason: 'Test' },
    });
    expect(cancelDraftAttempt.statusCode).toBe(404);

    // 4. Publish batch -> flips is_published = TRUE, promotes draft -> confirmed, sends 1 bundled mail for Anna & 1 single mail for Ben
    const pubRes = await app.inject({
      method: 'POST',
      url: '/api/rides/publish',
      headers: { authorization: `Bearer ${instToken}` },
      payload: { planBatchId: memDb.batches[0].id },
    });
    expect(pubRes.statusCode).toBe(200);
    const pubJson = pubRes.json();
    expect(pubJson.publishedCount).toBe(3);
    expect(pubJson.bundledEmailsQueued).toBe(1);
    expect(pubJson.singleEmailsQueued).toBe(1);
    expect(pubJson.notificationsQueued).toBe(2);
    expect(memDb.rides.every((r) => r.is_published === true && r.status === 'confirmed')).toBe(true);

    // Process due notification jobs and assert mail contents + GDPR boundary
    await processDueNotificationJobs({ now: new Date(Date.now() + 5_000), batchDelayMs: 0 });
    await vi.waitFor(
      () => {
        expect(sentEmails.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 3000 },
    );
    const annaBundleMail = sentEmails.find(
      (m) => m.to === 'anna.schmidt@example.de' && m.kind === 'weekly_plan_published',
    );
    const benSingleMail = sentEmails.find(
      (m) => m.to === 'ben.mayer@example.de' && m.kind === 'ride_created_notice',
    );
    expect(annaBundleMail).toBeDefined();
    expect(benSingleMail).toBeDefined();
    // Multi-event ICS in bundled email
    const annaIcs =
      annaBundleMail!.attachments?.find((a) => a.contentType.includes('text/calendar'))?.content ?? '';
    expect(annaIcs).toContain('BEGIN:VEVENT');
    expect((annaIcs.match(/BEGIN:VEVENT/g) ?? []).length).toBe(2);
    // GDPR check: only first name in email & never surname/address
    expect(annaBundleMail!.text).toContain('Direkte Übergabe mit Ben');
    expect(annaBundleMail!.html).toContain('Direkte Übergabe mit Ben');
    expect(annaBundleMail!.text).not.toContain('Mayer');
    expect(annaBundleMail!.text).not.toContain('Vertraulichallee');
    expect(benSingleMail!.text).toContain('Direkte Übergabe mit Anna');
    expect(benSingleMail!.text).not.toContain('Schmidt');
    expect(benSingleMail!.text).not.toContain('Geheimweg');

    // 5. Published rides now appear in Student Portal & WebCal .ics without leaking buddy surname/address
    const stuBVisible = await app.inject({
      method: 'GET',
      url: '/api/student/lessons',
      headers: { authorization: `Bearer ${stuBToken}` },
    });
    expect(stuBVisible.statusCode).toBe(200);
    expect(stuBVisible.json().lessons).toHaveLength(1);
    expect(stuBVisible.json().lessons[0].buddyHandoverFirstName).toBe('Anna');
    expect(JSON.stringify(stuBVisible.json())).not.toContain('Schmidt');
    expect(JSON.stringify(stuBVisible.json())).not.toContain('Geheimweg');

    const webcalVisible = await app.inject({
      method: 'GET',
      url: '/api/calendar/feed/stu-b-feed-token-002-32-chars-minimum-0002.ics',
    });
    expect(webcalVisible.statusCode).toBe(200);
    const unfoldedWebcal = webcalVisible.body.replace(/\r?\n[ \t]/g, '');
    expect(unfoldedWebcal).toContain('BEGIN:VEVENT');
    expect(unfoldedWebcal).toContain('Direkte Übergabe mit Anna');
    expect(unfoldedWebcal).not.toContain('Schmidt');

    await app.close();
  });

  it('handles Ride-Buddy prompt pairs, 0-min optimizer chaining, validator exemption, opt-out & CRUD', async () => {
    const app = await createApp();
    const instToken = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'max@fahrschule.de' });
    const stuAToken = signJwt({ sub: STU_A_ID, role: 'student', email: 'anna.schmidt@example.de' });

    const createBuddy = await app.inject({
      method: 'POST',
      url: '/api/ride-buddies',
      headers: { authorization: `Bearer ${instToken}` },
      payload: { studentAId: STU_A_ID, studentBId: STU_B_ID },
    });
    expect(createBuddy.statusCode).toBe(201);
    const buddyId = createBuddy.json().pair.id;

    // Opt-Out in student preferences updates effectiveActive -> false
    const optOutRes = await app.inject({
      method: 'PATCH',
      url: '/api/student/preferences',
      headers: { authorization: `Bearer ${stuAToken}` },
      payload: { allowRideBuddy: false },
    });
    expect(optOutRes.statusCode).toBe(200);
    expect(optOutRes.json().allowRideBuddy).toBe(false);

    const listOptOut = await app.inject({
      method: 'GET',
      url: '/api/ride-buddies',
      headers: { authorization: `Bearer ${instToken}` },
    });
    expect(listOptOut.statusCode).toBe(200);
    expect(listOptOut.json().rideBuddies[0].effectiveActive).toBe(false);

    // Domain tests for promptBuilder, localOptimizer & validator
    const students: StudentDto[] = [
      {
        id: STU_A_ID,
        instructorId: INSTR_ID,
        email: 'anna@example.de',
        hasLogin: true,
        fullName: 'Anna Schmidt',
        shortCode: 'AS',
        phone: null,
        homeStreet: 'Str 1',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.57,
        defaultBranchId: BRANCH_ID,
        licenseClass: 'B',
        completedLessonsCount: 4,
        completedRegularUnits: 4,
        completedOverlandUnits: 0,
        completedHighwayUnits: 0,
        completedNightUnits: 0,
        completedSpecialUnits: 0,
        b197SwitchAtLesson: null,
        vehicleOverrideId: VEH_ID,
        secondaryVehicleOverrideId: null,
        transmissionOverride: null,
        desiredLessonsPerWeek: 1,
        lessonDurationMin: 45,
        studentStatus: 'active',
        notes: null,
        isActive: true,
        allowRideBuddy: true,
        availabilities: [
          { dayOfWeek: 1, specificDate: FUTURE_MON, startTime: '09:00', endTime: '09:45', isExclusion: false },
        ],
        nextLessonVehicle: {
          vehicleId: VEH_ID,
          vehicleCode: 'SR-RP 1',
          vehicleLabel: 'Golf',
          secondaryVehicleId: null,
          secondaryVehicleCode: null,
          secondaryVehicleLabel: null,
          transmission: 'manual',
          source: 'class_rule',
          reason: 'Schalter',
        },
        requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
      },
      {
        id: STU_B_ID,
        instructorId: INSTR_ID,
        email: 'ben@example.de',
        hasLogin: true,
        fullName: 'Ben Mayer',
        shortCode: 'BM',
        phone: null,
        homeStreet: 'Far Away Rd 50',
        homePostalCode: '94315',
        homeCity: 'Bogen',
        homeLat: 48.98,
        homeLng: 12.75,
        defaultBranchId: BRANCH_ID,
        licenseClass: 'B',
        completedLessonsCount: 4,
        completedRegularUnits: 4,
        completedOverlandUnits: 0,
        completedHighwayUnits: 0,
        completedNightUnits: 0,
        completedSpecialUnits: 0,
        b197SwitchAtLesson: null,
        vehicleOverrideId: VEH_ID,
        secondaryVehicleOverrideId: null,
        transmissionOverride: null,
        desiredLessonsPerWeek: 1,
        lessonDurationMin: 45,
        studentStatus: 'active',
        notes: null,
        isActive: true,
        allowRideBuddy: true,
        availabilities: [
          { dayOfWeek: 1, specificDate: FUTURE_MON, startTime: '09:45', endTime: '11:00', isExclusion: false },
        ],
        nextLessonVehicle: {
          vehicleId: VEH_ID,
          vehicleCode: 'SR-RP 1',
          vehicleLabel: 'Golf',
          secondaryVehicleId: null,
          secondaryVehicleCode: null,
          secondaryVehicleLabel: null,
          transmission: 'manual',
          source: 'class_rule',
          reason: 'Schalter',
        },
        requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
      },
    ];
    const vehicles: VehicleDto[] = [
      {
        id: VEH_ID,
        instructorId: INSTR_ID,
        code: 'SR-RP 1',
        label: 'VW Golf',
        vehicleType: 'car_manual',
        transmission: 'manual',
        compatibleClasses: ['B', 'B197'],
        homeLocation: 'Filiale',
        homeBranchId: BRANCH_ID,
        usedPrivately: false,
        isDefaultForTransmission: true,
        isActive: true,
        color: '#0f766e',
      },
    ];
    const workRules: WorkRulesDto = {
      instructorId: INSTR_ID,
      startTime: '08:00',
      endTime: '18:00',
      activeDays: [1, 2, 3, 4, 5],
      bufferMinutes: 15,
      vehicleSwitchBufferMinutes: 30,
      defaultLessonDurationMin: 45,
      federalState: 'BY',
      routingSettings: { geocodingMode: 'nominatim' },
    };
    const branches = [
      {
        id: BRANCH_ID,
        instructorId: INSTR_ID,
        name: 'Hauptfiliale',
        street: 'Ludwigsplatz 1',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.881,
        lng: 12.573,
        isDefaultStart: true,
        isActive: true,
      },
    ];
    const buddies: StudentRideBuddyDto[] = [
      {
        id: buddyId,
        schoolId: SCHOOL_ID,
        studentAId: STU_A_ID,
        studentAName: 'Anna Schmidt',
        studentAFirstName: 'Anna',
        studentAAllowRideBuddy: true,
        studentBId: STU_B_ID,
        studentBName: 'Ben Mayer',
        studentBFirstName: 'Ben',
        studentBAllowRideBuddy: true,
        effectiveActive: true,
        notes: null,
        createdByUserId: INSTR_ID,
        createdAt: new Date().toISOString(),
      },
    ];

    const built = buildSchedulingPrompts({
      targetInstructorId: INSTR_ID,
      rangeStart: FUTURE_MON,
      rangeEnd: FUTURE_MON,
      branches,
      vehicles,
      students,
      workRules,
      blockedPeriods: [],
      rideBuddies: buddies,
      lockedLessons: [],
    });
    expect(built.userPrompt).toContain('ride_buddy_pairs');
    expect(built.userPrompt).toContain('"S1"');
    expect(built.userPrompt).toContain('"S2"');

    // Opt-out removes pair from prompt
    const builtOptOut = buildSchedulingPrompts({
      targetInstructorId: INSTR_ID,
      rangeStart: FUTURE_MON,
      rangeEnd: FUTURE_MON,
      branches,
      vehicles,
      students: [{ ...students[0], allowRideBuddy: false }, students[1]],
      workRules,
      blockedPeriods: [],
      rideBuddies: buddies,
      lockedLessons: [],
    });
    expect(builtOptOut.userPrompt).not.toContain('ride_buddy_pairs');

    const localPlan = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      rangeStart: FUTURE_MON,
      rangeEnd: FUTURE_MON,
      branches,
      vehicles,
      students,
      workRules,
      blockedPeriods: [],
      rideBuddies: buddies,
      lockedLessons: [],
      session: built.session,
    });
    expect(localPlan.lessons).toHaveLength(2);
    expect(localPlan.lessons[0].startTime).toBe('09:00');
    expect(localPlan.lessons[0].endTime).toBe('09:45');
    expect(localPlan.lessons[1].startTime).toBe('09:45');
    expect(localPlan.lessons[1].estimatedDeadheadMin).toBe(0);
    expect(localPlan.lessons[1].pickupType).toBe('handoff');
    expect(localPlan.lessons[1].buddyHandoverFirstName).toBe('Anna');
    expect(localPlan.validationIssues.filter((i) => i.code === 'INSUFFICIENT_BUFFER')).toHaveLength(0);
    expect(localPlan.validationIssues.filter((i) => i.code === 'TRANSFER_TIME_EXCEEDS_GAP')).toHaveLength(0);

    // Without buddy link, 0-min gap triggers buffer & transfer warnings in validator
    const nonBuddyIssues = validateSchedulePlan(
      localPlan.lessons.map((l) => ({ ...l, buddyHandoverRideId: null })),
      [],
      {
        branches,
        vehicles,
        students,
        workRules,
        blockedPeriods: [],
        rideBuddies: [],
      },
    );
    expect(nonBuddyIssues.some((i) => i.code === 'INSUFFICIENT_BUFFER')).toBe(true);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/ride-buddies/${buddyId}`,
      headers: { authorization: `Bearer ${instToken}` },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().rideBuddies).toHaveLength(0);

    await app.close();
  });

  it('persists training progress milestones and emits non-blocking exam warnings', async () => {
    const app = await createApp();
    const instToken = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'max@fahrschule.de' });
    const stuBToken = signJwt({ sub: STU_B_ID, role: 'student', email: 'ben.mayer@example.de' });
    const stuAToken = signJwt({ sub: STU_A_ID, role: 'student', email: 'anna.schmidt@example.de' });

    // Ben initially lacks theory & readiness -> booking practical exam yields non-blocking complianceWarnings
    const examWarnRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        studentId: STU_B_ID,
        vehicleId: VEH_ID,
        category: 'practical_exam',
        date: FUTURE_WED,
        startTime: '10:00',
        endTime: '10:55',
        status: 'locked',
        pickupType: 'branch',
        dropoffType: 'branch',
      },
    });
    expect(examWarnRes.statusCode).toBe(201);
    expect(examWarnRes.json().complianceWarnings.some((m: string) => m.includes('Theorieprüfung'))).toBe(true);
    expect(examWarnRes.json().complianceWarnings.some((m: string) => m.includes('Prüfungsreife'))).toBe(true);

    // Update milestones for Ben
    const msRes = await app.inject({
      method: 'PATCH',
      url: `/api/instructor/students/${STU_B_ID}/milestones`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        theoryExamPassed: true,
        theoryExamPassedDate: '2026-12-01',
        basicTrainingCompleted: true,
        examReadinessApproved: true,
        estimatedRemainingRegularUnits: 2,
      },
    });
    expect(msRes.statusCode).toBe(200);
    expect(msRes.json().student.theoryExamPassed).toBe(true);
    expect(msRes.json().student.basicTrainingCompleted).toBe(true);
    expect(msRes.json().student.examReadinessApproved).toBe(true);
    expect(msRes.json().student.estimatedRemainingRegularUnits).toBe(2);

    // Student Portal GET /api/student/me exposes Ben's updated milestones & B197 counters for Anna
    const profileB = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${stuBToken}` },
    });
    expect(profileB.statusCode).toBe(200);
    expect(profileB.json().profile.theoryExamPassed).toBe(true);
    expect(profileB.json().profile.theoryExamPassedDate).toBe('2026-12-01');
    expect(profileB.json().profile.basicTrainingCompleted).toBe(true);
    expect(profileB.json().profile.examReadinessApproved).toBe(true);
    expect(profileB.json().profile.estimatedRemainingRegularUnits).toBe(2);

    // Complete 3 manual rides for B197 student Anna -> b197ManualUnitsCompleted === 3 / 10
    memDb.rides.push({
      id: randomUUID(),
      school_id: SCHOOL_ID,
      instructor_id: INSTR_ID,
      created_by_user_id: INSTR_ID,
      student_id: STU_A_ID,
      branch_id: BRANCH_ID,
      vehicle_id: VEH_ID,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Schalten',
      internal_notes: null,
      lesson_date: '2026-11-10',
      start_time: '08:00',
      end_time: '10:15',
      duration_min: 135,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Geheimweg 99',
      pickup_lat: 48.883,
      pickup_lng: 12.576,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Geheimweg 99',
      dropoff_lat: 48.883,
      dropoff_lng: 12.576,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'completed',
      billing_sync_status: 'pending',
      ai_note: null,
      source: 'manual',
      signature_status: 'unsigned',
      plan_batch_id: null,
      is_published: true,
      published_at: new Date(),
      buddy_handover_ride_id: null,
      ical_uid: null,
      ical_sequence: 0,
      created_at: new Date(),
      updated_at: new Date(),
    });
    const profileA = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${stuAToken}` },
    });
    expect(profileA.statusCode).toBe(200);
    expect(profileA.json().profile.b197ManualUnitsCompleted).toBe(3);
    expect(profileA.json().profile.b197ManualUnitsTarget).toBe(10);

    // Direct domain check
    const mw = evaluateExamMilestoneWarnings({
      id: 'x',
      fullName: 'Test',
      theoryExamPassed: false,
      examReadinessApproved: false,
    });
    expect(mw.map((w) => w.code)).toEqual([
      'THEORY_EXAM_NOT_PASSED',
      'EXAM_READINESS_NOT_APPROVED',
    ]);
    const ec = evaluateExamVehicleCompliance({
      candidates: [
        {
          student: {
            id: 'x',
            fullName: 'Test',
            licenseClass: 'B',
            practicalExamStatus: 'none',
            practicalExamFailedAt: null,
            completedRegularUnits: 12,
            theoryExamPassed: false,
            examReadinessApproved: true,
          },
          includeWarmUp: false,
        },
      ],
      vehicle: {
        id: VEH_ID,
        code: 'SR-RP 1',
        label: 'Golf',
        vehicleType: 'car_manual',
        transmission: 'manual',
      },
      examDate: FUTURE_WED,
    });
    expect(ec.map((w) => w.code)).toEqual(['THEORY_EXAM_NOT_PASSED']);

    await app.close();
  });
});
