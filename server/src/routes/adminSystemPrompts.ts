import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { extractClientIp } from '../services/rateLimit.js';
import { AI_SYSTEM_PROMPT_MAX_LENGTH } from '../services/promptBuilder.js';
import {
  DEFAULT_PROMPT_KEY,
  SystemPromptError,
  activateSystemPromptVersion,
  computePromptDiffStats,
  createAndActivateSystemPromptVersion,
  exportSystemPromptVersions,
  getSystemPromptVersionById,
  importSystemPromptVersions,
  listSystemPromptOverview,
  proposeSystemPromptEdit,
  repairSystemPromptDraft,
  resetSystemPromptToFactoryDefault,
  runSystemPromptSandboxTest,
  updateMetaPromptModelConfig,
  validateSystemPromptDraft,
} from '../services/systemPrompts.js';

const listQuerySchema = z.object({
  promptKey: z.string().max(80).optional(),
  search: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  offset: z.coerce.number().int().min(0).max(50_000).optional().default(0),
});

const updateConfigSchema = z.object({
  metaPromptModel: z.string().max(200),
});

const proposeEditSchema = z.object({
  promptKey: z.string().max(80).optional(),
  instruction: z.string().min(3).max(4000),
  basePromptText: z.string().max(AI_SYSTEM_PROMPT_MAX_LENGTH).optional(),
  modelOverride: z.string().max(200).optional(),
});

const repairDraftSchema = z.object({
  promptKey: z.string().max(80).optional(),
  basePromptText: z.string().max(AI_SYSTEM_PROMPT_MAX_LENGTH).optional(),
  draftPromptText: z.string().min(1).max(AI_SYSTEM_PROMPT_MAX_LENGTH + 5000),
  changeInstruction: z.string().max(1000).optional(),
  modelOverride: z.string().max(200).optional(),
});

const validateDraftSchema = z.object({
  promptText: z.string().max(AI_SYSTEM_PROMPT_MAX_LENGTH + 5000),
  baselineText: z.string().max(AI_SYSTEM_PROMPT_MAX_LENGTH + 5000).optional(),
});

const createVersionSchema = z.object({
  promptKey: z.string().max(80).optional(),
  promptText: z.string().min(1).max(AI_SYSTEM_PROMPT_MAX_LENGTH + 5000),
  changeInstruction: z.string().max(500).optional(),
});

const activateSchema = z.object({
  mode: z.enum(['switch', 'clone_new']).optional().default('switch'),
  changeInstruction: z.string().max(500).optional(),
});

const resetDefaultSchema = z.object({
  promptKey: z.string().max(80).optional(),
  mode: z.enum(['switch', 'clone_new']).optional().default('switch'),
});

const sandboxSchema = z.object({
  promptText: z.string().min(10).max(AI_SYSTEM_PROMPT_MAX_LENGTH + 5000),
  modelOverride: z.string().max(200).optional(),
});

const importSchema = z.union([
  z.object({
    promptKey: z.string().max(80).optional(),
    promptText: z.string().min(1).max(AI_SYSTEM_PROMPT_MAX_LENGTH + 5000),
    changeInstruction: z.string().max(500).optional(),
    activateLatest: z.boolean().optional(),
  }),
  z.object({
    promptKey: z.string().max(80).optional(),
    versions: z
      .array(
        z.object({
          promptText: z.string().min(1).max(AI_SYSTEM_PROMPT_MAX_LENGTH + 5000),
          changeInstruction: z.string().max(500).optional(),
        }),
      )
      .min(1)
      .max(50),
    activateLatest: z.boolean().optional(),
  }),
]);

function handleSystemPromptError(reply: FastifyReply, err: unknown, fallbackMsg: string) {
  if (err instanceof SystemPromptError) {
    return reply.code(err.statusCode).send({
      error: err.message,
      code: err.code,
      ...(err.validation ? { validation: err.validation } : {}),
    });
  }
  const status =
    typeof (err as { statusCode?: number; status?: number })?.statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : typeof (err as { status?: number })?.status === 'number' &&
          (err as { status: number }).status >= 400
        ? (err as { status: number }).status
        : 500;
  return reply.code(status).send({
    error: err instanceof Error ? err.message : fallbackMsg,
  });
}

export async function registerAdminSystemPromptRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requireRole('admin', 'platform_admin');

  app.get('/api/admin/system-prompts', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Such- oder Paginierungsparameter.' });
    }
    try {
      const overview = await listSystemPromptOverview(parsed.data);
      return reply.send(overview);
    } catch (err) {
      return handleSystemPromptError(reply, err, 'System-Prompts konnten nicht geladen werden.');
    }
  });

  app.get(
    '/api/admin/system-prompts/export',
    { preHandler: adminGuard },
    async (request, reply) => {
      const promptKeyRaw = (request.query as { promptKey?: string } | undefined)?.promptKey;
      try {
        const bundle = await exportSystemPromptVersions(promptKeyRaw);
        const dateStamp = new Date().toISOString().slice(0, 10);
        return reply
          .header('Content-Type', 'application/json; charset=utf-8')
          .header(
            'Content-Disposition',
            `attachment; filename="routepilot-system-prompts-${bundle.promptKey}-${dateStamp}.json"`,
          )
          .send(bundle);
      } catch (err) {
        return handleSystemPromptError(reply, err, 'Export fehlgeschlagen.');
      }
    },
  );

  app.post(
    '/api/admin/system-prompts/import',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = importSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültiges JSON-Importformat.',
        });
      }
      const data = parsed.data;
      const items =
        'versions' in data
          ? data.versions
          : [{ promptText: data.promptText, changeInstruction: data.changeInstruction }];

      try {
        const res = await importSystemPromptVersions({
          promptKey: data.promptKey,
          items,
          activateLatest: data.activateLatest,
          adminUserId: request.authUser!.id,
          ip: extractClientIp(request),
        });
        return reply.code(201).send(res);
      } catch (err) {
        return handleSystemPromptError(reply, err, 'Import fehlgeschlagen.');
      }
    },
  );

  app.put(
    '/api/admin/system-prompts/config',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = updateConfigSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Meta-Prompt-Modellkonfiguration.' });
      }
      try {
        const res = await updateMetaPromptModelConfig({
          metaPromptModel: parsed.data.metaPromptModel,
          adminUserId: request.authUser!.id,
          ip: extractClientIp(request),
        });
        return reply.send(res);
      } catch (err) {
        return handleSystemPromptError(reply, err, 'Konfiguration konnte nicht gespeichert werden.');
      }
    },
  );

  app.post(
    '/api/admin/system-prompts/propose-edit',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = proposeEditSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Änderungsanweisung.',
        });
      }
      try {
        const proposal = await proposeSystemPromptEdit({
          ...parsed.data,
          adminUserId: request.authUser!.id,
        });
        return reply.send(proposal);
      } catch (err) {
        return handleSystemPromptError(reply, err, 'KI-Änderungsvorschlag fehlgeschlagen.');
      }
    },
  );

  app.post(
    '/api/admin/system-prompts/repair-draft',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = repairDraftSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Reparaturanfrage.',
        });
      }
      try {
        const repaired = await repairSystemPromptDraft({
          ...parsed.data,
          adminUserId: request.authUser!.id,
        });
        return reply.send(repaired);
      } catch (err) {
        return handleSystemPromptError(reply, err, 'Reparatur fehlgeschlagen.');
      }
    },
  );

  app.post(
    '/api/admin/system-prompts/validate',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = validateDraftSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Prüfdaten.' });
      }
      let baseline = parsed.data.baselineText;
      if (!baseline) {
        const overview = await listSystemPromptOverview({ promptKey: DEFAULT_PROMPT_KEY, limit: 1 });
        baseline = overview.activeVersion.promptText;
      }
      const validation = validateSystemPromptDraft(parsed.data.promptText, baseline);
      const diffStats = computePromptDiffStats(baseline, parsed.data.promptText);
      return reply.send({ validation, diffStats });
    },
  );

  app.post(
    '/api/admin/system-prompts/sandbox-test',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = sandboxSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Sandbox-Testparameter.',
        });
      }
      try {
        const result = await runSystemPromptSandboxTest({
          promptText: parsed.data.promptText,
          modelOverride: parsed.data.modelOverride,
          adminUserId: request.authUser!.id,
          ip: extractClientIp(request),
        });
        return reply.send(result);
      } catch (err) {
        return handleSystemPromptError(reply, err, 'Sandbox-Testlauf fehlgeschlagen.');
      }
    },
  );

  app.post(
    '/api/admin/system-prompts/reset-default',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = resetDefaultSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Reset-Parameter.' });
      }
      try {
        const res = await resetSystemPromptToFactoryDefault({
          promptKey: parsed.data.promptKey,
          mode: parsed.data.mode,
          adminUserId: request.authUser!.id,
          ip: extractClientIp(request),
        });
        return reply.send(res);
      } catch (err) {
        return handleSystemPromptError(reply, err, 'Reset auf System-Standard fehlgeschlagen.');
      }
    },
  );

  app.get(
    '/api/admin/system-prompts/:id',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Versions-ID.' });
      }
      try {
        const version = await getSystemPromptVersionById(id);
        return reply.send({ version });
      } catch (err) {
        return handleSystemPromptError(reply, err, 'Version nicht gefunden.');
      }
    },
  );

  app.post('/api/admin/system-prompts', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = createVersionSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Prompt-Daten.',
      });
    }
    try {
      const res = await createAndActivateSystemPromptVersion({
        ...parsed.data,
        adminUserId: request.authUser!.id,
        ip: extractClientIp(request),
      });
      return reply.code(201).send(res);
    } catch (err) {
      return handleSystemPromptError(
        reply,
        err,
        'Neue System-Prompt-Version konnte nicht gespeichert werden.',
      );
    }
  });

  app.post(
    '/api/admin/system-prompts/:id/activate',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Versions-ID.' });
      }
      const parsed = activateSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Aktivierungs-Parameter.' });
      }
      try {
        const res = await activateSystemPromptVersion({
          id,
          mode: parsed.data.mode,
          changeInstruction: parsed.data.changeInstruction,
          adminUserId: request.authUser!.id,
          ip: extractClientIp(request),
        });
        return reply.send(res);
      } catch (err) {
        return handleSystemPromptError(reply, err, 'Rollback fehlgeschlagen.');
      }
    },
  );
}
