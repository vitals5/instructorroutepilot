-- 031: Wochenplan-Entwurfsmodus (is_published), Ride-Buddy-Fahrgemeinschaften & Ausbildungsstand-Übersicht (v2.14.0)

-- 1. Erweiterung planned_rides für Entwurfs-Freigabe & 0-Min.-Buddy-Übergabe
ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS buddy_handover_ride_id UUID REFERENCES planned_rides(id) ON DELETE SET NULL;

UPDATE planned_rides
   SET published_at = COALESCE(published_at, created_at, NOW())
 WHERE is_published = TRUE
   AND published_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_planned_rides_unpublished
  ON planned_rides (school_id, instructor_id, lesson_date)
  WHERE is_published = FALSE;

CREATE INDEX IF NOT EXISTS idx_planned_rides_buddy_handover
  ON planned_rides (buddy_handover_ride_id)
  WHERE buddy_handover_ride_id IS NOT NULL;

CREATE OR REPLACE FUNCTION bump_planned_rides_ical_sequence()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.ical_sequence = OLD.ical_sequence AND (
       NEW.lesson_date IS DISTINCT FROM OLD.lesson_date
    OR NEW.start_time IS DISTINCT FROM OLD.start_time
    OR NEW.end_time IS DISTINCT FROM OLD.end_time
    OR NEW.duration_min IS DISTINCT FROM OLD.duration_min
    OR NEW.category IS DISTINCT FROM OLD.category
    OR NEW.lesson_topic IS DISTINCT FROM OLD.lesson_topic
    OR NEW.pickup_type IS DISTINCT FROM OLD.pickup_type
    OR NEW.pickup_label IS DISTINCT FROM OLD.pickup_label
    OR NEW.pickup_address IS DISTINCT FROM OLD.pickup_address
    OR NEW.dropoff_type IS DISTINCT FROM OLD.dropoff_type
    OR NEW.dropoff_label IS DISTINCT FROM OLD.dropoff_label
    OR NEW.dropoff_address IS DISTINCT FROM OLD.dropoff_address
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
    OR NEW.secondary_vehicle_id IS DISTINCT FROM OLD.secondary_vehicle_id
    OR NEW.instructor_id IS DISTINCT FROM OLD.instructor_id
    OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
    OR NEW.is_warm_up IS DISTINCT FROM OLD.is_warm_up
    OR NEW.exam_session_id IS DISTINCT FROM OLD.exam_session_id
    OR NEW.is_published IS DISTINCT FROM OLD.is_published
    OR NEW.buddy_handover_ride_id IS DISTINCT FROM OLD.buddy_handover_ride_id
  ) THEN
    NEW.ical_sequence := COALESCE(OLD.ical_sequence, 0) + 1;
    NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2. Verknüpfte Ride-Buddy-Fahrgemeinschaften
CREATE TABLE IF NOT EXISTS student_ride_buddies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  student_a_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_b_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notes TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (student_a_id <> student_b_id),
  UNIQUE (school_id, student_a_id, student_b_id)
);

CREATE INDEX IF NOT EXISTS idx_student_ride_buddies_school
  ON student_ride_buddies (school_id);

CREATE INDEX IF NOT EXISTS idx_student_ride_buddies_students
  ON student_ride_buddies (student_a_id, student_b_id);

-- 3. Erweiterung users am Fahrschüler für Lernstand, Prüfungsreife & Ride-Buddy-Opt-In
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS allow_ride_buddy BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS theory_exam_passed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS theory_exam_passed_date DATE,
  ADD COLUMN IF NOT EXISTS basic_training_completed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS exam_readiness_approved BOOLEAN NOT NULL DEFAULT FALSE;

-- 4. Erweiterung notification_jobs.job_type um 'weekly_plan_published'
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
        'practical_exam_reminder',
        'ride_cancelled_notice',
        'weekly_plan_published'
      )
    );
