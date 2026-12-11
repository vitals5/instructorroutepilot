import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { loadSchoolFahrlgConfig } from '../services/fahrlgCompliance.js';
import { isSchoolAdminRole } from '../services/roles.js';
import { geocodeFreeformAddressServer } from '../services/routing.js';
import { loadSchoolScheduleTimeBlocks } from '../services/scheduleTimeBlocks.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  findBestSlotsForStudent,
  type InstructorSchedulingContext,
} from '../services/slotFinder.js';
import { loadSchoolSpecialLocations } from '../services/studentLocations.js';
import {
  loadSchoolHolidayPeriods,
  loadSchoolTrafficProfile,
} from '../services/trafficProfiles.js';
import { loadSchoolVehicleAvailabilityRules } from '../services/vehicleAvailability.js';
import { loadSchoolVehicleBlockedPeriods } from '../services/vehicleBlockers.js';
import {
  loadDrivingSchool,
  loadInstructorBlockedPeriods,
  loadInstructorBranches,
  loadInstructorProfile,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadInstructorWorkRules,
  loadSchoolInstructors,
  loadSchoolLessons,
} from '../services/workspace.js';

const findBestSlotsSchema = z.object({
  studentId: z.string().uuid(),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  durationMin: z.number().int().min(30).max(240).default(90),
  category: z
    .enum(['regular', 'overland', 'highway', 'night', 'special_class'])
    .default('regular'),
  instructorId: z.string().uuid().nullable().optional(),
  pickupLocation: z
    .object({
      type: z
        .enum(['home', 'branch', 'meeting_point', 'custom', 'special', 'saved_location', 'handoff'])
        .optional(),
      label: z.string().max(160).optional(),
      address: z.string().max(300).optional(),
      lat: z.number().finite().nullable().optional(),
      lng: z.number().finite().nullable().optional(),
      branchId: z.string().uuid().nullable().optional(),
      specialLocationId: z.string().uuid().nullable().optional(),
      savedLocationId: z.string().uuid().nullable().optional(),
    })
    .nullable()
    .optional(),
  includeWithoutAvailability: z.boolean().optional(),
  maxResults: z.number().int().min(1).max(12).optional(),
});

export async function registerSlotFinderRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.post('/api/slots/find-best', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = findBestSlotsSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Suchparameter für den Terminfinder.',
      });
    }
    const reqData = parsed.data;
    if (reqData.dateTo < reqData.dateFrom) {
      return reply.code(400).send({ error: 'Enddatum muss am oder nach dem Startdatum liegen.' });
    }

    const db = getPool();
    const canSwitchInstructor =
      isSchoolAdminRole(ctx.authUser.role) || ctx.authUser.role === 'dispatcher';
    const effectiveInstructorFilter = canSwitchInstructor
      ? reqData.instructorId ?? null
      : ctx.authUser.id;

    // Optionally geocode a freeform pickup address once before scanning days
    let pickupLocation = reqData.pickupLocation ?? null;
    if (
      pickupLocation?.address?.trim() &&
      pickupLocation.lat == null &&
      pickupLocation.lng == null &&
      !pickupLocation.branchId &&
      !pickupLocation.specialLocationId &&
      !pickupLocation.savedLocationId
    ) {
      const geo = await geocodeFreeformAddressServer(pickupLocation.address.trim()).catch(() => ({
        lat: null,
        lng: null,
      }));
      pickupLocation = {
        ...pickupLocation,
        lat: geo?.lat ?? null,
        lng: geo?.lng ?? null,
      };
    }

    const [
      school,
      schoolInstructors,
      vehicles,
      branches,
      specialLocations,
      students,
      schoolLessons,
      vehicleBlockedPeriods,
      vehicleAvailabilityRules,
      scheduleTimeBlocks,
      fahrlgConfig,
      trafficProfile,
    ] = await Promise.all([
      loadDrivingSchool(ctx.schoolId, db),
      loadSchoolInstructors(ctx.schoolId, db),
      loadInstructorVehicles(ctx.schoolId, db),
      loadInstructorBranches(ctx.schoolId, db),
      loadSchoolSpecialLocations(ctx.schoolId, db).catch(() => []),
      loadInstructorStudents(ctx.schoolId, undefined, undefined, db, {
        targetInstructorId: effectiveInstructorFilter ?? ctx.authUser.id,
      }),
      loadSchoolLessons(ctx.schoolId, undefined, db),
      loadSchoolVehicleBlockedPeriods(ctx.schoolId, {
        fromIso: reqData.dateFrom,
        toIso: reqData.dateTo,
        db,
      }).catch(() => []),
      loadSchoolVehicleAvailabilityRules(ctx.schoolId, { db }).catch(() => []),
      loadSchoolScheduleTimeBlocks(ctx.schoolId, {
        fromDate: reqData.dateFrom,
        toDate: reqData.dateTo,
        db,
      }).catch(() => []),
      loadSchoolFahrlgConfig(ctx.schoolId, db),
      loadSchoolTrafficProfile(ctx.schoolId, { db }).catch(() => null),
    ]);

    const student = students.find((s) => s.id === reqData.studentId);
    if (!student) {
      return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
    }

    const targetInstructors = schoolInstructors.filter(
      (i) => i.isActive && (!effectiveInstructorFilter || i.id === effectiveInstructorFilter),
    );
    const instructorContexts: InstructorSchedulingContext[] = await Promise.all(
      targetInstructors.map(async (inst) => {
        const [profile, workRules, blockedPeriods] = await Promise.all([
          loadInstructorProfile(inst.id, db).catch(() => null),
          loadInstructorWorkRules(inst.id, db),
          loadInstructorBlockedPeriods(inst.id, db).catch(() => []),
        ]);
        return {
          instructor: inst,
          profile,
          workRules,
          blockedPeriods,
        };
      }),
    );

    const slotYear = Number(reqData.dateFrom.slice(0, 4)) || new Date().getFullYear();
    const schoolHolidays = trafficProfile
      ? await loadSchoolHolidayPeriods(trafficProfile.federalState ?? 'BY', [slotYear, slotYear + 1], {
          db,
        }).catch(() => [])
      : [];

    const response = findBestSlotsForStudent({
      request: {
        ...reqData,
        instructorId: effectiveInstructorFilter,
        pickupLocation,
      },
      student,
      school,
      instructorContexts,
      vehicles,
      branches,
      specialLocations,
      schoolLessons,
      vehicleBlockedPeriods,
      vehicleAvailabilityRules,
      scheduleTimeBlocks,
      fahrlgConfig,
      trafficProfile,
      schoolHolidays,
    });

    return reply.send(response);
  });
}
