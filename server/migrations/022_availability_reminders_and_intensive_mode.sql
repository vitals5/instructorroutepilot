-- Migration 022: Automatischer wöchentlicher Zeitfenster-Reminder & Ferien-/Intensivkurs-Modus

-- 1. Fahrschul-Standards für den automatischen wöchentlichen Zeitfenster-Reminder
ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS weekly_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS weekly_reminder_weekday INT NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS weekly_reminder_time TIME NOT NULL DEFAULT '17:00:00',
  ADD COLUMN IF NOT EXISTS weekly_reminder_horizon_days INT NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS weekly_reminder_min_slots INT NOT NULL DEFAULT 1;

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_weekly_reminder_weekday,
  ADD CONSTRAINT chk_driving_schools_weekly_reminder_weekday
    CHECK (weekly_reminder_weekday BETWEEN 1 AND 7),
  DROP CONSTRAINT IF EXISTS chk_driving_schools_weekly_reminder_horizon_days,
  ADD CONSTRAINT chk_driving_schools_weekly_reminder_horizon_days
    CHECK (weekly_reminder_horizon_days BETWEEN 7 AND 14),
  DROP CONSTRAINT IF EXISTS chk_driving_schools_weekly_reminder_min_slots,
  ADD CONSTRAINT chk_driving_schools_weekly_reminder_min_slots
    CHECK (weekly_reminder_min_slots BETWEEN 1 AND 7);

-- 2. Benutzer-Spalten: Schüler-Opt-in & Idempotenz-Marker + optionale Fahrlehrer-Overrides
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS availability_reminder_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS last_availability_reminder_week TEXT,
  ADD COLUMN IF NOT EXISTS weekly_reminder_enabled BOOLEAN,
  ADD COLUMN IF NOT EXISTS weekly_reminder_weekday INT,
  ADD COLUMN IF NOT EXISTS weekly_reminder_time TIME,
  ADD COLUMN IF NOT EXISTS weekly_reminder_horizon_days INT,
  ADD COLUMN IF NOT EXISTS weekly_reminder_min_slots INT;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_weekly_reminder_weekday,
  ADD CONSTRAINT chk_users_weekly_reminder_weekday
    CHECK (weekly_reminder_weekday IS NULL OR weekly_reminder_weekday BETWEEN 1 AND 7),
  DROP CONSTRAINT IF EXISTS chk_users_weekly_reminder_horizon_days,
  ADD CONSTRAINT chk_users_weekly_reminder_horizon_days
    CHECK (weekly_reminder_horizon_days IS NULL OR weekly_reminder_horizon_days BETWEEN 7 AND 14),
  DROP CONSTRAINT IF EXISTS chk_users_weekly_reminder_min_slots,
  ADD CONSTRAINT chk_users_weekly_reminder_min_slots
    CHECK (weekly_reminder_min_slots IS NULL OR weekly_reminder_min_slots BETWEEN 1 AND 7);

CREATE INDEX IF NOT EXISTS idx_users_availability_reminder_week
  ON users (school_id, last_availability_reminder_week)
  WHERE role = 'student' AND is_active = TRUE;

-- 3. Zeitlich begrenzte Ferien- / Intensivkurs-Zeiträume je Fahrschüler
CREATE TABLE IF NOT EXISTS student_intensive_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Intensiv-Zeitraum',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  daily_start_time TIME NOT NULL DEFAULT '08:00:00',
  daily_end_time TIME NOT NULL DEFAULT '18:00:00',
  active_weekdays INT[] NOT NULL DEFAULT ARRAY[1,2,3,4,5],
  weekday_schedules JSONB,
  intensive_units_per_week INT NOT NULL DEFAULT 6 CHECK (intensive_units_per_week BETWEEN 1 AND 20),
  intensive_max_block_units INT NOT NULL DEFAULT 3 CHECK (intensive_max_block_units BETWEEN 1 AND 4),
  focus_goal TEXT,
  default_pickup_location_id UUID REFERENCES student_saved_locations(id) ON DELETE SET NULL,
  default_dropoff_location_type TEXT NOT NULL DEFAULT 'same_as_pickup'
    CHECK (default_dropoff_location_type IN ('same_as_pickup', 'student_location', 'flexible')),
  default_dropoff_location_id UUID REFERENCES student_saved_locations(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date),
  CHECK (daily_end_time > daily_start_time)
);

CREATE INDEX IF NOT EXISTS idx_student_intensive_periods_student_dates
  ON student_intensive_periods (student_id, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_student_intensive_periods_school_dates
  ON student_intensive_periods (school_id, start_date, end_date);

-- 4. CHECK-Constraint auf notification_jobs.job_type um 'weekly_availability_reminder' erweitern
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
        'weekly_availability_reminder'
      )
    );
