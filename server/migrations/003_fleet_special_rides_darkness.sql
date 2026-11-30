-- Ausbau Fahrschul-Disposition: variabler Fahrzeugpool, Gespanne, Zähler (Regulär + Sonderfahrten), B197-Schwelle je Schüler & Status completed/no_show

-- 1. Alte anonyme CHECK-Constraints auf users, vehicles und planned_rides sauber entfernen
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'users'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%license_class%'
        OR pg_get_constraintdef(c.oid) ILIKE '%transmission_override%'
      )
  LOOP
    EXECUTE format('ALTER TABLE users DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'vehicles'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%transmission%'
  LOOP
    EXECUTE format('ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'planned_rides'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%transmission%'
        OR pg_get_constraintdef(c.oid) ILIKE '%status%'
        OR pg_get_constraintdef(c.oid) ILIKE '%category%'
      )
  LOOP
    EXECUTE format('ALTER TABLE planned_rides DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

-- 2. Erweiterungen an users (Fahrschüler: Klassen, Zähler, B197-Schwelle, Zweitfahrzeug-Vorgabe)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS completed_regular_units INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completed_overland_units INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completed_highway_units INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completed_night_units INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completed_special_units INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS b197_switch_at_lesson INT,
  ADD COLUMN IF NOT EXISTS secondary_vehicle_override_id UUID REFERENCES vehicles(id) ON DELETE SET NULL;

UPDATE users
SET completed_regular_units = completed_lessons_count
WHERE completed_regular_units = 0 AND completed_lessons_count > 0;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_license_class,
  ADD CONSTRAINT chk_users_license_class
    CHECK (license_class IN ('B', 'B197', 'B78', 'BE', 'A', 'A2', 'A1', 'AM')),
  DROP CONSTRAINT IF EXISTS chk_users_transmission_override,
  ADD CONSTRAINT chk_users_transmission_override
    CHECK (transmission_override IS NULL OR transmission_override IN ('manual', 'automatic', 'none')),
  DROP CONSTRAINT IF EXISTS chk_users_b197_switch_at_lesson,
  ADD CONSTRAINT chk_users_b197_switch_at_lesson
    CHECK (b197_switch_at_lesson IS NULL OR b197_switch_at_lesson >= 1),
  DROP CONSTRAINT IF EXISTS chk_users_completed_regular_units,
  ADD CONSTRAINT chk_users_completed_regular_units CHECK (completed_regular_units >= 0),
  DROP CONSTRAINT IF EXISTS chk_users_completed_overland_units,
  ADD CONSTRAINT chk_users_completed_overland_units CHECK (completed_overland_units >= 0),
  DROP CONSTRAINT IF EXISTS chk_users_completed_highway_units,
  ADD CONSTRAINT chk_users_completed_highway_units CHECK (completed_highway_units >= 0),
  DROP CONSTRAINT IF EXISTS chk_users_completed_night_units,
  ADD CONSTRAINT chk_users_completed_night_units CHECK (completed_night_units >= 0),
  DROP CONSTRAINT IF EXISTS chk_users_completed_special_units,
  ADD CONSTRAINT chk_users_completed_special_units CHECK (completed_special_units >= 0);

-- 3. Erweiterungen an vehicles (Typ, kompatible Klassen, Standort/Filial-Depot)
ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS vehicle_type TEXT NOT NULL DEFAULT 'car_manual',
  ADD COLUMN IF NOT EXISTS compatible_classes TEXT[] NOT NULL DEFAULT ARRAY['B', 'B197'],
  ADD COLUMN IF NOT EXISTS home_location TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS home_branch_id UUID REFERENCES branches(id) ON DELETE SET NULL;

UPDATE vehicles
SET
  vehicle_type = CASE WHEN transmission = 'automatic' THEN 'car_automatic' ELSE 'car_manual' END,
  compatible_classes = CASE WHEN transmission = 'automatic' THEN ARRAY['B78', 'B197'] ELSE ARRAY['B', 'B197'] END
WHERE vehicle_type = 'car_manual'
  AND compatible_classes = ARRAY['B', 'B197'];

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS chk_vehicles_transmission,
  ADD CONSTRAINT chk_vehicles_transmission
    CHECK (transmission IN ('manual', 'automatic', 'none')),
  DROP CONSTRAINT IF EXISTS chk_vehicles_vehicle_type,
  ADD CONSTRAINT chk_vehicles_vehicle_type
    CHECK (vehicle_type IN ('car_manual', 'car_automatic', 'motorcycle', 'trailer', 'support_vehicle'));

-- 4. Erweiterungen an planned_rides (Kategorie, Gespann-Zweitfahrzeug, Status completed/no_show, Zähler-Tracking)
ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'regular',
  ADD COLUMN IF NOT EXISTS secondary_vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS counted_units INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS counted_category TEXT;

ALTER TABLE planned_rides
  DROP CONSTRAINT IF EXISTS chk_planned_rides_transmission,
  ADD CONSTRAINT chk_planned_rides_transmission
    CHECK (transmission IN ('manual', 'automatic', 'mixed', 'none')),
  DROP CONSTRAINT IF EXISTS chk_planned_rides_status,
  ADD CONSTRAINT chk_planned_rides_status
    CHECK (status IN ('draft', 'confirmed', 'locked', 'completed', 'cancelled', 'no_show')),
  DROP CONSTRAINT IF EXISTS chk_planned_rides_category,
  ADD CONSTRAINT chk_planned_rides_category
    CHECK (category IN ('regular', 'overland', 'highway', 'night', 'special_class')),
  DROP CONSTRAINT IF EXISTS chk_planned_rides_counted_units,
  ADD CONSTRAINT chk_planned_rides_counted_units CHECK (counted_units >= 0);

CREATE INDEX IF NOT EXISTS idx_rides_instructor_category ON planned_rides(instructor_id, category);
CREATE INDEX IF NOT EXISTS idx_vehicles_instructor_type ON vehicles(instructor_id, vehicle_type);
