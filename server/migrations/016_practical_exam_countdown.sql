-- Practical exam countdown, weekly target calculation, bottleneck detection, and calendar exam block

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS practical_exam_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS practical_exam_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS practical_exam_visible_to_student BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS estimated_remaining_regular_units INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS exam_countdown_buffer_days INT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS practical_exam_has_time BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS practical_exam_duration_min INT NOT NULL DEFAULT 90,
  ADD COLUMN IF NOT EXISTS exam_auto_adjust_weekly_target BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS practical_exam_failed_at DATE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'users'::regclass
       AND conname = 'users_practical_exam_status_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_practical_exam_status_check
      CHECK (practical_exam_status IN ('none', 'scheduled', 'passed', 'failed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'users'::regclass
       AND conname = 'users_estimated_remaining_regular_units_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_estimated_remaining_regular_units_check
      CHECK (estimated_remaining_regular_units >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'users'::regclass
       AND conname = 'users_exam_countdown_buffer_days_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_exam_countdown_buffer_days_check
      CHECK (exam_countdown_buffer_days >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'users'::regclass
       AND conname = 'users_practical_exam_duration_min_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_practical_exam_duration_min_check
      CHECK (practical_exam_duration_min BETWEEN 30 AND 240);
  END IF;
END $$;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'planned_rides'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%category%'
  LOOP
    EXECUTE format('ALTER TABLE planned_rides DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  ALTER TABLE planned_rides
    ADD CONSTRAINT planned_rides_category_check
    CHECK (category IN ('regular', 'overland', 'highway', 'night', 'special_class', 'practical_exam'));
END $$;

CREATE INDEX IF NOT EXISTS idx_users_practical_exam
  ON users (school_id, practical_exam_status, practical_exam_date)
  WHERE role = 'student' AND practical_exam_date IS NOT NULL;
