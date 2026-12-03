import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-billing-sync-test!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-billing-sync-test!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface TestUser {
  id: string;
  school_id: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code?: string | null;
  instructor_id: string | null;
  default_branch_id?: string | null;
  license_class: 'B' | 'B197' | 'BE';
  lesson_duration_min?: number;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
}

interface TestRide {
  id: string;
  school_id: string;
  instructor_id: string;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  category: 'regular' | 'overland' | 'highway' | 'night' | 'special_class' | 'practical_exam';
  lesson_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  lesson_topic: string | null;
  internal_notes: string | null;
  status: string;
  cancellation_reason: string | null;
  billing_sync_status: 'pending' | 'exported' | 'synced' | 'ignored';
  billing_synced_at: Date | null;
  billing_synced_by_user_id: string | null;
  ai_note: string | null;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const OTHER_SCHOOL_ID = 'bbbb2222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTR_A_ID = '22222222-2222-4222-8222-222222222222';
const INSTR_B_ID = '33333333-3333-4333-8333-333333333333';
const DISPATCHER_ID = '44444444-4444-4444-8444-444444444444';
const STU_1_ID = '55555555-5555-4555-8555-555555555555';
const STU_2_ID = '66666666-6666-4666-8666-666666666666';
const BRANCH_1_ID = '77777777-7777-4777-8777-777777777777';
const VEH_1_ID = '88888888-8888-4888-8888-888888888888';

const RIDE_1 = '91111111-1111-4111-8111-111111111111';
const RIDE_2 = '92222222-2222-4222-8222-222222222222';
const RIDE_3_BILLABLE_CANCEL = '93333333-3333-4333-8333-333333333333';
const RIDE_4_FREE_CANCEL = '94444444-4444-4444-8444-444444444444';
const RIDE_5_OTHER_INSTR = '95555555-5555-4555-8555-555555555555';
const RIDE_6_OTHER_SCHOOL = '96666666-6666-4666-8666-666666666666';

const memDb = {
  users: [] as TestUser[],
  rides: [] as TestRide[],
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
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Alpha' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes("pr.status IN ('completed', 'cancelled_billable')")) {
    const schoolId = String(params[0]);
    const filterInstructorId = params[1] ? String(params[1]) : null;
    const filterStartDate = params[2] ? String(params[2]) : null;
    const filterEndDate = params[3] ? String(params[3]) : null;
    const filterBranchId = params[4] ? String(params[4]) : null;
    const filterStudentId = params[5] ? String(params[5]) : null;
    const statusFilter = String(params[6] ?? 'open');

    const rows = memDb.rides
      .filter((r) => r.school_id === schoolId)
      .filter((r) => r.status === 'completed' || r.status === 'cancelled_billable')
      .filter((r) => !filterInstructorId || r.instructor_id === filterInstructorId)
      .filter((r) => !filterStartDate || r.lesson_date >= filterStartDate)
      .filter((r) => !filterEndDate || r.lesson_date <= filterEndDate)
      .filter((r) => !filterStudentId || r.student_id === filterStudentId)
      .filter((r) => {
        const stu = memDb.users.find((u) => u.id === r.student_id);
        const effBranch = r.branch_id ?? stu?.default_branch_id ?? null;
        return !filterBranchId || effBranch === filterBranchId;
      })
      .filter((r) => {
        if (statusFilter === 'all') return true;
        if (statusFilter === 'open') {
          return r.billing_sync_status === 'pending' || r.billing_sync_status === 'exported';
        }
        return r.billing_sync_status === statusFilter;
      })
      .map((r) => {
        const stu = memDb.users.find((u) => u.id === r.student_id);
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        const syncU = r.billing_synced_by_user_id
          ? memDb.users.find((u) => u.id === r.billing_synced_by_user_id)
          : undefined;
        return {
          ...r,
          student_name: stu?.full_name ?? 'Schüler',
          student_short_code: stu?.short_code ?? null,
          license_class: stu?.license_class ?? 'B',
          student_lesson_duration_min: stu?.lesson_duration_min ?? 45,
          student_default_branch_id: stu?.default_branch_id ?? null,
          instructor_name: inst?.full_name ?? 'Fahrlehrer',
          branch_name: r.branch_id === BRANCH_1_ID ? 'Hauptfiliale' : null,
          vehicle_code: r.vehicle_id === VEH_1_ID ? 'M-FS 100' : 'Fahrzeug',
          vehicle_label: 'VW Golf',
          vehicle_type: 'car_manual',
          secondary_vehicle_code: null,
          secondary_vehicle_label: null,
          secondary_vehicle_type: null,
          billing_synced_by_name: syncU?.full_name ?? null,
          default_unit_duration: 45,
        };
      });

    return { rows, rowCount: rows.length };
  }

  if (sql.includes("role IN ('school_admin', 'instructor')") && sql.includes('is_active = TRUE')) {
    const list = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && (u.role === 'school_admin' || u.role === 'instructor'),
    );
    return { rows: list.map((u) => ({ id: u.id, full_name: u.full_name })), rowCount: list.length };
  }

  if (sql.includes('FROM branches')) {
    return { rows: [{ id: BRANCH_1_ID, name: 'Hauptfiliale' }], rowCount: 1 };
  }

  if (sql.includes("FROM users WHERE (school_id = $1 OR instructor_id = $1) AND role = 'student'")) {
    const list = memDb.users.filter((u) => u.school_id === String(params[0]) && u.role === 'student');
    return {
      rows: list.map((u) => ({ id: u.id, full_name: u.full_name, license_class: u.license_class })),
      rowCount: list.length,
    };
  }

  if (sql.startsWith('UPDATE planned_rides SET billing_sync_status = $1')) {
    const nextStatus = String(params[0]) as TestRide['billing_sync_status'];
    const userId = String(params[1]);
    const rideIds = (params[2] as string[]) ?? [];
    const schoolId = String(params[3]);
    const isInstructorOnly = Boolean(params[4]);
    const updatedIds: Array<{ id: string }> = [];

    for (const r of memDb.rides) {
      if (
        rideIds.includes(r.id) &&
        r.school_id === schoolId &&
        (!isInstructorOnly || r.instructor_id === userId) &&
        (r.status === 'completed' || r.status === 'cancelled_billable')
      ) {
        r.billing_sync_status = nextStatus;
        if (nextStatus === 'pending') {
          r.billing_synced_at = null;
          r.billing_synced_by_user_id = null;
        } else {
          r.billing_synced_at = new Date();
          r.billing_synced_by_user_id = userId;
        }
        updatedIds.push({ id: r.id });
      }
    }
    return { rows: updatedIds, rowCount: updatedIds.length };
  }

  if (sql.includes('SELECT COUNT(*)::text AS cnt FROM planned_rides')) {
    const scopeId = String(params[0]);
    const isInstr = !sql.includes('school_id');
    const cnt = memDb.rides.filter(
      (r) =>
        (isInstr ? r.instructor_id === scopeId : r.school_id === scopeId) &&
        (r.status === 'completed' || r.status === 'cancelled_billable') &&
        (r.billing_sync_status === 'pending' || r.billing_sync_status === 'exported'),
    ).length;
    return { rows: [{ cnt: String(cnt) }], rowCount: 1 };
  }

  throw new Error(`Unexpected SQL in billingSync.test: ${sql}`);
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

describe('Billing sync routes (GET /api/billing-sync & POST /api/billing-sync/mark-synced)', () => {
  beforeEach(() => {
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
        id: INSTR_A_ID,
        school_id: SCHOOL_ID,
        email: 'a@alpha.de',
        role: 'instructor',
        full_name: 'Fahrlehrer A',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: INSTR_B_ID,
        school_id: SCHOOL_ID,
        email: 'b@alpha.de',
        role: 'instructor',
        full_name: 'Fahrlehrer B',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: DISPATCHER_ID,
        school_id: SCHOOL_ID,
        email: 'buero@alpha.de',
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
        school_id: SCHOOL_ID,
        email: 's1@alpha.de',
        role: 'student',
        full_name: 'Clara Beispiel',
        short_code: 'CB-01',
        instructor_id: INSTR_A_ID,
        default_branch_id: BRANCH_1_ID,
        license_class: 'B197',
        lesson_duration_min: 45,
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: STU_2_ID,
        school_id: SCHOOL_ID,
        email: 's2@alpha.de',
        role: 'student',
        full_name: 'Felix Test',
        short_code: 'FT-02',
        instructor_id: INSTR_B_ID,
        default_branch_id: BRANCH_1_ID,
        license_class: 'B',
        lesson_duration_min: 45,
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
    ];

    memDb.rides = [
      {
        id: RIDE_1,
        school_id: SCHOOL_ID,
        instructor_id: INSTR_A_ID,
        student_id: STU_1_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_1_ID,
        secondary_vehicle_id: null,
        category: 'regular',
        lesson_date: '2026-12-01',
        start_time: '09:00',
        end_time: '10:30',
        duration_min: 90,
        lesson_topic: 'Abbiegen & Vorfahrt',
        internal_notes: 'Privatnote intern',
        status: 'completed',
        cancellation_reason: null,
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        ai_note: null,
      },
      {
        id: RIDE_2,
        school_id: SCHOOL_ID,
        instructor_id: INSTR_A_ID,
        student_id: STU_1_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_1_ID,
        secondary_vehicle_id: null,
        category: 'highway',
        lesson_date: '2026-12-02',
        start_time: '11:00',
        end_time: '12:30',
        duration_min: 90,
        lesson_topic: 'Autobahn Einfahren',
        internal_notes: null,
        status: 'completed',
        cancellation_reason: null,
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        ai_note: null,
      },
      {
        id: RIDE_3_BILLABLE_CANCEL,
        school_id: SCHOOL_ID,
        instructor_id: INSTR_A_ID,
        student_id: STU_1_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_1_ID,
        secondary_vehicle_id: null,
        category: 'regular',
        lesson_date: '2026-12-03',
        start_time: '14:00',
        end_time: '14:45',
        duration_min: 45,
        lesson_topic: null,
        internal_notes: null,
        status: 'cancelled_billable',
        cancellation_reason: 'Kurzfristig 2h vorher abgesagt',
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        ai_note: null,
      },
      {
        id: RIDE_4_FREE_CANCEL,
        school_id: SCHOOL_ID,
        instructor_id: INSTR_A_ID,
        student_id: STU_1_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_1_ID,
        secondary_vehicle_id: null,
        category: 'regular',
        lesson_date: '2026-12-03',
        start_time: '15:00',
        end_time: '15:45',
        duration_min: 45,
        lesson_topic: null,
        internal_notes: null,
        status: 'cancelled',
        cancellation_reason: 'Kulanz',
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        ai_note: null,
      },
      {
        id: RIDE_5_OTHER_INSTR,
        school_id: SCHOOL_ID,
        instructor_id: INSTR_B_ID,
        student_id: STU_2_ID,
        branch_id: BRANCH_1_ID,
        vehicle_id: VEH_1_ID,
        secondary_vehicle_id: null,
        category: 'overland',
        lesson_date: '2026-12-02',
        start_time: '13:00',
        end_time: '14:30',
        duration_min: 90,
        lesson_topic: 'Überland Bundesstraße',
        internal_notes: null,
        status: 'completed',
        cancellation_reason: null,
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        ai_note: null,
      },
      {
        id: RIDE_6_OTHER_SCHOOL,
        school_id: OTHER_SCHOOL_ID,
        instructor_id: '99999999-9999-4999-8999-999999999999',
        student_id: '98888888-8888-4888-8888-888888888888',
        branch_id: null,
        vehicle_id: null,
        secondary_vehicle_id: null,
        category: 'regular',
        lesson_date: '2026-12-02',
        start_time: '10:00',
        end_time: '10:45',
        duration_min: 45,
        lesson_topic: null,
        internal_notes: null,
        status: 'completed',
        cancellation_reason: null,
        billing_sync_status: 'pending',
        billing_synced_at: null,
        billing_synced_by_user_id: null,
        ai_note: null,
      },
    ];
  });

  it('groups completed and cancelled_billable rides, excludes free cancellations, and respects role scope', async () => {
    const app = await createApp();
    const dispoToken = signJwt({
      sub: DISPATCHER_ID,
      role: 'dispatcher',
      email: 'buero@alpha.de',
    });

    const resDispo = await app.inject({
      method: 'GET',
      url: '/api/billing-sync?status=open',
      headers: { Authorization: `Bearer ${dispoToken}` },
    });
    expect(resDispo.statusCode).toBe(200);
    const body = resDispo.json();
    expect(body.summary.totalRides).toBe(4);
    expect(body.summary.totalUnits).toBe(7); // 2 + 2 + 1 + 2
    expect(body.summary.billableCancelCount).toBe(1);
    expect(body.groups).toHaveLength(2);

    const clara = body.groups.find((g: { studentId: string }) => g.studentId === STU_1_ID);
    expect(clara.breakdown.regular.units).toBe(2);
    expect(clara.breakdown.highway.units).toBe(2);
    expect(clara.breakdown.cancelledBillable.units).toBe(1);
    expect(clara.rides.some((r: { id: string }) => r.id === RIDE_4_FREE_CANCEL)).toBe(false);

    // Instructor A only sees own rides (not Instructor B's RIDE_5)
    const instrAToken = signJwt({
      sub: INSTR_A_ID,
      role: 'instructor',
      email: 'a@alpha.de',
    });
    const resInstr = await app.inject({
      method: 'GET',
      url: '/api/billing-sync?status=open',
      headers: { Authorization: `Bearer ${instrAToken}` },
    });
    expect(resInstr.statusCode).toBe(200);
    expect(resInstr.json().summary.totalRides).toBe(3);

    await app.close();
  });

  it('marks rides as synced/exported/ignored and supports undo back to pending with audit fields', async () => {
    const app = await createApp();
    const dispoToken = signJwt({
      sub: DISPATCHER_ID,
      role: 'dispatcher',
      email: 'buero@alpha.de',
    });

    const resSync = await app.inject({
      method: 'POST',
      url: '/api/billing-sync/mark-synced',
      headers: { Authorization: `Bearer ${dispoToken}` },
      payload: {
        rideIds: [RIDE_1, RIDE_3_BILLABLE_CANCEL, RIDE_6_OTHER_SCHOOL],
        status: 'synced',
      },
    });
    expect(resSync.statusCode).toBe(200);
    const syncBody = resSync.json();
    // RIDE_6 belongs to another school and MUST NOT be touched
    expect(syncBody.updatedCount).toBe(2);
    expect(syncBody.openBillingSyncCount).toBe(2);
    expect(memDb.rides.find((r) => r.id === RIDE_1)?.billing_sync_status).toBe('synced');
    expect(memDb.rides.find((r) => r.id === RIDE_1)?.billing_synced_by_user_id).toBe(DISPATCHER_ID);
    expect(memDb.rides.find((r) => r.id === RIDE_6_OTHER_SCHOOL)?.billing_sync_status).toBe('pending');

    // Undo RIDE_3 back to pending
    const resUndo = await app.inject({
      method: 'POST',
      url: '/api/billing-sync/mark-synced',
      headers: { Authorization: `Bearer ${dispoToken}` },
      payload: {
        rideIds: [RIDE_3_BILLABLE_CANCEL],
        status: 'pending',
      },
    });
    expect(resUndo.statusCode).toBe(200);
    expect(resUndo.json().openBillingSyncCount).toBe(3);
    const ride3 = memDb.rides.find((r) => r.id === RIDE_3_BILLABLE_CANCEL);
    expect(ride3?.billing_sync_status).toBe('pending');
    expect(ride3?.billing_synced_at).toBeNull();
    expect(ride3?.billing_synced_by_user_id).toBeNull();

    await app.close();
  });
});
