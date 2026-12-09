import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG,
  buildSpecialRidePackagePlan,
  computeRecommendedSpecialBlock,
  computeRemainingSpecialRideUnits,
  evaluateSpecialBlockExcessWarning,
  getPreferredUnitsForSpecialCategory,
  resolveSpecialRideChainConfig,
} from '../domain/specialRideChains';
import type { PlannedRideDto, StudentDto } from '../types/api';

function makeStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: 'stu-1',
    instructorId: 'inst-1',
    email: 'anna@example.de',
    hasLogin: true,
    fullName: 'Anna Weber',
    shortCode: 'AW',
    phone: null,
    homeStreet: 'Hauptstr. 1',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.88,
    homeLng: 12.57,
    defaultBranchId: 'br-1',
    licenseClass: 'B',
    completedLessonsCount: 4,
    completedRegularUnits: 4,
    completedOverlandUnits: 0,
    completedHighwayUnits: 0,
    completedNightUnits: 0,
    completedSpecialUnits: 0,
    b197SwitchAtLesson: null,
    vehicleOverrideId: null,
    secondaryVehicleOverrideId: null,
    transmissionOverride: null,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    notes: null,
    isActive: true,
    availabilities: [],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-1',
      vehicleCode: 'SR-RP 1',
      vehicleLabel: 'VW Golf',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: {
      overland: 5,
      highway: 4,
      night: 3,
      specialClass: 0,
    },
    ...overrides,
  };
}

function makeRide(overrides: Partial<PlannedRideDto> = {}): PlannedRideDto {
  return {
    id: 'ride-1',
    instructorId: 'inst-1',
    studentId: 'stu-1',
    branchId: 'br-1',
    vehicleId: 'veh-1',
    secondaryVehicleId: null,
    transmission: 'manual',
    vehicleCode: 'SR-RP 1',
    vehicleLabel: 'VW Golf',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category: 'overland',
    date: '2026-12-15',
    startTime: '09:00',
    endTime: '10:30',
    durationMin: 90,
    unitsCount: 2,
    pickupType: 'home',
    pickupLabel: 'Anna',
    pickupAddress: 'Hauptstr. 1, 94315 Straubing',
    pickupLat: 48.88,
    pickupLng: 12.57,
    dropoffType: 'home',
    dropoffLabel: 'Anna',
    dropoffAddress: 'Hauptstr. 1, 94315 Straubing',
    dropoffLat: 48.88,
    dropoffLng: 12.57,
    estimatedDeadheadMin: 5,
    estimatedDeadheadKm: 3,
    status: 'confirmed',
    aiNote: null,
    source: 'manual',
    isPublished: true,
    ...overrides,
  };
}

describe('Special Ride Chain Optimizer & Bundling Domain (v2.19.0)', () => {
  it('resolves school defaults and overrides from AI planning options cleanly', () => {
    expect(resolveSpecialRideChainConfig(null, null)).toEqual(DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG);

    const fromSchool = resolveSpecialRideChainConfig({
      overlandPreferredUnits: 3,
      highwayPreferredUnits: 4,
      nightPreferredUnits: 2,
      specialRideChainMode: 'strict_bundled',
    });
    expect(fromSchool).toEqual({
      overlandPreferredUnits: 3,
      highwayPreferredUnits: 4,
      nightPreferredUnits: 2,
      specialRideChainMode: 'strict_bundled',
    });

    const overridden = resolveSpecialRideChainConfig(fromSchool, {
      specialRideChainMode: 'prefer_bundled',
      specialRidePreferredUnits: { overland: 99, highway: 0 },
    });
    expect(overridden).toEqual({
      overlandPreferredUnits: 6,
      highwayPreferredUnits: 1,
      nightPreferredUnits: 2,
      specialRideChainMode: 'prefer_bundled',
    });

    expect(getPreferredUnitsForSpecialCategory('overland', overridden)).toBe(6);
    expect(getPreferredUnitsForSpecialCategory('highway', overridden)).toBe(1);
    expect(getPreferredUnitsForSpecialCategory('night', overridden)).toBe(2);
    expect(getPreferredUnitsForSpecialCategory('regular', overridden)).toBeNull();
  });

  it('builds balanced special ride package breakdowns', () => {
    expect(buildSpecialRidePackagePlan(5, 3)).toEqual([3, 2]);
    expect(buildSpecialRidePackagePlan(4, 2)).toEqual([2, 2]);
    expect(buildSpecialRidePackagePlan(7, 3)).toEqual([3, 3, 1]);
    expect(buildSpecialRidePackagePlan(1, 3)).toEqual([1]);
    expect(buildSpecialRidePackagePlan(0, 3)).toEqual([]);
  });

  it('computes remaining special ride units without double-counting completed lessons', () => {
    const student = makeStudent({
      completedOverlandUnits: 2,
      completedHighwayUnits: 1,
      completedNightUnits: 1,
    });
    const lessons: PlannedRideDto[] = [
      // Completed rides are already reflected in completedOverlandUnits -> must NOT be counted again
      makeRide({ id: 'r-done', category: 'overland', status: 'completed', durationMin: 90, unitsCount: 2 }),
      // Active confirmed ride -> counts toward scheduled
      makeRide({ id: 'r-sched', category: 'overland', status: 'confirmed', durationMin: 45, unitsCount: 1 }),
      // Cancelled ride -> must NOT be counted
      makeRide({ id: 'r-canc', category: 'highway', status: 'cancelled_by_student', durationMin: 90, unitsCount: 2 }),
      // Ride currently being edited (excluded) -> must NOT reduce remaining
      makeRide({ id: 'r-edit', category: 'highway', status: 'draft', durationMin: 90, unitsCount: 2 }),
    ];

    const summary = computeRemainingSpecialRideUnits({
      student,
      activeLessons: lessons,
      excludeLessonId: 'r-edit',
    });

    expect(summary.overland).toEqual({
      required: 5,
      completed: 2,
      scheduled: 1,
      remaining: 2,
    });
    expect(summary.highway).toEqual({
      required: 4,
      completed: 1,
      scheduled: 0,
      remaining: 3,
    });
    expect(summary.night).toEqual({
      required: 3,
      completed: 1,
      scheduled: 0,
      remaining: 2,
    });
  });

  it('recommends 135 Min. (3 Einh.) for 3 remaining overland units and auto-caps to 45 Min. when 1 highway unit remains', () => {
    const schoolCfg = {
      overlandPreferredUnits: 3,
      highwayPreferredUnits: 2,
      nightPreferredUnits: 2,
      specialRideChainMode: 'prefer_bundled' as const,
    };

    const studentWith3Overland = makeStudent({
      completedOverlandUnits: 2, // 5 - 2 = 3 remaining
      completedHighwayUnits: 3, // 4 - 3 = 1 remaining
    });

    const recOverland = computeRecommendedSpecialBlock({
      category: 'overland',
      student: studentWith3Overland,
      schoolConfig: schoolCfg,
    });
    expect(recOverland.isBundledSpecial).toBe(true);
    expect(recOverland.remainingUnits).toBe(3);
    expect(recOverland.recommendedUnits).toBe(3);
    expect(recOverland.recommendedDurationMin).toBe(135);
    expect(recOverland.wasCappedToRemaining).toBe(false);
    expect(recOverland.allRequiredAlreadyDone).toBe(false);
    expect(recOverland.packageBreakdown).toEqual([3]);

    const recHighwayCapped = computeRecommendedSpecialBlock({
      category: 'highway',
      student: studentWith3Overland,
      schoolConfig: schoolCfg,
    });
    expect(recHighwayCapped.isBundledSpecial).toBe(true);
    expect(recHighwayCapped.preferredUnits).toBe(2);
    expect(recHighwayCapped.remainingUnits).toBe(1);
    expect(recHighwayCapped.recommendedUnits).toBe(1);
    expect(recHighwayCapped.recommendedDurationMin).toBe(45);
    expect(recHighwayCapped.wasCappedToRemaining).toBe(true);
    expect(recHighwayCapped.allRequiredAlreadyDone).toBe(false);
    expect(recHighwayCapped.packageBreakdown).toEqual([1]);

    const recDone = computeRecommendedSpecialBlock({
      category: 'night',
      student: makeStudent({ completedNightUnits: 3 }),
      schoolConfig: schoolCfg,
    });
    expect(recDone.remainingUnits).toBe(0);
    expect(recDone.recommendedUnits).toBe(1);
    expect(recDone.recommendedDurationMin).toBe(45);
    expect(recDone.allRequiredAlreadyDone).toBe(true);

    const recRegular = computeRecommendedSpecialBlock({
      category: 'regular',
      student: studentWith3Overland,
      schoolConfig: schoolCfg,
    });
    expect(recRegular.isBundledSpecial).toBe(false);
  });

  it('produces excess warnings only when proposed units exceed remaining special ride requirements', () => {
    const student = makeStudent({ completedHighwayUnits: 3 }); // 1 highway remaining
    const rec = computeRecommendedSpecialBlock({
      category: 'highway',
      student,
      schoolConfig: DEFAULT_SPECIAL_RIDE_CHAIN_CONFIG,
    });

    expect(
      evaluateSpecialBlockExcessWarning({
        category: 'highway',
        proposedUnits: 1,
        recommendation: rec,
      }),
    ).toBeNull();

    const warn = evaluateSpecialBlockExcessWarning({
      category: 'highway',
      proposedUnits: 2,
      recommendation: rec,
    });
    expect(warn).not.toBeNull();
    expect(warn?.exceeded).toBe(true);
    expect(warn?.excessUnits).toBe(1);
    expect(warn?.message).toContain('nur noch 1 offene Autobahn-Einheit');

    const regRec = computeRecommendedSpecialBlock({
      category: 'regular',
      student,
    });
    expect(
      evaluateSpecialBlockExcessWarning({
        category: 'regular',
        proposedUnits: 4,
        recommendation: regRec,
      }),
    ).toBeNull();
  });
});
