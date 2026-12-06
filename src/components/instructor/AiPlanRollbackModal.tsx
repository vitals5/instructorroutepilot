import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  Loader2,
  Mail,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import {
  AI_PLAN_BATCH_STATUS_BADGE_CLASSES,
  AI_PLAN_BATCH_STATUS_LABELS,
  computeRollbackSelectionSummary,
  formatBatchPeriodLabel,
} from '../../domain/aiPlanningBatches';
import { RIDE_CATEGORY_SHORT_LABELS } from '../../domain/trainingRules';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  AiPlanRollbackPreviewDto,
  AiPlanRollbackRideItemDto,
  AiPlanningBatchDto,
} from '../../types/api';
import { Modal } from '../common/Modal';

interface AiPlanRollbackModalProps {
  isOpen: boolean;
  initialMode: 'preview' | 'history';
  initialBatchId?: string | null;
  onClose: () => void;
}

function formatCreatedAtDe(iso: string): string {
  try {
    return new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export const AiPlanRollbackModal: React.FC<AiPlanRollbackModalProps> = ({
  isOpen,
  initialMode,
  initialBatchId = null,
  onClose,
}) => {
  const {
    workspace,
    canSwitchInstructor,
    listAiPlanBatches,
    previewAiPlanRollback,
    executeAiPlanRollback,
  } = useInstructor();
  const { pushToast } = useToast();

  const [mode, setMode] = useState<'preview' | 'history'>(initialMode);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(initialBatchId);
  const [batches, setBatches] = useState<AiPlanningBatchDto[]>(
    workspace?.recentPlanBatches ?? [],
  );
  const [loadingBatches, setLoadingBatches] = useState(false);

  const [preview, setPreview] = useState<AiPlanRollbackPreviewDto | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [includeModifiedAndLocked, setIncludeModifiedAndLocked] = useState(false);
  const [sendCancellationEmails, setSendCancellationEmails] = useState(false);
  const [executing, setExecuting] = useState(false);

  const [showRemovableList, setShowRemovableList] = useState(false);
  const [showProtectedList, setShowProtectedList] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setSelectedBatchId(initialBatchId);
    setIncludeModifiedAndLocked(false);
    setSendCancellationEmails(false);
    setPreview(null);
    setPreviewError(null);
    setShowRemovableList(false);
    setShowProtectedList(true);

    let cancelled = false;
    setLoadingBatches(true);
    void listAiPlanBatches(7)
      .then((list) => {
        if (!cancelled) setBatches(list);
      })
      .catch(() => {
        if (!cancelled) setBatches(workspace?.recentPlanBatches ?? []);
      })
      .finally(() => {
        if (!cancelled) setLoadingBatches(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialMode, initialBatchId, listAiPlanBatches]);

  useEffect(() => {
    if (!isOpen || mode !== 'preview' || !selectedBatchId) return;
    let cancelled = false;
    setLoadingPreview(true);
    setPreviewError(null);
    void previewAiPlanRollback(selectedBatchId)
      .then((res) => {
        if (!cancelled) {
          setPreview(res);
          setIncludeModifiedAndLocked(false);
          setSendCancellationEmails(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewError(
            err instanceof Error
              ? err.message
              : 'Rollback-Vorschau konnte nicht geladen werden.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, selectedBatchId, previewAiPlanRollback]);

  const handleOpenPreview = (batchId: string) => {
    setSelectedBatchId(batchId);
    setMode('preview');
  };

  const handleExecuteRollback = async () => {
    if (!preview || executing) return;
    const summary = computeRollbackSelectionSummary(preview, includeModifiedAndLocked);
    if (summary.willRemoveCount === 0) return;

    setExecuting(true);
    try {
      const res = await executeAiPlanRollback(preview.batch.id, {
        includeModifiedAndLocked,
        sendCancellationEmails,
      });
      setBatches(res.batches);
      const parts = [`${res.removedCount} KI-Termin(e) rückgängig gemacht`];
      if (res.keptCount > 0) {
        parts.push(`${res.keptCount} geschützt erhalten`);
      }
      if (res.cancelledPendingNotifications > 0) {
        parts.push(
          `${res.cancelledPendingNotifications} ausstehende E-Mail(s) storniert`,
        );
      }
      if (res.cancellationEmailsQueued > 0) {
        parts.push(`${res.cancellationEmailsQueued} Storno-Info(s) eingereiht`);
      }
      pushToast('success', `${parts.join(' · ')}.`);
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'KI-Planungslauf konnte nicht rückgängig gemacht werden.',
      );
    } finally {
      setExecuting(false);
    }
  };

  const renderRideRow = (
    item: AiPlanRollbackRideItemDto,
    tone: 'remove' | 'soft' | 'hard',
  ) => {
    const toneCls =
      tone === 'remove'
        ? 'border-rose-200 bg-rose-50/60'
        : tone === 'soft'
          ? 'border-amber-200 bg-amber-50/70'
          : 'border-slate-200 bg-slate-50';
    return (
      <div
        key={item.id}
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${toneCls}`}
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
            <span>
              {formatDateDe(item.date)} · {item.startTime}–{item.endTime}
            </span>
            <span>· {item.studentName}</span>
            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">
              {RIDE_CATEGORY_SHORT_LABELS[item.category]} · {item.vehicleCode}
            </span>
          </div>
          {item.protectionReasons.length > 0 && (
            <div className="flex flex-wrap gap-1 text-[10.5px]">
              {item.protectionReasons.map((reason) => (
                <span
                  key={reason}
                  className={`rounded-full px-2 py-0.5 font-semibold ${
                    tone === 'hard'
                      ? 'bg-slate-200 text-slate-800'
                      : 'bg-amber-100 text-amber-950'
                  }`}
                >
                  {reason}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-[10.5px]">
          {item.alreadyNotified && (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-900">
              <Mail className="h-3 w-3" />
              E-Mail gesendet
            </span>
          )}
          {item.pendingNotificationsCount > 0 && (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 font-medium text-slate-700">
              {item.pendingNotificationsCount} Warteschlange
            </span>
          )}
        </div>
      </div>
    );
  };

  const summary = preview
    ? computeRollbackSelectionSummary(preview, includeModifiedAndLocked)
    : null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      title={
        mode === 'preview'
          ? 'KI-Planung rückgängig machen (Rollback)'
          : 'Letzte KI-Planungsläufe (7 Tage)'
      }
      subtitle={
        canSwitchInstructor
          ? 'Selektives Zurückrollen pro Planungslauf mit Schutz manuell veredelter oder historischer Termine (gesamte Fahrschule).'
          : 'Selektives Zurückrollen eigener KI-Planungsläufe mit Schutz manuell veredelter oder historischer Termine.'
      }
      footer={
        mode === 'preview' ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setMode('history')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <History className="h-3.5 w-3.5" />
              <span>Alle Läufe (7 Tage)</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="button"
                disabled={!summary || summary.willRemoveCount === 0 || executing || loadingPreview}
                onClick={() => void handleExecuteRollback()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {executing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                <span>
                  {summary && summary.willRemoveCount > 0
                    ? `${summary.willRemoveCount} Termin(e) jetzt rückgängig machen`
                    : 'Keine entfernbaren Termine'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex w-full justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Schließen
            </button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setMode('history')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              mode === 'history'
                ? 'bg-indigo-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Letzte KI-Läufe ({batches.length})</span>
          </button>
          {selectedBatchId && (
            <button
              type="button"
              onClick={() => setMode('preview')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'preview'
                  ? 'bg-rose-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Rollback-Vorschau</span>
            </button>
          )}
        </div>

        {mode === 'history' && (
          <div className="space-y-2.5">
            {loadingBatches && batches.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Lade KI-Planungsläufe der letzten 7 Tage…</span>
              </div>
            ) : batches.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-600">
                In den letzten 7 Tagen wurden noch keine KI-Planungsläufe übernommen.
              </div>
            ) : (
              batches.map((b) => {
                const canRevert = b.status !== 'reverted' && b.remainingRidesCount > 0;
                return (
                  <div
                    key={b.id}
                    className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${AI_PLAN_BATCH_STATUS_BADGE_CLASSES[b.status]}`}
                        >
                          {AI_PLAN_BATCH_STATUS_LABELS[b.status]}
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatBatchPeriodLabel(b.periodStart, b.periodEnd)}
                        </span>
                        {b.targetInstructorName && (
                          <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-900">
                            {b.targetInstructorName}
                          </span>
                        )}
                        {b.promptVersionNumber && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            Prompt v{b.promptVersionNumber}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Übernommen: {formatCreatedAtDe(b.createdAt)}
                          {b.createdByName ? ` (${b.createdByName})` : ''}
                        </span>
                        <span>·</span>
                        <span>
                          <strong>{b.remainingRidesCount}</strong> von {b.generatedRidesCount}{' '}
                          Terminen im Kalender
                        </span>
                        {b.protectedCount > 0 && (
                          <span className="font-medium text-amber-800">
                            ({b.protectedCount} geschützt / bearbeitet)
                          </span>
                        )}
                      </div>
                      {b.revertedAt && (
                        <div className="text-[11px] text-slate-500">
                          Zurückgenommen: {formatCreatedAtDe(b.revertedAt)}
                          {b.revertedByName ? ` durch ${b.revertedByName}` : ''} (
                          {b.revertedRidesCount} entfernt)
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {canRevert ? (
                        <button
                          type="button"
                          onClick={() => handleOpenPreview(b.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Rückgängig prüfen ({b.remainingRidesCount})</span>
                        </button>
                      ) : (
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                          Bereits zurückgenommen
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {mode === 'preview' && (
          <div className="space-y-3">
            {loadingPreview && (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Prüfe bearbeitete, fixierte und bereits versendete Termine…</span>
              </div>
            )}

            {previewError && !loadingPreview && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                {previewError}
              </div>
            )}

            {preview && summary && !loadingPreview && (
              <>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-slate-900">
                      Zeitraum {formatBatchPeriodLabel(preview.batch.periodStart, preview.batch.periodEnd)}
                      {preview.batch.targetInstructorName
                        ? ` · ${preview.batch.targetInstructorName}`
                        : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {preview.batch.promptVersionNumber && (
                        <span className="rounded bg-white px-2 py-0.5 font-semibold ring-1 ring-slate-200">
                          Prompt v{preview.batch.promptVersionNumber}
                        </span>
                      )}
                      {preview.batch.usedModel && (
                        <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-600 ring-1 ring-slate-200">
                          {preview.batch.usedModel}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 font-medium text-slate-800">
                    <strong>{summary.willRemoveCount}</strong> unveränderte KI-Termine werden
                    entfernt; <strong>{summary.willKeepCount}</strong> geschützte / bearbeitete
                    Termine bleiben erhalten.
                  </p>
                </div>

                {preview.counts.softProtectedCount > 0 && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-950">
                    <input
                      type="checkbox"
                      checked={includeModifiedAndLocked}
                      onChange={(e) => setIncludeModifiedAndLocked(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong>
                        Auch manuell bearbeitete / fixierte zukünftige Termine dieses Laufs mit
                        entfernen (+{preview.counts.softProtectedCount})
                      </strong>
                      <span className="mt-0.5 block text-[11px] text-amber-900">
                        Standardmäßig aus: Manuell verschobene oder mit Schloss fixierte Termine
                        bleiben geschützt. Vergangene, absolvierte oder unterschriebene Termine sind
                        immer geschützt.
                      </span>
                    </span>
                  </label>
                )}

                <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-950">
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
                    <div>
                      <div className="font-semibold">
                        E-Mail- &amp; Benachrichtigungs-Hygiene aktiv
                      </div>
                      <div className="mt-0.5 text-[11px] text-sky-900">
                        {summary.cancelledPendingNotifications > 0
                          ? `${summary.cancelledPendingNotifications} ausstehende Erinnerungs-/Bestätigungs-Job(s) in der Warteschlange werden automatisch storniert (keine Geister-E-Mails).`
                          : 'Keine offenen Erinnerungs-Jobs in der Warteschlange für die ausgewählten Termine.'}
                      </div>
                    </div>
                  </div>

                  {summary.potentiallyNotifiedCount > 0 && (
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-sky-300 bg-white p-2.5 text-xs text-slate-900">
                      <input
                        type="checkbox"
                        checked={sendCancellationEmails}
                        onChange={(e) => setSendCancellationEmails(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        <strong>
                          Bereits per E-Mail benachrichtigte Schüler über die Stornierung
                          informieren ({summary.potentiallyNotifiedCount} Termin(e))
                        </strong>
                        <span className="mt-0.5 block text-[11px] text-slate-600">
                          Empfohlen, wenn Terminbestätigungen schon herausgegangen sind, damit
                          niemand vergeblich am Treffpunkt wartet.
                        </span>
                      </span>
                    </label>
                  )}
                </div>

                {(preview.softProtectedRides.length > 0 ||
                  preview.hardProtectedRides.length > 0) && (
                  <div className="rounded-xl border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => setShowProtectedList((v) => !v)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-bold text-slate-800 hover:bg-slate-50"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        Geschützte / nachbearbeitete Termine (
                        {preview.softProtectedRides.length + preview.hardProtectedRides.length})
                      </span>
                      {showProtectedList ? (
                        <ChevronUp className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      )}
                    </button>
                    {showProtectedList && (
                      <div className="max-h-48 space-y-1.5 overflow-y-auto border-t border-slate-100 p-2.5">
                        {preview.hardProtectedRides.map((r) => renderRideRow(r, 'hard'))}
                        {preview.softProtectedRides.map((r) =>
                          renderRideRow(
                            r,
                            includeModifiedAndLocked ? 'remove' : 'soft',
                          ),
                        )}
                      </div>
                    )}
                  </div>
                )}

                {preview.removableDefaultRides.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => setShowRemovableList((v) => !v)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-bold text-slate-800 hover:bg-slate-50"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-rose-600" />
                        Unveränderte KI-Termine zum Entfernen (
                        {preview.removableDefaultRides.length})
                      </span>
                      {showRemovableList ? (
                        <ChevronUp className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      )}
                    </button>
                    {showRemovableList && (
                      <div className="max-h-56 space-y-1.5 overflow-y-auto border-t border-slate-100 p-2.5">
                        {preview.removableDefaultRides.map((r) => renderRideRow(r, 'remove'))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
