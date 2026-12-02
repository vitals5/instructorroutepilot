-- Migration 012: Editable lesson topic, strictly internal instructor notes, and per-school topic templates

ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS lesson_topic TEXT,
  ADD COLUMN IF NOT EXISTS internal_notes TEXT;

CREATE TABLE IF NOT EXISTS lesson_topic_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('regular', 'overland', 'highway', 'night', 'special_class')),
  title TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lesson_topic_templates_school_cat
  ON lesson_topic_templates (school_id, category, sort_order, created_at);
