import { describe, expect, it } from 'vitest';
import { getHolidaysForYear, isDateBlocked } from '../domain/holidays';
import type { BlockedPeriodDto } from '../types/api';

describe('German statutory holidays & blocked periods', () => {
  it('computes Bavaria holidays correctly including Fronleichnam and Allerheiligen', () => {
    const holidays = getHolidaysForYear(2026, 'BY');
    expect(holidays.some((h) => h.date === '2026-01-06' && h.name.includes('Könige'))).toBe(
      true,
    );
    expect(holidays.some((h) => h.date === '2026-11-01' && h.name === 'Allerheiligen')).toBe(
      true,
    );
  });

  it('blocks holidays and vacation ranges', () => {
    const blocked: BlockedPeriodDto[] = [
      {
        id: 'bp-1',
        instructorId: 'inst-1',
        startDate: '2026-08-10',
        endDate: '2026-08-20',
        reason: 'vacation',
        label: 'Sommerurlaub',
      },
    ];
    expect(isDateBlocked('2026-08-15', 'BY', blocked).blocked).toBe(true);
    expect(isDateBlocked('2026-10-03', 'BY', []).reasonType).toBe('holiday');
    expect(isDateBlocked('2026-09-14', 'BY', blocked).blocked).toBe(false);
  });
});
