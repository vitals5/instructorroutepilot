import { describe, expect, it } from 'vitest';
import {
  exportLessonsToCsv,
  exportLessonsToIcs,
  exportStudentLessonsToCsv,
  exportStudentLessonsToIcs,
  filterLessonsForExport,
  resolveDateRangePreset,
} from '../domain/exporters';
import type {
  BranchDto,
  PlannedRideDto,
  StudentDto,
  StudentPortalLesson,
} from '../types/api';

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
        completedRegularUnits: 5,
        completedOverlandUnits: 1,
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
          vehicleCode: 'RMB 828',
          vehicleLabel: 'RMB 828 (Schalter)',
          reason: 'B197',
          source: 'class_rule',
        },
        requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
      },
    ];
    const lessons: PlannedRideDto[] = [
      {
        id: 'les-1',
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
        category: 'overland',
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
      {
        id: 'les-noshow',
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
        date: '2026-12-08',
        startTime: '11:00',
        endTime: '11:45',
        durationMin: 45,
        pickupType: 'home',
        pickupLabel: 'Wohnort Max Beispiel',
        pickupAddress: 'Nordweg 2, 80801 München',
        pickupLat: null,
        pickupLng: null,
        dropoffType: 'home',
        dropoffLabel: 'Wohnort Max Beispiel',
        dropoffAddress: 'Nordweg 2, 80801 München',
        dropoffLat: null,
        dropoffLng: null,
        estimatedDeadheadMin: 0,
        estimatedDeadheadKm: 0,
        status: 'no_show',
        aiNote: null,
        source: 'manual',
      },
    ];

    const csv = exportLessonsToCsv(lessons, students, branches);
    expect(csv).toContain('Fahrzeug;Getriebe;Zweitfahrzeug;Kategorie');
    expect(csv).toContain('RMB 828;Schalter;;Überlandfahrt');
    expect(csv).toContain('Nicht erschienen');
    expect(csv).toContain('B197');

    const ics = exportLessonsToIcs(lessons, students);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VTIMEZONE');
    expect(ics).toContain('TZID:Europe/Berlin');
    expect(ics).toContain('DTSTART;TZID=Europe/Berlin:20261207T090000');
    expect(ics).toContain('RMB 828');
    expect(ics).toContain('Schalter');
    expect(ics).toContain('Überlandfahrt');
    expect(ics).not.toContain('les-noshow');
  });

  it('supports date presets, vehicle/branch/cancelled filters, BOM CSV units and student exports', () => {
    // 2026-07-15 is Wednesday -> Monday 2026-07-13 to Sunday 2026-07-19
    expect(resolveDateRangePreset('today', '2026-07-15')).toEqual({
      startDate: '2026-07-15',
      endDate: '2026-07-15',
    });
    expect(resolveDateRangePreset('this_week', '2026-07-15')).toEqual({
      startDate: '2026-07-13',
      endDate: '2026-07-19',
    });
    expect(resolveDateRangePreset('next_week', '2026-07-15')).toEqual({
      startDate: '2026-07-20',
      endDate: '2026-07-26',
    });
    expect(resolveDateRangePreset('this_month', '2026-07-15')).toEqual({
      startDate: '2026-07-01',
      endDate: '2026-07-31',
    });

    const baseRide: PlannedRideDto = {
      id: 'r-1',
      instructorId: 'inst-1',
      studentId: 'stu-1',
      branchId: 'br-1',
      vehicleId: 'veh-1',
      secondaryVehicleId: null,
      transmission: 'manual',
      vehicleCode: 'RMB 828',
      vehicleLabel: 'Golf',
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      category: 'overland',
      date: '2026-07-14',
      startTime: '14:00',
      endTime: '15:30',
      durationMin: 90,
      pickupType: 'home',
      pickupLabel: 'Zuhause',
      pickupAddress: 'Straubing',
      pickupLat: null,
      pickupLng: null,
      dropoffType: 'home',
      dropoffLabel: 'Zuhause',
      dropoffAddress: 'Straubing',
      dropoffLat: null,
      dropoffLng: null,
      estimatedDeadheadMin: 0,
      estimatedDeadheadKm: 0,
      status: 'confirmed',
      lessonTopic: 'Überland – Kurventechnik & Geschwindigkeit',
      internalNotes: 'Nur für Fahrlehrer: Prüfungsreife bald erreicht',
      aiNote: null,
      source: 'manual',
    };

    const sampleRides: PlannedRideDto[] = [
      baseRide,
      {
        ...baseRide,
        id: 'r-2',
        vehicleId: 'veh-2',
        branchId: 'br-2',
        date: '2026-07-16',
        status: 'cancelled_by_student',
        cancellationReason: 'Fieber',
      },
      {
        ...baseRide,
        id: 'r-3',
        date: '2026-08-05',
      },
    ];

    expect(
      filterLessonsForExport(sampleRides, {
        startDate: '2026-07-13',
        endDate: '2026-07-19',
        includeCancelled: false,
      }).map((r) => r.id),
    ).toEqual(['r-1']);

    expect(
      filterLessonsForExport(sampleRides, {
        startDate: '2026-07-13',
        endDate: '2026-07-19',
        includeCancelled: true,
        vehicleId: 'veh-2',
        branchId: 'br-2',
      }).map((r) => r.id),
    ).toEqual(['r-2']);

    const csv = exportLessonsToCsv(sampleRides, [], [], {
      startDate: '2026-07-13',
      endDate: '2026-07-19',
      includeCancelled: true,
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(';Kategorie;Thema;Abholung;');
    expect(csv).toContain('Überland – Kurventechnik & Geschwindigkeit');
    expect(csv).toContain('Nur für Fahrlehrer: Prüfungsreife bald erreicht');
    expect(csv).toContain(';90;2;');
    expect(csv).toContain('Vom Schüler abgesagt');
    expect(csv).toContain('Fieber');
    expect(csv).not.toContain('05.08.2026');

    const ics = exportLessonsToIcs(sampleRides, [], [], {
      startDate: '2026-07-13',
      endDate: '2026-07-19',
      includeCancelled: false,
    });
    expect(ics).toContain('Überland – Kurventechnik & Geschwindigkeit');
    expect(ics).toContain('Nur für Fahrlehrer: Prüfungsreife bald erreicht');

    const studentLessons: StudentPortalLesson[] = [
      {
        id: 'sl-1',
        date: '2026-07-15',
        startTime: '10:00',
        endTime: '11:30',
        durationMin: 90,
        category: 'overland',
        lessonTopic: 'Überland – Überholen & Landstraße',
        transmission: 'manual',
        vehicleCode: 'RMB 828',
        vehicleLabel: 'Golf',
        secondaryVehicleCode: null,
        branchName: 'Straubing',
        pickupLabel: 'Zuhause',
        pickupAddress: 'Straubing',
        dropoffLabel: 'Zuhause',
        dropoffAddress: 'Straubing',
        status: 'confirmed',
      },
      {
        id: 'sl-2',
        date: '2026-07-16',
        startTime: '12:00',
        endTime: '12:45',
        durationMin: 45,
        category: 'regular',
        transmission: 'manual',
        vehicleCode: 'RMB 828',
        vehicleLabel: 'Golf',
        secondaryVehicleCode: null,
        branchName: 'Straubing',
        pickupLabel: 'Zuhause',
        pickupAddress: 'Straubing',
        dropoffLabel: 'Zuhause',
        dropoffAddress: 'Straubing',
        status: 'cancelled_by_student',
        cancellationReason: 'Krank',
      },
    ];

    const stuIcs = exportStudentLessonsToIcs(studentLessons, 'Lena Schülerin', {
      includeCancelled: false,
    });
    expect(stuIcs).toContain('TZID:Europe/Berlin');
    expect(stuIcs).toContain('sl-1@instructorroutepilot.local');
    expect(stuIcs).toContain('Thema: Überland – Überholen & Landstraße');
    expect(stuIcs).not.toContain('sl-2@instructorroutepilot.local');

    const stuCsv = exportStudentLessonsToCsv(studentLessons, 'Lena Schülerin', {
      includeCancelled: true,
    });
    expect(stuCsv.startsWith('\uFEFF')).toBe(true);
    expect(stuCsv).toContain(';Kategorie;Thema;Fahrzeug;');
    expect(stuCsv).toContain('Überland – Überholen & Landstraße');
    expect(stuCsv).toContain('Vom Schüler abgesagt');
    expect(stuCsv).toContain('Krank');
  });
});
