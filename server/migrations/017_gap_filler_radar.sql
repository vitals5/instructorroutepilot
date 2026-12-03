-- Spontan-Nachrücker-Radar bei Terminabsagen (v2.0.13)

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS open_for_short_notice BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS filled_cancelled_ride_id UUID REFERENCES planned_rides(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_planned_rides_filled_cancelled
  ON planned_rides (filled_cancelled_ride_id)
  WHERE filled_cancelled_ride_id IS NOT NULL;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'notification_jobs'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%job_type%'
  LOOP
    EXECUTE format('ALTER TABLE notification_jobs DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE notification_jobs
  DROP CONSTRAINT IF EXISTS chk_notification_jobs_job_type,
  ADD CONSTRAINT chk_notification_jobs_job_type
    CHECK (job_type IN ('ride_reminder', 'ride_created_notice', 'student_cancellation_alert', 'short_notice_offer'));
