-- Fahrschüler-Onboarding (pending_activation, verschlüsselter Einladungslink), Terminerinnerungen-Queue, Schüler-Absage & Export-Grundlagen (v1.6.0)

-- 1. Benutzerkonten erweitern (Onboarding-Status, Zustellstatus & Erinnerungs-/Benachrichtigungseinstellungen)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS invite_delivery_status TEXT,
  ADD COLUMN IF NOT EXISTS invite_delivery_error TEXT,
  ADD COLUMN IF NOT EXISTS invite_last_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_emails_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS reminders_master_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS reminder_offset_hours INT NOT NULL DEFAULT 12,
  ADD COLUMN IF NOT EXISTS notify_on_student_cancel BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS min_cancel_notice_hours INT NOT NULL DEFAULT 24;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_account_status,
  ADD CONSTRAINT chk_users_account_status
    CHECK (account_status IN ('pending_activation', 'active', 'disabled')),
  DROP CONSTRAINT IF EXISTS chk_users_invite_delivery_status,
  ADD CONSTRAINT chk_users_invite_delivery_status
    CHECK (invite_delivery_status IS NULL OR invite_delivery_status IN ('not_sent', 'sent', 'failed')),
  DROP CONSTRAINT IF EXISTS chk_users_reminder_offset_hours,
  ADD CONSTRAINT chk_users_reminder_offset_hours
    CHECK (reminder_offset_hours >= 1 AND reminder_offset_hours <= 168),
  DROP CONSTRAINT IF EXISTS chk_users_min_cancel_notice_hours,
  ADD CONSTRAINT chk_users_min_cancel_notice_hours
    CHECK (min_cancel_notice_hours >= 0 AND min_cancel_notice_hours <= 168);

-- Bestehende Datensätze rückwirkend sauber klassifizieren
UPDATE users
SET
  account_status = CASE
    WHEN is_active = FALSE THEN 'disabled'
    WHEN role = 'student' AND password_hash IS NULL THEN 'pending_activation'
    ELSE 'active'
  END,
  activated_at = CASE
    WHEN password_hash IS NOT NULL THEN COALESCE(activated_at, created_at, NOW())
    ELSE activated_at
  END,
  invite_delivery_status = CASE
    WHEN role = 'student' AND password_hash IS NULL AND invite_delivery_status IS NULL THEN 'not_sent'
    ELSE invite_delivery_status
  END;

CREATE INDEX IF NOT EXISTS idx_users_account_status ON users(instructor_id, role, account_status);

-- 2. Verschlüsselten Token in student_invites ablegen (damit Fahrlehrer aktiven Link erneut kopieren können, ohne gesendete E-Mails zu invalidieren)
ALTER TABLE student_invites
  ADD COLUMN IF NOT EXISTS token_encrypted TEXT;

-- 3. planned_rides um Status 'cancelled_by_student', Absagegrund und Zeitstempel erweitern
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'planned_rides'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE planned_rides DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

ALTER TABLE planned_rides
  DROP CONSTRAINT IF EXISTS chk_planned_rides_status,
  ADD CONSTRAINT chk_planned_rides_status
    CHECK (status IN ('draft', 'confirmed', 'locked', 'completed', 'cancelled', 'cancelled_by_student', 'no_show'));

-- 4. Persistente E-Mail-Outbox-Queue für Terminerinnerungen & Absage-Benachrichtigungen (idempotent + FOR UPDATE SKIP LOCKED)
CREATE TABLE IF NOT EXISTS notification_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type TEXT NOT NULL CHECK (job_type IN ('ride_reminder', 'student_cancellation_alert')),
  idempotency_key TEXT NOT NULL UNIQUE,
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id UUID REFERENCES planned_rides(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INT NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_jobs_due
  ON notification_jobs (status, next_attempt_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_notification_jobs_lesson
  ON notification_jobs (lesson_id)
  WHERE lesson_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notification_jobs_instructor
  ON notification_jobs (instructor_id, created_at DESC);
