import { describe, expect, it } from 'vitest';
import {
  getNextWorkWeekRange,
  getRemainingCurrentWeekRange,
} from '../domain/dateUtils';

describe('AI planner date range helpers (rest of current week from tomorrow)', () => {
  it('picks Tuesday to Friday on a Monday for a standard Mon–Fri schedule', () => {
    expect(getRemainingCurrentWeekRange('2026-11-30', [1, 2, 3, 4, 5])).toEqual({
      start: '2026-12-01',
      end: '2026-12-04',
      shiftedToNextWeek: false,
    });
  });

  it('picks Wednesday to Friday on a Tuesday', () => {
    expect(getRemainingCurrentWeekRange('2026-12-01', [1, 2, 3, 4, 5])).toEqual({
      start: '2026-12-02',
      end: '2026-12-04',
      shiftedToNextWeek: false,
    });
  });

  it('picks Friday only on a Thursday', () => {
    expect(getRemainingCurrentWeekRange('2026-12-03', [1, 2, 3, 4, 5])).toEqual({
      start: '2026-12-04',
      end: '2026-12-04',
      shiftedToNextWeek: false,
    });
  });

  it('rolls into next Monday–Friday on a Friday when Saturday is inactive', () => {
    expect(getRemainingCurrentWeekRange('2026-12-04', [1, 2, 3, 4, 5])).toEqual({
      start: '2026-12-07',
      end: '2026-12-11',
      shiftedToNextWeek: true,
    });
  });

  it('keeps Saturday of the current week on a Friday when Saturday is active', () => {
    expect(getRemainingCurrentWeekRange('2026-12-04', [1, 2, 3, 4, 5, 6])).toEqual({
      start: '2026-12-05',
      end: '2026-12-05',
      shiftedToNextWeek: false,
    });
  });

  it('rolls into next week on a Sunday and computes next workweek consistently', () => {
    expect(getRemainingCurrentWeekRange('2026-12-06', [1, 2, 3, 4, 5])).toEqual({
      start: '2026-12-07',
      end: '2026-12-11',
      shiftedToNextWeek: true,
    });
    expect(getNextWorkWeekRange('2026-12-01', [1, 2, 3, 4, 5, 6])).toEqual({
      start: '2026-12-07',
      end: '2026-12-12',
    });
  });
});
