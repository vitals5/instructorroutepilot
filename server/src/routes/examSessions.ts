import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  type B197ExamReadinessCandidateDetail,
  evaluateB197ExamReadinessGuard,
  loadStudentB197ProgressFromDb,
  resolveB197GuardConfig,
} from '../services/b197Progress.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  checkRideConflictsTx,
  type ConflictCandidateRide,
  mapPgConflictError,
  ScheduleConflictError,
} from '../services/conflicts.js';
import {
  addDays,
  berlinLocalToUtcDate,
  minutesToTime,
  normalizePgTime,
  timeToMinutes,
} from '../services/dateUtils.js';
import { formatAddress } from '../services/distance.js';
import {
  computeExamBlockSchedule,
  evaluateExamVehicleCompliance,
  EXAM_DEFAULT_TOPIC,
  getDefaultExamDurationMin,
  loadSchoolExamSessions,
  WARM_UP_DEFAULT_TOPIC,
} from '../services/examSessions.js';
import {
  checkFahrlgDailyLimitTx,
  FahrlgLimitError,
} from '../services/fahrlgCompliance.js';
import {
  cancelPracticalExamReminderJobs,
  cancelRideReminderJobs,
  enqueuePracticalExamReminderJob,
} from '../services/notifications.js';
import { normalizeRideCategory, syncRideCompletionCounters } from '../services/rideCounters.js';
import { geocodeFreeformAddressServer } from '../services/routing.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import { loadSchoolSpecialLocations } from '../services/studentLocations.js';
import { isRideActiveStatus } from '../services/trainingRules.js';
import { combineTransmissions } from '../services/vehicles.js';
import {
  loadDrivingSchool,
  loadInstructorBranches,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadSchoolLessons,
} from '../services/workspace.js';
import type {
  CreateExamSessionResponse,
  LessonLocationType,
  LessonStatus,
  PostExamDropoffType,
  RecordExamResultFutureRideWarningDto,
  RecordExamResultResponse,
  RideCategory,
  StudentDto,
  WarmUpPickupType,
} from '../types.js';

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Ungültiges Zeitformat (HH:MM).');
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ungültiges Datum (YYYY-MM-DD).');

const listQuerySchema = z.object({
  examDate: z.union([dateSchema, z.literal('')]).optional(),
  from: z.union([dateSchema, z.literal('')]).optional(),
  fromDate: z.union([dateSchema, z.literal('')]).optional(),
  to: z.union([dateSchema, z.literal('')]).optional(),
  toDate: z.union([dateSchema, z.literal('')]).optional(),
  instructorId: z.union([z.string().uuid(), z.literal('')]).optional(),
});

const slotInputSchema = z.object({
  studentId: z.string().uuid('Ungültige Schüler-ID.'),
  examStartTime: timeSchema,
  examEndTime: timeSchema.optional(),
  examDurationMin: z.coerce.number().int().min(20).max(180).optional(),
  billableExamFee: z.boolean().optional().default(true),
  includeWarmUp: z.boolean().default(true),
  warmUpStartTime: timeSchema.optional(),
  warmUpDurationMin: z.coerce.number().int().min(15).max(120).optional().default(45),
  warmUpBufferMin: z.coerce.number().int().min(0).max(45).optional().default(10),
  warmUpPickupType: z
    .enum(['home', 'student_location', 'branch', 'special_location', 'exam_location', 'custom'])
    .optional()
    .default('exam_location'),
  warmUpPickupLocationId: z.string().uuid().nullable().optional(),
  warmUpPickupLabel: z.string().max(180).optional().default(''),
  warmUpPickupAddress: z.string().max(300).optional().default(''),
  warmUpPickupLat: z.number().finite().nullable().optional(),
  warmUpPickupLng: z.number().finite().nullable().optional(),
  postExamDropoffType: z
    .enum(['exam_location', 'branch', 'home', 'custom'])
    .optional()
    .default('exam_location'),
  postExamDropoffLocationId: z.string().uuid().nullable().optional(),
  postExamDropoffLabel: z.string().max(180).optional().default(''),
  postExamDropoffAddress: z.string().max(300).optional().default(''),
  postExamDropoffLat: z.number().finite().nullable().optional(),
  postExamDropoffLng: z.number().finite().nullable().optional(),
});

const createExamSessionSchema = z.object({
  instructorId: z.string().uuid().optional(),
  vehicleId: z.string().uuid('Bitte ein Prüfungsfahrzeug auswählen.'),
  secondaryVehicleId: z.string().uuid().nullable().optional(),
  examDate: dateSchema,
  examLocationSpecialId: z.string().uuid().nullable().optional(),
  examLocationLabel: z.string().trim().min(1, 'Bitte einen Prüfungsort angeben.').max(180),
  examLocationAddress: z.string().trim().max(300).default(''),
  examLocationLat: z.number().finite().nullable().optional(),
  examLocationLng: z.number().finite().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  sendExamReminders: z.boolean().optional().default(true),
  confirmFahrlgOverride: z.boolean().optional(),
  confirmB197Override: z.boolean().optional(),
  b197OverrideReason: z.string().trim().max(500).nullable().optional(),
  slots: z
    .array(slotInputSchema)
    .min(1, 'Mindestens einen Prüfling hinzufügen.')
    .max(12, 'Maximal 12 Prüflinge pro Prüfungstag.'),
});

const recordExamResultSchema = z.object({
  outcome: z.enum(['passed', 'failed']),
  notes: z.string().trim().max(500).nullable().optional(),
});

interface ResolvedPoint {
  type: LessonLocationType;
  label: string;
  address: string;
  lat: number | null;
  lng: number | null;
  branchId: string | null;
}

export async function registerExamSessionRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/exam-sessions', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = listQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Filterparameter.',
      });
    }

    const q = parsed.data;
    const isInstructorOnly = ctx.authUser.role === 'instructor';
    const sessions = await loadSchoolExamSessions(ctx.schoolId, getPool(), {
      examDate: q.examDate?.trim() || null,
      fromDate: (q.from || q.fromDate)?.trim() || null,
      toDate: (q.to || q.toDate)?.trim() || null,
      instructorId: isInstructorOnly ? ctx.authUser.id : q.instructorId?.trim() || null,
    });

    return reply.send({ sessions });
  });

  app.get('/api/exam-sessions/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Prüfungstag-ID.' });
    }

    const isInstructorOnly = ctx.authUser.role === 'instructor';
    const sessions = await loadSchoolExamSessions(ctx.schoolId, getPool(), {
      sessionId: id,
      instructorId: isInstructorOnly ? ctx.authUser.id : null,
    });

    if (sessions.length === 0) {
      return reply.code(404).send({ error: 'Prüfungstag nicht gefunden.' });
    }

    return reply.send({ session: sessions[0] });
  });

  app.post('/api/exam-sessions', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = createExamSessionSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Prüfungstag-Daten.',
      });
    }

    const body = parsed.data;
    const isInstructorOnly = ctx.authUser.role === 'instructor';
    const targetInstructorId = isInstructorOnly
      ? ctx.authUser.id
      : body.instructorId ?? ctx.targetInstructorId ?? ctx.authUser.id;

    if (isInstructorOnly && body.instructorId && body.instructorId !== ctx.authUser.id) {
      return reply.code(403).send({
        error: 'Als Fahrlehrer können Sie Prüfungstage nur für sich selbst anlegen.',
      });
    }

    const pool = getPool();

    const instCheck = await pool.query<{
      id: string;
      full_name: string;
      reminders_master_enabled?: boolean;
    }>(
      `SELECT id, full_name, reminders_master_enabled
         FROM users
        WHERE id = $1
          AND (school_id = $2 OR id = $2)
          AND role IN ('school_admin', 'instructor')
          AND is_active = TRUE
        LIMIT 1`,
      [targetInstructorId, ctx.schoolId],
    );
    if (instCheck.rows.length === 0) {
      return reply.code(404).send({ error: 'Zuständiger Fahrlehrer nicht gefunden.' });
    }
    const instructorRow = instCheck.rows[0];

    const [school, vehicles, branches, specialLocations, workRules, students] = await Promise.all([
      loadDrivingSchool(ctx.schoolId, pool),
      loadInstructorVehicles(ctx.schoolId, pool),
      loadInstructorBranches(ctx.schoolId, pool),
      loadSchoolSpecialLocations(ctx.schoolId, pool),
      loadInstructorWorkRules(targetInstructorId, pool),
      loadInstructorStudents(ctx.schoolId, undefined, undefined, pool, {
        targetInstructorId,
      }),
    ]);

    const vehicle = vehicles.find((v) => v.id === body.vehicleId);
    if (!vehicle) {
      return reply.code(404).send({ error: 'Ausgewähltes Prüfungsfahrzeug nicht gefunden.' });
    }

    const secondaryVehicle = body.secondaryVehicleId
      ? vehicles.find((v) => v.id === body.secondaryVehicleId) ?? null
      : null;
    if (body.secondaryVehicleId && !secondaryVehicle) {
      return reply.code(404).send({ error: 'Ausgewähltes Zweitfahrzeug nicht gefunden.' });
    }

    const specialExamLoc = body.examLocationSpecialId
      ? specialLocations.find((loc) => loc.id === body.examLocationSpecialId) ?? null
      : null;

    const examLocationLabel =
      body.examLocationLabel.trim() || specialExamLoc?.label || 'Prüfungszentrum';
    const examLocationAddress =
      body.examLocationAddress.trim() ||
      (specialExamLoc
        ? formatAddress({
            street: specialExamLoc.street,
            postalCode: specialExamLoc.postalCode,
            city: specialExamLoc.city,
          })
        : '');

    let examLocationLat = body.examLocationLat ?? specialExamLoc?.latitude ?? null;
    let examLocationLng = body.examLocationLng ?? specialExamLoc?.longitude ?? null;

    if ((examLocationLat === null || examLocationLng === null) && examLocationAddress) {
      const geo = await geocodeFreeformAddressServer(
        examLocationAddress,
        workRules.routingSettings.geocodingMode,
      ).catch(() => null);
      examLocationLat = geo?.lat ?? null;
      examLocationLng = geo?.lng ?? null;
    }

    const studentMap = new Map(students.map((s) => [s.id, s]));
    const branchMap = new Map(branches.map((b) => [b.id, b]));
    const specialMap = new Map(specialLocations.map((sp) => [sp.id, sp]));

    interface ResolvedSlotMeta {
      raw: z.infer<typeof slotInputSchema>;
      student: StudentDto;
      examStartTime: string;
      examEndTime: string;
      examDurationMin: number;
    }

    const resolvedSlotMeta: ResolvedSlotMeta[] = [];
    for (const s of body.slots) {
      const student = studentMap.get(s.studentId);
      if (!student || !student.isActive) {
        return reply.code(404).send({
          error: 'Mindestens ein ausgewählter Fahrschüler gehört nicht zur Fahrschule oder ist inaktiv.',
        });
      }
      const startMin = timeToMinutes(s.examStartTime);
      const durMin = s.examDurationMin ?? getDefaultExamDurationMin(student.licenseClass);
      const endTimeStr = s.examEndTime?.trim() || minutesToTime(startMin + durMin);
      const endMin = timeToMinutes(endTimeStr);
      if (endMin <= startMin) {
        return reply.code(400).send({
          error: `Ungültige Prüfungszeit für ${student.fullName}: Endzeit muss nach der Startzeit liegen.`,
        });
      }
      resolvedSlotMeta.push({
        raw: s,
        student,
        examStartTime: s.examStartTime,
        examEndTime: endTimeStr,
        examDurationMin: endMin - startMin,
      });
    }

    // Check internal exam/warm-up schedule overlaps
    const schedule = computeExamBlockSchedule(
      resolvedSlotMeta.map((m) => ({
        studentId: m.student.id,
        studentName: m.student.fullName,
        examStartTime: m.examStartTime,
        examEndTime: m.examEndTime,
        includeWarmUp: m.raw.includeWarmUp,
        warmUpDurationMin: m.raw.warmUpDurationMin,
        warmUpBufferMin: m.raw.warmUpBufferMin,
        warmUpStartTime: m.raw.warmUpStartTime,
      })),
    );

    if (schedule.hasExamOverlap) {
      return reply.code(400).send({
        error: schedule.examOverlapMessages[0] || 'Prüfungs-Slots überschneiden sich zeitlich.',
      });
    }
    if (schedule.hasWarmUpConflict) {
      const firstConflict = schedule.items.find((i) => i.hasConflict);
      return reply.code(409).send({
        error:
          firstConflict?.conflictReason ||
          'Aufwärm-Fahrstunden überschneiden sich zeitlich. Bitte Zeiten anpassen oder „Konfliktfrei anordnen“ wählen.',
      });
    }

    // Load historical + scheduled manual units per B197 candidate for compliance warnings
    const b197Ids = resolvedSlotMeta
      .filter((m) => m.student.licenseClass === 'B197')
      .map((m) => m.student.id);

    const manualUnitsByStudent = new Map<string, number>();
    const b197ProgressByStudent = new Map<
      string,
      NonNullable<Awaited<ReturnType<typeof loadStudentB197ProgressFromDb>>>
    >();
    const schoolInfo = b197Ids.length > 0 ? await loadDrivingSchool(ctx.schoolId, pool).catch(() => null) : null;
    const b197GuardCfg = resolveB197GuardConfig(schoolInfo);

    if (b197Ids.length > 0) {
      const [manualRes, ...b197ProgResults] = await Promise.all([
        pool.query<{
          student_id: string;
          status: LessonStatus;
          duration_min: number;
        }>(
          `SELECT student_id, status, duration_min
             FROM planned_rides
            WHERE school_id = $1
              AND student_id = ANY($2::uuid[])
              AND category <> 'practical_exam'
              AND transmission = 'manual'
              AND status IN ('completed', 'locked', 'confirmed', 'draft')
              AND (status = 'completed' OR lesson_date <= $3::date)`,
          [ctx.schoolId, b197Ids, body.examDate],
        ),
        ...b197Ids.map(async (sid) => ({
          sid,
          progress: await loadStudentB197ProgressFromDb({
            schoolId: ctx.schoolId,
            studentId: sid,
            db: pool,
          }).catch(() => null),
        })),
      ]);
      for (const r of manualRes.rows) {
        const stu = studentMap.get(r.student_id);
        const baseDur = stu?.lessonDurationMin || workRules.defaultLessonDurationMin || 45;
        const units = Math.max(1, Math.round(Number(r.duration_min ?? baseDur) / baseDur));
        manualUnitsByStudent.set(r.student_id, (manualUnitsByStudent.get(r.student_id) ?? 0) + units);
      }
      for (const entry of b197ProgResults) {
        if (entry.progress) {
          b197ProgressByStudent.set(entry.sid, entry.progress);
        }
      }
    }

    const incompleteB197Candidates: B197ExamReadinessCandidateDetail[] = [];
    let blockedB197First: {
      evalRes: ReturnType<typeof evaluateB197ExamReadinessGuard>;
      student: StudentDto;
      progress: NonNullable<Awaited<ReturnType<typeof loadStudentB197ProgressFromDb>>>;
    } | null = null;
    const b197OverrideConfirmedStudents: Array<{
      studentId: string;
      studentName: string;
      missingManualMinutes: number;
      missingTestDrive: boolean;
    }> = [];

    for (const m of resolvedSlotMeta) {
      if (m.student.licenseClass !== 'B197') continue;
      const prog = b197ProgressByStudent.get(m.student.id);
      if (!prog) continue;
      const evalRes = evaluateB197ExamReadinessGuard({
        studentName: m.student.fullName,
        licenseClass: m.student.licenseClass,
        progress: prog,
        guardMode: b197GuardCfg.mode,
        confirmOverride: body.confirmB197Override,
        overrideReason: body.b197OverrideReason,
      });
      if (evalRes.incomplete) {
        incompleteB197Candidates.push({
          studentId: m.student.id,
          studentName: m.student.fullName,
          missingManualMinutes: evalRes.missingManualMinutes,
          missingManualUnits: evalRes.missingManualUnits,
          missingTestDrive: evalRes.missingTestDrive,
          completedManualMinutes: prog.completedManualMinutes,
          requiredMinutes: prog.requiredMinutes,
          warningMessage:
            evalRes.warningMessage || 'B197-Prüfungsreife unvollständig.',
        });
        if (evalRes.blocked && !blockedB197First) {
          blockedB197First = { evalRes, student: m.student, progress: prog };
        }
        if (evalRes.overrideConfirmed) {
          b197OverrideConfirmedStudents.push({
            studentId: m.student.id,
            studentName: m.student.fullName,
            missingManualMinutes: evalRes.missingManualMinutes,
            missingTestDrive: evalRes.missingTestDrive,
          });
        }
      }
    }

    if (blockedB197First) {
      return reply.code(422).send({
        error:
          blockedB197First.evalRes.warningMessage ||
          'B197-Prüfungsreife unvollständig.',
        code: 'B197_EXAM_READINESS_INCOMPLETE',
        b197: {
          guardMode: blockedB197First.evalRes.guardMode,
          canOverrideWithConfirmation:
            blockedB197First.evalRes.canOverrideWithConfirmation,
          studentId: blockedB197First.student.id,
          studentName: blockedB197First.student.fullName,
          missingManualMinutes: blockedB197First.evalRes.missingManualMinutes,
          missingManualUnits: blockedB197First.evalRes.missingManualUnits,
          missingTestDrive: blockedB197First.evalRes.missingTestDrive,
          completedManualMinutes:
            blockedB197First.progress.completedManualMinutes,
          requiredMinutes: blockedB197First.progress.requiredMinutes,
          incompleteCandidates: incompleteB197Candidates,
        },
      });
    }

    const complianceWarnings = evaluateExamVehicleCompliance({
      candidates: resolvedSlotMeta.map((m) => {
        const prog = b197ProgressByStudent.get(m.student.id);
        return {
          student: m.student,
          includeWarmUp: m.raw.includeWarmUp,
          warmUpDurationMin: m.raw.warmUpDurationMin,
          existingManualUnitsCompletedAndPlanned: manualUnitsByStudent.get(m.student.id) ?? 0,
          ...(prog ? { testDrivePassed: prog.testDriveStatus === 'passed' } : {}),
        };
      }),
      vehicle,
      secondaryVehicle,
      examDate: body.examDate,
      b197RequiredManualUnits: workRules.b197ManualLessonCount ?? 10,
      defaultLessonDurationMin: workRules.defaultLessonDurationMin ?? 45,
    });

    const examAnchorPoint: ResolvedPoint = {
      type: 'meeting_point',
      label: examLocationLabel,
      address: examLocationAddress || examLocationLabel,
      lat: examLocationLat,
      lng: examLocationLng,
      branchId: null,
    };

    const geocodeCache = new Map<string, { lat: number | null; lng: number | null }>();
    const geocodeIfNeeded = async (
      addr: string,
      lat: number | null | undefined,
      lng: number | null | undefined,
    ): Promise<{ lat: number | null; lng: number | null }> => {
      if (lat !== undefined && lat !== null && lng !== undefined && lng !== null) {
        return { lat, lng };
      }
      const clean = addr.trim();
      if (!clean) return { lat: null, lng: null };
      if (geocodeCache.has(clean)) return geocodeCache.get(clean)!;
      const geo = await geocodeFreeformAddressServer(
        clean,
        workRules.routingSettings.geocodingMode,
      ).catch(() => null);
      const res = { lat: geo?.lat ?? null, lng: geo?.lng ?? null };
      geocodeCache.set(clean, res);
      return res;
    };

    const defaultBranch =
      branches.find((b) => b.isDefaultStart && b.isActive) ??
      branches.find((b) => b.isActive) ??
      branches[0] ??
      null;

    const resolveWarmUpPickup = async (
      m: (typeof resolvedSlotMeta)[number],
    ): Promise<ResolvedPoint> => {
      const stu = m.student;
      const pickupType: WarmUpPickupType = m.raw.warmUpPickupType;
      const stuDefaultBranch =
        (stu.defaultBranchId ? branchMap.get(stu.defaultBranchId) : undefined) ?? defaultBranch;
      const homeAddr = formatAddress({
        street: stu.homeStreet,
        postalCode: stu.homePostalCode,
        city: stu.homeCity,
      });

      if (pickupType === 'exam_location') {
        return {
          ...examAnchorPoint,
          branchId: stuDefaultBranch?.id ?? null,
        };
      }

      if (pickupType === 'home') {
        return {
          type: 'home',
          label: `Wohnort ${stu.fullName}`,
          address: homeAddr,
          lat: stu.homeLat,
          lng: stu.homeLng,
          branchId: stuDefaultBranch?.id ?? null,
        };
      }

      if (pickupType === 'student_location') {
        const savedLoc =
          (m.raw.warmUpPickupLocationId
            ? stu.savedLocations?.find((l) => l.id === m.raw.warmUpPickupLocationId)
            : stu.savedLocations?.find((l) => !l.isDefaultHome) ?? stu.savedLocations?.[0]) ?? null;
        if (savedLoc) {
          const savedAddr = formatAddress({
            street: savedLoc.street,
            postalCode: savedLoc.postalCode,
            city: savedLoc.city,
          });
          return {
            type: savedLoc.isDefaultHome ? 'home' : 'custom',
            label: savedLoc.label || `Ort ${stu.fullName}`,
            address: savedAddr,
            lat: savedLoc.latitude ?? null,
            lng: savedLoc.longitude ?? null,
            branchId: stuDefaultBranch?.id ?? null,
          };
        }
        return {
          type: 'home',
          label: `Wohnort ${stu.fullName}`,
          address: homeAddr,
          lat: stu.homeLat,
          lng: stu.homeLng,
          branchId: stuDefaultBranch?.id ?? null,
        };
      }

      if (pickupType === 'branch') {
        const b =
          (m.raw.warmUpPickupLocationId
            ? branchMap.get(m.raw.warmUpPickupLocationId)
            : undefined) ?? stuDefaultBranch;
        if (b) {
          return {
            type: 'branch',
            label: b.name,
            address: formatAddress({ street: b.street, postalCode: b.postalCode, city: b.city }),
            lat: b.lat,
            lng: b.lng,
            branchId: b.id,
          };
        }
      }

      if (pickupType === 'special_location') {
        const sp = m.raw.warmUpPickupLocationId
          ? specialMap.get(m.raw.warmUpPickupLocationId)
          : undefined;
        if (sp) {
          return {
            type: 'meeting_point',
            label: sp.label,
            address: formatAddress({ street: sp.street, postalCode: sp.postalCode, city: sp.city }),
            lat: sp.latitude,
            lng: sp.longitude,
            branchId: stuDefaultBranch?.id ?? null,
          };
        }
      }

      const customAddr = m.raw.warmUpPickupAddress.trim() || m.raw.warmUpPickupLabel.trim();
      const coords = await geocodeIfNeeded(customAddr, m.raw.warmUpPickupLat, m.raw.warmUpPickupLng);
      return {
        type: 'custom',
        label: m.raw.warmUpPickupLabel.trim() || customAddr || 'Abholort Aufwärmfahrt',
        address: customAddr,
        lat: coords.lat,
        lng: coords.lng,
        branchId: stuDefaultBranch?.id ?? null,
      };
    };

    const resolvePostExamDropoff = async (
      m: (typeof resolvedSlotMeta)[number],
    ): Promise<ResolvedPoint> => {
      const stu = m.student;
      const dropType: PostExamDropoffType = m.raw.postExamDropoffType;
      const stuDefaultBranch =
        (stu.defaultBranchId ? branchMap.get(stu.defaultBranchId) : undefined) ?? defaultBranch;
      const homeAddr = formatAddress({
        street: stu.homeStreet,
        postalCode: stu.homePostalCode,
        city: stu.homeCity,
      });

      if (dropType === 'exam_location') {
        return {
          ...examAnchorPoint,
          branchId: stuDefaultBranch?.id ?? null,
        };
      }

      if (dropType === 'branch') {
        const b =
          (m.raw.postExamDropoffLocationId
            ? branchMap.get(m.raw.postExamDropoffLocationId)
            : undefined) ?? stuDefaultBranch;
        if (b) {
          return {
            type: 'branch',
            label: b.name,
            address: formatAddress({ street: b.street, postalCode: b.postalCode, city: b.city }),
            lat: b.lat,
            lng: b.lng,
            branchId: b.id,
          };
        }
      }

      if (dropType === 'home') {
        return {
          type: 'home',
          label: `Wohnort ${stu.fullName}`,
          address: homeAddr,
          lat: stu.homeLat,
          lng: stu.homeLng,
          branchId: stuDefaultBranch?.id ?? null,
        };
      }

      const customAddr = m.raw.postExamDropoffAddress.trim() || m.raw.postExamDropoffLabel.trim();
      const coords = await geocodeIfNeeded(
        customAddr,
        m.raw.postExamDropoffLat,
        m.raw.postExamDropoffLng,
      );
      return {
        type: 'custom',
        label: m.raw.postExamDropoffLabel.trim() || customAddr || 'Rücktransfer',
        address: customAddr,
        lat: coords.lat,
        lng: coords.lng,
        branchId: stuDefaultBranch?.id ?? null,
      };
    };

    interface PlannedInsertItem {
      slotIdx: number;
      isWarmUp: boolean;
      billableExamFee: boolean;
      studentId: string;
      branchId: string | null;
      category: RideCategory;
      lessonTopic: string;
      startTime: string;
      endTime: string;
      durationMin: number;
      pickup: ResolvedPoint;
      dropoff: ResolvedPoint;
    }

    const insertItems: PlannedInsertItem[] = [];
    for (let idx = 0; idx < resolvedSlotMeta.length; idx += 1) {
      const m = resolvedSlotMeta[idx];
      const schedItem = schedule.items[idx];
      const dropoffPoint = await resolvePostExamDropoff(m);

      if (schedItem.includeWarmUp && schedItem.warmUpStartTime && schedItem.warmUpEndTime) {
        const pickupPoint = await resolveWarmUpPickup(m);
        insertItems.push({
          slotIdx: idx,
          isWarmUp: true,
          billableExamFee: false,
          studentId: m.student.id,
          branchId: pickupPoint.branchId ?? m.student.defaultBranchId ?? defaultBranch?.id ?? null,
          category: 'regular',
          lessonTopic: WARM_UP_DEFAULT_TOPIC,
          startTime: schedItem.warmUpStartTime,
          endTime: schedItem.warmUpEndTime,
          durationMin: schedItem.warmUpDurationMin,
          pickup: pickupPoint,
          dropoff: {
            ...examAnchorPoint,
            branchId: pickupPoint.branchId,
          },
        });
      }

      insertItems.push({
        slotIdx: idx,
        isWarmUp: false,
        billableExamFee: m.raw.billableExamFee ?? true,
        studentId: m.student.id,
        branchId: dropoffPoint.branchId ?? m.student.defaultBranchId ?? defaultBranch?.id ?? null,
        category: 'practical_exam',
        lessonTopic: EXAM_DEFAULT_TOPIC,
        startTime: m.examStartTime,
        endTime: m.examEndTime,
        durationMin: m.examDurationMin,
        pickup: {
          ...examAnchorPoint,
          branchId: dropoffPoint.branchId,
        },
        dropoff: dropoffPoint,
      });
    }

    const effectiveTransmission = combineTransmissions(
      vehicle.transmission,
      secondaryVehicle?.transmission ?? null,
    );

    let createdSessionId = '';
    const createdRideIds: string[] = [];
    let remindersQueued = 0;
    let fahrlgOverrideConfirmed = false;
    let fahrlgWarnings: string[] = [];
    let fahrlgBreakWarnings: string[] = [];

    try {
      await withTransaction(async (client) => {
        const candidates: ConflictCandidateRide[] = insertItems.map((item) => ({
          instructorId: targetInstructorId,
          studentId: item.studentId,
          vehicleId: vehicle.id,
          secondaryVehicleId: secondaryVehicle?.id ?? null,
          date: body.examDate,
          startTime: item.startTime,
          endTime: item.endTime,
          status: 'locked',
        }));

        await checkRideConflictsTx(client, {
          schoolId: ctx.schoolId,
          candidates,
        });

        const fahrlgCheck = await checkFahrlgDailyLimitTx(client, {
          schoolId: ctx.schoolId,
          candidates: insertItems.map((item) => ({
            instructorId: targetInstructorId,
            date: body.examDate,
            startTime: item.startTime,
            endTime: item.endTime,
            durationMin: item.durationMin,
            category: item.category,
            status: 'locked' as LessonStatus,
            isWarmUp: item.isWarmUp,
          })),
          confirmFahrlgOverride: body.confirmFahrlgOverride,
        });
        for (const w of fahrlgCheck.warnings) {
          if (!fahrlgWarnings.includes(w)) {
            fahrlgWarnings.push(w);
          }
        }
        fahrlgOverrideConfirmed = fahrlgCheck.overrideConfirmed;
        fahrlgBreakWarnings = fahrlgCheck.breakWarnings;

        const sessIns = await client.query<{ id: string }>(
          `INSERT INTO exam_sessions (
             school_id, instructor_id, vehicle_id, secondary_vehicle_id,
             exam_date, exam_location_label, exam_location_address,
             exam_location_lat, exam_location_lng, notes
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           RETURNING id`,
          [
            ctx.schoolId,
            targetInstructorId,
            vehicle.id,
            secondaryVehicle?.id ?? null,
            body.examDate,
            examLocationLabel,
            examLocationAddress,
            examLocationLat,
            examLocationLng,
            body.notes?.trim() || null,
          ],
        );
        createdSessionId = sessIns.rows[0].id;

        const examRideIdBySlotIdx = new Map<number, string>();
        const warmUpTimingBySlotIdx = new Map<
          number,
          { start: string; end: string; label: string; address: string }
        >();

        for (const item of insertItems) {
          const rideIns = await client.query<{ id: string }>(
            `INSERT INTO planned_rides (
               school_id, instructor_id, created_by_user_id, student_id, branch_id,
               vehicle_id, secondary_vehicle_id, transmission, category,
               lesson_date, start_time, end_time, duration_min,
               pickup_type, pickup_label, pickup_address, pickup_lat, pickup_lng,
               dropoff_type, dropoff_label, dropoff_address, dropoff_lat, dropoff_lng,
               estimated_deadhead_min, estimated_deadhead_km, status, source,
               lesson_topic, internal_notes, exam_session_id, is_warm_up, billable_exam_fee
             ) VALUES (
               $1,$2,$3,$4,$5,
               $6,$7,$8,$9,
               $10,$11,$12,$13,
               $14,$15,$16,$17,$18,
               $19,$20,$21,$22,$23,
               0,0,'locked','manual',
               $24,$25,$26,$27,$28
             )
             RETURNING id`,
            [
              ctx.schoolId,
              targetInstructorId,
              ctx.authUser.id,
              item.studentId,
              item.branchId,
              vehicle.id,
              secondaryVehicle?.id ?? null,
              effectiveTransmission,
              item.category,
              body.examDate,
              item.startTime,
              item.endTime,
              item.durationMin,
              item.pickup.type,
              item.pickup.label,
              item.pickup.address,
              item.pickup.lat,
              item.pickup.lng,
              item.dropoff.type,
              item.dropoff.label,
              item.dropoff.address,
              item.dropoff.lat,
              item.dropoff.lng,
              item.lessonTopic,
              body.notes?.trim() || null,
              createdSessionId,
              item.isWarmUp,
              item.billableExamFee,
            ],
          );
          const rideId = rideIns.rows[0].id;
          createdRideIds.push(rideId);

          if (item.isWarmUp) {
            warmUpTimingBySlotIdx.set(item.slotIdx, {
              start: item.startTime,
              end: item.endTime,
              label: item.pickup.label,
              address: item.pickup.address,
            });
          } else {
            examRideIdBySlotIdx.set(item.slotIdx, rideId);
          }
        }

        // Sync practical_exam_date + practical_exam_status on each candidate student
        for (const m of resolvedSlotMeta) {
          const examTs =
            berlinLocalToUtcDate(body.examDate, m.examStartTime)?.toISOString() ??
            `${body.examDate}T12:00:00Z`;
          await client.query(
            `UPDATE users
                SET practical_exam_date = $1::timestamptz,
                    practical_exam_has_time = TRUE,
                    practical_exam_duration_min = $2,
                    practical_exam_status = 'scheduled',
                    practical_exam_failed_at = NULL,
                    updated_at = NOW()
              WHERE id = $3 AND role = 'student'`,
            [examTs, Math.max(30, Math.min(240, m.examDurationMin)), m.student.id],
          );
        }

        if (body.sendExamReminders !== false) {
          const vehicleLabel = secondaryVehicle
            ? `${vehicle.code} + ${secondaryVehicle.code} (${vehicle.label})`
            : `${vehicle.code} (${vehicle.label})`;

          for (let idx = 0; idx < resolvedSlotMeta.length; idx += 1) {
            const m = resolvedSlotMeta[idx];
            const examRideId = examRideIdBySlotIdx.get(idx);
            if (!examRideId) continue;
            const wu = warmUpTimingBySlotIdx.get(idx);

            const queued = await enqueuePracticalExamReminderJob(
              {
                instructorId: targetInstructorId,
                studentId: m.student.id,
                examRideId,
                studentName: m.student.fullName,
                studentEmail: m.student.email,
                studentIsActive: m.student.isActive,
                studentAccountStatus: m.student.accountStatus,
                studentReminderEmailsEnabled: m.student.reminderEmailsEnabled,
                instructorName: instructorRow.full_name,
                instructorRemindersEnabled: instructorRow.reminders_master_enabled,
                schoolName: school?.name ?? null,
                examDate: body.examDate,
                examStartTime: m.examStartTime,
                examEndTime: m.examEndTime,
                examLocationLabel,
                examLocationAddress,
                vehicleLabel,
                licenseClass: m.student.licenseClass,
                warmUpStartTime: wu?.start ?? null,
                warmUpEndTime: wu?.end ?? null,
                warmUpPickupLabel: wu?.label ?? null,
                warmUpPickupAddress: wu?.address ?? null,
              },
              client,
            );
            if (queued.action === 'scheduled') {
              remindersQueued += 1;
            }
          }
        }
      });
    } catch (err) {
      if (err instanceof FahrlgLimitError) {
        return reply.code(409).send({
          error: err.message,
          code: err.code,
          fahrlg: err.details,
        });
      }
      if (err instanceof ScheduleConflictError) {
        return reply.code(409).send({ error: err.message, code: err.code });
      }
      const mapped = mapPgConflictError(err);
      if (mapped) {
        return reply.code(409).send({ error: mapped.message, code: mapped.code });
      }
      throw err;
    }

    await recordSecurityAuditEvent({
      eventType: 'EXAM_SESSION_CREATED',
      userId: ctx.authUser.id,
      details: {
        sessionId: createdSessionId,
        schoolId: ctx.schoolId,
        instructorId: targetInstructorId,
        examDate: body.examDate,
        slotsCount: resolvedSlotMeta.length,
        remindersQueued,
      },
    });
    if (fahrlgOverrideConfirmed) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_LIMIT_OVERRIDE_CONFIRMED',
        userId: ctx.authUser.id,
        details: {
          sessionId: createdSessionId,
          schoolId: ctx.schoolId,
          instructorId: targetInstructorId,
          date: body.examDate,
        },
      });
    }
    if (b197OverrideConfirmedStudents.length > 0) {
      await recordSecurityAuditEvent({
        eventType: 'B197_EXAM_GUARD_OVERRIDE_CONFIRMED',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          sessionId: createdSessionId,
          schoolId: ctx.schoolId,
          instructorId: targetInstructorId,
          date: body.examDate,
          overrideReason: (body.b197OverrideReason ?? '').trim(),
          candidates: b197OverrideConfirmedStudents,
        },
      });
    }
    if (fahrlgBreakWarnings.length > 0) {
      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_BREAK_WARNING',
        userId: ctx.authUser.id,
        details: {
          sessionId: createdSessionId,
          schoolId: ctx.schoolId,
          instructorId: targetInstructorId,
          date: body.examDate,
          warningsCount: fahrlgBreakWarnings.length,
        },
      });
    }

    const [createdSessions, allSchoolRides] = await Promise.all([
      loadSchoolExamSessions(ctx.schoolId, pool, { sessionId: createdSessionId }),
      loadSchoolLessons(ctx.schoolId, vehicles, pool),
    ]);

    const response: CreateExamSessionResponse = {
      session: createdSessions[0],
      rides: allSchoolRides.filter((r) => createdRideIds.includes(r.id)),
      warnings: complianceWarnings,
      ...(fahrlgWarnings.length > 0 ? { complianceWarnings: fahrlgWarnings } : {}),
      remindersQueued,
    };

    return reply.code(201).send(response);
  });

  app.delete('/api/exam-sessions/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Prüfungstag-ID.' });
    }

    const pool = getPool();
    const isInstructorOnly = ctx.authUser.role === 'instructor';

    const sessRes = await pool.query<{ id: string; instructor_id: string }>(
      `SELECT id, instructor_id
         FROM exam_sessions
        WHERE id = $1 AND school_id = $2
        LIMIT 1`,
      [id, ctx.schoolId],
    );
    if (sessRes.rows.length === 0) {
      return reply.code(404).send({ error: 'Prüfungstag nicht gefunden.' });
    }
    if (isInstructorOnly && sessRes.rows[0].instructor_id !== ctx.authUser.id) {
      return reply.code(403).send({
        error: 'Keine Berechtigung zum Löschen dieses Prüfungstags.',
      });
    }

    let removedRideCount = 0;

    try {
      await withTransaction(async (client) => {
        const linkedRidesRes = await client.query<{
          id: string;
          status: LessonStatus;
          category: string | null;
          signature_status: string | null;
        }>(
          `SELECT id, status, category, signature_status
             FROM planned_rides
            WHERE exam_session_id = $1 AND school_id = $2`,
          [id, ctx.schoolId],
        );

        const hasSignedRide = linkedRidesRes.rows.some(
          (r) => r.signature_status && r.signature_status !== 'unsigned',
        );
        if (hasSignedRide) {
          const err = new Error(
            'Mindestens eine Fahrt in diesem Prüfungstag wurde bereits digital quittiert und ist revisionsgeschützt.',
          ) as Error & { statusCode?: number; code?: string };
          err.statusCode = 409;
          err.code = 'SIGNATURE_LOCKED';
          throw err;
        }

        const rideIds = linkedRidesRes.rows.map((r) => r.id);
        if (rideIds.length > 0) {
          await cancelPracticalExamReminderJobs(
            { lessonIds: rideIds },
            'Prüfungstag wurde entfernt',
            client,
          );
          for (const rideId of rideIds) {
            await cancelRideReminderJobs(rideId, 'Prüfungstag wurde entfernt', client);
          }

          const deletableIds = linkedRidesRes.rows
            .filter((r) => r.status !== 'completed')
            .map((r) => r.id);
          if (deletableIds.length > 0) {
            const delRes = await client.query(
              `DELETE FROM planned_rides
                WHERE id = ANY($1::uuid[]) AND school_id = $2`,
              [deletableIds, ctx.schoolId],
            );
            removedRideCount = delRes.rowCount ?? deletableIds.length;
          }
        }

        await client.query(`DELETE FROM exam_sessions WHERE id = $1 AND school_id = $2`, [
          id,
          ctx.schoolId,
        ]);
      });
    } catch (err) {
      const e = err as { statusCode?: number; code?: string; message?: string };
      if (e?.statusCode === 409) {
        return reply.code(409).send({ error: e.message, code: e.code });
      }
      throw err;
    }

    await recordSecurityAuditEvent({
      eventType: 'EXAM_SESSION_DELETED',
      userId: ctx.authUser.id,
      details: { sessionId: id, schoolId: ctx.schoolId, removedRideCount },
    });

    return reply.send({
      ok: true,
      deletedSessionId: id,
      removedRideCount,
    });
  });

  const handleRecordExamResult = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
    sessionIdParam?: string,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const params = request.params as { id?: string; rideId?: string };
    const targetRideId = sessionIdParam ? params.rideId : params.id;
    if (
      !targetRideId ||
      !z.string().uuid().safeParse(targetRideId).success ||
      (sessionIdParam && !z.string().uuid().safeParse(sessionIdParam).success)
    ) {
      return reply.code(400).send({ error: 'Ungültige ID.' });
    }

    const parsed = recordExamResultSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Ergebnisdaten.',
      });
    }

    const { outcome, notes } = parsed.data;
    const pool = getPool();
    const isInstructorOnly = ctx.authUser.role === 'instructor';

    const rideRes = await pool.query<{
      id: string;
      school_id: string | null;
      instructor_id: string;
      student_id: string;
      exam_session_id: string | null;
      category: string | null;
      lesson_date: string;
      start_time: string;
      duration_min: number;
      internal_notes: string | null;
      status: LessonStatus;
      counted_units: number;
      counted_category: string | null;
      student_name: string | null;
      lesson_duration_min: number | null;
    }>(
      `SELECT pr.id, pr.school_id, pr.instructor_id, pr.student_id, pr.exam_session_id,
              pr.category, to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              pr.start_time, pr.duration_min, pr.internal_notes, pr.status,
              COALESCE(pr.counted_units, 0) AS counted_units, pr.counted_category,
              stu.full_name AS student_name, stu.lesson_duration_min
         FROM planned_rides pr
         JOIN users stu ON stu.id = pr.student_id
        WHERE pr.id = $1
          AND (pr.school_id = $2 OR (pr.school_id IS NULL AND pr.instructor_id = $2))
          AND ($3::uuid IS NULL OR pr.exam_session_id = $3::uuid)
        LIMIT 1`,
      [targetRideId, ctx.schoolId, sessionIdParam ?? null],
    );

    if (rideRes.rows.length === 0) {
      return reply.code(404).send({ error: 'Prüfungstermin nicht gefunden.' });
    }

    const row = rideRes.rows[0];
    if (isInstructorOnly && row.instructor_id !== ctx.authUser.id) {
      return reply.code(403).send({
        error: 'Keine Berechtigung zum Verbuchen dieses Prüfungsergebnisses.',
      });
    }
    if (row.category !== 'practical_exam') {
      return reply.code(400).send({
        error: 'Dieser Termin ist keine praktische Prüfung.',
      });
    }

    const examDate = String(row.lesson_date).slice(0, 10);
    const examStartTime = normalizePgTime(String(row.start_time));
    const outcomeTag =
      outcome === 'passed' ? 'Prüfungsergebnis: BESTANDEN ✓' : 'Prüfungsergebnis: NICHT BESTANDEN ✗';
    const nextNotes = [row.internal_notes?.trim(), outcomeTag, notes?.trim()]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 900);

    let futureRidesWarning: RecordExamResultFutureRideWarningDto[] = [];
    const retakeEarliestDateIso = outcome === 'failed' ? addDays(examDate, 14) : null;

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE planned_rides
            SET status = 'completed',
                internal_notes = $2,
                updated_at = NOW()
          WHERE id = $1`,
        [row.id, nextNotes || outcomeTag],
      );

      await syncRideCompletionCounters(client, {
        rideId: row.id,
        prevStudentId: row.student_id,
        prevCountedUnits: Number(row.counted_units ?? 0),
        prevCountedCategory: row.counted_category
          ? normalizeRideCategory(row.counted_category)
          : null,
        nextStudentId: row.student_id,
        nextStatus: 'completed',
        nextCategory: 'practical_exam',
        nextUnits: 1,
      });

      if (outcome === 'passed') {
        await client.query(
          `UPDATE users
              SET practical_exam_status = 'passed',
                  practical_exam_failed_at = NULL,
                  training_status = 'passed',
                  student_status = 'completed',
                  archived_at = COALESCE(archived_at, NOW()),
                  updated_at = NOW()
            WHERE id = $1 AND role = 'student'`,
          [row.student_id],
        );
        await cancelPracticalExamReminderJobs(
          { studentId: row.student_id },
          'Praktische Prüfung bestanden',
          client,
        );

        const futureRes = await client.query<{
          id: string;
          lesson_date: string;
          start_time: string;
          end_time: string;
          category: string | null;
          status: LessonStatus;
        }>(
          `SELECT id, to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
                  start_time, end_time, category, status
             FROM planned_rides
            WHERE student_id = $1
              AND school_id = $2
              AND id <> $3
              AND (
                lesson_date > $4::date
                OR (lesson_date = $4::date AND LEFT(start_time, 5) > $5)
              )
              AND status NOT IN ('completed', 'cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
            ORDER BY lesson_date ASC, start_time ASC`,
          [row.student_id, ctx.schoolId, row.id, examDate, examStartTime],
        );

        futureRidesWarning = futureRes.rows
          .filter((fr) => isRideActiveStatus(fr.status))
          .map((fr) => ({
            rideId: fr.id,
            date: String(fr.lesson_date).slice(0, 10),
            startTime: normalizePgTime(String(fr.start_time)),
            endTime: normalizePgTime(String(fr.end_time)),
            category: normalizeRideCategory(fr.category),
            status: fr.status,
          }));
      } else {
        await client.query(
          `UPDATE users
              SET practical_exam_status = 'failed',
                  practical_exam_failed_at = $1::date,
                  updated_at = NOW()
            WHERE id = $2 AND role = 'student'`,
          [examDate, row.student_id],
        );
      }
    });

    await recordSecurityAuditEvent({
      eventType: 'EXAM_RESULT_RECORDED',
      userId: ctx.authUser.id,
      details: {
        rideId: row.id,
        sessionId: row.exam_session_id,
        studentId: row.student_id,
        outcome,
        examDate,
        futureRidesCount: futureRidesWarning.length,
      },
    });

    const response: RecordExamResultResponse = {
      outcome,
      studentId: row.student_id,
      studentName: row.student_name?.trim() || 'Fahrschüler',
      rideId: row.id,
      examDate,
      retakeEarliestDateIso,
      cooldownDays: outcome === 'failed' ? 14 : null,
      futureRidesWarning,
    };

    return reply.send(response);
  };

  app.post(
    '/api/exam-sessions/:id/slots/:rideId/result',
    { preHandler: staffGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string; rideId: string };
      return handleRecordExamResult(request, reply, id);
    },
  );

  app.post(
    '/api/rides/:id/exam-result',
    { preHandler: staffGuard },
    async (request, reply) => {
      return handleRecordExamResult(request, reply);
    },
  );
}
