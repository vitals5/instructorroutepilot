import { getPool } from '../db.js';
import { cleanupOldAiDiagnosticReports } from './aiDiagnostics.js';
import { recordSecurityAuditEvent } from './audit.js';

export const UNVERIFIED_CLEANUP_DEFAULT_HOURS = 48;
export const ARCHIVED_STUDENT_FEED_GRACE_DAYS = 30;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const INITIAL_GRACE_MS = 60 * 1000;

export async function cleanupExpiredUnverifiedAccounts(
  maxAgeHours = UNVERIFIED_CLEANUP_DEFAULT_HOURS,
): Promise<{ deletedAccounts: number; deletedTokens: number }> {
  const safeHours = Math.max(1, Math.floor(maxAgeHours));
  const pool = getPool();

  const deletedUsersRes = await pool.query<{ id: string }>(
    `DELETE FROM users
     WHERE role IN ('instructor', 'school_admin')
       AND email_verified = FALSE
       AND created_at < NOW() - ($1::int * INTERVAL '1 hour')
     RETURNING id`,
    [safeHours],
  );

  await pool
    .query(
      `DELETE FROM driving_schools ds
        WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.school_id = ds.id)`,
    )
    .catch(() => undefined);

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

export async function cleanupInactiveStudentsByRetention(): Promise<{
  deletedStudents: number;
}> {
  const pool = getPool();
  const deletedRes = await pool.query<{ id: string }>(
    `DELETE FROM users u
     USING work_rules wr
     WHERE u.role = 'student'
       AND COALESCE(u.primary_instructor_id, u.instructor_id) = wr.instructor_id
       AND wr.auto_delete_inactive_students = TRUE
       AND wr.inactive_student_retention_months IS NOT NULL
       AND u.student_status IN ('completed', 'paused')
       AND u.updated_at < NOW() - (wr.inactive_student_retention_months * INTERVAL '1 month')
     RETURNING u.id`,
  );

  const deletedStudents = deletedRes.rowCount ?? deletedRes.rows.length;
  if (deletedStudents > 0) {
    console.log(
      `[cleanup] removed ${deletedStudents} inactive/completed student record(s) per instructor retention rule`,
    );
    await recordSecurityAuditEvent({
      eventType: 'INACTIVE_STUDENTS_CLEANED',
      details: { deletedStudents },
    });
  }

  return { deletedStudents };
}

export async function cleanupExpiredArchivedStudentCalendarFeeds(
  graceDays = ARCHIVED_STUDENT_FEED_GRACE_DAYS,
): Promise<{ disabledFeeds: number }> {
  const safeDays = Math.max(1, Math.floor(graceDays));
  const pool = getPool();
  const disabledRes = await pool.query<{ id: string }>(
    `UPDATE users
        SET ical_feed_enabled = FALSE,
            ical_feed_token = NULL,
            updated_at = NOW()
      WHERE role = 'student'
        AND ical_feed_enabled = TRUE
        AND (
          training_status IN ('passed', 'archived')
          OR practical_exam_status = 'passed'
          OR student_status = 'completed'
        )
        AND COALESCE(archived_at, updated_at) < NOW() - ($1::int * INTERVAL '1 day')
      RETURNING id`,
    [safeDays],
  );

  const disabledFeeds = disabledRes.rowCount ?? disabledRes.rows.length;
  if (disabledFeeds > 0) {
    console.log(
      `[cleanup] auto-disabled ${disabledFeeds} archived/passed student iCal feed(s) past ${safeDays}d grace period`,
    );
    await recordSecurityAuditEvent({
      eventType: 'ICAL_FEED_AUTO_DISABLED_ARCHIVED',
      details: { disabledFeeds, graceDays: safeDays },
    });
  }

  return { disabledFeeds };
}

export function startUnverifiedCleanupScheduler(): { stop: () => void } {
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    try {
      await cleanupExpiredUnverifiedAccounts(UNVERIFIED_CLEANUP_DEFAULT_HOURS);
      await cleanupInactiveStudentsByRetention();
      await cleanupExpiredArchivedStudentCalendarFeeds();
      await cleanupOldAiDiagnosticReports();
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
