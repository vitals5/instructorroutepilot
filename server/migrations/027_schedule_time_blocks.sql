-- 027: Flexible Wochen-Zeitblöcke (insb. Theorieunterricht) vor der KI-Planung (v2.10.0)

CREATE TABLE IF NOT EXISTS schedule_time_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  instructor_id UUID REFERENCES users(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  block_category TEXT NOT NULL DEFAULT 'theory_class'
    CHECK (block_category IN ('theory_class', 'team_meeting', 'admin_office', 'other')),
  title TEXT NOT NULL,
  block_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  buffer_before_min INT NOT NULL DEFAULT 0 CHECK (buffer_before_min >= 0 AND buffer_before_min <= 180),
  buffer_after_min INT NOT NULL DEFAULT 0 CHECK (buffer_after_min >= 0 AND buffer_after_min <= 180),
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_schedule_time_blocks_school_date
  ON schedule_time_blocks (school_id, block_date, start_time);

CREATE INDEX IF NOT EXISTS idx_schedule_time_blocks_instructor_date
  ON schedule_time_blocks (instructor_id, block_date, start_time)
  WHERE instructor_id IS NOT NULL;
