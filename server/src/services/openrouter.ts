import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getPool } from '../db.js';
import type {
  AiPlanProposal,
  BlockedPeriodDto,
  BranchDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import {
  type AnonymizationSession,
  deanonymizeText,
  findLeakedStudentPii,
  resolveRealBranchId,
  resolveRealStudentId,
  resolveRealVehicleFromAnon,
} from './anonymizer.js';
import {
  branchToLocation,
  estimateLocationTravel,
  formatAddress,
  type RoadMatrix,
  studentHomeToLocation,
} from './distance.js';
import { generateLocalHeuristicPlan } from './localOptimizer.js';
import { buildRepairPrompt, buildSchedulingPrompts } from './promptBuilder.js';
import {
  collectPlannableCoordinates,
  fetchOsrmDistanceMatrix,
  fillMissingLessonCoordinates,
} from './routing.js';
import { getAiRuntimeConfig } from './settings.js';
import { validateSchedulePlan } from './validator.js';
import { resolveRequiredVehicle } from './vehicles.js';

const aiRawLessonSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  studentId: z.string().min(1),
  branchId: z.string().optional(),
  vehicleId: z.string().optional(),
  transmission: z.enum(['manual', 'automatic']).optional(),
  pickupType: z.enum(['home', 'branch', 'handoff', 'custom']).default('home'),
  pickupLabel: z.string().optional(),
  pickupAddress: z.string().optional(),
  dropoffType: z.enum(['home', 'branch', 'handoff', 'custom']).default('branch'),
  dropoffLabel: z.string().optional(),
  dropoffAddress: z.string().optional(),
  estimatedDeadheadMinutes: z.number().min(0).max(240).optional(),
  estimatedDeadheadKm: z.number().min(0).max(400).optional(),
  optimizationNote: z.string().optional(),
});

const aiRawResponseSchema = z.object({
  summary: z.string().optional().default(''),
  lessons: z.array(aiRawLessonSchema).default([]),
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

export interface OpenRouterModelInfo {
  id: string;
  name: string;
  contextLength?: number;
  promptPricePerMillion?: string;
  completionPricePerMillion?: string;
}

export class OpenRouterError extends Error {
  public readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'OpenRouterError';
    this.status = status;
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
    throw new OpenRouterError(`OpenRouter-Modellliste fehlgeschlagen (HTTP ${res.status}).`, res.status);
  }

  const parsed = (await res.json()) as { data?: Array<Record<string, unknown>> };
  const list = Array.isArray(parsed.data) ? parsed.data : [];
  return list
    .filter((item) => typeof item.id === 'string')
    .map((item) => {
      const pricing = (item.pricing as Record<string, unknown> | undefined) ?? {};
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

export async function testOpenRouterConnection(override?: {
  apiKey?: string;
  model?: string;
}): Promise<{ ok: boolean; model: string; message: string }> {
  const runtime = await getAiRuntimeConfig();
  const apiKey = override?.apiKey?.trim() || runtime.apiKey;
  const model = override?.model?.trim() || runtime.model;

  if (!apiKey) {
    return {
      ok: false,
      model,
      message: 'Kein OpenRouter API-Key auf dem Server hinterlegt.',
    };
  }

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://instructorroutepilot.vs-net.uk',
        'X-Title': 'InstructorRoutePilot',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Antworte nur mit OK.' }],
        max_tokens: 12,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(20_000),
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

    return { ok: true, model, message: `Verbindung zu ${model} erfolgreich getestet.` };
  } catch (err) {
    return {
      ok: false,
      model,
      message: err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.',
    };
  }
}

function hydrateAiLessons(
  instructorId: string,
  rawLessons: z.infer<typeof aiRawResponseSchema>['lessons'],
  branches: BranchDto[],
  vehicles: VehicleDto[],
  students: StudentDto[],
  workRules: WorkRulesDto,
  session: AnonymizationSession,
  roadMatrix?: RoadMatrix,
): PlannedRideDto[] {
  const scheduledOffset = new Map<string, number>();

  return rawLessons.map((raw) => {
    const realStudentId = resolveRealStudentId(raw.studentId, session);
    const student = students.find((s) => s.id === realStudentId);

    const realBranchId = resolveRealBranchId(raw.branchId, session);
    const branch =
      branches.find((b) => b.id === realBranchId) ??
      (student?.defaultBranchId ? branches.find((b) => b.id === student.defaultBranchId) : undefined) ??
      branches.find((b) => b.isActive) ??
      branches[0];

    const anonVeh = resolveRealVehicleFromAnon(raw.vehicleId, session);
    const matchedVeh = anonVeh
      ? vehicles.find((v) => v.id === anonVeh.realId)
      : undefined;

    const offset = scheduledOffset.get(realStudentId) ?? 0;
    scheduledOffset.set(realStudentId, offset + 1);
    const expectedVeh = student
      ? resolveRequiredVehicle({
          student,
          lessonNumber: student.completedLessonsCount + 1 + offset,
          vehicles,
          rules: workRules,
          lessonOverrideVehicleId: matchedVeh?.id,
          lessonOverrideTransmission: raw.transmission ?? matchedVeh?.transmission,
        })
      : {
          transmission: raw.transmission ?? matchedVeh?.transmission ?? 'manual',
          vehicleId: matchedVeh?.id ?? null,
          vehicleCode: matchedVeh?.code ?? 'RMB 828',
          vehicleLabel: matchedVeh?.label ?? 'Schaltfahrzeug',
        };

    const resolveEndpoint = (
      type: PlannedRideDto['pickupType'],
      rawLabel: string | undefined,
      rawAddress: string | undefined,
      fallback: string,
    ): { label: string; address: string; lat: number | null; lng: number | null } => {
      if (type === 'home' && student) {
        return {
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
      if (type === 'branch' && branch) {
        return {
          label: branch.name,
          address: formatAddress({
            street: branch.street,
            postalCode: branch.postalCode,
            city: branch.city,
          }),
          lat: branch.lat,
          lng: branch.lng,
        };
      }
      const tokenMatch = rawLabel?.match(/\b(X\d+)\b/i);
      if (tokenMatch) {
        const custom = session.customByAnonId[tokenMatch[1].toUpperCase()];
        if (custom) {
          return { label: custom.realLabel, address: custom.realAddress, lat: null, lng: null };
        }
      }
      return {
        label: rawLabel?.trim() ? deanonymizeText(rawLabel.trim(), session) : fallback,
        address: rawAddress?.trim()
          ? deanonymizeText(rawAddress.trim(), session)
          : branch
            ? formatAddress({ street: branch.street, postalCode: branch.postalCode, city: branch.city })
            : '',
        lat: null,
        lng: null,
      };
    };

    const pickup = resolveEndpoint(raw.pickupType, raw.pickupLabel, raw.pickupAddress, 'Abholort');
    const dropoff = resolveEndpoint(raw.dropoffType, raw.dropoffLabel, raw.dropoffAddress, 'Zielort');

    const [sh, sm] = raw.startTime.split(':').map(Number);
    const [eh, em] = raw.endTime.split(':').map(Number);
    const durationMin = Math.max(15, eh * 60 + em - (sh * 60 + sm));

    let deadheadMin = raw.estimatedDeadheadMinutes;
    let deadheadKm = raw.estimatedDeadheadKm;
    if (deadheadMin === undefined && student && branch) {
      const est = estimateLocationTravel(
        branchToLocation(branch),
        studentHomeToLocation(student),
        roadMatrix,
      );
      deadheadMin = est.minutes;
      deadheadKm = est.km;
    }

    return {
      id: randomUUID(),
      instructorId,
      studentId: realStudentId,
      branchId: branch?.id ?? null,
      vehicleId: expectedVeh.vehicleId,
      transmission: expectedVeh.transmission,
      vehicleCode: expectedVeh.vehicleCode,
      vehicleLabel: expectedVeh.vehicleLabel,
      date: raw.date,
      startTime: raw.startTime,
      endTime: raw.endTime,
      durationMin,
      pickupType: raw.pickupType,
      pickupLabel: pickup.label,
      pickupAddress: pickup.address,
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      dropoffType: raw.dropoffType,
      dropoffLabel: dropoff.label,
      dropoffAddress: dropoff.address,
      dropoffLat: dropoff.lat,
      dropoffLng: dropoff.lng,
      estimatedDeadheadMin: Math.round(deadheadMin ?? 0),
      estimatedDeadheadKm: Math.round((deadheadKm ?? 0) * 10) / 10,
      status: 'draft',
      aiNote: raw.optimizationNote ? deanonymizeText(raw.optimizationNote, session) : null,
      source: 'ai',
    };
  });
}

async function callOpenRouterJson(
  apiKey: string,
  model: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
): Promise<{
  content: string;
  promptTokens?: number;
  completionTokens?: number;
}> {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://instructorroutepilot.vs-net.uk',
      'X-Title': 'InstructorRoutePilot',
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages,
    }),
    signal: AbortSignal.timeout(60_000),
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw new OpenRouterError(`OpenRouter-Anfrage fehlgeschlagen (HTTP ${res.status}).`, res.status);
  }
  const parsed = JSON.parse(bodyText) as {
    choices?: Array<{ message?: { content?: unknown } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = parsed.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new OpenRouterError('OpenRouter hat eine leere Antwort zurückgegeben.');
  }
  return {
    content,
    promptTokens: parsed.usage?.prompt_tokens,
    completionTokens: parsed.usage?.completion_tokens,
  };
}

async function logAiPlanningRun(entry: {
  instructorId: string;
  model: string;
  periodStart: string;
  periodEnd: string;
  lessonsProposed: number;
  promptTokens?: number;
  completionTokens?: number;
  durationMs: number;
  status: 'success' | 'fallback' | 'error';
  errorMessage?: string;
}): Promise<void> {
  try {
    await getPool().query(
      `INSERT INTO ai_planning_logs (
         instructor_id, model, period_start, period_end, lessons_proposed,
         prompt_tokens, completion_tokens, duration_ms, status, error_message
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        entry.instructorId,
        entry.model,
        entry.periodStart,
        entry.periodEnd,
        entry.lessonsProposed,
        entry.promptTokens ?? null,
        entry.completionTokens ?? null,
        entry.durationMs,
        entry.status,
        entry.errorMessage ?? null,
      ],
    );
  } catch {
    // Non-fatal logging
  }
}

export async function generateAiSchedulePlan(params: {
  instructorId: string;
  rangeStart: string;
  rangeEnd: string;
  branches: BranchDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  selectedStudentIds?: string[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  existingLessons: PlannedRideDto[];
  customInstruction?: string;
  modelOverride?: string;
}): Promise<AiPlanProposal> {
  const startedAt = Date.now();
  const runtime = await getAiRuntimeConfig();
  const usedModel = params.modelOverride?.trim() || runtime.model;

  const coords = collectPlannableCoordinates(params.branches, params.students);
  const routingResult = await fetchOsrmDistanceMatrix(coords, params.workRules.routingSettings);

  const lockedLessons = params.existingLessons.filter((l) => l.status !== 'cancelled');
  const { systemPrompt, userPrompt, session } = buildSchedulingPrompts({
    rangeStart: params.rangeStart,
    rangeEnd: params.rangeEnd,
    branches: params.branches,
    vehicles: params.vehicles,
    students: params.students,
    selectedStudentIds: params.selectedStudentIds,
    workRules: params.workRules,
    blockedPeriods: params.blockedPeriods,
    lockedLessons,
    customInstruction: params.customInstruction,
    roadMatrix: routingResult.matrix,
  });

  // Safety barrier: assert zero PII leaked into prompts
  const leaks = findLeakedStudentPii(
    `${systemPrompt}\n${userPrompt}`,
    params.students,
    params.branches,
    params.vehicles,
  );
  if (leaks.length > 0) {
    throw new Error(`Datenschutz-Prüfung fehlgeschlagen (${leaks.join(', ')})`);
  }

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
    const fallback = generateLocalHeuristicPlan({
      instructorId: params.instructorId,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      branches: params.branches,
      vehicles: params.vehicles,
      students: params.students,
      selectedStudentIds: params.selectedStudentIds,
      workRules: params.workRules,
      blockedPeriods: params.blockedPeriods,
      lockedLessons,
      roadMatrix: routingResult.matrix,
      session,
      usedModel: 'local-heuristic',
      routingSource: routingResult.source,
      routingWarning: routingResult.warning,
    });
    await fillMissingLessonCoordinates(
      fallback.lessons,
      params.workRules.routingSettings.geocodingMode,
    );
    await logAiPlanningRun({
      instructorId: params.instructorId,
      model: usedModel,
      periodStart: params.rangeStart,
      periodEnd: params.rangeEnd,
      lessonsProposed: fallback.lessons.length,
      durationMs: Date.now() - startedAt,
      status: 'fallback',
      errorMessage: 'Kein OpenRouter API-Key hinterlegt',
    });
    return fallback;
  }

  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;

  try {
    const first = await callOpenRouterJson(runtime.apiKey, usedModel, [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ]);
    totalPromptTokens += first.promptTokens ?? 0;
    totalCompletionTokens += first.completionTokens ?? 0;

    let rawContent = first.content;
    let parsedRaw: z.infer<typeof aiRawResponseSchema> | null = null;
    let parseIssues = [] as ReturnType<typeof validateSchedulePlan>;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const jsonObj = extractJsonFromText(rawContent);
        const schemaRes = aiRawResponseSchema.safeParse(jsonObj);
        if (!schemaRes.success) {
          parseIssues = schemaRes.error.issues.map((iss, idx) => ({
            id: `SCHEMA_${idx}`,
            severity: 'error' as const,
            code: 'INVALID_JSON_SCHEMA',
            message: `${iss.path.join('.') || 'json'}: ${iss.message}`,
          }));
        } else {
          parsedRaw = schemaRes.data;
          const hydrated = hydrateAiLessons(
            params.instructorId,
            parsedRaw.lessons,
            params.branches,
            params.vehicles,
            params.students,
            params.workRules,
            session,
            routingResult.matrix,
          );
          const issues = validateSchedulePlan(hydrated, lockedLessons, {
            branches: params.branches,
            vehicles: params.vehicles,
            students: params.students,
            workRules: params.workRules,
            blockedPeriods: params.blockedPeriods,
            rangeStart: params.rangeStart,
            rangeEnd: params.rangeEnd,
          });
          const errors = issues.filter((i) => i.severity === 'error');
          if (errors.length === 0) {
            await fillMissingLessonCoordinates(
              hydrated,
              params.workRules.routingSettings.geocodingMode,
            );
            const result: AiPlanProposal = {
              summary: deanonymizeText(parsedRaw.summary || 'KI-Plan erstellt.', session),
              lessons: hydrated,
              unscheduled: parsedRaw.unscheduled.map((u) => {
                const realSid = resolveRealStudentId(u.studentId, session);
                const s = params.students.find((x) => x.id === realSid);
                return {
                  studentId: realSid,
                  studentName: s?.fullName || deanonymizeText(u.studentName || u.studentId, session),
                  requestedLessons: u.requestedLessons,
                  scheduledLessons: u.scheduledLessons,
                  reason: deanonymizeText(u.reason, session),
                };
              }),
              validationIssues: issues,
              usedModel,
              usedFallback: false,
              anonymizedPreview,
              routingSource: routingResult.source,
              routingWarning: routingResult.warning,
            };

            await logAiPlanningRun({
              instructorId: params.instructorId,
              model: usedModel,
              periodStart: params.rangeStart,
              periodEnd: params.rangeEnd,
              lessonsProposed: hydrated.length,
              promptTokens: totalPromptTokens || undefined,
              completionTokens: totalCompletionTokens || undefined,
              durationMs: Date.now() - startedAt,
              status: 'success',
            });
            return result;
          }
          parseIssues = errors;
        }
      } catch (err) {
        parseIssues = [
          {
            id: 'PARSE_ERR',
            severity: 'error',
            code: 'INVALID_JSON',
            message: err instanceof Error ? err.message : 'Ungültiges JSON',
          },
        ];
      }

      if (attempt === 0) {
        const repairPrompt = buildRepairPrompt(
          rawContent,
          parseIssues,
          session,
          params.students,
          params.branches,
          params.vehicles,
        );
        const repaired = await callOpenRouterJson(runtime.apiKey, usedModel, [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
          { role: 'assistant', content: rawContent },
          { role: 'user', content: repairPrompt },
        ]);
        totalPromptTokens += repaired.promptTokens ?? 0;
        totalCompletionTokens += repaired.completionTokens ?? 0;
        rawContent = repaired.content;
      }
    }

    throw new OpenRouterError(
      `KI-Antwort konnte nach Korrektur nicht konfliktfrei übernommen werden (${parseIssues[0]?.code ?? 'VALIDATION'})`,
    );
  } catch (err) {
    const fallback = generateLocalHeuristicPlan({
      instructorId: params.instructorId,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      branches: params.branches,
      vehicles: params.vehicles,
      students: params.students,
      selectedStudentIds: params.selectedStudentIds,
      workRules: params.workRules,
      blockedPeriods: params.blockedPeriods,
      lockedLessons,
      roadMatrix: routingResult.matrix,
      session,
      usedModel: `${usedModel} (Fallback)`,
      routingSource: routingResult.source,
      routingWarning: err instanceof Error ? err.message : routingResult.warning,
    });
    fallback.anonymizedPreview = anonymizedPreview;
    await fillMissingLessonCoordinates(
      fallback.lessons,
      params.workRules.routingSettings.geocodingMode,
    );

    await logAiPlanningRun({
      instructorId: params.instructorId,
      model: usedModel,
      periodStart: params.rangeStart,
      periodEnd: params.rangeEnd,
      lessonsProposed: fallback.lessons.length,
      promptTokens: totalPromptTokens || undefined,
      completionTokens: totalCompletionTokens || undefined,
      durationMs: Date.now() - startedAt,
      status: 'fallback',
      errorMessage: err instanceof Error ? err.message : 'Unbekannter KI-Fehler',
    });

    return fallback;
  }
}
