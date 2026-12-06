-- 028: KI-Planungs-Rollback & Batch-Historie (v2.11.0)

CREATE TABLE IF NOT EXISTS ai_planning_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  target_instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  generated_rides_count INT NOT NULL DEFAULT 0 CHECK (generated_rides_count >= 0),
  reverted_rides_count INT NOT NULL DEFAULT 0 CHECK (reverted_rides_count >= 0),
  prompt_version_number INT,
  used_model TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'partially_reverted', 'reverted')),
  reverted_at TIMESTAMPTZ,
  reverted_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_planning_batches_school_created
  ON ai_planning_batches (school_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_planning_batches_instructor_created
  ON ai_planning_batches (target_instructor_id, created_at DESC);

ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS plan_batch_id UUID REFERENCES ai_planning_batches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS was_manually_modified BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_planned_rides_plan_batch_id
  ON planned_rides (plan_batch_id)
  WHERE plan_batch_id IS NOT NULL;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
     WHERE rel.relname = 'notification_jobs'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%job_type%'
  LOOP
    EXECUTE format('ALTER TABLE notification_jobs DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE notification_jobs
  DROP CONSTRAINT IF EXISTS chk_notification_jobs_job_type,
  ADD CONSTRAINT chk_notification_jobs_job_type
    CHECK (
      job_type IN (
        'ride_reminder',
        'ride_created_notice',
        'student_cancellation_alert',
        'short_notice_offer',
        'student_cancellation_push',
        'weekly_availability_reminder',
        'practical_exam_reminder',
        'ride_cancelled_notice'
      )
    );
