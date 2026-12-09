-- v2.19.0: Sonderfahrten-Ketten-Optimierer & Blockungs-Regel (#6 – Überland, Autobahn & Nacht)

ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS overland_preferred_units INT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS highway_preferred_units INT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS night_preferred_units INT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS special_ride_chain_mode TEXT NOT NULL DEFAULT 'prefer_bundled';

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_overland_preferred_units,
  ADD CONSTRAINT chk_driving_schools_overland_preferred_units
    CHECK (overland_preferred_units BETWEEN 1 AND 6);

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_highway_preferred_units,
  ADD CONSTRAINT chk_driving_schools_highway_preferred_units
    CHECK (highway_preferred_units BETWEEN 1 AND 6);

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_night_preferred_units,
  ADD CONSTRAINT chk_driving_schools_night_preferred_units
    CHECK (night_preferred_units BETWEEN 1 AND 6);

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_special_ride_chain_mode,
  ADD CONSTRAINT chk_driving_schools_special_ride_chain_mode
    CHECK (special_ride_chain_mode IN ('prefer_bundled', 'strict_bundled'));
