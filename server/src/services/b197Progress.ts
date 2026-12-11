import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  B197ExamGuardMode,
  B197ProgressSummaryDto,
  DrivingSchoolDto,
  LicenseClass,
  RideCategory,
  RideTransmissionType,
  SignatureStatus,
} from '../types.js';
import { normalizePgTime } from './dateUtils.js';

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
  const requiredUnits = round1(requiredMinutes / 45);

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
    .filter(
      (r) => (!r.status || r.status === 'completed') && (r.category ?? 'regular') !== 'practical_exam',
    )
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

export function validateB197TestDriveAttempt(params: {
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
      error: `B197-Testfahrt noch nicht abschließbar: Bisher ${totalAfter} Min. statt mindestens ${reqMin} Schalt-Minuten (${round1(reqMin / 45)} Einheiten) absolviert — es fehlen noch ${missing} Min.`,
    };
  }
  return { ok: true };
}

export interface B197ExamReadinessCandidateDetail {
  studentId: string;
  studentName: string;
  missingManualMinutes: number;
  missingManualUnits: number;
  missingTestDrive: boolean;
  completedManualMinutes: number;
  requiredMinutes: number;
  warningMessage: string;
}

export interface B197ExamReadinessErrorDetails {
  guardMode: B197ExamGuardMode;
  canOverrideWithConfirmation: boolean;
  studentId: string;
  studentName: string;
  missingManualMinutes: number;
  missingManualUnits: number;
  missingTestDrive: boolean;
  completedManualMinutes: number;
  requiredMinutes: number;
  incompleteCandidates?: B197ExamReadinessCandidateDetail[];
}

export class B197ExamReadinessError extends Error {
  readonly statusCode = 422;
  readonly code = 'B197_EXAM_READINESS_INCOMPLETE';
  readonly details: B197ExamReadinessErrorDetails;

  constructor(message: string, details: B197ExamReadinessErrorDetails) {
    super(message);
    this.name = 'B197ExamReadinessError';
    this.details = details;
  }
}

export interface B197ExamReadinessEvaluation {
  incomplete: boolean;
  blocked: boolean;
  canOverrideWithConfirmation: boolean;
  overrideConfirmed: boolean;
  guardMode: B197ExamGuardMode;
  warningMessage: string | null;
  missingManualMinutes: number;
  missingManualUnits: number;
  missingTestDrive: boolean;
}

export function evaluateB197ExamReadinessGuard(params: {
  studentName: string;
  licenseClass: LicenseClass;
  progress: B197ProgressSummaryDto;
  guardMode: B197ExamGuardMode;
  confirmOverride?: boolean;
  overrideReason?: string | null;
}): B197ExamReadinessEvaluation {
  if (params.licenseClass !== 'B197' || params.progress.readyForPracticalExam) {
    return {
      incomplete: false,
      blocked: false,
      canOverrideWithConfirmation: false,
      overrideConfirmed: false,
      guardMode: params.guardMode,
      warningMessage: null,
      missingManualMinutes: 0,
      missingManualUnits: 0,
      missingTestDrive: false,
    };
  }

  const missingManualMinutes = params.progress.missingManualMinutes;
  const missingManualUnits = params.progress.missingManualUnits;
  const missingTestDrive = params.progress.testDriveStatus !== 'passed';

  const parts: string[] = [];
  if (missingManualMinutes > 0) {
    parts.push(
      `nur ${params.progress.completedManualUnits} von ${params.progress.requiredUnits} Schalt-Einheiten (${params.progress.completedManualMinutes}/${params.progress.requiredMinutes} Min., es fehlen noch ${missingManualMinutes} Minuten)`,
    );
  }
  if (missingTestDrive) {
    parts.push('die 15-Min.-Testfahrt (Innerorts + Außerorts, quittiert) steht noch aus');
  }
  const warningMessage = `B197-Prüfungsreife unvollständig (§ 17a FeV / ${params.studentName}): ${parts.join(' und ')}.`;

  if (params.guardMode === 'strict_block') {
    return {
      incomplete: true,
      blocked: true,
      canOverrideWithConfirmation: false,
      overrideConfirmed: false,
      guardMode: params.guardMode,
      warningMessage,
      missingManualMinutes,
      missingManualUnits,
      missingTestDrive,
    };
  }

  if (params.guardMode === 'warn_confirm') {
    const cleanReason = (params.overrideReason ?? '').trim();
    const overrideConfirmed = Boolean(params.confirmOverride) && cleanReason.length >= 5;
    return {
      incomplete: true,
      blocked: !overrideConfirmed,
      canOverrideWithConfirmation: true,
      overrideConfirmed,
      guardMode: params.guardMode,
      warningMessage,
      missingManualMinutes,
      missingManualUnits,
      missingTestDrive,
    };
  }

  return {
    incomplete: true,
    blocked: false,
    canOverrideWithConfirmation: false,
    overrideConfirmed: false,
    guardMode: params.guardMode,
    warningMessage,
    missingManualMinutes,
    missingManualUnits,
    missingTestDrive,
  };
}

export async function loadStudentB197ProgressFromDb(params: {
  schoolId: string;
  studentId: string;
  db?: pg.Pool | pg.PoolClient;
}): Promise<B197ProgressSummaryDto | null> {
  const db = params.db ?? getPool();
  const stuRes = await db
    .query<{
      id: string;
      license_class: LicenseClass;
      b197_certificate_issued_at?: Date | string | null;
      b197_certificate_number?: string | null;
    }>(
      `SELECT id, license_class, b197_certificate_issued_at, b197_certificate_number
         FROM users
        WHERE id = $1
          AND (school_id = $2 OR instructor_id = $2)
          AND role = 'student'
        LIMIT 1`,
      [params.studentId, params.schoolId],
    )
    .catch(async () =>
      db.query<{ id: string; license_class: LicenseClass }>(
        `SELECT id, license_class FROM users WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student' LIMIT 1`,
        [params.studentId, params.schoolId],
      ),
    );
  const stu = stuRes.rows[0];
  if (!stu) return null;

  const schoolRes = await db
    .query<{ b197_required_manual_minutes?: number | null }>(
      `SELECT b197_required_manual_minutes FROM driving_schools WHERE id = $1 LIMIT 1`,
      [params.schoolId],
    )
    .catch(() => ({ rows: [] as Array<{ b197_required_manual_minutes?: number | null }> }));
  const reqMinutes = Number(
    schoolRes.rows[0]?.b197_required_manual_minutes ?? DEFAULT_B197_REQUIRED_MINUTES,
  );

  const ridesRes = await db
    .query<{
      id: string;
      lesson_date: string;
      start_time: string;
      duration_min: number;
      category: RideCategory | null;
      status: string;
      transmission: RideTransmissionType;
      transmission_used?: RideTransmissionType | null;
      manual_minutes?: number | null;
      signature_status?: SignatureStatus | null;
      is_b197_test_drive?: boolean | null;
      b197_test_drive_duration_min?: number | null;
      b197_test_drive_urban_rural_confirmed?: boolean | null;
      b197_test_drive_passed?: boolean | null;
      instructor_name?: string | null;
      vehicle_code?: string | null;
    }>(
      `SELECT pr.id, to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              pr.start_time, pr.duration_min, pr.category, pr.status, pr.transmission,
              pr.transmission_used, pr.manual_minutes,
              COALESCE(pr.signature_status, 'unsigned') AS signature_status,
              COALESCE(pr.is_b197_test_drive, FALSE) AS is_b197_test_drive,
              pr.b197_test_drive_duration_min,
              COALESCE(pr.b197_test_drive_urban_rural_confirmed, FALSE) AS b197_test_drive_urban_rural_confirmed,
              COALESCE(pr.b197_test_drive_passed, FALSE) AS b197_test_drive_passed,
              inst.full_name AS instructor_name,
              v.code AS vehicle_code
         FROM planned_rides pr
         LEFT JOIN users inst ON inst.id = pr.instructor_id
         LEFT JOIN vehicles v ON v.id = pr.vehicle_id
        WHERE pr.student_id = $1
          AND (pr.school_id = $2 OR (pr.school_id IS NULL AND pr.instructor_id = $2))
          AND pr.status = 'completed'
        ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
      [params.studentId, params.schoolId],
    )
    .catch(async () =>
      db.query<{
        id: string;
        lesson_date: string;
        start_time: string;
        duration_min: number;
        category: RideCategory | null;
        status: string;
        transmission: RideTransmissionType;
        signature_status?: SignatureStatus | null;
        instructor_name?: string | null;
        vehicle_code?: string | null;
      }>(
        `SELECT pr.id, to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                pr.start_time, pr.duration_min, pr.category, pr.status, pr.transmission,
                COALESCE(pr.signature_status, 'unsigned') AS signature_status,
                inst.full_name AS instructor_name,
                v.code AS vehicle_code
           FROM planned_rides pr
           LEFT JOIN users inst ON inst.id = pr.instructor_id
           LEFT JOIN vehicles v ON v.id = pr.vehicle_id
          WHERE pr.student_id = $1
            AND (pr.school_id = $2 OR (pr.school_id IS NULL AND pr.instructor_id = $2))
            AND pr.status = 'completed'
          ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
        [params.studentId, params.schoolId],
      ),
    );

  const certRow = stu as {
    b197_certificate_issued_at?: Date | string | null;
    b197_certificate_number?: string | null;
  };
  return computeStudentB197Progress({
    licenseClass: stu.license_class,
    requiredManualMinutes: reqMinutes,
    b197CertificateIssuedAt: certRow.b197_certificate_issued_at
      ? new Date(String(certRow.b197_certificate_issued_at)).toISOString()
      : null,
    b197CertificateNumber: certRow.b197_certificate_number ?? null,
    rides: ridesRes.rows.map((r) => {
      const ext = r as {
        transmission_used?: RideTransmissionType | null;
        manual_minutes?: number | null;
        is_b197_test_drive?: boolean | null;
        b197_test_drive_duration_min?: number | null;
        b197_test_drive_urban_rural_confirmed?: boolean | null;
        b197_test_drive_passed?: boolean | null;
      };
      return {
        id: r.id,
        date: String(r.lesson_date).slice(0, 10),
        startTime: normalizePgTime(String(r.start_time)),
        durationMin: Number(r.duration_min ?? 0),
        category: r.category,
        status: r.status,
        transmission: r.transmission,
        transmissionUsed: ext.transmission_used ?? null,
        manualMinutes: ext.manual_minutes ?? null,
        signatureStatus: r.signature_status ?? 'unsigned',
        isB197TestDrive: Boolean(ext.is_b197_test_drive),
        b197TestDriveDurationMin: ext.b197_test_drive_duration_min ?? null,
        b197TestDriveUrbanRuralConfirmed: Boolean(ext.b197_test_drive_urban_rural_confirmed),
        b197TestDrivePassed: Boolean(ext.b197_test_drive_passed),
        instructorName: r.instructor_name ?? null,
        vehicleCode: r.vehicle_code ?? null,
      };
    }),
  });
}
