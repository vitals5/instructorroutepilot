import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  BranchDto,
  ExternalVehicleBusySlot,
  LicenseClass,
  RideCategory,
  TransmissionType,
  VehicleBlockedPeriodDto,
  VehicleBlockerConflictRideDto,
  VehicleBlockType,
  VehicleDto,
  VehicleType,
} from '../types.js';
import {
  addDays,
  berlinLocalToUtcDate,
  getDatesInRange,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
  utcDateToBerlinParts,
} from './dateUtils.js';
import { formatAddress } from './distance.js';
import { normalizeRideCategory } from './rideCounters.js';
import { isEscortPkwVehicleType, isMotorcycleLicenseClass, isPkwVehicleType } from './vehicles.js';

export const VEHICLE_BLOCK_TYPE_LABELS: Record<VehicleBlockType, string> = {
  maintenance: 'Inspektion / Service',
  inspection: 'HU / AU',
  tire_change: 'Reifenwechsel',
  repair: 'Reparatur / Unfall',
  charging: 'E-Auto Ladefenster',
  other: 'Sonstiges',
};

function parseFilterTimestamp(raw: string | undefined, endOfDayIfDate: boolean): string | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const dt = berlinLocalToUtcDate(endOfDayIfDate ? addDays(trimmed, 1) : trimmed, '00:00');
    return dt ? dt.toISOString() : null;
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export async function loadSchoolVehicleBlockedPeriods(
  schoolId: string,
  options?: {
    fromIso?: string;
    toIso?: string;
    vehicleId?: string;
    db?: pg.Pool | pg.PoolClient;
  },
): Promise<VehicleBlockedPeriodDto[]> {
  const db = options?.db ?? getPool();
  const fromTs = parseFilterTimestamp(options?.fromIso, false);
  const toTs = parseFilterTimestamp(options?.toIso, true);
  const vehicleId = options?.vehicleId ?? null;

  const res = await db.query<{
    id: string;
    school_id: string;
    vehicle_id: string;
    vehicle_code: string;
    vehicle_label: string;
    vehicle_type: VehicleType;
    vehicle_color: string;
    block_type: VehicleBlockType;
    start_at: Date | string;
    end_at: Date | string;
    location_branch_id: string | null;
    location_branch_name: string | null;
    location_label: string | null;
    notes: string | null;
    created_by_user_id: string | null;
    created_by_name: string | null;
    created_at: Date | string;
  }>(
    `SELECT vbp.id,
            vbp.school_id,
            vbp.vehicle_id,
            v.code AS vehicle_code,
            v.label AS vehicle_label,
            v.vehicle_type,
            v.color AS vehicle_color,
            vbp.block_type,
            vbp.start_at,
            vbp.end_at,
            vbp.location_branch_id,
            b.name AS location_branch_name,
            vbp.location_label,
            vbp.notes,
            vbp.created_by_user_id,
            u.full_name AS created_by_name,
            vbp.created_at
       FROM vehicle_blocked_periods vbp
       JOIN vehicles v ON v.id = vbp.vehicle_id
       LEFT JOIN branches b ON b.id = vbp.location_branch_id
       LEFT JOIN users u ON u.id = vbp.created_by_user_id
      WHERE vbp.school_id = $1
        AND ($2::uuid IS NULL OR vbp.vehicle_id = $2::uuid)
        AND ($3::timestamptz IS NULL OR vbp.end_at >= $3::timestamptz)
        AND ($4::timestamptz IS NULL OR vbp.start_at <= $4::timestamptz)
      ORDER BY vbp.start_at ASC, v.code ASC`,
    [schoolId, vehicleId, fromTs, toTs],
  );

  return res.rows.map((r) => ({
    id: r.id,
    schoolId: r.school_id,
    vehicleId: r.vehicle_id,
    vehicleCode: r.vehicle_code,
    vehicleLabel: r.vehicle_label,
    vehicleType: r.vehicle_type,
    vehicleColor: r.vehicle_color,
    blockType: r.block_type,
    startAt: new Date(r.start_at).toISOString(),
    endAt: new Date(r.end_at).toISOString(),
    locationBranchId: r.location_branch_id ?? null,
    locationBranchName: r.location_branch_name ?? null,
    locationLabel: r.location_label ?? null,
    notes: r.notes ?? null,
    createdByUserId: r.created_by_user_id ?? null,
    createdByName: r.created_by_name ?? null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export function expandVehicleBlockerToDateWindows(
  blocker: Pick<VehicleBlockedPeriodDto, 'startAt' | 'endAt'>,
  rangeStart?: string,
  rangeEnd?: string,
): Array<{ date: string; startTime: string; endTime: string }> {
  const startDateObj = new Date(blocker.startAt);
  const endDateObj = new Date(blocker.endAt);
  if (
    Number.isNaN(startDateObj.getTime()) ||
    Number.isNaN(endDateObj.getTime()) ||
    endDateObj.getTime() <= startDateObj.getTime()
  ) {
    return [];
  }

  const startParts = utcDateToBerlinParts(startDateObj);
  const endParts = utcDateToBerlinParts(endDateObj);

  const clampedStart =
    rangeStart && rangeStart > startParts.date ? rangeStart : startParts.date;
  const clampedEnd =
    rangeEnd && rangeEnd < endParts.date ? rangeEnd : endParts.date;
  if (clampedEnd < clampedStart) {
    return [];
  }

  const windows: Array<{ date: string; startTime: string; endTime: string }> = [];
  let cursor = clampedStart;
  let guard = 0;
  while (cursor <= clampedEnd && guard < 400) {
    const startTime = cursor === startParts.date ? startParts.time : '00:00';
    const endTime = cursor === endParts.date ? endParts.time : '23:59';
    if (endTime > startTime) {
      windows.push({ date: cursor, startTime, endTime });
    }
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return windows;
}

export function vehicleBlockersToExternalBusySlots(
  blockers: VehicleBlockedPeriodDto[],
  branches: BranchDto[],
  rangeStart?: string,
  rangeEnd?: string,
): ExternalVehicleBusySlot[] {
  const branchById = new Map(branches.map((b) => [b.id, b]));
  const slots: ExternalVehicleBusySlot[] = [];

  for (const blocker of blockers) {
    const branch = blocker.locationBranchId
      ? branchById.get(blocker.locationBranchId)
      : undefined;
    const windows = expandVehicleBlockerToDateWindows(blocker, rangeStart, rangeEnd);
    const typeLabel = VEHICLE_BLOCK_TYPE_LABELS[blocker.blockType] ?? 'Fahrzeug-Blocker';
    const lastKnownLocationLabel = branch
      ? `Filiale ${branch.name}`
      : blocker.locationLabel?.trim() || typeLabel;

    for (const w of windows) {
      slots.push({
        rideId: `blocker:${blocker.id}:${w.date}`,
        schoolId: blocker.schoolId,
        instructorId: 'vehicle_blocker',
        instructorName: typeLabel,
        vehicleId: blocker.vehicleId,
        secondaryVehicleId: null,
        date: w.date,
        startTime: w.startTime,
        endTime: w.endTime,
        pickupBranchId: branch?.id ?? null,
        pickupLat: branch?.lat ?? null,
        pickupLng: branch?.lng ?? null,
        pickupPostalCode: branch?.postalCode,
        dropoffBranchId: branch?.id ?? null,
        dropoffLat: branch?.lat ?? null,
        dropoffLng: branch?.lng ?? null,
        dropoffPostalCode: branch?.postalCode,
        lastKnownLocationLabel,
        blockId: blocker.id,
        blockType: blocker.blockType,
        reason: blocker.blockType,
      });
    }
  }

  return slots;
}

export function isVehicleCompatibleReplacement(params: {
  candidate: VehicleDto;
  blockedVehicle: VehicleDto | undefined;
  licenseClass: LicenseClass;
  isSecondarySlot: boolean;
  category: RideCategory;
}): boolean {
  const { candidate, blockedVehicle, licenseClass, isSecondarySlot } = params;
  if (!candidate.isActive) return false;
  if (blockedVehicle && candidate.id === blockedVehicle.id) return false;

  if (isSecondarySlot) {
    if (isMotorcycleLicenseClass(licenseClass)) {
      return isEscortPkwVehicleType(candidate.vehicleType);
    }
    if (licenseClass === 'BE') {
      return candidate.vehicleType === 'trailer';
    }
    if (blockedVehicle) {
      return candidate.vehicleType === blockedVehicle.vehicleType;
    }
    return false;
  }

  if (isMotorcycleLicenseClass(licenseClass)) {
    return (
      candidate.vehicleType === 'motorcycle' &&
      (candidate.compatibleClasses.length === 0 ||
        candidate.compatibleClasses.includes(licenseClass))
    );
  }

  if (blockedVehicle?.vehicleType === 'trailer') {
    return candidate.vehicleType === 'trailer';
  }

  if (!isPkwVehicleType(candidate.vehicleType)) {
    return false;
  }

  if (licenseClass === 'BE') {
    return (
      candidate.compatibleClasses.length === 0 ||
      candidate.compatibleClasses.includes('BE') ||
      candidate.compatibleClasses.includes('B')
    );
  }

  if (blockedVehicle && isPkwVehicleType(blockedVehicle.vehicleType)) {
    if (candidate.vehicleType !== blockedVehicle.vehicleType) {
      return false;
    }
  }

  return (
    candidate.compatibleClasses.length === 0 ||
    candidate.compatibleClasses.includes(licenseClass)
  );
}

export async function findRidesConflictingWithVehicleBlocker(params: {
  schoolId: string;
  vehicleId: string;
  startAt: string;
  endAt: string;
  excludeBlockerId?: string;
  db?: pg.Pool | pg.PoolClient;
}): Promise<VehicleBlockerConflictRideDto[]> {
  const db = params.db ?? getPool();
  const startDt = new Date(params.startAt);
  const endDt = new Date(params.endAt);
  if (
    Number.isNaN(startDt.getTime()) ||
    Number.isNaN(endDt.getTime()) ||
    endDt.getTime() <= startDt.getTime()
  ) {
    return [];
  }

  const startParts = utcDateToBerlinParts(startDt);
  const endParts = utcDateToBerlinParts(endDt);
  const minDate = addDays(startParts.date, -1);
  const maxDate = addDays(endParts.date, 1);

  const [ridesRes, vehRes, allDatesRidesRes, otherBlockers] = await Promise.all([
    db.query<{
      id: string;
      lesson_date: string;
      start_time: string;
      end_time: string;
      duration_min: number;
      status: VehicleBlockerConflictRideDto['status'];
      category: string | null;
      instructor_id: string;
      instructor_name: string | null;
      student_id: string;
      student_name: string | null;
      license_class: LicenseClass | null;
      vehicle_id: string | null;
      secondary_vehicle_id: string | null;
    }>(
      `SELECT pr.id,
              to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              pr.start_time, pr.end_time, pr.duration_min,
              pr.status, pr.category,
              pr.instructor_id, inst.full_name AS instructor_name,
              pr.student_id, stu.full_name AS student_name, stu.license_class,
              pr.vehicle_id, pr.secondary_vehicle_id
         FROM planned_rides pr
         LEFT JOIN users inst ON inst.id = pr.instructor_id
         LEFT JOIN users stu ON stu.id = pr.student_id
        WHERE (pr.school_id = $1 OR (pr.school_id IS NULL AND pr.instructor_id = $1))
          AND (pr.vehicle_id = $2::uuid OR pr.secondary_vehicle_id = $2::uuid)
          AND pr.lesson_date >= $3::date
          AND pr.lesson_date <= $4::date
          AND pr.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
        ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
      [params.schoolId, params.vehicleId, minDate, maxDate],
    ),
    db.query<{
      id: string;
      school_id: string | null;
      instructor_id: string | null;
      default_instructor_id: string | null;
      code: string;
      label: string;
      vehicle_type: VehicleType;
      transmission: TransmissionType;
      compatible_classes: LicenseClass[] | null;
      home_location: string;
      home_branch_id: string | null;
      used_privately: boolean;
      is_default_for_transmission: boolean;
      is_active: boolean;
      color: string;
    }>(
      `SELECT id, school_id, instructor_id, default_instructor_id, code, label,
              vehicle_type, transmission, compatible_classes, home_location,
              home_branch_id, used_privately, is_default_for_transmission, is_active, color
         FROM vehicles
        WHERE school_id = $1 OR instructor_id = $1
        ORDER BY code ASC`,
      [params.schoolId],
    ),
    db.query<{
      id: string;
      lesson_date: string;
      start_time: string;
      end_time: string;
      vehicle_id: string | null;
      secondary_vehicle_id: string | null;
    }>(
      `SELECT id, to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
              start_time, end_time, vehicle_id, secondary_vehicle_id
         FROM planned_rides
        WHERE (school_id = $1 OR (school_id IS NULL AND instructor_id = $1))
          AND lesson_date >= $2::date
          AND lesson_date <= $3::date
          AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')`,
      [params.schoolId, minDate, maxDate],
    ),
    loadSchoolVehicleBlockedPeriods(params.schoolId, {
      fromIso: minDate,
      toIso: maxDate,
      db,
    }),
  ]);

  const vehicles: VehicleDto[] = vehRes.rows.map((v) => ({
    id: v.id,
    schoolId: v.school_id ?? undefined,
    instructorId: v.instructor_id,
    defaultInstructorId: v.default_instructor_id,
    code: v.code,
    label: v.label,
    vehicleType: v.vehicle_type,
    transmission: v.transmission,
    compatibleClasses: v.compatible_classes ?? [],
    homeLocation: v.home_location,
    homeBranchId: v.home_branch_id,
    usedPrivately: Boolean(v.used_privately),
    isDefaultForTransmission: Boolean(v.is_default_for_transmission),
    isActive: Boolean(v.is_active),
    color: v.color,
  }));
  const blockedVehicle = vehicles.find((v) => v.id === params.vehicleId);

  const blockerStartMs = startDt.getTime();
  const blockerEndMs = endDt.getTime();

  const conflicts: VehicleBlockerConflictRideDto[] = [];
  for (const r of ridesRes.rows) {
    const rideDate = String(r.lesson_date).slice(0, 10);
    const rideStartStr = normalizePgTime(r.start_time);
    const rideEndStr = normalizePgTime(r.end_time);
    const rideStartUtc = berlinLocalToUtcDate(rideDate, rideStartStr);
    const rideEndUtc = berlinLocalToUtcDate(rideDate, rideEndStr);
    if (!rideStartUtc || !rideEndUtc) continue;

    if (
      !(
        rideStartUtc.getTime() < blockerEndMs &&
        blockerStartMs < rideEndUtc.getTime()
      )
    ) {
      continue;
    }

    const rStartMin = timeToMinutes(rideStartStr);
    const rEndMin = timeToMinutes(rideEndStr);
    const licenseClass: LicenseClass = r.license_class ?? 'B';
    const category = normalizeRideCategory(r.category);
    const isSecondaryBlocked =
      r.secondary_vehicle_id === params.vehicleId && r.vehicle_id !== params.vehicleId;

    const busyIdsAtRide = new Set<string>();
    for (const ex of allDatesRidesRes.rows) {
      if (ex.id === r.id) continue;
      if (String(ex.lesson_date).slice(0, 10) !== rideDate) continue;
      const exStartMin = timeToMinutes(normalizePgTime(ex.start_time));
      const exEndMin = timeToMinutes(normalizePgTime(ex.end_time));
      if (!rangesOverlap(rStartMin, rEndMin, exStartMin, exEndMin)) continue;
      if (ex.vehicle_id) busyIdsAtRide.add(ex.vehicle_id);
      if (ex.secondary_vehicle_id) busyIdsAtRide.add(ex.secondary_vehicle_id);
    }

    for (const blk of otherBlockers) {
      if (params.excludeBlockerId && blk.id === params.excludeBlockerId) continue;
      const bStart = new Date(blk.startAt).getTime();
      const bEnd = new Date(blk.endAt).getTime();
      if (bStart < rideEndUtc.getTime() && rideStartUtc.getTime() < bEnd) {
        busyIdsAtRide.add(blk.vehicleId);
      }
    }

    const compatibleReplacementVehicles = vehicles
      .filter(
        (cand) =>
          cand.id !== params.vehicleId &&
          cand.id !== r.vehicle_id &&
          cand.id !== r.secondary_vehicle_id &&
          !busyIdsAtRide.has(cand.id) &&
          isVehicleCompatibleReplacement({
            candidate: cand,
            blockedVehicle,
            licenseClass,
            isSecondarySlot: isSecondaryBlocked,
            category,
          }),
      )
      .sort((a, b) => {
        const aDefaultInst = a.defaultInstructorId === r.instructor_id ? 0 : 1;
        const bDefaultInst = b.defaultInstructorId === r.instructor_id ? 0 : 1;
        if (aDefaultInst !== bDefaultInst) return aDefaultInst - bDefaultInst;
        const aSameTx = blockedVehicle && a.transmission === blockedVehicle.transmission ? 0 : 1;
        const bSameTx = blockedVehicle && b.transmission === blockedVehicle.transmission ? 0 : 1;
        if (aSameTx !== bSameTx) return aSameTx - bSameTx;
        return a.code.localeCompare(b.code);
      })
      .map((cand) => ({
        id: cand.id,
        code: cand.code,
        label: cand.label,
        vehicleType: cand.vehicleType,
        transmission: cand.transmission,
      }));

    conflicts.push({
      rideId: r.id,
      date: rideDate,
      startTime: rideStartStr,
      endTime: rideEndStr,
      durationMin: r.duration_min,
      status: r.status,
      category,
      instructorId: r.instructor_id,
      instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
      studentId: r.student_id,
      studentName: r.student_name?.trim() || 'Fahrschüler',
      licenseClass,
      vehicleId: r.vehicle_id,
      secondaryVehicleId: r.secondary_vehicle_id,
      isSecondaryVehicleBlocked: isSecondaryBlocked,
      compatibleReplacementVehicles,
    });
  }

  return conflicts;
}

export function formatBlockerLocationLabel(
  branch: BranchDto | undefined,
  locationLabel: string | null | undefined,
): string | null {
  if (branch) {
    const addr = formatAddress({
      street: branch.street,
      postalCode: branch.postalCode,
      city: branch.city,
    });
    return addr ? `Filiale ${branch.name} (${addr})` : `Filiale ${branch.name}`;
  }
  return locationLabel?.trim() || null;
}

export function buildDatesCoveringTimestamps(startAt: string, endAt: string): string[] {
  const s = new Date(startAt);
  const e = new Date(endAt);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return [];
  return getDatesInRange(utcDateToBerlinParts(s).date, utcDateToBerlinParts(e).date);
}
