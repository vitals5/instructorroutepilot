-- 042: Mehrsprachigkeit (i18n) für Benutzer, Themen-Vorlagen & Fahrten (LH-M04)

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS preferred_language TEXT NOT NULL DEFAULT 'de';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_preferred_language'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_preferred_language
      CHECK (preferred_language IN ('de', 'en', 'tr', 'ar', 'ru', 'uk'));
  END IF;
END $$;

ALTER TABLE lesson_topic_templates
  ADD COLUMN IF NOT EXISTS i18n_key TEXT NULL;

ALTER TABLE planned_rides
  ADD COLUMN IF NOT EXISTS lesson_topic_i18n_key TEXT NULL;
