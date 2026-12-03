import type {
  BlockedPeriodDto,
  BranchDto,
  ExamCountdownSummaryDto,
  ExamReadinessStatus,
  PlannedRideDto,
  PracticalExamStatus,
  StudentDto,
  WorkRulesDto,
} from '../types/api';
import {
  addDays,
  formatDateDe,
  getWeekday,
  getWeekdayNumber,
  isValidIsoDate,
  isValidTime,
  timeToMinutes,
  todayIso,
} from './dateUtils';
import { isDateBlocked } from './holidays';
import { getRequiredSpecialUnits, isRideActiveStatus } from './trainingRules';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const ZENITH_OFFICIAL = 90.833;

function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function normalizeHours(hours: number): number {
  const m = hours % 24;
  return m < 0 ? m + 24 : m;
}

function formatBerlinTimeFromUtcHours(isoDate: string, utcHours: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const wholeHours = Math.floor(utcHours);
  const mins = Math.round((utcHours - wholeHours) * 60);
  const utcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) + (wholeHours * 60 + mins) * 60_000;
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(utcMs));
  return formatted === '24:00' ? '00:00' : formatted;
}

function calcSolarEventUtcHours(
  isoDate: string,
  lat: number,
  lng: number,
  event: 'sunrise' | 'sunset',
): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dayOfYear =
    Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
  const lngHour = lng / 15;
  const t = dayOfYear + ((event === 'sunrise' ? 6 : 18) - lngHour) / 24;

  const meanAnomaly = 0.9856 * t - 3.289;
  const trueLng = normalizeDeg(
    meanAnomaly +
      1.916 * Math.sin(meanAnomaly * DEG_TO_RAD) +
      0.02 * Math.sin(2 * meanAnomaly * DEG_TO_RAD) +
      282.634,
  );

  let ra = normalizeDeg(
    RAD_TO_DEG * Math.atan(0.91764 * Math.tan(trueLng * DEG_TO_RAD)),
  );
  const lQuad = Math.floor(trueLng / 90) * 90;
  const raQuad = Math.floor(ra / 90) * 90;
  ra = (ra + (lQuad - raQuad)) / 15;

  const sinDec = 0.39782 * Math.sin(trueLng * DEG_TO_RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH =
    (Math.cos(ZENITH_OFFICIAL * DEG_TO_RAD) - sinDec * Math.sin(lat * DEG_TO_RAD)) /
    (cosDec * Math.cos(lat * DEG_TO_RAD));

  const clampedCosH = Math.max(-1, Math.min(1, cosH));
  const hDeg =
    event === 'sunrise'
      ? 360 - RAD_TO_DEG * Math.acos(clampedCosH)
      : RAD_TO_DEG * Math.acos(clampedCosH);
  const hHours = hDeg / 15;

  const localMeanTime = hHours + ra - 0.06571 * t - 6.622;
  return normalizeHours(localMeanTime - lngHour);
}

function getNightMinutesWindows(
  isoDate: string,
  lat: number,
  lng: number,
  offsetMinutes = 30,
): Array<{ start: number; end: number }> {
  const sunrise = formatBerlinTimeFromUtcHours(
    isoDate,
    calcSolarEventUtcHours(isoDate, lat, lng, 'sunrise'),
  );
  const sunset = formatBerlinTimeFromUtcHours(
    isoDate,
    calcSolarEventUtcHours(isoDate, lat, lng, 'sunset'),
  );
  const morningEnd = Math.max(0, timeToMinutes(sunrise) - offsetMinutes);
  const eveningStart = Math.min(23 * 60 + 59, timeToMinutes(sunset) + offsetMinutes);
  return [
    { start: 0, end: morningEnd },
    { start: eveningStart, end: 23 * 60 + 59 },
  ];
}

export function diffCalendarDaysIso(fromIso: string, toIso: string): number {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) return 0;
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

interface TimeInterval {
  start: number;
  end: number;
}

function mergeIntervals(list: TimeInterval[]): TimeInterval[] {
  if (list.length <= 1) return list.slice();
  const sorted = list.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  const out: TimeInterval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = out[out.length - 1];
    const cur = sorted[i];
    if (cur.start <= prev.end) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

function intersectIntervals(a: TimeInterval[], b: TimeInterval[]): TimeInterval[] {
  const out: TimeInterval[] = [];
  for (const ia of a) {
    for (const ib of b) {
      const s = Math.max(ia.start, ib.start);
      const e = Math.min(ia.end, ib.end);
      if (e > s) out.push({ start: s, end: e });
    }
  }
  return mergeIntervals(out);
}

function subtractIntervals(base: TimeInterval[], minus: TimeInterval[]): TimeInterval[] {
  let result = mergeIntervals(base);
  for (const ex of minus) {
    const next: TimeInterval[] = [];
    for (const iv of result) {
      if (ex.end <= iv.start || ex.start >= iv.end) {
        next.push(iv);
      } else {
        if (ex.start > iv.start) next.push({ start: iv.start, end: ex.start });
        if (ex.end < iv.end) next.push({ start: ex.end, end: iv.end });
      }
    }
    result = next;
  }
  return result;
}

function getEffectiveInstructorDay(
  workRules: WorkRulesDto,
  isoDate: string,
): { enabled: boolean; startMin: number; endMin: number } {
  const wkKey = getWeekday(isoDate);
  const wkNum = getWeekdayNumber(isoDate);
  const sched = workRules.daySchedules?.[wkKey];
  if (sched) {
    return {
      enabled: Boolean(sched.enabled),
      startMin: timeToMinutes(sched.start),
      endMin: timeToMinutes(sched.end),
    };
  }
  return {
    enabled: workRules.activeDays.includes(wkNum),
    startMin: timeToMinutes(workRules.startTime),
    endMin: timeToMinutes(workRules.endTime),
  };
}

export interface ComputeExamCountdownPreviewInput {
  student: Pick<
    StudentDto,
    | 'id'
    | 'licenseClass'
    | 'completedOverlandUnits'
    | 'completedHighwayUnits'
    | 'completedNightUnits'
    | 'completedSpecialUnits'
    | 'desiredLessonsPerWeek'
    | 'lessonDurationMin'
    | 'availabilities'
    | 'practicalExamDate'
    | 'practicalExamTime'
    | 'practicalExamStatus'
    | 'estimatedRemainingRegularUnits'
    | 'examCountdownBufferDays'
    | 'examAutoAdjustWeeklyTarget'
    | 'practicalExamFailedAt'
  >;
  schoolLessons: PlannedRideDto[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  branches: BranchDto[];
  todayIso?: string;
}

export function computeStudentExamCountdownPreview(
  input: ComputeExamCountdownPreviewInput,
): ExamCountdownSummaryDto | null {
  const { student, schoolLessons, workRules, blockedPeriods, branches } = input;
  const currentTodayIso = input.todayIso ?? todayIso();
  const examStatus: PracticalExamStatus = student.practicalExamStatus ?? 'none';
  const rawDate = student.practicalExamDate?.trim() ?? '';
  const examDateIso = isValidIsoDate(rawDate) ? rawDate : null;
  const resolvedExamTime =
    student.practicalExamTime && isValidTime(student.practicalExamTime)
      ? student.practicalExamTime.slice(0, 5)
      : null;

  if (examStatus === 'none' && !examDateIso) {
    return null;
  }

  const reqSpecial = getRequiredSpecialUnits(student.licenseClass);
  const openSpecialUnits = {
    overland: Math.max(0, reqSpecial.overland - (student.completedOverlandUnits ?? 0)),
    highway: Math.max(0, reqSpecial.highway - (student.completedHighwayUnits ?? 0)),
    night: Math.max(0, reqSpecial.night - (student.completedNightUnits ?? 0)),
    specialClass: Math.max(0, reqSpecial.specialClass - (student.completedSpecialUnits ?? 0)),
    total: 0,
  };
  openSpecialUnits.total =
    openSpecialUnits.overland +
    openSpecialUnits.highway +
    openSpecialUnits.night +
    openSpecialUnits.specialClass;

  const estimatedRemainingRegularUnits = Math.max(
    0,
    Math.round(student.estimatedRemainingRegularUnits ?? 0),
  );
  const bufferDays = Math.max(0, Math.round(student.examCountdownBufferDays ?? 2));
  const desiredLessonsPerWeek = Math.max(0, Math.round(student.desiredLessonsPerWeek ?? 0));

  const studentLessons = schoolLessons.filter(
    (l) => l.studentId === student.id && isRideActiveStatus(l.status),
  );
  const examCalendarRide =
    studentLessons
      .filter((l) => l.category === 'practical_exam' && l.date >= currentTodayIso)
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;

  const futureTrainingRides = studentLessons.filter(
    (l) =>
      l.category !== 'practical_exam' &&
      l.status !== 'completed' &&
      l.date >= currentTodayIso &&
      (!examDateIso || l.date <= examDateIso),
  );

  const unitMin = student.lessonDurationMin || workRules.defaultLessonDurationMin || 45;
  let futurePlannedUnits = 0;
  let futurePlannedNightUnits = 0;
  for (const ride of futureTrainingRides) {
    const dur = Math.max(45, ride.durationMin || unitMin);
    const units = Math.max(1, Math.round(dur / 45));
    futurePlannedUnits += units;
    if (ride.category === 'night') {
      futurePlannedNightUnits += units;
    }
  }

  const totalRemainingUnits = Math.max(
    0,
    openSpecialUnits.total + estimatedRemainingRegularUnits - futurePlannedUnits,
  );

  const failedRetakeEarliestDateIso =
    examStatus === 'failed'
      ? addDays(student.practicalExamFailedAt || currentTodayIso, 14)
      : null;
  const failedRetakeRemainingDays =
    failedRetakeEarliestDateIso !== null
      ? Math.max(0, diffCalendarDaysIso(currentTodayIso, failedRetakeEarliestDateIso))
      : null;

  if (examStatus === 'passed') {
    return {
      examDateIso,
      examTime: resolvedExamTime,
      examStatus,
      daysUntilExam: examDateIso ? diffCalendarDaysIso(currentTodayIso, examDateIso) : null,
      bufferDays,
      effectiveCutoffDateIso: examDateIso ? addDays(examDateIso, -bufferDays) : null,
      effectiveTrainingDays: 0,
      remainingWeeks: 0,
      openSpecialUnits: { overland: 0, highway: 0, night: 0, specialClass: 0, total: 0 },
      estimatedRemainingRegularUnits: 0,
      futurePlannedUnits: 0,
      totalRemainingUnits: 0,
      requiredUnitsPerWeek: 0,
      desiredLessonsPerWeek,
      effectiveWeeklyTarget: desiredLessonsPerWeek,
      recommendedWeeklyTarget: desiredLessonsPerWeek,
      paceExceedsDesired: false,
      hasAvailabilitySlots: student.availabilities.some((a) => !a.isExclusion),
      availableCapacityUnitsUntilExam: null,
      availabilityCoverageRatio: null,
      openNightUnits: 0,
      possibleNightEveningsUntilExam: null,
      nightDriveWarning: null,
      readinessStatus: 'on_track',
      reasons: ['Praktische Prüfung bestanden.'],
      failedRetakeEarliestDateIso: null,
      failedRetakeRemainingDays: null,
      examCalendarRideId: examCalendarRide?.id ?? null,
    };
  }

  if (examStatus === 'failed' || !examDateIso) {
    return {
      examDateIso,
      examTime: resolvedExamTime,
      examStatus,
      daysUntilExam: examDateIso ? diffCalendarDaysIso(currentTodayIso, examDateIso) : null,
      bufferDays,
      effectiveCutoffDateIso: examDateIso ? addDays(examDateIso, -bufferDays) : null,
      effectiveTrainingDays: 0,
      remainingWeeks: 0.5,
      openSpecialUnits,
      estimatedRemainingRegularUnits,
      futurePlannedUnits,
      totalRemainingUnits,
      requiredUnitsPerWeek: 0,
      desiredLessonsPerWeek,
      effectiveWeeklyTarget: desiredLessonsPerWeek,
      recommendedWeeklyTarget: desiredLessonsPerWeek,
      paceExceedsDesired: false,
      hasAvailabilitySlots: student.availabilities.some((a) => !a.isExclusion),
      availableCapacityUnitsUntilExam: null,
      availabilityCoverageRatio: null,
      openNightUnits: Math.max(0, openSpecialUnits.night - futurePlannedNightUnits),
      possibleNightEveningsUntilExam: null,
      nightDriveWarning: null,
      readinessStatus: examStatus === 'failed' ? 'tight' : 'on_track',
      reasons:
        examStatus === 'failed' && failedRetakeEarliestDateIso
          ? [
              `Gesetzliche 14-Tage-Sperrfrist: Wiederholungsprüfung frühestens ab ${formatDateDe(
                failedRetakeEarliestDateIso,
              )}.`,
            ]
          : ['Noch kein Prüfungstermin hinterlegt.'],
      failedRetakeEarliestDateIso,
      failedRetakeRemainingDays,
      examCalendarRideId: examCalendarRide?.id ?? null,
    };
  }

  const daysUntilExam = diffCalendarDaysIso(currentTodayIso, examDateIso);
  const effectiveCutoffDateIso = addDays(examDateIso, -bufferDays);
  const rawDaysUntilCutoff = Math.max(0, daysUntilExam - bufferDays);
  const maxIterDays = Math.min(rawDaysUntilCutoff, 180);

  const positiveSlots = student.availabilities.filter((a) => !a.isExclusion);
  const exclusions = student.availabilities.filter((a) => a.isExclusion);
  const hasAvailabilitySlots = positiveSlots.length > 0;

  const refBranch =
    branches.find((b) => b.isDefaultStart && b.lat !== null && b.lng !== null) ??
    branches.find((b) => b.isActive && b.lat !== null && b.lng !== null) ??
    branches.find((b) => b.lat !== null && b.lng !== null);
  const refLat = refBranch?.lat ?? 51.1657;
  const refLng = refBranch?.lng ?? 10.4515;

  const remainingUnplannedNightUnits = Math.max(
    0,
    openSpecialUnits.night - futurePlannedNightUnits,
  );

  let blockedCalendarDays = 0;
  let effectiveTrainingDays = 0;
  let capacityUnits = 0;
  let possibleNightEveningsUntilExam = 0;
  let possibleNightUnitsUntilExam = 0;

  for (let i = 0; i < maxIterDays; i += 1) {
    const d = addDays(currentTodayIso, i);
    const blk = isDateBlocked(d, workRules.federalState, blockedPeriods);
    if (blk.blocked) {
      blockedCalendarDays += 1;
      continue;
    }
    const dayCfg = getEffectiveInstructorDay(workRules, d);
    if (!dayCfg.enabled || dayCfg.endMin <= dayCfg.startMin) continue;

    const wkNum = getWeekdayNumber(d);
    const dayExclusions: TimeInterval[] = exclusions
      .filter(
        (ex) =>
          (ex.specificDate !== null && ex.specificDate === d) ||
          (ex.specificDate === null && ex.dayOfWeek === wkNum),
      )
      .map((ex) => ({
        start: timeToMinutes(ex.startTime),
        end: timeToMinutes(ex.endTime),
      }));

    const instDuration = Math.max(45, dayCfg.endMin - dayCfg.startMin);
    const coveredByExclusion = intersectIntervals(
      [{ start: dayCfg.startMin, end: dayCfg.endMin }],
      dayExclusions,
    ).reduce((sum, iv) => sum + (iv.end - iv.start), 0);
    if (coveredByExclusion >= instDuration - 30) {
      blockedCalendarDays += 1;
      continue;
    }

    let candidateWindows: TimeInterval[] = [{ start: dayCfg.startMin, end: dayCfg.endMin }];
    if (hasAvailabilitySlots) {
      const stuDaySlots: TimeInterval[] = positiveSlots
        .filter(
          (a) =>
            a.specificDate === d || (a.specificDate === null && a.dayOfWeek === wkNum),
        )
        .map((a) => ({
          start: timeToMinutes(a.startTime),
          end: timeToMinutes(a.endTime),
        }));
      candidateWindows = intersectIntervals(candidateWindows, stuDaySlots);
    }

    const bookedRidesOnDay: TimeInterval[] = futureTrainingRides
      .filter((r) => r.date === d)
      .map((r) => ({
        start: timeToMinutes(r.startTime),
        end: timeToMinutes(r.endTime),
      }));

    const freeWindows = subtractIntervals(candidateWindows, [
      ...dayExclusions,
      ...bookedRidesOnDay,
    ]);

    const dayRawUnits = freeWindows.reduce(
      (sum, iv) => sum + Math.floor((iv.end - iv.start) / 45),
      0,
    );
    if (dayRawUnits > 0) {
      effectiveTrainingDays += 1;
      capacityUnits += Math.min(4, dayRawUnits);
    }

    if (remainingUnplannedNightUnits > 0 && freeWindows.length > 0) {
      const nightIv = getNightMinutesWindows(d, refLat, refLng, 30);
      const darkFree = intersectIntervals(freeWindows, nightIv);
      const darkUnitsToday = darkFree.reduce(
        (sum, iv) => sum + Math.floor((iv.end - iv.start) / 45),
        0,
      );
      if (darkUnitsToday > 0) {
        possibleNightEveningsUntilExam += 1;
        possibleNightUnitsUntilExam += Math.min(3, darkUnitsToday);
      }
    }
  }

  const effectiveCalendarDays = Math.max(0, rawDaysUntilCutoff - blockedCalendarDays);
  const rawRemainingWeeks = Math.max(effectiveCalendarDays / 7, 0.5);
  const remainingWeeks = Math.round(rawRemainingWeeks * 100) / 100;

  const requiredUnitsPerWeek =
    totalRemainingUnits === 0
      ? 0
      : Math.ceil((totalRemainingUnits / rawRemainingWeeks) * 10) / 10;
  const recommendedWeeklyTarget = Math.max(
    desiredLessonsPerWeek,
    Math.ceil(requiredUnitsPerWeek),
  );
  const effectiveWeeklyTarget = student.examAutoAdjustWeeklyTarget
    ? recommendedWeeklyTarget
    : desiredLessonsPerWeek;
  const paceExceedsDesired = requiredUnitsPerWeek > desiredLessonsPerWeek;

  const availableCapacityUnitsUntilExam = hasAvailabilitySlots ? capacityUnits : null;
  const availabilityCoverageRatio =
    hasAvailabilitySlots && totalRemainingUnits > 0
      ? Math.round((capacityUnits / totalRemainingUnits) * 100) / 100
      : null;

  let nightDriveWarning: string | null = null;
  if (remainingUnplannedNightUnits > 0) {
    if (possibleNightUnitsUntilExam < remainingUnplannedNightUnits) {
      nightDriveWarning = `Nachtfahrt-Engpass: Noch ${remainingUnplannedNightUnits} Nachtfahrten offen, aber bis zum Stichtag nur ${possibleNightEveningsUntilExam} Abend(e) (${possibleNightUnitsUntilExam} Einheiten) in Dunkelfenstern verfügbar.`;
    } else if (
      possibleNightEveningsUntilExam <= Math.ceil(remainingUnplannedNightUnits / 2) + 1
    ) {
      nightDriveWarning = `Knappe Dunkelfenster: ${remainingUnplannedNightUnits} Nachtfahrten offen bei nur ${possibleNightEveningsUntilExam} Abenden vor der Prüfung.`;
    }
  }

  const reasons: string[] = [];
  let readinessStatus: ExamReadinessStatus = 'on_track';

  if (daysUntilExam < 0) {
    readinessStatus = totalRemainingUnits > 0 ? 'critical_bottleneck' : 'tight';
    reasons.push(
      `Prüfungstermin (${formatDateDe(examDateIso)}) liegt in der Vergangenheit.`,
    );
  } else if (totalRemainingUnits > 0) {
    const noTrainingWindowLeft = daysUntilExam <= 0 || effectiveTrainingDays === 0;
    const capacityBottleneck =
      hasAvailabilitySlots &&
      availableCapacityUnitsUntilExam !== null &&
      availableCapacityUnitsUntilExam < totalRemainingUnits;
    const extremeWeeklyLoad = requiredUnitsPerWeek > 6;
    const nightImpossible =
      remainingUnplannedNightUnits > 0 &&
      possibleNightUnitsUntilExam < remainingUnplannedNightUnits;

    if (noTrainingWindowLeft) {
      reasons.push(
        `Keine freien Trainingstage mehr vor dem Stichtag (${formatDateDe(
          effectiveCutoffDateIso,
        )}).`,
      );
    }
    if (capacityBottleneck) {
      reasons.push(
        `Zu wenig Schüler-Zeitfenster (${availableCapacityUnitsUntilExam} von ${totalRemainingUnits} benötigten Einheiten).`,
      );
    }
    if (extremeWeeklyLoad) {
      reasons.push(
        `Sehr hoher Soll-Takt (${requiredUnitsPerWeek.toFixed(1).replace('.', ',')} Std./Wo. > 6 Std./Wo.).`,
      );
    }
    if (nightImpossible && nightDriveWarning) {
      reasons.push(nightDriveWarning);
    }

    if (noTrainingWindowLeft || capacityBottleneck || extremeWeeklyLoad || nightImpossible) {
      readinessStatus = 'critical_bottleneck';
    } else {
      const tightRatio =
        hasAvailabilitySlots &&
        availabilityCoverageRatio !== null &&
        availabilityCoverageRatio <= 1.3;
      if (paceExceedsDesired) {
        reasons.push(
          `Soll-Takt (${requiredUnitsPerWeek.toFixed(1).replace('.', ',')} Std./Wo.) übersteigt Wunsch-Kontingent (${desiredLessonsPerWeek} Std./Wo.).`,
        );
      }
      if (tightRatio) {
        reasons.push(
          `Knappe Zeitfenster-Reserve (${availableCapacityUnitsUntilExam} Einheiten für ${totalRemainingUnits} offene).`,
        );
      }
      if (nightDriveWarning) {
        reasons.push(nightDriveWarning);
      }
      if (paceExceedsDesired || tightRatio || nightDriveWarning) {
        readinessStatus = 'tight';
      }
    }
  } else {
    reasons.push('Alle Sonderfahrten und geschätzten Reststunden sind abgedeckt.');
  }

  return {
    examDateIso,
    examTime: resolvedExamTime,
    examStatus,
    daysUntilExam,
    bufferDays,
    effectiveCutoffDateIso,
    effectiveTrainingDays,
    remainingWeeks,
    openSpecialUnits,
    estimatedRemainingRegularUnits,
    futurePlannedUnits,
    totalRemainingUnits,
    requiredUnitsPerWeek,
    desiredLessonsPerWeek,
    effectiveWeeklyTarget,
    recommendedWeeklyTarget,
    paceExceedsDesired,
    hasAvailabilitySlots,
    availableCapacityUnitsUntilExam,
    availabilityCoverageRatio,
    openNightUnits: remainingUnplannedNightUnits,
    possibleNightEveningsUntilExam:
      remainingUnplannedNightUnits > 0 ? possibleNightEveningsUntilExam : null,
    nightDriveWarning,
    readinessStatus,
    reasons,
    failedRetakeEarliestDateIso,
    failedRetakeRemainingDays,
    examCalendarRideId: examCalendarRide?.id ?? null,
  };
}

export function formatExamCountdownLabel(daysUntilExam: number | null | undefined): string {
  if (daysUntilExam === null || daysUntilExam === undefined) return 'Kein Termin';
  if (daysUntilExam === 0) return 'Heute!';
  if (daysUntilExam === 1) return 'Morgen';
  if (daysUntilExam > 1) return `in ${daysUntilExam} Tagen`;
  const past = Math.abs(daysUntilExam);
  return past === 1 ? 'vor 1 Tag' : `vor ${past} Tagen`;
}
