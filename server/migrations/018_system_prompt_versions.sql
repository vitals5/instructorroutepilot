-- Versionierte KI-System-Prompts mit Genau-Einer-Aktiven-Version je Prompt-Key
CREATE TABLE IF NOT EXISTS system_prompt_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_key TEXT NOT NULL DEFAULT 'ride_planner_system',
  version_number INT NOT NULL CHECK (version_number >= 1),
  prompt_text TEXT NOT NULL,
  change_instruction TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (prompt_key, version_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_active_system_prompt
  ON system_prompt_versions(prompt_key)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_system_prompt_versions_key_ver
  ON system_prompt_versions(prompt_key, version_number DESC);
