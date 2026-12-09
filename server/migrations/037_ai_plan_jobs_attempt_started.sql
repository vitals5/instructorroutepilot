ALTER TABLE ai_plan_jobs
  ADD COLUMN IF NOT EXISTS attempt_started_at TIMESTAMPTZ;

UPDATE ai_plan_jobs
   SET attempt_started_at = started_at
 WHERE attempt_started_at IS NULL;
