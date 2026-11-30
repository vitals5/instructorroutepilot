import { describe, expect, it } from 'vitest';
import {
  buildMapStopData,
  normalizeAddressKey,
} from '../components/map/mapHelpers';
import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
} from '../types/api';

const BRANCHES: BranchDto[] = [
  {
    id: 'br-zentrum',
    instructorId: 'inst-1',
    name: 'Filiale Zentrum',
    street: 'Theresienplatz 1',
    postalCode: '94315',
    city: 'Straubing',
    lat: 48.878604,
    lng: 12.571362,
    color: '#0f766e',
    isDefaultStart: true,
    isDefaultEnd: true,
    isActive: true,
  },
];

function makeStudent(
  overrides: Partial<StudentDto> & Pick<StudentDto, 'id' | 'fullName'>,
): StudentDto {
  return {
    instructorId: 'inst-1',
    email: null,
    hasLogin: false,
    shortCode: null,
    phone: null,
    homeStreet: '',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: null,
    homeLng: null,
    defaultBranchId: 'br-zentrum',
    licenseClass: 'B197',
    completedLessonsCount: 0,
    completedRegularUnits: 0,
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
      reason: 'B197',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    ...overrides,
  };
}

function makeRide(
  overrides: Partial<PlannedRideDto> & Pick<PlannedRideDto, 'id' | 'studentId' | 'startTime' | 'endTime'>,
): PlannedRideDto {
  return {
    instructorId: 'inst-1',
    branchId: 'br-zentrum',
    vehicleId: 'veh-auto',
    secondaryVehicleId: null,
    transmission: 'automatic',
    vehicleCode: 'RMB 833',
    vehicleLabel: 'RMB 833 (Automatik)',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category: 'regular',
    date: '2026-11-30',
    durationMin: 45,
    pickupType: 'home',
    pickupLabel: 'Wohnort',
    pickupAddress: '',
    pickupLat: null,
    pickupLng: null,
    dropoffType: 'home',
    dropoffLabel: 'Wohnort',
    dropoffAddress: '',
    dropoffLat: null,
    dropoffLng: null,
    estimatedDeadheadMin: 6,
    estimatedDeadheadKm: 3.2,
    status: 'draft',
    aiNote: null,
    source: 'ai',
    ...overrides,
  };
}

describe('RouteMap stop grouping & missing-coordinate resolution', () => {
  const julia = makeStudent({
    id: 'stu-julia',
    fullName: 'Julia Demoschüler',
    homeStreet: 'Öblinger Str. 8',
    homeLat: 48.889127,
    homeLng: 12.637804,
  });

  const thomasMissing = makeStudent({
    id: 'stu-thomas',
    fullName: 'Thomas Demoschüler',
    homeStreet: 'Ob. Bachstraße 14',
    homeLat: null,
    homeLng: null,
  });

  const existingJulia = makeRide({
    id: 'ride-1',
    studentId: julia.id,
    startTime: '09:00',
    endTime: '09:45',
    status: 'confirmed',
    source: 'manual',
    pickupAddress: 'Öblinger Str. 8, 94315 Straubing',
    pickupLat: 48.889127,
    pickupLng: 12.637804,
    dropoffAddress: 'Öblinger Str. 8, 94315 Straubing',
    dropoffLat: 48.889127,
    dropoffLng: 12.637804,
  });

  const propThomas1 = makeRide({
    id: 'ride-2',
    studentId: thomasMissing.id,
    startTime: '12:00',
    endTime: '12:45',
    pickupAddress: 'Ob. Bachstraße 14, 94315 Straubing',
    dropoffAddress: 'Ob. Bachstraße 14, 94315 Straubing',
  });

  const propThomas2 = makeRide({
    id: 'ride-3',
    studentId: thomasMissing.id,
    startTime: '12:55',
    endTime: '13:40',
    pickupAddress: 'Ob. Bachstraße 14, 94315 Straubing',
    dropoffAddress: 'Ob. Bachstraße 14, 94315 Straubing',
  });

  const propJulia2 = makeRide({
    id: 'ride-4',
    studentId: julia.id,
    startTime: '15:00',
    endTime: '15:45',
    pickupAddress: 'Öblinger Str. 8, 94315 Straubing',
    pickupLat: 48.889127,
    pickupLng: 12.637804,
    dropoffAddress: 'Öblinger Str. 8, 94315 Straubing',
    dropoffLat: 48.889127,
    dropoffLng: 12.637804,
  });

  const proposedIds = [propThomas1.id, propThomas2.id, propJulia2.id];

  it('surfaces unmapped lessons and missing addresses instead of silently dropping stops', () => {
    const result = buildMapStopData({
      dayLessons: [existingJulia, propThomas1, propThomas2, propJulia2],
      branches: BRANCHES,
      students: [julia, thomasMissing],
      proposedLessonIds: proposedIds,
    });

    expect(result.localizedItems).toHaveLength(2);
    expect(result.unmappedLessons).toHaveLength(2);
    expect(result.unmappedLessons.map((u) => u.index)).toEqual([2, 3]);
    expect(result.unmappedLessons[0]?.studentName).toBe('Thomas Demoschüler');
    expect(result.missingAddressesToGeocode).toEqual([
      'Ob. Bachstraße 14, 94315 Straubing',
    ]);
  });

  it('renders all 4 lessons via geocoded fallback and groups co-located stops cleanly', () => {
    const result = buildMapStopData({
      dayLessons: [propJulia2, propThomas2, existingJulia, propThomas1], // unsorted input
      branches: BRANCHES,
      students: [julia, thomasMissing],
      geocodedMap: {
        [normalizeAddressKey('Ob. Bachstraße 14, 94315 Straubing')]: {
          lat: 48.878035,
          lng: 12.569653,
        },
      },
      proposedLessonIds: proposedIds,
    });

    expect(result.localizedItems).toHaveLength(4);
    expect(result.unmappedLessons).toHaveLength(0);
    expect(result.missingAddressesToGeocode).toEqual([]);
    expect(result.groups).toHaveLength(2);

    const juliaGroup = result.groups.find((g) => g.label === '1, 4');
    const thomasGroup = result.groups.find((g) => g.label === '2, 3');
    expect(juliaGroup).toBeDefined();
    expect(juliaGroup?.hasExisting).toBe(true);
    expect(juliaGroup?.hasProposed).toBe(true);

    expect(thomasGroup).toBeDefined();
    expect(thomasGroup?.hasExisting).toBe(false);
    expect(thomasGroup?.hasProposed).toBe(true);
  });

  it('detects mixed transmission and branch overlap on grouped markers', () => {
    const manualAtBranch = makeRide({
      id: 'ride-b1',
      studentId: julia.id,
      startTime: '08:00',
      endTime: '08:45',
      transmission: 'manual',
      vehicleCode: 'RMB 828',
      pickupType: 'branch',
      pickupLat: 48.878604,
      pickupLng: 12.571362,
    });
    const autoAtBranch = makeRide({
      id: 'ride-b2',
      studentId: julia.id,
      startTime: '09:00',
      endTime: '09:45',
      transmission: 'automatic',
      vehicleCode: 'RMB 833',
      pickupType: 'branch',
      pickupLat: 48.878604,
      pickupLng: 12.571362,
    });

    const result = buildMapStopData({
      dayLessons: [manualAtBranch, autoAtBranch],
      branches: BRANCHES,
      students: [julia],
    });

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]?.label).toBe('1, 2');
    expect(result.groups[0]?.transmissionMode).toBe('mixed');
    expect(result.groups[0]?.overlapsBranch).toBe(true);
  });

  it('supports hiding individual rides while preserving permanent day stop indices', () => {
    const thomasGeo = { lat: 48.878035, lng: 12.569653 };
    const result = buildMapStopData({
      dayLessons: [existingJulia, propThomas1, propThomas2, propJulia2],
      branches: BRANCHES,
      students: [julia, thomasMissing],
      geocodedMap: {
        [normalizeAddressKey('Ob. Bachstraße 14, 94315 Straubing')]: thomasGeo,
      },
      proposedLessonIds: proposedIds,
      hiddenLessonIds: [propThomas1.id],
    });

    expect(result.localizedItems).toHaveLength(4);
    expect(result.visibleLocalizedItems).toHaveLength(3);
    expect(result.visibleLocalizedItems.map((i) => i.index)).toEqual([1, 3, 4]);
    expect(result.groups.map((g) => g.label).sort()).toEqual(['1, 4', '3']);
    const hiddenLegend = result.allLegendItems.find(
      (l) => l.lesson.id === propThomas1.id,
    );
    expect(hiddenLegend?.isVisible).toBe(false);
  });

  it('simulates a single ride with its true deadhead origin from the previous ride', () => {
    const thomasGeo = { lat: 48.878035, lng: 12.569653 };
    const juliaGeo = { lat: 48.889127, lng: 12.637804 };
    const result = buildMapStopData({
      dayLessons: [existingJulia, propThomas1, propThomas2, propJulia2],
      branches: BRANCHES,
      students: [julia, thomasMissing],
      geocodedMap: {
        [normalizeAddressKey('Ob. Bachstraße 14, 94315 Straubing')]: thomasGeo,
      },
      proposedLessonIds: proposedIds,
      simulatedLessonId: propThomas1.id, // #2 follows #1 (Julia)
    });

    expect(result.visibleLocalizedItems).toHaveLength(1);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]?.label).toBe('2');
    expect(result.activeSimulationItem?.index).toBe(2);
    // Ride #2 deadhead starts from ride #1 dropoff (Julia's home), NOT the branch
    expect(result.activeSimulationItem?.deadheadFromCoords).toEqual(juliaGeo);
    expect(result.allLegendItems.filter((i) => i.isVisible)).toHaveLength(1);
    expect(result.allLegendItems.find((i) => i.index === 2)?.isSimulated).toBe(true);
  });

  it('uses instructor home as stop #1 deadhead origin for private vehicles and overrides to trailer depot when non-private secondary vehicle is attached', () => {
    const branchOst: BranchDto = {
      id: 'br-ost',
      instructorId: 'inst-1',
      name: 'Filiale Ost',
      street: 'Chamer Str. 22',
      postalCode: '94315',
      city: 'Straubing',
      lat: 48.895,
      lng: 12.61,
      color: '#2563eb',
      isDefaultStart: false,
      isDefaultEnd: false,
      isActive: true,
    };
    const instructorHome: InstructorProfileDto = {
      id: 'inst-1',
      fullName: 'Max Fahrlehrer',
      homeStreet: 'Bogenweg 5',
      homePostalCode: '94327',
      homeCity: 'Bogen',
      homeLat: 48.911,
      homeLng: 12.689,
    };
    const vehPriv: VehicleDto = {
      id: 'veh-priv',
      instructorId: 'inst-1',
      code: 'SR-P 1',
      label: 'Privatwagen',
      vehicleType: 'car_manual',
      transmission: 'manual',
      compatibleClasses: ['B', 'BE', 'B197'],
      homeLocation: '',
      homeBranchId: branchOst.id,
      usedPrivately: true,
      isDefaultForTransmission: true,
      isActive: true,
      color: '#0f766e',
    };
    const vehFleet: VehicleDto = {
      ...vehPriv,
      id: 'veh-fleet',
      code: 'SR-F 2',
      usedPrivately: false,
    };
    const vehTrailer: VehicleDto = {
      id: 'veh-trailer',
      instructorId: 'inst-1',
      code: 'SR-A 9',
      label: 'Anhänger BE',
      vehicleType: 'trailer',
      transmission: 'none',
      compatibleClasses: ['BE'],
      homeLocation: '',
      homeBranchId: 'br-zentrum',
      usedPrivately: false,
      isDefaultForTransmission: false,
      isActive: true,
      color: '#4f46e5',
    };

    const ridePriv = makeRide({
      id: 'ride-priv',
      studentId: julia.id,
      branchId: 'br-zentrum',
      vehicleId: vehPriv.id,
      startTime: '08:00',
      endTime: '08:45',
      pickupType: 'home',
      pickupLat: 48.889127,
      pickupLng: 12.637804,
    });
    const privRes = buildMapStopData({
      dayLessons: [ridePriv],
      branches: [BRANCHES[0], branchOst],
      students: [julia],
      vehicles: [vehPriv, vehFleet, vehTrailer],
      instructorProfile: instructorHome,
    });
    expect(privRes.dayStartSource).toBe('instructor_home');
    expect(privRes.instructorHomeCoords).toEqual({ lat: 48.911, lng: 12.689 });
    expect(privRes.localizedItems[0]?.deadheadFromLabel).toBe('Wohnort Fahrlehrer');
    expect(privRes.localizedItems[0]?.deadheadFromCoords).toEqual({ lat: 48.911, lng: 12.689 });

    const fleetRes = buildMapStopData({
      dayLessons: [{ ...ridePriv, id: 'ride-fleet', vehicleId: vehFleet.id }],
      branches: [BRANCHES[0], branchOst],
      students: [julia],
      vehicles: [vehPriv, vehFleet, vehTrailer],
      instructorProfile: instructorHome,
    });
    expect(fleetRes.dayStartSource).toBe('vehicle_branch');
    expect(fleetRes.localizedItems[0]?.deadheadFromLabel).toBe('Filiale Ost');
    expect(fleetRes.localizedItems[0]?.deadheadFromCoords).toEqual({ lat: 48.895, lng: 12.61 });

    const comboRes = buildMapStopData({
      dayLessons: [
        { ...ridePriv, id: 'ride-combo', vehicleId: vehPriv.id, secondaryVehicleId: vehTrailer.id },
      ],
      branches: [BRANCHES[0], branchOst],
      students: [julia],
      vehicles: [vehPriv, vehFleet, vehTrailer],
      instructorProfile: instructorHome,
    });
    expect(comboRes.dayStartSource).toBe('secondary_branch');
    expect(comboRes.localizedItems[0]?.deadheadFromLabel).toBe('Filiale Zentrum');
    expect(comboRes.localizedItems[0]?.deadheadFromCoords).toEqual({
      lat: 48.878604,
      lng: 12.571362,
    });
  });

  it('builds dynamic per-day vehicleLegend & distinct ride colors without hardcoded Schalter/Automatik pairs', () => {
    const emptyRes = buildMapStopData({
      dayLessons: [],
      branches: BRANCHES,
      students: [julia],
      vehicles: [],
    });
    expect(emptyRes.vehicleLegend).toEqual([]);

    const manual1: VehicleDto = {
      id: 'v-m1',
      instructorId: 'inst-1',
      code: 'RMB 828',
      label: 'Golf 8 Schalter',
      vehicleType: 'car_manual',
      transmission: 'manual',
      compatibleClasses: ['B', 'BE', 'B197'],
      homeLocation: '',
      homeBranchId: 'br-zentrum',
      usedPrivately: false,
      isDefaultForTransmission: true,
      isActive: true,
      color: '#e11d48',
    };
    const manual2SameColor: VehicleDto = {
      ...manual1,
      id: 'v-m2',
      code: 'RMB 999',
      label: 'Zweit-Schalter',
      isDefaultForTransmission: false,
      color: '#e11d48',
    };
    const trailer: VehicleDto = {
      id: 'v-tr',
      instructorId: 'inst-1',
      code: 'ANH 77',
      label: 'Anhänger BE',
      vehicleType: 'trailer',
      transmission: 'none',
      compatibleClasses: ['BE'],
      homeLocation: '',
      homeBranchId: 'br-zentrum',
      usedPrivately: false,
      isDefaultForTransmission: false,
      isActive: true,
      color: '#7c3aed',
    };

    const singleRide = makeRide({
      id: 'ride-single',
      studentId: julia.id,
      vehicleId: manual1.id,
      vehicleCode: manual1.code,
      transmission: 'manual',
      startTime: '08:00',
      endTime: '08:45',
      pickupLat: 48.889127,
      pickupLng: 12.637804,
    });

    const singleDay = buildMapStopData({
      dayLessons: [singleRide],
      branches: BRANCHES,
      students: [julia],
      vehicles: [manual1, manual2SameColor, trailer],
    });
    expect(singleDay.vehicleLegend).toEqual([
      {
        key: manual1.id,
        label: 'RMB 828',
        sublabel: 'Schalter',
        color: '#e11d48',
        rideCount: 1,
        transmission: 'manual',
      },
    ]);
    expect(singleDay.localizedItems[0]?.vehicleColor).toBe('#e11d48');

    const secondManualSameStop = makeRide({
      id: 'ride-m2',
      studentId: julia.id,
      vehicleId: manual2SameColor.id,
      vehicleCode: manual2SameColor.code,
      transmission: 'manual',
      startTime: '09:00',
      endTime: '09:45',
      pickupLat: 48.889127,
      pickupLng: 12.637804,
    });
    const comboRide = makeRide({
      id: 'ride-combo',
      studentId: julia.id,
      vehicleId: manual1.id,
      vehicleCode: manual1.code,
      secondaryVehicleId: trailer.id,
      secondaryVehicleCode: trailer.code,
      transmission: 'mixed',
      startTime: '10:30',
      endTime: '12:00',
      pickupLat: 48.879,
      pickupLng: 12.575,
    });

    const multiDay = buildMapStopData({
      dayLessons: [singleRide, secondManualSameStop, comboRide],
      branches: BRANCHES,
      students: [julia],
      vehicles: [manual1, manual2SameColor, trailer],
    });

    expect(multiDay.vehicleLegend).toHaveLength(3);
    const colors = multiDay.vehicleLegend.map((e) => e.color);
    expect(new Set(colors).size).toBe(3);
    expect(multiDay.vehicleLegend[0]).toMatchObject({
      label: 'RMB 828',
      sublabel: 'Schalter',
      color: '#e11d48',
    });
    expect(multiDay.vehicleLegend[1]).toMatchObject({
      label: 'RMB 999',
      sublabel: 'Schalter',
    });
    expect(multiDay.vehicleLegend[2]).toMatchObject({
      label: 'RMB 828 + ANH 77',
      sublabel: 'Gespann',
      color: '#7c3aed',
    });

    const groupedStop = multiDay.groups.find((g) => g.label === '1, 2');
    expect(groupedStop?.colors).toEqual([colors[0], colors[1]]);
    expect(groupedStop?.backgroundStyle).toContain('linear-gradient(135deg');
    expect(multiDay.allLegendItems[2]?.vehicleDisplayLabel).toBe('RMB 828 + ANH 77');
    expect(multiDay.allLegendItems[2]?.transmissionLabel).toBe('Gespann');
  });
});
