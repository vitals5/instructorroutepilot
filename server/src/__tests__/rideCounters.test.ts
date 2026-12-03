import { describe, expect, it } from 'vitest';
import { computeCounterDelta, normalizeRideCategory } from '../services/rideCounters.js';

describe('Ride completion counter deltas (regular & special categories)', () => {
  it('increments the matching category when transitioning from confirmed/locked to completed', () => {
    const res = computeCounterDelta(
      { countedUnits: 0, countedCategory: null },
      { status: 'completed', category: 'overland', units: 2 },
    );

    expect(res.nextCountedUnits).toBe(2);
    expect(res.nextCountedCategory).toBe('overland');
    expect(res.deltasByCategory).toEqual({
      regular: 0,
      overland: 2,
      highway: 0,
      night: 0,
      special_class: 0,
    });
  });

  it('rolls back counted units cleanly when un-completing, cancelling, or changing category', () => {
    const revert = computeCounterDelta(
      { countedUnits: 2, countedCategory: 'night' },
      { status: 'confirmed', category: 'night', units: 2 },
    );
    expect(revert.nextCountedUnits).toBe(0);
    expect(revert.nextCountedCategory).toBeNull();
    expect(revert.deltasByCategory.night).toBe(-2);

    const recategorize = computeCounterDelta(
      { countedUnits: 2, countedCategory: 'regular' },
      { status: 'completed', category: 'highway', units: 3 },
    );
    expect(recategorize.deltasByCategory.regular).toBe(-2);
    expect(recategorize.deltasByCategory.highway).toBe(3);
    expect(recategorize.nextCountedUnits).toBe(3);
    expect(recategorize.nextCountedCategory).toBe('highway');
  });

  it('normalizes unknown category values safely to regular and skips practical_exam counters', () => {
    expect(normalizeRideCategory('night')).toBe('night');
    expect(normalizeRideCategory('practical_exam')).toBe('practical_exam');
    expect(normalizeRideCategory(undefined)).toBe('regular');
    expect(normalizeRideCategory('invalid')).toBe('regular');

    const examDelta = computeCounterDelta(
      { countedUnits: 0, countedCategory: null },
      { status: 'completed', category: 'practical_exam', units: 2 },
    );
    expect(examDelta.nextCountedUnits).toBe(0);
    expect(examDelta.nextCountedCategory).toBeNull();
    expect(examDelta.deltasByCategory).toEqual({
      regular: 0,
      overland: 0,
      highway: 0,
      night: 0,
      special_class: 0,
    });
  });
});
