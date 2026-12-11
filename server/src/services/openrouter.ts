import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type {
  AiPlanJobPhase,
  AiPlanPhaseTimings,
  AiPlanProposal,
  AiPlanningOptions,
  AiUnscheduledItem,
  BlockedPeriodDto,
  BranchDto,
  DarknessWindowDto,
  ExternalStudentBusySlot,
  ExternalVehicleBusySlot,
  FahrlgComplianceConfig,
  InstructorProfileDto,
  LessonLocationType,
  PlannedRideDto,
  RideCategory,
  RideTransmissionType,
  ScheduleTimeBlockDto,
  SchoolHolidayPeriodDto,
  SpecialLocationDto,
  SpecialRideChainConfig,
  StudentDto,
  StudentRideBuddyDto,
  TrafficProfileDto,
  ValidationIssue,
  VehicleAvailabilityRuleDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import { recordServerAiDiagnostic } from './aiDiagnostics.js';
import type { DarknessCalculationOptions } from './darkness.js';
import {
  estimateModelCostUsd,
  estimateTokensFromChars,
  recordAiUsageLog,
  setCachedModelPricing,
} from './aiUsage.js';
import {
  type AnonymizationSession,
  deanonymizeText,
  findLeakedStudentPii,
  resolveRealBranchId,
  resolveRealLockedRideId,
  resolveRealStudentId,
  resolveVehicleFromCodeOrAnon,
  sanitizeFreeTextForAi,
} from './anonymizer.js';
import { getIsoWeekNumber, getWeekdayNumber, timeToMinutes } from './dateUtils.js';
import { getDefaultLessonTopicForCategory } from './lessonTopics.js';
import {
  estimateLocationTravel,
  formatAddress,
  type LocationDescriptor,
  resolveVehicleDayAnchorLocation,
  type RoadMatrix,
} from './distance.js';
import {
  findMatchingAvailabilitySlotForRide,
  resolveAvailabilityLocationEndpoints,
} from './studentLocations.js';
import { generateLocalHeuristicPlan } from './localOptimizer.js';
import { buildRepairPrompt, buildSchedulingPrompts } from './promptBuilder.js';
import {
  areActiveRideBuddiesFromMap,
  buildActiveBuddyPairsMap,
  extractFirstName,
} from './rideBuddies.js';
import {
  collectPlannableCoordinates,
  fetchOsrmDistanceMatrix,
  fillMissingLessonCoordinates,
} from './routing.js';
import {
  type AiRuntimeConfig,
  type OpenRouterReasoningEffort,
  getAiRuntimeConfig,
  normalizeOpenRouterReasoningEffort,
  normalizeOpenRouterTemperature,
  normalizeOpenRouterTimeoutSeconds,
  saveLastPlanningSnapshot,
} from './settings.js';
import { DEFAULT_AI_PLANNING_OPTIONS, isRideActiveStatus } from './trainingRules.js';
import { validateSchedulePlan, type ValidationContext } from './validator.js';
import {
  findVehicleForTransmission,
  getRideUnitsCount,
  resolveRequiredVehicle,
} from './vehicles.js';

function optionalFiniteNumber(maxVal: number) {
  return z.preprocess((val) => {
    if (val === null || val === undefined || val === '') return undefined;
    const n = Number(val);
    return Number.isFinite(n) ? n : undefined;
  }, z.number().min(0).max(maxVal).optional());
}

function preprocessLocationType(fallback: LessonLocationType) {
  return z.preprocess((val) => {
    if (typeof val !== 'string' || !val.trim()) return fallback;
    const norm = val.trim().toLowerCase();
    if (norm === 'next_student' || norm === 'handoff') return 'handoff';
    if (norm === 'meeting_point' || norm === 'treffpunkt') return 'meeting_point';
    if (norm === 'home' || norm === 'branch' || norm === 'custom') return norm;
    return 'custom';
  }, z.enum(['home', 'branch', 'meeting_point', 'handoff', 'custom']));
}

const rideCategorySchema = z.enum(['regular', 'overland', 'highway', 'night', 'special_class']);
const rideTransmissionSchema = z.enum(['manual', 'automatic', 'mixed', 'none']);

const aiPlannedRideSchema = z.object({
  student_id: z.string().min(1),
  branch_id: z.string().nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  duration_min: optionalFiniteNumber(480),
  units_count: optionalFiniteNumber(12),
  category: rideCategorySchema.optional(),
  lesson_topic: z.string().max(250).nullable().optional(),
  is_combined_block: z.boolean().optional(),
  attached_to_locked_ride_id: z.string().nullable().optional(),
  lesson_number_from: optionalFiniteNumber(1000),
  lesson_number_to: optionalFiniteNumber(1000),
  license_class: z.string().optional(),
  transmission: rideTransmissionSchema.optional(),
  vehicle_code: z.string().optional(),
  vehicle_id: z.string().optional(),
  secondary_vehicle_id: z.string().nullable().optional(),
  secondary_vehicle_code: z.string().nullable().optional(),
  pickup_type: preprocessLocationType('home'),
  pickup_node_id: z.string().nullable().optional(),
  pickup_location: z.string().optional(),
  pickup_address: z.string().optional(),
  dropoff_type: preprocessLocationType('home'),
  dropoff_node_id: z.string().nullable().optional(),
  dropoff_location: z.string().optional(),
  dropoff_address: z.string().optional(),
  estimated_empty_drive_min: optionalFiniteNumber(240),
  route_chain_reason: z.string().optional(),
});

const aiUnscheduledStudentSchema = z.object({
  student_id: z.string().optional().default(''),
  category: rideCategorySchema.optional(),
  missing_lessons: optionalFiniteNumber(100),
  missing_units: optionalFiniteNumber(100),
  reason: z.string().optional().default(''),
});

const aiSummaryObjectSchema = z.object({
  total_rides_planned: optionalFiniteNumber(500),
  estimated_total_empty_drive_min: optionalFiniteNumber(10_000),
  vehicle_blocks_note: z.string().optional().default(''),
  notes: z.string().optional().default(''),
});

const aiNewResponseSchema = z.object({
  planned_rides: z.array(aiPlannedRideSchema),
  unscheduled_students: z.array(aiUnscheduledStudentSchema).optional().default([]),
  summary: z.union([z.string(), aiSummaryObjectSchema]).optional(),
});

const aiLegacyLessonSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  studentId: z.string().min(1),
  branchId: z.string().optional(),
  vehicleId: z.string().optional(),
  secondaryVehicleId: z.string().nullable().optional(),
  transmission: rideTransmissionSchema.optional(),
  category: rideCategorySchema.optional(),
  pickupType: preprocessLocationType('home'),
  pickupLabel: z.string().optional(),
  pickupAddress: z.string().optional(),
  dropoffType: preprocessLocationType('branch'),
  dropoffLabel: z.string().optional(),
  dropoffAddress: z.string().optional(),
  estimatedDeadheadMinutes: optionalFiniteNumber(240),
  estimatedDeadheadKm: optionalFiniteNumber(400),
  optimizationNote: z.string().optional(),
});

const aiLegacyResponseSchema = z.object({
  summary: z.string().optional().default(''),
  lessons: z.array(aiLegacyLessonSchema),
  unscheduled: z
    .array(
      z.object({
        studentId: z.string().optional().default(''),
        studentName: z.string().optional().default(''),
        requestedLessons: z.number().optional().default(0),
        scheduledLessons: z.number().optional().default(0),
        reason: z.string().optional().default(''),
      }),
    )
    .optional()
    .default([]),
});

interface CanonicalRawRide {
  studentId: string;
  branchId?: string;
  vehicleCodeOrAnon?: string;
  secondaryVehicleCodeOrAnon?: string | null;
  transmission?: RideTransmissionType;
  category?: RideCategory;
  lessonTopic?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  unitsCount?: number;
  isCombinedBlock?: boolean;
  attachedToLockedRideId?: string | null;
  pickupType: LessonLocationType;
  pickupNodeId?: string;
  pickupLocation?: string;
  pickupAddress?: string;
  dropoffType: LessonLocationType;
  dropoffNodeId?: string;
  dropoffLocation?: string;
  dropoffAddress?: string;
  estimatedEmptyDriveMin?: number;
  routeChainReason?: string;
}

export interface OpenRouterModelInfo {
  id: string;
  name: string;
  contextLength?: number;
  promptPricePerMillion?: string;
  completionPricePerMillion?: string;
}

export const OPENROUTER_STALL_TIMEOUT_MS = 75_000;
export const MAX_AI_REPAIR_PASSES = 5;
export const MAX_AI_TOTAL_ATTEMPTS = 1 + MAX_AI_REPAIR_PASSES;
const MAX_CAPTURED_REASONING_CHARS = 24_000;

export class OpenRouterError extends Error {
  public readonly status: number;
  public readonly errorCode?: string;

  constructor(message: string, status = 0, errorCode?: string) {
    super(message);
    this.name = 'OpenRouterError';
    this.status = status;
    this.errorCode = errorCode;
  }
}

export function extractJsonFromText(rawText: string): unknown {
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : withoutThink;

  try {
    return JSON.parse(candidate);
  } catch {
    // Scan balanced braces
  }

  const firstBrace = candidate.indexOf('{');
  if (firstBrace === -1) {
    throw new OpenRouterError('Das KI-Modell hat kein JSON-Objekt zurückgegeben.');
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = firstBrace; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const slice = candidate.slice(firstBrace, i + 1);
          try {
            return JSON.parse(slice);
          } catch {
            break;
          }
        }
      }
    }
  }

  throw new OpenRouterError('Die JSON-Antwort des KI-Modells konnte nicht geparst werden.');
}

export interface AiScheduleJsonValidationSummary {
  jsonValid: boolean;
  schemaValid: boolean;
  schemaErrors: string[];
  parsedData: z.infer<typeof aiNewResponseSchema> | null;
}

export function validateAiScheduleJsonOutput(rawText: string): AiScheduleJsonValidationSummary {
  let extracted: unknown;
  try {
    extracted = extractJsonFromText(rawText);
  } catch (err) {
    return {
      jsonValid: false,
      schemaValid: false,
      schemaErrors: [err instanceof Error ? err.message : 'Ungültiges JSON-Format.'],
      parsedData: null,
    };
  }
  const parsed = aiNewResponseSchema.safeParse(extracted);
  if (!parsed.success) {
    return {
      jsonValid: true,
      schemaValid: false,
      schemaErrors: parsed.error.issues.map(
        (iss) => `${iss.path.join('.') || 'json'}: ${iss.message}`,
      ),
      parsedData: null,
    };
  }
  return {
    jsonValid: true,
    schemaValid: true,
    schemaErrors: [],
    parsedData: parsed.data,
  };
}

function formatPricePerMillion(rawPrice: unknown): string | undefined {
  const num = typeof rawPrice === 'string' ? parseFloat(rawPrice) : Number(rawPrice);
  if (!Number.isFinite(num) || num < 0) return undefined;
  const perMillion = num * 1_000_000;
  if (perMillion === 0) return 'Kostenlos';
  return `$${perMillion.toFixed(2)}/1M`;
}

export async function fetchOpenRouterModels(): Promise<OpenRouterModelInfo[]> {
  const { apiKey } = await getAiRuntimeConfig();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch('https://openrouter.ai/api/v1/models', {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new OpenRouterError(
      `OpenRouter-Modellliste fehlgeschlagen (HTTP ${res.status}).`,
      res.status,
    );
  }

  const parsed = (await res.json()) as { data?: Array<Record<string, unknown>> };
  const list = Array.isArray(parsed.data) ? parsed.data : [];
  return list
    .filter((item) => typeof item.id === 'string')
    .map((item) => {
      const pricing = (item.pricing as Record<string, unknown> | undefined) ?? {};
      const pPrompt =
        typeof pricing.prompt === 'string'
          ? parseFloat(pricing.prompt)
          : Number(pricing.prompt);
      const pCompl =
        typeof pricing.completion === 'string'
          ? parseFloat(pricing.completion)
          : Number(pricing.completion);
      if (
        Number.isFinite(pPrompt) &&
        Number.isFinite(pCompl) &&
        pPrompt >= 0 &&
        pCompl >= 0
      ) {
        setCachedModelPricing(String(item.id), pPrompt, pCompl);
      }
      return {
        id: String(item.id),
        name: typeof item.name === 'string' ? item.name : String(item.id),
        contextLength:
          typeof item.context_length === 'number' ? item.context_length : undefined,
        promptPricePerMillion: formatPricePerMillion(pricing.prompt),
        completionPricePerMillion: formatPricePerMillion(pricing.completion),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function buildOpenRouterReasoningParam(
  effort: OpenRouterReasoningEffort,
): { effort: Exclude<OpenRouterReasoningEffort, 'default'> } | undefined {
  if (effort === 'default') return undefined;
  return { effort };
}

export function getOpenRouterTimeoutMs(
  reasoningEffort: OpenRouterReasoningEffort,
  configuredTimeoutSeconds?: number,
): number {
  if (
    typeof configuredTimeoutSeconds === 'number' &&
    Number.isFinite(configuredTimeoutSeconds)
  ) {
    return normalizeOpenRouterTimeoutSeconds(configuredTimeoutSeconds) * 1000;
  }
  if (reasoningEffort === 'high' || reasoningEffort === 'xhigh') {
    return 300_000;
  }
  if (reasoningEffort === 'medium') {
    return 180_000;
  }
  return 120_000;
}

export function buildOpenRouterChatRequestBody(params: {
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature: number;
  reasoningEffort: OpenRouterReasoningEffort;
  responseFormatJson?: boolean;
  maxTokens?: number;
  stream?: boolean;
  includeUsage?: boolean;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: params.model,
    temperature: normalizeOpenRouterTemperature(params.temperature),
    messages: params.messages,
  };
  if (params.responseFormatJson) {
    body.response_format = { type: 'json_object' };
  }
  if (typeof params.maxTokens === 'number') {
    body.max_tokens = params.maxTokens;
  }
  if (params.stream === true) {
    body.stream = true;
  }
  if (params.includeUsage === true) {
    body.usage = { include: true };
  }
  const reasoning = buildOpenRouterReasoningParam(params.reasoningEffort);
  if (reasoning) {
    body.reasoning = reasoning;
  }
  return body;
}

export async function testOpenRouterConnection(override?: {
  apiKey?: string;
  model?: string;
  temperature?: number;
  reasoningEffort?: OpenRouterReasoningEffort;
}): Promise<{ ok: boolean; model: string; message: string }> {
  const runtime = await getAiRuntimeConfig();
  const apiKey = override?.apiKey?.trim() || runtime.apiKey;
  const model = override?.model?.trim() || runtime.model;
  const temperature =
    typeof override?.temperature === 'number'
      ? normalizeOpenRouterTemperature(override.temperature, runtime.temperature)
      : runtime.temperature;
  const reasoningEffort = override?.reasoningEffort
    ? normalizeOpenRouterReasoningEffort(override.reasoningEffort, runtime.reasoningEffort)
    : runtime.reasoningEffort;

  if (!apiKey) {
    return {
      ok: false,
      model,
      message: 'Kein OpenRouter API-Key auf dem Server hinterlegt.',
    };
  }

  const reasoningActive = reasoningEffort !== 'default' && reasoningEffort !== 'none';
  const testTimeoutMs = reasoningEffort === 'high' || reasoningEffort === 'xhigh' ? 45_000 : 20_000;

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://instructorroutepilot.vs-net.uk',
        'X-Title': 'InstructorRoutePilot',
      },
      body: JSON.stringify(
        buildOpenRouterChatRequestBody({
          model,
          messages: [{ role: 'user', content: 'Antworte nur mit OK.' }],
          temperature,
          reasoningEffort,
          maxTokens: reasoningActive ? 256 : 16,
        }),
      ),
      signal: AbortSignal.timeout(testTimeoutMs),
    });

    if (!res.ok) {
      const text = await res.text();
      let detail = `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        // Ignore
      }
      return { ok: false, model, message: `OpenRouter-Fehler (${res.status}): ${detail}` };
    }

    const reasoningLabel = reasoningEffort === 'default' ? 'Modell-Standard' : reasoningEffort;
    return {
      ok: true,
      model,
      message: `Verbindung zu ${model} erfolgreich getestet (Temp: ${temperature.toFixed(2)}, Reasoning: ${reasoningLabel}).`,
    };
  } catch (err) {
    return {
      ok: false,
      model,
      message: err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.',
    };
  }
}

function findMatchingPickupOverride(
  student: StudentDto,
  date: string,
  startMin: number,
  endMin: number,
): { address: string; lat: number | null; lng: number | null } | null {
  const weekdayNum = getWeekdayNumber(date);
  const candidates = student.availabilities.filter(
    (a) =>
      !a.isExclusion &&
      Boolean(a.pickupOverrideAddress?.trim()) &&
      (a.specificDate === date || (a.specificDate === null && a.dayOfWeek === weekdayNum)),
  );
  const exactFit = candidates.find(
    (a) => startMin >= timeToMinutes(a.startTime) && endMin <= timeToMinutes(a.endTime),
  );
  const match = exactFit ?? candidates[0];
  const address = match?.pickupOverrideAddress?.trim();
  if (!address) return null;
  return {
    address,
    lat: match.pickupOverrideLat ?? null,
    lng: match.pickupOverrideLng ?? null,
  };
}

function hydrateAiLessons(params: {
  instructorId: string;
  instructorProfile?: InstructorProfileDto | null;
  rawRides: CanonicalRawRide[];
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  workRules: WorkRulesDto;
  lockedLessonsInRange: PlannedRideDto[];
  session: AnonymizationSession;
  roadMatrix?: RoadMatrix;
  rideBuddies?: StudentRideBuddyDto[];
}): PlannedRideDto[] {
  const {
    instructorId,
    instructorProfile,
    rawRides,
    branches,
    specialLocations = [],
    vehicles,
    students,
    workRules,
    lockedLessonsInRange,
    session,
    roadMatrix,
  } = params;

  const sortedProposed = [...rawRides].sort((a, b) =>
    `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`),
  );

  // Assign chronological unit ranges across locked + proposed rides so B197 lesson numbering is exact
  const timelineMeta = new Map<
    CanonicalRawRide,
    { from: number; to: number; unitsCount: number; durationMin: number }
  >();
  const combinedOrder: Array<{
    date: string;
    startTime: string;
    isProposed: boolean;
    locked?: PlannedRideDto;
    proposed?: CanonicalRawRide;
  }> = [
    ...lockedLessonsInRange
      .filter((l) => isRideActiveStatus(l.status))
      .map((l) => ({ date: l.date, startTime: l.startTime, isProposed: false, locked: l })),
    ...sortedProposed.map((p) => ({
      date: p.date,
      startTime: p.startTime,
      isProposed: true,
      proposed: p,
    })),
  ].sort((a, b) => {
    const cmp = `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`);
    if (cmp !== 0) return cmp;
    return Number(a.isProposed) - Number(b.isProposed);
  });

  const runningRegularUnitsByStudent = new Map<string, number>();
  for (const item of combinedOrder) {
    if (!item.isProposed && item.locked) {
      const l = item.locked;
      if ((l.category ?? 'regular') !== 'regular') continue;
      const stu = students.find((s) => s.id === l.studentId);
      const base =
        runningRegularUnitsByStudent.get(l.studentId) ??
        (stu?.completedRegularUnits ?? stu?.completedLessonsCount ?? 0);
      const units = getRideUnitsCount(l, stu, workRules.defaultLessonDurationMin);
      runningRegularUnitsByStudent.set(l.studentId, base + units);
      continue;
    }
    const raw = item.proposed!;
    const realSid = resolveRealStudentId(raw.studentId, session);
    const stu = students.find((s) => s.id === realSid);
    const base =
      runningRegularUnitsByStudent.get(realSid) ??
      (stu?.completedRegularUnits ?? stu?.completedLessonsCount ?? 0);
    const startMin = timeToMinutes(raw.startTime);
    const endMin = timeToMinutes(raw.endTime);
    const durationMin = Math.max(15, endMin - startMin);
    const unitsCount = getRideUnitsCount(
      { durationMin, unitsCount: raw.unitsCount },
      stu,
      workRules.defaultLessonDurationMin,
    );
    const isRegular = (raw.category ?? 'regular') === 'regular';
    timelineMeta.set(raw, {
      from: base + 1,
      to: isRegular ? base + unitsCount : base + 1,
      unitsCount,
      durationMin,
    });
    if (isRegular) {
      runningRegularUnitsByStudent.set(realSid, base + unitsCount);
    }
  }

  const hydratedSoFar: PlannedRideDto[] = [];

  for (const raw of sortedProposed) {
    const realStudentId = resolveRealStudentId(raw.studentId, session);
    const student = students.find((s) => s.id === realStudentId);
    const baseRegular = student?.completedRegularUnits ?? student?.completedLessonsCount ?? 0;
    const meta = timelineMeta.get(raw) ?? {
      from: baseRegular + 1,
      to: baseRegular + 1,
      unitsCount: 1,
      durationMin: 45,
    };

    const branchAnonMatch =
      raw.branchId ||
      (raw.pickupType === 'branch' ? raw.pickupLocation?.match(/\b(F\d+)\b/i)?.[1] : undefined) ||
      (raw.dropoffType === 'branch' ? raw.dropoffLocation?.match(/\b(F\d+)\b/i)?.[1] : undefined);
    const realBranchId = resolveRealBranchId(branchAnonMatch, session);
    const branch =
      branches.find((b) => b.id === realBranchId) ??
      (student?.defaultBranchId ? branches.find((b) => b.id === student.defaultBranchId) : undefined) ??
      branches.find((b) => b.isActive) ??
      branches[0];

    const matchedVeh =
      resolveVehicleFromCodeOrAnon(raw.vehicleCodeOrAnon, session, vehicles) ??
      (raw.transmission ? findVehicleForTransmission(vehicles, raw.transmission) : undefined);
    const matchedSecVeh = raw.secondaryVehicleCodeOrAnon
      ? resolveVehicleFromCodeOrAnon(raw.secondaryVehicleCodeOrAnon, session, vehicles)
      : undefined;

    const effectiveCategory = raw.category ?? 'regular';
    const expectedVeh = student
      ? resolveRequiredVehicle({
          student,
          lessonNumber: meta.from,
          vehicles,
          rules: workRules,
          category: effectiveCategory,
          lessonOverrideVehicleId: matchedVeh?.id ?? null,
          lessonOverrideSecondaryVehicleId:
            raw.secondaryVehicleCodeOrAnon === null ? null : matchedSecVeh?.id ?? undefined,
          lessonOverrideTransmission: raw.transmission ?? matchedVeh?.transmission ?? null,
        })
      : {
          transmission: raw.transmission ?? matchedVeh?.transmission ?? ('manual' as RideTransmissionType),
          vehicleId: matchedVeh?.id ?? null,
          vehicleCode: matchedVeh?.code ?? 'Fahrzeug',
          vehicleLabel: matchedVeh?.label ?? 'Ausbildungsfahrzeug',
          vehicleType: matchedVeh?.vehicleType ?? null,
          secondaryVehicleId: matchedSecVeh?.id ?? null,
          secondaryVehicleCode: matchedSecVeh?.code ?? null,
          secondaryVehicleLabel: matchedSecVeh?.label ?? null,
          secondaryVehicleType: matchedSecVeh?.vehicleType ?? null,
        };

    const startMin = timeToMinutes(raw.startTime);
    const endMin = timeToMinutes(raw.endTime);

    const resolveFromNodeToken = (
      tokenSource: string | undefined,
    ): { type: LessonLocationType; label: string; address: string; lat: number | null; lng: number | null } | null => {
      if (!tokenSource) return null;
      const stuLocMatch = tokenSource.match(/\b(S\d+_LOC_\d+)\b/i)?.[1]?.toUpperCase();
      if (stuLocMatch && session.studentLocationByAnonId[stuLocMatch]) {
        const sl = session.studentLocationByAnonId[stuLocMatch];
        return {
          type: sl.category === 'transit_hub' ? 'meeting_point' : 'custom',
          label: sl.realLabel,
          address: sl.realAddress,
          lat: sl.lat ?? null,
          lng: sl.lng ?? null,
        };
      }
      const stuHomeMatch = tokenSource.match(/\b(S\d+)_HOME\b/i)?.[1]?.toUpperCase();
      if (stuHomeMatch && session.studentByAnonId[stuHomeMatch]) {
        const targetStu = students.find((x) => x.id === session.studentByAnonId[stuHomeMatch].realId);
        if (targetStu) {
          return {
            type: 'home',
            label: `Wohnort ${targetStu.fullName}`,
            address: formatAddress({
              street: targetStu.homeStreet,
              postalCode: targetStu.homePostalCode,
              city: targetStu.homeCity,
            }),
            lat: targetStu.homeLat,
            lng: targetStu.homeLng,
          };
        }
      }
      const customToken = tokenSource.match(/\b(X\d+)\b/i)?.[1]?.toUpperCase();
      if (customToken && session.customByAnonId[customToken]) {
        const custom = session.customByAnonId[customToken];
        return {
          type: custom.realSpecialLocationId ? 'meeting_point' : 'custom',
          label: custom.realLabel,
          address: custom.realAddress,
          lat: custom.lat ?? null,
          lng: custom.lng ?? null,
        };
      }
      const branchToken = tokenSource.match(/\b(F\d+)\b/i)?.[1]?.toUpperCase();
      if (branchToken && session.branchByAnonId[branchToken]) {
        const b = branches.find((x) => x.id === session.branchByAnonId[branchToken].realId);
        if (b) {
          return {
            type: 'branch',
            label: b.name,
            address: formatAddress({ street: b.street, postalCode: b.postalCode, city: b.city }),
            lat: b.lat,
            lng: b.lng,
          };
        }
      }
      if (/\bH1\b/i.test(tokenSource) && session.hasInstructorHome && instructorProfile) {
        return {
          type: 'custom',
          label: 'Wohnort Fahrlehrer',
          address: formatAddress({
            street: instructorProfile.homeStreet,
            postalCode: instructorProfile.homePostalCode,
            city: instructorProfile.homeCity,
          }),
          lat: instructorProfile.homeLat,
          lng: instructorProfile.homeLng,
        };
      }
      return null;
    };

    const resolveEndpoint = (
      type: LessonLocationType,
      rawNodeId: string | undefined,
      rawLocation: string | undefined,
      rawAddress: string | undefined,
      fallback: string,
      isPickup: boolean,
    ): { type: LessonLocationType; label: string; address: string; lat: number | null; lng: number | null } => {
      const explicitNode =
        resolveFromNodeToken(rawNodeId) ?? resolveFromNodeToken(rawLocation);
      if (explicitNode) {
        return {
          ...explicitNode,
          type: type === 'meeting_point' || type === 'handoff' ? type : explicitNode.type,
        };
      }

      if (type === 'home' && student) {
        return {
          type: 'home',
          label: `Wohnort ${student.fullName}`,
          address: formatAddress({
            street: student.homeStreet,
            postalCode: student.homePostalCode,
            city: student.homeCity,
          }),
          lat: student.homeLat,
          lng: student.homeLng,
        };
      }

      if (type === 'branch') {
        const anonBranchToken = rawLocation?.match(/\b(F\d+)\b/i)?.[1]?.toUpperCase();
        const resolvedBranch = anonBranchToken
          ? branches.find((b) => b.id === session.branchByAnonId[anonBranchToken]?.realId) ?? branch
          : branch;
        if (resolvedBranch) {
          return {
            type: 'branch',
            label: resolvedBranch.name,
            address: formatAddress({
              street: resolvedBranch.street,
              postalCode: resolvedBranch.postalCode,
              city: resolvedBranch.city,
            }),
            lat: resolvedBranch.lat,
            lng: resolvedBranch.lng,
          };
        }
      }

      if (type === 'handoff') {
        const branchToken = rawLocation?.match(/\b(F\d+)\b/i)?.[1]?.toUpperCase();
        if (branchToken && session.branchByAnonId[branchToken]) {
          const b = branches.find((x) => x.id === session.branchByAnonId[branchToken].realId);
          if (b) {
            return {
              type: 'handoff',
              label: b.name,
              address: formatAddress({ street: b.street, postalCode: b.postalCode, city: b.city }),
              lat: b.lat,
              lng: b.lng,
            };
          }
        }
        const studentToken = rawLocation?.match(/\b(S\d+)\b/i)?.[1]?.toUpperCase();
        if (studentToken && session.studentByAnonId[studentToken]) {
          const targetStu = students.find(
            (x) => x.id === session.studentByAnonId[studentToken].realId,
          );
          if (targetStu) {
            return {
              type: 'handoff',
              label: `Wohnort ${targetStu.fullName}`,
              address: formatAddress({
                street: targetStu.homeStreet,
                postalCode: targetStu.homePostalCode,
                city: targetStu.homeCity,
              }),
              lat: targetStu.homeLat,
              lng: targetStu.homeLng,
            };
          }
        }
      }

      if ((type === 'custom' || type === 'meeting_point') && isPickup && student) {
        const override = findMatchingPickupOverride(
          student,
          raw.date,
          startMin,
          endMin,
        );
        if (override) {
          return {
            type,
            label: override.address,
            address: override.address,
            lat: override.lat,
            lng: override.lng,
          };
        }
      }

      const decodedLabel = rawLocation?.trim() ? deanonymizeText(rawLocation.trim(), session) : fallback;
      const decodedAddress = rawAddress?.trim()
        ? deanonymizeText(rawAddress.trim(), session)
        : branch
          ? formatAddress({ street: branch.street, postalCode: branch.postalCode, city: branch.city })
          : '';
      return {
        type,
        label: decodedLabel,
        address: decodedAddress,
        lat: null,
        lng: null,
      };
    };

    const matchingAvail = student
      ? findMatchingAvailabilitySlotForRide(student, raw.date, startMin, endMin)
      : null;
    const slotEndpoints =
      student && matchingAvail
        ? resolveAvailabilityLocationEndpoints({
            slot: matchingAvail,
            student,
            branches,
            specialLocations,
          })
        : null;

    let pickup = resolveEndpoint(
      raw.pickupType,
      raw.pickupNodeId,
      raw.pickupLocation,
      raw.pickupAddress,
      'Abholort',
      true,
    );
    if (
      slotEndpoints &&
      slotEndpoints.pickup.kind !== 'home' &&
      !raw.pickupNodeId &&
      raw.pickupType === 'home'
    ) {
      pickup = {
        type: slotEndpoints.pickup.lessonLocationType,
        label: slotEndpoints.pickup.realLabel,
        address: slotEndpoints.pickup.realAddress,
        lat: slotEndpoints.pickup.lat,
        lng: slotEndpoints.pickup.lng,
      };
    }

    let dropoff = resolveEndpoint(
      raw.dropoffType,
      raw.dropoffNodeId,
      raw.dropoffLocation,
      raw.dropoffAddress,
      'Zielort',
      false,
    );
    if (
      slotEndpoints &&
      !slotEndpoints.dropoff.isFlexible &&
      slotEndpoints.dropoff.kind !== 'home' &&
      !raw.dropoffNodeId &&
      raw.dropoffType === 'home'
    ) {
      dropoff = {
        type: slotEndpoints.dropoff.lessonLocationType,
        label: slotEndpoints.dropoff.realLabel,
        address: slotEndpoints.dropoff.realAddress,
        lat: slotEndpoints.dropoff.lat,
        lng: slotEndpoints.dropoff.lng,
      };
    }

    // Deadhead estimate along the chronological chain on raw.date
    const priorSameDay = [
      ...lockedLessonsInRange.filter((l) => isRideActiveStatus(l.status) && l.date === raw.date),
      ...hydratedSoFar.filter((l) => l.date === raw.date),
    ]
      .filter((l) => timeToMinutes(l.endTime) <= startMin)
      .sort((a, b) => timeToMinutes(b.endTime) - timeToMinutes(a.endTime))[0];

    const primaryVehicleObj = expectedVeh.vehicleId
      ? vehicles.find((v) => v.id === expectedVeh.vehicleId) ?? null
      : null;
    const secondaryVehicleObj = expectedVeh.secondaryVehicleId
      ? vehicles.find((v) => v.id === expectedVeh.secondaryVehicleId) ?? null
      : null;
    const dayStartAnchor = resolveVehicleDayAnchorLocation({
      vehicle: primaryVehicleObj,
      secondaryVehicle: secondaryVehicleObj,
      branches,
      instructorProfile,
      role: 'start',
    });

    const fromLoc: LocationDescriptor = priorSameDay
      ? {
          label: priorSameDay.dropoffLabel,
          addressText: priorSameDay.dropoffAddress,
          lat: priorSameDay.dropoffLat,
          lng: priorSameDay.dropoffLng,
        }
      : dayStartAnchor.location;

    const toLoc: LocationDescriptor = {
      label: pickup.label,
      addressText: pickup.address,
      lat: pickup.lat,
      lng: pickup.lng,
    };
    const deadheadEst = estimateLocationTravel(fromLoc, toLoc, roadMatrix);

    let attachedToLockedId = resolveRealLockedRideId(raw.attachedToLockedRideId, session);
    if (!attachedToLockedId) {
      const adjacentLockedSameStudent = lockedLessonsInRange.find(
        (l) =>
          isRideActiveStatus(l.status) &&
          l.date === raw.date &&
          l.studentId === realStudentId &&
          l.transmission === expectedVeh.transmission &&
          (l.secondaryVehicleId ?? null) === (expectedVeh.secondaryVehicleId ?? null) &&
          (l.endTime === raw.startTime || l.startTime === raw.endTime),
      );
      if (adjacentLockedSameStudent) {
        attachedToLockedId = adjacentLockedSameStudent.id;
      }
    }

    const decodedNote = raw.routeChainReason?.trim()
      ? deanonymizeText(raw.routeChainReason.trim(), session).slice(0, 1000)
      : null;
    const rawTopic = raw.lessonTopic?.trim();
    const resolvedTopic = rawTopic
      ? deanonymizeText(rawTopic, session).slice(0, 250)
      : getDefaultLessonTopicForCategory(effectiveCategory, student?.licenseClass);

    hydratedSoFar.push({
      id: randomUUID(),
      instructorId,
      studentId: realStudentId,
      branchId: branch?.id ?? null,
      vehicleId: expectedVeh.vehicleId,
      secondaryVehicleId: expectedVeh.secondaryVehicleId ?? null,
      transmission: expectedVeh.transmission,
      vehicleCode: expectedVeh.vehicleCode,
      vehicleLabel: expectedVeh.vehicleLabel,
      vehicleType: expectedVeh.vehicleType ?? primaryVehicleObj?.vehicleType ?? null,
      secondaryVehicleCode: expectedVeh.secondaryVehicleCode ?? null,
      secondaryVehicleLabel: expectedVeh.secondaryVehicleLabel ?? null,
      secondaryVehicleType:
        expectedVeh.secondaryVehicleType ?? secondaryVehicleObj?.vehicleType ?? null,
      category: effectiveCategory,
      lessonTopic: resolvedTopic,
      date: raw.date,
      startTime: raw.startTime,
      endTime: raw.endTime,
      durationMin: meta.durationMin,
      pickupType: pickup.type,
      pickupLabel: pickup.label,
      pickupAddress: pickup.address,
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      dropoffType: dropoff.type,
      dropoffLabel: dropoff.label,
      dropoffAddress: dropoff.address,
      dropoffLat: dropoff.lat,
      dropoffLng: dropoff.lng,
      estimatedDeadheadMin:
        raw.estimatedEmptyDriveMin !== undefined
          ? Math.round(raw.estimatedEmptyDriveMin)
          : deadheadEst.minutes,
      estimatedDeadheadKm: deadheadEst.km,
      unitsCount: meta.unitsCount,
      isCombinedBlock: raw.isCombinedBlock ?? meta.unitsCount > 1,
      attachedToLockedRideId: attachedToLockedId,
      lessonNumberFrom: meta.from,
      lessonNumberTo: meta.to,
      status: 'draft',
      aiNote: decodedNote,
      source: 'ai',
    });
  }

  const buddyMap = buildActiveBuddyPairsMap(students, params.rideBuddies ?? []);
  if (buddyMap.size > 0 && hydratedSoFar.length > 0) {
    const byDate = new Map<string, PlannedRideDto[]>();
    for (const h of hydratedSoFar) {
      const list = byDate.get(h.date) ?? [];
      list.push(h);
      byDate.set(h.date, list);
    }
    const hydratedSet = new Set(hydratedSoFar);
    for (const [dateKey, dayHydrated] of byDate.entries()) {
      const combinedDay = [
        ...lockedLessonsInRange.filter((l) => isRideActiveStatus(l.status) && l.date === dateKey),
        ...dayHydrated,
      ].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
      for (let i = 1; i < combinedDay.length; i += 1) {
        const prev = combinedDay[i - 1];
        const curr = combinedDay[i];
        const gap = timeToMinutes(curr.startTime) - timeToMinutes(prev.endTime);
        const sameVehicle =
          prev.transmission === curr.transmission &&
          (!prev.vehicleId || !curr.vehicleId || prev.vehicleId === curr.vehicleId) &&
          (prev.secondaryVehicleId ?? null) === (curr.secondaryVehicleId ?? null);
        if (
          sameVehicle &&
          gap >= 0 &&
          gap <= 5 &&
          areActiveRideBuddiesFromMap(prev.studentId, curr.studentId, buddyMap)
        ) {
          const prevStudent = students.find((x) => x.id === prev.studentId);
          const currStudent = students.find((x) => x.id === curr.studentId);
          if (hydratedSet.has(curr)) {
            curr.estimatedDeadheadMin = 0;
            curr.estimatedDeadheadKm = 0;
            curr.pickupType = 'handoff';
            curr.buddyHandoverRideId = prev.id;
            curr.buddyHandoverFirstName = extractFirstName(prevStudent?.fullName ?? null);
          }
          if (hydratedSet.has(prev) && !prev.buddyHandoverRideId) {
            prev.dropoffType = 'handoff';
            prev.buddyHandoverRideId = curr.id;
            prev.buddyHandoverFirstName = extractFirstName(currStudent?.fullName ?? null);
          }
        }
      }
    }
  }

  return hydratedSoFar;
}

export function parseAndHydrateAiResponse(params: {
  rawContent: string;
  instructorId: string;
  instructorProfile?: InstructorProfileDto | null;
  rangeStart: string;
  rangeEnd: string;
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  lockedLessons: PlannedRideDto[];
  session: AnonymizationSession;
  planningOptions?: AiPlanningOptions;
  fahrlgConfig?: FahrlgComplianceConfig | null;
  specialRideChainConfig?: SpecialRideChainConfig | null;
  darknessWindowsByDate?: Record<string, DarknessWindowDto>;
  externalVehicleBusySlots?: ExternalVehicleBusySlot[];
  externalStudentBusySlots?: ExternalStudentBusySlot[];
  rideBuddies?: StudentRideBuddyDto[];
  roadMatrix?: RoadMatrix;
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
}): {
  summary: string;
  summaryDetails?: AiPlanProposal['summaryDetails'];
  lessons: PlannedRideDto[];
  unscheduled: AiUnscheduledItem[];
  validationIssues: ValidationIssue[];
  parseError?: ValidationIssue[];
} {
  let jsonObj: unknown;
  try {
    jsonObj = extractJsonFromText(params.rawContent);
  } catch (err) {
    return {
      summary: '',
      lessons: [],
      unscheduled: [],
      validationIssues: [],
      parseError: [
        {
          id: 'PARSE_ERR',
          severity: 'error',
          code: 'INVALID_JSON',
          message: err instanceof Error ? err.message : 'Ungültiges JSON',
        },
      ],
    };
  }

  const lockedInRange = params.lockedLessons.filter(
    (l) =>
      isRideActiveStatus(l.status) &&
      l.date >= params.rangeStart &&
      l.date <= params.rangeEnd,
  );

  const isLegacyOnly =
    typeof jsonObj === 'object' &&
    jsonObj !== null &&
    !('planned_rides' in jsonObj) &&
    'lessons' in jsonObj;

  let canonicalRides: CanonicalRawRide[] = [];
  let summaryText = 'KI-Plan erstellt.';
  let summaryDetails: AiPlanProposal['summaryDetails'] | undefined;
  let unscheduled: AiUnscheduledItem[] = [];

  if (isLegacyOnly) {
    const legacyRes = aiLegacyResponseSchema.safeParse(jsonObj);
    if (!legacyRes.success) {
      return {
        summary: '',
        lessons: [],
        unscheduled: [],
        validationIssues: [],
        parseError: legacyRes.error.issues.map((iss, idx) => ({
          id: `SCHEMA_${idx}`,
          severity: 'error' as const,
          code: 'INVALID_JSON_SCHEMA',
          message: `${iss.path.join('.') || 'json'}: ${iss.message}`,
        })),
      };
    }
    const d = legacyRes.data;
    canonicalRides = d.lessons.map((l) => ({
      studentId: l.studentId,
      branchId: l.branchId,
      vehicleCodeOrAnon: l.vehicleId,
      secondaryVehicleCodeOrAnon: l.secondaryVehicleId ?? undefined,
      transmission: l.transmission,
      category: l.category ?? 'regular',
      date: l.date,
      startTime: l.startTime,
      endTime: l.endTime,
      pickupType: l.pickupType,
      pickupLocation: l.pickupLabel,
      pickupAddress: l.pickupAddress,
      dropoffType: l.dropoffType,
      dropoffLocation: l.dropoffLabel,
      dropoffAddress: l.dropoffAddress,
      estimatedEmptyDriveMin: l.estimatedDeadheadMinutes,
      routeChainReason: l.optimizationNote,
    }));
    summaryText = deanonymizeText(d.summary || 'KI-Plan erstellt.', params.session);
    unscheduled = d.unscheduled.map((u) => {
      const realSid = resolveRealStudentId(u.studentId, params.session);
      const s = params.students.find((x) => x.id === realSid);
      return {
        studentId: realSid,
        studentName: s?.fullName || deanonymizeText(u.studentName || u.studentId, params.session),
        requestedLessons: u.requestedLessons,
        scheduledLessons: u.scheduledLessons,
        reason: deanonymizeText(u.reason, params.session),
      };
    });
  } else {
    const newRes = aiNewResponseSchema.safeParse(jsonObj);
    if (!newRes.success) {
      return {
        summary: '',
        lessons: [],
        unscheduled: [],
        validationIssues: [],
        parseError: newRes.error.issues.map((iss, idx) => ({
          id: `SCHEMA_${idx}`,
          severity: 'error' as const,
          code: 'INVALID_JSON_SCHEMA',
          message: `${iss.path.join('.') || 'json'}: ${iss.message}`,
        })),
      };
    }
    const d = newRes.data;
    canonicalRides = d.planned_rides.map((r) => ({
      studentId: r.student_id,
      branchId: r.branch_id ?? undefined,
      vehicleCodeOrAnon: r.vehicle_id ?? r.vehicle_code,
      secondaryVehicleCodeOrAnon:
        r.secondary_vehicle_id !== undefined
          ? r.secondary_vehicle_id
          : r.secondary_vehicle_code ?? undefined,
      transmission: r.transmission,
      category: r.category ?? 'regular',
      lessonTopic: r.lesson_topic ?? null,
      date: r.date,
      startTime: r.start_time,
      endTime: r.end_time,
      unitsCount: r.units_count,
      isCombinedBlock: r.is_combined_block,
      attachedToLockedRideId: r.attached_to_locked_ride_id,
      pickupType: r.pickup_type,
      pickupNodeId: r.pickup_node_id ?? undefined,
      pickupLocation: r.pickup_location,
      pickupAddress: r.pickup_address,
      dropoffType: r.dropoff_type,
      dropoffNodeId: r.dropoff_node_id ?? undefined,
      dropoffLocation: r.dropoff_location,
      dropoffAddress: r.dropoff_address,
      estimatedEmptyDriveMin: r.estimated_empty_drive_min,
      routeChainReason: r.route_chain_reason,
    }));

    const hydratedTemp = hydrateAiLessons({
      instructorId: params.instructorId,
      instructorProfile: params.instructorProfile,
      rawRides: canonicalRides,
      branches: params.branches,
      specialLocations: params.specialLocations,
      vehicles: params.vehicles,
      students: params.students,
      workRules: params.workRules,
      lockedLessonsInRange: lockedInRange,
      session: params.session,
      roadMatrix: params.roadMatrix,
      rideBuddies: params.rideBuddies,
    });

    if (typeof d.summary === 'string') {
      summaryText = deanonymizeText(d.summary.trim() || 'KI-Plan erstellt.', params.session);
    } else if (d.summary && typeof d.summary === 'object') {
      const note = deanonymizeText(d.summary.vehicle_blocks_note || '', params.session);
      const extraNotes = deanonymizeText(d.summary.notes || '', params.session);
      const totalRides =
        d.summary.total_rides_planned !== undefined
          ? Math.round(d.summary.total_rides_planned)
          : hydratedTemp.length;
      const totalEmpty =
        d.summary.estimated_total_empty_drive_min !== undefined
          ? Math.round(d.summary.estimated_total_empty_drive_min)
          : hydratedTemp.reduce((sum, l) => sum + l.estimatedDeadheadMin, 0);
      const combinedNote = [note, extraNotes].filter(Boolean).join(' · ');
      summaryDetails = {
        totalRidesPlanned: totalRides,
        estimatedTotalEmptyDriveMin: totalEmpty,
        vehicleBlocksNote: combinedNote,
      };
      summaryText = `${totalRides} Fahrplan-Blöcke · ~${totalEmpty} Min. Leerfahrt${
        combinedNote ? ` · ${combinedNote}` : ''
      }`;
    } else {
      summaryText = `${hydratedTemp.length} Fahrplan-Blöcke erstellt.`;
    }

    // Count scheduled units per student across locked + proposed rides
    unscheduled = d.unscheduled_students.map((u) => {
      const realSid = resolveRealStudentId(u.student_id, params.session);
      const stu = params.students.find((x) => x.id === realSid);
      const missing = Math.max(0, Math.round(u.missing_lessons ?? u.missing_units ?? 0));
      let scheduledUnits = 0;
      for (const l of lockedInRange) {
        if (l.studentId === realSid) {
          scheduledUnits += getRideUnitsCount(l, stu, params.workRules.defaultLessonDurationMin);
        }
      }
      for (const p of hydratedTemp) {
        if (p.studentId === realSid) {
          scheduledUnits += getRideUnitsCount(p, stu, params.workRules.defaultLessonDurationMin);
        }
      }
      const weekCount = Math.max(
        1,
        new Set([getIsoWeekNumber(params.rangeStart), getIsoWeekNumber(params.rangeEnd)]).size,
      );
      const requestedUnits = stu
        ? Math.max(scheduledUnits + missing, stu.desiredLessonsPerWeek * weekCount)
        : scheduledUnits + missing;
      return {
        studentId: realSid,
        studentName: stu?.fullName || deanonymizeText(u.student_id, params.session),
        category: u.category,
        requestedLessons: requestedUnits,
        scheduledLessons: scheduledUnits,
        reason: deanonymizeText(u.reason, params.session),
      };
    });

    const validationIssues = validateSchedulePlan(hydratedTemp, params.lockedLessons, {
      branches: params.branches,
      vehicles: params.vehicles,
      students: params.students,
      workRules: params.workRules,
      blockedPeriods: params.blockedPeriods,
      scheduleTimeBlocks: params.scheduleTimeBlocks,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      planningOptions: params.planningOptions,
      fahrlgConfig: params.fahrlgConfig,
      specialRideChainConfig: params.specialRideChainConfig,
      darknessWindowsByDate: params.darknessWindowsByDate,
      targetInstructorId: params.instructorId,
      externalVehicleBusySlots: params.externalVehicleBusySlots,
      externalStudentBusySlots: params.externalStudentBusySlots,
      rideBuddies: params.rideBuddies,
      roadMatrix: params.roadMatrix,
      trafficProfile: params.trafficProfile,
      schoolHolidays: params.schoolHolidays,
    });

    return {
      summary: summaryText,
      summaryDetails,
      lessons: hydratedTemp,
      unscheduled,
      validationIssues,
    };
  }

  const hydrated = hydrateAiLessons({
    instructorId: params.instructorId,
    instructorProfile: params.instructorProfile,
    rawRides: canonicalRides,
    branches: params.branches,
    specialLocations: params.specialLocations,
    vehicles: params.vehicles,
    students: params.students,
    workRules: params.workRules,
    lockedLessonsInRange: lockedInRange,
    session: params.session,
    roadMatrix: params.roadMatrix,
    rideBuddies: params.rideBuddies,
  });

  const validationIssues = validateSchedulePlan(hydrated, params.lockedLessons, {
    branches: params.branches,
    vehicles: params.vehicles,
    students: params.students,
    workRules: params.workRules,
    blockedPeriods: params.blockedPeriods,
    scheduleTimeBlocks: params.scheduleTimeBlocks,
    rangeStart: params.rangeStart,
    rangeEnd: params.rangeEnd,
    planningOptions: params.planningOptions,
    fahrlgConfig: params.fahrlgConfig,
    specialRideChainConfig: params.specialRideChainConfig,
    darknessWindowsByDate: params.darknessWindowsByDate,
    targetInstructorId: params.instructorId,
    externalVehicleBusySlots: params.externalVehicleBusySlots,
    externalStudentBusySlots: params.externalStudentBusySlots,
    rideBuddies: params.rideBuddies,
    roadMatrix: params.roadMatrix,
    trafficProfile: params.trafficProfile,
    schoolHolidays: params.schoolHolidays,
  });

  return {
    summary: summaryText,
    summaryDetails,
    lessons: hydrated,
    unscheduled,
    validationIssues,
  };
}

export function getRepairReasoningEffort(
  base: OpenRouterReasoningEffort,
): OpenRouterReasoningEffort {
  if (base === 'medium' || base === 'high' || base === 'xhigh') {
    return 'low';
  }
  return base;
}

export function getRepairTimeoutMs(totalTimeoutMs: number): number {
  const safeMs = Number.isFinite(totalTimeoutMs) ? Math.round(totalTimeoutMs) : 300_000;
  return Math.max(60_000, Math.min(900_000, safeMs));
}

function recomputeProposedLessonNumbers(params: {
  proposedLessons: PlannedRideDto[];
  lockedLessons: PlannedRideDto[];
  rangeStart: string;
  rangeEnd: string;
  students: StudentDto[];
  workRules: WorkRulesDto;
}): void {
  const lockedInRange = params.lockedLessons.filter(
    (l) =>
      isRideActiveStatus(l.status) &&
      l.date >= params.rangeStart &&
      l.date <= params.rangeEnd,
  );
  const timeline = [
    ...lockedInRange.map((ride) => ({ ride, isProposed: false })),
    ...params.proposedLessons.map((ride) => ({ ride, isProposed: true })),
  ].sort((a, b) => {
    const cmp = `${a.ride.date}_${a.ride.startTime}`.localeCompare(
      `${b.ride.date}_${b.ride.startTime}`,
    );
    if (cmp !== 0) return cmp;
    return Number(a.isProposed) - Number(b.isProposed);
  });

  const runningRegularByStudent = new Map<string, number>();
  for (const entry of timeline) {
    const { ride, isProposed } = entry;
    if (!isRideActiveStatus(ride.status)) continue;
    const stu = params.students.find((s) => s.id === ride.studentId);
    const base =
      runningRegularByStudent.get(ride.studentId) ??
      (stu?.completedRegularUnits ?? stu?.completedLessonsCount ?? 0);
    const isRegular = (ride.category ?? 'regular') === 'regular';
    const units = getRideUnitsCount(ride, stu, params.workRules.defaultLessonDurationMin);
    const from = base + 1;
    const to = isRegular ? base + units : from;
    if (isRegular) {
      runningRegularByStudent.set(ride.studentId, to);
    }
    if (isProposed) {
      ride.lessonNumberFrom = from;
      ride.lessonNumberTo = to;
    }
  }
}

export interface SalvageAiScheduleParams {
  lessons: PlannedRideDto[];
  unscheduled: AiUnscheduledItem[];
  summary: string;
  summaryDetails?: AiPlanProposal['summaryDetails'];
  lockedLessons: PlannedRideDto[];
  validationContext: ValidationContext;
  rangeStart: string;
  rangeEnd: string;
  students: StudentDto[];
  workRules: WorkRulesDto;
  maxPrunedFraction?: number;
}

export interface SalvageAiScheduleResult {
  summary: string;
  summaryDetails?: AiPlanProposal['summaryDetails'];
  lessons: PlannedRideDto[];
  unscheduled: AiUnscheduledItem[];
  validationIssues: ValidationIssue[];
  prunedCount: number;
}

export function salvageConflictFreeAiSchedule(
  params: SalvageAiScheduleParams,
): SalvageAiScheduleResult | null {
  if (params.lessons.length === 0) return null;

  const workingLessons = params.lessons.map((l) => ({ ...l }));
  const maxPruned = Math.max(
    1,
    Math.floor(params.lessons.length * (params.maxPrunedFraction ?? 0.4)),
  );
  const prunedRides: Array<{ ride: PlannedRideDto; reason: string }> = [];

  while (workingLessons.length > 0 && prunedRides.length <= maxPruned) {
    const issues = validateSchedulePlan(
      workingLessons,
      params.lockedLessons,
      params.validationContext,
    );
    const blockingErrors = issues.filter((i) => i.severity === 'error');
    if (blockingErrors.length === 0) {
      break;
    }
    if (prunedRides.length >= maxPruned) {
      return null;
    }

    const workingIds = new Set(workingLessons.map((r) => r.id));
    const errorsByLessonId = new Map<string, ValidationIssue[]>();
    for (const err of blockingErrors) {
      if (!err.lessonId || !workingIds.has(err.lessonId)) {
        return null;
      }
      const arr = errorsByLessonId.get(err.lessonId) ?? [];
      arr.push(err);
      errorsByLessonId.set(err.lessonId, arr);
    }

    let victimIndex = -1;
    let victimScore = -1;
    let victimSortKey = '';
    for (let i = 0; i < workingLessons.length; i += 1) {
      const candidate = workingLessons[i];
      const errList = errorsByLessonId.get(candidate.id);
      if (!errList || errList.length === 0) continue;
      const sortKey = `${candidate.date}_${candidate.startTime}_${candidate.id}`;
      if (
        errList.length > victimScore ||
        (errList.length === victimScore && sortKey > victimSortKey)
      ) {
        victimScore = errList.length;
        victimSortKey = sortKey;
        victimIndex = i;
      }
    }

    if (victimIndex < 0) {
      return null;
    }

    const [removed] = workingLessons.splice(victimIndex, 1);
    const removedErrs = errorsByLessonId.get(removed.id) ?? [];
    prunedRides.push({
      ride: removed,
      reason: removedErrs[0]?.message ?? 'Regelkonflikt in KI-Vorschlag',
    });
  }

  if (workingLessons.length === 0) {
    return null;
  }

  recomputeProposedLessonNumbers({
    proposedLessons: workingLessons,
    lockedLessons: params.lockedLessons,
    rangeStart: params.rangeStart,
    rangeEnd: params.rangeEnd,
    students: params.students,
    workRules: params.workRules,
  });

  const finalIssues = validateSchedulePlan(
    workingLessons,
    params.lockedLessons,
    params.validationContext,
  );
  if (finalIssues.some((i) => i.severity === 'error')) {
    return null;
  }

  const lockedInRange = params.lockedLessons.filter(
    (l) =>
      isRideActiveStatus(l.status) &&
      l.date >= params.rangeStart &&
      l.date <= params.rangeEnd,
  );
  const countScheduledForStudent = (studentId: string): number => {
    const stu = params.students.find((s) => s.id === studentId);
    let total = 0;
    for (const r of lockedInRange) {
      if (r.studentId === studentId) {
        total += getRideUnitsCount(r, stu, params.workRules.defaultLessonDurationMin);
      }
    }
    for (const r of workingLessons) {
      if (r.studentId === studentId) {
        total += getRideUnitsCount(r, stu, params.workRules.defaultLessonDurationMin);
      }
    }
    return total;
  };

  const nextUnscheduled = params.unscheduled.map((u) => ({
    ...u,
    scheduledLessons: countScheduledForStudent(u.studentId),
  }));

  const pruneWarnings: ValidationIssue[] = [];
  for (const { ride, reason } of prunedRides) {
    const stu = params.students.find((s) => s.id === ride.studentId);
    const stuName = stu?.fullName ?? ride.studentId;
    const timeRange = `${ride.date} ${ride.startTime}–${ride.endTime}`;
    const noteText = `Automatisch aus KI-Entwurf entfernt (${timeRange}): ${reason}`;

    pruneWarnings.push({
      id: `AI_CONFLICT_RIDE_PRUNED_${ride.id}`,
      severity: 'warning',
      code: 'AI_CONFLICT_RIDE_PRUNED',
      lessonId: ride.id,
      date: ride.date,
      message: `${stuName} (${timeRange}) wurde automatisch entfernt: ${reason}`,
    });

    const existingIdx = nextUnscheduled.findIndex(
      (u) => u.studentId === ride.studentId && u.category === ride.category,
    );
    const prunedUnits = getRideUnitsCount(ride, stu, params.workRules.defaultLessonDurationMin);
    if (existingIdx >= 0) {
      const prev = nextUnscheduled[existingIdx];
      nextUnscheduled[existingIdx] = {
        ...prev,
        requestedLessons: Math.max(prev.requestedLessons, prev.scheduledLessons + prunedUnits),
        reason: prev.reason ? `${prev.reason} | ${noteText}` : noteText,
      };
    } else {
      const scheduledNow = countScheduledForStudent(ride.studentId);
      nextUnscheduled.push({
        studentId: ride.studentId,
        studentName: stuName,
        category: ride.category,
        requestedLessons: Math.max(stu?.desiredLessonsPerWeek ?? 0, scheduledNow + prunedUnits),
        scheduledLessons: scheduledNow,
        reason: noteText,
      });
    }
  }

  const summaryNote =
    prunedRides.length > 0
      ? ` (Hinweis: ${prunedRides.length} konflikthafte Einzel-Fahrt(en) automatisch bereinigt.)`
      : '';
  const nextSummary = `${params.summary}${summaryNote}`.trim();
  const nextSummaryDetails = params.summaryDetails
    ? {
        ...params.summaryDetails,
        totalRidesPlanned: workingLessons.length,
      }
    : undefined;

  return {
    summary: nextSummary,
    summaryDetails: nextSummaryDetails,
    lessons: workingLessons,
    unscheduled: nextUnscheduled,
    validationIssues: [...finalIssues, ...pruneWarnings],
    prunedCount: prunedRides.length,
  };
}

function formatDebugRawResponse(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  try {
    const obj = extractJsonFromText(trimmed);
    const pretty = JSON.stringify(obj, null, 2);
    return pretty.slice(0, 60_000);
  } catch {
    return trimmed.slice(0, 60_000);
  }
}

export interface ExtractedOpenRouterDelta {
  reasoning: string;
  content: string;
}

export function extractReasoningAndContentFromDelta(
  delta: Record<string, unknown> | null | undefined,
): ExtractedOpenRouterDelta {
  if (!delta || typeof delta !== 'object') {
    return { reasoning: '', content: '' };
  }
  let reasoning = '';
  if (typeof delta.reasoning === 'string' && delta.reasoning.length > 0) {
    reasoning += delta.reasoning;
  }
  if (
    typeof delta.reasoning_content === 'string' &&
    delta.reasoning_content.length > 0 &&
    delta.reasoning_content !== delta.reasoning
  ) {
    reasoning += delta.reasoning_content;
  }
  if (!reasoning && Array.isArray(delta.reasoning_details)) {
    for (const item of delta.reasoning_details) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        if (typeof rec.text === 'string' && rec.text.length > 0) {
          reasoning += rec.text;
        } else if (typeof rec.summary === 'string' && rec.summary.length > 0) {
          reasoning += rec.summary;
        }
      }
    }
  }
  const content = typeof delta.content === 'string' ? delta.content : '';
  return { reasoning, content };
}

function longestTagPrefixMatch(tailLower: string, tag: string): number {
  const maxCheck = Math.min(tailLower.length, tag.length - 1);
  for (let len = maxCheck; len >= 1; len -= 1) {
    if (tag.startsWith(tailLower.slice(tailLower.length - len))) {
      return len;
    }
  }
  return 0;
}

function createThinkTagSplitter(
  onReasoning: (text: string) => void,
  onContent: (text: string) => void,
) {
  let inThink = false;
  let pending = '';

  const pushContent = (chunk: string) => {
    if (!chunk) return;
    let buf = pending + chunk;
    pending = '';
    while (buf.length > 0) {
      if (!inThink) {
        const openIdx = buf.toLowerCase().indexOf('<think>');
        if (openIdx >= 0) {
          if (openIdx > 0) onContent(buf.slice(0, openIdx));
          buf = buf.slice(openIdx + 7);
          inThink = true;
          continue;
        }
        const partialLen = longestTagPrefixMatch(buf.toLowerCase(), '<think>');
        const emitEnd = buf.length - partialLen;
        if (emitEnd > 0) onContent(buf.slice(0, emitEnd));
        pending = partialLen > 0 ? buf.slice(emitEnd) : '';
        break;
      } else {
        const closeIdx = buf.toLowerCase().indexOf('</think>');
        if (closeIdx >= 0) {
          if (closeIdx > 0) onReasoning(buf.slice(0, closeIdx));
          buf = buf.slice(closeIdx + 8);
          inThink = false;
          continue;
        }
        const partialLen = longestTagPrefixMatch(buf.toLowerCase(), '</think>');
        const emitEnd = buf.length - partialLen;
        if (emitEnd > 0) onReasoning(buf.slice(0, emitEnd));
        pending = partialLen > 0 ? buf.slice(emitEnd) : '';
        break;
      }
    }
  };

  const flush = () => {
    if (!pending) return;
    if (inThink) onReasoning(pending);
    else onContent(pending);
    pending = '';
  };

  return { pushContent, flush };
}

function countStudentIdOccurrences(text: string): number {
  const matches = text.match(/"student_id"\s*:|"studentId"\s*:/g);
  return matches ? matches.length : 0;
}

export interface ParsedOpenRouterStreamResult {
  content: string;
  reasoningText: string;
  reasoningChars: number;
  detectedRidesCount: number;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  costUsd?: number;
  finishReason?: string;
}

export async function parseOpenRouterSseResponse(
  stream: ReadableStream<Uint8Array>,
  callbacks?: {
    onActivity?: () => void;
    onReasoningDelta?: (delta: string) => void;
    onContentDelta?: (delta: string, detectedRidesCount: number) => void;
  },
): Promise<ParsedOpenRouterStreamResult> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let lineBuffer = '';
  let dataLines: string[] = [];
  let content = '';
  let reasoningText = '';
  let reasoningChars = 0;
  let lastDetectedRidesCount = 0;
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  let reasoningTokens: number | undefined;
  let costUsd: number | undefined;
  let finishReason: string | undefined;
  let doneReceived = false;

  const emitReasoning = (piece: string) => {
    if (!piece) return;
    reasoningChars += piece.length;
    if (reasoningText.length < MAX_CAPTURED_REASONING_CHARS) {
      reasoningText += piece.slice(0, MAX_CAPTURED_REASONING_CHARS - reasoningText.length);
    }
    callbacks?.onReasoningDelta?.(piece);
  };

  const emitContent = (piece: string) => {
    if (!piece) return;
    content += piece;
    const count = countStudentIdOccurrences(content);
    if (count > lastDetectedRidesCount) {
      lastDetectedRidesCount = count;
    }
    callbacks?.onContentDelta?.(piece, lastDetectedRidesCount);
  };

  const splitter = createThinkTagSplitter(emitReasoning, emitContent);

  const flushDataEvent = () => {
    if (dataLines.length === 0) return;
    const raw = dataLines.join('\n').trim();
    dataLines = [];
    if (!raw) return;
    if (raw === '[DONE]') {
      doneReceived = true;
      return;
    }
    let parsed: {
      error?: { message?: string; code?: number | string };
      choices?: Array<{
        delta?: Record<string, unknown>;
        message?: Record<string, unknown>;
        finish_reason?: unknown;
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        cost?: number;
        completion_tokens_details?: { reasoning_tokens?: number };
      };
    };
    try {
      parsed = JSON.parse(raw) as typeof parsed;
    } catch {
      return;
    }

    if (parsed.error?.message) {
      const numericCode =
        typeof parsed.error.code === 'number' ? parsed.error.code : 502;
      throw new OpenRouterError(
        `OpenRouter-Stream-Fehler: ${parsed.error.message}`,
        numericCode,
        'OPENROUTER_HTTP_ERROR',
      );
    }

    if (parsed.usage) {
      if (typeof parsed.usage.prompt_tokens === 'number') {
        promptTokens = parsed.usage.prompt_tokens;
      }
      if (typeof parsed.usage.completion_tokens === 'number') {
        completionTokens = parsed.usage.completion_tokens;
      }
      if (typeof parsed.usage.completion_tokens_details?.reasoning_tokens === 'number') {
        reasoningTokens = parsed.usage.completion_tokens_details.reasoning_tokens;
      }
      if (typeof parsed.usage.cost === 'number' && Number.isFinite(parsed.usage.cost)) {
        costUsd = parsed.usage.cost;
      }
    }

    const choice = parsed.choices?.[0];
    if (choice) {
      if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
        finishReason = choice.finish_reason;
      }
      const deltaObj = choice.delta ?? choice.message;
      const extracted = extractReasoningAndContentFromDelta(deltaObj);
      if (extracted.reasoning) {
        emitReasoning(extracted.reasoning);
      }
      if (extracted.content) {
        splitter.pushContent(extracted.content);
      }
    }
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      flushDataEvent();
      return;
    }
    if (line.startsWith(':')) {
      return;
    }
    if (line.startsWith('data:')) {
      if (dataLines.length > 0) {
        const pendingJoined = dataLines.join('\n').trim();
        if (pendingJoined === '[DONE]') {
          flushDataEvent();
        } else {
          try {
            JSON.parse(pendingJoined);
            flushDataEvent();
          } catch {
            // Continuation of multi-line SSE event
          }
        }
      }
      dataLines.push(line.slice(5).trimStart());
    }
  };

  try {
    while (!doneReceived) {
      const { value, done } = await reader.read();
      if (done) break;
      callbacks?.onActivity?.();
      lineBuffer += decoder.decode(value, { stream: true });
      let nlIdx = lineBuffer.indexOf('\n');
      while (nlIdx !== -1) {
        const line = lineBuffer.slice(0, nlIdx);
        lineBuffer = lineBuffer.slice(nlIdx + 1);
        processLine(line);
        if (doneReceived) break;
        nlIdx = lineBuffer.indexOf('\n');
      }
    }
    lineBuffer += decoder.decode();
    if (lineBuffer.length > 0 && !doneReceived) {
      processLine(lineBuffer);
    }
    flushDataEvent();
    splitter.flush();
  } finally {
    reader.releaseLock();
  }

  return {
    content,
    reasoningText,
    reasoningChars,
    detectedRidesCount: Math.max(lastDetectedRidesCount, countStudentIdOccurrences(content)),
    promptTokens,
    completionTokens,
    reasoningTokens,
    costUsd,
    finishReason,
  };
}

async function callOpenRouterJson(
  apiKey: string,
  model: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options?: Pick<AiRuntimeConfig, 'temperature' | 'reasoningEffort'> & {
    timeoutMs?: number;
    stallTimeoutMs?: number;
    abortSignal?: AbortSignal;
    onReasoningDelta?: (delta: string) => void;
    onContentDelta?: (delta: string, detectedRidesCount: number) => void;
  },
): Promise<ParsedOpenRouterStreamResult> {
  const temperature = options?.temperature ?? 0.2;
  const reasoningEffort = options?.reasoningEffort ?? 'default';
  const totalTimeoutMs =
    options?.timeoutMs ?? getOpenRouterTimeoutMs(reasoningEffort);
  const stallTimeoutMs = options?.stallTimeoutMs ?? OPENROUTER_STALL_TIMEOUT_MS;

  if (options?.abortSignal?.aborted) {
    throw new OpenRouterError(
      'KI-Planung wurde vom Benutzer abgebrochen.',
      499,
      'CANCELLED',
    );
  }

  const controller = new AbortController();
  let abortReason: 'cancelled' | 'total_timeout' | 'stall_timeout' | null = null;
  const startedAt = Date.now();
  let lastActivityAt = startedAt;
  let hasReceivedModelTokens = false;

  const onExternalAbort = () => {
    if (!abortReason) abortReason = 'cancelled';
    controller.abort();
  };
  options?.abortSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const intervalMs = Math.min(2_000, Math.max(250, Math.floor(stallTimeoutMs / 4)));
  const watchdog = setInterval(() => {
    const now = Date.now();
    if (options?.abortSignal?.aborted) {
      onExternalAbort();
      return;
    }
    if (now - startedAt >= totalTimeoutMs) {
      abortReason = 'total_timeout';
      controller.abort();
      return;
    }
    const allowedIdleMs = hasReceivedModelTokens
      ? stallTimeoutMs
      : Math.min(
          totalTimeoutMs,
          Math.max(120_000, Math.round(totalTimeoutMs * 0.5)),
        );
    if (now - lastActivityAt >= allowedIdleMs) {
      abortReason = 'stall_timeout';
      controller.abort();
    }
  }, intervalMs);
  watchdog.unref?.();

  const mapAbortToError = (): OpenRouterError => {
    if (abortReason === 'cancelled' || options?.abortSignal?.aborted) {
      return new OpenRouterError(
        'KI-Planung wurde vom Benutzer abgebrochen.',
        499,
        'CANCELLED',
      );
    }
    if (abortReason === 'stall_timeout') {
      return new OpenRouterError(
        `Keine Antwortdaten von OpenRouter seit ${Math.round(stallTimeoutMs / 1000)} Sekunden (Inaktivitäts-Timeout).`,
        504,
        'OPENROUTER_STALL_TIMEOUT',
      );
    }
    return new OpenRouterError(
      `Zeitüberschreitung der KI-Anfrage nach ${Math.round(totalTimeoutMs / 1000)} Sekunden.`,
      504,
      'OPENROUTER_TIMEOUT',
    );
  };

  try {
    let res: Response;
    try {
      res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://instructorroutepilot.vs-net.uk',
          'X-Title': 'InstructorRoutePilot',
        },
        body: JSON.stringify(
          buildOpenRouterChatRequestBody({
            model,
            messages,
            temperature,
            reasoningEffort,
            responseFormatJson: true,
            stream: true,
            includeUsage: true,
          }),
        ),
        signal: controller.signal,
      });
    } catch (err) {
      if (abortReason || controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw mapAbortToError();
      }
      throw err;
    }

    lastActivityAt = Date.now();

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let detail = `HTTP ${res.status}`;
      try {
        const parsedErr = JSON.parse(errText) as { error?: { message?: string } };
        if (parsedErr.error?.message) detail = parsedErr.error.message;
      } catch {
        // Ignore non-JSON error body
      }
      throw new OpenRouterError(
        `OpenRouter-Anfrage fehlgeschlagen (${detail}).`,
        res.status,
        'OPENROUTER_HTTP_ERROR',
      );
    }

    const contentType = (res.headers?.get?.('content-type') ?? '').toLowerCase();
    const isSse = contentType.includes('text/event-stream') && res.body != null;

    if (isSse && res.body) {
      let streamRes: ParsedOpenRouterStreamResult;
      try {
        streamRes = await parseOpenRouterSseResponse(res.body, {
          onActivity: () => {
            lastActivityAt = Date.now();
          },
          onReasoningDelta: (delta) => {
            hasReceivedModelTokens = true;
            lastActivityAt = Date.now();
            options?.onReasoningDelta?.(delta);
          },
          onContentDelta: (delta, detectedCount) => {
            hasReceivedModelTokens = true;
            lastActivityAt = Date.now();
            options?.onContentDelta?.(delta, detectedCount);
          },
        });
      } catch (err) {
        if (
          abortReason ||
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          throw mapAbortToError();
        }
        throw err;
      }

      if (!streamRes.content.trim()) {
        throw new OpenRouterError(
          'OpenRouter hat eine leere Antwort zurückgegeben.',
          502,
          'OPENROUTER_EMPTY',
        );
      }
      return streamRes;
    }

    // Fallback for plain application/json responses or test mocks
    const bodyText = await res.text();
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string };
      choices?: Array<{
        message?: Record<string, unknown>;
        finish_reason?: unknown;
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        cost?: number;
        completion_tokens_details?: { reasoning_tokens?: number };
      };
    };
    if (parsed.error?.message) {
      throw new OpenRouterError(
        `OpenRouter-Fehler: ${parsed.error.message}`,
        502,
        'OPENROUTER_HTTP_ERROR',
      );
    }
    const firstChoice = parsed.choices?.[0];
    const extracted = extractReasoningAndContentFromDelta(firstChoice?.message);
    let capturedReasoning = '';
    let reasoningChars = 0;
    let finalContent = '';
    const splitter = createThinkTagSplitter(
      (rPiece) => {
        reasoningChars += rPiece.length;
        if (capturedReasoning.length < MAX_CAPTURED_REASONING_CHARS) {
          capturedReasoning += rPiece.slice(0, MAX_CAPTURED_REASONING_CHARS - capturedReasoning.length);
        }
        options?.onReasoningDelta?.(rPiece);
      },
      (cPiece) => {
        finalContent += cPiece;
      },
    );
    if (extracted.reasoning) {
      reasoningChars += extracted.reasoning.length;
      capturedReasoning = extracted.reasoning.slice(0, MAX_CAPTURED_REASONING_CHARS);
      options?.onReasoningDelta?.(extracted.reasoning);
    }
    if (extracted.content) {
      splitter.pushContent(extracted.content);
    }
    splitter.flush();

    if (!finalContent.trim()) {
      throw new OpenRouterError(
        'OpenRouter hat eine leere Antwort zurückgegeben.',
        502,
        'OPENROUTER_EMPTY',
      );
    }
    const detectedRidesCount = countStudentIdOccurrences(finalContent);
    options?.onContentDelta?.(finalContent, detectedRidesCount);

    return {
      content: finalContent,
      reasoningText: capturedReasoning,
      reasoningChars,
      detectedRidesCount,
      promptTokens: parsed.usage?.prompt_tokens,
      completionTokens: parsed.usage?.completion_tokens,
      reasoningTokens: parsed.usage?.completion_tokens_details?.reasoning_tokens,
      costUsd:
        typeof parsed.usage?.cost === 'number' && Number.isFinite(parsed.usage.cost)
          ? parsed.usage.cost
          : undefined,
      finishReason:
        typeof firstChoice?.finish_reason === 'string'
          ? firstChoice.finish_reason
          : undefined,
    };
  } finally {
    clearInterval(watchdog);
    options?.abortSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function generateAiSchedulePlan(params: {
  instructorId: string;
  schoolId?: string | null;
  triggeredByUserId?: string | null;
  instructorProfile?: InstructorProfileDto | null;
  rangeStart: string;
  rangeEnd: string;
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  selectedStudentIds?: string[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  rideBuddies?: StudentRideBuddyDto[];
  existingLessons: PlannedRideDto[];
  externalVehicleBusySlots?: ExternalVehicleBusySlot[];
  externalStudentBusySlots?: ExternalStudentBusySlot[];
  customInstruction?: string;
  planningOptions?: AiPlanningOptions;
  fahrlgConfig?: FahrlgComplianceConfig | null;
  specialRideChainConfig?: SpecialRideChainConfig | null;
  darknessOptions?: DarknessCalculationOptions;
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
  modelOverride?: string;
  abortSignal?: AbortSignal;
  preTimings?: { geocodingMs?: number };
  onModelResolved?: (info: {
    model: string;
    reasoningEffort: OpenRouterReasoningEffort;
    timeoutMs: number;
  }) => void;
  onPhase?: (
    phase: AiPlanJobPhase,
    label: string,
    detail?: string,
    meta?: {
      attempt?: number;
      maxRepairPasses?: number;
      resetAttemptTimer?: boolean;
    },
  ) => void;
  onReasoningDelta?: (delta: string) => void;
  onContentProgress?: (detectedRidesCount: number) => void;
}): Promise<AiPlanProposal> {
  const startedAt = Date.now();
  const phaseTimings: AiPlanPhaseTimings = {
    ...(params.preTimings ?? {}),
  };
  const runtime = await getAiRuntimeConfig();
  const usedModel = params.modelOverride?.trim() || runtime.model;
  const timeoutMs = getOpenRouterTimeoutMs(
    runtime.reasoningEffort,
    runtime.timeoutSeconds,
  );
  params.onModelResolved?.({
    model: usedModel,
    reasoningEffort: runtime.reasoningEffort,
    timeoutMs,
  });

  const throwIfCancelled = () => {
    if (params.abortSignal?.aborted) {
      throw new OpenRouterError(
        'KI-Planung wurde vom Benutzer abgebrochen.',
        499,
        'CANCELLED',
      );
    }
  };

  throwIfCancelled();
  const planningOptions = params.planningOptions ?? DEFAULT_AI_PLANNING_OPTIONS;

  let currentPhase: AiPlanJobPhase = 'routing';
  params.onPhase?.('routing', 'OSRM-Straßenmatrix wird berechnet');
  const routingStart = Date.now();
  const coords = collectPlannableCoordinates(
    params.branches,
    params.students,
    params.instructorProfile,
    params.specialLocations,
    params.existingLessons,
  );
  for (const slot of params.externalVehicleBusySlots ?? []) {
    if (typeof slot.pickupLat === 'number' && typeof slot.pickupLng === 'number') {
      coords.push({ lat: slot.pickupLat, lng: slot.pickupLng });
    }
    if (typeof slot.dropoffLat === 'number' && typeof slot.dropoffLng === 'number') {
      coords.push({ lat: slot.dropoffLat, lng: slot.dropoffLng });
    }
  }
  const routingResult = await fetchOsrmDistanceMatrix(coords, params.workRules.routingSettings);
  phaseTimings.routingMs = Date.now() - routingStart;
  throwIfCancelled();

  currentPhase = 'prompt';
  const lockedLessons = params.existingLessons.filter((l) => isRideActiveStatus(l.status));
  const { systemPrompt, userPrompt, session, darknessWindows, templateVars } =
    buildSchedulingPrompts({
      targetInstructorId: params.instructorId,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      instructorProfile: params.instructorProfile,
      branches: params.branches,
      specialLocations: params.specialLocations,
      vehicles: params.vehicles,
      students: params.students,
      selectedStudentIds: params.selectedStudentIds,
      workRules: params.workRules,
      blockedPeriods: params.blockedPeriods,
      scheduleTimeBlocks: params.scheduleTimeBlocks,
      vehicleAvailabilityRules: params.vehicleAvailabilityRules,
      rideBuddies: params.rideBuddies,
      lockedLessons,
      externalVehicleBusySlots: params.externalVehicleBusySlots,
      externalStudentBusySlots: params.externalStudentBusySlots,
      customInstruction: params.customInstruction,
      customSystemPrompt: runtime.systemPrompt || undefined,
      planningOptions,
      fahrlgConfig: params.fahrlgConfig,
      specialRideChainConfig: params.specialRideChainConfig,
      darknessOptions: params.darknessOptions,
      roadMatrix: routingResult.matrix,
      trafficProfile: params.trafficProfile,
      schoolHolidays: params.schoolHolidays,
    });
  params.onPhase?.(
    'prompt',
    'Daten DSGVO-konform pseudonymisiert',
    `${session.students.length} Schüler`,
  );
  const darknessWindowsByDate = Object.fromEntries(darknessWindows.map((d) => [d.date, d]));

  // Safety barrier: assert zero student/branch/vehicle-depot/instructor-home PII leaked into prompts
  const leaks = findLeakedStudentPii(
    `${systemPrompt}\n${userPrompt}`,
    params.students,
    params.branches,
    params.vehicles,
    params.instructorProfile,
    params.specialLocations,
  );
  if (leaks.length > 0) {
    throw new Error(`Datenschutz-Prüfung fehlgeschlagen (${leaks.join(', ')})`);
  }

  void saveLastPlanningSnapshot(
    {
      capturedAt: new Date().toISOString(),
      periodStart: params.rangeStart,
      periodEnd: params.rangeEnd,
      studentCount: session.students.length,
      vehicleCount: session.vehicles.length,
      branchCount: session.branches.length,
      promptVars: templateVars,
      userPrompt,
    },
    params.triggeredByUserId ?? params.instructorId,
  ).catch(() => undefined);

  const anonymizedPreview = {
    systemPrompt,
    userPrompt,
    studentMappings: session.students.map((s) => ({
      anonId: s.anonId,
      realName: s.realName,
      licenseClass: s.licenseClass,
    })),
    branchMappings: session.branches.map((b) => ({
      anonId: b.anonId,
      realName: b.realName,
    })),
    vehicleMappings: session.vehicles.map((v) => ({
      anonId: v.anonId,
      code: v.realCode,
      transmission: v.transmission,
    })),
  };

  if (!runtime.apiKey) {
    params.onPhase?.('fallback', 'Lokaler Optimierungs-Fallback', 'Kein OpenRouter API-Key hinterlegt');
    const fallback = generateLocalHeuristicPlan({
      instructorId: params.instructorId,
      targetInstructorId: params.instructorId,
      instructorProfile: params.instructorProfile,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      branches: params.branches,
      specialLocations: params.specialLocations,
      vehicles: params.vehicles,
      students: params.students,
      selectedStudentIds: params.selectedStudentIds,
      workRules: params.workRules,
      blockedPeriods: params.blockedPeriods,
      scheduleTimeBlocks: params.scheduleTimeBlocks,
      vehicleAvailabilityRules: params.vehicleAvailabilityRules,
      rideBuddies: params.rideBuddies,
      lockedLessons,
      externalVehicleBusySlots: params.externalVehicleBusySlots,
      externalStudentBusySlots: params.externalStudentBusySlots,
      planningOptions,
      fahrlgConfig: params.fahrlgConfig,
      specialRideChainConfig: params.specialRideChainConfig,
      darknessWindows,
      darknessOptions: params.darknessOptions,
      roadMatrix: routingResult.matrix,
      trafficProfile: params.trafficProfile,
      schoolHolidays: params.schoolHolidays,
      session,
      usedModel: 'local-heuristic',
      routingSource: routingResult.source,
      routingWarning: routingResult.warning,
    });
    const totalMs = Date.now() - startedAt;
    phaseTimings.totalMs = totalMs;
    fallback.promptVersionNumber = runtime.systemPromptVersionNumber ?? null;
    fallback.periodStart = params.rangeStart;
    fallback.periodEnd = params.rangeEnd;
    fallback.anonymizedPreview = anonymizedPreview;
    fallback.debugInfo = {
      rawResponse: 'Kein externer KI-Aufruf (kein OpenRouter API-Key hinterlegt).',
      durationMs: totalMs,
      attempts: 0,
      fallbackReason: 'Kein OpenRouter API-Key hinterlegt',
      phaseTimings,
      timeoutMs,
    };
    await fillMissingLessonCoordinates(
      fallback.lessons,
      params.workRules.routingSettings.geocodingMode,
    );
    await recordAiUsageLog({
      schoolId: params.schoolId ?? params.instructorProfile?.schoolId ?? null,
      instructorId: params.instructorId,
      triggeredByUserId: params.triggeredByUserId ?? null,
      feature: 'schedule_plan',
      model: usedModel,
      periodStart: params.rangeStart,
      periodEnd: params.rangeEnd,
      studentCount: session.students.length,
      lessonsProposed: fallback.lessons.length,
      attempts: 0,
      durationMs: totalMs,
      status: 'fallback',
      errorMessage: 'Kein OpenRouter API-Key hinterlegt',
    });
    return fallback;
  }

  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalReasoningTokens = 0;
  let hasReasoningTokenBreakdown = false;
  let totalCostUsd = 0;
  let hasExplicitCostUsd = false;
  let totalReasoningChars = 0;
  let capturedReasoning = '';
  let firstRawResponse = '';
  let latestRawResponse = '';
  let latestFinishReason: string | undefined;
  let attemptsDone = 0;
  let parseIssues: ValidationIssue[] = [];

  const appendCapturedReasoning = (piece: string) => {
    totalReasoningChars += piece.length;
    if (capturedReasoning.length < MAX_CAPTURED_REASONING_CHARS) {
      capturedReasoning += piece.slice(0, MAX_CAPTURED_REASONING_CHARS - capturedReasoning.length);
    }
    params.onReasoningDelta?.(piece);
  };

  try {
    currentPhase = 'ai_waiting';
    params.onPhase?.('ai_waiting', 'Warte auf KI-Antwort', `Modell ${usedModel}`);
    const firstCallStart = Date.now();
    let firstTokenAt: number | null = null;
    let firstReasoningAt: number | null = null;
    let firstContentAt: number | null = null;
    let maxDetectedRides = 0;

    const first = await callOpenRouterJson(
      runtime.apiKey,
      usedModel,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      {
        temperature: runtime.temperature,
        reasoningEffort: runtime.reasoningEffort,
        timeoutMs,
        stallTimeoutMs: OPENROUTER_STALL_TIMEOUT_MS,
        abortSignal: params.abortSignal,
        onReasoningDelta: (delta) => {
          const now = Date.now();
          if (firstTokenAt === null) {
            firstTokenAt = now;
            phaseTimings.firstTokenMs = firstTokenAt - firstCallStart;
          }
          if (firstReasoningAt === null) {
            firstReasoningAt = now;
            currentPhase = 'ai_reasoning';
            params.onPhase?.('ai_reasoning', 'KI analysiert Routen & Regeln');
          }
          appendCapturedReasoning(delta);
        },
        onContentDelta: (_delta, detectedCount) => {
          const now = Date.now();
          if (firstTokenAt === null) {
            firstTokenAt = now;
            phaseTimings.firstTokenMs = firstTokenAt - firstCallStart;
          }
          if (firstContentAt === null) {
            firstContentAt = now;
            if (firstReasoningAt !== null) {
              phaseTimings.reasoningMs = firstContentAt - firstReasoningAt;
            }
            currentPhase = 'ai_generating';
            params.onPhase?.('ai_generating', 'KI schreibt Fahrplan');
          }
          if (detectedCount > maxDetectedRides) {
            maxDetectedRides = detectedCount;
            params.onContentProgress?.(detectedCount);
          }
        },
      },
    );
    const firstCallEnd = Date.now();
    if (firstContentAt !== null) {
      phaseTimings.generationMs = firstCallEnd - firstContentAt;
    } else if (firstReasoningAt !== null) {
      phaseTimings.reasoningMs = firstCallEnd - firstReasoningAt;
    }

    attemptsDone = 1;
    firstRawResponse = first.content;
    latestRawResponse = first.content;
    latestFinishReason = first.finishReason;
    totalPromptTokens += first.promptTokens ?? 0;
    totalCompletionTokens += first.completionTokens ?? 0;
    if (typeof first.reasoningTokens === 'number') {
      totalReasoningTokens += first.reasoningTokens;
      hasReasoningTokenBreakdown = true;
    }
    if (typeof first.costUsd === 'number') {
      totalCostUsd += first.costUsd;
      hasExplicitCostUsd = true;
    }

    let rawContent = first.content;
    const validationContext: ValidationContext = {
      branches: params.branches,
      vehicles: params.vehicles,
      students: params.students,
      workRules: params.workRules,
      blockedPeriods: params.blockedPeriods,
      scheduleTimeBlocks: params.scheduleTimeBlocks,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      planningOptions,
      fahrlgConfig: params.fahrlgConfig,
      specialRideChainConfig: params.specialRideChainConfig,
      darknessWindowsByDate,
      targetInstructorId: params.instructorId,
      externalVehicleBusySlots: params.externalVehicleBusySlots,
      externalStudentBusySlots: params.externalStudentBusySlots,
      rideBuddies: params.rideBuddies,
      roadMatrix: routingResult.matrix,
      trafficProfile: params.trafficProfile,
      schoolHolidays: params.schoolHolidays,
    };

    const buildSuccessProposal = async (proposalInput: {
      summary: string;
      summaryDetails?: AiPlanProposal['summaryDetails'];
      lessons: PlannedRideDto[];
      unscheduled: AiUnscheduledItem[];
      validationIssues: ValidationIssue[];
      usedRepairPass: boolean;
    }): Promise<AiPlanProposal> => {
      await fillMissingLessonCoordinates(
        proposalInput.lessons,
        params.workRules.routingSettings.geocodingMode,
      );
      const durationMs = Date.now() - startedAt;
      phaseTimings.totalMs = durationMs;
      const resolvedCostUsd = hasExplicitCostUsd
        ? totalCostUsd
        : estimateModelCostUsd(usedModel, totalPromptTokens, totalCompletionTokens);
      const costEstimatedFlag = !hasExplicitCostUsd && resolvedCostUsd !== null;

      const result: AiPlanProposal = {
        summary: proposalInput.summary,
        summaryDetails: proposalInput.summaryDetails,
        lessons: proposalInput.lessons,
        unscheduled: proposalInput.unscheduled,
        validationIssues: proposalInput.validationIssues,
        usedModel,
        usedFallback: false,
        anonymizedPreview,
        debugInfo: {
          rawResponse: formatDebugRawResponse(rawContent),
          repairedFromRawResponse:
            proposalInput.usedRepairPass && firstRawResponse
              ? formatDebugRawResponse(firstRawResponse)
              : undefined,
          reasoningText: capturedReasoning || undefined,
          reasoningChars: totalReasoningChars || undefined,
          promptTokens: totalPromptTokens || undefined,
          completionTokens: totalCompletionTokens || undefined,
          reasoningTokens: hasReasoningTokenBreakdown ? totalReasoningTokens : undefined,
          costUsd: resolvedCostUsd ?? undefined,
          costIsEstimated: costEstimatedFlag || undefined,
          durationMs,
          attempts: attemptsDone,
          finishReason: latestFinishReason,
          phaseTimings,
          timeoutMs,
        },
        darknessWindows,
        planningOptions,
        routingSource: routingResult.source,
        routingWarning: routingResult.warning,
        promptVersionNumber: runtime.systemPromptVersionNumber ?? null,
        periodStart: params.rangeStart,
        periodEnd: params.rangeEnd,
      };

      await recordAiUsageLog({
        schoolId: params.schoolId ?? params.instructorProfile?.schoolId ?? null,
        instructorId: params.instructorId,
        triggeredByUserId: params.triggeredByUserId ?? null,
        feature: 'schedule_plan',
        model: usedModel,
        periodStart: params.rangeStart,
        periodEnd: params.rangeEnd,
        studentCount: session.students.length,
        lessonsProposed: proposalInput.lessons.length,
        attempts: attemptsDone,
        promptTokens: totalPromptTokens || undefined,
        completionTokens: totalCompletionTokens || undefined,
        reasoningTokens: hasReasoningTokenBreakdown ? totalReasoningTokens : undefined,
        isEstimated: false,
        costUsd: resolvedCostUsd,
        costIsEstimated: costEstimatedFlag,
        durationMs,
        status: 'success',
      });
      return result;
    };

    type ParsedOutcome = ReturnType<typeof parseAndHydrateAiResponse>;
    let bestValidParsedOutcome: {
      outcome: ParsedOutcome;
      errorCount: number;
      rawContent: string;
    } | null = null;
    let repairFailureErr: unknown = null;

    for (let attempt = 0; attempt <= MAX_AI_REPAIR_PASSES; attempt += 1) {
      throwIfCancelled();
      currentPhase = 'validating';
      params.onPhase?.(
        'validating',
        attempt === 0
          ? 'Fahrplan wird gegen alle Regeln geprüft'
          : `Korrigierter Fahrplan wird geprüft (${attempt}/${MAX_AI_REPAIR_PASSES})`,
      );
      const valStart = Date.now();
      const outcome = parseAndHydrateAiResponse({
        rawContent,
        instructorId: params.instructorId,
        instructorProfile: params.instructorProfile,
        rangeStart: params.rangeStart,
        rangeEnd: params.rangeEnd,
        branches: params.branches,
        specialLocations: params.specialLocations,
        vehicles: params.vehicles,
        students: params.students,
        workRules: params.workRules,
        blockedPeriods: params.blockedPeriods,
        scheduleTimeBlocks: params.scheduleTimeBlocks,
        lockedLessons,
        externalVehicleBusySlots: params.externalVehicleBusySlots,
        externalStudentBusySlots: params.externalStudentBusySlots,
        rideBuddies: params.rideBuddies,
        session,
        planningOptions,
        fahrlgConfig: params.fahrlgConfig,
        specialRideChainConfig: params.specialRideChainConfig,
        darknessWindowsByDate,
        roadMatrix: routingResult.matrix,
        trafficProfile: params.trafficProfile,
        schoolHolidays: params.schoolHolidays,
      });
      phaseTimings.validationMs = (phaseTimings.validationMs ?? 0) + (Date.now() - valStart);

      if (outcome.parseError && outcome.parseError.length > 0) {
        parseIssues = outcome.parseError;
      } else {
        const errors = outcome.validationIssues.filter((i) => i.severity === 'error');
        if (outcome.lessons.length > 0) {
          const isBetter =
            !bestValidParsedOutcome ||
            errors.length < bestValidParsedOutcome.errorCount ||
            (errors.length === bestValidParsedOutcome.errorCount &&
              outcome.lessons.length > bestValidParsedOutcome.outcome.lessons.length);
          if (isBetter) {
            bestValidParsedOutcome = {
              outcome,
              errorCount: errors.length,
              rawContent,
            };
          }
        }
        if (errors.length === 0) {
          return await buildSuccessProposal({
            summary: outcome.summary,
            summaryDetails: outcome.summaryDetails,
            lessons: outcome.lessons,
            unscheduled: outcome.unscheduled,
            validationIssues: outcome.validationIssues,
            usedRepairPass: attempt > 0,
          });
        }
        parseIssues = errors;
      }

      if (attempt < MAX_AI_REPAIR_PASSES) {
        throwIfCancelled();
        if (!runtime.allowAutoRepair) {
          if (bestValidParsedOutcome) {
            break;
          }
          throw new OpenRouterError(
            `KI-Vorschlag enthielt ${parseIssues.length} Konflikt(e); automatischer Korrekturlauf ist im Admin-Bereich deaktiviert.`,
            422,
            'VALIDATION_FAILED',
          );
        }

        const repairPass = attempt + 1;
        const repairTimeoutMs = getRepairTimeoutMs(timeoutMs);
        attemptsDone = repairPass + 1;
        currentPhase = 'ai_repairing';
        params.onPhase?.(
          'ai_repairing',
          `Automatischer Korrekturlauf ${repairPass}/${MAX_AI_REPAIR_PASSES}`,
          `${parseIssues.length} Konflikt(e)/Hinweis(e) werden korrigiert`,
          {
            attempt: repairPass + 1,
            maxRepairPasses: MAX_AI_REPAIR_PASSES,
            resetAttemptTimer: true,
          },
        );
        appendCapturedReasoning(
          `\n\n--- Korrekturlauf ${repairPass}/${MAX_AI_REPAIR_PASSES} (${parseIssues.length} Konflikt(e)) ---\n`,
        );

        const repairStart = Date.now();
        const sourceRawForRepair = rawContent.trim()
          ? rawContent
          : (bestValidParsedOutcome?.rawContent ?? firstRawResponse);
        const repairPrompt = buildRepairPrompt(
          sourceRawForRepair,
          parseIssues,
          session,
          params.students,
          params.branches,
          params.vehicles,
          params.instructorProfile,
        );
        let repairMaxDetectedRides = 0;
        try {
          const repaired = await callOpenRouterJson(
            runtime.apiKey,
            usedModel,
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
              { role: 'assistant', content: sourceRawForRepair },
              { role: 'user', content: repairPrompt },
            ],
            {
              temperature: runtime.temperature,
              reasoningEffort: getRepairReasoningEffort(runtime.reasoningEffort),
              timeoutMs: repairTimeoutMs,
              stallTimeoutMs: OPENROUTER_STALL_TIMEOUT_MS,
              abortSignal: params.abortSignal,
              onReasoningDelta: (delta) => appendCapturedReasoning(delta),
              onContentDelta: (_delta, detectedCount) => {
                if (detectedCount > repairMaxDetectedRides) {
                  repairMaxDetectedRides = detectedCount;
                  params.onContentProgress?.(detectedCount);
                }
              },
            },
          );
          phaseTimings.repairMs = (phaseTimings.repairMs ?? 0) + (Date.now() - repairStart);
          totalPromptTokens += repaired.promptTokens ?? 0;
          totalCompletionTokens += repaired.completionTokens ?? 0;
          if (typeof repaired.reasoningTokens === 'number') {
            totalReasoningTokens += repaired.reasoningTokens;
            hasReasoningTokenBreakdown = true;
          }
          if (typeof repaired.costUsd === 'number') {
            totalCostUsd += repaired.costUsd;
            hasExplicitCostUsd = true;
          }
          rawContent = repaired.content;
          latestRawResponse = repaired.content;
          latestFinishReason = repaired.finishReason ?? latestFinishReason;
        } catch (repairErr) {
          phaseTimings.repairMs = (phaseTimings.repairMs ?? 0) + (Date.now() - repairStart);
          if (
            params.abortSignal?.aborted ||
            (repairErr instanceof OpenRouterError && repairErr.errorCode === 'CANCELLED')
          ) {
            throw repairErr;
          }
          if (bestValidParsedOutcome) {
            repairFailureErr = repairErr;
            break;
          }
          throw repairErr;
        }
      }
    }

    if (bestValidParsedOutcome) {
      const salvaged = salvageConflictFreeAiSchedule({
        lessons: bestValidParsedOutcome.outcome.lessons,
        unscheduled: bestValidParsedOutcome.outcome.unscheduled,
        summary: bestValidParsedOutcome.outcome.summary,
        summaryDetails: bestValidParsedOutcome.outcome.summaryDetails,
        lockedLessons,
        validationContext,
        rangeStart: params.rangeStart,
        rangeEnd: params.rangeEnd,
        students: params.students,
        workRules: params.workRules,
      });
      if (salvaged) {
        rawContent = bestValidParsedOutcome.rawContent;
        return await buildSuccessProposal({
          summary: salvaged.summary,
          summaryDetails: salvaged.summaryDetails,
          lessons: salvaged.lessons,
          unscheduled: salvaged.unscheduled,
          validationIssues: salvaged.validationIssues,
          usedRepairPass: attemptsDone > 1,
        });
      }
    }

    if (repairFailureErr) {
      throw repairFailureErr;
    }

    throw new OpenRouterError(
      `KI-Antwort konnte nach ${Math.max(0, attemptsDone - 1)} Korrekturlauf/Korrekturläufen nicht konfliktfrei übernommen werden (${parseIssues[0]?.code ?? 'VALIDATION'})`,
      422,
      'VALIDATION_FAILED',
    );
  } catch (err) {
    if (
      params.abortSignal?.aborted ||
      (err instanceof OpenRouterError && err.errorCode === 'CANCELLED')
    ) {
      const cancelDurationMs = Date.now() - startedAt;
      const hasReal = totalPromptTokens > 0 || totalCompletionTokens > 0;
      const estPrompt = hasReal
        ? totalPromptTokens
        : estimateTokensFromChars(systemPrompt.length + userPrompt.length);
      const estReasoning = hasReasoningTokenBreakdown
        ? totalReasoningTokens
        : estimateTokensFromChars(totalReasoningChars);
      const estCompletion = hasReal
        ? totalCompletionTokens
        : estimateTokensFromChars(totalReasoningChars + latestRawResponse.length);
      const cancelCostUsd = hasExplicitCostUsd
        ? totalCostUsd
        : estimateModelCostUsd(usedModel, estPrompt, estCompletion);

      await recordAiUsageLog({
        schoolId: params.schoolId ?? params.instructorProfile?.schoolId ?? null,
        instructorId: params.instructorId,
        triggeredByUserId: params.triggeredByUserId ?? null,
        feature: 'schedule_plan',
        model: usedModel,
        periodStart: params.rangeStart,
        periodEnd: params.rangeEnd,
        studentCount: session.students.length,
        lessonsProposed: 0,
        attempts: attemptsDone,
        promptTokens: estPrompt || undefined,
        completionTokens: estCompletion || undefined,
        reasoningTokens: estReasoning || undefined,
        isEstimated: !hasReal,
        costUsd: cancelCostUsd,
        costIsEstimated: !hasExplicitCostUsd && cancelCostUsd !== null,
        durationMs: cancelDurationMs,
        status: 'cancelled',
        errorMessage: 'KI-Planung wurde vom Benutzer abgebrochen.',
      });

      throw new OpenRouterError(
        'KI-Planung wurde vom Benutzer abgebrochen.',
        499,
        'CANCELLED',
      );
    }

    const durationMs = Date.now() - startedAt;
    phaseTimings.totalMs = durationMs;
    const rawErrMsg = err instanceof Error ? err.message : 'Unbekannter KI-Fehler';
    const errorCode =
      err instanceof OpenRouterError && err.errorCode
        ? err.errorCode
        : parseIssues.length > 0
          ? 'VALIDATION_FAILED'
          : 'AI_PLANNING_ERROR';
    const isTimeoutErr =
      errorCode === 'OPENROUTER_TIMEOUT' || errorCode === 'OPENROUTER_STALL_TIMEOUT';
    const diagOutcome = isTimeoutErr
      ? ('timeout' as const)
      : err instanceof OpenRouterError && err.status >= 400
        ? ('error' as const)
        : ('fallback' as const);

    const hasRealTokens = totalPromptTokens > 0 || totalCompletionTokens > 0;
    const recordedPromptTokens = hasRealTokens
      ? totalPromptTokens
      : estimateTokensFromChars(systemPrompt.length + userPrompt.length);
    const recordedReasoningTokens = hasReasoningTokenBreakdown
      ? totalReasoningTokens
      : estimateTokensFromChars(totalReasoningChars);
    const recordedCompletionTokens = hasRealTokens
      ? totalCompletionTokens
      : estimateTokensFromChars(totalReasoningChars + latestRawResponse.length);
    const tokensEstimatedFlag = !hasRealTokens;
    const resolvedCostUsd = hasExplicitCostUsd
      ? totalCostUsd
      : estimateModelCostUsd(
          usedModel,
          recordedPromptTokens,
          recordedCompletionTokens,
        );
    const costEstimatedFlag =
      (!hasExplicitCostUsd && resolvedCostUsd !== null) || tokensEstimatedFlag;

    const sanitizedFallbackReason = sanitizeFreeTextForAi(
      rawErrMsg,
      session,
      params.students,
      params.branches,
      params.vehicles,
      params.instructorProfile,
    );
    const sanitizedValidationErrors = parseIssues.map((i) => {
      const msg = sanitizeFreeTextForAi(
        i.message,
        session,
        params.students,
        params.branches,
        params.vehicles,
        params.instructorProfile,
      );
      return `[${i.code}${i.date ? ` · ${i.date}` : ''}] ${msg}`;
    });

    params.onPhase?.('fallback', 'KI-Fallback auf lokale Heuristik', sanitizedFallbackReason);

    const fallback = generateLocalHeuristicPlan({
      instructorId: params.instructorId,
      targetInstructorId: params.instructorId,
      instructorProfile: params.instructorProfile,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      branches: params.branches,
      specialLocations: params.specialLocations,
      vehicles: params.vehicles,
      students: params.students,
      selectedStudentIds: params.selectedStudentIds,
      workRules: params.workRules,
      blockedPeriods: params.blockedPeriods,
      scheduleTimeBlocks: params.scheduleTimeBlocks,
      vehicleAvailabilityRules: params.vehicleAvailabilityRules,
      rideBuddies: params.rideBuddies,
      lockedLessons,
      externalVehicleBusySlots: params.externalVehicleBusySlots,
      externalStudentBusySlots: params.externalStudentBusySlots,
      planningOptions,
      fahrlgConfig: params.fahrlgConfig,
      specialRideChainConfig: params.specialRideChainConfig,
      darknessWindows,
      darknessOptions: params.darknessOptions,
      roadMatrix: routingResult.matrix,
      trafficProfile: params.trafficProfile,
      schoolHolidays: params.schoolHolidays,
      session,
      usedModel: `${usedModel} (Fallback)`,
      routingSource: routingResult.source,
      routingWarning: rawErrMsg,
    });
    const rawResponseFormatted = latestRawResponse
      ? formatDebugRawResponse(latestRawResponse)
      : `Keine KI-Antwort erhalten (${sanitizedFallbackReason}).`;
    const repairedFromFormatted =
      attemptsDone > 1 && firstRawResponse
        ? formatDebugRawResponse(firstRawResponse)
        : undefined;

    await fillMissingLessonCoordinates(
      fallback.lessons,
      params.workRules.routingSettings.geocodingMode,
    );

    const planningLogId = await recordAiUsageLog({
      schoolId: params.schoolId ?? params.instructorProfile?.schoolId ?? null,
      instructorId: params.instructorId,
      triggeredByUserId: params.triggeredByUserId ?? null,
      feature: 'schedule_plan',
      model: usedModel,
      periodStart: params.rangeStart,
      periodEnd: params.rangeEnd,
      studentCount: session.students.length,
      lessonsProposed: fallback.lessons.length,
      attempts: attemptsDone,
      promptTokens: recordedPromptTokens || undefined,
      completionTokens: recordedCompletionTokens || undefined,
      reasoningTokens: recordedReasoningTokens || undefined,
      isEstimated: tokensEstimatedFlag,
      costUsd: resolvedCostUsd,
      costIsEstimated: costEstimatedFlag,
      durationMs,
      status: isTimeoutErr ? 'timeout' : 'fallback',
      errorMessage: rawErrMsg,
    });

    const diagSaved = await recordServerAiDiagnostic({
      planningLogId,
      schoolId: params.schoolId ?? params.instructorProfile?.schoolId ?? null,
      instructorId: params.instructorId,
      outcome: diagOutcome,
      model: usedModel,
      reasoningEffort: runtime.reasoningEffort,
      temperature: runtime.temperature,
      timeoutMs,
      periodStart: params.rangeStart,
      periodEnd: params.rangeEnd,
      studentCount: session.students.length,
      lessonsProposed: fallback.lessons.length,
      routingSource: routingResult.source,
      failedPhase: currentPhase,
      errorCode,
      errorMessage: sanitizedFallbackReason,
      durationMs,
      promptTokens: recordedPromptTokens || undefined,
      completionTokens: recordedCompletionTokens || undefined,
      reasoningChars: totalReasoningChars,
      finishReason: latestFinishReason,
      attempts: attemptsDone,
      phaseTimings,
      validationErrors: sanitizedValidationErrors,
      reasoningExcerpt: capturedReasoning || undefined,
      rawResponseExcerpt: rawResponseFormatted,
      userPromptExcerpt: userPrompt,
    });

    fallback.promptVersionNumber = runtime.systemPromptVersionNumber ?? null;
    fallback.periodStart = params.rangeStart;
    fallback.periodEnd = params.rangeEnd;
    fallback.anonymizedPreview = anonymizedPreview;
    fallback.debugInfo = {
      rawResponse: rawResponseFormatted,
      repairedFromRawResponse: repairedFromFormatted,
      reasoningText: capturedReasoning || undefined,
      reasoningChars: totalReasoningChars || undefined,
      promptTokens: recordedPromptTokens || undefined,
      completionTokens: recordedCompletionTokens || undefined,
      reasoningTokens: recordedReasoningTokens || undefined,
      tokensEstimated: tokensEstimatedFlag || undefined,
      costUsd: resolvedCostUsd ?? undefined,
      costIsEstimated: costEstimatedFlag || undefined,
      durationMs,
      attempts: attemptsDone,
      finishReason: latestFinishReason,
      fallbackReason: sanitizedFallbackReason,
      validationErrors:
        sanitizedValidationErrors.length > 0 ? sanitizedValidationErrors : undefined,
      phaseTimings,
      diagnosticReportId: diagSaved?.id,
      diagnosticReportCode: diagSaved?.reportCode,
      errorCode,
      timeoutMs,
    };

    return fallback;
  }
}
