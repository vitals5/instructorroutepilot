-- 029: Fahrzeug-Verfügbarkeitsfenster & Rhythmus-Zuweisung (v2.12.0)

ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS availability_mode TEXT NOT NULL DEFAULT 'unrestricted';

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS chk_vehicles_availability_mode,
  ADD CONSTRAINT chk_vehicles_availability_mode
    CHECK (availability_mode IN ('unrestricted', 'scheduled_windows'));

CREATE TABLE IF NOT EXISTS vehicle_availability_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  instructor_id UUID REFERENCES users(id) ON DELETE CASCADE,
  rule_kind TEXT NOT NULL CHECK (rule_kind IN ('recurring_pattern', 'date_override_allow', 'date_override_deny')),
  recurrence_interval_weeks INT NOT NULL DEFAULT 1 CHECK (recurrence_interval_weeks BETWEEN 1 AND 8),
  anchor_date DATE,
  weekdays INT[] NOT NULL DEFAULT ARRAY[1,2,3,4,5],
  specific_date DATE,
  start_time TIME NOT NULL DEFAULT '07:00',
  end_time TIME NOT NULL DEFAULT '20:00',
  handover_branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  handover_special_location_id UUID REFERENCES special_locations(id) ON DELETE SET NULL,
  handover_location_label TEXT,
  notes TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (start_time < end_time),
  CHECK (
    (rule_kind = 'recurring_pattern' AND specific_date IS NULL)
    OR (rule_kind IN ('date_override_allow', 'date_override_deny') AND specific_date IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_vehicle_availability_school_vehicle
  ON vehicle_availability_rules (school_id, vehicle_id);

CREATE INDEX IF NOT EXISTS idx_vehicle_availability_vehicle_instructor
  ON vehicle_availability_rules (vehicle_id, instructor_id, rule_kind);

CREATE INDEX IF NOT EXISTS idx_vehicle_availability_specific_date
  ON vehicle_availability_rules (vehicle_id, specific_date)
  WHERE specific_date IS NOT NULL;
