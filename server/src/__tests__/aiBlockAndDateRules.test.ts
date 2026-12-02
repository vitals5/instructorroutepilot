import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAnonymizationSession } from '../services/anonymizer.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import { validateSchedulePlan } from '../services/validator.js';
import type {
  BranchDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

const INST_ID = '11111111-1111-4111-8111-111111111111';
const SCHOOL_ID = '22222222-2222-4222-8222-222222222222';

vi.mock('../db.js', () => ({
  getPool: () => ({
    query: async (sql: string) => {
      if (sql.includes('FROM users') && sql.includes('WHERE id = $1')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: INST_ID,
              email: 'lehrer@alpha.de',
              role: 'instructor',
              full_name: 'Ben Lehrer',
              school_id: SCHOOL_ID,
              school_name: 'Fahrschule Alpha',
              instructor_id: null,
              license_class: 'B',
              is_active: true,
              email_verified: true,
              admin_approved: true,
            },
          ],
        };
      }
      return { rows: [], rowCount: 0 };
    },
  }),
  withTransaction: async <T>(fn: (c: { query: () => Promise<unknown> }) => Promise<T>) =>
    fn({ query: async () => ({ rows: [], rowCount: 0 }) }),
  closePool: async () => undefined,
  runMigrations: async () => [],
  checkDatabaseHealth: async () => true,
}));

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';

const BRANCHES: BranchDto[] = [
  {
    id: 'br-1',
    instructorId: INST_ID,
    name: 'Zentrum',
    street: 'Hauptstraße 1',
    postalCode: '80331',
    city: 'München',
    lat: 48.137,
    lng: 11.575,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

const VEHICLES: VehicleDto[] = [
  {
    id: 'veh-manual',
    instructorId: INST_ID,
    code: 'RMB 828',
    label: 'RMB 828 (Schalter)',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197'],
    homeLocation: '',
    homeBranchId: 'br-1',
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
];

const WORK_RULES: WorkRulesDto = {
  instructorId: INST_ID,
  activeDays: [1, 2, 3, 4, 5],
  daySchedules: {
    mon: { enabled: true, start: '08:00', end: '18:00' },
    tue: { enabled: true, start: '08:00', end: '18:00' },
    wed: { enabled: true, start: '08:00', end: '18:00' },
    thu: { enabled: true, start: '08:00', end: '18:00' },
    fri: { enabled: true, start: '08:00', end: '18:00' },
    sat: { enabled: false, start: '08:00', end: '14:00' },
    sun: { enabled: false, start: '08:00', end: '14:00' },
  },
  startTime: '08:00',
  endTime: '18:00',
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

function makeStudent(desiredLessonsPerWeek: number): StudentDto {
  return {
    id: 'stu-1',
    instructorId: INST_ID,
    email: null,
    hasLogin: false,
    fullName: 'Max Block',
    shortCode: 'MB',
    phone: null,
    homeStreet: 'Nordstraße 10',
    homePostalCode: '80801',
    homeCity: 'München',
    homeLat: 48.152,
    homeLng: 11.576,
    defaultBranchId: 'br-1',
    licenseClass: 'B',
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
    desiredLessonsPerWeek,
    lessonDurationMin: 45,
    studentStatus: 'active',
    notes: null,
    isActive: true,
    availabilities: [
      {
        id: 'av-mon',
        studentId: 'stu-1',
        dayOfWeek: 1,
        specificDate: null,
        startTime: '08:00',
        endTime: '16:00',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
    ],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-manual',
      vehicleCode: 'RMB 828',
      vehicleLabel: 'RMB 828 (Schalter)',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
  };
}

function makeAiRide(overrides: Partial<PlannedRideDto>): PlannedRideDto {
  return {
    id: randomUUID(),
    instructorId: INST_ID,
    studentId: 'stu-1',
    branchId: 'br-1',
    vehicleId: 'veh-manual',
    secondaryVehicleId: null,
    transmission: 'manual',
    vehicleCode: 'RMB 828',
    vehicleLabel: 'RMB 828 (Schalter)',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category: 'regular',
    date: '2099-07-06', // Monday
    startTime: '08:00',
    endTime: '09:30',
    durationMin: 90,
    pickupType: 'home',
    pickupLabel: 'Wohnort',
    pickupAddress: 'Nordstraße 10, 80801 München',
    pickupLat: 48.152,
    pickupLng: 11.576,
    dropoffType: 'home',
    dropoffLabel: 'Wohnort',
    dropoffAddress: 'Nordstraße 10, 80801 München',
    dropoffLat: 48.152,
    dropoffLng: 11.576,
    estimatedDeadheadMin: 5,
    estimatedDeadheadKm: 2,
    status: 'draft',
    aiNote: null,
    source: 'ai',
    ...overrides,
  };
}

describe('AI max block size & past-date guards', () => {
  it('validator flags MAX_BLOCK_EXCEEDED for oversized single rides and seamlessly adjacent rides, while allowing buffered blocks', () => {
    const student = makeStudent(4);
    const single90 = makeAiRide({ startTime: '08:00', endTime: '09:30', durationMin: 90 });

    const issuesMax1Single = validateSchedulePlan([single90], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 1,
      },
    });
    expect(issuesMax1Single.some((i) => i.code === 'MAX_BLOCK_EXCEEDED' && i.severity === 'error')).toBe(
      true,
    );

    const adj45a = makeAiRide({ startTime: '08:00', endTime: '08:45', durationMin: 45 });
    const adj45b = makeAiRide({ startTime: '08:45', endTime: '09:30', durationMin: 45 });
    const issuesMax1Adj = validateSchedulePlan([adj45a, adj45b], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 1,
      },
    });
    expect(issuesMax1Adj.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(true);

    const sep45b = makeAiRide({ startTime: '08:55', endTime: '09:40', durationMin: 45 });
    const issuesMax1Sep = validateSchedulePlan([adj45a, sep45b], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 1,
      },
    });
    expect(issuesMax1Sep.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(false);

    const single135 = makeAiRide({ startTime: '08:00', endTime: '10:15', durationMin: 135 });

    const issuesMax2Single = validateSchedulePlan([single135], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
    });
    expect(issuesMax2Single.some((i) => i.code === 'MAX_BLOCK_EXCEEDED' && i.severity === 'error')).toBe(
      true,
    );

    const issuesMax3Single = validateSchedulePlan([single135], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 3,
      },
    });
    expect(issuesMax3Single.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(false);

    // Two adjacent 90-min rides (08:00–09:30 & 09:30–11:00 = 180 min contiguous)
    const adj1 = makeAiRide({ startTime: '08:00', endTime: '09:30', durationMin: 90 });
    const adj2 = makeAiRide({ startTime: '09:30', endTime: '11:00', durationMin: 90 });

    const issuesMax3Adj = validateSchedulePlan([adj1, adj2], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 3,
      },
    });
    expect(issuesMax3Adj.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(true);

    const issuesMax4Adj = validateSchedulePlan([adj1, adj2], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 4,
      },
    });
    expect(issuesMax4Adj.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(false);

    // Separated by full bufferMinutes (10 min): two 90-min blocks allowed even with maxBlockUnits=2
    const sep1 = makeAiRide({ startTime: '08:00', endTime: '09:30', durationMin: 90 });
    const sep2 = makeAiRide({ startTime: '09:40', endTime: '11:10', durationMin: 90 });
    const issuesSep = validateSchedulePlan([sep1, sep2], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
    });
    expect(issuesSep.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(false);
  });

  it('local heuristic optimizer caps block length at maxBlockUnits (1, 2, 3, or 4 Std.)', () => {
    const student = makeStudent(4);
    const baseInput = {
      instructorId: INST_ID,
      rangeStart: '2099-07-06',
      rangeEnd: '2099-07-06',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
    };
    const session = createAnonymizationSession(baseInput);

    const planMax1 = generateLocalHeuristicPlan({
      ...baseInput,
      session,
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 1,
      },
    });
    expect(planMax1.lessons.length).toBeGreaterThan(0);
    expect(planMax1.lessons.every((l) => l.durationMin <= 45 && (l.unitsCount ?? 1) === 1)).toBe(true);
    expect(planMax1.validationIssues.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(false);

    const planMax1Overland = generateLocalHeuristicPlan({
      ...baseInput,
      session,
      planningOptions: {
        enabledCategories: ['overland'],
        preferSpecialBlocks: true,
        maxBlockUnits: 1,
      },
    });
    expect(planMax1Overland.lessons.length).toBeGreaterThan(0);
    expect(planMax1Overland.lessons.every((l) => l.category === 'overland' && l.durationMin === 45)).toBe(
      true,
    );

    const planMax2 = generateLocalHeuristicPlan({
      ...baseInput,
      session,
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
    });
    expect(planMax2.lessons.length).toBeGreaterThan(0);
    expect(planMax2.lessons.every((l) => l.durationMin <= 90)).toBe(true);
    expect(planMax2.validationIssues.some((i) => i.code === 'MAX_BLOCK_EXCEEDED')).toBe(false);

    const planMax3 = generateLocalHeuristicPlan({
      ...baseInput,
      session,
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 3,
      },
    });
    expect(planMax3.lessons.some((l) => l.durationMin === 135 && l.unitsCount === 3)).toBe(true);
    expect(planMax3.lessons.every((l) => l.durationMin <= 135)).toBe(true);

    const planMax4 = generateLocalHeuristicPlan({
      ...baseInput,
      session,
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 4,
      },
    });
    expect(planMax4.lessons.some((l) => l.durationMin === 180 && l.unitsCount === 4)).toBe(true);
    expect(planMax4.lessons.every((l) => l.durationMin <= 180)).toBe(true);
  });

  it('promptBuilder includes max_block_units/max_block_minutes and API rejects past planning dates with 400', async () => {
    const student = makeStudent(4);
    const builtMax1 = buildSchedulingPrompts({
      rangeStart: '2099-07-06',
      rangeEnd: '2099-07-10',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 1,
      },
    });
    expect(builtMax1.systemPrompt).toContain('1 Std. = 45 Min.');
    expect(builtMax1.userPrompt).toContain('"max_block_units": 1');
    expect(builtMax1.userPrompt).toContain('"max_block_minutes": 45');
    expect(builtMax1.userPrompt).toContain('maximal 1 Std. (45 Min.)');

    const built = buildSchedulingPrompts({
      rangeStart: '2099-07-06',
      rangeEnd: '2099-07-10',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [student],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 3,
      },
    });
    expect(built.systemPrompt).toContain('3 Std. = 135 Min.');
    expect(built.userPrompt).toContain('"max_block_units": 3');
    expect(built.userPrompt).toContain('"max_block_minutes": 135');

    const app = await createApp();
    const tok = signJwt(
      { sub: INST_ID, role: 'instructor', instructorId: INST_ID, schoolId: SCHOOL_ID },
      3600,
    );
    const pastRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan',
      headers: { authorization: `Bearer ${tok}` },
      payload: {
        rangeStart: '2020-01-01',
        rangeEnd: '2020-01-05',
        planningOptions: {
          enabledCategories: ['regular'],
          preferSpecialBlocks: true,
          maxBlockUnits: 4,
        },
      },
    });
    expect(pastRes.statusCode).toBe(400);
    expect(pastRes.json().error).toContain('vergangene Tage');
    await app.close();
  });
});
