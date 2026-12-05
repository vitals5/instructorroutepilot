import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-exam-sessions-test!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-exam-sessions-test!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemExamSession {
  id: string;
  school_id: string;
  instructor_id: string;
  vehicle_id: string;
  secondary_vehicle_id: string | null;
  exam_date: string;
  exam_location_label: string;
  exam_location_address: string;
  exam_location_lat: number | null;
  exam_location_lng: number | null;
  notes: string | null;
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
  billing_sync_status: string;
  billing_synced_at: Date | null;
  billing_synced_by_user_id: string | null;
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
  lesson_topic: string | null;
  internal_notes: string | null;
  counted_units: number;
  counted_category: string | null;
  signature_status: 'unsigned' | 'signed_in_car' | 'confirmed_via_portal';
  student_signature_data: string | null;
  signed_at: Date | null;
  exam_session_id: string | null;
  is_warm_up: boolean;
  billable_exam_fee: boolean;
}

interface MemNotificationJob {
  id: string;
  job_type: string;
  idempotency_key: string;
  instructor_id: string;
  student_id: string;
  lesson_id: string;
  recipient_email: string;
  payload: Record<string, unknown>;
  scheduled_for: string;
  status: string;
  last_error: string | null;
}

interface MemUser {
  id: string;
  school_id: string;
  email: string | null;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code: string | null;
  instructor_id: string | null;
  primary_instructor_id?: string | null;
  default_branch_id?: string | null;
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
  transmission_override: 'manual' | 'automatic' | null;
  student_status: 'active' | 'paused' | 'completed';
  account_status?: 'invited' | 'active' | 'disabled';
  reminder_emails_enabled: boolean;
  reminders_master_enabled: boolean;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  practical_exam_date: string | null;
  practical_exam_has_time: boolean;
  practical_exam_duration_min: number;
  practical_exam_status: 'none' | 'scheduled' | 'passed' | 'failed';
  practical_exam_failed_at: string | null;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const INSTR_ID = '22222222-2222-4222-8222-222222222222';
const STU_B197_ID = '55555555-5555-4555-8555-555555555555';
const STU_B_ID = '66666666-6666-4666-8666-666666666666';
const BRANCH_ID = '77777777-7777-4777-8777-777777777777';
const SPECIAL_TUV_ID = '79999999-9999-4999-8999-999999999999';
const VEH_MANUAL_ID = '88888888-8888-4888-8888-888888888888';
const VEH_AUTO_ID = '89999999-9999-4999-8999-899999999999';

const memDb = {
  users: [] as MemUser[],
  examSessions: [] as MemExamSession[],
  rides: [] as MemRide[],
  notificationJobs: [] as MemNotificationJob[],
  auditEvents: [] as Array<{ eventType: string; details: unknown }>,
  seq: 1,
};

function nextUuid(prefix = '90000000'): string {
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

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Alpha' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.includes("role IN ('school_admin', 'instructor')") && sql.includes('reminders_master_enabled')) {
    const inst = memDb.users.find(
      (u) => u.id === String(params[0]) && u.school_id === String(params[1]) && u.is_active,
    );
    return { rows: inst ? [{ ...inst }] : [], rowCount: inst ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools')) {
    return {
      rows: [
        {
          id: SCHOOL_ID,
          name: 'Fahrschule Alpha',
          address: 'Stadtplatz 1, 94315 Straubing',
          dpa_accepted_at: null,
          dpa_version: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      rowCount: 1,
    };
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

  if (sql.includes('FROM branches')) {
    return {
      rows: [
        {
          id: BRANCH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTR_ID,
          name: 'Filiale Straubing',
          street: 'Stadtplatz 1',
          postal_code: '94315',
          city: 'Straubing',
          lat: 48.881,
          lng: 12.574,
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
          instructor_id: INSTR_ID,
          default_instructor_id: INSTR_ID,
          default_instructor_name: 'Max Fahrlehrer',
          code: 'SR-SW 1',
          label: 'VW Golf Schaltwagen',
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
        {
          id: VEH_AUTO_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTR_ID,
          default_instructor_id: INSTR_ID,
          default_instructor_name: 'Max Fahrlehrer',
          code: 'SR-EV 2',
          label: 'VW ID.3',
          vehicle_type: 'car_automatic',
          transmission: 'automatic',
          compatible_classes: ['B', 'B197', 'B78'],
          home_location: '',
          home_branch_id: BRANCH_ID,
          used_privately: false,
          is_default_for_transmission: false,
          is_active: true,
          color: '#0284c7',
        },
      ],
      rowCount: 2,
    };
  }

  if (sql.includes('FROM special_locations')) {
    return {
      rows: [
        {
          id: SPECIAL_TUV_ID,
          school_id: SCHOOL_ID,
          created_by_user_id: INSTR_ID,
          label: 'TÜV SÜD Straubing',
          location_category: 'exam_center',
          street: 'Chamer Str. 10',
          postal_code: '94315',
          city: 'Straubing',
          latitude: 48.89,
          longitude: 12.58,
          notes: 'Prüfgelände',
          is_active: true,
          created_at: new Date('2026-12-01T10:00:00Z'),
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

  if (sql.includes('FROM instructor_student_favorites')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes('FROM student_invites')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes('FROM student_availabilities')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes('FROM student_saved_locations')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes('FROM student_intensive_periods')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes('FROM vehicle_blocked_periods')) {
    return { rows: [], rowCount: 0 };
  }

  // Historical manual unit query for B197 compliance
  if (sql.includes("transmission = 'manual'") && sql.includes('FROM planned_rides')) {
    const stuIds = (params[1] as string[]) ?? [];
    const examDate = String(params[2]);
    const rows = memDb.rides.filter(
      (r) =>
        r.school_id === String(params[0]) &&
        stuIds.includes(r.student_id) &&
        r.category !== 'practical_exam' &&
        r.transmission === 'manual' &&
        (r.status === 'completed' || (r.status === 'locked' && r.lesson_date <= examDate)),
    );
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  // Conflict check query inside checkRideConflictsTx
  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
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
        instructor_name: 'Max Fahrlehrer',
        student_name: memDb.users.find((u) => u.id === r.student_id)?.full_name ?? 'Schüler',
        vehicle_code: 'SR-SW 1',
        secondary_vehicle_code: null,
      })),
      rowCount: active.length,
    };
  }

  if (sql.startsWith('INSERT INTO exam_sessions')) {
    const id = nextUuid('a0000000');
    const sess: MemExamSession = {
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      vehicle_id: String(params[2]),
      secondary_vehicle_id: (params[3] as string | null) ?? null,
      exam_date: String(params[4]),
      exam_location_label: String(params[5]),
      exam_location_address: String(params[6]),
      exam_location_lat: (params[7] as number | null) ?? null,
      exam_location_lng: (params[8] as number | null) ?? null,
      notes: (params[9] as string | null) ?? null,
      created_at: new Date(),
    };
    memDb.examSessions.push(sess);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO planned_rides')) {
    const id = nextUuid('b0000000');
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
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'locked',
      billing_sync_status: 'pending',
      billing_synced_at: null,
      billing_synced_by_user_id: null,
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: null,
      source: 'manual',
      lesson_topic: (params[23] as string | null) ?? null,
      internal_notes: (params[24] as string | null) ?? null,
      counted_units: 0,
      counted_category: null,
      signature_status: 'unsigned',
      student_signature_data: null,
      signed_at: null,
      exam_session_id: (params[25] as string | null) ?? null,
      is_warm_up: Boolean(params[26]),
      billable_exam_fee: Boolean(params[27]),
    };
    memDb.rides.push(r);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET practical_exam_date = $1::timestamptz')) {
    const stu = memDb.users.find((u) => u.id === String(params[2]) && u.role === 'student');
    if (stu) {
      stu.practical_exam_date = String(params[0]);
      stu.practical_exam_has_time = true;
      stu.practical_exam_duration_min = Number(params[1]);
      stu.practical_exam_status = 'scheduled';
      stu.practical_exam_failed_at = null;
    }
    return { rows: [], rowCount: stu ? 1 : 0 };
  }

  if (sql.startsWith("INSERT INTO notification_jobs ( job_type, idempotency_key")) {
    memDb.notificationJobs.push({
      id: nextUuid('c0000000'),
      job_type: 'practical_exam_reminder',
      idempotency_key: String(params[0]),
      instructor_id: String(params[1]),
      student_id: String(params[2]),
      lesson_id: String(params[3]),
      recipient_email: String(params[4]),
      payload: JSON.parse(String(params[5])),
      scheduled_for: String(params[6]),
      status: 'pending',
      last_error: null,
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE notification_jobs SET status = \'cancelled\'')) {
    const reason = String(params[1] ?? '');
    if (sql.includes('WHERE lesson_id = ANY($1::uuid[])')) {
      const ids = (params[0] as string[]) ?? [];
      memDb.notificationJobs.forEach((j) => {
        if (ids.includes(j.lesson_id) && j.status === 'pending') {
          j.status = 'cancelled';
          j.last_error = reason;
        }
      });
    } else if (sql.includes('WHERE lesson_id = $1')) {
      memDb.notificationJobs.forEach((j) => {
        if (j.lesson_id === String(params[0]) && j.status === 'pending') {
          j.status = 'cancelled';
          j.last_error = reason;
        }
      });
    } else if (sql.includes('WHERE student_id = $1')) {
      memDb.notificationJobs.forEach((j) => {
        if (j.student_id === String(params[0]) && j.status === 'pending') {
          j.status = 'cancelled';
          j.last_error = reason;
        }
      });
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM exam_sessions es')) {
    const schoolId = String(params[0]);
    const sessionId = params[1] ? String(params[1]) : null;
    const examDate = params[2] ? String(params[2]) : null;
    const fromDate = params[3] ? String(params[3]) : null;
    const toDate = params[4] ? String(params[4]) : null;
    const instId = params[5] ? String(params[5]) : null;
    const list = memDb.examSessions
      .filter((s) => s.school_id === schoolId)
      .filter((s) => !sessionId || s.id === sessionId)
      .filter((s) => !examDate || s.exam_date === examDate)
      .filter((s) => !fromDate || s.exam_date >= fromDate)
      .filter((s) => !toDate || s.exam_date <= toDate)
      .filter((s) => !instId || s.instructor_id === instId)
      .map((s) => ({
        ...s,
        instructor_name: 'Max Fahrlehrer',
        vehicle_code: s.vehicle_id === VEH_AUTO_ID ? 'SR-EV 2' : 'SR-SW 1',
        vehicle_label: s.vehicle_id === VEH_AUTO_ID ? 'VW ID.3' : 'VW Golf Schaltwagen',
        vehicle_type: s.vehicle_id === VEH_AUTO_ID ? 'car_automatic' : 'car_manual',
        vehicle_transmission: s.vehicle_id === VEH_AUTO_ID ? 'automatic' : 'manual',
        secondary_vehicle_code: null,
        secondary_vehicle_label: null,
        secondary_vehicle_type: null,
      }));
    return { rows: list, rowCount: list.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.exam_session_id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const list = memDb.rides
      .filter((r) => r.exam_session_id && ids.includes(r.exam_session_id))
      .map((r) => {
        const stu = memDb.users.find((u) => u.id === r.student_id);
        return {
          ...r,
          student_name: stu?.full_name ?? 'Schüler',
          license_class: stu?.license_class ?? 'B',
          practical_exam_status: stu?.practical_exam_status ?? 'none',
          practical_exam_failed_at: stu?.practical_exam_failed_at ?? null,
        };
      });
    return { rows: list, rowCount: list.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE (pr.school_id = $1')) {
    if (sql.includes("pr.status IN ('completed', 'cancelled_billable')")) {
      const list = memDb.rides
        .filter((r) => r.school_id === String(params[0]))
        .filter((r) => r.status === 'completed' || r.status === 'cancelled_billable')
        .filter((r) => r.category !== 'practical_exam' || r.billable_exam_fee)
        .map((r) => {
          const stu = memDb.users.find((u) => u.id === r.student_id);
          return {
            ...r,
            instructor_name: 'Max Fahrlehrer',
            student_name: stu?.full_name ?? 'Schüler',
            student_short_code: stu?.short_code ?? null,
            license_class: stu?.license_class ?? 'B',
            student_lesson_duration_min: stu?.lesson_duration_min ?? 45,
            student_default_branch_id: stu?.default_branch_id ?? BRANCH_ID,
            branch_name: 'Filiale Straubing',
            vehicle_code: 'SR-SW 1',
            vehicle_label: 'VW Golf Schaltwagen',
            vehicle_type: 'car_manual',
            secondary_vehicle_code: null,
            secondary_vehicle_label: null,
            secondary_vehicle_type: null,
            billing_synced_by_name: null,
            default_unit_duration: 45,
          };
        });
      return { rows: list, rowCount: list.length };
    }
    const list = memDb.rides
      .filter((r) => r.school_id === String(params[0]))
      .map((r) => ({ ...r, instructor_name: 'Max Fahrlehrer', created_by_user_name: 'Max Fahrlehrer' }));
    return { rows: list, rowCount: list.length };
  }

  if (sql.startsWith('SELECT id, instructor_id FROM exam_sessions WHERE id = $1 AND school_id = $2')) {
    const sess = memDb.examSessions.find(
      (s) => s.id === String(params[0]) && s.school_id === String(params[1]),
    );
    return { rows: sess ? [sess] : [], rowCount: sess ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, status, category, signature_status FROM planned_rides WHERE exam_session_id = $1')) {
    const list = memDb.rides.filter(
      (r) => r.exam_session_id === String(params[0]) && r.school_id === String(params[1]),
    );
    return { rows: list, rowCount: list.length };
  }

  if (sql.startsWith('DELETE FROM planned_rides WHERE id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const before = memDb.rides.length;
    memDb.rides = memDb.rides.filter((r) => !ids.includes(r.id));
    return { rows: [], rowCount: before - memDb.rides.length };
  }

  if (sql.startsWith('DELETE FROM exam_sessions WHERE id = $1')) {
    memDb.examSessions = memDb.examSessions.filter((s) => s.id !== String(params[0]));
    return { rows: [], rowCount: 1 };
  }

  // Record exam result lookup
  if (sql.includes('FROM planned_rides pr JOIN users stu ON stu.id = pr.student_id WHERE pr.id = $1')) {
    const r = memDb.rides.find(
      (x) =>
        x.id === String(params[0]) &&
        x.school_id === String(params[1]) &&
        (!params[2] || x.exam_session_id === String(params[2])),
    );
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id);
    return {
      rows: [{ ...r, student_name: stu?.full_name ?? 'Schüler', lesson_duration_min: 45 }],
      rowCount: 1,
    };
  }

  if (sql.startsWith("UPDATE planned_rides SET status = 'completed', internal_notes = $2")) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (r) {
      r.status = 'completed';
      r.internal_notes = String(params[1]);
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

  if (sql.startsWith("UPDATE users SET practical_exam_status = 'passed'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (u) {
      u.practical_exam_status = 'passed';
      u.practical_exam_failed_at = null;
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE users SET practical_exam_status = 'failed'")) {
    const u = memDb.users.find((x) => x.id === String(params[1]));
    if (u) {
      u.practical_exam_status = 'failed';
      u.practical_exam_failed_at = String(params[0]);
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  // Future rides check after passing exam
  if (sql.includes('FROM planned_rides WHERE student_id = $1 AND school_id = $2 AND id <> $3')) {
    const stuId = String(params[0]);
    const schoolId = String(params[1]);
    const rideId = String(params[2]);
    const examDate = String(params[3]);
    const examStart = String(params[4]);
    const future = memDb.rides.filter(
      (r) =>
        r.student_id === stuId &&
        r.school_id === schoolId &&
        r.id !== rideId &&
        (r.lesson_date > examDate || (r.lesson_date === examDate && r.start_time > examStart)) &&
        !['completed', 'cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show'].includes(
          r.status,
        ),
    );
    return { rows: future.map((f) => ({ ...f })), rowCount: future.length };
  }

  if (sql.includes("role IN ('school_admin', 'instructor')") && sql.includes('is_active = TRUE')) {
    const list = memDb.users.filter((u) => u.role === 'instructor' || u.role === 'school_admin');
    return { rows: list.map((u) => ({ id: u.id, full_name: u.full_name })), rowCount: list.length };
  }

  if (sql.includes("FROM users WHERE (school_id = $1 OR instructor_id = $1) AND role = 'student'")) {
    const list = memDb.users.filter((u) => u.school_id === String(params[0]) && u.role === 'student');
    return {
      rows: list.map((u) => ({ id: u.id, full_name: u.full_name, license_class: u.license_class })),
      rowCount: list.length,
    };
  }

  throw new Error(`Unexpected SQL in examSessions.test: ${sql}`);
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
  getDefaultExamDurationMin,
  evaluateExamVehicleCompliance,
  computeExamBlockSchedule,
} = await import('../services/examSessions.js');
const { generateLocalHeuristicPlan } = await import('../services/localOptimizer.js');
const { buildSchedulingPrompts } = await import('../services/promptBuilder.js');

function resetDb() {
  memDb.seq = 1;
  memDb.examSessions = [];
  memDb.rides = [];
  memDb.notificationJobs = [];
  memDb.auditEvents = [];
  memDb.users = [
    {
      id: INSTR_ID,
      school_id: SCHOOL_ID,
      email: 'max@fahrschule.de',
      role: 'instructor',
      full_name: 'Max Fahrlehrer',
      short_code: null,
      instructor_id: null,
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
      b197_switch_at_lesson: 5,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: '',
      home_postal_code: '',
      home_city: '',
      home_lat: null,
      home_lng: null,
      practical_exam_date: null,
      practical_exam_has_time: false,
      practical_exam_duration_min: 55,
      practical_exam_status: 'none',
      practical_exam_failed_at: null,
    },
    {
      id: STU_B197_ID,
      school_id: SCHOOL_ID,
      email: 'anna@schueler.de',
      role: 'student',
      full_name: 'Anna Prüfling',
      short_code: 'AP-1',
      instructor_id: INSTR_ID,
      primary_instructor_id: INSTR_ID,
      default_branch_id: BRANCH_ID,
      license_class: 'B197',
      lesson_duration_min: 45,
      desired_lessons_per_week: 2,
      completed_lessons_count: 14,
      completed_regular_units: 14,
      completed_overland_units: 5,
      completed_highway_units: 4,
      completed_night_units: 3,
      completed_special_units: 0,
      estimated_remaining_regular_units: 2,
      b197_switch_at_lesson: 5,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Donaustr. 5',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.882,
      home_lng: 12.571,
      practical_exam_date: null,
      practical_exam_has_time: false,
      practical_exam_duration_min: 55,
      practical_exam_status: 'none',
      practical_exam_failed_at: null,
    },
    {
      id: STU_B_ID,
      school_id: SCHOOL_ID,
      email: 'lukas@schueler.de',
      role: 'student',
      full_name: 'Lukas Schalter',
      short_code: 'LS-2',
      instructor_id: INSTR_ID,
      primary_instructor_id: INSTR_ID,
      default_branch_id: BRANCH_ID,
      license_class: 'B',
      lesson_duration_min: 45,
      desired_lessons_per_week: 2,
      completed_lessons_count: 16,
      completed_regular_units: 16,
      completed_overland_units: 5,
      completed_highway_units: 4,
      completed_night_units: 3,
      completed_special_units: 0,
      estimated_remaining_regular_units: 2,
      b197_switch_at_lesson: 5,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      student_status: 'active',
      account_status: 'active',
      reminder_emails_enabled: true,
      reminders_master_enabled: true,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      home_street: 'Ringstr. 12',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.885,
      home_lng: 12.568,
      practical_exam_date: null,
      practical_exam_has_time: false,
      practical_exam_duration_min: 55,
      practical_exam_status: 'none',
      practical_exam_failed_at: null,
    },
  ];
}

describe('TÜV/DEKRA Exam Sessions & Warm-Up Rides (v2.8.0)', () => {
  beforeEach(() => {
    resetDb();
  });

  it('computes class-based durations, B78/B197/14-day warnings, and conflict-free back-to-back warm-up chaining', () => {
    expect(getDefaultExamDurationMin('B197')).toBe(55);
    expect(getDefaultExamDurationMin('A')).toBe(70);
    expect(getDefaultExamDurationMin('AM')).toBe(30);

    const schedule = computeExamBlockSchedule([
      {
        studentId: 's1',
        studentName: 'Anna',
        examStartTime: '08:30',
        examEndTime: '09:25',
        includeWarmUp: true,
        warmUpDurationMin: 45,
        warmUpBufferMin: 10,
      },
      {
        studentId: 's2',
        studentName: 'Lukas',
        examStartTime: '09:30',
        examEndTime: '10:25',
        includeWarmUp: true,
        warmUpDurationMin: 45,
        warmUpBufferMin: 10,
      },
    ]);
    expect(schedule.hasExamOverlap).toBe(false);
    expect(schedule.hasWarmUpConflict).toBe(false);
    expect(schedule.items[0].warmUpStartTime).toBe('07:35');
    expect(schedule.items[1].warmUpStartTime).toBe('06:40');
    expect(schedule.items[1].wasRescheduled).toBe(true);

    const warnings = evaluateExamVehicleCompliance({
      candidates: [
        {
          student: {
            id: 's1',
            fullName: 'Anna',
            licenseClass: 'B197',
            practicalExamStatus: 'none',
            practicalExamFailedAt: null,
            completedRegularUnits: 12,
          },
          includeWarmUp: false,
          existingManualUnitsCompletedAndPlanned: 9,
        },
        {
          student: {
            id: 's2',
            fullName: 'Lukas',
            licenseClass: 'B',
            practicalExamStatus: 'failed',
            practicalExamFailedAt: '2026-12-01',
            completedRegularUnits: 15,
          },
          includeWarmUp: false,
        },
      ],
      vehicle: {
        id: VEH_AUTO_ID,
        code: 'SR-EV 2',
        label: 'VW ID.3',
        vehicleType: 'car_automatic',
        transmission: 'automatic',
      },
      examDate: '2026-12-10',
    });

    expect(warnings.map((w) => w.code)).toEqual([
      'B197_MANUAL_UNITS_INSUFFICIENT',
      'B_ON_AUTOMATIC',
      'RETAKE_COOLDOWN_VIOLATION',
    ]);
  });

  it('creates an atomic exam session block with warm-ups, reminders, billing fee, and conflict checks', async () => {
    const app = await createApp();
    const token = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'max@fahrschule.de' });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/exam-sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        vehicleId: VEH_MANUAL_ID,
        examDate: '2026-12-18',
        examLocationSpecialId: SPECIAL_TUV_ID,
        examLocationLabel: 'TÜV SÜD Straubing',
        examLocationAddress: 'Chamer Str. 10, 94315 Straubing',
        sendExamReminders: true,
        slots: [
          {
            studentId: STU_B197_ID,
            examStartTime: '08:30',
            includeWarmUp: true,
            warmUpDurationMin: 45,
            billableExamFee: true,
          },
          {
            studentId: STU_B_ID,
            examStartTime: '09:30',
            includeWarmUp: true,
            warmUpDurationMin: 45,
            billableExamFee: true,
          },
        ],
      },
    });

    expect(createRes.statusCode).toBe(201);
    const body = createRes.json();
    expect(body.session.slots).toHaveLength(2);
    expect(body.rides).toHaveLength(4);
    expect(body.remindersQueued).toBe(2);
    expect(body.warnings.some((w: { code: string }) => w.code === 'B197_MANUAL_UNITS_INSUFFICIENT')).toBe(
      true,
    );

    const warmUpRides = memDb.rides.filter((r) => r.is_warm_up);
    const examRides = memDb.rides.filter((r) => r.category === 'practical_exam');
    expect(warmUpRides).toHaveLength(2);
    expect(examRides).toHaveLength(2);
    expect(warmUpRides[0].lesson_topic).toBe('Aufwärmfahrt vor praktischer Prüfung');
    expect(examRides[0].billable_exam_fee).toBe(true);
    expect(memDb.users.find((u) => u.id === STU_B197_ID)?.practical_exam_status).toBe('scheduled');
    expect(memDb.notificationJobs).toHaveLength(2);

    // Overlapping second session on same date & vehicle triggers 409 conflict
    const conflictRes = await app.inject({
      method: 'POST',
      url: '/api/exam-sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        vehicleId: VEH_MANUAL_ID,
        examDate: '2026-12-18',
        examLocationLabel: 'DEKRA Straubing',
        examLocationAddress: 'Ittlinger Str. 1, 94315 Straubing',
        slots: [
          {
            studentId: STU_B_ID,
            examStartTime: '08:45',
            includeWarmUp: false,
          },
        ],
      },
    });
    expect(conflictRes.statusCode).toBe(409);

    // Record passed for candidate 1 while a future ride exists -> warns and keeps exam counted_units=0
    memDb.rides.push({
      id: nextUuid('b1111111'),
      school_id: SCHOOL_ID,
      instructor_id: INSTR_ID,
      created_by_user_id: INSTR_ID,
      student_id: STU_B197_ID,
      branch_id: BRANCH_ID,
      vehicle_id: VEH_MANUAL_ID,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_date: '2026-12-22',
      start_time: '10:00',
      end_time: '10:45',
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort Anna',
      pickup_address: 'Donaustr. 5, 94315 Straubing',
      pickup_lat: 48.882,
      pickup_lng: 12.571,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort Anna',
      dropoff_address: 'Donaustr. 5, 94315 Straubing',
      dropoff_lat: 48.882,
      dropoff_lng: 12.571,
      estimated_deadhead_min: 0,
      estimated_deadhead_km: 0,
      status: 'confirmed',
      billing_sync_status: 'pending',
      billing_synced_at: null,
      billing_synced_by_user_id: null,
      cancellation_reason: null,
      cancelled_at: null,
      ai_note: null,
      source: 'manual',
      lesson_topic: null,
      internal_notes: null,
      counted_units: 0,
      counted_category: null,
      signature_status: 'unsigned',
      student_signature_data: null,
      signed_at: null,
      exam_session_id: null,
      is_warm_up: false,
      billable_exam_fee: false,
    });

    const passRes = await app.inject({
      method: 'POST',
      url: `/api/exam-sessions/${body.session.id}/slots/${examRides[0].id}/result`,
      headers: { authorization: `Bearer ${token}` },
      payload: { outcome: 'passed' },
    });
    expect(passRes.statusCode).toBe(200);
    const passBody = passRes.json();
    expect(passBody.outcome).toBe('passed');
    expect(passBody.futureRidesWarning).toHaveLength(1);
    expect(memDb.users.find((u) => u.id === STU_B197_ID)?.practical_exam_status).toBe('passed');
    expect(examRides[0].counted_units).toBe(0);

    // Completed exam with billable_exam_fee=true shows up in /api/billing-sync with unitsCount=1
    const billRes = await app.inject({
      method: 'GET',
      url: '/api/billing-sync?status=all',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(billRes.statusCode).toBe(200);
    const billGroup = billRes.json().groups.find((g: { studentId: string }) => g.studentId === STU_B197_ID);
    expect(billGroup.breakdown.practicalExam.count).toBe(1);
    expect(billGroup.breakdown.practicalExam.units).toBe(1);

    // Record failed for candidate 2 -> sets 14-day cooldown
    const failRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${examRides[1].id}/exam-result`,
      headers: { authorization: `Bearer ${token}` },
      payload: { outcome: 'failed' },
    });
    expect(failRes.statusCode).toBe(200);
    const failBody = failRes.json();
    expect(failBody.outcome).toBe('failed');
    expect(failBody.cooldownDays).toBe(14);
    expect(failBody.retakeEarliestDateIso).toBe('2027-01-01');
    expect(memDb.users.find((u) => u.id === STU_B_ID)?.practical_exam_failed_at).toBe('2026-12-18');

    // Signature lock prevents deleting exam session when a linked ride is signed
    warmUpRides[0].signature_status = 'signed_in_car';
    const lockedDel = await app.inject({
      method: 'DELETE',
      url: `/api/exam-sessions/${body.session.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(lockedDel.statusCode).toBe(409);

    warmUpRides[0].signature_status = 'unsigned';
    const okDel = await app.inject({
      method: 'DELETE',
      url: `/api/exam-sessions/${body.session.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(okDel.statusCode).toBe(200);
    expect(memDb.examSessions).toHaveLength(0);
  });

  it('excludes passed students from AI planning and exposes exam meeting_point anchor nodes in prompt', () => {
    const passedStudent = {
      id: STU_B197_ID,
      instructorId: INSTR_ID,
      email: 'anna@schueler.de',
      hasLogin: true,
      fullName: 'Anna Bestanden',
      shortCode: 'AB',
      phone: null,
      homeStreet: 'Donaustr. 5',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.882,
      homeLng: 12.571,
      defaultBranchId: BRANCH_ID,
      licenseClass: 'B197' as const,
      completedLessonsCount: 14,
      completedRegularUnits: 14,
      completedOverlandUnits: 5,
      completedHighwayUnits: 4,
      completedNightUnits: 3,
      completedSpecialUnits: 0,
      b197SwitchAtLesson: 5,
      vehicleOverrideId: null,
      secondaryVehicleOverrideId: null,
      transmissionOverride: null,
      desiredLessonsPerWeek: 2,
      lessonDurationMin: 45,
      studentStatus: 'active' as const,
      notes: null,
      isActive: true,
      availabilities: [{ id: 'av1', studentId: STU_B197_ID, dayOfWeek: 5, specificDate: null, startTime: '08:00', endTime: '18:00', pickupOverrideAddress: null, isExclusion: false, note: null }],
      nextLessonVehicle: {
        transmission: 'manual' as const,
        vehicleId: VEH_MANUAL_ID,
        vehicleCode: 'SR-SW 1',
        vehicleLabel: 'VW Golf',
        reason: 'B197',
        source: 'class_rule' as const,
      },
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
      practicalExamStatus: 'passed' as const,
    };

    const branch = {
      id: BRANCH_ID,
      instructorId: INSTR_ID,
      name: 'Filiale',
      street: 'Stadtplatz 1',
      postalCode: '94315',
      city: 'Straubing',
      lat: 48.881,
      lng: 12.574,
      color: '#0f766e',
      isDefaultStart: true,
      isDefaultEnd: true,
      isActive: true,
    };

    const vehicle = {
      id: VEH_MANUAL_ID,
      instructorId: INSTR_ID,
      code: 'SR-SW 1',
      label: 'VW Golf',
      vehicleType: 'car_manual' as const,
      transmission: 'manual' as const,
      compatibleClasses: ['B' as const, 'B197' as const],
      homeLocation: '',
      homeBranchId: BRANCH_ID,
      usedPrivately: false,
      isDefaultForTransmission: true,
      isActive: true,
      color: '#0f766e',
    };

    const workRules = {
      instructorId: INSTR_ID,
      activeDays: [1, 2, 3, 4, 5],
      startTime: '08:00',
      endTime: '18:00',
      bufferMinutes: 10,
      vehicleSwitchBufferMinutes: 15,
      defaultLessonDurationMin: 45,
      federalState: 'BY' as const,
      b197ManualFromLesson: 5,
      b197ManualLessonCount: 10,
      routingSettings: {
        enableExternalRouting: false,
        osrmBaseUrl: '',
        geocodingMode: 'address' as const,
      },
    };

    const lockedExamAnchor = {
      id: 'ex-anchor-1',
      instructorId: INSTR_ID,
      studentId: STU_B197_ID,
      branchId: BRANCH_ID,
      vehicleId: VEH_MANUAL_ID,
      secondaryVehicleId: null,
      transmission: 'manual' as const,
      vehicleCode: 'SR-SW 1',
      vehicleLabel: 'VW Golf',
      category: 'practical_exam' as const,
      date: '2026-12-18',
      startTime: '08:30',
      endTime: '09:25',
      durationMin: 55,
      pickupType: 'meeting_point' as const,
      pickupLabel: 'TÜV SÜD Straubing',
      pickupAddress: 'Chamer Str. 10, 94315 Straubing',
      pickupLat: 48.89,
      pickupLng: 12.58,
      dropoffType: 'meeting_point' as const,
      dropoffLabel: 'TÜV SÜD Straubing',
      dropoffAddress: 'Chamer Str. 10, 94315 Straubing',
      dropoffLat: 48.89,
      dropoffLng: 12.58,
      estimatedDeadheadMin: 0,
      estimatedDeadheadKm: 0,
      status: 'locked' as const,
      aiNote: null,
      source: 'manual' as const,
      examSessionId: 'sess-1',
      isWarmUp: false,
      billableExamFee: true,
    };

    const promptRes = buildSchedulingPrompts({
      rangeStart: '2026-12-18',
      rangeEnd: '2026-12-18',
      students: [passedStudent],
      branches: [branch],
      vehicles: [vehicle],
      workRules,
      blockedPeriods: [],
      lockedLessons: [lockedExamAnchor],
    });
    expect(promptRes.userPrompt).toContain('"is_exam_block": true');
    expect(promptRes.session.customLocations.length).toBeGreaterThanOrEqual(1);

    const plan = generateLocalHeuristicPlan({
      rangeStart: '2026-12-18',
      rangeEnd: '2026-12-18',
      students: [passedStudent],
      branches: [branch],
      vehicles: [vehicle],
      workRules,
      blockedPeriods: [],
      lockedLessons: [lockedExamAnchor],
      session: promptRes.session,
    });
    expect(plan.lessons).toHaveLength(0);
  });
});
