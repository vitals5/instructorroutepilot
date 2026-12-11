import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { todayBerlinIso } from '../services/dateUtils.js';
import { haversineKm } from '../services/distance.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveRouteSegmentsWithCache } from '../services/routing.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  applyTrafficCalibrationSuggestion,
  buildTrafficPresetProfile,
  calculateRealisticTravelTime,
  computeTrafficCalibrationSuggestions,
  inferSegmentsFromDistanceDuration,
  loadSchoolHolidayPeriods,
  loadSchoolTrafficProfile,
  recordTrafficDelayFeedback,
  resolveDateHolidayStatus,
  saveSchoolTrafficProfile,
} from '../services/trafficProfiles.js';
import { loadInstructorWorkRules } from '../services/workspace.js';

const timeWindowSchema = z.object({
  id: z.string().max(80).optional(),
  label: z.string().min(1).max(80),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/),
  urbanFactor: z.number().min(0.5).max(3.0),
  ruralFactor: z.number().min(0.5).max(3.0),
  highwayFactor: z.number().min(0.5).max(3.0),
  fixedBufferMin: z.number().int().min(0).max(45).default(0),
  isSchoolTraffic: z.boolean().default(false),
  applyDuringSchoolHolidays: z.boolean().default(false),
  holidayFallbackFactor: z.number().min(0.5).max(2.5).nullable().optional(),
  sortOrder: z.number().int().min(0).max(100).default(0),
});

const updateTrafficProfileSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  name: z.string().min(1).max(100).default('Standard-Verkehrsprofil'),
  presetKey: z.enum(['neutral', 'rural', 'mid_city', 'metro', 'custom']).default('mid_city'),
  isActive: z.boolean().default(true),
  federalState: z.string().max(10).nullable().optional(),
  handoverBufferMin: z.number().int().min(0).max(30).default(5),
  vehicleSwitchBufferMin: z.number().int().min(0).max(60).default(10),
  examSafetyFactor: z.number().min(1.0).max(2.0).default(1.15),
  examMinExtraMin: z.number().int().min(0).max(45).default(10),
  windows: z.array(timeWindowSchema).max(30).default([]),
});

const applyCalibrationSchema = z.object({
  windowId: z.string().max(80).nullable(),
  windowLabel: z.string().min(1).max(80),
  weekday: z.number().int().min(1).max(7),
  departureHour: z.number().int().min(0).max(23),
  dominantSegment: z.enum(['urban', 'rural', 'highway']),
  suggestedFactor: z.number().min(0.8).max(2.2),
});

const routingEstimateSchema = z.object({
  origin: z.object({
    lat: z.number().finite(),
    lng: z.number().finite(),
  }),
  destination: z.object({
    lat: z.number().finite(),
    lng: z.number().finite(),
  }),
  departureAt: z.string().min(10).max(40).optional(),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  departureTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  contextType: z.enum(['transfer', 'exam', 'highway', 'overland', 'night']).optional(),
  bookedDurationMin: z.number().int().min(15).max(360).optional(),
  isVehicleSwitch: z.boolean().optional(),
  isBuddyHandover: z.boolean().optional(),
  includeHandoverBuffer: z.boolean().optional(),
  branchId: z.string().uuid().nullable().optional(),
});

const trafficFeedbackSchema = z.object({
  extraMinutes: z.number().int().min(1).max(60).optional(),
  reportedExtraMin: z.number().int().min(1).max(60).optional(),
  dominantSegment: z.enum(['urban', 'rural', 'highway']).optional(),
  plannedTransferMin: z.number().int().min(0).max(180).optional(),
  windowLabel: z.string().max(80).nullable().optional(),
  note: z.string().max(250).nullable().optional(),
});

export async function registerTrafficProfileRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher', 'admin');
  const schoolAdminGuard = requireRole('school_admin', 'admin');

  app.get('/api/schools/:schoolId/traffic-profile', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;

    const { schoolId } = request.params as { schoolId: string };
    if (ctx.authUser.role !== 'admin' && ctx.schoolId !== schoolId) {
      return reply.code(403).send({ error: 'Kein Zugriff auf Verkehrsprofile einer anderen Fahrschule.' });
    }

    const q = request.query as { branchId?: string; preset?: string };
    const workRules = await loadInstructorWorkRules(ctx.targetInstructorId ?? ctx.authUser.id).catch(
      () => null,
    );
    const fallbackState = workRules?.federalState ?? 'BY';

    if (q.preset && ['neutral', 'rural', 'mid_city', 'metro'].includes(q.preset)) {
      const presetProfile = buildTrafficPresetProfile(
        q.preset as 'neutral' | 'rural' | 'mid_city' | 'metro',
        {
          schoolId,
          branchId: q.branchId ?? null,
          federalState: fallbackState,
        },
      );
      const today = todayBerlinIso();
      const year = Number(today.slice(0, 4));
      const holidayPeriods = await loadSchoolHolidayPeriods(presetProfile.federalState, [
        year,
        year + 1,
      ]);
      const currentHolidayStatus = resolveDateHolidayStatus(
        today,
        presetProfile.federalState,
        holidayPeriods,
      );
      return reply.send({
        profile: presetProfile,
        holidayPeriods,
        currentHolidayStatus: { date: today, ...currentHolidayStatus },
        calibrationSuggestions: [],
      });
    }

    const profile = await loadSchoolTrafficProfile(schoolId, {
      branchId: q.branchId ?? null,
      fallbackFederalState: fallbackState,
    });
    const today = todayBerlinIso();
    const year = Number(today.slice(0, 4));
    const [holidayPeriods, calibrationSuggestions] = await Promise.all([
      loadSchoolHolidayPeriods(profile.federalState ?? fallbackState, [year, year + 1]),
      computeTrafficCalibrationSuggestions(schoolId, profile),
    ]);
    const currentHolidayStatus = resolveDateHolidayStatus(
      today,
      profile.federalState ?? fallbackState,
      holidayPeriods,
    );

    return reply.send({
      profile,
      holidayPeriods,
      currentHolidayStatus: { date: today, ...currentHolidayStatus },
      calibrationSuggestions,
    });
  });

  app.put('/api/schools/:schoolId/traffic-profile', { preHandler: schoolAdminGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;

    const { schoolId } = request.params as { schoolId: string };
    if (ctx.authUser.role !== 'admin' && ctx.schoolId !== schoolId) {
      return reply.code(403).send({ error: 'Kein Zugriff auf Verkehrsprofile einer anderen Fahrschule.' });
    }

    const parsed = updateTrafficProfileSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültiges Verkehrsprofil.',
      });
    }

    const d = parsed.data;
    const saved = await saveSchoolTrafficProfile({
      schoolId,
      branchId: d.branchId ?? null,
      name: d.name,
      presetKey: d.presetKey,
      isActive: d.isActive,
      federalState: d.federalState ?? null,
      handoverBufferMin: d.handoverBufferMin,
      vehicleSwitchBufferMin: d.vehicleSwitchBufferMin,
      examSafetyFactor: d.examSafetyFactor,
      examMinExtraMin: d.examMinExtraMin,
      windows: d.windows.map((w, idx) => ({
        ...w,
        holidayFallbackFactor: w.holidayFallbackFactor ?? null,
        sortOrder: w.sortOrder ?? idx + 1,
      })),
    });

    await recordSecurityAuditEvent({
      eventType: 'TRAFFIC_PROFILE_UPDATED',
      userId: ctx.authUser.id,
      ip: extractClientIp(request),
      details: {
        schoolId,
        presetKey: saved.presetKey,
        windowCount: saved.windows.length,
        federalState: saved.federalState,
      },
    });

    const today = todayBerlinIso();
    const year = Number(today.slice(0, 4));
    const [holidayPeriods, calibrationSuggestions] = await Promise.all([
      loadSchoolHolidayPeriods(saved.federalState, [year, year + 1]),
      computeTrafficCalibrationSuggestions(schoolId, saved),
    ]);
    const currentHolidayStatus = resolveDateHolidayStatus(
      today,
      saved.federalState,
      holidayPeriods,
    );

    return reply.send({
      profile: saved,
      holidayPeriods,
      currentHolidayStatus: { date: today, ...currentHolidayStatus },
      calibrationSuggestions,
    });
  });

  app.post(
    '/api/schools/:schoolId/traffic-profile/apply-calibration',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const { schoolId } = request.params as { schoolId: string };
      if (ctx.authUser.role !== 'admin' && ctx.schoolId !== schoolId) {
        return reply.code(403).send({ error: 'Kein Zugriff auf Verkehrsprofile einer anderen Fahrschule.' });
      }

      const parsed = applyCalibrationSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültiger Kalibrierungsvorschlag.',
        });
      }

      const d = parsed.data;
      const saved = await applyTrafficCalibrationSuggestion({
        schoolId,
        windowId: d.windowId,
        windowLabel: d.windowLabel,
        weekday: d.weekday,
        departureHour: d.departureHour,
        dominantSegment: d.dominantSegment,
        suggestedFactor: d.suggestedFactor,
      });

      const calibrationSuggestions = await computeTrafficCalibrationSuggestions(schoolId, saved);
      return reply.send({
        profile: saved,
        calibrationSuggestions,
      });
    },
  );

  app.post('/api/routing/estimate', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;

    const parsed = routingEstimateSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Koordinaten oder Abfahrtszeit.',
      });
    }

    const d = parsed.data;
    let depDate = d.departureDate ?? todayBerlinIso();
    let depTime = d.departureTime ?? '08:00';
    if (d.departureAt) {
      const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(d.departureAt.trim());
      if (m) {
        depDate = m[1];
        depTime = m[2];
      }
    }

    const workRules = await loadInstructorWorkRules(ctx.targetInstructorId ?? ctx.authUser.id);
    const profile = await loadSchoolTrafficProfile(ctx.schoolId, {
      branchId: d.branchId ?? null,
      fallbackFederalState: workRules.federalState,
    });
    const year = Number(depDate.slice(0, 4));
    const holidayPeriods = await loadSchoolHolidayPeriods(profile.federalState ?? workRules.federalState, [
      year,
      year + 1,
    ]);

    let resolved: Awaited<ReturnType<typeof resolveRouteSegmentsWithCache>>;
    try {
      resolved = await resolveRouteSegmentsWithCache(
        d.origin,
        d.destination,
        workRules.routingSettings,
      );
    } catch {
      const hav = haversineKm(d.origin, d.destination);
      resolved = {
        segments: inferSegmentsFromDistanceDuration(
          Math.round(hav.roadKm * 1000),
          Math.round(hav.minutes * 60),
        ),
        routingSource: 'heuristic',
      };
    }

    const estimate = calculateRealisticTravelTime({
      segments: resolved.segments,
      profile,
      departureDate: depDate,
      departureTime: depTime,
      contextType: d.contextType ?? 'transfer',
      bookedDurationMin: d.bookedDurationMin,
      isVehicleSwitch: d.isVehicleSwitch,
      isBuddyHandover: d.isBuddyHandover,
      includeHandoverBuffer: d.includeHandoverBuffer,
      holidayPeriods,
      routingSource: resolved.routingSource,
    });

    return reply.send(estimate);
  });

  app.post('/api/lessons/:lessonId/traffic-feedback', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;

    const { lessonId } = request.params as { lessonId: string };
    if (!z.string().uuid().safeParse(lessonId).success) {
      return reply.code(400).send({ error: 'Ungültige Fahrstunden-ID.' });
    }
    const parsed = trafficFeedbackSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültiges Stau-Feedback.',
      });
    }

    const d = parsed.data;
    const extraMin = d.reportedExtraMin ?? d.extraMinutes ?? 10;

    const rideRes = await getPool().query<{
      id: string;
      school_id: string | null;
      instructor_id: string;
      lesson_date: string;
      start_time: string;
      estimated_deadhead_min?: number | null;
    }>(
      `SELECT id, school_id, instructor_id,
              to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
              start_time::text, estimated_deadhead_min
         FROM planned_rides
        WHERE id = $1
          AND (school_id = $2 OR instructor_id = $2)
        LIMIT 1`,
      [lessonId, ctx.schoolId],
    );

    const ride = rideRes.rows[0];
    if (!ride) {
      return reply.code(404).send({ error: 'Fahrstunde nicht gefunden.' });
    }
    if (ctx.authUser.role === 'instructor' && ride.instructor_id !== ctx.authUser.id) {
      return reply.code(403).send({ error: 'Kein Zugriff auf Fahrstunden anderer Fahrlehrer.' });
    }

    const saved = await recordTrafficDelayFeedback({
      schoolId: ride.school_id ?? ctx.schoolId,
      instructorId: ctx.targetInstructorId ?? ride.instructor_id,
      lessonId: ride.id,
      lessonDate: String(ride.lesson_date).slice(0, 10),
      departureTime: String(ride.start_time).slice(0, 5),
      dominantSegment: d.dominantSegment ?? 'urban',
      plannedTransferMin: d.plannedTransferMin ?? Number(ride.estimated_deadhead_min ?? 0),
      reportedExtraMin: extraMin,
      windowLabel: d.windowLabel ?? null,
      note: d.note ?? null,
    });

    return reply.code(201).send({
      ok: true,
      feedbackId: saved.id,
      reportedExtraMin: extraMin,
    });
  });
}
