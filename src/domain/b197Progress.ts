import type {
  B197ExamGuardMode,
  B197ProgressSummaryDto,
  DrivingSchoolDto,
  LicenseClass,
  RideCategory,
  RideTransmissionType,
  SignatureStatus,
} from '../types/api';

export const DEFAULT_B197_REQUIRED_MINUTES = 450;

export interface B197ProgressRideInput {
  id: string;
  date: string;
  startTime: string;
  durationMin: number;
  category?: RideCategory | string | null;
  status?: string | null;
  transmission: RideTransmissionType;
  transmissionUsed?: RideTransmissionType | null;
  manualMinutes?: number | null;
  signatureStatus?: SignatureStatus | null;
  isB197TestDrive?: boolean;
  b197TestDriveDurationMin?: number | null;
  b197TestDriveUrbanRuralConfirmed?: boolean;
  b197TestDrivePassed?: boolean;
  instructorName?: string | null;
  vehicleCode?: string | null;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function isSignedB197Ride(status?: SignatureStatus | null): boolean {
  return status === 'signed_in_car' || status === 'confirmed_via_portal';
}

export function resolveB197GuardConfig(
  school?: Pick<DrivingSchoolDto, 'b197ExamGuardMode' | 'b197RequiredManualMinutes'> | null,
): { mode: B197ExamGuardMode; requiredManualMinutes: number } {
  const modeRaw = school?.b197ExamGuardMode;
  const mode: B197ExamGuardMode =
    modeRaw === 'strict_block' || modeRaw === 'warn_confirm' || modeRaw === 'warn_only'
      ? modeRaw
      : 'warn_only';
  const rawMin = Number(school?.b197RequiredManualMinutes ?? DEFAULT_B197_REQUIRED_MINUTES);
  const requiredManualMinutes =
    Number.isFinite(rawMin) && rawMin >= 45
      ? Math.min(1800, Math.round(rawMin))
      : DEFAULT_B197_REQUIRED_MINUTES;
  return { mode, requiredManualMinutes };
}

export function computeRideManualMinutesContribution(ride: B197ProgressRideInput): number {
  if ((ride.category ?? 'regular') === 'practical_exam') return 0;
  if (ride.status && ride.status !== 'completed') return 0;
  const effectiveTx = ride.transmissionUsed ?? ride.transmission;
  if (typeof ride.manualMinutes === 'number' && Number.isFinite(ride.manualMinutes)) {
    return Math.max(0, Math.round(ride.manualMinutes));
  }
  return effectiveTx === 'manual' ? Math.max(0, Math.round(ride.durationMin || 0)) : 0;
}

export function computeStudentB197Progress(params: {
  licenseClass: LicenseClass;
  rides: B197ProgressRideInput[];
  b197CertificateIssuedAt?: string | null;
  b197CertificateNumber?: string | null;
  requiredManualMinutes?: number;
}): B197ProgressSummaryDto {
  const requiredMinutes = Math.max(
    45,
    Math.round(params.requiredManualMinutes ?? DEFAULT_B197_REQUIRED_MINUTES),
  );
  const requiredUnits = Math.max(1, Math.round((requiredMinutes / 45) * 10) / 10);

  if (params.licenseClass !== 'B197') {
    return {
      applicable: false,
      requiredMinutes,
      requiredUnits,
      completedManualMinutes: 0,
      completedManualUnits: 0,
      signedManualMinutes: 0,
      signedManualUnits: 0,
      missingManualMinutes: 0,
      missingManualUnits: 0,
      manualRequirementFulfilled: true,
      testDriveStatus: 'open',
      testDrivePassedAt: null,
      testDriveRideId: null,
      testDriveDurationMin: null,
      testDriveUrbanRuralConfirmed: false,
      testDriveInstructorName: null,
      testDriveVehicleCode: null,
      testDriveSigned: false,
      certificateStatus: 'not_ready',
      certificateIssuedAt: null,
      certificateNumber: null,
      readyForPracticalExam: true,
    };
  }

  const completedRides = params.rides
    .filter((r) => (!r.status || r.status === 'completed') && (r.category ?? 'regular') !== 'practical_exam')
    .slice()
    .sort((a, b) => `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`));

  let completedManualMinutes = 0;
  let signedManualMinutes = 0;
  let passedTestDrive: B197ProgressRideInput | null = null;

  for (const r of completedRides) {
    const manualMin = computeRideManualMinutesContribution(r);
    completedManualMinutes += manualMin;
    const signed = isSignedB197Ride(r.signatureStatus);
    if (signed) {
      signedManualMinutes += manualMin;
    }

    const effectiveTx = r.transmissionUsed ?? r.transmission;
    const tdDur = r.b197TestDriveDurationMin ?? r.durationMin;
    if (
      r.isB197TestDrive &&
      r.b197TestDrivePassed &&
      effectiveTx === 'manual' &&
      tdDur >= 15 &&
      r.b197TestDriveUrbanRuralConfirmed &&
      signed
    ) {
      passedTestDrive = r;
    }
  }

  const completedManualUnits = round1(completedManualMinutes / 45);
  const signedManualUnits = round1(signedManualMinutes / 45);
  const missingManualMinutes = Math.max(0, requiredMinutes - completedManualMinutes);
  const missingManualUnits = round1(missingManualMinutes / 45);
  const manualRequirementFulfilled = completedManualMinutes >= requiredMinutes;

  const testDriveStatus: 'open' | 'passed' = passedTestDrive ? 'passed' : 'open';
  const readyForPracticalExam = manualRequirementFulfilled && testDriveStatus === 'passed';
  const certIssuedAt = params.b197CertificateIssuedAt ?? null;
  const certificateStatus: 'not_ready' | 'ready_to_print' | 'issued' = certIssuedAt
    ? 'issued'
    : readyForPracticalExam
      ? 'ready_to_print'
      : 'not_ready';

  return {
    applicable: true,
    requiredMinutes,
    requiredUnits,
    completedManualMinutes,
    completedManualUnits,
    signedManualMinutes,
    signedManualUnits,
    missingManualMinutes,
    missingManualUnits,
    manualRequirementFulfilled,
    testDriveStatus,
    testDrivePassedAt: passedTestDrive?.date ?? null,
    testDriveRideId: passedTestDrive?.id ?? null,
    testDriveDurationMin: passedTestDrive
      ? passedTestDrive.b197TestDriveDurationMin ?? passedTestDrive.durationMin
      : null,
    testDriveUrbanRuralConfirmed: Boolean(passedTestDrive?.b197TestDriveUrbanRuralConfirmed),
    testDriveInstructorName: passedTestDrive?.instructorName ?? null,
    testDriveVehicleCode: passedTestDrive?.vehicleCode ?? null,
    testDriveSigned: Boolean(passedTestDrive),
    certificateStatus,
    certificateIssuedAt: certIssuedAt,
    certificateNumber: params.b197CertificateNumber ?? null,
    readyForPracticalExam,
  };
}

export function validateB197TestDriveEligibility(params: {
  priorManualMinutes: number;
  currentRideManualMinutes: number;
  testDriveDurationMin: number;
  urbanRuralConfirmed: boolean;
  effectiveTransmission: RideTransmissionType;
  isSigned?: boolean;
  requiredManualMinutes?: number;
}): { ok: true } | { ok: false; error: string } {
  const reqMin = Math.max(
    45,
    Math.round(params.requiredManualMinutes ?? DEFAULT_B197_REQUIRED_MINUTES),
  );
  if (params.effectiveTransmission !== 'manual') {
    return {
      ok: false,
      error: 'Die B197-Testfahrt (§ 17a FeV) muss auf einem Schaltwagen absolviert werden.',
    };
  }
  if (!Number.isFinite(params.testDriveDurationMin) || params.testDriveDurationMin < 15) {
    return {
      ok: false,
      error: 'Die B197-Testfahrt muss mindestens 15 Minuten dauern.',
    };
  }
  if (!params.urbanRuralConfirmed) {
    return {
      ok: false,
      error:
        'Für die B197-Testfahrt muss bestätigt werden, dass innerorts und außerorts gefahren wurde.',
    };
  }
  if (params.isSigned === false) {
    return {
      ok: false,
      error: 'Die B197-Testfahrt muss digital vom Fahrschüler quittiert werden.',
    };
  }
  const totalAfter = Math.max(0, params.priorManualMinutes) + Math.max(0, params.currentRideManualMinutes);
  if (totalAfter < reqMin) {
    const missing = reqMin - totalAfter;
    return {
      ok: false,
      error: `B197-Testfahrt noch nicht abschließbar: Bisher ${totalAfter} Min. statt mindestens ${reqMin} Schalt-Minuten (${Math.round((reqMin / 45) * 10) / 10} Einheiten) absolviert — es fehlen noch ${missing} Min.`,
    };
  }
  return { ok: true };
}
