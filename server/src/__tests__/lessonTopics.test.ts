import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-lesson-topics-test!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-lesson-topics-test!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface TestUser {
  id: string;
  school_id: string;
  email: string | null;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  short_code?: string | null;
  phone?: string | null;
  instructor_id: string | null;
  primary_instructor_id?: string | null;
  home_street: string;
  home_postal_code: string;
  home_city: string;
  home_lat: number | null;
  home_lng: number | null;
  default_branch_id?: string | null;
  license_class: 'B' | 'B197' | 'B78' | 'BE' | 'A' | 'A2' | 'A1' | 'AM';
  completed_lessons_count?: number;
  completed_regular_units?: number;
  completed_overland_units?: number;
  completed_highway_units?: number;
  completed_night_units?: number;
  completed_special_units?: number;
  b197_switch_at_lesson?: number | null;
  vehicle_override_id?: string | null;
  secondary_vehicle_override_id?: string | null;
  transmission_override?: null;
  desired_lessons_per_week?: number;
  lesson_duration_min?: number;
  student_status?: 'active' | 'paused' | 'completed';
  notes?: string | null;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  account_status?: 'pending_activation' | 'active' | 'disabled';
  reminder_emails_enabled?: boolean;
  reminders_master_enabled?: boolean;
  reminder_offset_hours?: number;
  notify_on_student_cancel?: boolean;
  min_cancel_notice_hours?: number;
  notify_student_on_lesson_created?: boolean;
  created_at?: Date;
  updated_at?: Date;
}

interface TestRide {
  id: string;
  school_id: string;
  instructor_id: string;
  created_by_user_id: string | null;
  student_id: string;
  branch_id: string | null;
  vehicle_id: string | null;
  secondary_vehicle_id: string | null;
  transmission: 'manual' | 'automatic' | 'mixed' | 'none';
  category: 'regular' | 'overland' | 'highway' | 'night' | 'special_class';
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
  status: 'draft' | 'confirmed' | 'locked' | 'completed' | 'cancelled';
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  ai_note: string | null;
  source: 'manual' | 'ai';
}

interface TestTopicTemplate {
  id: string;
  school_id: string;
  category: 'regular' | 'overland' | 'highway' | 'night' | 'special_class';
  title: string;
  sort_order: number;
  created_at: Date;
}

const SCHOOL_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const OTHER_SCHOOL_ID = 'bbbbbbbb-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const INSTRUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const DISPATCHER_ID = '33333333-3333-4333-8333-333333333333';
const STUDENT_ID = '44444444-4444-4444-8444-444444444444';
const VEHICLE_ID = '55555555-5555-4555-8555-555555555555';
const RIDE_CONFIRMED_ID = '66666666-6666-4666-8666-666666666666';
const RIDE_COMPLETED_ID = '77777777-7777-4777-8777-777777777777';
const OTHER_SCHOOL_RIDE_ID = '88888888-8888-4888-8888-888888888888';

const memDb = {
  users: [] as TestUser[],
  rides: [] as TestRide[],
  templates: [] as TestTopicTemplate[],
};

function runMockQuery(
  rawSql: string,
  params: unknown[] = [],
): { rows: Record<string, unknown>[]; rowCount: number } {
  const sql = rawSql.replace(/\s+/g, ' ').trim();

  if (sql === 'SELECT 1' || sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT id, email, role, full_name, instructor_id, license_class, is_active')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: u.school_id === SCHOOL_ID ? 'Fahrschule Alpha' : 'Andere' }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql === 'SELECT id, school_id, role, is_active FROM users WHERE id = $1') {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
  }

  if (
    sql.startsWith(
      "SELECT id FROM users WHERE school_id = $1 AND role IN ('school_admin', 'instructor') AND is_active = TRUE",
    )
  ) {
    const inst = memDb.users.find(
      (u) =>
        u.school_id === String(params[0]) &&
        (u.role === 'school_admin' || u.role === 'instructor') &&
        u.is_active,
    );
    return { rows: inst ? [{ id: inst.id }] : [], rowCount: inst ? 1 : 0 };
  }

  if (sql.includes("FROM users WHERE id = $1 AND role IN ('instructor', 'school_admin')")) {
    const u = memDb.users.find(
      (x) =>
        x.id === String(params[0]) &&
        (x.role === 'instructor' || x.role === 'school_admin'),
    );
    return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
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

  if (sql.includes("WHERE (u.school_id = $1") && sql.includes("u.role = 'student'")) {
    const list = memDb.users
      .filter((u) => u.school_id === String(params[0]) && u.role === 'student')
      .map((u) => ({ ...u, is_favorite: true }));
    return { rows: list, rowCount: list.length };
  }

  if (sql.includes("FROM users u") && sql.includes("WHERE u.id = $1 AND u.role = 'student'")) {
    const stu = memDb.users.find((u) => u.id === String(params[0]) && u.role === 'student');
    if (!stu) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === (stu.primary_instructor_id ?? stu.instructor_id));
    return {
      rows: [
        {
          ...stu,
          instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
          created_at: stu.created_at ?? new Date(),
          updated_at: stu.updated_at ?? new Date(),
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.startsWith('SELECT id, name, address, dpa_accepted_at, dpa_version, created_at FROM driving_schools') ||
    sql.startsWith('SELECT * FROM work_rules') ||
    sql.startsWith('SELECT * FROM branches') ||
    sql.startsWith('SELECT * FROM blocked_periods') ||
    sql.startsWith('SELECT * FROM student_availabilities') ||
    sql.startsWith('SELECT student_id FROM instructor_student_favorites') ||
    sql.includes('FROM instructor_student_favorites') ||
    sql.startsWith('SELECT DISTINCT ON (student_id)') ||
    sql.includes('FROM legal_documents') ||
    sql.includes('FROM user_consents') ||
    sql.startsWith('INSERT INTO security_audit_logs') ||
    sql.startsWith('UPDATE notification_jobs') ||
    sql.startsWith('SELECT pg_advisory_xact_lock')
  ) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.startsWith('SELECT v.*, def_inst.full_name AS default_instructor_name FROM vehicles v')) {
    return {
      rows: [
        {
          id: VEHICLE_ID,
          school_id: SCHOOL_ID,
          instructor_id: INSTRUCTOR_ID,
          default_instructor_id: INSTRUCTOR_ID,
          default_instructor_name: 'Max Fahrlehrer',
          code: 'SR-RP 10',
          label: 'Golf 8',
          vehicle_type: 'car_manual',
          transmission: 'manual',
          compatible_classes: ['B', 'B197'],
          home_location: '',
          home_branch_id: null,
          used_privately: false,
          is_default_for_transmission: true,
          is_active: true,
          color: '#0f766e',
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.includes('FROM lesson_topic_templates') && sql.startsWith('SELECT')) {
    const schoolId = String(params[0]);
    const rows = memDb.templates
      .filter((t) => t.school_id === schoolId)
      .slice()
      .sort((a, b) => a.category.localeCompare(b.category) || a.sort_order - b.sort_order)
      .map((t) => ({ ...t }));
    return { rows, rowCount: rows.length };
  }

  if (sql.startsWith('INSERT INTO lesson_topic_templates')) {
    const row: TestTopicTemplate = {
      id: randomUUID(),
      school_id: String(params[0]),
      category: params[1] as TestTopicTemplate['category'],
      title: String(params[2]),
      sort_order: Number(params[3]),
      created_at: new Date(),
    };
    memDb.templates.push(row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (sql.startsWith('UPDATE lesson_topic_templates SET sort_order = $1')) {
    const sortOrder = Number(params[0]);
    const id = String(params[1]);
    const schoolId = String(params[2]);
    const category = String(params[3]);
    const hit = memDb.templates.find(
      (t) => t.id === id && t.school_id === schoolId && t.category === category,
    );
    if (hit) hit.sort_order = sortOrder;
    return { rows: [], rowCount: hit ? 1 : 0 };
  }

  if (sql.startsWith('UPDATE lesson_topic_templates SET category = COALESCE($1, category)')) {
    const nextCat = (params[0] as TestTopicTemplate['category'] | null) ?? null;
    const nextTitle = (params[1] as string | null) ?? null;
    const nextOrder = (params[2] as number | null) ?? null;
    const id = String(params[3]);
    const schoolId = String(params[4]);
    const hit = memDb.templates.find((t) => t.id === id && t.school_id === schoolId);
    if (!hit) return { rows: [], rowCount: 0 };
    if (nextCat !== null) hit.category = nextCat;
    if (nextTitle !== null) hit.title = nextTitle;
    if (nextOrder !== null) hit.sort_order = nextOrder;
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM lesson_topic_templates WHERE id = $1 AND school_id = $2')) {
    const before = memDb.templates.length;
    memDb.templates = memDb.templates.filter(
      (t) => !(t.id === String(params[0]) && t.school_id === String(params[1])),
    );
    return { rows: [], rowCount: before - memDb.templates.length };
  }

  if (sql.startsWith('UPDATE planned_rides SET lesson_topic = CASE WHEN $1::boolean THEN $2')) {
    const hasTopic = Boolean(params[0]);
    const cleanTopic = (params[1] as string | null) ?? null;
    const hasNotes = Boolean(params[2]);
    const cleanNotes = (params[3] as string | null) ?? null;
    const rideId = String(params[4]);
    const scopeId = String(params[5]);
    const hit = memDb.rides.find(
      (r) => r.id === rideId && (r.school_id === scopeId || r.instructor_id === scopeId),
    );
    if (!hit) return { rows: [], rowCount: 0 };
    if (hasTopic) hit.lesson_topic = cleanTopic;
    if (hasNotes) hit.internal_notes = cleanNotes;
    return { rows: [{ id: hit.id }], rowCount: 1 };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.student_id = $1')) {
    const rows = memDb.rides
      .filter((r) => r.student_id === String(params[0]))
      .map((r) => ({
        ...r,
        vehicle_code: 'SR-RP 10',
        vehicle_label: 'Golf 8',
        secondary_vehicle_code: null,
        branch_name: null,
        instructor_name: 'Max Fahrlehrer',
      }));
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE (pr.school_id = $1')) {
    const rows = memDb.rides
      .filter((r) => r.school_id === String(params[0]))
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        return {
          ...r,
          vehicle_code: 'SR-RP 10',
          vehicle_label: 'Golf 8',
          secondary_vehicle_code: null,
          secondary_vehicle_label: null,
          instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
          created_by_name: inst?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides pr') && sql.includes('WHERE pr.instructor_id = $1')) {
    const rows = memDb.rides
      .filter((r) => r.instructor_id === String(params[0]))
      .map((r) => {
        const inst = memDb.users.find((u) => u.id === r.instructor_id);
        return {
          ...r,
          vehicle_code: 'SR-RP 10',
          vehicle_label: 'Golf 8',
          secondary_vehicle_code: null,
          secondary_vehicle_label: null,
          instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
          created_by_name: inst?.full_name ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (sql.includes('FROM planned_rides r') && sql.includes('i.reminders_master_enabled')) {
    return { rows: [], rowCount: 0 };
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
import { createAnonymizationSession } from '../services/anonymizer.js';
import { signJwt } from '../services/crypto.js';
import { buildSingleLessonIcs } from '../services/icsBuilder.js';
import { generateLocalHeuristicPlan } from '../services/localOptimizer.js';
import { sendRideCreatedEmail, setMailSenderForTest, type OutgoingEmailPayload } from '../services/mailer.js';
import { DEFAULT_AI_PLANNING_OPTIONS } from '../services/trainingRules.js';
import type { BranchDto, StudentDto, VehicleDto, WorkRulesDto } from '../types.js';

describe('Lesson topics, strict internal notes separation & topic templates', () => {
  const sentEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    sentEmails.length = 0;
    setMailSenderForTest((payload) => {
      sentEmails.push(payload);
    });
    memDb.templates = [];
    memDb.users = [
      {
        id: ADMIN_ID,
        school_id: SCHOOL_ID,
        email: 'admin@alpha.de',
        role: 'school_admin',
        full_name: 'Chef Alpha',
        instructor_id: null,
        home_street: '',
        home_postal_code: '',
        home_city: '',
        home_lat: null,
        home_lng: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: INSTRUCTOR_ID,
        school_id: SCHOOL_ID,
        email: 'lehrer@alpha.de',
        role: 'instructor',
        full_name: 'Max Fahrlehrer',
        instructor_id: null,
        home_street: 'Stadtgraben 1',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.881,
        home_lng: 12.573,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: DISPATCHER_ID,
        school_id: SCHOOL_ID,
        email: 'buero@alpha.de',
        role: 'dispatcher',
        full_name: 'Büro Zuteilung',
        instructor_id: null,
        home_street: '',
        home_postal_code: '',
        home_city: '',
        home_lat: null,
        home_lng: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
      },
      {
        id: STUDENT_ID,
        school_id: SCHOOL_ID,
        email: 'lena@student.de',
        role: 'student',
        full_name: 'Lena Schülerin',
        instructor_id: INSTRUCTOR_ID,
        primary_instructor_id: INSTRUCTOR_ID,
        home_street: 'Bahnhofstraße 5',
        home_postal_code: '94315',
        home_city: 'Straubing',
        home_lat: 48.882,
        home_lng: 12.576,
        license_class: 'B197',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        account_status: 'active',
        reminder_emails_enabled: true,
      },
    ];
    memDb.rides = [
      {
        id: RIDE_CONFIRMED_ID,
        school_id: SCHOOL_ID,
        instructor_id: INSTRUCTOR_ID,
        created_by_user_id: INSTRUCTOR_ID,
        student_id: STUDENT_ID,
        branch_id: null,
        vehicle_id: VEHICLE_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'highway',
        lesson_topic: 'Autobahn – Einfädeln & Spurwechsel',
        internal_notes: 'SECRET_INTERN_PRUEFUNGSANGST_HINWEIS',
        lesson_date: '2026-12-15',
        start_time: '14:00',
        end_time: '15:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Bahnhofstraße 5, 94315 Straubing',
        pickup_lat: null,
        pickup_lng: null,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Bahnhofstraße 5, 94315 Straubing',
        dropoff_lat: null,
        dropoff_lng: null,
        estimated_deadhead_min: 5,
        estimated_deadhead_km: 3,
        status: 'confirmed',
        cancellation_reason: null,
        cancelled_at: null,
        ai_note: 'SECRET_AI_INTERNAL_NOTE',
        source: 'manual',
      },
      {
        id: RIDE_COMPLETED_ID,
        school_id: SCHOOL_ID,
        instructor_id: INSTRUCTOR_ID,
        created_by_user_id: INSTRUCTOR_ID,
        student_id: STUDENT_ID,
        branch_id: null,
        vehicle_id: VEHICLE_ID,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'overland',
        lesson_topic: 'Überlandfahrt',
        internal_notes: 'SECRET_ALT_INTERN',
        lesson_date: '2026-12-01',
        start_time: '10:00',
        end_time: '11:30',
        duration_min: 90,
        pickup_type: 'home',
        pickup_label: 'Wohnort',
        pickup_address: 'Bahnhofstraße 5, 94315 Straubing',
        pickup_lat: null,
        pickup_lng: null,
        dropoff_type: 'home',
        dropoff_label: 'Wohnort',
        dropoff_address: 'Bahnhofstraße 5, 94315 Straubing',
        dropoff_lat: null,
        dropoff_lng: null,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'completed',
        cancellation_reason: null,
        cancelled_at: null,
        ai_note: null,
        source: 'ai',
      },
      {
        id: OTHER_SCHOOL_RIDE_ID,
        school_id: OTHER_SCHOOL_ID,
        instructor_id: OTHER_SCHOOL_ID,
        created_by_user_id: OTHER_SCHOOL_ID,
        student_id: randomUUID(),
        branch_id: null,
        vehicle_id: null,
        secondary_vehicle_id: null,
        transmission: 'manual',
        category: 'regular',
        lesson_topic: 'Fremdschule',
        internal_notes: 'Fremd-Intern',
        lesson_date: '2026-12-16',
        start_time: '09:00',
        end_time: '09:45',
        duration_min: 45,
        pickup_type: 'home',
        pickup_label: 'A',
        pickup_address: 'A',
        pickup_lat: null,
        pickup_lng: null,
        dropoff_type: 'home',
        dropoff_label: 'A',
        dropoff_address: 'A',
        dropoff_lat: null,
        dropoff_lng: null,
        estimated_deadhead_min: 0,
        estimated_deadhead_km: 0,
        status: 'confirmed',
        cancellation_reason: null,
        cancelled_at: null,
        ai_note: null,
        source: 'manual',
      },
    ];
  });

  afterEach(() => {
    setMailSenderForTest(null);
  });

  it('allows staff (instructor, dispatcher, school_admin) to PATCH lessonTopic & internalNotes even on completed rides and blocks students/cross-tenant', async () => {
    const app = await createApp();
    const instructorToken = signJwt({ sub: INSTRUCTOR_ID, role: 'instructor', email: 'lehrer@alpha.de' });
    const dispatcherToken = signJwt({ sub: DISPATCHER_ID, role: 'dispatcher', email: 'buero@alpha.de' });
    const studentToken = signJwt({ sub: STUDENT_ID, role: 'student', email: 'lena@student.de' });

    // Edit completed ride post-completion via PATCH /api/rides/:id
    const resCompleted = await app.inject({
      method: 'PATCH',
      url: `/api/rides/${RIDE_COMPLETED_ID}`,
      headers: { authorization: `Bearer ${instructorToken}` },
      payload: {
        lessonTopic: 'Überland – Kurventechnik & Überholen nachgetragen',
        internalNotes: 'Nachbesprechung erfolgreich abgeschlossen',
      },
    });
    expect(resCompleted.statusCode).toBe(200);
    expect(resCompleted.json().lesson.lessonTopic).toBe(
      'Überland – Kurventechnik & Überholen nachgetragen',
    );
    expect(resCompleted.json().lesson.internalNotes).toBe(
      'Nachbesprechung erfolgreich abgeschlossen',
    );

    // Dispatcher edits confirmed ride topic only via alias PATCH /api/instructor/lessons/:id, keeping internalNotes intact
    const resDispatcher = await app.inject({
      method: 'PATCH',
      url: `/api/instructor/lessons/${RIDE_CONFIRMED_ID}`,
      headers: { authorization: `Bearer ${dispatcherToken}` },
      payload: { lessonTopic: 'Autobahn – Richtgeschwindigkeit 130' },
    });
    expect(resDispatcher.statusCode).toBe(200);
    expect(resDispatcher.json().lesson.lessonTopic).toBe('Autobahn – Richtgeschwindigkeit 130');
    expect(resDispatcher.json().lesson.internalNotes).toBe('SECRET_INTERN_PRUEFUNGSANGST_HINWEIS');

    // Validation & cross-school / student permission checks
    const resEmpty = await app.inject({
      method: 'PATCH',
      url: `/api/rides/${RIDE_CONFIRMED_ID}`,
      headers: { authorization: `Bearer ${instructorToken}` },
      payload: {},
    });
    expect(resEmpty.statusCode).toBe(400);

    const resOther = await app.inject({
      method: 'PATCH',
      url: `/api/rides/${OTHER_SCHOOL_RIDE_ID}`,
      headers: { authorization: `Bearer ${instructorToken}` },
      payload: { lessonTopic: 'Hacked' },
    });
    expect(resOther.statusCode).toBe(404);

    const resStudent = await app.inject({
      method: 'PATCH',
      url: `/api/rides/${RIDE_CONFIRMED_ID}`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { lessonTopic: 'Self edit' },
    });
    expect(resStudent.statusCode).toBe(403);

    await app.close();
  });

  it('never leaks internalNotes or aiNote in student rides, lessons, data-export, emails, or ICS calendars', async () => {
    const app = await createApp();
    const studentToken = signJwt({ sub: STUDENT_ID, role: 'student', email: 'lena@student.de' });

    const ridesRes = await app.inject({
      method: 'GET',
      url: '/api/student/rides',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(ridesRes.statusCode).toBe(200);
    const ridesBody = ridesRes.json();
    expect(ridesBody.rides).toHaveLength(2);
    expect(ridesBody.rides[0].lessonTopic).toBe('Autobahn – Einfädeln & Spurwechsel');
    expect(ridesRes.body).not.toContain('SECRET_INTERN_PRUEFUNGSANGST_HINWEIS');
    expect(ridesRes.body).not.toContain('SECRET_AI_INTERNAL_NOTE');
    expect(ridesRes.body).not.toContain('internalNotes');
    expect(ridesRes.body).not.toContain('internal_notes');

    const lessonsRes = await app.inject({
      method: 'GET',
      url: '/api/student/lessons',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(lessonsRes.statusCode).toBe(200);
    expect(lessonsRes.body).toContain('Autobahn – Einfädeln & Spurwechsel');
    expect(lessonsRes.body).not.toContain('SECRET_INTERN_PRUEFUNGSANGST_HINWEIS');

    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/student/data-export',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.body).toContain('Autobahn – Einfädeln & Spurwechsel');
    expect(exportRes.body).not.toContain('SECRET_INTERN_PRUEFUNGSANGST_HINWEIS');
    expect(exportRes.body).not.toContain('SECRET_AI_INTERNAL_NOTE');
    expect(exportRes.body).not.toContain('internalNotes');

    const ics = buildSingleLessonIcs({
      lessonId: RIDE_CONFIRMED_ID,
      lessonDate: '2026-12-15',
      startTime: '14:00',
      endTime: '15:30',
      durationMin: 90,
      categoryLabel: 'Autobahnfahrt',
      lessonTopic: 'Autobahn – Einfädeln & Spurwechsel',
      vehicleLabel: 'SR-RP 10 (Golf 8)',
      studentName: 'Lena Schülerin',
      instructorName: 'Max Fahrlehrer',
      pickupLabel: 'Wohnort',
      pickupAddress: 'Bahnhofstraße 5, 94315 Straubing',
      dropoffLabel: 'Wohnort',
      dropoffAddress: 'Bahnhofstraße 5, 94315 Straubing',
    });
    expect(ics.content).toContain('Autobahn');
    expect(ics.content).not.toContain('SECRET_INTERN');

    await sendRideCreatedEmail({
      to: 'lena@student.de',
      studentId: STUDENT_ID,
      lessonId: RIDE_CONFIRMED_ID,
      studentName: 'Lena Schülerin',
      instructorName: 'Max Fahrlehrer',
      lessonDate: '2026-12-15',
      dateLabel: 'Di., 15.12.2026',
      startTime: '14:00',
      endTime: '15:30',
      durationMin: 90,
      categoryLabel: 'Autobahnfahrt',
      lessonTopic: 'Autobahn – Einfädeln & Spurwechsel',
      vehicleLabel: 'SR-RP 10 (Golf 8)',
      pickupLabel: 'Wohnort',
      pickupAddress: 'Bahnhofstraße 5, 94315 Straubing',
      dropoffLabel: 'Wohnort',
      dropoffAddress: 'Bahnhofstraße 5, 94315 Straubing',
      unsubscribeToken: 'unsub-123',
      config: {
        source: 'env',
        configured: true,
        host: 'smtp.example.org',
        port: 587,
        secure: 'starttls',
        user: 'u',
        password: 'p',
        hasPassword: true,
        fromName: 'Fahrschulen RoutePilot',
        fromEmail: 'noreply@example.org',
        verificationTtlMinutes: 60,
        blockDisposableEmails: true,
        allowedEmailDomains: '',
        requireAdminApproval: false,
        updatedAt: null,
      },
    });
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].text).toContain('Thema: Autobahn – Einfädeln & Spurwechsel');
    expect(sentEmails[0].html).toContain('Autobahn – Einfädeln &amp; Spurwechsel');
    expect(sentEmails[0].attachments?.[0]?.content).toContain('Thema: Autobahn');

    await app.close();
  });

  it('manages custom per-school topic templates (CRUD + reorder) with instructor/school_admin write guard and dispatcher read-only access', async () => {
    const app = await createApp();
    const adminToken = signJwt({ sub: ADMIN_ID, role: 'school_admin', email: 'admin@alpha.de' });
    const dispatcherToken = signJwt({ sub: DISPATCHER_ID, role: 'dispatcher', email: 'buero@alpha.de' });

    const create1 = await app.inject({
      method: 'POST',
      url: '/api/instructor/topic-templates',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { category: 'overland', title: 'B20 Richtung Cham' },
    });
    expect(create1.statusCode).toBe(201);
    const id1 = create1.json().topicTemplates[0].id as string;

    const create2 = await app.inject({
      method: 'POST',
      url: '/api/instructor/topic-templates',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { category: 'overland', title: 'B8 Donautal' },
    });
    expect(create2.statusCode).toBe(201);
    const id2 = create2.json().topicTemplates[1].id as string;

    // Dispatcher can read via /api/instructor/topic-templates & /api/instructor/workspace, but receives 403 on write
    const dispList = await app.inject({
      method: 'GET',
      url: '/api/instructor/topic-templates',
      headers: { authorization: `Bearer ${dispatcherToken}` },
    });
    expect(dispList.statusCode).toBe(200);
    expect(dispList.json().topicTemplates).toHaveLength(2);

    const dispForbidden = await app.inject({
      method: 'POST',
      url: '/api/instructor/topic-templates',
      headers: { authorization: `Bearer ${dispatcherToken}` },
      payload: { category: 'overland', title: 'Verboten' },
    });
    expect(dispForbidden.statusCode).toBe(403);

    // Reorder templates [id2, id1]
    const reordered = await app.inject({
      method: 'PUT',
      url: '/api/instructor/topic-templates/reorder',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { category: 'overland', orderedIds: [id2, id1] },
    });
    expect(reordered.statusCode).toBe(200);
    expect(reordered.json().topicTemplates.map((t: TestTopicTemplate) => t.title)).toEqual([
      'B8 Donautal',
      'B20 Richtung Cham',
    ]);

    // Update & delete
    const updated = await app.inject({
      method: 'PUT',
      url: `/api/instructor/topic-templates/${id2}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { title: 'B8 Richtung Regensburg' },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().topicTemplates[0].title).toBe('B8 Richtung Regensburg');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/instructor/topic-templates/${id1}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().topicTemplates).toHaveLength(1);

    await app.close();
  });

  it('prefills default lessonTopic for AI-planned special rides and keeps regular rides empty', () => {
    const branches: BranchDto[] = [
      {
        id: 'br-1',
        instructorId: INSTRUCTOR_ID,
        name: 'Zentrum',
        street: 'Stadtgraben 1',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.881,
        lng: 12.573,
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      },
    ];
    const vehicles: VehicleDto[] = [
      {
        id: VEHICLE_ID,
        instructorId: INSTRUCTOR_ID,
        code: 'SR-RP 10',
        label: 'Golf 8',
        vehicleType: 'car_manual',
        transmission: 'manual',
        compatibleClasses: ['B'],
        homeLocation: '',
        homeBranchId: 'br-1',
        usedPrivately: false,
        isDefaultForTransmission: true,
        isActive: true,
        color: '#0f766e',
      },
    ];
    const workRules: WorkRulesDto = {
      instructorId: INSTRUCTOR_ID,
      activeDays: [1, 2, 3, 4, 5],
      daySchedules: {
        mon: { enabled: true, start: '08:00', end: '18:00' },
        tue: { enabled: true, start: '08:00', end: '18:00' },
        wed: { enabled: true, start: '08:00', end: '18:00' },
        thu: { enabled: true, start: '08:00', end: '18:00' },
        fri: { enabled: true, start: '08:00', end: '18:00' },
        sat: { enabled: false, start: '09:00', end: '14:00' },
        sun: { enabled: false, start: '09:00', end: '14:00' },
      },
      startTime: '08:00',
      endTime: '18:00',
      bufferMinutes: 10,
      vehicleSwitchBufferMinutes: 20,
      defaultLessonDurationMin: 45,
      federalState: 'BY',
      b197ManualFromLesson: 5,
      b197ManualLessonCount: 10,
      routingSettings: {
        enableExternalRouting: false,
        osrmBaseUrl: 'https://router.project-osrm.org',
        geocodingMode: 'address',
      },
    };
    const makeStu = (id: string): StudentDto => ({
      id,
      instructorId: INSTRUCTOR_ID,
      email: null,
      hasLogin: false,
      fullName: `Schüler ${id}`,
      shortCode: id,
      phone: null,
      homeStreet: 'Bahnhofstraße 5',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat: 48.882,
      homeLng: 12.576,
      defaultBranchId: 'br-1',
      licenseClass: 'B',
      completedLessonsCount: 0,
      completedRegularUnits: 0,
      completedOverlandUnits: 0,
      completedHighwayUnits: 0,
      completedNightUnits: 0,
      completedSpecialUnits: 0,
      b197SwitchAtLesson: null,
      vehicleOverrideId: null,
      secondaryVehicleOverrideId: null,
      transmissionOverride: null,
      desiredLessonsPerWeek: 2,
      lessonDurationMin: 45,
      studentStatus: 'active',
      notes: '',
      availabilities: [
        {
          id: `${id}-av`,
          studentId: id,
          dayOfWeek: 2,
          specificDate: null,
          startTime: '09:00',
          endTime: '17:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
      nextLessonVehicle: {
        vehicleId: VEHICLE_ID,
        vehicleCode: 'SR-RP 10',
        vehicleLabel: 'Golf 8',
        secondaryVehicleId: null,
        secondaryVehicleCode: null,
        secondaryVehicleLabel: null,
        transmission: 'manual',
        reason: 'Standard',
        upcomingLessonNumber: 1,
      },
      requiredSpecialUnits: {
        overland: 5,
        highway: 4,
        night: 3,
        specialClass: 0,
      },
      isActive: true,
    });

    const s1 = makeStu('s1');
    const session = createAnonymizationSession({
      branches,
      vehicles,
      students: [s1],
      lockedLessons: [],
      workRules,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
    });
    const overlandPlan = generateLocalHeuristicPlan({
      instructorId: INSTRUCTOR_ID,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches,
      vehicles,
      students: [s1],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        ...DEFAULT_AI_PLANNING_OPTIONS,
        enabledCategories: ['overland'],
        considerDarknessForNightRides: false,
      },
      session,
    });
    expect(overlandPlan.lessons.length).toBeGreaterThanOrEqual(1);
    expect(overlandPlan.lessons[0].category).toBe('overland');
    expect(overlandPlan.lessons[0].lessonTopic).toBe('Überlandfahrt');

    const regularPlan = generateLocalHeuristicPlan({
      instructorId: INSTRUCTOR_ID,
      rangeStart: '2026-12-15',
      rangeEnd: '2026-12-15',
      branches,
      vehicles,
      students: [s1],
      workRules,
      blockedPeriods: [],
      lockedLessons: [],
      planningOptions: {
        ...DEFAULT_AI_PLANNING_OPTIONS,
        enabledCategories: ['regular'],
        considerDarknessForNightRides: false,
      },
      session,
    });
    expect(regularPlan.lessons.length).toBeGreaterThanOrEqual(1);
    expect(regularPlan.lessons[0].category).toBe('regular');
    expect(regularPlan.lessons[0].lessonTopic).toBeNull();
  });
});
