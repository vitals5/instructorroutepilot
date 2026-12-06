import { describe, expect, it } from 'vitest';
import {
  checkVehicleSlotAvailability,
  computeVehicleUnavailableWindowsForDate,
  doesRecurringRuleMatchDate,
  findNextAvailableDateForVehicle,
  formatWeekdaysShortDe,
  getEffectiveVehicleAllowedWindowsForDate,
  previewRecurringRuleWeeks,
} from '../domain/vehicleAvailability';
import type { VehicleAvailabilityRuleDto, VehicleDto } from '../types/api';

function makeRule(
  partial: Partial<VehicleAvailabilityRuleDto>,
): VehicleAvailabilityRuleDto {
  return {
    id: partial.id ?? 'r-1',
    schoolId: 'school-1',
    vehicleId: partial.vehicleId ?? 'veh-1',
    instructorId: partial.instructorId ?? 'inst-a',
    instructorName: partial.instructorName ?? 'Kollege A',
    ruleKind: partial.ruleKind ?? 'recurring_pattern',
    recurrenceIntervalWeeks: partial.recurrenceIntervalWeeks ?? 1,
    anchorDate: partial.anchorDate ?? null,
    weekdays: partial.weekdays ?? [1, 2, 3, 4, 5],
    specificDate: partial.specificDate ?? null,
    startTime: partial.startTime ?? '08:00',
    endTime: partial.endTime ?? '18:00',
    handoverBranchId: partial.handoverBranchId ?? null,
    handoverBranchName: partial.handoverBranchName ?? null,
    handoverSpecialLocationId: partial.handoverSpecialLocationId ?? null,
    handoverSpecialLocationName: partial.handoverSpecialLocationName ?? null,
    handoverLocationLabel: partial.handoverLocationLabel ?? null,
    notes: partial.notes ?? null,
    createdByUserId: 'inst-a',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('v2.12.0 frontend vehicle availability helpers', () => {
  const sharedCar: Pick<VehicleDto, 'id' | 'availabilityMode'> = {
    id: 'veh-1',
    availabilityMode: 'scheduled_windows',
  };

  it('keeps 2-week alternating rhythm stable across EU DST transitions', () => {
    // 2026-03-29 and 2026-10-25 are EU DST transition Sundays in Europe/Berlin
    const ruleA = makeRule({
      id: 'rule-a',
      instructorId: 'inst-a',
      instructorName: 'Max',
      ruleKind: 'recurring_pattern',
      recurrenceIntervalWeeks: 2,
      anchorDate: '2026-03-16', // Monday of KW 12
      weekdays: [1, 2, 3, 4, 5],
    });
    expect(doesRecurringRuleMatchDate(ruleA, '2026-03-16')).toBe(true); // KW 12
    expect(doesRecurringRuleMatchDate(ruleA, '2026-03-23')).toBe(false); // KW 13
    expect(doesRecurringRuleMatchDate(ruleA, '2026-03-30')).toBe(true); // KW 14 (day after spring DST!)
    expect(doesRecurringRuleMatchDate(ruleA, '2026-04-06')).toBe(false); // KW 15
    expect(doesRecurringRuleMatchDate(ruleA, '2026-10-26')).toBe(true); // KW 44 (32 weeks later, day after autumn DST!)
    expect(doesRecurringRuleMatchDate(ruleA, '2026-11-02')).toBe(false); // KW 45
  });

  it('splits recurring windows on mid-day date_override_deny and unions date_override_allow', () => {
    const rules: VehicleAvailabilityRuleDto[] = [
      makeRule({
        id: 'rec-a',
        instructorId: 'inst-a',
        instructorName: 'Max',
        ruleKind: 'recurring_pattern',
        recurrenceIntervalWeeks: 1,
        weekdays: [1, 2, 3, 4, 5],
        startTime: '08:00',
        endTime: '18:00',
      }),
      makeRule({
        id: 'deny-midday',
        instructorId: 'inst-a',
        instructorName: 'Max',
        ruleKind: 'date_override_deny',
        specificDate: '2026-12-08',
        startTime: '10:00',
        endTime: '12:30',
      }),
      makeRule({
        id: 'allow-evening',
        instructorId: 'inst-a',
        instructorName: 'Max',
        ruleKind: 'date_override_allow',
        specificDate: '2026-12-08',
        startTime: '19:00',
        endTime: '20:30',
      }),
      makeRule({
        id: 'allow-b',
        instructorId: 'inst-b',
        instructorName: 'Erika',
        ruleKind: 'date_override_allow',
        specificDate: '2026-12-08',
        startTime: '10:00',
        endTime: '12:30',
      }),
    ];

    const allowedA = getEffectiveVehicleAllowedWindowsForDate({
      vehicle: sharedCar,
      rules,
      instructorId: 'inst-a',
      dateIso: '2026-12-08',
    });
    expect(allowedA.map((w) => `${w.startTime}-${w.endTime}`)).toEqual([
      '08:00-10:00',
      '12:30-18:00',
      '19:00-20:30',
    ]);

    const unavailA = computeVehicleUnavailableWindowsForDate({
      vehicle: sharedCar,
      rules,
      instructorId: 'inst-a',
      dateIso: '2026-12-08',
    });
    const middayGap = unavailA.find((g) => g.startTime === '10:00' && g.endTime === '12:30');
    expect(middayGap).toBeDefined();
    expect(middayGap?.reason).toBe('assigned_to_colleague');
    expect(middayGap?.assignedInstructorName).toBe('Erika');
  });

  it('finds next available week & checks slot availability', () => {
    const rules: VehicleAvailabilityRuleDto[] = [
      makeRule({
        id: 'rec-b-kw49',
        instructorId: 'inst-b',
        instructorName: 'Erika',
        recurrenceIntervalWeeks: 2,
        anchorDate: '2026-11-30', // KW 49
        weekdays: [1, 2, 3, 4, 5],
      }),
      makeRule({
        id: 'rec-a-kw50',
        instructorId: 'inst-a',
        instructorName: 'Max',
        recurrenceIntervalWeeks: 2,
        anchorDate: '2026-12-07', // KW 50
        weekdays: [1, 2, 3, 4, 5],
      }),
    ];

    const check = checkVehicleSlotAvailability({
      vehicle: sharedCar,
      rules,
      instructorId: 'inst-a',
      dateIso: '2026-12-01', // Tuesday KW 49
      startTime: '09:00',
      endTime: '10:30',
    });
    expect(check.available).toBe(false);
    expect(check.reason).toBe('assigned_to_colleague');
    expect(check.assignedInstructorName).toBe('Erika');
    expect(check.nextAvailableDate).toBe('2026-12-07');
    expect(check.nextAvailableIsoWeek).toBe(50);

    const next = findNextAvailableDateForVehicle({
      vehicle: sharedCar,
      rules,
      instructorId: 'inst-a',
      afterDateIso: '2026-12-04',
    });
    expect(next?.isoWeek).toBe(50);
    expect(next?.date).toBe('2026-12-07');
  });

  it('formats weekday chips and recurring KW previews cleanly', () => {
    expect(formatWeekdaysShortDe([1, 2, 3, 4, 5])).toBe('Mo–Fr');
    expect(formatWeekdaysShortDe([1, 3, 5])).toBe('Mo, Mi, Fr');
    const weeks = previewRecurringRuleWeeks('2026-12-07', 2, 3);
    expect(weeks.map((w) => w.isoWeek)).toEqual([50, 52, 1]);
  });
});
