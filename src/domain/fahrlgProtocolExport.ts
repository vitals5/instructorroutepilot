import type { FahrlgProtocolReportDto, FahrlgTrafficLight } from '../types/api';
import { formatDateDe } from './dateUtils';
import { downloadHtmlDocument, printHtmlDocument } from './printHtmlDocument';

function escapeCsvCellSafe(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[;"\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTrafficLightLabel(light: FahrlgTrafficLight): string {
  if (light === 'critical') return 'Verstoß / Grenzwert überschritten';
  if (light === 'warning') return 'Erhöhte Auslastung (Gelb)';
  return 'Gesetzeskonform (Grün)';
}

function formatUnits(units: number): string {
  return `${Number(units.toFixed(1))} EH`;
}

/**
 * Generates an Excel-friendly, formula-injection-safe CSV export of the monthly FahrlG daily log.
 */
export function buildFahrlgProtocolCsv(report: FahrlgProtocolReportDto): string {
  const header = [
    'Datum',
    'Fahrlehrer',
    'Fahrten',
    'Erster Beginn',
    'Letztes Ende',
    'Praktische Min.',
    'Einheiten (45 Min.)',
    'Prüfungs-Min.',
    'Aufwärm-Min.',
    'Pausen gesamt >=15 Min.',
    'Längste Pause (Min.)',
    'Erforderliche ArbZG-Pause (Min.)',
    'Max. Block am Stück (Min.)',
    '495-Min-Limit überschritten',
    'ArbZG-Pausenhinweis',
    'Ampel-Status',
    'Prüfungs-/Compliance-Hinweise',
  ].join(';');

  const lines = report.days.map((d) =>
    [
      formatDateDe(d.date),
      d.instructorName,
      d.rideCount,
      d.firstStartTime ?? '',
      d.lastEndTime ?? '',
      d.practicalMinutes,
      d.practicalUnits,
      d.examMinutes,
      d.warmUpMinutes,
      d.qualifyingBreakMinutes,
      d.longestBreakMinutes,
      d.requiredBreakMinutes,
      d.maxConsecutiveMinutes,
      d.limitExceeded ? 'JA' : 'NEIN',
      d.breakViolation ? 'JA' : 'NEIN',
      formatTrafficLightLabel(d.trafficLight),
      d.notes.join(' | '),
    ]
      .map((cell) => escapeCsvCellSafe(cell))
      .join(';'),
  );

  return `\uFEFF${[header, ...lines].join('\r\n')}`;
}

/**
 * Builds a clean A4 landscape printable HTML document for regulatory FahrlG / ArbZG inspections.
 */
export function buildFahrlgProtocolPrintHtml(report: FahrlgProtocolReportDto): string {
  const generatedLabel = formatDateDe(report.generatedAt.slice(0, 10));
  const rangeLabel = `${formatDateDe(report.filters.startDate)} – ${formatDateDe(report.filters.endDate)}`;
  const cfg = report.complianceConfig;

  const instructorRows = report.instructors
    .map(
      (inst) => `
      <tr>
        <td>${escapeHtml(inst.instructorName)}</td>
        <td class="num">${inst.activeDaysCount}</td>
        <td class="num">${inst.totalPracticalMinutes} Min. (${escapeHtml(formatUnits(inst.totalPracticalUnits))})</td>
        <td class="num">${inst.totalExamMinutes} Min.</td>
        <td class="num">${inst.maxDailyMinutesObserved} Min.</td>
        <td class="num ${inst.limitViolationDaysCount > 0 ? 'bad' : 'ok'}">${inst.limitViolationDaysCount}</td>
        <td class="num ${inst.breakViolationDaysCount > 0 ? 'warn' : 'ok'}">${inst.breakViolationDaysCount}</td>
      </tr>`,
    )
    .join('');

  const dayRows = report.days
    .map((d) => {
      const badgeClass =
        d.trafficLight === 'critical'
          ? 'badge-critical'
          : d.trafficLight === 'warning'
            ? 'badge-warning'
            : 'badge-ok';
      return `
      <tr>
        <td>${escapeHtml(formatDateDe(d.date))}</td>
        <td>${escapeHtml(d.instructorName)}</td>
        <td class="num">${d.rideCount}</td>
        <td>${escapeHtml(d.firstStartTime ?? '—')} – ${escapeHtml(d.lastEndTime ?? '—')}</td>
        <td class="num"><strong>${d.practicalMinutes} Min.</strong> (${escapeHtml(formatUnits(d.practicalUnits))})</td>
        <td class="num">${d.examMinutes > 0 ? `${d.examMinutes} Min.` : '—'}</td>
        <td class="num">${d.qualifyingBreakMinutes} Min. (soll ${d.requiredBreakMinutes})</td>
        <td><span class="badge ${badgeClass}">${escapeHtml(formatTrafficLightLabel(d.trafficLight))}</span></td>
        <td>${d.notes.length > 0 ? escapeHtml(d.notes.join(' · ')) : 'Konform'}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <title>FahrlG-Tagesprotokoll ${escapeHtml(report.filters.month)} · ${escapeHtml(report.schoolName)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; font-size: 10.5px; line-height: 1.4; margin: 0; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f766e; padding-bottom: 8px; margin-bottom: 10px; }
    .header h1 { margin: 0; font-size: 16px; color: #0f766e; }
    .meta { font-size: 10px; color: #475569; margin-top: 2px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; background: #f8fafc; }
    .kpi .label { font-size: 9px; color: #64748b; text-transform: uppercase; }
    .kpi .val { font-size: 14px; font-weight: 700; margin-top: 2px; }
    h2 { font-size: 12px; margin: 10px 0 5px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; font-size: 9.5px; }
    td.num, th.num { text-align: right; white-space: nowrap; }
    .ok { color: #047857; font-weight: 700; }
    .warn { color: #b45309; font-weight: 700; }
    .bad { color: #be123c; font-weight: 700; }
    .badge { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 9px; font-weight: 700; white-space: nowrap; }
    .badge-ok { background: #d1fae5; color: #065f46; }
    .badge-warning { background: #fef3c7; color: #92400e; }
    .badge-critical { background: #ffe4e6; color: #9f1239; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 20px; }
    .sig-box { border-top: 1px solid #334155; padding-top: 4px; font-size: 10px; color: #475569; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Tagesnachweis praktischer Fahrunterricht (§ 28 FahrlG &amp; ArbZG)</h1>
      <div class="meta">
        Fahrschule: <strong>${escapeHtml(report.schoolName)}</strong> · Monat: <strong>${escapeHtml(report.filters.month)}</strong> (${escapeHtml(rangeLabel)})
      </div>
      <div class="meta">
        Schwellenwert: ${cfg.maxDailyPracticalMinutes} Min. (11 EH à 45 Min.) ·
        Prüfungsfahrten eingerechnet: ${cfg.countPracticalExamsIn495Limit ? 'Ja' : 'Nein'} ·
        ArbZG-Pausen: mind. ${cfg.mandatoryBreakDurationMinutes} Min. ab ${cfg.mandatoryBreakAfterMinutes} Min. / ${cfg.mandatoryBreakLongDurationMinutes} Min. ab ${cfg.mandatoryBreakLongAfterMinutes} Min.
      </div>
    </div>
    <div class="meta" style="text-align:right">
      Erstellt am: <strong>${escapeHtml(generatedLabel)}</strong><br/>
      Modus: ${cfg.fahrlgEnforcementMode === 'strict_block' ? 'Harte Blockade' : 'Warnung mit Protokollierung'}
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="label">Unterrichtstage</div><div class="val">${report.summary.activeDaysCount} (${report.summary.compliantDaysCount} konform)</div></div>
    <div class="kpi"><div class="label">Gesamtdauer Praxis</div><div class="val">${report.summary.totalPracticalMinutes} Min. (${escapeHtml(formatUnits(report.summary.totalPracticalUnits))})</div></div>
    <div class="kpi"><div class="label">Limit-Überschreitungen (&gt;${cfg.maxDailyPracticalMinutes}m)</div><div class="val ${report.summary.limitViolationDaysCount > 0 ? 'bad' : 'ok'}">${report.summary.limitViolationDaysCount}</div></div>
    <div class="kpi"><div class="label">ArbZG-Pausenhinweise</div><div class="val ${report.summary.breakViolationDaysCount > 0 ? 'warn' : 'ok'}">${report.summary.breakViolationDaysCount}</div></div>
  </div>

  ${
    report.instructors.length > 0
      ? `<h2>Auswertung nach Fahrlehrer</h2>
  <table>
    <thead>
      <tr>
        <th>Fahrlehrer</th>
        <th class="num">Tage</th>
        <th class="num">Praxiszeit gesamt</th>
        <th class="num">Prüfungszeit</th>
        <th class="num">Max. Tagessumme</th>
        <th class="num">Limit-Verstöße</th>
        <th class="num">Pausen-Hinweise</th>
      </tr>
    </thead>
    <tbody>${instructorRows}</tbody>
  </table>`
      : ''
  }

  <h2>Tagesprotokoll im Einzelnen</h2>
  <table>
    <thead>
      <tr>
        <th>Datum</th>
        <th>Fahrlehrer</th>
        <th class="num">Fahrten</th>
        <th>Zeitspanne</th>
        <th class="num">Praktische Unterrichtszeit</th>
        <th class="num">Prüfungen</th>
        <th class="num">Qualif. Pausen</th>
        <th>Compliance-Status</th>
        <th>Hinweise</th>
      </tr>
    </thead>
    <tbody>
      ${dayRows || '<tr><td colspan="9">Keine aktiven Fahrtermine im ausgewählten Zeitraum.</td></tr>'}
    </tbody>
  </table>

  <div class="signatures">
    <div class="sig-box">Ort, Datum · Unterschrift Fahrlehrer</div>
    <div class="sig-box">Ort, Datum · Unterschrift Fahrschulleitung / Verantwortliche Leitung</div>
  </div>
</body>
</html>`;
}

export function openFahrlgProtocolPrintView(report: FahrlgProtocolReportDto): boolean {
  return printHtmlDocument(buildFahrlgProtocolPrintHtml(report));
}

export function downloadFahrlgProtocolHtml(report: FahrlgProtocolReportDto): boolean {
  const safeMonth = report.filters.month.replace(/[^0-9-]+/g, '') || 'monat';
  return downloadHtmlDocument(
    buildFahrlgProtocolPrintHtml(report),
    `fahrlg-tagesprotokoll-${safeMonth}.html`,
  );
}

export function downloadFahrlgProtocolCsv(report: FahrlgProtocolReportDto): boolean {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof Blob === 'undefined' ||
    !document.body
  ) {
    return false;
  }
  const csv = buildFahrlgProtocolCsv(report);
  const safeMonth = report.filters.month.replace(/[^0-9-]+/g, '') || 'monat';
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `fahrlg-tagesprotokoll-${safeMonth}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}
