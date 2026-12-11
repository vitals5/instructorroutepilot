-- 040: Wunsch-Zeitfenster-Prioritäten, Ablaufdatum, Portal-Freigabe & erweiterte Serienbuchungen (LH-M02)

ALTER TABLE student_availabilities
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'available',
  ADD COLUMN IF NOT EXISTS valid_from DATE NULL,
  ADD COLUMN IF NOT EXISTS valid_until DATE NULL;

UPDATE student_availabilities
   SET priority = 'blocked'
 WHERE is_exclusion = TRUE
   AND priority = 'available';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_student_availabilities_priority'
  ) THEN
    ALTER TABLE student_availabilities
      ADD CONSTRAINT chk_student_availabilities_priority
      CHECK (priority IN ('preferred', 'available', 'blocked'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_student_availabilities_valid_range'
  ) THEN
    ALTER TABLE student_availabilities
      ADD CONSTRAINT chk_student_availabilities_valid_range
      CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_student_availabilities_priority_validity
  ON student_availabilities (student_id, priority, valid_until);

ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS allow_student_preferred_slots BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE ride_series
  ADD COLUMN IF NOT EXISTS weekdays SMALLINT[] NULL,
  ADD COLUMN IF NOT EXISTS occurrences_count INT NULL,
  ADD COLUMN IF NOT EXISTS until_date DATE NULL;
