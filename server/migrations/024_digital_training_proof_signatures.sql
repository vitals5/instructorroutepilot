-- Migration 024: Digital Training Proof & In-Car / Portal Student Signatures

ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS signature_status TEXT NOT NULL DEFAULT 'unsigned',
  ADD COLUMN IF NOT EXISTS student_signature_data TEXT,
  ADD COLUMN IF NOT EXISTS signed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS signed_by_ip_hash TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'chk_planned_rides_signature_status'
  ) THEN
    ALTER TABLE planned_rides
      ADD CONSTRAINT chk_planned_rides_signature_status
      CHECK (signature_status IN ('unsigned', 'signed_in_car', 'confirmed_via_portal'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_planned_rides_student_sig
  ON planned_rides(student_id, signature_status, lesson_date);
