import type pg from 'pg';
import { getPool } from '../db.js';
import type {
  ExamSessionDto,
  FahrlgComplianceConfig,
  PlannedRideDto,
  ScheduleTimeBlockDto,
  StudentDto,
  VehicleAvailabilityRuleDto,
  VehicleDto,
  WeeklyBriefingDayDto,
  WeeklyBriefingExamDto,
  WeeklyBriefingSettingsDto,
  WeeklyBriefingSummaryDto,
  WeeklyBriefingTimeBlockDto,
} from '../types.js';
import {
  addDays,
  formatDateDe,
  formatWeekdayDateDe,
  getDatesInRange,
  getIsoWeekKey,
  getNextCalendarWeekRange,
  getWeekdayNumber,
  normalizePgTime,
  timeToMinutes,
  todayBerlinIso,
  utcDateToBerlinParts,
} from './dateUtils.js';
import {
  DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
  evaluateInstructorDayFahrlg,
  loadSchoolFahrlgConfig,
} from './fahrlgCompliance.js';
import { loadSchoolExamSessions } from './examSessions.js';
import { getFrontendOrigin } from './mailer.js';
import { triggerNotificationWorkerSoon, type QueryRunner } from './notifications.js';
import {
  SCHEDULE_TIME_BLOCK_CATEGORY_LABELS,
  doesScheduleTimeBlockApplyToInstructor,
  loadSchoolScheduleTimeBlocks,
} from './scheduleTimeBlocks.js';
import { isRideActiveStatus } from './trainingRules.js';
import {
  checkVehicleSlotAvailability,
  loadSchoolVehicleAvailabilityRules,
} from './vehicleAvailability.js';
import {
  loadInstructorStudents,
  loadInstructorVehicles,
  loadSchoolLessons,
} from './workspace.js';

export interface WeeklyBriefingTargetRange {
  startDate: string;
  endDate: string;
  weekKey: string;
}

export function resolveWeeklyBriefingTargetWeek(
  todayIso: string,
  _configuredWeekday: 1 | 7 = 7,
): WeeklyBriefingTargetRange {
  const wd = getWeekdayNumber(todayIso);
  if (wd === 1) {
    const startDate = todayIso;
    const endDate = addDays(startDate, 6);
    return { startDate, endDate, weekKey: getIsoWeekKey(startDate) };
  }
  if (wd === 7) {
    const startDate = addDays(todayIso, 1);
    const endDate = addDays(startDate, 6);
    return { startDate, endDate, weekKey: getIsoWeekKey(startDate) };
  }
  return getNextCalendarWeekRange(todayIso, 7);
}

export async function loadInstructorWeeklyBriefingSettings(params: {
  instructorId: string;
  now?: Date;
  db?: QueryRunner;
}): Promise<WeeklyBriefingSettingsDto> {
  const db = params.db ?? getPool();
  const now = params.now ?? new Date();
  let enabled = false;
  let weekday: 1 | 7 = 7;
  let time = '18:00';
  let lastSentWeek: string | null = null;

  try {
    const res = await db.query(
      `SELECT weekly_briefing_enabled, weekly_briefing_weekday,
              weekly_briefing_time, last_weekly_briefing_week
         FROM users
        WHERE id = $1
        LIMIT 1`,
      [params.instructorId],
    );
    const row = res.rows[0] as
      | {
          weekly_briefing_enabled?: boolean | null;
          weekly_briefing_weekday?: number | null;
          weekly_briefing_time?: string | null;
          last_weekly_briefing_week?: string | null;
        }
      | undefined;
    if (row) {
      enabled = Boolean(row.weekly_briefing_enabled);
      weekday = Number(row.weekly_briefing_weekday) === 1 ? 1 : 7;
      time = row.weekly_briefing_time ? normalizePgTime(String(row.weekly_briefing_time)) : '18:00';
      lastSentWeek = row.last_weekly_briefing_week ?? null;
    }
  } catch {
    // Guarded fallback when pre-033 schema / mock omits columns
  }

  const today = todayBerlinIso(now);
  const nextRange = resolveWeeklyBriefingTargetWeek(today, weekday);
  return {
    enabled,
    weekday,
    time,
    lastSentWeek,
    nextTargetWeekKey: nextRange.weekKey,
    nextTargetRangeStart: nextRange.startDate,
    nextTargetRangeEnd: nextRange.endDate,
  };
}

export function buildInstructorWeeklyBriefingData(params: {
  instructorId: string;
  instructorName: string;
  schoolName: string | null;
  weekStart: string;
  weekEnd: string;
  weekKey: string;
  lessons: PlannedRideDto[];
  vehicles: VehicleDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  examSessions?: ExamSessionDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  students?: Array<Pick<StudentDto, 'id' | 'fullName'>>;
  fahrlgConfig?: FahrlgComplianceConfig | null;
  icalFeedEnabled?: boolean;
}): WeeklyBriefingSummaryDto {
  const {
    instructorId,
    instructorName,
    schoolName,
    weekStart,
    weekEnd,
    weekKey,
    lessons,
    vehicles,
    vehicleAvailabilityRules = [],
    examSessions = [],
    scheduleTimeBlocks = [],
    students = [],
    icalFeedEnabled = false,
  } = params;

  const fahrlgConfig = params.fahrlgConfig ?? DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
  const maxDailyCap = fahrlgConfig.enforceFahrlgLimit
    ? Math.min(495, fahrlgConfig.maxDailyPracticalMinutes)
    : fahrlgConfig.maxDailyPracticalMinutes;
  const highLoadThreshold = Math.round(maxDailyCap * 0.82);

  const studentNameById = new Map(students.map((s) => [s.id, s.fullName]));
  const dates = getDatesInRange(weekStart, weekEnd);

  const instructorRidesInWeek = lessons.filter(
    (l) =>
      l.instructorId === instructorId &&
      l.date >= weekStart &&
      l.date <= weekEnd &&
      isRideActiveStatus(l.status),
  );
  const publishedRides = instructorRidesInWeek.filter((l) => l.isPublished !== false);
  const unpublishedDraftCount = instructorRidesInWeek.filter(
    (l) => l.isPublished === false,
  ).length;

  const manualVehicles = vehicles.filter((v) => v.isActive && v.transmission === 'manual');
  let hasAnyManualWeekVehicle = false;

  const days: WeeklyBriefingDayDto[] = [];
  const highLoadDays: WeeklyBriefingSummaryDto['highLoadDays'] = [];
  let publishedPracticalMinutes = 0;

  for (const d of dates) {
    const dayRides = publishedRides
      .filter((r) => r.date === d)
      .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

    const fahrlg = evaluateInstructorDayFahrlg({
      instructorId,
      date: d,
      rides: publishedRides,
      config: fahrlgConfig,
    });
    const practicalMinutes = fahrlg.practicalMinutes;
    publishedPracticalMinutes += practicalMinutes;

    const isHighLoad =
      practicalMinutes > 0 && (practicalMinutes >= highLoadThreshold || fahrlg.limitExceeded);

    const firstRide = dayRides[0] ?? null;
    const lastRide = dayRides[dayRides.length - 1] ?? null;

    const usedVehicleLabelsSet = new Set<string>();
    let usesManualRide = false;
    for (const r of dayRides) {
      if (r.vehicleCode || r.vehicleLabel) {
        usedVehicleLabelsSet.add(r.vehicleCode || r.vehicleLabel);
      }
      if (r.transmission === 'manual') {
        usesManualRide = true;
      }
    }

    let scheduledManualHint: string | null = null;
    for (const mv of manualVehicles) {
      if (mv.availabilityMode !== 'scheduled_windows') continue;
      const avail = checkVehicleSlotAvailability({
        vehicle: mv,
        rules: vehicleAvailabilityRules,
        instructorId,
        dateIso: d,
        startTime: '10:00',
        endTime: '12:00',
      });
      if (avail.available) {
        scheduledManualHint = `Schaltwagen-Woche aktiv (${mv.code})`;
        break;
      }
    }
    if (!scheduledManualHint && usesManualRide) {
      scheduledManualHint = 'Schaltwagen im Einsatz';
    }
    if (scheduledManualHint) {
      hasAnyManualWeekVehicle = true;
    }

    const weekdayLabel = formatWeekdayDateDe(d);
    if (isHighLoad) {
      highLoadDays.push({
        date: d,
        weekdayLabel,
        practicalMinutes,
        maxDailyPracticalMinutes: maxDailyCap,
        limitExceeded: fahrlg.limitExceeded,
      });
    }

    days.push({
      date: d,
      weekdayLabel,
      lessonCount: dayRides.length,
      practicalMinutes,
      maxDailyPracticalMinutes: maxDailyCap,
      isHighLoad,
      limitExceeded: fahrlg.limitExceeded,
      firstStartTime: firstRide ? firstRide.startTime.slice(0, 5) : null,
      firstPickupLabel: firstRide
        ? firstRide.pickupAddress?.trim() || firstRide.pickupLabel?.trim() || null
        : null,
      lastEndTime: lastRide ? lastRide.endTime.slice(0, 5) : null,
      vehicleLabels: Array.from(usedVehicleLabelsSet),
      manualVehicleHint: scheduledManualHint,
    });
  }

  const exams: WeeklyBriefingExamDto[] = examSessions
    .filter((s) => s.examDate >= weekStart && s.examDate <= weekEnd && s.instructorId === instructorId)
    .map((s) => {
      const activeSlots = (s.slots ?? []).filter((sl) => isRideActiveStatus(sl.examStatus));
      const allSlots = activeSlots.length > 0 ? activeSlots : (s.slots ?? []);
      const startTime =
        allSlots
          .map((sl) => sl.examStartTime.slice(0, 5))
          .sort()[0] ?? '08:00';
      const endTime =
        allSlots
          .map((sl) => sl.examEndTime.slice(0, 5))
          .sort()
          .slice(-1)[0] ?? startTime;
      const studentNames = allSlots.map(
        (sl) => sl.studentName || studentNameById.get(sl.studentId) || 'Prüfling',
      );
      return {
        id: s.id,
        examDate: s.examDate,
        startTime,
        endTime,
        locationLabel: s.examLocationLabel,
        studentNames,
      };
    })
    .sort((a, b) =>
      a.examDate !== b.examDate
        ? a.examDate.localeCompare(b.examDate)
        : a.startTime.localeCompare(b.startTime),
    );

  const timeBlocks: WeeklyBriefingTimeBlockDto[] = scheduleTimeBlocks
    .filter(
      (tb) =>
        tb.blockDate >= weekStart &&
        tb.blockDate <= weekEnd &&
        doesScheduleTimeBlockApplyToInstructor(tb, instructorId),
    )
    .sort((a, b) =>
      a.blockDate !== b.blockDate
        ? a.blockDate.localeCompare(b.blockDate)
        : a.startTime.localeCompare(b.startTime),
    )
    .map((tb) => ({
      id: tb.id,
      blockDate: tb.blockDate,
      startTime: tb.startTime.slice(0, 5),
      endTime: tb.endTime.slice(0, 5),
      blockCategory: tb.blockCategory,
      categoryLabel:
        SCHEDULE_TIME_BLOCK_CATEGORY_LABELS[tb.blockCategory] ?? tb.blockCategory,
      title: tb.title,
    }));

  return {
    instructorId,
    instructorName,
    schoolName,
    weekKey,
    weekStart,
    weekEnd,
    publishedLessonsCount: publishedRides.length,
    publishedPracticalMinutes,
    unpublishedDraftCount,
    days,
    exams,
    timeBlocks,
    highLoadDays,
    hasAnyManualWeekVehicle,
    mondayCalendarUrl: `${getFrontendOrigin()}/#/calendar?date=${encodeURIComponent(weekStart)}`,
    icalFeedEnabled,
  };
}

export async function loadAndBuildWeeklyBriefingForInstructor(params: {
  instructorId: string;
  schoolId: string | null;
  now?: Date;
  targetWeekday?: 1 | 7;
  db?: pg.Pool | pg.PoolClient;
}): Promise<WeeklyBriefingSummaryDto | null> {
  const db = params.db ?? getPool();
  const now = params.now ?? new Date();
  const scopeId = params.schoolId ?? params.instructorId;

  const userRes = await db.query<{
    id: string;
    full_name: string;
    school_name: string | null;
    ical_feed_enabled?: boolean | null;
  }>(
    `SELECT u.id, u.full_name, ds.name AS school_name,
            COALESCE(u.ical_feed_enabled, FALSE) AS ical_feed_enabled
       FROM users u
       LEFT JOIN driving_schools ds ON ds.id = u.school_id
      WHERE u.id = $1
      LIMIT 1`,
    [params.instructorId],
  );
  const inst = userRes.rows[0];
  if (!inst) return null;

  const target = resolveWeeklyBriefingTargetWeek(
    todayBerlinIso(now),
    params.targetWeekday ?? 7,
  );

  const [
    vehicles,
    lessons,
    students,
    vehicleAvailabilityRules,
    examSessions,
    scheduleTimeBlocks,
    fahrlgConfig,
  ] = await Promise.all([
    loadInstructorVehicles(scopeId, db),
    loadSchoolLessons(scopeId, undefined, db),
    loadInstructorStudents(scopeId, undefined, undefined, db, {
      targetInstructorId: params.instructorId,
    }).catch(() => []),
    loadSchoolVehicleAvailabilityRules(scopeId, { db }).catch(() => []),
    loadSchoolExamSessions(scopeId, db, { instructorId: params.instructorId }).catch(() => []),
    loadSchoolScheduleTimeBlocks(scopeId, {
      fromDate: target.startDate,
      toDate: target.endDate,
      db,
    }).catch(() => []),
    loadSchoolFahrlgConfig(scopeId, db),
  ]);

  return buildInstructorWeeklyBriefingData({
    instructorId: inst.id,
    instructorName: inst.full_name,
    schoolName: inst.school_name ?? null,
    weekStart: target.startDate,
    weekEnd: target.endDate,
    weekKey: target.weekKey,
    lessons,
    vehicles,
    vehicleAvailabilityRules,
    examSessions,
    scheduleTimeBlocks,
    students,
    fahrlgConfig,
    icalFeedEnabled: Boolean(inst.ical_feed_enabled),
  });
}

export async function enqueueWeeklyInstructorBriefing(params: {
  summary: WeeklyBriefingSummaryDto;
  recipientEmail: string;
  isTest?: boolean;
  now?: Date;
  db?: QueryRunner;
}): Promise<boolean> {
  const db = params.db ?? getPool();
  const now = params.now ?? new Date();
  const { summary } = params;
  const cleanEmail = params.recipientEmail.trim().toLowerCase();
  if (!cleanEmail) return false;

  const idempotencyKey = params.isTest
    ? `weekly_instructor_briefing_test:${summary.instructorId}:${now.getTime()}`
    : `weekly_instructor_briefing:${summary.instructorId}:${summary.weekKey}`;

  const payload = {
    instructorName: summary.instructorName,
    schoolName: summary.schoolName,
    weekKey: summary.weekKey,
    weekStart: summary.weekStart,
    weekEnd: summary.weekEnd,
    weekStartLabel: formatDateDe(summary.weekStart),
    weekEndLabel: formatDateDe(summary.weekEnd),
    publishedLessonsCount: summary.publishedLessonsCount,
    publishedPracticalMinutes: summary.publishedPracticalMinutes,
    unpublishedDraftCount: summary.unpublishedDraftCount,
    days: summary.days,
    exams: summary.exams.map((e) => ({
      examDateLabel: formatWeekdayDateDe(e.examDate),
      startTime: e.startTime,
      endTime: e.endTime,
      locationLabel: e.locationLabel,
      studentNames: e.studentNames,
    })),
    timeBlocks: summary.timeBlocks.map((tb) => ({
      blockDateLabel: formatWeekdayDateDe(tb.blockDate),
      startTime: tb.startTime,
      endTime: tb.endTime,
      categoryLabel: tb.categoryLabel,
      title: tb.title,
    })),
    hasAnyManualWeekVehicle: summary.hasAnyManualWeekVehicle,
    mondayCalendarUrl: summary.mondayCalendarUrl,
    icalFeedEnabled: summary.icalFeedEnabled,
    isTest: Boolean(params.isTest),
  };

  const ins = await db.query(
    `INSERT INTO notification_jobs (
       job_type, idempotency_key, instructor_id, student_id, lesson_id,
       recipient_email, payload, scheduled_for, status, next_attempt_at
     )
     VALUES ('weekly_instructor_briefing', $1, $2, NULL, NULL, $3, $4::jsonb, $5, 'pending', $5)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [
      idempotencyKey,
      summary.instructorId,
      cleanEmail,
      JSON.stringify(payload),
      now.toISOString(),
    ],
  );
  return ins.rows.length > 0;
}

let briefingTimer: NodeJS.Timeout | null = null;
let initialBriefingTimer: NodeJS.Timeout | null = null;
let isBriefingTickRunning = false;

export async function runWeeklyInstructorBriefingTick(options?: {
  now?: Date;
  forceRun?: boolean;
  db?: pg.Pool | pg.PoolClient;
}): Promise<{ instructorsChecked: number; enqueuedCount: number }> {
  const now = options?.now ?? new Date();
  const db = options?.db ?? getPool();
  const berlin = utcDateToBerlinParts(now);
  const currentWeekdayNum = getWeekdayNumber(berlin.date);

  let usersRows: Array<{
    id: string;
    school_id: string | null;
    email: string | null;
    weekly_briefing_enabled?: boolean | null;
    weekly_briefing_weekday?: number | null;
    weekly_briefing_time?: string | null;
    last_weekly_briefing_week?: string | null;
  }> = [];

  try {
    const res = await db.query<{
      id: string;
      school_id: string | null;
      email: string | null;
      weekly_briefing_enabled?: boolean | null;
      weekly_briefing_weekday?: number | null;
      weekly_briefing_time?: string | null;
      last_weekly_briefing_week?: string | null;
    }>(
      `SELECT id, school_id, email,
              weekly_briefing_enabled, weekly_briefing_weekday,
              weekly_briefing_time, last_weekly_briefing_week
         FROM users
        WHERE role IN ('instructor', 'school_admin')
          AND is_active = TRUE
          AND COALESCE(weekly_briefing_enabled, FALSE) = TRUE
          AND email IS NOT NULL`,
    );
    usersRows = res.rows;
  } catch {
    return { instructorsChecked: 0, enqueuedCount: 0 };
  }

  let enqueuedCount = 0;

  for (const row of usersRows) {
    if (!row.weekly_briefing_enabled) continue;
    const email = row.email?.trim().toLowerCase();
    if (!email) continue;

    const configuredWeekday: 1 | 7 = Number(row.weekly_briefing_weekday) === 1 ? 1 : 7;
    const configuredTime = row.weekly_briefing_time
      ? normalizePgTime(String(row.weekly_briefing_time))
      : '18:00';

    if (!options?.forceRun) {
      if (currentWeekdayNum !== configuredWeekday) continue;
      if (berlin.minutes < timeToMinutes(configuredTime)) continue;
    }

    const target = resolveWeeklyBriefingTargetWeek(berlin.date, configuredWeekday);
    if (!options?.forceRun && row.last_weekly_briefing_week === target.weekKey) {
      continue;
    }

    const summary = await loadAndBuildWeeklyBriefingForInstructor({
      instructorId: row.id,
      schoolId: row.school_id,
      now,
      targetWeekday: configuredWeekday,
      db,
    });
    if (!summary) continue;

    const inserted = await enqueueWeeklyInstructorBriefing({
      summary,
      recipientEmail: email,
      isTest: false,
      now,
      db,
    });
    if (inserted) {
      enqueuedCount += 1;
    }
  }

  if (enqueuedCount > 0) {
    triggerNotificationWorkerSoon();
  }

  return { instructorsChecked: usersRows.length, enqueuedCount };
}

const BRIEFING_SCHEDULER_POLL_MS = 5 * 60 * 1000;
const BRIEFING_SCHEDULER_INITIAL_DELAY_MS = 60 * 1000;

export function startWeeklyBriefingScheduler(): { stop: () => void } {
  if (briefingTimer) {
    return { stop: () => stopWeeklyBriefingScheduler() };
  }
  const tick = async () => {
    if (isBriefingTickRunning) return;
    isBriefingTickRunning = true;
    try {
      const res = await runWeeklyInstructorBriefingTick();
      if (res.enqueuedCount > 0) {
        console.log(
          `[weekly-briefing] ${res.enqueuedCount} Fahrlehrer-Wochenbriefings eingereiht (${res.instructorsChecked} geprüft).`,
        );
      }
    } catch (err) {
      console.error(
        '[weekly-briefing] Tick-Fehler:',
        err instanceof Error ? err.message : err,
      );
    } finally {
      isBriefingTickRunning = false;
    }
  };

  briefingTimer = setInterval(() => {
    void tick();
  }, BRIEFING_SCHEDULER_POLL_MS);
  briefingTimer.unref();

  initialBriefingTimer = setTimeout(() => {
    void tick();
  }, BRIEFING_SCHEDULER_INITIAL_DELAY_MS);
  initialBriefingTimer.unref();

  return { stop: () => stopWeeklyBriefingScheduler() };
}

export function stopWeeklyBriefingScheduler(): void {
  if (briefingTimer) {
    clearInterval(briefingTimer);
    briefingTimer = null;
  }
  if (initialBriefingTimer) {
    clearTimeout(initialBriefingTimer);
    initialBriefingTimer = null;
  }
}
