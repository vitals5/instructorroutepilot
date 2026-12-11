import { createHash } from 'node:crypto';
import type {
  LessonStatus,
  LicenseClass,
  RideCategory,
  RideTransmissionType,
  SignatureStatus,
  StudentTrainingProofB197Dto,
  StudentTrainingProofCategorySummaryDto,
  StudentTrainingProofDto,
  StudentTrainingProofRideDto,
  SupportedLanguage,
} from '../types.js';
import { computeStudentB197Progress } from './b197Progress.js';
import { getRequiredSpecialUnits } from './trainingRules.js';

export const MAX_SIGNATURE_DATA_LENGTH = 65_000;

const PNG_DATA_URL_RE = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;
const SVG_DATA_URL_RE = /^data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)$/;
const FORBIDDEN_SVG_PATTERN =
  /<\s*(script|foreignobject|iframe|object|embed|style|link|meta|animate|set)\b|javascript\s*:|data\s*:\s*text\/html|\bon[a-z]+\s*=|@import|\b(xlink:)?href\s*=/i;

export class SignatureLockedError extends Error {
  readonly statusCode = 409;
  readonly code = 'SIGNATURE_LOCKED';

  constructor(
    message = 'Diese Fahrstunde wurde bereits vom Fahrschüler quittiert. Bitte setzen Sie die Unterschrift bei Bedarf explizit zurück, bevor Sie Eckdaten oder Thema ändern.',
  ) {
    super(message);
    this.name = 'SignatureLockedError';
  }
}

export function isRideSigned(status?: SignatureStatus | null): boolean {
  return status === 'signed_in_car' || status === 'confirmed_via_portal';
}

export function validateSignatureDataUrl(
  raw: string | null | undefined,
): { ok: true; value: string } | { ok: false; error: string } {
  const value = String(raw ?? '').trim();
  if (!value || value.length < 40) {
    return { ok: false, error: 'Bitte eine gültige Unterschrift auf dem Signaturfeld leisten.' };
  }
  if (value.length > MAX_SIGNATURE_DATA_LENGTH) {
    return {
      ok: false,
      error: 'Die erfasste Signatur ist zu groß. Bitte erneut kürzer unterschreiben.',
    };
  }

  const pngMatch = PNG_DATA_URL_RE.exec(value);
  if (pngMatch) {
    try {
      const buf = Buffer.from(pngMatch[1], 'base64');
      if (
        buf.length < 32 ||
        buf[0] !== 0x89 ||
        buf[1] !== 0x50 ||
        buf[2] !== 0x4e ||
        buf[3] !== 0x47
      ) {
        return { ok: false, error: 'Ungültige PNG-Signaturdaten.' };
      }
      return { ok: true, value };
    } catch {
      return { ok: false, error: 'PNG-Signaturdaten konnten nicht dekodiert werden.' };
    }
  }

  const svgMatch = SVG_DATA_URL_RE.exec(value);
  if (svgMatch) {
    try {
      const svgText = Buffer.from(svgMatch[1], 'base64').toString('utf8');
      const lower = svgText.toLowerCase();
      if (!lower.includes('<svg') || (!lower.includes('<path') && !lower.includes('<polyline'))) {
        return {
          ok: false,
          error: 'Die SVG-Signatur enthält keine gültigen Strichdaten.',
        };
      }
      if (FORBIDDEN_SVG_PATTERN.test(svgText)) {
        return {
          ok: false,
          error: 'Die Signatur enthält unzulässige SVG-Inhalte.',
        };
      }
      return { ok: true, value };
    } catch {
      return { ok: false, error: 'SVG-Signaturdaten konnten nicht dekodiert werden.' };
    }
  }

  return {
    ok: false,
    error: 'Unterstützt werden ausschließlich kompakte PNG- oder SVG-Signaturdaten.',
  };
}

export function hashSignatureIp(ip: string | null | undefined): string | null {
  const clean = ip?.trim();
  if (!clean) return null;
  return createHash('sha256').update(`irp-sig-ip-v1:${clean}`).digest('hex').slice(0, 32);
}

export interface ProtectedSignedRideSnapshot {
  studentId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category: RideCategory;
  transmission: RideTransmissionType;
  lessonTopic: string | null;
  status: LessonStatus;
}

export function hasProtectedSignedFieldChanged(
  cur: ProtectedSignedRideSnapshot,
  next: ProtectedSignedRideSnapshot,
): boolean {
  const curTopic = cur.lessonTopic?.trim() || null;
  const nextTopic = next.lessonTopic?.trim() || null;
  return (
    cur.studentId !== next.studentId ||
    cur.date !== next.date ||
    cur.startTime !== next.startTime ||
    cur.endTime !== next.endTime ||
    cur.durationMin !== next.durationMin ||
    cur.category !== next.category ||
    cur.transmission !== next.transmission ||
    curTopic !== nextTopic ||
    next.status !== 'completed'
  );
}

function emptyCatMetric(requiredUnits: number | null): StudentTrainingProofCategorySummaryDto {
  return {
    ridesCount: 0,
    completedUnits: 0,
    requiredUnits,
    openUnits: requiredUnits,
  };
}

function isSpecialProofCategory(category: RideCategory): boolean {
  return (
    category === 'overland' ||
    category === 'highway' ||
    category === 'night' ||
    category === 'special_class'
  );
}

export function computeStudentTrainingProof(params: {
  school: { id: string; name: string; address: string };
  student: {
    id: string;
    fullName: string;
    shortCode: string | null;
    birthDate?: string | null;
    licenseClass: LicenseClass;
    primaryInstructorName: string | null;
    defaultBranchName: string | null;
    b197CertificateIssuedAt?: string | null;
    b197CertificateNumber?: string | null;
    preferredLanguage?: SupportedLanguage;
  };
  b197RequiredManualUnits?: number | null;
  b197RequiredManualMinutes?: number | null;
  b197CertificateIssuedAt?: string | null;
  b197CertificateNumber?: string | null;
  filters: {
    startDate: string | null;
    endDate: string | null;
    onlySpecialRides: boolean;
  };
  completedRides: StudentTrainingProofRideDto[];
  generatedAt?: string;
}): StudentTrainingProofDto {
  const allCompletedSorted = params.completedRides
    .slice()
    .sort((a, b) => `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`));

  const filteredRides = allCompletedSorted.filter((r) => {
    if (params.filters.startDate && r.date < params.filters.startDate) return false;
    if (params.filters.endDate && r.date > params.filters.endDate) return false;
    if (params.filters.onlySpecialRides && !isSpecialProofCategory(r.category)) return false;
    return true;
  });

  const reqSpecial = getRequiredSpecialUnits(params.student.licenseClass);
  const categories = {
    regular: emptyCatMetric(null),
    overland: emptyCatMetric(reqSpecial.overland),
    highway: emptyCatMetric(reqSpecial.highway),
    night: emptyCatMetric(reqSpecial.night),
    specialClass: emptyCatMetric(reqSpecial.specialClass > 0 ? reqSpecial.specialClass : null),
    practicalExam: emptyCatMetric(null),
  };

  let totalUnits = 0;
  let totalMinutes = 0;
  let signedRidesCount = 0;
  let unsignedRidesCount = 0;

  for (const r of filteredRides) {
    totalUnits += r.unitsCount;
    totalMinutes += r.durationMin;
    if (isRideSigned(r.signatureStatus)) {
      signedRidesCount += 1;
    } else {
      unsignedRidesCount += 1;
    }

    const bucket =
      r.category === 'overland'
        ? categories.overland
        : r.category === 'highway'
          ? categories.highway
          : r.category === 'night'
            ? categories.night
            : r.category === 'special_class'
              ? categories.specialClass
              : r.category === 'practical_exam'
                ? categories.practicalExam
                : categories.regular;
    bucket.ridesCount += 1;
    bucket.completedUnits += r.unitsCount;
  }

  for (const catMetric of Object.values(categories)) {
    if (catMetric.requiredUnits !== null) {
      catMetric.openUnits = Math.max(0, catMetric.requiredUnits - catMetric.completedUnits);
    }
  }

  const isB197 = params.student.licenseClass === 'B197';
  const requiredManualMinutes = isB197
    ? Math.max(
        45,
        Math.round(
          params.b197RequiredManualMinutes ??
            (params.b197RequiredManualUnits ?? 10) * 45,
        ),
      )
    : 450;

  const b197Summary = computeStudentB197Progress({
    licenseClass: params.student.licenseClass,
    requiredManualMinutes,
    b197CertificateIssuedAt:
      params.b197CertificateIssuedAt ?? params.student.b197CertificateIssuedAt ?? null,
    b197CertificateNumber:
      params.b197CertificateNumber ?? params.student.b197CertificateNumber ?? null,
    rides: allCompletedSorted.map((r) => ({
      id: r.id,
      date: r.date,
      startTime: r.startTime,
      durationMin: r.durationMin,
      category: r.category,
      status: 'completed',
      transmission: r.transmission,
      transmissionUsed: r.transmissionUsed ?? null,
      manualMinutes: r.manualMinutes ?? null,
      signatureStatus: r.signatureStatus,
      isB197TestDrive: Boolean(r.isB197TestDrive),
      b197TestDriveDurationMin: r.b197TestDriveDurationMin ?? null,
      b197TestDriveUrbanRuralConfirmed: Boolean(r.b197TestDriveUrbanRuralConfirmed),
      b197TestDrivePassed: Boolean(r.b197TestDrivePassed),
      instructorName: r.instructorName,
      vehicleCode: r.vehicleCode,
    })),
  });

  const requiredManualUnits = isB197 ? b197Summary.requiredUnits : 0;
  const completedManualUnits = isB197 ? b197Summary.completedManualUnits : 0;
  const signedManualUnits = isB197 ? b197Summary.signedManualUnits : 0;

  const b197ManualProof: StudentTrainingProofB197Dto = {
    applicable: isB197,
    requiredUnits: requiredManualUnits,
    requiredMinutes: isB197 ? b197Summary.requiredMinutes : 0,
    completedManualUnits,
    completedManualMinutes: b197Summary.completedManualMinutes,
    signedManualUnits,
    signedManualMinutes: b197Summary.signedManualMinutes,
    openManualUnits: b197Summary.missingManualUnits,
    missingManualMinutes: b197Summary.missingManualMinutes,
    fulfilled: isB197 ? b197Summary.manualRequirementFulfilled : false,
    testDriveStatus: b197Summary.testDriveStatus,
    testDrivePassedAt: b197Summary.testDrivePassedAt,
    testDriveRideId: b197Summary.testDriveRideId,
    testDriveDurationMin: b197Summary.testDriveDurationMin,
    testDriveUrbanRuralConfirmed: b197Summary.testDriveUrbanRuralConfirmed,
    testDriveInstructorName: b197Summary.testDriveInstructorName,
    testDriveVehicleCode: b197Summary.testDriveVehicleCode,
    testDriveSigned: b197Summary.testDriveSigned,
    certificateStatus: b197Summary.certificateStatus,
    certificateIssuedAt: b197Summary.certificateIssuedAt,
    certificateNumber: b197Summary.certificateNumber,
    readyForPracticalExam: isB197 ? b197Summary.readyForPracticalExam : true,
  };

  return {
    school: params.school,
    student: params.student,
    filters: params.filters,
    generatedAt: params.generatedAt ?? new Date().toISOString(),
    summary: {
      totalRides: filteredRides.length,
      totalUnits,
      totalMinutes,
      signedRidesCount,
      unsignedRidesCount,
      categories,
    },
    b197ManualProof,
    rides: filteredRides,
  };
}
