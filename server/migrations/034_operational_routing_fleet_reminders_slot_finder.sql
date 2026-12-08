-- v2.18.0: Tagesend-Zielort-Anker, Dunkelheits-Automatik für Nachtfahrten,
-- Fahrzeug-/Begleit-Kopplung, Termin-Erinnerungs-Ping (24h & 2h) & Büro-Terminfinder

-- 1. users: Tagesend-Anker (End-of-Day Home-Routing) & Erinnerungs-Stufen
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS end_of_day_anchor_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS end_of_day_anchor_type TEXT NOT NULL DEFAULT 'instructor_home',
  ADD COLUMN IF NOT EXISTS end_of_day_anchor_branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS end_of_day_anchor_address TEXT,
  ADD COLUMN IF NOT EXISTS end_of_day_anchor_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS end_of_day_anchor_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS end_of_day_weight TEXT NOT NULL DEFAULT 'medium',
  ADD COLUMN IF NOT EXISTS reminder_24h_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS reminder_2h_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reminder_push_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_end_of_day_anchor_type,
  ADD CONSTRAINT chk_users_end_of_day_anchor_type
    CHECK (end_of_day_anchor_type IN ('instructor_home', 'branch', 'vehicle_home', 'custom', 'none'));

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_end_of_day_weight,
  ADD CONSTRAINT chk_users_end_of_day_weight
    CHECK (end_of_day_weight IN ('low', 'medium', 'high'));

-- 2. driving_schools: Dunkelheitsregel für Nachtfahrten & Erinnerungs-Standardvorläufe
ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS night_ride_rule_mode TEXT NOT NULL DEFAULT 'after_civil_dusk',
  ADD COLUMN IF NOT EXISTS night_ride_offset_minutes INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reminder_24h_default_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS reminder_2h_default_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_night_ride_rule_mode,
  ADD CONSTRAINT chk_driving_schools_night_ride_rule_mode
    CHECK (night_ride_rule_mode IN ('after_sunset', 'after_civil_dusk'));

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_night_ride_offset_minutes,
  ADD CONSTRAINT chk_driving_schools_night_ride_offset_minutes
    CHECK (night_ride_offset_minutes BETWEEN -60 AND 60);

-- 3. vehicles: Verpflichtende Fahrzeug- & Begleitfahrzeug-Kopplung (#11)
ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS requires_paired_vehicle BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS paired_vehicle_category TEXT,
  ADD COLUMN IF NOT EXISTS paired_vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL;

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS chk_vehicles_paired_vehicle_category,
  ADD CONSTRAINT chk_vehicles_paired_vehicle_category
    CHECK (
      paired_vehicle_category IS NULL OR
      paired_vehicle_category IN (
        'car',
        'car_manual',
        'car_automatic',
        'motorcycle_chase',
        'support_vehicle',
        'trailer'
      )
    );

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS chk_vehicles_paired_not_self,
  ADD CONSTRAINT chk_vehicles_paired_not_self
    CHECK (paired_vehicle_id IS NULL OR paired_vehicle_id <> id);

CREATE INDEX IF NOT EXISTS idx_vehicles_paired_vehicle_id
  ON vehicles (paired_vehicle_id)
  WHERE paired_vehicle_id IS NOT NULL;

-- 4. notification_jobs: Erweiterung um ride_reminder_24h und ride_reminder_2h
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
        'ride_reminder_24h',
        'ride_reminder_2h',
        'ride_created_notice',
        'student_cancellation_alert',
        'short_notice_offer',
        'student_cancellation_push',
        'weekly_availability_reminder',
        'practical_exam_reminder',
        'ride_cancelled_notice',
        'weekly_plan_published',
        'ride_reassigned_notice',
        'slot_swap_offer',
        'weekly_instructor_briefing'
      )
    );
