import { describe, expect, it } from 'vitest';
import {
  findDuplicateStudentNameMatches,
  formatLessonShareText,
  getStudentPortalState,
} from '../domain/studentPortal';
import type { StudentDto } from '../types/api';

function makeStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: 'stu-1',
    instructorId: 'inst-1',
    email: null,
    hasLogin: false,
    fullName: 'Max Mustermann',
    shortCode: null,
    phone: null,
    homeStreet: 'Hauptstraße 1',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.88,
    homeLng: 12.57,
    defaultBranchId: null,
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
    accountStatus: 'pending_activation',
    activatedAt: null,
    inviteDeliveryStatus: null,
    inviteDeliveryError: null,
    inviteLastSentAt: null,
    activeInviteToken: null,
    activeInviteExpiresAt: null,
    reminderEmailsEnabled: true,
    notes: null,
    isActive: true,
    availabilities: [],
    nextLessonVehicle: {
      transmission: 'automatic',
      vehicleId: 'v-1',
      vehicleCode: 'M-FS 101',
      vehicleLabel: 'Golf Automatik',
      reason: 'Automatikphase',
      source: 'class_rule',
    },
    requiredSpecialUnits: {
      overland: 5,
      highway: 4,
      night: 3,
      specialClass: 0,
    },
    ...overrides,
  };
}

describe('studentPortal helpers', () => {
  it('classifies all 4 student portal states accurately', () => {
    expect(
      getStudentPortalState(
        makeStudent({ email: null, hasLogin: false, activeInviteToken: null }),
      ),
    ).toBe('no_portal');

    expect(
      getStudentPortalState(
        makeStudent({
          email: 'max@example.de',
          hasLogin: false,
          accountStatus: 'pending_activation',
          inviteDeliveryStatus: 'sent',
        }),
      ),
    ).toBe('invited');

    expect(
      getStudentPortalState(
        makeStudent({
          email: null,
          hasLogin: false,
          accountStatus: 'pending_activation',
          activeInviteToken: 'tok-whatsapp-self-register',
          inviteDeliveryStatus: 'not_sent',
        }),
      ),
    ).toBe('invited');

    expect(
      getStudentPortalState(
        makeStudent({
          email: 'max@example.de',
          hasLogin: true,
          accountStatus: 'active',
        }),
      ),
    ).toBe('active');

    expect(
      getStudentPortalState(
        makeStudent({
          isActive: false,
          accountStatus: 'disabled',
          email: 'max@example.de',
          hasLogin: true,
        }),
      ),
    ).toBe('disabled');
  });

  it('finds case-insensitive and whitespace-normalized duplicate student names while excluding self and inactive records', () => {
    const existing = [
      makeStudent({ id: 'stu-1', fullName: '  Anna   Müller ' }),
      makeStudent({ id: 'stu-2', fullName: 'Anna Müller', isActive: false }),
      makeStudent({ id: 'stu-3', fullName: 'Lukas Weber' }),
    ];

    expect(findDuplicateStudentNameMatches(existing, 'anna müller')).toHaveLength(1);
    expect(findDuplicateStudentNameMatches(existing, 'anna müller', 'stu-1')).toHaveLength(0);
    expect(findDuplicateStudentNameMatches(existing, 'A')).toHaveLength(0);
  });

  it('formats a clean German WhatsApp/SMS share text without UTC date drift', () => {
    const txt = formatLessonShareText({
      studentName: 'Max Mustermann',
      date: '2026-12-03',
      startTime: '09:00',
      endTime: '10:30',
      category: 'overland',
      pickupLabel: 'Wohnort',
      pickupAddress: 'Hauptstraße 1, 94315 Straubing',
      dropoffLabel: 'Filiale Nord',
      vehicleCode: 'M-FS 101',
    });

    expect(txt).toContain('Hallo Max, deine Fahrstunde steht fest:');
    expect(txt).toContain('Termin: Do., 03.12.2026, 09:00–10:30 Uhr (Überlandfahrt)');
    expect(txt).toContain('Treffpunkt: Wohnort (Hauptstraße 1, 94315 Straubing)');
    expect(txt).toContain('Ziel: Filiale Nord');
    expect(txt).toContain('Fahrzeug: M-FS 101');
  });
});
