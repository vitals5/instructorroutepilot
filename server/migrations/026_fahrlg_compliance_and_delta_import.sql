-- 026: Gesetzlicher FahrlG-Tageslimit-Wächter (§ 28 FahrlG & ArbZG-Pausen), CSV-Re-Import-Delta & Schnell-Schüler (v2.9.0)

-- 1. FahrlG- & ArbZG-Compliance-Regeln auf driving_schools
ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS enforce_fahrlg_limit BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS max_daily_practical_minutes INT NOT NULL DEFAULT 495,
  ADD COLUMN IF NOT EXISTS fahrlg_enforcement_mode TEXT NOT NULL DEFAULT 'strict_block',
  ADD COLUMN IF NOT EXISTS count_practical_exams_in_495_limit BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS mandatory_break_after_minutes INT NOT NULL DEFAULT 360,
  ADD COLUMN IF NOT EXISTS mandatory_break_duration_minutes INT NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS mandatory_break_long_after_minutes INT NOT NULL DEFAULT 540,
  ADD COLUMN IF NOT EXISTS mandatory_break_long_duration_minutes INT NOT NULL DEFAULT 45;

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_max_daily_practical_minutes,
  ADD CONSTRAINT chk_driving_schools_max_daily_practical_minutes
    CHECK (max_daily_practical_minutes BETWEEN 60 AND 495);

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_fahrlg_enforcement_mode,
  ADD CONSTRAINT chk_driving_schools_fahrlg_enforcement_mode
    CHECK (fahrlg_enforcement_mode IN ('strict_block', 'warn_only'));

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_mandatory_break_after,
  ADD CONSTRAINT chk_driving_schools_mandatory_break_after
    CHECK (mandatory_break_after_minutes BETWEEN 120 AND 600);

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_mandatory_break_duration,
  ADD CONSTRAINT chk_driving_schools_mandatory_break_duration
    CHECK (mandatory_break_duration_minutes BETWEEN 0 AND 120);

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_mandatory_break_long_after,
  ADD CONSTRAINT chk_driving_schools_mandatory_break_long_after
    CHECK (mandatory_break_long_after_minutes BETWEEN 240 AND 720);

ALTER TABLE driving_schools
  DROP CONSTRAINT IF EXISTS chk_driving_schools_mandatory_break_long_duration,
  ADD CONSTRAINT chk_driving_schools_mandatory_break_long_duration
    CHECK (mandatory_break_long_duration_minutes BETWEEN 0 AND 120);

-- 2. Ausbildungsstatus, Archivierungszeitpunkt & 30-Sekunden-Schnellanlage am Fahrschüler (users)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS training_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_via_quick_add BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_training_status,
  ADD CONSTRAINT chk_users_training_status
    CHECK (training_status IN ('active', 'paused', 'passed', 'archived'));

-- Bestehende Datensätze konsistent initialisieren (idempotent)
UPDATE users
   SET training_status = 'passed',
       archived_at = COALESCE(archived_at, updated_at, NOW())
 WHERE role = 'student'
   AND practical_exam_status = 'passed'
   AND training_status = 'active';

UPDATE users
   SET training_status = 'archived',
       archived_at = COALESCE(archived_at, updated_at, NOW())
 WHERE role = 'student'
   AND (student_status = 'completed' OR is_active = FALSE)
   AND training_status = 'active';

UPDATE users
   SET training_status = 'paused'
 WHERE role = 'student'
   AND student_status = 'paused'
   AND training_status = 'active';

CREATE INDEX IF NOT EXISTS idx_users_school_training_status
  ON users (school_id, training_status)
  WHERE role = 'student';

-- 3. csv_mapping_templates.mapping_config (JSONB) unterstützt ab v2.9.0 optional die Zielfelder
--    'training_status' sowie 'practical_exam_date' ohne Schema-Änderung an der Spalte selbst.
