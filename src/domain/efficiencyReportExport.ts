import type {
  EfficiencyReportCategoryMetricDto,
  EfficiencyReportResponseDto,
} from '../types/api';
import { formatDateDe } from './dateUtils';
import { RIDE_CATEGORY_LABELS, VEHICLE_TYPE_LABELS } from './trainingRules';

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

  <script>
    window.addEventListener('load', () => {
      setTimeout(() => { window.print(); }, 150);
    });
  </script>
</body>
</html>`;
}

export function openEfficiencyReportPrintView(report: EfficiencyReportResponseDto): boolean {
  const html = buildEfficiencyReportPrintHtml(report);
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
