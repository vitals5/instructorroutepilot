import { describe, expect, it } from 'vitest';
import {
  buildDarknessWindowsForRange,
  calculateDarknessWindow,
  isTimeRangeInDarkness,
} from '../services/darkness.js';
import type { BranchDto } from '../types.js';

describe('Seasonal solar calculation & darkness windows (Germany)', () => {
  it('computes winter sunset much earlier than summer sunset for Straubing/Bavaria', () => {
    const winter = calculateDarknessWindow('2026-12-15', 48.881, 12.573, 30);
    const summer = calculateDarknessWindow('2026-06-21', 48.881, 12.573, 30);

    // Straubing winter sunset ~16:15–16:30, so eveningDarkFrom ~16:45–17:05
    expect(winter.sunset < '17:00').toBe(true);
    expect(winter.eveningDarkFrom < '17:30').toBe(true);

    // Straubing summer sunset ~21:10–21:30, so eveningDarkFrom ~21:40–22:00
    expect(summer.sunset > '20:30').toBe(true);
    expect(summer.eveningDarkFrom > '21:00').toBe(true);
  });

  it('validates whether night lessons fall inside seasonal darkness windows', () => {
    const branches: BranchDto[] = [
      {
        id: 'br-1',
        instructorId: 'inst-1',
        name: 'Straubing',
        street: 'Stadtplatz 1',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.881,
        lng: 12.573,
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      },
    ];

    const decWindows = buildDarknessWindowsForRange('2026-12-15', '2026-12-15', branches, 30);
    expect(decWindows).toHaveLength(1);
    const dec = decWindows[0];

    // Noon is never dark
    expect(isTimeRangeInDarkness('12:00', '13:30', dec)).toBe(false);
    // 18:00–19:30 in mid-December is well after sunset + 30m
    expect(isTimeRangeInDarkness('18:00', '19:30', dec)).toBe(true);

    const junWindows = buildDarknessWindowsForRange('2026-06-21', '2026-06-21', branches, 30);
    // 18:00–19:30 in June is bright daylight
    expect(isTimeRangeInDarkness('18:00', '19:30', junWindows[0])).toBe(false);
    // 22:00–23:30 in June is dark
    expect(isTimeRangeInDarkness('22:00', '23:30', junWindows[0])).toBe(true);
  });
});
