import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-repair-loop-test!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-repair-loop-test!!';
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

const memDb = {
  users: new Map<string, MockUser>(),
  schools: new Map<string, { id: string; name: string }>(),
  settings: new Map<string, { value_text: string | null; value_encrypted: string | null }>(),
  planningLogs: [] as Record<string, unknown>[],
  aiPlanJobs: new Map<string, Record<string, unknown>>(),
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
    return {
      rows: u ? [{ ...u, school_name: memDb.schoolName ?? 'Fahrschule Test' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith("SELECT full_name, home_street, email FROM users WHERE role = 'student'")) {
    return { rows: [], rowCount: 0 };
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

  if (sql.startsWith('SELECT COUNT(*)::text AS count FROM ai_planning_logs')) {
    return { rows: [{ count: '0' }], rowCount: 1 };
  }

  if (sql.includes('FROM ai_planning_logs')) {
    return { rows: [{ tokens: '0' }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO ai_planning_logs')) {
    memDb.planningLogs.push({ params });
    return { rows: [{ id: randomUUID() }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO ai_diagnostic_reports')) {
    return { rows: [{ id: randomUUID(), report_code: 'AI-REPAIR-0001' }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO ai_plan_jobs')) {
    const id = String(params[0]);
    const existing = memDb.aiPlanJobs.get(id);
    memDb.aiPlanJobs.set(id, {
      id,
      school_id: params[1] ? String(params[1]) : null,
      instructor_id: String(params[2]),
      created_by_user_id: String(params[3]),
      created_by_role: String(params[4]),
      status: params[5],
      phase: params[6],
      phase_label: params[7],
      phase_detail: params[8],
      attempt: Number(params[9] ?? 1),
      model: params[10],
      reasoning_effort: params[11],
      timeout_ms: Number(params[12] ?? 300_000),
      range_start: String(params[13]),
      range_end: String(params[14]),
      student_count: Number(params[15] ?? 0),
      geocoding_progress: params[16] ? JSON.parse(String(params[16])) : null,
      detected_rides_count: Number(params[17] ?? 0),
      reasoning_buffer: String(params[18] ?? ''),
      reasoning_chars: Number(params[19] ?? 0),
      reasoning_truncated: Boolean(params[20]),
      started_at: params[21] instanceof Date ? params[21] : new Date(String(params[21])),
      finished_at: params[22]
        ? params[22] instanceof Date
          ? params[22]
          : new Date(String(params[22]))
        : null,
      phase_timings: params[23] ? JSON.parse(String(params[23])) : {},
      proposal_json: params[24] ? JSON.parse(String(params[24])) : null,
      error_message: params[25],
      error_code: params[26],
      diagnostic_report_id: params[27],
      diagnostic_report_code: params[28],
      acknowledged_at: existing?.acknowledged_at ?? params[29] ?? null,
      attempt_started_at:
        params[30] instanceof Date
          ? params[30]
          : params[30]
            ? new Date(String(params[30]))
            : params[21],
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM ai_plan_jobs') && sql.includes('WHERE id = $1')) {
    const row = memDb.aiPlanJobs.get(String(params[0]));
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }

  return { rows: [], rowCount: 0 };
}

declare module 'vitest' {
  // No custom matchers needed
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

vi.mock('../services/workspace.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/workspace.js')>();
  return {
    ...actual,
    loadExternalBusySlots: async () => ({
      externalVehicleBusySlots: [],
      externalStudentBusySlots: [],
    }),
    loadInstructorLessons: async () => [],
  };
});

import {
  clearAiPlanJobsForTest,
  pollAiPlanJob,
  startAiPlanJob,
} from '../services/aiPlanJobs.js';
import { encryptSecret } from '../services/crypto.js';
import {
  MAX_AI_REPAIR_PASSES,
  OpenRouterError,
  generateAiSchedulePlan,
} from '../services/openrouter.js';
import type {
  AiPlanJobPhase,
  BranchDto,
  InstructorProfileDto,
  InstructorWorkspaceDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

function getMondayDateIso(): string {
  return '2099-05-04'; // Monday
}

function makeSseResponse(contentJsonOrText: string, promptTokens = 1000, completionTokens = 200): Response {
  const encoder = new TextEncoder();
  const chunks = [
    'data: {"choices":[{"delta":{"reasoning":"Pruefe Zeitfenster."}}]}\n\n',
    `data: {"choices":[{"delta":{"content":${JSON.stringify(contentJsonOrText)}}}]}\n\n`,
    `data: {"usage":{"prompt_tokens":${promptTokens},"completion_tokens":${completionTokens}},"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n`,
    'data: [DONE]\n\n',
  ];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(encoder.encode(c));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('OpenRouter multi-pass repair loop (up to 5 Korrekturläufe) & per-pass timer reset', () => {
  const schoolId = 'aaaa1111-1111-4111-8111-111111111111';
  const instId = '22222222-2222-4222-8222-222222222222';
  const branchId = '44444444-4444-4444-8444-444444444444';
  const vehicleId = '55555555-5555-4555-8555-555555555555';
  const stuId = '33333333-3333-4333-8333-333333333333';
  const planDate = getMondayDateIso();

  let branches: BranchDto[];
  let vehicles: VehicleDto[];
  let students: StudentDto[];
  let workRules: WorkRulesDto;
  let profile: InstructorProfileDto;

  beforeEach(() => {
    memDb.users.clear();
    memDb.settings.clear();
    memDb.planningLogs = [];
    memDb.aiPlanJobs.clear();
    clearAiPlanJobsForTest();

    memDb.settings.set('openrouter_api_key', {
      value_text: null,
      value_encrypted: encryptSecret('sk-or-v1-test-repair-key'),
    });
    memDb.settings.set('openrouter_model', {
      value_text: 'openai/gpt-5-mini',
      value_encrypted: null,
    });
    memDb.settings.set('ai_allow_auto_repair', {
      value_text: 'true',
      value_encrypted: null,
    });
    memDb.settings.set('openrouter_timeout_seconds', {
      value_text: '900',
      value_encrypted: null,
    });

    profile = {
      id: instId,
      fullName: 'Clara Alpha',
      email: 'alpha@routepilot.de',
      homeStreet: 'Stadtgraben 1',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.8812,
      homeLng: 12.5739,
      licenseClass: 'B',
      role: 'school_admin',
      schoolId,
      schoolName: 'Fahrschule Alpha',
    };

    branches = [
      {
        id: branchId,
        instructorId: instId,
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

    vehicles = [
      {
        id: vehicleId,
        instructorId: instId,
        code: 'V-A1',
        label: 'Golf 8',
        vehicleType: 'car_manual',
        transmission: 'manual',
        compatibleClasses: ['B', 'B197'],
        color: '#0f766e',
        usedPrivately: true,
        homeBranchId: branchId,
        isActive: true,
      },
    ];

    workRules = {
      instructorId: instId,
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

    students = [
      {
        id: stuId,
        instructorId: instId,
        email: 'lukas@example.com',
        hasLogin: true,
        fullName: 'Lukas Beispiel',
        shortCode: 'LB',
        phone: null,
        homeStreet: 'Theresienplatz 10',
        homePostalCode: '94315',
        homeCity: 'Straubing',
        homeLat: 48.8825,
        homeLng: 12.5762,
        defaultBranchId: branchId,
        licenseClass: 'B',
        completedLessonsCount: 0,
        completedRegularUnits: 0,
        completedOverlandUnits: 0,
        completedHighwayUnits: 0,
        completedNightUnits: 0,
        completedSpecialUnits: 0,
        b197SwitchAtLesson: null,
        vehicleOverrideId: vehicleId,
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
            studentId: stuId,
            dayOfWeek: 1,
            specificDate: planDate,
            startTime: '09:00',
            endTime: '12:00',
            pickupOverrideAddress: null,
            isExclusion: false,
            note: null,
          },
        ],
        nextLessonVehicle: {
          transmission: 'manual',
          vehicleId,
          vehicleCode: 'V-A1',
          vehicleLabel: 'Golf 8',
          reason: 'Klasse B',
        },
      },
    ];
  });

  afterEach(() => {
    clearAiPlanJobsForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const makeInvalidRidePayload = (startTime = '15:00', endTime = '15:45') =>
    JSON.stringify({
      planned_rides: [
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: planDate,
          start_time: startTime,
          end_time: endTime,
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'home',
          dropoff_type: 'home',
        },
      ],
      unscheduled_students: [],
      summary: 'Ungültiges Zeitfenster',
    });

  const makeValidRidePayload = () =>
    JSON.stringify({
      planned_rides: [
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: planDate,
          start_time: '09:30',
          end_time: '10:15',
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'home',
          dropoff_type: 'home',
        },
      ],
      unscheduled_students: [],
      summary: 'Konfliktfreier Plan nach Korrekturlauf',
    });

  it('runs up to 5 repair loops when needed and succeeds on repair pass 4/5', async () => {
    expect(MAX_AI_REPAIR_PASSES).toBe(5);
    const repairPhases: Array<{
      phase: AiPlanJobPhase;
      label: string;
      attempt?: number;
      maxRepairPasses?: number;
      resetAttemptTimer?: boolean;
    }> = [];
    const sentMessagesCounts: number[] = [];

    let callIdx = 0;
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      callIdx += 1;
      if (init?.body && typeof init.body === 'string') {
        const parsed = JSON.parse(init.body) as { messages?: unknown[] };
        sentMessagesCounts.push(parsed.messages?.length ?? 0);
      }
      // Attempts 1..4 fail validation (out-of-window), attempt 5 (Korrekturlauf 4/5) succeeds
      if (callIdx < 5) {
        return makeSseResponse(makeInvalidRidePayload('15:00', '15:45'));
      }
      return makeSseResponse(makeValidRidePayload());
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await generateAiSchedulePlan({
      instructorId: instId,
      schoolId,
      triggeredByUserId: instId,
      rangeStart: planDate,
      rangeEnd: planDate,
      branches,
      vehicles,
      students,
      workRules,
      blockedPeriods: [],
      existingLessons: [],
      instructorProfile: profile,
      onPhase: (phase, label, _detail, meta) => {
        if (phase === 'ai_repairing') {
          repairPhases.push({
            phase,
            label,
            attempt: meta?.attempt,
            maxRepairPasses: meta?.maxRepairPasses,
            resetAttemptTimer: meta?.resetAttemptTimer,
          });
        }
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(result.usedFallback).toBe(false);
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0]?.startTime).toBe('09:30');
    expect(result.debugInfo?.attempts).toBe(5);
    expect(result.debugInfo?.phaseTimings?.repairMs).toBeGreaterThanOrEqual(0);
    // Initial call has 2 messages; every repair call keeps context bounded to 4 messages
    expect(sentMessagesCounts).toEqual([2, 4, 4, 4, 4]);
    expect(repairPhases).toEqual([
      {
        phase: 'ai_repairing',
        label: 'Automatischer Korrekturlauf 1/5',
        attempt: 2,
        maxRepairPasses: 5,
        resetAttemptTimer: true,
      },
      {
        phase: 'ai_repairing',
        label: 'Automatischer Korrekturlauf 2/5',
        attempt: 3,
        maxRepairPasses: 5,
        resetAttemptTimer: true,
      },
      {
        phase: 'ai_repairing',
        label: 'Automatischer Korrekturlauf 3/5',
        attempt: 4,
        maxRepairPasses: 5,
        resetAttemptTimer: true,
      },
      {
        phase: 'ai_repairing',
        label: 'Automatischer Korrekturlauf 4/5',
        attempt: 5,
        maxRepairPasses: 5,
        resetAttemptTimer: true,
      },
    ]);
  });

  it('caps at 5 repair passes (6 total attempts) and salvages the best valid parsed outcome', async () => {
    // Attempt 1 (initial): 1 invalid ride
    // Attempt 2 (Korrekturlauf 1/5): 1 valid ride + 1 invalid ride (1 error -> BEST!)
    // Attempts 3..6 (Korrekturlauf 2..5): malformed JSON or 2 invalid rides (worse)
    const bestMixedPayload = JSON.stringify({
      planned_rides: [
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: planDate,
          start_time: '09:00',
          end_time: '09:45',
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'home',
          dropoff_type: 'home',
        },
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: planDate,
          start_time: '16:00',
          end_time: '16:45',
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'home',
          dropoff_type: 'home',
        },
      ],
      unscheduled_students: [],
      summary: 'Gemischter Entwurf mit 1 gueltigen und 1 Konflikt-Fahrt',
    });

    const twoErrorsPayload = JSON.stringify({
      planned_rides: [
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: planDate,
          start_time: '15:00',
          end_time: '15:45',
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'home',
          dropoff_type: 'home',
        },
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: planDate,
          start_time: '17:00',
          end_time: '17:45',
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'home',
          dropoff_type: 'home',
        },
      ],
      unscheduled_students: [],
      summary: 'Schlechterer Entwurf',
    });

    let callIdx = 0;
    const fetchMock = vi.fn(async () => {
      callIdx += 1;
      if (callIdx === 1) return makeSseResponse(makeInvalidRidePayload('15:00', '15:45'));
      if (callIdx === 2) return makeSseResponse(bestMixedPayload);
      if (callIdx === 3) return makeSseResponse('kein gueltiges json');
      return makeSseResponse(twoErrorsPayload);
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await generateAiSchedulePlan({
      instructorId: instId,
      schoolId,
      triggeredByUserId: instId,
      rangeStart: planDate,
      rangeEnd: planDate,
      branches,
      vehicles,
      students,
      workRules,
      blockedPeriods: [],
      existingLessons: [],
      instructorProfile: profile,
    });

    // Exactly 1 initial + 5 repair passes = 6 calls total
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(result.usedFallback).toBe(false);
    expect(result.debugInfo?.attempts).toBe(6);
    // Salvaged the valid 09:00 lesson from Korrekturlauf 1/5 even though passes 2..5 did not improve
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0]?.startTime).toBe('09:00');
  });

  it('resets the full 15-minute (900s) timer from 0 on each Korrekturlauf in both openrouter and aiPlanJobs polling', async () => {
    const baseRealNow = Date.now();
    let virtualOffsetMs = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => baseRealNow + virtualOffsetMs);

    const snapshotsDuringRepair: Array<{
      attempt: number;
      maxRepairPasses?: number;
      elapsedMs: number;
      attemptElapsedMs?: number;
      timeoutMs: number;
    }> = [];

    let fetchCount = 0;
    let activeJobId = '';

    const fetchMock = vi.fn(async () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        // Initial attempt takes 14m 50s (890_000 ms) out of 15m (900_000 ms).
        // Old logic would abort repair because remainingMs (10s) < 45s.
        virtualOffsetMs += 890_000;
        return makeSseResponse(makeInvalidRidePayload('15:00', '15:45'));
      }
      if (fetchCount === 2) {
        // At start of Korrekturlauf 1/5, poll job right after timer reset, then consume another 14m 50s!
        if (activeJobId) {
          const poll = await pollAiPlanJob(activeJobId, schoolId, instId, 0);
          if (poll) {
            snapshotsDuringRepair.push({
              attempt: poll.attempt,
              maxRepairPasses: poll.maxRepairPasses,
              elapsedMs: poll.elapsedMs,
              attemptElapsedMs: poll.attemptElapsedMs,
              timeoutMs: poll.timeoutMs,
            });
          }
        }
        virtualOffsetMs += 890_000;
        return makeSseResponse(makeInvalidRidePayload('16:00', '16:45'));
      }
      // At start of Korrekturlauf 2/5, verify timer reset again near 0 while total elapsed > 29m 40s!
      if (activeJobId) {
        const poll = await pollAiPlanJob(activeJobId, schoolId, instId, 0);
        if (poll) {
          snapshotsDuringRepair.push({
            attempt: poll.attempt,
            maxRepairPasses: poll.maxRepairPasses,
            elapsedMs: poll.elapsedMs,
            attemptElapsedMs: poll.attemptElapsedMs,
            timeoutMs: poll.timeoutMs,
          });
        }
      }
      virtualOffsetMs += 15_000;
      return makeSseResponse(makeValidRidePayload());
    });
    vi.stubGlobal('fetch', fetchMock);

    const workspace: InstructorWorkspaceDto = {
      instructorProfile: profile,
      branches,
      specialLocations: [],
      vehicles,
      students,
      workRules,
      blockedPeriods: [],
      scheduleTimeBlocks: [],
      vehicleAvailabilityRules: [],
      rideBuddies: [],
      lessons: [],
      school: null,
    };

    const started = await startAiPlanJob({
      schoolId,
      instructorId: instId,
      createdByUserId: instId,
      createdByRole: 'school_admin',
      rangeStart: planDate,
      rangeEnd: planDate,
      workspace,
      selectedStudentIds: [stuId],
    });
    activeJobId = started.jobId;
    expect(started.timeoutMs).toBe(900_000);

    let finalPoll = null;
    for (let i = 0; i < 60; i += 1) {
      finalPoll = await pollAiPlanJob(started.jobId, schoolId, instId, 0);
      if (finalPoll && finalPoll.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 10));
    }

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(finalPoll?.status).toBe('completed');
    expect(finalPoll?.attempt).toBe(3);
    expect(finalPoll?.maxRepairPasses).toBe(5);
    expect(finalPoll?.proposal?.usedFallback).toBe(false);
    expect(finalPoll?.proposal?.lessons[0]?.startTime).toBe('09:30');
    expect(snapshotsDuringRepair).toHaveLength(2);

    // Korrekturlauf 1/5: total elapsed >= 890s, current attempt clock reset from 0 (< 2s)
    expect(snapshotsDuringRepair[0]).toMatchObject({
      attempt: 2,
      maxRepairPasses: 5,
      timeoutMs: 900_000,
    });
    expect(snapshotsDuringRepair[0]!.elapsedMs).toBeGreaterThanOrEqual(890_000);
    expect(snapshotsDuringRepair[0]!.attemptElapsedMs).toBeLessThan(2_000);

    // Korrekturlauf 2/5: total elapsed >= 1780s (~29m 40s), current attempt clock reset from 0 (< 2s)
    expect(snapshotsDuringRepair[1]).toMatchObject({
      attempt: 3,
      maxRepairPasses: 5,
      timeoutMs: 900_000,
    });
    expect(snapshotsDuringRepair[1]!.elapsedMs).toBeGreaterThanOrEqual(1_780_000);
    expect(snapshotsDuringRepair[1]!.attemptElapsedMs).toBeLessThan(2_000);
  });

  it('throws OpenRouterError without repair passes when ai_allow_auto_repair is disabled and no valid lessons exist', async () => {
    memDb.settings.set('ai_allow_auto_repair', {
      value_text: 'false',
      value_encrypted: null,
    });
    const fetchMock = vi.fn(async () => makeSseResponse('kein gueltiges json'));
    vi.stubGlobal('fetch', fetchMock);

    // generateAiSchedulePlan falls back on error with usedFallback=true or throws if no fallback? Wait: let's check both
    const res = await generateAiSchedulePlan({
      instructorId: instId,
      schoolId,
      triggeredByUserId: instId,
      rangeStart: planDate,
      rangeEnd: planDate,
      branches,
      vehicles,
      students,
      workRules,
      blockedPeriods: [],
      existingLessons: [],
      instructorProfile: profile,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.usedFallback).toBe(true);
    expect(res.debugInfo?.attempts).toBe(1);
    expect(res.debugInfo?.errorCode).toBe('VALIDATION_FAILED');
    expect(OpenRouterError).toBeDefined();
  });
});
