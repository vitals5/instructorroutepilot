-- Zeitfenster-gebundene Abhol- und Zielorte, gespeicherte Schülerorte, Sonder-Treffpunkte & KI-Kettenlogik (v2.3.0)

-- 1. Mehrere benannte Orte pro Fahrschüler
CREATE TABLE IF NOT EXISTS student_saved_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  location_category TEXT NOT NULL DEFAULT 'custom'
    CHECK (location_category IN ('home', 'school', 'work', 'transit_hub', 'custom')),
  street TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  is_default_home BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_saved_locations_student
  ON student_saved_locations(student_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_saved_locations_one_default_home
  ON student_saved_locations(student_id)
  WHERE is_default_home = TRUE;

-- 2. Fahrschulweite Sonder-Treffpunkte (z. B. Pendlerparkplatz, Bahnhof, TÜV-Prüfstelle)
CREATE TABLE IF NOT EXISTS special_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  location_category TEXT NOT NULL DEFAULT 'meeting_point'
    CHECK (location_category IN ('meeting_point', 'transit_hub', 'exam_center', 'practice_area', 'custom')),
  street TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_special_locations_school
  ON special_locations(school_id);

-- 3. Erweiterung der Schüler-Verfügbarkeiten um zeitfenster-gebundene Abhol- und Zielorte
ALTER TABLE student_availabilities
  ADD COLUMN IF NOT EXISTS pickup_location_type TEXT NOT NULL DEFAULT 'student_location',
  ADD COLUMN IF NOT EXISTS pickup_location_id UUID,
  ADD COLUMN IF NOT EXISTS pickup_adhoc_address TEXT,
  ADD COLUMN IF NOT EXISTS pickup_adhoc_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS pickup_adhoc_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS dropoff_location_type TEXT NOT NULL DEFAULT 'same_as_pickup',
  ADD COLUMN IF NOT EXISTS dropoff_location_id UUID,
  ADD COLUMN IF NOT EXISTS dropoff_adhoc_address TEXT,
  ADD COLUMN IF NOT EXISTS dropoff_adhoc_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS dropoff_adhoc_lng DOUBLE PRECISION;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'student_availabilities'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%pickup_location_type%'
        OR pg_get_constraintdef(c.oid) ILIKE '%dropoff_location_type%'
      )
  LOOP
    EXECUTE format('ALTER TABLE student_availabilities DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE student_availabilities
  ADD CONSTRAINT chk_student_avail_pickup_location_type
    CHECK (pickup_location_type IN ('student_location', 'branch', 'special_location', 'custom_adhoc')),
  ADD CONSTRAINT chk_student_avail_dropoff_location_type
    CHECK (dropoff_location_type IN ('same_as_pickup', 'student_location', 'branch', 'special_location', 'custom_adhoc', 'flexible'));

-- 4. Präzise Koordinaten-Spalten an planned_rides idempotent sicherstellen
ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS pickup_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS pickup_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS dropoff_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS dropoff_lng DOUBLE PRECISION;

-- 5. Idempotenter Bestandsdaten-Backfill
-- 5a. Primären Wohnort bestehender Fahrschüler in student_saved_locations spiegeln
INSERT INTO student_saved_locations (
  student_id,
  label,
  location_category,
  street,
  postal_code,
  city,
  latitude,
  longitude,
  is_default_home
)
SELECT
  u.id,
  'Wohnort',
  'home',
  COALESCE(u.home_street, ''),
  COALESCE(u.home_postal_code, ''),
  COALESCE(u.home_city, ''),
  u.home_lat,
  u.home_lng,
  TRUE
FROM users u
WHERE u.role = 'student'
  AND (
    COALESCE(BTRIM(u.home_street), '') <> ''
    OR COALESCE(BTRIM(u.home_postal_code), '') <> ''
    OR COALESCE(BTRIM(u.home_city), '') <> ''
  )
  AND NOT EXISTS (
    SELECT 1
    FROM student_saved_locations ssl
    WHERE ssl.student_id = u.id
      AND ssl.is_default_home = TRUE
  );

-- 5b. Bestehende abweichende Abholorte in student_availabilities sauber übernehmen
UPDATE student_availabilities
   SET pickup_location_type = 'custom_adhoc',
       pickup_adhoc_address = BTRIM(pickup_override_address),
       pickup_adhoc_lat = pickup_override_lat,
       pickup_adhoc_lng = pickup_override_lng
 WHERE COALESCE(BTRIM(pickup_override_address), '') <> ''
   AND pickup_adhoc_address IS NULL;
