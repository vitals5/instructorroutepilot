import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyInstance } from 'fastify';
import { checkDatabaseHealth } from './db.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAdminBackupRoutes } from './routes/adminBackups.js';
import { registerAdminSystemPromptRoutes } from './routes/adminSystemPrompts.js';
import { registerAiPlanningRoutes } from './routes/aiPlanning.js';
import { registerAiPlanningBatchRoutes } from './routes/aiPlanningBatches.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAvailabilityReminderRoutes } from './routes/availabilityReminders.js';
import { registerBillingSyncRoutes } from './routes/billingSync.js';
import { registerCalendarFeedRoutes } from './routes/calendarFeed.js';
import { registerCompetencyRoutes } from './routes/competencies.js';
import { registerExamSessionRoutes } from './routes/examSessions.js';
import { registerInstructorRoutes } from './routes/instructor.js';
import { registerInstructorAbsenceRoutes } from './routes/instructorAbsence.js';
import { registerIntensivePeriodRoutes } from './routes/intensivePeriods.js';
import { registerLegalRoutes } from './routes/legal.js';
import { registerLocationRoutes } from './routes/locations.js';
import { registerMessagingRoutes } from './routes/messaging.js';
import { registerPushRoutes } from './routes/push.js';
import { registerReportRoutes } from './routes/reports.js';
import { registerRideBuddyRoutes } from './routes/rideBuddies.js';
import { registerRidePublishRoutes } from './routes/ridePublish.js';
import { registerRideSeriesRoutes } from './routes/rideSeries.js';
import { registerScheduleTimeBlockRoutes } from './routes/scheduleTimeBlocks.js';
import { registerSchoolRoutes } from './routes/school.js';
import { registerSlotFinderRoutes } from './routes/slotFinder.js';
import { registerSlotRequestRoutes } from './routes/slotRequests.js';
import { registerSlotSwapRoutes } from './routes/slotSwap.js';
import { registerStudentRoutes } from './routes/student.js';
import { registerStudentImportRoutes } from './routes/studentImport.js';
import { registerTrafficProfileRoutes } from './routes/trafficProfiles.js';
import { registerTrainingProofRoutes } from './routes/trainingProof.js';
import { registerVehicleAvailabilityRoutes } from './routes/vehicleAvailability.js';
import { registerVehicleBlockerRoutes } from './routes/vehicleBlockers.js';
import { registerVehicleLocationRoutes } from './routes/vehicleLocations.js';
import { registerWeeklyBriefingRoutes } from './routes/weeklyBriefing.js';
import { getMaintenanceState } from './services/maintenance.js';

export const APP_VERSION = '2.21.0';

function getAllowedCorsOrigins(): Set<string> {
  const defaults = [
    'https://instructorroutepilot.vs-net.uk',
    'https://fahrschulen-routepilot.vs-net.uk',
    'https://vitals5.github.io',
    'http://localhost',
    'http://127.0.0.1',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
  ];
  const extra = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set([...defaults, ...extra]);
}

export async function createApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'no-referrer' },
    hsts: { maxAge: 31_536_000, includeSubDomains: true },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  // Allow empty request bodies even when a client sends Content-Type: application/json (e.g. DELETE)
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_req, body, done) => {
      const text = typeof body === 'string' ? body.trim() : '';
      if (!text) {
        done(null, undefined);
        return;
      }
      try {
        done(null, JSON.parse(text));
      } catch (err) {
        const parseErr = err instanceof Error ? err : new Error('Ungültiges JSON');
        (parseErr as Error & { statusCode?: number }).statusCode = 400;
        done(parseErr, undefined);
      }
    },
  );

  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: 50 * 1024 * 1024 },
    (_req, body, done) => done(null, body),
  );

  const allowedOrigins = getAllowedCorsOrigins();

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (origin === 'null') {
        if (process.env.ALLOW_NULL_ORIGIN === 'true') {
          callback(null, true);
          return;
        }
        const err = new Error('Origin nicht erlaubt') as Error & { statusCode?: number };
        err.statusCode = 403;
        callback(err, false);
        return;
      }
      if (origin.startsWith('file://') || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      const err = new Error('Origin nicht erlaubt') as Error & { statusCode?: number };
      err.statusCode = 403;
      callback(err, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Target-Instructor-Id',
      'X-Backup-Filename',
      'X-Backup-Sha256',
      'X-Confirm-Restore',
      'X-Backup-Note',
      'X-Allow-Schema-Mismatch',
      'X-Import-Filename',
    ],
    exposedHeaders: [
      'Retry-After',
      'Content-Disposition',
      'X-Backup-Sha256',
      'X-Backup-App-Version',
      'X-Backup-Latest-Migration',
    ],
    credentials: false,
  });

  app.addHook('onRequest', async (request, reply) => {
    const maintenance = getMaintenanceState();
    if (!maintenance.active) return;

    if (request.method === 'OPTIONS') return;
    const path = (request.url || '').split('?')[0];
    if (
      request.method === 'GET' &&
      (path === '/health' ||
        path === '/api/admin/backups' ||
        path === '/api/admin/backups/status')
    ) {
      return;
    }

    return reply
      .code(503)
      .header('Retry-After', '10')
      .send({
        error: 'MAINTENANCE_MODE',
        message:
          'Wartungsmodus aktiv: Datenbank-Wiederherstellung läuft. Bitte in wenigen Sekunden erneut versuchen.',
        maintenance,
      });
  });

  app.get('/health', async (_request, reply) => {
    const maintenance = getMaintenanceState();
    const dbOk = await checkDatabaseHealth();
    const ok = dbOk || maintenance.active;
    const payload = {
      ok,
      service: 'instructorroutepilot-api',
      version: APP_VERSION,
      db: dbOk ? 'connected' : maintenance.active ? 'maintenance' : 'disconnected',
      maintenance: maintenance.active,
      maintenanceReason: maintenance.active ? maintenance.reason : null,
      timestamp: new Date().toISOString(),
    };
    return reply.code(ok ? 200 : 503).send(payload);
  });

  await registerAuthRoutes(app);
  await registerLegalRoutes(app);
  await registerAdminRoutes(app);
  await registerAdminBackupRoutes(app);
  await registerAdminSystemPromptRoutes(app);
  await registerInstructorRoutes(app);
  await registerInstructorAbsenceRoutes(app);
  await registerLocationRoutes(app);
  await registerMessagingRoutes(app);
  await registerSchoolRoutes(app);
  await registerStudentRoutes(app);
  await registerStudentImportRoutes(app);
  await registerTrafficProfileRoutes(app);
  await registerAiPlanningRoutes(app);
  await registerAiPlanningBatchRoutes(app);
  await registerBillingSyncRoutes(app);
  await registerCalendarFeedRoutes(app);
  await registerCompetencyRoutes(app);
  await registerExamSessionRoutes(app);
  await registerVehicleBlockerRoutes(app);
  await registerPushRoutes(app);
  await registerAvailabilityReminderRoutes(app);
  await registerIntensivePeriodRoutes(app);
  await registerReportRoutes(app);
  await registerRideBuddyRoutes(app);
  await registerRidePublishRoutes(app);
  await registerRideSeriesRoutes(app);
  await registerScheduleTimeBlockRoutes(app);
  await registerTrainingProofRoutes(app);
  await registerVehicleAvailabilityRoutes(app);
  await registerVehicleLocationRoutes(app);
  await registerSlotFinderRoutes(app);
  await registerSlotRequestRoutes(app);
  await registerSlotSwapRoutes(app);
  await registerWeeklyBriefingRoutes(app);

  return app;
}
