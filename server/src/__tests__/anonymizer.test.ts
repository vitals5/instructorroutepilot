import { describe, expect, it } from 'vitest';
import {
  deanonymizeText,
  findLeakedStudentPii,
  isGenericNonPiiLocationLabel,
  resolveRealStudentId,
  resolveRealVehicleFromAnon,
  sanitizeLegacyCustomLabel,
  sanitizeLegacyCustomNote,
} from '../services/anonymizer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  SpecialLocationDto,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';

const BRANCHES: BranchDto[] = [
  {
    id: 'br-1',
    instructorId: 'inst-1',
    name: 'Filiale Sendling',
    street: 'Lindwurmstraße 88',
    postalCode: '80337',
    city: 'München',
    lat: 48.126,
    lng: 11.547,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

const VEHICLES: VehicleDto[] = [
  {
    id: 'veh-1',
    instructorId: 'inst-1',
    code: 'RMB 828',
    label: 'RMB 828 (Schalter)',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197'],
    homeLocation: 'Depot am Hafen 99',
    homeBranchId: null,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
  {
    id: 'veh-2',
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
    email: 'emma.brandt@beispiel.de',
    hasLogin: true,
    fullName: 'Emma Brandt',
    shortCode: 'EB',
    phone: '+49 170 5554321',
    homeStreet: 'Harrasplatz 12',
    homePostalCode: '81373',
    homeCity: 'München',
    homeLat: 48.117,
    homeLng: 11.536,
    defaultBranchId: 'br-1',
    licenseClass: 'B197',
    completedLessonsCount: 5,
    completedRegularUnits: 5,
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
    notes: 'Arbeitet bis 15:30',
    isActive: true,
    availabilities: [
      {
        id: 'av-1',
        studentId: 'stu-1',
        dayOfWeek: 1,
        specificDate: null,
        startTime: '16:00',
        endTime: '19:00',
        pickupOverrideAddress: 'Gießereistraße 4, 80636 München',
        isExclusion: false,
        note: 'Abholung direkt ab Ausbildungsort',
      },
    ],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-1',
      vehicleCode: 'RMB 828',
      vehicleLabel: 'RMB 828 (Schalter)',
      reason: 'B197 Termin 6 -> Schalter',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
  },
];

const LOCKED_RIDES: PlannedRideDto[] = [
  {
    id: 'locked-ride-1',
    instructorId: 'inst-1',
    studentId: 'stu-1',
    branchId: 'br-1',
    vehicleId: 'veh-1',
    secondaryVehicleId: null,
    transmission: 'manual',
    vehicleCode: 'RMB 828',
    vehicleLabel: 'RMB 828 (Schalter)',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category: 'regular',
    date: '2026-12-07',
    startTime: '15:15',
    endTime: '16:00',
    durationMin: 45,
    pickupType: 'home',
    pickupLabel: 'Wohnort Emma Brandt',
    pickupAddress: 'Harrasplatz 12, 81373 München',
    pickupLat: 48.117,
    pickupLng: 11.536,
    dropoffType: 'home',
    dropoffLabel: 'Wohnort Emma Brandt',
    dropoffAddress: 'Harrasplatz 12, 81373 München',
    dropoffLat: 48.117,
    dropoffLng: 11.536,
    estimatedDeadheadMin: 6,
    estimatedDeadheadKm: 2.5,
    status: 'locked',
    aiNote: null,
    source: 'manual',
  },
];

describe('DSGVO anonymizer with vehicles & student availabilities', () => {
  it('strips all student & branch PII from new AI system/user prompts and preserves vehicle_code', () => {
    const built = buildSchedulingPrompts({
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: LOCKED_RIDES,
      customInstruction:
        'Bitte Emma Brandt (Harrasplatz 12) in Filiale Sendling auf RMB 828 priorisieren.',
    });

    const combined = `${built.systemPrompt}\n${built.userPrompt}`;
    const leaks = findLeakedStudentPii(combined, STUDENTS, BRANCHES, VEHICLES);
    expect(leaks).toEqual([]);

    expect(built.systemPrompt).toContain('Verbundblock');
    expect(built.systemPrompt).toContain('existing_locked_rides');
    expect(built.systemPrompt).toContain('planned_rides');
    expect(built.systemPrompt).toContain('unscheduled_students');

    expect(built.userPrompt).toContain('planning_options');
    expect(built.userPrompt).toContain('darkness_windows');
    expect(built.userPrompt).toContain('work_rules');
    expect(built.userPrompt).toContain('blocked_periods');
    expect(built.userPrompt).toContain('branches');
    expect(built.userPrompt).toContain('vehicles');
    expect(built.userPrompt).toContain('existing_locked_rides');
    expect(built.userPrompt).toContain('students');
    expect(built.userPrompt).toContain('FAHRZEIT- & DISTANZMATRIX');
    expect(combined).not.toContain('Depot am Hafen 99');

    expect(combined).toContain('S1');
    expect(combined).toContain('F1');
    expect(combined).toContain('X1');
    expect(combined).toContain('V1');
    expect(combined).toContain('LOCKED_1');
    expect(combined).toContain('RMB 828');
    expect(combined).toContain('RMB 833');

    expect(
      findLeakedStudentPii('Abstellen bei Depot am Hafen 99', STUDENTS, BRANCHES, VEHICLES),
    ).toContain('vehicle.homeLocation:Depot am Hafen 99');

    expect(resolveRealStudentId('S1', built.session)).toBe('stu-1');
    expect(resolveRealVehicleFromAnon('V1', built.session)?.realCode).toBe('RMB 828');
    expect(
      deanonymizeText('Fahrt für S1 mit RMB 828 ab Filiale F1 (LOCKED_1)', built.session),
    ).toBe('Fahrt für Emma Brandt mit RMB 828 ab Filiale Sendling (Fixtermin 15:15–16:00)');
    expect(deanonymizeText('Abholung an Sonderort X1', built.session)).toBe(
      'Abholung an Gießereistraße 4, 80636 München',
    );
  });

  it('replaces legacy Abholort UUID tokens in labels and AI notes with the plain address', () => {
    const legacyToken = 'Abholort e7ced42f-979d-4e7f-ad12-8ccb67c55bcb';
    expect(
      sanitizeLegacyCustomLabel(legacyToken, 'Weiherbachstr 38, 94327 Bogen'),
    ).toBe('Weiherbachstr 38, 94327 Bogen');
    expect(
      sanitizeLegacyCustomLabel('Wohnort Julia', 'Weiherbachstr 38, 94327 Bogen'),
    ).toBe('Wohnort Julia');

    const cleanedNote = sanitizeLegacyCustomNote(
      `Freitagsvorgabe Abholung ${legacyToken}; Leerfahrt zu ${legacyToken} eingeplant.`,
      'Weiherbachstr 38, 94327 Bogen',
      'Lenaustraße 11, 94315 Straubing',
    );
    expect(cleanedNote).toBe(
      'Freitagsvorgabe Abholung Weiherbachstr 38, 94327 Bogen; Leerfahrt zu Weiherbachstr 38, 94327 Bogen eingeplant.',
    );
  });

  it('excludes cancelled and no_show rides from locked anchors while keeping completed rides', () => {
    const cancelledRide: PlannedRideDto = {
      ...LOCKED_RIDES[0],
      id: 'cancelled-ride-1',
      status: 'cancelled',
    };
    const noShowRide: PlannedRideDto = {
      ...LOCKED_RIDES[0],
      id: 'noshow-ride-1',
      status: 'no_show',
    };
    const completedRide: PlannedRideDto = {
      ...LOCKED_RIDES[0],
      id: 'completed-ride-1',
      status: 'completed',
    };
    const stuWithCoords: StudentDto = {
      ...STUDENTS[0],
      availabilities: [
        {
          ...STUDENTS[0].availabilities[0],
          pickupOverrideLat: 48.149,
          pickupOverrideLng: 11.552,
        },
      ],
    };
    const built = buildSchedulingPrompts({
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: [stuWithCoords],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [cancelledRide, noShowRide, completedRide],
    });
    expect(built.session.lockedRides).toHaveLength(1);
    expect(built.session.lockedRides[0]?.realId).toBe('completed-ride-1');
    expect(built.session.customByAnonId['X1']?.lat).toBe(48.149);
    expect(built.session.customByAnonId['X1']?.lng).toBe(11.552);
  });

  it('anonymizes instructor home as H1, detects instructor PII leaks, and exposes private vehicle anchors', () => {
    const instructorProfile: InstructorProfileDto = {
      id: 'inst-1',
      fullName: 'Max Fahrlehrer',
      homeStreet: 'Birkenallee 42',
      homePostalCode: '82152',
      homeCity: 'Planegg',
      homeLat: 48.106,
      homeLng: 11.425,
    };
    const mixedVehicles: VehicleDto[] = [
      { ...VEHICLES[0], homeBranchId: 'br-1', usedPrivately: true },
      VEHICLES[1],
    ];

    const built = buildSchedulingPrompts({
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
      instructorProfile,
      branches: BRANCHES,
      vehicles: mixedVehicles,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
    });

    expect(built.session.hasInstructorHome).toBe(true);
    expect(built.session.instructorHomeAnonId).toBe('H1');

    const promptText = `${built.systemPrompt}\n${built.userPrompt}`;
    expect(
      findLeakedStudentPii(promptText, STUDENTS, BRANCHES, mixedVehicles, instructorProfile),
    ).toEqual([]);
    expect(built.userPrompt).toContain('Wohnort Fahrlehrer (H1)');
    expect(built.userPrompt).toContain('"used_privately": true');
    expect(built.userPrompt).toContain('"day_start_location": "Wohnort Fahrlehrer (H1)"');
    expect(built.userPrompt).toContain('"day_start_location": "Filiale F1"');

    const caught = findLeakedStudentPii(
      'Treffpunkt Birkenallee 42 in 82152 Planegg',
      STUDENTS,
      BRANCHES,
      mixedVehicles,
      instructorProfile,
    );
    expect(caught).toContain('instructor.street:Birkenallee 42');
    expect(caught).toContain('instructor.postalCode:82152');
    expect(caught).toContain('instructor.city:Planegg');

    expect(deanonymizeText('Erste Fahrt ab Wohnort H1, Rückweg H1', built.session)).toBe(
      'Erste Fahrt ab Wohnort Fahrlehrer, Rückweg Wohnort Fahrlehrer',
    );
  });

  it('does not flag generic non-PII category labels like Übungsplatz or Schule while still catching real leaks', () => {
    expect(isGenericNonPiiLocationLabel('Übungsplatz')).toBe(true);
    expect(isGenericNonPiiLocationLabel('  Schule  ')).toBe(true);
    expect(isGenericNonPiiLocationLabel('Filiale')).toBe(true);
    expect(isGenericNonPiiLocationLabel('Verkehrsübungsplatz Nord')).toBe(false);

    const genericSpecialLocation: SpecialLocationDto = {
      id: 'sp-generic',
      schoolId: 'sch-1',
      label: 'Übungsplatz',
      locationCategory: 'practice_area',
      street: 'Gewerbering 18',
      postalCode: '94315',
      city: 'Straubing',
      latitude: 48.881,
      longitude: 12.574,
      isActive: true,
    };
    const specificSpecialLocation: SpecialLocationDto = {
      ...genericSpecialLocation,
      id: 'sp-specific',
      label: 'Verkehrsübungsplatz Nord',
    };
    const genericBranch: BranchDto = {
      ...BRANCHES[0],
      id: 'br-generic',
      name: 'Filiale',
    };
    const stuWithGenericLoc: StudentDto = {
      ...STUDENTS[0],
      defaultBranchId: genericBranch.id,
      savedLocations: [
        {
          id: 'loc-school',
          studentId: STUDENTS[0].id,
          label: 'Schule',
          locationCategory: 'school',
          street: 'Schulweg 5',
          postalCode: '81373',
          city: 'München',
          latitude: 48.12,
          longitude: 11.54,
          isDefaultHome: false,
        },
      ],
      availabilities: [
        {
          ...STUDENTS[0].availabilities[0],
          pickupLocationType: 'special_location',
          pickupLocationId: genericSpecialLocation.id,
          dropoffLocationType: 'student_saved',
          dropoffLocationId: 'loc-school',
        },
      ],
    };

    const built = buildSchedulingPrompts({
      rangeStart: '2026-12-14',
      rangeEnd: '2026-12-19',
      branches: [genericBranch],
      specialLocations: [genericSpecialLocation],
      vehicles: VEHICLES,
      students: [stuWithGenericLoc],
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
    });

    const promptText = `${built.systemPrompt}\n${built.userPrompt}`;
    expect(promptText).toContain('"category": "Übungsplatz"');
    expect(
      findLeakedStudentPii(
        promptText,
        [stuWithGenericLoc],
        [genericBranch],
        VEHICLES,
        null,
        [genericSpecialLocation],
      ),
    ).toEqual([]);

    const caughtRealLeaks = findLeakedStudentPii(
      'Treffpunkt Verkehrsübungsplatz Nord an Gewerbering 18 in Straubing neben Schulweg 5 / Depot am Hafen 99',
      [stuWithGenericLoc],
      [genericBranch],
      VEHICLES,
      null,
      [genericSpecialLocation, specificSpecialLocation],
    );
    expect(caughtRealLeaks).toContain('specialLocation.label:Verkehrsübungsplatz Nord');
    expect(caughtRealLeaks).toContain('specialLocation.street:Gewerbering 18');
    expect(caughtRealLeaks).toContain('student.savedLocationStreet:Schulweg 5');
    expect(caughtRealLeaks).toContain('vehicle.homeLocation:Depot am Hafen 99');
  });
});
