import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-schedule-time-blocks!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-schedule-time-blocks!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemUser {
  id: string;
  school_id: string;
  email: string | null;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  instructor_id: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
}

interface MemBranch {
  id: string;
  school_id: string;
  instructor_id: string;
  name: string;
  street: string;
  postal_code: string;
  city: string;
  lat: number | null;
  lng: number | null;
}

interface MemRide {
  id: string;
  school_id: string;
  instructor_id: string;
  student_id: string;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  category: 'regular' | 'overland' | 'highway' | 'night' | 'special_class' | 'practical_exam';
  lesson_date: string;
  start_time: string;
  end_time: string;
  status: string;
}

interface MemTimeBlock {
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
  created_by_user_id: string | null;
  created_at: Date;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const DISPATCHER_ID = '12121212-1212-4121-8121-121212121212';
const INSTR_1_ID = '22222222-2222-4222-8222-222222222222';
const INSTR_2_ID = '33333333-3333-4333-8333-333333333333';
const STU_1_ID = '55555555-5555-4555-8555-555555555555';
const STU_2_ID = '56565656-5656-4565-8565-565656565656';
const BRANCH_MAIN_ID = '77777777-7777-4777-8777-777777777777';
const BRANCH_SOUTH_ID = '78787878-7878-4787-8787-787878787878';
const VEH_1_ID = '88888888-8888-4888-8888-888888888888';

const memDb = {
  users: [] as MemUser[],
  branches: [] as MemBranch[],
  rides: [] as MemRide[],
  timeBlocks: [] as MemTimeBlock[],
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

  // auth middleware user lookup
  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Alpha' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  // resolveSchoolActionContext target user lookup
  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  // resolveSchoolActionContext dispatcher default instructor lookup
  if (
    sql.includes("role IN ('school_admin', 'instructor')") &&
    sql.includes('ORDER BY CASE WHEN role')
  ) {
    const first = memDb.users.find(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'school_admin' || u.role === 'instructor') &&
        u.is_active,
    );
    return { rows: first ? [{ id: first.id }] : [], rowCount: first ? 1 : 0 };
  }

  // route instructor existence verification
  if (sql.startsWith("SELECT id FROM users WHERE id = $1 AND school_id = $2 AND role IN ('school_admin', 'instructor')")) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        x.school_id === String(params[1]) &&
        (x.role === 'school_admin' || x.role === 'instructor'),
    );
    return { rows: u ? [{ id: u.id }] : [], rowCount: u ? 1 : 0 };
  }

  // branch ownership verification
  if (sql.startsWith('SELECT id FROM branches WHERE id = $1')) {
    const b = memDb.branches.find(
      (x) => x.id === String(params[0]) && (x.school_id === String(params[1]) || x.instructor_id === String(params[1])),
    );
    return { rows: b ? [{ id: b.id }] : [], rowCount: b ? 1 : 0 };
  }

  // loadSchoolScheduleTimeBlocks
  if (sql.includes('FROM schedule_time_blocks stb')) {
    const schoolId = String(params[0]);
    const fromDate = params[1] ? String(params[1]) : null;
    const toDate = params[2] ? String(params[2]) : null;
    const instructorId = params[3] ? String(params[3]) : null;
    const includeSchoolWide = params[4] !== false;

    const list = memDb.timeBlocks
      .filter((tb) => tb.school_id === schoolId)
      .filter((tb) => !fromDate || tb.block_date >= fromDate)
      .filter((tb) => !toDate || tb.block_date <= toDate)
      .filter(
        (tb) =>
          !instructorId ||
          tb.instructor_id === instructorId ||
          (includeSchoolWide && tb.instructor_id === null),
      )
      .sort((a, b) =>
        `${a.block_date}_${a.start_time}`.localeCompare(`${b.block_date}_${b.start_time}`),
      )
      .map((tb) => {
        const inst = memDb.users.find((u) => u.id === tb.instructor_id);
        const br = memDb.branches.find((b) => b.id === tb.branch_id);
        const creator = memDb.users.find((u) => u.id === tb.created_by_user_id);
        return {
          ...tb,
          instructor_name: inst?.full_name ?? null,
          branch_name: br?.name ?? null,
          branch_street: br?.street ?? null,
          branch_postal_code: br?.postal_code ?? null,
          branch_city: br?.city ?? null,
          branch_lat: br?.lat ?? null,
          branch_lng: br?.lng ?? null,
          created_by_name: creator?.full_name ?? null,
        };
      });
    return { rows: list, rowCount: list.length };
  }

  // conflicts.ts schedule_time_blocks lookup
  if (sql.includes('FROM schedule_time_blocks WHERE school_id = $1 AND block_date = ANY($2::date[])')) {
    const schoolId = String(params[0]);
    const dates = (params[1] as string[]) ?? [];
    const list = memDb.timeBlocks.filter(
      (tb) => tb.school_id === schoolId && dates.includes(tb.block_date),
    );
    return { rows: list.map((tb) => ({ ...tb })), rowCount: list.length };
  }

  // delete route lookup
  if (sql === 'SELECT id, instructor_id FROM schedule_time_blocks WHERE id = $1 AND school_id = $2 LIMIT 1') {
    const tb = memDb.timeBlocks.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    return {
      rows: tb ? [{ id: tb.id, instructor_id: tb.instructor_id }] : [],
      rowCount: tb ? 1 : 0,
    };
  }

  if (sql.startsWith('INSERT INTO schedule_time_blocks')) {
    const id = nextUuid('c0000000');
    memDb.timeBlocks.push({
      id,
      school_id: String(params[0]),
      instructor_id: (params[1] as string | null) ?? null,
      branch_id: (params[2] as string | null) ?? null,
      block_category: params[3] as MemTimeBlock['block_category'],
      title: String(params[4]),
      block_date: String(params[5]),
      start_time: String(params[6]),
      end_time: String(params[7]),
      buffer_before_min: Number(params[8] ?? 0),
      buffer_after_min: Number(params[9] ?? 0),
      created_by_user_id: (params[10] as string | null) ?? null,
      created_at: new Date(),
    });
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE schedule_time_blocks')) {
    const tb = memDb.timeBlocks.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    if (tb) {
      tb.instructor_id = (params[2] as string | null) ?? null;
      tb.branch_id = (params[3] as string | null) ?? null;
      tb.block_category = params[4] as MemTimeBlock['block_category'];
      tb.title = String(params[5]);
      tb.block_date = String(params[6]);
      tb.start_time = String(params[7]);
      tb.end_time = String(params[8]);
      tb.buffer_before_min = Number(params[9] ?? 0);
      tb.buffer_after_min = Number(params[10] ?? 0);
    }
    return { rows: [], rowCount: tb ? 1 : 0 };
  }

  if (sql === 'DELETE FROM schedule_time_blocks WHERE id = $1 AND school_id = $2') {
    const before = memDb.timeBlocks.length;
    memDb.timeBlocks = memDb.timeBlocks.filter(
      (x) => !(x.id === String(params[0]) && x.school_id === String(params[1])),
    );
    return { rows: [], rowCount: before - memDb.timeBlocks.length };
  }

  // findRidesConflictingWithScheduleTimeBlock
  if (sql.includes('FROM planned_rides r') && sql.includes('AND r.lesson_date = $2::date')) {
    const schoolId = String(params[0]);
    const blockDate = String(params[1]);
    const instructorId = params[2] ? String(params[2]) : null;
    const rows = memDb.rides
      .filter((r) => r.school_id === schoolId && r.lesson_date === blockDate)
      .filter(
        (r) =>
          !['cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show'].includes(
            r.status,
          ),
      )
      .filter((r) => !instructorId || r.instructor_id === instructorId)
      .map((r) => ({
        ...r,
        student_name: memDb.users.find((u) => u.id === r.student_id)?.full_name ?? 'Schüler',
        instructor_name:
          memDb.users.find((u) => u.id === r.instructor_id)?.full_name ?? 'Fahrlehrer',
        vehicle_code: 'SR-A1',
      }));
    return { rows, rowCount: rows.length };
  }

  // conflicts.ts planned_rides check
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
        instructor_name:
          memDb.users.find((u) => u.id === r.instructor_id)?.full_name ?? 'Fahrlehrer',
        student_name: memDb.users.find((u) => u.id === r.student_id)?.full_name ?? 'Schüler',
        vehicle_code: 'SR-A1',
        secondary_vehicle_code: null,
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM vehicle_blocked_periods')) {
    return { rows: [], rowCount: 0 };
  }

  throw new Error(`Unexpected SQL in scheduleTimeBlocks.test: ${sql}`);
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
const { checkRideConflictsTx, ScheduleConflictError } = await import('../services/conflicts.js');
const { computeGapFillerCandidates } = await import('../services/gapFillers.js');
const { buildSchedulingPrompts } = await import('../services/promptBuilder.js');
const { validateSchedulePlan } = await import('../services/validator.js');
const { generateLocalHeuristicPlan } = await import('../services/localOptimizer.js');
const { createAnonymizationSession } = await import('../services/anonymizer.js');
const { evaluateInstructorDayFahrlg, DEFAULT_FAHRLG_COMPLIANCE_CONFIG } = await import(
  '../services/fahrlgCompliance.js'
);

function resetDb() {
  memDb.seq = 1;
  memDb.rides = [];
  memDb.timeBlocks = [];
  memDb.auditEvents = [];
  memDb.users = [
    {
      id: ADMIN_ID,
      school_id: SCHOOL_ID,
      email: 'chef@fahrschule.de',
      role: 'school_admin',
      full_name: 'Chef Admin',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    },
    {
      id: DISPATCHER_ID,
      school_id: SCHOOL_ID,
      email: 'buero@fahrschule.de',
      role: 'dispatcher',
      full_name: 'Büro Zuteiler',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    },
    {
      id: INSTR_1_ID,
      school_id: SCHOOL_ID,
      email: 'max@fahrschule.de',
      role: 'instructor',
      full_name: 'Max Fahrlehrer',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    },
    {
      id: INSTR_2_ID,
      school_id: SCHOOL_ID,
      email: 'lisa@fahrschule.de',
      role: 'instructor',
      full_name: 'Lisa Kollegin',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    },
    {
      id: STU_1_ID,
      school_id: SCHOOL_ID,
      email: 'anna@schueler.de',
      role: 'student',
      full_name: 'Anna Schüler',
      instructor_id: INSTR_1_ID,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    },
    {
      id: STU_2_ID,
      school_id: SCHOOL_ID,
      email: 'ben@schueler.de',
      role: 'student',
      full_name: 'Ben Schüler',
      instructor_id: INSTR_1_ID,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    },
  ];
  memDb.branches = [
    {
      id: BRANCH_MAIN_ID,
      school_id: SCHOOL_ID,
      instructor_id: ADMIN_ID,
      name: 'Filiale Mitte',
      street: 'Stadtplatz 1',
      postal_code: '94315',
      city: 'Straubing',
      lat: 48.8814,
      lng: 12.5739,
    },
    {
      id: BRANCH_SOUTH_ID,
      school_id: SCHOOL_ID,
      instructor_id: ADMIN_ID,
      name: 'Filiale Süd',
      street: 'Ittlinger Str. 80',
      postal_code: '94315',
      city: 'Straubing',
      lat: 48.856,
      lng: 12.592,
    },
  ];
}

function makeBranchFixtures() {
  return [
    {
      id: BRANCH_MAIN_ID,
      instructorId: ADMIN_ID,
      name: 'Filiale Mitte',
      street: 'Stadtplatz 1',
      postalCode: '94315',
      city: 'Straubing',
      lat: 48.8814,
      lng: 12.5739,
      color: '#0f766e',
      isDefaultStart: true,
      isDefaultEnd: true,
      isActive: true,
    },
    {
      id: BRANCH_SOUTH_ID,
      instructorId: ADMIN_ID,
      name: 'Filiale Süd',
      street: 'Ittlinger Str. 80',
      postalCode: '94315',
      city: 'Straubing',
      lat: 48.856,
      lng: 12.592,
      color: '#7c3aed',
      isDefaultStart: false,
      isDefaultEnd: false,
      isActive: true,
    },
  ];
}

function makeVehicleFixture() {
  return {
    id: VEH_1_ID,
    instructorId: INSTR_1_ID,
    code: 'SR-A1',
    label: 'VW Golf Schaltwagen',
    vehicleType: 'car_manual' as const,
    transmission: 'manual' as const,
    compatibleClasses: ['B' as const, 'B197' as const],
    homeLocation: '',
    homeBranchId: BRANCH_MAIN_ID,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  };
}

function makeStudentFixture(
  id: string,
  fullName: string,
  opts: {
    lat?: number;
    lng?: number;
    desired?: number;
    branchId?: string;
    slots?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
  } = {},
) {
  return {
    id,
    instructorId: INSTR_1_ID,
    email: `${id.slice(0, 6)}@schueler.de`,
    hasLogin: true,
    fullName,
    shortCode: id.slice(0, 4).toUpperCase(),
    phone: '+491701234567',
    homeStreet: 'Musterweg 5',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: opts.lat ?? 48.857,
    homeLng: opts.lng ?? 12.591,
    defaultBranchId: opts.branchId ?? BRANCH_SOUTH_ID,
    licenseClass: 'B' as const,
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
    desiredLessonsPerWeek: opts.desired ?? 2,
    lessonDurationMin: 45,
    studentStatus: 'active' as const,
    notes: null,
    isActive: true,
    availabilities: (
      opts.slots ?? [{ dayOfWeek: 4, startTime: '07:00', endTime: '21:00' }]
    ).map((sl, idx) => ({
      id: `av-${id}-${idx}`,
      studentId: id,
      dayOfWeek: sl.dayOfWeek,
      specificDate: null,
      startTime: sl.startTime,
      endTime: sl.endTime,
      pickupOverrideAddress: null,
      isExclusion: false,
      note: null,
    })),
    nextLessonVehicle: {
      transmission: 'manual' as const,
      vehicleId: VEH_1_ID,
      vehicleCode: 'SR-A1',
      vehicleLabel: 'VW Golf Schaltwagen',
      reason: 'Klasse B Standard',
      source: 'class_rule' as const,
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    practicalExamStatus: 'none' as const,
  };
}

function makeWorkRulesFixture(start = '08:00', end = '21:00', bufferMinutes = 0) {
  return {
    instructorId: INSTR_1_ID,
    activeDays: [1, 2, 3, 4, 5],
    startTime: start,
    endTime: end,
    bufferMinutes,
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
}

describe('v2.10.0 flexible weekly schedule time blocks (theory classes)', () => {
  beforeEach(() => {
    resetDb();
  });

  it('enforces REST CRUD, RBAC (instructor vs dispatcher/school_admin), live conflict detection, and prev-week draft copy', async () => {
    const app = await createApp();
    const inst1Token = signJwt({ sub: INSTR_1_ID, role: 'instructor', email: 'max@fahrschule.de' });
    const dispToken = signJwt({ sub: DISPATCHER_ID, role: 'dispatcher', email: 'buero@fahrschule.de' });
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'chef@fahrschule.de' });

    // Existing active ride at 17:15-17:50 for INSTR_1_ID (buffer overlap with 18:00-19:30 + 15m buffer!)
    memDb.rides.push({
      id: 'r1111111-1111-4111-8111-111111111111',
      school_id: SCHOOL_ID,
      instructor_id: INSTR_1_ID,
      student_id: STU_1_ID,
      vehicle_id: VEH_1_ID,
      secondary_vehicle_id: null,
      category: 'regular',
      lesson_date: '2026-12-10',
      start_time: '17:15',
      end_time: '17:50',
      status: 'confirmed',
    });

    // Instructor CANNOT create a school-wide block (instructorId: null) or for another instructor
    const forbiddenSchoolWide = await app.inject({
      method: 'POST',
      url: '/api/schedule-time-blocks',
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: {
        instructorId: null,
        branchId: BRANCH_SOUTH_ID,
        blockCategory: 'theory_class',
        title: 'Fahrschulweiter Theorieabend',
        blockDate: '2026-12-10',
        startTime: '18:00',
        endTime: '19:30',
        bufferBeforeMin: 15,
        bufferAfterMin: 0,
      },
    });
    expect(forbiddenSchoolWide.statusCode).toBe(403);

    const forbiddenOther = await app.inject({
      method: 'POST',
      url: '/api/schedule-time-blocks',
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: {
        instructorId: INSTR_2_ID,
        branchId: BRANCH_SOUTH_ID,
        blockCategory: 'theory_class',
        title: 'Fremder Theorieblock',
        blockDate: '2026-12-10',
        startTime: '18:00',
        endTime: '19:30',
      },
    });
    expect(forbiddenOther.statusCode).toBe(403);

    // Instructor creates own personal theory block -> succeeds & reports buffer conflict with 17:15-17:50 ride
    const createOwnRes = await app.inject({
      method: 'POST',
      url: '/api/schedule-time-blocks',
      headers: { authorization: `Bearer ${inst1Token}` },
      payload: {
        instructorId: INSTR_1_ID,
        branchId: BRANCH_SOUTH_ID,
        blockCategory: 'theory_class',
        title: 'Theorie Lektion 4',
        blockDate: '2026-12-10',
        startTime: '18:00',
        endTime: '19:30',
        bufferBeforeMin: 15,
        bufferAfterMin: 0,
      },
    });
    expect(createOwnRes.statusCode).toBe(201);
    const createdOwnBody = createOwnRes.json();
    expect(createdOwnBody.block.effectiveStartTime).toBe('17:45');
    expect(createdOwnBody.conflictingRides).toHaveLength(1);
    expect(createdOwnBody.conflictingRides[0].overlapType).toBe('buffer');

    // Dispatcher creates a school-wide block on 2026-12-11
    const dispCreateSchoolWide = await app.inject({
      method: 'POST',
      url: '/api/schedule-time-blocks',
      headers: { authorization: `Bearer ${dispToken}` },
      payload: {
        instructorId: null,
        branchId: BRANCH_MAIN_ID,
        blockCategory: 'team_meeting',
        title: 'Fahrschul-Betriebsversammlung',
        blockDate: '2026-12-11',
        startTime: '12:00',
        endTime: '13:00',
        bufferBeforeMin: 0,
        bufferAfterMin: 0,
      },
    });
    expect(dispCreateSchoolWide.statusCode).toBe(201);
    const schoolWideBlockId = dispCreateSchoolWide.json().block.id;

    // Preview copying 2026-12-10..2026-12-11 into next week (2026-12-17..2026-12-18)
    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/schedule-time-blocks/copy-prev-week',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        targetRangeStart: '2026-12-17',
        targetRangeEnd: '2026-12-18',
        mode: 'preview',
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const previewBody = previewRes.json();
    expect(previewBody.draftBlocks).toHaveLength(2);
    expect(previewBody.draftBlocks[0].targetDate).toBe('2026-12-17');
    expect(previewBody.draftBlocks[1].targetDate).toBe('2026-12-18');
    expect(previewBody.createdBlocks).toHaveLength(0);

    // Apply ONLY the first draft (using sourceBlockIds)
    const applyRes = await app.inject({
      method: 'POST',
      url: '/api/schedule-time-blocks/copy-prev-week',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        targetRangeStart: '2026-12-17',
        targetRangeEnd: '2026-12-18',
        mode: 'apply',
        sourceBlockIds: [createdOwnBody.block.id],
      },
    });
    expect(applyRes.statusCode).toBe(200);
    const applyBody = applyRes.json();
    expect(applyBody.createdBlocks).toHaveLength(1);
    expect(applyBody.createdBlocks[0].blockDate).toBe('2026-12-17');
    expect(applyBody.createdBlocks[0].title).toBe('Theorie Lektion 4');

    // Second preview marks already copied block as duplicateInTargetRange
    const secondPreview = await app.inject({
      method: 'POST',
      url: '/api/schedule-time-blocks/copy-prev-week',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        targetRangeStart: '2026-12-17',
        targetRangeEnd: '2026-12-18',
        mode: 'preview',
      },
    });
    const dupDraft = secondPreview
      .json()
      .draftBlocks.find((d: { targetDate: string }) => d.targetDate === '2026-12-17');
    expect(dupDraft.duplicateInTargetRange).toBe(true);

    // Instructor cannot delete dispatcher's school-wide block, admin can
    const instDelSchoolWide = await app.inject({
      method: 'DELETE',
      url: `/api/schedule-time-blocks/${schoolWideBlockId}`,
      headers: { authorization: `Bearer ${inst1Token}` },
    });
    expect(instDelSchoolWide.statusCode).toBe(403);

    const adminDelSchoolWide = await app.inject({
      method: 'DELETE',
      url: `/api/schedule-time-blocks/${schoolWideBlockId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminDelSchoolWide.statusCode).toBe(200);
  });

  it('blocks manual ride creation on overlapping time blocks (409 INSTRUCTOR_CONFLICT) with strict instructor isolation', async () => {
    memDb.timeBlocks.push({
      id: 'tb111111-1111-4111-8111-111111111111',
      school_id: SCHOOL_ID,
      instructor_id: INSTR_1_ID,
      branch_id: BRANCH_SOUTH_ID,
      block_category: 'theory_class',
      title: 'Theorie Abend',
      block_date: '2026-12-10',
      start_time: '18:00',
      end_time: '19:30',
      buffer_before_min: 15,
      buffer_after_min: 10,
      created_by_user_id: INSTR_1_ID,
      created_at: new Date(),
    });

    const mockClient = {
      query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
    } as never;

    // Buffer overlap for INSTR_1_ID (17:15-17:50 hits 17:45-19:40 effective window) -> throws INSTRUCTOR_CONFLICT
    await expect(
      checkRideConflictsTx(mockClient, {
        schoolId: SCHOOL_ID,
        candidates: [
          {
            instructorId: INSTR_1_ID,
            studentId: STU_1_ID,
            vehicleId: VEH_1_ID,
            date: '2026-12-10',
            startTime: '17:15',
            endTime: '17:50',
            status: 'confirmed',
          },
        ],
      }),
    ).rejects.toThrowError(ScheduleConflictError);

    // Same time slot for INSTR_2_ID -> ALLOWED because block belongs only to INSTR_1_ID
    await expect(
      checkRideConflictsTx(mockClient, {
        schoolId: SCHOOL_ID,
        candidates: [
          {
            instructorId: INSTR_2_ID,
            studentId: STU_2_ID,
            vehicleId: VEH_1_ID,
            date: '2026-12-10',
            startTime: '18:15',
            endTime: '19:00',
            status: 'confirmed',
          },
        ],
      }),
    ).resolves.toBeUndefined();

    // School-wide block blocks INSTR_2_ID as well
    memDb.timeBlocks[0].instructor_id = null;
    await expect(
      checkRideConflictsTx(mockClient, {
        schoolId: SCHOOL_ID,
        candidates: [
          {
            instructorId: INSTR_2_ID,
            studentId: STU_2_ID,
            vehicleId: VEH_1_ID,
            date: '2026-12-10',
            startTime: '18:15',
            endTime: '19:00',
            status: 'confirmed',
          },
        ],
      }),
    ).rejects.toThrowError(/Zeitblock/i);
  });

  it('flags timeBlockConflict in gap-filler only when block applies to that instructor', () => {
    const blocks = [
      {
        id: 'tb-inst1',
        schoolId: SCHOOL_ID,
        instructorId: INSTR_1_ID,
        branchId: BRANCH_SOUTH_ID,
        branchName: 'Filiale Süd',
        blockCategory: 'theory_class' as const,
        title: 'Theorie B Lektion 3',
        blockDate: '2026-12-10',
        startTime: '18:00',
        endTime: '19:30',
        bufferBeforeMin: 15,
        bufferAfterMin: 0,
        effectiveStartTime: '17:45',
        effectiveEndTime: '19:30',
        durationMin: 90,
        createdAt: '2026-12-06T10:00:00Z',
      },
    ];

    const stu = makeStudentFixture(STU_1_ID, 'Anna Schüler');
    const hit = computeGapFillerCandidates({
      request: {
        date: '2026-12-10',
        startTime: '17:15',
        endTime: '17:55',
      },
      instructorId: INSTR_1_ID,
      students: [stu],
      schoolLessons: [],
      vehicles: [makeVehicleFixture()],
      branches: makeBranchFixtures(),
      workRules: makeWorkRulesFixture(),
      favoriteStudentIds: [],
      scheduleTimeBlocks: blocks,
    });
    expect(hit.timeBlockConflict?.blockId).toBe('tb-inst1');
    expect(hit.timeBlockConflict?.effectiveStartTime).toBe('17:45');

    const isolatedForColleague = computeGapFillerCandidates({
      request: {
        date: '2026-12-10',
        startTime: '18:00',
        endTime: '18:45',
      },
      instructorId: INSTR_2_ID,
      students: [stu],
      schoolLessons: [],
      vehicles: [makeVehicleFixture()],
      branches: makeBranchFixtures(),
      workRules: makeWorkRulesFixture(),
      favoriteStudentIds: [],
      scheduleTimeBlocks: blocks,
    });
    expect(isolatedForColleague.timeBlockConflict ?? null).toBeNull();
  });

  it('pseudonymizes instructor_unavailable_slots with anchor_branch_id and validates + optimizes around theory blocks without counting them against 495-min FahrlG limit', () => {
    const branches = makeBranchFixtures();
    const vehicles = [makeVehicleFixture()];
    const workRules = makeWorkRulesFixture('07:00', '21:00', 0);

    // 6 students -> up to 11+ units possible across 07:00-17:45 and 19:30-21:00
    const students = [
      makeStudentFixture(STU_1_ID, 'Anna Geheimname', {
        desired: 2,
        slots: [{ dayOfWeek: 4, startTime: '07:00', endTime: '21:00' }],
      }),
      makeStudentFixture(STU_2_ID, 'Ben Zweiter', {
        desired: 2,
        slots: [{ dayOfWeek: 4, startTime: '07:00', endTime: '21:00' }],
      }),
      makeStudentFixture('57575757-5757-4575-8575-575757575757', 'Clara Dritte', {
        desired: 2,
        slots: [{ dayOfWeek: 4, startTime: '07:00', endTime: '21:00' }],
      }),
      makeStudentFixture('58585858-5858-4585-8585-585858585858', 'David Vierter', {
        desired: 2,
        slots: [{ dayOfWeek: 4, startTime: '07:00', endTime: '21:00' }],
      }),
      makeStudentFixture('59595959-5959-4595-8595-595959595959', 'Elena Fuenfte', {
        desired: 2,
        slots: [{ dayOfWeek: 4, startTime: '07:00', endTime: '21:00' }],
      }),
      makeStudentFixture('5a5a5a5a-5a5a-45a5-85a5-5a5a5a5a5a5a', 'Felix Sechster', {
        desired: 2,
        slots: [{ dayOfWeek: 4, startTime: '07:00', endTime: '21:00' }],
      }),
    ];

    const secretTitle = 'Geheimer Theoriekurs XYZ-999';
    const timeBlocks = [
      {
        id: 'tb-ai-1',
        schoolId: SCHOOL_ID,
        instructorId: INSTR_1_ID,
        branchId: BRANCH_SOUTH_ID,
        branchName: 'Filiale Süd',
        blockCategory: 'theory_class' as const,
        title: secretTitle,
        blockDate: '2026-12-10',
        startTime: '18:00',
        endTime: '19:30',
        bufferBeforeMin: 15,
        bufferAfterMin: 0,
        effectiveStartTime: '17:45',
        effectiveEndTime: '19:30',
        durationMin: 90,
        createdAt: '2026-12-06T10:00:00Z',
      },
      {
        id: 'tb-other-colleague',
        schoolId: SCHOOL_ID,
        instructorId: INSTR_2_ID,
        branchId: BRANCH_MAIN_ID,
        blockCategory: 'theory_class' as const,
        title: 'Kollegen Theorie',
        blockDate: '2026-12-10',
        startTime: '10:00',
        endTime: '11:30',
        bufferBeforeMin: 0,
        bufferAfterMin: 0,
        effectiveStartTime: '10:00',
        effectiveEndTime: '11:30',
        durationMin: 90,
        createdAt: '2026-12-06T10:00:00Z',
      },
    ];

    // 1. Prompt pseudonymization & zero raw title/name leak
    const built = buildSchedulingPrompts({
      targetInstructorId: INSTR_1_ID,
      rangeStart: '2026-12-10',
      rangeEnd: '2026-12-10',
      branches,
      vehicles,
      students,
      workRules,
      blockedPeriods: [],
      scheduleTimeBlocks: timeBlocks,
      lockedLessons: [],
      fahrlgConfig: DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
    });
    expect(built.userPrompt).not.toContain(secretTitle);
    expect(built.userPrompt).not.toContain('Anna Geheimname');
    expect(built.userPrompt).not.toContain('Kollegen Theorie');
    expect(built.userPrompt).toContain('"effective_start_time": "17:45"');
    expect(built.userPrompt).toContain('"effective_end_time": "19:30"');
    expect(built.userPrompt).toContain('"anchor_branch_id": "F2"');

    // 2. Validator detects buffer + core conflict with tb-ai-1, ignores 17:00-17:45 before buffer & colleague block
    const issues = validateSchedulePlan(
      [
        {
          id: 'bad-buffer-ride',
          instructorId: INSTR_1_ID,
          studentId: STU_1_ID,
          branchId: BRANCH_SOUTH_ID,
          vehicleId: VEH_1_ID,
          secondaryVehicleId: null,
          transmission: 'manual',
          vehicleCode: 'SR-A1',
          vehicleLabel: 'VW Golf Schaltwagen',
          secondaryVehicleCode: null,
          secondaryVehicleLabel: null,
          category: 'regular',
          date: '2026-12-10',
          startTime: '17:15',
          endTime: '18:00',
          durationMin: 45,
          pickupType: 'home',
          pickupLabel: 'Zuhause',
          pickupAddress: 'Musterweg 5',
          pickupLat: 48.857,
          pickupLng: 12.591,
          dropoffType: 'branch',
          dropoffLabel: 'Filiale Süd',
          dropoffAddress: 'Ittlinger Str. 80',
          dropoffLat: 48.856,
          dropoffLng: 12.592,
          estimatedDeadheadMin: 5,
          estimatedDeadheadKm: 2,
          status: 'confirmed',
          aiNote: null,
          source: 'ai',
        },
        {
          id: 'ok-colleague-slot-ride',
          instructorId: INSTR_1_ID,
          studentId: STU_2_ID,
          branchId: BRANCH_SOUTH_ID,
          vehicleId: VEH_1_ID,
          secondaryVehicleId: null,
          transmission: 'manual',
          vehicleCode: 'SR-A1',
          vehicleLabel: 'VW Golf Schaltwagen',
          secondaryVehicleCode: null,
          secondaryVehicleLabel: null,
          category: 'regular',
          date: '2026-12-10',
          startTime: '10:00',
          endTime: '10:45',
          durationMin: 45,
          pickupType: 'home',
          pickupLabel: 'Zuhause',
          pickupAddress: 'Musterweg 5',
          pickupLat: 48.857,
          pickupLng: 12.591,
          dropoffType: 'home',
          dropoffLabel: 'Zuhause',
          dropoffAddress: 'Musterweg 5',
          dropoffLat: 48.857,
          dropoffLng: 12.591,
          estimatedDeadheadMin: 5,
          estimatedDeadheadKm: 2,
          status: 'confirmed',
          aiNote: null,
          source: 'ai',
        },
      ],
      [],
      {
        branches,
        vehicles,
        students,
        workRules,
        blockedPeriods: [],
        scheduleTimeBlocks: timeBlocks,
        targetInstructorId: INSTR_1_ID,
        rangeStart: '2026-12-10',
        rangeEnd: '2026-12-10',
      },
    );
    const tbIssues = issues.filter((i) => i.code === 'SCHEDULE_TIME_BLOCK_CONFLICT');
    expect(tbIssues).toHaveLength(1);
    expect(tbIssues[0].lessonId).toBe('bad-buffer-ride');

    // 3. Local optimizer avoids 17:45-19:30 AND schedules > 405 practical min (up to 495 min),
    // confirming 90 min theory time does NOT subtract from the 495-min FahrlG practical driving quota
    const session = createAnonymizationSession({
      branches,
      vehicles,
      students,
      lockedLessons: [],
      workRules,
      rangeStart: '2026-12-10',
      rangeEnd: '2026-12-10',
    });
    const plan = generateLocalHeuristicPlan({
      instructorId: INSTR_1_ID,
      targetInstructorId: INSTR_1_ID,
      rangeStart: '2026-12-10',
      rangeEnd: '2026-12-10',
      branches,
      vehicles,
      students,
      workRules,
      blockedPeriods: [],
      scheduleTimeBlocks: timeBlocks,
      lockedLessons: [],
      session,
      fahrlgConfig: DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: false,
        maxBlockUnits: 2,
      },
    });

    expect(plan.lessons.length).toBeGreaterThanOrEqual(5);
    for (const r of plan.lessons) {
      // Must NOT overlap effective window 17:45-19:30
      expect(r.endTime <= '17:45' || r.startTime >= '19:30').toBe(true);
    }

    const totalPracticalMin = plan.lessons.reduce((sum, r) => sum + r.durationMin, 0);
    expect(totalPracticalMin).toBeGreaterThan(405);
    expect(totalPracticalMin).toBeLessThanOrEqual(495);

    const fahrlgEval = evaluateInstructorDayFahrlg({
      instructorId: INSTR_1_ID,
      date: '2026-12-10',
      rides: plan.lessons,
      config: DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
    });
    expect(fahrlgEval.practicalMinutes).toBe(totalPracticalMin);
    expect(fahrlgEval.limitExceeded).toBe(false);
  });
});
