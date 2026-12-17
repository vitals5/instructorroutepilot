import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import { ALL_LICENSE_CLASSES, LICENSE_CLASS_LABELS } from '../../domain/trainingRules';
import {
  apiCancelStudentImportSession,
  apiDeleteStudentImportTemplate,
  apiExecuteStudentImport,
  apiGetStudentImportBatches,
  apiGetStudentImportGeocodingStatus,
  apiGetStudentImportSampleCsv,
  apiGetStudentImportTemplates,
  apiPreviewStudentImport,
  apiReparseStudentImportFile,
  apiRollbackStudentImportBatch,
  apiSuggestStudentImportMapping,
  apiUploadStudentImportFile,
} from '../../services/apiClient';
import { exportTextToFile } from '../../services/routing';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  CsvAiPrivacyPreviewDto,
  CsvDuplicateStrategy,
  CsvGeocodingStatusDto,
  CsvImportArchiveDecisionDto,
  CsvImportBatchSummaryDto,
  CsvImportExecuteResultDto,
  CsvImportMode,
  CsvImportPreviewResponseDto,
  CsvMappingConfig,
  CsvMappingTemplateDto,
  CsvUploadSessionResponseDto,
  ImportTargetField,
  LicenseClass,
  MaxBlockUnits,
} from '../../types/api';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Modal } from '../common/Modal';
import { useI18n } from '../../store/I18nContext';

interface StudentImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const IMPORT_TARGET_OPTIONS: Array<{ value: ImportTargetField; label: string }> = [
  { value: 'ignore', label: '— Spalte ignorieren —' },
  { value: 'full_name', label: 'Vollständiger Name (z. B. Nachname, Vorname)' },
  { value: 'first_name', label: 'Vorname (wird mit Nachname kombiniert)' },
  { value: 'last_name', label: 'Nachname (wird mit Vorname kombiniert)' },
  { value: 'email', label: 'E-Mail-Adresse (optional)' },
  { value: 'phone', label: 'Telefon / Mobil' },
  { value: 'street', label: 'Straße & Hausnummer' },
  { value: 'postal_code', label: 'PLZ' },
  { value: 'city', label: 'Ort / Stadt' },
  { value: 'postal_city', label: 'PLZ & Ort kombiniert (wird aufgeteilt)' },
  { value: 'full_address', label: 'Gesamtadresse (wird aufgeteilt)' },
  { value: 'license_class', label: 'Führerscheinklasse (B, B197, BE, ...)' },
  { value: 'completed_regular_units', label: 'Absolvierte Übungsstunden' },
  { value: 'completed_overland_units', label: 'Überland-Sonderfahrten' },
  { value: 'completed_highway_units', label: 'Autobahn-Sonderfahrten' },
  { value: 'completed_night_units', label: 'Nacht-/Beleuchtungsfahrten' },
  { value: 'completed_special_units', label: 'Klassen-Sonderfahrten (BE / A)' },
  { value: 'desired_lessons_per_week', label: 'Wunsch-Std. pro Woche' },
  { value: 'max_block_units', label: 'Max. Blockgröße am Stück (1–4 Std.)' },
  { value: 'branch_name', label: 'Filiale (Name)' },
  { value: 'primary_instructor', label: 'Stamm-Fahrlehrer (Name / E-Mail)' },
  { value: 'training_status', label: 'Ausbildungsstatus (aktiv / pausiert / bestanden / archiviert)' },
  { value: 'practical_exam_date', label: 'Prüfungsdatum (TT.MM.JJJJ)' },
  { value: 'notes', label: 'Notiz / Bemerkung' },
];

type WizardStep = 1 | 2 | 3 | 4;
type MappingMode = 'ai' | 'template' | 'manual';

export const StudentImportModal: React.FC<StudentImportModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { tr } = useI18n();
  const { workspace, reloadWorkspace } = useInstructor();
  const { pushToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<WizardStep>(1);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [mappingLoading, setMappingLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [executing, setExecuting] = useState(false);

  const [session, setSession] = useState<CsvUploadSessionResponseDto | null>(null);
  const [templates, setTemplates] = useState<CsvMappingTemplateDto[]>([]);
  const [mappingMode, setMappingMode] = useState<MappingMode>('ai');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [mappingConfig, setMappingConfig] = useState<CsvMappingConfig | null>(null);
  const [privacyPreview, setPrivacyPreview] = useState<CsvAiPrivacyPreviewDto | null>(null);
  const [showPrivacyLog, setShowPrivacyLog] = useState(false);

  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');

  const [preview, setPreview] = useState<CsvImportPreviewResponseDto | null>(null);
  const [previewFilter, setPreviewFilter] = useState<'all' | 'ready' | 'duplicate' | 'error'>('all');
  const [importMode, setImportMode] = useState<CsvImportMode>('partial_add');
  const [suggestArchiveMissing, setSuggestArchiveMissing] = useState(false);
  const [archiveSelections, setArchiveSelections] = useState<
    Record<
      string,
      { selected: boolean; targetStatus: 'archived' | 'passed'; cancelFutureRides: boolean }
    >
  >({});
  const [duplicateStrategy, setDuplicateStrategy] = useState<CsvDuplicateStrategy>('skip');
  const [sendInviteEmails, setSendInviteEmails] = useState(false);
  const [addToFavorites, setAddToFavorites] = useState(true);

  const [executeResult, setExecuteResult] = useState<CsvImportExecuteResultDto | null>(null);
  const [batches, setBatches] = useState<CsvImportBatchSummaryDto[]>([]);
  const [geoStatus, setGeoStatus] = useState<CsvGeocodingStatusDto | null>(null);
  const [showBatchesPanel, setShowBatchesPanel] = useState(false);
  const [rollbackTargetBatch, setRollbackTargetBatch] = useState<string | null>(null);
  const [rollingBack, setRollingBack] = useState(false);

  const resetWizardState = () => {
    setStep(1);
    setSession(null);
    setMappingMode('ai');
    setImportMode('partial_add');
    setSuggestArchiveMissing(false);
    setArchiveSelections({});
    setSelectedTemplateId('');
    setMappingConfig(null);
    setPrivacyPreview(null);
    setShowPrivacyLog(false);
    setSaveAsTemplate(false);
    setTemplateName('');
    setPreview(null);
    setPreviewFilter('all');
    setDuplicateStrategy('skip');
    setSendInviteEmails(false);
    setAddToFavorites(true);
    setExecuteResult(null);
    setRollbackTargetBatch(null);
  };

  useEffect(() => {
    if (!isOpen) return;
    resetWizardState();
    void Promise.all([
      apiGetStudentImportTemplates()
        .then((r) => setTemplates(r.templates))
        .catch(() => {}),
      apiGetStudentImportBatches()
        .then((r) => setBatches(r.batches))
        .catch(() => {}),
    ]);
  }, [isOpen]);

  // Poll geocoding status briefly when on Step 4 while pending > 0
  useEffect(() => {
    if (!isOpen || step !== 4 || !executeResult) return;
    if ((geoStatus?.pendingCount ?? executeResult.summary.geocodingQueuedCount) === 0) return;

    const timer = window.setInterval(() => {
      void apiGetStudentImportGeocodingStatus()
        .then((st) => {
          setGeoStatus({
            pendingCount: st.pendingCount,
            resolvedCount: st.resolvedCount,
            failedCount: st.failedCount,
            skippedCount: st.skippedCount,
          });
          setBatches(st.batches);
          if (st.pendingCount === 0) {
            void reloadWorkspace();
          }
        })
        .catch(() => {});
    }, 3500);
    return () => window.clearInterval(timer);
  }, [isOpen, step, executeResult, geoStatus?.pendingCount, reloadWorkspace]);

  const handleClose = () => {
    if (session?.sessionId && step < 4) {
      void apiCancelStudentImportSession(session.sessionId).catch(() => {});
    }
    onClose();
  };

  const handleDownloadSample = async () => {
    try {
      const csv = await apiGetStudentImportSampleCsv();
      await exportTextToFile('muster-schuelerimport.csv', csv, 'text/csv;charset=utf-8');
      pushToast('success', 'Beispiel-CSV heruntergeladen.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Beispiel-CSV konnte nicht geladen werden.',
      );
    }
  };

  const handleFileSelected = async (file: File) => {
    const lower = file.name.trim().toLowerCase();
    if (lower.endsWith('.xls')) {
      pushToast(
        'error',
        'Älteres .xls-Binärformat wird nicht unterstützt. Bitte als .xlsx oder .csv speichern.',
      );
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      pushToast('error', 'Datei überschreitet das Limit von 5 MB.');
      return;
    }
    setUploading(true);
    try {
      const uploaded = await apiUploadStudentImportFile(file);
      setSession(uploaded);
      setTemplates(uploaded.templates);
      setMappingConfig(null);
      setPrivacyPreview(null);
      setPreview(null);
      if (uploaded.templates.length > 0 && !selectedTemplateId) {
        setSelectedTemplateId(uploaded.templates[0].id);
      }
      pushToast(
        'success',
        tr('{{v0}} Schülerzeilen in „{{v1}}“ erkannt.', { v0: uploaded.dataRowCount, v1: uploaded.fileName }),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Datei konnte nicht geparst werden.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleReparse = async (options: {
    delimiterOverride?: 'auto' | ';' | ',' | '\t';
    sheetName?: string;
    headerRowIndex?: number;
  }) => {
    if (!session) return;
    setUploading(true);
    try {
      const next = await apiReparseStudentImportFile({
        sessionId: session.sessionId,
        ...options,
      });
      setSession(next);
      setMappingConfig(null);
      setPreview(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Erneutes Einlesen fehlgeschlagen.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleProceedToMapping = async () => {
    if (!session) return;
    if (mappingMode === 'template' && !selectedTemplateId) {
      pushToast('error', 'Bitte wählen Sie eine gespeicherte Vorlage aus.');
      return;
    }
    setMappingLoading(true);
    try {
      const res = await apiSuggestStudentImportMapping({
        sessionId: session.sessionId,
        useAi: mappingMode === 'ai',
        templateId: mappingMode === 'template' ? selectedTemplateId : undefined,
        defaultLicenseClass: 'B',
        defaultBranchId:
          workspace?.branches.find((b) => b.isDefaultStart && b.isActive)?.id ??
          workspace?.branches[0]?.id ??
          null,
      });
      setMappingConfig(res.mappingConfig);
      setPrivacyPreview(res.privacyPreview);
      setStep(2);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Spalten-Zuordnung fehlgeschlagen.',
      );
    } finally {
      setMappingLoading(false);
    }
  };

  const initArchiveSelectionsFromPreview = (prev: CsvImportPreviewResponseDto) => {
    const next: Record<
      string,
      { selected: boolean; targetStatus: 'archived' | 'passed'; cancelFutureRides: boolean }
    > = {};
    for (const cand of prev.archiveCandidates ?? []) {
      next[cand.studentId] = {
        selected: cand.defaultSelected,
        targetStatus: cand.suggestedTrainingStatus,
        cancelFutureRides: true,
      };
    }
    setArchiveSelections(next);
  };

  const handleProceedToPreview = async (overrideSuggestMissing?: boolean) => {
    if (!session || !mappingConfig) return;
    const hasNameMapping = mappingConfig.rules.some(
      (r) =>
        r.targetField === 'full_name' ||
        r.targetField === 'first_name' ||
        r.targetField === 'last_name',
    );
    if (!hasNameMapping) {
      pushToast(
        'error',
        'Bitte ordnen Sie mindestens eine Spalte dem Namen (Vorname, Nachname oder Vollständiger Name) zu.',
      );
      return;
    }
    const effectiveSuggest =
      overrideSuggestMissing !== undefined ? overrideSuggestMissing : suggestArchiveMissing;
    setPreviewLoading(true);
    try {
      const prev = await apiPreviewStudentImport({
        sessionId: session.sessionId,
        mappingConfig,
        importMode,
        suggestArchiveMissing: effectiveSuggest,
      });
      setPreview(prev);
      initArchiveSelectionsFromPreview(prev);
      setPreviewFilter('all');
      setStep(3);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Vorschau konnte nicht erstellt werden.',
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleToggleSuggestMissing = (checked: boolean) => {
    setSuggestArchiveMissing(checked);
    void handleProceedToPreview(checked);
  };

  const handleExecuteImport = async () => {
    if (!session || !mappingConfig) return;
    if (saveAsTemplate && templateName.trim().length < 2) {
      pushToast(
        'error',
        'Bitte geben Sie einen Namen für die zu speichernde Vorlage an (min. 2 Zeichen).',
      );
      return;
    }
    const archiveDecisions: CsvImportArchiveDecisionDto[] = (preview?.archiveCandidates ?? [])
      .filter((c) => archiveSelections[c.studentId]?.selected)
      .map((c) => {
        const sel = archiveSelections[c.studentId];
        return {
          studentId: c.studentId,
          targetStatus: sel?.targetStatus ?? c.suggestedTrainingStatus,
          cancelFutureRides: sel?.cancelFutureRides ?? true,
        };
      });

    setExecuting(true);
    try {
      const res = await apiExecuteStudentImport({
        sessionId: session.sessionId,
        mappingConfig,
        duplicateStrategy,
        sendInviteEmails,
        addToFavorites,
        saveTemplateName: saveAsTemplate ? templateName.trim() : null,
        importMode,
        archiveDecisions,
      });
      setExecuteResult(res);
      setBatches(res.batches);
      setGeoStatus({
        pendingCount: res.summary.geocodingQueuedCount,
        resolvedCount: 0,
        failedCount: 0,
        skippedCount: 0,
      });
      await reloadWorkspace();
      setStep(4);
      const archInfo =
        (res.summary.archivedCount ?? 0) > 0
          ? `, ${res.summary.archivedCount} archiviert`
          : '';
      pushToast(
        'success',
        tr('Import abgeschlossen: {{v0}} angelegt, {{v1}} aktualisiert{{v2}}.', { v0: res.summary.createdCount, v1: res.summary.updatedCount, v2: archInfo }),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Import konnte nicht durchgeführt werden.',
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleRollbackBatch = async () => {
    if (!rollbackTargetBatch) return;
    setRollingBack(true);
    try {
      const res = await apiRollbackStudentImportBatch(rollbackTargetBatch);
      setBatches(res.batches);
      setRollbackTargetBatch(null);
      await reloadWorkspace();
      pushToast(
        'info',
        tr('Rollback erfolgreich: {{v0}} importierte Schüler entfernt.', { v0: res.deletedCount }),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Rollback fehlgeschlagen.',
      );
    } finally {
      setRollingBack(false);
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    try {
      const res = await apiDeleteStudentImportTemplate(templateId);
      setTemplates(res.templates);
      if (selectedTemplateId === templateId) {
        setSelectedTemplateId(res.templates[0]?.id ?? '');
      }
      pushToast('info', 'Import-Vorlage gelöscht.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Vorlage konnte nicht gelöscht werden.',
      );
    }
  };

  const filteredPreviewRows = useMemo(() => {
    if (!preview) return [];
    if (previewFilter === 'all') return preview.rows;
    return preview.rows.filter((r) => r.status === previewFilter);
  }, [preview, previewFilter]);

  if (!isOpen) return null;

  return (
    <>
      <Modal
        isOpen={isOpen}
        title={tr('DSGVO-konformer CSV-/Excel-Schülerimport')}
        onClose={handleClose}
        maxWidthClass="max-w-5xl"
      >
        <div className="space-y-4">
          {/* Stepper Indicator */}
          <div className="grid grid-cols-4 gap-2 text-xs">
            {[
              { id: 1 as WizardStep, title: '1. Datei & Vorlage' },
              { id: 2 as WizardStep, title: '2. Spalten-Zuordnung' },
              { id: 3 as WizardStep, title: '3. Vorschau & Duplikate' },
              { id: 4 as WizardStep, title: '4. Protokoll & Rollback' },
            ].map((s) => (
              <div
                key={s.id}
                className={`rounded-xl border px-3 py-2 text-center font-semibold transition-colors ${
                  step === s.id
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : step > s.id
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                {s.title}
              </div>
            ))}
          </div>

          {/* STEP 1: Upload & Mode */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <div>
                    <strong>{tr('DSGVO by Design:')}</strong> {tr('Echte CSV-/Excel-Daten bleiben ausschließlich im Arbeitsspeicher unseres EU-Servers und werden nach Abschluss oder Abbruch sofort gelöscht. An den KI-Spaltenassistenten gehen niemals Klarnamen, E-Mails, Telefonnummern oder Adressen – sondern ausschließlich Spaltenüberschriften und synthetische Typ-Muster (z. B.')}{' '}
                    <code>[TEXT_NAME]</code>, <code>[PLZ_5]</code>, <code>[EMAIL]</code>).
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDownloadSample()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{tr('Beispiel-CSV herunterladen')}</span>
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFileSelected(f);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                  dragActive
                    ? 'border-teal-600 bg-teal-50/70'
                    : 'border-slate-300 bg-slate-50/60 hover:border-teal-500 hover:bg-slate-50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileSelected(f);
                  }}
                />
                {uploading ? (
                  <div className="inline-flex items-center gap-2 text-sm font-semibold text-teal-800">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>{tr('Datei wird sicher auf dem EU-Server eingelesen…')}</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Upload className="mx-auto h-8 w-8 text-teal-700" />
                    <div className="text-sm font-semibold text-slate-900">
                      {tr('CSV- oder Excel-Datei (.csv / .xlsx) hierher ziehen oder auswählen')}</div>
                    <p className="text-xs text-slate-500">
                      {tr('Automatische Erkennung von UTF-8 / Windows-1252 (Umlaute), Semikolon / Komma / Tabulator und Tabellenblatt · Max. 5 MB / 1.000 Schüler')}</p>
                  </div>
                )}
              </div>

              {session && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileSpreadsheet className="h-4 w-4 text-teal-700" />
                      <strong className="text-sm text-slate-900">{session.fileName}</strong>
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 font-semibold text-teal-800">
                        {session.dataRowCount} {tr('Schüler ·')}{' '}{session.headers.length} {tr('Spalten')}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                        {session.detectedEncoding}
                        {session.detectedDelimiter
                          ? tr('· Trenner „{{v0}}“', { v0: session.detectedDelimiter === '\t' ? 'TAB' : session.detectedDelimiter })
                          : ''}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {session.fileFormat === 'csv' && (
                        <select
                          value={session.detectedDelimiter ?? ';'}
                          onChange={(e) =>
                            void handleReparse({
                              delimiterOverride: e.target.value as ';' | ',' | '\t',
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          <option value=";">{tr('Trenner: Semikolon (;)')}</option>
                          <option value=",">{tr('Trenner: Komma (,)')}</option>
                          <option value={'\t'}>{tr('Trenner: Tabulator')}</option>
                        </select>
                      )}
                      {session.fileFormat === 'xlsx' && session.sheetNames.length > 1 && (
                        <select
                          value={session.selectedSheetName ?? ''}
                          onChange={(e) =>
                            void handleReparse({ sheetName: e.target.value })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          {session.sheetNames.map((sName) => (
                            <option key={sName} value={sName}>
                              {tr('Blatt:')}{' '}{sName}
                            </option>
                          ))}
                        </select>
                      )}
                      <label className="inline-flex items-center gap-1 text-slate-600">
                        <span>{tr('Kopfzeile:')}</span>
                        <select
                          value={session.detectedHeaderRowIndex}
                          onChange={(e) =>
                            void handleReparse({
                              headerRowIndex: Number.parseInt(e.target.value, 10),
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          {Array.from(
                            { length: Math.min(8, session.rawRowCount) },
                            (_, idx) => (
                              <option key={idx} value={idx}>
                                {tr('Zeile')}{' '}{idx + 1}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                    </div>
                  </div>

                  {/* Import Scope / Delta Sync Mode */}
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        setImportMode('partial_add');
                        setSuggestArchiveMissing(false);
                      }}
                      className={`rounded-xl border p-2.5 text-left transition-colors ${
                        importMode === 'partial_add'
                          ? 'border-teal-600 bg-white ring-1 ring-teal-500'
                          : 'border-slate-200 bg-white/70 hover:bg-white'
                      }`}
                    >
                      <div className="font-semibold text-slate-900">
                        {tr('Teil-Export / Neue Schüler ergänzen (Sicherer Standard)')}</div>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        {tr('Ergänzt neue Schüler und gleicht Duplikate ab – schlägt keine fehlenden Bestands-Schüler automatisch zum Archivieren vor.')}</p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setImportMode('full_sync');
                        setSuggestArchiveMissing(true);
                      }}
                      className={`rounded-xl border p-2.5 text-left transition-colors ${
                        importMode === 'full_sync'
                          ? 'border-amber-600 bg-amber-50/70 ring-1 ring-amber-500'
                          : 'border-slate-200 bg-white/70 hover:bg-white'
                      }`}
                    >
                      <div className="font-semibold text-slate-900">
                        {tr('Vollständiger Schüler-Abgleich (Delta-Sync)')}</div>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        {tr('Erkennt bestandene/abgemeldete oder nicht mehr im Export enthaltene Schüler und schlägt sie in Schritt 3 kontrolliert zur Archivierung vor.')}</p>
                    </button>
                  </div>

                  {/* Mode selection */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => setMappingMode('ai')}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        mappingMode === 'ai'
                          ? 'border-teal-600 bg-teal-50/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <Sparkles className="h-4 w-4 text-teal-700" />
                        <span>{tr('KI-Spaltenassistent (Empfohlen)')}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600">
                        {tr('Ordnet fremde Exporte automatisch zu (nur Header & synthetische Muster).')}</p>
                    </button>

                    <button
                      type="button"
                      disabled={templates.length === 0}
                      onClick={() => setMappingMode('template')}
                      className={`rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${
                        mappingMode === 'template'
                          ? 'border-teal-600 bg-teal-50/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <FileSpreadsheet className="h-4 w-4 text-sky-700" />
                        <span>{tr('Gespeicherte Vorlage (')}{templates.length})</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600">
                        {tr('Bewährte Schul-Zuordnung lokal ohne KI-Aufruf direkt wiederverwenden.')}</p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMappingMode('manual')}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        mappingMode === 'manual'
                          ? 'border-teal-600 bg-teal-50/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <ShieldCheck className="h-4 w-4 text-slate-700" />
                        <span>{tr('Manuell / Lokal zuordnen')}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600">
                        {tr('Ohne externen KI-Aufruf anhand lokaler Regeln & manueller Auswahl.')}</p>
                    </button>
                  </div>

                  {mappingMode === 'template' && templates.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/60 p-2.5">
                      <span className="font-semibold text-sky-900">{tr('Vorlage wählen:')}</span>
                      <select
                        value={selectedTemplateId}
                        onChange={(e) => setSelectedTemplateId(e.target.value)}
                        className="min-w-[220px] flex-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        {templates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.mappingConfig.rules.filter((r) => r.targetField !== 'ignore').length} {tr('Spalten)')}</option>
                        ))}
                      </select>
                      {selectedTemplateId && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteTemplate(selectedTemplateId)}
                          title={tr('Ausgewählte Vorlage löschen')}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{tr('Vorlage löschen')}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Previous Import Batches & Rollback */}
              {batches.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70">
                  <button
                    type="button"
                    onClick={() => setShowBatchesPanel((v) => !v)}
                    className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-slate-700"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <History className="h-4 w-4 text-teal-700" />
                      <span>{tr('Letzte Importläufe, Geocoding & Rollback (')}{batches.length})</span>
                    </span>
                    <span className="text-slate-500">
                      {showBatchesPanel ? tr('Einklappen') : tr('Anzeigen')}
                    </span>
                  </button>
                  {showBatchesPanel && (
                    <div className="space-y-2 border-t border-slate-200 p-3 text-xs">
                      {batches.map((b) => (
                        <div
                          key={b.importBatchId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5"
                        >
                          <div>
                            <div className="font-semibold text-slate-800">
                              {formatDateDe(b.createdAt.slice(0, 10))} · {b.studentCount} {tr('Schüler')}</div>
                            <div className="text-[11px] text-slate-500">
                              {tr('GPS:')}{' '}{b.geocodingResolved} {tr('ermittelt ·')}{' '}{b.geocodingPending} {tr('ausstehend ·')}{' '}
                              {b.geocodingFailed} offen/unbekannt
                              {b.hasPlannedRides ? tr('· Bereits Fahrten vorhanden') : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={b.hasPlannedRides}
                            onClick={() => setRollbackTargetBatch(b.importBatchId)}
                            title={
                              b.hasPlannedRides
                                ? tr('Rollback gesperrt, da bereits Termine zu diesem Importlauf existieren')
                                : tr('Alle Schüler dieses Importlaufs rückgängig machen')
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-45"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{tr('Rollback')}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  {tr('Abbrechen')}</button>
                <button
                  type="button"
                  disabled={!session || mappingLoading}
                  onClick={() => void handleProceedToMapping()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {mappingLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{tr('Weiter zur Spalten-Zuordnung')}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Interactive Mapping Editor */}
          {step === 2 && session && mappingConfig && (
            <div className="space-y-4">
              {privacyPreview && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-slate-800">
                      <ShieldCheck className="h-4 w-4 text-emerald-700" />
                      <span>
                        {tr('Zuordnung über')}{' '}{privacyPreview.model}{' '}
                        {privacyPreview.guaranteedNoPii && '· 0 echte Schülerdaten übertragen'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPrivacyLog((v) => !v)}
                      className="text-teal-700 underline"
                    >
                      {showPrivacyLog ? tr('DSGVO-Nachweis ausblenden') : tr('DSGVO-Nachweis prüfen')}
                    </button>
                  </div>
                  {privacyPreview.fallbackReason && (
                    <p className="mt-1 text-[11px] text-amber-800">
                      {privacyPreview.fallbackReason}
                    </p>
                  )}
                  {showPrivacyLog && (
                    <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[10.5px] text-slate-100">
                      {privacyPreview.userPrompt}
                    </pre>
                  )}
                </div>
              )}

              {/* Units & Fallback Defaults */}
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs sm:grid-cols-4">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {tr('Stundenwerte in Datei sind:')}</label>
                  <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setMappingConfig({ ...mappingConfig, unitMode: 'units_45' })
                      }
                      className={`flex-1 rounded-md px-2 py-1 font-semibold ${
                        mappingConfig.unitMode === 'units_45'
                          ? 'bg-teal-700 text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      {tr('Einheiten (45 Min.)')}</button>
                    <button
                      type="button"
                      onClick={() =>
                        setMappingConfig({ ...mappingConfig, unitMode: 'minutes' })
                      }
                      className={`flex-1 rounded-md px-2 py-1 font-semibold ${
                        mappingConfig.unitMode === 'minutes'
                          ? 'bg-teal-700 text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      {tr('Minuten')}</button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {tr('Fallback-Klasse (falls leer)')}</label>
                  <select
                    value={mappingConfig.defaultLicenseClass}
                    onChange={(e) =>
                      setMappingConfig({
                        ...mappingConfig,
                        defaultLicenseClass: e.target.value as LicenseClass,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {ALL_LICENSE_CLASSES.map((cls) => (
                      <option key={cls} value={cls}>
                        {tr(LICENSE_CLASS_LABELS[cls])}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {tr('Standard-Filiale (falls leer)')}</label>
                  <select
                    value={mappingConfig.defaultBranchId ?? ''}
                    onChange={(e) =>
                      setMappingConfig({
                        ...mappingConfig,
                        defaultBranchId: e.target.value || null,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">{tr('Keine feste Filiale')}</option>
                    {(workspace?.branches ?? []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {tr('Standard Max.-Blockgröße')}</label>
                  <select
                    value={String(mappingConfig.defaultMaxBlockUnits ?? 2)}
                    onChange={(e) =>
                      setMappingConfig({
                        ...mappingConfig,
                        defaultMaxBlockUnits: Number(e.target.value) as MaxBlockUnits,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="1">{tr('Max. 1 Std. (45 Min.)')}</option>
                    <option value="2">{tr('Max. 2 Std. (90 Min.)')}</option>
                    <option value="3">{tr('Max. 3 Std. (135 Min.)')}</option>
                    <option value="4">{tr('Max. 4 Std. (180 Min.)')}</option>
                  </select>
                </div>
              </div>

              {/* Column mapping table */}
              <div className="max-h-[42vh] overflow-y-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="p-2.5 font-semibold">{tr('Quellspalte aus Datei')}</th>
                      <th className="p-2.5 font-semibold">{tr('Beispielwert (nur lokal sichtbar)')}</th>
                      <th className="p-2.5 font-semibold">{tr('Synthetisches Muster')}</th>
                      <th className="p-2.5 font-semibold">{tr('Zielfeld in Fahrschulen RoutePilot')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {mappingConfig.rules.map((rule, idx) => {
                      const sampleVal =
                        session.sampleRows.find(
                          (sr) => (sr.cells[rule.sourceColumnIndex] ?? '').trim().length > 0,
                        )?.cells[rule.sourceColumnIndex] ?? '—';
                      return (
                        <tr key={rule.sourceColumnIndex} className="hover:bg-slate-50/70">
                          <td className="p-2.5 font-semibold text-slate-800">
                            {rule.sourceHeader}
                            {rule.confidence !== undefined && rule.targetField !== 'ignore' && (
                              <span className="ml-1.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                                {Math.round(rule.confidence * 100)}%
                              </span>
                            )}
                          </td>
                          <td className="max-w-[200px] truncate p-2.5 text-slate-600" title={sampleVal}>
                            {sampleVal}
                          </td>
                          <td className="p-2.5 font-mono text-[10.5px] text-slate-500">
                            {rule.syntheticPattern || '—'}
                          </td>
                          <td className="p-2.5">
                            <select
                              value={rule.targetField}
                              onChange={(e) => {
                                const nextTarget = e.target.value as ImportTargetField;
                                const nextRules = mappingConfig.rules.map((r, rIdx) =>
                                  rIdx === idx ? { ...r, targetField: nextTarget } : r,
                                );
                                setMappingConfig({ ...mappingConfig, rules: nextRules });
                              }}
                              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                                rule.targetField === 'ignore'
                                  ? 'border-slate-200 bg-slate-50 text-slate-500'
                                  : 'border-teal-300 bg-teal-50/40 font-semibold text-slate-900'
                              }`}
                            >
                              {IMPORT_TARGET_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Save Mapping Template checkbox */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={saveAsTemplate}
                    onChange={(e) => setSaveAsTemplate(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-600"
                  />
                  <span>{tr('Dieses Mapping als Vorlage für künftige Importe speichern')}</span>
                </label>
                {saveAsTemplate && (
                  <input
                    type="text"
                    maxLength={120}
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder={tr('Vorlagenname (z. B. Verwaltungs-Export Standard)')}
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                )}
              </div>

              <div className="flex justify-between gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>{tr('Zurück')}</span>
                </button>
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={() => void handleProceedToPreview()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {previewLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{tr('Vorschau & Validierung prüfen')}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Preview, Duplicates & Import Options */}
          {step === 3 && preview && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {(
                    [
                      { id: 'all', label: `Alle (${preview.summary.totalRows})`, cls: 'border-slate-300 bg-white text-slate-700' },
                      { id: 'ready', label: `Bereit (${preview.summary.readyCount})`, cls: 'border-emerald-300 bg-emerald-50 text-emerald-800' },
                      { id: 'duplicate', label: `Duplikate (${preview.summary.duplicateCount})`, cls: 'border-amber-300 bg-amber-50 text-amber-900' },
                      { id: 'error', label: `Fehler (${preview.summary.errorCount})`, cls: 'border-rose-300 bg-rose-50 text-rose-800' },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setPreviewFilter(pill.id)}
                      className={`rounded-full border px-3 py-1 font-semibold transition-all ${pill.cls} ${
                        previewFilter === pill.id ? 'ring-2 ring-teal-600' : ''
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-800">
                    {tr('Verhalten bei erkannten Duplikaten (')}{preview.summary.duplicateCount})
                  </label>
                  <select
                    value={duplicateStrategy}
                    onChange={(e) =>
                      setDuplicateStrategy(e.target.value as CsvDuplicateStrategy)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="skip">
                      {tr('Überspringen (Standard — bestehende Schüler unverändert)')}</option>
                    <option value="update_existing">
                      {tr('Stundenstände & fehlende Felder aktualisieren')}</option>
                    <option value="create_new">
                      {tr('Trotzdem neu anlegen (nur bei Namensgleichheit ohne E-Mail)')}</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="flex cursor-pointer items-start gap-2 text-slate-800">
                    <input
                      type="checkbox"
                      checked={sendInviteEmails}
                      onChange={(e) => setSendInviteEmails(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
                    />
                    <span>
                      <strong>
                        {tr('Einladungs-E-Mails an neu importierte Schüler mit E-Mail-Adresse versenden')}</strong>
                      <span className="block text-[11px] text-slate-500">
                        {tr('Standardmäßig deaktiviert, damit beim Erstimport keine ungewollten Massen-Mails versendet werden.')}</span>
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 text-slate-800">
                    <input
                      type="checkbox"
                      checked={addToFavorites}
                      onChange={(e) => setAddToFavorites(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600"
                    />
                    <span>{tr('Importierte Schüler direkt zu meinen Favoriten hinzufügen')}</span>
                  </label>
                </div>
              </div>

              <div className="max-h-[42vh] overflow-y-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="p-2 font-semibold">{tr('Zeile')}</th>
                      <th className="p-2 font-semibold">{tr('Status')}</th>
                      <th className="p-2 font-semibold">{tr('Schüler & Klasse')}</th>
                      <th className="p-2 font-semibold">{tr('Adresse / Kontakt')}</th>
                      <th className="p-2 font-semibold">{tr('Stunden (EH à 45\')')}</th>
                      <th className="p-2 font-semibold">{tr('Fahrzeugregel')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPreviewRows.map((row) => (
                      <tr
                        key={row.rowNumber}
                        className={
                          row.status === 'error'
                            ? 'bg-rose-50/70'
                            : row.status === 'duplicate'
                              ? 'bg-amber-50/60'
                              : 'bg-emerald-50/30'
                        }
                      >
                        <td className="p-2 font-mono text-slate-600">#{row.rowNumber}</td>
                        <td className="p-2">
                          {row.status === 'ready' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-900">
                              <CheckCircle2 className="h-3 w-3" /> {tr('Bereit')}</span>
                          )}
                          {row.status === 'duplicate' && (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900">
                                <AlertTriangle className="h-3 w-3" /> {tr('Duplikat')}</span>
                              {row.matchedViaQuickAdd && (
                                <span className="mt-0.5 inline-flex items-center rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-900">
                                  {tr('Schnell-Schüler verknüpft')}</span>
                              )}
                              {row.duplicateReason && (
                                <div className="mt-0.5 text-[10.5px] text-amber-900">
                                  {row.duplicateReason}
                                </div>
                              )}
                            </div>
                          )}
                          {row.status === 'error' && (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10.5px] font-semibold text-rose-900">
                                <XCircle className="h-3 w-3" /> {tr('Fehler')}</span>
                              <div className="mt-0.5 text-[10.5px] text-rose-800">
                                {row.errors.join(' · ')}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="p-2">
                          <div className="font-semibold text-slate-900">
                            {row.normalized?.fullName || '—'}{' '}
                            {row.normalized?.licenseClass && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                                {row.normalized.licenseClass}
                              </span>
                            )}
                            {row.normalized?.trainingStatus &&
                              row.normalized.trainingStatus !== 'active' && (
                                <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800">
                                  {tr('Status:')}{' '}{row.normalized.trainingStatus}
                                </span>
                              )}
                            {row.normalized?.practicalExamDate && (
                              <span className="ml-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                                {tr('Prüfung:')}{' '}{formatDateDe(row.normalized.practicalExamDate)}
                              </span>
                            )}
                          </div>
                          {row.warnings.length > 0 && (
                            <div className="text-[10.5px] text-amber-800">
                              {row.warnings.join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="p-2 text-slate-600">
                          <div>
                            {[
                              row.normalized?.homeStreet,
                              [row.normalized?.homePostalCode, row.normalized?.homeCity]
                                .filter(Boolean)
                                .join(' '),
                            ]
                              .filter(Boolean)
                              .join(', ') || 'Keine Adresse'}
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            {row.normalized?.email || 'Ohne E-Mail (Nur Planung)'}
                            {row.normalized?.phone ? ` · ${row.normalized.phone}` : ''}
                          </div>
                        </td>
                        <td className="p-2 font-mono text-[11px] text-slate-700">
                          {row.normalized
                            ? `Üb:${row.normalized.completedRegularUnits} · ÜL:${row.normalized.completedOverlandUnits} · AB:${row.normalized.completedHighwayUnits} · N:${row.normalized.completedNightUnits}`
                            : '—'}
                        </td>
                        <td className="p-2 text-[11px]">
                          {row.normalized && (
                            <div>
                              <span className="font-semibold text-slate-800">
                                {row.normalized.resolvedNextVehicleLabel}
                              </span>
                              {row.normalized.b197ManualActive && (
                                <span className="mt-0.5 block w-fit rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-900">
                                  {tr('B197 → Schalter aktiv')}</span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(importMode === 'full_sync' || (preview.archiveCandidates?.length ?? 0) > 0) && (
                <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="text-sm text-amber-950">
                        {tr('Abgeschlossene / weggefallene Schüler (Vorschlag zur Archivierung:')}{' '}
                        {preview.archiveCandidates?.length ?? 0})
                      </strong>
                      <p className="text-[11px] text-amber-900">
                        {tr('Archivierte Schüler werden für KI-Planer, Erinnerungen & Nachrücker ausgeblendet. Unterschriften, Quittungen & Historie bleiben vollständig erhalten.')}</p>
                    </div>
                    {importMode === 'full_sync' && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950">
                        <input
                          type="checkbox"
                          checked={suggestArchiveMissing}
                          disabled={previewLoading}
                          onChange={(e) => handleToggleSuggestMissing(e.target.checked)}
                          className="rounded border-amber-400 text-amber-700"
                        />
                        <span>{tr('Fehlende Schüler vorschlagen')}</span>
                      </label>
                    )}
                  </div>

                  {(preview.archiveCandidates?.length ?? 0) > 0 && (
                    <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                      {preview.archiveCandidates!.map((cand) => {
                        const sel = archiveSelections[cand.studentId] ?? {
                          selected: cand.defaultSelected,
                          targetStatus: cand.suggestedTrainingStatus,
                          cancelFutureRides: true,
                        };
                        return (
                          <div
                            key={cand.studentId}
                            className="space-y-1.5 rounded-lg border border-amber-200 bg-white p-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-900">
                                <input
                                  type="checkbox"
                                  checked={sel.selected}
                                  onChange={(e) =>
                                    setArchiveSelections((prev) => ({
                                      ...prev,
                                      [cand.studentId]: { ...sel, selected: e.target.checked },
                                    }))
                                  }
                                  className="rounded border-amber-400 text-amber-700"
                                />
                                <span>
                                  {cand.fullName} {tr('(Klasse')}{' '}{cand.licenseClass})
                                </span>
                                {cand.createdViaQuickAdd && (
                                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] text-indigo-800">
                                    {tr('Schnell-Anlage')}</span>
                                )}
                              </label>
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] text-slate-600">
                                  {cand.reasonLabel}
                                </span>
                                <select
                                  value={sel.targetStatus}
                                  disabled={!sel.selected}
                                  onChange={(e) =>
                                    setArchiveSelections((prev) => ({
                                      ...prev,
                                      [cand.studentId]: {
                                        ...sel,
                                        targetStatus: e.target.value as 'archived' | 'passed',
                                      },
                                    }))
                                  }
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                >
                                  <option value="archived">{tr('Archivieren')}</option>
                                  <option value="passed">{tr('Prüfung bestanden')}</option>
                                </select>
                              </div>
                            </div>

                            {cand.futureRidesCount > 0 && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-900">
                                <span className="font-semibold">
                                  {tr('Achtung:')}{' '}{cand.futureRidesCount} {tr('geplante Zukunftsfahrt(en) ab heute (')}{cand.futureRideDates.slice(0, 3).map(formatDateDe).join(', ')}
                                  {cand.futureRideDates.length > 3 ? '…' : ''})
                                </span>
                                <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
                                  <input
                                    type="checkbox"
                                    disabled={!sel.selected}
                                    checked={sel.cancelFutureRides}
                                    onChange={(e) =>
                                      setArchiveSelections((prev) => ({
                                        ...prev,
                                        [cand.studentId]: {
                                          ...sel,
                                          cancelFutureRides: e.target.checked,
                                        },
                                      }))
                                    }
                                    className="rounded border-rose-400 text-rose-700"
                                  />
                                  <span>{tr('Zukünftige Fahrten automatisch stornieren & Slots freigeben')}</span>
                                </label>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-between gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>{tr('Zurück zum Mapping')}</span>
                </button>
                <button
                  type="button"
                  disabled={executing}
                  onClick={() => void handleExecuteImport()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {executing && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{tr('Import jetzt durchführen')}</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Final Report, Background Geocoding & Rollback */}
          {step === 4 && executeResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <div className="text-slate-600">{tr('Neu angelegt')}</div>
                  <div className="text-xl font-bold text-emerald-800">
                    {executeResult.summary.createdCount}
                  </div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
                  <div className="text-slate-600">{tr('Aktualisiert')}</div>
                  <div className="text-xl font-bold text-sky-800">
                    {executeResult.summary.updatedCount}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <div className="text-slate-600">{tr('Übersprungen')}</div>
                  <div className="text-xl font-bold text-amber-800">
                    {executeResult.summary.skippedCount}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                  <div className="text-slate-600">{tr('Fehlerhafte Zeilen')}</div>
                  <div className="text-xl font-bold text-rose-800">
                    {executeResult.summary.errorCount}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-slate-600">{tr('Einladungs-Mails')}</div>
                  <div className="text-xl font-bold text-slate-800">
                    {executeResult.summary.invitesQueuedOrSent}
                  </div>
                </div>
                {((executeResult.summary.archivedCount ?? 0) > 0 ||
                  (executeResult.summary.cancelledFutureRidesCount ?? 0) > 0) && (
                  <div className="col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 sm:col-span-5">
                    <div className="text-amber-900">
                      <strong>{tr('Delta-Abgleich:')}</strong>{' '}
                      {executeResult.summary.archivedCount ?? 0} {tr('Schüler archiviert/bestanden')}{' '}{(executeResult.summary.cancelledFutureRidesCount ?? 0) > 0
                        ? tr('· {{v0}} zukünftige Fahrten storniert & Zeitslots freigegeben', { v0: executeResult.summary.cancelledFutureRidesCount })
                        : ''}
                    </div>
                  </div>
                )}
              </div>

              {executeResult.templateSaved && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs font-semibold text-teal-900">
                  {tr('Vorlage „')}{executeResult.templateSaved.name}{tr('“ gespeichert und ab sofort für künftige Importe verfügbar.')}</div>
              )}

              {executeResult.errorCsv && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                  <span>
                    {tr('Es gab')}{' '}<strong>{executeResult.summary.errorCount}</strong> {tr('fehlerhafte Zeilen, die nicht importiert wurden (valide Zeilen wurden sauber übernommen).')}</span>
                  <button
                    type="button"
                    onClick={() =>
                      void exportTextToFile(
                        'fehlerhafte-import-zeilen.csv',
                        executeResult.errorCsv!,
                        'text/csv;charset=utf-8',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{tr('Fehler-CSV herunterladen')}</span>
                  </button>
                </div>
              )}

              {/* Async Geocoding Status */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex items-center gap-2 text-slate-700">
                  <MapPin className="h-4 w-4 text-teal-700" />
                  <span>
                    <strong>{tr('Hintergrund-Geocoding:')}</strong>{' '}
                    {geoStatus
                      ? tr('{{v0}} ausstehend · {{v1}} aufgelöst · {{v2}} offen', { v0: geoStatus.pendingCount, v1: geoStatus.resolvedCount, v2: geoStatus.failedCount })
                      : tr('{{v0}} Adressen in Warteschlange', { v0: executeResult.summary.geocodingQueuedCount })}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void apiGetStudentImportGeocodingStatus().then((st) => {
                      setGeoStatus(st);
                      setBatches(st.batches);
                      void reloadWorkspace();
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{tr('Status aktualisieren')}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={rollingBack}
                  onClick={() => setRollbackTargetBatch(executeResult.importBatchId)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{tr('Diesen Importlauf rückgängig machen (Rollback)')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-xl bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
                >
                  {tr('Fertig & Schließen')}</button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(rollbackTargetBatch)}
        title={tr('Importlauf vollständig rückgängig machen?')}
        message="Alle neu angelegten Fahrschüler dieses Importlaufs werden unwiderruflich aus der Datenbank entfernt (nur möglich, solange noch keine Termine für sie geplant wurden)."
        confirmLabel={rollingBack ? tr('Rollback läuft…') : tr('Importlauf entfernen')}
        destructive
        onConfirm={() => void handleRollbackBatch()}
        onCancel={() => setRollbackTargetBatch(null)}
      />
    </>
  );
};
