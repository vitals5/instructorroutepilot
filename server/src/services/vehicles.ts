import type pg from 'pg';
import type {
  LicenseClass,
  PlannedRideDto,
  ResolvedVehicleInfo,
  StudentDto,
  TransmissionType,
  VehicleDto,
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
  vehicleOverrideId?: string | null;
  transmissionOverride?: TransmissionType | null;
}

export interface ResolveRequiredVehicleInput {
  student: ResolveVehicleStudentInput;
  /**
   * 1-based ordinal number of the lesson (e.g. completedLessonsCount + 1).
   * If omitted, defaults to `student.completedLessonsCount + 1`.
   */
  lessonNumber?: number;
  vehicles: VehicleDto[];
  rules: Pick<WorkRulesDto, 'b197ManualFromLesson' | 'b197ManualLessonCount'>;
  lessonOverrideVehicleId?: string | null;
  lessonOverrideTransmission?: TransmissionType | null;
}

export function findVehicleForTransmission(
  vehicles: VehicleDto[],
  transmission: TransmissionType,
  preferredVehicleId?: string | null,
): VehicleDto | undefined {
  const active = vehicles.filter((v) => v.isActive);
  const pool = active.length > 0 ? active : vehicles;

  if (preferredVehicleId) {
    const exact = pool.find((v) => v.id === preferredVehicleId);
    if (exact && exact.transmission === transmission) {
      return exact;
    }
  }

  return (
    pool.find((v) => v.transmission === transmission && v.isDefaultForTransmission) ??
    pool.find((v) => v.transmission === transmission)
  );
}

/**
 * Resolves the required transmission (`manual` | `automatic`) and concrete vehicle
 * (`RMB 828` / `RMB 833`) for a student/lesson using priority order:
 * 1) Explicit lesson override, 2) Explicit student override, 3) License class + B197 progress rule.
 */
export function resolveRequiredVehicle(
  input: ResolveRequiredVehicleInput,
): ResolvedVehicleInfo {
  const { student, vehicles, rules } = input;
  const lessonNum = Math.max(1, input.lessonNumber ?? student.completedLessonsCount + 1);
  const activePool = vehicles.filter((v) => v.isActive);
  const searchPool = activePool.length > 0 ? activePool : vehicles;

  // 1. Explicit per-lesson vehicle/transmission override
  if (input.lessonOverrideVehicleId) {
    const byId = searchPool.find((v) => v.id === input.lessonOverrideVehicleId);
    if (byId) {
      const tx = input.lessonOverrideTransmission ?? byId.transmission;
      return {
        transmission: tx,
        vehicleId: byId.id,
        vehicleCode: byId.code,
        vehicleLabel: byId.label,
        reason: `Manuelle Terminvorgabe: ${byId.code} (${tx === 'manual' ? 'Schalter' : 'Automatik'})`,
        source: 'lesson_override',
      };
    }
  }
  if (input.lessonOverrideTransmission) {
    const chosen = findVehicleForTransmission(vehicles, input.lessonOverrideTransmission);
    return {
      transmission: input.lessonOverrideTransmission,
      vehicleId: chosen?.id ?? null,
      vehicleCode:
        chosen?.code ??
        (input.lessonOverrideTransmission === 'manual' ? 'RMB 828' : 'RMB 833'),
      vehicleLabel:
        chosen?.label ??
        (input.lessonOverrideTransmission === 'manual' ? 'Schaltfahrzeug' : 'Automatikfahrzeug'),
      reason: `Manuelle Terminvorgabe: ${
        input.lessonOverrideTransmission === 'manual' ? 'Schaltgetriebe' : 'Automatik'
      }`,
      source: 'lesson_override',
    };
  }

  // 2. Explicit per-student vehicle/transmission override
  if (student.vehicleOverrideId) {
    const byId = searchPool.find((v) => v.id === student.vehicleOverrideId);
    if (byId) {
      const tx = student.transmissionOverride ?? byId.transmission;
      return {
        transmission: tx,
        vehicleId: byId.id,
        vehicleCode: byId.code,
        vehicleLabel: byId.label,
        reason: `Schüler-Fahrzeugvorgabe: ${byId.code} (${
          tx === 'manual' ? 'Schalter' : 'Automatik'
        })`,
        source: 'student_override',
      };
    }
  }
  if (student.transmissionOverride) {
    const chosen = findVehicleForTransmission(vehicles, student.transmissionOverride);
    return {
      transmission: student.transmissionOverride,
      vehicleId: chosen?.id ?? null,
      vehicleCode:
        chosen?.code ??
        (student.transmissionOverride === 'manual' ? 'RMB 828' : 'RMB 833'),
      vehicleLabel:
        chosen?.label ??
        (student.transmissionOverride === 'manual' ? 'Schaltfahrzeug' : 'Automatikfahrzeug'),
      reason: `Schüler-Getriebevorgabe: ${
        student.transmissionOverride === 'manual' ? 'Schalter' : 'Automatik'
      }`,
      source: 'student_override',
    };
  }

  // 3. Automatic rule from licenseClass + B197 lesson progress threshold
  let transmission: TransmissionType;
  let reason: string;

  if (student.licenseClass === 'B') {
    transmission = 'manual';
    reason = 'Klasse B (Schaltgetriebe)';
  } else if (student.licenseClass === 'B78') {
    transmission = 'automatic';
    reason = 'Klasse B78 (Automatik)';
  } else {
    const manualFrom = Math.max(1, rules.b197ManualFromLesson || 5);
    const manualCount = rules.b197ManualLessonCount;
    if (lessonNum < manualFrom) {
      transmission = 'automatic';
      reason = `B197 Termin ${lessonNum} (vor Schaltphase ab Termin ${manualFrom} → Automatik)`;
    } else if (manualCount !== null && lessonNum >= manualFrom + manualCount) {
      transmission = 'automatic';
      reason = `B197 Termin ${lessonNum} (Schaltphase Termin ${manualFrom}–${
        manualFrom + manualCount - 1
      } abgeschlossen → Automatik)`;
    } else {
      transmission = 'manual';
      reason = `B197 Termin ${lessonNum} (Schaltphase ab Termin ${manualFrom} → Schalter)`;
    }
  }

  const matched = findVehicleForTransmission(vehicles, transmission);
  return {
    transmission,
    vehicleId: matched?.id ?? null,
    vehicleCode: matched?.code ?? (transmission === 'manual' ? 'RMB 828' : 'RMB 833'),
    vehicleLabel:
      matched?.label ?? (transmission === 'manual' ? 'Schaltfahrzeug' : 'Automatikfahrzeug'),
    reason,
    source: 'class_rule',
  };
}

/**
 * Seeds default vehicles (RMB 828 manual, RMB 833 automatic) and work rules for a newly registered instructor.
 */
export async function seedInstructorDefaults(
  client: pg.PoolClient,
  instructorId: string,
): Promise<void> {
  const existingVehicles = await client.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM vehicles WHERE instructor_id = $1',
    [instructorId],
  );
  if (Number(existingVehicles.rows[0]?.count ?? '0') === 0) {
    await client.query(
      `INSERT INTO vehicles (instructor_id, code, label, transmission, is_default_for_transmission, is_active, color)
       VALUES
         ($1, 'RMB 828', 'RMB 828 (Schalter)', 'manual', TRUE, TRUE, '#0f766e'),
         ($1, 'RMB 833', 'RMB 833 (Automatik)', 'automatic', TRUE, TRUE, '#2563eb')`,
      [instructorId],
    );
  }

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
