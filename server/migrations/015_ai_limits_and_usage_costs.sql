-- KI-Limits, Pro-Fahrschule/Fahrlehrer Token- und Kosten-Tracking (USD/EUR)

ALTER TABLE ai_planning_logs
  ALTER COLUMN period_start DROP NOT NULL,
  ALTER COLUMN period_end DROP NOT NULL;

ALTER TABLE ai_planning_logs
  ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES driving_schools(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS triggered_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS feature TEXT NOT NULL DEFAULT 'schedule_plan'
    CHECK (feature IN ('schedule_plan', 'csv_import_mapping', 'admin_test')),
  ADD COLUMN IF NOT EXISTS student_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS reasoning_tokens INT,
  ADD COLUMN IF NOT EXISTS is_estimated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS cost_usd NUMERIC(12,6),
  ADD COLUMN IF NOT EXISTS cost_is_estimated BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'ai_planning_logs'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE ai_planning_logs DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;

  ALTER TABLE ai_planning_logs
    ADD CONSTRAINT ai_planning_logs_status_check
    CHECK (status IN ('success', 'fallback', 'error', 'timeout', 'cancelled'));
END $$;

UPDATE ai_planning_logs l
SET school_id = u.school_id
FROM users u
WHERE l.school_id IS NULL
  AND l.instructor_id = u.id
  AND u.school_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_logs_school_created
  ON ai_planning_logs(school_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_logs_instructor_created
  ON ai_planning_logs(instructor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_logs_feature_created
  ON ai_planning_logs(feature, created_at DESC);
