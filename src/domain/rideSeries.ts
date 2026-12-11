import { addDays, getWeekdayNumber, isValidIsoDate } from './dateUtils';

export const MAX_SERIES_OCCURRENCES = 12;

export const SERIES_INTERVAL_LABELS: Record<1 | 2, string> = {
  1: 'Jede Woche',
  2: 'Jede 2. Woche (14-tägig)',
};

function normalizeSeriesWeekdays(startDate: string, weekdays?: number[] | null): number[] {
  const startWd = getWeekdayNumber(startDate);
  if (!weekdays || weekdays.length === 0) return [startWd];
  const valid = Array.from(
    new Set(weekdays.filter((w) => Number.isInteger(w) && w >= 1 && w <= 7)),
  ).sort((a, b) => a - b);
  return valid.length > 0 ? valid : [startWd];
}

/**
 * Generates up to 12 calendar dates starting from `startDate`, spaced by `recurrenceIntervalWeeks * 7` days,
 * optionally distributing across multiple `weekdays` (1 = Mon .. 7 = Sun).
 */
export function generateSeriesOccurrenceDates(params: {
  startDate: string;
  recurrenceIntervalWeeks: 1 | 2;
  occurrencesCount?: number | null;
  untilDate?: string | null;
  weekdays?: number[] | null;
}): string[] {
  if (!isValidIsoDate(params.startDate)) {
    return [];
  }
  const interval = params.recurrenceIntervalWeeks === 2 ? 2 : 1;
  const maxByCount =
    params.occurrencesCount !== undefined && params.occurrencesCount !== null
      ? Math.max(1, Math.min(MAX_SERIES_OCCURRENCES, Math.round(params.occurrencesCount)))
      : MAX_SERIES_OCCURRENCES;

  const startWd = getWeekdayNumber(params.startDate);
  const effWeekdays = normalizeSeriesWeekdays(params.startDate, params.weekdays);
  const isSingleStartWeekday = effWeekdays.length === 1 && effWeekdays[0] === startWd;

  const until = params.untilDate?.trim() || null;
  if (until && (!isValidIsoDate(until) || until < params.startDate)) {
    return [];
  }

  if (isSingleStartWeekday) {
    if (until) {
      const dates: string[] = [];
      for (let i = 0; i < MAX_SERIES_OCCURRENCES; i += 1) {
        const cand = addDays(params.startDate, i * interval * 7);
        if (cand > until) break;
        dates.push(cand);
      }
      return dates.length > 0 ? dates : [params.startDate];
    }

    const dates: string[] = [];
    for (let i = 0; i < maxByCount; i += 1) {
      dates.push(addDays(params.startDate, i * interval * 7));
    }
    return dates;
  }

  const weekMonday = addDays(params.startDate, -(startWd - 1));
  const dates: string[] = [];
  const cap = until ? MAX_SERIES_OCCURRENCES : maxByCount;
  for (let weekIdx = 0; weekIdx < 60 && dates.length < cap; weekIdx += interval) {
    const baseMonday = addDays(weekMonday, weekIdx * 7);
    for (const wd of effWeekdays) {
      const cand = addDays(baseMonday, wd - 1);
      if (cand < params.startDate) continue;
      if (until && cand > until) {
        return dates;
      }
      dates.push(cand);
      if (dates.length >= cap) break;
    }
  }
  return dates;
}
