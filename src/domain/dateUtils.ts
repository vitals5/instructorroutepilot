import type { WeekdayKey } from '../types/api';

export const WEEKDAYS: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const WEEKDAY_TO_NUM: Record<WeekdayKey, number> = {
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
  sun: 7,
};

export const NUM_TO_WEEKDAY: Record<number, WeekdayKey> = {
  1: 'mon',
  2: 'tue',
  3: 'wed',
  4: 'thu',
  5: 'fri',
  6: 'sat',
  7: 'sun',
};

export const WEEKDAY_LABELS_SHORT: Record<WeekdayKey, string> = {
  mon: 'Mo',
  tue: 'Di',
  wed: 'Mi',
  thu: 'Do',
  fri: 'Fr',
  sat: 'Sa',
  sun: 'So',
};

export const WEEKDAY_LABELS_LONG: Record<WeekdayKey, string> = {
  mon: 'Montag',
  tue: 'Dienstag',
  wed: 'Mittwoch',
  thu: 'Donnerstag',
  fri: 'Freitag',
  sat: 'Samstag',
  sun: 'Sonntag',
};

const MONTH_NAMES_DE = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidIsoDate(iso: string): boolean {
  if (!ISO_DATE_RE.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIso(): string {
  return formatIsoDate(new Date());
}

export function addDays(iso: string, deltaDays: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(dt.getDate() + deltaDays);
  return formatIsoDate(dt);
}

export function getWeekday(iso: string): WeekdayKey {
  const jsDay = parseIsoDate(iso).getDay();
  const map: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[jsDay];
}

export function getWeekdayNumber(iso: string): number {
  const jsDay = parseIsoDate(iso).getDay();
  return jsDay === 0 ? 7 : jsDay;
}

export function getMondayOfWeek(iso: string): string {
  const jsDay = parseIsoDate(iso).getDay();
  const diffFromMonday = jsDay === 0 ? -6 : 1 - jsDay;
  return addDays(iso, diffFromMonday);
}

/**
 * Returns the 0-based weekday offset from Monday (`4` = Friday .. `6` = Sunday)
 * for the end of the workweek, never earlier than Friday.
 */
export function getLastActiveWeekOffset(activeDays?: number[]): number {
  const valid = (activeDays ?? [1, 2, 3, 4, 5]).filter((d) => d >= 1 && d <= 7);
  if (valid.length === 0) return 4;
  return Math.max(4, ...valid.map((d) => d - 1));
}

/**
 * Computes the remaining workweek range starting tomorrow (`today + 1`),
 * automatically rolling into next workweek when no active days remain this week.
 */
export function getRemainingCurrentWeekRange(
  today: string = todayIso(),
  activeDays?: number[],
): { start: string; end: string; shiftedToNextWeek: boolean } {
  const tomorrow = addDays(today, 1);
  const monday = getMondayOfWeek(today);
  const lastOffset = getLastActiveWeekOffset(activeDays);
  const thisWeekEnd = addDays(monday, lastOffset);

  if (tomorrow <= thisWeekEnd) {
    return {
      start: tomorrow,
      end: thisWeekEnd,
      shiftedToNextWeek: false,
    };
  }

  const nextMonday = addDays(monday, 7);
  return {
    start: nextMonday,
    end: addDays(nextMonday, lastOffset),
    shiftedToNextWeek: true,
  };
}

/**
 * Computes the next full workweek range (Monday to end of workweek).
 */
export function getNextWorkWeekRange(
  today: string = todayIso(),
  activeDays?: number[],
): { start: string; end: string } {
  const nextMonday = addDays(getMondayOfWeek(today), 7);
  const lastOffset = getLastActiveWeekOffset(activeDays);
  return {
    start: nextMonday,
    end: addDays(nextMonday, lastOffset),
  };
}

export function getWeekDates(mondayOrAnyIso: string): string[] {
  const monday = getMondayOfWeek(mondayOrAnyIso);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function getMonthGridDates(year: number, monthIndexZeroBased: number): string[] {
  const firstOfMonth = new Date(year, monthIndexZeroBased, 1, 12, 0, 0, 0);
  const gridStart = getMondayOfWeek(formatIsoDate(firstOfMonth));
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

export function isValidTime(hhmm: string): boolean {
  return TIME_RE.test(hhmm);
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDateDe(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

export function formatDateShortDe(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const [, m, d] = iso.split('-');
  return `${d}.${m}.`;
}

export function formatWeekdayShortDe(iso: string): string {
  return WEEKDAY_LABELS_SHORT[getWeekday(iso)];
}

export function formatWeekdayLongDe(iso: string): string {
  return WEEKDAY_LABELS_LONG[getWeekday(iso)];
}

export function formatMonthYearDe(year: number, monthIndexZeroBased: number): string {
  return `${MONTH_NAMES_DE[monthIndexZeroBased] ?? ''} ${year}`;
}

export function getIsoWeekNumber(iso: string): number {
  const dt = parseIsoDate(iso);
  const utcDate = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  return Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}
