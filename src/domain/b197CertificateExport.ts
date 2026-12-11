import type { RideTransmissionType, StudentTrainingProofDto } from '../types/api';
import { formatDateDe } from './dateUtils';
import { downloadHtmlDocument, printHtmlDocument } from './printHtmlDocument';
import { escapeHtml, isSafeSignatureImageSrc } from './trainingProofExport';

function buildSafeSlug(raw: string): string {
  const ascii = raw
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

function resolveEffectiveRideTransmission(ride: {
  transmission: RideTransmissionType;
  transmissionUsed?: RideTransmissionType | null;
}): RideTransmissionType {
  return ride.transmissionUsed ?? ride.transmission;
}

export function buildB197Anlage7CertificateHtml(proof: StudentTrainingProofDto): string {
  const b197 = proof.b197ManualProof;
  const generatedLabel = formatDateDe(proof.generatedAt.slice(0, 10));
  const issuedDateLabel = b197.certificateIssuedAt
    ? formatDateDe(b197.certificateIssuedAt.slice(0, 10))
    : generatedLabel;

  const manualRides = proof.rides.filter(
    (r) => r.category !== 'practical_exam' && resolveEffectiveRideTransmission(r) === 'manual',
  );
  const testDriveRide =
    (b197.testDriveRideId ? proof.rides.find((r) => r.id === b197.testDriveRideId) : undefined) ??
    manualRides.find((r) => r.isB197TestDrive && r.b197TestDrivePassed) ??
    null;

  const requiredMinutes = b197.requiredMinutes ?? b197.requiredUnits * 45;
  const completedMinutes =
    b197.completedManualMinutes ?? Math.round(b197.completedManualUnits * 45);
  const completedUnits = b197.completedManualUnits;

  const tdDateLabel = b197.testDrivePassedAt
    ? formatDateDe(b197.testDrivePassedAt.slice(0, 10))
    : testDriveRide
      ? formatDateDe(testDriveRide.date)
      : 'Noch offen';
  const tdDuration =
    b197.testDriveDurationMin ?? testDriveRide?.b197TestDriveDurationMin ?? null;
  const tdInstructor =
    b197.testDriveInstructorName ??
    testDriveRide?.instructorName ??
    proof.student.primaryInstructorName ??
    '—';
  const tdVehicle =
    b197.testDriveVehicleCode ?? testDriveRide?.vehicleCode ?? 'Schaltwagen';
  const tdSignatureData = testDriveRide?.studentSignatureData ?? null;
  const tdSignatureSafe = isSafeSignatureImageSrc(tdSignatureData);

  const manualRowsHtml = manualRides
    .map((r, idx) => {
      const mMin = r.manualMinutes ?? r.durationMin;
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(formatDateDe(r.date))}</td>
          <td>${escapeHtml(r.startTime)}–${escapeHtml(r.endTime)}</td>
          <td>${escapeHtml(String(mMin))} Min.</td>
          <td>${escapeHtml(r.vehicleCode)}</td>
          <td>${escapeHtml(r.instructorName)}</td>
          <td>${r.isB197TestDrive && r.b197TestDrivePassed ? '15-Min.-Testfahrt ✓' : escapeHtml(r.lessonTopic || 'Schaltwagen-Übung')}</td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <title>Ausbildungsbescheinigung Anlage 7 FeV (B197) – ${escapeHtml(proof.student.fullName)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; line-height: 1.42; }
    .header { border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; gap: 12px; }
    .title { font-size: 15px; font-weight: 800; color: #0f172a; margin: 0 0 3px 0; }
    .subtitle { font-size: 11px; color: #475569; margin: 0; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-weight: 700; font-size: 10px; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    .badge-warn { background: #fffbeb; color: #92400e; border-color: #fde68a; }
    .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; margin-bottom: 10px; background: #f8fafc; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .label { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; font-weight: 700; }
    .val { font-size: 12px; font-weight: 700; color: #0f172a; margin-top: 2px; }
    .check-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; }
    .legal { font-size: 10px; color: #334155; background: #ffffff; border: 1px dashed #94a3b8; border-radius: 6px; padding: 8px 10px; margin-top: 10px; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 26px; }
    .sig-line { border-top: 1px solid #475569; padding-top: 4px; font-size: 10px; color: #475569; text-align: center; }
    .sig-img { max-height: 44px; max-width: 170px; display: block; margin: 4px auto; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <p class="title">Ausbildungsbescheinigung gemäß Anlage 7 zur FeV</p>
      <p class="subtitle">Schlüsselzahl 197 (§ 17a FeV / § 17b FahrschAusbO) – Schaltkompetenz nach Automatikausbildung</p>
    </div>
    <div style="text-align:right;">
      <span class="badge ${b197.readyForPracticalExam ? '' : 'badge-warn'}">
        ${b197.certificateStatus === 'issued' ? `Ausgestellt · Nr. ${escapeHtml(b197.certificateNumber || 'B197')}` : b197.readyForPracticalExam ? 'Bereit zur Ausstellung' : 'Voraussetzungen unvollständig'}
      </span>
      <div style="font-size:10px; color:#64748b; margin-top:4px;">Datum: ${escapeHtml(issuedDateLabel)}</div>
    </div>
  </div>

  <div class="grid-2">
    <div class="box">
      <div class="label">Ausbildende Fahrschule</div>
      <div class="val">${escapeHtml(proof.school.name)}</div>
      <div style="color:#475569; margin-top:2px;">${escapeHtml(proof.school.address || '—')}</div>
      ${proof.student.defaultBranchName ? `<div style="color:#475569;">Filiale: ${escapeHtml(proof.student.defaultBranchName)}</div>` : ''}
    </div>
    <div class="box">
      <div class="label">Fahrschüler / Bewerber</div>
      <div class="val">${escapeHtml(proof.student.fullName)}</div>
      <div style="color:#475569; margin-top:2px;">
        Fahrerlaubnisklasse: <strong>${escapeHtml(proof.student.licenseClass)}</strong>
        ${proof.student.birthDate ? ` · Geb.: ${escapeHtml(formatDateDe(proof.student.birthDate))}` : ''}
      </div>
      <div style="color:#475569;">Stamm-Fahrlehrer: ${escapeHtml(proof.student.primaryInstructorName || '—')}</div>
    </div>
  </div>

  <div class="box">
    <div class="label">Nachweis gemäß § 17a FeV (Schaltwagen-Mindestanforderung & Testfahrt)</div>
    <div class="check-row">
      <span>${b197.fulfilled ? '☑' : '☐'}</span>
      <span>
        Mindestens 10 Fahrstunden à 45 Min. (${escapeHtml(String(requiredMinutes))} Min.) auf einem Fahrzeug mit Schaltgetriebe absolviert:
        <strong>${escapeHtml(String(completedUnits))} / ${escapeHtml(String(b197.requiredUnits))} Einheiten (${escapeHtml(String(completedMinutes))} / ${escapeHtml(String(requiredMinutes))} Min.)</strong>
      </span>
    </div>
    <div class="check-row">
      <span>${b197.testDriveStatus === 'passed' ? '☑' : '☐'}</span>
      <span>
        Erfolgreiche Testfahrt von mindestens 15 Minuten (innerorts und außerorts) auf einem Schaltwagen:
        <strong>${b197.testDriveStatus === 'passed' ? `Bestanden am ${escapeHtml(tdDateLabel)}${tdDuration ? ` (${escapeHtml(String(tdDuration))} Min.)` : ''} · Fzg.: ${escapeHtml(tdVehicle)} · Fahrlehrer: ${escapeHtml(tdInstructor)}` : 'Noch offen'}</strong>
      </span>
    </div>
  </div>

  <div style="margin-top:8px;">
    <div class="label">Dokumentierte Schaltwagen-Ausbildungsfahrten (${manualRides.length})</div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Datum</th>
          <th>Uhrzeit</th>
          <th>Schaltzeit</th>
          <th>Fahrzeug</th>
          <th>Fahrlehrer</th>
          <th>Inhalt / Vermerk</th>
        </tr>
      </thead>
      <tbody>
        ${manualRowsHtml || '<tr><td colspan="7" style="text-align:center;color:#64748b;">Keine abgeschlossenen Schaltwagenfahrten dokumentiert.</td></tr>'}
      </tbody>
    </table>
  </div>

  <div class="legal">
    Hiermit wird bestätigt, dass der oben genannte Bewerber / die oben genannte Bewerberin im Rahmen der praktischen Ausbildung befähigt ist, Fahrzeuge mit Schaltgetriebe sicher, verantwortungsvoll und umweltbewusst zu führen (§ 17a FeV).
    ${b197.certificateNumber ? ` Bescheinigungsnummer: <strong>${escapeHtml(b197.certificateNumber)}</strong>.` : ''}
  </div>

  <div class="sigs">
    <div>
      <div style="min-height:48px; display:flex; align-items:flex-end; justify-content:center;">
        ${tdSignatureSafe && tdSignatureData ? `<img class="sig-img" src="${tdSignatureData.trim()}" alt="Unterschrift Fahrschüler" />` : ''}
      </div>
      <div class="sig-line">Ort, Datum · Unterschrift Fahrschüler (${escapeHtml(proof.student.fullName)})</div>
    </div>
    <div>
      <div style="min-height:48px;"></div>
      <div class="sig-line">Ort, Datum · Stempel &amp; Unterschrift Fahrschulinhaber / Fahrlehrer (${escapeHtml(tdInstructor)})</div>
    </div>
  </div>
</body>
</html>`;
}

export function openB197CertificatePrintView(proof: StudentTrainingProofDto): boolean {
  return printHtmlDocument(buildB197Anlage7CertificateHtml(proof));
}

export function downloadB197CertificateHtml(proof: StudentTrainingProofDto): boolean {
  const slug = buildSafeSlug(proof.student.fullName);
  const datePart = (proof.b197ManualProof.certificateIssuedAt ?? proof.generatedAt).slice(0, 10) || 'export';
  return downloadHtmlDocument(
    buildB197Anlage7CertificateHtml(proof),
    `b197-anlage7-${slug}-${datePart}.html`,
  );
}
