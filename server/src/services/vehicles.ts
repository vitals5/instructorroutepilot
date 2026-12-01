import type pg from 'pg';
import type {
  LicenseClass,
  PlannedRideDto,
  ResolvedVehicleInfo,
  RideTransmissionType,
  StudentDto,
  TransmissionType,
  VehicleDto,
  VehicleType,
  WorkRulesDto,
} from '../types.js';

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
  targetInstructorId?: string | null;
  busyVehicleIds?: Set<string>;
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

function combineTransmissions(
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

function findSecondaryForClass(
  vehicles: VehicleDto[],
  licenseClass: LicenseClass,
  preferredSecondaryId?: string | null,
  targetInstructorId?: string | null,
  busyVehicleIds?: Set<string>,
): VehicleDto | undefined {
  const pool = sortVehiclesForInstructor(vehicles, targetInstructorId, busyVehicleIds);

  if (preferredSecondaryId) {
    const exact =
      pool.find((v) => v.id === preferredSecondaryId) ??
      vehicles.find((v) => v.id === preferredSecondaryId);
    if (exact) return exact;
  }

  if (licenseClass === 'BE') {
    return (
      pool.find((v) => v.vehicleType === 'trailer' && v.compatibleClasses.includes('BE')) ??
      pool.find((v) => v.vehicleType === 'trailer')
    );
  }

  if (['A', 'A2', 'A1', 'AM'].includes(licenseClass)) {
    return pool.find(
      (v) =>
        v.vehicleType === 'support_vehicle' && v.compatibleClasses.includes(licenseClass),
    );
  }

  return undefined;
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
  const { student, vehicles, rules, targetInstructorId, busyVehicleIds } = input;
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
      const sec =
        explicitSecOverride ??
        findSecondaryForClass(
          vehicles,
          student.licenseClass,
          input.lessonOverrideSecondaryVehicleId === null
            ? null
            : student.secondaryVehicleOverrideId,
          targetInstructorId,
          busyVehicleIds,
        );
      const tx = combineTransmissions(
        input.lessonOverrideTransmission ?? byId.transmission,
        sec?.transmission,
      );
      return {
        transmission: tx,
        vehicleId: byId.id,
        vehicleCode: byId.code,
        vehicleLabel: byId.label,
        secondaryVehicleId: sec?.id ?? null,
        secondaryVehicleCode: sec?.code ?? null,
        secondaryVehicleLabel: sec?.label ?? null,
        reason: `Manuelle Terminvorgabe: ${byId.code}${sec ? ` + ${sec.code}` : ''}`,
        source: 'lesson_override',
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
    const label = genericFallbackLabel(input.lessonOverrideTransmission);
    return {
      transmission: input.lessonOverrideTransmission,
      vehicleId: chosen?.id ?? null,
      vehicleCode: chosen?.code ?? label,
      vehicleLabel: chosen?.label ?? label,
      secondaryVehicleId: explicitSecOverride?.id ?? null,
      secondaryVehicleCode: explicitSecOverride?.code ?? null,
      secondaryVehicleLabel: explicitSecOverride?.label ?? null,
      reason: `Manuelle Terminvorgabe: ${label}`,
      source: 'lesson_override',
    };
  }

  // 2. Explicit per-student vehicle/transmission override
  if (student.vehicleOverrideId) {
    const byId = searchPool.find((v) => v.id === student.vehicleOverrideId);
    if (byId) {
      const sec = findSecondaryForClass(
        vehicles,
        student.licenseClass,
        student.secondaryVehicleOverrideId,
        targetInstructorId,
        busyVehicleIds,
      );
      const tx = combineTransmissions(
        student.transmissionOverride ?? byId.transmission,
        sec?.transmission,
      );
      return {
        transmission: tx,
        vehicleId: byId.id,
        vehicleCode: byId.code,
        vehicleLabel: byId.label,
        secondaryVehicleId: sec?.id ?? null,
        secondaryVehicleCode: sec?.code ?? null,
        secondaryVehicleLabel: sec?.label ?? null,
        reason: `Schüler-Fahrzeugvorgabe: ${byId.code}${sec ? ` + ${sec.code}` : ''}`,
        source: 'student_override',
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
    const sec = findSecondaryForClass(
      vehicles,
      student.licenseClass,
      student.secondaryVehicleOverrideId,
      targetInstructorId,
      busyVehicleIds,
    );
    const label = genericFallbackLabel(student.transmissionOverride);
    return {
      transmission: combineTransmissions(student.transmissionOverride, sec?.transmission),
      vehicleId: chosen?.id ?? null,
      vehicleCode: chosen?.code ?? label,
      vehicleLabel: chosen?.label ?? label,
      secondaryVehicleId: sec?.id ?? null,
      secondaryVehicleCode: sec?.code ?? null,
      secondaryVehicleLabel: sec?.label ?? null,
      reason: `Schüler-Getriebevorgabe: ${label}`,
      source: 'student_override',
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
    secondary = findSecondaryForClass(
      vehicles,
      'BE',
      student.secondaryVehicleOverrideId,
      targetInstructorId,
      busyVehicleIds,
    );
    reason = secondary
      ? `Klasse BE (Gespann ${primary?.code ?? 'Zugfahrzeug'} + ${secondary.code})`
      : 'Klasse BE (Zugfahrzeug + Anhänger)';
  } else {
    // A, A2, A1, AM -> motorcycle (+ optional support vehicle)
    primary = findCompatiblePoolVehicle({
      vehicles,
      licenseClass: student.licenseClass,
      vehicleTypes: ['motorcycle'],
      targetInstructorId,
      busyVehicleIds,
    });
    expectedTx = primary?.transmission ?? (student.licenseClass === 'AM' ? 'automatic' : 'manual');
    secondary = findSecondaryForClass(
      vehicles,
      student.licenseClass,
      student.secondaryVehicleOverrideId,
      targetInstructorId,
      busyVehicleIds,
    );
    reason = secondary
      ? `Klasse ${student.licenseClass} (${primary?.code ?? 'Zweirad'} + Begleitung ${secondary.code})`
      : `Klasse ${student.licenseClass} (Zweirad)`;
  }

  const primaryFallback = genericFallbackLabel(expectedTx);
  const combinedTx = combineTransmissions(primary?.transmission ?? expectedTx, secondary?.transmission);

  return {
    transmission: combinedTx,
    vehicleId: primary?.id ?? null,
    vehicleCode: primary?.code ?? primaryFallback,
    vehicleLabel: primary?.label ?? primaryFallback,
    secondaryVehicleId: secondary?.id ?? null,
    secondaryVehicleCode: secondary?.code ?? null,
    secondaryVehicleLabel: secondary?.label ?? null,
    reason,
    source: 'class_rule',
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
         ($1, $2, $2, 'RMB 833', 'PKW Automatik (Standard)', 'car_automatic', 'automatic', ARRAY['B78','B197'], TRUE, TRUE, '#2563eb')`,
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
           ($1, 'RMB 833', 'PKW Automatik (Standard)', 'car_automatic', 'automatic', ARRAY['B78','B197'], TRUE, TRUE, '#2563eb')`,
        [instructorId],
      );
    }
  }
  await seedInstructorWorkRules(client, instructorId);
}
