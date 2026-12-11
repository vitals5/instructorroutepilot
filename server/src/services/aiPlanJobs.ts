import { randomUUID } from 'node:crypto';
import { getPool } from '../db.js';
import type {
  AiPlanJobPhase,
  AiPlanJobPollResponseDto,
  AiPlanJobStartResponseDto,
  AiPlanJobStatus,
  AiPlanPhaseTimings,
  AiPlanProposal,
  AiPlanningOptions,
  ExternalStudentBusySlot,
  ExternalVehicleBusySlot,
  InstructorWorkspaceDto,
  UserRole,
} from '../types.js';
import {
  type JobDebugSnapshot,
  recordServerAiDiagnostic,
} from './aiDiagnostics.js';
import { resolveSchoolDarknessOptions } from './darkness.js';
import { resolveFahrlgComplianceConfig } from './fahrlgCompliance.js';
import { resolveSpecialRideChainConfig } from './specialRideChains.js';
import {
  MAX_AI_REPAIR_PASSES,
  OpenRouterError,
  generateAiSchedulePlan,
} from './openrouter.js';
import { ensureMissingCoordinatesForInstructor } from './routing.js';
import { doesScheduleTimeBlockApplyToInstructor } from './scheduleTimeBlocks.js';
import {
  type OpenRouterReasoningEffort,
  getAiRuntimeConfig,
} from './settings.js';
import { DEFAULT_AI_PLANNING_OPTIONS } from './trainingRules.js';
import {
  buildAiPlanJobPushPayload,
  dispatchPushToUserSubscriptions,
  getVapidConfig,
} from './webPush.js';
import {
  loadExternalBusySlots,
  loadInstructorLessons,
} from './workspace.js';

const JOB_RETENTION_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const MAX_REASONING_BUFFER_CHARS = 64_000;
const DB_STREAM_SYNC_INTERVAL_MS = 3_000;

interface InternalAiPlanJob {
  id: string;
  schoolId: string | null;
  instructorId: string;
  createdByUserId: string;
  createdByRole: UserRole;
  status: AiPlanJobStatus;
  phase: AiPlanJobPhase;
  phaseLabel: string;
  phaseDetail: string | null;
  attempt: number;
  maxRepairPasses: number;
  model: string | null;
  reasoningEffort: OpenRouterReasoningEffort | null;
  timeoutMs: number;
  rangeStart: string;
  rangeEnd: string;
  studentCount: number;
  geocodingProgress: { done: number; total: number } | null;
  detectedRidesCount: number;
  reasoningBuffer: string;
  reasoningChars: number;
  reasoningTruncated: boolean;
  startedAt: number;
  attemptStartedAt: number;
  finishedAt: number | null;
  phaseTimings: AiPlanPhaseTimings;
  proposal: AiPlanProposal | null;
  error: string | null;
  errorCode: string | null;
  diagnosticReportId: string | null;
  diagnosticReportCode: string | null;
  acknowledgedAt: number | null;
  lastDbSyncAt: number;
  abortController: AbortController;
}

interface StoredAiPlanJobRow {
  id: string;
  school_id: string | null;
  instructor_id: string;
  created_by_user_id: string;
  created_by_role: UserRole;
  status: AiPlanJobStatus;
  phase: AiPlanJobPhase;
  phase_label: string;
  phase_detail: string | null;
  attempt: number;
  model: string | null;
  reasoning_effort: string | null;
  timeout_ms: number;
  range_start: string | Date;
  range_end: string | Date;
  student_count: number;
  geocoding_progress: unknown;
  detected_rides_count: number;
  reasoning_buffer: string | null;
  reasoning_chars: number;
  reasoning_truncated: boolean;
  started_at: string | Date;
  attempt_started_at?: string | Date | null;
  finished_at: string | Date | null;
  phase_timings: unknown;
  proposal_json: unknown;
  error_message: string | null;
  error_code: string | null;
  diagnostic_report_id: string | null;
  diagnostic_report_code: string | null;
  acknowledged_at: string | Date | null;
}

const jobs = new Map<string, InternalAiPlanJob>();
const activeJobsByInstructor = new Map<string, string>();
let cleanupTimer: ReturnType<typeof setInterval> | null = null;

function parseJsonValue<T>(raw: unknown): T | null {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') {
    return raw as T;
  }
  return null;
}

function normalizeDateIsoValue(raw: string | Date | null | undefined): string {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.trim().slice(0, 10);
  if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  return '';
}

function toTimestampMs(raw: string | Date | null | undefined): number | null {
  if (!raw) return null;
  const ms = raw instanceof Date ? raw.getTime() : new Date(String(raw)).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function rowToInternalJob(row: StoredAiPlanJobRow): InternalAiPlanJob {
  const startedAt = toTimestampMs(row.started_at) ?? Date.now();
  const attemptStartedAt = toTimestampMs(row.attempt_started_at) ?? startedAt;
  const finishedAt = toTimestampMs(row.finished_at);
  const acknowledgedAt = toTimestampMs(row.acknowledged_at);
  return {
    id: String(row.id),
    schoolId: row.school_id ? String(row.school_id) : null,
    instructorId: String(row.instructor_id),
    createdByUserId: String(row.created_by_user_id),
    createdByRole: row.created_by_role,
    status: row.status,
    phase: row.phase,
    phaseLabel: String(row.phase_label ?? ''),
    phaseDetail: row.phase_detail ? String(row.phase_detail) : null,
    attempt: Number(row.attempt ?? 1),
    maxRepairPasses: MAX_AI_REPAIR_PASSES,
    model: row.model ? String(row.model) : null,
    reasoningEffort: (row.reasoning_effort as OpenRouterReasoningEffort | null) ?? null,
    timeoutMs: Number(row.timeout_ms ?? 300_000),
    rangeStart: normalizeDateIsoValue(row.range_start),
    rangeEnd: normalizeDateIsoValue(row.range_end),
    studentCount: Number(row.student_count ?? 0),
    geocodingProgress: parseJsonValue<{ done: number; total: number }>(row.geocoding_progress),
    detectedRidesCount: Number(row.detected_rides_count ?? 0),
    reasoningBuffer: String(row.reasoning_buffer ?? ''),
    reasoningChars: Number(row.reasoning_chars ?? 0),
    reasoningTruncated: Boolean(row.reasoning_truncated),
    startedAt,
    attemptStartedAt,
    finishedAt,
    phaseTimings: parseJsonValue<AiPlanPhaseTimings>(row.phase_timings) ?? {},
    proposal: parseJsonValue<AiPlanProposal>(row.proposal_json),
    error: row.error_message ? String(row.error_message) : null,
    errorCode: row.error_code ? String(row.error_code) : null,
    diagnosticReportId: row.diagnostic_report_id ? String(row.diagnostic_report_id) : null,
    diagnosticReportCode: row.diagnostic_report_code ? String(row.diagnostic_report_code) : null,
    acknowledgedAt,
    lastDbSyncAt: Date.now(),
    abortController: new AbortController(),
  };
}

async function persistJobUpsert(job: InternalAiPlanJob): Promise<void> {
  try {
    await getPool().query(
      `INSERT INTO ai_plan_jobs (
         id, school_id, instructor_id, created_by_user_id, created_by_role,
         status, phase, phase_label, phase_detail, attempt, model, reasoning_effort,
         timeout_ms, range_start, range_end, student_count, geocoding_progress,
         detected_rides_count, reasoning_buffer, reasoning_chars, reasoning_truncated,
         started_at, finished_at, phase_timings, proposal_json, error_message,
         error_code, diagnostic_report_id, diagnostic_report_code, acknowledged_at,
         attempt_started_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10, $11, $12,
         $13, $14::date, $15::date, $16, $17::jsonb,
         $18, $19, $20, $21,
         $22, $23, $24::jsonb, $25::jsonb, $26,
         $27, $28, $29, $30,
         $31, NOW()
       )
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         phase = EXCLUDED.phase,
         phase_label = EXCLUDED.phase_label,
         phase_detail = EXCLUDED.phase_detail,
         attempt = EXCLUDED.attempt,
         model = EXCLUDED.model,
         reasoning_effort = EXCLUDED.reasoning_effort,
         timeout_ms = EXCLUDED.timeout_ms,
         geocoding_progress = EXCLUDED.geocoding_progress,
         detected_rides_count = EXCLUDED.detected_rides_count,
         reasoning_buffer = EXCLUDED.reasoning_buffer,
         reasoning_chars = EXCLUDED.reasoning_chars,
         reasoning_truncated = EXCLUDED.reasoning_truncated,
         finished_at = EXCLUDED.finished_at,
         attempt_started_at = EXCLUDED.attempt_started_at,
         phase_timings = EXCLUDED.phase_timings,
         proposal_json = EXCLUDED.proposal_json,
         error_message = EXCLUDED.error_message,
         error_code = EXCLUDED.error_code,
         diagnostic_report_id = EXCLUDED.diagnostic_report_id,
         diagnostic_report_code = EXCLUDED.diagnostic_report_code,
         acknowledged_at = COALESCE(ai_plan_jobs.acknowledged_at, EXCLUDED.acknowledged_at),
         updated_at = NOW()`,
      [
        job.id,
        job.schoolId,
        job.instructorId,
        job.createdByUserId,
        job.createdByRole,
        job.status,
        job.phase,
        job.phaseLabel,
        job.phaseDetail,
        job.attempt,
        job.model,
        job.reasoningEffort,
        job.timeoutMs,
        job.rangeStart,
        job.rangeEnd,
        job.studentCount,
        job.geocodingProgress ? JSON.stringify(job.geocodingProgress) : null,
        job.detectedRidesCount,
        job.reasoningBuffer,
        job.reasoningChars,
        job.reasoningTruncated,
        new Date(job.startedAt),
        job.finishedAt ? new Date(job.finishedAt) : null,
        JSON.stringify(job.phaseTimings ?? {}),
        job.proposal ? JSON.stringify(job.proposal) : null,
        job.error,
        job.errorCode,
        job.diagnosticReportId,
        job.diagnosticReportCode,
        job.acknowledgedAt ? new Date(job.acknowledgedAt) : null,
        new Date(job.attemptStartedAt),
      ],
    );
    job.lastDbSyncAt = Date.now();
  } catch {
    // Best-effort persistence: test mocks or pre-036 schemas keep functioning via in-memory map
  }
}

function maybeSyncStreamProgressToDb(job: InternalAiPlanJob): void {
  const now = Date.now();
  if (now - job.lastDbSyncAt >= DB_STREAM_SYNC_INTERVAL_MS) {
    job.lastDbSyncAt = now;
    void persistJobUpsert(job);
  }
}

async function loadJobFromDbById(jobId: string): Promise<InternalAiPlanJob | null> {
  try {
    const res = await getPool().query<StoredAiPlanJobRow>(
      `SELECT id, school_id, instructor_id, created_by_user_id, created_by_role,
              status, phase, phase_label, phase_detail, attempt, model, reasoning_effort,
              timeout_ms, to_char(range_start, 'YYYY-MM-DD') AS range_start,
              to_char(range_end, 'YYYY-MM-DD') AS range_end, student_count,
              geocoding_progress, detected_rides_count, reasoning_buffer, reasoning_chars,
              reasoning_truncated, started_at, attempt_started_at, finished_at, phase_timings, proposal_json,
              error_message, error_code, diagnostic_report_id, diagnostic_report_code,
              acknowledged_at
         FROM ai_plan_jobs
        WHERE id = $1
        LIMIT 1`,
      [jobId],
    );
    const row = res.rows[0];
    return row ? rowToInternalJob(row) : null;
  } catch {
    return null;
  }
}

async function loadLatestUnacknowledgedJobFromDb(
  schoolId: string | null,
  instructorId: string,
): Promise<InternalAiPlanJob | null> {
  try {
    const res = await getPool().query<StoredAiPlanJobRow>(
      `SELECT id, school_id, instructor_id, created_by_user_id, created_by_role,
              status, phase, phase_label, phase_detail, attempt, model, reasoning_effort,
              timeout_ms, to_char(range_start, 'YYYY-MM-DD') AS range_start,
              to_char(range_end, 'YYYY-MM-DD') AS range_end, student_count,
              geocoding_progress, detected_rides_count, reasoning_buffer, reasoning_chars,
              reasoning_truncated, started_at, attempt_started_at, finished_at, phase_timings, proposal_json,
              error_message, error_code, diagnostic_report_id, diagnostic_report_code,
              acknowledged_at
         FROM ai_plan_jobs
        WHERE instructor_id = $1
          AND ($2::uuid IS NULL OR school_id = $2)
          AND acknowledged_at IS NULL
          AND status IN ('running', 'completed', 'failed')
          AND started_at >= NOW() - INTERVAL '24 hours'
        ORDER BY CASE WHEN status = 'running' THEN 0 ELSE 1 END, started_at DESC
        LIMIT 1`,
      [instructorId, schoolId],
    );
    const row = res.rows[0];
    return row ? rowToInternalJob(row) : null;
  } catch {
    return null;
  }
}

async function persistJobAcknowledge(
  jobId: string,
  schoolId: string | null,
  instructorId: string,
): Promise<void> {
  try {
    await getPool().query(
      `UPDATE ai_plan_jobs
          SET acknowledged_at = COALESCE(acknowledged_at, NOW()),
              updated_at = NOW()
        WHERE id = $1
          AND (school_id = $2 OR ($2::uuid IS NULL AND instructor_id = $3))`,
      [jobId, schoolId, instructorId],
    );
  } catch {
    // Ignore when DB mock or table is absent
  }
}

export async function markOrphanedRunningJobsInDb(): Promise<number> {
  try {
    const res = await getPool().query(
      `UPDATE ai_plan_jobs
          SET status = 'failed',
              phase = 'failed',
              phase_label = 'Server-Neustart während der Planung',
              error_code = 'SERVER_RESTARTED',
              error_message = 'Der Server wurde während der KI-Planung neu gestartet. Bitte Planung erneut starten.',
              finished_at = NOW(),
              updated_at = NOW()
        WHERE status = 'running'`,
    );
    return res.rowCount ?? 0;
  } catch {
    return 0;
  }
}

async function notifyAiPlanJobPush(job: InternalAiPlanJob): Promise<void> {
  if (job.status !== 'completed' && job.status !== 'failed') return;
  try {
    const vapid = getVapidConfig();
    if (!vapid.configured) return;
    const payload = buildAiPlanJobPushPayload({
      jobId: job.id,
      instructorId: job.instructorId,
      status: job.status,
      lessonsCount: job.proposal?.lessons.length ?? 0,
      usedFallback: Boolean(job.proposal?.usedFallback),
      rangeStart: job.rangeStart,
      rangeEnd: job.rangeEnd,
    });
    await dispatchPushToUserSubscriptions({
      userId: job.createdByUserId,
      payload,
    });
  } catch {
    // Never fail background planning if push delivery encounters an error
  }
}

export function clearAiPlanJobsForTest(): void {
  for (const job of jobs.values()) {
    if (job.status === 'running') {
      job.abortController.abort();
    }
  }
  jobs.clear();
  activeJobsByInstructor.clear();
}

function pruneExpiredJobs(): void {
  const cutoff = Date.now() - JOB_RETENTION_MS;
  for (const [id, job] of jobs.entries()) {
    if (job.status !== 'running' && (job.finishedAt ?? job.startedAt) < cutoff) {
      jobs.delete(id);
    }
  }
  void getPool()
    .query(
      `DELETE FROM ai_plan_jobs
        WHERE status <> 'running'
          AND COALESCE(finished_at, started_at) < NOW() - INTERVAL '24 hours'`,
    )
    .catch(() => undefined);
}

export function startAiPlanJobCleanup(): void {
  void markOrphanedRunningJobsInDb();
  if (cleanupTimer) return;
  cleanupTimer = setInterval(pruneExpiredJobs, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref?.();
}

export function stopAiPlanJobCleanup(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}

function resolveDefaultTimeoutMs(
  reasoningEffort: OpenRouterReasoningEffort,
  timeoutSeconds?: number,
): number {
  if (typeof timeoutSeconds === 'number' && Number.isFinite(timeoutSeconds)) {
    return Math.min(900, Math.max(60, Math.round(timeoutSeconds))) * 1000;
  }
  if (reasoningEffort === 'high' || reasoningEffort === 'xhigh') return 300_000;
  if (reasoningEffort === 'medium') return 180_000;
  return 120_000;
}

function belongsToCallerScope(
  job: InternalAiPlanJob,
  schoolId: string | null,
  instructorId: string,
): boolean {
  if (schoolId) {
    return job.schoolId === schoolId;
  }
  return job.instructorId === instructorId;
}

export async function startAiPlanJob(params: {
  schoolId: string | null;
  instructorId: string;
  createdByUserId: string;
  createdByRole: UserRole;
  rangeStart: string;
  rangeEnd: string;
  workspace: InstructorWorkspaceDto;
  selectedStudentIds: string[];
  customInstruction?: string;
  planningOptions?: AiPlanningOptions;
}): Promise<AiPlanJobStartResponseDto> {
  pruneExpiredJobs();

  const existingId = activeJobsByInstructor.get(params.instructorId);
  if (existingId) {
    const existing = jobs.get(existingId);
    if (existing && existing.status === 'running') {
      existing.abortController.abort();
      existing.status = 'cancelled';
      existing.phase = 'cancelled';
      existing.phaseLabel = 'Durch neue Planung abgelöst';
      existing.finishedAt = Date.now();
      existing.acknowledgedAt = existing.finishedAt;
      void persistJobUpsert(existing);
    }
    activeJobsByInstructor.delete(params.instructorId);
  }

  const runtime = await getAiRuntimeConfig().catch(() => null);
  const initialModel = runtime?.model ?? null;
  const initialEffort = runtime?.reasoningEffort ?? 'default';
  const initialTimeoutMs = resolveDefaultTimeoutMs(
    initialEffort,
    runtime?.timeoutSeconds,
  );

  const jobId = randomUUID();
  const now = Date.now();
  const job: InternalAiPlanJob = {
    id: jobId,
    schoolId: params.schoolId,
    instructorId: params.instructorId,
    createdByUserId: params.createdByUserId,
    createdByRole: params.createdByRole,
    status: 'running',
    phase: 'queued',
    phaseLabel: 'KI-Planung wird vorbereitet',
    phaseDetail: `${params.selectedStudentIds.length} Schüler ausgewählt`,
    attempt: 1,
    maxRepairPasses: MAX_AI_REPAIR_PASSES,
    model: initialModel,
    reasoningEffort: initialEffort,
    timeoutMs: initialTimeoutMs,
    rangeStart: params.rangeStart,
    rangeEnd: params.rangeEnd,
    studentCount: params.selectedStudentIds.length,
    geocodingProgress: null,
    detectedRidesCount: 0,
    reasoningBuffer: '',
    reasoningChars: 0,
    reasoningTruncated: false,
    startedAt: now,
    attemptStartedAt: now,
    finishedAt: null,
    phaseTimings: {},
    proposal: null,
    error: null,
    errorCode: null,
    diagnosticReportId: null,
    diagnosticReportCode: null,
    acknowledgedAt: null,
    lastDbSyncAt: 0,
    abortController: new AbortController(),
  };

  jobs.set(jobId, job);
  activeJobsByInstructor.set(params.instructorId, jobId);

  const planningOptions = params.planningOptions ?? DEFAULT_AI_PLANNING_OPTIONS;

  if (params.selectedStudentIds.length === 0) {
    const emptyProposal: AiPlanProposal = {
      summary:
        'Für diesen Fahrlehrer sind noch keine Favoriten markiert. Bitte markieren Sie Favoriten in der Schülerliste oder wählen Sie mindestens einen Fahrschüler manuell aus.',
      lessons: [],
      unscheduled: [],
      validationIssues: [],
      usedModel: 'local-heuristic',
      usedFallback: false,
      anonymizedPreview: {
        systemPrompt: '',
        userPrompt: '',
        studentMappings: [],
        branchMappings: [],
        vehicleMappings: [],
      },
      planningOptions,
      routingSource: 'heuristic',
    };
    job.status = 'completed';
    job.phase = 'completed';
    job.phaseLabel = 'Keine Schüler ausgewählt';
    job.phaseDetail = null;
    job.proposal = emptyProposal;
    job.finishedAt = Date.now();
    activeJobsByInstructor.delete(params.instructorId);
    await persistJobUpsert(job);

    return {
      jobId: job.id,
      status: job.status,
      phase: job.phase,
      phaseLabel: job.phaseLabel,
      studentCount: job.studentCount,
      timeoutMs: job.timeoutMs,
      startedAt: new Date(job.startedAt).toISOString(),
    };
  }

  await persistJobUpsert(job);

  void runAiPlanJobAsync(job, {
    schoolId: params.schoolId,
    instructorId: params.instructorId,
    rangeStart: params.rangeStart,
    rangeEnd: params.rangeEnd,
    workspace: params.workspace,
    selectedStudentIds: params.selectedStudentIds,
    customInstruction: params.customInstruction,
    planningOptions,
  });

  return {
    jobId: job.id,
    status: job.status,
    phase: job.phase,
    phaseLabel: job.phaseLabel,
    studentCount: job.studentCount,
    timeoutMs: job.timeoutMs,
    startedAt: new Date(job.startedAt).toISOString(),
  };
}

async function runAiPlanJobAsync(
  job: InternalAiPlanJob,
  params: {
    schoolId: string | null;
    instructorId: string;
    rangeStart: string;
    rangeEnd: string;
    workspace: InstructorWorkspaceDto;
    selectedStudentIds: string[];
    customInstruction?: string;
    planningOptions: AiPlanningOptions;
  },
): Promise<void> {
  const signal = job.abortController.signal;
  const ws = params.workspace;

  try {
    job.phase = 'geocoding';
    job.phaseLabel = 'Fehlende GPS-Koordinaten werden ergänzt';
    const geoStart = Date.now();
    const geoRes = await ensureMissingCoordinatesForInstructor({
      instructorId: params.instructorId,
      schoolId: params.schoolId,
      branches: ws.branches,
      students: ws.students,
      specialLocations: ws.specialLocations,
      instructorProfile: ws.instructorProfile,
      geocodingMode: ws.workRules.routingSettings.geocodingMode,
      maxItems: 15,
      abortSignal: signal,
      onProgress: (done, total) => {
        job.geocodingProgress = { done, total };
        job.phaseDetail = `${done}/${total} Adressen`;
      },
    });
    const geocodingMs = Date.now() - geoStart;
    job.phaseTimings.geocodingMs = geocodingMs;

    if (signal.aborted) {
      throw new OpenRouterError(
        'KI-Planung wurde vom Benutzer abgebrochen.',
        499,
        'CANCELLED',
      );
    }

    if (geoRes.updatedBranches > 0 || geoRes.updatedStudents > 0) {
      ws.lessons = await loadInstructorLessons(
        params.instructorId,
        ws.vehicles,
        undefined,
        params.schoolId,
      );
    }

    if (signal.aborted) {
      throw new OpenRouterError(
        'KI-Planung wurde vom Benutzer abgebrochen.',
        499,
        'CANCELLED',
      );
    }

    let externalVehicleBusySlots: ExternalVehicleBusySlot[] = [];
    let externalStudentBusySlots: ExternalStudentBusySlot[] = [];
    if (params.schoolId) {
      const busy = await loadExternalBusySlots({
        schoolId: params.schoolId,
        targetInstructorId: params.instructorId,
        rangeStart: params.rangeStart,
        rangeEnd: params.rangeEnd,
        branches: ws.branches,
        students: ws.students,
        workRules: ws.workRules,
        vehicles: ws.vehicles,
        specialLocations: ws.specialLocations,
      });
      externalVehicleBusySlots = busy.externalVehicleBusySlots;
      externalStudentBusySlots = busy.externalStudentBusySlots;
    }

    const proposal = await generateAiSchedulePlan({
      instructorId: params.instructorId,
      schoolId: params.schoolId,
      triggeredByUserId: job.createdByUserId,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      instructorProfile: ws.instructorProfile,
      branches: ws.branches,
      specialLocations: ws.specialLocations,
      vehicles: ws.vehicles,
      students: ws.students,
      selectedStudentIds: params.selectedStudentIds,
      workRules: ws.workRules,
      blockedPeriods: ws.blockedPeriods,
      scheduleTimeBlocks: (ws.scheduleTimeBlocks ?? []).filter(
        (b) =>
          b.blockDate >= params.rangeStart &&
          b.blockDate <= params.rangeEnd &&
          doesScheduleTimeBlockApplyToInstructor(b, params.instructorId),
      ),
      vehicleAvailabilityRules: ws.vehicleAvailabilityRules,
      rideBuddies: ws.rideBuddies ?? [],
      existingLessons: ws.lessons,
      externalVehicleBusySlots,
      externalStudentBusySlots,
      customInstruction: params.customInstruction,
      planningOptions: params.planningOptions,
      fahrlgConfig: resolveFahrlgComplianceConfig(ws.school),
      specialRideChainConfig: resolveSpecialRideChainConfig(ws.school, params.planningOptions),
      darknessOptions: resolveSchoolDarknessOptions(ws.school),
      trafficProfile: ws.trafficProfile ?? null,
      schoolHolidays: ws.schoolHolidays ?? [],
      abortSignal: signal,
      preTimings: { geocodingMs },
      onModelResolved: (info) => {
        job.model = info.model;
        job.reasoningEffort = info.reasoningEffort;
        job.timeoutMs = info.timeoutMs;
        void persistJobUpsert(job);
      },
      onPhase: (phase, label, detail, meta) => {
        if (signal.aborted) return;
        job.phase = phase;
        job.phaseLabel = label;
        job.phaseDetail = detail ?? null;
        if (typeof meta?.attempt === 'number' && meta.attempt >= 1) {
          job.attempt = meta.attempt;
        } else if (phase === 'ai_repairing') {
          job.attempt = Math.max(2, job.attempt + 1);
        }
        if (typeof meta?.maxRepairPasses === 'number' && meta.maxRepairPasses >= 0) {
          job.maxRepairPasses = meta.maxRepairPasses;
        }
        if (meta?.resetAttemptTimer) {
          job.attemptStartedAt = Date.now();
          job.detectedRidesCount = 0;
        }
        void persistJobUpsert(job);
      },
      onReasoningDelta: (delta) => {
        if (!delta || signal.aborted) return;
        job.reasoningChars += delta.length;
        if (job.reasoningBuffer.length < MAX_REASONING_BUFFER_CHARS) {
          const remaining = MAX_REASONING_BUFFER_CHARS - job.reasoningBuffer.length;
          job.reasoningBuffer += delta.slice(0, remaining);
          if (delta.length > remaining) {
            job.reasoningTruncated = true;
          }
        } else {
          job.reasoningTruncated = true;
        }
        maybeSyncStreamProgressToDb(job);
      },
      onContentProgress: (detectedCount) => {
        if (signal.aborted) return;
        job.detectedRidesCount = detectedCount;
        if (detectedCount > 0) {
          job.phaseDetail = `${detectedCount} Fahrstunden entworfen`;
        }
        maybeSyncStreamProgressToDb(job);
      },
    });

    if (signal.aborted) {
      throw new OpenRouterError(
        'KI-Planung wurde vom Benutzer abgebrochen.',
        499,
        'CANCELLED',
      );
    }

    job.status = 'completed';
    job.phase = proposal.usedFallback ? 'fallback' : 'completed';
    job.phaseLabel = proposal.usedFallback
      ? 'Planung mit lokalem Optimierungs-Fallback erstellt'
      : `KI-Plan erstellt (${proposal.lessons.length} Fahrstunden)`;
    job.phaseDetail = proposal.debugInfo?.fallbackReason ?? null;
    job.proposal = proposal;
    job.phaseTimings = proposal.debugInfo?.phaseTimings ?? job.phaseTimings;
    job.diagnosticReportId = proposal.debugInfo?.diagnosticReportId ?? null;
    job.diagnosticReportCode = proposal.debugInfo?.diagnosticReportCode ?? null;
    job.errorCode = proposal.debugInfo?.errorCode ?? null;
    job.finishedAt = Date.now();
    await persistJobUpsert(job);
    void notifyAiPlanJobPush(job);
  } catch (err) {
    if (
      signal.aborted ||
      (err instanceof OpenRouterError && err.errorCode === 'CANCELLED')
    ) {
      job.status = 'cancelled';
      job.phase = 'cancelled';
      job.phaseLabel = 'KI-Planung abgebrochen';
      job.phaseDetail = null;
      job.errorCode = 'CANCELLED';
      job.error = 'KI-Planung wurde abgebrochen.';
      job.finishedAt = Date.now();
      job.acknowledgedAt = job.acknowledgedAt ?? job.finishedAt;
      await persistJobUpsert(job);
      return;
    }

    const failedPhase = job.phase;
    const finishedAt = Date.now();
    const durationMs = finishedAt - job.startedAt;
    job.phaseTimings.totalMs = durationMs;
    const errCode =
      err instanceof OpenRouterError && err.errorCode
        ? err.errorCode
        : 'AI_JOB_ERROR';
    const errMsg =
      err instanceof Error ? err.message : 'Unbekannter Fehler in der KI-Planung.';

    const diagSaved = await recordServerAiDiagnostic({
      schoolId: job.schoolId,
      instructorId: job.instructorId,
      outcome:
        errCode === 'OPENROUTER_TIMEOUT' || errCode === 'OPENROUTER_STALL_TIMEOUT'
          ? 'timeout'
          : 'error',
      model: job.model,
      reasoningEffort: job.reasoningEffort,
      timeoutMs: job.timeoutMs,
      periodStart: job.rangeStart,
      periodEnd: job.rangeEnd,
      studentCount: job.studentCount,
      failedPhase,
      errorCode: errCode,
      errorMessage: errMsg,
      durationMs,
      reasoningChars: job.reasoningChars,
      attempts: job.attempt,
      phaseTimings: job.phaseTimings,
      reasoningExcerpt: job.reasoningBuffer || undefined,
    });

    job.status = 'failed';
    job.phase = 'failed';
    job.phaseLabel = 'KI-Planung fehlgeschlagen';
    job.phaseDetail = null;
    job.errorCode = errCode;
    job.error = errMsg;
    job.diagnosticReportId = diagSaved?.id ?? null;
    job.diagnosticReportCode = diagSaved?.reportCode ?? null;
    job.finishedAt = finishedAt;
    await persistJobUpsert(job);
    void notifyAiPlanJobPush(job);
  } finally {
    if (activeJobsByInstructor.get(params.instructorId) === job.id) {
      activeJobsByInstructor.delete(params.instructorId);
    }
  }
}

function toPollResponseDto(
  job: InternalAiPlanJob,
  reasoningOffset = 0,
): AiPlanJobPollResponseDto {
  const safeOffset = Math.max(
    0,
    Math.min(Math.floor(reasoningOffset), job.reasoningBuffer.length),
  );
  const reasoningDelta = job.reasoningBuffer.slice(safeOffset);
  const nextOffset = job.reasoningBuffer.length;
  const now = job.finishedAt ?? Date.now();

  return {
    jobId: job.id,
    status: job.status,
    phase: job.phase,
    phaseLabel: job.phaseLabel,
    phaseDetail: job.phaseDetail,
    attempt: job.attempt,
    maxRepairPasses: job.maxRepairPasses,
    model: job.model,
    reasoningEffort: job.reasoningEffort,
    timeoutMs: job.timeoutMs,
    studentCount: job.studentCount,
    geocodingProgress: job.geocodingProgress,
    detectedRidesCount: job.detectedRidesCount,
    reasoningChars: job.reasoningChars,
    reasoningDelta,
    reasoningOffset: nextOffset,
    reasoningTruncated: job.reasoningTruncated,
    elapsedMs: Math.max(0, now - job.startedAt),
    attemptElapsedMs: Math.max(0, now - job.attemptStartedAt),
    attemptStartedAt: new Date(job.attemptStartedAt).toISOString(),
    phaseTimings: { ...job.phaseTimings },
    proposal: job.status === 'completed' ? job.proposal : null,
    error: job.error,
    errorCode: job.errorCode,
    diagnosticReportId: job.diagnosticReportId,
    diagnosticReportCode: job.diagnosticReportCode,
    rangeStart: job.rangeStart,
    rangeEnd: job.rangeEnd,
    startedAt: new Date(job.startedAt).toISOString(),
    finishedAt: job.finishedAt ? new Date(job.finishedAt).toISOString() : null,
    acknowledgedAt: job.acknowledgedAt ? new Date(job.acknowledgedAt).toISOString() : null,
  };
}

export async function pollAiPlanJob(
  jobId: string,
  schoolId: string | null,
  instructorId: string,
  reasoningOffset = 0,
): Promise<AiPlanJobPollResponseDto | null> {
  let job = jobs.get(jobId) ?? null;
  if (!job) {
    job = await loadJobFromDbById(jobId);
  }
  if (!job || !belongsToCallerScope(job, schoolId, instructorId)) {
    return null;
  }
  return toPollResponseDto(job, reasoningOffset);
}

export async function getLatestAiPlanJob(params: {
  schoolId: string | null;
  instructorId: string;
  reasoningOffset?: number;
}): Promise<AiPlanJobPollResponseDto | null> {
  const { schoolId, instructorId, reasoningOffset = 0 } = params;
  const cutoff = Date.now() - JOB_RETENTION_MS;

  let ramMatch: InternalAiPlanJob | null = null;
  for (const job of jobs.values()) {
    if (!belongsToCallerScope(job, schoolId, instructorId)) continue;
    if (job.instructorId !== instructorId) continue;
    if (job.acknowledgedAt !== null) continue;
    if (job.status === 'cancelled') continue;
    if ((job.finishedAt ?? job.startedAt) < cutoff) continue;
    if (
      !ramMatch ||
      (job.status === 'running' && ramMatch.status !== 'running') ||
      (job.status === ramMatch.status && job.startedAt > ramMatch.startedAt)
    ) {
      ramMatch = job;
    }
  }

  if (ramMatch && ramMatch.status === 'running') {
    return toPollResponseDto(ramMatch, reasoningOffset);
  }

  const dbMatch = await loadLatestUnacknowledgedJobFromDb(schoolId, instructorId);
  let chosen = ramMatch;
  if (dbMatch && belongsToCallerScope(dbMatch, schoolId, instructorId)) {
    if (
      !chosen ||
      (dbMatch.status === 'running' && chosen.status !== 'running') ||
      (dbMatch.status === chosen.status && dbMatch.startedAt > chosen.startedAt) ||
      (dbMatch.id === chosen.id && !chosen.proposal && Boolean(dbMatch.proposal))
    ) {
      chosen = dbMatch;
    }
  }

  return chosen ? toPollResponseDto(chosen, reasoningOffset) : null;
}

export async function acknowledgeAiPlanJob(
  jobId: string,
  schoolId: string | null,
  instructorId: string,
): Promise<{ ok: boolean }> {
  const job = jobs.get(jobId);
  if (job && belongsToCallerScope(job, schoolId, instructorId)) {
    job.acknowledgedAt = job.acknowledgedAt ?? Date.now();
  }
  await persistJobAcknowledge(jobId, schoolId, instructorId);
  return { ok: true };
}

export async function cancelAiPlanJob(
  jobId: string,
  schoolId: string | null,
  instructorId: string,
): Promise<{ ok: boolean; status: AiPlanJobStatus } | null> {
  let job = jobs.get(jobId) ?? null;
  if (!job) {
    job = await loadJobFromDbById(jobId);
  }
  if (!job || !belongsToCallerScope(job, schoolId, instructorId)) {
    return null;
  }
  if (job.status === 'running') {
    job.abortController.abort();
    job.status = 'cancelled';
    job.phase = 'cancelled';
    job.phaseLabel = 'KI-Planung abgebrochen';
    job.finishedAt = Date.now();
    job.acknowledgedAt = job.acknowledgedAt ?? job.finishedAt;
    if (activeJobsByInstructor.get(job.instructorId) === job.id) {
      activeJobsByInstructor.delete(job.instructorId);
    }
    await persistJobUpsert(job);
  } else {
    job.acknowledgedAt = job.acknowledgedAt ?? Date.now();
    await persistJobAcknowledge(job.id, schoolId, instructorId);
  }
  return { ok: true, status: job.status };
}

export async function getAiPlanJobDebugSnapshot(
  jobId: string,
  schoolId: string | null,
  instructorId: string,
): Promise<JobDebugSnapshot | null> {
  let job = jobs.get(jobId) ?? null;
  if (!job) {
    job = await loadJobFromDbById(jobId);
  }
  if (!job || !belongsToCallerScope(job, schoolId, instructorId)) {
    return null;
  }
  const dbg = job.proposal?.debugInfo;
  return {
    model: job.model,
    reasoningEffort: job.reasoningEffort,
    timeoutMs: job.timeoutMs,
    periodStart: job.rangeStart,
    periodEnd: job.rangeEnd,
    studentCount: job.studentCount,
    failedPhase: job.phase,
    errorCode: job.errorCode,
    errorMessage: job.error ?? dbg?.fallbackReason ?? null,
    durationMs: (job.finishedAt ?? Date.now()) - job.startedAt,
    reasoningText: dbg?.reasoningText ?? (job.reasoningBuffer || null),
    reasoningChars: dbg?.reasoningChars ?? job.reasoningChars,
    phaseTimings: dbg?.phaseTimings ?? job.phaseTimings,
    diagnosticReportId: job.diagnosticReportId ?? dbg?.diagnosticReportId ?? null,
    rawResponse: dbg?.rawResponse ?? null,
    userPrompt: job.proposal?.anonymizedPreview.userPrompt ?? null,
    lessonsProposed: job.proposal?.lessons.length ?? 0,
    routingSource: job.proposal?.routingSource ?? null,
    promptTokens: dbg?.promptTokens ?? null,
    completionTokens: dbg?.completionTokens ?? null,
    finishReason: dbg?.finishReason ?? null,
    attempts: dbg?.attempts ?? job.attempt,
    validationErrors: dbg?.validationErrors ?? [],
    outcome:
      job.status === 'cancelled'
        ? 'cancelled'
        : job.status === 'failed'
          ? job.errorCode === 'OPENROUTER_TIMEOUT' ||
            job.errorCode === 'OPENROUTER_STALL_TIMEOUT'
            ? 'timeout'
            : 'error'
          : job.proposal?.usedFallback
            ? 'fallback'
            : 'success',
  };
}
