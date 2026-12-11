import type {
  AiPlanningOptions,
  BlockedPeriodDto,
  BranchDto,
  DarknessWindowDto,
  ExternalStudentBusySlot,
  ExternalVehicleBusySlot,
  FahrlgComplianceConfig,
  PlannedRideDto,
  RideTransmissionType,
  ScheduleTimeBlockDto,
  SchoolHolidayPeriodDto,
  SpecialRideChainConfig,
  StudentDto,
  StudentRideBuddyDto,
  TrafficProfileDto,
  ValidationIssue,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import { isTimeRangeInDarkness } from './darkness.js';
import {
  isAvailabilitySlotActiveOnDate,
  resolveAvailabilityPriority,
} from './availabilityWindows.js';
import {
  formatDateDe,
  getDatesInRange,
  getIsoWeekNumber,
  getWeekday,
  getWeekdayNumber,
  isValidIsoDate,
  isValidTime,
  rangesOverlap,
  timeToMinutes,
  WEEKDAY_LABELS_SHORT,
} from './dateUtils.js';
import {
  branchToLocation,
  estimateLocationTravel,
  estimateLocationTravelWithTraffic,
  type LocationDescriptor,
  type RoadMatrix,
  studentHomeToLocation,
} from './distance.js';
import { isDateBlocked } from './holidays.js';
import { calculateRealisticTravelTime, inferSegmentsFromDistanceDuration } from './trafficProfiles.js';
import {
  evaluateEvVehicleDayChain,
  resolveEvChargingLocation,
} from './evCharging.js';
import {
  getEffectiveMaxBlockUnitsForDate,
  getEffectivePositiveSlotsForDate,
  getEffectiveWeeklyTargetForDates,
} from './intensivePeriods.js';
import {
  DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
  doesRideCountTowardFahrlgLimit,
  evaluateInstructorDayFahrlg,
  getRideEffectiveDurationMin,
} from './fahrlgCompliance.js';
import {
  areActiveRideBuddiesFromMap,
  buildActiveBuddyPairsMap,
} from './rideBuddies.js';
import {
  SCHEDULE_TIME_BLOCK_CATEGORY_LABELS,
  computeEffectiveBlockWindow,
  doesScheduleTimeBlockApplyToInstructor,
} from './scheduleTimeBlocks.js';
import {
  computeRemainingSpecialRideUnits,
  getPreferredUnitsForSpecialCategory,
  isBundledSpecialRideCategory,
  resolveSpecialRideChainConfig,
} from './specialRideChains.js';
import { isRideActiveStatus, RIDE_CATEGORY_LABELS } from './trainingRules.js';
import {
  getRideUnitsCount,
  isBeTrailerMandatoryCategory,
  isEscortPkwVehicleType,
  isMotorcycleLicenseClass,
  isPkwVehicleType,
  matchesPairedVehicleCategory,
  resolveRequiredVehicle,
} from './vehicles.js';

function formatTransmissionLabel(tx: RideTransmissionType): string {
  if (tx === 'automatic') return 'Automatik';
  if (tx === 'mixed') return 'Kombiniert';
  if (tx === 'none') return 'Ohne Getriebe';
  return 'Schalter';
}

export function isSameBranchVehicleSwitch(
  first: PlannedRideDto,
  second: PlannedRideDto,
): boolean {
  if (first.dropoffType !== 'branch' || second.pickupType !== 'branch') {
    return false;
  }
  if (first.branchId && second.branchId && first.branchId === second.branchId) {
    return true;
  }
  if (
    first.dropoffLabel.trim() &&
    second.pickupLabel.trim() &&
    first.dropoffLabel.trim() === second.pickupLabel.trim()
  ) {
    return true;
  }
  return false;
}

export interface ValidationContext {
  branches: BranchDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  rangeStart?: string;
  rangeEnd?: string;
  planningOptions?: AiPlanningOptions;
  fahrlgConfig?: FahrlgComplianceConfig | null;
  specialRideChainConfig?: SpecialRideChainConfig | null;
  darknessWindowsByDate?: Record<string, DarknessWindowDto>;
  targetInstructorId?: string;
  externalVehicleBusySlots?: ExternalVehicleBusySlot[];
  externalStudentBusySlots?: ExternalStudentBusySlot[];
  rideBuddies?: StudentRideBuddyDto[];
  roadMatrix?: RoadMatrix;
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
}

export function estimateHandoverTravelMinutes(params: {
  slot: ExternalVehicleBusySlot;
  slotEnd: 'start' | 'end';
  ride: Pick<
    PlannedRideDto,
    | 'studentId'
    | 'branchId'
    | 'pickupType'
    | 'pickupLabel'
    | 'pickupAddress'
    | 'pickupLat'
    | 'pickupLng'
    | 'dropoffType'
    | 'dropoffLabel'
    | 'dropoffAddress'
    | 'dropoffLat'
    | 'dropoffLng'
  >;
  rideEnd: 'pickup' | 'dropoff';
  branches: BranchDto[];
  students: StudentDto[];
  roadMatrix?: RoadMatrix;
}): number {
  const slotBranchId =
    params.slotEnd === 'end' ? params.slot.dropoffBranchId : params.slot.pickupBranchId;
  const rideType =
    params.rideEnd === 'pickup' ? params.ride.pickupType : params.ride.dropoffType;
  const rideBranchId = rideType === 'branch' ? params.ride.branchId : null;

  if (slotBranchId && rideBranchId && slotBranchId === rideBranchId) {
    return 0;
  }

  const slotBranch = slotBranchId
    ? params.branches.find((b) => b.id === slotBranchId)
    : undefined;
  const slotLoc: LocationDescriptor = slotBranch
    ? branchToLocation(slotBranch)
    : {
        label: params.slot.lastKnownLocationLabel || 'Übergabeort',
        addressText: '',
        postalCode:
          params.slotEnd === 'end'
            ? params.slot.dropoffPostalCode
            : params.slot.pickupPostalCode,
        lat: params.slotEnd === 'end' ? params.slot.dropoffLat : params.slot.pickupLat,
        lng: params.slotEnd === 'end' ? params.slot.dropoffLng : params.slot.pickupLng,
      };

  const stu = params.students.find((s) => s.id === params.ride.studentId);
  const rideBranchObj = rideBranchId
    ? params.branches.find((b) => b.id === rideBranchId)
    : undefined;
  const rideLoc: LocationDescriptor =
    rideType === 'home' && stu
      ? studentHomeToLocation(stu)
      : rideBranchObj
        ? branchToLocation(rideBranchObj)
        : {
            label:
              params.rideEnd === 'pickup'
                ? params.ride.pickupLabel
                : params.ride.dropoffLabel,
            addressText:
              params.rideEnd === 'pickup'
                ? params.ride.pickupAddress
                : params.ride.dropoffAddress,
            lat: params.rideEnd === 'pickup' ? params.ride.pickupLat : params.ride.dropoffLat,
            lng: params.rideEnd === 'pickup' ? params.ride.pickupLng : params.ride.dropoffLng,
          };

  const bothHaveCoords =
    slotLoc.lat != null &&
    slotLoc.lng != null &&
    rideLoc.lat != null &&
    rideLoc.lng != null;
  const bothBranchesDiffer = Boolean(slotBranchId && rideBranchId && slotBranchId !== rideBranchId);
  const bothHavePostal = Boolean(
    (slotLoc.postalCode || slotLoc.addressText.match(/\b\d{5}\b/)) &&
      (rideLoc.postalCode || rideLoc.addressText.match(/\b\d{5}\b/)),
  );

  if (!bothHaveCoords && !bothBranchesDiffer && !bothHavePostal) {
    return 0;
  }

  const est = estimateLocationTravel(slotLoc, rideLoc, params.roadMatrix);
  if (est.km < 0.8 && est.minutes <= 2) {
    return 0;
  }
  return Math.max(5, est.minutes);
}

export function isStudentAvailableForWindow(
  student: StudentDto,
  date: string,
  startMin: number,
  endMin: number,
): { available: boolean; reason?: string } {
  const weekday = getWeekday(date);
  const weekdayNum = getWeekdayNumber(date);

  const {
    slots: applicableSlots,
    fromIntensivePeriod,
    hasAnyConfiguredPositiveSlots,
  } = getEffectivePositiveSlotsForDate(student, date);
  if (hasAnyConfiguredPositiveSlots) {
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
        reason: fromIntensivePeriod
          ? `${student.fullName} ist am ${WEEKDAY_LABELS_SHORT[weekday]} (Intensiv-Zeitraum „${fromIntensivePeriod.title}“) nur um ${slotDesc} verfügbar.`
          : `${student.fullName} ist am ${WEEKDAY_LABELS_SHORT[weekday]} nur um ${slotDesc} verfügbar.`,
      };
    }
  }

  const exclusions = student.availabilities.filter(
    (a) =>
      resolveAvailabilityPriority(a) === 'blocked' &&
      isAvailabilitySlotActiveOnDate(a, date),
  );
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
  studentLessonRange?: number | { from: number; to: number },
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

  if (!isRideActiveStatus(lesson.status)) {
    return issues;
  }

  const category = lesson.category ?? 'regular';
  if (
    lesson.source === 'ai' &&
    context.planningOptions &&
    !context.planningOptions.enabledCategories.includes(category)
  ) {
    pushIssue(
      'error',
      'DISABLED_CATEGORY',
      `Kategorie „${RIDE_CATEGORY_LABELS[category]}“ ist in den Planungs-Optionen deaktiviert.`,
    );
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

  const lessonInstructorId = lesson.instructorId || context.targetInstructorId || '';
  for (const tb of context.scheduleTimeBlocks ?? []) {
    if (tb.blockDate !== lesson.date) continue;
    if (!doesScheduleTimeBlockApplyToInstructor(tb, lessonInstructorId || null)) continue;
    const win = computeEffectiveBlockWindow(tb);
    if (rangesOverlap(startMin, endMin, win.effStartMin, win.effEndMin)) {
      const catLabel = SCHEDULE_TIME_BLOCK_CATEGORY_LABELS[tb.blockCategory] ?? 'Zeitblock';
      const hasBuf = tb.bufferBeforeMin > 0 || tb.bufferAfterMin > 0;
      pushIssue(
        'error',
        'SCHEDULE_TIME_BLOCK_CONFLICT',
        `Kollidiert am ${formatDateDe(lesson.date)} mit ${catLabel} „${tb.title}“ (${tb.startTime}–${tb.endTime}${
          hasBuf ? `, inkl. Puffer ${win.effectiveStartTime}–${win.effectiveEndTime}` : ''
        }).`,
      );
    }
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

  if (category === 'night') {
    const darkWin = context.darknessWindowsByDate?.[lesson.date];
    if (darkWin && !isTimeRangeInDarkness(lesson.startTime, lesson.endTime, darkWin)) {
      pushIssue(
        lesson.source === 'ai' ? 'error' : 'warning',
        'NIGHT_OUTSIDE_DARKNESS',
        `Nachtfahrt am ${formatDateDe(lesson.date)} (${lesson.startTime}–${lesson.endTime}) liegt außerhalb des Dunkelfensters (bis ${darkWin.morningDarkUntil} / ab ${darkWin.eveningDarkFrom}).`,
      );
    }
  }

  let expectedFirst: ReturnType<typeof resolveRequiredVehicle> | undefined;

  if (student) {
    const availCheck = isStudentAvailableForWindow(student, lesson.date, startMin, endMin);
    if (!availCheck.available && availCheck.reason && category !== 'practical_exam') {
      pushIssue(
        'error',
        availCheck.reason.includes('Ausschlusszeit')
          ? 'STUDENT_EXCLUSION'
          : 'STUDENT_UNAVAILABLE',
        availCheck.reason,
      );
    }

    const baseRegular = student.completedRegularUnits ?? student.completedLessonsCount;
    const fromNum =
      typeof studentLessonRange === 'number'
        ? studentLessonRange
        : (studentLessonRange?.from ?? baseRegular + 1);
    const toNum = Math.max(
      fromNum,
      typeof studentLessonRange === 'number'
        ? studentLessonRange
        : (studentLessonRange?.to ?? fromNum),
    );

    const expectedPerUnit = [];
    for (let n = fromNum; n <= toNum; n += 1) {
      expectedPerUnit.push(
        resolveRequiredVehicle({
          student,
          lessonNumber: n,
          vehicles: context.vehicles,
          rules: context.workRules,
          category,
        }),
      );
    }
    expectedFirst = expectedPerUnit[0];
    const hasSplitTransmission = expectedPerUnit.some(
      (item) => item.transmission !== expectedFirst!.transmission,
    );

    const assignedPrimaryVeh = lesson.vehicleId
      ? context.vehicles.find((v) => v.id === lesson.vehicleId)
      : undefined;
    const assignedSecondaryVeh = lesson.secondaryVehicleId
      ? context.vehicles.find((v) => v.id === lesson.secondaryVehicleId)
      : undefined;

    const isFlexibleBePkw =
      student.licenseClass === 'BE' &&
      !student.transmissionOverride &&
      !student.vehicleOverrideId &&
      (!assignedPrimaryVeh || isPkwVehicleType(assignedPrimaryVeh.vehicleType)) &&
      (lesson.transmission === 'manual' ||
        lesson.transmission === 'automatic' ||
        lesson.transmission === 'mixed');

    const isFlexibleMotorcycleCombo =
      isMotorcycleLicenseClass(student.licenseClass) &&
      !student.transmissionOverride &&
      !student.vehicleOverrideId &&
      (!assignedPrimaryVeh || assignedPrimaryVeh.vehicleType === 'motorcycle') &&
      (!assignedSecondaryVeh || isEscortPkwVehicleType(assignedSecondaryVeh.vehicleType));

    if (category !== 'practical_exam') {
      if (hasSplitTransmission) {
        pushIssue(
          lesson.source === 'ai' ? 'error' : 'warning',
          'TRANSMISSION_MISMATCH',
          `Fahrt für ${student.fullName} (Termin #${fromNum}–#${toNum}) überschreitet die B197-Getriebeschwelle (${expectedPerUnit
            .map((e) => e.vehicleCode)
            .join(' / ')}) und darf nicht als Verbundblock auf einem Fahrzeug gebündelt werden.`,
        );
      } else if (
        !isFlexibleBePkw &&
        !isFlexibleMotorcycleCombo &&
        (lesson.transmission !== expectedFirst.transmission ||
          (expectedFirst.source === 'student_override' &&
            expectedFirst.vehicleId &&
            lesson.vehicleId &&
            lesson.vehicleId !== expectedFirst.vehicleId))
      ) {
        pushIssue(
          lesson.source === 'ai' ? 'error' : 'warning',
          'TRANSMISSION_MISMATCH',
          `Fahrt für ${student.fullName} nutzt ${lesson.vehicleCode || formatTransmissionLabel(lesson.transmission)} (${formatTransmissionLabel(
            lesson.transmission,
          )}), erwartet wird aber ${expectedFirst.vehicleCode} (${formatTransmissionLabel(
            expectedFirst.transmission,
          )} – ${expectedFirst.reason}).`,
        );
      }
    }

    if (isMotorcycleLicenseClass(student.licenseClass)) {
      const hasEscortPkwInPool = context.vehicles.some(
        (v) => v.isActive && isEscortPkwVehicleType(v.vehicleType),
      );
      if (hasEscortPkwInPool && !lesson.secondaryVehicleId) {
        pushIssue(
          lesson.source === 'ai' ? 'error' : 'warning',
          'MISSING_SECONDARY_VEHICLE',
          `Für Motorrad-Fahrstunden der Klasse ${student.licenseClass} (${student.fullName}) muss ein Begleit-PKW (Schalter oder Automatik flexibel) im Verbund als Zweitfahrzeug eingeplant werden.`,
        );
      } else if (lesson.secondaryVehicleId) {
        const secVeh = context.vehicles.find((v) => v.id === lesson.secondaryVehicleId);
        if (
          secVeh &&
          (!isEscortPkwVehicleType(secVeh.vehicleType) || secVeh.id === lesson.vehicleId)
        ) {
          pushIssue(
            lesson.source === 'ai' ? 'error' : 'warning',
            'INVALID_SECONDARY_VEHICLE',
            `Zweitfahrzeug ${secVeh.code} ist kein gültiger Begleit-PKW für Motorrad-Fahrstunden.`,
          );
        }
      }
    } else if (student.licenseClass === 'BE') {
      const hasTrailerInPool = context.vehicles.some(
        (v) => v.isActive && v.vehicleType === 'trailer',
      );
      if (
        isBeTrailerMandatoryCategory(category) &&
        hasTrailerInPool &&
        !lesson.secondaryVehicleId &&
        category !== 'practical_exam'
      ) {
        pushIssue(
          lesson.source === 'ai' ? 'error' : 'warning',
          'MISSING_SECONDARY_VEHICLE',
          `Für Klasse-BE-Sonderfahrten (${RIDE_CATEGORY_LABELS[category]}, 5 Pflichtstunden insgesamt: 3 Überland, 1 Autobahn, 1 Nacht) muss ein Anhänger als Zweitfahrzeug zugewiesen werden.`,
        );
      } else if (lesson.secondaryVehicleId) {
        const secVeh = context.vehicles.find((v) => v.id === lesson.secondaryVehicleId);
        if (secVeh && secVeh.vehicleType !== 'trailer') {
          pushIssue(
            lesson.source === 'ai' ? 'error' : 'warning',
            'INVALID_SECONDARY_VEHICLE',
            `Zweitfahrzeug ${secVeh.code} ist kein Anhänger für Klasse BE.`,
          );
        }
      }
    }

    if (assignedPrimaryVeh?.requiresPairedVehicle) {
      if (!lesson.secondaryVehicleId) {
        pushIssue(
          lesson.source === 'ai' ? 'error' : 'warning',
          'MISSING_SECONDARY_VEHICLE',
          `Fahrzeug ${assignedPrimaryVeh.code} erfordert zwingend ein gekoppeltes Begleit-/Partnerfahrzeug als Zweitfahrzeug.`,
        );
      } else {
        const secVeh = context.vehicles.find((v) => v.id === lesson.secondaryVehicleId);
        if (!secVeh || secVeh.id === assignedPrimaryVeh.id) {
          pushIssue(
            'error',
            'INVALID_SECONDARY_VEHICLE',
            `Ungültiges Partnerfahrzeug für ${assignedPrimaryVeh.code}.`,
          );
        } else if (
          assignedPrimaryVeh.pairedVehicleId &&
          secVeh.id !== assignedPrimaryVeh.pairedVehicleId
        ) {
          pushIssue(
            lesson.source === 'ai' ? 'error' : 'warning',
            'INVALID_SECONDARY_VEHICLE',
            `${assignedPrimaryVeh.code} ist fest an ein anderes Partnerfahrzeug gekoppelt (nicht ${secVeh.code}).`,
          );
        } else if (
          !assignedPrimaryVeh.pairedVehicleId &&
          assignedPrimaryVeh.pairedVehicleCategory &&
          !matchesPairedVehicleCategory(
            secVeh,
            assignedPrimaryVeh.pairedVehicleCategory,
            assignedPrimaryVeh,
          )
        ) {
          pushIssue(
            lesson.source === 'ai' ? 'error' : 'warning',
            'INVALID_SECONDARY_VEHICLE',
            `${secVeh.code} entspricht nicht der geforderten Partnerfahrzeug-Kategorie (${assignedPrimaryVeh.pairedVehicleCategory}) für ${assignedPrimaryVeh.code}.`,
          );
        }
      }
    }
  }

  if (lesson.vehicleId) {
    const vehicle = context.vehicles.find((v) => v.id === lesson.vehicleId);
    if (
      vehicle &&
      !lesson.secondaryVehicleId &&
      lesson.transmission !== 'mixed' &&
      vehicle.transmission !== lesson.transmission
    ) {
      pushIssue(
        'error',
        'VEHICLE_TRANSMISSION_CONFLICT',
        `Fahrzeug ${vehicle.code} hat Getriebe ${vehicle.transmission}, nicht ${lesson.transmission}.`,
      );
    }
    if (
      vehicle &&
      student &&
      vehicle.compatibleClasses.length > 0 &&
      !vehicle.compatibleClasses.includes(student.licenseClass) &&
      expectedFirst?.source !== 'student_override' &&
      expectedFirst?.source !== 'lesson_override'
    ) {
      if (student.licenseClass === 'BE' && isPkwVehicleType(vehicle.vehicleType)) {
        const hasAnyTaggedBePkw = context.vehicles.some(
          (v) => v.isActive && isPkwVehicleType(v.vehicleType) && v.compatibleClasses.includes('BE'),
        );
        if (hasAnyTaggedBePkw) {
          pushIssue(
            'warning',
            'VEHICLE_CLASS_MISMATCH',
            `PKW ${vehicle.code} ist nicht explizit für BE markiert, als Zug-PKW aber flexibel nutzbar.`,
          );
        }
      } else {
        pushIssue(
          lesson.source === 'ai' ? 'error' : 'warning',
          'VEHICLE_CLASS_MISMATCH',
          `Fahrzeug ${vehicle.code} ist nicht für Führerscheinklasse ${student.licenseClass} freigegeben.`,
        );
      }
    }
  }

  const sameDayActive = otherLessons.filter(
    (other) =>
      other.id !== lesson.id &&
      other.date === lesson.date &&
      isRideActiveStatus(other.status) &&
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

  // External school-wide student conflicts across colleagues
  for (const extStu of context.externalStudentBusySlots ?? []) {
    if (extStu.studentId !== lesson.studentId || extStu.date !== lesson.date) continue;
    if (!isValidTime(extStu.startTime) || !isValidTime(extStu.endTime)) continue;
    const exStart = timeToMinutes(extStu.startTime);
    const exEnd = timeToMinutes(extStu.endTime);
    if (rangesOverlap(startMin, endMin, exStart, exEnd)) {
      pushIssue(
        'error',
        'EXTERNAL_STUDENT_CONFLICT',
        `Schüler-Doppelbuchung am ${formatDateDe(lesson.date)}: ${
          student?.fullName ?? lesson.studentId
        } ist um ${extStu.startTime}–${extStu.endTime} bereits bei ${
          extStu.instructorName
        } verplant.`,
      );
    }
  }

  // External school-wide shared vehicle conflicts & handover transfer checks
  const rideVehIds = new Set<string>();
  if (lesson.vehicleId) rideVehIds.add(lesson.vehicleId);
  if (lesson.secondaryVehicleId) rideVehIds.add(lesson.secondaryVehicleId);

  if (rideVehIds.size > 0) {
    for (const extVeh of context.externalVehicleBusySlots ?? []) {
      if (extVeh.date !== lesson.date || !rideVehIds.has(extVeh.vehicleId)) continue;
      if (!isValidTime(extVeh.startTime) || !isValidTime(extVeh.endTime)) continue;
      const exStart = timeToMinutes(extVeh.startTime);
      const exEnd = timeToMinutes(extVeh.endTime);
      if (rangesOverlap(startMin, endMin, exStart, exEnd)) {
        if (extVeh.blockId) {
          pushIssue(
            'error',
            'VEHICLE_BLOCKED_CONFLICT',
            `Fahrzeug-Sperrzeit am ${formatDateDe(lesson.date)}: ${
              lesson.vehicleCode || extVeh.vehicleId
            } ist um ${extVeh.startTime}–${extVeh.endTime} wegen „${
              extVeh.instructorName
            }“ (${extVeh.lastKnownLocationLabel}) gesperrt.`,
          );
        } else if (extVeh.availabilityRuleId) {
          pushIssue(
            lesson.source === 'ai' ? 'error' : 'warning',
            'VEHICLE_NOT_ASSIGNED_CONFLICT',
            `Fahrzeug nicht zugewiesen am ${formatDateDe(lesson.date)}: ${
              lesson.vehicleCode || extVeh.vehicleId
            } ist um ${extVeh.startTime}–${extVeh.endTime} ${
              extVeh.assignedInstructorName
                ? `an ${extVeh.assignedInstructorName} zugewiesen`
                : 'nicht für diesen Fahrlehrer freigegeben'
            }.`,
          );
        } else {
          pushIssue(
            'error',
            'SHARED_VEHICLE_CONFLICT',
            `Fahrzeug-Doppelbelegung am ${formatDateDe(lesson.date)}: ${
              lesson.vehicleCode || extVeh.vehicleId
            } ist um ${extVeh.startTime}–${extVeh.endTime} bereits durch ${
              extVeh.instructorName
            } belegt.`,
          );
        }
        continue;
      }

      if (
        exEnd <= startMin &&
        (!extVeh.availabilityRuleId ||
          extVeh.dropoffBranchId != null ||
          extVeh.dropoffLat != null)
      ) {
        const gap = startMin - exEnd;
        const neededTransfer = estimateHandoverTravelMinutes({
          slot: extVeh,
          slotEnd: 'end',
          ride: lesson,
          rideEnd: 'pickup',
          branches: context.branches,
          students: context.students,
          roadMatrix: context.roadMatrix,
        });
        if (neededTransfer > 0 && gap < neededTransfer) {
          pushIssue(
            lesson.source === 'ai' ? 'error' : 'warning',
            'VEHICLE_HANDOVER_CONFLICT',
            `Fahrzeug-Übergabe am ${formatDateDe(lesson.date)} für ${
              lesson.vehicleCode || extVeh.vehicleId
            }: Nach Fahrtende bei ${extVeh.instructorName} um ${
              extVeh.endTime
            } (${extVeh.lastKnownLocationLabel}) bleiben nur ${gap} Min. bis ${
              lesson.startTime
            } (benötigter Transfer ca. ${neededTransfer} Min.).`,
          );
        }
      } else if (
        endMin <= exStart &&
        (!extVeh.availabilityRuleId ||
          extVeh.pickupBranchId != null ||
          extVeh.pickupLat != null)
      ) {
        const gap = exStart - endMin;
        const neededTransfer = estimateHandoverTravelMinutes({
          slot: extVeh,
          slotEnd: 'start',
          ride: lesson,
          rideEnd: 'dropoff',
          branches: context.branches,
          students: context.students,
          roadMatrix: context.roadMatrix,
        });
        if (neededTransfer > 0 && gap < neededTransfer) {
          pushIssue(
            lesson.source === 'ai' ? 'error' : 'warning',
            'VEHICLE_HANDOVER_CONFLICT',
            `Fahrzeug-Rückgabe am ${formatDateDe(lesson.date)} für ${
              lesson.vehicleCode || extVeh.vehicleId
            }: Bis Fahrtbeginn bei ${extVeh.instructorName} um ${
              extVeh.startTime
            } bleiben nur ${gap} Min. nach ${
              lesson.endTime
            } (benötigter Transfer ca. ${neededTransfer} Min.).`,
          );
        }
      }
    }
  }

  // Check directly preceding and following lessons for buffer, docking & vehicle-switch rules
  const buddyMap =
    (context.rideBuddies?.length ?? 0) > 0
      ? buildActiveBuddyPairsMap(context.students, context.rideBuddies ?? [])
      : null;

  const isSameVehicleBuddyPair = (first: PlannedRideDto, second: PlannedRideDto): boolean => {
    if (first.studentId === second.studentId) return false;
    const isVehicleSwitch =
      first.transmission !== second.transmission ||
      Boolean(first.vehicleId && second.vehicleId && first.vehicleId !== second.vehicleId) ||
      (first.secondaryVehicleId ?? null) !== (second.secondaryVehicleId ?? null);
    if (isVehicleSwitch) return false;
    if (
      (first.buddyHandoverRideId && first.buddyHandoverRideId === second.id) ||
      (second.buddyHandoverRideId && second.buddyHandoverRideId === first.id)
    ) {
      return true;
    }
    return Boolean(buddyMap && areActiveRideBuddiesFromMap(first.studentId, second.studentId, buddyMap));
  };

  const checkAdjacentGap = (
    first: PlannedRideDto,
    second: PlannedRideDto,
    positionLabel: 'vor' | 'nach',
    refTime: string,
  ) => {
    const gap = timeToMinutes(second.startTime) - timeToMinutes(first.endTime);
    const isSameStudent = first.studentId === second.studentId;
    const isVehicleSwitch =
      first.transmission !== second.transmission ||
      Boolean(first.vehicleId && second.vehicleId && first.vehicleId !== second.vehicleId) ||
      (first.secondaryVehicleId ?? null) !== (second.secondaryVehicleId ?? null);
    const isBranchSwitch = isSameBranchVehicleSwitch(first, second);

    if (isSameStudent && !isVehicleSwitch) {
      // Combined block / direct docking onto a locked ride for the same student & vehicle: gap >= 0 allowed without warning.
      return;
    }

    if (gap >= 0 && isSameVehicleBuddyPair(first, second)) {
      // Linked active Ride-Buddy handover on the same vehicle: 0-minute gap allowed without buffer warning.
      return;
    }

    if (isVehicleSwitch) {
      if (isBranchSwitch) {
        if (!isSameStudent && gap < context.workRules.bufferMinutes) {
          pushIssue(
            'warning',
            'INSUFFICIENT_BUFFER',
            `Nur ${gap} Min. Pause ${positionLabel} ${refTime} beim Filial-Fahrzeugwechsel (empfohlen: ${context.workRules.bufferMinutes} Min.).`,
          );
        }
        return;
      }
      if (gap < context.workRules.vehicleSwitchBufferMinutes) {
        pushIssue(
          lesson.source === 'ai' ? 'error' : 'warning',
          'INSUFFICIENT_VEHICLE_SWITCH_BUFFER',
          `Fahrzeug-/Getriebewechsel (${first.vehicleCode} -> ${second.vehicleCode}) ${positionLabel} ${refTime} hat nur ${gap} Min. Puffer ohne Filialwechsel (benötigt: ${context.workRules.vehicleSwitchBufferMinutes} Min.).`,
        );
      }
      return;
    }

    if (!isSameStudent && gap < context.workRules.bufferMinutes) {
      pushIssue(
        'warning',
        'INSUFFICIENT_BUFFER',
        `Nur ${gap} Min. Pause ${positionLabel} ${refTime} (empfohlen: ${context.workRules.bufferMinutes} Min.).`,
      );
    }
  };

  const sortedBefore = sameDayActive
    .filter((o) => timeToMinutes(o.endTime) <= startMin)
    .sort((a, b) => timeToMinutes(b.endTime) - timeToMinutes(a.endTime));
  const prev = sortedBefore[0];
  if (prev) {
    checkAdjacentGap(prev, lesson, 'vor', lesson.startTime);

    const prevGapMin = startMin - timeToMinutes(prev.endTime);
    const prevIsBuddyHandover =
      prevGapMin >= 0 && prevGapMin <= 5 && isSameVehicleBuddyPair(prev, lesson);

    if (
      !prevIsBuddyHandover &&
      prev.studentId !== lesson.studentId &&
      prev.dropoffLat != null &&
      prev.dropoffLng != null &&
      lesson.pickupLat != null &&
      lesson.pickupLng != null
    ) {
      const gap = startMin - timeToMinutes(prev.endTime);
      const isVehicleSwitchPrev =
        prev.transmission !== lesson.transmission ||
        (prev.vehicleId && lesson.vehicleId && prev.vehicleId !== lesson.vehicleId) ||
        (prev.secondaryVehicleId ?? null) !== (lesson.secondaryVehicleId ?? null);
      const isBranchSwitchPrev = isSameBranchVehicleSwitch(prev, lesson);
      const transfer = estimateLocationTravelWithTraffic({
        from: {
          label: prev.dropoffLabel,
          addressText: prev.dropoffAddress,
          lat: prev.dropoffLat,
          lng: prev.dropoffLng,
        },
        to: {
          label: lesson.pickupLabel,
          addressText: lesson.pickupAddress,
          lat: lesson.pickupLat,
          lng: lesson.pickupLng,
        },
        roadMatrix: context.roadMatrix,
        trafficProfile: context.trafficProfile,
        holidayPeriods: context.schoolHolidays,
        departureDate: lesson.date,
        departureTime: prev.endTime,
        contextType: lesson.category === 'practical_exam' ? 'exam' : 'transfer',
        isVehicleSwitch: Boolean(isVehicleSwitchPrev && !isBranchSwitchPrev),
      });
      const transferDriveMin = transfer.driveWithTrafficMin + transfer.fixedBufferMin;
      if (transferDriveMin > gap + 5) {
        const delayHint =
          transfer.trafficDelayMin > 0
            ? ` (inkl. +${transfer.trafficDelayMin} Min. Verkehrszuschlag)`
            : '';
        pushIssue(
          'warning',
          'TRANSFER_TIME_EXCEEDS_GAP',
          `Transferzeit von ${prev.dropoffLabel || 'Vorherigem Ziel'} nach ${
            lesson.pickupLabel || 'Abholort'
          } (ca. ${transferDriveMin} Min.${delayHint}) überschreitet die Pause von ${gap} Min. vor ${
            lesson.startTime
          }.`,
        );
      }
    }
  }

  // Recommend double lesson when pickup and dropoff are >= 20 minutes apart on a single 45-min slot
  if (
    lesson.durationMin <= 45 &&
    lesson.pickupLat != null &&
    lesson.pickupLng != null &&
    lesson.dropoffLat != null &&
    lesson.dropoffLng != null
  ) {
    const oneWayMin = estimateLocationTravelWithTraffic({
      from: {
        label: lesson.pickupLabel,
        addressText: lesson.pickupAddress,
        lat: lesson.pickupLat,
        lng: lesson.pickupLng,
      },
      to: {
        label: lesson.dropoffLabel,
        addressText: lesson.dropoffAddress,
        lat: lesson.dropoffLat,
        lng: lesson.dropoffLng,
      },
      roadMatrix: context.roadMatrix,
      trafficProfile: context.trafficProfile,
      holidayPeriods: context.schoolHolidays,
      departureDate: lesson.date,
      departureTime: lesson.startTime,
    }).minutes;
    if (oneWayMin >= 20) {
      pushIssue(
        'warning',
        'ONE_WAY_LONG_SINGLE_LESSON',
        `Einweg-Strecke (${lesson.pickupLabel} → ${lesson.dropoffLabel}) beträgt ca. ${oneWayMin} Min. — nach Möglichkeit Doppelstunde (90 Min.) statt 45 Min. einplanen.`,
      );
    }
  }

  if (
    context.trafficProfile?.isActive &&
    context.trafficProfile.presetKey !== 'neutral' &&
    (lesson.category === 'highway' || lesson.category === 'overland') &&
    lesson.pickupLat != null &&
    lesson.pickupLng != null &&
    lesson.dropoffLat != null &&
    lesson.dropoffLng != null
  ) {
    const baseApproach = estimateLocationTravel(
      {
        label: lesson.pickupLabel,
        addressText: lesson.pickupAddress,
        lat: lesson.pickupLat,
        lng: lesson.pickupLng,
      },
      {
        label: lesson.dropoffLabel,
        addressText: lesson.dropoffAddress,
        lat: lesson.dropoffLat,
        lng: lesson.dropoffLng,
      },
      context.roadMatrix,
    );
    const specialCalc = calculateRealisticTravelTime({
      segments: inferSegmentsFromDistanceDuration(
        Math.round(Math.max(1, baseApproach.km) * 1000),
        Math.round(Math.max(5, baseApproach.minutes) * 60),
      ),
      profile: context.trafficProfile,
      departureDate: lesson.date,
      departureTime: lesson.startTime,
      contextType: lesson.category,
      bookedDurationMin: lesson.durationMin,
      holidayPeriods: context.schoolHolidays,
    });
    if (specialCalc.specialRideWarning) {
      pushIssue('warning', 'SPECIAL_RIDE_PEAK_TRAFFIC_NET_TIME', specialCalc.specialRideWarning);
    }
  }

  const sortedAfter = sameDayActive
    .filter((o) => timeToMinutes(o.startTime) >= endMin)
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  const next = sortedAfter[0];
  if (next) {
    checkAdjacentGap(lesson, next, 'nach', lesson.endTime);
  }

  return issues;
}

export function validateSchedulePlan(
  proposedLessons: PlannedRideDto[],
  lockedOrExistingLessons: PlannedRideDto[],
  context: ValidationContext,
): ValidationIssue[] {
  const activeExisting = lockedOrExistingLessons.filter((l) => isRideActiveStatus(l.status));
  const combined = [...activeExisting, ...proposedLessons];
  const issues: ValidationIssue[] = [];

  const lockedInRange = activeExisting.filter(
    (l) =>
      (!context.rangeStart || l.date >= context.rangeStart) &&
      (!context.rangeEnd || l.date <= context.rangeEnd),
  );

  const timeline = [
    ...lockedInRange.map((ride) => ({ ride, isProposed: false })),
    ...proposedLessons.map((ride) => ({ ride, isProposed: true })),
  ].sort((a, b) => {
    const cmp = `${a.ride.date}_${a.ride.startTime}`.localeCompare(
      `${b.ride.date}_${b.ride.startTime}`,
    );
    if (cmp !== 0) return cmp;
    return Number(a.isProposed) - Number(b.isProposed);
  });

  const runningRegularUnitsByStudent = new Map<string, number>();

  for (const entry of timeline) {
    const { ride, isProposed } = entry;
    if (!isRideActiveStatus(ride.status)) continue;

    const student = context.students.find((s) => s.id === ride.studentId);
    const baseUnits =
      runningRegularUnitsByStudent.get(ride.studentId) ??
      (student?.completedRegularUnits ?? student?.completedLessonsCount ?? 0);
    const isRegular = (ride.category ?? 'regular') === 'regular';
    const units = getRideUnitsCount(ride, student, context.workRules.defaultLessonDurationMin);
    const from = baseUnits + 1;
    const to = isRegular ? baseUnits + units : from;
    if (isRegular) {
      runningRegularUnitsByStudent.set(ride.studentId, to);
    }

    if (isProposed) {
      issues.push(
        ...validateLessonAgainstRules(
          ride,
          combined,
          context,
          student ? { from, to } : undefined,
        ),
      );
    }
  }

  // Non-blocking warning if a student exceeds desiredLessonsPerWeek in an ISO week touched by proposed rides
  const proposedStudentWeeks = new Set<string>();
  for (const ride of proposedLessons) {
    if (isRideActiveStatus(ride.status) && isValidIsoDate(ride.date)) {
      proposedStudentWeeks.add(`${ride.studentId}|${getIsoWeekNumber(ride.date)}`);
    }
  }

  const rangeDatesAll =
    context.rangeStart && context.rangeEnd
      ? getDatesInRange(context.rangeStart, context.rangeEnd)
      : [];

  for (const key of proposedStudentWeeks) {
    const [studentId, wkStr] = key.split('|');
    const wk = Number(wkStr);
    const student = context.students.find((s) => s.id === studentId);
    if (!student) continue;

    const rangeWeekDates = rangeDatesAll.filter((d) => getIsoWeekNumber(d) === wk);
    const weekDates =
      rangeWeekDates.length > 0
        ? rangeWeekDates
        : Array.from(
            new Set(
              combined
                .filter(
                  (r) =>
                    r.studentId === studentId &&
                    isValidIsoDate(r.date) &&
                    getIsoWeekNumber(r.date) === wk,
                )
                .map((r) => r.date),
            ),
          );
    const effectiveWeeklyTarget = getEffectiveWeeklyTargetForDates(student, weekDates);
    if (effectiveWeeklyTarget <= 0) continue;

    let weeklyUnits = 0;
    for (const r of combined) {
      if (
        r.studentId === studentId &&
        r.category !== 'practical_exam' &&
        isRideActiveStatus(r.status) &&
        isValidIsoDate(r.date) &&
        getIsoWeekNumber(r.date) === wk
      ) {
        weeklyUnits += getRideUnitsCount(
          r,
          student,
          context.workRules.defaultLessonDurationMin,
        );
      }
    }
    for (const ex of context.externalStudentBusySlots ?? []) {
      if (
        ex.studentId === studentId &&
        isValidIsoDate(ex.date) &&
        getIsoWeekNumber(ex.date) === wk
      ) {
        weeklyUnits += ex.unitsCount;
      }
    }

    if (weeklyUnits > effectiveWeeklyTarget) {
      issues.push({
        id: `WEEKLY_QUOTA_EXCEEDED_${studentId}_${wk}`,
        severity: 'warning',
        code: 'WEEKLY_QUOTA_EXCEEDED',
        message: `${student.fullName} hat in KW ${wk} ${weeklyUnits} Einheiten geplant (Wochenziel: ${effectiveWeeklyTarget}).`,
      });
    }
  }

  const chainConfig = resolveSpecialRideChainConfig(
    context.specialRideChainConfig,
    context.planningOptions,
  );
  const maxBlockUnits = context.planningOptions?.maxBlockUnits;
  if (maxBlockUnits) {
    const breakThreshold = Math.max(1, context.workRules.bufferMinutes);
    const proposedIdSet = new Set(proposedLessons.map((r) => r.id));

    const byDateStudent = new Map<string, PlannedRideDto[]>();
    for (const ride of combined) {
      if (!isRideActiveStatus(ride.status) || !isValidIsoDate(ride.date)) continue;
      const key = `${ride.date}|${ride.studentId}`;
      const list = byDateStudent.get(key) ?? [];
      list.push(ride);
      byDateStudent.set(key, list);
    }

    for (const group of byDateStudent.values()) {
      group.sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
      let block: PlannedRideDto[] = [];

      const checkBlock = (rides: PlannedRideDto[]) => {
        if (rides.length === 0) return;
        const firstProposedAi = rides.find(
          (r) => proposedIdSet.has(r.id) && r.source === 'ai',
        );
        if (!firstProposedAi) return;
        const student = context.students.find((s) => s.id === firstProposedAi.studentId);
        let effectiveMaxUnits = student
          ? getEffectiveMaxBlockUnitsForDate(student, firstProposedAi.date, maxBlockUnits)
          : maxBlockUnits;
        if (
          maxBlockUnits >= 2 &&
          context.planningOptions?.preferSpecialBlocks !== false &&
          rides.every((r) => r.category === rides[0].category) &&
          isBundledSpecialRideCategory(rides[0].category)
        ) {
          const specialPref = getPreferredUnitsForSpecialCategory(rides[0].category, chainConfig);
          if (specialPref !== null) {
            effectiveMaxUnits = Math.max(effectiveMaxUnits, specialPref);
          }
        }
        const effectiveMaxMinutes = effectiveMaxUnits * 45;
        const totalMin = rides.reduce(
          (sum, r) =>
            sum + Math.max(0, timeToMinutes(r.endTime) - timeToMinutes(r.startTime)),
          0,
        );
        if (totalMin > effectiveMaxMinutes) {
          const studentLabel = student?.fullName ?? firstProposedAi.studentId;
          issues.push({
            id: `MAX_BLOCK_EXCEEDED_${firstProposedAi.id}_${issues.length}`,
            severity: 'error',
            code: 'MAX_BLOCK_EXCEEDED',
            lessonId: firstProposedAi.id,
            date: firstProposedAi.date,
            message: `Verbundblock für ${studentLabel} am ${formatDateDe(
              firstProposedAi.date,
            )} dauert ${totalMin} Min. und überschreitet die erlaubte maximale Blockgröße von ${effectiveMaxUnits} Std. (${effectiveMaxMinutes} Min.).`,
          });
        }
      };

      for (const r of group) {
        if (block.length === 0) {
          block = [r];
          continue;
        }
        const prev = block[block.length - 1];
        const gap = timeToMinutes(r.startTime) - timeToMinutes(prev.endTime);
        if (gap < breakThreshold) {
          block.push(r);
        } else {
          checkBlock(block);
          block = [r];
        }
      }
      checkBlock(block);
    }
  }

  // Sonderfahrten-Ketten-Prüfung (Überland, Autobahn, Nacht): Restbedarf & strict_bundled
  const breakThresholdForChain = Math.max(1, context.workRules.bufferMinutes);
  const aiSpecialByStudentCat = new Map<string, PlannedRideDto[]>();
  for (const ride of proposedLessons) {
    if (
      ride.source === 'ai' &&
      isRideActiveStatus(ride.status) &&
      isBundledSpecialRideCategory(ride.category)
    ) {
      const key = `${ride.studentId}|${ride.category}`;
      const list = aiSpecialByStudentCat.get(key) ?? [];
      list.push(ride);
      aiSpecialByStudentCat.set(key, list);
    }
  }

  for (const [key, ridesForCat] of aiSpecialByStudentCat.entries()) {
    const [stuId, catStr] = key.split('|');
    const cat = catStr as 'overland' | 'highway' | 'night';
    const student = context.students.find((s) => s.id === stuId);
    if (!student) continue;

    const remSummary = computeRemainingSpecialRideUnits({
      student,
      activeLessons: activeExisting,
      defaultLessonDurationMin: context.workRules.defaultLessonDurationMin,
    })[cat];
    const proposedCatUnits = ridesForCat.reduce(
      (sum, r) => sum + getRideUnitsCount(r, student, context.workRules.defaultLessonDurationMin),
      0,
    );

    if (remSummary.required > 0 && proposedCatUnits > remSummary.remaining) {
      const lastRide = ridesForCat[ridesForCat.length - 1];
      issues.push({
        id: `SPECIAL_RIDE_EXCESS_${stuId}_${cat}_${issues.length}`,
        severity: 'warning',
        code: 'SPECIAL_RIDE_EXCESS',
        lessonId: lastRide.id,
        date: lastRide.date,
        message: `${student.fullName}: ${proposedCatUnits} geplante ${RIDE_CATEGORY_LABELS[cat]}-Einh. übersteigen die noch offenen Pflicht-Einheiten (${remSummary.remaining} von ${remSummary.required}).`,
      });
    }

    if (
      chainConfig.specialRideChainMode === 'strict_bundled' &&
      maxBlockUnits !== 1 &&
      context.planningOptions?.preferSpecialBlocks !== false
    ) {
      const prefUnits = getPreferredUnitsForSpecialCategory(cat, chainConfig) ?? 2;
      const byDate = new Map<string, PlannedRideDto[]>();
      for (const r of ridesForCat) {
        const list = byDate.get(r.date) ?? [];
        list.push(r);
        byDate.set(r.date, list);
      }
      const contiguousBlocks: Array<{ ride: PlannedRideDto; units: number }> = [];
      for (const dayRides of byDate.values()) {
        dayRides.sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
        let curBlock: PlannedRideDto[] = [];
        for (const r of dayRides) {
          if (curBlock.length === 0) {
            curBlock = [r];
          } else {
            const prev = curBlock[curBlock.length - 1];
            if (timeToMinutes(r.startTime) - timeToMinutes(prev.endTime) < breakThresholdForChain) {
              curBlock.push(r);
            } else {
              const units = curBlock.reduce(
                (sum, x) =>
                  sum + getRideUnitsCount(x, student, context.workRules.defaultLessonDurationMin),
                0,
              );
              contiguousBlocks.push({ ride: curBlock[0], units });
              curBlock = [r];
            }
          }
        }
        if (curBlock.length > 0) {
          const units = curBlock.reduce(
            (sum, x) =>
              sum + getRideUnitsCount(x, student, context.workRules.defaultLessonDurationMin),
            0,
          );
          contiguousBlocks.push({ ride: curBlock[0], units });
        }
      }

      contiguousBlocks.sort((a, b) => b.units - a.units);
      let remainingNeed = remSummary.remaining;
      for (const blk of contiguousBlocks) {
        if (remainingNeed <= 0) break;
        const expected = Math.min(prefUnits, remainingNeed);
        if (blk.units < expected) {
          issues.push({
            id: `SPECIAL_BLOCK_FRAGMENTED_${blk.ride.id}_${issues.length}`,
            severity: 'error',
            code: 'SPECIAL_BLOCK_FRAGMENTED',
            lessonId: blk.ride.id,
            date: blk.ride.date,
            message: `Strikte Sonderfahrten-Blockung (${RIDE_CATEGORY_LABELS[cat]}): Für ${student.fullName} am ${formatDateDe(
              blk.ride.date,
            )} sind ${expected} Einh. (${expected * 45} Min.) pro Block konfiguriert (geplant: ${blk.units} Einh.).`,
          });
        }
        remainingNeed = Math.max(0, remainingNeed - Math.min(remainingNeed, blk.units));
      }
    }
  }

  // EV charging & consecutive driving limit validation per vehicle and date
  const electricVehicles = context.vehicles.filter((v) => v.isActive && v.isElectric);
  if (electricVehicles.length > 0) {
    const proposedIdSet = new Set(proposedLessons.map((r) => r.id));
    const datesToCheck = Array.from(
      new Set(
        proposedLessons
          .filter((r) => isRideActiveStatus(r.status) && isValidIsoDate(r.date))
          .map((r) => r.date),
      ),
    );
    for (const veh of electricVehicles) {
      const chargeLoc = resolveEvChargingLocation(veh, context.branches);
      for (const date of datesToCheck) {
        const evViolations = evaluateEvVehicleDayChain({
          vehicle: veh,
          date,
          rides: combined,
          externalVehicleBusySlots: context.externalVehicleBusySlots,
          proposedRideIds: proposedIdSet,
        });
        for (const viol of evViolations) {
          if (viol.isColleagueSlot) continue;
          const isProposed = proposedIdSet.has(viol.rideId);
          if (!isProposed) continue;
          const ride = combined.find((r) => r.id === viol.rideId);
          issues.push({
            id: `EV_CHARGE_REQUIRED_${veh.id}_${viol.rideId}_${issues.length}`,
            severity: ride?.source === 'ai' ? 'error' : 'warning',
            code: 'EV_CHARGE_REQUIRED',
            lessonId: viol.rideId,
            date,
            message: `E-Auto ${veh.code} überschreitet am ${formatDateDe(
              date,
            )} mit ${viol.cumulativeDriveMin} Min. die maximale Fahrzeit am Stück (${
              viol.effectiveMaxDriveMinutes
            } Min.): vor dieser Fahrt ist eine Ladepause von mind. ${
              viol.requiredChargeDurationMinutes
            } Min. (${chargeLoc.label}) erforderlich.`,
          });
        }
      }
    }
  }

  // FahrlG § 28 daily 495-min limit & ArbZG break check per instructor/date touched by proposedLessons
  const fahrlgConfig = context.fahrlgConfig ?? DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
  const touchedInstructorDates = new Map<string, { instructorId: string; date: string }>();
  for (const ride of proposedLessons) {
    if (!isRideActiveStatus(ride.status) || !isValidIsoDate(ride.date)) continue;
    const instId = ride.instructorId || context.targetInstructorId || '';
    touchedInstructorDates.set(`${instId}|${ride.date}`, { instructorId: instId, date: ride.date });
  }

  for (const pair of touchedInstructorDates.values()) {
    const existingForInstDay = activeExisting.filter(
      (r) =>
        r.date === pair.date &&
        (r.instructorId || context.targetInstructorId || '') === pair.instructorId &&
        doesRideCountTowardFahrlgLimit(r, fahrlgConfig),
    );
    const proposedForInstDay = proposedLessons
      .filter(
        (r) =>
          r.date === pair.date &&
          (r.instructorId || context.targetInstructorId || '') === pair.instructorId &&
          doesRideCountTowardFahrlgLimit(r, fahrlgConfig),
      )
      .slice()
      .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

    const evalRes = evaluateInstructorDayFahrlg({
      instructorId: pair.instructorId,
      date: pair.date,
      rides: combined.map((r) => ({
        ...r,
        instructorId: r.instructorId || pair.instructorId,
      })),
      config: fahrlgConfig,
      trafficProfile: context.trafficProfile,
      schoolHolidays: context.schoolHolidays,
      roadMatrix: context.roadMatrix,
    });

    if (evalRes.limitExceeded && proposedForInstDay.length > 0) {
      let runningMin = existingForInstDay.reduce(
        (sum, r) => sum + getRideEffectiveDurationMin(r),
        0,
      );
      const excessRides: PlannedRideDto[] = [];
      for (const pr of proposedForInstDay) {
        runningMin += getRideEffectiveDurationMin(pr);
        if (runningMin > fahrlgConfig.maxDailyPracticalMinutes) {
          excessRides.push(pr);
        }
      }
      const targetRides =
        excessRides.length > 0
          ? excessRides
          : [proposedForInstDay[proposedForInstDay.length - 1]];
      for (const tr of targetRides) {
        issues.push({
          id: `FAHRLG_DAILY_LIMIT_EXCEEDED_${tr.id}_${issues.length}`,
          severity: 'error',
          code: 'FAHRLG_DAILY_LIMIT_EXCEEDED',
          lessonId: tr.id,
          date: pair.date,
          message:
            evalRes.warnings[0] ||
            `§ 28 FahrlG-Tageslimit überschritten am ${formatDateDe(pair.date)} (${evalRes.practicalMinutes}/${evalRes.maxDailyPracticalMinutes} Min.).`,
        });
      }
    }

    if (evalRes.breakViolation) {
      const breakMsg =
        evalRes.warnings.find((w) => w.startsWith('ArbZG-Pausenhinweis')) ||
        `ArbZG-Pausenhinweis am ${formatDateDe(pair.date)}: Mind. ${evalRes.requiredBreakMinutes} Min. Pause erforderlich.`;
      issues.push({
        id: `FAHRLG_BREAK_REQUIRED_${pair.instructorId}_${pair.date}_${issues.length}`,
        severity: 'warning',
        code: 'FAHRLG_BREAK_REQUIRED',
        date: pair.date,
        message: breakMsg,
      });
    }
  }

  return issues;
}
