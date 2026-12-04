import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-efficiency-report-test!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-efficiency-report-test!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MockUser {
  id: string;
  school_id: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  instructor_id: string | null;
  default_branch_id?: string | null;
  license_class: 'B' | 'B197' | 'BE';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  student_status?: string;
  practical_exam_date?: string | null;
  completed_regular_units?: number;
  completed_overland_units?: number;
  completed_highway_units?: number;
  completed_night_units?: number;
  completed_special_units?: number;
}

interface MockVehicle {
  id: string;
  school_id: string;
  code: string;
  label: string;
  vehicle_type: 'car_manual' | 'car_automatic' | 'trailer';
  transmission: 'manual' | 'automatic';
  is_electric: boolean;
  is_active: boolean;
  default_instructor_id: string | null;
}

interface MockRide {
  id: string;
  school_id: string;
  instructor_id: string;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  category: string;
  transmission: 'manual' | 'automatic';
  lesson_date: string;
  duration_min: number;
  counted_units?: number;
  estimated_deadhead_min: number;
  estimated_deadhead_km: number;
  status: string;
  filled_cancelled_ride_id: string | null;
}

interface MockBlocker {
  id: string;
  school_id: string;
  vehicle_id: string;
  block_type: 'maintenance' | 'inspection' | 'tire_change' | 'repair' | 'charging' | 'other';
  start_at: string;
  end_at: string;
}

const SCHOOL_A_ID = 'aaaa1111-1111-4111-8111-111111111111';
const SCHOOL_B_ID = 'bbbb2222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_A_ID = '22222222-2222-4222-8222-222222222222';
const INSTR_B_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_SCHOOL_INSTR_ID = '34444444-4444-4444-8444-444444444444';
const DISPATCHER_ID = '44444444-4444-4444-8444-444444444444';
const STU_1_ID = '55555555-5555-4555-8555-555555555555';
const STU_2_ID = '66666666-6666-4666-8666-666666666666';
const BRANCH_1_ID = '77777777-7777-4777-8777-777777777777';
const OTHER_BRANCH_ID = '78888888-8888-4888-8888-888888888888';
const VEH_EV_ID = '88888888-8888-4888-8888-888888888888';
const VEH_MANUAL_ID = '89999999-9999-4999-8999-999999999999';
const VEH_TRAILER_ID = '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_VEH_ID = '8bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const memDb = {
  schools: new Map<string, { id: string; name: string; address: string; avg_unit_revenue_eur: number | null }>(),
  users: [] as MockUser[],
  branches: [] as Array<{ id: string; school_id: string; name: string }>,
  vehicles: [] as MockVehicle[],
  workRules: [] as Array<{
    instructor_id: string;
    active_days: number[];
    day_schedules: Record<string, unknown> | null;
    start_time: string;
    end_time: string;
    b197_manual_from_lesson: number;
    b197_manual_lesson_count: number | null;
  }>,
  rides: [] as MockRide[],
  blockers: [] as MockBlocker[],
};

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    const school = u ? memDb.schools.get(u.school_id) : undefined;
    return {
      rows: u ? [{ ...u, school_name: school?.name ?? 'Fahrschule Alpha' }] : [],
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

  if (sql.startsWith('SELECT') && sql.includes('avg_unit_revenue_eur') && sql.includes('FROM driving_schools')) {
    const s = memDb.schools.get(String(params[0]));
    return {
      rows: s ? [{ avg_unit_revenue_eur: s.avg_unit_revenue_eur }] : [],
      rowCount: s ? 1 : 0,
    };
  }

  if (sql.startsWith('UPDATE driving_schools SET avg_unit_revenue_eur = $1')) {
    const rate = params[0] === null ? null : Number(params[0]);
    const schoolId = String(params[1]);
    const s = memDb.schools.get(schoolId);
    if (s) s.avg_unit_revenue_eur = rate;
    return { rows: [], rowCount: s ? 1 : 0 };
  }

  if (sql.startsWith("SELECT school_id FROM users WHERE id = $1 AND role IN ('school_admin', 'instructor')")) {
    const u = memDb.users.find(
      (x) => x.id === String(params[0]) && (x.role === 'school_admin' || x.role === 'instructor'),
    );
    return { rows: u ? [{ school_id: u.school_id }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql === 'SELECT school_id FROM vehicles WHERE id = $1') {
    const v = memDb.vehicles.find((x) => x.id === String(params[0]));
    return { rows: v ? [{ school_id: v.school_id }] : [], rowCount: v ? 1 : 0 };
  }

  if (sql === 'SELECT school_id FROM branches WHERE id = $1') {
    const b = memDb.branches.find((x) => x.id === String(params[0]));
    return { rows: b ? [{ school_id: b.school_id }] : [], rowCount: b ? 1 : 0 };
  }

  if (
    sql.includes("SELECT id FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor')") &&
    sql.includes('LIMIT 1')
  ) {
    const first = memDb.users.find(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'school_admin' || u.role === 'instructor') &&
        u.is_active,
    );
    return { rows: first ? [{ id: first.id }] : [], rowCount: first ? 1 : 0 };
  }

  if (
    sql.includes("FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor')") &&
    sql.includes('ORDER BY full_name ASC')
  ) {
    const list = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && (u.role === 'school_admin' || u.role === 'instructor'),
    );
    return {
      rows: list.map((u) => ({ id: u.id, full_name: u.full_name, is_active: u.is_active })),
      rowCount: list.length,
    };
  }

  if (sql.includes('FROM vehicles WHERE school_id = $1')) {
    const list = memDb.vehicles.filter((v) => v.school_id === String(params[0]));
    return { rows: list.map((v) => ({ ...v })), rowCount: list.length };
  }

  if (sql.includes('FROM work_rules wr')) {
    const schoolId = String(params[0]);
    const list = memDb.workRules.filter((wr) => {
      const u = memDb.users.find((x) => x.id === wr.instructor_id);
      return u?.school_id === schoolId;
    });
    return { rows: list.map((wr) => ({ ...wr })), rowCount: list.length };
  }

  if (sql.includes('FROM planned_rides pr LEFT JOIN users inst')) {
    const schoolId = String(params[0]);
    const start = String(params[1]);
    const end = String(params[2]);
    const rows = memDb.rides
      .filter((r) => r.school_id === schoolId && r.lesson_date >= start && r.lesson_date <= end)
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const stu = memDb.users.find((u) => u.id === r.student_id);
        return {
          ...r,
          instructor_name: inst?.full_name ?? 'Fahrlehrer',
          branch_id: r.branch_id ?? stu?.default_branch_id ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes("AND role = 'student'") && sql.includes("student_status = 'active'")) {
    const schoolId = String(params[0]);
    const branchId = params[1] ? String(params[1]) : null;
    const list = memDb.users.filter(
      (u) =>
        u.school_id === schoolId &&
        u.role === 'student' &&
        u.is_active &&
        (u.student_status ?? 'active') === 'active' &&
        (!branchId || u.default_branch_id === branchId),
    );
    return { rows: list.map((u) => ({ ...u })), rowCount: list.length };
  }

  if (sql.includes('FROM planned_rides pr JOIN users stu')) {
    const schoolId = String(params[0]);
    const todayIso = String(params[1]);
    const rows = memDb.rides
      .filter((r) => {
        const stu = memDb.users.find((u) => u.id === r.student_id);
        if (!stu || stu.school_id !== schoolId || !stu.is_active) return false;
        return (
          r.status === 'completed' ||
          (['draft', 'confirmed', 'locked'].includes(r.status) && r.lesson_date >= todayIso)
        );
      })
      .map((r) => ({
        student_id: r.student_id,
        status: r.status,
        category: r.category,
        transmission: r.transmission,
        duration_min: r.duration_min,
        units_count: r.counted_units ?? Math.max(1, Math.round(r.duration_min / 45)),
        lesson_date: r.lesson_date,
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM vehicle_blocked_periods')) {
    const schoolId = String(params[0]);
    const rows = memDb.blockers
      .filter((b) => b.school_id === schoolId)
      .map((b) => ({ ...b }));
    return { rows, rowCount: rows.length };
  }

  throw new Error(`Unexpected SQL in efficiencyReports.test: ${sql}`);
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
import {
  computeEfficiencyReportFromData,
  resolveReportDateRange,
  type ComputeEfficiencyReportInput,
} from '../services/efficiencyReports.js';

function makeComputeInput(
  overrides: Partial<ComputeEfficiencyReportInput> = {},
): ComputeEfficiencyReportInput {
  return {
    schoolId: SCHOOL_A_ID,
    schoolName: 'Fahrschule Alpha',
    generatedAt: '2026-05-20T10:00:00.000Z',
    todayIso: '2026-05-15',
    startDate: '2026-05-01',
    endDate: '2026-05-14', // 14 days -> previous period is 2026-04-17 .. 2026-04-30
    role: 'school_admin',
    canViewAllInstructors: true,
    canEditRevenueRate: true,
    restrictedToInstructorId: null,
    filterInstructorId: null,
    filterVehicleId: null,
    filterBranchId: null,
    avgUnitRevenueEur: 60,
    instructors: [
      { id: INSTR_A_ID, fullName: 'Anna Fahrlehrerin', isActive: true },
      { id: INSTR_B_ID, fullName: 'Bernd Fahrlehrer', isActive: true },
    ],
    vehicles: [
      {
        id: VEH_EV_ID,
        code: 'M-EV 1',
        label: 'VW ID.3',
        vehicleType: 'car_automatic',
        transmission: 'automatic',
        isElectric: true,
        isActive: true,
        defaultInstructorId: INSTR_A_ID,
      },
      {
        id: VEH_MANUAL_ID,
        code: 'M-SW 2',
        label: 'VW Golf Schalt',
        vehicleType: 'car_manual',
        transmission: 'manual',
        isElectric: false,
        isActive: true,
        defaultInstructorId: INSTR_B_ID,
      },
      {
        id: VEH_TRAILER_ID,
        code: 'M-ANH 3',
        label: 'Anhänger BE',
        vehicleType: 'trailer',
        transmission: 'manual',
        isElectric: false,
        isActive: true,
        defaultInstructorId: null,
      },
    ],
    workRules: [
      {
        instructorId: INSTR_A_ID,
        activeDays: [1, 2, 3, 4, 5],
        daySchedules: null,
        startTime: '08:00',
        endTime: '16:00', // 480 min/day
        b197ManualFromLesson: 5,
        b197ManualLessonCount: 10,
      },
      {
        instructorId: INSTR_B_ID,
        activeDays: [1, 2, 3, 4, 5],
        daySchedules: null,
        startTime: '08:00',
        endTime: '16:00',
        b197ManualFromLesson: 5,
        b197ManualLessonCount: 10,
      },
    ],
    rides: [
      // Current period - Instructor A: completed regular (90m + 10m deadhead)
      {
        id: 'r-cur-1',
        instructorId: INSTR_A_ID,
        instructorName: 'Anna Fahrlehrerin',
        studentId: STU_1_ID,
        branchId: BRANCH_1_ID,
        vehicleId: VEH_EV_ID,
        secondaryVehicleId: null,
        category: 'regular',
        transmission: 'automatic',
        date: '2026-05-04',
        durationMin: 90,
        estimatedDeadheadMin: 10,
        estimatedDeadheadKm: 6.5,
        status: 'completed',
        filledCancelledRideId: null,
      },
      // Current period - Instructor A: confirmed future overland (135m + 15m deadhead) & gap-filler rescue!
      {
        id: 'r-cur-2',
        instructorId: INSTR_A_ID,
        instructorName: 'Anna Fahrlehrerin',
        studentId: STU_2_ID,
        branchId: BRANCH_1_ID,
        vehicleId: VEH_EV_ID,
        secondaryVehicleId: null,
        category: 'overland',
        transmission: 'automatic',
        date: '2026-05-12',
        durationMin: 135,
        estimatedDeadheadMin: 15,
        estimatedDeadheadKm: 11.2,
        status: 'confirmed',
        filledCancelledRideId: 'r-cancel-1',
      },
      // Current period - Instructor A: cancelled by student
      {
        id: 'r-cancel-1',
        instructorId: INSTR_A_ID,
        instructorName: 'Anna Fahrlehrerin',
        studentId: STU_1_ID,
        branchId: BRANCH_1_ID,
        vehicleId: VEH_EV_ID,
        secondaryVehicleId: null,
        category: 'regular',
        transmission: 'automatic',
        date: '2026-05-12',
        durationMin: 90,
        estimatedDeadheadMin: 0,
        estimatedDeadheadKm: 0,
        status: 'cancelled_by_student',
        filledCancelledRideId: null,
      },
      // Current period - Instructor B: completed BE ride using manual car + trailer (90m + 5m deadhead)
      {
        id: 'r-cur-3',
        instructorId: INSTR_B_ID,
        instructorName: 'Bernd Fahrlehrer',
        studentId: STU_2_ID,
        branchId: BRANCH_1_ID,
        vehicleId: VEH_MANUAL_ID,
        secondaryVehicleId: VEH_TRAILER_ID,
        category: 'highway',
        transmission: 'manual',
        date: '2026-05-05',
        durationMin: 90,
        estimatedDeadheadMin: 5,
        estimatedDeadheadKm: 3.3,
        status: 'completed',
        filledCancelledRideId: null,
      },
      // Current period - Instructor B: cancelled billable (not counted in productive, counted in cancellations)
      {
        id: 'r-cancel-2',
        instructorId: INSTR_B_ID,
        instructorName: 'Bernd Fahrlehrer',
        studentId: STU_2_ID,
        branchId: BRANCH_1_ID,
        vehicleId: VEH_MANUAL_ID,
        secondaryVehicleId: null,
        category: 'regular',
        transmission: 'manual',
        date: '2026-05-06',
        durationMin: 45,
        estimatedDeadheadMin: 0,
        estimatedDeadheadKm: 0,
        status: 'cancelled_billable',
        filledCancelledRideId: null,
      },
      // Previous period (2026-04-17 .. 2026-04-30): 180m productive, 60m deadhead -> worse efficiency
      {
        id: 'r-prev-1',
        instructorId: INSTR_A_ID,
        instructorName: 'Anna Fahrlehrerin',
        studentId: STU_1_ID,
        branchId: BRANCH_1_ID,
        vehicleId: VEH_EV_ID,
        secondaryVehicleId: null,
        category: 'regular',
        transmission: 'automatic',
        date: '2026-04-20',
        durationMin: 180,
        estimatedDeadheadMin: 60,
        estimatedDeadheadKm: 35,
        status: 'completed',
        filledCancelledRideId: null,
      },
    ],
    vehicleBlockers: [
      // EV charging blocker: 90 min inside current period
      {
        id: 'blk-1',
        vehicleId: VEH_EV_ID,
        blockType: 'charging',
        startAt: '2026-05-05T10:00:00.000Z',
        endAt: '2026-05-05T11:30:00.000Z',
      },
      // Manual car maintenance: 180 min inside current period
      {
        id: 'blk-2',
        vehicleId: VEH_MANUAL_ID,
        blockType: 'maintenance',
        startAt: '2026-05-07T08:00:00.000Z',
        endAt: '2026-05-07T11:00:00.000Z',
      },
    ],
    students: [
      // B197 student with urgent exam in ~3 weeks, needs special rides + manual units
      {
        id: STU_1_ID,
        instructorId: INSTR_A_ID,
        licenseClass: 'B197',
        practicalExamDate: '2026-06-05',
        completedRegularUnits: 6,
        completedOverlandUnits: 3, // needs 5 -> 2 open
        completedHighwayUnits: 2, // needs 4 -> 2 open
        completedNightUnits: 1, // needs 3 -> 2 open
        completedSpecialUnits: 0,
        completedManualRideUnits: 4, // needs 10 -> 6 open
        plannedUnitsByCategory: { overland: 2 },
        plannedManualUnits: 2,
      },
      // BE student, exam outside 8-week horizon
      {
        id: STU_2_ID,
        instructorId: INSTR_B_ID,
        licenseClass: 'BE',
        practicalExamDate: '2026-09-01',
        completedRegularUnits: 4,
        completedOverlandUnits: 3, // needs 3 -> 0 open
        completedHighwayUnits: 1, // needs 1 -> 0 open
        completedNightUnits: 0, // needs 1 -> 1 open
        completedSpecialUnits: 0,
        completedManualRideUnits: 0,
        plannedUnitsByCategory: {},
        plannedManualUnits: 0,
      },
    ],
    ...overrides,
  };
}

describe('resolveReportDateRange', () => {
  it('defaults to a 28-day window ending today and computes equal-length previous window', () => {
    const res = resolveReportDateRange({ todayIso: '2026-05-20' });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.startDate).toBe('2026-04-23');
      expect(res.endDate).toBe('2026-05-20');
      expect(res.daysCount).toBe(28);
      expect(res.previousStartDate).toBe('2026-03-26');
      expect(res.previousEndDate).toBe('2026-04-22');
    }
  });

  it('rejects invalid dates, reversed ranges, and ranges longer than 366 days', () => {
    expect(resolveReportDateRange({ startDate: '2026-05-10', endDate: '2026-05-01' }).ok).toBe(false);
    expect(resolveReportDateRange({ startDate: '2025-01-01', endDate: '2026-02-01' }).ok).toBe(false);
    expect(resolveReportDateRange({ startDate: 'not-a-date', endDate: '2026-05-10' }).ok).toBe(false);
  });
});

describe('computeEfficiencyReportFromData', () => {
  it('aggregates productive Ist/Soll time, deadhead, trends, rescues, blockers, ROI & 8-week forecast', () => {
    const report = computeEfficiencyReportFromData(makeComputeInput());

    // Productive: 90 (completed) + 135 (confirmed) + 90 (completed) = 315 min = 7.0 units
    expect(report.summary.productiveMin).toBe(315);
    expect(report.summary.productiveUnits).toBe(7);
    expect(report.summary.completedMin).toBe(180);
    expect(report.summary.plannedMin).toBe(135);
    expect(report.summary.hasMixedActualAndPlanned).toBe(true);

    // Deadhead: 10 + 15 + 5 = 30 min, 21.0 km; efficiency = 315 / (315 + 30) = 91.3%
    expect(report.summary.deadheadMin).toBe(30);
    expect(report.summary.deadheadKm).toBe(21);
    expect(report.summary.efficiencyPercent).toBe(91.3);
    expect(report.summary.deadheadSharePercent).toBe(8.7);

    // Previous period: 180 min productive, 60 min deadhead -> efficiency 75.0%
    expect(report.trends.previousProductiveMin).toBe(180);
    expect(report.trends.previousDeadheadMin).toBe(60);
    expect(report.trends.productiveMinDeltaPct).toBe(75);
    expect(report.trends.deadheadMinDeltaPct).toBe(-50);
    expect(report.trends.efficiencyDeltaPp).toBe(16.3);

    // Cancellations & gap-filler rescue: 2 cancelled (45m billable + 90m student), 1 rescued (135m = 3.0 units)
    expect(report.summary.cancellations.totalCancelledCount).toBe(2);
    expect(report.summary.cancellations.cancelledByStudentCount).toBe(1);
    expect(report.summary.cancellations.cancelledBillableCount).toBe(1);
    expect(report.summary.cancellations.billableCancelledUnits).toBe(1);
    expect(report.summary.cancellations.rescuedRidesCount).toBe(1);
    expect(report.summary.cancellations.rescuedUnits).toBe(3);
    expect(report.summary.cancellations.rescueRatePercent).toBe(50);

    // ROI @ 60 EUR / 45m:
    // Productive: 7 units * 60 = 420 EUR; Rescued: 3 units * 60 = 180 EUR
    // Saved deadhead vs previous: 60 - 30 = 30 min = 2/3 unit -> 40 EUR
    expect(report.summary.roi).not.toBeNull();
    expect(report.summary.roi?.estimatedProductiveRevenueEur).toBe(420);
    expect(report.summary.roi?.estimatedRescuedRevenueEur).toBe(180);
    expect(report.summary.roi?.estimatedDeadheadCostEquivalentEur).toBe(40);
    expect(report.summary.roi?.estimatedSavedDeadheadEur).toBe(40);

    // Vehicles: EV (225m productive, 90m charging), Manual (90m productive, 180m maintenance), Trailer (90m secondary!)
    expect(report.summary.chargingBlockedMin).toBe(90);
    expect(report.summary.workshopBlockedMin).toBe(180);
    const ev = report.vehicles.find((v) => v.vehicleId === VEH_EV_ID);
    const manual = report.vehicles.find((v) => v.vehicleId === VEH_MANUAL_ID);
    const trailer = report.vehicles.find((v) => v.vehicleId === VEH_TRAILER_ID);
    expect(ev?.productiveMin).toBe(225);
    expect(ev?.chargingBlockedMin).toBe(90);
    expect(manual?.productiveMin).toBe(90);
    expect(manual?.workshopBlockedMin).toBe(180);
    expect(trailer?.productiveMin).toBe(90);

    // 14 days -> daily timeline granularity
    expect(report.timelineGranularity).toBe('day');
    expect(report.timeline).toHaveLength(14);

    // 8-week forecast: STU_1 needs 2 overland + 2 highway + 2 night = 6 SF (2 planned overland -> 4 unscheduled), 6 manual (2 planned -> 4 unscheduled)
    // STU_2 needs 1 night (0 planned -> 1 unscheduled). Urgent exam applies to STU_1 only.
    expect(report.capacityForecast8Weeks.activeStudentsCount).toBe(2);
    expect(report.capacityForecast8Weeks.totalOpenOverlandUnits).toBe(2);
    expect(report.capacityForecast8Weeks.totalOpenHighwayUnits).toBe(2);
    expect(report.capacityForecast8Weeks.totalOpenNightUnits).toBe(3);
    expect(report.capacityForecast8Weeks.totalOpenSpecialUnits).toBe(7);
    expect(report.capacityForecast8Weeks.unscheduledSpecialUnits).toBe(5);
    expect(report.capacityForecast8Weeks.b197StudentsNeedingManualCount).toBe(1);
    expect(report.capacityForecast8Weeks.totalOpenB197ManualUnits).toBe(6);
    expect(report.capacityForecast8Weeks.unscheduledB197ManualUnits).toBe(4);
    expect(report.capacityForecast8Weeks.urgentExamStudentsCount).toBe(1);
    expect(report.capacityForecast8Weeks.urgentOpenSpecialUnits).toBe(6);
    expect(report.capacityForecast8Weeks.urgentOpenB197ManualUnits).toBe(6);
  });

  it('strictly isolates instructor scope to own metrics while preserving general vehicle utilization', () => {
    const report = computeEfficiencyReportFromData(
      makeComputeInput({
        role: 'instructor',
        canViewAllInstructors: false,
        canEditRevenueRate: false,
        restrictedToInstructorId: INSTR_A_ID,
        filterInstructorId: INSTR_A_ID,
      }),
    );

    expect(report.roleScope.canViewAllInstructors).toBe(false);
    expect(report.roleScope.restrictedToInstructorId).toBe(INSTR_A_ID);
    // Only Instructor A's rides count in summary (90 + 135 = 225 min)
    expect(report.summary.productiveMin).toBe(225);
    expect(report.instructors).toHaveLength(1);
    expect(report.instructors[0]?.instructorId).toBe(INSTR_A_ID);
    // All school vehicles remain visible with full school-wide utilization (no colleague revenue leaked)
    expect(report.vehicles).toHaveLength(3);
    expect(report.vehicles.find((v) => v.vehicleId === VEH_MANUAL_ID)?.productiveMin).toBe(90);
    // 8-week forecast also scoped to Instructor A's students only (STU_1)
    expect(report.capacityForecast8Weeks.activeStudentsCount).toBe(1);
    expect(report.capacityForecast8Weeks.totalOpenNightUnits).toBe(2);
  });
});

describe('Report & school revenue-rate HTTP routes', () => {
  beforeEach(() => {
    memDb.schools.clear();
    memDb.schools.set(SCHOOL_A_ID, {
      id: SCHOOL_A_ID,
      name: 'Fahrschule Alpha',
      address: 'Hauptstr. 1',
      avg_unit_revenue_eur: 60,
    });
    memDb.schools.set(SCHOOL_B_ID, {
      id: SCHOOL_B_ID,
      name: 'Fahrschule Beta',
      address: 'Nebenstr. 2',
      avg_unit_revenue_eur: 55,
    });

    memDb.users = [
      {
        id: ADMIN_ID,
        school_id: SCHOOL_A_ID,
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
        id: INSTR_A_ID,
        school_id: SCHOOL_A_ID,
        email: 'anna@alpha.de',
        role: 'instructor',
        full_name: 'Anna Fahrlehrerin',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: INSTR_B_ID,
        school_id: SCHOOL_A_ID,
        email: 'bernd@alpha.de',
        role: 'instructor',
        full_name: 'Bernd Fahrlehrer',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: OTHER_SCHOOL_INSTR_ID,
        school_id: SCHOOL_B_ID,
        email: 'other@beta.de',
        role: 'instructor',
        full_name: 'Other Beta',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: DISPATCHER_ID,
        school_id: SCHOOL_A_ID,
        email: 'dispo@alpha.de',
        role: 'dispatcher',
        full_name: 'Büro Dispo',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: STU_1_ID,
        school_id: SCHOOL_A_ID,
        email: 's1@alpha.de',
        role: 'student',
        full_name: 'Max Schüler',
        instructor_id: INSTR_A_ID,
        default_branch_id: BRANCH_1_ID,
        license_class: 'B197',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        student_status: 'active',
        completed_regular_units: 6,
        completed_overland_units: 3,
        completed_highway_units: 2,
        completed_night_units: 1,
        completed_special_units: 0,
      },
    ];

    memDb.branches = [
      { id: BRANCH_1_ID, school_id: SCHOOL_A_ID, name: 'Hauptfiliale' },
      { id: OTHER_BRANCH_ID, school_id: SCHOOL_B_ID, name: 'Beta Filiale' },
    ];

    memDb.vehicles = [
      {
        id: VEH_EV_ID,
        school_id: SCHOOL_A_ID,
        code: 'M-EV 1',
        label: 'VW ID.3',
        vehicle_type: 'car_automatic',
        transmission: 'automatic',
        is_electric: true,
        is_active: true,
        default_instructor_id: INSTR_A_ID,
      },
      {
        id: OTHER_VEH_ID,
        school_id: SCHOOL_B_ID,
        code: 'B-X 9',
        label: 'Fremdwagen',
        vehicle_type: 'car_manual',
        transmission: 'manual',
        is_electric: false,
        is_active: true,
        default_instructor_id: OTHER_SCHOOL_INSTR_ID,
      },
    ];

    memDb.workRules = [
      {
        instructor_id: INSTR_A_ID,
        active_days: [1, 2, 3, 4, 5],
        day_schedules: null,
        start_time: '08:00',
        end_time: '16:00',
        b197_manual_from_lesson: 5,
        b197_manual_lesson_count: 10,
      },
    ];

    memDb.rides = [
      {
        id: 'r-http-1',
        school_id: SCHOOL_A_ID,
        instructor_id: INSTR_A_ID,
        student_id: STU_1_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_EV_ID,
        secondary_vehicle_id: null,
        category: 'regular',
        transmission: 'automatic',
        lesson_date: '2026-05-05',
        duration_min: 90,
        counted_units: 2,
        estimated_deadhead_min: 10,
        estimated_deadhead_km: 5,
        status: 'completed',
        filled_cancelled_ride_id: null,
      },
      {
        id: 'r-http-2',
        school_id: SCHOOL_A_ID,
        instructor_id: INSTR_B_ID,
        student_id: STU_1_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_EV_ID,
        secondary_vehicle_id: null,
        category: 'overland',
        transmission: 'automatic',
        lesson_date: '2026-05-06',
        duration_min: 135,
        counted_units: 3,
        estimated_deadhead_min: 15,
        estimated_deadhead_km: 8,
        status: 'confirmed',
        filled_cancelled_ride_id: 'r-http-cancel',
      },
    ];

    memDb.blockers = [];
  });

  it('enforces role boundaries on GET /api/reports/efficiency', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@alpha.de' });
    const dispoToken = signJwt({ sub: DISPATCHER_ID, role: 'dispatcher', email: 'dispo@alpha.de' });
    const instrAToken = signJwt({ sub: INSTR_A_ID, role: 'instructor', email: 'anna@alpha.de' });
    const studentToken = signJwt({ sub: STU_1_ID, role: 'student', email: 's1@alpha.de' });

    // Student blocked (403)
    const studentRes = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-05-01&endDate=2026-05-14',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(studentRes.statusCode).toBe(403);

    // Instructor requesting another instructor's KPIs blocked (403)
    const instrForbiddenRes = await app.inject({
      method: 'GET',
      url: `/api/reports/efficiency?startDate=2026-05-01&endDate=2026-05-14&instructorId=${INSTR_B_ID}`,
      headers: { authorization: `Bearer ${instrAToken}` },
    });
    expect(instrForbiddenRes.statusCode).toBe(403);

    // Instructor without foreign instructorId receives only self in instructors table, still 200
    const instrOwnRes = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-05-01&endDate=2026-05-14',
      headers: { authorization: `Bearer ${instrAToken}` },
    });
    expect(instrOwnRes.statusCode).toBe(200);
    const instrBody = instrOwnRes.json();
    expect(instrBody.roleScope.canViewAllInstructors).toBe(false);
    expect(instrBody.roleScope.restrictedToInstructorId).toBe(INSTR_A_ID);
    expect(instrBody.summary.productiveMin).toBe(90);
    expect(instrBody.instructors).toHaveLength(1);
    expect(instrBody.instructors[0].instructorId).toBe(INSTR_A_ID);
    expect(instrBody.vehicles[0].productiveMin).toBe(225);

    // Dispatcher sees full team but cannot edit ROI rate
    const dispoRes = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-05-01&endDate=2026-05-14',
      headers: { authorization: `Bearer ${dispoToken}` },
    });
    expect(dispoRes.statusCode).toBe(200);
    const dispoBody = dispoRes.json();
    expect(dispoBody.roleScope.canViewAllInstructors).toBe(true);
    expect(dispoBody.roleScope.canEditRevenueRate).toBe(false);
    expect(dispoBody.summary.productiveMin).toBe(225);

    // School admin sees all & can edit ROI rate; cross-tenant checks reject foreign entities
    const adminRes = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-05-01&endDate=2026-05-14',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminRes.statusCode).toBe(200);
    expect(adminRes.json().roleScope.canEditRevenueRate).toBe(true);
    expect(adminRes.json().summary.cancellations.rescuedRidesCount).toBe(1);

    const foreignInstrRes = await app.inject({
      method: 'GET',
      url: `/api/reports/efficiency?startDate=2026-05-01&endDate=2026-05-14&instructorId=${OTHER_SCHOOL_INSTR_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(foreignInstrRes.statusCode).toBe(403);

    const foreignVehRes = await app.inject({
      method: 'GET',
      url: `/api/reports/efficiency?startDate=2026-05-01&endDate=2026-05-14&vehicleId=${OTHER_VEH_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(foreignVehRes.statusCode).toBe(404);

    const badDateRes = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-05-14&endDate=2026-05-01',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(badDateRes.statusCode).toBe(400);

    await app.close();
  });

  it('allows only school_admin to update avgUnitRevenueEur via PATCH /api/school/revenue-rate', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@alpha.de' });
    const instrToken = signJwt({ sub: INSTR_A_ID, role: 'instructor', email: 'anna@alpha.de' });

    const forbiddenRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/revenue-rate',
      headers: { authorization: `Bearer ${instrToken}` },
      payload: { avgUnitRevenueEur: 75 },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    const invalidRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/revenue-rate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { avgUnitRevenueEur: -10 },
    });
    expect(invalidRes.statusCode).toBe(400);

    const okRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/revenue-rate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { avgUnitRevenueEur: 62.5 },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().avgUnitRevenueEur).toBe(62.5);
    expect(okRes.json().school.avgUnitRevenueEur).toBe(62.5);

    const clearRes = await app.inject({
      method: 'PATCH',
      url: '/api/school/revenue-rate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { avgUnitRevenueEur: null },
    });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json().avgUnitRevenueEur).toBeNull();

    await app.close();
  });
});
