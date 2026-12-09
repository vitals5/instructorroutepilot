import { randomUUID } from 'node:crypto';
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
import { OpenRouterError, generateAiSchedulePlan } from './openrouter.js';
import { ensureMissingCoordinatesForInstructor } from './routing.js';
import { doesScheduleTimeBlockApplyToInstructor } from './scheduleTimeBlocks.js';
import {
  type OpenRouterReasoningEffort,
  getAiRuntimeConfig,
} from './settings.js';
import { DEFAULT_AI_PLANNING_OPTIONS } from './trainingRules.js';
import {
  loadExternalBusySlots,
  loadInstructorLessons,
} from './workspace.js';

const JOB_RETENTION_MS = 30 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const MAX_REASONING_BUFFER_CHARS = 64_000;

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
  finishedAt: number | null;
  phaseTimings: AiPlanPhaseTimings;
  proposal: AiPlanProposal | null;
  error: string | null;
  errorCode: string | null;
  diagnosticReportId: string | null;
  diagnosticReportCode: string | null;
  abortController: AbortController;
}

const jobs = new Map<string, InternalAiPlanJob>();
const activeJobsByInstructor = new Map<string, string>();
let cleanupTimer: ReturnType<typeof setInterval> | null = null;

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
}

export function startAiPlanJobCleanup(): void {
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
    startedAt: Date.now(),
    finishedAt: null,
    phaseTimings: {},
    proposal: null,
    error: null,
    errorCode: null,
    diagnosticReportId: null,
    diagnosticReportCode: null,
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
      abortSignal: signal,
      preTimings: { geocodingMs },
      onModelResolved: (info) => {
        job.model = info.model;
        job.reasoningEffort = info.reasoningEffort;
        job.timeoutMs = info.timeoutMs;
      },
      onPhase: (phase, label, detail) => {
        if (signal.aborted) return;
        job.phase = phase;
        job.phaseLabel = label;
        job.phaseDetail = detail ?? null;
        if (phase === 'ai_repairing') {
          job.attempt = 2;
        }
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
      },
      onContentProgress: (detectedCount) => {
        if (signal.aborted) return;
        job.detectedRidesCount = detectedCount;
        if (detectedCount > 0) {
          job.phaseDetail = `${detectedCount} Fahrstunden entworfen`;
        }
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
  } finally {
    if (activeJobsByInstructor.get(params.instructorId) === job.id) {
      activeJobsByInstructor.delete(params.instructorId);
    }
  }
}

export function pollAiPlanJob(
  jobId: string,
  schoolId: string | null,
  instructorId: string,
  reasoningOffset = 0,
): AiPlanJobPollResponseDto | null {
  const job = jobs.get(jobId);
  if (!job || !belongsToCallerScope(job, schoolId, instructorId)) {
    return null;
  }

  const safeOffset = Math.max(
    0,
    Math.min(Math.floor(reasoningOffset), job.reasoningBuffer.length),
  );
  const reasoningDelta = job.reasoningBuffer.slice(safeOffset);
  const nextOffset = job.reasoningBuffer.length;

  return {
    jobId: job.id,
    status: job.status,
    phase: job.phase,
    phaseLabel: job.phaseLabel,
    phaseDetail: job.phaseDetail,
    attempt: job.attempt,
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
    elapsedMs: (job.finishedAt ?? Date.now()) - job.startedAt,
    phaseTimings: { ...job.phaseTimings },
    proposal: job.status === 'completed' ? job.proposal : null,
    error: job.error,
    errorCode: job.errorCode,
    diagnosticReportId: job.diagnosticReportId,
    diagnosticReportCode: job.diagnosticReportCode,
  };
}

export function cancelAiPlanJob(
  jobId: string,
  schoolId: string | null,
  instructorId: string,
): { ok: boolean; status: AiPlanJobStatus } | null {
  const job = jobs.get(jobId);
  if (!job || !belongsToCallerScope(job, schoolId, instructorId)) {
    return null;
  }
  if (job.status === 'running') {
    job.abortController.abort();
    job.status = 'cancelled';
    job.phase = 'cancelled';
    job.phaseLabel = 'KI-Planung abgebrochen';
    job.finishedAt = Date.now();
    if (activeJobsByInstructor.get(job.instructorId) === job.id) {
      activeJobsByInstructor.delete(job.instructorId);
    }
  }
  return { ok: true, status: job.status };
}

export function getAiPlanJobDebugSnapshot(
  jobId: string,
  schoolId: string | null,
  instructorId: string,
): JobDebugSnapshot | null {
  const job = jobs.get(jobId);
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
