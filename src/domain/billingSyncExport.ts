import type {
  BillingSyncRideDto,
  BillingSyncStatus,
  BillingSyncStudentGroupDto,
  RideCategory,
} from '../types/api';
import { formatDateDe } from './dateUtils';
import { isSafeSignatureImageSrc } from './trainingProofExport';
import { RIDE_CATEGORY_LABELS } from './trainingRules';

export const BILLING_CATEGORY_SHORT_CODES: Record<RideCategory, string> = {
  regular: 'Ü',
  overland: 'ÜL',
  highway: 'AB',
  night: 'NF',
  special_class: 'SF',
  practical_exam: 'PR',
};

export const BILLING_SYNC_STATUS_LABELS: Record<BillingSyncStatus, string> = {
  pending: 'Offen',
  exported: 'Exportiert',
  synced: 'Übertragen',
  ignored: 'Ignoriert',
};

export function getBillingRideShortCode(
  ride: Pick<BillingSyncRideDto, 'status' | 'category'>,
): string {
  if (ride.status === 'cancelled_billable') {
    return 'Ausfall';
  }
  return BILLING_CATEGORY_SHORT_CODES[ride.category] ?? 'Ü';
}

export function getBillingRideCategoryLabel(
  ride: Pick<BillingSyncRideDto, 'status' | 'category'>,
): string {
  if (ride.status === 'cancelled_billable') {
    return 'Kostenpflichtige Ausfallstunde';
  }
  return RIDE_CATEGORY_LABELS[ride.category] ?? ride.category;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const clean = String(value ?? '').replace(/\r?\n/g, ' ').trim();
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

export function buildBillingSyncCsv(groups: BillingSyncStudentGroupDto[]): string {
  const header = [
    'Schueler-ID',
    'Schueler',
    'Kuerzel',
    'Klasse',
    'Filiale',
    'Datum',
    'Von',
    'Bis',
    'Dauer (Min)',
    'Einheiten',
    'Kategorie-Kuerzel',
    'Kategorie',
    'Terminstatus',
    'Abgleich-Status',
    'Fahrstunden-Thema',
    'Fahrlehrer',
    'Fahrzeug',
    'Absagegrund / Notiz',
    'Uebertragen am',
    'Uebertragen von',
  ];

  const lines: string[] = [header.map(escapeCsvCell).join(';')];

  for (const group of groups) {
    const sortedRides = [...group.rides].sort((a, b) =>
      `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`),
    );
    for (const r of sortedRides) {
      const vehDisplay = r.secondaryVehicleCode
        ? `${r.vehicleCode} + ${r.secondaryVehicleCode}`
        : r.vehicleCode;
      const row = [
        r.studentId,
        r.studentName,
        r.studentShortCode ?? '',
        r.licenseClass,
        r.branchName ?? '',
        formatDateDe(r.date),
        r.startTime,
        r.endTime,
        r.durationMin,
        r.unitsCount,
        getBillingRideShortCode(r),
        getBillingRideCategoryLabel(r),
        r.status === 'cancelled_billable' ? 'Kostenpflichtig abgesagt' : 'Absolviert',
        BILLING_SYNC_STATUS_LABELS[r.billingSyncStatus] ?? r.billingSyncStatus,
        r.lessonTopic ?? '',
        r.instructorName,
        vehDisplay,
        r.cancellationReason ?? r.internalNotes ?? '',
        r.billingSyncedAt ? formatDateDe(r.billingSyncedAt.slice(0, 10)) : '',
        r.billingSyncedByName ?? '',
      ];
      lines.push(row.map(escapeCsvCell).join(';'));
    }
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadBillingSyncCsv(
  groups: BillingSyncStudentGroupDto[],
  filename = `abrechnungs-abgleich-${new Date().toISOString().slice(0, 10)}.csv`,
): void {
  const csv = buildBillingSyncCsv(groups);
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

export function buildStudentTrainingProofHtml(params: {
  schoolName: string;
  studentGroup: BillingSyncStudentGroupDto;
  periodLabel?: string;
  generatedAt?: string;
}): string {
  const { schoolName, studentGroup, periodLabel, generatedAt } = params;
  const sortedRides = [...studentGroup.rides].sort((a, b) =>
    `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`),
  );
  const b = studentGroup.breakdown;
  const generatedLabel = generatedAt ?? formatDateDe(new Date().toISOString().slice(0, 10));

  const rowsHtml = sortedRides
    .map((r, idx) => {
      const code = getBillingRideShortCode(r);
      const veh = r.secondaryVehicleCode
        ? `${r.vehicleCode} + ${r.secondaryVehicleCode}`
        : r.vehicleCode;
      const topicOrReason =
        r.status === 'cancelled_billable'
          ? `Kostenpflichtige Absage${r.cancellationReason ? `: ${r.cancellationReason}` : ''}`
          : r.lessonTopic || '—';
      const sigCell =
        isSafeSignatureImageSrc(r.studentSignatureData) && r.studentSignatureData
          ? `<img src="${r.studentSignatureData.trim()}" alt="Signatur" style="max-width:74px;max-height:28px;display:block;object-fit:contain;" />`
          : r.signatureStatus === 'confirmed_via_portal'
            ? '<span style="font-size:9px;color:#1e40af;font-weight:700;">Portal ✓</span>'
            : r.signatureStatus === 'signed_in_car'
              ? '<span style="font-size:9px;color:#065f46;font-weight:700;">Quittiert ✓</span>'
              : '';
      return `
        <tr>
          <td class="num">${idx + 1}</td>
          <td>${escapeHtml(formatDateDe(r.date))}</td>
          <td>${escapeHtml(`${r.startTime}–${r.endTime}`)}</td>
          <td class="num">${escapeHtml(r.unitsCount)} (${escapeHtml(r.durationMin)} Min.)</td>
          <td><span class="badge">${escapeHtml(code)}</span></td>
          <td>${escapeHtml(topicOrReason)}</td>
          <td>${escapeHtml(veh)}</td>
          <td>${escapeHtml(r.instructorName)}</td>
          <td>${sigCell}</td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <title>Ausbildungsnachweis – ${escapeHtml(studentGroup.studentName)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.4;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f766e;
      padding-bottom: 10px;
      margin-bottom: 14px;
    }
    .header h1 {
      margin: 0 0 3px 0;
      font-size: 18px;
      color: #0f172a;
    }
    .muted { color: #475569; font-size: 10px; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 12px;
    }
    .meta-label { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .meta-val { font-size: 12px; font-weight: 700; color: #0f172a; margin-top: 2px; }
    .summary-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 12px;
    }
    .sum-pill {
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      padding: 4px 8px;
      background: #fff;
      font-size: 10px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 22px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 5px 6px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f1f5f9;
      font-size: 10px;
      font-weight: 700;
      color: #334155;
    }
    td.num, th.num { text-align: right; white-space: nowrap; }
    .badge {
      display: inline-block;
      border: 1px solid #0f766e;
      color: #0f766e;
      border-radius: 4px;
      padding: 1px 5px;
      font-weight: 700;
      font-size: 10px;
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 28px;
      margin-top: 28px;
      page-break-inside: avoid;
    }
    .sig-box {
      border-top: 1px solid #334155;
      padding-top: 6px;
      font-size: 10px;
      color: #475569;
    }
    @media print {
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Ausbildungs- &amp; Abrechnungsnachweis</h1>
      <div class="muted">${escapeHtml(schoolName)}${periodLabel ? ` · Zeitraum: ${escapeHtml(periodLabel)}` : ''}</div>
    </div>
    <div class="muted" style="text-align:right">
      Erstellt am ${escapeHtml(generatedLabel)}<br/>
      Fahrschulen RoutePilot
    </div>
  </div>

  <div class="meta-grid">
    <div>
      <div class="meta-label">Fahrschüler</div>
      <div class="meta-val">${escapeHtml(studentGroup.studentName)}</div>
    </div>
    <div>
      <div class="meta-label">Klasse / Kürzel</div>
      <div class="meta-val">${escapeHtml(studentGroup.licenseClass)}${studentGroup.studentShortCode ? ` (${escapeHtml(studentGroup.studentShortCode)})` : ''}</div>
    </div>
    <div>
      <div class="meta-label">Filiale</div>
      <div class="meta-val">${escapeHtml(studentGroup.defaultBranchName || '—')}</div>
    </div>
    <div>
      <div class="meta-label">Gesamteinheiten (Auswahl)</div>
      <div class="meta-val">${escapeHtml(studentGroup.totalUnits)} Einh. (${escapeHtml(studentGroup.totalRides)} Termine)</div>
    </div>
  </div>

  <div class="summary-bar">
    <span class="sum-pill"><strong>Ü (Übung):</strong> ${escapeHtml(b.regular.units)} Einh.</span>
    <span class="sum-pill"><strong>ÜL (Überland):</strong> ${escapeHtml(b.overland.units)} Einh.</span>
    <span class="sum-pill"><strong>AB (Autobahn):</strong> ${escapeHtml(b.highway.units)} Einh.</span>
    <span class="sum-pill"><strong>NF (Nacht):</strong> ${escapeHtml(b.night.units)} Einh.</span>
    <span class="sum-pill"><strong>SF (Sonder):</strong> ${escapeHtml(b.specialClass.units)} Einh.</span>
    <span class="sum-pill"><strong>Ausfall (kostenpfl.):</strong> ${escapeHtml(b.cancelledBillable.units)} Einh.</span>
  </div>

  <table>
    <thead>
      <tr>
        <th class="num">#</th>
        <th>Datum</th>
        <th>Uhrzeit</th>
        <th class="num">Einheiten</th>
        <th>Kürzel</th>
        <th>Thema der Fahrstunde / Vermerk</th>
        <th>Fahrzeug</th>
        <th>Fahrlehrer</th>
        <th style="width:76px">Kürzel/Paraphe</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="9">Keine Einträge im gewählten Filter.</td></tr>'}
    </tbody>
  </table>

  <div class="signatures">
    <div class="sig-box">Ort, Datum · Unterschrift Fahrschüler / Erziehungsberechtigter</div>
    <div class="sig-box">Ort, Datum · Unterschrift Fahrlehrer / Fahrschule</div>
  </div>

  <script>
    window.addEventListener('load', () => {
      setTimeout(() => { window.print(); }, 150);
    });
  </script>
</body>
</html>`;
}

export function openStudentTrainingProofPrintView(params: {
  schoolName: string;
  studentGroup: BillingSyncStudentGroupDto;
  periodLabel?: string;
}): boolean {
  const html = buildStudentTrainingProofHtml(params);
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
