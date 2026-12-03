import { randomBytes } from 'node:crypto';
import { getPool } from '../db.js';
import type {
  AdminAiDiagnosticDetailDto,
  AdminAiDiagnosticSummaryDto,
  AdminAiDiagnosticsListResponseDto,
  AiDiagnosticOutcome,
  AiDiagnosticStatus,
  AiPlanPhaseTimings,
  ReportAiDiagnosticPayload,
  ReportAiDiagnosticResponseDto,
} from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import { sendAdminAiDiagnosticEmail } from './mailer.js';

const MAX_PROMPT_EXCERPT_CHARS = 16_000;
const MAX_REASONING_EXCERPT_CHARS = 24_000;
const MAX_RESPONSE_EXCERPT_CHARS = 32_000;
const MAX_NOTE_CHARS = 1_500;
const REPORT_RATE_WINDOW_MS = 15 * 60 * 1000;
const REPORT_RATE_MAX = 10;

const reportRateWindows = new Map<string, number[]>();

export function resetDiagnosticRateLimitForTest(): void {
  reportRateWindows.clear();
}

function checkDiagnosticReportRateLimit(userId: string): void {
  const now = Date.now();
  const prev = (reportRateWindows.get(userId) ?? []).filter(
    (ts) => now - ts < REPORT_RATE_WINDOW_MS,
  );
  if (prev.length >= REPORT_RATE_MAX) {
    reportRateWindows.set(userId, prev);
    const err = new Error(
      'Zu viele Diagnoseberichte in kurzer Zeit. Bitte versuchen Sie es in einigen Minuten erneut.',
    ) as Error & { statusCode?: number };
    err.statusCode = 429;
    throw err;
  }
  prev.push(now);
  reportRateWindows.set(userId, prev);
}

export function generateDiagnosticReportCode(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const suffix = randomBytes(2).toString('hex').toUpperCase();
  return `AI-${y}${m}${d}-${suffix}`;
}

export function scrubDiagnosticText(
  raw: string | null | undefined,
  maxLen = 2_000,
): string | null {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (!text) return null;

  text = text.replace(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    '[EMAIL]',
  );
  text = text.replace(
    /(?<![A-Za-z0-9./:-])(?:\+49(?:[\s/-]*\(0\))?[\s/-]*|0049(?:[\s/-]*\(0\))?[\s/-]*|0)[1-9](?:[\s/)-]*[0-9]){5,15}(?![A-Za-z0-9./:-])/g,
    (match) => {
      const trimmed = match.trim();
      if (/^\d{2}[./-]\d{2}[./-]\d{2,4}$/.test(trimmed)) {
        return match;
      }
      return '[TELEFON]';
    },
  );

  if (text.length > maxLen) {
    return `${text.slice(0, Math.max(0, maxLen - 16))} ...[gekürzt]`;
  }
  return text;
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface DiagnosticPiiEntities {
  studentNames?: string[];
  studentStreets?: string[];
  studentEmails?: string[];
}

export function sanitizeUserDiagnosticText(
  raw: string | null | undefined,
  entities: DiagnosticPiiEntities | undefined,
  maxLen = 2_000,
): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let text = raw.trim();

  if (entities) {
    const tokens: Array<{ value: string; replacement: string }> = [];
    for (const email of entities.studentEmails ?? []) {
      const t = email.trim();
      if (t.length >= 4) tokens.push({ value: t, replacement: '[EMAIL]' });
    }
    for (const street of entities.studentStreets ?? []) {
      const t = street.trim();
      if (t.length >= 4) tokens.push({ value: t, replacement: '[ADRESSE]' });
    }
    for (const name of entities.studentNames ?? []) {
      const t = name.trim();
      if (t.length >= 3) tokens.push({ value: t, replacement: '[SCHUELER]' });
      for (const part of t.split(/\s+/)) {
        if (part.length >= 3) {
          tokens.push({ value: part, replacement: '[SCHUELER]' });
        }
      }
    }
    tokens.sort((a, b) => b.value.length - a.value.length);
    for (const tok of tokens) {
      const re = new RegExp(escapeRegExp(tok.value), 'gi');
      text = text.replace(re, tok.replacement);
    }
  }

  return scrubDiagnosticText(text, maxLen);
}

export interface RecordServerDiagnosticInput {
  planningLogId?: string | null;
  schoolId?: string | null;
  instructorId?: string | null;
  outcome: AiDiagnosticOutcome;
  model?: string | null;
  reasoningEffort?: string | null;
  temperature?: number | null;
  timeoutMs?: number | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  studentCount?: number;
  lessonsProposed?: number;
  routingSource?: string | null;
  failedPhase?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  durationMs?: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  reasoningChars?: number;
  finishReason?: string | null;
  attempts?: number;
  phaseTimings?: AiPlanPhaseTimings;
  clientContext?: Record<string, unknown>;
  validationErrors?: string[];
  reasoningExcerpt?: string | null;
  rawResponseExcerpt?: string | null;
  userPromptExcerpt?: string | null;
}

export async function recordServerAiDiagnostic(
  input: RecordServerDiagnosticInput,
): Promise<{ id: string; reportCode: string } | null> {
  const reportCode = generateDiagnosticReportCode();
  try {
    const res = await getPool().query<{ id: string; report_code: string }>(
      `INSERT INTO ai_diagnostic_reports (
         report_code, planning_log_id, school_id, instructor_id,
         source, status, outcome, user_reported,
         model, reasoning_effort, temperature, timeout_ms,
         period_start, period_end, student_count, lessons_proposed,
         routing_source, failed_phase, error_code, error_message,
         duration_ms, prompt_tokens, completion_tokens, reasoning_chars,
         finish_reason, attempts, phase_timings, client_context, validation_errors,
         reasoning_excerpt, raw_response_excerpt, user_prompt_excerpt
       ) VALUES (
         $1, $2, $3, $4,
         'server_auto', 'open', $5, FALSE,
         $6, $7, $8, $9,
         $10, $11, $12, $13,
         $14, $15, $16, $17,
         $18, $19, $20, $21,
         $22, $23, $24::jsonb, $25::jsonb, $26::jsonb,
         $27, $28, $29
       )
       RETURNING id, report_code`,
      [
        reportCode,
        input.planningLogId ?? null,
        input.schoolId ?? null,
        input.instructorId ?? null,
        input.outcome,
        input.model ?? null,
        input.reasoningEffort ?? null,
        input.temperature ?? null,
        input.timeoutMs ?? null,
        input.periodStart ?? null,
        input.periodEnd ?? null,
        Math.max(0, Math.round(input.studentCount ?? 0)),
        Math.max(0, Math.round(input.lessonsProposed ?? 0)),
        input.routingSource ?? null,
        input.failedPhase ?? null,
        input.errorCode ?? null,
        scrubDiagnosticText(input.errorMessage, 1_000),
        input.durationMs != null ? Math.max(0, Math.round(input.durationMs)) : null,
        input.promptTokens ?? null,
        input.completionTokens ?? null,
        Math.max(0, Math.round(input.reasoningChars ?? 0)),
        input.finishReason ?? null,
        Math.max(0, Math.round(input.attempts ?? 0)),
        JSON.stringify(input.phaseTimings ?? {}),
        JSON.stringify(input.clientContext ?? {}),
        JSON.stringify((input.validationErrors ?? []).slice(0, 40)),
        scrubDiagnosticText(input.reasoningExcerpt, MAX_REASONING_EXCERPT_CHARS),
        scrubDiagnosticText(input.rawResponseExcerpt, MAX_RESPONSE_EXCERPT_CHARS),
        scrubDiagnosticText(input.userPromptExcerpt, MAX_PROMPT_EXCERPT_CHARS),
      ],
    );
    const row = res.rows[0];
    return row ? { id: row.id, reportCode: row.report_code } : null;
  } catch {
    // Non-fatal so planning never fails due to diagnostic persistence
    return null;
  }
}

export interface JobDebugSnapshot {
  model?: string | null;
  reasoningEffort?: string | null;
  timeoutMs?: number | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  studentCount?: number;
  failedPhase?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  durationMs?: number | null;
  reasoningText?: string | null;
  reasoningChars?: number;
  phaseTimings?: AiPlanPhaseTimings;
  diagnosticReportId?: string | null;
  rawResponse?: string | null;
  userPrompt?: string | null;
  lessonsProposed?: number;
  routingSource?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  finishReason?: string | null;
  attempts?: number;
  validationErrors?: string[];
  outcome?: AiDiagnosticOutcome;
}

export async function submitUserAiDiagnosticReport(params: {
  schoolId: string | null;
  instructorId: string;
  reporterUserId: string;
  reporterRole: string;
  payload: ReportAiDiagnosticPayload;
  jobDebugSnapshot?: JobDebugSnapshot | null;
  schoolPiiEntities?: DiagnosticPiiEntities;
}): Promise<ReportAiDiagnosticResponseDto> {
  checkDiagnosticReportRateLimit(params.reporterUserId);

  const pool = getPool();
  const snap = params.jobDebugSnapshot ?? null;
  const cleanNote = sanitizeUserDiagnosticText(
    params.payload.userNote,
    params.schoolPiiEntities,
    MAX_NOTE_CHARS,
  );
  const cleanErrMsg = sanitizeUserDiagnosticText(
    params.payload.errorMessage ?? snap?.errorMessage,
    params.schoolPiiEntities,
    1_000,
  );
  const clientCtx = params.payload.clientContext ?? {};
  const targetDiagId =
    params.payload.diagnosticReportId || snap?.diagnosticReportId || null;

  interface SubmittedReportRow {
    id: string;
    report_code: string;
    outcome: AiDiagnosticOutcome;
    model: string | null;
    reasoning_effort: string | null;
    student_count: number;
    period_start: string | Date | null;
    period_end: string | Date | null;
    failed_phase: string | null;
    error_code: string | null;
    error_message: string | null;
    duration_ms: number | null;
    user_note: string | null;
  }

  let reportRow: SubmittedReportRow | null = null;

  if (targetDiagId) {
    const updated = await pool.query<SubmittedReportRow>(
      `UPDATE ai_diagnostic_reports
       SET user_reported = TRUE,
           user_reported_at = COALESCE(user_reported_at, NOW()),
           status = 'open',
           reported_by_user_id = $1,
           user_note = COALESCE($2, user_note),
           client_context = COALESCE(client_context, '{}'::jsonb) || $3::jsonb,
           updated_at = NOW()
       WHERE id = $4
         AND (school_id = $5 OR ($5::uuid IS NULL AND instructor_id = $6))
       RETURNING id, report_code, outcome, model, reasoning_effort, student_count,
                 period_start, period_end, failed_phase, error_code, error_message,
                 duration_ms, user_note`,
      [
        params.reporterUserId,
        cleanNote,
        JSON.stringify(clientCtx),
        targetDiagId,
        params.schoolId,
        params.instructorId,
      ],
    );
    if (updated.rows[0]) {
      reportRow = updated.rows[0];
    }
  }

  if (!reportRow) {
    const reportCode = generateDiagnosticReportCode();
    const outcome: AiDiagnosticOutcome =
      params.payload.outcome ?? snap?.outcome ?? 'client_error';
    const model = params.payload.model ?? snap?.model ?? null;
    const reasoningEffort =
      params.payload.reasoningEffort ?? snap?.reasoningEffort ?? null;
    const periodStart = params.payload.periodStart ?? snap?.periodStart ?? null;
    const periodEnd = params.payload.periodEnd ?? snap?.periodEnd ?? null;
    const studentCount = Math.max(
      0,
      Math.round(params.payload.studentCount ?? snap?.studentCount ?? 0),
    );
    const failedPhase = params.payload.failedPhase ?? snap?.failedPhase ?? null;
    const errorCode = params.payload.errorCode ?? snap?.errorCode ?? null;
    const durationMs =
      params.payload.durationMs ?? snap?.durationMs ?? null;

    const inserted = await pool.query<SubmittedReportRow>(
      `INSERT INTO ai_diagnostic_reports (
         report_code, school_id, instructor_id, reported_by_user_id,
         source, status, outcome, user_reported, user_reported_at, user_note,
         model, reasoning_effort, timeout_ms,
         period_start, period_end, student_count, lessons_proposed, routing_source,
         failed_phase, error_code, error_message, duration_ms,
         prompt_tokens, completion_tokens, reasoning_chars, finish_reason, attempts,
         phase_timings, client_context, validation_errors,
         reasoning_excerpt, raw_response_excerpt, user_prompt_excerpt
       ) VALUES (
         $1, $2, $3, $4,
         'user_report', 'open', $5, TRUE, NOW(), $6,
         $7, $8, $9,
         $10, $11, $12, $13, $14,
         $15, $16, $17, $18,
         $19, $20, $21, $22, $23,
         $24::jsonb, $25::jsonb, $26::jsonb,
         $27, $28, $29
       )
       RETURNING id, report_code, outcome, model, reasoning_effort, student_count,
                 period_start, period_end, failed_phase, error_code, error_message,
                 duration_ms, user_note`,
      [
        reportCode,
        params.schoolId,
        params.instructorId,
        params.reporterUserId,
        outcome,
        cleanNote,
        model,
        reasoningEffort,
        snap?.timeoutMs ?? null,
        periodStart,
        periodEnd,
        studentCount,
        Math.max(0, Math.round(snap?.lessonsProposed ?? 0)),
        snap?.routingSource ?? null,
        failedPhase,
        errorCode,
        cleanErrMsg,
        durationMs != null ? Math.max(0, Math.round(durationMs)) : null,
        snap?.promptTokens ?? null,
        snap?.completionTokens ?? null,
        Math.max(0, Math.round(snap?.reasoningChars ?? 0)),
        snap?.finishReason ?? null,
        Math.max(0, Math.round(snap?.attempts ?? 0)),
        JSON.stringify(snap?.phaseTimings ?? {}),
        JSON.stringify(clientCtx),
        JSON.stringify((snap?.validationErrors ?? []).slice(0, 40)),
        scrubDiagnosticText(snap?.reasoningText, MAX_REASONING_EXCERPT_CHARS),
        scrubDiagnosticText(snap?.rawResponse, MAX_RESPONSE_EXCERPT_CHARS),
        scrubDiagnosticText(snap?.userPrompt, MAX_PROMPT_EXCERPT_CHARS),
      ],
    );
    reportRow = inserted.rows[0];
  }

  let schoolName: string | null = null;
  if (params.schoolId) {
    const schRes = await pool
      .query<{ name: string }>('SELECT name FROM driving_schools WHERE id = $1', [
        params.schoolId,
      ])
      .catch(() => ({ rows: [] as Array<{ name: string }> }));
    schoolName = schRes.rows[0]?.name ?? null;
  }

  let adminRecipients: Array<{ email: string; fullName?: string }> = [];
  try {
    const adminsRes = await pool.query<{ email: string; full_name: string }>(
      `SELECT email, full_name
       FROM users
       WHERE role IN ('admin', 'platform_admin')
         AND is_active = TRUE
         AND email IS NOT NULL
         AND TRIM(email) <> ''
       ORDER BY created_at ASC`,
    );
    adminRecipients = adminsRes.rows.map((r) => ({
      email: r.email.trim(),
      fullName: r.full_name,
    }));
  } catch {
    adminRecipients = [];
  }

  if (adminRecipients.length === 0 && process.env.ADMIN_EMAIL?.trim()) {
    adminRecipients = [{ email: process.env.ADMIN_EMAIL.trim(), fullName: 'Admin' }];
  }

  const seenEmails = new Set<string>();
  const uniqueRecipients = adminRecipients.filter((rec) => {
    const key = rec.email.toLowerCase();
    if (seenEmails.has(key)) return false;
    seenEmails.add(key);
    return true;
  });

  let emailSent = false;
  let emailWarning: string | null = null;

  const toDateStr = (val: string | Date | null): string | null => {
    if (!val) return null;
    if (val instanceof Date) return val.toISOString().slice(0, 10);
    return String(val).slice(0, 10);
  };

  if (uniqueRecipients.length === 0) {
    emailWarning = 'Keine aktive Admin-E-Mail-Adresse hinterlegt.';
  } else {
    const errors: string[] = [];
    for (const rec of uniqueRecipients) {
      try {
        await sendAdminAiDiagnosticEmail({
          to: rec.email,
          adminName: rec.fullName,
          reportCode: reportRow.report_code,
          outcome: reportRow.outcome,
          schoolName,
          reporterRole: params.reporterRole,
          model: reportRow.model,
          reasoningEffort: reportRow.reasoning_effort,
          studentCount: reportRow.student_count,
          periodStart: toDateStr(reportRow.period_start),
          periodEnd: toDateStr(reportRow.period_end),
          failedPhase: reportRow.failed_phase,
          errorCode: reportRow.error_code,
          errorMessage: reportRow.error_message,
          durationMs: reportRow.duration_ms,
          userNote: reportRow.user_note,
        });
        emailSent = true;
      } catch (err) {
        errors.push(err instanceof Error ? err.message : 'SMTP-Versand fehlgeschlagen');
      }
    }
    if (!emailSent && errors.length > 0) {
      emailWarning = errors[0];
    } else if (errors.length > 0) {
      emailWarning = `Teilweise versendet (${errors[0]})`;
    }
  }

  await pool
    .query(
      `UPDATE ai_diagnostic_reports
       SET admin_email_sent = $1,
           admin_email_error = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [emailSent, emailWarning, reportRow.id],
    )
    .catch(() => undefined);

  await recordSecurityAuditEvent({
    eventType: 'AI_DIAGNOSTIC_REPORTED',
    userId: params.reporterUserId,
    details: {
      schoolId: params.schoolId,
      reportId: reportRow.id,
      reportCode: reportRow.report_code,
      outcome: reportRow.outcome,
      emailSent,
    },
  });

  return {
    reportId: reportRow.id,
    reportCode: reportRow.report_code,
    emailSent,
    emailWarning,
  };
}

interface RawDiagnosticRow {
  id: string;
  report_code: string;
  planning_log_id: string | null;
  school_id: string | null;
  school_name: string | null;
  instructor_id: string | null;
  reported_by_role: string | null;
  source: 'server_auto' | 'user_report';
  status: AiDiagnosticStatus;
  outcome: AiDiagnosticOutcome;
  user_reported: boolean;
  user_reported_at: Date | string | null;
  user_note: string | null;
  admin_note: string | null;
  model: string | null;
  reasoning_effort: string | null;
  temperature: string | number | null;
  timeout_ms: number | null;
  period_start: Date | string | null;
  period_end: Date | string | null;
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
  admin_email_sent: boolean;
  admin_email_error: string | null;
  resolved_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  phase_timings?: AiPlanPhaseTimings | null;
  client_context?: Record<string, unknown> | null;
  validation_errors?: string[] | null;
  reasoning_excerpt?: string | null;
  raw_response_excerpt?: string | null;
  user_prompt_excerpt?: string | null;
}

function isoOrNull(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

function dateOrNull(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

function mapDiagnosticSummary(row: RawDiagnosticRow): AdminAiDiagnosticSummaryDto {
  return {
    id: row.id,
    reportCode: row.report_code,
    planningLogId: row.planning_log_id,
    schoolId: row.school_id,
    schoolName: row.school_name ?? null,
    instructorId: row.instructor_id,
    reportedByRole: row.reported_by_role ?? null,
    source: row.source,
    status: row.status,
    outcome: row.outcome,
    userReported: Boolean(row.user_reported),
    userReportedAt: isoOrNull(row.user_reported_at),
    userNote: row.user_note,
    adminNote: row.admin_note,
    model: row.model,
    reasoningEffort: row.reasoning_effort,
    temperature: row.temperature != null ? Number(row.temperature) : null,
    timeoutMs: row.timeout_ms,
    periodStart: dateOrNull(row.period_start),
    periodEnd: dateOrNull(row.period_end),
    studentCount: Number(row.student_count ?? 0),
    lessonsProposed: Number(row.lessons_proposed ?? 0),
    routingSource: row.routing_source,
    failedPhase: row.failed_phase,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    durationMs: row.duration_ms != null ? Number(row.duration_ms) : null,
    promptTokens: row.prompt_tokens != null ? Number(row.prompt_tokens) : null,
    completionTokens: row.completion_tokens != null ? Number(row.completion_tokens) : null,
    reasoningChars: Number(row.reasoning_chars ?? 0),
    finishReason: row.finish_reason,
    attempts: Number(row.attempts ?? 0),
    adminEmailSent: Boolean(row.admin_email_sent),
    adminEmailError: row.admin_email_error,
    resolvedAt: isoOrNull(row.resolved_at),
    createdAt: isoOrNull(row.created_at) ?? new Date().toISOString(),
    updatedAt: isoOrNull(row.updated_at) ?? new Date().toISOString(),
  };
}

export async function listAdminAiDiagnostics(params?: {
  filter?: 'all' | 'reported' | 'open_reported' | 'issues';
  limit?: number;
}): Promise<AdminAiDiagnosticsListResponseDto> {
  const pool = getPool();
  const limit = Math.min(200, Math.max(1, Math.round(params?.limit ?? 50)));
  const filter = params?.filter ?? 'all';

  let whereClause = '';
  if (filter === 'open_reported') {
    whereClause = "WHERE r.user_reported = TRUE AND r.status <> 'resolved'";
  } else if (filter === 'reported') {
    whereClause = 'WHERE r.user_reported = TRUE';
  } else if (filter === 'issues') {
    whereClause = "WHERE r.outcome IN ('fallback', 'error', 'timeout', 'client_error')";
  }

  const [rowsRes, countsRes] = await Promise.all([
    pool.query<RawDiagnosticRow>(
      `SELECT
         r.id, r.report_code, r.planning_log_id, r.school_id,
         ds.name AS school_name,
         r.instructor_id,
         rep.role AS reported_by_role,
         r.source, r.status, r.outcome, r.user_reported, r.user_reported_at,
         r.user_note, r.admin_note, r.model, r.reasoning_effort, r.temperature,
         r.timeout_ms, r.period_start, r.period_end, r.student_count, r.lessons_proposed,
         r.routing_source, r.failed_phase, r.error_code, r.error_message, r.duration_ms,
         r.prompt_tokens, r.completion_tokens, r.reasoning_chars, r.finish_reason,
         r.attempts, r.admin_email_sent, r.admin_email_error, r.resolved_at,
         r.created_at, r.updated_at
       FROM ai_diagnostic_reports r
       LEFT JOIN driving_schools ds ON ds.id = r.school_id
       LEFT JOIN users rep ON rep.id = r.reported_by_user_id
       ${whereClause}
       ORDER BY r.user_reported DESC, r.created_at DESC
       LIMIT $1`,
      [limit],
    ),
    pool.query<{
      total: string;
      open_reported: string;
      unresolved_issues: string;
    }>(
      `SELECT
         COUNT(*)::text AS total,
         COUNT(*) FILTER (WHERE user_reported = TRUE AND status <> 'resolved')::text AS open_reported,
         COUNT(*) FILTER (
           WHERE status <> 'resolved'
             AND outcome IN ('fallback', 'error', 'timeout', 'client_error')
         )::text AS unresolved_issues
       FROM ai_diagnostic_reports`,
    ),
  ]);

  const countRow = countsRes.rows[0];
  return {
    reports: rowsRes.rows.map(mapDiagnosticSummary),
    counts: {
      total: Number(countRow?.total ?? '0'),
      openReported: Number(countRow?.open_reported ?? '0'),
      unresolvedIssues: Number(countRow?.unresolved_issues ?? '0'),
    },
  };
}

export async function getAdminAiDiagnosticDetail(
  id: string,
): Promise<AdminAiDiagnosticDetailDto | null> {
  const res = await getPool().query<RawDiagnosticRow>(
    `SELECT
       r.*,
       ds.name AS school_name,
       rep.role AS reported_by_role
     FROM ai_diagnostic_reports r
     LEFT JOIN driving_schools ds ON ds.id = r.school_id
     LEFT JOIN users rep ON rep.id = r.reported_by_user_id
     WHERE r.id = $1`,
    [id],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    ...mapDiagnosticSummary(row),
    phaseTimings: (row.phase_timings as AiPlanPhaseTimings | undefined) ?? {},
    clientContext: (row.client_context as Record<string, unknown> | undefined) ?? {},
    validationErrors: Array.isArray(row.validation_errors)
      ? row.validation_errors.map(String)
      : [],
    reasoningExcerpt: row.reasoning_excerpt ?? null,
    rawResponseExcerpt: row.raw_response_excerpt ?? null,
    userPromptExcerpt: row.user_prompt_excerpt ?? null,
  };
}

export async function updateAdminAiDiagnostic(
  id: string,
  input: {
    status?: AiDiagnosticStatus;
    adminNote?: string | null;
  },
  adminUserId: string,
): Promise<AdminAiDiagnosticDetailDto | null> {
  const pool = getPool();
  const hasStatus = input.status !== undefined;
  const hasNote = input.adminNote !== undefined;

  if (hasStatus) {
    const isResolved = input.status === 'resolved';
    await pool.query(
      `UPDATE ai_diagnostic_reports
       SET status = $1,
           admin_note = CASE WHEN $2::boolean THEN $3 ELSE admin_note END,
           resolved_by_user_id = CASE WHEN $4::boolean THEN $5::uuid ELSE NULL END,
           resolved_at = CASE WHEN $4::boolean THEN NOW() ELSE NULL END,
           updated_at = NOW()
       WHERE id = $6`,
      [
        input.status,
        hasNote,
        hasNote ? (input.adminNote ?? null) : null,
        isResolved,
        isResolved ? adminUserId : null,
        id,
      ],
    );
  } else if (hasNote) {
    await pool.query(
      `UPDATE ai_diagnostic_reports
       SET admin_note = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [input.adminNote ?? null, id],
    );
  }

  const detail = await getAdminAiDiagnosticDetail(id);
  if (detail) {
    await recordSecurityAuditEvent({
      eventType: 'AI_DIAGNOSTIC_UPDATED',
      userId: adminUserId,
      details: {
        reportId: id,
        reportCode: detail.reportCode,
        status: detail.status,
      },
    });
  }
  return detail;
}

export async function deleteAdminAiDiagnostic(id: string): Promise<boolean> {
  const res = await getPool().query(
    'DELETE FROM ai_diagnostic_reports WHERE id = $1 RETURNING id',
    [id],
  );
  return (res.rowCount ?? res.rows.length) > 0;
}

export async function cleanupOldAiDiagnosticReports(): Promise<number> {
  try {
    const res = await getPool().query(
      `DELETE FROM ai_diagnostic_reports
       WHERE (user_reported = FALSE AND created_at < NOW() - INTERVAL '30 days')
          OR (status = 'resolved' AND created_at < NOW() - INTERVAL '30 days')
          OR created_at < NOW() - INTERVAL '90 days'`,
    );
    return res.rowCount ?? 0;
  } catch {
    return 0;
  }
}
