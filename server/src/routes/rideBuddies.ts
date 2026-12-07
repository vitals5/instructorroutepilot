import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  canonicalizeBuddyPairIds,
  loadSchoolRideBuddies,
} from '../services/rideBuddies.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';

const createRideBuddySchema = z.object({
  studentAId: z.string().uuid(),
  studentBId: z.string().uuid(),
  notes: z.string().trim().max(300).nullable().optional(),
});

/**
 * Manages Ride-Buddy carpool student pairs for zero-minute handover tours.
 */
export async function registerRideBuddyRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/ride-buddies', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const rideBuddies = await loadSchoolRideBuddies(ctx.schoolId);
    return reply.send({ rideBuddies });
  });

  app.post('/api/ride-buddies', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = createRideBuddySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Ride-Buddy-Auswahl.',
      });
    }

    const { studentAId, studentBId, notes } = parsed.data;
    if (studentAId === studentBId) {
      return reply.code(400).send({
        error: 'Für eine Fahrgemeinschaft müssen zwei verschiedene Fahrschüler ausgewählt werden.',
      });
    }

    const stuRes = await getPool().query<{ id: string; school_id: string | null }>(
      `SELECT id, school_id
         FROM users
        WHERE id = ANY($1::uuid[])
          AND role = 'student'`,
      [[studentAId, studentBId]],
    );

    const foundMap = new Map(stuRes.rows.map((r) => [r.id, r]));
    const stuA = foundMap.get(studentAId);
    const stuB = foundMap.get(studentBId);
    if (!stuA || !stuB) {
      return reply.code(404).send({
        error: 'Mindestens ein ausgewählter Fahrschüler wurde nicht gefunden.',
      });
    }
    if (stuA.school_id !== ctx.schoolId || stuB.school_id !== ctx.schoolId) {
      return reply.code(403).send({
        error: 'Zugriff verweigert: Fahrschüler gehören nicht zu Ihrer Fahrschule.',
      });
    }

    const [canonA, canonB] = canonicalizeBuddyPairIds(studentAId, studentBId);
    const cleanNotes = notes?.trim() || null;

    const insRes = await getPool().query<{ id: string }>(
      `INSERT INTO student_ride_buddies (
         school_id, student_a_id, student_b_id, notes, created_by_user_id
       ) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (school_id, student_a_id, student_b_id) DO UPDATE
         SET notes = COALESCE(EXCLUDED.notes, student_ride_buddies.notes)
       RETURNING id`,
      [ctx.schoolId, canonA, canonB, cleanNotes, ctx.authUser.id],
    );

    const createdId = insRes.rows[0]?.id;
    const rideBuddies = await loadSchoolRideBuddies(ctx.schoolId);
    const pair =
      rideBuddies.find(
        (b) =>
          b.id === createdId ||
          (b.studentAId === canonA && b.studentBId === canonB),
      ) ?? null;

    await recordSecurityAuditEvent({
      eventType: 'RIDE_BUDDY_PAIR_CREATED',
      userId: ctx.authUser.id,
      email: ctx.authUser.email,
      ip: extractClientIp(request),
      details: {
        schoolId: ctx.schoolId,
        pairId: pair?.id ?? createdId,
        studentAId: canonA,
        studentBId: canonB,
      },
    });

    return reply.code(201).send({ pair, rideBuddies });
  });

  app.delete('/api/ride-buddies/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Ride-Buddy-ID.' });
    }

    const delRes = await getPool().query<{ id: string }>(
      `DELETE FROM student_ride_buddies
        WHERE id = $1 AND school_id = $2
        RETURNING id`,
      [id, ctx.schoolId],
    );
    if ((delRes.rowCount ?? 0) === 0) {
      return reply.code(404).send({ error: 'Ride-Buddy-Verknüpfung nicht gefunden.' });
    }

    await recordSecurityAuditEvent({
      eventType: 'RIDE_BUDDY_PAIR_DELETED',
      userId: ctx.authUser.id,
      email: ctx.authUser.email,
      ip: extractClientIp(request),
      details: { schoolId: ctx.schoolId, pairId: id },
    });

    const rideBuddies = await loadSchoolRideBuddies(ctx.schoolId);
    return reply.send({ ok: true, rideBuddies });
  });
}
