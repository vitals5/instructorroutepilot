import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayBerlinIso } from '../services/dateUtils.js';
import { signJwt } from '../services/crypto.js';

interface MemUser {
  id: string;
  school_id: string;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  email: string | null;
  password_hash: string | null;
  role: 'school_admin' | 'instructor' | 'student';
  full_name: string;
  short_code: string | null;
  phone: string | null;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE';
  completed_lessons_count: number;
  completed_regular_units: number;
  completed_overland_units: number;
  completed_highway_units: number;
  completed_night_units: number;
  completed_special_units: number;
  b197_switch_at_lesson: number | null;
  vehicle_override_id: string | null;
  secondary_vehicle_override_id: string | null;
  transmission_override: null;
  desired_lessons_per_week: number;
  lesson_duration_min: number;
  max_block_units: number | null;
  student_status: 'active' | 'paused' | 'completed';
  training_status: 'active' | 'paused' | 'passed' | 'archived';
  archived_at: Date | null;
  created_via_quick_add: boolean;
  notes: string | null;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  account_status: 'active' | 'pending_activation';
  invite_delivery_status: 'not_sent' | 'sent' | 'failed' | null;
  reminder_emails_enabled: boolean;
  open_for_short_notice: boolean;
  availability_reminder_opt_in: boolean;
  practical_exam_date: string | null;
  practical_exam_status: 'none' | 'scheduled' | 'passed' | 'failed';
  import_batch_id: string | null;
  geocoding_status: 'pending' | 'resolved' | 'failed' | 'skipped';
  created_at: Date;
}

interface MemRide {
  id: string;
  school_id: string;
  instructor_id: string;
  student_id: string;
  date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  status: string;
  category: string;
  cancellation_reason: string | null;
  signature_status: string;
}

interface MemJob {
  id: string;
  student_id: string;
  lesson_id: string | null;
  status: string;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const INST_ID = '22222222-2222-4222-8222-222222222222';
const BRANCH_ID = '33333333-3333-4333-8333-333333333333';
const VEH_ID = '44444444-4444-4444-8444-444444444444';

const memDb = {
  users: [] as MemUser[],
  favorites: [] as Array<{ instructor_id: string; student_id: string }>,
  savedLocations: [] as Array<{ id: string; student_id: string; label: string }>,
  availabilities: [] as Array<{ id: string; student_id: string; day_of_week: number }>,
  rides: [] as MemRide[],
  notificationJobs: [] as MemJob[],
  auditEvents: [] as Array<{ eventType: string; details: Record<string, unknown> }>,
};

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (
    sql === 'SELECT 1' ||
    sql === 'BEGIN' ||
    sql === 'COMMIT' ||
    sql === 'ROLLBACK' ||
    sql.startsWith('SAVEPOINT ') ||
    sql.startsWith('RELEASE SAVEPOINT ') ||
    sql.startsWith('ROLLBACK TO SAVEPOINT ')
  ) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO security_audit_logs')) {
    memDb.auditEvents.push({
      eventType: String(params[0]),
      details: JSON.parse(String(params[4] ?? '{}')) as Record<string, unknown>,
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Delta' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.includes("FROM users WHERE id = $1 AND role IN ('instructor', 'school_admin')")) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1') ||
    sql.startsWith('SELECT id, full_name FROM users WHERE school_id = $1')
  ) {
    const list = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && u.role !== 'student',
    );
    return { rows: list.map((u) => ({ ...u })), rowCount: list.length };
  }

  if (sql.startsWith('SELECT id, LOWER(email) AS email, school_id, role FROM users WHERE LOWER(email) = ANY(')) {
    const emails = new Set((params[0] as string[]) ?? []);
    const rows = memDb.users
      .filter((u) => u.email && emails.has(u.email.toLowerCase()))
      .map((u) => ({
        id: u.id,
        email: u.email!.toLowerCase(),
        school_id: u.school_id,
        role: u.role,
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1')) {
    const hit = memDb.users.find((u) => u.email?.toLowerCase() === String(params[0]));
    return { rows: hit ? [{ id: hit.id }] : [], rowCount: hit ? 1 : 0 };
  }

  if (
    sql.includes("WHERE (school_id = $1 OR instructor_id = $1) AND role = 'student'") ||
    (sql.includes('WHERE (u.school_id = $1 OR u.instructor_id = $1)') && sql.includes("u.role = 'student'"))
  ) {
    const rows = memDb.users
      .filter((u) => u.school_id === String(params[0]) && u.role === 'student')
      .map((u) => ({
        ...u,
        is_favorite: memDb.favorites.some((f) => f.student_id === u.id),
        primary_instructor_name: 'Max Lehrer',
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT * FROM branches')) {
    return {
      rows: [
        {
          id: BRANCH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INST_ID,
          name: 'Hauptfiliale',
          street: 'Stadtplatz 1',
          postal_code: '94315',
          city: 'Straubing',
          lat: 48.881,
          lng: 12.573,
          color: '#0f766e',
          is_default_start: true,
          is_default_end: true,
          is_active: true,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('SELECT v.*, def_inst.full_name AS default_instructor_name FROM vehicles v')) {
    return {
      rows: [
        {
          id: VEH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INST_ID,
          default_instructor_id: INST_ID,
          default_instructor_name: 'Max Lehrer',
          code: 'SR-RP 10',
          label: 'Golf Schalter',
          vehicle_type: 'car_manual',
          transmission: 'manual',
          compatible_classes: ['B', 'B197'],
          home_location: 'Hauptfiliale',
          home_branch_id: BRANCH_ID,
          used_privately: false,
          is_default_for_transmission: true,
          is_active: true,
          color: '#0f766e',
        },
      ],
      rowCount: 1,
    };
  }

  // Quick-add student insert
  if (sql.startsWith('INSERT INTO users ( email, password_hash, role, full_name,')) {
    const id = randomUUID();
    memDb.users.push({
      id,
      school_id: String(params[3]),
      instructor_id: String(params[4]),
      primary_instructor_id: String(params[4]),
      email: (params[0] as string | null) ?? null,
      password_hash: null,
      role: 'student',
      full_name: String(params[1]),
      short_code: null,
      phone: (params[2] as string | null) ?? null,
      home_street: String(params[5] ?? ''),
      home_postal_code: String(params[6] ?? ''),
      home_city: String(params[7] ?? ''),
      home_lat: (params[8] as number | null) ?? null,
      home_lng: (params[9] as number | null) ?? null,
      default_branch_id: (params[10] as string | null) ?? null,
      license_class: params[11] as MemUser['license_class'],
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
      max_block_units: 2,
      student_status: 'active',
      training_status: 'active',
      archived_at: null,
      created_via_quick_add: true,
      notes: (params[12] as string | null) ?? null,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      account_status: 'pending_activation',
      invite_delivery_status: (params[13] as 'not_sent' | null) ?? null,
      reminder_emails_enabled: true,
      open_for_short_notice: true,
      availability_reminder_opt_in: true,
      practical_exam_date: null,
      practical_exam_status: 'none',
      import_batch_id: null,
      geocoding_status: 'resolved',
      created_at: new Date(),
    });
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET completed_lessons_count = CASE WHEN $1::boolean THEN $2')) {
    const hit = memDb.users.find(
      (u) => u.id === String(params[18]) && u.school_id === String(params[19]),
    );
    if (!hit) return { rows: [], rowCount: 0 };
    if (Boolean(params[0])) {
      hit.completed_lessons_count = Number(params[1]);
      hit.completed_regular_units = Number(params[1]);
    }
    if (Boolean(params[2])) hit.completed_overland_units = Number(params[3]);
    if (Boolean(params[4])) hit.completed_highway_units = Number(params[5]);
    if (Boolean(params[6])) hit.completed_night_units = Number(params[7]);
    if (Boolean(params[8])) hit.completed_special_units = Number(params[9]);
    if (!hit.phone && params[10]) hit.phone = String(params[10]);
    hit.home_street = String(params[11] ?? '');
    hit.home_postal_code = String(params[12] ?? '');
    hit.home_city = String(params[13] ?? '');
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET training_status = COALESCE($1, training_status)')) {
    const hit = memDb.users.find(
      (u) => u.id === String(params[2]) && u.school_id === String(params[3]),
    );
    if (hit) {
      if (params[0]) {
        hit.training_status = params[0] as MemUser['training_status'];
        hit.student_status = params[0] === 'paused' ? 'paused' : 'active';
      }
      if (params[1]) {
        hit.practical_exam_date = String(params[1]);
        if (hit.practical_exam_status === 'none') hit.practical_exam_status = 'scheduled';
      }
    }
    return { rows: [], rowCount: hit ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE users SET training_status = $1, student_status = 'completed'")) {
    const targetStatus = params[0] as 'archived' | 'passed';
    const stuId = String(params[1]);
    const hit = memDb.users.find((u) => u.id === stuId && u.role === 'student');
    if (!hit) return { rows: [], rowCount: 0 };
    hit.training_status = targetStatus;
    hit.student_status = 'completed';
    hit.archived_at = new Date();
    if (targetStatus === 'passed') hit.practical_exam_status = 'passed';
    return { rows: [{ id: hit.id }], rowCount: 1 };
  }

  if (sql.startsWith("UPDATE users SET training_status = 'active', student_status = 'active'")) {
    const stuId = String(params[0]);
    const hit = memDb.users.find((u) => u.id === stuId && u.role === 'student');
    if (!hit) return { rows: [], rowCount: 0 };
    hit.training_status = 'active';
    hit.student_status = 'active';
    hit.archived_at = null;
    hit.is_active = true;
    return { rows: [{ id: hit.id }], rowCount: 1 };
  }

  // Preview future rides query
  if (sql.startsWith('SELECT id, student_id, date::text AS date FROM planned_rides')) {
    const ids = new Set((params[1] as string[]) ?? []);
    const minDate = String(params[2]);
    const rows = memDb.rides.filter(
      (r) =>
        ids.has(r.student_id) &&
        r.date >= minDate &&
        ['draft', 'confirmed', 'locked'].includes(r.status),
    );
    return { rows: rows.map((r) => ({ id: r.id, student_id: r.student_id, date: r.date })), rowCount: rows.length };
  }

  // Archive future ride cancellation
  if (sql.startsWith("UPDATE planned_rides SET status = 'cancelled'") && sql.includes('RETURNING id')) {
    const stuId = String(params[0]);
    const minDate = String(params[2]);
    const cancelled: Array<{ id: string }> = [];
    for (const r of memDb.rides) {
      if (
        r.student_id === stuId &&
        r.date >= minDate &&
        ['draft', 'confirmed', 'locked'].includes(r.status)
      ) {
        r.status = 'cancelled';
        r.cancellation_reason = 'CSV/Archiv-Storno';
        cancelled.push({ id: r.id });
      }
    }
    return { rows: cancelled, rowCount: cancelled.length };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'")) {
    const stuId = String(params[0]);
    for (const j of memDb.notificationJobs) {
      if (j.student_id === stuId && j.status === 'pending') {
        j.status = 'cancelled';
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id FROM users WHERE id = $1') && sql.includes("role = 'student'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]) && x.role === 'student');
    return { rows: u ? [{ id: u.id }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('INSERT INTO instructor_student_favorites')) {
    memDb.favorites.push({ instructor_id: String(params[0]), student_id: String(params[1]) });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT student_id FROM instructor_student_favorites')) {
    const rows = memDb.favorites
      .filter((f) => f.instructor_id === String(params[0]))
      .map((f) => ({ student_id: f.student_id }));
    return { rows, rowCount: rows.length };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => ({
  getPool: () => ({
    query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
  }),
  withTransaction: async <T>(
    fn: (client: { query: (sql: string, params?: unknown[]) => Promise<ReturnType<typeof runMockQuery>> }) => Promise<T>,
  ) =>
    fn({
      query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
    }),
  closePool: async () => undefined,
  runMigrations: async () => [],
  checkDatabaseHealth: async () => true,
}));

import { createApp } from '../app.js';
import { clearImportSessionsForTests } from '../services/csvImportSessions.js';
import { isStudentTrainingActive } from '../services/trainingRules.js';

describe('CSV Re-Import 3-Way Delta Sync, 30s Quick-Add & Student Archiving', () => {
  beforeEach(() => {
    clearImportSessionsForTests();
    memDb.favorites = [];
    memDb.savedLocations = [];
    memDb.availabilities = [];
    memDb.rides = [];
    memDb.notificationJobs = [];
    memDb.auditEvents = [];

    const susiId = '55555555-5555-4555-8555-555555555555';
    const tomId = '66666666-6666-4666-8666-666666666666';
    memDb.users = [
      {
        id: INST_ID,
        school_id: SCHOOL_ID,
        instructor_id: null,
        primary_instructor_id: null,
        email: 'max@delta.de',
        password_hash: 'x',
        role: 'instructor',
        full_name: 'Max Lehrer',
        short_code: 'ML',
        phone: null,
        home_street: 'Stadtplatz 1',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.881,
        home_lng: 12.573,
        default_branch_id: BRANCH_ID,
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
        max_block_units: 2,
        student_status: 'active',
        training_status: 'active',
        archived_at: null,
        created_via_quick_add: false,
        notes: null,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'active',
        invite_delivery_status: null,
        reminder_emails_enabled: true,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        practical_exam_date: null,
        practical_exam_status: 'none',
        import_batch_id: null,
        geocoding_status: 'resolved',
        created_at: new Date(),
      },
      {
        id: susiId,
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        primary_instructor_id: INST_ID,
        email: 'susi@fertig.de',
        password_hash: null,
        role: 'student',
        full_name: 'Susi Fertig',
        short_code: null,
        phone: '0172999888',
        home_street: 'Hauptweg 1',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.881,
        home_lng: 12.573,
        default_branch_id: BRANCH_ID,
        license_class: 'B',
        completed_lessons_count: 14,
        completed_regular_units: 14,
        completed_overland_units: 5,
        completed_highway_units: 4,
        completed_night_units: 3,
        completed_special_units: 0,
        b197_switch_at_lesson: null,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
        max_block_units: 2,
        student_status: 'active',
        training_status: 'active',
        archived_at: null,
        created_via_quick_add: false,
        notes: null,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'active',
        invite_delivery_status: 'sent',
        reminder_emails_enabled: true,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        practical_exam_date: null,
        practical_exam_status: 'scheduled',
        import_batch_id: null,
        geocoding_status: 'resolved',
        created_at: new Date(),
      },
      {
        id: tomId,
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        primary_instructor_id: INST_ID,
        email: 'tom@fehlend.de',
        password_hash: null,
        role: 'student',
        full_name: 'Tom Fehlend',
        short_code: null,
        phone: null,
        home_street: 'Parkweg 5',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.884,
        home_lng: 12.578,
        default_branch_id: BRANCH_ID,
        license_class: 'B',
        completed_lessons_count: 5,
        completed_regular_units: 5,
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
        max_block_units: 2,
        student_status: 'active',
        training_status: 'active',
        archived_at: null,
        created_via_quick_add: false,
        notes: null,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'pending_activation',
        invite_delivery_status: 'not_sent',
        reminder_emails_enabled: true,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        practical_exam_date: null,
        practical_exam_status: 'none',
        import_batch_id: null,
        geocoding_status: 'resolved',
        created_at: new Date(),
      },
    ];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports 30s quick-add, links on CSV re-import preserving local data, compares partial_add vs full_sync, and cancels future rides on archive', async () => {
    const app = await createApp();
    const token = signJwt({ sub: INST_ID, role: 'instructor', email: 'max@delta.de' });

    // 1. 30-second Quick-Add student without email or complete address
    const quickRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/quick',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        fullName: 'Max Blitz',
        licenseClass: 'B197',
        phone: '+49 170 4455667',
      },
    });
    expect(quickRes.statusCode).toBe(201);
    const maxQuick = quickRes.json().student;
    expect(maxQuick.fullName).toBe('Max Blitz');
    expect(maxQuick.createdViaQuickAdd).toBe(true);
    expect(maxQuick.trainingStatus).toBe('active');
    expect(isStudentTrainingActive(maxQuick)).toBe(true);

    // Local RoutePilot data on Max Blitz & future scheduled rides on Susi + Tom
    memDb.savedLocations.push({ id: randomUUID(), student_id: maxQuick.id, label: 'Gymnasium' });
    memDb.availabilities.push({ id: randomUUID(), student_id: maxQuick.id, day_of_week: 2 });

    const futureDate = '2099-05-15';
    expect(futureDate >= todayBerlinIso()).toBe(true);
    memDb.rides.push(
      {
        id: '77777777-7777-4777-8777-777777777771',
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        student_id: '55555555-5555-4555-8555-555555555555',
        date: futureDate,
        start_time: '09:00',
        end_time: '10:30',
        duration_min: 90,
        status: 'confirmed',
        category: 'regular',
        cancellation_reason: null,
        signature_status: 'unsigned',
      },
      {
        id: '77777777-7777-4777-8777-777777777772',
        school_id: SCHOOL_ID,
        instructor_id: INST_ID,
        student_id: '66666666-6666-4666-8666-666666666666',
        date: futureDate,
        start_time: '11:00',
        end_time: '11:45',
        duration_min: 45,
        status: 'locked',
        category: 'regular',
        cancellation_reason: null,
        signature_status: 'unsigned',
      },
    );
    memDb.notificationJobs.push({
      id: randomUUID(),
      student_id: '55555555-5555-4555-8555-555555555555',
      lesson_id: '77777777-7777-4777-8777-777777777771',
      status: 'pending',
    });

    // 2. Upload CSV containing Max Blitz (matched by Name+Phone) + Susi Fertig (Status=bestanden); Tom Fehlend omitted
    const csv = [
      'Name;Telefon;Adresse;Klasse;Übungsstunden (45 Min.);Status;Prüfungsdatum',
      'Max Blitz;0170 4455667;"Bahnhofstr. 9, 94315 Straubing";B197;6;aktiv;15.05.2027',
      'Susi Fertig;0172 999888;"Hauptweg 1, 94315 Straubing";B;14;bestanden;',
    ].join('\n');

    const up = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/upload',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/octet-stream',
        'x-import-filename': 'delta.csv',
      },
      payload: Buffer.from(csv, 'utf8'),
    });
    expect(up.statusCode).toBe(200);
    const sessionId = up.json().sessionId;

    const suggest = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/suggest-mapping',
      headers: { authorization: `Bearer ${token}` },
      payload: { sessionId, useAi: false },
    });
    expect(suggest.statusCode).toBe(200);
    const mappingConfig = suggest.json().mappingConfig;
    expect(mappingConfig.rules.some((r: { targetField: string }) => r.targetField === 'training_status')).toBe(true);
    expect(mappingConfig.rules.some((r: { targetField: string }) => r.targetField === 'practical_exam_date')).toBe(true);

    // 3a. partial_add: detects Susi ('csv_status') and Max ('matchedViaQuickAdd'), does NOT suggest Tom
    const prevPartial = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: { sessionId, mappingConfig, importMode: 'partial_add' },
    });
    expect(prevPartial.statusCode).toBe(200);
    const p1 = prevPartial.json();
    expect(p1.rows[0].matchedViaQuickAdd).toBe(true);
    expect(p1.archiveCandidates).toHaveLength(1);
    expect(p1.archiveCandidates[0].studentId).toBe('55555555-5555-4555-8555-555555555555');
    expect(p1.archiveCandidates[0].suggestedTrainingStatus).toBe('passed');
    expect(p1.archiveCandidates[0].futureRidesCount).toBe(1);

    // 3b. full_sync: detects BOTH Susi ('csv_status') AND Tom ('missing_from_full_export')
    const prevFull = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: { sessionId, mappingConfig, importMode: 'full_sync', suggestArchiveMissing: true },
    });
    expect(prevFull.statusCode).toBe(200);
    const p2 = prevFull.json();
    expect(p2.archiveCandidates).toHaveLength(2);
    const tomCand = p2.archiveCandidates.find(
      (c: { studentId: string }) => c.studentId === '66666666-6666-4666-8666-666666666666',
    );
    expect(tomCand.reason).toBe('missing_from_full_export');
    expect(tomCand.futureRidesCount).toBe(1);

    // 4. Execute delta sync archiving Susi ('passed') & Tom ('archived') with future-ride cancellation
    const execRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/execute',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sessionId,
        mappingConfig,
        duplicateStrategy: 'update_existing',
        sendInviteEmails: false,
        addToFavorites: false,
        importMode: 'full_sync',
        archiveDecisions: [
          {
            studentId: '55555555-5555-4555-8555-555555555555',
            targetStatus: 'passed',
            cancelFutureRides: true,
          },
          {
            studentId: '66666666-6666-4666-8666-666666666666',
            targetStatus: 'archived',
            cancelFutureRides: true,
          },
        ],
      },
    });
    expect(execRes.statusCode).toBe(200);
    const ex = execRes.json();
    expect(ex.summary.updatedCount).toBe(2);
    expect(ex.summary.archivedCount).toBe(2);
    expect(ex.summary.cancelledFutureRidesCount).toBe(2);

    // Local RoutePilot saved location & availability for Quick-Add Max Blitz were preserved!
    expect(memDb.savedLocations).toHaveLength(1);
    expect(memDb.availabilities).toHaveLength(1);
    const maxAfter = memDb.users.find((u) => u.id === maxQuick.id)!;
    expect(maxAfter.completed_regular_units).toBe(6);
    expect(maxAfter.practical_exam_date).toContain('2027-05-15');

    // Archived/passed students have future rides cancelled & jobs cancelled
    expect(memDb.rides.every((r) => r.status === 'cancelled')).toBe(true);
    expect(memDb.notificationJobs[0].status).toBe('cancelled');

    const susiAfter = memDb.users.find((u) => u.id === '55555555-5555-4555-8555-555555555555')!;
    expect(susiAfter.training_status).toBe('passed');
    expect(
      isStudentTrainingActive({
        isActive: susiAfter.is_active,
        studentStatus: susiAfter.student_status,
        trainingStatus: susiAfter.training_status,
      }),
    ).toBe(false);

    // 5. Restore Tom back to active
    const restoreRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/66666666-6666-4666-8666-666666666666/restore',
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    expect(restoreRes.statusCode).toBe(200);
    const tomAfter = memDb.users.find((u) => u.id === '66666666-6666-4666-8666-666666666666')!;
    expect(tomAfter.training_status).toBe('active');
    expect(tomAfter.student_status).toBe('active');

    // Manual Archive endpoint
    const manualArchRes = await app.inject({
      method: 'POST',
      url: `/api/instructor/students/${maxQuick.id}/archive`,
      headers: { authorization: `Bearer ${token}` },
      payload: { targetStatus: 'archived', cancelFutureRides: true },
    });
    expect(manualArchRes.statusCode).toBe(200);
    expect(memDb.users.find((u) => u.id === maxQuick.id)?.training_status).toBe('archived');

    await app.close();
  });
});
