import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-calendar-feed!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-calendar-feed!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemSchool {
  id: string;
  name: string;
  address: string;
}

interface MemBranch {
  id: string;
  school_id: string;
  name: string;
  street: string;
  postal_code: string;
  city: string;
  is_active: boolean;
}

interface MemSpecialLoc {
  id: string;
  school_id: string;
  label: string;
  street: string;
  postal_code: string;
  city: string;
}

interface MemSavedLoc {
  id: string;
  student_id: string;
  label: string;
  street: string;
  postal_code: string;
  city: string;
}

interface MemUser {
  id: string;
  school_id: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  license_class: 'B' | 'B197' | 'BE';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  student_status: 'active' | 'paused' | 'completed';
  training_status: 'active' | 'paused' | 'passed' | 'archived';
  practical_exam_status: 'none' | 'scheduled' | 'passed' | 'failed';
  practical_exam_visible_to_student: boolean;
  archived_at: Date | null;
  updated_at: Date;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  min_cancel_notice_hours: number;
  ical_feed_enabled: boolean;
  ical_feed_token: string | null;
  ical_privacy_mode: 'full' | 'anonymized';
  ical_feed_last_accessed_at: Date | null;
  ical_feed_scope: 'own' | 'school' | 'instructor' | 'branch';
  ical_feed_instructor_id: string | null;
  ical_feed_branch_id: string | null;
}

interface MemVehicle {
  id: string;
  code: string;
  label: string;
}

interface MemExamSession {
  id: string;
  exam_location_label: string;
  exam_location_address: string;
}

interface MemRide {
  id: string;
  school_id: string;
  branch_id: string | null;
  instructor_id: string;
  student_id: string;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: string;
  category: 'regular' | 'overland' | 'highway' | 'night' | 'special_class' | 'practical_exam';
  lesson_topic: string | null;
  internal_notes: string | null;
  ai_note: string | null;
  lesson_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  pickup_type: string;
  pickup_label: string;
  pickup_address: string;
  dropoff_type: string;
  dropoff_label: string;
  dropoff_address: string;
  status: string;
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
  ical_sequence: number;
  is_warm_up: boolean;
  exam_session_id: string | null;
}

interface MemBlock {
  id: string;
  school_id: string;
  instructor_id: string | null;
  branch_id: string | null;
  block_category: 'theory_class' | 'team_meeting' | 'admin_office' | 'other';
  title: string;
  block_date: string;
  start_time: string;
  end_time: string;
  buffer_before_min: number;
  buffer_after_min: number;
  created_at: Date;
  updated_at: Date;
  ical_sequence: number;
}

const SCHOOL_A = 'aaaa1111-1111-4111-8111-111111111111';
const SCHOOL_B = 'bbbb2222-2222-4222-8222-222222222222';
const BRANCH_A1 = '10101010-1010-4010-8010-101010101010';
const BRANCH_A2 = '20202020-2020-4020-8020-202020202020';
const BRANCH_B1 = '30303030-3030-4030-8030-303030303030';
const ADMIN_A = '11111111-1111-4111-8111-111111111111';
const INSTR_A1 = '22222222-2222-4222-8222-222222222222';
const INSTR_A2 = '33333333-3333-4333-8333-333333333333';
const DISP_A = '44444444-4444-4444-8444-444444444444';
const STU_A1 = '55555555-5555-4555-8555-555555555555';
const STU_A2 = '66666666-6666-4666-8666-666666666666';
const STU_ARCHIVED_RECENT = '77777777-7777-4777-8777-777777777777';
const STU_ARCHIVED_OLD = '88888888-8888-4888-8888-888888888888';
const INSTR_B1 = '99999999-9999-4999-8999-999999999999';
const VEH_A1 = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
const VEH_TRAILER = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2';
const EXAM_SESS_1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';

const memDb = {
  schools: [] as MemSchool[],
  branches: [] as MemBranch[],
  specialLocations: [] as MemSpecialLoc[],
  savedLocations: [] as MemSavedLoc[],
  users: [] as MemUser[],
  vehicles: [] as MemVehicle[],
  examSessions: [] as MemExamSession[],
  rides: [] as MemRide[],
  blocks: [] as MemBlock[],
};

function enrichUserRow(u: MemUser): Record<string, unknown> {
  const school = memDb.schools.find((s) => s.id === u.school_id);
  const prim = u.primary_instructor_id
    ? memDb.users.find((x) => x.id === u.primary_instructor_id)
    : undefined;
  const inst = u.instructor_id
    ? memDb.users.find((x) => x.id === u.instructor_id)
    : undefined;
  return {
    ...u,
    school_name: school?.name ?? 'Fahrschule',
    school_street: school?.address ?? '',
    min_cancel_notice_hours:
      prim?.min_cancel_notice_hours ?? inst?.min_cancel_notice_hours ?? u.min_cancel_notice_hours ?? 24,
  };
}

function projectRideRow(r: MemRide): Record<string, unknown> {
  const inst = memDb.users.find((u) => u.id === r.instructor_id);
  const stu = memDb.users.find((u) => u.id === r.student_id);
  const prim = stu?.primary_instructor_id
    ? memDb.users.find((u) => u.id === stu.primary_instructor_id)
    : undefined;
  const veh = r.vehicle_id ? memDb.vehicles.find((v) => v.id === r.vehicle_id) : undefined;
  const secVeh = r.secondary_vehicle_id
    ? memDb.vehicles.find((v) => v.id === r.secondary_vehicle_id)
    : undefined;
  const ex = r.exam_session_id
    ? memDb.examSessions.find((e) => e.id === r.exam_session_id)
    : undefined;

  return {
    ...r,
    instructor_name: inst?.full_name ?? 'Fahrlehrer',
    student_name: stu?.full_name ?? 'Fahrschüler',
    student_license_class: stu?.license_class ?? 'B',
    vehicle_code: veh?.code ?? null,
    vehicle_label: veh?.label ?? null,
    secondary_vehicle_code: secVeh?.code ?? null,
    secondary_vehicle_label: secVeh?.label ?? null,
    exam_location_label: ex?.exam_location_label ?? null,
    exam_location_address: ex?.exam_location_address ?? null,
    min_cancel_notice_hours: prim?.min_cancel_notice_hours ?? inst?.min_cancel_notice_hours ?? 24,
    practical_exam_visible_to_student: stu?.practical_exam_visible_to_student ?? true,
  };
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
    sql.startsWith('INSERT INTO security_audit_logs')
  ) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  // authenticateRequest lookup
  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [enrichUserRow(u)] : [], rowCount: u ? 1 : 0 };
  }

  // loadCalendarFeedUserById
  if (sql.includes('FROM users u LEFT JOIN driving_schools ds') && sql.includes('WHERE u.id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [enrichUserRow(u)] : [], rowCount: u ? 1 : 0 };
  }

  // loadCalendarFeedUserByToken
  if (
    sql.includes('FROM users u LEFT JOIN driving_schools ds') &&
    sql.includes('WHERE u.ical_feed_token = $1')
  ) {
    const u = memDb.users.find((x) => x.ical_feed_token === String(params[0]));
    return { rows: u ? [enrichUserRow(u)] : [], rowCount: u ? 1 : 0 };
  }

  // buildCalendarFeedSettingsDto available instructors
  if (
    sql.startsWith("SELECT id, full_name FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor')")
  ) {
    const rows = memDb.users
      .filter(
        (u) =>
          u.school_id === String(params[0]) &&
          (u.role === 'school_admin' || u.role === 'instructor') &&
          u.is_active,
      )
      .map((u) => ({ id: u.id, full_name: u.full_name }));
    return { rows, rowCount: rows.length };
  }

  // buildCalendarFeedSettingsDto available branches
  if (sql.startsWith('SELECT id, name FROM branches WHERE school_id = $1 AND is_active = TRUE')) {
    const rows = memDb.branches
      .filter((b) => b.school_id === String(params[0]) && b.is_active)
      .map((b) => ({ id: b.id, name: b.name }));
    return { rows, rowCount: rows.length };
  }

  // PATCH validate instructor / branch
  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1 LIMIT 1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql === 'SELECT id, school_id FROM branches WHERE id = $1 LIMIT 1') {
    const b = memDb.branches.find((x) => x.id === String(params[0]));
    return { rows: b ? [{ id: b.id, school_id: b.school_id }] : [], rowCount: b ? 1 : 0 };
  }

  // PATCH settings update
  if (sql.startsWith('UPDATE users SET ical_feed_enabled = $1, ical_feed_token = $2')) {
    const u = memDb.users.find((x) => x.id === String(params[7]));
    if (u) {
      u.ical_feed_enabled = Boolean(params[0]);
      u.ical_feed_token = (params[1] as string | null) ?? null;
      u.ical_privacy_mode = String(params[2]) as 'full' | 'anonymized';
      u.ical_feed_scope = String(params[3]) as 'own' | 'school' | 'instructor' | 'branch';
      u.ical_feed_instructor_id = (params[4] as string | null) ?? null;
      u.ical_feed_branch_id = (params[5] as string | null) ?? null;
      u.ical_feed_last_accessed_at = (params[6] as Date | null) ?? null;
      u.updated_at = new Date();
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  // Rotate token update
  if (sql.startsWith('UPDATE users SET ical_feed_token = $1, ical_feed_last_accessed_at = NULL')) {
    const u = memDb.users.find((x) => x.id === String(params[1]));
    if (u) {
      u.ical_feed_token = String(params[0]);
      u.ical_feed_last_accessed_at = null;
      u.updated_at = new Date();
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  // Auto-disable expired archived student feed (GET)
  if (sql.startsWith('UPDATE users SET ical_feed_enabled = FALSE, ical_feed_token = NULL WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (u) {
      u.ical_feed_enabled = false;
      u.ical_feed_token = null;
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  // cleanupExpiredArchivedStudentCalendarFeeds
  if (
    sql.startsWith('UPDATE users SET ical_feed_enabled = FALSE, ical_feed_token = NULL, updated_at = NOW() WHERE role = \'student\'')
  ) {
    const graceDays = Number(params[0] ?? 30);
    const cutoffMs = Date.now() - graceDays * 24 * 60 * 60 * 1000;
    const matched = memDb.users.filter((u) => {
      if (u.role !== 'student' || !u.ical_feed_enabled) return false;
      const isArch =
        u.training_status === 'passed' ||
        u.training_status === 'archived' ||
        u.practical_exam_status === 'passed' ||
        u.student_status === 'completed';
      if (!isArch) return false;
      const ref = (u.archived_at ?? u.updated_at).getTime();
      return ref < cutoffMs;
    });
    for (const u of matched) {
      u.ical_feed_enabled = false;
      u.ical_feed_token = null;
    }
    return { rows: matched.map((u) => ({ id: u.id })), rowCount: matched.length };
  }

  // Last accessed update
  if (sql === 'UPDATE users SET ical_feed_last_accessed_at = NOW() WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (u) {
      u.ical_feed_last_accessed_at = new Date();
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  // Allowlist queries for student
  if (sql.startsWith('SELECT name, street, postal_code, city FROM branches WHERE school_id = $1')) {
    const rows = memDb.branches.filter((b) => b.school_id === String(params[0]));
    return { rows: rows.map((b) => ({ ...b })), rowCount: rows.length };
  }

  if (sql.startsWith('SELECT label, street, postal_code, city FROM special_locations WHERE school_id = $1')) {
    const rows = memDb.specialLocations.filter((sp) => sp.school_id === String(params[0]));
    return { rows: rows.map((sp) => ({ ...sp })), rowCount: rows.length };
  }

  if (sql.startsWith('SELECT label, street, postal_code, city FROM student_saved_locations WHERE student_id = $1')) {
    const rows = memDb.savedLocations.filter((l) => l.student_id === String(params[0]));
    return { rows: rows.map((l) => ({ ...l })), rowCount: rows.length };
  }

  // Filter metadata lookups
  if (sql === 'SELECT full_name FROM users WHERE id = $1 AND school_id = $2 LIMIT 1') {
    const u = memDb.users.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    return { rows: u ? [{ full_name: u.full_name }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql === 'SELECT name FROM branches WHERE id = $1 AND school_id = $2 LIMIT 1') {
    const b = memDb.branches.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    return { rows: b ? [{ name: b.name }] : [], rowCount: b ? 1 : 0 };
  }

  // Student rides query
  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.student_id = $1')) {
    const studentId = String(params[0]);
    const fromDate = String(params[1]);
    const toDate = String(params[2]);
    const rows = memDb.rides
      .filter(
        (r) =>
          r.student_id === studentId &&
          r.lesson_date >= fromDate &&
          r.lesson_date <= toDate,
      )
      .sort((a, b) =>
        a.lesson_date !== b.lesson_date
          ? a.lesson_date.localeCompare(b.lesson_date)
          : a.start_time.localeCompare(b.start_time),
      )
      .map(projectRideRow);
    return { rows, rowCount: rows.length };
  }

  // Staff rides query
  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.school_id = $1')) {
    const schoolId = String(params[0]);
    const fromDate = String(params[1]);
    const toDate = String(params[2]);
    let filtered = memDb.rides.filter(
      (r) =>
        r.school_id === schoolId &&
        r.lesson_date >= fromDate &&
        r.lesson_date <= toDate,
    );
    if (sql.includes('pr.instructor_id = $4')) {
      filtered = filtered.filter((r) => r.instructor_id === String(params[3]));
    } else if (sql.includes('pr.branch_id = $4')) {
      filtered = filtered.filter((r) => r.branch_id === String(params[3]));
    }
    const rows = filtered
      .sort((a, b) =>
        a.lesson_date !== b.lesson_date
          ? a.lesson_date.localeCompare(b.lesson_date)
          : a.start_time.localeCompare(b.start_time),
      )
      .map(projectRideRow);
    return { rows, rowCount: rows.length };
  }

  // Staff time blocks query
  if (sql.includes('FROM schedule_time_blocks tb')) {
    const schoolId = String(params[0]);
    const fromDate = String(params[1]);
    const toDate = String(params[2]);
    let filtered = memDb.blocks.filter(
      (b) =>
        b.school_id === schoolId &&
        b.block_date >= fromDate &&
        b.block_date <= toDate,
    );
    if (sql.includes('tb.instructor_id = $4')) {
      const targetInstId = String(params[3]);
      filtered = filtered.filter(
        (b) => b.instructor_id === targetInstId || b.instructor_id === null,
      );
    } else if (sql.includes('tb.branch_id = $4')) {
      const targetBranchId = String(params[3]);
      filtered = filtered.filter(
        (b) =>
          b.branch_id === targetBranchId ||
          (b.instructor_id === null && b.branch_id === null),
      );
    }
    const rows = filtered
      .sort((a, b) =>
        a.block_date !== b.block_date
          ? a.block_date.localeCompare(b.block_date)
          : a.start_time.localeCompare(b.start_time),
      )
      .map((b) => {
        const inst = b.instructor_id
          ? memDb.users.find((u) => u.id === b.instructor_id)
          : undefined;
        const br = b.branch_id
          ? memDb.branches.find((x) => x.id === b.branch_id)
          : undefined;
        return {
          ...b,
          instructor_name: inst?.full_name ?? null,
          branch_name: br?.name ?? null,
          branch_street: br?.street ?? null,
          branch_postal_code: br?.postal_code ?? null,
          branch_city: br?.city ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  throw new Error(`Unexpected SQL in calendarFeed.test: ${sql}`);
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
import { addDays } from '../services/dateUtils.js';
import { getBerlinTodayIso } from '../services/lessonStatus.js';
import { resetAllRateLimitStoresForTest } from '../services/rateLimit.js';
import { resolvePublicApiBaseUrl } from '../services/calendarFeed.js';
import { cleanupExpiredArchivedStudentCalendarFeeds } from '../services/unverifiedCleanup.js';

function unfoldIcs(icsText: string): string {
  return icsText.replace(/\r\n[ \t]/g, '');
}

function seedFixture(): { today: string; tomorrow: string; inFiveDays: string; yesterday: string } {
  const today = getBerlinTodayIso(new Date());
  const tomorrow = addDays(today, 1);
  const inFiveDays = addDays(today, 5);
  const yesterday = addDays(today, -1);
  const farFuture = addDays(today, 220);
  const farPast = addDays(today, -30);

  memDb.schools = [
    { id: SCHOOL_A, name: 'Fahrschule Sonnenschein', address: 'Sonnenstr. 1, 80331 München' },
    { id: SCHOOL_B, name: 'Fahrschule Fremd', address: 'Fremdstr. 9, 10115 Berlin' },
  ];
  memDb.branches = [
    {
      id: BRANCH_A1,
      school_id: SCHOOL_A,
      name: 'Filiale Zentrum',
      street: 'Marienplatz 2',
      postal_code: '80331',
      city: 'München',
      is_active: true,
    },
    {
      id: BRANCH_A2,
      school_id: SCHOOL_A,
      name: 'Filiale Nord',
      street: 'Leopoldstr. 80',
      postal_code: '80802',
      city: 'München',
      is_active: true,
    },
    {
      id: BRANCH_B1,
      school_id: SCHOOL_B,
      name: 'Filiale Berlin',
      street: 'Torstr. 5',
      postal_code: '10119',
      city: 'Berlin',
      is_active: true,
    },
  ];
  memDb.specialLocations = [
    {
      id: 'sp111111-1111-4111-8111-111111111111',
      school_id: SCHOOL_A,
      label: 'S-Bahn Pasing',
      street: 'Kaflerstr. 1',
      postal_code: '81241',
      city: 'München',
    },
  ];
  memDb.savedLocations = [];
  memDb.vehicles = [
    { id: VEH_A1, code: 'V1', label: 'VW Golf 8 (Schalter)' },
    { id: VEH_TRAILER, code: 'H1', label: 'BE-Anhänger' },
  ];
  memDb.examSessions = [
    {
      id: EXAM_SESS_1,
      exam_location_label: 'TÜV Süd Ridlerstraße',
      exam_location_address: 'Ridlerstr. 57, 80339 München',
    },
  ];

  const baseUserProps = {
    is_active: true,
    email_verified: true,
    admin_approved: true,
    student_status: 'active' as const,
    training_status: 'active' as const,
    practical_exam_status: 'none' as const,
    practical_exam_visible_to_student: true,
    archived_at: null,
    updated_at: new Date(),
    home_street: '',
    home_postal_code: '',
    home_city: '',
    min_cancel_notice_hours: 24,
    ical_feed_enabled: false,
    ical_feed_token: null,
    ical_privacy_mode: 'full' as const,
    ical_feed_last_accessed_at: null,
    ical_feed_scope: 'own' as const,
    ical_feed_instructor_id: null,
    ical_feed_branch_id: null,
  };

  memDb.users = [
    {
      ...baseUserProps,
      id: ADMIN_A,
      school_id: SCHOOL_A,
      email: 'chef@sonnenschein.de',
      role: 'school_admin',
      full_name: 'Clara Chef',
      instructor_id: null,
      primary_instructor_id: null,
      license_class: 'B',
    },
    {
      ...baseUserProps,
      id: INSTR_A1,
      school_id: SCHOOL_A,
      email: 'anna@sonnenschein.de',
      role: 'instructor',
      full_name: 'Anna Fahrlehrerin',
      instructor_id: null,
      primary_instructor_id: null,
      license_class: 'B',
      min_cancel_notice_hours: 36,
    },
    {
      ...baseUserProps,
      id: INSTR_A2,
      school_id: SCHOOL_A,
      email: 'ben@sonnenschein.de',
      role: 'instructor',
      full_name: 'Ben Kollege',
      instructor_id: null,
      primary_instructor_id: null,
      license_class: 'B',
    },
    {
      ...baseUserProps,
      id: DISP_A,
      school_id: SCHOOL_A,
      email: 'buero@sonnenschein.de',
      role: 'dispatcher',
      full_name: 'Dora Disposition',
      instructor_id: null,
      primary_instructor_id: null,
      license_class: 'B',
    },
    {
      ...baseUserProps,
      id: STU_A1,
      school_id: SCHOOL_A,
      email: 'max@example.de',
      role: 'student',
      full_name: 'Max Schüler',
      instructor_id: INSTR_A1,
      primary_instructor_id: INSTR_A1,
      license_class: 'B197',
      home_street: 'Lindwurmstr. 12',
      home_postal_code: '80337',
      home_city: 'München',
    },
    {
      ...baseUserProps,
      id: STU_A2,
      school_id: SCHOOL_A,
      email: 'sabine@example.de',
      role: 'student',
      full_name: 'Sabine Geheimgast',
      instructor_id: INSTR_A2,
      primary_instructor_id: INSTR_A2,
      license_class: 'B',
      home_street: 'Geheimweg 99',
      home_postal_code: '80999',
      home_city: 'München',
    },
    {
      ...baseUserProps,
      id: STU_ARCHIVED_RECENT,
      school_id: SCHOOL_A,
      email: 'fertig.neu@example.de',
      role: 'student',
      full_name: 'Paula Bestanden',
      instructor_id: INSTR_A1,
      primary_instructor_id: INSTR_A1,
      license_class: 'B',
      student_status: 'completed',
      training_status: 'passed',
      practical_exam_status: 'passed',
      archived_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      updated_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      ical_feed_enabled: true,
      ical_feed_token: 'recentArchivedStudentValidFeedToken123456',
    },
    {
      ...baseUserProps,
      id: STU_ARCHIVED_OLD,
      school_id: SCHOOL_A,
      email: 'fertig.alt@example.de',
      role: 'student',
      full_name: 'Otto Altarchiv',
      instructor_id: INSTR_A1,
      primary_instructor_id: INSTR_A1,
      license_class: 'B',
      student_status: 'completed',
      training_status: 'archived',
      archived_at: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000),
      updated_at: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000),
      ical_feed_enabled: true,
      ical_feed_token: 'expiredArchivedStudentFeedToken1234567890',
    },
    {
      ...baseUserProps,
      id: INSTR_B1,
      school_id: SCHOOL_B,
      email: 'fremd@fremd.de',
      role: 'instructor',
      full_name: 'Fremd Fahrlehrer',
      instructor_id: null,
      primary_instructor_id: null,
      license_class: 'B',
    },
  ];

  const now = new Date();
  const fourHoursAgo = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  const seventyHoursAgo = new Date(now.getTime() - 70 * 60 * 60 * 1000);

  memDb.rides = [
    // Active overland ride for STU_A1 + INSTR_A1 in BRANCH_A1
    {
      id: 'r1111111-1111-4111-8111-111111111111',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_A1,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'overland',
      lesson_topic: 'Bundesstraße; Kurven, Überholen & Blickführung',
      internal_notes: 'SEHR GEHEIME INTERNE NOTIZ FÜR FAHRLEHRER',
      ai_note: 'KI-Interne Route',
      lesson_date: tomorrow,
      start_time: '09:00',
      end_time: '10:30',
      duration_min: 90,
      pickup_type: 'home',
      pickup_label: 'Wohnort Max Schüler',
      pickup_address: 'Lindwurmstr. 12, 80337 München',
      dropoff_type: 'branch',
      dropoff_label: 'Filiale Zentrum',
      dropoff_address: 'Marienplatz 2, 80331 München',
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
      is_warm_up: false,
      exam_session_id: null,
    },
    // Ride-Buddy handoff to Sabine's home (foreign student PII must be redacted for STU_A1)
    {
      id: 'r2222222-2222-4222-8222-222222222222',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_A1,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: null,
      internal_notes: null,
      ai_note: null,
      lesson_date: inFiveDays,
      start_time: '11:00',
      end_time: '11:45',
      duration_min: 45,
      pickup_type: 'handoff',
      pickup_label: 'Wohnort Sabine Geheimgast',
      pickup_address: 'Geheimweg 99, 80999 München',
      dropoff_type: 'handoff',
      dropoff_label: 'Filiale Zentrum',
      dropoff_address: 'Marienplatz 2, 80331 München',
      status: 'locked',
      cancellation_reason: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
      ical_sequence: 1,
      is_warm_up: false,
      exam_session_id: null,
    },
    // Recently cancelled ride (4h ago -> within 48h grace period)
    {
      id: 'r3333333-3333-4333-8333-333333333333',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_A1,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'highway',
      lesson_topic: 'Autobahn Einfahren',
      internal_notes: null,
      ai_note: null,
      lesson_date: tomorrow,
      start_time: '14:00',
      end_time: '14:45',
      duration_min: 45,
      pickup_type: 'branch',
      pickup_label: 'Filiale Zentrum',
      pickup_address: 'Marienplatz 2, 80331 München',
      dropoff_type: 'branch',
      dropoff_label: 'Filiale Zentrum',
      dropoff_address: 'Marienplatz 2, 80331 München',
      status: 'cancelled_by_student',
      cancellation_reason: 'Krankheit',
      cancelled_at: fourHoursAgo,
      created_at: fourHoursAgo,
      updated_at: fourHoursAgo,
      ical_sequence: 2,
      is_warm_up: false,
      exam_session_id: null,
    },
    // Old cancelled ride (70h ago -> > 48h grace period, must NOT appear in feed)
    {
      id: 'r4444444-4444-4444-8444-444444444444',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_A1,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'night',
      lesson_topic: 'Alter Storno',
      internal_notes: null,
      ai_note: null,
      lesson_date: tomorrow,
      start_time: '19:30',
      end_time: '20:15',
      duration_min: 45,
      pickup_type: 'branch',
      pickup_label: 'Filiale Zentrum',
      pickup_address: 'Marienplatz 2, 80331 München',
      dropoff_type: 'branch',
      dropoff_label: 'Filiale Zentrum',
      dropoff_address: 'Marienplatz 2, 80331 München',
      status: 'cancelled',
      cancellation_reason: 'Veraltet',
      cancelled_at: seventyHoursAgo,
      created_at: seventyHoursAgo,
      updated_at: seventyHoursAgo,
      ical_sequence: 1,
      is_warm_up: false,
      exam_session_id: null,
    },
    // Practical exam ride for STU_A1
    {
      id: 'r5555555-5555-4555-8555-555555555555',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_A1,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: VEH_TRAILER,
      transmission: 'mixed',
      category: 'practical_exam',
      lesson_topic: 'TÜV/DEKRA Prüfung',
      internal_notes: null,
      ai_note: null,
      lesson_date: inFiveDays,
      start_time: '08:00',
      end_time: '08:55',
      duration_min: 55,
      pickup_type: 'meeting_point',
      pickup_label: 'TÜV Süd Ridlerstraße',
      pickup_address: 'Ridlerstr. 57, 80339 München',
      dropoff_type: 'meeting_point',
      dropoff_label: 'TÜV Süd Ridlerstraße',
      dropoff_address: 'Ridlerstr. 57, 80339 München',
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
      is_warm_up: false,
      exam_session_id: EXAM_SESS_1,
    },
    // Other student ride (STU_A2 + INSTR_A2 in BRANCH_A2) -> must NOT leak to STU_A1 or INSTR_A1 own feed
    {
      id: 'r6666666-6666-4666-8666-666666666666',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A2,
      instructor_id: INSTR_A2,
      student_id: STU_A2,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Einparken Nord',
      internal_notes: null,
      ai_note: null,
      lesson_date: tomorrow,
      start_time: '15:00',
      end_time: '15:45',
      duration_min: 45,
      pickup_type: 'branch',
      pickup_label: 'Filiale Nord',
      pickup_address: 'Leopoldstr. 80, 80802 München',
      dropoff_type: 'branch',
      dropoff_label: 'Filiale Nord',
      dropoff_address: 'Leopoldstr. 80, 80802 München',
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
      is_warm_up: false,
      exam_session_id: null,
    },
    // Out-of-window rides (> +180d and < -14d) -> must NOT appear
    {
      id: 'r7777777-7777-4777-8777-777777777777',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_A1,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Zu weit in der Zukunft',
      internal_notes: null,
      ai_note: null,
      lesson_date: farFuture,
      start_time: '10:00',
      end_time: '10:45',
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Lindwurmstr. 12, 80337 München',
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Lindwurmstr. 12, 80337 München',
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
      is_warm_up: false,
      exam_session_id: null,
    },
    {
      id: 'r8888888-8888-4888-8888-888888888888',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_A1,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Zu weit in der Vergangenheit',
      internal_notes: null,
      ai_note: null,
      lesson_date: farPast,
      start_time: '10:00',
      end_time: '10:45',
      duration_min: 45,
      pickup_type: 'home',
      pickup_label: 'Wohnort',
      pickup_address: 'Lindwurmstr. 12, 80337 München',
      dropoff_type: 'home',
      dropoff_label: 'Wohnort',
      dropoff_address: 'Lindwurmstr. 12, 80337 München',
      status: 'completed',
      cancellation_reason: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
      is_warm_up: false,
      exam_session_id: null,
    },
    // Rides for recently archived student (1 past yesterday, 1 future tomorrow)
    {
      id: 'r9999999-9999-4999-8999-999999999991',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_ARCHIVED_RECENT,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Vergangene Abschlussfahrt',
      internal_notes: null,
      ai_note: null,
      lesson_date: yesterday,
      start_time: '12:00',
      end_time: '12:45',
      duration_min: 45,
      pickup_type: 'branch',
      pickup_label: 'Filiale Zentrum',
      pickup_address: 'Marienplatz 2, 80331 München',
      dropoff_type: 'branch',
      dropoff_label: 'Filiale Zentrum',
      dropoff_address: 'Marienplatz 2, 80331 München',
      status: 'completed',
      cancellation_reason: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
      is_warm_up: false,
      exam_session_id: null,
    },
    {
      id: 'r9999999-9999-4999-8999-999999999992',
      school_id: SCHOOL_A,
      branch_id: BRANCH_A1,
      instructor_id: INSTR_A1,
      student_id: STU_ARCHIVED_RECENT,
      vehicle_id: VEH_A1,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_topic: 'Zukünftige Altbuchung',
      internal_notes: null,
      ai_note: null,
      lesson_date: tomorrow,
      start_time: '16:00',
      end_time: '16:45',
      duration_min: 45,
      pickup_type: 'branch',
      pickup_label: 'Filiale Zentrum',
      pickup_address: 'Marienplatz 2, 80331 München',
      dropoff_type: 'branch',
      dropoff_label: 'Filiale Zentrum',
      dropoff_address: 'Marienplatz 2, 80331 München',
      status: 'confirmed',
      cancellation_reason: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
      is_warm_up: false,
      exam_session_id: null,
    },
  ];

  memDb.blocks = [
    {
      id: 'b1111111-1111-4111-8111-111111111111',
      school_id: SCHOOL_A,
      instructor_id: INSTR_A1,
      branch_id: BRANCH_A1,
      block_category: 'theory_class',
      title: 'Theorieunterricht Lektion 7 (Vorfahrt)',
      block_date: tomorrow,
      start_time: '18:00',
      end_time: '19:30',
      buffer_before_min: 15,
      buffer_after_min: 0,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
    },
    {
      id: 'b2222222-2222-4222-8222-222222222222',
      school_id: SCHOOL_A,
      instructor_id: null,
      branch_id: null,
      block_category: 'team_meeting',
      title: 'Dienstbesprechung alle Fahrlehrer',
      block_date: inFiveDays,
      start_time: '07:30',
      end_time: '08:00',
      buffer_before_min: 0,
      buffer_after_min: 0,
      created_at: now,
      updated_at: now,
      ical_sequence: 0,
    },
  ];

  return { today, tomorrow, inFiveDays, yesterday };
}

function makeAuthHeader(user: MemUser): string {
  const token = signJwt({
    sub: user.id,
    role: user.role,
    instructorId: user.instructor_id,
    schoolId: user.school_id,
  });
  return `Bearer ${token}`;
}

describe('v2.13.0 Live iCal / WebCal Calendar Feed (RFC 5545, Privacy, Office Scopes, Security)', () => {
  beforeEach(() => {
    resetAllRateLimitStoresForTest();
    seedFixture();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enables feed with 256-bit token, serves valid RFC-5545 text/calendar with Europe/Berlin VTIMEZONE & <=75B folded lines', async () => {
    const app = await createApp();
    const instructor = memDb.users.find((u) => u.id === INSTR_A1)!;
    const auth = makeAuthHeader(instructor);

    const initRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
    });
    expect(initRes.statusCode).toBe(200);
    const initBody = initRes.json();
    expect(initBody.enabled).toBe(false);
    expect(initBody.httpsUrl).toBeNull();
    expect(initBody.webcalUrl).toBeNull();

    const enableRes = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { enabled: true },
    });
    expect(enableRes.statusCode).toBe(200);
    const enabledBody = enableRes.json();
    expect(enabledBody.enabled).toBe(true);
    expect(enabledBody.httpsUrl).toMatch(
      /^https:\/\/instructorroutepilot-api\.vs-net\.uk\/api\/calendar\/feed\/[A-Za-z0-9_-]{43,}\.ics$/,
    );
    expect(enabledBody.webcalUrl).toBe(enabledBody.httpsUrl.replace(/^https:\/\//, 'webcal://'));

    const token = instructor.ical_feed_token!;
    expect(token.length).toBeGreaterThanOrEqual(43);

    // Fetch public .ics feed WITHOUT Authorization header
    const icsRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${token}.ics`,
    });
    expect(icsRes.statusCode).toBe(200);
    expect(icsRes.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(icsRes.headers['cache-control']).toBe('private, max-age=300');
    expect(icsRes.headers['x-robots-tag']).toBe('noindex, nofollow');

    const rawIcs = icsRes.payload;
    expect(rawIcs.endsWith('\r\n')).toBe(true);
    const rawLines = rawIcs.slice(0, -2).split('\r\n');
    for (const line of rawLines) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }

    const unfolded = unfoldIcs(rawIcs);
    expect(unfolded).toContain('BEGIN:VCALENDAR');
    expect(unfolded).toContain('VERSION:2.0');
    expect(unfolded).toContain('BEGIN:VTIMEZONE\r\nTZID:Europe/Berlin');
    expect(unfolded).toContain('TZNAME:CEST');
    expect(unfolded).toContain('TZNAME:CET');
    // Escaped comma & semicolon in lesson_topic
    expect(unfolded).toContain('Bundesstraße\\; Kurven\\, Überholen & Blickführung');

    // Instructor receives own rides + personal/school blocks, NOT colleague INSTR_A2 ride
    expect(unfolded).toContain('UID:ride-r1111111-1111-4111-8111-111111111111@fahrschulen-routepilot.de');
    expect(unfolded).toContain('UID:block-b1111111-1111-4111-8111-111111111111@fahrschulen-routepilot.de');
    expect(unfolded).toContain('UID:block-b2222222-2222-4222-8222-222222222222@fahrschulen-routepilot.de');
    expect(unfolded).not.toContain('UID:ride-r6666666-6666-4666-8666-666666666666@fahrschulen-routepilot.de');

    // Cancelled ride within 48h shown with STATUS:CANCELLED & [ABGESAGT], >48h & out-of-window hidden
    expect(unfolded).toContain('UID:ride-r3333333-3333-4333-8333-333333333333@fahrschulen-routepilot.de');
    expect(unfolded).toContain('STATUS:CANCELLED');
    expect(unfolded).toContain('[ABGESAGT]');
    expect(unfolded).not.toContain('r4444444-4444-4444-8444-444444444444');
    expect(unfolded).not.toContain('r7777777-7777-4777-8777-777777777777');
    expect(unfolded).not.toContain('r8888888-8888-4888-8888-888888888888');

    // Last accessed timestamp tracked
    expect(instructor.ical_feed_last_accessed_at).not.toBeNull();
    await app.close();
  });

  it('bumps SEQUENCE on update without duplicating UID and enforces student isolation + Ride-Buddy privacy', async () => {
    const app = await createApp();
    const student = memDb.users.find((u) => u.id === STU_A1)!;
    const auth = makeAuthHeader(student);

    // Students cannot enable anonymized privacyMode or office scopes
    const forbiddenPriv = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { privacyMode: 'anonymized' },
    });
    expect(forbiddenPriv.statusCode).toBe(403);

    const enableRes = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { enabled: true },
    });
    expect(enableRes.statusCode).toBe(200);
    const token = student.ical_feed_token!;

    const firstRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${token}.ics`,
    });
    const firstIcs = unfoldIcs(firstRes.payload);

    // Only own rides, NO time blocks, NO internal_notes / ai_note, NO STU_A2 rides
    expect(firstIcs).toContain('UID:ride-r1111111-1111-4111-8111-111111111111@fahrschulen-routepilot.de');
    expect(firstIcs).toContain('SEQUENCE:0');
    expect(firstIcs).not.toContain('block-b1111111');
    expect(firstIcs).not.toContain('SEHR GEHEIME INTERNE NOTIZ');
    expect(firstIcs).not.toContain('KI-Interne Route');
    expect(firstIcs).not.toContain('Einparken Nord');
    expect(firstIcs).toContain('Storno-Frist: Absagen bitte spätestens 36 Std.');
    expect(firstIcs).toContain('BEGIN:VALARM');

    // Ride-Buddy handoff at foreign home redacted, while branch handoff dropoff stays visible
    expect(firstIcs).not.toContain('Sabine Geheimgast');
    expect(firstIcs).not.toContain('Geheimweg 99');
    expect(firstIcs).toContain('Übergabeort (Treffpunkt laut Fahrlehrer)');
    expect(firstIcs).toContain('Filiale Zentrum (Marienplatz 2\\, 80331 München)');

    // Practical exam visible by default; hiding it removes exam VEVENT
    expect(firstIcs).toContain('Praktische Prüfung (TÜV/DEKRA)');
    student.practical_exam_visible_to_student = false;

    // Simulate reschedule update on ride r1 -> SEQUENCE bumps cleanly
    const ride1 = memDb.rides.find((r) => r.id === 'r1111111-1111-4111-8111-111111111111')!;
    ride1.start_time = '10:00';
    ride1.end_time = '11:30';
    ride1.ical_sequence += 1;
    ride1.updated_at = new Date(Date.now() + 60_000);

    const secondRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${token}.ics`,
    });
    const secondIcs = unfoldIcs(secondRes.payload);
    expect(secondIcs).toContain('DTSTART;TZID=Europe/Berlin:');
    expect(secondIcs).toContain('T100000');
    expect(secondIcs).toContain('SEQUENCE:1');
    expect(secondIcs).not.toContain('Praktische Prüfung (TÜV/DEKRA)');

    await app.close();
  });

  it('strips all student names and private addresses when instructor uses anonymized mode', async () => {
    const app = await createApp();
    const instructor = memDb.users.find((u) => u.id === INSTR_A1)!;
    const auth = makeAuthHeader(instructor);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { enabled: true, privacyMode: 'anonymized' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().privacyMode).toBe('anonymized');

    // Regular instructor cannot request school-wide feed
    const forbiddenScope = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { scope: 'school' },
    });
    expect(forbiddenScope.statusCode).toBe(403);

    const res = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${instructor.ical_feed_token}.ics`,
    });
    expect(res.statusCode).toBe(200);
    const ics = unfoldIcs(res.payload);

    expect(ics).toContain('Fahrstunde (Überland) – Fahrzeug V1');
    expect(ics).toContain('LOCATION:Abholort (Datenschutzmodus)');
    expect(ics).toContain('LOCATION:TÜV Süd Ridlerstraße');
    expect(ics).not.toContain('Max Schüler');
    expect(ics).not.toContain('Lindwurmstr. 12');
    expect(ics).not.toContain('Geheimweg 99');
    expect(ics).not.toContain('Sabine Geheimgast');
    await app.close();
  });

  it('supports dispatcher and school_admin office scopes with cross-school tenant isolation', async () => {
    const app = await createApp();
    const disp = memDb.users.find((u) => u.id === DISP_A)!;
    const auth = makeAuthHeader(disp);

    // Dispatcher defaults to school scope
    const initRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
    });
    expect(initRes.statusCode).toBe(200);
    expect(initRes.json().scope).toBe('school');
    expect(initRes.json().canConfigureOfficeScope).toBe(true);
    expect(initRes.json().availableInstructors.length).toBe(3);
    expect(initRes.json().availableBranches.length).toBe(2);

    // Enable school-wide office feed
    await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { enabled: true, scope: 'school' },
    });
    const schoolIcsRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${disp.ical_feed_token}.ics`,
    });
    const schoolIcs = unfoldIcs(schoolIcsRes.payload);
    expect(schoolIcs).toContain('[Anna F.] Max Schüler');
    expect(schoolIcs).toContain('[Ben K.] Sabine Geheimgast');

    // Cross-school instructor & branch filters rejected with 403
    const crossInst = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { scope: 'instructor', filterInstructorId: INSTR_B1 },
    });
    expect(crossInst.statusCode).toBe(403);

    const crossBranch = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { scope: 'branch', filterBranchId: BRANCH_B1 },
    });
    expect(crossBranch.statusCode).toBe(403);

    // Filter to BRANCH_A2 -> only INSTR_A2 ride in BRANCH_A2 appears
    const branchPatch = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { scope: 'branch', filterBranchId: BRANCH_A2 },
    });
    expect(branchPatch.statusCode).toBe(200);
    const branchIcsRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${disp.ical_feed_token}.ics`,
    });
    const branchIcs = unfoldIcs(branchIcsRes.payload);
    expect(branchIcs).toContain('Sabine Geheimgast');
    expect(branchIcs).not.toContain('Max Schüler');

    await app.close();
  });

  it('immediately revokes old URL on token rotation or disable and blocks invalid token brute-force', async () => {
    const app = await createApp();
    const instructor = memDb.users.find((u) => u.id === INSTR_A1)!;
    const auth = makeAuthHeader(instructor);

    await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { enabled: true },
    });
    const oldToken = instructor.ical_feed_token!;

    const rotateRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/feed/rotate-token',
      headers: { authorization: auth },
    });
    expect(rotateRes.statusCode).toBe(200);
    const newToken = instructor.ical_feed_token!;
    expect(newToken).not.toBe(oldToken);

    const oldPoll = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${oldToken}.ics`,
    });
    expect(oldPoll.statusCode).toBe(404);
    expect(oldPoll.headers['cache-control']).toBe('no-store');

    const newPoll = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${newToken}.ics`,
    });
    expect(newPoll.statusCode).toBe(200);

    // Disabling immediately invalidates token
    await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: auth },
      payload: { enabled: false },
    });
    expect(instructor.ical_feed_token).toBeNull();
    const disabledPoll = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${newToken}.ics`,
    });
    expect(disabledPoll.statusCode).toBe(404);

    // Repeated invalid token guesses hit 429 rate limit
    for (let i = 0; i < 18; i += 1) {
      const r = await app.inject({
        method: 'GET',
        url: '/api/calendar/feed/nonexistent_token_value_1234567890123456.ics',
      });
      expect(r.statusCode).toBe(404);
    }
    const throttled = await app.inject({
      method: 'GET',
      url: '/api/calendar/feed/nonexistent_token_value_1234567890123456.ics',
    });
    expect(throttled.statusCode).toBe(429);
    expect(Number(throttled.headers['retry-after'])).toBeGreaterThan(0);

    await app.close();
  });

  it('hides future rides for recently archived students and auto-disables expired archived feeds (410 / cleanup)', async () => {
    const app = await createApp();

    // Recently archived/passed student (5d ago): returns 200 with ONLY past rides, zero future rides
    const recentStu = memDb.users.find((u) => u.id === STU_ARCHIVED_RECENT)!;
    const recentRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${recentStu.ical_feed_token}.ics`,
    });
    expect(recentRes.statusCode).toBe(200);
    const recentIcs = unfoldIcs(recentRes.payload);
    expect(recentIcs).toContain('Vergangene Abschlussfahrt');
    expect(recentIcs).not.toContain('Zukünftige Altbuchung');

    // Archived student cannot re-enable once turned off
    const recentAuth = makeAuthHeader(recentStu);
    await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: recentAuth },
      payload: { enabled: false },
    });
    const reEnableRes = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/feed/settings',
      headers: { authorization: recentAuth },
      payload: { enabled: true },
    });
    expect(reEnableRes.statusCode).toBe(409);

    // Archived > 30 days ago returns 410 on first poll and disables token
    const oldStu = memDb.users.find((u) => u.id === STU_ARCHIVED_OLD)!;
    const oldToken = oldStu.ical_feed_token!;
    const goneRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/feed/${oldToken}.ics`,
    });
    expect(goneRes.statusCode).toBe(410);
    expect(oldStu.ical_feed_enabled).toBe(false);
    expect(oldStu.ical_feed_token).toBeNull();

    // Re-seed expired archived student to test background cleanup sweep
    oldStu.ical_feed_enabled = true;
    oldStu.ical_feed_token = 'expiredCleanupSweepToken1234567890123456';
    const cleanupRes = await cleanupExpiredArchivedStudentCalendarFeeds(30);
    expect(cleanupRes.disabledFeeds).toBe(1);
    expect(oldStu.ical_feed_enabled).toBe(false);
    expect(oldStu.ical_feed_token).toBeNull();

    await app.close();
  });

  it('guards resolvePublicApiBaseUrl against localhost/127.0.0.1 in production and responds HTTP 200 to HEAD feed probes', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevPublicApi = process.env.PUBLIC_API_URL;
    try {
      delete process.env.PUBLIC_API_URL;
      process.env.NODE_ENV = 'production';
      expect(
        resolvePublicApiBaseUrl({
          headers: { host: '127.0.0.1:3000' },
        } as any),
      ).toBe('https://instructorroutepilot-api.vs-net.uk');
      expect(
        resolvePublicApiBaseUrl({
          headers: { host: 'localhost:3000' },
        } as any),
      ).toBe('https://instructorroutepilot-api.vs-net.uk');
      expect(
        resolvePublicApiBaseUrl({
          headers: { host: '127.0.0.1:3000', 'x-forwarded-host': 'instructorroutepilot-api.vs-net.uk' },
        } as any),
      ).toBe('https://instructorroutepilot-api.vs-net.uk');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevPublicApi !== undefined) process.env.PUBLIC_API_URL = prevPublicApi;
      else delete process.env.PUBLIC_API_URL;
    }

    const app = await createApp();
    const stu = memDb.users.find((u) => u.id === STU_ARCHIVED_RECENT)!;
    const headRes = await app.inject({
      method: 'HEAD',
      url: `/api/calendar/feed/${stu.ical_feed_token}.ics`,
    });
    expect(headRes.statusCode).toBe(200);
    expect(String(headRes.headers['content-type'])).toContain('text/calendar');
    await app.close();
  });
});
