import type {
  DrivingSchoolDto,
  FahrlgComplianceConfig,
  FahrlgDailyStatusDto,
  FahrlgEnforcementMode,
  FahrlgTrafficLight,
  LessonStatus,
  RideCategory,
  StudentDto,
} from '../types/api';
import { formatDateDe, isValidTime, timeToMinutes } from './dateUtils';
import { isRideActiveStatus } from './trainingRules';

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

export function isStudentTrainingActive(
  student: Pick<StudentDto, 'isActive' | 'studentStatus' | 'practicalExamStatus' | 'trainingStatus'>,
): boolean {
  if (!student.isActive || student.studentStatus !== 'active') return false;
  if (student.practicalExamStatus === 'passed') return false;
  return (student.trainingStatus ?? 'active') === 'active';
}

export function isStudentArchivedOrPassed(
  student: Pick<StudentDto, 'isActive' | 'studentStatus' | 'practicalExamStatus' | 'trainingStatus'>,
): boolean {
  if (student.trainingStatus === 'archived' || student.trainingStatus === 'passed') return true;
  if (student.practicalExamStatus === 'passed') return true;
  if (!student.isActive || student.studentStatus === 'completed') return true;
  return false;
}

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

  return {
    enforceFahrlgLimit: Boolean(enforce),
    maxDailyPracticalMinutes: clampedMax,
    fahrlgEnforcementMode: mode,
    countPracticalExamsIn495Limit:
      school?.countPracticalExamsIn495Limit ??
      DEFAULT_FAHRLG_COMPLIANCE_CONFIG.countPracticalExamsIn495Limit,
    mandatoryBreakAfterMinutes: Math.max(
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
    ),
    mandatoryBreakDurationMinutes: Math.max(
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
    ),
    mandatoryBreakLongAfterMinutes: Math.max(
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
    ),
    mandatoryBreakLongDurationMinutes: Math.max(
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
    ),
  };
}

export interface ClientFahrlgRideInput {
  id?: string;
  instructorId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin?: number;
  category?: RideCategory | string | null;
  status: LessonStatus;
  isWarmUp?: boolean;
}

export function doesRideCountTowardFahrlgLimit(
  ride: Pick<ClientFahrlgRideInput, 'status' | 'category'>,
  config: FahrlgComplianceConfig,
): boolean {
  if (!isRideActiveStatus(ride.status)) return false;
  if ((ride.category ?? 'regular') === 'practical_exam') {
    return config.countPracticalExamsIn495Limit;
  }
  return true;
}

export function evaluateInstructorDayFahrlg(params: {
  instructorId: string;
  date: string;
  rides: ClientFahrlgRideInput[];
  config?: FahrlgComplianceConfig | null;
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
      const dur =
        typeof r.durationMin === 'number' && Number.isFinite(r.durationMin) && r.durationMin > 0
          ? Math.round(r.durationMin)
          : hasTimes
            ? Math.max(0, timeToMinutes(r.endTime) - startMin)
            : 0;
      const endMin = hasTimes ? Math.max(startMin, timeToMinutes(r.endTime)) : startMin + dur;
      return { ...r, startMin, endMin, dur };
    })
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  let practicalMinutes = 0;
  let examMinutes = 0;
  let warmUpMinutes = 0;

  for (const r of counted) {
    practicalMinutes += r.dur;
    if ((r.category ?? 'regular') === 'practical_exam') examMinutes += r.dur;
    if (r.isWarmUp) warmUpMinutes += r.dur;
  }

  let qualifyingBreakMinutes = 0;
  let longestBreakMinutes = 0;
  let maxConsecutiveMinutes = 0;

  if (counted.length > 0) {
    let chainEnd = counted[0].endMin;
    let currentStretch = counted[0].dur;

    for (let i = 1; i < counted.length; i += 1) {
      const cur = counted[i];
      const gap = cur.startMin - chainEnd;
      if (gap >= 15) {
        qualifyingBreakMinutes += gap;
        if (gap > longestBreakMinutes) longestBreakMinutes = gap;
        if (currentStretch > maxConsecutiveMinutes) maxConsecutiveMinutes = currentStretch;
        currentStretch = cur.dur;
      } else {
        currentStretch += cur.dur;
      }
      if (cur.endMin > chainEnd) chainEnd = cur.endMin;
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
      `§ 28 FahrlG-Tageslimit überschritten am ${formatDateDe(params.date)}: ${practicalMinutes} / ${maxDaily} Min. (${practicalUnits} EH; +${exceededByMinutes} Min. drüber).`,
    );
  }
  if (breakViolation) {
    warnings.push(
      `ArbZG-Pausenhinweis am ${formatDateDe(params.date)}: Bei ${practicalMinutes} Min. Tagesunterricht ${
        totalBreakDeficit
          ? `nur ${qualifyingBreakMinutes} Min. qualifizierte Pause (mind. ${requiredBreakMinutes} Min. ab > ${config.mandatoryBreakAfterMinutes} Min.)`
          : `${maxConsecutiveMinutes} Min. ohne mindestens 15 Min. Pause`
      }.`,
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
