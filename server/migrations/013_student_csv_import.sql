-- Migration 013: DSGVO-compliant CSV/XLSX student import, mapping templates, async geocoding & batch rollback

CREATE TABLE IF NOT EXISTS csv_mapping_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mapping_config JSONB NOT NULL,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_csv_mapping_templates_school
  ON csv_mapping_templates (school_id, created_at DESC);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS import_batch_id UUID,
  ADD COLUMN IF NOT EXISTS geocoding_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (geocoding_status IN ('pending', 'resolved', 'failed', 'skipped')),
  ADD COLUMN IF NOT EXISTS max_block_units INT
    CHECK (max_block_units IS NULL OR (max_block_units >= 1 AND max_block_units <= 4));

-- Mark existing rows explicitly so the background geocoding worker only picks up newly imported pending addresses
UPDATE users
   SET geocoding_status = CASE
     WHEN home_lat IS NOT NULL AND home_lng IS NOT NULL THEN 'resolved'
     ELSE 'skipped'
   END
 WHERE geocoding_status = 'pending';

CREATE INDEX IF NOT EXISTS idx_users_import_batch_id
  ON users (import_batch_id)
  WHERE import_batch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_users_geocoding_pending
  ON users (school_id, geocoding_status)
  WHERE role = 'student' AND geocoding_status = 'pending';
