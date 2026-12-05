import { describe, expect, it } from 'vitest';
import {
  buildComprehensiveTrainingProofHtml,
  isSafeSignatureImageSrc,
} from '../domain/trainingProofExport';
import type { StudentTrainingProofDto } from '../types/api';

const SAMPLE_SVG_SIG = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 150"><path d="M10 80 L90 40"/></svg>',
  'utf8',
).toString('base64')}`;

function makeProofFixture(
  overrides: Partial<StudentTrainingProofDto> = {},
): StudentTrainingProofDto {
  return {
    school: {
      id: 'sch-1',
      name: 'Fahrschule <Nord> & Süd',
      address: 'Bahnhofstraße 12, 80335 München',
    },
    student: {
      id: 'stu-1',
      fullName: 'Lisa & Tom <Muster>',
      shortCode: 'LM-07',
      birthDate: null,
      licenseClass: 'B197',
      primaryInstructorName: 'Max Fahrlehrer',
      defaultBranchName: 'Hauptfiliale',
    },
    filters: {
      startDate: null,
      endDate: null,
      onlySpecialRides: false,
    },
    generatedAt: '2026-12-05T12:00:00.000Z',
    summary: {
      totalRides: 3,
      totalUnits: 6,
      totalMinutes: 270,
      signedRidesCount: 2,
      unsignedRidesCount: 1,
      categories: {
        regular: { ridesCount: 1, completedUnits: 2, requiredUnits: null, openUnits: null },
        overland: { ridesCount: 1, completedUnits: 2, requiredUnits: 5, openUnits: 3 },
        highway: { ridesCount: 1, completedUnits: 2, requiredUnits: 4, openUnits: 2 },
        night: { ridesCount: 0, completedUnits: 0, requiredUnits: 3, openUnits: 3 },
        specialClass: { ridesCount: 0, completedUnits: 0, requiredUnits: null, openUnits: null },
        practicalExam: { ridesCount: 0, completedUnits: 0, requiredUnits: null, openUnits: null },
      },
    },
    b197ManualProof: {
      applicable: true,
      requiredUnits: 10,
      completedManualUnits: 6,
      signedManualUnits: 4,
      openManualUnits: 4,
      fulfilled: false,
    },
    rides: [
      {
        id: 'r-1',
        date: '2026-12-01',
        startTime: '09:00',
        endTime: '10:30',
        durationMin: 90,
        unitsCount: 2,
        category: 'regular',
        transmission: 'manual',
        vehicleCode: 'M-SW 1',
        vehicleLabel: 'VW Golf Schalt',
        secondaryVehicleCode: null,
        instructorName: 'Max Fahrlehrer',
        lessonTopic: 'Anfahren & Schalten im Stadtverkehr',
        signatureStatus: 'signed_in_car',
        signedAt: '2026-12-01T10:32:00.000Z',
        studentSignatureData: SAMPLE_SVG_SIG,
      },
      {
        id: 'r-2',
        date: '2026-12-03',
        startTime: '14:00',
        endTime: '15:30',
        durationMin: 90,
        unitsCount: 2,
        category: 'overland',
        transmission: 'automatic',
        vehicleCode: 'M-EV 2',
        vehicleLabel: 'VW ID.3',
        secondaryVehicleCode: null,
        instructorName: 'Max Fahrlehrer',
        lessonTopic: 'Überland B12 & <Überholen>',
        signatureStatus: 'confirmed_via_portal',
        signedAt: '2026-12-03T18:10:00.000Z',
        studentSignatureData: null,
      },
      {
        id: 'r-3',
        date: '2026-12-04',
        startTime: '16:00',
        endTime: '17:30',
        durationMin: 90,
        unitsCount: 2,
        category: 'highway',
        transmission: 'automatic',
        vehicleCode: 'M-EV 2',
        vehicleLabel: 'VW ID.3',
        secondaryVehicleCode: null,
        instructorName: 'Max Fahrlehrer',
        lessonTopic: 'Autobahn A8',
        signatureStatus: 'unsigned',
        signedAt: null,
        studentSignatureData: null,
      },
    ],
    ...overrides,
  };
}

describe('trainingProofExport', () => {
  it('validates only safe base64 PNG/SVG signature image data URLs', () => {
    expect(isSafeSignatureImageSrc(SAMPLE_SVG_SIG)).toBe(true);
    expect(isSafeSignatureImageSrc('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==')).toBe(true);
    expect(isSafeSignatureImageSrc('javascript:alert(1)')).toBe(false);
    expect(isSafeSignatureImageSrc('https://example.com/sig.png')).toBe(false);
    expect(isSafeSignatureImageSrc('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
  });

  it('builds A4 portrait proof HTML with B197 manual counter, embedded signatures, portal stamps & XSS escaping', () => {
    const html = buildComprehensiveTrainingProofHtml(makeProofFixture());

    expect(html).toContain('@page { size: A4 portrait; margin: 12mm; }');
    expect(html).toContain('Fahrschule &lt;Nord&gt; &amp; Süd');
    expect(html).toContain('Lisa &amp; Tom &lt;Muster&gt;');
    expect(html).toContain('Klasse B197 – Schaltwagen-Nachweis (§ 17b FahrschAusbO)');
    expect(html).toContain('6 von 10 Einheiten (à 45 Min.) auf Schaltfahrzeug absolviert (4 davon digital quittiert).');
    expect(html).toContain('Noch 4 Einh. offen');
    expect(html).toContain('<img class="sig-img" src="data:image/svg+xml;base64,');
    expect(html).toContain('Portal bestätigt');
    expect(html).toContain('<div class="sig-unsigned">Offen</div>');
    expect(html).toContain('Überland B12 &amp; &lt;Überholen&gt;');
    expect(html).toContain('Unterschrift Fahrschüler / Erziehungsberechtigter');
    expect(html).toContain('Unterschrift Fahrlehrer / Fahrschulleitung');
  });
});
