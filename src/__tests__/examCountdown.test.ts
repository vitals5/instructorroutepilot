import { describe, expect, it } from 'vitest';
import {
  computeStudentExamCountdownPreview,
  type ComputeExamCountdownPreviewInput,
} from '../domain/examCountdown';
import type { BlockedPeriodDto, BranchDto, PlannedRideDto, WorkRulesDto } from '../types/api';

const INST_ID = 'inst-1';

const BRANCHES: BranchDto[] = [
  {
    id: 'br-1',
    instructorId: INST_ID,
    name: 'Zentrum',
    street: 'Stadtgraben 1',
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

const WORK_RULES: WorkRulesDto = {
  instructorId: INST_ID,
  activeDays: [1, 2, 3, 4, 5],
  daySchedules: {
    mon: { enabled: true, start: '08:00', end: '20:00' },
    tue: { enabled: true, start: '08:00', end: '20:00' },
    wed: { enabled: true, start: '08:00', end: '20:00' },
    thu: { enabled: true, start: '08:00', end: '20:00' },
    fri: { enabled: true, start: '08:00', end: '20:00' },
    sat: { enabled: false, start: '08:00', end: '14:00' },
    sun: { enabled: false, start: '08:00', end: '14:00' },
  },
  startTime: '08:00',
  endTime: '20:00',
  bufferMinutes: 10,
  vehicleSwitchBufferMinutes: 20,
  defaultLessonDurationMin: 45,
  federalState: 'BY',
  b197ManualFromLesson: 5,
  b197ManualLessonCount: 10,
  routingSettings: {
    enableExternalRouting: false,
    osrmBaseUrl: 'https://router.project-osrm.org',
    geocodingMode: 'address',
  },
};

function makeStudent(
  overrides: Partial<ComputeExamCountdownPreviewInput['student']> = {},
): ComputeExamCountdownPreviewInput['student'] {
  return {
    id: 'stu-1',
    licenseClass: 'B197',
    completedOverlandUnits: 5,
    completedHighwayUnits: 4,
    completedNightUnits: 3,
    completedSpecialUnits: 0,
    desiredLessonsPerWeek: 3,
    lessonDurationMin: 45,
    availabilities: [],
    practicalExamDate: '2026-03-22',
    practicalExamTime: '09:00',
    practicalExamStatus: 'scheduled',
    estimatedRemainingRegularUnits: 8,
    examCountdownBufferDays: 2,
    examAutoAdjustWeeklyTarget: false,
    practicalExamFailedAt: null,
    ...overrides,
  };
}

describe('computeStudentExamCountdownPreview', () => {
  it('computes 3.0 Std./Woche for 21d countdown, 2d buffer, 8 remaining units and subtracts blocked days & active rides', () => {
    const base = computeStudentExamCountdownPreview({
      student: makeStudent(),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });

    expect(base).not.toBeNull();
    expect(base!.daysUntilExam).toBe(21);
    expect(base!.effectiveCutoffDateIso).toBe('2026-03-20');
    expect(base!.totalRemainingUnits).toBe(8);
    expect(base!.requiredUnitsPerWeek).toBe(3);

    // 7 blocked vacation days leave 12 effective calendar days (< 2 weeks) -> higher weekly target
    const blockedPeriods: BlockedPeriodDto[] = [
      {
        id: 'bp-1',
        instructorId: INST_ID,
        startDate: '2026-03-09',
        endDate: '2026-03-15',
        reason: 'vacation',
        label: 'Urlaub',
      },
    ];
    const withVacation = computeStudentExamCountdownPreview({
      student: makeStudent(),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods,
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(withVacation!.requiredUnitsPerWeek).toBeGreaterThan(3);

    // Active future training ride (90m = 2 units) reduces remaining units (8 -> 6), practical_exam ride does not
    const schoolLessons: PlannedRideDto[] = [
      {
        id: 'ride-1',
        instructorId: INST_ID,
        studentId: 'stu-1',
        branchId: 'br-1',
        vehicleId: 'veh-1',
        secondaryVehicleId: null,
        transmission: 'manual',
        vehicleCode: 'SR-1',
        vehicleLabel: 'Golf',
        secondaryVehicleCode: null,
        secondaryVehicleLabel: null,
        category: 'regular',
        date: '2026-03-04',
        startTime: '10:00',
        endTime: '11:30',
        durationMin: 90,
        pickupType: 'home',
        pickupLabel: 'Wohnort',
        pickupAddress: 'Test 1',
        pickupLat: null,
        pickupLng: null,
        dropoffType: 'home',
        dropoffLabel: 'Wohnort',
        dropoffAddress: 'Test 1',
        dropoffLat: null,
        dropoffLng: null,
        estimatedDeadheadMin: 0,
        estimatedDeadheadKm: 0,
        status: 'confirmed',
        aiNote: null,
        source: 'manual',
      },
      {
        id: 'ride-exam',
        instructorId: INST_ID,
        studentId: 'stu-1',
        branchId: 'br-1',
        vehicleId: 'veh-1',
        secondaryVehicleId: null,
        transmission: 'manual',
        vehicleCode: 'SR-1',
        vehicleLabel: 'Golf',
        secondaryVehicleCode: null,
        secondaryVehicleLabel: null,
        category: 'practical_exam',
        date: '2026-03-22',
        startTime: '09:00',
        endTime: '10:30',
        durationMin: 90,
        pickupType: 'branch',
        pickupLabel: 'Zentrum',
        pickupAddress: 'Stadtgraben 1',
        pickupLat: null,
        pickupLng: null,
        dropoffType: 'branch',
        dropoffLabel: 'Zentrum',
        dropoffAddress: 'Stadtgraben 1',
        dropoffLat: null,
        dropoffLng: null,
        estimatedDeadheadMin: 0,
        estimatedDeadheadKm: 0,
        status: 'locked',
        aiNote: null,
        source: 'manual',
      },
    ];
    const withLessons = computeStudentExamCountdownPreview({
      student: makeStudent(),
      schoolLessons,
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(withLessons!.futurePlannedUnits).toBe(2);
    expect(withLessons!.totalRemainingUnits).toBe(6);
    expect(withLessons!.examCalendarRideId).toBe('ride-exam');
  });

  it('classifies on_track, tight (paceExceedsDesired & tight ratio 1.0-1.3x), and critical_bottleneck', () => {
    const onTrack = computeStudentExamCountdownPreview({
      student: makeStudent({
        desiredLessonsPerWeek: 4,
        estimatedRemainingRegularUnits: 4,
        availabilities: [
          {
            id: 'av-1',
            studentId: 'stu-1',
            dayOfWeek: 1,
            specificDate: null,
            startTime: '08:00',
            endTime: '18:00',
            pickupOverrideAddress: null,
            isExclusion: false,
            note: null,
          },
          {
            id: 'av-2',
            studentId: 'stu-1',
            dayOfWeek: 3,
            specificDate: null,
            startTime: '08:00',
            endTime: '18:00',
            pickupOverrideAddress: null,
            isExclusion: false,
            note: null,
          },
        ],
      }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(onTrack!.readinessStatus).toBe('on_track');

    // Only 1 Friday slot x 90m -> max 2 units/week * ~3 Fridays = ~6 units < 8 open -> critical_bottleneck
    const bottleneck = computeStudentExamCountdownPreview({
      student: makeStudent({
        desiredLessonsPerWeek: 3,
        estimatedRemainingRegularUnits: 8,
        availabilities: [
          {
            id: 'av-fri',
            studentId: 'stu-1',
            dayOfWeek: 5,
            specificDate: null,
            startTime: '14:00',
            endTime: '15:30',
            pickupOverrideAddress: null,
            isExclusion: false,
            note: null,
          },
        ],
      }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(bottleneck!.readinessStatus).toBe('critical_bottleneck');

    // Tight coverage ratio (8 available capacity units for 8 needed -> 1.0x)
    const tightRatio = computeStudentExamCountdownPreview({
      student: makeStudent({
        desiredLessonsPerWeek: 4,
        estimatedRemainingRegularUnits: 8,
        availabilities: [
          {
            id: 'av-mon',
            studentId: 'stu-1',
            dayOfWeek: 1,
            specificDate: null,
            startTime: '14:00',
            endTime: '16:15',
            pickupOverrideAddress: null,
            isExclusion: false,
            note: null,
          },
        ],
      }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(tightRatio!.availableCapacityUnitsUntilExam).toBe(9);
    expect(tightRatio!.availabilityCoverageRatio).toBeLessThanOrEqual(1.3);
    expect(tightRatio!.readinessStatus).toBe('tight');

    // Extreme weekly load (> 6 units/week) -> critical_bottleneck even without availability slots
    const extreme = computeStudentExamCountdownPreview({
      student: makeStudent({
        practicalExamDate: '2026-03-10',
        estimatedRemainingRegularUnits: 8,
        desiredLessonsPerWeek: 4,
      }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-01',
    });
    expect(extreme!.requiredUnitsPerWeek).toBeGreaterThan(6);
    expect(extreme!.readinessStatus).toBe('critical_bottleneck');
  });

  it('triggers seasonal May/June night drive warning when open night units collide with late sunset', () => {
    const summer = computeStudentExamCountdownPreview({
      student: makeStudent({
        completedNightUnits: 0,
        estimatedRemainingRegularUnits: 0,
        practicalExamDate: '2026-06-25',
        desiredLessonsPerWeek: 2,
      }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-06-01',
    });

    expect(summer!.openNightUnits).toBe(3);
    expect(summer!.possibleNightEveningsUntilExam).toBe(0);
    expect(summer!.nightDriveWarning).toBeTruthy();
    expect(summer!.readinessStatus).toBe('critical_bottleneck');
  });

  it('computes 14-day legal retake period for failed exams', () => {
    const failed = computeStudentExamCountdownPreview({
      student: makeStudent({
        practicalExamStatus: 'failed',
        practicalExamFailedAt: '2026-03-01',
      }),
      schoolLessons: [],
      workRules: WORK_RULES,
      blockedPeriods: [],
      branches: BRANCHES,
      todayIso: '2026-03-05',
    });

    expect(failed!.examStatus).toBe('failed');
    expect(failed!.failedRetakeEarliestDateIso).toBe('2026-03-15');
    expect(failed!.failedRetakeRemainingDays).toBe(10);
    expect(failed!.readinessStatus).toBe('tight');
  });
});
