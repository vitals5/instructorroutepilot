import { getPool } from '../db.js';
import { recordSecurityAuditEvent } from './audit.js';

export const UNVERIFIED_CLEANUP_DEFAULT_HOURS = 48;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const INITIAL_GRACE_MS = 60 * 1000;

export async function cleanupExpiredUnverifiedAccounts(
  maxAgeHours = UNVERIFIED_CLEANUP_DEFAULT_HOURS,
): Promise<{ deletedAccounts: number; deletedTokens: number }> {
  const safeHours = Math.max(1, Math.floor(maxAgeHours));
  const pool = getPool();

  const deletedUsersRes = await pool.query<{ id: string }>(
    `DELETE FROM users
     WHERE role = 'instructor'
       AND email_verified = FALSE
       AND created_at < NOW() - ($1::int * INTERVAL '1 hour')
     RETURNING id`,
    [safeHours],
  );

  const deletedTokensRes = await pool.query(
    `DELETE FROM email_verifications
     WHERE expires_at < NOW() - INTERVAL '7 days'
        OR (used_at IS NOT NULL AND used_at < NOW() - INTERVAL '7 days')`,
  );

  const deletedAccounts = deletedUsersRes.rowCount ?? deletedUsersRes.rows.length;
  const deletedTokens = deletedTokensRes.rowCount ?? 0;

  if (deletedAccounts > 0) {
    console.log(
      `[cleanup] removed ${deletedAccounts} expired unverified instructor account(s) older than ${safeHours}h`,
    );
    await recordSecurityAuditEvent({
      eventType: 'UNVERIFIED_ACCOUNTS_CLEANED',
      details: { deletedAccounts, maxAgeHours: safeHours },
    });
  }

  return { deletedAccounts, deletedTokens };
}

export function startUnverifiedCleanupScheduler(): { stop: () => void } {
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    try {
      await cleanupExpiredUnverifiedAccounts(UNVERIFIED_CLEANUP_DEFAULT_HOURS);
    } catch (err) {
      console.error(
        '[cleanup] unverified account cleanup failed:',
        err instanceof Error ? err.message : err,
      );
    }
  };

  const interval = setInterval(() => {
    void tick();
  }, CLEANUP_INTERVAL_MS);
  interval.unref();

  const initialTimer = setTimeout(() => {
    void tick();
  }, INITIAL_GRACE_MS);
  initialTimer.unref();

  return {
    stop: () => {
      stopped = true;
      clearInterval(interval);
      clearTimeout(initialTimer);
    },
  };
}
