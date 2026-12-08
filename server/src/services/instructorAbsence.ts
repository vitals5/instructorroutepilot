import type pg from 'pg';
import { getPool, withTransaction } from '../db.js';
import type {
  AbsenceAffectedRidePreviewDto,
  AbsenceCandidateInstructorDto,
  AbsenceCandidateVehicleDto,
  BlockedPeriodDto,
  InstructorAbsenceApplyPayload,
  InstructorAbsenceApplyResponseDto,
  InstructorAbsencePreviewResponseDto,
  LessonStatus,
  LicenseClass,
  PlannedRideDto,
  RideCategory,
  RideTransmissionType,
  ScheduleTimeBlockDto,
  StudentDto,
  VehicleAvailabilityRuleDto,
  VehicleBlockedPeriodDto,
  VehicleDto,
} from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import { ScheduleConflictError, checkRideConflictsTx } from './conflicts.js';
import {
  addDays,
  berlinLocalToUtcDate,
  formatDateDe,
  getDatesInRange,
  isValidIsoDate,
  isValidTime,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
} from './dateUtils.js';
import { evaluateEvVehicleDayChain } from './evCharging.js';
import { loadSchoolExamSessions } from './examSessions.js';
import {
  FahrlgLimitError,
  evaluateInstructorDayFahrlg,
  loadSchoolFahrlgConfig,
} from './fahrlgCompliance.js';
import {
  cancelRideReminderJobs,
  enqueueRideReassignedNotice,
  enqueueSchoolAbsenceCancelledNotice,
  syncRideReminderJob,
  triggerNotificationWorkerSoon,
} from './notifications.js';
import { linkBuddyHandoverRidesTx, loadSchoolRideBuddies } from './rideBuddies.js';
import {
  computeEffectiveBlockWindow,
  doesScheduleTimeBlockApplyToInstructor,
  loadSchoolScheduleTimeBlocks,
} from './scheduleTimeBlocks.js';
import { isRideActiveStatus } from './trainingRules.js';
import {
  checkVehicleSlotAvailability,
  loadSchoolVehicleAvailabilityRules,
} from './vehicleAvailability.js';
import { loadSchoolVehicleBlockedPeriods } from './vehicleBlockers.js';
import {
  combineTransmissions,
  isEscortPkwVehicleType,
  isMotorcycleLicenseClass,
  isPkwVehicleType,
  matchesPairedVehicleCategory,
} from './vehicles.js';
import {
  loadInstructorBlockedPeriods,
  loadInstructorFavoriteIds,
  loadInstructorLessons,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadSchoolInstructors,
  loadSchoolLessons,
} from './workspace.js';

export interface NormalizedAbsenceWindow {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
}

const berlinDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const berlinTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function parseDatetimeToBerlin(raw: string): { date: string; time: string } | null {
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return null;
  const date = berlinDateFmt.format(dt);
  const timeRaw = berlinTimeFmt.format(dt).slice(0, 5);
  const time = timeRaw === '24:00' ? '23:59' : timeRaw;
  if (!isValidIsoDate(date) || !isValidTime(time)) return null;
  return { date, time };
}

/**
 * Normalizes either explicit date/time bounds or ISO datetime bounds into a validated Berlin window.
 */
export function normalizeAbsenceWindow(input: {
  startDate?: string | null;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  startDatetime?: string | null;
  endDatetime?: string | null;
}): NormalizedAbsenceWindow {
  let startDate = input.startDate?.trim() || '';
  let endDate = input.endDate?.trim() || '';
  let startTime = input.startTime?.trim() || '00:00';
  let endTime = input.endTime?.trim() || '23:59';

  if (input.startDatetime?.trim()) {
    const parsed = parseDatetimeToBerlin(input.startDatetime.trim());
    if (!parsed) {
      throw new Error('Ungültiger Startzeitpunkt für den Ausfallzeitraum.');
    }
    startDate = parsed.date;
    startTime = parsed.time;
  }
  if (input.endDatetime?.trim()) {
    const parsed = parseDatetimeToBerlin(input.endDatetime.trim());
    if (!parsed) {
      throw new Error('Ungültiger Endzeitpunkt für den Ausfallzeitraum.');
    }
    endDate = parsed.date;
    endTime = parsed.time;
  }

  if (!endDate && startDate) endDate = startDate;
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    throw new Error('Bitte gültiges Start- und Enddatum (JJJJ-MM-TT) angeben.');
  }
  if (endDate < startDate) {
    throw new Error('Das Enddatum darf nicht vor dem Startdatum liegen.');
  }
  if (!isValidTime(startTime) || !isValidTime(endTime)) {
    throw new Error('Bitte gültige Start- und Endzeit (HH:MM) angeben.');
  }
  if (startDate === endDate && endTime <= startTime) {
    throw new Error('Die Endzeit muss bei eintägiger Abwesenheit nach der Startzeit liegen.');
  }
  const dates = getDatesInRange(startDate, endDate);
  if (dates.length === 0 || dates.length > 31) {
    throw new Error('Der Ausfallzeitraum darf maximal 31 Kalendertage umfassen.');
  }
  return { startDate, endDate, startTime, endTime };
}

function doesRideOverlapAbsenceWindow(
  ride: Pick<PlannedRideDto, 'date' | 'startTime' | 'endTime'>,
  win: NormalizedAbsenceWindow,
): boolean {
  if (ride.date < win.startDate || ride.date > win.endDate) return false;
  const rStart = timeToMinutes(ride.startTime);
  const rEnd = timeToMinutes(ride.endTime);
  const dayStart = ride.date === win.startDate ? timeToMinutes(win.startTime) : 0;
  const dayEnd = ride.date === win.endDate ? timeToMinutes(win.endTime) : 23 * 60 + 59;
  return rangesOverlap(rStart, rEnd, dayStart, dayEnd);
}

function getWindowDayRange(
  date: string,
  win: NormalizedAbsenceWindow,
): { startTime: string; endTime: string } {
  const startTime = date === win.startDate ? win.startTime : '00:00';
  const endTime = date === win.endDate ? win.endTime : '23:59';
  return { startTime, endTime };
}

/**
 * Checks whether a primary vehicle (plus optional secondary) satisfies the student's license class & transmission rules.
 */
export function isVehicleCompatibleForRide(params: {
  vehicle: VehicleDto;
  studentLicenseClass: LicenseClass;
  requiredTransmission: RideTransmissionType;
  category: RideCategory;
}): boolean {
  const { vehicle, studentLicenseClass, requiredTransmission, category } = params;
  if (!vehicle.isActive) return false;

  if (isMotorcycleLicenseClass(studentLicenseClass)) {
    if (vehicle.vehicleType !== 'motorcycle') return false;
    return (
      vehicle.compatibleClasses.length === 0 ||
      vehicle.compatibleClasses.includes(studentLicenseClass)
    );
  }

  if (vehicle.vehicleType === 'trailer' || vehicle.vehicleType === 'motorcycle' || vehicle.vehicleType === 'support_vehicle') {
    return false;
  }

  // Automatic vs manual check
  if (requiredTransmission === 'manual' && vehicle.vehicleType === 'car_automatic') {
    return false;
  }
  if (requiredTransmission === 'manual' && vehicle.transmission === 'automatic') {
    return false;
  }
  if (requiredTransmission === 'automatic' && vehicle.transmission === 'manual' && studentLicenseClass === 'B78') {
    return false;
  }
  if (studentLicenseClass === 'B' && vehicle.transmission === 'automatic' && category === 'practical_exam') {
    return false;
  }

  if (studentLicenseClass === 'BE') {
    // Towing car for BE
    return isPkwVehicleType(vehicle.vehicleType);
  }

  if (vehicle.compatibleClasses.length > 0 && !vehicle.compatibleClasses.includes(studentLicenseClass)) {
    // Allow manual B vehicle for B197 manual units if compatibleClasses didn't explicitly exclude B197
    if (
      studentLicenseClass === 'B197' &&
      vehicle.transmission === 'manual' &&
      vehicle.compatibleClasses.includes('B')
    ) {
      return true;
    }
    if (
      studentLicenseClass === 'B197' &&
      vehicle.transmission === 'automatic' &&
      vehicle.compatibleClasses.includes('B78')
    ) {
      return true;
    }
    return false;
  }

  return true;
}

function isVehicleFreeForInstructorSlot(params: {
  vehicleId: string;
  vehicle?: VehicleDto;
  instructorId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  excludeRideId: string;
  schoolRides: PlannedRideDto[];
  vehicleBlockers: VehicleBlockedPeriodDto[];
  vehicleAvailabilityRules: VehicleAvailabilityRuleDto[];
}): { free: boolean; reason: string | null } {
  const reqStart = timeToMinutes(params.startTime);
  const reqEnd = timeToMinutes(params.endTime);

  for (const r of params.schoolRides) {
    if (r.id === params.excludeRideId) continue;
    if (!isRideActiveStatus(r.status) || r.date !== params.date) continue;
    if (r.vehicleId !== params.vehicleId && r.secondaryVehicleId !== params.vehicleId) continue;
    if (rangesOverlap(reqStart, reqEnd, timeToMinutes(r.startTime), timeToMinutes(r.endTime))) {
      return {
        free: false,
        reason: `Fahrzeug ${r.vehicleCode || 'belegt'} ist von ${r.startTime}–${r.endTime} Uhr bereits belegt`,
      };
    }
  }

  const startUtc = berlinLocalToUtcDate(params.date, params.startTime);
  const endUtc = berlinLocalToUtcDate(params.date, params.endTime);
  if (startUtc && endUtc) {
    for (const blk of params.vehicleBlockers) {
      if (blk.vehicleId !== params.vehicleId) continue;
      if (
        startUtc.getTime() < new Date(blk.endAt).getTime() &&
        new Date(blk.startAt).getTime() < endUtc.getTime()
      ) {
        return {
          free: false,
          reason: `Fahrzeug ist wegen Werkstatt-/Lade-Blocker gesperrt`,
        };
      }
    }
  }

  if (params.vehicle && params.vehicle.availabilityMode === 'scheduled_windows') {
    const avail = checkVehicleSlotAvailability({
      vehicle: params.vehicle,
      rules: params.vehicleAvailabilityRules,
      instructorId: params.instructorId,
      dateIso: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
    });
    if (!avail.available) {
      return {
        free: false,
        reason: avail.assignedInstructorName
          ? `Fahrzeug ist in diesem Zeitfenster ${avail.assignedInstructorName} zugewiesen`
          : 'Fahrzeug hat für diesen Fahrlehrer kein freies Zuweisungsfenster',
      };
    }
  }

  if (params.vehicle?.isElectric) {
    const simulatedRide: PlannedRideDto = {
      id: params.excludeRideId,
      instructorId: params.instructorId,
      studentId: 'sim-student',
      branchId: null,
      vehicleId: params.vehicleId,
      secondaryVehicleId: null,
      transmission: params.vehicle.transmission,
      vehicleCode: params.vehicle.code,
      vehicleLabel: params.vehicle.label,
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      category: 'regular',
      date: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
      durationMin: params.durationMin,
      pickupType: 'home',
      pickupLabel: '',
      pickupAddress: '',
      pickupLat: null,
      pickupLng: null,
      dropoffType: 'home',
      dropoffLabel: '',
      dropoffAddress: '',
      dropoffLat: null,
      dropoffLng: null,
      estimatedDeadheadMin: 0,
      estimatedDeadheadKm: 0,
      status: 'confirmed',
      aiNote: null,
      source: 'manual',
    };
    const evViolations = evaluateEvVehicleDayChain({
      vehicle: params.vehicle,
      date: params.date,
      rides: [...params.schoolRides.filter((r) => r.id !== params.excludeRideId), simulatedRide],
    });
    if (evViolations.some((v) => v.rideId === params.excludeRideId)) {
      return {
        free: false,
        reason: `E-Auto-Reichweitenlimit (${params.vehicle.code}) ohne Ladefenster überschritten`,
      };
    }
  }

  return { free: true, reason: null };
}

/**
 * Computes affected rides and ranked eligible substitute instructors across the school for an absence window.
 */
export async function previewInstructorAbsence(params: {
  schoolId: string;
  absentInstructorId: string;
  windowInput: {
    startDate?: string | null;
    endDate?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    startDatetime?: string | null;
    endDatetime?: string | null;
  };
  db?: pg.Pool | pg.PoolClient;
}): Promise<InstructorAbsencePreviewResponseDto> {
  const db = params.db ?? getPool();
  const win = normalizeAbsenceWindow(params.windowInput);

  const [
    schoolInstructors,
    vehicles,
    schoolLessons,
    students,
    scheduleTimeBlocks,
    vehicleBlockers,
    vehicleAvailabilityRules,
    examSessions,
    fahrlgConfig,
  ] = await Promise.all([
    loadSchoolInstructors(params.schoolId, db),
    loadInstructorVehicles(params.schoolId, db),
    loadSchoolLessons(params.schoolId, undefined, db),
    loadInstructorStudents(params.schoolId, undefined, undefined, db, {
      targetInstructorId: params.absentInstructorId,
    }),
    loadSchoolScheduleTimeBlocks(params.schoolId, {
      fromDate: win.startDate,
      toDate: win.endDate,
      db,
    }).catch(() => [] as ScheduleTimeBlockDto[]),
    loadSchoolVehicleBlockedPeriods(params.schoolId, {
      fromIso: win.startDate,
      toIso: win.endDate,
      db,
    }).catch(() => [] as VehicleBlockedPeriodDto[]),
    loadSchoolVehicleAvailabilityRules(params.schoolId, { db }).catch(
      () => [] as VehicleAvailabilityRuleDto[],
    ),
    loadSchoolExamSessions(params.schoolId, db, {
      fromDate: win.startDate,
      toDate: win.endDate,
    }).catch(() => []),
    loadSchoolFahrlgConfig(params.schoolId, db),
  ]);

  const absentInstructor = schoolInstructors.find((i) => i.id === params.absentInstructorId);
  if (!absentInstructor) {
    throw new Error('Ausgewählter Fahrlehrer gehört nicht zu dieser Fahrschule.');
  }

  const otherInstructors = schoolInstructors.filter(
    (i) => i.isActive && i.id !== params.absentInstructorId,
  );
  const blockedByInstructor = new Map<string, BlockedPeriodDto[]>();
  const favByInstructor = new Map<string, Set<string>>();

  await Promise.all(
    otherInstructors.map(async (cand) => {
      const [blks, favs] = await Promise.all([
        loadInstructorBlockedPeriods(cand.id, db).catch(() => [] as BlockedPeriodDto[]),
        loadInstructorFavoriteIds(cand.id, db).catch(() => [] as string[]),
      ]);
      blockedByInstructor.set(cand.id, blks);
      favByInstructor.set(cand.id, new Set(favs));
    }),
  );

  const studentMap = new Map(students.map((s) => [s.id, s]));
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  const affectedRides = schoolLessons.filter(
    (r) =>
      r.instructorId === params.absentInstructorId &&
      r.status !== 'completed' &&
      isRideActiveStatus(r.status) &&
      doesRideOverlapAbsenceWindow(r, win),
  );

  const affectedPreviews: AbsenceAffectedRidePreviewDto[] = affectedRides.map((ride) => {
    const stu = studentMap.get(ride.studentId);
    const licenseClass: LicenseClass = stu?.licenseClass ?? 'B';
    const rStart = timeToMinutes(ride.startTime);
    const rEnd = timeToMinutes(ride.endTime);

    const candidates: AbsenceCandidateInstructorDto[] = otherInstructors.map((cand) => {
      const ineligibleReasons: string[] = [];

      // 1. Time availability
      let timeAvailable = true;
      const candRides = schoolLessons.filter(
        (r) =>
          r.instructorId === cand.id &&
          r.id !== ride.id &&
          r.date === ride.date &&
          isRideActiveStatus(r.status),
      );
      const rideConflict = candRides.find((r) =>
        rangesOverlap(rStart, rEnd, timeToMinutes(r.startTime), timeToMinutes(r.endTime)),
      );
      if (rideConflict) {
        timeAvailable = false;
        ineligibleReasons.push(
          `Bereits Fahrstunde um ${rideConflict.startTime}–${rideConflict.endTime} Uhr`,
        );
      }

      const candBlocks = blockedByInstructor.get(cand.id) ?? [];
      const blockedDay = candBlocks.find((b) => b.startDate <= ride.date && b.endDate >= ride.date);
      if (blockedDay) {
        timeAvailable = false;
        ineligibleReasons.push(`Abwesend gemeldet (${blockedDay.label})`);
      }

      for (const tb of scheduleTimeBlocks) {
        if (tb.blockDate !== ride.date) continue;
        if (!doesScheduleTimeBlockApplyToInstructor(tb, cand.id)) continue;
        const winEff = computeEffectiveBlockWindow(tb);
        if (rangesOverlap(rStart, rEnd, winEff.effStartMin, winEff.effEndMin)) {
          timeAvailable = false;
          ineligibleReasons.push(
            `Zeitblock „${tb.title}“ (${tb.startTime}–${tb.endTime} Uhr)`,
          );
          break;
        }
      }

      for (const ex of examSessions) {
        if (ex.examDate !== ride.date || ex.instructorId !== cand.id) continue;
        const exHit = ex.slots.some((er) => {
          const examOverlap =
            isRideActiveStatus(er.examStatus) &&
            rangesOverlap(
              rStart,
              rEnd,
              timeToMinutes(er.examStartTime),
              timeToMinutes(er.examEndTime),
            );
          const warmUpOverlap =
            Boolean(er.warmUpStatus && er.warmUpStartTime && er.warmUpEndTime) &&
            isRideActiveStatus(er.warmUpStatus!) &&
            rangesOverlap(
              rStart,
              rEnd,
              timeToMinutes(er.warmUpStartTime!),
              timeToMinutes(er.warmUpEndTime!),
            );
          return examOverlap || warmUpOverlap;
        });
        if (exHit) {
          timeAvailable = false;
          ineligibleReasons.push(`Eigener Prüfungstag (${ex.examLocationLabel})`);
          break;
        }
      }

      // 2. License class check
      const teachingClasses =
        cand.teachingLicenseClasses && cand.teachingLicenseClasses.length > 0
          ? cand.teachingLicenseClasses
          : null;
      const licenseClassCompatible =
        teachingClasses === null || teachingClasses.includes(licenseClass);
      if (!licenseClassCompatible) {
        ineligibleReasons.push(`Keine Fahrlehrerlaubnis für Klasse ${licenseClass}`);
      }

      // 3. Vehicle & transmission compatibility
      const compatibleVehicles: AbsenceCandidateVehicleDto[] = [];
      const origVehicle = ride.vehicleId ? vehicleMap.get(ride.vehicleId) : undefined;
      const candidatePool: VehicleDto[] = [];
      if (origVehicle) candidatePool.push(origVehicle);
      for (const v of vehicles) {
        if (v.id !== ride.vehicleId) candidatePool.push(v);
      }

      const needsTrailer =
        licenseClass === 'BE' &&
        (Boolean(ride.secondaryVehicleId) || ride.category !== 'regular');
      const needsEscort = isMotorcycleLicenseClass(licenseClass);

      for (const veh of candidatePool) {
        if (
          !isVehicleCompatibleForRide({
            vehicle: veh,
            studentLicenseClass: licenseClass,
            requiredTransmission: ride.transmission,
            category: ride.category,
          })
        ) {
          continue;
        }
        const freeCheck = isVehicleFreeForInstructorSlot({
          vehicleId: veh.id,
          vehicle: veh,
          instructorId: cand.id,
          date: ride.date,
          startTime: ride.startTime,
          endTime: ride.endTime,
          durationMin: ride.durationMin,
          excludeRideId: ride.id,
          schoolRides: schoolLessons,
          vehicleBlockers,
          vehicleAvailabilityRules,
        });
        if (!freeCheck.free) continue;

        let secVeh: VehicleDto | undefined;
        const needsPaired = Boolean(veh.requiresPairedVehicle);
        if (needsTrailer || needsEscort || needsPaired) {
          const origSec = ride.secondaryVehicleId
            ? vehicleMap.get(ride.secondaryVehicleId)
            : undefined;
          const secPool = origSec
            ? [origSec, ...vehicles.filter((v) => v.id !== origSec.id)]
            : vehicles;
          secVeh = secPool.find((sv) => {
            if (!sv.isActive || sv.id === veh.id) return false;
            if (needsPaired) {
              if (veh.pairedVehicleId && sv.id !== veh.pairedVehicleId) return false;
              if (
                !veh.pairedVehicleId &&
                !matchesPairedVehicleCategory(sv, veh.pairedVehicleCategory, veh)
              ) {
                return false;
              }
            }
            if (needsTrailer && sv.vehicleType !== 'trailer') return false;
            if (needsEscort && !isEscortPkwVehicleType(sv.vehicleType)) return false;
            return isVehicleFreeForInstructorSlot({
              vehicleId: sv.id,
              vehicle: sv,
              instructorId: cand.id,
              date: ride.date,
              startTime: ride.startTime,
              endTime: ride.endTime,
              durationMin: ride.durationMin,
              excludeRideId: ride.id,
              schoolRides: schoolLessons,
              vehicleBlockers,
              vehicleAvailabilityRules,
            }).free;
          });
          if ((needsTrailer || needsPaired) && !secVeh) continue;
        }

        compatibleVehicles.push({
          vehicleId: veh.id,
          vehicleCode: veh.code,
          vehicleLabel: veh.label,
          vehicleType: veh.vehicleType,
          transmission: veh.transmission,
          isOriginalRideVehicle: veh.id === ride.vehicleId,
          isInstructorDefaultVehicle: veh.defaultInstructorId === cand.id,
          secondaryVehicleId: secVeh?.id ?? null,
          secondaryVehicleCode: secVeh?.code ?? null,
          secondaryVehicleLabel: secVeh?.label ?? null,
        });
      }

      compatibleVehicles.sort((a, b) => {
        if (a.isOriginalRideVehicle !== b.isOriginalRideVehicle) {
          return a.isOriginalRideVehicle ? -1 : 1;
        }
        if (a.isInstructorDefaultVehicle !== b.isInstructorDefaultVehicle) {
          return a.isInstructorDefaultVehicle ? -1 : 1;
        }
        return a.vehicleCode.localeCompare(b.vehicleCode);
      });

      const vehicleCompatible = compatibleVehicles.length > 0;
      if (!vehicleCompatible) {
        ineligibleReasons.push(
          `Kein freies, kompatibles Fahrzeug (${licenseClass} / ${
            ride.transmission === 'manual' ? 'Schalter' : 'Getriebe'
          }) verfügbar`,
        );
      }

      // 4. FahrlG 495-min & break check
      const fahrlgBefore = evaluateInstructorDayFahrlg({
        instructorId: cand.id,
        date: ride.date,
        rides: schoolLessons.map((r) => ({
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
        config: fahrlgConfig,
      });
      const fahrlgAfter = evaluateInstructorDayFahrlg({
        instructorId: cand.id,
        date: ride.date,
        rides: [
          ...schoolLessons.map((r) => ({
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
            id: ride.id,
            instructorId: cand.id,
            date: ride.date,
            startTime: ride.startTime,
            endTime: ride.endTime,
            durationMin: ride.durationMin,
            category: ride.category,
            status: ride.status,
            isWarmUp: ride.isWarmUp,
          },
        ],
        config: fahrlgConfig,
      });

      const fahrlgOk = !fahrlgAfter.limitExceeded;
      if (!fahrlgOk) {
        ineligibleReasons.push(
          `FahrlG-495-Min.-Limit überschritten (${fahrlgAfter.practicalMinutes}/${fahrlgAfter.maxDailyPracticalMinutes} Min.)`,
        );
      }

      const eligible =
        timeAvailable && licenseClassCompatible && vehicleCompatible && fahrlgOk;
      const isPrimaryOrFavorite =
        stu?.primaryInstructorId === cand.id ||
        Boolean(favByInstructor.get(cand.id)?.has(ride.studentId));
      const bestVeh = compatibleVehicles[0] ?? null;

      return {
        instructorId: cand.id,
        instructorName: cand.fullName,
        role: cand.role,
        eligible,
        ineligibleReasons,
        timeAvailable,
        licenseClassCompatible,
        teachingLicenseClasses: teachingClasses,
        vehicleCompatible,
        fahrlgOk,
        dailyMinutesBefore: fahrlgBefore.practicalMinutes,
        dailyMinutesAfter: fahrlgAfter.practicalMinutes,
        maxDailyPracticalMinutes: fahrlgAfter.maxDailyPracticalMinutes,
        fahrlgLimitExceeded: fahrlgAfter.limitExceeded,
        fahrlgBreakViolation: fahrlgAfter.breakViolation,
        fahrlgWarnings: fahrlgAfter.warnings,
        isPrimaryOrFavorite,
        compatibleVehicles,
        recommendedVehicleId: bestVeh?.vehicleId ?? null,
        recommendedSecondaryVehicleId: bestVeh?.secondaryVehicleId ?? null,
      };
    });

    candidates.sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      const aOrigVeh = a.compatibleVehicles.some((v) => v.isOriginalRideVehicle) ? 0 : 1;
      const bOrigVeh = b.compatibleVehicles.some((v) => v.isOriginalRideVehicle) ? 0 : 1;
      if (aOrigVeh !== bOrigVeh) return aOrigVeh - bOrigVeh;
      if (a.isPrimaryOrFavorite !== b.isPrimaryOrFavorite) {
        return a.isPrimaryOrFavorite ? -1 : 1;
      }
      if (a.dailyMinutesAfter !== b.dailyMinutesAfter) {
        return a.dailyMinutesAfter - b.dailyMinutesAfter;
      }
      return a.instructorName.localeCompare(b.instructorName);
    });

    const best = candidates.find((c) => c.eligible) ?? null;

    return {
      rideId: ride.id,
      date: ride.date,
      startTime: ride.startTime,
      endTime: ride.endTime,
      durationMin: ride.durationMin,
      category: ride.category,
      status: ride.status,
      isPublished: ride.isPublished !== false,
      studentId: ride.studentId,
      studentName: stu?.fullName ?? 'Fahrschüler',
      licenseClass,
      vehicleId: ride.vehicleId,
      secondaryVehicleId: ride.secondaryVehicleId,
      vehicleCode: ride.vehicleCode,
      vehicleLabel: ride.vehicleLabel,
      transmission: ride.transmission,
      pickupLabel: ride.pickupLabel,
      pickupAddress: ride.pickupAddress,
      dropoffLabel: ride.dropoffLabel,
      dropoffAddress: ride.dropoffAddress,
      candidates,
      recommendedSubstituteId: best?.instructorId ?? null,
      recommendedVehicleId: best?.recommendedVehicleId ?? null,
      recommendedSecondaryVehicleId: best?.recommendedSecondaryVehicleId ?? null,
    };
  });

  const reassignableCount = affectedPreviews.filter(
    (r) => r.recommendedSubstituteId !== null,
  ).length;

  return {
    absentInstructorId: params.absentInstructorId,
    absentInstructorName: absentInstructor.fullName,
    startDate: win.startDate,
    endDate: win.endDate,
    startTime: win.startTime,
    endTime: win.endTime,
    affectedRides: affectedPreviews,
    summary: {
      totalAffectedCount: affectedPreviews.length,
      reassignableCount,
      withoutCandidateCount: affectedPreviews.length - reassignableCount,
    },
  };
}

/**
 * Applies interactive substitution/cancellation decisions atomically, creates 'absence_sick' blocks,
 * updates notification jobs, and writes an audit record.
 */
export async function applyInstructorAbsence(params: {
  schoolId: string;
  absentInstructorId: string;
  callerUserId: string;
  callerIp: string;
  payload: InstructorAbsenceApplyPayload;
}): Promise<InstructorAbsenceApplyResponseDto> {
  const win = normalizeAbsenceWindow(params.payload);
  const createAbsenceBlock = params.payload.createAbsenceBlock !== false;
  const notifyStudents = params.payload.notifyStudents !== false;
  const studentNote = params.payload.studentNote?.trim() || null;
  const blockTitle = params.payload.blockTitle?.trim() || 'Krankheitsbedingter Ausfall';

  const [schoolInstructors, vehicles, fahrlgConfig] = await Promise.all([
    loadSchoolInstructors(params.schoolId),
    loadInstructorVehicles(params.schoolId),
    loadSchoolFahrlgConfig(params.schoolId),
  ]);
  const absentInstructor = schoolInstructors.find((i) => i.id === params.absentInstructorId);
  if (!absentInstructor) {
    throw Object.assign(
      new Error('Ausgewählter Fahrlehrer gehört nicht zu dieser Fahrschule.'),
      { statusCode: 404 },
    );
  }
  const instructorMap = new Map(schoolInstructors.map((i) => [i.id, i]));
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  interface PostReassignMailTask {
    lessonId: string;
    newInstructorId: string;
    newInstructorName: string;
    originalInstructorName: string;
    studentId: string;
    studentEmail: string | null;
    studentName: string;
    studentIsActive: boolean;
    studentAccountStatus: string | null;
    reminderEmailsEnabled: boolean;
    lessonDate: string;
    startTime: string;
    endTime: string;
    durationMin: number;
    category: RideCategory;
    vehicleLabel: string;
    pickupLabel: string;
    pickupAddress: string;
    dropoffLabel: string;
    dropoffAddress: string;
  }

  interface PostCancelMailTask {
    lessonId: string;
    instructorId: string;
    studentId: string;
    studentEmail: string | null;
    studentName: string;
    instructorName: string;
    studentIsActive: boolean;
    studentAccountStatus: string | null;
    reminderEmailsEnabled: boolean;
    lessonDate: string;
    startTime: string;
    endTime: string;
    durationMin: number;
    category: RideCategory;
    vehicleLabel: string;
    pickupLabel: string;
    pickupAddress: string;
  }

  const txResult = await withTransaction(async (client) => {
    const schoolLessonsNow = await loadSchoolLessons(params.schoolId, vehicles, client);
    const simulatedRides = schoolLessonsNow.map((r) => ({ ...r }));
    const rideIndexById = new Map(simulatedRides.map((r, idx) => [r.id, idx]));

    let reassignedCount = 0;
    let cancelledCount = 0;
    let keptCount = 0;
    let createdAbsenceBlocksCount = 0;
    const warnings: string[] = [];
    const reassignRideIds: string[] = [];
    const cancelledRideIds: string[] = [];
    const reassignMails: PostReassignMailTask[] = [];
    const cancelMails: PostCancelMailTask[] = [];

    for (const dec of params.payload.decisions) {
      if (dec.action === 'keep') {
        keptCount += 1;
        continue;
      }

      const curRes = await client.query<{
        id: string;
        instructor_id: string;
        original_instructor_id?: string | null;
        student_id: string;
        vehicle_id: string | null;
        secondary_vehicle_id: string | null;
        transmission: RideTransmissionType;
        category: RideCategory | null;
        lesson_date: string;
        start_time: string;
        end_time: string;
        duration_min: number;
        status: LessonStatus;
        is_published?: boolean | null;
        pickup_label: string;
        pickup_address: string;
        dropoff_label: string;
        dropoff_address: string;
        student_name: string;
        student_email: string | null;
        student_license_class: LicenseClass;
        student_is_active: boolean;
        student_account_status: string | null;
        reminder_emails_enabled: boolean | null;
      }>(
        `SELECT r.id, r.instructor_id, r.original_instructor_id, r.student_id,
                r.vehicle_id, r.secondary_vehicle_id, r.transmission, r.category,
                to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                r.start_time, r.end_time, r.duration_min, r.status,
                COALESCE(r.is_published, TRUE) AS is_published,
                r.pickup_label, r.pickup_address, r.dropoff_label, r.dropoff_address,
                s.full_name AS student_name, s.email AS student_email,
                s.license_class AS student_license_class, s.is_active AS student_is_active,
                s.account_status AS student_account_status,
                COALESCE(s.reminder_emails_enabled, TRUE) AS reminder_emails_enabled
           FROM planned_rides r
           JOIN users s ON s.id = r.student_id
          WHERE r.id = $1
            AND (r.school_id = $2 OR r.instructor_id = $2)
            AND r.instructor_id = $3
          FOR UPDATE`,
        [dec.rideId, params.schoolId, params.absentInstructorId],
      );
      const cur = curRes.rows[0];
      if (!cur) {
        throw Object.assign(
          new Error(`Termin ${dec.rideId} wurde nicht gefunden oder gehört nicht zum gewählten Fahrlehrer.`),
          { statusCode: 404 },
        );
      }
      if (!isRideActiveStatus(cur.status) || cur.status === 'completed') {
        throw Object.assign(
          new Error(`Termin ${dec.rideId} ist bereits abgeschlossen oder abgesagt.`),
          { statusCode: 409 },
        );
      }

      const lessonDate = String(cur.lesson_date).slice(0, 10);
      const startTime = normalizePgTime(String(cur.start_time));
      const endTime = normalizePgTime(String(cur.end_time));
      const cat: RideCategory = cur.category ?? 'regular';
      const isPublished = cur.is_published !== false;

      if (dec.action === 'cancel_by_school') {
        const cancelReason =
          studentNote || 'Krankheitsbedingter Ausfall (durch Fahrschule abgesagt)';
        await client.query(
          `UPDATE planned_rides
              SET status = 'cancelled_by_school',
                  cancellation_reason = $1,
                  cancelled_at = NOW(),
                  billing_sync_status = 'ignored',
                  was_manually_modified = TRUE,
                  updated_at = NOW()
            WHERE id = $2`,
          [cancelReason, cur.id],
        );

        const simIdx = rideIndexById.get(cur.id);
        if (simIdx !== undefined) {
          simulatedRides[simIdx].status = 'cancelled_by_school';
        }
        cancelledCount += 1;
        cancelledRideIds.push(cur.id);

        if (notifyStudents && isPublished) {
          const veh = cur.vehicle_id ? vehicleMap.get(cur.vehicle_id) : undefined;
          cancelMails.push({
            lessonId: cur.id,
            instructorId: cur.instructor_id,
            studentId: cur.student_id,
            studentEmail: cur.student_email,
            studentName: cur.student_name,
            instructorName: absentInstructor.fullName,
            studentIsActive: cur.student_is_active,
            studentAccountStatus: cur.student_account_status,
            reminderEmailsEnabled: cur.reminder_emails_enabled !== false,
            lessonDate,
            startTime,
            endTime,
            durationMin: Number(cur.duration_min) || 45,
            category: cat,
            vehicleLabel: veh ? `${veh.code} (${veh.label})` : 'Ausbildungsfahrzeug',
            pickupLabel: cur.pickup_label,
            pickupAddress: cur.pickup_address,
          });
        }
        continue;
      }

      // action === 'reassign'
      const subId = dec.substituteInstructorId?.trim();
      const subInst = subId ? instructorMap.get(subId) : undefined;
      if (!subInst || !subInst.isActive || subInst.id === params.absentInstructorId) {
        throw Object.assign(
          new Error('Bitte einen aktiven Vertretungsfahrlehrer aus derselben Fahrschule auswählen.'),
          { statusCode: 400 },
        );
      }

      if (
        subInst.teachingLicenseClasses &&
        subInst.teachingLicenseClasses.length > 0 &&
        !subInst.teachingLicenseClasses.includes(cur.student_license_class)
      ) {
        throw new ScheduleConflictError(
          'INSTRUCTOR_CONFLICT',
          `${subInst.fullName} besitzt keine Fahrlehrerlaubnis für Klasse ${cur.student_license_class}.`,
        );
      }

      const targetVehicleId = dec.vehicleId !== undefined ? dec.vehicleId : cur.vehicle_id;
      const targetSecondaryId =
        dec.secondaryVehicleId !== undefined ? dec.secondaryVehicleId : cur.secondary_vehicle_id;
      const targetVeh = targetVehicleId ? vehicleMap.get(targetVehicleId) : undefined;
      const targetSecVeh = targetSecondaryId ? vehicleMap.get(targetSecondaryId) : undefined;

      if (targetVeh) {
        if (
          !isVehicleCompatibleForRide({
            vehicle: targetVeh,
            studentLicenseClass: cur.student_license_class,
            requiredTransmission: cur.transmission,
            category: cat,
          })
        ) {
          throw new ScheduleConflictError(
            'VEHICLE_CONFLICT',
            `Fahrzeug ${targetVeh.code} ist für ${cur.student_name} (${cur.student_license_class}) nicht getriebe-/klassenkompatibel.`,
          );
        }
      }

      if (targetVeh?.requiresPairedVehicle) {
        if (
          !targetSecVeh ||
          !targetSecVeh.isActive ||
          targetSecVeh.id === targetVeh.id ||
          (targetVeh.pairedVehicleId && targetSecVeh.id !== targetVeh.pairedVehicleId) ||
          (!targetVeh.pairedVehicleId &&
            !matchesPairedVehicleCategory(
              targetSecVeh,
              targetVeh.pairedVehicleCategory,
              targetVeh,
            ))
        ) {
          throw new ScheduleConflictError(
            'VEHICLE_CONFLICT',
            `Fahrzeug ${targetVeh.code} erfordert ein gültiges gekoppeltes Partnerfahrzeug.`,
          );
        }
      }

      const targetTx: RideTransmissionType = targetVeh
        ? combineTransmissions(targetVeh.transmission, targetSecVeh?.transmission)
        : cur.transmission;

      // Cumulative conflict check (rides + vehicle blockers + schedule_time_blocks)
      await checkRideConflictsTx(client, {
        schoolId: params.schoolId,
        excludeLessonId: cur.id,
        candidates: [
          {
            id: cur.id,
            instructorId: subInst.id,
            studentId: cur.student_id,
            vehicleId: targetVehicleId ?? null,
            secondaryVehicleId: targetSecondaryId ?? null,
            date: lessonDate,
            startTime,
            endTime,
            status: cur.status,
          },
        ],
      });

      const simIdx = rideIndexById.get(cur.id);
      if (simIdx !== undefined) {
        simulatedRides[simIdx] = {
          ...simulatedRides[simIdx],
          instructorId: subInst.id,
          vehicleId: targetVehicleId ?? null,
          secondaryVehicleId: targetSecondaryId ?? null,
          transmission: targetTx,
        };
      }

      const fahrlgDay = evaluateInstructorDayFahrlg({
        instructorId: subInst.id,
        date: lessonDate,
        rides: simulatedRides.map((r) => ({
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
        config: fahrlgConfig,
      });

      if (fahrlgDay.limitExceeded) {
        const canOverride =
          fahrlgConfig.fahrlgEnforcementMode === 'warn_only' &&
          Boolean(params.payload.confirmFahrlgOverride);
        if (!canOverride) {
          throw new FahrlgLimitError(
            `${subInst.fullName} würde am ${formatDateDe(lessonDate)} das § 28 FahrlG-Tageslimit überschreiten (${fahrlgDay.practicalMinutes}/${fahrlgDay.maxDailyPracticalMinutes} Min.).`,
            {
              ...fahrlgDay,
              enforcementMode: fahrlgConfig.fahrlgEnforcementMode,
              canOverrideWithConfirmation: fahrlgConfig.fahrlgEnforcementMode === 'warn_only',
            },
          );
        }
        warnings.push(...fahrlgDay.warnings);
      } else if (fahrlgDay.breakViolation) {
        warnings.push(...fahrlgDay.warnings);
      }

      await client.query(
        `UPDATE planned_rides
            SET instructor_id = $1,
                original_instructor_id = COALESCE(original_instructor_id, $2),
                vehicle_id = $3,
                secondary_vehicle_id = $4,
                transmission = $5,
                was_manually_modified = TRUE,
                updated_at = NOW()
          WHERE id = $6`,
        [
          subInst.id,
          cur.instructor_id,
          targetVehicleId ?? null,
          targetSecondaryId ?? null,
          targetTx,
          cur.id,
        ],
      );

      reassignedCount += 1;
      reassignRideIds.push(cur.id);

      if (notifyStudents && isPublished) {
        reassignMails.push({
          lessonId: cur.id,
          newInstructorId: subInst.id,
          newInstructorName: subInst.fullName,
          originalInstructorName: absentInstructor.fullName,
          studentId: cur.student_id,
          studentEmail: cur.student_email,
          studentName: cur.student_name,
          studentIsActive: cur.student_is_active,
          studentAccountStatus: cur.student_account_status,
          reminderEmailsEnabled: cur.reminder_emails_enabled !== false,
          lessonDate,
          startTime,
          endTime,
          durationMin: Number(cur.duration_min) || 45,
          category: cat,
          vehicleLabel: targetVeh ? `${targetVeh.code} (${targetVeh.label})` : 'Ausbildungsfahrzeug',
          pickupLabel: cur.pickup_label,
          pickupAddress: cur.pickup_address,
          dropoffLabel: cur.dropoff_label,
          dropoffAddress: cur.dropoff_address,
        });
      }

      const buddies = await loadSchoolRideBuddies(params.schoolId, client).catch(() => []);
      if (buddies.length > 0) {
        const subStudents = await loadInstructorStudents(
          params.schoolId,
          vehicles,
          undefined,
          client,
          { targetInstructorId: subInst.id },
        ).catch(() => [] as StudentDto[]);
        await linkBuddyHandoverRidesTx(client, {
          schoolId: params.schoolId,
          instructorId: subInst.id,
          dates: [lessonDate],
          students: subStudents,
          rideBuddies: buddies,
        }).catch(() => 0);
      }
    }

    if (createAbsenceBlock) {
      const existingBlocks = await loadSchoolScheduleTimeBlocks(params.schoolId, {
        fromDate: win.startDate,
        toDate: win.endDate,
        instructorId: params.absentInstructorId,
        includeSchoolWide: false,
        db: client,
      }).catch(() => [] as ScheduleTimeBlockDto[]);

      for (const dateIso of getDatesInRange(win.startDate, win.endDate)) {
        const dayWin = getWindowDayRange(dateIso, win);
        if (dayWin.endTime <= dayWin.startTime) continue;
        const alreadyBlocked = existingBlocks.some(
          (b) =>
            b.blockDate === dateIso &&
            b.instructorId === params.absentInstructorId &&
            b.blockCategory === 'absence_sick' &&
            b.startTime === dayWin.startTime &&
            b.endTime === dayWin.endTime,
        );
        if (alreadyBlocked) continue;

        await client.query(
          `INSERT INTO schedule_time_blocks (
             school_id, instructor_id, branch_id, block_category, title,
             block_date, start_time, end_time, buffer_before_min, buffer_after_min, created_by_user_id
           ) VALUES ($1, $2, NULL, 'absence_sick', $3, $4::date, $5::time, $6::time, 0, 0, $7)`,
          [
            params.schoolId,
            params.absentInstructorId,
            blockTitle,
            dateIso,
            dayWin.startTime,
            dayWin.endTime,
            params.callerUserId,
          ],
        );
        createdAbsenceBlocksCount += 1;
      }
    }

    return {
      reassignedCount,
      cancelledCount,
      keptCount,
      createdAbsenceBlocksCount,
      warnings: Array.from(new Set(warnings)),
      reassignRideIds,
      cancelledRideIds,
      reassignMails,
      cancelMails,
    };
  });

  // Post-commit reminder syncs & student mails
  for (const rid of txResult.cancelledRideIds) {
    await cancelRideReminderJobs(rid, 'Ausfallbedingt durch Fahrschule abgesagt').catch(() => {});
  }
  for (const rid of txResult.reassignRideIds) {
    await cancelRideReminderJobs(rid, 'Vertretungsfahrlehrer zugewiesen').catch(() => {});
    await syncRideReminderJob(rid).catch(() => {});
  }

  let notificationsQueued = 0;
  for (const mail of txResult.reassignMails) {
    const res = await enqueueRideReassignedNotice({
      ...mail,
      note: studentNote,
    }).catch(() => ({ queued: false }));
    if (res.queued) notificationsQueued += 1;
  }
  for (const mail of txResult.cancelMails) {
    const res = await enqueueSchoolAbsenceCancelledNotice({
      ...mail,
      reason: studentNote || 'Krankheitsbedingter Fahrlehrer-Ausfall',
    }).catch(() => ({ queued: false }));
    if (res.queued) notificationsQueued += 1;
  }

  if (notificationsQueued > 0) {
    triggerNotificationWorkerSoon();
  }

  await recordSecurityAuditEvent({
    eventType: 'INSTRUCTOR_ABSENCE_PROCESSED',
    userId: params.callerUserId,
    ip: params.callerIp,
    details: {
      schoolId: params.schoolId,
      absentInstructorId: params.absentInstructorId,
      startDate: win.startDate,
      endDate: win.endDate,
      reassignedCount: txResult.reassignedCount,
      cancelledCount: txResult.cancelledCount,
      keptCount: txResult.keptCount,
      createdAbsenceBlocksCount: txResult.createdAbsenceBlocksCount,
      notificationsQueued,
    },
  });

  const [lessons, schoolLessons, scheduleTimeBlocks] = await Promise.all([
    loadInstructorLessons(params.absentInstructorId, vehicles, undefined, params.schoolId),
    loadSchoolLessons(params.schoolId, vehicles),
    loadSchoolScheduleTimeBlocks(params.schoolId, {
      fromDate: addDays(win.startDate, -30),
    }).catch(() => [] as ScheduleTimeBlockDto[]),
  ]);

  return {
    ok: true,
    reassignedCount: txResult.reassignedCount,
    cancelledCount: txResult.cancelledCount,
    keptCount: txResult.keptCount,
    createdAbsenceBlocksCount: txResult.createdAbsenceBlocksCount,
    notificationsQueued,
    warnings: txResult.warnings,
    lessons,
    schoolLessons,
    scheduleTimeBlocks,
  };
}
