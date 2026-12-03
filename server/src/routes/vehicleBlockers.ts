import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import {
  ScheduleConflictError,
  checkRideConflictsTx,
  mapPgConflictError,
} from '../services/conflicts.js';
import { cancelPendingCreatedNoticeJobs, syncRideReminderJob } from '../services/notifications.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  VEHICLE_BLOCK_TYPE_LABELS,
  findRidesConflictingWithVehicleBlocker,
  loadSchoolVehicleBlockedPeriods,
} from '../services/vehicleBlockers.js';
import type { VehicleBlockType } from '../types.js';

const blockTypeEnum = z.enum([
  'maintenance',
  'inspection',
  'tire_change',
  'repair',
  'charging',
  'other',
]);

const checkConflictsSchema = z.object({
  vehicleId: z.string().uuid(),
  startAt: z.string().min(10).max(60),
  endAt: z.string().min(10).max(60),
  excludeBlockerId: z.string().uuid().optional(),
});

const blockerWriteSchema = z.object({
  vehicleId: z.string().uuid(),
  blockType: blockTypeEnum,
  startAt: z.string().min(10).max(60),
  endAt: z.string().min(10).max(60),
  locationBranchId: z.string().uuid().nullable().optional(),
  locationLabel: z.string().trim().max(250).nullable().optional(),
  notes: z.string().trim().max(1200).nullable().optional(),
  conflictAction: z
    .enum(['none', 'reassign_vehicle', 'mark_reschedule'])
    .optional()
    .default('none'),
  reassignments: z
    .array(
      z.object({
        rideId: z.string().uuid(),
        replacementVehicleId: z.string().uuid(),
      }),
    )
    .optional(),
  replacementVehicleId: z.string().uuid().nullable().optional(),
});

function parseIsoTimestampPair(
  startRaw: string,
  endRaw: string,
): { startIso: string; endIso: string } | null {
  const s = new Date(startRaw);
  const e = new Date(endRaw);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e.getTime() <= s.getTime()) {
    return null;
  }
  return { startIso: s.toISOString(), endIso: e.toISOString() };
}

export async function registerVehicleBlockerRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/vehicle-blockers', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const querySchema = z.object({
      vehicleId: z.union([z.string().uuid(), z.literal('')]).optional(),
      from: z.string().max(60).optional(),
      to: z.string().max(60).optional(),
    });
    const parsed = querySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Filterparameter für Fahrzeug-Blocker.' });
    }

    const blockers = await loadSchoolVehicleBlockedPeriods(ctx.schoolId, {
      vehicleId: parsed.data.vehicleId?.trim() || undefined,
      fromIso: parsed.data.from?.trim() || undefined,
      toIso: parsed.data.to?.trim() || undefined,
    });
    return reply.send({ blockers });
  });

  app.post(
    '/api/vehicle-blockers/check-conflicts',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const parsed = checkConflictsSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Prüfparameter.',
        });
      }
      const pair = parseIsoTimestampPair(parsed.data.startAt, parsed.data.endAt);
      if (!pair) {
        return reply.code(400).send({
          error: 'Endzeitpunkt muss nach dem Startzeitpunkt liegen.',
        });
      }

      const vehCheck = await getPool().query<{ id: string }>(
        'SELECT id FROM vehicles WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1',
        [parsed.data.vehicleId, ctx.schoolId],
      );
      if (vehCheck.rowCount === 0) {
        return reply.code(404).send({ error: 'Fahrzeug gehört nicht zu dieser Fahrschule.' });
      }

      const conflicts = await findRidesConflictingWithVehicleBlocker({
        schoolId: ctx.schoolId,
        vehicleId: parsed.data.vehicleId,
        startAt: pair.startIso,
        endAt: pair.endIso,
        excludeBlockerId: parsed.data.excludeBlockerId,
      });

      return reply.send({ conflicts });
    },
  );

  const upsertBlockerHandler = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
    blockerId: string | null,
  ) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    if (blockerId && !z.string().uuid().safeParse(blockerId).success) {
      return reply.code(400).send({ error: 'Ungültige Blocker-ID.' });
    }

    const parsed = blockerWriteSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Daten für Fahrzeug-Blocker.',
      });
    }
    const d = parsed.data;
    const pair = parseIsoTimestampPair(d.startAt, d.endAt);
    if (!pair) {
      return reply.code(400).send({
        error: 'Endzeitpunkt muss nach dem Startzeitpunkt liegen.',
      });
    }

    const touchedRideIds: string[] = [];
    let resolvedCount = 0;

    try {
      const txRes = await withTransaction(async (client) => {
        if (blockerId) {
          const existingRes = await client.query<{ id: string }>(
            'SELECT id FROM vehicle_blocked_periods WHERE id = $1 AND school_id = $2 FOR UPDATE',
            [blockerId, ctx.schoolId],
          );
          if (existingRes.rowCount === 0) {
            return { notFound: 'Fahrzeug-Blocker nicht gefunden.' as const };
          }
        }

        const vehRes = await client.query<{ id: string; code: string }>(
          'SELECT id, code FROM vehicles WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1',
          [d.vehicleId, ctx.schoolId],
        );
        if (vehRes.rowCount === 0) {
          return { notFound: 'Fahrzeug nicht gefunden.' as const };
        }

        let cleanBranchName: string | null = null;
        if (d.locationBranchId) {
          const brRes = await client.query<{ id: string; name: string }>(
            'SELECT id, name FROM branches WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1',
            [d.locationBranchId, ctx.schoolId],
          );
          if (brRes.rowCount === 0) {
            return { badRequest: 'Ausgewählte Übergabe-Filiale nicht gefunden.' as const };
          }
          cleanBranchName = brRes.rows[0].name;
        }

        const conflicts = await findRidesConflictingWithVehicleBlocker({
          schoolId: ctx.schoolId,
          vehicleId: d.vehicleId,
          startAt: pair.startIso,
          endAt: pair.endIso,
          excludeBlockerId: blockerId ?? undefined,
          db: client,
        });

        const blockTypeLabel =
          VEHICLE_BLOCK_TYPE_LABELS[d.blockType as VehicleBlockType] ?? 'Fahrzeug-Blocker';

        if (conflicts.length > 0 && d.conflictAction === 'reassign_vehicle') {
          const explicitMap = new Map(
            (d.reassignments ?? []).map((r) => [r.rideId, r.replacementVehicleId]),
          );
          for (const conflict of conflicts) {
            const replId =
              explicitMap.get(conflict.rideId) ?? d.replacementVehicleId ?? null;
            if (!replId) continue;

            const replRes = await client.query<{
              id: string;
              code: string;
              transmission: 'manual' | 'automatic' | 'none';
              vehicle_type: string;
            }>(
              `SELECT id, code, transmission, vehicle_type
                 FROM vehicles
                WHERE id = $1
                  AND (school_id = $2 OR instructor_id = $2)
                  AND is_active = TRUE
                LIMIT 1`,
              [replId, ctx.schoolId],
            );
            const replVeh = replRes.rows[0];
            if (!replVeh) {
              throw Object.assign(
                new Error('Gewähltes Ersatzfahrzeug nicht gefunden oder inaktiv.'),
                { statusCode: 400 },
              );
            }

            const curRideRes = await client.query<{
              vehicle_id: string | null;
              secondary_vehicle_id: string | null;
              transmission: 'manual' | 'automatic' | 'mixed' | 'none';
              ai_note: string | null;
            }>(
              'SELECT vehicle_id, secondary_vehicle_id, transmission, ai_note FROM planned_rides WHERE id = $1 FOR UPDATE',
              [conflict.rideId],
            );
            const curRide = curRideRes.rows[0];
            if (!curRide) continue;

            const replacePrimary = curRide.vehicle_id === d.vehicleId;
            const replaceSecondary = curRide.secondary_vehicle_id === d.vehicleId;
            const nextVehicleId = replacePrimary ? replVeh.id : curRide.vehicle_id;
            const nextSecondaryVehicleId = replaceSecondary
              ? replVeh.id
              : curRide.secondary_vehicle_id;

            let nextTransmission = curRide.transmission;
            if (replacePrimary && !nextSecondaryVehicleId) {
              nextTransmission = replVeh.transmission;
            } else if (replaceSecondary && nextVehicleId) {
              const priRes = await client.query<{ transmission: 'manual' | 'automatic' | 'none' }>(
                'SELECT transmission FROM vehicles WHERE id = $1',
                [nextVehicleId],
              );
              const priTx = priRes.rows[0]?.transmission ?? 'manual';
              if (replVeh.transmission !== 'none' && priTx !== 'none' && priTx !== replVeh.transmission) {
                nextTransmission = 'mixed';
              } else {
                nextTransmission = priTx;
              }
            }

            await checkRideConflictsTx(client, {
              schoolId: ctx.schoolId,
              excludeLessonId: conflict.rideId,
              candidates: [
                {
                  id: conflict.rideId,
                  instructorId: conflict.instructorId,
                  studentId: conflict.studentId,
                  vehicleId: nextVehicleId,
                  secondaryVehicleId: nextSecondaryVehicleId,
                  date: conflict.date,
                  startTime: conflict.startTime,
                  endTime: conflict.endTime,
                  status: conflict.status,
                },
              ],
            });

            const reassignNote = `[Ersatzfahrzeug ${replVeh.code} statt ${vehRes.rows[0].code} wegen ${blockTypeLabel}]`;
            const baseNote = (curRide.ai_note ?? '').trim();
            const nextNote = baseNote
              ? `${baseNote} · ${reassignNote}`.slice(0, 1200)
              : reassignNote;

            await client.query(
              `UPDATE planned_rides
                  SET vehicle_id = $1,
                      secondary_vehicle_id = $2,
                      transmission = $3,
                      ai_note = $4,
                      updated_at = NOW()
                WHERE id = $5`,
              [nextVehicleId, nextSecondaryVehicleId, nextTransmission, nextNote, conflict.rideId],
            );
            touchedRideIds.push(conflict.rideId);
            resolvedCount += 1;
          }
        } else if (conflicts.length > 0 && d.conflictAction === 'mark_reschedule') {
          for (const conflict of conflicts) {
            const curRideRes = await client.query<{
              vehicle_id: string | null;
              secondary_vehicle_id: string | null;
              ai_note: string | null;
            }>(
              'SELECT vehicle_id, secondary_vehicle_id, ai_note FROM planned_rides WHERE id = $1 FOR UPDATE',
              [conflict.rideId],
            );
            const curRide = curRideRes.rows[0];
            if (!curRide) continue;

            const nextVehicleId =
              curRide.vehicle_id === d.vehicleId ? null : curRide.vehicle_id;
            const nextSecondaryVehicleId =
              curRide.secondary_vehicle_id === d.vehicleId
                ? null
                : curRide.secondary_vehicle_id;

            const prefix = `[UMPLANUNG ERFORDERLICH – ${blockTypeLabel}]`;
            const baseNote = (curRide.ai_note ?? '').trim();
            const nextNote = baseNote.startsWith('[UMPLANUNG ERFORDERLICH')
              ? baseNote
              : (baseNote ? `${prefix} ${baseNote}` : prefix).slice(0, 1200);

            await client.query(
              `UPDATE planned_rides
                  SET status = 'draft',
                      vehicle_id = $1,
                      secondary_vehicle_id = $2,
                      ai_note = $3,
                      updated_at = NOW()
                WHERE id = $4`,
              [nextVehicleId, nextSecondaryVehicleId, nextNote, conflict.rideId],
            );
            touchedRideIds.push(conflict.rideId);
            resolvedCount += 1;
          }
        }

        const effectiveLabel =
          d.locationLabel?.trim() || (cleanBranchName ? `Filiale ${cleanBranchName}` : null);

        let savedId: string;
        if (blockerId) {
          await client.query(
            `UPDATE vehicle_blocked_periods
                SET vehicle_id = $1,
                    block_type = $2,
                    start_at = $3::timestamptz,
                    end_at = $4::timestamptz,
                    location_branch_id = $5,
                    location_label = $6,
                    notes = $7
              WHERE id = $8 AND school_id = $9`,
            [
              d.vehicleId,
              d.blockType,
              pair.startIso,
              pair.endIso,
              d.locationBranchId ?? null,
              effectiveLabel,
              d.notes?.trim() || null,
              blockerId,
              ctx.schoolId,
            ],
          );
          savedId = blockerId;
        } else {
          const insRes = await client.query<{ id: string }>(
            `INSERT INTO vehicle_blocked_periods (
               school_id, vehicle_id, block_type, start_at, end_at,
               location_branch_id, location_label, notes, created_by_user_id
             ) VALUES ($1,$2,$3,$4::timestamptz,$5::timestamptz,$6,$7,$8,$9)
             RETURNING id`,
            [
              ctx.schoolId,
              d.vehicleId,
              d.blockType,
              pair.startIso,
              pair.endIso,
              d.locationBranchId ?? null,
              effectiveLabel,
              d.notes?.trim() || null,
              ctx.authUser.id,
            ],
          );
          savedId = insRes.rows[0].id;
        }

        const blockers = await loadSchoolVehicleBlockedPeriods(ctx.schoolId, { db: client });
        const blocker = blockers.find((b) => b.id === savedId) ?? null;
        return { blocker, blockers, conflicts };
      });

      if ('notFound' in txRes && txRes.notFound) {
        return reply.code(404).send({ error: txRes.notFound });
      }
      if ('badRequest' in txRes && txRes.badRequest) {
        return reply.code(400).send({ error: txRes.badRequest });
      }

      for (const rid of touchedRideIds) {
        await syncRideReminderJob(rid).catch(() => {});
        if (d.conflictAction === 'mark_reschedule') {
          await cancelPendingCreatedNoticeJobs(rid, 'Umplanung wegen Fahrzeug-Blocker').catch(
            () => {},
          );
        }
      }

      return reply.code(blockerId ? 200 : 201).send({
        blocker: txRes.blocker,
        blockers: txRes.blockers,
        resolvedCount,
        conflicts: txRes.conflicts,
      });
    } catch (err) {
      if (err instanceof ScheduleConflictError) {
        return reply.code(409).send({ error: err.message, code: err.code });
      }
      const mapped = mapPgConflictError(err);
      if (mapped) {
        return reply.code(409).send({ error: mapped.message, code: mapped.code });
      }
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 400) {
        return reply.code(400).send({ error: (err as Error).message });
      }
      throw err;
    }
  };

  app.post('/api/vehicle-blockers', { preHandler: staffGuard }, async (request, reply) => {
    return upsertBlockerHandler(request, reply, null);
  });

  app.put('/api/vehicle-blockers/:id', { preHandler: staffGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return upsertBlockerHandler(request, reply, id);
  });

  app.delete('/api/vehicle-blockers/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Blocker-ID.' });
    }

    const del = await getPool().query(
      'DELETE FROM vehicle_blocked_periods WHERE id = $1 AND school_id = $2',
      [id, ctx.schoolId],
    );
    if ((del.rowCount ?? 0) === 0) {
      return reply.code(404).send({ error: 'Fahrzeug-Blocker nicht gefunden.' });
    }

    const blockers = await loadSchoolVehicleBlockedPeriods(ctx.schoolId);
    return reply.send({ blockers });
  });
}
