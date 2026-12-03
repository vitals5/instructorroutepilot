import { describe, expect, it } from 'vitest';
import {
  buildBillingSyncCsv,
  buildStudentTrainingProofHtml,
  getBillingRideShortCode,
} from '../domain/billingSyncExport';
import type { BillingSyncStudentGroupDto } from '../types/api';

function makeGroup(): BillingSyncStudentGroupDto {
  return {
    studentId: 'stu-1',
    studentName: 'Max <Script> & Muster',
    studentShortCode: 'MM-01',
    licenseClass: 'B197',
    defaultBranchId: 'br-1',
    defaultBranchName: 'Hauptfiliale',
    totalRides: 3,
    totalUnits: 5,
    openRidesCount: 2,
    openUnitsCount: 3,
    breakdown: {
      regular: { count: 1, units: 2 },
      overland: { count: 0, units: 0 },
      highway: { count: 1, units: 2 },
      night: { count: 0, units: 0 },
      specialClass: { count: 0, units: 0 },
      practicalExam: { count: 0, units: 0 },
      cancelledBillable: { count: 1, units: 1 },
    },
    rides: [
      {
        id: 'r-1',
        schoolId: 'sch-1',
        instructorId: 'inst-1',
        instructorName: 'Lisa Fahrlehrerin',
        studentId: 'stu-1',
        studentName: 'Max <Script> & Muster',
        studentShortCode: 'MM-01',
        licenseClass: 'B197',
        branchId: 'br-1',
        branchName: 'Hauptfiliale',
        vehicleId: 'v-1',
        vehicleCode: 'SR-EV 1',
        vehicleLabel: 'VW ID.3',
        vehicleType: 'car_automatic',
        secondaryVehicleId: null,
        secondaryVehicleCode: null,
        secondaryVehicleLabel: null,
        secondaryVehicleType: null,
        category: 'regular',
        date: '2026-12-01',
        startTime: '09:00',
        endTime: '10:30',
        durationMin: 90,
        unitsCount: 2,
        lessonTopic: 'Abbiegen; Rechts vor Links',
        internalNotes: null,
        status: 'completed',
        cancellationReason: null,
        billingSyncStatus: 'pending',
        billingSyncedAt: null,
        billingSyncedByUserId: null,
        billingSyncedByName: null,
        aiNote: null,
      },
      {
        id: 'r-2',
        schoolId: 'sch-1',
        instructorId: 'inst-1',
        instructorName: 'Lisa Fahrlehrerin',
        studentId: 'stu-1',
        studentName: 'Max <Script> & Muster',
        studentShortCode: 'MM-01',
        licenseClass: 'B197',
        branchId: 'br-1',
        branchName: 'Hauptfiliale',
        vehicleId: 'v-1',
        vehicleCode: 'SR-EV 1',
        vehicleLabel: 'VW ID.3',
        vehicleType: 'car_automatic',
        secondaryVehicleId: null,
        secondaryVehicleCode: null,
        secondaryVehicleLabel: null,
        secondaryVehicleType: null,
        category: 'highway',
        date: '2026-12-02',
        startTime: '13:00',
        endTime: '14:30',
        durationMin: 90,
        unitsCount: 2,
        lessonTopic: 'Autobahn',
        internalNotes: null,
        status: 'completed',
        cancellationReason: null,
        billingSyncStatus: 'synced',
        billingSyncedAt: '2026-12-03T10:00:00.000Z',
        billingSyncedByUserId: 'dispo-1',
        billingSyncedByName: 'Büro Dispo',
        aiNote: null,
      },
      {
        id: 'r-3',
        schoolId: 'sch-1',
        instructorId: 'inst-1',
        instructorName: 'Lisa Fahrlehrerin',
        studentId: 'stu-1',
        studentName: 'Max <Script> & Muster',
        studentShortCode: 'MM-01',
        licenseClass: 'B197',
        branchId: 'br-1',
        branchName: 'Hauptfiliale',
        vehicleId: 'v-1',
        vehicleCode: 'SR-EV 1',
        vehicleLabel: 'VW ID.3',
        vehicleType: 'car_automatic',
        secondaryVehicleId: null,
        secondaryVehicleCode: null,
        secondaryVehicleLabel: null,
        secondaryVehicleType: null,
        category: 'regular',
        date: '2026-12-03',
        startTime: '11:00',
        endTime: '11:45',
        durationMin: 45,
        unitsCount: 1,
        lessonTopic: null,
        internalNotes: null,
        status: 'cancelled_billable',
        cancellationReason: '1h vor Beginn abgesagt',
        billingSyncStatus: 'pending',
        billingSyncedAt: null,
        billingSyncedByUserId: null,
        billingSyncedByName: null,
        aiNote: null,
      },
    ],
  };
}

describe('Billing sync CSV export & A4 training proof HTML', () => {
  it('maps short codes accurately including Ausfall for cancelled_billable', () => {
    expect(getBillingRideShortCode({ status: 'completed', category: 'regular' })).toBe('Ü');
    expect(getBillingRideShortCode({ status: 'completed', category: 'overland' })).toBe('ÜL');
    expect(getBillingRideShortCode({ status: 'completed', category: 'highway' })).toBe('AB');
    expect(getBillingRideShortCode({ status: 'completed', category: 'night' })).toBe('NF');
    expect(getBillingRideShortCode({ status: 'completed', category: 'special_class' })).toBe('SF');
    expect(getBillingRideShortCode({ status: 'cancelled_billable', category: 'regular' })).toBe(
      'Ausfall',
    );
  });

  it('produces UTF-8-BOM semicolon Excel CSV with proper quoting', () => {
    const csv = buildBillingSyncCsv([makeGroup()]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(';Kategorie-Kuerzel;');
    expect(csv).toContain('"Abbiegen; Rechts vor Links"');
    expect(csv).toContain(';Ausfall;Kostenpflichtige Ausfallstunde;Kostenpflichtig abgesagt;');
    expect(csv).toContain(';AB;Autobahnfahrt;Absolviert;Übertragen;');
  });

  it('generates XSS-safe A4 printable student training proof HTML', () => {
    const html = buildStudentTrainingProofHtml({
      schoolName: 'Fahrschule <Demo>',
      studentGroup: makeGroup(),
      periodLabel: '01.12.2026 – 03.12.2026',
      generatedAt: '03.12.2026',
    });
    expect(html).toContain('@page { size: A4 portrait;');
    expect(html).not.toContain('Max <Script>');
    expect(html).toContain('Max &lt;Script&gt; &amp; Muster');
    expect(html).toContain('Fahrschule &lt;Demo&gt;');
    expect(html).toContain('Unterschrift Fahrschüler / Erziehungsberechtigter');
    expect(html).toContain('Kostenpflichtige Absage: 1h vor Beginn abgesagt');
  });
});
