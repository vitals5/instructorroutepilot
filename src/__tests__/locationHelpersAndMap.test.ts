import { describe, expect, it } from 'vitest';
import { buildMapStopData } from '../components/map/mapHelpers';
import { exportLessonsToIcs, exportStudentLessonsToIcs } from '../domain/exporters';
import {
  buildQuickRouteChips,
  estimateHaversineMinutes,
  formatOneWayRouteBadge,
  isOneWayRide,
  resolveSlotLocationsForDisplay,
} from '../domain/locationHelpers';
import type {
  AvailabilitySlotDto,
  BranchDto,
  PlannedRideDto,
  SpecialLocationDto,
  StudentDto,
  StudentPortalLesson,
  StudentSavedLocationDto,
} from '../types/api';

const BRANCHES: BranchDto[] = [
  {
    id: 'br-1',
    instructorId: 'inst-1',
    name: 'Filiale Zentrum',
    street: 'Theresienplatz 1',
    postalCode: '94315',
    city: 'Straubing',
    lat: 48.8786,
    lng: 12.5713,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

const SPECIALS: SpecialLocationDto[] = [
  {
    id: 'spec-1',
    schoolId: 'school-1',
    label: 'P+R Nord',
    locationCategory: 'transit_hub',
    street: 'Chamer Str. 100',
    postalCode: '94315',
    city: 'Straubing',
    latitude: 48.901,
    longitude: 12.592,
    notes: 'Pendlerparkplatz',
    isActive: true,
  },
];

const SAVED_LOCATIONS: StudentSavedLocationDto[] = [
  {
    id: 'loc-home',
    studentId: 'stu-1',
    label: 'Wohnort Bogen',
    locationCategory: 'home',
    street: 'Bogenstraße 12',
    postalCode: '94327',
    city: 'Bogen',
    latitude: 48.911,
    longitude: 12.692,
    isDefaultHome: true,
  },
  {
    id: 'loc-school',
    studentId: 'stu-1',
    label: 'Berufsschule',
    locationCategory: 'school',
    street: 'Stadtgraben 44',
    postalCode: '94315',
    city: 'Straubing',
    latitude: 48.882,
    longitude: 12.567,
    isDefaultHome: false,
  },
];

describe('Location helpers, quick route chips, ICS export & map stops', () => {
  it('builds quick route chips covering home, saved school/work locations and flexible destination', () => {
    const chips = buildQuickRouteChips(SAVED_LOCATIONS, BRANCHES, SPECIALS);
    expect(chips.length).toBeGreaterThanOrEqual(4);
    expect(chips[0]?.label).toBe('Wohnort → Wohnort');
    expect(chips.some((c) => c.label === 'Berufsschule → Wohnort')).toBe(true);
    expect(chips.some((c) => c.label === 'Wohnort → Berufsschule')).toBe(true);
    expect(chips[chips.length - 1]?.label).toBe('Wohnort → Flexibel');
    expect(chips[chips.length - 1]?.dropoffLocationType).toBe('flexible');
  });

  it('resolves saved, branch, special, flexible, same_as_pickup and legacy override slots accurately', () => {
    const deps = {
      homeAddress: 'Bogenstraße 12, 94327 Bogen',
      savedLocations: SAVED_LOCATIONS,
      branches: BRANCHES,
      specialLocations: SPECIALS,
    };

    // 1. Saved school -> Branch (one-way)
    const schoolToBranch: AvailabilitySlotDto = {
      dayOfWeek: 2,
      specificDate: null,
      startTime: '14:00',
      endTime: '17:00',
      pickupOverrideAddress: null,
      pickupLocationType: 'student_location',
      pickupLocationId: 'loc-school',
      dropoffLocationType: 'branch',
      dropoffLocationId: 'br-1',
      isExclusion: false,
      note: null,
    };
    const r1 = resolveSlotLocationsForDisplay(schoolToBranch, deps);
    expect(r1.pickupLabel).toBe('Berufsschule');
    expect(r1.dropoffLabel).toBe('Filiale Zentrum');
    expect(r1.isOneWay).toBe(true);
    expect(r1.isFlexibleDropoff).toBe(false);
    expect(r1.hasMissingCoords).toBe(false);

    // 2. Special location -> same_as_pickup
    const specialRoundtrip: AvailabilitySlotDto = {
      dayOfWeek: 3,
      specificDate: null,
      startTime: '15:00',
      endTime: '18:00',
      pickupOverrideAddress: null,
      pickupLocationType: 'special_location',
      pickupLocationId: 'spec-1',
      dropoffLocationType: 'same_as_pickup',
      isExclusion: false,
      note: null,
    };
    const r2 = resolveSlotLocationsForDisplay(specialRoundtrip, deps);
    expect(r2.pickupLabel).toBe('P+R Nord');
    expect(r2.dropoffLabel).toBe('P+R Nord');
    expect(r2.isOneWay).toBe(false);

    // 3. Legacy pickupOverrideAddress -> flexible dropoff
    const legacyToFlex: AvailabilitySlotDto = {
      dayOfWeek: 4,
      specificDate: null,
      startTime: '16:00',
      endTime: '19:00',
      pickupOverrideAddress: 'Bahnhofplatz 1, 94315 Straubing',
      pickupOverrideLat: 48.876,
      pickupOverrideLng: 12.573,
      dropoffLocationType: 'flexible',
      isExclusion: false,
      note: null,
    };
    const r3 = resolveSlotLocationsForDisplay(legacyToFlex, deps);
    expect(r3.pickupAddress).toContain('Bahnhofplatz 1');
    expect(r3.isFlexibleDropoff).toBe(true);
    expect(r3.isOneWay).toBe(true);
    expect(r3.hasMissingCoords).toBe(false);
  });

  it('detects one-way rides, formats route badges and estimates travel minutes', () => {
    expect(
      isOneWayRide({
        pickupLabel: 'Berufsschule',
        pickupAddress: 'Stadtgraben 44, 94315 Straubing',
        dropoffLabel: 'Wohnort Bogen',
        dropoffAddress: 'Bogenstraße 12, 94327 Bogen',
      }),
    ).toBe(true);
    expect(
      isOneWayRide({
        pickupLabel: 'Wohnort Bogen',
        pickupAddress: 'Bogenstraße 12, 94327 Bogen',
        dropoffLabel: 'Wohnort Bogen',
        dropoffAddress: 'Bogenstraße 12, 94327 Bogen',
      }),
    ).toBe(false);

    expect(formatOneWayRouteBadge('Berufsschule', 'Bahnhof')).toBe('Berufsschule → Bahnhof');
    const mins = estimateHaversineMinutes(
      { lat: 48.882, lng: 12.567 },
      { lat: 48.911, lng: 12.692 },
    );
    expect(mins).toBeGreaterThanOrEqual(10);
    expect(mins).toBeLessThanOrEqual(35);
  });

  it('exports Abholung | Ende in ICS descriptions and preserves distinct dropoffCoords for RouteMap', () => {
    const stu: StudentDto = {
      id: 'stu-1',
      instructorId: 'inst-1',
      email: null,
      hasLogin: false,
      shortCode: null,
      phone: null,
      homeStreet: 'Bogenstraße 12',
      homePostalCode: '94327',
      homeCity: 'Bogen',
      homeLat: 48.911,
      homeLng: 12.692,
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
        vehicleId: 'veh-1',
        vehicleCode: 'SR-RP 101',
        vehicleLabel: 'VW Golf 8',
        reason: 'Klasse B',
        source: 'class_rule',
      },
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
      fullName: 'Anna Einweg',
    };

    const oneWayRide: PlannedRideDto = {
      id: 'ride-ow-1',
      instructorId: 'inst-1',
      studentId: 'stu-1',
      branchId: 'br-1',
      vehicleId: 'veh-1',
      secondaryVehicleId: null,
      transmission: 'manual',
      vehicleCode: 'SR-RP 101',
      vehicleLabel: 'VW Golf 8',
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      category: 'regular',
      date: '2026-12-07',
      startTime: '13:00',
      endTime: '14:30',
      durationMin: 90,
      pickupType: 'custom',
      pickupLabel: 'Berufsschule',
      pickupAddress: 'Stadtgraben 44, 94315 Straubing',
      pickupLat: 48.882,
      pickupLng: 12.567,
      dropoffType: 'home',
      dropoffLabel: 'Wohnort Bogen',
      dropoffAddress: 'Bogenstraße 12, 94327 Bogen',
      dropoffLat: 48.911,
      dropoffLng: 12.692,
      estimatedDeadheadMin: 5,
      estimatedDeadheadKm: 2.4,
      status: 'confirmed',
      aiNote: null,
      source: 'ai',
    };

    const ics = exportLessonsToIcs([oneWayRide], [stu]);
    const unfolded = ics.replace(/\r\n[ \t]/g, '');
    expect(unfolded).toContain('LOCATION:Stadtgraben 44\\, 94315 Straubing');
    expect(unfolded).toContain('Abholung: Berufsschule | Ende: Wohnort Bogen');

    const studentLesson: StudentPortalLesson = {
      id: oneWayRide.id,
      date: oneWayRide.date,
      startTime: oneWayRide.startTime,
      endTime: oneWayRide.endTime,
      durationMin: oneWayRide.durationMin,
      vehicleCode: oneWayRide.vehicleCode,
      vehicleLabel: oneWayRide.vehicleLabel,
      secondaryVehicleCode: null,
      branchName: 'Filiale Zentrum',
      transmission: oneWayRide.transmission,
      category: oneWayRide.category,
      pickupLabel: oneWayRide.pickupLabel,
      pickupAddress: oneWayRide.pickupAddress,
      dropoffLabel: oneWayRide.dropoffLabel,
      dropoffAddress: oneWayRide.dropoffAddress,
      status: oneWayRide.status,
    };
    const stuIcs = exportStudentLessonsToIcs([studentLesson], stu.fullName);
    expect(stuIcs.replace(/\r\n[ \t]/g, '')).toContain(
      'Abholung: Berufsschule | Ende: Wohnort Bogen',
    );

    const mapData = buildMapStopData({
      dayLessons: [oneWayRide],
      branches: BRANCHES,
      students: [stu],
    });
    expect(mapData.localizedItems).toHaveLength(1);
    expect(mapData.localizedItems[0]?.pickupCoords).toEqual({ lat: 48.882, lng: 12.567 });
    expect(mapData.localizedItems[0]?.dropoffCoords).toEqual({ lat: 48.911, lng: 12.692 });
  });
});
