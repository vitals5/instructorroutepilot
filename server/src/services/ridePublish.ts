import { withTransaction } from '../db.js';
import type {
  PublishRidesPayload,
  PublishRidesResponseDto,
  RideCategory,
  UserRole,
} from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import {
  berlinLocalToUtcDate,
  formatWeekdayDateDe,
  minutesToTime,
  normalizePgTime,
  timeToMinutes,
} from './dateUtils.js';
import type { WeeklyPlanEmailLessonItem } from './mailer.js';
import {
  enqueueRideCreatedNotice,
  enqueueWeeklyPlanPublishedNotice,
  syncRideReminderJob,
  triggerNotificationWorkerSoon,
} from './notifications.js';
import { extractFirstName } from './rideBuddies.js';
import { RIDE_CATEGORY_LABELS } from './trainingRules.js';
import { loadInstructorLessons, loadSchoolLessons } from './workspace.js';

interface PublishedRideMetaRow {
  id: string;
  school_id: string;
  school_name: string | null;
  instructor_id: string;
  instructor_name: string | null;
  student_id: string;
  student_name: string;
  student_email: string | null;
  student_is_active: boolean;
  student_account_status: string | null;
  reminder_emails_enabled: boolean | null;
  lesson_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  category: RideCategory | null;
  lesson_topic: string | null;
  vehicle_code: string | null;
  vehicle_label: string | null;
  pickup_label: string;
  pickup_address: string;
  dropoff_label: string;
  dropoff_address: string;
  buddy_student_full_name?: string | null;
}

export async function publishRidesAndNotify(params: {
  schoolId: string;
  callerUserId: string;
  callerRole: UserRole;
  callerIp: string;
  targetInstructorId: string | null;
  payload: PublishRidesPayload;
}): Promise<PublishRidesResponseDto> {
  const { payload } = params;
  const now = new Date();

  const publishedRows = await withTransaction(async (client) => {
    const conditions: string[] = [
      '(school_id = $1 OR instructor_id = $1)',
      'COALESCE(is_published, TRUE) = FALSE',
      "status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')",
    ];
    const queryParams: unknown[] = [params.schoolId];

    if (params.callerRole === 'instructor') {
      queryParams.push(params.callerUserId);
      conditions.push(`instructor_id = $${queryParams.length}`);
    } else if (payload.instructorId) {
      queryParams.push(payload.instructorId);
      conditions.push(`instructor_id = $${queryParams.length}`);
    }

    if (payload.rideIds && payload.rideIds.length > 0) {
      queryParams.push(payload.rideIds);
      conditions.push(`id = ANY($${queryParams.length}::uuid[])`);
    }
    if (payload.planBatchId) {
      queryParams.push(payload.planBatchId);
      conditions.push(`plan_batch_id = $${queryParams.length}`);
    }
    if (payload.periodStart) {
      queryParams.push(payload.periodStart);
      conditions.push(`lesson_date >= $${queryParams.length}::date`);
    }
    if (payload.periodEnd) {
      queryParams.push(payload.periodEnd);
      conditions.push(`lesson_date <= $${queryParams.length}::date`);
    }

    const upd = await client.query<{ id: string }>(
      `UPDATE planned_rides
          SET is_published = TRUE,
              published_at = NOW(),
              status = CASE WHEN status = 'draft' THEN 'confirmed' ELSE status END,
              updated_at = NOW()
        WHERE ${conditions.join(' AND ')}
        RETURNING id`,
      queryParams,
    );

    const ids = upd.rows.map((r) => r.id);
    if (ids.length === 0) {
      return [] as PublishedRideMetaRow[];
    }

    const metaRes = await client.query<PublishedRideMetaRow>(
      `SELECT r.id,
              r.school_id,
              ds.name AS school_name,
              r.instructor_id,
              inst.full_name AS instructor_name,
              r.student_id,
              stu.full_name AS student_name,
              stu.email AS student_email,
              stu.is_active AS student_is_active,
              stu.account_status AS student_account_status,
              COALESCE(stu.reminder_emails_enabled, TRUE) AS reminder_emails_enabled,
              to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              r.start_time, r.end_time, r.duration_min,
              r.category, r.lesson_topic,
              COALESCE(v.code, '') AS vehicle_code,
              COALESCE(v.label, 'Ausbildungsfahrzeug') AS vehicle_label,
              r.pickup_label, r.pickup_address,
              r.dropoff_label, r.dropoff_address,
              bs.full_name AS buddy_student_full_name
         FROM planned_rides r
         JOIN users stu ON stu.id = r.student_id
         LEFT JOIN users inst ON inst.id = r.instructor_id
         LEFT JOIN driving_schools ds ON ds.id = r.school_id
         LEFT JOIN vehicles v ON v.id = r.vehicle_id
         LEFT JOIN planned_rides br ON br.id = r.buddy_handover_ride_id
         LEFT JOIN users bs ON bs.id = br.student_id
        WHERE r.id = ANY($1::uuid[])
        ORDER BY r.lesson_date ASC, r.start_time ASC`,
      [ids],
    );

    return metaRes.rows;
  });

  const publishedRideIds = publishedRows.map((r) => r.id);
  let bundledEmailsQueued = 0;
  let singleEmailsQueued = 0;

  if (publishedRideIds.length > 0) {
    for (const rid of publishedRideIds) {
      await syncRideReminderJob(rid).catch(() => {});
    }

    if (payload.sendNotifications !== false) {
      const byStudent = new Map<string, PublishedRideMetaRow[]>();
      for (const row of publishedRows) {
        const startClean = normalizePgTime(String(row.start_time));
        const endClean =
          normalizePgTime(String(row.end_time)) ||
          minutesToTime(timeToMinutes(startClean) + Math.max(15, Number(row.duration_min) || 45));
        const endUtc =
          berlinLocalToUtcDate(String(row.lesson_date), endClean) ??
          berlinLocalToUtcDate(String(row.lesson_date), startClean);
        if (!endUtc || endUtc.getTime() <= now.getTime()) {
          continue;
        }
        const list = byStudent.get(row.student_id) ?? [];
        list.push(row);
        byStudent.set(row.student_id, list);
      }

      for (const [studentId, studentRides] of byStudent.entries()) {
        if (studentRides.length >= 2) {
          const first = studentRides[0];
          const items: WeeklyPlanEmailLessonItem[] = studentRides.map((r) => {
            const startTime = normalizePgTime(String(r.start_time));
            const durationMin = Math.max(15, Number(r.duration_min) || 45);
            const endTime =
              normalizePgTime(String(r.end_time)) ||
              minutesToTime(timeToMinutes(startTime) + durationMin);
            const vehicleDisplay = r.vehicle_code
              ? `${r.vehicle_code} (${r.vehicle_label})`
              : String(r.vehicle_label || 'Ausbildungsfahrzeug');
            const cat = (r.category ?? 'regular') as RideCategory;
            return {
              lessonId: r.id,
              lessonDate: String(r.lesson_date),
              dateLabel: formatWeekdayDateDe(String(r.lesson_date)),
              startTime,
              endTime,
              durationMin,
              categoryLabel: RIDE_CATEGORY_LABELS[cat] ?? 'Fahrstunde',
              lessonTopic: r.lesson_topic?.trim() || null,
              vehicleLabel: vehicleDisplay,
              instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
              pickupLabel: r.pickup_label ?? '',
              pickupAddress: r.pickup_address ?? '',
              dropoffLabel: r.dropoff_label ?? '',
              dropoffAddress: r.dropoff_address ?? '',
              buddyFirstName: extractFirstName(r.buddy_student_full_name),
            };
          });
          const res = await enqueueWeeklyPlanPublishedNotice({
            instructorId: first.instructor_id,
            studentId,
            studentEmail: first.student_email,
            studentName: first.student_name,
            instructorName: first.instructor_name?.trim() || 'Fahrlehrer',
            schoolName: first.school_name ?? null,
            studentIsActive: first.student_is_active,
            studentAccountStatus: first.student_account_status,
            reminderEmailsEnabled: first.reminder_emails_enabled !== false,
            lessons: items,
            now,
          }).catch(() => ({ queued: false }));
          if (res.queued) {
            bundledEmailsQueued += 1;
          }
        } else if (studentRides.length === 1) {
          const only = studentRides[0];
          const res = await enqueueRideCreatedNotice(only.id, {
            force: true,
            buddyFirstName: extractFirstName(only.buddy_student_full_name),
            now,
          }).catch(() => ({ queued: false }));
          if (res.queued) {
            singleEmailsQueued += 1;
          }
        }
      }
    }

    const totalQueued = bundledEmailsQueued + singleEmailsQueued;
    if (totalQueued > 0) {
      triggerNotificationWorkerSoon();
    }

    await recordSecurityAuditEvent({
      eventType: 'RIDES_PUBLISHED',
      userId: params.callerUserId,
      ip: params.callerIp,
      details: {
        schoolId: params.schoolId,
        publishedCount: publishedRideIds.length,
        bundledEmailsQueued,
        singleEmailsQueued,
        planBatchId: payload.planBatchId ?? null,
        periodStart: payload.periodStart ?? null,
        periodEnd: payload.periodEnd ?? null,
      },
    });
  }

  const effectiveInstId = params.targetInstructorId ?? params.callerUserId;
  const [lessons, schoolLessons] = await Promise.all([
    loadInstructorLessons(effectiveInstId, undefined, undefined, params.schoolId),
    loadSchoolLessons(params.schoolId),
  ]);

  return {
    publishedCount: publishedRideIds.length,
    publishedRideIds,
    bundledEmailsQueued,
    singleEmailsQueued,
    notificationsQueued: bundledEmailsQueued + singleEmailsQueued,
    lessons,
    schoolLessons,
  };
}
