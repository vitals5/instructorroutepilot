import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutgoingEmailPayload } from '../services/mailer.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-ai-planning-batches!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-ai-planning-batches!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemUser {
  id: string;
  school_id: string;
  email: string | null;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE';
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
  transmission_override: null;
  student_status: 'active' | 'paused' | 'completed';
  account_status: 'active' | 'pending_activation' | 'disabled';
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  notify_student_on_lesson_created: boolean;
  reminder_offset_hours: number;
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

interface MemVehicle {
  id: string;
  school_id: string;
  instructor_id: string;
  code: string;
  label: string;
  vehicle_type: 'car_manual' | 'car_automatic';
  transmission: 'manual' | 'automatic';
  compatible_classes: string[];
  home_location: string;
  home_branch_id: string | null;
  used_privately: boolean;
  is_default_for_transmission: boolean;
  is_active: boolean;
  color: string;
}

interface MemBatch {
  id: string;
  school_id: string;
  target_instructor_id: string;
  created_by_user_id: string | null;
  period_start: string;
  period_end: string;
  generated_rides_count: number;
  reverted_rides_count: number;
  prompt_version_number: number | null;
  used_model: string | null;
  status: 'active' | 'partially_reverted' | 'reverted';
  reverted_at: Date | null;
  reverted_by_user_id: string | null;
  created_at: Date;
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
  counted_units: number;
  counted_category: string | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  lesson_topic: string | null;
  internal_notes: string | null;
  filled_cancelled_ride_id: string | null;
  signature_status: 'unsigned' | 'signed_in_car' | 'confirmed_via_portal';
  student_signature_data: string | null;
  signed_at: Date | null;
  plan_batch_id: string | null;
  was_manually_modified: boolean;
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
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled';
  attempts: number;
  max_attempts: number;
  next_attempt_at: Date;
  sent_at: Date | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
}

const SCHOOL_1_ID = 'aaaa1111-1111-4111-8111-111111111111';
const SCHOOL_2_ID = 'aaaa2222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const DISPATCHER_ID = '12121212-1212-4121-8121-121212121212';
const INSTR_1_ID = '22222222-2222-4222-8222-222222222222';
const INSTR_2_ID = '33333333-3333-4333-8333-333333333333';
const STU_1_ID = '55555555-5555-4555-8555-555555555555';
const STU_2_ID = '56565656-5656-4565-8565-565656565656';
const VEH_1_ID = '88888888-8888-4888-8888-888888888888';

const memDb = {
  users: [] as MemUser[],
  vehicles: [] as MemVehicle[],
  batches: [] as MemBatch[],
  rides: [] as MemRide[],
  jobs: [] as MemJob[],
  auditEvents: [] as Array<{ eventType: string; details: unknown }>,
  activePromptVersion: 7,
  seq: 1,
};

function nextUuid(prefix = 'd0000000'): string {
  const suffix = String(memDb.seq).padStart(12, '0');
  memDb.seq += 1;
  return `${prefix}-0000-4000-8000-${suffix}`;
}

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
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditEvents.push({
      eventType: String(params[0]),
      details: JSON.parse(String(params[4] ?? '{}')),
    });
    return { rows: [], rowCount: 1 };
  }

  // auth middleware
  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Alpha' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.includes("role IN ('school_admin', 'instructor')") &&
    sql.includes('ORDER BY CASE WHEN role')
  ) {
    const u = memDb.users.find(
      (x) =>
        x.school_id === String(params[0]) &&
        (x.role === 'school_admin' || x.role === 'instructor') &&
        x.is_active,
    );
    return { rows: u ? [{ id: u.id }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.includes("FROM users WHERE id = $1 AND role IN ('instructor', 'school_admin')") ||
    sql.includes("FROM users WHERE id = $1 AND role = 'instructor'")
  ) {
    const u = memDb.users.find(
      (x) => x.id === String(params[0]) && (x.role === 'instructor' || x.role === 'school_admin'),
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ school_id: u.school_id }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT * FROM users WHERE instructor_id = $1 AND role') ||
    (sql.includes('FROM users u') && sql.includes("u.role = 'student'"))
  ) {
    const rows = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && u.role === 'student',
    );
    return { rows: rows.map((u) => ({ ...u })), rowCount: rows.length };
  }

  if (sql.includes('FROM users WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)')) {
    const stu = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        u.school_id === String(params[1]) &&
        u.role === 'student',
    );
    return { rows: stu ? [{ ...stu }] : [], rowCount: stu ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT version_number FROM system_prompt_versions')
  ) {
    return {
      rows: [{ version_number: memDb.activePromptVersion }],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools') ||
      sql.includes('FROM driving_schools WHERE id = $1')) {
    return {
      rows: [
        {
          id: SCHOOL_1_ID,
          name: 'Fahrschule Alpha',
          address: 'Stadtplatz 1, 94315 Straubing',
          enforce_fahrlg_limit: true,
          max_daily_practical_minutes: 495,
          fahrlg_enforcement_mode: 'strict_block',
          count_practical_exams_in_495_limit: false,
          mandatory_break_after_minutes: 360,
          mandatory_break_duration_minutes: 30,
          mandatory_break_long_after_minutes: 540,
          mandatory_break_long_duration_minutes: 45,
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.startsWith('SELECT * FROM work_rules') ||
    sql.startsWith('SELECT * FROM branches') ||
    sql.includes('FROM branches') ||
    sql.includes('FROM blocked_periods') ||
    sql.includes('FROM student_availabilities') ||
    sql.includes('FROM student_saved_locations') ||
    sql.includes('FROM student_intensive_periods') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.includes('FROM student_invites') ||
    sql.includes('FROM vehicle_blocked_periods') ||
    sql.includes('FROM schedule_time_blocks') ||
    sql.includes('FROM system_settings')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('FROM smtp_settings')) {
    return {
      rows: [
        {
          smtp_host: 'localhost',
          smtp_port: 587,
          smtp_secure: false,
          smtp_user: '',
          smtp_password_encrypted: null,
          smtp_from_name: 'RoutePilot',
          smtp_from_email: 'noreply@routepilot.test',
          verification_ttl_minutes: 30,
          block_disposable_emails: false,
          allowed_email_domains: [],
          require_admin_approval: false,
          updated_at: new Date(),
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT * FROM vehicles') || sql.includes('FROM vehicles')) {
    const scope = String(params[0]);
    const list = memDb.vehicles.filter(
      (v) => v.school_id === scope || v.instructor_id === scope || v.id === scope,
    );
    return { rows: list.map((v) => ({ ...v })), rowCount: list.length };
  }

  // Insert ai_planning_batches
  if (sql.startsWith('INSERT INTO ai_planning_batches (')) {
    const id = nextUuid('b1000000');
    memDb.batches.push({
      id,
      school_id: String(params[0]),
      target_instructor_id: String(params[1]),
      created_by_user_id: (params[2] as string | null) ?? null,
      period_start: String(params[3]),
      period_end: String(params[4]),
      generated_rides_count: Number(params[5] ?? 0),
      reverted_rides_count: 0,
      prompt_version_number:
        params[6] !== null && params[6] !== undefined ? Number(params[6]) : null,
      used_model: (params[7] as string | null) ?? null,
      status: 'active',
      reverted_at: null,
      reverted_by_user_id: null,
      created_at: new Date(),
    });
    return { rows: [{ id }], rowCount: 1 };
  }

  // Load recent or single ai_planning_batches
  if (sql.includes('FROM ai_planning_batches b')) {
    const isSingle = sql.includes('WHERE b.id = $1 AND b.school_id = $2');
    const schoolId = isSingle ? String(params[1]) : String(params[0]);
    const batchId = isSingle ? String(params[0]) : null;
    const instructorId = !isSingle && params[1] ? String(params[1]) : null;

    const list = memDb.batches
      .filter((b) => b.school_id === schoolId)
      .filter((b) => !batchId || b.id === batchId)
      .filter((b) => !instructorId || b.target_instructor_id === instructorId)
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
      .map((b) => ({
        ...b,
        target_instructor_name:
          memDb.users.find((u) => u.id === b.target_instructor_id)?.full_name ?? null,
        created_by_name:
          memDb.users.find((u) => u.id === b.created_by_user_id)?.full_name ?? null,
        reverted_by_name:
          memDb.users.find((u) => u.id === b.reverted_by_user_id)?.full_name ?? null,
      }));
    return { rows: list, rowCount: list.length };
  }

  // Update ai_planning_batches status after rollback
  if (sql.startsWith('UPDATE ai_planning_batches SET status = $2')) {
    const b = memDb.batches.find((x) => x.id === String(params[0]));
    if (b) {
      b.status = params[1] as MemBatch['status'];
      b.reverted_at = new Date();
      b.reverted_by_user_id = (params[2] as string | null) ?? null;
      b.reverted_rides_count += Number(params[3] ?? 0);
    }
    return { rows: [], rowCount: b ? 1 : 0 };
  }

  // Load batch rides detailed
  if (sql.includes('FROM planned_rides pr') && sql.includes('AND pr.plan_batch_id = ANY($2::uuid[])')) {
    const schoolId = String(params[0]);
    const batchIds = (params[1] as string[]) ?? [];
    const list = memDb.rides
      .filter((r) => r.school_id === schoolId && r.plan_batch_id && batchIds.includes(r.plan_batch_id))
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const stu = memDb.users.find((u) => u.id === r.student_id);
        const veh = memDb.vehicles.find((v) => v.id === r.vehicle_id);
        return {
          ...r,
          instructor_name: inst?.full_name ?? 'Fahrlehrer',
          student_name: stu?.full_name ?? 'Fahrschüler',
          student_email: stu?.email ?? null,
          student_is_active: stu?.is_active ?? true,
          student_account_status: stu?.account_status ?? 'active',
          student_reminder_emails_enabled: stu?.reminder_emails_enabled ?? true,
          vehicle_code: veh?.code ?? 'SR-A1',
          vehicle_label: veh?.label ?? 'VW Golf',
        };
      });
    return { rows: list, rowCount: list.length };
  }

  // Gap-filler replacement lookup for batch rides
  if (sql.includes('SELECT filled_cancelled_ride_id FROM planned_rides WHERE filled_cancelled_ride_id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const hits = memDb.rides
      .filter(
        (r) =>
          r.filled_cancelled_ride_id &&
          ids.includes(r.filled_cancelled_ride_id) &&
          !['cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show'].includes(
            r.status,
          ),
      )
      .map((r) => ({ filled_cancelled_ride_id: r.filled_cancelled_ride_id }));
    return { rows: hits, rowCount: hits.length };
  }

  // Check gap-filler ref check on insertLessonTx
  if (sql.startsWith('SELECT id FROM planned_rides WHERE id = $1')) {
    const hit = memDb.rides.find((r) => r.id === String(params[0]));
    return { rows: hit ? [{ id: hit.id }] : [], rowCount: hit ? 1 : 0 };
  }

  // Insert planned_rides (supports both 31 cols and 32 cols with plan_batch_id)
  if (sql.startsWith('INSERT INTO planned_rides (')) {
    const id = nextUuid('e1000000');
    const hasBatchCol = sql.includes('plan_batch_id');
    const ride: MemRide = {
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
      estimated_deadhead_min: Number(params[23]),
      estimated_deadhead_km: Number(params[24]),
      status: String(params[25]),
      counted_units: 0,
      counted_category: null,
      ai_note: (params[26] as string | null) ?? null,
      source: (params[27] as 'manual' | 'ai') ?? 'ai',
      lesson_topic: (params[28] as string | null) ?? null,
      internal_notes: (params[29] as string | null) ?? null,
      filled_cancelled_ride_id: (params[30] as string | null) ?? null,
      signature_status: 'unsigned',
      student_signature_data: null,
      signed_at: null,
      plan_batch_id: hasBatchCol ? ((params[31] as string | null) ?? null) : null,
      was_manually_modified: false,
    };
    memDb.rides.push(ride);
    return { rows: [{ id }], rowCount: 1 };
  }

  // Delete planned_rides (AND simulate Postgres ON DELETE CASCADE for notification_jobs.lesson_id)
  if (sql === 'DELETE FROM planned_rides WHERE id = ANY($1::uuid[]) AND school_id = $2') {
    const ids = (params[0] as string[]) ?? [];
    const schoolId = String(params[1]);
    const deletedSet = new Set(
      memDb.rides
        .filter((r) => r.school_id === schoolId && ids.includes(r.id))
        .map((r) => r.id),
    );
    memDb.rides = memDb.rides.filter((r) => !deletedSet.has(r.id));
    memDb.jobs = memDb.jobs.filter((j) => !j.lesson_id || !deletedSet.has(j.lesson_id));
    return { rows: [], rowCount: deletedSet.size };
  }

  // Conflict check queries
  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
    const schoolId = String(params[0]);
    const dates = (params[1] as string[]) ?? [];
    const rows = memDb.rides
      .filter((r) => r.school_id === schoolId && dates.includes(r.lesson_date))
      .filter(
        (r) =>
          !['cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show'].includes(
            r.status,
          ),
      )
      .map((r) => ({
        ...r,
        instructor_name: memDb.users.find((u) => u.id === r.instructor_id)?.full_name ?? 'Fahrlehrer',
        student_name: memDb.users.find((u) => u.id === r.student_id)?.full_name ?? 'Schüler',
        vehicle_code: 'SR-A1',
        secondary_vehicle_code: null,
      }));
    return { rows, rowCount: rows.length };
  }

  // FahrlG daily limit check query
  if (sql.includes('FROM planned_rides') && sql.includes('AND lesson_date = $2::date')) {
    const rows = memDb.rides
      .filter(
        (r) =>
          r.school_id === String(params[0]) &&
          r.lesson_date === String(params[1]) &&
          !['cancelled', 'cancelled_by_student', 'no_show'].includes(r.status),
      )
      .map((r) => ({ ...r }));
    return { rows, rowCount: rows.length };
  }

  // General lesson loaders
  if (
    sql.includes('FROM planned_rides pr') &&
    (sql.includes('WHERE pr.instructor_id = $1') || sql.includes('WHERE (pr.school_id = $1'))
  ) {
    const scope = String(params[0]);
    const rows = memDb.rides
      .filter((r) => r.instructor_id === scope || r.school_id === scope)
      .map((r) => ({
        ...r,
        instructor_name: memDb.users.find((u) => u.id === r.instructor_id)?.full_name ?? 'Fahrlehrer',
        created_by_user_name: null,
      }));
    return { rows, rowCount: rows.length };
  }

  // SELECT for PUT / PATCH / status updates
  if (sql.includes('FROM planned_rides WHERE id = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  // PUT /api/instructor/lessons/:id UPDATE
  if (sql.startsWith('UPDATE planned_rides SET student_id=$1')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[25]) && x.instructor_id === String(params[26]),
    );
    if (r) {
      r.lesson_date = String(params[6]);
      r.start_time = String(params[7]);
      r.end_time = String(params[8]);
      r.duration_min = Number(params[9]);
      r.status = String(params[22]);
      r.was_manually_modified = true;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // PATCH /api/rides/:id fast topic/notes UPDATE
  if (sql.startsWith('UPDATE planned_rides SET lesson_topic = CASE WHEN $1::boolean')) {
    const r = memDb.rides.find((x) => x.id === String(params[4]));
    if (!r) return { rows: [], rowCount: 0 };
    if (params[0]) r.lesson_topic = (params[1] as string | null) ?? null;
    if (params[2]) r.internal_notes = (params[3] as string | null) ?? null;
    r.was_manually_modified = true;
    return { rows: [{ id: r.id }], rowCount: 1 };
  }

  // PATCH /api/rides/:id schedule/status UPDATE
  if (sql.startsWith('UPDATE planned_rides SET lesson_date = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[9]));
    if (r) {
      r.lesson_date = String(params[0]);
      r.start_time = String(params[1]);
      r.end_time = String(params[2]);
      r.duration_min = Number(params[3]);
      r.status = String(params[4]);
      r.was_manually_modified = true;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // PATCH /api/instructor/lessons/:id/status UPDATE
  if (sql.startsWith('UPDATE planned_rides SET status = $1, ai_note = CASE WHEN $2::boolean')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[3]) && x.instructor_id === String(params[4]),
    );
    if (r) {
      r.status = String(params[0]);
      r.was_manually_modified = true;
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

  // Notification job counts per lesson_id (used by aiPlanningBatches)
  if (sql.includes('FROM notification_jobs WHERE lesson_id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const grouped = new Map<string, number>();
    for (const j of memDb.jobs) {
      if (j.lesson_id && ids.includes(j.lesson_id) && (j.status === 'pending' || j.status === 'sent')) {
        const k = `${j.lesson_id}|${j.status}`;
        grouped.set(k, (grouped.get(k) ?? 0) + 1);
      }
    }
    const rows = Array.from(grouped.entries()).map(([k, cnt]) => {
      const [lesson_id, status] = k.split('|');
      return { lesson_id, status, cnt };
    });
    return { rows, rowCount: rows.length };
  }

  // Batch cancel pending notification jobs (BEFORE delete)
  if (
    sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'") &&
    sql.includes('WHERE lesson_id = ANY($1::uuid[])')
  ) {
    const ids = (params[0] as string[]) ?? [];
    const reason = String(params[1] ?? '');
    const cancelledRows: Array<{ id: string }> = [];
    for (const j of memDb.jobs) {
      if (j.lesson_id && ids.includes(j.lesson_id) && j.status === 'pending') {
        j.status = 'cancelled';
        j.last_error = reason;
        cancelledRows.push({ id: j.id });
      }
    }
    return { rows: cancelledRows, rowCount: cancelledRows.length };
  }

  // Single lesson cancelPendingCreatedNoticeJobs / cancelRideReminderJobs
  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'")) {
    const lessonId = String(params[0]);
    const isCreated = sql.includes("job_type = 'ride_created_notice'");
    const isReminder = sql.includes("job_type = 'ride_reminder'");
    for (const j of memDb.jobs) {
      if (
        j.lesson_id === lessonId &&
        j.status === 'pending' &&
        (!isCreated || j.job_type === 'ride_created_notice') &&
        (!isReminder || j.job_type === 'ride_reminder')
      ) {
        j.status = 'cancelled';
      }
    }
    return { rows: [], rowCount: 0 };
  }

  // syncRideReminderJob / enqueueRideCreatedNotice lookup
  if (sql.includes('FROM planned_rides r JOIN users s ON s.id = r.student_id')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id);
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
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
          lesson_topic: r.lesson_topic,
          pickup_label: r.pickup_label,
          pickup_address: r.pickup_address,
          dropoff_label: r.dropoff_label,
          dropoff_address: r.dropoff_address,
          lesson_status: r.status,
          vehicle_code: 'SR-A1',
          vehicle_label: 'VW Golf',
          student_name: stu.full_name,
          student_email: stu.email,
          student_is_active: stu.is_active,
          student_account_status: stu.account_status,
          reminder_emails_enabled: stu.reminder_emails_enabled,
          instructor_name: inst.full_name,
          reminders_master_enabled: inst.reminders_master_enabled,
          notify_student_on_lesson_created: inst.notify_student_on_lesson_created,
          reminder_offset_hours: inst.reminder_offset_hours,
        },
      ],
      rowCount: 1,
    };
  }

  // Insert ride_reminder / ride_created_notice / ride_cancelled_notice
  if (sql.startsWith('INSERT INTO notification_jobs (')) {
    const isCancelledNotice = sql.includes("'ride_cancelled_notice'");
    const isCreatedNotice = sql.includes("'ride_created_notice'");
    const isReminder = sql.includes("'ride_reminder'");
    if (isCancelledNotice) {
      const key = String(params[0]);
      if (!memDb.jobs.some((j) => j.idempotency_key === key)) {
        const scheduled = new Date(String(params[5]));
        memDb.jobs.push({
          id: randomUUID(),
          job_type: 'ride_cancelled_notice',
          idempotency_key: key,
          instructor_id: String(params[1]),
          student_id: String(params[2]),
          lesson_id: null,
          recipient_email: String(params[3]),
          payload: JSON.parse(String(params[4])),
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
    if (isCreatedNotice || isReminder) {
      const key = String(params[0]);
      if (!memDb.jobs.some((j) => j.idempotency_key === key)) {
        const scheduled = new Date(String(params[6]));
        memDb.jobs.push({
          id: randomUUID(),
          job_type: isCreatedNotice ? 'ride_created_notice' : 'ride_reminder',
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
  }

  // Worker queries
  if (sql.includes("FROM notification_jobs WHERE status = 'pending' AND next_attempt_at <=")) {
    const nowMs = new Date(String(params[0])).getTime();
    const due = memDb.jobs.filter(
      (j) => j.status === 'pending' && j.next_attempt_at.getTime() <= nowMs,
    );
    return { rows: due as unknown as Record<string, unknown>[], rowCount: due.length };
  }
  if (sql.startsWith("UPDATE notification_jobs SET status = 'processing'")) {
    const ids = (params[0] as string[]) ?? [];
    for (const j of memDb.jobs) {
      if (ids.includes(j.id)) j.status = 'processing';
    }
    return { rows: [], rowCount: ids.length };
  }
  if (sql.startsWith("UPDATE notification_jobs SET status = 'pending', attempts =")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'pending';
      j.attempts = Number(params[1]);
      j.next_attempt_at = new Date(String(params[2]));
      j.last_error = String(params[3]);
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }
  if (sql.startsWith("UPDATE notification_jobs SET status = 'sent'")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'sent';
      j.attempts += 1;
      j.sent_at = new Date();
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  throw new Error(`Unexpected SQL in aiPlanningBatches.test: ${sql}`);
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
const { checkRideConflictsTx } = await import('../services/conflicts.js');
const { processDueNotificationJobs } = await import('../services/notifications.js');
const { setMailSenderForTest } = await import('../services/mailer.js');
const { getBerlinTodayIso } = await import('../services/lessonStatus.js');

function resetDb() {
  memDb.seq = 1;
  memDb.batches = [];
  memDb.rides = [];
  memDb.jobs = [];
  memDb.auditEvents = [];
  memDb.activePromptVersion = 7;
  memDb.users = [
    {
      id: ADMIN_ID,
      school_id: SCHOOL_1_ID,
      email: 'chef@fahrschule.de',
      role: 'school_admin',
      full_name: 'Chef Admin',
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
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: true,
      reminder_offset_hours: 12,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: '',
      home_postal_code: '',
      home_city: '',
      home_lat: null,
      home_lng: null,
      default_branch_id: null,
    },
    {
      id: DISPATCHER_ID,
      school_id: SCHOOL_1_ID,
      email: 'buero@fahrschule.de',
      role: 'dispatcher',
      full_name: 'Büro Zuteiler',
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
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: false,
      reminder_offset_hours: 12,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: '',
      home_postal_code: '',
      home_city: '',
      home_lat: null,
      home_lng: null,
      default_branch_id: null,
    },
    {
      id: INSTR_1_ID,
      school_id: SCHOOL_1_ID,
      email: 'max@fahrschule.de',
      role: 'instructor',
      full_name: 'Max Fahrlehrer',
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
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: true,
      reminder_offset_hours: 12,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: '',
      home_postal_code: '',
      home_city: '',
      home_lat: null,
      home_lng: null,
      default_branch_id: null,
    },
    {
      id: INSTR_2_ID,
      school_id: SCHOOL_1_ID,
      email: 'lisa@fahrschule.de',
      role: 'instructor',
      full_name: 'Lisa Kollegin',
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
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: false,
      reminder_offset_hours: 12,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: '',
      home_postal_code: '',
      home_city: '',
      home_lat: null,
      home_lng: null,
      default_branch_id: null,
    },
    {
      id: STU_1_ID,
      school_id: SCHOOL_1_ID,
      email: 'anna@schueler.de',
      role: 'student',
      full_name: 'Anna Schüler',
      short_code: 'AS',
      instructor_id: INSTR_1_ID,
      primary_instructor_id: INSTR_1_ID,
      license_class: 'B',
      lesson_duration_min: 45,
      desired_lessons_per_week: 2,
      completed_lessons_count: 4,
      completed_regular_units: 4,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 10,
      b197_switch_at_lesson: null,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: true,
      reminder_offset_hours: 12,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Donaustr. 5',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.882,
      home_lng: 12.571,
      default_branch_id: null,
    },
    {
      id: STU_2_ID,
      school_id: SCHOOL_1_ID,
      email: 'ben@schueler.de',
      role: 'student',
      full_name: 'Ben Schüler',
      short_code: 'BS',
      instructor_id: INSTR_1_ID,
      primary_instructor_id: INSTR_1_ID,
      license_class: 'B',
      lesson_duration_min: 45,
      desired_lessons_per_week: 2,
      completed_lessons_count: 4,
      completed_regular_units: 4,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      estimated_remaining_regular_units: 10,
      b197_switch_at_lesson: null,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      notify_student_on_lesson_created: true,
      reminder_offset_hours: 12,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Ringstr. 12',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.885,
      home_lng: 12.568,
      default_branch_id: null,
    },
  ];
  memDb.vehicles = [
    {
      id: VEH_1_ID,
      school_id: SCHOOL_1_ID,
      instructor_id: INSTR_1_ID,
      code: 'SR-A1',
      label: 'VW Golf Schaltwagen',
      vehicle_type: 'car_manual',
      transmission: 'manual',
      compatible_classes: ['B', 'B197'],
      home_location: 'Straubing',
      home_branch_id: null,
      used_privately: false,
      is_default_for_transmission: true,
      is_active: true,
      color: '#0f766e',
    },
  ];
}

describe('v2.11.0 AI planning batch rollback & notification hygiene', () => {
  beforeEach(() => {
    resetDb();
    setMailSenderForTest(() => undefined);
  });

  it('creates ai_planning_batches, marks manual edits, previews & executes partial/full rollback with queue cleanup and instant slot release', async () => {
    const app = await createApp();
    const inst1Token = signJwt({ sub: INSTR_1_ID, role: 'instructor', email: 'max@fahrschule.de' });
    const futureDate = '2099-05-12';
    const futureDate2 = '2099-05-13';
    const pastDate = '2020-01-10';

    // 1. Accept staged AI proposal via POST /api/instructor/lessons/batch
    const batchCreateRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons/batch',
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: {
        status: 'confirmed',
        sendCreationEmail: true,
        batchMeta: {
          periodStart: futureDate,
          periodEnd: futureDate2,
          usedModel: 'google/gemini-2.5-pro',
        },
        lessons: [
          {
            studentId: STU_1_ID,
            vehicleId: VEH_1_ID,
            date: futureDate,
            startTime: '09:00',
            endTime: '10:30',
            status: 'confirmed',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
          {
            studentId: STU_2_ID,
            vehicleId: VEH_1_ID,
            date: futureDate,
            startTime: '11:00',
            endTime: '12:30',
            status: 'confirmed',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
          {
            studentId: STU_1_ID,
            vehicleId: VEH_1_ID,
            date: futureDate,
            startTime: '14:00',
            endTime: '15:30',
            status: 'confirmed',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
          {
            studentId: STU_2_ID,
            vehicleId: VEH_1_ID,
            date: futureDate2,
            startTime: '09:00',
            endTime: '10:30',
            status: 'confirmed',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
          {
            studentId: STU_1_ID,
            vehicleId: VEH_1_ID,
            date: futureDate2,
            startTime: '11:00',
            endTime: '12:30',
            status: 'confirmed',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
        ],
      },
    });

    expect(batchCreateRes.statusCode).toBe(201);
    const createdBody = batchCreateRes.json();
    expect(createdBody.planBatch).toBeTruthy();
    const batchId = createdBody.planBatch.id as string;
    expect(createdBody.planBatch.promptVersionNumber).toBe(7);
    expect(createdBody.planBatch.generatedRidesCount).toBe(5);
    expect(createdBody.planBatch.remainingRidesCount).toBe(5);
    expect(memDb.rides.every((r) => r.plan_batch_id === batchId)).toBe(true);
    expect(memDb.rides.every((r) => r.was_manually_modified === false)).toBe(true);

    const [ride1, ride2, ride3, ride4, ride5] = memDb.rides;

    // 2. Simulate real lifecycle mutations on rides 2, 3, 4, 5 while ride1 stays untouched
    // ride2: manually moved via PATCH /api/rides/:id -> sets was_manually_modified = true
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/rides/${ride2.id}`,
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: { startTime: '11:15', endTime: '12:45' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(memDb.rides.find((r) => r.id === ride2.id)?.was_manually_modified).toBe(true);

    // ride3: locked via PATCH /api/instructor/lessons/:id/status -> status='locked', was_manually_modified=true
    const lockRes = await app.inject({
      method: 'PATCH',
      url: `/api/instructor/lessons/${ride3.id}/status`,
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: { status: 'locked' },
    });
    expect(lockRes.statusCode).toBe(200);
    expect(memDb.rides.find((r) => r.id === ride3.id)?.status).toBe('locked');

    // ride4: completed + digitally signed (hard protected)
    ride4.status = 'completed';
    ride4.signature_status = 'signed_in_car';

    // ride5: moved into the past (hard protected by ride_date < today)
    ride5.lesson_date = pastDate;

    // Simulate one already-sent creation email on ride1 and one already-sent email on ride2;
    // ride1 also still has a pending reminder job in queue!
    const ride1CreatedJob = memDb.jobs.find(
      (j) => j.lesson_id === ride1.id && j.job_type === 'ride_created_notice',
    );
    expect(ride1CreatedJob).toBeTruthy();
    if (ride1CreatedJob) {
      ride1CreatedJob.status = 'sent';
    }
    const ride2CreatedJob = memDb.jobs.find(
      (j) => j.lesson_id === ride2.id && j.job_type === 'ride_created_notice',
    );
    if (ride2CreatedJob) {
      ride2CreatedJob.status = 'sent';
    }

    // 3. Preview rollback
    const previewRes = await app.inject({
      method: 'GET',
      url: `/api/plan/batches/${batchId}/preview-rollback`,
      headers: { authorization: `Bearer ${inst1Token}` },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json();
    expect(preview.todayIso).toBe(getBerlinTodayIso());
    expect(preview.counts.removableDefaultCount).toBe(1); // ride1
    expect(preview.counts.softProtectedCount).toBe(2); // ride2 + ride3
    expect(preview.counts.hardProtectedCount).toBe(2); // ride4 + ride5
    expect(preview.counts.alreadyNotifiedDefaultCount).toBe(1); // ride1
    expect(preview.counts.alreadyNotifiedWithOverrideCount).toBe(2); // ride1 + ride2
    expect(preview.counts.pendingNotificationsDefaultCount).toBeGreaterThanOrEqual(1); // ride1 reminder still pending

    // 4. Default rollback (keeps soft & hard protected rides, cancels pending jobs of ride1)
    const partialRes = await app.inject({
      method: 'POST',
      url: `/api/plan/batches/${batchId}/rollback`,
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: {
        includeModifiedAndLocked: false,
        sendCancellationEmails: false,
      },
    });
    expect(partialRes.statusCode).toBe(200);
    const partialBody = partialRes.json();
    expect(partialBody.removedCount).toBe(1);
    expect(partialBody.keptCount).toBe(4);
    expect(partialBody.cancelledPendingNotifications).toBeGreaterThanOrEqual(1);
    expect(partialBody.cancellationEmailsQueued).toBe(0);
    expect(partialBody.batch.status).toBe('partially_reverted');
    expect(memDb.rides.some((r) => r.id === ride1.id)).toBe(false);
    expect(memDb.rides.some((r) => r.id === ride2.id)).toBe(true);
    expect(memDb.rides.some((r) => r.id === ride3.id)).toBe(true);

    // 5. Instant resource release check: ride1's slot (09:00-10:30 on futureDate) is immediately free!
    const mockClient = {
      query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
    } as never;
    await expect(
      checkRideConflictsTx(mockClient, {
        schoolId: SCHOOL_1_ID,
        candidates: [
          {
            instructorId: INSTR_1_ID,
            studentId: STU_1_ID,
            vehicleId: VEH_1_ID,
            date: futureDate,
            startTime: '09:00',
            endTime: '10:30',
            status: 'confirmed',
          },
        ],
      }),
    ).resolves.toBeUndefined();

    // 6. Second rollback pass with includeModifiedAndLocked=true & sendCancellationEmails=true:
    // removes ride2 + ride3, STILL preserves hard-protected ride4 + ride5,
    // and delivers cancellation notice for ride2 (which had sent email) even though ride2 is deleted!
    const sentEmails: OutgoingEmailPayload[] = [];
    setMailSenderForTest((mail) => {
      sentEmails.push(mail);
    });

    const overrideRes = await app.inject({
      method: 'POST',
      url: `/api/plan/batches/${batchId}/rollback`,
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: {
        includeModifiedAndLocked: true,
        sendCancellationEmails: true,
      },
    });
    expect(overrideRes.statusCode).toBe(200);
    const overrideBody = overrideRes.json();
    expect(overrideBody.removedCount).toBe(2); // ride2 + ride3
    expect(overrideBody.keptCount).toBe(2); // ride4 (signed) + ride5 (past)
    expect(overrideBody.cancellationEmailsQueued).toBe(1); // ride2 had sent notice; ride3 didn't
    expect(overrideBody.batch.status).toBe('partially_reverted');
    expect(memDb.rides.map((r) => r.id).sort()).toEqual([ride4.id, ride5.id].sort());

    // Process queue -> ride_cancelled_notice survives ride DELETE because lesson_id is NULL!
    await processDueNotificationJobs({ ignoreScheduleWindow: true });
    const cancelMail = sentEmails.find((m) => m.kind === 'ride_cancelled_notice');
    expect(cancelMail).toBeTruthy();
    expect(cancelMail?.to).toBe('ben@schueler.de');
    expect(cancelMail?.subject).toContain('Terminabsage');
  });

  it('marks batch status as reverted when all rides are removed, enforces RBAC & tenant isolation', async () => {
    const app = await createApp();
    const inst1Token = signJwt({ sub: INSTR_1_ID, role: 'instructor', email: 'max@fahrschule.de' });
    const inst2Token = signJwt({ sub: INSTR_2_ID, role: 'instructor', email: 'lisa@fahrschule.de' });
    const dispToken = signJwt({ sub: DISPATCHER_ID, role: 'dispatcher', email: 'buero@fahrschule.de' });
    const foreignAdminId = '99999999-9999-4999-8999-999999999999';
    memDb.users.push({
      ...memDb.users[0],
      id: foreignAdminId,
      school_id: SCHOOL_2_ID,
      email: 'fremd@andere-fahrschule.de',
    });
    const foreignToken = signJwt({
      sub: foreignAdminId,
      role: 'school_admin',
      email: 'fremd@andere-fahrschule.de',
    });

    // Create a clean 1-ride batch for INSTR_1_ID
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/lessons/batch',
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: {
        status: 'draft',
        lessons: [
          {
            studentId: STU_1_ID,
            vehicleId: VEH_1_ID,
            date: '2099-06-15',
            startTime: '10:00',
            endTime: '11:30',
            status: 'draft',
            pickupType: 'home',
            dropoffType: 'home',
            source: 'ai',
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const batchId = createRes.json().planBatch.id as string;

    // Colleague instructor (INSTR_2_ID) gets 403 on INSTR_1_ID's batch & GET filter
    const colGet = await app.inject({
      method: 'GET',
      url: `/api/plan/batches?instructorId=${INSTR_1_ID}`,
      headers: { authorization: `Bearer ${inst2Token}` },
    });
    expect(colGet.statusCode).toBe(403);

    const colPreview = await app.inject({
      method: 'GET',
      url: `/api/plan/batches/${batchId}/preview-rollback`,
      headers: { authorization: `Bearer ${inst2Token}` },
    });
    expect(colPreview.statusCode).toBe(403);

    const colRollback = await app.inject({
      method: 'POST',
      url: `/api/plan/batches/${batchId}/rollback`,
      headers: { authorization: `Bearer ${inst2Token}` },
      payload: {},
    });
    expect(colRollback.statusCode).toBe(403);

    // Foreign school gets 404 (tenant isolation)
    const foreignPreview = await app.inject({
      method: 'GET',
      url: `/api/plan/batches/${batchId}/preview-rollback`,
      headers: { authorization: `Bearer ${foreignToken}` },
    });
    expect(foreignPreview.statusCode).toBe(404);

    // Dispatcher CAN list & revert INSTR_1_ID's batch cleanly -> full status 'reverted'
    const dispList = await app.inject({
      method: 'GET',
      url: '/api/plan/batches?days=7',
      headers: { authorization: `Bearer ${dispToken}` },
    });
    expect(dispList.statusCode).toBe(200);
    expect(dispList.json().batches).toHaveLength(1);

    const dispRollback = await app.inject({
      method: 'POST',
      url: `/api/plan/batches/${batchId}/rollback`,
      headers: { authorization: `Bearer ${dispToken}` },
      payload: {},
    });
    expect(dispRollback.statusCode).toBe(200);
    expect(dispRollback.json().removedCount).toBe(1);
    expect(dispRollback.json().keptCount).toBe(0);
    expect(dispRollback.json().batch.status).toBe('reverted');
    expect(memDb.rides).toHaveLength(0);
  });
});
