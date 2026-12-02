import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-secret-key-min-32-chars-for-legal-compliance-suite!!';
process.env.TRUSTED_PROXY_IPS = '127.0.0.1';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface UserRow {
  id: string;
  email: string | null;
  password_hash: string | null;
  role: 'admin' | 'instructor' | 'student';
  full_name: string;
  short_code: string | null;
  phone: string | null;
  instructor_id: string | null;
  home_street: string | null;
  home_postal_code: string | null;
  home_city: string | null;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id: string | null;
  license_class: string;
  completed_lessons_count: number;
  completed_regular_units: number;
  completed_overland_units: number;
  completed_highway_units: number;
  completed_night_units: number;
  completed_special_units: number;
  b197_switch_at_lesson: number | null;
  vehicle_override_id: string | null;
  secondary_vehicle_override_id: string | null;
  transmission_override: string | null;
  desired_lessons_per_week: number;
  lesson_duration_min: number;
  student_status: 'active' | 'paused' | 'completed';
  notes: string | null;
  is_active: boolean;
  email_verified: boolean;
  email_verified_at: Date | null;
  admin_approved: boolean;
  created_at: Date;
  updated_at: Date;
}

interface ConsentRow {
  id: string;
  user_id: string;
  consent_type: 'terms' | 'privacy' | 'dpa_avv' | 'student_notice';
  document_version: string;
  accepted_at: Date;
  ip_hash: string | null;
}

interface LegalDocRow {
  doc_type: 'imprint' | 'privacy' | 'terms' | 'dpa_avv';
  version: string;
  content_markdown: string;
  updated_at: Date;
  updated_by: string | null;
}

interface StudentInviteRow {
  id: string;
  student_id: string;
  token_hash: string;
  expires_at: Date;
  used_at: Date | null;
}

interface AvailabilityRow {
  id: string;
  student_id: string;
  day_of_week: number | null;
  specific_date: string | null;
  start_time: string;
  end_time: string;
  pickup_override_address: string | null;
  pickup_override_lat: number | null;
  pickup_override_lng: number | null;
  is_exclusion: boolean;
  note: string | null;
}

interface RideRow {
  id: string;
  instructor_id: string;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: string;
  category: string;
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
  source: string;
}

interface WorkRulesRow {
  instructor_id: string;
  active_days: number[];
  day_schedules: Record<string, { enabled: boolean; start: string; end: string }> | null;
  start_time: string;
  end_time: string;
  buffer_minutes: number;
  vehicle_switch_buffer_minutes: number;
  default_lesson_duration_min: number;
  federal_state: string;
  b197_manual_from_lesson: number;
  b197_manual_lesson_count: number | null;
  routing_settings: {
    enableExternalRouting: boolean;
    osrmBaseUrl: string;
    geocodingMode: 'address' | 'postal_only';
  } | null;
  inactive_student_retention_months: number | null;
  auto_delete_inactive_students: boolean;
}

const memDb = {
  users: [] as UserRow[],
  consents: [] as ConsentRow[],
  legalDocs: new Map<LegalDocRow['doc_type'], LegalDocRow>(),
  systemSettings: new Map<string, { value_text: string | null; updated_at: Date }>(),
  invites: [] as StudentInviteRow[],
  availabilities: [] as AvailabilityRow[],
  rides: [] as RideRow[],
  workRules: new Map<string, WorkRulesRow>(),
  auditLogs: [] as Array<{ event_type: string; user_id: string | null; details: unknown }>,
};

function normalizeSql(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

async function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): Promise<{ rows: Record<string, unknown>[]; rowCount: number }> {
  const sql = normalizeSql(rawSql);

  if (sql === 'SELECT 1' || sql === 'SELECT NOW()') {
    return { rows: [{ ok: 1 }], rowCount: 1 };
  }

  // System settings (operator config)
  if (sql.startsWith('SELECT value_text, updated_at FROM system_settings WHERE key = $1')) {
    const entry = memDb.systemSettings.get(String(params[0]));
    return entry ? { rows: [entry], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO system_settings')) {
    memDb.systemSettings.set(String(params[0]), {
      value_text: String(params[1]),
      updated_at: new Date(),
    });
    return { rows: [], rowCount: 1 };
  }

  // Legal documents
  if (sql.startsWith('SELECT doc_type, version, content_markdown, updated_at FROM legal_documents')) {
    return {
      rows: Array.from(memDb.legalDocs.values()),
      rowCount: memDb.legalDocs.size,
    };
  }

  if (sql.startsWith('INSERT INTO legal_documents')) {
    const docType = params[0] as LegalDocRow['doc_type'];
    memDb.legalDocs.set(docType, {
      doc_type: docType,
      version: String(params[1]),
      content_markdown: String(params[2]),
      updated_at: new Date(),
      updated_by: params[3] ? String(params[3]) : null,
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM legal_documents WHERE doc_type = $1')) {
    const existed = memDb.legalDocs.delete(params[0] as LegalDocRow['doc_type']);
    return { rows: [], rowCount: existed ? 1 : 0 };
  }

  // User consents
  if (sql.startsWith('INSERT INTO user_consents')) {
    const row: ConsentRow = {
      id: randomUUID(),
      user_id: String(params[0]),
      consent_type: params[1] as ConsentRow['consent_type'],
      document_version: String(params[2]),
      accepted_at: new Date(),
      ip_hash: params[3] ? String(params[3]) : null,
    };
    memDb.consents.push(row);
    return { rows: [], rowCount: 1 };
  }

  if (
    sql.startsWith(
      'SELECT id, user_id, consent_type, document_version, accepted_at, ip_hash FROM user_consents WHERE user_id = $1',
    )
  ) {
    const rows = memDb.consents
      .filter((c) => c.user_id === String(params[0]))
      .sort((a, b) => b.accepted_at.getTime() - a.accepted_at.getTime());
    return { rows, rowCount: rows.length };
  }

  // Auth / SMTP settings
  if (sql.includes('FROM smtp_settings WHERE id = 1')) {
    return {
      rows: [
        {
          id: 1,
          smtp_host: 'smtp.test.local',
          smtp_port: 587,
          smtp_secure: 'starttls',
          smtp_user: 'user',
          smtp_password_encrypted: null,
          smtp_from_name: 'Test',
          smtp_from_email: 'noreply@vs-net.uk',
          verification_ttl_minutes: 60,
          block_disposable_emails: true,
          allowed_email_domains: '',
          require_admin_approval: false,
        },
      ],
      rowCount: 1,
    };
  }

  // Users queries
  if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2')) {
    const email = String(params[0]).toLowerCase();
    const excludeId = String(params[1]);
    const hits = memDb.users.filter(
      (u) => u.email?.toLowerCase() === email && u.id !== excludeId,
    );
    return { rows: hits.map((u) => ({ id: u.id })), rowCount: hits.length };
  }

  if (
    sql.startsWith('SELECT id, role, full_name, is_active') &&
    sql.includes('WHERE LOWER(email) = $1')
  ) {
    const email = String(params[0]).toLowerCase();
    const hits = memDb.users.filter((u) => u.email?.toLowerCase() === email);
    return { rows: hits, rowCount: hits.length };
  }

  if (
    sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active') &&
    sql.includes('WHERE id = $1')
  ) {
    const hit = memDb.users.find((u) => u.id === String(params[0]));
    return hit ? { rows: [hit], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT id, email, password_hash FROM users WHERE id = $1 AND role =')) {
    const targetRole = sql.includes("'student'") ? 'student' : 'instructor';
    const hit = memDb.users.find(
      (u) => u.id === String(params[0]) && u.role === targetRole,
    );
    return hit ? { rows: [hit], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (
    sql.startsWith('SELECT id, email, full_name, role, home_street') ||
    sql.startsWith('SELECT id, full_name, email, role, school_id, home_street')
  ) {
    const hit = memDb.users.find(
      (u) => u.id === String(params[0]) && (u.role === 'instructor' || (u.role as string) === 'school_admin'),
    );
    return hit ? { rows: [hit], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT id, email, role, school_id, password_hash FROM users WHERE id = $1')) {
    const hit = memDb.users.find(
      (u) => u.id === String(params[0]) && ['instructor', 'school_admin', 'dispatcher'].includes(u.role),
    );
    return hit ? { rows: [{ ...hit, school_id: hit.instructor_id ?? null }], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT school_id FROM users WHERE id = $1')) {
    const hit = memDb.users.find((u) => u.id === String(params[0]));
    return hit ? { rows: [{ school_id: hit.instructor_id ?? hit.id }], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1') ||
    sql.startsWith('SELECT id, full_name FROM users WHERE school_id = $1')
  ) {
    const hits = memDb.users.filter((u) => u.role === 'instructor' || (u.role as string) === 'school_admin');
    return { rows: hits, rowCount: hits.length };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, home_street') ||
    sql.startsWith('SELECT id, full_name, home_street, home_postal_code, home_city')
  ) {
    const hit = memDb.users.find(
      (u) => u.id === String(params[0]) && (u.role === 'instructor' || (u.role as string) === 'school_admin'),
    );
    return hit ? { rows: [hit], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT u.id, u.email, u.full_name, u.short_code')) {
    const hit = memDb.users.find(
      (u) => u.id === String(params[0]) && u.role === 'student',
    );
    if (!hit) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === hit.instructor_id);
    return {
      rows: [{ ...hit, instructor_name: inst?.full_name ?? null }],
      rowCount: 1,
    };
  }

  if (
    sql.startsWith("SELECT * FROM users WHERE instructor_id = $1 AND role = 'student'") ||
    (sql.includes('FROM users u') && sql.includes("u.role = 'student'"))
  ) {
    const hits = memDb.users.filter(
      (u) => u.instructor_id === String(params[0]) && u.role === 'student',
    );
    return { rows: hits, rowCount: hits.length };
  }

  if (
    sql.startsWith(
      "SELECT id FROM users WHERE id = $1 AND instructor_id = $2 AND role = 'student'",
    ) ||
    sql.startsWith(
      "SELECT id FROM users WHERE id = $1 AND (school_id = $2 OR instructor_id = $2) AND role = 'student'",
    )
  ) {
    const hit = memDb.users.find(
      (u) =>
        u.id === String(params[0]) &&
        u.instructor_id === String(params[1]) &&
        u.role === 'student',
    );
    return hit ? { rows: [{ id: hit.id }], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO users (')) {
    const u: UserRow = {
      id: randomUUID(),
      email: String(params[0]),
      password_hash: String(params[1]),
      role: sql.includes("'school_admin'") ? ('school_admin' as UserRow['role']) : 'instructor',
      full_name: String(params[2]),
      short_code: null,
      phone: null,
      instructor_id: null,
      home_street: null,
      home_postal_code: null,
      home_city: null,
      home_lat: null,
      home_lng: null,
      default_branch_id: null,
      license_class: 'B',
      completed_lessons_count: 0,
      completed_regular_units: 0,
      completed_overland_units: 0,
      completed_highway_units: 0,
      completed_night_units: 0,
      completed_special_units: 0,
      b197_switch_at_lesson: null,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      desired_lessons_per_week: 2,
      lesson_duration_min: 45,
      student_status: 'active',
      notes: null,
      is_active: true,
      email_verified: false,
      email_verified_at: null,
      admin_approved: true,
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDb.users.push(u);
    return {
      rows: [{ id: u.id, email: u.email, role: u.role, full_name: u.full_name }],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE users SET full_name = $1, short_code = $2, email = NULL')) {
    const stu = memDb.users.find(
      (u) =>
        u.id === String(params[2]) &&
        u.instructor_id === String(params[3]) &&
        u.role === 'student',
    );
    if (!stu) return { rows: [], rowCount: 0 };
    stu.full_name = String(params[0]);
    stu.short_code = String(params[1]);
    stu.email = null;
    stu.password_hash = null;
    stu.phone = null;
    stu.home_street = null;
    stu.home_postal_code = null;
    stu.home_city = null;
    stu.home_lat = null;
    stu.home_lng = null;
    stu.notes = null;
    stu.student_status = 'completed';
    stu.is_active = false;
    stu.updated_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET email = $1, password_hash = $2, password_updated_at = NOW()')) {
    const u = memDb.users.find((x) => x.id === String(params[2]));
    if (!u) return { rows: [], rowCount: 0 };
    u.email = String(params[0]);
    u.password_hash = String(params[1]);
    return {
      rows: [
        {
          id: u.id,
          email: u.email,
          role: u.role,
          full_name: u.full_name,
          instructor_id: u.instructor_id,
          license_class: u.license_class,
          is_active: u.is_active,
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.startsWith('DELETE FROM users WHERE id = $1 AND role =') ||
    sql.startsWith('DELETE FROM users WHERE id = $1')
  ) {
    const id = String(params[0]);
    const before = memDb.users.length;
    memDb.users = memDb.users.filter((u) => u.id !== id && u.instructor_id !== id);
    memDb.rides = memDb.rides.filter((r) => r.instructor_id !== id && r.student_id !== id);
    return { rows: [], rowCount: before - memDb.users.length };
  }

  // Retention queries
  if (sql.startsWith('SELECT id, full_name, student_status, updated_at, CASE WHEN $2::int IS NOT NULL')) {
    const instId = String(params[0]);
    const months = params[1] as number | null;
    const cutoff =
      months !== null ? new Date(Date.now() - months * 30 * 24 * 60 * 60 * 1000) : null;
    const rows = memDb.users
      .filter(
        (u) =>
          u.instructor_id === instId &&
          u.role === 'student' &&
          (u.student_status === 'completed' || u.student_status === 'paused'),
      )
      .map((u) => ({
        id: u.id,
        full_name: u.full_name,
        student_status: u.student_status,
        updated_at: u.updated_at,
        eligible: cutoff ? u.updated_at.getTime() < cutoff.getTime() : false,
      }));
    return { rows, rowCount: rows.length };
  }

  if (
    sql.startsWith(
      "DELETE FROM users WHERE instructor_id = $1 AND role = 'student' AND student_status IN ('completed', 'paused')",
    ) ||
    sql.startsWith(
      "DELETE FROM users WHERE (school_id = $1 OR instructor_id = $1) AND role = 'student' AND student_status IN ('completed', 'paused')",
    )
  ) {
    const instId = String(params[0]);
    const months = Number(params[1]);
    const cutoff = Date.now() - months * 30 * 24 * 60 * 60 * 1000;
    const deleted: Array<{ id: string }> = [];
    memDb.users = memDb.users.filter((u) => {
      const remove =
        u.instructor_id === instId &&
        u.role === 'student' &&
        (u.student_status === 'completed' || u.student_status === 'paused') &&
        u.updated_at.getTime() < cutoff;
      if (remove) deleted.push({ id: u.id });
      return !remove;
    });
    return { rows: deleted, rowCount: deleted.length };
  }

  // Invites
  if (
    sql.startsWith(
      'SELECT u.full_name, u.email, inst.full_name AS instructor_name, si.expires_at FROM student_invites si',
    )
  ) {
    const hash = String(params[0]);
    const inv = memDb.invites.find((i) => i.token_hash === hash);
    if (!inv || inv.used_at || inv.expires_at.getTime() <= Date.now()) {
      return { rows: [], rowCount: 0 };
    }
    const stu = memDb.users.find((u) => u.id === inv.student_id && u.is_active);
    if (!stu) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === stu.instructor_id);
    return {
      rows: [
        {
          full_name: stu.full_name,
          email: stu.email,
          instructor_name: inst?.full_name ?? null,
          expires_at: inv.expires_at,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT si.id AS invite_id, si.student_id, si.expires_at, si.used_at')) {
    const hash = String(params[0]);
    const inv = memDb.invites.find((i) => i.token_hash === hash);
    if (!inv) return { rows: [], rowCount: 0 };
    const stu = memDb.users.find((u) => u.id === inv.student_id);
    if (!stu) return { rows: [], rowCount: 0 };
    return {
      rows: [
        {
          invite_id: inv.id,
          student_id: inv.student_id,
          expires_at: inv.expires_at,
          used_at: inv.used_at,
          current_email: stu.email,
          full_name: stu.full_name,
          role: stu.role,
          instructor_id: stu.instructor_id,
          license_class: stu.license_class,
          is_active: stu.is_active,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE student_invites SET used_at = NOW()')) {
    const inv = memDb.invites.find((i) => i.id === String(params[0]));
    if (inv) inv.used_at = new Date();
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM student_invites WHERE student_id = $1')) {
    memDb.invites = memDb.invites.filter((i) => i.student_id !== String(params[0]));
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT DISTINCT ON (student_id) student_id, token_encrypted, expires_at FROM student_invites')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.invites
      .filter((i) => ids.includes(i.student_id) && !i.used_at && i.expires_at.getTime() > Date.now())
      .map((i) => ({
        student_id: i.student_id,
        token_encrypted: null,
        expires_at: i.expires_at,
      }));
    return { rows, rowCount: rows.length };
  }

  // Work rules
  if (sql.startsWith('SELECT * FROM work_rules WHERE instructor_id = $1')) {
    const row = memDb.workRules.get(String(params[0]));
    return row ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('INSERT INTO work_rules (')) {
    if (sql.includes('ON CONFLICT (instructor_id) DO NOTHING')) {
      return { rows: [], rowCount: 1 };
    }
    const instId = String(params[0]);
    memDb.workRules.set(instId, {
      instructor_id: instId,
      active_days: params[1] as number[],
      day_schedules: JSON.parse(String(params[2])),
      start_time: String(params[3]),
      end_time: String(params[4]),
      buffer_minutes: Number(params[5]),
      vehicle_switch_buffer_minutes: Number(params[6]),
      default_lesson_duration_min: Number(params[7]),
      federal_state: String(params[8]),
      b197_manual_from_lesson: Number(params[9]),
      b197_manual_lesson_count: params[10] as number | null,
      routing_settings: JSON.parse(String(params[11])),
      inactive_student_retention_months: (params[12] as number | null) ?? null,
      auto_delete_inactive_students: Boolean(params[13]),
    });
    return { rows: [], rowCount: 1 };
  }

  // Workspace tables & Multi-Tenant school queries (driving_schools, favorites, branches, vehicles, blocked_periods, availabilities, planned_rides)
  if (sql.startsWith('INSERT INTO driving_schools')) {
    return { rows: [{ id: randomUUID() }], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools') ||
    sql.startsWith('SELECT name FROM driving_schools') ||
    sql.startsWith('SELECT student_id FROM instructor_student_favorites') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.startsWith('SELECT * FROM branches') ||
    sql.startsWith('SELECT * FROM vehicles WHERE instructor_id = $1') ||
    sql.includes('FROM vehicles v') ||
    sql.startsWith('SELECT * FROM blocked_periods') ||
    sql.includes('FROM lesson_topic_templates') ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT * FROM student_availabilities WHERE student_id = ANY(')) {
    const ids = (params[0] as string[]) ?? [];
    const rows = memDb.availabilities.filter((a) => ids.includes(a.student_id));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT * FROM student_availabilities WHERE student_id = $1')) {
    const rows = memDb.availabilities.filter((a) => a.student_id === String(params[0]));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('DELETE FROM student_availabilities WHERE student_id = $1')) {
    memDb.availabilities = memDb.availabilities.filter((a) => a.student_id !== String(params[0]));
    return { rows: [], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT * FROM planned_rides WHERE instructor_id = $1') ||
    (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.instructor_id = $1')) ||
    (sql.includes('FROM planned_rides pr') && sql.includes('WHERE (pr.school_id = $1'))
  ) {
    const rows = memDb.rides.filter((r) => r.instructor_id === String(params[0]));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id FROM planned_rides WHERE student_id = $1 AND lesson_date >=')) {
    const rows = memDb.rides
      .filter((r) => r.student_id === String(params[0]) && r.lesson_date >= String(params[1]))
      .map((r) => ({ id: r.id }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('pr.student_id = $1')) {
    const rows = memDb.rides
      .filter((r) => r.student_id === String(params[0]))
      .map((r) => ({
        ...r,
        vehicle_code: 'RMB 828',
        vehicle_label: 'Schalter',
        secondary_vehicle_code: null,
        branch_name: null,
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE planned_rides SET pickup_label =')) {
    const stuId = String(params[0]);
    const instId = String(params[1]);
    for (const r of memDb.rides) {
      if (r.student_id === stuId && r.instructor_id === instId) {
        if (r.pickup_type !== 'branch') {
          r.pickup_label = 'Anonymisiert';
          r.pickup_address = '';
          r.pickup_lat = null;
          r.pickup_lng = null;
        }
        if (r.dropoff_type !== 'branch') {
          r.dropoff_label = 'Anonymisiert';
          r.dropoff_address = '';
          r.dropoff_lat = null;
          r.dropoff_lng = null;
        }
        r.ai_note = null;
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (
    sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE instructor_id = $1') ||
    sql.startsWith('SELECT COUNT(*)::text AS count FROM vehicles WHERE school_id = $1')
  ) {
    return { rows: [{ count: '0' }], rowCount: 1 };
  }

  // Tokens, email verifications, audit logs
  if (
    sql.startsWith('INSERT INTO refresh_tokens') ||
    sql.startsWith('UPDATE refresh_tokens') ||
    sql.startsWith('DELETE FROM refresh_tokens') ||
    sql.startsWith('UPDATE email_verifications') ||
    sql.startsWith('INSERT INTO email_verifications') ||
    sql.startsWith('INSERT INTO branches') ||
    sql.startsWith('INSERT INTO vehicles') ||
    sql.startsWith('INSERT INTO instructor_student_favorites') ||
    sql.startsWith('DELETE FROM instructor_student_favorites') ||
    sql.startsWith('UPDATE driving_schools') ||
    sql.startsWith('DELETE FROM driving_schools')
  ) {
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditLogs.push({
      event_type: String(params[0]),
      user_id: params[1] ? String(params[1]) : null,
      details: JSON.parse(String(params[4] ?? '{}')),
    });
    return { rows: [], rowCount: 1 };
  }

  throw new Error(`Unhandled mock SQL query: ${sql}`);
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
import { hashOpaqueToken, hashPassword, signJwt } from '../services/crypto.js';
import { setMailSenderForTest } from '../services/mailer.js';
import { resetAllRateLimitStoresForTest } from '../services/rateLimit.js';

describe('Legal Compliance, DSGVO, TDDDG & AVV (v1.5.0 acceptance criteria)', () => {
  const adminId = randomUUID();
  const instructorId = randomUUID();
  const studentId = randomUUID();

  beforeEach(async () => {
    memDb.users = [];
    memDb.consents = [];
    memDb.legalDocs.clear();
    memDb.systemSettings.clear();
    memDb.invites = [];
    memDb.availabilities = [];
    memDb.rides = [];
    memDb.workRules.clear();
    memDb.auditLogs = [];
    resetAllRateLimitStoresForTest();
    setMailSenderForTest(async () => ({ messageId: '<test@vs-net.uk>' }));

    const passHash = await hashPassword('StarkPasswort!2026');
    memDb.users.push(
      {
        id: adminId,
        email: 'admin@vs-net.uk',
        password_hash: passHash,
        role: 'admin',
        full_name: 'Admin Tester',
        short_code: null,
        phone: null,
        instructor_id: null,
        home_street: null,
        home_postal_code: null,
        home_city: null,
        home_lat: null,
        home_lng: null,
        default_branch_id: null,
        license_class: 'B',
        completed_lessons_count: 0,
        completed_regular_units: 0,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        b197_switch_at_lesson: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
        student_status: 'active',
        notes: null,
        is_active: true,
        email_verified: true,
        email_verified_at: new Date(),
        admin_approved: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: instructorId,
        email: 'fahrlehrer@vs-net.uk',
        password_hash: passHash,
        role: 'instructor',
        full_name: 'Sabine Fahrlehrerin',
        short_code: null,
        phone: null,
        instructor_id: null,
        home_street: 'Hauptstr. 5',
        home_postal_code: '80331',
        home_city: 'München',
        home_lat: 48.137,
        home_lng: 11.575,
        default_branch_id: null,
        license_class: 'B',
        completed_lessons_count: 0,
        completed_regular_units: 0,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        b197_switch_at_lesson: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
        student_status: 'active',
        notes: null,
        is_active: true,
        email_verified: true,
        email_verified_at: new Date(),
        admin_approved: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: studentId,
        email: 'max.schueler@example.de',
        password_hash: passHash,
        role: 'student',
        full_name: 'Max Schüler',
        short_code: 'S1',
        phone: '+49 170 9876543',
        instructor_id: instructorId,
        home_street: 'Schülerweg 12',
        home_postal_code: '80333',
        home_city: 'München',
        home_lat: 48.145,
        home_lng: 11.568,
        default_branch_id: null,
        license_class: 'B197',
        completed_lessons_count: 4,
        completed_regular_units: 4,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        b197_switch_at_lesson: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        desired_lessons_per_week: 2,
        lesson_duration_min: 90,
        student_status: 'active',
        notes: 'Prüfung in Vorbereitung',
        is_active: true,
        email_verified: true,
        email_verified_at: new Date(),
        admin_approved: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
    );

    memDb.consents.push(
      {
        id: randomUUID(),
        user_id: instructorId,
        consent_type: 'terms',
        document_version: '1.0',
        accepted_at: new Date(),
        ip_hash: 'hash1',
      },
      {
        id: randomUUID(),
        user_id: instructorId,
        consent_type: 'privacy',
        document_version: '1.0',
        accepted_at: new Date(),
        ip_hash: 'hash1',
      },
      {
        id: randomUUID(),
        user_id: instructorId,
        consent_type: 'dpa_avv',
        document_version: '1.0',
        accepted_at: new Date(),
        ip_hash: 'hash1',
      },
    );

    memDb.availabilities.push({
      id: randomUUID(),
      student_id: studentId,
      day_of_week: 1,
      specific_date: null,
      start_time: '09:00',
      end_time: '12:00',
      pickup_override_address: 'Schülerweg 12, 80333 München',
      pickup_override_lat: 48.145,
      pickup_override_lng: 11.568,
      is_exclusion: false,
      note: 'Pausenhof',
    });

    memDb.rides.push({
      id: randomUUID(),
      instructor_id: instructorId,
      student_id: studentId,
      branch_id: null,
      vehicle_id: null,
      secondary_vehicle_id: null,
      transmission: 'manual',
      category: 'regular',
      lesson_date: '2026-12-01',
      start_time: '09:00',
      end_time: '10:30',
      duration_min: 90,
      pickup_type: 'home',
      pickup_label: 'Wohnort Max Schüler',
      pickup_address: 'Schülerweg 12, 80333 München',
      pickup_lat: 48.145,
      pickup_lng: 11.568,
      dropoff_type: 'home',
      dropoff_label: 'Wohnort Max Schüler',
      dropoff_address: 'Schülerweg 12, 80333 München',
      dropoff_lat: 48.145,
      dropoff_lng: 11.568,
      estimated_deadhead_min: 5,
      estimated_deadhead_km: 2.1,
      status: 'confirmed',
      ai_note: 'Interne Notiz',
      source: 'manual',
    });
  });

  function bearer(id: string, email: string, role: 'admin' | 'instructor' | 'student') {
    const token = signJwt({
      sub: id,
      email,
      role,
      fullName: role,
      instructorId: role === 'student' ? instructorId : null,
      licenseClass: 'B',
    });
    return { authorization: `Bearer ${token}` };
  }

  it('AC1 + AC2: serves public legal texts & BayLDA details and lets Admin update operator (§ 5 DDG)', async () => {
    const app = await createApp();

    const pub = await app.inject({ method: 'GET', url: '/api/legal/documents' });
    expect(pub.statusCode).toBe(200);
    const docs = pub.json().documents as Array<{ docType: string; contentMarkdown: string }>;
    expect(docs.map((d) => d.docType)).toEqual(['imprint', 'privacy', 'terms', 'dpa_avv']);
    const privacy = docs.find((d) => d.docType === 'privacy')!.contentMarkdown;
    expect(privacy).toContain('GitHub Pages');
    expect(privacy).toContain('Cloudflare');
    expect(privacy).toContain('Hetzner');
    expect(privacy).toContain('OpenRouter');
    expect(privacy).toContain('STRATO AG');
    expect(privacy).toContain('BayLDA');

    const terms = docs.find((d) => d.docType === 'terms')!.contentMarkdown;
    expect(terms).toContain('§ 14 BGB');
    expect(terms).toContain('FahrschAusbO');
    expect(terms).toContain('Kardinalpflicht');
    expect(terms).not.toContain('{{');

    const avv = docs.find((d) => d.docType === 'dpa_avv')!.contentMarkdown;
    expect(avv).toContain('STRATO AG');
    expect(avv).toContain('Zero-Data-Retention-Richtlinie');
    expect(avv).toContain('24 Stunden');
    expect(avv).toContain('maximal 30 Tage');
    expect(avv).not.toContain('{{');

    // Non-admin cannot modify operator config
    const forbidden = await app.inject({
      method: 'PUT',
      url: '/api/admin/legal/operator',
      headers: bearer(instructorId, 'fahrlehrer@vs-net.uk', 'instructor'),
      payload: { name: 'Hacker' },
    });
    expect(forbidden.statusCode).toBe(403);

    const updated = await app.inject({
      method: 'PUT',
      url: '/api/admin/legal/operator',
      headers: bearer(adminId, 'admin@vs-net.uk', 'admin'),
      payload: {
        name: 'Viktor Steckler',
        company: 'RoutePilot GmbH',
        street: 'Rotkehlchenweg 8',
        postalCode: '94315',
        city: 'Straubing',
        email: 'instructorroutepilot@vs-net.de',
      },
    });
    expect(updated.statusCode).toBe(200);

    const updatedDocs = updated.json().documents as Array<{
      docType: string;
      contentMarkdown: string;
      templateMarkdown?: string;
    }>;
    const updatedTerms = updatedDocs.find((d) => d.docType === 'terms')!;
    expect(updatedTerms.contentMarkdown).toContain('Viktor Steckler');
    expect(updatedTerms.contentMarkdown).toContain('Rotkehlchenweg 8, 94315 Straubing');
    expect(updatedTerms.contentMarkdown).toContain('instructorroutepilot@vs-net.de');
    expect(updatedTerms.contentMarkdown).toContain('Gerichtsstand für alle Streitigkeiten aus diesem Vertragsverhältnis Straubing');
    expect(updatedTerms.templateMarkdown).toContain('{{BETREIBER_NAME}}');

    const updatedAvv = updatedDocs.find((d) => d.docType === 'dpa_avv')!;
    expect(updatedAvv.contentMarkdown).toContain('Viktor Steckler, Rotkehlchenweg 8, 94315 Straubing');
    expect(updatedAvv.contentMarkdown).toContain('instructorroutepilot@vs-net.de');

    // Customized document retaining {{BETREIBER_*}} placeholders also picks up subsequent operator edits
    await app.inject({
      method: 'PUT',
      url: '/api/admin/legal/documents/terms',
      headers: bearer(adminId, 'admin@vs-net.uk', 'admin'),
      payload: {
        version: '1.1',
        contentMarkdown: '# Custom AGB\nBetreiber: {{BETREIBER_NAME}} ({{BETREIBER_EMAIL}})',
      },
    });
    await app.inject({
      method: 'PUT',
      url: '/api/admin/legal/operator',
      headers: bearer(adminId, 'admin@vs-net.uk', 'admin'),
      payload: { email: 'kontakt-neu@vs-net.de' },
    });
    const refreshedCustom = await app.inject({ method: 'GET', url: '/api/legal/documents/terms' });
    expect(refreshedCustom.json().document.contentMarkdown).toContain('Viktor Steckler (kontakt-neu@vs-net.de)');

    const imprint = await app.inject({ method: 'GET', url: '/api/legal/documents/imprint' });
    expect(imprint.statusCode).toBe(200);
    expect(imprint.json().document.contentMarkdown).toContain('RoutePilot GmbH');
    expect(imprint.json().document.contentMarkdown).toContain('Rotkehlchenweg 8');
    expect(imprint.json().document.contentMarkdown).toContain('kontakt-neu@vs-net.de');
  });

  it('AC3: blocks instructor signup & student invite acceptance without consent and logs hashed IP', async () => {
    const app = await createApp();

    const missingConsent = await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.77' },
      payload: {
        fullName: 'Ohne Zustimmung',
        email: 'noconsent@fahrschule.de',
        password: 'SehrSicheresPasswort!99',
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: false,
      },
    });
    expect(missingConsent.statusCode).toBe(400);
    expect(missingConsent.json().error).toBe('CONSENT_REQUIRED');

    const okReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register-instructor',
      headers: { 'cf-connecting-ip': '198.51.100.78' },
      payload: {
        fullName: 'Neu Mit AVV',
        email: 'mitavv@fahrschule.de',
        password: 'SehrSicheresPasswort!99',
        acceptTermsAndPrivacy: true,
        acceptDpaAvv: true,
      },
    });
    expect(okReg.statusCode).toBe(202);

    const newUser = memDb.users.find((u) => u.email === 'mitavv@fahrschule.de');
    expect(newUser).toBeTruthy();
    const userConsents = memDb.consents.filter((c) => c.user_id === newUser!.id);
    expect(userConsents.map((c) => c.consent_type).sort()).toEqual(['dpa_avv', 'privacy', 'terms']);
    for (const c of userConsents) {
      expect(c.ip_hash).toBeTruthy();
      expect(c.ip_hash).not.toContain('198.51.100.78');
    }

    // Student invite privacy notice enforcement
    const rawTok = 'student-invite-token-minimum-20-chars-long';
    memDb.invites.push({
      id: randomUUID(),
      student_id: studentId,
      token_hash: hashOpaqueToken(rawTok),
      expires_at: new Date(Date.now() + 3_600_000),
      used_at: null,
    });

    const inviteMeta = await app.inject({ method: 'GET', url: `/api/auth/invite/${rawTok}` });
    expect(inviteMeta.statusCode).toBe(200);
    expect(inviteMeta.json().instructorName).toBe('Sabine Fahrlehrerin');
    expect(inviteMeta.json().termsVersion).toBe('1.0');

    const missingStudentNotice = await app.inject({
      method: 'POST',
      url: '/api/auth/invite/accept',
      headers: { 'cf-connecting-ip': '198.51.100.79' },
      payload: {
        token: rawTok,
        email: 'max.schueler@example.de',
        password: 'SchuelerPasswort!2026',
        acceptStudentNotice: false,
      },
    });
    expect(missingStudentNotice.statusCode).toBe(400);
    expect(missingStudentNotice.json().error).toBe('CONSENT_REQUIRED');

    const okInvite = await app.inject({
      method: 'POST',
      url: '/api/auth/invite/accept',
      headers: { 'cf-connecting-ip': '198.51.100.79' },
      payload: {
        token: rawTok,
        email: 'max.schueler@example.de',
        password: 'SchuelerPasswort!2026',
        acceptStudentNotice: true,
      },
    });
    expect(okInvite.statusCode).toBe(200);
    expect(
      memDb.consents.some((c) => c.user_id === studentId && c.consent_type === 'student_notice'),
    ).toBe(true);
    expect(
      memDb.consents.some((c) => c.user_id === studentId && c.consent_type === 'terms'),
    ).toBe(true);
  });

  it('AC4: delivers personalized AVV and enforces re-consent when admin bumps document version', async () => {
    const app = await createApp();
    const instHeaders = bearer(instructorId, 'fahrlehrer@vs-net.uk', 'instructor');
    const adminHeaders = bearer(adminId, 'admin@vs-net.uk', 'admin');

    const initial = await app.inject({
      method: 'GET',
      url: '/api/legal/my-consents',
      headers: instHeaders,
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().pendingConsents).toEqual([]);
    expect(initial.json().personalizedDpa).toContain('Sabine Fahrlehrerin');
    expect(initial.json().personalizedDpa).toContain('fahrlehrer@vs-net.uk');

    // Admin updates AVV to version 2.0
    const bump = await app.inject({
      method: 'PUT',
      url: '/api/admin/legal/documents/dpa_avv',
      headers: adminHeaders,
      payload: {
        version: '2.0',
        contentMarkdown: '# Aktualisierter AVV v2.0\n\nGeänderte TOMs.',
      },
    });
    expect(bump.statusCode).toBe(200);

    const afterBump = await app.inject({
      method: 'GET',
      url: '/api/legal/my-consents',
      headers: instHeaders,
    });
    expect(afterBump.statusCode).toBe(200);
    expect(afterBump.json().pendingConsents).toHaveLength(1);
    expect(afterBump.json().pendingConsents[0]).toMatchObject({
      consentType: 'dpa_avv',
      requiredVersion: '2.0',
      acceptedVersion: '1.0',
    });

    const accepted = await app.inject({
      method: 'POST',
      url: '/api/legal/consents/accept',
      headers: { ...instHeaders, 'cf-connecting-ip': '203.0.113.55' },
      payload: { acceptTermsAndPrivacy: true, acceptDpaAvv: true },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().pendingConsents).toEqual([]);
    expect(accepted.json().personalizedDpa).toContain('Aktualisierter AVV v2.0');
  });

  it('AC5: supports instructor/student Art. 20 export, student anonymization, retention cleanup & account self-deletion', async () => {
    const app = await createApp();
    const instHeaders = bearer(instructorId, 'fahrlehrer@vs-net.uk', 'instructor');
    const stuHeaders = bearer(studentId, 'max.schueler@example.de', 'student');

    // 1) Art. 20 Exports
    const instExport = await app.inject({
      method: 'GET',
      url: '/api/instructor/data-export',
      headers: instHeaders,
    });
    expect(instExport.statusCode).toBe(200);
    expect(instExport.json().account.email).toBe('fahrlehrer@vs-net.uk');
    expect(instExport.json().workspace.students).toHaveLength(1);

    const stuExport = await app.inject({
      method: 'GET',
      url: '/api/student/data-export',
      headers: stuHeaders,
    });
    expect(stuExport.statusCode).toBe(200);
    expect(stuExport.json().profile.email).toBe('max.schueler@example.de');
    expect(stuExport.json().availabilities).toHaveLength(1);
    expect(stuExport.json().lessons).toHaveLength(1);

    // 1b) Student self-deletion (AGB § 6 Abs. 2) on a dedicated student record
    const selfDelStudentId = randomUUID();
    memDb.users.push({
      ...memDb.users.find((u) => u.id === studentId)!,
      id: selfDelStudentId,
      email: 'selfdel@example.de',
      full_name: 'Self Delete Student',
    });
    const selfDelHeaders = bearer(selfDelStudentId, 'selfdel@example.de', 'student');
    const wrongStuDel = await app.inject({
      method: 'DELETE',
      url: '/api/student/account',
      headers: selfDelHeaders,
      payload: { password: 'WrongPassword!', confirmText: 'KONTO LÖSCHEN' },
    });
    expect(wrongStuDel.statusCode).toBe(401);

    const okStuDel = await app.inject({
      method: 'DELETE',
      url: '/api/student/account',
      headers: selfDelHeaders,
      payload: { password: 'StarkPasswort!2026', confirmText: 'KONTO LÖSCHEN' },
    });
    expect(okStuDel.statusCode).toBe(200);
    expect(memDb.users.some((u) => u.id === selfDelStudentId)).toBe(false);

    // 2) Student anonymization scrubs PII while retaining ride entry
    const anonRes = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${studentId}/anonymize`,
      headers: instHeaders,
    });
    expect(anonRes.statusCode).toBe(200);
    const anonStu = memDb.users.find((u) => u.id === studentId)!;
    expect(anonStu.email).toBeNull();
    expect(anonStu.phone).toBeNull();
    expect(anonStu.home_street).toBeNull();
    expect(anonStu.full_name).toContain('Anonymisierter Fahrschüler');
    expect(memDb.availabilities).toHaveLength(0);
    expect(memDb.rides[0].pickup_address).toBe('');
    expect(memDb.rides[0].pickup_label).toBe('Anonymisiert');

    // 3) Retention rules + overdue cleanup
    anonStu.student_status = 'completed';
    anonStu.updated_at = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000); // > 12 months ago

    const saveRules = await app.inject({
      method: 'PUT',
      url: '/api/instructor/work-rules',
      headers: instHeaders,
      payload: {
        activeDays: [1, 2, 3, 4, 5],
        daySchedules: {
          mon: { enabled: true, start: '08:00', end: '19:00' },
          tue: { enabled: true, start: '08:00', end: '19:00' },
          wed: { enabled: true, start: '08:00', end: '19:00' },
          thu: { enabled: true, start: '08:00', end: '19:00' },
          fri: { enabled: true, start: '08:00', end: '19:00' },
          sat: { enabled: false, start: '08:00', end: '14:00' },
          sun: { enabled: false, start: '08:00', end: '14:00' },
        },
        startTime: '08:00',
        endTime: '19:00',
        bufferMinutes: 10,
        vehicleSwitchBufferMinutes: 20,
        defaultLessonDurationMin: 45,
        federalState: 'BY',
        b197ManualFromLesson: 5,
        b197ManualLessonCount: 10,
        routingSettings: {
          enableExternalRouting: true,
          osrmBaseUrl: 'https://router.project-osrm.org',
          geocodingMode: 'address',
        },
        inactiveStudentRetentionMonths: 12,
        autoDeleteInactiveStudents: true,
      },
    });
    expect(saveRules.statusCode).toBe(200);

    const preview = await app.inject({
      method: 'GET',
      url: '/api/instructor/retention/inactive-students',
      headers: instHeaders,
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().inactiveStudents[0].eligibleForDeletion).toBe(true);

    const cleanup = await app.inject({
      method: 'POST',
      url: '/api/instructor/retention/cleanup',
      headers: instHeaders,
    });
    expect(cleanup.statusCode).toBe(200);
    expect(cleanup.json().deletedCount).toBe(1);
    expect(memDb.users.some((u) => u.id === studentId)).toBe(false);

    // 4) Instructor self-deletion requires password + confirmation
    const wrongPassDel = await app.inject({
      method: 'DELETE',
      url: '/api/instructor/account',
      headers: instHeaders,
      payload: { password: 'FalschPassword!123', confirmText: 'KONTO LÖSCHEN' },
    });
    expect(wrongPassDel.statusCode).toBe(401);

    const okDel = await app.inject({
      method: 'DELETE',
      url: '/api/instructor/account',
      headers: instHeaders,
      payload: { password: 'StarkPasswort!2026', confirmText: 'KONTO LÖSCHEN' },
    });
    expect(okDel.statusCode).toBe(200);
    expect(memDb.users.some((u) => u.id === instructorId)).toBe(false);
    expect(memDb.auditLogs.some((a) => a.event_type === 'ACCOUNT_SELF_DELETED')).toBe(true);
  });
});
