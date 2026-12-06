import { describe, expect, it } from 'vitest';
import {
  SCHEDULE_TIME_BLOCK_QUICK_PRESETS,
  computeEffectiveBlockWindow,
  computeScheduleTimeBlockDaySummary,
  doesScheduleTimeBlockApplyToInstructor,
  findLocalRidesConflictingWithBlock,
} from '../domain/scheduleTimeBlocks';
import type { PlannedRideDto, ScheduleTimeBlockDto, StudentDto } from '../types/api';

function makeBlock(overrides: Partial<ScheduleTimeBlockDto> = {}): ScheduleTimeBlockDto {
  return {
    id: 'tb-1',
    schoolId: 'school-1',
    instructorId: 'inst-1',
    instructorName: 'Max Fahrlehrer',
    branchId: 'br-1',
    branchName: 'Filiale Mitte',
    branchAddress: 'Stadtplatz 1, 94315 Straubing',
    branchLat: 48.88,
    branchLng: 12.57,
    blockCategory: 'theory_class',
    title: 'Theorieunterricht',
    blockDate: '2026-12-10',
    startTime: '18:00',
    endTime: '19:30',
    bufferBeforeMin: 15,
    bufferAfterMin: 0,
    effectiveStartTime: '17:45',
    effectiveEndTime: '19:30',
    durationMin: 90,
    createdAt: '2026-12-06T10:00:00Z',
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
    vehicleCode: 'SR-A1',
    vehicleLabel: 'VW Golf',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category: 'regular',
    date: '2026-12-10',
    startTime: '18:15',
    endTime: '19:00',
    durationMin: 45,
    pickupType: 'home',
    pickupLabel: 'Zuhause',
    pickupAddress: 'Musterstr. 1',
    pickupLat: null,
    pickupLng: null,
    dropoffType: 'home',
    dropoffLabel: 'Zuhause',
    dropoffAddress: 'Musterstr. 1',
    dropoffLat: null,
    dropoffLng: null,
    estimatedDeadheadMin: 5,
    estimatedDeadheadKm: 2,
    status: 'confirmed',
    aiNote: null,
    source: 'manual',
    ...overrides,
  };
}

function makeStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: 'stu-1',
    instructorId: 'inst-1',
    email: 'anna@schueler.de',
    hasLogin: true,
    fullName: 'Anna Schüler',
    shortCode: 'AS',
    phone: '',
    licenseClass: 'B',
    homeStreet: 'Musterstr. 1',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: null,
    homeLng: null,
    defaultBranchId: 'br-1',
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
    estimatedRemainingRegularUnits: 12,
    availabilities: [],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-1',
      vehicleCode: 'SR-A1',
      vehicleLabel: 'VW Golf',
      reason: 'Klasse B Standard',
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

describe('scheduleTimeBlocks client domain helpers', () => {
  it('calculates effective window with buffers and clamps to midnight boundaries', () => {
    const evening = computeEffectiveBlockWindow({
      startTime: '18:00',
      endTime: '19:30',
      bufferBeforeMin: 15,
      bufferAfterMin: 10,
    });
    expect(evening.effectiveStartTime).toBe('17:45');
    expect(evening.effectiveEndTime).toBe('19:40');
    expect(evening.durationMin).toBe(90);

    const clamped = computeEffectiveBlockWindow({
      startTime: '00:10',
      endTime: '23:50',
      bufferBeforeMin: 30,
      bufferAfterMin: 30,
    });
    expect(clamped.effectiveStartTime).toBe('00:00');
    expect(clamped.effectiveEndTime).toBe('23:59');
  });

  it('matches instructor-scoped and school-wide time blocks accurately', () => {
    expect(doesScheduleTimeBlockApplyToInstructor({ instructorId: 'inst-1' }, 'inst-1')).toBe(
      true,
    );
    expect(doesScheduleTimeBlockApplyToInstructor({ instructorId: 'inst-1' }, 'inst-2')).toBe(
      false,
    );
    expect(doesScheduleTimeBlockApplyToInstructor({ instructorId: null }, 'inst-2')).toBe(
      true,
    );
    expect(doesScheduleTimeBlockApplyToInstructor({ instructorId: null }, null)).toBe(true);
  });

  it('aggregates theory and other non-FahrlG duty minutes separately per day and instructor', () => {
    const blocks: ScheduleTimeBlockDto[] = [
      makeBlock({
        id: 'tb-theory',
        instructorId: 'inst-1',
        blockCategory: 'theory_class',
        startTime: '18:00',
        endTime: '19:30',
      }),
      makeBlock({
        id: 'tb-school-meeting',
        instructorId: null,
        blockCategory: 'team_meeting',
        title: 'Team-Besprechung',
        startTime: '12:00',
        endTime: '13:00',
      }),
      makeBlock({
        id: 'tb-other-instructor',
        instructorId: 'inst-2',
        blockCategory: 'theory_class',
        startTime: '17:00',
        endTime: '18:30',
      }),
      makeBlock({
        id: 'tb-other-day',
        blockDate: '2026-12-11',
        startTime: '18:00',
        endTime: '19:30',
      }),
    ];

    const summary = computeScheduleTimeBlockDaySummary({
      blocks,
      instructorId: 'inst-1',
      date: '2026-12-10',
    });

    expect(summary).toEqual({
      blocksCount: 2,
      theoryMinutes: 90,
      otherDutyMinutes: 60,
      totalDutyMinutes: 150,
    });
  });

  it('detects core and buffer conflicts with active rides while respecting scope', () => {
    const students = [
      makeStudent({ id: 'stu-1', fullName: 'Anna Schüler' }),
      makeStudent({ id: 'stu-2', fullName: 'Ben Schüler' }),
    ];
    const lessons: PlannedRideDto[] = [
      makeRide({ id: 'r-core', startTime: '18:15', endTime: '19:00', studentId: 'stu-1' }),
      makeRide({ id: 'r-buf', startTime: '17:15', endTime: '17:50', studentId: 'stu-2' }),
      makeRide({
        id: 'r-cancelled',
        startTime: '18:00',
        endTime: '19:30',
        status: 'cancelled',
      }),
      makeRide({
        id: 'r-other-inst',
        instructorId: 'inst-2',
        startTime: '18:15',
        endTime: '19:00',
      }),
    ];

    const instConflicts = findLocalRidesConflictingWithBlock({
      block: {
        instructorId: 'inst-1',
        blockDate: '2026-12-10',
        startTime: '18:00',
        endTime: '19:30',
        bufferBeforeMin: 15,
        bufferAfterMin: 0,
      },
      lessons,
      students,
    });

    expect(instConflicts.map((c) => `${c.rideId}:${c.overlapType}`)).toEqual([
      'r-buf:buffer',
      'r-core:core',
    ]);

    const schoolWideConflicts = findLocalRidesConflictingWithBlock({
      block: {
        instructorId: null,
        blockDate: '2026-12-10',
        startTime: '18:00',
        endTime: '19:30',
        bufferBeforeMin: 0,
        bufferAfterMin: 0,
      },
      lessons,
      students,
    });
    expect(schoolWideConflicts.map((c) => c.rideId)).toEqual(['r-core', 'r-other-inst']);
  });

  it('provides valid quick presets with startTime strictly before endTime', () => {
    expect(SCHEDULE_TIME_BLOCK_QUICK_PRESETS.length).toBeGreaterThanOrEqual(3);
    for (const preset of SCHEDULE_TIME_BLOCK_QUICK_PRESETS) {
      expect(preset.title.trim().length).toBeGreaterThan(0);
      expect(preset.startTime < preset.endTime).toBe(true);
    }
  });
});
