import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  ALL_IMPORT_TARGET_FIELDS,
  buildSyntheticColumnProfiles,
  inferColumnMappingHeuristically,
  suggestColumnMappingWithAi,
} from '../services/csvAiMapper.js';
import {
  type CsvImportSession,
  createImportSession,
  deleteImportSession,
  getImportSession,
  reparseImportSession,
} from '../services/csvImportSessions.js';
import { triggerStudentGeocodingWorkerSoon } from '../services/geocodingWorker.js';
import { extractClientIp } from '../services/rateLimit.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  MAX_IMPORT_FILE_BYTES,
  type SupportedDelimiter,
  buildSampleStudentCsv,
} from '../services/spreadsheetParser.js';
import {
  StudentImportError,
  deleteCsvMappingTemplate,
  executeStudentImport,
  listCsvMappingTemplates,
  listImportBatches,
  previewStudentImport,
  rollbackImportBatch,
} from '../services/studentImport.js';
import { ALL_LICENSE_CLASSES } from '../services/trainingRules.js';
import { loadInstructorWorkRules } from '../services/workspace.js';
import type {
  CsvMappingConfig,
  CsvUploadSessionResponseDto,
  LicenseClass,
  MaxBlockUnits,
} from '../types.js';

const licenseClassEnum = z.enum(ALL_LICENSE_CLASSES as ['B', ...LicenseClass[]]);

const mappingRuleSchema = z.object({
  sourceColumnIndex: z.number().int().min(0).max(200),
  sourceHeader: z.string().max(200),
  targetField: z.enum(ALL_IMPORT_TARGET_FIELDS),
  confidence: z.number().min(0).max(1).optional(),
  syntheticPattern: z.string().max(200).optional(),
});

const mappingConfigSchema = z.object({
  rules: z.array(mappingRuleSchema).min(1).max(200),
  unitMode: z.enum(['units_45', 'minutes']),
  defaultLicenseClass: licenseClassEnum,
  defaultBranchId: z.string().uuid().nullable().optional(),
  defaultDesiredLessonsPerWeek: z.number().int().min(0).max(20).optional(),
  defaultMaxBlockUnits: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).nullable().optional(),
  headerRowIndex: z.number().int().min(0).max(20).optional(),
});

function serializeSessionResponse(
  session: CsvImportSession,
  templates: Awaited<ReturnType<typeof listCsvMappingTemplates>>,
): CsvUploadSessionResponseDto {
  const { parsed } = session;
  const syntheticProfiles = buildSyntheticColumnProfiles(parsed.headers, parsed.dataRows);
  return {
    sessionId: session.sessionId,
    fileName: session.fileName,
    fileFormat: parsed.fileFormat,
    detectedEncoding: parsed.detectedEncoding,
    detectedDelimiter: parsed.detectedDelimiter,
    sheetNames: parsed.sheetNames,
    selectedSheetName: parsed.selectedSheetName,
    detectedHeaderRowIndex: parsed.detectedHeaderRowIndex,
    rawRowCount: parsed.rawRowCount,
    headers: parsed.headers,
    dataRowCount: parsed.dataRows.length,
    sampleRows: parsed.dataRows.slice(0, 5).map((cells, idx) => ({
      rowNumber: parsed.detectedHeaderRowIndex + 2 + idx,
      cells,
    })),
    syntheticProfiles,
    templates,
  };
}

export async function registerStudentImportRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  app.get(
    '/api/instructor/students/import/sample-csv',
    { preHandler: staffGuard },
    async (_request, reply) => {
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="muster-schuelerimport.csv"')
        .send(buildSampleStudentCsv());
    },
  );

  app.post(
    '/api/instructor/students/import/upload',
    { preHandler: staffGuard, bodyLimit: MAX_IMPORT_FILE_BYTES + 2 * 1024 * 1024 },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      let fileName = 'schuelerimport.csv';
      let buffer: Buffer | null = null;
      let delimiterOverride: SupportedDelimiter | 'auto' = 'auto';
      let sheetName: string | undefined;
      let headerRowIndex: number | undefined;

      if (Buffer.isBuffer(request.body)) {
        buffer = request.body;
        const headerName = request.headers['x-import-filename'];
        if (typeof headerName === 'string' && headerName.trim()) {
          try {
            fileName = decodeURIComponent(headerName.trim());
          } catch {
            fileName = headerName.trim();
          }
        }
        const q = (request.query ?? {}) as {
          delimiter?: string;
          sheetName?: string;
          headerRowIndex?: string;
        };
        if (q.delimiter === ';' || q.delimiter === ',' || q.delimiter === '\t') {
          delimiterOverride = q.delimiter;
        }
        if (q.sheetName?.trim()) sheetName = q.sheetName.trim();
        if (q.headerRowIndex !== undefined && /^\d+$/.test(q.headerRowIndex)) {
          headerRowIndex = Number.parseInt(q.headerRowIndex, 10);
        }
      } else {
        const jsonSchema = z.object({
          fileName: z.string().min(1).max(200),
          base64Content: z.string().min(1),
          delimiter: z.enum(['auto', ';', ',', '\t']).optional(),
          sheetName: z.string().max(120).optional(),
          headerRowIndex: z.number().int().min(0).max(20).optional(),
        });
        const parsed = jsonSchema.safeParse(request.body ?? {});
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Bitte laden Sie eine gültige CSV- oder Excel-Datei (.csv / .xlsx) hoch.',
          });
        }
        fileName = parsed.data.fileName;
        buffer = Buffer.from(parsed.data.base64Content, 'base64');
        delimiterOverride = parsed.data.delimiter ?? 'auto';
        sheetName = parsed.data.sheetName;
        headerRowIndex = parsed.data.headerRowIndex;
      }

      if (!buffer || buffer.length === 0) {
        return reply.code(400).send({ error: 'Die hochgeladene Datei ist leer.' });
      }
      if (buffer.length > MAX_IMPORT_FILE_BYTES) {
        return reply
          .code(413)
          .send({ error: 'Die Datei überschreitet das maximale Limit von 5 MB.' });
      }

      try {
        const session = createImportSession({
          schoolId: ctx.schoolId,
          fileName,
          buffer,
          delimiterOverride,
          sheetName,
          headerRowIndex,
        });
        const templates = await listCsvMappingTemplates(ctx.schoolId);
        return reply.send(serializeSessionResponse(session, templates));
      } catch (err) {
        return reply.code(400).send({
          error:
            err instanceof Error
              ? err.message
              : 'Datei konnte nicht gelesen werden.',
        });
      }
    },
  );

  app.post(
    '/api/instructor/students/import/reparse',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const schema = z.object({
        sessionId: z.string().uuid(),
        delimiterOverride: z.enum(['auto', ';', ',', '\t']).optional(),
        sheetName: z.string().max(120).optional(),
        headerRowIndex: z.number().int().min(0).max(20).optional(),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Parser-Einstellungen.' });
      }

      try {
        const session = reparseImportSession({
          sessionId: parsed.data.sessionId,
          schoolId: ctx.schoolId,
          delimiterOverride: parsed.data.delimiterOverride,
          sheetName: parsed.data.sheetName,
          headerRowIndex: parsed.data.headerRowIndex,
        });
        const templates = await listCsvMappingTemplates(ctx.schoolId);
        return reply.send(serializeSessionResponse(session, templates));
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Erneutes Einlesen fehlgeschlagen.',
        });
      }
    },
  );

  app.post(
    '/api/instructor/students/import/suggest-mapping',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const schema = z.object({
        sessionId: z.string().uuid(),
        useAi: z.boolean().default(true),
        templateId: z.string().uuid().optional(),
        defaultLicenseClass: licenseClassEnum.optional(),
        defaultBranchId: z.string().uuid().nullable().optional(),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Anfrage für Spalten-Zuordnung.' });
      }

      const session = getImportSession(parsed.data.sessionId, ctx.schoolId);
      if (!session) {
        return reply.code(404).send({
          error: 'Die Import-Sitzung ist abgelaufen. Bitte laden Sie die Datei erneut hoch.',
        });
      }

      const profiles = buildSyntheticColumnProfiles(
        session.parsed.headers,
        session.parsed.dataRows,
      );

      if (parsed.data.templateId) {
        const templates = await listCsvMappingTemplates(ctx.schoolId);
        const tmpl = templates.find((t) => t.id === parsed.data.templateId);
        if (!tmpl) {
          return reply.code(404).send({ error: 'Gespeicherte Vorlage nicht gefunden.' });
        }

        // Match saved rules either by normalized header name or exact column index fallback
        const rulesByHeader = new Map<string, (typeof tmpl.mappingConfig.rules)[number]>();
        for (const r of tmpl.mappingConfig.rules) {
          rulesByHeader.set(r.sourceHeader.trim().toLowerCase(), r);
        }

        const appliedRules = session.parsed.headers.map((header, idx) => {
          const hit =
            rulesByHeader.get(header.trim().toLowerCase()) ??
            tmpl.mappingConfig.rules.find((r) => r.sourceColumnIndex === idx);
          return {
            sourceColumnIndex: idx,
            sourceHeader: header,
            targetField: hit?.targetField ?? ('ignore' as const),
            confidence: hit ? 1 : 0.4,
            syntheticPattern: profiles[idx]?.syntheticPatterns.slice(0, 2).join(', '),
          };
        });

        const appliedConfig: CsvMappingConfig = {
          ...tmpl.mappingConfig,
          rules: appliedRules,
          headerRowIndex: session.parsed.detectedHeaderRowIndex,
        };

        return reply.send({
          mappingConfig: appliedConfig,
          syntheticProfiles: profiles,
          privacyPreview: {
            model: `Vorlage: ${tmpl.name} (lokal, ohne KI)`,
            usedAi: false,
            fallbackReason: null,
            systemPrompt: 'Gespeicherte Fahrschul-Vorlage angewendet – keine externe Anfrage.',
            userPrompt: '{}',
            guaranteedNoPii: true,
          },
        });
      }

      if (!parsed.data.useAi) {
        const heuristic = inferColumnMappingHeuristically({
          headers: session.parsed.headers,
          dataRows: session.parsed.dataRows,
          defaultLicenseClass: parsed.data.defaultLicenseClass ?? 'B',
          defaultBranchId: parsed.data.defaultBranchId ?? null,
          headerRowIndex: session.parsed.detectedHeaderRowIndex,
        });
        return reply.send({
          mappingConfig: heuristic.mappingConfig,
          syntheticProfiles: heuristic.syntheticProfiles,
          privacyPreview: {
            model: 'local-heuristic',
            usedAi: false,
            fallbackReason: 'Manuelle / lokale Regel-Zuordnung ohne KI gewählt.',
            systemPrompt: 'Keine KI-Übermittlung – rein lokale Regel-Erkennung auf dem EU-Server.',
            userPrompt: '{}',
            guaranteedNoPii: true,
          },
        });
      }

      const aiResult = await suggestColumnMappingWithAi({
        headers: session.parsed.headers,
        dataRows: session.parsed.dataRows,
        defaultLicenseClass: parsed.data.defaultLicenseClass ?? 'B',
        defaultBranchId: parsed.data.defaultBranchId ?? null,
        headerRowIndex: session.parsed.detectedHeaderRowIndex,
        schoolId: ctx.schoolId,
        userId: ctx.authUser.id,
      });

      await recordSecurityAuditEvent({
        eventType: 'STUDENT_CSV_IMPORT_AI_MAPPING',
        userId: ctx.authUser.id,
        ip: extractClientIp(request),
        details: {
          schoolId: ctx.schoolId,
          usedAi: aiResult.privacyPreview.usedAi,
          model: aiResult.privacyPreview.model,
          columnCount: session.parsed.headers.length,
        },
      });

      return reply.send(aiResult);
    },
  );

  app.post(
    '/api/instructor/students/import/preview',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const schema = z.object({
        sessionId: z.string().uuid(),
        mappingConfig: mappingConfigSchema,
        importMode: z.enum(['partial_add', 'full_sync']).optional(),
        suggestArchiveMissing: z.boolean().optional(),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Spalten-Konfiguration.',
        });
      }

      const session = getImportSession(parsed.data.sessionId, ctx.schoolId);
      if (!session) {
        return reply.code(404).send({
          error: 'Die Import-Sitzung ist abgelaufen. Bitte laden Sie die Datei erneut hoch.',
        });
      }

      const preview = await previewStudentImport({
        schoolId: ctx.schoolId,
        targetInstructorId: ctx.targetInstructorId!,
        headers: session.parsed.headers,
        dataRows: session.parsed.dataRows,
        mappingConfig: {
          ...parsed.data.mappingConfig,
          defaultMaxBlockUnits: (parsed.data.mappingConfig.defaultMaxBlockUnits ??
            2) as MaxBlockUnits | null,
          headerRowIndex: session.parsed.detectedHeaderRowIndex,
        },
        importMode: parsed.data.importMode,
        suggestArchiveMissing: parsed.data.suggestArchiveMissing,
      });

      return reply.send(preview);
    },
  );

  app.post(
    '/api/instructor/students/import/execute',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;

      const schema = z.object({
        sessionId: z.string().uuid(),
        mappingConfig: mappingConfigSchema,
        duplicateStrategy: z.enum(['skip', 'update_existing', 'create_new']).default('skip'),
        sendInviteEmails: z.boolean().default(false),
        addToFavorites: z.boolean().default(false),
        saveTemplateName: z.string().trim().max(120).nullable().optional(),
        importMode: z.enum(['partial_add', 'full_sync']).optional(),
        archiveDecisions: z
          .array(
            z.object({
              studentId: z.string().uuid(),
              targetStatus: z.enum(['archived', 'passed']),
              cancelFutureRides: z.boolean().default(true),
            }),
          )
          .max(500)
          .optional()
          .default([]),
      });
      const parsed = schema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Ungültige Import-Parameter.',
        });
      }

      const session = getImportSession(parsed.data.sessionId, ctx.schoolId);
      if (!session) {
        return reply.code(404).send({
          error: 'Die Import-Sitzung ist abgelaufen. Bitte laden Sie die Datei erneut hoch.',
        });
      }

      try {
        const result = await executeStudentImport({
          schoolId: ctx.schoolId,
          actorUserId: ctx.authUser.id,
          targetInstructorId: ctx.targetInstructorId!,
          headers: session.parsed.headers,
          dataRows: session.parsed.dataRows,
          mappingConfig: {
            ...parsed.data.mappingConfig,
            defaultMaxBlockUnits: (parsed.data.mappingConfig.defaultMaxBlockUnits ??
              2) as MaxBlockUnits | null,
            headerRowIndex: session.parsed.detectedHeaderRowIndex,
          },
          duplicateStrategy: parsed.data.duplicateStrategy,
          sendInviteEmails: parsed.data.sendInviteEmails,
          addToFavorites: parsed.data.addToFavorites,
          saveTemplateName: parsed.data.saveTemplateName,
          importMode: parsed.data.importMode,
          archiveDecisions: parsed.data.archiveDecisions,
          clientIp: extractClientIp(request),
        });

        // Purge uploaded file data immediately after execution
        deleteImportSession(parsed.data.sessionId, ctx.schoolId);

        if (result.summary.geocodingQueuedCount > 0) {
          triggerStudentGeocodingWorkerSoon();
        }

        return reply.send(result);
      } catch (err) {
        const status = err instanceof StudentImportError ? err.statusCode : 500;
        return reply.code(status).send({
          error: err instanceof Error ? err.message : 'Schülerimport fehlgeschlagen.',
        });
      }
    },
  );

  app.delete(
    '/api/instructor/students/import/sessions/:sessionId',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { sessionId } = request.params as { sessionId: string };
      deleteImportSession(sessionId, ctx.schoolId);
      return reply.send({ ok: true });
    },
  );

  app.get(
    '/api/instructor/students/import/templates',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const templates = await listCsvMappingTemplates(ctx.schoolId);
      return reply.send({ templates });
    },
  );

  app.delete(
    '/api/instructor/students/import/templates/:id',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { id } = request.params as { id: string };
      if (!z.string().uuid().safeParse(id).success) {
        return reply.code(400).send({ error: 'Ungültige Vorlagen-ID.' });
      }
      const deleted = await deleteCsvMappingTemplate(ctx.schoolId, id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Import-Vorlage nicht gefunden.' });
      }
      const templates = await listCsvMappingTemplates(ctx.schoolId);
      return reply.send({ templates });
    },
  );

  app.get(
    '/api/instructor/students/import/batches',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const batches = await listImportBatches(ctx.schoolId);
      return reply.send({ batches });
    },
  );

  app.delete(
    '/api/instructor/students/import/batches/:batchId',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { batchId } = request.params as { batchId: string };
      if (!z.string().uuid().safeParse(batchId).success) {
        return reply.code(400).send({ error: 'Ungültige Import-Batch-ID.' });
      }
      try {
        const { deletedCount } = await rollbackImportBatch({
          schoolId: ctx.schoolId,
          importBatchId: batchId,
          actorUserId: ctx.authUser.id,
          clientIp: extractClientIp(request),
        });
        const rules = await loadInstructorWorkRules(ctx.targetInstructorId!);
        const {
          loadInstructorFavoriteIds,
          loadInstructorStudents,
          loadSchoolInstructors,
        } = await import('../services/workspace.js');
        const [batches, students, favoriteStudentIds, schoolInstructors] =
          await Promise.all([
            listImportBatches(ctx.schoolId),
            loadInstructorStudents(ctx.schoolId, undefined, rules, undefined, {
              targetInstructorId: ctx.targetInstructorId!,
            }),
            loadInstructorFavoriteIds(ctx.targetInstructorId!),
            loadSchoolInstructors(ctx.schoolId),
          ]);
        return reply.send({
          deletedCount,
          batches,
          students,
          favoriteStudentIds,
          schoolInstructors,
        });
      } catch (err) {
        const status = err instanceof StudentImportError ? err.statusCode : 500;
        return reply.code(status).send({
          error: err instanceof Error ? err.message : 'Rollback fehlgeschlagen.',
        });
      }
    },
  );

  app.get(
    '/api/instructor/students/import/geocoding-status',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const res = await getPool().query<{
        pending_count: number;
        resolved_count: number;
        failed_count: number;
        skipped_count: number;
      }>(
        `SELECT COUNT(*) FILTER (WHERE geocoding_status = 'pending')::int AS pending_count,
                COUNT(*) FILTER (WHERE geocoding_status = 'resolved')::int AS resolved_count,
                COUNT(*) FILTER (WHERE geocoding_status = 'failed')::int AS failed_count,
                COUNT(*) FILTER (WHERE geocoding_status = 'skipped')::int AS skipped_count
           FROM users
          WHERE school_id = $1
            AND role = 'student'
            AND is_active = TRUE`,
        [ctx.schoolId],
      );
      const r = res.rows[0];
      const batches = await listImportBatches(ctx.schoolId);
      return reply.send({
        pendingCount: Number(r?.pending_count ?? 0),
        resolvedCount: Number(r?.resolved_count ?? 0),
        failedCount: Number(r?.failed_count ?? 0),
        skippedCount: Number(r?.skipped_count ?? 0),
        batches,
      });
    },
  );
}
