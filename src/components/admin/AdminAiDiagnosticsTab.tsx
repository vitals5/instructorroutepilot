import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bug,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileJson,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  buildDiagnosticExportFilename,
  formatAiDiagnosticJson,
  formatAiDiagnosticMarkdown,
} from '../../domain/aiDiagnosticExport';
import {
  apiDeleteAdminAiDiagnostic,
  apiGetAdminAiDiagnosticDetail,
  apiGetAdminAiDiagnostics,
  apiPatchAdminAiDiagnostic,
} from '../../services/apiClient';
import { exportTextToFile } from '../../services/routing';
import { useToast } from '../../store/ToastContext';
import type {
  AdminAiDiagnosticDetailDto,
  AdminAiDiagnosticSummaryDto,
  AiDiagnosticOutcome,
  AiDiagnosticStatus,
} from '../../types/api';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { SectionCard } from '../common/UiChrome';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { useI18n } from '../../store/I18nContext';

type DiagFilter = 'open_reported' | 'reported' | 'issues' | 'all';

const OUTCOME_BADGES: Record<
  AiDiagnosticOutcome,
  { label: string; className: string }
> = {
  timeout: {
    label: 'Timeout',
    className: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  error: {
    label: 'Fehler',
    className: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  client_error: {
    label: 'Client-/Netzwerkfehler',
    className: 'bg-orange-100 text-orange-800 border-orange-200',
  },
  fallback: {
    label: 'Fallback',
    className: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  cancelled: {
    label: 'Abgebrochen',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  success: {
    label: 'Erfolg',
    className: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
};

const STATUS_BADGES: Record<
  AiDiagnosticStatus,
  { label: string; className: string }
> = {
  open: {
    label: 'Offen',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  acknowledged: {
    label: 'In Prüfung',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  resolved: {
    label: 'Erledigt',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};

function formatDateTimeDe(iso: string | null | undefined): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatSec(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '–';
  return `${(ms / 1000).toFixed(2)} s`;
}

interface AdminAiDiagnosticsTabProps {
  onDataChanged?: () => void;
}

export const AdminAiDiagnosticsTab: React.FC<AdminAiDiagnosticsTabProps> = ({
  onDataChanged,
}) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();
  const [filter, setFilter] = useState<DiagFilter>('all');
  const [loadingList, setLoadingList] = useState(true);
  const [reports, setReports] = useState<AdminAiDiagnosticSummaryDto[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    openReported: 0,
    unresolvedIssues: 0,
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<AdminAiDiagnosticDetailDto | null>(null);
  const [viewerTab, setViewerTab] = useState<'reasoning' | 'response' | 'prompt'>(
    'reasoning',
  );

  const [statusDraft, setStatusDraft] = useState<AiDiagnosticStatus>('open');
  const [adminNoteDraft, setAdminNoteDraft] = useState('');
  const [savingDetail, setSavingDetail] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminAiDiagnosticSummaryDto | null>(
    null,
  );
  const detailRef = useRef<HTMLDivElement | null>(null);

  const loadList = useCallback(
    async (activeFilter: DiagFilter) => {
      setLoadingList(true);
      try {
        const res = await apiGetAdminAiDiagnostics({
          filter: activeFilter,
          limit: 80,
        });
        setReports(res.reports);
        setCounts(res.counts);
      } catch (err) {
        pushToast(
          'error',
          err instanceof Error
            ? err.message
            : 'KI-Diagnoseberichte konnten nicht geladen werden.',
        );
      } finally {
        setLoadingList(false);
      }
    },
    [pushToast],
  );

  useEffect(() => {
    void loadList(filter);
  }, [filter, loadList]);

  const handleSelectReport = async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    try {
      const d = await apiGetAdminAiDiagnosticDetail(id);
      setDetail(d);
      setStatusDraft(d.status);
      setAdminNoteDraft(d.adminNote ?? '');
      if (d.reasoningExcerpt) {
        setViewerTab('reasoning');
      } else if (d.rawResponseExcerpt) {
        setViewerTab('response');
      } else {
        setViewerTab('prompt');
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Diagnosedetails nicht ladbar.',
      );
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveDetail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSavingDetail(true);
    try {
      const updated = await apiPatchAdminAiDiagnostic(detail.id, {
        status: statusDraft,
        adminNote: adminNoteDraft.trim() || null,
      });
      setDetail(updated);
      pushToast('success', tr('Diagnosebericht {{v0}} aktualisiert.', { v0: updated.reportCode }));
      await loadList(filter);
      onDataChanged?.();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.',
      );
    } finally {
      setSavingDetail(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiDeleteAdminAiDiagnostic(deleteTarget.id);
      pushToast('success', tr('Diagnosebericht {{v0}} gelöscht.', { v0: deleteTarget.reportCode }));
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
        setDetail(null);
      }
      setDeleteTarget(null);
      await loadList(filter);
      onDataChanged?.();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Löschen fehlgeschlagen.',
      );
    }
  };

  const handleBackToList = () => {
    setSelectedId(null);
    setDetail(null);
  };

  const handleDownloadMarkdown = async () => {
    if (!detail) return;
    try {
      const ok = await exportTextToFile(
        buildDiagnosticExportFilename(detail, 'md'),
        formatAiDiagnosticMarkdown(detail),
        'text/markdown;charset=utf-8',
      );
      if (ok) {
        pushToast('success', 'Fehlerbericht (.md) heruntergeladen.');
      }
    } catch {
      pushToast('error', 'Download des Fehlerberichts fehlgeschlagen.');
    }
  };

  const handleDownloadJson = async () => {
    if (!detail) return;
    try {
      const ok = await exportTextToFile(
        buildDiagnosticExportFilename(detail, 'json'),
        formatAiDiagnosticJson(detail),
        'application/json;charset=utf-8',
      );
      if (ok) {
        pushToast('success', 'Fehlerbericht (.json) heruntergeladen.');
      }
    } catch {
      pushToast('error', 'Download der JSON-Datei fehlgeschlagen.');
    }
  };

  const handleCopyFullReport = async () => {
    if (!detail) return;
    try {
      await navigator.clipboard?.writeText(formatAiDiagnosticMarkdown(detail));
      pushToast('success', 'Vollständiger Fehlerbericht für KI-Chat kopiert.');
    } catch {
      pushToast('warning', 'Kopieren in die Zwischenablage nicht möglich.');
    }
  };

  const activeViewerText = detail
    ? viewerTab === 'reasoning'
      ? detail.reasoningExcerpt || 'Kein Reasoning-Auszug gespeichert.'
      : viewerTab === 'response'
        ? detail.rawResponseExcerpt || 'Keine KI-Rohantwort gespeichert.'
        : detail.userPromptExcerpt || 'Kein User-Prompt gespeichert.'
    : '';

  return (
    <div className="space-y-4">
      <SectionCard
        tone="rose"
        icon={<Bug className="h-4.5 w-4.5" />}
        title={tr('KI-Diagnose & Fehlerberichte')}
        subtitle={tr('Automatisch erfasste KI-Timeouts/Fallbacks sowie von Fahrschulen aktiv gemeldete Probleme (DSGVO-bereinigt, ohne Schüler-Klarnamen).')}
        action={
          <>
            <ContextHelpLink
              category="admin-portal"
              entryId="ai-live-status-and-diagnostics"
            />
            <button
              type="button"
              onClick={() => void loadList(filter)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`}
              />
              <span>{tr('Aktualisieren')}</span>
            </button>
          </>
        }
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                {
                  id: 'open_reported',
                  label: `Offene Nutzermeldungen (${counts.openReported})`,
                },
                {
                  id: 'reported',
                  label: 'Alle Nutzermeldungen',
                },
                {
                  id: 'issues',
                  label: `Fehler & Fallbacks (${counts.unresolvedIssues})`,
                },
                {
                  id: 'all',
                  label: `Alle (${counts.total})`,
                },
              ] as Array<{ id: DiagFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filter === opt.id
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" /> {tr('Pseudonymisiert (S#/F#/V#)')}</span>
        </div>

        <div className="grid min-w-0 gap-4 lg:grid-cols-12">
          <div
            className={`min-w-0 space-y-2 lg:col-span-5 ${
              selectedId ? 'hidden lg:block' : 'block'
            }`}
          >
            {loadingList && reports.length === 0 ? (
              <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-8 text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tr('Lade Diagnoseberichte…')}</div>
            ) : reports.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                {tr('Keine Diagnoseberichte für diesen Filter vorhanden.')}</div>
            ) : (
              <div className="max-h-[70vh] space-y-2 overflow-y-auto pr-1 lg:max-h-[680px]">
                {reports.map((r) => {
                  const outcomeCfg = OUTCOME_BADGES[r.outcome] ?? OUTCOME_BADGES.error;
                  const statusCfg = STATUS_BADGES[r.status] ?? STATUS_BADGES.open;
                  const active = selectedId === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => void handleSelectReport(r.id)}
                      className={`w-full min-w-0 overflow-hidden rounded-xl border p-3 text-left transition-all ${
                        active
                          ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="break-all font-mono text-xs font-bold text-slate-900">
                          {r.reportCode}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${outcomeCfg.className}`}
                          >
                            {outcomeCfg.label}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${statusCfg.className}`}
                          >
                            {statusCfg.label}
                          </span>
                        </div>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                        <span className="font-semibold text-slate-800">
                          {r.schoolName || 'Unbekannte Fahrschule'}
                        </span>
                        {r.userReported && (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                            {tr('Nutzermeldung')}</span>
                        )}
                        {r.adminEmailSent && (
                          <span
                            title={tr('E-Mail-Benachrichtigung an Admin gesendet')}
                            className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700"
                          >
                            <Mail className="h-2.5 w-2.5" /> {tr('Mail')}</span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-slate-500">
                        <span className="break-all">{r.model || '–'}</span>
                        <span>· {r.studentCount} {tr('Schüler')}</span>
                        <span>· {formatSec(r.durationMs)}</span>
                        {r.failedPhase && <span>{tr('· Phase:')}{' '}{r.failedPhase}</span>}
                      </div>

                      {r.errorMessage && (
                        <p className="mt-1 line-clamp-2 break-words [overflow-wrap:anywhere] text-[11px] text-rose-700">
                          {r.errorMessage}
                        </p>
                      )}

                      <div className="mt-1.5 text-[10.5px] text-slate-400">
                        {formatDateTimeDe(r.createdAt)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            ref={detailRef}
            className={`min-w-0 lg:col-span-7 ${selectedId ? 'block' : 'hidden lg:block'}`}
          >
            {selectedId && (
              <div className="mb-3 flex items-center justify-between gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={handleBackToList}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>{tr('Alle Berichte')}</span>
                </button>
                {detail && (
                  <span className="truncate font-mono text-[11px] font-semibold text-slate-500">
                    {detail.reportCode}
                  </span>
                )}
              </div>
            )}
            {detailLoading ? (
              <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tr('Lade Diagnosedetails…')}</div>
            ) : !detail ? (
              <div className="flex h-64 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                {tr('Wählen Sie links einen Diagnosebericht aus, um Phasen-Timings, Fehlermeldung, pseudonymisiertes Reasoning und Prompts einzusehen.')}</div>
            ) : (
              <div className="min-w-0 max-w-full space-y-4 overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
                <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-all font-mono text-sm font-bold text-slate-900">
                        {detail.reportCode}
                      </h3>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          (OUTCOME_BADGES[detail.outcome] ?? OUTCOME_BADGES.error).className
                        }`}
                      >
                        {(OUTCOME_BADGES[detail.outcome] ?? OUTCOME_BADGES.error).label}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          (STATUS_BADGES[detail.status] ?? STATUS_BADGES.open).className
                        }`}
                      >
                        {(STATUS_BADGES[detail.status] ?? STATUS_BADGES.open).label}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-xs text-slate-600">
                      {detail.schoolName || 'Ohne Fahrschule'} {tr('· Erstellt:')}{' '}
                      {formatDateTimeDe(detail.createdAt)}
                      {detail.userReportedAt
                        ? tr('· Gemeldet: {{v0}}', { v0: formatDateTimeDe(detail.userReportedAt) })
                        : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyFullReport()}
                      title={tr('Vollständigen pseudonymisierten Diagnosebericht als Markdown für einen KI-Chat kopieren')}
                      className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{tr('Für KI-Chat kopieren')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadMarkdown()}
                      title={tr('Vollständigen Diagnosebericht als Markdown-Datei (.md) herunterladen')}
                      className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{tr('Download (.md)')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadJson()}
                      title={tr('Rohdaten des Diagnoseberichts als JSON herunterladen')}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <FileJson className="h-3.5 w-3.5" />
                      <span>JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(detail)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{tr('Löschen')}</span>
                    </button>
                  </div>
                </div>

                <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <div className="min-w-0 rounded-xl bg-slate-50 p-2.5">
                    <div className="text-[10.5px] font-semibold text-slate-500 uppercase">
                      {tr('Modell & Config')}</div>
                    <div className="mt-0.5 break-all font-mono text-[11px] text-slate-800">
                      {detail.model || '–'}
                    </div>
                    <div className="break-words text-[11px] text-slate-600">
                      {tr('Reasoning:')}{' '}{detail.reasoningEffort || 'default'} {tr('· Temp:')}{' '}
                      {detail.temperature ?? '–'} {tr('· Timeout:')}{' '}
                      {detail.timeoutMs ? `${Math.round(detail.timeoutMs / 1000)} s` : '–'}
                    </div>
                  </div>
                  <div className="min-w-0 rounded-xl bg-slate-50 p-2.5">
                    <div className="text-[10.5px] font-semibold text-slate-500 uppercase">
                      {tr('Umfang & Laufzeit')}</div>
                    <div className="mt-0.5 font-semibold text-slate-800">
                      {detail.studentCount} {tr('Schüler ·')}{' '}{detail.lessonsProposed} {tr('Std.')}</div>
                    <div className="break-words text-[11px] text-slate-600">
                      {tr('Zeitraum:')}{' '}{detail.periodStart || '–'} .. {detail.periodEnd || '–'} {tr('· Dauer:')}{' '}
                      {formatSec(detail.durationMs)}
                    </div>
                  </div>
                  <div className="min-w-0 rounded-xl bg-slate-50 p-2.5">
                    <div className="text-[10.5px] font-semibold text-slate-500 uppercase">
                      {tr('Tokens & Stream')}</div>
                    <div className="mt-0.5 break-words font-mono text-[11px] text-slate-800">
                      {detail.promptTokens ?? '–'} {tr('In /')}{' '}{detail.completionTokens ?? '–'} {tr('Out')}</div>
                    <div className="break-words text-[11px] text-slate-600">
                      {tr('Reasoning:')}{' '}{detail.reasoningChars.toLocaleString('de-DE')} {tr('Z. · Versuche:')}{' '}
                      {detail.attempts} · {detail.finishReason || '–'}
                    </div>
                  </div>
                </div>

                {(detail.errorMessage || detail.errorCode || detail.failedPhase) && (
                  <div className="min-w-0 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                    <div className="flex flex-wrap items-center gap-1.5 font-bold break-words [overflow-wrap:anywhere]">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>
                        {tr('Fehlerbild')}{' '}{detail.failedPhase ? tr('(Phase: {{v0}})', { v0: detail.failedPhase }) : ''}
                        {detail.errorCode ? ` · ${detail.errorCode}` : ''}
                      </span>
                    </div>
                    {detail.errorMessage && (
                      <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-rose-800">
                        {detail.errorMessage}
                      </p>
                    )}
                  </div>
                )}

                {detail.userNote && (
                  <div className="min-w-0 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                    <div className="font-bold">
                      {tr('Hinweis des Melders (')}{detail.reportedByRole || 'Nutzer'}):
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      {detail.userNote}
                    </p>
                  </div>
                )}

                {Object.keys(detail.phaseTimings).length > 0 && (
                  <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                      <Clock className="h-3.5 w-3.5 text-indigo-600" />
                      <span>{tr('Phasen-Timings')}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      {Object.entries(detail.phaseTimings).map(([k, v]) => (
                        <span
                          key={k}
                          className="max-w-full break-all rounded-md bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-200"
                        >
                          {k}: {formatSec(typeof v === 'number' ? v : null)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {detail.validationErrors.length > 0 && (
                  <div className="min-w-0 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
                    <div className="font-bold">
                      {tr('Validierungsfehler (')}{detail.validationErrors.length})
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] break-words [overflow-wrap:anywhere]">
                      {detail.validationErrors.map((errLine, idx) => (
                        <li key={idx}>{errLine}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {Object.keys(detail.clientContext).length > 0 && (
                  <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
                    <div className="font-bold text-slate-700">{tr('Client-Kontext')}</div>
                    <pre className="mt-1.5 max-h-40 w-full max-w-full overflow-auto rounded-lg bg-white p-2 font-mono text-[10.5px] leading-relaxed whitespace-pre-wrap break-all text-slate-700 ring-1 ring-slate-200">
                      {JSON.stringify(detail.clientContext, null, 2)}
                    </pre>
                  </div>
                )}

                <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex flex-wrap gap-1 rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
                      {(
                        [
                          { id: 'reasoning', label: 'Reasoning' },
                          { id: 'response', label: 'KI-Response' },
                          { id: 'prompt', label: 'User-Prompt' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setViewerTab(t.id)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                            viewerTab === t.id
                              ? 'bg-teal-700 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(activeViewerText)
                          .then(() =>
                            pushToast('success', 'In Zwischenablage kopiert.'),
                          )
                          .catch(() =>
                            pushToast('warning', 'Kopieren nicht möglich.'),
                          );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                    >
                      <Copy className="h-3 w-3" />
                      <span>{tr('Kopieren')}</span>
                    </button>
                  </div>
                  <pre className="max-h-72 w-full max-w-full overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[10.5px] leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-slate-100">
                    {activeViewerText}
                  </pre>
                </div>

                <form
                  onSubmit={(e) => void handleSaveDetail(e)}
                  className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {tr('Bearbeitungsstatus')}</label>
                      <select
                        value={statusDraft}
                        onChange={(e) =>
                          setStatusDraft(e.target.value as AiDiagnosticStatus)
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                      >
                        <option value="open">{tr('Offen')}</option>
                        <option value="acknowledged">{tr('In Prüfung')}</option>
                        <option value="resolved">{tr('Erledigt')}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {tr('Interne Admin-Notiz')}</label>
                      <input
                        type="text"
                        value={adminNoteDraft}
                        onChange={(e) => setAdminNoteDraft(e.target.value)}
                        placeholder={tr('z. B. Timeout auf 300s erhöht / Prompt angepasst…')}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-words text-[11px] text-slate-500">
                      {detail.adminEmailError
                        ? tr('E-Mail-Hinweis: {{v0}}', { v0: detail.adminEmailError })
                        : detail.adminEmailSent
                          ? 'Admin-Benachrichtigung per E-Mail wurde versendet.'
                          : ''}
                    </span>
                    <button
                      type="submit"
                      disabled={savingDetail}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 sm:w-auto"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>
                        {savingDetail ? tr('Speichere…') : tr('Status & Notiz speichern')}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      </SectionCard>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={tr('Diagnosebericht löschen')}
        message={
          deleteTarget
            ? tr('Soll der Diagnosebericht {{v0}} dauerhaft aus der Datenbank entfernt werden?', { v0: deleteTarget.reportCode })
            : ''
        }
        confirmLabel={tr('Dauerhaft löschen')}
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};
