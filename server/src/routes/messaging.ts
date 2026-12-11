import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { signShortNoticeOfferToken } from '../services/crypto.js';
import {
  minutesToTime,
  normalizePgTime,
  rangesOverlap,
  timeToMinutes,
} from '../services/dateUtils.js';
import { formatAddress } from '../services/distance.js';
import {
  evaluateInstructorDayFahrlg,
  loadSchoolFahrlgConfig,
} from '../services/fahrlgCompliance.js';
import { normalizeSupportedLanguage } from '../services/i18n.js';
import {
  enqueueShortNoticeOfferJob,
  triggerNotificationWorkerSoon,
} from '../services/notifications.js';
import {
  buildLocalizedMultiChannelTexts,
  confirmStudentChannelOptInByToken,
  confirmStudentChannelOptInDirect,
  dispatchMultiChannelNotification,
  getSchoolIntegrationsOverview,
  hashRecipientForLog,
  listSchoolNotificationLogs,
  loadSchoolIntegration,
  loadStudentMessagingPreferences,
  normalizePhoneToE164,
  optOutStudentChannel,
  processSmsWebhook,
  processWhatsAppWebhook,
  recordNotificationLog,
  requestStudentChannelOptIn,
  sendViaMetaWhatsAppCloud,
  sendViaSmsGateway,
  updateStudentMessagingCascade,
  upsertSchoolIntegration,
} from '../services/notificationDispatcher.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  ALL_RIDE_CATEGORIES,
  isRideActiveStatus,
  RIDE_CATEGORY_LABELS,
} from '../services/trainingRules.js';
import {
  loadHydratedSchoolStudents,
  loadInstructorProfile,
} from '../services/workspace.js';
import type {
  ExternalMessagingChannel,
  MessagingChannel,
  NotificationLogStatus,
  PlannableRideCategory,
  RideCategory,
} from '../types.js';

export async function registerMessagingRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');
  const schoolAdminGuard = requireRole('school_admin');
  const studentGuard = requireRole('student');

  app.get('/api/school/integrations/messaging', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const integrations = await getSchoolIntegrationsOverview(ctx.schoolId);
    return reply.send({ integrations });
  });

  app.put(
    '/api/school/integrations/messaging/:channel',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const rawChannel = String((request.params as { channel?: string }).channel ?? '');
      if (rawChannel !== 'whatsapp' && rawChannel !== 'sms') {
        return reply.code(400).send({ error: 'Ungültiger Messaging-Kanal.' });
      }
      const channel: ExternalMessagingChannel = rawChannel;

      const schema = z.object({
        provider: z.enum(['meta_whatsapp_cloud', 'seven_io', 'twilio_eu', 'sipgate']),
        isEnabled: z.boolean().default(false),
        clearCredentials: z.boolean().optional(),
        credentials: z
          .object({
            accessToken: z.string().max(1000).optional(),
            appSecret: z.string().max(500).optional(),
            webhookVerifyToken: z.string().max(500).optional(),
            apiKey: z.string().max(500).optional(),
            accountSid: z.string().max(500).optional(),
            authToken: z.string().max(500).optional(),
            tokenId: z.string().max(500).optional(),
            tokenSecret: z.string().max(500).optional(),
          })
          .optional(),
        config: z
          .object({
            apiVersion: z.string().max(40).optional(),
            phoneNumberId: z.string().max(120).optional(),
            wabaId: z.string().max(120).optional(),
            senderId: z.string().max(80).optional(),
            region: z.string().max(40).optional(),
            templateReminder24h: z.string().max(120).optional(),
            templateReminder2h: z.string().max(120).optional(),
            templateShortNotice: z.string().max(120).optional(),
            templateSlotSwap: z.string().max(120).optional(),
            templateDelayNotice: z.string().max(120).optional(),
            templateOptIn: z.string().max(120).optional(),
          })
          .optional(),
        monthlyMessageLimit: z.number().int().min(0).max(100000).optional(),
        monthlyCostLimitEur: z.number().min(0).max(100000).optional(),
        estimatedCostPerMessageEur: z.number().min(0).max(5).optional(),
      });

      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Integrationsdaten.',
        });
      }
      const d = parsed.data;
      if (channel === 'whatsapp' && d.provider !== 'meta_whatsapp_cloud') {
        return reply.code(400).send({
          error: 'Für WhatsApp muss der Provider „meta_whatsapp_cloud“ gewählt werden.',
        });
      }
      if (channel === 'sms' && d.provider === 'meta_whatsapp_cloud') {
        return reply.code(400).send({
          error: 'Für SMS muss ein EU-SMS-Provider (seven_io, twilio_eu oder sipgate) gewählt werden.',
        });
      }

      const integration = await upsertSchoolIntegration({
        schoolId: ctx.schoolId,
        channel,
        provider: d.provider,
        isEnabled: d.isEnabled,
        clearCredentials: d.clearCredentials,
        credentials: d.credentials,
        config: d.config,
        monthlyMessageLimit: d.monthlyMessageLimit,
        monthlyCostLimitEur: d.monthlyCostLimitEur,
        estimatedCostPerMessageEur: d.estimatedCostPerMessageEur,
      });

      await recordSecurityAuditEvent({
        eventType: 'SCHOOL_INTEGRATION_UPDATED',
        userId: ctx.authUser.id,
        email: ctx.authUser.email,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          channel,
          provider: d.provider,
          isEnabled: d.isEnabled,
          monthlyMessageLimit: integration.monthlyMessageLimit,
          monthlyCostLimitEur: integration.monthlyCostLimitEur,
        },
      });

      return reply.send({ ok: true, integration });
    },
  );

  app.post(
    '/api/school/integrations/messaging/:channel/test',
    { preHandler: schoolAdminGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply, {
        requireTargetInstructor: false,
      });
      if (!ctx) return;

      const rawChannel = String((request.params as { channel?: string }).channel ?? '');
      if (rawChannel !== 'whatsapp' && rawChannel !== 'sms') {
        return reply.code(400).send({ error: 'Ungültiger Messaging-Kanal.' });
      }
      const channel: ExternalMessagingChannel = rawChannel;

      const schema = z.object({
        toPhone: z.string().min(6).max(40),
        customText: z.string().max(400).optional(),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Bitte gültige Test-Telefonnummer angeben.' });
      }

      const toE164 = normalizePhoneToE164(parsed.data.toPhone);
      if (!toE164) {
        return reply.code(400).send({ error: 'Telefonnummer konnte nicht in E.164 normalisiert werden.' });
      }

      const loaded = await loadSchoolIntegration(ctx.schoolId, channel);
      if (!loaded.configured) {
        return reply.code(400).send({
          error: `Der Kanal ${channel === 'whatsapp' ? 'WhatsApp' : 'SMS'} ist noch nicht vollständig konfiguriert.`,
        });
      }

      const texts = buildLocalizedMultiChannelTexts(
        {
          eventType: 'test_message',
          language: 'de',
          studentName: 'Test-Empfänger',
          instructorName: ctx.authUser.fullName,
        },
        loaded.config,
      );

      const res =
        channel === 'whatsapp'
          ? await sendViaMetaWhatsAppCloud({
              schoolId: ctx.schoolId,
              channel: 'whatsapp',
              provider: loaded.provider,
              toE164,
              text: parsed.data.customText?.trim() || texts.smsText,
              templateName: texts.whatsappTemplateName,
              templateLanguage: 'de',
              templateParams: texts.whatsappTemplateParams,
              config: loaded.config,
              credentials: loaded.credentials,
            })
          : await sendViaSmsGateway({
              schoolId: ctx.schoolId,
              channel: 'sms',
              provider: loaded.provider,
              toE164,
              text: parsed.data.customText?.trim() || texts.smsText,
              templateLanguage: 'de',
              config: loaded.config,
              credentials: loaded.credentials,
            });

      await recordNotificationLog({
        schoolId: ctx.schoolId,
        userId: ctx.authUser.id,
        eventType: 'test_message',
        channel,
        provider: loaded.provider,
        status: res.ok ? 'sent' : 'failed',
        providerMessageId: res.providerMessageId,
        recipientHash: hashRecipientForLog(toE164),
        language: 'de',
        estimatedCostEur: res.ok ? loaded.estimatedCostPerMessageEur : 0,
        errorMessage: res.errorMessage ?? null,
      });

      if (!res.ok) {
        return reply.code(502).send({
          error: res.errorMessage || 'Testversand fehlgeschlagen.',
          providerMessageId: res.providerMessageId,
        });
      }

      return reply.send({
        ok: true,
        providerMessageId: res.providerMessageId,
      });
    },
  );

  app.get('/api/school/notification-logs', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const q = (request.query ?? {}) as {
      channel?: string;
      status?: string;
      limit?: string;
    };
    const channel =
      q.channel === 'whatsapp' || q.channel === 'sms' || q.channel === 'web_push' || q.channel === 'email'
        ? (q.channel as MessagingChannel)
        : null;
    const status =
      q.status &&
      ['queued', 'sent', 'delivered', 'read', 'failed', 'skipped_budget', 'skipped_opt_out'].includes(
        q.status,
      )
        ? (q.status as NotificationLogStatus)
        : null;
    const limit = q.limit ? Number(q.limit) : 60;

    const result = await listSchoolNotificationLogs(ctx.schoolId, {
      channel,
      status,
      limit: Number.isFinite(limit) ? limit : 60,
    });
    return reply.send(result);
  });

  app.post('/api/rides/:id/delay-notice', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply, {
      requireTargetInstructor: false,
    });
    if (!ctx) return;

    const { id } = request.params as { id?: string };
    if (!id || !z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Termin-ID.' });
    }

    const schema = z.object({
      delayMinutes: z.number().int().min(5).max(120).default(10),
      note: z.string().trim().max(240).optional().nullable(),
    });
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Verspätungsangabe (5–120 Min.).' });
    }
    const { delayMinutes, note } = parsed.data;

    const rideRes = await getPool().query(
      `SELECT r.id, r.school_id, r.instructor_id, r.student_id, r.category, r.lesson_topic,
              to_char(r.lesson_date, 'YYYY-MM-DD') AS lesson_date,
              r.start_time, r.end_time, r.duration_min, r.pickup_address, r.status,
              s.full_name AS student_name, s.preferred_language AS student_lang,
              i.full_name AS instructor_name
         FROM planned_rides r
         JOIN users s ON s.id = r.student_id
         JOIN users i ON i.id = r.instructor_id
        WHERE r.id = $1 AND r.school_id = $2
        LIMIT 1`,
      [id, ctx.schoolId],
    );
    const ride = rideRes.rows[0];
    if (!ride) {
      return reply.code(404).send({ error: 'Fahrstunde in dieser Fahrschule nicht gefunden.' });
    }
    if (
      ctx.authUser.role === 'instructor' &&
      String(ride.instructor_id) !== ctx.authUser.id
    ) {
      return reply.code(403).send({ error: 'Keine Berechtigung für diesen fremden Fahrtermin.' });
    }
    if (!isRideActiveStatus(String(ride.status) as import('../types.js').LessonStatus)) {
      return reply.code(400).send({
        error: 'Verspätungs-Info kann nur für aktive Termine gesendet werden.',
      });
    }

    const startTime = normalizePgTime(String(ride.start_time));
    const endTime = normalizePgTime(String(ride.end_time));
    const newExpectedStartTime = minutesToTime(timeToMinutes(startTime) + delayMinutes);
    const newExpectedEndTime = minutesToTime(timeToMinutes(endTime) + delayMinutes);
    const studentLang = normalizeSupportedLanguage(ride.student_lang);

    const dispatchRes = await dispatchMultiChannelNotification({
      schoolId: ctx.schoolId,
      studentId: String(ride.student_id),
      lessonId: String(ride.id),
      mode: 'cascade',
      scheduleCascadeFallback: false,
      skipEmailChannel: true,
      message: {
        eventType: 'delay_notice',
        language: studentLang,
        studentName: String(ride.student_name ?? 'Fahrschüler'),
        instructorName: String(ride.instructor_name ?? ctx.authUser.fullName),
        lessonDate: String(ride.lesson_date),
        startTime,
        endTime,
        delayMinutes,
        newExpectedStartTime,
        category: (ride.category as RideCategory) ?? 'regular',
        lessonTopic: ride.lesson_topic ? String(ride.lesson_topic) : null,
        pickupAddress: ride.pickup_address ? String(ride.pickup_address) : null,
        note: note ?? null,
      },
    });

    await recordSecurityAuditEvent({
      eventType: 'LESSON_DELAY_NOTICE_SENT',
      userId: ctx.authUser.id,
      email: ctx.authUser.email,
      ip: extractClientIp(request),
      details: {
        schoolId: ctx.schoolId,
        lessonId: String(ride.id),
        studentId: String(ride.student_id),
        delayMinutes,
        deliveredChannels: dispatchRes.deliveredChannels,
      },
    });

    return reply.send({
      ok: true,
      lessonId: String(ride.id),
      delayMinutes,
      newExpectedStartTime,
      newExpectedEndTime,
      deliveredChannels: dispatchRes.deliveredChannels,
      skippedChannels: dispatchRes.skippedChannels,
    });
  });

  app.post(
    '/api/rides/gap-fillers/broadcast-offers',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const instructorId = ctx.targetInstructorId!;

      const schema = z.object({
        studentIds: z.array(z.string().uuid()).min(1).max(5),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        vehicleId: z.string().uuid().nullable().optional(),
        secondaryVehicleId: z.string().uuid().nullable().optional(),
        category: z
          .enum(ALL_RIDE_CATEGORIES as ['regular', ...PlannableRideCategory[]])
          .default('regular'),
        lessonTopic: z.string().trim().max(250).nullable().optional(),
        filledCancelledRideId: z.string().uuid().nullable().optional(),
        customMessage: z.string().trim().max(400).nullable().optional(),
        sendEmailFallback: z.boolean().default(true),
      });

      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Broadcast-Angebotsdaten.',
        });
      }
      const d = parsed.data;
      if (d.endTime <= d.startTime) {
        return reply.code(400).send({ error: 'Endzeit muss nach Startzeit liegen.' });
      }

      const [hydrated, profile, fahrlgConfig] = await Promise.all([
        loadHydratedSchoolStudents(ctx.schoolId, instructorId),
        loadInstructorProfile(instructorId),
        loadSchoolFahrlgConfig(ctx.schoolId),
      ]);

      const startMin = timeToMinutes(d.startTime);
      const endMin = timeToMinutes(d.endTime);
      const durationMin = Math.max(15, endMin - startMin);
      const occupied = hydrated.schoolLessons.some(
        (l) =>
          l.instructorId === instructorId &&
          l.date === d.date &&
          isRideActiveStatus(l.status) &&
          rangesOverlap(startMin, endMin, timeToMinutes(l.startTime), timeToMinutes(l.endTime)),
      );
      if (occupied) {
        return reply.code(409).send({
          error: 'Dieser Zeitslot ist inzwischen bereits belegt.',
        });
      }

      const projectedDay = evaluateInstructorDayFahrlg({
        instructorId,
        date: d.date,
        rides: [
          ...hydrated.schoolLessons,
          {
            id: '__gap_broadcast__',
            instructorId,
            date: d.date,
            startTime: d.startTime,
            endTime: d.endTime,
            durationMin,
            category: d.category,
            status: 'confirmed',
          },
        ],
        config: fahrlgConfig,
      });
      if (projectedDay.limitExceeded && fahrlgConfig.fahrlgEnforcementMode === 'strict_block') {
        return reply.code(409).send({
          code: 'FAHRLG_DAILY_LIMIT_EXCEEDED',
          error:
            projectedDay.warnings[0] ||
            `Tageslimit (§ 28 FahrlG) von ${projectedDay.maxDailyPracticalMinutes} Min. wäre überschritten.`,
          fahrlg: projectedDay,
        });
      }

      const results: Array<{
        studentId: string;
        studentName: string;
        offerToken: string;
        deliveredChannels: MessagingChannel[];
        skippedChannels: Array<{ channel: MessagingChannel; reason: string }>;
      }> = [];

      const uniqueStudentIds = Array.from(new Set(d.studentIds)).slice(0, 5);
      for (const stuId of uniqueStudentIds) {
        const student = hydrated.students.find((s) => s.id === stuId);
        if (!student || !student.isActive || student.studentStatus !== 'active') continue;

        const vehicle = d.vehicleId
          ? hydrated.vehicles.find((v) => v.id === d.vehicleId) ?? null
          : null;
        const secondaryVehicle = d.secondaryVehicleId
          ? hydrated.vehicles.find((v) => v.id === d.secondaryVehicleId) ?? null
          : null;
        const vehicleLabel = vehicle
          ? `${vehicle.code} (${vehicle.label})${secondaryVehicle ? ` + ${secondaryVehicle.code}` : ''}`
          : student.nextLessonVehicle?.vehicleCode || 'Ausbildungsfahrzeug';

        const pickupAddress = formatAddress({
          street: student.homeStreet,
          postalCode: student.homePostalCode,
          city: student.homeCity,
        });
        const pickupLabel = `Wohnort ${student.fullName}`;

        const offerToken = signShortNoticeOfferToken({
          schoolId: ctx.schoolId,
          instructorId,
          studentId: student.id,
          date: d.date,
          startTime: d.startTime,
          endTime: d.endTime,
          durationMin,
          vehicleId: d.vehicleId ?? student.nextLessonVehicle?.vehicleId ?? null,
          secondaryVehicleId:
            d.secondaryVehicleId ?? student.nextLessonVehicle?.secondaryVehicleId ?? null,
          category: d.category,
          lessonTopic: d.lessonTopic?.trim() || null,
          pickupType: 'home',
          pickupLabel,
          pickupAddress,
          pickupLat: student.homeLat ?? null,
          pickupLng: student.homeLng ?? null,
          filledCancelledRideId: d.filledCancelledRideId ?? null,
        });

        const dispatchRes = await dispatchMultiChannelNotification({
          schoolId: ctx.schoolId,
          studentId: student.id,
          lessonId: d.filledCancelledRideId ?? null,
          mode: 'broadcast',
          message: {
            eventType: 'short_notice_offer',
            language: normalizeSupportedLanguage(student.preferredLanguage),
            studentName: student.fullName,
            instructorName: profile.fullName || 'Deine Fahrschule',
            lessonDate: d.date,
            startTime: d.startTime,
            endTime: d.endTime,
            durationMin,
            category: d.category,
            categoryLabel: RIDE_CATEGORY_LABELS[d.category] ?? 'Fahrstunde',
            lessonTopic: d.lessonTopic?.trim() || null,
            pickupAddress,
            offerToken,
            note: d.customMessage?.trim() || null,
          },
        });

        const deliveredChannels = [...dispatchRes.deliveredChannels];
        const cleanEmail = student.email?.trim().toLowerCase() || '';
        if (d.sendEmailFallback && cleanEmail && student.accountStatus === 'active') {
          await enqueueShortNoticeOfferJob({
            instructorId,
            studentId: student.id,
            recipientEmail: cleanEmail,
            studentName: student.fullName,
            instructorName: profile.fullName || 'Deine Fahrschule',
            lessonDate: d.date,
            startTime: d.startTime,
            endTime: d.endTime,
            durationMin,
            categoryLabel: RIDE_CATEGORY_LABELS[d.category] ?? 'Fahrstunde',
            lessonTopic: d.lessonTopic?.trim() || null,
            vehicleLabel,
            pickupAddress,
            customMessage: d.customMessage?.trim() || null,
            offerToken,
            filledCancelledRideId: d.filledCancelledRideId ?? null,
          }).catch(() => {});
          deliveredChannels.push('email');
        }

        results.push({
          studentId: student.id,
          studentName: student.fullName,
          offerToken,
          deliveredChannels,
          skippedChannels: dispatchRes.skippedChannels,
        });
      }

      if (d.sendEmailFallback) {
        triggerNotificationWorkerSoon();
      }

      await recordSecurityAuditEvent({
        eventType: 'STANDBY_MULTICHANNEL_DISPATCHED',
        userId: ctx.authUser.id,
        email: ctx.authUser.email,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          lessonDate: d.date,
          startTime: d.startTime,
          endTime: d.endTime,
          candidatesRequested: uniqueStudentIds.length,
          dispatchedCount: results.filter((r) => r.deliveredChannels.length > 0).length,
        },
      });

      return reply.send({
        ok: true,
        totalRequested: uniqueStudentIds.length,
        dispatchedCount: results.filter((r) => r.deliveredChannels.length > 0).length,
        results,
      });
    },
  );

  // Student self-service messaging preferences & GDPR Double-Opt-In / Opt-Out
  app.get(
    '/api/student/messaging-preferences',
    { preHandler: studentGuard },
    async (request) => {
      const preferences = await loadStudentMessagingPreferences(request.authUser!.id);
      return { preferences };
    },
  );

  app.patch(
    '/api/student/messaging-preferences',
    { preHandler: studentGuard },
    async (request, reply) => {
      const schema = z.object({
        notificationChannelCascade: z
          .array(z.enum(['web_push', 'whatsapp', 'sms', 'email']))
          .min(1)
          .max(4)
          .optional(),
        notificationCascadeFallbackMinutes: z.number().int().min(5).max(180).optional(),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Kanal-Priorität.' });
      }
      const preferences = await updateStudentMessagingCascade(
        request.authUser!.id,
        parsed.data,
      );
      return reply.send({ ok: true, preferences });
    },
  );

  app.post(
    '/api/student/messaging-opt-in/:channel/request',
    { preHandler: studentGuard },
    async (request, reply) => {
      const rawChannel = String((request.params as { channel?: string }).channel ?? '');
      if (rawChannel !== 'whatsapp' && rawChannel !== 'sms') {
        return reply.code(400).send({ error: 'Ungültiger Kanal.' });
      }
      const userRes = await getPool().query(
        'SELECT school_id FROM users WHERE id = $1 LIMIT 1',
        [request.authUser!.id],
      );
      const schoolId = String(userRes.rows[0]?.school_id ?? '');
      if (!schoolId) {
        return reply.code(404).send({ error: 'Fahrschule nicht gefunden.' });
      }

      const outcome = await requestStudentChannelOptIn({
        studentId: request.authUser!.id,
        schoolId,
        channel: rawChannel,
        ip: extractClientIp(request),
      });
      if (!outcome.ok && outcome.status === 'none') {
        return reply.code(400).send({ error: outcome.error || 'Opt-In konnte nicht angefordert werden.' });
      }
      const preferences = await loadStudentMessagingPreferences(request.authUser!.id);
      return reply.send({ ...outcome, preferences });
    },
  );

  app.post(
    '/api/student/messaging-opt-in/:channel/confirm',
    { preHandler: studentGuard },
    async (request, reply) => {
      const rawChannel = String((request.params as { channel?: string }).channel ?? '');
      if (rawChannel !== 'whatsapp' && rawChannel !== 'sms') {
        return reply.code(400).send({ error: 'Ungültiger Kanal.' });
      }
      const preferences = await confirmStudentChannelOptInDirect(
        request.authUser!.id,
        rawChannel,
        extractClientIp(request),
      );
      return reply.send({ ok: true, preferences });
    },
  );

  app.post(
    '/api/student/messaging-opt-out/:channel',
    { preHandler: studentGuard },
    async (request, reply) => {
      const rawChannel = String((request.params as { channel?: string }).channel ?? '');
      if (rawChannel !== 'whatsapp' && rawChannel !== 'sms') {
        return reply.code(400).send({ error: 'Ungültiger Kanal.' });
      }
      const preferences = await optOutStudentChannel(
        request.authUser!.id,
        rawChannel,
        'student_portal_stop',
        extractClientIp(request),
      );
      return reply.send({ ok: true, preferences });
    },
  );

  app.post('/api/public/messaging/confirm-opt-in', async (request, reply) => {
    const schema = z.object({ token: z.string().min(10).max(200) });
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültiger Bestätigungs-Token.' });
    }
    const outcome = await confirmStudentChannelOptInByToken(
      parsed.data.token,
      extractClientIp(request),
    );
    if (!outcome.ok) {
      return reply.code(404).send({ error: 'Bestätigungslink ungültig oder abgelaufen.' });
    }
    return reply.send(outcome);
  });

  // Webhooks (Meta WhatsApp Cloud API & EU SMS Gateways)
  app.get('/api/webhooks/messaging/:schoolId/whatsapp', async (request, reply) => {
    const { schoolId } = request.params as { schoolId?: string };
    if (!schoolId || !z.string().uuid().safeParse(schoolId).success) {
      return reply.code(400).send({ error: 'Invalid schoolId' });
    }
    const q = (request.query ?? {}) as Record<string, string | undefined>;
    const mode = q['hub.mode'];
    const verifyToken = q['hub.verify_token'];
    const challenge = q['hub.challenge'];

    const integration = await loadSchoolIntegration(schoolId, 'whatsapp');
    const expectedToken = integration.credentials.webhookVerifyToken?.trim();
    if (mode === 'subscribe' && expectedToken && verifyToken === expectedToken) {
      return reply.type('text/plain').send(challenge ?? '');
    }
    return reply.code(403).send({ error: 'Webhook verification failed' });
  });

  app.post('/api/webhooks/messaging/:schoolId/whatsapp', async (request, reply) => {
    const { schoolId } = request.params as { schoolId?: string };
    if (!schoolId || !z.string().uuid().safeParse(schoolId).success) {
      return reply.code(400).send({ error: 'Invalid schoolId' });
    }
    const summary = await processWhatsAppWebhook(schoolId, request.body);
    return reply.send({ ok: true, ...summary });
  });

  app.post('/api/webhooks/messaging/:schoolId/sms', async (request, reply) => {
    const { schoolId } = request.params as { schoolId?: string };
    if (!schoolId || !z.string().uuid().safeParse(schoolId).success) {
      return reply.code(400).send({ error: 'Invalid schoolId' });
    }
    const body =
      request.body && typeof request.body === 'object'
        ? (request.body as Record<string, unknown>)
        : {};
    const summary = await processSmsWebhook(schoolId, body);
    return reply.send({ ok: true, ...summary });
  });
}
