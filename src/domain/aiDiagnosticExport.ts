import type { AdminAiDiagnosticDetailDto } from '../types/api';

function formatIsoDe(iso: string | null | undefined): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDurationSec(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '–';
  return `${(ms / 1000).toFixed(2)} s (${Math.round(ms)} ms)`;
}

function fenceCodeBlock(text: string, lang = ''): string {
  const matches = text.match(/`+/g);
  const maxRun = matches ? matches.reduce((m, s) => Math.max(m, s.length), 0) : 0;
  const fence = '`'.repeat(Math.max(3, maxRun + 1));
  const cleanText = text.replace(/\r\n/g, '\n');
  return `${fence}${lang}\n${cleanText}\n${fence}`;
}

export function buildDiagnosticExportFilename(
  detail: Pick<AdminAiDiagnosticDetailDto, 'reportCode' | 'id'>,
  ext: 'md' | 'json',
): string {
  const rawBase = (detail.reportCode || detail.id || 'unbekannt')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const safeBase = rawBase || 'report';
  return `ki-fehlerbericht-${safeBase}.${ext}`;
}

export function formatAiDiagnosticMarkdown(detail: AdminAiDiagnosticDetailDto): string {
  const lines: string[] = [];

  lines.push(`# Fahrschulen RoutePilot – KI-Diagnosebericht (${detail.reportCode})`);
  lines.push('');
  lines.push(
    '> **Datenschutz-Hinweis:** Dieser Bericht ist DSGVO-pseudonymisiert (`S#`, `F#`, `V#`) und enthält keine Schüler-Klarnamen.',
  );
  lines.push('');

  lines.push('## Übersicht & Metadaten');
  lines.push(`- **Berichts-Code:** \`${detail.reportCode}\``);
  lines.push(`- **Berichts-ID:** \`${detail.id}\``);
  if (detail.planningLogId) {
    lines.push(`- **Planungslauf-ID:** \`${detail.planningLogId}\``);
  }
  lines.push(`- **Quelle:** ${detail.source}`);
  lines.push(`- **Ergebnis (Outcome):** ${detail.outcome}`);
  lines.push(`- **Bearbeitungsstatus:** ${detail.status}`);
  lines.push(`- **Fahrschule:** ${detail.schoolName || '–'}`);
  lines.push(`- **Erstellt am:** ${formatIsoDe(detail.createdAt)} (\`${detail.createdAt}\`)`);
  if (detail.userReported) {
    lines.push(
      `- **Aktiv gemeldet:** Ja (${formatIsoDe(detail.userReportedAt)} · Rolle: ${detail.reportedByRole || 'Nutzer'})`,
    );
  } else {
    lines.push('- **Aktiv gemeldet:** Nein (automatische Server-Diagnose)');
  }
  lines.push(`- **Planungszeitraum:** ${detail.periodStart || '–'} bis ${detail.periodEnd || '–'}`);
  lines.push(`- **Schüler im Lauf:** ${detail.studentCount}`);
  lines.push(`- **Vorgeschlagene Fahrstunden:** ${detail.lessonsProposed}`);
  lines.push(`- **Gesamtlaufzeit:** ${formatDurationSec(detail.durationMs)}`);
  lines.push(`- **Versuche:** ${detail.attempts}`);
  if (detail.routingSource) {
    lines.push(`- **Routing-Quelle:** ${detail.routingSource}`);
  }
  lines.push('');

  lines.push('## KI-Modell & Parameter');
  lines.push(`- **Modell:** \`${detail.model || '–'}\``);
  lines.push(`- **Reasoning-Effort:** ${detail.reasoningEffort || 'default'}`);
  lines.push(`- **Temperatur:** ${detail.temperature ?? '–'}`);
  lines.push(
    `- **Timeout:** ${detail.timeoutMs ? `${Math.round(detail.timeoutMs / 1000)} s (${detail.timeoutMs} ms)` : '–'}`,
  );
  lines.push(
    `- **Tokens (Prompt / Completion):** ${detail.promptTokens ?? '–'} / ${detail.completionTokens ?? '–'}`,
  );
  lines.push(`- **Reasoning-Umfang:** ${detail.reasoningChars.toLocaleString('de-DE')} Zeichen`);
  lines.push(`- **Finish-Reason:** ${detail.finishReason || '–'}`);
  lines.push('');

  if (detail.failedPhase || detail.errorCode || detail.errorMessage) {
    lines.push('## Fehlerbild');
    if (detail.failedPhase) lines.push(`- **Fehlgeschlagene Phase:** \`${detail.failedPhase}\``);
    if (detail.errorCode) lines.push(`- **Fehlercode:** \`${detail.errorCode}\``);
    if (detail.errorMessage) {
      lines.push('');
      lines.push(fenceCodeBlock(detail.errorMessage, 'text'));
    }
    lines.push('');
  }

  if (detail.userNote) {
    lines.push('## Hinweis des Melders');
    lines.push(fenceCodeBlock(detail.userNote, 'text'));
    lines.push('');
  }

  if (detail.adminNote) {
    lines.push('## Interne Admin-Notiz');
    lines.push(fenceCodeBlock(detail.adminNote, 'text'));
    lines.push('');
  }

  if (detail.validationErrors.length > 0) {
    lines.push(`## Validierungsfehler (${detail.validationErrors.length})`);
    for (const errLine of detail.validationErrors) {
      lines.push(`- ${errLine}`);
    }
    lines.push('');
  }

  const timingEntries = Object.entries(detail.phaseTimings ?? {});
  if (timingEntries.length > 0) {
    lines.push('## Phasen-Timings');
    for (const [phase, value] of timingEntries) {
      const formatted =
        typeof value === 'number' && Number.isFinite(value)
          ? formatDurationSec(value)
          : String(value ?? '–');
      lines.push(`- **${phase}:** ${formatted}`);
    }
    lines.push('');
  }

  const contextKeys = Object.keys(detail.clientContext ?? {});
  if (contextKeys.length > 0) {
    lines.push('## Client-Kontext');
    lines.push(fenceCodeBlock(JSON.stringify(detail.clientContext, null, 2), 'json'));
    lines.push('');
  }

  if (detail.userPromptExcerpt) {
    lines.push('## User-Prompt (pseudonymisiert)');
    lines.push(fenceCodeBlock(detail.userPromptExcerpt, 'text'));
    lines.push('');
  }

  if (detail.rawResponseExcerpt) {
    lines.push('## KI-Rohantwort (Auszug)');
    lines.push(fenceCodeBlock(detail.rawResponseExcerpt, 'text'));
    lines.push('');
  }

  if (detail.reasoningExcerpt) {
    lines.push('## KI-Reasoning (Auszug)');
    lines.push(fenceCodeBlock(detail.reasoningExcerpt, 'text'));
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function formatAiDiagnosticJson(detail: AdminAiDiagnosticDetailDto): string {
  return JSON.stringify(
    {
      format: 'instructorroutepilot-ai-diagnostic-v1',
      anonymized: true,
      exportedAt: new Date().toISOString(),
      report: detail,
    },
    null,
    2,
  );
}
