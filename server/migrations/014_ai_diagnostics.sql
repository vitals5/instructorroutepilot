-- DSGVO-konforme KI-Diagnose- und Fehlerberichte (ohne Schüler-Klarnamen/PII)
CREATE TABLE IF NOT EXISTS ai_diagnostic_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_code TEXT NOT NULL UNIQUE,
  planning_log_id UUID REFERENCES ai_planning_logs(id) ON DELETE SET NULL,
  school_id UUID REFERENCES driving_schools(id) ON DELETE SET NULL,
  instructor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reported_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('server_auto', 'user_report')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'fallback', 'error', 'timeout', 'cancelled', 'client_error')),
  user_reported BOOLEAN NOT NULL DEFAULT FALSE,
  user_reported_at TIMESTAMPTZ,
  user_note TEXT,
  admin_note TEXT,
  resolved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  model TEXT,
  reasoning_effort TEXT,
  temperature NUMERIC(4,2),
  timeout_ms INT,
  period_start DATE,
  period_end DATE,
  student_count INT NOT NULL DEFAULT 0,
  lessons_proposed INT NOT NULL DEFAULT 0,
  routing_source TEXT,
  failed_phase TEXT,
  error_code TEXT,
  error_message TEXT,
  duration_ms INT,
  prompt_tokens INT,
  completion_tokens INT,
  reasoning_chars INT NOT NULL DEFAULT 0,
  finish_reason TEXT,
  attempts INT NOT NULL DEFAULT 0,
  phase_timings JSONB NOT NULL DEFAULT '{}'::jsonb,
  client_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  validation_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  reasoning_excerpt TEXT,
  raw_response_excerpt TEXT,
  user_prompt_excerpt TEXT,
  admin_email_sent BOOLEAN NOT NULL DEFAULT FALSE,
  admin_email_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_diag_created
  ON ai_diagnostic_reports(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_diag_status_reported
  ON ai_diagnostic_reports(status, user_reported, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_diag_school
  ON ai_diagnostic_reports(school_id, created_at DESC);
