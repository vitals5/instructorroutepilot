import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  LicenseClass,
  MessagingChannel,
  MessagingOptInStatus,
  NotificationLogStatus,
  SupportedLanguage,
} from '../types.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-m5-multichannel!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-m5-multichannel!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';
process.env.SMTP_HOST = 'smtp.example.test';
process.env.SMTP_PORT = '587';
process.env.SMTP_FROM_EMAIL = 'noreply@fahrschulen-routepilot.de';

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const BRANCH_ID = 'bbbb2222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTRUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const VEH_AUTO_ID = '44444444-4444-4444-8444-444444444441';
const VEH_MANUAL_ID = '44444444-4444-4444-8444-444444444442';
const CANCELLED_RIDE_ID = '99999999-9999-4999-8999-999999999991';
const ACTIVE_RIDE_ID = '99999999-9999-4999-8999-999999999992';

const CAND_IDS = [
  '33333333-3333-4333-8333-333333333301',
  '33333333-3333-4333-8333-333333333302',
  '33333333-3333-4333-8333-333333333303',
  '33333333-3333-4333-8333-333333333304',
  '33333333-3333-4333-8333-333333333305',
];

interface MemSchoolIntegration {
  id: string;
  school_id: string;
  channel: 'whatsapp' | 'sms';
  provider: string;
  is_enabled: boolean;
  credentials_encrypted: string | null;
  config_json: Record<string, unknown>;
  monthly_message_limit: number;
  monthly_cost_limit_eur: number;
  estimated_cost_per_message_eur: number;
  created_at: Date;
  updated_at: Date;
}

interface MemNotificationLog {
  id: string;
  school_id: string;
  user_id: string | null;
  lesson_id: string | null;
  job_id: string | null;
  event_type: string;
  channel: string;
  provider: string;
  status: NotificationLogStatus;
  provider_message_id: string | null;
  recipient_hash: string | null;
  language: SupportedLanguage;
  estimated_cost_eur: number;
  error_message: string | null;
  metadata: Record<string, unknown>;
  sent_at: Date | null;
  delivered_at: Date | null;
  read_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface MemUser {
  id: string;
  school_id: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code: string | null;
  phone: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  license_class: LicenseClass;
  lesson_duration_min: number;
  desired_lessons_per_week: number;
  completed_lessons_count: number;
  completed_regular_units: number;
  completed_overland_units: number;
  completed_highway_units: number;
  completed_night_units: number;
  completed_special_units: number;
  b197_switch_at_lesson: number | null;
  vehicle_override_id: string | null;
  secondary_vehicle_override_id: string | null;
  transmission_override: 'manual' | 'automatic' | 'none' | null;
  default_branch_id: string | null;
  student_status: 'active' | 'paused' | 'completed';
  training_status: 'active' | 'paused' | 'passed' | 'archived';
  account_status: 'active';
  preferred_language: SupportedLanguage;
  reminder_emails_enabled: boolean;
  reminder_24h_enabled: boolean;
  reminder_2h_enabled: boolean;
  reminder_push_enabled: boolean;
  reminders_master_enabled: boolean;
  open_for_short_notice: boolean;
  allow_spontaneous_slot_offers: boolean;
  whatsapp_opt_in_status: MessagingOptInStatus;
  whatsapp_opt_in_at: Date | null;
  whatsapp_opt_out_at: Date | null;
  whatsapp_opt_in_token_hash: string | null;
  sms_opt_in_status: MessagingOptInStatus;
  sms_opt_in_at: Date | null;
  sms_opt_out_at: Date | null;
  sms_opt_in_token_hash: string | null;
  notification_channel_cascade: MessagingChannel[];
  notification_cascade_fallback_minutes: number;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  created_at: Date;
  updated_at: Date;
}

interface MemRide {
  id: string;
  school_id: string;
  instructor_id: string;
  created_by_user_id: string;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string;
  secondary_vehicle_id: string | null;
  transmission: 'manual' | 'automatic';
  category: string;
  lesson_topic: string | null;
  internal_notes: string | null;
  lesson_date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  pickup_type: string;
  pickup_label: string;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_type: string;
  dropoff_label: string;
  dropoff_address: string;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  estimated_deadhead_min: number;
  estimated_deadhead_km: number;
  status: string;
  ai_note: string | null;
  source: 'manual' | 'ai';
  filled_cancelled_ride_id: string | null;
  is_published: boolean;
  created_at: Date;
  updated_at: Date;
}

interface MemJob {
  id: string;
  job_type: string;
  idempotency_key: string;
  instructor_id: string | null;
  student_id: string | null;
  lesson_id: string | null;
  recipient_email: string;
  payload: Record<string, unknown>;
  scheduled_for: Date;
  next_attempt_at: Date;
  status: string;
  attempts: number;
  max_attempts: number;
  sent_at: Date | null;
  last_error: string | null;
}

const VEHICLES = [
  {
    id: VEH_AUTO_ID,
    school_id: SCHOOL_ID,
    instructor_id: INSTRUCTOR_ID,
    default_instructor_id: INSTRUCTOR_ID,
    code: 'M-AUTO-1',
    label: 'VW ID.3 Automatik',
    vehicle_type: 'car_automatic',
    transmission: 'automatic',
    compatible_classes: ['B', 'B78', 'B197'],
    home_location: 'Hauptfiliale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: true,
    is_active: true,
    color: '#0f766e',
  },
  {
    id: VEH_MANUAL_ID,
    school_id: SCHOOL_ID,
    instructor_id: INSTRUCTOR_ID,
    default_instructor_id: INSTRUCTOR_ID,
    code: 'M-SCHALT-1',
    label: 'VW Golf Schalter',
    vehicle_type: 'car_manual',
    transmission: 'manual',
    compatible_classes: ['B', 'B197'],
    home_location: 'Hauptfiliale',
    home_branch_id: BRANCH_ID,
    used_privately: false,
    is_default_for_transmission: true,
    is_active: true,
    color: '#0284c7',
  },
];

const BRANCHES = [
  {
    id: BRANCH_ID,
    school_id: SCHOOL_ID,
    instructor_id: INSTRUCTOR_ID,
    name: 'Hauptfiliale München',
    street: 'Leopoldstr. 10',
    postal_code: '80802',
    city: 'München',
    lat: 48.155,
    lng: 11.585,
    color: '#0f766e',
    is_default_start: true,
    is_default_end: true,
    is_active: true,
  },
];

const memDb = {
  users: [] as MemUser[],
  integrations: [] as MemSchoolIntegration[],
  logs: [] as MemNotificationLog[],
  rides: [] as MemRide[],
  jobs: [] as MemJob[],
  audits: [] as Array<{ event_type: string; user_id: string | null; details: unknown }>,
};

function normSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function projectRide(r: MemRide) {
  const veh = VEHICLES.find((v) => v.id === r.vehicle_id);
  const inst = memDb.users.find((u) => u.id === r.instructor_id);
  const stu = memDb.users.find((u) => u.id === r.student_id);
  return {
    ...r,
    instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
    student_name: stu?.full_name ?? 'Fahrschüler',
    vehicle_code: veh?.code ?? 'M-AUTO-1',
    vehicle_label: veh?.label ?? 'VW ID.3 Automatik',
    vehicle_type: veh?.vehicle_type ?? 'car_automatic',
    secondary_vehicle_code: null,
    secondary_vehicle_label: null,
    secondary_vehicle_type: null,
    branch_name: 'Hauptfiliale München',
  };
}

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: any[]; rowCount: number } {
  const sql = normSql(rawSql);

  if (
    sql === 'SELECT 1' ||
    sql === 'BEGIN' ||
    sql === 'COMMIT' ||
    sql === 'ROLLBACK' ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [{ ok: 1 }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.audits.push({
      event_type: String(params[0] ?? ''),
      user_id: params[1] ? String(params[1]) : null,
      details: params[3] ?? null,
    });
    return { rows: [], rowCount: 1 };
  }

  // Auth middleware user lookup
  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule RoutePilot', session_version: 1 }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  // driving_schools lookups
  if (sql.startsWith('SELECT enforce_fahrlg_limit,')) {
    return {
      rows: [
        {
          enforce_fahrlg_limit: true,
          max_daily_practical_minutes: 495,
          fahrlg_enforcement_mode: 'strict_block',
          count_practical_exams_in_495_limit: true,
          mandatory_break_after_minutes: 270,
          mandatory_break_duration_minutes: 30,
          mandatory_break_long_after_minutes: 360,
          mandatory_break_long_duration_minutes: 45,
        },
      ],
      rowCount: 1,
    };
  }

  // school_integrations
  if (
    sql.includes('FROM school_integrations') &&
    sql.includes('WHERE school_id = $1 AND channel = $2')
  ) {
    const found = memDb.integrations.find(
      (i) => i.school_id === String(params[0]) && i.channel === String(params[1]),
    );
    return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
  }

  if (sql.startsWith('INSERT INTO school_integrations')) {
    const schoolId = String(params[0]);
    const channel = String(params[1]) as 'whatsapp' | 'sms';
    const provider = String(params[2]);
    const isEnabled = Boolean(params[3]);
    const enc = params[4] ? String(params[4]) : null;
    const cfg = JSON.parse(String(params[5] ?? '{}')) as Record<string, unknown>;
    const msgLimit = Number(params[6] ?? 500);
    const costLimit = Number(params[7] ?? 50);
    const costPerMsg = Number(params[8] ?? 0.055);
    const now = new Date();
    const existing = memDb.integrations.find(
      (i) => i.school_id === schoolId && i.channel === channel,
    );
    if (existing) {
      existing.provider = provider;
      existing.is_enabled = isEnabled;
      existing.credentials_encrypted = enc;
      existing.config_json = cfg;
      existing.monthly_message_limit = msgLimit;
      existing.monthly_cost_limit_eur = costLimit;
      existing.estimated_cost_per_message_eur = costPerMsg;
      existing.updated_at = now;
    } else {
      memDb.integrations.push({
        id: randomUUID(),
        school_id: schoolId,
        channel,
        provider,
        is_enabled: isEnabled,
        credentials_encrypted: enc,
        config_json: cfg,
        monthly_message_limit: msgLimit,
        monthly_cost_limit_eur: costLimit,
        estimated_cost_per_message_eur: costPerMsg,
        created_at: now,
        updated_at: now,
      });
    }
    return { rows: [], rowCount: 1 };
  }

  // notification_logs queries
  if (sql.includes('FROM notification_logs') && sql.includes('AS sent_count') && sql.includes('AS total_cost_eur') && !sql.includes('delivered_count')) {
    const schoolId = String(params[0]);
    const channel = String(params[1]);
    const matched = memDb.logs.filter(
      (l) =>
        l.school_id === schoolId &&
        l.channel === channel &&
        (l.status === 'sent' || l.status === 'delivered' || l.status === 'read'),
    );
    const totalCost = matched.reduce((acc, l) => acc + l.estimated_cost_eur, 0);
    return {
      rows: [{ sent_count: matched.length, total_cost_eur: totalCost }],
      rowCount: 1,
    };
  }

  if (sql.startsWith('INSERT INTO notification_logs')) {
    const now = new Date();
    const rec: MemNotificationLog = {
      id: randomUUID(),
      school_id: String(params[0]),
      user_id: params[1] ? String(params[1]) : null,
      lesson_id: params[2] ? String(params[2]) : null,
      job_id: params[3] ? String(params[3]) : null,
      event_type: String(params[4]),
      channel: String(params[5]),
      provider: String(params[6]),
      status: String(params[7]) as NotificationLogStatus,
      provider_message_id: params[8] ? String(params[8]) : null,
      recipient_hash: params[9] ? String(params[9]) : null,
      language: String(params[10] ?? 'de') as SupportedLanguage,
      estimated_cost_eur: Number(params[11] ?? 0),
      error_message: params[12] ? String(params[12]) : null,
      metadata: JSON.parse(String(params[13] ?? '{}')),
      sent_at: params[14] ? new Date(String(params[14])) : null,
      delivered_at: params[15] ? new Date(String(params[15])) : null,
      read_at: params[16] ? new Date(String(params[16])) : null,
      created_at: now,
      updated_at: now,
    };
    memDb.logs.push(rec);
    return { rows: [{ id: rec.id }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT l.*, u.full_name AS user_name FROM notification_logs l')) {
    const schoolId = String(params[0]);
    let rows = memDb.logs.filter((l) => l.school_id === schoolId);
    // Optional channel/status filters handled neatly by exact param inspection when present
    if (params.length >= 3) {
      for (let idx = 1; idx < params.length - 1; idx += 1) {
        const pVal = String(params[idx]);
        if (['whatsapp', 'sms', 'web_push', 'email'].includes(pVal)) {
          rows = rows.filter((l) => l.channel === pVal);
        } else {
          rows = rows.filter((l) => l.status === pVal);
        }
      }
    }
    const sorted = [...rows].reverse().slice(0, Number(params[params.length - 1] ?? 60));
    return {
      rows: sorted.map((l) => ({
        ...l,
        user_name: memDb.users.find((u) => u.id === l.user_id)?.full_name ?? null,
      })),
      rowCount: sorted.length,
    };
  }

  if (sql.includes('COUNT(*) FILTER (WHERE status = \'sent\')::int AS sent_count')) {
    const schoolId = String(params[0]);
    const rows = memDb.logs.filter((l) => l.school_id === schoolId);
    const active = rows.filter((l) => ['sent', 'delivered', 'read'].includes(l.status));
    return {
      rows: [
        {
          sent_count: rows.filter((l) => l.status === 'sent').length,
          delivered_count: rows.filter((l) => l.status === 'delivered').length,
          read_count: rows.filter((l) => l.status === 'read').length,
          failed_count: rows.filter((l) => l.status === 'failed').length,
          wa_count: active.filter((l) => l.channel === 'whatsapp').length,
          sms_count: active.filter((l) => l.channel === 'sms').length,
          push_count: active.filter((l) => l.channel === 'web_push').length,
          email_count: active.filter((l) => l.channel === 'email').length,
          total_cost_eur: active.reduce((acc, l) => acc + l.estimated_cost_eur, 0),
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE notification_logs SET status = $1')) {
    const status = String(params[0]) as NotificationLogStatus;
    const err = params[1] ? String(params[1]) : null;
    const pmId = String(params[2]);
    let count = 0;
    for (const l of memDb.logs) {
      if (l.provider_message_id === pmId) {
        l.status = status;
        if ((status === 'delivered' || status === 'read') && !l.delivered_at) {
          l.delivered_at = new Date();
        }
        if (status === 'read' && !l.read_at) {
          l.read_at = new Date();
        }
        if (err) l.error_message = err;
        l.updated_at = new Date();
        count += 1;
      }
    }
    return { rows: [], rowCount: count };
  }

  if (sql.startsWith('SELECT 1 FROM notification_logs') && sql.includes("status = 'read'")) {
    const found = memDb.logs.some(
      (l) =>
        l.school_id === String(params[0]) &&
        l.user_id === String(params[1]) &&
        l.lesson_id === String(params[2]) &&
        l.status === 'read',
    );
    return { rows: found ? [{ '?column?': 1 }] : [], rowCount: found ? 1 : 0 };
  }

  // notification_jobs
  if (sql.startsWith('INSERT INTO notification_jobs')) {
    const idemp = String(params[1] ?? params[0]);
    const isFallback = sql.includes("'cascade_fallback'");
    if (isFallback) {
      if (memDb.jobs.some((j) => j.idempotency_key === String(params[0]))) {
        return { rows: [], rowCount: 0 };
      }
      memDb.jobs.push({
        id: randomUUID(),
        job_type: 'cascade_fallback',
        idempotency_key: String(params[0]),
        instructor_id: null,
        student_id: String(params[1]),
        lesson_id: params[2] ? String(params[2]) : null,
        recipient_email: String(params[3] ?? ''),
        payload: JSON.parse(String(params[4] ?? '{}')),
        scheduled_for: new Date(String(params[5])),
        next_attempt_at: new Date(String(params[5])),
        status: 'pending',
        attempts: 0,
        max_attempts: 4,
        sent_at: null,
        last_error: null,
      });
      return { rows: [], rowCount: 1 };
    }
    const jobType = String(params[0]);
    if (!memDb.jobs.some((j) => j.idempotency_key === idemp)) {
      memDb.jobs.push({
        id: randomUUID(),
        job_type: jobType,
        idempotency_key: idemp,
        instructor_id: params[2] ? String(params[2]) : null,
        student_id: params[3] ? String(params[3]) : null,
        lesson_id: params[4] ? String(params[4]) : null,
        recipient_email: String(params[5] ?? ''),
        payload: JSON.parse(String(params[6] ?? '{}')),
        scheduled_for: new Date(String(params[7])),
        next_attempt_at: new Date(String(params[7])),
        status: 'pending',
        attempts: 0,
        max_attempts: 4,
        sent_at: null,
        last_error: null,
      });
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, preferred_language FROM users WHERE id = ANY')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.users
      .filter((u) => ids.includes(u.id))
      .map((u) => ({ id: u.id, preferred_language: u.preferred_language }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM notification_jobs') && sql.includes("WHERE status = 'pending'")) {
    const cutoff = params[0] instanceof Date ? params[0] : new Date(String(params[0]));
    const rows = memDb.jobs
      .filter((j) => j.status === 'pending' && j.next_attempt_at.getTime() <= cutoff.getTime())
      .map((j) => ({ ...j }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE notification_jobs SET status =')) {
    if (sql.includes("status = 'processing'")) {
      const ids = (params[0] as string[]) ?? [];
      let count = 0;
      for (const j of memDb.jobs) {
        if (ids.includes(j.id)) {
          j.status = 'processing';
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      if (sql.includes("status = 'cancelled'")) {
        j.status = 'cancelled';
        if (params.length > 1) j.last_error = String(params[1] ?? '');
      } else if (sql.includes("status = 'sent'")) {
        j.status = 'sent';
        j.sent_at = new Date();
        j.attempts += 1;
      }
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  // Student & user queries for messaging
  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ school_id: u.school_id }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.includes('FROM users u LEFT JOIN driving_schools ds ON ds.id = u.school_id') &&
    sql.includes('WHERE u.id = $1 AND u.school_id = $2')
  ) {
    const u = memDb.users.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule RoutePilot' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('SELECT phone, school_id, whatsapp_opt_in_status')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, full_name, phone, email, preferred_language, whatsapp_opt_in_status')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, school_id, email, whatsapp_opt_in_token_hash, sms_opt_in_token_hash FROM users')) {
    const hash = String(params[0]);
    const u = memDb.users.find(
      (x) => x.whatsapp_opt_in_token_hash === hash || x.sms_opt_in_token_hash === hash,
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, phone FROM users WHERE school_id = $1')) {
    const rows = memDb.users
      .filter((u) => u.school_id === String(params[0]) && u.role === 'student' && u.phone)
      .map((u) => ({ id: u.id, phone: u.phone }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE users SET notification_channel_cascade = $1::text[]')) {
    const u = memDb.users.find((x) => x.id === String(params[2]));
    if (u) {
      u.notification_channel_cascade = params[0] as MessagingChannel[];
      u.notification_cascade_fallback_minutes = Number(params[1]);
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET whatsapp_opt_in_status =')) {
    const u = memDb.users.find((x) => x.id === String(params[params.length - 1]));
    if (u) {
      if (sql.includes("'pending_confirmation'")) {
        u.whatsapp_opt_in_status = 'pending_confirmation';
        u.whatsapp_opt_in_token_hash = String(params[0]);
      } else if (sql.includes("'confirmed'")) {
        u.whatsapp_opt_in_status = 'confirmed';
        u.whatsapp_opt_in_at = new Date();
        u.whatsapp_opt_in_token_hash = null;
      } else if (sql.includes("'opted_out'")) {
        u.whatsapp_opt_in_status = 'opted_out';
        u.whatsapp_opt_out_at = new Date();
        u.whatsapp_opt_in_token_hash = null;
      }
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET sms_opt_in_status =')) {
    const u = memDb.users.find((x) => x.id === String(params[params.length - 1]));
    if (u) {
      if (sql.includes("'pending_confirmation'")) {
        u.sms_opt_in_status = 'pending_confirmation';
        u.sms_opt_in_token_hash = String(params[0]);
      } else if (sql.includes("'confirmed'")) {
        u.sms_opt_in_status = 'confirmed';
        u.sms_opt_in_at = new Date();
        u.sms_opt_in_token_hash = null;
      } else if (sql.includes("'opted_out'")) {
        u.sms_opt_in_status = 'opted_out';
        u.sms_opt_out_at = new Date();
        u.sms_opt_in_token_hash = null;
      }
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes("WHERE (u.school_id = $1 OR u.instructor_id = $1) AND u.role = 'student'")) {
    const scope = String(params[0]);
    const rows = memDb.users
      .filter((u) => u.role === 'student' && (u.school_id === scope || u.instructor_id === scope))
      .map((u) => ({
        ...u,
        primary_instructor_name: 'Max Fahrlehrer',
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('WHERE id = $1 AND role = \'student\'')) {
    const u = memDb.users.find((x) => x.id === String(params[0]) && x.role === 'student');
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  // Vehicles, branches, work_rules
  if (sql.includes('FROM vehicles v')) {
    return { rows: VEHICLES.map((v) => ({ ...v })), rowCount: VEHICLES.length };
  }
  if (sql.startsWith('SELECT * FROM branches')) {
    return { rows: BRANCHES.map((b) => ({ ...b })), rowCount: BRANCHES.length };
  }
  if (sql.startsWith('SELECT * FROM work_rules WHERE instructor_id = $1')) {
    return {
      rows: [
        {
          instructor_id: String(params[0]),
          active_days: [1, 2, 3, 4, 5, 6],
          day_schedules: null,
          start_time: '07:00',
          end_time: '20:00',
          buffer_minutes: 10,
          vehicle_switch_buffer_minutes: 20,
          default_lesson_duration_min: 45,
          federal_state: 'DE-BY',
          b197_manual_from_lesson: 5,
          b197_manual_lesson_count: 10,
          routing_settings: { enableExternalRouting: false, osrmBaseUrl: '', geocodingMode: 'address' },
        },
      ],
      rowCount: 1,
    };
  }

  // planned_rides queries
  if (sql.startsWith('SELECT r.id, r.school_id, r.instructor_id, r.student_id')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[0]) && x.school_id === String(params[1]),
    );
    if (!r) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === r.student_id);
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
    return {
      rows: [
        {
          ...r,
          student_name: stu?.full_name ?? 'Fahrschüler',
          student_lang: stu?.preferred_language ?? 'de',
          instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('filled_cancelled_ride_id = $1')) {
    const rows = memDb.rides.filter(
      (r) =>
        r.filled_cancelled_ride_id === String(params[0]) &&
        !['cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show'].includes(r.status),
    );
    return { rows: rows.map((r) => ({ id: r.id })), rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides r') && sql.includes('r.lesson_date = ANY($2::date[])')) {
    const scope = String(params[0]);
    const dates = params[1] as string[];
    const rows = memDb.rides
      .filter(
        (r) =>
          (r.school_id === scope || r.instructor_id === scope) &&
          dates.includes(r.lesson_date) &&
          !['cancelled', 'cancelled_by_student', 'cancelled_by_school', 'cancelled_billable', 'cancelled_free', 'no_show'].includes(r.status),
      )
      .map(projectRide);
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides r') && sql.includes('LEFT JOIN users inst') && sql.includes('ORDER BY r.lesson_date')) {
    const scope = String(params[0]);
    const rows = memDb.rides
      .filter((r) => r.school_id === scope || r.instructor_id === scope)
      .map(projectRide);
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO planned_rides')) {
    const id = randomUUID();
    const now = new Date();
    const ride: MemRide = {
      id,
      school_id: String(params[0]),
      instructor_id: String(params[1]),
      created_by_user_id: String(params[2]),
      student_id: String(params[3]),
      branch_id: params[4] ? String(params[4]) : null,
      vehicle_id: String(params[5]),
      secondary_vehicle_id: params[6] ? String(params[6]) : null,
      transmission: String(params[7]) as 'manual' | 'automatic',
      category: String(params[8]),
      lesson_date: String(params[9]),
      start_time: String(params[10]),
      end_time: String(params[11]),
      duration_min: Number(params[12]),
      pickup_type: String(params[13]),
      pickup_label: String(params[14]),
      pickup_address: String(params[15]),
      pickup_lat: (params[16] as number | null) ?? null,
      pickup_lng: (params[17] as number | null) ?? null,
      dropoff_type: String(params[18]),
      dropoff_label: String(params[19]),
      dropoff_address: String(params[20]),
      dropoff_lat: (params[21] as number | null) ?? null,
      dropoff_lng: (params[22] as number | null) ?? null,
      estimated_deadhead_min: Number(params[23] ?? 0),
      estimated_deadhead_km: Number(params[24] ?? 0),
      status: String(params[25] ?? 'confirmed'),
      ai_note: params[26] ? String(params[26]) : null,
      source: (params[27] as 'manual' | 'ai') ?? 'manual',
      lesson_topic: params[28] ? String(params[28]) : null,
      internal_notes: params[29] ? String(params[29]) : null,
      filled_cancelled_ride_id: params[30] ? String(params[30]) : null,
      is_published: true,
      created_at: now,
      updated_at: now,
    };
    memDb.rides.push(ride);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.includes('FROM planned_rides') && sql.includes('WHERE id = $1')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
  }

  if (sql.includes('FROM users') && sql.includes('WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => {
  const query = async (sql: string, params?: unknown[]) => runMockQuery(sql, params);
  return {
    getPool: () => ({ query }),
    withTransaction: async <T>(fn: (client: { query: typeof query }) => Promise<T>): Promise<T> =>
      fn({ query }),
    checkDatabaseHealth: async () => true,
  };
});

import { createApp } from '../app.js';
import { signJwt } from '../services/crypto.js';
import {
  dispatchMultiChannelNotification,
  normalizePhoneToE164,
  setExternalMessagingSenderForTest,
  type ExternalSendRequest,
} from '../services/notificationDispatcher.js';
import { processDueNotificationJobs } from '../services/notifications.js';

function makeUser(overrides: Partial<MemUser> & { id: string; role: MemUser['role'] }): MemUser {
  const now = new Date();
  return {
    school_id: SCHOOL_ID,
    email: `${overrides.id}@fahrschule.test`,
    full_name: 'Test Nutzer',
    short_code: null,
    phone: '+491701112233',
    instructor_id: INSTRUCTOR_ID,
    primary_instructor_id: INSTRUCTOR_ID,
    license_class: 'B',
    lesson_duration_min: 45,
    desired_lessons_per_week: 2,
    completed_lessons_count: 2,
    completed_regular_units: 2,
    completed_overland_units: 0,
    completed_highway_units: 0,
    completed_night_units: 0,
    completed_special_units: 0,
    b197_switch_at_lesson: null,
    vehicle_override_id: null,
    secondary_vehicle_override_id: null,
    transmission_override: null,
    default_branch_id: BRANCH_ID,
    student_status: 'active',
    training_status: 'active',
    account_status: 'active',
    preferred_language: 'de',
    reminder_emails_enabled: true,
    reminder_24h_enabled: true,
    reminder_2h_enabled: false,
    reminder_push_enabled: true,
    reminders_master_enabled: true,
    open_for_short_notice: true,
    allow_spontaneous_slot_offers: true,
    whatsapp_opt_in_status: 'confirmed',
    whatsapp_opt_in_at: now,
    whatsapp_opt_out_at: null,
    whatsapp_opt_in_token_hash: null,
    sms_opt_in_status: 'none',
    sms_opt_in_at: null,
    sms_opt_out_at: null,
    sms_opt_in_token_hash: null,
    notification_channel_cascade: ['web_push', 'whatsapp', 'sms', 'email'],
    notification_cascade_fallback_minutes: 30,
    is_active: true,
    email_verified: true,
    admin_approved: true,
    home_street: 'Leopoldstr. 50',
    home_postal_code: '80802',
    home_city: 'München',
    home_lat: 48.16,
    home_lng: 11.586,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('LH-M05 Backend: WhatsApp Cloud API, EU SMS Gateways, Opt-In, Cascade & Atomic Standby Offers', () => {
  let sentExternal: ExternalSendRequest[] = [];
  let seqCounter = 0;

  beforeEach(() => {
    memDb.users = [];
    memDb.integrations = [];
    memDb.logs = [];
    memDb.rides = [];
    memDb.jobs = [];
    memDb.audits = [];
    sentExternal = [];
    seqCounter = 0;

    setExternalMessagingSenderForTest(async (req) => {
      sentExternal.push(req);
      seqCounter += 1;
      return {
        ok: true,
        providerMessageId: `wamid.test.${seqCounter}`,
        status: 'sent',
      };
    });

    memDb.users.push(
      makeUser({
        id: ADMIN_ID,
        role: 'school_admin',
        email: 'admin@fahrschule.test',
        full_name: 'Anna Admin',
        instructor_id: null,
        primary_instructor_id: null,
      }),
      makeUser({
        id: INSTRUCTOR_ID,
        role: 'instructor',
        email: 'max@fahrschule.test',
        full_name: 'Max Fahrlehrer',
        instructor_id: null,
        primary_instructor_id: null,
      }),
    );

    CAND_IDS.forEach((cid, idx) => {
      memDb.users.push(
        makeUser({
          id: cid,
          role: 'student',
          email: `stu${idx + 1}@fahrschule.test`,
          full_name: `Kandidat ${idx + 1}`,
          phone: `+49170999000${idx + 1}`,
          preferred_language: idx === 1 ? 'en' : 'de',
          whatsapp_opt_in_status: 'confirmed',
        }),
      );
    });

    memDb.rides.push(
      {
        id: CANCELLED_RIDE_ID,
        school_id: SCHOOL_ID,
        instructor_id: INSTRUCTOR_ID,
        created_by_user_id: ADMIN_ID,
        student_id: CAND_IDS[0],
        branch_id: BRANCH_ID,
        vehicle_id: VEH_MANUAL_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_topic: 'Grundfahraufgaben',
        internal_notes: null,
        lesson_date: '2026-12-18',
        start_time: '14:00',
        end_time: '15:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Leopoldstr. 50, 80802 München',
        pickup_lat: 48.16,
        pickup_lng: 11.586,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Leopoldstr. 50, 80802 München',
        dropoff_lat: 48.16,
        dropoff_lng: 11.586,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'cancelled_by_student',
        ai_note: null,
        source: 'manual',
        filled_cancelled_ride_id: null,
        is_published: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: ACTIVE_RIDE_ID,
        school_id: SCHOOL_ID,
        instructor_id: INSTRUCTOR_ID,
        created_by_user_id: INSTRUCTOR_ID,
        student_id: CAND_IDS[0],
        branch_id: BRANCH_ID,
        vehicle_id: VEH_MANUAL_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'highway',
        lesson_topic: 'Autobahn – Einfädeln',
        internal_notes: null,
        lesson_date: '2026-12-18',
        start_time: '16:00',
        end_time: '17:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Leopoldstr. 50, 80802 München',
        pickup_lat: 48.16,
        pickup_lng: 11.586,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Leopoldstr. 50, 80802 München',
        dropoff_lat: 48.16,
        dropoff_lng: 11.586,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'confirmed',
        ai_note: null,
        source: 'manual',
        filled_cancelled_ride_id: null,
        is_published: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
    );
  });

  function makeToken(userId: string) {
    const u = memDb.users.find((x) => x.id === userId)!;
    return signJwt({
      sub: u.id,
      email: u.email,
      role: u.role,
      fullName: u.full_name,
      instructorId: u.instructor_id,
      schoolId: u.school_id,
    });
  }

  it('encrypts school WhatsApp credentials with AES-256-GCM and exposes only masked secrets', async () => {
    const app = await createApp();
    const adminJwt = makeToken(ADMIN_ID);

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/school/integrations/messaging/whatsapp',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        provider: 'meta_whatsapp_cloud',
        isEnabled: true,
        credentials: {
          accessToken: 'EAAB_SUPER_SECRET_TOKEN_987654',
          appSecret: 'meta-app-secret-xyz',
          webhookVerifyToken: 'verify-hook-token-123',
        },
        config: {
          phoneNumberId: '1092837465',
          wabaId: '9988776655',
        },
        monthlyMessageLimit: 250,
        monthlyCostLimitEur: 25,
        estimatedCostPerMessageEur: 0.055,
      },
    });
    expect(putRes.statusCode).toBe(200);
    const putBody = putRes.json();
    expect(putBody.ok).toBe(true);
    expect(putBody.integration.configured).toBe(true);
    expect(putBody.integration.isEnabled).toBe(true);

    // Ensure stored DB payload is AES-GCM encrypted ciphertext, not plaintext
    expect(memDb.integrations).toHaveLength(1);
    expect(memDb.integrations[0].credentials_encrypted).toBeTruthy();
    expect(memDb.integrations[0].credentials_encrypted).not.toContain('EAAB_SUPER_SECRET_TOKEN');

    // GET never leaks decrypted credentials
    const getRes = await app.inject({
      method: 'GET',
      url: '/api/school/integrations/messaging',
      headers: { authorization: `Bearer ${adminJwt}` },
    });
    expect(getRes.statusCode).toBe(200);
    const serialized = getRes.body;
    expect(serialized).not.toContain('EAAB_SUPER_SECRET_TOKEN_987654');
    expect(serialized).not.toContain('meta-app-secret-xyz');
    const waRow = getRes.json().integrations.find((i: any) => i.channel === 'whatsapp');
    expect(waRow.credentialsMasked.accessToken).toContain('••••');
    expect(waRow.credentialsMasked.accessToken).toContain('7654');

    await app.close();
  });

  it('handles GDPR Double-Opt-In confirmation and STOP auto-opt-out via WhatsApp & SMS webhooks', async () => {
    const app = await createApp();
    const adminJwt = makeToken(ADMIN_ID);

    // Configure both WhatsApp and SMS
    await app.inject({
      method: 'PUT',
      url: '/api/school/integrations/messaging/whatsapp',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        provider: 'meta_whatsapp_cloud',
        isEnabled: true,
        credentials: { accessToken: 'wa-token-secret', webhookVerifyToken: 'hook-verify-secret' },
        config: { phoneNumberId: '555123456' },
      },
    });
    await app.inject({
      method: 'PUT',
      url: '/api/school/integrations/messaging/sms',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        provider: 'seven_io',
        isEnabled: true,
        credentials: { apiKey: 'seven-secret-key' },
        config: { senderId: 'RoutePilot' },
      },
    });

    // Reset Candidate 1 WhatsApp opt-in to 'none'
    const stu1 = memDb.users.find((u) => u.id === CAND_IDS[0])!;
    stu1.whatsapp_opt_in_status = 'none';
    stu1.whatsapp_opt_in_at = null;
    const stuJwt = makeToken(CAND_IDS[0]);

    // Step 1: Request Double-Opt-In
    const reqRes = await app.inject({
      method: 'POST',
      url: '/api/student/messaging-opt-in/whatsapp/request',
      headers: { authorization: `Bearer ${stuJwt}` },
    });
    expect(reqRes.statusCode).toBe(200);
    expect(reqRes.json().status).toBe('pending_confirmation');
    expect(sentExternal).toHaveLength(1);
    const optInMsg = sentExternal[0].text;
    const tokMatch = optInMsg.match(/token=([A-Za-z0-9_-]+)/);
    expect(tokMatch?.[1]).toBeTruthy();

    // Step 2: Public confirmation link
    const confirmRes = await app.inject({
      method: 'POST',
      url: '/api/public/messaging/confirm-opt-in',
      payload: { token: tokMatch![1] },
    });
    expect(confirmRes.statusCode).toBe(200);
    expect(confirmRes.json().ok).toBe(true);
    expect(stu1.whatsapp_opt_in_status).toBe('confirmed');

    // Step 3: Webhook challenge verification & inbound STOP opt-out
    const challengeRes = await app.inject({
      method: 'GET',
      url: `/api/webhooks/messaging/${SCHOOL_ID}/whatsapp?hub.mode=subscribe&hub.verify_token=hook-verify-secret&hub.challenge=123456`,
    });
    expect(challengeRes.statusCode).toBe(200);
    expect(challengeRes.body).toBe('123456');

    const waStopRes = await app.inject({
      method: 'POST',
      url: `/api/webhooks/messaging/${SCHOOL_ID}/whatsapp`,
      payload: {
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [{ from: '491709990001', text: { body: 'STOP' }, type: 'text' }],
                },
              },
            ],
          },
        ],
      },
    });
    expect(waStopRes.statusCode).toBe(200);
    expect(waStopRes.json().inboundActions).toBe(1);
    expect(stu1.whatsapp_opt_in_status).toBe('opted_out');

    // Confirm SMS opt-in then STOP via SMS webhook
    stu1.sms_opt_in_status = 'pending_confirmation';
    await app.inject({
      method: 'POST',
      url: '/api/student/messaging-opt-in/sms/confirm',
      headers: { authorization: `Bearer ${stuJwt}` },
    });
    expect(stu1.sms_opt_in_status).toBe('confirmed');

    const smsStopRes = await app.inject({
      method: 'POST',
      url: `/api/webhooks/messaging/${SCHOOL_ID}/sms`,
      payload: {
        From: '+491709990001',
        Body: 'STOP',
      },
    });
    expect(smsStopRes.statusCode).toBe(200);
    expect(stu1.sms_opt_in_status).toBe('opted_out');

    await app.close();
  });

  it('LH-M05 AC: broadcasts 5 simultaneous standby WhatsApp offers, Candidate 2 claims 200 OK & 1,3,4,5 receive HTTP 409', async () => {
    const app = await createApp();
    const adminJwt = makeToken(ADMIN_ID);

    await app.inject({
      method: 'PUT',
      url: '/api/school/integrations/messaging/whatsapp',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        provider: 'meta_whatsapp_cloud',
        isEnabled: true,
        credentials: { accessToken: 'wa-token-broadcast' },
        config: { phoneNumberId: '100200300' },
      },
    });

    const broadcastRes = await app.inject({
      method: 'POST',
      url: '/api/rides/gap-fillers/broadcast-offers',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        studentIds: CAND_IDS,
        date: '2026-12-18',
        startTime: '14:00',
        endTime: '15:30',
        vehicleId: VEH_MANUAL_ID,
        category: 'regular',
        lessonTopic: 'Grundfahraufgaben',
        filledCancelledRideId: CANCELLED_RIDE_ID,
        sendEmailFallback: true,
      },
    });
    expect(broadcastRes.statusCode).toBe(200);
    const body = broadcastRes.json();
    expect(body.ok).toBe(true);
    expect(body.totalRequested).toBe(5);
    expect(body.dispatchedCount).toBe(5);
    expect(sentExternal).toHaveLength(5);
    expect(body.results[1].deliveredChannels).toContain('whatsapp');
    // Candidate 2 prefers English
    expect(sentExternal[1].templateLanguage).toBe('en');

    // Candidate 2 clicks the one-time offer link first -> HTTP 201 Created
    const tok2 = body.results[1].offerToken;
    const claim2 = await app.inject({
      method: 'POST',
      url: '/api/auth/short-notice-offer/claim',
      payload: { token: tok2 },
    });
    expect(claim2.statusCode).toBe(201);
    expect(claim2.json().ok).toBe(true);

    // Candidates 1, 3, 4, and 5 try afterwards -> ALL receive HTTP 409 "bereits vergeben"
    for (const idx of [0, 2, 3, 4]) {
      const claimOther = await app.inject({
        method: 'POST',
        url: '/api/auth/short-notice-offer/claim',
        payload: { token: body.results[idx].offerToken },
      });
      expect(claimOther.statusCode).toBe(409);
      const errBody = claimOther.json();
      expect(errBody.alreadyTaken).toBe(true);
      expect(errBody.message.toLowerCase()).toContain('bereits vergeben');
    }

    await app.close();
  });

  it('supports priority cascade with scheduled cascade_fallback job and respects monthly EUR/message limits', async () => {
    const app = await createApp();
    const adminJwt = makeToken(ADMIN_ID);

    await app.inject({
      method: 'PUT',
      url: '/api/school/integrations/messaging/whatsapp',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        provider: 'meta_whatsapp_cloud',
        isEnabled: true,
        credentials: { accessToken: 'wa-token-cascade' },
        config: { phoneNumberId: '100200301' },
        monthlyMessageLimit: 1,
        monthlyCostLimitEur: 1,
        estimatedCostPerMessageEur: 0.06,
      },
    });

    const baseNow = new Date('2026-12-17T10:00:00.000Z');
    const cascadeRes = await dispatchMultiChannelNotification(
      {
        schoolId: SCHOOL_ID,
        studentId: CAND_IDS[0],
        lessonId: ACTIVE_RIDE_ID,
        mode: 'cascade',
        scheduleCascadeFallback: true,
        skipEmailChannel: true,
        alreadyDeliveredPush: true,
        message: {
          eventType: 'ride_reminder_24h',
          language: 'de',
          studentName: 'Kandidat 1',
          instructorName: 'Max Fahrlehrer',
          lessonDate: '2026-12-18',
          startTime: '16:00',
          endTime: '17:30',
          durationMin: 90,
          category: 'highway',
          categoryLabel: 'Autobahn',
          lessonTopic: 'Autobahn – Einfädeln',
        },
      },
      { now: baseNow },
    );
    expect(cascadeRes.deliveredChannels).toEqual(['web_push']);
    expect(cascadeRes.fallbackScheduled).toBe(true);
    expect(memDb.jobs).toHaveLength(1);
    expect(memDb.jobs[0].job_type).toBe('cascade_fallback');

    // Execute worker +35 min later -> fallback dispatches WhatsApp
    const workerSummary = await processDueNotificationJobs({
      now: new Date(baseNow.getTime() + 35 * 60_000),
      batchDelayMs: 0,
    });
    expect(workerSummary.sent).toBe(1);
    expect(sentExternal).toHaveLength(1);
    expect(memDb.jobs[0].status).toBe('sent');
    expect(memDb.logs.some((l) => l.channel === 'whatsapp' && l.status === 'sent')).toBe(true);

    // Second WhatsApp dispatch hits monthlyMessageLimit = 1 -> skipped_budget
    const secondRes = await dispatchMultiChannelNotification(
      {
        schoolId: SCHOOL_ID,
        studentId: CAND_IDS[2],
        lessonId: ACTIVE_RIDE_ID,
        mode: 'broadcast',
        alreadyDeliveredPush: true,
        message: {
          eventType: 'ride_reminder_24h',
          language: 'de',
          studentName: 'Kandidat 3',
          instructorName: 'Max Fahrlehrer',
          lessonDate: '2026-12-18',
          startTime: '16:00',
        },
      },
      { now: baseNow },
    );
    expect(secondRes.deliveredChannels).toEqual([]);
    expect(
      memDb.logs.some((l) => l.channel === 'whatsapp' && l.status === 'skipped_budget'),
    ).toBe(true);

    await app.close();
  });

  it('sends localized +10 min delay notices, processes delivered/read Meta webhooks, and supports all EU SMS gateways', async () => {
    const app = await createApp();
    const adminJwt = makeToken(ADMIN_ID);

    expect(normalizePhoneToE164('0170 1234567')).toBe('+491701234567');

    // Make Kandidat 1 Arabic-preferred for delay test
    memDb.users.find((u) => u.id === CAND_IDS[0])!.preferred_language = 'ar';

    await app.inject({
      method: 'PUT',
      url: '/api/school/integrations/messaging/whatsapp',
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: {
        provider: 'meta_whatsapp_cloud',
        isEnabled: true,
        credentials: { accessToken: 'wa-token-delay' },
        config: { phoneNumberId: '100200302' },
      },
    });

    const delayRes = await app.inject({
      method: 'POST',
      url: `/api/rides/${ACTIVE_RIDE_ID}/delay-notice`,
      headers: { authorization: `Bearer ${adminJwt}` },
      payload: { delayMinutes: 10 },
    });
    expect(delayRes.statusCode).toBe(200);
    const dBody = delayRes.json();
    expect(dBody.ok).toBe(true);
    expect(dBody.delayMinutes).toBe(10);
    expect(dBody.newExpectedStartTime).toBe('16:10');
    expect(dBody.deliveredChannels).toContain('whatsapp');
    expect(sentExternal[0].templateLanguage).toBe('ar');

    // Process delivered + read webhooks
    const logRow = memDb.logs.find((l) => l.event_type === 'delay_notice')!;
    expect(logRow.status).toBe('sent');

    await app.inject({
      method: 'POST',
      url: `/api/webhooks/messaging/${SCHOOL_ID}/whatsapp`,
      payload: {
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [{ id: logRow.provider_message_id, status: 'delivered' }],
                },
              },
            ],
          },
        ],
      },
    });
    expect(logRow.status).toBe('delivered');
    expect(logRow.delivered_at).toBeTruthy();

    await app.inject({
      method: 'POST',
      url: `/api/webhooks/messaging/${SCHOOL_ID}/whatsapp`,
      payload: {
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [{ id: logRow.provider_message_id, status: 'read' }],
                },
              },
            ],
          },
        ],
      },
    });
    expect(logRow.status).toBe('read');
    expect(logRow.read_at).toBeTruthy();

    // Test all three EU SMS providers: seven_io, twilio_eu, sipgate
    for (const cfg of [
      { provider: 'seven_io', credentials: { apiKey: 'sev-1' }, config: { senderId: 'RoutePilot' } },
      {
        provider: 'twilio_eu',
        credentials: { accountSid: 'AC123', authToken: 'tw-tok' },
        config: { senderId: 'RoutePilot', region: 'dublin' },
      },
      {
        provider: 'sipgate',
        credentials: { tokenId: 'tok-id', tokenSecret: 'tok-sec' },
        config: { phoneNumberId: 's0' },
      },
    ] as const) {
      const saveSms = await app.inject({
        method: 'PUT',
        url: '/api/school/integrations/messaging/sms',
        headers: { authorization: `Bearer ${adminJwt}` },
        payload: {
          provider: cfg.provider,
          isEnabled: true,
          credentials: cfg.credentials,
          config: cfg.config,
        },
      });
      expect(saveSms.statusCode).toBe(200);

      const testSms = await app.inject({
        method: 'POST',
        url: '/api/school/integrations/messaging/sms/test',
        headers: { authorization: `Bearer ${adminJwt}` },
        payload: { toPhone: '+491701234567' },
      });
      expect(testSms.statusCode).toBe(200);
      expect(testSms.json().ok).toBe(true);
    }

    await app.close();
  });
});
