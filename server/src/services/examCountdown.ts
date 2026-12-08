import type {
  BlockedPeriodDto,
  BranchDto,
  ExamCountdownSummaryDto,
  ExamReadinessStatus,
  PlannedRideDto,
  PracticalExamStatus,
  StudentDto,
  WorkRulesDto,
} from '../types.js';
import {
  calculateDarknessWindow,
  resolveSchoolDarknessOptions,
} from './darkness.js';
import {
  addDays,
  berlinLocalToUtcDate,
  formatDateDe,
  getWeekday,
  getWeekdayNumber,
  isValidIsoDate,
  isValidTime,
  normalizePgTime,
  timeToMinutes,
  todayBerlinIso,
} from './dateUtils.js';
import { isDateBlocked } from './holidays.js';
import { getRequiredSpecialUnits, isRideActiveStatus } from './trainingRules.js';
import { getRideUnitsCount } from './vehicles.js';

const berlinDatePartFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const berlinTimePartFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function diffCalendarDaysIso(fromIso: string, toIso: string): number {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) return 0;
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

export function extractBerlinDateAndTime(
  rawDate: Date | string | null | undefined,
  hasTime?: boolean | null,
): { examDateIso: string | null; examTime: string | null } {
  if (!rawDate) {
    return { examDateIso: null, examTime: null };
  }
  if (typeof rawDate === 'string') {
    const trimmed = rawDate.trim();
    if (!trimmed) return { examDateIso: null, examTime: null };
    if (isValidIsoDate(trimmed)) {
      return { examDateIso: trimmed, examTime: null };
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return { examDateIso: null, examTime: null };
    }
    const dateIso = berlinDatePartFormatter.format(parsed);
    const rawTime = berlinTimePartFormatter.format(parsed);
    const timeStr = hasTime ? (rawTime === '24:00' ? '00:00' : rawTime) : null;
    return { examDateIso: dateIso, examTime: timeStr };
  }
  if (Number.isNaN(rawDate.getTime())) {
    return { examDateIso: null, examTime: null };
  }
  const dateIso = berlinDatePartFormatter.format(rawDate);
  const rawTime = berlinTimePartFormatter.format(rawDate);
  const timeStr = hasTime ? (rawTime === '24:00' ? '00:00' : rawTime) : null;
  return { examDateIso: dateIso, examTime: timeStr };
}

export function parseBerlinExamDateTime(
  dateInput: string | null | undefined,
  timeInput?: string | null,
): { timestamp: Date | null; hasTime: boolean; dateIso: string | null; timeStr: string | null } {
  const cleanDate = dateInput?.trim() ?? '';
  if (!cleanDate) {
    return { timestamp: null, hasTime: false, dateIso: null, timeStr: null };
  }
  const cleanTime = timeInput?.trim() ? normalizePgTime(timeInput.trim()) : '';

  if (isValidIsoDate(cleanDate)) {
    if (cleanTime && isValidTime(cleanTime)) {
      const ts = berlinLocalToUtcDate(cleanDate, cleanTime);
      return {
        timestamp: ts,
        hasTime: Boolean(ts),
        dateIso: cleanDate,
        timeStr: cleanTime,
      };
    }
    const noonTs = berlinLocalToUtcDate(cleanDate, '12:00');
    return {
      timestamp: noonTs,
      hasTime: false,
      dateIso: cleanDate,
      timeStr: null,
    };
  }

  const parsed = new Date(cleanDate);
  if (Number.isNaN(parsed.getTime())) {
    return { timestamp: null, hasTime: false, dateIso: null, timeStr: null };
  }
  const extracted = extractBerlinDateAndTime(parsed, true);
  if (cleanTime && isValidTime(cleanTime) && extracted.examDateIso) {
    return {
      timestamp: berlinLocalToUtcDate(extracted.examDateIso, cleanTime),
      hasTime: true,
      dateIso: extracted.examDateIso,
      timeStr: cleanTime,
    };
  }
  return {
    timestamp: parsed,
    hasTime: cleanDate.includes('T'),
    dateIso: extracted.examDateIso,
    timeStr: cleanDate.includes('T') ? extracted.examTime : null,
  };
}

interface TimeInterval {
  start: number;
  end: number;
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

export interface ComputeExamCountdownInput {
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
    | 'practicalExamHasTime'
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

export function computeStudentExamCountdown(
  input: ComputeExamCountdownInput,
): ExamCountdownSummaryDto | null {
  const { student, schoolLessons, workRules, blockedPeriods, branches } = input;
  const todayIso = input.todayIso ?? todayBerlinIso();
  const examStatus: PracticalExamStatus = student.practicalExamStatus ?? 'none';

  const { examDateIso, examTime } = extractBerlinDateAndTime(
    student.practicalExamDate ?? null,
    student.practicalExamHasTime ?? Boolean(student.practicalExamTime),
  );
  const resolvedExamTime =
    student.practicalExamTime && isValidTime(student.practicalExamTime)
      ? normalizePgTime(student.practicalExamTime)
      : examTime;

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
      .filter((l) => l.category === 'practical_exam' && l.date >= todayIso)
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;

  const futureTrainingRides = studentLessons.filter(
    (l) =>
      l.category !== 'practical_exam' &&
      l.status !== 'completed' &&
      l.date >= todayIso &&
      (!examDateIso || l.date <= examDateIso),
  );

  let futurePlannedUnits = 0;
  let futurePlannedNightUnits = 0;
  for (const ride of futureTrainingRides) {
    const units = getRideUnitsCount(ride, student, workRules.defaultLessonDurationMin);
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
      ? addDays(student.practicalExamFailedAt || todayIso, 14)
      : null;
  const failedRetakeRemainingDays =
    failedRetakeEarliestDateIso !== null
      ? Math.max(0, diffCalendarDaysIso(todayIso, failedRetakeEarliestDateIso))
      : null;

  if (examStatus === 'passed') {
    return {
      examDateIso,
      examTime: resolvedExamTime,
      examStatus,
      daysUntilExam: examDateIso ? diffCalendarDaysIso(todayIso, examDateIso) : null,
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
    const baseReasons: string[] = [];
    if (examStatus === 'failed' && failedRetakeEarliestDateIso) {
      baseReasons.push(
        failedRetakeRemainingDays && failedRetakeRemainingDays > 0
          ? `Gesetzliche 14-Tage-Sperrfrist aktiv: Wiederholungsprüfung frühestens ab ${formatDateDe(
              failedRetakeEarliestDateIso,
            )} (in ${failedRetakeRemainingDays} Tagen).`
          : `14-Tage-Sperrfrist abgelaufen (seit ${formatDateDe(
              failedRetakeEarliestDateIso,
            )} wieder zur Prüfung anmeldbar).`,
      );
    } else {
      baseReasons.push('Noch kein Prüfungstermin hinterlegt.');
    }

    return {
      examDateIso,
      examTime: resolvedExamTime,
      examStatus,
      daysUntilExam: examDateIso ? diffCalendarDaysIso(todayIso, examDateIso) : null,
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
      reasons: baseReasons,
      failedRetakeEarliestDateIso,
      failedRetakeRemainingDays,
      examCalendarRideId: examCalendarRide?.id ?? null,
    };
  }

  const daysUntilExam = diffCalendarDaysIso(todayIso, examDateIso);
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
    const d = addDays(todayIso, i);
    const blk = isDateBlocked(d, workRules.federalState, blockedPeriods);
    if (blk.blocked) {
      blockedCalendarDays += 1;
      continue;
    }

    const dayCfg = getEffectiveInstructorDay(workRules, d);
    if (!dayCfg.enabled || dayCfg.endMin <= dayCfg.startMin) {
      continue;
    }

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

    // Full-day student exclusion eliminates the entire training day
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
      const darkWin = calculateDarknessWindow(
        d,
        refLat,
        refLng,
        resolveSchoolDarknessOptions(null),
      );
      const nightIv = darkWin.nightWindows.map((w) => ({
        start: timeToMinutes(w.startTime),
        end: timeToMinutes(w.endTime),
      }));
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
      nightDriveWarning = `Nachtfahrt-Engpass: Noch ${remainingUnplannedNightUnits} Nachtfahrten offen, aber bis zum Puffer-Stichtag nur ${possibleNightEveningsUntilExam} Abend(e) (${possibleNightUnitsUntilExam} Einheiten) innerhalb der Dämmerungs-/Dunkelheitsfenster verfügbar.`;
    } else if (
      possibleNightEveningsUntilExam <= Math.ceil(remainingUnplannedNightUnits / 2) + 1
    ) {
      nightDriveWarning = `Knappe Dunkelfenster: ${remainingUnplannedNightUnits} Nachtfahrten offen bei nur ${possibleNightEveningsUntilExam} verbleibenden Abenden mit Überschneidung bis zur Prüfung.`;
    }
  }

  const reasons: string[] = [];
  let readinessStatus: ExamReadinessStatus = 'on_track';

  if (daysUntilExam < 0) {
    readinessStatus = totalRemainingUnits > 0 ? 'critical_bottleneck' : 'tight';
    reasons.push(
      `Prüfungstermin (${formatDateDe(examDateIso)}) liegt in der Vergangenheit – bitte Status aktualisieren.`,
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
        `Keine freien Trainingstage mehr vor dem Puffer-Stichtag (${formatDateDe(
          effectiveCutoffDateIso,
        )}) trotz ${totalRemainingUnits} offener Einheiten.`,
      );
    }
    if (capacityBottleneck) {
      reasons.push(
        `Zu wenig Schüler-Zeitfenster: Nur für ${availableCapacityUnitsUntilExam} von ${totalRemainingUnits} offenen Einheiten ist Zeit hinterlegt.`,
      );
    }
    if (extremeWeeklyLoad) {
      reasons.push(
        `Sehr hoher Soll-Takt erforderlich (${requiredUnitsPerWeek.toFixed(1).replace('.', ',')} Std./Woche > 6 Std./Woche).`,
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
          `Knappe Zeitfenster-Reserve (${availableCapacityUnitsUntilExam} mögliche Einheiten für ${totalRemainingUnits} offene, Faktor ${availabilityCoverageRatio?.toFixed(2).replace('.', ',')}x).`,
        );
      }
      if (nightDriveWarning) {
        reasons.push(nightDriveWarning);
      }
      if (paceExceedsDesired || tightRatio || nightDriveWarning) {
        readinessStatus = 'tight';
      }
    }

    if (!hasAvailabilitySlots && readinessStatus !== 'critical_bottleneck') {
      reasons.push('Noch keine konkreten Schüler-Zeitfenster hinterlegt – Engpassprüfung nutzt Arbeitszeiten.');
    }
  } else {
    reasons.push(
      `Alle benötigten Sonderfahrten und geschätzten Reststunden sind absolviert bzw. bereits eingeplant (${daysUntilExam >= 0 ? `noch ${daysUntilExam} Tage` : 'abgelaufen'}).`,
    );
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
