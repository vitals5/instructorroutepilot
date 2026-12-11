import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  DrivingSchoolDto,
  FahrlgComplianceConfig,
  FahrlgDailyStatusDto,
  FahrlgEnforcementMode,
  FahrlgProtocolDayRowDto,
  FahrlgProtocolInstructorDto,
  FahrlgProtocolReportDto,
  FahrlgTrafficLight,
  LessonStatus,
  RideCategory,
  SchoolHolidayPeriodDto,
  StudentDto,
  TrafficProfileDto,
} from '../types.js';
import {
  formatDateDe,
  formatIsoDate,
  isValidIsoDate,
  isValidTime,
  minutesToTime,
  normalizePgTime,
  timeToMinutes,
} from './dateUtils.js';
import {
  estimateLocationTravelWithTraffic,
  type RoadMatrix,
} from './distance.js';
import { isRideActiveStatus } from './trainingRules.js';
import { loadDrivingSchool, loadSchoolInstructors } from './workspace.js';

export const FAHRLG_LEGAL_MAX_DAILY_MINUTES = 495;

export const DEFAULT_FAHRLG_COMPLIANCE_CONFIG: FahrlgComplianceConfig = {
  enforceFahrlgLimit: true,
  maxDailyPracticalMinutes: FAHRLG_LEGAL_MAX_DAILY_MINUTES,
  fahrlgEnforcementMode: 'strict_block',
  countPracticalExamsIn495Limit: true,
  mandatoryBreakAfterMinutes: 360,
  mandatoryBreakDurationMinutes: 30,
  mandatoryBreakLongAfterMinutes: 540,
  mandatoryBreakLongDurationMinutes: 45,
};

export function resolveFahrlgComplianceConfig(
  school?: Partial<
    Pick<
      DrivingSchoolDto,
      | 'enforceFahrlgLimit'
      | 'maxDailyPracticalMinutes'
      | 'fahrlgEnforcementMode'
      | 'countPracticalExamsIn495Limit'
      | 'mandatoryBreakAfterMinutes'
      | 'mandatoryBreakDurationMinutes'
      | 'mandatoryBreakLongAfterMinutes'
      | 'mandatoryBreakLongDurationMinutes'
    >
  > | null,
): FahrlgComplianceConfig {
  const enforce = school?.enforceFahrlgLimit ?? DEFAULT_FAHRLG_COMPLIANCE_CONFIG.enforceFahrlgLimit;
  const rawMax = Number(
    school?.maxDailyPracticalMinutes ?? DEFAULT_FAHRLG_COMPLIANCE_CONFIG.maxDailyPracticalMinutes,
  );
  const clampedMax = Number.isFinite(rawMax)
    ? Math.max(60, Math.min(enforce ? FAHRLG_LEGAL_MAX_DAILY_MINUTES : 720, Math.round(rawMax)))
    : FAHRLG_LEGAL_MAX_DAILY_MINUTES;

  const mode: FahrlgEnforcementMode =
    school?.fahrlgEnforcementMode === 'warn_only' ? 'warn_only' : 'strict_block';

  const countExams =
    school?.countPracticalExamsIn495Limit ??
    DEFAULT_FAHRLG_COMPLIANCE_CONFIG.countPracticalExamsIn495Limit;

  const breakAfter = Math.max(
    120,
    Math.min(
      600,
      Math.round(
        Number(
          school?.mandatoryBreakAfterMinutes ??
            DEFAULT_FAHRLG_COMPLIANCE_CONFIG.mandatoryBreakAfterMinutes,
        ) || 360,
      ),
    ),
  );
  const breakDur = Math.max(
    0,
    Math.min(
      120,
      Math.round(
        Number(
          school?.mandatoryBreakDurationMinutes ??
            DEFAULT_FAHRLG_COMPLIANCE_CONFIG.mandatoryBreakDurationMinutes,
        ) || 30,
      ),
    ),
  );
  const breakLongAfter = Math.max(
    240,
    Math.min(
      720,
      Math.round(
        Number(
          school?.mandatoryBreakLongAfterMinutes ??
            DEFAULT_FAHRLG_COMPLIANCE_CONFIG.mandatoryBreakLongAfterMinutes,
        ) || 540,
      ),
    ),
  );
  const breakLongDur = Math.max(
    0,
    Math.min(
      120,
      Math.round(
        Number(
          school?.mandatoryBreakLongDurationMinutes ??
            DEFAULT_FAHRLG_COMPLIANCE_CONFIG.mandatoryBreakLongDurationMinutes,
        ) || 45,
      ),
    ),
  );

  return {
    enforceFahrlgLimit: Boolean(enforce),
    maxDailyPracticalMinutes: clampedMax,
    fahrlgEnforcementMode: mode,
    countPracticalExamsIn495Limit: Boolean(countExams),
    mandatoryBreakAfterMinutes: breakAfter,
    mandatoryBreakDurationMinutes: breakDur,
    mandatoryBreakLongAfterMinutes: breakLongAfter,
    mandatoryBreakLongDurationMinutes: breakLongDur,
  };
}

export interface FahrlgRideInput {
  id?: string;
  instructorId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin?: number;
  category?: RideCategory | string | null;
  status: LessonStatus;
  isWarmUp?: boolean;
  studentId?: string;
  vehicleId?: string | null;
  pickupLabel?: string;
  pickupAddress?: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffLabel?: string;
  dropoffAddress?: string;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
}

export function isStudentTrainingActive(
  student: Pick<StudentDto, 'isActive' | 'studentStatus' | 'practicalExamStatus' | 'trainingStatus'>,
): boolean {
  if (!student.isActive || student.studentStatus !== 'active') return false;
  if (student.practicalExamStatus === 'passed') return false;
  const ts = student.trainingStatus ?? 'active';
  return ts === 'active';
}

export function doesRideCountTowardFahrlgLimit(
  ride: Pick<FahrlgRideInput, 'status' | 'category'>,
  config: FahrlgComplianceConfig,
): boolean {
  if (!isRideActiveStatus(ride.status)) return false;
  const cat = ride.category ?? 'regular';
  if (cat === 'practical_exam') {
    return config.countPracticalExamsIn495Limit;
  }
  return true;
}

export function getRideEffectiveDurationMin(
  ride: Pick<FahrlgRideInput, 'startTime' | 'endTime' | 'durationMin'>,
): number {
  if (
    typeof ride.durationMin === 'number' &&
    Number.isFinite(ride.durationMin) &&
    ride.durationMin > 0
  ) {
    return Math.round(ride.durationMin);
  }
  if (isValidTime(ride.startTime) && isValidTime(ride.endTime)) {
    return Math.max(0, timeToMinutes(ride.endTime) - timeToMinutes(ride.startTime));
  }
  return 0;
}

export function evaluateInstructorDayFahrlg(params: {
  instructorId: string;
  date: string;
  rides: FahrlgRideInput[];
  config?: FahrlgComplianceConfig | null;
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
  roadMatrix?: RoadMatrix;
}): FahrlgDailyStatusDto {
  const config = params.config ?? DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
  const counted = params.rides
    .filter(
      (r) =>
        r.instructorId === params.instructorId &&
        r.date === params.date &&
        doesRideCountTowardFahrlgLimit(r, config),
    )
    .map((r) => {
      const hasTimes = isValidTime(r.startTime) && isValidTime(r.endTime);
      const startMin = hasTimes ? timeToMinutes(r.startTime) : 0;
      const dur = getRideEffectiveDurationMin(r);
      const endMin = hasTimes ? Math.max(startMin, timeToMinutes(r.endTime)) : startMin + dur;
      return {
        ...r,
        startMin,
        endMin,
        dur,
      };
    })
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  let practicalMinutes = 0;
  let examMinutes = 0;
  let warmUpMinutes = 0;

  for (const r of counted) {
    practicalMinutes += r.dur;
    if ((r.category ?? 'regular') === 'practical_exam') {
      examMinutes += r.dur;
    }
    if (r.isWarmUp) {
      warmUpMinutes += r.dur;
    }
  }

  // ArbZG break analysis: only breaks >= 15 minutes qualify as legal rest breaks
  let qualifyingBreakMinutes = 0;
  let longestBreakMinutes = 0;
  let maxConsecutiveMinutes = 0;

  if (counted.length > 0) {
    let chainEnd = counted[0].endMin;
    let chainPrev = counted[0];
    let currentStretch = counted[0].dur;

    for (let i = 1; i < counted.length; i += 1) {
      const cur = counted[i];
      const gap = cur.startMin - chainEnd;
      let transferMin = 0;
      if (
        gap > 0 &&
        params.trafficProfile?.isActive &&
        params.trafficProfile.presetKey !== 'neutral' &&
        (cur.studentId !== chainPrev.studentId ||
          !cur.studentId ||
          (cur.vehicleId && chainPrev.vehicleId && cur.vehicleId !== chainPrev.vehicleId)) &&
        (chainPrev.dropoffLat != null || Boolean(chainPrev.dropoffAddress?.trim())) &&
        (cur.pickupLat != null || Boolean(cur.pickupAddress?.trim()))
      ) {
        const transferEst = estimateLocationTravelWithTraffic({
          from: {
            label: chainPrev.dropoffLabel || 'Vorheriger Ort',
            addressText: chainPrev.dropoffAddress || '',
            lat: chainPrev.dropoffLat ?? null,
            lng: chainPrev.dropoffLng ?? null,
          },
          to: {
            label: cur.pickupLabel || 'Nächster Abholort',
            addressText: cur.pickupAddress || '',
            lat: cur.pickupLat ?? null,
            lng: cur.pickupLng ?? null,
          },
          roadMatrix: params.roadMatrix,
          trafficProfile: params.trafficProfile,
          holidayPeriods: params.schoolHolidays,
          departureDate: params.date,
          departureTime: minutesToTime(chainEnd),
        });
        transferMin = transferEst.driveWithTrafficMin + transferEst.fixedBufferMin;
      }
      const effectiveBreak = Math.max(0, gap - transferMin);
      if (effectiveBreak >= 15) {
        qualifyingBreakMinutes += effectiveBreak;
        if (effectiveBreak > longestBreakMinutes) longestBreakMinutes = effectiveBreak;
        if (currentStretch > maxConsecutiveMinutes) maxConsecutiveMinutes = currentStretch;
        currentStretch = cur.dur;
      } else {
        currentStretch += cur.dur;
      }
      if (cur.endMin > chainEnd) {
        chainEnd = cur.endMin;
        chainPrev = cur;
      }
    }
    if (currentStretch > maxConsecutiveMinutes) maxConsecutiveMinutes = currentStretch;
  }

  const maxDaily = config.maxDailyPracticalMinutes;
  const limitExceeded = config.enforceFahrlgLimit && practicalMinutes > maxDaily;
  const exceededByMinutes = limitExceeded ? practicalMinutes - maxDaily : 0;
  const remainingMinutes = Math.max(0, maxDaily - practicalMinutes);
  const practicalUnits = Math.round((practicalMinutes / 45) * 10) / 10;

  const requiredBreakMinutes =
    practicalMinutes > config.mandatoryBreakLongAfterMinutes
      ? Math.max(config.mandatoryBreakDurationMinutes, config.mandatoryBreakLongDurationMinutes)
      : practicalMinutes > config.mandatoryBreakAfterMinutes
        ? config.mandatoryBreakDurationMinutes
        : 0;

  const totalBreakDeficit =
    requiredBreakMinutes > 0 && qualifyingBreakMinutes < requiredBreakMinutes;
  const stretchExceeded =
    config.mandatoryBreakDurationMinutes > 0 &&
    maxConsecutiveMinutes > config.mandatoryBreakAfterMinutes;
  const breakViolation = totalBreakDeficit || stretchExceeded;
  const breakMissingMinutes = Math.max(0, requiredBreakMinutes - qualifyingBreakMinutes);

  const warningThreshold = Math.min(405, Math.max(0, maxDaily - 90));
  const trafficLight: FahrlgTrafficLight =
    limitExceeded || breakViolation
      ? 'critical'
      : practicalMinutes >= warningThreshold
        ? 'warning'
        : 'normal';

  const warnings: string[] = [];
  if (limitExceeded) {
    warnings.push(
      `§ 28 FahrlG-Tageslimit überschritten am ${formatDateDe(params.date)}: ${practicalMinutes} Min. (${practicalUnits} EH) geplant/absolviert (erlaubt max. ${maxDaily} Min. = ${(
        maxDaily / 45
      )
        .toFixed(1)
        .replace('.0', '')} EH; +${exceededByMinutes} Min. drüber).`,
    );
  }
  if (breakViolation) {
    const breakParts: string[] = [];
    if (totalBreakDeficit) {
      breakParts.push(
        `nur ${qualifyingBreakMinutes} Min. qualifizierte Pause (≥ 15 Min.-Blöcke) statt mind. ${requiredBreakMinutes} Min.`,
      );
    }
    if (stretchExceeded) {
      breakParts.push(
        `${maxConsecutiveMinutes} Min. ohne mindestens 15 Min. Pause (ArbZG-Grenze: ${config.mandatoryBreakAfterMinutes} Min.)`,
      );
    }
    warnings.push(
      `ArbZG-Pausenhinweis am ${formatDateDe(params.date)}: Bei ${practicalMinutes} Min. Tagesunterricht ${breakParts.join('; ')}.`,
    );
  }

  return {
    date: params.date,
    instructorId: params.instructorId,
    practicalMinutes,
    practicalUnits,
    examMinutes,
    warmUpMinutes,
    rideCount: counted.length,
    maxDailyPracticalMinutes: maxDaily,
    remainingMinutes,
    exceededByMinutes,
    limitExceeded,
    requiredBreakMinutes,
    qualifyingBreakMinutes,
    longestBreakMinutes,
    maxConsecutiveMinutes,
    breakViolation,
    breakMissingMinutes,
    trafficLight,
    warnings,
  };
}

export class FahrlgLimitError extends Error {
  public readonly statusCode = 409;
  public readonly code = 'FAHRLG_DAILY_LIMIT_EXCEEDED';
  public readonly details: FahrlgDailyStatusDto & {
    enforcementMode: FahrlgEnforcementMode;
    canOverrideWithConfirmation: boolean;
  };

  constructor(
    message: string,
    details: FahrlgDailyStatusDto & {
      enforcementMode: FahrlgEnforcementMode;
      canOverrideWithConfirmation: boolean;
    },
  ) {
    super(message);
    this.name = 'FahrlgLimitError';
    this.details = details;
  }
}

export async function loadSchoolFahrlgConfig(
  schoolId: string | null | undefined,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<FahrlgComplianceConfig> {
  if (!schoolId) return DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
  try {
    const res = await db.query<{
      enforce_fahrlg_limit?: boolean | null;
      max_daily_practical_minutes?: number | null;
      fahrlg_enforcement_mode?: string | null;
      count_practical_exams_in_495_limit?: boolean | null;
      mandatory_break_after_minutes?: number | null;
      mandatory_break_duration_minutes?: number | null;
      mandatory_break_long_after_minutes?: number | null;
      mandatory_break_long_duration_minutes?: number | null;
    }>(
      `SELECT enforce_fahrlg_limit, max_daily_practical_minutes, fahrlg_enforcement_mode,
              count_practical_exams_in_495_limit, mandatory_break_after_minutes,
              mandatory_break_duration_minutes, mandatory_break_long_after_minutes,
              mandatory_break_long_duration_minutes
         FROM driving_schools
        WHERE id = $1`,
      [schoolId],
    );
    const r = res.rows?.[0];
    if (!r) return DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
    return resolveFahrlgComplianceConfig({
      enforceFahrlgLimit: r.enforce_fahrlg_limit ?? undefined,
      maxDailyPracticalMinutes: r.max_daily_practical_minutes ?? undefined,
      fahrlgEnforcementMode:
        r.fahrlg_enforcement_mode === 'warn_only' ? 'warn_only' : 'strict_block',
      countPracticalExamsIn495Limit: r.count_practical_exams_in_495_limit ?? undefined,
      mandatoryBreakAfterMinutes: r.mandatory_break_after_minutes ?? undefined,
      mandatoryBreakDurationMinutes: r.mandatory_break_duration_minutes ?? undefined,
      mandatoryBreakLongAfterMinutes: r.mandatory_break_long_after_minutes ?? undefined,
      mandatoryBreakLongDurationMinutes: r.mandatory_break_long_duration_minutes ?? undefined,
    });
  } catch {
    return DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
  }
}

export async function checkFahrlgDailyLimitTx(
  client: pg.PoolClient,
  params: {
    schoolId: string;
    candidates: FahrlgRideInput[];
    excludeLessonIds?: string[];
    confirmFahrlgOverride?: boolean;
  },
): Promise<{
  config: FahrlgComplianceConfig;
  warnings: string[];
  overrideConfirmed: boolean;
  breakWarnings: string[];
  evaluatedDays: FahrlgDailyStatusDto[];
}> {
  const config = await loadSchoolFahrlgConfig(params.schoolId, client);
  const countedCandidates = params.candidates.filter((c) =>
    doesRideCountTowardFahrlgLimit(c, config),
  );
  if (countedCandidates.length === 0) {
    return {
      config,
      warnings: [],
      overrideConfirmed: false,
      breakWarnings: [],
      evaluatedDays: [],
    };
  }

  const dates = Array.from(new Set(countedCandidates.map((c) => c.date))).sort();
  const res = await client.query<{
    id: string;
    instructor_id: string;
    lesson_date: Date | string;
    start_time: string;
    end_time: string;
    duration_min?: number | null;
    category?: string | null;
    status?: LessonStatus | null;
    is_warm_up?: boolean | null;
  }>(
    `SELECT r.id, r.instructor_id, r.student_id, r.vehicle_id, r.secondary_vehicle_id,
            to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
            r.start_time, r.end_time, r.duration_min, r.category, r.status, r.is_warm_up
       FROM planned_rides r
       LEFT JOIN users inst ON inst.id = r.instructor_id
      WHERE (r.school_id = $1 OR (r.school_id IS NULL AND r.instructor_id = $1))
        AND r.lesson_date = ANY($2::date[])
        AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')`,
    [params.schoolId, dates],
  );

  const excludeSet = new Set<string>(params.excludeLessonIds ?? []);
  for (const c of countedCandidates) {
    if (c.id) excludeSet.add(c.id);
  }

  const existingRides: FahrlgRideInput[] = (res.rows ?? [])
    .filter((r) => !excludeSet.has(r.id))
    .map((r) => ({
      id: r.id,
      instructorId: r.instructor_id,
      date:
        r.lesson_date instanceof Date
          ? formatIsoDate(r.lesson_date)
          : String(r.lesson_date).slice(0, 10),
      startTime: normalizePgTime(String(r.start_time)),
      endTime: normalizePgTime(String(r.end_time)),
      durationMin:
        r.duration_min !== undefined && r.duration_min !== null
          ? Number(r.duration_min)
          : undefined,
      category: r.category ?? 'regular',
      status: (r.status as LessonStatus) ?? 'confirmed',
      isWarmUp: Boolean(r.is_warm_up),
    }));

  const combined = [...existingRides, ...countedCandidates];
  const pairs = new Map<string, { instructorId: string; date: string }>();
  for (const c of countedCandidates) {
    pairs.set(`${c.instructorId}|${c.date}`, {
      instructorId: c.instructorId,
      date: c.date,
    });
  }

  const evaluatedDays: FahrlgDailyStatusDto[] = [];
  const warnings: string[] = [];
  const breakWarnings: string[] = [];
  let overrideConfirmed = false;

  for (const pair of pairs.values()) {
    const status = evaluateInstructorDayFahrlg({
      instructorId: pair.instructorId,
      date: pair.date,
      rides: combined,
      config,
    });
    evaluatedDays.push(status);

    if (status.limitExceeded) {
      const canOverride =
        config.fahrlgEnforcementMode === 'warn_only';
      if (!canOverride || !params.confirmFahrlgOverride) {
        const msg = canOverride
          ? `${status.warnings[0]} Bitte bestätigen Sie die Ausnahme explizit, um trotzdem zu speichern.`
          : `${status.warnings[0]} Speichern wegen striktem § 28 FahrlG-Schutzmodus blockiert.`;
        throw new FahrlgLimitError(msg, {
          ...status,
          enforcementMode: config.fahrlgEnforcementMode,
          canOverrideWithConfirmation: canOverride,
        });
      }
      overrideConfirmed = true;
      warnings.push(status.warnings[0]);
    }

    if (status.breakViolation) {
      const bw = status.warnings.find((w) => w.startsWith('ArbZG-Pausenhinweis'));
      if (bw) {
        warnings.push(bw);
        breakWarnings.push(bw);
      }
    }
  }

  return {
    config,
    warnings,
    overrideConfirmed,
    breakWarnings,
    evaluatedDays,
  };
}

export async function loadFahrlgProtocolReportFromDb(
  params: {
    schoolId: string;
    month?: string;
    startDate?: string;
    endDate?: string;
    filterInstructorId?: string | null;
  },
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<FahrlgProtocolReportDto> {
  const now = new Date();
  const defaultMonth = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
  })
    .format(now)
    .slice(0, 7);

  const cleanMonth =
    params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : defaultMonth;
  const [yr, mo] = cleanMonth.split('-').map(Number);
  const monthStart = `${cleanMonth}-01`;
  const monthEnd = formatIsoDate(new Date(yr, mo, 0, 12, 0, 0, 0));

  const startDate =
    params.startDate && isValidIsoDate(params.startDate) ? params.startDate : monthStart;
  const endDate =
    params.endDate && isValidIsoDate(params.endDate) ? params.endDate : monthEnd;

  const [school, config, schoolInstructors, ridesRes] = await Promise.all([
    loadDrivingSchool(params.schoolId, db),
    loadSchoolFahrlgConfig(params.schoolId, db),
    loadSchoolInstructors(params.schoolId, db),
    db.query<{
      id: string;
      instructor_id: string;
      instructor_name: string | null;
      lesson_date: Date | string;
      start_time: string;
      end_time: string;
      duration_min: number;
      category: string | null;
      status: LessonStatus;
      is_warm_up?: boolean | null;
    }>(
      `SELECT pr.id, pr.instructor_id, inst.full_name AS instructor_name,
              to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              pr.start_time, pr.end_time, pr.duration_min, pr.category, pr.status,
              COALESCE(pr.is_warm_up, FALSE) AS is_warm_up
         FROM planned_rides pr
         LEFT JOIN users inst ON inst.id = pr.instructor_id
        WHERE (pr.school_id = $1 OR (pr.school_id IS NULL AND pr.instructor_id = $1))
          AND pr.lesson_date >= $2::date
          AND pr.lesson_date <= $3::date
          AND ($4::uuid IS NULL OR pr.instructor_id = $4::uuid)
          AND pr.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
        ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
      [params.schoolId, startDate, endDate, params.filterInstructorId ?? null],
    ),
  ]);

  const instructorNameById = new Map<string, string>();
  for (const inst of schoolInstructors) {
    instructorNameById.set(inst.id, inst.fullName);
  }
  for (const r of ridesRes.rows) {
    if (r.instructor_name && !instructorNameById.has(r.instructor_id)) {
      instructorNameById.set(r.instructor_id, r.instructor_name);
    }
  }

  const mappedRides: FahrlgRideInput[] = ridesRes.rows.map((r) => ({
    id: r.id,
    instructorId: r.instructor_id,
    date:
      r.lesson_date instanceof Date
        ? formatIsoDate(r.lesson_date)
        : String(r.lesson_date).slice(0, 10),
    startTime: normalizePgTime(String(r.start_time)),
    endTime: normalizePgTime(String(r.end_time)),
    durationMin: Number(r.duration_min ?? 0),
    category: r.category ?? 'regular',
    status: r.status,
    isWarmUp: Boolean(r.is_warm_up),
  }));

  const ridesByDayInst = new Map<string, FahrlgRideInput[]>();
  for (const r of mappedRides) {
    if (!doesRideCountTowardFahrlgLimit(r, config)) continue;
    const key = `${r.date}|${r.instructorId}`;
    const arr = ridesByDayInst.get(key) ?? [];
    arr.push(r);
    ridesByDayInst.set(key, arr);
  }

  const days: FahrlgProtocolDayRowDto[] = [];
  const instAcc = new Map<string, FahrlgProtocolInstructorDto>();

  for (const [key, dayRides] of Array.from(ridesByDayInst.entries()).sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const [date, instructorId] = key.split('|');
    const sorted = dayRides
      .slice()
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const evalRes = evaluateInstructorDayFahrlg({
      instructorId,
      date,
      rides: sorted,
      config,
    });
    const instName = instructorNameById.get(instructorId) ?? 'Fahrlehrer';

    days.push({
      date,
      instructorId,
      instructorName: instName,
      practicalMinutes: evalRes.practicalMinutes,
      practicalUnits: evalRes.practicalUnits,
      examMinutes: evalRes.examMinutes,
      warmUpMinutes: evalRes.warmUpMinutes,
      rideCount: evalRes.rideCount,
      firstStartTime: sorted[0]?.startTime ?? null,
      lastEndTime: sorted[sorted.length - 1]?.endTime ?? null,
      qualifyingBreakMinutes: evalRes.qualifyingBreakMinutes,
      longestBreakMinutes: evalRes.longestBreakMinutes,
      requiredBreakMinutes: evalRes.requiredBreakMinutes,
      maxConsecutiveMinutes: evalRes.maxConsecutiveMinutes,
      limitExceeded: evalRes.limitExceeded,
      breakViolation: evalRes.breakViolation,
      trafficLight: evalRes.trafficLight,
      notes: evalRes.warnings,
    });

    const prevInst = instAcc.get(instructorId) ?? {
      instructorId,
      instructorName: instName,
      activeDaysCount: 0,
      totalPracticalMinutes: 0,
      totalPracticalUnits: 0,
      totalExamMinutes: 0,
      limitViolationDaysCount: 0,
      breakViolationDaysCount: 0,
      maxDailyMinutesObserved: 0,
    };
    prevInst.activeDaysCount += 1;
    prevInst.totalPracticalMinutes += evalRes.practicalMinutes;
    prevInst.totalPracticalUnits = Math.round((prevInst.totalPracticalUnits + evalRes.practicalUnits) * 10) / 10;
    prevInst.totalExamMinutes += evalRes.examMinutes;
    if (evalRes.limitExceeded) prevInst.limitViolationDaysCount += 1;
    if (evalRes.breakViolation) prevInst.breakViolationDaysCount += 1;
    if (evalRes.practicalMinutes > prevInst.maxDailyMinutesObserved) {
      prevInst.maxDailyMinutesObserved = evalRes.practicalMinutes;
    }
    instAcc.set(instructorId, prevInst);
  }

  const instructors = Array.from(instAcc.values()).sort((a, b) =>
    a.instructorName.localeCompare(b.instructorName, 'de'),
  );
  const totalPracticalMinutes = days.reduce((s, d) => s + d.practicalMinutes, 0);
  const limitViolationDaysCount = days.filter((d) => d.limitExceeded).length;
  const breakViolationDaysCount = days.filter((d) => d.breakViolation).length;
  const maxDailyMinutesObserved = days.reduce(
    (m, d) => Math.max(m, d.practicalMinutes),
    0,
  );
  const compliantDaysCount = days.filter(
    (d) => !d.limitExceeded && !d.breakViolation,
  ).length;

  return {
    schoolId: params.schoolId,
    schoolName: school?.name ?? 'Fahrschule',
    generatedAt: new Date().toISOString(),
    filters: {
      month: cleanMonth,
      startDate,
      endDate,
      instructorId: params.filterInstructorId ?? null,
    },
    complianceConfig: config,
    summary: {
      activeDaysCount: days.length,
      totalPracticalMinutes,
      totalPracticalUnits: Math.round((totalPracticalMinutes / 45) * 10) / 10,
      limitViolationDaysCount,
      breakViolationDaysCount,
      maxDailyMinutesObserved,
      compliantDaysCount,
    },
    instructors,
    days,
  };
}
