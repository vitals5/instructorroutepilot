import { describe, expect, it } from 'vitest';
import {
  buildDiagnosticExportFilename,
  formatAiDiagnosticJson,
  formatAiDiagnosticMarkdown,
} from '../domain/aiDiagnosticExport';
import type { AdminAiDiagnosticDetailDto } from '../types/api';

function makeDetail(
  overrides: Partial<AdminAiDiagnosticDetailDto> = {},
): AdminAiDiagnosticDetailDto {
  return {
    id: 'diag-uuid-1234',
    reportCode: 'DIAG-20261203-AB12',
    planningLogId: 'log-99',
    schoolId: 'school-1',
    schoolName: 'Fahrschule Muster',
    instructorId: 'inst-1',
    reportedByRole: 'instructor',
    source: 'user_report',
    status: 'open',
    outcome: 'fallback',
    userReported: true,
    userReportedAt: '2026-12-03T18:10:00.000Z',
    userNote: 'B197-Wechsel hat nicht geklappt.',
    adminNote: 'Timeout prüfen',
    model: 'google/gemini-3.1-pro-preview',
    reasoningEffort: 'high',
    temperature: 0.2,
    timeoutMs: 300000,
    periodStart: '2026-12-07',
    periodEnd: '2026-12-13',
    studentCount: 14,
    lessonsProposed: 22,
    routingSource: 'osrm_selfhosted',
    failedPhase: 'ai_request',
    errorCode: 'OPENROUTER_TIMEOUT',
    errorMessage: 'Stream timed out after 300s',
    durationMs: 300120,
    promptTokens: 4200,
    completionTokens: 1850,
    reasoningChars: 9400,
    finishReason: 'length',
    attempts: 2,
    adminEmailSent: true,
    adminEmailError: null,
    resolvedAt: null,
    createdAt: '2026-12-03T18:05:00.000Z',
    updatedAt: '2026-12-03T18:10:00.000Z',
    phaseTimings: { geocodingMs: 450, routingMs: 620, generationMs: 299050, totalMs: 300120 },
    clientContext: {
      appVersion: '2.1.1',
      userAgent: 'Mozilla/5.0 (iPhone)',
      httpStatus: 504,
    },
    validationErrors: ['Fehlende Pause vor B197-Einheit 5 bei S3'],
    reasoningExcerpt: 'Gedankengang zu S1 und S3...',
    rawResponseExcerpt: '```json\n{"lessons":[]}\n```',
    userPromptExcerpt: 'Planungszeitraum 2026-12-07..2026-12-13 für S1..S14',
    ...overrides,
  };
}

describe('aiDiagnosticExport', () => {
  it('builds sanitized filenames for .md and .json', () => {
    expect(
      buildDiagnosticExportFilename(
        { id: '123', reportCode: 'DIAG-20261203 / AB12' },
        'md',
      ),
    ).toBe('ki-fehlerbericht-diag-20261203-ab12.md');
    expect(
      buildDiagnosticExportFilename(
        { id: 'fallback-id', reportCode: '' },
        'json',
      ),
    ).toBe('ki-fehlerbericht-fallback-id.json');
  });

  it('formats a full Markdown troubleshooting report and escapes nested triple backticks', () => {
    const md = formatAiDiagnosticMarkdown(makeDetail());
    expect(md).toContain('# Fahrschulen RoutePilot – KI-Diagnosebericht (DIAG-20261203-AB12)');
    expect(md).toContain('DSGVO-pseudonymisiert');
    expect(md).toContain('## Übersicht & Metadaten');
    expect(md).toContain('## KI-Modell & Parameter');
    expect(md).toContain('`google/gemini-3.1-pro-preview`');
    expect(md).toContain('## Fehlerbild');
    expect(md).toContain('OPENROUTER_TIMEOUT');
    expect(md).toContain('## Hinweis des Melders');
    expect(md).toContain('B197-Wechsel hat nicht geklappt.');
    expect(md).toContain('## Validierungsfehler (1)');
    expect(md).toContain('## Phasen-Timings');
    expect(md).toContain('## Client-Kontext');
    expect(md).toContain('## User-Prompt (pseudonymisiert)');
    expect(md).toContain('## KI-Rohantwort (Auszug)');
    // Backtick fence should use 4 backticks because rawResponseExcerpt contains ```
    expect(md).toContain('````text\n```json\n{"lessons":[]}\n```\n````');
    expect(md).toContain('## KI-Reasoning (Auszug)');
  });

  it('handles missing optional sections cleanly and exports valid JSON', () => {
    const minimal = makeDetail({
      planningLogId: null,
      userReported: false,
      userReportedAt: null,
      userNote: null,
      adminNote: null,
      failedPhase: null,
      errorCode: null,
      errorMessage: null,
      phaseTimings: {},
      clientContext: {},
      validationErrors: [],
      reasoningExcerpt: null,
      rawResponseExcerpt: null,
      userPromptExcerpt: null,
    });
    const md = formatAiDiagnosticMarkdown(minimal);
    expect(md).not.toContain('## Fehlerbild');
    expect(md).not.toContain('## Client-Kontext');
    expect(md).not.toContain('## Validierungsfehler');

    const jsonStr = formatAiDiagnosticJson(minimal);
    const parsed = JSON.parse(jsonStr) as {
      format: string;
      anonymized: boolean;
      report: AdminAiDiagnosticDetailDto;
    };
    expect(parsed.format).toBe('instructorroutepilot-ai-diagnostic-v1');
    expect(parsed.anonymized).toBe(true);
    expect(parsed.report.reportCode).toBe('DIAG-20261203-AB12');
  });
});
