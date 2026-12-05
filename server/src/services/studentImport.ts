import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { getPool, withTransaction } from '../db.js';
import type {
  BranchDto,
  CsvColumnMappingRule,
  CsvDuplicateStrategy,
  CsvImportArchiveCandidateDto,
  CsvImportArchiveDecisionDto,
  CsvImportBatchSummaryDto,
  CsvImportExecuteResultDto,
  CsvImportMode,
  CsvImportNormalizedStudentPreview,
  CsvImportPreviewResponseDto,
  CsvImportPreviewRowDto,
  CsvMappingConfig,
  CsvMappingTemplateDto,
  CsvUnitMode,
  LicenseClass,
  MaxBlockUnits,
  SchoolInstructorSummaryDto,
  TrainingStatus,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import { isValidIsoDate, todayBerlinIso } from './dateUtils.js';
import { parseSingleLineAddress } from './distance.js';
import { escapeCsvExportCellSafe, sanitizeImportCellText } from './spreadsheetParser.js';
import { issueAndMaybeSendStudentInvite } from './studentInvites.js';
import { ALL_LICENSE_CLASSES, isStudentArchivedOrPassed } from './trainingRules.js';
import { resolveRequiredVehicle } from './vehicles.js';
import {
  loadInstructorBranches,
  loadInstructorFavoriteIds,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadSchoolInstructors,
} from './workspace.js';

export class StudentImportError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

interface ExistingSchoolStudentRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  home_street: string | null;
  home_postal_code: string | null;
  home_city: string | null;
  default_branch_id: string | null;
  max_block_units: number | null;
  notes: string | null;
  license_class?: LicenseClass | null;
  student_status?: 'active' | 'completed' | null;
  training_status?: TrainingStatus | null;
  is_active?: boolean | null;
  practical_exam_status?: string | null;
  practical_exam_date?: Date | string | null;
  created_via_quick_add?: boolean | null;
}

function normalizeCmp(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ');
}

export function normalizeImportedFullName(params: {
  fullNameParts: string[];
  firstNameParts: string[];
  lastNameParts: string[];
}): string {
  const firstClean = params.firstNameParts.map((s) => s.trim()).filter(Boolean).join(' ');
  const lastClean = params.lastNameParts.map((s) => s.trim()).filter(Boolean).join(' ');

  if (firstClean || lastClean) {
    return `${firstClean} ${lastClean}`.replace(/\s+/g, ' ').trim();
  }

  const joined = params.fullNameParts.map((s) => s.trim()).filter(Boolean).join(' ');
  if (!joined) return '';

  // Support "Mustermann, Max" -> "Max Mustermann"
  if (joined.includes(',')) {
    const commaParts = joined
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (commaParts.length === 2) {
      return `${commaParts[1]} ${commaParts[0]}`.replace(/\s+/g, ' ').trim();
    }
  }

  return joined.replace(/\s+/g, ' ').trim();
}

export function normalizeImportedLicenseClass(
  raw: string,
  fallback: LicenseClass,
): { value: LicenseClass; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: fallback };

  const cleaned = trimmed
    .toUpperCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^(KLASSE|KL\.?|FS|FÜHRERSCHEIN|FUEHRERSCHEIN)\s*:?\s*/u, '')
    .replace(/[\s\-_/]+/g, '');

  if ((ALL_LICENSE_CLASSES as readonly string[]).includes(cleaned)) {
    return { value: cleaned as LicenseClass };
  }
  return {
    value: fallback,
    error: `Unbekannte Führerscheinklasse „${trimmed}“`,
  };
}

export function parseImportedHourUnits(
  raw: string,
  unitMode: CsvUnitMode,
  fieldLabel: string,
): { units: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { units: 0 };

  const match = /^([+-]?\d+(?:[.,]\d+)?)\s*(min\.?|minuten|std\.?|stunde|stunden|ue|eh)?$/iu.exec(
    trimmed,
  );
  if (!match) {
    return { units: 0, error: `Ungültiger Stundenwert für ${fieldLabel}: „${trimmed}“` };
  }

  const num = Number.parseFloat(match[1].replace(',', '.'));
  if (!Number.isFinite(num)) {
    return { units: 0, error: `Ungültiger Zahlenwert für ${fieldLabel}: „${trimmed}“` };
  }
  if (num < 0) {
    return { units: 0, error: `Negativer Wert für ${fieldLabel} (${trimmed}) nicht erlaubt` };
  }

  const suffix = (match[2] ?? '').toLowerCase();
  const isMinutes = suffix.startsWith('min') || (!suffix.startsWith('std') && !suffix.startsWith('ue') && !suffix.startsWith('eh') && unitMode === 'minutes');
  const units = isMinutes ? Math.round(num / 45) : Math.round(num);

  if (units > 500) {
    return { units: 500, error: `Unrealistisch hoher Stundenwert für ${fieldLabel} (${units} EH)` };
  }

  return { units };
}

function parseDesiredLessons(raw: string, fallback: number): { value: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: fallback };
  const num = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(num) || !/^-?\d+$/.test(trimmed) || num < 0 || num > 20) {
    return { value: fallback, error: `Ungültige Wunsch-Stunden/Woche (0–20): „${trimmed}“` };
  }
  return { value: num };
}

function parseMaxBlockUnits(
  raw: string,
  fallback: MaxBlockUnits | null,
): { value: MaxBlockUnits | null; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: fallback };
  const cleaned = trimmed.replace(/\s*(std\.?|stunde|stunden|eh|ue)$/iu, '').trim();
  const num = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(num) || !/^\d+$/.test(cleaned) || num < 1 || num > 4) {
    return { value: fallback, error: `Max. Blockgröße muss 1–4 Std. sein („${trimmed}“)` };
  }
  return { value: num as MaxBlockUnits };
}

function normalizePhoneDigits(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0049')) return `0${digits.slice(4)}`;
  if (digits.startsWith('49') && digits.length >= 10) return `0${digits.slice(2)}`;
  return digits;
}

function deriveExistingTrainingStatus(stu: ExistingSchoolStudentRow): TrainingStatus {
  if (
    stu.training_status === 'active' ||
    stu.training_status === 'paused' ||
    stu.training_status === 'passed' ||
    stu.training_status === 'archived'
  ) {
    return stu.training_status;
  }
  if (stu.practical_exam_status === 'passed') return 'passed';
  if (stu.student_status === 'completed' || stu.is_active === false) return 'archived';
  return 'active';
}

export function parseImportedTrainingStatus(raw: string): {
  status: TrainingStatus | null;
  warning?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { status: null };
  const norm = trimmed
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ');

  if (/^(aktiv|active|laeuft|laufend|in ausbildung|angemeldet)$/.test(norm)) {
    return { status: 'active' };
  }
  if (/^(pausiert|pause|paused|ruhend|unterbrochen)$/.test(norm)) {
    return { status: 'paused' };
  }
  if (/^(bestanden|passed|abgeschlossen|fertig|pruefung bestanden)$/.test(norm)) {
    return { status: 'passed' };
  }
  if (
    /^(archiviert|archived|abgemeldet|inaktiv|inactive|ausgeschieden|geloescht|abgebrochen|beendet)$/.test(
      norm,
    )
  ) {
    return { status: 'archived' };
  }
  return {
    status: null,
    warning: `Unbekannter Ausbildungsstatus „${trimmed}“ – bisheriger Status bleibt unverändert`,
  };
}

export function parseImportedPracticalExamDate(raw: string): {
  isoDate: string | null;
  warning?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { isoDate: null };
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    if (isValidIsoDate(candidate)) return { isoDate: candidate };
  }
  const deMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (deMatch) {
    const candidate = `${deMatch[3]}-${deMatch[2].padStart(2, '0')}-${deMatch[1].padStart(2, '0')}`;
    if (isValidIsoDate(candidate)) return { isoDate: candidate };
  }
  return {
    isoDate: null,
    warning: `Ungültiges Prüfungsdatum „${trimmed}“ (erwartet TT.MM.JJJJ oder JJJJ-MM-TT)`,
  };
}

interface EvaluatedImportRow {
  rowNumber: number;
  rawCells: string[];
  status: 'ready' | 'duplicate' | 'error';
  duplicateReason: string | null;
  existingStudent: ExistingSchoolStudentRow | null;
  matchedViaQuickAdd: boolean;
  csvAction: 'create' | 'update' | 'archive_from_csv' | 'skip';
  errors: string[];
  warnings: string[];
  normalized: CsvImportNormalizedStudentPreview | null;
}

function resolveAddressFromParts(params: {
  street: string;
  postalCode: string;
  city: string;
  postalCity: string;
  fullAddress: string;
}): { street: string; postalCode: string; city: string; error?: string } {
  let street = params.street.trim();
  let postalCode = params.postalCode.trim();
  let city = params.city.trim();

  if (params.postalCity.trim()) {
    const parsedPc = parseSingleLineAddress(params.postalCity.trim());
    if (!postalCode && parsedPc.postalCode) postalCode = parsedPc.postalCode;
    if (!city && parsedPc.city) city = parsedPc.city;
    if (!city && !parsedPc.postalCode && parsedPc.street) city = parsedPc.street;
  }

  if (params.fullAddress.trim() && (!street || !postalCode || !city)) {
    const parsedFull = parseSingleLineAddress(params.fullAddress.trim());
    if (!street && parsedFull.street) street = parsedFull.street;
    if (!postalCode && parsedFull.postalCode) postalCode = parsedFull.postalCode;
    if (!city && parsedFull.city) city = parsedFull.city;
  }

  if (postalCode && !/^\d{4,10}$/.test(postalCode.replace(/\s+/g, ''))) {
    return {
      street,
      postalCode,
      city,
      error: `Ungültige PLZ „${postalCode}“`,
    };
  }

  return { street, postalCode, city };
}

async function evaluateImportRows(params: {
  schoolId: string;
  targetInstructorId: string;
  headers: string[];
  dataRows: string[][];
  mappingConfig: CsvMappingConfig;
}): Promise<{
  evaluated: EvaluatedImportRow[];
  existingStudents: ExistingSchoolStudentRow[];
  mappedTargets: Set<string>;
  branches: BranchDto[];
  vehicles: VehicleDto[];
  workRules: WorkRulesDto;
  schoolInstructors: SchoolInstructorSummaryDto[];
}> {
  const pool = getPool();
  const [branches, vehicles, workRules, schoolInstructors, existingStudentsRes] =
    await Promise.all([
      loadInstructorBranches(params.schoolId),
      loadInstructorVehicles(params.schoolId),
      loadInstructorWorkRules(params.targetInstructorId),
      loadSchoolInstructors(params.schoolId),
      pool.query<ExistingSchoolStudentRow>(
        `SELECT id, full_name, email, phone, home_street, home_postal_code, home_city,
                default_branch_id, max_block_units, notes,
                license_class, student_status, is_active,
                training_status, practical_exam_status, practical_exam_date,
                created_via_quick_add
           FROM users
          WHERE (school_id = $1 OR instructor_id = $1)
            AND role = 'student'`,
        [params.schoolId],
      ),
    ]);

  const existingStudents = existingStudentsRes.rows;
  const rulesByCol = new Map<number, CsvColumnMappingRule>();
  const mappedTargets = new Set<string>();
  for (const r of params.mappingConfig.rules) {
    rulesByCol.set(r.sourceColumnIndex, r);
    if (r.targetField !== 'ignore') {
      mappedTargets.add(r.targetField);
    }
  }

  const existingByEmail = new Map<string, ExistingSchoolStudentRow>();
  for (const stu of existingStudents) {
    const em = stu.email?.trim().toLowerCase();
    if (em) existingByEmail.set(em, stu);
  }

  // First pass: extract candidate emails across file to batch-check global users table conflicts
  const candidateEmails = new Set<string>();
  const intermediate = params.dataRows.map((rawCells, rowIdx) => {
    const rowNumber = rowIdx + 1 + (params.mappingConfig.headerRowIndex ?? 0) + 1;
    const buckets: Record<string, string[]> = {};
    for (let c = 0; c < rawCells.length; c += 1) {
      const rule = rulesByCol.get(c);
      if (!rule || rule.targetField === 'ignore') continue;
      const val = sanitizeImportCellText(rawCells[c] ?? '');
      if (!val) continue;
      if (!buckets[rule.targetField]) buckets[rule.targetField] = [];
      buckets[rule.targetField].push(val);
    }
    const emailRaw = (buckets.email?.[0] ?? '').trim().toLowerCase();
    if (emailRaw && emailRaw.includes('@')) candidateEmails.add(emailRaw);
    return { rowNumber, rawCells, buckets };
  });

  const globalEmailOwners = new Map<string, { id: string; schoolId: string | null; role: string }>();
  if (candidateEmails.size > 0) {
    const emailRes = await pool.query<{
      id: string;
      email: string;
      school_id: string | null;
      role: string;
    }>(
      'SELECT id, LOWER(email) AS email, school_id, role FROM users WHERE LOWER(email) = ANY($1::text[])',
      [Array.from(candidateEmails)],
    );
    for (const r of emailRes.rows) {
      globalEmailOwners.set(r.email.toLowerCase(), {
        id: r.id,
        schoolId: r.school_id,
        role: r.role,
      });
    }
  }

  const defaultBranch =
    (params.mappingConfig.defaultBranchId
      ? branches.find((b) => b.id === params.mappingConfig.defaultBranchId)
      : undefined) ??
    branches.find((b) => b.isDefaultStart && b.isActive) ??
    branches.find((b) => b.isActive) ??
    null;

  const defaultInstructor =
    schoolInstructors.find((i) => i.id === params.targetInstructorId) ??
    schoolInstructors[0] ??
    null;

  const seenEmailsInFile = new Set<string>();
  const evaluated: EvaluatedImportRow[] = [];

  for (const item of intermediate) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const b = item.buckets;

    const fullName = normalizeImportedFullName({
      fullNameParts: b.full_name ?? [],
      firstNameParts: b.first_name ?? [],
      lastNameParts: b.last_name ?? [],
    });
    if (!fullName || fullName.length < 2) {
      errors.push('Name fehlt (Vorname/Nachname oder vollständiger Name erforderlich)');
    } else if (fullName.length > 140) {
      errors.push('Name ist länger als 140 Zeichen');
    }

    const emailRaw = (b.email?.[0] ?? '').trim().toLowerCase();
    let email: string | null = null;
    if (emailRaw) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailRaw) || emailRaw.length > 180) {
        errors.push(`Ungültige E-Mail-Adresse „${emailRaw}“`);
      } else {
        email = emailRaw;
        if (seenEmailsInFile.has(email)) {
          errors.push(`Doppelte E-Mail-Adresse in der Import-Datei („${email}“)`);
        } else {
          seenEmailsInFile.add(email);
        }
      }
    }

    const phone = (b.phone?.[0] ?? '').trim().slice(0, 40) || null;
    const addrRes = resolveAddressFromParts({
      street: (b.street ?? []).join(' '),
      postalCode: b.postal_code?.[0] ?? '',
      city: (b.city ?? []).join(' '),
      postalCity: b.postal_city?.[0] ?? '',
      fullAddress: (b.full_address ?? []).join(', '),
    });
    if (addrRes.error) errors.push(addrRes.error);

    const clsRes = normalizeImportedLicenseClass(
      b.license_class?.[0] ?? '',
      params.mappingConfig.defaultLicenseClass ?? 'B',
    );
    if (clsRes.error) errors.push(clsRes.error);

    const regRes = parseImportedHourUnits(
      b.completed_regular_units?.[0] ?? '',
      params.mappingConfig.unitMode,
      'Übungsstunden',
    );
    const ovlRes = parseImportedHourUnits(
      b.completed_overland_units?.[0] ?? '',
      params.mappingConfig.unitMode,
      'Überlandfahrten',
    );
    const hwyRes = parseImportedHourUnits(
      b.completed_highway_units?.[0] ?? '',
      params.mappingConfig.unitMode,
      'Autobahnfahrten',
    );
    const ngtRes = parseImportedHourUnits(
      b.completed_night_units?.[0] ?? '',
      params.mappingConfig.unitMode,
      'Nachtfahrten',
    );
    const spcRes = parseImportedHourUnits(
      b.completed_special_units?.[0] ?? '',
      params.mappingConfig.unitMode,
      'Klassen-Sonderfahrten',
    );
    for (const r of [regRes, ovlRes, hwyRes, ngtRes, spcRes]) {
      if (r.error) errors.push(r.error);
    }

    const weeklyRes = parseDesiredLessons(
      b.desired_lessons_per_week?.[0] ?? '',
      params.mappingConfig.defaultDesiredLessonsPerWeek ?? 2,
    );
    if (weeklyRes.error) errors.push(weeklyRes.error);

    const blockRes = parseMaxBlockUnits(
      b.max_block_units?.[0] ?? '',
      params.mappingConfig.defaultMaxBlockUnits ?? 2,
    );
    if (blockRes.error) errors.push(blockRes.error);

    // Branch lookup
    const rawBranch = (b.branch_name?.[0] ?? '').trim();
    let matchedBranch = defaultBranch;
    if (rawBranch) {
      const cmp = normalizeCmp(rawBranch);
      const hit = branches.find(
        (br) => br.id === rawBranch || normalizeCmp(br.name) === cmp,
      );
      if (hit) {
        matchedBranch = hit;
      } else {
        warnings.push(`Filiale „${rawBranch}“ nicht gefunden – Standard-Filiale verwendet`);
      }
    }

    // Instructor lookup
    const rawInst = (b.primary_instructor?.[0] ?? '').trim();
    let matchedInstructor = defaultInstructor;
    if (rawInst) {
      const cmp = normalizeCmp(rawInst);
      const hit = schoolInstructors.find(
        (inst) =>
          inst.id === rawInst ||
          normalizeCmp(inst.email) === cmp ||
          normalizeCmp(inst.fullName) === cmp,
      );
      if (hit) {
        matchedInstructor = hit;
      } else {
        warnings.push(
          `Fahrlehrer „${rawInst}“ nicht in Fahrschule gefunden – Standard-Fahrlehrer verwendet`,
        );
      }
    }

    const notesRaw = (b.notes ?? []).join(' · ').trim();
    const notes = notesRaw ? notesRaw.slice(0, 1200) : null;

    const rawTrainingStatus = (b.training_status?.[0] ?? '').trim() || null;
    const statusParse = parseImportedTrainingStatus(rawTrainingStatus ?? '');
    if (statusParse.warning) warnings.push(statusParse.warning);

    const examDateParse = parseImportedPracticalExamDate(b.practical_exam_date?.[0] ?? '');
    if (examDateParse.warning) warnings.push(examDateParse.warning);

    // Duplicate & cross-school email checks
    let existingStudent: ExistingSchoolStudentRow | null = null;
    let duplicateReason: string | null = null;

    if (email) {
      const existingSameSchool = existingByEmail.get(email);
      const globalOwner = globalEmailOwners.get(email);
      if (existingSameSchool) {
        existingStudent = existingSameSchool;
        duplicateReason = `Gleiche E-Mail-Adresse (${email})`;
      } else if (globalOwner) {
        errors.push(
          `E-Mail „${email}“ gehört bereits zu einem bestehenden Konto außerhalb dieser Schülerliste`,
        );
      }
    }

    const phoneDigits = normalizePhoneDigits(phone);
    if (!existingStudent && fullName && phoneDigits.length >= 6) {
      const cmpName = normalizeCmp(fullName);
      const phoneMatch = existingStudents.find(
        (stu) =>
          normalizeCmp(stu.full_name) === cmpName &&
          normalizePhoneDigits(stu.phone) === phoneDigits,
      );
      if (phoneMatch) {
        existingStudent = phoneMatch;
        duplicateReason = phoneMatch.created_via_quick_add
          ? `Schnell-Schüler per Name & Telefon verknüpft (${phoneMatch.full_name})`
          : `Gleicher Name & Telefonnummer (${phoneMatch.full_name})`;
      }
    }

    if (!existingStudent && fullName) {
      const cmpName = normalizeCmp(fullName);
      const cmpPlz = addrRes.postalCode.trim();
      const cmpStreet = normalizeCmp(addrRes.street);
      const match = existingStudents.find((stu) => {
        if (normalizeCmp(stu.full_name) !== cmpName) return false;
        const stuPlz = (stu.home_postal_code ?? '').trim();
        const stuStreet = normalizeCmp(stu.home_street);
        if (cmpPlz && stuPlz && cmpPlz === stuPlz) return true;
        if (cmpStreet && stuStreet && cmpStreet === stuStreet) return true;
        if (!cmpPlz && !cmpStreet && !stuPlz && !stuStreet) return true;
        return false;
      });
      if (match) {
        existingStudent = match;
        duplicateReason = match.created_via_quick_add
          ? `Schnell-Schüler verknüpft (${match.full_name})`
          : addrRes.postalCode
            ? `Gleicher Name & Adresse/PLZ (${match.full_name}, ${addrRes.postalCode})`
            : `Gleicher Schülername (${match.full_name})`;
      }
    }

    if (!existingStudent && fullName) {
      const cmpName = normalizeCmp(fullName);
      const quickMatches = existingStudents.filter(
        (stu) => Boolean(stu.created_via_quick_add) && normalizeCmp(stu.full_name) === cmpName,
      );
      if (quickMatches.length === 1) {
        existingStudent = quickMatches[0];
        duplicateReason = `Schnell-Schüler per Name verknüpft (${quickMatches[0].full_name})`;
      }
    }

    const matchedViaQuickAdd = Boolean(existingStudent?.created_via_quick_add);

    const resolvedVehicle = resolveRequiredVehicle({
      student: {
        licenseClass: clsRes.value,
        completedLessonsCount: regRes.units,
        completedRegularUnits: regRes.units,
        b197SwitchAtLesson: null,
        vehicleOverrideId: null,
        secondaryVehicleOverrideId: null,
        transmissionOverride: null,
      },
      vehicles,
      rules: workRules,
      targetInstructorId: matchedInstructor?.id ?? params.targetInstructorId,
    });

    const b197ManualActive =
      clsRes.value === 'B197' && regRes.units + 1 >= workRules.b197ManualFromLesson;

    const status: EvaluatedImportRow['status'] =
      errors.length > 0 ? 'error' : existingStudent ? 'duplicate' : 'ready';
    const csvAction: EvaluatedImportRow['csvAction'] =
      status === 'error'
        ? 'skip'
        : !existingStudent
          ? 'create'
          : statusParse.status === 'passed' || statusParse.status === 'archived'
            ? 'archive_from_csv'
            : 'update';

    evaluated.push({
      rowNumber: item.rowNumber,
      rawCells: item.rawCells,
      status,
      duplicateReason,
      existingStudent,
      matchedViaQuickAdd,
      csvAction,
      errors,
      warnings,
      normalized: {
        fullName,
        email,
        phone,
        homeStreet: addrRes.street,
        homePostalCode: addrRes.postalCode,
        homeCity: addrRes.city,
        licenseClass: clsRes.value,
        defaultBranchId: matchedBranch?.id ?? null,
        defaultBranchName: matchedBranch?.name ?? null,
        primaryInstructorId: matchedInstructor?.id ?? params.targetInstructorId,
        primaryInstructorName: matchedInstructor?.fullName ?? null,
        completedRegularUnits: regRes.units,
        completedOverlandUnits: ovlRes.units,
        completedHighwayUnits: hwyRes.units,
        completedNightUnits: ngtRes.units,
        completedSpecialUnits: spcRes.units,
        desiredLessonsPerWeek: weeklyRes.value,
        maxBlockUnits: blockRes.value,
        notes,
        trainingStatus: statusParse.status,
        rawTrainingStatus,
        practicalExamDate: examDateParse.isoDate,
        b197ManualActive,
        resolvedNextVehicleLabel: resolvedVehicle.secondaryVehicleCode
          ? `${resolvedVehicle.vehicleCode} + ${resolvedVehicle.secondaryVehicleCode}`
          : resolvedVehicle.vehicleCode,
      },
    });
  }

  return {
    evaluated,
    existingStudents,
    mappedTargets,
    branches,
    vehicles,
    workRules,
    schoolInstructors,
  };
}

export async function previewStudentImport(params: {
  schoolId: string;
  targetInstructorId: string;
  headers: string[];
  dataRows: string[][];
  mappingConfig: CsvMappingConfig;
  importMode?: CsvImportMode;
  suggestArchiveMissing?: boolean;
}): Promise<CsvImportPreviewResponseDto> {
  const { evaluated, existingStudents } = await evaluateImportRows(params);
  const importMode: CsvImportMode = params.importMode ?? 'partial_add';
  const suggestArchiveMissing =
    params.suggestArchiveMissing ?? (importMode === 'full_sync');

  let readyCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;
  let quickAddMatchedCount = 0;
  const matchedExistingIds = new Set<string>();
  const archiveMap = new Map<string, CsvImportArchiveCandidateDto>();

  const rows: CsvImportPreviewRowDto[] = evaluated.map((ev) => {
    if (ev.status === 'ready') readyCount += 1;
    else if (ev.status === 'duplicate') duplicateCount += 1;
    else errorCount += 1;

    if (ev.status !== 'error' && ev.existingStudent) {
      matchedExistingIds.add(ev.existingStudent.id);
      if (ev.matchedViaQuickAdd) quickAddMatchedCount += 1;

      const csvSt = ev.normalized?.trainingStatus;
      if (csvSt === 'passed' || csvSt === 'archived') {
        const curStatus = deriveExistingTrainingStatus(ev.existingStudent);
        if (
          !isStudentArchivedOrPassed({
            isActive: ev.existingStudent.is_active ?? true,
            studentStatus: ev.existingStudent.student_status ?? 'active',
            trainingStatus: curStatus,
            practicalExamStatus:
              (ev.existingStudent.practical_exam_status as
                | 'none'
                | 'scheduled'
                | 'passed'
                | 'failed'
                | undefined) ?? 'none',
          })
        ) {
          archiveMap.set(ev.existingStudent.id, {
            studentId: ev.existingStudent.id,
            fullName: ev.existingStudent.full_name,
            email: ev.existingStudent.email,
            licenseClass: ev.existingStudent.license_class ?? 'B',
            currentTrainingStatus: curStatus,
            suggestedTrainingStatus: csvSt,
            reason: 'csv_status',
            reasonLabel:
              csvSt === 'passed'
                ? 'CSV-Status: Prüfung bestanden'
                : 'CSV-Status: Abgemeldet / Archiviert',
            rawCsvStatus: ev.normalized?.rawTrainingStatus ?? null,
            createdViaQuickAdd: Boolean(ev.existingStudent.created_via_quick_add),
            futureRidesCount: 0,
            futureRideDates: [],
            futureRideIds: [],
            defaultSelected: true,
          });
        }
      }
    }

    return {
      rowNumber: ev.rowNumber,
      status: ev.status,
      duplicateReason: ev.duplicateReason,
      existingStudentId: ev.existingStudent?.id ?? null,
      existingStudentName: ev.existingStudent?.full_name ?? null,
      ...(ev.matchedViaQuickAdd ? { matchedViaQuickAdd: true } : {}),
      csvAction: ev.csvAction,
      errors: ev.errors,
      warnings: ev.warnings,
      normalized: ev.normalized,
    };
  });

  if (importMode === 'full_sync' && suggestArchiveMissing) {
    for (const stu of existingStudents) {
      if (matchedExistingIds.has(stu.id) || archiveMap.has(stu.id)) continue;
      const curStatus = deriveExistingTrainingStatus(stu);
      if (
        isStudentArchivedOrPassed({
          isActive: stu.is_active ?? true,
          studentStatus: stu.student_status ?? 'active',
          trainingStatus: curStatus,
          practicalExamStatus:
            (stu.practical_exam_status as
              | 'none'
              | 'scheduled'
              | 'passed'
              | 'failed'
              | undefined) ?? 'none',
        })
      ) {
        continue;
      }
      archiveMap.set(stu.id, {
        studentId: stu.id,
        fullName: stu.full_name,
        email: stu.email,
        licenseClass: stu.license_class ?? 'B',
        currentTrainingStatus: curStatus,
        suggestedTrainingStatus: 'archived',
        reason: 'missing_from_full_export',
        reasonLabel: 'Nicht im vollständigen CSV-Export enthalten',
        rawCsvStatus: null,
        createdViaQuickAdd: Boolean(stu.created_via_quick_add),
        futureRidesCount: 0,
        futureRideDates: [],
        futureRideIds: [],
        defaultSelected: true,
      });
    }
  }

  const candidateIds = Array.from(archiveMap.keys());
  if (candidateIds.length > 0) {
    const todayIso = todayBerlinIso();
    const futureRes = await getPool().query<{
      id: string;
      student_id: string;
      date: string;
    }>(
      `SELECT id, student_id, date::text AS date
         FROM planned_rides
        WHERE school_id = $1
          AND student_id = ANY($2::uuid[])
          AND date >= $3
          AND status IN ('draft', 'confirmed', 'locked')
        ORDER BY date ASC, start_time ASC`,
      [params.schoolId, candidateIds, todayIso],
    );
    for (const fr of futureRes.rows) {
      const cand = archiveMap.get(fr.student_id);
      if (!cand) continue;
      cand.futureRidesCount += 1;
      cand.futureRideIds.push(fr.id);
      const dateStr = typeof fr.date === 'string' ? fr.date.slice(0, 10) : String(fr.date);
      if (!cand.futureRideDates.includes(dateStr)) {
        cand.futureRideDates.push(dateStr);
      }
    }
  }

  const archiveCandidates = Array.from(archiveMap.values()).sort((a, b) =>
    a.fullName.localeCompare(b.fullName, 'de'),
  );
  const archiveWithFutureRidesCount = archiveCandidates.filter(
    (c) => c.futureRidesCount > 0,
  ).length;
  const includeExtendedSummary =
    params.importMode !== undefined ||
    archiveCandidates.length > 0 ||
    quickAddMatchedCount > 0;

  return {
    importMode,
    suggestArchiveMissing,
    summary: includeExtendedSummary
      ? {
          totalRows: rows.length,
          readyCount,
          duplicateCount,
          errorCount,
          archiveCandidateCount: archiveCandidates.length,
          archiveWithFutureRidesCount,
          quickAddMatchedCount,
        }
      : {
          totalRows: rows.length,
          readyCount,
          duplicateCount,
          errorCount,
        },
    rows,
    archiveCandidates,
  };
}

function buildImportErrorCsv(
  headers: string[],
  errorRows: Array<{ rowNumber: number; errorText: string; name: string; email: string; rawCells: string[] }>,
): string | null {
  if (errorRows.length === 0) return null;
  const headerLine = [
    'Zeile',
    'Fehlerbeschreibung',
    'Name',
    'E-Mail',
    ...headers.map((h) => escapeCsvExportCellSafe(h, ';')),
  ].join(';');

  const lines = errorRows.map((errRow) =>
    [
      escapeCsvExportCellSafe(errRow.rowNumber, ';'),
      escapeCsvExportCellSafe(errRow.errorText, ';'),
      escapeCsvExportCellSafe(errRow.name, ';'),
      escapeCsvExportCellSafe(errRow.email, ';'),
      ...headers.map((_, idx) => escapeCsvExportCellSafe(errRow.rawCells[idx] ?? '', ';')),
    ].join(';'),
  );

  return `\uFEFF${[headerLine, ...lines].join('\r\n')}`;
}

export async function executeStudentImport(params: {
  schoolId: string;
  actorUserId: string;
  targetInstructorId: string;
  headers: string[];
  dataRows: string[][];
  mappingConfig: CsvMappingConfig;
  duplicateStrategy: CsvDuplicateStrategy;
  sendInviteEmails: boolean;
  addToFavorites: boolean;
  saveTemplateName?: string | null;
  importMode?: CsvImportMode;
  archiveDecisions?: CsvImportArchiveDecisionDto[];
  clientIp: string;
}): Promise<CsvImportExecuteResultDto> {
  const { evaluated, mappedTargets } = await evaluateImportRows(params);
  const importBatchId = randomUUID();

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let archivedCount = 0;
  let cancelledFutureRidesCount = 0;
  const errorRows: Array<{
    rowNumber: number;
    errorText: string;
    name: string;
    email: string;
    rawCells: string[];
  }> = [];

  const createdForInvite: Array<{
    studentId: string;
    instructorId: string;
    fullName: string;
    email: string;
    licenseClass: LicenseClass;
  }> = [];

  let geocodingQueuedCount = 0;

  const hasRegMapped = mappedTargets.has('completed_regular_units');
  const hasOvlMapped = mappedTargets.has('completed_overland_units');
  const hasHwyMapped = mappedTargets.has('completed_highway_units');
  const hasNgtMapped = mappedTargets.has('completed_night_units');
  const hasSpcMapped = mappedTargets.has('completed_special_units');

  await withTransaction(async (client) => {
    for (let idx = 0; idx < evaluated.length; idx += 1) {
      const row = evaluated[idx];
      const norm = row.normalized;

      if (row.status === 'error' || !norm) {
        errorRows.push({
          rowNumber: row.rowNumber,
          errorText: row.errors.join('; ') || 'Validierungsfehler',
          name: norm?.fullName ?? '',
          email: norm?.email ?? '',
          rawCells: row.rawCells,
        });
        continue;
      }

      if (row.status === 'duplicate' && params.duplicateStrategy === 'skip') {
        skippedCount += 1;
        continue;
      }

      const spName = `sp_import_row_${idx}`;
      await client.query(`SAVEPOINT ${spName}`);
      try {
        if (row.status === 'duplicate' && params.duplicateStrategy === 'update_existing' && row.existingStudent) {
          const ex = row.existingStudent;
          const nextPhone = ex.phone?.trim() ? ex.phone : norm.phone;
          const exHasAddr = Boolean(
            ex.home_street?.trim() || ex.home_postal_code?.trim() || ex.home_city?.trim(),
          );
          const normHasAddr = Boolean(norm.homeStreet || norm.homePostalCode || norm.homeCity);
          const nextStreet = exHasAddr ? ex.home_street ?? '' : norm.homeStreet;
          const nextPostal = exHasAddr ? ex.home_postal_code ?? '' : norm.homePostalCode;
          const nextCity = exHasAddr ? ex.home_city ?? '' : norm.homeCity;
          const queueGeoUpdate = !exHasAddr && normHasAddr;
          if (queueGeoUpdate) geocodingQueuedCount += 1;

          await client.query(
            `UPDATE users
                SET completed_lessons_count = CASE WHEN $1::boolean THEN $2 ELSE completed_lessons_count END,
                    completed_regular_units = CASE WHEN $1::boolean THEN $2 ELSE completed_regular_units END,
                    completed_overland_units = CASE WHEN $3::boolean THEN $4 ELSE completed_overland_units END,
                    completed_highway_units = CASE WHEN $5::boolean THEN $6 ELSE completed_highway_units END,
                    completed_night_units = CASE WHEN $7::boolean THEN $8 ELSE completed_night_units END,
                    completed_special_units = CASE WHEN $9::boolean THEN $10 ELSE completed_special_units END,
                    phone = COALESCE(NULLIF(TRIM(phone), ''), $11),
                    home_street = $12,
                    home_postal_code = $13,
                    home_city = $14,
                    default_branch_id = COALESCE(default_branch_id, $15),
                    max_block_units = COALESCE(max_block_units, $16),
                    notes = COALESCE(NULLIF(TRIM(notes), ''), $17),
                    geocoding_status = CASE WHEN $18::boolean THEN 'pending' ELSE geocoding_status END,
                    updated_at = NOW()
              WHERE id = $19 AND (school_id = $20 OR instructor_id = $20)`,
            [
              hasRegMapped,
              norm.completedRegularUnits,
              hasOvlMapped,
              norm.completedOverlandUnits,
              hasHwyMapped,
              norm.completedHighwayUnits,
              hasNgtMapped,
              norm.completedNightUnits,
              hasSpcMapped,
              norm.completedSpecialUnits,
              nextPhone,
              nextStreet,
              nextPostal,
              nextCity,
              norm.defaultBranchId,
              norm.maxBlockUnits,
              norm.notes,
              queueGeoUpdate,
              ex.id,
              params.schoolId,
            ],
          );

          const shouldReactivateOrPause =
            norm.trainingStatus === 'active' || norm.trainingStatus === 'paused';
          if (shouldReactivateOrPause || norm.practicalExamDate) {
            const spDelta = `sp_delta_${idx}`;
            await client.query(`SAVEPOINT ${spDelta}`);
            try {
              await client.query(
                `UPDATE users
                    SET training_status = COALESCE($1, training_status),
                        student_status = CASE WHEN $1 IN ('active', 'paused') THEN 'active' ELSE student_status END,
                        archived_at = CASE WHEN $1 IN ('active', 'paused') THEN NULL ELSE archived_at END,
                        practical_exam_date = COALESCE($2::timestamptz, practical_exam_date),
                        practical_exam_status = CASE
                          WHEN $2::timestamptz IS NOT NULL AND practical_exam_status = 'none' THEN 'scheduled'
                          ELSE practical_exam_status
                        END,
                        updated_at = NOW()
                  WHERE id = $3 AND (school_id = $4 OR instructor_id = $4)`,
                [
                  shouldReactivateOrPause ? norm.trainingStatus : null,
                  norm.practicalExamDate ? `${norm.practicalExamDate}T12:00:00Z` : null,
                  ex.id,
                  params.schoolId,
                ],
              );
              await client.query(`RELEASE SAVEPOINT ${spDelta}`);
            } catch {
              await client.query(`ROLLBACK TO SAVEPOINT ${spDelta}`);
            }
          }

          if (params.addToFavorites) {
            await client.query(
              `INSERT INTO instructor_student_favorites (instructor_id, student_id)
               VALUES ($1, $2) ON CONFLICT DO NOTHING`,
              [params.targetInstructorId, ex.id],
            );
          }

          await client.query(`RELEASE SAVEPOINT ${spName}`);
          updatedCount += 1;
          continue;
        }

        // Create new student (either 'ready' or duplicate with 'create_new' and no email collision)
        const insertEmail = row.status === 'duplicate' ? null : norm.email;
        const hasAddress = Boolean(norm.homeStreet || norm.homePostalCode || norm.homeCity);
        const initialGeoStatus = hasAddress ? 'pending' : 'skipped';
        if (hasAddress) geocodingQueuedCount += 1;

        const ownerInstructorId = norm.primaryInstructorId ?? params.targetInstructorId;
        const ins = await client.query<{ id: string }>(
          `INSERT INTO users (
             email, password_hash, password_updated_at, role, full_name, phone,
             school_id, instructor_id, primary_instructor_id,
             home_street, home_postal_code, home_city,
             default_branch_id, license_class, completed_lessons_count,
             completed_regular_units, completed_overland_units, completed_highway_units,
             completed_night_units, completed_special_units,
             desired_lessons_per_week, lesson_duration_min, max_block_units,
             student_status, notes, is_active,
             email_verified, email_verified_at, admin_approved,
             account_status, invite_delivery_status, reminder_emails_enabled,
             import_batch_id, geocoding_status
           ) VALUES (
             $1, NULL, NULL, 'student', $2, $3,
             $4, $5, $6,
             $7, $8, $9,
             $10, $11, $12,
             $13, $14, $15,
             $16, $17,
             $18, 45, $19,
             'active', $20, TRUE,
             TRUE, NOW(), TRUE,
             'pending_activation', $21, TRUE,
             $22, $23
           ) RETURNING id`,
          [
            insertEmail,
            norm.fullName,
            norm.phone,
            params.schoolId,
            ownerInstructorId,
            ownerInstructorId,
            norm.homeStreet,
            norm.homePostalCode,
            norm.homeCity,
            norm.defaultBranchId,
            norm.licenseClass,
            norm.completedRegularUnits,
            norm.completedRegularUnits,
            norm.completedOverlandUnits,
            norm.completedHighwayUnits,
            norm.completedNightUnits,
            norm.completedSpecialUnits,
            norm.desiredLessonsPerWeek,
            norm.maxBlockUnits,
            norm.notes,
            insertEmail ? 'not_sent' : null,
            importBatchId,
            initialGeoStatus,
          ],
        );

        const createdId = ins.rows[0].id;
        if (norm.trainingStatus || norm.practicalExamDate) {
          const spNewDelta = `sp_new_delta_${idx}`;
          await client.query(`SAVEPOINT ${spNewDelta}`);
          try {
            const newSt = norm.trainingStatus ?? 'active';
            const isArch = newSt === 'passed' || newSt === 'archived';
            await client.query(
              `UPDATE users
                  SET training_status = $1,
                      student_status = $2,
                      archived_at = CASE WHEN $3::boolean THEN NOW() ELSE NULL END,
                      practical_exam_date = COALESCE($4::timestamptz, practical_exam_date),
                      practical_exam_status = CASE
                        WHEN $1 = 'passed' THEN 'passed'
                        WHEN $4::timestamptz IS NOT NULL THEN 'scheduled'
                        ELSE practical_exam_status
                      END
                WHERE id = $5`,
              [
                newSt,
                isArch ? 'completed' : 'active',
                isArch,
                norm.practicalExamDate ? `${norm.practicalExamDate}T12:00:00Z` : null,
                createdId,
              ],
            );
            await client.query(`RELEASE SAVEPOINT ${spNewDelta}`);
          } catch {
            await client.query(`ROLLBACK TO SAVEPOINT ${spNewDelta}`);
          }
        }

        if (params.addToFavorites) {
          await client.query(
            `INSERT INTO instructor_student_favorites (instructor_id, student_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [params.targetInstructorId, createdId],
          );
        }

        if (insertEmail && norm.trainingStatus !== 'passed' && norm.trainingStatus !== 'archived') {
          createdForInvite.push({
            studentId: createdId,
            instructorId: ownerInstructorId,
            fullName: norm.fullName,
            email: insertEmail,
            licenseClass: norm.licenseClass,
          });
        }

        await client.query(`RELEASE SAVEPOINT ${spName}`);
        createdCount += 1;
      } catch (err) {
        await client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
        errorRows.push({
          rowNumber: row.rowNumber,
          errorText:
            err instanceof Error
              ? err.message
              : 'Datenbankfehler beim Speichern der Zeile',
          name: norm.fullName,
          email: norm.email ?? '',
          rawCells: row.rawCells,
        });
      }
    }

    const todayIso = todayBerlinIso();
    const seenDecisionStudentIds = new Set<string>();
    for (let dIdx = 0; dIdx < (params.archiveDecisions ?? []).length; dIdx += 1) {
      const decision = params.archiveDecisions![dIdx];
      if (!decision || seenDecisionStudentIds.has(decision.studentId)) continue;
      seenDecisionStudentIds.add(decision.studentId);

      const spArch = `sp_archive_dec_${dIdx}`;
      await client.query(`SAVEPOINT ${spArch}`);
      try {
        const upd = await client.query<{ id: string }>(
          `UPDATE users
              SET training_status = $1,
                  student_status = 'completed',
                  archived_at = COALESCE(archived_at, NOW()),
                  practical_exam_status = CASE WHEN $1 = 'passed' THEN 'passed' ELSE practical_exam_status END,
                  updated_at = NOW()
            WHERE id = $2 AND (school_id = $3 OR instructor_id = $3) AND role = 'student'
            RETURNING id`,
          [decision.targetStatus, decision.studentId, params.schoolId],
        );
        if (upd.rows.length > 0) {
          archivedCount += 1;
          if (decision.cancelFutureRides) {
            const cancelledRes = await client.query<{ id: string }>(
              `UPDATE planned_rides
                  SET status = 'cancelled',
                      cancelled_at = NOW(),
                      cancellation_reason = 'Schüler über CSV-Abgleich archiviert/abgeschlossen (Slot freigegeben)',
                      updated_at = NOW()
                WHERE student_id = $1
                  AND school_id = $2
                  AND date >= $3
                  AND status IN ('draft', 'confirmed', 'locked')
                RETURNING id`,
              [decision.studentId, params.schoolId, todayIso],
            );
            const cancelledIds = cancelledRes.rows.map((r) => r.id);
            cancelledFutureRidesCount += cancelledIds.length;
            if (cancelledIds.length > 0) {
              await client.query(
                `UPDATE notification_jobs
                    SET status = 'cancelled',
                        last_error = 'Schüler über CSV-Abgleich archiviert',
                        updated_at = NOW()
                  WHERE student_id = $1
                    AND status = 'pending'
                    AND ride_id = ANY($2::uuid[])`,
                [decision.studentId, cancelledIds],
              );
            }
          }
        }
        await client.query(`RELEASE SAVEPOINT ${spArch}`);
      } catch {
        await client.query(`ROLLBACK TO SAVEPOINT ${spArch}`);
      }
    }
  });

  // Issue invites only for newly created students AFTER transaction commits, and ONLY send email if checkbox checked
  let invitesQueuedOrSent = 0;
  for (const stu of createdForInvite) {
    const res = await issueAndMaybeSendStudentInvite({
      instructorId: stu.instructorId,
      studentId: stu.studentId,
      studentName: stu.fullName,
      studentEmail: stu.email,
      licenseClass: stu.licenseClass,
      sendEmail: params.sendInviteEmails,
      clientIp: params.clientIp,
    });
    if (res.emailSent) invitesQueuedOrSent += 1;
  }

  let templateSaved: CsvMappingTemplateDto | null = null;
  if (params.saveTemplateName?.trim()) {
    templateSaved = await saveCsvMappingTemplate({
      schoolId: params.schoolId,
      createdByUserId: params.actorUserId,
      name: params.saveTemplateName.trim(),
      mappingConfig: params.mappingConfig,
    });
  }

  await recordSecurityAuditEvent({
    eventType: 'STUDENT_CSV_IMPORTED',
    userId: params.actorUserId,
    ip: params.clientIp,
    details: {
      schoolId: params.schoolId,
      importBatchId,
      importMode: params.importMode ?? 'partial_add',
      createdCount,
      updatedCount,
      skippedCount,
      archivedCount,
      cancelledFutureRidesCount,
      errorCount: errorRows.length,
      sendInviteEmails: params.sendInviteEmails,
      invitesQueuedOrSent,
    },
  });

  if (archivedCount > 0) {
    await recordSecurityAuditEvent({
      eventType: 'STUDENT_CSV_DELTA_ARCHIVED',
      userId: params.actorUserId,
      ip: params.clientIp,
      details: {
        schoolId: params.schoolId,
        importBatchId,
        importMode: params.importMode ?? 'partial_add',
        archivedCount,
        cancelledFutureRidesCount,
      },
    });
  }

  const [students, favoriteStudentIds, schoolInstructors, batches] = await Promise.all([
    loadInstructorStudents(params.schoolId, undefined, undefined, undefined, {
      targetInstructorId: params.targetInstructorId,
    }),
    loadInstructorFavoriteIds(params.targetInstructorId),
    loadSchoolInstructors(params.schoolId),
    listImportBatches(params.schoolId),
  ]);

  return {
    importBatchId,
    summary: {
      createdCount,
      updatedCount,
      skippedCount,
      errorCount: errorRows.length,
      invitesQueuedOrSent,
      geocodingQueuedCount,
      ...(archivedCount > 0 || (params.archiveDecisions?.length ?? 0) > 0
        ? { archivedCount, cancelledFutureRidesCount }
        : {}),
    },
    templateSaved,
    errorCsv: buildImportErrorCsv(params.headers, errorRows),
    batches,
    students,
    favoriteStudentIds,
    schoolInstructors,
  };
}

export async function listCsvMappingTemplates(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<CsvMappingTemplateDto[]> {
  const res = await db.query<{
    id: string;
    school_id: string;
    name: string;
    mapping_config: CsvMappingConfig;
    created_by_user_id: string | null;
    created_at: Date | string;
  }>(
    `SELECT id, school_id, name, mapping_config, created_by_user_id, created_at
       FROM csv_mapping_templates
      WHERE school_id = $1
      ORDER BY created_at DESC`,
    [schoolId],
  );
  return res.rows.map((r) => ({
    id: r.id,
    schoolId: r.school_id,
    name: r.name,
    mappingConfig: r.mapping_config,
    createdByUserId: r.created_by_user_id ?? null,
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }));
}

export async function saveCsvMappingTemplate(params: {
  schoolId: string;
  createdByUserId: string;
  name: string;
  mappingConfig: CsvMappingConfig;
}): Promise<CsvMappingTemplateDto> {
  const cleanName = params.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new StudentImportError('Vorlagenname muss mindestens 2 Zeichen lang sein.', 400);
  }
  const ins = await getPool().query<{
    id: string;
    school_id: string;
    name: string;
    mapping_config: CsvMappingConfig;
    created_by_user_id: string | null;
    created_at: Date | string;
  }>(
    `INSERT INTO csv_mapping_templates (school_id, name, mapping_config, created_by_user_id)
     VALUES ($1, $2, $3::jsonb, $4)
     RETURNING id, school_id, name, mapping_config, created_by_user_id, created_at`,
    [
      params.schoolId,
      cleanName,
      JSON.stringify(params.mappingConfig),
      params.createdByUserId,
    ],
  );
  const r = ins.rows[0];
  return {
    id: r.id,
    schoolId: r.school_id,
    name: r.name,
    mappingConfig: r.mapping_config,
    createdByUserId: r.created_by_user_id ?? null,
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  };
}

export async function deleteCsvMappingTemplate(
  schoolId: string,
  templateId: string,
): Promise<boolean> {
  const del = await getPool().query(
    'DELETE FROM csv_mapping_templates WHERE id = $1 AND school_id = $2',
    [templateId, schoolId],
  );
  return (del.rowCount ?? 0) > 0;
}

export async function listImportBatches(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<CsvImportBatchSummaryDto[]> {
  const res = await db.query<{
    import_batch_id: string;
    created_at: Date | string;
    student_count: number;
    geocoding_pending: number;
    geocoding_resolved: number;
    geocoding_failed: number;
    geocoding_skipped: number;
    has_planned_rides: boolean;
  }>(
    `SELECT u.import_batch_id,
            MIN(u.created_at) AS created_at,
            COUNT(*)::int AS student_count,
            COUNT(*) FILTER (WHERE u.geocoding_status = 'pending')::int AS geocoding_pending,
            COUNT(*) FILTER (WHERE u.geocoding_status = 'resolved')::int AS geocoding_resolved,
            COUNT(*) FILTER (WHERE u.geocoding_status = 'failed')::int AS geocoding_failed,
            COUNT(*) FILTER (WHERE u.geocoding_status = 'skipped')::int AS geocoding_skipped,
            BOOL_OR(EXISTS (SELECT 1 FROM planned_rides pr WHERE pr.student_id = u.id)) AS has_planned_rides
       FROM users u
      WHERE u.school_id = $1
        AND u.role = 'student'
        AND u.import_batch_id IS NOT NULL
      GROUP BY u.import_batch_id
      ORDER BY MIN(u.created_at) DESC
      LIMIT 20`,
    [schoolId],
  );

  return res.rows.map((r) => ({
    importBatchId: r.import_batch_id,
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    studentCount: Number(r.student_count ?? 0),
    geocodingPending: Number(r.geocoding_pending ?? 0),
    geocodingResolved: Number(r.geocoding_resolved ?? 0),
    geocodingFailed: Number(r.geocoding_failed ?? 0),
    geocodingSkipped: Number(r.geocoding_skipped ?? 0),
    hasPlannedRides: Boolean(r.has_planned_rides),
  }));
}

export async function rollbackImportBatch(params: {
  schoolId: string;
  importBatchId: string;
  actorUserId: string;
  clientIp: string;
}): Promise<{ deletedCount: number }> {
  const deletedCount = await withTransaction(async (client) => {
    const stuRes = await client.query<{ id: string }>(
      `SELECT id
         FROM users
        WHERE school_id = $1
          AND role = 'student'
          AND import_batch_id = $2`,
      [params.schoolId, params.importBatchId],
    );
    if (stuRes.rowCount === 0) {
      throw new StudentImportError('Importlauf nicht gefunden.', 404);
    }

    const studentIds = stuRes.rows.map((r) => r.id);
    const rideCheck = await client.query<{ id: string }>(
      'SELECT id FROM planned_rides WHERE student_id = ANY($1::uuid[]) LIMIT 1',
      [studentIds],
    );
    if ((rideCheck.rowCount ?? 0) > 0) {
      throw new StudentImportError(
        'Rollback nicht möglich: Für mindestens einen importierten Schüler dieses Laufs existieren bereits geplante oder absolvierte Fahrstunden.',
        409,
      );
    }

    await client.query('DELETE FROM student_invites WHERE student_id = ANY($1::uuid[])', [
      studentIds,
    ]);
    await client.query(
      'DELETE FROM instructor_student_favorites WHERE student_id = ANY($1::uuid[])',
      [studentIds],
    );
    await client.query('DELETE FROM student_availabilities WHERE student_id = ANY($1::uuid[])', [
      studentIds,
    ]);
    const delRes = await client.query(
      `DELETE FROM users
        WHERE id = ANY($1::uuid[])
          AND school_id = $2
          AND role = 'student'
          AND import_batch_id = $3`,
      [studentIds, params.schoolId, params.importBatchId],
    );
    return delRes.rowCount ?? 0;
  });

  await recordSecurityAuditEvent({
    eventType: 'STUDENT_CSV_IMPORT_ROLLBACK',
    userId: params.actorUserId,
    ip: params.clientIp,
    details: {
      schoolId: params.schoolId,
      importBatchId: params.importBatchId,
      deletedCount,
    },
  });

  return { deletedCount };
}
