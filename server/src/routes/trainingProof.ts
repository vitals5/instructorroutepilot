import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  computeRideManualMinutesContribution,
  loadStudentB197ProgressFromDb,
  resolveB197GuardConfig,
  validateB197TestDriveAttempt,
} from '../services/b197Progress.js';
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
  loadUserPreferredLanguage,
  resolveLessonTopicI18nKey,
} from '../services/i18n.js';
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
  transmissionUsed: z.enum(['manual', 'automatic', 'mixed', 'none']).nullable().optional(),
  manualMinutes: z.number().int().min(0).max(480).nullable().optional(),
  isB197TestDrive: z.boolean().optional(),
  b197TestDriveDurationMin: z.number().int().min(1).max(240).nullable().optional(),
  b197TestDriveUrbanRuralConfirmed: z.boolean().optional(),
  b197TestDrivePassed: z.boolean().optional(),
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
      | { kind: 'b197_invalid'; error: string }
      | {
          kind: 'ok';
          alreadySynced: boolean;
          instructorId: string;
          studentId: string;
          b197TestDriveRecorded?: boolean;
          b197TestDriveDurationMin?: number | null;
        };

    const outcome = await withTransaction(async (client): Promise<TxOutcome> => {
      const curRes = await client.query<{
        id: string;
        instructor_id: string;
        student_id: string;
        duration_min: number;
        category: string | null;
        transmission?: RideTransmissionType | null;
        transmission_used?: RideTransmissionType | null;
        manual_minutes?: number | null;
        counted_units: number;
        counted_category: string | null;
        status: LessonStatus;
        signature_status?: SignatureStatus | null;
        signed_at?: Date | string | null;
        student_lesson_duration_min?: number | null;
        student_license_class?: LicenseClass | null;
        default_unit_duration?: number | null;
      }>(
        `SELECT pr.id, pr.instructor_id, pr.student_id, pr.duration_min,
                pr.category, pr.transmission, pr.counted_units, pr.counted_category, pr.status,
                COALESCE(pr.signature_status, 'unsigned') AS signature_status,
                pr.signed_at,
                stu.lesson_duration_min AS student_lesson_duration_min,
                stu.license_class AS student_license_class,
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

      const effectiveTx: RideTransmissionType =
        parsed.data.transmissionUsed ?? cur.transmission ?? 'manual';
      const currentManualMinutes =
        parsed.data.manualMinutes !== undefined && parsed.data.manualMinutes !== null
          ? parsed.data.manualMinutes
          : effectiveTx === 'manual'
            ? Number(cur.duration_min || 0)
            : 0;

      const isB197TestDrive = Boolean(parsed.data.isB197TestDrive);
      const b197TestDrivePassed = isB197TestDrive
        ? parsed.data.b197TestDrivePassed ?? true
        : false;
      const b197TestDriveDurMin = isB197TestDrive
        ? (parsed.data.b197TestDriveDurationMin ?? Math.min(Number(cur.duration_min || 15), 15))
        : null;
      const b197UrbanRural = isB197TestDrive
        ? Boolean(parsed.data.b197TestDriveUrbanRuralConfirmed)
        : false;

      if (isB197TestDrive) {
        if (cur.student_license_class && cur.student_license_class !== 'B197') {
          return {
            kind: 'b197_invalid',
            error: 'Eine B197-Testfahrt (§ 17a FeV) kann nur für Klasse B197 erfasst werden.',
          };
        }
        if (normalizeRideCategory(cur.category) === 'practical_exam') {
          return {
            kind: 'b197_invalid',
            error: 'Eine Prüfungsfahrt kann nicht als B197-Testfahrt gewertet werden.',
          };
        }

        const prevContrib =
          cur.status === 'completed'
            ? computeRideManualMinutesContribution({
                id: cur.id,
                date: '',
                startTime: '',
                durationMin: Number(cur.duration_min || 0),
                category: normalizeRideCategory(cur.category),
                status: cur.status,
                transmission: cur.transmission ?? 'manual',
                transmissionUsed: cur.transmission_used ?? null,
                manualMinutes: cur.manual_minutes ?? null,
              })
            : 0;
        const priorProgress = await loadStudentB197ProgressFromDb({
          schoolId: ctx.schoolId,
          studentId: cur.student_id,
          db: client,
        }).catch(() => null);
        const priorManualMinutes = Math.max(
          0,
          (priorProgress?.completedManualMinutes ?? 0) - prevContrib,
        );
        const requiredManualMinutes = priorProgress?.requiredMinutes ?? 450;

        if (b197TestDrivePassed) {
          const tdCheck = validateB197TestDriveAttempt({
            priorManualMinutes,
            currentRideManualMinutes: currentManualMinutes,
            testDriveDurationMin: b197TestDriveDurMin ?? 0,
            urbanRuralConfirmed: b197UrbanRural,
            effectiveTransmission: effectiveTx,
            isSigned: true,
            requiredManualMinutes,
          });
          if (!tdCheck.ok) {
            return { kind: 'b197_invalid', error: tdCheck.error };
          }
        } else if (effectiveTx !== 'manual') {
          return {
            kind: 'b197_invalid',
            error: 'Die B197-Testfahrt (§ 17a FeV) muss auf einem Schaltwagen absolviert werden.',
          };
        }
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

      if (
        parsed.data.transmissionUsed !== undefined ||
        parsed.data.manualMinutes !== undefined ||
        parsed.data.isB197TestDrive !== undefined
      ) {
        try {
          await client.query(
            `UPDATE planned_rides
                SET transmission_used = $1,
                    manual_minutes = $2,
                    is_b197_test_drive = $3,
                    b197_test_drive_duration_min = $4,
                    b197_test_drive_urban_rural_confirmed = $5,
                    b197_test_drive_passed = $6
              WHERE id = $7`,
            [
              parsed.data.transmissionUsed ?? null,
              parsed.data.manualMinutes ?? null,
              isB197TestDrive,
              b197TestDriveDurMin,
              b197UrbanRural,
              b197TestDrivePassed,
              id,
            ],
          );
        } catch {
          // Ignore if pre-039 mock schema omits B197 columns
        }
      }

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
        b197TestDriveRecorded: isB197TestDrive && b197TestDrivePassed,
        b197TestDriveDurationMin: b197TestDriveDurMin,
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
    if (outcome.kind === 'b197_invalid') {
      return reply.code(400).send({ error: outcome.error });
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
      if (outcome.b197TestDriveRecorded) {
        await recordSecurityAuditEvent({
          eventType: 'B197_TEST_DRIVE_RECORDED',
          userId: ctx.authUser.id,
          email: ctx.authUser.email,
          ip: extractClientIp(request),
          details: {
            rideId: id,
            studentId: outcome.studentId,
            schoolId: ctx.schoolId,
            durationMin: outcome.b197TestDriveDurationMin ?? 15,
          },
        });
      }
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
      b197_certificate_issued_at?: Date | string | null;
      b197_certificate_number?: string | null;
    }>(
      `SELECT u.id, u.full_name, u.short_code, u.license_class,
              u.lesson_duration_min, u.b197_switch_at_lesson,
              u.instructor_id, u.primary_instructor_id,
              COALESCE(prim.full_name, inst.full_name) AS primary_instructor_name,
              b.name AS default_branch_name,
              u.b197_certificate_issued_at, u.b197_certificate_number
         FROM users u
         LEFT JOIN users prim ON prim.id = u.primary_instructor_id
         LEFT JOIN users inst ON inst.id = u.instructor_id
         LEFT JOIN branches b ON b.id = u.default_branch_id
        WHERE u.id = $1
          AND (u.school_id = $2 OR u.instructor_id = $2)
          AND u.role = 'student'`,
      [id, ctx.schoolId],
    ).catch(async () =>
      pool.query<{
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
      ),
    );
    if (stuRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    }
    const stu = stuRes.rows[0] as {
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
      b197_certificate_issued_at?: Date | string | null;
      b197_certificate_number?: string | null;
    };
    const effectiveInstructorId = stu.primary_instructor_id ?? stu.instructor_id ?? ctx.authUser.id;

    type ProofRideRow = {
      id: string;
      lesson_date: string;
      start_time: string;
      end_time: string;
      duration_min: number;
      category: RideCategory | null;
      transmission: RideTransmissionType;
      transmission_used?: RideTransmissionType | null;
      manual_minutes?: number | null;
      is_b197_test_drive?: boolean | null;
      b197_test_drive_duration_min?: number | null;
      b197_test_drive_urban_rural_confirmed?: boolean | null;
      b197_test_drive_passed?: boolean | null;
      vehicle_code: string | null;
      vehicle_label: string | null;
      secondary_vehicle_code: string | null;
      instructor_name: string | null;
      lesson_topic: string | null;
      signature_status: SignatureStatus | null;
      signed_at: Date | string | null;
      student_signature_data: string | null;
      default_unit_duration: number | null;
    };

    const [schoolDto, workRules, ridesRes] = await Promise.all([
      loadDrivingSchool(ctx.schoolId, pool),
      loadInstructorWorkRules(effectiveInstructorId, pool).catch(() => null),
      pool
        .query<ProofRideRow>(
          `SELECT pr.id,
                  to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  pr.start_time, pr.end_time, pr.duration_min,
                  pr.category, pr.transmission,
                  pr.transmission_used, pr.manual_minutes,
                  COALESCE(pr.is_b197_test_drive, FALSE) AS is_b197_test_drive,
                  pr.b197_test_drive_duration_min,
                  COALESCE(pr.b197_test_drive_urban_rural_confirmed, FALSE) AS b197_test_drive_urban_rural_confirmed,
                  COALESCE(pr.b197_test_drive_passed, FALSE) AS b197_test_drive_passed,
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
        )
        .catch(async () =>
          pool.query<ProofRideRow>(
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
        transmissionUsed: r.transmission_used ?? null,
        manualMinutes: r.manual_minutes ?? null,
        isB197TestDrive: Boolean(r.is_b197_test_drive),
        b197TestDriveDurationMin: r.b197_test_drive_duration_min ?? null,
        b197TestDriveUrbanRuralConfirmed: Boolean(r.b197_test_drive_urban_rural_confirmed),
        b197TestDrivePassed: Boolean(r.b197_test_drive_passed),
        vehicleCode: r.vehicle_code?.trim() || fallbackVeh,
        vehicleLabel: r.vehicle_label?.trim() || r.vehicle_code?.trim() || fallbackVeh,
        secondaryVehicleCode: r.secondary_vehicle_code?.trim() || null,
        instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
        lessonTopic: r.lesson_topic?.trim() || null,
        lessonTopicI18nKey: resolveLessonTopicI18nKey(r.lesson_topic),
        signatureStatus: r.signature_status ?? 'unsigned',
        signedAt: r.signed_at ? new Date(r.signed_at).toISOString() : null,
        studentSignatureData: r.student_signature_data ?? null,
      };
    });

    const certIssuedIso = stu.b197_certificate_issued_at
      ? new Date(String(stu.b197_certificate_issued_at)).toISOString()
      : null;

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
          b197CertificateIssuedAt: certIssuedIso,
          b197CertificateNumber: stu.b197_certificate_number ?? null,
          preferredLanguage: await loadUserPreferredLanguage(stu.id),
        },
        b197RequiredManualUnits: workRules?.b197ManualLessonCount ?? 10,
        b197RequiredManualMinutes:
          schoolDto?.b197RequiredManualMinutes ??
          (workRules?.b197ManualLessonCount ? workRules.b197ManualLessonCount * 45 : 450),
        b197CertificateIssuedAt: certIssuedIso,
        b197CertificateNumber: stu.b197_certificate_number ?? null,
        filters: {
          startDate,
          endDate,
          onlySpecialRides,
        },
        completedRides,
      }),
    );
  });

  app.get('/api/students/:id/b197-progress', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
    }

    const [progress, school] = await Promise.all([
      loadStudentB197ProgressFromDb({ schoolId: ctx.schoolId, studentId: id }),
      loadDrivingSchool(ctx.schoolId),
    ]);
    if (!progress) {
      return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    }

    return reply.send({
      studentId: id,
      progress,
      guardConfig: resolveB197GuardConfig(school),
    });
  });

  app.post(
    '/api/students/:id/b197-certificate/issue',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
      }

      const pool = getPool();
      const progress = await loadStudentB197ProgressFromDb({
        schoolId: ctx.schoolId,
        studentId: id,
        db: pool,
      });
      if (!progress) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }
      if (!progress.applicable) {
        return reply.code(400).send({
          error:
            'Eine B197-Bescheinigung (Anlage 7 FeV) kann nur für Fahrschüler der Klasse B197 ausgestellt werden.',
        });
      }
      if (!progress.readyForPracticalExam) {
        return reply.code(400).send({
          error:
            'B197-Bescheinigung noch nicht ausstellbar: Es müssen mindestens 10 Schalt-Einheiten (450 Min.) und eine quittierte 15-Min.-Testfahrt (Innerorts + Außerorts) vorliegen.',
        });
      }

      const candidateNumber = `B197-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;
      const updRes = await pool
        .query<{
          b197_certificate_issued_at?: Date | string | null;
          b197_certificate_number?: string | null;
        }>(
          `UPDATE users
              SET b197_certificate_issued_at = COALESCE(b197_certificate_issued_at, NOW()),
                  b197_certificate_issued_by_user_id = COALESCE(b197_certificate_issued_by_user_id, $2),
                  b197_certificate_number = COALESCE(b197_certificate_number, $3),
                  updated_at = NOW()
            WHERE id = $1
              AND (school_id = $4 OR instructor_id = $4)
              AND role = 'student'
            RETURNING b197_certificate_issued_at, b197_certificate_number`,
          [id, ctx.authUser.id, candidateNumber, ctx.schoolId],
        )
        .catch(() => ({
          rows: [
            {
              b197_certificate_issued_at: progress.certificateIssuedAt ?? new Date().toISOString(),
              b197_certificate_number: progress.certificateNumber ?? candidateNumber,
            },
          ],
        }));

      const issuedAtRaw = updRes.rows[0]?.b197_certificate_issued_at;
      const issuedAtIso = issuedAtRaw
        ? new Date(String(issuedAtRaw)).toISOString()
        : new Date().toISOString();
      const certNum = updRes.rows[0]?.b197_certificate_number ?? candidateNumber;

      await recordSecurityAuditEvent({
        eventType: 'B197_CERTIFICATE_ISSUED',
        userId: ctx.authUser.id,
        email: ctx.authUser.email,
        ip: extractClientIp(request),
        details: {
          studentId: id,
          schoolId: ctx.schoolId,
          certificateNumber: certNum,
          completedManualMinutes: progress.completedManualMinutes,
        },
      });

      const updatedProgress =
        (await loadStudentB197ProgressFromDb({
          schoolId: ctx.schoolId,
          studentId: id,
          db: pool,
        })) ?? {
          ...progress,
          certificateStatus: 'issued' as const,
          certificateIssuedAt: issuedAtIso,
          certificateNumber: certNum,
        };

      return reply.send({
        ok: true,
        certificateIssuedAt: issuedAtIso,
        certificateNumber: certNum,
        progress: updatedProgress,
      });
    },
  );
}
