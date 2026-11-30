import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyInstance } from 'fastify';
import { checkDatabaseHealth } from './db.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerInstructorRoutes } from './routes/instructor.js';
import { registerStudentRoutes } from './routes/student.js';

function getAllowedCorsOrigins(): Set<string> {
  const defaults = [
    'https://instructorroutepilot.vs-net.uk',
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
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['Retry-After'],
    credentials: false,
  });

  app.get('/health', async (_request, reply) => {
    const dbOk = await checkDatabaseHealth();
    const payload = {
      ok: dbOk,
      service: 'instructorroutepilot-api',
      version: '1.3.0',
      db: dbOk ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    };
    return reply.code(dbOk ? 200 : 503).send(payload);
  });

  await registerAuthRoutes(app);
  await registerAdminRoutes(app);
  await registerInstructorRoutes(app);
  await registerStudentRoutes(app);

  return app;
}
