-- 032: Fahrlehrer-Vertretungs- & Krankheits-Assistent, Serientermine (ride_series) & 3-Schritte-Schüler-Onboarding (v2.15.0)

-- 1. Tabelle ride_series für wiederkehrende Stamm-Termine
CREATE TABLE IF NOT EXISTS ride_series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  recurrence_interval_weeks INT NOT NULL DEFAULT 1 CHECK (recurrence_interval_weeks IN (1, 2)),
  weekday INT NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_time TIME NOT NULL,
  duration_min INT NOT NULL CHECK (duration_min >= 15 AND duration_min <= 480),
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ride_series_school_instructor
  ON ride_series (school_id, instructor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ride_series_student
  ON ride_series (student_id);

-- 2. Erweiterung planned_rides für Serien & Vertretungs-Historie
ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES ride_series(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS original_instructor_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_planned_rides_series
  ON planned_rides (series_id, lesson_date, start_time)
  WHERE series_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_planned_rides_original_instructor
  ON planned_rides (original_instructor_id)
  WHERE original_instructor_id IS NOT NULL;

-- 3. planned_rides.status um 'cancelled_by_school' erweitern
ALTER TABLE planned_rides
  DROP CONSTRAINT IF EXISTS chk_planned_rides_status,
  ADD CONSTRAINT chk_planned_rides_status
    CHECK (
      status IN (
        'draft',
        'confirmed',
        'locked',
        'completed',
        'cancelled',
        'cancelled_by_student',
        'cancelled_by_school',
        'cancelled_billable',
        'no_show'
      )
    );

-- Atomare Datenbank-Konfliktprüfung aktualisieren ('cancelled_by_school' gibt Zeitfenster frei)
CREATE OR REPLACE FUNCTION check_planned_ride_school_conflicts()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  new_start TEXT;
  new_end TEXT;
BEGIN
  IF NEW.status IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'no_show') THEN
    RETURN NEW;
  END IF;

  new_start := LEFT(NEW.start_time, 5);
  new_end := LEFT(NEW.end_time, 5);

  -- Serialisiert konkurrierende Schreibvorgänge für denselben Mandanten und Kalendertag
  PERFORM pg_advisory_xact_lock(hashtext(NEW.school_id::text || ':' || NEW.lesson_date::text));

  IF EXISTS (
    SELECT 1
    FROM planned_rides r
    WHERE r.school_id = NEW.school_id
      AND r.lesson_date = NEW.lesson_date
      AND r.id <> NEW.id
      AND r.student_id = NEW.student_id
      AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'no_show')
      AND LEFT(r.start_time, 5) < new_end
      AND new_start < LEFT(r.end_time, 5)
  ) THEN
    RAISE EXCEPTION 'STUDENT_TIME_CONFLICT' USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM planned_rides r
    WHERE r.school_id = NEW.school_id
      AND r.lesson_date = NEW.lesson_date
      AND r.id <> NEW.id
      AND r.instructor_id = NEW.instructor_id
      AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'no_show')
      AND LEFT(r.start_time, 5) < new_end
      AND new_start < LEFT(r.end_time, 5)
  ) THEN
    RAISE EXCEPTION 'INSTRUCTOR_TIME_CONFLICT' USING ERRCODE = '23P01';
  END IF;

  IF NEW.vehicle_id IS NOT NULL OR NEW.secondary_vehicle_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM planned_rides r
      WHERE r.school_id = NEW.school_id
        AND r.lesson_date = NEW.lesson_date
        AND r.id <> NEW.id
        AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'no_show')
        AND LEFT(r.start_time, 5) < new_end
        AND new_start < LEFT(r.end_time, 5)
        AND (
          (NEW.vehicle_id IS NOT NULL AND (r.vehicle_id = NEW.vehicle_id OR r.secondary_vehicle_id = NEW.vehicle_id))
          OR (NEW.secondary_vehicle_id IS NOT NULL AND (r.vehicle_id = NEW.secondary_vehicle_id OR r.secondary_vehicle_id = NEW.secondary_vehicle_id))
        )
    ) THEN
      RAISE EXCEPTION 'VEHICLE_TIME_CONFLICT' USING ERRCODE = '23P01';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM vehicle_blocked_periods vbp
      WHERE vbp.school_id = NEW.school_id
        AND (
          (NEW.vehicle_id IS NOT NULL AND vbp.vehicle_id = NEW.vehicle_id)
          OR (NEW.secondary_vehicle_id IS NOT NULL AND vbp.vehicle_id = NEW.secondary_vehicle_id)
        )
        AND vbp.start_at < ((NEW.lesson_date + new_end::time) AT TIME ZONE 'Europe/Berlin')
        AND vbp.end_at > ((NEW.lesson_date + new_start::time) AT TIME ZONE 'Europe/Berlin')
    ) THEN
      RAISE EXCEPTION 'VEHICLE_BLOCKED_CONFLICT' USING ERRCODE = '23P01';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 4. schedule_time_blocks.block_category um 'absence_sick' erweitern
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
     WHERE rel.relname = 'schedule_time_blocks'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%block_category%'
  LOOP
    EXECUTE format('ALTER TABLE schedule_time_blocks DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE schedule_time_blocks
  DROP CONSTRAINT IF EXISTS chk_schedule_time_blocks_category,
  ADD CONSTRAINT chk_schedule_time_blocks_category
    CHECK (block_category IN ('theory_class', 'team_meeting', 'admin_office', 'absence_sick', 'other'));

-- 5. users Erweiterung: Onboarding-Abschluss & Fahrlehrer-Erlaubnisklassen
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS teaching_license_classes TEXT[];

-- 6. notification_jobs.job_type um 'ride_reassigned_notice' erweitern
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
        'weekly_plan_published',
        'ride_reassigned_notice'
      )
    );
