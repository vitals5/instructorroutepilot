-- 019: Abrechnungs-Abgleichliste, Fuhrpark-Werkstatt-/HU-Blocker & E-Auto-Ladefenster

-- 1. planned_rides erweitern: Abrechnungs-Abgleichstatus & kostenpflichtige Absagen (cancelled_billable)
ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS billing_sync_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS billing_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS billing_synced_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE planned_rides
  DROP CONSTRAINT IF EXISTS chk_planned_rides_billing_sync_status,
  ADD CONSTRAINT chk_planned_rides_billing_sync_status
    CHECK (billing_sync_status IN ('pending', 'exported', 'synced', 'ignored'));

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
        'cancelled_billable',
        'no_show'
      )
    );

CREATE INDEX IF NOT EXISTS idx_planned_rides_billing_sync
  ON planned_rides (school_id, billing_sync_status, lesson_date DESC);

-- 2. vehicles erweitern: E-Auto-Ladeparameter, Saison-Profil & HU/AU-Fälligkeit
ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS is_electric BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS max_consecutive_drive_minutes INT,
  ADD COLUMN IF NOT EXISTS required_charge_duration_minutes INT,
  ADD COLUMN IF NOT EXISTS preferred_charging_location TEXT,
  ADD COLUMN IF NOT EXISTS electric_season_profile TEXT NOT NULL DEFAULT 'summer',
  ADD COLUMN IF NOT EXISTS next_inspection_due_date DATE;

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS chk_vehicles_max_consecutive_drive_minutes,
  ADD CONSTRAINT chk_vehicles_max_consecutive_drive_minutes
    CHECK (max_consecutive_drive_minutes IS NULL OR max_consecutive_drive_minutes >= 0);

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS chk_vehicles_required_charge_duration_minutes,
  ADD CONSTRAINT chk_vehicles_required_charge_duration_minutes
    CHECK (required_charge_duration_minutes IS NULL OR required_charge_duration_minutes >= 0);

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS chk_vehicles_electric_season_profile,
  ADD CONSTRAINT chk_vehicles_electric_season_profile
    CHECK (electric_season_profile IN ('summer', 'winter'));

-- 3. Neue Tabelle: vehicle_blocked_periods (Werkstatt-, HU/AU-, Reifenwechsel-, Reparatur- & E-Auto-Lade-Blocker)
CREATE TABLE IF NOT EXISTS vehicle_blocked_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  block_type TEXT NOT NULL CHECK (block_type IN ('maintenance', 'inspection', 'tire_change', 'repair', 'charging', 'other')),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  location_branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  location_label TEXT,
  notes TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_vehicle_blocked_periods_range CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_vehicle_blocked_periods_school_veh_time
  ON vehicle_blocked_periods (school_id, vehicle_id, start_at, end_at);

-- 4. Atomare Datenbank-Konfliktprüfung aktualisieren:
--    - cancelled_billable blockiert keine Zeitfenster mehr (wie cancelled / cancelled_by_student / no_show)
--    - aktive Fahrten dürfen sich nicht mit vehicle_blocked_periods überschneiden
CREATE OR REPLACE FUNCTION check_planned_ride_school_conflicts()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  new_start TEXT;
  new_end TEXT;
BEGIN
  IF NEW.status IN ('cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show') THEN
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
      AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show')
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
      AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show')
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
        AND r.status NOT IN ('cancelled', 'cancelled_by_student', 'cancelled_billable', 'no_show')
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
