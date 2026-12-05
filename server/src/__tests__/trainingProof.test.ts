import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-training-proof-test!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-training-proof-test!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemSchool {
  id: string;
  name: string;
  address: string;
  avg_unit_revenue_eur: number | null;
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

const SCHOOL_A_ID = 'aaaa1111-1111-4111-8111-111111111111';
const SCHOOL_B_ID = 'bbbb2222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_A_ID = '22222222-2222-4222-8222-222222222222';
const INSTR_B_ID = '33333333-3333-4333-8333-333333333333';
const STU_A_ID = '55555555-5555-4555-8555-555555555555';
const STU_B_OTHER_ID = '66666666-6666-4666-8666-666666666666';
const BRANCH_1_ID = '77777777-7777-4777-8777-777777777777';
const VEH_MANUAL_ID = '88888888-8888-4888-8888-888888888888';
const VEH_AUTO_ID = '89999999-9999-4999-8999-899999999999';

const RIDE_CONFIRMED_ID = '91111111-1111-4111-8111-111111111111';
const RIDE_COMPLETED_UNSIGNED_ID = '92222222-2222-4222-8222-922222222222';
const RIDE_MANUAL_COMPLETED_SIGNED_ID = '93333333-3333-4333-8333-933333333333';
const RIDE_CANCELLED_ID = '94444444-4444-4444-8444-944444444444';

const VALID_SVG_SIG = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 150"><path d="M12 75 Q60 30 120 75"/></svg>',
  'utf8',
).toString('base64')}`;

const VALID_PNG_SIG = `data:image/png;base64,${Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(40, 0x01),
]).toString('base64')}`;

const memDb = {
  schools: new Map<string, MemSchool>(),
  users: [] as MemUser[],
  rides: [] as MemRide[],
  auditEvents: [] as Array<{ eventType: string; details: unknown }>,
};

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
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
    const s = u ? memDb.schools.get(u.school_id) : undefined;
    return {
      rows: u ? [{ ...u, school_name: s?.name ?? 'Fahrschule Alpha' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools WHERE id = $1')) {
    const s = memDb.schools.get(String(params[0]));
    return {
      rows: s
        ? [
            {
              id: s.id,
              name: s.name,
              address: s.address,
              dpa_accepted_at: null,
              dpa_version: null,
              created_at: '2026-01-01T00:00:00.000Z',
            },
          ]
        : [],
      rowCount: s ? 1 : 0,
    };
  }

  if (sql === 'SELECT avg_unit_revenue_eur FROM driving_schools WHERE id = $1') {
    const s = memDb.schools.get(String(params[0]));
    return { rows: s ? [{ avg_unit_revenue_eur: s.avg_unit_revenue_eur }] : [], rowCount: s ? 1 : 0 };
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
          id: BRANCH_1_ID,
          school_id: SCHOOL_A_ID,
          instructor_id: INSTR_A_ID,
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
          school_id: SCHOOL_A_ID,
          instructor_id: INSTR_A_ID,
          default_instructor_id: INSTR_A_ID,
          default_instructor_name: 'Max Fahrlehrer',
          code: 'M-SW 1',
          label: 'VW Golf Schalt',
          vehicle_type: 'car_manual',
          transmission: 'manual',
          compatible_classes: ['B', 'B197'],
          home_location: '',
          home_branch_id: BRANCH_1_ID,
          used_privately: false,
          is_default_for_transmission: true,
          is_active: true,
          color: '#0f766e',
        },
        {
          id: VEH_AUTO_ID,
          school_id: SCHOOL_A_ID,
          instructor_id: INSTR_A_ID,
          default_instructor_id: INSTR_A_ID,
          default_instructor_name: 'Max Fahrlehrer',
          code: 'M-EV 2',
          label: 'VW ID.3',
          vehicle_type: 'car_automatic',
          transmission: 'automatic',
          compatible_classes: ['B', 'B197'],
          home_location: '',
          home_branch_id: BRANCH_1_ID,
          used_privately: false,
          is_default_for_transmission: false,
          is_active: true,
          color: '#0284c7',
        },
      ],
      rowCount: 2,
    };
  }

  // Training proof student lookup & anonymization existence check
  if (
    sql.includes('FROM users u') &&
    sql.includes("u.role = 'student'") &&
    sql.includes('(u.school_id = $2 OR u.instructor_id = $2)')
  ) {
    const stu = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        (u.school_id === String(params[1]) || u.instructor_id === String(params[1])) &&
        u.role === 'student',
    );
    if (!stu) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === (stu.primary_instructor_id ?? stu.instructor_id));
    return {
      rows: [
        {
          ...stu,
          primary_instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
          default_branch_name: 'Hauptfiliale',
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.includes('FROM users') &&
    sql.includes("role = 'student'") &&
    sql.includes('(school_id = $2 OR instructor_id = $2)')
  ) {
    const stu = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        (u.school_id === String(params[1]) || u.instructor_id === String(params[1])) &&
        u.role === 'student',
    );
    return { rows: stu ? [{ ...stu }] : [], rowCount: stu ? 1 : 0 };
  }

  if (sql.includes('WHERE (u.school_id = $1') && sql.includes("u.role = 'student'")) {
    const list = memDb.users
      .filter((u) => u.school_id === String(params[0]) && u.role === 'student')
      .map((u) => ({ ...u, is_favorite: true }));
    return { rows: list, rowCount: list.length };
  }

  if (sql.includes('FROM users u') && sql.includes("WHERE u.id = $1 AND u.role = 'student'")) {
    const stu = memDb.users.find((u) => u.id === String(params[0]) && u.role === 'student');
    if (!stu) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === (stu.primary_instructor_id ?? stu.instructor_id));
    return {
      rows: [
        {
          ...stu,
          instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE users SET full_name = $1, short_code = $2')) {
    const stu = memDb.users.find((u) => u.id === String(params[2]) && u.role === 'student');
    if (stu) {
      stu.full_name = String(params[0]);
      stu.short_code = String(params[1]);
      stu.email = null;
      stu.is_active = false;
    }
    return { rows: [], rowCount: stu ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET completed_regular_units = GREATEST(0, completed_regular_units + $1)')) {
    const delta = Number(params[0]);
    const u = memDb.users.find((x) => x.id === String(params[1]) && x.role === 'student');
    if (u) {
      u.completed_regular_units = Math.max(0, u.completed_regular_units + delta);
      u.completed_lessons_count = u.completed_regular_units;
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET completed_overland_units = GREATEST(0, completed_overland_units + $1)')) {
    const delta = Number(params[0]);
    const u = memDb.users.find((x) => x.id === String(params[1]) && x.role === 'student');
    if (u) {
      u.completed_overland_units = Math.max(0, u.completed_overland_units + delta);
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  // POST /api/rides/:id/sign-in-car lock SELECT
  if (sql.includes('FROM planned_rides pr') && sql.includes('FOR UPDATE OF pr')) {
    const rideId = String(params[0]);
    const schoolId = String(params[1]);
    const r = memDb.rides.find((x) => x.id === rideId && x.school_id === schoolId);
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

  // PUT / DELETE / PATCH status SELECT ... FOR UPDATE on planned_rides
  if (sql.includes('FROM planned_rides') && sql.includes('FOR UPDATE')) {
    const rideId = String(params[0]);
    if (params.length === 2) {
      const schoolId = String(params[1]);
      const r = memDb.rides.find((x) => x.id === rideId && x.school_id === schoolId);
      return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
    }
    const instId = String(params[1]);
    const schoolId = String(params[2]);
    const r = memDb.rides.find(
      (x) => x.id === rideId && x.instructor_id === instId && x.school_id === schoolId,
    );
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  // POST /api/rides/:id/sign-in-car UPDATE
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

  // POST /api/rides/:id/reset-signature UPDATE
  if (sql.startsWith("UPDATE planned_rides SET signature_status = 'unsigned'")) {
    const rideId = String(params[0]);
    const r = memDb.rides.find((x) => x.id === rideId);
    if (r) {
      r.signature_status = 'unsigned';
      r.student_signature_data = null;
      r.signed_at = null;
      r.signed_by_ip_hash = null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // POST /api/student/lessons/:id/confirm-proof SELECT & UPDATE
  if (sql.startsWith("SELECT id, status, COALESCE(signature_status, 'unsigned') AS signature_status FROM planned_rides WHERE id = $1 AND student_id = $2")) {
    const r = memDb.rides.find((x) => x.id === String(params[0]) && x.student_id === String(params[1]));
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE planned_rides SET signature_status = 'confirmed_via_portal'")) {
    const sigData = (params[0] as string | null) ?? null;
    const ipHash = (params[1] as string | null) ?? null;
    const rideId = String(params[2]);
    const stuId = String(params[3]);
    const r = memDb.rides.find((x) => x.id === rideId && x.student_id === stuId);
    if (r) {
      r.signature_status = 'confirmed_via_portal';
      r.student_signature_data = sigData;
      r.signed_at = new Date();
      r.signed_by_ip_hash = ipHash;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // PATCH /api/rides/:id details UPDATE + fallback sig check
  if (sql.startsWith('UPDATE planned_rides SET lesson_topic = CASE WHEN $1::boolean THEN $2')) {
    const hasTopic = Boolean(params[0]);
    const cleanTopic = (params[1] as string | null) ?? null;
    const hasNotes = Boolean(params[2]);
    const cleanNotes = (params[3] as string | null) ?? null;
    const rideId = String(params[4]);
    const scopeId = String(params[5]);
    const hit = memDb.rides.find(
      (r) =>
        r.id === rideId &&
        (r.school_id === scopeId || r.instructor_id === scopeId) &&
        (!hasTopic || r.signature_status === 'unsigned'),
    );
    if (!hit) return { rows: [], rowCount: 0 };
    if (hasTopic) hit.lesson_topic = cleanTopic;
    if (hasNotes) hit.internal_notes = cleanNotes;
    return { rows: [{ id: hit.id }], rowCount: 1 };
  }

  if (sql.startsWith("SELECT COALESCE(signature_status, 'unsigned') AS signature_status FROM planned_rides WHERE id = $1")) {
    const rideId = String(params[0]);
    const scopeId = String(params[1]);
    const hit = memDb.rides.find(
      (r) => r.id === rideId && (r.school_id === scopeId || r.instructor_id === scopeId),
    );
    return { rows: hit ? [{ signature_status: hit.signature_status }] : [], rowCount: hit ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET counted_units = $1, counted_category = $2')) {
    const r = memDb.rides.find((x) => x.id === String(params[2]));
    if (r) {
      r.counted_units = Number(params[0]);
      r.counted_category = (params[1] as string | null) ?? null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET pickup_label =')) {
    const stuId = String(params[0]);
    const schoolId = String(params[1]);
    for (const r of memDb.rides) {
      if (r.student_id === stuId && r.school_id === schoolId) {
        r.signature_status = 'unsigned';
        r.student_signature_data = null;
        r.signed_at = null;
        r.signed_by_ip_hash = null;
      }
    }
    return { rows: [], rowCount: 1 };
  }

  // Training proof rides query
  if (sql.includes('FROM planned_rides pr') && sql.includes("AND pr.status = 'completed'")) {
    const stuId = String(params[0]);
    const schoolId = String(params[1]);
    const rows = memDb.rides
      .filter((r) => r.student_id === stuId && r.school_id === schoolId && r.status === 'completed')
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        return {
          ...r,
          vehicle_code: r.vehicle_id === VEH_MANUAL_ID ? 'M-SW 1' : 'M-EV 2',
          vehicle_label: r.vehicle_id === VEH_MANUAL_ID ? 'VW Golf Schalt' : 'VW ID.3',
          secondary_vehicle_code: null,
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
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        return {
          ...r,
          vehicle_code: r.vehicle_id === VEH_MANUAL_ID ? 'M-SW 1' : 'M-EV 2',
          vehicle_label: r.vehicle_id === VEH_MANUAL_ID ? 'VW Golf Schalt' : 'VW ID.3',
          vehicle_type: r.vehicle_id === VEH_MANUAL_ID ? 'car_manual' : 'car_automatic',
          secondary_vehicle_code: null,
          secondary_vehicle_type: null,
          branch_name: 'Hauptfiliale',
          instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
          created_by_user_name: inst?.full_name ?? null,
        };
      });
    return { rows: list, rowCount: list.length };
  }

  if (
    sql.startsWith('SELECT * FROM blocked_periods') ||
    sql.startsWith('SELECT * FROM student_availabilities') ||
    sql.startsWith('SELECT student_id FROM instructor_student_favorites') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.startsWith('SELECT DISTINCT ON (student_id)') ||
    sql.includes('FROM legal_documents') ||
    sql.includes('FROM user_consents') ||
    sql.includes('FROM system_settings') ||
    sql.includes('FROM student_saved_locations') ||
    sql.includes('FROM student_intensive_periods') ||
    sql.startsWith('DELETE FROM student_saved_locations') ||
    (sql.includes('FROM planned_rides r') && sql.includes('i.reminders_master_enabled')) ||
    sql.startsWith('UPDATE notification_jobs') ||
    sql.startsWith('DELETE FROM student_availabilities') ||
    sql.startsWith('DELETE FROM refresh_tokens') ||
    sql.startsWith('DELETE FROM student_invites')
  ) {
    return { rows: [], rowCount: 0 };
  }

  throw new Error(`Unexpected SQL in trainingProof.test: ${sql}`);
}

vi.mock('../db.js', () => {
  const query = async (sql: string, params?: unknown[]) => runMockQuery(sql, params);
  return {
    getPool: () => ({ query }),
    withTransaction: async <T>(fn: (client: { query: typeof query }) => Promise<T>) => fn({ query }),
    closePool: async () => undefined,
    runMigrations: async () => [],
    checkDatabaseHealth: async () => true,
  };
});

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';
import { computeStudentTrainingProof, validateSignatureDataUrl } from '../services/trainingProof.js';

describe('trainingProof service unit tests', () => {
  it('validates clean compact SVG and PNG signatures and rejects XSS or malformed data URLs', () => {
    expect(validateSignatureDataUrl(VALID_SVG_SIG).ok).toBe(true);
    expect(validateSignatureDataUrl(VALID_PNG_SIG).ok).toBe(true);
    expect(validateSignatureDataUrl('').ok).toBe(false);
    expect(validateSignatureDataUrl('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==').ok).toBe(false);

    const maliciousSvg = `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1 L9 9"/><script>alert(1)</script></svg>',
      'utf8',
    ).toString('base64')}`;
    expect(validateSignatureDataUrl(maliciousSvg).ok).toBe(false);

    const eventHandlerSvg = `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><path d="M1 1 L9 9"/></svg>',
      'utf8',
    ).toString('base64')}`;
    expect(validateSignatureDataUrl(eventHandlerSvg).ok).toBe(false);
  });

  it('computes Soll/Ist totals, B197 manual units proof, and onlySpecialRides filter accurately', () => {
    const proofAll = computeStudentTrainingProof({
      school: { id: SCHOOL_A_ID, name: 'Fahrschule Alpha', address: 'Bahnhofstr. 1' },
      student: {
        id: STU_A_ID,
        fullName: 'Lisa Muster',
        shortCode: 'LM-01',
        licenseClass: 'B197',
        primaryInstructorName: 'Max Fahrlehrer',
        defaultBranchName: 'Hauptfiliale',
      },
      b197RequiredManualUnits: 10,
      filters: { startDate: null, endDate: null, onlySpecialRides: false },
      completedRides: [
        {
          id: 'r1',
          date: '2026-12-01',
          startTime: '09:00',
          endTime: '10:30',
          durationMin: 90,
          unitsCount: 2,
          category: 'regular',
          transmission: 'manual',
          vehicleCode: 'M-SW 1',
          vehicleLabel: 'VW Golf',
          secondaryVehicleCode: null,
          instructorName: 'Max Fahrlehrer',
          lessonTopic: 'Grundfahren',
          signatureStatus: 'signed_in_car',
          signedAt: '2026-12-01T10:31:00.000Z',
          studentSignatureData: VALID_SVG_SIG,
        },
        {
          id: 'r2',
          date: '2026-12-03',
          startTime: '11:00',
          endTime: '12:30',
          durationMin: 90,
          unitsCount: 2,
          category: 'overland',
          transmission: 'automatic',
          vehicleCode: 'M-EV 2',
          vehicleLabel: 'VW ID.3',
          secondaryVehicleCode: null,
          instructorName: 'Max Fahrlehrer',
          lessonTopic: 'Überland',
          signatureStatus: 'confirmed_via_portal',
          signedAt: '2026-12-03T18:00:00.000Z',
          studentSignatureData: null,
        },
      ],
    });

    expect(proofAll.summary.totalRides).toBe(2);
    expect(proofAll.summary.totalUnits).toBe(4);
    expect(proofAll.summary.signedRidesCount).toBe(2);
    expect(proofAll.summary.categories.overland.completedUnits).toBe(2);
    expect(proofAll.summary.categories.overland.requiredUnits).toBe(5);
    expect(proofAll.summary.categories.overland.openUnits).toBe(3);
    expect(proofAll.b197ManualProof.applicable).toBe(true);
    expect(proofAll.b197ManualProof.completedManualUnits).toBe(2);
    expect(proofAll.b197ManualProof.openManualUnits).toBe(8);
    expect(proofAll.b197ManualProof.fulfilled).toBe(false);

    const proofSpecialOnly = computeStudentTrainingProof({
      school: { id: SCHOOL_A_ID, name: 'Fahrschule Alpha', address: 'Bahnhofstr. 1' },
      student: {
        id: STU_A_ID,
        fullName: 'Lisa Muster',
        shortCode: 'LM-01',
        licenseClass: 'B197',
        primaryInstructorName: 'Max Fahrlehrer',
        defaultBranchName: 'Hauptfiliale',
      },
      b197RequiredManualUnits: 10,
      filters: { startDate: null, endDate: null, onlySpecialRides: true },
      completedRides: proofAll.rides,
    });
    expect(proofSpecialOnly.summary.totalRides).toBe(1);
    expect(proofSpecialOnly.rides[0]?.category).toBe('overland');
    // B197 manual counter reflects all completed manual lessons even when filtering table to special rides
    expect(proofSpecialOnly.b197ManualProof.completedManualUnits).toBe(2);
  });
});

describe('Training proof & digital signature HTTP routes', () => {
  beforeEach(() => {
    memDb.schools.clear();
    memDb.schools.set(SCHOOL_A_ID, {
      id: SCHOOL_A_ID,
      name: 'Fahrschule Alpha',
      address: 'Bahnhofstr. 1, 80335 München',
      avg_unit_revenue_eur: 60,
    });
    memDb.schools.set(SCHOOL_B_ID, {
      id: SCHOOL_B_ID,
      name: 'Fahrschule Beta',
      address: 'Nebenstr. 9',
      avg_unit_revenue_eur: null,
    });
    memDb.auditEvents = [];

    memDb.users = [
      {
        id: ADMIN_ID,
        school_id: SCHOOL_A_ID,
        email: 'admin@alpha.de',
        role: 'school_admin',
        full_name: 'Admin Alpha',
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
        b197_switch_at_lesson: null,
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
      },
      {
        id: INSTR_A_ID,
        school_id: SCHOOL_A_ID,
        email: 'max@alpha.de',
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
        b197_switch_at_lesson: null,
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
      },
      {
        id: INSTR_B_ID,
        school_id: SCHOOL_A_ID,
        email: 'tim@alpha.de',
        role: 'instructor',
        full_name: 'Tim Kollege',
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
        b197_switch_at_lesson: null,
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
      },
      {
        id: STU_A_ID,
        school_id: SCHOOL_A_ID,
        email: 'lisa@alpha.de',
        role: 'student',
        full_name: 'Lisa Muster',
        short_code: 'LM-01',
        instructor_id: INSTR_A_ID,
        primary_instructor_id: INSTR_A_ID,
        default_branch_id: BRANCH_1_ID,
        license_class: 'B197',
        lesson_duration_min: 45,
        desired_lessons_per_week: 2,
        completed_lessons_count: 4,
        completed_regular_units: 4,
        completed_overland_units: 2,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        estimated_remaining_regular_units: 6,
        b197_switch_at_lesson: 5,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        student_status: 'active',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: 'Lindwurmstr. 10',
        home_postal_code: '80337',
        home_city: 'München',
        home_lat: 48.13,
        home_lng: 11.55,
      },
      {
        id: STU_B_OTHER_ID,
        school_id: SCHOOL_B_ID,
        email: 'paul@beta.de',
        role: 'student',
        full_name: 'Paul Fremd',
        short_code: 'PF-01',
        instructor_id: ADMIN_ID,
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
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: '',
        home_postal_code: '',
        home_city: '',
        home_lat: null,
        home_lng: null,
      },
    ];

    memDb.rides = [
      {
        id: RIDE_CONFIRMED_ID,
        school_id: SCHOOL_A_ID,
        instructor_id: INSTR_A_ID,
        created_by_user_id: INSTR_A_ID,
        student_id: STU_A_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_AUTO_ID,
        secondary_vehicle_id: null,
        transmission: 'automatic',
        category: 'overland',
        lesson_topic: 'Überland alt',
        internal_notes: 'Startnotiz',
        lesson_date: '2026-12-05',
        start_time: '10:00',
        end_time: '11:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Lindwurmstr. 10',
        pickup_lat: 48.13,
        pickup_lng: 11.55,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Lindwurmstr. 10',
        dropoff_lat: 48.13,
        dropoff_lng: 11.55,
        estimated_deadhead_min: 5,
        estimated_deadhead_km: 3,
        status: 'confirmed',
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        cancellation_reason: null,
        cancelled_at: null,
        ai_note: null,
        source: 'manual',
        counted_units: 0,
        counted_category: null,
        filled_cancelled_ride_id: null,
        signature_status: 'unsigned',
        student_signature_data: null,
        signed_at: null,
        signed_by_ip_hash: null,
      },
      {
        id: RIDE_COMPLETED_UNSIGNED_ID,
        school_id: SCHOOL_A_ID,
        instructor_id: INSTR_A_ID,
        created_by_user_id: INSTR_A_ID,
        student_id: STU_A_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_MANUAL_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_topic: 'Schalten 1–5',
        internal_notes: null,
        lesson_date: '2026-12-04',
        start_time: '09:00',
        end_time: '10:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Lindwurmstr. 10',
        pickup_lat: 48.13,
        pickup_lng: 11.55,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Lindwurmstr. 10',
        dropoff_lat: 48.13,
        dropoff_lng: 11.55,
        estimated_deadhead_min: 5,
        estimated_deadhead_km: 3,
        status: 'completed',
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        cancellation_reason: null,
        cancelled_at: null,
        ai_note: null,
        source: 'manual',
        counted_units: 2,
        counted_category: 'regular',
        filled_cancelled_ride_id: null,
        signature_status: 'unsigned',
        student_signature_data: null,
        signed_at: null,
        signed_by_ip_hash: null,
      },
      {
        id: RIDE_MANUAL_COMPLETED_SIGNED_ID,
        school_id: SCHOOL_A_ID,
        instructor_id: INSTR_A_ID,
        created_by_user_id: INSTR_A_ID,
        student_id: STU_A_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_MANUAL_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_topic: 'Anfahren am Berg',
        internal_notes: 'Sehr sicher',
        lesson_date: '2026-12-02',
        start_time: '13:00',
        end_time: '14:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Lindwurmstr. 10',
        pickup_lat: 48.13,
        pickup_lng: 11.55,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Lindwurmstr. 10',
        dropoff_lat: 48.13,
        dropoff_lng: 11.55,
        estimated_deadhead_min: 4,
        estimated_deadhead_km: 2,
        status: 'completed',
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        cancellation_reason: null,
        cancelled_at: null,
        ai_note: null,
        source: 'manual',
        counted_units: 2,
        counted_category: 'regular',
        filled_cancelled_ride_id: null,
        signature_status: 'signed_in_car',
        student_signature_data: VALID_SVG_SIG,
        signed_at: new Date('2026-12-02T14:32:00.000Z'),
        signed_by_ip_hash: null,
      },
      {
        id: RIDE_CANCELLED_ID,
        school_id: SCHOOL_A_ID,
        instructor_id: INSTR_A_ID,
        created_by_user_id: INSTR_A_ID,
        student_id: STU_A_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_AUTO_ID,
        secondary_vehicle_id: null,
        transmission: 'automatic',
        category: 'regular',
        lesson_topic: null,
        internal_notes: null,
        lesson_date: '2026-12-01',
        start_time: '08:00',
        end_time: '08:45',
        duration_min: 45,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Lindwurmstr. 10',
        pickup_lat: 48.13,
        pickup_lng: 11.55,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Lindwurmstr. 10',
        dropoff_lat: 48.13,
        dropoff_lng: 11.55,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'cancelled',
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        cancellation_reason: 'Krank',
        cancelled_at: new Date('2026-12-01T07:00:00.000Z'),
        ai_note: null,
        source: 'manual',
        counted_units: 0,
        counted_category: null,
        filled_cancelled_ride_id: null,
        signature_status: 'unsigned',
        student_signature_data: null,
        signed_at: null,
        signed_by_ip_hash: null,
      },
    ];
  });

  it('signs ride in car, updates topic & completion counters, handles idempotent offline retry, and enforces signature lock', async () => {
    const app = await createApp();
    const instrAToken = signJwt({ sub: INSTR_A_ID, role: 'instructor', email: 'max@alpha.de' });
    const instrBToken = signJwt({ sub: INSTR_B_ID, role: 'instructor', email: 'tim@alpha.de' });

    // Other instructor blocked (403)
    const forbiddenRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${RIDE_CONFIRMED_ID}/sign-in-car`,
      headers: { authorization: `Bearer ${instrBToken}` },
      payload: { signatureData: VALID_SVG_SIG },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Cancelled ride blocked (400)
    const cancelledRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${RIDE_CANCELLED_ID}/sign-in-car`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: { signatureData: VALID_SVG_SIG },
    });
    expect(cancelledRes.statusCode).toBe(400);

    // Valid in-car sign completes overland ride & increments completed_overland_units (2 -> 4)
    const offlineTs = new Date().toISOString();
    const signRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${RIDE_CONFIRMED_ID}/sign-in-car`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: {
        signatureData: VALID_SVG_SIG,
        lessonTopic: 'Überland B12 angepasst',
        signedAt: offlineTs,
      },
    });
    expect(signRes.statusCode).toBe(200);
    const signBody = signRes.json();
    expect(signBody.alreadySynced).toBe(false);
    expect(signBody.ride.status).toBe('completed');
    expect(signBody.ride.signatureStatus).toBe('signed_in_car');
    expect(signBody.ride.lessonTopic).toBe('Überland B12 angepasst');
    expect(memDb.users.find((u) => u.id === STU_A_ID)?.completed_overland_units).toBe(4);
    expect(memDb.auditEvents.some((e) => e.eventType === 'RIDE_SIGNED_IN_CAR')).toBe(true);

    // Idempotent offline replay with same signedAt succeeds without duplicating counters
    const replayRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${RIDE_CONFIRMED_ID}/sign-in-car`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: {
        signatureData: VALID_SVG_SIG,
        signedAt: offlineTs,
      },
    });
    expect(replayRes.statusCode).toBe(200);
    expect(replayRes.json().alreadySynced).toBe(true);
    expect(memDb.users.find((u) => u.id === STU_A_ID)?.completed_overland_units).toBe(4);

    // Signature lock: PATCH status to confirmed -> 409 SIGNATURE_LOCKED
    const lockStatusRes = await app.inject({
      method: 'PATCH',
      url: `/api/instructor/lessons/${RIDE_CONFIRMED_ID}/status`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: { status: 'confirmed' },
    });
    expect(lockStatusRes.statusCode).toBe(409);
    expect(lockStatusRes.json().code).toBe('SIGNATURE_LOCKED');

    // Signature lock: PATCH lessonTopic -> 409 SIGNATURE_LOCKED, whereas internalNotes stays editable (200)
    const lockTopicRes = await app.inject({
      method: 'PATCH',
      url: `/api/rides/${RIDE_CONFIRMED_ID}`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: { lessonTopic: 'Manipulation' },
    });
    expect(lockTopicRes.statusCode).toBe(409);
    expect(lockTopicRes.json().code).toBe('SIGNATURE_LOCKED');

    const notesAllowedRes = await app.inject({
      method: 'PATCH',
      url: `/api/rides/${RIDE_CONFIRMED_ID}`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: { internalNotes: 'Interne Prüfungsvorbereitung ok' },
    });
    expect(notesAllowedRes.statusCode).toBe(200);
    expect(memDb.rides.find((r) => r.id === RIDE_CONFIRMED_ID)?.internal_notes).toBe(
      'Interne Prüfungsvorbereitung ok',
    );

    // Signature lock: DELETE -> 409 SIGNATURE_LOCKED
    const lockDelRes = await app.inject({
      method: 'DELETE',
      url: `/api/instructor/lessons/${RIDE_CONFIRMED_ID}`,
      headers: { authorization: `Bearer ${instrAToken}` },
    });
    expect(lockDelRes.statusCode).toBe(409);

    // Signature lock: PUT protected fields -> 409 SIGNATURE_LOCKED
    const lockPutRes = await app.inject({
      method: 'PUT',
      url: `/api/instructor/lessons/${RIDE_CONFIRMED_ID}`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: {
        studentId: STU_A_ID,
        branchId: BRANCH_1_ID,
        vehicleId: VEH_AUTO_ID,
        secondaryVehicleId: null,
        transmission: 'automatic',
        category: 'regular', // changed from overland!
        date: '2026-12-05',
        startTime: '10:00',
        endTime: '11:30',
        pickupType: 'home',
        pickupLabel: 'Wohnort',
        pickupAddress: 'Lindwurmstr. 10',
        dropoffType: 'home',
        dropoffLabel: 'Wohnort',
        dropoffAddress: 'Lindwurmstr. 10',
        status: 'completed',
      },
    });
    expect(lockPutRes.statusCode).toBe(409);
    expect(lockPutRes.json().code).toBe('SIGNATURE_LOCKED');

    // Explicit reset-signature requires reason >= 3 chars, then unlocks ride with audit event
    const badResetRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${RIDE_CONFIRMED_ID}/reset-signature`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: { reason: 'ok' },
    });
    expect(badResetRes.statusCode).toBe(400);

    const resetRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${RIDE_CONFIRMED_ID}/reset-signature`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: { reason: 'Thema nachträglich korrigieren' },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().ride.signatureStatus).toBe('unsigned');
    expect(memDb.auditEvents.some((e) => e.eventType === 'RIDE_SIGNATURE_RESET')).toBe(true);

    // After reset, topic edit works cleanly (200)
    const topicAfterResetRes = await app.inject({
      method: 'PATCH',
      url: `/api/rides/${RIDE_CONFIRMED_ID}`,
      headers: { authorization: `Bearer ${instrAToken}` },
      payload: { lessonTopic: 'Überland korrigiert' },
    });
    expect(topicAfterResetRes.statusCode).toBe(200);

    await app.close();
  });

  it('supports student portal remote confirmation, training proof summary, and GDPR export/anonymization', async () => {
    const app = await createApp();
    const stuToken = signJwt({ sub: STU_A_ID, role: 'student', email: 'lisa@alpha.de' });
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@alpha.de' });

    // Confirm unsigned completed ride via student portal
    const confirmRes = await app.inject({
      method: 'POST',
      url: `/api/student/lessons/${RIDE_COMPLETED_UNSIGNED_ID}/confirm-proof`,
      headers: { authorization: `Bearer ${stuToken}` },
      payload: { signatureData: null },
    });
    expect(confirmRes.statusCode).toBe(200);
    const updatedRide = memDb.rides.find((r) => r.id === RIDE_COMPLETED_UNSIGNED_ID);
    expect(updatedRide?.signature_status).toBe('confirmed_via_portal');
    expect(updatedRide?.signed_by_ip_hash).toBeTruthy();
    expect(memDb.auditEvents.some((e) => e.eventType === 'RIDE_CONFIRMED_VIA_PORTAL')).toBe(true);

    // Non-completed ride cannot be confirmed via portal (400)
    const notCompletedRes = await app.inject({
      method: 'POST',
      url: `/api/student/lessons/${RIDE_CONFIRMED_ID}/confirm-proof`,
      headers: { authorization: `Bearer ${stuToken}` },
      payload: {},
    });
    expect(notCompletedRes.statusCode).toBe(400);

    // GET /api/students/:id/training-proof returns B197 manual units (4 completed manual units = 2 rides * 2 units)
    const proofRes = await app.inject({
      method: 'GET',
      url: `/api/students/${STU_A_ID}/training-proof`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(proofRes.statusCode).toBe(200);
    const proof = proofRes.json();
    expect(proof.school.name).toBe('Fahrschule Alpha');
    expect(proof.student.licenseClass).toBe('B197');
    expect(proof.summary.totalRides).toBe(2);
    expect(proof.summary.signedRidesCount).toBe(2);
    expect(proof.b197ManualProof.applicable).toBe(true);
    expect(proof.b197ManualProof.completedManualUnits).toBe(4);
    expect(proof.b197ManualProof.signedManualUnits).toBe(4);
    expect(proof.b197ManualProof.openManualUnits).toBe(6);

    // Foreign school student returns 404
    const foreignProofRes = await app.inject({
      method: 'GET',
      url: `/api/students/${STU_B_OTHER_ID}/training-proof`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(foreignProofRes.statusCode).toBe(404);

    // GDPR student data export (Art. 20) includes signature status & signature image
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/student/data-export',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(exportRes.statusCode).toBe(200);
    const exportedRide = exportRes
      .json()
      .lessons.find((l: { id: string }) => l.id === RIDE_MANUAL_COMPLETED_SIGNED_ID);
    expect(exportedRide.signatureStatus).toBe('signed_in_car');
    expect(exportedRide.studentSignatureData).toBe(VALID_SVG_SIG);

    // GDPR anonymization wipes signature data & metadata
    const anonRes = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${STU_A_ID}/anonymize`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(anonRes.statusCode).toBe(200);
    const wipedRide = memDb.rides.find((r) => r.id === RIDE_MANUAL_COMPLETED_SIGNED_ID);
    expect(wipedRide?.signature_status).toBe('unsigned');
    expect(wipedRide?.student_signature_data).toBeNull();
    expect(wipedRide?.signed_at).toBeNull();

    await app.close();
  });
});
