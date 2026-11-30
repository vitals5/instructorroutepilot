import type { FastifyInstance } from 'fastify';
import { createReadStream } from 'node:fs';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { extractClientIp } from '../services/rateLimit.js';
import {
  createServerBackup,
  deleteBackupById,
  getBackupConfig,
  getBackupMetadataById,
  getCurrentAppVersion,
  getCurrentMigrations,
  getDiskSpaceInfo,
  isBackupOperationInProgress,
  listBackups,
  resolveBackupFilePath,
  restoreBackupById,
  saveUploadedBackupFile,
  updateBackupConfig,
  verifyBackupById,
} from '../services/backups.js';
import { getMaintenanceState } from '../services/maintenance.js';

const updateConfigSchema = z.object({
  enabled: z.boolean(),
  intervalHours: z
    .number()
    .int()
    .refine((v) => v === 0 || (v >= 1 && v <= 168), {
      message: 'Intervall muss 0 (manuell) oder 1–168 Stunden betragen.',
    }),
  retentionCount: z.number().int().min(1).max(100),
});

const createBackupSchema = z.object({
  note: z.string().max(250).optional(),
});

const restoreBodySchema = z.object({
  confirmText: z.string(),
  allowSchemaMismatch: z.boolean().optional(),
});

function errorStatusForBackup(err: unknown): number {
  const msg = err instanceof Error ? err.message : '';
  if (msg.includes('läuft bereits')) return 409;
  if (msg.includes('nicht gefunden')) return 404;
  if (msg.includes('Ungültig') || msg.includes('SHA-256') || msg.includes('neuere Datenbank')) {
    return 400;
  }
  return 500;
}

export async function registerAdminBackupRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requireRole('admin');

  app.get('/api/admin/backups', { preHandler: adminGuard }, async () => {
    const [config, backups] = await Promise.all([getBackupConfig(), listBackups()]);
    const disk = getDiskSpaceInfo(backups);
    const currentMigrations = getCurrentMigrations();
    return {
      config,
      backups,
      disk,
      maintenance: getMaintenanceState(),
      currentAppVersion: getCurrentAppVersion(),
      currentMigrations,
      currentLatestMigration: currentMigrations[currentMigrations.length - 1] ?? null,
    };
  });

  app.get('/api/admin/backups/status', { preHandler: adminGuard }, async () => {
    return {
      maintenance: getMaintenanceState(),
      operationInProgress: isBackupOperationInProgress(),
    };
  });

  app.put('/api/admin/backups/config', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = updateConfigSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Backup-Konfiguration.',
      });
    }
    const config = await updateBackupConfig(parsed.data, request.authUser!.id);
    return reply.send({ config });
  });

  app.post('/api/admin/backups', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = createBackupSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Notiz.' });
    }
    try {
      const created = await createServerBackup({
        trigger: 'manual',
        note: parsed.data.note,
        adminUserId: request.authUser!.id,
      });
      const backups = await listBackups();
      const backup = backups.find((b) => b.id === created.id) ?? {
        ...created,
        schemaCompatibility: {
          status: 'compatible' as const,
          pendingMigrations: [],
          unknownMigrations: [],
        },
      };
      return reply.code(201).send({
        backup,
        backups,
        disk: getDiskSpaceInfo(backups),
      });
    } catch (err) {
      return reply.code(errorStatusForBackup(err)).send({
        error: err instanceof Error ? err.message : 'Backup fehlgeschlagen.',
      });
    }
  });

  app.post(
    '/api/admin/backups/download-now',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = createBackupSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Notiz.' });
      }
      try {
        const created = await createServerBackup({
          trigger: 'manual',
          note: parsed.data.note || 'Manueller Sofort-Download (Off-Site)',
          adminUserId: request.authUser!.id,
        });
        const { filename, fullPath } = resolveBackupFilePath(created.filename);
        return reply
          .header('Content-Type', 'application/octet-stream')
          .header('Content-Disposition', `attachment; filename="${filename}"`)
          .header('X-Backup-Sha256', created.sha256)
          .header('X-Backup-App-Version', created.appVersion)
          .header('X-Backup-Latest-Migration', created.latestMigration ?? '')
          .send(createReadStream(fullPath));
      } catch (err) {
        return reply.code(errorStatusForBackup(err)).send({
          error: err instanceof Error ? err.message : 'Download-Backup fehlgeschlagen.',
        });
      }
    },
  );

  app.get('/api/admin/backups/:id/download', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const { filename, fullPath } = resolveBackupFilePath(id);
      const meta = await getBackupMetadataById(id);
      return reply
        .header('Content-Type', 'application/octet-stream')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Backup-Sha256', meta.sha256)
        .header('X-Backup-App-Version', meta.appVersion)
        .header('X-Backup-Latest-Migration', meta.latestMigration ?? '')
        .send(createReadStream(fullPath));
    } catch (err) {
      return reply.code(errorStatusForBackup(err)).send({
        error: err instanceof Error ? err.message : 'Download fehlgeschlagen.',
      });
    }
  });

  app.post('/api/admin/backups/:id/verify', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const result = await verifyBackupById(id, request.authUser!.id);
      return reply.send(result);
    } catch (err) {
      return reply.code(errorStatusForBackup(err)).send({
        error: err instanceof Error ? err.message : 'Integritätsprüfung fehlgeschlagen.',
      });
    }
  });

  app.post('/api/admin/backups/:id/restore', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = restoreBodySchema.safeParse(request.body);
    if (!parsed.success || parsed.data.confirmText.trim() !== 'RESTORE') {
      return reply.code(400).send({
        error: 'Bitte den Restore ausdrücklich mit "RESTORE" bestätigen.',
      });
    }
    try {
      const res = await restoreBackupById({
        id,
        allowSchemaMismatch: parsed.data.allowSchemaMismatch,
        adminUserId: request.authUser!.id,
        clientIp: extractClientIp(request),
      });
      return reply.send(res);
    } catch (err) {
      return reply.code(errorStatusForBackup(err)).send({
        error: err instanceof Error ? err.message : 'Wiederherstellung fehlgeschlagen.',
      });
    }
  });

  app.post(
    '/api/admin/backups/upload-restore',
    { preHandler: adminGuard, bodyLimit: 50 * 1024 * 1024 },
    async (request, reply) => {
      const confirmHeader = request.headers['x-confirm-restore'];
      if (confirmHeader !== 'RESTORE') {
        return reply.code(400).send({
          error: 'Bitte den Upload-Restore mit Header X-Confirm-Restore: RESTORE bestätigen.',
        });
      }

      const rawFilename =
        typeof request.headers['x-backup-filename'] === 'string'
          ? request.headers['x-backup-filename']
          : 'upload.dump';
      const expectedSha =
        typeof request.headers['x-backup-sha256'] === 'string'
          ? request.headers['x-backup-sha256']
          : undefined;
      const noteHeader =
        typeof request.headers['x-backup-note'] === 'string'
          ? request.headers['x-backup-note']
          : undefined;
      const allowMismatch = request.headers['x-allow-schema-mismatch'] === 'true';

      if (!Buffer.isBuffer(request.body) || request.body.length === 0) {
        return reply.code(400).send({
          error: 'Bitte die Backup-Datei als Binärdaten (application/octet-stream) hochladen.',
        });
      }

      try {
        const uploaded = await saveUploadedBackupFile({
          originalFilename: rawFilename,
          buffer: request.body,
          expectedSha256: expectedSha,
          note: noteHeader,
        });
        const res = await restoreBackupById({
          id: uploaded.id,
          allowSchemaMismatch: allowMismatch,
          adminUserId: request.authUser!.id,
          clientIp: extractClientIp(request),
        });
        return reply.send(res);
      } catch (err) {
        return reply.code(errorStatusForBackup(err)).send({
          error: err instanceof Error ? err.message : 'Upload-Restore fehlgeschlagen.',
        });
      }
    },
  );

  app.delete('/api/admin/backups/:id', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await deleteBackupById(id, request.authUser!.id);
      const backups = await listBackups();
      return reply.send({
        ok: true,
        backups,
        disk: getDiskSpaceInfo(backups),
      });
    } catch (err) {
      return reply.code(errorStatusForBackup(err)).send({
        error: err instanceof Error ? err.message : 'Backup konnte nicht gelöscht werden.',
      });
    }
  });
}
