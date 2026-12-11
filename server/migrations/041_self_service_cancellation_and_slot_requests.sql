-- 041: Konfigurierbare Stornofristen, Self-Service-Absagefristen, Standby-Radar-Auto-Trigger,
-- Offene Buchungs-Slots & Terminwunsch-Anfragen (LH-M03)

ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS free_cancellation_hours INT NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS weekend_free_cancellation_hours INT NULL,
  ADD COLUMN IF NOT EXISTS cancellation_class_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS billable_on_late_cancel BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS auto_trigger_standby_radar BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS standby_radar_trigger_hours INT NOT NULL DEFAULT 72,
  ADD COLUMN IF NOT EXISTS cancellation_fee_notice TEXT NULL,
  ADD COLUMN IF NOT EXISTS allow_student_slot_requests BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_driving_schools_free_cancellation_hours'
  ) THEN
    ALTER TABLE driving_schools
      ADD CONSTRAINT chk_driving_schools_free_cancellation_hours
      CHECK (free_cancellation_hours BETWEEN 0 AND 168);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_driving_schools_weekend_cancellation_hours'
  ) THEN
    ALTER TABLE driving_schools
      ADD CONSTRAINT chk_driving_schools_weekend_cancellation_hours
      CHECK (
        weekend_free_cancellation_hours IS NULL
        OR weekend_free_cancellation_hours BETWEEN 0 AND 168
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_driving_schools_standby_radar_trigger_hours'
  ) THEN
    ALTER TABLE driving_schools
      ADD CONSTRAINT chk_driving_schools_standby_radar_trigger_hours
      CHECK (standby_radar_trigger_hours BETWEEN 1 AND 336);
  END IF;
END $$;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS custom_free_cancellation_hours INT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_custom_free_cancellation_hours'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_custom_free_cancellation_hours
      CHECK (
        custom_free_cancellation_hours IS NULL
        OR custom_free_cancellation_hours BETWEEN 0 AND 168
      );
  END IF;
END $$;

ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS cancellation_actor TEXT NULL,
  ADD COLUMN IF NOT EXISTS billable_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS cancellation_ip_hash TEXT NULL,
  ADD COLUMN IF NOT EXISTS cancellation_fee_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS standby_radar_candidates JSONB NULL,
  ADD COLUMN IF NOT EXISTS standby_radar_computed_at TIMESTAMPTZ NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_planned_rides_cancellation_actor'
  ) THEN
    ALTER TABLE planned_rides
      ADD CONSTRAINT chk_planned_rides_cancellation_actor
      CHECK (
        cancellation_actor IS NULL
        OR cancellation_actor IN ('student', 'instructor', 'dispatcher', 'school_admin', 'system')
      );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS open_booking_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id UUID NULL REFERENCES branches(id) ON DELETE SET NULL,
  vehicle_id UUID NULL REFERENCES vehicles(id) ON DELETE SET NULL,
  secondary_vehicle_id UUID NULL REFERENCES vehicles(id) ON DELETE SET NULL,
  slot_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  duration_min INT NOT NULL CHECK (duration_min BETWEEN 30 AND 240),
  category TEXT NOT NULL DEFAULT 'regular',
  allowed_license_classes TEXT[] NULL,
  pickup_note TEXT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'booked', 'cancelled', 'expired')),
  booked_by_student_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  booked_ride_id UUID NULL REFERENCES planned_rides(id) ON DELETE SET NULL,
  booked_at TIMESTAMPTZ NULL,
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_open_booking_slots_school_date_status
  ON open_booking_slots (school_id, slot_date, status);

CREATE TABLE IF NOT EXISTS slot_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  instructor_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  requested_date DATE NOT NULL,
  window_start TIME NOT NULL,
  window_end TIME NOT NULL,
  preferred_duration_min INT NOT NULL DEFAULT 90 CHECK (preferred_duration_min BETWEEN 45 AND 180),
  category TEXT NOT NULL DEFAULT 'regular',
  pickup_type TEXT NOT NULL DEFAULT 'home' CHECK (pickup_type IN ('home', 'branch', 'meeting_point', 'custom')),
  pickup_label TEXT NULL,
  pickup_address TEXT NULL,
  pickup_lat DOUBLE PRECISION NULL,
  pickup_lng DOUBLE PRECISION NULL,
  student_note TEXT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ NULL,
  decision_note TEXT NULL,
  created_ride_id UUID NULL REFERENCES planned_rides(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_slot_requests_school_status_date
  ON slot_requests (school_id, status, requested_date);

CREATE INDEX IF NOT EXISTS idx_slot_requests_student
  ON slot_requests (student_id, created_at DESC);
