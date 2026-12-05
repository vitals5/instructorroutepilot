import { z } from 'zod';
import type {
  CsvAiPrivacyPreviewDto,
  CsvColumnMappingRule,
  CsvMappingConfig,
  CsvSyntheticColumnProfile,
  CsvUnitMode,
  ImportTargetField,
  LicenseClass,
  MaxBlockUnits,
} from '../types.js';
import { recordAiUsageLog } from './aiUsage.js';
import {
  buildOpenRouterChatRequestBody,
  getOpenRouterTimeoutMs,
} from './openrouter.js';
import {
  getAiRuntimeConfig,
  normalizeOpenRouterReasoningEffort,
  normalizeOpenRouterTemperature,
} from './settings.js';
import { ALL_LICENSE_CLASSES } from './trainingRules.js';

export const ALL_IMPORT_TARGET_FIELDS = [
  'ignore',
  'full_name',
  'first_name',
  'last_name',
  'email',
  'phone',
  'street',
  'postal_code',
  'city',
  'postal_city',
  'full_address',
  'license_class',
  'branch_name',
  'primary_instructor',
  'completed_regular_units',
  'completed_overland_units',
  'completed_highway_units',
  'completed_night_units',
  'completed_special_units',
  'desired_lessons_per_week',
  'max_block_units',
  'training_status',
  'practical_exam_date',
  'notes',
] as const satisfies readonly ImportTargetField[];

function normalizeLicenseClassToken(raw: string): LicenseClass | null {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/^(KLASSE|KL\.?|FS|FÜHRERSCHEIN|FUEHRERSCHEIN)\s*:?\s*/u, '')
    .replace(/[\s\-_]+/g, '');
  if ((ALL_LICENSE_CLASSES as readonly string[]).includes(cleaned)) {
    return cleaned as LicenseClass;
  }
  return null;
}

/**
 * Maps an arbitrary cell string strictly into a synthetic/anonymized type pattern token.
 * Real personal data (names, emails, streets, phones, notes) is never preserved.
 */
export function classifyValueToSyntheticToken(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '[LEER]';

  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return '[EMAIL]';
  }
  if (/^\d{5}$/.test(trimmed)) {
    return '[PLZ_5]';
  }
  if (/^\d{5}\s+[A-Za-zÄÖÜäöüß\-\s\.]{2,}$/u.test(trimmed)) {
    return '[PLZ_ORT]';
  }

  const normalizedCls = normalizeLicenseClassToken(trimmed);
  if (normalizedCls) {
    return `[KLASSE: ${normalizedCls}]`;
  }

  // Phone: starts with + or 0 and contains at least 7 digits with typical phone separators
  const digitCount = trimmed.replace(/\D/g, '').length;
  if (
    digitCount >= 7 &&
    digitCount <= 16 &&
    /^[+()0-9\s\-/.]+$/.test(trimmed) &&
    (/^(\+|0)/.test(trimmed) || /[\/\-\s]/.test(trimmed))
  ) {
    return '[TELEFON]';
  }

  if (/^(?:\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{2}-\d{2})$/.test(trimmed)) {
    return '[DATUM]';
  }

  // Full combined address containing 5-digit PLZ + letters before/after
  if (/\b\d{5}\b/.test(trimmed) && /[A-Za-zÄÖÜäöüß]{2,}/u.test(trimmed)) {
    return '[VOLLADRESSE]';
  }

  // Street + house number (e.g. "Bahnhofstraße 12a" or "Am Markt 4")
  if (
    /^[A-Za-zÄÖÜäöüß.\-\s]{3,}\s+\d{1,4}[a-zA-Z]?$/u.test(trimmed) ||
    /(?:str\.|straße|strasse|weg|platz|allee|ring|gasse|damm)\s*\d+/iu.test(trimmed)
  ) {
    return '[STRASSE_HNR]';
  }

  // Numeric values or duration with unit suffix
  const numMatch = /^(-?\d+(?:[.,]\d+)?)\s*(min\.?|minuten|std\.?|stunde|stunden|ue|eh)?$/iu.exec(
    trimmed,
  );
  if (numMatch) {
    const numeric = Number.parseFloat(numMatch[1].replace(',', '.'));
    const suffix = (numMatch[2] ?? '').toLowerCase();
    if (Number.isFinite(numeric)) {
      if (suffix.startsWith('min') || (numeric >= 45 && numeric % 15 === 0 && numeric <= 4500)) {
        return `[ZAHL_MINUTEN: ${Math.round(numeric)}]`;
      }
      return `[ZAHL: ${Math.round(numeric * 10) / 10}]`;
    }
  }

  const statusNorm = trimmed
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ');
  if (
    /^(aktiv|active|laeuft|laufend|pausiert|pause|paused|bestanden|passed|abgeschlossen|fertig|completed|archiviert|archived|abgemeldet|inaktiv|inactive|ausgeschieden|geloescht|beendet)$/.test(
      statusNorm,
    )
  ) {
    return '[STATUS]';
  }

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (
    words.length >= 2 &&
    words.length <= 4 &&
    /^[A-Za-zÄÖÜäöüß\-.,'\s]+$/u.test(trimmed) &&
    !trimmed.includes('@')
  ) {
    return trimmed.includes(',') ? '[TEXT_NACHNAME_VORNAME]' : '[TEXT_NAME]';
  }
  if (words.length === 1 && /^[A-Za-zÄÖÜäöüß\-']+$/u.test(trimmed) && trimmed.length <= 32) {
    return '[TEXT_WORT]';
  }
  return '[TEXT_FREI]';
}

/**
 * Redacts a column header if it accidentally contains PII instead of a column label.
 */
export function sanitizeHeaderForAi(header: string): string {
  const clean = header.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
  if (!clean) return '[HEADER_LEER]';
  const token = classifyValueToSyntheticToken(clean);
  if (
    token === '[EMAIL]' ||
    token === '[TELEFON]' ||
    token === '[PLZ_5]' ||
    token === '[PLZ_ORT]' ||
    token === '[VOLLADRESSE]' ||
    token === '[STRASSE_HNR]'
  ) {
    return `[HEADER_REDACTED_${token.slice(1, -1)}]`;
  }
  return clean;
}

/**
 * Summarizes every spreadsheet column exclusively via sanitized headers and synthetic token patterns.
 */
export function buildSyntheticColumnProfiles(
  headers: string[],
  dataRows: string[][],
): CsvSyntheticColumnProfile[] {
  return headers.map((header, columnIndex) => {
    const patternCounts = new Map<string, number>();
    const numericValues: number[] = [];
    let nonEmptyCount = 0;

    for (const row of dataRows) {
      const cell = (row[columnIndex] ?? '').trim();
      if (!cell) continue;
      nonEmptyCount += 1;
      const token = classifyValueToSyntheticToken(cell);
      patternCounts.set(token, (patternCounts.get(token) ?? 0) + 1);

      const numMatch = /^(\d+(?:[.,]\d+)?)\s*(?:min\.?|minuten|std\.?|ue)?$/iu.exec(cell);
      if (numMatch && !/^\d{5}$/.test(cell)) {
        const val = Number.parseFloat(numMatch[1].replace(',', '.'));
        if (Number.isFinite(val)) numericValues.push(val);
      }
    }

    const sortedPatterns = Array.from(patternCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([pat]) => pat);

    let numericSummary: { min: number; max: number; median: number } | null = null;
    if (numericValues.length > 0) {
      numericValues.sort((a, b) => a - b);
      const mid = Math.floor(numericValues.length / 2);
      numericSummary = {
        min: numericValues[0],
        max: numericValues[numericValues.length - 1],
        median: numericValues[mid],
      };
    }

    return {
      columnIndex,
      sanitizedHeader: sanitizeHeaderForAi(header),
      syntheticPatterns: sortedPatterns.length > 0 ? sortedPatterns : ['[LEER]'],
      nonEmptyCount,
      totalRows: dataRows.length,
      numericSummary,
    };
  });
}

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function scoreHeaderHeuristic(
  header: string,
  profile: CsvSyntheticColumnProfile,
): { target: ImportTargetField; confidence: number } {
  const norm = normalizeHeaderKey(header);
  const pats = profile.syntheticPatterns;
  const hasPat = (prefix: string) => pats.some((p) => p.startsWith(prefix));

  // Header keyword matching first (high precision)
  if (/^(vorname|first name|given name|rufnamen?)$/.test(norm) || (norm.includes('vorname') && !norm.includes('nachname'))) {
    return { target: 'first_name', confidence: 0.98 };
  }
  if (/^(nachname|familienname|zuname|last name|surname)$/.test(norm) || (norm.includes('nachname') && !norm.includes('vorname'))) {
    return { target: 'last_name', confidence: 0.98 };
  }
  if (/^(name|schuelername|fahrschueler|vollname|full name|schueler|pupil|kandidat|bewerber)$/.test(norm)) {
    return { target: 'full_name', confidence: 0.95 };
  }
  if (/(e ?mail|mailadresse|mail address)/.test(norm)) {
    return { target: 'email', confidence: 0.98 };
  }
  if (/(telefon|tel|handy|mobil|phone|rufnummer)/.test(norm)) {
    return { target: 'phone', confidence: 0.96 };
  }
  if (/(plz|postleitzahl|postal)/.test(norm) && /(ort|stadt|city)/.test(norm)) {
    return { target: 'postal_city', confidence: 0.97 };
  }
  if (/^(plz|postleitzahl|postal code|zip)$/.test(norm) || norm.includes('postleitzahl')) {
    return { target: 'postal_code', confidence: 0.97 };
  }
  if (/^(strasse|street|anschrift strasse|hausnummer)/.test(norm) || (norm.includes('strasse') && !norm.includes('plz') && !norm.includes('ort'))) {
    return { target: 'street', confidence: 0.95 };
  }
  if (/^(ort|wohnort|stadt|city|gemeinde)$/.test(norm)) {
    return { target: 'city', confidence: 0.95 };
  }
  if (/(adresse|anschrift|address|wohnadresse)/.test(norm)) {
    return { target: 'full_address', confidence: 0.9 };
  }
  if (/(klasse|fuehrerschein|license|fs klasse)/.test(norm)) {
    return { target: 'license_class', confidence: 0.96 };
  }
  if (/(filiale|standort|branch|zweigstelle)/.test(norm)) {
    return { target: 'branch_name', confidence: 0.93 };
  }
  if (/(fahrlehrer|ausbilder|instructor|stammlehrer)/.test(norm)) {
    return { target: 'primary_instructor', confidence: 0.93 };
  }
  if (/(ueberland|overland|uebf|uel|landstrasse)/.test(norm)) {
    return { target: 'completed_overland_units', confidence: 0.95 };
  }
  if (/(autobahn|highway|bab|ab fahrt)/.test(norm)) {
    return { target: 'completed_highway_units', confidence: 0.95 };
  }
  if (/(nacht|dunkel|beleuchtung|night)/.test(norm)) {
    return { target: 'completed_night_units', confidence: 0.95 };
  }
  if (/(klassen sonder|anhaenger|zweirad|special)/.test(norm)) {
    return { target: 'completed_special_units', confidence: 0.88 };
  }
  if (/(uebung|grundausbildung|grundstund|grundfahrt|fahrstund|basisstund|regular|absolviert|abgeleistet)/.test(norm)) {
    return { target: 'completed_regular_units', confidence: 0.9 };
  }
  if (/(woche|pro woche|wunsch|desired|weekly)/.test(norm)) {
    return { target: 'desired_lessons_per_week', confidence: 0.88 };
  }
  if (/(block|max block|max std|blockgroesse)/.test(norm)) {
    return { target: 'max_block_units', confidence: 0.88 };
  }
  if (/(pruefungsdatum|pruefungstermin|exam ?date|tuev ?termin|dekra ?termin|praxis ?termin)/.test(norm)) {
    return { target: 'practical_exam_date', confidence: 0.94 };
  }
  if (
    /^(status|ausbildungsstatus|schuelerstatus|zustand|aktivitaet|teilnahmestatus|archiv)$/.test(norm) ||
    (norm.includes('status') && !norm.includes('pruefung') && !norm.includes('einladung'))
  ) {
    return { target: 'training_status', confidence: 0.94 };
  }
  if (/(notiz|bemerkung|kommentar|hinweis|notes)/.test(norm)) {
    return { target: 'notes', confidence: 0.9 };
  }

  // Fallback on synthetic pattern tokens
  if (hasPat('[EMAIL]')) return { target: 'email', confidence: 0.9 };
  if (hasPat('[TELEFON]')) return { target: 'phone', confidence: 0.88 };
  if (hasPat('[PLZ_5]')) return { target: 'postal_code', confidence: 0.86 };
  if (hasPat('[PLZ_ORT]')) return { target: 'postal_city', confidence: 0.86 };
  if (hasPat('[VOLLADRESSE]')) return { target: 'full_address', confidence: 0.85 };
  if (hasPat('[STRASSE_HNR]')) return { target: 'street', confidence: 0.84 };
  if (hasPat('[KLASSE:')) return { target: 'license_class', confidence: 0.85 };
  if (hasPat('[STATUS]')) return { target: 'training_status', confidence: 0.85 };
  if (hasPat('[DATUM]')) return { target: 'practical_exam_date', confidence: 0.78 };
  if (hasPat('[TEXT_NACHNAME_VORNAME]') || hasPat('[TEXT_NAME]')) {
    return { target: 'full_name', confidence: 0.72 };
  }

  return { target: 'ignore', confidence: 0.4 };
}

export function detectUnitModeFromProfiles(
  rules: CsvColumnMappingRule[],
  profiles: CsvSyntheticColumnProfile[],
  headers: string[],
): CsvUnitMode {
  const hourTargets = new Set<ImportTargetField>([
    'completed_regular_units',
    'completed_overland_units',
    'completed_highway_units',
    'completed_night_units',
    'completed_special_units',
  ]);

  let minuteScore = 0;
  let unitScore = 0;

  for (const rule of rules) {
    if (!hourTargets.has(rule.targetField)) continue;
    const hNorm = normalizeHeaderKey(headers[rule.sourceColumnIndex] ?? '');
    if (/(minuten|min\b)/.test(hNorm)) minuteScore += 3;
    if (/(45 min|einheiten|ue\b|fahrstunden|anzahl)/.test(hNorm)) unitScore += 2;

    const prof = profiles[rule.sourceColumnIndex];
    if (prof) {
      if (prof.syntheticPatterns.some((p) => p.startsWith('[ZAHL_MINUTEN:'))) {
        minuteScore += 2;
      }
      if (prof.numericSummary && prof.numericSummary.median >= 45 && prof.numericSummary.median % 15 === 0) {
        minuteScore += 2;
      } else if (prof.numericSummary && prof.numericSummary.max <= 40) {
        unitScore += 1;
      }
    }
  }

  return minuteScore > unitScore ? 'minutes' : 'units_45';
}

export function inferColumnMappingHeuristically(params: {
  headers: string[];
  dataRows: string[][];
  defaultLicenseClass?: LicenseClass;
  defaultBranchId?: string | null;
  defaultDesiredLessonsPerWeek?: number;
  defaultMaxBlockUnits?: MaxBlockUnits | null;
  headerRowIndex?: number;
}): {
  mappingConfig: CsvMappingConfig;
  syntheticProfiles: CsvSyntheticColumnProfile[];
} {
  const syntheticProfiles = buildSyntheticColumnProfiles(params.headers, params.dataRows);
  const usedSingleTargets = new Set<ImportTargetField>();
  const multiAllowed = new Set<ImportTargetField>(['ignore', 'full_name', 'notes']);

  const rules: CsvColumnMappingRule[] = params.headers.map((header, idx) => {
    const profile = syntheticProfiles[idx];
    const guess = scoreHeaderHeuristic(header, profile);
    let targetField = guess.target;
    let confidence = guess.confidence;

    if (!multiAllowed.has(targetField) && usedSingleTargets.has(targetField)) {
      targetField = 'ignore';
      confidence = 0.25;
    } else if (targetField !== 'ignore') {
      usedSingleTargets.add(targetField);
    }

    return {
      sourceColumnIndex: idx,
      sourceHeader: header,
      targetField,
      confidence,
      syntheticPattern: profile.syntheticPatterns.slice(0, 2).join(', '),
    };
  });

  const unitMode = detectUnitModeFromProfiles(rules, syntheticProfiles, params.headers);

  return {
    syntheticProfiles,
    mappingConfig: {
      rules,
      unitMode,
      defaultLicenseClass: params.defaultLicenseClass ?? 'B',
      defaultBranchId: params.defaultBranchId ?? null,
      defaultDesiredLessonsPerWeek: params.defaultDesiredLessonsPerWeek ?? 2,
      defaultMaxBlockUnits: params.defaultMaxBlockUnits ?? 2,
      headerRowIndex: params.headerRowIndex ?? 0,
    },
  };
}

/**
 * Verifies with zero tolerance that no personal data from `dataRows` appears in the outgoing AI payload.
 */
export function assertNoRealPiiInPayload(
  payloadText: string,
  headers: string[],
  dataRows: string[][],
): void {
  const haystack = payloadText.toLowerCase();
  const safeHeaderTokens = new Set(
    headers.map((h) => sanitizeHeaderForAi(h).toLowerCase()).filter(Boolean),
  );

  for (const row of dataRows) {
    for (const rawCell of row) {
      const cell = rawCell.trim();
      if (!cell) continue;
      const lower = cell.toLowerCase();

      // Any email address must never leave the EU server
      if (lower.includes('@') && haystack.includes(lower)) {
        throw new Error('DSGVO-Schutzblockade: E-Mail-Adresse im KI-Mapping-Payload erkannt.');
      }

      // Phone digits >= 7
      const digits = cell.replace(/\D/g, '');
      if (digits.length >= 7 && haystack.replace(/[\s\-/().+]/g, '').includes(digits)) {
        throw new Error('DSGVO-Schutzblockade: Telefonnummer im KI-Mapping-Payload erkannt.');
      }

      // Skip license class tokens, numbers, or identical header labels
      if (normalizeLicenseClassToken(cell)) continue;
      if (/^-?\d+(?:[.,]\d+)?$/.test(cell)) continue;
      if (safeHeaderTokens.has(lower)) continue;

      // Multi-char free text / name / street / city >= 5 chars
      if (lower.length >= 5 && haystack.includes(lower)) {
        throw new Error(
          'DSGVO-Schutzblockade: Echter Zellenwert im KI-Mapping-Payload erkannt – KI-Übermittlung abgebrochen.',
        );
      }
    }
  }
}

const aiColumnSuggestionResponseSchema = z.object({
  unit_mode: z.enum(['units_45', 'minutes']).optional(),
  columns: z.array(
    z.object({
      column_index: z.number().int().min(0),
      target_field: z.enum(ALL_IMPORT_TARGET_FIELDS),
      confidence: z.number().min(0).max(1).optional(),
    }),
  ),
});

export async function suggestColumnMappingWithAi(params: {
  headers: string[];
  dataRows: string[][];
  defaultLicenseClass?: LicenseClass;
  defaultBranchId?: string | null;
  defaultDesiredLessonsPerWeek?: number;
  defaultMaxBlockUnits?: MaxBlockUnits | null;
  headerRowIndex?: number;
  schoolId?: string | null;
  userId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{
  mappingConfig: CsvMappingConfig;
  privacyPreview: CsvAiPrivacyPreviewDto;
  syntheticProfiles: CsvSyntheticColumnProfile[];
}> {
  const heuristic = inferColumnMappingHeuristically(params);
  const profiles = heuristic.syntheticProfiles;

  const systemPrompt = [
    'Du bist ein präziser Spalten-Zuordnungsassistent für deutsche Fahrschul-Schülerimporte (CSV/Excel).',
    'Du erhältst AUSSCHLIESSLICH anonymisierte Spaltenüberschriften und synthetische Typ-Muster (niemals echte Namen, E-Mails oder Adressen).',
    'Ordne jede column_index einem gültigen target_field zu und erkenne, ob Stundenwerte in units_45 oder minutes exportiert wurden.',
    'Gültige target_field Werte:',
    ALL_IMPORT_TARGET_FIELDS.join(', '),
    'Antworte ausschließlich mit validem JSON: {"unit_mode":"units_45|minutes","columns":[{"column_index":0,"target_field":"...","confidence":0.95}]}',
  ].join('\n');

  const userPayloadObj = {
    task: 'map_student_import_columns',
    column_count: profiles.length,
    columns: profiles.map((p) => ({
      column_index: p.columnIndex,
      header: p.sanitizedHeader,
      patterns: p.syntheticPatterns,
      non_empty_rows: p.nonEmptyCount,
      numeric_summary: p.numericSummary ?? undefined,
    })),
  };
  const userPrompt = JSON.stringify(userPayloadObj, null, 2);

  // Hard DSGVO leak prevention check before contacting any external service
  assertNoRealPiiInPayload(`${systemPrompt}\n${userPrompt}`, params.headers, params.dataRows);

  const runtime = await getAiRuntimeConfig();
  if (!runtime.apiKey) {
    return {
      mappingConfig: heuristic.mappingConfig,
      syntheticProfiles: profiles,
      privacyPreview: {
        model: 'local-heuristic',
        usedAi: false,
        fallbackReason:
          'Kein OpenRouter API-Key konfiguriert – lokale Regel-Erkennung aktiv.',
        systemPrompt,
        userPrompt,
        guaranteedNoPii: true,
      },
    };
  }

  const doFetch = params.fetchImpl ?? fetch;
  const temperature = normalizeOpenRouterTemperature(runtime.temperature);
  const reasoningEffort = normalizeOpenRouterReasoningEffort(runtime.reasoningEffort);
  const timeoutMs = Math.min(getOpenRouterTimeoutMs(reasoningEffort), 30_000);
  const startedAt = Date.now();

  try {
    const res = await doFetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${runtime.apiKey}`,
        'HTTP-Referer': 'https://instructorroutepilot.vs-net.uk',
        'X-Title': 'Fahrschulen RoutePilot CSV Import',
      },
      body: JSON.stringify(
        buildOpenRouterChatRequestBody({
          model: runtime.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: Math.min(temperature, 0.2),
          reasoningEffort,
          responseFormatJson: true,
          maxTokens: 1500,
          includeUsage: true,
        }),
      ),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`OpenRouter HTTP ${res.status}`);
    }

    const parsedJson = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        cost?: number;
        completion_tokens_details?: { reasoning_tokens?: number };
      };
    };
    const rawContent = parsedJson.choices?.[0]?.message?.content ?? '';
    const jsonMatch = /\{[\s\S]*\}/.exec(rawContent);
    if (!jsonMatch) {
      throw new Error('Keine gültige JSON-Antwort vom KI-Modell erhalten.');
    }

    const validated = aiColumnSuggestionResponseSchema.safeParse(JSON.parse(jsonMatch[0]));
    if (!validated.success) {
      throw new Error('Ungültige Spalten-Antwortstruktur.');
    }

    const aiByCol = new Map(validated.data.columns.map((c) => [c.column_index, c]));
    const multiAllowed = new Set<ImportTargetField>(['ignore', 'full_name', 'notes']);
    const usedSingle = new Set<ImportTargetField>();

    const mergedRules: CsvColumnMappingRule[] = heuristic.mappingConfig.rules.map((baseRule) => {
      const aiHit = aiByCol.get(baseRule.sourceColumnIndex);
      let target = aiHit?.target_field ?? baseRule.targetField;
      let confidence = aiHit?.confidence ?? baseRule.confidence ?? 0.7;

      // Trust high-confidence heuristic if AI left it 'ignore'
      if (target === 'ignore' && baseRule.targetField !== 'ignore' && (baseRule.confidence ?? 0) >= 0.88) {
        target = baseRule.targetField;
        confidence = baseRule.confidence ?? 0.88;
      }

      if (!multiAllowed.has(target) && usedSingle.has(target)) {
        target = 'ignore';
        confidence = 0.25;
      } else if (target !== 'ignore') {
        usedSingle.add(target);
      }

      return {
        ...baseRule,
        targetField: target,
        confidence: Math.round(confidence * 100) / 100,
      };
    });

    await recordAiUsageLog({
      schoolId: params.schoolId ?? null,
      instructorId: params.userId ?? null,
      triggeredByUserId: params.userId ?? null,
      feature: 'csv_import_mapping',
      model: runtime.model,
      studentCount: params.dataRows.length,
      lessonsProposed: 0,
      attempts: 1,
      promptTokens: parsedJson.usage?.prompt_tokens ?? null,
      completionTokens: parsedJson.usage?.completion_tokens ?? null,
      reasoningTokens:
        parsedJson.usage?.completion_tokens_details?.reasoning_tokens ?? null,
      costUsd:
        typeof parsedJson.usage?.cost === 'number' &&
        Number.isFinite(parsedJson.usage.cost)
          ? parsedJson.usage.cost
          : null,
      durationMs: Date.now() - startedAt,
      status: 'success',
    });

    return {
      syntheticProfiles: profiles,
      mappingConfig: {
        ...heuristic.mappingConfig,
        rules: mergedRules,
        unitMode: validated.data.unit_mode ?? heuristic.mappingConfig.unitMode,
      },
      privacyPreview: {
        model: runtime.model,
        usedAi: true,
        fallbackReason: null,
        systemPrompt,
        userPrompt,
        guaranteedNoPii: true,
      },
    };
  } catch (err) {
    const errMessage =
      err instanceof Error ? err.message : 'KI-Spaltenerkennung fehlgeschlagen';
    await recordAiUsageLog({
      schoolId: params.schoolId ?? null,
      instructorId: params.userId ?? null,
      triggeredByUserId: params.userId ?? null,
      feature: 'csv_import_mapping',
      model: runtime.model,
      studentCount: params.dataRows.length,
      lessonsProposed: 0,
      attempts: 1,
      durationMs: Date.now() - startedAt,
      status: 'fallback',
      errorMessage: errMessage,
    });
    return {
      mappingConfig: heuristic.mappingConfig,
      syntheticProfiles: profiles,
      privacyPreview: {
        model: `${runtime.model} (Fallback: Regelbasiert)`,
        usedAi: false,
        fallbackReason:
          err instanceof Error
            ? `KI-Spaltenerkennung fallback auf lokal (${err.message})`
            : 'KI-Spaltenerkennung nicht erreichbar – lokale Regel-Erkennung aktiv.',
        systemPrompt,
        userPrompt,
        guaranteedNoPii: true,
      },
    };
  }
}
