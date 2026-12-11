import type {
  AvailabilitySlotDto,
  BranchDto,
  FahrlgComplianceConfig,
  GapFillerAnchorLocation,
  GapFillerCandidateDto,
  GapFillerRequestDto,
  GapFillerSearchResponseDto,
  InstructorProfileDto,
  PlannedRideDto,
  ResolvedVehicleInfo,
  RideCategory,
  RideTransmissionType,
  ScheduleTimeBlockDto,
  SchoolHolidayPeriodDto,
  SpecialLocationDto,
  StudentDto,
  TrafficProfileDto,
  TransmissionType,
  VehicleAvailabilityRuleDto,
  VehicleBlockedPeriodDto,
  VehicleDto,
  VehicleType,
  WorkRulesDto,
} from '../types.js';
import {
  calculateDarknessWindow,
  type DarknessCalculationOptions,
} from './darkness.js';
import {
  addDays,
  berlinLocalToUtcDate,
  formatWeekdayDateDe,
  getWeekdayNumber,
  rangesOverlap,
  timeToMinutes,
  todayBerlinIso,
} from './dateUtils.js';
import {
  estimateLocationTravelWithTraffic,
  formatAddress,
  LocationDescriptor,
  resolveVehicleDayAnchorLocation,
  type RoadMatrix,
  studentHomeToLocation,
} from './distance.js';
import {
  endpointToLocationDescriptor,
  resolveAvailabilityLocationEndpoints,
} from './studentLocations.js';
import {
  findActiveIntensivePeriodForDate,
  getEffectivePositiveSlotsForDate,
  getEffectiveWeeklyTargetForDates,
} from './intensivePeriods.js';
import { getDefaultLessonTopicForCategory } from './lessonTopics.js';
import {
  DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
  evaluateInstructorDayFahrlg,
} from './fahrlgCompliance.js';
import {
  computeEffectiveBlockWindow,
  doesScheduleTimeBlockApplyToInstructor,
} from './scheduleTimeBlocks.js';
import { getRequiredSpecialUnits, isRideActiveStatus, isStudentTrainingActive } from './trainingRules.js';
import { checkVehicleSlotAvailability } from './vehicleAvailability.js';
import {
  getRideUnitsCount,
  isBeTrailerMandatoryCategory,
  isEscortPkwVehicleType,
  isMotorcycleLicenseClass,
  isPkwVehicleType,
  matchesPairedVehicleCategory,
  resolveRequiredVehicle,
} from './vehicles.js';

export function normalizeWhatsappPhone(phone: string | null | undefined): string | null {
  const raw = (phone ?? '').trim();
  if (!raw) return null;

  let digits: string;
  if (raw.startsWith('00')) {
    digits = raw.slice(2).replace(/\D/g, '');
  } else if (raw.startsWith('+')) {
    digits = raw.slice(1).replace(/\D/g, '');
  } else {
    digits = raw.replace(/\D/g, '');
    if (digits.startsWith('0')) {
      digits = `49${digits.slice(1)}`;
    }
  }

  if (digits.length < 8 || digits.length > 15) {
    return null;
  }
  return digits;
}

export function buildShortNoticeMessengerText(params: {
  studentName: string;
  date: string;
  startTime: string;
  endTime: string;
  pickupType: 'home' | 'custom';
  pickupAddress?: string | null;
  todayIso?: string;
}): string {
  const firstName = params.studentName.trim().split(/\s+/)[0] || params.studentName.trim();
  const today = params.todayIso ?? todayBerlinIso();
  const tomorrow = addDays(today, 1);

  const datePhrase =
    params.date === today
      ? 'heute'
      : params.date === tomorrow
        ? 'morgen'
        : `am ${formatWeekdayDateDe(params.date)}`;

  const cleanPickup = params.pickupAddress?.trim() || '';
  const pickupPhrase =
    params.pickupType === 'home'
      ? 'Abholung wie gewohnt'
      : cleanPickup
        ? `Abholung/Treffpunkt: ${cleanPickup}`
        : 'Abholung wie vereinbart';

  return `Hallo ${firstName}, ${datePhrase} ist kurzfristig ein Termin von ${params.startTime} bis ${params.endTime} Uhr frei geworden (${pickupPhrase}). Hast du spontan Zeit? Gib mir kurz Bescheid!`;
}

export interface StudentVehicleMatchResult {
  compatible: boolean;
  requiresVehicleSwitch: boolean;
  vehicleId: string | null;
  secondaryVehicleId: string | null;
  vehicleCode: string;
  vehicleLabel: string;
  vehicleType: VehicleType | null;
  secondaryVehicleCode: string | null;
  secondaryVehicleType: VehicleType | null;
  transmission: RideTransmissionType;
  reason: string;
}

function expectedTransmissionForStudent(
  student: StudentDto,
  rules: WorkRulesDto,
): TransmissionType | null {
  if (student.transmissionOverride) {
    return student.transmissionOverride;
  }
  if (student.licenseClass === 'B' || isMotorcycleLicenseClass(student.licenseClass)) {
    return 'manual';
  }
  if (student.licenseClass === 'B78') {
    return 'automatic';
  }
  if (student.licenseClass === 'B197') {
    const baseRegular = student.completedRegularUnits ?? student.completedLessonsCount ?? 0;
    const nextUnit = Math.max(1, baseRegular + 1);
    const manualFrom = Math.max(1, student.b197SwitchAtLesson ?? rules.b197ManualFromLesson ?? 5);
    const manualCount = rules.b197ManualLessonCount;
    if (nextUnit < manualFrom) {
      return 'automatic';
    }
    if (manualCount !== null && nextUnit >= manualFrom + manualCount) {
      return 'automatic';
    }
    return 'manual';
  }
  return null;
}

function vehicleMatchesStudentHardRules(params: {
  student: StudentDto;
  vehicles: VehicleDto[];
  primaryVehicle: VehicleDto;
  secondaryVehicle: VehicleDto | null;
  rules: WorkRulesDto;
  busyVehicleIds: Set<string>;
  category?: RideCategory;
}): { ok: true; reason: string; transmission: RideTransmissionType } | { ok: false; reason: string } {
  const { student, vehicles, primaryVehicle, secondaryVehicle, rules, busyVehicleIds, category } =
    params;

  if (!primaryVehicle.isActive) {
    return { ok: false, reason: 'Fahrzeug ist deaktiviert.' };
  }
  if (busyVehicleIds.has(primaryVehicle.id)) {
    return { ok: false, reason: 'Primärfahrzeug im Zeitraum bereits belegt.' };
  }
  if (secondaryVehicle && (!secondaryVehicle.isActive || busyVehicleIds.has(secondaryVehicle.id))) {
    return { ok: false, reason: 'Zweitfahrzeug/Anhänger im Zeitraum bereits belegt.' };
  }

  if (student.vehicleOverrideId && primaryVehicle.id !== student.vehicleOverrideId) {
    return { ok: false, reason: 'Schüler hat fest zugewiesenes Fahrzeug.' };
  }
  if (
    student.secondaryVehicleOverrideId &&
    secondaryVehicle?.id !== student.secondaryVehicleOverrideId
  ) {
    return { ok: false, reason: 'Schüler hat fest zugewiesenes Zweitfahrzeug.' };
  }

  if (isMotorcycleLicenseClass(student.licenseClass)) {
    if (primaryVehicle.vehicleType !== 'motorcycle') {
      return { ok: false, reason: `Klasse ${student.licenseClass} erfordert Motorrad/Zweirad.` };
    }
    if (!primaryVehicle.compatibleClasses.includes(student.licenseClass)) {
      return {
        ok: false,
        reason: `Fahrzeug ${primaryVehicle.code} ist nicht für Klasse ${student.licenseClass} freigegeben.`,
      };
    }
    const hasEscortPkwInFleet = vehicles.some(
      (v) => v.isActive && isEscortPkwVehicleType(v.vehicleType),
    );
    if (
      hasEscortPkwInFleet &&
      (!secondaryVehicle || !isEscortPkwVehicleType(secondaryVehicle.vehicleType))
    ) {
      return {
        ok: false,
        reason:
          'Motorrad-Schulung erfordert ein freies Begleitfahrzeug (PKW, Schalter oder Automatik).',
      };
    }
  } else if (student.licenseClass === 'BE') {
    if (!isPkwVehicleType(primaryVehicle.vehicleType)) {
      return { ok: false, reason: 'Klasse BE erfordert einen PKW als Zugfahrzeug.' };
    }
    const hasBeTaggedPkw = vehicles.some(
      (v) => v.isActive && isPkwVehicleType(v.vehicleType) && v.compatibleClasses.includes('BE'),
    );
    if (hasBeTaggedPkw && !primaryVehicle.compatibleClasses.includes('BE')) {
      return {
        ok: false,
        reason: `Zugfahrzeug ${primaryVehicle.code} ist nicht für BE freigegeben.`,
      };
    }
    if (student.transmissionOverride && primaryVehicle.transmission !== student.transmissionOverride) {
      return {
        ok: false,
        reason: `Schüler benötigt vorgegebenes Getriebe (${
          student.transmissionOverride === 'automatic' ? 'Automatik' : 'Schalter'
        }).`,
      };
    }
    if (secondaryVehicle && secondaryVehicle.vehicleType !== 'trailer') {
      return { ok: false, reason: 'Zweitfahrzeug bei BE muss ein Anhänger sein.' };
    }
    if (category && isBeTrailerMandatoryCategory(category) && !secondaryVehicle) {
      return { ok: false, reason: 'BE-Sonderfahrt erfordert einen verfügbaren Anhänger.' };
    }
  } else {
    if (!isPkwVehicleType(primaryVehicle.vehicleType)) {
      return { ok: false, reason: `Klasse ${student.licenseClass} erfordert einen PKW.` };
    }
    if (!primaryVehicle.compatibleClasses.includes(student.licenseClass)) {
      return {
        ok: false,
        reason: `Fahrzeug ${primaryVehicle.code} passt nicht zu Klasse ${student.licenseClass}.`,
      };
    }

    const expectedTx = expectedTransmissionForStudent(student, rules);
    if (expectedTx && expectedTx !== 'none' && primaryVehicle.transmission !== expectedTx) {
      if (student.licenseClass === 'B197') {
        const baseRegular = student.completedRegularUnits ?? student.completedLessonsCount ?? 0;
        const nextUnit = Math.max(1, baseRegular + 1);
        const manualFrom = Math.max(
          1,
          student.b197SwitchAtLesson ?? rules.b197ManualFromLesson ?? 5,
        );
        return {
          ok: false,
          reason:
            expectedTx === 'automatic'
              ? `B197 Einheit ${nextUnit}: benötigt Automatik (Schaltphase ab ${manualFrom}).`
              : `B197 Einheit ${nextUnit}: benötigt Schaltgetriebe (Schaltphase ab ${manualFrom}).`,
        };
      }
      return {
        ok: false,
        reason: `Klasse ${student.licenseClass} benötigt Getriebe ${expectedTx}.`,
      };
    }
  }

  if (primaryVehicle.requiresPairedVehicle) {
    if (!secondaryVehicle) {
      return {
        ok: false,
        reason: `Fahrzeug ${primaryVehicle.code} erfordert ein gekoppeltes Begleit-/Partnerfahrzeug.`,
      };
    }
    if (
      primaryVehicle.pairedVehicleId &&
      secondaryVehicle.id !== primaryVehicle.pairedVehicleId
    ) {
      return {
        ok: false,
        reason: `${primaryVehicle.code} ist fest an ein anderes Partnerfahrzeug gekoppelt.`,
      };
    }
    if (
      !primaryVehicle.pairedVehicleId &&
      primaryVehicle.pairedVehicleCategory &&
      !matchesPairedVehicleCategory(
        secondaryVehicle,
        primaryVehicle.pairedVehicleCategory,
        primaryVehicle,
      )
    ) {
      return {
        ok: false,
        reason: `${secondaryVehicle.code} passt nicht zur Partnerfahrzeug-Kategorie von ${primaryVehicle.code}.`,
      };
    }
  }

  const secTx = secondaryVehicle?.transmission;
  const combinedTx: RideTransmissionType =
    !secTx || secTx === 'none' || secTx === primaryVehicle.transmission
      ? primaryVehicle.transmission
      : primaryVehicle.transmission === 'none'
        ? secTx
        : 'mixed';

  const reasonLabel =
    student.licenseClass === 'B197'
      ? `B197 passend (${primaryVehicle.code}, ${
          primaryVehicle.transmission === 'automatic' ? 'Automatik' : 'Schalter'
        })`
      : student.licenseClass === 'BE' && !secondaryVehicle
        ? `${primaryVehicle.code} (Übungsstunde ohne Anhänger)`
        : `${primaryVehicle.code}${secondaryVehicle ? ` + ${secondaryVehicle.code}` : ''}`;

  return { ok: true, reason: reasonLabel, transmission: combinedTx };
}

export function checkStudentVehicleCompatibility(params: {
  student: StudentDto;
  vehicles: VehicleDto[];
  workRules: WorkRulesDto;
  instructorId: string;
  slotVehicle: VehicleDto | null;
  slotSecondaryVehicle: VehicleDto | null;
  busyVehicleIds: Set<string>;
  allowVehicleSwitch: boolean;
  category?: RideCategory;
}): StudentVehicleMatchResult {
  const {
    student,
    vehicles,
    workRules,
    instructorId,
    slotVehicle,
    slotSecondaryVehicle,
    busyVehicleIds,
    allowVehicleSwitch,
    category,
  } = params;

  if (slotVehicle) {
    const direct = vehicleMatchesStudentHardRules({
      student,
      vehicles,
      primaryVehicle: slotVehicle,
      secondaryVehicle: slotSecondaryVehicle,
      rules: workRules,
      busyVehicleIds,
      category,
    });
    if (direct.ok) {
      return {
        compatible: true,
        requiresVehicleSwitch: false,
        vehicleId: slotVehicle.id,
        secondaryVehicleId: slotSecondaryVehicle?.id ?? null,
        vehicleCode: slotVehicle.code,
        vehicleLabel: slotVehicle.label,
        vehicleType: slotVehicle.vehicleType ?? null,
        secondaryVehicleCode: slotSecondaryVehicle?.code ?? null,
        secondaryVehicleType: slotSecondaryVehicle?.vehicleType ?? null,
        transmission: direct.transmission,
        reason: direct.reason,
      };
    }

    if (!allowVehicleSwitch) {
      return {
        compatible: false,
        requiresVehicleSwitch: false,
        vehicleId: null,
        secondaryVehicleId: null,
        vehicleCode: slotVehicle.code,
        vehicleLabel: slotVehicle.label,
        vehicleType: slotVehicle.vehicleType ?? null,
        secondaryVehicleCode: null,
        secondaryVehicleType: null,
        transmission: 'none',
        reason: direct.reason,
      };
    }
  }

  const preferredEscortVehicleId =
    isMotorcycleLicenseClass(student.licenseClass) &&
    slotVehicle &&
    isEscortPkwVehicleType(slotVehicle.vehicleType) &&
    !busyVehicleIds.has(slotVehicle.id)
      ? slotVehicle.id
      : null;

  const resolved: ResolvedVehicleInfo = resolveRequiredVehicle({
    student: {
      licenseClass: student.licenseClass,
      completedLessonsCount: student.completedLessonsCount,
      completedRegularUnits: student.completedRegularUnits,
      b197SwitchAtLesson: student.b197SwitchAtLesson,
      vehicleOverrideId: student.vehicleOverrideId,
      secondaryVehicleOverrideId: student.secondaryVehicleOverrideId,
      transmissionOverride: student.transmissionOverride,
    },
    vehicles,
    rules: workRules,
    targetInstructorId: instructorId,
    busyVehicleIds,
    category: category ?? (student.licenseClass === 'BE' ? 'regular' : undefined),
    preferredEscortVehicleId,
  });

  const poolPrimary = resolved.vehicleId
    ? vehicles.find((v) => v.id === resolved.vehicleId) ?? null
    : null;
  const poolSecondary = resolved.secondaryVehicleId
    ? vehicles.find((v) => v.id === resolved.secondaryVehicleId) ?? null
    : null;

  if (!poolPrimary) {
    return {
      compatible: false,
      requiresVehicleSwitch: Boolean(slotVehicle),
      vehicleId: null,
      secondaryVehicleId: null,
      vehicleCode: '',
      vehicleLabel: '',
      vehicleType: null,
      secondaryVehicleCode: null,
      secondaryVehicleType: null,
      transmission: 'none',
      reason: 'Kein passendes freies Fahrzeug im Fuhrpark verfügbar.',
    };
  }

  const poolMatch = vehicleMatchesStudentHardRules({
    student,
    vehicles,
    primaryVehicle: poolPrimary,
    secondaryVehicle: poolSecondary,
    rules: workRules,
    busyVehicleIds,
    category,
  });

  if (!poolMatch.ok) {
    return {
      compatible: false,
      requiresVehicleSwitch: Boolean(slotVehicle && poolPrimary.id !== slotVehicle.id),
      vehicleId: null,
      secondaryVehicleId: null,
      vehicleCode: poolPrimary.code,
      vehicleLabel: poolPrimary.label,
      vehicleType: poolPrimary.vehicleType ?? null,
      secondaryVehicleCode: null,
      secondaryVehicleType: null,
      transmission: 'none',
      reason: poolMatch.reason,
    };
  }

  const switched = Boolean(
    slotVehicle &&
      (poolPrimary.id !== slotVehicle.id ||
        (poolSecondary?.id ?? null) !== (slotSecondaryVehicle?.id ?? null)),
  );

  return {
    compatible: true,
    requiresVehicleSwitch: switched,
    vehicleId: poolPrimary.id,
    secondaryVehicleId: poolSecondary?.id ?? null,
    vehicleCode: poolPrimary.code,
    vehicleLabel: poolPrimary.label,
    vehicleType: poolPrimary.vehicleType ?? null,
    secondaryVehicleCode: poolSecondary?.code ?? null,
    secondaryVehicleType: poolSecondary?.vehicleType ?? null,
    transmission: poolMatch.transmission,
    reason: switched
      ? `Fahrzeugwechsel möglich: ${poolMatch.reason}`
      : poolMatch.reason,
  };
}

interface TimeRange {
  start: number;
  end: number;
  slot?: AvailabilitySlotDto;
}

function mergePositiveDaySlots(slots: AvailabilitySlotDto[]): TimeRange[] {
  const sorted = slots
    .map((slot) => ({
      start: timeToMinutes(slot.startTime),
      end: timeToMinutes(slot.endTime),
      slot,
    }))
    .filter((iv) => iv.end > iv.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: TimeRange[] = [];
  for (const iv of sorted) {
    const last = merged[merged.length - 1];
    if (last && iv.start <= last.end) {
      last.end = Math.max(last.end, iv.end);
      if (!last.slot?.pickupOverrideAddress && iv.slot?.pickupOverrideAddress) {
        last.slot = iv.slot;
      }
    } else {
      merged.push({ ...iv });
    }
  }
  return merged;
}

export function findMatchingAvailability(
  student: Pick<StudentDto, 'availabilities' | 'intensivePeriods'>,
  dateIso: string,
  startMin: number,
  endMin: number,
):
  | { status: 'exact_slot'; matchingSlot: AvailabilitySlotDto }
  | { status: 'excluded' }
  | { status: 'missing' } {
  const wkNum = getWeekdayNumber(dateIso);
  const forDay = (student.availabilities ?? []).filter(
    (a) => a.specificDate === dateIso || (a.specificDate === null && a.dayOfWeek === wkNum),
  );

  for (const ex of forDay.filter((a) => a.isExclusion)) {
    const exStart = timeToMinutes(ex.startTime);
    const exEnd = timeToMinutes(ex.endTime);
    if (rangesOverlap(startMin, endMin, exStart, exEnd)) {
      return { status: 'excluded' };
    }
  }

  const { slots: positive } = getEffectivePositiveSlotsForDate(student, dateIso);
  const exactSingle = positive.find((a) => {
    const avStart = timeToMinutes(a.startTime);
    const avEnd = timeToMinutes(a.endTime);
    return avStart <= startMin && avEnd >= endMin;
  });
  if (exactSingle) {
    return { status: 'exact_slot', matchingSlot: exactSingle };
  }

  const merged = mergePositiveDaySlots(positive);
  const covered = merged.find((iv) => iv.start <= startMin && iv.end >= endMin);
  if (covered?.slot) {
    return { status: 'exact_slot', matchingSlot: covered.slot };
  }

  return { status: 'missing' };
}

function toAnchorLocation(loc: LocationDescriptor): GapFillerAnchorLocation {
  return {
    label: loc.label,
    addressText: loc.addressText,
    ...(loc.postalCode ? { postalCode: loc.postalCode } : {}),
    ...(loc.city ? { city: loc.city } : {}),
    ...(loc.street ? { street: loc.street } : {}),
    lat: loc.lat ?? null,
    lng: loc.lng ?? null,
  };
}

function toLocationDescriptor(anchor: GapFillerAnchorLocation): LocationDescriptor {
  return {
    label: anchor.label,
    addressText: anchor.addressText,
    postalCode: anchor.postalCode,
    city: anchor.city,
    street: anchor.street,
    lat: anchor.lat,
    lng: anchor.lng,
  };
}

export interface ComputeGapFillersInput {
  request: GapFillerRequestDto;
  instructorId: string;
  instructorProfile?: InstructorProfileDto | null;
  students: StudentDto[];
  schoolLessons: PlannedRideDto[];
  vehicles: VehicleDto[];
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  workRules: WorkRulesDto;
  favoriteStudentIds: string[];
  cancelledRide?: PlannedRideDto | null;
  vehicleBlockedPeriods?: VehicleBlockedPeriodDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  fahrlgConfig?: FahrlgComplianceConfig | null;
  darknessOptions?: DarknessCalculationOptions;
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
  roadMatrix?: RoadMatrix;
  todayIso?: string;
}

export function computeGapFillerCandidates(
  input: ComputeGapFillersInput,
): GapFillerSearchResponseDto {
  const tStart = performance.now();
  const {
    request,
    instructorId,
    instructorProfile,
    students,
    schoolLessons,
    vehicles,
    branches,
    specialLocations = [],
    workRules,
    favoriteStudentIds,
    cancelledRide,
    vehicleBlockedPeriods = [],
    vehicleAvailabilityRules = [],
    scheduleTimeBlocks = [],
  } = input;

  const date = request.date;
  const startTime = request.startTime.slice(0, 5);
  const endTime = request.endTime.slice(0, 5);
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  const durationMin = Math.max(15, endMin - startMin);
  const allowVehicleSwitch = Boolean(request.allowVehicleSwitch);
  const maxDetourMinutes = Math.max(0, Math.min(90, Math.round(request.maxDetourMinutes ?? 15)));
  const includeWithoutAvailability = Boolean(request.includeWithoutAvailability);
  const includeOptedOut = Boolean(request.includeOptedOut);
  const excludedStudentId = request.excludedStudentId ?? cancelledRide?.studentId ?? null;
  const cancelledStudent = excludedStudentId
    ? students.find((s) => s.id === excludedStudentId) ?? null
    : null;

  const activeRidesOnDate = schoolLessons.filter(
    (l) => l.date === date && isRideActiveStatus(l.status) && l.id !== cancelledRide?.id,
  );

  const instructorDayRides = activeRidesOnDate
    .filter((l) => l.instructorId === instructorId)
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const slotAlreadyOccupied = instructorDayRides.some((r) =>
    rangesOverlap(startMin, endMin, timeToMinutes(r.startTime), timeToMinutes(r.endTime)),
  );

  let prevRide: PlannedRideDto | null = null;
  let nextRide: PlannedRideDto | null = null;
  for (const r of instructorDayRides) {
    const rEnd = timeToMinutes(r.endTime);
    const rStart = timeToMinutes(r.startTime);
    if (rEnd <= startMin) {
      prevRide = r;
    } else if (rStart >= endMin && !nextRide) {
      nextRide = r;
    }
  }

  const requestedVehicleId =
    request.vehicleId !== undefined
      ? request.vehicleId
      : (cancelledRide?.vehicleId ??
        prevRide?.vehicleId ??
        nextRide?.vehicleId ??
        vehicles.find((v) => v.isActive && v.defaultInstructorId === instructorId)?.id ??
        vehicles.find((v) => v.isActive)?.id ??
        null);
  const requestedSecondaryVehicleId =
    request.secondaryVehicleId !== undefined
      ? request.secondaryVehicleId
      : (cancelledRide?.secondaryVehicleId ?? null);

  const slotVehicle = requestedVehicleId
    ? vehicles.find((v) => v.id === requestedVehicleId) ?? null
    : null;
  const slotSecondaryVehicle = requestedSecondaryVehicleId
    ? vehicles.find((v) => v.id === requestedSecondaryVehicleId) ?? null
    : null;

  const anchorBefore: GapFillerAnchorLocation = request.anchorBefore
    ? request.anchorBefore
    : prevRide
      ? {
          label: prevRide.dropoffLabel || prevRide.dropoffAddress || 'Vorheriger Termin',
          addressText: prevRide.dropoffAddress,
          lat: prevRide.dropoffLat,
          lng: prevRide.dropoffLng,
        }
      : toAnchorLocation(
          resolveVehicleDayAnchorLocation({
            vehicle: slotVehicle,
            secondaryVehicle: slotSecondaryVehicle,
            branches,
            instructorProfile,
            role: 'start',
          }).location,
        );

  const anchorAfter: GapFillerAnchorLocation = request.anchorAfter
    ? request.anchorAfter
    : nextRide
      ? {
          label: nextRide.pickupLabel || nextRide.pickupAddress || 'Nächster Termin',
          addressText: nextRide.pickupAddress,
          lat: nextRide.pickupLat,
          lng: nextRide.pickupLng,
        }
      : toAnchorLocation(
          resolveVehicleDayAnchorLocation({
            vehicle: slotVehicle,
            secondaryVehicle: slotSecondaryVehicle,
            branches,
            instructorProfile,
            role: 'end',
          }).location,
        );

  const anchorBeforeDesc = toLocationDescriptor(anchorBefore);
  const anchorAfterDesc = toLocationDescriptor(anchorAfter);

  const availableMinutesBefore = prevRide ? startMin - timeToMinutes(prevRide.endTime) : null;
  const availableMinutesAfter = nextRide ? timeToMinutes(nextRide.startTime) - endMin : null;

  const busyVehicleIds = new Set<string>();
  for (const r of activeRidesOnDate) {
    const rStart = timeToMinutes(r.startTime);
    const rEnd = timeToMinutes(r.endTime);
    if (!rangesOverlap(startMin, endMin, rStart, rEnd)) continue;
    if (r.vehicleId) busyVehicleIds.add(r.vehicleId);
    if (r.secondaryVehicleId) busyVehicleIds.add(r.secondaryVehicleId);
  }
  const slotStartUtc = berlinLocalToUtcDate(date, startTime);
  const slotEndUtc = berlinLocalToUtcDate(date, endTime);
  if (slotStartUtc && slotEndUtc && vehicleBlockedPeriods.length > 0) {
    const slotStartMs = slotStartUtc.getTime();
    const slotEndMs = slotEndUtc.getTime();
    for (const blk of vehicleBlockedPeriods) {
      const bStart = new Date(blk.startAt).getTime();
      const bEnd = new Date(blk.endAt).getTime();
      if (slotStartMs < bEnd && bStart < slotEndMs) {
        busyVehicleIds.add(blk.vehicleId);
      }
    }
  }
  if (
    vehicleAvailabilityRules.length > 0 ||
    vehicles.some((v) => v.availabilityMode === 'scheduled_windows')
  ) {
    for (const v of vehicles) {
      if (v.availabilityMode !== 'scheduled_windows') continue;
      const avail = checkVehicleSlotAvailability({
        vehicle: v,
        rules: vehicleAvailabilityRules,
        instructorId,
        dateIso: date,
        startTime: request.startTime,
        endTime: request.endTime,
      });
      if (!avail.available) {
        busyVehicleIds.add(v.id);
      }
    }
  }

  const refBranch =
    branches.find((b) => b.isDefaultStart && b.lat !== null && b.lng !== null) ??
    branches.find((b) => b.isActive && b.lat !== null && b.lng !== null) ??
    branches[0];
  const refLat = refBranch?.lat ?? 51.1657;
  const refLng = refBranch?.lng ?? 10.4515;
  const darkness = calculateDarknessWindow(
    date,
    refLat,
    refLng,
    input.darknessOptions ?? { mode: 'after_civil_dusk', offsetMinutes: 0 },
  );
  const darkOverlapMin = darkness.nightWindows.reduce((sum, w) => {
    const wStart = timeToMinutes(w.startTime);
    const wEnd = timeToMinutes(w.endTime);
    const overlapStart = Math.max(startMin, wStart);
    const overlapEnd = Math.min(endMin, wEnd);
    return sum + Math.max(0, overlapEnd - overlapStart);
  }, 0);
  const isDarknessSlot = darkOverlapMin >= 45;
  const darknessWindowLabel = isDarknessSlot
    ? `Dunkelfenster aktiv (ab ${darkness.eveningDarkFrom} / bis ${darkness.morningDarkUntil} Uhr)`
    : null;

  const wkNum = getWeekdayNumber(date);
  const weekStartIso = addDays(date, -(wkNum - 1));
  const weekEndIso = addDays(weekStartIso, 6);
  const favSet = new Set(favoriteStudentIds);

  const excludedCountByReason = {
    excludedStudent: 0,
    inactiveOrCompleted: 0,
    optedOut: 0,
    studentBusyConflict: 0,
    availabilityOrExclusion: 0,
    vehicleOrB197Incompatible: 0,
    bufferOrSlotOverflow: 0,
    detourTooFar: 0,
  };

  const candidates: GapFillerCandidateDto[] = [];
  const fartherCandidates: GapFillerCandidateDto[] = [];

  for (const stu of students) {
    if (excludedStudentId && stu.id === excludedStudentId) {
      excludedCountByReason.excludedStudent += 1;
      continue;
    }

    const reqSpecial = stu.requiredSpecialUnits ?? getRequiredSpecialUnits(stu.licenseClass);
    const openOverland = Math.max(0, reqSpecial.overland - (stu.completedOverlandUnits ?? 0));
    const openHighway = Math.max(0, reqSpecial.highway - (stu.completedHighwayUnits ?? 0));
    const openNight = Math.max(0, reqSpecial.night - (stu.completedNightUnits ?? 0));
    const openSpecialClass = Math.max(0, reqSpecial.specialClass - (stu.completedSpecialUnits ?? 0));
    const openSpecialTotal = openOverland + openHighway + openNight + openSpecialClass;
    const estReg = Math.max(0, stu.estimatedRemainingRegularUnits ?? 0);
    const hasCompletedAllExamNeed =
      stu.practicalExamStatus === 'passed' ||
      (stu.practicalExamStatus === 'scheduled' &&
        Boolean(stu.examCountdown) &&
        stu.examCountdown!.totalRemainingUnits === 0 &&
        openSpecialTotal === 0 &&
        estReg === 0);

    if (!isStudentTrainingActive(stu) || hasCompletedAllExamNeed) {
      excludedCountByReason.inactiveOrCompleted += 1;
      continue;
    }

    const isOpenForShortNotice =
      stu.openForShortNotice !== false && stu.allowSpontaneousSlotOffers !== false;
    if (!isOpenForShortNotice && !includeOptedOut) {
      excludedCountByReason.optedOut += 1;
      continue;
    }

    const hasBusyConflict = activeRidesOnDate.some(
      (r) =>
        r.studentId === stu.id &&
        rangesOverlap(startMin, endMin, timeToMinutes(r.startTime), timeToMinutes(r.endTime)),
    );
    if (hasBusyConflict) {
      excludedCountByReason.studentBusyConflict += 1;
      continue;
    }

    const avCheck = findMatchingAvailability(stu, date, startMin, endMin);
    if (avCheck.status === 'excluded') {
      excludedCountByReason.availabilityOrExclusion += 1;
      continue;
    }
    if (avCheck.status === 'missing' && !includeWithoutAvailability) {
      excludedCountByReason.availabilityOrExclusion += 1;
      continue;
    }

    const suggestedCategory: RideCategory =
      isDarknessSlot && openNight > 0 ? 'night' : 'regular';

    const vehMatch = checkStudentVehicleCompatibility({
      student: stu,
      vehicles,
      workRules,
      instructorId,
      slotVehicle,
      slotSecondaryVehicle,
      busyVehicleIds,
      allowVehicleSwitch,
      category: suggestedCategory,
    });
    if (!vehMatch.compatible) {
      excludedCountByReason.vehicleOrB197Incompatible += 1;
      continue;
    }

    const resolvedEndpoints =
      avCheck.status === 'exact_slot'
        ? resolveAvailabilityLocationEndpoints({
            slot: avCheck.matchingSlot,
            student: stu,
            branches,
            specialLocations,
          })
        : null;

    const pickupLoc: LocationDescriptor = resolvedEndpoints
      ? endpointToLocationDescriptor(resolvedEndpoints.pickup)
      : studentHomeToLocation(stu);
    const dropoffLoc: LocationDescriptor =
      resolvedEndpoints && !resolvedEndpoints.dropoff.isFlexible
        ? endpointToLocationDescriptor(resolvedEndpoints.dropoff)
        : pickupLoc;

    const pickupType: 'home' | 'custom' =
      resolvedEndpoints && resolvedEndpoints.pickup.kind !== 'home' ? 'custom' : 'home';
    const pickupAddress =
      pickupLoc.addressText ||
      formatAddress({
        street: stu.homeStreet,
        postalCode: stu.homePostalCode,
        city: stu.homeCity,
      });
    const pickupLabel =
      resolvedEndpoints && resolvedEndpoints.pickup.kind !== 'home'
        ? resolvedEndpoints.pickup.realLabel
        : `Wohnort ${stu.fullName}`;

    const beforeEst = estimateLocationTravelWithTraffic({
      from: anchorBeforeDesc,
      to: pickupLoc,
      roadMatrix: input.roadMatrix,
      trafficProfile: input.trafficProfile,
      holidayPeriods: input.schoolHolidays,
      departureDate: date,
      departureTime: prevRide ? prevRide.endTime : startTime,
      isVehicleSwitch: vehMatch.requiresVehicleSwitch,
    });
    const afterEst = estimateLocationTravelWithTraffic({
      from: dropoffLoc,
      to: anchorAfterDesc,
      roadMatrix: input.roadMatrix,
      trafficProfile: input.trafficProfile,
      holidayPeriods: input.schoolHolidays,
      departureDate: date,
      departureTime: endTime,
      isVehicleSwitch: vehMatch.requiresVehicleSwitch,
    });
    const detourBeforeMin = beforeEst.minutes;
    const detourAfterMin = afterEst.minutes;
    const totalDetourMin = detourBeforeMin + detourAfterMin;
    const detourMaxMin = Math.max(detourBeforeMin, detourAfterMin);
    const totalTrafficDelayMin = beforeEst.trafficDelayMin + afterEst.trafficDelayMin;

    const switchMinBuffer = vehMatch.requiresVehicleSwitch
      ? workRules.vehicleSwitchBufferMinutes
      : workRules.bufferMinutes;

    if (
      availableMinutesBefore !== null &&
      availableMinutesBefore < Math.max(workRules.bufferMinutes, detourBeforeMin, switchMinBuffer)
    ) {
      excludedCountByReason.bufferOrSlotOverflow += 1;
      continue;
    }
    if (
      availableMinutesAfter !== null &&
      availableMinutesAfter < Math.max(workRules.bufferMinutes, detourAfterMin, switchMinBuffer)
    ) {
      excludedCountByReason.bufferOrSlotOverflow += 1;
      continue;
    }

    const plannedUnitsThisWeek = schoolLessons
      .filter(
        (r) =>
          r.studentId === stu.id &&
          isRideActiveStatus(r.status) &&
          r.category !== 'practical_exam' &&
          r.id !== cancelledRide?.id &&
          r.date >= weekStartIso &&
          r.date <= weekEndIso,
      )
      .reduce(
        (sum, r) => sum + getRideUnitsCount(r, stu, workRules.defaultLessonDurationMin),
        0,
      );
    const activeIntensive = findActiveIntensivePeriodForDate(stu.intensivePeriods, date);
    const effectiveWeeklyTarget = getEffectiveWeeklyTargetForDates(stu, [date]);
    const weeklyDeficitUnits = Math.max(0, effectiveWeeklyTarget - plannedUnitsThisWeek);

    const cd = stu.examCountdown ?? null;
    const examBoost =
      cd && stu.practicalExamStatus === 'scheduled'
        ? cd.readinessStatus === 'critical_bottleneck'
          ? 120
          : cd.readinessStatus === 'tight'
            ? 75
            : cd.daysUntilExam !== null && cd.daysUntilExam <= 42
              ? 35
              : 15
        : 0;

    const isFavorite = favSet.has(stu.id) || Boolean(stu.isFavorite);
    const isPrimaryInstructor =
      (stu.primaryInstructorId ?? stu.instructorId) === instructorId;
    const favoriteOrOwnBoost = isFavorite ? 40 : isPrimaryInstructor ? 25 : 0;

    const proximityBoost = Math.max(0, 40 - Math.round(totalDetourMin * 1.5));
    const weeklyDeficitBoost = Math.min(30, weeklyDeficitUnits * 10);
    const nightDarknessBoost = isDarknessSlot && openNight > 0 ? 30 : 0;
    const intensiveMorningBoost = activeIntensive && startMin < 14 * 60 ? 12 : 0;
    const penalties =
      (avCheck.status === 'missing' ? 35 : 0) + (vehMatch.requiresVehicleSwitch ? 20 : 0);

    const score =
      examBoost +
      favoriteOrOwnBoost +
      proximityBoost +
      weeklyDeficitBoost +
      nightDarknessBoost +
      intensiveMorningBoost -
      penalties;

    const suggestedTopic = getDefaultLessonTopicForCategory(suggestedCategory, stu.licenseClass);

    const delaySuffix =
      totalTrafficDelayMin > 0
        ? ` (+${totalTrafficDelayMin} Min. Stau · ${beforeEst.appliedWindowLabel})`
        : '';
    const detourSummaryLabel = prevRide
      ? `Nur ${detourBeforeMin} Min. vom vorherigen Termin entfernt (An/Ab ${detourBeforeMin}/${detourAfterMin} Min.)${delaySuffix}`
      : `Anfahrt ${detourBeforeMin} Min. · Weiterfahrt ${detourAfterMin} Min.${delaySuffix}`;

    const matchReasons: string[] = [];
    if (activeIntensive) {
      matchReasons.push(`Intensiv / Ferien (${activeIntensive.title})`);
    }
    if (examBoost >= 120) matchReasons.push('Prüfungs-Engpass');
    else if (examBoost >= 75) matchReasons.push('Erhöhter Prüfungs-Takt');
    else if (examBoost > 0) matchReasons.push('Anstehende Prüfung');
    if (isFavorite) matchReasons.push('Favorit');
    else if (isPrimaryInstructor) matchReasons.push('Eigener Stammschüler');
    else matchReasons.push(`Vertretung (${stu.primaryInstructorName || 'Kollege'})`);
    if (nightDarknessBoost > 0) matchReasons.push('Nachtfahrt im Dunkelfenster');
    if (weeklyDeficitUnits > 0) matchReasons.push(`-${weeklyDeficitUnits} Std. Wochen-Soll`);
    if (avCheck.status === 'missing') matchReasons.push('Ohne Zeitfenster (Rücksprache)');

    const candidate: GapFillerCandidateDto = {
      studentId: stu.id,
      fullName: stu.fullName,
      shortCode: stu.shortCode,
      licenseClass: stu.licenseClass,
      email: stu.email,
      phone: stu.phone,
      whatsappPhone: normalizeWhatsappPhone(stu.phone),
      hasLogin: stu.hasLogin,
      accountStatus: stu.accountStatus ?? (stu.hasLogin ? 'active' : 'pending_activation'),
      openForShortNotice: isOpenForShortNotice,
      isFavorite,
      isPrimaryInstructor,
      primaryInstructorName: stu.primaryInstructorName ?? null,
      desiredLessonsPerWeek: stu.desiredLessonsPerWeek,
      plannedUnitsThisWeek,
      weeklyDeficitUnits,
      remainingUnitsSummary: {
        openSpecialTotal,
        openOverland,
        openHighway,
        openNight,
        openSpecialClass,
        estimatedRemainingRegular: estReg,
        hasRemainingNeed: openSpecialTotal > 0 || estReg > 0,
      },
      examCountdown:
        cd && stu.practicalExamStatus === 'scheduled'
          ? {
              daysUntilExam: cd.daysUntilExam,
              examDateIso: cd.examDateIso,
              readinessStatus: cd.readinessStatus,
              requiredUnitsPerWeek: cd.requiredUnitsPerWeek,
              totalRemainingUnits: cd.totalRemainingUnits,
            }
          : null,
      vehicleMatch: {
        vehicleId: vehMatch.vehicleId,
        secondaryVehicleId: vehMatch.secondaryVehicleId,
        vehicleCode: vehMatch.vehicleCode,
        vehicleLabel: vehMatch.vehicleLabel,
        vehicleType: vehMatch.vehicleType,
        secondaryVehicleCode: vehMatch.secondaryVehicleCode,
        secondaryVehicleType: vehMatch.secondaryVehicleType,
        transmission: vehMatch.transmission,
        requiresVehicleSwitch: vehMatch.requiresVehicleSwitch,
        reason: vehMatch.reason,
      },
      pickupType,
      pickupLabel,
      pickupAddress,
      pickupLat: pickupLoc.lat ?? null,
      pickupLng: pickupLoc.lng ?? null,
      availabilityMatch: avCheck.status === 'exact_slot' ? 'exact_slot' : 'no_slot_fallback',
      detourBeforeMin,
      detourAfterMin,
      baseDetourBeforeMin: beforeEst.baseMinutes,
      baseDetourAfterMin: afterEst.baseMinutes,
      trafficDelayBeforeMin: beforeEst.trafficDelayMin,
      trafficDelayAfterMin: afterEst.trafficDelayMin,
      trafficWindowLabel: beforeEst.appliedWindowLabel,
      trafficRegime: beforeEst.trafficRegime,
      totalDetourMin,
      detourMaxMin,
      detourSummaryLabel,
      suggestedCategory,
      suggestedTopic,
      messengerText: buildShortNoticeMessengerText({
        studentName: stu.fullName,
        date,
        startTime,
        endTime,
        pickupType,
        pickupAddress,
        todayIso: input.todayIso,
      }),
      score,
      scoreBreakdown: {
        examBoost,
        favoriteOrOwnBoost,
        proximityBoost,
        weeklyDeficitBoost,
        nightDarknessBoost,
        penalties,
      },
      matchReasons,
      isIntensiveActive: Boolean(activeIntensive),
      intensivePeriodTitle: activeIntensive?.title ?? null,
      intensiveUnitsPerWeek: activeIntensive ? activeIntensive.intensiveUnitsPerWeek : null,
    };

    if (detourBeforeMin <= maxDetourMinutes && detourAfterMin <= maxDetourMinutes) {
      candidates.push(candidate);
    } else {
      excludedCountByReason.detourTooFar += 1;
      fartherCandidates.push(candidate);
    }
  }

  const sortCandidates = (a: GapFillerCandidateDto, b: GapFillerCandidateDto): number => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.totalDetourMin !== b.totalDetourMin) return a.totalDetourMin - b.totalDetourMin;
    return a.fullName.localeCompare(b.fullName, 'de');
  };

  candidates.sort(sortCandidates);
  fartherCandidates.sort(sortCandidates);

  const fahrlgConfig = input.fahrlgConfig ?? DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
  const currentDayFahrlg = evaluateInstructorDayFahrlg({
    instructorId,
    date,
    rides: instructorDayRides,
    config: fahrlgConfig,
    trafficProfile: input.trafficProfile,
    schoolHolidays: input.schoolHolidays,
    roadMatrix: input.roadMatrix,
  });
  const projectedDayFahrlg = evaluateInstructorDayFahrlg({
    instructorId,
    date,
    rides: [
      ...instructorDayRides,
      {
        id: '__gap_filler_slot__',
        instructorId,
        date,
        startTime,
        endTime,
        durationMin,
        category: 'regular',
        status: 'confirmed',
      },
    ],
    config: fahrlgConfig,
    trafficProfile: input.trafficProfile,
    schoolHolidays: input.schoolHolidays,
    roadMatrix: input.roadMatrix,
  });

  const conflictingTimeBlock = scheduleTimeBlocks.find((tb) => {
    if (tb.blockDate !== date) return false;
    if (!doesScheduleTimeBlockApplyToInstructor(tb, instructorId)) return false;
    const win = computeEffectiveBlockWindow(tb);
    return rangesOverlap(startMin, endMin, win.effStartMin, win.effEndMin);
  });

  const computedInMs = Math.max(1, Math.round(performance.now() - tStart));

  return {
    slot: {
      cancelledRideId: cancelledRide?.id ?? null,
      cancelledStudentId: excludedStudentId,
      cancelledStudentName: cancelledStudent?.fullName ?? null,
      instructorId,
      date,
      startTime,
      endTime,
      durationMin,
      vehicleId: slotVehicle?.id ?? null,
      secondaryVehicleId: slotSecondaryVehicle?.id ?? null,
      vehicleCode: slotVehicle?.code ?? null,
      vehicleLabel: slotVehicle?.label ?? null,
      transmission: slotVehicle?.transmission ?? null,
      allowVehicleSwitch,
      maxDetourMinutes,
      includeWithoutAvailability,
      isDarknessSlot,
      darknessWindowLabel,
      slotAlreadyOccupied,
      anchorBefore,
      anchorAfter,
      availableMinutesBefore,
      availableMinutesAfter,
      prevLessonEndTime: prevRide ? prevRide.endTime.slice(0, 5) : null,
      nextLessonStartTime: nextRide ? nextRide.startTime.slice(0, 5) : null,
    },
    candidates,
    fartherCandidates,
    excludedCountByReason,
    fahrlgStatus: {
      currentPracticalMinutes: currentDayFahrlg.practicalMinutes,
      projectedPracticalMinutes: projectedDayFahrlg.practicalMinutes,
      maxDailyPracticalMinutes: projectedDayFahrlg.maxDailyPracticalMinutes,
      remainingMinutesBeforeSlot: currentDayFahrlg.remainingMinutes,
      exceedsDailyLimit: projectedDayFahrlg.limitExceeded,
      exceededByMinutes: projectedDayFahrlg.exceededByMinutes,
      breakViolationAfterSlot: projectedDayFahrlg.breakViolation,
      breakWarning:
        projectedDayFahrlg.warnings.find((w) => w.startsWith('ArbZG-Pausenhinweis')) ?? null,
      enforcementMode: fahrlgConfig.fahrlgEnforcementMode,
      label: projectedDayFahrlg.limitExceeded
        ? `Tageslimit erreicht (${projectedDayFahrlg.practicalMinutes}/${projectedDayFahrlg.maxDailyPracticalMinutes} Min.)`
        : `${projectedDayFahrlg.practicalMinutes}/${projectedDayFahrlg.maxDailyPracticalMinutes} Min.`,
    },
    timeBlockConflict: conflictingTimeBlock
      ? {
          blockId: conflictingTimeBlock.id,
          title: conflictingTimeBlock.title,
          blockCategory: conflictingTimeBlock.blockCategory,
          startTime: conflictingTimeBlock.startTime,
          endTime: conflictingTimeBlock.endTime,
          effectiveStartTime: conflictingTimeBlock.effectiveStartTime,
          effectiveEndTime: conflictingTimeBlock.effectiveEndTime,
        }
      : null,
    computedInMs,
  };
}
