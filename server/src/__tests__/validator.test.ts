import { describe, expect, it } from 'vitest';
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
    transmission: 'manual',
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
  {
    id: 'veh-auto',
    instructorId: 'inst-1',
    code: 'RMB 833',
    label: 'RMB 833 (Automatik)',
    transmission: 'automatic',
    isDefaultForTransmission: true,
    isActive: true,
    color: '#2563eb',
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
    vehicleOverrideId: null,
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
    vehicleOverrideId: null,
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
  },
];

function makeRide(overrides: Partial<PlannedRideDto>): PlannedRideDto {
  return {
    id: 'ride-1',
    instructorId: 'inst-1',
    studentId: 'stu-b',
    branchId: 'br-1',
    vehicleId: 'veh-manual',
    transmission: 'manual',
    vehicleCode: 'RMB 828',
    vehicleLabel: 'RMB 828 (Schalter)',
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
});
