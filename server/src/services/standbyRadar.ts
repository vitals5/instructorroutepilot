import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  PlannedRideDto,
  StandbyRadarCandidateSummaryDto,
} from '../types.js';
import { resolveSchoolDarknessOptions } from './darkness.js';
import {
  normalizePgTime,
  todayBerlinIso,
} from './dateUtils.js';
import { loadSchoolFahrlgConfig } from './fahrlgCompliance.js';
import { computeGapFillerCandidates } from './gapFillers.js';
import { normalizeRideCategory } from './rideCounters.js';
import { loadSchoolScheduleTimeBlocks } from './scheduleTimeBlocks.js';
import { loadSchoolSpecialLocations } from './studentLocations.js';
import {
  loadSchoolHolidayPeriods,
  loadSchoolTrafficProfile,
} from './trafficProfiles.js';
import { loadSchoolVehicleAvailabilityRules } from './vehicleAvailability.js';
import { loadSchoolVehicleBlockedPeriods } from './vehicleBlockers.js';
import {
  buildCancellationPushPayload,
  dispatchPushToUserSubscriptions,
  getVapidConfig,
} from './webPush.js';
import {
  attachExamCountdownsToStudents,
  loadDrivingSchool,
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorFavoriteIds,
  loadInstructorProfile,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadSchoolLessons,
} from './workspace.js';

export interface StandbyRadarTriggerResult {
  triggered: boolean;
  candidateCount: number;
  topCandidates: StandbyRadarCandidateSummaryDto[];
  pushSentDevices: number;
}

export async function computeAndStoreStandbyRadarForCancelledRide(params: {
  schoolId: string;
  cancelledRideId: string;
  cancelledByStudentId: string;
  isBillable?: boolean;
  now?: Date;
  db?: pg.Pool | pg.PoolClient;
}): Promise<StandbyRadarTriggerResult> {
  const db = params.db ?? getPool();
  const now = params.now ?? new Date();

  const rideRes = await db.query<{
    id: string;
    school_id: string | null;
    instructor_id: string;
    student_id: string;
    branch_id: string | null;
    vehicle_id: string | null;
    secondary_vehicle_id: string | null;
    transmission: PlannedRideDto['transmission'];
    category: string | null;
    lesson_date: Date | string;
    start_time: string;
    end_time: string;
    duration_min: number;
    lesson_topic: string | null;
    pickup_type: PlannedRideDto['pickupType'];
    pickup_label: string;
    pickup_address: string;
    pickup_lat: number | null;
    pickup_lng: number | null;
    dropoff_type: PlannedRideDto['dropoffType'];
    dropoff_label: string;
    dropoff_address: string;
    dropoff_lat: number | null;
    dropoff_lng: number | null;
    status: PlannedRideDto['status'];
    is_published?: boolean | null;
  }>(
    `SELECT id, school_id, instructor_id, student_id, branch_id,
            vehicle_id, secondary_vehicle_id, transmission, category,
            to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
            start_time, end_time, duration_min, lesson_topic,
            pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
            dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
            status, COALESCE(is_published, TRUE) AS is_published
       FROM planned_rides
      WHERE id = $1
        AND (school_id = $2 OR instructor_id = $2)
      LIMIT 1`,
    [params.cancelledRideId, params.schoolId],
  );
  const ride = rideRes.rows[0];
  if (!ride || ride.is_published === false) {
    return { triggered: false, candidateCount: 0, topCandidates: [], pushSentDevices: 0 };
  }

  const category = normalizeRideCategory(ride.category);
  if (category === 'practical_exam') {
    return { triggered: false, candidateCount: 0, topCandidates: [], pushSentDevices: 0 };
  }

  const schoolId = ride.school_id ?? params.schoolId;
  const instructorId = ride.instructor_id;
  const lessonDateIso =
    ride.lesson_date instanceof Date
      ? ride.lesson_date.toISOString().slice(0, 10)
      : String(ride.lesson_date).slice(0, 10);
  const startTime = normalizePgTime(String(ride.start_time));
  const endTime = normalizePgTime(String(ride.end_time));
  const todayIso = todayBerlinIso(now);

  const [
    school,
    instructorProfile,
    vehicles,
    branches,
    specialLocations,
    workRules,
    favoriteStudentIds,
    rawStudents,
    schoolLessons,
    vehicleBlockedPeriods,
    vehicleAvailabilityRules,
    scheduleTimeBlocks,
    blockedPeriods,
    fahrlgConfig,
  ] = await Promise.all([
    loadDrivingSchool(schoolId, db),
    loadInstructorProfile(instructorId, db),
    loadInstructorVehicles(schoolId, db),
    loadInstructorBranches(schoolId, db),
    loadSchoolSpecialLocations(schoolId, db).catch(() => []),
    loadInstructorWorkRules(instructorId, db),
    loadInstructorFavoriteIds(instructorId, db).catch(() => []),
    loadInstructorStudents(schoolId, undefined, undefined, db, {
      targetInstructorId: instructorId,
    }),
    loadSchoolLessons(schoolId, undefined, db),
    loadSchoolVehicleBlockedPeriods(schoolId, { fromIso: lessonDateIso, toIso: lessonDateIso, db }).catch(() => []),
    loadSchoolVehicleAvailabilityRules(schoolId, { db }).catch(() => []),
    loadSchoolScheduleTimeBlocks(schoolId, { fromDate: lessonDateIso, toDate: lessonDateIso, db }).catch(() => []),
    loadInstructorBlockedPeriods(instructorId, db).catch(() => []),
    loadSchoolFahrlgConfig(schoolId, db),
  ]);

  const [trafficProfile, schoolHolidays] = await Promise.all([
    loadSchoolTrafficProfile(schoolId, {
      branchId: ride.branch_id ?? null,
      fallbackFederalState: workRules.federalState,
      db: db as unknown as {
        query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
      },
    }).catch(() => null),
    loadSchoolHolidayPeriods(workRules.federalState, [Number(lessonDateIso.slice(0, 4))], {
      db: db as unknown as {
        query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
      },
    }).catch(() => []),
  ]);

  const hydratedStudents = attachExamCountdownsToStudents(
    rawStudents,
    schoolLessons,
    workRules,
    blockedPeriods,
    branches,
    todayIso,
    school,
  );

  const cancelledRideDto: PlannedRideDto = {
    id: ride.id,
    schoolId,
    instructorId,
    studentId: ride.student_id,
    branchId: ride.branch_id,
    vehicleId: ride.vehicle_id,
    secondaryVehicleId: ride.secondary_vehicle_id,
    transmission: ride.transmission,
    vehicleCode: '',
    vehicleLabel: '',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category,
    date: lessonDateIso,
    startTime,
    endTime,
    durationMin: ride.duration_min,
    pickupType: ride.pickup_type,
    pickupLabel: ride.pickup_label,
    pickupAddress: ride.pickup_address,
    pickupLat: ride.pickup_lat,
    pickupLng: ride.pickup_lng,
    dropoffType: ride.dropoff_type,
    dropoffLabel: ride.dropoff_label,
    dropoffAddress: ride.dropoff_address,
    dropoffLat: ride.dropoff_lat,
    dropoffLng: ride.dropoff_lng,
    estimatedDeadheadMin: 0,
    estimatedDeadheadKm: 0,
    status: ride.status,
    aiNote: null,
    source: 'manual',
    lessonTopic: ride.lesson_topic,
  };

  const gapResult = computeGapFillerCandidates({
    request: {
      date: lessonDateIso,
      startTime,
      endTime,
      cancelledRideId: ride.id,
      excludedStudentId: params.cancelledByStudentId,
      vehicleId: ride.vehicle_id,
      secondaryVehicleId: ride.secondary_vehicle_id,
      allowVehicleSwitch: false,
      maxDetourMinutes: 20,
      includeWithoutAvailability: true,
      includeOptedOut: false,
    },
    instructorId,
    instructorProfile,
    students: hydratedStudents,
    schoolLessons,
    vehicles,
    branches,
    specialLocations,
    workRules,
    favoriteStudentIds,
    cancelledRide: cancelledRideDto,
    vehicleBlockedPeriods,
    vehicleAvailabilityRules,
    scheduleTimeBlocks,
    fahrlgConfig,
    darknessOptions: resolveSchoolDarknessOptions(school),
    trafficProfile,
    schoolHolidays,
    todayIso,
  });

  const topCandidates: StandbyRadarCandidateSummaryDto[] = gapResult.candidates
    .slice(0, 5)
    .map((c) => ({
      studentId: c.studentId,
      studentName: c.fullName,
      licenseClass: c.licenseClass,
      score: c.score,
      detourBeforeMin: c.detourBeforeMin,
      detourAfterMin: c.detourAfterMin,
      totalDetourMin: c.totalDetourMin,
      trafficDelayMin:
        c.trafficDelayBeforeMin != null || c.trafficDelayAfterMin != null
          ? (c.trafficDelayBeforeMin ?? 0) + (c.trafficDelayAfterMin ?? 0)
          : null,
      examUrgency: c.examCountdown?.readinessStatus ?? null,
      matchReasons: c.matchReasons,
    }));

  await db
    .query(
      `UPDATE planned_rides
          SET standby_radar_candidates = $1::jsonb,
              standby_radar_computed_at = NOW(),
              updated_at = NOW()
        WHERE id = $2`,
      [JSON.stringify(topCandidates), ride.id],
    )
    .catch(() => {});

  let pushSentDevices = 0;
  const vapid = getVapidConfig();
  if (vapid.configured) {
    try {
      const recipRes = await db.query<{ id: string }>(
        `SELECT DISTINCT u.id
           FROM users u
           JOIN push_subscriptions ps ON ps.user_id = u.id AND ps.is_active = TRUE
          WHERE u.school_id = $1
            AND u.is_active = TRUE
            AND COALESCE(u.push_on_student_cancel, TRUE) = TRUE
            AND (u.id = $2 OR u.role IN ('dispatcher', 'school_admin'))`,
        [schoolId, instructorId],
      );
      if (recipRes.rows.length > 0) {
        const pushPayload = buildCancellationPushPayload({
          rideId: ride.id,
          instructorId,
          lessonDate: lessonDateIso,
          startTime,
          endTime,
          standbyCandidateCount: topCandidates.length,
          isBillable: Boolean(params.isBillable),
        });
        for (const rec of recipRes.rows) {
          const dispatchRes = await dispatchPushToUserSubscriptions({
            userId: String(rec.id),
            payload: pushPayload,
            db,
            vapidConfig: vapid,
          }).catch(() => ({ sentCount: 0 }));
          pushSentDevices += dispatchRes.sentCount;
        }
      }
    } catch {
      // ignore if push tables omitted in minimal mock
    }
  }

  return {
    triggered: true,
    candidateCount: topCandidates.length,
    topCandidates,
    pushSentDevices,
  };
}
