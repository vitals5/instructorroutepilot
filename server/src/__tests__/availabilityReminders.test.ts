import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db.js', () => ({
  getPool: () => ({
    query: async (sqlRaw: string) => {
      if (String(sqlRaw).includes('FROM smtp_settings')) {
        return {
          rows: [
            {
              smtp_host: 'smtp.example.com',
              smtp_port: 587,
              smtp_secure: 'starttls',
              smtp_user: 'user@example.com',
              smtp_password_encrypted: null,
              smtp_from_name: 'Fahrschulen RoutePilot',
              smtp_from_email: 'noreply@example.com',
              verification_ttl_minutes: 1440,
              block_disposable_emails: false,
              allowed_email_domains: null,
              require_admin_approval: false,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  }),
}));

import { getIsoWeekKey, getNextCalendarWeekRange } from '../services/dateUtils.js';
import {
  buildAvailabilityCoverageSummary,
  enqueueAvailabilityReminders,
  evaluateStudentAvailabilityCoverage,
  resolveEffectiveReminderRule,
} from '../services/availabilityReminders.js';
import {
  setMailSenderForTest,
  type OutgoingEmailPayload,
} from '../services/mailer.js';
import { processDueNotificationJobs } from '../services/notifications.js';
import type { PlannedRideDto, StudentDto } from '../types.js';

function makeStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: overrides.id ?? randomUUID(),
    schoolId: 'school-1',
    instructorId: 'inst-1',
    primaryInstructorId: 'inst-1',
    primaryInstructorName: 'Max Fahrlehrer',
    email: 'schueler@example.com',
    hasLogin: true,
    fullName: 'Lisa Schüler',
    shortCode: 'LS',
    phone: '+491701234567',
    homeStreet: 'Hauptstraße 1',
    homePostalCode: '80331',
    homeCity: 'München',
    homeLat: 48.137,
    homeLng: 11.575,
    defaultBranchId: 'br-1',
    licenseClass: 'B',
    completedLessonsCount: 4,
    completedRegularUnits: 4,
    completedOverlandUnits: 0,
    completedHighwayUnits: 0,
    completedNightUnits: 0,
    completedSpecialUnits: 0,
    b197SwitchAtLesson: null,
    vehicleOverrideId: null,
    secondaryVehicleOverrideId: null,
    transmissionOverride: null,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    accountStatus: 'active',
    reminderEmailsEnabled: true,
    availabilityReminderOptIn: true,
    lastAvailabilityReminderWeek: null,
    notes: null,
    isActive: true,
    availabilities: [],
    intensivePeriods: [],
    nextLessonVehicle: {
      transmission: 'manual',
      vehicleId: 'veh-1',
      vehicleCode: 'M-AB 1',
      vehicleLabel: 'Golf',
      reason: 'Klasse B',
      source: 'class_rule',
    },
    requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    ...overrides,
  };
}

describe('availabilityReminders', () => {
  const capturedEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    capturedEmails.length = 0;
    setMailSenderForTest(async (payload) => {
      capturedEmails.push(payload);
    });
  });

  afterEach(() => {
    setMailSenderForTest(null);
  });

  it('computes ISO week keys accurately across year boundaries and next week ranges', () => {
    expect(getIsoWeekKey('2026-12-31')).toBe('2026-W53');
    expect(getIsoWeekKey('2027-01-01')).toBe('2026-W53');
    expect(getIsoWeekKey('2027-01-04')).toBe('2027-W01');

    const thuRange7 = getNextCalendarWeekRange('2026-12-03', 7);
    expect(thuRange7).toEqual({
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      weekKey: '2026-W50',
    });

    const thuRange14 = getNextCalendarWeekRange('2026-12-03', 14);
    expect(thuRange14).toEqual({
      startDate: '2026-12-07',
      endDate: '2026-12-20',
      weekKey: '2026-W50',
    });
  });

  it('resolves school defaults (Thursday 17:00) and instructor overrides cleanly', () => {
    const def = resolveEffectiveReminderRule(null, null);
    expect(def).toEqual({
      enabled: true,
      weekday: 4,
      time: '17:00',
      horizonDays: 7,
      minSlots: 1,
    });

    const ov = resolveEffectiveReminderRule(
      {
        weeklyReminderEnabled: true,
        weeklyReminderWeekday: 4,
        weeklyReminderTime: '17:00',
        weeklyReminderHorizonDays: 7,
        weeklyReminderMinSlots: 1,
      },
      {
        weekly_reminder_weekday: 5,
        weekly_reminder_time: '12:30:00',
        weekly_reminder_horizon_days: 14,
      },
    );
    expect(ov).toEqual({
      enabled: true,
      weekday: 5,
      time: '12:30',
      horizonDays: 14,
      minSlots: 1,
    });
  });

  it('filters out covered, paused, passed, opted-out, non-active, and full-exclusion students', () => {
    const rangeStart = '2026-12-07';
    const rangeEnd = '2026-12-13';
    const weekKey = '2026-W50';

    const missingStu = makeStudent({ id: 'stu-missing', fullName: 'Fehlend' });
    const withSlotStu = makeStudent({
      id: 'stu-slot',
      availabilities: [
        {
          id: 'av-1',
          studentId: 'stu-slot',
          dayOfWeek: 2,
          specificDate: null,
          startTime: '14:00',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    });
    const bookedStu = makeStudent({ id: 'stu-booked', desiredLessonsPerWeek: 2 });
    const bookedRides: PlannedRideDto[] = [
      {
        id: 'ride-1',
        instructorId: 'inst-1',
        studentId: 'stu-booked',
        branchId: null,
        vehicleId: 'veh-1',
        secondaryVehicleId: null,
        transmission: 'manual',
        vehicleCode: 'M1',
        vehicleLabel: 'Golf',
        category: 'regular',
        date: '2026-12-08',
        startTime: '10:00',
        endTime: '11:30',
        durationMin: 90,
        pickupType: 'home',
        pickupLabel: 'Home',
        pickupAddress: '',
        dropoffType: 'home',
        dropoffLabel: 'Home',
        dropoffAddress: '',
        estimatedDeadheadMin: 0,
        estimatedDeadheadKm: 0,
        status: 'confirmed',
        aiNote: null,
        source: 'manual',
      },
    ];
    const vacationStu = makeStudent({
      id: 'stu-vac',
      availabilities: [1, 2, 3, 4, 5].map((dow) => ({
        id: `ex-${dow}`,
        studentId: 'stu-vac',
        dayOfWeek: dow,
        specificDate: null,
        startTime: '00:00',
        endTime: '23:59',
        pickupOverrideAddress: null,
        isExclusion: true,
        note: 'Urlaub',
      })),
    });
    const intensiveCoveredStu = makeStudent({
      id: 'stu-int',
      intensivePeriods: [
        {
          id: 'int-1',
          studentId: 'stu-int',
          schoolId: 'school-1',
          title: 'Intensivwoche',
          startDate: '2026-12-07',
          endDate: '2026-12-11',
          dailyStartTime: '08:00',
          dailyEndTime: '18:00',
          activeWeekdays: [1, 2, 3, 4, 5],
          weekdaySchedules: null,
          intensiveUnitsPerWeek: 6,
          intensiveMaxBlockUnits: 3,
          focusGoal: null,
          defaultPickupLocationId: null,
          defaultDropoffLocationType: 'same_as_pickup',
          defaultDropoffLocationId: null,
        },
      ],
    });
    const pausedStu = makeStudent({ id: 'stu-paused', studentStatus: 'paused' });
    const passedStu = makeStudent({ id: 'stu-passed', practicalExamStatus: 'passed' });
    const optedOutStu = makeStudent({ id: 'stu-optout', availabilityReminderOptIn: false });
    const noEmailStu = makeStudent({ id: 'stu-noemail', email: null });

    expect(
      evaluateStudentAvailabilityCoverage({
        student: missingStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }).canAutoRemind,
    ).toBe(true);

    expect(
      evaluateStudentAvailabilityCoverage({
        student: withSlotStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }).covered,
    ).toBe(true);

    expect(
      evaluateStudentAvailabilityCoverage({
        student: bookedStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }),
    ).toMatchObject({ covered: true, coverageReason: 'booked_quota', canAutoRemind: false });

    expect(
      evaluateStudentAvailabilityCoverage({
        student: vacationStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }),
    ).toMatchObject({ covered: true, coverageReason: 'full_exclusion', canAutoRemind: false });

    expect(
      evaluateStudentAvailabilityCoverage({
        student: intensiveCoveredStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }).covered,
    ).toBe(true);

    expect(
      evaluateStudentAvailabilityCoverage({
        student: pausedStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }).inActiveTraining,
    ).toBe(false);

    expect(
      evaluateStudentAvailabilityCoverage({
        student: passedStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }).inActiveTraining,
    ).toBe(false);

    expect(
      evaluateStudentAvailabilityCoverage({
        student: optedOutStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }).canAutoRemind,
    ).toBe(false);

    expect(
      evaluateStudentAvailabilityCoverage({
        student: noEmailStu,
        ridesInRange: bookedRides,
        rangeStart,
        rangeEnd,
        weekKey,
      }).canAutoRemind,
    ).toBe(false);

    const summary = buildAvailabilityCoverageSummary({
      students: [missingStu, withSlotStu, bookedStu, optedOutStu, noEmailStu, pausedStu],
      ridesInRange: bookedRides,
      rangeStart,
      rangeEnd,
    });
    expect(summary.totalSelected).toBe(5);
    expect(summary.coveredCount).toBe(2);
    expect(summary.missingCount).toBe(3);
    expect(summary.remindableCount).toBe(1);
    expect(summary.optedOutCount).toBe(1);
    expect(summary.noPortalOrNoEmailCount).toBe(1);
  });

  it('enforces idempotent once-per-week auto queueing and sends deep-link + exam countdown emails', async () => {
    const stu = makeStudent({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'tim@example.com',
      fullName: 'Tim Test',
      lastAvailabilityReminderWeek: null,
      practicalExamStatus: 'scheduled',
      examCountdown: {
        examDateIso: '2026-12-22',
        examTime: '10:00',
        daysUntilExam: 19,
        availableUnitsBeforeExam: 10,
        plannedFutureUnits: 2,
        totalRemainingUnits: 6,
        requiredUnitsPerWeek: 3,
        recommendedWeeklyTarget: 3,
        readinessStatus: 'tight',
        openSpecialUnits: { overland: 2, highway: 1, night: 0, specialClass: 0, total: 3 },
        estimatedRemainingRegularUnits: 3,
        failedRetakeRemainingDays: null,
        examCalendarRideId: null,
      },
    });

    const userRow = {
      id: stu.id,
      email: stu.email,
      is_active: true,
      account_status: 'active',
      student_status: 'active',
      availability_reminder_opt_in: true,
      last_availability_reminder_week: null as string | null,
    };
    const jobs: Array<Record<string, any>> = [];

    const mockDb = {
      query: async (sqlRaw: string, params: unknown[] = []) => {
        const sql = sqlRaw.replace(/\s+/g, ' ').trim();
        if (sql.startsWith('UPDATE users SET last_availability_reminder_week')) {
          const [id, weekKey] = params as [string, string];
          if (id === userRow.id && (userRow.last_availability_reminder_week ?? '') !== weekKey) {
            userRow.last_availability_reminder_week = weekKey;
            return { rows: [{ id }] };
          }
          return { rows: [] };
        }
        if (sql.startsWith('INSERT INTO notification_jobs')) {
          const [idempotencyKey, instructorId, studentId, recipientEmail, payloadJson, scheduledFor] =
            params as [string, string, string, string, string, string];
          if (jobs.some((j) => j.idempotency_key === idempotencyKey)) {
            return { rows: [] };
          }
          const job = {
            id: randomUUID(),
            job_type: 'weekly_availability_reminder',
            idempotency_key: idempotencyKey,
            instructor_id: instructorId,
            student_id: studentId,
            lesson_id: null,
            recipient_email: recipientEmail,
            payload: payloadJson,
            scheduled_for: scheduledFor,
            status: 'pending',
            attempts: 0,
            max_attempts: 3,
            next_attempt_at: scheduledFor,
          };
          jobs.push(job);
          return { rows: [{ id: job.id }] };
        }
        if (sql.includes('FROM notification_jobs WHERE status = \'pending\'')) {
          return { rows: jobs.filter((j) => j.status === 'pending') };
        }
        if (sql.startsWith('UPDATE notification_jobs SET status = \'processing\'')) {
          const [ids] = params as [string[]];
          for (const j of jobs) {
            if (ids.includes(j.id)) j.status = 'processing';
          }
          return { rows: [] };
        }
        if (sql.includes('FROM users WHERE id = $1 AND role = \'student\'')) {
          return { rows: [userRow] };
        }
        if (sql.startsWith('UPDATE notification_jobs SET status = \'sent\'')) {
          const [jobId] = params as [string];
          const j = jobs.find((x) => x.id === jobId);
          if (j) j.status = 'sent';
          return { rows: [] };
        }
        return { rows: [] };
      },
    };

    const firstRun = await enqueueAvailabilityReminders({
      schoolId: 'school-1',
      schoolName: 'Fahrschule Test',
      defaultInstructorId: 'inst-1',
      defaultInstructorName: 'Max Fahrlehrer',
      students: [stu],
      ridesInRange: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-13',
      mode: 'auto',
      now: new Date('2026-12-03T16:15:00.000Z'),
      db: mockDb,
    });
    expect(firstRun.enqueuedCount).toBe(1);
    expect(jobs).toHaveLength(1);
    expect(userRow.last_availability_reminder_week).toBe('2026-W50');

    // Simuliert Worker-Neustart innerhalb derselben Kalenderwoche (even if cached DTO stale!)
    const secondRun = await enqueueAvailabilityReminders({
      schoolId: 'school-1',
      schoolName: 'Fahrschule Test',
      defaultInstructorId: 'inst-1',
      defaultInstructorName: 'Max Fahrlehrer',
      students: [stu],
      ridesInRange: [],
      rangeStart: '2026-12-07',
      rangeEnd: '2026-12-13',
      mode: 'auto',
      now: new Date('2026-12-03T18:00:00.000Z'),
      db: mockDb,
    });
    expect(secondRun.enqueuedCount).toBe(0);
    expect(secondRun.skippedAlreadyRemindedCount).toBe(1);
    expect(jobs).toHaveLength(1);

    const processed = await processDueNotificationJobs({
      db: mockDb,
      now: new Date('2026-12-03T16:20:00.000Z'),
      batchDelayMs: 0,
    });
    expect(processed.sent).toBe(1);
    expect(capturedEmails).toHaveLength(1);
    expect(capturedEmails[0].kind).toBe('weekly_availability_reminder');
    expect(capturedEmails[0].to).toBe('tim@example.com');
    expect(capturedEmails[0].html).toContain('/#/student/availability');
    expect(capturedEmails[0].text).toContain('Prüfung am 22.12.2026: Noch 19 Tage!');
    expect(capturedEmails[0].text).toContain('2× Überland, 1× Autobahn');
  });
});
