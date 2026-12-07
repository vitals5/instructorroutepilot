import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  CompetencyAreaConfigDto,
  CompetencyStatus,
  LicenseClass,
  SpecialRideTargets,
  StudentCompetencyCheckDto,
  StudentCompetencySummaryDto,
} from '../types.js';
import { getRequiredSpecialUnits } from './trainingRules.js';

export type QueryRunner = Pick<pg.Pool, 'query'>;

export const DEFAULT_COMPETENCY_AREAS: readonly CompetencyAreaConfigDto[] = [
  {
    key: 'vehicle_control',
    label: 'Fahrzeugbeherrschung & Anfahren / Schalten',
    description: 'inkl. Technik-Kontrolle / Abfahrtskontrolle, Kuppeln, Lenken & Blickführung',
  },
  {
    key: 'basic_maneuvers',
    label: 'Grundfahraufgaben',
    description: 'Einparken längs/quer, Rückwärtsfahren, Umkehren, Gefahrbremsung',
  },
  {
    key: 'city_right_of_way',
    label: 'Innerorts & Vorfahrt / Rechts-vor-Links / Kreisverkehr',
    description: 'Beobachtung, Abbiegen, Verkehrszeichen, Fußgänger & Radfahrer',
  },
  {
    key: 'overland',
    label: 'Überlandfahrt & angepasste Geschwindigkeit / Kurventechnik',
    description: 'Blickführung, Sicherheitsabstand außerorts & sicheres Überholen',
  },
  {
    key: 'highway',
    label: 'Autobahn & Kraftfahrstraße',
    description: 'Einfädeln, Überholen, Spurwechsel & Richtgeschwindigkeit',
  },
  {
    key: 'exam_simulation',
    label: 'Prüfungssimulation / Selbstständiges Fahren nach Wegweisern',
    description: 'Prüfungsstrecken, Navigationsfahren & ruhige Routine',
  },
] as const;

const SAFE_KEY_RE = /^[a-z0-9_]{2,48}$/;

export function sanitizeCompetencyKey(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned;
}

export function normalizeCompetencyAreasConfig(raw: unknown): CompetencyAreaConfigDto[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_COMPETENCY_AREAS.map((a) => ({ ...a }));
  }

  const seenKeys = new Set<string>();
  const normalized: CompetencyAreaConfigDto[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawKey = typeof rec.key === 'string' ? rec.key.trim().toLowerCase() : '';
    const key = SAFE_KEY_RE.test(rawKey)
      ? rawKey
      : sanitizeCompetencyKey(typeof rec.label === 'string' ? rec.label : '');
    const label = typeof rec.label === 'string' ? rec.label.trim().slice(0, 120) : '';
    const description =
      typeof rec.description === 'string' && rec.description.trim()
        ? rec.description.trim().slice(0, 220)
        : undefined;
    if (!key || !SAFE_KEY_RE.test(key) || !label || seenKeys.has(key)) continue;
    seenKeys.add(key);
    normalized.push({ key, label, ...(description ? { description } : {}) });
    if (normalized.length >= 12) break;
  }

  if (normalized.length === 0) {
    return DEFAULT_COMPETENCY_AREAS.map((a) => ({ ...a }));
  }
  return normalized;
}

export async function loadSchoolCompetencyAreas(
  schoolId: string,
  db: QueryRunner = getPool(),
): Promise<CompetencyAreaConfigDto[]> {
  try {
    const res = await db.query<{ competency_areas_config?: unknown }>(
      'SELECT competency_areas_config FROM driving_schools WHERE id = $1 LIMIT 1',
      [schoolId],
    );
    return normalizeCompetencyAreasConfig(res.rows[0]?.competency_areas_config);
  } catch {
    return DEFAULT_COMPETENCY_AREAS.map((a) => ({ ...a }));
  }
}

function mapCompetencyRow(r: {
  id?: string;
  school_id: string;
  student_id: string;
  competency_key: string;
  status: CompetencyStatus;
  updated_by_instructor_id?: string | null;
  updated_at?: Date | string | null;
}): StudentCompetencyCheckDto {
  return {
    ...(r.id ? { id: r.id } : {}),
    schoolId: r.school_id,
    studentId: r.student_id,
    competencyKey: r.competency_key,
    status: r.status === 'green' || r.status === 'yellow' ? r.status : 'red',
    updatedByInstructorId: r.updated_by_instructor_id ?? null,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
  };
}

export async function loadStudentCompetencyChecksByStudentIds(
  studentIds: string[],
  db: QueryRunner = getPool(),
): Promise<Map<string, StudentCompetencyCheckDto[]>> {
  const map = new Map<string, StudentCompetencyCheckDto[]>();
  if (studentIds.length === 0) return map;

  try {
    const res = await db.query<{
      id: string;
      school_id: string;
      student_id: string;
      competency_key: string;
      status: CompetencyStatus;
      updated_by_instructor_id: string | null;
      updated_at: Date | string;
    }>(
      `SELECT id, school_id, student_id, competency_key, status,
              updated_by_instructor_id, updated_at
         FROM student_competency_checks
        WHERE student_id = ANY($1::uuid[])`,
      [studentIds],
    );
    for (const row of res.rows) {
      const list = map.get(row.student_id) ?? [];
      list.push(mapCompetencyRow(row));
      map.set(row.student_id, list);
    }
  } catch {
    // Guarded fallback when pre-033 schemas or mock DBs omit student_competency_checks
  }
  return map;
}

export async function loadStudentCompetencyChecks(
  studentId: string,
  db: QueryRunner = getPool(),
): Promise<StudentCompetencyCheckDto[]> {
  const map = await loadStudentCompetencyChecksByStudentIds([studentId], db);
  return map.get(studentId) ?? [];
}

export async function upsertStudentCompetencyChecks(params: {
  schoolId: string;
  studentId: string;
  instructorId: string | null;
  updates: Array<{ competencyKey: string; status: CompetencyStatus }>;
  allowedKeys?: Set<string>;
  db?: QueryRunner;
}): Promise<StudentCompetencyCheckDto[]> {
  const db = params.db ?? getPool();
  const validUpdates = params.updates.filter((u) => {
    const k = u.competencyKey.trim().toLowerCase();
    if (!SAFE_KEY_RE.test(k)) return false;
    if (params.allowedKeys && params.allowedKeys.size > 0 && !params.allowedKeys.has(k)) {
      return false;
    }
    return u.status === 'red' || u.status === 'yellow' || u.status === 'green';
  });

  for (const upd of validUpdates) {
    const key = upd.competencyKey.trim().toLowerCase();
    await db.query(
      `INSERT INTO student_competency_checks (
         school_id, student_id, competency_key, status, updated_by_instructor_id, updated_at
       ) VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (student_id, competency_key)
       DO UPDATE SET
         status = EXCLUDED.status,
         updated_by_instructor_id = EXCLUDED.updated_by_instructor_id,
         updated_at = NOW()`,
      [params.schoolId, params.studentId, key, upd.status, params.instructorId],
    );
  }

  return loadStudentCompetencyChecks(params.studentId, db);
}

export interface EvaluateCompetencySummaryInput {
  licenseClass: LicenseClass;
  completedOverlandUnits?: number;
  completedHighwayUnits?: number;
  completedNightUnits?: number;
  completedSpecialUnits?: number;
  requiredSpecialUnits?: SpecialRideTargets;
  examReadinessApproved?: boolean;
  b197ManualUnitsCompleted?: number;
  b197ManualUnitsTarget?: number;
  competencyChecks?: StudentCompetencyCheckDto[];
}

export function evaluateStudentCompetencySummary(
  student: EvaluateCompetencySummaryInput,
  areas: readonly CompetencyAreaConfigDto[] = DEFAULT_COMPETENCY_AREAS,
  checksOverride?: StudentCompetencyCheckDto[],
): StudentCompetencySummaryDto {
  const effectiveAreas = areas.length > 0 ? areas : DEFAULT_COMPETENCY_AREAS;
  const checks = checksOverride ?? student.competencyChecks ?? [];
  const statusByKey = new Map<string, CompetencyStatus>();
  for (const c of checks) {
    statusByKey.set(c.competencyKey, c.status);
  }

  let greenCount = 0;
  let yellowCount = 0;
  let redCount = 0;
  const openAreas: string[] = [];

  for (const area of effectiveAreas) {
    const st = statusByKey.get(area.key) ?? 'red';
    if (st === 'green') {
      greenCount += 1;
    } else if (st === 'yellow') {
      yellowCount += 1;
      openAreas.push(area.label);
    } else {
      redCount += 1;
      openAreas.push(area.label);
    }
  }

  const totalCount = effectiveAreas.length;
  const allCompetenciesGreen = totalCount > 0 && greenCount === totalCount;

  const req = student.requiredSpecialUnits ?? getRequiredSpecialUnits(student.licenseClass);
  const overlandDone = Number(student.completedOverlandUnits ?? 0);
  const highwayDone = Number(student.completedHighwayUnits ?? 0);
  const nightDone = Number(student.completedNightUnits ?? 0);
  const specialClassDone = Number(student.completedSpecialUnits ?? 0);

  const missingRequirements: string[] = [];
  if (overlandDone < req.overland) {
    missingRequirements.push(`Überlandfahrten (${overlandDone}/${req.overland})`);
  }
  if (highwayDone < req.highway) {
    missingRequirements.push(`Autobahnfahrten (${highwayDone}/${req.highway})`);
  }
  if (nightDone < req.night) {
    missingRequirements.push(`Nachtfahrten (${nightDone}/${req.night})`);
  }
  if (specialClassDone < req.specialClass) {
    missingRequirements.push(`Klassen-Sonderfahrten (${specialClassDone}/${req.specialClass})`);
  }

  const specialRidesComplete =
    overlandDone >= req.overland &&
    highwayDone >= req.highway &&
    nightDone >= req.night &&
    specialClassDone >= req.specialClass;

  const b197Target = Math.max(1, Number(student.b197ManualUnitsTarget ?? 10));
  const b197Done = Number(student.b197ManualUnitsCompleted ?? 0);
  const b197ManualComplete = student.licenseClass !== 'B197' || b197Done >= b197Target;
  if (!b197ManualComplete) {
    missingRequirements.push(`B197-Schaltanteil (${b197Done}/${b197Target} Std.)`);
  }

  if (!allCompetenciesGreen) {
    missingRequirements.push(
      `Kompetenz-Check (${greenCount}/${totalCount} auf Grün${
        openAreas.length > 0 ? `: ${openAreas.slice(0, 2).join(', ')}${openAreas.length > 2 ? '…' : ''}` : ''
      })`,
    );
  }

  const suggestExamReadinessApproval =
    !Boolean(student.examReadinessApproved) &&
    allCompetenciesGreen &&
    specialRidesComplete &&
    b197ManualComplete;

  return {
    greenCount,
    yellowCount,
    redCount,
    totalCount,
    allCompetenciesGreen,
    specialRidesComplete,
    b197ManualComplete,
    suggestExamReadinessApproval,
    missingRequirements,
  };
}
