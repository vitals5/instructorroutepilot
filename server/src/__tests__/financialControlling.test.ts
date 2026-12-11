import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LicenseClass } from '../types.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-m6-financial-ctrl!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-m6-financial-ctrl!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const BRANCH_NORD_ID = 'bbbb2222-2222-4222-8222-222222222201';
const BRANCH_SUED_ID = 'bbbb2222-2222-4222-8222-222222222202';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTRUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const DISPATCHER_ID = '22222222-2222-4222-8222-222222222223';
const STU_B_ID = '33333333-3333-4333-8333-333333333301';
const STU_BE_ID = '33333333-3333-4333-8333-333333333302';
const VEH_GOLF_ID = '44444444-4444-4444-8444-444444444401';
const VEH_TRAILER_ID = '44444444-4444-4444-8444-444444444402';

interface MemTariffRow {
  school_id: string;
  license_class: string;
  regular_unit_eur: number;
  special_overland_unit_eur: number;
  special_highway_unit_eur: number;
  special_night_unit_eur: number;
  special_class_unit_eur: number;
  practical_exam_fee_eur: number;
  cancellation_fee_unit_eur: number;
  updated_at: Date;
}

interface MemVehCostRow {
  school_id: string;
  vehicle_id: string;
  cost_per_km_eur: number;
  monthly_fixed_cost_eur: number;
  estimated_lesson_km_per_unit: number;
  updated_at: Date;
}

interface MemInstCostRow {
  school_id: string;
  instructor_id: string;
  teaching_hourly_cost_eur: number;
  idle_hourly_cost_eur: number;
  monthly_fixed_overhead_eur: number;
  updated_at: Date;
}

const memDb = {
  users: [] as Array<Record<string, any>>,
  vehicles: [] as Array<Record<string, any>>,
  branches: [] as Array<Record<string, any>>,
  workRules: [] as Array<Record<string, any>>,
  rides: [] as Array<Record<string, any>>,
  tariffs: [] as MemTariffRow[],
  vehicleCosts: [] as MemVehCostRow[],
  instructorCosts: [] as MemInstCostRow[],
  audits: [] as Array<Record<string, unknown>>,
};

function normSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: any[]; rowCount: number } {
  const sql = normSql(rawSql);

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ ok: 1 }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.audits.push({
      event_type: params[0],
      user_id: params[1],
      details: params[3],
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Controlling GmbH', session_version: 1 }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('SELECT id, name, address, dpa_accepted_at')) {
    return {
      rows: [
        {
          id: SCHOOL_ID,
          name: 'Fahrschule Controlling GmbH',
          address: 'Leopoldstr. 1, 80802 München',
          dpa_accepted_at: null,
          dpa_version: null,
          created_at: new Date(),
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT avg_unit_revenue_eur FROM driving_schools')) {
    return { rows: [{ avg_unit_revenue_eur: 62 }], rowCount: 1 };
  }

  // Financial settings CRUD
  if (sql.includes('FROM school_tariff_rates')) {
    return {
      rows: memDb.tariffs.filter((t) => t.school_id === String(params[0])),
      rowCount: memDb.tariffs.length,
    };
  }
  if (sql.includes('FROM vehicle_cost_profiles')) {
    return {
      rows: memDb.vehicleCosts.filter((v) => v.school_id === String(params[0])),
      rowCount: memDb.vehicleCosts.length,
    };
  }
  if (sql.includes('FROM instructor_cost_profiles')) {
    return {
      rows: memDb.instructorCosts.filter((i) => i.school_id === String(params[0])),
      rowCount: memDb.instructorCosts.length,
    };
  }
  if (sql.startsWith('INSERT INTO school_tariff_rates')) {
    const row: MemTariffRow = {
      school_id: String(params[0]),
      license_class: String(params[1]),
      regular_unit_eur: Number(params[2]),
      special_overland_unit_eur: Number(params[3]),
      special_highway_unit_eur: Number(params[4]),
      special_night_unit_eur: Number(params[5]),
      special_class_unit_eur: Number(params[6]),
      practical_exam_fee_eur: Number(params[7]),
      cancellation_fee_unit_eur: Number(params[8]),
      updated_at: new Date(),
    };
    const idx = memDb.tariffs.findIndex(
      (t) => t.school_id === row.school_id && t.license_class === row.license_class,
    );
    if (idx >= 0) memDb.tariffs[idx] = row;
    else memDb.tariffs.push(row);
    return { rows: [], rowCount: 1 };
  }
  if (sql.startsWith('INSERT INTO vehicle_cost_profiles')) {
    const row: MemVehCostRow = {
      school_id: String(params[0]),
      vehicle_id: String(params[1]),
      cost_per_km_eur: Number(params[2]),
      monthly_fixed_cost_eur: Number(params[3]),
      estimated_lesson_km_per_unit: Number(params[4]),
      updated_at: new Date(),
    };
    const idx = memDb.vehicleCosts.findIndex(
      (v) => v.school_id === row.school_id && v.vehicle_id === row.vehicle_id,
    );
    if (idx >= 0) memDb.vehicleCosts[idx] = row;
    else memDb.vehicleCosts.push(row);
    return { rows: [], rowCount: 1 };
  }
  if (sql.startsWith('INSERT INTO instructor_cost_profiles')) {
    const row: MemInstCostRow = {
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      teaching_hourly_cost_eur: Number(params[2]),
      idle_hourly_cost_eur: Number(params[3]),
      monthly_fixed_overhead_eur: Number(params[4]),
      updated_at: new Date(),
    };
    const idx = memDb.instructorCosts.findIndex(
      (i) => i.school_id === row.school_id && i.instructor_id === row.instructor_id,
    );
    if (idx >= 0) memDb.instructorCosts[idx] = row;
    else memDb.instructorCosts.push(row);
    return { rows: [], rowCount: 1 };
  }

  // Vehicles, branches, instructors, work_rules, rides, students
  if (sql.includes('FROM vehicles') && sql.includes('WHERE school_id = $1')) {
    const rows = memDb.vehicles.filter((v) => v.school_id === String(params[0]));
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM branches') && sql.includes('WHERE school_id = $1')) {
    const rows = memDb.branches.filter((b) => b.school_id === String(params[0]));
    return { rows, rowCount: rows.length };
  }
  if (
    sql.includes("FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor')")
  ) {
    const rows = memDb.users.filter(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'school_admin' || u.role === 'instructor'),
    );
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM work_rules wr')) {
    return { rows: memDb.workRules, rowCount: memDb.workRules.length };
  }
  if (sql.includes('FROM planned_rides pr LEFT JOIN users inst')) {
    const start = String(params[1]);
    const end = String(params[2]);
    const rows = memDb.rides
      .filter((r) => r.lesson_date >= start && r.lesson_date <= end)
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const stu = memDb.users.find((u) => u.id === r.student_id);
        return {
          ...r,
          instructor_name: inst?.full_name ?? 'Fahrlehrer',
          branch_id: r.branch_id ?? stu?.default_branch_id ?? null,
          student_license_class: stu?.license_class ?? 'B',
        };
      });
    return { rows, rowCount: rows.length };
  }
  if (sql.includes("role = 'student'") && sql.includes("student_status = 'active'")) {
    const rows = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && u.role === 'student',
    );
    return { rows, rowCount: rows.length };
  }
  if (sql.includes('FROM planned_rides pr JOIN users stu')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes('FROM vehicle_blocked_periods')) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes('FROM vehicle_availability_rules')) {
    return { rows: [], rowCount: 0 };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => {
  const query = async (sql: string, params?: unknown[]) => runMockQuery(sql, params);
  return {
    getPool: () => ({ query }),
    withTransaction: async <T>(fn: (client: { query: typeof query }) => Promise<T>): Promise<T> =>
      fn({ query }),
    checkDatabaseHealth: async () => true,
  };
});

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';
import { computeEfficiencyReportFromData } from '../services/efficiencyReports.js';

function makeJwt(userId: string) {
  const u = memDb.users.find((x) => x.id === userId)!;
  return signJwt({
    sub: u.id,
    email: u.email,
    role: u.role,
    fullName: u.full_name,
    instructorId: u.instructor_id,
    schoolId: u.school_id,
  });
}

describe('LH-M06 Financial Controlling, DB I/II Calculation, Role Boundaries & Settings API', () => {
  beforeEach(() => {
    memDb.tariffs = [];
    memDb.vehicleCosts = [];
    memDb.instructorCosts = [];
    memDb.audits = [];

    memDb.branches = [
      { id: BRANCH_NORD_ID, school_id: SCHOOL_ID, name: 'Filiale Nord' },
      { id: BRANCH_SUED_ID, school_id: SCHOOL_ID, name: 'Filiale Süd' },
    ];

    memDb.users = [
      {
        id: ADMIN_ID,
        school_id: SCHOOL_ID,
        email: 'admin@ctrl.test',
        role: 'school_admin',
        full_name: 'Clara Chefin',
        instructor_id: null,
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: INSTRUCTOR_ID,
        school_id: SCHOOL_ID,
        email: 'inst@ctrl.test',
        role: 'instructor',
        full_name: 'Ingo Instruktor',
        instructor_id: null,
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: DISPATCHER_ID,
        school_id: SCHOOL_ID,
        email: 'disp@ctrl.test',
        role: 'dispatcher',
        full_name: 'Dora Dispo',
        instructor_id: null,
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: STU_B_ID,
        school_id: SCHOOL_ID,
        email: 'stu-b@ctrl.test',
        role: 'student',
        full_name: 'Ben Klasse-B',
        license_class: 'B',
        default_branch_id: BRANCH_NORD_ID,
        instructor_id: INSTRUCTOR_ID,
        is_active: true,
        student_status: 'active',
        completed_regular_units: 2,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
      },
      {
        id: STU_BE_ID,
        school_id: SCHOOL_ID,
        email: 'stu-be@ctrl.test',
        role: 'student',
        full_name: 'Emil Klasse-BE',
        license_class: 'BE',
        default_branch_id: BRANCH_SUED_ID,
        instructor_id: ADMIN_ID,
        is_active: true,
        student_status: 'active',
        completed_regular_units: 0,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 1,
      },
    ];

    memDb.vehicles = [
      {
        id: VEH_GOLF_ID,
        school_id: SCHOOL_ID,
        code: 'M-GOLF 1',
        label: 'VW Golf Schalter',
        vehicle_type: 'car_manual',
        transmission: 'manual',
        is_electric: false,
        is_active: true,
        default_instructor_id: INSTRUCTOR_ID,
        availability_mode: 'unrestricted',
      },
      {
        id: VEH_TRAILER_ID,
        school_id: SCHOOL_ID,
        code: 'M-ANH 2',
        label: 'BE Gespann',
        vehicle_type: 'trailer',
        transmission: 'manual',
        is_electric: false,
        is_active: true,
        default_instructor_id: ADMIN_ID,
        availability_mode: 'unrestricted',
      },
    ];

    memDb.workRules = [
      {
        instructor_id: INSTRUCTOR_ID,
        active_days: [1, 2, 3, 4, 5],
        day_schedules: null,
        start_time: '08:00',
        end_time: '18:00',
        b197_manual_from_lesson: 5,
        b197_manual_lesson_count: 10,
      },
      {
        instructor_id: ADMIN_ID,
        active_days: [1, 2, 3, 4, 5],
        day_schedules: null,
        start_time: '08:00',
        end_time: '18:00',
        b197_manual_from_lesson: 5,
        b197_manual_lesson_count: 10,
      },
    ];

    memDb.rides = [
      // Monday 2026-12-07 09:00-10:30 (2 units B regular, AI plan, 5m / 3km deadhead)
      {
        id: randomUUID(),
        instructor_id: INSTRUCTOR_ID,
        student_id: STU_B_ID,
        branch_id: BRANCH_NORD_ID,
        vehicle_id: VEH_GOLF_ID,
        secondary_vehicle_id: null,
        category: 'regular',
        transmission: 'manual',
        lesson_date: '2026-12-07',
        start_time: '09:00',
        source: 'ai',
        duration_min: 90,
        estimated_deadhead_min: 5,
        estimated_deadhead_km: 3,
        status: 'completed',
        filled_cancelled_ride_id: null,
      },
      // Monday 2026-12-07 11:15-12:45 -> after 10:30 + 15m deadhead => 30m unpaid idle gap!
      {
        id: randomUUID(),
        instructor_id: INSTRUCTOR_ID,
        student_id: STU_B_ID,
        branch_id: BRANCH_NORD_ID,
        vehicle_id: VEH_GOLF_ID,
        secondary_vehicle_id: null,
        category: 'practical_exam',
        transmission: 'manual',
        lesson_date: '2026-12-07',
        start_time: '11:15',
        source: 'manual',
        duration_min: 60,
        estimated_deadhead_min: 15,
        estimated_deadhead_km: 12,
        status: 'completed',
        filled_cancelled_ride_id: null,
      },
      // Tuesday 2026-12-08 16:00-17:30 (2 units BE special_class, manual, 20m / 15km deadhead)
      {
        id: randomUUID(),
        instructor_id: ADMIN_ID,
        student_id: STU_BE_ID,
        branch_id: BRANCH_SUED_ID,
        vehicle_id: VEH_TRAILER_ID,
        secondary_vehicle_id: null,
        category: 'special_class',
        transmission: 'manual',
        lesson_date: '2026-12-08',
        start_time: '16:00',
        source: 'manual',
        duration_min: 90,
        estimated_deadhead_min: 20,
        estimated_deadhead_km: 15,
        status: 'confirmed',
        filled_cancelled_ride_id: null,
      },
      // Billable cancellation for Ben (45 min = 1 unit cancellation fee)
      {
        id: randomUUID(),
        instructor_id: INSTRUCTOR_ID,
        student_id: STU_B_ID,
        branch_id: BRANCH_NORD_ID,
        vehicle_id: VEH_GOLF_ID,
        secondary_vehicle_id: null,
        category: 'regular',
        transmission: 'manual',
        lesson_date: '2026-12-09',
        start_time: '14:00',
        source: 'manual',
        duration_min: 45,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'cancelled_billable',
        filled_cancelled_ride_id: null,
      },
    ];
  });

  it('strictly restricts financial settings & controlling KPIs to school_admin', async () => {
    const app = await createApp();
    const adminJwt = makeJwt(ADMIN_ID);
    const instJwt = makeJwt(INSTRUCTOR_ID);
    const dispJwt = makeJwt(DISPATCHER_ID);

    // Non-admins blocked from GET & PUT /api/school/financial-settings
    for (const badJwt of [instJwt, dispJwt]) {
      const r1 = await app.inject({
        method: 'GET',
        url: '/api/school/financial-settings',
        headers: { authorization: `Bearer ${badJwt}` },
      });
      expect(r1.statusCode).toBe(403);

      const r2 = await app.inject({
        method: 'PUT',
        url: '/api/school/financial-settings',
        headers: { authorization: `Bearer ${badJwt}` },
        payload: { tariffRates: [] },
      });
      expect(r2.statusCode).toBe(403);
    }

    // Admin can GET & PUT financial settings
    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/school/financial-settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        tariffRates: [
          {
            licenseClass: 'B',
            regularUnitEur: 65,
            specialOverlandUnitEur: 75,
            specialHighwayUnitEur: 75,
            specialNightUnitEur: 80,
            specialClassUnitEur: 80,
            practicalExamFeeEur: 210,
            cancellationFeeUnitEur: 55,
          },
          {
            licenseClass: 'BE',
            regularUnitEur: 78,
            specialOverlandUnitEur: 85,
            specialHighwayUnitEur: 85,
            specialNightUnitEur: 90,
            specialClassUnitEur: 85,
            practicalExamFeeEur: 230,
            cancellationFeeUnitEur: 65,
          },
        ],
        vehicleCostProfiles: [
          {
            vehicleId: VEH_GOLF_ID,
            costPerKmEur: 0.5,
            monthlyFixedCostEur: 600,
            estimatedLessonKmPerUnit: 20,
          },
          {
            vehicleId: VEH_TRAILER_ID,
            costPerKmEur: 0.7,
            monthlyFixedCostEur: 300,
            estimatedLessonKmPerUnit: 25,
          },
        ],
        instructorCostProfiles: [
          {
            instructorId: INSTRUCTOR_ID,
            teachingHourlyCostEur: 36,
            idleHourlyCostEur: 24,
            monthlyFixedOverheadEur: 300,
          },
          {
            instructorId: ADMIN_ID,
            teachingHourlyCostEur: 40,
            idleHourlyCostEur: 30,
            monthlyFixedOverheadEur: 0,
          },
        ],
      },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json().ok).toBe(true);

    // Instructor & Dispatcher NEVER receive financialControlling in GET /api/reports/efficiency
    const instRep = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-12-01&endDate=2026-12-30',
      headers: { authorization: `Bearer ${instJwt}` },
    });
    expect(instRep.statusCode).toBe(200);
    expect(instRep.json().financialControlling).toBeNull();

    const dispRep = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-12-01&endDate=2026-12-30',
      headers: { authorization: `Bearer ${dispJwt}` },
    });
    expect(dispRep.statusCode).toBe(200);
    expect(dispRep.json().financialControlling).toBeNull();

    // school_admin receives full DB I / DB II controlling report
    const adminRep = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-12-01&endDate=2026-12-30',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(adminRep.statusCode).toBe(200);
    const fin = adminRep.json().financialControlling;
    expect(fin).toBeTruthy();

    // Revenue check:
    // B regular 2 units @ 65 = 130
    // B practical_exam = 210
    // BE special_class 2 units @ 85 = 170
    // B cancelled_billable 1 unit @ 55 = 55
    // Total revenue = 565.00 EUR
    expect(fin.totals.lessonRevenueEur).toBe(300);
    expect(fin.totals.examRevenueEur).toBe(210);
    expect(fin.totals.cancellationFeeRevenueEur).toBe(55);
    expect(fin.totals.revenueEur).toBe(565);

    // Distances & deadhead:
    // Ride 1 (B Golf): trainKm = 2*20 = 40, deadheadKm = 3 -> varVehCost = 43*0.5 = 21.50
    // Ride 2 (B Golf): trainKm = (60/45)*20 = 26.6667, deadheadKm = 12 -> varVehCost = 38.6667*0.5 = 19.3333
    // Ride 3 (BE Trailer): trainKm = 2*25 = 50, deadheadKm = 15 -> varVehCost = 65*0.7 = 45.50
    // Total deadheadKm = 30.0 km; deadheadMin = 5+15+20 = 40 min
    expect(fin.totals.deadheadKm).toBe(30);
    expect(fin.totals.deadheadMin).toBe(40);
    // Intra-day unpaid idle gap on Monday 2026-12-07 between 10:30 + 15m and 11:15 = 30m
    expect(fin.totals.idleGapMin).toBe(30);

    // Deadhead cost = Golf (3+12)*0.5 + Trailer 15*0.7 + Ingo (20/60)*24 + Clara (20/60)*30
    // = 7.5 + 10.5 + 8 + 10 = 36.00 EUR
    expect(fin.totals.deadheadTotalCostEur).toBe(36);

    // Teaching personnel = Ingo (150/60)*36=90 + Clara (90/60)*40=60 => 150.00 EUR
    expect(fin.totals.teachingPersonnelCostEur).toBe(150);
    // Idle + deadhead personnel = Ingo ((20+30)/60)*24=20 + Clara (20/60)*30=10 => 30.00 EUR
    expect(fin.totals.idleAndDeadheadPersonnelCostEur).toBe(30);
    // DB I = 565 - 86.33 - 150 - 30 = 298.67 EUR
    expect(fin.totals.contributionMargin1Eur).toBe(298.67);
    expect(fin.totals.contributionMargin2Eur).toBeLessThan(fin.totals.contributionMargin1Eur);

    // AI vs Manual comparison (AI: 5m/3km; Manual avg: (15+20)/2=17.5m / (12+15)/2=13.5km)
    expect(fin.aiVsManualDeadhead.aiRidesCount).toBe(1);
    expect(fin.aiVsManualDeadhead.manualRidesCount).toBe(2);
    expect(fin.aiVsManualDeadhead.aiAvgDeadheadKm).toBe(3);
    expect(fin.aiVsManualDeadhead.manualAvgDeadheadKm).toBe(13.5);
    expect(fin.aiVsManualDeadhead.estimatedDeadheadSavingsEur).toBeGreaterThan(0);

    // All 4 dimensions populated without any student PII
    expect(fin.byInstructor.length).toBe(2);
    expect(fin.byVehicle.length).toBe(2);
    expect(fin.byBranch.map((b: any) => b.label)).toEqual(
      expect.arrayContaining(['Filiale Nord', 'Filiale Süd']),
    );
    expect(fin.byLicenseClass.map((c: any) => c.key)).toEqual(
      expect.arrayContaining(['B', 'BE']),
    );

    // Heatmap contains populated Mon 09-11 (35 EUR/h -> medium) and Mon 11-13 (exam -> high)
    const monMorning = fin.weekdaySlotHeatmap.find(
      (h: any) => h.weekday === 1 && h.slotKey === '09-11',
    );
    expect(monMorning?.ridesCount).toBe(1);
    expect(monMorning?.db1PerHourEur).toBe(35);
    expect(monMorning?.profitabilityTier).toBe('medium');

    const monExam = fin.weekdaySlotHeatmap.find(
      (h: any) => h.weekday === 1 && h.slotKey === '11-13',
    );
    expect(monExam?.ridesCount).toBe(1);
    expect(monExam?.profitabilityTier).toBe('high');

    // licenseClass=BE filter isolates only class BE
    const beFiltered = await app.inject({
      method: 'GET',
      url: '/api/reports/efficiency?startDate=2026-12-01&endDate=2026-12-30&licenseClass=BE',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(beFiltered.statusCode).toBe(200);
    expect(beFiltered.json().filters.licenseClass).toBe('BE');
    expect(beFiltered.json().financialControlling.totals.revenueEur).toBe(170);

    await app.close();
  });

  it('prorates monthly fixed costs cleanly over exact period length for DB II', () => {
    // Pure calculation check over 30-day period
    const res = computeEfficiencyReportFromData({
      schoolId: SCHOOL_ID,
      schoolName: 'Test School',
      todayIso: '2026-12-15',
      startDate: '2026-12-01',
      endDate: '2026-12-31', // 31 days
      role: 'school_admin',
      canViewAllInstructors: true,
      canEditRevenueRate: true,
      restrictedToInstructorId: null,
      filterInstructorId: null,
      filterVehicleId: null,
      filterBranchId: null,
      filterLicenseClass: null,
      avgUnitRevenueEur: 62,
      instructors: [{ id: INSTRUCTOR_ID, fullName: 'Ingo', isActive: true }],
      vehicles: [
        {
          id: VEH_GOLF_ID,
          code: 'M-1',
          label: 'Golf',
          vehicleType: 'car_manual',
          transmission: 'manual',
          isElectric: false,
          isActive: true,
          defaultInstructorId: INSTRUCTOR_ID,
        },
      ],
      workRules: [
        {
          instructorId: INSTRUCTOR_ID,
          activeDays: [1, 2, 3, 4, 5],
          daySchedules: null,
          startTime: '08:00',
          endTime: '18:00',
          b197ManualFromLesson: 5,
          b197ManualLessonCount: 10,
        },
      ],
      rides: [
        {
          id: 'r1',
          instructorId: INSTRUCTOR_ID,
          studentId: STU_B_ID,
          branchId: BRANCH_NORD_ID,
          vehicleId: VEH_GOLF_ID,
          secondaryVehicleId: null,
          category: 'regular',
          transmission: 'manual',
          date: '2026-12-07',
          startTime: '09:00',
          source: 'ai',
          studentLicenseClass: 'B' as LicenseClass,
          durationMin: 90,
          estimatedDeadheadMin: 0,
          estimatedDeadheadKm: 0,
          status: 'completed',
          filledCancelledRideId: null,
        },
      ],
      vehicleBlockers: [],
      students: [],
      branches: [{ id: BRANCH_NORD_ID, name: 'Nord' }],
      financialSettings: {
        schoolId: SCHOOL_ID,
        defaultAvgUnitRevenueEur: 62,
        tariffRates: [
          {
            licenseClass: 'B',
            regularUnitEur: 70,
            specialOverlandUnitEur: 80,
            specialHighwayUnitEur: 80,
            specialNightUnitEur: 85,
            specialClassUnitEur: 85,
            practicalExamFeeEur: 200,
            cancellationFeeUnitEur: 60,
          },
        ],
        vehicleCostProfiles: [
          {
            vehicleId: VEH_GOLF_ID,
            costPerKmEur: 0.5,
            monthlyFixedCostEur: 300,
            estimatedLessonKmPerUnit: 20,
          },
        ],
        instructorCostProfiles: [
          {
            instructorId: INSTRUCTOR_ID,
            teachingHourlyCostEur: 30,
            idleHourlyCostEur: 20,
            monthlyFixedOverheadEur: 100,
          },
        ],
        updatedAt: null,
      },
    });

    const fin = res.financialControlling!;
    // Rev = 2*70 = 140; VarVeh = 2*20*0.5 = 20; Pers = 1.5*30 = 45 => DB1 = 75
    expect(fin.totals.revenueEur).toBe(140);
    expect(fin.totals.contributionMargin1Eur).toBe(75);
    // 31 / 30.4375 = 1.02 periodMonths => Fixed = (300 + 100) * 1.02 = 408
    expect(fin.periodMonths).toBe(1.02);
    expect(fin.totals.totalFixedCostEur).toBe(408);
    expect(fin.totals.contributionMargin2Eur).toBe(-333);
  });
});
