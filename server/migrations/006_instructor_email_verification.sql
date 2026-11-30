-- Instructor Registration Hardening, Email Verification & Admin SMTP (v1.5.0)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS admin_approved BOOLEAN NOT NULL DEFAULT TRUE;

-- Existing production accounts stay verified so no active user is locked out on upgrade
UPDATE users
   SET email_verified = TRUE,
       email_verified_at = COALESCE(email_verified_at, created_at, NOW())
 WHERE email_verified = FALSE;

CREATE INDEX IF NOT EXISTS idx_users_unverified_cleanup
  ON users (role, email_verified, created_at)
  WHERE email_verified = FALSE;

CREATE TABLE IF NOT EXISTS email_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  code_hash TEXT,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_user_id ON email_verifications(user_id);
CREATE INDEX IF NOT EXISTS idx_email_verifications_expires_at ON email_verifications(expires_at);

CREATE TABLE IF NOT EXISTS smtp_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  smtp_host TEXT,
  smtp_port INT CHECK (smtp_port IS NULL OR (smtp_port >= 1 AND smtp_port <= 65535)),
  smtp_secure TEXT NOT NULL DEFAULT 'starttls' CHECK (smtp_secure IN ('starttls', 'tls', 'none')),
  smtp_user TEXT,
  smtp_password_encrypted TEXT,
  smtp_from_name TEXT,
  smtp_from_email TEXT,
  verification_ttl_minutes INT NOT NULL DEFAULT 60 CHECK (verification_ttl_minutes >= 5 AND verification_ttl_minutes <= 10080),
  block_disposable_emails BOOLEAN NOT NULL DEFAULT TRUE,
  allowed_email_domains TEXT NOT NULL DEFAULT '',
  require_admin_approval BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO smtp_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
