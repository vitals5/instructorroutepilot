-- LH-IRP-TRAFFIC-001: Realistische Fahrzeiten & Stau-/Verkehrsprofile (Phasen 1-3)

-- 1. Verkehrsprofile pro Fahrschule (und optional pro Filiale)
CREATE TABLE IF NOT EXISTS traffic_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  branch_id UUID NULL REFERENCES branches(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  preset_key VARCHAR(40) NOT NULL DEFAULT 'mid_city',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  federal_state VARCHAR(10) NULL,
  handover_buffer_min INTEGER NOT NULL DEFAULT 5,
  vehicle_switch_buffer_min INTEGER NOT NULL DEFAULT 10,
  exam_safety_factor NUMERIC(4, 2) NOT NULL DEFAULT 1.15,
  exam_min_extra_min INTEGER NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_traffic_profiles_school_default
  ON traffic_profiles (school_id)
  WHERE branch_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_traffic_profiles_school_branch
  ON traffic_profiles (school_id, branch_id)
  WHERE branch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_traffic_profiles_school_active
  ON traffic_profiles (school_id, is_active);

-- 2. Zeitfenster-Regeln
CREATE TABLE IF NOT EXISTS traffic_time_windows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES traffic_profiles(id) ON DELETE CASCADE,
  label VARCHAR(80) NOT NULL,
  weekdays SMALLINT[] NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  urban_factor NUMERIC(4, 2) NOT NULL DEFAULT 1.00,
  rural_factor NUMERIC(4, 2) NOT NULL DEFAULT 1.00,
  highway_factor NUMERIC(4, 2) NOT NULL DEFAULT 1.00,
  fixed_buffer_min INTEGER NOT NULL DEFAULT 0,
  is_school_traffic BOOLEAN NOT NULL DEFAULT FALSE,
  apply_during_school_holidays BOOLEAN NOT NULL DEFAULT FALSE,
  holiday_fallback_factor NUMERIC(4, 2) NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_traffic_time_windows_profile_sort
  ON traffic_time_windows (profile_id, sort_order);

-- 3. Cache für OSRM-Basisrouten inkl. Streckenanteilen (4 Nachkommastellen ≈ 11m)
CREATE TABLE IF NOT EXISTS route_segment_cache (
  origin_hash VARCHAR(32) NOT NULL,
  dest_hash VARCHAR(32) NOT NULL,
  distance_m INTEGER NOT NULL,
  base_duration_sec INTEGER NOT NULL,
  urban_sec INTEGER NOT NULL DEFAULT 0,
  rural_sec INTEGER NOT NULL DEFAULT 0,
  highway_sec INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (origin_hash, dest_hash)
);

-- 4. Bundesland-Schulferienzeiträume (lokal gecacht, ohne externes Live-Tracking)
CREATE TABLE IF NOT EXISTS school_holiday_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  federal_state VARCHAR(10) NOT NULL,
  year SMALLINT NOT NULL,
  name VARCHAR(80) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  source VARCHAR(20) NOT NULL DEFAULT 'builtin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (federal_state, year, name, start_date)
);

CREATE INDEX IF NOT EXISTS idx_school_holiday_periods_state_dates
  ON school_holiday_periods (federal_state, start_date, end_date);

-- 5. Anonymisierte Erfahrungs-Kalibrierung (Fahrlehrer-Feedback zu Stau-Abweichungen)
CREATE TABLE IF NOT EXISTS traffic_delay_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id UUID NOT NULL REFERENCES planned_rides(id) ON DELETE CASCADE,
  lesson_date DATE NOT NULL,
  weekday SMALLINT NOT NULL,
  departure_hour SMALLINT NOT NULL,
  dominant_segment VARCHAR(16) NOT NULL DEFAULT 'urban',
  planned_transfer_min INTEGER NOT NULL DEFAULT 0,
  reported_extra_min INTEGER NOT NULL,
  window_label VARCHAR(80) NULL,
  note VARCHAR(250) NULL,
  applied_to_profile_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_traffic_delay_feedback_school_created
  ON traffic_delay_feedback (school_id, applied_to_profile_at, created_at DESC);
