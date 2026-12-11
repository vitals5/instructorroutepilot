-- 039: LH-M01 B197-Fortschritts-Tracker, 15-Min.-Testfahrt, Anlage-7-Bescheinigung & Prüfungsreife-Wächter

-- 1. planned_rides erweitern: dokumentiertes Getriebe, Schaltminuten & Testfahrt-Nachweis (§ 17a FeV)
ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS transmission_used TEXT,
  ADD COLUMN IF NOT EXISTS manual_minutes INT,
  ADD COLUMN IF NOT EXISTS is_b197_test_drive BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS b197_test_drive_duration_min INT,
  ADD COLUMN IF NOT EXISTS b197_test_drive_urban_rural_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS b197_test_drive_passed BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_planned_rides_transmission_used') THEN
    ALTER TABLE planned_rides
      ADD CONSTRAINT chk_planned_rides_transmission_used
      CHECK (transmission_used IS NULL OR transmission_used IN ('manual', 'automatic', 'mixed', 'none'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_planned_rides_manual_minutes') THEN
    ALTER TABLE planned_rides
      ADD CONSTRAINT chk_planned_rides_manual_minutes
      CHECK (manual_minutes IS NULL OR (manual_minutes >= 0 AND manual_minutes <= 480));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_planned_rides_b197_test_drive_duration') THEN
    ALTER TABLE planned_rides
      ADD CONSTRAINT chk_planned_rides_b197_test_drive_duration
      CHECK (
        b197_test_drive_duration_min IS NULL
        OR (b197_test_drive_duration_min >= 15 AND b197_test_drive_duration_min <= 240)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_planned_rides_student_b197
  ON planned_rides (student_id, status, is_b197_test_drive)
  WHERE status = 'completed';

-- 2. users erweitern: B197-Ausbildungsbescheinigung (Anlage 7 FeV)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS b197_certificate_issued_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS b197_certificate_issued_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS b197_certificate_number TEXT;

-- 3. driving_schools erweitern: konfigurierbarer Prüfungsanmelde-Wächter für B197
ALTER TABLE driving_schools
  ADD COLUMN IF NOT EXISTS b197_exam_guard_mode TEXT NOT NULL DEFAULT 'warn_confirm',
  ADD COLUMN IF NOT EXISTS b197_required_manual_minutes INT NOT NULL DEFAULT 450;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_driving_schools_b197_exam_guard_mode') THEN
    ALTER TABLE driving_schools
      ADD CONSTRAINT chk_driving_schools_b197_exam_guard_mode
      CHECK (b197_exam_guard_mode IN ('warn_only', 'warn_confirm', 'strict_block'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_driving_schools_b197_required_manual_min') THEN
    ALTER TABLE driving_schools
      ADD CONSTRAINT chk_driving_schools_b197_required_manual_min
      CHECK (b197_required_manual_minutes BETWEEN 45 AND 1800);
  END IF;
END $$;
