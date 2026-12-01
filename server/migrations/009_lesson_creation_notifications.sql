-- Optionale Sofort-E-Mail beim Anlegen neuer Fahrstunden (manuell & KI-Planer) inkl. .ics-Kalenderanhang (v1.7.0)

-- 1. Standard-Einstellung am Fahrlehrer-Konto speichern (Standard: opt-in FALSE)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS notify_student_on_lesson_created BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. CHECK-Constraint auf notification_jobs.job_type sicher um 'ride_created_notice' erweitern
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
    CHECK (job_type IN ('ride_reminder', 'ride_created_notice', 'student_cancellation_alert'));
