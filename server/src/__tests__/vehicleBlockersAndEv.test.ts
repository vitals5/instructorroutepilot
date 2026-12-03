import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-vehicle-blockers-ev!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-vehicle-blockers-ev!!';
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
}

interface MemVehicle {
  id: string;
  school_id: string;
  instructor_id: string;
  default_instructor_id: string | null;
  code: string;
  label: string;
  vehicle_type: 'car_manual' | 'car_automatic' | 'trailer' | 'motorcycle' | 'support_vehicle';
  transmission: 'manual' | 'automatic' | 'none';
  compatible_classes: Array<'B' | 'B197' | 'B78' | 'BE'>;
  home_location: string;
  home_branch_id: string | null;
  used_privately: boolean;
  is_default_for_transmission: boolean;
  is_active: boolean;
  color: string;
}

interface MemRide {
  id: string;
  school_id: string;
  instructor_id: string;
  student_id: string;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: 'manual' | 'automatic' | 'mixed' | 'none';
  category: string;
  lesson_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  status: string;
  ai_note: string | null;
}

interface MemBlocker {
  id: string;
  school_id: string;
  vehicle_id: string;
  block_type: 'maintenance' | 'inspection' | 'tire_change' | 'repair' | 'charging' | 'other';
  start_at: Date;
  end_at: Date;
  location_branch_id: string | null;
  location_label: string | null;
  notes: string | null;
  created_by_user_id: string | null;
  created_at: Date;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_B_ID = '22222222-2222-4222-8222-222222222222';
const STU_1_ID = '33333333-3333-4333-8333-333333333333';
const BRANCH_1_ID = '44444444-4444-4444-8444-444444444444';
const VEH_PRIMARY_ID = '55555555-5555-4555-8555-555555555555';
const VEH_BACKUP_ID = '66666666-6666-4666-8666-666666666666';
const RIDE_CONF_ID = '77777777-7777-4777-8777-777777777777';

const memDb = {
  users: [] as MemUser[],
  vehicles: [] as MemVehicle[],
  rides: [] as MemRide[],
  blockers: [] as MemBlocker[],
};

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.startsWith('SELECT pg_advisory_xact_lock')) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u, school_name: 'Fahrschule Test' }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, code FROM vehicles WHERE id = $1')) {
    const v = memDb.vehicles.find((x) => x.id === String(params[0]) && x.school_id === String(params[1]));
    return { rows: v ? [{ id: v.id, code: v.code }] : [], rowCount: v ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id FROM vehicles WHERE id = $1')) {
    const v = memDb.vehicles.find((x) => x.id === String(params[0]) && x.school_id === String(params[1]));
    return { rows: v ? [{ id: v.id }] : [], rowCount: v ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, code, transmission, vehicle_type FROM vehicles')) {
    const v = memDb.vehicles.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]) && x.is_active,
    );
    return { rows: v ? [{ ...v }] : [], rowCount: v ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, school_id, instructor_id, default_instructor_id, code, label, vehicle_type, transmission')) {
    const list = memDb.vehicles.filter((v) => v.school_id === String(params[0]));
    return { rows: list.map((v) => ({ ...v })), rowCount: list.length };
  }

  if (sql.startsWith('SELECT id, name FROM branches')) {
    if (String(params[0]) === BRANCH_1_ID) {
      return { rows: [{ id: BRANCH_1_ID, name: 'Filiale Nord' }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('pr.vehicle_id = $2::uuid OR pr.secondary_vehicle_id = $2::uuid')) {
    const schoolId = String(params[0]);
    const vehicleId = String(params[1]);
    const list = memDb.rides.filter(
      (r) =>
        r.school_id === schoolId &&
        (r.vehicle_id === vehicleId || r.secondary_vehicle_id === vehicleId) &&
        r.status === 'confirmed',
    );
    return {
      rows: list.map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const stu = memDb.users.find((u) => u.id === r.student_id);
        return {
          ...r,
          instructor_name: inst?.full_name ?? 'Kollege',
          student_name: stu?.full_name ?? 'Schüler',
          license_class: stu?.license_class ?? 'B',
        };
      }),
      rowCount: list.length,
    };
  }

  if (sql.startsWith('SELECT id, to_char(lesson_date')) {
    const schoolId = String(params[0]);
    const list = memDb.rides.filter((r) => r.school_id === schoolId && r.status === 'confirmed');
    return { rows: list.map((r) => ({ ...r })), rowCount: list.length };
  }

  if (sql.startsWith('SELECT r.id, r.instructor_id, r.student_id, r.vehicle_id')) {
    const schoolId = String(params[0]);
    const dates = (params[1] as string[]) ?? [];
    const list = memDb.rides.filter(
      (r) => r.school_id === schoolId && dates.includes(r.lesson_date) && r.status !== 'cancelled',
    );
    return {
      rows: list.map((r) => ({
        ...r,
        instructor_name: memDb.users.find((u) => u.id === r.instructor_id)?.full_name ?? 'Lehrer',
        student_name: memDb.users.find((u) => u.id === r.student_id)?.full_name ?? 'Schüler',
        vehicle_code: memDb.vehicles.find((v) => v.id === r.vehicle_id)?.code ?? 'V',
        secondary_vehicle_code: null,
      })),
      rowCount: list.length,
    };
  }

  if (sql.startsWith('SELECT vbp.id, vbp.vehicle_id, v.code AS vehicle_code')) {
    const schoolId = String(params[0]);
    const vehIds = (params[1] as string[]) ?? [];
    const rows = memDb.blockers
      .filter((b) => b.school_id === schoolId && vehIds.includes(b.vehicle_id))
      .map((b) => ({
        ...b,
        vehicle_code: memDb.vehicles.find((v) => v.id === b.vehicle_id)?.code ?? 'Fzg',
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM vehicle_blocked_periods vbp')) {
    const schoolId = String(params[0]);
    const vehId = params[1] ? String(params[1]) : null;
    const rows = memDb.blockers
      .filter((b) => b.school_id === schoolId && (!vehId || b.vehicle_id === vehId))
      .map((b) => {
        const v = memDb.vehicles.find((vh) => vh.id === b.vehicle_id);
        return {
          ...b,
          vehicle_code: v?.code ?? 'Fzg',
          vehicle_label: v?.label ?? 'Fzg',
          vehicle_type: v?.vehicle_type ?? 'car_manual',
          vehicle_color: v?.color ?? '#0f766e',
          location_branch_name: b.location_branch_id === BRANCH_1_ID ? 'Filiale Nord' : null,
          created_by_name: 'Admin Alpha',
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT vehicle_id, secondary_vehicle_id, transmission, ai_note FROM planned_rides WHERE id = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('SELECT vehicle_id, secondary_vehicle_id, ai_note FROM planned_rides WHERE id = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE planned_rides SET vehicle_id = $1, secondary_vehicle_id = $2, transmission = $3, ai_note = $4')) {
    const r = memDb.rides.find((x) => x.id === String(params[4]));
    if (r) {
      r.vehicle_id = (params[0] as string) ?? null;
      r.secondary_vehicle_id = (params[1] as string) ?? null;
      r.transmission = String(params[2]) as MemRide['transmission'];
      r.ai_note = (params[3] as string) ?? null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE planned_rides SET status = 'draft', vehicle_id = $1, secondary_vehicle_id = $2, ai_note = $3")) {
    const r = memDb.rides.find((x) => x.id === String(params[3]));
    if (r) {
      r.status = 'draft';
      r.vehicle_id = (params[0] as string) ?? null;
      r.secondary_vehicle_id = (params[1] as string) ?? null;
      r.ai_note = (params[2] as string) ?? null;
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith('INSERT INTO vehicle_blocked_periods')) {
    const blk: MemBlocker = {
      id: randomUUID(),
      school_id: String(params[0]),
      vehicle_id: String(params[1]),
      block_type: String(params[2]) as MemBlocker['block_type'],
      start_at: new Date(String(params[3])),
      end_at: new Date(String(params[4])),
      location_branch_id: (params[5] as string) ?? null,
      location_label: (params[6] as string) ?? null,
      notes: (params[7] as string) ?? null,
      created_by_user_id: (params[8] as string) ?? null,
      created_at: new Date(),
    };
    memDb.blockers.push(blk);
    return { rows: [{ id: blk.id }], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM vehicle_blocked_periods WHERE id = $1 AND school_id = $2')) {
    const idx = memDb.blockers.findIndex(
      (b) => b.id === String(params[0]) && b.school_id === String(params[1]),
    );
    if (idx < 0) return { rows: [], rowCount: 0 };
    memDb.blockers.splice(idx, 1);
    return { rows: [], rowCount: 1 };
  }

  throw new Error(`Unexpected SQL in vehicleBlockersAndEv.test: ${sql}`);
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
import { ScheduleConflictError, checkRideConflictsTx } from '../services/conflicts.js';
import { signJwt } from '../services/crypto.js';
import { evaluateEvVehicleDayChain, getEffectiveEvMaxDriveMinutes } from '../services/evCharging.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import { createAnonymizationSession } from '../services/anonymizer.js';
import { DEFAULT_AI_PLANNING_OPTIONS } from '../services/trainingRules.js';
import { validateSchedulePlan } from '../services/validator.js';
import {
  expandVehicleBlockerToDateWindows,
  vehicleBlockersToExternalBusySlots,
} from '../services/vehicleBlockers.js';
import type { BranchDto, PlannedRideDto, StudentDto, VehicleDto, WorkRulesDto } from '../types.js';

describe('Vehicle blockers & EV charging logic', () => {
  beforeEach(() => {
    memDb.blockers = [];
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
      },
      {
        id: INSTR_B_ID,
        school_id: SCHOOL_ID,
        email: 'colleague@alpha.de',
        role: 'instructor',
        full_name: 'Kollege B',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: STU_1_ID,
        school_id: SCHOOL_ID,
        email: 's1@alpha.de',
        role: 'student',
        full_name: 'Lena Mustermann',
        instructor_id: INSTR_B_ID,
        license_class: 'B78',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
    ];
    memDb.vehicles = [
      {
        id: VEH_PRIMARY_ID,
        school_id: SCHOOL_ID,
        instructor_id: ADMIN_ID,
        default_instructor_id: null,
        code: 'E-CAR 1',
        label: 'VW ID.3',
        vehicle_type: 'car_automatic',
        transmission: 'automatic',
        compatible_classes: ['B78', 'B197'],
        home_location: '',
        home_branch_id: BRANCH_1_ID,
        used_privately: false,
        is_default_for_transmission: true,
        is_active: true,
        color: '#0284c7',
      },
      {
        id: VEH_BACKUP_ID,
        school_id: SCHOOL_ID,
        instructor_id: ADMIN_ID,
        default_instructor_id: INSTR_B_ID,
        code: 'E-CAR 2',
        label: 'Cupra Born',
        vehicle_type: 'car_automatic',
        transmission: 'automatic',
        compatible_classes: ['B78', 'B197'],
        home_location: '',
        home_branch_id: BRANCH_1_ID,
        used_privately: false,
        is_default_for_transmission: false,
        is_active: true,
        color: '#059669',
      },
    ];
    memDb.rides = [
      {
        id: RIDE_CONF_ID,
        school_id: SCHOOL_ID,
        instructor_id: INSTR_B_ID,
        student_id: STU_1_ID,
        vehicle_id: VEH_PRIMARY_ID,
        secondary_vehicle_id: null,
        transmission: 'automatic',
        category: 'regular',
        lesson_date: '2026-12-10',
        start_time: '09:00',
        end_time: '10:30',
        duration_min: 90,
        status: 'confirmed',
        ai_note: null,
      },
    ];
  });

  it('expands multi-day blockers into Berlin day windows accurately', () => {
    const windows = expandVehicleBlockerToDateWindows({
      startAt: '2026-12-10T07:00:00.000Z', // 08:00 Berlin CET
      endAt: '2026-12-11T11:30:00.000Z', // 12:30 Berlin CET
    });
    expect(windows).toEqual([
      { date: '2026-12-10', startTime: '08:00', endTime: '23:59' },
      { date: '2026-12-11', startTime: '00:00', endTime: '12:30' },
    ]);
  });

  it('detects conflicts, reassigns compatible replacement vehicles, and blocks new rides overlapping blocker', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@alpha.de' });

    const checkRes = await app.inject({
      method: 'POST',
      url: '/api/vehicle-blockers/check-conflicts',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        vehicleId: VEH_PRIMARY_ID,
        startAt: '2026-12-10T07:00:00.000Z',
        endAt: '2026-12-10T11:00:00.000Z',
      },
    });
    expect(checkRes.statusCode).toBe(200);
    const checkBody = checkRes.json();
    expect(checkBody.conflicts).toHaveLength(1);
    expect(checkBody.conflicts[0].compatibleReplacementVehicles.map((v: { id: string }) => v.id)).toContain(
      VEH_BACKUP_ID,
    );

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/vehicle-blockers',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        vehicleId: VEH_PRIMARY_ID,
        blockType: 'maintenance',
        startAt: '2026-12-10T07:00:00.000Z', // 08:00-12:00 Berlin
        endAt: '2026-12-10T11:00:00.000Z',
        locationBranchId: BRANCH_1_ID,
        conflictAction: 'reassign_vehicle',
        reassignments: [{ rideId: RIDE_CONF_ID, replacementVehicleId: VEH_BACKUP_ID }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.json().resolvedCount).toBe(1);
    expect(memDb.rides[0].vehicle_id).toBe(VEH_BACKUP_ID);

    // Manual booking on the blocked VEH_PRIMARY_ID must be rejected by checkRideConflictsTx
    const mockClient = {
      query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
    };
    await expect(
      checkRideConflictsTx(mockClient as never, {
        schoolId: SCHOOL_ID,
        candidates: [
          {
            instructorId: ADMIN_ID,
            studentId: STU_1_ID,
            vehicleId: VEH_PRIMARY_ID,
            date: '2026-12-10',
            startTime: '10:30',
            endTime: '11:15',
            status: 'confirmed',
          },
        ],
      }),
    ).rejects.toBeInstanceOf(ScheduleConflictError);

    await app.close();
  });

  it('enforces EV winter/summer charging pauses in validator, promptBuilder, and localOptimizer', () => {
    const branch: BranchDto = {
      id: BRANCH_1_ID,
      schoolId: SCHOOL_ID,
      instructorId: ADMIN_ID,
      name: 'Hauptfiliale Wallbox',
      street: 'Stadtgraben 1',
      postalCode: '94315',
      city: 'Straubing',
      lat: 48.881,
      lng: 12.572,
      color: '#0f766e',
      isDefaultStart: true,
      isDefaultEnd: true,
      isActive: true,
    };
    const evWinter: VehicleDto = {
      id: VEH_PRIMARY_ID,
      schoolId: SCHOOL_ID,
      instructorId: ADMIN_ID,
      code: 'E-ID3',
      label: 'VW ID.3 Elektro',
      vehicleType: 'car_automatic',
      transmission: 'automatic',
      compatibleClasses: ['B78', 'B197'],
      homeLocation: '',
      homeBranchId: BRANCH_1_ID,
      usedPrivately: false,
      isDefaultForTransmission: true,
      isActive: true,
      color: '#0284c7',
      isElectric: true,
      maxConsecutiveDriveMinutes: 200, // Winter 80% = 160 Min. -> two 90-min rides (180 Min.) trigger charging!
      requiredChargeDurationMinutes: 45,
      preferredChargingLocation: BRANCH_1_ID,
      electricSeasonProfile: 'winter',
    };
    expect(getEffectiveEvMaxDriveMinutes(evWinter)).toBe(160);

    const rules: WorkRulesDto = {
      instructorId: ADMIN_ID,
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

    const s1: StudentDto = {
      id: STU_1_ID,
      instructorId: ADMIN_ID,
      email: null,
      hasLogin: false,
      fullName: 'Anna E-Test',
      shortCode: 'AE',
      phone: null,
      homeStreet: 'Theresienplatz 5',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.882,
      homeLng: 12.574,
      defaultBranchId: BRANCH_1_ID,
      licenseClass: 'B78',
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
      desiredLessonsPerWeek: 4,
      lessonDurationMin: 45,
      studentStatus: 'active',
      notes: null,
      isActive: true,
      availabilities: [
        {
          id: 'av1',
          studentId: STU_1_ID,
          dayOfWeek: 4, // Thursday
          specificDate: null,
          startTime: '08:00',
          endTime: '17:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
      nextLessonVehicle: {
        transmission: 'automatic',
        vehicleId: VEH_PRIMARY_ID,
        vehicleCode: evWinter.code,
        vehicleLabel: evWinter.label,
        reason: 'B78',
        source: 'class_rule',
      },
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    };

    const rideA: PlannedRideDto = {
      id: 'r-a',
      instructorId: ADMIN_ID,
      studentId: STU_1_ID,
      branchId: BRANCH_1_ID,
      vehicleId: VEH_PRIMARY_ID,
      secondaryVehicleId: null,
      transmission: 'automatic',
      vehicleCode: evWinter.code,
      vehicleLabel: evWinter.label,
      category: 'regular',
      date: '2026-12-10',
      startTime: '08:00',
      endTime: '09:30',
      durationMin: 90,
      pickupType: 'home',
      pickupLabel: 'Wohnort Anna E-Test',
      pickupAddress: 'Theresienplatz 5, 94315 Straubing',
      pickupLat: 48.882,
      pickupLng: 12.574,
      dropoffType: 'home',
      dropoffLabel: 'Wohnort Anna E-Test',
      dropoffAddress: 'Theresienplatz 5, 94315 Straubing',
      dropoffLat: 48.882,
      dropoffLng: 12.574,
      estimatedDeadheadMin: 3,
      estimatedDeadheadKm: 1.0,
      status: 'confirmed',
      aiNote: null,
      source: 'manual',
    };

    // Proposed AI ride with only 15 min gap after rideA -> cumulative 180 Min. > 160 Min. -> EV_CHARGE_REQUIRED error
    const rideBTooSoon: PlannedRideDto = {
      ...rideA,
      id: 'r-b-soon',
      startTime: '09:45',
      endTime: '11:15',
      status: 'draft',
      source: 'ai',
    };

    const issuesFail = validateSchedulePlan([rideBTooSoon], [rideA], {
      branches: [branch],
      vehicles: [evWinter],
      students: [s1],
      workRules: rules,
      blockedPeriods: [],
      rangeStart: '2026-12-10',
      rangeEnd: '2026-12-10',
      planningOptions: DEFAULT_AI_PLANNING_OPTIONS,
    });
    expect(issuesFail.some((i) => i.code === 'EV_CHARGE_REQUIRED' && i.severity === 'error')).toBe(
      true,
    );

    // With 45 min gap (>= requiredChargeDurationMinutes), cumulative counter resets -> 0 EV errors!
    const rideBAfterCharge: PlannedRideDto = {
      ...rideBTooSoon,
      id: 'r-b-ok',
      startTime: '10:15',
      endTime: '11:45',
    };
    const issuesOk = validateSchedulePlan([rideBAfterCharge], [rideA], {
      branches: [branch],
      vehicles: [evWinter],
      students: [s1],
      workRules: rules,
      blockedPeriods: [],
      rangeStart: '2026-12-10',
      rangeEnd: '2026-12-10',
      planningOptions: DEFAULT_AI_PLANNING_OPTIONS,
    });
    expect(issuesOk.some((i) => i.code === 'EV_CHARGE_REQUIRED')).toBe(false);

    // Explicit charging blocker also resets EV counter
    const chargingSlots = vehicleBlockersToExternalBusySlots(
      [
        {
          id: 'blk-charge',
          schoolId: SCHOOL_ID,
          vehicleId: VEH_PRIMARY_ID,
          blockType: 'charging',
          startAt: '2026-12-10T08:30:00.000Z', // 09:30 Berlin
          endAt: '2026-12-10T09:15:00.000Z', // 10:15 Berlin
          locationBranchId: BRANCH_1_ID,
          locationLabel: 'Filiale Wallbox',
          notes: null,
          createdByUserId: ADMIN_ID,
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      [branch],
      '2026-12-10',
      '2026-12-10',
    );
    const chainWithCharge = evaluateEvVehicleDayChain({
      vehicle: evWinter,
      date: '2026-12-10',
      rides: [rideA, rideBAfterCharge],
      externalVehicleBusySlots: chargingSlots,
    });
    expect(chainWithCharge).toHaveLength(0);

    // Local optimizer with locked 90-min rideA must leave >= 45 min charge gap before next 90-min ride!
    const session = createAnonymizationSession({
      branches: [branch],
      vehicles: [evWinter],
      students: [s1],
      lockedLessons: [rideA],
    });
    const localPlan = generateLocalHeuristicPlan({
      instructorId: ADMIN_ID,
      rangeStart: '2026-12-10',
      rangeEnd: '2026-12-10',
      branches: [branch],
      vehicles: [evWinter],
      students: [s1],
      workRules: rules,
      blockedPeriods: [],
      lockedLessons: [rideA],
      externalVehicleBusySlots: [],
      planningOptions: DEFAULT_AI_PLANNING_OPTIONS,
      session,
    });
    expect(localPlan.validationIssues.some((i) => i.code === 'EV_CHARGE_REQUIRED')).toBe(false);
    expect(localPlan.lessons.length).toBeGreaterThanOrEqual(1);
    expect(localPlan.lessons[0].startTime >= '10:15').toBe(true);

    // Prompt builder exposes winter EV limit & blocker reason cleanly
    const built = buildSchedulingPrompts({
      targetInstructorId: ADMIN_ID,
      rangeStart: '2026-12-10',
      rangeEnd: '2026-12-10',
      branches: [branch],
      vehicles: [evWinter],
      students: [s1],
      workRules: rules,
      blockedPeriods: [],
      lockedLessons: [rideA],
      externalVehicleBusySlots: chargingSlots,
      planningOptions: DEFAULT_AI_PLANNING_OPTIONS,
    });
    expect(built.userPrompt).toContain('"max_consecutive_drive_minutes": 160');
    expect(built.userPrompt).toContain('"source": "vehicle_blocker"');
    expect(built.userPrompt).toContain('"reason": "charging"');
    expect(built.systemPrompt).toContain('E-Auto-Ladefenster');
  });
});
