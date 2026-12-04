import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  loadIntensivePeriodsForStudent,
  mapIntensivePeriodRow,
} from '../services/intensivePeriods.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import type { StudentIntensivePeriodDto } from '../types.js';

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Ungültige Uhrzeit (HH:MM).');
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ungültiges Datum (JJJJ-MM-TT).');

const weekdayWindowSchema = z
  .object({
    startTime: timeSchema,
    endTime: timeSchema,
  })
  .refine((v) => v.startTime < v.endTime, {
    message: 'Endzeit pro Wochentag muss nach der Startzeit liegen.',
  });

const intensivePeriodInputSchema = z
  .object({
    title: z.string().trim().min(1, 'Bitte einen Titel angeben (z. B. Sommerferien).').max(80),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    dailyStartTime: timeSchema.default('08:00'),
    dailyEndTime: timeSchema.default('18:00'),
    activeWeekdays: z.array(z.number().int().min(1).max(7)).min(1, 'Mindestens ein Wochentag muss aktiv sein.').max(7).default([1, 2, 3, 4, 5]),
    weekdaySchedules: z.record(z.string(), weekdayWindowSchema).nullable().optional(),
    intensiveUnitsPerWeek: z.number().int().min(1).max(20).default(6),
    intensiveMaxBlockUnits: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).default(3),
    focusGoal: z.string().trim().max(160).nullable().optional(),
    defaultPickupLocationId: z.string().uuid().nullable().optional(),
    defaultDropoffLocationType: z.enum(['same_as_pickup', 'student_location', 'flexible']).default('same_as_pickup'),
    defaultDropoffLocationId: z.string().uuid().nullable().optional(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: 'Enddatum muss am oder nach dem Startdatum liegen.',
  })
  .refine((v) => v.dailyStartTime < v.dailyEndTime, {
    message: 'Tages-Endzeit muss nach der Tages-Startzeit liegen.',
  });

async function assertStudentInSchool(
  studentId: string,
  schoolId: string,
): Promise<{ id: string; schoolId: string } | null> {
  const res = await getPool().query<{ id: string; school_id: string | null }>(
    `SELECT id, school_id
       FROM users
      WHERE id = $1 AND role = 'student' AND (school_id = $2 OR instructor_id = $2)
      LIMIT 1`,
    [studentId, schoolId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return { id: row.id, schoolId: row.school_id ?? schoolId };
}

async function resolveStudentSchoolId(studentId: string): Promise<string | null> {
  const res = await getPool().query<{ school_id: string | null; instructor_id: string | null }>(
    `SELECT school_id, instructor_id FROM users WHERE id = $1 AND role = 'student' LIMIT 1`,
    [studentId],
  );
  const row = res.rows[0];
  if (!row) return null;
  if (row.school_id) return row.school_id;
  if (row.instructor_id) {
    const inst = await getPool().query<{ school_id: string | null }>(
      'SELECT school_id FROM users WHERE id = $1 LIMIT 1',
      [row.instructor_id],
    );
    return inst.rows[0]?.school_id ?? null;
  }
  return null;
}

async function validateLocationOwnershipAndOverlap(params: {
  studentId: string;
  excludePeriodId?: string | null;
  startDate: string;
  endDate: string;
  defaultPickupLocationId?: string | null;
  defaultDropoffLocationType: 'same_as_pickup' | 'student_location' | 'flexible';
  defaultDropoffLocationId?: string | null;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const pool = getPool();

  const locIdsToCheck = [
    params.defaultPickupLocationId,
    params.defaultDropoffLocationType === 'student_location' ? params.defaultDropoffLocationId : null,
  ].filter((id): id is string => Boolean(id));

  if (locIdsToCheck.length > 0) {
    const locRes = await pool.query<{ id: string }>(
      `SELECT id FROM student_saved_locations WHERE student_id = $1 AND id = ANY($2::uuid[])`,
      [params.studentId, locIdsToCheck],
    );
    const validIds = new Set(locRes.rows.map((r) => r.id));
    for (const locId of locIdsToCheck) {
      if (!validIds.has(locId)) {
        return {
          ok: false,
          status: 400,
          error: 'Ausgewählter Abhol- oder Zielort gehört nicht zu diesem Fahrschüler.',
        };
      }
    }
  }

  const overlapRes = await pool.query<{ id: string; title: string; start_date: Date | string; end_date: Date | string }>(
    `SELECT id, title, start_date, end_date
       FROM student_intensive_periods
      WHERE student_id = $1
        AND ($2::uuid IS NULL OR id <> $2::uuid)
        AND start_date <= $4::date
        AND end_date >= $3::date
      LIMIT 1`,
    [params.studentId, params.excludePeriodId ?? null, params.startDate, params.endDate],
  );
  if (overlapRes.rows[0]) {
    return {
      ok: false,
      status: 409,
      error: `Der Zeitraum überschneidet sich mit dem bestehenden Intensiv-Zeitraum „${overlapRes.rows[0].title}“.`,
    };
  }

  return { ok: true };
}

async function saveIntensivePeriodRecord(params: {
  studentId: string;
  schoolId: string;
  periodId?: string | null;
  data: z.infer<typeof intensivePeriodInputSchema>;
}): Promise<StudentIntensivePeriodDto | null> {
  const pool = getPool();
  const cleanWeekdays = Array.from(new Set(params.data.activeWeekdays)).sort((a, b) => a - b);
  const cleanSchedules =
    params.data.weekdaySchedules && Object.keys(params.data.weekdaySchedules).length > 0
      ? JSON.stringify(params.data.weekdaySchedules)
      : null;
  const dropoffId =
    params.data.defaultDropoffLocationType === 'student_location'
      ? params.data.defaultDropoffLocationId ?? params.data.defaultPickupLocationId ?? null
      : null;

  if (params.periodId) {
    const res = await pool.query(
      `UPDATE student_intensive_periods
          SET title = $1,
              start_date = $2::date,
              end_date = $3::date,
              daily_start_time = $4::time,
              daily_end_time = $5::time,
              active_weekdays = $6::int[],
              weekday_schedules = $7::jsonb,
              intensive_units_per_week = $8,
              intensive_max_block_units = $9,
              focus_goal = $10,
              default_pickup_location_id = $11,
              default_dropoff_location_type = $12,
              default_dropoff_location_id = $13,
              updated_at = NOW()
        WHERE id = $14 AND student_id = $15
        RETURNING *`,
      [
        params.data.title.trim(),
        params.data.startDate,
        params.data.endDate,
        params.data.dailyStartTime,
        params.data.dailyEndTime,
        cleanWeekdays,
        cleanSchedules,
        params.data.intensiveUnitsPerWeek,
        params.data.intensiveMaxBlockUnits,
        params.data.focusGoal?.trim() || null,
        params.data.defaultPickupLocationId ?? null,
        params.data.defaultDropoffLocationType,
        dropoffId,
        params.periodId,
        params.studentId,
      ],
    );
    return res.rows[0] ? mapIntensivePeriodRow(res.rows[0]) : null;
  }

  const res = await pool.query(
    `INSERT INTO student_intensive_periods (
       student_id, school_id, title, start_date, end_date,
       daily_start_time, daily_end_time, active_weekdays, weekday_schedules,
       intensive_units_per_week, intensive_max_block_units, focus_goal,
       default_pickup_location_id, default_dropoff_location_type, default_dropoff_location_id
     )
     VALUES ($1, $2, $3, $4::date, $5::date, $6::time, $7::time, $8::int[], $9::jsonb, $10, $11, $12, $13, $14, $15)
     RETURNING *`,
    [
      params.studentId,
      params.schoolId,
      params.data.title.trim(),
      params.data.startDate,
      params.data.endDate,
      params.data.dailyStartTime,
      params.data.dailyEndTime,
      cleanWeekdays,
      cleanSchedules,
      params.data.intensiveUnitsPerWeek,
      params.data.intensiveMaxBlockUnits,
      params.data.focusGoal?.trim() || null,
      params.data.defaultPickupLocationId ?? null,
      params.data.defaultDropoffLocationType,
      dropoffId,
    ],
  );
  return res.rows[0] ? mapIntensivePeriodRow(res.rows[0]) : null;
}

export async function registerIntensivePeriodRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');
  const studentGuard = requireRole('student');

  // --- Staff routes ---
  app.get(
    '/api/instructor/students/:studentId/intensive-periods',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { studentId } = request.params as { studentId: string };
      if (!z.string().uuid().safeParse(studentId).success) {
        return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
      }
      const student = await assertStudentInSchool(studentId, ctx.schoolId);
      if (!student) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }
      const intensivePeriods = await loadIntensivePeriodsForStudent(studentId);
      return reply.send({ intensivePeriods });
    },
  );

  app.post(
    '/api/instructor/students/:studentId/intensive-periods',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { studentId } = request.params as { studentId: string };
      const parsed = intensivePeriodInputSchema.safeParse(request.body ?? {});
      if (!z.string().uuid().safeParse(studentId).success || !parsed.success) {
        return reply.code(400).send({
          error: parsed.success
            ? 'Ungültige Schüler-ID.'
            : parsed.error.issues[0]?.message || 'Ungültige Intensiv-Zeitraum-Daten.',
        });
      }
      const student = await assertStudentInSchool(studentId, ctx.schoolId);
      if (!student) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }

      const check = await validateLocationOwnershipAndOverlap({
        studentId,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        defaultPickupLocationId: parsed.data.defaultPickupLocationId,
        defaultDropoffLocationType: parsed.data.defaultDropoffLocationType,
        defaultDropoffLocationId: parsed.data.defaultDropoffLocationId,
      });
      if (!check.ok) {
        return reply.code(check.status).send({ error: check.error });
      }

      const intensivePeriod = await saveIntensivePeriodRecord({
        studentId,
        schoolId: student.schoolId,
        data: parsed.data,
      });
      const intensivePeriods = await loadIntensivePeriodsForStudent(studentId);
      await recordSecurityAuditEvent({
        eventType: 'INTENSIVE_PERIOD_SAVED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          studentId,
          periodId: intensivePeriod?.id ?? null,
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
        },
      });
      return reply.code(201).send({ intensivePeriod, intensivePeriods });
    },
  );

  app.put(
    '/api/instructor/students/:studentId/intensive-periods/:periodId',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { studentId, periodId } = request.params as { studentId: string; periodId: string };
      const parsed = intensivePeriodInputSchema.safeParse(request.body ?? {});
      if (
        !z.string().uuid().safeParse(studentId).success ||
        !z.string().uuid().safeParse(periodId).success ||
        !parsed.success
      ) {
        return reply.code(400).send({
          error: parsed.success
            ? 'Ungültige ID.'
            : parsed.error.issues[0]?.message || 'Ungültige Intensiv-Zeitraum-Daten.',
        });
      }
      const student = await assertStudentInSchool(studentId, ctx.schoolId);
      if (!student) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }

      const check = await validateLocationOwnershipAndOverlap({
        studentId,
        excludePeriodId: periodId,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        defaultPickupLocationId: parsed.data.defaultPickupLocationId,
        defaultDropoffLocationType: parsed.data.defaultDropoffLocationType,
        defaultDropoffLocationId: parsed.data.defaultDropoffLocationId,
      });
      if (!check.ok) {
        return reply.code(check.status).send({ error: check.error });
      }

      const intensivePeriod = await saveIntensivePeriodRecord({
        studentId,
        schoolId: student.schoolId,
        periodId,
        data: parsed.data,
      });
      if (!intensivePeriod) {
        return reply.code(404).send({ error: 'Intensiv-Zeitraum nicht gefunden.' });
      }
      const intensivePeriods = await loadIntensivePeriodsForStudent(studentId);
      await recordSecurityAuditEvent({
        eventType: 'INTENSIVE_PERIOD_SAVED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: { studentId, periodId, startDate: parsed.data.startDate, endDate: parsed.data.endDate },
      });
      return reply.send({ intensivePeriod, intensivePeriods });
    },
  );

  app.delete(
    '/api/instructor/students/:studentId/intensive-periods/:periodId',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { studentId, periodId } = request.params as { studentId: string; periodId: string };
      if (
        !z.string().uuid().safeParse(studentId).success ||
        !z.string().uuid().safeParse(periodId).success
      ) {
        return reply.code(400).send({ error: 'Ungültige ID.' });
      }
      const student = await assertStudentInSchool(studentId, ctx.schoolId);
      if (!student) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }
      const del = await getPool().query(
        'DELETE FROM student_intensive_periods WHERE id = $1 AND student_id = $2 RETURNING id',
        [periodId, studentId],
      );
      if (del.rows.length === 0) {
        return reply.code(404).send({ error: 'Intensiv-Zeitraum nicht gefunden.' });
      }
      const intensivePeriods = await loadIntensivePeriodsForStudent(studentId);
      await recordSecurityAuditEvent({
        eventType: 'INTENSIVE_PERIOD_DELETED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: { studentId, periodId },
      });
      return reply.send({ ok: true, intensivePeriods });
    },
  );

  // --- Student self-service routes ---
  app.get('/api/student/intensive-periods', { preHandler: studentGuard }, async (request) => {
    const intensivePeriods = await loadIntensivePeriodsForStudent(request.authUser!.id);
    return { intensivePeriods };
  });

  app.post('/api/student/intensive-periods', { preHandler: studentGuard }, async (request, reply) => {
    const studentId = request.authUser!.id;
    const parsed = intensivePeriodInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Intensiv-Zeitraum-Daten.',
      });
    }
    const schoolId = await resolveStudentSchoolId(studentId);
    if (!schoolId) {
      return reply.code(400).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const check = await validateLocationOwnershipAndOverlap({
      studentId,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      defaultPickupLocationId: parsed.data.defaultPickupLocationId,
      defaultDropoffLocationType: parsed.data.defaultDropoffLocationType,
      defaultDropoffLocationId: parsed.data.defaultDropoffLocationId,
    });
    if (!check.ok) {
      return reply.code(check.status).send({ error: check.error });
    }

    const intensivePeriod = await saveIntensivePeriodRecord({
      studentId,
      schoolId,
      data: parsed.data,
    });
    const intensivePeriods = await loadIntensivePeriodsForStudent(studentId);
    await recordSecurityAuditEvent({
      eventType: 'INTENSIVE_PERIOD_SAVED',
      userId: studentId,
      ip: extractClientIp(request),
      details: {
        studentId,
        periodId: intensivePeriod?.id ?? null,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        byStudent: true,
      },
    });
    return reply.code(201).send({ intensivePeriod, intensivePeriods });
  });

  app.put(
    '/api/student/intensive-periods/:periodId',
    { preHandler: studentGuard },
    async (request, reply) => {
      const studentId = request.authUser!.id;
      const { periodId } = request.params as { periodId: string };
      const parsed = intensivePeriodInputSchema.safeParse(request.body ?? {});
      if (!z.string().uuid().safeParse(periodId).success || !parsed.success) {
        return reply.code(400).send({
          error: parsed.success
            ? 'Ungültige Zeitraum-ID.'
            : parsed.error.issues[0]?.message || 'Ungültige Intensiv-Zeitraum-Daten.',
        });
      }
      const schoolId = await resolveStudentSchoolId(studentId);
      if (!schoolId) {
        return reply.code(400).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const check = await validateLocationOwnershipAndOverlap({
        studentId,
        excludePeriodId: periodId,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        defaultPickupLocationId: parsed.data.defaultPickupLocationId,
        defaultDropoffLocationType: parsed.data.defaultDropoffLocationType,
        defaultDropoffLocationId: parsed.data.defaultDropoffLocationId,
      });
      if (!check.ok) {
        return reply.code(check.status).send({ error: check.error });
      }

      const intensivePeriod = await saveIntensivePeriodRecord({
        studentId,
        schoolId,
        periodId,
        data: parsed.data,
      });
      if (!intensivePeriod) {
        return reply.code(404).send({ error: 'Intensiv-Zeitraum nicht gefunden.' });
      }
      const intensivePeriods = await loadIntensivePeriodsForStudent(studentId);
      await recordSecurityAuditEvent({
        eventType: 'INTENSIVE_PERIOD_SAVED',
        userId: studentId,
        ip: extractClientIp(request),
        details: { studentId, periodId, byStudent: true },
      });
      return reply.send({ intensivePeriod, intensivePeriods });
    },
  );

  app.delete(
    '/api/student/intensive-periods/:periodId',
    { preHandler: studentGuard },
    async (request, reply) => {
      const studentId = request.authUser!.id;
      const { periodId } = request.params as { periodId: string };
      if (!z.string().uuid().safeParse(periodId).success) {
        return reply.code(400).send({ error: 'Ungültige Zeitraum-ID.' });
      }
      const del = await getPool().query(
        'DELETE FROM student_intensive_periods WHERE id = $1 AND student_id = $2 RETURNING id',
        [periodId, studentId],
      );
      if (del.rows.length === 0) {
        return reply.code(404).send({ error: 'Intensiv-Zeitraum nicht gefunden.' });
      }
      const intensivePeriods = await loadIntensivePeriodsForStudent(studentId);
      await recordSecurityAuditEvent({
        eventType: 'INTENSIVE_PERIOD_DELETED',
        userId: studentId,
        ip: extractClientIp(request),
        details: { studentId, periodId, byStudent: true },
      });
      return reply.send({ ok: true, intensivePeriods });
    },
  );
}
