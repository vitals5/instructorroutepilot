import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  AdminAiUsageInstructorRowDto,
  AdminAiUsageModelRowDto,
  AdminAiUsageReportDto,
  AdminAiUsageSchoolRowDto,
  AiPlanningLimitsDto,
  AiUsageFeature,
} from '../types.js';
import { getAiRuntimeConfig } from './settings.js';
import { escapeCsvExportCellSafe } from './spreadsheetParser.js';

interface CachedModelPrice {
  promptPerToken: number;
  completionPerToken: number;
  cachedAt: number;
}

const modelPricingCache = new Map<string, CachedModelPrice>();

export function clearModelPricingCacheForTest(): void {
  modelPricingCache.clear();
}

export function setCachedModelPricing(
  modelId: string,
  promptPerToken: number,
  completionPerToken: number,
): void {
  const key = modelId.trim();
  if (
    !key ||
    !Number.isFinite(promptPerToken) ||
    !Number.isFinite(completionPerToken) ||
    promptPerToken < 0 ||
    completionPerToken < 0
  ) {
    return;
  }
  modelPricingCache.set(key, {
    promptPerToken,
    completionPerToken,
    cachedAt: Date.now(),
  });
}

export function estimateModelCostUsd(
  modelId: string | null | undefined,
  promptTokens: number,
  completionTokens: number,
): number | null {
  if (!modelId) return null;
  const cleanId = modelId.replace(/\s*\(Fallback\)\s*$/i, '').trim();
  const price =
    modelPricingCache.get(cleanId) ??
    modelPricingCache.get(cleanId.replace(/^~/, '')) ??
    modelPricingCache.get(`~${cleanId.replace(/^~/, '')}`);
  if (!price) return null;
  const total =
    Math.max(0, promptTokens) * price.promptPerToken +
    Math.max(0, completionTokens) * price.completionPerToken;
  return Math.round(total * 1_000_000) / 1_000_000;
}

export function estimateTokensFromChars(chars: number): number {
  if (!Number.isFinite(chars) || chars <= 0) return 0;
  return Math.max(1, Math.round(chars / 4));
}

export function computeInclusiveDays(rangeStart: string, rangeEnd: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rangeStart);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rangeEnd);
  if (!m1 || !m2) return 0;
  const startUtc = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const endUtc = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  if (endUtc < startUtc) return 0;
  return Math.floor((endUtc - startUtc) / 86_400_000) + 1;
}

export async function getAiPlanningLimitsSnapshot(params: {
  instructorId: string;
  schoolId?: string | null;
  db?: pg.Pool | pg.PoolClient;
}): Promise<AiPlanningLimitsDto> {
  const runtime = await getAiRuntimeConfig();
  const db = params.db ?? getPool();
  const effectiveSchoolId = params.schoolId ?? params.instructorId;

  const [dailyRes, monthlyRes] = await Promise.all([
    db
      .query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
           FROM ai_planning_logs
          WHERE instructor_id = $1
            AND feature = 'schedule_plan'
            AND status <> 'cancelled'
            AND created_at >= (date_trunc('day', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin')`,
        [params.instructorId],
      )
      .catch(() => ({ rows: [{ count: '0' }] })),
    db
      .query<{ tokens: string }>(
        `SELECT COALESCE(SUM(COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0)), 0)::text AS tokens
           FROM ai_planning_logs
          WHERE COALESCE(school_id, instructor_id) = $1
            AND created_at >= (date_trunc('month', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin')`,
        [effectiveSchoolId],
      )
      .catch(() => ({ rows: [{ tokens: '0' }] })),
  ]);

  return {
    maxStudentsPerPlan: runtime.maxStudentsPerPlan,
    maxPlanningDays: runtime.maxPlanningDays,
    maxRunsPerInstructorPerDay: runtime.maxRunsPerInstructorPerDay,
    monthlyTokenBudgetPerSchool: runtime.monthlyTokenBudgetPerSchool,
    allowAutoRepair: runtime.allowAutoRepair,
    timeoutSeconds: runtime.timeoutSeconds,
    todayRunsUsed: Number(dailyRes.rows[0]?.count ?? '0'),
    monthTokensUsedSchool: Number(monthlyRes.rows[0]?.tokens ?? '0'),
  };
}

export type ValidateAiLimitsResult =
  | { ok: true; limits: AiPlanningLimitsDto }
  | { ok: false; status: 400 | 429; code: string; error: string };

export async function validateAiPlanRequestLimits(params: {
  rangeStart: string;
  rangeEnd: string;
  studentCount: number;
  instructorId: string;
  schoolId?: string | null;
  db?: pg.Pool | pg.PoolClient;
}): Promise<ValidateAiLimitsResult> {
  const limits = await getAiPlanningLimitsSnapshot({
    instructorId: params.instructorId,
    schoolId: params.schoolId,
    db: params.db,
  });

  if (limits.maxPlanningDays > 0) {
    const days = computeInclusiveDays(params.rangeStart, params.rangeEnd);
    if (days > limits.maxPlanningDays) {
      return {
        ok: false,
        status: 400,
        code: 'AI_LIMIT_MAX_DAYS',
        error: `Der gewählte Planungszeitraum umfasst ${days} Kalendertage (maximal zulässig: ${limits.maxPlanningDays} Tage). Bitte Zeitraum verkürzen.`,
      };
    }
  }

  if (limits.maxStudentsPerPlan > 0 && params.studentCount > limits.maxStudentsPerPlan) {
    return {
      ok: false,
      status: 400,
      code: 'AI_LIMIT_MAX_STUDENTS',
      error: `Es sind ${params.studentCount} Fahrschüler ausgewählt (maximal zulässig pro KI-Planungslauf: ${limits.maxStudentsPerPlan} Schüler). Bitte Auswahl pro Lauf aufteilen.`,
    };
  }

  if (
    limits.maxRunsPerInstructorPerDay > 0 &&
    (limits.todayRunsUsed ?? 0) >= limits.maxRunsPerInstructorPerDay
  ) {
    return {
      ok: false,
      status: 429,
      code: 'AI_LIMIT_DAILY_RUNS',
      error: `Das Tageslimit von ${limits.maxRunsPerInstructorPerDay} KI-Planungsläufen pro Fahrlehrer ist heute erreicht.`,
    };
  }

  if (
    limits.monthlyTokenBudgetPerSchool > 0 &&
    (limits.monthTokensUsedSchool ?? 0) >= limits.monthlyTokenBudgetPerSchool
  ) {
    return {
      ok: false,
      status: 429,
      code: 'AI_LIMIT_MONTHLY_BUDGET',
      error: `Das monatliche Token-Budget dieser Fahrschule (${limits.monthlyTokenBudgetPerSchool.toLocaleString('de-DE')} Tokens) wurde erreicht. Bitte beim Administrator prüfen lassen.`,
    };
  }

  return { ok: true, limits };
}

export interface RecordAiUsageInput {
  schoolId?: string | null;
  instructorId?: string | null;
  triggeredByUserId?: string | null;
  feature?: AiUsageFeature;
  model: string;
  periodStart?: string | null;
  periodEnd?: string | null;
  studentCount?: number;
  lessonsProposed?: number;
  attempts?: number;
  promptTokens?: number | null;
  completionTokens?: number | null;
  reasoningTokens?: number | null;
  isEstimated?: boolean;
  costUsd?: number | null;
  costIsEstimated?: boolean;
  durationMs: number;
  status: 'success' | 'fallback' | 'error' | 'timeout' | 'cancelled';
  errorMessage?: string | null;
}

export async function recordAiUsageLog(
  entry: RecordAiUsageInput,
): Promise<string | null> {
  const promptTok =
    entry.promptTokens != null && Number.isFinite(entry.promptTokens)
      ? Math.max(0, Math.round(entry.promptTokens))
      : null;
  const completionTok =
    entry.completionTokens != null && Number.isFinite(entry.completionTokens)
      ? Math.max(0, Math.round(entry.completionTokens))
      : null;
  const reasoningTok =
    entry.reasoningTokens != null && Number.isFinite(entry.reasoningTokens)
      ? Math.max(0, Math.round(entry.reasoningTokens))
      : null;

  let resolvedCostUsd: number | null =
    entry.costUsd != null && Number.isFinite(entry.costUsd) && entry.costUsd >= 0
      ? Math.round(entry.costUsd * 1_000_000) / 1_000_000
      : null;
  let resolvedCostEstimated = Boolean(entry.costIsEstimated);

  if (resolvedCostUsd === null && (promptTok || completionTok)) {
    const est = estimateModelCostUsd(
      entry.model,
      promptTok ?? 0,
      completionTok ?? 0,
    );
    if (est !== null) {
      resolvedCostUsd = est;
      resolvedCostEstimated = true;
    }
  }

  try {
    const res = await getPool().query<{ id: string }>(
      `INSERT INTO ai_planning_logs (
         school_id, instructor_id, triggered_by_user_id, feature,
         model, period_start, period_end, student_count, lessons_proposed, attempts,
         prompt_tokens, completion_tokens, reasoning_tokens, is_estimated,
         cost_usd, cost_is_estimated, duration_ms, status, error_message
       ) VALUES (
         $1, $2, $3, $4,
         $5, $6, $7, $8, $9, $10,
         $11, $12, $13, $14,
         $15, $16, $17, $18, $19
       )
       RETURNING id`,
      [
        entry.schoolId ?? null,
        entry.instructorId ?? null,
        entry.triggeredByUserId ?? null,
        entry.feature ?? 'schedule_plan',
        entry.model,
        entry.periodStart ?? null,
        entry.periodEnd ?? null,
        Math.max(0, Math.round(entry.studentCount ?? 0)),
        Math.max(0, Math.round(entry.lessonsProposed ?? 0)),
        Math.max(0, Math.round(entry.attempts ?? 1)),
        promptTok,
        completionTok,
        reasoningTok,
        Boolean(entry.isEstimated),
        resolvedCostUsd,
        resolvedCostEstimated,
        Math.max(0, Math.round(entry.durationMs)),
        entry.status,
        entry.errorMessage ?? null,
      ],
    );
    return res.rows[0]?.id ?? null;
  } catch {
    // Non-fatal usage logging
    return null;
  }
}

interface RawUsageQueryRow {
  school_id: string | null;
  school_name: string | null;
  instructor_id: string | null;
  instructor_name: string | null;
  feature: AiUsageFeature | null;
  model: string;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  reasoning_tokens: number | null;
  is_estimated: boolean | null;
  cost_usd: string | number | null;
  status: string;
  created_at: Date | string;
}

function roundUsd(v: number): number {
  return Math.round(v * 1_000_000) / 1_000_000;
}

function roundEur(usd: number, rate: number): number {
  return Math.round(usd * rate * 10_000) / 10_000;
}

export async function getAdminAiUsageReport(params?: {
  range?: 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';
  from?: string;
  to?: string;
  feature?: 'all' | AiUsageFeature;
}): Promise<AdminAiUsageReportDto> {
  const runtime = await getAiRuntimeConfig();
  const usdToEurRate = runtime.usdToEurRate;
  const range = params?.range ?? '30d';
  const featureFilter = params?.feature ?? 'all';

  const whereParts: string[] = [];
  const queryParams: unknown[] = [];

  if (featureFilter !== 'all') {
    queryParams.push(featureFilter);
    whereParts.push(`COALESCE(l.feature, 'schedule_plan') = $${queryParams.length}`);
  }

  let fromDateOut: string | null = null;
  let toDateOut: string | null = null;

  if (range === 'today') {
    whereParts.push(
      `l.created_at >= (date_trunc('day', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin')`,
    );
  } else if (range === '7d') {
    whereParts.push(`l.created_at >= NOW() - INTERVAL '7 days'`);
  } else if (range === '30d') {
    whereParts.push(`l.created_at >= NOW() - INTERVAL '30 days'`);
  } else if (range === 'month') {
    whereParts.push(
      `l.created_at >= (date_trunc('month', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin')`,
    );
  } else if (range === 'custom') {
    if (params?.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from)) {
      queryParams.push(params.from);
      whereParts.push(
        `l.created_at >= ($${queryParams.length}::date AT TIME ZONE 'Europe/Berlin')`,
      );
      fromDateOut = params.from;
    }
    if (params?.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to)) {
      queryParams.push(params.to);
      whereParts.push(
        `l.created_at < (($${queryParams.length}::date + INTERVAL '1 day') AT TIME ZONE 'Europe/Berlin')`,
      );
      toDateOut = params.to;
    }
  }

  const whereSql =
    whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

  const res = await getPool().query<RawUsageQueryRow>(
    `SELECT
       COALESCE(l.school_id, u_inst.school_id, u_trig.school_id) AS school_id,
       COALESCE(ds.name, 'Ohne Fahrschule / System') AS school_name,
       l.instructor_id,
       COALESCE(u_inst.full_name, u_trig.full_name, 'Gelöschter / System-Nutzer') AS instructor_name,
       COALESCE(l.feature, 'schedule_plan') AS feature,
       l.model,
       l.prompt_tokens,
       l.completion_tokens,
       l.reasoning_tokens,
       COALESCE(l.is_estimated, FALSE) AS is_estimated,
       l.cost_usd,
       l.status,
       l.created_at
     FROM ai_planning_logs l
     LEFT JOIN users u_inst ON u_inst.id = l.instructor_id
     LEFT JOIN users u_trig ON u_trig.id = l.triggered_by_user_id
     LEFT JOIN driving_schools ds
       ON ds.id = COALESCE(l.school_id, u_inst.school_id, u_trig.school_id)
     ${whereSql}
     ORDER BY l.created_at DESC`,
    queryParams,
  );

  interface SchoolAgg {
    schoolId: string | null;
    schoolName: string;
    runsCount: number;
    successRuns: number;
    fallbackRuns: number;
    estimatedRuns: number;
    promptTokens: number;
    completionTokens: number;
    reasoningTokens: number;
    totalTokens: number;
    costUsd: number;
    lastRunAt: string | null;
    instructors: Map<string, Omit<AdminAiUsageInstructorRowDto, 'costEur'>>;
  }

  const schoolsMap = new Map<string, SchoolAgg>();
  const modelsMap = new Map<string, Omit<AdminAiUsageModelRowDto, 'costEur'>>();

  let totalRuns = 0;
  let totalSuccess = 0;
  let totalFallback = 0;
  let totalEstimatedRuns = 0;
  let totalPrompt = 0;
  let totalCompletion = 0;
  let totalReasoning = 0;
  let totalCostUsd = 0;

  for (const row of res.rows) {
    const promptTok = Math.max(0, Number(row.prompt_tokens ?? 0));
    const completionTok = Math.max(0, Number(row.completion_tokens ?? 0));
    const reasoningTok = Math.max(0, Number(row.reasoning_tokens ?? 0));
    const tokSum = promptTok + completionTok;
    const isEst = Boolean(row.is_estimated);
    const isSuccess = row.status === 'success';
    const isFallback = row.status === 'fallback';
    const rowCostUsd =
      row.cost_usd !== null && row.cost_usd !== undefined && Number.isFinite(Number(row.cost_usd))
        ? Number(row.cost_usd)
        : (estimateModelCostUsd(row.model, promptTok, completionTok) ?? 0);
    const isoAt =
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at);

    totalRuns += 1;
    if (isSuccess) totalSuccess += 1;
    if (isFallback) totalFallback += 1;
    if (isEst) totalEstimatedRuns += 1;
    totalPrompt += promptTok;
    totalCompletion += completionTok;
    totalReasoning += reasoningTok;
    totalCostUsd += rowCostUsd;

    const sKey = row.school_id ?? '__none__';
    let sAgg = schoolsMap.get(sKey);
    if (!sAgg) {
      sAgg = {
        schoolId: row.school_id,
        schoolName: row.school_name || 'Ohne Fahrschule / System',
        runsCount: 0,
        successRuns: 0,
        fallbackRuns: 0,
        estimatedRuns: 0,
        promptTokens: 0,
        completionTokens: 0,
        reasoningTokens: 0,
        totalTokens: 0,
        costUsd: 0,
        lastRunAt: null,
        instructors: new Map(),
      };
      schoolsMap.set(sKey, sAgg);
    }

    sAgg.runsCount += 1;
    if (isSuccess) sAgg.successRuns += 1;
    if (isFallback) sAgg.fallbackRuns += 1;
    if (isEst) sAgg.estimatedRuns += 1;
    sAgg.promptTokens += promptTok;
    sAgg.completionTokens += completionTok;
    sAgg.reasoningTokens += reasoningTok;
    sAgg.totalTokens += tokSum;
    sAgg.costUsd += rowCostUsd;
    if (!sAgg.lastRunAt || isoAt > sAgg.lastRunAt) {
      sAgg.lastRunAt = isoAt;
    }

    const iKey = row.instructor_id ?? '__deleted__';
    let iAgg = sAgg.instructors.get(iKey);
    if (!iAgg) {
      iAgg = {
        instructorId: row.instructor_id,
        instructorName: row.instructor_name || 'Gelöschter / System-Nutzer',
        runsCount: 0,
        successRuns: 0,
        fallbackRuns: 0,
        estimatedRuns: 0,
        promptTokens: 0,
        completionTokens: 0,
        reasoningTokens: 0,
        totalTokens: 0,
        costUsd: 0,
        lastRunAt: null,
      };
      sAgg.instructors.set(iKey, iAgg);
    }

    iAgg.runsCount += 1;
    if (isSuccess) iAgg.successRuns += 1;
    if (isFallback) iAgg.fallbackRuns += 1;
    if (isEst) iAgg.estimatedRuns += 1;
    iAgg.promptTokens += promptTok;
    iAgg.completionTokens += completionTok;
    iAgg.reasoningTokens += reasoningTok;
    iAgg.totalTokens += tokSum;
    iAgg.costUsd += rowCostUsd;
    if (!iAgg.lastRunAt || isoAt > iAgg.lastRunAt) {
      iAgg.lastRunAt = isoAt;
    }

    const mKey = row.model || 'unknown';
    let mAgg = modelsMap.get(mKey);
    if (!mAgg) {
      mAgg = {
        model: mKey,
        runsCount: 0,
        promptTokens: 0,
        completionTokens: 0,
        reasoningTokens: 0,
        totalTokens: 0,
        costUsd: 0,
      };
      modelsMap.set(mKey, mAgg);
    }
    mAgg.runsCount += 1;
    mAgg.promptTokens += promptTok;
    mAgg.completionTokens += completionTok;
    mAgg.reasoningTokens += reasoningTok;
    mAgg.totalTokens += tokSum;
    mAgg.costUsd += rowCostUsd;
  }

  const bySchool: AdminAiUsageSchoolRowDto[] = Array.from(schoolsMap.values())
    .map((s) => ({
      schoolId: s.schoolId,
      schoolName: s.schoolName,
      runsCount: s.runsCount,
      successRuns: s.successRuns,
      fallbackRuns: s.fallbackRuns,
      estimatedRuns: s.estimatedRuns,
      promptTokens: s.promptTokens,
      completionTokens: s.completionTokens,
      reasoningTokens: s.reasoningTokens,
      totalTokens: s.totalTokens,
      costUsd: roundUsd(s.costUsd),
      costEur: roundEur(s.costUsd, usdToEurRate),
      lastRunAt: s.lastRunAt,
      instructors: Array.from(s.instructors.values())
        .map((ins) => ({
          ...ins,
          costUsd: roundUsd(ins.costUsd),
          costEur: roundEur(ins.costUsd, usdToEurRate),
        }))
        .sort((a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens),
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens);

  const byModel: AdminAiUsageModelRowDto[] = Array.from(modelsMap.values())
    .map((m) => ({
      ...m,
      costUsd: roundUsd(m.costUsd),
      costEur: roundEur(m.costUsd, usdToEurRate),
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens);

  const totalTokens = totalPrompt + totalCompletion;
  const totalCostEur = roundEur(totalCostUsd, usdToEurRate);

  return {
    range,
    fromDate: fromDateOut,
    toDate: toDateOut,
    featureFilter,
    usdToEurRate,
    totals: {
      runsCount: totalRuns,
      successRuns: totalSuccess,
      fallbackRuns: totalFallback,
      estimatedRuns: totalEstimatedRuns,
      promptTokens: totalPrompt,
      completionTokens: totalCompletion,
      reasoningTokens: totalReasoning,
      totalTokens,
      costUsd: roundUsd(totalCostUsd),
      costEur: totalCostEur,
      avgTokensPerRun: totalRuns > 0 ? Math.round(totalTokens / totalRuns) : 0,
      avgCostEurPerRun:
        totalRuns > 0 ? Math.round((totalCostEur / totalRuns) * 10_000) / 10_000 : 0,
    },
    bySchool,
    byModel,
  };
}

export function buildAdminAiUsageCsv(report: AdminAiUsageReportDto): string {
  const header = [
    'Fahrschule',
    'Fahrschul-ID',
    'Fahrlehrer',
    'Fahrlehrer-ID',
    'Läufe gesamt',
    'Erfolgreich',
    'Fallback',
    'Davon geschätzt (Timeout/Abbruch)',
    'Prompt-Tokens',
    'Completion-Tokens',
    'Reasoning-Tokens',
    'Tokens gesamt',
    'Kosten (USD)',
    `Kosten (EUR @ ${report.usdToEurRate})`,
    'Letzter Lauf',
  ];

  const lines: string[] = [
    header.map((c) => escapeCsvExportCellSafe(c)).join(';'),
  ];

  for (const school of report.bySchool) {
    for (const inst of school.instructors) {
      lines.push(
        [
          school.schoolName,
          school.schoolId ?? '',
          inst.instructorName,
          inst.instructorId ?? '',
          inst.runsCount,
          inst.successRuns,
          inst.fallbackRuns,
          inst.estimatedRuns,
          inst.promptTokens,
          inst.completionTokens,
          inst.reasoningTokens,
          inst.totalTokens,
          inst.costUsd.toFixed(6),
          inst.costEur.toFixed(4),
          inst.lastRunAt ?? '',
        ]
          .map((c) => escapeCsvExportCellSafe(c))
          .join(';'),
      );
    }
  }

  lines.push(
    [
      'GESAMT',
      '',
      '',
      '',
      report.totals.runsCount,
      report.totals.successRuns,
      report.totals.fallbackRuns,
      report.totals.estimatedRuns,
      report.totals.promptTokens,
      report.totals.completionTokens,
      report.totals.reasoningTokens,
      report.totals.totalTokens,
      report.totals.costUsd.toFixed(6),
      report.totals.costEur.toFixed(4),
      '',
    ]
      .map((c) => escapeCsvExportCellSafe(c))
      .join(';'),
  );

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
