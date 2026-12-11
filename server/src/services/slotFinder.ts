import type {
  BestSlotCandidateDto,
  BlockedPeriodDto,
  BranchDto,
  DrivingSchoolDto,
  FahrlgComplianceConfig,
  FindBestSlotsRequest,
  FindBestSlotsResponse,
  InstructorProfileDto,
  PlannedRideDto,
  PlannableRideCategory,
  ScheduleTimeBlockDto,
  SchoolHolidayPeriodDto,
  SchoolInstructorSummaryDto,
  SpecialLocationDto,
  StudentDto,
  TrafficProfileDto,
  VehicleAvailabilityRuleDto,
  VehicleBlockedPeriodDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import {
  calculateDarknessWindow,
  isTimeRangeInDarkness,
  resolveSchoolDarknessOptions,
  resolveSchoolReferenceCoords,
} from './darkness.js';
import {
  berlinLocalToUtcDate,
  formatWeekdayDateDe,
  getDatesInRange,
  getWeekday,
  getWeekdayNumber,
  minutesToTime,
  rangesOverlap,
  timeToMinutes,
  WEEKDAY_LABELS_SHORT,
} from './dateUtils.js';
import {
  branchToLocation,
  estimateLocationTravelWithTraffic,
  formatAddress,
  type LocationDescriptor,
  resolveEndOfDayAnchorLocation,
  resolveVehicleDayAnchorLocation,
  type RoadMatrix,
  studentHomeToLocation,
} from './distance.js';
import { evaluateInstructorDayFahrlg } from './fahrlgCompliance.js';
import {
  checkStudentVehicleCompatibility,
  findMatchingAvailability,
} from './gapFillers.js';
import { isDateBlocked } from './holidays.js';
import {
  computeEffectiveBlockWindow,
  doesScheduleTimeBlockApplyToInstructor,
} from './scheduleTimeBlocks.js';
import {
  endpointToLocationDescriptor,
  resolveAvailabilityLocationEndpoints,
} from './studentLocations.js';
import { isRideActiveStatus, isStudentTrainingActive } from './trainingRules.js';
import { checkVehicleSlotAvailability } from './vehicleAvailability.js';

export interface InstructorSchedulingContext {
  instructor: SchoolInstructorSummaryDto;
  profile: InstructorProfileDto | null;
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
}

function getEffectiveWorkWindowForDate(
  rules: WorkRulesDto,
  dateIso: string,
): { enabled: boolean; startMin: number; endMin: number } {
  const wdKey = getWeekday(dateIso);
  const wdNum = getWeekdayNumber(dateIso);
  const ds = rules.daySchedules?.[wdKey];
  if (ds) {
    return {
      enabled: ds.enabled,
      startMin: timeToMinutes(ds.start || rules.startTime),
      endMin: timeToMinutes(ds.end || rules.endTime),
    };
  }
  return {
    enabled: rules.activeDays.includes(wdNum),
    startMin: timeToMinutes(rules.startTime || '08:00'),
    endMin: timeToMinutes(rules.endTime || '18:00'),
  };
}

function resolveRequestPickupLocation(params: {
  requestPickup?: FindBestSlotsRequest['pickupLocation'];
  student: StudentDto;
  branches: BranchDto[];
  specialLocations: SpecialLocationDto[];
}): {
  type: PlannedRideDto['pickupType'];
  location: LocationDescriptor;
} | null {
  const rp = params.requestPickup;
  if (!rp) return null;

  if (rp.type === 'branch' && rp.branchId) {
    const b = params.branches.find((x) => x.id === rp.branchId);
    if (b) {
      return { type: 'branch', location: branchToLocation(b) };
    }
  }
  if ((rp.type === 'special' || rp.type === 'meeting_point') && rp.specialLocationId) {
    const sp = params.specialLocations.find((x) => x.id === rp.specialLocationId);
    if (sp) {
      return {
        type: 'meeting_point',
        location: {
          label: sp.label,
          addressText: formatAddress({
            street: sp.street,
            postalCode: sp.postalCode,
            city: sp.city,
          }),
          postalCode: sp.postalCode,
          city: sp.city,
          street: sp.street,
          lat: sp.latitude,
          lng: sp.longitude,
        },
      };
    }
  }
  if (rp.type === 'saved_location' && rp.savedLocationId) {
    const sl = (params.student.savedLocations ?? []).find((x) => x.id === rp.savedLocationId);
    if (sl) {
      return {
        type: 'meeting_point',
        location: {
          label: sl.label,
          addressText: formatAddress({
            street: sl.street,
            postalCode: sl.postalCode,
            city: sl.city,
          }),
          postalCode: sl.postalCode,
          city: sl.city,
          street: sl.street,
          lat: sl.latitude,
          lng: sl.longitude,
        },
      };
    }
  }
  if (rp.type === 'home') {
    return { type: 'home', location: studentHomeToLocation(params.student) };
  }
  if (rp.address?.trim() || rp.label?.trim() || (typeof rp.lat === 'number' && typeof rp.lng === 'number')) {
    const addr = rp.address?.trim() || '';
    const lbl = rp.label?.trim() || addr || 'Wunsch-Treffpunkt';
    return {
      type: rp.type === 'meeting_point' || rp.type === 'custom' ? rp.type : 'meeting_point',
      location: {
        label: lbl,
        addressText: addr || lbl,
        lat: rp.lat ?? null,
        lng: rp.lng ?? null,
      },
    };
  }
  return null;
}

export function findBestSlotsForStudent(params: {
  request: FindBestSlotsRequest;
  student: StudentDto;
  school: DrivingSchoolDto | null;
  instructorContexts: InstructorSchedulingContext[];
  vehicles: VehicleDto[];
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  schoolLessons: PlannedRideDto[];
  vehicleBlockedPeriods?: VehicleBlockedPeriodDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  fahrlgConfig: FahrlgComplianceConfig;
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
  roadMatrix?: RoadMatrix;
}): FindBestSlotsResponse {
  const {
    request,
    student,
    school,
    instructorContexts,
    vehicles,
    branches,
    specialLocations = [],
    schoolLessons,
    vehicleBlockedPeriods = [],
    vehicleAvailabilityRules = [],
    scheduleTimeBlocks = [],
    fahrlgConfig,
    trafficProfile,
    schoolHolidays = [],
    roadMatrix,
  } = params;

  const durationMin = Math.max(30, Math.min(240, Math.round(request.durationMin || 90)));
  const category: PlannableRideCategory = request.category ?? 'regular';
  const maxResults = Math.max(1, Math.min(12, request.maxResults ?? 8));
  const includeWithoutAvailability = Boolean(request.includeWithoutAvailability);

  const allDates = getDatesInRange(request.dateFrom, request.dateTo).slice(0, 21);
  const weekdaySet =
    request.weekdays && request.weekdays.length > 0 ? new Set(request.weekdays) : null;
  const filteredDates = weekdaySet
    ? allDates.filter((d) => weekdaySet.has(getWeekdayNumber(d)))
    : allDates;

  const eligibleInstructors = instructorContexts.filter((ctx) => {
    if (request.instructorId && ctx.instructor.id !== request.instructorId) return false;
    if (!ctx.instructor.isActive) return false;
    const allowedClasses = ctx.instructor.teachingLicenseClasses;
    if (
      allowedClasses &&
      allowedClasses.length > 0 &&
      !allowedClasses.includes(student.licenseClass)
    ) {
      return false;
    }
    return true;
  });

  const excludedSummary = {
    daysChecked: filteredDates.length,
    instructorsChecked: eligibleInstructors.length,
    noAvailabilityCount: 0,
    timeBlockConflicts: 0,
    vehicleUnavailableCount: 0,
    pairedVehicleConflicts: 0,
    darknessConflicts: 0,
    fahrlgLimitConflicts: 0,
  };

  if (!isStudentTrainingActive(student) || eligibleInstructors.length === 0 || filteredDates.length === 0) {
    return {
      studentId: student.id,
      studentName: student.fullName,
      dateFrom: request.dateFrom,
      dateTo: request.dateTo,
      durationMin,
      category,
      candidates: [],
      excludedSummary,
    };
  }

  const { lat: refLat, lng: refLng } = resolveSchoolReferenceCoords(branches);
  const darkOpts = resolveSchoolDarknessOptions(school);
  const customPickupOverride = resolveRequestPickupLocation({
    requestPickup: request.pickupLocation,
    student,
    branches,
    specialLocations,
  });

  const rawCandidates: Array<BestSlotCandidateDto & { bucketKey: string }> = [];

  for (const dateIso of filteredDates) {
    const activeDayRidesAll = schoolLessons
      .filter((r) => r.date === dateIso && isRideActiveStatus(r.status))
      .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
    const studentDayRides = activeDayRidesAll.filter((r) => r.studentId === student.id);
    const darknessWin =
      category === 'night'
        ? calculateDarknessWindow(dateIso, refLat, refLng, darkOpts)
        : null;
    const dayBlockers = vehicleBlockedPeriods.filter((blk) => {
      const dayStartUtc = berlinLocalToUtcDate(dateIso, '00:00')?.getTime() ?? 0;
      const dayEndUtc = berlinLocalToUtcDate(dateIso, '23:59')?.getTime() ?? 0;
      const bStart = new Date(blk.startAt).getTime();
      const bEnd = new Date(blk.endAt).getTime();
      return bStart <= dayEndUtc && bEnd >= dayStartUtc;
    });

    for (const ctx of eligibleInstructors) {
      const instrId = ctx.instructor.id;
      const rules = ctx.workRules;
      const blkInfo = isDateBlocked(dateIso, rules.federalState, ctx.blockedPeriods);
      if (blkInfo.blocked) continue;

      const workWin = getEffectiveWorkWindowForDate(rules, dateIso);
      if (!workWin.enabled || workWin.endMin - workWin.startMin < durationMin) continue;

      const instrDayRides = activeDayRidesAll.filter((r) => r.instructorId === instrId);
      const instrDayBlocks = scheduleTimeBlocks
        .filter(
          (tb) => tb.blockDate === dateIso && doesScheduleTimeBlockApplyToInstructor(tb, instrId),
        )
        .map((tb) => ({
          block: tb,
          ...computeEffectiveBlockWindow(tb),
        }));

      const candidateStarts = new Set<number>();
      for (let t = workWin.startMin; t + durationMin <= workWin.endMin; t += 15) {
        candidateStarts.add(t);
      }
      const buf = Math.max(0, rules.bufferMinutes ?? 10);
      for (const r of instrDayRides) {
        const rs = timeToMinutes(r.startTime);
        const re = timeToMinutes(r.endTime);
        if (re + buf + durationMin <= workWin.endMin) candidateStarts.add(re + buf);
        if (rs - buf - durationMin >= workWin.startMin) candidateStarts.add(rs - buf - durationMin);
        if (re + durationMin <= workWin.endMin) candidateStarts.add(re);
      }

      const sortedStarts = Array.from(candidateStarts).sort((a, b) => a - b);

      for (const startMin of sortedStarts) {
        const endMin = startMin + durationMin;
        if (startMin < workWin.startMin || endMin > workWin.endMin) continue;

        const startStr = minutesToTime(startMin);
        const endStr = minutesToTime(endMin);

        // 1. Darkness check if night
        if (darknessWin && !isTimeRangeInDarkness(startStr, endStr, darknessWin)) {
          excludedSummary.darknessConflicts += 1;
          continue;
        }

        // 2. Student overlap
        if (
          studentDayRides.some((r) =>
            rangesOverlap(startMin, endMin, timeToMinutes(r.startTime), timeToMinutes(r.endTime)),
          )
        ) {
          continue;
        }

        // 3. Instructor ride overlap + buffer
        const overlappingRide = instrDayRides.find((r) =>
          rangesOverlap(startMin, endMin, timeToMinutes(r.startTime), timeToMinutes(r.endTime)),
        );
        if (overlappingRide) continue;

        // 4. schedule_time_blocks conflict
        if (
          instrDayBlocks.some((tb) =>
            rangesOverlap(startMin, endMin, tb.effStartMin, tb.effEndMin),
          )
        ) {
          excludedSummary.timeBlockConflicts += 1;
          continue;
        }

        // 5. Student availability & exclusions
        const avCheck = findMatchingAvailability(student, dateIso, startMin, endMin);
        if (avCheck.status === 'excluded') {
          excludedSummary.noAvailabilityCount += 1;
          continue;
        }
        if (avCheck.status === 'missing' && !includeWithoutAvailability) {
          excludedSummary.noAvailabilityCount += 1;
          continue;
        }

        // 6. Busy vehicles (rides, blockers, availability rules)
        const busyVehicleIds = new Set<string>();
        for (const r of activeDayRidesAll) {
          if (rangesOverlap(startMin, endMin, timeToMinutes(r.startTime), timeToMinutes(r.endTime))) {
            if (r.vehicleId) busyVehicleIds.add(r.vehicleId);
            if (r.secondaryVehicleId) busyVehicleIds.add(r.secondaryVehicleId);
          }
        }
        const slotStartUtc = berlinLocalToUtcDate(dateIso, startStr);
        const slotEndUtc = berlinLocalToUtcDate(dateIso, endStr);
        if (slotStartUtc && slotEndUtc) {
          for (const blk of dayBlockers) {
            const bStart = new Date(blk.startAt).getTime();
            const bEnd = new Date(blk.endAt).getTime();
            if (slotStartUtc.getTime() < bEnd && bStart < slotEndUtc.getTime()) {
              busyVehicleIds.add(blk.vehicleId);
            }
          }
        }
        for (const v of vehicles) {
          if (!v.isActive || v.availabilityMode !== 'scheduled_windows') continue;
          const vAv = checkVehicleSlotAvailability({
            vehicle: v,
            rules: vehicleAvailabilityRules,
            instructorId: instrId,
            dateIso,
            startTime: startStr,
            endTime: endStr,
          });
          if (!vAv.available) {
            busyVehicleIds.add(v.id);
          }
        }

        const prevRide = [...instrDayRides]
          .filter((r) => timeToMinutes(r.endTime) <= startMin)
          .sort((a, b) => timeToMinutes(b.endTime) - timeToMinutes(a.endTime))[0] ?? null;
        const nextRide = [...instrDayRides]
          .filter((r) => timeToMinutes(r.startTime) >= endMin)
          .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime))[0] ?? null;

        const hintPrimary = prevRide?.vehicleId
          ? vehicles.find((v) => v.id === prevRide.vehicleId) ?? null
          : nextRide?.vehicleId
            ? vehicles.find((v) => v.id === nextRide.vehicleId) ?? null
            : null;
        const hintSecondary = prevRide?.secondaryVehicleId
          ? vehicles.find((v) => v.id === prevRide.secondaryVehicleId) ?? null
          : nextRide?.secondaryVehicleId
            ? vehicles.find((v) => v.id === nextRide.secondaryVehicleId) ?? null
            : null;

        const vehMatch = checkStudentVehicleCompatibility({
          student,
          vehicles,
          workRules: rules,
          instructorId: instrId,
          slotVehicle: hintPrimary,
          slotSecondaryVehicle: hintSecondary,
          busyVehicleIds,
          allowVehicleSwitch: true,
          category,
        });
        if (!vehMatch.compatible || !vehMatch.vehicleId) {
          if (vehMatch.reason.includes('gekoppel')) {
            excludedSummary.pairedVehicleConflicts += 1;
          } else {
            excludedSummary.vehicleUnavailableCount += 1;
          }
          continue;
        }

        const primaryVehObj = vehicles.find((v) => v.id === vehMatch.vehicleId) ?? null;
        const secondaryVehObj = vehMatch.secondaryVehicleId
          ? vehicles.find((v) => v.id === vehMatch.secondaryVehicleId) ?? null
          : null;

        // 7. FahrlG 495-Min Limit
        const mockRide: PlannedRideDto = {
          id: `cand-${dateIso}-${startStr}`,
          instructorId: instrId,
          studentId: student.id,
          branchId: student.defaultBranchId ?? null,
          vehicleId: vehMatch.vehicleId,
          secondaryVehicleId: vehMatch.secondaryVehicleId,
          secondaryVehicleCode: secondaryVehObj?.code ?? null,
          secondaryVehicleLabel: secondaryVehObj?.label ?? null,
          transmission: vehMatch.transmission,
          vehicleCode: vehMatch.vehicleCode,
          vehicleLabel: vehMatch.vehicleLabel,
          category,
          date: dateIso,
          startTime: startStr,
          endTime: endStr,
          durationMin,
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
        const fahrlgAfter = evaluateInstructorDayFahrlg({
          instructorId: instrId,
          date: dateIso,
          rides: [...instrDayRides, mockRide],
          config: fahrlgConfig,
        });
        if (fahrlgConfig.enforceFahrlgLimit && fahrlgAfter.limitExceeded) {
          excludedSummary.fahrlgLimitConflicts += 1;
          continue;
        }

        // 8. Resolve Pickup & Dropoff + Route Detour Scoring
        const slotEndpoints =
          avCheck.status === 'exact_slot'
            ? resolveAvailabilityLocationEndpoints({
                slot: avCheck.matchingSlot,
                student,
                branches,
                specialLocations,
              })
            : null;
        const pickupType: PlannedRideDto['pickupType'] = customPickupOverride
          ? customPickupOverride.type
          : slotEndpoints
            ? slotEndpoints.pickup.lessonLocationType
            : 'home';
        const pickupLoc: LocationDescriptor = customPickupOverride
          ? customPickupOverride.location
          : slotEndpoints
            ? endpointToLocationDescriptor(slotEndpoints.pickup)
            : studentHomeToLocation(student);

        const dropoffType: PlannedRideDto['dropoffType'] = customPickupOverride
          ? customPickupOverride.type
          : slotEndpoints && !slotEndpoints.dropoff.isFlexible
            ? slotEndpoints.dropoff.lessonLocationType
            : 'home';
        const dropoffLoc: LocationDescriptor = customPickupOverride
          ? customPickupOverride.location
          : slotEndpoints && !slotEndpoints.dropoff.isFlexible
            ? endpointToLocationDescriptor(slotEndpoints.dropoff)
            : studentHomeToLocation(student);

        const anchorBefore: LocationDescriptor = prevRide
          ? {
              label: prevRide.dropoffLabel || prevRide.dropoffAddress || 'Vorherige Fahrt',
              addressText: prevRide.dropoffAddress || prevRide.dropoffLabel || '',
              lat: prevRide.dropoffLat,
              lng: prevRide.dropoffLng,
            }
          : resolveVehicleDayAnchorLocation({
              vehicle: primaryVehObj,
              secondaryVehicle: secondaryVehObj,
              branches,
              instructorProfile: ctx.profile,
              role: 'start',
            }).location;

        const eodAnchor = resolveEndOfDayAnchorLocation({
          instructorProfile: ctx.profile,
          vehicle: primaryVehObj,
          secondaryVehicle: secondaryVehObj,
          branches,
        });
        const anchorAfter: LocationDescriptor | null = nextRide
          ? {
              label: nextRide.pickupLabel || nextRide.pickupAddress || 'Nächste Fahrt',
              addressText: nextRide.pickupAddress || nextRide.pickupLabel || '',
              lat: nextRide.pickupLat,
              lng: nextRide.pickupLng,
            }
          : eodAnchor.enabled
            ? eodAnchor.location
            : null;

        const isSwitchBefore = Boolean(
          prevRide &&
            ((prevRide.vehicleId ?? null) !== vehMatch.vehicleId ||
              (prevRide.secondaryVehicleId ?? null) !== (vehMatch.secondaryVehicleId ?? null)),
        );
        const estBefore = estimateLocationTravelWithTraffic({
          from: anchorBefore,
          to: pickupLoc,
          roadMatrix,
          trafficProfile,
          holidayPeriods: schoolHolidays,
          departureDate: dateIso,
          departureTime: prevRide ? prevRide.endTime : startStr,
          contextType: category === 'highway' || category === 'overland' ? category : 'transfer',
          isVehicleSwitch: isSwitchBefore,
        });
        const minGapBefore = Math.max(
          buf,
          estBefore.minutes,
          isSwitchBefore ? rules.vehicleSwitchBufferMinutes : 0,
        );
        if (prevRide) {
          const gapBefore = startMin - timeToMinutes(prevRide.endTime);
          if (gapBefore < minGapBefore) continue;
        }

        const isSwitchAfter = Boolean(
          nextRide &&
            ((nextRide.vehicleId ?? null) !== vehMatch.vehicleId ||
              (nextRide.secondaryVehicleId ?? null) !== (vehMatch.secondaryVehicleId ?? null)),
        );
        const estAfter = anchorAfter
          ? estimateLocationTravelWithTraffic({
              from: dropoffLoc,
              to: anchorAfter,
              roadMatrix,
              trafficProfile,
              holidayPeriods: schoolHolidays,
              departureDate: dateIso,
              departureTime: endStr,
              isVehicleSwitch: isSwitchAfter,
            })
          : { minutes: 0, km: 0, method: 'fallback' as const };
        const minGapAfter = Math.max(
          buf,
          estAfter.minutes,
          isSwitchAfter ? rules.vehicleSwitchBufferMinutes : 0,
        );
        if (nextRide) {
          const gapAfter = timeToMinutes(nextRide.startTime) - endMin;
          if (gapAfter < minGapAfter) continue;
        }

        let detourMinutes = estBefore.minutes;
        let detourKm = estBefore.km;
        if (prevRide && nextRide && anchorAfter) {
          const baseline = estimateLocationTravelWithTraffic({
            from: anchorBefore,
            to: anchorAfter,
            roadMatrix,
            trafficProfile,
            holidayPeriods: schoolHolidays,
            departureDate: dateIso,
            departureTime: prevRide.endTime,
          });
          detourMinutes = Math.max(0, estBefore.minutes + estAfter.minutes - baseline.minutes);
          detourKm = Math.max(0, Math.round((estBefore.km + estAfter.km - baseline.km) * 10) / 10);
        } else if (prevRide) {
          detourMinutes = estBefore.minutes;
          detourKm = estBefore.km;
        } else if (nextRide) {
          detourMinutes = estAfter.minutes;
          detourKm = estAfter.km;
        }

        let reason = '';
        if (prevRide && estBefore.minutes <= 15) {
          const prevPlace =
            prevRide.dropoffLabel?.trim() || prevRide.pickupLabel?.trim() || 'vorheriger Fahrt';
          reason = `Nur +${detourMinutes} Min. Umweg nach Fahrt bei ${prevPlace}`;
        } else if (nextRide && estAfter.minutes <= 15) {
          const nextPlace =
            nextRide.pickupLabel?.trim() || nextRide.dropoffLabel?.trim() || 'nächster Fahrt';
          reason = `Nur +${detourMinutes} Min. Umweg vor Fahrt bei ${nextPlace}`;
        } else if (!nextRide && eodAnchor.enabled && endMin >= workWin.endMin - 180) {
          reason = `Spät-Slot nahe Tagesend-Anker (${eodAnchor.label}, ca. ${estAfter.minutes} Min. Rückweg)`;
        } else {
          reason = `${
            avCheck.status === 'exact_slot' ? 'Passendes Schüler-Zeitfenster' : 'Freier Termin-Korridor'
          } · ca. ${detourMinutes} Min. Anfahrt`;
        }

        // Score (lower = better)
        let score = detourMinutes * 3 + Math.round(detourKm);
        if (avCheck.status === 'exact_slot') score -= 30;
        else score += 15;
        if (student.primaryInstructorId && student.primaryInstructorId === instrId) score -= 18;
        if (prevRide && startMin - timeToMinutes(prevRide.endTime) <= buf + 10) score -= 12;
        if (nextRide && timeToMinutes(nextRide.startTime) - endMin <= buf + 10) score -= 12;
        if (!prevRide && !nextRide) score += 10;

        const wdShort = WEEKDAY_LABELS_SHORT[getWeekday(dateIso)] ?? '';
        const bucketHour = Math.floor(startMin / 60);

        rawCandidates.push({
          bucketKey: `${instrId}:${dateIso}:${bucketHour}`,
          slotKey: `${instrId}_${dateIso}_${startStr}`,
          instructorId: instrId,
          instructorName: ctx.instructor.fullName,
          date: dateIso,
          weekdayLabel: `${wdShort}, ${formatWeekdayDateDe(dateIso).split(', ').slice(1).join(', ')}`,
          startTime: startStr,
          endTime: endStr,
          durationMin,
          category,
          vehicleId: vehMatch.vehicleId,
          vehicleCode: vehMatch.vehicleCode,
          vehicleLabel: vehMatch.vehicleLabel,
          secondaryVehicleId: vehMatch.secondaryVehicleId,
          secondaryVehicleCode: vehMatch.secondaryVehicleCode,
          secondaryVehicleLabel: vehMatch.secondaryVehicleCode
            ? vehicles.find((x) => x.id === vehMatch.secondaryVehicleId)?.label ?? null
            : null,
          transmission: vehMatch.transmission,
          pickupType,
          pickupLabel: pickupLoc.label || pickupLoc.addressText || 'Abholort',
          pickupAddress: pickupLoc.addressText || pickupLoc.label || '',
          pickupLat: pickupLoc.lat ?? null,
          pickupLng: pickupLoc.lng ?? null,
          dropoffType,
          dropoffLabel: dropoffLoc.label || dropoffLoc.addressText || 'Zielort',
          dropoffAddress: dropoffLoc.addressText || dropoffLoc.label || '',
          dropoffLat: dropoffLoc.lat ?? null,
          dropoffLng: dropoffLoc.lng ?? null,
          detourMinutes,
          detourKm,
          availabilityMatch: avCheck.status === 'exact_slot' ? 'exact_slot' : 'flexible_without_slot',
          reason,
          fahrlgRemainingMinutesAfter: fahrlgAfter.remainingMinutes,
          score,
        });
      }
    }
  }

  rawCandidates.sort((a, b) => a.score - b.score || a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

  const picked: BestSlotCandidateDto[] = [];
  const seenBuckets = new Set<string>();
  for (const item of rawCandidates) {
    if (seenBuckets.has(item.bucketKey)) continue;
    seenBuckets.add(item.bucketKey);
    const { bucketKey: _omit, ...dto } = item;
    picked.push(dto);
    if (picked.length >= maxResults) break;
  }

  return {
    studentId: student.id,
    studentName: student.fullName,
    dateFrom: request.dateFrom,
    dateTo: request.dateTo,
    durationMin,
    category,
    candidates: picked,
    excludedSummary,
  };
}
