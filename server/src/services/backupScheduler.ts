import { createServerBackup, getBackupConfig, isBackupOperationInProgress, markScheduledBackupResult } from './backups.js';

const SCHEDULER_POLL_MS = 5 * 60 * 1000;
const INITIAL_GRACE_MS = 2 * 60 * 1000;

export function startBackupScheduler(): { stop: () => void } {
  const startedAt = Date.now();
  let stopped = false;

  const tick = async () => {
    if (stopped || isBackupOperationInProgress()) return;
    try {
      const cfg = await getBackupConfig();
      if (!cfg.enabled || cfg.intervalHours <= 0) return;

      const intervalMs = cfg.intervalHours * 3_600_000;
      const now = Date.now();
      const lastMs = cfg.lastScheduledBackupAt ? Date.parse(cfg.lastScheduledBackupAt) : NaN;

      const due = Number.isFinite(lastMs)
        ? now - lastMs >= intervalMs
        : now - startedAt >= INITIAL_GRACE_MS;

      if (!due) return;

      const backup = await createServerBackup({
        trigger: 'scheduled',
        note: `Automatische Sicherung (Intervall ${cfg.intervalHours}h)`,
      });
      await markScheduledBackupResult({
        timestamp: backup.createdAt,
        error: null,
      });
      console.log(`[backup] scheduled backup created: ${backup.filename} (${backup.sizeBytes} bytes)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unbekannter Fehler';
      console.error('[backup] scheduled backup failed:', msg);
      await markScheduledBackupResult({ error: msg }).catch(() => undefined);
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, SCHEDULER_POLL_MS);
  timer.unref();

  const initialTimer = setTimeout(() => {
    void tick();
  }, INITIAL_GRACE_MS + 5_000);
  initialTimer.unref();

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(initialTimer);
    },
  };
}
