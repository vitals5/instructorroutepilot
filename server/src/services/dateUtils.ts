import type { WeekdayKey } from '../types.js';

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

export function getDatesInRange(startIso: string, endIso: string): string[] {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso) || startIso > endIso) {
    return [];
  }
  const result: string[] = [];
  let cursor = startIso;
  let guard = 0;
  while (cursor <= endIso && guard < 120) {
    result.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return result;
}

export function isValidTime(hhmm: string): boolean {
  return TIME_RE.test(hhmm);
}

export function normalizePgTime(timeStr: string): string {
  return timeStr.slice(0, 5);
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = normalizePgTime(hhmm).split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function rangesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function formatDateDe(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

export function getIsoWeekNumber(iso: string): number {
  const dt = parseIsoDate(iso);
  const utcDate = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  return Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/** Returns ISO-8601 week key such as `2026-W50`, using ISO week-numbering year across year boundaries. */
export function getIsoWeekKey(iso: string): string {
  const dt = parseIsoDate(iso);
  const utcDate = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const isoYear = utcDate.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const wk = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${isoYear}-W${String(wk).padStart(2, '0')}`;
}

/** Returns next calendar week Monday..end range (7..14 days) relative to `todayIso`. */
export function getNextCalendarWeekRange(
  todayIso: string,
  horizonDays = 7,
): { startDate: string; endDate: string; weekKey: string } {
  const clampedHorizon = Math.max(7, Math.min(14, Math.round(horizonDays || 7)));
  const weekdayNum = getWeekdayNumber(todayIso);
  const daysUntilNextMonday = 8 - weekdayNum;
  const startDate = addDays(todayIso, daysUntilNextMonday);
  const endDate = addDays(startDate, clampedHorizon - 1);
  return {
    startDate,
    endDate,
    weekKey: getIsoWeekKey(startDate),
  };
}

const berlinWallFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function getBerlinWallClockAsUtcMs(utcMs: number): number {
  const parts = berlinWallFormatter.formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const second = Number(map.second);
  return Date.UTC(year, month - 1, day, hour, minute, second, 0);
}

/**
 * Konvertiert einen UTC-Zeitstempel in Datum (`YYYY-MM-DD`), Uhrzeit (`HH:MM`)
 * und Minuten seit Mitternacht in der Zeitzone Europe/Berlin.
 */
export function utcDateToBerlinParts(date: Date): {
  date: string;
  time: string;
  minutes: number;
} {
  const parts = berlinWallFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const year = map.year ?? '1970';
  const month = map.month ?? '01';
  const day = map.day ?? '01';
  const hourNum = Number(map.hour ?? 0) % 24;
  const minNum = Number(map.minute ?? 0);
  const hh = String(hourNum).padStart(2, '0');
  const mm = String(minNum).padStart(2, '0');
  return {
    date: `${year}-${month}-${day}`,
    time: `${hh}:${mm}`,
    minutes: hourNum * 60 + minNum,
  };
}

/**
 * Konvertiert ein lokales Datum + Uhrzeit in der Zeitzone Europe/Berlin (MEZ/MESZ)
 * exakt in ein UTC-Date-Objekt.
 */
export function berlinLocalToUtcDate(dateIso: string, hhmm: string): Date | null {
  if (!isValidIsoDate(dateIso) || !isValidTime(hhmm)) {
    return null;
  }
  const [y, m, d] = dateIso.split('-').map(Number);
  const [hh, mm] = normalizePgTime(hhmm).split(':').map(Number);
  const targetWallUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);

  const initialOffsetMs = getBerlinWallClockAsUtcMs(targetWallUtcMs) - targetWallUtcMs;
  const firstCandidateMs = targetWallUtcMs - initialOffsetMs;
  const refinedOffsetMs = getBerlinWallClockAsUtcMs(firstCandidateMs) - firstCandidateMs;
  return new Date(targetWallUtcMs - refinedOffsetMs);
}

export function formatWeekdayDateDe(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const dt = parseIsoDate(iso);
  const weekdays = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  return `${weekdays[dt.getDay()]}, ${formatDateDe(iso)}`;
}

const berlinDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Returns today's calendar date (`YYYY-MM-DD`) in `Europe/Berlin`. */
export function todayBerlinIso(now: Date = new Date()): string {
  return berlinDateFormatter.format(now);
}
