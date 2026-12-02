import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-student-import-test!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-student-import-test!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemUser {
  id: string;
  school_id: string;
  email: string | null;
  password_hash: string | null;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code: string | null;
  phone: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE' | 'A' | 'A2' | 'A1' | 'AM';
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
  notes: string | null;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  account_status: 'pending_activation' | 'active' | 'disabled';
  activated_at: Date | null;
  invite_delivery_status: 'not_sent' | 'sent' | 'failed' | null;
  invite_delivery_error: string | null;
  invite_last_sent_at: Date | null;
  reminder_emails_enabled: boolean;
  import_batch_id: string | null;
  geocoding_status: 'pending' | 'resolved' | 'failed' | 'skipped';
  created_at: Date;
}

interface MemTemplate {
  id: string;
  school_id: string;
  name: string;
  mapping_config: unknown;
  created_by_user_id: string | null;
  created_at: Date;
}

const SCHOOL_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const INSTRUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const EXISTING_STUDENT_ID = '33333333-3333-4333-8333-333333333333';
const BRANCH_ID = '44444444-4444-4444-8444-444444444444';
const VEH_AUTO_ID = '55555555-5555-4555-8555-555555555555';
const VEH_MANUAL_ID = '66666666-6666-4666-8666-666666666666';

const memDb = {
  users: [] as MemUser[],
  templates: [] as MemTemplate[],
  favorites: [] as Array<{ instructor_id: string; student_id: string }>,
  rides: [] as Array<{ id: string; student_id: string }>,
  systemSettings: new Map<string, { value_text?: string | null; value_encrypted?: string | null }>(),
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

  if (sql.startsWith('SELECT key, value_text, value_encrypted FROM system_settings')) {
    const keys = (params[0] as string[]) ?? [];
    const rows = keys
      .filter((k) => memDb.systemSettings.has(k))
      .map((k) => ({ key: k, ...memDb.systemSettings.get(k)! }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule Alpha' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (
    sql.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE school_id = $1') ||
    sql.startsWith('SELECT id, full_name FROM users WHERE school_id = $1')
  ) {
    const list = memDb.users.filter(
      (u) => u.school_id === String(params[0]) && (u.role === 'instructor' || u.role === 'school_admin'),
    );
    return { rows: list.map((u) => ({ ...u })), rowCount: list.length };
  }

  if (sql.includes('FROM users WHERE id = $1 AND role IN (\'instructor\', \'school_admin\')')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT full_name FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ full_name: u.full_name }] : [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('SELECT id, LOWER(email) AS email, school_id, role FROM users WHERE LOWER(email) = ANY(')) {
    const emails = new Set((params[0] as string[]) ?? []);
    const rows = memDb.users
      .filter((u) => u.email && emails.has(u.email.toLowerCase()))
      .map((u) => ({ id: u.id, email: u.email!.toLowerCase(), school_id: u.school_id, role: u.role }));
    return { rows, rowCount: rows.length };
  }

  if (
    sql.includes("WHERE (school_id = $1 OR instructor_id = $1) AND role = 'student'") ||
    (sql.includes("WHERE (u.school_id = $1 OR u.instructor_id = $1)") && sql.includes("u.role = 'student'"))
  ) {
    const schoolId = String(params[0]);
    const rows = memDb.users
      .filter((u) => u.school_id === schoolId && u.role === 'student')
      .map((u) => ({
        ...u,
        is_favorite: memDb.favorites.some((f) => f.student_id === u.id),
        primary_instructor_name: 'Max Fahrlehrer',
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT * FROM branches')) {
    return {
      rows: [
        {
          id: BRANCH_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTRUCTOR_ID,
          name: 'Hauptstelle Straubing',
          street: 'Stadtgraben 1',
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
          id: VEH_MANUAL_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTRUCTOR_ID,
          default_instructor_id: INSTRUCTOR_ID,
          default_instructor_name: 'Max Fahrlehrer',
          code: 'SR-RP 828',
          label: 'Golf Schalter',
          vehicle_type: 'car_manual',
          transmission: 'manual',
          compatible_classes: ['B', 'B197'],
          home_location: '',
          home_branch_id: BRANCH_ID,
          used_privately: false,
          is_default_for_transmission: true,
          is_active: true,
          color: '#0f766e',
        },
        {
          id: VEH_AUTO_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTRUCTOR_ID,
          default_instructor_id: INSTRUCTOR_ID,
          default_instructor_name: 'Max Fahrlehrer',
          code: 'SR-RP 833',
          label: 'ID.3 Automatik',
          vehicle_type: 'car_automatic',
          transmission: 'automatic',
          compatible_classes: ['B78', 'B197'],
          home_location: '',
          home_branch_id: BRANCH_ID,
          used_privately: false,
          is_default_for_transmission: true,
          is_active: true,
          color: '#2563eb',
        },
      ],
      rowCount: 2,
    };
  }

  if (sql.startsWith('INSERT INTO users (')) {
    const id = randomUUID();
    const row: MemUser = {
      id,
      email: (params[0] as string | null) ?? null,
      password_hash: null,
      role: 'student',
      full_name: String(params[1]),
      short_code: null,
      phone: (params[2] as string | null) ?? null,
      school_id: String(params[3]),
      instructor_id: String(params[4]),
      primary_instructor_id: String(params[5]),
      home_street: String(params[6] ?? ''),
      home_postal_code: String(params[7] ?? ''),
      home_city: String(params[8] ?? ''),
      home_lat: null,
      home_lng: null,
      default_branch_id: (params[9] as string | null) ?? null,
      license_class: params[10] as MemUser['license_class'],
      completed_lessons_count: Number(params[11] ?? 0),
      completed_regular_units: Number(params[12] ?? 0),
      completed_overland_units: Number(params[13] ?? 0),
      completed_highway_units: Number(params[14] ?? 0),
      completed_night_units: Number(params[15] ?? 0),
      completed_special_units: Number(params[16] ?? 0),
      b197_switch_at_lesson: null,
      vehicle_override_id: null,
      secondary_vehicle_override_id: null,
      transmission_override: null,
      desired_lessons_per_week: Number(params[17] ?? 2),
      lesson_duration_min: 45,
      max_block_units: (params[18] as number | null) ?? 2,
      student_status: 'active',
      notes: (params[19] as string | null) ?? null,
      is_active: true,
      email_verified: true,
      admin_approved: true,
      account_status: 'pending_activation',
      activated_at: null,
      invite_delivery_status: (params[20] as 'not_sent' | null) ?? null,
      invite_delivery_error: null,
      invite_last_sent_at: null,
      reminder_emails_enabled: true,
      import_batch_id: (params[21] as string | null) ?? null,
      geocoding_status: params[22] as MemUser['geocoding_status'],
      created_at: new Date(),
    };
    memDb.users.push(row);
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
    if (Boolean(params[17])) hit.geocoding_status = 'pending';
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('INSERT INTO instructor_student_favorites')) {
    memDb.favorites.push({
      instructor_id: String(params[0]),
      student_id: String(params[1]),
    });
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE users SET invite_delivery_status =')) {
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, school_id, name, mapping_config, created_by_user_id, created_at FROM csv_mapping_templates')) {
    const rows = memDb.templates.filter((t) => t.school_id === String(params[0]));
    return { rows: rows.map((t) => ({ ...t })), rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO csv_mapping_templates')) {
    const row: MemTemplate = {
      id: randomUUID(),
      school_id: String(params[0]),
      name: String(params[1]),
      mapping_config: JSON.parse(String(params[2])),
      created_by_user_id: params[3] ? String(params[3]) : null,
      created_at: new Date(),
    };
    memDb.templates.push(row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM csv_mapping_templates')) {
    const before = memDb.templates.length;
    memDb.templates = memDb.templates.filter(
      (t) => !(t.id === String(params[0]) && t.school_id === String(params[1])),
    );
    return { rows: [], rowCount: before - memDb.templates.length };
  }

  if (sql.includes('FROM users u') && sql.includes('GROUP BY u.import_batch_id')) {
    const byBatch = new Map<string, MemUser[]>();
    for (const u of memDb.users) {
      if (u.school_id === String(params[0]) && u.role === 'student' && u.import_batch_id) {
        const list = byBatch.get(u.import_batch_id) ?? [];
        list.push(u);
        byBatch.set(u.import_batch_id, list);
      }
    }
    const rows = Array.from(byBatch.entries()).map(([batchId, list]) => ({
      import_batch_id: batchId,
      created_at: list[0].created_at,
      student_count: list.length,
      geocoding_pending: list.filter((u) => u.geocoding_status === 'pending').length,
      geocoding_resolved: list.filter((u) => u.geocoding_status === 'resolved').length,
      geocoding_failed: list.filter((u) => u.geocoding_status === 'failed').length,
      geocoding_skipped: list.filter((u) => u.geocoding_status === 'skipped').length,
      has_planned_rides: list.some((u) => memDb.rides.some((r) => r.student_id === u.id)),
    }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id FROM users WHERE school_id = $1 AND role = \'student\' AND import_batch_id = $2')) {
    const rows = memDb.users
      .filter(
        (u) =>
          u.school_id === String(params[0]) &&
          u.role === 'student' &&
          u.import_batch_id === String(params[1]),
      )
      .map((u) => ({ id: u.id }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('SELECT id FROM planned_rides WHERE student_id = ANY(')) {
    const ids = new Set((params[0] as string[]) ?? []);
    const hit = memDb.rides.find((r) => ids.has(r.student_id));
    return { rows: hit ? [{ id: hit.id }] : [], rowCount: hit ? 1 : 0 };
  }

  if (sql.startsWith('DELETE FROM users WHERE id = ANY(')) {
    const ids = new Set((params[0] as string[]) ?? []);
    const before = memDb.users.length;
    memDb.users = memDb.users.filter(
      (u) => !(ids.has(u.id) && u.school_id === String(params[1]) && u.import_batch_id === String(params[2])),
    );
    return { rows: [], rowCount: before - memDb.users.length };
  }

  if (sql.includes("u.geocoding_status = 'pending'") && sql.includes('FROM users u')) {
    const rows = memDb.users
      .filter((u) => u.role === 'student' && u.is_active && u.geocoding_status === 'pending')
      .map((u) => ({
        ...u,
        routing_settings: { geocodingMode: 'address' },
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE users SET home_lat = $1, home_lng = $2, geocoding_status = \'resolved\'')) {
    const hit = memDb.users.find((u) => u.id === String(params[2]));
    if (hit) {
      hit.home_lat = Number(params[0]);
      hit.home_lng = Number(params[1]);
      hit.geocoding_status = 'resolved';
    }
    return { rows: [], rowCount: hit ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE users SET geocoding_status =')) {
    const statusMatch = /'([a-z]+)'/.exec(sql);
    const hit = memDb.users.find((u) => u.id === String(params[0]));
    if (hit && statusMatch) {
      hit.geocoding_status = statusMatch[1] as MemUser['geocoding_status'];
    }
    return { rows: [], rowCount: hit ? 1 : 0 };
  }

  if (sql.startsWith('SELECT COUNT(*) FILTER (WHERE geocoding_status')) {
    const list = memDb.users.filter((u) => u.school_id === String(params[0]) && u.role === 'student');
    return {
      rows: [
        {
          pending_count: list.filter((u) => u.geocoding_status === 'pending').length,
          resolved_count: list.filter((u) => u.geocoding_status === 'resolved').length,
          failed_count: list.filter((u) => u.geocoding_status === 'failed').length,
          skipped_count: list.filter((u) => u.geocoding_status === 'skipped').length,
        },
      ],
      rowCount: 1,
    };
  }

  return { rows: [], rowCount: 0 };
}

vi.mock('../db.js', () => ({
  getPool: () => ({
    query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
  }),
  withTransaction: async <T>(
    fn: (client: {
      query: (sql: string, params?: unknown[]) => Promise<ReturnType<typeof runMockQuery>>;
    }) => Promise<T>,
  ) =>
    fn({
      query: async (sql: string, params?: unknown[]) => runMockQuery(sql, params),
    }),
  closePool: async () => undefined,
  runMigrations: async () => [],
  checkDatabaseHealth: async () => true,
}));

import { createApp } from '../app.js';
import { encryptSecret, signJwt } from '../services/crypto.js';
import {
  assertNoRealPiiInPayload,
  buildSyntheticColumnProfiles,
  suggestColumnMappingWithAi,
} from '../services/csvAiMapper.js';
import { clearImportSessionsForTests } from '../services/csvImportSessions.js';
import { processPendingStudentGeocodingBatch } from '../services/geocodingWorker.js';
import { setMailSenderForTest, type OutgoingEmailPayload } from '../services/mailer.js';

describe('DSGVO-compliant CSV/XLSX student import workflow', () => {
  const sentEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    clearImportSessionsForTests();
    sentEmails.length = 0;
    setMailSenderForTest((p) => {
      sentEmails.push(p);
    });
    memDb.templates = [];
    memDb.favorites = [];
    memDb.rides = [];
    memDb.systemSettings.clear();
    memDb.users = [
      {
        id: INSTRUCTOR_ID,
        school_id: SCHOOL_ID,
        email: 'lehrer@alpha.de',
        password_hash: 'x',
        role: 'instructor',
        full_name: 'Max Fahrlehrer',
        short_code: 'MF',
        phone: null,
        instructor_id: null,
        primary_instructor_id: null,
        home_street: 'Stadtgraben 1',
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
        max_block_units: null,
        student_status: 'active',
        notes: null,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'active',
        activated_at: new Date(),
        invite_delivery_status: null,
        invite_delivery_error: null,
        invite_last_sent_at: null,
        reminder_emails_enabled: true,
        import_batch_id: null,
        geocoding_status: 'resolved',
        created_at: new Date(),
      },
      {
        id: EXISTING_STUDENT_ID,
        school_id: SCHOOL_ID,
        email: 'duplikat@beispiel.de',
        password_hash: null,
        role: 'student',
        full_name: 'Anna Altbestand',
        short_code: null,
        phone: null,
        instructor_id: INSTRUCTOR_ID,
        primary_instructor_id: INSTRUCTOR_ID,
        home_street: 'Marktplatz 2',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.881,
        home_lng: 12.574,
        default_branch_id: BRANCH_ID,
        license_class: 'B',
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
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
        max_block_units: 2,
        student_status: 'active',
        notes: null,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'pending_activation',
        activated_at: null,
        invite_delivery_status: 'not_sent',
        invite_delivery_error: null,
        invite_last_sent_at: null,
        reminder_emails_enabled: true,
        import_batch_id: null,
        geocoding_status: 'resolved',
        created_at: new Date(),
      },
    ];
  });

  afterEach(() => {
    setMailSenderForTest(null);
    clearImportSessionsForTests();
  });

  it('sends strictly synthetic column tokens (zero PII) to OpenRouter during AI column mapping', async () => {
    memDb.systemSettings.set('openrouter_api_key', {
      value_encrypted: encryptSecret('sk-or-test-key'),
    });
    memDb.systemSettings.set('openrouter_model', {
      value_text: 'deepseek/test-model',
    });

    const headers = ['Schüler', 'Mail', 'Mobil', 'Adresse', 'Klasse', 'Geleistete Fahrzeit'];
    const dataRows = [
      [
        'Maximilian Geheimgast',
        'maximilian.geheimgast@privatmail.de',
        '01798877665',
        'Lenaunebenweg 99, 94315 Straubing',
        'B197',
        '270',
      ],
    ];

    const profiles = buildSyntheticColumnProfiles(headers, dataRows);
    expect(profiles[1].syntheticPatterns).toEqual(['[EMAIL]']);
    expect(profiles[2].syntheticPatterns).toEqual(['[TELEFON]']);
    expect(profiles[3].syntheticPatterns).toEqual(['[VOLLADRESSE]']);
    expect(profiles[4].syntheticPatterns).toEqual(['[KLASSE: B197]']);
    expect(profiles[5].syntheticPatterns).toEqual(['[ZAHL_MINUTEN: 270]']);

    let capturedBody = '';
    const mockFetch = (async (_url: unknown, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  unit_mode: 'minutes',
                  columns: [
                    { column_index: 0, target_field: 'full_name', confidence: 0.99 },
                    { column_index: 1, target_field: 'email', confidence: 0.99 },
                    { column_index: 2, target_field: 'phone', confidence: 0.97 },
                    { column_index: 3, target_field: 'full_address', confidence: 0.95 },
                    { column_index: 4, target_field: 'license_class', confidence: 0.98 },
                    { column_index: 5, target_field: 'completed_regular_units', confidence: 0.94 },
                  ],
                }),
              },
            },
          ],
        }),
      } as Response;
    }) as typeof fetch;

    const aiRes = await suggestColumnMappingWithAi({
      headers,
      dataRows,
      fetchImpl: mockFetch,
    });

    expect(aiRes.privacyPreview.usedAi).toBe(true);
    expect(aiRes.privacyPreview.guaranteedNoPii).toBe(true);
    expect(aiRes.mappingConfig.unitMode).toBe('minutes');
    // Assert zero personal data leaked into the serialized outgoing request
    for (const secret of [
      'Maximilian',
      'Geheimgast',
      'maximilian.geheimgast@privatmail.de',
      '01798877665',
      'Lenaunebenweg',
      '94315',
      'Straubing',
    ]) {
      expect(capturedBody).not.toContain(secret);
    }
    expect(capturedBody).toContain('[EMAIL]');
    expect(capturedBody).toContain('[VOLLADRESSE]');

    // Verify PII leak guard aborts if real PII ever enters payload
    expect(() =>
      assertNoRealPiiInPayload('Prompt contains maximilian.geheimgast@privatmail.de', headers, dataRows),
    ).toThrow(/DSGVO-Schutzblockade/);
  });

  it('parses Windows-1252 CSV, converts minutes & B197 manual phase, handles duplicates/errors, avoids mail storm, reuses templates, geocodes, and rolls back', async () => {
    const app = await createApp();
    const token = signJwt({ sub: INSTRUCTOR_ID, role: 'instructor', email: 'lehrer@alpha.de' });

    // Windows-1252 CSV (with leading title row, "Nachname, Vorname", combined address, minutes, duplicate, invalid row, and CSV-injection string in notes)
    const winLines = [
      'Fahrschul-Bestandsliste Export 2026',
      'Name;E-Mail;Adresse;Klasse;Grundstunden (Min);Überland (Min);Notiz',
      '"Müller, Lukas";lukas.mueller@example.de;"Straße des Friedens 10, 94315 Straubing";Kl. B-197;270;90;=CMD|calc',
      'Anna Altbestand;duplikat@beispiel.de;"Marktplatz 2, 94315 Straubing";B;225;45;Update-Test',
      'Fehlerkind;ungueltige-mail;"Waldweg 1, 94315 Straubing";B;-45;0;=BAD',
    ].join('\r\n');

    // Encode Latin-1/Windows-1252 bytes accurately for ä/ö/ü/ß
    const latin1Map: Record<string, number> = { ü: 0xfc, Ü: 0xdc, ß: 0xdf, ä: 0xe4, ö: 0xf6 };
    const byteArr: number[] = [];
    for (const ch of winLines) {
      byteArr.push(latin1Map[ch] ?? ch.charCodeAt(0));
    }
    const csvBuffer = Buffer.from(byteArr);

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/upload',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/octet-stream',
        'x-import-filename': encodeURIComponent('export-alt.csv'),
      },
      payload: csvBuffer,
    });
    expect(uploadRes.statusCode).toBe(200);
    const uploaded = uploadRes.json();
    expect(uploaded.detectedEncoding).toBe('windows-1252');
    expect(uploaded.detectedDelimiter).toBe(';');
    expect(uploaded.detectedHeaderRowIndex).toBe(1);
    expect(uploaded.dataRowCount).toBe(3);

    const suggestRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/suggest-mapping',
      headers: { authorization: `Bearer ${token}` },
      payload: { sessionId: uploaded.sessionId, useAi: false },
    });
    expect(suggestRes.statusCode).toBe(200);
    const suggested = suggestRes.json();
    expect(suggested.mappingConfig.unitMode).toBe('minutes');

    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sessionId: uploaded.sessionId,
        mappingConfig: suggested.mappingConfig,
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json();
    expect(preview.summary).toEqual({
      totalRows: 3,
      readyCount: 1,
      duplicateCount: 1,
      errorCount: 1,
    });

    // Lukas Müller has 270 min -> 6 units (45 min) -> B197 immediately assigns manual Golf!
    const lukasRow = preview.rows[0];
    expect(lukasRow.normalized.fullName).toBe('Lukas Müller');
    expect(lukasRow.normalized.homeStreet).toBe('Straße des Friedens 10');
    expect(lukasRow.normalized.homePostalCode).toBe('94315');
    expect(lukasRow.normalized.homeCity).toBe('Straubing');
    expect(lukasRow.normalized.licenseClass).toBe('B197');
    expect(lukasRow.normalized.completedRegularUnits).toBe(6);
    expect(lukasRow.normalized.b197ManualActive).toBe(true);
    expect(lukasRow.normalized.resolvedNextVehicleLabel).toBe('SR-RP 828');

    // Execute import WITHOUT invite emails (no mail storm) + save template
    const execRes = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/execute',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sessionId: uploaded.sessionId,
        mappingConfig: suggested.mappingConfig,
        duplicateStrategy: 'skip',
        sendInviteEmails: false,
        addToFavorites: true,
        saveTemplateName: 'Altdaten-Export Standard',
      },
    });
    expect(execRes.statusCode).toBe(200);
    const executed = execRes.json();
    expect(executed.summary.createdCount).toBe(1);
    expect(executed.summary.skippedCount).toBe(1);
    expect(executed.summary.errorCount).toBe(1);
    expect(executed.summary.invitesQueuedOrSent).toBe(0);
    expect(sentEmails).toHaveLength(0);
    expect(executed.templateSaved.name).toBe('Altdaten-Export Standard');
    // CSV-injection prefix escaped in error CSV
    expect(executed.errorCsv).toContain("'=BAD");
    expect(executed.errorCsv).toContain('ungueltige-mail');

    // Session is purged immediately after execute
    const afterPurge = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sessionId: uploaded.sessionId,
        mappingConfig: suggested.mappingConfig,
      },
    });
    expect(afterPurge.statusCode).toBe(404);

    // Background geocoding processes pending Lukas row
    const geoRes = await processPendingStudentGeocodingBatch({
      delayMs: 0,
      geocoder: async () => ({ lat: 48.885, lng: 12.579 }),
    });
    expect(geoRes.resolved).toBe(1);
    const savedLukas = memDb.users.find((u) => u.email === 'lukas.mueller@example.de');
    expect(savedLukas?.geocoding_status).toBe('resolved');
    expect(savedLukas?.home_lat).toBe(48.885);

    // Second import reuses saved template (without AI) and updates existing student's hours
    const secondCsv = 'Name;E-Mail;Adresse;Klasse;Grundstunden (Min);Überland (Min)\nAnna Altbestand;duplikat@beispiel.de;Marktplatz 2, 94315 Straubing;B;225;135';
    const up2 = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/upload',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/octet-stream',
        'x-import-filename': 'update.csv',
      },
      payload: Buffer.from(secondCsv, 'utf8'),
    });
    expect(up2.statusCode).toBe(200);
    const sug2 = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/suggest-mapping',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sessionId: up2.json().sessionId,
        useAi: false,
        templateId: executed.templateSaved.id,
      },
    });
    expect(sug2.statusCode).toBe(200);
    expect(sug2.json().privacyPreview.usedAi).toBe(false);
    expect(sug2.json().privacyPreview.model).toContain('Altdaten-Export Standard');

    const exec2 = await app.inject({
      method: 'POST',
      url: '/api/instructor/students/import/execute',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sessionId: up2.json().sessionId,
        mappingConfig: sug2.json().mappingConfig,
        duplicateStrategy: 'update_existing',
        sendInviteEmails: false,
        addToFavorites: false,
      },
    });
    expect(exec2.statusCode).toBe(200);
    expect(exec2.json().summary.updatedCount).toBe(1);
    const updatedAnna = memDb.users.find((u) => u.id === EXISTING_STUDENT_ID);
    expect(updatedAnna?.completed_regular_units).toBe(5);
    expect(updatedAnna?.completed_overland_units).toBe(3);

    // Rollback check: blocked with 409 when a ride exists, succeeds after ride removed
    memDb.rides.push({ id: randomUUID(), student_id: savedLukas!.id });
    const rbBlocked = await app.inject({
      method: 'DELETE',
      url: `/api/instructor/students/import/batches/${executed.importBatchId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(rbBlocked.statusCode).toBe(409);

    memDb.rides = [];
    const rbOk = await app.inject({
      method: 'DELETE',
      url: `/api/instructor/students/import/batches/${executed.importBatchId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(rbOk.statusCode).toBe(200);
    expect(rbOk.json().deletedCount).toBe(1);
    expect(memDb.users.find((u) => u.email === 'lukas.mueller@example.de')).toBeUndefined();

    await app.close();
  });
});
