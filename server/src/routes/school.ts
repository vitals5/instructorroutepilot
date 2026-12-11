import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  hashOpaqueToken,
  INVITE_TOKEN_TTL_DAYS,
} from '../services/crypto.js';
import { describeSmtpError, sendStaffInviteEmail } from '../services/mailer.js';
import { extractClientIp } from '../services/rateLimit.js';
import { isInstructorCapableRole, isSchoolAdminRole } from '../services/roles.js';
import { loadDrivingSchool } from '../services/workspace.js';
import { resyncUpcomingRemindersForSchool } from '../services/notifications.js';
import { ALL_LICENSE_CLASSES } from '../services/trainingRules.js';
import type { LicenseClass, SchoolStaffMemberDto, StaffInviteDto } from '../types.js';

const updateSchoolSchema = z.object({
  name: z.string().min(2, 'Bitte einen Fahrschulnamen mit mindestens 2 Zeichen angeben.').max(160),
  address: z.string().max(300).default(''),
  avgUnitRevenueEur: z.number().min(0).max(1000).nullable().optional(),
  enforceFahrlgLimit: z.boolean().optional(),
  maxDailyPracticalMinutes: z.number().int().min(60).max(495).optional(),
  fahrlgEnforcementMode: z.enum(['strict_block', 'warn_only']).optional(),
  countPracticalExamsIn495Limit: z.boolean().optional(),
  mandatoryBreakAfterMinutes: z.number().int().min(120).max(600).optional(),
  mandatoryBreakDurationMinutes: z.number().int().min(0).max(120).optional(),
  mandatoryBreakLongAfterMinutes: z.number().int().min(240).max(720).optional(),
  mandatoryBreakLongDurationMinutes: z.number().int().min(0).max(120).optional(),
  autoSlotSwapEnabled: z.boolean().optional(),
  autoSlotSwapMaxCandidates: z.number().int().min(1).max(10).optional(),
  autoSlotSwapCutoffMinutes: z.number().int().min(30).max(720).optional(),
  autoSlotSwapWaiveFeeOnFill: z.boolean().optional(),
  nightRideRuleMode: z.enum(['after_sunset', 'after_civil_dusk']).optional(),
  nightRideOffsetMinutes: z.number().int().min(-60).max(60).optional(),
  reminder24hDefaultEnabled: z.boolean().optional(),
  reminder2hDefaultEnabled: z.boolean().optional(),
  overlandPreferredUnits: z.number().int().min(1).max(6).optional(),
  highwayPreferredUnits: z.number().int().min(1).max(6).optional(),
  nightPreferredUnits: z.number().int().min(1).max(6).optional(),
  specialRideChainMode: z.enum(['prefer_bundled', 'strict_bundled']).optional(),
  b197ExamGuardMode: z.enum(['warn_only', 'warn_confirm', 'strict_block']).optional(),
  b197RequiredManualMinutes: z.number().int().min(45).max(1800).optional(),
  allowStudentPreferredSlots: z.boolean().optional(),
});

const studentPortalAvailabilitySchema = z.object({
  allowStudentPreferredSlots: z.boolean(),
});

const b197GuardSchema = z.object({
  b197ExamGuardMode: z.enum(['warn_only', 'warn_confirm', 'strict_block']),
  b197RequiredManualMinutes: z.number().int().min(45).max(1800).default(450),
});

const specialRideChainsSchema = z.object({
  overlandPreferredUnits: z.number().int().min(1).max(6).default(2),
  highwayPreferredUnits: z.number().int().min(1).max(6).default(2),
  nightPreferredUnits: z.number().int().min(1).max(6).default(2),
  specialRideChainMode: z.enum(['prefer_bundled', 'strict_bundled']).default('prefer_bundled'),
});

const nightRideRulesSchema = z.object({
  nightRideRuleMode: z.enum(['after_sunset', 'after_civil_dusk']),
  nightRideOffsetMinutes: z.number().int().min(-60).max(60).default(0),
});

const reminderDefaultsSchema = z.object({
  reminder24hDefaultEnabled: z.boolean(),
  reminder2hDefaultEnabled: z.boolean(),
  applyToExistingStudents: z.boolean().default(true),
});

const autoSlotSwapSchema = z.object({
  enabled: z.boolean(),
  maxCandidates: z.number().int().min(1).max(10).default(3),
  cutoffMinutes: z.number().int().min(30).max(720).default(120),
  waiveFeeOnFill: z.boolean().default(true),
});

const cancellationPolicySchema = z.object({
  freeCancellationHours: z.number().int().min(0).max(168),
  weekendFreeCancellationHours: z.number().int().min(0).max(168).nullable().optional(),
  cancellationClassOverrides: z
    .record(z.string(), z.number().int().min(0).max(168))
    .optional(),
  billableOnLateCancel: z.boolean().default(true),
  autoTriggerStandbyRadar: z.boolean().default(true),
  standbyRadarTriggerHours: z.number().int().min(1).max(336).default(72),
  cancellationFeeNotice: z.string().trim().max(600).nullable().optional(),
  allowStudentSlotRequests: z.boolean().default(true),
});

const revenueRateSchema = z.object({
  avgUnitRevenueEur: z
    .number()
    .min(0, 'Stundensatz darf nicht negativ sein.')
    .max(1000, 'Stundensatz darf maximal 1.000,00 € betragen.')
    .nullable(),
});

const fahrlgComplianceSchema = z
  .object({
    enforceFahrlgLimit: z.boolean().default(true),
    maxDailyPracticalMinutes: z
      .number()
      .int()
      .min(60, 'Tageslimit muss mindestens 60 Minuten betragen.')
      .max(495, 'Nach § 28 FahrlG dürfen maximal 495 Minuten (11 Einheiten à 45 Min.) pro Tag konfiguriert werden.'),
    fahrlgEnforcementMode: z.enum(['strict_block', 'warn_only']).default('strict_block'),
    countPracticalExamsIn495Limit: z.boolean().default(true),
    mandatoryBreakAfterMinutes: z.number().int().min(120).max(600).default(360),
    mandatoryBreakDurationMinutes: z.number().int().min(0).max(120).default(30),
    mandatoryBreakLongAfterMinutes: z.number().int().min(240).max(720).default(540),
    mandatoryBreakLongDurationMinutes: z.number().int().min(0).max(120).default(45),
  })
  .refine(
    (d) => !d.enforceFahrlgLimit || d.maxDailyPracticalMinutes <= 495,
    'Sofern der gesetzliche FahrlG-Schutz aktiv ist, darf das Tageslimit 495 Minuten nicht überschreiten.',
  );

const createInviteSchema = z.object({
  email: z.string().email('Bitte eine gültige E-Mail-Adresse eingeben.').max(255),
  fullName: z.string().min(2, 'Bitte vollständigen Namen eingeben.').max(120),
  role: z.enum(['school_admin', 'instructor', 'dispatcher']).default('instructor'),
  sendEmail: z.boolean().optional(),
});

const patchStaffSchema = z.object({
  role: z.enum(['school_admin', 'instructor', 'dispatcher']).optional(),
  isActive: z.boolean().optional(),
  fullName: z
    .string()
    .trim()
    .min(2, 'Name muss mindestens 2 Zeichen lang sein.')
    .max(120)
    .optional(),
  teachingLicenseClasses: z
    .array(z.enum(ALL_LICENSE_CLASSES as ['B', ...LicenseClass[]]))
    .nullable()
    .optional(),
});

/** Returns true if the school has at least one other active `school_admin`. */
export async function hasOtherActiveSchoolAdmin(
  schoolId: string,
  excludeUserId: string,
): Promise<boolean> {
  const res = await getPool().query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM users
      WHERE school_id = $1
        AND role = 'school_admin'
        AND is_active = TRUE
        AND id <> $2`,
    [schoolId, excludeUserId],
  );
  return Number(res.rows[0]?.count ?? '0') >= 1;
}

/** Counts upcoming draft or confirmed rides currently assigned to the instructor. */
export async function countUpcomingActiveInstructorRides(
  instructorId: string,
  schoolId: string,
): Promise<number> {
  const res = await getPool().query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM planned_rides
      WHERE instructor_id = $1
        AND school_id = $2
        AND lesson_date >= CURRENT_DATE
        AND status IN ('draft', 'confirmed')`,
    [instructorId, schoolId],
  );
  return Number(res.rows[0]?.count ?? '0');
}

async function loadSchoolStaff(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<SchoolStaffMemberDto[]> {
  const res = await db.query<{
    id: string;
    email: string | null;
    full_name: string;
    role: 'school_admin' | 'instructor' | 'dispatcher';
    is_active: boolean;
    email_verified: boolean;
    created_at: Date | string;
  }>(
    `SELECT id, email, full_name, role, is_active,
            COALESCE(email_verified, TRUE) AS email_verified,
            created_at
       FROM users
      WHERE school_id = $1
        AND role IN ('school_admin', 'instructor', 'dispatcher')
      ORDER BY CASE role WHEN 'school_admin' THEN 0 WHEN 'instructor' THEN 1 ELSE 2 END, full_name ASC`,
    [schoolId],
  );

  const teachingMap = new Map<string, LicenseClass[] | null>();
  if (res.rows.length > 0) {
    try {
      const tcRes = await db.query<{
        id: string;
        teaching_license_classes: LicenseClass[] | null;
      }>(
        `SELECT id, teaching_license_classes
           FROM users
          WHERE id = ANY($1::uuid[])`,
        [res.rows.map((r) => r.id)],
      );
      for (const tc of tcRes.rows) {
        teachingMap.set(
          tc.id,
          Array.isArray(tc.teaching_license_classes) && tc.teaching_license_classes.length > 0
            ? tc.teaching_license_classes
            : null,
        );
      }
    } catch {
      // ignore pre-032 schemas / mocks without teaching_license_classes column
    }
  }

  return res.rows.map((r) => ({
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    role: r.role,
    isActive: r.is_active,
    emailVerified: Boolean(r.email_verified),
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    teachingLicenseClasses: teachingMap.get(r.id) ?? null,
  }));
}

async function loadSchoolInvites(
  schoolId: string,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<StaffInviteDto[]> {
  const res = await db.query<{
    id: string;
    school_id: string;
    email: string;
    full_name: string;
    role: 'school_admin' | 'instructor' | 'dispatcher';
    token_encrypted: string | null;
    expires_at: Date | string;
    used_at: Date | string | null;
    created_at: Date | string;
  }>(
    `SELECT id, school_id, email, full_name, role, token_encrypted, expires_at, used_at, created_at
       FROM staff_invites
      WHERE school_id = $1
        AND used_at IS NULL
        AND expires_at > NOW()
      ORDER BY created_at DESC`,
    [schoolId],
  );

  return res.rows.map((r) => {
    let activeInviteToken: string | null = null;
    if (r.token_encrypted) {
      try {
        activeInviteToken = decryptSecret(r.token_encrypted);
      } catch {
        activeInviteToken = null;
      }
    }
    return {
      id: r.id,
      schoolId: r.school_id,
      email: r.email,
      fullName: r.full_name,
      role: r.role,
      expiresAt:
        r.expires_at instanceof Date ? r.expires_at.toISOString() : String(r.expires_at),
      usedAt: r.used_at ? new Date(r.used_at).toISOString() : null,
      createdAt:
        r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      activeInviteToken,
    };
  });
}

export async function registerSchoolRoutes(app: FastifyInstance): Promise<void> {
  const schoolAdminGuard = requireRole('school_admin');

  app.get('/api/school', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const schoolId = request.authUser?.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const [school, staff, invites] = await Promise.all([
      loadDrivingSchool(schoolId),
      loadSchoolStaff(schoolId),
      loadSchoolInvites(schoolId),
    ]);
    return reply.send({ school, staff, invites });
  });

  app.put('/api/school', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const schoolId = request.authUser?.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const parsed = updateSchoolSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Fahrschul-Stammdaten.',
      });
    }

    await getPool().query(
      `UPDATE driving_schools
          SET name = $1,
              address = $2,
              updated_at = NOW()
        WHERE id = $3`,
      [parsed.data.name.trim(), parsed.data.address.trim(), schoolId],
    );

    if (parsed.data.avgUnitRevenueEur !== undefined) {
      const normalizedRate =
        parsed.data.avgUnitRevenueEur === null
          ? null
          : Math.round(parsed.data.avgUnitRevenueEur * 100) / 100;
      await getPool().query(
        `UPDATE driving_schools
            SET avg_unit_revenue_eur = $1,
                updated_at = NOW()
          WHERE id = $2`,
        [normalizedRate, schoolId],
      );
    }

    if (
      parsed.data.enforceFahrlgLimit !== undefined ||
      parsed.data.maxDailyPracticalMinutes !== undefined ||
      parsed.data.fahrlgEnforcementMode !== undefined ||
      parsed.data.countPracticalExamsIn495Limit !== undefined ||
      parsed.data.mandatoryBreakAfterMinutes !== undefined ||
      parsed.data.mandatoryBreakDurationMinutes !== undefined ||
      parsed.data.mandatoryBreakLongAfterMinutes !== undefined ||
      parsed.data.mandatoryBreakLongDurationMinutes !== undefined
    ) {
      await getPool().query(
        `UPDATE driving_schools
            SET enforce_fahrlg_limit = COALESCE($1, enforce_fahrlg_limit),
                max_daily_practical_minutes = COALESCE($2, max_daily_practical_minutes),
                fahrlg_enforcement_mode = COALESCE($3, fahrlg_enforcement_mode),
                count_practical_exams_in_495_limit = COALESCE($4, count_practical_exams_in_495_limit),
                mandatory_break_after_minutes = COALESCE($5, mandatory_break_after_minutes),
                mandatory_break_duration_minutes = COALESCE($6, mandatory_break_duration_minutes),
                mandatory_break_long_after_minutes = COALESCE($7, mandatory_break_long_after_minutes),
                mandatory_break_long_duration_minutes = COALESCE($8, mandatory_break_long_duration_minutes),
                updated_at = NOW()
          WHERE id = $9`,
        [
          parsed.data.enforceFahrlgLimit ?? null,
          parsed.data.maxDailyPracticalMinutes ?? null,
          parsed.data.fahrlgEnforcementMode ?? null,
          parsed.data.countPracticalExamsIn495Limit ?? null,
          parsed.data.mandatoryBreakAfterMinutes ?? null,
          parsed.data.mandatoryBreakDurationMinutes ?? null,
          parsed.data.mandatoryBreakLongAfterMinutes ?? null,
          parsed.data.mandatoryBreakLongDurationMinutes ?? null,
          schoolId,
        ],
      );
    }

    if (
      parsed.data.autoSlotSwapEnabled !== undefined ||
      parsed.data.autoSlotSwapMaxCandidates !== undefined ||
      parsed.data.autoSlotSwapCutoffMinutes !== undefined ||
      parsed.data.autoSlotSwapWaiveFeeOnFill !== undefined
    ) {
      await getPool().query(
        `UPDATE driving_schools
            SET auto_slot_swap_enabled = COALESCE($1, auto_slot_swap_enabled),
                auto_slot_swap_max_candidates = COALESCE($2, auto_slot_swap_max_candidates),
                auto_slot_swap_cutoff_minutes = COALESCE($3, auto_slot_swap_cutoff_minutes),
                auto_slot_swap_waive_fee_on_fill = COALESCE($4, auto_slot_swap_waive_fee_on_fill),
                updated_at = NOW()
          WHERE id = $5`,
        [
          parsed.data.autoSlotSwapEnabled ?? null,
          parsed.data.autoSlotSwapMaxCandidates ?? null,
          parsed.data.autoSlotSwapCutoffMinutes ?? null,
          parsed.data.autoSlotSwapWaiveFeeOnFill ?? null,
          schoolId,
        ],
      );
    }

    if (
      parsed.data.nightRideRuleMode !== undefined ||
      parsed.data.nightRideOffsetMinutes !== undefined ||
      parsed.data.reminder24hDefaultEnabled !== undefined ||
      parsed.data.reminder2hDefaultEnabled !== undefined
    ) {
      await getPool()
        .query(
          `UPDATE driving_schools
              SET night_ride_rule_mode = COALESCE($1, night_ride_rule_mode),
                  night_ride_offset_minutes = COALESCE($2, night_ride_offset_minutes),
                  reminder_24h_default_enabled = COALESCE($3, reminder_24h_default_enabled),
                  reminder_2h_default_enabled = COALESCE($4, reminder_2h_default_enabled),
                  updated_at = NOW()
            WHERE id = $5`,
          [
            parsed.data.nightRideRuleMode ?? null,
            parsed.data.nightRideOffsetMinutes ?? null,
            parsed.data.reminder24hDefaultEnabled ?? null,
            parsed.data.reminder2hDefaultEnabled ?? null,
            schoolId,
          ],
        )
        .catch(() => undefined);
    }

    if (
      parsed.data.overlandPreferredUnits !== undefined ||
      parsed.data.highwayPreferredUnits !== undefined ||
      parsed.data.nightPreferredUnits !== undefined ||
      parsed.data.specialRideChainMode !== undefined
    ) {
      await getPool()
        .query(
          `UPDATE driving_schools
              SET overland_preferred_units = COALESCE($1, overland_preferred_units),
                  highway_preferred_units = COALESCE($2, highway_preferred_units),
                  night_preferred_units = COALESCE($3, night_preferred_units),
                  special_ride_chain_mode = COALESCE($4, special_ride_chain_mode),
                  updated_at = NOW()
            WHERE id = $5`,
          [
            parsed.data.overlandPreferredUnits ?? null,
            parsed.data.highwayPreferredUnits ?? null,
            parsed.data.nightPreferredUnits ?? null,
            parsed.data.specialRideChainMode ?? null,
            schoolId,
          ],
        )
        .catch(() => undefined);
    }

    if (
      parsed.data.b197ExamGuardMode !== undefined ||
      parsed.data.b197RequiredManualMinutes !== undefined
    ) {
      await getPool()
        .query(
          `UPDATE driving_schools
              SET b197_exam_guard_mode = COALESCE($1, b197_exam_guard_mode),
                  b197_required_manual_minutes = COALESCE($2, b197_required_manual_minutes),
                  updated_at = NOW()
            WHERE id = $3`,
          [
            parsed.data.b197ExamGuardMode ?? null,
            parsed.data.b197RequiredManualMinutes ?? null,
            schoolId,
          ],
        )
        .catch(() => undefined);
    }

    if (parsed.data.allowStudentPreferredSlots !== undefined) {
      await getPool()
        .query(
          `UPDATE driving_schools
              SET allow_student_preferred_slots = $1,
                  updated_at = NOW()
            WHERE id = $2`,
          [parsed.data.allowStudentPreferredSlots, schoolId],
        )
        .catch(() => undefined);
    }

    const school = await loadDrivingSchool(schoolId);
    return reply.send({ school });
  });

  app.patch(
    '/api/school/revenue-rate',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const schoolId = request.authUser?.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = revenueRateSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültiger Stundensatz.',
        });
      }
      const normalizedRate =
        parsed.data.avgUnitRevenueEur === null
          ? null
          : Math.round(parsed.data.avgUnitRevenueEur * 100) / 100;
      await getPool().query(
        `UPDATE driving_schools
            SET avg_unit_revenue_eur = $1,
                updated_at = NOW()
          WHERE id = $2`,
        [normalizedRate, schoolId],
      );
      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school, avgUnitRevenueEur: school?.avgUnitRevenueEur ?? normalizedRate });
    },
  );

  app.patch(
    '/api/school/fahrlg-compliance',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const authUser = request.authUser!;
      const schoolId = authUser.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = fahrlgComplianceSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message || 'Ungültige FahrlG-Compliance-Einstellungen.',
        });
      }
      const d = parsed.data;
      const effectiveMaxMinutes = d.enforceFahrlgLimit
        ? Math.min(495, d.maxDailyPracticalMinutes)
        : d.maxDailyPracticalMinutes;

      await getPool().query(
        `UPDATE driving_schools
            SET enforce_fahrlg_limit = $1,
                max_daily_practical_minutes = $2,
                fahrlg_enforcement_mode = $3,
                count_practical_exams_in_495_limit = $4,
                mandatory_break_after_minutes = $5,
                mandatory_break_duration_minutes = $6,
                mandatory_break_long_after_minutes = $7,
                mandatory_break_long_duration_minutes = $8,
                updated_at = NOW()
          WHERE id = $9`,
        [
          d.enforceFahrlgLimit,
          effectiveMaxMinutes,
          d.fahrlgEnforcementMode,
          d.countPracticalExamsIn495Limit,
          d.mandatoryBreakAfterMinutes,
          d.mandatoryBreakDurationMinutes,
          d.mandatoryBreakLongAfterMinutes,
          d.mandatoryBreakLongDurationMinutes,
          schoolId,
        ],
      );

      await recordSecurityAuditEvent({
        eventType: 'FAHRLG_COMPLIANCE_UPDATED',
        userId: authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId,
          enforceFahrlgLimit: d.enforceFahrlgLimit,
          maxDailyPracticalMinutes: effectiveMaxMinutes,
          fahrlgEnforcementMode: d.fahrlgEnforcementMode,
          countPracticalExamsIn495Limit: d.countPracticalExamsIn495Limit,
          mandatoryBreakAfterMinutes: d.mandatoryBreakAfterMinutes,
          mandatoryBreakDurationMinutes: d.mandatoryBreakDurationMinutes,
        },
      });

      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school });
    },
  );

  app.patch(
    '/api/school/reminder-defaults',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const authUser = request.authUser!;
      const schoolId = authUser.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = reminderDefaultsSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message ||
            'Ungültige Einstellungen für Terminerinnerungs-Vorläufe.',
        });
      }
      const d = parsed.data;
      await getPool().query(
        `UPDATE driving_schools
            SET reminder_24h_default_enabled = $1,
                reminder_2h_default_enabled = $2,
                updated_at = NOW()
          WHERE id = $3`,
        [d.reminder24hDefaultEnabled, d.reminder2hDefaultEnabled, schoolId],
      );

      if (d.applyToExistingStudents) {
        await getPool()
          .query(
            `UPDATE users
                SET reminder_24h_enabled = $1,
                    reminder_2h_enabled = $2,
                    updated_at = NOW()
              WHERE school_id = $3
                AND role = 'student'
                AND is_active = TRUE`,
            [d.reminder24hDefaultEnabled, d.reminder2hDefaultEnabled, schoolId],
          )
          .catch(() => {});
        await resyncUpcomingRemindersForSchool(schoolId).catch(() => 0);
      }

      await recordSecurityAuditEvent({
        eventType: 'REMINDER_DEFAULTS_UPDATED',
        userId: authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId,
          reminder24hDefaultEnabled: d.reminder24hDefaultEnabled,
          reminder2hDefaultEnabled: d.reminder2hDefaultEnabled,
          applyToExistingStudents: d.applyToExistingStudents,
        },
      });

      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school });
    },
  );

  app.patch(
    '/api/school/b197-guard',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const authUser = request.authUser!;
      const schoolId = authUser.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = b197GuardSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message ||
            'Ungültige Einstellungen für den B197-Prüfungswächter.',
        });
      }
      const d = parsed.data;
      await getPool()
        .query(
          `UPDATE driving_schools
              SET b197_exam_guard_mode = $1,
                  b197_required_manual_minutes = $2,
                  updated_at = NOW()
            WHERE id = $3`,
          [d.b197ExamGuardMode, d.b197RequiredManualMinutes, schoolId],
        )
        .catch(() => undefined);

      await recordSecurityAuditEvent({
        eventType: 'B197_GUARD_CONFIG_UPDATED',
        userId: authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId,
          b197ExamGuardMode: d.b197ExamGuardMode,
          b197RequiredManualMinutes: d.b197RequiredManualMinutes,
        },
      });

      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school });
    },
  );

  app.patch(
    '/api/school/night-ride-rules',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const authUser = request.authUser!;
      const schoolId = authUser.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = nightRideRulesSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message || 'Ungültige Einstellungen für Dunkelheitszeiten.',
        });
      }
      const d = parsed.data;
      await getPool().query(
        `UPDATE driving_schools
            SET night_ride_rule_mode = $1,
                night_ride_offset_minutes = $2,
                updated_at = NOW()
          WHERE id = $3`,
        [d.nightRideRuleMode, d.nightRideOffsetMinutes, schoolId],
      );

      await recordSecurityAuditEvent({
        eventType: 'NIGHT_RIDE_RULES_UPDATED',
        userId: authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId,
          nightRideRuleMode: d.nightRideRuleMode,
          nightRideOffsetMinutes: d.nightRideOffsetMinutes,
        },
      });

      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school });
    },
  );

  app.patch(
    '/api/school/special-ride-chains',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const authUser = request.authUser!;
      const schoolId = authUser.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = specialRideChainsSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message ||
            'Ungültige Einstellungen für die Sonderfahrten-Blockung.',
        });
      }
      const d = parsed.data;
      await getPool().query(
        `UPDATE driving_schools
            SET overland_preferred_units = $1,
                highway_preferred_units = $2,
                night_preferred_units = $3,
                special_ride_chain_mode = $4,
                updated_at = NOW()
          WHERE id = $5`,
        [
          d.overlandPreferredUnits,
          d.highwayPreferredUnits,
          d.nightPreferredUnits,
          d.specialRideChainMode,
          schoolId,
        ],
      );

      await recordSecurityAuditEvent({
        eventType: 'SPECIAL_RIDE_CHAINS_UPDATED',
        userId: authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId,
          overlandPreferredUnits: d.overlandPreferredUnits,
          highwayPreferredUnits: d.highwayPreferredUnits,
          nightPreferredUnits: d.nightPreferredUnits,
          specialRideChainMode: d.specialRideChainMode,
        },
      });

      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school });
    },
  );

  app.patch(
    '/api/school/auto-slot-swap',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const authUser = request.authUser!;
      const schoolId = authUser.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = autoSlotSwapSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message || 'Ungültige Einstellungen für Auto-Slot-Tausch.',
        });
      }
      const d = parsed.data;
      await getPool().query(
        `UPDATE driving_schools
            SET auto_slot_swap_enabled = $1,
                auto_slot_swap_max_candidates = $2,
                auto_slot_swap_cutoff_minutes = $3,
                auto_slot_swap_waive_fee_on_fill = $4,
                updated_at = NOW()
          WHERE id = $5`,
        [d.enabled, d.maxCandidates, d.cutoffMinutes, d.waiveFeeOnFill, schoolId],
      );

      await recordSecurityAuditEvent({
        eventType: 'AUTO_SLOT_SWAP_CONFIG_UPDATED',
        userId: authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId,
          enabled: d.enabled,
          maxCandidates: d.maxCandidates,
          cutoffMinutes: d.cutoffMinutes,
          waiveFeeOnFill: d.waiveFeeOnFill,
        },
      });

      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school });
    },
  );

  app.patch(
    '/api/school/student-portal-availability',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const authUser = request.authUser!;
      const schoolId = authUser.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = studentPortalAvailabilitySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message ||
            'Ungültige Einstellungen für Schüler-Wunsch-Zeitfenster.',
        });
      }
      const { allowStudentPreferredSlots } = parsed.data;
      await getPool()
        .query(
          `UPDATE driving_schools
              SET allow_student_preferred_slots = $1,
                  updated_at = NOW()
            WHERE id = $2`,
          [allowStudentPreferredSlots, schoolId],
        )
        .catch(() => undefined);

      await recordSecurityAuditEvent({
        eventType: 'SCHOOL_PORTAL_AVAILABILITY_POLICY_UPDATED',
        userId: authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId,
          allowStudentPreferredSlots,
        },
      });

      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school });
    },
  );

  app.patch(
    '/api/school/cancellation-policy',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const authUser = request.authUser!;
      const schoolId = authUser.schoolId;
      if (!schoolId) {
        return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
      }
      const parsed = cancellationPolicySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error:
            parsed.error.issues[0]?.message || 'Ungültige Storno- und Buchungsrichtlinie.',
        });
      }
      const d = parsed.data;
      const validClassSet = new Set<string>(ALL_LICENSE_CLASSES);
      const cleanOverrides: Record<string, number> = {};
      if (d.cancellationClassOverrides) {
        for (const [cls, hrs] of Object.entries(d.cancellationClassOverrides)) {
          if (validClassSet.has(cls)) {
            cleanOverrides[cls] = Math.max(0, Math.min(168, Math.round(hrs)));
          }
        }
      }

      await getPool().query(
        `UPDATE driving_schools
            SET free_cancellation_hours = $1,
                weekend_free_cancellation_hours = $2,
                cancellation_class_overrides = $3::jsonb,
                billable_on_late_cancel = $4,
                auto_trigger_standby_radar = $5,
                standby_radar_trigger_hours = $6,
                cancellation_fee_notice = $7,
                allow_student_slot_requests = $8,
                updated_at = NOW()
          WHERE id = $9`,
        [
          d.freeCancellationHours,
          d.weekendFreeCancellationHours ?? null,
          JSON.stringify(cleanOverrides),
          d.billableOnLateCancel,
          d.autoTriggerStandbyRadar,
          d.standbyRadarTriggerHours,
          d.cancellationFeeNotice?.trim() || null,
          d.allowStudentSlotRequests,
          schoolId,
        ],
      );

      await recordSecurityAuditEvent({
        eventType: 'SCHOOL_CANCELLATION_POLICY_UPDATED',
        userId: authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId,
          freeCancellationHours: d.freeCancellationHours,
          weekendFreeCancellationHours: d.weekendFreeCancellationHours ?? null,
          billableOnLateCancel: d.billableOnLateCancel,
          autoTriggerStandbyRadar: d.autoTriggerStandbyRadar,
          standbyRadarTriggerHours: d.standbyRadarTriggerHours,
          allowStudentSlotRequests: d.allowStudentSlotRequests,
        },
      });

      const school = await loadDrivingSchool(schoolId);
      return reply.send({ school });
    },
  );

  app.post('/api/school/invites', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const authUser = request.authUser!;
    const schoolId = authUser.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }

    const parsed = createInviteSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Einladungsdaten.',
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const fullName = parsed.data.fullName.trim();
    const role = parsed.data.role;
    const pool = getPool();

    const dupUser = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [email],
    );
    if (dupUser.rowCount && dupUser.rowCount > 0) {
      return reply.code(409).send({
        error: 'Ein Konto mit dieser E-Mail-Adresse existiert bereits.',
      });
    }

    const inviteToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(inviteToken);
    const tokenEncrypted = encryptSecret(inviteToken);
    const expiresAt = new Date(Date.now() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await withTransaction(async (client) => {
      await client.query(
        'DELETE FROM staff_invites WHERE school_id = $1 AND LOWER(email) = $2 AND used_at IS NULL',
        [schoolId, email],
      );
      await client.query(
        `INSERT INTO staff_invites (
           school_id, invited_by_user_id, email, full_name, role,
           token_hash, token_encrypted, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          schoolId,
          authUser.id,
          email,
          fullName,
          role,
          tokenHash,
          tokenEncrypted,
          expiresAt.toISOString(),
        ],
      );
    });

    const school = await loadDrivingSchool(schoolId);
    let emailSent = false;
    let emailError: string | null = null;

    if (parsed.data.sendEmail !== false) {
      try {
        await sendStaffInviteEmail({
          to: email,
          fullName,
          role,
          schoolName: school?.name || 'Fahrschule',
          invitedByName: authUser.fullName,
          inviteToken,
          expiresInDays: INVITE_TOKEN_TTL_DAYS,
        });
        emailSent = true;
      } catch (err) {
        emailError = describeSmtpError(err).message;
      }
    }

    await recordSecurityAuditEvent({
      eventType: 'STAFF_INVITE_CREATED',
      userId: authUser.id,
      email,
      ip: extractClientIp(request),
      details: { schoolId, invitedRole: role, emailSent },
    });

    const invites = await loadSchoolInvites(schoolId);
    return reply.code(201).send({
      inviteToken,
      expiresAt: expiresAt.toISOString(),
      emailSent,
      emailError,
      invites,
    });
  });

  app.delete('/api/school/invites/:id', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const schoolId = request.authUser?.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Einladungs-ID.' });
    }
    const res = await getPool().query(
      'DELETE FROM staff_invites WHERE id = $1 AND school_id = $2 AND used_at IS NULL',
      [id, schoolId],
    );
    if (res.rowCount === 0) {
      return reply.code(404).send({ error: 'Offene Einladung nicht gefunden.' });
    }
    return reply.send({ invites: await loadSchoolInvites(schoolId) });
  });

  app.patch('/api/school/staff/:id', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const authUser = request.authUser!;
    const schoolId = authUser.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const { id } = request.params as { id: string };
    const parsed = patchStaffSchema.safeParse(request.body ?? {});
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Mitarbeiterdaten.' });
    }

    const pool = getPool();
    const targetRes = await pool.query<{
      id: string;
      email: string | null;
      full_name: string;
      role: 'school_admin' | 'instructor' | 'dispatcher';
      is_active: boolean;
    }>(
      `SELECT id, email, full_name, role, is_active
         FROM users
        WHERE id = $1
          AND school_id = $2
          AND role IN ('school_admin', 'instructor', 'dispatcher')`,
      [id, schoolId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      return reply.code(404).send({ error: 'Mitarbeiter gehört nicht zu dieser Fahrschule.' });
    }

    if (id === authUser.id && parsed.data.isActive === false) {
      return reply.code(400).send({ error: 'Sie können sich nicht selbst deaktivieren.' });
    }

    const roleChanged = parsed.data.role !== undefined && parsed.data.role !== target.role;
    const willDemoteOrDisableAdmin =
      isSchoolAdminRole(target.role) &&
      ((roleChanged && !isSchoolAdminRole(parsed.data.role)) ||
        parsed.data.isActive === false);

    if (willDemoteOrDisableAdmin && !(await hasOtherActiveSchoolAdmin(schoolId, id))) {
      return reply.code(400).send({
        error:
          'Es muss mindestens eine aktive Fahrschulleitung (school_admin) in dieser Fahrschule verbleiben.',
      });
    }

    const fields: string[] = [];
    const values: unknown[] = [];
    if (parsed.data.role) {
      values.push(parsed.data.role);
      fields.push(`role = $${values.length}`);
    }
    if (typeof parsed.data.isActive === 'boolean') {
      values.push(parsed.data.isActive);
      fields.push(`is_active = $${values.length}`);
    }
    if (typeof parsed.data.fullName === 'string') {
      values.push(parsed.data.fullName.trim());
      fields.push(`full_name = $${values.length}`);
    }
    if (fields.length === 0 && parsed.data.teachingLicenseClasses === undefined) {
      return reply.code(400).send({ error: 'Keine Änderungen angegeben.' });
    }

    await withTransaction(async (client) => {
      if (fields.length > 0) {
        const updateParams = [...values, id, schoolId];
        await client.query(
          `UPDATE users SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${
            updateParams.length - 1
          } AND school_id = $${updateParams.length}`,
          updateParams,
        );
      }
      if (parsed.data.teachingLicenseClasses !== undefined) {
        const normalizedClasses =
          parsed.data.teachingLicenseClasses && parsed.data.teachingLicenseClasses.length > 0
            ? Array.from(new Set(parsed.data.teachingLicenseClasses))
            : null;
        try {
          await client.query('SAVEPOINT sp_staff_teaching_classes');
          try {
            await client.query(
              `UPDATE users
                  SET teaching_license_classes = $1::text[],
                      updated_at = NOW()
                WHERE id = $2 AND school_id = $3`,
              [normalizedClasses, id, schoolId],
            );
            await client.query('RELEASE SAVEPOINT sp_staff_teaching_classes');
          } catch {
            await client.query('ROLLBACK TO SAVEPOINT sp_staff_teaching_classes').catch(() => {});
          }
        } catch {
          // ignore on mock clients
        }
      }
      if (parsed.data.isActive === false || (roleChanged && id !== authUser.id)) {
        await client.query(
          'UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE user_id = $1',
          [id],
        );
      }
    });

    if (roleChanged) {
      await recordSecurityAuditEvent({
        eventType: 'STAFF_ROLE_CHANGED',
        userId: id,
        email: target.email,
        ip: extractClientIp(request),
        details: {
          changedByUserId: authUser.id,
          schoolId,
          previousRole: target.role,
          nextRole: parsed.data.role,
        },
      });
    }

    const upcomingRidesCount =
      roleChanged && isInstructorCapableRole(target.role) && parsed.data.role === 'dispatcher'
        ? await countUpcomingActiveInstructorRides(id, schoolId)
        : 0;

    return reply.send({ staff: await loadSchoolStaff(schoolId), upcomingRidesCount });
  });

  app.delete('/api/school/staff/:id', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const authUser = request.authUser!;
    const schoolId = authUser.schoolId;
    if (!schoolId) {
      return reply.code(403).send({ error: 'Keine Fahrschule zugeordnet.' });
    }
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Mitarbeiter-ID.' });
    }
    if (id === authUser.id) {
      return reply.code(400).send({
        error: 'Das eigene Konto können Sie nicht über die Teamliste löschen.',
      });
    }

    const pool = getPool();
    const targetRes = await pool.query<{ id: string; role: string }>(
      `SELECT id, role
         FROM users
        WHERE id = $1
          AND school_id = $2
          AND role IN ('school_admin', 'instructor', 'dispatcher')`,
      [id, schoolId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      return reply.code(404).send({ error: 'Mitarbeiter gehört nicht zu dieser Fahrschule.' });
    }

    if (isSchoolAdminRole(target.role)) {
      const adminsRes = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
           FROM users
          WHERE school_id = $1 AND role = 'school_admin' AND is_active = TRUE`,
        [schoolId],
      );
      if (Number(adminsRes.rows[0]?.count ?? '0') <= 1) {
        return reply.code(400).send({
          error: 'Die letzte aktive Fahrschulleitung kann nicht entfernt werden.',
        });
      }
    }

    await withTransaction(async (client) => {
      await client.query(
        'UPDATE users SET primary_instructor_id = NULL WHERE school_id = $1 AND primary_instructor_id = $2',
        [schoolId, id],
      );
      await client.query(
        'UPDATE vehicles SET default_instructor_id = NULL WHERE school_id = $1 AND default_instructor_id = $2',
        [schoolId, id],
      );
      await client.query('DELETE FROM users WHERE id = $1 AND school_id = $2', [id, schoolId]);
    });

    return reply.send({ staff: await loadSchoolStaff(schoolId) });
  });
}
