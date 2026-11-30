import { describe, expect, it } from 'vitest';
import { exportLessonsToCsv, exportLessonsToIcs } from '../domain/exporters';
import type { BranchDto, PlannedRideDto, StudentDto } from '../types/api';

describe('CSV and iCal exporters with vehicle & transmission metadata', () => {
  it('exports vehicle codes (RMB 828) and transmission into CSV and ICS', () => {
    const branches: BranchDto[] = [
      {
        id: 'br-1',
        instructorId: 'inst-1',
        name: 'Zentrum',
        street: 'Hauptstraße 1',
        postalCode: '80331',
        city: 'München',
        lat: null,
        lng: null,
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      },
    ];
    const students: StudentDto[] = [
      {
        id: 'stu-1',
        instructorId: 'inst-1',
        email: null,
        hasLogin: false,
        fullName: 'Max Beispiel',
        shortCode: 'MB',
        phone: null,
        homeStreet: 'Nordweg 2',
        homePostalCode: '80801',
        homeCity: 'München',
        homeLat: null,
        homeLng: null,
        defaultBranchId: 'br-1',
        licenseClass: 'B197',
        completedLessonsCount: 5,
        vehicleOverrideId: null,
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
          vehicleCode: 'RMB 828',
          vehicleLabel: 'RMB 828 (Schalter)',
          reason: 'B197',
          source: 'class_rule',
        },
      },
    ];
    const lessons: PlannedRideDto[] = [
      {
        id: 'les-1',
        instructorId: 'inst-1',
        studentId: 'stu-1',
        branchId: 'br-1',
        vehicleId: 'veh-1',
        transmission: 'manual',
        vehicleCode: 'RMB 828',
        vehicleLabel: 'RMB 828 (Schalter)',
        date: '2026-12-07',
        startTime: '09:00',
        endTime: '09:45',
        durationMin: 45,
        pickupType: 'home',
        pickupLabel: 'Wohnort Max Beispiel',
        pickupAddress: 'Nordweg 2, 80801 München',
        pickupLat: null,
        pickupLng: null,
        dropoffType: 'branch',
        dropoffLabel: 'Zentrum',
        dropoffAddress: 'Hauptstraße 1, 80331 München',
        dropoffLat: null,
        dropoffLng: null,
        estimatedDeadheadMin: 5,
        estimatedDeadheadKm: 2.1,
        status: 'confirmed',
        aiNote: 'Kettenfahrt',
        source: 'ai',
      },
    ];

    const csv = exportLessonsToCsv(lessons, students, branches);
    expect(csv).toContain('Fahrzeug;Getriebe');
    expect(csv).toContain('RMB 828;Schalter');
    expect(csv).toContain('B197');

    const ics = exportLessonsToIcs(lessons, students);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('RMB 828');
    expect(ics).toContain('Schalter');
  });
});
