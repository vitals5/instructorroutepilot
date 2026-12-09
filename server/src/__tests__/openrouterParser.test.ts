import { describe, expect, it } from 'vitest';
import { createAnonymizationSession } from '../services/anonymizer.js';
import {
  estimateLocationTravel,
  instructorHomeToLocation,
  studentHomeToLocation,
} from '../services/distance.js';
import {
  getRepairReasoningEffort,
  getRepairTimeoutMs,
  parseAndHydrateAiResponse,
  salvageConflictFreeAiSchedule,
} from '../services/openrouter.js';
import type {
  BranchDto,
  InstructorProfileDto,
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
    code: 'ANH 77',
    label: 'Ausbildungsanhänger',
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
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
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
    completedRegularUnits: 3,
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
      vehicleId: 'veh-manual',
      vehicleCode: 'RMB 828',
      vehicleLabel: 'RMB 828 (Schalter)',
      reason: 'Klasse B -> Schalter',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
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
    completedRegularUnits: 1,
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
      reason: 'Klasse B78 -> Automatik',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
  },
];

const LOCKED_RIDES: PlannedRideDto[] = [
  {
    id: 'real-locked-1',
    instructorId: 'inst-1',
    studentId: 'stu-2',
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

  it('hydrates v1.1.0 vehicle_id, secondary_vehicle_id, category, meeting_point, and summary.notes', () => {
    const session = createAnonymizationSession({
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      lockedLessons: LOCKED_RIDES,
      workRules: WORK_RULES,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
    });

    const aiV11Json = JSON.stringify({
      planned_rides: [
        {
          student_id: 'S2',
          branch_id: 'F1',
          date: '2026-12-07',
          start_time: '09:00',
          end_time: '10:30',
          duration_min: 90,
          units_count: 2,
          category: 'overland',
          is_combined_block: true,
          vehicle_id: 'V1',
          secondary_vehicle_id: 'V3',
          pickup_type: 'meeting_point',
          pickup_location: 'Filiale F1',
          dropoff_type: 'branch',
          dropoff_location: 'Filiale F1',
          route_chain_reason: 'Überland-Block mit V1 und Anhänger V3.',
        },
      ],
      unscheduled_students: [
        {
          student_id: 'S3',
          category: 'night',
          missing_units: 2,
          reason: 'Kein passendes Dunkelfenster im Zeitraum.',
        },
      ],
      summary: {
        total_rides_planned: 1,
        estimated_total_empty_drive_min: 4,
        vehicle_blocks_note: 'Gespann V1+V3 genutzt.',
        notes: 'Überlandfahrten gebündelt.',
      },
    });

    const result = parseAndHydrateAiResponse({
      rawContent: aiV11Json,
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
      planningOptions: {
        enabledCategories: ['regular', 'overland', 'night'],
        preferSpecialBlocks: true,
      },
    });

    expect(result.parseError).toBeUndefined();
    expect(result.lessons).toHaveLength(1);
    const ride = result.lessons[0];
    expect(ride.category).toBe('overland');
    expect(ride.vehicleId).toBe('veh-manual');
    expect(ride.secondaryVehicleId).toBe('veh-trailer');
    expect(ride.secondaryVehicleCode).toBe('ANH 77');
    expect(ride.pickupType).toBe('meeting_point');
    expect(result.unscheduled[0]?.category).toBe('night');
    expect(result.summary).toContain('Überlandfahrten gebündelt');
  });

  it('computes first-ride deadhead from instructor home for private vehicles vs vehicle branch for fleet vehicles', () => {
    const instructorProfile: InstructorProfileDto = {
      id: 'inst-1',
      fullName: 'Max Fahrlehrer',
      homeStreet: 'Stadtplatz 1',
      homePostalCode: '94209',
      homeCity: 'Regen',
      homeLat: 48.972,
      homeLng: 13.128,
    };

    const privateVehicles: VehicleDto[] = VEHICLES.map((v) =>
      v.id === 'veh-manual' ? { ...v, usedPrivately: true } : v,
    );

    const sessionPriv = createAnonymizationSession({
      instructorProfile,
      branches: BRANCHES,
      vehicles: privateVehicles,
      students: STUDENTS,
      lockedLessons: [],
      workRules: WORK_RULES,
      rangeStart: '2026-12-08',
      rangeEnd: '2026-12-11',
    });

    const aiJson = JSON.stringify({
      planned_rides: [
        {
          student_id: 'S1',
          branch_id: 'F1',
          date: '2026-12-08',
          start_time: '08:30',
          end_time: '09:15',
          duration_min: 45,
          units_count: 1,
          category: 'regular',
          vehicle_id: 'V1',
          pickup_type: 'home',
          pickup_location: 'Wohnort S1',
          dropoff_type: 'home',
          dropoff_location: 'Wohnort S1',
          route_chain_reason: 'Erste Fahrt ab H1 mit Privatfahrzeug.',
        },
      ],
      unscheduled_students: [],
      summary: { total_rides_planned: 1 },
    });

    const privRes = parseAndHydrateAiResponse({
      rawContent: aiJson,
      instructorId: 'inst-1',
      instructorProfile,
      rangeStart: '2026-12-08',
      rangeEnd: '2026-12-11',
      branches: BRANCHES,
      vehicles: privateVehicles,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      session: sessionPriv,
    });

    const expectedHomeDist = estimateLocationTravel(
      instructorHomeToLocation(instructorProfile),
      studentHomeToLocation(STUDENTS[0]),
    );
    expect(privRes.parseError).toBeUndefined();
    expect(privRes.lessons[0]?.estimatedDeadheadKm).toBe(expectedHomeDist.km);
    expect(privRes.lessons[0]?.estimatedDeadheadMin).toBe(expectedHomeDist.minutes);
    expect(privRes.lessons[0]?.estimatedDeadheadKm).toBeGreaterThan(30);

    const branchRes = parseAndHydrateAiResponse({
      rawContent: aiJson,
      instructorId: 'inst-1',
      instructorProfile,
      rangeStart: '2026-12-08',
      rangeEnd: '2026-12-11',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      session: sessionPriv,
    });
    expect(branchRes.lessons[0]?.estimatedDeadheadKm).toBeLessThan(5);
  });

  it('salvages conflict-free rides when only isolated rides violate rules and caps repair effort/timeout', () => {
    // 1) Repair effort & timeout caps prevent 8-minute runaway repair loops
    expect(getRepairReasoningEffort('xhigh')).toBe('low');
    expect(getRepairReasoningEffort('high')).toBe('low');
    expect(getRepairReasoningEffort('medium')).toBe('low');
    expect(getRepairReasoningEffort('low')).toBe('low');
    expect(getRepairReasoningEffort('none')).toBe('none');
    expect(getRepairTimeoutMs(900_000)).toBe(900_000);
    expect(getRepairTimeoutMs(300_000)).toBe(300_000);
    expect(getRepairTimeoutMs(1_200_000)).toBe(900_000);
    expect(getRepairTimeoutMs(30_000)).toBe(60_000);

    // 2) Scenario analogous to AI-20261203-5FE7: 3 valid rides + 1 ride exceeding student window
    const s11Student: StudentDto = {
      ...STUDENTS[0],
      id: 'stu-s11',
      fullName: 'S11 Prüfling',
      shortCode: 'S11',
      completedLessonsCount: 0,
      completedRegularUnits: 0,
      desiredLessonsPerWeek: 2,
      availabilities: [
        {
          id: 'av-s11-wed',
          studentId: 'stu-s11',
          dayOfWeek: 3, // Wednesday 2026-12-09
          specificDate: null,
          startTime: '15:00',
          endTime: '19:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    };
    const flexStudent: StudentDto = {
      ...STUDENTS[0],
      id: 'stu-flex',
      fullName: 'S9 Flex',
      shortCode: 'S9',
      completedLessonsCount: 0,
      completedRegularUnits: 0,
      desiredLessonsPerWeek: 3,
      availabilities: [],
    };
    const studentsPool = [flexStudent, s11Student];
    const session = createAnonymizationSession({
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: studentsPool,
      lockedLessons: [],
      workRules: WORK_RULES,
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-12',
    });
    const s9Anon = session.students.find((s) => s.realId === 'stu-flex')!.anonId;
    const s11Anon = session.students.find((s) => s.realId === 'stu-s11')!.anonId;
    const vAutoAnon = session.vehicles.find((v) => v.realId === 'veh-auto')!.anonId;

    const rawAiJson = JSON.stringify({
      planned_rides: [
        {
          student_id: s9Anon,
          branch_id: 'F1',
          date: '2026-12-09',
          start_time: '15:00',
          end_time: '16:30',
          duration_min: 90,
          units_count: 2,
          category: 'regular',
          lesson_number_from: 1,
          lesson_number_to: 2,
          transmission: 'automatic',
          vehicle_id: vAutoAnon,
          pickup_type: 'home',
          pickup_location: `Wohnort ${s9Anon}`,
          dropoff_type: 'home',
          dropoff_location: `Wohnort ${s9Anon}`,
        },
        {
          student_id: s9Anon,
          branch_id: 'F1',
          date: '2026-12-09',
          start_time: '16:40',
          end_time: '17:25',
          duration_min: 45,
          units_count: 1,
          category: 'regular',
          lesson_number_from: 3,
          lesson_number_to: 3,
          transmission: 'automatic',
          vehicle_id: vAutoAnon,
          pickup_type: 'home',
          pickup_location: `Wohnort ${s9Anon}`,
          dropoff_type: 'home',
          dropoff_location: `Wohnort ${s9Anon}`,
        },
        {
          student_id: s11Anon,
          branch_id: 'F1',
          date: '2026-12-09',
          start_time: '17:35',
          end_time: '18:20',
          duration_min: 45,
          units_count: 1,
          category: 'regular',
          lesson_number_from: 1,
          lesson_number_to: 1,
          transmission: 'automatic',
          vehicle_id: vAutoAnon,
          pickup_type: 'home',
          pickup_location: `Wohnort ${s11Anon}`,
          dropoff_type: 'home',
          dropoff_location: `Wohnort ${s11Anon}`,
        },
        {
          // Overflows 19:00 window by 22 min -> STUDENT_UNAVAILABLE error
          student_id: s11Anon,
          branch_id: 'F1',
          date: '2026-12-09',
          start_time: '18:37',
          end_time: '19:22',
          duration_min: 45,
          units_count: 1,
          category: 'regular',
          lesson_number_from: 2,
          lesson_number_to: 2,
          transmission: 'automatic',
          vehicle_id: vAutoAnon,
          pickup_type: 'home',
          pickup_location: `Wohnort ${s11Anon}`,
          dropoff_type: 'home',
          dropoff_location: `Wohnort ${s11Anon}`,
        },
      ],
      unscheduled_students: [],
      summary: { total_rides_planned: 4, notes: 'Plan erstellt.' },
    });

    const parsed = parseAndHydrateAiResponse({
      rawContent: rawAiJson,
      instructorId: 'inst-1',
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-12',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: studentsPool,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      session,
    });
    expect(parsed.validationIssues.some((i) => i.severity === 'error' && i.code === 'STUDENT_UNAVAILABLE')).toBe(
      true,
    );

    const salvaged = salvageConflictFreeAiSchedule({
      lessons: parsed.lessons,
      unscheduled: parsed.unscheduled,
      summary: parsed.summary,
      summaryDetails: parsed.summaryDetails,
      lockedLessons: [],
      validationContext: {
        branches: BRANCHES,
        vehicles: VEHICLES,
        students: studentsPool,
        workRules: WORK_RULES,
        blockedPeriods: [],
        rangeStart: '2026-12-07',
        rangeEnd: '2026-12-12',
      },
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-12',
      students: studentsPool,
      workRules: WORK_RULES,
    });

    expect(salvaged).not.toBeNull();
    expect(salvaged!.prunedCount).toBe(1);
    expect(salvaged!.lessons).toHaveLength(3);
    expect(salvaged!.lessons.every((l) => l.endTime !== '19:22')).toBe(true);
    expect(salvaged!.validationIssues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(salvaged!.validationIssues.some((i) => i.code === 'AI_CONFLICT_RIDE_PRUNED')).toBe(true);
    expect(salvaged!.unscheduled.some((u) => u.studentId === 'stu-s11' && u.scheduledLessons === 1)).toBe(
      true,
    );

    // 3) Refuses to salvage when >40% of rides are invalid (e.g. only 1 ride and it fails)
    const refused = salvageConflictFreeAiSchedule({
      lessons: [parsed.lessons[3]],
      unscheduled: [],
      summary: '1 Fahrt',
      lockedLessons: [],
      validationContext: {
        branches: BRANCHES,
        vehicles: VEHICLES,
        students: studentsPool,
        workRules: WORK_RULES,
        blockedPeriods: [],
        rangeStart: '2026-12-07',
        rangeEnd: '2026-12-12',
      },
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-12',
      students: studentsPool,
      workRules: WORK_RULES,
    });
    expect(refused).toBeNull();
  });
});
