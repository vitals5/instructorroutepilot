import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-special-ride-chains!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-special-ride-chains!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_ID = '22222222-2222-4222-8222-222222222222';
const STU_1_ID = '33333333-3333-4333-8333-333333333333';
const STU_2_ID = '44444444-4444-4444-8444-444444444444';
const BRANCH_1_ID = '55555555-5555-4555-8555-555555555555';
const VEH_1_ID = '66666666-6666-4666-8666-666666666666';

const FIXED_BY_HOLIDAYS = new Set([
  '01-01',
  '01-06',
  '05-01',
  '08-15',
  '10-03',
  '11-01',
  '12-25',
  '12-26',
]);

function pickFutureNonHolidayTuesdayIso(): string {
  const dt = new Date();
  dt.setUTCHours(12, 0, 0, 0);
  dt.setUTCDate(dt.getUTCDate() + 14);
  for (let i = 0; i < 60; i += 1) {
    const iso = dt.toISOString().slice(0, 10);
    if (dt.getUTCDay() === 2 && !FIXED_BY_HOLIDAYS.has(iso.slice(5))) {
      return iso;
    }
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return dt.toISOString().slice(0, 10);
}

const FUTURE_TUESDAY_ISO = pickFutureNonHolidayTuesdayIso();

interface MemSchool {
  id: string;
  name: string;
  address: string;
  overland_preferred_units: number;
  highway_preferred_units: number;
  night_preferred_units: number;
  special_ride_chain_mode: 'prefer_bundled' | 'strict_bundled';
  enforce_fahrlg_limit: boolean;
  max_daily_practical_minutes: number;
  fahrlg_enforcement_mode: 'strict_block' | 'warn_only';
  count_practical_exams_in_495_limit: boolean;
  mandatory_break_after_minutes: number;
  mandatory_break_duration_minutes: number;
  mandatory_break_long_after_minutes: number;
  mandatory_break_long_duration_minutes: number;
  night_ride_rule_mode: 'after_civil_dusk' | 'after_sunset';
  night_ride_offset_minutes: number;
  created_at: Date;
}

const memDb = {
  school: null as unknown as MemSchool,
  users: [] as Record<string, unknown>[],
  branches: [] as Record<string, unknown>[],
  vehicles: [] as Record<string, unknown>[],
  workRules: [] as Record<string, unknown>[],
  availabilities: [] as Record<string, unknown>[],
  rides: [] as Record<string, unknown>[],
  auditLogs: [] as Array<{ eventType: string; details: unknown }>,
};

function resetMemDb() {
  memDb.school = {
    id: SCHOOL_ID,
    name: 'Fahrschule Straubing Test',
    address: 'Stadtgraben 1, 94315 Straubing',
    overland_preferred_units: 2,
    highway_preferred_units: 2,
    night_preferred_units: 2,
    special_ride_chain_mode: 'prefer_bundled',
    enforce_fahrlg_limit: true,
    max_daily_practical_minutes: 495,
    fahrlg_enforcement_mode: 'strict_block',
    count_practical_exams_in_495_limit: true,
    mandatory_break_after_minutes: 360,
    mandatory_break_duration_minutes: 30,
    mandatory_break_long_after_minutes: 540,
    mandatory_break_long_duration_minutes: 45,
    night_ride_rule_mode: 'after_civil_dusk',
    night_ride_offset_minutes: 0,
    created_at: new Date(),
  };

  memDb.users = [
    {
      id: ADMIN_ID,
      school_id: SCHOOL_ID,
      email: 'leitung@fahrschule.de',
      role: 'school_admin',
      full_name: 'Sabine Leitung',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      session_version: 1,
    },
    {
      id: INSTR_ID,
      school_id: SCHOOL_ID,
      email: 'lukas@fahrschule.de',
      role: 'instructor',
      full_name: 'Lukas Fahrlehrer',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      session_version: 1,
    },
    {
      id: STU_1_ID,
      school_id: SCHOOL_ID,
      email: 'luca@schueler.de',
      role: 'student',
      full_name: 'Luca Berger',
      instructor_id: INSTR_ID,
      license_class: 'B',
      home_street: 'Bahnhofstr. 12',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.882,
      home_lng: 12.575,
      default_branch_id: BRANCH_1_ID,
      completed_lessons_count: 6,
      completed_regular_units: 6,
      completed_overland_units: 2, // 3 overland units remaining
      completed_highway_units: 3, // 1 highway unit remaining
      completed_night_units: 0,
      completed_special_units: 0,
      b197_switch_at_lesson: null,
      desired_lessons_per_week: 2,
      lesson_duration_min: 45,
      student_status: 'active',
      account_status: 'active',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      session_version: 1,
    },
    {
      id: STU_2_ID,
      school_id: SCHOOL_ID,
      email: 'hannah@schueler.de',
      role: 'student',
      full_name: 'Hannah Seidl',
      instructor_id: INSTR_ID,
      license_class: 'B',
      home_street: 'Donaustr. 8',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.885,
      home_lng: 12.579,
      default_branch_id: BRANCH_1_ID,
      completed_lessons_count: 4,
      completed_regular_units: 4,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      b197_switch_at_lesson: null,
      desired_lessons_per_week: 2,
      lesson_duration_min: 45,
      student_status: 'active',
      account_status: 'active',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      session_version: 1,
    },
  ];

  memDb.branches = [
    {
      id: BRANCH_1_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_ID,
      name: 'Zentrum',
      street: 'Stadtgraben 1',
      postal_code: '94315',
      city: 'Straubing',
      lat: 48.8812,
      lng: 12.5736,
      color: '#0f766e',
      is_default_start: true,
      is_default_end: true,
      is_active: true,
    },
  ];

  memDb.vehicles = [
    {
      id: VEH_1_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_ID,
      default_instructor_id: INSTR_ID,
      code: 'SR-RP 10',
      label: 'VW Golf (Schalter)',
      vehicle_type: 'car_manual',
      transmission: 'manual',
      compatible_classes: ['B', 'B197', 'BE'],
      home_location: 'Zentrum',
      home_branch_id: BRANCH_1_ID,
      used_privately: false,
      is_default_for_transmission: true,
      is_active: true,
      color: '#0f766e',
    },
  ];

  memDb.workRules = [
    {
      instructor_id: INSTR_ID,
      active_days: [1, 2, 3, 4, 5],
      start_time: '08:00',
      end_time: '19:30',
      buffer_minutes: 10,
      vehicle_switch_buffer_minutes: 20,
      default_lesson_duration_min: 45,
      federal_state: 'BY',
      enable_external_routing: false,
    },
  ];

  memDb.availabilities = [
    {
      id: 'av-luca-tue',
      student_id: STU_1_ID,
      day_of_week: 2,
      specific_date: FUTURE_TUESDAY_ISO,
      start_time: '08:00',
      end_time: '14:00',
      pickup_override_address: null,
      pickup_override_lat: null,
      pickup_override_lng: null,
      is_exclusion: false,
      note: null,
    },
    {
      id: 'av-hannah-tue',
      student_id: STU_2_ID,
      day_of_week: 2,
      specific_date: FUTURE_TUESDAY_ISO,
      start_time: '14:00',
      end_time: '19:00',
      pickup_override_address: null,
      pickup_override_lat: null,
      pickup_override_lng: null,
      is_exclusion: false,
      note: null,
    },
  ];

  memDb.rides = [];
  memDb.auditLogs = [];
}

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditLogs.push({
      eventType: String(params[1] ?? ''),
      details: params[3] ?? null,
    });
    return { rows: [{ id: randomUUID() }], rowCount: 1 };
  }

  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: memDb.school.name, session_version: 1 }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.includes('FROM users u') && sql.includes('LEFT JOIN driving_schools ds') && sql.includes('WHERE u.id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    if (!u) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((x) => x.id === u.instructor_id);
    return {
      rows: [
        {
          ...u,
          school_name: memDb.school.name,
          instructor_name: inst?.full_name ?? null,
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.includes('FROM users') &&
    sql.includes("role = 'student'") &&
    sql.includes('school_id')
  ) {
    const stus = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && u.role === 'student',
    );
    return { rows: stus.map((s) => ({ ...s })), rowCount: stus.length };
  }

  if (
    sql.includes('FROM users') &&
    sql.includes("role IN ('school_admin', 'instructor')") &&
    sql.includes('school_id')
  ) {
    const staff = memDb.users.filter(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'school_admin' || u.role === 'instructor'),
    );
    return {
      rows: staff.map((s) => ({ ...s, current_status: 'active', favorite_students_count: 0 })),
      rowCount: staff.length,
    };
  }

  if (sql.includes('FROM users') && sql.includes('WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE driving_schools SET overland_preferred_units')) {
    memDb.school.overland_preferred_units = Number(params[0]);
    memDb.school.highway_preferred_units = Number(params[1]);
    memDb.school.night_preferred_units = Number(params[2]);
    memDb.school.special_ride_chain_mode = params[3] as 'prefer_bundled' | 'strict_bundled';
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM driving_schools') && sql.startsWith('SELECT')) {
    const matches = String(params[0]) === SCHOOL_ID;
    return {
      rows: matches ? [{ ...memDb.school }] : [],
      rowCount: matches ? 1 : 0,
    };
  }

  if (sql.includes('FROM branches')) {
    return { rows: memDb.branches.map((b) => ({ ...b })), rowCount: memDb.branches.length };
  }

  if (sql.includes('FROM vehicles')) {
    return {
      rows: memDb.vehicles.map((v) => ({
        ...v,
        default_instructor_name: 'Lukas Fahrlehrer',
      })),
      rowCount: memDb.vehicles.length,
    };
  }

  if (sql.includes('FROM instructor_work_rules')) {
    return { rows: memDb.workRules.map((w) => ({ ...w })), rowCount: memDb.workRules.length };
  }

  if (sql.includes('FROM student_availabilities')) {
    const reqIds = Array.isArray(params[0]) ? params[0].map(String) : [String(params[0])];
    const rows = memDb.availabilities.filter((a) => reqIds.includes(String(a.student_id)));
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides') && sql.startsWith('SELECT')) {
    return { rows: memDb.rides.map((r) => ({ ...r })), rowCount: memDb.rides.length };
  }

  if (sql.startsWith('SELECT COUNT(*)::text AS count FROM ai_planning_logs')) {
    return { rows: [{ count: '0' }], rowCount: 1 };
  }

  if (sql.includes('FROM ai_planning_logs')) {
    return { rows: [{ tokens: '0' }], rowCount: 1 };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => ({
  getPool: () => ({
    query: vi.fn(async (sql: string, params?: unknown[]) => runMockQuery(sql, params ?? [])),
    connect: vi.fn(async () => ({
      query: vi.fn(async (sql: string, params?: unknown[]) => runMockQuery(sql, params ?? [])),
      release: vi.fn(),
    })),
  }),
  withTransaction: vi.fn(
    async (
      fn: (client: { query: (sql: string, params?: unknown[]) => Promise<unknown> }) => Promise<unknown>,
    ) =>
      fn({
        query: vi.fn(async (sql: string, params?: unknown[]) => runMockQuery(sql, params ?? [])),
      }),
  ),
}));

import { createApp } from '../app.js';
import { createAnonymizationSession, findLeakedStudentPii } from '../services/anonymizer.js';
import { signJwt } from '../services/crypto.js';
import { calculateDarknessWindow } from '../services/darkness.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import {
  buildSpecialRidePackagePlan,
  computeRecommendedSpecialBlock,
  computeRemainingSpecialRideUnits,
  evaluateSpecialBlockExcessWarning,
  resolveSpecialRideChainConfig,
} from '../services/specialRideChains.js';
import { validateSchedulePlan } from '../services/validator.js';
import type {
  BranchDto,
  PlannedRideDto,
  SpecialRideChainConfig,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

const TEST_BRANCHES: BranchDto[] = [
  {
    id: BRANCH_1_ID,
    instructorId: INSTR_ID,
    name: 'Zentrum',
    street: 'Stadtgraben 1',
    postalCode: '94315',
    city: 'Straubing',
    lat: 48.8812,
    lng: 12.5736,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

const TEST_VEHICLES: VehicleDto[] = [
  {
    id: VEH_1_ID,
    instructorId: INSTR_ID,
    code: 'SR-RP 10',
    label: 'VW Golf (Schalter)',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197', 'BE'],
    homeLocation: 'Zentrum',
    homeBranchId: BRANCH_1_ID,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
];

const TEST_WORK_RULES: WorkRulesDto = {
  instructorId: INSTR_ID,
  activeDays: [1, 2, 3, 4, 5],
  daySchedules: {
    mon: { enabled: true, start: '08:00', end: '20:00' },
    tue: { enabled: true, start: '08:00', end: '20:00' },
    wed: { enabled: true, start: '08:00', end: '20:00' },
    thu: { enabled: true, start: '08:00', end: '20:00' },
    fri: { enabled: true, start: '08:00', end: '18:00' },
    sat: { enabled: false, start: '09:00', end: '14:00' },
    sun: { enabled: false, start: '09:00', end: '14:00' },
  },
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

function makeTestStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: STU_1_ID,
    instructorId: INSTR_ID,
    email: 'luca@schueler.de',
    hasLogin: true,
    fullName: 'Luca Berger',
    shortCode: 'LB',
    phone: null,
    homeStreet: 'Bahnhofstr. 12',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.882,
    homeLng: 12.575,
    defaultBranchId: BRANCH_1_ID,
    licenseClass: 'B',
    completedLessonsCount: 6,
    completedRegularUnits: 6,
    completedOverlandUnits: 2, // 3 overland remaining
    completedHighwayUnits: 3, // 1 highway remaining
    completedNightUnits: 0, // 3 night remaining
    completedSpecialUnits: 0,
    b197SwitchAtLesson: null,
    vehicleOverrideId: null,
    secondaryVehicleOverrideId: null,
    transmissionOverride: null,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    notes: null,
    isActive: true,
    availabilities: [
      {
        dayOfWeek: 2,
        specificDate: '2026-12-15',
        startTime: '08:00',
        endTime: '14:00',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
    ],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: VEH_1_ID,
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'VW Golf (Schalter)',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    ...overrides,
  };
}

describe('v2.19.0 Special Ride Chain Optimizer & Bundling Rules (#6)', () => {
  beforeEach(() => {
    resetMemDb();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('1) Backend pure helpers compute remaining special units, package breakdowns & capping accurately', () => {
    const cfg = resolveSpecialRideChainConfig(
      { overlandPreferredUnits: 3, highwayPreferredUnits: 2, nightPreferredUnits: 2, specialRideChainMode: 'strict_bundled' },
      { specialRidePreferredUnits: { night: 3 } },
    );
    expect(cfg).toEqual({
      overlandPreferredUnits: 3,
      highwayPreferredUnits: 2,
      nightPreferredUnits: 3,
      specialRideChainMode: 'strict_bundled',
    });

    expect(buildSpecialRidePackagePlan(5, 3)).toEqual([3, 2]);
    expect(buildSpecialRidePackagePlan(4, 2)).toEqual([2, 2]);

    const student = makeTestStudent({ completedOverlandUnits: 2, completedHighwayUnits: 3 });
    const completedRide: PlannedRideDto = {
      id: 'ride-done',
      instructorId: INSTR_ID,
      studentId: STU_1_ID,
      branchId: BRANCH_1_ID,
      vehicleId: VEH_1_ID,
      secondaryVehicleId: null,
      transmission: 'manual',
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'VW Golf (Schalter)',
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      category: 'overland',
      date: '2026-12-10',
      startTime: '09:00',
      endTime: '10:30',
      durationMin: 90,
      unitsCount: 2,
      pickupType: 'home',
      pickupLabel: 'Luca',
      pickupAddress: 'Bahnhofstr. 12',
      pickupLat: 48.882,
      pickupLng: 12.575,
      dropoffType: 'home',
      dropoffLabel: 'Luca',
      dropoffAddress: 'Bahnhofstr. 12',
      dropoffLat: 48.882,
      dropoffLng: 12.575,
      estimatedDeadheadMin: 5,
      estimatedDeadheadKm: 3,
      status: 'completed',
      aiNote: null,
      source: 'manual',
      isPublished: true,
    };

    const remaining = computeRemainingSpecialRideUnits({
      student,
      activeLessons: [completedRide],
    });
    expect(remaining.overland.remaining).toBe(3); // completed ride was NOT double-subtracted
    expect(remaining.highway.remaining).toBe(1);

    const recOverland = computeRecommendedSpecialBlock({
      category: 'overland',
      student,
      schoolConfig: cfg,
    });
    expect(recOverland.recommendedUnits).toBe(3);
    expect(recOverland.recommendedDurationMin).toBe(135);
    expect(recOverland.wasCappedToRemaining).toBe(false);

    const recHighway = computeRecommendedSpecialBlock({
      category: 'highway',
      student,
      schoolConfig: cfg,
    });
    expect(recHighway.recommendedUnits).toBe(1);
    expect(recHighway.recommendedDurationMin).toBe(45);
    expect(recHighway.wasCappedToRemaining).toBe(true);

    const warn = evaluateSpecialBlockExcessWarning({
      category: 'highway',
      proposedUnits: 2,
      recommendation: recHighway,
    });
    expect(warn?.exceeded).toBe(true);
    expect(warn?.excessUnits).toBe(1);
  });

  it('2) buildSchedulingPrompts emits remaining special units, block targets, return-route rules and zero PII', () => {
    const luca = makeTestStudent({
      id: STU_1_ID,
      fullName: 'Luca Berger',
      completedOverlandUnits: 2, // 3 remaining
      completedHighwayUnits: 0, // 4 remaining
      completedNightUnits: 1, // 2 remaining
    });
    const hannah = makeTestStudent({
      id: STU_2_ID,
      fullName: 'Hannah Seidl',
      homeStreet: 'Donaustr. 8',
      completedOverlandUnits: 0,
      completedHighwayUnits: 2,
      completedNightUnits: 0,
    });

    const chainConfig: SpecialRideChainConfig = {
      overlandPreferredUnits: 3,
      highwayPreferredUnits: 2,
      nightPreferredUnits: 2,
      specialRideChainMode: 'strict_bundled',
    };

    const built = buildSchedulingPrompts({
      instructorProfile: {
        id: INSTR_ID,
        fullName: 'Lukas Fahrlehrer',
        homeStreet: 'Werkstr. 55',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.56,
        endOfDayAnchorEnabled: true,
        endOfDayAnchorType: 'instructor_home',
        endOfDayWeight: 'high',
      },
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [luca, hannah],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-17',
      specialRideChainConfig: chainConfig,
    });

    const optMatch = built.userPrompt.match(
      /### AKTIVE PLANUNGS-OPTIONEN \(`planning_options`\)\s+([\s\S]*?)\n\n### SAISONALE DUNKELHEITS-FENSTER/,
    );
    expect(optMatch).not.toBeNull();
    const planningOptionsJson = JSON.parse(optMatch![1]) as Record<string, unknown>;
    expect(planningOptionsJson.special_ride_chain_rules).toEqual({
      overland_preferred_units: 3,
      highway_preferred_units: 2,
      night_preferred_units: 2,
      mode: 'strict_bundled',
    });

    const stuMatch = built.userPrompt.match(
      /### AKTIVE FAHRSCHÜLER, ZÄHLER & ZEITFENSTER \(`students`\)\s+([\s\S]*?)\n\n### (?:RIDE-BUDDY|FAHRZEIT-)/,
    );
    expect(stuMatch).not.toBeNull();
    const parsedStudents = JSON.parse(stuMatch![1]) as Array<Record<string, unknown>>;
    const s1 = parsedStudents[0];
    expect(s1.remaining_overland_units).toBe(3);
    expect(s1.remaining_highway_units).toBe(4);
    expect(s1.remaining_night_units).toBe(2);
    expect(s1.special_ride_block_targets).toEqual({
      overland: {
        remaining_units: 3,
        preferred_units: 3,
        next_block_units: 3,
        suggested_chain: [3],
      },
      highway: {
        remaining_units: 4,
        preferred_units: 2,
        next_block_units: 2,
        suggested_chain: [2, 2],
      },
      night: {
        remaining_units: 2,
        preferred_units: 2,
        next_block_units: 2,
        suggested_chain: [2],
      },
    });

    expect(built.systemPrompt).toContain('special_ride_chain_rules');
    expect(built.systemPrompt).toContain('end_of_day_anchor');
    expect(built.systemPrompt).toContain('495');

    const leaked = findLeakedStudentPii(
      `${built.systemPrompt}\n${built.userPrompt}`,
      [luca, hannah],
      TEST_BRANCHES,
      TEST_VEHICLES,
      {
        id: INSTR_ID,
        fullName: 'Lukas Fahrlehrer',
        homeStreet: 'Werkstr. 55',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.88,
        homeLng: 12.56,
        endOfDayAnchorEnabled: true,
        endOfDayAnchorType: 'instructor_home',
        endOfDayWeight: 'high',
      },
    );
    expect(leaked).toEqual([]);
  });

  it('3) generateLocalHeuristicPlan bundles 3-unit overland blocks, enforces strict_bundled vs rest=1, FahrlG 495-min and darkness', () => {
    const chainCfg: SpecialRideChainConfig = {
      overlandPreferredUnits: 3,
      highwayPreferredUnits: 2,
      nightPreferredUnits: 2,
      specialRideChainMode: 'strict_bundled',
    };

    // 3a) Student with 3 remaining overland units + maxBlockUnits: 2 -> bundles into 135 min (3 units) overland block
    const overlandStudent = makeTestStudent({
      completedOverlandUnits: 2,
      availabilities: [
        {
          dayOfWeek: 2,
          specificDate: '2026-12-15',
          startTime: '08:00',
          endTime: '12:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });

    const overlandPlan = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [overlandStudent],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        enabledCategories: ['overland'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
      specialRideChainConfig: chainCfg,
      session: createAnonymizationSession({
        branches: TEST_BRANCHES,
        vehicles: TEST_VEHICLES,
        students: [overlandStudent],
        workRules: TEST_WORK_RULES,
        blockedPeriods: [],
        lockedLessons: [],
        rangeStart: '2026-12-15',
        rangeEnd: '2026-12-15',
      }),
    });

    expect(overlandPlan.lessons).toHaveLength(1);
    expect(overlandPlan.lessons[0]?.category).toBe('overland');
    expect(overlandPlan.lessons[0]?.durationMin).toBe(135);

    // 3b) strict_bundled: 4 highway remaining & highwayPreferredUnits: 2 refuses 45-min slot;
    // when only 1 highway remains, 45-min slot IS scheduled.
    const shortSlotHighwayWith4Left = makeTestStudent({
      completedHighwayUnits: 0, // 4 left
      availabilities: [
        {
          dayOfWeek: 2,
          specificDate: '2026-12-15',
          startTime: '09:00',
          endTime: '09:45',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });
    const strictBlocked = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [shortSlotHighwayWith4Left],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        enabledCategories: ['highway'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
      specialRideChainConfig: chainCfg,
      session: createAnonymizationSession({
        branches: TEST_BRANCHES,
        vehicles: TEST_VEHICLES,
        students: [shortSlotHighwayWith4Left],
        workRules: TEST_WORK_RULES,
        blockedPeriods: [],
        lockedLessons: [],
        rangeStart: '2026-12-15',
        rangeEnd: '2026-12-15',
      }),
    });
    expect(strictBlocked.lessons).toHaveLength(0);

    const shortSlotHighwayWith1Left = makeTestStudent({
      completedHighwayUnits: 3, // only 1 left
      availabilities: shortSlotHighwayWith4Left.availabilities,
    });
    const finalRestAllowed = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [shortSlotHighwayWith1Left],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        enabledCategories: ['highway'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
      specialRideChainConfig: chainCfg,
      session: createAnonymizationSession({
        branches: TEST_BRANCHES,
        vehicles: TEST_VEHICLES,
        students: [shortSlotHighwayWith1Left],
        workRules: TEST_WORK_RULES,
        blockedPeriods: [],
        lockedLessons: [],
        rangeStart: '2026-12-15',
        rangeEnd: '2026-12-15',
      }),
    });
    expect(finalRestAllowed.lessons).toHaveLength(1);
    expect(finalRestAllowed.lessons[0]?.category).toBe('highway');
    expect(finalRestAllowed.lessons[0]?.durationMin).toBe(45);

    // 3c) Night rides respect civil dusk (no morning night ride at 10:00, allowed after dusk 17:30+)
    const daytimeNightStudent = makeTestStudent({
      completedNightUnits: 0,
      availabilities: [
        {
          dayOfWeek: 2,
          specificDate: '2026-12-15',
          startTime: '10:00',
          endTime: '13:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });
    const blockedDayNight = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [daytimeNightStudent],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: { enabledCategories: ['night'], preferSpecialBlocks: true, maxBlockUnits: 2 },
      specialRideChainConfig: chainCfg,
      session: createAnonymizationSession({
        branches: TEST_BRANCHES,
        vehicles: TEST_VEHICLES,
        students: [daytimeNightStudent],
        workRules: TEST_WORK_RULES,
        blockedPeriods: [],
        lockedLessons: [],
        rangeStart: '2026-12-15',
        rangeEnd: '2026-12-15',
      }),
    });
    expect(blockedDayNight.lessons).toHaveLength(0);

    const eveningNightStudent = makeTestStudent({
      completedNightUnits: 0,
      availabilities: [
        {
          dayOfWeek: 2,
          specificDate: '2026-12-15',
          startTime: '17:30',
          endTime: '19:45',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });
    const allowedEveningNight = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [eveningNightStudent],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: { enabledCategories: ['night'], preferSpecialBlocks: true, maxBlockUnits: 2 },
      specialRideChainConfig: chainCfg,
      session: createAnonymizationSession({
        branches: TEST_BRANCHES,
        vehicles: TEST_VEHICLES,
        students: [eveningNightStudent],
        workRules: TEST_WORK_RULES,
        blockedPeriods: [],
        lockedLessons: [],
        rangeStart: '2026-12-15',
        rangeEnd: '2026-12-15',
      }),
    });
    expect(allowedEveningNight.lessons).toHaveLength(1);
    expect(allowedEveningNight.lessons[0]?.category).toBe('night');
    expect(allowedEveningNight.lessons[0]?.durationMin).toBe(90);

    // 3d) FahrlG 495-min hard limit: 450 min locked -> cannot place 90-min overland block (450 + 90 = 540 > 495)
    const lockedHeavy: PlannedRideDto[] = [
      {
        id: 'locked-heavy',
        instructorId: INSTR_ID,
        studentId: STU_2_ID,
        branchId: BRANCH_1_ID,
        vehicleId: VEH_1_ID,
        secondaryVehicleId: null,
        transmission: 'manual',
        vehicleCode: 'SR-RP 10',
        vehicleLabel: 'VW Golf (Schalter)',
        secondaryVehicleCode: null,
        secondaryVehicleLabel: null,
        category: 'regular',
        date: '2026-12-15',
        startTime: '08:00',
        endTime: '15:30',
        durationMin: 450,
        unitsCount: 10,
        pickupType: 'home',
        pickupLabel: 'Hannah',
        pickupAddress: 'Donaustr. 8',
        pickupLat: 48.885,
        pickupLng: 12.579,
        dropoffType: 'home',
        dropoffLabel: 'Hannah',
        dropoffAddress: 'Donaustr. 8',
        dropoffLat: 48.885,
        dropoffLng: 12.579,
        estimatedDeadheadMin: 0,
        estimatedDeadheadKm: 0,
        status: 'confirmed',
        aiNote: null,
        source: 'manual',
        isPublished: true,
      },
    ];
    const studentLate = makeTestStudent({
      completedOverlandUnits: 0,
      availabilities: [
        {
          dayOfWeek: 2,
          specificDate: '2026-12-15',
          startTime: '16:00',
          endTime: '19:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });
    const fahrlgCapped = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [studentLate],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: lockedHeavy,
      planningOptions: { enabledCategories: ['overland'], preferSpecialBlocks: true, maxBlockUnits: 2 },
      specialRideChainConfig: { ...chainCfg, overlandPreferredUnits: 2, specialRideChainMode: 'strict_bundled' },
      session: createAnonymizationSession({
        branches: TEST_BRANCHES,
        vehicles: TEST_VEHICLES,
        students: [studentLate],
        workRules: TEST_WORK_RULES,
        blockedPeriods: [],
        lockedLessons: lockedHeavy,
        rangeStart: '2026-12-15',
        rangeEnd: '2026-12-15',
      }),
    });
    const totalMin = lockedHeavy[0].durationMin + fahrlgCapped.lessons.reduce((s, l) => s + l.durationMin, 0);
    expect(totalMin).toBeLessThanOrEqual(495);
  });

  it('4) validateSchedulePlan honors special block cap, strict_bundled fragmentation, 1-hour hard limit & excess warning', () => {
    const student = makeTestStudent({
      completedOverlandUnits: 2, // 3 overland left
      completedHighwayUnits: 3, // 1 highway left
      availabilities: [
        {
          dayOfWeek: 2,
          specificDate: '2026-12-15',
          startTime: '08:00',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });

    const cfg: SpecialRideChainConfig = {
      overlandPreferredUnits: 3,
      highwayPreferredUnits: 2,
      nightPreferredUnits: 2,
      specialRideChainMode: 'strict_bundled',
    };

    const darknessWindowsByDate = new Map([
      ['2026-12-15', calculateDarknessWindow('2026-12-15', 48.8812, 12.5736)],
    ]);

    const makeProposed = (category: PlannedRideDto['category'], durationMin: number): PlannedRideDto => ({
      id: `prop-${category}-${durationMin}`,
      instructorId: INSTR_ID,
      studentId: STU_1_ID,
      branchId: BRANCH_1_ID,
      vehicleId: VEH_1_ID,
      secondaryVehicleId: null,
      transmission: 'manual',
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'VW Golf (Schalter)',
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      category,
      date: '2026-12-15',
      startTime: '09:00',
      endTime: durationMin === 135 ? '11:15' : durationMin === 90 ? '10:30' : '09:45',
      durationMin,
      pickupType: 'home',
      pickupLabel: 'Luca',
      pickupAddress: 'Bahnhofstr. 12',
      pickupLat: 48.882,
      pickupLng: 12.575,
      dropoffType: 'home',
      dropoffLabel: 'Luca',
      dropoffAddress: 'Bahnhofstr. 12',
      dropoffLat: 48.882,
      dropoffLng: 12.575,
      estimatedDeadheadMin: 5,
      estimatedDeadheadKm: 3,
      status: 'draft',
      aiNote: null,
      source: 'ai',
      isPublished: false,
    });

    // 4a) Configured 3-unit overland block allowed even when maxBlockUnits === 2
    const allowed3Unit = validateSchedulePlan([makeProposed('overland', 135)], [], {
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [student],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      planningOptions: { maxBlockUnits: 2, preferSpecialBlocks: true, enabledCategories: ['overland'] },
      specialRideChainConfig: cfg,
      darknessWindowsByDate,
    });
    expect(allowed3Unit.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(false);
    expect(allowed3Unit.some((i) => i.code === 'SPECIAL_BLOCK_FRAGMENTED')).toBe(false);

    // 4b) Explicit 1-hour limit (maxBlockUnits === 1) still blocks 135-min overland
    const hard1HourCap = validateSchedulePlan([makeProposed('overland', 135)], [], {
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [student],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      planningOptions: { maxBlockUnits: 1, preferSpecialBlocks: true, enabledCategories: ['overland'] },
      specialRideChainConfig: cfg,
      darknessWindowsByDate,
    });
    expect(hard1HourCap.some((i) => i.code === 'MAX_BLOCK_EXCEEDED' && i.severity === 'error')).toBe(true);

    // 4c) Fragmented 1-unit (45 min) overland when 3 remaining and overlandPreferredUnits === 3 in strict_bundled -> SPECIAL_BLOCK_FRAGMENTED
    const fragmentedStrict = validateSchedulePlan([makeProposed('overland', 45)], [], {
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [student],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      planningOptions: { maxBlockUnits: 2, preferSpecialBlocks: true, enabledCategories: ['overland'] },
      specialRideChainConfig: cfg,
      darknessWindowsByDate,
    });
    expect(fragmentedStrict.some((i) => i.code === 'SPECIAL_BLOCK_FRAGMENTED' && i.severity === 'error')).toBe(
      true,
    );

    // 4d) Valid [3, 2] split for 5 remaining overland units passes cleanly
    const freshStudent = makeTestStudent({
      completedOverlandUnits: 0, // 5 remaining
      availabilities: student.availabilities,
    });
    const pack3 = { ...makeProposed('overland', 135), id: 'p3', startTime: '08:00', endTime: '10:15' };
    const pack2 = { ...makeProposed('overland', 90), id: 'p2', startTime: '10:45', endTime: '12:15' };
    const validSplit = validateSchedulePlan([pack3, pack2], [], {
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [freshStudent],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      planningOptions: { maxBlockUnits: 2, preferSpecialBlocks: true, enabledCategories: ['overland'] },
      specialRideChainConfig: cfg,
      darknessWindowsByDate,
    });
    expect(validSplit.some((i) => i.code === 'SPECIAL_BLOCK_FRAGMENTED')).toBe(false);

    // 4e) Excess special units emits non-blocking SPECIAL_RIDE_EXCESS warning
    const excessHighway = validateSchedulePlan([makeProposed('highway', 90)], [], {
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [student], // only 1 highway unit remaining, proposing 2
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      planningOptions: { maxBlockUnits: 2, preferSpecialBlocks: true, enabledCategories: ['highway'] },
      specialRideChainConfig: cfg,
      darknessWindowsByDate,
    });
    expect(excessHighway.some((i) => i.code === 'SPECIAL_RIDE_EXCESS' && i.severity === 'warning')).toBe(
      true,
    );
  });

  it('5) Fastify HTTP: PATCH /api/school/special-ride-chains, GET /api/student/me & POST /api/plan/generate', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'leitung@fahrschule.de' });
    const instToken = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'lukas@fahrschule.de' });
    const stuToken = signJwt({ sub: STU_1_ID, role: 'student', email: 'luca@schueler.de' });

    // Non-admin rejected with 403
    const forbidden = await app.inject({
      method: 'PATCH',
      url: '/api/school/special-ride-chains',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        overlandPreferredUnits: 3,
        highwayPreferredUnits: 2,
        nightPreferredUnits: 2,
        specialRideChainMode: 'strict_bundled',
      },
    });
    expect(forbidden.statusCode).toBe(403);

    // Out-of-range rejected with 400
    const badRange = await app.inject({
      method: 'PATCH',
      url: '/api/school/special-ride-chains',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        overlandPreferredUnits: 7,
        highwayPreferredUnits: 0,
        nightPreferredUnits: 2,
        specialRideChainMode: 'prefer_bundled',
      },
    });
    expect(badRange.statusCode).toBe(400);

    // Valid update succeeds and persists into GET /api/student/me & POST /api/plan/generate
    const updated = await app.inject({
      method: 'PATCH',
      url: '/api/school/special-ride-chains',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        overlandPreferredUnits: 3,
        highwayPreferredUnits: 2,
        nightPreferredUnits: 3,
        specialRideChainMode: 'strict_bundled',
      },
    });
    expect(updated.statusCode).toBe(200);
    const updatedBody = updated.json() as {
      school: {
        overlandPreferredUnits: number;
        highwayPreferredUnits: number;
        nightPreferredUnits: number;
        specialRideChainMode: string;
      };
    };
    expect(updatedBody.school.overlandPreferredUnits).toBe(3);
    expect(updatedBody.school.nightPreferredUnits).toBe(3);
    expect(updatedBody.school.specialRideChainMode).toBe('strict_bundled');

    // Student portal profile reflects updated school chain settings
    const studentMe = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(studentMe.statusCode).toBe(200);
    expect(studentMe.json().profile.schoolSpecialRideChains).toEqual({
      overlandPreferredUnits: 3,
      highwayPreferredUnits: 2,
      nightPreferredUnits: 3,
      specialRideChainMode: 'strict_bundled',
    });

    // POST /api/plan/generate uses school config (overlandPreferredUnits: 3) in heuristic fallback
    const planRes = await app.inject({
      method: 'POST',
      url: '/api/plan/generate',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        rangeStart: FUTURE_TUESDAY_ISO,
        rangeEnd: FUTURE_TUESDAY_ISO,
        selectedStudentIds: [STU_1_ID],
        planningOptions: {
          enabledCategories: ['overland'],
          preferSpecialBlocks: true,
          maxBlockUnits: 2,
        },
      },
    });
    expect(planRes.statusCode).toBe(200);
    const planJson = planRes.json() as {
      lessons: Array<{ studentId: string; category: string; durationMin: number }>;
    };
    expect(planJson.lessons.length).toBeGreaterThanOrEqual(1);
    expect(planJson.lessons[0]?.category).toBe('overland');
    expect(planJson.lessons[0]?.durationMin).toBe(135);
  });
});
