import type {
  VehicleAvailabilityRuleDto,
  VehicleAvailabilityRuleKind,
  VehicleDto,
} from '../types/api';
import {
  addDays,
  formatDateDe,
  getIsoWeekNumber,
  getWeekdayNumber,
  minutesToTime,
  NUM_TO_WEEKDAY,
  timeToMinutes,
  WEEKDAY_LABELS_SHORT,
} from './dateUtils';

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
  const mins = timeToMinutes(hhmm);
  return mins >= 23 * 60 + 59 ? 1440 : mins;
}

function formatRangeTime(min: number, isEnd: boolean): string {
  if (isEnd && min >= 1439) return '23:59';
  return minutesToTime(Math.max(0, Math.min(1439, min)));
}

function rangesOverlapMin(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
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
    const overlap = otherWins.find((w) => rangesOverlapMin(startMin, endMin, w.startMin, w.endMin));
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
      rangesOverlapMin(
        gap.startMin,
        gap.endMin,
        timeToMinutes(d.startTime),
        toInternalEndMin(d.endTime),
      ),
    );
    const reason: ComputedUnavailableWindow['reason'] = other
      ? 'assigned_to_colleague'
      : denyMatch
        ? 'explicit_deny'
        : 'unassigned_window';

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
        adjacentAllowed?.handoverBranchId ??
        other?.handoverBranchId ??
        denyMatch?.handoverBranchId ??
        null,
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
    const matchedWin =
      allowed.find((a) => a.startMin <= reqStartMin && a.endMin >= reqEndMin) ??
      allowed.find((a) => rangesOverlapMin(reqStartMin, reqEndMin, a.startMin, a.endMin));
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
      rangesOverlapMin(
        reqStartMin,
        reqEndMin,
        timeToMinutes(r.startTime),
        toInternalEndMin(r.endTime),
      ),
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

export function previewRecurringRuleWeeks(
  anchorDateIso: string,
  intervalWeeks: number,
  count = 4,
): Array<{ mondayIso: string; isoWeek: number; sundayIso: string }> {
  const interval = Math.max(1, Math.min(8, Math.round(intervalWeeks || 1)));
  const anchorMonday = getMondayIsoOfWeek(anchorDateIso);
  const out: Array<{ mondayIso: string; isoWeek: number; sundayIso: string }> = [];
  for (let i = 0; i < count; i += 1) {
    const mondayIso = addDays(anchorMonday, i * interval * 7);
    out.push({
      mondayIso,
      isoWeek: getIsoWeekNumber(mondayIso),
      sundayIso: addDays(mondayIso, 6),
    });
  }
  return out;
}

export function formatWeekdaysShortDe(weekdays: number[]): string {
  const sorted = [...new Set(weekdays)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (sorted.length === 0) return 'Keine Tage';
  if (sorted.length === 5 && sorted[0] === 1 && sorted[4] === 5) return 'Mo–Fr';
  if (sorted.length === 6 && sorted[0] === 1 && sorted[5] === 6) return 'Mo–Sa';
  if (sorted.length === 7) return 'Mo–So';
  return sorted.map((d) => WEEKDAY_LABELS_SHORT[NUM_TO_WEEKDAY[d]]).join(', ');
}

export function summarizeVehicleAvailabilityForInstructor(
  vehicle: Pick<VehicleDto, 'id' | 'availabilityMode'>,
  rules: VehicleAvailabilityRuleDto[],
  instructorId: string,
  refDateIso: string,
): {
  badgeLabel: string;
  tone: 'neutral' | 'teal' | 'amber';
  detail: string;
  nextWeek: number | null;
} {
  if (vehicle.availabilityMode !== 'scheduled_windows') {
    return {
      badgeLabel: 'Immer verfügbar (Pool)',
      tone: 'neutral',
      detail: 'Uneingeschränkt für die ganze Fahrschule nutzbar',
      nextWeek: null,
    };
  }

  const vehRules = rules.filter((r) => r.vehicleId === vehicle.id);
  const myWinsToday = getEffectiveVehicleAllowedWindowsForDate({
    vehicle,
    rules: vehRules,
    instructorId,
    dateIso: refDateIso,
  });

  if (myWinsToday.length > 0) {
    return {
      badgeLabel: `Zeitfenster heute: ${myWinsToday.map((w) => `${w.startTime}–${w.endTime}`).join(', ')}`,
      tone: 'teal',
      detail: `${vehRules.length} Regel${vehRules.length === 1 ? '' : 'n'} aktiv`,
      nextWeek: getIsoWeekNumber(refDateIso),
    };
  }

  const next = findNextAvailableDateForVehicle({
    vehicle,
    rules: vehRules,
    instructorId,
    afterDateIso: addDays(refDateIso, -1),
  });
  return {
    badgeLabel: next
      ? `Nächste Zuweisung: ab KW ${next.isoWeek} (${formatDateDe(next.date)})`
      : 'Heute nicht zugewiesen',
    tone: 'amber',
    detail: `${vehRules.length} Regel${vehRules.length === 1 ? '' : 'n'} aktiv`,
    nextWeek: next?.isoWeek ?? null,
  };
}
