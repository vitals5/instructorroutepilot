import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  addDays,
  getIsoWeekNumber,
  isValidIsoDate,
  normalizePgTime,
  todayBerlinIso,
} from '../services/dateUtils.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  findRidesConflictingWithAvailabilityChange,
  getMondayIsoOfWeek,
  loadSchoolVehicleAvailabilityRules,
} from '../services/vehicleAvailability.js';
import type {
  VehicleAvailabilityMode,
  VehicleAvailabilityRuleDto,
  VehicleAvailabilityRuleKind,
} from '../types.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const modeEnum = z.enum(['unrestricted', 'scheduled_windows']);
const ruleKindEnum = z.enum(['recurring_pattern', 'date_override_allow', 'date_override_deny']);

const ruleFieldsSchema = z.object({
  vehicleId: z.string().uuid(),
  instructorId: z.string().uuid().nullable().optional(),
  ruleKind: ruleKindEnum,
  recurrenceIntervalWeeks: z.coerce.number().int().min(1).max(8).optional().default(1),
  anchorDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Ankerdatum (JJJJ-MM-TT).').nullable().optional(),
  weekdays: z
    .array(z.coerce.number().int().min(1).max(7))
    .max(7)
    .optional()
    .default([1, 2, 3, 4, 5]),
  specificDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Ausnahmedatum (JJJJ-MM-TT).').nullable().optional(),
  startTime: z.string().regex(HHMM_RE, 'Ungültige Startzeit (HH:MM).').default('07:00'),
  endTime: z.string().regex(HHMM_RE, 'Ungültige Endzeit (HH:MM).').default('20:00'),
  handoverBranchId: z.string().uuid().nullable().optional(),
  handoverSpecialLocationId: z.string().uuid().nullable().optional(),
  handoverLocationLabel: z.string().trim().max(220).nullable().optional(),
  notes: z.string().trim().max(600).nullable().optional(),
  swapWithInstructorId: z.string().uuid().nullable().optional(),
});

const updateRuleSchema = ruleFieldsSchema
  .omit({ vehicleId: true, swapWithInstructorId: true })
  .partial();

const alternatingWizardSchema = z.object({
  vehicleId: z.string().uuid(),
  instructorAId: z.string().uuid(),
  instructorBId: z.string().uuid(),
  anchorDate: z.string().regex(ISO_DATE_RE, 'Ungültiges Startdatum (JJJJ-MM-TT).'),
  weekdays: z.array(z.coerce.number().int().min(1).max(7)).min(1).max(7).default([1, 2, 3, 4, 5]),
  startTime: z.string().regex(HHMM_RE, 'Ungültige Startzeit (HH:MM).').default('07:00'),
  endTime: z.string().regex(HHMM_RE, 'Ungültige Endzeit (HH:MM).').default('20:00'),
  intervalWeeks: z.coerce.number().int().min(2).max(8).optional().default(2),
  handoverBranchId: z.string().uuid().nullable().optional(),
  handoverSpecialLocationId: z.string().uuid().nullable().optional(),
  handoverLocationLabel: z.string().trim().max(220).nullable().optional(),
  notes: z.string().trim().max(600).nullable().optional(),
  replaceExistingRecurring: z.boolean().optional().default(true),
});

const checkConflictsSchema = z.object({
  vehicleId: z.string().uuid(),
  mode: modeEnum.optional(),
  candidateRule: ruleFieldsSchema.omit({ vehicleId: true }).optional(),
  replaceRuleId: z.string().uuid().optional(),
  deleteRuleId: z.string().uuid().optional(),
  wizard: alternatingWizardSchema.omit({ vehicleId: true }).optional(),
});

function validateRuleTemporalConsistency(params: {
  ruleKind: VehicleAvailabilityRuleKind;
  specificDate?: string | null;
  anchorDate?: string | null;
  weekdays?: number[];
  startTime: string;
  endTime: string;
}): string | null {
  if (params.endTime <= params.startTime) {
    return 'Die Endzeit muss nach der Startzeit liegen.';
  }
  if (params.ruleKind === 'recurring_pattern') {
    if (!params.weekdays || params.weekdays.length === 0) {
      return 'Bitte mindestens einen Wochentag für das wiederkehrende Muster wählen.';
    }
    if (params.anchorDate && !isValidIsoDate(params.anchorDate)) {
      return 'Ungültiges Ankerdatum für das Rhythmus-Muster.';
    }
  } else {
    if (!params.specificDate || !isValidIsoDate(params.specificDate)) {
      return 'Für eine Tagesausnahme ist ein gültiges Datum (JJJJ-MM-TT) erforderlich.';
    }
  }
  return null;
}

function isActorAllowedOnVehicle(params: {
  role: string;
  actorUserId: string;
  vehicleOwnerId: string | null;
  defaultInstructorId: string | null;
  touchedInstructorIds?: Array<string | null | undefined>;
}): boolean {
  if (params.role === 'school_admin' || params.role === 'dispatcher') return true;
  if (
    params.vehicleOwnerId === params.actorUserId ||
    params.defaultInstructorId === params.actorUserId
  ) {
    return true;
  }
  if (params.touchedInstructorIds?.some((id) => id === params.actorUserId)) {
    return true;
  }
  return false;
}

function buildWizardCandidateRules(params: {
  schoolId: string;
  vehicleId: string;
  actorUserId: string;
  anchorMondayA: string;
  anchorMondayB: string;
  weekdays: number[];
  startTime: string;
  endTime: string;
  intervalWeeks: number;
  instructorAId: string;
  instructorBId: string;
  instructorAName?: string | null;
  instructorBName?: string | null;
  handoverBranchId?: string | null;
  handoverSpecialLocationId?: string | null;
  handoverLocationLabel?: string | null;
  notes?: string | null;
}): VehicleAvailabilityRuleDto[] {
  const nowIso = new Date().toISOString();
  const base = {
    schoolId: params.schoolId,
    vehicleId: params.vehicleId,
    ruleKind: 'recurring_pattern' as const,
    recurrenceIntervalWeeks: params.intervalWeeks,
    weekdays: [...new Set(params.weekdays)].sort((a, b) => a - b),
    specificDate: null,
    startTime: params.startTime,
    endTime: params.endTime,
    handoverBranchId: params.handoverBranchId ?? null,
    handoverSpecialLocationId: params.handoverSpecialLocationId ?? null,
    handoverLocationLabel: params.handoverLocationLabel ?? null,
    notes: params.notes ?? null,
    createdByUserId: params.actorUserId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return [
    {
      ...base,
      id: 'preview-wizard-a',
      instructorId: params.instructorAId,
      instructorName: params.instructorAName ?? null,
      anchorDate: params.anchorMondayA,
    },
    {
      ...base,
      id: 'preview-wizard-b',
      instructorId: params.instructorBId,
      instructorName: params.instructorBName ?? null,
      anchorDate: params.anchorMondayB,
    },
  ];
}

export async function registerVehicleAvailabilityRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get('/api/vehicle-availability', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const querySchema = z.object({
      vehicleId: z.union([z.string().uuid(), z.literal('')]).optional(),
      instructorId: z.union([z.string().uuid(), z.literal('')]).optional(),
    });
    const parsed = querySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Filterparameter für Fahrzeug-Verfügbarkeit.' });
    }

    const rules = await loadSchoolVehicleAvailabilityRules(ctx.schoolId, {
      vehicleId: parsed.data.vehicleId?.trim() || undefined,
      instructorId: parsed.data.instructorId?.trim() || undefined,
    });

    return reply.send({ rules });
  });

  app.patch(
    '/api/vehicles/:id/availability-mode',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Fahrzeug-ID.' });
      }

      const parsed = z
        .object({ availabilityMode: modeEnum })
        .safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültiger Verfügbarkeitsmodus.' });
      }

      const pool = getPool();
      const vehRes = await pool.query<{
        id: string;
        code: string;
        instructor_id: string | null;
        default_instructor_id: string | null;
      }>(
        `SELECT id, code, instructor_id, default_instructor_id
           FROM vehicles
          WHERE id = $1
            AND (school_id = $2 OR instructor_id = $2)
          LIMIT 1`,
        [id, ctx.schoolId],
      );
      const veh = vehRes.rows[0];
      if (!veh) {
        return reply.code(404).send({ error: 'Fahrzeug nicht gefunden.' });
      }

      const allRules = await loadSchoolVehicleAvailabilityRules(ctx.schoolId);
      const vehicleRules = allRules.filter((r) => r.vehicleId === id);
      if (
        !isActorAllowedOnVehicle({
          role: ctx.authUser.role,
          actorUserId: ctx.authUser.id,
          vehicleOwnerId: veh.instructor_id,
          defaultInstructorId: veh.default_instructor_id,
          touchedInstructorIds: vehicleRules.map((r) => r.instructorId),
        })
      ) {
        return reply.code(403).send({
          error: 'Keine Berechtigung zum Ändern des Verfügbarkeitsmodus dieses Fahrzeugs.',
        });
      }

      await pool.query(
        'UPDATE vehicles SET availability_mode = $1 WHERE id = $2',
        [parsed.data.availabilityMode, id],
      );

      const conflictingRides = await findRidesConflictingWithAvailabilityChange({
        schoolId: ctx.schoolId,
        vehicleId: id,
        availabilityMode: parsed.data.availabilityMode,
        rules: vehicleRules,
      });

      await recordSecurityAuditEvent({
        userId: ctx.authUser.id,
        eventType: 'VEHICLE_AVAILABILITY_MODE_UPDATED',
        ip: request.ip,
        details: {
          vehicleId: id,
          vehicleCode: veh.code,
          availabilityMode: parsed.data.availabilityMode,
        },
      });

      return reply.send({
        ok: true,
        vehicleId: id,
        availabilityMode: parsed.data.availabilityMode,
        rules: allRules,
        conflictingRides,
      });
    },
  );

  app.post(
    '/api/vehicle-availability/check-conflicts',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const parsed = checkConflictsSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Parameter für Konfliktprüfung.',
        });
      }
      const d = parsed.data;
      const pool = getPool();

      const vehRes = await pool.query<{
        id: string;
        availability_mode: VehicleAvailabilityMode;
      }>(
        `SELECT id, availability_mode
           FROM vehicles
          WHERE id = $1
            AND (school_id = $2 OR instructor_id = $2)
          LIMIT 1`,
        [d.vehicleId, ctx.schoolId],
      );
      const veh = vehRes.rows[0];
      if (!veh) {
        return reply.code(404).send({ error: 'Fahrzeug nicht gefunden.' });
      }

      let rules = await loadSchoolVehicleAvailabilityRules(ctx.schoolId, { vehicleId: d.vehicleId });
      let effectiveMode: VehicleAvailabilityMode = d.mode ?? veh.availability_mode ?? 'unrestricted';

      if (d.deleteRuleId) {
        rules = rules.filter((r) => r.id !== d.deleteRuleId);
      }

      if (d.replaceRuleId) {
        rules = rules.filter((r) => r.id !== d.replaceRuleId);
      }

      if (d.wizard) {
        const anchorMondayA = getMondayIsoOfWeek(d.wizard.anchorDate);
        const anchorMondayB = addDays(anchorMondayA, 7);
        const wizardRules = buildWizardCandidateRules({
          schoolId: ctx.schoolId,
          vehicleId: d.vehicleId,
          actorUserId: ctx.authUser.id,
          anchorMondayA,
          anchorMondayB,
          weekdays: d.wizard.weekdays,
          startTime: d.wizard.startTime,
          endTime: d.wizard.endTime,
          intervalWeeks: d.wizard.intervalWeeks,
          instructorAId: d.wizard.instructorAId,
          instructorBId: d.wizard.instructorBId,
          handoverBranchId: d.wizard.handoverBranchId ?? null,
          handoverSpecialLocationId: d.wizard.handoverSpecialLocationId ?? null,
          handoverLocationLabel: d.wizard.handoverLocationLabel ?? null,
          notes: d.wizard.notes ?? null,
        });
        if (d.wizard.replaceExistingRecurring) {
          rules = rules.filter((r) => r.ruleKind !== 'recurring_pattern');
        }
        rules = [...rules, ...wizardRules];
        effectiveMode = 'scheduled_windows';
      } else if (d.candidateRule) {
        const err = validateRuleTemporalConsistency(d.candidateRule);
        if (err) {
          return reply.code(400).send({ error: err });
        }
        const nowIso = new Date().toISOString();
        const candidateDto: VehicleAvailabilityRuleDto = {
          id: 'preview-candidate',
          schoolId: ctx.schoolId,
          vehicleId: d.vehicleId,
          instructorId: d.candidateRule.instructorId ?? null,
          ruleKind: d.candidateRule.ruleKind,
          recurrenceIntervalWeeks: d.candidateRule.recurrenceIntervalWeeks ?? 1,
          anchorDate:
            d.candidateRule.ruleKind === 'recurring_pattern' && d.candidateRule.anchorDate
              ? getMondayIsoOfWeek(d.candidateRule.anchorDate)
              : null,
          weekdays:
            d.candidateRule.ruleKind === 'recurring_pattern'
              ? d.candidateRule.weekdays ?? [1, 2, 3, 4, 5]
              : [],
          specificDate:
            d.candidateRule.ruleKind === 'recurring_pattern'
              ? null
              : d.candidateRule.specificDate ?? null,
          startTime: d.candidateRule.startTime,
          endTime: d.candidateRule.endTime,
          handoverBranchId: d.candidateRule.handoverBranchId ?? null,
          handoverSpecialLocationId: d.candidateRule.handoverSpecialLocationId ?? null,
          handoverLocationLabel: d.candidateRule.handoverLocationLabel ?? null,
          notes: d.candidateRule.notes ?? null,
          createdByUserId: ctx.authUser.id,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        rules = [...rules, candidateDto];

        if (
          d.candidateRule.swapWithInstructorId &&
          d.candidateRule.ruleKind !== 'recurring_pattern' &&
          d.candidateRule.specificDate
        ) {
          const reverseKind: VehicleAvailabilityRuleKind =
            d.candidateRule.ruleKind === 'date_override_deny'
              ? 'date_override_allow'
              : 'date_override_deny';
          rules.push({
            ...candidateDto,
            id: 'preview-candidate-swap',
            instructorId: d.candidateRule.swapWithInstructorId,
            ruleKind: reverseKind,
          });
        }
      }

      const conflictingRides = await findRidesConflictingWithAvailabilityChange({
        schoolId: ctx.schoolId,
        vehicleId: d.vehicleId,
        availabilityMode: effectiveMode,
        rules,
      });

      return reply.send({ conflictingRides });
    },
  );

  app.post('/api/vehicle-availability', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const parsed = ruleFieldsSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Angaben für das Verfügbarkeitsfenster.',
      });
    }
    const d = parsed.data;
    const temporalErr = validateRuleTemporalConsistency(d);
    if (temporalErr) {
      return reply.code(400).send({ error: temporalErr });
    }

    try {
      const txRes = await withTransaction(async (client) => {
        const vehRes = await client.query<{
          id: string;
          code: string;
          instructor_id: string | null;
          default_instructor_id: string | null;
          availability_mode: VehicleAvailabilityMode;
        }>(
          `SELECT id, code, instructor_id, default_instructor_id, availability_mode
             FROM vehicles
            WHERE id = $1
              AND (school_id = $2 OR instructor_id = $2)
            LIMIT 1`,
          [d.vehicleId, ctx.schoolId],
        );
        const veh = vehRes.rows[0];
        if (!veh) {
          return { notFound: 'Fahrzeug nicht gefunden.' as const };
        }

        const resolvedInstructorId =
          d.instructorId === undefined ? null : d.instructorId;

        if (
          !isActorAllowedOnVehicle({
            role: ctx.authUser.role,
            actorUserId: ctx.authUser.id,
            vehicleOwnerId: veh.instructor_id,
            defaultInstructorId: veh.default_instructor_id,
            touchedInstructorIds: [resolvedInstructorId, d.swapWithInstructorId],
          })
        ) {
          return {
            forbidden:
              'Fahrlehrer können Verfügbarkeitsregeln nur für eigene oder geteilte eigene Fahrzeuge bearbeiten.' as const,
          };
        }

        for (const uid of [resolvedInstructorId, d.swapWithInstructorId].filter(Boolean) as string[]) {
          const uRes = await client.query<{ id: string }>(
            `SELECT id FROM users
              WHERE id = $1
                AND school_id = $2
                AND role IN ('school_admin', 'instructor')
              LIMIT 1`,
            [uid, ctx.schoolId],
          );
          if (uRes.rowCount === 0) {
            return { notFound: 'Ausgewählter Fahrlehrer gehört nicht zu dieser Fahrschule.' as const };
          }
        }

        if (d.handoverBranchId) {
          const brRes = await client.query<{ id: string }>(
            'SELECT id FROM branches WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1',
            [d.handoverBranchId, ctx.schoolId],
          );
          if (brRes.rowCount === 0) {
            return { badRequest: 'Ausgewählte Übergabe-Filiale nicht gefunden.' as const };
          }
        }

        if (d.handoverSpecialLocationId) {
          const slRes = await client.query<{ id: string }>(
            'SELECT id FROM special_locations WHERE id = $1 AND school_id = $2 LIMIT 1',
            [d.handoverSpecialLocationId, ctx.schoolId],
          );
          if (slRes.rowCount === 0) {
            return { badRequest: 'Ausgewählter Übergabe-Sonderort nicht gefunden.' as const };
          }
        }

        const anchorNormalized =
          d.ruleKind === 'recurring_pattern'
            ? getMondayIsoOfWeek(d.anchorDate || todayBerlinIso())
            : null;
        const weekdaysNormalized =
          d.ruleKind === 'recurring_pattern'
            ? [...new Set(d.weekdays)].sort((a, b) => a - b)
            : [];
        const specificDateNormalized =
          d.ruleKind === 'recurring_pattern' ? null : d.specificDate ?? null;

        const insertRes = await client.query<{ id: string }>(
          `INSERT INTO vehicle_availability_rules (
             school_id, vehicle_id, instructor_id, rule_kind,
             recurrence_interval_weeks, anchor_date, weekdays, specific_date,
             start_time, end_time,
             handover_branch_id, handover_special_location_id, handover_location_label,
             notes, created_by_user_id
           )
           VALUES ($1, $2, $3, $4, $5, $6::date, $7::int[], $8::date, $9::time, $10::time, $11, $12, $13, $14, $15)
           RETURNING id`,
          [
            ctx.schoolId,
            d.vehicleId,
            resolvedInstructorId,
            d.ruleKind,
            d.ruleKind === 'recurring_pattern' ? d.recurrenceIntervalWeeks : 1,
            anchorNormalized,
            weekdaysNormalized,
            specificDateNormalized,
            d.startTime,
            d.endTime,
            d.handoverBranchId ?? null,
            d.handoverSpecialLocationId ?? null,
            d.handoverLocationLabel?.trim() || null,
            d.notes?.trim() || null,
            ctx.authUser.id,
          ],
        );

        let swapRuleId: string | null = null;
        if (
          d.swapWithInstructorId &&
          d.swapWithInstructorId !== resolvedInstructorId &&
          d.ruleKind !== 'recurring_pattern' &&
          specificDateNormalized
        ) {
          const counterpartKind: VehicleAvailabilityRuleKind =
            d.ruleKind === 'date_override_deny'
              ? 'date_override_allow'
              : 'date_override_deny';
          const swapRes = await client.query<{ id: string }>(
            `INSERT INTO vehicle_availability_rules (
               school_id, vehicle_id, instructor_id, rule_kind,
               recurrence_interval_weeks, anchor_date, weekdays, specific_date,
               start_time, end_time,
               handover_branch_id, handover_special_location_id, handover_location_label,
               notes, created_by_user_id
             )
             VALUES ($1, $2, $3, $4, 1, NULL, '{}'::int[], $5::date, $6::time, $7::time, $8, $9, $10, $11, $12)
             RETURNING id`,
            [
              ctx.schoolId,
              d.vehicleId,
              d.swapWithInstructorId,
              counterpartKind,
              specificDateNormalized,
              d.startTime,
              d.endTime,
              d.handoverBranchId ?? null,
              d.handoverSpecialLocationId ?? null,
              d.handoverLocationLabel?.trim() || null,
              d.notes?.trim() || 'Tausch mit Kollege',
              ctx.authUser.id,
            ],
          );
          swapRuleId = swapRes.rows[0].id;
        }

        // Automatically switch vehicle to scheduled_windows if it's still unrestricted
        let effectiveMode: VehicleAvailabilityMode = veh.availability_mode ?? 'unrestricted';
        if (effectiveMode !== 'scheduled_windows') {
          await client.query(
            `UPDATE vehicles SET availability_mode = 'scheduled_windows' WHERE id = $1`,
            [d.vehicleId],
          );
          effectiveMode = 'scheduled_windows';
        }

        const allRules = await loadSchoolVehicleAvailabilityRules(ctx.schoolId, {
          db: client,
        });
        const vehicleRules = allRules.filter((r) => r.vehicleId === d.vehicleId);
        const conflictingRides = await findRidesConflictingWithAvailabilityChange({
          schoolId: ctx.schoolId,
          vehicleId: d.vehicleId,
          availabilityMode: effectiveMode,
          rules: vehicleRules,
          db: client,
        });

        return {
          ok: true as const,
          createdId: insertRes.rows[0].id,
          swapRuleId,
          effectiveMode,
          vehicleCode: veh.code,
          rules: allRules,
          conflictingRides,
        };
      });

      if ('notFound' in txRes) return reply.code(404).send({ error: txRes.notFound });
      if ('forbidden' in txRes) return reply.code(403).send({ error: txRes.forbidden });
      if ('badRequest' in txRes) return reply.code(400).send({ error: txRes.badRequest });

      const rule = txRes.rules.find((r) => r.id === txRes.createdId) ?? null;

      await recordSecurityAuditEvent({
        userId: ctx.authUser.id,
        eventType: 'VEHICLE_AVAILABILITY_RULE_CREATED',
        ip: request.ip,
        details: {
          vehicleId: d.vehicleId,
          vehicleCode: txRes.vehicleCode,
          ruleId: txRes.createdId,
          swapRuleId: txRes.swapRuleId,
          ruleKind: d.ruleKind,
        },
      });

      return reply.code(201).send({
        ok: true,
        rule,
        availabilityMode: txRes.effectiveMode,
        rules: txRes.rules,
        conflictingRides: txRes.conflictingRides,
      });
    } catch (err) {
      request.log.error(err, 'Failed to create vehicle availability rule');
      return reply.code(500).send({ error: 'Verfügbarkeitsregel konnte nicht gespeichert werden.' });
    }
  });

  app.post(
    '/api/vehicle-availability/alternating-wizard',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const parsed = alternatingWizardSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Parameter für den 2-Wochen-Assistenten.',
        });
      }
      const d = parsed.data;
      if (d.instructorAId === d.instructorBId) {
        return reply.code(400).send({
          error: 'Für den Wechselrhythmus bitte zwei verschiedene Fahrlehrer auswählen.',
        });
      }
      if (!isValidIsoDate(d.anchorDate)) {
        return reply.code(400).send({ error: 'Ungültiges Startdatum.' });
      }
      if (d.endTime <= d.startTime) {
        return reply.code(400).send({ error: 'Endzeit muss nach Startzeit liegen.' });
      }

      const anchorMondayA = getMondayIsoOfWeek(d.anchorDate);
      const anchorMondayB = addDays(anchorMondayA, 7);
      const weekdaysSorted = [...new Set(d.weekdays)].sort((a, b) => a - b);

      try {
        const txRes = await withTransaction(async (client) => {
          const vehRes = await client.query<{
            id: string;
            code: string;
            instructor_id: string | null;
            default_instructor_id: string | null;
          }>(
            `SELECT id, code, instructor_id, default_instructor_id
               FROM vehicles
              WHERE id = $1
                AND (school_id = $2 OR instructor_id = $2)
              LIMIT 1`,
            [d.vehicleId, ctx.schoolId],
          );
          const veh = vehRes.rows[0];
          if (!veh) return { notFound: 'Fahrzeug nicht gefunden.' as const };

          if (
            !isActorAllowedOnVehicle({
              role: ctx.authUser.role,
              actorUserId: ctx.authUser.id,
              vehicleOwnerId: veh.instructor_id,
              defaultInstructorId: veh.default_instructor_id,
              touchedInstructorIds: [d.instructorAId, d.instructorBId],
            })
          ) {
            return {
              forbidden:
                'Keine Berechtigung zum Einrichten des Wechselrhythmus für dieses Fahrzeug.' as const,
            };
          }

          for (const uid of [d.instructorAId, d.instructorBId]) {
            const uRes = await client.query<{ id: string }>(
              `SELECT id FROM users
                WHERE id = $1 AND school_id = $2 AND role IN ('school_admin', 'instructor')
                LIMIT 1`,
              [uid, ctx.schoolId],
            );
            if (uRes.rowCount === 0) {
              return { notFound: 'Gewählter Fahrlehrer gehört nicht zu dieser Fahrschule.' as const };
            }
          }

          if (d.handoverBranchId) {
            const brRes = await client.query<{ id: string }>(
              'SELECT id FROM branches WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1',
              [d.handoverBranchId, ctx.schoolId],
            );
            if (brRes.rowCount === 0) {
              return { badRequest: 'Ausgewählte Übergabe-Filiale nicht gefunden.' as const };
            }
          }

          if (d.handoverSpecialLocationId) {
            const slRes = await client.query<{ id: string }>(
              'SELECT id FROM special_locations WHERE id = $1 AND school_id = $2 LIMIT 1',
              [d.handoverSpecialLocationId, ctx.schoolId],
            );
            if (slRes.rowCount === 0) {
              return { badRequest: 'Ausgewählter Übergabe-Sonderort nicht gefunden.' as const };
            }
          }

          if (d.replaceExistingRecurring) {
            await client.query(
              `DELETE FROM vehicle_availability_rules
                WHERE school_id = $1
                  AND vehicle_id = $2
                  AND rule_kind = 'recurring_pattern'`,
              [ctx.schoolId, d.vehicleId],
            );
          }

          for (const pair of [
            { instructorId: d.instructorAId, anchorDate: anchorMondayA },
            { instructorId: d.instructorBId, anchorDate: anchorMondayB },
          ]) {
            await client.query(
              `INSERT INTO vehicle_availability_rules (
                 school_id, vehicle_id, instructor_id, rule_kind,
                 recurrence_interval_weeks, anchor_date, weekdays, specific_date,
                 start_time, end_time,
                 handover_branch_id, handover_special_location_id, handover_location_label,
                 notes, created_by_user_id
               )
               VALUES ($1, $2, $3, 'recurring_pattern', $4, $5::date, $6::int[], NULL, $7::time, $8::time, $9, $10, $11, $12, $13)`,
              [
                ctx.schoolId,
                d.vehicleId,
                pair.instructorId,
                d.intervalWeeks,
                pair.anchorDate,
                weekdaysSorted,
                d.startTime,
                d.endTime,
                d.handoverBranchId ?? null,
                d.handoverSpecialLocationId ?? null,
                d.handoverLocationLabel?.trim() || null,
                d.notes?.trim() || `${d.intervalWeeks}-Wochen-Wechsel`,
                ctx.authUser.id,
              ],
            );
          }

          await client.query(
            `UPDATE vehicles SET availability_mode = 'scheduled_windows' WHERE id = $1`,
            [d.vehicleId],
          );

          const allRules = await loadSchoolVehicleAvailabilityRules(ctx.schoolId, {
            db: client,
          });
          const vehicleRules = allRules.filter((r) => r.vehicleId === d.vehicleId);
          const conflictingRides = await findRidesConflictingWithAvailabilityChange({
            schoolId: ctx.schoolId,
            vehicleId: d.vehicleId,
            availabilityMode: 'scheduled_windows',
            rules: vehicleRules,
            db: client,
          });

          return {
            ok: true as const,
            vehicleCode: veh.code,
            rules: allRules,
            conflictingRides,
          };
        });

        if ('notFound' in txRes) return reply.code(404).send({ error: txRes.notFound });
        if ('forbidden' in txRes) return reply.code(403).send({ error: txRes.forbidden });
        if ('badRequest' in txRes) return reply.code(400).send({ error: txRes.badRequest });

        await recordSecurityAuditEvent({
          userId: ctx.authUser.id,
          eventType: 'VEHICLE_AVAILABILITY_WIZARD_APPLIED',
          ip: request.ip,
          details: {
            vehicleId: d.vehicleId,
            vehicleCode: txRes.vehicleCode,
            instructorAId: d.instructorAId,
            instructorBId: d.instructorBId,
            intervalWeeks: d.intervalWeeks,
            anchorMondayA,
            anchorMondayB,
          },
        });

        const previewWeeksA = [0, 1, 2].map((i) =>
          getIsoWeekNumber(addDays(anchorMondayA, i * d.intervalWeeks * 7)),
        );
        const previewWeeksB = [0, 1, 2].map((i) =>
          getIsoWeekNumber(addDays(anchorMondayB, i * d.intervalWeeks * 7)),
        );

        return reply.code(201).send({
          ok: true,
          availabilityMode: 'scheduled_windows' as const,
          rules: txRes.rules,
          conflictingRides: txRes.conflictingRides,
          previewWeeksA,
          previewWeeksB,
        });
      } catch (err) {
        request.log.error(err, 'Failed to apply alternating vehicle availability wizard');
        return reply.code(500).send({ error: 'Wechselrhythmus konnte nicht gespeichert werden.' });
      }
    },
  );

  app.put('/api/vehicle-availability/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Regel-ID.' });
    }

    const parsed = updateRuleSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Aktualisierungsdaten.',
      });
    }
    const d = parsed.data;
    const pool = getPool();

    const curRes = await pool.query<{
      id: string;
      school_id: string;
      vehicle_id: string;
      instructor_id: string | null;
      rule_kind: VehicleAvailabilityRuleKind;
      recurrence_interval_weeks: number;
      anchor_date: string | null;
      weekdays: number[];
      specific_date: string | null;
      start_time: string;
      end_time: string;
      handover_branch_id: string | null;
      handover_special_location_id: string | null;
      handover_location_label: string | null;
      notes: string | null;
      veh_instructor_id: string | null;
      veh_default_instructor_id: string | null;
      availability_mode: VehicleAvailabilityMode;
    }>(
      `SELECT r.*,
              to_char(r.anchor_date, 'YYYY-MM-DD') AS anchor_date,
              to_char(r.specific_date, 'YYYY-MM-DD') AS specific_date,
              v.instructor_id AS veh_instructor_id,
              v.default_instructor_id AS veh_default_instructor_id,
              v.availability_mode
         FROM vehicle_availability_rules r
         JOIN vehicles v ON v.id = r.vehicle_id
        WHERE r.id = $1 AND r.school_id = $2
        LIMIT 1`,
      [id, ctx.schoolId],
    );
    const cur = curRes.rows[0];
    if (!cur) {
      return reply.code(404).send({ error: 'Verfügbarkeitsregel nicht gefunden.' });
    }

    const nextInstructorId = d.instructorId !== undefined ? d.instructorId : cur.instructor_id;
    if (
      !isActorAllowedOnVehicle({
        role: ctx.authUser.role,
        actorUserId: ctx.authUser.id,
        vehicleOwnerId: cur.veh_instructor_id,
        defaultInstructorId: cur.veh_default_instructor_id,
        touchedInstructorIds: [cur.instructor_id, nextInstructorId],
      })
    ) {
      return reply.code(403).send({
        error: 'Keine Berechtigung zum Bearbeiten dieser Verfügbarkeitsregel.',
      });
    }

    if (nextInstructorId) {
      const instRes = await pool.query<{ id: string }>(
        `SELECT id FROM users
          WHERE id = $1
            AND school_id = $2
            AND role IN ('school_admin', 'instructor')
          LIMIT 1`,
        [nextInstructorId, ctx.schoolId],
      );
      if (instRes.rowCount === 0) {
        return reply.code(404).send({
          error: 'Ausgewählter Fahrlehrer gehört nicht zu dieser Fahrschule.',
        });
      }
    }

    if (d.handoverBranchId) {
      const brRes = await pool.query<{ id: string }>(
        'SELECT id FROM branches WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) LIMIT 1',
        [d.handoverBranchId, ctx.schoolId],
      );
      if (brRes.rowCount === 0) {
        return reply.code(400).send({
          error: 'Ausgewählte Übergabe-Filiale nicht gefunden.',
        });
      }
    }

    if (d.handoverSpecialLocationId) {
      const slRes = await pool.query<{ id: string }>(
        'SELECT id FROM special_locations WHERE id = $1 AND school_id = $2 LIMIT 1',
        [d.handoverSpecialLocationId, ctx.schoolId],
      );
      if (slRes.rowCount === 0) {
        return reply.code(400).send({
          error: 'Ausgewählter Übergabe-Sonderort nicht gefunden.',
        });
      }
    }

    const nextKind = d.ruleKind ?? cur.rule_kind;
    const nextStart = d.startTime ?? normalizePgTime(String(cur.start_time));
    const nextEnd = d.endTime ?? normalizePgTime(String(cur.end_time));
    const nextWeekdays =
      nextKind === 'recurring_pattern'
        ? [...new Set(d.weekdays ?? cur.weekdays ?? [1, 2, 3, 4, 5])].sort((a, b) => a - b)
        : [];
    const nextAnchor =
      nextKind === 'recurring_pattern'
        ? d.anchorDate !== undefined
          ? d.anchorDate
            ? getMondayIsoOfWeek(d.anchorDate)
            : null
          : cur.anchor_date
        : null;
    const nextSpecificDate =
      nextKind === 'recurring_pattern'
        ? null
        : d.specificDate !== undefined
          ? d.specificDate
          : cur.specific_date;

    const err = validateRuleTemporalConsistency({
      ruleKind: nextKind,
      specificDate: nextSpecificDate,
      anchorDate: nextAnchor,
      weekdays: nextWeekdays,
      startTime: nextStart,
      endTime: nextEnd,
    });
    if (err) {
      return reply.code(400).send({ error: err });
    }

    await pool.query(
      `UPDATE vehicle_availability_rules
          SET instructor_id = $1,
              rule_kind = $2,
              recurrence_interval_weeks = $3,
              anchor_date = $4::date,
              weekdays = $5::int[],
              specific_date = $6::date,
              start_time = $7::time,
              end_time = $8::time,
              handover_branch_id = $9,
              handover_special_location_id = $10,
              handover_location_label = $11,
              notes = $12,
              updated_at = NOW()
        WHERE id = $13 AND school_id = $14`,
      [
        nextInstructorId,
        nextKind,
        nextKind === 'recurring_pattern' ? (d.recurrenceIntervalWeeks ?? cur.recurrence_interval_weeks) : 1,
        nextAnchor,
        nextWeekdays,
        nextSpecificDate,
        nextStart,
        nextEnd,
        d.handoverBranchId !== undefined ? d.handoverBranchId : cur.handover_branch_id,
        d.handoverSpecialLocationId !== undefined
          ? d.handoverSpecialLocationId
          : cur.handover_special_location_id,
        d.handoverLocationLabel !== undefined
          ? d.handoverLocationLabel?.trim() || null
          : cur.handover_location_label,
        d.notes !== undefined ? d.notes?.trim() || null : cur.notes,
        id,
        ctx.schoolId,
      ],
    );

    const allRules = await loadSchoolVehicleAvailabilityRules(ctx.schoolId);
    const vehicleRules = allRules.filter((r) => r.vehicleId === cur.vehicle_id);
    const conflictingRides = await findRidesConflictingWithAvailabilityChange({
      schoolId: ctx.schoolId,
      vehicleId: cur.vehicle_id,
      availabilityMode: cur.availability_mode ?? 'unrestricted',
      rules: vehicleRules,
    });

    await recordSecurityAuditEvent({
      userId: ctx.authUser.id,
      eventType: 'VEHICLE_AVAILABILITY_RULE_UPDATED',
      ip: request.ip,
      details: { ruleId: id, vehicleId: cur.vehicle_id, ruleKind: nextKind },
    });

    return reply.send({
      ok: true,
      rule: allRules.find((r) => r.id === id) ?? null,
      rules: allRules,
      conflictingRides,
    });
  });

  app.delete('/api/vehicle-availability/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Regel-ID.' });
    }

    const pool = getPool();
    const curRes = await pool.query<{
      id: string;
      vehicle_id: string;
      instructor_id: string | null;
      veh_instructor_id: string | null;
      veh_default_instructor_id: string | null;
      availability_mode: VehicleAvailabilityMode;
    }>(
      `SELECT r.id, r.vehicle_id, r.instructor_id,
              v.instructor_id AS veh_instructor_id,
              v.default_instructor_id AS veh_default_instructor_id,
              v.availability_mode
         FROM vehicle_availability_rules r
         JOIN vehicles v ON v.id = r.vehicle_id
        WHERE r.id = $1 AND r.school_id = $2
        LIMIT 1`,
      [id, ctx.schoolId],
    );
    const cur = curRes.rows[0];
    if (!cur) {
      return reply.code(404).send({ error: 'Verfügbarkeitsregel nicht gefunden.' });
    }

    if (
      !isActorAllowedOnVehicle({
        role: ctx.authUser.role,
        actorUserId: ctx.authUser.id,
        vehicleOwnerId: cur.veh_instructor_id,
        defaultInstructorId: cur.veh_default_instructor_id,
        touchedInstructorIds: [cur.instructor_id],
      })
    ) {
      return reply.code(403).send({
        error: 'Keine Berechtigung zum Löschen dieser Verfügbarkeitsregel.',
      });
    }

    await pool.query('DELETE FROM vehicle_availability_rules WHERE id = $1 AND school_id = $2', [
      id,
      ctx.schoolId,
    ]);

    const allRules = await loadSchoolVehicleAvailabilityRules(ctx.schoolId);
    const vehicleRules = allRules.filter((r) => r.vehicleId === cur.vehicle_id);
    const conflictingRides = await findRidesConflictingWithAvailabilityChange({
      schoolId: ctx.schoolId,
      vehicleId: cur.vehicle_id,
      availabilityMode: cur.availability_mode ?? 'unrestricted',
      rules: vehicleRules,
    });

    await recordSecurityAuditEvent({
      userId: ctx.authUser.id,
      eventType: 'VEHICLE_AVAILABILITY_RULE_DELETED',
      ip: request.ip,
      details: { ruleId: id, vehicleId: cur.vehicle_id },
    });

    return reply.send({
      ok: true,
      rules: allRules,
      conflictingRides,
    });
  });
}
