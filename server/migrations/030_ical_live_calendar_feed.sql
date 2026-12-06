-- 030: Persönlicher Live-Kalender-Feed (iCal / WebCal-Abo) für Fahrlehrer, Zuteiler & Fahrschüler (v2.13.0)

-- 1. Erweiterung users für Token-Authentifizierung, Datenschutzmodus & Büro-Feed-Filter
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS ical_feed_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ical_feed_token TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS ical_privacy_mode TEXT NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS ical_feed_last_accessed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ical_feed_scope TEXT NOT NULL DEFAULT 'own',
  ADD COLUMN IF NOT EXISTS ical_feed_instructor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ical_feed_branch_id UUID REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_ical_privacy_mode,
  ADD CONSTRAINT chk_users_ical_privacy_mode
    CHECK (ical_privacy_mode IN ('full', 'anonymized'));

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_ical_feed_scope,
  ADD CONSTRAINT chk_users_ical_feed_scope
    CHECK (ical_feed_scope IN ('own', 'school', 'instructor', 'branch'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ical_feed_token
  ON users(ical_feed_token)
  WHERE ical_feed_token IS NOT NULL;

-- 2. RFC-5545 SEQUENCE & LAST-MODIFIED Tracking auf planned_rides & schedule_time_blocks
ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS ical_sequence INT NOT NULL DEFAULT 0;

ALTER TABLE planned_rides
  DROP CONSTRAINT IF EXISTS chk_planned_rides_ical_sequence,
  ADD CONSTRAINT chk_planned_rides_ical_sequence
    CHECK (ical_sequence >= 0);

ALTER TABLE schedule_time_blocks
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS ical_sequence INT NOT NULL DEFAULT 0;

ALTER TABLE schedule_time_blocks
  DROP CONSTRAINT IF EXISTS chk_schedule_time_blocks_ical_sequence,
  ADD CONSTRAINT chk_schedule_time_blocks_ical_sequence
    CHECK (ical_sequence >= 0);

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
  ) THEN
    NEW.ical_sequence := COALESCE(OLD.ical_sequence, 0) + 1;
    NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_bump_planned_rides_ical_sequence ON planned_rides;
CREATE TRIGGER trg_bump_planned_rides_ical_sequence
  BEFORE UPDATE ON planned_rides
  FOR EACH ROW
  EXECUTE FUNCTION bump_planned_rides_ical_sequence();

CREATE OR REPLACE FUNCTION bump_schedule_time_blocks_ical_sequence()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.ical_sequence = OLD.ical_sequence AND (
       NEW.title IS DISTINCT FROM OLD.title
    OR NEW.block_category IS DISTINCT FROM OLD.block_category
    OR NEW.block_date IS DISTINCT FROM OLD.block_date
    OR NEW.start_time IS DISTINCT FROM OLD.start_time
    OR NEW.end_time IS DISTINCT FROM OLD.end_time
    OR NEW.buffer_before_min IS DISTINCT FROM OLD.buffer_before_min
    OR NEW.buffer_after_min IS DISTINCT FROM OLD.buffer_after_min
    OR NEW.instructor_id IS DISTINCT FROM OLD.instructor_id
    OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
  ) THEN
    NEW.ical_sequence := COALESCE(OLD.ical_sequence, 0) + 1;
    NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_bump_schedule_time_blocks_ical_sequence ON schedule_time_blocks;
CREATE TRIGGER trg_bump_schedule_time_blocks_ical_sequence
  BEFORE UPDATE ON schedule_time_blocks
  FOR EACH ROW
  EXECUTE FUNCTION bump_schedule_time_blocks_ical_sequence();
