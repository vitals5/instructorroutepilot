import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateRequest, requireRole } from '../middleware/auth.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import {
  ALL_LEGAL_DOC_TYPES,
  getAllLegalDocuments,
  getLegalDocument,
  getUserConsentsAndStatus,
  type LegalDocType,
  recordUserConsents,
  updateLegalDocument,
  updateLegalOperatorConfig,
} from '../services/legal.js';
import { extractClientIp } from '../services/rateLimit.js';
import { isSchoolAdminRole, isSchoolStaffRole } from '../services/roles.js';

const docTypeEnum = z.enum(ALL_LEGAL_DOC_TYPES as [LegalDocType, ...LegalDocType[]]);

const acceptConsentsSchema = z.object({
  acceptTermsAndPrivacy: z.boolean().optional(),
  acceptDpaAvv: z.boolean().optional(),
  acceptStudentNotice: z.boolean().optional(),
});

const operatorUpdateSchema = z.object({
  name: z.string().min(2, 'Name darf nicht leer sein.').max(200).optional(),
  company: z.string().max(200).optional(),
  street: z.string().min(2, 'Anschrift darf nicht leer sein.').max(200).optional(),
  postalCode: z.string().min(2).max(20).optional(),
  city: z.string().min(2).max(120).optional(),
  country: z.string().min(2).max(100).optional(),
  email: z.string().email('Bitte gültige Kontakt-E-Mail eingeben.').max(200).optional(),
  phone: z.string().max(80).optional(),
  vatId: z.string().max(60).optional(),
  responsiblePerson: z.string().max(200).optional(),
  supervisoryAuthority: z.string().max(300).optional(),
});

const documentUpdateSchema = z.object({
  version: z.string().min(1, 'Version erforderlich.').max(30),
  contentMarkdown: z.string().max(60_000).optional(),
  resetToDefault: z.boolean().optional(),
});

export async function registerLegalRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requireRole('admin');

  app.get('/api/legal/documents', async () => {
    return getAllLegalDocuments();
  });

  app.get('/api/legal/documents/:docType', async (request, reply) => {
    const { docType } = request.params as { docType: string };
    const parsed = docTypeEnum.safeParse(docType);
    if (!parsed.success) {
      return reply.code(404).send({ error: 'Rechtsdokument nicht gefunden.' });
    }
    return getLegalDocument(parsed.data);
  });

  app.get('/api/legal/my-consents', { preHandler: authenticateRequest }, async (request) => {
    const auth = request.authUser!;
    return getUserConsentsAndStatus(
      auth.id,
      auth.role,
      {
        fullName: auth.fullName,
        email: auth.email,
      },
      undefined,
      auth.schoolId ?? null,
    );
  });

  app.post('/api/legal/consents/accept', { preHandler: authenticateRequest }, async (request, reply) => {
    const parsed = acceptConsentsSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Zustimmungsdaten.' });
    }

    const auth = request.authUser!;
    const clientIp = extractClientIp(request);
    const { documents } = await getAllLegalDocuments();
    const versionMap = new Map(documents.map((d) => [d.docType, d.version]));
    const db = (await import('../db.js')).getPool();

    if (isSchoolAdminRole(auth.role) || (auth.role === 'instructor' && !auth.schoolId)) {
      if (!parsed.data.acceptTermsAndPrivacy || !parsed.data.acceptDpaAvv) {
        return reply.code(400).send({
          error: 'CONSENT_REQUIRED',
          message:
            'Bitte bestätigen Sie die aktuellen AGB/Datenschutzhinweise sowie den AVV (Art. 28 DSGVO).',
        });
      }
      const dpaVer = versionMap.get('dpa_avv') || '1.0';
      await recordUserConsents(
        db,
        auth.id,
        [
          { consentType: 'terms', documentVersion: versionMap.get('terms') || '1.0' },
          { consentType: 'privacy', documentVersion: versionMap.get('privacy') || '1.0' },
          { consentType: 'dpa_avv', documentVersion: dpaVer },
        ],
        clientIp,
      );
      if (isSchoolAdminRole(auth.role) && auth.schoolId) {
        await db.query(
          `UPDATE driving_schools
              SET dpa_accepted_at = NOW(), dpa_version = $1, updated_at = NOW()
            WHERE id = $2`,
          [dpaVer, auth.schoolId],
        );
      }
    } else if (isSchoolStaffRole(auth.role)) {
      if (!parsed.data.acceptTermsAndPrivacy) {
        return reply.code(400).send({
          error: 'CONSENT_REQUIRED',
          message: 'Bitte bestätigen Sie die aktuellen AGB und Datenschutzhinweise.',
        });
      }
      await recordUserConsents(
        db,
        auth.id,
        [
          { consentType: 'terms', documentVersion: versionMap.get('terms') || '1.0' },
          { consentType: 'privacy', documentVersion: versionMap.get('privacy') || '1.0' },
        ],
        clientIp,
      );
    } else if (auth.role === 'student') {
      if (!parsed.data.acceptStudentNotice) {
        return reply.code(400).send({
          error: 'CONSENT_REQUIRED',
          message: 'Bitte bestätigen Sie den Datenschutzhinweis.',
        });
      }
      await recordUserConsents(
        db,
        auth.id,
        [{ consentType: 'student_notice', documentVersion: versionMap.get('privacy') || '1.0' }],
        clientIp,
      );
    }

    await recordSecurityAuditEvent({
      eventType: 'CONSENT_ACCEPTED',
      userId: auth.id,
      email: auth.email,
      ip: clientIp,
      details: { role: auth.role, schoolId: auth.schoolId ?? null },
    });

    return getUserConsentsAndStatus(
      auth.id,
      auth.role,
      {
        fullName: auth.fullName,
        email: auth.email,
      },
      undefined,
      auth.schoolId ?? null,
    );
  });

  app.get('/api/admin/legal', { preHandler: adminGuard }, async () => {
    return getAllLegalDocuments();
  });

  app.put('/api/admin/legal/operator', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = operatorUpdateSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Betreiberdaten.',
      });
    }

    await updateLegalOperatorConfig(parsed.data, request.authUser!.id);
    await recordSecurityAuditEvent({
      eventType: 'LEGAL_OPERATOR_UPDATED',
      userId: request.authUser!.id,
      ip: extractClientIp(request),
    });
    return getAllLegalDocuments();
  });

  app.put('/api/admin/legal/documents/:docType', { preHandler: adminGuard }, async (request, reply) => {
    const { docType } = request.params as { docType: string };
    const docParsed = docTypeEnum.safeParse(docType);
    if (!docParsed.success) {
      return reply.code(404).send({ error: 'Unbekannter Dokumenttyp.' });
    }

    const parsed = documentUpdateSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Dokumentdaten.',
      });
    }

    try {
      await updateLegalDocument(docParsed.data, parsed.data, request.authUser!.id);
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Dokument konnte nicht gespeichert werden.',
      });
    }

    await recordSecurityAuditEvent({
      eventType: 'LEGAL_DOCUMENT_UPDATED',
      userId: request.authUser!.id,
      ip: extractClientIp(request),
      details: {
        docType: docParsed.data,
        version: parsed.data.version,
        resetToDefault: Boolean(parsed.data.resetToDefault),
      },
    });

    return getAllLegalDocuments();
  });
}
