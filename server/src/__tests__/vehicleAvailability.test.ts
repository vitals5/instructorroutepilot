import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-vehicle-availability!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-vehicle-availability!!';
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

interface MemVehicle {
  id: string;
  school_id: string;
  instructor_id: string | null;
  default_instructor_id: string | null;
  code: string;
  label: string;
  vehicle_type: 'car_manual' | 'car_automatic';
  transmission: 'manual' | 'automatic';
  color: string;
  availability_mode: 'unrestricted' | 'scheduled_windows';
  is_active: boolean;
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
  duration_min: number;
  status: string;
}

interface MemAvailRule {
  id: string;
  school_id: string;
  vehicle_id: string;
  instructor_id: string | null;
  rule_kind: 'recurring_pattern' | 'date_override_allow' | 'date_override_deny';
  recurrence_interval_weeks: number;
  anchor_date: string | null;
  weekdays: number[];
  specific_date: string | null;
  start_time: string;
  end_time: string;
  handover_branch_id: string | null;
  handover_special_location_id: string | null;
  handover_location_label: string | null;
  notes: string | null;
  created_by_user_id: string | null;
  created_at: Date;
  updated_at: Date;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_1_ID = '22222222-2222-4222-8222-222222222222';
const INSTR_2_ID = '33333333-3333-4333-8333-333333333333';
const INSTR_3_ID = '44444444-4444-4444-8444-444444444444';
const STU_1_ID = '55555555-5555-4555-8555-555555555555';
const BRANCH_MAIN_ID = '77777777-7777-4777-8777-777777777777';
const VEH_SHARED_ID = '88888888-8888-4888-8888-888888888888';
const VEH_OWNED_ID = '89898989-8989-4898-8989-898989898989';

const memDb = {
  users: [] as MemUser[],
  vehicles: [] as MemVehicle[],
  branches: [] as MemBranch[],
  rides: [] as MemRide[],
  rules: [] as MemAvailRule[],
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

  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith("SELECT id FROM users WHERE id = $1 AND school_id = $2 AND role IN ('school_admin', 'instructor')")) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        x.school_id === String(params[1]) &&
        (x.role === 'school_admin' || x.role === 'instructor'),
    );
    return { rows: u ? [{ id: u.id }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id FROM branches WHERE id = $1')) {
    const b = memDb.branches.find(
      (x) => x.id === String(params[0]) && (x.school_id === String(params[1]) || x.instructor_id === String(params[1])),
    );
    return { rows: b ? [{ id: b.id }] : [], rowCount: b ? 1 : 0 };
  }

  if (sql.includes('FROM vehicles WHERE id = $1 AND (school_id = $2 OR instructor_id = $2)')) {
    const v = memDb.vehicles.find(
      (x) => x.id === String(params[0]) && (x.school_id === String(params[1]) || x.instructor_id === String(params[1])),
    );
    return { rows: v ? [{ ...v }] : [], rowCount: v ? 1 : 0 };
  }

  if (sql === 'UPDATE vehicles SET availability_mode = $1 WHERE id = $2') {
    const v = memDb.vehicles.find((x) => x.id === String(params[1]));
    if (v) v.availability_mode = params[0] as MemVehicle['availability_mode'];
    return { rows: [], rowCount: v ? 1 : 0 };
  }

  if (sql === "UPDATE vehicles SET availability_mode = 'scheduled_windows' WHERE id = $1") {
    const v = memDb.vehicles.find((x) => x.id === String(params[0]));
    if (v) v.availability_mode = 'scheduled_windows';
    return { rows: [], rowCount: v ? 1 : 0 };
  }

  if (sql.startsWith('DELETE FROM vehicle_availability_rules WHERE school_id = $1 AND vehicle_id = $2')) {
    const before = memDb.rules.length;
    memDb.rules = memDb.rules.filter(
      (r) =>
        !(
          r.school_id === String(params[0]) &&
          r.vehicle_id === String(params[1]) &&
          r.rule_kind === 'recurring_pattern'
        ),
    );
    return { rows: [], rowCount: before - memDb.rules.length };
  }

  if (sql === 'DELETE FROM vehicle_availability_rules WHERE id = $1 AND school_id = $2') {
    const before = memDb.rules.length;
    memDb.rules = memDb.rules.filter(
      (r) => !(r.id === String(params[0]) && r.school_id === String(params[1])),
    );
    return { rows: [], rowCount: before - memDb.rules.length };
  }

  if (sql.startsWith('INSERT INTO vehicle_availability_rules')) {
    const id = nextUuid('a0000000');
    const now = new Date();
    const isWizard = sql.includes("'recurring_pattern'") && params.length === 13;
    const isSwap = !isWizard && params.length === 12;

    if (isWizard) {
      memDb.rules.push({
        id,
        school_id: String(params[0]),
        vehicle_id: String(params[1]),
        instructor_id: (params[2] as string | null) ?? null,
        rule_kind: 'recurring_pattern',
        recurrence_interval_weeks: Number(params[3] ?? 2),
        anchor_date: (params[4] as string | null) ?? null,
        weekdays: (params[5] as number[]) ?? [1, 2, 3, 4, 5],
        specific_date: null,
        start_time: String(params[6]),
        end_time: String(params[7]),
        handover_branch_id: (params[8] as string | null) ?? null,
        handover_special_location_id: (params[9] as string | null) ?? null,
        handover_location_label: (params[10] as string | null) ?? null,
        notes: (params[11] as string | null) ?? null,
        created_by_user_id: (params[12] as string | null) ?? null,
        created_at: now,
        updated_at: now,
      });
    } else if (isSwap) {
      const hasStaticAllow = sql.includes("1, NULL, '{}'::int[]");
      if (hasStaticAllow) {
        memDb.rules.push({
          id,
          school_id: String(params[0]),
          vehicle_id: String(params[1]),
          instructor_id: (params[2] as string | null) ?? null,
          rule_kind: params[3] as MemAvailRule['rule_kind'],
          recurrence_interval_weeks: 1,
          anchor_date: null,
          weekdays: [],
          specific_date: (params[4] as string | null) ?? null,
          start_time: String(params[5]),
          end_time: String(params[6]),
          handover_branch_id: (params[7] as string | null) ?? null,
          handover_special_location_id: (params[8] as string | null) ?? null,
          handover_location_label: (params[9] as string | null) ?? null,
          notes: (params[10] as string | null) ?? null,
          created_by_user_id: (params[11] as string | null) ?? null,
          created_at: now,
          updated_at: now,
        });
      }
    } else {
      memDb.rules.push({
        id,
        school_id: String(params[0]),
        vehicle_id: String(params[1]),
        instructor_id: (params[2] as string | null) ?? null,
        rule_kind: params[3] as MemAvailRule['rule_kind'],
        recurrence_interval_weeks: Number(params[4] ?? 1),
        anchor_date: (params[5] as string | null) ?? null,
        weekdays: (params[6] as number[]) ?? [],
        specific_date: (params[7] as string | null) ?? null,
        start_time: String(params[8]),
        end_time: String(params[9]),
        handover_branch_id: (params[10] as string | null) ?? null,
        handover_special_location_id: (params[11] as string | null) ?? null,
        handover_location_label: (params[12] as string | null) ?? null,
        notes: (params[13] as string | null) ?? null,
        created_by_user_id: (params[14] as string | null) ?? null,
        created_at: now,
        updated_at: now,
      });
    }
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE vehicle_availability_rules SET')) {
    const r = memDb.rules.find(
      (x) => x.id === String(params[12]) && x.school_id === String(params[13]),
    );
    if (r) {
      r.instructor_id = (params[0] as string | null) ?? null;
      r.rule_kind = params[1] as MemAvailRule['rule_kind'];
      r.recurrence_interval_weeks = Number(params[2] ?? 1);
      r.anchor_date = (params[3] as string | null) ?? null;
      r.weekdays = (params[4] as number[]) ?? [];
      r.specific_date = (params[5] as string | null) ?? null;
      r.start_time = String(params[6]);
      r.end_time = String(params[7]);
      r.handover_branch_id = (params[8] as string | null) ?? null;
      r.handover_special_location_id = (params[9] as string | null) ?? null;
      r.handover_location_label = (params[10] as string | null) ?? null;
      r.notes = (params[11] as string | null) ?? null;
      r.updated_at = new Date();
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  // PUT/DELETE single rule lookup
  if (sql.includes('FROM vehicle_availability_rules r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.id = $1 AND r.school_id = $2')) {
    const r = memDb.rules.find((x) => x.id === String(params[0]) && x.school_id === String(params[1]));
    if (!r) return { rows: [], rowCount: 0 };
    const v = memDb.vehicles.find((x) => x.id === r.vehicle_id);
    return {
      rows: [
        {
          ...r,
          veh_instructor_id: v?.instructor_id ?? null,
          veh_default_instructor_id: v?.default_instructor_id ?? null,
          availability_mode: v?.availability_mode ?? 'unrestricted',
        },
      ],
      rowCount: 1,
    };
  }

  // loadSchoolVehicleAvailabilityRules
  if (sql.includes('FROM vehicle_availability_rules r JOIN vehicles v ON v.id = r.vehicle_id') && !sql.includes('WHERE r.id = $1')) {
    const schoolId = String(params[0]);
    const vehicleId = params[1] ? String(params[1]) : null;
    const instructorId = params[2] ? String(params[2]) : null;
    const rows = memDb.rules
      .filter((r) => r.school_id === schoolId)
      .filter((r) => !vehicleId || r.vehicle_id === vehicleId)
      .filter((r) => !instructorId || r.instructor_id === instructorId || r.instructor_id === null)
      .map((r) => {
        const v = memDb.vehicles.find((x) => x.id === r.vehicle_id);
        const inst = memDb.users.find((x) => x.id === r.instructor_id);
        const br = memDb.branches.find((x) => x.id === r.handover_branch_id);
        const cu = memDb.users.find((x) => x.id === r.created_by_user_id);
        return {
          ...r,
          vehicle_code: v?.code ?? null,
          vehicle_label: v?.label ?? null,
          vehicle_type: v?.vehicle_type ?? null,
          vehicle_color: v?.color ?? null,
          instructor_name: inst?.full_name ?? null,
          handover_branch_name: br?.name ?? null,
          handover_special_location_name: null,
          created_by_name: cu?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  // findRidesConflictingWithAvailabilityChange
  if (sql.includes('FROM planned_rides pr') && sql.includes('(pr.vehicle_id = $2::uuid OR pr.secondary_vehicle_id = $2::uuid)')) {
    const schoolId = String(params[0]);
    const vehicleId = String(params[1]);
    const minDate = String(params[2]);
    const maxDate = String(params[3]);
    const rows = memDb.rides
      .filter((r) => r.school_id === schoolId)
      .filter((r) => r.vehicle_id === vehicleId || r.secondary_vehicle_id === vehicleId)
      .filter((r) => r.lesson_date >= minDate && r.lesson_date <= maxDate)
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
        license_class: memDb.users.find((u) => u.id === r.student_id)?.license_class ?? 'B',
      }));
    return { rows, rowCount: rows.length };
  }

  throw new Error(`Unexpected SQL in vehicleAvailability.test: ${sql}`);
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
  checkVehicleSlotAvailability,
  doesRecurringRuleMatchDate,
  findNextAvailableDateForVehicle,
  getEffectiveVehicleAllowedWindowsForDate,
  vehicleAvailabilityToExternalBusySlots,
} = await import('../services/vehicleAvailability.js');
const { computeGapFillerCandidates } = await import('../services/gapFillers.js');
const { buildSchedulingPrompts } = await import('../services/promptBuilder.js');
const { validateSchedulePlan } = await import('../services/validator.js');
const { generateLocalHeuristicPlan } = await import('../services/localOptimizer.js');
const { createAnonymizationSession } = await import('../services/anonymizer.js');

function resetDb() {
  memDb.seq = 1;
  memDb.rules = [];
  memDb.rides = [];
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
      id: INSTR_3_ID,
      school_id: SCHOOL_ID,
      email: 'otto@fahrschule.de',
      role: 'instructor',
      full_name: 'Otto Kollege',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    },
    {
      id: STU_1_ID,
      school_id: SCHOOL_ID,
      email: 'schueler@fahrschule.de',
      role: 'student',
      full_name: 'Anna Prüfling',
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
      instructor_id: INSTR_1_ID,
      name: 'Filiale Mitte',
      street: 'Hauptstraße 1',
      postal_code: '94315',
      city: 'Straubing',
      lat: 48.881,
      lng: 12.573,
    },
  ];
  memDb.vehicles = [
    {
      id: VEH_SHARED_ID,
      school_id: SCHOOL_ID,
      instructor_id: null,
      default_instructor_id: INSTR_1_ID,
      code: 'SR-S1',
      label: 'VW Golf Schaltwagen',
      vehicle_type: 'car_manual',
      transmission: 'manual',
      color: '#0f766e',
      availability_mode: 'unrestricted',
      is_active: true,
    },
    {
      id: VEH_OWNED_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_1_ID,
      default_instructor_id: INSTR_1_ID,
      code: 'SR-OWN',
      label: 'Max Schaltwagen',
      vehicle_type: 'car_manual',
      transmission: 'manual',
      color: '#2563eb',
      availability_mode: 'scheduled_windows',
      is_active: true,
    },
  ];
}

function makeAuthHeader(userId: string) {
  const u = memDb.users.find((x) => x.id === userId)!;
  return {
    authorization: `Bearer ${signJwt({
      sub: u.id,
      role: u.role,
      email: u.email || 'user@test.de',
      schoolId: u.school_id,
    })}`,
  };
}

describe('v2.12.0 Vehicle Availability Windows, AI, Gap-Filler & Routes', () => {
  beforeEach(() => {
    resetDb();
  });

  const sampleBranch = {
    id: BRANCH_MAIN_ID,
    instructorId: INSTR_1_ID,
    name: 'Mitte',
    street: 'Hauptstraße 1',
    postalCode: '94315',
    city: 'Straubing',
    lat: 48.881,
    lng: 12.573,
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  };

  const sampleRules = [
    {
      id: 'rule-a',
      schoolId: SCHOOL_ID,
      vehicleId: VEH_SHARED_ID,
      instructorId: INSTR_1_ID,
      instructorName: 'Max Fahrlehrer',
      ruleKind: 'recurring_pattern' as const,
      recurrenceIntervalWeeks: 2,
      anchorDate: '2026-12-07', // KW 50
      weekdays: [1, 2, 3, 4, 5],
      specificDate: null,
      startTime: '08:00',
      endTime: '18:00',
      handoverBranchId: null,
      handoverBranchName: null,
      handoverSpecialLocationId: null,
      handoverSpecialLocationName: null,
      handoverLocationLabel: null,
      notes: null,
      createdByUserId: ADMIN_ID,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'rule-b',
      schoolId: SCHOOL_ID,
      vehicleId: VEH_SHARED_ID,
      instructorId: INSTR_2_ID,
      instructorName: 'Lisa Kollegin',
      ruleKind: 'recurring_pattern' as const,
      recurrenceIntervalWeeks: 2,
      anchorDate: '2026-11-30', // KW 49
      weekdays: [1, 2, 3, 4, 5],
      specificDate: null,
      startTime: '08:00',
      endTime: '18:00',
      handoverBranchId: null,
      handoverBranchName: null,
      handoverSpecialLocationId: null,
      handoverSpecialLocationName: null,
      handoverLocationLabel: null,
      notes: null,
      createdByUserId: ADMIN_ID,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  const baseVehicleDto = {
    id: VEH_SHARED_ID,
    schoolId: SCHOOL_ID,
    instructorId: null,
    defaultInstructorId: INSTR_1_ID,
    code: 'SR-S1',
    label: 'Golf Schalter',
    vehicleType: 'car_manual' as const,
    transmission: 'manual' as const,
    compatibleClasses: ['B' as const, 'B197' as const],
    homeLocation: 'Filiale Mitte',
    homeBranchId: BRANCH_MAIN_ID,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
    availabilityMode: 'scheduled_windows' as const,
  };

  const baseWorkRules = {
    instructorId: INSTR_1_ID,
    activeDays: [1, 2, 3, 4, 5],
    startTime: '08:00',
    endTime: '18:00',
    daySchedules: {
      mon: { enabled: true, start: '08:00', end: '18:00' },
      tue: { enabled: true, start: '08:00', end: '18:00' },
      wed: { enabled: true, start: '08:00', end: '18:00' },
      thu: { enabled: true, start: '08:00', end: '18:00' },
      fri: { enabled: true, start: '08:00', end: '18:00' },
      sat: { enabled: false, start: '09:00', end: '13:00' },
      sun: { enabled: false, start: '09:00', end: '13:00' },
    },
    lunchBreakEnabled: false,
    lunchStart: '12:00',
    lunchEnd: '12:45',
    bufferMinutes: 0,
    vehicleSwitchBufferMinutes: 15,
    defaultLessonDurationMin: 45,
    federalState: 'BY' as const,
    b197ManualFromLesson: 1,
    b197ManualLessonCount: 10,
  };

  const baseStudent = {
    id: STU_1_ID,
    instructorId: INSTR_1_ID,
    email: 'anna@test.de',
    hasLogin: false,
    fullName: 'Anna Prüfling',
    shortCode: 'AP',
    phone: null,
    homeStreet: 'Bahnhofstraße 5',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.879,
    homeLng: 12.578,
    licenseClass: 'B' as const,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    completedLessonsCount: 0,
    completedRegularUnits: 0,
    completedOverlandUnits: 0,
    completedHighwayUnits: 0,
    completedNightUnits: 0,
    completedSpecialUnits: 0,
    b197SwitchAtLesson: null,
    vehicleOverrideId: null,
    secondaryVehicleOverrideId: null,
    transmissionOverride: null,
    studentStatus: 'active' as const,
    trainingStatus: 'active' as const,
    notes: null,
    isActive: true,
    nextLessonNumber: 1,
    nextLessonTransmission: 'manual' as const,
    nextLessonVehicle: {
      vehicleId: VEH_SHARED_ID,
      vehicleCode: 'SR-S1',
      transmission: 'manual' as const,
      reason: 'Schaltwagen',
    },
    requiredSpecialUnits: {
      overland: 5,
      highway: 4,
      night: 3,
      specialClass: 0,
    },
    availabilities: [
      {
        id: 'av-1',
        studentId: STU_1_ID,
        weekday: 'tue' as const,
        specificDate: null,
        startTime: '08:00',
        endTime: '17:00',
        isExclusion: false,
        pickupLocationType: 'home' as const,
        pickupLocationId: null,
        pickupLocationLabel: 'Zuhause',
        dropoffLocationType: 'home' as const,
        dropoffLocationId: null,
        dropoffLocationLabel: 'Zuhause',
      },
    ],
  };

  it('engine converts unavailable windows without spurious start-of-day handover coordinates', () => {
    // 2026-12-08 (Tuesday KW 50): Max has 08:00-18:00 -> unavailable 00:00-08:00 & 18:00-23:59
    const busySlots = vehicleAvailabilityToExternalBusySlots({
      vehicles: [baseVehicleDto],
      rules: sampleRules,
      instructorId: INSTR_1_ID,
      branches: [sampleBranch],
      rangeStart: '2026-12-08',
      rangeEnd: '2026-12-08',
    });
    expect(busySlots.length).toBe(2);
    expect(busySlots[0].startTime).toBe('00:00');
    expect(busySlots[0].endTime).toBe('08:00');
    expect(busySlots[0].dropoffBranchId).toBeNull();
    expect(busySlots[0].dropoffLat).toBeNull();
    expect(busySlots[0].availabilityRuleId).toBeTruthy();

    // Validator should allow 08:00-09:30 with zero false handover errors,
    // while flagging 19:00-20:30 as VEHICLE_NOT_ASSIGNED_CONFLICT
    const validIssues = validateSchedulePlan(
      [
        {
          id: 'ai-ok',
          instructorId: INSTR_1_ID,
          studentId: STU_1_ID,
          branchId: BRANCH_MAIN_ID,
          vehicleId: VEH_SHARED_ID,
          vehicleCode: 'SR-S1',
          transmission: 'manual',
          category: 'regular',
          date: '2026-12-08',
          startTime: '08:00',
          endTime: '09:30',
          durationMin: 90,
          pickupType: 'home',
          pickupLabel: 'Zuhause',
          pickupAddress: 'Bahnhofstraße 5, 94315 Straubing',
          pickupLat: 48.879,
          pickupLng: 12.578,
          dropoffType: 'home',
          dropoffLabel: 'Zuhause',
          dropoffAddress: 'Bahnhofstraße 5, 94315 Straubing',
          dropoffLat: 48.879,
          dropoffLng: 12.578,
          estimatedDeadheadMin: 5,
          estimatedDeadheadKm: 2,
          status: 'draft',
          aiNote: null,
          source: 'ai',
        },
        {
          id: 'ai-bad',
          instructorId: INSTR_1_ID,
          studentId: STU_1_ID,
          branchId: BRANCH_MAIN_ID,
          vehicleId: VEH_SHARED_ID,
          vehicleCode: 'SR-S1',
          transmission: 'manual',
          category: 'regular',
          date: '2026-12-08',
          startTime: '18:30',
          endTime: '20:00',
          durationMin: 90,
          pickupType: 'home',
          pickupLabel: 'Zuhause',
          pickupAddress: 'Bahnhofstraße 5, 94315 Straubing',
          pickupLat: 48.879,
          pickupLng: 12.578,
          dropoffType: 'home',
          dropoffLabel: 'Zuhause',
          dropoffAddress: 'Bahnhofstraße 5, 94315 Straubing',
          dropoffLat: 48.879,
          dropoffLng: 12.578,
          estimatedDeadheadMin: 5,
          estimatedDeadheadKm: 2,
          status: 'draft',
          aiNote: null,
          source: 'ai',
        },
      ],
      [],
      {
        branches: [sampleBranch],
        vehicles: [baseVehicleDto],
        students: [baseStudent],
        workRules: baseWorkRules,
        blockedPeriods: [],
        rangeStart: '2026-12-08',
        rangeEnd: '2026-12-08',
        targetInstructorId: INSTR_1_ID,
        externalVehicleBusySlots: busySlots,
      },
    );

    expect(validIssues.some((i) => i.lessonId === 'ai-ok' && i.code === 'VEHICLE_HANDOVER_CONFLICT')).toBe(false);
    expect(
      validIssues.some(
        (i) => i.lessonId === 'ai-bad' && i.code === 'VEHICLE_NOT_ASSIGNED_CONFLICT' && i.severity === 'error',
      ),
    ).toBe(true);
  });

  it('gap-filler excludes unassigned scheduled_windows vehicles', () => {
    // 2026-12-01 is KW 49 -> assigned to Lisa (INSTR_2_ID), NOT Max (INSTR_1_ID)
    const gf = computeGapFillerCandidates({
      request: {
        date: '2026-12-01',
        startTime: '09:00',
        endTime: '10:30',
        vehicleId: VEH_SHARED_ID,
      },
      instructorId: INSTR_1_ID,
      students: [baseStudent],
      schoolLessons: [],
      vehicles: [baseVehicleDto],
      branches: [sampleBranch],
      workRules: baseWorkRules,
      favoriteStudentIds: [],
      vehicleAvailabilityRules: sampleRules,
    });
    expect(gf.candidates.length).toBe(0);
  });

  it('local optimizer blocks unassigned KW 49 manual car and explains next available KW 50 for Class B/B197', () => {
    const busy = vehicleAvailabilityToExternalBusySlots({
      vehicles: [baseVehicleDto],
      rules: sampleRules,
      instructorId: INSTR_1_ID,
      branches: [sampleBranch],
      rangeStart: '2026-11-30',
      rangeEnd: '2026-12-04',
    });
    const session = createAnonymizationSession({
      targetInstructorId: INSTR_1_ID,
      branches: [sampleBranch],
      vehicles: [baseVehicleDto],
      students: [baseStudent],
      workRules: baseWorkRules,
      lockedLessons: [],
    });

    const prompts = buildSchedulingPrompts({
      targetInstructorId: INSTR_1_ID,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
      branches: [sampleBranch],
      vehicles: [baseVehicleDto],
      students: [baseStudent],
      workRules: baseWorkRules,
      blockedPeriods: [],
      vehicleAvailabilityRules: sampleRules,
      lockedLessons: [],
      externalVehicleBusySlots: busy,
    });
    expect(prompts.userPrompt).toContain('vehicle_allowed_windows');
    expect(prompts.userPrompt).not.toContain('Anna Prüfling');

    const plan = generateLocalHeuristicPlan({
      instructorId: INSTR_1_ID,
      targetInstructorId: INSTR_1_ID,
      rangeStart: '2026-11-30',
      rangeEnd: '2026-12-04', // KW 49 (Lisa's week!)
      branches: [sampleBranch],
      vehicles: [baseVehicleDto],
      students: [baseStudent],
      workRules: baseWorkRules,
      blockedPeriods: [],
      vehicleAvailabilityRules: sampleRules,
      lockedLessons: [],
      externalVehicleBusySlots: busy,
      session,
    });

    expect(plan.lessons.length).toBe(0);
    expect(plan.unscheduled.length).toBe(1);
    expect(plan.unscheduled[0].reason).toContain('KW 50');
    expect(plan.unscheduled[0].reason).toContain('07.12.2026');
  });

  it('runs alternating wizard, atomic colleague swap, conflict check and RBAC enforcement via HTTP routes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T09:00:00.000Z'));
    const app = await createApp();

    try {
      // Seed an active ride for Lisa in Max's week (2026-12-08 = KW 50) to verify conflict detection
    memDb.rides.push({
      id: nextUuid('d0000000'),
      school_id: SCHOOL_ID,
      instructor_id: INSTR_2_ID,
      student_id: STU_1_ID,
      vehicle_id: VEH_SHARED_ID,
      secondary_vehicle_id: null,
      category: 'regular',
      lesson_date: '2026-12-08',
      start_time: '10:00',
      end_time: '11:30',
      duration_min: 90,
      status: 'confirmed',
    });

    // 1. Apply 2-week alternating wizard as Max (who is default_instructor_id on VEH_SHARED_ID)
    const wizRes = await app.inject({
      method: 'POST',
      url: '/api/vehicle-availability/alternating-wizard',
      headers: makeAuthHeader(INSTR_1_ID),
      payload: {
        vehicleId: VEH_SHARED_ID,
        instructorAId: INSTR_1_ID,
        instructorBId: INSTR_2_ID,
        anchorDate: '2026-12-07', // KW 50
        weekdays: [1, 2, 3, 4, 5],
        startTime: '08:00',
        endTime: '18:00',
        intervalWeeks: 2,
      },
    });
    expect(wizRes.statusCode).toBe(201);
    const wizBody = wizRes.json();
    expect(wizBody.availabilityMode).toBe('scheduled_windows');
    expect(wizBody.previewWeeksA).toEqual([50, 52, 1]);
    expect(wizBody.previewWeeksB).toEqual([51, 53, 2]);
    expect(wizBody.conflictingRides).toHaveLength(1);
    expect(wizBody.conflictingRides[0].conflictReason).toBe('assigned_to_colleague');

    // 2. GET rules
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/vehicle-availability?vehicleId=${VEH_SHARED_ID}`,
      headers: makeAuthHeader(INSTR_2_ID),
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().rules.length).toBe(2);

    // 3. Atomic swap on 2026-12-08 (10:00-12:00 Max gives to Lisa -> resolves Lisa's ride conflict!)
    const swapRes = await app.inject({
      method: 'POST',
      url: '/api/vehicle-availability',
      headers: makeAuthHeader(INSTR_1_ID),
      payload: {
        vehicleId: VEH_SHARED_ID,
        instructorId: INSTR_1_ID,
        ruleKind: 'date_override_deny',
        specificDate: '2026-12-08',
        startTime: '10:00',
        endTime: '12:00',
        swapWithInstructorId: INSTR_2_ID,
      },
    });
    expect(swapRes.statusCode).toBe(201);
    const swapBody = swapRes.json();
    expect(swapBody.rules.length).toBe(4);
    expect(swapBody.conflictingRides.length).toBe(0);

    // 4. POST /api/vehicle-availability/check-conflicts when deleting Lisa's allow override
    const lisaAllowRule = memDb.rules.find(
      (r) => r.instructor_id === INSTR_2_ID && r.rule_kind === 'date_override_allow',
    )!;
    const chkRes = await app.inject({
      method: 'POST',
      url: '/api/vehicle-availability/check-conflicts',
      headers: makeAuthHeader(ADMIN_ID),
      payload: {
        vehicleId: VEH_SHARED_ID,
        mode: 'scheduled_windows',
        deleteRuleId: lisaAllowRule.id,
      },
    });
    expect(chkRes.statusCode).toBe(200);
    expect(chkRes.json().conflictingRides).toHaveLength(1);

    // 5. PUT update + DELETE cleanup on a rule
    const ruleIdByLisa = memDb.rules.find((r) => r.instructor_id === INSTR_2_ID)!.id;
    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/vehicle-availability/${ruleIdByLisa}`,
      headers: makeAuthHeader(ADMIN_ID),
      payload: { notes: 'Übernahme Filiale Mitte' },
    });
    expect(putRes.statusCode).toBe(200);

    // 6. RBAC: Uninvolved instructor INSTR_3_ID cannot modify/delete Max's rule on Max's owned vehicle
    const ruleIdByMax = memDb.rules.find((r) => r.instructor_id === INSTR_1_ID)!.id;
    const rbacRes = await app.inject({
      method: 'DELETE',
      url: `/api/vehicle-availability/${ruleIdByMax}`,
      headers: makeAuthHeader(INSTR_3_ID),
    });
    expect(rbacRes.statusCode).toBe(403);

    // 7. DELETE rule as owner
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/vehicle-availability/${ruleIdByMax}`,
      headers: makeAuthHeader(INSTR_1_ID),
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().rules.length).toBe(3);

    // 8. Switch back to unrestricted mode as Admin
    const modeRes = await app.inject({
      method: 'PATCH',
      url: `/api/vehicles/${VEH_SHARED_ID}/availability-mode`,
      headers: makeAuthHeader(ADMIN_ID),
      payload: { availabilityMode: 'unrestricted' },
    });
    expect(modeRes.statusCode).toBe(200);
    expect(modeRes.json().availabilityMode).toBe('unrestricted');
    expect(modeRes.json().conflictingRides).toEqual([]);
    } finally {
      await app.close();
      vi.useRealTimers();
    }
  });

  it('checks UTC-safe recurring match utility cleanly', () => {
    expect(
      doesRecurringRuleMatchDate(sampleRules[0], '2026-12-21'), // KW 52
    ).toBe(true);
    expect(
      getEffectiveVehicleAllowedWindowsForDate({
        vehicle: baseVehicleDto,
        rules: sampleRules,
        instructorId: INSTR_1_ID,
        dateIso: '2026-12-21',
      }),
    ).toHaveLength(1);
    const slotCheck = checkVehicleSlotAvailability({
      vehicle: baseVehicleDto,
      rules: sampleRules,
      instructorId: INSTR_2_ID,
      dateIso: '2026-12-08',
      startTime: '09:00',
      endTime: '10:30',
    });
    expect(slotCheck.available).toBe(false);
    expect(slotCheck.assignedInstructorName).toBe('Max Fahrlehrer');
    const next = findNextAvailableDateForVehicle({
      vehicle: baseVehicleDto,
      rules: sampleRules,
      instructorId: INSTR_1_ID,
      afterDateIso: '2026-12-01',
    });
    expect(next?.isoWeek).toBe(50);
  });
});
