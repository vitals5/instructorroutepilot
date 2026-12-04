import { describe, expect, it } from 'vitest';
import {
  createAnonymizationSession,
  findLeakedStudentPii,
} from '../services/anonymizer.js';
import { computeGapFillerCandidates } from '../services/gapFillers.js';
import {
  findActiveIntensivePeriodForDate,
  getEffectiveMaxBlockUnitsForDate,
  getEffectiveWeeklyTargetForDates,
} from '../services/intensivePeriods.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import { findMatchingAvailabilitySlotForRide } from '../services/studentLocations.js';
import { isStudentAvailableForWindow, validateSchedulePlan } from '../services/validator.js';
import type {
  BranchDto,
  PlannedRideDto,
  StudentDto,
  StudentIntensivePeriodDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

const BRANCH: BranchDto = {
  id: 'br-1',
  instructorId: 'inst-1',
  schoolId: 'school-1',
  name: 'Filiale Mitte',
  street: 'Marienplatz 1',
  postalCode: '80331',
  city: 'München',
  lat: 48.137,
  lng: 11.575,
  color: '#0f766e',
  isDefaultStart: true,
  isDefaultEnd: true,
  isActive: true,
};

const WORK_RULES: WorkRulesDto = {
  instructorId: 'inst-1',
  activeDays: [1, 2, 3, 4, 5],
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

const VEH_MANUAL: VehicleDto = {
  id: 'veh-m',
  instructorId: 'inst-1',
  schoolId: 'school-1',
  code: 'M-1',
  label: 'Schaltwagen',
  vehicleType: 'car_manual',
  transmission: 'manual',
  compatibleClasses: ['B', 'B197'],
  homeLocation: '',
  homeBranchId: 'br-1',
  usedPrivately: false,
  isDefaultForTransmission: true,
  isActive: true,
  color: '#0f766e',
};

const INTENSIVE_PERIOD: StudentIntensivePeriodDto = {
  id: 'ip-1',
  studentId: 'stu-int',
  schoolId: 'school-1',
  title: 'Sommerferien',
  startDate: '2027-07-26',
  endDate: '2027-08-06',
  dailyStartTime: '08:00',
  dailyEndTime: '18:00',
  activeWeekdays: [1, 2, 3, 4, 5],
  weekdaySchedules: null,
  intensiveUnitsPerWeek: 8,
  intensiveMaxBlockUnits: 4,
  focusGoal: 'Sonderfahrten-Block abschließen',
  defaultPickupLocationId: null,
  defaultDropoffLocationType: 'same_as_pickup',
  defaultDropoffLocationId: null,
};

function makeStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: overrides.id ?? 'stu-1',
    schoolId: 'school-1',
    instructorId: 'inst-1',
    primaryInstructorId: 'inst-1',
    email: 'stu@example.com',
    hasLogin: true,
    fullName: 'Ferien Schüler',
    shortCode: 'FS',
    phone: '+491700000',
    homeStreet: 'Tal 10',
    homePostalCode: '80331',
    homeCity: 'München',
    homeLat: 48.136,
    homeLng: 11.577,
    defaultBranchId: 'br-1',
    licenseClass: 'B',
    completedLessonsCount: 6,
    completedRegularUnits: 6,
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
    accountStatus: 'active',
    notes: null,
    isActive: true,
    savedLocations: [
      {
        id: 'loc-home',
        studentId: overrides.id ?? 'stu-1',
        label: 'Wohnort',
        locationCategory: 'home',
        street: 'Tal 10',
        postalCode: '80331',
        city: 'München',
        latitude: 48.136,
        longitude: 11.577,
        isDefaultHome: true,
      },
      {
        id: 'loc-school',
        studentId: overrides.id ?? 'stu-1',
        label: 'Gymnasium',
        locationCategory: 'school',
        street: 'Maximilianstraße 1',
        postalCode: '80539',
        city: 'München',
        latitude: 48.139,
        longitude: 11.582,
        isDefaultHome: false,
      },
    ],
    availabilities: [
      {
        id: 'av-reg',
        studentId: overrides.id ?? 'stu-1',
        dayOfWeek: 1,
        specificDate: null,
        startTime: '15:30',
        endTime: '18:30',
        pickupLocationType: 'student_location',
        pickupLocationId: 'loc-school',
        dropoffLocationType: 'same_as_pickup',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
    ],
    intensivePeriods: [],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-m',
      vehicleCode: 'M-1',
      vehicleLabel: 'Schaltwagen',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    ...overrides,
  };
}

describe('intensivePeriods', () => {
  it('switches automatically back to normal availabilities, target, and max block after endDate', () => {
    const stu = makeStudent({
      id: 'stu-int',
      desiredLessonsPerWeek: 2,
      intensivePeriods: [INTENSIVE_PERIOD],
    });

    // Innerhalb des Ferienzeitraums (Mo 2027-07-26)
    expect(findActiveIntensivePeriodForDate(stu.intensivePeriods, '2027-07-26')?.id).toBe('ip-1');
    expect(getEffectiveWeeklyTargetForDates(stu, ['2027-07-26', '2027-07-27'])).toBe(8);
    expect(getEffectiveMaxBlockUnitsForDate(stu, '2027-07-26', 2)).toBe(4);
    expect(isStudentAvailableForWindow(stu, '2027-07-26', 9 * 60, 11 * 60 + 15).available).toBe(
      true,
    );
    const matchedSlot = findMatchingAvailabilitySlotForRide(stu, '2027-07-26', 9 * 60, 11 * 60);
    expect(matchedSlot?.startTime).toBe('08:00');
    expect(matchedSlot?.pickupLocationId).toBeNull(); // Ferien-Standard Wohnort statt Schule!

    // Nach Ablauf von end_date (Mo 2027-08-09): automatische Rückkehr zum Normalmodus
    expect(findActiveIntensivePeriodForDate(stu.intensivePeriods, '2027-08-09')).toBeNull();
    expect(getEffectiveWeeklyTargetForDates(stu, ['2027-08-09', '2027-08-10'])).toBe(2);
    expect(getEffectiveMaxBlockUnitsForDate(stu, '2027-08-09', 2)).toBe(2);
    expect(isStudentAvailableForWindow(stu, '2027-08-09', 9 * 60, 10 * 60 + 30).available).toBe(
      false,
    );
    expect(isStudentAvailableForWindow(stu, '2027-08-09', 16 * 60, 17 * 60 + 30).available).toBe(
      true,
    );
  });

  it('still blocks rides overlapping student exclusions during an active intensive period', () => {
    const stu = makeStudent({
      id: 'stu-int',
      intensivePeriods: [INTENSIVE_PERIOD],
      availabilities: [
        {
          id: 'ex-doc',
          studentId: 'stu-int',
          dayOfWeek: null,
          specificDate: '2027-07-28',
          startTime: '10:00',
          endTime: '12:00',
          pickupOverrideAddress: null,
          isExclusion: true,
          note: 'Arzttermin',
        },
      ],
    });
    expect(isStudentAvailableForWindow(stu, '2027-07-28', 10 * 60 + 30, 11 * 60 + 15).available).toBe(
      false,
    );
    expect(isStudentAvailableForWindow(stu, '2027-07-28', 8 * 60, 9 * 60 + 30).available).toBe(true);
  });

  it('passes is_intensive_course metadata to AI prompt without leaking student PII', () => {
    const stuInt = makeStudent({
      id: 'stu-int',
      fullName: 'Emilia Ferienkind',
      homeStreet: 'Geheimweg 77',
      intensivePeriods: [INTENSIVE_PERIOD],
    });
    const session = createAnonymizationSession({
      branches: [BRANCH],
      vehicles: [VEH_MANUAL],
      students: [stuInt],
      lockedLessons: [],
      workRules: WORK_RULES,
      rangeStart: '2027-07-26',
      rangeEnd: '2027-07-30',
    });

    const prompts = buildSchedulingPrompts({
      rangeStart: '2027-07-26',
      rangeEnd: '2027-07-30',
      branches: [BRANCH],
      vehicles: [VEH_MANUAL],
      students: [stuInt],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      existingSession: session,
      planningOptions: {
        enabledCategories: ['regular', 'overland', 'highway'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
    });

    expect(prompts.userPrompt).toContain('"is_intensive_course": true');
    expect(prompts.userPrompt).toContain('"intensive_units_per_week": 8');
    expect(prompts.userPrompt).toContain('"intensive_max_block_units": 4');
    expect(prompts.userPrompt).toContain('Ferien- & Intensivkurs-Modus');
    expect(findLeakedStudentPii(prompts.userPrompt, [stuInt], [BRANCH], [VEH_MANUAL], null, [])).toEqual([]);
  });

  it('validates 3-unit intensive blocks while still rejecting 3-unit regular blocks and enforcing EV charging limits', () => {
    const stuInt = makeStudent({
      id: 'stu-int',
      intensivePeriods: [INTENSIVE_PERIOD],
    });
    const stuReg = makeStudent({
      id: 'stu-reg',
      fullName: 'Regulär Max',
      availabilities: [
        {
          id: 'av-r',
          studentId: 'stu-reg',
          dayOfWeek: 1,
          specificDate: null,
          startTime: '08:00',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });

    const evVeh: VehicleDto = {
      ...VEH_MANUAL,
      id: 'veh-ev',
      code: 'E-1',
      vehicleType: 'car_automatic',
      transmission: 'automatic',
      compatibleClasses: ['B', 'B78', 'B197'],
      isElectric: true,
      maxConsecutiveDriveMinutes: 120,
      requiredChargeDurationMinutes: 30,
    };

    const threeUnitIntensiveRide: PlannedRideDto = {
      id: 'r-int-3',
      instructorId: 'inst-1',
      studentId: 'stu-int',
      branchId: 'br-1',
      vehicleId: 'veh-m',
      secondaryVehicleId: null,
      transmission: 'manual',
      vehicleCode: 'M-1',
      vehicleLabel: 'Schaltwagen',
      category: 'overland',
      date: '2027-07-26',
      startTime: '08:00',
      endTime: '10:15',
      durationMin: 135,
      pickupType: 'home',
      pickupLabel: 'Wohnort',
      pickupAddress: '',
      dropoffType: 'home',
      dropoffLabel: 'Wohnort',
      dropoffAddress: '',
      estimatedDeadheadMin: 0,
      estimatedDeadheadKm: 0,
      status: 'draft',
      aiNote: null,
      source: 'ai',
    };

    const threeUnitRegularRide: PlannedRideDto = {
      ...threeUnitIntensiveRide,
      id: 'r-reg-3',
      studentId: 'stu-reg',
      startTime: '13:00',
      endTime: '15:15',
      durationMin: 135,
    };

    const issuesMixed = validateSchedulePlan([threeUnitIntensiveRide, threeUnitRegularRide], [], {
      instructorId: 'inst-1',
      rangeStart: '2027-07-26',
      rangeEnd: '2027-07-26',
      branches: [BRANCH],
      vehicles: [VEH_MANUAL],
      students: [stuInt, stuReg],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular', 'overland'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
    });
    expect(
      issuesMixed.filter((i) => i.code === 'MAX_BLOCK_EXCEEDED').map((i) => i.lessonId),
    ).toEqual(['r-reg-3']);

    // E-Auto-Limit (120 Min.) greift auch bei 180-Min.-Intensivblock
    const evIntensiveRide: PlannedRideDto = {
      ...threeUnitIntensiveRide,
      id: 'r-ev-4',
      vehicleId: 'veh-ev',
      transmission: 'automatic',
      vehicleCode: 'E-1',
      endTime: '11:00',
      durationMin: 180,
    };
    const evIssues = validateSchedulePlan([evIntensiveRide], [], {
      instructorId: 'inst-1',
      rangeStart: '2027-07-26',
      rangeEnd: '2027-07-26',
      branches: [BRANCH],
      vehicles: [evVeh],
      students: [{ ...stuInt, transmissionOverride: 'automatic' }],
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['overland'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
    });
    expect(evIssues.some((i) => i.code === 'EV_CHARGE_REQUIRED')).toBe(true);
  });

  it('protects regular student Phase-1 coverage while scheduling intensive morning blocks & gap fillers', () => {
    const stuInt = makeStudent({
      id: 'stu-int',
      fullName: 'Mia Ferien',
      intensivePeriods: [INTENSIVE_PERIOD],
      availabilities: [],
    });
    const stuReg = makeStudent({
      id: 'stu-reg',
      fullName: 'Noah Schule',
      desiredLessonsPerWeek: 2,
      intensivePeriods: [],
      availabilities: [
        {
          id: 'av-noah',
          studentId: 'stu-reg',
          dayOfWeek: 1,
          specificDate: null,
          startTime: '15:00',
          endTime: '19:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });

    const session = createAnonymizationSession({
      branches: [BRANCH],
      vehicles: [VEH_MANUAL],
      students: [stuInt, stuReg],
      lockedLessons: [],
      workRules: WORK_RULES,
      rangeStart: '2027-07-26',
      rangeEnd: '2027-07-26',
    });

    const plan = generateLocalHeuristicPlan({
      instructorId: 'inst-1',
      rangeStart: '2027-07-26',
      rangeEnd: '2027-07-26',
      branches: [BRANCH],
      vehicles: [VEH_MANUAL],
      students: [stuInt, stuReg],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        enabledCategories: ['regular', 'overland'],
        preferSpecialBlocks: true,
        maxBlockUnits: 2,
      },
      session,
    });

    const regRides = plan.lessons.filter((l) => l.studentId === 'stu-reg');
    const intRides = plan.lessons.filter((l) => l.studentId === 'stu-int');
    expect(regRides.length).toBeGreaterThanOrEqual(1);
    expect(intRides.length).toBeGreaterThanOrEqual(1);

    // Nachrücker-Radar erkennt aktiven Intensiv-Zeitraum auf Vormittagslücke
    const gapRes = computeGapFillerCandidates({
      request: {
        date: '2027-07-27',
        startTime: '09:00',
        endTime: '09:45',
        vehicleId: 'veh-m',
      },
      instructorId: 'inst-1',
      students: [stuInt, stuReg],
      vehicles: [VEH_MANUAL],
      branches: [BRANCH],
      workRules: WORK_RULES,
      schoolLessons: [],
      favoriteStudentIds: [],
    });
    const miaCand = gapRes.candidates.find((c) => c.studentId === 'stu-int');
    expect(miaCand?.isIntensiveActive).toBe(true);
    expect(miaCand?.intensivePeriodTitle).toBe('Sommerferien');
    expect(gapRes.candidates.some((c) => c.studentId === 'stu-reg')).toBe(false);
  });
});
