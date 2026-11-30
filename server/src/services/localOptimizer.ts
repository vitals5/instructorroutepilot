import { randomUUID } from 'node:crypto';
import type {
  AiPlanProposal,
  AiUnscheduledItem,
  BlockedPeriodDto,
  BranchDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import type { AnonymizationSession } from './anonymizer.js';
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
  formatAddress,
  type LocationDescriptor,
  type RoadMatrix,
  studentHomeToLocation,
} from './distance.js';
import { isDateBlocked } from './holidays.js';
import { isStudentAvailableForWindow, validateSchedulePlan } from './validator.js';
import { resolveRequiredVehicle } from './vehicles.js';

export interface LocalPlannerInput {
  instructorId: string;
  rangeStart: string;
  rangeEnd: string;
  branches: BranchDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  selectedStudentIds?: string[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  lockedLessons: PlannedRideDto[];
  roadMatrix?: RoadMatrix;
  session: AnonymizationSession;
  usedModel?: string;
  routingSource?: 'osrm' | 'heuristic';
  routingWarning?: string;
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
  };
}

function slotFreeWithVehicleBuffers(
  startMin: number,
  endMin: number,
  transmission: PlannedRideDto['transmission'],
  vehicleId: string | null,
  workRules: WorkRulesDto,
  dayLessons: PlannedRideDto[],
): boolean {
  for (const existing of dayLessons) {
    if (existing.status === 'cancelled') continue;
    const eStart = timeToMinutes(existing.startTime);
    const eEnd = timeToMinutes(existing.endTime);

    const isSwitch =
      existing.transmission !== transmission ||
      (existing.vehicleId && vehicleId && existing.vehicleId !== vehicleId);
    const reqGap = isSwitch
      ? Math.max(workRules.bufferMinutes, workRules.vehicleSwitchBufferMinutes)
      : workRules.bufferMinutes;

    if (rangesOverlap(startMin, endMin, eStart - reqGap, eEnd + reqGap)) {
      return false;
    }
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
      s.isActive &&
      s.studentStatus === 'active' &&
      (!input.selectedStudentIds || input.selectedStudentIds.includes(s.id)),
  );

  const weekBuckets = new Set(plannableDates.map((d) => getIsoWeekNumber(d)));
  const remainingByStudentWeek = new Map<string, number>();
  const scheduledOffset = new Map<string, number>();

  for (const s of eligibleStudents) {
    for (const wk of weekBuckets) {
      const anchored = input.lockedLessons.filter(
        (l) =>
          l.studentId === s.id &&
          l.status !== 'cancelled' &&
          getIsoWeekNumber(l.date) === wk,
      ).length;
      remainingByStudentWeek.set(`${s.id}_${wk}`, Math.max(0, s.desiredLessonsPerWeek - anchored));
    }
  }

  const defaultBranch =
    input.branches.find((b) => b.isDefaultStart && b.isActive) ??
    input.branches.find((b) => b.isActive) ??
    input.branches[0];
  const defaultStartLoc: LocationDescriptor = defaultBranch
    ? branchToLocation(defaultBranch)
    : { label: 'Startpunkt', addressText: '' };

  const proposed: PlannedRideDto[] = [];

  for (const date of plannableDates) {
    const wk = getIsoWeekNumber(date);
    const dayCfg = getEffectiveDayWindow(input.workRules, date);
    const dayStart = timeToMinutes(dayCfg.start);
    const dayEnd = timeToMinutes(dayCfg.end);

    const existingDay = input.lockedLessons.filter(
      (l) => l.date === date && l.status !== 'cancelled',
    );
    const dayLessons: PlannedRideDto[] = [...existingDay];

    let guard = 0;
    while (guard < 25) {
      guard += 1;
      dayLessons.sort((a, b) => a.startTime.localeCompare(b.startTime));

      let bestCandidate: {
        score: number;
        student: StudentDto;
        ride: PlannedRideDto;
      } | null = null;

      for (const s of eligibleStudents) {
        const remKey = `${s.id}_${wk}`;
        const rem = remainingByStudentWeek.get(remKey) ?? 0;
        if (rem <= 0) continue;

        const duration = s.lessonDurationMin || input.workRules.defaultLessonDurationMin || 45;
        const lessonNum = s.completedLessonsCount + 1 + (scheduledOffset.get(s.id) ?? 0);
        const reqVehicle = resolveRequiredVehicle({
          student: s,
          lessonNumber: lessonNum,
          vehicles: input.vehicles,
          rules: input.workRules,
        });

        const candidateStarts = new Set<number>();
        for (let t = dayStart; t + duration <= dayEnd; t += 15) {
          candidateStarts.add(t);
        }
        for (const existing of dayLessons) {
          const eStart = timeToMinutes(existing.startTime);
          const eEnd = timeToMinutes(existing.endTime);
          const isSwitch =
            existing.transmission !== reqVehicle.transmission ||
            (existing.vehicleId && reqVehicle.vehicleId && existing.vehicleId !== reqVehicle.vehicleId);
          const gap = isSwitch
            ? Math.max(input.workRules.bufferMinutes, input.workRules.vehicleSwitchBufferMinutes)
            : input.workRules.bufferMinutes;

          if (eStart - gap - duration >= dayStart) candidateStarts.add(eStart - gap - duration);
          if (eEnd + gap + duration <= dayEnd) candidateStarts.add(eEnd + gap);
        }

        const branch =
          input.branches.find((b) => b.id === s.defaultBranchId && b.isActive) ??
          defaultBranch;
        const pickupOverride = getStudentPickupOverride(s, date);
        const homeLoc = studentHomeToLocation(s);
        const pickupLoc = pickupOverride ?? homeLoc;
        const pickupType = pickupOverride ? 'custom' : 'home';

        const dropoffLoc =
          branch && Math.random() >= 0
            ? branchToLocation(branch)
            : homeLoc;
        const dropoffChoices = [
          {
            type: 'home' as const,
            loc: homeLoc,
            addr: formatAddress({
              street: s.homeStreet,
              postalCode: s.homePostalCode,
              city: s.homeCity,
            }),
          },
          ...(branch
            ? [
                {
                  type: 'branch' as const,
                  loc: branchToLocation(branch),
                  addr: formatAddress({
                    street: branch.street,
                    postalCode: branch.postalCode,
                    city: branch.city,
                  }),
                },
              ]
            : []),
        ];

        for (const startMin of candidateStarts) {
          const endMin = startMin + duration;
          if (endMin > dayEnd) continue;

          const avail = isStudentAvailableForWindow(s, date, startMin, endMin);
          if (!avail.available) continue;

          if (
            !slotFreeWithVehicleBuffers(
              startMin,
              endMin,
              reqVehicle.transmission,
              reqVehicle.vehicleId,
              input.workRules,
              dayLessons,
            )
          ) {
            continue;
          }

          const prevRide = [...dayLessons]
            .filter((l) => timeToMinutes(l.endTime) <= startMin)
            .sort((a, b) => timeToMinutes(b.endTime) - timeToMinutes(a.endTime))[0];

          const prevEndLoc = prevRide
            ? rideToEndLocation(prevRide, input.students, input.branches)
            : defaultStartLoc;
          const deadheadEst = estimateLocationTravel(prevEndLoc, pickupLoc, input.roadMatrix);

          const isSwitch =
            prevRide &&
            (prevRide.transmission !== reqVehicle.transmission ||
              (prevRide.vehicleId &&
                reqVehicle.vehicleId &&
                prevRide.vehicleId !== reqVehicle.vehicleId));

          const chosenDropoff = dropoffChoices[0];
          const gapAfterPrev = prevRide ? startMin - timeToMinutes(prevRide.endTime) : 0;

          let score = deadheadEst.minutes * 4 + deadheadEst.km;
          if (isSwitch) score += 28;
          if (prevRide && gapAfterPrev <= input.workRules.bufferMinutes + 10) score -= 6;
          if (dropoffChoices.length > 1) {
            // Slight bonus for dropping at branch if pickup was home and another ride may follow
            void dropoffLoc;
          }

          const ride: PlannedRideDto = {
            id: randomUUID(),
            instructorId: input.instructorId,
            studentId: s.id,
            branchId: branch?.id ?? null,
            vehicleId: reqVehicle.vehicleId,
            transmission: reqVehicle.transmission,
            vehicleCode: reqVehicle.vehicleCode,
            vehicleLabel: reqVehicle.vehicleLabel,
            date,
            startTime: minutesToTime(startMin),
            endTime: minutesToTime(endMin),
            durationMin: duration,
            pickupType,
            pickupLabel: pickupLoc.label,
            pickupAddress: pickupLoc.addressText,
            pickupLat: pickupLoc.lat ?? null,
            pickupLng: pickupLoc.lng ?? null,
            dropoffType: chosenDropoff.type,
            dropoffLabel: chosenDropoff.loc.label,
            dropoffAddress: chosenDropoff.addr,
            dropoffLat: chosenDropoff.loc.lat ?? null,
            dropoffLng: chosenDropoff.loc.lng ?? null,
            estimatedDeadheadMin: deadheadEst.minutes,
            estimatedDeadheadKm: deadheadEst.km,
            status: 'draft',
            aiNote: `${reqVehicle.vehicleCode} (${
              reqVehicle.transmission === 'manual' ? 'Schalter' : 'Automatik'
            }) · Anfahrt ca. ${deadheadEst.minutes} Min.${isSwitch ? ' · inkl. Fahrzeugwechsel' : ''}`,
            source: 'ai',
          };

          if (!bestCandidate || score < bestCandidate.score) {
            bestCandidate = { score, student: s, ride };
          }
        }
      }

      if (!bestCandidate) break;

      proposed.push(bestCandidate.ride);
      dayLessons.push(bestCandidate.ride);
      const curRem = remainingByStudentWeek.get(`${bestCandidate.student.id}_${wk}`) ?? 0;
      remainingByStudentWeek.set(`${bestCandidate.student.id}_${wk}`, Math.max(0, curRem - 1));
      scheduledOffset.set(
        bestCandidate.student.id,
        (scheduledOffset.get(bestCandidate.student.id) ?? 0) + 1,
      );
    }
  }

  proposed.sort((a, b) => `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`));

  const unscheduled: AiUnscheduledItem[] = [];
  for (const s of eligibleStudents) {
    let stillMissing = 0;
    let totalRequested = 0;
    for (const wk of weekBuckets) {
      const rem = remainingByStudentWeek.get(`${s.id}_${wk}`) ?? 0;
      stillMissing += rem;
      totalRequested += s.desiredLessonsPerWeek;
    }
    if (stillMissing > 0) {
      const scheduled = Math.max(0, totalRequested - stillMissing);
      unscheduled.push({
        studentId: s.id,
        studentName: s.fullName,
        requestedLessons: totalRequested,
        scheduledLessons: scheduled,
        reason:
          'Nicht alle gewünschten Fahrten passten konfliktfrei in Zeitfenster, Fahrzeugblöcke und Arbeitszeitkorridor.',
      });
    }
  }

  const validationIssues = validateSchedulePlan(proposed, input.lockedLessons, {
    branches: input.branches,
    vehicles: input.vehicles,
    students: input.students,
    workRules: input.workRules,
    blockedPeriods: input.blockedPeriods,
    rangeStart: input.rangeStart,
    rangeEnd: input.rangeEnd,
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
    routingSource: input.routingSource ?? 'heuristic',
    routingWarning: input.routingWarning,
  };
}
