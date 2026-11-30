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
