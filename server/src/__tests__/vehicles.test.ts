import { describe, expect, it } from 'vitest';
import { resolveRequiredVehicle } from '../services/vehicles.js';
import type { VehicleDto } from '../types.js';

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

describe('vehicle & transmission rules (B, B197, B78, RMB 828 / RMB 833)', () => {
  it('assigns RMB 828 (manual) for class B and RMB 833 (automatic) for class B78', () => {
    const bRes = resolveRequiredVehicle({
      student: { licenseClass: 'B', completedLessonsCount: 0 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
    });
    expect(bRes.transmission).toBe('manual');
    expect(bRes.vehicleCode).toBe('RMB 828');

    const b78Res = resolveRequiredVehicle({
      student: { licenseClass: 'B78', completedLessonsCount: 7 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
    });
    expect(b78Res.transmission).toBe('automatic');
    expect(b78Res.vehicleCode).toBe('RMB 833');
  });

  it('switches B197 to manual from configurable threshold lesson and back after phase completes', () => {
    const rules = { b197ManualFromLesson: 5, b197ManualLessonCount: 10 };

    // Termin 4 (3 completed) -> Automatik (RMB 833)
    const t4 = resolveRequiredVehicle({
      student: { licenseClass: 'B197', completedLessonsCount: 3 },
      vehicles: VEHICLES,
      rules,
    });
    expect(t4.transmission).toBe('automatic');
    expect(t4.vehicleCode).toBe('RMB 833');

    // Termin 5 (4 completed) -> Schalter (RMB 828)
    const t5 = resolveRequiredVehicle({
      student: { licenseClass: 'B197', completedLessonsCount: 4 },
      vehicles: VEHICLES,
      rules,
    });
    expect(t5.transmission).toBe('manual');
    expect(t5.vehicleCode).toBe('RMB 828');

    // Termin 15 (14 completed, after 10 manual lessons 5..14) -> back to Automatik (RMB 833)
    const t15 = resolveRequiredVehicle({
      student: { licenseClass: 'B197', completedLessonsCount: 14 },
      vehicles: VEHICLES,
      rules,
    });
    expect(t15.transmission).toBe('automatic');
    expect(t15.vehicleCode).toBe('RMB 833');

    // Unlimited manual phase (b197ManualLessonCount === null) stays manual from lesson 5 onward
    const t20Unlimited = resolveRequiredVehicle({
      student: { licenseClass: 'B197', completedLessonsCount: 19 },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: null },
    });
    expect(t20Unlimited.transmission).toBe('manual');
    expect(t20Unlimited.vehicleCode).toBe('RMB 828');
  });

  it('prioritizes student override and explicit lesson override over automatic B197 rule', () => {
    const studentOverride = resolveRequiredVehicle({
      student: {
        licenseClass: 'B197',
        completedLessonsCount: 1,
        vehicleOverrideId: 'veh-manual',
      },
      vehicles: VEHICLES,
      rules: { b197ManualFromLesson: 5, b197ManualLessonCount: 10 },
    });
    expect(studentOverride.transmission).toBe('manual');
    expect(studentOverride.vehicleCode).toBe('RMB 828');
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
    expect(lessonOverride.transmission).toBe('automatic');
    expect(lessonOverride.vehicleCode).toBe('RMB 833');
    expect(lessonOverride.source).toBe('lesson_override');
  });
});
