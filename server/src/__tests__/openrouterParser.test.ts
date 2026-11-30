import { describe, expect, it } from 'vitest';
import { createAnonymizationSession } from '../services/anonymizer.js';
import { parseAndHydrateAiResponse } from '../services/openrouter.js';
import type {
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
    name: 'Filiale Straubing',
    street: 'Stadtgraben 10',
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
    id: 'stu-1',
    instructorId: 'inst-1',
    email: null,
    hasLogin: false,
    fullName: 'Hans Demoschüler',
    shortCode: 'HD',
    phone: null,
    homeStreet: 'Lenaustraße 11',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.879,
    homeLng: 12.581,
    defaultBranchId: 'br-1',
    licenseClass: 'B197',
    completedLessonsCount: 4, // Next are #5 and #6 on RMB 828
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
        studentId: 'stu-1',
        dayOfWeek: 1,
        specificDate: null,
        startTime: '09:00',
        endTime: '12:00',
        pickupOverrideAddress: 'Weiherbachstr 38, 94327 Bogen',
        isExclusion: false,
        note: null,
      },
    ],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-manual',
      vehicleCode: 'RMB 828',
      vehicleLabel: 'RMB 828 (Schalter)',
      reason: 'B197 ab Termin 5 -> Schalter',
      source: 'class_rule',
    },
  },
  {
    id: 'stu-2',
    instructorId: 'inst-1',
    email: null,
    hasLogin: false,
    fullName: 'Julia Demoschüler',
    shortCode: 'JD',
    phone: null,
    homeStreet: 'Bogenbachweg 4',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.886,
    homeLng: 12.602,
    defaultBranchId: 'br-1',
    licenseClass: 'B',
    completedLessonsCount: 3,
    vehicleOverrideId: null,
    transmissionOverride: null,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    notes: null,
    isActive: true,
    availabilities: [],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-manual',
      vehicleCode: 'RMB 828',
      vehicleLabel: 'RMB 828 (Schalter)',
      reason: 'Klasse B -> Schalter',
      source: 'class_rule',
    },
  },
  {
    id: 'stu-3',
    instructorId: 'inst-1',
    email: null,
    hasLogin: false,
    fullName: 'Lukas Ungeplant',
    shortCode: 'LU',
    phone: null,
    homeStreet: 'Parkring 7',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.872,
    homeLng: 12.56,
    defaultBranchId: 'br-1',
    licenseClass: 'B78',
    completedLessonsCount: 1,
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
      reason: 'Klasse B78 -> Automatik',
      source: 'class_rule',
    },
  },
];

const LOCKED_RIDES: PlannedRideDto[] = [
  {
    id: 'real-locked-1',
    instructorId: 'inst-1',
    studentId: 'stu-2',
    branchId: 'br-1',
    vehicleId: 'veh-manual',
    transmission: 'manual',
    vehicleCode: 'RMB 828',
    vehicleLabel: 'RMB 828 (Schalter)',
    date: '2026-12-07',
    startTime: '11:45',
    endTime: '12:30',
    durationMin: 45,
    pickupType: 'home',
    pickupLabel: 'Wohnort Julia Demoschüler',
    pickupAddress: 'Bogenbachweg 4, 94315 Straubing',
    pickupLat: 48.886,
    pickupLng: 12.602,
    dropoffType: 'home',
    dropoffLabel: 'Wohnort Julia Demoschüler',
    dropoffAddress: 'Bogenbachweg 4, 94315 Straubing',
    dropoffLat: 48.886,
    dropoffLng: 12.602,
    estimatedDeadheadMin: 5,
    estimatedDeadheadKm: 2.1,
    status: 'locked',
    aiNote: null,
    source: 'manual',
  },
];

describe('openrouter new JSON schema parser and hydration', () => {
  it('hydrates planned_rides, combined blocks, LOCKED_1 attachment, next_student handoff, X1 custom location, unscheduled_students, and summary object', () => {
    const session = createAnonymizationSession({
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      lockedLessons: LOCKED_RIDES,
      workRules: WORK_RULES,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
    });

    const aiJson = JSON.stringify({
      planned_rides: [
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: '2026-12-07',
          start_time: '09:30',
          end_time: '11:00',
          duration_min: 90,
          units_count: 2,
          is_combined_block: true,
          attached_to_locked_ride_id: null,
          lesson_number_from: 5,
          lesson_number_to: 6,
          license_class: 'B197',
          transmission: 'manual',
          vehicle_code: 'RMB 828',
          pickup_type: 'custom',
          pickup_location: 'Sonderort X1',
          dropoff_type: 'next_student',
          dropoff_location: 'Wohnort S2',
          estimated_empty_drive_min: 7,
          route_chain_reason: 'Verbundblock ab X1 mit fließendem Übergang zu S2 an Filiale F1.',
        },
        {
          student_id: 'S2',
          branch_id: 'F1',
          date: '2026-12-07',
          start_time: '12:30',
          end_time: '13:15',
          duration_min: 45,
          units_count: 1,
          is_combined_block: false,
          attached_to_locked_ride_id: 'LOCKED_1',
          lesson_number_from: 5,
          lesson_number_to: 5,
          license_class: 'B',
          transmission: 'manual',
          vehicle_code: 'RMB 828',
          pickup_type: 'home',
          pickup_location: 'Wohnort S2',
          dropoff_type: 'home',
          dropoff_location: 'Wohnort S2',
          estimated_empty_drive_min: 0,
          route_chain_reason: 'Direkt an LOCKED_1 von S2 auf RMB 828 angedockt.',
        },
      ],
      unscheduled_students: [
        {
          student_id: 'S3',
          missing_lessons: 2,
          reason: 'Kein Fahrzeugwechsel auf RMB 833 im Zeitfenster von S3 möglich.',
        },
      ],
      summary: {
        total_rides_planned: 2,
        estimated_total_empty_drive_min: 7,
        vehicle_blocks_note: 'Durchgehend RMB 828 ab Filiale F1 im Einsatz.',
      },
    });

    const result = parseAndHydrateAiResponse({
      rawContent: aiJson,
      instructorId: 'inst-1',
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: LOCKED_RIDES,
      session,
    });

    expect(result.parseError).toBeUndefined();
    expect(result.validationIssues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(result.lessons).toHaveLength(2);

    const first = result.lessons[0];
    expect(first.studentId).toBe('stu-1');
    expect(first.vehicleCode).toBe('RMB 828');
    expect(first.transmission).toBe('manual');
    expect(first.durationMin).toBe(90);
    expect(first.unitsCount).toBe(2);
    expect(first.isCombinedBlock).toBe(true);
    expect(first.lessonNumberFrom).toBe(5);
    expect(first.lessonNumberTo).toBe(6);
    expect(first.pickupType).toBe('custom');
    expect(first.pickupAddress).toBe('Weiherbachstr 38, 94327 Bogen');
    expect(first.dropoffType).toBe('handoff');
    expect(first.dropoffLabel).toBe('Wohnort Julia Demoschüler');
    expect(first.dropoffAddress).toBe('Bogenbachweg 4, 94315 Straubing');
    expect(first.dropoffLat).toBe(48.886);
    expect(first.dropoffLng).toBe(12.602);
    expect(first.aiNote).toContain('Weiherbachstr 38, 94327 Bogen');
    expect(first.aiNote).toContain('Julia Demoschüler');

    const second = result.lessons[1];
    expect(second.studentId).toBe('stu-2');
    expect(second.attachedToLockedRideId).toBe('real-locked-1');
    expect(second.aiNote).toContain('Fixtermin 11:45–12:30');

    expect(result.summaryDetails).toEqual({
      totalRidesPlanned: 2,
      estimatedTotalEmptyDriveMin: 7,
      vehicleBlocksNote: 'Durchgehend RMB 828 ab Filiale Straubing im Einsatz.',
    });
    expect(result.summary).toContain('Filiale Straubing');

    expect(result.unscheduled).toHaveLength(1);
    expect(result.unscheduled[0].studentId).toBe('stu-3');
    expect(result.unscheduled[0].studentName).toBe('Lukas Ungeplant');
    expect(result.unscheduled[0].reason).toContain('Lukas Ungeplant');
  });
});
