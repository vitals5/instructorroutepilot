import { describe, expect, it } from 'vitest';
import { computeVehicleLiveLocations } from '../services/vehicleLocations.js';
import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  SchoolInstructorSummaryDto,
  StudentDto,
  VehicleDto,
} from '../types.js';

const BRANCH_MAIN: BranchDto = {
  id: 'br-1',
  instructorId: 'inst-a',
  name: 'Filiale Straubing Süd',
  street: 'Passauer Str. 20',
  postalCode: '94315',
  city: 'Straubing',
  lat: 48.875,
  lng: 12.58,
  color: '#0f766e',
  isDefaultStart: true,
  isDefaultEnd: true,
  isActive: true,
};

const INSTRUCTOR_PROFILES: InstructorProfileDto[] = [
  {
    id: 'inst-a',
    fullName: 'Max Fahrlehrer',
    email: 'max@fahrschule.de',
    role: 'instructor',
    schoolId: 'school-1',
    homeStreet: 'Geheimstr. 99',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.91,
    homeLng: 12.52,
    endOfDayAnchorEnabled: true,
    endOfDayAnchorType: 'instructor_home',
    endOfDayAnchorBranchId: null,
    endOfDayAnchorAddress: null,
    endOfDayAnchorLat: null,
    endOfDayAnchorLng: null,
    endOfDayWeight: 'high',
  },
  {
    id: 'inst-no-home',
    fullName: 'Ben Ohneadresse',
    email: 'ben@fahrschule.de',
    role: 'instructor',
    schoolId: 'school-1',
    homeStreet: '',
    homePostalCode: '',
    homeCity: '',
    homeLat: null,
    homeLng: null,
    endOfDayAnchorEnabled: true,
    endOfDayAnchorType: 'instructor_home',
  },
  {
    id: 'inst-b',
    fullName: 'Anna Kollegin',
    email: 'anna@fahrschule.de',
    role: 'instructor',
    schoolId: 'school-1',
    homeStreet: 'Nordstr. 3',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.884,
    homeLng: 12.579,
    endOfDayAnchorEnabled: true,
    endOfDayAnchorType: 'branch',
    endOfDayAnchorBranchId: 'br-1',
  },
];

const INSTRUCTORS: SchoolInstructorSummaryDto[] = [
  {
    id: 'inst-a',
    fullName: 'Max Fahrlehrer',
    email: 'max@fahrschule.de',
    role: 'instructor',
    isActive: true,
    currentStatus: 'active',
    currentBlockLabel: null,
    favoriteStudentsCount: 0,
  },
  {
    id: 'inst-no-home',
    fullName: 'Ben Ohneadresse',
    email: 'ben@fahrschule.de',
    role: 'instructor',
    isActive: true,
    currentStatus: 'active',
    currentBlockLabel: null,
    favoriteStudentsCount: 0,
  },
  {
    id: 'inst-b',
    fullName: 'Anna Kollegin',
    email: 'anna@fahrschule.de',
    role: 'instructor',
    isActive: true,
    currentStatus: 'active',
    currentBlockLabel: null,
    favoriteStudentsCount: 0,
  },
];

const STUDENTS: StudentDto[] = [
  {
    id: 'stu-1',
    instructorId: 'inst-a',
    email: 'tim@schueler.de',
    hasLogin: true,
    fullName: 'Tim Schüler',
    shortCode: 'TS',
    phone: null,
    homeStreet: 'Bahnhofstr. 10',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.878,
    homeLng: 12.576,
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
    availabilities: [],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-branch',
      vehicleCode: 'SR-RP 1',
      vehicleLabel: 'VW Golf (Filiale)',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
  },
];

function makeVehicle(overrides: Partial<VehicleDto> = {}): VehicleDto {
  return {
    id: 'veh-branch',
    instructorId: 'inst-a',
    defaultInstructorId: 'inst-a',
    defaultInstructorName: 'Max Fahrlehrer',
    code: 'SR-RP 1',
    label: 'VW Golf (Filiale)',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197'],
    homeLocation: 'Filiale Straubing Süd',
    homeBranchId: 'br-1',
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
    ...overrides,
  };
}

function makeRide(overrides: Partial<PlannedRideDto> = {}): PlannedRideDto {
  return {
    id: 'ride-1',
    instructorId: 'inst-a',
    instructorName: 'Max Fahrlehrer',
    studentId: 'stu-1',
    branchId: 'br-1',
    vehicleId: 'veh-branch',
    secondaryVehicleId: null,
    transmission: 'manual',
    vehicleCode: 'SR-RP 1',
    vehicleLabel: 'VW Golf (Filiale)',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category: 'regular',
    date: '2026-12-15',
    startTime: '09:30',
    endTime: '11:00',
    durationMin: 90,
    pickupType: 'home',
    pickupLabel: 'Wohnort Tim',
    pickupAddress: 'Bahnhofstr. 10, 94315 Straubing',
    pickupLat: 48.878,
    pickupLng: 12.576,
    dropoffType: 'meeting_point',
    dropoffLabel: 'Stadtplatz Bogen',
    dropoffAddress: 'Stadtplatz 1, 94327 Bogen',
    dropoffLat: 48.911,
    dropoffLng: 12.689,
    estimatedDeadheadMin: 12,
    estimatedDeadheadKm: 9,
    status: 'confirmed',
    aiNote: null,
    source: 'manual',
    isPublished: true,
    ...overrides,
  };
}

describe('computeVehicleLiveLocations End-of-Shift Resolution', () => {
  it('places non-private branch car at Filiale (not last student dropoff) after shift end', () => {
    const vehicle = makeVehicle({ id: 'veh-branch', usedPrivately: false });
    const ride = makeRide({ vehicleId: 'veh-branch' });

    const duringRide = computeVehicleLiveLocations({
      vehicles: [vehicle],
      schoolLessons: [ride],
      branches: [BRANCH_MAIN],
      instructors: INSTRUCTORS,
      instructorProfiles: INSTRUCTOR_PROFILES,
      students: STUDENTS,
      dateIso: '2026-12-15',
      atTime: '10:15',
    }).vehicles[0];
    expect(duringRide.status).toBe('in_ride');
    expect(duringRide.locationLabel).toBe('Stadtplatz Bogen');
    expect(duringRide.endOfDayLocation.label).toBe('Filiale Straubing Süd');
    expect(duringRide.endOfDayLocation.address).toBe('Passauer Str. 20, 94315 Straubing');
    expect(duringRide.endOfDayLocation.locationType).toBe('branch');

    const afterShift = computeVehicleLiveLocations({
      vehicles: [vehicle],
      schoolLessons: [ride],
      branches: [BRANCH_MAIN],
      instructors: INSTRUCTORS,
      instructorProfiles: INSTRUCTOR_PROFILES,
      students: STUDENTS,
      dateIso: '2026-12-15',
      atTime: '11:30',
    }).vehicles[0];
    expect(afterShift.status).toBe('parked');
    expect(afterShift.parkingReason).toBe('shift_end');
    expect(afterShift.locationLabel).toBe('Filiale Straubing Süd');
    expect(afterShift.locationAddress).toBe('Passauer Str. 20, 94315 Straubing');
    expect(afterShift.endOfDayLocation.label).toBe('Filiale Straubing Süd');
  });

  it('places privately used vehicle at instructor home before first ride and after last ride', () => {
    const privVehicle = makeVehicle({
      id: 'veh-priv',
      usedPrivately: true,
      defaultInstructorId: 'inst-a',
      instructorId: 'inst-a',
    });
    const ride = makeRide({ vehicleId: 'veh-priv' });

    const morning = computeVehicleLiveLocations({
      vehicles: [privVehicle],
      schoolLessons: [ride],
      branches: [BRANCH_MAIN],
      instructors: INSTRUCTORS,
      instructorProfiles: INSTRUCTOR_PROFILES,
      students: STUDENTS,
      dateIso: '2026-12-15',
      atTime: '08:00',
    }).vehicles[0];
    expect(morning.status).toBe('parked');
    expect(morning.parkingReason).toBe('depot');
    expect(morning.locationLabel).toBe('Wohnort Max Fahrlehrer');
    expect(morning.locationAddress).toBe('Geheimstr. 99, 94315 Straubing');

    const duringRide = computeVehicleLiveLocations({
      vehicles: [privVehicle],
      schoolLessons: [ride],
      branches: [BRANCH_MAIN],
      instructors: INSTRUCTORS,
      instructorProfiles: INSTRUCTOR_PROFILES,
      students: STUDENTS,
      dateIso: '2026-12-15',
      atTime: '10:15',
    }).vehicles[0];
    expect(duringRide.endOfDayLocation.label).toBe('Wohnort Max Fahrlehrer');
    expect(duringRide.endOfDayLocation.address).toBe('Geheimstr. 99, 94315 Straubing');
    expect(duringRide.endOfDayLocation.locationType).toBe('instructor_home');

    const afterShift = computeVehicleLiveLocations({
      vehicles: [privVehicle],
      schoolLessons: [ride],
      branches: [BRANCH_MAIN],
      instructors: INSTRUCTORS,
      instructorProfiles: INSTRUCTOR_PROFILES,
      students: STUDENTS,
      dateIso: '2026-12-15',
      atTime: '11:30',
    }).vehicles[0];
    expect(afterShift.status).toBe('parked');
    expect(afterShift.parkingReason).toBe('shift_end');
    expect(afterShift.locationLabel).toBe('Wohnort Max Fahrlehrer');
    expect(afterShift.locationAddress).toBe('Geheimstr. 99, 94315 Straubing');
  });

  it('keeps between-rides dropoff for same instructor while resolving shift handover and missing-home fallback to branch', () => {
    const sharedCar = makeVehicle({ id: 'veh-shared', usedPrivately: false });
    const rideA1 = makeRide({
      id: 'r-a1',
      vehicleId: 'veh-shared',
      instructorId: 'inst-a',
      startTime: '09:30',
      endTime: '11:00',
      dropoffLabel: 'Stadtplatz Bogen',
      dropoffAddress: 'Stadtplatz 1, 94327 Bogen',
    });
    const rideA2 = makeRide({
      id: 'r-a2',
      vehicleId: 'veh-shared',
      instructorId: 'inst-a',
      startTime: '11:30',
      endTime: '13:00',
      dropoffLabel: 'Bahnhof Straubing',
      dropoffAddress: 'Bahnhofplatz 1, 94315 Straubing',
    });
    const rideB1 = makeRide({
      id: 'r-b1',
      vehicleId: 'veh-shared',
      instructorId: 'inst-b',
      instructorName: 'Anna Kollegin',
      startTime: '15:00',
      endTime: '16:30',
      dropoffLabel: 'Marktplatz Geiselhöring',
      dropoffAddress: 'Stadtplatz 4, 94333 Geiselhöring',
    });

    // Between two rides of Instructor A -> stays at intermediate dropoff; endOfDayLocation is Filiale
    const betweenSameInst = computeVehicleLiveLocations({
      vehicles: [sharedCar],
      schoolLessons: [rideA1, rideA2, rideB1],
      branches: [BRANCH_MAIN],
      instructors: INSTRUCTORS,
      instructorProfiles: INSTRUCTOR_PROFILES,
      students: STUDENTS,
      dateIso: '2026-12-15',
      atTime: '11:10',
    }).vehicles[0];
    expect(betweenSameInst.parkingReason).toBe('between_rides');
    expect(betweenSameInst.locationLabel).toBe('Stadtplatz Bogen');
    expect(betweenSameInst.endOfDayLocation.label).toBe('Filiale Straubing Süd');
    expect(betweenSameInst.endOfDayLocation.expectedAt).toBe('16:30');

    // After Instructor A finishes before Instructor B takes over -> handover/shift_end at Filiale
    const handoverAfterA = computeVehicleLiveLocations({
      vehicles: [sharedCar],
      schoolLessons: [rideA1, rideA2, rideB1],
      branches: [BRANCH_MAIN],
      instructors: INSTRUCTORS,
      instructorProfiles: INSTRUCTOR_PROFILES,
      students: STUDENTS,
      dateIso: '2026-12-15',
      atTime: '13:30',
    }).vehicles[0];
    expect(handoverAfterA.status).toBe('parked');
    expect(['shift_end', 'handover']).toContain(handoverAfterA.parkingReason);
    expect(handoverAfterA.locationLabel).toBe('Filiale Straubing Süd');

    // Private car whose instructor has no home address falls back cleanly to Filiale
    const privNoHomeCar = makeVehicle({
      id: 'veh-priv-no-home',
      usedPrivately: true,
      instructorId: 'inst-no-home',
      defaultInstructorId: 'inst-no-home',
      defaultInstructorName: 'Ben Ohneadresse',
    });
    const rideNoHome = makeRide({
      id: 'r-nohome',
      vehicleId: 'veh-priv-no-home',
      instructorId: 'inst-no-home',
      instructorName: 'Ben Ohneadresse',
    });
    const privFallback = computeVehicleLiveLocations({
      vehicles: [privNoHomeCar],
      schoolLessons: [rideNoHome],
      branches: [BRANCH_MAIN],
      instructors: INSTRUCTORS,
      instructorProfiles: INSTRUCTOR_PROFILES,
      students: STUDENTS,
      dateIso: '2026-12-15',
      atTime: '11:30',
    }).vehicles[0];
    expect(privFallback.parkingReason).toBe('shift_end');
    expect(privFallback.locationLabel).toBe('Filiale Straubing Süd');
    expect(privFallback.endOfDayLocation.locationType).toBe('branch');
  });
});
