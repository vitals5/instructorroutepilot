import { getPool } from '../db.js';
import { hashEmailForAudit } from './crypto.js';
import { anonymizeIp } from './rateLimit.js';

export type SecurityAuditEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGIN_BLOCKED_UNVERIFIED'
  | 'LOGIN_BLOCKED_PENDING_APPROVAL'
  | 'ACCOUNT_LOCKED'
  | 'RATE_LIMITED'
  | 'PASSWORD_CHANGED'
  | 'INVITE_CREATED'
  | 'INVITE_USED'
  | 'REFRESH_REPLAY_DETECTED'
  | 'LOGOUT'
  | 'REGISTER_SUCCESS'
  | 'REGISTER_PENDING_VERIFICATION'
  | 'REGISTER_DUPLICATE_ATTEMPT'
  | 'EMAIL_VERIFIED'
  | 'EMAIL_VERIFICATION_FAILED'
  | 'VERIFICATION_RESENT'
  | 'UNVERIFIED_ACCOUNTS_CLEANED'
  | 'SMTP_SETTINGS_UPDATED'
  | 'SMTP_TEST_SENT'
  | 'CAPTCHA_CHALLENGE'
  | 'BACKUP_CREATED'
  | 'BACKUP_RESTORED'
  | 'BACKUP_DELETED'
  | 'BACKUP_VERIFIED'
  | 'BACKUP_CONFIG_UPDATED'
  | 'BREAK_GLASS_ADMIN_RESET'
  | 'CONSENT_ACCEPTED'
  | 'LEGAL_DOCUMENT_UPDATED'
  | 'LEGAL_OPERATOR_UPDATED'
  | 'GDPR_DATA_EXPORTED'
  | 'STUDENT_ANONYMIZED'
  | 'ACCOUNT_SELF_DELETED'
  | 'INACTIVE_STUDENTS_CLEANED'
  | 'STUDENT_INVITE_EMAIL_FAILED'
  | 'REMINDER_SENT'
  | 'LESSON_CREATED_NOTICE_SENT'
  | 'REMINDER_UNSUBSCRIBED'
  | 'STUDENT_CANCELLED_LESSON'
  | 'NOTIFICATION_SETTINGS_UPDATED'
  | 'STUDENT_AVAILABILITY_REQUESTED'
  | 'SHORT_NOTICE_OFFER_SENT'
  | 'SHORT_NOTICE_OFFER_CLAIMED'
  | 'STAFF_INVITE_CREATED'
  | 'STAFF_INVITE_USED'
  | 'STAFF_ROLE_CHANGED'
  | 'STUDENT_CSV_IMPORTED'
  | 'STUDENT_CSV_IMPORT_AI_MAPPING'
  | 'STUDENT_CSV_IMPORT_ROLLBACK'
  | 'AI_DIAGNOSTIC_REPORTED'
  | 'AI_DIAGNOSTIC_UPDATED'
  | 'SYSTEM_PROMPT_VERSION_CREATED'
  | 'SYSTEM_PROMPT_ROLLED_BACK'
  | 'SYSTEM_PROMPT_RESET_DEFAULT'
  | 'SYSTEM_PROMPT_IMPORTED'
  | 'SYSTEM_PROMPT_SANDBOX_TESTED'
  | 'SYSTEM_PROMPT_CONFIG_UPDATED'
  | 'PUSH_SUBSCRIPTION_SAVED'
  | 'PUSH_SUBSCRIPTION_DELETED'
  | 'PUSH_PREFERENCES_UPDATED'
  | 'PUSH_TEST_SENT'
  | 'STUDENT_CANCELLATION_PUSH_SENT'
  | 'WEEKLY_AVAILABILITY_REMINDER_SENT'
  | 'MANUAL_AVAILABILITY_REMINDER_TRIGGERED'
  | 'AVAILABILITY_REMINDER_SETTINGS_UPDATED'
  | 'INTENSIVE_PERIOD_SAVED'
  | 'INTENSIVE_PERIOD_DELETED'
  | 'RIDE_SIGNED_IN_CAR'
  | 'RIDE_CONFIRMED_VIA_PORTAL'
  | 'RIDE_SIGNATURE_RESET'
  | 'EXAM_SESSION_CREATED'
  | 'EXAM_SESSION_DELETED'
  | 'EXAM_RESULT_RECORDED'
  | 'PRACTICAL_EXAM_REMINDER_SENT'
  | 'FAHRLG_COMPLIANCE_UPDATED'
  | 'FAHRLG_LIMIT_OVERRIDE_CONFIRMED'
  | 'FAHRLG_BREAK_WARNING'
  | 'STUDENT_ARCHIVED'
  | 'STUDENT_RESTORED'
  | 'STUDENT_QUICK_CREATED'
  | 'STUDENT_CSV_DELTA_ARCHIVED'
  | 'SCHEDULE_TIME_BLOCK_CREATED'
  | 'SCHEDULE_TIME_BLOCK_UPDATED'
  | 'SCHEDULE_TIME_BLOCK_DELETED'
  | 'SCHEDULE_TIME_BLOCKS_COPIED_PREV_WEEK'
  | 'AI_PLAN_BATCH_CREATED'
  | 'AI_PLAN_BATCH_REVERTED'
  | 'VEHICLE_AVAILABILITY_MODE_UPDATED'
  | 'VEHICLE_AVAILABILITY_RULE_CREATED'
  | 'VEHICLE_AVAILABILITY_RULE_UPDATED'
  | 'VEHICLE_AVAILABILITY_RULE_DELETED'
  | 'VEHICLE_AVAILABILITY_WIZARD_APPLIED'
  | 'LESSON_CANCELLED_NOTICE_SENT'
  | 'ICAL_FEED_ENABLED'
  | 'ICAL_FEED_DISABLED'
  | 'ICAL_FEED_TOKEN_ROTATED'
  | 'ICAL_FEED_SETTINGS_UPDATED'
  | 'ICAL_FEED_AUTO_DISABLED_ARCHIVED'
  | 'RIDES_PUBLISHED'
  | 'WEEKLY_PLAN_PUBLISHED_NOTICE_SENT'
  | 'RIDE_BUDDY_PAIR_CREATED'
  | 'RIDE_BUDDY_PAIR_DELETED'
  | 'STUDENT_MILESTONES_UPDATED'
  | 'INSTRUCTOR_ABSENCE_PROCESSED'
  | 'RIDE_REASSIGNED_NOTICE_SENT'
  | 'RIDE_SERIES_CREATED'
  | 'RIDE_SERIES_UPDATED'
  | 'RIDE_SERIES_CANCELLED'
  | 'STUDENT_ONBOARDING_COMPLETED'
  | 'USER_ONBOARDING_COMPLETED'
  | 'STUDENT_HOME_ADDRESS_UPDATED'
  | 'AUTO_SLOT_SWAP_CONFIG_UPDATED'
  | 'SLOT_SWAP_OFFER_SENT'
  | 'SLOT_SWAP_OFFER_ACCEPTED'
  | 'SLOT_SWAP_OFFER_DECLINED'
  | 'STUDENT_COMPETENCIES_UPDATED'
  | 'COMPETENCY_AREAS_CONFIG_UPDATED'
  | 'WEEKLY_BRIEFING_SETTINGS_UPDATED'
  | 'WEEKLY_INSTRUCTOR_BRIEFING_SENT'
  | 'END_OF_DAY_ANCHOR_UPDATED'
  | 'NIGHT_RIDE_RULES_UPDATED'
  | 'REMINDER_DEFAULTS_UPDATED'
  | 'SLOT_FINDER_BOOKED'
  | 'SPECIAL_RIDE_CHAINS_UPDATED'
  | 'TRAFFIC_PROFILE_UPDATED'
  | 'B197_TEST_DRIVE_RECORDED'
  | 'B197_CERTIFICATE_ISSUED'
  | 'B197_EXAM_GUARD_OVERRIDE_CONFIRMED'
  | 'B197_GUARD_CONFIG_UPDATED'
  | 'SCHOOL_PORTAL_AVAILABILITY_POLICY_UPDATED'
  | 'SCHOOL_CANCELLATION_POLICY_UPDATED'
  | 'OPEN_BOOKING_SLOT_CREATED'
  | 'STUDENT_BOOKED_OPEN_SLOT'
  | 'STUDENT_SLOT_REQUEST_CREATED'
  | 'SLOT_REQUEST_APPROVED'
  | 'SLOT_REQUEST_REJECTED'
  | 'USER_LANGUAGE_UPDATED'
  | 'SCHOOL_INTEGRATION_UPDATED'
  | 'MESSAGING_OPT_IN_REQUESTED'
  | 'MESSAGING_OPT_IN_CONFIRMED'
  | 'MESSAGING_OPT_OUT_RECORDED'
  | 'LESSON_DELAY_NOTICE_SENT'
  | 'STANDBY_MULTICHANNEL_DISPATCHED'
  | 'SCHOOL_FINANCIAL_SETTINGS_UPDATED';

const SENSITIVE_KEY_RE = /pass|token|secret|key|auth|cookie|credential/i;

function sanitizeDetails(input: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!input) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_RE.test(key)) continue;
    if (value === null || typeof value === 'number' || typeof value === 'boolean') {
      clean[key] = value;
    } else if (typeof value === 'string') {
      clean[key] = value.slice(0, 180);
    } else if (typeof value === 'object' && !Array.isArray(value)) {
      clean[key] = sanitizeDetails(value as Record<string, unknown>);
    }
  }
  return clean;
}

export async function recordSecurityAuditEvent(params: {
  eventType: SecurityAuditEventType;
  userId?: string | null;
  email?: string | null;
  ip?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  const emailHash = params.email?.trim() ? hashEmailForAudit(params.email) : null;
  const ipAnonymized = params.ip ? anonymizeIp(params.ip) : null;
  const safeDetails = sanitizeDetails(params.details);
  const ts = new Date().toISOString();

  console.log(
    '[audit]',
    JSON.stringify({
      event: params.eventType,
      ts,
      ...(params.userId ? { userId: params.userId } : {}),
      ...(emailHash ? { emailHash } : {}),
      ...(ipAnonymized ? { ip: ipAnonymized } : {}),
      ...(Object.keys(safeDetails).length > 0 ? { details: safeDetails } : {}),
    }),
  );

  try {
    await getPool().query(
      `INSERT INTO security_audit_logs (event_type, user_id, email_hash, ip_anonymized, details)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        params.eventType,
        params.userId ?? null,
        emailHash,
        ipAnonymized,
        JSON.stringify(safeDetails),
      ],
    );
  } catch {
    // Audit logging must never disrupt authentication availability
  }
}
