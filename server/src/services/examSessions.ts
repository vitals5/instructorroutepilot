import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  ExamSessionDto,
  ExamSessionSlotRideDto,
  ExamVehicleWarningDto,
  LessonStatus,
  LicenseClass,
  PracticalExamStatus,
  StudentDto,
  TransmissionType,
  VehicleDto,
  VehicleType,
} from '../types.js';
import {
  addDays,
  formatDateDe,
  minutesToTime,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
} from './dateUtils.js';
import { isMotorcycleLicenseClass } from './vehicles.js';

export const WARM_UP_DEFAULT_TOPIC = 'Aufwärmfahrt vor praktischer Prüfung';
export const EXAM_DEFAULT_TOPIC = 'Praktische Prüfung (TÜV/DEKRA)';

/**
 * Default practical exam duration in minutes per license class.
 */
export function getDefaultExamDurationMin(licenseClass: LicenseClass): number {
  switch (licenseClass) {
    case 'A':
    case 'A2':
      return 70;
    case 'AM':
      return 30;
    case 'B':
    case 'B197':
    case 'B78':
    case 'BE':
    case 'A1':
    default:
      return 55;
  }
}

export interface ExamVehicleComplianceCandidateInput {
  student: Pick<
    StudentDto,
    | 'id'
    | 'fullName'
    | 'licenseClass'
    | 'practicalExamStatus'
    | 'practicalExamFailedAt'
    | 'completedRegularUnits'
  > &
    Partial<Pick<StudentDto, 'theoryExamPassed' | 'examReadinessApproved'>>;
  includeWarmUp: boolean;
  warmUpDurationMin?: number;
  /** Completed + already scheduled manual non-exam units on/before examDate */
  existingManualUnitsCompletedAndPlanned?: number;
  /** Explicitly evaluated B197 15-Min.-Testfahrt status (passed vs missing) */
  testDrivePassed?: boolean;
}

/**
 * Evaluates student milestone readiness warnings for scheduling a practical exam (non-blocking).
 */
export function evaluateExamMilestoneWarnings(
  student: Pick<StudentDto, 'id' | 'fullName'> &
    Partial<Pick<StudentDto, 'theoryExamPassed' | 'examReadinessApproved'>>,
): ExamVehicleWarningDto[] {
  const warnings: ExamVehicleWarningDto[] = [];
  if (student.theoryExamPassed === false) {
    warnings.push({
      studentId: student.id,
      studentName: student.fullName,
      code: 'THEORY_EXAM_NOT_PASSED',
      severity: 'warning',
      message: `${student.fullName}: Theorieprüfung ist noch nicht als bestanden vermerkt.`,
    });
  }
  if (student.examReadinessApproved === false) {
    warnings.push({
      studentId: student.id,
      studentName: student.fullName,
      code: 'EXAM_READINESS_NOT_APPROVED',
      severity: 'warning',
      message: `${student.fullName}: Ausbildungsstand / Prüfungsreife noch nicht freigegeben.`,
    });
  }
  return warnings;
}

/**
 * Evaluates license-class, B197 manual-unit, trailer/motorcycle, and 14-day retake cooldown compliance.
 */
export function evaluateExamVehicleCompliance(params: {
  candidates: ExamVehicleComplianceCandidateInput[];
  vehicle: Pick<VehicleDto, 'id' | 'code' | 'label' | 'vehicleType' | 'transmission'>;
  secondaryVehicle?: Pick<VehicleDto, 'id' | 'code' | 'label' | 'vehicleType'> | null;
  examDate: string;
  b197RequiredManualUnits?: number;
  defaultLessonDurationMin?: number;
}): ExamVehicleWarningDto[] {
  const warnings: ExamVehicleWarningDto[] = [];
  const requiredB197Units = Math.max(1, params.b197RequiredManualUnits ?? 10);
  const unitMin = Math.max(30, params.defaultLessonDurationMin ?? 45);
  const isVehicleAutomatic =
    params.vehicle.transmission === 'automatic' || params.vehicle.vehicleType === 'car_automatic';
  const isVehicleManual =
    params.vehicle.transmission === 'manual' && params.vehicle.vehicleType !== 'car_automatic';
  const hasTrailer = params.secondaryVehicle?.vehicleType === 'trailer';

  for (const c of params.candidates) {
    const stu = c.student;

    if (stu.licenseClass === 'B' && isVehicleAutomatic) {
      warnings.push({
        studentId: stu.id,
        studentName: stu.fullName,
        code: 'B_ON_AUTOMATIC',
        severity: 'warning',
        message: `${stu.fullName} (Klasse B Schaltwagen) ist auf dem Automatikfahrzeug ${params.vehicle.code} eingetragen — bei Prüfung auf Automatik würde Schlüsselzahl B78 (Automatikbeschränkung) vermerkt.`,
      });
    }

    if (stu.licenseClass === 'B197') {
      const existingUnits = Math.max(0, c.existingManualUnitsCompletedAndPlanned ?? 0);
      const warmUpUnits =
        c.includeWarmUp && isVehicleManual
          ? Math.max(1, Math.round((c.warmUpDurationMin ?? 45) / unitMin))
          : 0;
      const totalManual = existingUnits + warmUpUnits;
      if (totalManual < requiredB197Units) {
        warnings.push({
          studentId: stu.id,
          studentName: stu.fullName,
          code: 'B197_MANUAL_UNITS_INSUFFICIENT',
          severity: 'warning',
          message: `${stu.fullName} (B197): Bisher nur ${totalManual} von ${requiredB197Units} vorgeschriebenen Schaltwagen-Einheiten absolviert bzw. bis zum Prüfungstag eingeplant (§ 17b FahrschAusbO).`,
        });
      }
      if (c.testDrivePassed === false) {
        warnings.push({
          studentId: stu.id,
          studentName: stu.fullName,
          code: 'B197_TEST_DRIVE_MISSING',
          severity: 'warning',
          message: `${stu.fullName} (B197): Die quittierte 15-Min.-Testfahrt (§ 17a FeV, innerorts + außerorts) steht noch aus.`,
        });
      }
    }

    if (stu.licenseClass === 'BE' && !hasTrailer) {
      warnings.push({
        studentId: stu.id,
        studentName: stu.fullName,
        code: 'BE_TRAILER_MISSING',
        severity: 'warning',
        message: `${stu.fullName} (Klasse BE): Es ist kein Anhänger als Zweitfahrzeug/Gespann für den Prüfungstag ausgewählt.`,
      });
    }

    if (
      isMotorcycleLicenseClass(stu.licenseClass) &&
      params.vehicle.vehicleType !== 'motorcycle'
    ) {
      warnings.push({
        studentId: stu.id,
        studentName: stu.fullName,
        code: 'MOTORCYCLE_MISSING',
        severity: 'warning',
        message: `${stu.fullName} (Klasse ${stu.licenseClass}): Das gewählte Prüfungsfahrzeug ${params.vehicle.code} ist kein Kraftrad/Zweirad.`,
      });
    }

    if (stu.practicalExamStatus === 'failed' && stu.practicalExamFailedAt) {
      const failedIso = String(stu.practicalExamFailedAt).slice(0, 10);
      const earliestRetakeIso = addDays(failedIso, 14);
        if (params.examDate < earliestRetakeIso) {
        warnings.push({
          studentId: stu.id,
          studentName: stu.fullName,
          code: 'RETAKE_COOLDOWN_VIOLATION',
          severity: 'error',
          message: `${stu.fullName}: Gesetzliche 14-Tage-Sperrfrist nach nicht bestandener Prüfung (${formatDateDe(failedIso)}) — Wiederholung frühestens ab ${formatDateDe(earliestRetakeIso)}.`,
        });
      }
    }

    warnings.push(...evaluateExamMilestoneWarnings(stu));
  }

  return warnings;
}

export interface ExamBlockSlotScheduleInput {
  studentId: string;
  studentName?: string;
  examStartTime: string;
  examEndTime: string;
  includeWarmUp: boolean;
  warmUpDurationMin?: number;
  warmUpBufferMin?: number;
  warmUpStartTime?: string;
}

export interface ExamBlockSlotScheduleItem {
  studentId: string;
  examStartTime: string;
  examEndTime: string;
  includeWarmUp: boolean;
  warmUpStartTime: string | null;
  warmUpEndTime: string | null;
  warmUpDurationMin: number;
  warmUpBufferMin: number;
  hasConflict: boolean;
  conflictReason: string | null;
  suggestedWarmUpStartTime: string | null;
  wasRescheduled: boolean;
  rescheduleReason: string | null;
}

export interface ExamBlockScheduleResult {
  hasExamOverlap: boolean;
  hasWarmUpConflict: boolean;
  examOverlapMessages: string[];
  items: ExamBlockSlotScheduleItem[];
}

interface OccupiedInterval {
  start: number;
  end: number;
  label: string;
}

function findBackwardsFreeWarmUpStart(params: {
  latestStartMin: number;
  durationMin: number;
  minGapMin: number;
  occupied: OccupiedInterval[];
}): number | null {
  for (let candStart = params.latestStartMin; candStart >= 0; candStart -= 5) {
    const candEnd = candStart + params.durationMin;
    const collides = params.occupied.some(
      (occ) => candStart < occ.end + params.minGapMin && occ.start < candEnd + params.minGapMin,
    );
    if (!collides) {
      return candStart;
    }
  }
  return null;
}

/**
 * Computes a conflict-free warm-up + exam schedule for a multi-candidate exam block,
 * detecting exam overlaps and shifting colliding warm-ups cleanly before earlier slots.
 */
export function computeExamBlockSchedule(
  slots: ExamBlockSlotScheduleInput[],
): ExamBlockScheduleResult {
  const examIntervals = slots.map((s, idx) => ({
    idx,
    start: timeToMinutes(s.examStartTime),
    end: timeToMinutes(s.examEndTime),
    label: s.studentName?.trim() || `Prüfling ${idx + 1}`,
  }));

  const examOverlapMessages: string[] = [];
  for (let i = 0; i < examIntervals.length; i += 1) {
    for (let j = i + 1; j < examIntervals.length; j += 1) {
      const a = examIntervals[i];
      const b = examIntervals[j];
      if (rangesOverlap(a.start, a.end, b.start, b.end)) {
        examOverlapMessages.push(
          `Prüfungszeiten von ${a.label} (${slots[a.idx].examStartTime}–${slots[a.idx].examEndTime}) und ${b.label} (${slots[b.idx].examStartTime}–${slots[b.idx].examEndTime}) überschneiden sich.`,
        );
      }
    }
  }

  const occupied: OccupiedInterval[] = examIntervals.map((iv, i) => ({
    start: iv.start,
    end: iv.end,
    label: `Prüfung ${iv.label} (${slots[i].examStartTime}–${slots[i].examEndTime})`,
  }));

  const items: ExamBlockSlotScheduleItem[] = new Array(slots.length);
  const chronologicalOrder = slots
    .map((_, idx) => idx)
    .sort((a, b) => timeToMinutes(slots[a].examStartTime) - timeToMinutes(slots[b].examStartTime));

  let hasWarmUpConflict = false;

  for (const idx of chronologicalOrder) {
    const slot = slots[idx];
    const examStart = timeToMinutes(slot.examStartTime);
    const examEnd = timeToMinutes(slot.examEndTime);
    const dur = Math.max(15, Math.round(slot.warmUpDurationMin ?? 45));
    const buffer = Math.max(0, Math.round(slot.warmUpBufferMin ?? 10));
    const minGap = buffer > 0 ? Math.min(buffer, 10) : 5;

    if (!slot.includeWarmUp) {
      items[idx] = {
        studentId: slot.studentId,
        examStartTime: slot.examStartTime,
        examEndTime: slot.examEndTime,
        includeWarmUp: false,
        warmUpStartTime: null,
        warmUpEndTime: null,
        warmUpDurationMin: dur,
        warmUpBufferMin: buffer,
        hasConflict: false,
        conflictReason: null,
        suggestedWarmUpStartTime: null,
        wasRescheduled: false,
        rescheduleReason: null,
      };
      continue;
    }

    const preferredStart = Math.max(0, examStart - buffer - dur);
    const preferredEnd = preferredStart + dur;

    if (slot.warmUpStartTime?.trim()) {
      const explicitStart = timeToMinutes(slot.warmUpStartTime.trim());
      const explicitEnd = explicitStart + dur;
      const collision = occupied.find((occ) => rangesOverlap(explicitStart, explicitEnd, occ.start, occ.end));

      if (!collision && explicitEnd <= examEnd) {
        occupied.push({
          start: explicitStart,
          end: explicitEnd,
          label: `Aufwärmfahrt ${slot.studentName?.trim() || `Prüfling ${idx + 1}`}`,
        });
        items[idx] = {
          studentId: slot.studentId,
          examStartTime: slot.examStartTime,
          examEndTime: slot.examEndTime,
          includeWarmUp: true,
          warmUpStartTime: minutesToTime(explicitStart),
          warmUpEndTime: minutesToTime(explicitEnd),
          warmUpDurationMin: dur,
          warmUpBufferMin: buffer,
          hasConflict: false,
          conflictReason: null,
          suggestedWarmUpStartTime: null,
          wasRescheduled: explicitStart !== preferredStart,
          rescheduleReason: null,
        };
      } else {
        hasWarmUpConflict = true;
        const suggestedStart = findBackwardsFreeWarmUpStart({
          latestStartMin: preferredStart,
          durationMin: dur,
          minGapMin: minGap,
          occupied,
        });
        items[idx] = {
          studentId: slot.studentId,
          examStartTime: slot.examStartTime,
          examEndTime: slot.examEndTime,
          includeWarmUp: true,
          warmUpStartTime: minutesToTime(explicitStart),
          warmUpEndTime: minutesToTime(explicitEnd),
          warmUpDurationMin: dur,
          warmUpBufferMin: buffer,
          hasConflict: true,
          conflictReason: collision
            ? `Aufwärmfahrt (${minutesToTime(explicitStart)}–${minutesToTime(explicitEnd)}) überschneidet sich mit ${collision.label}.`
            : `Aufwärmfahrt liegt nach Prüfungsbeginn (${slot.examStartTime}).`,
          suggestedWarmUpStartTime:
            suggestedStart !== null ? minutesToTime(suggestedStart) : null,
          wasRescheduled: false,
          rescheduleReason: null,
        };
      }
      continue;
    }

    // Auto placement: try directly before exam first, then shift backwards into nearest conflict-free slot
    const directCollision = occupied.find(
      (occ) =>
        preferredStart < occ.end + minGap && occ.start < preferredEnd + minGap,
    );

    if (!directCollision && preferredEnd <= examStart) {
      occupied.push({
        start: preferredStart,
        end: preferredEnd,
        label: `Aufwärmfahrt ${slot.studentName?.trim() || `Prüfling ${idx + 1}`}`,
      });
      items[idx] = {
        studentId: slot.studentId,
        examStartTime: slot.examStartTime,
        examEndTime: slot.examEndTime,
        includeWarmUp: true,
        warmUpStartTime: minutesToTime(preferredStart),
        warmUpEndTime: minutesToTime(preferredEnd),
        warmUpDurationMin: dur,
        warmUpBufferMin: buffer,
        hasConflict: false,
        conflictReason: null,
        suggestedWarmUpStartTime: null,
        wasRescheduled: false,
        rescheduleReason: null,
      };
    } else {
      const altStart = findBackwardsFreeWarmUpStart({
        latestStartMin: Math.max(0, preferredStart - 5),
        durationMin: dur,
        minGapMin: minGap,
        occupied,
      });

      if (altStart !== null) {
        const altEnd = altStart + dur;
        occupied.push({
          start: altStart,
          end: altEnd,
          label: `Aufwärmfahrt ${slot.studentName?.trim() || `Prüfling ${idx + 1}`}`,
        });
        items[idx] = {
          studentId: slot.studentId,
          examStartTime: slot.examStartTime,
          examEndTime: slot.examEndTime,
          includeWarmUp: true,
          warmUpStartTime: minutesToTime(altStart),
          warmUpEndTime: minutesToTime(altEnd),
          warmUpDurationMin: dur,
          warmUpBufferMin: buffer,
          hasConflict: false,
          conflictReason: null,
          suggestedWarmUpStartTime: minutesToTime(altStart),
          wasRescheduled: true,
          rescheduleReason:
            'Zeitlich vorgezogen wegen direkter Prüfungsfolge auf demselben Fahrzeug (Übergabe am Prüfungszentrum).',
        };
      } else {
        hasWarmUpConflict = true;
        items[idx] = {
          studentId: slot.studentId,
          examStartTime: slot.examStartTime,
          examEndTime: slot.examEndTime,
          includeWarmUp: true,
          warmUpStartTime: minutesToTime(preferredStart),
          warmUpEndTime: minutesToTime(preferredEnd),
          warmUpDurationMin: dur,
          warmUpBufferMin: buffer,
          hasConflict: true,
          conflictReason:
            'Kein konfliktfreies Zeitfenster für die Aufwärmfahrt am selben Tag gefunden.',
          suggestedWarmUpStartTime: null,
          wasRescheduled: false,
          rescheduleReason: null,
        };
      }
    }
  }

  return {
    hasExamOverlap: examOverlapMessages.length > 0,
    hasWarmUpConflict,
    examOverlapMessages,
    items,
  };
}

interface RawExamSessionRow {
  id: string;
  school_id: string;
  instructor_id: string;
  instructor_name: string | null;
  vehicle_id: string;
  vehicle_code: string | null;
  vehicle_label: string | null;
  vehicle_type: VehicleType | null;
  vehicle_transmission: TransmissionType | null;
  secondary_vehicle_id: string | null;
  secondary_vehicle_code: string | null;
  secondary_vehicle_label: string | null;
  secondary_vehicle_type: VehicleType | null;
  exam_date: string;
  exam_location_label: string;
  exam_location_address: string;
  exam_location_lat: number | null;
  exam_location_lng: number | null;
  notes: string | null;
  created_at: Date | string;
}

interface RawSessionRideRow {
  id: string;
  exam_session_id: string;
  student_id: string;
  student_name: string | null;
  license_class: LicenseClass | null;
  practical_exam_status: PracticalExamStatus | null;
  practical_exam_failed_at: string | null;
  category: string;
  is_warm_up: boolean;
  billable_exam_fee: boolean;
  start_time: string;
  end_time: string;
  duration_min: number;
  status: LessonStatus;
  pickup_label: string;
  pickup_address: string;
  dropoff_label: string;
  dropoff_address: string;
}

/**
 * Loads structured TÜV/DEKRA exam sessions for a school (optionally filtered by date or instructor).
 */
export async function loadSchoolExamSessions(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
  filters?: {
    examDate?: string | null;
    fromDate?: string | null;
    toDate?: string | null;
    instructorId?: string | null;
    sessionId?: string | null;
  },
): Promise<ExamSessionDto[]> {
  try {
    const sessRes = await db.query<RawExamSessionRow>(
      `SELECT es.id,
              es.school_id,
              es.instructor_id,
              inst.full_name AS instructor_name,
              es.vehicle_id,
              v.code AS vehicle_code,
              v.label AS vehicle_label,
              v.vehicle_type,
              v.transmission AS vehicle_transmission,
              es.secondary_vehicle_id,
              sv.code AS secondary_vehicle_code,
              sv.label AS secondary_vehicle_label,
              sv.vehicle_type AS secondary_vehicle_type,
              to_char(es.exam_date, 'YYYY-MM-DD') AS exam_date,
              es.exam_location_label,
              es.exam_location_address,
              es.exam_location_lat,
              es.exam_location_lng,
              es.notes,
              es.created_at
         FROM exam_sessions es
         LEFT JOIN users inst ON inst.id = es.instructor_id
         LEFT JOIN vehicles v ON v.id = es.vehicle_id
         LEFT JOIN vehicles sv ON sv.id = es.secondary_vehicle_id
        WHERE es.school_id = $1
          AND ($2::uuid IS NULL OR es.id = $2::uuid)
          AND ($3::date IS NULL OR es.exam_date = $3::date)
          AND ($4::date IS NULL OR es.exam_date >= $4::date)
          AND ($5::date IS NULL OR es.exam_date <= $5::date)
          AND ($6::uuid IS NULL OR es.instructor_id = $6::uuid)
        ORDER BY es.exam_date ASC, es.created_at ASC`,
      [
        schoolId,
        filters?.sessionId ?? null,
        filters?.examDate ?? null,
        filters?.fromDate ?? null,
        filters?.toDate ?? null,
        filters?.instructorId ?? null,
      ],
    );

    if (sessRes.rows.length === 0) {
      return [];
    }

    const sessionIds = sessRes.rows.map((s) => s.id);
    const ridesRes = await db.query<RawSessionRideRow>(
      `SELECT pr.id,
              pr.exam_session_id,
              pr.student_id,
              stu.full_name AS student_name,
              stu.license_class,
              stu.practical_exam_status,
              stu.practical_exam_failed_at::text AS practical_exam_failed_at,
              pr.category,
              COALESCE(pr.is_warm_up, FALSE) AS is_warm_up,
              COALESCE(pr.billable_exam_fee, FALSE) AS billable_exam_fee,
              pr.start_time,
              pr.end_time,
              pr.duration_min,
              pr.status,
              pr.pickup_label,
              pr.pickup_address,
              pr.dropoff_label,
              pr.dropoff_address
         FROM planned_rides pr
         LEFT JOIN users stu ON stu.id = pr.student_id
        WHERE pr.exam_session_id = ANY($1::uuid[])
        ORDER BY pr.start_time ASC`,
      [sessionIds],
    );

    const ridesBySession = new Map<string, RawSessionRideRow[]>();
    for (const r of ridesRes.rows) {
      const list = ridesBySession.get(r.exam_session_id) ?? [];
      list.push(r);
      ridesBySession.set(r.exam_session_id, list);
    }

    return sessRes.rows.map((s) => {
      const sRides = ridesBySession.get(s.id) ?? [];
      const examRides = sRides.filter((r) => r.category === 'practical_exam');
      const warmUpRides = sRides.filter((r) => r.is_warm_up || r.category !== 'practical_exam');

      const usedWarmUpIds = new Set<string>();
      const slots: ExamSessionSlotRideDto[] = examRides.map((ex) => {
        const matchedWarmUp =
          warmUpRides.find(
            (w) => w.student_id === ex.student_id && !usedWarmUpIds.has(w.id),
          ) ?? null;
        if (matchedWarmUp) {
          usedWarmUpIds.add(matchedWarmUp.id);
        }

        return {
          examRideId: ex.id,
          warmUpRideId: matchedWarmUp?.id ?? null,
          studentId: ex.student_id,
          studentName: ex.student_name?.trim() || 'Fahrschüler',
          licenseClass: ex.license_class ?? 'B',
          practicalExamStatus: ex.practical_exam_status ?? 'none',
          practicalExamFailedAt: ex.practical_exam_failed_at
            ? String(ex.practical_exam_failed_at).slice(0, 10)
            : null,
          examStartTime: normalizePgTime(ex.start_time),
          examEndTime: normalizePgTime(ex.end_time),
          examDurationMin: Number(ex.duration_min ?? 55),
          examStatus: ex.status,
          billableExamFee: Boolean(ex.billable_exam_fee),
          postExamDropoffLabel: ex.dropoff_label || s.exam_location_label,
          postExamDropoffAddress: ex.dropoff_address || s.exam_location_address,
          warmUpStartTime: matchedWarmUp ? normalizePgTime(matchedWarmUp.start_time) : null,
          warmUpEndTime: matchedWarmUp ? normalizePgTime(matchedWarmUp.end_time) : null,
          warmUpDurationMin: matchedWarmUp ? Number(matchedWarmUp.duration_min ?? 45) : null,
          warmUpPickupLabel: matchedWarmUp ? matchedWarmUp.pickup_label : null,
          warmUpPickupAddress: matchedWarmUp ? matchedWarmUp.pickup_address : null,
          warmUpStatus: matchedWarmUp ? matchedWarmUp.status : null,
        };
      });

      return {
        id: s.id,
        schoolId: s.school_id,
        instructorId: s.instructor_id,
        instructorName: s.instructor_name?.trim() || null,
        vehicleId: s.vehicle_id,
        vehicleCode: s.vehicle_code?.trim() || 'Fahrzeug',
        vehicleLabel: s.vehicle_label?.trim() || s.vehicle_code?.trim() || 'Fahrzeug',
        vehicleType: s.vehicle_type ?? null,
        vehicleTransmission: s.vehicle_transmission ?? 'manual',
        secondaryVehicleId: s.secondary_vehicle_id ?? null,
        secondaryVehicleCode: s.secondary_vehicle_code ?? null,
        secondaryVehicleLabel: s.secondary_vehicle_label ?? null,
        secondaryVehicleType: s.secondary_vehicle_type ?? null,
        examDate: String(s.exam_date).slice(0, 10),
        examLocationLabel: s.exam_location_label,
        examLocationAddress: s.exam_location_address,
        examLocationLat: s.exam_location_lat ?? null,
        examLocationLng: s.exam_location_lng ?? null,
        notes: s.notes ?? null,
        createdAt: new Date(s.created_at).toISOString(),
        slots,
      };
    });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === '42P01' || code === '42703') {
      return [];
    }
    throw err;
  }
}
