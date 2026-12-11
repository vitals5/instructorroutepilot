import type {
  EfficiencyReportCategoryMetricDto,
  EfficiencyReportResponseDto,
  FinancialControllingDimensionRowDto,
} from '../types/api';
import { formatDateDe } from './dateUtils';
import { printHtmlDocument } from './printHtmlDocument';
import { RIDE_CATEGORY_LABELS, VEHICLE_TYPE_LABELS } from './trainingRules';
import { buildXlsxWorkbookBytes, type XlsxSheetDefinition } from './xlsxWriter';

function formatHoursFromMin(min: number): string {
  return `${(min / 60).toFixed(1).replace('.', ',')} Std.`;
}

function formatNum(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(digits).replace('.', ',');
}

function formatEur(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val.toFixed(2).replace('.', ',')} €`;
}

function neutralizeFormulaInjection(raw: string): string {
  if (/^[=+@\t\r]/.test(raw)) {
    return `'${raw}`;
  }
  // Neutralize leading '-' when followed by non-numeric formula syntax (e.g. -CMD(), -A1), keep negative numbers like -18.5 or "-18,5 %"
  if (/^-(?![0-9]+([.,][0-9]+)?(\s*(%|Pp\.|EUR|€|Min\.|Std\.|km))?$)/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const clean = neutralizeFormulaInjection(String(value ?? '').replace(/\r?\n/g, ' ').trim());
  if (
    clean.includes(';') ||
    clean.includes('"') ||
    clean.includes(',') ||
    clean.includes('\n')
  ) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pushCsvRow(lines: string[], cols: Array<string | number | null | undefined>): void {
  lines.push(cols.map(escapeCsvCell).join(';'));
}

/**
 * Generates a UTF-8 BOM CSV export of the Efficiency, Deadhead & Fleet Utilization Report.
 */
export function buildEfficiencyReportCsv(report: EfficiencyReportResponseDto): string {
  const lines: string[] = [];
  const { summary, trends, capacityForecast8Weeks: fc } = report;

  pushCsvRow(lines, ['Fahrschulen RoutePilot - Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report']);
  pushCsvRow(lines, ['Fahrschule', report.schoolName]);
  pushCsvRow(lines, [
    'Zeitraum',
    `${formatDateDe(report.filters.startDate)} bis ${formatDateDe(report.filters.endDate)}`,
    'Tage',
    report.filters.daysCount,
  ]);
  pushCsvRow(lines, [
    'Vergleichszeitraum',
    `${formatDateDe(trends.previousStartDate)} bis ${formatDateDe(trends.previousEndDate)}`,
  ]);
  pushCsvRow(lines, [
    'Stundensatz pro 45 Min. (EUR)',
    report.avgUnitRevenueEur !== null ? formatNum(report.avgUnitRevenueEur, 2) : 'Nicht hinterlegt',
  ]);
  lines.push('');

  pushCsvRow(lines, ['1. Kennzahlen-Uebersicht', 'Aktuell', 'Vorzeitraum', 'Trend / Veraenderung']);
  pushCsvRow(lines, [
    'Produktive Ausbildung (Min)',
    summary.productiveMin,
    trends.previousProductiveMin,
    trends.productiveMinDeltaPct !== null ? `${formatNum(trends.productiveMinDeltaPct, 1)} %` : '—',
  ]);
  pushCsvRow(lines, [
    'Produktive Einheiten (a 45 Min.)',
    formatNum(summary.productiveUnits, 2),
    formatNum(trends.previousProductiveUnits, 2),
    '—',
  ]);
  pushCsvRow(lines, [
    'Davon Absolviert (Ist, Min / Einh.)',
    `${summary.completedMin} Min. (${formatNum(summary.completedUnits, 2)} Einh.)`,
    '—',
    '—',
  ]);
  pushCsvRow(lines, [
    'Davon Geplant (Soll, Min / Einh.)',
    `${summary.plannedMin} Min. (${formatNum(summary.plannedUnits, 2)} Einh.)`,
    '—',
    '—',
  ]);
  pushCsvRow(lines, [
    'Geschaetzte Leerfahrtzeit (Min)',
    summary.deadheadMin,
    trends.previousDeadheadMin,
    trends.deadheadMinDeltaPct !== null ? `${formatNum(trends.deadheadMinDeltaPct, 1)} %` : '—',
  ]);
  pushCsvRow(lines, [
    'Geschaetzte Leerfahrten (km)',
    formatNum(summary.deadheadKm, 1),
    formatNum(trends.previousDeadheadKm, 1),
    '—',
  ]);
  pushCsvRow(lines, [
    'Effizienz-Quote (%)',
    formatNum(summary.efficiencyPercent, 1),
    formatNum(trends.previousEfficiencyPercent, 1),
    trends.efficiencyDeltaPp !== null ? `${formatNum(trends.efficiencyDeltaPp, 1)} Pp.` : '—',
  ]);
  pushCsvRow(lines, [
    'Leerfahrten-Anteil (%)',
    formatNum(summary.deadheadSharePercent, 1),
    formatNum(trends.previousDeadheadSharePercent, 1),
    trends.deadheadShareDeltaPp !== null ? `${formatNum(trends.deadheadShareDeltaPp, 1)} Pp.` : '—',
  ]);
  pushCsvRow(lines, [
    'Fuhrpark-Auslastung (%)',
    formatNum(summary.fleetUtilizationPercent, 1),
    formatNum(trends.previousFleetUtilizationPercent, 1),
    trends.fleetUtilizationDeltaPp !== null ? `${formatNum(trends.fleetUtilizationDeltaPp, 1)} Pp.` : '—',
  ]);
  pushCsvRow(lines, [
    'Absagen gesamt',
    summary.cancellations.totalCancelledCount,
    trends.previousCancelledCount,
    trends.cancelledRidesDelta,
  ]);
  pushCsvRow(lines, [
    'Gerettete Fahrten (Nachruecker-Radar)',
    `${summary.cancellations.rescuedRidesCount} (${formatNum(summary.cancellations.rescuedUnits, 2)} Einh.)`,
    trends.previousRescuedRidesCount,
    trends.rescuedRidesDelta,
  ]);
  if (summary.roi) {
    pushCsvRow(lines, [
      'Geschaetzter produktiver Ertrag (EUR)',
      formatNum(summary.roi.estimatedProductiveRevenueEur, 2),
      '—',
      '—',
    ]);
    pushCsvRow(lines, [
      'Geretteter Umsatz durch Nachruecker-Radar (EUR)',
      formatNum(summary.roi.estimatedRescuedRevenueEur, 2),
      '—',
      '—',
    ]);
    pushCsvRow(lines, [
      'Gegenwert Leerfahrtzeit (EUR)',
      formatNum(summary.roi.estimatedDeadheadCostEquivalentEur, 2),
      '—',
      `Eingespart vs. Vorzeitraum: ${formatNum(summary.roi.estimatedSavedDeadheadEur, 2)} EUR`,
    ]);
  }
  lines.push('');

  pushCsvRow(lines, ['2. Kategorien-Aufschluesselung', 'Fahrten', 'Minuten', 'Einheiten', 'Ist (Min)', 'Soll (Min)']);
  const catRows: Array<[string, EfficiencyReportCategoryMetricDto]> = [
    [RIDE_CATEGORY_LABELS.regular, summary.categoryBreakdown.regular],
    [RIDE_CATEGORY_LABELS.overland, summary.categoryBreakdown.overland],
    [RIDE_CATEGORY_LABELS.highway, summary.categoryBreakdown.highway],
    [RIDE_CATEGORY_LABELS.night, summary.categoryBreakdown.night],
    [RIDE_CATEGORY_LABELS.special_class, summary.categoryBreakdown.specialClass],
    [RIDE_CATEGORY_LABELS.practical_exam, summary.categoryBreakdown.practicalExam],
  ];
  for (const [label, metric] of catRows) {
    pushCsvRow(lines, [
      label,
      metric.ridesCount,
      metric.durationMin,
      formatNum(metric.units, 2),
      metric.completedMin,
      metric.plannedMin,
    ]);
  }
  lines.push('');

  pushCsvRow(lines, [
    '3. Fahrlehrer-Auswertung',
    'Fahrten',
    'Einheiten',
    'Ist (Min)',
    'Soll (Min)',
    'Leerfahrt (Min)',
    'Leerfahrt (km)',
    'Effizienz (%)',
    'Absagen',
    'Gerettet (Fahrten / Einh.)',
    ...(report.avgUnitRevenueEur !== null ? ['Ertrag geschaetzt (EUR)', 'Gerettet (EUR)'] : []),
  ]);
  for (const inst of report.instructors) {
    pushCsvRow(lines, [
      inst.instructorName,
      inst.ridesCount,
      formatNum(inst.productiveUnits, 2),
      inst.completedMin,
      inst.plannedMin,
      inst.deadheadMin,
      formatNum(inst.deadheadKm, 1),
      formatNum(inst.efficiencyPercent, 1),
      inst.cancelledCount,
      `${inst.rescuedCount} (${formatNum(inst.rescuedUnits, 2)} Einh.)`,
      ...(report.avgUnitRevenueEur !== null
        ? [formatNum(inst.estimatedRevenueEur, 2), formatNum(inst.estimatedRescuedRevenueEur, 2)]
        : []),
    ]);
  }
  lines.push('');

  pushCsvRow(lines, [
    '4. Fuhrpark- & Fahrzeugauslastung',
    'Kennzeichen',
    'Typ',
    'Fahrten',
    'Einsatzzeit (Min)',
    'Leerfahrt (Min)',
    'Werkstatt/HU-Blocker (Min)',
    'E-Auto-Ladepausen (Min)',
    'Verfuegbare Kapazitaet (Min)',
    'Auslastung (%)',
    'Effektive Netto-Auslastung (%)',
  ]);
  for (const v of report.vehicles) {
    pushCsvRow(lines, [
      v.label,
      v.code,
      VEHICLE_TYPE_LABELS[v.vehicleType] ?? v.vehicleType,
      v.ridesCount,
      v.productiveMin,
      v.deadheadMin,
      v.workshopBlockedMin,
      v.chargingBlockedMin,
      v.availableCapacityMin,
      formatNum(v.utilizationPercent, 1),
      formatNum(v.effectiveUtilizationPercent, 1),
    ]);
  }
  lines.push('');

  pushCsvRow(lines, [
    `5. Zeitverlauf (${report.timelineGranularity === 'day' ? 'Tageswerte' : 'Kalenderwochen'})`,
    'Von',
    'Bis',
    'Produktiv (Min)',
    'Ist (Min)',
    'Soll (Min)',
    'Leerfahrt (Min)',
    'Effizienz (%)',
    'Absagen',
    'Gerettet',
  ]);
  for (const b of report.timeline) {
    pushCsvRow(lines, [
      b.label,
      formatDateDe(b.startDate),
      formatDateDe(b.endDate),
      b.productiveMin,
      b.completedMin,
      b.plannedMin,
      b.deadheadMin,
      formatNum(b.efficiencyPercent, 1),
      b.cancelledCount,
      b.rescuedCount,
    ]);
  }
  lines.push('');

  pushCsvRow(lines, ['6. 8-Wochen-Kapazitaetsvorschau (Sonderfahrten & B197)', 'Wert']);
  pushCsvRow(lines, ['Vorschau-Horizont', `${formatDateDe(fc.horizonStart)} bis ${formatDateDe(fc.horizonEnd)}`]);
  pushCsvRow(lines, ['Aktive Schueler (Auswahl)', fc.activeStudentsCount]);
  pushCsvRow(lines, ['Offene Ueberland-Einheiten', fc.totalOpenOverlandUnits]);
  pushCsvRow(lines, ['Offene Autobahn-Einheiten', fc.totalOpenHighwayUnits]);
  pushCsvRow(lines, ['Offene Nacht-Einheiten', fc.totalOpenNightUnits]);
  pushCsvRow(lines, ['Offene Klassen-Sonderfahrten (BE/Zweirad)', fc.totalOpenSpecialClassUnits]);
  pushCsvRow(lines, ['Offene Sonderfahrten gesamt / noch ungeplant', `${fc.totalOpenSpecialUnits} / ${fc.unscheduledSpecialUnits}`]);
  pushCsvRow(lines, ['B197-Schueler mit offenen Schaltstunden', fc.b197StudentsNeedingManualCount]);
  pushCsvRow(lines, ['Offene B197-Schaltstunden / noch ungeplant', `${fc.totalOpenB197ManualUnits} / ${fc.unscheduledB197ManualUnits}`]);
  pushCsvRow(lines, ['Dringende Prueflinge in 8 Wochen (offene SF / B197)', `${fc.urgentExamStudentsCount} (${fc.urgentOpenSpecialUnits} SF / ${fc.urgentOpenB197ManualUnits} B197)`]);

  const fin = report.financialControlling;
  if (fin) {
    const appendDimensionCsv = (
      sectionTitle: string,
      dimHeader: string,
      rows: FinancialControllingDimensionRowDto[],
    ) => {
      lines.push('');
      pushCsvRow(lines, [
        sectionTitle,
        dimHeader,
        'Fahrten',
        'Einheiten',
        'Auslastung (%)',
        'Leerfahrt (km)',
        'Leerfahrt-Kosten (EUR)',
        'Gesamterloes (EUR)',
        'Var. Fahrzeugkosten (EUR)',
        'Personalkosten (EUR)',
        'Deckungsbeitrag I (EUR)',
        'DB I Marge (%)',
        'Fixkosten (EUR)',
        'Deckungsbeitrag II (EUR)',
        'DB II Marge (%)',
      ]);
      for (const r of rows) {
        pushCsvRow(lines, [
          r.key,
          r.label,
          r.ridesCount,
          formatNum(r.productiveUnits, 2),
          formatNum(r.utilizationPercent, 1),
          formatNum(r.deadheadKm, 1),
          formatNum(r.deadheadTotalCostEur, 2),
          formatNum(r.revenueEur, 2),
          formatNum(r.variableVehicleCostEur, 2),
          formatNum(r.teachingPersonnelCostEur + r.idleAndDeadheadPersonnelCostEur, 2),
          formatNum(r.contributionMargin1Eur, 2),
          formatNum(r.margin1Percent, 1),
          formatNum(r.fixedCostEur, 2),
          formatNum(r.contributionMargin2Eur, 2),
          formatNum(r.margin2Percent, 1),
        ]);
      }
    };

    lines.push('');
    pushCsvRow(lines, ['7. Deckungsbeitragsrechnung & Kostenkontrolle (DB I & DB II · aggregiert ohne Schueler-PII)', 'Betrag / Wert']);
    pushCsvRow(lines, ['Gesamterloes (EUR)', formatNum(fin.totals.revenueEur, 2)]);
    pushCsvRow(lines, ['Unterrichtserloes (EUR)', formatNum(fin.totals.lessonRevenueEur, 2)]);
    pushCsvRow(lines, ['Pruefungserloes (EUR)', formatNum(fin.totals.examRevenueEur, 2)]);
    pushCsvRow(lines, ['Ausfallgebuehren (EUR)', formatNum(fin.totals.cancellationFeeRevenueEur, 2)]);
    pushCsvRow(lines, ['Ausbildungskilometer gesamt (km)', formatNum(fin.totals.trainingKm, 1)]);
    pushCsvRow(lines, ['Transfer-Leerfahrten (km)', formatNum(fin.totals.deadheadKm, 1)]);
    pushCsvRow(lines, ['Transfer-Leerfahrten Kosten gesamt (EUR)', formatNum(fin.totals.deadheadTotalCostEur, 2)]);
    pushCsvRow(lines, ['Variable Fahrzeugkosten gesamt (EUR)', formatNum(fin.totals.variableVehicleCostEur, 2)]);
    pushCsvRow(lines, ['Personalkosten Unterricht (EUR)', formatNum(fin.totals.teachingPersonnelCostEur, 2)]);
    pushCsvRow(lines, ['Personalkosten Leerfahrt & Wartezeit (EUR)', formatNum(fin.totals.idleAndDeadheadPersonnelCostEur, 2)]);
    pushCsvRow(lines, ['Deckungsbeitrag I (EUR)', formatNum(fin.totals.contributionMargin1Eur, 2)]);
    pushCsvRow(lines, ['Deckungsbeitrag I Marge (%)', formatNum(fin.totals.margin1Percent, 1)]);
    pushCsvRow(lines, ['Fixkosten Anteilig Fahrzeuge & Personal (EUR)', formatNum(fin.totals.totalFixedCostEur, 2)]);
    pushCsvRow(lines, ['Deckungsbeitrag II (EUR)', formatNum(fin.totals.contributionMargin2Eur, 2)]);
    pushCsvRow(lines, ['Deckungsbeitrag II Marge (%)', formatNum(fin.totals.margin2Percent, 1)]);
    pushCsvRow(lines, [
      'KI vs. Manuell Leerfahrten-Ersparnis (EUR)',
      formatNum(fin.aiVsManualDeadhead.estimatedDeadheadSavingsEur, 2),
    ]);

    appendDimensionCsv('8. DB nach Fahrlehrer', 'Fahrlehrer', fin.byInstructor);
    appendDimensionCsv('9. DB nach Fahrzeug', 'Fahrzeug', fin.byVehicle);
    appendDimensionCsv('10. DB nach Filiale', 'Filiale', fin.byBranch);
    appendDimensionCsv('11. DB nach Fahrklasse', 'Fahrklasse', fin.byLicenseClass);

    lines.push('');
    pushCsvRow(lines, [
      '12. Rentabilitaets-Heatmap (Wochentag x Zeitfenster)',
      'Zeitfenster',
      'Fahrten',
      'Produktiv (Min)',
      'Leerfahrt (Min)',
      'Erloes (EUR)',
      'Leerfahrt-Kosten (EUR)',
      'DB I (EUR)',
      'DB I / Std. (EUR)',
      'Stufe',
    ]);
    for (const cell of fin.weekdaySlotHeatmap) {
      if (cell.ridesCount === 0) continue;
      pushCsvRow(lines, [
        cell.weekdayLabel,
        cell.slotLabel,
        cell.ridesCount,
        cell.productiveMin,
        cell.deadheadMin,
        formatNum(cell.revenueEur, 2),
        formatNum(cell.deadheadCostEur, 2),
        formatNum(cell.contributionMargin1Eur, 2),
        formatNum(cell.db1PerHourEur, 2),
        cell.profitabilityTier,
      ]);
    }
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadEfficiencyReportCsv(
  report: EfficiencyReportResponseDto,
  filename = `wirtschaftlichkeits-report-${report.filters.startDate}_bis_${report.filters.endDate}.csv`,
): void {
  const csv = buildEfficiencyReportCsv(report);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildEfficiencyReportXlsxBytes(report: EfficiencyReportResponseDto): Uint8Array {
  const { summary, trends, financialControlling: fin } = report;
  const overviewRows: Array<Array<string | number | null>> = [
    ['Fahrschulen RoutePilot - Wirtschaftlichkeits- & Controlling-Report (ohne Schueler-PII)'],
    ['Fahrschule', report.schoolName],
    ['Zeitraum', `${formatDateDe(report.filters.startDate)} bis ${formatDateDe(report.filters.endDate)}`, 'Tage', report.filters.daysCount],
    [],
    ['Kennzahl', 'Aktuell', 'Vorzeitraum / Hinweis'],
    ['Produktive Ausbildung (Min)', summary.productiveMin, trends.previousProductiveMin],
    ['Produktive Einheiten (45 Min)', summary.productiveUnits, trends.previousProductiveUnits],
    ['Leerfahrtzeit (Min)', summary.deadheadMin, trends.previousDeadheadMin],
    ['Leerfahrten (km)', summary.deadheadKm, trends.previousDeadheadKm],
    ['Effizienz-Quote (%)', summary.efficiencyPercent, trends.previousEfficiencyPercent],
    ['Fuhrpark-Auslastung (%)', summary.fleetUtilizationPercent, trends.previousFleetUtilizationPercent],
  ];

  if (fin) {
    overviewRows.push(
      [],
      ['Deckungsbeitragsrechnung (EUR)', 'Wert', 'Marge / Detail'],
      ['Gesamterloes (EUR)', fin.totals.revenueEur, `Unterricht ${fin.totals.lessonRevenueEur.toFixed(2)} | Pruefung ${fin.totals.examRevenueEur.toFixed(2)} | Ausfall ${fin.totals.cancellationFeeRevenueEur.toFixed(2)}`],
      ['Variable Fahrzeugkosten (EUR)', fin.totals.variableVehicleCostEur, `Training ${fin.totals.trainingKm} km + Leer ${fin.totals.deadheadKm} km`],
      ['Transfer-Leerfahrten Gesamtkosten (EUR)', fin.totals.deadheadTotalCostEur, `Fahrzeug ${fin.totals.deadheadVehicleCostEur.toFixed(2)} EUR | Personalanteil Leer/Warte ${fin.totals.idleAndDeadheadPersonnelCostEur.toFixed(2)} EUR`],
      ['Personalkosten Unterricht (EUR)', fin.totals.teachingPersonnelCostEur, null],
      ['Deckungsbeitrag I (EUR)', fin.totals.contributionMargin1Eur, fin.totals.margin1Percent !== null ? `${fin.totals.margin1Percent}%` : null],
      ['Fixkosten anteilig (EUR)', fin.totals.totalFixedCostEur, `Fahrzeuge ${fin.totals.fixedVehicleCostEur.toFixed(2)} | Personal ${fin.totals.fixedPersonnelCostEur.toFixed(2)}`],
      ['Deckungsbeitrag II (EUR)', fin.totals.contributionMargin2Eur, fin.totals.margin2Percent !== null ? `${fin.totals.margin2Percent}%` : null],
      ['KI vs. Manuell Leerfahrt-Ersparnis (EUR)', fin.aiVsManualDeadhead.estimatedDeadheadSavingsEur, `KI Ø ${fin.aiVsManualDeadhead.aiAvgDeadheadKm ?? '-'} km vs Manuell Ø ${fin.aiVsManualDeadhead.manualAvgDeadheadKm ?? '-'} km`],
    );
  }

  const makeDimSheetRows = (rows: FinancialControllingDimensionRowDto[]) => [
    [
      'Name / Bezeichnung',
      'Fahrten',
      'Einheiten',
      'Produktiv (Min)',
      'Leerfahrt (Min)',
      'Leerfahrt (km)',
      'Leerfahrt-Kosten (EUR)',
      'Auslastung (%)',
      'Erloes (EUR)',
      'Var. Fahrzeugkosten (EUR)',
      'Personalkosten (EUR)',
      'DB I (EUR)',
      'DB I (%)',
      'Fixkosten (EUR)',
      'DB II (EUR)',
      'DB II (%)',
    ],
    ...rows.map((r) => [
      r.label,
      r.ridesCount,
      r.productiveUnits,
      r.productiveMin,
      r.deadheadMin,
      r.deadheadKm,
      r.deadheadTotalCostEur,
      r.utilizationPercent,
      r.revenueEur,
      r.variableVehicleCostEur,
      round2Num(r.teachingPersonnelCostEur + r.idleAndDeadheadPersonnelCostEur),
      r.contributionMargin1Eur,
      r.margin1Percent,
      r.fixedCostEur,
      r.contributionMargin2Eur,
      r.margin2Percent,
    ]),
  ];

  const sheets: XlsxSheetDefinition[] = [{ name: 'Uebersicht', rows: overviewRows }];

  if (fin) {
    sheets.push(
      { name: 'Fahrlehrer', rows: makeDimSheetRows(fin.byInstructor) },
      { name: 'Fahrzeuge', rows: makeDimSheetRows(fin.byVehicle) },
      { name: 'Filialen', rows: makeDimSheetRows(fin.byBranch) },
      { name: 'Fahrklassen', rows: makeDimSheetRows(fin.byLicenseClass) },
      {
        name: 'Heatmap',
        rows: [
          ['Wochentag', 'Zeitfenster', 'Fahrten', 'Produktiv (Min)', 'Leerfahrt (Min)', 'Erloes (EUR)', 'Leerfahrt-Kosten (EUR)', 'DB I (EUR)', 'DB I / Std. (EUR)', 'Bewertung'],
          ...fin.weekdaySlotHeatmap.map((h) => [
            h.weekdayLabel,
            h.slotLabel,
            h.ridesCount,
            h.productiveMin,
            h.deadheadMin,
            h.revenueEur,
            h.deadheadCostEur,
            h.contributionMargin1Eur,
            h.db1PerHourEur,
            h.profitabilityTier,
          ]),
        ],
      },
    );
  } else {
    sheets.push(
      {
        name: 'Fahrlehrer',
        rows: [
          ['Fahrlehrer', 'Fahrten', 'Einheiten', 'Produktiv (Min)', 'Leerfahrt (Min)', 'Leerfahrt (km)', 'Effizienz (%)', 'Absagen', 'Gerettet'],
          ...report.instructors.map((i) => [
            i.instructorName,
            i.ridesCount,
            i.productiveUnits,
            i.productiveMin,
            i.deadheadMin,
            i.deadheadKm,
            i.efficiencyPercent,
            i.cancelledCount,
            i.rescuedCount,
          ]),
        ],
      },
      {
        name: 'Fahrzeuge',
        rows: [
          ['Kennzeichen', 'Bezeichnung', 'Fahrten', 'Einsatzzeit (Min)', 'Leerfahrt (Min)', 'Auslastung (%)', 'Netto-Auslastung (%)'],
          ...report.vehicles.map((v) => [
            v.code,
            v.label,
            v.ridesCount,
            v.productiveMin,
            v.deadheadMin,
            v.utilizationPercent,
            v.effectiveUtilizationPercent,
          ]),
        ],
      },
    );
  }

  return buildXlsxWorkbookBytes(sheets);
}

function round2Num(val: number): number {
  return Math.round(val * 100) / 100;
}

export function downloadEfficiencyReportXlsx(
  report: EfficiencyReportResponseDto,
  filename = `wirtschaftlichkeits-controlling-${report.filters.startDate}_bis_${report.filters.endDate}.xlsx`,
): void {
  const bytes = buildEfficiencyReportXlsxBytes(report);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Generates an A4 portrait print-ready HTML document for school owner meetings & controlling.
 */
export function buildEfficiencyReportPrintHtml(report: EfficiencyReportResponseDto): string {
  const { summary, trends, capacityForecast8Weeks: fc } = report;
  const generatedLabel = formatDateDe(report.generatedAt.slice(0, 10));

  const instructorRowsHtml = report.instructors
    .map(
      (i) => `
      <tr>
        <td><strong>${escapeHtml(i.instructorName)}</strong>${i.isActive ? '' : ' <span class="muted">(inaktiv)</span>'}</td>
        <td class="num">${escapeHtml(i.ridesCount)}</td>
        <td class="num">${escapeHtml(formatNum(i.productiveUnits, 1))} (${escapeHtml(formatHoursFromMin(i.productiveMin))})</td>
        <td class="num">${escapeHtml(i.completedMin)} / ${escapeHtml(i.plannedMin)} Min.</td>
        <td class="num">${escapeHtml(i.deadheadMin)} Min. (${escapeHtml(formatNum(i.deadheadKm, 1))} km)</td>
        <td class="num">${escapeHtml(formatNum(i.efficiencyPercent, 1))} %</td>
        <td class="num">${escapeHtml(i.cancelledCount)} / <strong>${escapeHtml(i.rescuedCount)}</strong></td>
        ${report.avgUnitRevenueEur !== null ? `<td class="num">${escapeHtml(formatEur(i.estimatedRevenueEur))}</td>` : ''}
      </tr>`,
    )
    .join('');

  const vehicleRowsHtml = report.vehicles
    .map(
      (v) => `
      <tr>
        <td><strong>${escapeHtml(v.code)}</strong> · ${escapeHtml(v.label)}</td>
        <td>${escapeHtml(VEHICLE_TYPE_LABELS[v.vehicleType] ?? v.vehicleType)}${v.isElectric ? ' (E-Auto)' : ''}</td>
        <td class="num">${escapeHtml(v.ridesCount)}</td>
        <td class="num">${escapeHtml(formatHoursFromMin(v.productiveMin))}</td>
        <td class="num">${escapeHtml(formatHoursFromMin(v.workshopBlockedMin))}</td>
        <td class="num">${escapeHtml(formatHoursFromMin(v.chargingBlockedMin))}</td>
        <td class="num"><strong>${escapeHtml(formatNum(v.utilizationPercent, 1))} %</strong> <span class="muted">(Netto: ${escapeHtml(formatNum(v.effectiveUtilizationPercent, 1))} %)</span></td>
      </tr>`,
    )
    .join('');

  const catLabels: Array<[string, EfficiencyReportCategoryMetricDto]> = [
    ['Übungsfahrt (Ü)', summary.categoryBreakdown.regular],
    ['Überland (ÜL)', summary.categoryBreakdown.overland],
    ['Autobahn (AB)', summary.categoryBreakdown.highway],
    ['Nachtfahrt (NF)', summary.categoryBreakdown.night],
    ['Sonderklasse (SF)', summary.categoryBreakdown.specialClass],
    ['Prüfung (PR)', summary.categoryBreakdown.practicalExam],
  ];

  const catPillsHtml = catLabels
    .map(
      ([label, m]) =>
        `<span class="pill"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(formatNum(m.units, 1))} Einh. (${escapeHtml(m.ridesCount)})</span>`,
    )
    .join('');

  const fin = report.financialControlling;
  const controllingHtml = fin
    ? (() => {
        const renderDimRows = (rows: FinancialControllingDimensionRowDto[]) =>
          rows
            .map(
              (r) => `
      <tr>
        <td><strong>${escapeHtml(r.label)}</strong></td>
        <td class="num">${escapeHtml(r.ridesCount)}</td>
        <td class="num">${escapeHtml(formatNum(r.deadheadKm, 1))} km (${escapeHtml(formatEur(r.deadheadTotalCostEur))})</td>
        <td class="num">${escapeHtml(formatEur(r.revenueEur))}</td>
        <td class="num">${escapeHtml(formatEur(r.variableVehicleCostEur + r.teachingPersonnelCostEur + r.idleAndDeadheadPersonnelCostEur))}</td>
        <td class="num"><strong>${escapeHtml(formatEur(r.contributionMargin1Eur))}</strong> (${escapeHtml(formatNum(r.margin1Percent, 1))} %)</td>
        <td class="num">${escapeHtml(formatEur(r.fixedCostEur))}</td>
        <td class="num"><strong>${escapeHtml(formatEur(r.contributionMargin2Eur))}</strong> (${escapeHtml(formatNum(r.margin2Percent, 1))} %)</td>
      </tr>`,
            )
            .join('');

        return `
  <h2>Erweiterte Wirtschaftlichkeit &amp; Deckungsbeitragsrechnung (Management-Report ohne Schüler-PII)</h2>
  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Gesamterlös</div>
      <div class="kpi-val">${escapeHtml(formatEur(fin.totals.revenueEur))}</div>
      <div class="kpi-sub">Unterricht ${escapeHtml(formatEur(fin.totals.lessonRevenueEur))} · Prüfung ${escapeHtml(formatEur(fin.totals.examRevenueEur))} · Ausfall ${escapeHtml(formatEur(fin.totals.cancellationFeeRevenueEur))}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Deckungsbeitrag I</div>
      <div class="kpi-val">${escapeHtml(formatEur(fin.totals.contributionMargin1Eur))}</div>
      <div class="kpi-sub">Marge ${escapeHtml(formatNum(fin.totals.margin1Percent, 1))} % · Var. Fzg. ${escapeHtml(formatEur(fin.totals.variableVehicleCostEur))}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Deckungsbeitrag II</div>
      <div class="kpi-val">${escapeHtml(formatEur(fin.totals.contributionMargin2Eur))}</div>
      <div class="kpi-sub">Marge ${escapeHtml(formatNum(fin.totals.margin2Percent, 1))} % · Fixkosten ${escapeHtml(formatEur(fin.totals.totalFixedCostEur))}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Transfer-Leerfahrten</div>
      <div class="kpi-val">${escapeHtml(formatEur(fin.totals.deadheadTotalCostEur))}</div>
      <div class="kpi-sub">${escapeHtml(formatNum(fin.totals.deadheadKm, 1))} km (${escapeHtml(fin.totals.deadheadMin)} Min.) · KI-Ersparnis ${escapeHtml(formatEur(fin.aiVsManualDeadhead.estimatedDeadheadSavingsEur))}</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Dimension: Fahrlehrer</th>
        <th class="num">Fahrten</th>
        <th class="num">Leerfahrt</th>
        <th class="num">Erlös</th>
        <th class="num">Var. Kosten</th>
        <th class="num">DB I</th>
        <th class="num">Fixkosten</th>
        <th class="num">DB II</th>
      </tr>
    </thead>
    <tbody>${renderDimRows(fin.byInstructor) || '<tr><td colspan="8">Keine Daten.</td></tr>'}</tbody>
  </table>
  <table>
    <thead>
      <tr>
        <th>Dimension: Fahrzeug</th>
        <th class="num">Fahrten</th>
        <th class="num">Leerfahrt</th>
        <th class="num">Erlös</th>
        <th class="num">Var. Kosten</th>
        <th class="num">DB I</th>
        <th class="num">Fixkosten</th>
        <th class="num">DB II</th>
      </tr>
    </thead>
    <tbody>${renderDimRows(fin.byVehicle) || '<tr><td colspan="8">Keine Daten.</td></tr>'}</tbody>
  </table>
  <table>
    <thead>
      <tr>
        <th>Dimension: Filiale</th>
        <th class="num">Fahrten</th>
        <th class="num">Leerfahrt</th>
        <th class="num">Erlös</th>
        <th class="num">Var. Kosten</th>
        <th class="num">DB I</th>
        <th class="num">Fixkosten</th>
        <th class="num">DB II</th>
      </tr>
    </thead>
    <tbody>${renderDimRows(fin.byBranch) || '<tr><td colspan="8">Keine Daten.</td></tr>'}</tbody>
  </table>
  <table>
    <thead>
      <tr>
        <th>Dimension: Fahrklasse</th>
        <th class="num">Fahrten</th>
        <th class="num">Leerfahrt</th>
        <th class="num">Erlös</th>
        <th class="num">Var. Kosten</th>
        <th class="num">DB I</th>
        <th class="num">Fixkosten</th>
        <th class="num">DB II</th>
      </tr>
    </thead>
    <tbody>${renderDimRows(fin.byLicenseClass) || '<tr><td colspan="8">Keine Daten.</td></tr>'}</tbody>
  </table>`;
      })()
    : '';

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <title>Wirtschaftlichkeits-Report – ${escapeHtml(report.schoolName)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 10.5px;
      line-height: 1.4;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0284c7;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .header h1 { margin: 0 0 2px; font-size: 17px; color: #0f172a; }
    .muted { color: #64748b; font-size: 9.5px; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 12px;
    }
    .kpi-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .kpi-label { font-size: 9px; text-transform: uppercase; font-weight: 700; color: #475569; }
    .kpi-val { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; }
    .kpi-sub { font-size: 9px; color: #475569; margin-top: 2px; }
    .box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 12px;
      break-inside: avoid;
    }
    h2 { font-size: 12px; margin: 12px 0 6px; color: #1e3a5f; }
    .pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
    .pill { border: 1px solid #cbd5e1; border-radius: 4px; padding: 3px 6px; font-size: 9.5px; background: #fff; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; break-inside: auto; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
    th { background: #f1f5f9; font-size: 9.5px; font-weight: 700; color: #334155; }
    td.num, th.num { text-align: right; white-space: nowrap; }
    @media print { .no-print { display: none !important; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Leerfahrten-, Auslastungs- &amp; Wirtschaftlichkeits-Report</h1>
      <div class="muted">${escapeHtml(report.schoolName)} · Zeitraum: ${escapeHtml(formatDateDe(report.filters.startDate))} – ${escapeHtml(formatDateDe(report.filters.endDate))} (${escapeHtml(report.filters.daysCount)} Tage)</div>
      <div class="muted">Vergleich mit Vorzeitraum: ${escapeHtml(formatDateDe(trends.previousStartDate))} – ${escapeHtml(formatDateDe(trends.previousEndDate))}</div>
    </div>
    <div class="muted" style="text-align:right">
      Erstellt am ${escapeHtml(generatedLabel)}<br/>
      Fahrschulen RoutePilot
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Produktive Ausbildung</div>
      <div class="kpi-val">${escapeHtml(formatNum(summary.productiveUnits, 1))} Einh.</div>
      <div class="kpi-sub">${escapeHtml(formatHoursFromMin(summary.productiveMin))} · Ist ${escapeHtml(formatNum(summary.completedUnits, 1))} / Soll ${escapeHtml(formatNum(summary.plannedUnits, 1))}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Effizienz / Leerfahrten</div>
      <div class="kpi-val">${escapeHtml(formatNum(summary.efficiencyPercent, 1))} %</div>
      <div class="kpi-sub">Leerfahrten: ${escapeHtml(summary.deadheadMin)} Min. (${escapeHtml(formatNum(summary.deadheadKm, 1))} km / ${escapeHtml(formatNum(summary.deadheadSharePercent, 1))} %)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Fuhrpark-Auslastung</div>
      <div class="kpi-val">${escapeHtml(formatNum(summary.fleetUtilizationPercent, 1))} %</div>
      <div class="kpi-sub">Werkstatt: ${escapeHtml(formatHoursFromMin(summary.workshopBlockedMin))} · E-Laden: ${escapeHtml(formatHoursFromMin(summary.chargingBlockedMin))}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Gerettete Stunden</div>
      <div class="kpi-val">${escapeHtml(summary.cancellations.rescuedRidesCount)} Fahrten</div>
      <div class="kpi-sub">${escapeHtml(formatNum(summary.cancellations.rescuedUnits, 1))} Einh. · ${escapeHtml(summary.cancellations.totalCancelledCount)} Absagen${summary.roi ? ` · ${escapeHtml(formatEur(summary.roi.estimatedRescuedRevenueEur))}` : ''}</div>
    </div>
  </div>

  <div class="box">
    <strong>Kategorien &amp; ROI:</strong>
    <div class="pills">${catPillsHtml}</div>
    ${summary.roi ? `<div class="muted" style="margin-top:6px">Kalkulationsbasis ${escapeHtml(formatEur(summary.roi.avgUnitRevenueEur))}/Einh.: Produktiver Ertrag ≈ <strong>${escapeHtml(formatEur(summary.roi.estimatedProductiveRevenueEur))}</strong> · Leerfahrt-Gegenwert ≈ ${escapeHtml(formatEur(summary.roi.estimatedDeadheadCostEquivalentEur))} · Eingesparte Leerfahrten vs. Vorzeitraum ≈ ${escapeHtml(formatEur(summary.roi.estimatedSavedDeadheadEur))}</div>` : ''}
  </div>

  <h2>Fahrlehrer-Auswertung (${report.roleScope.canViewAllInstructors ? 'Gesamtteam' : 'Eigene Kennzahlen'})</h2>
  <table>
    <thead>
      <tr>
        <th>Fahrlehrer</th>
        <th class="num">Fahrten</th>
        <th class="num">Einheiten / Std.</th>
        <th class="num">Ist / Soll</th>
        <th class="num">Leerfahrt</th>
        <th class="num">Effizienz</th>
        <th class="num">Absagen / Gerettet</th>
        ${report.avgUnitRevenueEur !== null ? '<th class="num">Ertrag (gesch.)</th>' : ''}
      </tr>
    </thead>
    <tbody>${instructorRowsHtml || '<tr><td colspan="8">Keine Daten im Zeitraum.</td></tr>'}</tbody>
  </table>

  <h2>Fuhrpark- &amp; Fahrzeugauslastung</h2>
  <table>
    <thead>
      <tr>
        <th>Fahrzeug</th>
        <th>Typ</th>
        <th class="num">Fahrten</th>
        <th class="num">Einsatzzeit</th>
        <th class="num">Werkstatt/HU</th>
        <th class="num">E-Auto Laden</th>
        <th class="num">Auslastung</th>
      </tr>
    </thead>
    <tbody>${vehicleRowsHtml || '<tr><td colspan="7">Keine Fahrzeuge vorhanden.</td></tr>'}</tbody>
  </table>

  <div class="box">
    <strong>8-Wochen-Kapazitätsvorschau (${escapeHtml(formatDateDe(fc.horizonStart))} – ${escapeHtml(formatDateDe(fc.horizonEnd))}):</strong>
    <div class="pills">
      <span class="pill">Aktive Schüler: ${escapeHtml(fc.activeStudentsCount)}</span>
      <span class="pill">Überland offen: ${escapeHtml(fc.totalOpenOverlandUnits)} Einh.</span>
      <span class="pill">Autobahn offen: ${escapeHtml(fc.totalOpenHighwayUnits)} Einh.</span>
      <span class="pill">Nacht offen: ${escapeHtml(fc.totalOpenNightUnits)} Einh.</span>
      <span class="pill">Sonderfahrten offen / ungeplant: <strong>${escapeHtml(fc.totalOpenSpecialUnits)} / ${escapeHtml(fc.unscheduledSpecialUnits)}</strong></span>
      <span class="pill">B197 Schaltwagen offen / ungeplant: <strong>${escapeHtml(fc.totalOpenB197ManualUnits)} / ${escapeHtml(fc.unscheduledB197ManualUnits)}</strong></span>
      <span class="pill">Prüfungen in 8 Wo.: ${escapeHtml(fc.urgentExamStudentsCount)} Schüler (${escapeHtml(fc.urgentOpenSpecialUnits)} SF / ${escapeHtml(fc.urgentOpenB197ManualUnits)} B197 offen)</span>
    </div>
  </div>
  ${controllingHtml}
</body>
</html>`;
}

export function openEfficiencyReportPrintView(report: EfficiencyReportResponseDto): boolean {
  const html = buildEfficiencyReportPrintHtml(report);
  return printHtmlDocument(html);
}
