import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-student-locations!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-student-locations!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemUser {
  id: string;
  school_id: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  instructor_id: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
}

interface MemSavedLoc {
  id: string;
  student_id: string;
  label: string;
  location_category: 'home' | 'school' | 'work' | 'transit_hub' | 'custom';
  street: string;
  postal_code: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  is_default_home: boolean;
  created_at: Date;
}

interface MemSpecialLoc {
  id: string;
  school_id: string;
  label: string;
  location_category: 'meeting_point' | 'transit_hub' | 'exam_center' | 'practice_area' | 'custom';
  street: string;
  postal_code: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  notes: string | null;
  is_active: boolean;
  created_at: Date;
}

interface MemAvailability {
  id: string;
  student_id: string;
  day_of_week: number | null;
  specific_date: string | null;
  start_time: string;
  end_time: string;
  pickup_override_address: string | null;
  pickup_override_lat: number | null;
  pickup_override_lng: number | null;
  pickup_location_type: string;
  pickup_location_id: string | null;
  pickup_adhoc_address: string | null;
  pickup_adhoc_lat: number | null;
  pickup_adhoc_lng: number | null;
  dropoff_location_type: string;
  dropoff_location_id: string | null;
  dropoff_adhoc_address: string | null;
  dropoff_adhoc_lat: number | null;
  dropoff_adhoc_lng: number | null;
  is_exclusion: boolean;
  note: string | null;
  created_at: Date;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_ID = '22222222-2222-4222-8222-222222222222';
const STU_1_ID = '33333333-3333-4333-8333-333333333333';
const BRANCH_1_ID = '44444444-4444-4444-8444-444444444444';

const memDb = {
  users: [] as MemUser[],
  savedLocations: [] as MemSavedLoc[],
  specialLocations: [] as MemSpecialLoc[],
  availabilities: [] as MemAvailability[],
};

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

  // Auth middleware user lookup
  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u
        ? [
            {
              ...u,
              school_name: 'Fahrschule Test',
              session_version: 1,
            },
          ]
        : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes('FROM student_saved_locations') && sql.includes('student_id = ANY($1::uuid[])')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.savedLocations.filter((l) => ids.includes(l.student_id));
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO student_saved_locations')) {
    const loc: MemSavedLoc = {
      id: randomUUID(),
      student_id: String(params[0]),
      label: String(params[1]),
      location_category: String(params[2]) as MemSavedLoc['location_category'],
      street: String(params[3] ?? ''),
      postal_code: String(params[4] ?? ''),
      city: String(params[5] ?? ''),
      latitude: (params[6] as number | null) ?? null,
      longitude: (params[7] as number | null) ?? null,
      is_default_home: false,
      created_at: new Date(),
    };
    memDb.savedLocations.push(loc);
    return { rows: [{ id: loc.id }], rowCount: 1 };
  }

  if (sql.includes('FROM special_locations') && sql.includes('WHERE school_id = $1')) {
    const schoolId = String(params[0]);
    const rows = memDb.specialLocations.filter((s) => s.school_id === schoolId);
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO special_locations')) {
    const sl: MemSpecialLoc = {
      id: randomUUID(),
      school_id: String(params[0]),
      label: String(params[1]),
      location_category: String(params[2]) as MemSpecialLoc['location_category'],
      street: String(params[3] ?? ''),
      postal_code: String(params[4] ?? ''),
      city: String(params[5] ?? ''),
      latitude: (params[6] as number | null) ?? null,
      longitude: (params[7] as number | null) ?? null,
      notes: (params[8] as string | null) ?? null,
      is_active: Boolean(params[9] ?? true),
      created_at: new Date(),
    };
    memDb.specialLocations.push(sl);
    return { rows: [{ id: sl.id }], rowCount: 1 };
  }

  if (sql.includes('FROM branches WHERE school_id = $1')) {
    return { rows: [{ id: BRANCH_1_ID }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, pickup_override_address')) {
    const stuId = String(params[0]);
    const rows = memDb.availabilities.filter((a) => a.student_id === stuId);
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.includes('FROM instructor_work_rules') || sql.includes('FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('DELETE FROM student_availabilities WHERE student_id = $1')) {
    const stuId = String(params[0]);
    memDb.availabilities = memDb.availabilities.filter((a) => a.student_id !== stuId);
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO student_availabilities')) {
    const row: MemAvailability = {
      id: randomUUID(),
      student_id: String(params[0]),
      day_of_week: (params[1] as number | null) ?? null,
      specific_date: (params[2] as string | null) ?? null,
      start_time: String(params[3]),
      end_time: String(params[4]),
      pickup_override_address: (params[5] as string | null) ?? null,
      is_exclusion: Boolean(params[6]),
      note: (params[7] as string | null) ?? null,
      pickup_override_lat: (params[8] as number | null) ?? null,
      pickup_override_lng: (params[9] as number | null) ?? null,
      pickup_location_type: String(params[10] ?? 'student_location'),
      pickup_location_id: (params[11] as string | null) ?? null,
      pickup_adhoc_address: (params[12] as string | null) ?? null,
      pickup_adhoc_lat: (params[13] as number | null) ?? null,
      pickup_adhoc_lng: (params[14] as number | null) ?? null,
      dropoff_location_type: String(params[15] ?? 'same_as_pickup'),
      dropoff_location_id: (params[16] as string | null) ?? null,
      dropoff_adhoc_address: (params[17] as string | null) ?? null,
      dropoff_adhoc_lat: (params[18] as number | null) ?? null,
      dropoff_adhoc_lng: (params[19] as number | null) ?? null,
      created_at: new Date(),
    };
    memDb.availabilities.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT * FROM student_availabilities WHERE student_id = $1')) {
    const stuId = String(params[0]);
    const rows = memDb.availabilities.filter((a) => a.student_id === stuId);
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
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

vi.mock('../services/routing.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/routing.js')>();
  return {
    ...actual,
    geocodeAddressServer: vi.fn(async (addr: { street: string; postalCode: string; city: string }) => {
      const joined = `${addr.street} ${addr.postalCode} ${addr.city}`.toLowerCase();
      if (joined.includes('unbekanntweg')) {
        return null;
      }
      return { lat: 48.885, lng: 12.582, source: 'osm' as const };
    }),
    geocodeFreeformAddressServer: vi.fn(async (freeform: string) => {
      if (freeform.toLowerCase().includes('unbekanntweg')) {
        return null;
      }
      return { lat: 48.884, lng: 12.581, source: 'osm' as const };
    }),
  };
});

import { createApp } from '../app.js';
import {
  buildAnonymizedTravelTimeMatrix,
  createAnonymizationSession,
  findLeakedStudentPii,
} from '../services/anonymizer.js';
import { signJwt } from '../services/crypto.js';
import { buildSingleLessonIcs } from '../services/icsBuilder.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { sendRideCreatedEmail, setMailSenderForTest } from '../services/mailer.js';
import { parseAndHydrateAiResponse } from '../services/openrouter.js';
import {
  buildSchedulingPrompts,
  DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
} from '../services/promptBuilder.js';
import { GEOCODING_FAILED_WARNING } from '../services/studentLocations.js';
import { validateSystemPromptDraft } from '../services/systemPrompts.js';
import { DEFAULT_AI_PLANNING_OPTIONS } from '../services/trainingRules.js';
import { validateSchedulePlan } from '../services/validator.js';
import type {
  BranchDto,
  InstructorProfileDto,
  SpecialLocationDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

const INSTRUCTOR_PROFILE: InstructorProfileDto = {
  id: INSTR_ID,
  fullName: 'Max Fahrlehrer',
  homeStreet: 'Stadtplatz 5',
  homePostalCode: '94315',
  homeCity: 'Straubing',
  homeLat: 48.879,
  homeLng: 12.572,
};

const BRANCHES: BranchDto[] = [
  {
    id: BRANCH_1_ID,
    instructorId: INSTR_ID,
    name: 'Hauptstelle Zentrum',
    street: 'Theresienplatz 1',
    postalCode: '94315',
    city: 'Straubing',
    lat: 48.8786,
    lng: 12.5713,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

const VEHICLES: VehicleDto[] = [
  {
    id: 'veh-1',
    instructorId: INSTR_ID,
    code: 'SR-RP 101',
    label: 'VW Golf 8 (Schalter)',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197'],
    homeLocation: 'Hauptstelle Zentrum',
    homeBranchId: BRANCH_1_ID,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
];

const WORK_RULES: WorkRulesDto = {
  instructorId: INSTR_ID,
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
  lunchBreakStart: '12:00',
  lunchBreakEnd: '12:45',
  bufferMinutes: 5,
  vehicleSwitchBufferMinutes: 10,
  defaultLessonDurationMin: 45,
  routingSettings: {
    geocodingMode: 'address',
    enableLiveTrafficEstimate: false,
  },
};

const SPECIAL_LOCS: SpecialLocationDto[] = [
  {
    id: 'spec-1',
    schoolId: SCHOOL_ID,
    label: 'P+R Autobahn Nord',
    locationCategory: 'transit_hub',
    street: 'Chamer Str. 100',
    postalCode: '94315',
    city: 'Straubing',
    latitude: 48.901,
    longitude: 12.592,
    notes: 'Am Pendlerparkplatz',
    isActive: true,
  },
];

const LOC_SCHOOL_ID = 'loc-stu1-school';
const LOC_HOME_ID = 'loc-stu1-home';

const STUDENTS: StudentDto[] = [
  {
    id: STU_1_ID,
    instructorId: INSTR_ID,
    email: null,
    hasLogin: false,
    homeStreet: 'Bogenstraße 12',
    homePostalCode: '94327',
    homeCity: 'Bogen',
    homeLat: 48.911,
    homeLng: 12.692,
    defaultBranchId: BRANCH_1_ID,
    licenseClass: 'B',
    completedLessonsCount: 2,
    completedRegularUnits: 2,
    completedOverlandUnits: 0,
    completedHighwayUnits: 0,
    completedNightUnits: 0,
    completedSpecialUnits: 0,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    isActive: true,
    savedLocations: [
      {
        id: LOC_HOME_ID,
        studentId: STU_1_ID,
        label: 'Wohnort Bogen',
        locationCategory: 'home',
        street: 'Bogenstraße 12',
        postalCode: '94327',
        city: 'Bogen',
        latitude: 48.911,
        longitude: 12.692,
        isDefaultHome: true,
      },
      {
        id: LOC_SCHOOL_ID,
        studentId: STU_1_ID,
        label: 'Berufsschule Straubing',
        locationCategory: 'school',
        street: 'Stadtgraben 44',
        postalCode: '94315',
        city: 'Straubing',
        latitude: 48.882,
        longitude: 12.567,
        isDefaultHome: false,
      },
    ],
    availabilities: [
      {
        dayOfWeek: 1,
        specificDate: null,
        startTime: '13:00',
        endTime: '17:00',
        pickupOverrideAddress: null,
        pickupLocationType: 'student_location',
        pickupLocationId: LOC_SCHOOL_ID,
        dropoffLocationType: 'student_location',
        dropoffLocationId: LOC_HOME_ID,
        isExclusion: false,
        note: null,
      },
    ],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-1',
      vehicleCode: 'SR-RP 101',
      vehicleLabel: 'VW Golf 8 (Schalter)',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
  },
  {
    id: '44444444-3333-4333-8333-444444444444',
    instructorId: INSTR_ID,
    email: null,
    hasLogin: false,
    fullName: 'Noah Anschluss',
    homeStreet: 'Stadtplatz 22',
    homePostalCode: '94327',
    homeCity: 'Bogen',
    homeLat: 48.912,
    homeLng: 12.693,
    defaultBranchId: BRANCH_1_ID,
    licenseClass: 'B',
    completedLessonsCount: 1,
    completedRegularUnits: 1,
    completedOverlandUnits: 0,
    completedHighwayUnits: 0,
    completedNightUnits: 0,
    completedSpecialUnits: 0,
    desiredLessonsPerWeek: 1,
    lessonDurationMin: 45,
    studentStatus: 'active',
    isActive: true,
    availabilities: [
      {
        dayOfWeek: 1,
        specificDate: null,
        startTime: '14:30',
        endTime: '17:30',
        pickupOverrideAddress: null,
        pickupLocationType: 'student_location',
        pickupLocationId: null,
        dropoffLocationType: 'flexible',
        dropoffLocationId: null,
        isExclusion: false,
        note: null,
      },
    ],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-1',
      vehicleCode: 'SR-RP 101',
      vehicleLabel: 'VW Golf 8 (Schalter)',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
  },
] as StudentDto[];

// Ensure fullName exists on first student as well
STUDENTS[0].fullName = 'Anna Bergmann';

describe('Student saved locations, time-window chain routing & API warnings', () => {
  beforeEach(() => {
    memDb.savedLocations = [];
    memDb.specialLocations = [];
    memDb.availabilities = [];
    memDb.users = [
      {
        id: ADMIN_ID,
        school_id: SCHOOL_ID,
        email: 'admin@alpha.de',
        role: 'school_admin',
        full_name: 'Admin Alpha',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: 'Stadtplatz 1',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.879,
        home_lng: 12.572,
      },
      {
        id: STU_1_ID,
        school_id: SCHOOL_ID,
        email: 'anna@alpha.de',
        role: 'student',
        full_name: 'Anna Bergmann',
        instructor_id: INSTR_ID,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        home_street: 'Bogenstraße 12',
        home_postal_code: '94327',
        home_city: 'Bogen',
        home_lat: 48.911,
        home_lng: 12.692,
      },
    ];
  });

  it('anonymizes saved and special locations strictly without leaking real names into prompts or travel matrix', () => {
    const built = buildSchedulingPrompts({
      targetInstructorId: INSTR_ID,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-07',
      instructorProfile: INSTRUCTOR_PROFILE,
      branches: BRANCHES,
      specialLocations: SPECIAL_LOCS,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: DEFAULT_AI_PLANNING_OPTIONS,
    });

    const matrix = buildAnonymizedTravelTimeMatrix(
      built.session,
      BRANCHES,
      STUDENTS,
      undefined,
      INSTRUCTOR_PROFILE,
    );

    expect(Object.keys(matrix)).toContain('X1');
    expect(Object.keys(matrix)).toContain('S1_LOC_1');
    expect(matrix.S1_LOC_1?.S1_HOME).toBeGreaterThanOrEqual(10);

    // Zero real-world location labels, student names, or street names allowed in AI prompt
    expect(built.userPrompt).not.toContain('Berufsschule Straubing');
    expect(built.userPrompt).not.toContain('Stadtgraben 44');
    expect(built.userPrompt).not.toContain('P+R Autobahn Nord');
    expect(built.userPrompt).not.toContain('Anna Bergmann');
    expect(built.userPrompt).toContain('special_locations');
    expect(built.userPrompt).toContain('travel_time_matrix');
    expect(built.userPrompt).toContain('"pickup_node_id": "S1_LOC_1"');
    expect(built.userPrompt).toContain('"dropoff_node_id": "S1_HOME"');
    expect(built.userPrompt).toContain('"dropoff_node_id": "FLEXIBLE"');

    const leakCheck = findLeakedStudentPii(
      `${built.systemPrompt}\n${built.userPrompt}`,
      STUDENTS,
      BRANCHES,
      VEHICLES,
      INSTRUCTOR_PROFILE,
      SPECIAL_LOCS,
    );
    expect(leakCheck).toEqual([]);

    const guardrailCheck = validateSystemPromptDraft(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);
    expect(guardrailCheck.valid).toBe(true);
    expect(guardrailCheck.errors).toEqual([]);
  });

  it('hydrates S#_LOC_# and X# node IDs in OpenRouter JSON responses cleanly', () => {
    const session = createAnonymizationSession({
      instructorProfile: INSTRUCTOR_PROFILE,
      branches: BRANCHES,
      specialLocations: SPECIAL_LOCS,
      vehicles: VEHICLES,
      students: STUDENTS,
      lockedLessons: [],
      workRules: WORK_RULES,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-07',
    });

    const rawAiJson = JSON.stringify({
      planned_rides: [
        {
          date: '2026-12-07',
          start_time: '13:00',
          end_time: '14:30',
          student_id: 'S1',
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'custom',
          pickup_node_id: 'S1_LOC_1',
          pickup_location: 'S1_LOC_1 (Schule)',
          dropoff_type: 'meeting_point',
          dropoff_node_id: 'X1',
          dropoff_location: 'Sonderort X1 (Bahnhof/Knoten)',
          route_chain_reason: 'Einweg von S1_LOC_1 zu X1.',
        },
      ],
      unscheduled_students: [],
      summary: {
        total_rides_planned: 1,
        estimated_total_empty_drive_min: 3,
        vehicle_blocks_note: 'Ok',
        notes: 'Einwegfahrt von S1_LOC_1 nach X1 geplant.',
      },
    });

    const parsed = parseAndHydrateAiResponse({
      rawContent: rawAiJson,
      instructorId: INSTR_ID,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-07',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      specialLocations: SPECIAL_LOCS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      session,
      instructorProfile: INSTRUCTOR_PROFILE,
    });

    expect(parsed.parseError).toBeUndefined();
    expect(parsed.lessons).toHaveLength(1);
    const ride = parsed.lessons[0];
    expect(ride.pickupLabel).toBe('Berufsschule Straubing');
    expect(ride.pickupAddress).toContain('Stadtgraben 44');
    expect(ride.dropoffLabel).toBe('P+R Autobahn Nord');
    expect(ride.dropoffType).toBe('meeting_point');
    expect(parsed.summary).toContain('Berufsschule Straubing');
  });

  it('optimizes one-way + flexible rides locally and surfaces non-blocking chain warnings', () => {
    // Place S1_HOME and S1_LOC_1 further apart so travel >= 20 min to also exercise recommended_min_units
    const farStudents: StudentDto[] = [
      {
        ...STUDENTS[0],
        homeLat: 48.98,
        homeLng: 12.82, // ~22 km away (~35+ min) from Berufsschule Straubing
        availabilities: [
          {
            ...STUDENTS[0].availabilities[0],
            startTime: '13:00',
            endTime: '15:30',
          },
        ],
      },
      {
        ...STUDENTS[1],
        homeLat: 48.981,
        homeLng: 12.821,
      },
    ];

    const session = createAnonymizationSession({
      instructorProfile: INSTRUCTOR_PROFILE,
      branches: BRANCHES,
      specialLocations: SPECIAL_LOCS,
      vehicles: VEHICLES,
      students: farStudents,
      lockedLessons: [],
      workRules: WORK_RULES,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-07',
    });

    const plan = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      instructorProfile: INSTRUCTOR_PROFILE,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-07',
      branches: BRANCHES,
      specialLocations: SPECIAL_LOCS,
      vehicles: VEHICLES,
      students: farStudents,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      session,
    });

    const s1Ride = plan.lessons.find((l) => l.studentId === STU_1_ID);
    expect(s1Ride).toBeDefined();
    expect(s1Ride?.pickupLabel).toBe('Berufsschule Straubing');
    expect(s1Ride?.dropoffLabel).toBe('Wohnort Anna Bergmann');
    // Local optimizer prefers 90-min double lesson when one-way distance >= 20 min
    expect(s1Ride?.durationMin).toBe(90);

    // Check validator soft warnings: 45-min single one-way >=20 min & too short transfer gap
    const val = validateSchedulePlan(
      [
        {
          id: 'r1',
          instructorId: INSTR_ID,
          studentId: STU_1_ID,
          branchId: BRANCH_1_ID,
          vehicleId: 'veh-1',
          secondaryVehicleId: null,
          transmission: 'manual',
          vehicleCode: 'SR-RP 101',
          vehicleLabel: 'VW Golf 8',
          secondaryVehicleCode: null,
          secondaryVehicleLabel: null,
          category: 'regular',
          date: '2026-12-07',
          durationMin: 45,
          startTime: '14:00',
          endTime: '14:45',
          pickupType: 'custom',
          pickupLabel: 'Berufsschule',
          pickupAddress: 'Stadtgraben 44, 94315 Straubing',
          pickupLat: 48.882,
          pickupLng: 12.567,
          dropoffType: 'home',
          dropoffLabel: 'Wohnort Bogen',
          dropoffAddress: 'Bogenstraße 12, 94327 Bogen',
          dropoffLat: 48.98,
          dropoffLng: 12.82,
          estimatedDeadheadMin: 5,
          estimatedDeadheadKm: 2,
          status: 'draft',
          aiNote: null,
          source: 'ai',
        },
        {
          id: 'r2',
          instructorId: INSTR_ID,
          studentId: farStudents[1].id,
          branchId: BRANCH_1_ID,
          vehicleId: 'veh-1',
          secondaryVehicleId: null,
          transmission: 'manual',
          vehicleCode: 'SR-RP 101',
          vehicleLabel: 'VW Golf 8',
          secondaryVehicleCode: null,
          secondaryVehicleLabel: null,
          category: 'regular',
          date: '2026-12-07',
          durationMin: 45,
          startTime: '14:55',
          endTime: '15:40',
          pickupType: 'custom',
          pickupLabel: 'Regensburg',
          pickupAddress: 'Domplatz 1, 93047 Regensburg',
          pickupLat: 49.019,
          pickupLng: 12.098,
          dropoffType: 'custom',
          dropoffLabel: 'Regensburg',
          dropoffAddress: 'Domplatz 1, 93047 Regensburg',
          dropoffLat: 49.019,
          dropoffLng: 12.098,
          estimatedDeadheadMin: 10,
          estimatedDeadheadKm: 5,
          status: 'draft',
          aiNote: null,
          source: 'ai',
        },
      ],
      [],
      {
        branches: BRANCHES,
        vehicles: VEHICLES,
        students: farStudents,
        workRules: WORK_RULES,
        blockedPeriods: [],
      },
    );

    expect(val.filter((i) => i.severity === 'error')).toEqual([]);
    const warnCodes = val.filter((i) => i.severity === 'warning').map((w) => w.code);
    expect(warnCodes).toContain('ONE_WAY_LONG_SINGLE_LESSON');
    expect(warnCodes).toContain('TRANSFER_TIME_EXCEEDS_GAP');
  });

  it('includes distinct pickup and dropoff info in emails and ICS without breaking LOCATION', async () => {
    const ics = buildSingleLessonIcs({
      lessonId: 'lesson-oneway-1',
      lessonDate: '2026-12-07',
      startTime: '13:00',
      endTime: '14:30',
      durationMin: 90,
      categoryLabel: 'Allgemeine Übungsfahrt',
      vehicleLabel: 'SR-RP 101',
      studentName: 'Anna Bergmann',
      instructorName: 'Max Fahrlehrer',
      pickupLabel: 'Berufsschule',
      pickupAddress: 'Stadtgraben 44, 94315 Straubing',
      dropoffLabel: 'Wohnort Bogen',
      dropoffAddress: 'Bogenstraße 12, 94327 Bogen',
    });

    const unfoldedIcs = ics.content.replace(/\r\n[ \t]/g, '');
    expect(unfoldedIcs).toContain('LOCATION:Stadtgraben 44\\, 94315 Straubing');
    expect(unfoldedIcs).toContain('Abholung: Berufsschule | Ende: Wohnort Bogen');

    let capturedText = '';
    let capturedHtml = '';
    setMailSenderForTest(async (payload) => {
      capturedText = payload.text;
      capturedHtml = payload.html;
    });

    try {
      await sendRideCreatedEmail({
        to: 'anna@example.com',
        studentId: STU_1_ID,
        lessonId: 'lesson-oneway-1',
        studentName: 'Anna Bergmann',
        instructorName: 'Max Fahrlehrer',
        lessonDate: '2026-12-07',
        dateLabel: 'Mo, 07.12.2026',
        startTime: '13:00',
        endTime: '14:30',
        durationMin: 90,
        categoryLabel: 'Allgemeine Übungsfahrt',
        vehicleLabel: 'SR-RP 101',
        pickupLabel: 'Berufsschule',
        pickupAddress: 'Stadtgraben 44, 94315 Straubing',
        dropoffLabel: 'Wohnort Bogen',
        dropoffAddress: 'Bogenstraße 12, 94327 Bogen',
        unsubscribeToken: 'unsub-tok',
        config: {
          configured: true,
          source: 'env',
          host: 'smtp.example.com',
          port: 587,
          secure: 'starttls',
          user: 'u',
          password: 'p',
          hasPassword: true,
          fromEmail: 'noreply@example.com',
          fromName: 'RoutePilot',
          verificationTtlMinutes: 60,
          blockDisposableEmails: true,
          allowedEmailDomains: '',
          requireAdminApproval: false,
          updatedAt: null,
        },
      });
    } finally {
      setMailSenderForTest(null);
    }

    expect(capturedText).toContain('Abholung: Berufsschule | Ende: Wohnort Bogen');
    expect(capturedHtml).toContain('Abholung: Berufsschule | Ende: Wohnort Bogen');
  });

  it('serves student & special locations endpoints and returns geocoding warnings on unresolved addresses', async () => {
    const app = await createApp();
    try {
      const studentToken = signJwt(
        {
          sub: STU_1_ID,
          role: 'student',
          email: 'anna@alpha.de',
          fullName: 'Anna Bergmann',
          schoolId: SCHOOL_ID,
          sessionVersion: 1,
        },
        3600,
      );
      const adminToken = signJwt(
        {
          sub: ADMIN_ID,
          role: 'school_admin',
          email: 'admin@alpha.de',
          fullName: 'Admin Alpha',
          schoolId: SCHOOL_ID,
          sessionVersion: 1,
        },
        3600,
      );

      // 1. Failing geocode -> warning banner text returned with 201
      const badLocRes = await app.inject({
        method: 'POST',
        url: '/api/student/locations',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          label: 'Geheimer Unbekanntweg',
          locationCategory: 'custom',
          address: 'Unbekanntweg 999, 99999 Nirgendwo',
        },
      });
      expect(badLocRes.statusCode).toBe(201);
      const badBody = badLocRes.json();
      expect(badBody.geocodingWarning).toBe(GEOCODING_FAILED_WARNING);
      expect(badBody.location.latitude).toBeNull();

      // 2. Valid geocode -> warning is null and coords populated
      const okLocRes = await app.inject({
        method: 'POST',
        url: '/api/student/locations',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          label: 'Berufsschule',
          locationCategory: 'school',
          address: 'Stadtgraben 44, 94315 Straubing',
        },
      });
      expect(okLocRes.statusCode).toBe(201);
      const okBody = okLocRes.json();
      expect(okBody.geocodingWarning).toBeNull();
      expect(okBody.location.latitude).toBeCloseTo(48.885, 3);

      // 3. School special location endpoint
      const specRes = await app.inject({
        method: 'POST',
        url: '/api/instructor/special-locations',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          label: 'TÜV Prüfstelle',
          locationCategory: 'exam_center',
          address: 'Gewerbering 5, 94315 Straubing',
        },
      });
      expect(specRes.statusCode).toBe(201);
      expect(specRes.json().geocodingWarning).toBeNull();
      expect(specRes.json().specialLocations).toHaveLength(1);

      // 4. Student availability PUT with failing adhoc dropoff -> warning returned
      const avRes = await app.inject({
        method: 'PUT',
        url: '/api/student/availabilities',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          availabilities: [
            {
              dayOfWeek: 2,
              specificDate: null,
              startTime: '14:00',
              endTime: '17:00',
              pickupLocationType: 'student_location',
              pickupLocationId: okBody.location.id,
              dropoffLocationType: 'custom_adhoc',
              dropoffAdhocAddress: 'Unbekanntweg 123, 99999 Nirgendwo',
              isExclusion: false,
            },
          ],
        },
      });
      expect(avRes.statusCode).toBe(200);
      expect(avRes.json().geocodingWarning).toBe(GEOCODING_FAILED_WARNING);
      expect(avRes.json().availabilities).toHaveLength(1);
      expect(avRes.json().availabilities[0].dropoffLocationType).toBe('custom_adhoc');
    } finally {
      await app.close();
    }
  });
});
