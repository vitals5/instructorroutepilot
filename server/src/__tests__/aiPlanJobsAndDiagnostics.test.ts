import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-ai-jobs-diagnostics!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-ai-jobs-diagnostics!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';
process.env.SMTP_HOST = 'smtp.example.org';
process.env.SMTP_FROM_EMAIL = 'noreply@instructorroutepilot.vs-net.uk';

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

interface MockDiagnosticRow {
  id: string;
  report_code: string;
  planning_log_id: string | null;
  school_id: string | null;
  instructor_id: string | null;
  reported_by_user_id: string | null;
  source: 'server_auto' | 'user_report';
  status: 'open' | 'acknowledged' | 'resolved';
  outcome: 'success' | 'fallback' | 'error' | 'timeout' | 'cancelled' | 'client_error';
  user_reported: boolean;
  user_reported_at: Date | null;
  user_note: string | null;
  admin_note: string | null;
  resolved_by_user_id: string | null;
  resolved_at: Date | null;
  model: string | null;
  reasoning_effort: string | null;
  temperature: number | null;
  timeout_ms: number | null;
  period_start: string | null;
  period_end: string | null;
  student_count: number;
  lessons_proposed: number;
  routing_source: string | null;
  failed_phase: string | null;
  error_code: string | null;
  error_message: string | null;
  duration_ms: number | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  reasoning_chars: number;
  finish_reason: string | null;
  attempts: number;
  phase_timings: Record<string, unknown>;
  client_context: Record<string, unknown>;
  validation_errors: string[];
  reasoning_excerpt: string | null;
  raw_response_excerpt: string | null;
  user_prompt_excerpt: string | null;
  admin_email_sent: boolean;
  admin_email_error: string | null;
  created_at: Date;
  updated_at: Date;
}

const memDb = {
  users: new Map<string, MockUser>(),
  schools: new Map<string, { id: string; name: string }>(),
  settings: new Map<string, { value_text: string | null; value_encrypted: string | null }>(),
  planningLogs: new Map<string, { id: string; status: string; error_message: string | null }>(),
  diagnostics: new Map<string, MockDiagnosticRow>(),
  auditEvents: [] as Array<{ eventType: string; details: unknown }>,
};

function runMockSql(
  sqlRaw: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, email, role, full_name,') && sql.includes('FROM users WHERE id = $1')) {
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

  if (sql.includes("FROM users WHERE role IN ('admin', 'platform_admin')")) {
    const admins = Array.from(memDb.users.values())
      .filter((u) => u.role === 'admin' && u.is_active && u.email)
      .map((u) => ({ email: u.email, full_name: u.full_name }));
    return { rows: admins, rowCount: admins.length };
  }

  if (sql.startsWith("SELECT full_name, home_street, email FROM users WHERE role = 'student'")) {
    const scopeId = String(params[0]);
    const students = Array.from(memDb.users.values())
      .filter(
        (u) =>
          u.role === 'student' &&
          (u.school_id === scopeId || u.instructor_id === scopeId),
      )
      .map((u) => ({
        full_name: u.full_name,
        home_street: u.home_street ?? null,
        email: u.email,
      }));
    return { rows: students, rowCount: students.length };
  }

  if (sql.startsWith('SELECT name FROM driving_schools WHERE id = $1')) {
    const sch = memDb.schools.get(String(params[0]));
    return { rows: sch ? [{ name: sch.name }] : [], rowCount: sch ? 1 : 0 };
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

  if (sql.includes('FROM smtp_settings')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditEvents.push({
      eventType: String(params[0]),
      details: params[4],
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO ai_planning_logs')) {
    const id = randomUUID();
    const isExtended = params.length >= 19 || sql.includes('reasoning_tokens');
    memDb.planningLogs.set(id, {
      id,
      status: String(params[isExtended ? 17 : 8] ?? 'error'),
      error_message: params[isExtended ? 18 : 9]
        ? String(params[isExtended ? 18 : 9])
        : null,
    });
    return { rows: [{ id }], rowCount: 1 };
  }

  if (
    sql.startsWith('INSERT INTO ai_diagnostic_reports') &&
    sql.includes("'server_auto'")
  ) {
    const id = randomUUID();
    const now = new Date();
    const row: MockDiagnosticRow = {
      id,
      report_code: String(params[0]),
      planning_log_id: params[1] ? String(params[1]) : null,
      school_id: params[2] ? String(params[2]) : null,
      instructor_id: params[3] ? String(params[3]) : null,
      reported_by_user_id: null,
      source: 'server_auto',
      status: 'open',
      outcome: params[4] as MockDiagnosticRow['outcome'],
      user_reported: false,
      user_reported_at: null,
      user_note: null,
      admin_note: null,
      resolved_by_user_id: null,
      resolved_at: null,
      model: params[5] ? String(params[5]) : null,
      reasoning_effort: params[6] ? String(params[6]) : null,
      temperature: params[7] != null ? Number(params[7]) : null,
      timeout_ms: params[8] != null ? Number(params[8]) : null,
      period_start: params[9] ? String(params[9]) : null,
      period_end: params[10] ? String(params[10]) : null,
      student_count: Number(params[11] ?? 0),
      lessons_proposed: Number(params[12] ?? 0),
      routing_source: params[13] ? String(params[13]) : null,
      failed_phase: params[14] ? String(params[14]) : null,
      error_code: params[15] ? String(params[15]) : null,
      error_message: params[16] ? String(params[16]) : null,
      duration_ms: params[17] != null ? Number(params[17]) : null,
      prompt_tokens: params[18] != null ? Number(params[18]) : null,
      completion_tokens: params[19] != null ? Number(params[19]) : null,
      reasoning_chars: Number(params[20] ?? 0),
      finish_reason: params[21] ? String(params[21]) : null,
      attempts: Number(params[22] ?? 0),
      phase_timings: JSON.parse(String(params[23] ?? '{}')),
      client_context: JSON.parse(String(params[24] ?? '{}')),
      validation_errors: JSON.parse(String(params[25] ?? '[]')),
      reasoning_excerpt: params[26] ? String(params[26]) : null,
      raw_response_excerpt: params[27] ? String(params[27]) : null,
      user_prompt_excerpt: params[28] ? String(params[28]) : null,
      admin_email_sent: false,
      admin_email_error: null,
      created_at: now,
      updated_at: now,
    };
    memDb.diagnostics.set(id, row);
    return {
      rows: [{ id: row.id, report_code: row.report_code }],
      rowCount: 1,
    };
  }

  if (
    sql.startsWith('INSERT INTO ai_diagnostic_reports') &&
    sql.includes("'user_report'")
  ) {
    const id = randomUUID();
    const now = new Date();
    const row: MockDiagnosticRow = {
      id,
      report_code: String(params[0]),
      planning_log_id: null,
      school_id: params[1] ? String(params[1]) : null,
      instructor_id: params[2] ? String(params[2]) : null,
      reported_by_user_id: params[3] ? String(params[3]) : null,
      source: 'user_report',
      status: 'open',
      outcome: params[4] as MockDiagnosticRow['outcome'],
      user_reported: true,
      user_reported_at: now,
      user_note: params[5] ? String(params[5]) : null,
      admin_note: null,
      resolved_by_user_id: null,
      resolved_at: null,
      model: params[6] ? String(params[6]) : null,
      reasoning_effort: params[7] ? String(params[7]) : null,
      temperature: null,
      timeout_ms: params[8] != null ? Number(params[8]) : null,
      period_start: params[9] ? String(params[9]) : null,
      period_end: params[10] ? String(params[10]) : null,
      student_count: Number(params[11] ?? 0),
      lessons_proposed: Number(params[12] ?? 0),
      routing_source: params[13] ? String(params[13]) : null,
      failed_phase: params[14] ? String(params[14]) : null,
      error_code: params[15] ? String(params[15]) : null,
      error_message: params[16] ? String(params[16]) : null,
      duration_ms: params[17] != null ? Number(params[17]) : null,
      prompt_tokens: params[18] != null ? Number(params[18]) : null,
      completion_tokens: params[19] != null ? Number(params[19]) : null,
      reasoning_chars: Number(params[20] ?? 0),
      finish_reason: params[21] ? String(params[21]) : null,
      attempts: Number(params[22] ?? 0),
      phase_timings: JSON.parse(String(params[23] ?? '{}')),
      client_context: JSON.parse(String(params[24] ?? '{}')),
      validation_errors: JSON.parse(String(params[25] ?? '[]')),
      reasoning_excerpt: params[26] ? String(params[26]) : null,
      raw_response_excerpt: params[27] ? String(params[27]) : null,
      user_prompt_excerpt: params[28] ? String(params[28]) : null,
      admin_email_sent: false,
      admin_email_error: null,
      created_at: now,
      updated_at: now,
    };
    memDb.diagnostics.set(id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE ai_diagnostic_reports SET user_reported = TRUE')) {
    const id = String(params[3]);
    const schoolId = params[4] ? String(params[4]) : null;
    const instructorId = String(params[5]);
    const existing = memDb.diagnostics.get(id);
    if (
      !existing ||
      (schoolId ? existing.school_id !== schoolId : existing.instructor_id !== instructorId)
    ) {
      return { rows: [], rowCount: 0 };
    }
    existing.user_reported = true;
    existing.user_reported_at = existing.user_reported_at ?? new Date();
    existing.status = 'open';
    existing.reported_by_user_id = String(params[0]);
    if (params[1] != null) existing.user_note = String(params[1]);
    existing.client_context = {
      ...existing.client_context,
      ...JSON.parse(String(params[2] ?? '{}')),
    };
    existing.updated_at = new Date();
    return { rows: [{ ...existing }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE ai_diagnostic_reports SET admin_email_sent = $1')) {
    const id = String(params[2]);
    const existing = memDb.diagnostics.get(id);
    if (existing) {
      existing.admin_email_sent = Boolean(params[0]);
      existing.admin_email_error = params[1] ? String(params[1]) : null;
      existing.updated_at = new Date();
    }
    return { rows: [], rowCount: existing ? 1 : 0 };
  }

  if (sql.startsWith('SELECT COUNT(*)::text AS total,')) {
    const all = Array.from(memDb.diagnostics.values());
    const openReported = all.filter(
      (r) => r.user_reported && r.status !== 'resolved',
    ).length;
    const unresolvedIssues = all.filter(
      (r) =>
        r.status !== 'resolved' &&
        ['fallback', 'error', 'timeout', 'client_error'].includes(r.outcome),
    ).length;
    return {
      rows: [
        {
          total: String(all.length),
          open_reported: String(openReported),
          unresolved_issues: String(unresolvedIssues),
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.startsWith('SELECT r.id, r.report_code,') &&
    sql.includes('FROM ai_diagnostic_reports r')
  ) {
    let items = Array.from(memDb.diagnostics.values());
    if (sql.includes("r.user_reported = TRUE AND r.status <> 'resolved'")) {
      items = items.filter((r) => r.user_reported && r.status !== 'resolved');
    } else if (sql.includes('WHERE r.user_reported = TRUE')) {
      items = items.filter((r) => r.user_reported);
    } else if (sql.includes("r.outcome IN ('fallback', 'error', 'timeout', 'client_error')")) {
      items = items.filter((r) =>
        ['fallback', 'error', 'timeout', 'client_error'].includes(r.outcome),
      );
    }
    const enriched = items
      .sort(
        (a, b) =>
          Number(b.user_reported) - Number(a.user_reported) ||
          b.created_at.getTime() - a.created_at.getTime(),
      )
      .slice(0, Number(params[0] ?? 50))
      .map((r) => ({
        ...r,
        school_name: r.school_id ? memDb.schools.get(r.school_id)?.name ?? null : null,
        reported_by_role: r.reported_by_user_id
          ? memDb.users.get(r.reported_by_user_id)?.role ?? null
          : null,
      }));
    return { rows: enriched, rowCount: enriched.length };
  }

  if (sql.startsWith('SELECT r.*, ds.name AS school_name')) {
    const row = memDb.diagnostics.get(String(params[0]));
    if (!row) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          ...row,
          school_name: row.school_id ? memDb.schools.get(row.school_id)?.name ?? null : null,
          reported_by_role: row.reported_by_user_id
            ? memDb.users.get(row.reported_by_user_id)?.role ?? null
            : null,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE ai_diagnostic_reports SET status = $1')) {
    const id = String(params[5]);
    const row = memDb.diagnostics.get(id);
    if (!row) return { rows: [], rowCount: 0 };
    row.status = params[0] as MockDiagnosticRow['status'];
    if (params[1]) {
      row.admin_note = params[2] ? String(params[2]) : null;
    }
    if (params[3]) {
      row.resolved_by_user_id = params[4] ? String(params[4]) : null;
      row.resolved_at = new Date();
    } else {
      row.resolved_by_user_id = null;
      row.resolved_at = null;
    }
    row.updated_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM ai_diagnostic_reports WHERE id = $1')) {
    const id = String(params[0]);
    const existed = memDb.diagnostics.delete(id);
    return { rows: existed ? [{ id }] : [], rowCount: existed ? 1 : 0 };
  }

  if (sql.includes('FROM users GROUP BY role')) {
    return { rows: [{ role: 'admin', count: '1' }], rowCount: 1 };
  }
  if (sql.includes('FROM driving_schools')) {
    return { rows: [{ count: String(memDb.schools.size) }], rowCount: 1 };
  }
  if (sql.includes('FROM planned_rides')) {
    return { rows: [{ count: '0' }], rowCount: 1 };
  }
  if (sql.includes('FROM ai_planning_logs')) {
    return {
      rows: [
        {
          total_runs: String(memDb.planningLogs.size),
          success_runs: '0',
          fallback_runs: String(memDb.planningLogs.size),
          prompt_tokens: '0',
          completion_tokens: '0',
        },
      ],
      rowCount: 1,
    };
  }
  if (
    sql.includes('FROM ai_diagnostic_reports') &&
    sql.includes("WHERE user_reported = TRUE AND status <> 'resolved'")
  ) {
    const open = Array.from(memDb.diagnostics.values()).filter(
      (r) => r.user_reported && r.status !== 'resolved',
    ).length;
    return { rows: [{ count: String(open) }], rowCount: 1 };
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
  resetDiagnosticRateLimitForTest,
  sanitizeUserDiagnosticText,
} from '../services/aiDiagnostics.js';
import { clearAiPlanJobsForTest } from '../services/aiPlanJobs.js';
import { signJwt } from '../services/crypto.js';
import {
  type OutgoingEmailPayload,
  setMailSenderForTest,
} from '../services/mailer.js';
import {
  extractReasoningAndContentFromDelta,
  parseOpenRouterSseResponse,
} from '../services/openrouter.js';
import { encryptSecret } from '../services/crypto.js';
import type { WorkRulesDto } from '../types.js';

function getFutureDateRange(): { monday: string; wednesday: string } {
  const now = new Date();
  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7));
  const day = base.getUTCDay();
  const diffToMon = (1 - day + 7) % 7;
  base.setUTCDate(base.getUTCDate() + diffToMon);
  const mon = base.toISOString().slice(0, 10);
  const wedDate = new Date(base.getTime() + 2 * 86_400_000);
  const wed = wedDate.toISOString().slice(0, 10);
  return { monday: mon, wednesday: wed };
}

function makeSseStream(chunks: string[], delayMs = 0): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const ch of chunks) {
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        controller.enqueue(encoder.encode(ch));
      }
      controller.close();
    },
  });
}

describe('AI Plan Async Jobs, Streaming Reasoning & Admin Diagnostics', () => {
  const adminId = randomUUID();
  const schoolAId = randomUUID();
  const schoolBId = randomUUID();
  const instAId = randomUUID();
  const instBId = randomUUID();
  const studentAId = randomUUID();
  const vehicleAId = randomUUID();
  const branchAId = randomUUID();

  beforeEach(() => {
    memDb.users.clear();
    memDb.schools.clear();
    memDb.settings.clear();
    memDb.planningLogs.clear();
    memDb.diagnostics.clear();
    memDb.auditEvents = [];
    clearAiPlanJobsForTest();
    resetDiagnosticRateLimitForTest();
    setMailSenderForTest(null);

    memDb.schools.set(schoolAId, { id: schoolAId, name: 'Fahrschule Alpha' });
    memDb.schools.set(schoolBId, { id: schoolBId, name: 'Fahrschule Beta' });

    memDb.users.set(adminId, {
      id: adminId,
      email: 'admin@instructorroutepilot.de',
      role: 'admin',
      full_name: 'System-Admin',
      school_id: null,
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(instAId, {
      id: instAId,
      email: 'a@alpha.de',
      role: 'school_admin',
      full_name: 'Fahrlehrer Alpha',
      school_id: schoolAId,
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(instBId, {
      id: instBId,
      email: 'b@beta.de',
      role: 'school_admin',
      full_name: 'Fahrlehrer Beta',
      school_id: schoolBId,
      instructor_id: null,
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });
    memDb.users.set(studentAId, {
      id: studentAId,
      email: 'lukas.beispiel@example.com',
      role: 'student',
      full_name: 'Lukas Beispielschueler',
      school_id: schoolAId,
      instructor_id: instAId,
      home_street: 'Theresienplatz 10',
      license_class: 'B',
      is_active: true,
      email_verified: true,
      admin_approved: true,
    });

    memDb.settings.set('openrouter_api_key', {
      value_text: null,
      value_encrypted: encryptSecret('sk-or-v1-test-stream-key'),
    });
    memDb.settings.set('openrouter_model', {
      value_text: '~deepseek/deepseek-flash-latest',
      value_encrypted: null,
    });
    memDb.settings.set('openrouter_reasoning_effort', {
      value_text: 'high',
      value_encrypted: null,
    });

    mockedWorkspaceByInstructor = {
      [instAId]: {
        instructorProfile: {
          id: instAId,
          fullName: 'Fahrlehrer Alpha',
          email: 'a@alpha.de',
          homeStreet: 'Stadtgraben 1',
          homePostalCode: '94315',
          homeCity: 'Straubing',
          homeLat: 48.8812,
          homeLng: 12.5739,
          role: 'school_admin',
          schoolId: schoolAId,
          schoolName: 'Fahrschule Alpha',
        },
        branches: [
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
        ],
        vehicles: [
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
        ],
        workRules: {
          instructorId: instAId,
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
        } satisfies WorkRulesDto,
        blockedPeriods: [],
        favoriteStudentIds: [studentAId],
        students: [
          {
            id: studentAId,
            instructorId: instAId,
            fullName: 'Lukas Beispielschueler',
            email: 'lukas.beispiel@example.com',
            phone: '0171 9876543',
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
            desiredLessonsPerWeek: 1,
            lessonDurationMin: 45,
            studentStatus: 'active',
            isFavorite: true,
            notes: null,
            isActive: true,
            availabilities: [
              {
                id: randomUUID(),
                dayOfWeek: 1,
                specificDate: null,
                startTime: '08:00',
                endTime: '17:00',
                isExclusion: false,
              },
              {
                id: randomUUID(),
                dayOfWeek: 3,
                specificDate: null,
                startTime: '08:00',
                endTime: '17:00',
                isExclusion: false,
              },
            ],
            nextLessonVehicle: {
              vehicleId: vehicleAId,
              vehicleCode: 'V-A1',
              vehicleLabel: 'Golf 8',
              secondaryVehicleId: null,
              secondaryVehicleCode: null,
              secondaryVehicleLabel: null,
              transmission: 'manual',
            },
            requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
          },
        ],
        lessons: [],
      },
    };
  });

  afterEach(() => {
    clearAiPlanJobsForTest();
    setMailSenderForTest(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('extracts reasoning, inline <think> tags across chunks, SSE keepalives, and ride count', async () => {
    expect(
      extractReasoningAndContentFromDelta({
        reasoning: 'Step 1',
        reasoning_details: [{ text: 'Duplicate should be ignored' }],
        content: 'abc',
      }),
    ).toEqual({ reasoning: 'Step 1', content: 'abc' });

    expect(
      extractReasoningAndContentFromDelta({
        reasoning_details: [{ summary: 'Detailed step' }],
      }),
    ).toEqual({ reasoning: 'Detailed step', content: '' });

    let activityHits = 0;
    const stream = makeSseStream([
      ': OPENROUTER PROCESSING\n\n',
      'data: {"choices":[{"delta":{"reasoning":"Prüfe Verfügbarkeit S1. "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"<thi"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"nk>Bündele S1</th"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"ink>{\\"planned_rides\\":[{\\"student_id\\":\\"S1\\"}]}"}}]}\n\n',
      'data: {"usage":{"prompt_tokens":1200,"completion_tokens":340},"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ]);

    const parsed = await parseOpenRouterSseResponse(stream, {
      onActivity: () => {
        activityHits += 1;
      },
    });

    expect(activityHits).toBeGreaterThanOrEqual(4);
    expect(parsed.reasoningText).toBe('Prüfe Verfügbarkeit S1. Bündele S1');
    expect(parsed.reasoningChars).toBe(parsed.reasoningText.length);
    expect(parsed.content).toBe('{"planned_rides":[{"student_id":"S1"}]}');
    expect(parsed.detectedRidesCount).toBe(1);
    expect(parsed.promptTokens).toBe(1200);
    expect(parsed.completionTokens).toBe(340);
    expect(parsed.finishReason).toBe('stop');
  });

  it('runs async AI planning job with incremental reasoning polling, completes cleanly, and isolates other schools', async () => {
    const app = await createApp();
    const { monday, wednesday } = getFutureDateRange();
    const jwtA = signJwt({ sub: instAId, role: 'school_admin', instructorId: null });
    const jwtB = signJwt({ sub: instBId, role: 'school_admin', instructorId: null });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('openrouter.ai/api/v1/chat/completions')) {
          const sse = makeSseStream([
            'data: {"choices":[{"delta":{"reasoning":"Analysiere S1 bei F1. "}}]}\n\n',
            `data: {"choices":[{"delta":{"reasoning":"Plane ${monday} 09:00.","content":""}}]}\n\n`,
            `data: {"choices":[{"delta":{"content":${JSON.stringify(
              JSON.stringify({
                planned_rides: [
                  {
                    student_id: 'S1',
                    branch_id: 'F1',
                    date: monday,
                    start_time: '09:00',
                    end_time: '09:45',
                    category: 'regular',
                    vehicle_id: 'V1',
                    pickup_type: 'home',
                    dropoff_type: 'home',
                  },
                ],
                unscheduled_students: [],
                summary: 'Planung abgeschlossen.',
              }),
            )}}}]}\n\n`,
            'data: {"usage":{"prompt_tokens":900,"completion_tokens":210},"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
            'data: [DONE]\n\n',
          ]);
          return new Response(sse, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return new Response('Not found', { status: 404 });
      }),
    );

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan/jobs',
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {
        rangeStart: monday,
        rangeEnd: wednesday,
        selectedStudentIds: [studentAId],
      },
    });
    expect(startRes.statusCode).toBe(202);
    const { jobId, timeoutMs } = startRes.json();
    expect(timeoutMs).toBe(300_000);

    // Other school cannot inspect or cancel jobA
    const crossPoll = await app.inject({
      method: 'GET',
      url: `/api/instructor/ai/plan/jobs/${jobId}`,
      headers: { authorization: `Bearer ${jwtB}` },
    });
    expect(crossPoll.statusCode).toBe(404);

    let pollBody: Record<string, any> | null = null;
    for (let i = 0; i < 40; i += 1) {
      const pRes = await app.inject({
        method: 'GET',
        url: `/api/instructor/ai/plan/jobs/${jobId}?reasoningOffset=0`,
        headers: { authorization: `Bearer ${jwtA}` },
      });
      expect(pRes.statusCode).toBe(200);
      pollBody = pRes.json();
      if (pollBody?.status === 'completed') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    expect(pollBody?.error).toBeNull();
    expect(pollBody?.status).toBe('completed');
    expect(pollBody?.proposal?.usedFallback).toBe(false);
    expect(pollBody?.proposal?.lessons?.length).toBe(1);
    expect(pollBody?.proposal?.debugInfo?.reasoningText).toContain('Analysiere S1');
    expect(pollBody?.proposal?.debugInfo?.phaseTimings).toBeDefined();

    // Subsequent poll at current reasoningOffset returns empty reasoningDelta
    const secondPoll = await app.inject({
      method: 'GET',
      url: `/api/instructor/ai/plan/jobs/${jobId}?reasoningOffset=${pollBody?.reasoningOffset ?? 0}`,
      headers: { authorization: `Bearer ${jwtA}` },
    });
    expect(secondPoll.statusCode).toBe(200);
    expect(secondPoll.json().reasoningDelta).toBe('');

    await app.close();
  });

  it('cancels an active OpenRouter planning job cleanly without fallback', async () => {
    const app = await createApp();
    const { monday, wednesday } = getFutureDateRange();
    const jwtA = signJwt({ sub: instAId, role: 'school_admin', instructorId: null });

    let fetchAborted = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string | URL | Request, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            fetchAborted = true;
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }),
    );

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan/jobs',
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {
        rangeStart: monday,
        rangeEnd: wednesday,
        selectedStudentIds: [studentAId],
      },
    });
    expect(startRes.statusCode).toBe(202);
    const { jobId } = startRes.json();

    // Wait briefly until OpenRouter fetch is initiated
    await new Promise((r) => setTimeout(r, 30));

    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/instructor/ai/plan/jobs/${jobId}/cancel`,
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {},
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().status).toBe('cancelled');

    await new Promise((r) => setTimeout(r, 30));
    expect(fetchAborted).toBe(true);

    const pollAfterCancel = await app.inject({
      method: 'GET',
      url: `/api/instructor/ai/plan/jobs/${jobId}`,
      headers: { authorization: `Bearer ${jwtA}` },
    });
    expect(pollAfterCancel.statusCode).toBe(200);
    expect(pollAfterCancel.json().status).toBe('cancelled');
    expect(pollAfterCancel.json().proposal).toBeNull();

    await app.close();
  });

  it('auto-captures fallback diagnostics, scrubs PII on user report + sends admin email, and exposes admin CRUD', async () => {
    const app = await createApp();
    const { monday, wednesday } = getFutureDateRange();
    const jwtA = signJwt({ sub: instAId, role: 'school_admin', instructorId: null });
    const adminJwt = signJwt({ sub: adminId, role: 'admin', instructorId: null });

    const sentEmails: OutgoingEmailPayload[] = [];
    setMailSenderForTest((payload) => {
      sentEmails.push(payload);
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        if (String(url).includes('openrouter.ai')) {
          return new Response(
            JSON.stringify({ error: { message: 'Upstream timeout simulation' } }),
            { status: 504, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      }),
    );

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/plan/jobs',
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {
        rangeStart: monday,
        rangeEnd: wednesday,
        selectedStudentIds: [studentAId],
      },
    });
    expect(startRes.statusCode).toBe(202);
    const { jobId } = startRes.json();

    let pollBody: Record<string, any> | null = null;
    for (let i = 0; i < 40; i += 1) {
      const pRes = await app.inject({
        method: 'GET',
        url: `/api/instructor/ai/plan/jobs/${jobId}`,
        headers: { authorization: `Bearer ${jwtA}` },
      });
      pollBody = pRes.json();
      if (pollBody?.status === 'completed') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    expect(pollBody?.error).toBeNull();
    expect(pollBody?.status).toBe('completed');
    expect(pollBody?.proposal?.usedFallback).toBe(true);
    const diagId = pollBody?.proposal?.debugInfo?.diagnosticReportId;
    const diagCode = pollBody?.proposal?.debugInfo?.diagnosticReportCode;
    expect(diagId).toBeTruthy();
    expect(diagCode).toMatch(/^AI-\d{8}-[0-9A-F]{4}$/);

    // Verify PII scrubbing helper directly (preserves ISO/German dates while scrubbing phones/emails)
    expect(
      sanitizeUserDiagnosticText(
        'Lukas Beispielschueler Theresienplatz 10 test@foo.de 0171 5556677',
        {
          studentNames: ['Lukas Beispielschueler'],
          studentStreets: ['Theresienplatz 10'],
          studentEmails: ['lukas.beispiel@example.com'],
        },
      ),
    ).toBe('[SCHUELER] [ADRESSE] [EMAIL] [TELEFON]');
    expect(
      sanitizeUserDiagnosticText(
        'Plan 2026-12-07 bis 2026-12-12 vom 03.12.2026 (2026-12-09T19:33:08.763Z) Rückruf +49 89 1234567 oder 0049-171-9876543',
        {},
      ),
    ).toBe(
      'Plan 2026-12-07 bis 2026-12-12 vom 03.12.2026 (2026-12-09T19:33:08.763Z) Rückruf [TELEFON] oder [TELEFON]',
    );

    // User reports the fallback with PII in note
    const reportRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/diagnostics/report',
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {
        diagnosticReportId: diagId,
        jobId,
        userNote:
          'Lukas Beispielschueler hatte Zeit, Wohnt Theresienplatz 10, Rückruf 0171 9876543, lukas.beispiel@example.com',
        clientContext: {
          appVersion: '2.0.10',
          clientElapsedMs: 125_000,
        },
      },
    });
    expect(reportRes.statusCode).toBe(201);
    expect(reportRes.json().reportId).toBe(diagId);
    expect(reportRes.json().emailSent).toBe(true);

    // Admin received sanitized email without student PII
    expect(sentEmails.length).toBe(1);
    expect(sentEmails[0].kind).toBe('admin_ai_diagnostic');
    expect(sentEmails[0].to).toBe('admin@instructorroutepilot.de');
    expect(sentEmails[0].text).toContain(diagCode);
    expect(sentEmails[0].text).not.toContain('Beispielschueler');
    expect(sentEmails[0].text).not.toContain('Theresienplatz');
    expect(sentEmails[0].text).not.toContain('0171');
    expect(sentEmails[0].text).not.toContain('lukas.beispiel@example.com');

    // Client-only error report without server diagnosticId also works
    const clientOnlyRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/ai/diagnostics/report',
      headers: { authorization: `Bearer ${jwtA}` },
      payload: {
        outcome: 'client_error',
        errorCode: 'POLL_NETWORK_ERROR',
        errorMessage: 'Network lost',
        studentCount: 24,
        periodStart: monday,
        periodEnd: wednesday,
        clientContext: { appVersion: '2.0.10', httpStatus: 0 },
      },
    });
    expect(clientOnlyRes.statusCode).toBe(201);
    expect(sentEmails.length).toBe(2);

    // Instructor is blocked from Admin diagnostic endpoints
    const nonAdminRes = await app.inject({
      method: 'GET',
      url: '/api/admin/ai-diagnostics',
      headers: { authorization: `Bearer ${jwtA}` },
    });
    expect(nonAdminRes.statusCode).toBe(403);

    // Admin lists, inspects, resolves, checks stats badge, and deletes
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/admin/ai-diagnostics?filter=open_reported',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().counts.openReported).toBe(2);
    expect(listRes.json().reports.length).toBe(2);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/admin/ai-diagnostics/${diagId}`,
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().userNote).not.toContain('Beispielschueler');
    expect(detailRes.json().userPromptExcerpt).toContain('S1');
    expect(detailRes.json().userPromptExcerpt).not.toContain('Lukas Beispielschueler');

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/ai-diagnostics/${diagId}`,
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        status: 'resolved',
        adminNote: 'Timeout auf 300s erhöht',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().status).toBe('resolved');
    expect(patchRes.json().adminNote).toBe('Timeout auf 300s erhöht');

    const statsRes = await app.inject({
      method: 'GET',
      url: '/api/admin/stats',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(statsRes.statusCode).toBe(200);
    expect(statsRes.json().openAiDiagnosticReports).toBe(1);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/ai-diagnostics/${diagId}`,
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().ok).toBe(true);

    await app.close();
  });
});
