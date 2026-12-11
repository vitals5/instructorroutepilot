import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-traffic-profiles!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-traffic-profiles!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_INSTR_ID = '22222222-2222-4222-8222-999999999999';
const STU_1_ID = '33333333-3333-4333-8333-333333333333';
const STU_2_ID = '44444444-4444-4444-8444-444444444444';
const BRANCH_1_ID = '55555555-5555-4555-8555-555555555555';
const VEH_1_ID = '66666666-6666-4666-8666-666666666666';
const RIDE_1_ID = '77777777-7777-4777-8777-777777777777';
const RIDE_OTHER_ID = '88888888-8888-4888-8888-888888888888';

interface MemProfile {
  id: string;
  school_id: string;
  branch_id: string | null;
  name: string;
  preset_key: string;
  is_active: boolean;
  federal_state: string | null;
  handover_buffer_min: number;
  vehicle_switch_buffer_min: number;
  exam_safety_factor: number;
  exam_min_extra_min: number;
  updated_at: Date;
}

interface MemWindow {
  id: string;
  profile_id: string;
  label: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  urban_factor: number;
  rural_factor: number;
  highway_factor: number;
  fixed_buffer_min: number;
  is_school_traffic: boolean;
  apply_during_school_holidays: boolean;
  holiday_fallback_factor: number | null;
  sort_order: number;
}

interface MemFeedback {
  id: string;
  school_id: string;
  instructor_id: string;
  lesson_id: string;
  lesson_date: string;
  weekday: number;
  departure_hour: number;
  dominant_segment: string;
  planned_transfer_min: number;
  reported_extra_min: number;
  window_label: string | null;
  note: string | null;
  applied_to_profile_at: Date | null;
  created_at: Date;
}

const memDb = {
  users: [] as Record<string, unknown>[],
  workRules: [] as Record<string, unknown>[],
  trafficProfiles: [] as MemProfile[],
  trafficWindows: [] as MemWindow[],
  routeSegmentCache: new Map<string, Record<string, unknown>>(),
  holidayPeriods: [] as Array<{
    federal_state: string;
    year: number;
    name: string;
    start_date: string;
    end_date: string;
  }>,
  rides: [] as Array<{
    id: string;
    school_id: string;
    instructor_id: string;
    lesson_date: string;
    start_time: string;
    estimated_deadhead_min: number;
  }>,
  feedbacks: [] as MemFeedback[],
  auditLogs: [] as Array<{ eventType: string; details: unknown }>,
};

function resetMemDb() {
  memDb.trafficProfiles = [];
  memDb.trafficWindows = [];
  memDb.routeSegmentCache.clear();
  memDb.holidayPeriods = [];
  memDb.feedbacks = [];
  memDb.auditLogs = [];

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
      id: OTHER_INSTR_ID,
      school_id: SCHOOL_ID,
      email: 'marie@fahrschule.de',
      role: 'instructor',
      full_name: 'Marie Kollegin',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
      session_version: 1,
    },
  ];

  memDb.workRules = [
    {
      instructor_id: INSTR_ID,
      active_days: [1, 2, 3, 4, 5],
      start_time: '08:00',
      end_time: '19:00',
      buffer_minutes: 5,
      vehicle_switch_buffer_minutes: 15,
      default_lesson_duration_min: 45,
      federal_state: 'BY',
      routing_settings: {
        enableExternalRouting: true,
        osrmBaseUrl: 'https://router.project-osrm.org',
        geocodingMode: 'address',
      },
    },
  ];

  memDb.rides = [
    {
      id: RIDE_1_ID,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_ID,
      lesson_date: '2026-11-11',
      start_time: '16:30',
      estimated_deadhead_min: 10,
    },
    {
      id: RIDE_OTHER_ID,
      school_id: SCHOOL_ID,
      instructor_id: OTHER_INSTR_ID,
      lesson_date: '2026-11-11',
      start_time: '16:30',
      estimated_deadhead_min: 12,
    },
  ];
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
      eventType: String(params[0] ?? ''),
      details: params[4] ?? null,
    });
    return { rows: [{ id: randomUUID() }], rowCount: 1 };
  }

  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Test', session_version: 1 }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.includes('FROM users') && sql.includes('WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes('FROM work_rules') && sql.includes('WHERE instructor_id = $1')) {
    const wr = memDb.workRules.find((w) => w.instructor_id === String(params[0]));
    return { rows: wr ? [{ ...wr }] : [], rowCount: wr ? 1 : 0 };
  }

  // Traffic profile queries
  if (sql.startsWith('SELECT id FROM traffic_profiles WHERE school_id = $1')) {
    const schoolId = String(params[0]);
    const branchId = params[1] ? String(params[1]) : null;
    const found = memDb.trafficProfiles.find(
      (p) => p.school_id === schoolId && p.branch_id === branchId,
    );
    return { rows: found ? [{ id: found.id }] : [], rowCount: found ? 1 : 0 };
  }

  if (sql.includes('FROM traffic_profiles') && sql.startsWith('SELECT')) {
    const schoolId = String(params[0]);
    const branchId = params[1] ? String(params[1]) : null;
    const candidates = memDb.trafficProfiles
      .filter((p) => p.school_id === schoolId && (branchId === null ? p.branch_id === null : p.branch_id === branchId || p.branch_id === null))
      .sort((a, b) => (a.branch_id ? 0 : 1) - (b.branch_id ? 0 : 1));
    return { rows: candidates[0] ? [{ ...candidates[0] }] : [], rowCount: candidates[0] ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE traffic_profiles')) {
    const pid = String(params[8]);
    const existing = memDb.trafficProfiles.find((p) => p.id === pid);
    if (existing) {
      existing.name = String(params[0]);
      existing.preset_key = String(params[1]);
      existing.is_active = Boolean(params[2]);
      existing.federal_state = params[3] ? String(params[3]) : null;
      existing.handover_buffer_min = Number(params[4]);
      existing.vehicle_switch_buffer_min = Number(params[5]);
      existing.exam_safety_factor = Number(params[6]);
      existing.exam_min_extra_min = Number(params[7]);
      existing.updated_at = new Date();
    }
    return { rows: [], rowCount: existing ? 1 : 0 };
  }

  if (sql.startsWith('INSERT INTO traffic_profiles')) {
    const id = randomUUID();
    memDb.trafficProfiles.push({
      id,
      school_id: String(params[0]),
      branch_id: params[1] ? String(params[1]) : null,
      name: String(params[2]),
      preset_key: String(params[3]),
      is_active: Boolean(params[4]),
      federal_state: params[5] ? String(params[5]) : null,
      handover_buffer_min: Number(params[6]),
      vehicle_switch_buffer_min: Number(params[7]),
      exam_safety_factor: Number(params[8]),
      exam_min_extra_min: Number(params[9]),
      updated_at: new Date(),
    });
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM traffic_time_windows')) {
    const pid = String(params[0]);
    memDb.trafficWindows = memDb.trafficWindows.filter((w) => w.profile_id !== pid);
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO traffic_time_windows')) {
    memDb.trafficWindows.push({
      id: randomUUID(),
      profile_id: String(params[0]),
      label: String(params[1]),
      weekdays: (params[2] as number[]).map(Number),
      start_time: String(params[3]),
      end_time: String(params[4]),
      urban_factor: Number(params[5]),
      rural_factor: Number(params[6]),
      highway_factor: Number(params[7]),
      fixed_buffer_min: Number(params[8]),
      is_school_traffic: Boolean(params[9]),
      apply_during_school_holidays: Boolean(params[10]),
      holiday_fallback_factor: params[11] != null ? Number(params[11]) : null,
      sort_order: Number(params[12]),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM traffic_time_windows')) {
    const pid = String(params[0]);
    const rows = memDb.trafficWindows
      .filter((w) => w.profile_id === pid)
      .sort((a, b) => a.sort_order - b.sort_order);
    return { rows: rows.map((w) => ({ ...w })), rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO school_holiday_periods')) {
    memDb.holidayPeriods.push({
      federal_state: String(params[0]),
      year: Number(params[1]),
      name: String(params[2]),
      start_date: String(params[3]),
      end_date: String(params[4]),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM school_holiday_periods')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('FROM route_segment_cache') && sql.startsWith('SELECT')) {
    const k = `${String(params[0])}|${String(params[1])}`;
    const entry = memDb.routeSegmentCache.get(k);
    return { rows: entry ? [{ ...entry }] : [], rowCount: entry ? 1 : 0 };
  }

  if (sql.startsWith('INSERT INTO route_segment_cache')) {
    const k = `${String(params[0])}|${String(params[1])}`;
    memDb.routeSegmentCache.set(k, {
      origin_hash: params[0],
      dest_hash: params[1],
      distance_m: Number(params[2]),
      base_duration_sec: Number(params[3]),
      urban_sec: Number(params[4]),
      rural_sec: Number(params[5]),
      highway_sec: Number(params[6]),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('WHERE id = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]) && (x.school_id === String(params[1]) || x.instructor_id === String(params[1])));
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('INSERT INTO traffic_delay_feedback')) {
    const id = randomUUID();
    memDb.feedbacks.push({
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      lesson_id: String(params[2]),
      lesson_date: String(params[3]),
      weekday: Number(params[4]),
      departure_hour: Number(params[5]),
      dominant_segment: String(params[6]),
      planned_transfer_min: Number(params[7]),
      reported_extra_min: Number(params[8]),
      window_label: params[9] ? String(params[9]) : null,
      note: params[10] ? String(params[10]) : null,
      applied_to_profile_at: null,
      created_at: new Date(),
    });
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.includes('FROM traffic_delay_feedback') && sql.includes('GROUP BY')) {
    const schoolId = String(params[0]);
    const groups = new Map<
      string,
      {
        weekday: number;
        departure_hour: number;
        dominant_segment: string;
        window_label: string;
        extras: number[];
        planneds: number[];
      }
    >();
    for (const f of memDb.feedbacks) {
      if (f.school_id !== schoolId || f.applied_to_profile_at !== null) continue;
      const wl = f.window_label || 'Standardverkehr';
      const k = `${f.weekday}|${f.departure_hour}|${f.dominant_segment}|${wl}`;
      const g = groups.get(k) ?? {
        weekday: f.weekday,
        departure_hour: f.departure_hour,
        dominant_segment: f.dominant_segment,
        window_label: wl,
        extras: [],
        planneds: [],
      };
      g.extras.push(f.reported_extra_min);
      g.planneds.push(Math.max(f.planned_transfer_min, 10));
      groups.set(k, g);
    }
    const rows: Record<string, unknown>[] = [];
    for (const g of groups.values()) {
      const avgExtra = g.extras.reduce((a, b) => a + b, 0) / g.extras.length;
      if (g.extras.length >= 2 && avgExtra >= 5) {
        const avgPlanned = g.planneds.reduce((a, b) => a + b, 0) / g.planneds.length;
        rows.push({
          weekday: g.weekday,
          departure_hour: g.departure_hour,
          dominant_segment: g.dominant_segment,
          window_label: g.window_label,
          sample_count: g.extras.length,
          avg_extra_min: Math.round(avgExtra * 10) / 10,
          avg_planned_min: Math.round(avgPlanned * 10) / 10,
        });
      }
    }
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE traffic_delay_feedback SET applied_to_profile_at = NOW()')) {
    const [schoolId, wd, hr, seg] = params;
    for (const f of memDb.feedbacks) {
      if (
        f.school_id === String(schoolId) &&
        f.weekday === Number(wd) &&
        f.departure_hour === Number(hr) &&
        f.dominant_segment === String(seg)
      ) {
        f.applied_to_profile_at = new Date();
      }
    }
    return { rows: [], rowCount: 1 };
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
import { evaluateInstructorDayFahrlg, DEFAULT_FAHRLG_COMPLIANCE_CONFIG } from '../services/fahrlgCompliance.js';
import { computeGapFillerCandidates } from '../services/gapFillers.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import { clearSegmentCacheForTests, resolveRouteSegmentsWithCache } from '../services/routing.js';
import {
  buildTrafficPresetProfile,
  calculateRealisticTravelTime,
  inferSegmentsFromDistanceDuration,
  parseOsrmRouteStepsToSegments,
} from '../services/trafficProfiles.js';
import { validateSchedulePlan } from '../services/validator.js';
import type { BranchDto, PlannedRideDto, StudentDto, VehicleDto, WorkRulesDto } from '../types.js';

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
    label: 'VW Golf',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197'],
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
  bufferMinutes: 5,
  vehicleSwitchBufferMinutes: 15,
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

function makeStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: STU_1_ID,
    instructorId: INSTR_ID,
    email: 'luca@schueler.de',
    hasLogin: true,
    fullName: 'Luca Berger',
    shortCode: 'LB',
    phone: '+491711111111',
    homeStreet: 'Bahnhofstr. 12',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.882,
    homeLng: 12.575,
    defaultBranchId: BRANCH_1_ID,
    licenseClass: 'B',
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
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    notes: null,
    isActive: true,
    openForShortNotice: true,
    availabilities: [],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: VEH_1_ID,
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'VW Golf',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    ...overrides,
  };
}

describe('LH-IRP-TRAFFIC-001 Backend Engine, Caching, Planner, FahrlG & Fastify API', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    resetMemDb();
    clearSegmentCacheForTests();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.clearAllMocks();
  });

  it('1) Handles boundary crossing (07:20 -> 07:30+), overnight windows (23:50 -> 00:10), vehicleSwitch & exam buffers', () => {
    const metro = buildTrafficPresetProfile('metro', {
      schoolId: SCHOOL_ID,
      federalState: 'DE-BY',
    });

    // Crossing from normal morning (06:55) into Schulverkehr (07:00+) on a pure urban leg
    const crossing = calculateRealisticTravelTime({
      segments: inferSegmentsFromDistanceDuration(5_000, 900), // 15 min base urban starting 06:55 -> enters 07:00 peak
      profile: metro,
      departureDate: '2026-11-11', // normal Wed in BY
      departureTime: '06:55',
      contextType: 'transfer',
    });
    expect(crossing.appliedWindowLabel).toContain('Schulverkehr');
    expect(crossing.trafficDelayMin).toBeGreaterThanOrEqual(3);

    // Overnight wrap-around window (18:30 - 07:00) at 23:50 on a 20-min ride -> 00:10
    const overnight = calculateRealisticTravelTime({
      segments: inferSegmentsFromDistanceDuration(10_000, 1_200),
      profile: metro,
      departureDate: '2026-11-11',
      departureTime: '23:50',
      contextType: 'night',
    });
    expect(overnight.appliedWindowLabel).toContain('Abend / Nacht');
    expect(overnight.driveWithTrafficMin).toBeLessThanOrEqual(20);

    // Vehicle switch & Exam safety buffers
    const examSwitch = calculateRealisticTravelTime({
      segments: inferSegmentsFromDistanceDuration(6_000, 600),
      profile: metro,
      departureDate: '2026-11-11',
      departureTime: '16:30',
      contextType: 'exam',
      isVehicleSwitch: true,
    });
    expect(examSwitch.vehicleSwitchBufferMin).toBe(metro.vehicleSwitchBufferMin);
    expect(examSwitch.examSafetyMin).toBeGreaterThanOrEqual(metro.examMinExtraMin);
    expect(examSwitch.realTotalMin).toBeGreaterThan(
      examSwitch.driveWithTrafficMin + metro.vehicleSwitchBufferMin,
    );
  });

  it('2) Parses OSRM route steps & caches segments in RAM and route_segment_cache', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            distance: 22_000,
            duration: 1_020,
            legs: [
              {
                steps: [
                  { distance: 2_500, duration: 300, intersections: [{ classes: ['residential'] }] },
                  { distance: 4_500, duration: 240, intersections: [] },
                  { distance: 15_000, duration: 480, ref: 'A 3', intersections: [{ classes: ['motorway'] }] },
                ],
              },
            ],
          },
        ],
      }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = await resolveRouteSegmentsWithCache(
      { lat: 48.8812, lng: 12.5736 },
      { lat: 48.812, lng: 12.891 },
      {
        enableExternalRouting: true,
        osrmBaseUrl: 'https://router.project-osrm.org',
        geocodingMode: 'address',
      },
    );
    expect(first.routingSource).toBe('osrm_live');
    expect(first.segments.urbanSec).toBe(300);
    expect(first.segments.ruralSec).toBe(240);
    expect(first.segments.highwaySec).toBe(480);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(memDb.routeSegmentCache.size).toBe(1);

    // Second call uses RAM cache -> 0 additional OSRM calls
    const second = await resolveRouteSegmentsWithCache(
      { lat: 48.8812, lng: 12.5736 },
      { lat: 48.812, lng: 12.891 },
      {
        enableExternalRouting: true,
        osrmBaseUrl: 'https://router.project-osrm.org',
        geocodingMode: 'address',
      },
    );
    expect(second.routingSource).toBe('osrm_cached');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Clear RAM -> reads from PostgreSQL route_segment_cache without OSRM fetch
    clearSegmentCacheForTests();
    const third = await resolveRouteSegmentsWithCache(
      { lat: 48.8812, lng: 12.5736 },
      { lat: 48.812, lng: 12.891 },
      {
        enableExternalRouting: true,
        osrmBaseUrl: 'https://router.project-osrm.org',
        geocodingMode: 'address',
      },
    );
    expect(third.routingSource).toBe('osrm_cached');
    expect(third.segments.highwaySec).toBe(480);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const parsedFallback = parseOsrmRouteStepsToSegments({ distance: 3_000, duration: 300 });
    expect(parsedFallback.urbanSec).toBe(300);
  });

  it('3) § 28 FahrlG/ArbZG break check deducts peak transfer time & validator warns on special rides', () => {
    const metro = buildTrafficPresetProfile('metro', {
      schoolId: SCHOOL_ID,
      federalState: 'DE-BY',
    });

    // Two blocks totaling 375 min (> 360 min mandatoryBreakAfterMinutes) separated by a 20-min gap
    // across 7 km Straubing -> Bogen during 16:00 afternoon peak (~13+5 min transfer -> < 15 min net break!)
    const rides = [
      {
        id: 'r1',
        instructorId: INSTR_ID,
        studentId: STU_1_ID,
        date: '2026-11-11',
        startTime: '12:00',
        endTime: '16:00',
        durationMin: 240,
        category: 'regular' as const,
        status: 'confirmed' as const,
        dropoffLat: 48.8812,
        dropoffLng: 12.5736,
        dropoffAddress: 'Stadtgraben 1',
      },
      {
        id: 'r2',
        instructorId: INSTR_ID,
        studentId: STU_2_ID,
        date: '2026-11-11',
        startTime: '16:20',
        endTime: '18:35',
        durationMin: 135,
        category: 'regular' as const,
        status: 'confirmed' as const,
        pickupLat: 48.911,
        pickupLng: 12.691,
        pickupAddress: 'Stadtplatz 5, Bogen',
      },
    ];

    const neutralDay = evaluateInstructorDayFahrlg({
      instructorId: INSTR_ID,
      date: '2026-11-11',
      rides,
      config: DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
      trafficProfile: buildTrafficPresetProfile('neutral'),
    });
    // Without traffic deduction, raw 20-min gap qualifies
    expect(neutralDay.qualifyingBreakMinutes).toBe(20);

    const peakDay = evaluateInstructorDayFahrlg({
      instructorId: INSTR_ID,
      date: '2026-11-11',
      rides,
      config: DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
      trafficProfile: metro,
    });
    expect(peakDay.qualifyingBreakMinutes).toBe(0);
    expect(peakDay.breakViolation).toBe(true);

    // Validator SPECIAL_RIDE_PEAK_TRAFFIC_NET_TIME warning for 45-min highway slot in peak commute
    const s1 = makeStudent();
    const highwayRide: PlannedRideDto = {
      id: 'h1',
      instructorId: INSTR_ID,
      studentId: STU_1_ID,
      branchId: BRANCH_1_ID,
      vehicleId: VEH_1_ID,
      transmission: 'manual',
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'VW Golf',
      category: 'highway',
      date: '2026-11-11',
      startTime: '16:30',
      endTime: '17:15',
      durationMin: 45,
      pickupType: 'home',
      pickupLabel: 'Zentrum',
      pickupAddress: 'Stadtgraben 1',
      pickupLat: 48.8812,
      pickupLng: 12.5736,
      dropoffType: 'branch',
      dropoffLabel: 'Regensburg',
      dropoffAddress: 'Bahnhofstr 1',
      dropoffLat: 49.0134,
      dropoffLng: 12.1016,
      estimatedDeadheadMin: 0,
      estimatedDeadheadKm: 0,
      status: 'draft',
      source: 'manual',
    };
    const issues = validateSchedulePlan([highwayRide], [], {
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [s1],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-11-11',
      rangeEnd: '2026-11-11',
      targetInstructorId: INSTR_ID,
      trafficProfile: metro,
    });
    expect(issues.some((i) => i.code === 'SPECIAL_RIDE_PEAK_TRAFFIC_NET_TIME')).toBe(true);
  });

  it('4) AI PromptBuilder emits pseudonymized period matrices & regime with zero PII leaks, and LocalOptimizer clusters peak hours tightly', () => {
    const metro = buildTrafficPresetProfile('metro', {
      schoolId: SCHOOL_ID,
      federalState: 'DE-BY',
    });

    const nearStu = makeStudent({
      id: STU_1_ID,
      fullName: 'Luca Berger',
      homeLat: 48.884,
      homeLng: 12.579,
      desiredLessonsPerWeek: 1,
      availabilities: [
        {
          dayOfWeek: 3,
          specificDate: '2026-11-11',
          startTime: '16:30',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });
    const farStu = makeStudent({
      id: STU_2_ID,
      fullName: 'Maya Farstadt',
      homeStreet: 'Weitweg 99',
      homeCity: 'Deggendorf',
      homeLat: 48.831,
      homeLng: 12.961,
      desiredLessonsPerWeek: 1,
      availabilities: [
        {
          dayOfWeek: 3,
          specificDate: '2026-11-11',
          startTime: '16:30',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });

    const prompts = buildSchedulingPrompts({
      targetInstructorId: INSTR_ID,
      rangeStart: '2026-11-11',
      rangeEnd: '2026-11-11',
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [nearStu, farStu],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      trafficProfile: metro,
    });

    expect(prompts.userPrompt).toContain('period_travel_time_matrices');
    expect(prompts.userPrompt).toContain('PEAK_COMMUTE');
    expect(prompts.userPrompt).toContain('traffic_profile_summary');
    expect(
      findLeakedStudentPii(
        prompts.userPrompt,
        [nearStu, farStu],
        TEST_BRANCHES,
        TEST_VEHICLES,
      ),
    ).toEqual([]);

    const lockedAnchor: PlannedRideDto = {
      id: 'locked-15',
      instructorId: INSTR_ID,
      studentId: '99999999-9999-4999-8999-999999999999',
      branchId: BRANCH_1_ID,
      vehicleId: VEH_1_ID,
      transmission: 'manual',
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'VW Golf',
      category: 'regular',
      date: '2026-11-11',
      startTime: '15:30',
      endTime: '16:15',
      durationMin: 45,
      pickupType: 'branch',
      pickupLabel: 'Zentrum',
      pickupAddress: 'Stadtgraben 1',
      pickupLat: 48.8812,
      pickupLng: 12.5736,
      dropoffType: 'branch',
      dropoffLabel: 'Zentrum',
      dropoffAddress: 'Stadtgraben 1',
      dropoffLat: 48.8812,
      dropoffLng: 12.5736,
      estimatedDeadheadMin: 0,
      estimatedDeadheadKm: 0,
      status: 'locked',
      source: 'manual',
    };

    const session = createAnonymizationSession({
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [nearStu, farStu],
      lockedLessons: [lockedAnchor],
      workRules: TEST_WORK_RULES,
      rangeStart: '2026-11-11',
      rangeEnd: '2026-11-11',
    });

    const optPeak = generateLocalHeuristicPlan({
      instructorId: INSTR_ID,
      rangeStart: '2026-11-11',
      rangeEnd: '2026-11-11',
      branches: TEST_BRANCHES,
      vehicles: TEST_VEHICLES,
      students: [nearStu, farStu],
      workRules: TEST_WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [lockedAnchor],
      trafficProfile: metro,
      session,
    });
    expect(optPeak.lessons.length).toBeGreaterThanOrEqual(1);
    expect(optPeak.lessons[0].studentId).toBe(STU_1_ID);
  });

  it('5) GapFillerCandidates accounts for realistic peak delay & filters infeasible afternoon gaps', () => {
    const metro = buildTrafficPresetProfile('metro', {
      schoolId: SCHOOL_ID,
      federalState: 'DE-BY',
    });

    // Previous lesson ends 16:00 at Zentrum (48.8812, 12.5736); gap is 16:14 -> 17:00
    // Before gap = 14 min!
    // Candidate distance Straubing Zentrum -> Aiterhofen (~5.5 km): base OSRM/Haversine is ~10 min (<= 14 min fits),
    // whereas under Metro afternoon peak (1.5x urban + 5 min fixed buffer) = ~18 min (> 14 min gap -> excluded!)
    const prevRide: PlannedRideDto = {
      id: 'prev-r',
      instructorId: INSTR_ID,
      studentId: STU_2_ID,
      branchId: BRANCH_1_ID,
      vehicleId: VEH_1_ID,
      transmission: 'manual',
      vehicleCode: 'SR-RP 10',
      vehicleLabel: 'VW Golf',
      category: 'regular',
      date: '2026-11-11',
      startTime: '15:15',
      endTime: '16:00',
      durationMin: 45,
      pickupType: 'branch',
      pickupLabel: 'Zentrum',
      pickupAddress: 'Stadtgraben 1',
      pickupLat: 48.8812,
      pickupLng: 12.5736,
      dropoffType: 'branch',
      dropoffLabel: 'Zentrum',
      dropoffAddress: 'Stadtgraben 1',
      dropoffLat: 48.8812,
      dropoffLng: 12.5736,
      estimatedDeadheadMin: 0,
      estimatedDeadheadKm: 0,
      status: 'confirmed',
      source: 'manual',
    };

    const nearbyPeakVictim = makeStudent({
      id: STU_1_ID,
      homeLat: 48.846,
      homeLng: 12.617,
      availabilities: [
        {
          dayOfWeek: 3,
          specificDate: '2026-11-11',
          startTime: '16:00',
          endTime: '17:30',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });

    const neutralGap = computeGapFillerCandidates({
      request: { date: '2026-11-11', startTime: '16:17', endTime: '17:02', maxDetourMinutes: 25 },
      instructorId: INSTR_ID,
      students: [nearbyPeakVictim],
      schoolLessons: [prevRide],
      vehicles: TEST_VEHICLES,
      branches: TEST_BRANCHES,
      workRules: TEST_WORK_RULES,
      favoriteStudentIds: [],
      trafficProfile: buildTrafficPresetProfile('neutral'),
    });
    expect(neutralGap.candidates).toHaveLength(1);
    expect(neutralGap.candidates[0].trafficDelayBeforeMin).toBe(0);

    const metroGap = computeGapFillerCandidates({
      request: { date: '2026-11-11', startTime: '16:17', endTime: '17:02', maxDetourMinutes: 25 },
      instructorId: INSTR_ID,
      students: [nearbyPeakVictim],
      schoolLessons: [prevRide],
      vehicles: TEST_VEHICLES,
      branches: TEST_BRANCHES,
      workRules: TEST_WORK_RULES,
      favoriteStudentIds: [],
      trafficProfile: metro,
    });
    expect(metroGap.candidates).toHaveLength(0);
    expect(metroGap.excludedCountByReason.bufferOrSlotOverflow).toBeGreaterThanOrEqual(1);
  });

  it('6) Fastify API: GET/PUT /traffic-profile, RBAC 403, /routing/estimate, /traffic-feedback & /apply-calibration', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'leitung@fahrschule.de' });
    const instToken = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'lukas@fahrschule.de' });

    // Instructor can GET
    const getRes = await app.inject({
      method: 'GET',
      url: `/api/schools/${SCHOOL_ID}/traffic-profile`,
      headers: { authorization: `Bearer ${instToken}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().profile.presetKey).toBe('mid_city');

    // Instructor CANNOT PUT (403)
    const putForbidden = await app.inject({
      method: 'PUT',
      url: `/api/schools/${SCHOOL_ID}/traffic-profile`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: buildTrafficPresetProfile('metro', { schoolId: SCHOOL_ID, federalState: 'DE-BY' }),
    });
    expect(putForbidden.statusCode).toBe(403);

    // School Admin PUT Metro preset
    const metro = buildTrafficPresetProfile('metro', { schoolId: SCHOOL_ID, federalState: 'DE-BY' });
    const putOk = await app.inject({
      method: 'PUT',
      url: `/api/schools/${SCHOOL_ID}/traffic-profile`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: metro.name,
        presetKey: metro.presetKey,
        isActive: true,
        federalState: metro.federalState,
        handoverBufferMin: metro.handoverBufferMin,
        vehicleSwitchBufferMin: metro.vehicleSwitchBufferMin,
        examSafetyFactor: metro.examSafetyFactor,
        examMinExtraMin: metro.examMinExtraMin,
        windows: metro.windows,
      },
    });
    expect(putOk.statusCode).toBe(200);
    expect(putOk.json().profile.presetKey).toBe('metro');
    expect(memDb.auditLogs.some((l) => l.eventType === 'TRAFFIC_PROFILE_UPDATED')).toBe(true);

    // POST /api/routing/estimate
    const estRes = await app.inject({
      method: 'POST',
      url: '/api/routing/estimate',
      headers: { authorization: `Bearer ${instToken}` },
      payload: {
        origin: { lat: 48.8812, lng: 12.5736 },
        destination: { lat: 48.921, lng: 12.632 },
        departureDate: '2026-11-11',
        departureTime: '16:30',
        contextType: 'transfer',
        isVehicleSwitch: true,
      },
    });
    expect(estRes.statusCode).toBe(200);
    const estJson = estRes.json();
    expect(estJson.trafficDelayMin).toBeGreaterThan(0);
    expect(estJson.vehicleSwitchBufferMin).toBe(12);

    // POST /api/lessons/:id/traffic-feedback: rejects invalid UUID (400) & other instructor's lesson (403)
    const badUuid = await app.inject({
      method: 'POST',
      url: '/api/lessons/not-a-uuid/traffic-feedback',
      headers: { authorization: `Bearer ${instToken}` },
      payload: { reportedExtraMin: 10 },
    });
    expect(badUuid.statusCode).toBe(400);

    const otherInst = await app.inject({
      method: 'POST',
      url: `/api/lessons/${RIDE_OTHER_ID}/traffic-feedback`,
      headers: { authorization: `Bearer ${instToken}` },
      payload: { reportedExtraMin: 10 },
    });
    expect(otherInst.statusCode).toBe(403);

    // Submit 2 feedback reports on own ride -> generates calibration suggestion
    for (const extra of [10, 15]) {
      const fb = await app.inject({
        method: 'POST',
        url: `/api/lessons/${RIDE_1_ID}/traffic-feedback`,
        headers: { authorization: `Bearer ${instToken}` },
        payload: {
          reportedExtraMin: extra,
          dominantSegment: 'urban',
          plannedTransferMin: 10,
          windowLabel: 'Berufsverkehr / Feierabendspitze',
        },
      });
      expect(fb.statusCode).toBe(201);
    }

    const withCal = await app.inject({
      method: 'GET',
      url: `/api/schools/${SCHOOL_ID}/traffic-profile`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(withCal.statusCode).toBe(200);
    const suggestions = withCal.json().calibrationSuggestions as Array<{
      windowId: string | null;
      windowLabel: string;
      weekday: number;
      departureHour: number;
      dominantSegment: 'urban' | 'rural' | 'highway';
      suggestedFactor: number;
    }>;
    expect(suggestions.length).toBeGreaterThanOrEqual(1);

    const applyRes = await app.inject({
      method: 'POST',
      url: `/api/schools/${SCHOOL_ID}/traffic-profile/apply-calibration`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        windowId: suggestions[0].windowId,
        windowLabel: suggestions[0].windowLabel,
        weekday: suggestions[0].weekday,
        departureHour: suggestions[0].departureHour,
        dominantSegment: suggestions[0].dominantSegment,
        suggestedFactor: suggestions[0].suggestedFactor,
      },
    });
    expect(applyRes.statusCode).toBe(200);
    expect(applyRes.json().calibrationSuggestions).toEqual([]);
  });
});
