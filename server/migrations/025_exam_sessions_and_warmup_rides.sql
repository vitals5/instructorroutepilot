-- Migration 025: TÜV/DEKRA-Prüfungstag-Bündelung, Aufwärm-Fahrstunden & Prüfungs-Erinnerungen (v2.8.0)

-- 1. Neue Klammer-Tabelle exam_sessions
CREATE TABLE IF NOT EXISTS exam_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  secondary_vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  exam_date DATE NOT NULL,
  exam_location_label TEXT NOT NULL,
  exam_location_address TEXT NOT NULL,
  exam_location_lat DOUBLE PRECISION,
  exam_location_lng DOUBLE PRECISION,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exam_sessions_school_date
  ON exam_sessions (school_id, exam_date DESC);

CREATE INDEX IF NOT EXISTS idx_exam_sessions_instructor_date
  ON exam_sessions (instructor_id, exam_date DESC);

-- 2. Erweiterung planned_rides für Verknüpfung, Aufwärmfahrt & Prüfungs-Vorstellungsgebühr
ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS exam_session_id UUID REFERENCES exam_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_warm_up BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS billable_exam_fee BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_planned_rides_exam_session
  ON planned_rides (exam_session_id)
  WHERE exam_session_id IS NOT NULL;

-- 3. Erweiterung notification_jobs.job_type um 'practical_exam_reminder'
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
        'student_cancellation_push',
        'weekly_availability_reminder',
        'practical_exam_reminder'
      )
    );
