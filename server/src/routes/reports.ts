import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  loadEfficiencyReportFromDb,
  resolveReportDateRange,
} from '../services/efficiencyReports.js';
import { loadFahrlgProtocolReportFromDb } from '../services/fahrlgCompliance.js';
import {
  loadSchoolFinancialSettings,
  saveSchoolFinancialSettings,
} from '../services/financialControlling.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import type { LicenseClass } from '../types.js';

const LICENSE_CLASS_ENUM = ['B', 'B197', 'B78', 'BE', 'A', 'A2', 'A1', 'AM'] as const;

const efficiencyQuerySchema = z.object({
  startDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')])
    .optional(),
  endDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')])
    .optional(),
  instructorId: z.union([z.string().uuid(), z.literal('')]).optional(),
  vehicleId: z.union([z.string().uuid(), z.literal('')]).optional(),
  branchId: z.union([z.string().uuid(), z.literal('')]).optional(),
  licenseClass: z.union([z.enum(LICENSE_CLASS_ENUM), z.literal('')]).optional(),
});

const fahrlgProtocolQuerySchema = z.object({
  month: z
    .union([z.string().regex(/^\d{4}-\d{2}$/), z.literal('')])
    .optional(),
  startDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')])
    .optional(),
  endDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')])
    .optional(),
  instructorId: z.union([z.string().uuid(), z.literal('')]).optional(),
});

export async function registerReportRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/reports/efficiency', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = efficiencyQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Report-Filterparameter.',
      });
    }

    const q = parsed.data;
    const isRestrictedInstructor = ctx.authUser.role === 'instructor';
    const requestedInstructorId = q.instructorId?.trim() || null;

    if (
      isRestrictedInstructor &&
      requestedInstructorId &&
      requestedInstructorId !== ctx.authUser.id
    ) {
      return reply.code(403).send({
        error: 'Als Fahrlehrer können Sie nur Ihre eigenen Kennzahlen einsehen.',
      });
    }

    const dateRange = resolveReportDateRange({
      startDate: q.startDate?.trim() || undefined,
      endDate: q.endDate?.trim() || undefined,
    });
    if (!dateRange.ok) {
      return reply.code(400).send({ error: dateRange.error });
    }

    const pool = getPool();
    const filterInstructorId = isRestrictedInstructor
      ? ctx.authUser.id
      : requestedInstructorId;
    const filterVehicleId = q.vehicleId?.trim() || null;
    const filterBranchId = q.branchId?.trim() || null;
    const filterLicenseClass = (q.licenseClass?.trim() || null) as LicenseClass | null;

    if (!isRestrictedInstructor && filterInstructorId) {
      const instCheck = await pool.query<{ school_id: string | null }>(
        `SELECT school_id FROM users WHERE id = $1 AND role IN ('school_admin', 'instructor')`,
        [filterInstructorId],
      );
      if (instCheck.rowCount === 0 || instCheck.rows[0]?.school_id !== ctx.schoolId) {
        return reply.code(403).send({
          error: 'Zugriff verweigert: Fahrlehrer gehört nicht zu Ihrer Fahrschule.',
        });
      }
    }

    if (filterVehicleId) {
      const vehCheck = await pool.query<{ school_id: string | null }>(
        'SELECT school_id FROM vehicles WHERE id = $1',
        [filterVehicleId],
      );
      if (vehCheck.rowCount === 0 || vehCheck.rows[0]?.school_id !== ctx.schoolId) {
        return reply.code(404).send({ error: 'Fahrzeug nicht gefunden.' });
      }
    }

    if (filterBranchId) {
      const brCheck = await pool.query<{ school_id: string | null }>(
        'SELECT school_id FROM branches WHERE id = $1',
        [filterBranchId],
      );
      if (brCheck.rowCount === 0 || brCheck.rows[0]?.school_id !== ctx.schoolId) {
        return reply.code(404).send({ error: 'Filiale nicht gefunden.' });
      }
    }

    const report = await loadEfficiencyReportFromDb(
      {
        schoolId: ctx.schoolId,
        role: ctx.authUser.role,
        canViewAllInstructors: ctx.canSwitchInstructor,
        canEditRevenueRate: ctx.canManageSchool,
        restrictedToInstructorId: isRestrictedInstructor ? ctx.authUser.id : null,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        previousStartDate: dateRange.previousStartDate,
        previousEndDate: dateRange.previousEndDate,
        todayIso: dateRange.todayIso,
        filterInstructorId,
        filterVehicleId,
        filterBranchId,
        filterLicenseClass,
      },
      pool,
    );

    return reply.send(report);
  });

  const schoolAdminGuard = requireRole('school_admin');

  app.get('/api/school/financial-settings', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const settings = await loadSchoolFinancialSettings(ctx.schoolId);
    return reply.send({ settings });
  });

  app.put('/api/school/financial-settings', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const tariffSchema = z.object({
      licenseClass: z.enum(['DEFAULT', ...LICENSE_CLASS_ENUM]),
      regularUnitEur: z.number().min(0).max(500),
      specialOverlandUnitEur: z.number().min(0).max(500),
      specialHighwayUnitEur: z.number().min(0).max(500),
      specialNightUnitEur: z.number().min(0).max(500),
      specialClassUnitEur: z.number().min(0).max(500),
      practicalExamFeeEur: z.number().min(0).max(2000),
      cancellationFeeUnitEur: z.number().min(0).max(500),
    });
    const vehicleCostSchema = z.object({
      vehicleId: z.string().uuid(),
      costPerKmEur: z.number().min(0).max(50),
      monthlyFixedCostEur: z.number().min(0).max(50000),
      estimatedLessonKmPerUnit: z.number().min(0).max(200),
    });
    const instructorCostSchema = z.object({
      instructorId: z.string().uuid(),
      teachingHourlyCostEur: z.number().min(0).max(500),
      idleHourlyCostEur: z.number().min(0).max(500),
      monthlyFixedOverheadEur: z.number().min(0).max(50000),
    });
    const bodySchema = z.object({
      tariffRates: z.array(tariffSchema).max(20).optional(),
      vehicleCostProfiles: z.array(vehicleCostSchema).max(100).optional(),
      instructorCostProfiles: z.array(instructorCostSchema).max(100).optional(),
    });

    const parsed = bodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Kosten- oder Erlösparameter.',
      });
    }

    const settings = await saveSchoolFinancialSettings(ctx.schoolId, parsed.data);

    await recordSecurityAuditEvent({
      eventType: 'SCHOOL_FINANCIAL_SETTINGS_UPDATED',
      userId: ctx.authUser.id,
      email: ctx.authUser.email,
      ip: extractClientIp(request),
      details: {
        schoolId: ctx.schoolId,
        tariffCount: settings.tariffRates.length,
        vehicleProfilesCount: settings.vehicleCostProfiles.length,
        instructorProfilesCount: settings.instructorCostProfiles.length,
      },
    });

    return reply.send({ ok: true, settings });
  });

  app.get('/api/reports/fahrlg-protocol', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = fahrlgProtocolQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Protokoll-Filterparameter.',
      });
    }

    const q = parsed.data;
    const isRestrictedInstructor = ctx.authUser.role === 'instructor';
    const requestedInstructorId = q.instructorId?.trim() || null;

    if (
      isRestrictedInstructor &&
      requestedInstructorId &&
      requestedInstructorId !== ctx.authUser.id
    ) {
      return reply.code(403).send({
        error: 'Als Fahrlehrer können Sie nur Ihr eigenes FahrlG-Tagesprotokoll einsehen.',
      });
    }

    const pool = getPool();
    const filterInstructorId = isRestrictedInstructor
      ? ctx.authUser.id
      : requestedInstructorId;

    if (!isRestrictedInstructor && filterInstructorId) {
      const instCheck = await pool.query<{ school_id: string | null }>(
        `SELECT school_id FROM users WHERE id = $1 AND role IN ('school_admin', 'instructor')`,
        [filterInstructorId],
      );
      if (instCheck.rowCount === 0 || instCheck.rows[0]?.school_id !== ctx.schoolId) {
        return reply.code(403).send({
          error: 'Zugriff verweigert: Fahrlehrer gehört nicht zu Ihrer Fahrschule.',
        });
      }
    }

    const report = await loadFahrlgProtocolReportFromDb(
      {
        schoolId: ctx.schoolId,
        month: q.month?.trim() || undefined,
        startDate: q.startDate?.trim() || undefined,
        endDate: q.endDate?.trim() || undefined,
        filterInstructorId,
      },
      pool,
    );

    return reply.send(report);
  });
}
