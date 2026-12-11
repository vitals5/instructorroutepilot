import { randomUUID } from 'node:crypto';
import type {
  AiPlanProposal,
  AiPlanningOptions,
  AiUnscheduledItem,
  BlockedPeriodDto,
  BranchDto,
  DarknessWindowDto,
  ExternalStudentBusySlot,
  ExternalVehicleBusySlot,
  FahrlgComplianceConfig,
  InstructorProfileDto,
  PlannedRideDto,
  RideCategory,
  RideTransmissionType,
  ScheduleTimeBlockDto,
  SchoolHolidayPeriodDto,
  SpecialLocationDto,
  SpecialRideChainConfig,
  StudentDto,
  StudentRideBuddyDto,
  TrafficProfileDto,
  VehicleAvailabilityRuleDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import type { AnonymizationSession } from './anonymizer.js';
import { evaluateStudentSlotPreference } from './availabilityWindows.js';
import {
  buildDarknessWindowsForRange,
  type DarknessCalculationOptions,
  isTimeRangeInDarkness,
} from './darkness.js';
import { getDefaultLessonTopicForCategory } from './lessonTopics.js';
import {
  formatDateDe,
  getDatesInRange,
  getIsoWeekNumber,
  getWeekday,
  getWeekdayNumber,
  minutesToTime,
  rangesOverlap,
  timeToMinutes,
} from './dateUtils.js';
import {
  branchToLocation,
  estimateLocationTravel,
  estimateLocationTravelWithTraffic,
  getEndOfDayWeightMultiplier,
  type LocationDescriptor,
  resolveEndOfDayAnchorLocation,
  resolveVehicleDayAnchorLocation,
  type RoadMatrix,
  studentHomeToLocation,
} from './distance.js';
import { isDateBlocked } from './holidays.js';
import {
  checkVehicleSlotAvailability,
  findNextAvailableDateForVehicle,
  getEffectiveVehicleAllowedWindowsForDate,
} from './vehicleAvailability.js';
import {
  findActiveIntensivePeriodForDate,
  getEffectiveMaxBlockUnitsForDate,
  getEffectiveWeeklyTargetForDates,
} from './intensivePeriods.js';
import {
  evaluateEvVehicleDayChain,
  getEffectiveEvChargeDurationMinutes,
  getEffectiveEvMaxDriveMinutes,
  resolveEvChargingLocation,
} from './evCharging.js';
import {
  endpointToLocationDescriptor,
  findMatchingAvailabilitySlotForRide,
  resolveAvailabilityLocationEndpoints,
} from './studentLocations.js';
import {
  DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
  evaluateInstructorDayFahrlg,
} from './fahrlgCompliance.js';
import {
  areActiveRideBuddiesFromMap,
  buildActiveBuddyPairsMap,
  extractFirstName,
} from './rideBuddies.js';
import {
  computeEffectiveBlockWindow,
  doesScheduleTimeBlockApplyToInstructor,
} from './scheduleTimeBlocks.js';
import {
  DEFAULT_AI_PLANNING_OPTIONS,
  getRequiredSpecialUnits,
  isRideActiveStatus,
  isStudentTrainingActive,
  RIDE_CATEGORY_LABELS,
} from './trainingRules.js';
import {
  getPreferredUnitsForSpecialCategory,
  isBundledSpecialRideCategory,
  resolveSpecialRideChainConfig,
} from './specialRideChains.js';
import {
  estimateHandoverTravelMinutes,
  isSameBranchVehicleSwitch,
  isStudentAvailableForWindow,
  validateSchedulePlan,
} from './validator.js';
import {
  getRideUnitsCount,
  isBeTrailerMandatoryCategory,
  isEscortPkwVehicleType,
  isMotorcycleLicenseClass,
  isPkwVehicleType,
  resolveRequiredVehicle,
} from './vehicles.js';

export interface LocalPlannerInput {
  instructorId: string;
  targetInstructorId?: string;
  instructorProfile?: InstructorProfileDto | null;
  rangeStart: string;
  rangeEnd: string;
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  selectedStudentIds?: string[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  rideBuddies?: StudentRideBuddyDto[];
  lockedLessons: PlannedRideDto[];
  externalVehicleBusySlots?: ExternalVehicleBusySlot[];
  externalStudentBusySlots?: ExternalStudentBusySlot[];
  planningOptions?: AiPlanningOptions;
  fahrlgConfig?: FahrlgComplianceConfig | null;
  specialRideChainConfig?: SpecialRideChainConfig | null;
  darknessWindows?: DarknessWindowDto[];
  darknessOptions?: DarknessCalculationOptions;
  roadMatrix?: RoadMatrix;
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
  session: AnonymizationSession;
  usedModel?: string;
  routingSource?: 'osrm' | 'heuristic';
  routingWarning?: string;
}

function formatTxLabel(tx: RideTransmissionType): string {
  if (tx === 'automatic') return 'Automatik';
  if (tx === 'mixed') return 'Kombiniert';
  if (tx === 'none') return 'Ohne Getriebe';
  return 'Schalter';
}

function getEffectiveDayWindow(
  rules: WorkRulesDto,
  date: string,
): { enabled: boolean; start: string; end: string } {
  const weekday = getWeekday(date);
  const weekdayNum = getWeekdayNumber(date);
  const sched = rules.daySchedules?.[weekday];
  if (sched) return sched;
  return {
    enabled: rules.activeDays.includes(weekdayNum),
    start: rules.startTime,
    end: rules.endTime,
  };
}

function getStudentPickupOverride(
  student: StudentDto,
  date: string,
): LocationDescriptor | null {
  const weekdayNum = getWeekdayNumber(date);
  const specific = student.availabilities.find(
    (a) => !a.isExclusion && a.specificDate === date && a.pickupOverrideAddress?.trim(),
  );
  const weekly = student.availabilities.find(
    (a) =>
      !a.isExclusion &&
      a.specificDate === null &&
      a.dayOfWeek === weekdayNum &&
      a.pickupOverrideAddress?.trim(),
  );
  const match = specific ?? weekly;
  if (!match?.pickupOverrideAddress?.trim()) return null;
  return {
    label: `Abholort ${student.fullName}`,
    addressText: match.pickupOverrideAddress.trim(),
    lat: match.pickupOverrideLat ?? null,
    lng: match.pickupOverrideLng ?? null,
  };
}

function slotFreeWithVehicleBuffers(
  candidate: Pick<
    PlannedRideDto,
    | 'studentId'
    | 'branchId'
    | 'vehicleId'
    | 'secondaryVehicleId'
    | 'transmission'
    | 'pickupType'
    | 'pickupLabel'
    | 'dropoffType'
    | 'dropoffLabel'
  >,
  startMin: number,
  endMin: number,
  workRules: WorkRulesDto,
  dayLessons: PlannedRideDto[],
  maxBlockMinutes?: number,
  buddyMap?: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const candidateDummy = candidate as PlannedRideDto;
  for (const existing of dayLessons) {
    if (!isRideActiveStatus(existing.status)) continue;
    const eStart = timeToMinutes(existing.startTime);
    const eEnd = timeToMinutes(existing.endTime);

    if (rangesOverlap(startMin, endMin, eStart, eEnd)) {
      return false;
    }

    const isSameStudent = existing.studentId === candidate.studentId;
    const isSwitch =
      existing.transmission !== candidate.transmission ||
      Boolean(
        existing.vehicleId && candidate.vehicleId && existing.vehicleId !== candidate.vehicleId,
      ) ||
      (existing.secondaryVehicleId ?? null) !== (candidate.secondaryVehicleId ?? null);

    const isBuddyPair =
      !isSameStudent &&
      Boolean(buddyMap && areActiveRideBuddiesFromMap(candidate.studentId, existing.studentId, buddyMap));

    if (eEnd <= startMin) {
      const gap = startMin - eEnd;
      if ((isSameStudent || isBuddyPair) && !isSwitch) continue;
      if (isSwitch) {
        const branchSwitch = isSameBranchVehicleSwitch(existing, candidateDummy);
        const reqGap = branchSwitch
          ? isSameStudent || isBuddyPair
            ? 0
            : workRules.bufferMinutes
          : workRules.vehicleSwitchBufferMinutes;
        if (gap < reqGap) return false;
      } else if (gap < workRules.bufferMinutes) {
        return false;
      }
    } else if (endMin <= eStart) {
      const gap = eStart - endMin;
      if ((isSameStudent || isBuddyPair) && !isSwitch) continue;
      if (isSwitch) {
        const branchSwitch = isSameBranchVehicleSwitch(candidateDummy, existing);
        const reqGap = branchSwitch
          ? isSameStudent || isBuddyPair
            ? 0
            : workRules.bufferMinutes
          : workRules.vehicleSwitchBufferMinutes;
        if (gap < reqGap) return false;
      } else if (gap < workRules.bufferMinutes) {
        return false;
      }
    }
  }

  if (maxBlockMinutes && maxBlockMinutes > 0) {
    const breakThreshold = Math.max(1, workRules.bufferMinutes);
    const sameStudentIntervals = [
      ...dayLessons
        .filter((e) => isRideActiveStatus(e.status) && e.studentId === candidate.studentId)
        .map((e) => ({
          start: timeToMinutes(e.startTime),
          end: timeToMinutes(e.endTime),
          isCandidate: false,
        })),
      { start: startMin, end: endMin, isCandidate: true },
    ].sort((a, b) => a.start - b.start);

    let blockEnd = -1;
    let blockSum = 0;
    let blockHasCandidate = false;
    for (const iv of sameStudentIntervals) {
      if (blockEnd < 0) {
        blockEnd = iv.end;
        blockSum = iv.end - iv.start;
        blockHasCandidate = iv.isCandidate;
      } else if (iv.start - blockEnd < breakThreshold) {
        blockEnd = Math.max(blockEnd, iv.end);
        blockSum += iv.end - iv.start;
        blockHasCandidate = blockHasCandidate || iv.isCandidate;
      } else {
        if (blockHasCandidate && blockSum > maxBlockMinutes) return false;
        blockEnd = iv.end;
        blockSum = iv.end - iv.start;
        blockHasCandidate = iv.isCandidate;
      }
    }
    if (blockHasCandidate && blockSum > maxBlockMinutes) return false;
  }

  return true;
}

function rideToEndLocation(
  ride: PlannedRideDto,
  students: StudentDto[],
  branches: BranchDto[],
): LocationDescriptor {
  if (ride.dropoffType === 'home') {
    const s = students.find((x) => x.id === ride.studentId);
    if (s) return studentHomeToLocation(s);
  }
  if (ride.dropoffType === 'branch' && ride.branchId) {
    const b = branches.find((x) => x.id === ride.branchId);
    if (b) return branchToLocation(b);
  }
  return {
    label: ride.dropoffLabel,
    addressText: ride.dropoffAddress,
    lat: ride.dropoffLat,
    lng: ride.dropoffLng,
  };
}

export function generateLocalHeuristicPlan(input: LocalPlannerInput): AiPlanProposal {
  const planningOptions: AiPlanningOptions = input.planningOptions ?? DEFAULT_AI_PLANNING_OPTIONS;
  const fahrlgConfig = input.fahrlgConfig ?? DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
  const chainConfig = resolveSpecialRideChainConfig(input.specialRideChainConfig, planningOptions);
  const maxBlockUnits =
    planningOptions.maxBlockUnits ?? DEFAULT_AI_PLANNING_OPTIONS.maxBlockUnits ?? 2;
  const enabledCategories: RideCategory[] =
    planningOptions.enabledCategories.length > 0 ? planningOptions.enabledCategories : ['regular'];
  const specialBundlingActive =
    maxBlockUnits >= 2 && planningOptions.preferSpecialBlocks !== false;
  const maxEnabledSpecialPref = specialBundlingActive
    ? enabledCategories.reduce((mx, c) => {
        const p = getPreferredUnitsForSpecialCategory(c, chainConfig);
        return p !== null ? Math.max(mx, p) : mx;
      }, 0)
    : 0;
  const darknessWindows =
    input.darknessWindows ??
    buildDarknessWindowsForRange(
      input.rangeStart,
      input.rangeEnd,
      input.branches,
      input.darknessOptions ?? 30,
    );
  const darknessByDate = Object.fromEntries(darknessWindows.map((d) => [d.date, d]));

  const allDates = getDatesInRange(input.rangeStart, input.rangeEnd);
  const plannableDates: string[] = [];

  for (const date of allDates) {
    const block = isDateBlocked(
      date,
      input.workRules.federalState,
      input.blockedPeriods,
    );
    if (block.blocked) continue;
    const win = getEffectiveDayWindow(input.workRules, date);
    if (!win.enabled) continue;
    plannableDates.push(date);
  }

  const eligibleStudents = input.students.filter(
    (s) =>
      isStudentTrainingActive(s) &&
      (!input.selectedStudentIds || input.selectedStudentIds.includes(s.id)),
  );
  const buddyMap = buildActiveBuddyPairsMap(input.students, input.rideBuddies ?? []);

  const weekBuckets = new Set(plannableDates.map((d) => getIsoWeekNumber(d)));
  const remainingByStudentWeek = new Map<string, number>();
  const effectiveTargetByStudent = new Map<string, number>();

  for (const s of eligibleStudents) {
    const baseTarget = getEffectiveWeeklyTargetForDates(s, plannableDates);
    effectiveTargetByStudent.set(s.id, baseTarget);

    for (const wk of weekBuckets) {
      const datesInWk = plannableDates.filter((d) => getIsoWeekNumber(d) === wk);
      const effectiveTarget = getEffectiveWeeklyTargetForDates(s, datesInWk);
      const lockedInWeek = input.lockedLessons.filter(
        (l) =>
          l.studentId === s.id &&
          l.category !== 'practical_exam' &&
          isRideActiveStatus(l.status) &&
          getIsoWeekNumber(l.date) === wk,
      );
      let anchoredUnits = 0;
      for (const l of lockedInWeek) {
        anchoredUnits += getRideUnitsCount(l, s, input.workRules.defaultLessonDurationMin);
      }
      for (const ex of input.externalStudentBusySlots ?? []) {
        if (ex.studentId === s.id && getIsoWeekNumber(ex.date) === wk) {
          anchoredUnits += ex.unitsCount;
        }
      }
      remainingByStudentWeek.set(
        `${s.id}_${wk}`,
        Math.max(0, effectiveTarget - anchoredUnits),
      );
    }
  }

  const proposedCountByStudent = new Map<string, number>();

  const defaultBranch =
    input.branches.find((b) => b.isDefaultStart && b.isActive) ??
    input.branches.find((b) => b.isActive) ??
    input.branches[0];

  const proposed: PlannedRideDto[] = [];

  const getRemainingSpecialNeed = (
    student: StudentDto,
    cat: 'overland' | 'highway' | 'night' | 'special_class',
  ): number => {
    const req = student.requiredSpecialUnits ?? getRequiredSpecialUnits(student.licenseClass);
    const done =
      cat === 'overland'
        ? student.completedOverlandUnits ?? 0
        : cat === 'highway'
          ? student.completedHighwayUnits ?? 0
          : cat === 'night'
            ? student.completedNightUnits ?? 0
            : student.completedSpecialUnits ?? 0;
    const target =
      cat === 'overland'
        ? req.overland
        : cat === 'highway'
          ? req.highway
          : cat === 'night'
            ? req.night
            : req.specialClass;
    let inPlan = 0;
    for (const r of [...input.lockedLessons, ...proposed]) {
      if (r.studentId === student.id && isRideActiveStatus(r.status) && r.category === cat) {
        inPlan += getRideUnitsCount(r, student, input.workRules.defaultLessonDurationMin);
      }
    }
    return Math.max(0, target - done - inPlan);
  };

  for (const date of plannableDates) {
    const wk = getIsoWeekNumber(date);
    const dayCfg = getEffectiveDayWindow(input.workRules, date);
    const dayStart = timeToMinutes(dayCfg.start);
    const dayEnd = timeToMinutes(dayCfg.end);
    const darkWin = darknessByDate[date];

    const existingDay = input.lockedLessons.filter(
      (l) => l.date === date && isRideActiveStatus(l.status),
    );
    const dayLessons: PlannedRideDto[] = [...existingDay];

    const effInstrIdForBlocks = input.targetInstructorId ?? input.instructorId;
    const dayTimeBlocks = (input.scheduleTimeBlocks ?? [])
      .filter(
        (tb) =>
          tb.blockDate === date &&
          doesScheduleTimeBlockApplyToInstructor(tb, effInstrIdForBlocks),
      )
      .map((tb) => ({
        block: tb,
        ...computeEffectiveBlockWindow(tb),
      }))
      .sort((a, b) => a.effStartMin - b.effStartMin);

    let guard = 0;
    while (guard < 25) {
      guard += 1;
      dayLessons.sort((a, b) => a.startTime.localeCompare(b.startTime));

      let bestCandidate: {
        score: number;
        student: StudentDto;
        units: number;
        consumedQuotaUnits: number;
        ride: PlannedRideDto;
      } | null = null;

      for (const s of eligibleStudents) {
        const remKey = `${s.id}_${wk}`;
        const rem = remainingByStudentWeek.get(remKey) ?? 0;
        if (rem <= 0) continue;

        const rawUnitDuration =
          s.lessonDurationMin || input.workRules.defaultLessonDurationMin || 45;
        const activeIntensivePeriod = findActiveIntensivePeriodForDate(s.intensivePeriods, date);
        const studentMaxBlockUnits = getEffectiveMaxBlockUnitsForDate(s, date, maxBlockUnits);
        const studentMaxBlockMinutes = studentMaxBlockUnits * 45;
        const effectiveUnitDuration =
          rawUnitDuration <= studentMaxBlockMinutes ? rawUnitDuration : 45;
        const maxUnitsByBlock = Math.max(
          1,
          Math.floor(studentMaxBlockMinutes / effectiveUnitDuration),
        );
        const effectiveSearchMaxUnits = Math.max(maxUnitsByBlock, maxEnabledSpecialPref);
        const remMinutes = rem * rawUnitDuration;
        const stuTarget = effectiveTargetByStudent.get(s.id) ?? s.desiredLessonsPerWeek;
        const maxByRem = Math.floor(remMinutes / effectiveUnitDuration);
        let maxBundledSpecialTarget = 0;
        if (specialBundlingActive && rem >= stuTarget) {
          for (const spCat of ['overland', 'highway', 'night'] as const) {
            if (!enabledCategories.includes(spCat)) continue;
            const need = getRemainingSpecialNeed(s, spCat);
            if (need <= 0) continue;
            const pref = getPreferredUnitsForSpecialCategory(spCat, chainConfig) ?? 2;
            const maxAllowedForCat = Math.max(maxUnitsByBlock, pref);
            const target = Math.min(pref, need, maxAllowedForCat);
            if (target > maxBundledSpecialTarget) {
              maxBundledSpecialTarget = target;
            }
          }
        }
        const maxPossibleUnits = Math.min(
          effectiveSearchMaxUnits,
          Math.max(maxByRem, maxBundledSpecialTarget),
        );
        const unitOptions: number[] = [];
        for (let u = maxPossibleUnits; u >= 1; u -= 1) {
          unitOptions.push(u);
        }
        if (unitOptions.length === 0) continue;

        const branch =
          input.branches.find((b) => b.id === s.defaultBranchId && b.isActive) ??
          defaultBranch;
        const homeLoc = studentHomeToLocation(s);

        for (const units of unitOptions) {
          const duration = units * effectiveUnitDuration;
          const consumedQuotaUnits = Math.max(1, Math.round(duration / rawUnitDuration));
          const effInstrId = input.targetInstructorId ?? input.instructorId;
          const currentDayFahrlg = evaluateInstructorDayFahrlg({
            instructorId: effInstrId,
            date,
            rides: dayLessons.map((l) => ({ ...l, instructorId: effInstrId })),
            config: fahrlgConfig,
            trafficProfile: input.trafficProfile,
            schoolHolidays: input.schoolHolidays,
            roadMatrix: input.roadMatrix,
          });
          if (
            fahrlgConfig.enforceFahrlgLimit &&
            currentDayFahrlg.practicalMinutes + duration > fahrlgConfig.maxDailyPracticalMinutes
          ) {
            continue;
          }

          const candidateStarts = new Set<number>();
          for (let t = dayStart; t + duration <= dayEnd; t += 15) {
            candidateStarts.add(t);
          }
          for (const existing of dayLessons) {
            const eStart = timeToMinutes(existing.startTime);
            const eEnd = timeToMinutes(existing.endTime);
            const isBuddyWithExisting = areActiveRideBuddiesFromMap(
              s.id,
              existing.studentId,
              buddyMap,
            );
            if (existing.studentId === s.id || isBuddyWithExisting) {
              if (eStart - duration >= dayStart) candidateStarts.add(eStart - duration);
              if (eEnd + duration <= dayEnd) candidateStarts.add(eEnd);
            }
            const buf = input.workRules.bufferMinutes;
            const sw = input.workRules.vehicleSwitchBufferMinutes;
            for (const g of [buf, sw]) {
              if (eStart - g - duration >= dayStart) candidateStarts.add(eStart - g - duration);
              if (eEnd + g + duration <= dayEnd) candidateStarts.add(eEnd + g);
            }
            const usedEvs = [existing.vehicleId, existing.secondaryVehicleId]
              .map((vid) => (vid ? input.vehicles.find((v) => v.id === vid) : undefined))
              .filter((v): v is VehicleDto => Boolean(v && getEffectiveEvMaxDriveMinutes(v) > 0));
            for (const ev of usedEvs) {
              const ch = getEffectiveEvChargeDurationMinutes(ev);
              if (ch > 0 && eEnd + ch + duration <= dayEnd) {
                candidateStarts.add(eEnd + ch);
              }
            }
          }
          for (const tbWin of dayTimeBlocks) {
            if (tbWin.effStartMin - duration >= dayStart) {
              candidateStarts.add(tbWin.effStartMin - duration);
            }
            if (tbWin.effEndMin + duration <= dayEnd) {
              candidateStarts.add(tbWin.effEndMin);
            }
          }

          for (const startMin of candidateStarts) {
            const endMin = startMin + duration;
            if (endMin > dayEnd) continue;

            if (
              dayTimeBlocks.some((tbWin) =>
                rangesOverlap(startMin, endMin, tbWin.effStartMin, tbWin.effEndMin),
              )
            ) {
              continue;
            }

            const avail = isStudentAvailableForWindow(s, date, startMin, endMin);
            if (!avail.available) continue;

            const matchingAvail = findMatchingAvailabilitySlotForRide(s, date, startMin, endMin);
            const slotEndpoints = matchingAvail
              ? resolveAvailabilityLocationEndpoints({
                  slot: matchingAvail,
                  student: s,
                  branches: input.branches,
                  specialLocations: input.specialLocations,
                })
              : null;

            const pickupType: PlannedRideDto['pickupType'] = slotEndpoints
              ? slotEndpoints.pickup.lessonLocationType
              : getStudentPickupOverride(s, date)
                ? 'custom'
                : 'home';
            const pickupLoc: LocationDescriptor = slotEndpoints
              ? endpointToLocationDescriptor(slotEndpoints.pickup)
              : getStudentPickupOverride(s, date) ?? homeLoc;

            const prevRide = [...dayLessons]
              .filter((l) => timeToMinutes(l.endTime) <= startMin)
              .sort((a, b) => timeToMinutes(b.endTime) - timeToMinutes(a.endTime))[0];
            const nextRide = [...dayLessons]
              .filter((l) => timeToMinutes(l.startTime) >= endMin)
              .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime))[0];

            let dropoffType: PlannedRideDto['dropoffType'] = 'home';
            let dropoffLoc: LocationDescriptor = homeLoc;
            let flexibleChoiceNote = '';

            if (slotEndpoints) {
              if (slotEndpoints.dropoff.isFlexible) {
                const candidateDropoffs: Array<{
                  type: PlannedRideDto['dropoffType'];
                  loc: LocationDescriptor;
                  label: string;
                }> = [{ type: 'home', loc: homeLoc, label: `Wohnort ${s.fullName}` }];
                if (branch) {
                  candidateDropoffs.push({
                    type: 'branch',
                    loc: branchToLocation(branch),
                    label: branch.name,
                  });
                }
                if (nextRide) {
                  candidateDropoffs.push({
                    type: nextRide.pickupType,
                    loc: {
                      label: nextRide.pickupLabel,
                      addressText: nextRide.pickupAddress,
                      lat: nextRide.pickupLat,
                      lng: nextRide.pickupLng,
                    },
                    label: nextRide.pickupLabel || 'nächster Schüler',
                  });
                }
                let bestFlex = candidateDropoffs[0];
                let bestFlexCost = Number.POSITIVE_INFINITY;
                const flexEodTarget = resolveEndOfDayAnchorLocation({
                  instructorProfile: input.instructorProfile,
                  branches: input.branches,
                }).location;
                for (const opt of candidateDropoffs) {
                  const afterCost = nextRide
                    ? estimateLocationTravelWithTraffic({
                        from: opt.loc,
                        to: {
                          label: nextRide.pickupLabel,
                          addressText: nextRide.pickupAddress,
                          lat: nextRide.pickupLat,
                          lng: nextRide.pickupLng,
                        },
                        roadMatrix: input.roadMatrix,
                        trafficProfile: input.trafficProfile,
                        holidayPeriods: input.schoolHolidays,
                        departureDate: date,
                        departureTime: minutesToTime(endMin),
                      }).minutes
                    : flexEodTarget
                      ? estimateLocationTravelWithTraffic({
                          from: opt.loc,
                          to: flexEodTarget,
                          roadMatrix: input.roadMatrix,
                          trafficProfile: input.trafficProfile,
                          holidayPeriods: input.schoolHolidays,
                          departureDate: date,
                          departureTime: minutesToTime(endMin),
                        }).minutes
                      : branch
                        ? estimateLocationTravelWithTraffic({
                            from: opt.loc,
                            to: branchToLocation(branch),
                            roadMatrix: input.roadMatrix,
                            trafficProfile: input.trafficProfile,
                            holidayPeriods: input.schoolHolidays,
                            departureDate: date,
                            departureTime: minutesToTime(endMin),
                          }).minutes
                        : 0;
                  if (afterCost < bestFlexCost) {
                    bestFlexCost = afterCost;
                    bestFlex = opt;
                  }
                }
                dropoffType = bestFlex.type;
                dropoffLoc = bestFlex.loc;
                flexibleChoiceNote = ` · Flexibler Zielort optimiert: ${bestFlex.label}`;
              } else {
                dropoffType = slotEndpoints.dropoff.lessonLocationType;
                dropoffLoc = endpointToLocationDescriptor(slotEndpoints.dropoff);
              }
            } else {
              dropoffType = 'home';
              dropoffLoc = homeLoc;
            }

            const tripMin =
              pickupLoc.label === dropoffLoc.label && pickupLoc.addressText === dropoffLoc.addressText
                ? 0
                : estimateLocationTravelWithTraffic({
                    from: pickupLoc,
                    to: dropoffLoc,
                    roadMatrix: input.roadMatrix,
                    trafficProfile: input.trafficProfile,
                    holidayPeriods: input.schoolHolidays,
                    departureDate: date,
                    departureTime: minutesToTime(startMin),
                  }).minutes;

            const studentExternallyBusy = (input.externalStudentBusySlots ?? []).some(
              (ex) =>
                ex.studentId === s.id &&
                ex.date === date &&
                rangesOverlap(startMin, endMin, timeToMinutes(ex.startTime), timeToMinutes(ex.endTime)),
            );
            if (studentExternallyBusy) continue;

            const startStr = minutesToTime(startMin);
            const endStr = minutesToTime(endMin);
            const isDarkSlot = darkWin ? isTimeRangeInDarkness(startStr, endStr, darkWin) : false;

            let chosenCategory: RideCategory | null = null;
            const regularAllowedForUnits =
              duration <= studentMaxBlockMinutes && consumedQuotaUnits <= rem;
            const canPickBundled = (cat: 'overland' | 'highway' | 'night', reqDark: boolean): boolean => {
              if (!enabledCategories.includes(cat)) return false;
              if (reqDark && !isDarkSlot) return false;
              const need = getRemainingSpecialNeed(s, cat);
              if (need < units) return false;
              const pref = getPreferredUnitsForSpecialCategory(cat, chainConfig) ?? 2;
              const maxAllowedForCat = specialBundlingActive
                ? Math.max(maxUnitsByBlock, pref)
                : maxUnitsByBlock;
              if (units > maxAllowedForCat) return false;
              const target = Math.min(pref, need, maxAllowedForCat);
              if (consumedQuotaUnits > rem && units !== target) return false;
              if (
                specialBundlingActive &&
                chainConfig.specialRideChainMode === 'strict_bundled' &&
                units !== target
              ) {
                return false;
              }
              if (
                planningOptions.preferSpecialBlocks &&
                units === 1 &&
                target >= 2 &&
                enabledCategories.includes('regular') &&
                regularAllowedForUnits
              ) {
                return false;
              }
              return true;
            };

            if (canPickBundled('night', true)) {
              chosenCategory = 'night';
            } else if (canPickBundled('overland', false)) {
              chosenCategory = 'overland';
            } else if (canPickBundled('highway', false)) {
              chosenCategory = 'highway';
            } else if (
              enabledCategories.includes('special_class') &&
              ['BE', 'A', 'A2', 'A1', 'AM'].includes(s.licenseClass) &&
              regularAllowedForUnits &&
              (!enabledCategories.includes('regular') || units >= 2 || maxBlockUnits === 1)
            ) {
              chosenCategory = 'special_class';
            } else if (enabledCategories.includes('regular') && regularAllowedForUnits) {
              chosenCategory = 'regular';
            } else if (
              enabledCategories.includes('night') &&
              isDarkSlot &&
              regularAllowedForUnits &&
              (!specialBundlingActive || chainConfig.specialRideChainMode !== 'strict_bundled')
            ) {
              chosenCategory = 'night';
            } else if (
              enabledCategories.includes('overland') &&
              regularAllowedForUnits &&
              (!specialBundlingActive || chainConfig.specialRideChainMode !== 'strict_bundled')
            ) {
              chosenCategory = 'overland';
            } else if (
              enabledCategories.includes('highway') &&
              regularAllowedForUnits &&
              (!specialBundlingActive || chainConfig.specialRideChainMode !== 'strict_bundled')
            ) {
              chosenCategory = 'highway';
            }
            if (!chosenCategory) continue;

            // Compute chronological regular lesson number before (date, startMin)
            let regularUnitsBefore = 0;
            for (const existing of [...input.lockedLessons, ...proposed]) {
              if (
                existing.studentId === s.id &&
                isRideActiveStatus(existing.status) &&
                (existing.category ?? 'regular') === 'regular' &&
                (existing.date < date ||
                  (existing.date === date && timeToMinutes(existing.endTime) <= startMin))
              ) {
                regularUnitsBefore += getRideUnitsCount(
                  existing,
                  s,
                  input.workRules.defaultLessonDurationMin,
                );
              }
            }
            const lessonNum =
              (s.completedRegularUnits ?? s.completedLessonsCount) + 1 + regularUnitsBefore;
            const targetInstrId = input.targetInstructorId ?? input.instructorId;

            const busyVehIdsForWindow = new Set<string>();
            for (const extSlot of input.externalVehicleBusySlots ?? []) {
              if (extSlot.date !== date) continue;
              const exStart = timeToMinutes(extSlot.startTime);
              const exEnd = timeToMinutes(extSlot.endTime);
              if (rangesOverlap(startMin, endMin, exStart, exEnd)) {
                busyVehIdsForWindow.add(extSlot.vehicleId);
                continue;
              }
              const mockCandidateRide = {
                studentId: s.id,
                branchId: branch?.id ?? null,
                pickupType,
                pickupLabel: pickupLoc.label,
                pickupAddress: pickupLoc.addressText,
                pickupLat: pickupLoc.lat ?? null,
                pickupLng: pickupLoc.lng ?? null,
                dropoffType,
                dropoffLabel: dropoffLoc.label,
                dropoffAddress: dropoffLoc.addressText,
                dropoffLat: dropoffLoc.lat ?? null,
                dropoffLng: dropoffLoc.lng ?? null,
              };
              if (exEnd <= startMin) {
                const need = estimateHandoverTravelMinutes({
                  slot: extSlot,
                  slotEnd: 'end',
                  ride: mockCandidateRide,
                  rideEnd: 'pickup',
                  branches: input.branches,
                  students: input.students,
                  roadMatrix: input.roadMatrix,
                });
                if (need > 0 && startMin - exEnd < need) {
                  busyVehIdsForWindow.add(extSlot.vehicleId);
                }
              } else if (endMin <= exStart) {
                const need = estimateHandoverTravelMinutes({
                  slot: extSlot,
                  slotEnd: 'start',
                  ride: mockCandidateRide,
                  rideEnd: 'dropoff',
                  branches: input.branches,
                  students: input.students,
                  roadMatrix: input.roadMatrix,
                });
                if (need > 0 && exStart - endMin < need) {
                  busyVehIdsForWindow.add(extSlot.vehicleId);
                }
              }
            }

            if (input.vehicleAvailabilityRules) {
              for (const v of input.vehicles) {
                if (!v.isActive || v.availabilityMode !== 'scheduled_windows') continue;
                const avail = checkVehicleSlotAvailability({
                  vehicle: v,
                  rules: input.vehicleAvailabilityRules,
                  instructorId: targetInstrId,
                  dateIso: date,
                  startTime: startStr,
                  endTime: endStr,
                });
                if (!avail.available) {
                  busyVehIdsForWindow.add(v.id);
                }
              }
            }

            let preferredEscortVehicleId: string | null = null;
            if (isMotorcycleLicenseClass(s.licenseClass)) {
              const adjRide = [...dayLessons]
                .filter((l) => isRideActiveStatus(l.status))
                .sort(
                  (a, b) =>
                    Math.abs(timeToMinutes(a.endTime) - startMin) -
                    Math.abs(timeToMinutes(b.endTime) - startMin),
                )[0];
              if (adjRide) {
                const candidateEscort = [adjRide.vehicleId, adjRide.secondaryVehicleId]
                  .filter((id): id is string => Boolean(id))
                  .map((id) => input.vehicles.find((v) => v.id === id))
                  .find((v) => v && v.isActive && isPkwVehicleType(v.vehicleType) && !busyVehIdsForWindow.has(v.id));
                if (candidateEscort) {
                  preferredEscortVehicleId = candidateEscort.id;
                }
              }
            }

            const reqVehicle = resolveRequiredVehicle({
              student: s,
              lessonNumber: lessonNum,
              vehicles: input.vehicles,
              rules: input.workRules,
              category: chosenCategory,
              targetInstructorId: targetInstrId,
              busyVehicleIds: busyVehIdsForWindow,
              preferredEscortVehicleId,
            });
            if (
              (reqVehicle.vehicleId && busyVehIdsForWindow.has(reqVehicle.vehicleId)) ||
              (reqVehicle.secondaryVehicleId &&
                busyVehIdsForWindow.has(reqVehicle.secondaryVehicleId))
            ) {
              continue;
            }
            if (
              isMotorcycleLicenseClass(s.licenseClass) &&
              input.vehicles.some((v) => v.isActive && isEscortPkwVehicleType(v.vehicleType)) &&
              !reqVehicle.secondaryVehicleId
            ) {
              continue;
            }
            if (
              s.licenseClass === 'BE' &&
              isBeTrailerMandatoryCategory(chosenCategory) &&
              input.vehicles.some((v) => v.isActive && v.vehicleType === 'trailer') &&
              !reqVehicle.secondaryVehicleId
            ) {
              continue;
            }
            const resolvedPrimaryObj = reqVehicle.vehicleId
              ? input.vehicles.find((v) => v.id === reqVehicle.vehicleId)
              : undefined;
            if (resolvedPrimaryObj?.requiresPairedVehicle && !reqVehicle.secondaryVehicleId) {
              continue;
            }
            if (units > 1 && chosenCategory === 'regular') {
              let b197Consistent = true;
              for (let k = 1; k < units; k += 1) {
                const nthVeh = resolveRequiredVehicle({
                  student: s,
                  lessonNumber: lessonNum + k,
                  vehicles: input.vehicles,
                  rules: input.workRules,
                  category: chosenCategory,
                  targetInstructorId: targetInstrId,
                  busyVehicleIds: busyVehIdsForWindow,
                  preferredEscortVehicleId,
                });
                if (
                  nthVeh.transmission !== reqVehicle.transmission ||
                  nthVeh.vehicleId !== reqVehicle.vehicleId
                ) {
                  b197Consistent = false;
                  break;
                }
              }
              if (!b197Consistent) {
                continue;
              }
            }

            const effectiveCandidateMaxBlockMin =
              specialBundlingActive && isBundledSpecialRideCategory(chosenCategory)
                ? Math.max(
                    studentMaxBlockMinutes,
                    (getPreferredUnitsForSpecialCategory(chosenCategory, chainConfig) ?? 2) * 45,
                  )
                : studentMaxBlockMinutes;

            if (
              !slotFreeWithVehicleBuffers(
                {
                  studentId: s.id,
                  branchId: branch?.id ?? null,
                  vehicleId: reqVehicle.vehicleId,
                  secondaryVehicleId: reqVehicle.secondaryVehicleId ?? null,
                  transmission: reqVehicle.transmission,
                  pickupType,
                  pickupLabel: pickupLoc.label,
                  dropoffType,
                  dropoffLabel: dropoffLoc.label,
                },
                startMin,
                endMin,
                input.workRules,
                dayLessons,
                effectiveCandidateMaxBlockMin,
                buddyMap,
              )
            ) {
              continue;
            }

            if (fahrlgConfig.enforceFahrlgLimit) {
              const effInstrId = input.targetInstructorId ?? input.instructorId;
              const projectedDayFahrlg = evaluateInstructorDayFahrlg({
                instructorId: effInstrId,
                date,
                rides: [
                  ...dayLessons.map((l) => ({ ...l, instructorId: effInstrId })),
                  {
                    id: '__fahrlg_cand__',
                    instructorId: effInstrId,
                    date,
                    startTime: startStr,
                    endTime: endStr,
                    durationMin: duration,
                    category: chosenCategory,
                    status: 'draft',
                    studentId: s.id,
                    vehicleId: reqVehicle.vehicleId,
                    pickupLabel: pickupLoc.label,
                    pickupAddress: pickupLoc.addressText,
                    pickupLat: pickupLoc.lat ?? null,
                    pickupLng: pickupLoc.lng ?? null,
                    dropoffLabel: dropoffLoc.label,
                    dropoffAddress: dropoffLoc.addressText,
                    dropoffLat: dropoffLoc.lat ?? null,
                    dropoffLng: dropoffLoc.lng ?? null,
                  },
                ],
                config: fahrlgConfig,
                trafficProfile: input.trafficProfile,
                schoolHolidays: input.schoolHolidays,
                roadMatrix: input.roadMatrix,
              });
              if (projectedDayFahrlg.limitExceeded) {
                continue;
              }
              if (!currentDayFahrlg.breakViolation && projectedDayFahrlg.breakViolation) {
                continue;
              }
            }

            const primaryVehObj = reqVehicle.vehicleId
              ? input.vehicles.find((v) => v.id === reqVehicle.vehicleId) ?? null
              : null;
            const secondaryVehObj = reqVehicle.secondaryVehicleId
              ? input.vehicles.find((v) => v.id === reqVehicle.secondaryVehicleId) ?? null
              : null;

            const activeEvs = [primaryVehObj, secondaryVehObj].filter(
              (v): v is VehicleDto => Boolean(v && getEffectiveEvMaxDriveMinutes(v) > 0),
            );
            let evBreakInsertedFor: { ev: VehicleDto; gapMin: number; lunchOverlap: boolean; chargeLabel: string } | null =
              null;
            if (activeEvs.length > 0) {
              const candEvId = `__ev_cand_${s.id}_${startMin}`;
              const candEvRide = {
                id: candEvId,
                studentId: s.id,
                vehicleId: reqVehicle.vehicleId,
                secondaryVehicleId: reqVehicle.secondaryVehicleId ?? null,
                date,
                startTime: startStr,
                endTime: endStr,
                durationMin: duration,
                status: 'draft' as const,
                source: 'ai' as const,
              } as PlannedRideDto;
              let evViolated = false;
              for (const ev of activeEvs) {
                const viols = evaluateEvVehicleDayChain({
                  vehicle: ev,
                  date,
                  rides: [...dayLessons, candEvRide],
                  externalVehicleBusySlots: input.externalVehicleBusySlots,
                  proposedRideIds: new Set([candEvId]),
                });
                if (viols.some((v) => v.rideId === candEvId)) {
                  evViolated = true;
                  break;
                }
                const evRidesBefore = [
                  ...dayLessons.filter(
                    (l) =>
                      isRideActiveStatus(l.status) &&
                      (l.vehicleId === ev.id || l.secondaryVehicleId === ev.id) &&
                      timeToMinutes(l.endTime) <= startMin,
                  ),
                  ...(input.externalVehicleBusySlots ?? [])
                    .filter(
                      (sl) =>
                        sl.date === date &&
                        !sl.blockId &&
                        !sl.availabilityRuleId &&
                        (sl.vehicleId === ev.id || sl.secondaryVehicleId === ev.id) &&
                        timeToMinutes(sl.endTime) <= startMin,
                    )
                    .map((sl) => ({ endTime: sl.endTime })),
                ].sort((a, b) => timeToMinutes(b.endTime) - timeToMinutes(a.endTime));
                if (evRidesBefore.length > 0) {
                  const prevEvEndMin = timeToMinutes(evRidesBefore[0].endTime);
                  const gapMin = startMin - prevEvEndMin;
                  const reqCharge = getEffectiveEvChargeDurationMinutes(ev);
                  if (gapMin >= reqCharge && reqCharge > 0) {
                    const lunchOverlap = rangesOverlap(prevEvEndMin, startMin, 11 * 60 + 30, 14 * 60 + 30);
                    evBreakInsertedFor = {
                      ev,
                      gapMin,
                      lunchOverlap,
                      chargeLabel: resolveEvChargingLocation(ev, input.branches).label,
                    };
                  }
                }
              }
              if (evViolated) {
                continue;
              }
            }

            const dayStartAnchor = resolveVehicleDayAnchorLocation({
              vehicle: primaryVehObj,
              secondaryVehicle: secondaryVehObj,
              branches: input.branches,
              instructorProfile: input.instructorProfile,
              role: 'start',
            });

            const evChargeLoc =
              evBreakInsertedFor !== null
                ? resolveEvChargingLocation(evBreakInsertedFor.ev, input.branches).location
                : null;
            const prevTimeBlockAnchor = dayTimeBlocks
              .filter(
                (tbWin) =>
                  tbWin.effEndMin <= startMin &&
                  Boolean(tbWin.block.branchId) &&
                  (!prevRide || timeToMinutes(prevRide.endTime) < tbWin.effEndMin),
              )
              .sort((a, b) => b.effEndMin - a.effEndMin)[0];
            const prevTimeBlockBranch = prevTimeBlockAnchor?.block.branchId
              ? input.branches.find((b) => b.id === prevTimeBlockAnchor.block.branchId)
              : undefined;
            const prevEndLoc = evChargeLoc
              ? evChargeLoc
              : prevTimeBlockBranch
                ? branchToLocation(prevTimeBlockBranch)
                : prevRide
                  ? rideToEndLocation(prevRide, input.students, input.branches)
                  : dayStartAnchor.location;
            const isBuddyPrev =
              Boolean(prevRide) &&
              prevRide !== undefined &&
              prevRide.transmission === reqVehicle.transmission &&
              (!prevRide.vehicleId ||
                !reqVehicle.vehicleId ||
                prevRide.vehicleId === reqVehicle.vehicleId) &&
              (prevRide.secondaryVehicleId ?? null) === (reqVehicle.secondaryVehicleId ?? null) &&
              startMin - timeToMinutes(prevRide.endTime) >= 0 &&
              startMin - timeToMinutes(prevRide.endTime) <= 5 &&
              areActiveRideBuddiesFromMap(s.id, prevRide.studentId, buddyMap);
            const isBuddyNext =
              Boolean(nextRide) &&
              nextRide !== undefined &&
              nextRide.transmission === reqVehicle.transmission &&
              (!nextRide.vehicleId ||
                !reqVehicle.vehicleId ||
                nextRide.vehicleId === reqVehicle.vehicleId) &&
              (nextRide.secondaryVehicleId ?? null) === (reqVehicle.secondaryVehicleId ?? null) &&
              timeToMinutes(nextRide.startTime) - endMin >= 0 &&
              timeToMinutes(nextRide.startTime) - endMin <= 5 &&
              areActiveRideBuddiesFromMap(s.id, nextRide.studentId, buddyMap);
            const buddyPartnerRide = isBuddyPrev ? prevRide : isBuddyNext ? nextRide : undefined;
            const buddyPartnerStudent = buddyPartnerRide
              ? input.students.find((x) => x.id === buddyPartnerRide.studentId)
              : undefined;
            const buddyPartnerFirstName = extractFirstName(buddyPartnerStudent?.fullName ?? null);

            const isSwitchPrev =
              prevRide &&
              (prevRide.transmission !== reqVehicle.transmission ||
                (prevRide.vehicleId &&
                  reqVehicle.vehicleId &&
                  prevRide.vehicleId !== reqVehicle.vehicleId) ||
                (prevRide.secondaryVehicleId ?? null) !== (reqVehicle.secondaryVehicleId ?? null));

            const deadheadEst = isBuddyPrev
              ? {
                  minutes: 0,
                  km: 0,
                  realTotalMin: 0,
                  trafficDelayMin: 0,
                  trafficRegime: 'OFF_PEAK' as const,
                }
              : estimateLocationTravelWithTraffic({
                  from: prevEndLoc,
                  to: pickupLoc,
                  roadMatrix: input.roadMatrix,
                  trafficProfile: input.trafficProfile,
                  holidayPeriods: input.schoolHolidays,
                  departureDate: date,
                  departureTime: prevRide ? prevRide.endTime : startStr,
                  isVehicleSwitch: Boolean(isSwitchPrev),
                  includeHandoverBuffer: Boolean(prevRide && prevRide.studentId !== s.id),
                });

            const dockedPrev =
              prevRide &&
              prevRide.studentId === s.id &&
              prevRide.transmission === reqVehicle.transmission &&
              (prevRide.secondaryVehicleId ?? null) === (reqVehicle.secondaryVehicleId ?? null) &&
              timeToMinutes(prevRide.endTime) === startMin
                ? prevRide
                : undefined;
            const dockedNext =
              nextRide &&
              nextRide.studentId === s.id &&
              nextRide.transmission === reqVehicle.transmission &&
              (nextRide.secondaryVehicleId ?? null) === (reqVehicle.secondaryVehicleId ?? null) &&
              timeToMinutes(nextRide.startTime) === endMin
                ? nextRide
                : undefined;
            const dockedAnchor = dockedPrev ?? dockedNext;
            const dockedLocked =
              dockedAnchor && input.lockedLessons.some((l) => l.id === dockedAnchor.id)
                ? dockedAnchor.id
                : null;

            const gapAfterPrev = prevRide ? startMin - timeToMinutes(prevRide.endTime) : 0;
            const isPeakRegime =
              deadheadEst.trafficRegime === 'PEAK_COMMUTE' ||
              deadheadEst.trafficRegime === 'PEAK_SCHOOL';
            const hasTrafficProfileActive = Boolean(
              input.trafficProfile?.isActive && input.trafficProfile.presetKey !== 'neutral',
            );

            let score =
              deadheadEst.minutes * (isPeakRegime ? 7 : 4) +
              deadheadEst.km * (isPeakRegime ? 1.5 : 1);
            if (evaluateStudentSlotPreference(s, date, startMin, endMin) === 'preferred') {
              score -= 8;
            }
            if (
              hasTrafficProfileActive &&
              prevRide &&
              !isBuddyPrev &&
              prevRide.studentId !== s.id &&
              gapAfterPrev < deadheadEst.realTotalMin
            ) {
              score += (deadheadEst.realTotalMin - gapAfterPrev) * 14;
            }
            const nextTimeBlockAnchor = dayTimeBlocks
              .filter(
                (tbWin) =>
                  tbWin.effStartMin >= endMin &&
                  Boolean(tbWin.block.branchId) &&
                  (!nextRide || tbWin.effStartMin < timeToMinutes(nextRide.startTime)),
              )
              .sort((a, b) => a.effStartMin - b.effStartMin)[0];
            const nextTimeBlockBranch = nextTimeBlockAnchor?.block.branchId
              ? input.branches.find((b) => b.id === nextTimeBlockAnchor.block.branchId)
              : undefined;
            if (nextTimeBlockBranch) {
              const toBlockEst = estimateLocationTravelWithTraffic({
                from: dropoffLoc,
                to: branchToLocation(nextTimeBlockBranch),
                roadMatrix: input.roadMatrix,
                trafficProfile: input.trafficProfile,
                holidayPeriods: input.schoolHolidays,
                departureDate: date,
                departureTime: endStr,
              });
              score += Math.round(toBlockEst.minutes * 1.5);
            }
            if (!nextRide && endMin >= dayEnd - 90) {
              const eodRes = resolveEndOfDayAnchorLocation({
                vehicle: primaryVehObj,
                secondaryVehicle: secondaryVehObj,
                branches: input.branches,
                instructorProfile: input.instructorProfile,
              });
              if (eodRes.enabled && eodRes.location) {
                const { minutesFactor, kmFactor } = getEndOfDayWeightMultiplier(eodRes.weight);
                const returnEst = estimateLocationTravelWithTraffic({
                  from: dropoffLoc,
                  to: eodRes.location,
                  roadMatrix: input.roadMatrix,
                  trafficProfile: input.trafficProfile,
                  holidayPeriods: input.schoolHolidays,
                  departureDate: date,
                  departureTime: endStr,
                });
                score += Math.round(returnEst.minutes * minutesFactor + returnEst.km * kmFactor);
              }
            }
            // Active lookahead chain-matching: reward dropping off close to another waiting student's pickup
            let bestChainPeerMin: number | null = null;
            let hasBuddyLookahead = false;
            for (const other of eligibleStudents) {
              if (other.id === s.id) continue;
              const oRem = remainingByStudentWeek.get(`${other.id}_${wk}`) ?? 0;
              if (oRem <= 0) continue;
              const oDur = other.lessonDurationMin || 45;
              const isOtherBuddy = areActiveRideBuddiesFromMap(s.id, other.id, buddyMap);
              if (
                isOtherBuddy &&
                endMin + oDur <= dayEnd &&
                isStudentAvailableForWindow(other, date, endMin, endMin + oDur).available
              ) {
                hasBuddyLookahead = true;
              }
              const oStart = endMin + input.workRules.bufferMinutes;
              if (oStart + oDur > dayEnd) continue;
              if (!isStudentAvailableForWindow(other, date, oStart, oStart + oDur).available) {
                continue;
              }
              const oSlot = findMatchingAvailabilitySlotForRide(other, date, oStart, oStart + oDur);
              const oPickupLoc = oSlot
                ? endpointToLocationDescriptor(
                    resolveAvailabilityLocationEndpoints({
                      slot: oSlot,
                      student: other,
                      branches: input.branches,
                      specialLocations: input.specialLocations,
                    }).pickup,
                  )
                : studentHomeToLocation(other);
              const chainMin = estimateLocationTravelWithTraffic({
                from: dropoffLoc,
                to: oPickupLoc,
                roadMatrix: input.roadMatrix,
                trafficProfile: input.trafficProfile,
                holidayPeriods: input.schoolHolidays,
                departureDate: date,
                departureTime: endStr,
              }).minutes;
              if (bestChainPeerMin === null || chainMin < bestChainPeerMin) {
                bestChainPeerMin = chainMin;
              }
            }
            if (isBuddyPrev || isBuddyNext) {
              score -= 48;
            } else if (hasBuddyLookahead) {
              score -= 22;
            }
            if (bestChainPeerMin !== null) {
              if (bestChainPeerMin <= 5) score -= 18;
              else if (bestChainPeerMin <= 10) score -= 8;
            }
            // Prefer 90-min double lessons when one-way trip distance >= 20 min
            if (tripMin >= 20) {
              if (units >= 2 || duration >= 90) score -= 24;
              else if (maxPossibleUnits >= 2) score += 26;
            }
            if (isSwitchPrev) score += 28;
            if (prevRide && gapAfterPrev <= input.workRules.bufferMinutes + 10) score -= 6;
            if (dockedAnchor) score -= 40;
            if (evBreakInsertedFor?.lunchOverlap) score -= 12;
            if (units > 1) score -= Math.min(60, 18 + (units - 1) * 12);
            if (isBundledSpecialRideCategory(chosenCategory) && planningOptions.preferSpecialBlocks) {
              const needForCat = getRemainingSpecialNeed(s, chosenCategory);
              const prefForCat = getPreferredUnitsForSpecialCategory(chosenCategory, chainConfig) ?? 2;
              const targetForCat = Math.min(prefForCat, needForCat);
              if (units === targetForCat && units >= 2) {
                score -= 48;
              } else if (units >= 2) {
                score -= 22;
              } else if (units === 1 && targetForCat >= 2) {
                score += 32;
              } else {
                score -= 18;
              }
              if (
                (chosenCategory === 'overland' || chosenCategory === 'highway') &&
                bestChainPeerMin !== null &&
                bestChainPeerMin <= 10
              ) {
                score -= 16;
              }
            } else if (chosenCategory !== 'regular' && planningOptions.preferSpecialBlocks) {
              score -= 18;
            }
            if ((proposedCountByStudent.get(s.id) ?? 0) === 0) score -= 55;
            if (activeIntensivePeriod) {
              if (startMin < 14 * 60) score -= 22;
              else score -= 10;
              if (units >= 3) score -= 18;
              else if (units >= 2) score -= 10;
              if (
                activeIntensivePeriod.focusGoal &&
                /sonder|überland|autobahn|nacht/i.test(activeIntensivePeriod.focusGoal) &&
                chosenCategory !== 'regular'
              ) {
                score -= 12;
              }
            }
            if (s.practicalExamStatus === 'scheduled' && s.examCountdown) {
              const urgency = s.examCountdown.readinessStatus;
              if (urgency === 'critical_bottleneck') {
                score -= 35;
                if (chosenCategory !== 'regular') score -= 22;
              } else if (urgency === 'tight') {
                score -= 20;
                if (chosenCategory !== 'regular') score -= 12;
              } else if ((s.examCountdown.daysUntilExam ?? 999) <= 21) {
                score -= 8;
              }
            }

            const isCombinedBlock = units > 1 || duration >= 90;
            const vehComboLabel = reqVehicle.secondaryVehicleCode
              ? `${reqVehicle.vehicleCode} + ${reqVehicle.secondaryVehicleCode}`
              : reqVehicle.vehicleCode;
            const ride: PlannedRideDto = {
              id: randomUUID(),
              instructorId: input.instructorId,
              studentId: s.id,
              branchId: branch?.id ?? null,
              vehicleId: reqVehicle.vehicleId,
              secondaryVehicleId: reqVehicle.secondaryVehicleId ?? null,
              transmission: reqVehicle.transmission,
              vehicleCode: reqVehicle.vehicleCode,
              vehicleLabel: reqVehicle.vehicleLabel,
              vehicleType: reqVehicle.vehicleType ?? primaryVehObj?.vehicleType ?? null,
              secondaryVehicleCode: reqVehicle.secondaryVehicleCode ?? null,
              secondaryVehicleLabel: reqVehicle.secondaryVehicleLabel ?? null,
              secondaryVehicleType:
                reqVehicle.secondaryVehicleType ?? secondaryVehObj?.vehicleType ?? null,
              category: chosenCategory,
              lessonTopic: getDefaultLessonTopicForCategory(chosenCategory, s.licenseClass),
              date,
              startTime: startStr,
              endTime: endStr,
              durationMin: duration,
              pickupType: isBuddyPrev ? 'handoff' : pickupType,
              pickupLabel: pickupLoc.label,
              pickupAddress: pickupLoc.addressText,
              pickupLat: pickupLoc.lat ?? null,
              pickupLng: pickupLoc.lng ?? null,
              dropoffType: isBuddyNext ? 'handoff' : dropoffType,
              dropoffLabel: dropoffLoc.label,
              dropoffAddress: dropoffLoc.addressText,
              dropoffLat: dropoffLoc.lat ?? null,
              dropoffLng: dropoffLoc.lng ?? null,
              estimatedDeadheadMin: deadheadEst.minutes,
              estimatedDeadheadKm: deadheadEst.km,
              buddyHandoverRideId: buddyPartnerRide?.id ?? null,
              buddyHandoverFirstName: buddyPartnerFirstName,
              unitsCount: consumedQuotaUnits,
              isCombinedBlock,
              attachedToLockedRideId: dockedLocked,
              lessonNumberFrom: lessonNum,
              lessonNumberTo:
                chosenCategory === 'regular' ? lessonNum + consumedQuotaUnits - 1 : lessonNum,
              status: 'draft',
              aiNote: `${vehComboLabel} (${formatTxLabel(reqVehicle.transmission)})${
                chosenCategory !== 'regular' ? ` · ${RIDE_CATEGORY_LABELS[chosenCategory]}` : ''
              }${isCombinedBlock ? ` · Verbundblock (${units}×)` : ''}${
                dockedAnchor ? ' · nahtlos angedockt' : ''
              }${
                buddyPartnerFirstName ? ` · Ride-Buddy Übergabe mit ${buddyPartnerFirstName}` : ''
              }${
                pickupLoc.label !== dropoffLoc.label
                  ? ` · Route: ${pickupLoc.label} → ${dropoffLoc.label}`
                  : ''
              }${flexibleChoiceNote} · Anfahrt ca. ${deadheadEst.minutes} Min.${
                isSwitchPrev ? ' · inkl. Fahrzeugwechsel' : ''
              }${
                evBreakInsertedFor
                  ? ` · nach E-Auto-Ladepause (${evBreakInsertedFor.chargeLabel})`
                  : ''
              }`,
              source: 'ai',
            };

            if (!bestCandidate || score < bestCandidate.score) {
              bestCandidate = { score, student: s, units, consumedQuotaUnits, ride };
            }
          }
        }
      }

      if (!bestCandidate) break;

      proposed.push(bestCandidate.ride);
      dayLessons.push(bestCandidate.ride);
      proposedCountByStudent.set(
        bestCandidate.student.id,
        (proposedCountByStudent.get(bestCandidate.student.id) ?? 0) + 1,
      );
      const curRem = remainingByStudentWeek.get(`${bestCandidate.student.id}_${wk}`) ?? 0;
      remainingByStudentWeek.set(
        `${bestCandidate.student.id}_${wk}`,
        Math.max(0, curRem - bestCandidate.consumedQuotaUnits),
      );
    }
  }

  // Post-Pass #1 (Tagesend-Zielort-Anker): Wenn mehrere gleich lange Fahrten am selben Tag flexibel passen,
  // tausche die am nächsten am Feierabend-Anker endende Fahrt auf den letzten Tages-Slot.
  if (proposed.length > 1) {
    const { minutesFactor } = getEndOfDayWeightMultiplier(
      input.instructorProfile?.endOfDayWeight,
    );
    const eodBase = resolveEndOfDayAnchorLocation({
      instructorProfile: input.instructorProfile,
      branches: input.branches,
    });
    if (eodBase.enabled) {
      const datesWithProposed = Array.from(new Set(proposed.map((r) => r.date)));
      for (const dateKey of datesWithProposed) {
        const dayAll = [
          ...input.lockedLessons.filter((l) => isRideActiveStatus(l.status) && l.date === dateKey),
          ...proposed.filter((r) => r.date === dateKey),
        ].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
        const lastIdx = dayAll.length - 1;
        const lastRide = dayAll[lastIdx];
        if (!lastRide || lastRide.source !== 'ai' || lastRide.buddyHandoverRideId) continue;
        const lastEod = resolveEndOfDayAnchorLocation({
          instructorProfile: input.instructorProfile,
          vehicle: input.vehicles.find((v) => v.id === lastRide.vehicleId),
          secondaryVehicle: input.vehicles.find((v) => v.id === lastRide.secondaryVehicleId),
          branches: input.branches,
        });
        if (!lastEod.enabled || !lastEod.location) continue;
        const currentReturnMin = estimateLocationTravel(
          {
            label: lastRide.dropoffLabel,
            addressText: lastRide.dropoffAddress,
            lat: lastRide.dropoffLat,
            lng: lastRide.dropoffLng,
          },
          lastEod.location,
          input.roadMatrix,
        ).minutes;

        const darkWin = darknessByDate[dateKey];
        let bestSwapIdx = -1;
        let bestGain = 0;

        for (let i = 0; i < lastIdx; i += 1) {
          const cand = dayAll[i];
          if (cand.source !== 'ai' || cand.buddyHandoverRideId) continue;
          if (cand.durationMin !== lastRide.durationMin) continue;
          if (cand.vehicleId !== lastRide.vehicleId || (cand.secondaryVehicleId ?? null) !== (lastRide.secondaryVehicleId ?? null)) {
            continue;
          }
          if (cand.category === 'night' || lastRide.category === 'night') {
            if (
              darkWin &&
              (cand.category === 'night' && !isTimeRangeInDarkness(lastRide.startTime, lastRide.endTime, darkWin))
            ) {
              continue;
            }
            if (
              darkWin &&
              (lastRide.category === 'night' && !isTimeRangeInDarkness(cand.startTime, cand.endTime, darkWin))
            ) {
              continue;
            }
          }
          const candStu = input.students.find((x) => x.id === cand.studentId);
          const lastStu = input.students.find((x) => x.id === lastRide.studentId);
          if (!candStu || !lastStu) continue;
          const candStartMin = timeToMinutes(cand.startTime);
          const candEndMin = timeToMinutes(cand.endTime);
          const lastStartMin = timeToMinutes(lastRide.startTime);
          const lastEndMin = timeToMinutes(lastRide.endTime);
          if (
            !isStudentAvailableForWindow(candStu, dateKey, lastStartMin, lastEndMin).available ||
            !isStudentAvailableForWindow(lastStu, dateKey, candStartMin, candEndMin).available
          ) {
            continue;
          }
          const candExtBusy = (input.externalStudentBusySlots ?? []).some(
            (ex) =>
              ex.studentId === candStu.id &&
              ex.date === dateKey &&
              rangesOverlap(lastStartMin, lastEndMin, timeToMinutes(ex.startTime), timeToMinutes(ex.endTime)),
          );
          const lastExtBusy = (input.externalStudentBusySlots ?? []).some(
            (ex) =>
              ex.studentId === lastStu.id &&
              ex.date === dateKey &&
              rangesOverlap(candStartMin, candEndMin, timeToMinutes(ex.startTime), timeToMinutes(ex.endTime)),
          );
          if (candExtBusy || lastExtBusy) continue;

          const newLastReturnMin = estimateLocationTravel(
            {
              label: cand.dropoffLabel,
              addressText: cand.dropoffAddress,
              lat: cand.dropoffLat,
              lng: cand.dropoffLng,
            },
            lastEod.location,
            input.roadMatrix,
          ).minutes;
          const savingMin = currentReturnMin - newLastReturnMin;
          if (savingMin * minutesFactor >= 3 && savingMin > bestGain) {
            bestGain = savingMin;
            bestSwapIdx = i;
          }
        }

        if (bestSwapIdx >= 0) {
          const swapped = dayAll[bestSwapIdx];
          const tmpStart = swapped.startTime;
          const tmpEnd = swapped.endTime;
          swapped.startTime = lastRide.startTime;
          swapped.endTime = lastRide.endTime;
          lastRide.startTime = tmpStart;
          lastRide.endTime = tmpEnd;
        }
      }
    }
  }

  proposed.sort((a, b) => `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`));

  if (buddyMap.size > 0 && proposed.length > 0) {
    const proposedByDate = new Map<string, PlannedRideDto[]>();
    for (const p of proposed) {
      const list = proposedByDate.get(p.date) ?? [];
      list.push(p);
      proposedByDate.set(p.date, list);
    }
    for (const [dateKey, dayProposed] of proposedByDate.entries()) {
      const dayCombined = [
        ...input.lockedLessons.filter((l) => isRideActiveStatus(l.status) && l.date === dateKey),
        ...dayProposed,
      ].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
      for (let i = 1; i < dayCombined.length; i += 1) {
        const prev = dayCombined[i - 1];
        const curr = dayCombined[i];
        const gap = timeToMinutes(curr.startTime) - timeToMinutes(prev.endTime);
        const sameVehicle =
          prev.transmission === curr.transmission &&
          (!prev.vehicleId || !curr.vehicleId || prev.vehicleId === curr.vehicleId) &&
          (prev.secondaryVehicleId ?? null) === (curr.secondaryVehicleId ?? null);
        if (
          sameVehicle &&
          gap >= 0 &&
          gap <= 5 &&
          areActiveRideBuddiesFromMap(prev.studentId, curr.studentId, buddyMap)
        ) {
          const prevStudent = input.students.find((x) => x.id === prev.studentId);
          const currStudent = input.students.find((x) => x.id === curr.studentId);
          if (dayProposed.includes(curr)) {
            curr.estimatedDeadheadMin = 0;
            curr.estimatedDeadheadKm = 0;
            curr.pickupType = 'handoff';
            curr.buddyHandoverRideId = prev.id;
            curr.buddyHandoverFirstName = extractFirstName(prevStudent?.fullName ?? null);
          }
          if (dayProposed.includes(prev) && !prev.buddyHandoverRideId) {
            prev.dropoffType = 'handoff';
            prev.buddyHandoverRideId = curr.id;
            prev.buddyHandoverFirstName = extractFirstName(currStudent?.fullName ?? null);
          }
        }
      }
    }
  }

  const unscheduled: AiUnscheduledItem[] = [];
  for (const s of eligibleStudents) {
    const stuTarget = effectiveTargetByStudent.get(s.id) ?? s.desiredLessonsPerWeek;
    let stillMissing = 0;
    let totalRequested = 0;
    for (const wk of weekBuckets) {
      const rem = remainingByStudentWeek.get(`${s.id}_${wk}`) ?? 0;
      stillMissing += rem;
      totalRequested += stuTarget;
    }
    if (stillMissing > 0) {
      const scheduled = Math.max(0, totalRequested - stillMissing);
      const effInstrId = input.targetInstructorId ?? input.instructorId;
      const manualFrom = Math.max(
        1,
        s.b197SwitchAtLesson ?? input.workRules.b197ManualFromLesson ?? 5,
      );
      const manualCount = input.workRules.b197ManualLessonCount;
      const nextRegNum = (s.completedRegularUnits ?? s.completedLessonsCount) + scheduled + 1;
      const needsManualPkw =
        s.licenseClass === 'B' ||
        (s.licenseClass === 'B197' &&
          nextRegNum >= manualFrom &&
          (manualCount === null || nextRegNum < manualFrom + manualCount));

      let reason =
        enabledCategories.includes('night') && !enabledCategories.includes('regular')
          ? 'Kein passendes Dunkelfenster / Zeitfenster innerhalb der Arbeitszeit.'
          : 'Nicht alle gewünschten Fahrten passten konfliktfrei in Zeitfenster, Fahrzeugblöcke und Arbeitszeitkorridor.';

      if (needsManualPkw && input.vehicleAvailabilityRules) {
        const eligibleManualPkws = input.vehicles.filter(
          (v) =>
            v.isActive &&
            isPkwVehicleType(v.vehicleType) &&
            v.transmission === 'manual' &&
            (!v.usedPrivately ||
              v.defaultInstructorId === effInstrId ||
              v.instructorId === effInstrId),
        );
        const rangeDates = getDatesInRange(input.rangeStart, input.rangeEnd);
        const anyManualAvailInRange = eligibleManualPkws.some((v) => {
          if (v.availabilityMode !== 'scheduled_windows') return true;
          return rangeDates.some(
            (d) =>
              getEffectiveVehicleAllowedWindowsForDate({
                vehicle: v,
                rules: input.vehicleAvailabilityRules!,
                instructorId: effInstrId,
                dateIso: d,
              }).length > 0,
          );
        });
        if (eligibleManualPkws.length > 0 && !anyManualAvailInRange) {
          let earliestNext: { date: string; isoWeek: number } | null = null;
          for (const mv of eligibleManualPkws) {
            const nxt = findNextAvailableDateForVehicle({
              vehicle: mv,
              rules: input.vehicleAvailabilityRules,
              instructorId: effInstrId,
              afterDateIso: input.rangeEnd,
            });
            if (nxt && (!earliestNext || nxt.date < earliestNext.date)) {
              earliestNext = { date: nxt.date, isoWeek: nxt.isoWeek };
            }
          }
          reason = earliestNext
            ? `Kein Schaltwagen im Planungszeitraum zugewiesen (nächste Verfügbarkeit: ab KW ${earliestNext.isoWeek}, ${formatDateDe(earliestNext.date)}).`
            : 'Kein Schaltwagen im Planungszeitraum für diesen Fahrlehrer zugewiesen.';
        }
      }

      unscheduled.push({
        studentId: s.id,
        studentName: s.fullName,
        requestedLessons: totalRequested,
        scheduledLessons: scheduled,
        reason,
      });
    }
  }

  const validationIssues = validateSchedulePlan(proposed, input.lockedLessons, {
    branches: input.branches,
    vehicles: input.vehicles,
    students: input.students,
    workRules: input.workRules,
    blockedPeriods: input.blockedPeriods,
    scheduleTimeBlocks: input.scheduleTimeBlocks,
    rangeStart: input.rangeStart,
    rangeEnd: input.rangeEnd,
    planningOptions,
    fahrlgConfig: input.fahrlgConfig,
    specialRideChainConfig: chainConfig,
    darknessWindowsByDate: darknessByDate,
    targetInstructorId: input.targetInstructorId ?? input.instructorId,
    externalVehicleBusySlots: input.externalVehicleBusySlots,
    externalStudentBusySlots: input.externalStudentBusySlots,
    rideBuddies: input.rideBuddies,
    roadMatrix: input.roadMatrix,
  });

  const avgDeadhead =
    proposed.length > 0
      ? Math.round(
          proposed.reduce((sum, l) => sum + l.estimatedDeadheadMin, 0) / proposed.length,
        )
      : 0;

  return {
    summary: `Lokaler Optimierungs-Fallback (${formatDateDe(input.rangeStart)}–${formatDateDe(
      input.rangeEnd,
    )}): ${proposed.length} Fahrstunden mit Ø ${avgDeadhead} Min. Anfahrt geplant.`,
    lessons: proposed,
    unscheduled,
    validationIssues,
    usedModel: input.usedModel || 'local-heuristic',
    usedFallback: true,
    anonymizedPreview: {
      systemPrompt: 'Lokaler Fallback ohne externe KI-Übertragung.',
      userPrompt: 'Keine externen Prompts gesendet.',
      studentMappings: input.session.students.map((s) => ({
        anonId: s.anonId,
        realName: s.realName,
        licenseClass: s.licenseClass,
      })),
      branchMappings: input.session.branches.map((b) => ({
        anonId: b.anonId,
        realName: b.realName,
      })),
      vehicleMappings: input.session.vehicles.map((v) => ({
        anonId: v.anonId,
        code: v.realCode,
        transmission: v.transmission,
      })),
    },
    darknessWindows,
    planningOptions,
    routingSource: input.routingSource ?? 'heuristic',
    routingWarning: input.routingWarning,
  };
}
