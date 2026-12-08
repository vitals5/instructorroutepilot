import { describe, expect, it } from 'vitest';
import {
  calculateDarknessWindow,
  evaluateNightRideDarknessWarning,
  resolveSchoolDarknessOptions,
} from '../domain/darkness';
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
