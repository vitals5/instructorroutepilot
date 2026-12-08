import type pg from 'pg';
import type {
  LicenseClass,
  PairedVehicleCategory,
  PlannedRideDto,
  ResolvedVehicleInfo,
  RideCategory,
  RideTransmissionType,
  StudentDto,
  TransmissionType,
  VehicleDto,
  VehicleType,
  WorkRulesDto,
} from '../types.js';

export function isMotorcycleLicenseClass(licenseClass: LicenseClass): boolean {
  return (
    licenseClass === 'A' ||
    licenseClass === 'A2' ||
    licenseClass === 'A1' ||
    licenseClass === 'AM'
  );
}

export function isPkwVehicleType(vehicleType: VehicleType | null | undefined): boolean {
  return vehicleType === 'car_manual' || vehicleType === 'car_automatic';
}

export function isEscortPkwVehicleType(vehicleType: VehicleType | null | undefined): boolean {
  return (
    vehicleType === 'support_vehicle' ||
    vehicleType === 'car_manual' ||
    vehicleType === 'car_automatic'
  );
}

/**
 * BE mandatory special rides (5 Pflichtstunden: 3 overland, 1 highway, 1 night) + special_class/exam require a trailer.
 */
export function isBeTrailerMandatoryCategory(category?: RideCategory | null): boolean {
  return (
    category === 'overland' ||
    category === 'highway' ||
    category === 'night' ||
    category === 'special_class' ||
    category === 'practical_exam'
  );
}

export function normalizeVehicleCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function matchVehicleByCode(
  vehicles: VehicleDto[],
  rawCode: string | undefined,
): VehicleDto | undefined {
  if (!rawCode?.trim()) return undefined;
  const active = vehicles.filter((v) => v.isActive);
  const pool = active.length > 0 ? active : vehicles;
  const normalized = normalizeVehicleCode(rawCode);
  const compact = normalized.replace(/\s+/g, '');

  return (
    pool.find((v) => normalizeVehicleCode(v.code) === normalized) ??
    pool.find((v) => normalizeVehicleCode(v.code).replace(/\s+/g, '') === compact) ??
    vehicles.find((v) => normalizeVehicleCode(v.code) === normalized) ??
    vehicles.find((v) => normalizeVehicleCode(v.code).replace(/\s+/g, '') === compact)
  );
}

export function getRideUnitsCount(
  ride: Pick<PlannedRideDto, 'durationMin' | 'unitsCount'>,
  student?: Pick<StudentDto, 'lessonDurationMin'>,
  defaultUnitMin = 45,
): number {
  if (
    typeof ride.unitsCount === 'number' &&
    Number.isFinite(ride.unitsCount) &&
    ride.unitsCount > 0
  ) {
    return Math.round(ride.unitsCount);
  }
  const baseUnit = student?.lessonDurationMin || defaultUnitMin || 45;
  return Math.max(1, Math.round(ride.durationMin / baseUnit));
}

export interface ResolveVehicleStudentInput {
  licenseClass: LicenseClass;
  completedLessonsCount: number;
  completedRegularUnits?: number;
  b197SwitchAtLesson?: number | null;
  vehicleOverrideId?: string | null;
  secondaryVehicleOverrideId?: string | null;
  transmissionOverride?: TransmissionType | null;
}

export interface ResolveRequiredVehicleInput {
  student: ResolveVehicleStudentInput;
  /**
   * 1-based ordinal number of the regular training unit.
   * If omitted, defaults to `(student.completedRegularUnits ?? student.completedLessonsCount) + 1`.
   */
  lessonNumber?: number;
  vehicles: VehicleDto[];
  rules: Pick<WorkRulesDto, 'b197ManualFromLesson' | 'b197ManualLessonCount'>;
  category?: RideCategory;
  targetInstructorId?: string | null;
  busyVehicleIds?: Set<string>;
  preferredEscortVehicleId?: string | null;
  lessonOverrideVehicleId?: string | null;
  lessonOverrideSecondaryVehicleId?: string | null;
  lessonOverrideTransmission?: RideTransmissionType | null;
}

function sortVehiclesForInstructor(
  vehicles: VehicleDto[],
  targetInstructorId?: string | null,
  busyVehicleIds?: Set<string>,
): VehicleDto[] {
  const active = vehicles.filter((v) => v.isActive);
  const base = active.length > 0 ? active : vehicles;
  const free =
    busyVehicleIds && busyVehicleIds.size > 0
      ? base.filter((v) => !busyVehicleIds.has(v.id))
      : base;
  const pool = free.length > 0 ? free : base;
  return [...pool].sort((a, b) => {
    const aBusy = busyVehicleIds?.has(a.id) ? 1 : 0;
    const bBusy = busyVehicleIds?.has(b.id) ? 1 : 0;
    if (aBusy !== bBusy) return aBusy - bBusy;

    const aOwned = targetInstructorId && a.defaultInstructorId === targetInstructorId ? 0 : 1;
    const bOwned = targetInstructorId && b.defaultInstructorId === targetInstructorId ? 0 : 1;
    if (aOwned !== bOwned) return aOwned - bOwned;

    const aDef = a.isDefaultForTransmission ? 0 : 1;
    const bDef = b.isDefaultForTransmission ? 0 : 1;
    if (aDef !== bDef) return aDef - bDef;

    return a.code.localeCompare(b.code);
  });
}

export function combineTransmissions(
  primaryTx: TransmissionType | RideTransmissionType,
  secondaryTx?: TransmissionType | null,
): RideTransmissionType {
  if (!secondaryTx || secondaryTx === 'none' || secondaryTx === primaryTx) {
    return primaryTx;
  }
  if (primaryTx === 'none') return secondaryTx;
  return 'mixed';
}

export function findVehicleForTransmission(
  vehicles: VehicleDto[],
  transmission: TransmissionType | RideTransmissionType,
  preferredVehicleId?: string | null,
  preferredClass?: LicenseClass,
  targetInstructorId?: string | null,
  busyVehicleIds?: Set<string>,
): VehicleDto | undefined {
  const pool = sortVehiclesForInstructor(vehicles, targetInstructorId, busyVehicleIds);
  const targetTx: TransmissionType =
    transmission === 'automatic'
      ? 'automatic'
      : transmission === 'none'
        ? 'none'
        : 'manual';

  if (preferredVehicleId) {
    const exact = pool.find((v) => v.id === preferredVehicleId);
    if (exact && (transmission === 'mixed' || exact.transmission === targetTx)) {
      return exact;
    }
  }

  if (preferredClass) {
    const compatibleMatch = pool.find(
      (v) => v.compatibleClasses.includes(preferredClass) && v.transmission === targetTx,
    );
    if (compatibleMatch) return compatibleMatch;
  }

  return pool.find((v) => v.transmission === targetTx);
}

function findCompatiblePoolVehicle(params: {
  vehicles: VehicleDto[];
  licenseClass: LicenseClass;
  vehicleTypes: VehicleType[];
  transmission?: TransmissionType;
  targetInstructorId?: string | null;
  busyVehicleIds?: Set<string>;
}): VehicleDto | undefined {
  const pool = sortVehiclesForInstructor(
    params.vehicles,
    params.targetInstructorId,
    params.busyVehicleIds,
  );
  const matchTx = (v: VehicleDto) =>
    params.transmission === undefined || v.transmission === params.transmission;

  return (
    pool.find(
      (v) =>
        params.vehicleTypes.includes(v.vehicleType) &&
        v.compatibleClasses.includes(params.licenseClass) &&
        matchTx(v),
    ) ??
    pool.find((v) => params.vehicleTypes.includes(v.vehicleType) && matchTx(v))
  );
}

function findSecondaryForClass(params: {
  vehicles: VehicleDto[];
  licenseClass: LicenseClass;
  primaryVehicleId?: string | null;
  preferredSecondaryId?: string | null;
  preferredEscortVehicleId?: string | null;
  targetInstructorId?: string | null;
  busyVehicleIds?: Set<string>;
  category?: RideCategory | null;
}): VehicleDto | undefined {
  const {
    vehicles,
    licenseClass,
    primaryVehicleId,
    preferredSecondaryId,
    preferredEscortVehicleId,
    targetInstructorId,
    busyVehicleIds,
    category,
  } = params;

  const active = vehicles.filter((v) => v.isActive && v.id !== primaryVehicleId);
  const basePool = sortVehiclesForInstructor(
    active.length > 0 ? active : vehicles.filter((v) => v.id !== primaryVehicleId),
    targetInstructorId,
    busyVehicleIds,
  );
  const hasBusyFilter = Boolean(busyVehicleIds && busyVehicleIds.size > 0);
  const freePool = hasBusyFilter
    ? basePool.filter((v) => !busyVehicleIds!.has(v.id))
    : basePool;

  if (preferredSecondaryId) {
    const exact =
      freePool.find((v) => v.id === preferredSecondaryId) ??
      (!hasBusyFilter
        ? vehicles.find((v) => v.id === preferredSecondaryId && v.id !== primaryVehicleId)
        : undefined);
    if (exact) return exact;
  }

  if (licenseClass === 'BE') {
    if (category === 'regular') {
      // BE regular practice lessons default to PKW without trailer unless explicitly overridden
      return undefined;
    }
    const pickTrailer = (list: VehicleDto[]) =>
      list.find((v) => v.vehicleType === 'trailer' && v.compatibleClasses.includes('BE')) ??
      list.find((v) => v.vehicleType === 'trailer');

    return pickTrailer(freePool);
  }

  if (isMotorcycleLicenseClass(licenseClass)) {
    // Motorcycle rides require an escort PKW (flexible transmission: support_vehicle, car_manual or car_automatic)
    const candidatePool = freePool;

    if (preferredEscortVehicleId) {
      const preferredEscort = candidatePool.find(
        (v) => v.id === preferredEscortVehicleId && isEscortPkwVehicleType(v.vehicleType),
      );
      if (preferredEscort) return preferredEscort;
    }

    return (
      candidatePool.find(
        (v) =>
          v.vehicleType === 'support_vehicle' && v.compatibleClasses.includes(licenseClass),
      ) ??
      candidatePool.find((v) => v.vehicleType === 'support_vehicle') ??
      candidatePool.find((v) => isPkwVehicleType(v.vehicleType))
    );
  }

  return undefined;
}

export function matchesPairedVehicleCategory(
  candidate: VehicleDto,
  category: PairedVehicleCategory | string | null | undefined,
  primaryVehicle?: VehicleDto | null,
): boolean {
  if (!candidate.isActive) return false;
  if (primaryVehicle && candidate.id === primaryVehicle.id) return false;
  if (!category) {
    if (primaryVehicle?.vehicleType === 'trailer') {
      return isPkwVehicleType(candidate.vehicleType);
    }
    return isEscortPkwVehicleType(candidate.vehicleType) || candidate.vehicleType === 'trailer';
  }
  switch (category) {
    case 'car':
      return isPkwVehicleType(candidate.vehicleType);
    case 'car_manual':
      return candidate.vehicleType === 'car_manual';
    case 'car_automatic':
      return candidate.vehicleType === 'car_automatic';
    case 'motorcycle_chase':
      return isEscortPkwVehicleType(candidate.vehicleType);
    case 'support_vehicle':
      return candidate.vehicleType === 'support_vehicle';
    case 'trailer':
      return candidate.vehicleType === 'trailer';
    default:
      return false;
  }
}

export function resolvePairedVehicleForPrimary(params: {
  primaryVehicle: VehicleDto | null | undefined;
  vehicles: VehicleDto[];
  busyVehicleIds?: Set<string>;
  preferredSecondaryId?: string | null;
  preferredInstructorId?: string | null;
}): {
  required: boolean;
  pairedVehicle: VehicleDto | null;
  reason: string | null;
} {
  const { primaryVehicle, vehicles, busyVehicleIds, preferredSecondaryId, preferredInstructorId } =
    params;
  if (!primaryVehicle?.requiresPairedVehicle) {
    return { required: false, pairedVehicle: null, reason: null };
  }

  const isFree = (v: VehicleDto): boolean =>
    v.isActive && v.id !== primaryVehicle.id && !busyVehicleIds?.has(v.id);

  if (primaryVehicle.pairedVehicleId) {
    const fixed = vehicles.find((v) => v.id === primaryVehicle.pairedVehicleId) ?? null;
    if (!fixed || !fixed.isActive) {
      return {
        required: true,
        pairedVehicle: null,
        reason: `Für ${primaryVehicle.code} ist ein fest gekoppeltes Partnerfahrzeug hinterlegt, das aktuell nicht aktiv ist.`,
      };
    }
    if (!isFree(fixed)) {
      return {
        required: true,
        pairedVehicle: null,
        reason: `Gekoppeltes Partnerfahrzeug ${fixed.code} (${fixed.label}) für ${primaryVehicle.code} ist im gewählten Zeitraum bereits belegt oder blockiert.`,
      };
    }
    return { required: true, pairedVehicle: fixed, reason: null };
  }

  const category = primaryVehicle.pairedVehicleCategory ?? null;
  const sorted = sortVehiclesForInstructor(
    vehicles.filter((v) => v.isActive && v.id !== primaryVehicle.id),
    preferredInstructorId,
    busyVehicleIds,
  );
  const freeMatches = sorted.filter(
    (v) => isFree(v) && matchesPairedVehicleCategory(v, category, primaryVehicle),
  );

  if (preferredSecondaryId) {
    const pref = freeMatches.find((v) => v.id === preferredSecondaryId);
    if (pref) {
      return { required: true, pairedVehicle: pref, reason: null };
    }
  }

  const best =
    category === 'motorcycle_chase'
      ? freeMatches.find((v) => v.vehicleType === 'support_vehicle') ?? freeMatches[0] ?? null
      : freeMatches[0] ?? null;

  if (!best) {
    return {
      required: true,
      pairedVehicle: null,
      reason: `Fahrzeug ${primaryVehicle.code} erfordert ein freies gekoppeltes Begleit-/Partnerfahrzeug${
        category ? ` (${category})` : ''
      }, es ist jedoch keines verfügbar.`,
    };
  }

  return { required: true, pairedVehicle: best, reason: null };
}

function genericFallbackLabel(tx: RideTransmissionType): string {
  if (tx === 'automatic') return 'Automatikfahrzeug';
  if (tx === 'none') return 'Ausbildungsfahrzeug';
  if (tx === 'mixed') return 'Fahrzeugkombination';
  return 'Schaltfahrzeug';
}

/**
 * Resolves the required primary + optional secondary vehicle (`Gespann`/combination)
 * and transmission for a student/lesson using priority order:
 * 1) Explicit lesson override, 2) Explicit student override, 3) License class + B197 progress rule.
 */
export function resolveRequiredVehicle(
  input: ResolveRequiredVehicleInput,
): ResolvedVehicleInfo {
  const {
    student,
    vehicles,
    rules,
    category,
    targetInstructorId,
    busyVehicleIds,
    preferredEscortVehicleId,
  } = input;
  const baseRegular = student.completedRegularUnits ?? student.completedLessonsCount;
  const lessonNum = Math.max(1, input.lessonNumber ?? baseRegular + 1);
  const activePool = vehicles.filter((v) => v.isActive);
  const searchPool = activePool.length > 0 ? activePool : vehicles;

  const explicitSecOverride = input.lessonOverrideSecondaryVehicleId
    ? searchPool.find((v) => v.id === input.lessonOverrideSecondaryVehicleId)
    : undefined;

  // 1. Explicit per-lesson vehicle/transmission override
  if (input.lessonOverrideVehicleId) {
    const byId = searchPool.find((v) => v.id === input.lessonOverrideVehicleId);
    if (byId) {
      let sec: VehicleDto | undefined;
      let pairingWarning: string | null = null;
      if (input.lessonOverrideSecondaryVehicleId === null) {
        sec = undefined;
      } else if (byId.requiresPairedVehicle) {
        const paired = resolvePairedVehicleForPrimary({
          primaryVehicle: byId,
          vehicles,
          busyVehicleIds,
          preferredSecondaryId: explicitSecOverride?.id ?? student.secondaryVehicleOverrideId,
          preferredInstructorId: targetInstructorId,
        });
        sec = paired.pairedVehicle ?? undefined;
        pairingWarning = paired.reason;
      } else {
        sec =
          explicitSecOverride ??
          findSecondaryForClass({
            vehicles,
            licenseClass: student.licenseClass,
            primaryVehicleId: byId.id,
            preferredSecondaryId: student.secondaryVehicleOverrideId,
            preferredEscortVehicleId,
            targetInstructorId,
            busyVehicleIds,
            category,
          });
      }
      const tx = combineTransmissions(
        input.lessonOverrideTransmission ?? byId.transmission,
        sec?.transmission,
      );
      return {
        transmission: tx,
        vehicleId: byId.id,
        vehicleCode: byId.code,
        vehicleLabel: byId.label,
        vehicleType: byId.vehicleType,
        secondaryVehicleId: sec?.id ?? null,
        secondaryVehicleCode: sec?.code ?? null,
        secondaryVehicleLabel: sec?.label ?? null,
        secondaryVehicleType: sec?.vehicleType ?? null,
        reason: `Manuelle Terminvorgabe: ${byId.code}${sec ? ` + ${sec.code}` : ''}`,
        source: 'lesson_override',
        ...(pairingWarning ? { warning: pairingWarning } : {}),
      };
    }
  }
  if (input.lessonOverrideTransmission) {
    const chosen = findVehicleForTransmission(
      vehicles,
      input.lessonOverrideTransmission,
      null,
      student.licenseClass,
      targetInstructorId,
      busyVehicleIds,
    );
    let sec: VehicleDto | undefined;
    let pairingWarning: string | null = null;
    if (input.lessonOverrideSecondaryVehicleId === null) {
      sec = undefined;
    } else if (chosen?.requiresPairedVehicle) {
      const paired = resolvePairedVehicleForPrimary({
        primaryVehicle: chosen,
        vehicles,
        busyVehicleIds,
        preferredSecondaryId: explicitSecOverride?.id ?? student.secondaryVehicleOverrideId,
        preferredInstructorId: targetInstructorId,
      });
      sec = paired.pairedVehicle ?? undefined;
      pairingWarning = paired.reason;
    } else {
      sec =
        explicitSecOverride ??
        (isMotorcycleLicenseClass(student.licenseClass)
          ? findSecondaryForClass({
              vehicles,
              licenseClass: student.licenseClass,
              primaryVehicleId: chosen?.id ?? null,
              preferredSecondaryId: student.secondaryVehicleOverrideId,
              preferredEscortVehicleId,
              targetInstructorId,
              busyVehicleIds,
              category,
            })
          : undefined);
    }
    const label = genericFallbackLabel(input.lessonOverrideTransmission);
    return {
      transmission: combineTransmissions(input.lessonOverrideTransmission, sec?.transmission),
      vehicleId: chosen?.id ?? null,
      vehicleCode: chosen?.code ?? label,
      vehicleLabel: chosen?.label ?? label,
      vehicleType: chosen?.vehicleType ?? null,
      secondaryVehicleId: sec?.id ?? null,
      secondaryVehicleCode: sec?.code ?? null,
      secondaryVehicleLabel: sec?.label ?? null,
      secondaryVehicleType: sec?.vehicleType ?? null,
      reason: `Manuelle Terminvorgabe: ${label}`,
      source: 'lesson_override',
      ...(pairingWarning ? { warning: pairingWarning } : {}),
    };
  }

  // 2. Explicit per-student vehicle/transmission override
  if (student.vehicleOverrideId) {
    const byId = searchPool.find((v) => v.id === student.vehicleOverrideId);
    if (byId) {
      let sec: VehicleDto | undefined;
      let pairingWarning: string | null = null;
      if (input.lessonOverrideSecondaryVehicleId === null) {
        sec = undefined;
      } else if (byId.requiresPairedVehicle) {
        const paired = resolvePairedVehicleForPrimary({
          primaryVehicle: byId,
          vehicles,
          busyVehicleIds,
          preferredSecondaryId: explicitSecOverride?.id ?? student.secondaryVehicleOverrideId,
          preferredInstructorId: targetInstructorId,
        });
        sec = paired.pairedVehicle ?? undefined;
        pairingWarning = paired.reason;
      } else {
        sec = findSecondaryForClass({
          vehicles,
          licenseClass: student.licenseClass,
          primaryVehicleId: byId.id,
          preferredSecondaryId: student.secondaryVehicleOverrideId,
          preferredEscortVehicleId,
          targetInstructorId,
          busyVehicleIds,
          category,
        });
      }
      const tx = combineTransmissions(
        student.transmissionOverride ?? byId.transmission,
        sec?.transmission,
      );
      return {
        transmission: tx,
        vehicleId: byId.id,
        vehicleCode: byId.code,
        vehicleLabel: byId.label,
        vehicleType: byId.vehicleType,
        secondaryVehicleId: sec?.id ?? null,
        secondaryVehicleCode: sec?.code ?? null,
        secondaryVehicleLabel: sec?.label ?? null,
        secondaryVehicleType: sec?.vehicleType ?? null,
        reason: `Schüler-Fahrzeugvorgabe: ${byId.code}${sec ? ` + ${sec.code}` : ''}`,
        source: 'student_override',
        ...(pairingWarning ? { warning: pairingWarning } : {}),
      };
    }
  }
  if (student.transmissionOverride) {
    const chosen = findVehicleForTransmission(
      vehicles,
      student.transmissionOverride,
      null,
      student.licenseClass,
      targetInstructorId,
      busyVehicleIds,
    );
    let sec: VehicleDto | undefined;
    let pairingWarning: string | null = null;
    if (input.lessonOverrideSecondaryVehicleId === null) {
      sec = undefined;
    } else if (chosen?.requiresPairedVehicle) {
      const paired = resolvePairedVehicleForPrimary({
        primaryVehicle: chosen,
        vehicles,
        busyVehicleIds,
        preferredSecondaryId: explicitSecOverride?.id ?? student.secondaryVehicleOverrideId,
        preferredInstructorId: targetInstructorId,
      });
      sec = paired.pairedVehicle ?? undefined;
      pairingWarning = paired.reason;
    } else {
      sec = findSecondaryForClass({
        vehicles,
        licenseClass: student.licenseClass,
        primaryVehicleId: chosen?.id ?? null,
        preferredSecondaryId: student.secondaryVehicleOverrideId,
        preferredEscortVehicleId,
        targetInstructorId,
        busyVehicleIds,
        category,
      });
    }
    const label = genericFallbackLabel(student.transmissionOverride);
    return {
      transmission: combineTransmissions(student.transmissionOverride, sec?.transmission),
      vehicleId: chosen?.id ?? null,
      vehicleCode: chosen?.code ?? label,
      vehicleLabel: chosen?.label ?? label,
      vehicleType: chosen?.vehicleType ?? null,
      secondaryVehicleId: sec?.id ?? null,
      secondaryVehicleCode: sec?.code ?? null,
      secondaryVehicleLabel: sec?.label ?? null,
      secondaryVehicleType: sec?.vehicleType ?? null,
      reason: `Schüler-Getriebevorgabe: ${label}`,
      source: 'student_override',
      ...(pairingWarning ? { warning: pairingWarning } : {}),
    };
  }

  // 3. Variable pool resolution by license class & B197 lesson progress threshold
  let primary: VehicleDto | undefined;
  let secondary: VehicleDto | undefined;
  let expectedTx: TransmissionType = 'manual';
  let reason = '';

  if (student.licenseClass === 'B') {
    expectedTx = 'manual';
    primary = findCompatiblePoolVehicle({
      vehicles,
      licenseClass: 'B',
      vehicleTypes: ['car_manual'],
      transmission: 'manual',
      targetInstructorId,
      busyVehicleIds,
    });
    reason = 'Klasse B (Schaltgetriebe)';
  } else if (student.licenseClass === 'B78') {
    expectedTx = 'automatic';
    primary = findCompatiblePoolVehicle({
      vehicles,
      licenseClass: 'B78',
      vehicleTypes: ['car_automatic'],
      transmission: 'automatic',
      targetInstructorId,
      busyVehicleIds,
    });
    reason = 'Klasse B78 (Automatik)';
  } else if (student.licenseClass === 'B197') {
    const manualFrom = Math.max(
      1,
      student.b197SwitchAtLesson ?? rules.b197ManualFromLesson ?? 5,
    );
    const manualCount = rules.b197ManualLessonCount;
    if (lessonNum < manualFrom) {
      expectedTx = 'automatic';
      primary = findCompatiblePoolVehicle({
        vehicles,
        licenseClass: 'B197',
        vehicleTypes: ['car_automatic'],
        transmission: 'automatic',
        targetInstructorId,
        busyVehicleIds,
      });
      reason = `B197 Einheit ${lessonNum} (vor Schaltphase ab Einheit ${manualFrom} → Automatik)`;
    } else if (manualCount !== null && lessonNum >= manualFrom + manualCount) {
      expectedTx = 'automatic';
      primary = findCompatiblePoolVehicle({
        vehicles,
        licenseClass: 'B197',
        vehicleTypes: ['car_automatic'],
        transmission: 'automatic',
        targetInstructorId,
        busyVehicleIds,
      });
      reason = `B197 Einheit ${lessonNum} (Schaltphase ${manualFrom}–${
        manualFrom + manualCount - 1
      } abgeschlossen → Automatik)`;
    } else {
      expectedTx = 'manual';
      primary = findCompatiblePoolVehicle({
        vehicles,
        licenseClass: 'B197',
        vehicleTypes: ['car_manual'],
        transmission: 'manual',
        targetInstructorId,
        busyVehicleIds,
      });
      reason = `B197 Einheit ${lessonNum} (Schaltphase ab Einheit ${manualFrom} → Schalter)`;
    }
  } else if (student.licenseClass === 'BE') {
    primary =
      findCompatiblePoolVehicle({
        vehicles,
        licenseClass: 'BE',
        vehicleTypes: ['car_manual', 'car_automatic'],
        targetInstructorId,
        busyVehicleIds,
      }) ??
      findVehicleForTransmission(
        vehicles,
        'manual',
        null,
        'BE',
        targetInstructorId,
        busyVehicleIds,
      ) ??
      findVehicleForTransmission(
        vehicles,
        'automatic',
        null,
        'BE',
        targetInstructorId,
        busyVehicleIds,
      );
    expectedTx = primary?.transmission ?? 'manual';
    secondary =
      input.lessonOverrideSecondaryVehicleId === null
        ? undefined
        : findSecondaryForClass({
            vehicles,
            licenseClass: 'BE',
            primaryVehicleId: primary?.id ?? null,
            preferredSecondaryId: student.secondaryVehicleOverrideId,
            targetInstructorId,
            busyVehicleIds,
            category,
          });
    reason = secondary
      ? `Klasse BE (Zug-PKW ${primary?.code ?? 'flexibel'} + ${secondary.code}; 5 Pflicht-Sonderfahrten mit Anhänger)`
      : category === 'regular'
        ? `Klasse BE (${primary?.code ?? 'Zug-PKW'} ohne Anhänger · Übungsstunde)`
        : 'Klasse BE (Zug-PKW flexibel · 5 Pflicht-Sonderfahrten mit Anhänger)';
  } else {
    // A, A2, A1, AM -> motorcycle (Schüler) + Begleit-PKW (Fahrlehrer, Getriebe flexibel)
    primary = findCompatiblePoolVehicle({
      vehicles,
      licenseClass: student.licenseClass,
      vehicleTypes: ['motorcycle'],
      targetInstructorId,
      busyVehicleIds,
    });
    expectedTx = primary?.transmission ?? (student.licenseClass === 'AM' ? 'automatic' : 'manual');
    secondary =
      input.lessonOverrideSecondaryVehicleId === null
        ? undefined
        : findSecondaryForClass({
            vehicles,
            licenseClass: student.licenseClass,
            primaryVehicleId: primary?.id ?? null,
            preferredSecondaryId: student.secondaryVehicleOverrideId,
            preferredEscortVehicleId,
            targetInstructorId,
            busyVehicleIds,
            category,
          });
    reason = secondary
      ? `Klasse ${student.licenseClass} (Verbund: ${primary?.code ?? 'Motorrad'} [Schüler] + Begleit-PKW ${secondary.code} [Fahrlehrer])`
      : `Klasse ${student.licenseClass} (Motorrad im Verbund mit Begleit-PKW erforderlich)`;
  }

  let poolWarning: string | null = null;
  if (
    primary?.requiresPairedVehicle &&
    !secondary &&
    input.lessonOverrideSecondaryVehicleId !== null
  ) {
    const paired = resolvePairedVehicleForPrimary({
      primaryVehicle: primary,
      vehicles,
      busyVehicleIds,
      preferredSecondaryId: student.secondaryVehicleOverrideId,
      preferredInstructorId: targetInstructorId,
    });
    if (paired.pairedVehicle) {
      secondary = paired.pairedVehicle;
    } else if (paired.reason) {
      poolWarning = paired.reason;
    }
  }

  const primaryFallback = genericFallbackLabel(expectedTx);
  const combinedTx = combineTransmissions(primary?.transmission ?? expectedTx, secondary?.transmission);

  return {
    transmission: combinedTx,
    vehicleId: primary?.id ?? null,
    vehicleCode: primary?.code ?? primaryFallback,
    vehicleLabel: primary?.label ?? primaryFallback,
    vehicleType: primary?.vehicleType ?? null,
    secondaryVehicleId: secondary?.id ?? null,
    secondaryVehicleCode: secondary?.code ?? null,
    secondaryVehicleLabel: secondary?.label ?? null,
    secondaryVehicleType: secondary?.vehicleType ?? null,
    reason,
    source: 'class_rule',
    ...(poolWarning ? { warning: poolWarning } : {}),
  };
}

export async function seedSchoolStarterVehicles(
  client: pg.PoolClient,
  schoolId: string,
  creatorInstructorId: string | null = null,
): Promise<void> {
  const existingVehicles = await client.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM vehicles WHERE school_id = $1',
    [schoolId],
  );
  if (Number(existingVehicles.rows[0]?.count ?? '0') === 0) {
    await client.query(
      `INSERT INTO vehicles (
         school_id, instructor_id, default_instructor_id, code, label, vehicle_type, transmission, compatible_classes,
         is_default_for_transmission, is_active, color
       )
       VALUES
         ($1, $2, $2, 'RMB 828', 'PKW Schalter (Standard)', 'car_manual', 'manual', ARRAY['B','B197','BE'], TRUE, TRUE, '#0f766e'),
         ($1, $2, $2, 'RMB 833', 'PKW Automatik (Standard)', 'car_automatic', 'automatic', ARRAY['B78','B197','BE'], TRUE, TRUE, '#2563eb')`,
      [schoolId, creatorInstructorId],
    );
  }
}

export async function seedInstructorWorkRules(
  client: pg.PoolClient,
  instructorId: string,
): Promise<void> {
  const defaultDaySchedules = {
    mon: { enabled: true, start: '08:00', end: '20:00' },
    tue: { enabled: true, start: '08:00', end: '20:00' },
    wed: { enabled: true, start: '08:00', end: '20:00' },
    thu: { enabled: true, start: '08:00', end: '20:00' },
    fri: { enabled: true, start: '08:00', end: '18:00' },
    sat: { enabled: false, start: '09:00', end: '14:00' },
    sun: { enabled: false, start: '09:00', end: '14:00' },
  };
  const defaultRouting = {
    enableExternalRouting: true,
    osrmBaseUrl: 'https://router.project-osrm.org',
    geocodingMode: 'address',
  };

  await client.query(
    `INSERT INTO work_rules (
       instructor_id, active_days, day_schedules, start_time, end_time,
       buffer_minutes, vehicle_switch_buffer_minutes, default_lesson_duration_min,
       federal_state, b197_manual_from_lesson, b197_manual_lesson_count, routing_settings
     )
     VALUES ($1, ARRAY[1,2,3,4,5], $2::jsonb, '08:00', '20:00', 10, 20, 45, 'BY', 5, 10, $3::jsonb)
     ON CONFLICT (instructor_id) DO NOTHING`,
    [instructorId, JSON.stringify(defaultDaySchedules), JSON.stringify(defaultRouting)],
  );
}

/**
 * Seeds initial starter vehicles (editable in Fleet Management) and work rules for a newly registered school/instructor.
 */
export async function seedInstructorDefaults(
  client: pg.PoolClient,
  instructorId: string,
  schoolId?: string | null,
): Promise<void> {
  if (schoolId) {
    await seedSchoolStarterVehicles(client, schoolId, instructorId);
  } else {
    const existingVehicles = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM vehicles WHERE instructor_id = $1',
      [instructorId],
    );
    if (Number(existingVehicles.rows[0]?.count ?? '0') === 0) {
      await client.query(
        `INSERT INTO vehicles (
           instructor_id, code, label, vehicle_type, transmission, compatible_classes,
           is_default_for_transmission, is_active, color
         )
         VALUES
           ($1, 'RMB 828', 'PKW Schalter (Standard)', 'car_manual', 'manual', ARRAY['B','B197','BE'], TRUE, TRUE, '#0f766e'),
           ($1, 'RMB 833', 'PKW Automatik (Standard)', 'car_automatic', 'automatic', ARRAY['B78','B197','BE'], TRUE, TRUE, '#2563eb')`,
        [instructorId],
      );
    }
  }
  await seedInstructorWorkRules(client, instructorId);
}
