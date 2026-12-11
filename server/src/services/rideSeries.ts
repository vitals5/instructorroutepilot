import type pg from 'pg';
import { getPool, withTransaction } from '../db.js';
import type {
  LessonLocationType,
  LessonStatus,
  RideCategory,
  RideSeriesCreateResponseDto,
  RideSeriesDto,
  RideSeriesFutureMutationResponseDto,
  RideSeriesOccurrenceOverride,
  RideSeriesPreviewOccurrenceDto,
  RideSeriesPreviewResponseDto,
  RideTransmissionType,
  ScheduleTimeBlockDto,
  SignatureStatus,
  StudentDto,
  VehicleAvailabilityRuleDto,
  VehicleBlockedPeriodDto,
  VehicleDto,
} from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import { evaluateStudentSlotPreference } from './availabilityWindows.js';
import { checkRideConflictsTx } from './conflicts.js';
import {
  addDays,
  berlinLocalToUtcDate,
  formatDateDe,
  formatWeekdayDateDe,
  getWeekdayNumber,
  isValidIsoDate,
  isValidTime,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
} from './dateUtils.js';
import { formatAddress } from './distance.js';
import { evaluateExamMilestoneWarnings } from './examSessions.js';
import {
  checkFahrlgDailyLimitTx,
  evaluateInstructorDayFahrlg,
  loadSchoolFahrlgConfig,
} from './fahrlgCompliance.js';
import { getHolidayOnDate } from './holidays.js';
import {
  cancelPendingCreatedNoticeJobs,
  cancelRideReminderJobs,
  enqueueRideCancelledNoticeFromSnapshot,
  enqueueRideCreatedNotice,
  enqueueWeeklyPlanPublishedNotice,
  syncRideReminderJob,
  triggerNotificationWorkerSoon,
} from './notifications.js';
import { linkBuddyHandoverRidesTx, loadSchoolRideBuddies } from './rideBuddies.js';
import { normalizeRideCategory, syncRideCompletionCounters } from './rideCounters.js';
import { geocodeFreeformAddressServer } from './routing.js';
import {
  computeEffectiveBlockWindow,
  doesScheduleTimeBlockApplyToInstructor,
  loadSchoolScheduleTimeBlocks,
} from './scheduleTimeBlocks.js';
import { isRideSigned } from './trainingProof.js';
import { RIDE_CATEGORY_LABELS, isRideActiveStatus } from './trainingRules.js';
import { isStudentAvailableForWindow } from './validator.js';
import {
  checkVehicleSlotAvailability,
  loadSchoolVehicleAvailabilityRules,
} from './vehicleAvailability.js';
import { loadSchoolVehicleBlockedPeriods } from './vehicleBlockers.js';
import { getRideUnitsCount, resolveRequiredVehicle } from './vehicles.js';
import {
  loadHydratedSchoolStudents,
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorLessons,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadSchoolLessons,
} from './workspace.js';

export const MAX_SERIES_OCCURRENCES = 12;

export interface RideSeriesCommonInput {
  studentId: string;
  branchId?: string | null;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  transmission?: RideTransmissionType;
  category: RideCategory;
  startDate: string;
  startTime: string;
  endTime: string;
  recurrenceIntervalWeeks: 1 | 2;
  weekdays?: number[];
  occurrencesCount?: number;
  untilDate?: string | null;
  selectedDates?: string[];
  occurrenceOverrides?: RideSeriesOccurrenceOverride[];
  pickupType: LessonLocationType;
  pickupLabel?: string;
  pickupAddress?: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffType: LessonLocationType;
  dropoffLabel?: string;
  dropoffAddress?: string;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  lessonTopic?: string | null;
  internalNotes?: string | null;
  aiNote?: string | null;
  isLocked?: boolean;
  status?: LessonStatus;
  isPublished?: boolean;
  sendCreationEmail?: boolean;
  confirmFahrlgOverride?: boolean;
}

function normalizeSeriesWeekdays(startDate: string, weekdays?: number[] | null): number[] {
  const startWd = getWeekdayNumber(startDate);
  if (!weekdays || weekdays.length === 0) return [startWd];
  const valid = Array.from(
    new Set(weekdays.filter((w) => Number.isInteger(w) && w >= 1 && w <= 7)),
  ).sort((a, b) => a - b);
  return valid.length > 0 ? valid : [startWd];
}

/**
 * Generates up to MAX_SERIES_OCCURRENCES calendar dates starting from `startDate`
 * spaced by `recurrenceIntervalWeeks * 7` days (or bounded by `untilDate`),
 * optionally distributed across multiple `weekdays` (1 = Mon .. 7 = Sun).
 */
export function generateSeriesOccurrenceDates(params: {
  startDate: string;
  recurrenceIntervalWeeks: 1 | 2;
  occurrencesCount?: number | null;
  untilDate?: string | null;
  weekdays?: number[] | null;
}): string[] {
  if (!isValidIsoDate(params.startDate)) {
    throw new Error('Ungültiges Startdatum für den Serientermin.');
  }
  const interval = params.recurrenceIntervalWeeks === 2 ? 2 : 1;
  const maxByCount =
    params.occurrencesCount !== undefined && params.occurrencesCount !== null
      ? Math.max(1, Math.min(MAX_SERIES_OCCURRENCES, Math.round(params.occurrencesCount)))
      : MAX_SERIES_OCCURRENCES;

  const startWd = getWeekdayNumber(params.startDate);
  const effWeekdays = normalizeSeriesWeekdays(params.startDate, params.weekdays);
  const isSingleStartWeekday = effWeekdays.length === 1 && effWeekdays[0] === startWd;

  const until = params.untilDate?.trim() || null;
  if (until && (!isValidIsoDate(until) || until < params.startDate)) {
    throw new Error('Das Enddatum der Serie muss am oder nach dem Startdatum liegen.');
  }

  if (isSingleStartWeekday) {
    if (until) {
      const dates: string[] = [];
      for (let i = 0; i < MAX_SERIES_OCCURRENCES; i += 1) {
        const cand = addDays(params.startDate, i * interval * 7);
        if (cand > until) break;
        dates.push(cand);
      }
      if (dates.length === 0) {
        return [params.startDate];
      }
      return dates;
    }

    const dates: string[] = [];
    for (let i = 0; i < maxByCount; i += 1) {
      dates.push(addDays(params.startDate, i * interval * 7));
    }
    return dates;
  }

  const weekMonday = addDays(params.startDate, -(startWd - 1));
  const dates: string[] = [];
  const cap = until ? MAX_SERIES_OCCURRENCES : maxByCount;
  for (let weekIdx = 0; weekIdx < 60 && dates.length < cap; weekIdx += interval) {
    const baseMonday = addDays(weekMonday, weekIdx * 7);
    for (const wd of effWeekdays) {
      const cand = addDays(baseMonday, wd - 1);
      if (cand < params.startDate) continue;
      if (until && cand > until) {
        break;
      }
      dates.push(cand);
      if (dates.length >= cap) break;
    }
    if (until && addDays(baseMonday, 6) >= until) {
      break;
    }
  }
  if (dates.length === 0) {
    throw new Error(
      'Im gewählten Zeitraum bis zum Enddatum liegt kein Termin an den gewählten Wochentagen.',
    );
  }
  return dates;
}

function diffIsoDays(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

async function resolveSeriesEndpoints(params: {
  schoolId: string;
  instructorId: string;
  input: Pick<
    RideSeriesCommonInput,
    | 'studentId'
    | 'branchId'
    | 'vehicleId'
    | 'secondaryVehicleId'
    | 'transmission'
    | 'category'
    | 'startTime'
    | 'endTime'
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
  db?: pg.Pool | pg.PoolClient;
}) {
  const db = params.db ?? getPool();
  const [branches, vehicles, workRules, students] = await Promise.all([
    loadInstructorBranches(params.schoolId, db),
    loadInstructorVehicles(params.schoolId, db),
    loadInstructorWorkRules(params.instructorId, db),
    loadInstructorStudents(params.schoolId, undefined, undefined, db, {
      targetInstructorId: params.instructorId,
    }),
  ]);

  const student = students.find((s) => s.id === params.input.studentId);
  if (!student) return null;

  const resolvedVeh = resolveRequiredVehicle({
    student,
    vehicles,
    rules: workRules,
    category: params.input.category,
    targetInstructorId: params.instructorId,
    lessonOverrideVehicleId: params.input.vehicleId ?? null,
    lessonOverrideSecondaryVehicleId: params.input.secondaryVehicleId,
    lessonOverrideTransmission: params.input.transmission ?? null,
  });

  if (params.input.vehicleId && !vehicles.some((v) => v.id === params.input.vehicleId)) {
    return null;
  }

  let secondaryVehicleId = resolvedVeh.secondaryVehicleId ?? null;
  if (params.input.secondaryVehicleId === null) {
    secondaryVehicleId = null;
  } else if (
    params.input.secondaryVehicleId &&
    params.input.secondaryVehicleId !== secondaryVehicleId
  ) {
    const manualSec = vehicles.find((v) => v.id === params.input.secondaryVehicleId);
    if (manualSec) secondaryVehicleId = manualSec.id;
  }

  const branch =
    (params.input.branchId ? branches.find((b) => b.id === params.input.branchId) : undefined) ??
    (student.defaultBranchId
      ? branches.find((b) => b.id === student.defaultBranchId)
      : undefined);

  const durationMin = Math.max(
    15,
    timeToMinutes(params.input.endTime) - timeToMinutes(params.input.startTime),
  );
  const unitsCount = getRideUnitsCount(
    { durationMin },
    student,
    workRules.defaultLessonDurationMin,
  );

  const homeAddressStr = formatAddress({
    street: student.homeStreet,
    postalCode: student.homePostalCode,
    city: student.homeCity,
  });
  const branchAddressStr = branch
    ? formatAddress({ street: branch.street, postalCode: branch.postalCode, city: branch.city })
    : '';

  const resolveEndpoint = async (
    type: LessonLocationType,
    rawLabel: string,
    rawAddress: string,
    rawLat: number | null | undefined,
    rawLng: number | null | undefined,
    customFallbackLabel: string,
  ) => {
    const isCustom = type === 'custom' || type === 'handoff' || type === 'meeting_point';
    const address =
      rawAddress.trim() ||
      (isCustom ? '' : type === 'branch' ? branchAddressStr : homeAddressStr);
    const label =
      rawLabel.trim() ||
      (type === 'branch' && branch
        ? branch.name
        : isCustom
          ? address || (type === 'meeting_point' ? 'Treffpunkt' : customFallbackLabel)
          : `Wohnort ${student.fullName}`);

    let lat: number | null = rawLat ?? null;
    let lng: number | null = rawLng ?? null;
    if (lat === null || lng === null) {
      if (type === 'branch') {
        lat = branch?.lat ?? null;
        lng = branch?.lng ?? null;
      } else if (type === 'home') {
        lat = student.homeLat ?? null;
        lng = student.homeLng ?? null;
      } else if (address) {
        const geo = await geocodeFreeformAddressServer(
          address,
          workRules.routingSettings.geocodingMode,
        );
        lat = geo?.lat ?? null;
        lng = geo?.lng ?? null;
      }
    }
    return { label, address, lat, lng };
  };

  const pickup = await resolveEndpoint(
    params.input.pickupType,
    params.input.pickupLabel ?? '',
    params.input.pickupAddress ?? '',
    params.input.pickupLat,
    params.input.pickupLng,
    'Abweichender Abholort',
  );
  const dropoff = await resolveEndpoint(
    params.input.dropoffType,
    params.input.dropoffLabel ?? '',
    params.input.dropoffAddress ?? '',
    params.input.dropoffLat,
    params.input.dropoffLng,
    'Abweichender Zielort',
  );

  return {
    student,
    workRules,
    vehicles,
    branchId: branch?.id ?? null,
    vehicleId: resolvedVeh.vehicleId,
    secondaryVehicleId,
    transmission: resolvedVeh.transmission,
    category: params.input.category,
    durationMin,
    unitsCount,
    pickupLabel: pickup.label,
    pickupAddress: pickup.address,
    pickupLat: pickup.lat,
    pickupLng: pickup.lng,
    dropoffLabel: dropoff.label,
    dropoffAddress: dropoff.address,
    dropoffLat: dropoff.lat,
    dropoffLng: dropoff.lng,
  };
}

/**
 * Checks all 8 conflict/compliance/holiday/preference dimensions across every occurrence of a proposed ride series.
 */
export async function previewRideSeries(params: {
  schoolId: string;
  instructorId: string;
  input: RideSeriesCommonInput;
  db?: pg.Pool | pg.PoolClient;
}): Promise<RideSeriesPreviewResponseDto> {
  const db = params.db ?? getPool();
  const { input } = params;
  if (!isValidTime(input.startTime) || !isValidTime(input.endTime) || input.endTime <= input.startTime) {
    throw new Error('Die Endzeit muss nach der Startzeit liegen.');
  }
  const effWeekdays = normalizeSeriesWeekdays(input.startDate, input.weekdays);
  const dates = generateSeriesOccurrenceDates({
    startDate: input.startDate,
    recurrenceIntervalWeeks: input.recurrenceIntervalWeeks,
    occurrencesCount: input.occurrencesCount,
    untilDate: input.untilDate,
    weekdays: effWeekdays,
  });

  const overrideMap = new Map<string, RideSeriesOccurrenceOverride>();
  for (const ov of input.occurrenceOverrides ?? []) {
    if (!isValidIsoDate(ov.date) || !isValidTime(ov.startTime) || !isValidTime(ov.endTime) || ov.endTime <= ov.startTime) {
      throw new Error('Ungültige Zeit- oder Datumsangabe bei der Einzelanpassung.');
    }
    overrideMap.set(ov.originalDate, ov);
  }

  const resolvedSlots = dates.map((originalDate) => {
    const ov = overrideMap.get(originalDate);
    const effDate = ov?.date ?? originalDate;
    const effStartTime = ov?.startTime ?? input.startTime;
    const effEndTime = ov?.endTime ?? input.endTime;
    const isAdjusted = Boolean(
      ov &&
        (effDate !== originalDate ||
          effStartTime !== input.startTime ||
          effEndTime !== input.endTime),
    );
    return {
      originalDate,
      date: effDate,
      startTime: effStartTime,
      endTime: effEndTime,
      isAdjusted,
    };
  });

  const hydrated = await resolveSeriesEndpoints({
    schoolId: params.schoolId,
    instructorId: params.instructorId,
    input,
    db,
  });
  if (!hydrated) {
    throw new Error('Fahrschüler oder Fahrzeug gehört nicht zu dieser Fahrschule.');
  }

  const sortedDates = resolvedSlots.map((s) => s.date).sort();
  const minDate = sortedDates[0];
  const maxDate = sortedDates[sortedDates.length - 1];

  const [
    schoolLessons,
    scheduleTimeBlocks,
    blockedPeriods,
    vehicleBlockers,
    vehicleAvailabilityRules,
    fahrlgConfig,
  ] = await Promise.all([
    loadSchoolLessons(params.schoolId, hydrated.vehicles, db),
    loadSchoolScheduleTimeBlocks(params.schoolId, {
      fromDate: minDate,
      toDate: maxDate,
      db,
    }).catch(() => [] as ScheduleTimeBlockDto[]),
    loadInstructorBlockedPeriods(params.instructorId, db).catch(() => []),
    loadSchoolVehicleBlockedPeriods(params.schoolId, {
      fromIso: minDate,
      toIso: maxDate,
      db,
    }).catch(() => [] as VehicleBlockedPeriodDto[]),
    loadSchoolVehicleAvailabilityRules(params.schoolId, { db }).catch(
      () => [] as VehicleAvailabilityRuleDto[],
    ),
    loadSchoolFahrlgConfig(params.schoolId, db),
  ]);

  const vehicleMap = new Map(hydrated.vehicles.map((v) => [v.id, v]));
  const primaryVehicle = hydrated.vehicleId ? vehicleMap.get(hydrated.vehicleId) : undefined;
  const secondaryVehicle = hydrated.secondaryVehicleId
    ? vehicleMap.get(hydrated.secondaryVehicleId)
    : undefined;
  const milestoneWarnings =
    hydrated.category === 'practical_exam'
      ? evaluateExamMilestoneWarnings(hydrated.student).map((w) => w.message)
      : [];

  const occurrences: RideSeriesPreviewOccurrenceDto[] = resolvedSlots.map((slot, slotIdx) => {
    const dateIso = slot.date;
    const reqStart = timeToMinutes(slot.startTime);
    const reqEnd = timeToMinutes(slot.endTime);
    const effDurationMin = Math.max(15, reqEnd - reqStart);
    const conflicts: string[] = [];
    const warnings: string[] = [...milestoneWarnings];

    // 0. Check self-overlap with other adjusted/planned occurrences in this same series
    for (let j = 0; j < resolvedSlots.length; j += 1) {
      if (j === slotIdx) continue;
      const other = resolvedSlots[j];
      if (
        other.date === dateIso &&
        rangesOverlap(reqStart, reqEnd, timeToMinutes(other.startTime), timeToMinutes(other.endTime))
      ) {
        conflicts.push(
          `Überschneidung mit anderem Serientermin (${other.startTime}–${other.endTime} Uhr)`,
        );
        break;
      }
    }

    // 1. Existing active rides & exam sessions
    for (const existing of schoolLessons) {
      if (existing.date !== dateIso || !isRideActiveStatus(existing.status)) continue;
      if (!rangesOverlap(reqStart, reqEnd, timeToMinutes(existing.startTime), timeToMinutes(existing.endTime))) {
        continue;
      }
      if (existing.studentId === input.studentId) {
        conflicts.push(
          `Schüler hat bereits einen Termin (${existing.startTime}–${existing.endTime} Uhr)`,
        );
      } else if (
        (hydrated.vehicleId &&
          (existing.vehicleId === hydrated.vehicleId ||
            existing.secondaryVehicleId === hydrated.vehicleId)) ||
        (hydrated.secondaryVehicleId &&
          (existing.vehicleId === hydrated.secondaryVehicleId ||
            existing.secondaryVehicleId === hydrated.secondaryVehicleId))
      ) {
        conflicts.push(
          `Fahrzeug ${existing.vehicleCode} ist bereits belegt (${existing.startTime}–${existing.endTime} Uhr)`,
        );
      } else if (existing.instructorId === params.instructorId) {
        conflicts.push(
          existing.category === 'practical_exam'
            ? `Kollision mit Prüfungstag (${existing.startTime}–${existing.endTime} Uhr)`
            : `Fahrlehrer bereits verplant (${existing.startTime}–${existing.endTime} Uhr)`,
        );
      }
    }

    // 2. Weekly / schedule time blocks (Theory, meetings, absence_sick)
    for (const tb of scheduleTimeBlocks) {
      if (tb.blockDate !== dateIso) continue;
      if (!doesScheduleTimeBlockApplyToInstructor(tb, params.instructorId)) continue;
      const eff = computeEffectiveBlockWindow(tb);
      if (rangesOverlap(reqStart, reqEnd, eff.effStartMin, eff.effEndMin)) {
        conflicts.push(`Kollision mit Zeitblock „${tb.title}“ (${tb.startTime}–${tb.endTime} Uhr)`);
      }
    }

    // 3. Instructor blocked periods (vacation / holiday / sick)
    for (const blk of blockedPeriods) {
      if (blk.startDate <= dateIso && blk.endDate >= dateIso) {
        conflicts.push(`Fahrlehrer abwesend (${blk.label})`);
      }
    }

    // 4. Vehicle availability rules (scheduled sharing windows)
    for (const veh of [primaryVehicle, secondaryVehicle].filter((v): v is VehicleDto => Boolean(v))) {
      if (veh.availabilityMode === 'scheduled_windows') {
        const avail = checkVehicleSlotAvailability({
          vehicle: veh,
          rules: vehicleAvailabilityRules,
          instructorId: params.instructorId,
          dateIso,
          startTime: slot.startTime,
          endTime: slot.endTime,
        });
        if (!avail.available) {
          const msg = avail.assignedInstructorName
            ? `Fahrzeug ${veh.code} ist an ${avail.assignedInstructorName} zugewiesen`
            : `Fahrzeug ${veh.code} hat hier kein freies Zuweisungsfenster`;
          conflicts.push(msg);
        }
      }
    }

    // 5. Vehicle blocked periods (workshop / HU / charging)
    const startUtc = berlinLocalToUtcDate(dateIso, slot.startTime);
    const endUtc = berlinLocalToUtcDate(dateIso, slot.endTime);
    if (startUtc && endUtc) {
      for (const vb of vehicleBlockers) {
        if (vb.vehicleId !== hydrated.vehicleId && vb.vehicleId !== hydrated.secondaryVehicleId) {
          continue;
        }
        if (
          startUtc.getTime() < new Date(vb.endAt).getTime() &&
          new Date(vb.startAt).getTime() < endUtc.getTime()
        ) {
          const vCode = vehicleMap.get(vb.vehicleId)?.code || 'Fahrzeug';
          conflicts.push(`Fahrzeug-Sperrzeit (${vCode}: ${vb.blockType})`);
        }
      }
    }

    // 6. FahrlG 495-min limit & break rules
    const simulatedDayRides = [
      ...schoolLessons
        .filter((r) => r.instructorId === params.instructorId && r.date === dateIso)
        .map((r) => ({
          id: r.id,
          instructorId: r.instructorId,
          date: r.date,
          startTime: r.startTime,
          endTime: r.endTime,
          durationMin: r.durationMin,
          category: r.category,
          status: r.status,
          isWarmUp: r.isWarmUp,
        })),
      {
        id: `series-preview-${dateIso}`,
        instructorId: params.instructorId,
        date: dateIso,
        startTime: slot.startTime,
        endTime: slot.endTime,
        durationMin: effDurationMin,
        category: hydrated.category,
        status: 'locked' as LessonStatus,
      },
    ];
    const fahrlgStatus = evaluateInstructorDayFahrlg({
      instructorId: params.instructorId,
      date: dateIso,
      rides: simulatedDayRides,
      config: fahrlgConfig,
    });
    if (fahrlgStatus.limitExceeded) {
      if (fahrlgConfig.fahrlgEnforcementMode === 'strict_block') {
        conflicts.push(
          `§ 28 FahrlG-Tageslimit überschritten (${fahrlgStatus.practicalMinutes}/${fahrlgStatus.maxDailyPracticalMinutes} Min.)`,
        );
      } else {
        warnings.push(...fahrlgStatus.warnings);
      }
    } else if (fahrlgStatus.breakViolation) {
      warnings.push(...fahrlgStatus.warnings);
    }

    // 7. Statutory German public holiday check (based on school federalState)
    const holiday = getHolidayOnDate(dateIso, hydrated.workRules.federalState);
    if (holiday) {
      conflicts.push(`Feiertag (${holiday.name} am ${formatDateDe(dateIso)})`);
    }

    // 8. Student availability / blocked / preferred slot match
    const preferenceMatch = evaluateStudentSlotPreference(
      hydrated.student,
      dateIso,
      reqStart,
      reqEnd,
    );
    const availCheck = isStudentAvailableForWindow(hydrated.student, dateIso, reqStart, reqEnd);
    if (preferenceMatch === 'blocked') {
      conflicts.push(
        availCheck.reason || `${hydrated.student.fullName} hat eine blockierte Ausschlusszeit.`,
      );
    } else if (!availCheck.available && availCheck.reason) {
      warnings.push(availCheck.reason);
    }

    return {
      date: dateIso,
      originalDate: slot.originalDate,
      isAdjusted: slot.isAdjusted,
      startTime: slot.startTime,
      endTime: slot.endTime,
      hasConflict: conflicts.length > 0,
      conflicts,
      warnings: Array.from(new Set(warnings)),
      holidayName: holiday?.name ?? null,
      preferenceMatch,
      fahrlgStatus,
    };
  });

  const conflictFreeCount = occurrences.filter((o) => !o.hasConflict).length;
  const conflictParts = occurrences
    .filter((o) => o.hasConflict)
    .map((o) => `am ${formatDateDe(o.date)} ${o.conflicts[0]}`);
  const summaryText =
    conflictParts.length === 0
      ? `Alle ${occurrences.length} Serientermine sind konfliktfrei.`
      : `${conflictFreeCount} von ${occurrences.length} Terminen konfliktfrei; ${conflictParts.join('; ')}.`;

  return {
    recurrenceIntervalWeeks: input.recurrenceIntervalWeeks,
    weekday: getWeekdayNumber(input.startDate),
    weekdays: effWeekdays,
    startTime: input.startTime,
    endTime: input.endTime,
    durationMin: hydrated.durationMin,
    occurrences,
    conflictFreeCount,
    totalCount: occurrences.length,
    summaryText,
  };
}

/**
 * Atomically creates a `ride_series` record and its selected recurring `planned_rides` entries.
 */
export async function createRideSeries(params: {
  schoolId: string;
  instructorId: string;
  callerUserId: string;
  callerIp: string;
  input: RideSeriesCommonInput;
}): Promise<RideSeriesCreateResponseDto> {
  const { input } = params;
  if (!isValidTime(input.startTime) || !isValidTime(input.endTime) || input.endTime <= input.startTime) {
    throw Object.assign(new Error('Die Endzeit muss nach der Startzeit liegen.'), {
      statusCode: 400,
    });
  }

  const effWeekdays = normalizeSeriesWeekdays(input.startDate, input.weekdays);
  const allDates = generateSeriesOccurrenceDates({
    startDate: input.startDate,
    recurrenceIntervalWeeks: input.recurrenceIntervalWeeks,
    occurrencesCount: input.occurrencesCount,
    untilDate: input.untilDate,
    weekdays: effWeekdays,
  });

  const overrideMap = new Map<string, RideSeriesOccurrenceOverride>();
  for (const ov of input.occurrenceOverrides ?? []) {
    if (
      !isValidIsoDate(ov.date) ||
      !isValidTime(ov.startTime) ||
      !isValidTime(ov.endTime) ||
      ov.endTime <= ov.startTime
    ) {
      throw Object.assign(
        new Error('Ungültige Zeit- oder Datumsangabe bei der Einzelanpassung.'),
        { statusCode: 400 },
      );
    }
    overrideMap.set(ov.originalDate, ov);
  }

  const allPlanned = allDates.map((originalDate) => {
    const ov = overrideMap.get(originalDate);
    const date = ov?.date ?? originalDate;
    const startTime = ov?.startTime ?? input.startTime;
    const endTime = ov?.endTime ?? input.endTime;
    const durationMin = Math.max(15, timeToMinutes(endTime) - timeToMinutes(startTime));
    return {
      originalDate,
      date,
      startTime,
      endTime,
      durationMin,
      isAdjusted: Boolean(ov),
    };
  });

  const selectedPlanned =
    input.selectedDates && input.selectedDates.length > 0
      ? allPlanned.filter((occ) => {
          if (input.selectedDates!.includes(occ.originalDate)) return true;
          if (
            occ.isAdjusted &&
            input.selectedDates!.includes(occ.date) &&
            !allPlanned.some(
              (other) =>
                other.originalDate === occ.date &&
                input.selectedDates!.includes(other.originalDate),
            )
          ) {
            return true;
          }
          return false;
        })
      : allPlanned;

  if (selectedPlanned.length === 0) {
    throw Object.assign(
      new Error('Bitte mindestens einen Termin aus der Serie zum Speichern auswählen.'),
      { statusCode: 400 },
    );
  }

  for (let i = 0; i < selectedPlanned.length; i += 1) {
    for (let j = i + 1; j < selectedPlanned.length; j += 1) {
      const a = selectedPlanned[i];
      const b = selectedPlanned[j];
      if (
        a.date === b.date &&
        rangesOverlap(
          timeToMinutes(a.startTime),
          timeToMinutes(a.endTime),
          timeToMinutes(b.startTime),
          timeToMinutes(b.endTime),
        )
      ) {
        throw Object.assign(
          new Error(
            `Zwei ausgewählte Serientermine überschneiden sich am ${formatDateDe(a.date)}.`,
          ),
          { statusCode: 400 },
        );
      }
    }
  }

  const hydrated = await resolveSeriesEndpoints({
    schoolId: params.schoolId,
    instructorId: params.instructorId,
    input,
  });
  if (!hydrated) {
    throw Object.assign(
      new Error('Fahrschüler oder Fahrzeug gehört nicht zu dieser Fahrschule.'),
      { statusCode: 400 },
    );
  }

  const isLocked = input.isLocked !== false;
  const effectiveStatus: LessonStatus =
    input.status && input.status !== 'draft'
      ? input.status
      : isLocked
        ? 'locked'
        : input.status ?? 'locked';
  const effectiveIsPublished = input.isPublished ?? (effectiveStatus !== 'draft');
  const sendCreationEmail = Boolean(input.sendCreationEmail) && effectiveIsPublished;

  let complianceWarnings: string[] = [];

  const txRes = await withTransaction(async (client) => {
    await checkRideConflictsTx(client, {
      schoolId: params.schoolId,
      candidates: selectedPlanned.map((occ) => ({
        instructorId: params.instructorId,
        studentId: input.studentId,
        vehicleId: hydrated.vehicleId,
        secondaryVehicleId: hydrated.secondaryVehicleId,
        date: occ.date,
        startTime: occ.startTime,
        endTime: occ.endTime,
        status: effectiveStatus,
      })),
    });

    const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
      schoolId: params.schoolId,
      confirmFahrlgOverride: input.confirmFahrlgOverride,
      candidates: selectedPlanned.map((occ) => ({
        instructorId: params.instructorId,
        date: occ.date,
        startTime: occ.startTime,
        endTime: occ.endTime,
        durationMin: occ.durationMin,
        category: hydrated.category,
        status: effectiveStatus,
      })),
    });
    complianceWarnings = [...fahrlgCheck.warnings];
    if (hydrated.category === 'practical_exam') {
      for (const mw of evaluateExamMilestoneWarnings(hydrated.student)) {
        complianceWarnings.push(mw.message);
      }
    }

    const weekday = getWeekdayNumber(input.startDate);
    const seriesIns = await client.query<{ id: string; created_at: Date | string }>(
      `INSERT INTO ride_series (
         school_id, instructor_id, student_id, vehicle_id,
         recurrence_interval_weeks, weekday, start_time, duration_min, created_by_user_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::time, $8, $9)
       RETURNING id, created_at`,
      [
        params.schoolId,
        params.instructorId,
        input.studentId,
        hydrated.vehicleId,
        input.recurrenceIntervalWeeks,
        weekday,
        input.startTime,
        hydrated.durationMin,
        params.callerUserId,
      ],
    );
    const seriesId = seriesIns.rows[0].id;
    const seriesCreatedAt = new Date(seriesIns.rows[0].created_at).toISOString();

    const hasExtendedSeriesMeta =
      Boolean(input.weekdays && input.weekdays.length > 0) ||
      input.occurrencesCount !== undefined ||
      input.untilDate !== undefined;
    if (hasExtendedSeriesMeta) {
      try {
        await client.query('SAVEPOINT sp_ride_series_meta');
        try {
          await client.query(
            `UPDATE ride_series
                SET weekdays = $2,
                    occurrences_count = $3,
                    until_date = $4::date
              WHERE id = $1`,
            [
              seriesId,
              effWeekdays,
              input.occurrencesCount ?? null,
              input.untilDate?.trim() || null,
            ],
          );
          await client.query('RELEASE SAVEPOINT sp_ride_series_meta');
        } catch {
          await client.query('ROLLBACK TO SAVEPOINT sp_ride_series_meta').catch(() => {});
        }
      } catch {
        // Pre-040 schema or mock DB without SAVEPOINT
      }
    }

    const createdRideIds: string[] = [];
    for (const occ of selectedPlanned) {
      const rideIns = await client.query<{ id: string }>(
        `INSERT INTO planned_rides (
           school_id, instructor_id, created_by_user_id, student_id, branch_id,
           vehicle_id, secondary_vehicle_id, transmission, category,
           lesson_date, start_time, end_time, duration_min,
           pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
           dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
           estimated_deadhead_min, estimated_deadhead_km, status, ai_note, source,
           lesson_topic, internal_notes, series_id, is_published, published_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,0,0,$24,$25,'manual',$26,$27,$28,$29,$30
         ) RETURNING id`,
        [
          params.schoolId,
          params.instructorId,
          params.callerUserId,
          input.studentId,
          hydrated.branchId,
          hydrated.vehicleId,
          hydrated.secondaryVehicleId,
          hydrated.transmission,
          hydrated.category,
          occ.date,
          occ.startTime,
          occ.endTime,
          occ.durationMin,
          input.pickupType,
          hydrated.pickupLabel,
          hydrated.pickupAddress,
          hydrated.pickupLat,
          hydrated.pickupLng,
          input.dropoffType,
          hydrated.dropoffLabel,
          hydrated.dropoffAddress,
          hydrated.dropoffLat,
          hydrated.dropoffLng,
          effectiveStatus,
          input.aiNote ?? null,
          input.lessonTopic?.trim() || null,
          input.internalNotes?.trim() || null,
          seriesId,
          effectiveIsPublished,
          effectiveIsPublished ? new Date().toISOString() : null,
        ],
      );
      createdRideIds.push(rideIns.rows[0].id);
    }

    const buddies = await loadSchoolRideBuddies(params.schoolId, client).catch(() => []);
    if (buddies.length > 0) {
      const instStudents = await loadInstructorStudents(
        params.schoolId,
        hydrated.vehicles,
        undefined,
        client,
        { targetInstructorId: params.instructorId },
      ).catch(() => [] as StudentDto[]);
      await linkBuddyHandoverRidesTx(client, {
        schoolId: params.schoolId,
        instructorId: params.instructorId,
        dates: selectedPlanned.map((o) => o.date),
        students: instStudents,
        rideBuddies: buddies,
      }).catch(() => 0);
    }

    const instRes = await client.query<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = $1 LIMIT 1',
      [params.instructorId],
    );
    const instructorName = instRes.rows[0]?.full_name?.trim() || 'Fahrlehrer';

    const seriesDto: RideSeriesDto = {
      id: seriesId,
      schoolId: params.schoolId,
      instructorId: params.instructorId,
      studentId: input.studentId,
      vehicleId: hydrated.vehicleId,
      recurrenceIntervalWeeks: input.recurrenceIntervalWeeks,
      weekday,
      weekdays: effWeekdays,
      occurrencesCount: input.occurrencesCount ?? null,
      untilDate: input.untilDate?.trim() || null,
      startTime: input.startTime,
      durationMin: hydrated.durationMin,
      createdByUserId: params.callerUserId,
      createdAt: seriesCreatedAt,
    };

    return { seriesDto, createdRideIds, instructorName };
  });

  let notificationsQueued = 0;
  if (effectiveIsPublished) {
    for (const rid of txRes.createdRideIds) {
      await syncRideReminderJob(rid).catch(() => {});
    }
    if (sendCreationEmail) {
      if (txRes.createdRideIds.length === 1) {
        const res = await enqueueRideCreatedNotice(txRes.createdRideIds[0], {
          force: true,
        }).catch(() => ({ queued: false }));
        if (res.queued) notificationsQueued += 1;
      } else if (txRes.createdRideIds.length >= 2) {
        const veh = hydrated.vehicleId
          ? hydrated.vehicles.find((v) => v.id === hydrated.vehicleId)
          : undefined;
        const vehLabel = veh ? `${veh.code} (${veh.label})` : 'Ausbildungsfahrzeug';
        const items = txRes.createdRideIds.map((rid, idx) => {
          const occ = selectedPlanned[idx];
          return {
            lessonId: rid,
            lessonDate: occ.date,
            dateLabel: formatWeekdayDateDe(occ.date),
            startTime: occ.startTime,
            endTime: occ.endTime,
            durationMin: occ.durationMin,
            categoryLabel: RIDE_CATEGORY_LABELS[hydrated.category] ?? 'Fahrstunde',
            lessonTopic: input.lessonTopic?.trim() || null,
            vehicleLabel: vehLabel,
            instructorName: txRes.instructorName,
            pickupLabel: hydrated.pickupLabel,
            pickupAddress: hydrated.pickupAddress,
            dropoffLabel: hydrated.dropoffLabel,
            dropoffAddress: hydrated.dropoffAddress,
          };
        });
        const res = await enqueueWeeklyPlanPublishedNotice({
          instructorId: params.instructorId,
          studentId: hydrated.student.id,
          studentEmail: hydrated.student.email,
          studentName: hydrated.student.fullName,
          instructorName: txRes.instructorName,
          schoolName: null,
          studentIsActive: hydrated.student.isActive,
          studentAccountStatus: hydrated.student.accountStatus,
          reminderEmailsEnabled: hydrated.student.reminderEmailsEnabled !== false,
          lessons: items,
        }).catch(() => ({ queued: false }));
        if (res.queued) notificationsQueued += 1;
      }
      if (notificationsQueued > 0) {
        triggerNotificationWorkerSoon();
      }
    }
  }

  await recordSecurityAuditEvent({
    eventType: 'RIDE_SERIES_CREATED',
    userId: params.callerUserId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      seriesId: txRes.seriesDto.id,
      instructorId: params.instructorId,
      studentId: input.studentId,
      createdCount: txRes.createdRideIds.length,
      intervalWeeks: input.recurrenceIntervalWeeks,
      isLocked,
    },
  });

  const [lessons, hydratedSnapshot] = await Promise.all([
    loadInstructorLessons(params.instructorId, undefined, undefined, params.schoolId),
    loadHydratedSchoolStudents(params.schoolId, params.instructorId),
  ]);

  return {
    series: txRes.seriesDto,
    createdCount: txRes.createdRideIds.length,
    createdRideIds: txRes.createdRideIds,
    notificationsQueued,
    warnings: complianceWarnings,
    lessons,
    schoolLessons: hydratedSnapshot.schoolLessons,
    students: hydratedSnapshot.students,
  };
}

/**
 * Updates the anchor ride and all future non-completed/non-signed rides belonging to `seriesId`.
 */
export async function updateRideSeriesFuture(params: {
  schoolId: string;
  instructorId: string;
  seriesId: string;
  anchorRideId: string;
  callerUserId: string;
  callerIp: string;
  input: {
    studentId: string;
    branchId?: string | null;
    vehicleId?: string | null;
    secondaryVehicleId?: string | null;
    transmission?: RideTransmissionType;
    category: RideCategory;
    date: string;
    startTime: string;
    endTime: string;
    pickupType: LessonLocationType;
    pickupLabel?: string;
    pickupAddress?: string;
    pickupLat?: number | null;
    pickupLng?: number | null;
    dropoffType: LessonLocationType;
    dropoffLabel?: string;
    dropoffAddress?: string;
    dropoffLat?: number | null;
    dropoffLng?: number | null;
    lessonTopic?: string | null;
    internalNotes?: string | null;
    aiNote?: string | null;
    status: LessonStatus;
    confirmFahrlgOverride?: boolean;
  };
}): Promise<RideSeriesFutureMutationResponseDto> {
  const { input } = params;
  if (!isValidTime(input.startTime) || !isValidTime(input.endTime) || input.endTime <= input.startTime) {
    throw Object.assign(new Error('Endzeit muss nach Startzeit liegen.'), { statusCode: 400 });
  }

  const hydrated = await resolveSeriesEndpoints({
    schoolId: params.schoolId,
    instructorId: params.instructorId,
    input,
  });
  if (!hydrated) {
    throw Object.assign(
      new Error('Fahrschüler oder Fahrzeug gehört nicht zu dieser Fahrschule.'),
      { statusCode: 400 },
    );
  }

  let complianceWarnings: string[] = [];
  const txRes = await withTransaction(async (client) => {
    const anchorRes = await client.query<{
      id: string;
      lesson_date: string;
      instructor_id: string;
      series_id: string | null;
    }>(
      `SELECT id, to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date, instructor_id, series_id
         FROM planned_rides
        WHERE id = $1
          AND series_id = $2
          AND (school_id = $3 OR instructor_id = $3)
        FOR UPDATE`,
      [params.anchorRideId, params.seriesId, params.schoolId],
    );
    const anchor = anchorRes.rows[0];
    if (!anchor) {
      throw Object.assign(new Error('Ausgewählter Serientermin wurde nicht gefunden.'), {
        statusCode: 404,
      });
    }
    const anchorDate = String(anchor.lesson_date).slice(0, 10);
    const dayDelta = diffIsoDays(anchorDate, input.date);

    const targetsRes = await client.query<{
      id: string;
      student_id: string;
      instructor_id: string;
      lesson_date: string;
      status: LessonStatus;
      counted_units: number;
      counted_category: string | null;
      signature_status?: SignatureStatus | null;
    }>(
      `SELECT id, student_id, instructor_id,
              to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
              status, counted_units, counted_category,
              COALESCE(signature_status, 'unsigned') AS signature_status
         FROM planned_rides
        WHERE series_id = $1
          AND (school_id = $2 OR instructor_id = $2)
          AND lesson_date >= $3::date
        ORDER BY lesson_date ASC, start_time ASC
        FOR UPDATE`,
      [params.seriesId, params.schoolId, anchorDate],
    );

    const editableTargets: Array<{
      row: (typeof targetsRes.rows)[number];
      nextDate: string;
    }> = [];
    let skippedSignedCount = 0;

    for (const r of targetsRes.rows) {
      if (isRideSigned(r.signature_status) || r.status === 'completed') {
        skippedSignedCount += 1;
        continue;
      }
      if (!isRideActiveStatus(r.status) && r.id !== params.anchorRideId) {
        continue;
      }
      editableTargets.push({
        row: r,
        nextDate: addDays(String(r.lesson_date).slice(0, 10), dayDelta),
      });
    }

    if (editableTargets.length === 0) {
      return { updatedRideIds: [] as string[], skippedSignedCount, affectedDates: [] as string[] };
    }

    await checkRideConflictsTx(client, {
      schoolId: params.schoolId,
      candidates: editableTargets.map((t) => ({
        id: t.row.id,
        instructorId: t.row.instructor_id,
        studentId: input.studentId,
        vehicleId: hydrated.vehicleId,
        secondaryVehicleId: hydrated.secondaryVehicleId,
        date: t.nextDate,
        startTime: input.startTime,
        endTime: input.endTime,
        status: input.status,
      })),
    });

    const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
      schoolId: params.schoolId,
      excludeLessonIds: editableTargets.map((t) => t.row.id),
      confirmFahrlgOverride: input.confirmFahrlgOverride,
      candidates: editableTargets.map((t) => ({
        id: t.row.id,
        instructorId: t.row.instructor_id,
        date: t.nextDate,
        startTime: input.startTime,
        endTime: input.endTime,
        durationMin: hydrated.durationMin,
        category: hydrated.category,
        status: input.status,
      })),
    });
    complianceWarnings = [...fahrlgCheck.warnings];

    const updatedRideIds: string[] = [];
    const affectedDates = new Set<string>();
    for (const t of editableTargets) {
      affectedDates.add(String(t.row.lesson_date).slice(0, 10));
      affectedDates.add(t.nextDate);

      await client.query(
        `UPDATE planned_rides SET
           student_id = $1, branch_id = $2, vehicle_id = $3, secondary_vehicle_id = $4,
           transmission = $5, category = $6,
           lesson_date = $7::date, start_time = $8, end_time = $9, duration_min = $10,
           pickup_type = $11, pickup_label = $12, pickup_address = $13, pickup_lat = $14, pickup_lng = $15,
           dropoff_type = $16, dropoff_label = $17, dropoff_address = $18, dropoff_lat = $19, dropoff_lng = $20,
           status = $21, ai_note = $22, lesson_topic = $23, internal_notes = $24,
           was_manually_modified = TRUE, updated_at = NOW()
         WHERE id = $25`,
        [
          input.studentId,
          hydrated.branchId,
          hydrated.vehicleId,
          hydrated.secondaryVehicleId,
          hydrated.transmission,
          hydrated.category,
          t.nextDate,
          input.startTime,
          input.endTime,
          hydrated.durationMin,
          input.pickupType,
          hydrated.pickupLabel,
          hydrated.pickupAddress,
          hydrated.pickupLat,
          hydrated.pickupLng,
          input.dropoffType,
          hydrated.dropoffLabel,
          hydrated.dropoffAddress,
          hydrated.dropoffLat,
          hydrated.dropoffLng,
          input.status,
          input.aiNote ?? null,
          input.lessonTopic?.trim() || null,
          input.internalNotes?.trim() || null,
          t.row.id,
        ],
      );

      await syncRideCompletionCounters(client, {
        rideId: t.row.id,
        prevStudentId: t.row.student_id,
        prevCountedUnits: t.row.counted_units ?? 0,
        prevCountedCategory: t.row.counted_category
          ? normalizeRideCategory(t.row.counted_category)
          : null,
        nextStudentId: input.studentId,
        nextStatus: input.status,
        nextCategory: hydrated.category,
        nextUnits: hydrated.unitsCount,
      });

      updatedRideIds.push(t.row.id);
    }

    await client
      .query(
        `UPDATE ride_series
            SET vehicle_id = $1,
                weekday = $2,
                start_time = $3::time,
                duration_min = $4
          WHERE id = $5`,
        [
          hydrated.vehicleId,
          getWeekdayNumber(input.date),
          input.startTime,
          hydrated.durationMin,
          params.seriesId,
        ],
      )
      .catch(() => {});

    return {
      updatedRideIds,
      skippedSignedCount,
      affectedDates: Array.from(affectedDates),
    };
  });

  for (const rid of txRes.updatedRideIds) {
    await cancelRideReminderJobs(rid, 'Serientermin geändert').catch(() => {});
    await syncRideReminderJob(rid).catch(() => {});
  }

  await recordSecurityAuditEvent({
    eventType: 'RIDE_SERIES_UPDATED',
    userId: params.callerUserId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      seriesId: params.seriesId,
      updatedCount: txRes.updatedRideIds.length,
      skippedSignedCount: txRes.skippedSignedCount,
    },
  });

  const [lessons, hydratedSnapshot] = await Promise.all([
    loadInstructorLessons(params.instructorId, undefined, undefined, params.schoolId),
    loadHydratedSchoolStudents(params.schoolId, params.instructorId),
  ]);

  return {
    seriesId: params.seriesId,
    updatedCount: txRes.updatedRideIds.length,
    skippedSignedCount: txRes.skippedSignedCount,
    notificationsQueued: 0,
    warnings: complianceWarnings,
    lessons,
    schoolLessons: hydratedSnapshot.schoolLessons,
    students: hydratedSnapshot.students,
  };
}

/**
 * Cancels or deletes the anchor ride and all future non-completed/non-signed rides of a series.
 */
export async function cancelOrDeleteRideSeriesFuture(params: {
  schoolId: string;
  instructorId: string;
  seriesId: string;
  anchorRideId: string;
  mode: 'cancel' | 'delete';
  cancelStatus?: 'cancelled' | 'cancelled_by_school';
  reason?: string | null;
  notifyStudent?: boolean;
  callerUserId: string;
  callerIp: string;
}): Promise<RideSeriesFutureMutationResponseDto> {
  const cancelStatus = params.cancelStatus ?? 'cancelled';
  const cleanReason = params.reason?.trim() || 'Serientermin durch Fahrlehrer storniert';

  interface CancelMailSnapshot {
    rideId: string;
    instructorId: string;
    studentId: string;
    email: string;
    studentName: string;
    instructorName: string;
    lessonDate: string;
    startTime: string;
    endTime: string;
    durationMin: number;
    category: RideCategory;
    vehicleLabel: string;
    pickupLabel: string;
    pickupAddress: string;
    wasPublished: boolean;
  }

  const txRes = await withTransaction(async (client) => {
    const anchorRes = await client.query<{ id: string; lesson_date: string }>(
      `SELECT id, to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date
         FROM planned_rides
        WHERE id = $1
          AND series_id = $2
          AND (school_id = $3 OR instructor_id = $3)
        FOR UPDATE`,
      [params.anchorRideId, params.seriesId, params.schoolId],
    );
    const anchor = anchorRes.rows[0];
    if (!anchor) {
      throw Object.assign(new Error('Serientermin nicht gefunden.'), { statusCode: 404 });
    }
    const anchorDate = String(anchor.lesson_date).slice(0, 10);

    const rowsRes = await client.query<{
      id: string;
      instructor_id: string;
      student_id: string;
      lesson_date: string;
      start_time: string;
      end_time: string;
      duration_min: number;
      category: RideCategory | null;
      status: LessonStatus;
      signature_status?: SignatureStatus | null;
      is_published?: boolean | null;
      counted_units: number;
      counted_category: string | null;
      pickup_label: string;
      pickup_address: string;
      student_name: string;
      student_email: string | null;
      student_is_active: boolean;
      reminder_emails_enabled: boolean | null;
      instructor_name: string | null;
      vehicle_code: string | null;
      vehicle_label: string | null;
    }>(
      `SELECT r.id, r.instructor_id, r.student_id,
              to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              r.start_time, r.end_time, r.duration_min, r.category, r.status,
              COALESCE(r.signature_status, 'unsigned') AS signature_status,
              COALESCE(r.is_published, TRUE) AS is_published,
              r.counted_units, r.counted_category,
              r.pickup_label, r.pickup_address,
              s.full_name AS student_name, s.email AS student_email,
              s.is_active AS student_is_active,
              COALESCE(s.reminder_emails_enabled, TRUE) AS reminder_emails_enabled,
              inst.full_name AS instructor_name,
              v.code AS vehicle_code, v.label AS vehicle_label
         FROM planned_rides r
         JOIN users s ON s.id = r.student_id
         LEFT JOIN users inst ON inst.id = r.instructor_id
         LEFT JOIN vehicles v ON v.id = r.vehicle_id
        WHERE r.series_id = $1
          AND (r.school_id = $2 OR r.instructor_id = $2)
          AND r.lesson_date >= $3::date
        ORDER BY r.lesson_date ASC, r.start_time ASC
        FOR UPDATE`,
      [params.seriesId, params.schoolId, anchorDate],
    );

    const affectedIds: string[] = [];
    const mailSnapshots: CancelMailSnapshot[] = [];
    let skippedSignedCount = 0;

    for (const r of rowsRes.rows) {
      if (isRideSigned(r.signature_status) || r.status === 'completed') {
        skippedSignedCount += 1;
        continue;
      }
      if (!isRideActiveStatus(r.status) && params.mode === 'cancel') {
        continue;
      }

      if (params.notifyStudent && r.is_published !== false && r.student_is_active && r.reminder_emails_enabled !== false && r.student_email) {
        mailSnapshots.push({
          rideId: r.id,
          instructorId: r.instructor_id,
          studentId: r.student_id,
          email: r.student_email,
          studentName: r.student_name,
          instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
          lessonDate: String(r.lesson_date).slice(0, 10),
          startTime: normalizePgTime(String(r.start_time)),
          endTime: normalizePgTime(String(r.end_time)),
          durationMin: Number(r.duration_min) || 45,
          category: r.category ?? 'regular',
          vehicleLabel: r.vehicle_code
            ? `${r.vehicle_code} (${r.vehicle_label ?? 'Fahrzeug'})`
            : 'Ausbildungsfahrzeug',
          pickupLabel: r.pickup_label,
          pickupAddress: r.pickup_address,
          wasPublished: true,
        });
      }

      if (params.mode === 'delete') {
        if ((r.counted_units ?? 0) > 0 && r.counted_category) {
          const prevCat = normalizeRideCategory(r.counted_category);
          await syncRideCompletionCounters(client, {
            rideId: r.id,
            prevStudentId: r.student_id,
            prevCountedUnits: r.counted_units,
            prevCountedCategory: prevCat,
            nextStudentId: null,
            nextStatus: 'cancelled',
            nextCategory: prevCat,
            nextUnits: 0,
            rideDeleted: true,
          });
        }
        await client.query('DELETE FROM planned_rides WHERE id = $1', [r.id]);
      } else {
        await client.query(
          `UPDATE planned_rides
              SET status = $1,
                  cancellation_reason = $2,
                  cancelled_at = NOW(),
                  was_manually_modified = TRUE,
                  updated_at = NOW()
            WHERE id = $3`,
          [cancelStatus, cleanReason, r.id],
        );
      }
      affectedIds.push(r.id);
    }

    return { affectedIds, skippedSignedCount, mailSnapshots };
  });

  let notificationsQueued = 0;
  for (const rid of txRes.affectedIds) {
    await cancelRideReminderJobs(rid, 'Serientermin storniert').catch(() => {});
    await cancelPendingCreatedNoticeJobs(rid, 'Serientermin storniert').catch(() => {});
  }
  for (const snap of txRes.mailSnapshots) {
    const res = await enqueueRideCancelledNoticeFromSnapshot({
      batchId: `series:${params.seriesId}`,
      lessonId: snap.rideId,
      instructorId: snap.instructorId,
      studentId: snap.studentId,
      recipientEmail: snap.email,
      studentName: snap.studentName,
      instructorName: snap.instructorName,
      lessonDate: snap.lessonDate,
      startTime: snap.startTime,
      endTime: snap.endTime,
      durationMin: snap.durationMin,
      category: snap.category,
      vehicleLabel: snap.vehicleLabel,
      pickupLabel: snap.pickupLabel,
      pickupAddress: snap.pickupAddress,
      reason: cleanReason,
    }).catch(() => ({ queued: false }));
    if (res.queued) notificationsQueued += 1;
  }
  if (notificationsQueued > 0) {
    triggerNotificationWorkerSoon();
  }

  await recordSecurityAuditEvent({
    eventType: 'RIDE_SERIES_CANCELLED',
    userId: params.callerUserId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      seriesId: params.seriesId,
      mode: params.mode,
      affectedCount: txRes.affectedIds.length,
      skippedSignedCount: txRes.skippedSignedCount,
      notificationsQueued,
    },
  });

  const [lessons, hydratedSnapshot] = await Promise.all([
    loadInstructorLessons(params.instructorId, undefined, undefined, params.schoolId),
    loadHydratedSchoolStudents(params.schoolId, params.instructorId),
  ]);

  return {
    seriesId: params.seriesId,
    ...(params.mode === 'delete'
      ? { deletedCount: txRes.affectedIds.length }
      : { cancelledCount: txRes.affectedIds.length }),
    skippedSignedCount: txRes.skippedSignedCount,
    notificationsQueued,
    warnings: [],
    lessons,
    schoolLessons: hydratedSnapshot.schoolLessons,
    students: hydratedSnapshot.students,
  };
}
