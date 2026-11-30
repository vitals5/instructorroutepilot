CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Migrations-Tracking
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Globale Systemeinstellungen (z. B. zentraler OpenRouter-API-Key & Standardmodell)
CREATE TABLE system_settings (
  key TEXT PRIMARY KEY,
  value_text TEXT,
  value_encrypted TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

-- Benutzerkonten: Admin, Fahrlehrer und Fahrschüler
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'instructor', 'student')),
  full_name TEXT NOT NULL,
  short_code TEXT,
  phone TEXT,
  instructor_id UUID REFERENCES users(id) ON DELETE CASCADE,
  home_street TEXT,
  home_postal_code TEXT,
  home_city TEXT,
  home_lat DOUBLE PRECISION,
  home_lng DOUBLE PRECISION,
  default_branch_id UUID,
  license_class TEXT NOT NULL DEFAULT 'B' CHECK (license_class IN ('B', 'B197', 'B78')),
  completed_lessons_count INT NOT NULL DEFAULT 0 CHECK (completed_lessons_count >= 0),
  vehicle_override_id UUID,
  transmission_override TEXT CHECK (transmission_override IN ('manual', 'automatic')),
  desired_lessons_per_week INT NOT NULL DEFAULT 2 CHECK (desired_lessons_per_week >= 0 AND desired_lessons_per_week <= 20),
  lesson_duration_min INT NOT NULL DEFAULT 45 CHECK (lesson_duration_min IN (45, 90, 135)),
  student_status TEXT NOT NULL DEFAULT 'active' CHECK (student_status IN ('active', 'paused', 'completed')),
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Mehrere Fahrschul-Filialen pro Fahrlehrer
CREATE TABLE branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  street TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  city TEXT NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  color TEXT NOT NULL DEFAULT '#0f766e',
  is_default_start BOOLEAN NOT NULL DEFAULT FALSE,
  is_default_end BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users
  ADD CONSTRAINT fk_users_default_branch
  FOREIGN KEY (default_branch_id) REFERENCES branches(id) ON DELETE SET NULL;

-- Ausbildungsfahrzeuge (z. B. RMB 828 Schalter, RMB 833 Automatik) pro Fahrlehrer
CREATE TABLE vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  transmission TEXT NOT NULL CHECK (transmission IN ('manual', 'automatic')),
  is_default_for_transmission BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  color TEXT NOT NULL DEFAULT '#0f766e',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users
  ADD CONSTRAINT fk_users_vehicle_override
  FOREIGN KEY (vehicle_override_id) REFERENCES vehicles(id) ON DELETE SET NULL;

-- Arbeitszeitkorridor, Getriebe-Wechselpuffer & B197-Schwellenregeln pro Fahrlehrer
CREATE TABLE work_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instructor_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active_days INT[] NOT NULL DEFAULT ARRAY[1,2,3,4,5],
  day_schedules JSONB,
  start_time TIME NOT NULL DEFAULT '08:00',
  end_time TIME NOT NULL DEFAULT '20:00',
  buffer_minutes INT NOT NULL DEFAULT 10,
  vehicle_switch_buffer_minutes INT NOT NULL DEFAULT 20,
  default_lesson_duration_min INT NOT NULL DEFAULT 45,
  federal_state TEXT NOT NULL DEFAULT 'BY',
  b197_manual_from_lesson INT NOT NULL DEFAULT 5 CHECK (b197_manual_from_lesson >= 1),
  b197_manual_lesson_count INT DEFAULT 10 CHECK (b197_manual_lesson_count IS NULL OR b197_manual_lesson_count >= 1),
  routing_settings JSONB
);

-- Urlaube, Feiertage und sonstige Sperrzeiten
CREATE TABLE blocked_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('vacation', 'holiday', 'other')),
  label TEXT NOT NULL DEFAULT ''
);

-- Zeitfenster, Ausschlusszeiten & abweichende Abholorte pro Fahrschüler
CREATE TABLE student_availabilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_of_week INT CHECK (day_of_week BETWEEN 1 AND 7),
  specific_date DATE,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  pickup_override_address TEXT,
  is_exclusion BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT
);

-- Geplante Fahrstunden / Routenblöcke inkl. Fahrzeug & Getriebeart
CREATE TABLE planned_rides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  transmission TEXT NOT NULL CHECK (transmission IN ('manual', 'automatic')),
  lesson_date DATE NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  duration_min INT NOT NULL CHECK (duration_min > 0),
  pickup_type TEXT NOT NULL DEFAULT 'home',
  pickup_label TEXT NOT NULL DEFAULT '',
  pickup_address TEXT NOT NULL DEFAULT '',
  pickup_lat DOUBLE PRECISION,
  pickup_lng DOUBLE PRECISION,
  dropoff_type TEXT NOT NULL DEFAULT 'home',
  dropoff_label TEXT NOT NULL DEFAULT '',
  dropoff_address TEXT NOT NULL DEFAULT '',
  dropoff_lat DOUBLE PRECISION,
  dropoff_lng DOUBLE PRECISION,
  estimated_deadhead_min INT NOT NULL DEFAULT 0,
  estimated_deadhead_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'locked', 'cancelled')),
  ai_note TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Anonymisierte KI-Nutzungs- und Token-Metriken (ohne PII)
CREATE TABLE ai_planning_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instructor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  model TEXT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  lessons_proposed INT NOT NULL DEFAULT 0,
  prompt_tokens INT,
  completion_tokens INT,
  duration_ms INT,
  status TEXT NOT NULL CHECK (status IN ('success', 'fallback', 'error')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_instructor_role ON users(instructor_id, role);
CREATE INDEX idx_branches_instructor ON branches(instructor_id);
CREATE INDEX idx_vehicles_instructor ON vehicles(instructor_id);
CREATE INDEX idx_blocked_periods_instructor ON blocked_periods(instructor_id, start_date, end_date);
CREATE INDEX idx_avail_student ON student_availabilities(student_id);
CREATE INDEX idx_rides_instructor_date ON planned_rides(instructor_id, lesson_date);
CREATE INDEX idx_rides_student_date ON planned_rides(student_id, lesson_date);
CREATE INDEX idx_ai_logs_created ON ai_planning_logs(created_at DESC);
