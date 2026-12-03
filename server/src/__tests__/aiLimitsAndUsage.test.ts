import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-ai-limits-usage!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-ai-limits-usage!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MockUser {
  id: string;
  email: string | null;
  role: 'admin' | 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  school_id: string | null;
  instructor_id: string | null;
  home_street?: string | null;
  license_class: 'B';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
}

interface MockAiPlanningLogRow {
  id: string;
  school_id: string | null;
  instructor_id: string | null;
  triggered_by_user_id: string | null;
  feature: 'schedule_plan' | 'csv_import_mapping' | 'admin_test';
  model: string;
  period_start: string | null;
  period_end: string | null;
  student_count: number;
  lessons_proposed: number;
  attempts: number;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  reasoning_tokens: number | null;
  is_estimated: boolean;
  cost_usd: number | null;
  cost_is_estimated: boolean;
  duration_ms: number;
  status: string;
  error_message: string | null;
  created_at: Date;
}

const memDb = {
  users: new Map<string, MockUser>(),
  schools: new Map<string, { id: string; name: string }>(),
  settings: new Map<string, { value_text: string | null; value_encrypted: string | null }>(),
  planningLogs: [] as MockAiPlanningLogRow[],
};

function runMockSql(
  sqlRaw: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT id, email, role, full_name,') &&
    sql.includes('FROM users WHERE id = $1')
  ) {
    const u = memDb.users.get(String(params[0]));
    if (!u) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          ...u,
          school_name: u.school_id ? memDb.schools.get(u.school_id)?.name ?? null : null,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith("SELECT full_name, home_street, email FROM users WHERE role = 'student'")) {
    const scopeId = String(params[0]);
    const rows = Array.from(memDb.users.values())
      .filter((u) => u.role === 'student' && (u.school_id === scopeId || u.instructor_id === scopeId))
      .map((u) => ({
        full_name: u.full_name,
        home_street: u.home_street ?? null,
        email: u.email,
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT key, value_text, value_encrypted FROM system_settings')) {
    const keys = Array.isArray(params[0]) ? params[0].map(String) : [];
    const rows: Record<string, unknown>[] = [];
    for (const key of keys) {
      const entry = memDb.settings.get(key);
      if (entry) {
        rows.push({
          key,
          value_text: entry.value_text,
          value_encrypted: entry.value_encrypted,
        });
      }
    }
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT key, updated_at FROM system_settings')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO system_settings')) {
    const key = String(params[0]);
    memDb.settings.set(key, {
      value_text: String(params[1]),
      value_encrypted: null,
    });
    return { rows: [], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT COUNT(*)::text AS count FROM ai_planning_logs') &&
    sql.includes('WHERE instructor_id = $1')
  ) {
    const instId = String(params[0]);
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const count = memDb.planningLogs.filter(
      (l) =>
        l.instructor_id === instId &&
        l.feature === 'schedule_plan' &&
        l.status !== 'cancelled' &&
        l.created_at.toISOString().slice(0, 10) === todayPrefix,
    ).length;
    return { rows: [{ count: String(count) }], rowCount: 1 };
  }

  if (
    sql.startsWith(
      'SELECT COALESCE(SUM(COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0)), 0)::text AS tokens FROM ai_planning_logs',
    )
  ) {
    const schoolScope = String(params[0]);
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const sum = memDb.planningLogs
      .filter(
        (l) =>
          (l.school_id ?? l.instructor_id) === schoolScope &&
          l.created_at.toISOString().slice(0, 7) === monthPrefix,
      )
      .reduce((acc, l) => acc + (l.prompt_tokens ?? 0) + (l.completion_tokens ?? 0), 0);
    return { rows: [{ tokens: String(sum) }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO ai_planning_logs')) {
    const id = randomUUID();
    memDb.planningLogs.push({
      id,
      school_id: params[0] ? String(params[0]) : null,
      instructor_id: params[1] ? String(params[1]) : null,
      triggered_by_user_id: params[2] ? String(params[2]) : null,
      feature: (params[3] as MockAiPlanningLogRow['feature']) ?? 'schedule_plan',
      model: String(params[4]),
      period_start: params[5] ? String(params[5]) : null,
      period_end: params[6] ? String(params[6]) : null,
      student_count: Number(params[7] ?? 0),
      lessons_proposed: Number(params[8] ?? 0),
      attempts: Number(params[9] ?? 1),
      prompt_tokens: params[10] != null ? Number(params[10]) : null,
      completion_tokens: params[11] != null ? Number(params[11]) : null,
      reasoning_tokens: params[12] != null ? Number(params[12]) : null,
      is_estimated: Boolean(params[13]),
      cost_usd: params[14] != null ? Number(params[14]) : null,
      cost_is_estimated: Boolean(params[15]),
      duration_ms: Number(params[16] ?? 0),
      status: String(params[17] ?? 'success'),
      error_message: params[18] ? String(params[18]) : null,
      created_at: new Date(),
    });
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.includes('FROM ai_planning_logs l') && sql.includes('LEFT JOIN driving_schools ds')) {
    let logs = [...memDb.planningLogs];
    let paramIdx = 0;
    if (sql.includes("COALESCE(l.feature, 'schedule_plan') = $1")) {
      const f = String(params[paramIdx++]);
      logs = logs.filter((l) => l.feature === f);
    }
    const rows = logs
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
      .map((l) => {
        const inst = l.instructor_id ? memDb.users.get(l.instructor_id) : undefined;
        const trig = l.triggered_by_user_id ? memDb.users.get(l.triggered_by_user_id) : undefined;
        const resolvedSchoolId = l.school_id ?? inst?.school_id ?? trig?.school_id ?? null;
        return {
          school_id: resolvedSchoolId,
          school_name: resolvedSchoolId
            ? memDb.schools.get(resolvedSchoolId)?.name ?? 'Ohne Fahrschule / System'
            : 'Ohne Fahrschule / System',
          instructor_id: l.instructor_id,
          instructor_name: inst?.full_name ?? trig?.full_name ?? 'Gelöschter / System-Nutzer',
          feature: l.feature,
          model: l.model,
          prompt_tokens: l.prompt_tokens,
          completion_tokens: l.completion_tokens,
          reasoning_tokens: l.reasoning_tokens,
          is_estimated: l.is_estimated,
          cost_usd: l.cost_usd,
          status: l.status,
          created_at: l.created_at,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO ai_diagnostic_reports')) {
    return {
      rows: [{ id: randomUUID(), report_code: 'AI-TEST-0001' }],
      rowCount: 1,
    };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    return { rows: [], rowCount: 1 };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => {
  const query = async (sql: string, params?: unknown[]) => runMockSql(sql, params);
  return {
    getPool: () => ({ query }),
    withTransaction: async <T>(fn: (client: { query: typeof query }) => Promise<T>): Promise<T> =>
      fn({ query }),
    checkDatabaseHealth: async () => true,
  };
});

let mockedWorkspaceByInstructor: Record<string, unknown> = {};

vi.mock('../services/workspace.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/workspace.js')>();
  return {
    ...actual,
    loadInstructorWorkspace: async (instructorId: string) =>
      mockedWorkspaceByInstructor[instructorId],
    loadExternalBusySlots: async () => ({
      externalVehicleBusySlots: [],
      externalStudentBusySlots: [],
    }),
    loadInstructorLessons: async () => [],
  };
});

import { createApp } from '../app.js';
import {
  clearModelPricingCacheForTest,
  computeInclusiveDays,
  estimateModelCostUsd,
  estimateTokensFromChars,
  setCachedModelPricing,
  validateAiPlanRequestLimits,
} from '../services/aiUsage.js';
import { encryptSecret, signJwt } from '../services/crypto.js';
import { suggestColumnMappingWithAi } from '../services/csvAiMapper.js';
import { generateAiSchedulePlan } from '../services/openrouter.js';
import type {
  BranchDto,
  InstructorProfileDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

function getFutureDates(daysFromMon = 2): { start: string; end: string } {
  const now = new Date();
  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7));
  const diffToMon = (1 - base.getUTCDay() + 7) % 7;
  base.setUTCDate(base.getUTCDate() + diffToMon);
  const start = base.toISOString().slice(0, 10);
  const endDate = new Date(base.getTime() + daysFromMon * 86_400_000);
  return { start, end: endDate.toISOString().slice(0, 10) };
}

function makeSseStream(chunks: string[], onAfterChunk?: (idx: number) => void): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (let i = 0; i < chunks.length; i++) {
        controller.enqueue(encoder.encode(chunks[i]));
        onAfterChunk?.(i);
        await new Promise((r) => setTimeout(r, 2));
      }
      controller.close();
    },
  });
}

describe('AI Limits, Cost Protection & Usage Accounting', () => {
  const adminId = randomUUID();
  const schoolAId = randomUUID();
  const schoolBId = randomUUID();
  const instAId = randomUUID();
  const instBId = randomUUID();
  const branchAId = randomUUID();
  const vehicleAId = randomUUID();
  const studentAId = randomUUID();

  let baseBranches: BranchDto[];
  let baseVehicles: VehicleDto[];
  let baseStudents: StudentDto[];
  let baseWorkRules: WorkRulesDto;
  let baseProfile: InstructorProfileDto;

  beforeEach(() => {
    memDb.users.clear();
    memDb.schools.clear();
    memDb.settings.clear();
    memDb.planningLogs = [];
    clearModelPricingCacheForTest();

    memDb.schools.set(schoolAId, { id: schoolAId, name: 'Fahrschule Alpha' });
    memDb.schools.set(schoolBId, { id: schoolBId, name: 'Fahrschule Beta' });

    memDb.users.set(adminId, {
      id: adminId,
      email: 'admin@routepilot.de',
      role: 'admin',
      full_name: 'System Admin',
      school_id: null,
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(instAId, {
      id: instAId,
      email: 'alpha@routepilot.de',
      role: 'school_admin',
      full_name: 'Clara Alpha',
      school_id: schoolAId,
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(instBId, {
      id: instBId,
      email: 'beta@routepilot.de',
      role: 'instructor',
      full_name: 'Jonas Beta',
      school_id: schoolBId,
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });

    memDb.settings.set('openrouter_api_key', {
      value_text: null,
      value_encrypted: encryptSecret('sk-or-v1-test-key'),
    });
    memDb.settings.set('openrouter_model', {
      value_text: 'openai/gpt-5-mini',
      value_encrypted: null,
    });

    baseProfile = {
      id: instAId,
      fullName: 'Clara Alpha',
      email: 'alpha@routepilot.de',
      homeStreet: 'Stadtgraben 1',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.8812,
      homeLng: 12.5739,
      licenseClass: 'B',
      role: 'school_admin',
      schoolId: schoolAId,
      schoolName: 'Fahrschule Alpha',
    };

    baseBranches = [
      {
        id: branchAId,
        instructorId: instAId,
        name: 'Filiale Zentrum',
        street: 'Stadtgraben 10',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.8815,
        lng: 12.5742,
        color: '#0f766e',
        isDefaultStart: true,
        isActive: true,
      },
    ];

    baseVehicles = [
      {
        id: vehicleAId,
        instructorId: instAId,
        code: 'V-A1',
        label: 'Golf 8',
        vehicleType: 'car_manual',
        transmission: 'manual',
        compatibleClasses: ['B', 'B197'],
        color: '#0f766e',
        usedPrivately: true,
        homeBranchId: branchAId,
        isActive: true,
      },
    ];

    baseWorkRules = {
      instructorId: instAId,
      activeDays: [1, 2, 3, 4, 5],
      daySchedules: {
        mon: { enabled: true, start: '08:00', end: '18:00' },
        tue: { enabled: true, start: '08:00', end: '18:00' },
        wed: { enabled: true, start: '08:00', end: '18:00' },
        thu: { enabled: true, start: '08:00', end: '18:00' },
        fri: { enabled: true, start: '08:00', end: '18:00' },
        sat: { enabled: false, start: '09:00', end: '14:00' },
        sun: { enabled: false, start: '09:00', end: '14:00' },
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

    baseStudents = [
      {
        id: studentAId,
        instructorId: instAId,
        email: 'lukas@example.com',
        hasLogin: true,
        fullName: 'Lukas Beispielschueler',
        shortCode: 'LB',
        phone: null,
        homeStreet: 'Theresienplatz 10',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.8825,
        homeLng: 12.5762,
        defaultBranchId: branchAId,
        licenseClass: 'B',
        completedLessonsCount: 0,
        completedRegularUnits: 0,
        completedOverlandUnits: 0,
        completedHighwayUnits: 0,
        completedNightUnits: 0,
        completedSpecialUnits: 0,
        b197SwitchAtLesson: null,
        vehicleOverrideId: vehicleAId,
        secondaryVehicleOverrideId: null,
        transmissionOverride: null,
        desiredLessonsPerWeek: 2,
        lessonDurationMin: 45,
        studentStatus: 'active',
        isFavorite: true,
        notes: null,
        isActive: true,
        availabilities: [
          {
            id: randomUUID(),
            studentId: studentAId,
            dayOfWeek: 1,
            specificDate: null,
            startTime: '08:00',
            endTime: '17:00',
            pickupOverrideAddress: null,
            isExclusion: false,
            note: null,
          },
        ],
        nextLessonVehicle: {
          transmission: 'manual',
          vehicleId: vehicleAId,
          vehicleCode: 'V-A1',
          vehicleLabel: 'Golf 8',
          reason: 'Klasse B',
        },
      },
    ];

    mockedWorkspaceByInstructor = {
      [instAId]: {
        instructorProfile: baseProfile,
        branches: baseBranches,
        vehicles: baseVehicles,
        workRules: baseWorkRules,
        blockedPeriods: [],
        favoriteStudentIds: [studentAId],
        students: baseStudents,
        lessons: [],
      },
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('computes inclusive days, token estimates and model fallback pricing accurately', () => {
    expect(computeInclusiveDays('2026-12-07', '2026-12-13')).toBe(7);
    expect(computeInclusiveDays('2026-12-07', '2026-12-07')).toBe(1);
    expect(computeInclusiveDays('2026-12-10', '2026-12-07')).toBe(0);
    expect(computeInclusiveDays('invalid', '2026-12-07')).toBe(0);

    expect(estimateTokensFromChars(0)).toBe(0);
    expect(estimateTokensFromChars(2)).toBe(1);
    expect(estimateTokensFromChars(400)).toBe(100);

    setCachedModelPricing('openai/gpt-5-mini', 0.000001, 0.000004);
    expect(estimateModelCostUsd('openai/gpt-5-mini', 1000, 500)).toBe(0.003);
    expect(estimateModelCostUsd('openai/gpt-5-mini (Fallback)', 1000, 500)).toBe(0.003);
    expect(estimateModelCostUsd('unknown/model', 1000, 500)).toBeNull();
  });

  it('enforces max days, max students, daily runs and monthly school token budget via API (400 / 429)', async () => {
    const app = await createApp();
    const jwtA = signJwt({ sub: instAId, role: 'school_admin', instructorId: null });
    const { start } = getFutureDates(0);

    // 1) > maxPlanningDays (default 7 -> 8 days fails with 400 AI_LIMIT_MAX_DAYS)
    const eightDayEnd = new Date(new Date(`${start}T00:00:00Z`).getTime() + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const daysErr = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan/jobs',
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {
        rangeStart: start,
        rangeEnd: eightDayEnd,
        selectedStudentIds: [studentAId],
      },
    });
    expect(daysErr.statusCode).toBe(400);
    expect(daysErr.json().code).toBe('AI_LIMIT_MAX_DAYS');

    // 2) > maxStudentsPerPlan
    memDb.settings.set('ai_max_students_per_plan', { value_text: '2', value_encrypted: null });
    const tooManyRes = await validateAiPlanRequestLimits({
      rangeStart: start,
      rangeEnd: start,
      studentCount: 3,
      instructorId: instAId,
      schoolId: schoolAId,
    });
    expect(tooManyRes.ok).toBe(false);
    if (!tooManyRes.ok) {
      expect(tooManyRes.status).toBe(400);
      expect(tooManyRes.code).toBe('AI_LIMIT_MAX_STUDENTS');
    }

    // 3) Daily runs limit (1 run max, cancelled does not count, non-cancelled blocks)
    memDb.settings.set('ai_max_runs_per_instructor_day', { value_text: '1', value_encrypted: null });
    memDb.planningLogs.push({
      id: randomUUID(),
      school_id: schoolAId,
      instructor_id: instAId,
      triggered_by_user_id: instAId,
      feature: 'schedule_plan',
      model: 'openai/gpt-5-mini',
      period_start: start,
      period_end: start,
      student_count: 1,
      lessons_proposed: 0,
      attempts: 1,
      prompt_tokens: 100,
      completion_tokens: 50,
      reasoning_tokens: null,
      is_estimated: true,
      cost_usd: null,
      cost_is_estimated: false,
      duration_ms: 500,
      status: 'cancelled',
      error_message: null,
      created_at: new Date(),
    });
    const okAfterCancel = await validateAiPlanRequestLimits({
      rangeStart: start,
      rangeEnd: start,
      studentCount: 1,
      instructorId: instAId,
      schoolId: schoolAId,
    });
    expect(okAfterCancel.ok).toBe(true);

    memDb.planningLogs.push({
      id: randomUUID(),
      school_id: schoolAId,
      instructor_id: instAId,
      triggered_by_user_id: instAId,
      feature: 'schedule_plan',
      model: 'openai/gpt-5-mini',
      period_start: start,
      period_end: start,
      student_count: 1,
      lessons_proposed: 1,
      attempts: 1,
      prompt_tokens: 500,
      completion_tokens: 200,
      reasoning_tokens: null,
      is_estimated: false,
      cost_usd: 0.01,
      cost_is_estimated: false,
      duration_ms: 1500,
      status: 'success',
      error_message: null,
      created_at: new Date(),
    });
    const dailyErr = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan/jobs',
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {
        rangeStart: start,
        rangeEnd: start,
        selectedStudentIds: [studentAId],
      },
    });
    expect(dailyErr.statusCode).toBe(429);
    expect(dailyErr.json().code).toBe('AI_LIMIT_DAILY_RUNS');

    // 4) Monthly token budget
    memDb.settings.set('ai_max_runs_per_instructor_day', { value_text: '20', value_encrypted: null });
    memDb.settings.set('ai_monthly_token_budget_school', {
      value_text: '700',
      value_encrypted: null,
    });
    const budgetErr = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan/jobs',
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {
        rangeStart: start,
        rangeEnd: start,
        selectedStudentIds: [studentAId],
      },
    });
    expect(budgetErr.statusCode).toBe(429);
    expect(budgetErr.json().code).toBe('AI_LIMIT_MONTHLY_BUDGET');

    await app.close();
  });

  it('records exact OpenRouter cost & reasoning tokens, falls back to cached model price, estimates aborted tokens, and honors aiAllowAutoRepair=false', async () => {
    const { start, end } = getFutureDates(2);
    const validRideJson = JSON.stringify({
      planned_rides: [
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: start,
          start_time: '09:00',
          end_time: '09:45',
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'home',
          dropoff_type: 'home',
        },
      ],
      unscheduled_students: [],
      summary: 'Erfolgreich geplant.',
    });

    // A) Exact usage.cost + reasoning_tokens from OpenRouter
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const sse = makeSseStream([
          'data: {"choices":[{"delta":{"reasoning":"Überlege Route für S1."}}]}\n\n',
          `data: {"choices":[{"delta":{"content":${JSON.stringify(validRideJson)}}}]}\n\n`,
          'data: {"usage":{"prompt_tokens":2000,"completion_tokens":3600,"completion_tokens_details":{"reasoning_tokens":3200},"cost":0.012345},"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
          'data: [DONE]\n\n',
        ]);
        return new Response(sse, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    const exactPlan = await generateAiSchedulePlan({
      instructorId: instAId,
      schoolId: schoolAId,
      triggeredByUserId: instAId,
      rangeStart: start,
      rangeEnd: end,
      branches: baseBranches,
      vehicles: baseVehicles,
      students: baseStudents,
      workRules: baseWorkRules,
      blockedPeriods: [],
      existingLessons: [],
    });

    expect(exactPlan.usedFallback).toBe(false);
    expect(exactPlan.debugInfo?.reasoningTokens).toBe(3200);
    expect(exactPlan.debugInfo?.costUsd).toBe(0.012345);
    expect(Boolean(exactPlan.debugInfo?.costIsEstimated)).toBe(false);
    expect(Boolean(exactPlan.debugInfo?.tokensEstimated)).toBe(false);

    expect(memDb.planningLogs).toHaveLength(1);
    expect(memDb.planningLogs[0]).toMatchObject({
      school_id: schoolAId,
      instructor_id: instAId,
      triggered_by_user_id: instAId,
      feature: 'schedule_plan',
      prompt_tokens: 2000,
      completion_tokens: 3600,
      reasoning_tokens: 3200,
      is_estimated: false,
      cost_usd: 0.012345,
      cost_is_estimated: false,
      status: 'success',
    });

    // B) Omitted usage.cost -> falls back to cached model price (cost_is_estimated = true)
    setCachedModelPricing('openai/gpt-5-mini', 0.000001, 0.000002);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const sse = makeSseStream([
          `data: {"choices":[{"delta":{"content":${JSON.stringify(validRideJson)}}}]}\n\n`,
          'data: {"usage":{"prompt_tokens":1000,"completion_tokens":500},"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
          'data: [DONE]\n\n',
        ]);
        return new Response(sse, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    const fallbackPricePlan = await generateAiSchedulePlan({
      instructorId: instAId,
      schoolId: schoolAId,
      triggeredByUserId: instAId,
      rangeStart: start,
      rangeEnd: end,
      branches: baseBranches,
      vehicles: baseVehicles,
      students: baseStudents,
      workRules: baseWorkRules,
      blockedPeriods: [],
      existingLessons: [],
    });
    expect(fallbackPricePlan.debugInfo?.costUsd).toBe(0.002);
    expect(fallbackPricePlan.debugInfo?.costIsEstimated).toBe(true);
    expect(Boolean(fallbackPricePlan.debugInfo?.tokensEstimated)).toBe(false);

    // C) Aborted mid-stream before final usage frame -> estimates tokens & cost (is_estimated = true)
    const abortCtrl = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const sse = makeSseStream(
          [
            'data: {"choices":[{"delta":{"reasoning":"Lange Kette an Gedanken über Route S1 bei Filiale F1 mit Fahrzeug V1."}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"{\\"planned_rides\\":[]"}}]}\n\n',
          ],
          (idx) => {
            if (idx === 0) {
              abortCtrl.abort();
            }
          },
        );
        return new Response(sse, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    await expect(
      generateAiSchedulePlan({
        instructorId: instAId,
        schoolId: schoolAId,
        triggeredByUserId: instAId,
        rangeStart: start,
        rangeEnd: end,
        branches: baseBranches,
        vehicles: baseVehicles,
        students: baseStudents,
        workRules: baseWorkRules,
        blockedPeriods: [],
        existingLessons: [],
        abortSignal: abortCtrl.signal,
      }),
    ).rejects.toThrow();

    const abortedLog = memDb.planningLogs[2];
    expect(abortedLog.is_estimated).toBe(true);
    expect((abortedLog.prompt_tokens ?? 0) > 100).toBe(true);
    expect((abortedLog.completion_tokens ?? 0) > 0).toBe(true);
    expect(abortedLog.cost_is_estimated).toBe(true);
    expect(abortedLog.status).toBe('cancelled');

    // D) aiAllowAutoRepair = false skips second repair attempt on malformed JSON
    memDb.settings.set('ai_allow_auto_repair', { value_text: 'false', value_encrypted: null });
    const invalidFetchMock = vi.fn(async () => {
      const sse = makeSseStream([
        'data: {"choices":[{"delta":{"content":"kein gueltiges json"}}]}\n\n',
        'data: {"usage":{"prompt_tokens":400,"completion_tokens":40},"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ]);
      return new Response(sse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });
    vi.stubGlobal('fetch', invalidFetchMock);

    const noRepairPlan = await generateAiSchedulePlan({
      instructorId: instAId,
      schoolId: schoolAId,
      triggeredByUserId: instAId,
      rangeStart: start,
      rangeEnd: end,
      branches: baseBranches,
      vehicles: baseVehicles,
      students: baseStudents,
      workRules: baseWorkRules,
      blockedPeriods: [],
      existingLessons: [],
    });

    expect(noRepairPlan.usedFallback).toBe(true);
    expect(noRepairPlan.debugInfo?.attempts).toBe(1);
    expect(invalidFetchMock).toHaveBeenCalledTimes(1);
  });

  it('tracks CSV AI column mapping usage and exposes per-school/instructor USD/EUR usage & CSV export to admin', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        if (init?.body && typeof init.body === 'string') {
          capturedBodies.push(JSON.parse(init.body) as Record<string, unknown>);
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    unit_mode: 'units_45',
                    columns: [
                      { column_index: 0, target_field: 'full_name', confidence: 0.99 },
                      { column_index: 1, target_field: 'email', confidence: 0.99 },
                    ],
                  }),
                },
              },
            ],
            usage: {
              prompt_tokens: 450,
              completion_tokens: 120,
              cost: 0.0005,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const csvRes = await suggestColumnMappingWithAi({
      headers: ['Name', 'E-Mail'],
      dataRows: [['Sabine Test', 'sabine@example.org']],
      schoolId: schoolAId,
      userId: instAId,
    });
    expect(csvRes.privacyPreview.usedAi).toBe(true);
    expect(capturedBodies[0]?.usage).toEqual({ include: true });
    expect(memDb.planningLogs).toHaveLength(1);
    expect(memDb.planningLogs[0]).toMatchObject({
      feature: 'csv_import_mapping',
      school_id: schoolAId,
      instructor_id: instAId,
      triggered_by_user_id: instAId,
      prompt_tokens: 450,
      completion_tokens: 120,
      cost_usd: 0.0005,
      status: 'success',
    });

    // Add a second school/instructor schedule_plan log + rate config
    memDb.settings.set('ai_usd_to_eur_rate', { value_text: '0.9', value_encrypted: null });
    memDb.planningLogs.push({
      id: randomUUID(),
      school_id: schoolBId,
      instructor_id: instBId,
      triggered_by_user_id: instBId,
      feature: 'schedule_plan',
      model: 'openai/gpt-5-mini',
      period_start: '2026-12-07',
      period_end: '2026-12-13',
      student_count: 10,
      lessons_proposed: 12,
      attempts: 1,
      prompt_tokens: 10000,
      completion_tokens: 5000,
      reasoning_tokens: 3000,
      is_estimated: true,
      cost_usd: 0.1,
      cost_is_estimated: true,
      duration_ms: 42000,
      status: 'timeout',
      error_message: 'Timeout',
      created_at: new Date(),
    });

    const app = await createApp();
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });
    const instJwt = signJwt({ sub: instBId, role: 'instructor', instructorId: null });

    // Non-admin blocked
    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/admin/ai-usage',
      headers: { authorization: `Bearer ${instJwt}` },
    });
    expect(forbidden.statusCode).toBe(403);

    // Admin report (all features)
    const reportRes = await app.inject({
      method: 'GET',
      url: '/api/admin/ai-usage?range=30d&feature=all',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(reportRes.statusCode).toBe(200);
    const body = reportRes.json();
    expect(body.usdToEurRate).toBe(0.9);
    expect(body.totals.runsCount).toBe(2);
    expect(body.totals.estimatedRuns).toBe(1);
    expect(body.totals.totalTokens).toBe(15570);
    expect(body.totals.reasoningTokens).toBe(3000);
    expect(body.totals.costUsd).toBeCloseTo(0.1005, 6);
    expect(body.totals.costEur).toBeCloseTo(0.0905, 4);
    expect(body.bySchool).toHaveLength(2);
    expect(body.bySchool[0].schoolName).toBe('Fahrschule Beta');
    expect(body.bySchool[0].instructors[0].instructorName).toBe('Jonas Beta');

    // Filtered by feature=csv_import_mapping
    const csvOnlyRes = await app.inject({
      method: 'GET',
      url: '/api/admin/ai-usage?range=30d&feature=csv_import_mapping',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(csvOnlyRes.statusCode).toBe(200);
    expect(csvOnlyRes.json().totals.runsCount).toBe(1);
    expect(csvOnlyRes.json().bySchool[0].schoolName).toBe('Fahrschule Alpha');

    // CSV Export
    const csvExportRes = await app.inject({
      method: 'GET',
      url: '/api/admin/ai-usage/export.csv?range=30d&feature=all',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(csvExportRes.statusCode).toBe(200);
    expect(csvExportRes.headers['content-type']).toContain('text/csv; charset=utf-8');
    expect(csvExportRes.body.startsWith('\uFEFF')).toBe(true);
    expect(csvExportRes.body).toContain(';');
    expect(csvExportRes.body).toContain('Fahrschule Beta');
    expect(csvExportRes.body).toContain('Jonas Beta');
    expect(csvExportRes.body).toContain('GESAMT');

    await app.close();
  });
});
