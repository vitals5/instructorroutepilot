-- Migration 021: Web-Push-Benachrichtigungen (VAPID & Service Worker) bei Termin-Stornos

-- 1. Mehrfachgeräte-Subscriptions je Benutzer (Fahrlehrer, Zuteiler, Fahrschulleitung)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  device_label TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_active
  ON push_subscriptions (user_id, created_at DESC)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_school_active
  ON push_subscriptions (school_id, user_id)
  WHERE is_active = TRUE;

-- 2. Benutzer-Präferenz für Storno-Pushs in users ergänzen
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS push_on_student_cancel BOOLEAN NOT NULL DEFAULT TRUE;

-- 3. CHECK-Constraint auf notification_jobs.job_type um 'student_cancellation_push' erweitern
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'notification_jobs'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%job_type%'
  LOOP
    EXECUTE format('ALTER TABLE notification_jobs DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE notification_jobs
  DROP CONSTRAINT IF EXISTS chk_notification_jobs_job_type,
  ADD CONSTRAINT chk_notification_jobs_job_type
    CHECK (
      job_type IN (
        'ride_reminder',
        'ride_created_notice',
        'student_cancellation_alert',
        'short_notice_offer',
        'student_cancellation_push'
      )
    );
