import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  Eye,
  FileDiff,
  FlaskConical,
  History,
  Loader2,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import {
  buildCompactDiffBlocks,
  buildSideBySideRows,
  computeLineDiff,
  extractPlaceholdersFromPrompt,
} from '../../domain/promptDiff';
import {
  apiActivateAdminSystemPromptVersion,
  apiCreateAdminSystemPromptVersion,
  apiExportAdminSystemPrompts,
  apiGetAdminOpenRouterModels,
  apiGetAdminSystemPrompts,
  apiImportAdminSystemPrompts,
  apiProposeAdminSystemPromptEdit,
  apiRepairAdminSystemPromptDraft,
  apiResetAdminSystemPromptDefault,
  apiRunAdminSystemPromptSandbox,
  apiUpdateAdminSystemPromptConfig,
  apiValidateAdminSystemPromptDraft,
} from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import type {
  OpenRouterModelInfo,
  SystemPromptOverviewDto,
  SystemPromptSandboxResultDto,
  SystemPromptSnapshotMeta,
  SystemPromptValidationResult,
  SystemPromptVersionDto,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { SectionCard } from '../common/UiChrome';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { useI18n } from '../../store/I18nContext';

const EXAMPLE_INSTRUCTIONS: readonly string[] = [
  'Priorität auf möglichst wenig Fahrzeugwechsel legen',
  'Prüfungskandidaten noch stärker priorisieren',
  'Leerfahrten zwischen Filialen strenger vermeiden',
  'Doppelstunden noch konsequenter als Verbundblock planen',
  'Schüler-Wohnort-Abholung gegenüber Filial-Treffpunkten bevorzugen',
];

const HISTORY_PAGE_SIZE = 20;

type DiffViewMode = 'compact' | 'side_by_side' | 'full';

function formatDateTimeDe(iso: string | null | undefined): string {
  if (!iso) return '—';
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

function describeSnapshotSource(meta: SystemPromptSnapshotMeta | null | undefined): string {
  if (!meta) return 'Kein Snapshot geladen';
  if (meta.source === 'last_planning_run') {
    const period =
      meta.periodStart && meta.periodEnd ? `${meta.periodStart} bis ${meta.periodEnd}` : 'letzter Lauf';
    return `Letzter anonymisierter Planungs-Snapshot (${period}, ${meta.studentCount} Schüler)`;
  }
  if (meta.source === 'diagnostic_report') {
    return `Anonymisierter Snapshot aus KI-Diagnose (${meta.studentCount} Schüler)`;
  }
  return 'Anonymisierter Demo-Snapshot (3 Schüler inkl. B197 & Prüfungskandidat)';
}

interface PromptDiffViewerProps {
  beforeText: string;
  afterText: string;
  beforeLabel?: string;
  afterLabel?: string;
}

const PromptDiffViewer: React.FC<PromptDiffViewerProps> = ({
  beforeText,
  afterText,
  beforeLabel = 'Vorher (Aktiv)',
  afterLabel = 'Nachher (Entwurf)',
}) => {
  const { tr } = useI18n();
  const [viewMode, setViewMode] = useState<DiffViewMode>('compact');
  const diff = useMemo(() => computeLineDiff(beforeText, afterText), [beforeText, afterText]);
  const compactBlocks = useMemo(() => buildCompactDiffBlocks(diff.lines, 3), [diff.lines]);
  const sideRows = useMemo(() => buildSideBySideRows(diff.lines), [diff.lines]);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono font-semibold text-emerald-800">
            +{diff.stats.added} {tr('Zeilen')}</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 font-mono font-semibold text-rose-800">
            -{diff.stats.removed} {tr('Zeilen')}</span>
          <span className="text-slate-500">
            {diff.stats.unchanged} {tr('unverändert')}</span>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setViewMode('compact')}
            className={`rounded-md px-2.5 py-1 transition ${
              viewMode === 'compact'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tr('Kompakt-Diff')}</button>
          <button
            type="button"
            onClick={() => setViewMode('side_by_side')}
            className={`rounded-md px-2.5 py-1 transition ${
              viewMode === 'side_by_side'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tr('Vorher / Nachher')}</button>
          <button
            type="button"
            onClick={() => setViewMode('full')}
            className={`rounded-md px-2.5 py-1 transition ${
              viewMode === 'full'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tr('Vollständig')}</button>
        </div>
      </div>

      {!diff.stats.hasChanges ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          {tr('Keine textlichen Unterschiede vorhanden — beide Stände sind identisch.')}</div>
      ) : viewMode === 'side_by_side' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
            <div className="border-r border-slate-200 px-3 py-1.5">{beforeLabel}</div>
            <div className="px-3 py-1.5">{afterLabel}</div>
          </div>
          <div className="max-h-[420px] overflow-auto font-mono text-[11px] leading-5">
            {sideRows.map((row, idx) => {
              const leftCls =
                row.left?.type === 'remove'
                  ? 'bg-rose-50/90 text-rose-950'
                  : row.left
                    ? 'bg-white text-slate-700'
                    : 'bg-slate-50/70 text-slate-300';
              const rightCls =
                row.right?.type === 'add'
                  ? 'bg-emerald-50/90 text-emerald-950'
                  : row.right
                    ? 'bg-white text-slate-700'
                    : 'bg-slate-50/70 text-slate-300';

              return (
                <div key={idx} className="grid grid-cols-2 border-b border-slate-100 last:border-b-0">
                  <div className={`flex min-w-0 border-r border-slate-200 px-2 py-0.5 ${leftCls}`}>
                    <span className="mr-2 w-8 shrink-0 select-none text-right text-[10px] text-slate-400">
                      {row.left?.oldLineNumber ?? ''}
                    </span>
                    <span className="mr-1.5 w-3 shrink-0 select-none font-bold">
                      {row.left?.type === 'remove' ? '−' : ' '}
                    </span>
                    <span className="min-w-0 break-words whitespace-pre-wrap">
                      {row.left?.text ?? ''}
                    </span>
                  </div>
                  <div className={`flex min-w-0 px-2 py-0.5 ${rightCls}`}>
                    <span className="mr-2 w-8 shrink-0 select-none text-right text-[10px] text-slate-400">
                      {row.right?.newLineNumber ?? ''}
                    </span>
                    <span className="mr-1.5 w-3 shrink-0 select-none font-bold">
                      {row.right?.type === 'add' ? '+' : ' '}
                    </span>
                    <span className="min-w-0 break-words whitespace-pre-wrap">
                      {row.right?.text ?? ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="max-h-[420px] overflow-auto rounded-xl border border-slate-200 bg-white font-mono text-[11px] leading-5">
          {viewMode === 'compact'
            ? compactBlocks.map((block, idx) =>
                block.kind === 'collapsed' ? (
                  <div
                    key={`col-${idx}`}
                    className="border-y border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-sans text-slate-500"
                  >
                    … {block.hiddenCount} {tr('unveränderte Zeilen ausgeblendet (ab Zeile')}{' '}
                    {block.startOldLine}) …
                  </div>
                ) : (
                  <div
                    key={`line-${idx}`}
                    className={`flex px-2 py-0.5 ${
                      block.line.type === 'add'
                        ? 'bg-emerald-50 text-emerald-950'
                        : block.line.type === 'remove'
                          ? 'bg-rose-50 text-rose-950'
                          : 'bg-white text-slate-700'
                    }`}
                  >
                    <span className="mr-1.5 w-8 shrink-0 select-none text-right text-[10px] text-slate-400">
                      {block.line.oldLineNumber ?? ''}
                    </span>
                    <span className="mr-2 w-8 shrink-0 select-none text-right text-[10px] text-slate-400">
                      {block.line.newLineNumber ?? ''}
                    </span>
                    <span className="mr-1.5 w-3 shrink-0 select-none font-bold">
                      {block.line.type === 'add'
                        ? '+'
                        : block.line.type === 'remove'
                          ? '−'
                          : ' '}
                    </span>
                    <span className="min-w-0 break-words whitespace-pre-wrap">
                      {block.line.text}
                    </span>
                  </div>
                ),
              )
            : diff.lines.map((line, idx) => (
                <div
                  key={`full-${idx}`}
                  className={`flex px-2 py-0.5 ${
                    line.type === 'add'
                      ? 'bg-emerald-50 text-emerald-950'
                      : line.type === 'remove'
                        ? 'bg-rose-50 text-rose-950'
                        : 'bg-white text-slate-700'
                  }`}
                >
                  <span className="mr-1.5 w-8 shrink-0 select-none text-right text-[10px] text-slate-400">
                    {line.oldLineNumber ?? ''}
                  </span>
                  <span className="mr-2 w-8 shrink-0 select-none text-right text-[10px] text-slate-400">
                    {line.newLineNumber ?? ''}
                  </span>
                  <span className="mr-1.5 w-3 shrink-0 select-none font-bold">
                    {line.type === 'add' ? '+' : line.type === 'remove' ? '−' : ' '}
                  </span>
                  <span className="min-w-0 break-words whitespace-pre-wrap">{line.text}</span>
                </div>
              ))}
        </div>
      )}
    </div>
  );
};

export interface AdminSystemPromptTabProps {
  onDataChanged?: () => Promise<void> | void;
}

export const AdminSystemPromptTab: React.FC<AdminSystemPromptTabProps> = ({
  onDataChanged,
}) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();

  const [overview, setOverview] = useState<SystemPromptOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [pageOffset, setPageOffset] = useState(0);

  // Meta-prompt model config
  const [metaModelDraft, setMetaModelDraft] = useState('');
  const [savingMetaModel, setSavingMetaModel] = useState(false);
  const [openRouterModels, setOpenRouterModels] = useState<OpenRouterModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  // AI meta-prompt assistant
  const [instructionDraft, setInstructionDraft] = useState('');
  const [generatingEdit, setGeneratingEdit] = useState(false);

  // Draft & Diff state (not live until saved)
  const [draftPromptText, setDraftPromptText] = useState<string | null>(null);
  const [draftComment, setDraftComment] = useState('');
  const [draftValidation, setDraftValidation] = useState<SystemPromptValidationResult | null>(
    null,
  );
  const [repairingDraft, setRepairingDraft] = useState(false);
  const [activatingDraft, setActivatingDraft] = useState(false);

  // Expert manual mode
  const [expertModeOpen, setExpertModeOpen] = useState(false);
  const [expertTextareaValue, setExpertTextareaValue] = useState('');
  const [validatingManual, setValidatingManual] = useState(false);
  const expertTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Sandbox dry-run state
  const [runningSandbox, setRunningSandbox] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<SystemPromptSandboxResultDto | null>(
    null,
  );

  // History modals (Diff Preview, Rollback, Reset Default, Import)
  const [previewVersion, setPreviewVersion] = useState<SystemPromptVersionDto | null>(null);
  const [previewMode, setPreviewMode] = useState<'diff' | 'full'>('diff');
  const [rollbackTarget, setRollbackTarget] = useState<SystemPromptVersionDto | null>(null);
  const [rollbackMode, setRollbackMode] = useState<'switch' | 'clone_new'>('switch');
  const [rollingBack, setRollingBack] = useState(false);

  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetMode, setResetMode] = useState<'switch' | 'clone_new'>('switch');
  const [resettingDefault, setResettingDefault] = useState(false);

  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [importingJson, setImportingJson] = useState(false);

  const loadOverview = useCallback(
    async (opts?: { search?: string; offset?: number }) => {
      const nextSearch = opts?.search ?? appliedSearch;
      const nextOffset = opts?.offset ?? pageOffset;
      setLoading(true);
      try {
        const res = await apiGetAdminSystemPrompts({
          promptKey: 'ride_planner_system',
          search: nextSearch || undefined,
          limit: HISTORY_PAGE_SIZE,
          offset: nextOffset,
        });
        setOverview(res);
        setMetaModelDraft(res.metaPromptModel);
        setExpertTextareaValue((prev) =>
          prev ? prev : res.activeVersion.promptText,
        );
      } catch (err) {
        pushToast(
          'error',
          err instanceof Error ? err.message : 'System-Prompts konnten nicht geladen werden.',
        );
      } finally {
        setLoading(false);
      }
    },
    [appliedSearch, pageOffset, pushToast],
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const activePlaceholdersIntact = useMemo(() => {
    if (!overview) return { found: 0, total: 7 };
    const found = extractPlaceholdersFromPrompt(overview.activeVersion.promptText);
    const required = overview.requiredPlaceholders.map((p) => p.token);
    const intact = required.filter((tok) => found.includes(tok)).length;
    return { found: intact, total: required.length };
  }, [overview]);

  const handleLoadModels = async () => {
    setLoadingModels(true);
    try {
      const res = await apiGetAdminOpenRouterModels();
      setOpenRouterModels(res.models);
      pushToast('success', tr('{{v0}} OpenRouter-Modelle geladen.', { v0: res.models.length }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Modelle konnten nicht geladen werden.',
      );
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSaveMetaModel = async () => {
    setSavingMetaModel(true);
    try {
      const res = await apiUpdateAdminSystemPromptConfig({
        metaPromptModel: metaModelDraft.trim(),
      });
      setMetaModelDraft(res.metaPromptModel);
      pushToast(
        'success',
        res.metaPromptModel
          ? `Meta-Prompt-Modell auf ${res.metaPromptModel} gespeichert.`
          : 'Meta-Prompt nutzt jetzt das Standard-Planungsmodell.',
      );
      await loadOverview();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Meta-Prompt-Modell konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingMetaModel(false);
    }
  };

  const handleProposeEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const instr = instructionDraft.trim();
    if (instr.length < 3) {
      pushToast('warning', 'Bitte beschreiben Sie die gewünschte Änderung in mindestens 3 Zeichen.');
      return;
    }
    setGeneratingEdit(true);
    setSandboxResult(null);
    try {
      const res = await apiProposeAdminSystemPromptEdit({
        promptKey: 'ride_planner_system',
        instruction: instr,
        modelOverride: metaModelDraft.trim() || undefined,
      });
      setDraftPromptText(res.draftPromptText);
      setDraftComment(instr);
      setDraftValidation(res.validation);
      setExpertTextareaValue(res.draftPromptText);
      if (res.validation.valid) {
        pushToast(
          'success',
          tr('KI-Entwurf generiert (+{{v0}} / -{{v1}} Zeilen). Bitte Diff prüfen vor Aktivierung.', { v0: res.diffStats.addedLines, v1: res.diffStats.removedLines }),
        );
      } else {
        pushToast(
          'warning',
          'KI-Entwurf generiert, aber die Platzhalter-/Strukturprüfung hat Fehler gemeldet. Bitte reparieren vor Aktivierung.',
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'KI-Änderungsvorschlag fehlgeschlagen.',
      );
    } finally {
      setGeneratingEdit(false);
    }
  };

  const handleValidateManualDraft = async () => {
    if (!overview) return;
    setValidatingManual(true);
    setSandboxResult(null);
    try {
      const res = await apiValidateAdminSystemPromptDraft({
        promptText: expertTextareaValue,
        baselineText: overview.activeVersion.promptText,
      });
      setDraftPromptText(expertTextareaValue);
      setDraftValidation(res.validation);
      if (!draftComment.trim()) {
        setDraftComment('Manuelle Anpassung im Experten-Modus');
      }
      if (res.validation.valid) {
        pushToast('success', 'Manueller Entwurf geprüft — bereit zur Aktivierung nach Diff-Prüfung.');
      } else {
        pushToast('warning', 'Im manuellen Entwurf wurden Platzhalter- oder Strukturfehler erkannt.');
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Prüfung des Entwurfs fehlgeschlagen.',
      );
    } finally {
      setValidatingManual(false);
    }
  };

  const handleRepairDraft = async () => {
    if (!draftPromptText || !overview) return;
    setRepairingDraft(true);
    try {
      const res = await apiRepairAdminSystemPromptDraft({
        promptKey: 'ride_planner_system',
        basePromptText: overview.activeVersion.promptText,
        draftPromptText,
        changeInstruction: draftComment || instructionDraft,
        modelOverride: metaModelDraft.trim() || undefined,
      });
      setDraftPromptText(res.repairedPromptText);
      setExpertTextareaValue(res.repairedPromptText);
      setDraftValidation(res.validation);
      if (res.validation.valid) {
        pushToast('success', 'Entwurf automatisch repariert — alle Pflicht-Platzhalter sind wieder intakt.');
      } else {
        pushToast('warning', 'Teilweise repariert; bitte restliche Hinweise manuell prüfen.');
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Automatische Reparatur fehlgeschlagen.',
      );
    } finally {
      setRepairingDraft(false);
    }
  };

  const handleInsertPlaceholder = (token: string) => {
    const el = expertTextareaRef.current;
    const maxLen = overview?.maxLength ?? 30_000;
    if (!el) {
      if (expertTextareaValue.length + token.length > maxLen) {
        pushToast('error', tr('Maximale Länge von {{v0}} Zeichen erreicht.', { v0: maxLen.toLocaleString('de-DE') }));
        return;
      }
      setExpertTextareaValue((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? expertTextareaValue.length;
    const end = el.selectionEnd ?? expertTextareaValue.length;
    const nextVal = `${expertTextareaValue.slice(0, start)}${token}${expertTextareaValue.slice(end)}`;
    if (nextVal.length > maxLen) {
      pushToast('error', tr('Maximale Länge von {{v0}} Zeichen erreicht.', { v0: maxLen.toLocaleString('de-DE') }));
      return;
    }
    setExpertTextareaValue(nextVal);
    const cursorPos = start + token.length;
    requestAnimationFrame(() => {
      if (!expertTextareaRef.current) return;
      expertTextareaRef.current.focus();
      expertTextareaRef.current.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const handleActivateDraft = async () => {
    if (!draftPromptText || !draftValidation?.valid) return;
    setActivatingDraft(true);
    try {
      const res = await apiCreateAdminSystemPromptVersion({
        promptKey: 'ride_planner_system',
        promptText: draftPromptText,
        changeInstruction: draftComment.trim() || instructionDraft.trim() || undefined,
      });
      setDraftPromptText(null);
      setDraftValidation(null);
      setDraftComment('');
      setInstructionDraft('');
      setSandboxResult(null);
      setExpertTextareaValue(res.version.promptText);
      pushToast(
        'success',
        tr('Version v{{v0}} gespeichert und sofort für die KI-Planung aktiviert.', { v0: res.version.versionNumber }),
      );
      await loadOverview({ offset: 0 });
      setPageOffset(0);
      await onDataChanged?.();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Speichern & Aktivieren fehlgeschlagen.',
      );
    } finally {
      setActivatingDraft(false);
    }
  };

  const handleRunSandboxTest = async () => {
    const promptToTest = draftPromptText ?? overview?.activeVersion.promptText;
    if (!promptToTest) return;
    setRunningSandbox(true);
    setSandboxResult(null);
    try {
      const res = await apiRunAdminSystemPromptSandbox({
        promptText: promptToTest,
      });
      setSandboxResult(res);
      if (res.ok) {
        pushToast(
          'success',
          tr('Sandbox-Testlauf erfolgreich: {{v0}} Fahrten, {{v1}} Fahrzeugwechsel, {{v2}} Min. Leerfahrt.', { v0: res.ridesCount, v1: res.vehicleSwitchesCount, v2: res.estimatedTotalEmptyDriveMin }),
        );
      } else {
        pushToast(
          'warning',
          'Sandbox-Testlauf lieferte ungültiges JSON/Schema — Details im Ergebnispanel.',
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Sandbox-Testlauf fehlgeschlagen.',
      );
    } finally {
      setRunningSandbox(false);
    }
  };

  const handleConfirmRollback = async () => {
    if (!rollbackTarget) return;
    setRollingBack(true);
    try {
      const res = await apiActivateAdminSystemPromptVersion(rollbackTarget.id, {
        mode: rollbackMode,
      });
      setRollbackTarget(null);
      setDraftPromptText(null);
      setDraftValidation(null);
      setSandboxResult(null);
      setExpertTextareaValue(res.version.promptText);
      pushToast(
        'success',
        rollbackMode === 'clone_new'
          ? `Stand von v${rollbackTarget.versionNumber} als neue Version v${res.version.versionNumber} aktiviert.`
          : `Rollback ausgeführt: Version v${res.version.versionNumber} ist jetzt aktiv.`,
      );
      await loadOverview();
      await onDataChanged?.();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Rollback fehlgeschlagen.',
      );
    } finally {
      setRollingBack(false);
    }
  };

  const handleConfirmResetDefault = async () => {
    setResettingDefault(true);
    try {
      const res = await apiResetAdminSystemPromptDefault({
        promptKey: 'ride_planner_system',
        mode: resetMode,
      });
      setResetModalOpen(false);
      setDraftPromptText(null);
      setDraftValidation(null);
      setSandboxResult(null);
      setExpertTextareaValue(res.version.promptText);
      pushToast(
        'success',
        tr('System-Standard (v{{v0}}) ist jetzt aktiv.', { v0: res.version.versionNumber }),
      );
      await loadOverview();
      await onDataChanged?.();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Zurücksetzen auf System-Standard fehlgeschlagen.',
      );
    } finally {
      setResettingDefault(false);
    }
  };

  const handleExportJson = async () => {
    try {
      const res = await apiExportAdminSystemPrompts('ride_planner_system');
      pushToast(
        'success',
        tr('Exportiert: {{v0}} ({{v1}} Versionen).', { v0: res.filename, v1: res.bundle.versions.length }),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'JSON-Export fehlgeschlagen.',
      );
    }
  };

  const handleImportFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingJson(true);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as {
        promptKey?: string;
        promptText?: string;
        changeInstruction?: string;
        versions?: Array<{ promptText?: string; changeInstruction?: string }>;
      };

      let payload: Parameters<typeof apiImportAdminSystemPrompts>[0];
      if (Array.isArray(parsed.versions) && parsed.versions.length > 0) {
        payload = {
          promptKey: 'ride_planner_system',
          versions: parsed.versions
            .filter((v): v is { promptText: string; changeInstruction?: string } =>
              typeof v?.promptText === 'string' && v.promptText.trim().length > 0,
            )
            .map((v) => ({
              promptText: v.promptText,
              changeInstruction: v.changeInstruction,
            })),
          activateLatest: true,
        };
      } else if (typeof parsed.promptText === 'string' && parsed.promptText.trim()) {
        payload = {
          promptKey: 'ride_planner_system',
          promptText: parsed.promptText,
          changeInstruction: parsed.changeInstruction || `JSON-Import (${file.name})`,
          activateLatest: true,
        };
      } else {
        throw new Error('JSON-Datei enthält weder „promptText“ noch ein „versions“-Array.');
      }

      const res = await apiImportAdminSystemPrompts(payload);
      setExpertTextareaValue(res.activatedVersion.promptText);
      pushToast(
        'success',
        tr('{{v0}} Version(en) importiert. Version v{{v1}} ist jetzt aktiv.', { v0: res.importedVersions.length, v1: res.activatedVersion.versionNumber }),
      );
      setPageOffset(0);
      await loadOverview({ offset: 0 });
      await onDataChanged?.();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'JSON-Import fehlgeschlagen.',
      );
    } finally {
      setImportingJson(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPageOffset(0);
    setAppliedSearch(searchInput.trim());
  };

  const active = overview?.activeVersion;
  const draftDiff = useMemo(() => {
    if (draftPromptText === null || !active) return null;
    return computeLineDiff(active.promptText, draftPromptText);
  }, [active, draftPromptText]);

  const totalPages = overview
    ? Math.max(1, Math.ceil(overview.totalVersionsCount / HISTORY_PAGE_SIZE))
    : 1;
  const currentPage = Math.floor(pageOffset / HISTORY_PAGE_SIZE) + 1;

  return (
    <div className="space-y-6">
      <SectionCard
        tone="indigo"
        icon={<Sparkles className="h-4.5 w-4.5" />}
        title={tr('KI-System-Prompt-Verwaltung & Meta-Prompting')}
        subtitle={tr('Passen Sie Prioritäten und Gewichtungen der KI-Planung per natürlicher Spracheingabe an – abgesichert durch Platzhalter-Guardrails, Zeilen-Diff, Sandbox-Testlauf und lückenlose Versionierung.')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ContextHelpLink category="admin-portal" entryId="admin-system-prompts" />
            {active && (
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  active.isFactoryDefault
                    ? 'border-slate-200 bg-white text-slate-700'
                    : 'border-indigo-200 bg-indigo-50 text-indigo-800'
                }`}
              >
                v{active.versionNumber} {tr('aktiv ·')}{' '}
                {active.isFactoryDefault ? tr('System-Standard') : tr('Angepasst')}
              </span>
            )}
          </div>
        }
      >
        {loading && !overview ? (
          <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tr('Lade System-Prompt-Versionen…')}</span>
          </div>
        ) : overview && active ? (
          <div className="space-y-6">
            {/* 1. Aktive Version & Aktionsleiste */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                      v{active.versionNumber}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">
                      {tr('aktiv seit')}{' '}{formatDateTimeDe(active.createdAt)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        activePlaceholdersIntact.found === activePlaceholdersIntact.total
                          ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {activePlaceholdersIntact.found}/{activePlaceholdersIntact.total} {tr('Platzhalter intakt')}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {active.charCount.toLocaleString('de-DE')} {tr('Zeichen')}</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">{tr('Änderungsnotiz:')}</span>{' '}
                    {active.changeInstruction}
                    {active.createdByName ? tr('· von {{v0}}', { v0: active.createdByName }) : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExpertModeOpen((p) => !p);
                      if (!expertModeOpen && draftPromptText === null) {
                        setExpertTextareaValue(active.promptText);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      expertModeOpen
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>{expertModeOpen ? tr('Experten-Modus schließen') : tr('Experten-Modus')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setResetModalOpen(true)}
                    disabled={active.versionNumber === 1 && active.isFactoryDefault}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{tr('Auf System-Standard (v1) zurücksetzen')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExportJson()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{tr('JSON Export')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => importFileRef.current?.click()}
                    disabled={importingJson}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{importingJson ? tr('Importiere…') : tr('JSON Import')}</span>
                  </button>
                  <input
                    ref={importFileRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handleImportFileSelected(e)}
                    className="hidden"
                  />
                </div>
              </div>
            </div>

            {/* 2. KI-Änderungsassistent (Meta-Prompt) */}
            <form
              onSubmit={(e) => void handleProposeEdit(e)}
              className="space-y-4 rounded-xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/50 via-white to-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wand2 className="h-4 w-4 text-indigo-700" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    {tr('KI-Änderungsassistent (Meta-Prompting)')}</h3>
                </div>
                {!overview.hasApiKey && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                    {tr('Kein OpenRouter API-Key gesetzt')}</span>
                )}
              </div>

              {/* Meta-Prompt-Modell Konfiguration */}
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="min-w-[240px] flex-1">
                    <label
                      htmlFor="meta-prompt-model-input"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      {tr('Meta-Prompt-Modell (leer = aktives Planungsmodell:')}{' '}
                      <code className="font-mono text-indigo-700">
                        {overview.effectiveMetaPromptModel}
                      </code>
                      )
                    </label>
                    <input
                      id="meta-prompt-model-input"
                      type="text"
                      value={metaModelDraft}
                      onChange={(e) => setMetaModelDraft(e.target.value)}
                      placeholder={`Standard (${overview.effectiveMetaPromptModel})`}
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleLoadModels()}
                      disabled={loadingModels}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {loadingModels ? tr('Lade…') : tr('OpenRouter-Modelle')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveMetaModel()}
                      disabled={savingMetaModel}
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      {savingMetaModel ? tr('Speichere…') : tr('Modell speichern')}
                    </button>
                  </div>
                </div>
                {openRouterModels.length > 0 && (
                  <select
                    value={metaModelDraft}
                    onChange={(e) => setMetaModelDraft(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 p-1.5 font-mono text-xs"
                  >
                    <option value="">{tr('— Standard-Planungsmodell verwenden —')}</option>
                    {openRouterModels.slice(0, 120).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id}
                        {m.promptPricePerMillion ? ` (${m.promptPricePerMillion})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label
                  htmlFor="meta-prompt-instruction-textarea"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  {tr('Gewünschte Änderung beschreiben')}</label>
                <textarea
                  id="meta-prompt-instruction-textarea"
                  rows={3}
                  value={instructionDraft}
                  onChange={(e) => setInstructionDraft(e.target.value)}
                  placeholder={tr('z. B. „Gewichte minimale Fahrzeugwechsel höher als kurze Anfahrtswege und priorisiere Prüfungskandidaten stärker.“')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-indigo-600 focus:outline-none"
                />

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500">{tr('Beispiele:')}</span>
                  {EXAMPLE_INSTRUCTIONS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setInstructionDraft(chip)}
                      className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-indigo-800 transition hover:border-indigo-400 hover:bg-indigo-50"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500">
                  {tr('Der Entwurf wird zunächst nur als')}{' '}<strong>{tr('Diff-Vorschau')}</strong> {tr('erzeugt und erst nach Ihrer Bestätigung live geschaltet.')}</p>
                <button
                  type="submit"
                  disabled={generatingEdit || !overview.hasApiKey || instructionDraft.trim().length < 3}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {generatingEdit ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wand2 className="h-4 w-4" />
                  )}
                  <span>
                    {generatingEdit
                      ? tr('Generiere Änderungsvorschlag…')
                      : tr('Änderungsvorschlag per KI generieren')}
                  </span>
                </button>
              </div>
            </form>

            {/* 3. Optionaler Experten-Modus */}
            {expertModeOpen && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/75 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold tracking-wide text-slate-800 uppercase">
                      {tr('Experten-Modus: Direkte Prompt-Bearbeitung')}</h3>
                    <p className="text-[11px] text-slate-500">
                      {tr('Direkte Textänderung mit Pflicht-Validierung vor Aktivierung. Klick auf einen Platzhalter fügt diesen an der Cursorposition ein.')}</p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-600">
                    {expertTextareaValue.length.toLocaleString('de-DE')} /{' '}
                    {overview.maxLength.toLocaleString('de-DE')} {tr('Zeichen')}</span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {overview.requiredPlaceholders.map((ph) => (
                    <button
                      key={ph.token}
                      type="button"
                      title={ph.description}
                      onClick={() => handleInsertPlaceholder(ph.token)}
                      className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-800"
                    >
                      {ph.token}
                    </button>
                  ))}
                </div>

                <textarea
                  ref={expertTextareaRef}
                  rows={14}
                  maxLength={overview.maxLength}
                  value={expertTextareaValue}
                  onChange={(e) => setExpertTextareaValue(e.target.value)}
                  className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-indigo-600 focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setExpertTextareaValue(active.promptText)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {tr('Aktive Version neu laden')}</button>
                  <button
                    type="button"
                    onClick={() => void handleValidateManualDraft()}
                    disabled={validatingManual}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    {validatingManual ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileDiff className="h-3.5 w-3.5" />
                    )}
                    <span>{tr('Entwurf prüfen & Diff anzeigen')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* 4. Diff-Vorschau, Guardrails, Sandbox-Test & Aktivierung */}
            {draftPromptText !== null && draftValidation && (
              <div className="space-y-4 rounded-xl border-2 border-indigo-200 bg-white p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <FileDiff className="h-4.5 w-4.5 text-indigo-700" />
                    <h3 className="text-sm font-bold text-slate-900">
                      {tr('Diff-Vorschau & Sicherheitsprüfung (Entwurf vs. v')}{active.versionNumber})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPromptText(null);
                      setDraftValidation(null);
                      setSandboxResult(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{tr('Entwurf verwerfen')}</span>
                  </button>
                </div>

                {/* Guardrail Status Banner */}
                {!draftValidation.valid ? (
                  <div className="space-y-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-950">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0 text-rose-600" />
                        <div className="space-y-1">
                          <p className="font-bold">
                            {tr('Aktivierung blockiert: Platzhalter- oder Strukturprüfung fehlgeschlagen')}</p>
                          <ul className="list-disc space-y-0.5 pl-4">
                            {draftValidation.errors.map((err, idx) => (
                              <li key={idx}>{err}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>

                    {(draftValidation.missingPlaceholders.length > 0 ||
                      draftValidation.corruptedPlaceholders.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="font-semibold">{tr('Betroffene Platzhalter:')}</span>
                        {draftValidation.missingPlaceholders.map((tok) => (
                          <code
                            key={`miss-${tok}`}
                            className="rounded border border-rose-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-800"
                          >
                            fehlt: {tok}
                          </code>
                        ))}
                        {draftValidation.corruptedPlaceholders.map((tok) => (
                          <code
                            key={`corr-${tok}`}
                            className="rounded border border-rose-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-800"
                          >
                            fehlerhaft: {tok}
                          </code>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleRepairDraft()}
                        disabled={repairingDraft}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                      >
                        {repairingDraft ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Wrench className="h-3.5 w-3.5" />
                        )}
                        <span>{repairingDraft ? tr('Repariere…') : tr('Automatisch reparieren')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExpertTextareaValue(draftPromptText);
                          setExpertModeOpen(true);
                        }}
                        className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                      >
                        {tr('Im Experten-Modus korrigieren')}</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      <strong>{tr('Alle Schutzprüfungen bestanden:')}</strong>{' '}
                      {draftValidation.requiredPlaceholders.length} {tr('Pflicht-Platzhalter und JSON-Ausgabeformat (')}{' '}<code className="font-mono">planned_rides</code>,{' '}
                      <code className="font-mono">unscheduled_students</code>,{' '}
                      <code className="font-mono">summary</code>{tr(') sind vollständig erhalten.')}</span>
                  </div>
                )}

                {draftValidation.warnings.length > 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <ul className="list-disc space-y-0.5 pl-4">
                      {draftValidation.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Diff Viewer */}
                <PromptDiffViewer
                  beforeText={active.promptText}
                  afterText={draftPromptText}
                  beforeLabel={`Vorher (Aktiv v${active.versionNumber})`}
                  afterLabel="Nachher (Entwurf)"
                />

                {/* Optional Sandbox Dry-Run */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                        <FlaskConical className="h-3.5 w-3.5 text-teal-700" />
                        <span>{tr('Optionale Test-Planung (Sandbox / Dry-Run ohne DB-Speicherung)')}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {tr('Datenbasis:')}{' '}{describeSnapshotSource(overview.latestSnapshot)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRunSandboxTest()}
                      disabled={runningSandbox || !overview.hasApiKey}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {runningSandbox ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FlaskConical className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {runningSandbox
                          ? tr('Sandbox-Testlauf läuft…')
                          : tr('Testlauf mit letztem Planungs-Snapshot')}
                      </span>
                    </button>
                  </div>

                  {sandboxResult && (
                    <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-semibold ${
                              sandboxResult.ok
                                ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border border-rose-200 bg-rose-50 text-rose-800'
                            }`}
                          >
                            {sandboxResult.ok ? tr('Valides KI-JSON') : tr('Schema-/JSON-Fehler')}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {sandboxResult.model} · {(sandboxResult.durationMs / 1000).toFixed(1)} s
                          </span>
                        </div>
                      </div>

                      {sandboxResult.schemaErrors.length > 0 && (
                        <ul className="list-disc space-y-0.5 pl-4 text-rose-700">
                          {sandboxResult.schemaErrors.map((e, i) => (
                            <li key={i}>{e}</li>
                          ))}
                        </ul>
                      )}

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-500">{tr('Geplante Fahrten')}</div>
                          <div className="font-mono text-sm font-bold text-slate-900">
                            {sandboxResult.ridesCount}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-500">{tr('Ungeplant')}</div>
                          <div className="font-mono text-sm font-bold text-slate-900">
                            {sandboxResult.unscheduledCount}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-500">{tr('Leerfahrt gesamt')}</div>
                          <div className="font-mono text-sm font-bold text-slate-900">
                            {sandboxResult.estimatedTotalEmptyDriveMin} {tr('Min.')}</div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-500">{tr('Fahrzeugwechsel')}</div>
                          <div className="font-mono text-sm font-bold text-slate-900">
                            {sandboxResult.vehicleSwitchesCount}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-500">{tr('Verbundblöcke')}</div>
                          <div className="font-mono text-sm font-bold text-slate-900">
                            {sandboxResult.combinedBlocksCount}
                          </div>
                        </div>
                      </div>

                      {(sandboxResult.vehicleBlocksNote || sandboxResult.notes) && (
                        <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700">
                          <strong>{tr('KI-Notiz:')}</strong>{' '}
                          {[sandboxResult.vehicleBlocksNote, sandboxResult.notes]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}

                      {sandboxResult.ridesPreview.length > 0 && (
                        <div className="max-h-48 overflow-auto rounded-lg border border-slate-200">
                          <table className="w-full text-left text-[11px]">
                            <thead className="bg-slate-50 text-slate-500">
                              <tr>
                                <th className="px-2 py-1">{tr('Datum / Zeit')}</th>
                                <th className="px-2 py-1">{tr('Schüler')}</th>
                                <th className="px-2 py-1">{tr('Fahrzeug')}</th>
                                <th className="px-2 py-1">{tr('Begründung')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {sandboxResult.ridesPreview.map((r, i) => (
                                <tr key={i}>
                                  <td className="px-2 py-1 font-mono whitespace-nowrap">
                                    {r.date} {r.startTime}–{r.endTime}
                                  </td>
                                  <td className="px-2 py-1 font-mono">{r.studentId}</td>
                                  <td className="px-2 py-1 font-mono">
                                    {r.vehicleId}
                                    {r.secondaryVehicleId ? `+${r.secondaryVehicleId}` : ''}
                                  </td>
                                  <td className="px-2 py-1 text-slate-600">{r.routeChainReason}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      <details className="text-[11px]">
                        <summary className="cursor-pointer font-semibold text-slate-600 hover:text-slate-900">
                          {tr('Roh-JSON-Antwort aus Sandbox anzeigen')}</summary>
                        <pre className="mt-1.5 max-h-48 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-2.5 font-mono text-[10px] text-slate-100">
                          {sandboxResult.rawResponsePreview}
                        </pre>
                      </details>
                    </div>
                  )}
                </div>

                {/* Activation footer */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-200 pt-3">
                  <div className="min-w-[260px] flex-1">
                    <label
                      htmlFor="draft-version-comment-input"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      {tr('Änderungsnotiz / Kurzkommentar für die Versionshistorie (optional)')}</label>
                    <input
                      id="draft-version-comment-input"
                      type="text"
                      maxLength={500}
                      value={draftComment}
                      onChange={(e) => setDraftComment(e.target.value)}
                      placeholder={tr('z. B. Priorität auf minimale Fahrzeugwechsel erhöht')}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleActivateDraft()}
                    disabled={
                      activatingDraft ||
                      !draftValidation.valid ||
                      !draftDiff?.stats.hasChanges
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {activatingDraft ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    <span>{tr('Als neue Version speichern & aktivieren')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </SectionCard>

      {/* 5. Unveränderliche Versionshistorie & Ein-Klick-Rollback */}
      {overview && active && (
        <SectionCard
          tone="slate"
          icon={<History className="h-4.5 w-4.5" />}
          title={tr('Unveränderliche Versionshistorie & Ein-Klick-Rollback')}
          subtitle={tr('Jede Änderung erzeugt eine neue fortlaufende Version. Über „Diff / Vorschau“ prüfen Sie Änderungen gegenüber der aktiven Version und können jederzeit per Klick zurückkehren.')}
          action={
            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
              {overview.totalVersionsCount} {tr('Version(en)')}</span>
          }
        >
          <div className="space-y-4">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <div className="relative min-w-[240px] flex-1 max-w-md">
                <Search className="absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    if (e.target.value === '') {
                      setPageOffset(0);
                      setAppliedSearch('');
                    }
                  }}
                  placeholder={tr('Nach Änderungsnotiz oder Version (z. B. v3) suchen…')}
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {tr('Suchen')}</button>
                {appliedSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setAppliedSearch('');
                      setPageOffset(0);
                    }}
                    className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200"
                  >
                    {tr('Filter zurücksetzen')}</button>
                )}
              </div>
            </form>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase">
                  <tr>
                    <th className="px-3.5 py-2.5">{tr('Version')}</th>
                    <th className="px-3.5 py-2.5">{tr('Zeitstempel')}</th>
                    <th className="px-3.5 py-2.5">{tr('Änderungsbeschreibung')}</th>
                    <th className="px-3.5 py-2.5">{tr('Länge')}</th>
                    <th className="px-3.5 py-2.5 text-right">{tr('Aktionen')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.versions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        {tr('Keine passenden Prompt-Versionen gefunden.')}</td>
                    </tr>
                  ) : (
                    overview.versions.map((ver) => (
                      <tr
                        key={ver.id}
                        className={ver.isActive ? 'bg-indigo-50/40' : 'hover:bg-slate-50/70'}
                      >
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono font-bold text-slate-800">
                              v{ver.versionNumber}
                            </span>
                            {ver.isActive && (
                              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                {tr('Aktiv')}</span>
                            )}
                            {ver.versionNumber === 1 && ver.isFactoryDefault && (
                              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600">
                                {tr('Werkszustand')}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-600">
                          <div>{formatDateTimeDe(ver.createdAt)}</div>
                          {ver.createdByName && (
                            <div className="text-[10px] text-slate-400">{ver.createdByName}</div>
                          )}
                        </td>
                        <td className="max-w-md px-3.5 py-2.5 text-slate-800">
                          {ver.changeInstruction}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono whitespace-nowrap text-slate-500">
                          {ver.charCount.toLocaleString('de-DE')} Z.
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewVersion(ver);
                                setPreviewMode(ver.isActive ? 'full' : 'diff');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>{ver.isActive ? tr('Anzeigen') : tr('Diff / Vorschau')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={ver.isActive}
                              onClick={() => {
                                setRollbackMode('switch');
                                setRollbackTarget(ver);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                              <span>{tr('Rollback')}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {overview.totalVersionsCount > HISTORY_PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  {tr('Seite')}{' '}{currentPage} von {totalPages} ({overview.totalVersionsCount} {tr('Versionen)')}</span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pageOffset === 0}
                    onClick={() => setPageOffset((prev) => Math.max(0, prev - HISTORY_PAGE_SIZE))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>{tr('Zurück')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={pageOffset + HISTORY_PAGE_SIZE >= overview.totalVersionsCount}
                    onClick={() => setPageOffset((prev) => prev + HISTORY_PAGE_SIZE)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <span>{tr('Weiter')}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {/* Diff / Preview Modal for historical version */}
      <Modal
        isOpen={Boolean(previewVersion)}
        title={
          previewVersion
            ? tr('Version v{{v0}}{{v1}}', { v0: previewVersion.versionNumber, v1: previewVersion.isActive ? ' (Aktiv)' : ` vs. Aktiv (v${active?.versionNumber ?? 1})` })
            : ''
        }
        subtitle={previewVersion ? `${formatDateTimeDe(previewVersion.createdAt)} · ${previewVersion.changeInstruction}` : undefined}
        onClose={() => setPreviewVersion(null)}
        maxWidthClass="max-w-5xl"
        footer={
          previewVersion ? (
            <>
              <button
                type="button"
                onClick={() => setPreviewVersion(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {tr('Schließen')}</button>
              {!previewVersion.isActive && (
                <button
                  type="button"
                  onClick={() => {
                    const target = previewVersion;
                    setPreviewVersion(null);
                    setRollbackMode('switch');
                    setRollbackTarget(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>{tr('Auf v')}{previewVersion.versionNumber} {tr('zurückkehren')}</span>
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {previewVersion && active && (
          <div className="space-y-3">
            {!previewVersion.isActive && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setPreviewMode('diff')}
                  className={`rounded-md px-3 py-1 transition ${
                    previewMode === 'diff' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tr('Diff vs. Aktiv (v')}{active.versionNumber})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('full')}
                  className={`rounded-md px-3 py-1 transition ${
                    previewMode === 'full' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tr('Volltext v')}{previewVersion.versionNumber}
                </button>
              </div>
            )}

            {previewMode === 'diff' && !previewVersion.isActive ? (
              <PromptDiffViewer
                beforeText={active.promptText}
                afterText={previewVersion.promptText}
                beforeLabel={`Aktiv (v${active.versionNumber})`}
                afterLabel={`Historie (v${previewVersion.versionNumber})`}
              />
            ) : (
              <pre className="max-h-[460px] overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-800">
                {previewVersion.promptText}
              </pre>
            )}
          </div>
        )}
      </Modal>

      {/* Rollback Confirmation Modal */}
      <Modal
        isOpen={Boolean(rollbackTarget)}
        title={rollbackTarget ? tr('Rollback auf Version v{{v0}}', { v0: rollbackTarget.versionNumber }) : ''}
        onClose={() => setRollbackTarget(null)}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRollbackTarget(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tr('Abbrechen')}</button>
            <button
              type="button"
              onClick={() => void handleConfirmRollback()}
              disabled={rollingBack}
              className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
            >
              {rollingBack ? tr('Aktiviere…') : tr('Rollback jetzt ausführen')}
            </button>
          </>
        }
      >
        {rollbackTarget && (
          <div className="space-y-3 text-xs text-slate-700">
            <p>
              {tr('Gewählte Version:')}{' '}<strong>v{rollbackTarget.versionNumber}</strong> (
              {rollbackTarget.changeInstruction}{tr(') vom')}{' '}{formatDateTimeDe(rollbackTarget.createdAt)}.
            </p>
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="radio"
                  name="rollback-mode"
                  checked={rollbackMode === 'switch'}
                  onChange={() => setRollbackMode('switch')}
                  className="mt-0.5 text-indigo-700"
                />
                <span>
                  <strong>{tr('Version v')}{rollbackTarget.versionNumber} {tr('direkt wieder aktivieren')}</strong>
                  <span className="block text-[11px] text-slate-500">
                    {tr('Schaltet die bestehende Historien-Version sofort wieder produktiv.')}</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="radio"
                  name="rollback-mode"
                  checked={rollbackMode === 'clone_new'}
                  onChange={() => setRollbackMode('clone_new')}
                  className="mt-0.5 text-indigo-700"
                />
                <span>
                  <strong>{tr('Als neue Version klonen & aktivieren (lückenlose Chronologie)')}</strong>
                  <span className="block text-[11px] text-slate-500">
                    {tr('Erzeugt eine neue fortlaufende Versionsnummer mit dem exakten Inhalt von v')}{' '}{rollbackTarget.versionNumber}.
                  </span>
                </span>
              </label>
            </div>
          </div>
        )}
      </Modal>

      {/* Reset to Factory Default (v1) Modal */}
      <Modal
        isOpen={resetModalOpen}
        title={tr('Auf System-Standard (v1) zurücksetzen')}
        onClose={() => setResetModalOpen(false)}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setResetModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tr('Abbrechen')}</button>
            <button
              type="button"
              onClick={() => void handleConfirmResetDefault()}
              disabled={resettingDefault}
              className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {resettingDefault ? tr('Setze zurück…') : tr('Auf System-Standard zurücksetzen')}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs text-slate-700">
          <p>
            {tr('Möchten Sie den mitgelieferten Werkszustand (')}<code className="font-mono">v1</code>{tr(') wieder für alle KI-Planungsläufe aktivieren? Alle bisherigen Versionen bleiben dauerhaft in der Historie erhalten.')}</p>
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="radio"
                name="reset-mode"
                checked={resetMode === 'switch'}
                onChange={() => setResetMode('switch')}
                className="mt-0.5 text-amber-600"
              />
              <span>
                <strong>{tr('Werkszustand (v1) direkt reaktivieren')}</strong>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="radio"
                name="reset-mode"
                checked={resetMode === 'clone_new'}
                onChange={() => setResetMode('clone_new')}
                className="mt-0.5 text-amber-600"
              />
              <span>
                <strong>{tr('Als neue fortlaufende Version speichern & aktivieren')}</strong>
              </span>
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
};
