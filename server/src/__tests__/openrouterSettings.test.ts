import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-openrouter-settings!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-openrouter-settings!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface SettingEntry {
  value_text: string | null;
  value_encrypted: string | null;
  updated_at: Date;
  updated_by: string | null;
}

interface MockUser {
  id: string;
  email: string;
  role: 'admin' | 'instructor' | 'student';
  full_name: string;
  instructor_id: string | null;
  license_class: 'B';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
}

const memDb = {
  settings: new Map<string, SettingEntry>(),
  users: new Map<string, MockUser>(),
};

function runMockQuery(
  sqlRaw: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const user = memDb.users.get(String(params[0]));
    return { rows: user ? [{ ...user }] : [], rowCount: user ? 1 : 0 };
  }

  if (sql.startsWith('SELECT key, value_text, value_encrypted FROM system_settings WHERE key = ANY')) {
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

  if (sql.startsWith('SELECT key, updated_at FROM system_settings WHERE key = ANY')) {
    const keys = Array.isArray(params[0]) ? params[0].map(String) : [];
    const rows: Record<string, unknown>[] = [];
    for (const key of keys) {
      const entry = memDb.settings.get(key);
      if (entry) {
        rows.push({
          key,
          updated_at: entry.updated_at,
        });
      }
    }
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO system_settings (key, value_text,')) {
    const key = String(params[0]);
    const valueText = String(params[1]);
    const updatedBy = params[2] ? String(params[2]) : null;
    const prev = memDb.settings.get(key);
    memDb.settings.set(key, {
      value_text: valueText,
      value_encrypted: prev?.value_encrypted ?? null,
      updated_at: new Date(),
      updated_by: updatedBy,
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO system_settings (key, value_encrypted,')) {
    const key = String(params[0]);
    const valueEncrypted = String(params[1]);
    const updatedBy = params[2] ? String(params[2]) : null;
    const prev = memDb.settings.get(key);
    memDb.settings.set(key, {
      value_text: prev?.value_text ?? null,
      value_encrypted: valueEncrypted,
      updated_at: new Date(),
      updated_by: updatedBy,
    });
    return { rows: [], rowCount: 1 };
  }

  throw new Error(`Unhandled mock SQL query: ${sql}`);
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
import {
  buildOpenRouterChatRequestBody,
  buildOpenRouterReasoningParam,
  getOpenRouterTimeoutMs,
} from '../services/openrouter.js';
import {
  AI_SYSTEM_PROMPT_MAX_LENGTH,
  DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
  buildSchedulingPrompts,
} from '../services/promptBuilder.js';
import {
  DEFAULT_OPENROUTER_REASONING_EFFORT,
  DEFAULT_OPENROUTER_TEMPERATURE,
  getAiRuntimeConfig,
  normalizeOpenRouterReasoningEffort,
  normalizeOpenRouterTemperature,
} from '../services/settings.js';
import type { BranchDto, StudentDto, VehicleDto, WorkRulesDto } from '../types.js';

describe('OpenRouter Temperature & Reasoning Settings', () => {
  const adminId = randomUUID();
  const instructorId = randomUUID();

  beforeEach(() => {
    memDb.settings.clear();
    memDb.users.clear();
    memDb.users.set(adminId, {
      id: adminId,
      email: 'admin@instructorroutepilot.de',
      role: 'admin',
      full_name: 'Admin User',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(instructorId, {
      id: instructorId,
      email: 'instructor@instructorroutepilot.de',
      role: 'instructor',
      full_name: 'Fahrlehrer User',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_MODEL;
    delete process.env.OPENROUTER_TEMPERATURE;
    delete process.env.OPENROUTER_REASONING_EFFORT;
    delete process.env.OPENROUTER_TIMEOUT_SECONDS;
    delete process.env.OPENROUTER_SYSTEM_PROMPT;
  });

  afterEach(() => {
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_MODEL;
    delete process.env.OPENROUTER_TEMPERATURE;
    delete process.env.OPENROUTER_REASONING_EFFORT;
    delete process.env.OPENROUTER_TIMEOUT_SECONDS;
    delete process.env.OPENROUTER_SYSTEM_PROMPT;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('normalizes temperature values to [0, 2] rounded to 2 decimals with fallback 0.2', () => {
    expect(normalizeOpenRouterTemperature(undefined)).toBe(DEFAULT_OPENROUTER_TEMPERATURE);
    expect(normalizeOpenRouterTemperature(null)).toBe(0.2);
    expect(normalizeOpenRouterTemperature('')).toBe(0.2);
    expect(normalizeOpenRouterTemperature('not-a-number')).toBe(0.2);
    expect(normalizeOpenRouterTemperature(Number.NaN)).toBe(0.2);
    expect(normalizeOpenRouterTemperature(-0.5)).toBe(0);
    expect(normalizeOpenRouterTemperature(3.4)).toBe(2);
    expect(normalizeOpenRouterTemperature(0.126)).toBe(0.13);
    expect(normalizeOpenRouterTemperature(' 0.75 ')).toBe(0.75);
  });

  it('normalizes reasoning effort values and falls back to default', () => {
    expect(normalizeOpenRouterReasoningEffort(undefined)).toBe(DEFAULT_OPENROUTER_REASONING_EFFORT);
    expect(normalizeOpenRouterReasoningEffort(' HIGH ')).toBe('high');
    expect(normalizeOpenRouterReasoningEffort('None')).toBe('none');
    expect(normalizeOpenRouterReasoningEffort('minimal')).toBe('minimal');
    expect(normalizeOpenRouterReasoningEffort('xhigh')).toBe('xhigh');
    expect(normalizeOpenRouterReasoningEffort('invalid')).toBe('default');
    expect(normalizeOpenRouterReasoningEffort(42)).toBe('default');
  });

  it('builds OpenRouter request payload and timeouts cleanly for default vs explicit reasoning', () => {
    expect(buildOpenRouterReasoningParam('default')).toBeUndefined();
    expect(buildOpenRouterReasoningParam('none')).toEqual({ effort: 'none' });
    expect(buildOpenRouterReasoningParam('high')).toEqual({ effort: 'high' });

    const defaultBody = buildOpenRouterChatRequestBody({
      model: 'openai/gpt-5-mini',
      messages: [{ role: 'user', content: 'Hallo' }],
      temperature: 0.35,
      reasoningEffort: 'default',
      responseFormatJson: true,
    });
    expect(defaultBody.temperature).toBe(0.35);
    expect(defaultBody.response_format).toEqual({ type: 'json_object' });
    expect('reasoning' in defaultBody).toBe(false);

    const reasoningBody = buildOpenRouterChatRequestBody({
      model: 'deepseek/deepseek-r1',
      messages: [{ role: 'user', content: 'Hallo' }],
      temperature: 0.6,
      reasoningEffort: 'high',
      maxTokens: 256,
    });
    expect(reasoningBody.temperature).toBe(0.6);
    expect(reasoningBody.max_tokens).toBe(256);
    expect(reasoningBody.reasoning).toEqual({ effort: 'high' });

    expect(getOpenRouterTimeoutMs('default')).toBe(120_000);
    expect(getOpenRouterTimeoutMs('low')).toBe(120_000);
    expect(getOpenRouterTimeoutMs('medium')).toBe(180_000);
    expect(getOpenRouterTimeoutMs('high')).toBe(300_000);
    expect(getOpenRouterTimeoutMs('xhigh')).toBe(300_000);
    expect(getOpenRouterTimeoutMs('high', 240)).toBe(240_000);
    expect(getOpenRouterTimeoutMs('low', 900)).toBe(900_000);
    expect(getOpenRouterTimeoutMs('low', 1200)).toBe(900_000);
    expect(getOpenRouterTimeoutMs('low', 10)).toBe(60_000);
  });

  it('persists, masks, validates and applies temperature & reasoning via /api/admin/settings and /api/admin/openrouter/test', async () => {
    const app = await createApp();
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });
    const instructorJwt = signJwt({ sub: instructorId, role: 'instructor', instructorId: null });

    // Defaults when DB empty
    const initialRes = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(initialRes.statusCode).toBe(200);
    const initialBody = initialRes.json();
    expect(initialBody.openrouterTemperature).toBe(0.2);
    expect(initialBody.openrouterReasoningEffort).toBe('default');
    expect(initialBody.openrouterTimeoutSeconds).toBe(300);
    expect(initialBody.aiMaxStudentsPerPlan).toBe(24);
    expect(initialBody.aiMaxPlanningDays).toBe(7);
    expect(initialBody.aiMaxRunsPerInstructorPerDay).toBe(20);
    expect(initialBody.aiMonthlyTokenBudgetPerSchool).toBe(0);
    expect(initialBody.aiAllowAutoRepair).toBe(true);
    expect(initialBody.aiUsdToEurRate).toBe(0.92);

    // Env fallback works when DB has no temperature/reasoning/timeout rows
    process.env.OPENROUTER_TEMPERATURE = '0.45';
    process.env.OPENROUTER_REASONING_EFFORT = 'low';
    process.env.OPENROUTER_TIMEOUT_SECONDS = '420';
    const envFallbackRes = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(envFallbackRes.statusCode).toBe(200);
    expect(envFallbackRes.json().openrouterTemperature).toBe(0.45);
    expect(envFallbackRes.json().openrouterReasoningEffort).toBe('low');
    expect(envFallbackRes.json().openrouterTimeoutSeconds).toBe(420);

    // Non-admin blocked
    const forbiddenRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: { openrouterTemperature: 0.7 },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Invalid bounds rejected
    const badTempLow = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { openrouterTemperature: -0.1 },
    });
    expect(badTempLow.statusCode).toBe(400);

    const badTempHigh = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { openrouterTemperature: 2.1 },
    });
    expect(badTempHigh.statusCode).toBe(400);

    const badReasoning = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { openrouterReasoningEffort: 'extreme' },
    });
    expect(badReasoning.statusCode).toBe(400);

    const badTimeoutLow = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { openrouterTimeoutSeconds: 59 },
    });
    expect(badTimeoutLow.statusCode).toBe(400);

    const badTimeoutHigh = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { openrouterTimeoutSeconds: 901 },
    });
    expect(badTimeoutHigh.statusCode).toBe(400);

    const badMaxStudents = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { aiMaxStudentsPerPlan: 101 },
    });
    expect(badMaxStudents.statusCode).toBe(400);

    // Save valid settings
    const saveRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        openrouterApiKey: 'sk-or-v1-test-key-1234567890',
        openrouterModel: 'openai/gpt-5-mini',
        openrouterTemperature: 0.75,
        openrouterReasoningEffort: 'high',
        openrouterTimeoutSeconds: 900,
        aiMaxStudentsPerPlan: 18,
        aiMaxPlanningDays: 5,
        aiMaxRunsPerInstructorPerDay: 12,
        aiMonthlyTokenBudgetPerSchool: 2500000,
        aiAllowAutoRepair: false,
        aiUsdToEurRate: 0.95,
      },
    });
    expect(saveRes.statusCode).toBe(200);
    const saved = saveRes.json();
    expect(saved.openrouterModel).toBe('openai/gpt-5-mini');
    expect(saved.openrouterTemperature).toBe(0.75);
    expect(saved.openrouterReasoningEffort).toBe('high');
    expect(saved.openrouterTimeoutSeconds).toBe(900);
    expect(saved.aiMaxStudentsPerPlan).toBe(18);
    expect(saved.aiMaxPlanningDays).toBe(5);
    expect(saved.aiMaxRunsPerInstructorPerDay).toBe(12);
    expect(saved.aiMonthlyTokenBudgetPerSchool).toBe(2500000);
    expect(saved.aiAllowAutoRepair).toBe(false);
    expect(saved.aiUsdToEurRate).toBe(0.95);
    expect(saved.hasApiKey).toBe(true);
    expect(saved.apiKeyMasked).not.toContain('1234567890');

    // Reload from DB confirms persistence
    const reloadRes = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(reloadRes.statusCode).toBe(200);
    expect(reloadRes.json().openrouterTemperature).toBe(0.75);
    expect(reloadRes.json().openrouterReasoningEffort).toBe('high');
    expect(reloadRes.json().openrouterTimeoutSeconds).toBe(900);
    expect(reloadRes.json().aiMaxStudentsPerPlan).toBe(18);
    expect(reloadRes.json().aiMaxPlanningDays).toBe(5);
    expect(reloadRes.json().aiMaxRunsPerInstructorPerDay).toBe(12);
    expect(reloadRes.json().aiMonthlyTokenBudgetPerSchool).toBe(2500000);
    expect(reloadRes.json().aiAllowAutoRepair).toBe(false);
    expect(reloadRes.json().aiUsdToEurRate).toBe(0.95);

    // Test endpoint forwards stored & overridden temperature/reasoning to OpenRouter
    const capturedPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.body && typeof init.body === 'string') {
        capturedPayloads.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1) Test using saved DB config (temp 0.75, reasoning high -> max_tokens 256)
    const testSavedRes = await app.inject({
      method: 'POST',
      url: '/api/admin/openrouter/test',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {},
    });
    expect(testSavedRes.statusCode).toBe(200);
    expect(testSavedRes.json().ok).toBe(true);
    expect(capturedPayloads[0]).toMatchObject({
      model: 'openai/gpt-5-mini',
      temperature: 0.75,
      reasoning: { effort: 'high' },
      max_tokens: 256,
    });

    // 2) Test using draft override (temp 0.4, reasoning 'default' -> omits reasoning, max_tokens 16)
    const testOverrideRes = await app.inject({
      method: 'POST',
      url: '/api/admin/openrouter/test',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        temperature: 0.4,
        reasoningEffort: 'default',
      },
    });
    expect(testOverrideRes.statusCode).toBe(200);
    expect(testOverrideRes.json().ok).toBe(true);
    expect(capturedPayloads[1].temperature).toBe(0.4);
    expect(capturedPayloads[1].max_tokens).toBe(16);
    expect('reasoning' in capturedPayloads[1]).toBe(false);

    // 3) Invalid override rejected
    const badTestRes = await app.inject({
      method: 'POST',
      url: '/api/admin/openrouter/test',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { temperature: 2.5 },
    });
    expect(badTestRes.statusCode).toBe(400);

    // 4) Reset back to default persists properly
    const resetRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        openrouterTemperature: 0,
        openrouterReasoningEffort: 'default',
      },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().openrouterTemperature).toBe(0);
    expect(resetRes.json().openrouterReasoningEffort).toBe('default');

    await app.close();
  });

  it('persists, renders placeholders, validates and resets the custom AI system prompt via /api/admin/settings', async () => {
    const app = await createApp();
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });
    const instructorJwt = signJwt({ sub: instructorId, role: 'instructor', instructorId: null });

    // 1) Initial default system prompt
    const initialRes = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(initialRes.statusCode).toBe(200);
    const initial = initialRes.json();
    expect(initial.isCustomSystemPrompt).toBe(false);
    expect(initial.defaultAiSystemPrompt).toBe(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);
    expect(initial.aiSystemPrompt).toBe(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);

    // 2) Non-admin forbidden
    const forbiddenRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${instructorJwt}` },
      payload: { aiSystemPrompt: 'Custom forbidden prompt' },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // 3) Reject prompt longer than AI_SYSTEM_PROMPT_MAX_LENGTH
    const tooLongRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { aiSystemPrompt: 'x'.repeat(AI_SYSTEM_PROMPT_MAX_LENGTH + 1) },
    });
    expect(tooLongRes.statusCode).toBe(400);

    // 4) Save custom system prompt containing runtime placeholders
    const customTemplate = [
      'Eigener Systemprompt für Fahrschulen RoutePilot.',
      'Puffer={{buffer_minutes}}, Wechsel={{vehicle_switch_buffer_minutes}}',
      'B197={{b197_manual_from_lesson}}{{b197_phase_end_hint}}',
      'Block={{max_block_units}}/{{max_block_minutes}}, Fahrzeug={{first_vehicle_id}}',
      'Schema: planned_rides / unscheduled_students / summary',
    ].join('\n');

    const saveRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { aiSystemPrompt: `  ${customTemplate}  ` },
    });
    expect(saveRes.statusCode).toBe(200);
    const saved = saveRes.json();
    expect(saved.isCustomSystemPrompt).toBe(true);
    expect(saved.aiSystemPrompt).toBe(customTemplate);
    expect(saved.defaultAiSystemPrompt).toBe(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);

    const runtime = await getAiRuntimeConfig();
    expect(runtime.systemPrompt).toBe(customTemplate);

    // 5) buildSchedulingPrompts uses customSystemPrompt and substitutes placeholders
    const branch: BranchDto = {
      id: 'br-1',
      instructorId,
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
    };
    const vehicle: VehicleDto = {
      id: 'veh-1',
      instructorId,
      code: 'M-RP 101',
      label: 'Schaltwagen',
      vehicleType: 'car_manual',
      transmission: 'manual',
      compatibleClasses: ['B', 'B197'],
      homeLocation: '',
      homeBranchId: 'br-1',
      usedPrivately: false,
      isDefaultForTransmission: true,
      isActive: true,
      color: '#0f766e',
    };
    const workRules: WorkRulesDto = {
      instructorId,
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
      bufferMinutes: 15,
      vehicleSwitchBufferMinutes: 25,
      defaultLessonDurationMin: 45,
      federalState: 'BY',
      b197ManualFromLesson: 7,
      b197ManualLessonCount: 10,
      routingSettings: {
        enableExternalRouting: false,
        osrmBaseUrl: 'https://router.project-osrm.org',
        geocodingMode: 'address',
      },
    };
    const student: StudentDto = {
      id: 'stu-1',
      instructorId,
      email: null,
      hasLogin: false,
      fullName: 'Lisa Test',
      shortCode: 'LT',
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
      desiredLessonsPerWeek: 2,
      lessonDurationMin: 45,
      studentStatus: 'active',
      notes: null,
      isActive: true,
      availabilities: [
        {
          id: 'av-1',
          studentId: 'stu-1',
          dayOfWeek: 1,
          specificDate: null,
          startTime: '09:00',
          endTime: '15:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
      nextLessonVehicle: {
        transmission: 'manual',
        vehicleId: 'veh-1',
        vehicleCode: 'M-RP 101',
        vehicleLabel: 'Schaltwagen',
        reason: 'Klasse B',
      },
    };

    const built = buildSchedulingPrompts({
      targetInstructorId: instructorId,
      rangeStart: '2099-07-06',
      rangeEnd: '2099-07-07',
      branches: [branch],
      vehicles: [vehicle],
      students: [student],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      customSystemPrompt: runtime.systemPrompt,
      planningOptions: {
        enabledCategories: ['regular'],
        preferSpecialBlocks: true,
        maxBlockUnits: 3,
      },
    });
    expect(built.systemPrompt).toContain('Eigener Systemprompt für Fahrschulen RoutePilot.');
    expect(built.systemPrompt).toContain('Puffer=15, Wechsel=25');
    expect(built.systemPrompt).toContain('B197=7 (sofern `b197_manual_lesson_count` = 10 erfüllt ist');
    expect(built.systemPrompt).toContain('Block=3/135, Fahrzeug=V1');
    expect(built.systemPrompt).not.toContain('{{');

    // 6) Reset via resetAiSystemPrompt: true
    const resetFlagRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { resetAiSystemPrompt: true },
    });
    expect(resetFlagRes.statusCode).toBe(200);
    expect(resetFlagRes.json().isCustomSystemPrompt).toBe(false);
    expect(resetFlagRes.json().aiSystemPrompt).toBe(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);
    expect((await getAiRuntimeConfig()).systemPrompt).toBe('');

    // Save custom again, then reset via empty string and via identical default string
    await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { aiSystemPrompt: 'Temporärer Prompt' },
    });
    const resetEmptyRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { aiSystemPrompt: '' },
    });
    expect(resetEmptyRes.statusCode).toBe(200);
    expect(resetEmptyRes.json().isCustomSystemPrompt).toBe(false);
    expect(resetEmptyRes.json().aiSystemPrompt).toBe(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);

    await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { aiSystemPrompt: 'Zweiter Custom Prompt' },
    });
    const resetSameAsDefaultRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { aiSystemPrompt: DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE },
    });
    expect(resetSameAsDefaultRes.statusCode).toBe(200);
    expect(resetSameAsDefaultRes.json().isCustomSystemPrompt).toBe(false);
    expect(resetSameAsDefaultRes.json().aiSystemPrompt).toBe(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);

    await app.close();
  });
});
