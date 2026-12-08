import { describe, expect, it } from 'vitest';
import {
  calculateDarknessWindow,
  evaluateNightRideDarknessWarning,
  resolveSchoolDarknessOptions,
} from '../domain/darkness';
import {
  resolveInitialSlotFinderDate,
  resolveSyncedStudentId,
  shouldAutoIncludeWithoutAvailability,
  validateSlotFinderInput,
} from '../domain/slotFinderHelpers';
import type { BranchDto } from '../types/api';

const BRANCHES: BranchDto[] = [
  {
    id: 'b-1',
    instructorId: 'inst-1',
    name: 'Straubing Zentrum',
    street: 'Stadtgraben 1',
    postalCode: '94315',
    city: 'Straubing',
    lat: 48.8812,
    lng: 12.5736,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

describe('v2.18.0 Frontend Darkness Rules (#6)', () => {
  it('computes distinct civilDusk vs sunset times and honors offsetMinutes', () => {
    const duskWin = calculateDarknessWindow('2026-12-15', 48.8812, 12.5736, {
      mode: 'after_civil_dusk',
      offsetMinutes: 0,
    });
    const sunsetWin = calculateDarknessWindow('2026-12-15', 48.8812, 12.5736, {
      mode: 'after_sunset',
      offsetMinutes: 15,
    });
    const legacyWin = calculateDarknessWindow('2026-12-15', 48.8812, 12.5736, 30);

    expect(duskWin.civilDusk).toBeDefined();
    expect(duskWin.eveningDarkFrom).toBe(duskWin.civilDusk);
    expect(duskWin.ruleMode).toBe('after_civil_dusk');
    expect(sunsetWin.ruleMode).toBe('after_sunset');
    expect(sunsetWin.eveningDarkFrom > sunsetWin.sunset).toBe(true);
    expect(legacyWin.ruleMode).toBe('after_sunset');
    expect(legacyWin.offsetMinutes).toBe(30);
  });

  it('warns non-blockingly when manual night ride in December starts at 15:00 before darkness', () => {
    const warn = evaluateNightRideDarknessWarning({
      date: '2026-12-15',
      startTime: '15:00',
      endTime: '15:45',
      category: 'night',
      branches: BRANCHES,
      school: { nightRideRuleMode: 'after_civil_dusk', nightRideOffsetMinutes: 0 },
    });
    expect(warn.isTooEarly).toBe(true);
    expect(warn.warningMessage).toContain('Dunkelheits-Hinweis');
    expect(warn.warningMessage).toContain(warn.darknessWindow.sunset);

    const okNight = evaluateNightRideDarknessWarning({
      date: '2026-12-15',
      startTime: '18:00',
      endTime: '19:30',
      category: 'night',
      branches: BRANCHES,
      school: { nightRideRuleMode: 'after_civil_dusk', offsetMinutes: 0 } as never,
    });
    expect(okNight.isTooEarly).toBe(false);
    expect(okNight.warningMessage).toBeNull();

    const okRegular = evaluateNightRideDarknessWarning({
      date: '2026-12-15',
      startTime: '15:00',
      endTime: '15:45',
      category: 'regular',
      branches: BRANCHES,
      school: { nightRideRuleMode: 'after_civil_dusk', nightRideOffsetMinutes: 0 },
    });
    expect(okRegular.isTooEarly).toBe(false);
    expect(resolveSchoolDarknessOptions(null)).toEqual({
      mode: 'after_civil_dusk',
      offsetMinutes: 0,
    });
  });
});

describe('QuickSlotFinderDrawer Helpers', () => {
  it('resolveInitialSlotFinderDate clamps past dates to today and preserves valid future dates', () => {
    expect(resolveInitialSlotFinderDate('2026-12-01', '2026-12-08')).toBe('2026-12-08');
    expect(resolveInitialSlotFinderDate('2026-12-08', '2026-12-08')).toBe('2026-12-08');
    expect(resolveInitialSlotFinderDate('2026-12-12', '2026-12-08')).toBe('2026-12-12');
    expect(resolveInitialSlotFinderDate('invalid-date', '2026-12-08')).toBe('2026-12-08');
    expect(resolveInitialSlotFinderDate(undefined, '2026-12-08')).toBe('2026-12-08');
  });

  it('resolveSyncedStudentId retains matching ID, falls back to first filtered student, or returns empty string', () => {
    const filtered = [{ id: 'stu-2' }, { id: 'stu-3' }];
    expect(resolveSyncedStudentId(filtered, 'stu-3')).toBe('stu-3');
    expect(resolveSyncedStudentId(filtered, 'stu-1')).toBe('stu-2');
    expect(resolveSyncedStudentId(filtered, '')).toBe('stu-2');
    expect(resolveSyncedStudentId([], 'stu-2')).toBe('');
  });

  it('shouldAutoIncludeWithoutAvailability enables fallback when student has no saved slots', () => {
    expect(shouldAutoIncludeWithoutAvailability({ availabilities: [] })).toBe(true);
    expect(shouldAutoIncludeWithoutAvailability({})).toBe(true);
    expect(shouldAutoIncludeWithoutAvailability({ availabilities: [{ weekday: 'mon' }] })).toBe(
      false,
    );
    expect(shouldAutoIncludeWithoutAvailability(null)).toBe(false);
    expect(shouldAutoIncludeWithoutAvailability(undefined)).toBe(false);
  });

  it('validateSlotFinderInput checks student, dates, date order, and weekdays', () => {
    expect(
      validateSlotFinderInput({
        studentId: '',
        dateFrom: '2026-12-08',
        dateTo: '2026-12-21',
        weekdays: [1, 2],
      }),
    ).toBe('Bitte zuerst einen Fahrschüler auswählen.');

    expect(
      validateSlotFinderInput({
        studentId: 'stu-1',
        dateFrom: '2026-02-30',
        dateTo: '2026-12-21',
        weekdays: [1, 2],
      }),
    ).toBe('Bitte ein gültiges Start- und Enddatum angeben.');

    expect(
      validateSlotFinderInput({
        studentId: 'stu-1',
        dateFrom: '2026-12-15',
        dateTo: '2026-12-10',
        weekdays: [1, 2],
      }),
    ).toBe('Das Enddatum muss am oder nach dem Startdatum liegen.');

    expect(
      validateSlotFinderInput({
        studentId: 'stu-1',
        dateFrom: '2026-12-08',
        dateTo: '2026-12-21',
        weekdays: [],
      }),
    ).toBe('Bitte mindestens einen Wochentag auswählen.');

    expect(
      validateSlotFinderInput({
        studentId: 'stu-1',
        dateFrom: '2026-12-08',
        dateTo: '2026-12-21',
        weekdays: [1, 2, 3],
      }),
    ).toBeNull();
  });
});
