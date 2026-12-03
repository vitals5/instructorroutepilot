import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-system-prompts-suite!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-system-prompts-suite!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MockUser {
  id: string;
  email: string;
  role: 'admin' | 'platform_admin' | 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  school_id: string | null;
  school_name: string | null;
  instructor_id: string | null;
  license_class: 'B';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
}

interface MockPromptVersionRow {
  id: string;
  prompt_key: string;
  version_number: number;
  prompt_text: string;
  change_instruction: string | null;
  created_by_user_id: string | null;
  is_active: boolean;
  created_at: Date;
}

interface SettingEntry {
  value_text: string | null;
  value_encrypted: string | null;
  updated_at: Date;
  updated_by: string | null;
}

const memDb = {
  users: new Map<string, MockUser>(),
  promptVersions: [] as MockPromptVersionRow[],
  settings: new Map<string, SettingEntry>(),
  auditLogs: [] as Array<{ eventType: string; userId: string | null; details: Record<string, unknown> }>,
  aiLogs: [] as Array<{ feature: string; model: string; status: string }>,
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
    const u = memDb.users.get(String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT COUNT(*)::text AS count FROM system_prompt_versions spv')) {
    const promptKey = String(params[0]);
    const search = String(params[1] ?? '').toLowerCase();
    const matched = memDb.promptVersions.filter((r) => {
      if (r.prompt_key !== promptKey) return false;
      if (!search) return true;
      return (
        (r.change_instruction ?? '').toLowerCase().includes(search) ||
        r.prompt_text.toLowerCase().includes(search) ||
        `v${r.version_number}`.toLowerCase().includes(search)
      );
    });
    return { rows: [{ count: String(matched.length) }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT COUNT(*)::text AS count FROM system_prompt_versions WHERE prompt_key = $1')) {
    const promptKey = String(params[0]);
    const count = memDb.promptVersions.filter((r) => r.prompt_key === promptKey).length;
    return { rows: [{ count: String(count) }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT COALESCE(MAX(version_number), 0)::int AS max_ver FROM system_prompt_versions')) {
    const promptKey = String(params[0]);
    const maxVer = memDb.promptVersions
      .filter((r) => r.prompt_key === promptKey)
      .reduce((m, r) => Math.max(m, r.version_number), 0);
    return { rows: [{ max_ver: maxVer }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT prompt_text FROM system_prompt_versions WHERE prompt_key =')) {
    const active = memDb.promptVersions.find(
      (r) => r.prompt_key === 'ride_planner_system' && r.is_active,
    );
    return {
      rows: active ? [{ prompt_text: active.prompt_text }] : [],
      rowCount: active ? 1 : 0,
    };
  }

  if (sql.includes('FROM system_prompt_versions spv LEFT JOIN users u') && sql.includes('spv.is_active = TRUE LIMIT 1')) {
    const promptKey = String(params[0]);
    const row = memDb.promptVersions.find((r) => r.prompt_key === promptKey && r.is_active);
    if (!row) return { rows: [], rowCount: 0 };
    const u = row.created_by_user_id ? memDb.users.get(row.created_by_user_id) : undefined;
    return { rows: [{ ...row, created_by_name: u?.full_name ?? null }], rowCount: 1 };
  }

  if (sql.includes('FROM system_prompt_versions spv LEFT JOIN users u') && sql.includes('spv.version_number = 1 LIMIT 1')) {
    const promptKey = String(params[0]);
    const row = memDb.promptVersions.find((r) => r.prompt_key === promptKey && r.version_number === 1);
    if (!row) return { rows: [], rowCount: 0 };
    const u = row.created_by_user_id ? memDb.users.get(row.created_by_user_id) : undefined;
    return { rows: [{ ...row, created_by_name: u?.full_name ?? null }], rowCount: 1 };
  }

  if (sql.includes('FROM system_prompt_versions spv LEFT JOIN users u') && sql.includes('WHERE spv.id = $1')) {
    const row = memDb.promptVersions.find((r) => r.id === String(params[0]));
    if (!row) return { rows: [], rowCount: 0 };
    const u = row.created_by_user_id ? memDb.users.get(row.created_by_user_id) : undefined;
    return { rows: [{ ...row, created_by_name: u?.full_name ?? null }], rowCount: 1 };
  }

  if (sql.includes('FROM system_prompt_versions spv LEFT JOIN users u') && sql.includes('ORDER BY spv.version_number DESC LIMIT $4 OFFSET $5')) {
    const promptKey = String(params[0]);
    const search = String(params[1] ?? '').toLowerCase();
    const limit = Number(params[3] ?? 20);
    const offset = Number(params[4] ?? 0);
    const matched = memDb.promptVersions
      .filter((r) => {
        if (r.prompt_key !== promptKey) return false;
        if (!search) return true;
        return (
          (r.change_instruction ?? '').toLowerCase().includes(search) ||
          r.prompt_text.toLowerCase().includes(search) ||
          `v${r.version_number}`.toLowerCase().includes(search)
        );
      })
      .sort((a, b) => b.version_number - a.version_number)
      .slice(offset, offset + limit)
      .map((r) => {
        const u = r.created_by_user_id ? memDb.users.get(r.created_by_user_id) : undefined;
        return { ...r, created_by_name: u?.full_name ?? null };
      });
    return { rows: matched, rowCount: matched.length };
  }

  if (sql.includes('FROM system_prompt_versions WHERE prompt_key = $1 ORDER BY version_number ASC')) {
    const promptKey = String(params[0]);
    const rows = memDb.promptVersions
      .filter((r) => r.prompt_key === promptKey)
      .sort((a, b) => a.version_number - b.version_number)
      .map((r) => ({ ...r }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE system_prompt_versions SET is_active = FALSE WHERE prompt_key = $1')) {
    const promptKey = String(params[0]);
    let changed = 0;
    for (const r of memDb.promptVersions) {
      if (r.prompt_key === promptKey && r.is_active) {
        r.is_active = false;
        changed += 1;
      }
    }
    return { rows: [], rowCount: changed };
  }

  if (sql.startsWith('UPDATE system_prompt_versions SET is_active = TRUE WHERE id = $1')) {
    const id = String(params[0]);
    const row = memDb.promptVersions.find((r) => r.id === id);
    if (!row) return { rows: [], rowCount: 0 };
    row.is_active = true;
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO system_prompt_versions')) {
    const promptKey = String(params[0]);
    if (sql.includes('VALUES ($1, 1, $2') || sql.includes('VALUES ($1, 2, $2')) {
      const altVersionNumber = sql.includes('VALUES ($1, 2, $2') ? 2 : 1;
      const altText = String(params[1]);
      const altNote = String(params[2]);
      const altActive = sql.includes('NULL, TRUE)');
      const dup = memDb.promptVersions.some(
        (r) => r.prompt_key === promptKey && r.version_number === altVersionNumber,
      );
      if (dup) return { rows: [], rowCount: 0 };
      const created: MockPromptVersionRow = {
        id: randomUUID(),
        prompt_key: promptKey,
        version_number: altVersionNumber,
        prompt_text: altText,
        change_instruction: altNote,
        created_by_user_id: null,
        is_active: altActive,
        created_at: new Date(Date.now() + altVersionNumber),
      };
      memDb.promptVersions.push(created);
      return { rows: [{ ...created }], rowCount: 1 };
    }
    const versionNumber = Number(params[1]);
    const promptText = String(params[2]);
    const changeInstruction = params[3] !== null && params[3] !== undefined ? String(params[3]) : null;
    const createdBy = params[4] ? String(params[4]) : null;
    const isActive =
      params.length >= 6
        ? Boolean(params[5])
        : sql.includes(', TRUE)');
    const dup = memDb.promptVersions.some(
      (r) => r.prompt_key === promptKey && r.version_number === versionNumber,
    );
    if (dup) return { rows: [], rowCount: 0 };
    const created: MockPromptVersionRow = {
      id: randomUUID(),
      prompt_key: promptKey,
      version_number: versionNumber,
      prompt_text: promptText,
      change_instruction: changeInstruction,
      created_by_user_id: createdBy,
      is_active: isActive,
      created_at: new Date(Date.now() + versionNumber),
    };
    memDb.promptVersions.push(created);
    return { rows: [{ ...created }], rowCount: 1 };
  }

  if (sql.startsWith("SELECT value_text FROM system_settings WHERE key = 'openrouter_system_prompt'")) {
    const entry = memDb.settings.get('openrouter_system_prompt');
    return {
      rows: entry ? [{ value_text: entry.value_text }] : [],
      rowCount: entry ? 1 : 0,
    };
  }

  if (sql.startsWith('SELECT value_text FROM system_settings WHERE key = $1')) {
    const entry = memDb.settings.get(String(params[0]));
    return {
      rows: entry ? [{ value_text: entry.value_text }] : [],
      rowCount: entry ? 1 : 0,
    };
  }

  if (sql.startsWith('SELECT key, value_text, value_encrypted FROM system_settings WHERE key = ANY')) {
    const keys = Array.isArray(params[0]) ? params[0].map(String) : [];
    const rows: Record<string, unknown>[] = [];
    for (const k of keys) {
      const entry = memDb.settings.get(k);
      if (entry) {
        rows.push({
          key: k,
          value_text: entry.value_text,
          value_encrypted: entry.value_encrypted,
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

  if (sql.startsWith('SELECT user_prompt_excerpt, period_start, period_end, student_count, created_at FROM ai_diagnostic_reports')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO ai_planning_logs')) {
    memDb.aiLogs.push({
      feature: String(params[3] ?? 'admin_test'),
      model: String(params[4] ?? ''),
      status: String(params[15] ?? 'success'),
    });
    return { rows: [{ id: randomUUID() }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditLogs.push({
      eventType: String(params[0]),
      userId: params[1] ? String(params[1]) : null,
      details: JSON.parse(String(params[4] ?? '{}')) as Record<string, unknown>,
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
import { encryptSecret, signJwt } from '../services/crypto.js';
import { DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE } from '../services/promptBuilder.js';
import { getAiRuntimeConfig } from '../services/settings.js';
import {
  META_PROMPT_EDITOR_SYSTEM_PROMPT,
  bootstrapSystemPromptVersions,
  validateSystemPromptDraft,
} from '../services/systemPrompts.js';

describe('KI-gestützte System-Prompt-Verwaltung, Guardrails, Sandbox & Versionierung', () => {
  const adminId = randomUUID();
  const platformAdminId = randomUUID();
  const schoolAdminId = randomUUID();
  const instructorId = randomUUID();
  const studentId = randomUUID();

  beforeEach(() => {
    memDb.users.clear();
    memDb.promptVersions = [];
    memDb.settings.clear();
    memDb.auditLogs = [];
    memDb.aiLogs = [];

    memDb.users.set(adminId, {
      id: adminId,
      email: 'admin@routepilot.de',
      role: 'admin',
      full_name: 'Haupt-Admin',
      school_id: null,
      school_name: null,
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(platformAdminId, {
      id: platformAdminId,
      email: 'platform@routepilot.de',
      role: 'platform_admin',
      full_name: 'Platform Admin',
      school_id: null,
      school_name: null,
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(schoolAdminId, {
      id: schoolAdminId,
      email: 'school@routepilot.de',
      role: 'school_admin',
      full_name: 'Fahrschulleitung',
      school_id: randomUUID(),
      school_name: 'Testfahrschule',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(instructorId, {
      id: instructorId,
      email: 'inst@routepilot.de',
      role: 'instructor',
      full_name: 'Fahrlehrer',
      school_id: randomUUID(),
      school_name: 'Testfahrschule',
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(studentId, {
      id: studentId,
      email: 'stu@routepilot.de',
      role: 'student',
      full_name: 'Max Schüler',
      school_id: randomUUID(),
      school_name: 'Testfahrschule',
      instructor_id: instructorId,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });

    memDb.settings.set('openrouter_api_key', {
      value_text: null,
      value_encrypted: encryptSecret('sk-or-v1-test-key-system-prompts'),
      updated_at: new Date(),
      updated_by: adminId,
    });
    memDb.settings.set('openrouter_model', {
      value_text: 'deepseek/deepseek-flash-latest',
      value_encrypted: null,
      updated_at: new Date(),
      updated_by: adminId,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('auto-seeds v1 factory default and migrates legacy custom prompt from system_settings as v2', async () => {
    const customLegacy = DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE.replace(
      'Fahrzeug- und Anhängerwechsel innerhalb eines Tages auf das Minimum reduzieren.',
      'Fahrzeugwechsel haben höchste Priorität vor kurzen Anfahrtswegen.',
    );
    memDb.settings.set('openrouter_system_prompt', {
      value_text: customLegacy,
      value_encrypted: null,
      updated_at: new Date(),
      updated_by: adminId,
    });

    await bootstrapSystemPromptVersions();
    expect(memDb.promptVersions).toHaveLength(2);
    const v1 = memDb.promptVersions.find((v) => v.version_number === 1);
    const v2 = memDb.promptVersions.find((v) => v.version_number === 2);
    expect(v1?.is_active).toBe(false);
    expect(v1?.change_instruction).toBe('Initialer System-Standard');
    expect(v2?.is_active).toBe(true);
    expect(v2?.change_instruction).toBe('Aus bestehenden Admin-Einstellungen migriert');

    const runtime = await getAiRuntimeConfig();
    expect(runtime.systemPrompt).toBe(customLegacy.trim());
  });

  it('falls back to code default when no active row exists in system_prompt_versions', async () => {
    memDb.promptVersions.push({
      id: randomUUID(),
      prompt_key: 'ride_planner_system',
      version_number: 1,
      prompt_text: DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
      change_instruction: 'Deaktiviert',
      created_by_user_id: null,
      is_active: false,
      created_at: new Date(),
    });

    const runtime = await getAiRuntimeConfig();
    expect(runtime.systemPrompt).toBe('');
  });

  it('restricts access strictly to admin and platform_admin roles', async () => {
    const app = await createApp();
    const unauth = await app.inject({ method: 'GET', url: '/api/admin/system-prompts' });
    expect(unauth.statusCode).toBe(401);

    for (const [id, role] of [
      [schoolAdminId, 'school_admin'],
      [instructorId, 'instructor'],
      [studentId, 'student'],
    ] as const) {
      const jwt = signJwt({ sub: id, role, instructorId: null });
      const res = await app.inject({
        method: 'GET',
        url: '/api/admin/system-prompts',
        headers: { authorization: `Bearer ${jwt}` },
      });
      expect(res.statusCode).toBe(403);
    }

    const platformJwt = signJwt({ sub: platformAdminId, role: 'platform_admin', instructorId: null });
    const okRes = await app.inject({
      method: 'GET',
      url: '/api/admin/system-prompts',
      headers: { authorization: `Bearer ${platformJwt}` },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().activeVersion.versionNumber).toBe(1);
    await app.close();
  });

  it('blocks saving drafts with missing/corrupted {{...}} placeholders or missing JSON schema (Hard Check 422)', async () => {
    const missingBuffer = DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE.replace(
      '({{buffer_minutes}} Min.)',
      '(15 Min.)',
    );
    const valMissing = validateSystemPromptDraft(missingBuffer);
    expect(valMissing.valid).toBe(false);
    expect(valMissing.missingPlaceholders).toContain('{{buffer_minutes}}');

    const corruptedBraces = DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE.replace(
      '{{max_block_units}}',
      '{{ max_block_units }}',
    );
    const valCorrupted = validateSystemPromptDraft(corruptedBraces);
    expect(valCorrupted.valid).toBe(false);
    expect(valCorrupted.corruptedPlaceholders).toContain('{{ max_block_units }}');

    const missingJson = DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE.replace(
      '"planned_rides"',
      '"rides"',
    );
    const valJson = validateSystemPromptDraft(missingJson);
    expect(valJson.valid).toBe(false);
    expect(valJson.missingJsonContractFields).toContain('planned_rides');

    const app = await createApp();
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });
    const blockedRes = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        promptText: missingBuffer,
        changeInstruction: 'Versehentlich Platzhalter gelöscht',
      },
    });
    expect(blockedRes.statusCode).toBe(422);
    expect(blockedRes.json().validation.missingPlaceholders).toContain('{{buffer_minutes}}');
    await app.close();
  });

  it('proposes minimal edits via OpenRouter meta-prompt without saving live, repairs broken drafts, saves versions and executes one-click rollback', async () => {
    const app = await createApp();
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });

    // Configure dedicated meta-prompt model
    const cfgRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/system-prompts/config',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { metaPromptModel: 'anthropic/claude-sonnet-4' },
    });
    expect(cfgRes.statusCode).toBe(200);
    expect(cfgRes.json().effectiveMetaPromptModel).toBe('anthropic/claude-sonnet-4');

    const modifiedV2Text = DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE.replace(
      '4. **Fahrzeug-Kontinuität:** Fahrzeug- und Anhängerwechsel innerhalb eines Tages auf das Minimum reduzieren.',
      '4. **Fahrzeug-Kontinuität (HÖCHSTE GEWICHTUNG):** Fahrzeug- und Anhängerwechsel innerhalb eines Tages zwingend vor kurzen Anfahrtswegen minimieren.',
    );

    const capturedPayloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        if (init?.body && typeof init.body === 'string') {
          capturedPayloads.push(JSON.parse(init.body) as Record<string, unknown>);
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `<think>Analyse der Priorität</think>\n\`\`\`markdown\n${modifiedV2Text}\n\`\`\``,
                },
              },
            ],
            usage: { prompt_tokens: 900, completion_tokens: 700, cost: 0.002 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    // 1) Propose edit via meta-prompt
    const proposeRes = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts/propose-edit',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        instruction: 'Gewichte minimale Fahrzeugwechsel höher als kurze Anfahrtswege',
      },
    });
    expect(proposeRes.statusCode).toBe(200);
    const proposal = proposeRes.json();
    expect(proposal.model).toBe('anthropic/claude-sonnet-4');
    expect(proposal.draftPromptText).toBe(modifiedV2Text.trim());
    expect(proposal.validation.valid).toBe(true);
    expect(proposal.diffStats.addedLines).toBe(1);
    expect(proposal.diffStats.removedLines).toBe(1);

    // Verify exact meta-system-prompt was sent
    const sentMessages = capturedPayloads[0].messages as Array<{ role: string; content: string }>;
    expect(sentMessages[0].content).toBe(META_PROMPT_EDITOR_SYSTEM_PROMPT);

    // Confirm nothing was activated live yet (v1 still active!)
    const beforeSaveOverview = await app.inject({
      method: 'GET',
      url: '/api/admin/system-prompts',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(beforeSaveOverview.json().activeVersion.versionNumber).toBe(1);
    expect(beforeSaveOverview.json().totalVersionsCount).toBe(1);

    // 2) Test auto-repair on corrupted draft
    const brokenDraft = modifiedV2Text
      .replace('{{buffer_minutes}}', '{buffer_minutes}')
      .replace('({{vehicle_switch_buffer_minutes}} Min.)', '(20 Min.)');
    const repairRes = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts/repair-draft',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { draftPromptText: brokenDraft },
    });
    expect(repairRes.statusCode).toBe(200);
    expect(repairRes.json().validation.valid).toBe(true);

    // 3) Save & Activate v2
    const saveV2Res = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        promptText: proposal.draftPromptText,
        changeInstruction: 'Priorität zu wenig Fahrzeugwechsel verschoben',
      },
    });
    expect(saveV2Res.statusCode).toBe(201);
    const v2 = saveV2Res.json().version;
    expect(v2.versionNumber).toBe(2);
    expect(v2.isActive).toBe(true);
    expect((await getAiRuntimeConfig()).systemPrompt).toBe(modifiedV2Text.trim());

    // 4) Save & Activate v3
    const v3Text = modifiedV2Text.replace(
      'Prüfungs-Priorisierung ohne Verdrängung',
      'Prüfungs-Priorisierung (Verschärft)',
    );
    const saveV3Res = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        promptText: v3Text,
        changeInstruction: 'Prüfungskandidaten stärker gewichten',
      },
    });
    expect(saveV3Res.statusCode).toBe(201);
    expect(saveV3Res.json().version.versionNumber).toBe(3);

    // 5) One-click rollback to v2 (switch mode)
    const rollbackSwitchRes = await app.inject({
      method: 'POST',
      url: `/api/admin/system-prompts/${v2.id}/activate`,
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { mode: 'switch' },
    });
    expect(rollbackSwitchRes.statusCode).toBe(200);
    expect(rollbackSwitchRes.json().version.versionNumber).toBe(2);
    expect(rollbackSwitchRes.json().version.isActive).toBe(true);
    expect((await getAiRuntimeConfig()).systemPrompt).toBe(modifiedV2Text.trim());

    // 6) Clone rollback creates v4 with v3 content (chronology intact)
    const v3Id = saveV3Res.json().version.id;
    const rollbackCloneRes = await app.inject({
      method: 'POST',
      url: `/api/admin/system-prompts/${v3Id}/activate`,
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { mode: 'clone_new' },
    });
    expect(rollbackCloneRes.statusCode).toBe(200);
    expect(rollbackCloneRes.json().version.versionNumber).toBe(4);
    expect(rollbackCloneRes.json().version.promptText).toBe(v3Text.trim());

    // 7) Reset to factory default v1
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts/reset-default',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { mode: 'switch' },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().version.versionNumber).toBe(1);
    expect(resetRes.json().version.isFactoryDefault).toBe(true);
    expect((await getAiRuntimeConfig()).systemPrompt).toBe('');

    // Verify audit events were recorded
    const events = memDb.auditLogs.map((e) => e.eventType);
    expect(events).toContain('SYSTEM_PROMPT_CONFIG_UPDATED');
    expect(events).toContain('SYSTEM_PROMPT_VERSION_CREATED');
    expect(events).toContain('SYSTEM_PROMPT_ROLLED_BACK');
    expect(events).toContain('SYSTEM_PROMPT_RESET_DEFAULT');

    await app.close();
  });

  it('runs sandbox dry-run tests without mutating database versions and detects invalid JSON', async () => {
    const app = await createApp();
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });

    let responsePayload = JSON.stringify({
      planned_rides: [
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: '2026-12-07',
          start_time: '08:00',
          end_time: '09:30',
          units_count: 2,
          category: 'regular',
          is_combined_block: true,
          vehicle_id: 'V1',
          pickup_type: 'home',
          dropoff_type: 'home',
          estimated_empty_drive_min: 6,
          route_chain_reason: 'Verbundblock ab H1',
        },
        {
          student_id: 'S2',
          branch_id: 'F1',
          date: '2026-12-07',
          start_time: '10:05',
          end_time: '11:35',
          units_count: 2,
          category: 'regular',
          is_combined_block: true,
          vehicle_id: 'V2',
          pickup_type: 'branch',
          dropoff_type: 'home',
          estimated_empty_drive_min: 8,
          route_chain_reason: 'Automatikwechsel über F1',
        },
      ],
      unscheduled_students: [],
      summary: {
        total_rides_planned: 2,
        estimated_total_empty_drive_min: 14,
        vehicle_blocks_note: '1 Fahrzeugwechsel über Filiale F1.',
        notes: 'Prüfungskandidat S1 priorisiert.',
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: responsePayload } }],
            usage: { prompt_tokens: 1200, completion_tokens: 300 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const sandboxOkRes = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts/sandbox-test',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { promptText: DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE },
    });
    expect(sandboxOkRes.statusCode).toBe(200);
    const sb = sandboxOkRes.json();
    expect(sb.ok).toBe(true);
    expect(sb.jsonValid).toBe(true);
    expect(sb.schemaValid).toBe(true);
    expect(sb.ridesCount).toBe(2);
    expect(sb.vehicleSwitchesCount).toBe(1);
    expect(sb.combinedBlocksCount).toBe(2);
    expect(sb.estimatedTotalEmptyDriveMin).toBe(14);
    expect(memDb.promptVersions.length).toBeLessThanOrEqual(1);

    // Invalid JSON detection
    responsePayload = 'Hier ist leider kein JSON.';
    const sandboxBadRes = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts/sandbox-test',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { promptText: DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE },
    });
    expect(sandboxBadRes.statusCode).toBe(200);
    expect(sandboxBadRes.json().ok).toBe(false);
    expect(sandboxBadRes.json().jsonValid).toBe(false);
    expect(sandboxBadRes.json().schemaErrors.length).toBeGreaterThan(0);

    await app.close();
  });

  it('supports search, pagination (limit 20), and PII-free JSON export/import with validation', async () => {
    await bootstrapSystemPromptVersions();
    for (let v = 2; v <= 25; v += 1) {
      memDb.promptVersions.push({
        id: randomUUID(),
        prompt_key: 'ride_planner_system',
        version_number: v,
        prompt_text: `${DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE}\n# Variant ${v}`,
        change_instruction: v === 15 ? 'Spezialfokus Filiale Ost' : `Optimierung Runde ${v}`,
        created_by_user_id: adminId,
        is_active: v === 25,
        created_at: new Date(Date.now() + v * 1000),
      });
    }
    memDb.promptVersions[0].is_active = false;

    const app = await createApp();
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });

    const page1Res = await app.inject({
      method: 'GET',
      url: '/api/admin/system-prompts',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(page1Res.statusCode).toBe(200);
    expect(page1Res.json().versions).toHaveLength(20);
    expect(page1Res.json().totalVersionsCount).toBe(25);
    expect(page1Res.json().versions[0].versionNumber).toBe(25);

    const searchRes = await app.inject({
      method: 'GET',
      url: '/api/admin/system-prompts?search=Filiale%20Ost',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().versions).toHaveLength(1);
    expect(searchRes.json().versions[0].versionNumber).toBe(15);

    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/admin/system-prompts/export',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(exportRes.statusCode).toBe(200);
    const bundle = exportRes.json();
    expect(bundle.versions).toHaveLength(25);
    expect(JSON.stringify(bundle)).not.toContain('admin@routepilot.de');
    expect(JSON.stringify(bundle)).not.toContain(adminId);

    // Invalid import rejected 422
    const badImportRes = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts/import',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        promptText: 'Kaputter Prompt ohne Platzhalter und ohne Schema',
        changeInstruction: 'Ungültiger Import',
      },
    });
    expect(badImportRes.statusCode).toBe(422);

    // Valid import appends v26
    const importedPrompt = `${DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE}\n# Importiert v26`;
    const goodImportRes = await app.inject({
      method: 'POST',
      url: '/api/admin/system-prompts/import',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        promptText: importedPrompt,
        changeInstruction: 'Sauberer JSON-Import',
        activateLatest: true,
      },
    });
    expect(goodImportRes.statusCode).toBe(201);
    expect(goodImportRes.json().activatedVersion.versionNumber).toBe(26);
    expect(goodImportRes.json().activatedVersion.isActive).toBe(true);

    await app.close();
  });
});
