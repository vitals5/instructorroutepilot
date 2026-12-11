import type {
  RideCategory,
  SignatureStatus,
  StudentTrainingProofDto,
  SupportedLanguage,
} from '../types/api';
import { formatDateDe } from './dateUtils';
import { BILLING_CATEGORY_SHORT_CODES } from './billingSyncExport';
import { getBilingualTopicLine, translateRideCategory } from '../i18n/lessonTopicsI18n';
import { isRtlLanguage, SUPPORTED_LANGUAGE_META } from '../i18n/types';
import { downloadHtmlDocument, printHtmlDocument } from './printHtmlDocument';
import { LICENSE_CLASS_LABELS, RIDE_CATEGORY_LABELS } from './trainingRules';

export interface ComprehensiveTrainingProofPrintOptions {
  bilingualStudentLanguage?: SupportedLanguage | null;
}

export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeSignatureImageSrc(src: string | null | undefined): boolean {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  return (
    /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(trimmed) ||
    /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  );
}

export function formatSignatureStatusLabel(status?: SignatureStatus | null): string {
  if (status === 'signed_in_car') return 'Im Fahrzeug unterschrieben';
  if (status === 'confirmed_via_portal') return 'Über Schüler-Portal bestätigt';
  return 'Noch nicht quittiert';
}

function formatDateTimeDe(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

function formatTransmissionShort(tx: string): string {
  if (tx === 'manual') return 'Schalter';
  if (tx === 'automatic') return 'Automatik';
  if (tx === 'mixed') return 'Kombi';
  return '—';
}

function renderProofSignatureCell(
  signatureStatus: SignatureStatus,
  signedAt: string | null,
  studentSignatureData: string | null,
): string {
  const ts = formatDateTimeDe(signedAt);
  const safeImg = isSafeSignatureImageSrc(studentSignatureData);

  if (signatureStatus === 'signed_in_car') {
    if (safeImg && studentSignatureData) {
      return `
        <div class="sig-cell">
          <img class="sig-img" src="${studentSignatureData.trim()}" alt="Unterschrift Fahrschüler" />
          <div class="sig-meta">Fahrzeug${ts ? ` · ${escapeHtml(ts)}` : ''}</div>
        </div>`;
    }
    return `<div class="sig-badge sig-car">Im Fzg. quittiert${ts ? `<br/><span>${escapeHtml(ts)}</span>` : ''}</div>`;
  }

  if (signatureStatus === 'confirmed_via_portal') {
    if (safeImg && studentSignatureData) {
      return `
        <div class="sig-cell">
          <img class="sig-img" src="${studentSignatureData.trim()}" alt="Portal-Signatur" />
          <div class="sig-meta">Portal${ts ? ` · ${escapeHtml(ts)}` : ''}</div>
        </div>`;
    }
    return `<div class="sig-badge sig-portal">Portal bestätigt${ts ? `<br/><span>${escapeHtml(ts)}</span>` : ''}</div>`;
  }

  return '<div class="sig-unsigned">Offen</div>';
}

export function buildComprehensiveTrainingProofHtml(
  proof: StudentTrainingProofDto,
  options?: ComprehensiveTrainingProofPrintOptions,
): string {
  const bilingualLang =
    options?.bilingualStudentLanguage && options.bilingualStudentLanguage !== 'de'
      ? options.bilingualStudentLanguage
      : null;
  const bilingualDir = bilingualLang && isRtlLanguage(bilingualLang) ? 'rtl' : 'ltr';
  const bilingualMeta = bilingualLang ? SUPPORTED_LANGUAGE_META[bilingualLang] : null;
  const generatedLabel = formatDateDe(proof.generatedAt.slice(0, 10));
  const periodLabel =
    proof.filters.startDate && proof.filters.endDate
      ? `${formatDateDe(proof.filters.startDate)} – ${formatDateDe(proof.filters.endDate)}`
      : proof.filters.startDate
        ? `ab ${formatDateDe(proof.filters.startDate)}`
        : proof.filters.endDate
          ? `bis ${formatDateDe(proof.filters.endDate)}`
          : 'Gesamte Ausbildung';

  const catOrder: Array<{
    key: keyof StudentTrainingProofDto['summary']['categories'];
    cat: RideCategory;
    shortCode: string;
  }> = [
    { key: 'regular', cat: 'regular', shortCode: 'Ü' },
    { key: 'overland', cat: 'overland', shortCode: 'ÜL' },
    { key: 'highway', cat: 'highway', shortCode: 'AB' },
    { key: 'night', cat: 'night', shortCode: 'NF' },
    { key: 'specialClass', cat: 'special_class', shortCode: 'SF' },
    { key: 'practicalExam', cat: 'practical_exam', shortCode: 'PR' },
  ];

  const categoryRowsHtml = catOrder
    .map(({ key, cat, shortCode }) => {
      const m = proof.summary.categories[key];
      const catAid = bilingualLang ? translateRideCategory(cat, bilingualLang) : null;
      return `
      <tr>
        <td><span class="badge">${escapeHtml(shortCode)}</span> ${escapeHtml(RIDE_CATEGORY_LABELS[cat])}${
          catAid && catAid !== RIDE_CATEGORY_LABELS[cat]
            ? `<span class="bilingual-aid" dir="${bilingualDir}" lang="${escapeHtml(bilingualLang)}">${escapeHtml(catAid)}</span>`
            : ''
        }</td>
        <td class="num">${escapeHtml(m.ridesCount)}</td>
        <td class="num"><strong>${escapeHtml(m.completedUnits)}</strong></td>
        <td class="num">${m.requiredUnits !== null ? escapeHtml(m.requiredUnits) : '—'}</td>
        <td class="num">${m.openUnits !== null ? escapeHtml(m.openUnits) : '—'}</td>
      </tr>`;
    })
    .join('');

  const rideRowsHtml = proof.rides
    .map((r, idx) => {
      const code = BILLING_CATEGORY_SHORT_CODES[r.category] ?? 'Ü';
      const veh = r.secondaryVehicleCode
        ? `${r.vehicleCode} + ${r.secondaryVehicleCode}`
        : r.vehicleCode;
      const topicPair = bilingualLang
        ? getBilingualTopicLine(r.lessonTopic, bilingualLang, r.lessonTopicI18nKey)
        : { german: r.lessonTopic, translated: null };
      const germanTopic = topicPair.german || r.lessonTopic || '—';
      const topicAid =
        bilingualLang && topicPair.translated
          ? `<span class="bilingual-aid" dir="${bilingualDir}" lang="${escapeHtml(bilingualLang)}">${escapeHtml(topicPair.translated)}</span>`
          : '';
      return `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>${escapeHtml(formatDateDe(r.date))}</td>
        <td>${escapeHtml(`${r.startTime}–${r.endTime}`)}</td>
        <td class="num">${escapeHtml(r.unitsCount)} (${escapeHtml(r.durationMin)} Min.)</td>
        <td><span class="badge">${escapeHtml(code)}</span></td>
        <td><strong>${escapeHtml(veh)}</strong><br/><span class="muted">${escapeHtml(formatTransmissionShort(r.transmission))}</span></td>
        <td>${escapeHtml(germanTopic)}${topicAid}<br/><span class="muted">${escapeHtml(r.instructorName)}</span></td>
        <td class="sig-col">${renderProofSignatureCell(r.signatureStatus, r.signedAt, r.studentSignatureData)}</td>
      </tr>`;
    })
    .join('');

  const b197Html = proof.b197ManualProof.applicable
    ? `
    <div class="b197-box ${proof.b197ManualProof.fulfilled ? 'b197-ok' : 'b197-open'}">
      <div>
        <strong>Klasse B197 – Schaltwagen-Nachweis (§ 17b FahrschAusbO):</strong>
        <span>${escapeHtml(proof.b197ManualProof.completedManualUnits)} von ${escapeHtml(proof.b197ManualProof.requiredUnits)} Einheiten (à 45 Min.) auf Schaltfahrzeug absolviert (${escapeHtml(proof.b197ManualProof.signedManualUnits)} davon digital quittiert).</span>
      </div>
      <div class="b197-status">${
        proof.b197ManualProof.fulfilled
          ? 'Mindestumfang erfüllt ✓'
          : `Noch ${escapeHtml(proof.b197ManualProof.openManualUnits)} Einh. offen`
      }</div>
    </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="de" dir="ltr">
<head>
  <meta charset="utf-8" />
  <title>Ausbildungsnachweis – ${escapeHtml(proof.student.fullName)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 10.5px;
      line-height: 1.38;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f766e;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .header h1 { margin: 0 0 2px; font-size: 17px; color: #0f172a; }
    .muted { color: #64748b; font-size: 9.5px; }
    .bilingual-aid { display: block; font-size: 9px; color: #475569; margin-top: 1px; font-weight: 400; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
    }
    .meta-label { font-size: 8.5px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .meta-val { font-size: 11px; font-weight: 700; color: #0f172a; margin-top: 1px; }
    .b197-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
      font-size: 10px;
    }
    .b197-ok { border: 1px solid #10b981; background: #ecfdf5; color: #065f46; }
    .b197-open { border: 1px solid #f59e0b; background: #fffbeb; color: #92400e; }
    .b197-status { font-weight: 800; white-space: nowrap; }
    h2 { font-size: 11.5px; margin: 10px 0 5px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; break-inside: auto; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: middle; }
    th { background: #f1f5f9; font-size: 9.5px; font-weight: 700; color: #334155; }
    td.num, th.num { text-align: right; white-space: nowrap; }
    .badge {
      display: inline-block;
      border: 1px solid #0f766e;
      color: #0f766e;
      border-radius: 4px;
      padding: 1px 4px;
      font-weight: 700;
      font-size: 9px;
      margin-right: 3px;
    }
    td.sig-col { width: 128px; text-align: center; padding: 3px 4px; }
    .sig-cell { display: flex; flex-direction: column; align-items: center; gap: 1px; }
    .sig-img { max-width: 118px; max-height: 36px; object-fit: contain; display: block; }
    .sig-meta { font-size: 8px; color: #475569; }
    .sig-badge { font-size: 8.5px; font-weight: 700; border-radius: 4px; padding: 2px 4px; display: inline-block; }
    .sig-badge span { font-weight: 400; font-size: 8px; }
    .sig-car { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    .sig-portal { background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; }
    .sig-unsigned { color: #94a3b8; font-size: 9px; border-bottom: 1px dashed #cbd5e1; padding: 8px 0 2px; }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 28px;
      margin-top: 24px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sig-box { border-top: 1px solid #334155; padding-top: 5px; font-size: 9.5px; color: #475569; }
    @media print { .no-print { display: none !important; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Digitaler Ausbildungsnachweis</h1>
      <div><strong>${escapeHtml(proof.school.name)}</strong>${proof.school.address ? ` · ${escapeHtml(proof.school.address)}` : ''}</div>
      <div class="muted">Filter: ${escapeHtml(periodLabel)}${proof.filters.onlySpecialRides ? ' · Nur Pflicht-Sonderfahrten' : ''} · Quittiert: ${escapeHtml(proof.summary.signedRidesCount)} / ${escapeHtml(proof.summary.totalRides)} Fahrten</div>${
        bilingualLang && bilingualMeta
          ? `<div class="muted">Zweisprachige Lesehilfe: Deutsch (rechtsverbindlich) + <span dir="${bilingualDir}" lang="${escapeHtml(bilingualLang)}">${escapeHtml(bilingualMeta.nativeLabel)}</span></div>`
          : ''
      }
    </div>
    <div class="muted" style="text-align:right">
      Erstellt am ${escapeHtml(generatedLabel)}<br/>
      Fahrschulen RoutePilot
    </div>
  </div>

  <div class="meta-grid">
    <div>
      <div class="meta-label">Fahrschüler</div>
      <div class="meta-val">${escapeHtml(proof.student.fullName)}${proof.student.shortCode ? ` (${escapeHtml(proof.student.shortCode)})` : ''}</div>
    </div>
    <div>
      <div class="meta-label">Geburtsdatum</div>
      <div class="meta-val">${proof.student.birthDate ? escapeHtml(formatDateDe(proof.student.birthDate)) : '________________'}</div>
    </div>
    <div>
      <div class="meta-label">Führerscheinklasse</div>
      <div class="meta-val">${escapeHtml(LICENSE_CLASS_LABELS[proof.student.licenseClass] ?? proof.student.licenseClass)}</div>
    </div>
    <div>
      <div class="meta-label">Stamm-Fahrlehrer</div>
      <div class="meta-val">${escapeHtml(proof.student.primaryInstructorName || '—')}</div>
    </div>
    <div>
      <div class="meta-label">Filiale</div>
      <div class="meta-val">${escapeHtml(proof.student.defaultBranchName || '—')}</div>
    </div>
    <div>
      <div class="meta-label">Absolvierte Einheiten (Auswahl)</div>
      <div class="meta-val">${escapeHtml(proof.summary.totalUnits)} Einh. (${escapeHtml(proof.summary.totalMinutes)} Min.)</div>
    </div>
  </div>

  ${b197Html}

  <h2>Summen-Übersicht (Soll / Ist)</h2>
  <table>
    <thead>
      <tr>
        <th>Kategorie</th>
        <th class="num">Fahrten</th>
        <th class="num">Ist (Einheiten)</th>
        <th class="num">Soll (Pflicht)</th>
        <th class="num">Noch offen</th>
      </tr>
    </thead>
    <tbody>
      ${categoryRowsHtml}
    </tbody>
  </table>

  <h2>Chronologischer Einzel-Ausbildungsnachweis</h2>
  <table>
    <thead>
      <tr>
        <th class="num">#</th>
        <th>Datum</th>
        <th>Uhrzeit</th>
        <th class="num">Dauer / Einh.</th>
        <th>Kürzel</th>
        <th>Fahrzeug / Getriebe</th>
        <th>Thema &amp; Fahrlehrer</th>
        <th>Schüler-Unterschrift / Quittung</th>
      </tr>
    </thead>
    <tbody>
      ${rideRowsHtml || '<tr><td colspan="8">Keine absolvierten Fahrstunden im gewählten Filter vorhanden.</td></tr>'}
    </tbody>
  </table>

  <div class="signatures">
    <div class="sig-box">Ort, Datum · Unterschrift Fahrschüler / Erziehungsberechtigter</div>
    <div class="sig-box">Ort, Datum · Unterschrift Fahrlehrer / Fahrschulleitung</div>
  </div>
</body>
</html>`;
}

function buildSafeFilenameSlug(name: string): string {
  const ascii = name
    .replace(/ä/gi, 'ae')
    .replace(/ö/gi, 'oe')
    .replace(/ü/gi, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || 'fahrschueler';
}

export function openComprehensiveTrainingProofPrintView(
  proof: StudentTrainingProofDto,
  options?: ComprehensiveTrainingProofPrintOptions,
): boolean {
  const html = buildComprehensiveTrainingProofHtml(proof, options);
  return printHtmlDocument(html);
}

export function downloadComprehensiveTrainingProofHtml(
  proof: StudentTrainingProofDto,
  options?: ComprehensiveTrainingProofPrintOptions,
): boolean {
  const html = buildComprehensiveTrainingProofHtml(proof, options);
  const slug = buildSafeFilenameSlug(proof.student.fullName);
  const datePart = proof.generatedAt.slice(0, 10) || 'export';
  return downloadHtmlDocument(html, `ausbildungsnachweis-${slug}-${datePart}.html`);
}
