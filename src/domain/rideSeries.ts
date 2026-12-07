import { addDays, isValidIsoDate } from './dateUtils';

export const MAX_SERIES_OCCURRENCES = 12;

export const SERIES_INTERVAL_LABELS: Record<1 | 2, string> = {
  1: 'Jede Woche',
  2: 'Jede 2. Woche (14-tägig)',
};

/**
 * Generates up to 12 calendar dates starting from `startDate`, spaced by `recurrenceIntervalWeeks * 7` days.
 */
export function generateSeriesOccurrenceDates(params: {
  startDate: string;
  recurrenceIntervalWeeks: 1 | 2;
  occurrencesCount?: number | null;
  untilDate?: string | null;
}): string[] {
  if (!isValidIsoDate(params.startDate)) {
    return [];
  }
  const interval = params.recurrenceIntervalWeeks === 2 ? 2 : 1;
  const maxByCount =
    params.occurrencesCount !== undefined && params.occurrencesCount !== null
      ? Math.max(1, Math.min(MAX_SERIES_OCCURRENCES, Math.round(params.occurrencesCount)))
      : MAX_SERIES_OCCURRENCES;

  if (params.untilDate?.trim()) {
    const until = params.untilDate.trim();
    if (!isValidIsoDate(until) || until < params.startDate) {
      return [];
    }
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
