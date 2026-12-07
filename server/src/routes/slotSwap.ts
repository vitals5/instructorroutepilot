import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  acceptSlotSwapOfferByToken,
  declineSlotSwapOfferByToken,
  getSlotSwapOfferStatusByToken,
  listSchoolSlotSwapOffers,
  listStudentPendingSwapOffers,
} from '../services/slotSwap.js';

export async function registerSlotSwapRoutes(app: FastifyInstance): Promise<void> {
  const studentGuard = requireRole('student');
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/rides/swap-offers/:token', async (request, reply) => {
    const { token } = request.params as { token?: string };
    const status = await getSlotSwapOfferStatusByToken(String(token ?? ''));
    if (!status.valid) {
      return reply.code(404).send(status);
    }
    return reply.send(status);
  });

  app.post('/api/rides/swap-offers/:token/accept', async (request, reply) => {
    const { token } = request.params as { token?: string };
    const outcome = await acceptSlotSwapOfferByToken({
      token: String(token ?? ''),
      ip: extractClientIp(request),
    });
    if (!outcome.ok) {
      return reply.code(outcome.statusCode).send(outcome);
    }
    return reply.send(outcome);
  });

  app.post('/api/rides/swap-offers/:token/decline', async (request, reply) => {
    const { token } = request.params as { token?: string };
    const outcome = await declineSlotSwapOfferByToken({
      token: String(token ?? ''),
      ip: extractClientIp(request),
    });
    return reply.send(outcome);
  });

  app.get('/api/student/swap-offers', { preHandler: studentGuard }, async (request, reply) => {
    const offers = await listStudentPendingSwapOffers(request.authUser!.id);
    return reply.send({ offers });
  });

  app.get('/api/instructor/swap-offers', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const query = (request.query ?? {}) as { cancelledRideId?: string };
    const cancelledRideId =
      query.cancelledRideId && z.string().uuid().safeParse(query.cancelledRideId).success
        ? query.cancelledRideId
        : null;
    const offers = await listSchoolSlotSwapOffers(ctx.schoolId, cancelledRideId);
    return reply.send({ offers });
  });
}
