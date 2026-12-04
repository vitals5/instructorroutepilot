import { describe, expect, it } from 'vitest';
import {
  buildEfficiencyReportCsv,
  buildEfficiencyReportPrintHtml,
} from '../domain/efficiencyReportExport';
import type { EfficiencyReportResponseDto } from '../types/api';

function makeReportFixture(
  overrides: Partial<EfficiencyReportResponseDto> = {},
): EfficiencyReportResponseDto {
  return {
    schoolId: 'sch-1',
    schoolName: 'Fahrschule <Muster> & Co',
    generatedAt: '2026-05-20T09:30:00.000Z',
    filters: {
      startDate: '2026-05-01',
      endDate: '2026-05-14',
      daysCount: 14,
      instructorId: null,
      vehicleId: null,
      branchId: null,
    },
    roleScope: {
      role: 'school_admin',
      canViewAllInstructors: true,
      canEditRevenueRate: true,
      restrictedToInstructorId: null,
    },
    avgUnitRevenueEur: 60,
    summary: {
      totalProductiveRides: 3,
      completedRides: 2,
      plannedRides: 1,
      hasMixedActualAndPlanned: true,
      productiveMin: 315,
      productiveUnits: 7,
      completedMin: 180,
      completedUnits: 4,
      plannedMin: 135,
      plannedUnits: 3,
      deadheadMin: 30,
      deadheadKm: 21,
      completedDeadheadMin: 15,
      plannedDeadheadMin: 15,
      totalRoadMin: 345,
      efficiencyPercent: 91.3,
      deadheadSharePercent: 8.7,
      fleetUtilizationPercent: 42.5,
      totalBlockedMin: 270,
      workshopBlockedMin: 180,
      chargingBlockedMin: 90,
      categoryBreakdown: {
        regular: { ridesCount: 1, durationMin: 90, units: 2, completedMin: 90, plannedMin: 0 },
        overland: { ridesCount: 1, durationMin: 135, units: 3, completedMin: 0, plannedMin: 135 },
        highway: { ridesCount: 1, durationMin: 90, units: 2, completedMin: 90, plannedMin: 0 },
        night: { ridesCount: 0, durationMin: 0, units: 0, completedMin: 0, plannedMin: 0 },
        specialClass: { ridesCount: 0, durationMin: 0, units: 0, completedMin: 0, plannedMin: 0 },
        practicalExam: { ridesCount: 0, durationMin: 0, units: 0, completedMin: 0, plannedMin: 0 },
      },
      cancellations: {
        totalCancelledCount: 2,
        cancelledByStudentCount: 1,
        cancelledFreeCount: 0,
        cancelledBillableCount: 1,
        noShowCount: 0,
        totalCancelledMin: 135,
        totalCancelledUnits: 3,
        billableCancelledUnits: 1,
        rescuedRidesCount: 1,
        rescuedMin: 135,
        rescuedUnits: 3,
        rescueRatePercent: 50,
      },
      roi: {
        avgUnitRevenueEur: 60,
        estimatedProductiveRevenueEur: 420,
        estimatedCompletedRevenueEur: 240,
        estimatedPlannedRevenueEur: 180,
        estimatedRescuedRevenueEur: 180,
        estimatedDeadheadCostEquivalentEur: 40,
        estimatedSavedDeadheadEur: 40,
      },
    },
    trends: {
      previousStartDate: '2026-04-17',
      previousEndDate: '2026-04-30',
      previousProductiveMin: 180,
      previousProductiveUnits: 4,
      previousDeadheadMin: 60,
      previousDeadheadKm: 35,
      previousEfficiencyPercent: 75,
      previousDeadheadSharePercent: 25,
      previousFleetUtilizationPercent: 30,
      previousCancelledCount: 3,
      previousRescuedRidesCount: 0,
      productiveMinDeltaPct: 75,
      deadheadMinDeltaPct: -18.5,
      efficiencyDeltaPp: 16.3,
      deadheadShareDeltaPp: -16.3,
      fleetUtilizationDeltaPp: 12.5,
      cancelledRidesDelta: -1,
      rescuedRidesDelta: 1,
    },
    timelineGranularity: 'day',
    timeline: [
      {
        bucketKey: '2026-05-04',
        label: '04.05.',
        startDate: '2026-05-04',
        endDate: '2026-05-04',
        productiveMin: 90,
        completedMin: 90,
        plannedMin: 0,
        deadheadMin: 10,
        efficiencyPercent: 90,
        cancelledCount: 0,
        rescuedCount: 0,
      },
    ],
    instructors: [
      {
        instructorId: 'inst-1',
        instructorName: '=CMD|calc!A0',
        isActive: true,
        ridesCount: 2,
        completedRides: 1,
        plannedRides: 1,
        productiveMin: 225,
        productiveUnits: 5,
        completedMin: 90,
        plannedMin: 135,
        deadheadMin: 25,
        deadheadKm: 17.7,
        efficiencyPercent: 90,
        deadheadSharePercent: 10,
        cancelledCount: 1,
        rescuedCount: 1,
        rescuedUnits: 3,
        estimatedRevenueEur: 300,
        estimatedRescuedRevenueEur: 180,
      },
    ],
    vehicles: [
      {
        vehicleId: 'veh-1',
        code: 'M-EV 1',
        label: 'VW ID.3',
        vehicleType: 'car_automatic',
        transmission: 'automatic',
        isElectric: true,
        isActive: true,
        ridesCount: 2,
        productiveMin: 225,
        productiveUnits: 5,
        deadheadMin: 25,
        deadheadKm: 17.7,
        workshopBlockedMin: 0,
        chargingBlockedMin: 90,
        totalBlockedMin: 90,
        availableCapacityMin: 4800,
        utilizationPercent: 4.7,
        effectiveUtilizationPercent: 4.8,
      },
    ],
    capacityForecast8Weeks: {
      horizonDays: 56,
      horizonStart: '2026-05-20',
      horizonEnd: '2026-07-15',
      activeStudentsCount: 12,
      totalOpenOverlandUnits: 14,
      totalOpenHighwayUnits: 10,
      totalOpenNightUnits: 8,
      totalOpenSpecialClassUnits: 0,
      totalOpenSpecialUnits: 32,
      unscheduledSpecialUnits: 24,
      b197StudentsNeedingManualCount: 4,
      totalOpenB197ManualUnits: 20,
      unscheduledB197ManualUnits: 16,
      urgentExamStudentsCount: 3,
      urgentOpenSpecialUnits: 9,
      urgentOpenB197ManualUnits: 6,
    },
    ...overrides,
  };
}

describe('efficiencyReportExport', () => {
  it('builds UTF-8 BOM semicolon CSV with ROI, formula-injection protection, and 8-week forecast', () => {
    const csv = buildEfficiencyReportCsv(makeReportFixture());
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Fahrschulen RoutePilot - Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report');
    expect(csv).toContain(';01.05.2026 bis 14.05.2026;');
    expect(csv).toContain('Geschaetzter produktiver Ertrag (EUR);"420,00"');
    expect(csv).toContain('"Eingespart vs. Vorzeitraum: 40,00 EUR"');
    expect(csv).toContain('"-18,5 %"');
    // Formula injection neutralized on dangerous instructor name
    expect(csv).toContain("'=CMD|calc!A0;");
    expect(csv).toContain('VW ID.3;M-EV 1;');
    expect(csv).toContain('8-Wochen-Kapazitaetsvorschau');
    expect(csv).toContain('Offene Sonderfahrten gesamt / noch ungeplant;32 / 24');
  });

  it('omits ROI rows in CSV when no unit revenue rate is configured', () => {
    const base = makeReportFixture({ avgUnitRevenueEur: null });
    base.summary.roi = null;
    const csv = buildEfficiencyReportCsv(base);
    expect(csv).toContain('Stundensatz pro 45 Min. (EUR);Nicht hinterlegt');
    expect(csv).not.toContain('Geschaetzter produktiver Ertrag (EUR)');
  });

  it('builds A4 portrait print HTML with escaped markup and role-aware instructor section', () => {
    const html = buildEfficiencyReportPrintHtml(makeReportFixture());
    expect(html).toContain('@page { size: A4 portrait; margin: 12mm; }');
    expect(html).toContain('@media print { .no-print { display: none !important; } }');
    expect(html).toContain('Fahrschule &lt;Muster&gt; &amp; Co');
    expect(html).toContain('Fahrlehrer-Auswertung (Gesamtteam)');
    expect(html).toContain('91,3 %');
    expect(html).toContain('420,00 €');
    expect(html).toContain('M-EV 1');
    expect(html).toContain('VW ID.3');
    expect(html).toContain('Sonderfahrten offen / ungeplant: <strong>32 / 24</strong>');

    const instrOnlyHtml = buildEfficiencyReportPrintHtml(
      makeReportFixture({
        roleScope: {
          role: 'instructor',
          canViewAllInstructors: false,
          canEditRevenueRate: false,
          restrictedToInstructorId: 'inst-1',
        },
      }),
    );
    expect(instrOnlyHtml).toContain('Fahrlehrer-Auswertung (Eigene Kennzahlen)');
  });
});
