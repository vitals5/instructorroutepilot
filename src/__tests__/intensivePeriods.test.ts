import { describe, expect, it } from 'vitest';
import {
  findActiveIntensivePeriodForDate,
  findActiveIntensivePeriodsForRange,
  getIntensivePeriodStatus,
  isStudentIntensiveInRange,
  isStudentIntensiveTodayOrSoon,
} from '../domain/intensivePeriods';
import type { StudentDto, StudentIntensivePeriodDto } from '../types/api';

const PERIOD: StudentIntensivePeriodDto = {
  id: 'p-1',
  studentId: 's-1',
  schoolId: 'school-1',
  title: 'Sommerferien',
  startDate: '2027-07-26',
  endDate: '2027-08-06',
  dailyStartTime: '08:00',
  dailyEndTime: '18:00',
  activeWeekdays: [1, 2, 3, 4, 5],
  weekdaySchedules: null,
  intensiveUnitsPerWeek: 8,
  intensiveMaxBlockUnits: 3,
  focusGoal: 'Sonderfahrten-Block',
  defaultPickupLocationId: null,
  defaultDropoffLocationType: 'same_as_pickup',
  defaultDropoffLocationId: null,
};

describe('frontend intensivePeriods helpers', () => {
  it('detects active, upcoming, and automatically expired periods cleanly', () => {
    expect(getIntensivePeriodStatus(PERIOD, '2027-07-20')).toBe('upcoming');
    expect(getIntensivePeriodStatus(PERIOD, '2027-07-26')).toBe('active');
    expect(getIntensivePeriodStatus(PERIOD, '2027-08-06')).toBe('active');
    expect(getIntensivePeriodStatus(PERIOD, '2027-08-07')).toBe('expired');

    expect(findActiveIntensivePeriodForDate([PERIOD], '2027-08-01')?.id).toBe('p-1');
    expect(findActiveIntensivePeriodForDate([PERIOD], '2027-08-07')).toBeNull();
    expect(findActiveIntensivePeriodsForRange([PERIOD], '2027-08-02', '2027-08-08')).toHaveLength(1);
    expect(findActiveIntensivePeriodsForRange([PERIOD], '2027-08-09', '2027-08-15')).toHaveLength(0);
  });

  it('filters intensive students for lists and lookaheads', () => {
    const stu = { intensivePeriods: [PERIOD] } as Pick<StudentDto, 'intensivePeriods'>;
    expect(isStudentIntensiveInRange(stu, '2027-07-26', '2027-07-30')).toBe(true);
    expect(isStudentIntensiveTodayOrSoon(stu, '2027-07-20', 14)).toBe(true);
    expect(isStudentIntensiveTodayOrSoon(stu, '2027-08-07', 14)).toBe(false);
  });
});
