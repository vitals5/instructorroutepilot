import type {
  BlockedPeriodDto,
  BranchDto,
  PlannedRideDto,
  StudentDto,
  ValidationIssue,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import {
  formatDateDe,
  getWeekday,
  getWeekdayNumber,
  isValidIsoDate,
  isValidTime,
  rangesOverlap,
  timeToMinutes,
  WEEKDAY_LABELS_SHORT,
} from './dateUtils.js';
import { isDateBlocked } from './holidays.js';
import { resolveRequiredVehicle } from './vehicles.js';

export interface ValidationContext {
  branches: BranchDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  rangeStart?: string;
  rangeEnd?: string;
}

export function isStudentAvailableForWindow(
  student: StudentDto,
  date: string,
  startMin: number,
  endMin: number,
): { available: boolean; reason?: string } {
  const weekday = getWeekday(date);
  const weekdayNum = getWeekdayNumber(date);

  const positiveSlots = student.availabilities.filter((a) => !a.isExclusion);
  if (positiveSlots.length > 0) {
    const specificDateSlots = positiveSlots.filter((a) => a.specificDate === date);
    const weekdaySlots = positiveSlots.filter(
      (a) => a.specificDate === null && a.dayOfWeek === weekdayNum,
    );
    const applicableSlots = [...specificDateSlots, ...weekdaySlots];

    if (applicableSlots.length === 0) {
      return {
        available: false,
        reason: `${student.fullName} hat am ${WEEKDAY_LABELS_SHORT[weekday]} (${formatDateDe(
          date,
        )}) kein verfügbares Zeitfenster eingetragen.`,
      };
    }

    const fitsSlot = applicableSlots.some(
      (slot) =>
        startMin >= timeToMinutes(slot.startTime) &&
        endMin <= timeToMinutes(slot.endTime),
    );
    if (!fitsSlot) {
      const slotDesc = applicableSlots
        .map((s) => `${s.startTime}–${s.endTime}`)
        .join(', ');
      return {
        available: false,
        reason: `${student.fullName} ist am ${WEEKDAY_LABELS_SHORT[weekday]} nur um ${slotDesc} verfügbar.`,
      };
    }
  }

  const exclusions = student.availabilities.filter((a) => a.isExclusion);
  for (const excl of exclusions) {
    const applies =
      (excl.specificDate !== null && excl.specificDate === date) ||
      (excl.specificDate === null && excl.dayOfWeek === weekdayNum);
    if (
      applies &&
      rangesOverlap(
        startMin,
        endMin,
        timeToMinutes(excl.startTime),
        timeToMinutes(excl.endTime),
      )
    ) {
      return {
        available: false,
        reason: `${student.fullName} hat eine Ausschlusszeit (${excl.startTime}–${excl.endTime}).`,
      };
    }
  }

  return { available: true };
}

function getEffectiveDayWindow(
  rules: WorkRulesDto,
  date: string,
): { enabled: boolean; start: string; end: string } {
  const weekday = getWeekday(date);
  const weekdayNum = getWeekdayNumber(date);
  const sched = rules.daySchedules?.[weekday];
  if (sched) {
    return sched;
  }
  return {
    enabled: rules.activeDays.includes(weekdayNum),
    start: rules.startTime,
    end: rules.endTime,
  };
}

export function validateLessonAgainstRules(
  lesson: PlannedRideDto,
  otherLessons: PlannedRideDto[],
  context: ValidationContext,
  studentLessonNumber?: number,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  const pushIssue = (
    severity: 'error' | 'warning',
    code: string,
    message: string,
  ): void => {
    issues.push({
      id: `${code}_${lesson.id}_${issues.length}`,
      severity,
      code,
      lessonId: lesson.id,
      date: lesson.date,
      message,
    });
  };

  if (lesson.status === 'cancelled') {
    return issues;
  }

  const student = context.students.find((s) => s.id === lesson.studentId);
  if (!student) {
    pushIssue('error', 'UNKNOWN_STUDENT', `Unbekannter Fahrschüler (${lesson.studentId}).`);
  } else if ((student.studentStatus !== 'active' || !student.isActive) && lesson.source !== 'manual') {
    pushIssue(
      'warning',
      'INACTIVE_STUDENT',
      `Fahrschüler ${student.fullName} ist aktuell nicht aktiv.`,
    );
  }

  if (!isValidIsoDate(lesson.date)) {
    pushIssue('error', 'INVALID_DATE', `Ungültiges Datum: ${lesson.date}.`);
    return issues;
  }

  if (!isValidTime(lesson.startTime) || !isValidTime(lesson.endTime)) {
    pushIssue(
      'error',
      'INVALID_TIME_RANGE',
      `Ungültiges Zeitformat (${lesson.startTime}–${lesson.endTime}).`,
    );
    return issues;
  }

  const startMin = timeToMinutes(lesson.startTime);
  const endMin = timeToMinutes(lesson.endTime);
  if (endMin <= startMin) {
    pushIssue(
      'error',
      'INVALID_TIME_RANGE',
      `Endzeit (${lesson.endTime}) muss nach der Startzeit (${lesson.startTime}) liegen.`,
    );
    return issues;
  }

  if (
    context.rangeStart &&
    context.rangeEnd &&
    (lesson.date < context.rangeStart || lesson.date > context.rangeEnd)
  ) {
    pushIssue(
      'error',
      'OUTSIDE_PLAN_RANGE',
      `Datum ${formatDateDe(lesson.date)} liegt außerhalb des Planungszeitraums.`,
    );
  }

  const blockInfo = isDateBlocked(
    lesson.date,
    context.workRules.federalState,
    context.blockedPeriods,
  );
  if (blockInfo.blocked) {
    pushIssue(
      'error',
      blockInfo.reasonType === 'holiday' ? 'HOLIDAY_CONFLICT' : 'ABSENCE_CONFLICT',
      `${formatDateDe(lesson.date)} ist blockiert (${blockInfo.label}).`,
    );
  }

  const dayWin = getEffectiveDayWindow(context.workRules, lesson.date);
  const weekday = getWeekday(lesson.date);
  if (!dayWin.enabled) {
    pushIssue(
      'error',
      'OUTSIDE_WORKING_HOURS',
      `${WEEKDAY_LABELS_SHORT[weekday]} (${formatDateDe(lesson.date)}) ist arbeitsfrei.`,
    );
  } else {
    const workStart = timeToMinutes(dayWin.start);
    const workEnd = timeToMinutes(dayWin.end);
    if (startMin < workStart || endMin > workEnd) {
      pushIssue(
        'error',
        'OUTSIDE_WORKING_HOURS',
        `${lesson.startTime}–${lesson.endTime} liegt außerhalb des Arbeitszeitkorridors (${dayWin.start}–${dayWin.end}).`,
      );
    }
  }

  if (student) {
    const availCheck = isStudentAvailableForWindow(student, lesson.date, startMin, endMin);
    if (!availCheck.available && availCheck.reason) {
      pushIssue(
        'error',
        availCheck.reason.includes('Ausschlusszeit')
          ? 'STUDENT_EXCLUSION'
          : 'STUDENT_UNAVAILABLE',
        availCheck.reason,
      );
    }

    const expectedVehicle = resolveRequiredVehicle({
      student,
      lessonNumber: studentLessonNumber,
      vehicles: context.vehicles,
      rules: context.workRules,
    });

    if (lesson.transmission !== expectedVehicle.transmission) {
      pushIssue(
        lesson.source === 'ai' ? 'error' : 'warning',
        'TRANSMISSION_MISMATCH',
        `Fahrt für ${student.fullName} nutzt ${
          lesson.transmission === 'manual' ? 'Schalter' : 'Automatik'
        }, erwartet wird aber ${
          expectedVehicle.transmission === 'manual' ? 'Schalter' : 'Automatik'
        } (${expectedVehicle.reason}).`,
      );
    }
  }

  if (lesson.vehicleId) {
    const vehicle = context.vehicles.find((v) => v.id === lesson.vehicleId);
    if (vehicle && vehicle.transmission !== lesson.transmission) {
      pushIssue(
        'error',
        'VEHICLE_TRANSMISSION_CONFLICT',
        `Fahrzeug ${vehicle.code} hat Getriebe ${vehicle.transmission}, nicht ${lesson.transmission}.`,
      );
    }
  }

  const sameDayActive = otherLessons.filter(
    (other) =>
      other.id !== lesson.id &&
      other.date === lesson.date &&
      other.status !== 'cancelled' &&
      isValidTime(other.startTime) &&
      isValidTime(other.endTime),
  );

  for (const other of sameDayActive) {
    const otherStart = timeToMinutes(other.startTime);
    const otherEnd = timeToMinutes(other.endTime);
    if (rangesOverlap(startMin, endMin, otherStart, otherEnd)) {
      const otherStudent = context.students.find((s) => s.id === other.studentId);
      pushIssue(
        'error',
        'TIME_OVERLAP',
        `Zeitüberschneidung am ${formatDateDe(lesson.date)}: ${lesson.startTime}–${
          lesson.endTime
        } kollidiert mit ${otherStudent?.fullName ?? other.studentId} (${other.startTime}–${
          other.endTime
        }).`,
      );
    }
  }

  // Check directly preceding and following lessons for buffer & vehicle-switch buffer
  const sortedBefore = sameDayActive
    .filter((o) => timeToMinutes(o.endTime) <= startMin)
    .sort((a, b) => timeToMinutes(b.endTime) - timeToMinutes(a.endTime));
  const prev = sortedBefore[0];
  if (prev) {
    const gap = startMin - timeToMinutes(prev.endTime);
    const isVehicleSwitch =
      prev.transmission !== lesson.transmission ||
      (prev.vehicleId && lesson.vehicleId && prev.vehicleId !== lesson.vehicleId);

    if (isVehicleSwitch && gap < context.workRules.vehicleSwitchBufferMinutes) {
      pushIssue(
        lesson.source === 'ai' ? 'error' : 'warning',
        'INSUFFICIENT_VEHICLE_SWITCH_BUFFER',
        `Fahrzeug-/Getriebewechsel (${prev.vehicleCode} -> ${lesson.vehicleCode}) vor ${
          lesson.startTime
        } hat nur ${gap} Min. Puffer (benötigt: ${
          context.workRules.vehicleSwitchBufferMinutes
        } Min.).`,
      );
    } else if (gap < context.workRules.bufferMinutes) {
      pushIssue(
        'warning',
        'INSUFFICIENT_BUFFER',
        `Nur ${gap} Min. Pause vor ${lesson.startTime} (empfohlen: ${context.workRules.bufferMinutes} Min.).`,
      );
    }
  }

  const sortedAfter = sameDayActive
    .filter((o) => timeToMinutes(o.startTime) >= endMin)
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  const next = sortedAfter[0];
  if (next) {
    const gap = timeToMinutes(next.startTime) - endMin;
    const isVehicleSwitch =
      next.transmission !== lesson.transmission ||
      (next.vehicleId && lesson.vehicleId && next.vehicleId !== lesson.vehicleId);

    if (isVehicleSwitch && gap < context.workRules.vehicleSwitchBufferMinutes) {
      pushIssue(
        lesson.source === 'ai' ? 'error' : 'warning',
        'INSUFFICIENT_VEHICLE_SWITCH_BUFFER',
        `Fahrzeug-/Getriebewechsel (${lesson.vehicleCode} -> ${next.vehicleCode}) nach ${
          lesson.endTime
        } hat nur ${gap} Min. Puffer (benötigt: ${
          context.workRules.vehicleSwitchBufferMinutes
        } Min.).`,
      );
    } else if (gap < context.workRules.bufferMinutes) {
      pushIssue(
        'warning',
        'INSUFFICIENT_BUFFER',
        `Nur ${gap} Min. Pause nach ${lesson.endTime} (empfohlen: ${context.workRules.bufferMinutes} Min.).`,
      );
    }
  }

  return issues;
}

export function validateSchedulePlan(
  proposedLessons: PlannedRideDto[],
  lockedOrExistingLessons: PlannedRideDto[],
  context: ValidationContext,
): ValidationIssue[] {
  const combined = [...lockedOrExistingLessons, ...proposedLessons];
  const issues: ValidationIssue[] = [];

  // Track cumulative lesson numbers per student across existing + chronologically ordered proposed
  const sortedProposed = [...proposedLessons].sort((a, b) =>
    `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`),
  );
  const scheduledOffsetByStudent = new Map<string, number>();

  for (const lesson of sortedProposed) {
    const student = context.students.find((s) => s.id === lesson.studentId);
    const offset = scheduledOffsetByStudent.get(lesson.studentId) ?? 0;
    const lessonNum = student ? student.completedLessonsCount + 1 + offset : undefined;
    scheduledOffsetByStudent.set(lesson.studentId, offset + 1);

    issues.push(...validateLessonAgainstRules(lesson, combined, context, lessonNum));
  }

  return issues;
}
