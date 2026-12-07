import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  BranchDto,
  ExternalVehicleBusySlot,
  LicenseClass,
  LessonStatus,
  RideCategory,
  SpecialLocationDto,
  VehicleAvailabilityConflictRideDto,
  VehicleAvailabilityMode,
  VehicleAvailabilityRuleDto,
  VehicleAvailabilityRuleKind,
  VehicleDto,
  VehicleType,
} from '../types.js';
import {
  addDays,
  getDatesInRange,
  getIsoWeekNumber,
  getWeekdayNumber,
  minutesToTime,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
  todayBerlinIso,
} from './dateUtils.js';

export interface ResolvedVehicleAllowedWindow {
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
  instructorId: string | null;
  instructorName: string | null;
  handoverBranchId: string | null;
  handoverBranchName: string | null;
  handoverSpecialLocationId: string | null;
  handoverSpecialLocationName: string | null;
  handoverLocationLabel: string | null;
  notes: string | null;
  ruleId: string;
  ruleKind: VehicleAvailabilityRuleKind | 'unrestricted';
}

export interface ComputedUnavailableWindow {
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
  reason: 'assigned_to_colleague' | 'explicit_deny' | 'unassigned_window';
  assignedInstructorId: string | null;
  assignedInstructorName: string | null;
  handoverBranchId: string | null;
  handoverSpecialLocationId: string | null;
  handoverLocationLabel: string | null;
  ruleId: string | null;
}

export interface VehicleSlotAvailabilityResult {
  available: boolean;
  reason: 'assigned_to_colleague' | 'explicit_deny' | 'unassigned_window' | null;
  assignedInstructorName: string | null;
  handoverBranchId: string | null;
  handoverSpecialLocationId: string | null;
  handoverLocationLabel: string | null;
  nextAvailableDate: string | null;
  nextAvailableIsoWeek: number | null;
  nextAvailableStartTime: string | null;
  nextAvailableEndTime: string | null;
}

interface RawAvailabilityRuleRow {
  id: string;
  school_id: string;
  vehicle_id: string;
  vehicle_code: string | null;
  vehicle_label: string | null;
  vehicle_type: VehicleType | null;
  vehicle_color: string | null;
  instructor_id: string | null;
  instructor_name: string | null;
  rule_kind: VehicleAvailabilityRuleKind;
  recurrence_interval_weeks: number;
  anchor_date: string | Date | null;
  weekdays: number[] | null;
  specific_date: string | Date | null;
  start_time: string;
  end_time: string;
  handover_branch_id: string | null;
  handover_branch_name: string | null;
  handover_special_location_id: string | null;
  handover_special_location_name: string | null;
  handover_location_label: string | null;
  notes: string | null;
  created_by_user_id: string | null;
  created_by_name: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

function normalizeDateColumn(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(val).trim();
  return str ? str.slice(0, 10) : null;
}

function mapRawRowToDto(r: RawAvailabilityRuleRow): VehicleAvailabilityRuleDto {
  return {
    id: r.id,
    schoolId: r.school_id,
    vehicleId: r.vehicle_id,
    vehicleCode: r.vehicle_code ?? undefined,
    vehicleLabel: r.vehicle_label ?? undefined,
    vehicleType: r.vehicle_type ?? undefined,
    vehicleColor: r.vehicle_color ?? undefined,
    instructorId: r.instructor_id ?? null,
    instructorName: r.instructor_name ?? null,
    ruleKind: r.rule_kind,
    recurrenceIntervalWeeks: Number(r.recurrence_interval_weeks ?? 1),
    anchorDate: normalizeDateColumn(r.anchor_date),
    weekdays: Array.isArray(r.weekdays) ? r.weekdays.map(Number).filter((n) => n >= 1 && n <= 7) : [],
    specificDate: normalizeDateColumn(r.specific_date),
    startTime: normalizePgTime(String(r.start_time)),
    endTime: normalizePgTime(String(r.end_time)),
    handoverBranchId: r.handover_branch_id ?? null,
    handoverBranchName: r.handover_branch_name ?? null,
    handoverSpecialLocationId: r.handover_special_location_id ?? null,
    handoverSpecialLocationName: r.handover_special_location_name ?? null,
    handoverLocationLabel: r.handover_location_label ?? null,
    notes: r.notes ?? null,
    createdByUserId: r.created_by_user_id ?? null,
    createdByName: r.created_by_name ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

/**
 * Computes UTC midnight milliseconds of the Monday of the ISO week containing `isoDate`.
 * Strictly uses Date.UTC calendar coordinates to avoid DST hour-offset drift.
 */
export function getMondayUtcMs(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utcDay = Date.UTC(y, m - 1, d);
  const weekdayNum = getWeekdayNumber(isoDate);
  return utcDay - (weekdayNum - 1) * 86_400_000;
}

export function getMondayIsoOfWeek(isoDate: string): string {
  const dt = new Date(getMondayUtcMs(isoDate));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function doesRecurringRuleMatchDate(
  rule: Pick<
    VehicleAvailabilityRuleDto,
    'ruleKind' | 'weekdays' | 'recurrenceIntervalWeeks' | 'anchorDate' | 'createdAt'
  >,
  dateIso: string,
): boolean {
  if (rule.ruleKind !== 'recurring_pattern') return false;
  const weekdayNum = getWeekdayNumber(dateIso);
  if (!Array.isArray(rule.weekdays) || !rule.weekdays.includes(weekdayNum)) {
    return false;
  }
  const interval = Math.max(1, Math.min(8, Math.round(rule.recurrenceIntervalWeeks || 1)));
  if (interval <= 1) return true;

  const fallbackAnchor = rule.createdAt ? rule.createdAt.slice(0, 10) : dateIso;
  const anchor = rule.anchorDate || fallbackAnchor;
  const weekDiff = Math.round(
    (getMondayUtcMs(dateIso) - getMondayUtcMs(anchor)) / (7 * 86_400_000),
  );
  const mod = ((weekDiff % interval) + interval) % interval;
  return mod === 0;
}

function toInternalEndMin(hhmm: string): number {
  const mins = timeToMinutes(normalizePgTime(hhmm));
  return mins >= 23 * 60 + 59 ? 1440 : mins;
}

function formatRangeTime(min: number, isEnd: boolean): string {
  if (isEnd && min >= 1439) return '23:59';
  return minutesToTime(Math.max(0, Math.min(1439, min)));
}

function subtractRangeFromAllowed(
  intervals: ResolvedVehicleAllowedWindow[],
  denyStart: number,
  denyEnd: number,
): ResolvedVehicleAllowedWindow[] {
  if (denyEnd <= denyStart) return intervals;
  const out: ResolvedVehicleAllowedWindow[] = [];
  for (const item of intervals) {
    if (denyEnd <= item.startMin || denyStart >= item.endMin) {
      out.push(item);
      continue;
    }
    if (denyStart > item.startMin) {
      out.push({
        ...item,
        endMin: denyStart,
        endTime: formatRangeTime(denyStart, true),
      });
    }
    if (denyEnd < item.endMin) {
      out.push({
        ...item,
        startMin: denyEnd,
        startTime: formatRangeTime(denyEnd, false),
      });
    }
  }
  return out;
}

function mergeSpanIntervals(
  spans: Array<{ startMin: number; endMin: number }>,
): Array<{ startMin: number; endMin: number }> {
  if (spans.length === 0) return [];
  const sorted = [...spans]
    .filter((s) => s.endMin > s.startMin)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  if (sorted.length === 0) return [];
  const merged: Array<{ startMin: number; endMin: number }> = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i];
    const last = merged[merged.length - 1];
    if (cur.startMin <= last.endMin) {
      last.endMin = Math.max(last.endMin, cur.endMin);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function ruleToWindow(rule: VehicleAvailabilityRuleDto): ResolvedVehicleAllowedWindow | null {
  const startMin = timeToMinutes(rule.startTime);
  const endMin = toInternalEndMin(rule.endTime);
  if (endMin <= startMin) return null;
  return {
    startMin,
    endMin,
    startTime: formatRangeTime(startMin, false),
    endTime: formatRangeTime(endMin, true),
    instructorId: rule.instructorId,
    instructorName: rule.instructorName ?? null,
    handoverBranchId: rule.handoverBranchId ?? null,
    handoverBranchName: rule.handoverBranchName ?? null,
    handoverSpecialLocationId: rule.handoverSpecialLocationId ?? null,
    handoverSpecialLocationName: rule.handoverSpecialLocationName ?? null,
    handoverLocationLabel: rule.handoverLocationLabel ?? null,
    notes: rule.notes ?? null,
    ruleId: rule.id,
    ruleKind: rule.ruleKind,
  };
}

/**
 * Precedence on a specific date for `(vehicle, instructorId)`:
 * 1. Matching `recurring_pattern` rules form the base allowed windows.
 * 2. Matching `date_override_deny` rules subtract/split recurring windows.
 * 3. Matching `date_override_allow` rules union onto the remaining windows
 *    (minus school-wide denies `instructorId === null`).
 */
export function getEffectiveVehicleAllowedWindowsForDate(params: {
  vehicle: Pick<VehicleDto, 'id' | 'availabilityMode'>;
  rules: VehicleAvailabilityRuleDto[];
  instructorId: string;
  dateIso: string;
}): ResolvedVehicleAllowedWindow[] {
  const { vehicle, rules, instructorId, dateIso } = params;
  if (vehicle.availabilityMode !== 'scheduled_windows') {
    return [
      {
        startMin: 0,
        endMin: 1440,
        startTime: '00:00',
        endTime: '23:59',
        instructorId,
        instructorName: null,
        handoverBranchId: null,
        handoverBranchName: null,
        handoverSpecialLocationId: null,
        handoverSpecialLocationName: null,
        handoverLocationLabel: null,
        notes: null,
        ruleId: 'unrestricted',
        ruleKind: 'unrestricted',
      },
    ];
  }

  const vehicleRules = rules.filter((r) => r.vehicleId === vehicle.id);

  let baseWindows: ResolvedVehicleAllowedWindow[] = [];
  for (const rule of vehicleRules) {
    if (
      rule.ruleKind === 'recurring_pattern' &&
      (rule.instructorId === null || rule.instructorId === instructorId) &&
      doesRecurringRuleMatchDate(rule, dateIso)
    ) {
      const win = ruleToWindow(rule);
      if (win) baseWindows.push(win);
    }
  }

  const matchingDenies = vehicleRules.filter(
    (r) =>
      r.ruleKind === 'date_override_deny' &&
      r.specificDate === dateIso &&
      (r.instructorId === null || r.instructorId === instructorId),
  );
  for (const deny of matchingDenies) {
    baseWindows = subtractRangeFromAllowed(
      baseWindows,
      timeToMinutes(deny.startTime),
      toInternalEndMin(deny.endTime),
    );
  }

  let allowWindows: ResolvedVehicleAllowedWindow[] = [];
  for (const rule of vehicleRules) {
    if (
      rule.ruleKind === 'date_override_allow' &&
      rule.specificDate === dateIso &&
      (rule.instructorId === null || rule.instructorId === instructorId)
    ) {
      const win = ruleToWindow(rule);
      if (win) allowWindows.push(win);
    }
  }

  // Global denies (`instructorId === null`) subtract from allow overrides too
  for (const deny of matchingDenies) {
    if (deny.instructorId === null) {
      allowWindows = subtractRangeFromAllowed(
        allowWindows,
        timeToMinutes(deny.startTime),
        toInternalEndMin(deny.endTime),
      );
    }
  }

  return [...baseWindows, ...allowWindows].sort(
    (a, b) => a.startMin - b.startMin || a.endMin - b.endMin,
  );
}

function findOtherAssignedInstructorForRange(params: {
  vehicle: Pick<VehicleDto, 'id' | 'availabilityMode'>;
  rules: VehicleAvailabilityRuleDto[];
  excludeInstructorId: string;
  dateIso: string;
  startMin: number;
  endMin: number;
}): {
  instructorId: string;
  instructorName: string | null;
  handoverBranchId: string | null;
  handoverSpecialLocationId: string | null;
  handoverLocationLabel: string | null;
  ruleId: string | null;
} | null {
  const { vehicle, rules, excludeInstructorId, dateIso, startMin, endMin } = params;
  const candidateIds = new Set<string>();
  for (const r of rules) {
    if (r.vehicleId === vehicle.id && r.instructorId && r.instructorId !== excludeInstructorId) {
      candidateIds.add(r.instructorId);
    }
  }

  for (const otherId of candidateIds) {
    const otherWins = getEffectiveVehicleAllowedWindowsForDate({
      vehicle,
      rules,
      instructorId: otherId,
      dateIso,
    });
    const overlap = otherWins.find((w) => rangesOverlap(startMin, endMin, w.startMin, w.endMin));
    if (overlap) {
      const namedRule = rules.find(
        (r) => r.vehicleId === vehicle.id && r.instructorId === otherId && r.instructorName,
      );
      return {
        instructorId: otherId,
        instructorName: overlap.instructorName ?? namedRule?.instructorName ?? null,
        handoverBranchId: overlap.handoverBranchId ?? null,
        handoverSpecialLocationId: overlap.handoverSpecialLocationId ?? null,
        handoverLocationLabel: overlap.handoverLocationLabel ?? null,
        ruleId: overlap.ruleId ?? null,
      };
    }
  }
  return null;
}

export function computeVehicleUnavailableWindowsForDate(params: {
  vehicle: Pick<VehicleDto, 'id' | 'availabilityMode'>;
  rules: VehicleAvailabilityRuleDto[];
  instructorId: string;
  dateIso: string;
}): ComputedUnavailableWindow[] {
  const { vehicle, rules, instructorId, dateIso } = params;
  if (vehicle.availabilityMode !== 'scheduled_windows') {
    return [];
  }

  const allowed = getEffectiveVehicleAllowedWindowsForDate(params);
  const mergedAllowed = mergeSpanIntervals(allowed);

  const gaps: Array<{ startMin: number; endMin: number }> = [];
  let cursor = 0;
  for (const span of mergedAllowed) {
    if (span.startMin > cursor) {
      gaps.push({ startMin: cursor, endMin: span.startMin });
    }
    cursor = Math.max(cursor, span.endMin);
  }
  if (cursor < 1440) {
    gaps.push({ startMin: cursor, endMin: 1440 });
  }

  const deniesOnDate = rules.filter(
    (r) =>
      r.vehicleId === vehicle.id &&
      r.ruleKind === 'date_override_deny' &&
      r.specificDate === dateIso &&
      (r.instructorId === null || r.instructorId === instructorId),
  );

  const result: ComputedUnavailableWindow[] = [];
  for (const gap of gaps) {
    if (gap.startMin >= 1439 || gap.endMin - gap.startMin < 1) continue;
    const other = findOtherAssignedInstructorForRange({
      vehicle,
      rules,
      excludeInstructorId: instructorId,
      dateIso,
      startMin: gap.startMin,
      endMin: gap.endMin,
    });
    const denyMatch = deniesOnDate.find((d) =>
      rangesOverlap(gap.startMin, gap.endMin, timeToMinutes(d.startTime), toInternalEndMin(d.endTime)),
    );
    const reason: ComputedUnavailableWindow['reason'] = other
      ? 'assigned_to_colleague'
      : denyMatch
        ? 'explicit_deny'
        : 'unassigned_window';

    // Pick adjacent allowed window handover if available so location hint propagates cleanly
    const adjacentAllowed = allowed.find(
      (a) => a.startMin === gap.endMin || a.endMin === gap.startMin,
    );

    result.push({
      startMin: gap.startMin,
      endMin: gap.endMin,
      startTime: formatRangeTime(gap.startMin, false),
      endTime: formatRangeTime(gap.endMin, true),
      reason,
      assignedInstructorId: other?.instructorId ?? null,
      assignedInstructorName: other?.instructorName ?? null,
      handoverBranchId:
        adjacentAllowed?.handoverBranchId ?? other?.handoverBranchId ?? denyMatch?.handoverBranchId ?? null,
      handoverSpecialLocationId:
        adjacentAllowed?.handoverSpecialLocationId ??
        other?.handoverSpecialLocationId ??
        denyMatch?.handoverSpecialLocationId ??
        null,
      handoverLocationLabel:
        adjacentAllowed?.handoverLocationLabel ??
        other?.handoverLocationLabel ??
        denyMatch?.handoverLocationLabel ??
        null,
      ruleId: other?.ruleId ?? denyMatch?.id ?? null,
    });
  }
  return result;
}

export function findNextAvailableDateForVehicle(params: {
  vehicle: Pick<VehicleDto, 'id' | 'availabilityMode'>;
  rules: VehicleAvailabilityRuleDto[];
  instructorId: string;
  afterDateIso: string;
  maxDays?: number;
}): {
  date: string;
  isoWeek: number;
  startTime: string;
  endTime: string;
} | null {
  const { vehicle, rules, instructorId, afterDateIso } = params;
  const maxDays = Math.max(1, Math.min(90, params.maxDays ?? 56));
  if (vehicle.availabilityMode !== 'scheduled_windows') {
    const nextDate = addDays(afterDateIso, 1);
    return {
      date: nextDate,
      isoWeek: getIsoWeekNumber(nextDate),
      startTime: '00:00',
      endTime: '23:59',
    };
  }

  for (let offset = 1; offset <= maxDays; offset += 1) {
    const dateIso = addDays(afterDateIso, offset);
    const allowed = getEffectiveVehicleAllowedWindowsForDate({
      vehicle,
      rules,
      instructorId,
      dateIso,
    });
    if (allowed.length > 0) {
      return {
        date: dateIso,
        isoWeek: getIsoWeekNumber(dateIso),
        startTime: allowed[0].startTime,
        endTime: allowed[0].endTime,
      };
    }
  }
  return null;
}

export function checkVehicleSlotAvailability(params: {
  vehicle: Pick<VehicleDto, 'id' | 'availabilityMode'> | null | undefined;
  rules: VehicleAvailabilityRuleDto[];
  instructorId: string;
  dateIso: string;
  startTime: string;
  endTime: string;
}): VehicleSlotAvailabilityResult {
  const { vehicle, rules, instructorId, dateIso, startTime, endTime } = params;
  if (!vehicle || vehicle.availabilityMode !== 'scheduled_windows') {
    return {
      available: true,
      reason: null,
      assignedInstructorName: null,
      handoverBranchId: null,
      handoverSpecialLocationId: null,
      handoverLocationLabel: null,
      nextAvailableDate: null,
      nextAvailableIsoWeek: null,
      nextAvailableStartTime: null,
      nextAvailableEndTime: null,
    };
  }

  const reqStartMin = timeToMinutes(startTime);
  const reqEndMin = toInternalEndMin(endTime);
  const allowed = getEffectiveVehicleAllowedWindowsForDate({
    vehicle,
    rules,
    instructorId,
    dateIso,
  });
  const merged = mergeSpanIntervals(allowed);
  const covered = merged.some((m) => m.startMin <= reqStartMin && m.endMin >= reqEndMin);

  if (covered) {
    const matchedWin = allowed.find(
      (a) => a.startMin <= reqStartMin && a.endMin >= reqEndMin,
    ) ?? allowed.find((a) => rangesOverlap(reqStartMin, reqEndMin, a.startMin, a.endMin));
    return {
      available: true,
      reason: null,
      assignedInstructorName: null,
      handoverBranchId: matchedWin?.handoverBranchId ?? null,
      handoverSpecialLocationId: matchedWin?.handoverSpecialLocationId ?? null,
      handoverLocationLabel: matchedWin?.handoverLocationLabel ?? null,
      nextAvailableDate: null,
      nextAvailableIsoWeek: null,
      nextAvailableStartTime: null,
      nextAvailableEndTime: null,
    };
  }

  const other = findOtherAssignedInstructorForRange({
    vehicle,
    rules,
    excludeInstructorId: instructorId,
    dateIso,
    startMin: reqStartMin,
    endMin: reqEndMin,
  });
  const hasDeny = rules.some(
    (r) =>
      r.vehicleId === vehicle.id &&
      r.ruleKind === 'date_override_deny' &&
      r.specificDate === dateIso &&
      (r.instructorId === null || r.instructorId === instructorId) &&
      rangesOverlap(reqStartMin, reqEndMin, timeToMinutes(r.startTime), toInternalEndMin(r.endTime)),
  );
  const nextAvail = findNextAvailableDateForVehicle({
    vehicle,
    rules,
    instructorId,
    afterDateIso: dateIso,
  });

  return {
    available: false,
    reason: other ? 'assigned_to_colleague' : hasDeny ? 'explicit_deny' : 'unassigned_window',
    assignedInstructorName: other?.instructorName ?? null,
    handoverBranchId: other?.handoverBranchId ?? null,
    handoverSpecialLocationId: other?.handoverSpecialLocationId ?? null,
    handoverLocationLabel: other?.handoverLocationLabel ?? null,
    nextAvailableDate: nextAvail?.date ?? null,
    nextAvailableIsoWeek: nextAvail?.isoWeek ?? null,
    nextAvailableStartTime: nextAvail?.startTime ?? null,
    nextAvailableEndTime: nextAvail?.endTime ?? null,
  };
}

export function getVehicleAllowedWindowsForRange(params: {
  vehicles: VehicleDto[];
  rules: VehicleAvailabilityRuleDto[];
  instructorId: string;
  rangeStart: string;
  rangeEnd: string;
}): Array<{
  vehicleId: string;
  date: string;
  startTime: string;
  endTime: string;
  handoverBranchId: string | null;
  handoverSpecialLocationId: string | null;
  handoverLocationLabel: string | null;
}> {
  const { vehicles, rules, instructorId, rangeStart, rangeEnd } = params;
  const dates = getDatesInRange(rangeStart, rangeEnd);
  const result: Array<{
    vehicleId: string;
    date: string;
    startTime: string;
    endTime: string;
    handoverBranchId: string | null;
    handoverSpecialLocationId: string | null;
    handoverLocationLabel: string | null;
  }> = [];

  for (const vehicle of vehicles) {
    if (!vehicle.isActive || vehicle.availabilityMode !== 'scheduled_windows') continue;
    for (const dateIso of dates) {
      const wins = getEffectiveVehicleAllowedWindowsForDate({
        vehicle,
        rules,
        instructorId,
        dateIso,
      });
      for (const w of wins) {
        result.push({
          vehicleId: vehicle.id,
          date: dateIso,
          startTime: w.startTime,
          endTime: w.endTime,
          handoverBranchId: w.handoverBranchId,
          handoverSpecialLocationId: w.handoverSpecialLocationId,
          handoverLocationLabel: w.handoverLocationLabel,
        });
      }
    }
  }
  return result;
}

export function vehicleAvailabilityToExternalBusySlots(params: {
  vehicles: VehicleDto[];
  rules: VehicleAvailabilityRuleDto[];
  instructorId: string;
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  rangeStart: string;
  rangeEnd: string;
}): ExternalVehicleBusySlot[] {
  const { vehicles, rules, instructorId, branches, specialLocations = [], rangeStart, rangeEnd } = params;
  const dates = getDatesInRange(rangeStart, rangeEnd);
  if (dates.length === 0) return [];

  const branchById = new Map(branches.map((b) => [b.id, b]));
  const specialById = new Map(specialLocations.map((s) => [s.id, s]));
  const slots: ExternalVehicleBusySlot[] = [];

  for (const vehicle of vehicles) {
    if (vehicle.availabilityMode !== 'scheduled_windows') continue;

    for (const dateIso of dates) {
      const unavail = computeVehicleUnavailableWindowsForDate({
        vehicle,
        rules,
        instructorId,
        dateIso,
      });
      for (const u of unavail) {
        const hasExplicitHandover = Boolean(
          u.handoverSpecialLocationId || u.handoverBranchId,
        );
        const handoverSpecial = u.handoverSpecialLocationId
          ? specialById.get(u.handoverSpecialLocationId)
          : undefined;
        const handoverBranch = u.handoverBranchId
          ? branchById.get(u.handoverBranchId)
          : undefined;

        const explicitLat = handoverSpecial?.latitude ?? handoverBranch?.lat ?? null;
        const explicitLng = handoverSpecial?.longitude ?? handoverBranch?.lng ?? null;
        const explicitPostalCode = handoverSpecial?.postalCode ?? handoverBranch?.postalCode;
        const explicitBranchId = handoverBranch?.id ?? null;

        const locationLabel =
          u.handoverLocationLabel?.trim() ||
          handoverSpecial?.label ||
          (handoverBranch ? `Filiale ${handoverBranch.name}` : '') ||
          (u.assignedInstructorName ? `bei ${u.assignedInstructorName}` : 'Nicht zugewiesen');

        const attachPickupHandover = hasExplicitHandover && u.startMin > 0;
        const attachDropoffHandover = hasExplicitHandover && u.endMin < 1440;

        slots.push({
          rideId: `vehavail:${vehicle.id}:${dateIso}:${u.startTime}-${u.endTime}`,
          schoolId: vehicle.schoolId ?? '',
          instructorId: 'vehicle_availability',
          instructorName: u.assignedInstructorName
            ? `bei ${u.assignedInstructorName}`
            : 'Nicht zugewiesen',
          vehicleId: vehicle.id,
          secondaryVehicleId: null,
          date: dateIso,
          startTime: u.startTime,
          endTime: u.endTime,
          pickupBranchId: attachPickupHandover ? explicitBranchId : null,
          pickupLat: attachPickupHandover ? explicitLat : null,
          pickupLng: attachPickupHandover ? explicitLng : null,
          pickupPostalCode: attachPickupHandover ? explicitPostalCode : undefined,
          dropoffBranchId: attachDropoffHandover ? explicitBranchId : null,
          dropoffLat: attachDropoffHandover ? explicitLat : null,
          dropoffLng: attachDropoffHandover ? explicitLng : null,
          dropoffPostalCode: attachDropoffHandover ? explicitPostalCode : undefined,
          lastKnownLocationLabel: locationLabel,
          blockId: null,
          blockType: null,
          availabilityRuleId: u.ruleId ?? 'scheduled_windows',
          assignedInstructorName: u.assignedInstructorName ?? null,
          reason: 'assigned_to_colleague',
        });
      }
    }
  }

  return slots;
}

export async function loadSchoolVehicleAvailabilityRules(
  schoolId: string,
  opts?: {
    vehicleId?: string;
    instructorId?: string;
    db?: pg.Pool | pg.PoolClient;
  },
): Promise<VehicleAvailabilityRuleDto[]> {
  if (!schoolId) return [];
  const db = opts?.db ?? getPool();
  const res = await db.query<RawAvailabilityRuleRow>(
    `SELECT r.id,
            r.school_id,
            r.vehicle_id,
            v.code AS vehicle_code,
            v.label AS vehicle_label,
            v.vehicle_type,
            v.color AS vehicle_color,
            r.instructor_id,
            inst.full_name AS instructor_name,
            r.rule_kind,
            r.recurrence_interval_weeks,
            to_char(r.anchor_date, 'YYYY-MM-DD') AS anchor_date,
            r.weekdays,
            to_char(r.specific_date, 'YYYY-MM-DD') AS specific_date,
            r.start_time,
            r.end_time,
            r.handover_branch_id,
            b.name AS handover_branch_name,
            r.handover_special_location_id,
            sl.label AS handover_special_location_name,
            r.handover_location_label,
            r.notes,
            r.created_by_user_id,
            cu.full_name AS created_by_name,
            r.created_at,
            r.updated_at
       FROM vehicle_availability_rules r
       JOIN vehicles v ON v.id = r.vehicle_id
       LEFT JOIN users inst ON inst.id = r.instructor_id
       LEFT JOIN branches b ON b.id = r.handover_branch_id
       LEFT JOIN special_locations sl ON sl.id = r.handover_special_location_id
       LEFT JOIN users cu ON cu.id = r.created_by_user_id
      WHERE r.school_id = $1
        AND ($2::uuid IS NULL OR r.vehicle_id = $2::uuid)
        AND ($3::uuid IS NULL OR r.instructor_id = $3::uuid OR r.instructor_id IS NULL)
      ORDER BY v.code ASC,
               CASE r.rule_kind
                 WHEN 'recurring_pattern' THEN 1
                 WHEN 'date_override_deny' THEN 2
                 ELSE 3
               END ASC,
               r.specific_date ASC NULLS LAST,
               r.start_time ASC,
               r.created_at ASC`,
    [schoolId, opts?.vehicleId ?? null, opts?.instructorId ?? null],
  );

  return res.rows.map(mapRawRowToDto);
}

export async function findRidesConflictingWithAvailabilityChange(params: {
  schoolId: string;
  vehicleId: string;
  availabilityMode: VehicleAvailabilityMode;
  rules: VehicleAvailabilityRuleDto[];
  rangeStart?: string;
  rangeEnd?: string;
  db?: pg.Pool | pg.PoolClient;
}): Promise<VehicleAvailabilityConflictRideDto[]> {
  if (params.availabilityMode !== 'scheduled_windows') {
    return [];
  }
  const db = params.db ?? getPool();
  const minDate = params.rangeStart || todayBerlinIso();
  const maxDate = params.rangeEnd || addDays(minDate, 84);

  const ridesRes = await db.query<{
    id: string;
    lesson_date: string | Date;
    start_time: string;
    end_time: string;
    duration_min: number;
    status: LessonStatus;
    category: RideCategory | null;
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
            pr.start_time,
            pr.end_time,
            pr.duration_min,
            pr.status,
            pr.category,
            pr.instructor_id,
            inst.full_name AS instructor_name,
            pr.student_id,
            stu.full_name AS student_name,
            stu.license_class,
            pr.vehicle_id,
            pr.secondary_vehicle_id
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
  );

  const conflicts: VehicleAvailabilityConflictRideDto[] = [];
  const syntheticVehicle: Pick<VehicleDto, 'id' | 'availabilityMode'> = {
    id: params.vehicleId,
    availabilityMode: params.availabilityMode,
  };

  for (const r of ridesRes.rows) {
    const dateIso = normalizeDateColumn(r.lesson_date) ?? '';
    if (!dateIso) continue;
    const startTime = normalizePgTime(String(r.start_time));
    const endTime = normalizePgTime(String(r.end_time));
    const check = checkVehicleSlotAvailability({
      vehicle: syntheticVehicle,
      rules: params.rules,
      instructorId: r.instructor_id,
      dateIso,
      startTime,
      endTime,
    });
    if (!check.available && check.reason) {
      conflicts.push({
        rideId: r.id,
        date: dateIso,
        startTime,
        endTime,
        durationMin: Number(r.duration_min ?? 45),
        status: r.status,
        category: r.category ?? 'regular',
        instructorId: r.instructor_id,
        instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
        studentId: r.student_id,
        studentName: r.student_name?.trim() || 'Fahrschüler',
        licenseClass: r.license_class ?? 'B',
        vehicleId: r.vehicle_id,
        secondaryVehicleId: r.secondary_vehicle_id,
        conflictReason: check.reason,
      });
    }
  }
  return conflicts;
}
