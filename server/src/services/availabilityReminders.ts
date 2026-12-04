import { getPool } from '../db.js';
import type {
  AvailabilityReminderCoverageResponseDto,
  DrivingSchoolDto,
  PlannedRideDto,
  StudentAvailabilityCoverageItemDto,
  StudentDto,
  WeeklyAvailabilityReminderSettingsDto,
} from '../types.js';
import {
  formatDateDe,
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
  findActiveIntensivePeriodForDate,
  getEffectivePositiveSlotsForDate,
  getEffectiveWeeklyTargetForDates,
  getIntensiveWindowForDate,
} from './intensivePeriods.js';
import { triggerNotificationWorkerSoon, type QueryRunner } from './notifications.js';
import { getRequiredSpecialUnits, isRideActiveStatus } from './trainingRules.js';
import { getRideUnitsCount } from './vehicles.js';
import {
  attachExamCountdownsToStudents,
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorStudents,
  loadInstructorWorkRules,
  loadSchoolLessons,
} from './workspace.js';

export interface EffectiveReminderRule {
  enabled: boolean;
  weekday: number;
  time: string;
  horizonDays: number;
  minSlots: number;
}

export interface InstructorReminderRuleOverride {
  weekly_reminder_enabled?: boolean | null;
  weekly_reminder_weekday?: number | null;
  weekly_reminder_time?: string | null;
  weekly_reminder_horizon_days?: number | null;
  weekly_reminder_min_slots?: number | null;
}

export const DEFAULT_WEEKLY_REMINDER_RULE: EffectiveReminderRule = {
  enabled: true,
  weekday: 4,
  time: '17:00',
  horizonDays: 7,
  minSlots: 1,
};

export function resolveEffectiveReminderRule(
  school?: Pick<
    DrivingSchoolDto,
    | 'weeklyReminderEnabled'
    | 'weeklyReminderWeekday'
    | 'weeklyReminderTime'
    | 'weeklyReminderHorizonDays'
    | 'weeklyReminderMinSlots'
  > | null,
  override?: InstructorReminderRuleOverride | null,
): EffectiveReminderRule {
  const schoolEnabled = school?.weeklyReminderEnabled ?? DEFAULT_WEEKLY_REMINDER_RULE.enabled;
  const schoolWeekday = school?.weeklyReminderWeekday ?? DEFAULT_WEEKLY_REMINDER_RULE.weekday;
  const schoolTime = normalizePgTime(school?.weeklyReminderTime ?? DEFAULT_WEEKLY_REMINDER_RULE.time);
  const schoolHorizon = school?.weeklyReminderHorizonDays ?? DEFAULT_WEEKLY_REMINDER_RULE.horizonDays;
  const schoolMinSlots = school?.weeklyReminderMinSlots ?? DEFAULT_WEEKLY_REMINDER_RULE.minSlots;

  return {
    enabled:
      override?.weekly_reminder_enabled !== undefined && override?.weekly_reminder_enabled !== null
        ? Boolean(override.weekly_reminder_enabled)
        : Boolean(schoolEnabled),
    weekday: Math.min(
      7,
      Math.max(
        1,
        Number(
          override?.weekly_reminder_weekday !== undefined && override?.weekly_reminder_weekday !== null
            ? override.weekly_reminder_weekday
            : schoolWeekday,
        ),
      ),
    ),
    time: normalizePgTime(
      String(
        override?.weekly_reminder_time !== undefined && override?.weekly_reminder_time !== null
          ? override.weekly_reminder_time
          : schoolTime,
      ),
    ),
    horizonDays: Math.min(
      14,
      Math.max(
        7,
        Number(
          override?.weekly_reminder_horizon_days !== undefined &&
            override?.weekly_reminder_horizon_days !== null
            ? override.weekly_reminder_horizon_days
            : schoolHorizon,
        ),
      ),
    ),
    minSlots: Math.min(
      7,
      Math.max(
        1,
        Number(
          override?.weekly_reminder_min_slots !== undefined &&
            override?.weekly_reminder_min_slots !== null
            ? override.weekly_reminder_min_slots
            : schoolMinSlots,
        ),
      ),
    ),
  };
}

export async function buildWeeklyReminderSettingsDto(params: {
  schoolId: string;
  userId: string;
  canEditSchoolDefaults: boolean;
  db?: QueryRunner;
  now?: Date;
}): Promise<WeeklyAvailabilityReminderSettingsDto> {
  const db = params.db ?? getPool();
  const now = params.now ?? new Date();
  const [schoolReminderRes, overrideRes] = await Promise.all([
    db
      .query(
        `SELECT weekly_reminder_enabled, weekly_reminder_weekday, weekly_reminder_time,
                weekly_reminder_horizon_days, weekly_reminder_min_slots
           FROM driving_schools
          WHERE id = $1`,
        [params.schoolId],
      )
      .catch(() => ({ rows: [] as Record<string, any>[] })),
    db
      .query(
        `SELECT weekly_reminder_enabled, weekly_reminder_weekday, weekly_reminder_time,
                weekly_reminder_horizon_days, weekly_reminder_min_slots
           FROM users
          WHERE id = $1`,
        [params.userId],
      )
      .catch(() => ({ rows: [] as InstructorReminderRuleOverride[] })),
  ]);

  const sRow = schoolReminderRes.rows[0];
  const schoolRuleFields: Partial<DrivingSchoolDto> | null = sRow
    ? {
        weeklyReminderEnabled: sRow.weekly_reminder_enabled ?? true,
        weeklyReminderWeekday: Number(sRow.weekly_reminder_weekday ?? 4),
        weeklyReminderTime: normalizePgTime(String(sRow.weekly_reminder_time ?? '17:00')),
        weeklyReminderHorizonDays: Number(sRow.weekly_reminder_horizon_days ?? 7),
        weeklyReminderMinSlots: Number(sRow.weekly_reminder_min_slots ?? 1),
      }
    : null;
  const ov = overrideRes.rows[0] as InstructorReminderRuleOverride | undefined;
  const hasOverride =
    ov !== undefined &&
    (ov.weekly_reminder_enabled != null ||
      ov.weekly_reminder_weekday != null ||
      ov.weekly_reminder_time != null ||
      ov.weekly_reminder_horizon_days != null ||
      ov.weekly_reminder_min_slots != null);

  const effective = resolveEffectiveReminderRule(schoolRuleFields, hasOverride ? ov : null);
  const nextRange = getNextCalendarWeekRange(todayBerlinIso(now), effective.horizonDays);

  return {
    scope: hasOverride && !params.canEditSchoolDefaults ? 'instructor' : 'school',
    enabled: effective.enabled,
    weekday: effective.weekday,
    time: effective.time,
    horizonDays: effective.horizonDays,
    minSlots: effective.minSlots,
    nextTargetWeekKey: nextRange.weekKey,
    nextTargetRangeStart: nextRange.startDate,
    nextTargetRangeEnd: nextRange.endDate,
    canEditSchoolDefaults: params.canEditSchoolDefaults,
  };
}

function getStudentRemainingUnitsTotal(student: StudentDto): number {
  const reqSpecial = student.requiredSpecialUnits ?? getRequiredSpecialUnits(student.licenseClass);
  const openSpecial =
    Math.max(0, reqSpecial.overland - (student.completedOverlandUnits ?? 0)) +
    Math.max(0, reqSpecial.highway - (student.completedHighwayUnits ?? 0)) +
    Math.max(0, reqSpecial.night - (student.completedNightUnits ?? 0)) +
    Math.max(0, reqSpecial.specialClass - (student.completedSpecialUnits ?? 0));
  const estRegular = Math.max(0, student.estimatedRemainingRegularUnits ?? 0);
  if (student.examCountdown) {
    return student.examCountdown.totalRemainingUnits;
  }
  return openSpecial + estRegular;
}

export function isStudentInActiveTrainingForReminders(student: StudentDto): boolean {
  if (!student.isActive || student.studentStatus !== 'active') return false;
  if (student.practicalExamStatus === 'passed') return false;
  const hasExamEndSet =
    student.practicalExamStatus === 'scheduled' &&
    Boolean(student.practicalExamDate || student.examCountdown?.examDateIso);
  if (hasExamEndSet && getStudentRemainingUnitsTotal(student) <= 0) {
    return false;
  }
  return true;
}

export interface StudentAvailabilityCoverageEval {
  student: StudentDto;
  inActiveTraining: boolean;
  covered: boolean;
  coverageReason: 'not_training' | 'booked_quota' | 'availability_slots' | 'full_exclusion' | 'missing';
  matchingSlotCount: number;
  bookedUnits: number;
  targetUnits: number;
  alreadyRemindedThisWeek: boolean;
  canAutoRemind: boolean;
  canManualRemind: boolean;
  skipReason: string | null;
}

export function evaluateStudentAvailabilityCoverage(params: {
  student: StudentDto;
  ridesInRange: PlannedRideDto[];
  rangeStart: string;
  rangeEnd: string;
  minSlots?: number;
  weekKey?: string;
  defaultLessonDurationMin?: number;
}): StudentAvailabilityCoverageEval {
  const { student, ridesInRange, rangeStart, rangeEnd } = params;
  const minSlots = Math.max(1, params.minSlots ?? 1);
  const weekKey = params.weekKey ?? getIsoWeekKey(rangeStart);
  const alreadyRemindedThisWeek = student.lastAvailabilityReminderWeek === weekKey;

  if (!isStudentInActiveTrainingForReminders(student)) {
    return {
      student,
      inActiveTraining: false,
      covered: true,
      coverageReason: 'not_training',
      matchingSlotCount: 0,
      bookedUnits: 0,
      targetUnits: 0,
      alreadyRemindedThisWeek,
      canAutoRemind: false,
      canManualRemind: false,
      skipReason: 'Pausiert oder Ausbildung/Prüfung bereits abgeschlossen',
    };
  }

  const dates = getDatesInRange(rangeStart, rangeEnd);
  const weeksCount = Math.max(1, Math.ceil(dates.length / 7));
  const singleWeekTarget = getEffectiveWeeklyTargetForDates(student, dates);
  const targetUnits = singleWeekTarget * weeksCount;

  let bookedUnits = 0;
  for (const r of ridesInRange) {
    if (
      r.studentId === student.id &&
      r.date >= rangeStart &&
      r.date <= rangeEnd &&
      r.category !== 'practical_exam' &&
      isRideActiveStatus(r.status)
    ) {
      bookedUnits += getRideUnitsCount(r, student, params.defaultLessonDurationMin ?? 45);
    }
  }

  const exclusions = (student.availabilities ?? []).filter((a) => a.isExclusion);
  const positiveSlots = (student.availabilities ?? []).filter((a) => !a.isExclusion);

  let matchingSlotCount = 0;
  let excludedDaysCount = 0;
  let relevantDaysCount = 0;

  for (const d of dates) {
    const weekdayNum = getWeekdayNumber(d);
    if (weekdayNum <= 5) {
      relevantDaysCount += 1;
    }

    const dayExclusions = exclusions.filter(
      (ex) => ex.specificDate === d || (ex.specificDate === null && ex.dayOfWeek === weekdayNum),
    );
    const totalExcludedMin = dayExclusions.reduce(
      (sum, ex) => sum + Math.max(0, timeToMinutes(ex.endTime) - timeToMinutes(ex.startTime)),
      0,
    );
    const isFullDayExcluded = dayExclusions.some(
      (ex) => timeToMinutes(ex.startTime) <= 8 * 60 && timeToMinutes(ex.endTime) >= 18 * 60,
    ) || totalExcludedMin >= 10 * 60;

    if (isFullDayExcluded) {
      if (weekdayNum <= 5) excludedDaysCount += 1;
      continue;
    }

    const activeIntensive = findActiveIntensivePeriodForDate(student.intensivePeriods, d);
    if (activeIntensive && getIntensiveWindowForDate(activeIntensive, d)) {
      matchingSlotCount += 1;
      continue;
    }

    if (positiveSlots.length > 0) {
      const effective = getEffectivePositiveSlotsForDate(student, d);
      const nonExcludedSlots = effective.slots.filter((slot) => {
        const sMin = timeToMinutes(slot.startTime);
        const eMin = timeToMinutes(slot.endTime);
        const coveredBySingleExcl = dayExclusions.some(
          (ex) => timeToMinutes(ex.startTime) <= sMin && timeToMinutes(ex.endTime) >= eMin,
        );
        return !coveredBySingleExcl && eMin > sMin;
      });
      matchingSlotCount += nonExcludedSlots.length;
    }
  }

  const coveredByExclusion = relevantDaysCount > 0 && excludedDaysCount >= relevantDaysCount;
  const coveredByRides = targetUnits > 0 && bookedUnits >= targetUnits;
  const coveredBySlots = matchingSlotCount >= minSlots;
  const hasNoDemand = singleWeekTarget <= 0 && (student.intensivePeriods ?? []).length === 0;

  const covered = coveredByRides || coveredBySlots || coveredByExclusion || hasNoDemand;
  const coverageReason = coveredByRides
    ? 'booked_quota'
    : coveredBySlots
      ? 'availability_slots'
      : coveredByExclusion || hasNoDemand
        ? 'full_exclusion'
        : 'missing';

  const hasEmail = Boolean(student.email?.trim());
  const isPortalActive = (student.accountStatus ?? (student.hasLogin ? 'active' : 'pending_activation')) === 'active';
  const optIn = student.availabilityReminderOptIn !== false;

  let skipReason: string | null = null;
  if (!covered) {
    if (!hasEmail) {
      skipReason = 'Keine E-Mail-Adresse hinterlegt';
    } else if (!isPortalActive) {
      skipReason = 'Schüler-Portal noch nicht aktiviert';
    } else if (!optIn) {
      skipReason = 'Wöchentliche Erinnerung vom Schüler deaktiviert';
    } else if (alreadyRemindedThisWeek) {
      skipReason = `Automatischer Reminder für ${weekKey} bereits versendet`;
    }
  }

  const canSendBase = !covered && hasEmail && isPortalActive && optIn;
  return {
    student,
    inActiveTraining: true,
    covered,
    coverageReason,
    matchingSlotCount,
    bookedUnits,
    targetUnits,
    alreadyRemindedThisWeek,
    canAutoRemind: canSendBase && !alreadyRemindedThisWeek,
    canManualRemind: canSendBase,
    skipReason,
  };
}

export function buildAvailabilityCoverageSummary(params: {
  students: StudentDto[];
  ridesInRange: PlannedRideDto[];
  rangeStart: string;
  rangeEnd: string;
  minSlots?: number;
  defaultLessonDurationMin?: number;
}): AvailabilityReminderCoverageResponseDto {
  const weekKey = getIsoWeekKey(params.rangeStart);
  const evals = params.students
    .map((student) =>
      evaluateStudentAvailabilityCoverage({
        student,
        ridesInRange: params.ridesInRange,
        rangeStart: params.rangeStart,
        rangeEnd: params.rangeEnd,
        minSlots: params.minSlots,
        weekKey,
        defaultLessonDurationMin: params.defaultLessonDurationMin,
      }),
    )
    .filter((e) => e.inActiveTraining);

  const coveredCount = evals.filter((e) => e.covered).length;
  const missingEvals = evals.filter((e) => !e.covered);
  const remindableCount = missingEvals.filter((e) => e.canManualRemind).length;
  const alreadyRemindedCount = missingEvals.filter((e) => e.alreadyRemindedThisWeek).length;
  const noPortalOrNoEmailCount = missingEvals.filter(
    (e) =>
      !e.student.email?.trim() ||
      (e.student.accountStatus ?? (e.student.hasLogin ? 'active' : 'pending_activation')) !== 'active',
  ).length;
  const optedOutCount = missingEvals.filter(
    (e) => e.student.availabilityReminderOptIn === false,
  ).length;

  const missingStudents: StudentAvailabilityCoverageItemDto[] = missingEvals.map((e) => ({
    studentId: e.student.id,
    fullName: e.student.fullName,
    email: e.student.email,
    accountStatus:
      e.student.accountStatus ?? (e.student.hasLogin ? 'active' : 'pending_activation'),
    availabilityReminderOptIn: e.student.availabilityReminderOptIn !== false,
    lastAvailabilityReminderWeek: e.student.lastAvailabilityReminderWeek ?? null,
    alreadyRemindedThisWeek: e.alreadyRemindedThisWeek,
    matchingSlotCount: e.matchingSlotCount,
    bookedUnits: e.bookedUnits,
    targetUnits: e.targetUnits,
    canSendManualReminder: e.canManualRemind,
    skipReason: e.skipReason,
  }));

  return {
    rangeStart: params.rangeStart,
    rangeEnd: params.rangeEnd,
    weekKey,
    totalSelected: evals.length,
    coveredCount,
    missingCount: missingStudents.length,
    remindableCount,
    alreadyRemindedCount,
    noPortalOrNoEmailCount,
    optedOutCount,
    missingStudents,
  };
}

export async function enqueueAvailabilityReminders(params: {
  schoolId?: string | null;
  schoolName?: string | null;
  defaultInstructorId: string;
  defaultInstructorName: string;
  instructorNamesById?: Map<string, string>;
  students: StudentDto[];
  ridesInRange: PlannedRideDto[];
  rangeStart: string;
  rangeEnd: string;
  minSlots?: number;
  mode: 'auto' | 'manual';
  customMessage?: string | null;
  now?: Date;
  db?: QueryRunner;
}): Promise<{
  weekKey: string;
  evaluatedCount: number;
  enqueuedCount: number;
  skippedAlreadyRemindedCount: number;
  skippedCoveredCount: number;
  skippedIneligibleCount: number;
  enqueuedStudentIds: string[];
}> {
  const db = params.db ?? getPool();
  const now = params.now ?? new Date();
  const weekKey = getIsoWeekKey(params.rangeStart);
  const targetPeriodLabel = `${weekKey} (${formatDateDe(params.rangeStart)}–${formatDateDe(
    params.rangeEnd,
  )})`;
  const todayIso = todayBerlinIso(now);

  let enqueuedCount = 0;
  let skippedAlreadyRemindedCount = 0;
  let skippedCoveredCount = 0;
  let skippedIneligibleCount = 0;
  const enqueuedStudentIds: string[] = [];

  for (const student of params.students) {
    const ev = evaluateStudentAvailabilityCoverage({
      student,
      ridesInRange: params.ridesInRange,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      minSlots: params.minSlots,
      weekKey,
    });

    if (!ev.inActiveTraining || ev.covered) {
      if (ev.inActiveTraining && ev.covered) {
        skippedCoveredCount += 1;
      } else {
        skippedIneligibleCount += 1;
      }
      continue;
    }

    if (params.mode === 'auto' && ev.alreadyRemindedThisWeek) {
      skippedAlreadyRemindedCount += 1;
      continue;
    }

    const eligible = params.mode === 'auto' ? ev.canAutoRemind : ev.canManualRemind;
    if (!eligible) {
      skippedIneligibleCount += 1;
      continue;
    }

    const email = String(student.email ?? '').trim().toLowerCase();
    const ownerInstructorId =
      student.primaryInstructorId ?? student.instructorId ?? params.defaultInstructorId;
    const ownerInstructorName =
      student.primaryInstructorName ||
      params.instructorNamesById?.get(ownerInstructorId) ||
      params.defaultInstructorName ||
      'Deine Fahrschule';

    if (params.mode === 'auto') {
      const claimRes = await db.query(
        `UPDATE users
            SET last_availability_reminder_week = $2,
                updated_at = NOW()
          WHERE id = $1
            AND role = 'student'
            AND is_active = TRUE
            AND availability_reminder_opt_in = TRUE
            AND COALESCE(last_availability_reminder_week, '') <> $2
         RETURNING id`,
        [student.id, weekKey],
      );
      if (claimRes.rows.length === 0) {
        skippedAlreadyRemindedCount += 1;
        continue;
      }
    } else if (params.rangeStart >= todayIso) {
      await db.query(
        `UPDATE users
            SET last_availability_reminder_week = $2,
                updated_at = NOW()
          WHERE id = $1 AND role = 'student'`,
        [student.id, weekKey],
      );
    }

    const idempotencyKey =
      params.mode === 'auto'
        ? `weekly_availability_reminder:${student.id}:${weekKey}`
        : `manual_availability_reminder:${student.id}:${params.rangeStart}:${params.rangeEnd}:${todayIso}`;

    const countdown = student.examCountdown;
    const payload = {
      schoolId: params.schoolId ?? student.schoolId ?? null,
      schoolName: params.schoolName ?? null,
      instructorName: ownerInstructorName,
      studentName: student.fullName,
      targetPeriodLabel,
      targetWeekKey: weekKey,
      rangeStart: params.rangeStart,
      rangeEnd: params.rangeEnd,
      mode: params.mode,
      examDateDe: countdown?.examDateIso ? formatDateDe(countdown.examDateIso) : null,
      daysUntilExam: countdown?.daysUntilExam ?? null,
      openOverland: countdown?.openSpecialUnits.overland ?? 0,
      openHighway: countdown?.openSpecialUnits.highway ?? 0,
      openNight: countdown?.openSpecialUnits.night ?? 0,
      customMessage: params.customMessage?.trim() || null,
    };

    const insertRes = await db.query(
      `INSERT INTO notification_jobs (
         job_type, idempotency_key, instructor_id, student_id, lesson_id,
         recipient_email, payload, scheduled_for, status, next_attempt_at
       )
       VALUES ('weekly_availability_reminder', $1, $2, $3, NULL, $4, $5::jsonb, $6, 'pending', $6)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        idempotencyKey,
        ownerInstructorId,
        student.id,
        email,
        JSON.stringify(payload),
        now.toISOString(),
      ],
    );

    if (insertRes.rows.length > 0) {
      enqueuedCount += 1;
      enqueuedStudentIds.push(student.id);
    } else {
      skippedAlreadyRemindedCount += 1;
    }
  }

  return {
    weekKey,
    evaluatedCount: params.students.length,
    enqueuedCount,
    skippedAlreadyRemindedCount,
    skippedCoveredCount,
    skippedIneligibleCount,
    enqueuedStudentIds,
  };
}

let reminderTimer: NodeJS.Timeout | null = null;
let initialReminderTimer: NodeJS.Timeout | null = null;
let isReminderTickRunning = false;

export async function runWeeklyAvailabilityReminderTick(options?: {
  now?: Date;
  forceRun?: boolean;
}): Promise<{ schoolsProcessed: number; enqueuedCount: number }> {
  const now = options?.now ?? new Date();
  const pool = getPool();
  const berlin = utcDateToBerlinParts(now);
  const currentWeekdayNum = getWeekdayNumber(berlin.date);

  const schoolsRes = await pool.query<{
    id: string;
    name: string;
    weekly_reminder_enabled?: boolean | null;
    weekly_reminder_weekday?: number | null;
    weekly_reminder_time?: string | null;
    weekly_reminder_horizon_days?: number | null;
    weekly_reminder_min_slots?: number | null;
  }>('SELECT * FROM driving_schools ORDER BY created_at ASC');

  let schoolsProcessed = 0;
  let totalEnqueued = 0;

  for (const sRow of schoolsRes.rows) {
    const schoolDto: DrivingSchoolDto = {
      id: sRow.id,
      name: sRow.name,
      address: '',
      dpaAcceptedAt: null,
      dpaVersion: null,
      createdAt: '',
      weeklyReminderEnabled: sRow.weekly_reminder_enabled ?? true,
      weeklyReminderWeekday: Number(sRow.weekly_reminder_weekday ?? 4),
      weeklyReminderTime: normalizePgTime(String(sRow.weekly_reminder_time ?? '17:00')),
      weeklyReminderHorizonDays: Number(sRow.weekly_reminder_horizon_days ?? 7),
      weeklyReminderMinSlots: Number(sRow.weekly_reminder_min_slots ?? 1),
    };

    const staffRes = await pool.query<{
      id: string;
      full_name: string;
      weekly_reminder_enabled?: boolean | null;
      weekly_reminder_weekday?: number | null;
      weekly_reminder_time?: string | null;
      weekly_reminder_horizon_days?: number | null;
      weekly_reminder_min_slots?: number | null;
    }>(
      `SELECT id, full_name, weekly_reminder_enabled, weekly_reminder_weekday,
              weekly_reminder_time, weekly_reminder_horizon_days, weekly_reminder_min_slots
         FROM users
        WHERE school_id = $1
          AND role IN ('school_admin', 'instructor')
          AND is_active = TRUE
        ORDER BY CASE role WHEN 'school_admin' THEN 0 ELSE 1 END, created_at ASC`,
      [sRow.id],
    );

    if (staffRes.rows.length === 0) continue;
    schoolsProcessed += 1;

    const instructorById = new Map(staffRes.rows.map((st) => [st.id, st]));
    const instructorNamesById = new Map(staffRes.rows.map((st) => [st.id, st.full_name]));
    const primaryStaff = staffRes.rows[0];

    const [rules, blockedPeriods, branches, rawStudents, schoolLessons] = await Promise.all([
      loadInstructorWorkRules(primaryStaff.id),
      loadInstructorBlockedPeriods(primaryStaff.id),
      loadInstructorBranches(sRow.id),
      loadInstructorStudents(sRow.id),
      loadSchoolLessons(sRow.id),
    ]);

    const students = attachExamCountdownsToStudents(
      rawStudents,
      schoolLessons,
      rules,
      blockedPeriods,
      branches,
      berlin.date,
    );

    const studentsByRule = new Map<
      string,
      { rule: EffectiveReminderRule; list: StudentDto[] }
    >();

    for (const stu of students) {
      const ownerId = stu.primaryInstructorId ?? stu.instructorId ?? primaryStaff.id;
      const ovRow = instructorById.get(ownerId) ?? null;
      const rule = resolveEffectiveReminderRule(schoolDto, ovRow);
      if (!options?.forceRun) {
        if (!rule.enabled) continue;
        if (currentWeekdayNum !== rule.weekday) continue;
        if (berlin.minutes < timeToMinutes(rule.time)) continue;
      }
      const ruleKey = `${rule.horizonDays}|${rule.minSlots}`;
      const bucket = studentsByRule.get(ruleKey) ?? { rule, list: [] };
      bucket.list.push(stu);
      studentsByRule.set(ruleKey, bucket);
    }

    for (const bucket of studentsByRule.values()) {
      const targetRange = getNextCalendarWeekRange(berlin.date, bucket.rule.horizonDays);
      const res = await enqueueAvailabilityReminders({
        schoolId: sRow.id,
        schoolName: sRow.name,
        defaultInstructorId: primaryStaff.id,
        defaultInstructorName: primaryStaff.full_name,
        instructorNamesById,
        students: bucket.list,
        ridesInRange: schoolLessons,
        rangeStart: targetRange.startDate,
        rangeEnd: targetRange.endDate,
        minSlots: bucket.rule.minSlots,
        mode: 'auto',
        now,
        db: pool,
      });
      totalEnqueued += res.enqueuedCount;
    }
  }

  if (totalEnqueued > 0) {
    triggerNotificationWorkerSoon();
  }

  return { schoolsProcessed, enqueuedCount: totalEnqueued };
}

const REMINDER_SCHEDULER_POLL_MS = 5 * 60 * 1000;
const REMINDER_SCHEDULER_INITIAL_DELAY_MS = 45 * 1000;

export function startAvailabilityReminderScheduler(): { stop: () => void } {
  if (reminderTimer) {
    return {
      stop: () => stopAvailabilityReminderScheduler(),
    };
  }
  const tick = async () => {
    if (isReminderTickRunning) return;
    isReminderTickRunning = true;
    try {
      const res = await runWeeklyAvailabilityReminderTick();
      if (res.enqueuedCount > 0) {
        console.log(
          `[availability-reminder] ${res.enqueuedCount} wöchentliche Zeitfenster-Erinnerungen eingereiht (${res.schoolsProcessed} Fahrschulen geprüft).`,
        );
      }
    } catch (err) {
      console.error(
        '[availability-reminder] Tick-Fehler:',
        err instanceof Error ? err.message : err,
      );
    } finally {
      isReminderTickRunning = false;
    }
  };

  reminderTimer = setInterval(() => {
    void tick();
  }, REMINDER_SCHEDULER_POLL_MS);
  reminderTimer.unref();

  initialReminderTimer = setTimeout(() => {
    void tick();
  }, REMINDER_SCHEDULER_INITIAL_DELAY_MS);
  initialReminderTimer.unref();

  return {
    stop: () => stopAvailabilityReminderScheduler(),
  };
}

export function stopAvailabilityReminderScheduler(): void {
  if (reminderTimer) {
    clearInterval(reminderTimer);
    reminderTimer = null;
  }
  if (initialReminderTimer) {
    clearTimeout(initialReminderTimer);
    initialReminderTimer = null;
  }
}
