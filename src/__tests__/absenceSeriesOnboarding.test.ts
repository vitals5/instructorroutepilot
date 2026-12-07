import { describe, expect, it } from 'vitest';
import {
  generateSeriesOccurrenceDates,
  MAX_SERIES_OCCURRENCES,
  SERIES_INTERVAL_LABELS,
} from '../domain/rideSeries';
import {
  SCHEDULE_TIME_BLOCK_CATEGORY_LABELS,
  SCHEDULE_TIME_BLOCK_CATEGORY_SHORT,
} from '../domain/scheduleTimeBlocks';
import { STATUS_LABELS } from '../domain/exporters';
import { isRideActiveStatus } from '../domain/trainingRules';

describe('v2.15.0 rideSeries, status & absence block helpers', () => {
  it('generates weekly and bi-weekly series occurrence dates capped at 12', () => {
    const weekly = generateSeriesOccurrenceDates({
      startDate: '2027-03-01',
      recurrenceIntervalWeeks: 1,
      occurrencesCount: 6,
    });
    expect(weekly).toEqual([
      '2027-03-01',
      '2027-03-08',
      '2027-03-15',
      '2027-03-22',
      '2027-03-29',
      '2027-04-05',
    ]);

    const biWeekly = generateSeriesOccurrenceDates({
      startDate: '2027-03-01',
      recurrenceIntervalWeeks: 2,
      occurrencesCount: 4,
    });
    expect(biWeekly).toEqual([
      '2027-03-01',
      '2027-03-15',
      '2027-03-29',
      '2027-04-12',
    ]);

    const capped = generateSeriesOccurrenceDates({
      startDate: '2027-03-01',
      recurrenceIntervalWeeks: 1,
      occurrencesCount: 25,
    });
    expect(capped).toHaveLength(MAX_SERIES_OCCURRENCES);

    const byUntil = generateSeriesOccurrenceDates({
      startDate: '2027-03-01',
      recurrenceIntervalWeeks: 1,
      untilDate: '2027-03-16',
    });
    expect(byUntil).toEqual(['2027-03-01', '2027-03-08', '2027-03-15']);

    expect(
      generateSeriesOccurrenceDates({
        startDate: 'invalid',
        recurrenceIntervalWeeks: 1,
        occurrencesCount: 4,
      }),
    ).toEqual([]);
  });

  it('provides interval labels and treats cancelled_by_school & absence_sick consistently', () => {
    expect(SERIES_INTERVAL_LABELS[1]).toContain('Woche');
    expect(SERIES_INTERVAL_LABELS[2]).toContain('14-tägig');

    expect(isRideActiveStatus('cancelled_by_school')).toBe(false);
    expect(isRideActiveStatus('locked')).toBe(true);
    expect(isRideActiveStatus('confirmed')).toBe(true);
    expect(STATUS_LABELS.cancelled_by_school).toContain('Fahrschul');

    expect(SCHEDULE_TIME_BLOCK_CATEGORY_LABELS.absence_sick).toContain('Krankheit');
    expect(SCHEDULE_TIME_BLOCK_CATEGORY_SHORT.absence_sick).toBeTruthy();
  });
});
