import type pg from 'pg';
import type { LessonStatus, ScheduleTimeBlockCategory, VehicleBlockType } from '../types.js';
import {
  berlinLocalToUtcDate,
  formatDateDe,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
} from './dateUtils.js';
import { computeEffectiveBlockWindow } from './scheduleTimeBlocks.js';
import { isRideActiveStatus } from './trainingRules.js';
import { VEHICLE_BLOCK_TYPE_LABELS } from './vehicleBlockers.js';

export type ScheduleConflictCode =
  | 'VEHICLE_CONFLICT'
  | 'STUDENT_CONFLICT'
  | 'INSTRUCTOR_CONFLICT'
  | 'PAIRED_VEHICLE_UNAVAILABLE';

export class ScheduleConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code: ScheduleConflictCode;

  constructor(code: ScheduleConflictCode, message: string) {
    super(message);
    this.name = 'ScheduleConflictError';
    this.code = code;
  }
}

export interface ConflictCandidateRide {
  id?: string;
  instructorId: string;
  studentId: string;
  vehicleId: string | null;
  secondaryVehicleId?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  status: LessonStatus;
}

interface ExistingRideConflictRow {
  id: string;
  instructor_id: string;
  student_id: string;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  lesson_date: string;
  start_time: string;
  end_time: string;
  instructor_name?: string | null;
  student_name?: string | null;
  vehicle_code?: string | null;
  secondary_vehicle_code?: string | null;
}

function vehicleSetForCandidate(c: {
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
}): string[] {
  const ids: string[] = [];
  if (c.vehicleId) ids.push(c.vehicleId);
  if (c.secondaryVehicleId && c.secondaryVehicleId !== c.vehicleId) {
    ids.push(c.secondaryVehicleId);
  }
  return ids;
}

/**
 * Checks active DB rides in the same driving school (`school_id`) as well as intra-batch candidates
 * for overlapping bookings of vehicles (primary/secondary), students, or instructors.
 * Acquires per-(schoolId, date) transaction advisory locks to serialize concurrent writes.
 */
export async function checkRideConflictsTx(
  client: pg.PoolClient,
  params: {
    schoolId: string;
    candidates: ConflictCandidateRide[];
    excludeLessonId?: string;
  },
): Promise<void> {
  const activeCandidates = params.candidates.filter((c) => isRideActiveStatus(c.status));
  if (activeCandidates.length === 0) return;

  // 1. Intra-batch overlap check
  for (let i = 0; i < activeCandidates.length; i += 1) {
    const a = activeCandidates[i];
    const aStart = timeToMinutes(a.startTime);
    const aEnd = timeToMinutes(a.endTime);
    const aVehicles = vehicleSetForCandidate(a);

    for (let j = i + 1; j < activeCandidates.length; j += 1) {
      const b = activeCandidates[j];
      if (a.date !== b.date) continue;
      const bStart = timeToMinutes(b.startTime);
      const bEnd = timeToMinutes(b.endTime);
      if (!rangesOverlap(aStart, aEnd, bStart, bEnd)) continue;

      if (a.studentId === b.studentId) {
        throw new ScheduleConflictError(
          'STUDENT_CONFLICT',
          `Schüler-Doppelbuchung im Paket am ${formatDateDe(a.date)} (${a.startTime}–${a.endTime} kollidiert mit ${b.startTime}–${b.endTime}).`,
        );
      }
      if (a.instructorId === b.instructorId) {
        throw new ScheduleConflictError(
          'INSTRUCTOR_CONFLICT',
          `Fahrlehrer-Zeitüberschneidung im Paket am ${formatDateDe(a.date)} (${a.startTime}–${a.endTime} kollidiert mit ${b.startTime}–${b.endTime}).`,
        );
      }
      const bVehicles = vehicleSetForCandidate(b);
      if (aVehicles.some((id) => bVehicles.includes(id))) {
        throw new ScheduleConflictError(
          'VEHICLE_CONFLICT',
          `Fahrzeug-Doppelbelegung im Paket am ${formatDateDe(a.date)} (${a.startTime}–${a.endTime} kollidiert mit ${b.startTime}–${b.endTime}).`,
        );
      }
    }
  }

  // 2. Acquire sorted per-(schoolId, date) transaction advisory locks & load active DB rides
  const dates = Array.from(new Set(activeCandidates.map((c) => c.date))).sort();
  for (const date of dates) {
    await client
      .query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${params.schoolId}:${date}`])
      .catch(() => undefined);
  }

  const res = await client.query<ExistingRideConflictRow>(
    `SELECT r.id, r.instructor_id, r.student_id, r.vehicle_id, r.secondary_vehicle_id,
            to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
            r.start_time, r.end_time,
            inst.full_name AS instructor_name,
            stu.full_name AS student_name,
            v.code AS vehicle_code,
            sv.code AS secondary_vehicle_code
       FROM planned_rides r
       LEFT JOIN users inst ON inst.id = r.instructor_id
       LEFT JOIN users stu ON stu.id = r.student_id
       LEFT JOIN vehicles v ON v.id = r.vehicle_id
       LEFT JOIN vehicles sv ON sv.id = r.secondary_vehicle_id
      WHERE (r.school_id = $1 OR (r.school_id IS NULL AND r.instructor_id = $1))
        AND r.lesson_date = ANY($2::date[])
        AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')`,
    [params.schoolId, dates],
  );

  // Also load overlapping vehicle_blocked_periods (workshop/HU/charging blockers) across the school
  const candidateVehicleIds = Array.from(
    new Set(activeCandidates.flatMap((c) => vehicleSetForCandidate(c))),
  );
  const blockerRows =
    candidateVehicleIds.length > 0
      ? await client
          .query<{
            id: string;
            vehicle_id: string;
            vehicle_code: string | null;
            block_type: VehicleBlockType;
            start_at: Date | string;
            end_at: Date | string;
            location_label: string | null;
          }>(
            `SELECT vbp.id, vbp.vehicle_id, v.code AS vehicle_code,
                    vbp.block_type, vbp.start_at, vbp.end_at, vbp.location_label
               FROM vehicle_blocked_periods vbp
               LEFT JOIN vehicles v ON v.id = vbp.vehicle_id
              WHERE vbp.school_id = $1
                AND vbp.vehicle_id = ANY($2::uuid[])`,
            [params.schoolId, candidateVehicleIds],
          )
          .then((r) => r.rows)
          .catch(() => [])
      : [];

  const timeBlockRows =
    dates.length > 0
      ? await client
          .query<{
            id: string;
            instructor_id: string | null;
            block_category: ScheduleTimeBlockCategory;
            title: string;
            block_date: string;
            start_time: string;
            end_time: string;
            buffer_before_min: number;
            buffer_after_min: number;
          }>(
            `SELECT id, instructor_id, block_category, title,
                    to_char(block_date, 'YYYY-MM-DD') AS block_date,
                    start_time, end_time, buffer_before_min, buffer_after_min
               FROM schedule_time_blocks
              WHERE school_id = $1
                AND block_date = ANY($2::date[])`,
            [params.schoolId, dates],
          )
          .then((r) => r.rows)
          .catch(() => [])
      : [];

  for (const c of activeCandidates) {
    const cStart = timeToMinutes(c.startTime);
    const cEnd = timeToMinutes(c.endTime);
    const cVehicles = vehicleSetForCandidate(c);

    for (const existing of res.rows) {
      if (c.id && existing.id === c.id) continue;
      if (params.excludeLessonId && existing.id === params.excludeLessonId) continue;

      const exDate = String(existing.lesson_date).slice(0, 10);
      if (exDate !== c.date) continue;

      const exStartStr = normalizePgTime(String(existing.start_time));
      const exEndStr = normalizePgTime(String(existing.end_time));
      const exStart = timeToMinutes(exStartStr);
      const exEnd = timeToMinutes(exEndStr);
      if (!rangesOverlap(cStart, cEnd, exStart, exEnd)) continue;

      const instLabel = existing.instructor_name?.trim() || 'einem Fahrlehrer';
      if (existing.student_id === c.studentId) {
        const stuLabel = existing.student_name?.trim() || 'Dieser Fahrschüler';
        throw new ScheduleConflictError(
          'STUDENT_CONFLICT',
          `Schüler-Doppelbuchung am ${formatDateDe(c.date)} (${c.startTime}–${c.endTime}): ${stuLabel} hat bereits einen Termin bei ${instLabel} (${exStartStr}–${exEndStr}).`,
        );
      }

      const sharedVehicleId = cVehicles.find(
        (id) => id === existing.vehicle_id || id === existing.secondary_vehicle_id,
      );
      if (sharedVehicleId) {
        const vehLabel =
          sharedVehicleId === existing.secondary_vehicle_id
            ? existing.secondary_vehicle_code || 'Zweitfahrzeug'
            : existing.vehicle_code || 'Fahrzeug';
        throw new ScheduleConflictError(
          'VEHICLE_CONFLICT',
          `Fahrzeug-Doppelbelegung am ${formatDateDe(c.date)} (${c.startTime}–${c.endTime}): ${vehLabel} ist im Zeitraum ${exStartStr}–${exEndStr} bereits durch ${instLabel} belegt.`,
        );
      }

      if (existing.instructor_id === c.instructorId) {
        throw new ScheduleConflictError(
          'INSTRUCTOR_CONFLICT',
          `Zeitüberschneidung am ${formatDateDe(c.date)} (${c.startTime}–${c.endTime}): ${instLabel} ist von ${exStartStr}–${exEndStr} bereits verplant.`,
        );
      }
    }

    if (blockerRows.length > 0 && cVehicles.length > 0) {
      const cStartUtc = berlinLocalToUtcDate(c.date, c.startTime);
      const cEndUtc = berlinLocalToUtcDate(c.date, c.endTime);
      if (cStartUtc && cEndUtc) {
        for (const blk of blockerRows) {
          if (!cVehicles.includes(blk.vehicle_id)) continue;
          const bStartMs = new Date(blk.start_at).getTime();
          const bEndMs = new Date(blk.end_at).getTime();
          if (cStartUtc.getTime() < bEndMs && bStartMs < cEndUtc.getTime()) {
            const vehLabel = blk.vehicle_code?.trim() || 'Fahrzeug';
            const typeLabel =
              VEHICLE_BLOCK_TYPE_LABELS[blk.block_type] ?? 'Fahrzeug-Sperrzeit';
            throw new ScheduleConflictError(
              'VEHICLE_CONFLICT',
              `Fahrzeug-Sperrzeit am ${formatDateDe(c.date)} (${c.startTime}–${c.endTime}): ${vehLabel} ist wegen „${typeLabel}“ gesperrt.`,
            );
          }
        }
      }
    }

    for (const tb of timeBlockRows) {
      const tbDate = String(tb.block_date).slice(0, 10);
      if (tbDate !== c.date) continue;
      if (tb.instructor_id !== null && tb.instructor_id !== c.instructorId) continue;
      const tbStartStr = normalizePgTime(String(tb.start_time));
      const tbEndStr = normalizePgTime(String(tb.end_time));
      const win = computeEffectiveBlockWindow({
        startTime: tbStartStr,
        endTime: tbEndStr,
        bufferBeforeMin: tb.buffer_before_min,
        bufferAfterMin: tb.buffer_after_min,
      });
      if (rangesOverlap(cStart, cEnd, win.effStartMin, win.effEndMin)) {
        const hasBuf = Number(tb.buffer_before_min) > 0 || Number(tb.buffer_after_min) > 0;
        const scopeText = tb.instructor_id === null ? ' (fahrschulweit)' : '';
        throw new ScheduleConflictError(
          'INSTRUCTOR_CONFLICT',
          `Zeitblock „${tb.title}“${scopeText} am ${formatDateDe(c.date)} (${tbStartStr}–${tbEndStr}${
            hasBuf ? `, inkl. Puffer ${win.effectiveStartTime}–${win.effectiveEndTime}` : ''
          }) sperrt diesen Zeitraum.`,
        );
      }
    }
  }
}

export function mapPgConflictError(err: unknown): ScheduleConflictError | null {
  const e = err as { code?: string; message?: string } | null;
  if (!e || e.code !== '23P01') return null;
  const msg = String(e.message ?? '');
  if (msg.includes('VEHICLE_BLOCKED_CONFLICT')) {
    return new ScheduleConflictError(
      'VEHICLE_CONFLICT',
      'Fahrzeug-Sperrzeit: Das gewählte Fahrzeug ist in diesem Zeitraum durch einen Werkstatt-, Wartungs- oder Lade-Blocker gesperrt.',
    );
  }
  if (msg.includes('VEHICLE_TIME_CONFLICT')) {
    return new ScheduleConflictError(
      'VEHICLE_CONFLICT',
      'Fahrzeug-Doppelbelegung: Das gewählte Fahrzeug ist in diesem Zeitraum innerhalb der Fahrschule bereits belegt.',
    );
  }
  if (msg.includes('STUDENT_TIME_CONFLICT')) {
    return new ScheduleConflictError(
      'STUDENT_CONFLICT',
      'Schüler-Doppelbuchung: Der Fahrschüler hat in diesem Zeitraum bereits einen Termin bei einem Fahrlehrer dieser Fahrschule.',
    );
  }
  if (msg.includes('INSTRUCTOR_TIME_CONFLICT')) {
    return new ScheduleConflictError(
      'INSTRUCTOR_CONFLICT',
      'Fahrlehrer-Zeitkonflikt: Der Fahrlehrer hat in diesem Zeitraum bereits einen Termin.',
    );
  }
  return new ScheduleConflictError(
    'VEHICLE_CONFLICT',
    'Terminkonflikt in der Fahrschule: Fahrzeug, Schüler oder Fahrlehrer bereits belegt.',
  );
}
