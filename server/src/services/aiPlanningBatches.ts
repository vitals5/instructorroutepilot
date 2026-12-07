import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  AiPlanRollbackPreviewDto,
  AiPlanRollbackRideItemDto,
  AiPlanningBatchDto,
  AiPlanningBatchStatus,
  LessonStatus,
  RideCategory,
  SignatureStatus,
  UserRole,
} from '../types.js';
import { normalizePgTime } from './dateUtils.js';
import { getBerlinTodayIso } from './lessonStatus.js';
import {
  cancelPendingNotificationJobsForLessons,
  enqueueRideCancelledNoticeFromSnapshot,
} from './notifications.js';

export class AiPlanningBatchError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'AiPlanningBatchError';
    this.statusCode = statusCode;
  }
}

interface RawBatchRow {
  id: string;
  school_id: string;
  target_instructor_id: string;
  target_instructor_name: string | null;
  created_by_user_id: string | null;
  created_by_name: string | null;
  period_start: string | Date;
  period_end: string | Date;
  generated_rides_count: number;
  reverted_rides_count: number;
  prompt_version_number: number | null;
  used_model: string | null;
  status: AiPlanningBatchStatus;
  reverted_at: string | Date | null;
  reverted_by_user_id: string | null;
  reverted_by_name: string | null;
  created_at: string | Date;
}

interface DetailedBatchRide {
  id: string;
  planBatchId: string;
  instructorId: string;
  instructorName: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  studentId: string;
  studentName: string;
  studentEmail: string | null;
  studentIsActive: boolean;
  studentAccountStatus: string | null;
  studentReminderEmailsEnabled: boolean;
  vehicleCode: string;
  vehicleLabel: string;
  category: RideCategory;
  status: LessonStatus;
  wasManuallyModified: boolean;
  signatureStatus: SignatureStatus;
  filledCancelledRideId: string | null;
  pickupLabel: string;
  pickupAddress: string;
  hasGapFillerReplacement: boolean;
  pendingNotificationsCount: number;
  sentNotificationsCount: number;
}

export function classifyBatchRideForRollback(
  ride: Pick<
    DetailedBatchRide,
    | 'id'
    | 'date'
    | 'startTime'
    | 'endTime'
    | 'durationMin'
    | 'studentId'
    | 'studentName'
    | 'vehicleCode'
    | 'category'
    | 'status'
    | 'wasManuallyModified'
    | 'signatureStatus'
    | 'filledCancelledRideId'
    | 'hasGapFillerReplacement'
    | 'pendingNotificationsCount'
    | 'sentNotificationsCount'
  >,
  ctx: { todayIso: string },
): AiPlanRollbackRideItemDto {
  const hardReasons: string[] = [];
  if (ride.date < ctx.todayIso) {
    hardReasons.push('Vergangener Termin');
  }
  if (ride.status === 'completed') {
    hardReasons.push('Bereits absolviert');
  }
  if (ride.signatureStatus && ride.signatureStatus !== 'unsigned') {
    hardReasons.push('Digital unterschrieben / quittiert');
  }
  if (ride.status === 'cancelled_billable') {
    hardReasons.push('Bereits abrechenbar storniert');
  }
  if (Boolean(ride.filledCancelledRideId) || ride.hasGapFillerReplacement) {
    hardReasons.push('Über Nachrücker-Radar neu besetzt');
  }

  const softReasons: string[] = [];
  if (ride.status === 'locked') {
    softReasons.push('Fixiert (gesperrt)');
  }
  if (ride.wasManuallyModified) {
    softReasons.push('Manuell bearbeitet / verschoben');
  }
  if (
    ride.status === 'cancelled' ||
    ride.status === 'cancelled_by_student' ||
    ride.status === 'no_show'
  ) {
    softReasons.push('Bereits storniert / ausgefallen');
  }

  const bucket: AiPlanRollbackRideItemDto['bucket'] =
    hardReasons.length > 0
      ? 'hard_protected'
      : softReasons.length > 0
        ? 'modified_or_locked'
        : 'removable';

  return {
    id: ride.id,
    date: ride.date,
    startTime: ride.startTime,
    endTime: ride.endTime,
    durationMin: ride.durationMin,
    studentId: ride.studentId,
    studentName: ride.studentName,
    vehicleCode: ride.vehicleCode,
    category: ride.category,
    status: ride.status,
    wasManuallyModified: Boolean(ride.wasManuallyModified),
    signatureStatus: ride.signatureStatus,
    bucket,
    protectionReasons: hardReasons.length > 0 ? hardReasons : softReasons,
    pendingNotificationsCount: ride.pendingNotificationsCount,
    alreadyNotified: ride.sentNotificationsCount > 0,
  };
}

async function loadBatchRidesDetailed(
  schoolId: string,
  batchIds: string[],
  db: pg.Pool | pg.PoolClient,
): Promise<DetailedBatchRide[]> {
  if (batchIds.length === 0) return [];

  const ridesRes = await db.query<{
    id: string;
    plan_batch_id: string;
    instructor_id: string;
    instructor_name: string | null;
    lesson_date: string | Date;
    start_time: string;
    end_time: string;
    duration_min: number;
    student_id: string;
    student_name: string | null;
    student_email: string | null;
    student_is_active: boolean | null;
    student_account_status: string | null;
    student_reminder_emails_enabled: boolean | null;
    vehicle_code: string | null;
    vehicle_label: string | null;
    category: RideCategory | null;
    status: LessonStatus;
    was_manually_modified: boolean | null;
    signature_status: SignatureStatus | null;
    filled_cancelled_ride_id: string | null;
    pickup_label: string | null;
    pickup_address: string | null;
  }>(
    `SELECT pr.id,
            pr.plan_batch_id,
            pr.instructor_id,
            inst.full_name AS instructor_name,
            to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
            pr.start_time,
            pr.end_time,
            pr.duration_min,
            pr.student_id,
            stu.full_name AS student_name,
            stu.email AS student_email,
            stu.is_active AS student_is_active,
            stu.account_status AS student_account_status,
            stu.reminder_emails_enabled AS student_reminder_emails_enabled,
            COALESCE(v.code, 'Fahrzeug') AS vehicle_code,
            COALESCE(v.label, 'Ausbildungsfahrzeug') AS vehicle_label,
            pr.category,
            pr.status,
            COALESCE(pr.was_manually_modified, FALSE) AS was_manually_modified,
            COALESCE(pr.signature_status, 'unsigned') AS signature_status,
            pr.filled_cancelled_ride_id,
            pr.pickup_label,
            pr.pickup_address
       FROM planned_rides pr
       LEFT JOIN users inst ON inst.id = pr.instructor_id
       LEFT JOIN users stu ON stu.id = pr.student_id
       LEFT JOIN vehicles v ON v.id = pr.vehicle_id
      WHERE pr.school_id = $1
        AND pr.plan_batch_id = ANY($2::uuid[])
      ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
    [schoolId, batchIds],
  );

  if (ridesRes.rows.length === 0) return [];
  const rideIds = ridesRes.rows.map((r) => r.id);

  const [notifRes, gapReplRes] = await Promise.all([
    db
      .query<{ lesson_id: string; status: string; cnt: number }>(
        `SELECT lesson_id, status, COUNT(*)::int AS cnt
           FROM notification_jobs
          WHERE lesson_id = ANY($1::uuid[])
            AND status IN ('pending', 'sent')
          GROUP BY lesson_id, status`,
        [rideIds],
      )
      .catch(() => ({
        rows: [] as Array<{ lesson_id: string; status: string; cnt: number }>,
      })),
    db
      .query<{ filled_cancelled_ride_id: string }>(
        `SELECT filled_cancelled_ride_id
           FROM planned_rides
          WHERE filled_cancelled_ride_id = ANY($1::uuid[])
            AND status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')`,
        [rideIds],
      )
      .catch(() => ({
        rows: [] as Array<{ filled_cancelled_ride_id: string }>,
      })),
  ]);

  const pendingByRide = new Map<string, number>();
  const sentByRide = new Map<string, number>();
  for (const nr of notifRes.rows) {
    if (nr.status === 'pending') {
      pendingByRide.set(nr.lesson_id, (pendingByRide.get(nr.lesson_id) ?? 0) + Number(nr.cnt ?? 0));
    } else if (nr.status === 'sent') {
      sentByRide.set(nr.lesson_id, (sentByRide.get(nr.lesson_id) ?? 0) + Number(nr.cnt ?? 0));
    }
  }
  const replacedSet = new Set(gapReplRes.rows.map((g) => g.filled_cancelled_ride_id));

  return ridesRes.rows.map((r) => ({
    id: r.id,
    planBatchId: r.plan_batch_id,
    instructorId: r.instructor_id,
    instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
    date:
      r.lesson_date instanceof Date
        ? r.lesson_date.toISOString().slice(0, 10)
        : String(r.lesson_date).slice(0, 10),
    startTime: normalizePgTime(String(r.start_time)),
    endTime: normalizePgTime(String(r.end_time)),
    durationMin: Number(r.duration_min ?? 45),
    studentId: r.student_id,
    studentName: r.student_name?.trim() || 'Fahrschüler',
    studentEmail: r.student_email ? String(r.student_email).trim().toLowerCase() : null,
    studentIsActive: r.student_is_active !== false,
    studentAccountStatus: r.student_account_status ?? 'active',
    studentReminderEmailsEnabled: r.student_reminder_emails_enabled !== false,
    vehicleCode: r.vehicle_code?.trim() || 'Fahrzeug',
    vehicleLabel: r.vehicle_label?.trim() || 'Ausbildungsfahrzeug',
    category: r.category ?? 'regular',
    status: r.status,
    wasManuallyModified: Boolean(r.was_manually_modified),
    signatureStatus: r.signature_status ?? 'unsigned',
    filledCancelledRideId: r.filled_cancelled_ride_id ?? null,
    pickupLabel: r.pickup_label?.trim() || 'Treffpunkt',
    pickupAddress: r.pickup_address?.trim() || '',
    hasGapFillerReplacement: replacedSet.has(r.id),
    pendingNotificationsCount: pendingByRide.get(r.id) ?? 0,
    sentNotificationsCount: sentByRide.get(r.id) ?? 0,
  }));
}

function formatRawBatchRowToDto(
  row: RawBatchRow,
  ridesForBatch: DetailedBatchRide[],
  todayIso: string,
): AiPlanningBatchDto {
  let removableDefaultCount = 0;
  let protectedCount = 0;
  for (const r of ridesForBatch) {
    const item = classifyBatchRideForRollback(r, { todayIso });
    if (item.bucket === 'removable') {
      removableDefaultCount += 1;
    } else {
      protectedCount += 1;
    }
  }
  const periodStart =
    row.period_start instanceof Date
      ? row.period_start.toISOString().slice(0, 10)
      : String(row.period_start).slice(0, 10);
  const periodEnd =
    row.period_end instanceof Date
      ? row.period_end.toISOString().slice(0, 10)
      : String(row.period_end).slice(0, 10);

  return {
    id: row.id,
    schoolId: row.school_id,
    targetInstructorId: row.target_instructor_id,
    targetInstructorName: row.target_instructor_name?.trim() || null,
    createdByUserId: row.created_by_user_id ?? null,
    createdByName: row.created_by_name?.trim() || null,
    periodStart,
    periodEnd,
    generatedRidesCount: Number(row.generated_rides_count ?? 0),
    revertedRidesCount: Number(row.reverted_rides_count ?? 0),
    remainingRidesCount: ridesForBatch.length,
    removableDefaultCount,
    protectedCount,
    promptVersionNumber:
      row.prompt_version_number !== null && row.prompt_version_number !== undefined
        ? Number(row.prompt_version_number)
        : null,
    usedModel: row.used_model ?? null,
    status: row.status,
    revertedAt: row.reverted_at ? new Date(row.reverted_at).toISOString() : null,
    revertedByUserId: row.reverted_by_user_id ?? null,
    revertedByName: row.reverted_by_name?.trim() || null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function loadRecentAiPlanningBatches(
  schoolId: string,
  options?: {
    instructorId?: string | null;
    days?: number;
    limit?: number;
    db?: pg.Pool | pg.PoolClient;
  },
): Promise<AiPlanningBatchDto[]> {
  const db = options?.db ?? getPool();
  const days = Math.max(1, Math.min(30, Math.round(options?.days ?? 7)));
  const limit = Math.max(1, Math.min(50, Math.round(options?.limit ?? 15)));
  const instructorId = options?.instructorId?.trim() || null;

  const res = await db.query<RawBatchRow>(
    `SELECT b.id,
            b.school_id,
            b.target_instructor_id,
            inst.full_name AS target_instructor_name,
            b.created_by_user_id,
            cr.full_name AS created_by_name,
            to_char(b.period_start, 'YYYY-MM-DD') AS period_start,
            to_char(b.period_end, 'YYYY-MM-DD') AS period_end,
            b.generated_rides_count,
            b.reverted_rides_count,
            b.prompt_version_number,
            b.used_model,
            b.status,
            b.reverted_at,
            b.reverted_by_user_id,
            rv.full_name AS reverted_by_name,
            b.created_at
       FROM ai_planning_batches b
       LEFT JOIN users inst ON inst.id = b.target_instructor_id
       LEFT JOIN users cr ON cr.id = b.created_by_user_id
       LEFT JOIN users rv ON rv.id = b.reverted_by_user_id
      WHERE b.school_id = $1
        AND ($2::uuid IS NULL OR b.target_instructor_id = $2::uuid)
        AND b.created_at >= NOW() - ($3::int * INTERVAL '1 day')
      ORDER BY b.created_at DESC
      LIMIT $4`,
    [schoolId, instructorId, days, limit],
  );

  if (res.rows.length === 0) return [];
  const batchIds = res.rows.map((b) => b.id);
  const allRides = await loadBatchRidesDetailed(schoolId, batchIds, db);
  const ridesByBatch = new Map<string, DetailedBatchRide[]>();
  for (const r of allRides) {
    const arr = ridesByBatch.get(r.planBatchId) ?? [];
    arr.push(r);
    ridesByBatch.set(r.planBatchId, arr);
  }

  const todayIso = getBerlinTodayIso();
  return res.rows.map((row) =>
    formatRawBatchRowToDto(row, ridesByBatch.get(row.id) ?? [], todayIso),
  );
}

async function loadSingleBatchRow(
  schoolId: string,
  batchId: string,
  db: pg.Pool | pg.PoolClient,
  forUpdate = false,
): Promise<RawBatchRow | null> {
  const lockSql = forUpdate ? ' FOR UPDATE OF b' : '';
  const res = await db.query<RawBatchRow>(
    `SELECT b.id,
            b.school_id,
            b.target_instructor_id,
            inst.full_name AS target_instructor_name,
            b.created_by_user_id,
            cr.full_name AS created_by_name,
            to_char(b.period_start, 'YYYY-MM-DD') AS period_start,
            to_char(b.period_end, 'YYYY-MM-DD') AS period_end,
            b.generated_rides_count,
            b.reverted_rides_count,
            b.prompt_version_number,
            b.used_model,
            b.status,
            b.reverted_at,
            b.reverted_by_user_id,
            rv.full_name AS reverted_by_name,
            b.created_at
       FROM ai_planning_batches b
       LEFT JOIN users inst ON inst.id = b.target_instructor_id
       LEFT JOIN users cr ON cr.id = b.created_by_user_id
       LEFT JOIN users rv ON rv.id = b.reverted_by_user_id
      WHERE b.id = $1
        AND b.school_id = $2${lockSql}`,
    [batchId, schoolId],
  );
  return res.rows[0] ?? null;
}

function assertBatchAccess(
  batchRow: RawBatchRow | null,
  role: UserRole,
  authUserId: string,
): RawBatchRow {
  if (!batchRow) {
    throw new AiPlanningBatchError(404, 'KI-Planungs-Batch nicht gefunden.');
  }
  if (role === 'instructor' && batchRow.target_instructor_id !== authUserId) {
    throw new AiPlanningBatchError(
      403,
      'Fahrlehrer dürfen nur ihre eigenen KI-Planungsläufe einsehen oder rückgängig machen.',
    );
  }
  return batchRow;
}

export async function buildAiPlanRollbackPreview(params: {
  schoolId: string;
  batchId: string;
  role: UserRole;
  authUserId: string;
  db?: pg.Pool | pg.PoolClient;
}): Promise<AiPlanRollbackPreviewDto> {
  const db = params.db ?? getPool();
  const row = assertBatchAccess(
    await loadSingleBatchRow(params.schoolId, params.batchId, db, false),
    params.role,
    params.authUserId,
  );
  const detailedRides = await loadBatchRidesDetailed(params.schoolId, [params.batchId], db);
  const todayIso = getBerlinTodayIso();
  const batchDto = formatRawBatchRowToDto(row, detailedRides, todayIso);

  const removableDefaultRides: AiPlanRollbackRideItemDto[] = [];
  const softProtectedRides: AiPlanRollbackRideItemDto[] = [];
  const hardProtectedRides: AiPlanRollbackRideItemDto[] = [];

  for (const r of detailedRides) {
    const item = classifyBatchRideForRollback(r, { todayIso });
    if (item.bucket === 'removable') {
      removableDefaultRides.push(item);
    } else if (item.bucket === 'modified_or_locked') {
      softProtectedRides.push(item);
    } else {
      hardProtectedRides.push(item);
    }
  }

  const pendingNotificationsDefaultCount = removableDefaultRides.reduce(
    (sum, r) => sum + r.pendingNotificationsCount,
    0,
  );
  const pendingNotificationsWithOverrideCount =
    pendingNotificationsDefaultCount +
    softProtectedRides.reduce((sum, r) => sum + r.pendingNotificationsCount, 0);

  const alreadyNotifiedDefaultCount = removableDefaultRides.filter(
    (r) => r.alreadyNotified,
  ).length;
  const alreadyNotifiedWithOverrideCount =
    alreadyNotifiedDefaultCount +
    softProtectedRides.filter((r) => r.alreadyNotified).length;

  return {
    batch: batchDto,
    todayIso,
    counts: {
      totalRemaining: detailedRides.length,
      removableDefaultCount: removableDefaultRides.length,
      softProtectedCount: softProtectedRides.length,
      hardProtectedCount: hardProtectedRides.length,
      totalProtectedDefaultCount: softProtectedRides.length + hardProtectedRides.length,
      pendingNotificationsDefaultCount,
      pendingNotificationsWithOverrideCount,
      alreadyNotifiedDefaultCount,
      alreadyNotifiedWithOverrideCount,
    },
    removableDefaultRides,
    softProtectedRides,
    hardProtectedRides,
  };
}

export async function executeAiPlanRollbackTx(
  client: pg.PoolClient,
  params: {
    schoolId: string;
    batchId: string;
    role: UserRole;
    authUserId: string;
    includeModifiedAndLocked: boolean;
    sendCancellationEmails: boolean;
  },
): Promise<{
  batchId: string;
  targetInstructorId: string;
  affectedDates: string[];
  removedCount: number;
  keptCount: number;
  cancelledPendingNotifications: number;
  cancellationEmailsQueued: number;
}> {
  const row = assertBatchAccess(
    await loadSingleBatchRow(params.schoolId, params.batchId, client, true),
    params.role,
    params.authUserId,
  );

  const detailedRides = await loadBatchRidesDetailed(params.schoolId, [params.batchId], client);
  const todayIso = getBerlinTodayIso();

  const removableIds = new Set<string>();
  for (const r of detailedRides) {
    const classified = classifyBatchRideForRollback(r, { todayIso });
    if (
      classified.bucket === 'removable' ||
      (params.includeModifiedAndLocked && classified.bucket === 'modified_or_locked')
    ) {
      removableIds.add(r.id);
    }
  }

  const ridesToRemove = detailedRides.filter((r) => removableIds.has(r.id));
  const keptCount = detailedRides.length - ridesToRemove.length;

  if (ridesToRemove.length === 0) {
    return {
      batchId: row.id,
      targetInstructorId: row.target_instructor_id,
      affectedDates: [],
      removedCount: 0,
      keptCount,
      cancelledPendingNotifications: 0,
      cancellationEmailsQueued: 0,
    };
  }

  const removeIds = ridesToRemove.map((r) => r.id);
  const affectedDates = Array.from(new Set(ridesToRemove.map((r) => r.date))).sort();

  // 1. Queue-Hygiene BEFORE DELETE (since notification_jobs.lesson_id has ON DELETE CASCADE)
  const cancelledPendingNotifications = await cancelPendingNotificationJobsForLessons(
    removeIds,
    'KI-Plan rückgängig gemacht',
    client,
  );

  // 2. Optional cancellation notice ONLY for already notified students (queued with lesson_id = NULL)
  let cancellationEmailsQueued = 0;
  if (params.sendCancellationEmails) {
    for (const r of ridesToRemove) {
      if (
        r.sentNotificationsCount > 0 &&
        r.studentEmail &&
        r.studentIsActive &&
        r.studentAccountStatus !== 'disabled' &&
        r.studentReminderEmailsEnabled
      ) {
        const res = await enqueueRideCancelledNoticeFromSnapshot(
          {
            batchId: row.id,
            lessonId: r.id,
            instructorId: r.instructorId,
            studentId: r.studentId,
            recipientEmail: r.studentEmail,
            studentName: r.studentName,
            instructorName: r.instructorName,
            lessonDate: r.date,
            startTime: r.startTime,
            endTime: r.endTime,
            durationMin: r.durationMin,
            category: r.category,
            vehicleLabel: r.vehicleLabel,
            pickupLabel: r.pickupLabel,
            pickupAddress: r.pickupAddress,
            reason: 'Der KI-Wochenplan wurde zurückgezogen und wird neu geplant.',
          },
          client,
        );
        if (res.queued) {
          cancellationEmailsQueued += 1;
        }
      }
    }
  }

  // 3. Delete removable planned_rides in this school
  await client.query(
    `DELETE FROM planned_rides
      WHERE id = ANY($1::uuid[])
        AND school_id = $2`,
    [removeIds, params.schoolId],
  );

  // 4. Update batch status & rollback audit metadata
  const nextStatus: AiPlanningBatchStatus = keptCount === 0 ? 'reverted' : 'partially_reverted';
  await client.query(
    `UPDATE ai_planning_batches
        SET status = $2,
            reverted_at = NOW(),
            reverted_by_user_id = $3,
            reverted_rides_count = reverted_rides_count + $4
      WHERE id = $1`,
    [row.id, nextStatus, params.authUserId, ridesToRemove.length],
  );

  return {
    batchId: row.id,
    targetInstructorId: row.target_instructor_id,
    affectedDates,
    removedCount: ridesToRemove.length,
    keptCount,
    cancelledPendingNotifications,
    cancellationEmailsQueued,
  };
}
