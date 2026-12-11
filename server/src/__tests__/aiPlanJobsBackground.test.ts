import { randomUUID } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-ai-jobs-bg-resume!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-ai-jobs-bg-resume!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

const TEST_VAPID = generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = TEST_VAPID.publicKey;
process.env.VAPID_PRIVATE_KEY = TEST_VAPID.privateKey;
process.env.VAPID_SUBJECT = 'mailto:instructorroutepilot@vs-net.de';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const INSTR_ID = '22222222-2222-4222-8222-222222222222';
const STU_1_ID = '33333333-3333-4333-8333-333333333333';
const BRANCH_1_ID = '44444444-4444-4444-8444-444444444444';
const VEH_1_ID = '55555555-5555-4555-8555-555555555555';

interface StoredAiPlanJobMem {
  id: string;
  school_id: string | null;
  instructor_id: string;
  created_by_user_id: string;
  created_by_role: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  phase: string;
  phase_label: string;
  phase_detail: string | null;
  attempt: number;
  model: string | null;
  reasoning_effort: string | null;
  timeout_ms: number;
  range_start: string;
  range_end: string;
  student_count: number;
  geocoding_progress: unknown;
  detected_rides_count: number;
  reasoning_buffer: string;
  reasoning_chars: number;
  reasoning_truncated: boolean;
  started_at: Date;
  attempt_started_at?: Date | null;
  finished_at: Date | null;
  phase_timings: unknown;
  proposal_json: unknown;
  error_message: string | null;
  error_code: string | null;
  diagnostic_report_id: string | null;
  diagnostic_report_code: string | null;
  acknowledged_at: Date | null;
  updated_at: Date;
}

const memDb = {
  users: [] as Record<string, unknown>[],
  school: {
    id: SCHOOL_ID,
    name: 'Fahrschule Straubing Test',
    address: 'Stadtgraben 1, 94315 Straubing',
  },
  branches: [] as Record<string, unknown>[],
  vehicles: [] as Record<string, unknown>[],
  workRules: [] as Record<string, unknown>[],
  availabilities: [] as Record<string, unknown>[],
  rides: [] as Record<string, unknown>[],
  pushSubscriptions: [] as Record<string, unknown>[],
  aiPlanJobs: new Map<string, StoredAiPlanJobMem>(),
};

let targetPlanDate = '2099-05-05';
let targetWeekday = 2;

function resetMemDb() {
  memDb.aiPlanJobs.clear();
  memDb.rides = [];
  memDb.users = [
    {
      id: INSTR_ID,
      school_id: SCHOOL_ID,
      email: 'lukas@fahrschule.de',
      role: 'instructor',
      full_name: 'Lukas Fahrlehrer',
      instructor_id: null,
      license_class: 'B',
      home_street: 'Werkstr. 1',
      home_postal_code: '94315',
      home_city: 'Straubing',
      home_lat: 48.88,
      home_lng: 12.56,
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
      completed_lessons_count: 2,
      completed_regular_units: 2,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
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
      label: 'VW Golf',
      vehicle_type: 'car_manual',
      transmission: 'manual',
      compatible_classes: ['B', 'B197'],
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
      active_days: [1, 2, 3, 4, 5, 6, 7],
      day_schedules: {
        mon: { enabled: true, start: '08:00', end: '19:30' },
        tue: { enabled: true, start: '08:00', end: '19:30' },
        wed: { enabled: true, start: '08:00', end: '19:30' },
        thu: { enabled: true, start: '08:00', end: '19:30' },
        fri: { enabled: true, start: '08:00', end: '19:30' },
        sat: { enabled: true, start: '08:00', end: '19:30' },
        sun: { enabled: true, start: '08:00', end: '19:30' },
      },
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
      id: 'av-1',
      student_id: STU_1_ID,
      day_of_week: targetWeekday,
      specific_date: targetPlanDate,
      start_time: '08:00',
      end_time: '14:00',
      pickup_override_address: null,
      pickup_override_lat: null,
      pickup_override_lng: null,
      is_exclusion: false,
      note: null,
    },
  ];
  memDb.pushSubscriptions = [
    {
      id: randomUUID(),
      user_id: INSTR_ID,
      school_id: SCHOOL_ID,
      endpoint: 'https://fcm.googleapis.com/fcm/send/android-device-1',
      p256dh_key: 'BOr7fakeKey',
      auth_key: 'fakeAuth',
      device_label: 'Chrome auf Android',
      is_active: true,
      last_used_at: null,
      created_at: new Date(),
    },
  ];
}

function runMockSql(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: memDb.school.name, session_version: 1 }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.includes('FROM users') && sql.includes("role = 'student'") && sql.includes('school_id')) {
    return {
      rows: memDb.users.filter((u) => u.school_id === String(params[0]) && u.role === 'student'),
      rowCount: 1,
    };
  }

  if (sql.includes('FROM users') && sql.includes("role IN ('school_admin', 'instructor')") && sql.includes('school_id')) {
    const staff = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && (u.role === 'school_admin' || u.role === 'instructor'),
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

  if (sql.includes('FROM driving_schools') && sql.startsWith('SELECT')) {
    return {
      rows: String(params[0]) === SCHOOL_ID ? [{ ...memDb.school }] : [],
      rowCount: String(params[0]) === SCHOOL_ID ? 1 : 0,
    };
  }

  if (sql.includes('FROM branches')) {
    return { rows: memDb.branches.map((b) => ({ ...b })), rowCount: memDb.branches.length };
  }

  if (sql.includes('FROM vehicles')) {
    return {
      rows: memDb.vehicles.map((v) => ({ ...v, default_instructor_name: 'Lukas Fahrlehrer' })),
      rowCount: memDb.vehicles.length,
    };
  }

  if (sql.includes('FROM work_rules') || sql.includes('FROM instructor_work_rules')) {
    return { rows: memDb.workRules.map((w) => ({ ...w })), rowCount: memDb.workRules.length };
  }

  if (sql.includes('FROM student_availabilities')) {
    return { rows: memDb.availabilities.map((a) => ({ ...a })), rowCount: memDb.availabilities.length };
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

  if (sql.startsWith('INSERT INTO ai_plan_jobs')) {
    const id = String(params[0]);
    const existing = memDb.aiPlanJobs.get(id);
    const ackedAt = existing?.acknowledged_at ?? (params[29] ? new Date(params[29] as Date) : null);
    const row: StoredAiPlanJobMem = {
      id,
      school_id: params[1] ? String(params[1]) : null,
      instructor_id: String(params[2]),
      created_by_user_id: String(params[3]),
      created_by_role: String(params[4]),
      status: params[5] as StoredAiPlanJobMem['status'],
      phase: String(params[6]),
      phase_label: String(params[7]),
      phase_detail: params[8] ? String(params[8]) : null,
      attempt: Number(params[9] ?? 1),
      model: params[10] ? String(params[10]) : null,
      reasoning_effort: params[11] ? String(params[11]) : null,
      timeout_ms: Number(params[12] ?? 300000),
      range_start: String(params[13]),
      range_end: String(params[14]),
      student_count: Number(params[15] ?? 0),
      geocoding_progress: params[16] ? JSON.parse(String(params[16])) : null,
      detected_rides_count: Number(params[17] ?? 0),
      reasoning_buffer: String(params[18] ?? ''),
      reasoning_chars: Number(params[19] ?? 0),
      reasoning_truncated: Boolean(params[20]),
      started_at: params[21] instanceof Date ? params[21] : new Date(String(params[21])),
      attempt_started_at:
        params[30] instanceof Date
          ? params[30]
          : params[30]
            ? new Date(String(params[30]))
            : params[21] instanceof Date
              ? params[21]
              : new Date(String(params[21])),
      finished_at: params[22] ? (params[22] instanceof Date ? params[22] : new Date(String(params[22]))) : null,
      phase_timings: params[23] ? JSON.parse(String(params[23])) : {},
      proposal_json: params[24] ? JSON.parse(String(params[24])) : null,
      error_message: params[25] ? String(params[25]) : null,
      error_code: params[26] ? String(params[26]) : null,
      diagnostic_report_id: params[27] ? String(params[27]) : null,
      diagnostic_report_code: params[28] ? String(params[28]) : null,
      acknowledged_at: ackedAt,
      updated_at: new Date(),
    };
    memDb.aiPlanJobs.set(id, row);
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM ai_plan_jobs') && sql.includes('WHERE id = $1')) {
    const row = memDb.aiPlanJobs.get(String(params[0]));
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }

  if (sql.includes('FROM ai_plan_jobs') && sql.includes('acknowledged_at IS NULL')) {
    const instrId = String(params[0]);
    const schoolId = params[1] ? String(params[1]) : null;
    const matched = Array.from(memDb.aiPlanJobs.values())
      .filter(
        (j) =>
          j.instructor_id === instrId &&
          (!schoolId || j.school_id === schoolId) &&
          j.acknowledged_at === null &&
          (j.status === 'running' || j.status === 'completed' || j.status === 'failed'),
      )
      .sort((a, b) => {
        if (a.status === 'running' && b.status !== 'running') return -1;
        if (b.status === 'running' && a.status !== 'running') return 1;
        return b.started_at.getTime() - a.started_at.getTime();
      });
    return { rows: matched[0] ? [{ ...matched[0] }] : [], rowCount: matched[0] ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE ai_plan_jobs SET acknowledged_at')) {
    const id = String(params[0]);
    const row = memDb.aiPlanJobs.get(id);
    if (row && !row.acknowledged_at) {
      row.acknowledged_at = new Date();
      row.updated_at = new Date();
    }
    return { rows: [], rowCount: row ? 1 : 0 };
  }

  if (sql.includes('UPDATE ai_plan_jobs') && sql.includes("error_code = 'SERVER_RESTARTED'")) {
    let count = 0;
    for (const row of memDb.aiPlanJobs.values()) {
      if (row.status === 'running') {
        row.status = 'failed';
        row.phase = 'failed';
        row.phase_label = 'Server-Neustart während der Planung';
        row.error_code = 'SERVER_RESTARTED';
        row.error_message =
          'Der Server wurde während der KI-Planung neu gestartet. Bitte Planung erneut starten.';
        row.finished_at = new Date();
        row.updated_at = new Date();
        count += 1;
      }
    }
    return { rows: [], rowCount: count };
  }

  if (sql.includes('FROM push_subscriptions') && sql.includes('user_id = $1')) {
    const subs = memDb.pushSubscriptions.filter(
      (s) => s.user_id === String(params[0]) && s.is_active !== false,
    );
    return { rows: subs.map((s) => ({ ...s })), rowCount: subs.length };
  }

  if (sql.startsWith('UPDATE push_subscriptions SET last_used_at')) {
    return { rows: [], rowCount: 1 };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => ({
  getPool: () => ({
    query: vi.fn(async (sql: string, params?: unknown[]) => runMockSql(sql, params ?? [])),
    connect: vi.fn(async () => ({
      query: vi.fn(async (sql: string, params?: unknown[]) => runMockSql(sql, params ?? [])),
      release: vi.fn(),
    })),
  }),
  withTransaction: vi.fn(
    async (
      fn: (client: { query: (sql: string, params?: unknown[]) => Promise<unknown> }) => Promise<unknown>,
    ) =>
      fn({
        query: vi.fn(async (sql: string, params?: unknown[]) => runMockSql(sql, params ?? [])),
      }),
  ),
}));

import { createApp } from '../app.js';
import {
  clearAiPlanJobsForTest,
  markOrphanedRunningJobsInDb,
} from '../services/aiPlanJobs.js';
import { signJwt } from '../services/crypto.js';
import { addDays, todayBerlinIso } from '../services/dateUtils.js';
import { setWebPushSenderForTest } from '../services/webPush.js';

describe('AI Plan Background Persistence, Mobile Resume & Completion Web Push', () => {
  const sentPushes: Array<{ endpoint: string; payload: Record<string, unknown> }> = [];

  beforeEach(() => {
    targetPlanDate = addDays(todayBerlinIso(), 2);
    const utcDay = new Date(`${targetPlanDate}T12:00:00Z`).getUTCDay();
    targetWeekday = utcDay === 0 ? 7 : utcDay;
    resetMemDb();
    clearAiPlanJobsForTest();
    sentPushes.length = 0;
    setWebPushSenderForTest(async (sub, payloadJson) => {
      sentPushes.push({
        endpoint: sub.endpoint,
        payload: JSON.parse(payloadJson) as Record<string, unknown>,
      });
      return { statusCode: 201 };
    });
  });

  afterEach(() => {
    clearAiPlanJobsForTest();
    setWebPushSenderForTest(null);
    vi.clearAllMocks();
  });

  it('persists finished AI plan job in PostgreSQL across RAM clears, supports /latest & /acknowledge, and sends completion push without PII', async () => {
    const app = await createApp();
    const token = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'lukas@fahrschule.de' });

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan/jobs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        rangeStart: targetPlanDate,
        rangeEnd: targetPlanDate,
        selectedStudentIds: [STU_1_ID],
      },
    });
    expect(startRes.statusCode).toBe(202);
    const { jobId } = startRes.json() as { jobId: string };
    expect(jobId).toBeTruthy();

    // Wait briefly until async heuristic fallback completes
    let finalPoll: { status: string; proposal?: { lessons: unknown[] } | null } | null = null;
    for (let i = 0; i < 40; i += 1) {
      const pRes = await app.inject({
        method: 'GET',
        url: `/api/instructor/ai/plan/jobs/${jobId}`,
        headers: { authorization: `Bearer ${token}` },
      });
      if (pRes.statusCode === 200) {
        const body = pRes.json();
        if (body.status === 'completed' || body.status === 'failed') {
          finalPoll = body;
          break;
        }
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    expect(finalPoll?.status).toBe('completed');
    expect((finalPoll?.proposal?.lessons ?? []).length).toBeGreaterThanOrEqual(1);

    // Wait a tick for async Web Push dispatch
    await new Promise((r) => setTimeout(r, 40));
    expect(sentPushes).toHaveLength(1);
    const push = sentPushes[0].payload;
    expect(push.title).toBe('KI-Planung fertig');
    expect(JSON.stringify(push)).not.toContain('Luca');
    expect(JSON.stringify(push)).not.toContain('Berger');
    expect(JSON.stringify(push)).not.toContain('Bahnhofstr');
    expect((push.data as Record<string, unknown>).type).toBe('ai_plan_completed');
    expect((push.data as Record<string, unknown>).job_id).toBe(jobId);
    expect((push.data as Record<string, unknown>).target_url).toBe(
      `#/planner?jobId=${jobId}&instructorId=${INSTR_ID}`,
    );

    // Clear in-memory job cache to simulate server restart / Android app process reload
    clearAiPlanJobsForTest();

    // GET /latest and GET /:jobId must still recover the completed job + proposal from PostgreSQL
    const latestAfterClear = await app.inject({
      method: 'GET',
      url: '/api/instructor/ai/plan/jobs/latest',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(latestAfterClear.statusCode).toBe(200);
    const recovered = latestAfterClear.json().job;
    expect(recovered).not.toBeNull();
    expect(recovered.jobId).toBe(jobId);
    expect(recovered.status).toBe('completed');
    expect(recovered.proposal.lessons.length).toBeGreaterThanOrEqual(1);

    const pollAfterClear = await app.inject({
      method: 'GET',
      url: `/api/instructor/ai/plan/jobs/${jobId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(pollAfterClear.statusCode).toBe(200);
    expect(pollAfterClear.json().proposal.lessons.length).toBeGreaterThanOrEqual(1);

    // Acknowledge job (simulates accepting or dismissing proposal) -> /latest returns null
    const ackRes = await app.inject({
      method: 'POST',
      url: `/api/instructor/ai/plan/jobs/${jobId}/acknowledge`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(ackRes.statusCode).toBe(200);
    expect(ackRes.json()).toEqual({ ok: true });

    const latestAfterAck = await app.inject({
      method: 'GET',
      url: '/api/instructor/ai/plan/jobs/latest',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(latestAfterAck.statusCode).toBe(200);
    expect(latestAfterAck.json()).toEqual({ job: null });

    await app.close();
  });

  it('marks orphaned DB running jobs as SERVER_RESTARTED on boot so returning mobile clients see a clear failure state', async () => {
    const app = await createApp();
    const token = signJwt({ sub: INSTR_ID, role: 'instructor', email: 'lukas@fahrschule.de' });
    const orphanId = randomUUID();

    memDb.aiPlanJobs.set(orphanId, {
      id: orphanId,
      school_id: SCHOOL_ID,
      instructor_id: INSTR_ID,
      created_by_user_id: INSTR_ID,
      created_by_role: 'instructor',
      status: 'running',
      phase: 'ai_reasoning',
      phase_label: 'KI analysiert & plant Touren',
      phase_detail: 'Unterbrochen durch Neustart',
      attempt: 1,
      model: 'openai/gpt-5-mini',
      reasoning_effort: 'high',
      timeout_ms: 900_000,
      range_start: targetPlanDate,
      range_end: targetPlanDate,
      student_count: 8,
      geocoding_progress: null,
      detected_rides_count: 0,
      reasoning_buffer: '',
      reasoning_chars: 0,
      reasoning_truncated: false,
      started_at: new Date(Date.now() - 60_000),
      attempt_started_at: new Date(Date.now() - 60_000),
      finished_at: null,
      phase_timings: {},
      proposal_json: null,
      error_message: null,
      error_code: null,
      diagnostic_report_id: null,
      diagnostic_report_code: null,
      acknowledged_at: null,
      updated_at: new Date(),
    });

    const updatedCount = await markOrphanedRunningJobsInDb();
    expect(updatedCount).toBe(1);

    const latestRes = await app.inject({
      method: 'GET',
      url: '/api/instructor/ai/plan/jobs/latest',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(latestRes.statusCode).toBe(200);
    const job = latestRes.json().job;
    expect(job).not.toBeNull();
    expect(job.jobId).toBe(orphanId);
    expect(job.status).toBe('failed');
    expect(job.errorCode).toBe('SERVER_RESTARTED');

    // Empty student run should NOT emit Web Push notification
    const emptyRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan/jobs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        rangeStart: targetPlanDate,
        rangeEnd: targetPlanDate,
        selectedStudentIds: [],
      },
    });
    expect(emptyRes.statusCode).toBe(202);
    await new Promise((r) => setTimeout(r, 30));
    expect(sentPushes).toHaveLength(0);

    await app.close();
  });
});
