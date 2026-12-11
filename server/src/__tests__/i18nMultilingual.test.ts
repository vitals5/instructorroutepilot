import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupportedLanguage } from '../types.js';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-m4-i18n-backend!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-m4-i18n-backend!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

interface MemUser {
  id: string;
  school_id: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  phone: string | null;
  instructor_id: string | null;
  primary_instructor_id: string | null;
  license_class: 'B' | 'B197';
  desired_lessons_per_week: number;
  lesson_duration_min: number;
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
  student_status: string;
  account_status: 'active';
  reminder_emails_enabled: boolean;
  open_for_short_notice: boolean;
  availability_reminder_opt_in: boolean;
  allow_ride_buddy: boolean;
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  preferred_language: SupportedLanguage;
  home_street: string;
  home_postal_code: string;
  home_city: string;
}

const SCHOOL_ID = 'aaaa1111-1111-4111-8111-111111111111';
const INSTRUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const STUDENT_ID = '55555555-5555-4555-8555-555555555555';

const memDb = {
  users: [] as MemUser[],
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
    sql.startsWith('INSERT INTO security_audit_logs')
  ) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  if (sql.includes('(SELECT name FROM driving_schools WHERE id = users.school_id)')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ ...u, school_name: 'Fahrschule RoutePilot Test', session_version: 1 }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('SELECT onboarding_completed_at FROM users WHERE id = $1')) {
    return { rows: [{ onboarding_completed_at: null }], rowCount: 1 };
  }

  if (sql.startsWith('SELECT preferred_language FROM users WHERE id = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ preferred_language: u.preferred_language }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('UPDATE users SET preferred_language = $1')) {
    const lang = String(params[0]) as SupportedLanguage;
    const userId = String(params[1]);
    const u = memDb.users.find((x) => x.id === userId);
    if (u) {
      u.preferred_language = lang;
    }
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.includes('FROM users u LEFT JOIN driving_schools ds ON ds.id = u.school_id') && sql.includes("u.role = 'student'")) {
    const u = memDb.users.find((x) => x.id === String(params[0]) && x.role === 'student');
    if (!u) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((x) => x.id === u.instructor_id);
    return {
      rows: [
        {
          ...u,
          school_name: 'Fahrschule RoutePilot Test',
          instructor_name: inst?.full_name ?? 'Max Fahrlehrer',
          instructor_reminders_enabled: true,
          min_cancel_notice_hours: 24,
          branch_name: null,
          branch_street: null,
          branch_postal_code: null,
          branch_city: null,
        },
      ],
      rowCount: 1,
    };
  }

  if (
    sql.includes('FROM instructor_work_rules') ||
    sql.includes('FROM work_rules')
  ) {
    return {
      rows: [
        {
          instructor_id: INSTRUCTOR_ID,
          buffer_minutes: 10,
          work_start_time: '08:00',
          work_end_time: '19:00',
          default_lesson_duration_min: 45,
          b197_manual_from_lesson: 5,
          b197_manual_lesson_count: 10,
          routing_settings: { mode: 'hybrid', geocodingMode: 'nominatim' },
        },
      ],
      rowCount: 1,
    };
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
import { loadUserPreferredLanguage, translateLessonTopic } from '../services/i18n.js';
import { buildSingleLessonIcs } from '../services/icsBuilder.js';
import {
  sendRideReminderEmail,
  sendShortNoticeOfferEmail,
  sendSlotSwapOfferEmail,
  setMailSenderForTest,
  type OutgoingEmailPayload,
} from '../services/mailer.js';
import type { EffectiveSmtpConfig } from '../services/smtpSettings.js';
import { buildStudentReminderPushPayload } from '../services/webPush.js';

const MOCK_SMTP_CONFIG: EffectiveSmtpConfig = {
  source: 'env',
  configured: true,
  host: 'smtp.example.test',
  port: 587,
  secure: 'starttls',
  user: 'mailer@example.test',
  password: 'secret',
  hasPassword: true,
  fromName: 'Fahrschulen RoutePilot',
  fromEmail: 'noreply@example.test',
  verificationTtlMinutes: 60,
  blockDisposableEmails: true,
  allowedEmailDomains: '',
  requireAdminApproval: false,
  updatedAt: null,
};

describe('LH-M04 Backend i18n API, ICS, Emails & Web Push', () => {
  const sentEmails: OutgoingEmailPayload[] = [];

  beforeEach(() => {
    sentEmails.length = 0;
    setMailSenderForTest(async (payload) => {
      sentEmails.push(payload);
    });
    memDb.users = [
      {
        id: INSTRUCTOR_ID,
        school_id: SCHOOL_ID,
        email: 'instructor@test.de',
        role: 'instructor',
        full_name: 'Max Fahrlehrer',
        phone: null,
        instructor_id: null,
        primary_instructor_id: null,
        license_class: 'B197',
        desired_lessons_per_week: 2,
        lesson_duration_min: 45,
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
        student_status: 'active',
        account_status: 'active',
        reminder_emails_enabled: true,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        allow_ride_buddy: true,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        preferred_language: 'de',
        home_street: 'Hauptstr. 1',
        home_postal_code: '80331',
        home_city: 'München',
      },
      {
        id: STUDENT_ID,
        school_id: SCHOOL_ID,
        email: 'tariq@test.de',
        role: 'student',
        full_name: 'Tariq Student',
        phone: '+49170123456',
        instructor_id: INSTRUCTOR_ID,
        primary_instructor_id: INSTRUCTOR_ID,
        license_class: 'B197',
        desired_lessons_per_week: 2,
        lesson_duration_min: 90,
        completed_lessons_count: 3,
        completed_regular_units: 3,
        completed_overland_units: 0,
        completed_highway_units: 0,
        completed_night_units: 0,
        completed_special_units: 0,
        b197_switch_at_lesson: 5,
        vehicle_override_id: null,
        secondary_vehicle_override_id: null,
        transmission_override: null,
        student_status: 'active',
        account_status: 'active',
        reminder_emails_enabled: true,
        open_for_short_notice: true,
        availability_reminder_opt_in: true,
        allow_ride_buddy: true,
        is_active: true,
        email_verified: true,
        admin_approved: true,
        preferred_language: 'de',
        home_street: 'Marienplatz 1',
        home_postal_code: '80331',
        home_city: 'München',
      },
    ];
  });

  afterEach(() => {
    setMailSenderForTest(null);
  });

  it('persists and returns preferredLanguage via /api/auth/language, /api/auth/me, /api/student/me and /api/student/preferences', async () => {
    const app = await createApp();
    const studentToken = signJwt({
      sub: STUDENT_ID,
      email: 'tariq@test.de',
      role: 'student',
      sessionVersion: 1,
    });

    const invalidRes = await app.inject({
      method: 'PATCH',
      url: '/api/auth/language',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { preferredLanguage: 'fr' },
    });
    expect(invalidRes.statusCode).toBe(400);

    const setArRes = await app.inject({
      method: 'PATCH',
      url: '/api/auth/language',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { preferredLanguage: 'ar' },
    });
    expect(setArRes.statusCode).toBe(200);
    expect(setArRes.json().preferredLanguage).toBe('ar');

    const authMeRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(authMeRes.statusCode).toBe(200);
    expect(authMeRes.json().user.preferredLanguage).toBe('ar');

    const stuMeAr = await app.inject({
      method: 'GET',
      url: '/api/student/me',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(stuMeAr.statusCode).toBe(200);
    expect(stuMeAr.json().profile.preferredLanguage).toBe('ar');

    const patchPrefTr = await app.inject({
      method: 'PATCH',
      url: '/api/student/preferences',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { preferredLanguage: 'tr' },
    });
    expect(patchPrefTr.statusCode).toBe(200);
    expect(patchPrefTr.json().preferredLanguage).toBe('tr');

    expect(await loadUserPreferredLanguage(STUDENT_ID)).toBe('tr');
    await app.close();
  });

  it('builds localized .ics calendar attachments for ar and tr while keeping de unchanged', () => {
    const arIcs = buildSingleLessonIcs({
      lessonId: 'lesson-ar-1',
      lessonDate: '2026-12-14',
      startTime: '10:00',
      durationMin: 90,
      category: 'highway',
      categoryLabel: 'Autobahnfahrt',
      lessonTopic: 'Autobahn – Abfahren & Baustellenbereich',
      lessonTopicI18nKey: 'topic.highway.exits_construction',
      language: 'ar',
      vehicleLabel: 'Golf Automatik',
      studentName: 'Tariq',
      instructorName: 'Max Fahrlehrer',
      pickupLabel: 'Wohnort',
      pickupAddress: 'Marienplatz 1, 80331 München',
      dropoffLabel: 'Wohnort',
      dropoffAddress: 'Marienplatz 1, 80331 München',
    });
    const arUnfolded = arIcs.content.replace(/\r\n /g, '');
    expect(arUnfolded).toContain(
      'SUMMARY:درس قيادة (قيادة خاصة على الطريق السريع: الطريق السريع – المخارج ومناطق أعمال الطرق)',
    );
    expect(arUnfolded).toContain('تذكير: درس القيادة خلال 60 دقيقة');
    expect(arUnfolded).toContain('الطريق السريع – المخارج ومناطق أعمال الطرق');

    const trIcs = buildSingleLessonIcs({
      lessonId: 'lesson-tr-1',
      lessonDate: '2026-12-14',
      startTime: '10:00',
      durationMin: 45,
      category: 'regular',
      categoryLabel: 'Allgemeine Fahrstunde',
      lessonTopic: 'Abbiegen & Vorfahrt',
      lessonTopicI18nKey: 'topic.regular.turning_priority',
      language: 'tr',
      vehicleLabel: 'Golf Schalter',
      studentName: 'Emre',
      instructorName: 'Max Fahrlehrer',
      pickupLabel: 'Filiale',
      pickupAddress: 'Hauptstr. 1',
      dropoffLabel: 'Filiale',
      dropoffAddress: 'Hauptstr. 1',
    });
    const trUnfolded = trIcs.content.replace(/\r\n /g, '');
    expect(trUnfolded).toContain(
      'SUMMARY:Direksiyon dersi (Standart direksiyon dersi: Dönüşler ve geçiş üstünlüğü)',
    );
    expect(trUnfolded).toContain('Dönüşler ve geçiş üstünlüğü');

    const deIcs = buildSingleLessonIcs({
      lessonId: 'lesson-de-1',
      lessonDate: '2026-12-14',
      startTime: '10:00',
      durationMin: 45,
      category: 'regular',
      categoryLabel: 'Allgemeine Fahrstunde',
      language: 'de',
      vehicleLabel: 'Golf Schalter',
      studentName: 'Lena',
      instructorName: 'Max Fahrlehrer',
      pickupLabel: 'Wohnort',
      pickupAddress: 'Hauptstr. 1',
      dropoffLabel: 'Wohnort',
      dropoffAddress: 'Hauptstr. 1',
    });
    const deUnfolded = deIcs.content.replace(/\r\n /g, '');
    expect(deUnfolded).toContain('SUMMARY:Fahrstunde (Allgemeine Fahrstunde) · Max Fahrlehrer');
    expect(deUnfolded).toContain('DESCRIPTION:Erinnerung: Fahrstunde in 60 Minuten');
  });

  it('sends RTL Arabic emails with &lang=ar action links and localized Web Push payloads', async () => {
    await sendRideReminderEmail({
      to: 'tariq@test.de',
      studentId: STUDENT_ID,
      lessonId: 'lesson-1',
      studentName: 'Tariq Student',
      instructorName: 'Max Fahrlehrer',
      lessonDate: '2026-12-15',
      dateLabel: 'Dienstag, 15.12.2026',
      startTime: '11:00',
      endTime: '12:30',
      durationMin: 90,
      category: 'overland',
      categoryLabel: 'Überlandfahrt',
      lessonTopic: 'Überland – Kurventechnik & Geschwindigkeit',
      lessonTopicI18nKey: 'topic.overland.curves_speed',
      language: 'ar',
      vehicleLabel: 'Golf Schalt',
      pickupLabel: 'Wohnort',
      pickupAddress: 'Marienplatz 1',
      dropoffLabel: 'Wohnort',
      dropoffAddress: 'Marienplatz 1',
      unsubscribeToken: 'unsub-tok-1',
      reminderStage: '24h',
      config: MOCK_SMTP_CONFIG,
    });

    await sendShortNoticeOfferEmail({
      to: 'tariq@test.de',
      studentId: STUDENT_ID,
      studentName: 'Tariq Student',
      instructorName: 'Max Fahrlehrer',
      lessonDate: '2026-12-16',
      dateLabel: 'Mittwoch, 16.12.2026',
      startTime: '14:00',
      endTime: '15:30',
      durationMin: 90,
      category: 'regular',
      categoryLabel: 'Allgemeine Fahrstunde',
      lessonTopic: 'Kreisverkehr & Einordnen',
      language: 'ar',
      vehicleLabel: 'Golf Schalt',
      pickupAddress: 'Marienplatz 1',
      offerToken: 'sn-tok-1',
      config: MOCK_SMTP_CONFIG,
    });

    await sendSlotSwapOfferEmail({
      to: 'tariq@test.de',
      studentId: STUDENT_ID,
      studentName: 'Tariq Student',
      instructorName: 'Max Fahrlehrer',
      lessonDate: '2026-12-17',
      dateLabel: 'Donnerstag, 17.12.2026',
      startTime: '16:00',
      endTime: '17:30',
      durationMin: 90,
      category: 'night',
      categoryLabel: 'Nacht-/Dunkelheitsfahrt',
      language: 'ar',
      vehicleLabel: 'Golf Schalt',
      pickupAddress: 'Marienplatz 1',
      offerToken: 'ss-tok-1',
      config: MOCK_SMTP_CONFIG,
    });

    expect(sentEmails).toHaveLength(3);
    for (const msg of sentEmails) {
      expect(msg.html).toContain('dir="rtl"');
      expect(msg.html).toContain('lang="ar"');
      expect(msg.html).toContain('&amp;lang=ar');
      expect(msg.text).toContain('&lang=ar');
    }
    expect(sentEmails[0].html).toContain('طريق ريفي – تقنية المنعطفات والسرعة');
    expect(sentEmails[0].attachments?.[0]?.content).toContain('SUMMARY:درس قيادة');
    expect(sentEmails[1].html).toContain('short_notice_offer=sn-tok-1&amp;lang=ar');
    expect(sentEmails[2].html).toContain('token=ss-tok-1&amp;lang=ar');

    const arPush = buildStudentReminderPushPayload({
      stage: '24h',
      lessonId: 'l-ar',
      lessonDate: '2026-12-15',
      startTime: '11:00',
      instructorName: 'Max Fahrlehrer',
      pickupLabel: 'Marienplatz',
      language: 'ar',
    });
    expect(arPush.title).toBe('تذكير: درس القيادة');
    expect(arPush.data.target_url).toBe('#/student?lang=ar');

    const trPush = buildStudentReminderPushPayload({
      stage: '2h',
      lessonId: 'l-tr',
      lessonDate: '2026-12-15',
      startTime: '11:00',
      instructorName: 'Max Fahrlehrer',
      language: 'tr',
    });
    expect(trPush.title).toBe('Hatırlatma: Direksiyon dersi');
    expect(trPush.data.target_url).toBe('#/student?lang=tr');

    const dePush = buildStudentReminderPushPayload({
      stage: '24h',
      lessonId: 'l-de',
      lessonDate: '2026-12-15',
      startTime: '11:00',
      instructorName: 'Max Fahrlehrer',
      language: 'de',
    });
    expect(dePush.title).toContain('Erinnerung: Fahrstunde morgen');
    expect(dePush.data.target_url).toBe('#/student');

    expect(translateLessonTopic('Kreisverkehr & Einordnen', 'ru')).toBe(
      'Круговое движение и перестроение',
    );
  });
});
