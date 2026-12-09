CREATE TABLE IF NOT EXISTS ai_plan_jobs (
  id UUID PRIMARY KEY,
  school_id UUID REFERENCES driving_schools(id) ON DELETE CASCADE,
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by_role TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
  phase TEXT NOT NULL,
  phase_label TEXT NOT NULL,
  phase_detail TEXT,
  attempt INT NOT NULL DEFAULT 1,
  model TEXT,
  reasoning_effort TEXT,
  timeout_ms INT NOT NULL DEFAULT 300000,
  range_start DATE NOT NULL,
  range_end DATE NOT NULL,
  student_count INT NOT NULL DEFAULT 0,
  geocoding_progress JSONB,
  detected_rides_count INT NOT NULL DEFAULT 0,
  reasoning_buffer TEXT NOT NULL DEFAULT '',
  reasoning_chars INT NOT NULL DEFAULT 0,
  reasoning_truncated BOOLEAN NOT NULL DEFAULT FALSE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  phase_timings JSONB NOT NULL DEFAULT '{}'::jsonb,
  proposal_json JSONB,
  error_message TEXT,
  error_code TEXT,
  diagnostic_report_id UUID,
  diagnostic_report_code TEXT,
  acknowledged_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_plan_jobs_instructor_started
  ON ai_plan_jobs (instructor_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_plan_jobs_status_updated
  ON ai_plan_jobs (status, updated_at DESC);
