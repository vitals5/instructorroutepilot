import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  AvailabilitySlotDto,
  IntensiveDropoffLocationType,
  IntensiveWeekdayWindow,
  MaxBlockUnits,
  StudentDto,
  StudentIntensivePeriodDto,
} from '../types.js';
import {
  isAvailabilitySlotActiveOnDate,
  resolveAvailabilityPriority,
} from './availabilityWindows.js';
import { getWeekdayNumber, isValidTime, normalizePgTime } from './dateUtils.js';

interface RawIntensivePeriodRow {
  id: string;
  student_id: string;
  school_id: string;
  title: string;
  start_date: Date | string;
  end_date: Date | string;
  daily_start_time: string;
  daily_end_time: string;
  active_weekdays: number[] | null;
  weekday_schedules: Record<string, { startTime?: string; endTime?: string }> | null;
  intensive_units_per_week: number;
  intensive_max_block_units: number;
  focus_goal: string | null;
  default_pickup_location_id: string | null;
  default_dropoff_location_type: IntensiveDropoffLocationType | null;
  default_dropoff_location_id: string | null;
  created_at?: Date | string;
  updated_at?: Date | string;
}

function toIsoDate(raw: Date | string): string {
  if (raw instanceof Date) {
    return raw.toISOString().slice(0, 10);
  }
  return String(raw).slice(0, 10);
}

function normalizeWeekdaySchedules(
  raw: Record<string, { startTime?: string; endTime?: string }> | null | undefined,
): Partial<Record<string, IntensiveWeekdayWindow>> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Partial<Record<string, IntensiveWeekdayWindow>> = {};
  for (const [k, v] of Object.entries(raw)) {
    const dayNum = Number(k);
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 7 || !v) continue;
    const s = typeof v.startTime === 'string' ? normalizePgTime(v.startTime.trim()) : '';
    const e = typeof v.endTime === 'string' ? normalizePgTime(v.endTime.trim()) : '';
    if (isValidTime(s) && isValidTime(e) && s < e) {
      out[String(dayNum)] = { startTime: s, endTime: e };
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function mapIntensivePeriodRow(row: RawIntensivePeriodRow): StudentIntensivePeriodDto {
  const maxBlk = Math.min(4, Math.max(1, Number(row.intensive_max_block_units ?? 3))) as MaxBlockUnits;
  const weekdays = Array.isArray(row.active_weekdays)
    ? row.active_weekdays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
    : [1, 2, 3, 4, 5];

  return {
    id: row.id,
    studentId: row.student_id,
    schoolId: row.school_id,
    title: row.title || 'Intensiv-Zeitraum',
    startDate: toIsoDate(row.start_date),
    endDate: toIsoDate(row.end_date),
    dailyStartTime: normalizePgTime(String(row.daily_start_time || '08:00')),
    dailyEndTime: normalizePgTime(String(row.daily_end_time || '18:00')),
    activeWeekdays: weekdays.length > 0 ? weekdays : [1, 2, 3, 4, 5],
    weekdaySchedules: normalizeWeekdaySchedules(row.weekday_schedules),
    intensiveUnitsPerWeek: Math.min(20, Math.max(1, Number(row.intensive_units_per_week ?? 6))),
    intensiveMaxBlockUnits: maxBlk,
    focusGoal: row.focus_goal?.trim() || null,
    defaultPickupLocationId: row.default_pickup_location_id ?? null,
    defaultDropoffLocationType: row.default_dropoff_location_type ?? 'same_as_pickup',
    defaultDropoffLocationId: row.default_dropoff_location_id ?? null,
    ...(row.created_at ? { createdAt: new Date(row.created_at).toISOString() } : {}),
    ...(row.updated_at ? { updatedAt: new Date(row.updated_at).toISOString() } : {}),
  };
}

export async function loadIntensivePeriodsByStudentIds(
  studentIds: string[],
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<Map<string, StudentIntensivePeriodDto[]>> {
  const result = new Map<string, StudentIntensivePeriodDto[]>();
  if (studentIds.length === 0) return result;
  try {
    const res = await db.query<RawIntensivePeriodRow>(
      `SELECT id, student_id, school_id, title, start_date, end_date,
              daily_start_time, daily_end_time, active_weekdays, weekday_schedules,
              intensive_units_per_week, intensive_max_block_units, focus_goal,
              default_pickup_location_id, default_dropoff_location_type,
              default_dropoff_location_id, created_at, updated_at
         FROM student_intensive_periods
        WHERE student_id = ANY($1::uuid[])
        ORDER BY start_date ASC, created_at ASC`,
      [studentIds],
    );
    for (const row of res.rows) {
      const dto = mapIntensivePeriodRow(row);
      const list = result.get(dto.studentId) ?? [];
      list.push(dto);
      result.set(dto.studentId, list);
    }
  } catch {
    // Table may be absent in mock DB tests before migration
  }
  return result;
}

export async function loadIntensivePeriodsForStudent(
  studentId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<StudentIntensivePeriodDto[]> {
  const map = await loadIntensivePeriodsByStudentIds([studentId], db);
  return map.get(studentId) ?? [];
}

/**
 * Returns the intensive course period active on `dateIso`, or `null` once `endDate` has passed
 * (automatic return to normal training mode).
 */
export function findActiveIntensivePeriodForDate(
  periods: ReadonlyArray<StudentIntensivePeriodDto> | null | undefined,
  dateIso: string,
): StudentIntensivePeriodDto | null {
  if (!periods || periods.length === 0 || !dateIso) return null;
  for (const p of periods) {
    if (dateIso >= p.startDate && dateIso <= p.endDate) {
      return p;
    }
  }
  return null;
}

export function findActiveIntensivePeriodsForRange(
  periods: ReadonlyArray<StudentIntensivePeriodDto> | null | undefined,
  rangeStart: string,
  rangeEnd: string,
): StudentIntensivePeriodDto[] {
  if (!periods || periods.length === 0 || !rangeStart || !rangeEnd) return [];
  return periods.filter((p) => p.startDate <= rangeEnd && p.endDate >= rangeStart);
}

export function getIntensiveWindowForDate(
  period: StudentIntensivePeriodDto,
  dateIso: string,
): IntensiveWeekdayWindow | null {
  if (dateIso < period.startDate || dateIso > period.endDate) return null;
  const weekdayNum = getWeekdayNumber(dateIso);
  if (!period.activeWeekdays.includes(weekdayNum)) return null;
  const custom = period.weekdaySchedules?.[String(weekdayNum)];
  if (custom && isValidTime(custom.startTime) && isValidTime(custom.endTime) && custom.startTime < custom.endTime) {
    return { startTime: normalizePgTime(custom.startTime), endTime: normalizePgTime(custom.endTime) };
  }
  return {
    startTime: normalizePgTime(period.dailyStartTime),
    endTime: normalizePgTime(period.dailyEndTime),
  };
}

export function buildVirtualAvailabilitySlotFromIntensivePeriod(
  period: StudentIntensivePeriodDto,
  dateIso: string,
): AvailabilitySlotDto | null {
  const win = getIntensiveWindowForDate(period, dateIso);
  if (!win) return null;
  return {
    id: `intensive:${period.id}:${dateIso}`,
    studentId: period.studentId,
    dayOfWeek: null,
    specificDate: dateIso,
    startTime: win.startTime,
    endTime: win.endTime,
    pickupOverrideAddress: null,
    pickupLocationType: 'student_location',
    pickupLocationId: period.defaultPickupLocationId ?? null,
    dropoffLocationType: period.defaultDropoffLocationType ?? 'same_as_pickup',
    dropoffLocationId:
      period.defaultDropoffLocationType === 'student_location'
        ? period.defaultDropoffLocationId ?? period.defaultPickupLocationId ?? null
        : null,
    isExclusion: false,
    note: period.focusGoal ? `Intensiv: ${period.title} (${period.focusGoal})` : `Intensiv: ${period.title}`,
  };
}

/**
 * Resolves effective non-exclusion availability slots for a student on a given date.
 * On active intensive-course days, the intensive period's daily window and pickup/dropoff
 * defaults replace regular weekly school/work slots while still preserving explicit
 * specific-date entries and automatically reverting once `endDate` expires.
 */
export function getEffectivePositiveSlotsForDate(
  student: Pick<StudentDto, 'availabilities' | 'intensivePeriods'>,
  dateIso: string,
): {
  slots: AvailabilitySlotDto[];
  fromIntensivePeriod: StudentIntensivePeriodDto | null;
  hasAnyConfiguredPositiveSlots: boolean;
} {
  const allPositiveSlots = (student.availabilities ?? []).filter(
    (a) => resolveAvailabilityPriority(a) !== 'blocked',
  );
  const activePositiveSlots = allPositiveSlots.filter((a) =>
    isAvailabilitySlotActiveOnDate(a, dateIso),
  );
  const weekdayNum = getWeekdayNumber(dateIso);
  const specificDateSlots = activePositiveSlots.filter((a) => a.specificDate === dateIso);
  const weekdaySlots = activePositiveSlots.filter(
    (a) => a.specificDate === null && a.dayOfWeek === weekdayNum,
  );

  const activePeriod = findActiveIntensivePeriodForDate(student.intensivePeriods, dateIso);
  if (activePeriod) {
    const virtualSlot = buildVirtualAvailabilitySlotFromIntensivePeriod(activePeriod, dateIso);
    if (virtualSlot) {
      return {
        slots: [virtualSlot, ...specificDateSlots],
        fromIntensivePeriod: activePeriod,
        hasAnyConfiguredPositiveSlots: true,
      };
    }
  }

  return {
    slots: [...specificDateSlots, ...weekdaySlots],
    fromIntensivePeriod: null,
    hasAnyConfiguredPositiveSlots: activePositiveSlots.length > 0,
  };
}

export function getEffectiveWeeklyTargetForDates(
  student: Pick<
    StudentDto,
    'desiredLessonsPerWeek' | 'examAutoAdjustWeeklyTarget' | 'examCountdown' | 'intensivePeriods'
  >,
  datesInWeek: string[],
): number {
  const baseTarget =
    student.examAutoAdjustWeeklyTarget && student.examCountdown
      ? Math.max(student.desiredLessonsPerWeek, student.examCountdown.recommendedWeeklyTarget)
      : student.desiredLessonsPerWeek;
  let maxIntensive = 0;
  for (const d of datesInWeek) {
    const p = findActiveIntensivePeriodForDate(student.intensivePeriods, d);
    if (p && p.intensiveUnitsPerWeek > maxIntensive) {
      maxIntensive = p.intensiveUnitsPerWeek;
    }
  }
  return Math.max(baseTarget, maxIntensive);
}

export function getEffectiveMaxBlockUnitsForDate(
  student: Pick<StudentDto, 'maxBlockUnits' | 'intensivePeriods'>,
  dateIso: string,
  globalMaxBlockUnits: number,
): number {
  const activePeriod = findActiveIntensivePeriodForDate(student.intensivePeriods, dateIso);
  if (activePeriod && getIntensiveWindowForDate(activePeriod, dateIso)) {
    return Math.min(4, Math.max(globalMaxBlockUnits, activePeriod.intensiveMaxBlockUnits));
  }
  return student.maxBlockUnits
    ? Math.min(globalMaxBlockUnits, student.maxBlockUnits)
    : globalMaxBlockUnits;
}
