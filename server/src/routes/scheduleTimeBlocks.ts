import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { addDays } from '../services/dateUtils.js';
import {
  buildPrevWeekCopyDrafts,
  findRidesConflictingWithScheduleTimeBlock,
  loadSchoolScheduleTimeBlocks,
} from '../services/scheduleTimeBlocks.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import type { ScheduleTimeBlockConflictRideDto } from '../types.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const blockCategorySchema = z.enum([
  'theory_class',
  'team_meeting',
  'admin_office',
  'absence_sick',
  'other',
]);

const createTimeBlockSchema = z.object({
  instructorId: z.string().uuid().nullable().optional(),
  branchId: z.string().uuid().nullable().optional(),
  blockCategory: blockCategorySchema.default('theory_class'),
  title: z.string().trim().min(1, 'Bitte einen Titel für den Zeitblock angeben.').max(140),
  blockDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Datum (JJJJ-MM-TT).'),
  startTime: z.string().regex(HHMM_RE, 'Ungültige Startzeit (HH:MM).'),
  endTime: z.string().regex(HHMM_RE, 'Ungültige Endzeit (HH:MM).'),
  bufferBeforeMin: z.coerce.number().int().min(0).max(180).default(0),
  bufferAfterMin: z.coerce.number().int().min(0).max(180).default(0),
});

const updateTimeBlockSchema = createTimeBlockSchema.partial();

const checkConflictsSchema = z.object({
  instructorId: z.string().uuid().nullable().optional(),
  blockDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Datum (JJJJ-MM-TT).'),
  startTime: z.string().regex(HHMM_RE, 'Ungültige Startzeit (HH:MM).'),
  endTime: z.string().regex(HHMM_RE, 'Ungültige Endzeit (HH:MM).'),
  bufferBeforeMin: z.coerce.number().int().min(0).max(180).default(0),
  bufferAfterMin: z.coerce.number().int().min(0).max(180).default(0),
});

const copyPrevWeekSchema = z.object({
  targetRangeStart: z.string().regex(ISO_DATE_RE, 'Ungültiges Startdatum (JJJJ-MM-TT).'),
  targetRangeEnd: z.string().regex(ISO_DATE_RE, 'Ungültiges Enddatum (JJJJ-MM-TT).'),
  instructorId: z.string().uuid().nullable().optional(),
  includeSchoolWide: z.boolean().optional().default(true),
  mode: z.enum(['preview', 'apply']).optional().default('preview'),
  sourceBlockIds: z.array(z.string().uuid()).optional(),
});

export async function registerScheduleTimeBlockRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/schedule-time-blocks', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const querySchema = z.object({
      from: z.string().regex(ISO_DATE_RE).optional(),
      to: z.string().regex(ISO_DATE_RE).optional(),
      instructorId: z.union([z.string().uuid(), z.literal('')]).optional(),
      includeSchoolWide: z
        .enum(['true', 'false'])
        .optional()
        .transform((v) => v !== 'false'),
    });

    const parsed = querySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Filterparameter für Zeitblöcke.' });
    }

    const blocks = await loadSchoolScheduleTimeBlocks(ctx.schoolId, {
      fromDate: parsed.data.from,
      toDate: parsed.data.to,
      instructorId: parsed.data.instructorId?.trim() || undefined,
      includeSchoolWide: parsed.data.includeSchoolWide,
    });

    return reply.send({ blocks });
  });

  app.post(
    '/api/schedule-time-blocks/check-conflicts',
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

      if (parsed.data.endTime <= parsed.data.startTime) {
        return reply.code(400).send({
          error: 'Endzeit muss nach der Startzeit liegen.',
        });
      }

      const effectiveInstructorId =
        ctx.authUser.role === 'instructor'
          ? ctx.authUser.id
          : parsed.data.instructorId === undefined
            ? null
            : parsed.data.instructorId;

      if (ctx.authUser.role === 'instructor' && parsed.data.instructorId && parsed.data.instructorId !== ctx.authUser.id) {
        return reply.code(403).send({
          error: 'Fahrlehrer können Zeitblöcke nur für sich selbst prüfen und anlegen.',
        });
      }

      const conflictingRides = await findRidesConflictingWithScheduleTimeBlock({
        schoolId: ctx.schoolId,
        instructorId: effectiveInstructorId,
        blockDate: parsed.data.blockDate,
        startTime: parsed.data.startTime,
        endTime: parsed.data.endTime,
        bufferBeforeMin: parsed.data.bufferBeforeMin,
        bufferAfterMin: parsed.data.bufferAfterMin,
      });

      return reply.send({ conflictingRides });
    },
  );

  app.post('/api/schedule-time-blocks', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = createTimeBlockSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Eingaben für den Zeitblock.',
      });
    }

    const d = parsed.data;
    if (d.endTime <= d.startTime) {
      return reply.code(400).send({
        error: 'Die Endzeit des Zeitblocks muss nach der Startzeit liegen.',
      });
    }

    let resolvedInstructorId: string | null;
    if (ctx.authUser.role === 'instructor') {
      if (d.instructorId !== undefined && d.instructorId !== ctx.authUser.id) {
        return reply.code(403).send({
          error:
            'Fahrlehrer können nur persönliche Zeitblöcke für sich selbst anlegen (fahrschulweite Blöcke nur durch Zuteiler/Leitung).',
        });
      }
      resolvedInstructorId = ctx.authUser.id;
    } else {
      resolvedInstructorId = d.instructorId === undefined ? null : d.instructorId;
    }

    const pool = getPool();
    if (resolvedInstructorId) {
      const instRes = await pool.query<{ id: string }>(
        `SELECT id FROM users
          WHERE id = $1
            AND school_id = $2
            AND role IN ('school_admin', 'instructor')
          LIMIT 1`,
        [resolvedInstructorId, ctx.schoolId],
      );
      if (instRes.rowCount === 0) {
        return reply.code(404).send({
          error: 'Gewählter Fahrlehrer gehört nicht zu dieser Fahrschule.',
        });
      }
    }

    if (d.branchId) {
      const brRes = await pool.query<{ id: string }>(
        `SELECT id FROM branches WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1`,
        [d.branchId, ctx.schoolId],
      );
      if (brRes.rowCount === 0) {
        return reply.code(404).send({
          error: 'Gewählte Filiale gehört nicht zu dieser Fahrschule.',
        });
      }
    }

    const insertRes = await pool.query<{ id: string }>(
      `INSERT INTO schedule_time_blocks (
         school_id, instructor_id, branch_id, block_category, title,
         block_date, start_time, end_time, buffer_before_min, buffer_after_min, created_by_user_id
       )
       VALUES ($1,$2,$3,$4,$5,$6::date,$7::time,$8::time,$9,$10,$11)
       RETURNING id`,
      [
        ctx.schoolId,
        resolvedInstructorId,
        d.branchId ?? null,
        d.blockCategory,
        d.title,
        d.blockDate,
        d.startTime,
        d.endTime,
        d.bufferBeforeMin,
        d.bufferAfterMin,
        ctx.authUser.id,
      ],
    );

    const createdId = insertRes.rows[0].id;
    const [blocks, conflictingRides] = await Promise.all([
      loadSchoolScheduleTimeBlocks(ctx.schoolId),
      findRidesConflictingWithScheduleTimeBlock({
        schoolId: ctx.schoolId,
        instructorId: resolvedInstructorId,
        blockDate: d.blockDate,
        startTime: d.startTime,
        endTime: d.endTime,
        bufferBeforeMin: d.bufferBeforeMin,
        bufferAfterMin: d.bufferAfterMin,
      }),
    ]);

    const block = blocks.find((b) => b.id === createdId)!;

    await recordSecurityAuditEvent({
      eventType: 'SCHEDULE_TIME_BLOCK_CREATED',
      userId: ctx.authUser.id,
      ip: request.ip,
      details: {
        schoolId: ctx.schoolId,
        blockId: createdId,
        instructorId: resolvedInstructorId ?? 'school_wide',
        blockCategory: d.blockCategory,
        blockDate: d.blockDate,
        startTime: d.startTime,
        endTime: d.endTime,
        conflictsCount: conflictingRides.length,
      },
    });

    return reply.code(201).send({ block, blocks, conflictingRides });
  });

  app.put('/api/schedule-time-blocks/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Zeitblock-ID.' });
    }

    const parsed = updateTimeBlockSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Aktualisierungsdaten.',
      });
    }

    const existingList = await loadSchoolScheduleTimeBlocks(ctx.schoolId);
    const existing = existingList.find((b) => b.id === id);
    if (!existing) {
      return reply.code(404).send({ error: 'Zeitblock nicht gefunden.' });
    }

    if (ctx.authUser.role === 'instructor' && existing.instructorId !== ctx.authUser.id) {
      return reply.code(403).send({
        error: 'Fahrlehrer dürfen nur ihre eigenen persönlichen Zeitblöcke bearbeiten.',
      });
    }

    const d = parsed.data;
    let nextInstructorId =
      d.instructorId !== undefined ? d.instructorId : existing.instructorId;

    if (ctx.authUser.role === 'instructor' && nextInstructorId !== ctx.authUser.id) {
      return reply.code(403).send({
        error: 'Fahrlehrer dürfen einen Zeitblock keinem anderen Fahrlehrer oder fahrschulweit zuweisen.',
      });
    }

    const nextBranchId = d.branchId !== undefined ? d.branchId : existing.branchId;
    const nextCategory = d.blockCategory ?? existing.blockCategory;
    const nextTitle = d.title ?? existing.title;
    const nextDate = d.blockDate ?? existing.blockDate;
    const nextStart = d.startTime ?? existing.startTime;
    const nextEnd = d.endTime ?? existing.endTime;
    const nextBufBefore = d.bufferBeforeMin ?? existing.bufferBeforeMin;
    const nextBufAfter = d.bufferAfterMin ?? existing.bufferAfterMin;

    if (nextEnd <= nextStart) {
      return reply.code(400).send({
        error: 'Die Endzeit des Zeitblocks muss nach der Startzeit liegen.',
      });
    }

    const pool = getPool();
    if (nextInstructorId) {
      const instRes = await pool.query<{ id: string }>(
        `SELECT id FROM users
          WHERE id = $1 AND school_id = $2 AND role IN ('school_admin', 'instructor')
          LIMIT 1`,
        [nextInstructorId, ctx.schoolId],
      );
      if (instRes.rowCount === 0) {
        return reply.code(404).send({
          error: 'Gewählter Fahrlehrer gehört nicht zu dieser Fahrschule.',
        });
      }
    }

    if (nextBranchId) {
      const brRes = await pool.query<{ id: string }>(
        `SELECT id FROM branches WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1`,
        [nextBranchId, ctx.schoolId],
      );
      if (brRes.rowCount === 0) {
        return reply.code(404).send({
          error: 'Gewählte Filiale gehört nicht zu dieser Fahrschule.',
        });
      }
    }

    await pool.query(
      `UPDATE schedule_time_blocks
          SET instructor_id = $3,
              branch_id = $4,
              block_category = $5,
              title = $6,
              block_date = $7::date,
              start_time = $8::time,
              end_time = $9::time,
              buffer_before_min = $10,
              buffer_after_min = $11
        WHERE id = $1 AND school_id = $2`,
      [
        id,
        ctx.schoolId,
        nextInstructorId,
        nextBranchId,
        nextCategory,
        nextTitle,
        nextDate,
        nextStart,
        nextEnd,
        nextBufBefore,
        nextBufAfter,
      ],
    );

    const [blocks, conflictingRides] = await Promise.all([
      loadSchoolScheduleTimeBlocks(ctx.schoolId),
      findRidesConflictingWithScheduleTimeBlock({
        schoolId: ctx.schoolId,
        instructorId: nextInstructorId,
        blockDate: nextDate,
        startTime: nextStart,
        endTime: nextEnd,
        bufferBeforeMin: nextBufBefore,
        bufferAfterMin: nextBufAfter,
      }),
    ]);

    const block = blocks.find((b) => b.id === id)!;

    await recordSecurityAuditEvent({
      eventType: 'SCHEDULE_TIME_BLOCK_UPDATED',
      userId: ctx.authUser.id,
      ip: request.ip,
      details: {
        schoolId: ctx.schoolId,
        blockId: id,
        blockDate: nextDate,
        startTime: nextStart,
        endTime: nextEnd,
        conflictsCount: conflictingRides.length,
      },
    });

    return reply.send({ block, blocks, conflictingRides });
  });

  app.delete('/api/schedule-time-blocks/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Zeitblock-ID.' });
    }

    const pool = getPool();
    const existingRes = await pool.query<{ id: string; instructor_id: string | null }>(
      'SELECT id, instructor_id FROM schedule_time_blocks WHERE id = $1 AND school_id = $2 LIMIT 1',
      [id, ctx.schoolId],
    );
    if (existingRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Zeitblock nicht gefunden.' });
    }

    if (
      ctx.authUser.role === 'instructor' &&
      existingRes.rows[0].instructor_id !== ctx.authUser.id
    ) {
      return reply.code(403).send({
        error: 'Fahrlehrer dürfen nur ihre eigenen persönlichen Zeitblöcke löschen.',
      });
    }

    await pool.query(
      'DELETE FROM schedule_time_blocks WHERE id = $1 AND school_id = $2',
      [id, ctx.schoolId],
    );

    const blocks = await loadSchoolScheduleTimeBlocks(ctx.schoolId);

    await recordSecurityAuditEvent({
      eventType: 'SCHEDULE_TIME_BLOCK_DELETED',
      userId: ctx.authUser.id,
      ip: request.ip,
      details: { schoolId: ctx.schoolId, blockId: id },
    });

    return reply.send({ ok: true, blocks });
  });

  app.post(
    '/api/schedule-time-blocks/copy-prev-week',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const parsed = copyPrevWeekSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültiger Zeitraum für Vorwochen-Kopie.',
        });
      }

      const d = parsed.data;
      if (d.targetRangeEnd < d.targetRangeStart) {
        return reply.code(400).send({
          error: 'Enddatum muss am oder nach dem Startdatum liegen.',
        });
      }

      const targetInstructorId =
        ctx.authUser.role === 'instructor'
          ? ctx.authUser.id
          : d.instructorId !== undefined
            ? d.instructorId
            : null;

      if (
        ctx.authUser.role === 'instructor' &&
        d.instructorId !== undefined &&
        d.instructorId !== ctx.authUser.id
      ) {
        return reply.code(403).send({
          error: 'Fahrlehrer können nur eigene Blöcke aus der Vorwoche übernehmen.',
        });
      }

      const includeSchoolWide =
        ctx.authUser.role === 'instructor' ? false : d.includeSchoolWide;

      const sourceRangeStart = addDays(d.targetRangeStart, -7);
      const sourceRangeEnd = addDays(d.targetRangeEnd, -7);

      const [prevBlocks, existingTargetBlocks] = await Promise.all([
        loadSchoolScheduleTimeBlocks(ctx.schoolId, {
          fromDate: sourceRangeStart,
          toDate: sourceRangeEnd,
          instructorId: targetInstructorId,
          includeSchoolWide,
        }),
        loadSchoolScheduleTimeBlocks(ctx.schoolId, {
          fromDate: d.targetRangeStart,
          toDate: d.targetRangeEnd,
        }),
      ]);

      const { draftBlocks, skippedDuplicates } = buildPrevWeekCopyDrafts(
        prevBlocks,
        d.targetRangeStart,
        d.targetRangeEnd,
        existingTargetBlocks,
      );

      const selectedSourceSet =
        d.sourceBlockIds && d.sourceBlockIds.length > 0 ? new Set(d.sourceBlockIds) : null;
      const nonDuplicateDrafts = draftBlocks.filter(
        (b) =>
          !b.duplicateInTargetRange &&
          (!selectedSourceSet || selectedSourceSet.has(b.sourceBlockId)),
      );

      const conflictLists = await Promise.all(
        nonDuplicateDrafts.map((draft) =>
          findRidesConflictingWithScheduleTimeBlock({
            schoolId: ctx.schoolId,
            instructorId: draft.instructorId,
            blockDate: draft.targetDate,
            startTime: draft.startTime,
            endTime: draft.endTime,
            bufferBeforeMin: draft.bufferBeforeMin,
            bufferAfterMin: draft.bufferAfterMin,
          }),
        ),
      );
      const seenConflictRideIds = new Set<string>();
      const conflictingRides: ScheduleTimeBlockConflictRideDto[] = [];
      for (const list of conflictLists) {
        for (const item of list) {
          if (seenConflictRideIds.has(item.rideId)) continue;
          seenConflictRideIds.add(item.rideId);
          conflictingRides.push(item);
        }
      }

      if (d.mode === 'preview') {
        return reply.send({
          sourceRangeStart,
          sourceRangeEnd,
          targetRangeStart: d.targetRangeStart,
          targetRangeEnd: d.targetRangeEnd,
          draftBlocks,
          createdBlocks: [],
          skippedDuplicates,
          conflictingRides,
        });
      }

      const createdIds: string[] = [];
      await withTransaction(async (client) => {
        for (const draft of nonDuplicateDrafts) {
          const ins = await client.query<{ id: string }>(
            `INSERT INTO schedule_time_blocks (
               school_id, instructor_id, branch_id, block_category, title,
               block_date, start_time, end_time, buffer_before_min, buffer_after_min, created_by_user_id
             )
             VALUES ($1,$2,$3,$4,$5,$6::date,$7::time,$8::time,$9,$10,$11)
             RETURNING id`,
            [
              ctx.schoolId,
              draft.instructorId,
              draft.branchId,
              draft.blockCategory,
              draft.title,
              draft.targetDate,
              draft.startTime,
              draft.endTime,
              draft.bufferBeforeMin,
              draft.bufferAfterMin,
              ctx.authUser.id,
            ],
          );
          createdIds.push(ins.rows[0].id);
        }
      });

      const blocks = await loadSchoolScheduleTimeBlocks(ctx.schoolId);
      const createdIdSet = new Set(createdIds);
      const createdBlocks = blocks.filter((b) => createdIdSet.has(b.id));

      await recordSecurityAuditEvent({
        eventType: 'SCHEDULE_TIME_BLOCKS_COPIED_PREV_WEEK',
        userId: ctx.authUser.id,
        ip: request.ip,
        details: {
          schoolId: ctx.schoolId,
          sourceRangeStart,
          targetRangeStart: d.targetRangeStart,
          createdCount: createdBlocks.length,
          skippedDuplicates,
        },
      });

      return reply.send({
        sourceRangeStart,
        sourceRangeEnd,
        targetRangeStart: d.targetRangeStart,
        targetRangeEnd: d.targetRangeEnd,
        draftBlocks,
        createdBlocks,
        blocks,
        skippedDuplicates,
        conflictingRides,
      });
    },
  );
}
