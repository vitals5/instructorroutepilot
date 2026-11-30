-- Legal Obligations, Consents (DSGVO/TDDDG/DDG), DPA/AVV & Retention (v1.5.0)
CREATE TABLE IF NOT EXISTS user_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_type TEXT NOT NULL CHECK (consent_type IN ('terms', 'privacy', 'dpa_avv', 'student_notice')),
  document_version TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ip_hash TEXT
);

CREATE INDEX IF NOT EXISTS idx_user_consents_user_id ON user_consents(user_id);
CREATE INDEX IF NOT EXISTS idx_user_consents_lookup ON user_consents(user_id, consent_type, document_version);

CREATE TABLE IF NOT EXISTS legal_documents (
  doc_type TEXT PRIMARY KEY CHECK (doc_type IN ('imprint', 'privacy', 'terms', 'dpa_avv')),
  version TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL
);

ALTER TABLE work_rules
  ADD COLUMN IF NOT EXISTS inactive_student_retention_months INT
    CHECK (inactive_student_retention_months IS NULL OR (inactive_student_retention_months >= 1 AND inactive_student_retention_months <= 120)),
  ADD COLUMN IF NOT EXISTS auto_delete_inactive_students BOOLEAN NOT NULL DEFAULT FALSE;
