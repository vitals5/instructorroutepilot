import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { normalizePgTime } from '../services/dateUtils.js';
import { normalizeRideCategory } from '../services/rideCounters.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import { getRideUnitsCount } from '../services/vehicles.js';
import type {
  BillingSyncCategoryBreakdownDto,
  BillingSyncResponseDto,
  BillingSyncRideDto,
  BillingSyncStatus,
  BillingSyncStudentGroupDto,
  LicenseClass,
  RideCategory,
  RideTransmissionType,
  SignatureStatus,
  VehicleType,
} from '../types.js';

const billingQuerySchema = z.object({
  startDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')])
    .optional(),
  endDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')])
    .optional(),
  instructorId: z.union([z.string().uuid(), z.literal('')]).optional(),
  branchId: z.union([z.string().uuid(), z.literal('')]).optional(),
  studentId: z.union([z.string().uuid(), z.literal('')]).optional(),
  status: z
    .enum(['open', 'all', 'pending', 'exported', 'synced', 'ignored'])
    .optional()
    .default('open'),
});

const markSyncedBodySchema = z.object({
  rideIds: z.array(z.string().uuid()).min(1, 'Mindestens ein Termin erforderlich.').max(500),
  status: z.enum(['synced', 'exported', 'pending', 'ignored']).optional().default('synced'),
});

function createEmptyBreakdown(): BillingSyncCategoryBreakdownDto {
  return {
    regular: { count: 0, units: 0 },
    overland: { count: 0, units: 0 },
    highway: { count: 0, units: 0 },
    night: { count: 0, units: 0 },
    specialClass: { count: 0, units: 0 },
    practicalExam: { count: 0, units: 0 },
    cancelledBillable: { count: 0, units: 0 },
  };
}

function addToBreakdown(
  breakdown: BillingSyncCategoryBreakdownDto,
  status: 'completed' | 'cancelled_billable',
  category: RideCategory,
  units: number,
): void {
  if (status === 'cancelled_billable') {
    breakdown.cancelledBillable.count += 1;
    breakdown.cancelledBillable.units += units;
    return;
  }
  switch (category) {
    case 'overland':
      breakdown.overland.count += 1;
      breakdown.overland.units += units;
      break;
    case 'highway':
      breakdown.highway.count += 1;
      breakdown.highway.units += units;
      break;
    case 'night':
      breakdown.night.count += 1;
      breakdown.night.units += units;
      break;
    case 'special_class':
      breakdown.specialClass.count += 1;
      breakdown.specialClass.units += units;
      break;
    case 'practical_exam':
      breakdown.practicalExam.count += 1;
      breakdown.practicalExam.units += units;
      break;
    case 'regular':
    default:
      breakdown.regular.count += 1;
      breakdown.regular.units += units;
      break;
  }
}

export async function registerBillingSyncRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/billing-sync', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = billingQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Filterparameter.',
      });
    }

    const q = parsed.data;
    const isInstructorOnly = ctx.authUser.role === 'instructor';
    const filterInstructorId = isInstructorOnly
      ? ctx.authUser.id
      : q.instructorId?.trim() || null;
    const filterStartDate = q.startDate?.trim() || null;
    const filterEndDate = q.endDate?.trim() || null;
    const filterBranchId = q.branchId?.trim() || null;
    const filterStudentId = q.studentId?.trim() || null;
    const statusFilter = q.status;

    const pool = getPool();

    const [ridesRes, metaInstRes, metaBranchRes, metaStuRes] = await Promise.all([
      pool.query<{
        id: string;
        school_id: string | null;
        instructor_id: string;
        instructor_name: string | null;
        student_id: string;
        student_name: string | null;
        student_short_code: string | null;
        license_class: LicenseClass | null;
        student_lesson_duration_min: number | null;
        student_default_branch_id: string | null;
        branch_id: string | null;
        branch_name: string | null;
        vehicle_id: string | null;
        vehicle_code: string | null;
        vehicle_label: string | null;
        vehicle_type: VehicleType | null;
        secondary_vehicle_id: string | null;
        secondary_vehicle_code: string | null;
        secondary_vehicle_label: string | null;
        secondary_vehicle_type: VehicleType | null;
        category: string | null;
        lesson_date: string;
        start_time: string;
        end_time: string;
        duration_min: number;
        lesson_topic: string | null;
        internal_notes: string | null;
        status: 'completed' | 'cancelled_billable';
        cancellation_reason: string | null;
        billing_sync_status: BillingSyncStatus | null;
        billing_synced_at: Date | string | null;
        billing_synced_by_user_id: string | null;
        billing_synced_by_name: string | null;
        ai_note: string | null;
        default_unit_duration: number | null;
        transmission?: RideTransmissionType | null;
        signature_status?: SignatureStatus | null;
        signed_at?: Date | string | null;
        student_signature_data?: string | null;
        exam_session_id?: string | null;
        is_warm_up?: boolean;
        billable_exam_fee?: boolean;
      }>(
        `SELECT pr.id,
                pr.school_id,
                pr.instructor_id,
                inst.full_name AS instructor_name,
                pr.student_id,
                stu.full_name AS student_name,
                stu.short_code AS student_short_code,
                stu.license_class,
                stu.lesson_duration_min AS student_lesson_duration_min,
                stu.default_branch_id AS student_default_branch_id,
                pr.branch_id,
                COALESCE(rb.name, sb.name) AS branch_name,
                pr.vehicle_id,
                v.code AS vehicle_code,
                v.label AS vehicle_label,
                v.vehicle_type,
                pr.secondary_vehicle_id,
                sv.code AS secondary_vehicle_code,
                sv.label AS secondary_vehicle_label,
                sv.vehicle_type AS secondary_vehicle_type,
                pr.category,
                pr.transmission,
                to_char(pr.lesson_date, 'YYYY-MM-DD') AS lesson_date,
                pr.start_time,
                pr.end_time,
                pr.duration_min,
                pr.lesson_topic,
                pr.internal_notes,
                pr.status,
                pr.cancellation_reason,
                pr.billing_sync_status,
                pr.billing_synced_at,
                pr.billing_synced_by_user_id,
                sync_u.full_name AS billing_synced_by_name,
                pr.ai_note,
                wr.default_lesson_duration_min AS default_unit_duration,
                COALESCE(pr.signature_status, 'unsigned') AS signature_status,
                pr.signed_at,
                pr.student_signature_data,
                pr.exam_session_id,
                COALESCE(pr.is_warm_up, FALSE) AS is_warm_up,
                COALESCE(pr.billable_exam_fee, FALSE) AS billable_exam_fee
           FROM planned_rides pr
           JOIN users stu ON stu.id = pr.student_id
           LEFT JOIN users inst ON inst.id = pr.instructor_id
           LEFT JOIN users sync_u ON sync_u.id = pr.billing_synced_by_user_id
           LEFT JOIN branches rb ON rb.id = pr.branch_id
           LEFT JOIN branches sb ON sb.id = stu.default_branch_id
           LEFT JOIN vehicles v ON v.id = pr.vehicle_id
           LEFT JOIN vehicles sv ON sv.id = pr.secondary_vehicle_id
           LEFT JOIN work_rules wr ON wr.instructor_id = pr.instructor_id
          WHERE (pr.school_id = $1 OR (pr.school_id IS NULL AND pr.instructor_id = $1))
            AND pr.status IN ('completed', 'cancelled_billable')
            AND (pr.category <> 'practical_exam' OR COALESCE(pr.billable_exam_fee, FALSE) = TRUE)
            AND ($2::uuid IS NULL OR pr.instructor_id = $2::uuid)
            AND ($3::date IS NULL OR pr.lesson_date >= $3::date)
            AND ($4::date IS NULL OR pr.lesson_date <= $4::date)
            AND ($5::uuid IS NULL OR COALESCE(pr.branch_id, stu.default_branch_id) = $5::uuid)
            AND ($6::uuid IS NULL OR pr.student_id = $6::uuid)
            AND (
              $7::text = 'all'
              OR ($7::text = 'open' AND COALESCE(pr.billing_sync_status, 'pending') IN ('pending', 'exported'))
              OR COALESCE(pr.billing_sync_status, 'pending') = $7::text
            )
          ORDER BY stu.full_name ASC, pr.lesson_date DESC, pr.start_time DESC`,
        [
          ctx.schoolId,
          filterInstructorId,
          filterStartDate,
          filterEndDate,
          filterBranchId,
          filterStudentId,
          statusFilter,
        ],
      ),
      pool.query<{ id: string; full_name: string }>(
        `SELECT id, full_name
           FROM users
          WHERE (school_id = $1 OR id = $1)
            AND role IN ('school_admin', 'instructor')
            AND is_active = TRUE
          ORDER BY full_name ASC`,
        [ctx.schoolId],
      ),
      pool.query<{ id: string; name: string }>(
        `SELECT id, name
           FROM branches
          WHERE school_id = $1 OR instructor_id = $1
          ORDER BY name ASC`,
        [ctx.schoolId],
      ),
      pool.query<{ id: string; full_name: string; license_class: LicenseClass | null }>(
        `SELECT id, full_name, license_class
           FROM users
          WHERE (school_id = $1 OR instructor_id = $1)
            AND role = 'student'
          ORDER BY full_name ASC`,
        [ctx.schoolId],
      ),
    ]);

    const groupMap = new Map<string, BillingSyncStudentGroupDto>();
    const summary: BillingSyncResponseDto['summary'] = {
      totalRides: 0,
      totalUnits: 0,
      openRidesCount: 0,
      openUnitsCount: 0,
      exportedRidesCount: 0,
      syncedRidesCount: 0,
      ignoredRidesCount: 0,
      billableCancelCount: 0,
      studentCount: 0,
    };

    for (const r of ridesRes.rows) {
      const category = normalizeRideCategory(r.category);
      const unitsCount =
        category === 'practical_exam'
          ? 1
          : getRideUnitsCount(
              { durationMin: r.duration_min },
              r.student_lesson_duration_min
                ? { lessonDurationMin: r.student_lesson_duration_min }
                : undefined,
              r.default_unit_duration ?? 45,
            );
      const syncStatus: BillingSyncStatus = r.billing_sync_status ?? 'pending';
      const sigStatus: SignatureStatus = r.signature_status ?? 'unsigned';
      const effectiveBranchId = r.branch_id ?? r.student_default_branch_id ?? null;

      const rideDto: BillingSyncRideDto = {
        id: r.id,
        schoolId: r.school_id ?? ctx.schoolId,
        instructorId: r.instructor_id,
        instructorName: r.instructor_name?.trim() || 'Fahrlehrer',
        studentId: r.student_id,
        studentName: r.student_name?.trim() || 'Fahrschüler',
        studentShortCode: r.student_short_code ?? null,
        licenseClass: r.license_class ?? 'B',
        branchId: effectiveBranchId,
        branchName: r.branch_name ?? null,
        vehicleId: r.vehicle_id,
        vehicleCode: r.vehicle_code?.trim() || 'Fahrzeug',
        vehicleLabel: r.vehicle_label?.trim() || r.vehicle_code?.trim() || 'Fahrzeug',
        vehicleType: r.vehicle_type ?? null,
        secondaryVehicleId: r.secondary_vehicle_id,
        secondaryVehicleCode: r.secondary_vehicle_code ?? null,
        secondaryVehicleLabel: r.secondary_vehicle_label ?? null,
        secondaryVehicleType: r.secondary_vehicle_type ?? null,
        category,
        transmission: r.transmission ?? 'manual',
        date: String(r.lesson_date).slice(0, 10),
        startTime: normalizePgTime(r.start_time),
        endTime: normalizePgTime(r.end_time),
        durationMin: Number(r.duration_min ?? 45),
        unitsCount,
        lessonTopic: r.lesson_topic ?? null,
        internalNotes: r.internal_notes ?? null,
        status: r.status,
        cancellationReason: r.cancellation_reason ?? null,
        billingSyncStatus: syncStatus,
        billingSyncedAt: r.billing_synced_at ? new Date(r.billing_synced_at).toISOString() : null,
        billingSyncedByUserId: r.billing_synced_by_user_id ?? null,
        billingSyncedByName: r.billing_synced_by_name ?? null,
        aiNote: r.ai_note ?? null,
        signatureStatus: sigStatus,
        signedAt: r.signed_at ? new Date(r.signed_at).toISOString() : null,
        studentSignatureData: r.student_signature_data ?? null,
        examSessionId: r.exam_session_id ?? null,
        isWarmUp: Boolean(r.is_warm_up),
        billableExamFee: Boolean(r.billable_exam_fee),
      };

      let group = groupMap.get(r.student_id);
      if (!group) {
        group = {
          studentId: r.student_id,
          studentName: rideDto.studentName,
          studentShortCode: rideDto.studentShortCode,
          licenseClass: rideDto.licenseClass,
          defaultBranchId: r.student_default_branch_id ?? null,
          defaultBranchName: r.branch_name ?? null,
          totalRides: 0,
          totalUnits: 0,
          openRidesCount: 0,
          openUnitsCount: 0,
          signedRidesCount: 0,
          unsignedCompletedRidesCount: 0,
          breakdown: createEmptyBreakdown(),
          rides: [],
        };
        groupMap.set(r.student_id, group);
      }

      group.totalRides += 1;
      group.totalUnits += unitsCount;
      if (r.status === 'completed') {
        if (sigStatus !== 'unsigned') {
          group.signedRidesCount = (group.signedRidesCount ?? 0) + 1;
        } else {
          group.unsignedCompletedRidesCount = (group.unsignedCompletedRidesCount ?? 0) + 1;
        }
      }
      const isOpen = syncStatus === 'pending' || syncStatus === 'exported';
      if (isOpen) {
        group.openRidesCount += 1;
        group.openUnitsCount += unitsCount;
      }
      addToBreakdown(group.breakdown, r.status, category, unitsCount);
      group.rides.push(rideDto);

      summary.totalRides += 1;
      summary.totalUnits += unitsCount;
      if (isOpen) {
        summary.openRidesCount += 1;
        summary.openUnitsCount += unitsCount;
      }
      if (syncStatus === 'exported') summary.exportedRidesCount += 1;
      if (syncStatus === 'synced') summary.syncedRidesCount += 1;
      if (syncStatus === 'ignored') summary.ignoredRidesCount += 1;
      if (r.status === 'cancelled_billable') summary.billableCancelCount += 1;
    }

    const groups = Array.from(groupMap.values());
    summary.studentCount = groups.length;

    const payload: BillingSyncResponseDto = {
      summary,
      groups,
      availableInstructors: metaInstRes.rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
      })),
      availableBranches: metaBranchRes.rows.map((r) => ({
        id: r.id,
        name: r.name,
      })),
      availableStudents: metaStuRes.rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        licenseClass: r.license_class ?? 'B',
      })),
    };

    return reply.send(payload);
  });

  app.post('/api/billing-sync/mark-synced', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = markSyncedBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Anfrage zum Abrechnungs-Abgleich.',
      });
    }

    const { rideIds, status } = parsed.data;
    const isInstructorOnly = ctx.authUser.role === 'instructor';

    const result = await withTransaction(async (client) => {
      const upd = await client.query<{ id: string }>(
        `UPDATE planned_rides
            SET billing_sync_status = $1,
                billing_synced_at = CASE WHEN $1 = 'pending' THEN NULL ELSE NOW() END,
                billing_synced_by_user_id = CASE WHEN $1 = 'pending' THEN NULL ELSE $2::uuid END,
                updated_at = NOW()
          WHERE id = ANY($3::uuid[])
            AND (school_id = $4 OR (school_id IS NULL AND instructor_id = $4))
            AND ($5::boolean = FALSE OR instructor_id = $2::uuid)
            AND status IN ('completed', 'cancelled_billable')
            AND (category <> 'practical_exam' OR COALESCE(billable_exam_fee, FALSE) = TRUE)
          RETURNING id`,
        [status, ctx.authUser.id, rideIds, ctx.schoolId, isInstructorOnly],
      );

      const cntRes = await client.query<{ cnt: string }>(
        isInstructorOnly
          ? `SELECT COUNT(*)::text AS cnt
               FROM planned_rides
              WHERE instructor_id = $1
                AND status IN ('completed', 'cancelled_billable')
                AND billing_sync_status IN ('pending', 'exported')
                AND (category <> 'practical_exam' OR COALESCE(billable_exam_fee, FALSE) = TRUE)`
          : `SELECT COUNT(*)::text AS cnt
               FROM planned_rides
              WHERE (school_id = $1 OR (school_id IS NULL AND instructor_id = $1))
                AND status IN ('completed', 'cancelled_billable')
                AND billing_sync_status IN ('pending', 'exported')
                AND (category <> 'practical_exam' OR COALESCE(billable_exam_fee, FALSE) = TRUE)`,
        [isInstructorOnly ? ctx.authUser.id : ctx.schoolId],
      );

      return {
        updatedIds: upd.rows.map((r) => r.id),
        openBillingSyncCount: Number(cntRes.rows[0]?.cnt ?? 0),
      };
    });

    if (result.updatedIds.length === 0) {
      return reply.code(404).send({
        error: 'Keine passenden abrechenbaren Fahrstunden gefunden.',
      });
    }

    return reply.send({
      updatedCount: result.updatedIds.length,
      rideIds: result.updatedIds,
      status,
      syncedAt: status === 'pending' ? null : new Date().toISOString(),
      syncedByUserId: status === 'pending' ? null : ctx.authUser.id,
      syncedByName: status === 'pending' ? null : ctx.authUser.fullName,
      openBillingSyncCount: result.openBillingSyncCount,
    });
  });
}
