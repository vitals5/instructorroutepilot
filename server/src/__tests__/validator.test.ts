import { describe, expect, it } from 'vitest';
import { calculateDarknessWindow } from '../services/darkness.js';
import { validateSchedulePlan } from '../services/validator.js';
import type {
  BlockedPeriodDto,
  BranchDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

const BRANCHES: BranchDto[] = [
  {
    id: 'br-1',
    instructorId: 'inst-1',
    name: 'Zentrum',
    street: 'Hauptstraße 1',
    postalCode: '80331',
    city: 'München',
    lat: 48.137,
    lng: 11.575,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

const VEHICLES: VehicleDto[] = [
  {
    id: 'veh-manual',
    instructorId: 'inst-1',
    code: 'RMB 828',
    label: 'RMB 828 (Schalter)',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197', 'BE'],
    homeLocation: '',
    homeBranchId: 'br-1',
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
  {
    id: 'veh-auto',
    instructorId: 'inst-1',
    code: 'RMB 833',
    label: 'RMB 833 (Automatik)',
    vehicleType: 'car_automatic',
    transmission: 'automatic',
    compatibleClasses: ['B78', 'B197'],
    homeLocation: '',
    homeBranchId: 'br-1',
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#2563eb',
  },
  {
    id: 'veh-trailer',
    instructorId: 'inst-1',
    code: 'ANH 99',
    label: 'Anhänger BE',
    vehicleType: 'trailer',
    transmission: 'none',
    compatibleClasses: ['BE'],
    homeLocation: '',
    homeBranchId: 'br-1',
    usedPrivately: false,
    isDefaultForTransmission: false,
    isActive: true,
    color: '#4f46e5',
  },
];

const WORK_RULES: WorkRulesDto = {
  instructorId: 'inst-1',
  activeDays: [1, 2, 3, 4, 5],
  daySchedules: {
    mon: { enabled: true, start: '08:00', end: '20:00' },
    tue: { enabled: true, start: '08:00', end: '20:00' },
    wed: { enabled: true, start: '08:00', end: '20:00' },
    thu: { enabled: true, start: '08:00', end: '20:00' },
    fri: { enabled: true, start: '08:00', end: '18:00' },
    sat: { enabled: false, start: '09:00', end: '14:00' },
    sun: { enabled: false, start: '09:00', end: '14:00' },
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

const STUDENTS: StudentDto[] = [
  {
    id: 'stu-b',
    instructorId: 'inst-1',
    email: null,
    hasLogin: false,
    fullName: 'Max Schalter',
    shortCode: 'MS',
    phone: null,
    homeStreet: 'Nordstraße 10',
    homePostalCode: '80801',
    homeCity: 'München',
    homeLat: null,
    homeLng: null,
    defaultBranchId: 'br-1',
    licenseClass: 'B',
    completedLessonsCount: 2,
    completedRegularUnits: 2,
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
    availabilities: [
      {
        id: 'av-1',
        studentId: 'stu-b',
        dayOfWeek: 1,
        specificDate: null,
        startTime: '08:00',
        endTime: '12:00',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
    ],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-manual',
      vehicleCode: 'RMB 828',
      vehicleLabel: 'RMB 828 (Schalter)',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
  },
  {
    id: 'stu-b78',
    instructorId: 'inst-1',
    email: null,
    hasLogin: false,
    fullName: 'Mia Automatik',
    shortCode: 'MA',
    phone: null,
    homeStreet: 'Südstraße 5',
    homePostalCode: '80337',
    homeCity: 'München',
    homeLat: null,
    homeLng: null,
    defaultBranchId: 'br-1',
    licenseClass: 'B78',
    completedLessonsCount: 2,
    completedRegularUnits: 2,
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
      transmission: 'automatic',
      vehicleId: 'veh-auto',
      vehicleCode: 'RMB 833',
      vehicleLabel: 'RMB 833 (Automatik)',
      reason: 'Klasse B78',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
  },
];

function makeRide(overrides: Partial<PlannedRideDto>): PlannedRideDto {
  return {
    id: 'ride-1',
    instructorId: 'inst-1',
    studentId: 'stu-b',
    branchId: 'br-1',
    vehicleId: 'veh-manual',
    secondaryVehicleId: null,
    transmission: 'manual',
    vehicleCode: 'RMB 828',
    vehicleLabel: 'RMB 828 (Schalter)',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category: 'regular',
    date: '2026-12-07',
    startTime: '09:00',
    endTime: '09:45',
    durationMin: 45,
    pickupType: 'home',
    pickupLabel: 'Wohnort',
    pickupAddress: 'Nordstraße 10, 80801 München',
    pickupLat: null,
    pickupLng: null,
    dropoffType: 'home',
    dropoffLabel: 'Wohnort',
    dropoffAddress: 'Nordstraße 10, 80801 München',
    dropoffLat: null,
    dropoffLng: null,
    estimatedDeadheadMin: 5,
    estimatedDeadheadKm: 2,
    status: 'draft',
    aiNote: null,
    source: 'ai',
    ...overrides,
  };
}

describe('validator with transmission, vehicle switch buffer & blocked periods', () => {
  it('flags transmission mismatch and insufficient vehicle switch buffer on AI rides', () => {
    const rideWrongTransmission = makeRide({
      id: 'ride-wrong-tx',
      studentId: 'stu-b',
      vehicleId: 'veh-auto',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      startTime: '09:00',
      endTime: '09:45',
    });

    const issuesWrong = validateSchedulePlan([rideWrongTransmission], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
    });
    expect(issuesWrong.some((i) => i.code === 'TRANSMISSION_MISMATCH' && i.severity === 'error')).toBe(
      true,
    );

    const lockedManual = makeRide({
      id: 'ride-manual',
      studentId: 'stu-b',
      vehicleId: 'veh-manual',
      transmission: 'manual',
      vehicleCode: 'RMB 828',
      startTime: '09:00',
      endTime: '09:45',
      status: 'locked',
    });
    // 10 min gap (< 20 min vehicleSwitchBufferMinutes) for automatic car RMB 833
    const aiAutoTooClose = makeRide({
      id: 'ride-auto',
      studentId: 'stu-b78',
      vehicleId: 'veh-auto',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      startTime: '09:55',
      endTime: '10:40',
    });

    const switchIssues = validateSchedulePlan([aiAutoTooClose], [lockedManual], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
    });
    expect(
      switchIssues.some(
        (i) => i.code === 'INSUFFICIENT_VEHICLE_SWITCH_BUFFER' && i.severity === 'error',
      ),
    ).toBe(true);
  });

  it('flags student unavailability and blocked vacation dates', () => {
    const blocked: BlockedPeriodDto[] = [
      {
        id: 'bp-1',
        instructorId: 'inst-1',
        startDate: '2026-12-08',
        endDate: '2026-12-09',
        reason: 'vacation',
        label: 'Kurzurlaub',
      },
    ];
    const rideDuringVacationAndBadHour = makeRide({
      id: 'ride-bad',
      studentId: 'stu-b',
      date: '2026-12-08',
      startTime: '14:00',
      endTime: '14:45',
    });
    const issues = validateSchedulePlan([rideDuringVacationAndBadHour], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: blocked,
    });
    expect(issues.some((i) => i.code === 'ABSENCE_CONFLICT')).toBe(true);
    expect(issues.some((i) => i.code === 'STUDENT_UNAVAILABLE')).toBe(true);
  });

  it('allows zero-gap docking for the same student and same vehicle without errors or warnings', () => {
    const lockedSame = makeRide({
      id: 'locked-b-1',
      studentId: 'stu-b',
      startTime: '09:00',
      endTime: '09:45',
      status: 'locked',
      source: 'manual',
    });
    const dockedAi = makeRide({
      id: 'ai-docked-b',
      studentId: 'stu-b',
      startTime: '09:45',
      endTime: '10:30',
      status: 'draft',
      source: 'ai',
    });

    const issues = validateSchedulePlan([dockedAi], [lockedSame], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
    });
    expect(issues).toEqual([]);
  });

  it('enforces the B197 4th/5th lesson transition, branch switch exception, and combined block limits', () => {
    const b197At3: StudentDto = {
      id: 'stu-b197',
      instructorId: 'inst-1',
      email: null,
      hasLogin: false,
      fullName: 'Ben B197',
      shortCode: 'BB',
      phone: null,
      homeStreet: 'Weststraße 3',
      homePostalCode: '80339',
      homeCity: 'München',
      homeLat: null,
      homeLng: null,
      defaultBranchId: 'br-1',
      licenseClass: 'B197',
      completedLessonsCount: 3, // Next is #4 (automatic RMB 833), then #5 (manual RMB 828)
      completedRegularUnits: 3,
      completedOverlandUnits: 0,
      completedHighwayUnits: 0,
      completedNightUnits: 0,
      completedSpecialUnits: 0,
      b197SwitchAtLesson: null,
      vehicleOverrideId: null,
      secondaryVehicleOverrideId: null,
      transmissionOverride: null,
      desiredLessonsPerWeek: 3,
      lessonDurationMin: 45,
      studentStatus: 'active',
      notes: null,
      isActive: true,
      availabilities: [],
      nextLessonVehicle: {
        transmission: 'automatic',
        vehicleId: 'veh-auto',
        vehicleCode: 'RMB 833',
        vehicleLabel: 'RMB 833 (Automatik)',
        reason: 'B197 Termin 4',
        source: 'class_rule',
      },
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    };

    const lockedFourthHome = makeRide({
      id: 'locked-b197-4',
      studentId: 'stu-b197',
      vehicleId: 'veh-auto',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      startTime: '12:00',
      endTime: '12:45',
      pickupType: 'home',
      dropoffType: 'home',
      status: 'locked',
      source: 'manual',
    });

    // Case A1: 5th lesson on RMB 828 directly after 4th (home->home, gap 0) -> INSUFFICIENT_VEHICLE_SWITCH_BUFFER
    const fifthManualGap0 = makeRide({
      id: 'ai-b197-5-gap0',
      studentId: 'stu-b197',
      vehicleId: 'veh-manual',
      transmission: 'manual',
      vehicleCode: 'RMB 828',
      startTime: '12:45',
      endTime: '13:30',
      pickupType: 'home',
      dropoffType: 'home',
    });
    const gap0Issues = validateSchedulePlan([fifthManualGap0], [lockedFourthHome], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [b197At3],
      workRules: WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
    });
    expect(
      gap0Issues.some(
        (i) => i.code === 'INSUFFICIENT_VEHICLE_SWITCH_BUFFER' && i.severity === 'error',
      ),
    ).toBe(true);

    // Case A2: 5th lesson wrongly stays on RMB 833 -> TRANSMISSION_MISMATCH
    const fifthWrongAuto = makeRide({
      id: 'ai-b197-5-auto',
      studentId: 'stu-b197',
      vehicleId: 'veh-auto',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      startTime: '12:45',
      endTime: '13:30',
    });
    const mismatchIssues = validateSchedulePlan([fifthWrongAuto], [lockedFourthHome], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [b197At3],
      workRules: WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
    });
    expect(
      mismatchIssues.some(
        (i) => i.code === 'TRANSMISSION_MISMATCH' && i.severity === 'error',
      ),
    ).toBe(true);

    // Case B: 4th ends at branch F1 and 5th starts at branch F1 -> 0 errors even with gap 0
    const lockedFourthAtBranch = {
      ...lockedFourthHome,
      dropoffType: 'branch' as const,
      dropoffLabel: 'Zentrum',
    };
    const fifthAtBranch = {
      ...fifthManualGap0,
      pickupType: 'branch' as const,
      pickupLabel: 'Zentrum',
    };
    const branchIssues = validateSchedulePlan([fifthAtBranch], [lockedFourthAtBranch], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [b197At3],
      workRules: WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
    });
    expect(branchIssues).toEqual([]);

    // Case C: 90-min combined block spanning 4th + 5th -> TRANSMISSION_MISMATCH
    const combinedAcrossBoundary = makeRide({
      id: 'ai-b197-4-5-combined',
      studentId: 'stu-b197',
      vehicleId: 'veh-auto',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      startTime: '10:00',
      endTime: '11:30',
      durationMin: 90,
      unitsCount: 2,
      isCombinedBlock: true,
    });
    const splitIssues = validateSchedulePlan([combinedAcrossBoundary], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [b197At3],
      workRules: WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
    });
    expect(
      splitIssues.some(
        (i) => i.code === 'TRANSMISSION_MISMATCH' && i.severity === 'error',
      ),
    ).toBe(true);

    // Case D: Valid 90-min combined block once completedRegularUnits === 4 (Termin 5-6 on RMB 828)
    const b197At4: StudentDto = {
      ...b197At3,
      completedLessonsCount: 4,
      completedRegularUnits: 4,
    };
    const validCombined = makeRide({
      id: 'ai-b197-5-6-combined',
      studentId: 'stu-b197',
      vehicleId: 'veh-manual',
      transmission: 'manual',
      vehicleCode: 'RMB 828',
      startTime: '10:00',
      endTime: '11:30',
      durationMin: 90,
      unitsCount: 2,
      isCombinedBlock: true,
    });
    const validCombinedIssues = validateSchedulePlan([validCombined], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [b197At4],
      workRules: WORK_RULES,
      blockedPeriods: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
    });
    expect(validCombinedIssues).toEqual([]);
  });

  it('ignores cancelled and no_show rides completely so they never block slots or B197 progression', () => {
    const cancelledManualAtSameSlot = makeRide({
      id: 'cancelled-1',
      studentId: 'stu-b',
      vehicleId: 'veh-manual',
      transmission: 'manual',
      vehicleCode: 'RMB 828',
      startTime: '09:00',
      endTime: '09:45',
      status: 'cancelled',
      source: 'manual',
    });
    const noShowAtSameSlot = makeRide({
      id: 'noshow-1',
      studentId: 'stu-b',
      vehicleId: 'veh-manual',
      transmission: 'manual',
      vehicleCode: 'RMB 828',
      startTime: '09:00',
      endTime: '09:45',
      status: 'no_show',
      source: 'manual',
    });

    const newAutoAtExactSameTime = makeRide({
      id: 'new-b78',
      studentId: 'stu-b78',
      vehicleId: 'veh-auto',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      startTime: '09:00',
      endTime: '09:45',
      status: 'draft',
      source: 'ai',
    });

    const issues = validateSchedulePlan(
      [newAutoAtExactSameTime],
      [cancelledManualAtSameSlot, noShowAtSameSlot],
      {
        branches: BRANCHES,
        vehicles: VEHICLES,
        students: STUDENTS,
        workRules: WORK_RULES,
        blockedPeriods: [],
        rangeStart: '2026-12-07',
        rangeEnd: '2026-12-11',
      },
    );
    expect(issues).toEqual([]);
  });

  it('flags disabled ride categories and night rides outside seasonal darkness windows', () => {
    const overlandRide = makeRide({
      id: 'ai-overland',
      studentId: 'stu-b',
      category: 'overland',
      startTime: '09:00',
      endTime: '09:45',
    });
    const nightMiddayRide = makeRide({
      id: 'ai-night-daytime',
      studentId: 'stu-b78',
      vehicleId: 'veh-auto',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      category: 'night',
      date: '2026-12-07',
      startTime: '12:00',
      endTime: '13:30',
      durationMin: 90,
      unitsCount: 2,
    });

    const decWin = calculateDarknessWindow('2026-12-07', 48.137, 11.575, 30);
    const issues = validateSchedulePlan([overlandRide, nightMiddayRide], [], {
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      planningOptions: {
        enabledCategories: ['regular', 'night'],
        preferSpecialBlocks: true,
      },
      darknessWindowsByDate: { '2026-12-07': decWin },
    });

    expect(issues.some((i) => i.code === 'DISABLED_CATEGORY' && i.severity === 'error')).toBe(true);
    expect(issues.some((i) => i.code === 'NIGHT_OUTSIDE_DARKNESS' && i.severity === 'error')).toBe(
      true,
    );
  });

  it('enforces motorcycle + escort PKW pairing and flexible BE towing PKW / 5 trailer special rides', () => {
    const motoVehicle: VehicleDto = {
      id: 'veh-moto',
      instructorId: 'inst-1',
      code: 'KRAD 1',
      label: 'Schulungs-Motorrad A',
      vehicleType: 'motorcycle',
      transmission: 'manual',
      compatibleClasses: ['A', 'A2', 'A1', 'AM'],
      homeLocation: '',
      homeBranchId: 'br-1',
      usedPrivately: false,
      isDefaultForTransmission: false,
      isActive: true,
      color: '#d97706',
    };
    const autoWithBe: VehicleDto = {
      ...VEHICLES[1],
      compatibleClasses: ['B78', 'B197', 'BE'],
    };
    const fleet: VehicleDto[] = [VEHICLES[0], autoWithBe, VEHICLES[2], motoVehicle];

    const motoStudent: StudentDto = {
      ...STUDENTS[0],
      id: 'stu-moto',
      fullName: 'Tim Motorrad',
      shortCode: 'TM',
      licenseClass: 'A',
    };
    const beStudent: StudentDto = {
      ...STUDENTS[0],
      id: 'stu-be',
      fullName: 'Clara Anhänger',
      shortCode: 'CA',
      licenseClass: 'BE',
    };
    const allStudents = [...STUDENTS, motoStudent, beStudent];

    // 1) Motorcycle AI ride without secondary escort PKW -> error
    const motoMissingEscort = makeRide({
      id: 'moto-no-escort',
      studentId: 'stu-moto',
      vehicleId: 'veh-moto',
      secondaryVehicleId: null,
      transmission: 'manual',
      vehicleCode: 'KRAD 1',
      secondaryVehicleCode: null,
    });
    const issuesMissingEscort = validateSchedulePlan([motoMissingEscort], [], {
      branches: BRANCHES,
      vehicles: fleet,
      students: allStudents,
      workRules: WORK_RULES,
      blockedPeriods: [],
    });
    expect(
      issuesMissingEscort.some(
        (i) => i.code === 'MISSING_SECONDARY_VEHICLE' && i.severity === 'error',
      ),
    ).toBe(true);

    // 2) Motorcycle AI ride with a trailer as secondary vehicle -> INVALID_SECONDARY_VEHICLE error
    const motoWrongSec = makeRide({
      id: 'moto-trailer-sec',
      studentId: 'stu-moto',
      vehicleId: 'veh-moto',
      secondaryVehicleId: 'veh-trailer',
      transmission: 'manual',
      vehicleCode: 'KRAD 1',
      secondaryVehicleCode: 'ANH 99',
    });
    const issuesWrongSec = validateSchedulePlan([motoWrongSec], [], {
      branches: BRANCHES,
      vehicles: fleet,
      students: allStudents,
      workRules: WORK_RULES,
      blockedPeriods: [],
    });
    expect(
      issuesWrongSec.some(
        (i) => i.code === 'INVALID_SECONDARY_VEHICLE' && i.severity === 'error',
      ),
    ).toBe(true);

    // 3) Motorcycle AI ride paired with automatic PKW (flexible escort transmission) -> 0 errors
    const motoWithAutoEscort = makeRide({
      id: 'moto-auto-escort',
      studentId: 'stu-moto',
      vehicleId: 'veh-moto',
      secondaryVehicleId: 'veh-auto',
      transmission: 'mixed',
      vehicleCode: 'KRAD 1',
      secondaryVehicleCode: 'RMB 833',
    });
    const issuesMotoAuto = validateSchedulePlan([motoWithAutoEscort], [], {
      branches: BRANCHES,
      vehicles: fleet,
      students: allStudents,
      workRules: WORK_RULES,
      blockedPeriods: [],
    });
    expect(issuesMotoAuto.filter((i) => i.severity === 'error')).toEqual([]);

    // 4) BE mandatory special ride (overland) without trailer -> MISSING_SECONDARY_VEHICLE error
    const beSpecialNoTrailer = makeRide({
      id: 'be-overland-no-trailer',
      studentId: 'stu-be',
      vehicleId: 'veh-manual',
      secondaryVehicleId: null,
      transmission: 'manual',
      vehicleCode: 'RMB 828',
      secondaryVehicleCode: null,
      category: 'overland',
    });
    const issuesBeSpecial = validateSchedulePlan([beSpecialNoTrailer], [], {
      branches: BRANCHES,
      vehicles: fleet,
      students: allStudents,
      workRules: WORK_RULES,
      blockedPeriods: [],
    });
    expect(
      issuesBeSpecial.some(
        (i) => i.code === 'MISSING_SECONDARY_VEHICLE' && i.severity === 'error',
      ),
    ).toBe(true);

    // 5) BE regular practice ride without trailer -> 0 errors
    const beRegularNoTrailer = makeRide({
      id: 'be-regular-no-trailer',
      studentId: 'stu-be',
      vehicleId: 'veh-auto',
      secondaryVehicleId: null,
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      secondaryVehicleCode: null,
      category: 'regular',
    });
    const issuesBeRegular = validateSchedulePlan([beRegularNoTrailer], [], {
      branches: BRANCHES,
      vehicles: fleet,
      students: allStudents,
      workRules: WORK_RULES,
      blockedPeriods: [],
    });
    expect(issuesBeRegular.filter((i) => i.severity === 'error')).toEqual([]);

    // 6) BE overland special ride with automatic PKW + trailer -> 0 errors
    const beSpecialAutoTrailer = makeRide({
      id: 'be-overland-auto-trailer',
      studentId: 'stu-be',
      vehicleId: 'veh-auto',
      secondaryVehicleId: 'veh-trailer',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      secondaryVehicleCode: 'ANH 99',
      category: 'overland',
    });
    const issuesBeSpecialAuto = validateSchedulePlan([beSpecialAutoTrailer], [], {
      branches: BRANCHES,
      vehicles: fleet,
      students: allStudents,
      workRules: WORK_RULES,
      blockedPeriods: [],
    });
    expect(issuesBeSpecialAuto.filter((i) => i.severity === 'error')).toEqual([]);
  });
});
