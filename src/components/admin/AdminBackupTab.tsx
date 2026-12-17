import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FlaskConical,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { APP_VERSION_INFO } from '../../domain/version';
import {
  apiCreateAdminBackup,
  apiDeleteAdminBackup,
  apiDownloadAdminBackup,
  apiDownloadNowAdminBackup,
  apiGetAdminBackups,
  apiRestoreAdminBackup,
  apiUpdateAdminBackupConfig,
  apiUploadRestoreAdminBackup,
  apiVerifyAdminBackup,
} from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import type {
  AdminBackupsOverviewDto,
  BackupItemDto,
  BackupTrigger,
} from '../../types/api';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Modal } from '../common/Modal';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { useI18n } from '../../store/I18nContext';

interface AdminBackupTabProps {
  onDataRestored?: () => Promise<void> | void;
}

const TRIGGER_LABELS: Record<BackupTrigger, { label: string; badgeClass: string }> = {
  manual: {
    label: 'Manuell',
    badgeClass: 'bg-teal-50 text-teal-800 border border-teal-200',
  },
  scheduled: {
    label: 'Zeitplan',
    badgeClass: 'bg-blue-50 text-blue-800 border border-blue-200',
  },
  pre_restore: {
    label: 'Pre-Restore-Schutz',
    badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  upload: {
    label: 'Upload',
    badgeClass: 'bg-purple-50 text-purple-800 border border-purple-200',
  },
  cli: {
    label: 'Server-CLI',
    badgeClass: 'bg-slate-100 text-slate-800 border border-slate-300',
  },
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDateTimeDe(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export const AdminBackupTab: React.FC<AdminBackupTabProps> = ({ onDataRestored }) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();

  const [overview, setOverview] = useState<AdminBackupsOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [downloadingNow, setDownloadingNow] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  // Config form
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [intervalHoursDraft, setIntervalHoursDraft] = useState(24);
  const [retentionDraft, setRetentionDraft] = useState(14);
  const [savingConfig, setSavingConfig] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  // Upload form
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadExpectedSha, setUploadExpectedSha] = useState('');

  // Restore safety modal
  const [restoreTarget, setRestoreTarget] = useState<
    { mode: 'server'; backup: BackupItemDto } | { mode: 'upload'; file: File } | null
  >(null);
  const [restoreCheckAccepted, setRestoreCheckAccepted] = useState(false);
  const [restoreAllowMismatch, setRestoreAllowMismatch] = useState(false);
  const [restoreConfirmInput, setRestoreConfirmInput] = useState('');
  const [restoring, setRestoring] = useState(false);

  // Delete confirmation & CLI guide toggle
  const [deleteTarget, setDeleteTarget] = useState<BackupItemDto | null>(null);
  const [showCliGuide, setShowCliGuide] = useState(false);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiGetAdminBackups();
      setOverview(data);
      setEnabledDraft(data.config.enabled);
      setIntervalHoursDraft(data.config.intervalHours);
      setRetentionDraft(data.config.retentionCount);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Backup-Daten konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleCreateServerBackup = async () => {
    setCreatingBackup(true);
    try {
      const res = await apiCreateAdminBackup(noteDraft);
      setNoteDraft('');
      setOverview((prev) =>
        prev ? { ...prev, backups: res.backups, disk: res.disk } : prev,
      );
      pushToast(
        'success',
        tr('Server-Backup {{v0}} erstellt ({{v1}}).', { v0: res.backup.filename, v1: formatBytes(res.backup.sizeBytes) }),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Server-Backup fehlgeschlagen.',
      );
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDownloadNow = async () => {
    setDownloadingNow(true);
    try {
      const res = await apiDownloadNowAdminBackup(noteDraft);
      setNoteDraft('');
      pushToast(
        'success',
        tr('Download gestartet: {{v0}} ({{v1}}).', { v0: res.filename, v1: formatBytes(res.sizeBytes) }),
      );
      await loadBackups();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Sofort-Download fehlgeschlagen.',
      );
    } finally {
      setDownloadingNow(false);
    }
  };

  const handleDownloadExisting = async (backup: BackupItemDto) => {
    setDownloadingId(backup.id);
    try {
      const res = await apiDownloadAdminBackup(backup.id);
      pushToast(
        'success',
        tr('Backup {{v0}} heruntergeladen ({{v1}}).', { v0: res.filename, v1: formatBytes(res.sizeBytes) }),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Download fehlgeschlagen.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await apiUpdateAdminBackupConfig({
        enabled: enabledDraft && intervalHoursDraft > 0,
        intervalHours: intervalHoursDraft,
        retentionCount: retentionDraft,
      });
      setOverview((prev) => (prev ? { ...prev, config: res.config } : prev));
      pushToast('success', 'Backup-Zeitplan & Aufbewahrung gespeichert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Speichern der Regeln fehlgeschlagen.',
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleVerify = async (backup: BackupItemDto) => {
    setVerifyingId(backup.id);
    try {
      const res = await apiVerifyAdminBackup(backup.id);
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              backups: prev.backups.map((b) => (b.id === res.backup.id ? res.backup : b)),
            }
          : prev,
      );
      pushToast(res.ok ? 'success' : 'error', res.summary);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Test-Restore fehlgeschlagen.',
      );
    } finally {
      setVerifyingId(null);
    }
  };

  const openServerRestoreModal = (backup: BackupItemDto) => {
    setRestoreCheckAccepted(false);
    setRestoreAllowMismatch(false);
    setRestoreConfirmInput('');
    setRestoreTarget({ mode: 'server', backup });
  };

  const openUploadRestoreModal = () => {
    if (!uploadFile) {
      pushToast('error', 'Bitte zuerst eine .dump, .sql oder .sql.gz Datei auswählen.');
      return;
    }
    setRestoreCheckAccepted(false);
    setRestoreAllowMismatch(false);
    setRestoreConfirmInput('');
    setRestoreTarget({ mode: 'upload', file: uploadFile });
  };

  const handleExecuteRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTarget) return;
    if (!restoreCheckAccepted || restoreConfirmInput.trim() !== 'RESTORE') {
      pushToast('error', 'Bitte Sicherheitsabfrage anhaken und RESTORE eintippen.');
      return;
    }

    setRestoring(true);
    try {
      const res =
        restoreTarget.mode === 'server'
          ? await apiRestoreAdminBackup(restoreTarget.backup.id, {
              confirmText: restoreConfirmInput.trim(),
              allowSchemaMismatch: restoreAllowMismatch,
            })
          : await apiUploadRestoreAdminBackup(restoreTarget.file, {
              confirmText: restoreConfirmInput.trim(),
              expectedSha256: uploadExpectedSha.trim() || undefined,
              allowSchemaMismatch: restoreAllowMismatch,
            });

      pushToast('success', res.message);
      setRestoreTarget(null);
      setUploadFile(null);
      setUploadExpectedSha('');
      await loadBackups();
      await onDataRestored?.();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Wiederherstellung fehlgeschlagen.',
      );
    } finally {
      setRestoring(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await apiDeleteAdminBackup(deleteTarget.id);
      setOverview((prev) =>
        prev ? { ...prev, backups: res.backups, disk: res.disk } : prev,
      );
      pushToast('info', tr('Backup {{v0}} gelöscht.', { v0: deleteTarget.filename }));
      setDeleteTarget(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Backup konnte nicht gelöscht werden.',
      );
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast('info', tr('{{v0}} in die Zwischenablage kopiert.', { v0: label }));
    } catch {
      pushToast('warning', 'Kopieren in Zwischenablage nicht möglich.');
    }
  };

  const disk = overview?.disk;
  const backups = overview?.backups ?? [];

  return (
    <div className="space-y-6">
      {/* Maintenance banner */}
      {overview?.maintenance.active && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <div className="font-bold">{tr('Wartungs- & Schreibschutzmodus aktiv')}</div>
            <div>{overview.maintenance.reason}</div>
          </div>
        </div>
      )}

      {/* Disk Space & Status */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <HardDrive className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {tr('Server-Speicherplatz, Backup-Status & Schema-Stand')}</h2>
              <p className="text-xs text-slate-500">
                {tr('Backup-Verzeichnis im Container:')}{' '}<code className="font-mono">{disk?.path ?? '/backups'}</code>{' '}
                {tr('(geschützt mit')}{' '}<code className="font-mono">chmod 700/600</code>{tr(') · App')}{' '}
                <code className="font-mono">v{overview?.currentAppVersion ?? APP_VERSION_INFO.version}</code> {tr('· Schema')}{' '}
                <code className="font-mono">{overview?.currentLatestMigration ?? '—'}</code>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ContextHelpLink category="security-backup" />
            <button
              type="button"
              onClick={() => void loadBackups()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{tr('Aktualisieren')}</span>
            </button>
          </div>
        </div>

        {disk && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-500">{tr('Freier VPS-Speicher')}</div>
                <div className="mt-0.5 text-lg font-bold text-slate-900">
                  {formatBytes(disk.freeBytes)}
                </div>
                <div className="text-[11px] text-slate-500">
                  von {formatBytes(disk.totalBytes)} ({disk.usedPercent}{tr('% belegt)')}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-500">{tr('Server-Backups')}</div>
                <div className="mt-0.5 text-lg font-bold text-slate-900">
                  {disk.backupsCount} {tr('Dateien')}</div>
                <div className="text-[11px] text-slate-500">
                  {tr('Belegt:')}{' '}{formatBytes(disk.backupsTotalBytes)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-500">
                  {tr('Letzte geplante Sicherung')}</div>
                <div className="mt-0.5 text-xs font-bold text-slate-900">
                  {formatDateTimeDe(overview?.config.lastScheduledBackupAt)}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {overview?.config.lastScheduledError
                    ? tr('Fehler: {{v0}}', { v0: overview.config.lastScheduledError })
                    : overview?.config.enabled
                      ? `Nächste: ${formatDateTimeDe(overview?.config.nextScheduledBackupAt)}`
                      : 'Automatik deaktiviert'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-500">{tr('Aktuelles Format')}</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-slate-900">
                  {tr('pg_dump -Fc + SHA-256')}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {tr('Inkl. Schema-Metadaten & Sidecar')}</div>
              </div>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full transition-all ${
                  disk.warningLevel === 'critical'
                    ? 'bg-rose-600'
                    : disk.warningLevel === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-teal-600'
                }`}
                style={{ width: `${Math.min(100, Math.max(2, disk.usedPercent))}%` }}
              />
            </div>

            {disk.warningLevel !== 'ok' && disk.warningMessage && (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  disk.warningLevel === 'critical'
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{disk.warningMessage}</span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Quick Backup & Policy Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Manual Backup */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <ShieldCheck className="h-5 w-5 text-teal-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {tr('Sofort-Sicherung erstellen (Server & Off-Site)')}</h3>
              <p className="text-xs text-slate-500">
                {tr('Erzeugt einen konsistenten PostgreSQL Custom-Dump inkl. SHA-256-Prüfsumme.')}</p>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Optionale Beschreibung / Notiz')}</label>
              <input
                type="text"
                maxLength={250}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={tr('z. B. Vor neuem Fahrlehrer-Import')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={creatingBackup || downloadingNow}
                onClick={() => void handleCreateServerBackup()}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {creatingBackup ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>{creatingBackup ? tr('Erstelle Dump…') : tr('Jetzt auf Server sichern')}</span>
              </button>

              <button
                type="button"
                disabled={creatingBackup || downloadingNow}
                onClick={() => void handleDownloadNow()}
                className="inline-flex items-center gap-2 rounded-xl border border-teal-600 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
              >
                {downloadingNow ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>
                  {downloadingNow
                    ? tr('Bereite Download vor…')
                    : tr('Sichern & im Browser herunterladen (Off-Site)')}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Configurable Schedule & Retention */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Clock className="h-5 w-5 text-teal-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {tr('Konfigurierbare Backup-Regeln & Retention Policy')}</h3>
              <p className="text-xs text-slate-500">
                {tr('Alte reguläre Sicherungen oberhalb der Grenze werden automatisch bereinigt.')}</p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveConfig(e)} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {tr('Intervall')}</label>
                <select
                  value={enabledDraft ? intervalHoursDraft : 0}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val === 0) {
                      setEnabledDraft(false);
                      setIntervalHoursDraft(0);
                    } else {
                      setEnabledDraft(true);
                      setIntervalHoursDraft(val);
                    }
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value={6}>{tr('Alle 6 Stunden')}</option>
                  <option value={12}>{tr('Alle 12 Stunden')}</option>
                  <option value={24}>{tr('Alle 24 Stunden (Empfohlen)')}</option>
                  <option value={48}>{tr('Alle 48 Stunden')}</option>
                  <option value={168}>{tr('Wöchentlich (168 Std.)')}</option>
                  <option value={0}>{tr('Nur manuell (Zeitplan aus)')}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {tr('Aufbewahrung (Anzahl Backups)')}</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={retentionDraft}
                    onChange={(e) => setRetentionDraft(Number(e.target.value) || 1)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  {[7, 14, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRetentionDraft(preset)}
                      className={`rounded-lg border px-2.5 text-xs font-semibold ${
                        retentionDraft === preset
                          ? 'border-teal-600 bg-teal-50 text-teal-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-500">
                {tr('Mind. die 2 neuesten Pre-Restore-Snapshots bleiben zusätzlich erhalten.')}</span>
              <button
                type="submit"
                disabled={savingConfig}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingConfig ? tr('Speichere…') : tr('Regeln speichern')}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Server Backups List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {tr('Vorhandene Server-Backups (')}{backups.length})
            </h3>
            <p className="text-xs text-slate-500">
              {tr('Herunterladen (Off-Site), Integrität per isoliertem Test-Restore prüfen oder Stand wiederherstellen.')}</p>
          </div>
        </div>

        {backups.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            {tr('Noch keine Backups im Server-Verzeichnis vorhanden. Erstellen Sie oben das erste Backup.')}</div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {backups.map((b) => {
              const trig = TRIGGER_LABELS[b.trigger] ?? TRIGGER_LABELS.cli;
              const compat = b.schemaCompatibility;
              return (
                <div
                  key={b.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{b.filename}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${trig.badgeClass}`}>
                        {trig.label}
                      </span>
                      <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-slate-600 ring-1 ring-slate-200">
                        {formatBytes(b.sizeBytes)}
                      </span>
                      {compat.status === 'compatible' && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                          {tr('Schema kompatibel (')}{b.latestMigration?.slice(0, 3) ?? 'OK'})
                        </span>
                      )}
                      {compat.status === 'older_will_migrate' && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">
                          {tr('Älterer Stand (+')}{compat.pendingMigrations.length} {tr('Migrationen nach Restore)')}</span>
                      )}
                      {compat.status === 'newer_incompatible' && (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700">
                          {tr('Neuere Migrationen (')}{compat.unknownMigrations.join(', ')})
                        </span>
                      )}
                      {b.lastVerifiedOk === true && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> {tr('Test-Restore OK')}</span>
                      )}
                      {b.lastVerifiedOk === false && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700">
                          <AlertTriangle className="h-3 w-3" /> {tr('Prüfung fehlgeschlagen')}</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                      <span>{tr('Erstellt:')}{' '}{formatDateTimeDe(b.createdAt)}</span>
                      <span>{tr('App: v')}{b.appVersion}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(b.sha256, 'SHA-256')}
                        title={b.sha256}
                        className="inline-flex items-center gap-1 font-mono text-slate-500 hover:text-slate-900"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{tr('SHA-256:')}{' '}{b.sha256.slice(0, 12)}…</span>
                      </button>
                      {b.note && <span className="italic text-slate-600">„{b.note}“</span>}
                    </div>

                    {b.lastVerifiedSummary && (
                      <div className="text-[11px] text-slate-500">
                        {tr('Letzte Prüfung (')}{formatDateTimeDe(b.lastVerifiedAt)}):{' '}
                        {b.lastVerifiedSummary}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={downloadingId === b.id}
                      onClick={() => void handleDownloadExisting(b)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {downloadingId === b.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      <span>{tr('Download')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={verifyingId === b.id}
                      onClick={() => void handleVerify(b)}
                      title={tr('Prüft SHA-256 und spielt das Backup probehalber in eine temporäre Datenbank ein')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {verifyingId === b.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FlaskConical className="h-3.5 w-3.5" />
                      )}
                      <span>{tr('Test-Restore')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openServerRestoreModal(b)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>{tr('Wiederherstellen')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(b)}
                      title={tr('Backup löschen')}
                      className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Upload & Restore from local file */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Upload className="h-5 w-5 text-teal-700" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {tr('Eigene Backup-Datei hochladen & wiederherstellen (Off-Site-Restore)')}</h3>
            <p className="text-xs text-slate-500">
              {tr('Unterstützt')}{' '}<code className="font-mono">.dump</code> {tr('(pg_dump Custom-Format),')}{' '}
              <code className="font-mono">.sql</code> und <code className="font-mono">.sql.gz</code>{' '}
              {tr('bis 50 MB.')}</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Backup-Datei auswählen')}</label>
            <input
              type="file"
              accept=".dump,.sql,.gz,.sql.gz"
              onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              className="block w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs file:mr-2.5 file:rounded-lg file:border-0 file:bg-teal-50 file:px-2.5 file:py-1 file:font-semibold file:text-teal-800"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Erwartete SHA-256 Prüfsumme (optional)')}</label>
            <input
              type="text"
              value={uploadExpectedSha}
              onChange={(e) => setUploadExpectedSha(e.target.value)}
              placeholder={tr('64-stelliger SHA-256 Hex-Hash zur Verifikation')}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={!uploadFile}
              onClick={openUploadRestoreModal}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              <span>{tr('Datei prüfen & einspielen…')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Emergency CLI & DSGVO Guide */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <button
          type="button"
          onClick={() => setShowCliGuide((p) => !p)}
          className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-semibold text-slate-900"
        >
          <span className="inline-flex items-center gap-2">
            <Terminal className="h-4 w-4 text-teal-700" />
            {tr('Notfall-Wiederherstellung per Server-CLI & DSGVO-Hinweise')}</span>
          {showCliGuide ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showCliGuide && (
          <div className="space-y-3 border-t border-slate-100 px-5 py-4 text-xs text-slate-600">
            <p>
              {tr('Wenn PostgreSQL beschädigt ist oder das Web-Login / API-Backend nicht mehr startet, stehen auf dem Hetzner-Server (')}<code className="font-mono">/opt/instructorroutepilot/scripts/</code>{tr(') eigenständige Skripte bereit, die ohne laufendes Backend funktionieren:')}</p>
            <div className="space-y-2 rounded-xl bg-slate-900 p-3.5 font-mono text-[11px] text-slate-100">
              <div># 1. Manuelles Server-Backup direkt aus PostgreSQL:</div>
              <div>/opt/instructorroutepilot/scripts/backup-db.sh --keep 14</div>
              <div className="pt-2"># 2. CLI-Restore ohne Backend / Web-Login (mit Pre-Restore-Snapshot):</div>
              <div>/opt/instructorroutepilot/scripts/restore-db.sh &lt;backup-datei.dump&gt;</div>
              <div className="pt-2"># 3. Notfall bei korrupter DB (sichert kaputtes postgres-data &amp; setzt neu auf):</div>
              <div>/opt/instructorroutepilot/scripts/recover-corrupt-db.sh &lt;backup-datei.dump&gt;</div>
              <div className="pt-2"># 4. Break-Glass Admin-Passwort / Entsperrung direkt in PostgreSQL:</div>
              <div>/opt/instructorroutepilot/scripts/break-glass-admin.sh --email instructorroutepilot@vs-net.de</div>
            </div>
            <p>
              <strong>{tr('Datenschutz & Off-Site-Schutz:')}</strong> {tr('Backups enthalten personenbezogene Stammdaten (Fahrlehrer, Fahrschüler, Adressen, Termine). Auf dem Server liegen sie unter')}{' '}
              <code className="font-mono">/opt/instructorroutepilot/backups</code> {tr('mit Zugriffsrechten')}{' '}
              <code className="font-mono">chmod 700 / 600</code>{tr('. Für Schutz vor einem vollständigen VPS-/SSD-Ausfall sollten Backups regelmäßig heruntergeladen und auf dem Arbeitsgerät verschlüsselt verwahrt werden.')}</p>
          </div>
        )}
      </section>

      {/* Restore Safety Modal */}
      <Modal
        isOpen={Boolean(restoreTarget)}
        title={tr('Datenbank-Wiederherstellung bestätigen')}
        subtitle={
          restoreTarget?.mode === 'server'
            ? restoreTarget.backup.filename
            : restoreTarget?.file.name
        }
        onClose={() => {
          if (!restoring) setRestoreTarget(null);
        }}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleExecuteRestore(e)} className="space-y-4 text-xs">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900">
            <div className="font-bold">{tr('Sicherheitsablauf vor dem Überschreiben:')}</div>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>
                {tr('Der aktuelle Datenbankstand wird vorab automatisch als')}{' '}
                <strong>{tr('Pre-Restore-Snapshot')}</strong> gesichert.
              </li>
              <li>
                {tr('Während des Einspielens wechselt die API kurz in den')}{' '}
                <strong>{tr('Wartungs- / Schreibschutzmodus (HTTP 503)')}</strong>.
              </li>
              <li>
                {tr('Fehlende neuere Schema-Migrationen werden nach dem Einspielen automatisch ausgeführt; bei Fehlern greift ein automatisches Rollback.')}</li>
            </ul>
          </div>

          {restoreTarget?.mode === 'server' &&
            restoreTarget.backup.schemaCompatibility.status === 'newer_incompatible' && (
              <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">
                <div className="font-bold">
                  {tr('Warnung: Dieses Backup stammt aus einer neueren Schema-Version (')}{' '}{restoreTarget.backup.schemaCompatibility.unknownMigrations.join(', ')}).
                </div>
                <label className="flex items-start gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={restoreAllowMismatch}
                    onChange={(e) => setRestoreAllowMismatch(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>{tr('Ich bin mir des Schema-Unterschieds bewusst und möchte trotzdem einspielen.')}</span>
                </label>
              </div>
            )}

          <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 font-medium text-slate-800">
            <input
              type="checkbox"
              checked={restoreCheckAccepted}
              onChange={(e) => setRestoreCheckAccepted(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              {tr('Ich bestätige, dass der aktuelle Live-Datenbestand nach Erstellung eines Sicherheits-Snapshots durch das ausgewählte Backup ersetzt wird.')}</span>
          </label>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              {tr('Zur Freigabe exakt')}{' '}<code className="font-mono">RESTORE</code> eingeben:
            </label>
            <input
              type="text"
              required
              value={restoreConfirmInput}
              onChange={(e) => setRestoreConfirmInput(e.target.value)}
              placeholder="RESTORE"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={restoring}
              onClick={() => setRestoreTarget(null)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700"
            >
              {tr('Abbrechen')}</button>
            <button
              type="submit"
              disabled={
                restoring ||
                !restoreCheckAccepted ||
                restoreConfirmInput.trim() !== 'RESTORE' ||
                (restoreTarget?.mode === 'server' &&
                  restoreTarget.backup.schemaCompatibility.status === 'newer_incompatible' &&
                  !restoreAllowMismatch)
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {restoring ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              <span>
                {restoring ? tr('Snapshot & Restore läuft…') : tr('Jetzt sicher wiederherstellen')}
              </span>
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={tr('Backup endgültig löschen?')}
        message={`Möchten Sie das Backup „${deleteTarget?.filename ?? ''}“ (${formatBytes(
          deleteTarget?.sizeBytes ?? 0,
        )}) vom Server entfernen?`}
        confirmLabel={tr('Löschen')}
        destructive
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
