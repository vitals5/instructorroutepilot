-- LH-M05: WhatsApp Business Cloud API, EU SMS Gateways, Priority Cascade & Notification Logs

CREATE TABLE IF NOT EXISTS school_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms')),
  provider TEXT NOT NULL CHECK (provider IN ('meta_whatsapp_cloud', 'seven_io', 'twilio_eu', 'sipgate')),
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  credentials_encrypted TEXT,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  monthly_message_limit INT NOT NULL DEFAULT 500 CHECK (monthly_message_limit >= 0),
  monthly_cost_limit_eur NUMERIC(8,2) NOT NULL DEFAULT 50.00 CHECK (monthly_cost_limit_eur >= 0),
  estimated_cost_per_message_eur NUMERIC(6,4) NOT NULL DEFAULT 0.0750 CHECK (estimated_cost_per_message_eur >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_school_integrations_lookup
  ON school_integrations (school_id, channel, is_enabled);

CREATE TABLE IF NOT EXISTS notification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES driving_schools(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  lesson_id UUID REFERENCES planned_rides(id) ON DELETE SET NULL,
  job_id UUID REFERENCES notification_jobs(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'ride_reminder_24h',
      'ride_reminder_2h',
      'short_notice_offer',
      'slot_swap_offer',
      'delay_notice',
      'opt_in_confirmation',
      'test_message'
    )
  ),
  channel TEXT NOT NULL CHECK (channel IN ('email', 'web_push', 'whatsapp', 'sms')),
  provider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (
    status IN (
      'queued',
      'sent',
      'delivered',
      'read',
      'failed',
      'skipped_budget',
      'skipped_opt_out'
    )
  ),
  provider_message_id TEXT,
  recipient_hash TEXT,
  language TEXT NOT NULL DEFAULT 'de',
  estimated_cost_eur NUMERIC(8,4) NOT NULL DEFAULT 0,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_school_created
  ON notification_logs (school_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_logs_school_channel_created
  ON notification_logs (school_id, channel, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_logs_provider_msg_id
  ON notification_logs (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notification_logs_user_created
  ON notification_logs (user_id, created_at DESC);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_status TEXT NOT NULL DEFAULT 'none'
    CHECK (whatsapp_opt_in_status IN ('none', 'pending_confirmation', 'confirmed', 'opted_out')),
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS sms_opt_in_status TEXT NOT NULL DEFAULT 'none'
    CHECK (sms_opt_in_status IN ('none', 'pending_confirmation', 'confirmed', 'opted_out')),
  ADD COLUMN IF NOT EXISTS sms_opt_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sms_opt_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sms_opt_in_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS notification_channel_cascade TEXT[] NOT NULL DEFAULT ARRAY['web_push','whatsapp','sms','email']::TEXT[],
  ADD COLUMN IF NOT EXISTS notification_cascade_fallback_minutes INT NOT NULL DEFAULT 30
    CHECK (notification_cascade_fallback_minutes BETWEEN 5 AND 180);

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
        'ride_reminder_24h',
        'ride_reminder_2h',
        'ride_created_notice',
        'student_cancellation_alert',
        'short_notice_offer',
        'student_cancellation_push',
        'weekly_availability_reminder',
        'practical_exam_reminder',
        'ride_cancelled_notice',
        'weekly_plan_published',
        'ride_reassigned_notice',
        'slot_swap_offer',
        'weekly_instructor_briefing',
        'cascade_fallback',
        'delay_notice'
      )
    );
