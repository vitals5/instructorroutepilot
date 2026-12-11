-- LH-M06: Financial Controlling Settings (Tariff Rates, Vehicle Cost Profiles, Instructor Cost Profiles)
-- Idempotent PostgreSQL 17 migration

CREATE TABLE IF NOT EXISTS school_tariff_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  license_class TEXT NOT NULL CHECK (
    license_class IN ('DEFAULT', 'B', 'B197', 'B78', 'BE', 'B96', 'A', 'A2', 'A1', 'AM')
  ),
  regular_unit_eur NUMERIC(8,2) NOT NULL DEFAULT 62.00 CHECK (regular_unit_eur >= 0),
  special_overland_unit_eur NUMERIC(8,2) NOT NULL DEFAULT 72.00 CHECK (special_overland_unit_eur >= 0),
  special_highway_unit_eur NUMERIC(8,2) NOT NULL DEFAULT 72.00 CHECK (special_highway_unit_eur >= 0),
  special_night_unit_eur NUMERIC(8,2) NOT NULL DEFAULT 75.00 CHECK (special_night_unit_eur >= 0),
  special_class_unit_eur NUMERIC(8,2) NOT NULL DEFAULT 75.00 CHECK (special_class_unit_eur >= 0),
  practical_exam_fee_eur NUMERIC(8,2) NOT NULL DEFAULT 195.00 CHECK (practical_exam_fee_eur >= 0),
  cancellation_fee_unit_eur NUMERIC(8,2) NOT NULL DEFAULT 55.00 CHECK (cancellation_fee_unit_eur >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, license_class)
);

CREATE INDEX IF NOT EXISTS idx_school_tariff_rates_school
  ON school_tariff_rates (school_id);

CREATE TABLE IF NOT EXISTS vehicle_cost_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  cost_per_km_eur NUMERIC(8,4) NOT NULL DEFAULT 0.4200 CHECK (cost_per_km_eur >= 0),
  monthly_fixed_cost_eur NUMERIC(10,2) NOT NULL DEFAULT 650.00 CHECK (monthly_fixed_cost_eur >= 0),
  estimated_lesson_km_per_unit NUMERIC(6,2) NOT NULL DEFAULT 18.00 CHECK (estimated_lesson_km_per_unit >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, vehicle_id)
);

CREATE INDEX IF NOT EXISTS idx_vehicle_cost_profiles_school
  ON vehicle_cost_profiles (school_id);

CREATE TABLE IF NOT EXISTS instructor_cost_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  teaching_hourly_cost_eur NUMERIC(8,2) NOT NULL DEFAULT 32.00 CHECK (teaching_hourly_cost_eur >= 0),
  idle_hourly_cost_eur NUMERIC(8,2) NOT NULL DEFAULT 26.00 CHECK (idle_hourly_cost_eur >= 0),
  monthly_fixed_overhead_eur NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (monthly_fixed_overhead_eur >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, instructor_id)
);

CREATE INDEX IF NOT EXISTS idx_instructor_cost_profiles_school
  ON instructor_cost_profiles (school_id);
