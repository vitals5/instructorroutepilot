import { randomUUID } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-min-32-chars-web-push-suite!!';
process.env.SETTINGS_MASTER_KEY = 'test-master-key-min-32-chars-web-push-suite!!';
process.env.FRONTEND_URL = 'https://instructorroutepilot.vs-net.uk';

const TEST_VAPID = generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = TEST_VAPID.publicKey;
process.env.VAPID_PRIVATE_KEY = TEST_VAPID.privateKey;
process.env.VAPID_SUBJECT = 'mailto:instructorroutepilot@vs-net.de';

interface MemUser {
  id: string;
  school_id: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'student';
  full_name: string;
  instructor_id: string | null;
  license_class: 'B';
  is_active: boolean;
  email_verified: boolean;
  admin_approved: boolean;
  min_cancel_notice_hours: number;
  notify_on_student_cancel: boolean;
  push_on_student_cancel: boolean;
}

interface MemRide {
  id: string;
  school_id: string;
  instructor_id: string;
  student_id: string;
  lesson_date: string;
  start_time: string;
  end_time: string;
  status: string;
  ai_note: string | null;
  cancellation_reason: string | null;
}

interface MemPushSub {
  id: string;
  user_id: string;
  school_id: string;
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
  device_label: string | null;
  is_active: boolean;
  last_used_at: Date | null;
  created_at: Date;
}

interface MemJob {
  id: string;
  job_type: string;
  idempotency_key: string;
  instructor_id: string;
  student_id: string;
  lesson_id: string;
  recipient_email: string;
  payload: Record<string, unknown>;
  scheduled_for: string;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled';
  attempts: number;
  max_attempts: number;
  next_attempt_at: string;
  last_error: string | null;
}

const SCHOOL_A = 'aaaa1111-1111-4111-8111-111111111111';
const SCHOOL_B = 'bbbb2222-2222-4222-8222-222222222222';
const ADMIN_A = '11111111-1111-4111-8111-111111111111';
const INSTR_A1 = '22222222-2222-4222-8222-222222222222';
const INSTR_A2 = '33333333-3333-4333-8333-333333333333';
const DISP_A_OFF = '44444444-4444-4444-8444-444444444444';
const STU_A1 = '55555555-5555-4555-8555-555555555555';
const ADMIN_B = '66666666-6666-4666-8666-666666666666';
const RIDE_1 = '77777777-7777-4777-8777-777777777777';

const memDb = {
  users: [] as MemUser[],
  rides: [] as MemRide[],
  subscriptions: [] as MemPushSub[],
  jobs: [] as MemJob[],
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
      rows: u ? [{ ...u, school_name: 'Fahrschule A', session_version: 1 }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('SELECT COALESCE(push_on_student_cancel, TRUE) AS push_on_student_cancel FROM users')) {
    const u = memDb.users.find((x) => x.id === String(params[0]));
    return {
      rows: u ? [{ push_on_student_cancel: u.push_on_student_cancel }] : [],
      rowCount: u ? 1 : 0,
    };
  }

  if (sql.startsWith('UPDATE users SET push_on_student_cancel = $1')) {
    const u = memDb.users.find((x) => x.id === String(params[1]));
    if (u) u.push_on_student_cancel = Boolean(params[0]);
    return { rows: [], rowCount: u ? 1 : 0 };
  }

  if (sql.startsWith('INSERT INTO push_subscriptions')) {
    const userId = String(params[0]);
    const schoolId = String(params[1]);
    const endpoint = String(params[2]);
    const p256dh = String(params[3]);
    const auth = String(params[4]);
    const deviceLabel = (params[5] as string | null) ?? null;

    let sub = memDb.subscriptions.find((s) => s.endpoint === endpoint);
    if (sub) {
      sub.user_id = userId;
      sub.school_id = schoolId;
      sub.p256dh_key = p256dh;
      sub.auth_key = auth;
      sub.device_label = deviceLabel;
      sub.is_active = true;
    } else {
      sub = {
        id: randomUUID(),
        user_id: userId,
        school_id: schoolId,
        endpoint,
        p256dh_key: p256dh,
        auth_key: auth,
        device_label: deviceLabel,
        is_active: true,
        last_used_at: null,
        created_at: new Date(),
      };
      memDb.subscriptions.push(sub);
    }
    return { rows: [{ ...sub }], rowCount: 1 };
  }

  if (sql.includes('FROM push_subscriptions') && sql.includes('WHERE user_id = $1 AND is_active = TRUE')) {
    const userId = String(params[0]);
    const rows = memDb.subscriptions
      .filter((s) => s.user_id === userId && s.is_active)
      .slice()
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.includes('FROM push_subscriptions') && sql.includes('WHERE id = $1 AND user_id = $2 AND is_active = TRUE')) {
    const id = String(params[0]);
    const userId = String(params[1]);
    const rows = memDb.subscriptions.filter((s) => s.id === id && s.user_id === userId && s.is_active);
    return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
  }

  if (sql.startsWith('UPDATE push_subscriptions SET last_used_at = NOW() WHERE id = $1')) {
    const s = memDb.subscriptions.find((x) => x.id === String(params[0]));
    if (s) s.last_used_at = new Date();
    return { rows: [], rowCount: s ? 1 : 0 };
  }

  if (sql.startsWith('DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2 RETURNING id')) {
    const idx = memDb.subscriptions.findIndex(
      (s) => s.id === String(params[0]) && s.user_id === String(params[1]),
    );
    if (idx < 0) return { rows: [], rowCount: 0 };
    const [removed] = memDb.subscriptions.splice(idx, 1);
    return { rows: [{ id: removed.id }], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2 RETURNING id')) {
    const idx = memDb.subscriptions.findIndex(
      (s) => s.endpoint === String(params[0]) && s.user_id === String(params[1]),
    );
    if (idx < 0) return { rows: [], rowCount: 0 };
    const [removed] = memDb.subscriptions.splice(idx, 1);
    return { rows: [{ id: removed.id }], rowCount: 1 };
  }

  if (sql.startsWith('DELETE FROM push_subscriptions WHERE id = $1')) {
    const idx = memDb.subscriptions.findIndex((s) => s.id === String(params[0]));
    if (idx < 0) return { rows: [], rowCount: 0 };
    memDb.subscriptions.splice(idx, 1);
    return { rows: [], rowCount: 1 };
  }

  if (sql.startsWith('SELECT pr.id, pr.instructor_id,')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[0]) && x.student_id === String(params[1]),
    );
    if (!r) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
    return {
      rows: [
        {
          id: r.id,
          instructor_id: r.instructor_id,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          status: r.status,
          ai_note: r.ai_note,
          min_cancel_notice_hours: inst?.min_cancel_notice_hours ?? 24,
        },
      ],
      rowCount: 1,
    };
  }

  if (sql.startsWith('UPDATE planned_rides SET status = $1')) {
    const r = memDb.rides.find(
      (x) => x.id === String(params[5]) && x.student_id === String(params[6]),
    );
    if (r) {
      r.status = String(params[0]);
      r.ai_note = (params[1] as string | null) ?? null;
      if (String(params[2]) === 'cancelled_by_student') {
        r.cancellation_reason = (params[3] as string | null) ?? null;
      }
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled', last_error = $2")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'cancelled';
      j.last_error = String(params[1]);
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'cancelled'")) {
    return { rows: [], rowCount: 0 };
  }

  // enqueueStudentCancellationAlert query
  if (sql.includes('FROM planned_rides r JOIN users s ON s.id = r.student_id')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    if (!r) return { rows: [], rowCount: 0 };
    const inst = memDb.users.find((u) => u.id === r.instructor_id);
    return {
      rows: [
        {
          lesson_id: r.id,
          instructor_id: r.instructor_id,
          student_id: r.student_id,
          lesson_date: r.lesson_date,
          start_time: r.start_time,
          end_time: r.end_time,
          pickup_address: '',
          vehicle_code: '',
          vehicle_label: 'Golf 8',
          student_name: 'Sabine Geheimgast',
          student_email: 'sabine@example.de',
          student_phone: null,
          instructor_name: inst?.full_name ?? 'Fahrlehrer',
          instructor_email: inst?.email ?? '',
          notify_on_student_cancel: false,
        },
      ],
      rowCount: 1,
    };
  }

  // enqueueStudentCancellationPush ride lookup
  if (sql.includes('SELECT r.id AS lesson_id, r.school_id, r.instructor_id, r.student_id')) {
    const r = memDb.rides.find((x) => x.id === String(params[0]));
    return { rows: r ? [{ ...r, lesson_id: r.id }] : [], rowCount: r ? 1 : 0 };
  }

  // enqueueStudentCancellationPush recipients query
  if (sql.includes('SELECT DISTINCT u.id, u.email, u.role FROM users u JOIN push_subscriptions ps')) {
    const schoolId = String(params[0]);
    const instructorId = String(params[1]);
    const activeUserIds = new Set(
      memDb.subscriptions.filter((s) => s.is_active).map((s) => s.user_id),
    );
    const matching = memDb.users.filter(
      (u) =>
        u.school_id === schoolId &&
        u.is_active &&
        u.push_on_student_cancel &&
        activeUserIds.has(u.id) &&
        (u.id === instructorId || u.role === 'dispatcher' || u.role === 'school_admin'),
    );
    return {
      rows: matching.map((u) => ({ id: u.id, email: u.email, role: u.role })),
      rowCount: matching.length,
    };
  }

  if (sql.startsWith("INSERT INTO notification_jobs ( job_type, idempotency_key")) {
    const idempotencyKey = String(params[0]);
    if (!memDb.jobs.some((j) => j.idempotency_key === idempotencyKey)) {
      memDb.jobs.push({
        id: randomUUID(),
        job_type: 'student_cancellation_push',
        idempotency_key: idempotencyKey,
        instructor_id: String(params[1]),
        student_id: String(params[2]),
        lesson_id: String(params[3]),
        recipient_email: String(params[4]),
        payload: JSON.parse(String(params[5])),
        scheduled_for: String(params[6]),
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        next_attempt_at: String(params[6]),
        last_error: null,
      });
    }
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes('FROM notification_jobs') && sql.includes("WHERE status = 'pending'")) {
    const due = memDb.jobs.filter((j) => j.status === 'pending');
    return { rows: due.map((d) => ({ ...d })), rowCount: due.length };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'processing'")) {
    const ids = (params[0] as string[]) ?? [];
    for (const j of memDb.jobs) {
      if (ids.includes(j.id)) j.status = 'processing';
    }
    return { rows: [], rowCount: ids.length };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'sent'")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = 'sent';
      j.attempts += 1;
      j.last_error = null;
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE notification_jobs SET status = 'failed'") || sql.startsWith("UPDATE notification_jobs SET status = 'pending'")) {
    const j = memDb.jobs.find((x) => x.id === String(params[0]));
    if (j) {
      j.status = sql.includes("'failed'") ? 'failed' : 'pending';
      j.attempts = Number(params[1]);
    }
    return { rows: [], rowCount: j ? 1 : 0 };
  }

  // loadStudentLessons after PATCH status
  if (sql.includes('FROM planned_rides r') && sql.includes('WHERE r.student_id = $1')) {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes('FROM smtp_settings')) {
    return { rows: [], rowCount: 0 };
  }

  throw new Error(`Unexpected SQL in webPush.test: ${sql}`);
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
import { signJwt } from '../services/crypto.js';
import {
  enqueueStudentCancellationPush,
  processDueNotificationJobs,
} from '../services/notifications.js';
import {
  buildCancellationPushPayload,
  deriveDeviceLabelFromUserAgent,
  isValidPushEndpointUrl,
  setWebPushSenderForTest,
} from '../services/webPush.js';

describe('Web Push (VAPID & Service Worker) cancellation notifications', () => {
  beforeEach(() => {
    memDb.subscriptions = [];
    memDb.jobs = [];
    memDb.users = [
      {
        id: ADMIN_A,
        school_id: SCHOOL_A,
        email: 'admin@fahrschule-a.de',
        role: 'school_admin',
        full_name: 'Admin A',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        min_cancel_notice_hours: 24,
        notify_on_student_cancel: false,
        push_on_student_cancel: true,
      },
      {
        id: INSTR_A1,
        school_id: SCHOOL_A,
        email: 'lehrer1@fahrschule-a.de',
        role: 'instructor',
        full_name: 'Fahrlehrer Eins',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        min_cancel_notice_hours: 24,
        notify_on_student_cancel: false,
        push_on_student_cancel: true,
      },
      {
        id: INSTR_A2,
        school_id: SCHOOL_A,
        email: 'lehrer2@fahrschule-a.de',
        role: 'instructor',
        full_name: 'Kollege Zwei',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        min_cancel_notice_hours: 24,
        notify_on_student_cancel: false,
        push_on_student_cancel: true,
      },
      {
        id: DISP_A_OFF,
        school_id: SCHOOL_A,
        email: 'disp@fahrschule-a.de',
        role: 'dispatcher',
        full_name: 'Büro Pause',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        min_cancel_notice_hours: 24,
        notify_on_student_cancel: false,
        push_on_student_cancel: false, // opted out of push alerts
      },
      {
        id: STU_A1,
        school_id: SCHOOL_A,
        email: 'sabine@example.de',
        role: 'student',
        full_name: 'Sabine Geheimgast',
        instructor_id: INSTR_A1,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        min_cancel_notice_hours: 24,
        notify_on_student_cancel: false,
        push_on_student_cancel: false,
      },
      {
        id: ADMIN_B,
        school_id: SCHOOL_B,
        email: 'admin@fahrschule-b.de',
        role: 'school_admin',
        full_name: 'Fremd Admin',
        instructor_id: null,
        license_class: 'B',
        is_active: true,
        email_verified: true,
        admin_approved: true,
        min_cancel_notice_hours: 24,
        notify_on_student_cancel: false,
        push_on_student_cancel: true,
      },
    ];
    memDb.rides = [
      {
        id: RIDE_1,
        school_id: SCHOOL_A,
        instructor_id: INSTR_A1,
        student_id: STU_A1,
        lesson_date: '2026-12-05',
        start_time: '14:00',
        end_time: '15:30',
        status: 'confirmed',
        ai_note: null,
        cancellation_reason: null,
      },
    ];
  });

  afterEach(() => {
    setWebPushSenderForTest(null);
  });

  it('validates endpoint URLs, derives User-Agent labels, and enforces GDPR-minimized payloads', () => {
    expect(isValidPushEndpointUrl('https://fcm.googleapis.com/fcm/send/abc-123')).toBe(true);
    expect(isValidPushEndpointUrl('http://fcm.googleapis.com/fcm/send/abc-123')).toBe(false);
    expect(isValidPushEndpointUrl('https://127.0.0.1/push')).toBe(false);
    expect(isValidPushEndpointUrl('https://localhost:3000/push')).toBe(false);

    expect(
      deriveDeviceLabelFromUserAgent(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome auf Android');
    expect(
      deriveDeviceLabelFromUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      ),
    ).toBe('Edge auf Windows');

    const payload = buildCancellationPushPayload({
      rideId: RIDE_1,
      instructorId: INSTR_A1,
      lessonDate: '2026-12-05',
      startTime: '14:00',
      endTime: '15:30',
    });

    expect(payload.title).toBe('Termin-Storno in RoutePilot');
    expect(payload.body).toBe(
      'Fahrstunde am 05.12.2026 (14:00–15:30 Uhr) wurde abgesagt – Slot jetzt frei.',
    );
    expect(payload.data).toEqual({
      type: 'ride_cancelled',
      ride_id: RIDE_1,
      date: '2026-12-05',
      open_gap_filler: true,
      instructor_id: INSTR_A1,
    });
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('Sabine');
    expect(serialized).not.toContain('Geheimgast');
  });

  it('supports multi-device subscribe, preference updates, test push & strict user ownership', async () => {
    const app = await createApp();
    try {
      const instrToken = signJwt(
        {
          sub: INSTR_A1,
          role: 'instructor',
          email: 'lehrer1@fahrschule-a.de',
          fullName: 'Fahrlehrer Eins',
          schoolId: SCHOOL_A,
          sessionVersion: 1,
        },
        3600,
      );
      const otherAdminToken = signJwt(
        {
          sub: ADMIN_B,
          role: 'school_admin',
          email: 'admin@fahrschule-b.de',
          fullName: 'Fremd Admin',
          schoolId: SCHOOL_B,
          sessionVersion: 1,
        },
        3600,
      );
      const studentToken = signJwt(
        {
          sub: STU_A1,
          role: 'student',
          email: 'sabine@example.de',
          fullName: 'Sabine Geheimgast',
          schoolId: SCHOOL_A,
          sessionVersion: 1,
        },
        3600,
      );

      // Students must be blocked with 403
      const stuForbidden = await app.inject({
        method: 'GET',
        url: '/api/push/vapid-public-key',
        headers: { authorization: `Bearer ${studentToken}` },
      });
      expect(stuForbidden.statusCode).toBe(403);

      // VAPID public key available to staff
      const keyRes = await app.inject({
        method: 'GET',
        url: '/api/push/vapid-public-key',
        headers: { authorization: `Bearer ${instrToken}` },
      });
      expect(keyRes.statusCode).toBe(200);
      expect(keyRes.json()).toEqual({
        configured: true,
        publicKey: TEST_VAPID.publicKey,
      });

      // Register device 1 (Android Chrome) & device 2 (Windows Edge)
      const sub1 = await app.inject({
        method: 'POST',
        url: '/api/push/subscribe',
        headers: {
          authorization: `Bearer ${instrToken}`,
          'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile Safari/537.36',
        },
        payload: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/android-dev-1',
          keys: { p256dh: 'BOr7fakeP256dhKeyDeviceOne123456', auth: 'authKeyOne1234' },
        },
      });
      expect(sub1.statusCode).toBe(201);
      expect(sub1.json().subscription.deviceLabel).toBe('Chrome auf Android');

      const sub2 = await app.inject({
        method: 'POST',
        url: '/api/push/subscribe',
        headers: {
          authorization: `Bearer ${instrToken}`,
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Edg/131.0.0.0',
        },
        payload: {
          endpoint: 'https://wns2.notify.windows.com/w/edge-dev-2',
          keys: { p256dh: 'BOr7fakeP256dhKeyDeviceTwo123456', auth: 'authKeyTwo1234' },
        },
      });
      expect(sub2.statusCode).toBe(201);
      expect(sub2.json().subscriptions).toHaveLength(2);

      // Foreign user cannot delete instructor's subscription -> 404
      const sub1Id = sub1.json().subscription.id;
      const foreignDel = await app.inject({
        method: 'DELETE',
        url: `/api/push/subscriptions/${sub1Id}`,
        headers: { authorization: `Bearer ${otherAdminToken}` },
      });
      expect(foreignDel.statusCode).toBe(404);

      // Test push sends to active device and cleans up 410-expired device automatically
      const deliveredEndpoints: string[] = [];
      setWebPushSenderForTest(async (sub) => {
        if (sub.endpoint.includes('edge-dev-2')) {
          const err = new Error('Gone') as Error & { statusCode: number };
          err.statusCode = 410;
          throw err;
        }
        deliveredEndpoints.push(sub.endpoint);
      });

      const testRes = await app.inject({
        method: 'POST',
        url: '/api/push/test',
        headers: { authorization: `Bearer ${instrToken}` },
        payload: {},
      });
      expect(testRes.statusCode).toBe(200);
      expect(testRes.json().ok).toBe(true);
      expect(testRes.json().sentCount).toBe(1);
      expect(testRes.json().expiredCleanedCount).toBe(1);
      expect(testRes.json().subscriptions).toHaveLength(1);
      expect(deliveredEndpoints).toEqual(['https://fcm.googleapis.com/fcm/send/android-dev-1']);

      // Update push preference toggle
      const prefRes = await app.inject({
        method: 'PATCH',
        url: '/api/push/preferences',
        headers: { authorization: `Bearer ${instrToken}` },
        payload: { pushOnStudentCancel: false },
      });
      expect(prefRes.statusCode).toBe(200);
      expect(prefRes.json().pushOnStudentCancel).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('triggers push queue on student cancellation for owning instructor & opted-in dispatchers/admins without SMTP', async () => {
    // Register active push devices across multiple users
    memDb.subscriptions = [
      {
        id: 'sub-a1',
        user_id: INSTR_A1,
        school_id: SCHOOL_A,
        endpoint: 'https://fcm.googleapis.com/fcm/send/inst-a1',
        p256dh_key: 'p256dhA1',
        auth_key: 'authA1',
        device_label: 'Chrome auf Android',
        is_active: true,
        last_used_at: null,
        created_at: new Date(),
      },
      {
        id: 'sub-admin-a',
        user_id: ADMIN_A,
        school_id: SCHOOL_A,
        endpoint: 'https://fcm.googleapis.com/fcm/send/admin-a',
        p256dh_key: 'p256dhAdminA',
        auth_key: 'authAdminA',
        device_label: 'Chrome auf Windows',
        is_active: true,
        last_used_at: null,
        created_at: new Date(),
      },
      {
        id: 'sub-colleague-a2',
        user_id: INSTR_A2,
        school_id: SCHOOL_A,
        endpoint: 'https://fcm.googleapis.com/fcm/send/colleague-a2',
        p256dh_key: 'p256dhA2',
        auth_key: 'authA2',
        device_label: 'Colleague Phone',
        is_active: true,
        last_used_at: null,
        created_at: new Date(),
      },
      {
        id: 'sub-disp-off',
        user_id: DISP_A_OFF,
        school_id: SCHOOL_A,
        endpoint: 'https://fcm.googleapis.com/fcm/send/disp-off',
        p256dh_key: 'p256dhDisp',
        auth_key: 'authDisp',
        device_label: 'Disp Opted Out',
        is_active: true,
        last_used_at: null,
        created_at: new Date(),
      },
      {
        id: 'sub-foreign-b',
        user_id: ADMIN_B,
        school_id: SCHOOL_B,
        endpoint: 'https://fcm.googleapis.com/fcm/send/foreign-b',
        p256dh_key: 'p256dhB',
        auth_key: 'authB',
        device_label: 'Other School',
        is_active: true,
        last_used_at: null,
        created_at: new Date(),
      },
    ];

    const sent: Array<{ endpoint: string; body: string }> = [];
    setWebPushSenderForTest(async (sub, payloadJson) => {
      if (sub.endpoint.endsWith('admin-a')) {
        const err = new Error('Not Found') as Error & { statusCode: number };
        err.statusCode = 404;
        throw err;
      }
      sent.push({ endpoint: sub.endpoint, body: payloadJson });
    });

    const queueRes = await enqueueStudentCancellationPush({
      lessonId: RIDE_1,
      cancelledAtIso: '2026-12-04T06:45:00.000Z',
      isShortNotice: true,
    });

    // Only owning instructor (INSTR_A1) and opted-in school admin (ADMIN_A) are queued
    expect(queueRes.queuedCount).toBe(2);
    expect(memDb.jobs.map((j) => j.instructor_id).sort()).toEqual([ADMIN_A, INSTR_A1].sort());

    // Ensure no student PII exists inside queued notification job payload either
    const jobPayloadStr = JSON.stringify(memDb.jobs);
    expect(jobPayloadStr).not.toContain('Sabine');
    expect(jobPayloadStr).not.toContain('Geheimgast');

    const workerRes = await processDueNotificationJobs({ batchDelayMs: 0 });
    expect(workerRes.claimed).toBe(2);
    expect(workerRes.sent).toBe(1);
    expect(workerRes.cancelled).toBe(1); // admin-a subscription returned 404 -> cleaned up

    // INSTR_A1 received push with GDPR-clean text and Gap-Filler deep link
    expect(sent).toHaveLength(1);
    expect(sent[0]?.endpoint).toBe('https://fcm.googleapis.com/fcm/send/inst-a1');
    const delivered = JSON.parse(sent[0]!.body);
    expect(delivered.title).toBe('Termin-Storno in RoutePilot');
    expect(delivered.body).toContain('05.12.2026 (14:00–15:30 Uhr)');
    expect(delivered.data).toEqual({
      type: 'ride_cancelled',
      ride_id: RIDE_1,
      date: '2026-12-05',
      open_gap_filler: true,
      instructor_id: INSTR_A1,
    });

    // Colleague A2, opted-out Dispatcher, and School B admin received nothing; 404 sub removed
    expect(memDb.subscriptions.some((s) => s.id === 'sub-admin-a')).toBe(false);
    expect(sent[0]?.body).not.toContain('Sabine');
  });
});
