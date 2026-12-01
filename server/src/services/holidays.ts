import type { BlockedPeriodDto, GermanState } from '../types.js';
import { addDays, formatIsoDate, getWeekday } from './dateUtils.js';

export const GERMAN_STATES: Array<{ code: GermanState; label: string }> = [
  { code: 'BW', label: 'Baden-Württemberg' },
  { code: 'BY', label: 'Bayern' },
  { code: 'BE', label: 'Berlin' },
  { code: 'BB', label: 'Brandenburg' },
  { code: 'HB', label: 'Bremen' },
  { code: 'HH', label: 'Hamburg' },
  { code: 'HE', label: 'Hessen' },
  { code: 'MV', label: 'Mecklenburg-Vorpommern' },
  { code: 'NI', label: 'Niedersachsen' },
  { code: 'NW', label: 'Nordrhein-Westfalen' },
  { code: 'RP', label: 'Rheinland-Pfalz' },
  { code: 'SL', label: 'Saarland' },
  { code: 'SN', label: 'Sachsen' },
  { code: 'ST', label: 'Sachsen-Anhalt' },
  { code: 'SH', label: 'Schleswig-Holstein' },
  { code: 'TH', label: 'Thüringen' },
  { code: 'NONE', label: 'Keine automatischen Feiertage' },
];

export interface ResolvedHoliday {
  date: string;
  name: string;
}

/**
 * Meeus/Jones/Butcher Gregorian Easter Sunday calculation.
 */
export function getEasterSundayIso(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return formatIsoDate(new Date(year, month - 1, day, 12, 0, 0, 0));
}

function getBussUndBettagIso(year: number): string {
  let candidate = `${year}-11-22`;
  while (getWeekday(candidate) !== 'wed') {
    candidate = addDays(candidate, -1);
  }
  return candidate;
}

interface StatutoryRule {
  date: string;
  name: string;
  states: 'ALL' | GermanState[];
}

function getStatutoryRulesForYear(year: number): StatutoryRule[] {
  const easter = getEasterSundayIso(year);
  return [
    { date: `${year}-01-01`, name: 'Neujahr', states: 'ALL' },
    { date: `${year}-01-06`, name: 'Heilige Drei Könige', states: ['BW', 'BY', 'ST'] },
    { date: `${year}-03-08`, name: 'Internationaler Frauentag', states: ['BE', 'MV'] },
    { date: addDays(easter, -2), name: 'Karfreitag', states: 'ALL' },
    { date: easter, name: 'Ostersonntag', states: ['BB'] },
    { date: addDays(easter, 1), name: 'Ostermontag', states: 'ALL' },
    { date: `${year}-05-01`, name: 'Tag der Arbeit', states: 'ALL' },
    { date: addDays(easter, 39), name: 'Christi Himmelfahrt', states: 'ALL' },
    { date: addDays(easter, 49), name: 'Pfingstsonntag', states: ['BB'] },
    { date: addDays(easter, 50), name: 'Pfingstmontag', states: 'ALL' },
    {
      date: addDays(easter, 60),
      name: 'Fronleichnam',
      states: ['BW', 'BY', 'HE', 'NW', 'RP', 'SL'],
    },
    { date: `${year}-08-15`, name: 'Mariä Himmelfahrt', states: ['SL'] },
    { date: `${year}-09-20`, name: 'Weltkindertag', states: ['TH'] },
    { date: `${year}-10-03`, name: 'Tag der Deutschen Einheit', states: 'ALL' },
    {
      date: `${year}-10-31`,
      name: 'Reformationstag',
      states: ['BB', 'HB', 'HH', 'MV', 'NI', 'SN', 'ST', 'SH', 'TH'],
    },
    { date: `${year}-11-01`, name: 'Allerheiligen', states: ['BW', 'BY', 'NW', 'RP', 'SL'] },
    { date: getBussUndBettagIso(year), name: 'Buß- und Bettag', states: ['SN'] },
    { date: `${year}-12-25`, name: '1. Weihnachtstag', states: 'ALL' },
    { date: `${year}-12-26`, name: '2. Weihnachtstag', states: 'ALL' },
  ];
}

export function getHolidaysForYear(year: number, state: GermanState): ResolvedHoliday[] {
  if (state === 'NONE') return [];
  const results: ResolvedHoliday[] = [];
  for (const rule of getStatutoryRulesForYear(year)) {
    if (rule.states === 'ALL' || rule.states.includes(state)) {
      results.push({ date: rule.date, name: rule.name });
    }
  }
  return results.sort((a, b) => a.date.localeCompare(b.date));
}

export function getHolidayOnDate(
  isoDate: string,
  state: GermanState,
): ResolvedHoliday | null {
  if (state === 'NONE') return null;
  const year = Number(isoDate.slice(0, 4));
  if (!Number.isFinite(year)) return null;
  return getHolidaysForYear(year, state).find((h) => h.date === isoDate) ?? null;
}

export interface DayBlockInfo {
  blocked: boolean;
  reasonType?: 'holiday' | 'vacation' | 'sick' | 'other';
  label?: string;
}

export function isDateBlocked(
  isoDate: string,
  federalState: GermanState,
  blockedPeriods: BlockedPeriodDto[],
): DayBlockInfo {
  const period = blockedPeriods.find(
    (p) => isoDate >= p.startDate && isoDate <= p.endDate,
  );
  if (period) {
    const defaultLabel =
      period.reason === 'vacation'
        ? 'Urlaub'
        : period.reason === 'sick'
          ? 'Krankheit'
          : 'Abwesenheit';
    return {
      blocked: true,
      reasonType: period.reason,
      label: period.label || defaultLabel,
    };
  }
  const holiday = getHolidayOnDate(isoDate, federalState);
  if (holiday) {
    return {
      blocked: true,
      reasonType: 'holiday',
      label: holiday.name,
    };
  }
  return { blocked: false };
}
