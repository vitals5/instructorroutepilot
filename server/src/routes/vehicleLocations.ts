import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { todayBerlinIso, utcDateToBerlinParts } from '../services/dateUtils.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import { loadSchoolVehicleAvailabilityRules } from '../services/vehicleAvailability.js';
import { loadSchoolVehicleBlockedPeriods } from '../services/vehicleBlockers.js';
import { computeVehicleLiveLocations } from '../services/vehicleLocations.js';
import { loadSchoolSpecialLocations } from '../services/studentLocations.js';
import {
  loadInstructorBranches,
  loadInstructorStudents,
  loadInstructorVehicles,
  loadSchoolInstructorProfiles,
  loadSchoolInstructors,
  loadSchoolLessons,
} from '../services/workspace.js';

const locationsQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  at: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
});

export async function registerVehicleLocationRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/vehicles/locations', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = locationsQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Datum- oder Uhrzeit-Parameter.' });
    }

    const now = new Date();
    const berlinNow = utcDateToBerlinParts(now);
    const dateIso = parsed.data.date ?? berlinNow.date ?? todayBerlinIso(now);
    const atTime = parsed.data.at ?? berlinNow.time;

    const db = getPool();
    const [
      vehicles,
      branches,
      specialLocations,
      instructors,
      instructorProfiles,
      students,
      schoolLessons,
      vehicleBlockedPeriods,
      vehicleAvailabilityRules,
    ] = await Promise.all([
      loadInstructorVehicles(ctx.schoolId, db),
      loadInstructorBranches(ctx.schoolId, db),
      loadSchoolSpecialLocations(ctx.schoolId, db).catch(() => []),
      loadSchoolInstructors(ctx.schoolId, db).catch(() => []),
      loadSchoolInstructorProfiles(ctx.schoolId, db).catch(() => []),
      loadInstructorStudents(ctx.schoolId, undefined, undefined, db, {
        targetInstructorId: ctx.targetInstructorId ?? ctx.authUser.id,
      }).catch(() => []),
      loadSchoolLessons(ctx.schoolId, undefined, db),
      loadSchoolVehicleBlockedPeriods(ctx.schoolId, {
        fromIso: dateIso,
        toIso: dateIso,
        db,
      }).catch(() => []),
      loadSchoolVehicleAvailabilityRules(ctx.schoolId, { db }).catch(() => []),
    ]);

    const payload = computeVehicleLiveLocations({
      vehicles,
      schoolLessons,
      vehicleBlockedPeriods,
      vehicleAvailabilityRules,
      branches,
      specialLocations,
      instructors,
      instructorProfiles,
      students,
      dateIso,
      atTime,
      now,
    });

    return reply.send(payload);
  });
}
