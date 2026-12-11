import { describe, expect, it } from 'vitest';
import {
  buildEfficiencyReportCsv,
  buildEfficiencyReportPrintHtml,
  buildEfficiencyReportXlsxBytes,
} from '../domain/efficiencyReportExport';
import type { EfficiencyReportResponseDto } from '../types/api';

function makeControllingReportFixture(): EfficiencyReportResponseDto {
  return {
    schoolId: 'sch-m6',
    schoolName: 'Fahrschule Controlling Nord',
    generatedAt: '2026-12-10T12:00:00.000Z',
    filters: {
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      daysCount: 30,
      instructorId: null,
      vehicleId: null,
      branchId: null,
      licenseClass: null,
    },
    roleScope: {
      role: 'school_admin',
      canViewAllInstructors: true,
      canEditRevenueRate: true,
      restrictedToInstructorId: null,
    },
    avgUnitRevenueEur: 65,
    summary: {
      totalProductiveRides: 12,
      completedRides: 10,
      plannedRides: 2,
      hasMixedActualAndPlanned: true,
      productiveMin: 1080,
      productiveUnits: 24,
      completedMin: 900,
      completedUnits: 20,
      plannedMin: 180,
      plannedUnits: 4,
      deadheadMin: 90,
      deadheadKm: 64.5,
      completedDeadheadMin: 75,
      plannedDeadheadMin: 15,
      totalRoadMin: 1170,
      efficiencyPercent: 92.3,
      deadheadSharePercent: 7.7,
      fleetUtilizationPercent: 78.4,
      totalBlockedMin: 120,
      workshopBlockedMin: 120,
      chargingBlockedMin: 0,
      categoryBreakdown: {
        regular: { ridesCount: 8, durationMin: 720, units: 16, completedMin: 630, plannedMin: 90 },
        overland: { ridesCount: 2, durationMin: 180, units: 4, completedMin: 180, plannedMin: 0 },
        highway: { ridesCount: 1, durationMin: 90, units: 2, completedMin: 90, plannedMin: 0 },
        night: { ridesCount: 0, durationMin: 0, units: 0, completedMin: 0, plannedMin: 0 },
        specialClass: { ridesCount: 0, durationMin: 0, units: 0, completedMin: 0, plannedMin: 0 },
        practicalExam: { ridesCount: 1, durationMin: 90, units: 2, completedMin: 0, plannedMin: 90 },
      },
      cancellations: {
        totalCancelledCount: 2,
        cancelledByStudentCount: 1,
        cancelledFreeCount: 0,
        cancelledBillableCount: 1,
        noShowCount: 0,
        totalCancelledMin: 90,
        totalCancelledUnits: 2,
        billableCancelledUnits: 1,
        rescuedRidesCount: 1,
        rescuedMin: 45,
        rescuedUnits: 1,
        rescueRatePercent: 50,
      },
      roi: {
        avgUnitRevenueEur: 65,
        estimatedProductiveRevenueEur: 1560,
        estimatedCompletedRevenueEur: 1300,
        estimatedPlannedRevenueEur: 260,
        estimatedRescuedRevenueEur: 65,
        estimatedDeadheadCostEquivalentEur: 130,
        estimatedSavedDeadheadEur: 45,
      },
    },
    trends: {
      previousStartDate: '2026-10-02',
      previousEndDate: '2026-10-31',
      previousProductiveMin: 990,
      previousProductiveUnits: 22,
      previousDeadheadMin: 120,
      previousDeadheadKm: 82,
      previousEfficiencyPercent: 89.2,
      previousDeadheadSharePercent: 10.8,
      previousFleetUtilizationPercent: 72,
      previousCancelledCount: 2,
      previousRescuedRidesCount: 0,
      productiveMinDeltaPct: 9.1,
      deadheadMinDeltaPct: -25,
      efficiencyDeltaPp: 3.1,
      deadheadShareDeltaPp: -3.1,
      fleetUtilizationDeltaPp: 6.4,
      cancelledRidesDelta: 0,
      rescuedRidesDelta: 1,
    },
    timelineGranularity: 'week',
    timeline: [
      {
        bucketKey: '2026-W45',
        label: 'KW 45',
        startDate: '2026-11-02',
        endDate: '2026-11-08',
        productiveMin: 540,
        completedMin: 540,
        plannedMin: 0,
        deadheadMin: 45,
        efficiencyPercent: 92.3,
        cancelledCount: 1,
        rescuedCount: 1,
      },
    ],
    instructors: [
      {
        instructorId: 'inst-1',
        instructorName: '=EVIL|Formula()',
        isActive: true,
        ridesCount: 12,
        productiveUnits: 24,
        productiveMin: 1080,
        completedRides: 10,
        plannedRides: 2,
        completedMin: 900,
        plannedMin: 180,
        deadheadMin: 90,
        deadheadKm: 64.5,
        efficiencyPercent: 92.3,
        deadheadSharePercent: 7.7,
        cancelledCount: 2,
        rescuedCount: 1,
        rescuedUnits: 1,
        estimatedRevenueEur: 1560,
        estimatedRescuedRevenueEur: 65,
      },
    ],
    vehicles: [
      {
        vehicleId: 'veh-1',
        code: 'HH-AB 100',
        label: 'VW Golf 8',
        vehicleType: 'car_manual',
        transmission: 'manual',
        isElectric: false,
        isActive: true,
        ridesCount: 12,
        productiveMin: 1080,
        productiveUnits: 24,
        deadheadMin: 90,
        deadheadKm: 64.5,
        workshopBlockedMin: 120,
        chargingBlockedMin: 0,
        totalBlockedMin: 120,
        availableCapacityMin: 2400,
        utilizationPercent: 48.8,
        effectiveUtilizationPercent: 51.3,
      },
    ],
    capacityForecast8Weeks: {
      horizonDays: 56,
      horizonStart: '2026-12-10',
      horizonEnd: '2027-02-04',
      activeStudentsCount: 18,
      totalOpenOverlandUnits: 10,
      totalOpenHighwayUnits: 8,
      totalOpenNightUnits: 6,
      totalOpenSpecialClassUnits: 2,
      totalOpenSpecialUnits: 26,
      unscheduledSpecialUnits: 18,
      b197StudentsNeedingManualCount: 3,
      totalOpenB197ManualUnits: 14,
      unscheduledB197ManualUnits: 10,
      urgentExamStudentsCount: 2,
      urgentOpenSpecialUnits: 6,
      urgentOpenB197ManualUnits: 4,
    },
    financialControlling: {
      configuredProfilesCount: 5,
      periodMonths: 0.99,
      totals: {
        revenueEur: 1795,
        lessonRevenueEur: 1545,
        examRevenueEur: 195,
        cancellationFeeRevenueEur: 55,
        variableVehicleCostEur: 205.5,
        trainingKm: 410,
        deadheadKm: 64.5,
        deadheadMin: 90,
        idleGapMin: 30,
        productiveMin: 1080,
        productiveTimeSharePercent: 90,
        deadheadVehicleCostEur: 27.09,
        teachingPersonnelCostEur: 576,
        idleAndDeadheadPersonnelCostEur: 52,
        deadheadTotalCostEur: 66.09,
        contributionMargin1Eur: 961.5,
        margin1Percent: 53.6,
        fixedVehicleCostEur: 643.5,
        fixedPersonnelCostEur: 198,
        totalFixedCostEur: 841.5,
        contributionMargin2Eur: 120,
        margin2Percent: 6.7,
      },
      aiVsManualDeadhead: {
        aiRidesCount: 9,
        manualRidesCount: 3,
        aiAvgDeadheadMin: 5,
        manualAvgDeadheadMin: 15,
        aiAvgDeadheadKm: 3.5,
        manualAvgDeadheadKm: 11,
        aiDeadheadCostEur: 33.05,
        manualDeadheadCostEur: 33.04,
        estimatedDeadheadSavingsEur: 66.02,
      },
      byInstructor: [
        {
          key: 'inst-1',
          label: '=EVIL|Formula()',
          ridesCount: 12,
          productiveMin: 1080,
          productiveUnits: 24,
          deadheadMin: 90,
          deadheadKm: 64.5,
          idleGapMin: 30,
          trainingKm: 410,
          utilizationPercent: null,
          revenueEur: 1795,
          lessonRevenueEur: 1545,
          examRevenueEur: 195,
          cancellationFeeRevenueEur: 55,
          variableVehicleCostEur: 205.5,
          deadheadVehicleCostEur: 27.09,
          teachingPersonnelCostEur: 576,
          idleAndDeadheadPersonnelCostEur: 52,
          deadheadTotalCostEur: 66.09,
          contributionMargin1Eur: 961.5,
          margin1Percent: 53.6,
          fixedCostEur: 841.5,
          contributionMargin2Eur: 120,
          margin2Percent: 6.7,
        },
      ],
      byVehicle: [
        {
          key: 'veh-1',
          label: 'HH-AB 100 · VW Golf 8',
          ridesCount: 12,
          productiveMin: 1080,
          productiveUnits: 24,
          deadheadMin: 90,
          deadheadKm: 64.5,
          idleGapMin: 30,
          trainingKm: 410,
          utilizationPercent: 48.8,
          revenueEur: 1795,
          lessonRevenueEur: 1545,
          examRevenueEur: 195,
          cancellationFeeRevenueEur: 55,
          variableVehicleCostEur: 205.5,
          deadheadVehicleCostEur: 27.09,
          teachingPersonnelCostEur: 576,
          idleAndDeadheadPersonnelCostEur: 52,
          deadheadTotalCostEur: 66.09,
          contributionMargin1Eur: 961.5,
          margin1Percent: 53.6,
          fixedCostEur: 643.5,
          contributionMargin2Eur: 318,
          margin2Percent: 17.7,
        },
      ],
      byBranch: [
        {
          key: 'br-nord',
          label: 'Filiale Nord',
          ridesCount: 12,
          productiveMin: 1080,
          productiveUnits: 24,
          deadheadMin: 90,
          deadheadKm: 64.5,
          idleGapMin: 30,
          trainingKm: 410,
          utilizationPercent: null,
          revenueEur: 1795,
          lessonRevenueEur: 1545,
          examRevenueEur: 195,
          cancellationFeeRevenueEur: 55,
          variableVehicleCostEur: 205.5,
          deadheadVehicleCostEur: 27.09,
          teachingPersonnelCostEur: 576,
          idleAndDeadheadPersonnelCostEur: 52,
          deadheadTotalCostEur: 66.09,
          contributionMargin1Eur: 961.5,
          margin1Percent: 53.6,
          fixedCostEur: 643.5,
          contributionMargin2Eur: 318,
          margin2Percent: 17.7,
        },
      ],
      byLicenseClass: [
        {
          key: 'B',
          label: 'Klasse B',
          ridesCount: 12,
          productiveMin: 1080,
          productiveUnits: 24,
          deadheadMin: 90,
          deadheadKm: 64.5,
          idleGapMin: 30,
          trainingKm: 410,
          utilizationPercent: null,
          revenueEur: 1795,
          lessonRevenueEur: 1545,
          examRevenueEur: 195,
          cancellationFeeRevenueEur: 55,
          variableVehicleCostEur: 205.5,
          deadheadVehicleCostEur: 27.09,
          teachingPersonnelCostEur: 576,
          idleAndDeadheadPersonnelCostEur: 52,
          deadheadTotalCostEur: 66.09,
          contributionMargin1Eur: 961.5,
          margin1Percent: 53.6,
          fixedCostEur: 643.5,
          contributionMargin2Eur: 318,
          margin2Percent: 17.7,
        },
      ],
      weekdaySlotHeatmap: [
        {
          weekday: 1,
          weekdayLabel: 'Mo',
          slotKey: '15-17',
          slotLabel: '15:00–17:00',
          ridesCount: 5,
          productiveMin: 450,
          deadheadMin: 25,
          revenueEur: 700,
          deadheadCostEur: 20,
          contributionMargin1Eur: 430,
          db1PerHourEur: 57.33,
          profitabilityTier: 'high',
        },
      ],
      timelineFinancials: [
        {
          bucketKey: '2026-W45',
          label: 'KW 45',
          revenueEur: 900,
          variableCostEur: 390,
          deadheadCostEur: 32,
          contributionMargin1Eur: 510,
          contributionMargin2Eur: 100,
        },
      ],
    },
  };
}

describe('LH-M06 Controlling CSV, Multi-Sheet XLSX & PII-Free A4 Exports', () => {
  it('appends DB I/DB II, deadhead EUR & km, dimensions & heatmap to CSV with formula guard and zero student PII', () => {
    const csv = buildEfficiencyReportCsv(makeControllingReportFixture());
    expect(csv).toContain('7. Deckungsbeitragsrechnung & Kostenkontrolle');
    expect(csv).toContain('Deckungsbeitrag I (EUR);"961,50"');
    expect(csv).toContain('Deckungsbeitrag II (EUR);"120,00"');
    expect(csv).toContain('Transfer-Leerfahrten (km);"64,5"');
    expect(csv).toContain('Transfer-Leerfahrten Kosten gesamt (EUR);"66,09"');
    expect(csv).toContain('8. DB nach Fahrlehrer');
    expect(csv).toContain('9. DB nach Fahrzeug');
    expect(csv).toContain('10. DB nach Filiale');
    expect(csv).toContain('11. DB nach Fahrklasse');
    expect(csv).toContain('12. Rentabilitaets-Heatmap');
    expect(csv).toContain("'=EVIL|Formula()");
  });

  it('generates valid uncompressed ZIP .xlsx bytes with all 6 controlling sheets and formula protection', () => {
    const bytes = buildEfficiencyReportXlsxBytes(makeControllingReportFixture());
    // Standard ZIP local header signature PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain('xl/workbook.xml');
    expect(decoded).toContain('xl/worksheets/sheet6.xml');
    for (const sheetName of [
      'Uebersicht',
      'Fahrlehrer',
      'Fahrzeuge',
      'Filialen',
      'Fahrklassen',
      'Heatmap',
    ]) {
      expect(decoded).toContain(`name="${sheetName}"`);
    }
    expect(decoded).toContain('961.5');
    expect(decoded).toContain('&apos;=EVIL|Formula()');
  });

  it('builds A4 management controlling HTML containing DB I/II, deadhead EUR & km and zero window.open calls', () => {
    const html = buildEfficiencyReportPrintHtml(makeControllingReportFixture());
    expect(html).toContain('Erweiterte Wirtschaftlichkeit &amp; Deckungsbeitragsrechnung');
    expect(html).toContain('961,50 €');
    expect(html).toContain('120,00 €');
    expect(html).toContain('66,09 €');
    expect(html).toContain('64,5 km');
    expect(html).toContain('Filiale Nord');
    expect(html).toContain('Klasse B');
    expect(html).toContain('=EVIL|Formula()');
    expect(html).not.toContain('window.open(');
  });
});
