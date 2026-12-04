import type { StudentDto, StudentIntensivePeriodDto } from '../types/api';

export function findActiveIntensivePeriodForDate(
  periods: ReadonlyArray<StudentIntensivePeriodDto> | null | undefined,
  dateIso: string,
): StudentIntensivePeriodDto | null {
  if (!periods || periods.length === 0 || !dateIso) return null;
  for (const p of periods) {
    if (dateIso >= p.startDate && dateIso <= p.endDate) {
      return p;
    }
  }
  return null;
}

export function findActiveIntensivePeriodsForRange(
  periods: ReadonlyArray<StudentIntensivePeriodDto> | null | undefined,
  rangeStart: string,
  rangeEnd: string,
): StudentIntensivePeriodDto[] {
  if (!periods || periods.length === 0 || !rangeStart || !rangeEnd) return [];
  return periods.filter((p) => p.startDate <= rangeEnd && p.endDate >= rangeStart);
}

export function isStudentIntensiveInRange(
  student: Pick<StudentDto, 'intensivePeriods'>,
  rangeStart: string,
  rangeEnd: string,
): boolean {
  return findActiveIntensivePeriodsForRange(student.intensivePeriods, rangeStart, rangeEnd).length > 0;
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getIntensivePeriodStatus(
  period: Pick<StudentIntensivePeriodDto, 'startDate' | 'endDate'>,
  todayIso: string,
): 'active' | 'upcoming' | 'expired' {
  if (todayIso > period.endDate) return 'expired';
  if (todayIso >= period.startDate && todayIso <= period.endDate) return 'active';
  return 'upcoming';
}

export function getNextOrActiveIntensivePeriod(
  periods: ReadonlyArray<StudentIntensivePeriodDto> | null | undefined,
  todayIso: string,
  lookaheadDays = 14,
): StudentIntensivePeriodDto | null {
  if (!periods || periods.length === 0 || !todayIso) return null;
  const active = findActiveIntensivePeriodForDate(periods, todayIso);
  if (active) return active;
  const horizonEnd = addDaysIso(todayIso, Math.max(0, lookaheadDays));
  const soon = periods
    .filter((p) => p.startDate > todayIso && p.startDate <= horizonEnd)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  return soon[0] ?? null;
}

export function isStudentIntensiveTodayOrSoon(
  student: Pick<StudentDto, 'intensivePeriods'>,
  todayIso: string,
  lookaheadDays = 14,
): boolean {
  return getNextOrActiveIntensivePeriod(student.intensivePeriods, todayIso, lookaheadDays) !== null;
}
