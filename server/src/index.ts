import { createApp } from './app.js';
import { closePool, runMigrations } from './db.js';
import { startAiPlanJobCleanup, stopAiPlanJobCleanup } from './services/aiPlanJobs.js';
import { startAvailabilityReminderScheduler } from './services/availabilityReminders.js';
import { startBackupScheduler } from './services/backupScheduler.js';
import { startGeocodingWorker, stopGeocodingWorker } from './services/geocodingWorker.js';
import { startNotificationWorker, stopNotificationWorker } from './services/notifications.js';
import { bootstrapSystemSettingsAndAdmin } from './services/settings.js';
import { bootstrapSystemPromptVersions } from './services/systemPrompts.js';
import { startUnverifiedCleanupScheduler } from './services/unverifiedCleanup.js';
import { startWeeklyBriefingScheduler } from './services/weeklyBriefing.js';

async function main(): Promise<void> {
  const applied = await runMigrations();
  if (applied.length > 0) {
    console.log(`[migrations] applied: ${applied.join(', ')}`);
  }

  const bootstrapRes = await bootstrapSystemSettingsAndAdmin();
  if (bootstrapRes.createdAdminEmail) {
    console.log(`[bootstrap] initial admin ensured: ${bootstrapRes.createdAdminEmail}`);
  }
  await bootstrapSystemPromptVersions();

  const app = await createApp();
  const scheduler = startBackupScheduler();
  const cleanupScheduler = startUnverifiedCleanupScheduler();
  const availabilityReminderScheduler = startAvailabilityReminderScheduler();
  const weeklyBriefingScheduler = startWeeklyBriefingScheduler();
  startNotificationWorker();
  startGeocodingWorker();
  startAiPlanJobCleanup();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';

  const shutdown = async () => {
    scheduler.stop();
    cleanupScheduler.stop();
    availabilityReminderScheduler.stop();
    weeklyBriefingScheduler.stop();
    stopNotificationWorker();
    stopGeocodingWorker();
    stopAiPlanJobCleanup();
    await app.close().catch(() => undefined);
    await closePool().catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  await app.listen({ port, host });
  console.log(`[server] InstructorRoutePilot API listening on ${host}:${port}`);
}

main().catch((err) => {
  console.error('[server] fatal startup error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
