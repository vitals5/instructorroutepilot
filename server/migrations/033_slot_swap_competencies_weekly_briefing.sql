-- 033: Selbstständiger Schüler-Slot-Tausch (Opt-In), Prüfungsreife-Checkliste (Kompetenz-Ampel) & Fahrlehrer-Wochenbriefing (v2.17.0)

-- 1. driving_schools: Konfiguration für optionalen Auto-Slot-Tausch (strikt AUS als Standard) & anpassbare Kompetenzbereiche
ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS auto_slot_swap_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS auto_slot_swap_max_candidates INT NOT NULL DEFAULT 3 CHECK (auto_slot_swap_max_candidates BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS auto_slot_swap_cutoff_minutes INT NOT NULL DEFAULT 120 CHECK (auto_slot_swap_cutoff_minutes >= 30),
  ADD COLUMN IF NOT EXISTS auto_slot_swap_waive_fee_on_fill BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS competency_areas_config JSONB;

-- 2. slot_swap_offers: automatische Nachrücker-Angebote bei Kurzfrist-Stornos
CREATE TABLE IF NOT EXISTS slot_swap_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  cancelled_ride_id UUID NOT NULL REFERENCES planned_rides(id) ON DELETE CASCADE,
  candidate_student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offer_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ,
  vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  secondary_vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  category TEXT NOT NULL DEFAULT 'regular',
  lesson_topic TEXT,
  pickup_type TEXT NOT NULL DEFAULT 'home',
  pickup_label TEXT,
  pickup_address TEXT,
  pickup_lat DOUBLE PRECISION,
  pickup_lng DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_slot_swap_offers_cancelled_ride
  ON slot_swap_offers (cancelled_ride_id, status);

CREATE INDEX IF NOT EXISTS idx_slot_swap_offers_candidate
  ON slot_swap_offers (candidate_student_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_slot_swap_offers_school
  ON slot_swap_offers (school_id, created_at DESC);

-- 3. student_competency_checks: standardisierte Prüfungsreife-Checkliste (Ampel pro Schüler & Bereich)
CREATE TABLE IF NOT EXISTS student_competency_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  competency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'red' CHECK (status IN ('red', 'yellow', 'green')),
  updated_by_instructor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, competency_key)
);

CREATE INDEX IF NOT EXISTS idx_student_competency_checks_school
  ON student_competency_checks (school_id, student_id);

-- 4. users: Schüler-Opt-In für Spontan-Angebote & Fahrlehrer-Wochenbriefing (standardmäßig AUS)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS allow_spontaneous_slot_offers BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS weekly_briefing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS weekly_briefing_weekday INT NOT NULL DEFAULT 7 CHECK (weekly_briefing_weekday IN (1, 7)),
  ADD COLUMN IF NOT EXISTS weekly_briefing_time TIME NOT NULL DEFAULT '18:00:00',
  ADD COLUMN IF NOT EXISTS last_weekly_briefing_week TEXT;

UPDATE users
   SET allow_spontaneous_slot_offers = COALESCE(open_for_short_notice, TRUE)
 WHERE role = 'student';

-- 5. planned_rides.status um 'cancelled_free' erweitern (bei erfolgreicher automatischer Übernahme mit Gebührenerlass)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
     WHERE rel.relname = 'planned_rides'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE planned_rides DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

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
        'cancelled_free',
        'no_show'
      )
    );

-- Atomare Datenbank-Konfliktprüfung aktualisieren ('cancelled_free' gibt Zeitfenster frei)
CREATE OR REPLACE FUNCTION check_planned_ride_school_conflicts()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  new_start TEXT;
  new_end TEXT;
BEGIN
  IF NEW.status IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show') THEN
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
      AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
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
      AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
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
        AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show')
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

-- 6. notification_jobs: student_id nullable (für Fahrlehrer-Wochenbriefing) & job_type erweitern
ALTER TABLE notification_jobs
  ALTER COLUMN student_id DROP NOT NULL;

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
        'ride_reassigned_notice',
        'slot_swap_offer',
        'weekly_instructor_briefing'
      )
    );
