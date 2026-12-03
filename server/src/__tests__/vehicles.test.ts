import { describe, expect, it } from 'vitest';
import { resolveRequiredVehicle } from '../services/vehicles.js';
import type { VehicleDto } from '../types.js';

const VEHICLES: VehicleDto[] = [
  {
    id: 'veh-manual',
    instructorId: 'inst-1',
    code: 'FS-M1',
    label: 'PKW Schalter',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197', 'BE'],
    homeLocation: 'Hauptdepot Nord',
    homeBranchId: null,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
  {
    id: 'veh-auto',
    instructorId: 'inst-1',
    code: 'FS-A1',
    label: 'PKW Automatik',
    vehicleType: 'car_automatic',
    transmission: 'automatic',
    compatibleClasses: ['B78', 'B197'],
    homeLocation: 'Hauptdepot Nord',
    homeBranchId: null,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#2563eb',
  },
  {
    id: 'veh-trailer',
    instructorId: 'inst-1',
    code: 'FS-ANH1',
    label: 'Ausbildungsanhänger BE',
    vehicleType: 'trailer',
    transmission: 'none',
    compatibleClasses: ['BE'],
    homeLocation: 'Anhängerplatz Ost',
    homeBranchId: null,
    usedPrivately: false,
    isDefaultForTransmission: false,
    isActive: true,
    color: '#4f46e5',
  },
  {
    id: 'veh-moto',
    instructorId: 'inst-1',
    code: 'FS-KRAFTRAD',
    label: 'Schulungs-Motorrad A',
    vehicleType: 'motorcycle',
    compatibleClasses: ['A', 'A2', 'A1'],
    transmission: 'manual',
    homeLocation: 'Motorradgarage',
    homeBranchId: null,
    usedPrivately: false,
    isDefaultForTransmission: false,
    isActive: true,
    color: '#d97706',
  },
  {
    id: 'veh-support',
    instructorId: 'inst-1',
    code: 'FS-BEGLEIT',
    label: 'Begleit-PKW',
    vehicleType: 'support_vehicle',
    transmission: 'automatic',
    compatibleClasses: ['A', 'A2', 'A1', 'AM'],
    homeLocation: 'Motorradgarage',
    homeBranchId: null,
    usedPrivately: false,
    isDefaultForTransmission: false,
    isActive: true,
    color: '#4f46e5',
  },
];

describe('Variable vehicle pool, B197 thresholds, and combinations (BE / Zweirad)', () => {
  it('assigns matching pool vehicles by license class without hardcoded plate names', () => {
    const bRes = resolveRequiredVehicle({
      student: { licenseClass: 'B', completedLessonsCount: 0 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
    });
    expect(bRes.transmission).toBe('manual');
    expect(bRes.vehicleCode).toBe('FS-M1');

    const b78Res = resolveRequiredVehicle({
      student: { licenseClass: 'B78', completedLessonsCount: 7 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
    });
    expect(b78Res.transmission).toBe('automatic');
    expect(b78Res.vehicleCode).toBe('FS-A1');
  });

  it('switches B197 to manual using per-student b197SwitchAtLesson or global rule', () => {
    const rules = { b197ManualFromLesson: 5, b197ManualLessonCount: 10 };

    const t4 = resolveRequiredVehicle({
      student: { licenseClass: 'B197', completedLessonsCount: 3, completedRegularUnits: 3 },
      vehicles: VEHICLES,
      rules,
    });
    expect(t4.transmission).toBe('automatic');
    expect(t4.vehicleCode).toBe('FS-A1');

    const t5 = resolveRequiredVehicle({
      student: { licenseClass: 'B197', completedLessonsCount: 4, completedRegularUnits: 4 },
      vehicles: VEHICLES,
      rules,
    });
    expect(t5.transmission).toBe('manual');
    expect(t5.vehicleCode).toBe('FS-M1');

    // Per-student threshold override: switch at 7 instead of global 5
    const customStillAuto = resolveRequiredVehicle({
      student: {
        licenseClass: 'B197',
        completedLessonsCount: 5,
        completedRegularUnits: 5,
        b197SwitchAtLesson: 7,
      },
      vehicles: VEHICLES,
      rules,
    });
    expect(customStillAuto.transmission).toBe('automatic');
    expect(customStillAuto.vehicleCode).toBe('FS-A1');

    const customSwitched = resolveRequiredVehicle({
      student: {
        licenseClass: 'B197',
        completedLessonsCount: 6,
        completedRegularUnits: 6,
        b197SwitchAtLesson: 7,
      },
      vehicles: VEHICLES,
      rules,
    });
    expect(customSwitched.transmission).toBe('manual');
    expect(customSwitched.vehicleCode).toBe('FS-M1');

    // Back to automatic after 10 manual lessons when b197ManualLessonCount === 10
    const t15 = resolveRequiredVehicle({
      student: { licenseClass: 'B197', completedLessonsCount: 14, completedRegularUnits: 14 },
      vehicles: VEHICLES,
      rules,
    });
    expect(t15.transmission).toBe('automatic');
    expect(t15.vehicleCode).toBe('FS-A1');
  });

  it('resolves BE tractor+trailer and Class A motorcycle+support vehicle pairs', () => {
    const beRes = resolveRequiredVehicle({
      student: { licenseClass: 'BE', completedLessonsCount: 0 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
    });
    expect(beRes.vehicleCode).toBe('FS-M1');
    expect(beRes.secondaryVehicleId).toBe('veh-trailer');
    expect(beRes.secondaryVehicleCode).toBe('FS-ANH1');
    expect(beRes.transmission).toBe('manual');

    const aRes = resolveRequiredVehicle({
      student: { licenseClass: 'A', completedLessonsCount: 2 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
    });
    expect(aRes.vehicleCode).toBe('FS-KRAFTRAD');
    expect(aRes.vehicleType).toBe('motorcycle');
    expect(aRes.secondaryVehicleId).toBe('veh-support');
    expect(aRes.secondaryVehicleCode).toBe('FS-BEGLEIT');
    expect(aRes.secondaryVehicleType).toBe('support_vehicle');
    expect(aRes.transmission).toBe('mixed');
  });

  it('pairs motorcycle with flexible free PKW (manual or automatic) when support vehicle is busy or absent', () => {
    const busySupport = resolveRequiredVehicle({
      student: { licenseClass: 'A', completedLessonsCount: 1 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
      busyVehicleIds: new Set(['veh-support']),
    });
    expect(busySupport.vehicleCode).toBe('FS-KRAFTRAD');
    expect(busySupport.vehicleType).toBe('motorcycle');
    expect(busySupport.secondaryVehicleId).toBe('veh-auto');
    expect(busySupport.secondaryVehicleCode).toBe('FS-A1');
    expect(busySupport.secondaryVehicleType).toBe('car_automatic');

    const busySupportAndAuto = resolveRequiredVehicle({
      student: { licenseClass: 'A', completedLessonsCount: 1 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
      busyVehicleIds: new Set(['veh-support', 'veh-auto']),
    });
    expect(busySupportAndAuto.vehicleCode).toBe('FS-KRAFTRAD');
    expect(busySupportAndAuto.secondaryVehicleId).toBe('veh-manual');
    expect(busySupportAndAuto.secondaryVehicleCode).toBe('FS-M1');
    expect(busySupportAndAuto.secondaryVehicleType).toBe('car_manual');

    const withPreferredAutoEscort = resolveRequiredVehicle({
      student: { licenseClass: 'A', completedLessonsCount: 1 },
      vehicles: VEHICLES.filter((v) => v.id !== 'veh-support'),
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
      preferredEscortVehicleId: 'veh-auto',
    });
    expect(withPreferredAutoEscort.vehicleCode).toBe('FS-KRAFTRAD');
    expect(withPreferredAutoEscort.secondaryVehicleId).toBe('veh-auto');
    expect(withPreferredAutoEscort.secondaryVehicleType).toBe('car_automatic');
    expect(withPreferredAutoEscort.transmission).toBe('mixed');
  });

  it('allows BE regular lessons without trailer and supports flexible manual/automatic towing PKW', () => {
    const beRegular = resolveRequiredVehicle({
      student: { licenseClass: 'BE', completedLessonsCount: 1 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
      category: 'regular',
    });
    expect(beRegular.vehicleCode).toBe('FS-M1');
    expect(beRegular.vehicleType).toBe('car_manual');
    expect(beRegular.secondaryVehicleId).toBeNull();
    expect(beRegular.secondaryVehicleCode).toBeNull();

    // When manual PKW is busy, BE special ride flexibly uses free automatic PKW + trailer
    const beOverlandAuto = resolveRequiredVehicle({
      student: { licenseClass: 'BE', completedLessonsCount: 1 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
      category: 'overland',
      busyVehicleIds: new Set(['veh-manual']),
    });
    expect(beOverlandAuto.vehicleCode).toBe('FS-A1');
    expect(beOverlandAuto.vehicleType).toBe('car_automatic');
    expect(beOverlandAuto.secondaryVehicleId).toBe('veh-trailer');
    expect(beOverlandAuto.secondaryVehicleType).toBe('trailer');
  });

  it('prioritizes student override and explicit lesson override over automatic rules', () => {
    const studentOverride = resolveRequiredVehicle({
      student: {
        licenseClass: 'B197',
        completedLessonsCount: 1,
        vehicleOverrideId: 'veh-manual',
      },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
    });
    expect(studentOverride.vehicleCode).toBe('FS-M1');
    expect(studentOverride.source).toBe('student_override');

    const lessonOverride = resolveRequiredVehicle({
      student: {
        licenseClass: 'B197',
        completedLessonsCount: 1,
        vehicleOverrideId: 'veh-manual',
      },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
      lessonOverrideVehicleId: 'veh-auto',
    });
    expect(lessonOverride.vehicleCode).toBe('FS-A1');
    expect(lessonOverride.source).toBe('lesson_override');
  });
});
