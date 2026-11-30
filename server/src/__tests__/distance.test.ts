import { describe, expect, it } from 'vitest';
import {
  formatAddress,
  parseSingleLineAddress,
  resolveVehicleDayAnchorLocation,
} from '../services/distance.js';
import type { BranchDto, InstructorProfileDto, VehicleDto } from '../types.js';

const BRANCH_MAIN: BranchDto = {
  id: 'br-main',
  instructorId: 'inst-1',
  name: 'Filiale Hauptplatz',
  street: 'Stadtgraben 10',
  postalCode: '94315',
  city: 'Straubing',
  lat: 48.881,
  lng: 12.573,
  color: '#0f766e',
  isDefaultStart: true,
  isDefaultEnd: true,
  isActive: true,
};

const BRANCH_EAST: BranchDto = {
  id: 'br-east',
  instructorId: 'inst-1',
  name: 'Filiale Ost',
  street: 'Chamer Str. 22',
  postalCode: '94315',
  city: 'Straubing',
  lat: 48.89,
  lng: 12.605,
  color: '#2563eb',
  isDefaultStart: false,
  isDefaultEnd: false,
  isActive: true,
};

const INSTRUCTOR_HOME: InstructorProfileDto = {
  id: 'inst-1',
  fullName: 'Max Fahrlehrer',
  homeStreet: 'Bogenweg 5',
  homePostalCode: '94327',
  homeCity: 'Bogen',
  homeLat: 48.911,
  homeLng: 12.689,
};

describe('Server single-line address parser and formatter', () => {
  it('parses standard, comma-less, PLZ-first, and landmark strings cleanly', () => {
    expect(parseSingleLineAddress('Ob. Bachstraße 14, 94315 Straubing')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(parseSingleLineAddress('Ob. Bachstraße 14 94315 Straubing')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(
      parseSingleLineAddress('Theresienplatz 1, 94315, Straubing, Germany'),
    ).toEqual({
      street: 'Theresienplatz 1',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(parseSingleLineAddress('94315 Straubing, Ob. Bachstraße 14')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '94315',
      city: 'Straubing',
    });
    expect(parseSingleLineAddress('Ob. Bachstraße 14, Straubing')).toEqual({
      street: 'Ob. Bachstraße 14',
      postalCode: '',
      city: 'Straubing',
    });
    expect(parseSingleLineAddress('Berufsschule Straubing')).toEqual({
      street: 'Berufsschule Straubing',
      postalCode: '',
      city: '',
    });
  });

  it('round-trips via formatAddress without stray commas', () => {
    const samples = [
      { street: 'Öblinger Str. 8', postalCode: '94315', city: 'Straubing' },
      { street: '', postalCode: '94315', city: 'Straubing' },
      { street: 'Lenaustraße 11', postalCode: '', city: 'Straubing' },
      { street: 'Bahnhof Straubing', postalCode: '', city: '' },
    ];
    for (const s of samples) {
      expect(parseSingleLineAddress(formatAddress(s))).toEqual(s);
    }
  });
});

describe('resolveVehicleDayAnchorLocation (private vs branch & secondary depot)', () => {
  const privateCar: VehicleDto = {
    id: 'v-priv',
    instructorId: 'inst-1',
    code: 'SR-PR 1',
    label: 'Privatwagen',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197'],
    homeLocation: '',
    homeBranchId: BRANCH_EAST.id,
    usedPrivately: true,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  };

  const fleetCar: VehicleDto = {
    ...privateCar,
    id: 'v-fleet',
    code: 'SR-FL 2',
    usedPrivately: false,
  };

  const fleetTrailer: VehicleDto = {
    id: 'v-trailer',
    instructorId: 'inst-1',
    code: 'SR-ANH 9',
    label: 'Anhänger BE',
    vehicleType: 'trailer',
    transmission: 'none',
    compatibleClasses: ['BE'],
    homeLocation: '',
    homeBranchId: BRANCH_MAIN.id,
    usedPrivately: false,
    isDefaultForTransmission: false,
    isActive: true,
    color: '#4f46e5',
  };

  it('starts and ends at instructor home when primary vehicle is used privately and address exists', () => {
    const startRes = resolveVehicleDayAnchorLocation({
      vehicle: privateCar,
      branches: [BRANCH_MAIN, BRANCH_EAST],
      instructorProfile: INSTRUCTOR_HOME,
      role: 'start',
    });
    const endRes = resolveVehicleDayAnchorLocation({
      vehicle: privateCar,
      branches: [BRANCH_MAIN, BRANCH_EAST],
      instructorProfile: INSTRUCTOR_HOME,
      role: 'end',
    });
    expect(startRes.source).toBe('instructor_home');
    expect(startRes.location.label).toBe('Wohnort Fahrlehrer');
    expect(startRes.location.lat).toBe(48.911);
    expect(endRes.source).toBe('instructor_home');
    expect(endRes.location.lng).toBe(12.689);
  });

  it('falls back cleanly to vehicle branch or default branch when instructor home address is missing', () => {
    const emptyHome: InstructorProfileDto = {
      id: 'inst-1',
      fullName: 'Max',
      homeStreet: '',
      homePostalCode: '',
      homeCity: '',
      homeLat: null,
      homeLng: null,
    };
    const res = resolveVehicleDayAnchorLocation({
      vehicle: privateCar,
      branches: [BRANCH_MAIN, BRANCH_EAST],
      instructorProfile: emptyHome,
      role: 'start',
    });
    expect(res.source).toBe('vehicle_branch');
    expect(res.branch?.id).toBe(BRANCH_EAST.id);
    expect(res.location.label).toBe('Filiale Ost');
  });

  it('starts from selected vehicle branch (or default branch) when vehicle is not used privately', () => {
    const resWithBranch = resolveVehicleDayAnchorLocation({
      vehicle: fleetCar,
      branches: [BRANCH_MAIN, BRANCH_EAST],
      instructorProfile: INSTRUCTOR_HOME,
      role: 'start',
    });
    expect(resWithBranch.source).toBe('vehicle_branch');
    expect(resWithBranch.branch?.id).toBe(BRANCH_EAST.id);

    const noBranchCar: VehicleDto = { ...fleetCar, homeBranchId: null };
    const resDefault = resolveVehicleDayAnchorLocation({
      vehicle: noBranchCar,
      branches: [BRANCH_MAIN, BRANCH_EAST],
      instructorProfile: INSTRUCTOR_HOME,
      role: 'start',
    });
    expect(resDefault.source).toBe('default_branch');
    expect(resDefault.branch?.id).toBe(BRANCH_MAIN.id);
  });

  it('overrides private tractor home anchor to secondary vehicle depot when secondary vehicle is non-private', () => {
    const res = resolveVehicleDayAnchorLocation({
      vehicle: privateCar,
      secondaryVehicle: fleetTrailer,
      branches: [BRANCH_MAIN, BRANCH_EAST],
      instructorProfile: INSTRUCTOR_HOME,
      role: 'start',
    });
    expect(res.source).toBe('secondary_branch');
    expect(res.branch?.id).toBe(BRANCH_MAIN.id);
    expect(res.location.label).toBe('Filiale Hauptplatz');
  });
});
