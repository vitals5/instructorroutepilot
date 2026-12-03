import type pg from 'pg';
import { getPool, withTransaction } from '../db.js';
import { estimateModelCostUsd, estimateTokensFromChars, recordAiUsageLog } from './aiUsage.js';
import { recordSecurityAuditEvent } from './audit.js';
import {
  OpenRouterError,
  buildOpenRouterChatRequestBody,
  validateAiScheduleJsonOutput,
} from './openrouter.js';
import {
  AI_SYSTEM_PROMPT_MAX_LENGTH,
  DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE,
  REQUIRED_SYSTEM_PROMPT_PLACEHOLDERS,
  type SystemPromptPlaceholderInfo,
  renderAiSystemPromptTemplate,
} from './promptBuilder.js';
import {
  type AnonymizedPlanningSnapshot,
  getAiRuntimeConfig,
  getLastPlanningSnapshot,
  getMetaPromptModelSetting,
  normalizeAiSystemPrompt,
  setMetaPromptModelSetting,
  syncLegacySystemPromptSetting,
} from './settings.js';

export const DEFAULT_PROMPT_KEY = 'ride_planner_system';
export const ALLOWED_PROMPT_KEYS = ['ride_planner_system'] as const;
export type SystemPromptKey = (typeof ALLOWED_PROMPT_KEYS)[number];

export const META_PROMPT_EDITOR_SYSTEM_PROMPT = `Du bist ein präziser Prompt-Editor für das KI-Dispositions-System "Fahrschulen RoutePilot".
Deine Aufgabe ist es, den bestehenden System-Prompt gezielt gemäß der Änderungsanweisung des Administrators anzupassen.

STRIKTE REGELN:
1. Ändere NUR die Stellen im System-Prompt (insbesondere Prioritäten, Gewichtungen oder Optimierungsziele), die für die Umsetzung der Änderungsanweisung notwendig sind.
2. Lasse alle übrigen Abschnitte, Formulierungen und Regeln vollständig unverändert.
3. Behalte ALLE {{platzhalter}} exakt und buchstabengetreu bei.
4. Verändere NIEMALS das JSON-Ausgabeformat (Abschnitt 4) oder die Datenschutz-/Pseudonymisierungsregeln (Abschnitt 1).
5. Gib AUSSCHLIESSLICH den vollständigen, angepassten System-Prompt ohne einleitende Erklärungen und ohne Markdown-Codeblöcke zurück.`;

export interface SystemPromptValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  requiredPlaceholders: string[];
  foundPlaceholders: string[];
  missingPlaceholders: string[];
  corruptedPlaceholders: string[];
  missingJsonContractFields: string[];
  section1Changed: boolean;
  section4Changed: boolean;
  charCount: number;
  maxLength: number;
}

export interface SystemPromptDiffStats {
  addedLines: number;
  removedLines: number;
  unchangedLines: number;
  hasChanges: boolean;
}

export interface SystemPromptVersionDto {
  id: string;
  promptKey: string;
  versionNumber: number;
  promptText: string;
  changeInstruction: string;
  createdByUserId: string | null;
  createdByName: string | null;
  isActive: boolean;
  isFactoryDefault: boolean;
  charCount: number;
  createdAt: string;
}

export interface SystemPromptSnapshotMeta {
  available: boolean;
  source: 'last_planning_run' | 'diagnostic_report' | 'builtin_demo';
  capturedAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  studentCount: number;
  vehicleCount: number;
  branchCount: number;
  truncated: boolean;
}

export interface SystemPromptOverviewDto {
  promptKey: SystemPromptKey;
  activeVersion: SystemPromptVersionDto;
  versions: SystemPromptVersionDto[];
  totalVersionsCount: number;
  limit: number;
  offset: number;
  search: string;
  usingFallbackDefault: boolean;
  metaPromptModel: string;
  effectiveMetaPromptModel: string;
  hasApiKey: boolean;
  factoryDefaultPrompt: string;
  maxLength: number;
  requiredPlaceholders: readonly SystemPromptPlaceholderInfo[];
  latestSnapshot: SystemPromptSnapshotMeta;
}

export interface SystemPromptSandboxRidePreview {
  studentId: string;
  date: string;
  startTime: string;
  endTime: string;
  vehicleId: string;
  secondaryVehicleId: string | null;
  category: string;
  unitsCount: number;
  isCombinedBlock: boolean;
  estimatedEmptyDriveMin: number | null;
  routeChainReason: string;
}

export interface SystemPromptSandboxUnscheduledPreview {
  studentId: string;
  category: string | null;
  missingLessons: number;
  reason: string;
}

export interface SystemPromptSandboxResultDto {
  ok: boolean;
  model: string;
  durationMs: number;
  snapshotSource: SystemPromptSnapshotMeta['source'];
  snapshotMeta: SystemPromptSnapshotMeta;
  jsonValid: boolean;
  schemaValid: boolean;
  schemaErrors: string[];
  ridesCount: number;
  unscheduledCount: number;
  estimatedTotalEmptyDriveMin: number;
  vehicleSwitchesCount: number;
  combinedBlocksCount: number;
  vehicleBlocksNote: string;
  notes: string;
  ridesPreview: SystemPromptSandboxRidePreview[];
  unscheduledPreview: SystemPromptSandboxUnscheduledPreview[];
  rawResponsePreview: string;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  costUsd?: number | null;
}

export interface SystemPromptExportBundleDto {
  schemaVersion: 1;
  exportedAt: string;
  promptKey: SystemPromptKey;
  activeVersionNumber: number;
  versions: Array<{
    versionNumber: number;
    changeInstruction: string;
    promptText: string;
    isActive: boolean;
    createdAt: string;
  }>;
}

export class SystemPromptError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly validation?: SystemPromptValidationResult;

  constructor(
    message: string,
    statusCode = 400,
    code = 'SYSTEM_PROMPT_ERROR',
    validation?: SystemPromptValidationResult,
  ) {
    super(message);
    this.name = 'SystemPromptError';
    this.statusCode = statusCode;
    this.code = code;
    this.validation = validation;
  }
}

const BUILTIN_DEMO_SNAPSHOT: AnonymizedPlanningSnapshot = {
  capturedAt: '2026-12-01T08:00:00.000Z',
  periodStart: '2026-12-07',
  periodEnd: '2026-12-08',
  studentCount: 3,
  vehicleCount: 2,
  branchCount: 1,
  promptVars: {
    bufferMinutes: 15,
    vehicleSwitchBufferMinutes: 20,
    b197ManualFromLesson: 5,
    b197PhaseEndHint:
      ' (sofern `b197_manual_lesson_count` = 10 erfüllt ist, darf nach Ablauf der Schaltphase wieder ein passendes Automatikfahrzeug gewählt werden)',
    maxBlockUnits: 2,
    maxBlockMinutes: 90,
    firstVehicleId: 'V1',
  },
  userPrompt: `Erstelle den optimalen Fahrstundenplan für den folgenden Zeitraum und Datensatz (anonymisierter Sandbox-Snapshot).
Beachte insbesondere:
- Plane ausschließlich Kategorien aus \`planning_options.enabled_categories\`: regular, overland.
- Halte die maximale zusammenhängende Blockgröße je Schüler von **2 Std. (90 Min.)** am Stück strikt ein.
- Minimiere Leerfahrten und unnötige Fahrzeugwechsel.

### PLANUNGSZEITRAUM
- Von: 2026-12-07 (Montag, 07.12.2026)
- Bis: 2026-12-08 (Dienstag, 08.12.2026)

### AKTIVE PLANUNGS-OPTIONEN (\`planning_options\`)
{
  "enabled_categories": ["regular", "overland"],
  "prefer_special_blocks": true,
  "max_block_units": 2,
  "max_block_minutes": 90
}

### SAISONALE DUNKELHEITS-FENSTER (\`darkness_windows\`)
[
  { "date": "2026-12-07", "weekday": "mon", "sunrise": "07:55", "sunset": "16:20", "morningDarkUntil": "07:25", "eveningDarkFrom": "16:50", "nightWindows": [{ "startTime": "06:30", "endTime": "07:25" }, { "startTime": "16:50", "endTime": "21:30" }] },
  { "date": "2026-12-08", "weekday": "tue", "sunrise": "07:56", "sunset": "16:20", "morningDarkUntil": "07:26", "eveningDarkFrom": "16:50", "nightWindows": [{ "startTime": "06:30", "endTime": "07:26" }, { "startTime": "16:50", "endTime": "21:30" }] }
]

### FAHRLEHRER-RAHMENBEDINGUNGEN (\`work_rules\`)
{
  "active_days": [1, 2, 3, 4, 5],
  "start_time": "08:00",
  "end_time": "17:00",
  "buffer_minutes": 15,
  "vehicle_switch_buffer_minutes": 20,
  "default_lesson_duration_min": 45,
  "b197_manual_from_lesson": 5,
  "b197_manual_lesson_count": 10
}

### FAHRSCHUL-FILIALEN (\`branches\`)
[
  { "branch_id": "F1", "is_default_start": true, "is_default_end": true }
]

### VERFÜGBARER FAHRZEUGPOOL (\`vehicles\`)
[
  { "vehicle_id": "V1", "vehicle_type": "car_manual", "transmission": "manual", "compatible_classes": ["B", "B197"], "used_privately": true, "day_start_location": "H1", "day_end_location": "H1" },
  { "vehicle_id": "V2", "vehicle_type": "car_automatic", "transmission": "automatic", "compatible_classes": ["B", "B197"], "used_privately": false, "home_branch_id": "F1", "day_start_location": "F1", "day_end_location": "F1" }
]

### BEREITS FIXIERTE & ABSOLVIERTE TERMINE (\`existing_locked_rides\`)
[]

### AKTIVE FAHRSCHÜLER, ZÄHLER & ZEITFENSTER (\`students\`)
[
  {
    "student_id": "S1",
    "license_class": "B",
    "completed_counts": { "regular": 8, "overland": 1, "highway": 0, "night": 0, "special_class": 0 },
    "required_special_units": { "overland": 5, "highway": 4, "night": 3, "special_class": 0 },
    "default_branch_id": "F1",
    "home_location": "Wohnort S1",
    "desired_lessons_per_week": 2,
    "remaining_units_target": 2,
    "lesson_duration_min": 45,
    "days_until_exam": 9,
    "exam_readiness_status": "critical_bottleneck",
    "availabilities": [{ "day": "mon", "start": "08:00", "end": "13:00" }, { "day": "tue", "start": "08:00", "end": "13:00" }]
  },
  {
    "student_id": "S2",
    "license_class": "B197",
    "b197_switch_at_lesson": 5,
    "completed_counts": { "regular": 2, "overland": 0, "highway": 0, "night": 0, "special_class": 0 },
    "required_special_units": { "overland": 5, "highway": 4, "night": 3, "special_class": 0 },
    "default_branch_id": "F1",
    "home_location": "Wohnort S2",
    "desired_lessons_per_week": 2,
    "remaining_units_target": 2,
    "lesson_duration_min": 45,
    "availabilities": [{ "day": "mon", "start": "08:30", "end": "15:00" }, { "day": "tue", "start": "10:00", "end": "16:30" }]
  },
  {
    "student_id": "S3",
    "license_class": "B197",
    "b197_switch_at_lesson": 5,
    "completed_counts": { "regular": 6, "overland": 2, "highway": 0, "night": 0, "special_class": 0 },
    "required_special_units": { "overland": 5, "highway": 4, "night": 3, "special_class": 0 },
    "default_branch_id": "F1",
    "home_location": "Wohnort S3",
    "desired_lessons_per_week": 2,
    "remaining_units_target": 2,
    "lesson_duration_min": 45,
    "availabilities": [{ "day": "mon", "start": "11:00", "end": "17:00" }, { "day": "tue", "start": "12:00", "end": "17:00" }]
  }
]

### FAHRZEIT- & DISTANZMATRIX (ANONYMISIERT)
- H1 <-> F1: 8 Min. (5.2 km)
- H1 <-> Wohnort S1: 6 Min. (3.4 km)
- H1 <-> Wohnort S2: 11 Min. (7.1 km)
- H1 <-> Wohnort S3: 7 Min. (4.0 km)
- Wohnort S1 <-> Wohnort S3: 5 Min. (2.6 km)
- F1 <-> Wohnort S2: 6 Min. (3.2 km)
- F1 <-> Wohnort S3: 9 Min. (5.8 km)

Antworte jetzt AUSSCHLIESSLICH mit dem geforderten JSON-Objekt (\`planned_rides\`, \`unscheduled_students\`, \`summary\`).`,
};

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePromptTextRaw(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

export function normalizePromptKey(raw?: string | null): SystemPromptKey {
  const clean = (raw ?? DEFAULT_PROMPT_KEY).trim();
  if ((ALLOWED_PROMPT_KEYS as readonly string[]).includes(clean)) {
    return clean as SystemPromptKey;
  }
  throw new SystemPromptError(`Unbekannter Prompt-Key: ${clean}`, 400, 'INVALID_PROMPT_KEY');
}

/**
 * Extracts well-formed `{{key}}` tokens preserving first-seen order.
 */
export function extractWellFormedPlaceholders(text: string): string[] {
  const found = new Set<string>();
  const re = /\{\{([a-zA-Z0-9_]+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    found.add(`{{${match[1]}}}`);
  }
  return Array.from(found);
}

function extractMarkdownSection(text: string, headingPrefix: string, nextHeadingPrefix?: string): string {
  const startIdx = text.indexOf(headingPrefix);
  if (startIdx === -1) return '';
  if (!nextHeadingPrefix) {
    return text.slice(startIdx).trim();
  }
  const nextIdx = text.indexOf(nextHeadingPrefix, startIdx + headingPrefix.length);
  return (nextIdx === -1 ? text.slice(startIdx) : text.slice(startIdx, nextIdx)).trim();
}

/**
 * Validates a system prompt draft against placeholder integrity, length bounds, JSON contract, and core sections.
 */
export function validateSystemPromptDraft(
  draftText: string,
  baselineText?: string,
): SystemPromptValidationResult {
  const normalized = normalizePromptTextRaw(typeof draftText === 'string' ? draftText : '');
  const baseline = normalizePromptTextRaw(baselineText || DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);

  const requiredSet = new Set<string>(REQUIRED_SYSTEM_PROMPT_PLACEHOLDERS.map((p) => p.token));
  for (const baseToken of extractWellFormedPlaceholders(baseline)) {
    requiredSet.add(baseToken);
  }
  const requiredPlaceholders = Array.from(requiredSet);
  const foundPlaceholders = extractWellFormedPlaceholders(normalized);

  const missingPlaceholders = requiredPlaceholders.filter((tok) => !normalized.includes(tok));

  const corruptedSet = new Set<string>();
  // 1) Check braces containing whitespace or punctuation inside `{{ ... }}`
  const doubleBraceAnyRe = /\{\{([^}\r\n]+)\}\}/g;
  let dbMatch: RegExpExecArray | null;
  while ((dbMatch = doubleBraceAnyRe.exec(normalized)) !== null) {
    const inner = dbMatch[1];
    const full = dbMatch[0];
    if (!/^[a-zA-Z0-9_]+$/.test(inner)) {
      corruptedSet.add(full);
    } else if (!requiredSet.has(full)) {
      corruptedSet.add(full);
    }
  }

  // 2) Check unclosed `{{` not paired cleanly
  const withoutValidDouble = normalized.replace(/\{\{[a-zA-Z0-9_]+\}\}/g, '');
  const unclosedMatches = withoutValidDouble.match(/\{\{[^\n}]{0,40}/g);
  if (unclosedMatches) {
    for (const frag of unclosedMatches) {
      corruptedSet.add(frag.trim());
    }
  }

  // 3) Check single-brace or half-closed damage `{buffer_minutes}`, `{buffer_minutes}}`, `{{buffer_minutes}` when `{{buffer_minutes}}` is missing
  for (const tok of missingPlaceholders) {
    const key = tok.slice(2, -2);
    const singleRe = new RegExp(`(?<!\\{)\\{\\s*${escapeRegExp(key)}\\s*\\}\\}?`, 'g');
    let sm: RegExpExecArray | null;
    while ((sm = singleRe.exec(normalized)) !== null) {
      corruptedSet.add(sm[0]);
    }
    const halfClosedRe = new RegExp(`\\{\\{\\s*${escapeRegExp(key)}\\s*\\}(?!\\})`, 'g');
    let hm: RegExpExecArray | null;
    while ((hm = halfClosedRe.exec(normalized)) !== null) {
      corruptedSet.add(hm[0]);
    }
  }

  const corruptedPlaceholders = Array.from(corruptedSet);

  const requiredJsonKeys = ['planned_rides', 'unscheduled_students', 'summary'];
  const missingJsonContractFields = requiredJsonKeys.filter((k) => {
    const hasQuotedJsonKey = new RegExp(`"${escapeRegExp(k)}"\\s*:`).test(normalized);
    return !hasQuotedJsonKey;
  });

  const baseSec1 = extractMarkdownSection(baseline, '### 1.', '### 2.');
  const draftSec1 = extractMarkdownSection(normalized, '### 1.', '### 2.');
  const section1Changed = Boolean(baseSec1 && baseSec1 !== draftSec1);

  const baseSec4 = extractMarkdownSection(baseline, '### 4.');
  const draftSec4 = extractMarkdownSection(normalized, '### 4.');
  const section4Changed = Boolean(baseSec4 && baseSec4 !== draftSec4);

  const errors: string[] = [];
  if (!normalized) {
    errors.push('Der System-Prompt darf nicht leer sein.');
  } else if (normalized.length < 100) {
    errors.push('Der System-Prompt ist unplausibel kurz (mindestens 100 Zeichen erforderlich).');
  }
  if (normalized.length > AI_SYSTEM_PROMPT_MAX_LENGTH) {
    errors.push(
      `Der System-Prompt überschreitet die zulässige Maximallänge von ${AI_SYSTEM_PROMPT_MAX_LENGTH.toLocaleString('de-DE')} Zeichen.`,
    );
  }
  if (missingPlaceholders.length > 0) {
    errors.push(
      `Fehlende Pflicht-Platzhalter: ${missingPlaceholders.join(', ')}. Aktivierung ist zum Schutz der Laufzeit-Variablen blockiert.`,
    );
  }
  if (corruptedPlaceholders.length > 0) {
    errors.push(
      `Verfälschte oder unbekannte Platzhalter erkannt: ${corruptedPlaceholders.join(', ')}.`,
    );
  }
  if (missingJsonContractFields.length > 0) {
    errors.push(
      `Pflichtfelder des JSON-Ausgabeformats fehlen: ${missingJsonContractFields.join(', ')}.`,
    );
  }

  const warnings: string[] = [];
  if (section1Changed) {
    warnings.push(
      'Hinweis: Abschnitt 1 (Datenschutz & Identifikatoren) weicht von der Vorgängerversion ab — bitte im Diff sorgfältig prüfen.',
    );
  }
  if (section4Changed) {
    warnings.push(
      'Hinweis: Abschnitt 4 (JSON-Ausgabeformat) wurde verändert — prüfen Sie bei Bedarf per Sandbox-Testlauf, ob die KI noch valides JSON liefert.',
    );
  }
  if (
    normalized &&
    (!normalized.includes('"S1"') || !normalized.includes('student_id') || !normalized.includes('vehicle_id'))
  ) {
    warnings.push(
      'Hinweis: Pseudonymisierungs-Referenzen ("S1", "student_id", "vehicle_id") sollten vollständig erhalten bleiben.',
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    requiredPlaceholders,
    foundPlaceholders,
    missingPlaceholders,
    corruptedPlaceholders,
    missingJsonContractFields,
    section1Changed,
    section4Changed,
    charCount: normalized.length,
    maxLength: AI_SYSTEM_PROMPT_MAX_LENGTH,
  };
}

/**
 * Computes compact added/removed/unchanged line statistics using an LCS diff.
 */
export function computePromptDiffStats(beforeText: string, afterText: string): SystemPromptDiffStats {
  const a = normalizePromptTextRaw(beforeText).split('\n');
  const b = normalizePromptTextRaw(afterText).split('\n');
  if (a.length === 1 && a[0] === '' && b.length === 1 && b[0] === '') {
    return { addedLines: 0, removedLines: 0, unchangedLines: 0, hasChanges: false };
  }
  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = 1 + nextRow[j + 1];
      } else {
        row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      }
    }
  }
  const lcs = dp[0][0];
  const removedLines = m - lcs;
  const addedLines = n - lcs;
  return {
    addedLines,
    removedLines,
    unchangedLines: lcs,
    hasChanges: addedLines > 0 || removedLines > 0,
  };
}

function cleanMetaPromptAiResponse(rawText: string): string {
  let text = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = text.match(/^```(?:markdown|md|text|prompt)?\s*\n([\s\S]*?)\n?```\s*$/i);
  if (fenceMatch) {
    text = fenceMatch[1];
  }
  return normalizePromptTextRaw(text);
}

interface PromptVersionRow {
  id: string;
  prompt_key: string;
  version_number: number;
  prompt_text: string;
  change_instruction: string | null;
  created_by_user_id: string | null;
  created_by_name?: string | null;
  is_active: boolean;
  created_at: Date | string;
}

function mapRowToDto(row: PromptVersionRow): SystemPromptVersionDto {
  const defaultNormalized = normalizePromptTextRaw(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);
  const rowNormalized = normalizePromptTextRaw(row.prompt_text);
  return {
    id: row.id,
    promptKey: row.prompt_key,
    versionNumber: Number(row.version_number),
    promptText: row.prompt_text,
    changeInstruction: row.change_instruction?.trim() || 'Initialer System-Standard',
    createdByUserId: row.created_by_user_id ?? null,
    createdByName: row.created_by_name ?? null,
    isActive: Boolean(row.is_active),
    isFactoryDefault: rowNormalized === defaultNormalized,
    charCount: row.prompt_text.length,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

/**
 * Ensures at least v1 (and migrated legacy custom prompt as v2 if present) exists in system_prompt_versions.
 */
export async function ensureSystemPromptSeeded(
  promptKeyRaw?: string | null,
): Promise<void> {
  const promptKey = normalizePromptKey(promptKeyRaw);
  const pool = getPool();
  const countRes = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM system_prompt_versions WHERE prompt_key = $1',
    [promptKey],
  );
  if (Number(countRes.rows[0]?.count ?? '0') > 0) {
    return;
  }

  await withTransaction(async (client) => {
    const insideCount = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM system_prompt_versions WHERE prompt_key = $1',
      [promptKey],
    );
    if (Number(insideCount.rows[0]?.count ?? '0') > 0) {
      return;
    }

    let legacyCustom = '';
    try {
      const legacyRes = await client.query<{ value_text: string | null }>(
        "SELECT value_text FROM system_settings WHERE key = 'openrouter_system_prompt'",
      );
      legacyCustom = normalizeAiSystemPrompt(legacyRes.rows[0]?.value_text ?? '');
    } catch {
      legacyCustom = '';
    }

    const defaultTemplate = normalizePromptTextRaw(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);
    if (legacyCustom && legacyCustom !== defaultTemplate) {
      await client.query(
        `INSERT INTO system_prompt_versions (prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active)
         VALUES ($1, 1, $2, $3, NULL, FALSE)
         ON CONFLICT (prompt_key, version_number) DO NOTHING`,
        [promptKey, defaultTemplate, 'Initialer System-Standard'],
      );
      await client.query(
        `INSERT INTO system_prompt_versions (prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active)
         VALUES ($1, 2, $2, $3, NULL, TRUE)
         ON CONFLICT (prompt_key, version_number) DO NOTHING`,
        [promptKey, legacyCustom, 'Aus bestehenden Admin-Einstellungen migriert'],
      );
    } else {
      await client.query(
        `INSERT INTO system_prompt_versions (prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active)
         VALUES ($1, 1, $2, $3, NULL, TRUE)
         ON CONFLICT (prompt_key, version_number) DO NOTHING`,
        [promptKey, defaultTemplate, 'Initialer System-Standard'],
      );
    }
  });
}

export async function bootstrapSystemPromptVersions(): Promise<void> {
  await ensureSystemPromptSeeded(DEFAULT_PROMPT_KEY);
}

async function resolveActiveVersionOrFallback(
  promptKey: SystemPromptKey,
  db?: pg.Pool | pg.PoolClient,
): Promise<{ activeVersion: SystemPromptVersionDto; usingFallbackDefault: boolean }> {
  const client = db ?? getPool();
  const activeRes = await client.query<PromptVersionRow>(
    `SELECT spv.id, spv.prompt_key, spv.version_number, spv.prompt_text,
            spv.change_instruction, spv.created_by_user_id,
            u.full_name AS created_by_name, spv.is_active, spv.created_at
     FROM system_prompt_versions spv
     LEFT JOIN users u ON u.id = spv.created_by_user_id
     WHERE spv.prompt_key = $1 AND spv.is_active = TRUE
     LIMIT 1`,
    [promptKey],
  );
  if (activeRes.rows[0]) {
    return {
      activeVersion: mapRowToDto(activeRes.rows[0]),
      usingFallbackDefault: false,
    };
  }

  return {
    activeVersion: {
      id: 'fallback-default',
      promptKey,
      versionNumber: 1,
      promptText: normalizePromptTextRaw(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE),
      changeInstruction: 'Initialer System-Standard (Code-Fallback)',
      createdByUserId: null,
      createdByName: null,
      isActive: true,
      isFactoryDefault: true,
      charCount: normalizePromptTextRaw(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE).length,
      createdAt: new Date().toISOString(),
    },
    usingFallbackDefault: true,
  };
}

async function resolveSnapshotWithMeta(): Promise<{
  snapshot: AnonymizedPlanningSnapshot;
  meta: SystemPromptSnapshotMeta;
}> {
  const stored = await getLastPlanningSnapshot();
  if (stored) {
    return {
      snapshot: stored,
      meta: {
        available: true,
        source: 'last_planning_run',
        capturedAt: stored.capturedAt,
        periodStart: stored.periodStart || null,
        periodEnd: stored.periodEnd || null,
        studentCount: stored.studentCount,
        vehicleCount: stored.vehicleCount,
        branchCount: stored.branchCount,
        truncated: stored.userPrompt.length >= 47_500,
      },
    };
  }

  try {
    const diagRes = await getPool().query<{
      user_prompt_excerpt: string | null;
      period_start: Date | string | null;
      period_end: Date | string | null;
      student_count: number;
      created_at: Date | string;
    }>(
      `SELECT user_prompt_excerpt, period_start, period_end, student_count, created_at
       FROM ai_diagnostic_reports
       WHERE user_prompt_excerpt IS NOT NULL AND LENGTH(TRIM(user_prompt_excerpt)) > 100
       ORDER BY created_at DESC
       LIMIT 1`,
    );
    const row = diagRes.rows[0];
    if (row?.user_prompt_excerpt) {
      const capturedAt =
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at);
      const periodStart = row.period_start
        ? row.period_start instanceof Date
          ? row.period_start.toISOString().slice(0, 10)
          : String(row.period_start).slice(0, 10)
        : '';
      const periodEnd = row.period_end
        ? row.period_end instanceof Date
          ? row.period_end.toISOString().slice(0, 10)
          : String(row.period_end).slice(0, 10)
        : '';
      return {
        snapshot: {
          capturedAt,
          periodStart,
          periodEnd,
          studentCount: Number(row.student_count ?? 0),
          vehicleCount: 2,
          branchCount: 1,
          promptVars: BUILTIN_DEMO_SNAPSHOT.promptVars,
          userPrompt: row.user_prompt_excerpt,
        },
        meta: {
          available: true,
          source: 'diagnostic_report',
          capturedAt,
          periodStart: periodStart || null,
          periodEnd: periodEnd || null,
          studentCount: Number(row.student_count ?? 0),
          vehicleCount: 2,
          branchCount: 1,
          truncated: row.user_prompt_excerpt.includes('...[gekürzt]'),
        },
      };
    }
  } catch {
    // Fall back to built-in demo snapshot
  }

  return {
    snapshot: BUILTIN_DEMO_SNAPSHOT,
    meta: {
      available: true,
      source: 'builtin_demo',
      capturedAt: BUILTIN_DEMO_SNAPSHOT.capturedAt,
      periodStart: BUILTIN_DEMO_SNAPSHOT.periodStart,
      periodEnd: BUILTIN_DEMO_SNAPSHOT.periodEnd,
      studentCount: BUILTIN_DEMO_SNAPSHOT.studentCount,
      vehicleCount: BUILTIN_DEMO_SNAPSHOT.vehicleCount,
      branchCount: BUILTIN_DEMO_SNAPSHOT.branchCount,
      truncated: false,
    },
  };
}

export async function listSystemPromptOverview(params?: {
  promptKey?: string | null;
  search?: string | null;
  limit?: number;
  offset?: number;
}): Promise<SystemPromptOverviewDto> {
  const promptKey = normalizePromptKey(params?.promptKey);
  await ensureSystemPromptSeeded(promptKey);

  const limit = Math.min(100, Math.max(1, Math.round(params?.limit ?? 20)));
  const offset = Math.max(0, Math.round(params?.offset ?? 0));
  const search = (params?.search ?? '').trim();

  const pool = getPool();
  const [activeState, totalRes, listRes, runtime, metaPromptModel, snapshotState] = await Promise.all([
    resolveActiveVersionOrFallback(promptKey, pool),
    pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM system_prompt_versions spv
       WHERE spv.prompt_key = $1
         AND (
           $2 = ''
           OR COALESCE(spv.change_instruction, '') ILIKE $3
           OR spv.prompt_text ILIKE $3
           OR ('v' || spv.version_number::text) ILIKE $3
         )`,
      [promptKey, search, `%${search}%`],
    ),
    pool.query<PromptVersionRow>(
      `SELECT spv.id, spv.prompt_key, spv.version_number, spv.prompt_text,
              spv.change_instruction, spv.created_by_user_id,
              u.full_name AS created_by_name, spv.is_active, spv.created_at
       FROM system_prompt_versions spv
       LEFT JOIN users u ON u.id = spv.created_by_user_id
       WHERE spv.prompt_key = $1
         AND (
           $2 = ''
           OR COALESCE(spv.change_instruction, '') ILIKE $3
           OR spv.prompt_text ILIKE $3
           OR ('v' || spv.version_number::text) ILIKE $3
         )
       ORDER BY spv.version_number DESC
       LIMIT $4 OFFSET $5`,
      [promptKey, search, `%${search}%`, limit, offset],
    ),
    getAiRuntimeConfig(),
    getMetaPromptModelSetting(),
    resolveSnapshotWithMeta(),
  ]);

  return {
    promptKey,
    activeVersion: activeState.activeVersion,
    versions: listRes.rows.map(mapRowToDto),
    totalVersionsCount: Number(totalRes.rows[0]?.count ?? '0'),
    limit,
    offset,
    search,
    usingFallbackDefault: activeState.usingFallbackDefault,
    metaPromptModel,
    effectiveMetaPromptModel: metaPromptModel || runtime.model,
    hasApiKey: runtime.apiKey.length > 0,
    factoryDefaultPrompt: normalizePromptTextRaw(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE),
    maxLength: AI_SYSTEM_PROMPT_MAX_LENGTH,
    requiredPlaceholders: REQUIRED_SYSTEM_PROMPT_PLACEHOLDERS,
    latestSnapshot: snapshotState.meta,
  };
}

export async function getSystemPromptVersionById(id: string): Promise<SystemPromptVersionDto> {
  const res = await getPool().query<PromptVersionRow>(
    `SELECT spv.id, spv.prompt_key, spv.version_number, spv.prompt_text,
            spv.change_instruction, spv.created_by_user_id,
            u.full_name AS created_by_name, spv.is_active, spv.created_at
     FROM system_prompt_versions spv
     LEFT JOIN users u ON u.id = spv.created_by_user_id
     WHERE spv.id = $1`,
    [id],
  );
  if (!res.rows[0]) {
    throw new SystemPromptError('System-Prompt-Version nicht gefunden.', 404, 'VERSION_NOT_FOUND');
  }
  return mapRowToDto(res.rows[0]);
}

export async function updateMetaPromptModelConfig(params: {
  metaPromptModel: string;
  adminUserId: string;
  ip?: string | null;
}): Promise<{ metaPromptModel: string; effectiveMetaPromptModel: string }> {
  const saved = await setMetaPromptModelSetting(params.metaPromptModel, params.adminUserId);
  const runtime = await getAiRuntimeConfig();
  await recordSecurityAuditEvent({
    eventType: 'SYSTEM_PROMPT_CONFIG_UPDATED',
    userId: params.adminUserId,
    ip: params.ip ?? null,
    details: { metaPromptModel: saved || '(Standard-Planungsmodell)' },
  });
  return {
    metaPromptModel: saved,
    effectiveMetaPromptModel: saved || runtime.model,
  };
}

export async function createAndActivateSystemPromptVersion(params: {
  promptKey?: string | null;
  promptText: string;
  changeInstruction?: string | null;
  adminUserId: string;
  ip?: string | null;
}): Promise<{ version: SystemPromptVersionDto; validation: SystemPromptValidationResult }> {
  const promptKey = normalizePromptKey(params.promptKey);
  await ensureSystemPromptSeeded(promptKey);

  const normalizedDraft = normalizePromptTextRaw(params.promptText);
  const created = await withTransaction(async (client) => {
    const { activeVersion } = await resolveActiveVersionOrFallback(promptKey, client);
    const validation = validateSystemPromptDraft(normalizedDraft, activeVersion.promptText);
    if (!validation.valid) {
      throw new SystemPromptError(
        validation.errors[0] || 'Der System-Prompt hat die Sicherheitsprüfung nicht bestanden.',
        422,
        'PROMPT_VALIDATION_FAILED',
        validation,
      );
    }

    if (normalizePromptTextRaw(activeVersion.promptText) === normalizedDraft) {
      throw new SystemPromptError(
        'Der Entwurf ist identisch mit der aktuell aktiven Prompt-Version.',
        400,
        'NO_CHANGES',
      );
    }

    await client.query(
      'UPDATE system_prompt_versions SET is_active = FALSE WHERE prompt_key = $1 AND is_active = TRUE',
      [promptKey],
    );

    const maxRes = await client.query<{ max_ver: number | string | null }>(
      'SELECT COALESCE(MAX(version_number), 0)::int AS max_ver FROM system_prompt_versions WHERE prompt_key = $1',
      [promptKey],
    );
    const nextVersionNumber = Number(maxRes.rows[0]?.max_ver ?? 0) + 1;
    const note =
      (params.changeInstruction ?? '').trim().slice(0, 500) ||
      `Manuelle / KI-gestützte Anpassung (v${nextVersionNumber})`;

    const insRes = await client.query<PromptVersionRow>(
      `INSERT INTO system_prompt_versions (
         prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active
       )
       VALUES ($1, $2, $3, $4, $5, TRUE)
       RETURNING id, prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active, created_at`,
      [promptKey, nextVersionNumber, normalizedDraft, note, params.adminUserId],
    );

    await syncLegacySystemPromptSetting(normalizedDraft, params.adminUserId, client);

    const fullRow = await client.query<PromptVersionRow>(
      `SELECT spv.id, spv.prompt_key, spv.version_number, spv.prompt_text,
              spv.change_instruction, spv.created_by_user_id,
              u.full_name AS created_by_name, spv.is_active, spv.created_at
       FROM system_prompt_versions spv
       LEFT JOIN users u ON u.id = spv.created_by_user_id
       WHERE spv.id = $1`,
      [insRes.rows[0].id],
    );

    return {
      version: mapRowToDto(fullRow.rows[0] ?? insRes.rows[0]),
      validation,
      previousVersionNumber: activeVersion.versionNumber,
    };
  });

  await recordSecurityAuditEvent({
    eventType: 'SYSTEM_PROMPT_VERSION_CREATED',
    userId: params.adminUserId,
    ip: params.ip ?? null,
    details: {
      promptKey,
      versionNumber: created.version.versionNumber,
      previousVersionNumber: created.previousVersionNumber,
      changeInstruction: created.version.changeInstruction,
    },
  });

  return {
    version: created.version,
    validation: created.validation,
  };
}

export async function activateSystemPromptVersion(params: {
  id: string;
  mode?: 'switch' | 'clone_new';
  changeInstruction?: string | null;
  adminUserId: string;
  ip?: string | null;
}): Promise<{ version: SystemPromptVersionDto; mode: 'switch' | 'clone_new' }> {
  const mode = params.mode === 'clone_new' ? 'clone_new' : 'switch';

  const result = await withTransaction(async (client) => {
    const targetRes = await client.query<PromptVersionRow>(
      `SELECT spv.id, spv.prompt_key, spv.version_number, spv.prompt_text,
              spv.change_instruction, spv.created_by_user_id,
              u.full_name AS created_by_name, spv.is_active, spv.created_at
       FROM system_prompt_versions spv
       LEFT JOIN users u ON u.id = spv.created_by_user_id
       WHERE spv.id = $1`,
      [params.id],
    );
    const target = targetRes.rows[0];
    if (!target) {
      throw new SystemPromptError('Zielversion wurde nicht gefunden.', 404, 'VERSION_NOT_FOUND');
    }

    const promptKey = normalizePromptKey(target.prompt_key);
    const defaultNorm = normalizePromptTextRaw(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);
    if (normalizePromptTextRaw(target.prompt_text) !== defaultNorm) {
      const validation = validateSystemPromptDraft(target.prompt_text, defaultNorm);
      if (!validation.valid) {
        throw new SystemPromptError(
          validation.errors[0] || 'Diese Version verletzt aktuelle Platzhalter-/Strukturregeln.',
          422,
          'PROMPT_VALIDATION_FAILED',
          validation,
        );
      }
    }

    await client.query(
      'UPDATE system_prompt_versions SET is_active = FALSE WHERE prompt_key = $1 AND is_active = TRUE',
      [promptKey],
    );

    let activatedRow: PromptVersionRow;
    if (mode === 'switch') {
      const updRes = await client.query<PromptVersionRow>(
        `UPDATE system_prompt_versions
         SET is_active = TRUE
         WHERE id = $1
         RETURNING id, prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active, created_at`,
        [target.id],
      );
      activatedRow = {
        ...updRes.rows[0],
        created_by_name: target.created_by_name ?? null,
      };
    } else {
      const maxRes = await client.query<{ max_ver: number | string | null }>(
        'SELECT COALESCE(MAX(version_number), 0)::int AS max_ver FROM system_prompt_versions WHERE prompt_key = $1',
        [promptKey],
      );
      const nextVer = Number(maxRes.rows[0]?.max_ver ?? 0) + 1;
      const note =
        (params.changeInstruction ?? '').trim().slice(0, 500) ||
        `Rollback auf v${target.version_number} (${target.change_instruction || 'Gespeicherter Stand'})`;

      const insRes = await client.query<PromptVersionRow>(
        `INSERT INTO system_prompt_versions (
           prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active
         )
         VALUES ($1, $2, $3, $4, $5, TRUE)
         RETURNING id, prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active, created_at`,
        [promptKey, nextVer, target.prompt_text, note, params.adminUserId],
      );
      const fetched = await client.query<PromptVersionRow>(
        `SELECT spv.id, spv.prompt_key, spv.version_number, spv.prompt_text,
                spv.change_instruction, spv.created_by_user_id,
                u.full_name AS created_by_name, spv.is_active, spv.created_at
         FROM system_prompt_versions spv
         LEFT JOIN users u ON u.id = spv.created_by_user_id
         WHERE spv.id = $1`,
        [insRes.rows[0].id],
      );
      activatedRow = fetched.rows[0] ?? insRes.rows[0];
    }

    await syncLegacySystemPromptSetting(target.prompt_text, params.adminUserId, client);

    return {
      version: mapRowToDto(activatedRow),
      sourceVersionNumber: Number(target.version_number),
      promptKey,
    };
  });

  await recordSecurityAuditEvent({
    eventType: 'SYSTEM_PROMPT_ROLLED_BACK',
    userId: params.adminUserId,
    ip: params.ip ?? null,
    details: {
      promptKey: result.promptKey,
      mode,
      targetSourceVersion: result.sourceVersionNumber,
      activatedVersionNumber: result.version.versionNumber,
    },
  });

  return {
    version: result.version,
    mode,
  };
}

export async function resetSystemPromptToFactoryDefault(params: {
  promptKey?: string | null;
  mode?: 'switch' | 'clone_new';
  adminUserId: string;
  ip?: string | null;
}): Promise<{ version: SystemPromptVersionDto; mode: 'switch' | 'clone_new' }> {
  const promptKey = normalizePromptKey(params.promptKey);
  await ensureSystemPromptSeeded(promptKey);
  const mode = params.mode === 'clone_new' ? 'clone_new' : 'switch';
  const defaultTemplate = normalizePromptTextRaw(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);

  const result = await withTransaction(async (client) => {
    await client.query(
      'UPDATE system_prompt_versions SET is_active = FALSE WHERE prompt_key = $1 AND is_active = TRUE',
      [promptKey],
    );

    let activatedRow: PromptVersionRow | null = null;
    if (mode === 'switch') {
      const v1Res = await client.query<PromptVersionRow>(
        `SELECT spv.id, spv.prompt_key, spv.version_number, spv.prompt_text,
                spv.change_instruction, spv.created_by_user_id,
                u.full_name AS created_by_name, spv.is_active, spv.created_at
         FROM system_prompt_versions spv
         LEFT JOIN users u ON u.id = spv.created_by_user_id
         WHERE spv.prompt_key = $1 AND spv.version_number = 1
         LIMIT 1`,
        [promptKey],
      );
      const v1 = v1Res.rows[0];
      if (v1 && normalizePromptTextRaw(v1.prompt_text) === defaultTemplate) {
        const updRes = await client.query<PromptVersionRow>(
          `UPDATE system_prompt_versions
           SET is_active = TRUE
           WHERE id = $1
           RETURNING id, prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active, created_at`,
          [v1.id],
        );
        activatedRow = {
          ...updRes.rows[0],
          created_by_name: v1.created_by_name ?? null,
        };
      }
    }

    if (!activatedRow) {
      const maxRes = await client.query<{ max_ver: number | string | null }>(
        'SELECT COALESCE(MAX(version_number), 0)::int AS max_ver FROM system_prompt_versions WHERE prompt_key = $1',
        [promptKey],
      );
      const nextVer = Number(maxRes.rows[0]?.max_ver ?? 0) + 1;
      const insRes = await client.query<PromptVersionRow>(
        `INSERT INTO system_prompt_versions (
           prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active
         )
         VALUES ($1, $2, $3, $4, $5, TRUE)
         RETURNING id, prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active, created_at`,
        [promptKey, nextVer, defaultTemplate, 'Zurückgesetzt auf System-Standard (v1)', params.adminUserId],
      );
      const fetched = await client.query<PromptVersionRow>(
        `SELECT spv.id, spv.prompt_key, spv.version_number, spv.prompt_text,
                spv.change_instruction, spv.created_by_user_id,
                u.full_name AS created_by_name, spv.is_active, spv.created_at
         FROM system_prompt_versions spv
         LEFT JOIN users u ON u.id = spv.created_by_user_id
         WHERE spv.id = $1`,
        [insRes.rows[0].id],
      );
      activatedRow = fetched.rows[0] ?? insRes.rows[0];
    }

    await syncLegacySystemPromptSetting(defaultTemplate, params.adminUserId, client);
    return mapRowToDto(activatedRow);
  });

  await recordSecurityAuditEvent({
    eventType: 'SYSTEM_PROMPT_RESET_DEFAULT',
    userId: params.adminUserId,
    ip: params.ip ?? null,
    details: {
      promptKey,
      mode,
      activatedVersionNumber: result.versionNumber,
    },
  });

  return { version: result, mode };
}

export async function exportSystemPromptVersions(
  promptKeyRaw?: string | null,
): Promise<SystemPromptExportBundleDto> {
  const promptKey = normalizePromptKey(promptKeyRaw);
  await ensureSystemPromptSeeded(promptKey);

  const res = await getPool().query<PromptVersionRow>(
    `SELECT id, prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active, created_at
     FROM system_prompt_versions
     WHERE prompt_key = $1
     ORDER BY version_number ASC`,
    [promptKey],
  );

  const active = res.rows.find((r) => r.is_active);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    promptKey,
    activeVersionNumber: active ? Number(active.version_number) : 1,
    versions: res.rows.map((r) => ({
      versionNumber: Number(r.version_number),
      changeInstruction: r.change_instruction?.trim() || 'Initialer System-Standard',
      promptText: r.prompt_text,
      isActive: Boolean(r.is_active),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    })),
  };
}

export async function importSystemPromptVersions(params: {
  promptKey?: string | null;
  items: Array<{ promptText: string; changeInstruction?: string | null }>;
  activateLatest?: boolean;
  adminUserId: string;
  ip?: string | null;
}): Promise<{ importedVersions: SystemPromptVersionDto[]; activatedVersion: SystemPromptVersionDto }> {
  const promptKey = normalizePromptKey(params.promptKey);
  if (params.items.length === 0) {
    throw new SystemPromptError('Keine importierbaren Prompt-Versionen übergeben.', 400, 'EMPTY_IMPORT');
  }
  await ensureSystemPromptSeeded(promptKey);

  const defaultNorm = normalizePromptTextRaw(DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE);
  const cleanedItems = params.items.map((item, idx) => {
    const normalizedText = normalizePromptTextRaw(item.promptText);
    const validation = validateSystemPromptDraft(normalizedText, defaultNorm);
    if (!validation.valid) {
      throw new SystemPromptError(
        `Import-Eintrag #${idx + 1} ungültig: ${validation.errors[0] || 'Platzhalter-/Strukturfehler.'}`,
        422,
        'IMPORT_VALIDATION_FAILED',
        validation,
      );
    }
    return {
      promptText: normalizedText,
      changeInstruction:
        (item.changeInstruction ?? '').trim().slice(0, 500) || `JSON-Import #${idx + 1}`,
    };
  });

  const activateLatest = params.activateLatest !== false;

  const outcome = await withTransaction(async (client) => {
    const maxRes = await client.query<{ max_ver: number | string | null }>(
      'SELECT COALESCE(MAX(version_number), 0)::int AS max_ver FROM system_prompt_versions WHERE prompt_key = $1',
      [promptKey],
    );
    let nextVer = Number(maxRes.rows[0]?.max_ver ?? 0) + 1;

    if (activateLatest) {
      await client.query(
        'UPDATE system_prompt_versions SET is_active = FALSE WHERE prompt_key = $1 AND is_active = TRUE',
        [promptKey],
      );
    }

    const importedVersions: SystemPromptVersionDto[] = [];
    for (let i = 0; i < cleanedItems.length; i += 1) {
      const item = cleanedItems[i];
      const isLast = i === cleanedItems.length - 1;
      const shouldActivate = activateLatest && isLast;
      const insRes = await client.query<PromptVersionRow>(
        `INSERT INTO system_prompt_versions (
           prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, prompt_key, version_number, prompt_text, change_instruction, created_by_user_id, is_active, created_at`,
        [promptKey, nextVer, item.promptText, item.changeInstruction, params.adminUserId, shouldActivate],
      );
      nextVer += 1;
      importedVersions.push(mapRowToDto(insRes.rows[0]));
    }

    if (activateLatest && importedVersions.length > 0) {
      const latest = importedVersions[importedVersions.length - 1];
      await syncLegacySystemPromptSetting(latest.promptText, params.adminUserId, client);
      return { importedVersions, activatedVersion: latest };
    }

    const activeState = await resolveActiveVersionOrFallback(promptKey, client);
    return { importedVersions, activatedVersion: activeState.activeVersion };
  });

  await recordSecurityAuditEvent({
    eventType: 'SYSTEM_PROMPT_IMPORTED',
    userId: params.adminUserId,
    ip: params.ip ?? null,
    details: {
      promptKey,
      importedCount: outcome.importedVersions.length,
      activatedVersionNumber: outcome.activatedVersion.versionNumber,
    },
  });

  return outcome;
}

interface OpenRouterSimpleResponse {
  content: string;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  costUsd?: number;
}

async function callOpenRouterSimple(params: {
  apiKey: string;
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature: number;
  reasoningEffort: 'default' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
  responseFormatJson?: boolean;
  timeoutMs?: number;
}): Promise<OpenRouterSimpleResponse> {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
      'HTTP-Referer': 'https://instructorroutepilot.vs-net.uk',
      'X-Title': 'InstructorRoutePilot',
    },
    body: JSON.stringify(
      buildOpenRouterChatRequestBody({
        model: params.model,
        messages: params.messages,
        temperature: params.temperature,
        reasoningEffort: params.reasoningEffort,
        responseFormatJson: params.responseFormatJson,
        stream: false,
        includeUsage: true,
      }),
    ),
    signal: AbortSignal.timeout(params.timeoutMs ?? 120_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let detail = `HTTP ${res.status}`;
    try {
      const parsedErr = JSON.parse(errText) as { error?: { message?: string } };
      if (parsedErr.error?.message) detail = parsedErr.error.message;
    } catch {
      // Ignore
    }
    throw new OpenRouterError(
      `OpenRouter-Anfrage fehlgeschlagen (${detail}).`,
      res.status >= 400 ? res.status : 502,
      'OPENROUTER_HTTP_ERROR',
    );
  }

  const parsed = (await res.json()) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: unknown } }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      cost?: number;
      completion_tokens_details?: { reasoning_tokens?: number };
    };
  };
  if (parsed.error?.message) {
    throw new OpenRouterError(`OpenRouter-Fehler: ${parsed.error.message}`, 502, 'OPENROUTER_HTTP_ERROR');
  }
  const rawContent = parsed.choices?.[0]?.message?.content;
  const content = typeof rawContent === 'string' ? rawContent : '';
  if (!content.trim()) {
    throw new OpenRouterError('OpenRouter hat eine leere Antwort zurückgegeben.', 502, 'OPENROUTER_EMPTY');
  }

  return {
    content,
    promptTokens: parsed.usage?.prompt_tokens,
    completionTokens: parsed.usage?.completion_tokens,
    reasoningTokens: parsed.usage?.completion_tokens_details?.reasoning_tokens,
    costUsd:
      typeof parsed.usage?.cost === 'number' && Number.isFinite(parsed.usage.cost)
        ? parsed.usage.cost
        : undefined,
  };
}

export async function proposeSystemPromptEdit(params: {
  promptKey?: string | null;
  instruction: string;
  basePromptText?: string | null;
  modelOverride?: string | null;
  adminUserId: string;
}): Promise<{
  basePromptText: string;
  draftPromptText: string;
  changeInstruction: string;
  model: string;
  durationMs: number;
  validation: SystemPromptValidationResult;
  diffStats: SystemPromptDiffStats;
  promptTokens?: number;
  completionTokens?: number;
  costUsd?: number | null;
}> {
  const promptKey = normalizePromptKey(params.promptKey);
  await ensureSystemPromptSeeded(promptKey);

  const instruction = params.instruction.trim();
  if (instruction.length < 3) {
    throw new SystemPromptError(
      'Bitte beschreiben Sie die gewünschte Änderung in mindestens 3 Zeichen.',
      400,
      'INSTRUCTION_TOO_SHORT',
    );
  }

  const [runtime, metaModelSetting, activeState] = await Promise.all([
    getAiRuntimeConfig(),
    getMetaPromptModelSetting(),
    resolveActiveVersionOrFallback(promptKey),
  ]);

  if (!runtime.apiKey) {
    throw new SystemPromptError(
      'Kein OpenRouter API-Key auf dem Server konfiguriert. Bitte zuerst im Tab „OpenRouter API & Modell“ hinterlegen.',
      400,
      'OPENROUTER_KEY_MISSING',
    );
  }

  const usedModel =
    params.modelOverride?.trim() || metaModelSetting || runtime.model;
  const basePrompt = normalizePromptTextRaw(
    params.basePromptText?.trim() || activeState.activeVersion.promptText,
  );
  const placeholdersList = Array.from(
    new Set([
      ...REQUIRED_SYSTEM_PROMPT_PLACEHOLDERS.map((p) => p.token),
      ...extractWellFormedPlaceholders(basePrompt),
    ]),
  ).join(', ');

  const userMessage = `### AKTUELLER SYSTEM-PROMPT (VOLLTEXT)
${basePrompt}

### PFLICHT-PLATZHALTER (UNBEDINGT EXAKT BEIBEHALTEN)
${placeholdersList}

### ÄNDERUNGSANWEISUNG DES ADMINISTRATORS
${instruction}

Gib jetzt AUSSCHLIESSLICH den vollständigen, minimal-invasiv angepassten System-Prompt zurück (ohne Markdown-Codeblock und ohne Erklärtext).`;

  const startedAt = Date.now();
  try {
    const aiRes = await callOpenRouterSimple({
      apiKey: runtime.apiKey,
      model: usedModel,
      messages: [
        { role: 'system', content: META_PROMPT_EDITOR_SYSTEM_PROMPT },
        { role: 'user', content: userMessage },
      ],
      temperature: 0.1,
      reasoningEffort: 'default',
      responseFormatJson: false,
      timeoutMs: 120_000,
    });
    const durationMs = Date.now() - startedAt;
    const draftPromptText = cleanMetaPromptAiResponse(aiRes.content);
    const validation = validateSystemPromptDraft(draftPromptText, basePrompt);
    const diffStats = computePromptDiffStats(basePrompt, draftPromptText);

    const promptTokens =
      aiRes.promptTokens ??
      estimateTokensFromChars(META_PROMPT_EDITOR_SYSTEM_PROMPT.length + userMessage.length);
    const completionTokens =
      aiRes.completionTokens ?? estimateTokensFromChars(aiRes.content.length);
    const tokensEstimated = aiRes.promptTokens === undefined || aiRes.completionTokens === undefined;
    const costUsd =
      aiRes.costUsd ?? estimateModelCostUsd(usedModel, promptTokens, completionTokens);

    await recordAiUsageLog({
      schoolId: null,
      instructorId: params.adminUserId,
      triggeredByUserId: params.adminUserId,
      feature: 'admin_test',
      model: usedModel,
      studentCount: 0,
      lessonsProposed: 0,
      attempts: 1,
      promptTokens,
      completionTokens,
      reasoningTokens: aiRes.reasoningTokens,
      isEstimated: tokensEstimated,
      costUsd,
      costIsEstimated: aiRes.costUsd === undefined && costUsd !== null,
      durationMs,
      status: 'success',
    });

    return {
      basePromptText: basePrompt,
      draftPromptText,
      changeInstruction: instruction,
      model: usedModel,
      durationMs,
      validation,
      diffStats,
      promptTokens,
      completionTokens,
      costUsd,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    await recordAiUsageLog({
      schoolId: null,
      instructorId: params.adminUserId,
      triggeredByUserId: params.adminUserId,
      feature: 'admin_test',
      model: usedModel,
      studentCount: 0,
      lessonsProposed: 0,
      attempts: 1,
      durationMs,
      status: 'error',
      errorMessage: err instanceof Error ? err.message : 'Meta-Prompt fehlgeschlagen',
    });
    throw err;
  }
}

function applyDeterministicPlaceholderFixes(text: string, expectedTokens: string[]): string {
  let next = cleanMetaPromptAiResponse(text);
  for (const tok of expectedTokens) {
    const key = tok.slice(2, -2);
    // Repair whitespace inside double braces: `{{ key }}` -> `{{key}}`
    const spacedDoubleRe = new RegExp(`\\{\\{\\s*${escapeRegExp(key)}\\s*\\}\\}`, 'g');
    next = next.replace(spacedDoubleRe, tok);
    // Repair half-closed `{{key}` or unclosed `{{key` -> `{{key}}`
    const unclosedOrHalfRe = new RegExp(
      `\\{\\{\\s*${escapeRegExp(key)}\\s*(?:\\}(?!\\})|(?!\\}))`,
      'g',
    );
    next = next.replace(unclosedOrHalfRe, tok);
    // Repair single-brace placeholder `{key}` or `{key}}` when `{{key}}` is absent
    if (!next.includes(tok)) {
      const singleRe = new RegExp(`(?<!\\{)\\{\\s*${escapeRegExp(key)}\\s*\\}\\}?`, 'g');
      next = next.replace(singleRe, tok);
    }
  }
  return normalizePromptTextRaw(next);
}

function applyDeterministicRescueFromBaseline(draft: string, baseline: string): string {
  let result = normalizePromptTextRaw(draft);
  if (result.length < 100 || result.length > AI_SYSTEM_PROMPT_MAX_LENGTH) {
    return baseline;
  }
  const validation = validateSystemPromptDraft(result, baseline);

  // Restore missing Section 4 if any JSON contract field is missing
  if (validation.missingJsonContractFields.length > 0) {
    const baseSec4 = extractMarkdownSection(baseline, '### 4.');
    if (baseSec4) {
      const draftSec4Idx = result.indexOf('### 4.');
      if (draftSec4Idx !== -1) {
        result = `${result.slice(0, draftSec4Idx).trim()}\n\n${baseSec4}`;
      } else {
        result = `${result}\n\n${baseSec4}`;
      }
    }
  }

  // Restore any still-missing {{...}} placeholders by re-inserting their baseline lines/context
  const afterSec4 = validateSystemPromptDraft(result, baseline);
  if (afterSec4.missingPlaceholders.length > 0) {
    const baseLines = baseline.split('\n');
    const missingHints: string[] = [];
    for (const tok of afterSec4.missingPlaceholders) {
      const matchingLine = baseLines.find((line) => line.includes(tok));
      if (matchingLine && !result.includes(tok)) {
        missingHints.push(matchingLine.trim());
      } else if (!result.includes(tok)) {
        missingHints.push(`- Laufzeit-Platzhalter: ${tok}`);
      }
    }
    if (missingHints.length > 0) {
      const sec3Idx = result.indexOf('### 3.');
      const insertBlock = `${missingHints.join('\n')}`;
      if (sec3Idx !== -1) {
        result = `${result.slice(0, sec3Idx).trim()}\n${insertBlock}\n\n${result.slice(sec3Idx).trim()}`;
      } else {
        result = `${result}\n\n${insertBlock}`;
      }
    }
  }

  return normalizePromptTextRaw(result);
}

export async function repairSystemPromptDraft(params: {
  promptKey?: string | null;
  basePromptText?: string | null;
  draftPromptText: string;
  changeInstruction?: string | null;
  modelOverride?: string | null;
  adminUserId: string;
}): Promise<{
  repairedPromptText: string;
  repairMethod: 'deterministic' | 'ai' | 'ai_plus_fallback' | 'deterministic_fallback';
  validation: SystemPromptValidationResult;
  diffStats: SystemPromptDiffStats;
}> {
  const promptKey = normalizePromptKey(params.promptKey);
  await ensureSystemPromptSeeded(promptKey);
  const activeState = await resolveActiveVersionOrFallback(promptKey);
  const basePrompt = normalizePromptTextRaw(
    params.basePromptText?.trim() || activeState.activeVersion.promptText,
  );
  const initialValidation = validateSystemPromptDraft(params.draftPromptText, basePrompt);
  const expectedTokens = initialValidation.requiredPlaceholders;

  // Step 1: Deterministic syntax fix (e.g., {{ buffer_minutes }} or {buffer_minutes})
  const detFixed = applyDeterministicPlaceholderFixes(params.draftPromptText, expectedTokens);
  const detVal = validateSystemPromptDraft(detFixed, basePrompt);
  if (detVal.valid) {
    return {
      repairedPromptText: detFixed,
      repairMethod: 'deterministic',
      validation: detVal,
      diffStats: computePromptDiffStats(basePrompt, detFixed),
    };
  }

  // Step 2: AI repair if OpenRouter key exists
  const [runtime, metaModelSetting] = await Promise.all([
    getAiRuntimeConfig(),
    getMetaPromptModelSetting(),
  ]);
  const usedModel = params.modelOverride?.trim() || metaModelSetting || runtime.model;

  if (runtime.apiKey) {
    const repairSystem = `${META_PROMPT_EDITOR_SYSTEM_PROMPT}
Zusatzaufgabe REPARATUR: Im fehlerhaften Entwurf fehlen Pflicht-Platzhalter oder JSON-Schema-Teile. Stelle ALLE fehlenden {{platzhalter}} an der fachlich richtigen Stelle exakt wieder her und stelle sicher, dass Abschnitt 1 und Abschnitt 4 (JSON-Schema) vollständig intakt sind.`;

    const repairUser = `### BASIS-SYSTEM-PROMPT (MIT ALLEN PLATZHALTERN)
${basePrompt}

### FEHLERHAFTER ENTWURF
${detFixed}

### ERKANNTE FEHLER
${detVal.errors.map((e) => `- ${e}`).join('\n')}
Fehlende Platzhalter: ${detVal.missingPlaceholders.join(', ') || 'keine'}
${params.changeInstruction?.trim() ? `Ursprünglicher Änderungswunsch: ${params.changeInstruction.trim()}` : ''}

Gib AUSSCHLIESSLICH den reparierten, vollständigen System-Prompt ohne Markdown-Codeblöcke zurück.`;

    try {
      const startedAt = Date.now();
      const aiRes = await callOpenRouterSimple({
        apiKey: runtime.apiKey,
        model: usedModel,
        messages: [
          { role: 'system', content: repairSystem },
          { role: 'user', content: repairUser },
        ],
        temperature: 0.1,
        reasoningEffort: 'default',
        responseFormatJson: false,
        timeoutMs: 90_000,
      });
      const aiCandidate = applyDeterministicPlaceholderFixes(aiRes.content, expectedTokens);
      const aiVal = validateSystemPromptDraft(aiCandidate, basePrompt);
      await recordAiUsageLog({
        schoolId: null,
        instructorId: params.adminUserId,
        triggeredByUserId: params.adminUserId,
        feature: 'admin_test',
        model: usedModel,
        studentCount: 0,
        lessonsProposed: 0,
        attempts: 1,
        promptTokens: aiRes.promptTokens,
        completionTokens: aiRes.completionTokens,
        reasoningTokens: aiRes.reasoningTokens,
        isEstimated: aiRes.promptTokens === undefined,
        costUsd: aiRes.costUsd ?? null,
        durationMs: Date.now() - startedAt,
        status: 'success',
      });

      if (aiVal.valid) {
        return {
          repairedPromptText: aiCandidate,
          repairMethod: 'ai',
          validation: aiVal,
          diffStats: computePromptDiffStats(basePrompt, aiCandidate),
        };
      }

      const rescued = applyDeterministicRescueFromBaseline(aiCandidate, basePrompt);
      const rescuedVal = validateSystemPromptDraft(rescued, basePrompt);
      return {
        repairedPromptText: rescued,
        repairMethod: 'ai_plus_fallback',
        validation: rescuedVal,
        diffStats: computePromptDiffStats(basePrompt, rescued),
      };
    } catch {
      // Fall through to deterministic rescue
    }
  }

  const rescued = applyDeterministicRescueFromBaseline(detFixed, basePrompt);
  const rescuedVal = validateSystemPromptDraft(rescued, basePrompt);
  return {
    repairedPromptText: rescued,
    repairMethod: 'deterministic_fallback',
    validation: rescuedVal,
    diffStats: computePromptDiffStats(basePrompt, rescued),
  };
}

export async function runSystemPromptSandboxTest(params: {
  promptText: string;
  modelOverride?: string | null;
  adminUserId: string;
  ip?: string | null;
}): Promise<SystemPromptSandboxResultDto> {
  const runtime = await getAiRuntimeConfig();
  if (!runtime.apiKey) {
    throw new SystemPromptError(
      'Kein OpenRouter API-Key auf dem Server konfiguriert. Für den Sandbox-Testlauf wird eine aktive OpenRouter-Anbindung benötigt.',
      400,
      'OPENROUTER_KEY_MISSING',
    );
  }

  const usedModel = params.modelOverride?.trim() || runtime.model;
  const { snapshot, meta } = await resolveSnapshotWithMeta();
  const renderedSystemPrompt = renderAiSystemPromptTemplate(
    normalizePromptTextRaw(params.promptText),
    snapshot.promptVars,
  );

  const startedAt = Date.now();
  try {
    const aiRes = await callOpenRouterSimple({
      apiKey: runtime.apiKey,
      model: usedModel,
      messages: [
        { role: 'system', content: renderedSystemPrompt },
        { role: 'user', content: snapshot.userPrompt },
      ],
      temperature: runtime.temperature,
      reasoningEffort: runtime.reasoningEffort,
      responseFormatJson: true,
      timeoutMs: Math.min(runtime.timeoutSeconds, 180) * 1000,
    });
    const durationMs = Date.now() - startedAt;
    const schemaCheck = validateAiScheduleJsonOutput(aiRes.content);

    const parsed = schemaCheck.parsedData;
    const rides = parsed?.planned_rides ?? [];
    const unscheduled = parsed?.unscheduled_students ?? [];

    // Compute vehicle switches along chronologically sorted rides per day
    const sortedRides = [...rides].sort((a, b) =>
      a.date !== b.date
        ? a.date.localeCompare(b.date)
        : a.start_time.localeCompare(b.start_time),
    );
    let vehicleSwitchesCount = 0;
    for (let i = 1; i < sortedRides.length; i += 1) {
      const prev = sortedRides[i - 1];
      const curr = sortedRides[i];
      if (prev.date !== curr.date) continue;
      const prevVeh = `${prev.vehicle_id ?? prev.vehicle_code ?? ''}|${prev.secondary_vehicle_id ?? prev.secondary_vehicle_code ?? ''}`;
      const currVeh = `${curr.vehicle_id ?? curr.vehicle_code ?? ''}|${curr.secondary_vehicle_id ?? curr.secondary_vehicle_code ?? ''}`;
      if (prevVeh !== currVeh) {
        vehicleSwitchesCount += 1;
      }
    }

    const combinedBlocksCount = sortedRides.filter(
      (r) => r.is_combined_block === true || (r.units_count ?? 1) >= 2,
    ).length;

    const summaryObj =
      parsed?.summary && typeof parsed.summary === 'object' ? parsed.summary : null;
    const summaryStr = typeof parsed?.summary === 'string' ? parsed.summary : '';

    const estimatedTotalEmptyDriveMin =
      summaryObj?.estimated_total_empty_drive_min !== undefined
        ? Math.round(summaryObj.estimated_total_empty_drive_min)
        : sortedRides.reduce((sum, r) => sum + Math.round(r.estimated_empty_drive_min ?? 0), 0);

    const promptTokens =
      aiRes.promptTokens ??
      estimateTokensFromChars(renderedSystemPrompt.length + snapshot.userPrompt.length);
    const completionTokens =
      aiRes.completionTokens ?? estimateTokensFromChars(aiRes.content.length);
    const tokensEstimated = aiRes.promptTokens === undefined || aiRes.completionTokens === undefined;
    const costUsd =
      aiRes.costUsd ?? estimateModelCostUsd(usedModel, promptTokens, completionTokens);

    await recordAiUsageLog({
      schoolId: null,
      instructorId: params.adminUserId,
      triggeredByUserId: params.adminUserId,
      feature: 'admin_test',
      model: usedModel,
      periodStart: snapshot.periodStart || null,
      periodEnd: snapshot.periodEnd || null,
      studentCount: snapshot.studentCount,
      lessonsProposed: sortedRides.length,
      attempts: 1,
      promptTokens,
      completionTokens,
      reasoningTokens: aiRes.reasoningTokens,
      isEstimated: tokensEstimated,
      costUsd,
      costIsEstimated: aiRes.costUsd === undefined && costUsd !== null,
      durationMs,
      status: schemaCheck.schemaValid ? 'success' : 'error',
      errorMessage: schemaCheck.schemaValid ? null : schemaCheck.schemaErrors[0] ?? 'Schemafehler',
    });

    await recordSecurityAuditEvent({
      eventType: 'SYSTEM_PROMPT_SANDBOX_TESTED',
      userId: params.adminUserId,
      ip: params.ip ?? null,
      details: {
        model: usedModel,
        snapshotSource: meta.source,
        ok: schemaCheck.jsonValid && schemaCheck.schemaValid,
        ridesCount: sortedRides.length,
      },
    });

    return {
      ok: schemaCheck.jsonValid && schemaCheck.schemaValid,
      model: usedModel,
      durationMs,
      snapshotSource: meta.source,
      snapshotMeta: meta,
      jsonValid: schemaCheck.jsonValid,
      schemaValid: schemaCheck.schemaValid,
      schemaErrors: schemaCheck.schemaErrors,
      ridesCount: sortedRides.length,
      unscheduledCount: unscheduled.length,
      estimatedTotalEmptyDriveMin,
      vehicleSwitchesCount,
      combinedBlocksCount,
      vehicleBlocksNote: summaryObj?.vehicle_blocks_note || '',
      notes: summaryObj?.notes || summaryStr || '',
      ridesPreview: sortedRides.slice(0, 25).map((r) => ({
        studentId: r.student_id,
        date: r.date,
        startTime: r.start_time,
        endTime: r.end_time,
        vehicleId: r.vehicle_id ?? r.vehicle_code ?? '-',
        secondaryVehicleId: r.secondary_vehicle_id ?? r.secondary_vehicle_code ?? null,
        category: r.category ?? 'regular',
        unitsCount: Math.round(r.units_count ?? 1),
        isCombinedBlock: Boolean(r.is_combined_block),
        estimatedEmptyDriveMin:
          r.estimated_empty_drive_min !== undefined
            ? Math.round(r.estimated_empty_drive_min)
            : null,
        routeChainReason: r.route_chain_reason ?? '',
      })),
      unscheduledPreview: unscheduled.slice(0, 20).map((u) => ({
        studentId: u.student_id || '-',
        category: u.category ?? null,
        missingLessons: Math.round(u.missing_lessons ?? u.missing_units ?? 0),
        reason: u.reason || '',
      })),
      rawResponsePreview: aiRes.content.slice(0, 24_000),
      promptTokens,
      completionTokens,
      reasoningTokens: aiRes.reasoningTokens,
      costUsd,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    await recordAiUsageLog({
      schoolId: null,
      instructorId: params.adminUserId,
      triggeredByUserId: params.adminUserId,
      feature: 'admin_test',
      model: usedModel,
      periodStart: snapshot.periodStart || null,
      periodEnd: snapshot.periodEnd || null,
      studentCount: snapshot.studentCount,
      lessonsProposed: 0,
      attempts: 1,
      durationMs,
      status: 'error',
      errorMessage: err instanceof Error ? err.message : 'Sandbox fehlgeschlagen',
    });
    throw err;
  }
}
