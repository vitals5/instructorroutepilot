import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  loadSchoolCompetencyAreas,
  upsertStudentCompetencyChecks,
} from '../services/competencies.js';
import { normalizePgTime } from '../services/dateUtils.js';
import { cancelPendingCreatedNoticeJobs, syncRideReminderJob } from '../services/notifications.js';
import { extractClientIp } from '../services/rateLimit.js';
import { normalizeRideCategory, syncRideCompletionCounters } from '../services/rideCounters.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  computeStudentTrainingProof,
  hashSignatureIp,
  isRideSigned,
  MAX_SIGNATURE_DATA_LENGTH,
  validateSignatureDataUrl,
} from '../services/trainingProof.js';
import { isRideActiveStatus } from '../services/trainingRules.js';
import { getRideUnitsCount } from '../services/vehicles.js';
import {
  loadDrivingSchool,
  loadHydratedSchoolStudents,
  loadInstructorLessons,
  loadInstructorWorkRules,
  loadStudentLessonsForPortal,
} from '../services/workspace.js';
import type {
  LessonStatus,
  LicenseClass,
  RideCategory,
  RideTransmissionType,
  SignatureStatus,
  StudentTrainingProofRideDto,
} from '../types.js';

const signInCarSchema = z.object({
  signatureData: z
    .string()
    .trim()
    .min(40, 'Bitte eine gültige Unterschrift leisten.')
    .max(MAX_SIGNATURE_DATA_LENGTH, 'Signaturdaten überschreiten die maximale Größe.'),
  lessonTopic: z.string().trim().max(250).nullable().optional(),
  signedAt: z.string().trim().max(64).nullable().optional(),
  competencyUpdates: z
    .array(
      z.object({
        competencyKey: z.string().trim().min(2).max(48),
        status: z.enum(['red', 'yellow', 'green']),
      }),
    )
    .max(12)
    .optional(),
});

const resetSignatureSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Bitte einen kurzen Korrekturgrund (mind. 3 Zeichen) angeben.')
    .max(300),
});

const studentConfirmProofSchema = z.object({
  signatureData: z.string().trim().max(MAX_SIGNATURE_DATA_LENGTH).nullable().optional(),
});

const trainingProofQuerySchema = z.object({
  startDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')])
    .optional(),
  endDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')])
    .optional(),
  onlySpecialRides: z.enum(['true', 'false', '1', '0', '']).optional(),
});

function parseSignedAtTimestamp(raw: string | null | undefined): {
  ok: true;
  iso: string;
} | { ok: false; error: string } {
  if (!raw) {
    return { ok: true, iso: new Date().toISOString() };
  }
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) {
    return { ok: false, error: 'Ungültiger Signatur-Zeitstempel.' };
  }
  const nowMs = Date.now();
  const minMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const maxMs = nowMs + 10 * 60 * 1000;
  if (dt.getTime() < minMs || dt.getTime() > maxMs) {
    return {
      ok: false,
      error: 'Der Signatur-Zeitstempel liegt außerhalb des zulässigen Zeitfensters.',
    };
  }
  return { ok: true, iso: dt.toISOString() };
}

export async function registerTrainingProofRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');
  const studentGuard = requireRole('student');

  app.post('/api/rides/:id/sign-in-car', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const parsed = signInCarSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success
          ? 'Ungültige Fahrten-ID.'
          : parsed.error.issues[0]?.message || 'Ungültige Signaturdaten.',
      });
    }

    const sigCheck = validateSignatureDataUrl(parsed.data.signatureData);
    if (!sigCheck.ok) {
      return reply.code(400).send({ error: sigCheck.error });
    }

    const tsCheck = parseSignedAtTimestamp(parsed.data.signedAt);
    if (!tsCheck.ok) {
      return reply.code(400).send({ error: tsCheck.error });
    }

    const hasTopicUpdate = parsed.data.lessonTopic !== undefined;
    const cleanTopic = hasTopicUpdate ? parsed.data.lessonTopic?.trim() || null : null;

    type TxOutcome =
      | { kind: 'not_found' }
      | { kind: 'forbidden_instructor' }
      | { kind: 'cancelled' }
      | { kind: 'already_signed' }
      | { kind: 'ok'; alreadySynced: boolean; instructorId: string; studentId: string };

    const outcome = await withTransaction(async (client): Promise<TxOutcome> => {
      const curRes = await client.query<{
        id: string;
        instructor_id: string;
        student_id: string;
        duration_min: number;
        category: string | null;
        counted_units: number;
        counted_category: string | null;
        status: LessonStatus;
        signature_status?: SignatureStatus | null;
        signed_at?: Date | string | null;
        student_lesson_duration_min?: number | null;
        default_unit_duration?: number | null;
      }>(
        `SELECT pr.id, pr.instructor_id, pr.student_id, pr.duration_min,
                pr.category, pr.counted_units, pr.counted_category, pr.status,
                COALESCE(pr.signature_status, 'unsigned') AS signature_status,
                pr.signed_at,
                stu.lesson_duration_min AS student_lesson_duration_min,
                wr.default_lesson_duration_min AS default_unit_duration
           FROM planned_rides pr
           LEFT JOIN users stu ON stu.id = pr.student_id
           LEFT JOIN work_rules wr ON wr.instructor_id = pr.instructor_id
          WHERE pr.id = $1
            AND (pr.school_id = $2 OR (pr.school_id IS NULL AND pr.instructor_id = $2))
          FOR UPDATE OF pr`,
        [id, ctx.schoolId],
      );
      if (curRes.rowCount === 0) return { kind: 'not_found' };
      const cur = curRes.rows[0];

      if (ctx.authUser.role === 'instructor' && cur.instructor_id !== ctx.authUser.id) {
        return { kind: 'forbidden_instructor' };
      }
      if (!isRideActiveStatus(cur.status)) {
        return { kind: 'cancelled' };
      }

      if (isRideSigned(cur.signature_status)) {
        if (
          cur.signature_status === 'signed_in_car' &&
          parsed.data.signedAt &&
          cur.signed_at &&
          Math.abs(new Date(cur.signed_at).getTime() - new Date(tsCheck.iso).getTime()) <= 2000
        ) {
          return {
            kind: 'ok',
            alreadySynced: true,
            instructorId: cur.instructor_id,
            studentId: cur.student_id,
          };
        }
        return { kind: 'already_signed' };
      }

      await client.query(
        `UPDATE planned_rides
            SET status = 'completed',
                lesson_topic = CASE WHEN $1::boolean THEN $2 ELSE lesson_topic END,
                signature_status = 'signed_in_car',
                student_signature_data = $3,
                signed_at = $4::timestamptz,
                signed_by_ip_hash = NULL,
                updated_at = NOW()
          WHERE id = $5`,
        [hasTopicUpdate, cleanTopic, sigCheck.value, tsCheck.iso, id],
      );

      const category = normalizeRideCategory(cur.category);
      const unitsCount = getRideUnitsCount(
        { durationMin: cur.duration_min },
        cur.student_lesson_duration_min
          ? { lessonDurationMin: cur.student_lesson_duration_min }
          : undefined,
        cur.default_unit_duration ?? 45,
      );

      await syncRideCompletionCounters(client, {
        rideId: id,
        prevStudentId: cur.student_id,
        prevCountedUnits: cur.counted_units ?? 0,
        prevCountedCategory: cur.counted_category
          ? normalizeRideCategory(cur.counted_category)
          : null,
        nextStudentId: cur.student_id,
        nextStatus: 'completed',
        nextCategory: category,
        nextUnits: unitsCount,
      });

      if (parsed.data.competencyUpdates && parsed.data.competencyUpdates.length > 0) {
        const areas = await loadSchoolCompetencyAreas(ctx.schoolId, client);
        const allowedKeys = new Set(areas.map((a) => a.key));
        await upsertStudentCompetencyChecks({
          schoolId: ctx.schoolId,
          studentId: cur.student_id,
          instructorId: ctx.authUser.id,
          updates: parsed.data.competencyUpdates,
          allowedKeys,
          db: client,
        }).catch(() => []);
      }

      return {
        kind: 'ok',
        alreadySynced: false,
        instructorId: cur.instructor_id,
        studentId: cur.student_id,
      };
    });

    if (outcome.kind === 'not_found') {
      return reply.code(404).send({ error: 'Fahrstunde nicht gefunden.' });
    }
    if (outcome.kind === 'forbidden_instructor') {
      return reply.code(403).send({
        error: 'Als Fahrlehrer können Sie nur eigene Fahrstunden quittieren lassen.',
      });
    }
    if (outcome.kind === 'cancelled') {
      return reply.code(400).send({
        error: 'Abgesagte Fahrstunden können nicht quittiert werden.',
      });
    }
    if (outcome.kind === 'already_signed') {
      return reply.code(409).send({
        error: 'ALREADY_SIGNED',
        message: 'Diese Fahrstunde wurde bereits quittiert.',
      });
    }

    if (!outcome.alreadySynced) {
      await syncRideReminderJob(id).catch(() => {});
      await cancelPendingCreatedNoticeJobs(id, 'Terminstatus ist completed').catch(() => {});
      await recordSecurityAuditEvent({
        eventType: 'RIDE_SIGNED_IN_CAR',
        userId: ctx.authUser.id,
        email: ctx.authUser.email,
        ip: extractClientIp(request),
        details: {
          rideId: id,
          studentId: outcome.studentId,
          instructorId: outcome.instructorId,
          schoolId: ctx.schoolId,
          hadOfflineTimestamp: Boolean(parsed.data.signedAt),
        },
      });
    }

    const hydratedInstructorId = ctx.targetInstructorId ?? outcome.instructorId;
    const [lessons, hydrated] = await Promise.all([
      loadInstructorLessons(hydratedInstructorId, undefined, undefined, ctx.schoolId),
      loadHydratedSchoolStudents(ctx.schoolId, hydratedInstructorId),
    ]);
    const ride =
      hydrated.schoolLessons.find((l) => l.id === id) ??
      lessons.find((l) => l.id === id) ??
      null;

    return reply.send({
      ok: true,
      alreadySynced: outcome.alreadySynced,
      ride,
      lessons,
      schoolLessons: hydrated.schoolLessons,
      students: hydrated.students,
    });
  });

  app.post('/api/rides/:id/reset-signature', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const parsed = resetSignatureSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success
          ? 'Ungültige Fahrten-ID.'
          : parsed.error.issues[0]?.message || 'Bitte einen Korrekturgrund angeben.',
      });
    }

    const res = await withTransaction(async (client) => {
      const curRes = await client.query<{
        id: string;
        instructor_id: string;
        student_id: string;
        signature_status?: SignatureStatus | null;
      }>(
        `SELECT id, instructor_id, student_id,
                COALESCE(signature_status, 'unsigned') AS signature_status
           FROM planned_rides
          WHERE id = $1
            AND (school_id = $2 OR (school_id IS NULL AND instructor_id = $2))
          FOR UPDATE`,
        [id, ctx.schoolId],
      );
      if (curRes.rowCount === 0) return { kind: 'not_found' as const };
      const cur = curRes.rows[0];
      if (ctx.authUser.role === 'instructor' && cur.instructor_id !== ctx.authUser.id) {
        return { kind: 'forbidden' as const };
      }
      if (!isRideSigned(cur.signature_status)) {
        return { kind: 'not_signed' as const };
      }

      await client.query(
        `UPDATE planned_rides
            SET signature_status = 'unsigned',
                student_signature_data = NULL,
                signed_at = NULL,
                signed_by_ip_hash = NULL,
                updated_at = NOW()
          WHERE id = $1`,
        [id],
      );

      return {
        kind: 'ok' as const,
        instructorId: cur.instructor_id,
        studentId: cur.student_id,
        previousStatus: cur.signature_status ?? 'unsigned',
      };
    });

    if (res.kind === 'not_found') {
      return reply.code(404).send({ error: 'Fahrstunde nicht gefunden.' });
    }
    if (res.kind === 'forbidden') {
      return reply.code(403).send({
        error: 'Als Fahrlehrer können Sie nur Unterschriften Ihrer eigenen Fahrstunden zurücksetzen.',
      });
    }
    if (res.kind === 'not_signed') {
      return reply.code(400).send({
        error: 'Für diese Fahrstunde liegt aktuell keine Unterschrift vor.',
      });
    }

    await recordSecurityAuditEvent({
      eventType: 'RIDE_SIGNATURE_RESET',
      userId: ctx.authUser.id,
      email: ctx.authUser.email,
      ip: extractClientIp(request),
      details: {
        rideId: id,
        studentId: res.studentId,
        previousStatus: res.previousStatus,
        reason: parsed.data.reason,
        schoolId: ctx.schoolId,
      },
    });

    const hydratedInstructorId = ctx.targetInstructorId ?? res.instructorId;
    const [lessons, hydrated] = await Promise.all([
      loadInstructorLessons(hydratedInstructorId, undefined, undefined, ctx.schoolId),
      loadHydratedSchoolStudents(ctx.schoolId, hydratedInstructorId),
    ]);
    const ride =
      hydrated.schoolLessons.find((l) => l.id === id) ??
      lessons.find((l) => l.id === id) ??
      null;

    return reply.send({
      ok: true,
      ride,
      lessons,
      schoolLessons: hydrated.schoolLessons,
      students: hydrated.students,
    });
  });

  app.post(
    '/api/student/lessons/:id/confirm-proof',
    { preHandler: studentGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = studentConfirmProofSchema.safeParse(request.body ?? {});
      if (!z.string().uuid().safeParse(id).success || !parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Bestätigungsanfrage.' });
      }

      let validSig: string | null = null;
      if (parsed.data.signatureData && parsed.data.signatureData.trim().length > 0) {
        const sigCheck = validateSignatureDataUrl(parsed.data.signatureData);
        if (!sigCheck.ok) {
          return reply.code(400).send({ error: sigCheck.error });
        }
        validSig = sigCheck.value;
      }

      const studentId = request.authUser!.id;
      const clientIp = extractClientIp(request);
      const ipHash = hashSignatureIp(clientIp);

      const curRes = await getPool().query<{
        id: string;
        status: LessonStatus;
        signature_status?: SignatureStatus | null;
        is_published?: boolean | null;
      }>(
        `SELECT id, status,
                COALESCE(signature_status, 'unsigned') AS signature_status
           FROM planned_rides
          WHERE id = $1 AND student_id = $2
            AND COALESCE(is_published, TRUE) = TRUE`,
        [id, studentId],
      );
      if (
        curRes.rowCount === 0 ||
        (curRes.rows[0] as { is_published?: boolean | null })?.is_published === false
      ) {
        return reply.code(404).send({ error: 'Fahrstunde nicht gefunden.' });
      }
      const cur = curRes.rows[0];
      if (cur.status !== 'completed') {
        return reply.code(400).send({
          error: 'Es können nur bereits absolvierte Fahrstunden nachträglich bestätigt werden.',
        });
      }
      if (isRideSigned(cur.signature_status)) {
        return reply.code(409).send({
          error: 'ALREADY_SIGNED',
          message: 'Diese Fahrstunde wurde bereits bestätigt.',
        });
      }

      await getPool().query(
        `UPDATE planned_rides
            SET signature_status = 'confirmed_via_portal',
                student_signature_data = $1,
                signed_at = NOW(),
                signed_by_ip_hash = $2,
                updated_at = NOW()
          WHERE id = $3 AND student_id = $4`,
        [validSig, ipHash, id, studentId],
      );

      await recordSecurityAuditEvent({
        eventType: 'RIDE_CONFIRMED_VIA_PORTAL',
        userId: studentId,
        email: request.authUser!.email,
        ip: clientIp,
        details: { rideId: id, withTouchSignature: Boolean(validSig) },
      });

      return reply.send({
        ok: true,
        lessons: await loadStudentLessonsForPortal(studentId),
      });
    },
  );

  app.get('/api/students/:id/training-proof', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const parsed = trainingProofQuerySchema.safeParse(request.query ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Parameter für Ausbildungsnachweis.' });
    }

    const startDate = parsed.data.startDate?.trim() || null;
    const endDate = parsed.data.endDate?.trim() || null;
    if (startDate && endDate && startDate > endDate) {
      return reply.code(400).send({
        error: 'Das Startdatum darf nicht nach dem Enddatum liegen.',
      });
    }
    const onlySpecialRides =
      parsed.data.onlySpecialRides === 'true' || parsed.data.onlySpecialRides === '1';

    const pool = getPool();
    const stuRes = await pool.query<{
      id: string;
      full_name: string;
      short_code: string | null;
      license_class: LicenseClass;
      lesson_duration_min: number | null;
      b197_switch_at_lesson: number | null;
      instructor_id: string | null;
      primary_instructor_id: string | null;
      primary_instructor_name: string | null;
      default_branch_name: string | null;
    }>(
      `SELECT u.id, u.full_name, u.short_code, u.license_class,
              u.lesson_duration_min, u.b197_switch_at_lesson,
              u.instructor_id, u.primary_instructor_id,
              COALESCE(prim.full_name, inst.full_name) AS primary_instructor_name,
              b.name AS default_branch_name
         FROM users u
         LEFT JOIN users prim ON prim.id = u.primary_instructor_id
         LEFT JOIN users inst ON inst.id = u.instructor_id
         LEFT JOIN branches b ON b.id = u.default_branch_id
        WHERE u.id = $1
          AND (u.school_id = $2 OR u.instructor_id = $2)
          AND u.role = 'student'`,
      [id, ctx.schoolId],
    );
    if (stuRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    }
    const stu = stuRes.rows[0];
    const effectiveInstructorId = stu.primary_instructor_id ?? stu.instructor_id ?? ctx.authUser.id;

    const [schoolDto, workRules, ridesRes] = await Promise.all([
      loadDrivingSchool(ctx.schoolId, pool),
      loadInstructorWorkRules(effectiveInstructorId, pool).catch(() => null),
      pool.query<{
        id: string;
        lesson_date: string;
        start_time: string;
        end_time: string;
        duration_min: number;
        category: RideCategory | null;
        transmission: RideTransmissionType;
        vehicle_code: string | null;
        vehicle_label: string | null;
        secondary_vehicle_code: string | null;
        instructor_name: string | null;
        lesson_topic: string | null;
        signature_status: SignatureStatus | null;
        signed_at: Date | string | null;
        student_signature_data: string | null;
        default_unit_duration: number | null;
      }>(
        `SELECT pr.id,
                to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                pr.start_time, pr.end_time, pr.duration_min,
                pr.category, pr.transmission,
                v.code AS vehicle_code, v.label AS vehicle_label,
                sv.code AS secondary_vehicle_code,
                inst.full_name AS instructor_name,
                pr.lesson_topic,
                COALESCE(pr.signature_status, 'unsigned') AS signature_status,
                pr.signed_at,
                pr.student_signature_data,
                wr.default_lesson_duration_min AS default_unit_duration
           FROM planned_rides pr
           LEFT JOIN vehicles v ON v.id = pr.vehicle_id
           LEFT JOIN vehicles sv ON sv.id = pr.secondary_vehicle_id
           LEFT JOIN users inst ON inst.id = pr.instructor_id
           LEFT JOIN work_rules wr ON wr.instructor_id = pr.instructor_id
          WHERE pr.student_id = $1
            AND (pr.school_id = $2 OR (pr.school_id IS NULL AND pr.instructor_id = $2))
            AND pr.status = 'completed'
          ORDER BY pr.lesson_date ASC, pr.start_time ASC`,
        [id, ctx.schoolId],
      ),
    ]);

    const completedRides: StudentTrainingProofRideDto[] = ridesRes.rows.map((r) => {
      const unitsCount = getRideUnitsCount(
        { durationMin: r.duration_min },
        stu.lesson_duration_min ? { lessonDurationMin: stu.lesson_duration_min } : undefined,
        r.default_unit_duration ?? workRules?.defaultLessonDurationMin ?? 45,
      );
      const fallbackVeh =
        r.transmission === 'automatic'
          ? 'Automatik'
          : r.transmission === 'none'
            ? 'Fahrzeug'
            : r.transmission === 'mixed'
              ? 'Kombination'
              : 'Schalter';
      return {
        id: r.id,
        date: String(r.lesson_date).slice(0, 10),
        startTime: normalizePgTime(r.start_time),
        endTime: normalizePgTime(r.end_time),
        durationMin: Number(r.duration_min || 45),
        unitsCount,
        category: normalizeRideCategory(r.category),
        transmission: r.transmission ?? 'manual',
        vehicleCode: r.vehicle_code?.trim() || fallbackVeh,
        vehicleLabel: r.vehicle_label?.trim() || r.vehicle_code?.trim() || fallbackVeh,
        secondaryVehicleCode: r.secondary_vehicle_code?.trim() || null,
        instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
        lessonTopic: r.lesson_topic?.trim() || null,
        signatureStatus: r.signature_status ?? 'unsigned',
        signedAt: r.signed_at ? new Date(r.signed_at).toISOString() : null,
        studentSignatureData: r.student_signature_data ?? null,
      };
    });

    return reply.send(
      computeStudentTrainingProof({
        school: {
          id: schoolDto?.id ?? ctx.schoolId,
          name: schoolDto?.name ?? 'Fahrschule',
          address: schoolDto?.address ?? '',
        },
        student: {
          id: stu.id,
          fullName: stu.full_name,
          shortCode: stu.short_code ?? null,
          birthDate: null,
          licenseClass: stu.license_class,
          primaryInstructorName: stu.primary_instructor_name ?? null,
          defaultBranchName: stu.default_branch_name ?? null,
        },
        b197RequiredManualUnits: workRules?.b197ManualLessonCount ?? 10,
        filters: {
          startDate,
          endDate,
          onlySpecialRides,
        },
        completedRides,
      }),
    );
  });
}
