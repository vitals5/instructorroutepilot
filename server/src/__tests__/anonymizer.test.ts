import { describe, expect, it } from 'vitest';
import {
  deanonymizeText,
  findLeakedStudentPii,
  resolveRealStudentId,
  resolveRealVehicleFromAnon,
  sanitizeLegacyCustomLabel,
  sanitizeLegacyCustomNote,
} from '../services/anonymizer.js';
import { buildSchedulingPrompts } from '../services/promptBuilder.js';
import type { BranchDto, StudentDto, VehicleDto, WorkRulesDto } from '../types.js';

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
    transmission: 'manual',
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
  },
  {
    id: 'veh-2',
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
    vehicleOverrideId: null,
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
  },
];

describe('DSGVO anonymizer with vehicles & student availabilities', () => {
  it('strips all student PII, branch details, pickup overrides, and license plates from AI prompts', () => {
    const built = buildSchedulingPrompts({
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-11',
      branches: BRANCHES,
      vehicles: VEHICLES,
      students: STUDENTS,
      workRules: WORK_RULES,
      blockedPeriods: [],
      lockedLessons: [],
      customInstruction:
        'Bitte Emma Brandt (Harrasplatz 12) in Filiale Sendling auf RMB 828 priorisieren.',
    });

    const combined = `${built.systemPrompt}\n${built.userPrompt}`;
    const leaks = findLeakedStudentPii(combined, STUDENTS, BRANCHES, VEHICLES);
    expect(leaks).toEqual([]);
    expect(combined).toContain('S1');
    expect(combined).toContain('F1');
    expect(combined).toContain('V1');
    expect(combined).toContain('Getriebe: manual');

    expect(resolveRealStudentId('S1', built.session)).toBe('stu-1');
    expect(resolveRealVehicleFromAnon('V1', built.session)?.realCode).toBe('RMB 828');
    expect(
      deanonymizeText('Fahrt für S1 mit Fahrzeug V1 ab Filiale F1', built.session),
    ).toBe('Fahrt für Emma Brandt mit RMB 828 ab Filiale Sendling');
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
});
