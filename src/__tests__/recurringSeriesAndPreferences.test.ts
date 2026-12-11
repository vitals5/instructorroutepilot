import { describe, expect, it } from 'vitest';
import {
  evaluateStudentSlotPreference,
  isAvailabilitySlotActiveOnDate,
  isAvailabilitySlotExpired,
  resolveAvailabilityPriority,
} from '../domain/availabilityWindows';
import { generateSeriesOccurrenceDates, MAX_SERIES_OCCURRENCES } from '../domain/rideSeries';
import type { AvailabilitySlotDto } from '../types/api';

function makeSlot(overrides: Partial<AvailabilitySlotDto> = {}): AvailabilitySlotDto {
  return {
    dayOfWeek: 2,
    specificDate: null,
    startTime: '15:00',
    endTime: '19:00',
    pickupOverrideAddress: null,
    isExclusion: false,
    priority: 'available',
    validFrom: null,
    validUntil: null,
    note: null,
    ...overrides,
  };
}

describe('LH-M02 frontend domain: availability priorities & multi-weekday series', () => {
  it('resolves priority, validity ranges, expiry, and slot preferences accurately', () => {
    expect(resolveAvailabilityPriority(makeSlot({ isExclusion: true, priority: 'preferred' }))).toBe(
      'blocked',
    );
    expect(resolveAvailabilityPriority(makeSlot({ isExclusion: false, priority: 'blocked' }))).toBe(
      'blocked',
    );
    expect(resolveAvailabilityPriority(makeSlot({ isExclusion: false, priority: 'preferred' }))).toBe(
      'preferred',
    );
    expect(resolveAvailabilityPriority(makeSlot({ isExclusion: false, priority: undefined }))).toBe(
      'available',
    );

    const bounded = makeSlot({
      validFrom: '2026-03-01',
      validUntil: '2026-03-31',
      priority: 'preferred',
    });
    expect(isAvailabilitySlotActiveOnDate(bounded, '2026-02-28')).toBe(false);
    expect(isAvailabilitySlotActiveOnDate(bounded, '2026-03-17')).toBe(true);
    expect(isAvailabilitySlotActiveOnDate(bounded, '2026-04-01')).toBe(false);
    expect(isAvailabilitySlotExpired(bounded, '2026-03-31')).toBe(false);
    expect(isAvailabilitySlotExpired(bounded, '2026-04-01')).toBe(true);

    const stu = {
      availabilities: [
        bounded,
        makeSlot({
          dayOfWeek: 2,
          startTime: '17:00',
          endTime: '18:00',
          isExclusion: true,
          priority: 'blocked',
        }),
      ],
      intensivePeriods: [],
    };
    // Tue 2026-03-17 15:00-16:30 matches preferred slot
    expect(evaluateStudentSlotPreference(stu, '2026-03-17', 15 * 60, 16 * 60 + 30)).toBe('preferred');
    // Tue 2026-03-17 16:30-17:30 overlaps blocked exclusion -> blocked wins
    expect(evaluateStudentSlotPreference(stu, '2026-03-17', 16 * 60 + 30, 17 * 60 + 30)).toBe('blocked');
    // Tue 2026-04-07 expired preferred -> unspecified
    expect(evaluateStudentSlotPreference(stu, '2026-04-07', 15 * 60, 16 * 60 + 30)).toBe('unspecified');
  });

  it('generates multi-weekday weekly and biweekly series capped at MAX_SERIES_OCCURRENCES', () => {
    // 2026-01-06 is Tuesday (2); choosing [2, 4] (Tue + Thu)
    const tueThu = generateSeriesOccurrenceDates({
      startDate: '2026-01-06',
      recurrenceIntervalWeeks: 1,
      occurrencesCount: 5,
      weekdays: [4, 2],
    });
    expect(tueThu).toEqual([
      '2026-01-06',
      '2026-01-08',
      '2026-01-13',
      '2026-01-15',
      '2026-01-20',
    ]);

    // Biweekly starting Thursday 2026-01-08 with [2, 4] skips Tuesday 2026-01-06 (< startDate)
    const biweekly = generateSeriesOccurrenceDates({
      startDate: '2026-01-08',
      recurrenceIntervalWeeks: 2,
      untilDate: '2026-01-31',
      weekdays: [2, 4],
    });
    expect(biweekly).toEqual([
      '2026-01-08',
      '2026-01-20',
      '2026-01-22',
    ]);

    const capped = generateSeriesOccurrenceDates({
      startDate: '2026-01-06',
      recurrenceIntervalWeeks: 1,
      occurrencesCount: 99,
      weekdays: [1, 3, 5],
    });
    expect(capped).toHaveLength(MAX_SERIES_OCCURRENCES);
  });
});
